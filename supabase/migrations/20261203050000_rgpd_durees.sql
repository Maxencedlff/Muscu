-- ═══════════════════════════════════════════════════════════
--  Durées de conservation tenues par le serveur (01/12/2026, relecture RGPD, écarts 9.3, 9.4, 9.6, 9.7 et 9.8).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. À appliquer APRÈS toutes les migrations précédentes du
--  dépôt : elle s'appuie sur leurs tables (visio, import aidé par l'IA, rapports d'erreur, ordinateurs reliés).
--  Retour arrière : supabase/rollback/20261203050000_rgpd_durees_down.sql.
--
--  1. private.rgpd_purge(), lancée CHAQUE HEURE (pg_cron, tâche « purge-rgpd-horaire ») : les purges qui ne
--     tournaient qu'au passage d'un nouvel événement du même type (« opportunistes ») tiennent maintenant leur
--     « au plus tard » même sans activité, à l'heure près :
--       - rapports d'erreur, 90 jours après la dernière occurrence (public.error_reports) ;
--       - import aidé par l'IA : journal des lectures 70 jours, cache des réponses 30 jours ;
--       - changement de formule d'un coach, 30 jours (private.coach_tier_log) ;
--       - ordinateurs reliés du coach, 30 jours sans usage et 90 jours au plus, appairages expirés ;
--       - journal des moyens de connexion, 30 jours (private.identity_events) ;
--       - notifications d'Apple traitées, 30 jours (public.appstore_notifications) ;
--       - limites de fréquence, 7 jours (private.social_rate : aucune fenêtre ne dépasse 24 h, la grâce de fin
--         de séance lit 48 h au plus) ;
--       - file des notifications push, 7 jours (private.push_outbox ; déjà purgée par push_claim, appelée chaque
--         minute par push-send : ici, même si push-send s'arrête) ;
--       - comptes vides effacés par le site du coach : empreinte de l'identité retirée après 24 h, ligne effacée à
--         30 jours (private.coach_web_orphans) ;
--       - visio qui sonne app fermée (20261203010000_visio_voip.sql) : file des push VoIP 1 jour (private.voip_outbox),
--         jetons VoIP des iPhones muets depuis 60 jours (public.push_voip_devices ; déjà purgés par push_voip_claim) ;
--       - journal de l'accès de revue d'Apple, 180 jours (private.review_access_log, 20261203020000_revue_apple.sql ;
--         déjà purgé à chaque essai par review_signin_check).
--     Les purges au passage restent en place : elles ne gênent rien.
--  2. Demande du rôle coach (public.coach_requests) : effacée 1 an après un refus ou un retrait du rôle
--     (decided_at), comme privacy.html le dit. Une demande en attente ou validée n'est jamais touchée.
--  3. Badge « Carte pro déclarée » (public.coach_cards) : effacé 1 an après un retrait par l'administrateur
--     (removed_at), et 1 an après le retrait du rôle coach (même date que la demande). Avant ce délai, la ligne
--     empêche toujours de redéclarer le même numéro (card_removed) ; ensuite, une nouvelle déclaration est possible.
--  4. Visio, identifiants du relais (private.visio_turn_grants) : 30 jours au lieu de 40, comme les appels. Ils ne
--     sont plus liés au compte (user_id mis à null) dès que leur appel est effacé (fin du suivi, blocage, purge des
--     30 jours). Pour le plafond de dépense du mois, une ligne déliée du compte et sans appel compte 20 minutes
--     (le plus long possible) : l'estimation reste du côté de la dépense. Seul cas où une ligne passe 30 jours : un
--     identifiant du 1er d'un mois de 31 jours, gardé sans compte jusqu'à la fin du mois pour le plafond.
--  5. Rôle coach retiré à un coach créé sans demande (coach_at posé à la main, 3 coachs au 01/12/2026) :
--     private.revoke_coach écrit désormais une ligne « revoked » datée (decided_at) même sans demande, pour que la
--     purge du badge et la grâce de 7 jours des élèves (private.coach_cover) aient une date. Une telle ligne n'a ni
--     nom, ni numéro, ni diplôme : ces colonnes deviennent facultatives pour le seul état « revoked ».
--  6. Sessions de connexion (auth.sessions) : chez Supabase, une session dure sans limite par défaut (les limites de
--     durée et d'inactivité sont des options payantes) ; la purge efface une session sans rafraîchissement depuis
--     90 jours (l'appareil devra se reconnecter) et le journal d'audit de Supabase Auth (auth.audit_log_entries) au-delà
--     de 90 jours.
--  7. Chaque purge est isolée (begin … exception) : une étape qui échoue n'arrête pas les autres et écrit une ligne
--     « PurgeRgpd » dans error_reports (l'étape dans le message), qui part par e-mail par la chaîne alerte-admin
--     (docs/ALERTE_MAIL.md) quand elle est en place : le nom PurgeRgpd est ajouté à la liste des alertes
--     (private.admin_alert_sent, srv_admin_alert_claim, déclencheur error_reports_admin_alert ; alerte-admin à
--     redéployer avec alert-policy.js, sinon 400 et rien ne part). Au plus un e-mail par jour.
--  Ce que la purge ne touche jamais : séances, programmes et profils, liens coach-élève, programmes envoyés, droits
--  d'accès et achats (entitlements, entitlement_claims), quel que soit leur âge (vérifié par le test).
--  Aucune donnée n'est effacée par la migration elle-même : la première purge part à l'heure suivante.
-- ═══════════════════════════════════════════════════════════

-- ── 4. Visio : identifiants du relais ────────────────────

-- Partition par compte, ou par ligne une fois le compte délié : deux participants délié ne se « coupent » pas l'un
-- l'autre (lead), chaque ligne déliée compte alors jusqu'à 20 minutes. Le reste du texte est celui de
-- 20261201010000_visio.sql.
create or replace function private.visio_relay_estimate_gb() returns numeric
  language sql stable security definer set search_path = '' as
$$
  with g as (
    select g.at, lead(g.at) over (partition by coalesce(g.user_id::text, 'ligne-' || g.id::text), g.call_id order by g.at) as next_at,
      case when c.id is null then g.at + interval '20 minutes'
           when c.state in ('ended', 'declined', 'cancelled') then coalesce(c.ended_at, g.at)
           else now() end as call_end
    from private.visio_turn_grants g
    left join public.visio_calls c on c.id = g.call_id
    where g.at >= private.visio_month_start()
  )
  select round(coalesce(sum(greatest(0, extract(epoch from
      least(coalesce(g.next_at, g.call_end), g.call_end, g.at + interval '20 minutes', now()) - g.at))), 0)
    * 1250000 / 8 / 1e9, 3)
  from g
$$;

-- Appels finis depuis plus de 30 jours effacés (inchangé) ; identifiants de plus de 30 jours effacés, sauf ceux du
-- mois en cours (seulement le 31 d'un mois), gardés sans compte pour le plafond jusqu'à la fin du mois
create or replace function private.visio_purge() returns void
  language sql security definer set search_path = '' as
$$
  delete from public.visio_calls c
  where c.created_at < now() - interval '30 days' and c.starts_at < now() - interval '30 days';
  delete from private.visio_turn_grants g
  where g.at < now() - interval '30 days' and g.at < private.visio_month_start();
  update private.visio_turn_grants g set user_id = null
  where g.at < now() - interval '30 days' and g.user_id is not null;
$$;

-- Appel effacé (lien rompu, blocage, compte supprimé, purge) : ses identifiants ne sont plus liés à un compte
create function private.visio_call_forget_grants() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  update private.visio_turn_grants g set user_id = null where g.call_id = old.id and g.user_id is not null;
  return null;
end
$$;
create trigger visio_calls_forget_grants after delete on public.visio_calls
  for each row execute function private.visio_call_forget_grants();

-- ── 5. Rôle retiré sans demande ──────────────────────────

alter table public.coach_requests alter column card_name drop not null,
  alter column card_number drop not null, alter column diploma drop not null;
alter table public.coach_requests add constraint coach_requests_filled
  check (status = 'revoked' or (card_name is not null and card_number is not null and diploma is not null));

-- Comme 20261030000000_payant_tarifs.sql, avec une ligne « revoked » datée même pour un coach créé sans demande
create or replace function private.revoke_coach(uid uuid, reason text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
begin
  update public.user_profiles p set coach_at = null where p.user_id = uid;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into public.coach_requests as r (user_id, status, reason, decided_at)
    values (uid, 'revoked', left(revoke_coach.reason, 500), now())
  on conflict (user_id) do update set status = 'revoked', reason = left(revoke_coach.reason, 500),
         decided_at = now(), updated_at = now();
  return private.coach_request_json(uid);
end
$$;

-- ── 7. Alerte d'une purge en échec ───────────────────────

alter table private.admin_alert_sent drop constraint admin_alert_sent_name_check;
alter table private.admin_alert_sent add constraint admin_alert_sent_name_check
  check (name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked', 'PurgeRgpd'));

-- Texte de 20261203030000_erreurs_en_hausse.sql, avec PurgeRgpd (jeton du jour, comme les alertes de 20261202010000), et
-- les noms de 20261203010000_visio_voip.sql (VoipTopicRefused) et 20261203020000_revue_apple.sql (ReviewAccessRevoked),
-- que 20261203030000 avait laissés de côté : la liste de la contrainte et du déclencheur est celle de 20261203020000
create or replace function public.srv_admin_alert_claim(p_name text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_name is null or p_name not in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked', 'ErreursEnHausse', 'PurgeRgpd') then
    raise exception 'name' using errcode = 'P0001';
  end if;
  if p_name = 'ErreursEnHausse' then
    update private.error_spike_state s set mail_at = now()
      where s.mail_at is null or s.mail_at <= now() - interval '1 hour'
      returning jsonb_build_object('claimed', true, 'hits_15m', s.last_hits, 'new_15m', s.last_new, 'top_build', s.last_build)
      into out;
    return coalesce(out, jsonb_build_object('claimed', false));
  end if;
  insert into private.admin_alert_sent (name, day) values (p_name, private.admin_alert_day()) on conflict do nothing;
  if not found then return jsonb_build_object('claimed', false); end if;
  out := jsonb_build_object('claimed', true);
  if p_name like 'Storage%' or p_name = 'AlerteEssai' then
    out := out || jsonb_build_object('used_bytes', (select coalesce(sum((o.metadata->>'size')::bigint), 0)
      from storage.objects o where o.metadata->>'size' ~ '^[0-9]{1,15}$'));
  end if;
  if p_name like 'Visio%' then
    begin
      out := out || jsonb_build_object('used_gb', private.visio_relay_used_gb(),
                                       'cap_gb', (select u.cap_gb from private.visio_turn_usage u limit 1));
    exception when others then null;   -- visio démontée : l'e-mail part sans chiffres
    end;
  end if;
  return out;
end
$$;


drop trigger error_reports_admin_alert on public.error_reports;
create trigger error_reports_admin_alert after insert on public.error_reports
  for each row
  when (new.build = 'serveur' and new.name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked', 'PurgeRgpd'))
  execute function private.admin_alert_notify();

-- Une ligne PurgeRgpd (l'étape en échec dans le message : lettres et _ seulement, comme le veut error_reports)
create function private.rgpd_alert(p_step text) returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  insert into public.error_reports (kind, name, message, frames, build, platform)
    values ('error', 'PurgeRgpd', 'rgpd purge: ' || regexp_replace(p_step, '[^a-z_]', '', 'g'), '[]'::jsonb, 'serveur', 'web');
exception when others then null;   -- error_reports absente ou limite atteinte : la purge continue
end
$$;

-- ── 1 à 3 et 6. Purge horaire ────────────────────────────

-- Chaque étape dans son bloc : une table absente (retour arrière d'un autre lot) est sautée sans alerte, une erreur
-- est signalée (rgpd_alert) et n'arrête pas les étapes suivantes.
create function private.rgpd_purge() returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  begin
    if to_regclass('public.error_reports') is not null then
      delete from public.error_reports r where r.last_at < now() - interval '90 days';
    end if;
  exception when others then perform private.rgpd_alert('error_reports'); end;
  begin
    if to_regclass('private.plan_ai_calls') is not null then
      delete from private.plan_ai_calls c where c.at < now() - interval '70 days';
      delete from private.plan_ai_cache c where c.at < now() - interval '30 days';
    end if;
  exception when others then perform private.rgpd_alert('plan_ai'); end;
  begin
    delete from private.coach_tier_log t where t.changed_at < now() - interval '30 days';
  exception when others then perform private.rgpd_alert('coach_tier_log'); end;
  begin
    if to_regprocedure('private.coach_photo_link_purge(uuid)') is not null then
      perform private.coach_photo_link_purge(null);
    end if;
  exception when others then perform private.rgpd_alert('coach_photo_devices'); end;
  begin
    delete from private.identity_events e where e.at < now() - interval '30 days';
  exception when others then perform private.rgpd_alert('identity_events'); end;
  begin
    delete from public.appstore_notifications n where n.at < now() - interval '30 days';
  exception when others then perform private.rgpd_alert('appstore_notifications'); end;
  begin
    delete from private.social_rate r where r.at < now() - interval '7 days';
  exception when others then perform private.rgpd_alert('social_rate'); end;
  begin
    delete from private.push_outbox o where o.created_at < now() - interval '7 days';
  exception when others then perform private.rgpd_alert('push_outbox'); end;
  begin
    if to_regclass('private.coach_web_orphans') is not null then
      delete from private.coach_web_orphans o where o.at < now() - interval '30 days';
      update private.coach_web_orphans o set identity_hash = null where o.identity_hash is not null and o.at < now() - interval '24 hours';
    end if;
  exception when others then perform private.rgpd_alert('coach_web_orphans'); end;
  begin
    if to_regclass('private.voip_outbox') is not null then
      delete from private.voip_outbox o where o.created_at < now() - interval '1 day';
      delete from public.push_voip_devices d where d.seen_at < now() - interval '60 days';
    end if;
  exception when others then perform private.rgpd_alert('voip'); end;
  begin
    if to_regclass('private.review_access_log') is not null then
      delete from private.review_access_log l where l.at < now() - interval '180 days';
    end if;
  exception when others then perform private.rgpd_alert('review_access_log'); end;
  -- Badges avant les demandes : le retrait du rôle se lit dans la demande
  begin
    if to_regclass('public.coach_cards') is not null then
      delete from public.coach_cards c
      where (c.status = 'removed' and c.removed_at < now() - interval '1 year')
         or (not private.is_coach(c.user_id)
             and exists (select 1 from public.coach_requests r
                         where r.user_id = c.user_id and r.status = 'revoked' and r.decided_at < now() - interval '1 year'));
    end if;
  exception when others then perform private.rgpd_alert('coach_cards'); end;
  begin
    delete from public.coach_requests r
    where r.status in ('rejected', 'revoked') and r.decided_at < now() - interval '1 year';
  exception when others then perform private.rgpd_alert('coach_requests'); end;
  begin
    if to_regprocedure('private.visio_purge()') is not null then
      perform private.visio_purge();
    end if;
  exception when others then perform private.rgpd_alert('visio'); end;
  -- Supabase Auth : session sans rafraîchissement depuis 90 jours (refreshed_at est un timestamp UTC sans fuseau)
  begin
    delete from auth.sessions s
    where greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC') < now() - interval '90 days';
  exception when others then perform private.rgpd_alert('auth_sessions'); end;
  begin
    if to_regclass('auth.audit_log_entries') is not null then
      delete from auth.audit_log_entries a where a.created_at < now() - interval '90 days';
    end if;
  exception when others then perform private.rgpd_alert('auth_audit_log'); end;
end
$$;

revoke all on function private.visio_relay_estimate_gb(), private.visio_purge(), private.visio_call_forget_grants(),
  private.rgpd_purge(), private.rgpd_alert(text), private.revoke_coach(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.srv_admin_alert_claim(text) from public, anon, authenticated, service_role;
grant execute on function public.srv_admin_alert_claim(text) to service_role;

-- Chaque heure (minute 11) avec pg_cron, disponible sur Supabase. Sans l'extension (Postgres local des tests), la
-- fonction s'appelle à la main. cron.schedule avec un nom remplace la tâche du même nom : rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-rgpd-horaire', '11 * * * *', $job$select private.rgpd_purge()$job$);
  end if;
end
$cron$;
