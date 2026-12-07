-- Vérifications de supabase/migrations/20261201010000_visio.sql (lancées par tests/sql/run.sh) : droits (aucun accès
-- direct à la table, RPC pour authenticated seulement, visio_turn_grant pour service_role seulement), appel immédiat
-- (qui peut appeler qui, réponse par l'appelé seulement, sonnerie de 45 s, raccrocher), visio planifiée (créneau,
-- chevauchement, limites, réponse de l'élève, annulation, fenêtre pour rejoindre), canaux Realtime (lire et écrire :
-- seulement les deux participants d'un appel joignable ; « ça sonne » : son coach ou ses élèves), blocage, rôle retiré,
-- lien rompu (appels effacés). Chaque bloc échoue (raise) si la règle n'est pas tenue.
-- Comptes simulés : K coach de S et T ; L coach de W ; U ni coach ni élève.

create function pg_temp.vu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000005' || translate(c, 'klstuw', '123456') || '0')::uuid $$;
create function pg_temp.vlogin(c text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.vu(c)::text, ''), false) $$;
create function pg_temp.verr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
-- Le serveur Realtime pose le sujet du canal avant de lire les politiques
create function pg_temp.vtopic(t text) returns void language sql as
$$ select set_config('realtime.topic', t, false) $$;
grant execute on function pg_temp.vu(text), pg_temp.vlogin(text), pg_temp.verr(text), pg_temp.vtopic(text) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.vu(c) from unnest(array['k', 'l', 's', 't', 'u', 'w']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  (pg_temp.vu('k'), 'kim.vi', '🦁', now()), (pg_temp.vu('l'), 'lou.vi', '🦊', now()),
  (pg_temp.vu('s'), 'sol.vi', '🦅', null), (pg_temp.vu('t'), 'tom.vi', '🐼', null),
  (pg_temp.vu('u'), 'uma.vi', '⭐', null), (pg_temp.vu('w'), 'wil.vi', '🌊', null);
insert into public.coach_links (student_id, coach_id) values
  (pg_temp.vu('s'), pg_temp.vu('k')), (pg_temp.vu('t'), pg_temp.vu('k')), (pg_temp.vu('w'), pg_temp.vu('l'));
-- Messages Realtime déjà relayés (le serveur Realtime les écrit lui-même). Comme chez Supabase, les politiques lisent le
-- sujet du canal (realtime.topic()), pas celui de la ligne : « lire » = au moins une ligne visible pour ce sujet
insert into realtime.messages (topic, extension, payload, event, private) values
  ('visio-u:' || pg_temp.vu('s'), 'broadcast', '{}', 'ring', true);

-- ── Droits ───────────────────────────────────────────────
do $$ begin
  if has_table_privilege('authenticated', 'public.visio_calls', 'select') or has_table_privilege('anon', 'public.visio_calls', 'select')
     or has_table_privilege('authenticated', 'public.visio_calls', 'insert') or has_table_privilege('service_role', 'public.visio_calls', 'select') then
    raise 'accès direct à visio_calls'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.visio_calls'::regclass) then raise 'RLS de visio_calls'; end if;
  if has_function_privilege('anon', 'public.visio_call(uuid)', 'execute') or has_function_privilege('anon', 'public.visio_list()', 'execute') then
    raise 'anon peut appeler les RPC de la visio'; end if;
  if not has_function_privilege('authenticated', 'public.visio_call(uuid)', 'execute') then raise 'authenticated sans visio_call'; end if;
  if has_function_privilege('authenticated', 'public.visio_turn_grant(uuid, uuid, numeric, numeric)', 'execute')
     or not has_function_privilege('service_role', 'public.visio_turn_grant(uuid, uuid, numeric, numeric)', 'execute') then
    raise 'visio_turn_grant : service_role seulement'; end if;
  if has_function_privilege('authenticated', 'private.visio_joinable(public.visio_calls)', 'execute')
     or has_function_privilege('authenticated', 'private.visio_pair(uuid, uuid)', 'execute') then
    raise 'fonctions privées exécutables par l''API'; end if;
  if has_schema_privilege('anon', 'visio_rls', 'usage') then raise 'anon voit visio_rls'; end if;
  if not (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where p.proname like 'visio%' and n.nspname = 'public') then
    raise 'RPC de la visio : security definer et search_path vide'; end if;
  if (select count(*) from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname like 'visio%') <> 2 then
    raise 'politiques Realtime de la visio'; end if;
end $$;

set role authenticated;

-- ── Appel immédiat ───────────────────────────────────────
do $$
declare j jsonb; id uuid;
begin
  -- Sans compte
  perform set_config('request.jwt.claim.sub', '', false);
  if pg_temp.verr('select public.visio_call(null)') <> 'not_found' then raise 'appel sans compte'; end if;
  -- Ni coach ni élève : rien à appeler
  perform pg_temp.vlogin('u');
  if pg_temp.verr('select public.visio_call(null)') <> 'not_found' then raise 'U appelle sans coach'; end if;
  if pg_temp.verr(format('select public.visio_call(%L)', pg_temp.vu('s'))) <> 'not_found' then raise 'U appelle un élève d''un autre'; end if;
  -- Un coach n'appelle que SES élèves
  perform pg_temp.vlogin('l');
  if pg_temp.verr(format('select public.visio_call(%L)', pg_temp.vu('s'))) <> 'not_found' then raise 'L appelle S (élève de K)'; end if;
  -- Un élève n'appelle que son coach (et pas un autre élève)
  perform pg_temp.vlogin('t');
  if pg_temp.verr(format('select public.visio_call(%L)', pg_temp.vu('s'))) <> 'not_found' then raise 'T appelle S'; end if;
  -- K appelle S
  perform pg_temp.vlogin('k');
  j := public.visio_call(pg_temp.vu('s'));
  id := (j ->> 'id')::uuid;
  if j ->> 'state' <> 'ringing' or j ->> 'kind' <> 'instant' or (j ->> 'mine')::boolean is not true
     or (j ->> 'as_coach')::boolean is not true or (j ->> 'with')::uuid <> pg_temp.vu('s') then raise 'appel de K : %', j; end if;
  -- L'appelant ne répond pas à son propre appel
  if pg_temp.verr(format('select public.visio_answer(%L, true)', id)) <> 'not_found' then raise 'K répond à son appel'; end if;
  -- T ne voit pas l'appel de S, ni ne peut y répondre
  perform pg_temp.vlogin('t');
  if jsonb_array_length(public.visio_list() -> 'calls') <> 0 then raise 'T voit l''appel de S'; end if;
  if pg_temp.verr(format('select public.visio_answer(%L, true)', id)) <> 'not_found' then raise 'T répond à l''appel de S'; end if;
  -- S le voit sonner et répond
  perform pg_temp.vlogin('s');
  j := public.visio_list() -> 'calls' -> 0;
  if j ->> 'state' <> 'ringing' or (j ->> 'mine')::boolean or (j ->> 'with')::uuid <> pg_temp.vu('k') then raise 'S ne voit pas l''appel : %', j; end if;
  j := public.visio_answer(id, true);
  if j ->> 'state' <> 'live' or j ->> 'answered_at' is null then raise 'réponse : %', j; end if;
  -- Raccrocher : fini pour les deux
  perform public.visio_hangup(id);
  perform pg_temp.vlogin('k');
  if jsonb_array_length(public.visio_list() -> 'calls') <> 0 then raise 'appel fini encore listé'; end if;
  perform public.visio_hangup(id);   -- silencieux une seconde fois
  -- Refus
  perform pg_temp.vlogin('s');
  id := (public.visio_call(null) ->> 'id')::uuid;   -- S appelle son coach
  perform pg_temp.vlogin('k');
  if (public.visio_answer(id, false) ->> 'state') <> 'declined' then raise 'refus'; end if;
  -- Un nouvel appel termine celui qui sonnait encore entre eux
  id := (public.visio_call(pg_temp.vu('s')) ->> 'id')::uuid;
  perform public.visio_call(pg_temp.vu('s'));
end $$;
reset role;
do $$ begin
  if (select count(*) from public.visio_calls v where v.student_id = pg_temp.vu('s') and v.state = 'ringing') <> 1 then
    raise 'deux appels sonnent'; end if;
end $$;

-- Sonnerie de 45 s : ensuite « missed », plus joignable
reset role;
update public.visio_calls set created_at = now() - interval '46 seconds' where state = 'ringing';
set role authenticated;
do $$
declare id uuid;
begin
  perform pg_temp.vlogin('s');
  -- Depuis 20261207040000_visio_manques.sql : listé seulement comme manqué, plus jamais comme un appel qui sonne
  if exists (select 1 from jsonb_array_elements(public.visio_list() -> 'calls') e where e ->> 'state' <> 'missed') then raise 'appel manqué encore listé'; end if;
  if pg_temp.verr('select count(*) from public.visio_calls') not like 'permission denied%' then raise 'table lisible'; end if;
end $$;
reset role;
do $$
declare id uuid := (select v.id from public.visio_calls v where v.state = 'ringing');
begin
  set local role authenticated;
  perform pg_temp.vlogin('s');
  if pg_temp.verr(format('select public.visio_answer(%L, true)', id)) <> 'not_found' then raise 'réponse après 45 s'; end if;
end $$;

-- ── Visio planifiée ──────────────────────────────────────
set role authenticated;
do $$
declare j jsonb; id uuid; id2 uuid;
begin
  -- Seul le coach propose
  perform pg_temp.vlogin('s');
  if pg_temp.verr(format('select public.visio_propose(%L, now() + interval ''1 day'', 30)', pg_temp.vu('s'))) <> 'not_found' then raise 'S propose'; end if;
  if pg_temp.verr('select public.visio_propose(null, now() + interval ''1 day'', 30)') <> 'not_found' then raise 'S propose (null)'; end if;
  perform pg_temp.vlogin('k');
  -- Créneau : de 5 minutes à 60 jours, 15 à 120 minutes
  if pg_temp.verr(format('select public.visio_propose(%L, now() + interval ''1 minute'', 30)', pg_temp.vu('s'))) <> 'invalid_slot' then raise 'trop tôt'; end if;
  if pg_temp.verr(format('select public.visio_propose(%L, now() + interval ''61 days'', 30)', pg_temp.vu('s'))) <> 'invalid_slot' then raise 'trop loin'; end if;
  if pg_temp.verr(format('select public.visio_propose(%L, now() + interval ''1 day'', 10)', pg_temp.vu('s'))) <> 'invalid_slot' then raise 'trop court'; end if;
  if pg_temp.verr(format('select public.visio_propose(%L, now() + interval ''1 day'', 121)', pg_temp.vu('s'))) <> 'invalid_slot' then raise 'trop long'; end if;
  j := public.visio_propose(pg_temp.vu('s'), date_trunc('hour', now()) + interval '1 day 2 hours', 30);
  id := (j ->> 'id')::uuid;
  if j ->> 'state' <> 'proposed' or j ->> 'kind' <> 'scheduled' then raise 'proposition : %', j; end if;
  -- Chevauchement avec une autre visio du même coach (même avec un autre élève)
  if pg_temp.verr(format('select public.visio_propose(%L, %L::timestamptz + interval ''15 minutes'', 30)', pg_temp.vu('t'), j ->> 'starts_at')) <> 'overlap' then
    raise 'chevauchement accepté'; end if;
  -- Juste après : permis
  id2 := (public.visio_propose(pg_temp.vu('t'), (j ->> 'starts_at')::timestamptz + interval '30 minutes', 30) ->> 'id')::uuid;
  -- Pas encore joignable (demain), ni par le coach ni par l'élève
  if pg_temp.verr(format('select public.visio_join(%L)', id)) <> 'not_found' then raise 'rejoint trop tôt'; end if;
  -- Le coach ne répond pas à sa propre proposition ; T ne voit rien de S
  if pg_temp.verr(format('select public.visio_respond(%L, true)', id)) <> 'not_found' then raise 'K accepte'; end if;
  perform pg_temp.vlogin('t');
  if pg_temp.verr(format('select public.visio_respond(%L, true)', id)) <> 'not_found' then raise 'T accepte pour S'; end if;
  -- S accepte
  perform pg_temp.vlogin('s');
  if (public.visio_respond(id, true) ->> 'state') <> 'accepted' then raise 'acceptation'; end if;
  if pg_temp.verr(format('select public.visio_respond(%L, false)', id)) <> 'not_found' then raise 'répondre deux fois'; end if;
  -- T refuse la sienne : le coach voit encore le refus (créneau à venir)
  perform pg_temp.vlogin('t');
  perform public.visio_respond(id2, false);
  perform pg_temp.vlogin('k');
  if not exists (select 1 from jsonb_array_elements(public.visio_list() -> 'calls') x where x ->> 'id' = id2::text and x ->> 'state' = 'declined') then
    raise 'refus invisible du coach'; end if;
  -- Annulation par le coach
  perform public.visio_cancel(id2);
  perform public.visio_cancel(id2);   -- silencieux
  -- Pas d'annulation d'un appel immédiat par visio_cancel
end $$;

-- Fenêtre pour rejoindre : 10 min avant à 30 min après la fin prévue
reset role;
update public.visio_calls set starts_at = now() + interval '5 minutes' where kind = 'scheduled' and state = 'accepted';
set role authenticated;
do $$
declare id uuid; j jsonb;
begin
  perform pg_temp.vlogin('s');
  select (x ->> 'id')::uuid into id from jsonb_array_elements(public.visio_list() -> 'calls') x where x ->> 'state' = 'accepted';
  j := public.visio_join(id);
  if j ->> 'state' <> 'live' then raise 'rejoindre : %', j; end if;
  -- Raccrocher une visio planifiée : on peut la rejoindre de nouveau pendant le créneau
  perform public.visio_hangup(id);
  perform pg_temp.vlogin('k');
  if (public.visio_join(id) ->> 'state') <> 'live' then raise 'rejoindre de nouveau'; end if;
end $$;
reset role;
update public.visio_calls set starts_at = now() - interval '61 minutes', state = 'accepted' where kind = 'scheduled' and state = 'live';
set role authenticated;
do $$
begin
  perform pg_temp.vlogin('s');
  if exists (select 1 from jsonb_array_elements(public.visio_list() -> 'calls') x where x ->> 'kind' = 'scheduled' and x ->> 'state' = 'accepted') then
    raise 'créneau passé encore listé'; end if;
end $$;

-- ── Canaux Realtime ──────────────────────────────────────
reset role;
do $$
declare id uuid; cid uuid;
begin
  set local role authenticated;
  perform pg_temp.vlogin('k');
  id := (public.visio_call(pg_temp.vu('s')) ->> 'id')::uuid; cid := id;
  -- Un message déjà relayé sur le canal de l'appel (écrit par Realtime, hors politiques)
  reset role;
  insert into realtime.messages (topic, extension, payload, event, private) values ('visio:' || id, 'broadcast', '{}', 'sig', true);
  set local role authenticated;
  -- Canal de l'appel : K et S lisent et écrivent ; T, L et U non
  perform pg_temp.vtopic('visio:' || id);
  perform pg_temp.vlogin('s');
  if (select count(*) from realtime.messages) = 0 then raise 'S ne lit pas le canal de son appel'; end if;
  insert into realtime.messages (topic, extension, payload, event) values ('visio:' || id, 'broadcast', '{}', 'sig');
  perform pg_temp.vlogin('k');
  if (select count(*) from realtime.messages) < 1 then raise 'K ne lit pas le canal'; end if;
  foreach id in array array[pg_temp.vu('t'), pg_temp.vu('l'), pg_temp.vu('u')] loop
    perform set_config('request.jwt.claim.sub', id::text, false);
    if (select count(*) from realtime.messages) <> 0 then raise 'un tiers lit le canal de l''appel'; end if;
    if pg_temp.verr(format('insert into realtime.messages (topic, extension, payload, event) values (%L, ''broadcast'', ''{}'', ''sig'')',
                           current_setting('realtime.topic'))) not like '%row-level security%' then raise 'un tiers écrit sur le canal'; end if;
  end loop;
  -- Presence ou postgres_changes : jamais, même pour un participant
  perform pg_temp.vlogin('s');
  if pg_temp.verr(format('insert into realtime.messages (topic, extension, payload, event) values (%L, ''presence'', ''{}'', ''x'')',
                         current_setting('realtime.topic'))) not like '%row-level security%' then raise 'presence permise'; end if;
  -- Canal « ça sonne » de S : S seul le lit ; K (son coach) y écrit ; L et T non
  perform pg_temp.vtopic('visio-u:' || pg_temp.vu('s'));
  if (select count(*) from realtime.messages) = 0 then raise 'S ne lit pas son canal'; end if;
  perform pg_temp.vlogin('k');
  if (select count(*) from realtime.messages) <> 0 then raise 'K lit le canal de S'; end if;
  insert into realtime.messages (topic, extension, payload, event) values ('visio-u:' || pg_temp.vu('s'), 'broadcast', '{}', 'ring');
  perform pg_temp.vlogin('l');
  if pg_temp.verr(format('insert into realtime.messages (topic, extension, payload, event) values (%L, ''broadcast'', ''{}'', ''ring'')',
                         'visio-u:' || pg_temp.vu('s'))) not like '%row-level security%' then raise 'L sonne chez S'; end if;
  perform pg_temp.vlogin('t');
  if pg_temp.verr(format('insert into realtime.messages (topic, extension, payload, event) values (%L, ''broadcast'', ''{}'', ''ring'')',
                         'visio-u:' || pg_temp.vu('s'))) not like '%row-level security%' then raise 'T sonne chez S'; end if;
  -- S sonne chez son coach
  perform pg_temp.vlogin('s');
  perform pg_temp.vtopic('visio-u:' || pg_temp.vu('k'));
  insert into realtime.messages (topic, extension, payload, event) values ('visio-u:' || pg_temp.vu('k'), 'broadcast', '{}', 'ring');
  -- Sujet mal formé : rien
  perform pg_temp.vtopic('visio:pas-un-uuid');
  if (select count(*) from realtime.messages) <> 0 then raise 'sujet mal formé lu'; end if;
  -- Appel fini : le canal se ferme
  perform public.visio_hangup(cid);
  perform pg_temp.vtopic('visio:' || cid);
  if pg_temp.verr(format('insert into realtime.messages (topic, extension, payload, event) values (%L, ''broadcast'', ''{}'', ''sig'')',
                         current_setting('realtime.topic'))) not like '%row-level security%' then raise 'canal ouvert après raccrochage'; end if;
end $$;

-- ── Identifiants TURN (service_role) ─────────────────────
do $$
declare id uuid;
begin
  set local role authenticated;
  perform pg_temp.vlogin('s');
  id := (public.visio_call(null) ->> 'id')::uuid;
  set local role service_role;
  if (public.visio_turn_grant(pg_temp.vu('s'), id) ->> 'source') <> 'estimate' or public.visio_turn_grant(pg_temp.vu('k'), id) ? 'quota' then raise 'TURN refusé aux participants'; end if;
  if pg_temp.verr(format('select public.visio_turn_grant(%L, %L)', pg_temp.vu('t'), id)) <> 'not_found' then raise 'TURN pour un tiers'; end if;
  if pg_temp.verr(format('select public.visio_turn_grant(%L, %L)', pg_temp.vu('s'), gen_random_uuid())) <> 'not_found' then raise 'TURN sans appel'; end if;
  -- 30 par heure
  for i in 1..29 loop perform public.visio_turn_grant(pg_temp.vu('s'), id); end loop;
  if pg_temp.verr(format('select public.visio_turn_grant(%L, %L)', pg_temp.vu('s'), id)) <> 'rate_limited' then raise 'limite TURN'; end if;
end $$;

-- ── Plafond du relais (zéro frais chez Cloudflare) et 90 minutes par appel ──
reset role;
delete from private.social_rate where action in ('visio_turn', 'visio_call');
do $$
declare id uuid; j jsonb; e numeric; ok boolean; ms timestamptz := private.visio_month_start(); t1 timestamptz; t2 timestamptz; n int;
begin
  -- Toutes les dates de ce bloc sont bornées au début du mois (private.visio_month_start) : la première demi-heure du 1er,
  -- now() - 30 min tombe au mois d'avant, qui ne compte pas. Les valeurs attendues se calculent alors sur le temps écoulé
  -- depuis le début du mois ; le reste du mois, ce sont les valeurs exactes (0,188 Go, 0,234 Go, 6 identifiants).
  -- Estimation : un identifiant de 20 min = 1,25 Mbit/s pendant 20 min = 0,1875 Go ; un appel fini l'arrête plus tôt
  delete from private.visio_turn_grants;
  -- Jamais avant le début du mois (le test tournait à 00:24 UTC le 1er : identifiant compté au mois d'avant)
  t1 := greatest(now() - interval '30 minutes', ms);
  insert into private.visio_turn_grants (user_id, call_id, at) values (null, gen_random_uuid(), t1);
  e := private.visio_relay_estimate_gb();
  if e <> round(least(1200, extract(epoch from now() - t1)) * 1250000 / 8 / 1e9, 3)
     or (now() >= ms + interval '20 minutes' and e <> 0.188) then
    raise 'estimation d''un identifiant de 20 min : %', e; end if;
  -- Le mois d'avant ne compte pas
  insert into private.visio_turn_grants (user_id, call_id, at) values (null, gen_random_uuid(), private.visio_month_start() - interval '1 hour');
  if private.visio_relay_estimate_gb() <> e then raise 'mois d''avant compté'; end if;
  -- Renouvelé au bout de 5 min : la première ne compte que 5 min
  delete from private.visio_turn_grants;
  id := gen_random_uuid();
  t1 := greatest(now() - interval '30 minutes', ms);
  t2 := t1 + least(interval '5 minutes', (now() - t1) / 2);   -- 5 min plus tard (moitié du temps écoulé le 1er à 00:10)
  insert into private.visio_turn_grants (user_id, call_id, at) values (pg_temp.vu('s'), id, t1), (pg_temp.vu('s'), id, t2);
  e := round((extract(epoch from t2 - t1) + least(1200, extract(epoch from now() - t2))) * 1250000 / 8 / 1e9, 3);
  if now() >= ms + interval '30 minutes' and e <> round((300 + 1200) * 1250000 / 8 / 1e9, 3) then raise 'attendu du renouvellement : %', e; end if;
  if private.visio_relay_estimate_gb() <> e then raise 'renouvellement : % (attendu %)', private.visio_relay_estimate_gb(), e; end if;
  -- Seuil à 1 Go : 6 identifiants de 20 min (1,125 Go) le dépassent
  delete from private.visio_turn_grants;
  -- (le 1er à 00:10, chaque identifiant n'a que 10 min : il en faut 12)
  t1 := greatest(now() - interval '25 minutes', ms);
  n := ceil(1.125e9 * 8 / 1250000 / greatest(1, least(1200, extract(epoch from now() - t1))));
  insert into private.visio_turn_grants (user_id, call_id, at) select null, gen_random_uuid(), t1 from generate_series(1, n);
  if private.visio_relay_estimate_gb() < 1 then raise 'identifiants sous le seuil : %', private.visio_relay_estimate_gb(); end if;
  set local role authenticated;
  perform pg_temp.vlogin('s');
  id := (public.visio_call(null) ->> 'id')::uuid;   -- seuil par défaut (700 Go) : appel permis
  set local role service_role;
  j := public.visio_turn_grant(pg_temp.vu('s'), id, 1);
  if not (j ? 'quota') then raise 'nouvel appel servi au-delà du seuil : %', j; end if;
  -- Sans error_reports (retour arrière de 20261129010000 seul), l'alerte est perdue sans gêner l'appel
  if to_regclass('public.error_reports') is not null then
    execute 'select exists (select 1 from public.error_reports r where r.name = $1)' into ok using 'VisioQuotaTurn';
    if not ok then raise 'Maxence pas prévenu (error_reports)'; end if;
  end if;
  -- Usage réel de Cloudflare prioritaire : 0,1 Go → servi
  j := public.visio_turn_grant(pg_temp.vu('s'), id, 1, 0.1);
  if j ? 'quota' or j ->> 'source' <> 'cloudflare' then raise 'usage réel ignoré : %', j; end if;
  -- Relevé réel récent au-delà du seuil : appel en cours (identifiant déjà donné) → un dernier renouvellement, pas deux
  j := public.visio_turn_grant(pg_temp.vu('s'), id, 1, 5);
  if (j ->> 'last')::boolean is not true then raise 'dernier renouvellement refusé : %', j; end if;
  j := public.visio_turn_grant(pg_temp.vu('s'), id, 1, 5);
  if not (j ? 'quota') then raise 'deuxième renouvellement au-delà du seuil : %', j; end if;
  -- Au plafond, aucun nouvel appel (le relevé de 5 Go a moins d'une heure, seuil 1 Go retenu)
  set local role authenticated;
  perform pg_temp.vlogin('k');
  if pg_temp.verr(format('select public.visio_call(%L)', pg_temp.vu('s'))) <> 'quota' then raise 'appel permis au plafond'; end if;
  -- Entre 80 % et 100 % : servi, Maxence prévenu
  set local role service_role;
  j := public.visio_turn_grant(pg_temp.vu('k'), id, 1, 0.85);
  if j ? 'quota' then raise 'refusé sous le seuil'; end if;
  if to_regclass('public.error_reports') is not null then
    execute 'select exists (select 1 from public.error_reports r where r.name = $1)' into ok using 'VisioQuotaTurnNear';
    if not ok then raise 'alerte des 80 %% absente'; end if;
  end if;
end $$;
update private.visio_turn_usage set cap_gb = 700, real_gb = null, measured_at = null;
delete from private.visio_turn_grants;
delete from private.social_rate where action in ('visio_turn', 'visio_call');
-- 90 minutes : un appel immédiat en cours depuis 91 min est fini ; plus d'identifiant
do $$
declare cid uuid;
begin
  set local role authenticated;
  perform pg_temp.vlogin('s');
  cid := (public.visio_call(null) ->> 'id')::uuid;
  perform pg_temp.vlogin('k');
  perform public.visio_answer(cid, true);
  reset role;
  update public.visio_calls set answered_at = now() - interval '91 minutes' where visio_calls.id = cid;
  set local role service_role;
  if pg_temp.verr(format('select public.visio_turn_grant(%L, %L)', pg_temp.vu('s'), cid)) not in ('not_found', 'call_limit') then raise 'identifiant après 90 min'; end if;
  set local role authenticated;
  perform pg_temp.vlogin('s');
  if exists (select 1 from jsonb_array_elements(public.visio_list() -> 'calls') x where x ->> 'id' = cid::text) then raise 'appel de plus de 90 min encore listé'; end if;
  -- Visio planifiée : 90 minutes au plus
  perform pg_temp.vlogin('k');
  if pg_temp.verr(format('select public.visio_propose(%L, now() + interval ''2 days'', 120)', pg_temp.vu('s'))) <> 'invalid_slot' then raise 'visio de 120 min acceptée'; end if;
end $$;

-- Un appel qui sonne, pour le bloc suivant
do $$ begin
  set local role authenticated;
  perform pg_temp.vlogin('s');
  perform public.visio_call(null);
end $$;

-- ── Rôle retiré, blocage, lien rompu ─────────────────────
reset role;
update public.user_profiles set coach_at = null where user_id = pg_temp.vu('k');
do $$
declare id uuid := (select v.id from public.visio_calls v where v.state = 'ringing' and v.student_id = pg_temp.vu('s'));
begin
  set local role authenticated;
  perform pg_temp.vlogin('s');
  if pg_temp.verr('select public.visio_call(null)') <> 'not_found' then raise 'appel vers un ancien coach'; end if;
  if jsonb_array_length(public.visio_list() -> 'calls') <> 0 then raise 'appels d''un ancien coach listés'; end if;
  perform pg_temp.vtopic('visio:' || id);
  if pg_temp.verr(format('insert into realtime.messages (topic, extension, payload, event) values (%L, ''broadcast'', ''{}'', ''sig'')',
                         'visio:' || id)) not like '%row-level security%' then raise 'canal ouvert avec un ancien coach'; end if;
  set local role service_role;
  if pg_temp.verr(format('select public.visio_turn_grant(%L, %L)', pg_temp.vu('s'), id)) <> 'not_found' then raise 'TURN avec un ancien coach'; end if;
end $$;
update public.user_profiles set coach_at = now() where user_id = pg_temp.vu('k');

-- Blocage : appel refusé (et, avec 20261127010000, lien coupé : appels effacés)
insert into public.blocks (blocker_id, blocked_id) values (pg_temp.vu('t'), pg_temp.vu('k'));
do $$ begin
  set local role authenticated;
  perform pg_temp.vlogin('k');
  if pg_temp.verr(format('select public.visio_call(%L)', pg_temp.vu('t'))) <> 'not_found' then raise 'appel malgré un blocage'; end if;
  perform pg_temp.vlogin('t');
  if pg_temp.verr('select public.visio_call(null)') <> 'not_found' then raise 'appel de T malgré son blocage'; end if;
end $$;
delete from public.blocks where blocker_id = pg_temp.vu('t');
-- Avec 20261127010000_blocage_coupe_coach.sql (déclencheur blocks_cut_coach), le blocage a coupé le lien : ses appels
-- sont partis avec (cascade). Sans elle (retour arrière seul), le lien reste et seule la règle ci-dessus vaut.
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'blocks_cut_coach')
     and exists (select 1 from public.visio_calls where student_id = pg_temp.vu('t')) then raise 'appels de T gardés après le blocage'; end if;
end $$;

-- Lien rompu (l'élève quitte) : ses appels sont effacés
do $$ begin
  set local role authenticated;
  perform pg_temp.vlogin('s');
  perform public.coach_leave();
end $$;
do $$ begin
  if exists (select 1 from public.visio_calls where student_id = pg_temp.vu('s')) then raise 'appels gardés après le départ'; end if;
end $$;

reset role;
