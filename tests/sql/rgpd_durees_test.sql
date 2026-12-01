-- Vérifications de 20261202030000_rgpd_durees.sql (durées de conservation tenues par le serveur), lancées par
-- tests/sql/run.sh. Postgres local jetable, rien n'est envoyé au projet Supabase.
-- Chaque ligne est posée « juste avant » et « juste après » sa durée (dates relatives à now(), jamais une date en dur :
-- le test ne dépend pas du jour où il tourne), puis private.rgpd_purge() est lancée à la main (pg_cron absent ici).
-- Comptes simulés …00000000d9a0 à …d9a6 : A refusé il y a plus d'un an, B refusé il y a moins d'un an, C coach retiré
-- il y a plus d'un an, D coach actif, E en attente depuis longtemps, S élève de D (visio), F badge retiré récemment.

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

insert into auth.users (id) select pg_temp.du(c) from unnest(array['0', '1', '2', '3', '4', '5', '6']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  (pg_temp.du('0'), 'ana.rg', '🦁', null), (pg_temp.du('1'), 'ben.rg', '🦊', null), (pg_temp.du('2'), 'cam.rg', '🐼', null),
  (pg_temp.du('3'), 'dan.rg', '🐻', now()), (pg_temp.du('4'), 'eva.rg', '⭐', null), (pg_temp.du('5'), 'sam.rg', '🌊', null),
  (pg_temp.du('6'), 'fay.rg', '🦅', now());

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

-- Rejouable : une seconde purge ne casse rien
do $$ begin perform private.rgpd_purge(); end $$;

-- Comptes et lignes du test retirés (les autres lots comptent les comptes, les coachs et les rapports d'erreur)
delete from public.error_reports where name in ('RgpdVieux', 'RgpdRecent');
delete from private.plan_ai_cache where key in (repeat('a', 64), repeat('b', 64));
delete from public.appstore_notifications where notification_uuid like 'rgpd-%';
delete from private.coach_web_orphans where at > now() - interval '32 days' and at < now() - interval '22 hours';
delete from auth.users where id in (select pg_temp.du(c) from unnest(array['0', '1', '2', '3', '4', '5', '6']) c);
