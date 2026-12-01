-- Données du test de charge (docs/TEST_CHARGE.md), sur un projet de TEST jetable seulement, après preparer.mjs :
--   psql "<connexion du projet de test>" -v coachs=20 -v eleves=20 -f tools/charge/seed.sql
-- Rôles : la MÊME règle que preparer.mjs (comptes 1 à C coachs ; C+1 à C+C×E élèves du coach ((k-C-1) % C)+1 ; le reste seuls).
-- Rejouable : tout est effacé puis réécrit pour les comptes charge-NNNN@charge.test, rien d'autre n'est touché.
\set ON_ERROR_STOP on
\if :{?coachs}
\else
  \set coachs 20
\endif
\if :{?eleves}
\else
  \set eleves 20
\endif
select set_config('charge.coachs', :'coachs', false), set_config('charge.eleves', :'eleves', false);

begin;

-- Garde : jamais une base qui a de vrais comptes (production, ou copie restaurée de la production)
do $$
begin
  if exists (select 1 from auth.users where email is null or email !~ '^charge-[0-9]{4}@charge\.test$') then
    raise exception 'Cette base a de vrais comptes : seed refusé (test de charge seulement sur un projet jetable)';
  end if;
  if not exists (select 1 from auth.users) then
    raise exception 'Aucun compte de charge : lance d''abord tools/charge/preparer.mjs';
  end if;
end $$;

create temporary table charge_users on commit drop as
select u.id as uid, substring(u.email from '^charge-([0-9]{4})@')::int as n
from auth.users u;

-- Ménage d'une préparation précédente (séances, liens, abonnements du social)
delete from public.sessions s using charge_users c where s.user_id = c.uid;
delete from public.coach_links l using charge_users c where l.student_id = c.uid;
delete from public.follows f using charge_users c where f.follower_id = c.uid;

-- Profils : pseudo, social allumé, rôle coach pour les C premiers
insert into public.user_profiles (user_id, username, social_at, coach_at)
select c.uid, 'charge' || lpad(c.n::text, 4, '0'), now(),
       case when c.n <= current_setting('charge.coachs')::int then now() end
from charge_users c
on conflict (user_id) do update set username = excluded.username, social_at = excluded.social_at, coach_at = excluded.coach_at;

-- Élèves rattachés à leur coach
insert into public.coach_links (student_id, coach_id)
select s.uid, k.uid
from charge_users s
join charge_users k on k.n = ((s.n - current_setting('charge.coachs')::int - 1) % current_setting('charge.coachs')::int) + 1
where current_setting('charge.coachs')::int > 0
  and s.n > current_setting('charge.coachs')::int
  and s.n <= current_setting('charge.coachs')::int * (1 + current_setting('charge.eleves')::int);

-- Social : chacun suit les 5 comptes suivants (abonnement accepté), en anneau
insert into public.follows (follower_id, followee_id, status, responded_at)
select a.uid, b.uid, 'accepted', now()
from charge_users a
cross join generate_series(1, 5) d
join charge_users b on b.n = ((a.n - 1 + d) % (select count(*) from charge_users)) + 1
where a.uid <> b.uid
on conflict do nothing;

-- 60 séances par compte, une tous les deux jours (forme lue par private.session_public)
insert into public.sessions (user_id, id, data, client_mod)
select c.uid, 'charge-' || k,
       jsonb_build_object(
         'date', (extract(epoch from now() - make_interval(days => 2 * k)) * 1000)::bigint,
         'duration', 3600, 'label', (array['Push', 'Pull', 'Jambes'])[1 + k % 3], 'category', 'muscu',
         'exercises', jsonb_build_array(
           jsonb_build_object('name', 'Développé couché', 'sets', jsonb_build_array(
             jsonb_build_object('weight', 60 + k % 10, 'reps', 10), jsonb_build_object('weight', 60 + k % 10, 'reps', 9),
             jsonb_build_object('weight', 60 + k % 10, 'reps', 8))),
           jsonb_build_object('name', 'Rowing barre', 'sets', jsonb_build_array(
             jsonb_build_object('weight', 50, 'reps', 10), jsonb_build_object('weight', 50, 'reps', 10))))),
       now()
from charge_users c cross join generate_series(1, 60) k;

commit;
analyze public.sessions, public.follows, public.coach_links, public.user_profiles;

select count(*) as comptes,
       (select count(*) from public.coach_links) as liens_coach,
       (select count(*) from public.follows) as abonnements,
       (select count(*) from public.sessions) as seances
from auth.users;
