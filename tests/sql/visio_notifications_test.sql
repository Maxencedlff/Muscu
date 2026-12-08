-- Vérifications de supabase/migrations/20261208020000_visio_notifications.sql (lancées par tests/sql/run.sh) :
-- proposition → notification à l'élève, acceptation et refus → au coach, annulation → à l'autre ; réglage « Messages »
-- éteint → rien ; ref en file = id de la visio, ref ouverte = conversation ('@coach' pour l'élève, id de l'élève pour le
-- coach) ; relecture à l'envoi (visio annulée : la proposition ne part plus). Jetons FAUX.
-- Comptes simulés : K coach de S ; T sans lien.
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e711'), ('00000000-0000-0000-0000-00000000e712'),
  ('00000000-0000-0000-0000-00000000e713');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-00000000e711', 'kim.vn', '🦁', now()), ('00000000-0000-0000-0000-00000000e712', 'sam.vn', '🦅', null),
  ('00000000-0000-0000-0000-00000000e713', 'tom.vn', '🐼', null);
insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-00000000e712', '00000000-0000-0000-0000-00000000e711');
insert into public.push_devices (token, user_id, env) values
  (repeat('e1', 32), '00000000-0000-0000-0000-00000000e711', 'production'),
  (repeat('e2', 32), '00000000-0000-0000-0000-00000000e712', 'production');
insert into public.push_prefs (user_id, messages) values
  ('00000000-0000-0000-0000-00000000e711', true), ('00000000-0000-0000-0000-00000000e712', true);

do $$
declare k uuid := '00000000-0000-0000-0000-00000000e711'; s uuid := '00000000-0000-0000-0000-00000000e712';
        v1 uuid; v2 uuid; v3 uuid; o record;
begin
  if has_function_privilege('authenticated', 'private.push_on_visio()', 'execute') then raise 'déclencheur exécutable par l''API'; end if;
  -- Proposition (le coach) → l'élève
  perform set_config('request.jwt.claim.sub', k::text, false);
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at)
    values (s, k, 'scheduled', 'proposed', true, now() + interval '1 day') returning id into v1;
  select * into o from private.push_outbox x where x.ref = v1::text and x.kind = 'visio_proposed';
  if not found or o.recipient <> s or o.actor <> k then raise 'proposition : pas de notification à l''élève'; end if;
  if private.push_open_ref('visio_proposed', v1::text, s) <> '@coach' then raise 'élève : ref ouverte <> @coach'; end if;
  if not private.push_valid('visio_proposed', s, k, v1::text) then raise 'proposition valable refusée'; end if;
  if private.push_valid('visio_proposed', '00000000-0000-0000-0000-00000000e713', k, v1::text) then raise 'tiers accepté'; end if;
  -- Acceptation (l'élève) → le coach
  perform set_config('request.jwt.claim.sub', s::text, false);
  update public.visio_calls set state = 'accepted', answered_at = now() where id = v1;
  select * into o from private.push_outbox x where x.ref = v1::text and x.kind = 'visio_accepted';
  if not found or o.recipient <> k or o.actor <> s then raise 'acceptation : pas de notification au coach'; end if;
  if private.push_open_ref('visio_accepted', v1::text, k) <> s::text then raise 'coach : ref ouverte <> id de l''élève'; end if;
  -- La proposition n'est plus valable une fois acceptée (relue à l'envoi)
  if private.push_valid('visio_proposed', s, k, v1::text) then raise 'proposition acceptée encore valable'; end if;
  -- Annulation par le coach → l'élève
  perform set_config('request.jwt.claim.sub', k::text, false);
  update public.visio_calls set state = 'cancelled', ended_at = now() where id = v1;
  select * into o from private.push_outbox x where x.ref = v1::text and x.kind = 'visio_cancelled';
  if not found or o.recipient <> s or o.actor <> k then raise 'annulation par le coach : pas de notification à l''élève'; end if;
  if private.push_valid('visio_accepted', k, s, v1::text) then raise 'acceptation d''une visio annulée encore valable'; end if;
  -- Refus (l'élève) → le coach ; annulation par l'élève d'une visio acceptée → le coach
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at)
    values (s, k, 'scheduled', 'proposed', true, now() + interval '2 days') returning id into v2;
  perform set_config('request.jwt.claim.sub', s::text, false);
  update public.visio_calls set state = 'declined', answered_at = now() where id = v2;
  if not exists (select 1 from private.push_outbox x where x.ref = v2::text and x.kind = 'visio_declined' and x.recipient = k) then
    raise 'refus : pas de notification au coach'; end if;
  perform set_config('request.jwt.claim.sub', k::text, false);
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at)
    values (s, k, 'scheduled', 'accepted', true, now() + interval '3 days') returning id into v3;
  perform set_config('request.jwt.claim.sub', s::text, false);
  update public.visio_calls set state = 'cancelled', ended_at = now() where id = v3;
  if not exists (select 1 from private.push_outbox x where x.ref = v3::text and x.kind = 'visio_cancelled' and x.recipient = k and x.actor = s) then
    raise 'annulation par l''élève : pas de notification au coach'; end if;
  -- Rejoindre puis raccrocher (visio_join : accepted → live ; visio_hangup : live → accepted) : aucune nouvelle
  -- « acceptée » (audit RSSI du 08/12 : une notification fausse à chaque raccrochage)
  perform set_config('request.jwt.claim.sub', k::text, false);
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at)
    values (s, k, 'scheduled', 'proposed', true, now() + interval '6 minutes') returning id into v3;
  perform set_config('request.jwt.claim.sub', s::text, false);
  perform public.visio_respond(v3, true);
  perform public.visio_join(v3);
  if (select state from public.visio_calls where id = v3) <> 'live' then raise 'rejoindre : visio pas en cours'; end if;
  perform public.visio_hangup(v3);
  if (select state from public.visio_calls where id = v3) <> 'accepted' then raise 'raccrocher : visio pas revenue à acceptée'; end if;
  perform set_config('request.jwt.claim.sub', k::text, false);
  perform public.visio_join(v3);
  perform public.visio_hangup(v3);
  if (select count(*) from private.push_outbox x where x.ref = v3::text and x.kind = 'visio_accepted') <> 1 then
    raise 'rejoindre puis raccrocher : % notification(s) « acceptée » au lieu d''une',
      (select count(*) from private.push_outbox x where x.ref = v3::text and x.kind = 'visio_accepted'); end if;
  if exists (select 1 from private.push_outbox x where x.ref = v3::text and x.kind = 'visio_declined') then raise 'raccrocher : « refusée » en file'; end if;
  -- Annulation sans compte connu (tâche serveur) : rien
  perform set_config('request.jwt.claim.sub', '', false);
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at)
    values (s, k, 'scheduled', 'accepted', true, now() + interval '4 days') returning id into v3;
  update public.visio_calls set state = 'cancelled', ended_at = now() where id = v3;
  if exists (select 1 from private.push_outbox x where x.ref = v3::text and x.kind = 'visio_cancelled') then raise 'annulation sans auteur notifiée'; end if;
  -- Réglage « Messages » éteint chez l'élève : rien
  update public.push_prefs set messages = false where user_id = s;
  perform set_config('request.jwt.claim.sub', k::text, false);
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at)
    values (s, k, 'scheduled', 'proposed', true, now() + interval '5 days') returning id into v2;
  if exists (select 1 from private.push_outbox x where x.ref = v2::text) then raise 'réglage Messages éteint : notification quand même'; end if;
  -- Appel immédiat : rien de ce côté-là
  if exists (select 1 from private.push_outbox x where x.kind like 'visio_%' and x.ref not in
             (select id::text from public.visio_calls where kind = 'scheduled')) then raise 'appel immédiat notifié'; end if;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

-- Ménage pour les tests suivants
delete from private.push_outbox where recipient::text like '00000000-0000-0000-0000-00000000e71%';
delete from public.coach_links where coach_id = '00000000-0000-0000-0000-00000000e711';
delete from auth.users where id::text like '00000000-0000-0000-0000-00000000e71%';
