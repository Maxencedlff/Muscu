-- ═══════════════════════════════════════════════════════════
--  Réponse au bilan déjà envoyée : un brouillon ne la remplace plus (chasse de la nuit du 05/12/2026, site coach).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Retour arrière :
--  supabase/rollback/20261206051500_bilan_reponse_envoyee_down.sql.
--
--  Avant : public.coach_checkin_review(send => false) sur une réponse déjà envoyée gardait sent_at et remplaçait
--  le texte. Un « Brouillon » touché sur une page pas relue (réponse envoyée entre-temps depuis un autre appareil)
--  changeait donc ce que l'élève lit, sans le dire à personne.
--  Après : un brouillon sur une réponse déjà envoyée ne change rien ; la réponse envoyée est rendue telle quelle,
--  avec already_sent = true (le site prévient le coach et relit le bilan). Envoyer (send => true) remplace toujours la
--  réponse, comme avant : c'est un envoi voulu, qui part aussi dans la conversation. Rien d'autre ne change (mêmes
--  erreurs, mêmes droits : create or replace garde les GRANT).
-- ═══════════════════════════════════════════════════════════

-- Retour du coach sur un bilan répondu. reply nettoyé (2 000 caractères : too_long) ; score 1 à 10 ou null
-- (invalid_score) ; send faux : brouillon ; send vrai : l'élève le voit (reply vide : empty_reply), et il reste
-- envoyé ensuite. Brouillon sur une réponse déjà envoyée : rien ne change, already_sent vrai. Pas répondu :
-- not_answered ; pas mon élève, bloqué, ou plus coach : not_found.
create or replace function public.coach_checkin_review(request uuid, reply text, score int, send boolean) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := (select auth.uid());
  rq public.coach_checkin_requests%rowtype;
  t text;
  v public.coach_checkin_reviews%rowtype;
  go boolean := coalesce(coach_checkin_review.send, false);
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  select * into rq from public.coach_checkin_requests x where x.id = coach_checkin_review.request and x.coach_id = me for update;
  if rq.id is null or not private.is_coach(me) or not private.checkin_my_student(me, rq.student_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if rq.answered_at is null then raise exception 'not_answered' using errcode = 'P0001'; end if;
  if char_length(coalesce(coach_checkin_review.reply, '')) > 20000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  t := private.checkin_text(coalesce(coach_checkin_review.reply, ''), 2001);
  if char_length(t) > 2000 then raise exception 'too_long' using errcode = 'P0001'; end if;
  if coach_checkin_review.score is not null and coach_checkin_review.score not between 1 and 10 then
    raise exception 'invalid_score' using errcode = 'P0001';
  end if;
  if go and t = '' then raise exception 'empty_reply' using errcode = 'P0001'; end if;
  -- Brouillon sur une réponse déjà envoyée (autre appareil, page pas relue) : l'élève garde ce qu'il a lu
  if not go then
    select * into v from public.coach_checkin_reviews w where w.request_id = rq.id and w.sent_at is not null;
    if found then
      return jsonb_build_object('reply', v.reply, 'score', v.score, 'reviewed_at', v.reviewed_at, 'sent', true, 'already_sent', true);
    end if;
  end if;
  insert into public.coach_checkin_reviews as w (request_id, coach_id, reply, score, reviewed_at, sent_at)
    values (rq.id, me, t, coach_checkin_review.score, now(), case when go then now() end)
    on conflict (request_id) do update
      set reply = excluded.reply, score = excluded.score, reviewed_at = excluded.reviewed_at,
          sent_at = case when go then now() else w.sent_at end
    returning * into v;
  return jsonb_build_object('reply', v.reply, 'score', v.score, 'reviewed_at', v.reviewed_at, 'sent', v.sent_at is not null);
end
$$;
