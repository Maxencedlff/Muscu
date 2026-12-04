-- Vérifications de supabase/migrations/20261206010000_fiche_eleve.sql (lancées par tests/sql/run.sh) : droits (anon,
-- autre coach, non-coach, élève), notes privées jamais rendues à l'élève, forme canonique (mêmes cas que
-- cleanCoachProfile, tests/unit/coach-profile.mjs), blocage, bilan Accueil (créé une fois, envoyé d'office au nouvel
-- élève avec sa notification, jamais recréé, rôle donné à un autre modèle ou coupé), réponses qui remplissent les
-- champs vides seulement (jours, matériel, niveau, durée, « non » ignoré), effacement avec le lien et le compte,
-- limite d'écriture. Chaque bloc échoue (raise) si la règle n'est pas tenue. Comptes à part (…000000000feX).
--
-- K (fic0.k) est coach de S, T, puis U ; L (fic1.l) est un autre coach ; A n'est ni coach ni élève.

create function pg_temp.fu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-000000000fe' || translate(c, 'klstua', '012345'))::uuid $$;
create function pg_temp.flogin(c text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.fu(c)::text, ''), false) $$;
create function pg_temp.ferr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create table pg_temp.fk (k text primary key, v uuid);
grant execute on function pg_temp.fu(text), pg_temp.flogin(text), pg_temp.ferr(text) to authenticated, anon;
grant all on pg_temp.fk to authenticated;

insert into auth.users (id) select pg_temp.fu(c) from unnest(array['k', 'l', 's', 't', 'u', 'a']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at)
  select pg_temp.fu(c), 'fic' || translate(c, 'klstua', '012345') || '.' || c, '🦊', case when c in ('k', 'l') then now() end
  from unnest(array['k', 'l', 's', 't', 'u', 'a']) c;

-- ── Droits ───────────────────────────────────────────────
do $$
declare f text; r text;
begin
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.coach_student_profiles'::regclass) then raise 'RLS désactivée'; end if;
  if exists (select 1 from pg_policies p where p.tablename = 'coach_student_profiles') then raise 'politique RLS'; end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    foreach f in array array['public.coach_student_profiles', 'private.coach_welcome'] loop
      if has_table_privilege(r, f, 'select') or has_table_privilege(r, f, 'insert') or has_table_privilege(r, f, 'update')
         or has_table_privilege(r, f, 'delete') then raise '% a un droit sur %', r, f; end if;
    end loop;
  end loop;
  foreach f in array array['public.coach_student_profile(uuid)', 'public.coach_student_profile_save(uuid,jsonb,text)',
                           'public.student_profile()', 'public.coach_welcome()', 'public.coach_welcome_set(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then raise 'anon exécute %', f; end if;
    if not has_function_privilege('authenticated', f, 'execute') then raise 'authenticated sans %', f; end if;
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f::regprocedure) then
      raise 'security definer / search_path : %', f; end if;
  end loop;
  foreach f in array array['private.profile_data_ok(jsonb)', 'private.profile_fill(uuid)', 'private.welcome_seed(uuid)',
                           'private.profile_json(uuid,uuid)', 'private.profile_days_from(text)'] loop
    if has_function_privilege('authenticated', f, 'execute') then raise 'fonction privée exécutable : %', f; end if;
  end loop;
end $$;

-- ── Bilan Accueil : créé une fois, envoyé d'office ───────
set role authenticated;
do $$
declare t1 uuid; t2 uuid;
begin
  perform pg_temp.flogin('a');
  if pg_temp.ferr('select public.coach_welcome()') <> 'not_coach' then raise 'A : coach_welcome'; end if;
  perform pg_temp.flogin('k');
  t1 := (public.coach_welcome() ->> 'template')::uuid;
  t2 := (public.coach_welcome() ->> 'template')::uuid;
  if t1 is null or t1 <> t2 then raise 'Accueil : % puis %', t1, t2; end if;
  insert into pg_temp.fk values ('tpl', t1);
  perform pg_temp.flogin('l');
  insert into pg_temp.fk values ('tpl_l', (public.coach_welcome() ->> 'template')::uuid);
end $$;
reset role;
do $$
declare t public.coach_checkin_templates%rowtype;
begin
  select * into t from public.coach_checkin_templates x where x.id = (select v from pg_temp.fk where k = 'tpl');
  if t.coach_id <> pg_temp.fu('k') or t.name <> 'Accueil' or not private.checkin_items_ok(t.items) then raise 'modèle Accueil %', t; end if;
  if (select count(*) from public.coach_checkin_templates x where x.coach_id = pg_temp.fu('k')) <> 1 then raise 'un seul modèle'; end if;
end $$;
insert into public.push_devices (token, user_id, env) values (repeat('f', 64), pg_temp.fu('s'), 'production');
insert into public.push_prefs (user_id, coach) values (pg_temp.fu('s'), true);
insert into public.coach_links (student_id, coach_id) values (pg_temp.fu('s'), pg_temp.fu('k')), (pg_temp.fu('t'), pg_temp.fu('k'));
do $$
declare r public.coach_checkin_requests%rowtype;
begin
  select * into r from public.coach_checkin_requests x where x.student_id = pg_temp.fu('s');
  if r.id is null or r.template_id <> (select v from pg_temp.fk where k = 'tpl') or r.name <> 'Accueil'
     or r.due_at <> r.sent_at + interval '168 hours' or r.remind_at <> r.sent_at + interval '48 hours' then raise 'demande Accueil de S : %', r; end if;
  if (select count(*) from public.coach_checkin_requests x where x.student_id = pg_temp.fu('t')) <> 1 then raise 'demande Accueil de T'; end if;
  if not exists (select 1 from private.push_outbox o where o.recipient = pg_temp.fu('s') and o.kind = 'checkin' and o.ref = r.id::text) then
    raise 'notification du bilan Accueil'; end if;
  insert into pg_temp.fk values ('req_s', r.id), ('req_t', (select x.id from public.coach_checkin_requests x where x.student_id = pg_temp.fu('t')));
end $$;
-- Accord daté des bilans (20261127030000_bilans_accord_majeur) : donné par chaque élève lié
do $$ begin
  if to_regclass('public.checkin_health_consents') is not null then
    execute 'insert into public.checkin_health_consents (student_id, coach_id, version) select student_id, coach_id, private.checkin_health_version() from public.coach_links on conflict do nothing';
  end if;
end $$;

-- ── Fiche : lecture, écriture, forme canonique ───────────
set role authenticated;
do $$
declare r jsonb; s uuid := pg_temp.fu('s'); bad text;
begin
  perform pg_temp.flogin('k');
  r := public.coach_student_profile(s);
  if r -> 'data' <> '{}'::jsonb or r ->> 'notes' <> '' or r -> 'updated_at' <> 'null'::jsonb then raise 'fiche vide : %', r; end if;
  if r -> 'welcome' ->> 'request_id' <> (select v from pg_temp.fk where k = 'req_s')::text or r -> 'welcome' -> 'answered_at' <> 'null'::jsonb then
    raise 'Accueil en attente : %', r -> 'welcome'; end if;
  r := public.coach_student_profile_save(s, '{"goals": "Prendre 4 kg", "gear": ["gym", "dumbbells"], "days": [1, 3, 5], "minutes": 60, "level": "beginner"}',
                                         E'Genou droit fragile.\nParle peu.');
  if r -> 'data' ->> 'goals' <> 'Prendre 4 kg' or r -> 'data' -> 'days' <> '[1, 3, 5]'::jsonb or r ->> 'notes' <> E'Genou droit fragile.\nParle peu.'
     or r -> 'updated_at' = 'null'::jsonb then raise 'enregistrement : %', r; end if;
  -- Ce que cleanCoachProfile aurait corrigé est refusé
  foreach bad in array array['{"x": 1}', '{"goals": ""}', '{"goals": " Prendre"}', '{"goals": 3}', '{"gear": ["dumbbells", "gym"]}',
      '{"gear": ["gym", "gym"]}', '{"gear": ["yacht"]}', '{"gear": []}', '{"days": [3, 1]}', '{"days": [0]}', '{"days": [8]}', '{"days": [1, 1]}',
      '{"days": ["1"]}', '{"days": []}', '{"minutes": 10}', '{"minutes": 241}', '{"minutes": 60.5}', '{"minutes": "60"}', '{"level": "pro"}',
      '[]', 'null'] loop
    if pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', s, bad, '')) <> 'invalid_profile' then raise 'accepté : %', bad; end if;
  end loop;
  if pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', s, '{"goals": "' || repeat('a', 1001) || '"}', '')) <> 'invalid_profile'
     or pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', s, '{}', repeat('n', 4001))) <> 'invalid_profile'
     or pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', s, '{}', ' note')) <> 'invalid_profile'
     or pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, null)', s, '{}')) <> 'invalid_profile' then
    raise 'texte non canonique accepté'; end if;
  if pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', s, '{"goals": "' || repeat('a', 1000) || '"}', '')) <> 'ok' then
    raise '1 000 caractères refusés'; end if;
  perform public.coach_student_profile_save(s, '{"goals": "Prendre 4 kg", "gear": ["gym", "dumbbells"], "days": [1, 3, 5], "minutes": 60, "level": "beginner"}',
                                            E'Genou droit fragile.\nParle peu.');
  -- Autre coach, non-coach, pas mon élève
  perform pg_temp.flogin('l');
  if pg_temp.ferr(format('select public.coach_student_profile(%L)', s)) <> 'not_found'
     or pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', s, '{}', '')) <> 'not_found' then raise 'L lit la fiche de S'; end if;
  perform pg_temp.flogin('a');
  if pg_temp.ferr(format('select public.coach_student_profile(%L)', s)) <> 'not_coach' then raise 'A lit la fiche de S'; end if;
  perform pg_temp.flogin('k');
  if pg_temp.ferr(format('select public.coach_student_profile(%L)', pg_temp.fu('a'))) <> 'not_found' then raise 'K lit A'; end if;
  -- L'élève : sa fiche, jamais les notes
  perform pg_temp.flogin('s');
  r := public.student_profile();
  if not (r ->> 'coach')::boolean or r -> 'data' ->> 'goals' <> 'Prendre 4 kg' or r ? 'notes' or r::text like '%Genou%' then raise 'élève : %', r; end if;
  if pg_temp.ferr(format('select public.coach_student_profile(%L)', s)) <> 'not_coach' then raise 'S lit sa fiche de coach'; end if;
  perform pg_temp.flogin('a');
  r := public.student_profile();
  if (r ->> 'coach')::boolean or r -> 'data' <> 'null'::jsonb then raise 'A : %', r; end if;
  perform pg_temp.flogin('t');
  r := public.student_profile();
  if not (r ->> 'coach')::boolean or r -> 'data' <> 'null'::jsonb then raise 'T sans fiche : %', r; end if;
end $$;
reset role;
set role anon;
do $$ begin
  if pg_temp.ferr('select public.student_profile()') not like 'permission denied%' then raise 'anon lit une fiche'; end if;
end $$;
reset role;

-- ── Réponses au bilan Accueil → champs vides de la fiche ─
set role authenticated;
do $$
declare r jsonb;
begin
  -- T : fiche vide, tout vient du bilan ; « non » aux blessures n'est pas gardé
  perform pg_temp.flogin('t');
  perform public.student_checkin_answer((select v from pg_temp.fk where k = 'req_t'), jsonb_build_object(
    'weight', 72.5, 'qprofgoal', 'Sèche pour l''été', 'qprofhurt', 'Non.', 'qprofgear', 'Salle, et des haltères à la maison',
    'qprofdays', 'Lundi, mercredi et le week-end', 'qproftime', 75, 'qproflevl', 4, 'qproffood', 'Lactose'));
  perform pg_temp.flogin('k');
  r := public.coach_student_profile(pg_temp.fu('t'));
  if r -> 'data' <> '{"goals": "Sèche pour l''été", "gear": ["gym", "home", "dumbbells"], "gearNote": "Salle, et des haltères à la maison",
                      "days": [1, 3, 6, 7], "minutes": 75, "level": "advanced", "food": "Lactose"}'::jsonb then raise 'fiche de T : %', r -> 'data'; end if;
  if r -> 'welcome' -> 'answered_at' = 'null'::jsonb then raise 'Accueil répondu : %', r -> 'welcome'; end if;
  -- S : ce que le coach a écrit reste, le reste se complète
  perform pg_temp.flogin('s');
  perform public.student_checkin_answer((select v from pg_temp.fk where k = 'req_s'), jsonb_build_object(
    'qprofgoal', 'Perdre du ventre', 'qprofhurt', 'Épaule gauche', 'qproftime', 400, 'qproflevl', 1, 'qprofdays', 'tous les jours'));
  perform pg_temp.flogin('k');
  r := public.coach_student_profile(pg_temp.fu('s'));
  if r -> 'data' <> '{"goals": "Prendre 4 kg", "gear": ["gym", "dumbbells"], "days": [1, 3, 5], "minutes": 60, "level": "beginner",
                      "injuries": "Épaule gauche"}'::jsonb or r ->> 'notes' <> E'Genou droit fragile.\nParle peu.' then raise 'fiche de S : %', r; end if;
end $$;
reset role;
do $$ begin
  if not (select private.profile_data_ok(p.data) from public.coach_student_profiles p where p.student_id = pg_temp.fu('t')) then
    raise 'fiche remplie non canonique'; end if;
  if private.profile_days_from('mar et jeu, pas le samedi') <> '[2, 4, 6]'::jsonb then raise 'jours : mar jeu'; end if;
  if private.profile_days_from('du lundi au vendredi') <> '[1, 2, 3, 4, 5]'::jsonb then raise 'jours : lundi au vendredi'; end if;
  if private.profile_days_from('en semaine, le soir') <> '[1, 2, 3, 4, 5]'::jsonb then raise 'jours : en semaine'; end if;
  if private.profile_days_from('sam-lun') <> '[1, 6, 7]'::jsonb then raise 'jours : samedi au lundi'; end if;
  if private.profile_days_from('je ne sais pas') is not null then raise 'jours : aucun'; end if;
  if private.profile_days_from('7j/7') <> '[1, 2, 3, 4, 5, 6, 7]'::jsonb then raise 'jours : 7j/7'; end if;
  if private.profile_gear_from('barre de traction et élastiques') <> '["bands", "pullup"]'::jsonb then raise 'matériel : traction'; end if;
  if private.profile_gear_from('une barre et des poulies') <> '["barbell", "machines"]'::jsonb then raise 'matériel : barre'; end if;
  if not private.profile_empty_answer('aucune') or not private.profile_empty_answer(' RAS ') or private.profile_empty_answer('Non, mais le dos') then
    raise 'réponse vide'; end if;
end $$;

-- ── Rôle « envoyé d'office » : coupé, donné à un autre modèle, jamais recréé ──
set role authenticated;
do $$
declare other uuid;
begin
  perform pg_temp.flogin('k');
  if pg_temp.ferr(format('select public.coach_welcome_set(%L)', (select v from pg_temp.fk where k = 'tpl_l'))) <> 'not_found' then
    raise 'modèle d''un autre coach accepté'; end if;
  if public.coach_welcome_set(null) -> 'template' <> 'null'::jsonb or public.coach_welcome() -> 'template' <> 'null'::jsonb then raise 'coupé'; end if;
  other := (public.coach_template_save(null, 'Départ', '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": false, "unit": "kg"}]') ->> 'id')::uuid;
  insert into pg_temp.fk values ('other', other);
end $$;
reset role;
insert into public.coach_links (student_id, coach_id) values (pg_temp.fu('u'), pg_temp.fu('k'));
do $$ begin
  if exists (select 1 from public.coach_checkin_requests x where x.student_id = pg_temp.fu('u')) then raise 'envoyé alors que coupé'; end if;
end $$;
delete from public.coach_links where student_id = pg_temp.fu('u');
set role authenticated;
do $$ begin
  perform pg_temp.flogin('k');
  if (public.coach_welcome_set((select v from pg_temp.fk where k = 'other')) ->> 'template')::uuid <> (select v from pg_temp.fk where k = 'other') then raise 'autre modèle'; end if;
end $$;
reset role;
insert into public.coach_links (student_id, coach_id) values (pg_temp.fu('u'), pg_temp.fu('k'));
do $$ begin
  if (select x.template_id from public.coach_checkin_requests x where x.student_id = pg_temp.fu('u')) <> (select v from pg_temp.fk where k = 'other') then
    raise 'autre modèle non envoyé'; end if;
end $$;
set role authenticated;
do $$ begin
  perform pg_temp.flogin('k');
  perform public.coach_template_delete((select v from pg_temp.fk where k = 'other'));
  perform public.coach_template_delete((select v from pg_temp.fk where k = 'tpl'));
  if public.coach_welcome() -> 'template' <> 'null'::jsonb then raise 'Accueil recréé'; end if;
end $$;
reset role;

-- ── Blocage (il coupe le lien : 20261127010000_blocage_coupe_coach), départ, compte supprimé ──
set role authenticated;
do $$ begin
  perform pg_temp.flogin('k');
  perform public.coach_student_profile_save(pg_temp.fu('u'), '{"goals": "Courir"}', 'note');
end $$;
reset role;
insert into public.blocks (blocker_id, blocked_id) values (pg_temp.fu('s'), pg_temp.fu('k'));
set role authenticated;
do $$ begin
  perform pg_temp.flogin('k');
  if pg_temp.ferr(format('select public.coach_student_profile(%L)', pg_temp.fu('s'))) <> 'not_found' then raise 'fiche lue malgré le blocage'; end if;
  perform pg_temp.flogin('s');
  if public.student_profile() -> 'data' <> 'null'::jsonb then raise 'élève bloquant : fiche rendue'; end if;
end $$;
reset role;
delete from public.blocks where blocker_id = pg_temp.fu('s');
do $$ begin
  -- Le blocage coupe le lien (20261127010000, s'il est en place) : la fiche part avec lui
  if exists (select 1 from public.coach_student_profiles p where p.student_id = pg_temp.fu('s'))
     <> exists (select 1 from public.coach_links l where l.student_id = pg_temp.fu('s')) then raise 'fiche et lien de S'; end if;
  delete from public.coach_links where student_id = pg_temp.fu('s');
  if not exists (select 1 from public.coach_student_profiles p where p.student_id = pg_temp.fu('u')) then raise 'fiche de U absente avant le départ'; end if;
end $$;
delete from public.coach_links where student_id = pg_temp.fu('u');
delete from auth.users where id = pg_temp.fu('t');
do $$ begin
  if exists (select 1 from public.coach_student_profiles p where p.student_id in (pg_temp.fu('u'), pg_temp.fu('t'))) then raise 'fiche gardée après le lien ou le compte'; end if;
end $$;
delete from auth.users where id = pg_temp.fu('k');
do $$ begin
  if exists (select 1 from private.coach_welcome w where w.coach_id = pg_temp.fu('k')) then raise 'réglage Accueil gardé après le compte'; end if;
end $$;

-- ── Limite d'écriture : 120 par heure ────────────────────
insert into auth.users (id) values (pg_temp.fu('k'));
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values (pg_temp.fu('k'), 'fic0.k', '🦊', now());
insert into public.coach_links (student_id, coach_id) values (pg_temp.fu('s'), pg_temp.fu('k'));
set role authenticated;
do $$
declare i int;
begin
  perform pg_temp.flogin('k');
  for i in 1..120 loop perform public.coach_student_profile_save(pg_temp.fu('s'), '{}', ''); end loop;
  if pg_temp.ferr(format('select public.coach_student_profile_save(%L, %L, %L)', pg_temp.fu('s'), '{}', '')) <> 'rate_limited' then raise 'limite'; end if;
end $$;
reset role;

delete from auth.users where id in (select pg_temp.fu(c) from unnest(array['k', 'l', 's', 't', 'u', 'a']) c);
