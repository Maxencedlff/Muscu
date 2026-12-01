-- Vérifications de 20261202020000_testeurs_verrou.sql (testeurs du verrou payant), lancées par tests/sql/run.sh.
-- Postgres local jetable, rien n'est envoyé au projet Supabase. Comptes simulés …00000000f7a0 à …f7a4 :
-- T testeur, N non testeur, C coach testeur, K coach non testeur, E élève qui rejoint C.
-- Aucune date en dur : tout est relatif à now() (le test ne dépend pas du jour où il tourne).

create function pg_temp.terr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.tu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000000f7a' || c)::uuid $$;
create function pg_temp.tlogin(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', u::text, false) $$;
create function pg_temp.tacc(u uuid) returns jsonb language plpgsql as
$$ begin perform pg_temp.tlogin(u); return public.my_access(); end $$;
create function pg_temp.tsess(u uuid, id text) returns text language plpgsql as
$$ begin perform pg_temp.tlogin(u);
   return pg_temp.terr(format($q$ insert into public.sessions (id, data) values (%L, '{"date": 1780000000000, "exercises": []}') $q$, id)); end $$;
create function pg_temp.ttier(u uuid) returns jsonb language plpgsql as
$$ begin perform pg_temp.tlogin(u); return public.coach_tier_state(); end $$;
grant execute on function pg_temp.terr(text), pg_temp.tu(text), pg_temp.tlogin(uuid), pg_temp.tacc(uuid),
  pg_temp.tsess(uuid, text), pg_temp.ttier(uuid) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.tu(c) from unnest(array['0', '1', '2', '3', '4']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  (pg_temp.tu('0'), 'tess.tv', '🦁', null), (pg_temp.tu('1'), 'noe.tv', '🦊', null),
  (pg_temp.tu('2'), 'coco.tv', '🐼', now()), (pg_temp.tu('3'), 'kao.tv', '🐻', now()), (pg_temp.tu('4'), 'eli.tv', '⭐', null);

-- ── Droits : la liste et la fonction par compte sont hors de portée de l'API ──
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(r, 'private.paywall_testers', 'select') or has_table_privilege(r, 'private.paywall_testers', 'insert')
       or has_table_privilege(r, 'private.paywall_testers', 'delete') then raise '% touche la liste des testeurs', r; end if;
    if has_function_privilege(r, 'private.access_paywall_on(uuid)', 'execute') then raise '% exécute access_paywall_on(uuid)', r; end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'private.paywall_testers'::regclass) then raise 'RLS de paywall_testers'; end if;
  if (select count(*) from private.paywall_testers) <> 0 then raise 'la migration a mis des comptes dans la liste'; end if;
  if (select value from public.app_config where key = 'paywall_on') is distinct from 'false'::jsonb then raise 'verrou global allumé'; end if;
  if pg_temp.terr($q$ insert into private.paywall_testers (user_id, note) values ('00000000-0000-0000-0000-00000000f7a0', repeat('x', 201)) $q$) = 'ok'
    then raise 'note de plus de 200 caractères acceptée'; end if;
end $$;

set role authenticated;
-- ── Liste vide : tout le monde comme avant (verrou éteint, écriture libre, 50 élèves au moins) ──
do $$
declare st jsonb;
begin
  st := pg_temp.tacc(pg_temp.tu('0'));
  if (st ->> 'paywall_on')::boolean or not (st ->> 'can_write')::boolean then raise 'liste vide, testeur : %', st; end if;
  if pg_temp.tsess(pg_temp.tu('0'), 'tv-0') <> 'ok' then raise 'liste vide : séance refusée'; end if;
  if (pg_temp.ttier(pg_temp.tu('2')) ->> 'paywall_on')::boolean or (pg_temp.ttier(pg_temp.tu('2')) ->> 'limit')::int < 50 then
    raise 'liste vide, coach : %', pg_temp.ttier(pg_temp.tu('2')); end if;
end $$;
reset role;

insert into private.paywall_testers (user_id, note) values (pg_temp.tu('0'), 'achats de test'), (pg_temp.tu('2'), 'coach de test');

set role authenticated;
-- ── Testeurs : verrou allumé pour eux seuls ──
do $$
declare st jsonb;
begin
  st := pg_temp.tacc(pg_temp.tu('0'));
  if not (st ->> 'paywall_on')::boolean or (st ->> 'can_write')::boolean or st ->> 'status' <> 'none' then raise 'testeur sans achat : %', st; end if;
  if pg_temp.tsess(pg_temp.tu('0'), 'tv-1') <> 'paywall_locked' then raise 'testeur sans achat : séance acceptée'; end if;
  -- Une séance déjà là se corrige toujours (même règle que le verrou global)
  perform pg_temp.tlogin(pg_temp.tu('0'));
  if pg_temp.terr($q$ update public.sessions set data = data || '{"notes": "corrigée"}' where id = 'tv-0' $q$) <> 'ok' then raise 'testeur : correction refusée'; end if;
  st := pg_temp.tacc(pg_temp.tu('1'));
  if (st ->> 'paywall_on')::boolean or not (st ->> 'can_write')::boolean then raise 'non testeur : %', st; end if;
  if pg_temp.tsess(pg_temp.tu('1'), 'tv-2') <> 'ok' then raise 'non testeur : séance refusée'; end if;
  -- Coach testeur : limite de son palier payé (aucun), coach non testeur : 50 comme avant
  st := pg_temp.ttier(pg_temp.tu('2'));
  if not (st ->> 'paywall_on')::boolean or (st ->> 'limit')::int <> 0 then raise 'coach testeur : %', st; end if;
  st := pg_temp.ttier(pg_temp.tu('3'));
  if (st ->> 'paywall_on')::boolean or (st ->> 'limit')::int < 50 then raise 'coach non testeur : %', st; end if;
end $$;
reset role;
do $$ begin
  if private.coach_student_limit(pg_temp.tu('2')) <> 0 or private.coach_student_limit(pg_temp.tu('3')) < 50 then raise 'limite d''élèves par coach'; end if;
  -- Appel sans compte (clé serveur, éditeur SQL) : le verrou global seul
  if private.access_paywall_on(null) then raise 'uid null : verrou allumé'; end if;
end $$;

-- ── Achat du testeur (comme verify-purchase) : il écrit de nouveau ──
set role service_role;
do $$ begin
  perform public.srv_access_purchase(pg_temp.tu('0'), 'com.mdlf.training.pro.monthly', now() + interval '30 days', 'tx-tv-0',
    false, now(), true, 'Sandbox');
end $$;
reset role;
do $$
declare st jsonb := private.access_json(pg_temp.tu('0'));
begin
  if not (st ->> 'paywall_on')::boolean or not (st ->> 'can_write')::boolean or st ->> 'status' <> 'active' or not (st ->> 'intro_offer')::boolean then
    raise 'testeur abonné : %', st; end if;
end $$;
set role authenticated;
do $$ begin
  if pg_temp.tsess(pg_temp.tu('0'), 'tv-3') <> 'ok' then raise 'testeur abonné : séance refusée'; end if;
end $$;
reset role;

-- ── Verrou global allumé : vaut pour tous, testeurs ou non ; éteint, les non-testeurs n'ont rien vu changer ──
update public.app_config set value = 'true'::jsonb where key = 'paywall_on';
do $$ begin
  if not (private.access_json(pg_temp.tu('1')) ->> 'paywall_on')::boolean then raise 'verrou global : non testeur'; end if;
end $$;
update public.app_config set value = 'false'::jsonb where key = 'paywall_on';

-- ── Compte supprimé : il quitte la liste ; retirer un testeur rend le verrou global ──
delete from private.paywall_testers where user_id = pg_temp.tu('2');
do $$ begin
  if private.access_paywall_on(pg_temp.tu('2')) or private.coach_student_limit(pg_temp.tu('2')) < 50 then raise 'testeur retiré : verrou encore allumé'; end if;
end $$;
delete from auth.users where id = pg_temp.tu('0');
do $$ begin
  if exists (select 1 from private.paywall_testers) then raise 'compte supprimé resté dans la liste'; end if;
end $$;

-- Comptes du test retirés (les autres lots comptent les comptes et les coachs)
delete from auth.users where id in (select pg_temp.tu(c) from unnest(array['0', '1', '2', '3', '4']) c);
