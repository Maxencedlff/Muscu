-- ═══════════════════════════════════════════════════════════
--  Durées de conservation tenues par le serveur (01/12/2026, relecture RGPD, écarts 9.3, 9.4, 9.6, 9.7 et 9.8).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. À appliquer APRÈS toutes les migrations précédentes du
--  dépôt : elle s'appuie sur leurs tables (visio, import aidé par l'IA, rapports d'erreur, ordinateurs reliés).
--  Retour arrière : supabase/rollback/20261202030000_rgpd_durees_down.sql.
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
--         30 jours (private.coach_web_orphans).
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

-- ── 1 à 3. Purge horaire ─────────────────────────────────

-- Chaque purge ne tourne que si sa table est là : un retour arrière d'un autre lot (import IA, rapports d'erreur…)
-- n'arrête pas les autres purges.
create function private.rgpd_purge() returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  if to_regclass('public.error_reports') is not null then
    delete from public.error_reports r where r.last_at < now() - interval '90 days';
  end if;
  if to_regclass('private.plan_ai_calls') is not null then
    delete from private.plan_ai_calls c where c.at < now() - interval '70 days';
    delete from private.plan_ai_cache c where c.at < now() - interval '30 days';
  end if;
  delete from private.coach_tier_log t where t.changed_at < now() - interval '30 days';
  if to_regprocedure('private.coach_photo_link_purge(uuid)') is not null then
    perform private.coach_photo_link_purge(null);
  end if;
  delete from private.identity_events e where e.at < now() - interval '30 days';
  delete from public.appstore_notifications n where n.at < now() - interval '30 days';
  delete from private.social_rate r where r.at < now() - interval '7 days';
  delete from private.push_outbox o where o.created_at < now() - interval '7 days';
  if to_regclass('private.coach_web_orphans') is not null then
    delete from private.coach_web_orphans o where o.at < now() - interval '30 days';
    update private.coach_web_orphans o set identity_hash = null where o.identity_hash is not null and o.at < now() - interval '24 hours';
  end if;
  -- Badges avant les demandes : le retrait du rôle se lit dans la demande
  if to_regclass('public.coach_cards') is not null then
    delete from public.coach_cards c
    where (c.status = 'removed' and c.removed_at < now() - interval '1 year')
       or (not private.is_coach(c.user_id)
           and exists (select 1 from public.coach_requests r
                       where r.user_id = c.user_id and r.status = 'revoked' and r.decided_at < now() - interval '1 year'));
  end if;
  delete from public.coach_requests r
  where r.status in ('rejected', 'revoked') and r.decided_at < now() - interval '1 year';
  if to_regprocedure('private.visio_purge()') is not null then
    perform private.visio_purge();
  end if;
end
$$;

revoke all on function private.visio_relay_estimate_gb(), private.visio_purge(), private.visio_call_forget_grants(),
  private.rgpd_purge() from public, anon, authenticated, service_role;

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
