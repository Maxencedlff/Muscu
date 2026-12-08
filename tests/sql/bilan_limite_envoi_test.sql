-- Vérifications de supabase/migrations/20261208050000_bilan_limite_envoi.sql (lancées par tests/sql/run.sh) : un envoi
-- de bilan qui n'ouvre rien (déjà à remplir chez l'élève) ne compte pas dans les 30 envois des 24 heures ; un envoi qui
-- ouvre une demande compte une fois ; la limite reste à 30. Comptes à part (…0000005e01xx).
--
-- C (coach) suit E ; un modèle « Hebdo ».

insert into auth.users (id) values ('00000000-0000-0000-0000-0000005e0101'), ('00000000-0000-0000-0000-0000005e0102');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-0000005e0101', 'lim0.c', '🦊', now()), ('00000000-0000-0000-0000-0000005e0102', 'lim1.e', '🦊', null);
insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-0000005e0102', '00000000-0000-0000-0000-0000005e0101');
insert into public.coach_checkin_templates (id, coach_id, name, items) values ('00000000-0000-4000-8000-0000005e0103', '00000000-0000-0000-0000-0000005e0101', 'Hebdo',
  '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]');

set role authenticated;
do $$
declare
  tpl uuid := '00000000-0000-4000-8000-0000005e0103';
  e uuid := '00000000-0000-0000-0000-0000005e0102';
  n int;
  counted int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000005e0101', false);
  -- 1er envoi : la demande s'ouvre, compté une fois
  if (public.coach_checkin_send_now(tpl, array[e]) ->> 'sent')::int <> 1 then raise 'premier envoi pas parti'; end if;
  -- 40 envois de plus : déjà à remplir, rien ne part, rien n'est compté, jamais « rate_limited »
  for n in 1..40 loop
    if (public.coach_checkin_send_now(tpl, array[e]) ->> 'sent')::int <> 0 then raise 'demande doublée'; end if;
  end loop;
  reset role;
  counted := (select count(*) from private.social_rate r where r.user_id = '00000000-0000-0000-0000-0000005e0101' and r.action = 'checkin_send');
  if counted <> 1 then raise 'envois comptés : % (1 attendu)', counted; end if;
  -- La limite tient toujours : 29 de plus comptés (30 en tout), la demande refermée, l'envoi suivant est refusé
  insert into private.social_rate (user_id, action) select '00000000-0000-0000-0000-0000005e0101', 'checkin_send' from generate_series(1, 29);
  delete from public.coach_checkin_requests r where r.student_id = e;
  set role authenticated;
  begin
    perform public.coach_checkin_send_now(tpl, array[e]);
    raise 'limite des 30 envois franchie';
  exception when others then
    if sqlerrm <> 'rate_limited' then raise; end if;
  end;
end $$;
reset role;
-- Comptes du test retirés : les autres tests (parrainage : codes créés ce mois-ci) ne les voient pas
delete from private.social_rate where user_id = '00000000-0000-0000-0000-0000005e0101';
delete from public.coach_checkin_requests where coach_id = '00000000-0000-0000-0000-0000005e0101';
delete from public.coach_checkin_templates where coach_id = '00000000-0000-0000-0000-0000005e0101';
delete from public.coach_links where coach_id = '00000000-0000-0000-0000-0000005e0101';
delete from public.user_profiles where user_id in ('00000000-0000-0000-0000-0000005e0101', '00000000-0000-0000-0000-0000005e0102');
delete from auth.users where id in ('00000000-0000-0000-0000-0000005e0101', '00000000-0000-0000-0000-0000005e0102');
