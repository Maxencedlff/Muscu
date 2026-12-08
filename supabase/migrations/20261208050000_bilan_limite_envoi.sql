-- ═══════════════════════════════════════════════════════════
--  Bilans à la demande : un envoi qui n'ouvre aucune demande ne compte plus dans la limite (relecture du coach de l'app,
--  08/12/2026). ÉCRITE, PAS APPLIQUÉE : attend le feu vert de Maxence, après 20261125010000_bilans_coach.sql. Retour
--  arrière : supabase/rollback/20261208050000_bilan_limite_envoi_down.sql. Tests : tests/sql/bilan_limite_envoi_test.sql
--  et tests/sql/bilan_limite_envoi_rollback_test.sh.
--
--  Avant : coach_checkin_send_now comptait chaque appel dans les 30 envois des 24 heures (private.rate_limit_window),
--  même quand le bilan était déjà à remplir chez l'élève (sent = 0, rien d'envoyé) ; un coach qui retouchait
--  « Envoyer un bilan » épuisait sa limite sans rien envoyer.
--  Maintenant : même contrôle de la limite (30 par 24 h glissantes, même verrou et même table private.social_rate),
--  mais l'appel n'est compté que s'il a ouvert au moins une demande. Tout le reste est le texte de
--  20261125010000_bilans_coach.sql, à l'identique. Droits gardés (create or replace). Aucune table ni donnée touchée.
-- ═══════════════════════════════════════════════════════════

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
  -- Limite de private.rate_limit_window(me, 'checkin_send', 30, '24 hours'), sans compter l'appel tout de suite
  perform pg_advisory_xact_lock(hashtextextended('social_rate:checkin_send:' || me::text, 0));
  delete from private.social_rate r where r.user_id = me and r.action = 'checkin_send' and r.at < now() - interval '24 hours';
  if (select count(*) from private.social_rate r
      where r.user_id = me and r.action = 'checkin_send' and r.at >= now() - interval '24 hours') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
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
  -- Compté seulement si quelque chose est parti (bilan déjà à remplir chez chacun : rien)
  if sent > 0 then
    insert into private.social_rate (user_id, action) values (me, 'checkin_send');
  end if;
  return jsonb_build_object('sent', sent);
end
$$;
