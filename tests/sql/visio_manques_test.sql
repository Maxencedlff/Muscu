-- Vérifications de supabase/migrations/20261208030000_visio_manques.sql (lancées par tests/sql/run.sh) : visio_list
-- renvoie à l'appelé ses appels manqués (state 'missed') : sonnerie sans réponse, ou appel fini pendant qu'il sonnait ;
-- jamais à l'appelant, jamais un appel refusé ou décroché, ni de plus de 24 h ; 5 au plus.
-- Comptes simulés : K coach de S.
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e721'), ('00000000-0000-0000-0000-00000000e722');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-00000000e721', 'kim.vm', '🦁', now()), ('00000000-0000-0000-0000-00000000e722', 'sam.vm', '🦅', null);
insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-00000000e722', '00000000-0000-0000-0000-00000000e721');

do $$
declare k uuid := '00000000-0000-0000-0000-00000000e721'; s uuid := '00000000-0000-0000-0000-00000000e722';
        m1 uuid; m2 uuid; d uuid; a uuid; old uuid; l jsonb; n int;
begin
  -- S appelle K : sonnerie de plus de 45 s (manqué), appel raccroché par S pendant qu'il sonnait (manqué), refusé,
  -- décroché, et un manqué d'il y a 2 jours
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, created_at) values (s, k, 'instant', 'ringing', false, now() - interval '2 minutes') returning id into m1;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, created_at, ended_at) values (s, k, 'instant', 'ended', false, now() - interval '1 minute', now()) returning id into m2;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, answered_at) values (s, k, 'instant', 'declined', false, now()) returning id into d;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, answered_at, ended_at) values (s, k, 'instant', 'ended', false, now(), now()) returning id into a;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, created_at) values (s, k, 'instant', 'ringing', false, now() - interval '2 days') returning id into old;
  perform set_config('request.jwt.claim.sub', k::text, false);
  set local role authenticated;
  l := public.visio_list() -> 'calls';
  reset role;
  if not exists (select 1 from jsonb_array_elements(l) e where e ->> 'id' = m1::text and e ->> 'state' = 'missed') then raise 'sonnerie sans réponse : pas manquée'; end if;
  if not exists (select 1 from jsonb_array_elements(l) e where e ->> 'id' = m2::text and e ->> 'state' = 'missed') then raise 'raccroché pendant la sonnerie : pas manqué'; end if;
  if exists (select 1 from jsonb_array_elements(l) e where e ->> 'id' in (d::text, a::text, old::text)) then raise 'refusé, décroché ou vieux : dans la liste'; end if;
  if exists (select 1 from jsonb_array_elements(l) e where e ->> 'id' = m1::text and (e ->> 'mine')::boolean) then raise 'manqué marqué comme le mien'; end if;
  -- L'appelant ne voit pas ses propres appels manqués
  perform set_config('request.jwt.claim.sub', s::text, false);
  set local role authenticated;
  l := public.visio_list() -> 'calls';
  reset role;
  if exists (select 1 from jsonb_array_elements(l) e where e ->> 'state' = 'missed') then raise 'l''appelant voit un manqué'; end if;
  -- 5 au plus
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, created_at)
    select s, k, 'instant', 'ended', false, now() - make_interval(mins => g) from generate_series(3, 10) g;
  perform set_config('request.jwt.claim.sub', k::text, false);
  set local role authenticated;
  l := public.visio_list() -> 'calls';
  reset role;
  select count(*) into n from jsonb_array_elements(l) e where e ->> 'state' = 'missed';
  if n <> 5 then raise 'manqués : % au lieu de 5', n; end if;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

-- Ménage pour les tests suivants
delete from public.coach_links where coach_id = '00000000-0000-0000-0000-00000000e721';
delete from private.social_rate where user_id in ('00000000-0000-0000-0000-00000000e721', '00000000-0000-0000-0000-00000000e722');
delete from auth.users where id::text like '00000000-0000-0000-0000-00000000e72%';
