-- ═══════════════════════════════════════════════════════════
--  PROPOSITION, NON APPLIQUÉE (09/12/2026, docs/COACH_FICHE_ELEVE.md, panel des coachs) : à relire et à valider avant
--  de la copier dans supabase/migrations/ avec un numéro. Rien ne l'appelle encore côté app ou site.
--
--  But : sur la liste « Mes élèves » (site et app), signaler une douleur notée par l'élève cette semaine, sans ouvrir sa
--  fiche. coach_progress() ne renvoie pas les notes des séances ; les lire pour 40 élèves voudrait 40 appels
--  coach_student_sessions. Cette fonction rend, pour tous mes élèves en un appel, les notes de leurs séances des 7
--  derniers jours (texte coupé à 300 caractères, séances non effacées, même règle de lien coach-élève que
--  coach_progress) ; le repérage de la douleur reste dans l'app (painInNotes, js/data/session-review.js).
--  Vie privée : les notes de séance sont déjà lues par le coach (coach_student_sessions) ; rien de nouveau n'est montré,
--  seulement plus tôt. Une séance masquée (hidden) au social reste visible du coach, comme aujourd'hui.
--  Retour arrière : drop function public.coach_week_notes();
-- ═══════════════════════════════════════════════════════════
create or replace function public.coach_week_notes() returns jsonb
  language sql stable security definer set search_path = '' as
$$
  with me as (
    select u.id, (extract(epoch from now() - interval '7 days') * 1000)::bigint as from_at
    from (select (select auth.uid()) as id) u
    where private.is_coach(u.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object('student_id', y.user_id, 'session_id', y.id, 'at', y.done_at,
                                               'notes', left(y.data ->> 'notes', 300))
                            order by y.done_at desc), '[]'::jsonb)
  from me
  join public.coach_links l on l.coach_id = me.id
  join public.sessions y on y.user_id = l.student_id
  where y.deleted_at is null and y.done_at is not null and y.done_at >= me.from_at
    and jsonb_typeof(y.data -> 'notes') = 'string' and length(trim(y.data ->> 'notes')) > 0
$$;
revoke all on function public.coach_week_notes() from public, anon;
grant execute on function public.coach_week_notes() to authenticated;
