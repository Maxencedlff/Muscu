-- ═══════════════════════════════════════════════════════════
--  Passage d'élève à coach et de coach à pratiquant (02/12/2026, demande de Maxence). Contrat : docs/COACHS_V2.md,
--  « 3. Passage d'élève à coach, et l'inverse ». ÉCRITE, PAS APPLIQUÉE EN PRODUCTION (feu vert de Maxence attendu).
--  À appliquer après toutes les migrations précédentes du dépôt, 20261204020000_annuaire_coachs.sql comprise.
--  Retour arrière : supabase/rollback/20261204030000_passage_coach_down.sql.
--
--  ÉLÈVE → COACH : rien à changer au serveur. Le rôle s'ajoute au compte (user_profiles.coach_at) : séances,
--  programmes, progrès et le lien avec son propre coach restent (un compte peut être coach et élève, deux
--  conversations séparées : docs/COACH_V1.md). Avec le verrou payant allumé, un coach validé sans abonnement coach
--  a 0 place (private.coach_student_limit) et l'app l'invite à s'abonner ; verrou éteint, 50 places. Sa propre offre
--  d'élève (son coach le couvre) ne change pas.
--
--  COACH → PRATIQUANT (coach_step_down, le coach lui-même, sur confirmation dans l'app) :
--  1. Ses élèves sont PRÉVENUS : une ligne public.coach_farewells par élève (pseudo du coach et date), lue une fois
--     par l'app de l'élève (student_farewell, puis student_farewell_seen) : « max a arrêté le coaching ». Gardée
--     90 jours au plus (effacée au passage).
--  2. Puis DÉTACHÉS PROPREMENT : les liens coach_links sont supprimés, avec tout ce qui en dépend (programmes envoyés
--     pas encore importés, commentaires, messages, partages, photos de bilan, plans : cascades déjà en place, comme
--     quand un élève quitte). Les programmes déjà ajoutés restent chez l'élève. L'attribution du parrainage reste.
--  3. VERROU PAYANT : un élève que l'abonnement du coach couvrait (private.coach_cover : active ou grace) garde son
--     accès 7 jours (private.coach_cover_grace, la règle d'un rôle retiré) : cover_until de sa ligne d'adieu, lu par
--     private.coach_cover quand l'élève n'a plus de coach. Verrou éteint : rien ne change pour personne.
--  4. Côté coach : coach_at retiré ; sa demande du rôle effacée (il pourra en refaire une, vérifiée comme la
--     première) ; ses codes de 7 jours effacés (le code permanent reste, inutilisable tant qu'il n'est pas coach, et
--     revient s'il est validé de nouveau) ; ses élèves retirés (coach_removed) oubliés ; sa fiche de l'annuaire et les
--     demandes reçues effacées ; badge « Carte pro déclarée » effacé s'il était affiché (une carte suspendue ou
--     retirée par l'administrateur reste, pour qu'arrêter ne l'efface pas). Son propre coach, ses séances et ses
--     programmes restent. Son abonnement coach éventuel n'est pas touché (c'est Apple qui le gère) : la réponse le
--     dit à l'app, qui lui propose de le changer.
--  5. Une seule fois : not_coach si le compte n'est plus coach. Le retrait du rôle par l'administrateur
--     (private.revoke_coach) ne change pas : élèves gardés 7 jours en grâce, ajout bloqué.
-- ═══════════════════════════════════════════════════════════

create table public.coach_farewells (
  student_id  uuid primary key references auth.users(id) on delete cascade,
  coach_id    uuid references auth.users(id) on delete cascade,   -- compte du coach supprimé : l'adieu (son pseudo) part avec
  coach_name  text check (char_length(coach_name) <= 40),
  at          timestamptz not null default now(),
  cover_until timestamptz,
  seen_at     timestamptz
);
create index coach_farewells_at on public.coach_farewells (at);
alter table public.coach_farewells enable row level security;
revoke all on public.coach_farewells from public, anon, authenticated, service_role;

-- Journal (administrateur) : qui a arrêté, quand, avec combien d'élèves
create table private.coach_stepdowns (
  id       bigint generated always as identity primary key,
  user_id  uuid references auth.users(id) on delete cascade,
  students int not null,
  at       timestamptz not null default now()
);
revoke all on private.coach_stepdowns from public, anon, authenticated, service_role;

-- ── Offre du coach à un élève : la grâce d'un coach qui a arrêté ──
-- Texte de 20261116030000_eleves_gratuits.sql, sauf l'élève sans coach (premier « if »).
create or replace function private.coach_cover(uid uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare
  g        interval := private.coach_cover_grace();
  coach    uuid;
  since    timestamptz;
  rnk      int;
  role_ok  boolean;
  role_end timestamptz;
  on_now   boolean;
  grace_to timestamptz;
  st       text;
begin
  select l.coach_id, l.created_at into coach, since from public.coach_links l where l.student_id = uid;
  if coach is null then
    -- Coach qui a arrêté (coach_step_down) : son offre court encore jusqu'à cover_until (7 jours), puis plus rien
    return (select jsonb_build_object('state', 'grace', 'until', f.cover_until, 'coach', f.coach_name)
              from public.coach_farewells f where f.student_id = uid and f.cover_until > now());
  end if;
  -- Rang d'arrivée chez ce coach (0 = le premier) : les N premiers sont dans un palier de N élèves
  rnk := (select count(*) from public.coach_links o
           where o.coach_id = coach and (o.created_at, o.student_id) < (since, uid));
  role_ok := private.is_coach(coach);
  if not role_ok then
    select r.decided_at into role_end from public.coach_requests r where r.user_id = coach and r.status = 'revoked';
  end if;
  if role_ok or role_end > now() - g then
    -- Fenêtres (palier, fin) : abonnements coach en cours (fin null) ou finis depuis moins de 7 jours,
    -- anciens paliers quittés depuis moins de 7 jours. Rôle retiré : tout s'arrête 7 jours après.
    with w as (
      select private.coach_product_limit(c.product_id) as lim,
             case when least(c.expires_at, coalesce(c.revoked_at, c.expires_at)) > now() then null
                  else least(c.expires_at, coalesce(c.revoked_at, c.expires_at)) + g end as until_at
        from public.entitlement_claims c
       where c.user_id = coach and private.coach_product_limit(c.product_id) is not null
         and least(c.expires_at, coalesce(c.revoked_at, c.expires_at)) > now() - g
      union all
      select t.old_limit, t.changed_at + g
        from private.coach_tier_log t
       where t.coach_id = coach and t.changed_at > now() - g
    ), v as (
      select case when role_ok then w.until_at else least(coalesce(w.until_at, 'infinity'::timestamptz), role_end + g) end as until_at
        from w where w.lim > rnk
    )
    select coalesce(bool_or(v.until_at is null), false), max(v.until_at) filter (where v.until_at > now())
      into on_now, grace_to from v;
  end if;
  st := case
    when on_now then 'active'
    when grace_to is not null then 'grace'
    when role_ok and private.coach_paid_limit(coach) is not null then 'over_limit'
    else 'ended'
  end;
  return jsonb_build_object(
    'state', st,
    'until', case when st = 'grace' then grace_to end,
    'coach', (select p.username from public.user_profiles p where p.user_id = coach));
end
$$;

-- ── Coach → pratiquant ──────────────────────────────────────

-- Rôle retiré (aucune fonction du schéma public ne touche coach_at : tests/sql/coach_test.sql)
create function private.coach_role_off(uid uuid) returns void
  language sql security definer set search_path = '' as
$$ update public.user_profiles p set coach_at = null where p.user_id = uid $$;

-- Abonnement coach encore en cours chez Apple (aucune fonction du schéma public ne lit les achats :
-- tests/sql/payant_test.sql)
create function private.coach_active_product(uid uuid) returns text
  language sql stable security definer set search_path = '' as
$$
  select c.product_id from public.entitlement_claims c
   where c.user_id = uid and c.revoked_at is null and c.expires_at > now()
     and private.coach_product_limit(c.product_id) is not null
   order by c.expires_at desc limit 1
$$;

-- { students: élèves détachés, coach_product: abonnement coach encore en cours chez Apple (ou null) }
create function public.coach_step_down() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me   uuid := (select auth.uid());
  nm   text;
  n    int;
begin
  if me is null or not private.is_coach(me) then raise exception 'not_coach' using errcode = 'P0001'; end if;
  -- Même verrou que les adhésions (coach_join, coach_join_answer) : aucun élève n'entre pendant le départ
  perform pg_advisory_xact_lock(hashtextextended('coach_team:' || me::text, 0));
  select p.username into nm from public.user_profiles p where p.user_id = me;
  delete from public.coach_farewells f where f.at < now() - interval '90 days';
  -- 1 et 3. Adieu de chaque élève, avec 7 jours d'offre pour ceux que l'abonnement couvrait (lu avant de délier)
  insert into public.coach_farewells as f (student_id, coach_id, coach_name, at, cover_until, seen_at)
    select l.student_id, me, nm, now(),
           case when private.coach_cover(l.student_id) ->> 'state' in ('active', 'grace')
                then greatest(now() + private.coach_cover_grace(), coalesce((private.coach_cover(l.student_id) ->> 'until')::timestamptz, now())) end,
           null
      from public.coach_links l where l.coach_id = me
  on conflict (student_id) do update set coach_id = excluded.coach_id, coach_name = excluded.coach_name, at = excluded.at,
    cover_until = excluded.cover_until, seen_at = null;
  get diagnostics n = row_count;
  -- 2. Liens supprimés (cascades : programmes non importés, commentaires, messages, partages, photos, plans)
  delete from public.coach_links l where l.coach_id = me;
  -- 4. Le reste du rôle
  delete from public.coach_removed r where r.coach_id = me;
  delete from public.coach_invites i where i.coach_id = me and not i.permanent;
  -- Badge (20261117090000_badge_carte_pro.sql, absent si son retour arrière a été lancé seul)
  if to_regclass('public.coach_cards') is not null then
    execute 'delete from public.coach_cards c where c.user_id = $1 and c.status in (''declared'', ''verified'')' using me;
  end if;
  if to_regclass('public.coach_directory') is not null then
    execute 'delete from public.coach_join_requests q where q.coach_id = $1' using me;
    execute 'delete from public.coach_directory d where d.coach_id = $1' using me;
  end if;
  delete from public.coach_requests r where r.user_id = me;
  perform private.coach_role_off(me);
  insert into private.coach_stepdowns (user_id, students) values (me, n);
  return jsonb_build_object('students', n, 'coach_product', private.coach_active_product(me));
end
$$;

-- ── Élève : l'adieu de son ancien coach ─────────────────────

-- { name, at, cover_until } du dernier coach qui a arrêté, pas encore vu (90 jours au plus) ; null sinon.
-- Rien si l'élève a retrouvé ce même coach depuis.
create function public.student_farewell() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  return (select jsonb_build_object('name', f.coach_name, 'at', f.at, 'cover_until', case when f.cover_until > now() then f.cover_until end)
            from public.coach_farewells f
           where f.student_id = me and f.seen_at is null and f.at > now() - interval '90 days'
             and not exists (select 1 from public.coach_links l where l.student_id = me and l.coach_id = f.coach_id));
end
$$;

create function public.student_farewell_seen() returns void
  language sql security definer set search_path = '' as
$$ update public.coach_farewells f set seen_at = now() where f.student_id = (select auth.uid()) and f.seen_at is null $$;

-- ── Droits ──────────────────────────────────────────────────

revoke all on function private.coach_cover(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_role_off(uuid) from public, anon, authenticated, service_role;
revoke all on function private.coach_active_product(uuid) from public, anon, authenticated, service_role;
revoke all on function public.coach_step_down() from public, anon, authenticated, service_role;
revoke all on function public.student_farewell() from public, anon, authenticated, service_role;
revoke all on function public.student_farewell_seen() from public, anon, authenticated, service_role;

grant execute on function public.coach_step_down() to authenticated;
grant execute on function public.student_farewell() to authenticated;
grant execute on function public.student_farewell_seen() to authenticated;

-- Administration (éditeur SQL, lecture seule) :
--   select s.*, p.username from private.coach_stepdowns s left join public.user_profiles p using (user_id) order by s.at desc;
--   select * from public.coach_farewells order by at desc;   -- élèves prévenus, offre de 7 jours (cover_until)
