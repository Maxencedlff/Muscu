-- Vérifications de supabase/migrations/20261203070000_accord_sante_anglais.sql (lancées par tests/sql/run.sh) :
-- accord daté des bilans au texte français (1) ou anglais (2), version enregistrée telle quelle, « consenti » et
-- réponse acceptée dans les deux cas ; toute autre version refusée (invalid_version) ; un accord à une version
-- qui n'est plus en vigueur ne compte pas ; droits et search_path.
-- Comptes simulés …0000000ad?00 : K coach ; F élève (app en français) ; E élève (app en anglais) ; X élève (versions refusées).

create function pg_temp.su(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000ad' || translate(c, 'kfex', '1234') || '00')::uuid $$;
create function pg_temp.slogin(c text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.su(c)::text, ''), false) $$;
create function pg_temp.serr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create temp table sk (k text primary key, v uuid);
grant all on pg_temp.sk to authenticated;
grant execute on function pg_temp.su(text), pg_temp.slogin(text), pg_temp.serr(text) to authenticated, anon;

insert into auth.users (id) select pg_temp.su(c) from unnest(array['k', 'f', 'e', 'x']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  (pg_temp.su('k'), 'kim.sa', '🦁', now()), (pg_temp.su('f'), 'fanny.sa', '🦅', null), (pg_temp.su('e'), 'emma.sa', '🦊', null),
  (pg_temp.su('x'), 'xav.sa', '🐼', null);
insert into public.coach_links (student_id, coach_id) select pg_temp.su(c), pg_temp.su('k') from unnest(array['f', 'e', 'x']) c;

-- ── Versions, droits, search_path ────────────────────────
do $$ begin
  if private.checkin_health_versions() <> array[1, 2] then raise 'versions en vigueur %', private.checkin_health_versions(); end if;
  if not (private.checkin_health_version() = any (private.checkin_health_versions())) then raise 'version française hors de la liste'; end if;
  if has_function_privilege('authenticated', 'private.checkin_health_versions()', 'execute')
     or has_function_privilege('anon', 'private.checkin_health_versions()', 'execute') then raise 'liste des versions exécutable par un client'; end if;
  if has_function_privilege('anon', 'public.student_checkin_consent(boolean,int)', 'execute') then raise 'anon exécute student_checkin_consent'; end if;
  if not has_function_privilege('authenticated', 'public.student_checkin_consent(boolean,int)', 'execute') then raise 'authenticated sans student_checkin_consent'; end if;
  if has_function_privilege('authenticated', 'private.checkin_health_ok(uuid,uuid)', 'execute') then raise 'checkin_health_ok exécutable'; end if;
  if not (select bool_and(p.proconfig @> array['search_path=""']) from pg_proc p
          where p.oid in ('private.checkin_health_versions()'::regprocedure, 'private.checkin_health_ok(uuid,uuid)'::regprocedure,
                          'public.student_checkins()'::regprocedure, 'public.student_checkin_consent(boolean,int)'::regprocedure)) then
    raise 'search_path non fixé'; end if;
  if not (select bool_and(p.prosecdef) from pg_proc p
          where p.oid in ('private.checkin_health_ok(uuid,uuid)'::regprocedure, 'public.student_checkins()'::regprocedure,
                          'public.student_checkin_consent(boolean,int)'::regprocedure)) then raise 'security definer perdu'; end if;
end $$;

-- ── Un bilan (sommeil) envoyé à F, E et X ────────────────
set role authenticated;
do $$
declare tpl uuid;
begin
  perform pg_temp.slogin('k');
  tpl := (public.coach_template_save(null, 'Hebdo', '[{"key": "sleep", "kind": "sleep", "label": "Sommeil", "type": "scale", "required": false, "scale": 5, "lo": "Mal", "hi": "Très bien"}]') ->> 'id')::uuid;
  if (public.coach_checkin_send_now(tpl, array[pg_temp.su('f'), pg_temp.su('e'), pg_temp.su('x')]) ->> 'sent')::int <> 3 then raise 'envoi'; end if;
end $$;
reset role;
insert into pg_temp.sk select c, r.id from unnest(array['f', 'e', 'x']) c join public.coach_checkin_requests r on r.student_id = pg_temp.su(c);

set role authenticated;
do $$
declare r jsonb;
begin
  -- F : texte français (1)
  perform pg_temp.slogin('f');
  r := public.student_checkin_consent(true, 1);
  if not (r ->> 'consented')::boolean or (r ->> 'version')::int <> 1 or (r ->> 'current')::int <> 1 then raise 'F : accord %', r; end if;
  if not (public.student_checkins() -> 'health' ->> 'consented')::boolean then raise 'F : accord français pas compté'; end if;
  if pg_temp.serr(format('select public.student_checkin_answer(%L, %L)', (select v from pg_temp.sk where k = 'f'), '{"sleep": 3}')) <> 'ok' then raise 'F : réponse refusée'; end if;
  -- E : texte anglais (2), enregistré comme tel
  perform pg_temp.slogin('e');
  r := public.student_checkin_consent(true, 2);
  if not (r ->> 'consented')::boolean or (r ->> 'version')::int <> 2 or r ->> 'at' is null then raise 'E : accord %', r; end if;
  r := public.student_checkins() -> 'health';
  if not (r ->> 'consented')::boolean or (r ->> 'version')::int <> 2 then raise 'E : accord anglais pas compté %', r; end if;
  if pg_temp.serr(format('select public.student_checkin_answer(%L, %L)', (select v from pg_temp.sk where k = 'e'), '{"sleep": 4}')) <> 'ok' then raise 'E : réponse refusée'; end if;
  -- X : versions inconnues, absente ou nulle refusées, rien d'enregistré
  perform pg_temp.slogin('x');
  if pg_temp.serr('select public.student_checkin_consent(true, 3)') <> 'invalid_version' then raise 'X : version 3 acceptée'; end if;
  if pg_temp.serr('select public.student_checkin_consent(true, 0)') <> 'invalid_version' then raise 'X : version 0 acceptée'; end if;
  if pg_temp.serr('select public.student_checkin_consent(true)') <> 'invalid_version' then raise 'X : accord sans version'; end if;
  if (public.student_checkins() -> 'health' ->> 'consented')::boolean then raise 'X : consenti sans accord valable'; end if;
  if pg_temp.serr(format('select public.student_checkin_answer(%L, %L)', (select v from pg_temp.sk where k = 'x'), '{"sleep": 2}')) <> 'no_health_consent' then raise 'X : envoi sans accord'; end if;
  -- Retrait (sans version) : toujours possible
  perform pg_temp.slogin('e');
  if (public.student_checkin_consent(false) ->> 'consented')::boolean then raise 'E : retrait'; end if;
  perform public.student_checkin_consent(true, 2);
end $$;
reset role;
do $$ begin
  if (select version from public.checkin_health_consents where student_id = pg_temp.su('f')) <> 1
     or (select version from public.checkin_health_consents where student_id = pg_temp.su('e')) <> 2 then raise 'versions mal enregistrées'; end if;
  if exists (select 1 from public.checkin_health_consents where student_id = pg_temp.su('x')) then raise 'X : accord enregistré'; end if;
end $$;

-- Accord en base à une version qui n'est pas (ou plus) en vigueur (3) : ne compte pas, aucun envoi
insert into public.checkin_health_consents (student_id, coach_id, version) values (pg_temp.su('x'), pg_temp.su('k'), 3);
set role authenticated;
do $$ begin
  perform pg_temp.slogin('x');
  if (public.student_checkins() -> 'health' ->> 'consented')::boolean then raise 'X : version hors liste comptée'; end if;
  if pg_temp.serr(format('select public.student_checkin_answer(%L, %L)', (select v from pg_temp.sk where k = 'x'), '{"sleep": 2}')) <> 'no_health_consent' then raise 'X : envoi avec une version hors liste'; end if;
end $$;
reset role;
