-- ═══════════════════════════════════════════════════════════
--  Testeurs du verrou payant (01/12/2026, option A de docs/PAYANT_V1.md, « Testeurs du verrou »).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Retour arrière :
--  supabase/rollback/20261203040000_testeurs_verrou_down.sql.
--
--  But : tester les achats (TestFlight, Sandbox) avec le verrou ALLUMÉ pour quelques comptes seulement, sans
--  toucher au réglage global app_config.paywall_on, qui reste éteint pour tout le monde.
--
--  1. private.paywall_testers : la liste des comptes testeurs. Aucun rôle de l'API n'y a accès (ni lecture ni
--     écriture) ; elle se remplit à la main dans l'éditeur SQL (rôle postgres). La migration n'y met AUCUN compte.
--       insert into private.paywall_testers (user_id, note) values ('<uid>', 'achats de test');
--       delete from private.paywall_testers where user_id = '<uid>';            -- à la fin des tests
--     Un compte supprimé quitte la liste (cascade).
--  2. private.access_paywall_on(uid) : verrou vu par ce compte = verrou global OU compte dans la liste. La
--     version sans argument (verrou global) ne change pas.
--  3. Tout ce qui décide pour UN compte lit désormais la version par compte, sans autre changement de texte :
--     private.access_json (my_access, access_state, réponses de verify-purchase et appstore-notify), les deux
--     déclencheurs du verrou des séances (sessions_paywall, sessions_paywall_update), la limite d'élèves d'un coach
--     (private.coach_student_limit, lue avec le compte du COACH : un coach testeur a la limite de son palier payé)
--     et public.coach_tier_state.
--  4. Pour un compte hors de la liste, verrou global éteint : réponses identiques à avant (paywall_on faux,
--     can_write vrai, 50 élèves au moins pour un coach). Seule conséquence pour les autres : un élève qui rejoint un
--     coach testeur est compté dans le palier de ce coach (tier_full s'il est plein), ce que les tests du palier
--     demandent ; il garde lui-même l'accès ouvert.
--  5. Sans compte (anon), l'app lit toujours la seule ligne paywall_on de app_config : rien ne change.
--  L'app suit déjà la valeur rendue par my_access() pour le compte connecté (js/data/access.js, paywallOn()) :
--  aucun changement de l'app n'est nécessaire.
-- ═══════════════════════════════════════════════════════════

create table private.paywall_testers (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  note     text check (char_length(note) <= 200)
);
alter table private.paywall_testers enable row level security;
revoke all on table private.paywall_testers from public, anon, authenticated, service_role;

-- Verrou vu par un compte : global, ou compte testeur. uid null (appel sans compte) : le verrou global seul.
create function private.access_paywall_on(uid uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select private.access_paywall_on()
      or (uid is not null and exists (select 1 from private.paywall_testers t where t.user_id = uid))
$$;
revoke all on function private.access_paywall_on(uuid) from public, anon, authenticated, service_role;

-- Les fonctions ci-dessous reprennent leur dernier texte (20261116030000_eleves_gratuits.sql pour access_json,
-- 20261029000000_payant_modele_b.sql pour les déclencheurs, 20261030000000_payant_tarifs.sql pour
-- coach_student_limit, 20261117030000_grille_coach.sql pour coach_tier_state) ; seul l'appel du verrou change.

create or replace function private.access_json(uid uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare
  srv_now   timestamptz := now();
  paywall   boolean := private.access_paywall_on(uid);
  e         public.entitlements;
  started   boolean;
  life      boolean;
  gift_at   timestamptz;
  has_gift  boolean;
  paid      timestamptz;
  intro     boolean := false;
  intro_end timestamptz;
  last_end  timestamptz;
  cover     jsonb;
  in_team   boolean;
  st        text;
  until_at  timestamptz;
begin
  if uid is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into e from public.entitlements t where t.user_id = uid;
  started := found;
  life := started and e.gift;
  gift_at := case when started then e.gift_until end;
  has_gift := life or (gift_at is not null and gift_at > srv_now);
  paid := case when started then e.expires_at end;
  select max(least(c.expires_at, coalesce(c.revoked_at, c.expires_at))) into last_end
    from public.entitlement_claims c where c.user_id = uid;
  cover := private.coach_cover(uid);
  in_team := coalesce(cover ->> 'state' in ('active', 'grace'), false);

  if has_gift then st := 'gift';
  elsif paid is not null and paid > srv_now then st := 'active';
  elsif in_team then st := 'coach_team';
  elsif paid is not null or gift_at is not null or last_end is not null then st := 'expired';
  else st := 'none';
  end if;

  if st = 'active' then
    select c.intro_offer, c.expires_at into intro, intro_end
      from public.entitlement_claims c
     where c.user_id = uid and c.revoked_at is null and c.expires_at > srv_now
     order by c.expires_at desc, c.original_transaction_id limit 1;
    intro := coalesce(intro, false);
  end if;

  until_at := case
    when st = 'gift'       then case when life then null else paid end
    when st = 'active'     then paid
    when st = 'coach_team' then (cover ->> 'until')::timestamptz
    when st = 'expired'    then greatest(paid, gift_at, last_end)
  end;

  return jsonb_build_object(
    'status',      st,
    'until',       until_at,
    'paywall_on',  paywall,
    'days_left',   case when st in ('active', 'gift', 'coach_team') and until_at is not null
                        then greatest(ceil(extract(epoch from until_at - srv_now) / 86400)::int, 0) end,
    'can_write',   (not paywall) or st in ('active', 'gift', 'coach_team'),
    'gift',        has_gift,
    'gift_until',  case when life then null else gift_at end,
    'coach_team',  in_team,
    'coach_cover', cover,
    'intro_offer', intro,
    'intro_until', case when intro then intro_end end,
    'server_now',  srv_now
  );
end
$$;

create or replace function private.sessions_paywall() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare
  st      jsonb;
  ended   timestamptz;
  done_ms numeric;
  dur_ms  numeric;
  began   timestamptz;
begin
  if not private.access_paywall_on(new.user_id) then
    return new;
  end if;
  -- L'app corrige et met à la corbeille par upsert (insert … on conflict) : le déclencheur BEFORE
  -- INSERT voit donc aussi ces écritures. Une ligne (user_id, id) déjà là n'est pas une séance
  -- nouvelle : elle passe toujours, et ne consomme jamais de grâce (relecture du 28/10).
  if exists (select 1 from public.sessions s where s.user_id = new.user_id and s.id = new.id) then
    return new;
  end if;
  insert into public.entitlements (user_id, status) values (new.user_id, 'none') on conflict (user_id) do nothing;
  st := private.access_json(new.user_id);
  if (st ->> 'can_write')::boolean then
    return new;
  end if;
  -- Grâce de fin de séance (en-tête, point 5)
  ended := (st ->> 'until')::timestamptz;
  if st ->> 'status' = 'expired' and ended is not null and now() <= ended + interval '24 hours' then
    done_ms := case when jsonb_typeof(new.data -> 'date') = 'number' then (new.data ->> 'date')::numeric end;
    dur_ms  := case when jsonb_typeof(new.data -> 'duration') = 'number' then greatest((new.data ->> 'duration')::numeric, 0) else 0 end;
    if done_ms is not null and done_ms - dur_ms between 0 and 1e14 then
      began := to_timestamp((done_ms - dur_ms) / 1000);
      -- Plusieurs envois en parallèle : un seul compte à la fois, sinon tous verraient « moins de 2 »
      perform pg_advisory_xact_lock(hashtextextended('session_grace:' || new.user_id::text, 0));
      -- Test d'existence REFAIT sous le verrou : deux upserts simultanés de la MÊME séance ne
      -- consomment qu'une grâce (le second voit la ligne écrite par le premier)
      if exists (select 1 from public.sessions s where s.user_id = new.user_id and s.id = new.id) then
        return new;
      end if;
      if began <= ended and began >= ended - interval '12 hours'
         and (select count(*) from private.social_rate r
               where r.user_id = new.user_id and r.action = 'session_grace' and r.at > ended) < 2 then
        insert into private.social_rate (user_id, action) values (new.user_id, 'session_grace');
        return new;
      end if;
    end if;
  end if;
  raise exception 'paywall_locked' using errcode = 'P0001';
end
$$;

create or replace function private.sessions_paywall_update() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if not private.access_paywall_on(new.user_id) then
    return new;
  end if;
  if new.id is not distinct from old.id
     and not (old.deleted_at is not null and new.deleted_at is null)
     and (new.deleted_at is not null or (new.data -> 'date') is not distinct from (old.data -> 'date')) then
    return new;
  end if;
  if (private.access_json(new.user_id) ->> 'can_write')::boolean then
    return new;
  end if;
  raise exception 'paywall_locked' using errcode = 'P0001';
end
$$;

create or replace function private.coach_student_limit(uid uuid) returns int
  language sql stable security definer set search_path = '' as
$$
  select case
    when not private.is_coach(uid) then 0
    when not private.access_paywall_on(uid) then greatest(coalesce(private.coach_paid_limit(uid), 0), 50)
    else coalesce(private.coach_paid_limit(uid), 0)
  end
$$;

create or replace function public.coach_tier_state() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare
  me   uuid := (select auth.uid());
  lim  int;
  paid int;
  n    int;
  prod text;
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  lim  := private.coach_student_limit(me);
  paid := private.coach_paid_limit(me);
  n    := (select count(*)::int from public.coach_links l where l.coach_id = me);
  select c.product_id into prod from public.entitlement_claims c
   where c.user_id = me and c.revoked_at is null and c.expires_at > now()
     and private.coach_product_limit(c.product_id) is not null
   order by private.coach_product_limit(c.product_id) desc, c.expires_at desc limit 1;
  return jsonb_build_object(
    'is_coach',     private.is_coach(me),
    'paywall_on',   private.access_paywall_on(me),
    'product_id',   prod,
    'limit',        lim,
    'students',     n,
    'full',         private.is_coach(me) and n >= lim,
    'uncovered',    case when not private.is_coach(me) then 0 else greatest(n - coalesce(paid, 0), 0) end,
    'next_product', case
                      when paid is null then 'com.mdlf.training.coach10.monthly'
                      when paid < 25 then 'com.mdlf.training.coach20.monthly'
                      when paid < 50 then 'com.mdlf.training.coach30.monthly'
                      when paid < 100 then 'com.mdlf.training.coachmax.monthly'
                    end,
    'contact',      private.is_coach(me) and n >= 100 and coalesce(paid, 0) >= 100);
end
$$;

-- create or replace garde les droits : on les repose quand même, comme les migrations d'origine
revoke all on function private.access_json(uuid) from public, anon, authenticated, service_role;
revoke all on function private.sessions_paywall() from public, anon, authenticated, service_role;
revoke all on function private.sessions_paywall_update() from public, anon, authenticated, service_role;
revoke all on function private.coach_student_limit(uuid) from public, anon, authenticated, service_role;
revoke all on function public.coach_tier_state() from public, anon, authenticated;
grant execute on function public.coach_tier_state() to authenticated;
