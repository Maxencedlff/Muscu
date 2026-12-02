-- Vérifications de 20261204020000_annuaire_coachs.sql (annuaire des coachs, demande pour rejoindre), lancées par
-- tests/sql/run.sh. Comptes simulés …00000a0aXXXX : A coach listé à Lyon, B coach en ligne, C coach pas listé,
-- E et F élèves, K bloqué par A, R retiré par A. Rien n'est appliqué en production : Postgres local jetable.

create function pg_temp.aerr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.au(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000a0a' || c)::uuid $$;
create function pg_temp.alogin(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', u::text, false) $$;
grant execute on function pg_temp.aerr(text), pg_temp.au(text), pg_temp.alogin(uuid) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.au(c) from unnest(array['000a', '000b', '000c', '000e', '000f', '0001', '0002', '0003']) c;
insert into public.user_profiles (user_id, username, avatar_emoji) values
  (pg_temp.au('000a'), 'annu.lucie', '🦁'), (pg_temp.au('000b'), 'annu.paul', '🦊'), (pg_temp.au('000c'), 'annu.cache', '🐼'),
  (pg_temp.au('000e'), 'annu.eleve', '⭐'), (pg_temp.au('000f'), 'annu.fanny', '🌊'), (pg_temp.au('0001'), 'annu.bloque', '🦉'),
  (pg_temp.au('0002'), 'annu.retire', '🐺');
-- 0003 : compte sans pseudo
insert into public.user_profiles (user_id) values (pg_temp.au('0003'));
update public.user_profiles set coach_at = now() where user_id in (pg_temp.au('000a'), pg_temp.au('000b'), pg_temp.au('000c'));
insert into public.blocks (blocker_id, blocked_id) values (pg_temp.au('000a'), pg_temp.au('0001'));
insert into public.coach_removed (coach_id, student_id) values (pg_temp.au('000a'), pg_temp.au('0002'));
insert into public.coach_cards (user_id, card_number) values (pg_temp.au('000a'), '06912ED0123');

-- ── Droits ──
do $$ begin
  if has_table_privilege('authenticated', 'public.coach_directory', 'select') or has_table_privilege('anon', 'public.coach_directory', 'select') then raise 'annuaire lisible en direct'; end if;
  if has_table_privilege('authenticated', 'public.coach_join_requests', 'insert') then raise 'demandes écrivables en direct'; end if;
  if has_table_privilege('service_role', 'public.coach_directory', 'select') then raise 'service_role lit l''annuaire'; end if;
  if has_function_privilege('anon', 'public.coach_directory_search(text, text, text, boolean, boolean, int)', 'execute') then raise 'anon cherche'; end if;
  if has_function_privilege('anon', 'public.coach_join_ask(uuid, boolean)', 'execute') then raise 'anon demande'; end if;
  if has_function_privilege('authenticated', 'private.coach_dir_card(uuid, uuid)', 'execute') then raise 'fiche privée ouverte'; end if;
end $$;

-- ── Coach : figurer dans l'annuaire ──
set role authenticated;
do $$
declare m jsonb;
begin
  perform pg_temp.alogin(pg_temp.au('000e'));
  if pg_temp.aerr('select public.coach_directory_me()') is distinct from 'not_coach' then raise 'fiche d''un non-coach'; end if;
  if pg_temp.aerr($q$ select public.coach_directory_set(true, 'Lyon') $q$) is distinct from 'not_coach' then raise 'non-coach listé'; end if;
  perform pg_temp.alogin(pg_temp.au('000a'));
  m := public.coach_directory_me();
  if (m ->> 'listed')::boolean or m ->> 'students' <> '0' or (m ->> 'tier_limit')::int < 50 then raise 'fiche vide : %', m; end if;
  if pg_temp.aerr($q$ select public.coach_directory_set(true, null, false) $q$) is distinct from 'place_required' then raise 'sans lieu'; end if;
  if pg_temp.aerr($q$ select public.coach_directory_set(true, 'L') $q$) is distinct from 'invalid_city' then raise 'ville trop courte'; end if;
  if pg_temp.aerr(format('select public.coach_directory_set(true, %L)', repeat('a', 61))) is distinct from 'invalid_city' then raise 'ville trop longue'; end if;
  if pg_temp.aerr($q$ select public.coach_directory_set(true, 'Lyon', false, array['muscu', 'yoga']) $q$) is distinct from 'invalid_specialty' then raise 'spécialité inconnue'; end if;
  if pg_temp.aerr($q$ select public.coach_directory_set(true, 'Lyon', false, array['muscu', 'force', 'masse', 'perte', 'forme']) $q$) is distinct from 'invalid_specialty' then raise '5 spécialités'; end if;
  if pg_temp.aerr($q$ select public.coach_directory_set(true, 'Lyon', false, '{}', 0) $q$) is distinct from 'invalid_limit' then raise 'limite nulle'; end if;
  m := public.coach_directory_set(true, E'  Lyon​   7e  ', false, array['force', 'muscu', 'muscu'], 2);
  if not (m ->> 'listed')::boolean or m ->> 'city' <> 'Lyon 7e' or m -> 'specialties' <> '["force", "muscu"]'::jsonb or m ->> 'max_students' <> '2' then raise 'fiche : %', m; end if;
  perform pg_temp.alogin(pg_temp.au('000b'));
  perform public.coach_directory_set(true, null, true, array['perte', 'debutant']);
  perform pg_temp.alogin(pg_temp.au('000c'));
  perform public.coach_directory_set(false, 'Lyon', false);
end $$;

-- ── Recherche : règle des 15 ans, ce qui est visible, filtres ──
do $$
declare s jsonb;
begin
  perform pg_temp.alogin(pg_temp.au('000e'));
  if pg_temp.aerr('select public.coach_directory_search()') is distinct from 'age_required' then raise 'recherche sans l''âge'; end if;
  if pg_temp.aerr($q$ select public.coach_directory_search(null, 'yoga', null, false, true) $q$) is distinct from 'invalid_specialty' then raise 'filtre inconnu'; end if;
  s := public.coach_directory_search(null, null, null, false, true);
  if jsonb_array_length(s -> 'coaches') <> 2 then raise 'deux coachs listés : %', s; end if;
  -- Badge d'abord, puis ordre du pseudo
  if s #>> '{coaches,0,username}' <> 'annu.lucie' or not (s #>> '{coaches,0,badge}')::boolean then raise 'ordre ou badge : %', s; end if;
  if s::text ~ '06912ED' or s::text ~ 'max_students' or s::text ~ 'students' or s::text ~ 'coach_at' then raise 'trop d''informations : %', s; end if;
  if (select array_agg(k order by k) from jsonb_object_keys(s #> '{coaches,0}') k) <> array['asked', 'avatar', 'badge', 'city', 'online', 'open', 'specialties', 'user_id', 'username'] then raise 'clés de la fiche'; end if;
  if jsonb_array_length(public.coach_directory_search('PAUL', null, null, false, true) -> 'coaches') <> 1 then raise 'par nom'; end if;
  if jsonb_array_length(public.coach_directory_search('@annu.l', null, null, false, true) -> 'coaches') <> 1 then raise 'par nom avec @'; end if;
  if jsonb_array_length(public.coach_directory_search(null, 'force', null, false, true) -> 'coaches') <> 1 then raise 'par spécialité'; end if;
  if jsonb_array_length(public.coach_directory_search(null, null, 'lyon', false, true) -> 'coaches') <> 1 then raise 'par ville'; end if;
  if jsonb_array_length(public.coach_directory_search(null, null, null, true, true) -> 'coaches') <> 1 then raise 'en ligne'; end if;
  if jsonb_array_length(public.coach_directory_search('%', null, null, false, true) -> 'coaches') <> 0 then raise 'caractère joker'; end if;
  -- Bloqué par A, retiré par A : A n'apparaît pas
  perform pg_temp.alogin(pg_temp.au('0001'));
  if public.coach_directory_search(null, null, null, false, true)::text ~ 'annu.lucie' then raise 'visible d''un bloqué'; end if;
  perform pg_temp.alogin(pg_temp.au('0002'));
  if public.coach_directory_search(null, null, null, false, true)::text ~ 'annu.lucie' then raise 'visible d''un élève retiré'; end if;
  if pg_temp.aerr(format('select public.coach_join_ask(%L, true)', pg_temp.au('000a'))) is distinct from 'not_found' then raise 'demande d''un retiré'; end if;
  -- Le coach ne se voit pas lui-même ; un coach pas listé n'est pas trouvable par sa fiche
  perform pg_temp.alogin(pg_temp.au('000a'));
  if public.coach_directory_search(null, null, null, false, true)::text ~ 'annu.lucie' then raise 'se trouver soi-même'; end if;
  perform pg_temp.alogin(pg_temp.au('000e'));
  if pg_temp.aerr(format('select public.coach_directory_card(%L, true)', pg_temp.au('000c'))) is distinct from 'not_found' then raise 'fiche d''un coach caché'; end if;
  if public.coach_directory_card(pg_temp.au('000a'), true) ->> 'city' <> 'Lyon 7e' then raise 'fiche directe'; end if;
end $$;

-- ── Demande pour rejoindre ──
do $$
declare st jsonb;
begin
  perform pg_temp.alogin(pg_temp.au('0003'));
  if pg_temp.aerr(format('select public.coach_join_ask(%L, true)', pg_temp.au('000a'))) is distinct from 'username_required' then raise 'demande sans pseudo'; end if;
  perform pg_temp.alogin(pg_temp.au('000e'));
  if pg_temp.aerr(format('select public.coach_join_ask(%L)', pg_temp.au('000a'))) is distinct from 'age_required' then raise 'demande sans l''âge'; end if;
  if pg_temp.aerr(format('select public.coach_join_ask(%L, true)', pg_temp.au('000c'))) is distinct from 'not_found' then raise 'demande à un coach caché'; end if;
  st := public.coach_join_ask(pg_temp.au('000b'), true);
  if st #>> '{pending,user_id}' <> pg_temp.au('000b')::text then raise 'demande : %', st; end if;
  -- Une seule en attente : la nouvelle remplace l'ancienne
  st := public.coach_join_ask(pg_temp.au('000a'), true);
  if st #>> '{pending,user_id}' <> pg_temp.au('000a')::text then raise 'remplacement : %', st; end if;
  if not (public.coach_directory_card(pg_temp.au('000a'), true) ->> 'asked')::boolean then raise 'asked'; end if;
  -- Rejouée : rien ne change, rien n'est compté de plus
  perform public.coach_join_ask(pg_temp.au('000a'), true);
  perform pg_temp.alogin(pg_temp.au('000f'));
  perform public.coach_join_ask(pg_temp.au('000a'), true);
  perform pg_temp.alogin(pg_temp.au('000b'));
  if jsonb_array_length(public.coach_join_inbox() -> 'requests') <> 0 then raise 'demande remplacée encore chez B'; end if;
  perform pg_temp.alogin(pg_temp.au('000a'));
  st := public.coach_join_inbox();
  if jsonb_array_length(st -> 'requests') <> 2 or st #>> '{requests,0,username}' <> 'annu.eleve' then raise 'boîte : %', st; end if;
  if (public.coach_directory_me() ->> 'pending')::int <> 2 then raise 'compteur'; end if;
  if pg_temp.aerr(format('select public.coach_join_answer(%L, true)', pg_temp.au('0002'))) is distinct from 'not_found' then raise 'réponse sans demande'; end if;
  -- Refus : l'élève le voit, ne redemande pas avant 30 jours
  st := public.coach_join_answer(pg_temp.au('000f'), false);
  if (st ->> 'accepted')::boolean then raise 'refus'; end if;
  perform pg_temp.alogin(pg_temp.au('000f'));
  if public.student_join_state() #>> '{declined,0,username}' <> 'annu.lucie' or public.student_join_state() -> 'pending' <> 'null'::jsonb then raise 'refus vu : %', public.student_join_state(); end if;
  if pg_temp.aerr(format('select public.coach_join_ask(%L, true)', pg_temp.au('000a'))) is distinct from 'declined' then raise 'redemande après refus'; end if;
  -- Bloquer puis débloquer ne contourne pas les 30 jours
  perform public.block_user(pg_temp.au('000a'));
  perform public.unblock_user(pg_temp.au('000a'));
  if pg_temp.aerr(format('select public.coach_join_ask(%L, true)', pg_temp.au('000a'))) is distinct from 'declined' then raise 'refus contourné par un blocage'; end if;
  -- Acceptation : lien créé, demande effacée
  perform pg_temp.alogin(pg_temp.au('000a'));
  st := public.coach_join_answer(pg_temp.au('000e'), true);
  if not (st ->> 'accepted')::boolean or st #>> '{student,since}' is null then raise 'acceptation : %', st; end if;
  perform pg_temp.alogin(pg_temp.au('000e'));
  if public.coach_state() #>> '{coach,user_id}' <> pg_temp.au('000a')::text then raise 'lien'; end if;
  if public.student_join_state() -> 'pending' <> 'null'::jsonb then raise 'demande restée'; end if;
  if pg_temp.aerr(format('select public.coach_join_ask(%L, true)', pg_temp.au('000b'))) is distinct from 'already_coached' then raise 'demande avec un coach'; end if;
end $$;
reset role;

-- ── Places : la limite choisie (2) et le palier ──
insert into auth.users (id) values (pg_temp.au('0004')), (pg_temp.au('0005'));
insert into public.user_profiles (user_id, username) values (pg_temp.au('0004'), 'annu.quatre'), (pg_temp.au('0005'), 'annu.cinq');
set role authenticated;
do $$ begin
  perform pg_temp.alogin(pg_temp.au('0004'));
  perform public.coach_join_ask(pg_temp.au('000a'), true);
  perform pg_temp.alogin(pg_temp.au('0005'));
  perform public.coach_join_ask(pg_temp.au('000a'), true);
  perform pg_temp.alogin(pg_temp.au('000a'));
  perform public.coach_join_answer(pg_temp.au('0004'), true);   -- 2 élèves sur 2
  if (public.coach_directory_me() ->> 'open')::boolean then raise 'encore ouvert'; end if;
  if pg_temp.aerr(format('select public.coach_join_answer(%L, true)', pg_temp.au('0005'))) is distinct from 'tier_full' then raise 'au-delà de la limite'; end if;
  perform pg_temp.alogin(pg_temp.au('000f'));
  if (public.coach_directory_card(pg_temp.au('000a'), true) ->> 'open')::boolean then raise 'complet pas dit'; end if;
  perform pg_temp.alogin(pg_temp.au('0001'));
  -- Coach complet : demande refusée tout de suite
  perform pg_temp.alogin(pg_temp.au('0004'));
end $$;
reset role;
do $$ begin
  -- Un code rejoint : les demandes en attente de l'élève disparaissent
  if not exists (select 1 from public.coach_join_requests q where q.student_id = pg_temp.au('0005') and q.status = 'pending') then raise 'demande 5 absente'; end if;
  insert into public.coach_links (student_id, coach_id) values (pg_temp.au('0005'), pg_temp.au('000b'));
  if exists (select 1 from public.coach_join_requests q where q.student_id = pg_temp.au('0005') and q.status = 'pending') then raise 'demande après un lien'; end if;
end $$;

-- ── Blocage : les demandes entre les deux comptes disparaissent ──
insert into auth.users (id) values (pg_temp.au('0006'));
insert into public.user_profiles (user_id, username) values (pg_temp.au('0006'), 'annu.six');
set role authenticated;
do $$ begin
  perform pg_temp.alogin(pg_temp.au('0006'));
  perform public.coach_join_ask(pg_temp.au('000b'), true);
  perform pg_temp.alogin(pg_temp.au('000b'));
  perform public.block_user(pg_temp.au('0006'));
  if jsonb_array_length(public.coach_join_inbox() -> 'requests') <> 0 then raise 'demande d''un bloqué'; end if;
  -- Annuler sa demande
  perform pg_temp.alogin(pg_temp.au('000f'));
  perform public.coach_join_ask(pg_temp.au('000b'), true);
  if public.coach_join_cancel() -> 'pending' <> 'null'::jsonb then raise 'annulation'; end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.coach_join_requests q where q.student_id = pg_temp.au('0006')) then raise 'ligne après blocage'; end if;
  -- Limite de 10 demandes par 24 h
  if (select count(*) from private.social_rate r where r.user_id = pg_temp.au('000e') and r.action = 'coach_join_ask') <> 2 then raise 'comptage des demandes'; end if;
end $$;

delete from auth.users where id::text like '00000000-0000-0000-0000-00000a0a%';
