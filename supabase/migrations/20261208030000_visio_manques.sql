-- ═══════════════════════════════════════════════════════════
--  Visio : les appels manqués restent visibles (chasse aux erreurs du 07/12/2026, erreur 9). ÉCRITE, PAS APPLIQUÉE :
--  attend le feu vert de Maxence, après 20261201010000_visio.sql. Retour arrière :
--  supabase/rollback/20261208030000_visio_manques_down.sql. Tests : tests/sql/visio_manques_test.sql et
--  tests/sql/visio_manques_rollback_test.sh.
--
--  public.visio_list renvoie en plus, avec state = 'missed', les appels immédiats dont je suis l'appelé et qui n'ont
--  jamais été décrochés (answered_at null) : sonnerie de plus de 45 s sans réponse (private.visio_state = 'missed'), ou
--  appel fini pendant qu'il sonnait (state 'ended' : l'appelant a raccroché, ou a rappelé). Créés depuis moins de 24 h,
--  5 au plus, lien valable. Un appel refusé (declined) n'est pas manqué. private.visio_state n'est pas touché.
--  Une app d'avant ignore cet état (cleanVisioCall l'accepte, aucun écran ne s'en sert).
-- ═══════════════════════════════════════════════════════════

create or replace function public.visio_list() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'visio_list', 1200, interval '1 hour');
  return jsonb_build_object('calls', coalesce((
    select jsonb_agg(x.j order by x.starts_at, x.created_at) from (
      select private.visio_json(c, me) as j, c.starts_at, c.created_at
      from public.visio_calls c
      where me in (c.student_id, c.coach_id) and private.visio_pair_ok(c.student_id, c.coach_id)
        and (private.visio_state(c) in ('ringing', 'live', 'proposed', 'accepted')
             or (c.kind = 'scheduled' and private.visio_state(c) in ('declined', 'cancelled') and c.starts_at > now()))
      union all
      -- Appels manqués (07/12) : appels immédiats dont je suis l'appelé, jamais décrochés, de moins de 24 h, 5 au plus
      (select private.visio_json(c, me) || jsonb_build_object('state', 'missed'), c.starts_at, c.created_at
       from public.visio_calls c
       where me in (c.student_id, c.coach_id) and private.visio_pair_ok(c.student_id, c.coach_id)
         and c.kind = 'instant' and (me = c.coach_id) <> c.by_coach and c.answered_at is null
         and c.created_at > now() - interval '24 hours'
         and (private.visio_state(c) = 'missed' or c.state = 'ended')
       order by c.created_at desc limit 5)
    ) x
  ), '[]'::jsonb));
end
$$;
