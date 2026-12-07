-- Vérifications de supabase/migrations/20261207020000_visio_occupe.sql (lancées par tests/sql/run.sh) : l'écran d'iOS
-- ne sonne pas chez un appelé déjà en appel (live), et sonne de nouveau une fois cet appel fini.
-- Comptes simulés : K coach de A et B ; K a un iPhone inscrit (jeton FAUX). Chaque bloc échoue (raise) si la règle
-- n'est pas tenue.
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e701'), ('00000000-0000-0000-0000-00000000e702'),
  ('00000000-0000-0000-0000-00000000e703');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-00000000e701', 'kim.oc', '🦁', now()), ('00000000-0000-0000-0000-00000000e702', 'ana.oc', '🦅', null),
  ('00000000-0000-0000-0000-00000000e703', 'bob.oc', '🐼', null);
insert into public.coach_links (student_id, coach_id) values
  ('00000000-0000-0000-0000-00000000e702', '00000000-0000-0000-0000-00000000e701'),
  ('00000000-0000-0000-0000-00000000e703', '00000000-0000-0000-0000-00000000e701');
insert into public.push_voip_devices (token, user_id, env, secret_hash)
  values (repeat('e7', 32), '00000000-0000-0000-0000-00000000e701', 'production', sha256('faux'));

do $$
declare live_id uuid; b1 uuid; b2 uuid; s uuid;
begin
  -- A en appel avec K (décroché) ; B appelle K : aucun ring en file
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, answered_at)
    values ('00000000-0000-0000-0000-00000000e702', '00000000-0000-0000-0000-00000000e701', 'instant', 'live', false, now())
    returning id into live_id;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach)
    values ('00000000-0000-0000-0000-00000000e703', '00000000-0000-0000-0000-00000000e701', 'instant', 'ringing', false)
    returning id into b1;
  if exists (select 1 from private.voip_outbox o where o.call_id = b1) then raise 'occupé : l''écran d''iOS sonne quand même'; end if;
  -- L'appel avec A fini : B rappelle, ça sonne
  update public.visio_calls set state = 'ended', ended_at = now() where id = live_id;
  update public.visio_calls set state = 'ended', ended_at = now() where id = b1;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach)
    values ('00000000-0000-0000-0000-00000000e703', '00000000-0000-0000-0000-00000000e701', 'instant', 'ringing', false)
    returning id into b2;
  if not exists (select 1 from private.voip_outbox o where o.call_id = b2 and o.kind = 'ring'
                 and o.recipient = '00000000-0000-0000-0000-00000000e701') then raise 'appelé libre : pas de ring'; end if;
  update public.visio_calls set state = 'ended', ended_at = now() where id = b2;
  -- Visio planifiée rejointe (live) avec A : occupé aussi
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at, answered_at)
    values ('00000000-0000-0000-0000-00000000e702', '00000000-0000-0000-0000-00000000e701', 'scheduled', 'live', true, now(), now())
    returning id into s;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach)
    values ('00000000-0000-0000-0000-00000000e703', '00000000-0000-0000-0000-00000000e701', 'instant', 'ringing', false)
    returning id into b1;
  if exists (select 1 from private.voip_outbox o where o.call_id = b1) then raise 'occupé en visio planifiée : sonne quand même'; end if;
  -- Un vieil appel live (plus de 90 min, clos par private.visio_state) ne bloque plus
  update public.visio_calls set answered_at = now() - interval '2 hours' where id = s;
  update public.visio_calls set state = 'ended', ended_at = now() where id = b1;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach)
    values ('00000000-0000-0000-0000-00000000e703', '00000000-0000-0000-0000-00000000e701', 'instant', 'ringing', false)
    returning id into b2;
  if not exists (select 1 from private.voip_outbox o where o.call_id = b2 and o.kind = 'ring') then raise 'appel live périmé : bloque encore'; end if;
end $$;

-- Ménage pour les tests suivants
delete from public.coach_links where coach_id = '00000000-0000-0000-0000-00000000e701';
delete from private.voip_outbox where recipient = '00000000-0000-0000-0000-00000000e701';
delete from auth.users where id::text like '00000000-0000-0000-0000-00000000e70%';
