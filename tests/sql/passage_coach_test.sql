-- Vérifications de 20261204030000_passage_coach.sql (coach qui redevient pratiquant), lancées par tests/sql/run.sh.
-- Comptes simulés …00000b0bXXXX : C coach (abonnement coach10, élève de son propre coach P), P coach de C, E1 et E2
-- élèves de C, X un compte ordinaire. Rien n'est appliqué en production : Postgres local jetable.

create function pg_temp.berr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.bu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000b0b' || c)::uuid $$;
create function pg_temp.blogin(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', u::text, false) $$;
grant execute on function pg_temp.berr(text), pg_temp.bu(text), pg_temp.blogin(uuid) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.bu(c) from unnest(array['000c', '000d', '00e1', '00e2', '00e3', '0001']) c;
insert into public.user_profiles (user_id, username, avatar_emoji) values
  (pg_temp.bu('000c'), 'pass.coach', '🦁'), (pg_temp.bu('000d'), 'pass.p', '🦊'), (pg_temp.bu('00e1'), 'pass.e1', '🐼'),
  (pg_temp.bu('00e2'), 'pass.e2', '⭐'), (pg_temp.bu('00e3'), 'pass.e3', '🌊'), (pg_temp.bu('0001'), 'pass.x', '🦉');
update public.user_profiles set coach_at = now() where user_id in (pg_temp.bu('000c'), pg_temp.bu('000d'));
insert into public.coach_requests (user_id, card_name, card_number, diploma, status, decided_at)
  values (pg_temp.bu('000c'), 'Coach Essai', '06912ED0777', 'BPJEPS', 'approved', now());
select private.coach_ensure_code(pg_temp.bu('000c'));
insert into public.coach_invites (code, coach_id, expires_at) values ('BXBCDEFG', pg_temp.bu('000c'), now() + interval '7 days')
  on conflict do nothing;
insert into public.coach_cards (user_id, card_number) values (pg_temp.bu('000c'), '06912ED0777');
insert into public.coach_links (student_id, coach_id) values (pg_temp.bu('00e1'), pg_temp.bu('000c')), (pg_temp.bu('00e2'), pg_temp.bu('000c')),
  (pg_temp.bu('000c'), pg_temp.bu('000d'));
insert into public.coach_removed (coach_id, student_id) values (pg_temp.bu('000c'), pg_temp.bu('00e3'));
insert into public.coach_programmes (coach_id, student_id, id, data) values (pg_temp.bu('000c'), pg_temp.bu('00e1'), 'prog1', '{"name": "Push"}');
-- Abonnement coach du coach (palier de 10) : ses élèves sont offerts
insert into public.entitlement_claims (user_id, original_transaction_id, product_id, kind, expires_at)
  values (pg_temp.bu('000c'), 'b0b-tx-1', 'com.mdlf.training.coach10.monthly', 'sub', now() + interval '20 days');
insert into public.coach_directory (coach_id, listed, city) values (pg_temp.bu('000c'), true, 'Nantes');
insert into public.coach_join_requests (student_id, coach_id) values (pg_temp.bu('0001'), pg_temp.bu('000c'));

-- ── Droits ──
do $$ begin
  if has_table_privilege('authenticated', 'public.coach_farewells', 'select') then raise 'adieux lisibles en direct'; end if;
  if has_function_privilege('anon', 'public.coach_step_down()', 'execute') then raise 'anon arrête'; end if;
  if has_function_privilege('authenticated', 'private.coach_role_off(uuid)', 'execute') then raise 'retrait du rôle ouvert'; end if;
  if (private.coach_cover(pg_temp.bu('00e1')) ->> 'state') <> 'active' then raise 'élève offert avant : %', private.coach_cover(pg_temp.bu('00e1')); end if;
end $$;

set role authenticated;
do $$
declare r jsonb;
begin
  perform pg_temp.blogin(pg_temp.bu('0001'));
  if pg_temp.berr('select public.coach_step_down()') is distinct from 'not_coach' then raise 'arrêt d''un non-coach'; end if;
  if public.student_farewell() is not null then raise 'adieu sans coach'; end if;
  perform pg_temp.blogin(pg_temp.bu('000c'));
  r := public.coach_step_down();
  if r ->> 'students' <> '2' or r ->> 'coach_product' <> 'com.mdlf.training.coach10.monthly' then raise 'arrêt : %', r; end if;
  if pg_temp.berr('select public.coach_step_down()') is distinct from 'not_coach' then raise 'arrêt rejoué'; end if;
  -- Son propre coach reste ; sa demande est effacée (une nouvelle repart en vérification)
  if public.coach_state() #>> '{coach,user_id}' <> pg_temp.bu('000d')::text then raise 'son coach perdu'; end if;
  if public.coach_state() ->> 'is_coach' <> 'false' then raise 'encore coach'; end if;
  if public.coach_request_state() ->> 'status' <> 'none' then raise 'demande gardée'; end if;
  if public.coach_request_submit('Coach Essai', '06912ED0777', 'BPJEPS') ->> 'status' <> 'pending' then raise 'nouvelle demande'; end if;
  -- Élèves prévenus, détachés, offerts 7 jours
  perform pg_temp.blogin(pg_temp.bu('00e1'));
  if public.coach_state() -> 'coach' <> 'null'::jsonb then raise 'élève encore lié'; end if;
  r := public.student_farewell();
  if r ->> 'name' <> 'pass.coach' or r ->> 'cover_until' is null then raise 'adieu : %', r; end if;
  perform public.student_farewell_seen();
  if public.student_farewell() is not null then raise 'adieu redit'; end if;
  perform pg_temp.blogin(pg_temp.bu('00e2'));
  if public.student_farewell() ->> 'name' <> 'pass.coach' then raise 'adieu du second élève'; end if;
end $$;
reset role;

do $$ begin
  -- Grâce de 7 jours lue par coach_cover, statut coach_team gardé
  if private.coach_cover(pg_temp.bu('00e1')) ->> 'state' <> 'grace' or (private.coach_cover(pg_temp.bu('00e1')) ->> 'until')::timestamptz < now() + interval '6 days' then
    raise 'grâce : %', private.coach_cover(pg_temp.bu('00e1'));
  end if;
  if private.coach_cover(pg_temp.bu('00e1')) ->> 'coach' <> 'pass.coach' then raise 'nom du coach dans l''offre'; end if;
  -- Grâce passée : plus rien
  update public.coach_farewells set cover_until = now() - interval '1 second' where student_id = pg_temp.bu('00e1');
  if private.coach_cover(pg_temp.bu('00e1')) is not null then raise 'offre après la grâce'; end if;
  -- Cascades et nettoyage du rôle
  if exists (select 1 from public.coach_programmes p where p.coach_id = pg_temp.bu('000c')) then raise 'programme envoyé resté'; end if;
  if exists (select 1 from public.coach_removed r where r.coach_id = pg_temp.bu('000c')) then raise 'retrait resté'; end if;
  if exists (select 1 from public.coach_invites i where i.coach_id = pg_temp.bu('000c') and not i.permanent) then raise 'code de 7 jours resté'; end if;
  if not exists (select 1 from public.coach_invites i where i.coach_id = pg_temp.bu('000c') and i.permanent) then raise 'code permanent perdu'; end if;
  if exists (select 1 from public.coach_cards c where c.user_id = pg_temp.bu('000c')) then raise 'badge resté'; end if;
  if exists (select 1 from public.coach_directory d where d.coach_id = pg_temp.bu('000c')) then raise 'fiche de l''annuaire restée'; end if;
  if exists (select 1 from public.coach_join_requests q where q.coach_id = pg_temp.bu('000c')) then raise 'demande reçue restée'; end if;
  if (select students from private.coach_stepdowns where user_id = pg_temp.bu('000c')) <> 2 then raise 'journal'; end if;
  -- L'abonnement Apple n'est pas touché
  if not exists (select 1 from public.entitlement_claims c where c.user_id = pg_temp.bu('000c') and c.revoked_at is null) then raise 'abonnement touché'; end if;
end $$;

-- Badge suspendu par l'administrateur : arrêter ne l'efface pas ; verrou éteint et coach sans abonnement : aucune grâce
update public.user_profiles set coach_at = now() where user_id = pg_temp.bu('000d');
insert into public.coach_cards (user_id, card_number, status, suspended_at) values (pg_temp.bu('000d'), '06912ED0888', 'suspended', now());
set role authenticated;
do $$ begin
  perform pg_temp.blogin(pg_temp.bu('000d'));
  if public.coach_step_down() ->> 'students' <> '1' then raise 'arrêt de P'; end if;
  perform pg_temp.blogin(pg_temp.bu('000c'));
  if public.student_farewell() ->> 'name' <> 'pass.p' or public.student_farewell() ->> 'cover_until' is not null then raise 'adieu sans offre : %', public.student_farewell(); end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.coach_cards c where c.user_id = pg_temp.bu('000d') and c.status = 'suspended') then raise 'badge suspendu effacé'; end if;
  if private.coach_cover(pg_temp.bu('000c')) is not null then raise 'offre sans abonnement'; end if;
end $$;

delete from auth.users where id::text like '00000000-0000-0000-0000-00000b0b%';
