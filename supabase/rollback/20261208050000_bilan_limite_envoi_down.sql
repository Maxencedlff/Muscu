-- Retour arrière de 20261208050000_bilan_limite_envoi.sql : public.coach_checkin_send_now reprend son texte de
-- 20261125010000_bilans_coach.sql (chaque appel compte de nouveau dans les 30 envois des 24 heures, même sans rien
-- envoyer). Aucune donnée touchée ; droits gardés (create or replace). Rejouable.

create or replace function public.coach_checkin_send_now(template uuid, students uuid[]) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := private.checkin_coach();
  st uuid;
  sent int := 0;
begin
  if not exists (select 1 from public.coach_checkin_templates t where t.id = coach_checkin_send_now.template and t.coach_id = me) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(me, 'checkin_send', 30, interval '24 hours');
  for st in
    select z.u from (select u, min(o) as o from unnest(coalesce(coach_checkin_send_now.students, '{}'::uuid[])) with ordinality a(u, o)
                     where u is not null group by u order by min(o) limit 500) z
    order by z.o
  loop
    continue when not private.checkin_my_student(me, st);
    if private.checkin_open(me, st, coach_checkin_send_now.template, null, now(), 48, null,
                            (now() at time zone 'Europe/Paris')::date) is not null then
      sent := sent + 1;
    end if;
  end loop;
  return jsonb_build_object('sent', sent);
end
$$;
