-- ═══════════════════════════════════════════════════════════
--  Annuaire des coachs et demande pour rejoindre (02/12/2026, demande de Maxence). Contrat : docs/COACHS_V2.md,
--  « 2. Recherche des coachs ». ÉCRITE, PAS APPLIQUÉE EN PRODUCTION (feu vert de Maxence attendu). À appliquer après
--  toutes les migrations précédentes du dépôt. Retour arrière : supabase/rollback/20261204020000_annuaire_coachs_down.sql.
--
--  Avant : un élève ne trouvait un coach que par son code (saisi, ou lu dans le QR de son affiche).
--
--  1. ANNUAIRE FACULTATIF. public.coach_directory, une ligne par coach qui l'a voulu (listed). Le coach y choisit :
--     sa ville (2 à 60 caractères) et/ou « en ligne » (l'un des deux au moins), 0 à 4 spécialités prises dans une
--     liste fermée, et une limite d'élèves facultative (max_students), toujours bornée par son palier
--     (private.coach_student_limit) : places = la plus petite des deux. Pseudo obligatoire pour y figurer.
--  2. CE QUI EST VISIBLE (et rien d'autre) : pseudo, avatar, ville ou « en ligne », spécialités, badge
--     « Carte pro déclarée » (private.coach_card_shown), et s'il reste de la place. Ni le nombre d'élèves, ni la
--     formule, ni le numéro de carte, ni la date du rôle. Un coach sans le rôle, hors de l'annuaire, sans pseudo,
--     bloqué dans un sens ou dans l'autre, ou qui a retiré l'élève (public.coach_removed) n'apparaît pas.
--  3. RECHERCHE (coach_directory_search) par nom (pseudo), spécialité, ville, « en ligne » ; 30 par page, 10 pages
--     au plus ; 300 recherches par heure. RÈGLE DES MINEURS DU SOCIAL : l'appelant déclare avoir 15 ans ou plus
--     (age_ok, comme social_enable), sinon age_required ; l'app cache en plus l'annuaire quand la tranche d'âge
--     d'Apple n'exclut pas moins de 15 ans ou impose les « Limites de communication » (js/data/age-range.js).
--  4. DEMANDE POUR REJOINDRE (public.coach_join_requests) : une demande en attente au plus par élève (en demander
--     une autre remplace la précédente), 10 demandes par 24 h. Le coach accepte (le lien coach_links est créé sous le
--     verrou de l'équipe, palier et limite relus : tier_full sinon ; le déclencheur du parrainage attribue l'élève
--     comme pour un code) ou refuse (l'élève le voit, ne peut pas redemander à ce coach pendant 30 jours : declined).
--     Aucun texte libre dans la demande : pas de message entre inconnus.
--  5. NETTOYAGE : un lien créé (code, QR ou demande acceptée) efface les demandes en attente de l'élève ; un blocage
--     efface les demandes en attente entre les deux comptes (un refus garde ses 30 jours : bloquer puis débloquer ne le
--     contourne pas) ; demandes refusées effacées au bout de 30 jours (au passage).
--  6. SIGNALER ET BLOQUER (règle 1.2 d'Apple) : depuis la fiche d'un coach de l'annuaire et depuis une demande reçue,
--     par la file commune (fonction Edge report, kind 'profile', target_ref 'coach_directory') et block_user. Rien à
--     ajouter ici : la recherche et les demandes respectent déjà le blocage.
--  RLS activée sur les deux tables, aucun GRANT client : tout passe par les RPC ci-dessous (security definer).
-- ═══════════════════════════════════════════════════════════

-- ── Tables ──────────────────────────────────────────────────

create function private.coach_specialties() returns text[]
  language sql immutable set search_path = '' as
$$ select array['muscu', 'force', 'masse', 'perte', 'forme', 'prepa', 'debutant', 'feminin', 'senior', 'nutrition']::text[] $$;

-- Texte de recherche : espaces resserrées, accents retirés (translate : unaccent n'est pas forcément installée),
-- minuscules
create function private.dir_norm(t text) returns text
  language sql immutable set search_path = '' as
$$
  select lower(translate(btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')),
    'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝŸýÿ',
    'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOOooooooUUUUuuuuYYyy'))
$$;

create table public.coach_directory (
  coach_id     uuid primary key references auth.users(id) on delete cascade,
  listed       boolean not null default true,
  city         text check (city is null or (char_length(city) between 2 and 60 and city = btrim(city)
                                            and city !~ '[[:cntrl:]]' and city !~ '[​-‏‪-‮⁦-⁩﻿]')),
  online       boolean not null default false,
  specialties  text[] not null default '{}' check (cardinality(specialties) <= 4),
  max_students int check (max_students between 1 and 1000),
  updated_at   timestamptz not null default now(),
  constraint coach_directory_place check (not listed or city is not null or online)
);
create index coach_directory_listed on public.coach_directory (coach_id) where listed;
alter table public.coach_directory enable row level security;
revoke all on public.coach_directory from public, anon, authenticated, service_role;

create table public.coach_join_requests (
  student_id uuid not null references auth.users(id) on delete cascade,
  coach_id   uuid not null references auth.users(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (student_id, coach_id),
  constraint coach_join_requests_not_self check (student_id <> coach_id),
  constraint coach_join_requests_decided check ((status = 'pending') = (decided_at is null))
);
create unique index coach_join_requests_one_pending on public.coach_join_requests (student_id) where status = 'pending';
create index coach_join_requests_coach on public.coach_join_requests (coach_id, created_at) where status = 'pending';
alter table public.coach_join_requests enable row level security;
revoke all on public.coach_join_requests from public, anon, authenticated, service_role;

-- ── Règles ──────────────────────────────────────────────────

-- Places d'un coach : la plus petite de son palier et de sa limite choisie
create function private.coach_dir_limit(coach uuid) returns int
  language sql stable security definer set search_path = '' as
$$
  select least(private.coach_student_limit(coach),
               coalesce((select d.max_students from public.coach_directory d where d.coach_id = coach), 2147483647))
$$;

create function private.coach_dir_open(coach uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$ select (select count(*) from public.coach_links l where l.coach_id = coach) < private.coach_dir_limit(coach) $$;

-- Badge « Carte pro déclarée » vu par viewer (20261117090000_badge_carte_pro.sql) ; sans lui (son retour arrière, lancé
-- seul), aucun badge, et l'annuaire marche quand même
create function private.coach_dir_badge(viewer uuid, coach uuid) returns boolean
  language plpgsql stable security definer set search_path = '' as
$$
declare ok boolean;
begin
  if to_regprocedure('private.coach_card_shown(uuid,uuid)') is null then return false; end if;
  execute 'select private.coach_card_shown($1, $2)' into ok using viewer, coach;
  return coalesce(ok, false);
end
$$;

-- Coach visible de viewer dans l'annuaire (règle 2)
create function private.coach_dir_visible(viewer uuid, coach uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select viewer is not null and coach is not null and viewer <> coach
     and exists (select 1 from public.coach_directory d join public.user_profiles p on p.user_id = d.coach_id
                  where d.coach_id = coach and d.listed and p.username is not null and p.coach_at is not null)
     and not private.blocked_between(viewer, coach)
     and not exists (select 1 from public.coach_removed r where r.coach_id = coach and r.student_id = viewer)
$$;

-- Fiche publique d'un coach de l'annuaire
create function private.coach_dir_card(viewer uuid, coach uuid) returns jsonb
  language sql stable security definer set search_path = '' as
$$
  select jsonb_build_object('user_id', d.coach_id, 'username', p.username, 'avatar', p.avatar_emoji,
    'city', d.city, 'online', d.online, 'specialties', to_jsonb(d.specialties),
    'badge', private.coach_dir_badge(viewer, d.coach_id), 'open', private.coach_dir_open(d.coach_id),
    'asked', exists (select 1 from public.coach_join_requests q where q.student_id = viewer and q.coach_id = d.coach_id and q.status = 'pending'))
  from public.coach_directory d join public.user_profiles p on p.user_id = d.coach_id
  where d.coach_id = coach
$$;

-- Le coach : sa fiche, telle qu'il l'a réglée, ses places et ses demandes en attente
create function private.coach_dir_me_json(me uuid) returns jsonb
  language sql stable security definer set search_path = '' as
$$
  select jsonb_build_object(
    'listed', coalesce(d.listed, false), 'city', d.city, 'online', coalesce(d.online, false),
    'specialties', coalesce(to_jsonb(d.specialties), '[]'::jsonb), 'max_students', d.max_students,
    'tier_limit', case when private.coach_student_limit(me) >= 2147483647 then null else private.coach_student_limit(me) end,
    'students', (select count(*)::int from public.coach_links l where l.coach_id = me),
    'open', private.coach_dir_open(me),
    'pending', (select count(*)::int from public.coach_join_requests q where q.coach_id = me and q.status = 'pending'
                  and not private.blocked_between(me, q.student_id)))
  from (select 1) one left join public.coach_directory d on d.coach_id = me
$$;

-- ── Coach : figurer dans l'annuaire ─────────────────────────

create function public.coach_directory_me() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null or not private.is_coach(me) then raise exception 'not_coach' using errcode = 'P0001'; end if;
  return private.coach_dir_me_json(me);
end
$$;

create function public.coach_directory_set(listed boolean, city text default null, online boolean default false,
                                           specialties text[] default '{}', max_students int default null) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me  uuid := (select auth.uid());
  -- Mise en forme invisible retirée, contrôles en espace, espaces resserrées (comme le nom de l'affiche)
  c   text := nullif(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(coach_directory_set.city, ''),
               '[​-‏‪-‮⁦-⁩﻿]', '', 'g'), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')), '');
  sp  text[] := coalesce((select array_agg(distinct s order by s) from unnest(coalesce(coach_directory_set.specialties, '{}')) s), '{}');
  on_ boolean := coalesce(coach_directory_set.online, false);
  li  boolean := coalesce(coach_directory_set.listed, false);
begin
  if me is null or not private.is_coach(me) then raise exception 'not_coach' using errcode = 'P0001'; end if;
  if li then perform private.coach_require_username(me); end if;
  if c is not null and char_length(c) not between 2 and 60 then raise exception 'invalid_city' using errcode = 'P0001'; end if;
  if cardinality(sp) > 4 or not sp <@ private.coach_specialties() then raise exception 'invalid_specialty' using errcode = 'P0001'; end if;
  if coach_directory_set.max_students is not null and coach_directory_set.max_students not between 1 and 1000 then
    raise exception 'invalid_limit' using errcode = 'P0001';
  end if;
  if li and c is null and not on_ then raise exception 'place_required' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'coach_directory', 60, interval '24 hours');
  insert into public.coach_directory as d (coach_id, listed, city, online, specialties, max_students, updated_at)
    values (me, li, c, on_, sp, coach_directory_set.max_students, now())
  on conflict (coach_id) do update set listed = excluded.listed, city = excluded.city, online = excluded.online,
    specialties = excluded.specialties, max_students = excluded.max_students, updated_at = now();
  return private.coach_dir_me_json(me);
end
$$;

-- ── Élève : chercher, demander ──────────────────────────────

create function public.coach_directory_search(q text default null, specialty text default null, city text default null,
                                              online_only boolean default false, age_ok boolean default false, page int default 0)
  returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me  uuid := (select auth.uid());
  qn  text := left(private.dir_norm(replace(coalesce(coach_directory_search.q, ''), '@', '')), 40);
  cn  text := left(private.dir_norm(coach_directory_search.city), 60);
  pg  int  := greatest(0, least(coalesce(coach_directory_search.page, 0), 9));
  res jsonb;
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if age_ok is not true then raise exception 'age_required' using errcode = 'P0001'; end if;
  if specialty is not null and specialty <> '' and not specialty = any (private.coach_specialties()) then
    raise exception 'invalid_specialty' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(me, 'coach_dir_search', 300, interval '1 hour');
  with hits as (
    select d.coach_id, p.username, private.coach_dir_badge(me, d.coach_id) as badge, private.coach_dir_open(d.coach_id) as open_
      from public.coach_directory d join public.user_profiles p on p.user_id = d.coach_id
     where d.listed and private.is_coach(d.coach_id) and p.username is not null and d.coach_id <> me
       and (qn = '' or position(qn in p.username) > 0)
       and (cn = '' or position(cn in private.dir_norm(d.city)) > 0)
       and (specialty is null or specialty = '' or specialty = any (d.specialties))
       and (online_only is not true or d.online)
       and not private.blocked_between(me, d.coach_id)
       and not exists (select 1 from public.coach_removed r where r.coach_id = d.coach_id and r.student_id = me)
     order by badge desc, open_ desc, p.username
     limit 31 offset pg * 30
  )
  select jsonb_build_object(
      'coaches', coalesce((select jsonb_agg(private.coach_dir_card(me, h.coach_id) order by h.badge desc, h.open_ desc, h.username)
                             from (select * from hits order by badge desc, open_ desc, username limit 30) h), '[]'::jsonb),
      'more', (select count(*) from hits) > 30 and pg < 9)
    into res;
  return res;
end
$$;

-- Fiche d'un coach de l'annuaire (lien direct, retour sur la fiche) : not_found s'il n'est pas visible
create function public.coach_directory_card(coach uuid, age_ok boolean default false) returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if age_ok is not true then raise exception 'age_required' using errcode = 'P0001'; end if;
  if not private.coach_dir_visible(me, coach) then raise exception 'not_found' using errcode = 'P0001'; end if;
  return private.coach_dir_card(me, coach);
end
$$;

-- Ma demande en attente et les refus des 30 derniers jours
create function private.student_ask_json(me uuid) returns jsonb
  language sql stable security definer set search_path = '' as
$$
  select jsonb_build_object(
    'pending', (select private.person(q.coach_id, q.created_at) from public.coach_join_requests q
                 where q.student_id = me and q.status = 'pending' and not private.blocked_between(me, q.coach_id)
                   and private.is_coach(q.coach_id)),
    'declined', coalesce((select jsonb_agg(private.person(q.coach_id, q.decided_at) order by q.decided_at desc)
                 from public.coach_join_requests q
                 where q.student_id = me and q.status = 'declined' and q.decided_at > now() - interval '30 days'
                   and not private.blocked_between(me, q.coach_id)), '[]'::jsonb))
$$;

create function public.student_join_state() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  return private.student_ask_json(me);
end
$$;

create function public.coach_join_ask(coach uuid, age_ok boolean default false) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me  uuid := (select auth.uid());
  cur uuid;
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.coach_require_username(me);
  if age_ok is not true then raise exception 'age_required' using errcode = 'P0001'; end if;
  if not private.coach_dir_visible(me, coach) then raise exception 'not_found' using errcode = 'P0001'; end if;
  select l.coach_id into cur from public.coach_links l where l.student_id = me;
  if cur = coach then return private.student_ask_json(me); end if;
  if cur is not null then raise exception 'already_coached' using errcode = 'P0001'; end if;
  delete from public.coach_join_requests q where q.student_id = me and q.status = 'declined' and q.decided_at <= now() - interval '30 days';
  if exists (select 1 from public.coach_join_requests q where q.student_id = me and q.coach_id = coach and q.status = 'declined') then
    raise exception 'declined' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.coach_join_requests q where q.student_id = me and q.coach_id = coach and q.status = 'pending') then
    return private.student_ask_json(me);
  end if;
  if not private.coach_dir_open(coach) then raise exception 'coach_full' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'coach_join_ask', 10, interval '24 hours');
  -- Une seule demande en attente : celle d'avant (à un autre coach) est remplacée
  delete from public.coach_join_requests q where q.student_id = me and q.status = 'pending';
  insert into public.coach_join_requests (student_id, coach_id) values (me, coach);
  return private.student_ask_json(me);
end
$$;

create function public.coach_join_cancel() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  delete from public.coach_join_requests q where q.student_id = me and q.status = 'pending';
  return private.student_ask_json(me);
end
$$;

-- ── Coach : demandes reçues ─────────────────────────────────

create function public.coach_join_inbox() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null or not private.is_coach(me) then raise exception 'not_coach' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'requests', coalesce((select jsonb_agg(private.person(q.student_id, q.created_at) order by q.created_at)
                  from (select * from public.coach_join_requests x
                         where x.coach_id = me and x.status = 'pending' and not private.blocked_between(me, x.student_id)
                           and not exists (select 1 from public.coach_links l where l.student_id = x.student_id)
                         order by x.created_at limit 100) q), '[]'::jsonb),
    'open', private.coach_dir_open(me));
end
$$;

create function public.coach_join_answer(student uuid, accept boolean) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me  uuid := (select auth.uid());
  cur uuid;
begin
  if me is null or not private.is_coach(me) then raise exception 'not_coach' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coach_team:' || me::text, 0));
  perform 1 from public.coach_join_requests q
    where q.student_id = coach_join_answer.student and q.coach_id = me and q.status = 'pending' for update;
  if not found or private.blocked_between(me, coach_join_answer.student) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if accept is not true then
    update public.coach_join_requests q set status = 'declined', decided_at = now()
     where q.student_id = coach_join_answer.student and q.coach_id = me;
    return jsonb_build_object('accepted', false, 'student', private.person(coach_join_answer.student, null));
  end if;
  select l.coach_id into cur from public.coach_links l where l.student_id = coach_join_answer.student;
  if cur is not null and cur <> me then raise exception 'already_coached' using errcode = 'P0001'; end if;
  if cur is null then
    if (select count(*) from public.coach_links l where l.coach_id = me) >= private.coach_dir_limit(me) then
      raise exception 'tier_full' using errcode = 'P0001';
    end if;
    -- Le coach accepte de lui-même : un ancien retrait ne tient plus
    delete from public.coach_removed r where r.coach_id = me and r.student_id = coach_join_answer.student;
    -- L'élève peut rejoindre un autre coach par code au même instant (autre verrou) : pas d'erreur brute, on relit
    insert into public.coach_links (student_id, coach_id) values (coach_join_answer.student, me) on conflict do nothing;
    if not exists (select 1 from public.coach_links l where l.student_id = coach_join_answer.student and l.coach_id = me) then
      raise exception 'already_coached' using errcode = 'P0001';
    end if;
  end if;
  -- Ses demandes en attente partent ; ses refus chez d'autres coachs restent (30 jours)
  delete from public.coach_join_requests q where q.student_id = coach_join_answer.student and q.status = 'pending';
  return jsonb_build_object('accepted', true,
    'student', private.person(coach_join_answer.student, (select l.created_at from public.coach_links l where l.student_id = coach_join_answer.student)));
end
$$;

-- ── Nettoyage ───────────────────────────────────────────────

-- Lien créé (code, QR, demande acceptée) : plus de demande en attente pour cet élève
create function private.coach_link_drop_asks() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  delete from public.coach_join_requests q where q.student_id = new.student_id and q.status = 'pending';
  return null;
end
$$;
create trigger coach_links_drop_asks after insert on public.coach_links
  for each row execute function private.coach_link_drop_asks();

-- Blocage : les demandes entre les deux comptes disparaissent (dans les deux sens)
create function private.block_drop_asks() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  -- Les demandes EN ATTENTE seulement : un refus garde ses 30 jours (bloquer puis débloquer ne le contourne pas)
  delete from public.coach_join_requests q
   where q.status = 'pending'
     and ((q.student_id = new.blocker_id and q.coach_id = new.blocked_id)
       or (q.student_id = new.blocked_id and q.coach_id = new.blocker_id));
  return null;
end
$$;
create trigger blocks_drop_coach_asks after insert on public.blocks
  for each row execute function private.block_drop_asks();

-- ── Droits ──────────────────────────────────────────────────

revoke all on function private.coach_specialties() from public, anon, authenticated, service_role;
revoke all on function private.dir_norm(text) from public, anon, authenticated, service_role;
revoke all on function private.coach_dir_badge(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_dir_limit(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_dir_open(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_dir_visible(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_dir_card(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_dir_me_json(uuid) from public, anon, authenticated, service_role;
revoke all on function private.student_ask_json(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_link_drop_asks() from public, anon, authenticated, service_role;
revoke all on function private.block_drop_asks() from public, anon, authenticated, service_role;

revoke all on function public.coach_directory_me() from public, anon, authenticated, service_role;
revoke all on function public.coach_directory_set(boolean, text, boolean, text[], int) from public, anon, authenticated, service_role;
revoke all on function public.coach_directory_search(text, text, text, boolean, boolean, int) from public, anon, authenticated, service_role;
revoke all on function public.coach_directory_card(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.student_join_state() from public, anon, authenticated, service_role;
revoke all on function public.coach_join_ask(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.coach_join_cancel() from public, anon, authenticated, service_role;
revoke all on function public.coach_join_inbox() from public, anon, authenticated, service_role;
revoke all on function public.coach_join_answer(uuid, boolean) from public, anon, authenticated, service_role;

grant execute on function public.coach_directory_me() to authenticated;
grant execute on function public.coach_directory_set(boolean, text, boolean, text[], int) to authenticated;
grant execute on function public.coach_directory_search(text, text, text, boolean, boolean, int) to authenticated;
grant execute on function public.coach_directory_card(uuid, boolean) to authenticated;
grant execute on function public.student_join_state() to authenticated;
grant execute on function public.coach_join_ask(uuid, boolean) to authenticated;
grant execute on function public.coach_join_cancel() to authenticated;
grant execute on function public.coach_join_inbox() to authenticated;
grant execute on function public.coach_join_answer(uuid, boolean) to authenticated;

-- Administration (éditeur SQL, lecture seule) :
--   select d.*, p.username from public.coach_directory d join public.user_profiles p on p.user_id = d.coach_id order by d.updated_at desc;
--   select * from public.reports where target_ref = 'coach_directory' order by created_at desc;   -- fiches signalées
--   update public.coach_directory set listed = false where coach_id = '<uuid>';                  -- retirer une fiche de l'annuaire
