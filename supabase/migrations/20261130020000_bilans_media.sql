-- ═══════════════════════════════════════════════════════════
--  Vidéo et message vocal joints à un bilan (30/11/2026, demande validée par Maxence). Contrat, choix et coût :
--  docs/BILANS_MEDIA.md. Même protection que les photos de bilan (20261107000000_photos_bilan.sql) :
--
--  - Chiffrement de bout en bout avec LA clé des photos de bilan du coach (public.coach_photo_keys) : chaque fichier
--    est chiffré sur l'iPhone de l'élève (ECDH éphémère + HKDF + AES-GCM, info mdlf-checkin-media-v1) ; le serveur
--    ne garde que du chiffré (Storage, compartiment privé checkin-media) et la clé publique éphémère (epk) et l'IV.
--    Identifiant, élève, coach, clé, bilan, sorte et durée sont liés en données authentifiées : une ligne modifiée ne
--    se déchiffre plus.
--  - Un fichier n'existe que sous un lien élève-coach (coach_links, on delete cascade), sous un bilan de l'élève
--    (bilan effacé, par exemple purgé à 24 mois : déclencheur sur coach_checkin_requests) et sous la clé du coach (clé
--    changée ou effacée : déclencheur sur coach_photo_keys). Déclencheurs plutôt que clés étrangères, comme
--    20261127040000 : les retours arrière des bilans et des photos de bilan restent lançables seuls. Toute ligne effacée met son fichier en file
--    (private.checkin_media_trash, déclencheur), vidée par la fonction coach-photos-purge (API Storage).
--  - L'élève joint un fichier à un bilan encore ouvert (ni envoyé, ni fermé : closed) ; le coach ne voit que ceux des
--    bilans envoyés (answered_at). Un bilan fermé sans avoir été envoyé (cancelled_at) : ses fichiers partent à la purge.
--  - Accord : une ligne = l'accord de l'élève pour CE fichier et CE coach (created_at), donné à l'instant dans l'app.
--    Retrait toujours possible (student_media_remove, jamais limité, même éteint). « 18 ans ou plus » exigé
--    (public.coach_photo_adults, la déclaration des photos de bilan) : contenu chiffré que personne ne peut modérer.
--  - Lecture du fichier : politique SELECT de storage.objects, le coach destinataire, encore coach, d'un fichier prêt
--    d'un bilan envoyé ; l'élève lit son dossier (le retrait par l'API demande SELECT et DELETE). Écriture : INSERT
--    seulement sur le chemin d'un envoi préparé par l'élève lui-même il y a moins d'une heure ; aucune UPDATE.
--  - Tables : RLS activée sans politique, aucun GRANT ; RPC security definer, search_path vide, utilisateur pris dans
--    auth.uid() ; anon n'exécute rien. Fonctions des politiques dans le schéma checkin_media_rls, non exposé.
--
--  Bornes (client et serveur) : vidéo 1 à 60 s, 20 000 000 octets en clair (+16 chiffré), 2 par bilan ; vocal 1 à
--  120 s, 2 000 000 octets (+16), 1 par bilan ; 24 de chaque sorte par élève chez son coach ; 20 envois préparés par
--  24 h (private.social_rate « checkin_media ») ; compartiment à 20 Mio par fichier, du chiffré seulement.
--
--  Interrupteur : public.app_config « checkin_media_on », ÉTEINT à l'installation (false) : la production est sur le
--  plan gratuit de Supabase (1 Go), qu'une poignée d'élèves remplirait ; Maxence l'allume après le passage au plan Pro
--  (docs/BILANS_MEDIA.md, « Allumer la fonction »). Faux : plus d'envoi ni de lecture par
--  le coach (disabled) ; l'élève voit et retire ce qui est parti, la purge continue.
--
--  Réversible : supabase/rollback/20261130020000_bilans_media_down.sql (compartiment vidé d'abord par l'API). À
--  défaire avant les retours arrière des bilans (20261125010000) et des photos de bilan (20261107000000).
-- ═══════════════════════════════════════════════════════════

-- ── Données ──────────────────────────────────────────────

-- Fichier joint à un bilan. Fichier à checkin-media/<student_id>/<id>. state : 'pending' (préparé, fichier pas encore
-- vérifié), 'ready' (envoyé). bytes : taille du chiffré.
create table public.checkin_media (
  id          uuid primary key,
  student_id  uuid not null,
  coach_id    uuid not null,
  request_id  uuid not null,   -- coach_checkin_requests (déclencheur checkin_media_request_gone)
  key_id      text not null,
  kind        text not null check (kind in ('video', 'voice')),
  duration_ms int not null check (duration_ms between 1000 and 120000 and (kind = 'voice' or duration_ms <= 60000)),
  epk         text not null check (epk ~ '^B[A-P][A-Za-z0-9+/]{84}[AEIMQUYcgkosw048]=$'),
  iv          text not null check (iv ~ '^[A-Za-z0-9+/]{16}$'),
  state       text not null default 'pending' check (state in ('pending', 'ready')),
  bytes       int check (bytes between 32 and 20000016),
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  foreign key (student_id, coach_id) references public.coach_links (student_id, coach_id) on delete cascade
);
create index checkin_media_request on public.checkin_media (request_id);
create index checkin_media_student on public.checkin_media (student_id, coach_id, kind);
create index checkin_media_key on public.checkin_media (coach_id, key_id);

-- Fichiers à effacer par l'API Storage (le SQL n'efface pas le fichier lui-même : docs/PHOTOS_BILAN.md)
create table private.checkin_media_trash (
  path text primary key check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  at   timestamptz not null default now()
);

-- Fichier supprimé par le coach (coach_media_hide) : l'élève en est prévenu dans son bilan (« alex a supprimé ta
-- vidéo »). Rien du fichier : sa sorte, sa durée, le bilan et la date. Effacé avec le bilan et avec le lien.
create table public.checkin_media_removed (
  id          uuid primary key,   -- identifiant du fichier supprimé
  student_id  uuid not null,
  coach_id    uuid not null,
  request_id  uuid not null,
  kind        text not null check (kind in ('video', 'voice')),
  duration_ms int not null check (duration_ms between 1000 and 120000),
  removed_at  timestamptz not null default now(),
  foreign key (student_id, coach_id) references public.coach_links (student_id, coach_id) on delete cascade
);
create index checkin_media_removed_request on public.checkin_media_removed (request_id);

alter table public.checkin_media enable row level security;
alter table public.checkin_media_removed enable row level security;
alter table private.checkin_media_trash enable row level security;
revoke all on public.checkin_media, public.checkin_media_removed, private.checkin_media_trash from public, anon, authenticated, service_role;

-- Compartiment privé : jamais public, 20 Mio par fichier, du chiffré seulement
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('checkin-media', 'checkin-media', false, 20971520, array['application/octet-stream']);

-- Éteint à l'installation : allumé à la main après le passage au plan Pro (docs/BILANS_MEDIA.md)
insert into public.app_config (key, value) values ('checkin_media_on', 'false'::jsonb) on conflict (key) do nothing;

-- ── Briques privées ──────────────────────────────────────

create function private.checkin_media_on() returns boolean
  language sql stable set search_path = '' as
$$ select coalesce((select c.value = 'true'::jsonb from public.app_config c where c.key = 'checkin_media_on'), false) $$;

-- Bornes d'une sorte : par bilan, durée maximale (ms), taille maximale du clair (octets)
create function private.checkin_media_limits() returns jsonb
  language sql immutable set search_path = '' as
$$ select '{"video": {"per_request": 2, "max_ms": 60000, "max_bytes": 20000000},
            "voice": {"per_request": 1, "max_ms": 120000, "max_bytes": 2000000}, "total": 24}'::jsonb $$;

create function private.checkin_media_path(student uuid, media uuid) returns text
  language sql immutable set search_path = '' as
$$ select student::text || '/' || media::text $$;

create function private.checkin_media_trashed() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  insert into private.checkin_media_trash (path) values (private.checkin_media_path(old.student_id, old.id))
    on conflict (path) do nothing;
  return null;
end
$$;
create trigger checkin_media_trashed after delete on public.checkin_media
  for each row execute function private.checkin_media_trashed();

-- Bilan effacé (purge à 24 mois, lien rompu, compte supprimé) : ses fichiers aussi
create function private.checkin_media_request_gone() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  delete from public.checkin_media m where m.request_id = old.id;
  delete from public.checkin_media_removed x where x.request_id = old.id;
  return null;
end
$$;
create trigger checkin_media_request_gone after delete on public.coach_checkin_requests
  for each row execute function private.checkin_media_request_gone();

-- Clé du coach effacée (remplacée, republiée, compte supprimé) ou changée sur place (key_id modifié) : ce qui était
-- chiffré pour l'ancienne part
create function private.checkin_media_key_gone() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if tg_op = 'UPDATE' and new.key_id = old.key_id and new.coach_id = old.coach_id then return null; end if;
  delete from public.checkin_media m where m.coach_id = old.coach_id and m.key_id = old.key_id;
  return null;
end
$$;
create trigger checkin_media_key_gone after delete or update of key_id, coach_id on public.coach_photo_keys
  for each row execute function private.checkin_media_key_gone();

-- ── Politiques du compartiment (schéma checkin_media_rls, non exposé) ──

create schema checkin_media_rls;
revoke all on schema checkin_media_rls from public, anon, authenticated, service_role;

-- Envoi : un fichier que J'AI préparé il y a moins d'une heure, pas encore envoyé, interrupteur allumé
create function checkin_media_rls.can_upload(object_name text) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from public.checkin_media m
                 where m.student_id = (select auth.uid()) and m.state = 'pending'
                   and m.created_at > now() - interval '1 hour' and private.checkin_media_on()
                   and private.checkin_media_path(m.student_id, m.id) = object_name)
$$;

-- Lecture : mon propre dossier (élève, même éteint : retirer demande SELECT), ou un fichier prêt d'un bilan envoyé
-- qui m'est destiné, encore coach, interrupteur allumé
create function checkin_media_rls.can_read(object_name text) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select (select auth.uid()) is not null and (
    split_part(object_name, '/', 1) = (select auth.uid())::text
    or exists (select 1 from public.checkin_media m
               join public.coach_checkin_requests r on r.id = m.request_id
               where m.coach_id = (select auth.uid()) and m.state = 'ready' and r.answered_at is not null
                 and private.checkin_media_path(m.student_id, m.id) = object_name
                 and private.is_coach(m.coach_id) and private.checkin_media_on()))
$$;

revoke all on function checkin_media_rls.can_upload(text), checkin_media_rls.can_read(text) from public, anon, authenticated, service_role;
grant usage on schema checkin_media_rls to authenticated;
grant execute on function checkin_media_rls.can_upload(text), checkin_media_rls.can_read(text) to authenticated;

create policy checkin_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'checkin-media' and checkin_media_rls.can_upload(name));
create policy checkin_media_select on storage.objects for select to authenticated
  using (bucket_id = 'checkin-media' and checkin_media_rls.can_read(name));
create policy checkin_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'checkin-media' and split_part(name, '/', 1) = (select auth.uid())::text);

-- ── Fonctions RPC (authenticated seulement) ──────────────

-- Élève : { coach, enabled, ready, adult, key: { key_id, public_key } | null, limits, media: [{ id, request_id, kind,
-- duration_ms, bytes, sent_at }] } (prêts, fichier encore là, chez mon coach actuel, du plus récent), removed: [{ id, request_id, kind,
-- duration_ms, removed_at }] (supprimés par le coach). Jamais la clé enveloppée.
create function public.student_media_state() returns jsonb
  language sql stable security definer set search_path = '' as
$$
  with me as (select (select auth.uid()) as id),
  l as (select cl.student_id, cl.coach_id from me join public.coach_links cl on cl.student_id = me.id),
  k as (select k.key_id, k.public_key from l join public.coach_photo_keys k on k.coach_id = l.coach_id
        where private.is_coach(l.coach_id))
  select jsonb_build_object(
    'coach', exists (select 1 from l),
    'enabled', private.checkin_media_on(),
    'ready', exists (select 1 from k),
    'adult', exists (select 1 from me join public.coach_photo_adults a on a.user_id = me.id),
    'key', (select jsonb_build_object('key_id', k.key_id, 'public_key', k.public_key) from k),
    'limits', private.checkin_media_limits(),
    'media', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'request_id', m.request_id, 'kind', m.kind,
                                                           'duration_ms', m.duration_ms, 'bytes', m.bytes, 'sent_at', m.sent_at)
                                        order by m.sent_at desc, m.id)
                       from l join public.checkin_media m on m.student_id = l.student_id and m.coach_id = l.coach_id
                       where m.state = 'ready'
                         and exists (select 1 from storage.objects o where o.bucket_id = 'checkin-media'
                                     and o.name = private.checkin_media_path(m.student_id, m.id))), '[]'::jsonb),
    'removed', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'request_id', x.request_id, 'kind', x.kind,
                                                             'duration_ms', x.duration_ms, 'removed_at', x.removed_at)
                                          order by x.removed_at desc, x.id)
                         from l join public.checkin_media_removed x on x.student_id = l.student_id and x.coach_id = l.coach_id), '[]'::jsonb))
$$;

-- Élève : préparer l'envoi d'un fichier joint à un bilan ouvert. → { id, path } ; le chiffré va ensuite à
-- checkin-media/<path>, puis student_media_commit.
create function public.student_media_prepare(media uuid, request uuid, kind text, key_id text, duration_ms int, epk text, iv text)
  returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := (select auth.uid());
  coach uuid;
  current_key text;
  rq public.coach_checkin_requests%rowtype;
  lim jsonb := private.checkin_media_limits();
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not private.checkin_media_on() then raise exception 'disabled' using errcode = 'P0001'; end if;
  select l.coach_id into coach from public.coach_links l where l.student_id = me;
  if coach is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  select * into rq from public.coach_checkin_requests r where r.id = student_media_prepare.request and r.student_id = me;
  if rq.id is null or rq.coach_id <> coach or private.blocked_between(me, coach) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select k.key_id into current_key from public.coach_photo_keys k where k.coach_id = coach;
  if current_key is null or not private.is_coach(coach) then raise exception 'not_ready' using errcode = 'P0001'; end if;
  if student_media_prepare.key_id is distinct from current_key then raise exception 'key_changed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.coach_photo_adults a where a.user_id = me) then raise exception 'not_adult' using errcode = 'P0001'; end if;
  if rq.answered_at is not null or rq.cancelled_at is not null then raise exception 'closed' using errcode = 'P0001'; end if;
  if media is null or kind is null or kind not in ('video', 'voice')
     or duration_ms is null or duration_ms < 1000 or duration_ms > (lim -> kind ->> 'max_ms')::int
     or epk is null or epk !~ '^B[A-P][A-Za-z0-9+/]{84}[AEIMQUYcgkosw048]=$'
     or iv is null or iv !~ '^[A-Za-z0-9+/]{16}$' then
    raise exception 'invalid_media' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('checkin_media:' || me::text, 0));
  if (select count(*) from public.checkin_media m where m.request_id = rq.id and m.kind = student_media_prepare.kind)
       >= (lim -> kind ->> 'per_request')::int
     or (select count(*) from public.checkin_media m where m.student_id = me and m.coach_id = coach and m.kind = student_media_prepare.kind)
       >= (lim ->> 'total')::int then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(me, 'checkin_media', 20, interval '24 hours');
  begin
    insert into public.checkin_media (id, student_id, coach_id, request_id, key_id, kind, duration_ms, epk, iv)
      values (media, me, coach, rq.id, current_key, student_media_prepare.kind, student_media_prepare.duration_ms,
              student_media_prepare.epk, student_media_prepare.iv);
  exception when unique_violation then
    raise exception 'invalid_media' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', media, 'path', private.checkin_media_path(me, media));
end
$$;

-- Élève : fichier envoyé, il devient visible du coach (une fois le bilan envoyé). Le fichier doit être là, au bon
-- chemin, de 32 octets au maximum de sa sorte (+16). Inconnu, d'un autre ou préparé il y a plus d'une heure :
-- not_found ; fichier absent ou hors bornes : not_uploaded ; déjà prêt : même réponse ; éteint : disabled.
create function public.student_media_commit(media uuid) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := (select auth.uid());
  m public.checkin_media%rowtype;
  size bigint;
begin
  select * into m from public.checkin_media x where x.id = media and x.student_id = me;
  if m.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if m.state = 'pending' then
    if m.created_at <= now() - interval '1 hour' then raise exception 'not_found' using errcode = 'P0001'; end if;
    if not private.checkin_media_on() then raise exception 'disabled' using errcode = 'P0001'; end if;
    -- Bilan envoyé ou fermé entre la préparation et la validation : plus rien ne s'y joint
    if exists (select 1 from public.coach_checkin_requests r
               where r.id = m.request_id and (r.answered_at is not null or r.cancelled_at is not null)) then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    select (o.metadata ->> 'size')::bigint into size from storage.objects o
      where o.bucket_id = 'checkin-media' and o.name = private.checkin_media_path(me, media);
    if size is null or size < 32 or size > (private.checkin_media_limits() -> m.kind ->> 'max_bytes')::bigint + 16 then
      raise exception 'not_uploaded' using errcode = 'P0001';
    end if;
    update public.checkin_media x set state = 'ready', bytes = size, sent_at = now() where x.id = media returning * into m;
  end if;
  return jsonb_build_object('id', m.id, 'request_id', m.request_id, 'kind', m.kind, 'duration_ms', m.duration_ms,
                            'bytes', m.bytes, 'sent_at', m.sent_at);
end
$$;

-- Élève : retirer un fichier (prêt ou en cours). Le coach n'y a plus accès dans la même transaction ; le fichier part
-- en file (l'app l'efface aussi elle-même). Silencieux s'il n'existe pas. Jamais limité, même éteint.
create function public.student_media_remove(media uuid) returns void
  language sql security definer set search_path = '' as
$$ delete from public.checkin_media m where m.id = media and m.student_id = (select auth.uid()) $$;

-- Coach : fichiers prêts des bilans envoyés d'un de mes élèves, chiffrés pour ma clé actuelle. { media: [{ id, path,
-- request_id, kind, duration_ms, epk, iv, key_id, bytes, sent_at }] } du plus récent. Pas mon élève, ou plus coach :
-- not_found ; éteint : disabled.
create function public.coach_checkin_media(student uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  perform private.coach_require_student(me, student);
  if not private.checkin_media_on() then raise exception 'disabled' using errcode = 'P0001'; end if;
  return jsonb_build_object('media', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'path', private.checkin_media_path(m.student_id, m.id),
                                        'request_id', m.request_id, 'kind', m.kind, 'duration_ms', m.duration_ms,
                                        'epk', m.epk, 'iv', m.iv, 'key_id', m.key_id, 'bytes', m.bytes, 'sent_at', m.sent_at)
                     order by m.sent_at desc, m.id)
    from public.checkin_media m
    join public.coach_checkin_requests r on r.id = m.request_id
    join public.coach_photo_keys k on k.coach_id = me and k.key_id = m.key_id
    where m.student_id = student and m.coach_id = me and m.state = 'ready' and r.answered_at is not null
      -- Fichier effacé du stockage par l'élève (politique DELETE de son dossier) : la ligne n'est plus montrée, la purge l'efface
      and exists (select 1 from storage.objects o where o.bucket_id = 'checkin-media'
                  and o.name = private.checkin_media_path(m.student_id, m.id))), '[]'::jsonb));
end
$$;

-- Coach : ne plus voir un fichier reçu (effacé comme un retrait). Plus coach : not_found. Silencieux s'il n'existe pas.
create function public.coach_media_hide(media uuid) returns void
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null or not private.is_coach(me) then raise exception 'not_found' using errcode = 'P0001'; end if;
  -- L'élève le saura dans son bilan (sorte et durée seulement) ; un fichier pas encore envoyé ne laisse rien
  insert into public.checkin_media_removed (id, student_id, coach_id, request_id, kind, duration_ms)
    select m.id, m.student_id, m.coach_id, m.request_id, m.kind, m.duration_ms from public.checkin_media m
    where m.id = media and m.coach_id = me and m.state = 'ready'
    on conflict (id) do nothing;
  delete from public.checkin_media m where m.id = media and m.coach_id = me;
end
$$;

-- ── Purge des fichiers (clé serveur : fonction coach-photos-purge) ──

-- Prend jusqu'à max_n chemins à effacer. Avant : envois préparés depuis plus d'une heure sans aboutir et fichiers
-- d'un bilan fermé sans avoir été envoyé effacés (déclencheur : en file) ; fichiers sans ligne depuis plus d'une
-- heure mis en file.
create function public.srv_checkin_media_purge_claim(max_n int) returns setof text
  language plpgsql security definer set search_path = '' as
$$
begin
  delete from public.checkin_media m where m.state = 'pending' and m.created_at <= now() - interval '1 hour';
  delete from public.checkin_media m using public.coach_checkin_requests r
    where r.id = m.request_id and r.cancelled_at is not null and r.answered_at is null;
  -- Prêt mais fichier effacé du stockage (par l'élève, directement par l'API) : la ligne ne sert plus à rien
  delete from public.checkin_media m
    where m.state = 'ready' and m.sent_at <= now() - interval '1 hour'
      and not exists (select 1 from storage.objects o where o.bucket_id = 'checkin-media'
                      and o.name = private.checkin_media_path(m.student_id, m.id));
  insert into private.checkin_media_trash (path)
    select o.name from storage.objects o
    where o.bucket_id = 'checkin-media' and o.created_at <= now() - interval '1 hour'
      and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
      and not exists (select 1 from public.checkin_media m
                      where m.id::text = split_part(o.name, '/', 2) and m.student_id::text = split_part(o.name, '/', 1))
    on conflict (path) do nothing;
  return query select t.path from private.checkin_media_trash t order by t.at, t.path
    limit greatest(1, least(coalesce(max_n, 100), 1000));
end
$$;

create function public.srv_checkin_media_purge_done(paths text[]) returns int
  language plpgsql security definer set search_path = '' as
$$
declare n int;
begin
  delete from private.checkin_media_trash t where t.path = any (coalesce(paths, array[]::text[]));
  get diagnostics n = row_count;
  return n;
end
$$;

-- ── Droits des fonctions ─────────────────────────────────

revoke all on function private.checkin_media_on() from public, anon, authenticated, service_role;
revoke all on function private.checkin_media_limits() from public, anon, authenticated, service_role;
revoke all on function private.checkin_media_path(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.checkin_media_trashed() from public, anon, authenticated, service_role;
revoke all on function private.checkin_media_request_gone() from public, anon, authenticated, service_role;
revoke all on function private.checkin_media_key_gone() from public, anon, authenticated, service_role;

revoke all on function public.student_media_state() from public, anon, authenticated, service_role;
revoke all on function public.student_media_prepare(uuid, uuid, text, text, int, text, text) from public, anon, authenticated, service_role;
revoke all on function public.student_media_commit(uuid) from public, anon, authenticated, service_role;
revoke all on function public.student_media_remove(uuid) from public, anon, authenticated, service_role;
revoke all on function public.coach_checkin_media(uuid) from public, anon, authenticated, service_role;
revoke all on function public.coach_media_hide(uuid) from public, anon, authenticated, service_role;
revoke all on function public.srv_checkin_media_purge_claim(int) from public, anon, authenticated, service_role;
revoke all on function public.srv_checkin_media_purge_done(text[]) from public, anon, authenticated, service_role;

grant execute on function public.student_media_state() to authenticated;
grant execute on function public.student_media_prepare(uuid, uuid, text, text, int, text, text) to authenticated;
grant execute on function public.student_media_commit(uuid) to authenticated;
grant execute on function public.student_media_remove(uuid) to authenticated;
grant execute on function public.coach_checkin_media(uuid) to authenticated;
grant execute on function public.coach_media_hide(uuid) to authenticated;
grant execute on function public.srv_checkin_media_purge_claim(int) to service_role;
grant execute on function public.srv_checkin_media_purge_done(text[]) to service_role;
