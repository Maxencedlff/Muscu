-- ═══════════════════════════════════════════════════════════
--  Fiche profil de l'élève et bilan « Accueil » (04/12/2026, audit « coach pressé », manques n° 1 et n° 13 :
--  le coach garde objectifs, blessures, matériel, disponibilités et ses notes dans un carnet à côté ; aucun
--  questionnaire d'accueil ne remplit une fiche). Contrat : docs/COACH_SUIVI.md, « Fiche profil de l'élève ».
--  ÉCRITE, PAS APPLIQUÉE : attend le feu vert de Maxence.
--  Retour arrière : supabase/rollback/20261206010000_fiche_eleve_down.sql. Tests : tests/sql/fiche_eleve_test.sql,
--  tests/sql/fiche_eleve_rollback_test.sh.
--
--  Fiche : public.coach_student_profiles, une ligne par élève, sous SON lien coach (clé étrangère (student_id,
--  coach_id) vers coach_links on delete cascade) : quitter le coach, être retiré, supprimer un des deux comptes
--  efface la fiche, notes privées comprises.
--    - data : forme canonique de cleanCoachProfile (js/data/coach-profile.js) : goals, injuries, food, gearNote
--      (texte, checkinText, 1 000 caractères), gear (liste fermée, ordre fixe), days (jours ISO 1 à 7, triés),
--      minutes (15 à 240), level (beginner, intermediate, advanced). Le serveur ne corrige rien : ce que le
--      client aurait corrigé est refusé (invalid_profile), comme les bilans (20261125010000_bilans_coach.sql).
--    - notes : notes privées du coach (checkinText, 4 000 caractères). JAMAIS rendues à l'élève.
--  Accès : RLS activée sans politique, aucun GRANT sur la table ; RPC security definer, search_path vide,
--  utilisateur pris dans auth.uid(), authenticated seulement :
--    - coach_student_profile(student), coach_student_profile_save(student, data, notes) : le coach lié, encore
--      coach, sans blocage (private.checkin_my_student) ; 120 enregistrements par heure (rate_limited) ;
--    - student_profile() : l'élève lit sa fiche SANS les notes.
--
--  Bilan Accueil : chaque coach a au plus un modèle envoyé d'office à un nouvel élève (private.coach_welcome).
--  Le modèle « Accueil » (poids, puis questions aux clés réservées qprof…) est créé une seule fois par coach : par
--  cette migration pour les coachs déjà là, sinon au premier appel de coach_welcome() (l'app et le site l'appellent à
--  l'ouverture de l'espace coach, avant que le coach ait pu donner son code) ; un modèle supprimé n'est jamais recréé.
--  coach_welcome_set(template) donne le rôle à un autre de ses modèles, ou null : plus rien d'envoyé d'office.
--  À la création d'un lien (déclencheur coach_links_welcome), la demande part comme un envoi à la demande
--  (private.checkin_open : push « checkin », 7 jours pour répondre, rappel à 48 h). Une erreur de l'envoi ne
--  bloque jamais l'arrivée de l'élève (avertissement seulement).
--  Réponse : un bilan répondu qui contient des questions qprof… remplit les champs VIDES de la fiche
--  (déclencheur coach_checkin_requests_profile) ; ce que le coach a déjà écrit n'est jamais écrasé.
--
--  Sans cette migration : l'app et le site gardent leur repli (fiche indisponible, rien d'envoyé d'office).
-- ═══════════════════════════════════════════════════════════

-- ── Données ──────────────────────────────────────────────

create table public.coach_student_profiles (
  student_id uuid primary key,
  coach_id   uuid not null,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  notes      text not null default '' check (char_length(notes) <= 4000),
  updated_at timestamptz not null default now(),
  foreign key (student_id, coach_id) references public.coach_links (student_id, coach_id) on delete cascade
);
create index coach_student_profiles_link on public.coach_student_profiles (student_id, coach_id);
alter table public.coach_student_profiles enable row level security;
-- Aucune politique : RLS fermée (défense en profondeur, en plus des GRANT)
revoke all on public.coach_student_profiles from public, anon, authenticated, service_role;

-- Modèle envoyé d'office à chaque nouvel élève (template_id null : rien). Une ligne = le modèle Accueil a déjà été
-- créé une fois pour ce coach (jamais recréé, même supprimé).
create table private.coach_welcome (
  coach_id    uuid primary key references auth.users(id) on delete cascade,
  template_id uuid,   -- modèle du coach ; pas de clé étrangère (retour arrière des bilans seul possible) : déclencheur
  seeded_template uuid,   -- modèle Accueil créé ici (le retour arrière le retire s'il n'a pas été modifié)
  seeded_at   timestamptz not null default now()
);
revoke all on private.coach_welcome from public, anon, authenticated, service_role;

-- Modèle supprimé : plus rien d'envoyé d'office (comme on delete set null, sans lier les tables des bilans à celle-ci)
create function private.coach_checkin_templates_welcome_gone() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  update private.coach_welcome w set template_id = null where w.coach_id = old.coach_id and w.template_id = old.id;
  return null;
end
$$;
create trigger coach_checkin_templates_welcome_gone after delete on public.coach_checkin_templates
  for each row execute function private.coach_checkin_templates_welcome_gone();

-- ── Forme canonique (mêmes règles que cleanCoachProfile, js/data/coach-profile.js) ──

create function private.profile_gear() returns text[]
  language sql immutable set search_path = '' as
$$ select array['gym', 'home', 'dumbbells', 'barbell', 'machines', 'bands', 'pullup', 'kettlebell'] $$;

-- Texte canonique : chaîne JSON déjà nettoyée par checkinText (max_len), jamais vide
create function private.profile_text_ok(v jsonb, max_len int) returns boolean
  language sql immutable set search_path = '' as
$$
  select jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= max_len
     and (v #>> '{}') <> '' and private.checkin_text(v #>> '{}', max_len) = (v #>> '{}')
$$;

create function private.profile_data_ok(d jsonb) returns boolean
  language plpgsql immutable set search_path = '' as
$$
declare k text;
begin
  if d is null or jsonb_typeof(d) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(d) loop
    if k in ('goals', 'injuries', 'food', 'gearNote') then
      if not private.profile_text_ok(d -> k, 1000) then return false; end if;
    elsif k = 'gear' then
      if jsonb_typeof(d -> k) <> 'array' or jsonb_array_length(d -> k) = 0
         or (d -> k) is distinct from (select jsonb_agg(g order by o) from unnest(private.profile_gear()) with ordinality u(g, o)
                                       where (d -> k) @> to_jsonb(g))
         or exists (select 1 from jsonb_array_elements(d -> k) e where jsonb_typeof(e) <> 'string') then
        return false;
      end if;
    elsif k = 'days' then
      if jsonb_typeof(d -> k) <> 'array' or jsonb_array_length(d -> k) = 0
         or exists (select 1 from jsonb_array_elements(d -> k) e where jsonb_typeof(e) <> 'number')
         or (d -> k)::text is distinct from (select jsonb_agg(n order by n)::text from generate_series(1, 7) n where (d -> k) @> to_jsonb(n)) then
        return false;
      end if;
    elsif k = 'minutes' then
      if jsonb_typeof(d -> k) <> 'number' or (d ->> k)::numeric <> trunc((d ->> k)::numeric)
         or (d ->> k)::numeric not between 15 and 240 or (d ->> k) <> trunc((d ->> k)::numeric)::text then
        return false;
      end if;
    elsif k = 'level' then
      if jsonb_typeof(d -> k) <> 'string' or (d ->> k) not in ('beginner', 'intermediate', 'advanced') then return false; end if;
    else
      return false;
    end if;
  end loop;
  return true;
end
$$;

create function private.profile_notes_ok(n text) returns boolean
  language sql immutable set search_path = '' as
$$ select n is not null and char_length(n) <= 4000 and private.checkin_text(n, 4000) = n $$;

-- Fiche vue par le coach : données, notes, dernier bilan Accueil de cet élève
create function private.profile_json(coach uuid, student uuid) returns jsonb
  language sql stable security definer set search_path = '' as
$$
  select jsonb_build_object(
    'data', coalesce(p.data, '{}'::jsonb),
    'notes', coalesce(p.notes, ''),
    'updated_at', p.updated_at,
    'welcome', (select jsonb_build_object('request_id', r.id, 'sent_at', r.sent_at, 'answered_at', r.answered_at)
                from public.coach_checkin_requests r
                join private.coach_welcome w on w.coach_id = coach and w.template_id = r.template_id
                where r.student_id = student and r.coach_id = coach and r.cancelled_at is null
                order by r.sent_at desc limit 1))
  from (select 1) one
  left join public.coach_student_profiles p on p.student_id = student and p.coach_id = coach
$$;

-- ── RPC ──────────────────────────────────────────────────

create function public.coach_student_profile(student uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := private.checkin_coach();
begin
  if not private.checkin_my_student(me, coach_student_profile.student) then raise exception 'not_found' using errcode = 'P0001'; end if;
  return private.profile_json(me, coach_student_profile.student);
end
$$;

-- Remplace la fiche (data et notes canoniques, sinon invalid_profile). 120 par heure (rate_limited).
create function public.coach_student_profile_save(student uuid, data jsonb, notes text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := private.checkin_coach();
begin
  if not private.checkin_my_student(me, coach_student_profile_save.student) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not private.profile_data_ok(coach_student_profile_save.data) or not private.profile_notes_ok(coach_student_profile_save.notes) then
    raise exception 'invalid_profile' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(me, 'profile_save', 120, interval '1 hour');
  insert into public.coach_student_profiles as p (student_id, coach_id, data, notes, updated_at)
    values (coach_student_profile_save.student, me, coach_student_profile_save.data, coach_student_profile_save.notes, now())
    on conflict (student_id) do update set data = excluded.data, notes = excluded.notes, updated_at = now()
      where p.coach_id = excluded.coach_id;
  return private.profile_json(me, coach_student_profile_save.student);
end
$$;

-- L'élève : sa fiche chez son coach actuel, sans les notes privées
create function public.student_profile() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare
  me uuid := (select auth.uid());
  l public.coach_links%rowtype;
  p public.coach_student_profiles%rowtype;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  select * into l from public.coach_links x where x.student_id = me;
  if l.student_id is null or private.blocked_between(me, l.coach_id) then
    return jsonb_build_object('coach', l.student_id is not null, 'data', null, 'updated_at', null);
  end if;
  select * into p from public.coach_student_profiles x where x.student_id = me and x.coach_id = l.coach_id;
  return jsonb_build_object('coach', true, 'data', case when p.student_id is not null and p.data <> '{}'::jsonb then p.data end,
                            'updated_at', p.updated_at);
end
$$;

-- ── Bilan Accueil ────────────────────────────────────────

-- Suivis du modèle Accueil, sous la forme canonique de checkinItemClean
create function private.welcome_items() returns jsonb
  language sql immutable set search_path = '' as
$$
  select '[
    {"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": false, "unit": "kg"},
    {"key": "qprofgoal", "kind": "custom", "label": "Ton objectif principal ?", "type": "text", "required": true},
    {"key": "qprofhurt", "kind": "custom", "label": "Blessures, douleurs ou gênes à connaître ?", "type": "text", "required": false},
    {"key": "qprofgear", "kind": "custom", "label": "Où t''entraînes-tu, avec quel matériel ?", "type": "text", "required": false},
    {"key": "qprofdays", "kind": "custom", "label": "Quels jours peux-tu t''entraîner ?", "type": "text", "required": false},
    {"key": "qproftime", "kind": "custom", "label": "Combien de minutes par séance ?", "type": "number", "required": false, "unit": "min"},
    {"key": "qproflevl", "kind": "custom", "label": "Ton niveau en musculation ?", "type": "scale", "required": false, "scale": 5, "lo": "Débutant", "hi": "Confirmé"},
    {"key": "qproffood", "kind": "custom", "label": "Allergies ou aliments à éviter ?", "type": "text", "required": false}
  ]'::jsonb
$$;

-- Modèle envoyé d'office par ce coach (créé une seule fois : « Accueil »), null s'il n'y en a plus
create function private.welcome_seed(coach uuid) returns uuid
  language plpgsql security definer set search_path = '' as
$$
declare
  w private.coach_welcome%rowtype;
  tpl uuid;
begin
  select * into w from private.coach_welcome x where x.coach_id = coach;
  if w.coach_id is not null then return w.template_id; end if;
  perform pg_advisory_xact_lock(hashtextextended('checkin_template:' || coach::text, 0));
  select * into w from private.coach_welcome x where x.coach_id = coach;
  if w.coach_id is not null then return w.template_id; end if;
  if (select count(*) from public.coach_checkin_templates x where x.coach_id = coach) < 50 then
    insert into public.coach_checkin_templates (coach_id, name, items) values (coach, 'Accueil', private.welcome_items())
      returning id into tpl;
  end if;
  insert into private.coach_welcome (coach_id, template_id, seeded_template) values (coach, tpl, tpl);
  return tpl;
end
$$;

create function public.coach_welcome() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := private.checkin_coach();
begin
  return jsonb_build_object('template', private.welcome_seed(me));
end
$$;

-- Donne le rôle « envoyé d'office » à un de mes modèles, ou null (plus rien). Pas à moi : not_found.
create function public.coach_welcome_set(template uuid) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := private.checkin_coach();
begin
  perform private.welcome_seed(me);
  if coach_welcome_set.template is not null and not exists (
       select 1 from public.coach_checkin_templates t where t.id = coach_welcome_set.template and t.coach_id = me) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update private.coach_welcome w set template_id = coach_welcome_set.template where w.coach_id = me;
  return jsonb_build_object('template', coach_welcome_set.template);
end
$$;

-- Nouveau lien : le bilan Accueil part (jamais d'échec de l'arrivée de l'élève à cause de lui)
create function private.coach_links_welcome() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare tpl uuid;
begin
  begin
    select w.template_id into tpl from private.coach_welcome w where w.coach_id = new.coach_id;
    if tpl is not null and private.is_coach(new.coach_id) then
      perform private.checkin_open(new.coach_id, new.student_id, tpl, null, now(), 168, 48, (now() at time zone 'Europe/Paris')::date);
    end if;
  exception when others then
    raise warning 'bilan Accueil non envoyé : %', sqlerrm;
  end;
  return null;
end
$$;
create trigger coach_links_welcome after insert on public.coach_links
  for each row execute function private.coach_links_welcome();

-- Coachs déjà là au passage de la migration : leur modèle Accueil, envoyé d'office dès maintenant. Un coach
-- nommé après le reçoit au premier coach_welcome() (l'app et le site l'appellent à l'ouverture de l'espace coach).
do $$ begin perform private.welcome_seed(p.user_id) from public.user_profiles p where p.coach_at is not null; end $$;

-- Réponses d'un bilan → champs de la fiche encore vides
-- Jours cités (« lundi, mercredi », « mar jeu », « du lundi au vendredi », « en semaine », « week-end »,
-- « tous les jours ») → [1..7]. Un intervalle peut passer par le dimanche (« du samedi au lundi »).
create function private.profile_days_from(t text) returns jsonb
  language sql immutable set search_path = '' as
$$
  with s as (select lower(coalesce(t, '')) as v),
  d as (select array['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'] as k),
  r as (select array_position(d.k, m[1]) as a, array_position(d.k, m[2]) as b
        from s, d, regexp_matches(s.v, '\m(lun|mar|mer|jeu|ven|sam|dim)[a-z]*\s*(?:au|à|-|–)\s*(lun|mar|mer|jeu|ven|sam|dim)', 'g') m)
  select jsonb_agg(n order by n) from s, generate_series(1, 7) n
  where s.v ~ '(tous les jours|7 ?j(ours)? ?(/|sur) ?7|chaque jour)'
     or (n in (6, 7) and s.v ~ '(week-?end|\mwe\M)')
     or (n <= 5 and s.v ~ '\men semaine\M')
     or exists (select 1 from r where (r.a <= r.b and n between r.a and r.b) or (r.a > r.b and (n >= r.a or n <= r.b)))
     or s.v ~ (array['\mlun(di)?\M', '\mmar(di)?\M', '\mmer(credi)?\M', '\mjeu(di)?\M', '\mven(dredi)?\M', '\msam(edi)?\M', '\mdim(anche)?\M'])[n]
$$;

-- Matériel cité (« salle », « haltères à la maison ») → liste fermée, ordre fixe
create function private.profile_gear_from(t text) returns jsonb
  language sql immutable set search_path = '' as
$$
  with s as (select lower(coalesce(t, '')) as v)
  select jsonb_agg(g order by o) from s, unnest(private.profile_gear()) with ordinality u(g, o)
  where s.v ~ case g
    when 'gym' then '(salle|club|\mgym|fitness)'
    when 'home' then '(maison|domicile|chez moi|appart|garage)'
    when 'dumbbells' then 'halt[eè]re'
    when 'barbell' then '\mbarres?\M(?! (de|à) traction)'
    when 'machines' then '(machine|poulie)'
    when 'bands' then '([ée]lastique|\mbandes?\M)'
    when 'pullup' then '(traction|pull ?-?up)'
    when 'kettlebell' then 'kettle'
  end
$$;

-- « non », « aucune », « rien » : pas une réponse à garder dans la fiche
create function private.profile_empty_answer(t text) returns boolean
  language sql immutable set search_path = '' as
$$ select lower(coalesce(t, '')) ~ '^\s*(non|nope|aucune?s?|rien|ras|r\.a\.s\.?|néant|neant|pas de [^,.;]*|-|0)\s*[.!]*\s*$' $$;

create function private.profile_fill(rid uuid) returns void
  language plpgsql security definer set search_path = '' as
$$
declare
  rq public.coach_checkin_requests%rowtype;
  cur jsonb;
  extra jsonb := '{}'::jsonb;
  a record;
  t text;
  n numeric;
begin
  select * into rq from public.coach_checkin_requests x where x.id = rid;
  if rq.id is null then return; end if;
  for a in select x.item_key, x.value from public.coach_checkin_answers x where x.request_id = rid and x.item_key like 'qprof%' loop
    t := case when jsonb_typeof(a.value) = 'string' then a.value #>> '{}' end;
    if a.item_key = 'qprofgoal' and t is not null and not private.profile_empty_answer(t) then
      extra := extra || jsonb_build_object('goals', t);
    elsif a.item_key = 'qprofhurt' and t is not null and not private.profile_empty_answer(t) then
      extra := extra || jsonb_build_object('injuries', t);
    elsif a.item_key = 'qproffood' and t is not null and not private.profile_empty_answer(t) then
      extra := extra || jsonb_build_object('food', t);
    elsif a.item_key = 'qprofgear' and t is not null and not private.profile_empty_answer(t) then
      extra := extra || jsonb_build_object('gearNote', t) || jsonb_strip_nulls(jsonb_build_object('gear', private.profile_gear_from(t)));
    elsif a.item_key = 'qprofdays' and t is not null then
      extra := extra || jsonb_strip_nulls(jsonb_build_object('days', private.profile_days_from(t)));
    elsif a.item_key = 'qproftime' and jsonb_typeof(a.value) = 'number' then
      n := round((a.value #>> '{}')::numeric);
      if n >= 1 then extra := extra || jsonb_build_object('minutes', least(240, greatest(15, n))::int); end if;
    elsif a.item_key = 'qproflevl' and jsonb_typeof(a.value) = 'number' then
      n := (a.value #>> '{}')::numeric;
      extra := extra || jsonb_build_object('level', case when n <= 2 then 'beginner' when n = 3 then 'intermediate' else 'advanced' end);
    end if;
  end loop;
  if extra = '{}'::jsonb then return; end if;
  select p.data into cur from public.coach_student_profiles p where p.student_id = rq.student_id and p.coach_id = rq.coach_id for update;
  -- Champs vides seulement : ce que le coach a écrit l'emporte (cur à droite)
  insert into public.coach_student_profiles as p (student_id, coach_id, data)
    values (rq.student_id, rq.coach_id, extra || coalesce(cur, '{}'::jsonb))
    on conflict (student_id) do update set data = extra || p.data, updated_at = now() where p.coach_id = excluded.coach_id;
end
$$;

create function private.coach_checkin_requests_profile() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if exists (select 1 from jsonb_array_elements(new.items) e where e ->> 'key' like 'qprof%') then
    begin
      perform private.profile_fill(new.id);
    exception when others then
      raise warning 'fiche non remplie par le bilan : %', sqlerrm;
    end;
  end if;
  return null;
end
$$;
create trigger coach_checkin_requests_profile after update of answered_at on public.coach_checkin_requests
  for each row when (old.answered_at is null and new.answered_at is not null)
  execute function private.coach_checkin_requests_profile();

-- ── Droits ───────────────────────────────────────────────

revoke all on function private.coach_checkin_templates_welcome_gone() from public, anon, authenticated, service_role;
revoke all on function private.profile_gear() from public, anon, authenticated, service_role;
revoke all on function private.profile_text_ok(jsonb, int) from public, anon, authenticated, service_role;
revoke all on function private.profile_data_ok(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.profile_notes_ok(text) from public, anon, authenticated, service_role;
revoke all on function private.profile_json(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.welcome_items() from public, anon, authenticated, service_role;
revoke all on function private.welcome_seed(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_links_welcome() from public, anon, authenticated, service_role;
revoke all on function private.profile_days_from(text) from public, anon, authenticated, service_role;
revoke all on function private.profile_gear_from(text) from public, anon, authenticated, service_role;
revoke all on function private.profile_empty_answer(text) from public, anon, authenticated, service_role;
revoke all on function private.profile_fill(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_checkin_requests_profile() from public, anon, authenticated, service_role;

revoke all on function public.coach_student_profile(uuid) from public, anon, authenticated, service_role;
revoke all on function public.coach_student_profile_save(uuid, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public.student_profile() from public, anon, authenticated, service_role;
revoke all on function public.coach_welcome() from public, anon, authenticated, service_role;
revoke all on function public.coach_welcome_set(uuid) from public, anon, authenticated, service_role;
grant execute on function public.coach_student_profile(uuid) to authenticated;
grant execute on function public.coach_student_profile_save(uuid, jsonb, text) to authenticated;
grant execute on function public.student_profile() to authenticated;
grant execute on function public.coach_welcome() to authenticated;
grant execute on function public.coach_welcome_set(uuid) to authenticated;
