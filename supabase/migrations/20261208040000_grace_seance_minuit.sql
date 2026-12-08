-- ═══════════════════════════════════════════════════════════
--  Grâce de fin d'abonnement : séance passée minuit datée de son début (dates-fix, 08/12/2026, audit m1).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Retour arrière :
--  supabase/rollback/20261208040000_grace_seance_minuit_down.sql.
--
--  Avant : private.sessions_paywall prend le début d'une séance à « date − duration » (date = fin). Depuis le 08/12,
--  l'app date une séance passée minuit de son DÉBUT et met sa fin dans data.endedAt (js/features/summary.js) ; le début
--  calculé était donc trop tôt d'une durée de séance, et une séance commencée peu avant la limite des 12 h pouvait se
--  voir refuser la grâce.
--  Après : si data.endedAt est un nombre plus grand que data.date et au plus 12 h après (SESSION_MAX_MS de l'app), le
--  début est data.date. Sinon, rien ne change (« date − duration »). Seul ce calcul change ; mêmes droits (create or
--  replace, reposés ci-dessous). Aucune donnée touchée. Ordre libre avec l'app : sans endedAt, rien ne change.
--  Et private.session_public (amis, coach) transmet aussi endedAt (nombre, après date, au plus 12 h après) : l'ami et le
--  coach voient « 23:50 → 00:10 » au lieu de l'heure du début seule. Le reste de la fonction est celui de
--  20261129020000_seance_publique_blocs.sql, à l'octet près ; elle s'applique donc après celle-ci.
-- ═══════════════════════════════════════════════════════════

create or replace function private.sessions_paywall() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare
  st      jsonb;
  ended   timestamptz;
  done_ms numeric;
  dur_ms  numeric;
  end_ms  numeric;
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
    end_ms  := case when jsonb_typeof(new.data -> 'endedAt') = 'number' then (new.data ->> 'endedAt')::numeric end;
    -- Séance passée minuit (app du 08/12) : datée de son début, fin dans endedAt (au plus 12 h après, SESSION_MAX_MS)
    if done_ms is not null and end_ms is not null and end_ms > done_ms and end_ms - done_ms <= 43200000 then
      dur_ms := 0;
    end if;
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

revoke all on function private.sessions_paywall() from public, anon, authenticated, service_role;

create or replace function private.session_public(data jsonb) returns jsonb
  language sql immutable set search_path = '' as
$$
  select jsonb_strip_nulls(jsonb_build_object(
    'date',      private.scalar(data -> 'date'),
    'duration',  private.scalar(data -> 'duration'),
    'endedAt',   case when jsonb_typeof(data -> 'endedAt') = 'number' and jsonb_typeof(data -> 'date') = 'number'
                       and (data ->> 'endedAt')::numeric > (data ->> 'date')::numeric
                       and (data ->> 'endedAt')::numeric - (data ->> 'date')::numeric <= 43200000 then data -> 'endedAt' end,
    'programme', private.scalar(data -> 'programme'),
    'category',  private.scalar(data -> 'category'),
    'label',     private.scalar(data -> 'label'),
    'records',   private.session_records(data -> 'records', false),
    'exercises', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name',    case jsonb_typeof(e.v -> 'name') when 'string' then to_jsonb(left(e.v ->> 'name', 200))
                                                    when 'number' then e.v -> 'name' when 'boolean' then e.v -> 'name' end,
        'measure', case jsonb_typeof(e.v -> 'measure') when 'string' then to_jsonb(left(e.v ->> 'measure', 200))
                                                       when 'number' then e.v -> 'measure' when 'boolean' then e.v -> 'measure' end,
        'ss',      case jsonb_typeof(e.v -> 'ss') when 'string' then to_jsonb(left(e.v ->> 'ss', 200))
                                                  when 'number' then e.v -> 'ss' when 'boolean' then e.v -> 'ss' end,
        'grip',    case when jsonb_typeof(e.v -> 'grip') = 'object' then private.exercise_grip(e.v -> 'grip') end,
        'sideFirst', case when e.v -> 'sideFirst' = '"droit"'::jsonb then e.v -> 'sideFirst' end,
        'role',    case when e.v -> 'role' in ('"prefat"', '"warmup"') then e.v -> 'role' end,
        'occ',     case when jsonb_typeof(e.v -> 'occ') = 'number' and (e.v ->> 'occ') ~ '^([2-9]|1[0-9]|20)$' then e.v -> 'occ' end,
        'sets',    coalesce((
          select jsonb_agg(jsonb_build_object(
            'weight', case jsonb_typeof(st.v -> 'weight') when 'string' then to_jsonb(left(st.v ->> 'weight', 200))
                                                          when 'number' then st.v -> 'weight' when 'boolean' then st.v -> 'weight' end,
            'reps',   case jsonb_typeof(st.v -> 'reps') when 'string' then to_jsonb(left(st.v ->> 'reps', 200))
                                                        when 'number' then st.v -> 'reps' when 'boolean' then st.v -> 'reps' end,
            'dist',   case jsonb_typeof(st.v -> 'dist') when 'string' then to_jsonb(left(st.v ->> 'dist', 200))
                                                        when 'number' then st.v -> 'dist' when 'boolean' then st.v -> 'dist' end,
            'warmup', case when st.v -> 'warmup' = 'true'::jsonb then true end,
            'rir',    case when st.v -> 'rir' in ('0', '1', '2', '3', '4') then st.v -> 'rir' end,
            'side2',  private.set_side2(st.v)
          ) || case
                 when st.v -> 'warmup' = 'true'::jsonb then '{}'::jsonb
                 when st.v -> 'tech' in ('"top"', '"backoff"') then jsonb_build_object('tech', st.v -> 'tech')
                 when st.v -> 'tech' in ('"drop"', '"rp"', '"cluster"') then coalesce(private.set_tech(st.v), '{}'::jsonb)
                 else '{}'::jsonb
               end order by st.n)
          from jsonb_array_elements(case when jsonb_typeof(e.v -> 'sets') = 'array' then e.v -> 'sets' else '[]'::jsonb end)
               with ordinality as st(v, n)
          where jsonb_typeof(st.v) = 'object' and st.n <= 100
        ), '[]'::jsonb)
      ) order by e.n)
      from jsonb_array_elements(case when jsonb_typeof(data -> 'exercises') = 'array' then data -> 'exercises' else '[]'::jsonb end)
           with ordinality as e(v, n)
      where jsonb_typeof(e.v) = 'object' and e.n <= 60
    ), '[]'::jsonb)
  ))
$$;
revoke all on function private.session_public(jsonb) from public, anon, authenticated, service_role;
