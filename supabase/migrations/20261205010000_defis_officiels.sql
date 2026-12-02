-- ═══════════════════════════════════════════════════════════
--  Défi du mois (contrat : docs/DEFIS_MOIS.md) : un défi officiel de l'app chaque mois, commun à tout le monde
--  (« 3 000 pompes en décembre »), qu'on rejoint ou non. Le contenu est inséré par 20261205020000_defis_officiels_2027.sql
--  depuis supabase/contenu/defis_officiels_2027.json.
--
--  Données :
--  - defis_officiels : un défi par mois (month = le 1er du mois), titre, exercice de la bibliothèque, mesure (reps ou
--    secondes), objectif du mois (goal) et rythme proposé (per_day). Lisible par authenticated seulement à partir du
--    1er de son mois (RLS, heure de Paris) : un défi à venir ne se voit pas d'avance. anon n'a rien.
--  - defis_officiels_participants : une ligne par participant et par mois, avec son cumul (total) et son choix
--    d'apparaître dans le classement (in_board). Aucune lecture ni écriture directe : RLS sans politique, aucun GRANT.
--    Rien d'autre : ni jour par jour, ni heure, ni poids, ni donnée de Santé. Le cumul est un nombre de reps ou de
--    secondes noté à la main dans l'app.
--
--  Règles (fonctions RPC security definer, search_path vide, utilisateur pris dans auth.uid(), jamais un paramètre) :
--  - Le mois est celui de Paris (private.defi_mois_today). Un défi s'ouvre le 1er et se ferme le dernier jour : on ne
--    rejoint que le défi du mois en cours ; le cumul s'envoie jusqu'à 3 jours après la fin (synchro d'un appareil resté
--    hors ligne), puis il est figé.
--  - Tout le monde (connecté) voit le nombre de participants. Les participants voient en plus la part de ceux qui sont
--    dans les temps et leur rang (« 34e sur 1 245 »). Dans les temps : cumul >= objectif × jours écoulés / jours du
--    défi, comptés depuis le jour où la personne a rejoint (heure de Paris ; jours écoulés = jusqu'à la veille) : qui
--    rejoint le 5 n'est pas en retard le 5.
--  - Classement (10 lignes au plus) : seulement les participants qui l'ont choisi (in_board), dont le social est activé
--    (user_profiles.social_at, qui suppose un pseudo et la case « 15 ans ou plus » ; un mineur que la tranche d'âge
--    d'Apple écarte a son social désactivé par l'app) ; montré seulement à un participant dont le social est activé
--    (comme le fil : on ne regarde pas les autres sans être soi-même visible) ; jamais un compte bloqué ou bloquant.
--    Rang et cumul, pseudo et avatar : rien d'autre.
--  - Limites (journal private.social_rate du social) : lecture 120 par heure, rejoindre 10 par 24 h, cumul 60 par
--    heure, classement 30 par 24 h, quitter 10 par 24 h.
--  - Signaler ou bloquer depuis le classement (règle 1.2 d'Apple) : defi_mois_report et defi_mois_block, par le pseudo
--    affiché (jamais un identifiant donné à l'app), seulement un participant que le classement montre à l'appelant ;
--    signalement dans la file commune public.reports (10 par 24 h), blocage du Social (block_user).
--  - Social désactivé : le choix du classement est oublié (déclencheur user_profiles_defi_mois_social_off).
--  - Plafond du cumul : 2 000 reps (ou 1 h) par jour écoulé depuis qu'on a rejoint, plus un jour (fuseau).
--  - Erreurs lisibles (P0001) : not_found, closed, invalid_total, invalid_reason, social_not_enabled, rate_limited.
--  - Suppression du compte : ses participations partent en cascade avec auth.users.
--  - Les fonctions *_on (schéma private, aucun rôle de l'API) prennent la date du jour en paramètre : les tests SQL ne
--    dépendent pas du jour où ils tournent.
-- ═══════════════════════════════════════════════════════════

create table public.defis_officiels (
  month      date primary key check (extract(day from month) = 1),
  title      text not null check (char_length(title) between 3 and 80),
  exercise   text not null check (char_length(exercise) between 1 and 60),
  measure    text not null check (measure in ('reps', 'time')),
  goal       integer not null check (goal between 1 and 200000),
  per_day    integer not null check (per_day between 1 and 3600),
  blurb      text check (char_length(blurb) <= 200),
  created_at timestamptz not null default now()
);

create table public.defis_officiels_participants (
  month      date not null references public.defis_officiels(month) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  total      integer not null default 0 check (total between 0 and 200000),
  in_board   boolean not null default false,
  joined_at  timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (month, user_id)
);
-- Rang et classement d'un mois ; badges d'un compte
create index defis_officiels_participants_rank on public.defis_officiels_participants (month, total desc);
create index defis_officiels_participants_user on public.defis_officiels_participants (user_id, month);

alter table public.defis_officiels enable row level security;
alter table public.defis_officiels_participants enable row level security;
revoke all on public.defis_officiels, public.defis_officiels_participants from public, anon, authenticated, service_role;
-- Le défi du mois en cours et ceux d'avant, jamais ceux à venir. Expression écrite sans le schéma private (une politique
-- s'évalue avec les droits de l'appelant)
grant select on public.defis_officiels to authenticated;
create policy defis_officiels_ouverts on public.defis_officiels for select to authenticated
  using (month <= (now() at time zone 'Europe/Paris')::date);

-- ── Briques privées ──────────────────────────────────────

create function private.defi_mois_today() returns date
  language sql stable set search_path = '' as
$$ select (now() at time zone 'Europe/Paris')::date $$;

-- « 2027-01 » → 2027-01-01, sinon null
create function private.defi_mois_month(t text) returns date
  language sql immutable set search_path = '' as
$$ select case when t ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, 1) end $$;

create function private.defi_mois_days(m date) returns int
  language sql immutable set search_path = '' as
$$ select ((m + interval '1 month')::date - m) $$;

-- Jour où l'on a rejoint (heure de Paris), borné au mois et à aujourd'hui : point de départ du rythme et du plafond
create function private.defi_mois_since(joined timestamptz, m date, today date) returns date
  language sql stable set search_path = '' as
$$ select least(greatest((joined at time zone 'Europe/Paris')::date, m), today) $$;

create function private.defi_mois_json(o public.defis_officiels) returns jsonb
  language sql stable set search_path = '' as
$$
  select jsonb_build_object('month', to_char(o.month, 'YYYY-MM'), 'title', o.title, 'exercise', o.exercise,
    'measure', o.measure, 'goal', o.goal, 'per_day', o.per_day, 'blurb', o.blurb, 'days', private.defi_mois_days(o.month))
$$;

-- État vu par uid le jour today : { current, last, badges }
--   current : le défi du mois (null s'il n'y en a pas) avec participants, joined, my_total, in_board ; pour un
--             participant, on_time_pct, my_rank et board (null sans social activé) ;
--   last    : le défi du mois d'avant, seulement si uid y a participé (bilan) : my_total, participants, success_pct,
--             succeeded ;
--   badges  : mois finis réussis (« 2027-01 »), du plus ancien au plus récent.
create function private.defi_mois_state_on(uid uuid, today date) returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare
  cur public.defis_officiels;
  prev public.defis_officiels;
  me public.defis_officiels_participants;
  m date := date_trunc('month', today)::date;
  n int; ok int;
  j jsonb := null; l jsonb := null; b jsonb;
begin
  select * into cur from public.defis_officiels o where o.month = m;
  if found then
    select count(*)::int into n from public.defis_officiels_participants p where p.month = cur.month;
    select * into me from public.defis_officiels_participants p where p.month = cur.month and p.user_id = uid;
    j := private.defi_mois_json(cur) || jsonb_build_object('participants', n, 'joined', me.user_id is not null,
      'my_total', coalesce(me.total, 0), 'in_board', coalesce(me.in_board, false), 'on_time_pct', null, 'my_rank', null, 'board', null);
    if me.user_id is not null then
      -- Depuis le jour où chacun a rejoint (borné au mois) : jours écoulés jusqu'à la veille, sur les jours qui lui restaient
      select count(*)::int into ok from (
        select p.total, private.defi_mois_since(p.joined_at, cur.month, today) as since
        from public.defis_officiels_participants p where p.month = cur.month
      ) x where x.total::bigint * ((cur.month + interval '1 month')::date - x.since) >= cur.goal::bigint * (today - x.since);
      j := j || jsonb_build_object('since', private.defi_mois_since(me.joined_at, cur.month, today), 'on_time_pct', round(100.0 * ok / greatest(n, 1))::int,
        'my_rank', 1 + (select count(*)::int from public.defis_officiels_participants p where p.month = cur.month and p.total > me.total));
      if private.social_on(uid) then
        select coalesce(jsonb_agg(jsonb_build_object('rank', r.rank, 'username', r.username, 'avatar', r.avatar,
                 'total', r.total, 'me', r.user_id = uid) order by r.rank, r.joined_at, r.user_id), '[]'::jsonb) into b
        from (
          select x.* from (
            select p.user_id, p.total, p.in_board, p.joined_at, u.username, u.avatar_emoji as avatar, u.social_at,
                   (rank() over (order by p.total desc))::int as rank
            from public.defis_officiels_participants p
            left join public.user_profiles u on u.user_id = p.user_id
            where p.month = cur.month
          ) x
          where x.in_board and x.social_at is not null and x.username is not null
            and (x.user_id = uid or not private.blocked_between(uid, x.user_id))
          order by x.rank, x.joined_at, x.user_id
          limit 10
        ) r;
        j := j || jsonb_build_object('board', b);
      end if;
    end if;
  end if;
  select * into prev from public.defis_officiels o where o.month = (m - interval '1 month')::date;
  if found then
    select * into me from public.defis_officiels_participants p where p.month = prev.month and p.user_id = uid;
    if me.user_id is not null then
      select count(*)::int, count(*) filter (where p.total >= prev.goal)::int into n, ok
        from public.defis_officiels_participants p where p.month = prev.month;
      l := private.defi_mois_json(prev) || jsonb_build_object('my_total', me.total, 'participants', n,
        'success_pct', round(100.0 * ok / greatest(n, 1))::int, 'succeeded', me.total >= prev.goal);
    end if;
  end if;
  select coalesce(jsonb_agg(to_char(o.month, 'YYYY-MM') order by o.month), '[]'::jsonb) into b
    from public.defis_officiels_participants p join public.defis_officiels o on o.month = p.month
    where p.user_id = uid and o.month < m and p.total >= o.goal;
  return jsonb_build_object('current', j, 'last', l, 'badges', b);
end
$$;

-- Défi ouvert à cette date pour cette action : celui du mois (rejoindre), ou jusqu'à 3 jours après sa fin (cumul)
create function private.defi_mois_open(month_id text, today date, grace int) returns public.defis_officiels
  language plpgsql stable security definer set search_path = '' as
$$
declare o public.defis_officiels; m date := private.defi_mois_month(month_id);
begin
  select * into o from public.defis_officiels x where x.month = m;
  if not found or m > today then raise exception 'not_found' using errcode = 'P0001'; end if;
  if today > (m + interval '1 month')::date - 1 + grace then raise exception 'closed' using errcode = 'P0001'; end if;
  return o;
end
$$;

create function private.defi_mois_join_on(uid uuid, month_id text, board boolean, today date) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare o public.defis_officiels;
begin
  if uid is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  o := private.defi_mois_open(month_id, today, 0);
  perform private.rate_limit(uid, 'defi_join', 10);
  insert into public.defis_officiels_participants (month, user_id, in_board)
    values (o.month, uid, coalesce(board, false) and private.social_on(uid))
    on conflict (month, user_id) do nothing;
  return private.defi_mois_state_on(uid, today);
end
$$;

create function private.defi_mois_progress_on(uid uuid, month_id text, total int, today date) returns void
  language plpgsql security definer set search_path = '' as
$$
declare o public.defis_officiels; since date; days int;
begin
  if uid is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  o := private.defi_mois_open(month_id, today, 3);
  select private.defi_mois_since(p.joined_at, o.month, today) into since
    from public.defis_officiels_participants p where p.month = o.month and p.user_id = uid;
  if since is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  -- Plafond : ce que l'app laisse noter par jour (2 000 reps ou 1 h), sur les jours écoulés depuis qu'on a rejoint (un
  -- jour de plus pour l'écart de fuseau) : personne ne prend la tête du classement le 1er avec le total du mois
  days := least(least(today, (o.month + interval '1 month')::date - 1) - since + 2, private.defi_mois_days(o.month));
  if total is null or total < 0 or total > (case o.measure when 'time' then 3600 else 2000 end) * days then
    raise exception 'invalid_total' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(uid, 'defi_progress', 60, interval '1 hour');
  update public.defis_officiels_participants p set total = defi_mois_progress_on.total, updated_at = now()
    where p.month = o.month and p.user_id = uid;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end
$$;

create function private.defi_mois_board_on(uid uuid, month_id text, on_board boolean, today date) returns void
  language plpgsql security definer set search_path = '' as
$$
declare o public.defis_officiels;
begin
  if uid is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  o := private.defi_mois_open(month_id, today, 0);
  if coalesce(on_board, false) and not private.social_on(uid) then raise exception 'social_not_enabled' using errcode = 'P0001'; end if;
  perform private.rate_limit(uid, 'defi_board', 30);
  update public.defis_officiels_participants p set in_board = coalesce(on_board, false), updated_at = now()
    where p.month = o.month and p.user_id = uid;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end
$$;

create function private.defi_mois_leave_on(uid uuid, month_id text, today date) returns void
  language plpgsql security definer set search_path = '' as
$$
declare o public.defis_officiels;
begin
  if uid is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  o := private.defi_mois_open(month_id, today, 0);
  perform private.rate_limit(uid, 'defi_leave', 10);
  delete from public.defis_officiels_participants p where p.month = o.month and p.user_id = uid;
end
$$;

-- Participant du classement de ce mois visible par uid, par son pseudo (jamais un identifiant venu de l'app) : choisi,
-- Social activé, pas uid, aucun blocage. Sert à signaler et bloquer depuis le classement (règle 1.2 d'Apple)
create function private.defi_mois_board_user(uid uuid, m date, uname text) returns uuid
  language sql stable security definer set search_path = '' as
$$
  select p.user_id from public.defis_officiels_participants p join public.user_profiles u on u.user_id = p.user_id
  where p.month = m and p.in_board and u.social_at is not null and u.username = uname and p.user_id <> uid
    and private.social_on(uid) and not private.blocked_between(uid, p.user_id)
  limit 1
$$;

create function private.defi_mois_report_on(uid uuid, month_id text, uname text, reason text, today date) returns bigint
  language plpgsql security definer set search_path = '' as
$$
declare o public.defis_officiels; target uuid; rep bigint;
begin
  if reason is null or reason not in ('spam', 'harcelement', 'sexuel', 'violence', 'haine', 'autre') then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;
  o := private.defi_mois_open(month_id, today, 3);
  target := private.defi_mois_board_user(uid, o.month, uname);
  if uid is null or target is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  -- File commune des signalements (déclencheur de public.reports : 10 par 24 h, pseudo visé, purge à 12 mois)
  insert into public.reports (reporter_id, target_user, kind, target_ref, reason)
    values (uid, target, 'profile', 'defi_mois:' || to_char(o.month, 'YYYY-MM'), reason)
    returning id into rep;
  return rep;
end
$$;

-- Bloquer depuis le classement : le blocage du Social (block_user), qui le retire aussi du classement de l'un et l'autre
create function private.defi_mois_block_on(uid uuid, month_id text, uname text, today date) returns void
  language plpgsql security definer set search_path = '' as
$$
declare o public.defis_officiels; target uuid;
begin
  o := private.defi_mois_open(month_id, today, 3);
  target := private.defi_mois_board_user(uid, o.month, uname);
  if uid is null or target is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform public.block_user(target);
end
$$;

-- Social désactivé (ou masqué pour un mineur par l'app, qui appelle social_disable) : le choix du classement est oublié,
-- un Social rallumé plus tard ne remet pas le pseudo au classement sans un nouveau choix
create function private.defi_mois_social_off() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  update public.defis_officiels_participants p set in_board = false where p.user_id = new.user_id and p.in_board;
  return new;
end
$$;
create trigger user_profiles_defi_mois_social_off after update of social_at on public.user_profiles
  for each row when (old.social_at is not null and new.social_at is null) execute function private.defi_mois_social_off();

-- ── Fonctions RPC (authenticated seulement) ──────────────

create function public.defi_mois_state() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
begin
  if auth.uid() is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(auth.uid(), 'defi_state', 120, interval '1 hour');
  return private.defi_mois_state_on(auth.uid(), private.defi_mois_today());
end
$$;

create function public.defi_mois_join(month text, board boolean default false) returns jsonb
  language sql security definer set search_path = '' as
$$ select private.defi_mois_join_on(auth.uid(), month, board, private.defi_mois_today()) $$;

create function public.defi_mois_progress(month text, total int) returns void
  language sql security definer set search_path = '' as
$$ select private.defi_mois_progress_on(auth.uid(), month, total, private.defi_mois_today()) $$;

create function public.defi_mois_board(month text, on_board boolean) returns void
  language sql security definer set search_path = '' as
$$ select private.defi_mois_board_on(auth.uid(), month, on_board, private.defi_mois_today()) $$;

create function public.defi_mois_report(month text, username text, reason text) returns bigint
  language sql security definer set search_path = '' as
$$ select private.defi_mois_report_on(auth.uid(), month, username, reason, private.defi_mois_today()) $$;

create function public.defi_mois_block(month text, username text) returns void
  language sql security definer set search_path = '' as
$$ select private.defi_mois_block_on(auth.uid(), month, username, private.defi_mois_today()) $$;

create function public.defi_mois_leave(month text) returns void
  language sql security definer set search_path = '' as
$$ select private.defi_mois_leave_on(auth.uid(), month, private.defi_mois_today()) $$;

-- ── Droits ───────────────────────────────────────────────

revoke all on function private.defi_mois_today(), private.defi_mois_month(text), private.defi_mois_days(date),
  private.defi_mois_json(public.defis_officiels), private.defi_mois_state_on(uuid, date),
  private.defi_mois_open(text, date, int), private.defi_mois_join_on(uuid, text, boolean, date),
  private.defi_mois_progress_on(uuid, text, int, date), private.defi_mois_board_on(uuid, text, boolean, date),
  private.defi_mois_leave_on(uuid, text, date), private.defi_mois_since(timestamptz, date, date),
  private.defi_mois_board_user(uuid, date, text), private.defi_mois_report_on(uuid, text, text, text, date),
  private.defi_mois_block_on(uuid, text, text, date), private.defi_mois_social_off()
  from public, anon, authenticated, service_role;
revoke all on function public.defi_mois_state(), public.defi_mois_join(text, boolean), public.defi_mois_progress(text, int),
  public.defi_mois_board(text, boolean), public.defi_mois_leave(text), public.defi_mois_report(text, text, text),
  public.defi_mois_block(text, text)
  from public, anon, service_role;
grant execute on function public.defi_mois_state(), public.defi_mois_join(text, boolean), public.defi_mois_progress(text, int),
  public.defi_mois_board(text, boolean), public.defi_mois_leave(text), public.defi_mois_report(text, text, text),
  public.defi_mois_block(text, text)
  to authenticated;
