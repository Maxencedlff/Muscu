-- ═══════════════════════════════════════════════════════════
--  Visio coach ↔ élève (docs/VISIO.md, étude ~/.local/share/mdlf/visio/etude.md). ÉCRITE, PAS APPLIQUÉE : attend le
--  feu vert de Maxence. Retour arrière : supabase/rollback/20261201010000_visio_down.sql.
--  Tests : tests/sql/visio_test.sql, tests/sql/visio_rollback_test.sh.
--
--  Ce que le serveur garde : seulement les MÉTADONNÉES d'un appel (qui avec qui, quand, état). Aucun média, aucune
--  image, aucun son, aucun texte de signalisation : la vidéo va d'un appareil à l'autre en WebRTC (DTLS-SRTP), au
--  besoin par le relais TURN de Cloudflare qui ne peut pas la déchiffrer. La signalisation (offre, réponse,
--  candidats ICE) passe par Supabase Realtime en « broadcast » : rien n'est écrit en base.
--
--  1. public.visio_calls : un appel immédiat (kind 'instant', « ringing » puis « live ») ou une visio planifiée
--     (kind 'scheduled', proposée par le coach, « proposed » puis « accepted » ou « declined »). Clé étrangère vers
--     coach_links (student_id, coach_id) on delete cascade : un lien rompu (quitter, retirer, blocage avec
--     20261127010000_blocage_coupe_coach.sql, compte supprimé) efface ses appels. Lignes finies purgées à 30 jours.
--  2. Seuls un coach (rôle encore valable) et SON élève lié, sans blocage entre eux (private.blocked_between, même
--     si 20261127010000 n'est pas appliquée), créent, voient et rejoignent un appel.
--  3. Canaux Realtime privés (politiques sur realtime.messages, fonctions du schéma visio_rls) :
--       visio:<id de l'appel>  signalisation de l'appel, lue et écrite par ses deux participants seulement, et
--                              seulement tant que l'appel est joignable (private.visio_joinable) ;
--       visio-u:<id du compte> « ça sonne » : lu par ce compte seul, écrit par son coach ou ses élèves liés. Le message
--                              ne fait que réveiller l'app, qui relit visio_list() (le serveur fait foi).
--  4. Identifiants TURN : la fonction Edge visio-turn appelle public.visio_turn_grant (service_role seulement) :
--     participant d'un appel joignable, 30 demandes par heure.
--  5. Zéro frais chez Cloudflare (décision du 01/12) : Cloudflare n'offre aucun plafond de dépense sur TURN (seulement
--     des alertes de budget, qui ne bloquent rien). Le plafond est donc ici : chaque identifiant donné est noté
--     (private.visio_turn_grants) ; le volume relayé du mois est estimé au pire (chaque identifiant = un flux de
--     1,25 Mbit/s vers son appareil, sur la durée réelle : jusqu'au renouvellement suivant, à la fin de l'appel ou à 20
--     min), ou pris chez Cloudflare (analytique TURN, transmise par la fonction). Au-delà du seuil (700 Go par défaut,
--     réglable par VISIO_TURN_CAP_GB, sur 1000 Go gratuits) : aucun nouvel appel (quota) ; un appel en cours obtient un
--     dernier renouvellement (20 min au plus) ; une ligne dans error_reports prévient Maxence (et dès 80 %).
--  6. Un appel dure 90 minutes au plus (call_limit) ; une visio planifiée aussi (15 à 90 min).
--  Écritures par fonction seulement (security definer, search_path vide, utilisateur pris dans auth.uid()), RLS
--  activée, aucun GRANT client sur la table. Erreurs : not_found, invalid_slot, overlap, too_many, rate_limited, quota, call_limit.
-- ═══════════════════════════════════════════════════════════

create table public.visio_calls (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null,
  coach_id     uuid not null,
  kind         text not null check (kind in ('instant', 'scheduled')),
  state        text not null check (state in ('ringing', 'proposed', 'accepted', 'live', 'ended', 'declined', 'cancelled')),
  -- Qui a lancé l'appel immédiat (une visio planifiée est toujours proposée par le coach)
  by_coach     boolean not null,
  starts_at    timestamptz not null default now(),
  duration_min smallint not null default 30 check (duration_min between 15 and 90),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz,
  ended_at     timestamptz,
  foreign key (student_id, coach_id) references public.coach_links (student_id, coach_id) on delete cascade,
  check (kind = 'scheduled' or state in ('ringing', 'live', 'ended', 'declined', 'cancelled')),
  check (kind = 'instant' or by_coach)
);
create index visio_calls_pair on public.visio_calls (student_id, coach_id, starts_at);
create index visio_calls_coach on public.visio_calls (coach_id, starts_at);
create index visio_calls_created on public.visio_calls (created_at);
alter table public.visio_calls enable row level security;
revoke all on table public.visio_calls from public, anon, authenticated, service_role;

-- ── Règles (private, exécutables par aucun rôle de l'API) ──

-- Délais : un appel immédiat sonne 45 s ; un appel en cours est clos au bout de 3 h ; une visio planifiée se
-- rejoint de 10 min avant à 30 min après sa fin prévue
create function private.visio_state(c public.visio_calls) returns text
  language sql stable set search_path = '' as
$$
  select case
    when c.state = 'ringing' and c.created_at < now() - interval '45 seconds' then 'missed'
    when c.state = 'live' and coalesce(c.answered_at, c.created_at) < now() - interval '90 minutes' then 'ended'
    when c.state = 'proposed' and c.starts_at < now() then 'expired'
    when c.state = 'accepted' and c.starts_at + make_interval(mins => c.duration_min + 30) < now() then 'past'
    else c.state end
$$;

-- Lien valable : élève lié à ce coach, coach encore coach, aucun blocage dans un sens ou dans l'autre
create function private.visio_pair_ok(student uuid, coach uuid) returns boolean
  language sql stable set search_path = '' as
$$
  select student is not null and coach is not null
    and exists (select 1 from public.coach_links l where l.student_id = student and l.coach_id = coach)
    and private.is_coach(coach) and not private.blocked_between(student, coach)
$$;

-- Appel joignable maintenant (signalisation, identifiants TURN)
create function private.visio_joinable(c public.visio_calls) returns boolean
  language sql stable set search_path = '' as
$$
  select private.visio_pair_ok(c.student_id, c.coach_id) and (
    private.visio_state(c) in ('ringing', 'live')
    or (private.visio_state(c) = 'accepted'
        and now() between c.starts_at - interval '10 minutes' and c.starts_at + make_interval(mins => c.duration_min + 30)))
$$;

-- Le couple (élève, coach) désigné par l'appelant : student null = « avec mon coach » (je suis l'élève), sinon un de
-- mes élèves (je suis son coach). not_found pour tout le reste, blocage compris (rien n'est révélé).
create function private.visio_pair(me uuid, student uuid) returns table (s uuid, c uuid, as_coach boolean)
  language plpgsql stable security definer set search_path = '' as
$$
declare l public.coach_links;
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if student is null then
    select * into l from public.coach_links x where x.student_id = me;
  else
    select * into l from public.coach_links x where x.student_id = student and x.coach_id = me;
  end if;
  if l.student_id is null or not private.visio_pair_ok(l.student_id, l.coach_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return query select l.student_id, l.coach_id, student is not null;
end
$$;

-- Appel où je suis participant, verrouillé pour la mise à jour, sinon not_found
create function private.visio_mine(me uuid, call uuid) returns public.visio_calls
  language plpgsql security definer set search_path = '' as
$$
declare c public.visio_calls;
begin
  select * into c from public.visio_calls v where v.id = call and me in (v.student_id, v.coach_id) for update;
  if c.id is null or not private.visio_pair_ok(c.student_id, c.coach_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return c;
end
$$;

-- Ligne renvoyée à l'app, vue de me : { id, kind, state, with, as_coach, mine, starts_at, duration_min, created_at, answered_at }
create function private.visio_json(c public.visio_calls, me uuid) returns jsonb
  language sql stable set search_path = '' as
$$
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'state', private.visio_state(c),
    'with', case when me = c.coach_id then c.student_id else c.coach_id end,
    'as_coach', me = c.coach_id,
    'mine', (me = c.coach_id) = c.by_coach,
    'starts_at', c.starts_at, 'duration_min', c.duration_min, 'created_at', c.created_at, 'answered_at', c.answered_at)
$$;

-- ── Plafond du relais (zéro frais chez Cloudflare) ───────

-- Identifiants TURN donnés : un par demande de visio-turn. Sans clé vers visio_calls : un appel effacé (lien rompu)
-- compte encore pour le mois. Compte mis à null si supprimé. Purgés à 40 jours.
create table private.visio_turn_grants (
  id       bigint generated always as identity primary key,
  user_id  uuid references auth.users (id) on delete set null,
  call_id  uuid not null,
  at       timestamptz not null default now(),
  over_cap boolean not null default false
);
create index visio_turn_grants_at on private.visio_turn_grants (at);
create index visio_turn_grants_call on private.visio_turn_grants (call_id, user_id, at);
-- Dernier relevé du mois : seuil en vigueur (secret de la fonction) et usage réel lu chez Cloudflare, s'il y en a un
create table private.visio_turn_usage (
  id          boolean primary key default true check (id),
  cap_gb      numeric(8, 2) not null default 700 check (cap_gb between 1 and 1000),
  real_gb     numeric(10, 3) check (real_gb >= 0),
  measured_at timestamptz
);
insert into private.visio_turn_usage default values;
revoke all on table private.visio_turn_grants, private.visio_turn_usage from public, anon, authenticated, service_role;

-- Début du mois en cours (UTC, comme la facture de Cloudflare)
create function private.visio_month_start() returns timestamptz
  language sql stable set search_path = '' as
$$ select date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' $$;

-- Volume relayé estimé du mois, en Go (10^9 octets), au pire : chaque identifiant = un flux vidéo et son de 1,25 Mbit/s
-- (1,2 Mbit/s de vidéo au plus, js/data/visio-rtc.js, plus le son) que le relais envoie à cet appareil, du moment où
-- il est donné jusqu'au renouvellement suivant, à la fin de l'appel, ou 20 min au plus (durée de l'identifiant). Les
-- deux participants comptent chacun : les deux sens de l'appel. Appel en direct (sans relais) compté quand même.
create function private.visio_relay_estimate_gb() returns numeric
  language sql stable security definer set search_path = '' as
$$
  with g as (
    select g.at, lead(g.at) over (partition by g.user_id, g.call_id order by g.at) as next_at,
      case when c.id is null then g.at + interval '20 minutes'
           when c.state in ('ended', 'declined', 'cancelled') then coalesce(c.ended_at, g.at)
           else now() end as call_end
    from private.visio_turn_grants g
    left join public.visio_calls c on c.id = g.call_id
    where g.at >= private.visio_month_start()
  )
  select round(coalesce(sum(greatest(0, extract(epoch from
      least(coalesce(g.next_at, g.call_end), g.call_end, g.at + interval '20 minutes', now()) - g.at))), 0)
    * 1250000 / 8 / 1e9, 3)
  from g
$$;

-- Usage retenu du mois : le relevé de Cloudflare s'il a moins d'une heure (et du mois en cours), sinon l'estimation
create function private.visio_relay_used_gb() returns numeric
  language sql stable security definer set search_path = '' as
$$
  select case when u.real_gb is not null and u.measured_at > now() - interval '1 hour'
                   and u.measured_at >= private.visio_month_start()
              then u.real_gb else private.visio_relay_estimate_gb() end
  from private.visio_turn_usage u
$$;
create function private.visio_relay_capped() returns boolean
  language sql stable security definer set search_path = '' as
$$ select private.visio_relay_used_gb() >= (select u.cap_gb from private.visio_turn_usage u) $$;

-- Prévenir Maxence : une ligne de public.error_reports (regroupée par 24 h, scripts/erreurs-prod.mjs), au mieux
create function private.visio_alert(p_name text, p_message text) returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  insert into public.error_reports (kind, name, message, frames, build, platform)
    values ('error', p_name, p_message, '[]'::jsonb, 'serveur', 'web');
exception when others then null;   -- limite globale atteinte : l'appel n'en dépend pas
end
$$;

-- Purge des appels finis depuis plus de 30 jours et des identifiants de plus de 40 jours (à chaque création et chaque nuit)
create function private.visio_purge() returns void
  language sql security definer set search_path = '' as
$$
  delete from public.visio_calls c
  where c.created_at < now() - interval '30 days' and c.starts_at < now() - interval '30 days';
  delete from private.visio_turn_grants g where g.at < now() - interval '40 days';
$$;

-- ── Fonctions RPC (authenticated seulement) ──────────────

-- Appel immédiat : student = un de mes élèves (coach), null = mon coach (élève). Termine un appel en cours ou qui
-- sonne entre nous deux, puis sonne. 30 appels par heure.
create function public.visio_call(student uuid default null) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); p record; c public.visio_calls;
begin
  select * into p from private.visio_pair(me, student);
  perform private.lock_pair(p.s, p.c);
  if private.visio_relay_capped() then raise exception 'quota' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'visio_call', 30, interval '1 hour');
  perform private.visio_purge();
  update public.visio_calls v set state = 'ended', ended_at = now()
    where v.student_id = p.s and v.coach_id = p.c and v.kind = 'instant' and v.state in ('ringing', 'live');
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach)
    values (p.s, p.c, 'instant', 'ringing', p.as_coach) returning * into c;
  return private.visio_json(c, me);
end
$$;

-- Réponse à un appel immédiat qui sonne, par celui qu'on appelle : accepté → live, sinon declined
create function public.visio_answer(call uuid, accept boolean) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); c public.visio_calls;
begin
  c := private.visio_mine(me, call);
  if c.kind <> 'instant' or private.visio_state(c) <> 'ringing' or (me = c.coach_id) = c.by_coach then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.visio_calls v set
    state = case when accept then 'live' else 'declined' end,
    answered_at = case when accept then now() end,
    ended_at = case when accept then null else now() end
    where v.id = c.id returning * into c;
  return private.visio_json(c, me);
end
$$;

-- Rejoindre une visio planifiée acceptée (de 10 min avant à 30 min après sa fin prévue), ou un appel déjà en cours
create function public.visio_join(call uuid) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); c public.visio_calls;
begin
  c := private.visio_mine(me, call);
  if not private.visio_joinable(c) or private.visio_state(c) = 'ringing' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- 90 minutes au plus depuis le premier « Rejoindre » (raccrocher puis revenir ne remet pas le compteur à zéro)
  if c.answered_at is not null and c.answered_at < now() - interval '90 minutes' then
    raise exception 'call_limit' using errcode = 'P0001';
  end if;
  if c.state = 'accepted' and c.answered_at is null and private.visio_relay_capped() then
    raise exception 'quota' using errcode = 'P0001';
  end if;
  if c.state = 'accepted' then
    update public.visio_calls v set state = 'live', answered_at = coalesce(v.answered_at, now()) where v.id = c.id returning * into c;
  end if;
  return private.visio_json(c, me);
end
$$;

-- Raccrocher (ou annuler un appel qui sonne). Une visio planifiée rejointe redevient « acceptée » : on peut la
-- rejoindre de nouveau jusqu'à la fin de son créneau. Silencieux si l'appel est déjà fini.
create function public.visio_hangup(call uuid) returns void
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); c public.visio_calls;
begin
  c := private.visio_mine(me, call);
  if private.visio_state(c) not in ('ringing', 'live') then return; end if;
  if c.kind = 'scheduled' then
    update public.visio_calls v set state = 'accepted' where v.id = c.id;
  else
    update public.visio_calls v set state = 'ended', ended_at = now() where v.id = c.id;
  end if;
end
$$;

-- Visio planifiée, proposée par le coach à un de ses élèves : de 5 minutes à 60 jours d'ici, 15 à 90 minutes,
-- sans chevauchement avec une autre de ses visios prévues, 10 à venir au plus par élève, 30 propositions par 24 h
create function public.visio_propose(student uuid, starts_at timestamptz, duration_min integer) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); p record; c public.visio_calls;
begin
  if student is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  select * into p from private.visio_pair(me, student);
  if starts_at is null or duration_min is null or duration_min not between 15 and 90
     or starts_at < now() + interval '5 minutes' or starts_at > now() + interval '60 days' then
    raise exception 'invalid_slot' using errcode = 'P0001';
  end if;
  -- Un seul calcul à la fois pour ce coach : deux propositions simultanées ne se chevauchent pas
  perform pg_advisory_xact_lock(hashtextextended('visio_coach:' || p.c::text, 0));
  perform private.rate_limit_window(me, 'visio_propose', 30, interval '24 hours');
  perform private.visio_purge();
  if exists (select 1 from public.visio_calls v
             where v.coach_id = p.c and v.kind = 'scheduled' and v.state in ('proposed', 'accepted', 'live')
               and v.starts_at < visio_propose.starts_at + make_interval(mins => visio_propose.duration_min)
               and visio_propose.starts_at < v.starts_at + make_interval(mins => v.duration_min)) then
    raise exception 'overlap' using errcode = 'P0001';
  end if;
  if (select count(*) from public.visio_calls v
      where v.student_id = p.s and v.coach_id = p.c and v.kind = 'scheduled' and v.state in ('proposed', 'accepted')
        and v.starts_at > now()) >= 10 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach, starts_at, duration_min)
    values (p.s, p.c, 'scheduled', 'proposed', true, visio_propose.starts_at, visio_propose.duration_min)
    returning * into c;
  return private.visio_json(c, me);
end
$$;

-- Réponse de l'élève à une visio proposée (encore à venir) : accepted ou declined
create function public.visio_respond(call uuid, accept boolean) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); c public.visio_calls;
begin
  c := private.visio_mine(me, call);
  if me <> c.student_id or private.visio_state(c) <> 'proposed' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.visio_calls v set state = case when accept then 'accepted' else 'declined' end, answered_at = now()
    where v.id = c.id returning * into c;
  return private.visio_json(c, me);
end
$$;

-- Annuler une visio planifiée (proposée ou acceptée), par l'un ou l'autre. Silencieux si elle est déjà finie.
create function public.visio_cancel(call uuid) returns void
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); c public.visio_calls;
begin
  c := private.visio_mine(me, call);
  if c.kind <> 'scheduled' then raise exception 'not_found' using errcode = 'P0001'; end if;
  if private.visio_state(c) not in ('proposed', 'accepted', 'live') then return; end if;
  update public.visio_calls v set state = 'cancelled', ended_at = now() where v.id = c.id;
end
$$;

-- Mes appels utiles maintenant : { calls: [ligne] }, appels qui sonnent ou en cours, visios à venir ou en cours de
-- créneau, et les refus ou annulations de visios encore à venir (pour que le coach voie le refus). Seulement avec
-- un lien valable (coach encore coach, aucun blocage). 1200 lectures par heure.
create function public.visio_list() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'visio_list', 1200, interval '1 hour');
  return jsonb_build_object('calls', coalesce((
    select jsonb_agg(private.visio_json(c, me) order by c.starts_at, c.created_at)
    from public.visio_calls c
    where me in (c.student_id, c.coach_id) and private.visio_pair_ok(c.student_id, c.coach_id)
      and (private.visio_state(c) in ('ringing', 'live', 'proposed', 'accepted')
           or (c.kind = 'scheduled' and private.visio_state(c) in ('declined', 'cancelled') and c.starts_at > now()))
  ), '[]'::jsonb));
end
$$;

-- ── Fonction Edge visio-turn (service_role seulement) ────

-- Identifiants TURN pour p_user : participant d'un appel joignable, de moins de 90 min, 30 demandes par heure, sous
-- le plafond du mois. p_cap_gb : seuil (secret VISIO_TURN_CAP_GB) ; p_real_gb : usage réel lu chez Cloudflare (null :
-- estimation). Rend { used_gb, cap_gb, source, last } ; last = dernier renouvellement permis au plafond (appel en
-- cours : 20 min de plus, une fois) ; au plafond, { quota: true, used_gb, cap_gb } (rendu et non levé : la ligne
-- d'alerte d'error_reports reste écrite). Erreurs : not_found, call_limit, rate_limited.
create function public.visio_turn_grant(p_user uuid, p_call uuid, p_cap_gb numeric default 700, p_real_gb numeric default null)
  returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare c public.visio_calls; used numeric; cap numeric; last boolean := false;
begin
  select * into c from public.visio_calls v where v.id = p_call and p_user in (v.student_id, v.coach_id);
  if c.id is null or not private.visio_joinable(c) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if c.answered_at is not null and c.answered_at < now() - interval '90 minutes' then
    raise exception 'call_limit' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(p_user, 'visio_turn', 30, interval '1 hour');
  -- Un seul calcul du plafond à la fois : deux appels simultanés ne passent pas tous deux sous la barre
  perform pg_advisory_xact_lock(hashtextextended('visio_turn_cap', 0));
  cap := least(1000, greatest(1, coalesce(p_cap_gb, 700)));
  update private.visio_turn_usage u set cap_gb = cap,
    real_gb = case when p_real_gb is not null and p_real_gb >= 0 then p_real_gb else u.real_gb end,
    measured_at = case when p_real_gb is not null and p_real_gb >= 0 then now() else u.measured_at end;
  used := private.visio_relay_used_gb();
  if used >= cap then
    -- Appel déjà en cours (identifiant déjà donné pour lui ce mois-ci) : un dernier renouvellement, pas deux
    if exists (select 1 from private.visio_turn_grants g where g.call_id = p_call and g.user_id = p_user and g.at >= private.visio_month_start())
       and not exists (select 1 from private.visio_turn_grants g where g.call_id = p_call and g.user_id = p_user and g.over_cap) then
      last := true;
    else
      -- Rendu, pas levé : une erreur annulerait aussi la ligne d'alerte
      perform private.visio_alert('VisioQuotaTurn', 'visio-turn: plafond mensuel du relais atteint, nouveaux appels refuses jusqu au mois prochain');
      return jsonb_build_object('quota', true, 'used_gb', used, 'cap_gb', cap);
    end if;
  elsif used >= cap * 0.8 then
    perform private.visio_alert('VisioQuotaTurnNear', 'visio-turn: relais au-dela des quatre cinquiemes du plafond mensuel, bientot plus de nouveaux appels');
  end if;
  insert into private.visio_turn_grants (user_id, call_id, over_cap) values (p_user, p_call, last);
  return jsonb_build_object('used_gb', used, 'cap_gb', cap, 'source', case when p_real_gb is not null then 'cloudflare' else 'estimate' end, 'last', last);
end
$$;

-- ── Canaux Realtime privés (schéma visio_rls, non exposé) ──

create schema visio_rls;
revoke all on schema visio_rls from public, anon, authenticated, service_role;

-- Identifiant d'un sujet « préfixe:uuid », null s'il n'a pas exactement cette forme
create function visio_rls.topic_id(topic text, prefix text) returns uuid
  language sql immutable set search_path = '' as
$$
  select case when topic ~ ('^' || prefix || ':[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    then substr(topic, length(prefix) + 2)::uuid end
$$;

-- Lire un canal : celui d'un appel joignable dont je suis participant, ou mon propre canal « ça sonne »
create function visio_rls.can_listen(topic text) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select (select auth.uid()) is not null and (
    visio_rls.topic_id(topic, 'visio-u') = (select auth.uid())
    or exists (select 1 from public.visio_calls c
               where c.id = visio_rls.topic_id(topic, 'visio') and (select auth.uid()) in (c.student_id, c.coach_id)
                 and private.visio_joinable(c)))
$$;

-- Écrire sur un canal : celui d'un appel joignable dont je suis participant, ou le canal « ça sonne » de mon coach
-- ou d'un de mes élèves (lien valable)
create function visio_rls.can_send(topic text) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.visio_calls c
            where c.id = visio_rls.topic_id(topic, 'visio') and (select auth.uid()) in (c.student_id, c.coach_id)
              and private.visio_joinable(c))
    or exists (select 1 from public.coach_links l
               where ((l.student_id = (select auth.uid()) and l.coach_id = visio_rls.topic_id(topic, 'visio-u'))
                   or (l.coach_id = (select auth.uid()) and l.student_id = visio_rls.topic_id(topic, 'visio-u')))
                 and private.visio_pair_ok(l.student_id, l.coach_id)))
$$;

revoke all on function visio_rls.topic_id(text, text), visio_rls.can_listen(text), visio_rls.can_send(text)
  from public, anon, authenticated, service_role;
grant usage on schema visio_rls to authenticated;
grant execute on function visio_rls.topic_id(text, text), visio_rls.can_listen(text), visio_rls.can_send(text) to authenticated;

-- Broadcast seulement (ni presence ni postgres_changes) : rien n'est écrit en base, Realtime relaie
create policy visio_listen on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and visio_rls.can_listen((select realtime.topic())));
create policy visio_send on realtime.messages for insert to authenticated
  with check (realtime.messages.extension = 'broadcast' and visio_rls.can_send((select realtime.topic())));

-- Purge quotidienne (03:27 UTC) avec pg_cron, en plus de celle de chaque création : « 30 jours » tenu même sans
-- nouvel appel (privacy.html). Sans l'extension (Postgres local des tests), seule la purge à la création reste.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-visio-30-jours', '27 3 * * *', $job$select private.visio_purge()$job$);
  end if;
end
$cron$;

-- ── Droits ───────────────────────────────────────────────

revoke all on function private.visio_state(public.visio_calls), private.visio_pair_ok(uuid, uuid),
  private.visio_joinable(public.visio_calls), private.visio_pair(uuid, uuid), private.visio_mine(uuid, uuid),
  private.visio_json(public.visio_calls, uuid), private.visio_purge(), private.visio_month_start(),
  private.visio_relay_estimate_gb(), private.visio_relay_used_gb(), private.visio_relay_capped(), private.visio_alert(text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.visio_call(uuid), public.visio_answer(uuid, boolean), public.visio_join(uuid),
  public.visio_hangup(uuid), public.visio_propose(uuid, timestamptz, integer), public.visio_respond(uuid, boolean),
  public.visio_cancel(uuid), public.visio_list(), public.visio_turn_grant(uuid, uuid, numeric, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.visio_call(uuid), public.visio_answer(uuid, boolean), public.visio_join(uuid),
  public.visio_hangup(uuid), public.visio_propose(uuid, timestamptz, integer), public.visio_respond(uuid, boolean),
  public.visio_cancel(uuid), public.visio_list() to authenticated;
grant execute on function public.visio_turn_grant(uuid, uuid, numeric, numeric) to service_role;
