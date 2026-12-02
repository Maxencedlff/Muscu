-- ═══════════════════════════════════════════════════════════
--  Retour arrière de supabase/migrations/20261204030000_passage_coach.sql (à lancer à la main, dans l'éditeur SQL,
--  sur décision de Maxence). Pas dans migrations/ : Supabase ne l'applique jamais de lui-même.
--
--  Avant : rien à faire côté app (une app à jour sur ce serveur cache « Arrêter d'être coach » : coach_step_down
--  répond PGRST202 ; l'adieu n'est plus lu).
--  Effet : les adieux (public.coach_farewells) et le journal des départs sont SUPPRIMÉS ; un élève encore dans ses
--  7 jours d'offre après le départ de son coach la perd tout de suite (verrou allumé seulement). Les liens déjà
--  supprimés par un départ ne reviennent pas. private.coach_cover reprend le texte de 20261116030000_eleves_gratuits.sql.
--  Ordre : AVANT le retour arrière de 20261204020000_annuaire_coachs.sql.
-- ═══════════════════════════════════════════════════════════

begin;

drop function public.student_farewell_seen();
drop function public.student_farewell();
drop function public.coach_step_down();
drop function private.coach_role_off(uuid);
drop function private.coach_active_product(uuid);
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
    return null;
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
revoke all on function private.coach_cover(uuid) from public, anon, authenticated, service_role;
drop table private.coach_stepdowns;
drop table public.coach_farewells;

commit;
