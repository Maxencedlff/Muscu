-- Retour arrière de 20261206051500_bilan_reponse_envoyee.sql : public.coach_checkin_review reprend son texte de
-- 20261125010000_bilans_coach.sql (un brouillon sur une réponse déjà envoyée en remplace de nouveau le texte). Aucune
-- donnée touchée ; droits gardés (create or replace). Rejouable. Le site coach reste compatible : sans already_sent, il
-- se comporte comme avant.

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
  insert into public.coach_checkin_reviews as w (request_id, coach_id, reply, score, reviewed_at, sent_at)
    values (rq.id, me, t, coach_checkin_review.score, now(), case when go then now() end)
    on conflict (request_id) do update
      set reply = excluded.reply, score = excluded.score, reviewed_at = excluded.reviewed_at,
          sent_at = case when go then now() else w.sent_at end
    returning * into v;
  return jsonb_build_object('reply', v.reply, 'score', v.score, 'reviewed_at', v.reviewed_at, 'sent', v.sent_at is not null);
end
$$;
