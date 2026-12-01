-- Vérifications de 20261203050000_rgpd_durees.sql (durées de conservation tenues par le serveur), lancées par
-- tests/sql/run.sh. Postgres local jetable, rien n'est envoyé au projet Supabase.
-- Chaque ligne est posée « juste avant » et « juste après » sa durée (dates relatives à now(), jamais une date en dur :
-- le test ne dépend pas du jour où il tourne), puis private.rgpd_purge() est lancée à la main (pg_cron absent ici).
-- Comptes simulés …00000000d9a0 à …d9a6 : A refusé il y a plus d'un an, B refusé il y a moins d'un an, C coach retiré
-- il y a plus d'un an, D coach actif, E en attente depuis longtemps, S élève de D (visio), F badge retiré récemment,
-- G coach créé sans demande (coach_at posé à la main) puis retiré, H élève de longue date de D (ce qui reste).

create function pg_temp.du(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000000d9a' || c)::uuid $$;

-- ── Droits : rien d'exécutable par l'API ─────────────────
do $$
declare r text; f text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    foreach f in array array['private.rgpd_purge()', 'private.visio_call_forget_grants()', 'private.visio_purge()',
                             'private.visio_relay_estimate_gb()'] loop
      if has_function_privilege(r, f, 'execute') then raise '% exécute %', r, f; end if;
    end loop;
  end loop;
  if not exists (select 1 from pg_trigger where tgname = 'visio_calls_forget_grants' and tgrelid = 'public.visio_calls'::regclass) then
    raise 'déclencheur visio_calls_forget_grants absent'; end if;
end $$;

insert into auth.users (id) select pg_temp.du(c) from unnest(array['0', '1', '2', '3', '4', '5', '6', '7', '8']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  (pg_temp.du('0'), 'ana.rg', '🦁', null), (pg_temp.du('1'), 'ben.rg', '🦊', null), (pg_temp.du('2'), 'cam.rg', '🐼', null),
  (pg_temp.du('3'), 'dan.rg', '🐻', now()), (pg_temp.du('4'), 'eva.rg', '⭐', null), (pg_temp.du('5'), 'sam.rg', '🌊', null),
  (pg_temp.du('6'), 'fay.rg', '🦅', now()), (pg_temp.du('7'), 'gil.rg', '🐺', now()), (pg_temp.du('8'), 'hugo.rg', '🐯', null);

-- ── Coach créé sans demande, puis rôle retiré : une ligne « revoked » datée, sans nom ni numéro ──
insert into public.coach_cards (user_id, card_number, status, declared_at) values (pg_temp.du('7'), '07526ED0007', 'declared', now() - interval '2 years');
do $$
declare r public.coach_requests;
begin
  if exists (select 1 from public.coach_requests where user_id = pg_temp.du('7')) then raise 'G a déjà une demande'; end if;
  perform private.revoke_coach(pg_temp.du('7'), 'Carte expirée');
  select * into r from public.coach_requests where user_id = pg_temp.du('7');
  if r.status is distinct from 'revoked' or r.decided_at is null or r.decided_at < now() - interval '1 minute'
     or r.card_name is not null or r.card_number is not null or r.diploma is not null or r.reason <> 'Carte expirée' then
    raise 'coach sans demande retiré : %', row_to_json(r); end if;
  if private.is_coach(pg_temp.du('7')) then raise 'G encore coach'; end if;
  -- Une demande ordinaire garde ses champs obligatoires
  begin
    insert into public.coach_requests (user_id, status) values (pg_temp.du('8'), 'rejected');
    raise 'demande refusée sans nom acceptée';
  exception when check_violation then null;
  end;
end $$;
-- Un an et un jour plus tard (dates reculées), la purge efface la ligne et le badge
update public.coach_requests set decided_at = now() - interval '1 year 1 day' where user_id = pg_temp.du('7');

-- ── Ce que la purge ne touche jamais, même vieux de 3 ans ──
insert into public.sessions (user_id, id, data, client_mod, updated_at)
  values (pg_temp.du('8'), 'rgpd-3-ans', '{"date": 1, "exercises": []}', now() - interval '3 years', now() - interval '3 years');
insert into public.profiles (user_id, doc, updated_at) values (pg_temp.du('8'), '{"programmes": [{"id": "p-rgpd"}]}', now() - interval '3 years')
  on conflict (user_id) do update set doc = excluded.doc, updated_at = excluded.updated_at;
insert into public.coach_links (student_id, coach_id, created_at) values (pg_temp.du('8'), pg_temp.du('3'), now() - interval '3 years');
insert into public.entitlement_claims (original_transaction_id, user_id, product_id, kind, expires_at, event_at, created_at, updated_at)
  values ('rgpd-3-ans', pg_temp.du('8'), 'com.mdlf.training.pro.yearly', 'sub', now() - interval '2 years', now() - interval '3 years',
          now() - interval '3 years', now() - interval '3 years');
insert into public.entitlements (user_id, status, product_id, expires_at, updated_at)
  values (pg_temp.du('8'), 'expired', 'com.mdlf.training.pro.yearly', now() - interval '2 years', now() - interval '3 years')
  on conflict (user_id) do update set status = excluded.status, updated_at = excluded.updated_at;

-- ── Sessions de connexion de Supabase Auth : 90 jours sans rafraîchissement ──
insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at) values
  ('00000000-0000-0000-0000-0000000d9b01', pg_temp.du('8'), now() - interval '200 days', now() - interval '91 days',
   (now() - interval '91 days') at time zone 'UTC'),
  ('00000000-0000-0000-0000-0000000d9b02', pg_temp.du('8'), now() - interval '200 days', now() - interval '200 days',
   (now() - interval '1 day') at time zone 'UTC'),
  ('00000000-0000-0000-0000-0000000d9b03', pg_temp.du('8'), now() - interval '10 days', now() - interval '10 days', null);

-- ── Demandes du rôle coach et badges ─────────────────────
insert into public.coach_requests (user_id, card_name, card_number, diploma, status, decided_at) values
  (pg_temp.du('0'), 'Ana R', 'RGPD0001', 'BPJEPS', 'rejected', now() - interval '1 year 1 day'),
  (pg_temp.du('1'), 'Ben R', 'RGPD0002', 'BPJEPS', 'rejected', now() - interval '1 year' + interval '1 day'),
  (pg_temp.du('2'), 'Cam R', 'RGPD0003', 'BPJEPS', 'revoked',  now() - interval '1 year 1 day'),
  (pg_temp.du('3'), 'Dan R', 'RGPD0004', 'BPJEPS', 'approved', now() - interval '3 years'),
  (pg_temp.du('6'), 'Fay R', 'RGPD0006', 'BPJEPS', 'approved', now() - interval '3 years');
insert into public.coach_requests (user_id, card_name, card_number, diploma, created_at) values
  (pg_temp.du('4'), 'Eva R', 'RGPD0005', 'BPJEPS', now() - interval '3 years');
insert into public.coach_cards (user_id, card_number, status, declared_at, removed_at) values
  (pg_temp.du('2'), '07526ED0003', 'declared', now() - interval '2 years', null),                  -- ex-coach, rôle retiré > 1 an
  (pg_temp.du('3'), '07526ED0004', 'removed',  now() - interval '2 years', now() - interval '1 year 1 day'),
  (pg_temp.du('6'), '07526ED0006', 'removed',  now() - interval '2 years', now() - interval '1 year' + interval '1 day');

-- ── Traces techniques : une ligne au-delà de sa durée, une en deçà ──
insert into public.error_reports (kind, name, message, frames, build, platform) values
  ('error', 'RgpdVieux', 'rgpd: ancien', '[]', 'serveur', 'web'), ('error', 'RgpdRecent', 'rgpd: recent', '[]', 'serveur', 'web');
update public.error_reports set first_at = now() - interval '91 days', last_at = now() - interval '91 days' where name = 'RgpdVieux';
update public.error_reports set first_at = now() - interval '200 days', last_at = now() - interval '89 days' where name = 'RgpdRecent';
insert into private.plan_ai_calls (user_id, import_id, model, at, reserved_usd)
  select pg_temp.du('0'), gen_random_uuid(), (select p.model from private.plan_ai_prices p limit 1), now() - d, 0.01
  from unnest(array[interval '71 days', interval '69 days']) d;
insert into private.plan_ai_cache (key, value, at) values
  (repeat('a', 64), '{}', now() - interval '31 days'), (repeat('b', 64), '{}', now() - interval '29 days');
insert into private.coach_tier_log (coach_id, old_limit, changed_at) values
  (pg_temp.du('3'), 25, now() - interval '31 days'), (pg_temp.du('3'), 50, now() - interval '29 days');
insert into private.identity_events (user_id, provider, event, at) values
  (pg_temp.du('0'), 'rgpd-vieux', 'linked', now() - interval '31 days'), (pg_temp.du('0'), 'rgpd-recent', 'linked', now() - interval '29 days');
insert into public.appstore_notifications (notification_uuid, at) values
  ('rgpd-vieux', now() - interval '31 days'), ('rgpd-recent', now() - interval '29 days');
insert into private.social_rate (user_id, action, at) values
  (pg_temp.du('0'), 'rgpd_vieux', now() - interval '8 days'), (pg_temp.du('0'), 'rgpd_recent', now() - interval '6 days');
insert into private.push_outbox (recipient, kind, actor, ref, created_at) values
  (pg_temp.du('1'), 'reaction', pg_temp.du('0'), 'rgpd-vieux', now() - interval '8 days'),
  (pg_temp.du('1'), 'reaction', pg_temp.du('0'), 'rgpd-recent', now() - interval '6 days');
insert into private.coach_web_orphans (provider, identity_hash, at) values
  ('google', repeat('c', 64), now() - interval '31 days'), ('google', repeat('d', 64), now() - interval '25 hours'),
  ('apple', repeat('e', 64), now() - interval '23 hours');

-- ── Visio : un appel, ses identifiants de relais, et des identifiants anciens ──
insert into public.coach_links (student_id, coach_id) values (pg_temp.du('5'), pg_temp.du('3'));
insert into public.visio_calls (student_id, coach_id, kind, state, by_coach)
  values (pg_temp.du('5'), pg_temp.du('3'), 'instant', 'live', true);
insert into private.visio_turn_grants (user_id, call_id, at)
  select u, (select c.id from public.visio_calls c where c.student_id = pg_temp.du('5')), now() - interval '1 minute'
  from unnest(array[pg_temp.du('5'), pg_temp.du('3')]) u;
insert into private.visio_turn_grants (user_id, call_id, at) values
  (pg_temp.du('5'), '00000000-0000-0000-0000-0000000d9a31', now() - interval '31 days'),
  (pg_temp.du('5'), '00000000-0000-0000-0000-0000000d9a29', now() - interval '29 days');

do $$
declare n int;
begin
  -- Rien n'est effacé tant que la purge n'a pas tourné (la migration n'efface rien elle-même)
  if (select count(*) from public.coach_requests r where r.user_id in (pg_temp.du('0'), pg_temp.du('2'))) <> 2 then
    raise 'demandes effacées avant la purge'; end if;

  -- Fin du suivi : les identifiants de l'appel ne sont plus liés à un compte, aussitôt
  delete from public.coach_links where student_id = pg_temp.du('5');
  if exists (select 1 from public.visio_calls c where c.student_id = pg_temp.du('5')) then raise 'appel resté après la fin du suivi'; end if;
  if exists (select 1 from private.visio_turn_grants g where g.at > now() - interval '1 hour' and g.user_id in (pg_temp.du('5'), pg_temp.du('3'))) then
    raise 'identifiants encore liés au compte après la fin du suivi'; end if;
  if (select count(*) from private.visio_turn_grants g where g.at > now() - interval '1 hour' and g.user_id is null) < 2 then
    raise 'identifiants de l''appel effacés au lieu d''être déliés (plafond du mois)'; end if;

  perform private.rgpd_purge();

  -- Demande coach : 1 an après un refus ou un retrait ; jamais en attente ni validée
  if exists (select 1 from public.coach_requests r where r.user_id in (pg_temp.du('0'), pg_temp.du('2'))) then raise 'demande refusée ou retirée il y a plus d''un an gardée'; end if;
  if (select count(*) from public.coach_requests r where r.user_id in (pg_temp.du('1'), pg_temp.du('3'), pg_temp.du('4'), pg_temp.du('6'))) <> 4 then
    raise 'demande effacée trop tôt (refus récent, validée ou en attente)'; end if;
  -- Badge : 1 an après un retrait par l'administrateur ou du rôle coach
  if exists (select 1 from public.coach_cards c where c.user_id in (pg_temp.du('2'), pg_temp.du('3'))) then raise 'badge retiré il y a plus d''un an gardé'; end if;
  if not exists (select 1 from public.coach_cards c where c.user_id = pg_temp.du('6') and c.status = 'removed') then raise 'badge retiré récemment effacé trop tôt'; end if;

  -- Coach sans demande retiré il y a plus d'un an : demande et badge effacés
  if exists (select 1 from public.coach_requests where user_id = pg_temp.du('7')) or exists (select 1 from public.coach_cards where user_id = pg_temp.du('7')) then
    raise 'coach sans demande : ligne ou badge gardés après 1 an'; end if;
  -- Jamais touchés
  if not exists (select 1 from public.sessions where user_id = pg_temp.du('8') and id = 'rgpd-3-ans') then raise 'séance de 3 ans effacée'; end if;
  if not exists (select 1 from public.profiles where user_id = pg_temp.du('8') and doc ? 'programmes') then raise 'programmes de 3 ans effacés'; end if;
  if not exists (select 1 from public.coach_links where student_id = pg_temp.du('8')) then raise 'lien coach de 3 ans effacé'; end if;
  if not exists (select 1 from public.entitlement_claims where original_transaction_id = 'rgpd-3-ans') then raise 'achat de 3 ans effacé'; end if;
  if not exists (select 1 from public.entitlements where user_id = pg_temp.du('8')) then raise 'droit d''accès de 3 ans effacé'; end if;
  -- Sessions de connexion : 90 jours sans rafraîchissement
  if (select array_agg(id::text order by id) from auth.sessions where user_id = pg_temp.du('8'))
     is distinct from array['00000000-0000-0000-0000-0000000d9b02', '00000000-0000-0000-0000-0000000d9b03'] then
    raise 'sessions de connexion : %', (select array_agg(id) from auth.sessions where user_id = pg_temp.du('8')); end if;
  -- Aucune étape n'a échoué
  if exists (select 1 from public.error_reports where name = 'PurgeRgpd') then
    raise 'purge en échec : %', (select array_agg(message) from public.error_reports where name = 'PurgeRgpd'); end if;

  -- Traces techniques
  if exists (select 1 from public.error_reports where name = 'RgpdVieux') or not exists (select 1 from public.error_reports where name = 'RgpdRecent') then
    raise 'rapports d''erreur : 90 jours'; end if;
  select count(*) into n from private.plan_ai_calls c where c.user_id = pg_temp.du('0');
  if n <> 1 or exists (select 1 from private.plan_ai_calls c where c.user_id = pg_temp.du('0') and c.at < now() - interval '70 days') then raise 'import IA : 70 jours'; end if;
  if exists (select 1 from private.plan_ai_cache where key = repeat('a', 64)) or not exists (select 1 from private.plan_ai_cache where key = repeat('b', 64)) then
    raise 'cache de l''import IA : 30 jours'; end if;
  if (select array_agg(old_limit) from private.coach_tier_log where coach_id = pg_temp.du('3')) is distinct from array[50] then raise 'changement de formule : 30 jours'; end if;
  if (select array_agg(provider) from private.identity_events where user_id = pg_temp.du('0')) is distinct from array['rgpd-recent'] then raise 'journal des connexions : 30 jours'; end if;
  if exists (select 1 from public.appstore_notifications where notification_uuid = 'rgpd-vieux')
     or not exists (select 1 from public.appstore_notifications where notification_uuid = 'rgpd-recent') then raise 'notifications d''Apple : 30 jours'; end if;
  if (select array_agg(action) from private.social_rate where user_id = pg_temp.du('0')) is distinct from array['rgpd_recent'] then raise 'limites de fréquence : 7 jours'; end if;
  if (select array_agg(ref) from private.push_outbox where recipient = pg_temp.du('1')) is distinct from array['rgpd-recent'] then raise 'file des notifications : 7 jours'; end if;
  if exists (select 1 from private.coach_web_orphans where identity_hash = repeat('c', 64) or identity_hash = repeat('d', 64))
     or not exists (select 1 from private.coach_web_orphans where identity_hash = repeat('e', 64))
     or (select count(*) from private.coach_web_orphans where at < now() - interval '30 days') <> 0 then raise 'comptes vides du site coach : 24 h, 30 jours'; end if;

  -- Visio : 30 jours ; le 31 d'un mois, l'identifiant du 1er reste sans compte jusqu'à la fin du mois
  if not exists (select 1 from private.visio_turn_grants g where g.call_id = '00000000-0000-0000-0000-0000000d9a29' and g.user_id = pg_temp.du('5')) then
    raise 'identifiant de 29 jours effacé ou délié'; end if;
  if now() - interval '31 days' < private.visio_month_start() then
    if exists (select 1 from private.visio_turn_grants g where g.call_id = '00000000-0000-0000-0000-0000000d9a31') then raise 'identifiant de 31 jours gardé'; end if;
  elsif exists (select 1 from private.visio_turn_grants g where g.call_id = '00000000-0000-0000-0000-0000000d9a31' and g.user_id is not null) then
    raise 'identifiant de 31 jours (mois en cours) encore lié au compte';
  end if;
  if exists (select 1 from private.visio_turn_grants g where g.at < now() - interval '30 days' and g.user_id is not null) then
    raise 'identifiant de plus de 30 jours lié à un compte'; end if;
end $$;

-- ── Plafond du relais : une ligne déliée compte jusqu'à 20 minutes, jamais coupée par l'autre participant ──
do $$
declare ms timestamptz := private.visio_month_start(); t1 timestamptz; id uuid := gen_random_uuid(); e numeric;
begin
  delete from private.visio_turn_grants;
  t1 := greatest(now() - interval '30 minutes', ms);
  -- Les deux participants d'un appel effacé, déliés : chacun compte (avant la migration, le premier s'arrêtait au second)
  insert into private.visio_turn_grants (user_id, call_id, at) values (null, id, t1), (null, id, t1 + (least(interval '5 minutes', (now() - t1) / 2)));
  e := private.visio_relay_estimate_gb();
  if e <> round((least(1200, extract(epoch from now() - t1))
                 + least(1200, extract(epoch from now() - (t1 + least(interval '5 minutes', (now() - t1) / 2))))) * 1250000 / 8 / 1e9, 3) then
    raise 'estimation de deux identifiants déliés : %', e; end if;
  delete from private.visio_turn_grants;
end $$;

-- ── Une étape en échec : alerte PurgeRgpd (chaîne alerte-admin), les autres étapes passent quand même ──
do $$ begin
  if pg_get_triggerdef((select oid from pg_trigger where tgname = 'error_reports_admin_alert')) !~ 'PurgeRgpd' then raise 'PurgeRgpd absent du déclencheur d''alerte'; end if;
  if not exists (select 1 from pg_constraint where conname = 'admin_alert_sent_name_check' and pg_get_constraintdef(oid) ~ 'PurgeRgpd') then
    raise 'PurgeRgpd refusé par admin_alert_sent'; end if;
end $$;
begin;
alter table private.push_outbox rename column created_at to created_x;
insert into private.social_rate (user_id, action, at) values (pg_temp.du('0'), 'rgpd_echec', now() - interval '8 days');
do $$
declare j jsonb;
begin
  perform private.rgpd_purge();
  if not exists (select 1 from public.error_reports where name = 'PurgeRgpd' and message = 'rgpd purge: push_outbox' and build = 'serveur') then
    raise 'étape en échec sans alerte PurgeRgpd'; end if;
  if exists (select 1 from private.social_rate where action = 'rgpd_echec') then raise 'les étapes suivantes n''ont pas tourné'; end if;
  if exists (select 1 from public.error_reports where name = 'PurgeRgpd' and message <> 'rgpd purge: push_outbox') then raise 'autre étape en échec'; end if;
  -- Jeton du jour pour l'e-mail (alerte-admin)
  j := public.srv_admin_alert_claim('PurgeRgpd');
  if not (j ->> 'claimed')::boolean or (public.srv_admin_alert_claim('PurgeRgpd') ->> 'claimed')::boolean then raise 'jeton du jour PurgeRgpd : %', j; end if;
end $$;
rollback;

-- Rejouable : une seconde purge ne casse rien
do $$ begin perform private.rgpd_purge(); end $$;

-- Comptes et lignes du test retirés (les autres lots comptent les comptes, les coachs et les rapports d'erreur)
delete from public.error_reports where name in ('RgpdVieux', 'RgpdRecent');
delete from private.plan_ai_cache where key in (repeat('a', 64), repeat('b', 64));
delete from public.appstore_notifications where notification_uuid like 'rgpd-%';
delete from private.coach_web_orphans where at > now() - interval '32 days' and at < now() - interval '22 hours';
delete from auth.users where id in (select pg_temp.du(c) from unnest(array['0', '1', '2', '3', '4', '5', '6', '7', '8']) c);
