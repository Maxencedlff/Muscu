-- Retour arrière de 20261206010000_fiche_eleve.sql (fiche profil de l'élève et bilan « Accueil »).
-- EFFACE toutes les fiches (objectifs, blessures, matériel, disponibilités, niveau, NOTES PRIVÉES des coachs), rien
-- n'est mis de côté, et le réglage « envoyé d'office à chaque nouvel élève » de chaque coach. Plus rien n'est envoyé
-- d'office à l'arrivée d'un élève et une réponse ne remplit plus rien. Les modèles « Accueil » créés par la migration et
-- jamais modifiés (même nom, mêmes suivis) sont RETIRÉS ; un modèle Accueil que le coach a modifié reste, comme un modèle
-- ordinaire. Les bilans déjà envoyés RESTENT (ils gardent leur copie du modèle). L'app et le site gardent leur repli
-- (fiche indisponible). Rejouable.
do $$
begin
  if to_regclass('private.coach_welcome') is not null and to_regclass('public.coach_checkin_templates') is not null then
    delete from public.coach_checkin_templates t
      using private.coach_welcome w
      where t.id = w.seeded_template and t.coach_id = w.coach_id and t.name = 'Accueil' and t.items = private.welcome_items();
  end if;
end $$;
drop trigger if exists coach_checkin_requests_profile on public.coach_checkin_requests;
drop trigger if exists coach_links_welcome on public.coach_links;
drop trigger if exists coach_checkin_templates_welcome_gone on public.coach_checkin_templates;
drop function if exists public.coach_student_profile(uuid);
drop function if exists public.coach_student_profile_save(uuid, jsonb, text);
drop function if exists public.student_profile();
drop function if exists public.coach_welcome();
drop function if exists public.coach_welcome_set(uuid);
drop function if exists private.coach_checkin_requests_profile();
drop function if exists private.profile_fill(uuid);
drop function if exists private.profile_empty_answer(text);
drop function if exists private.profile_gear_from(text);
drop function if exists private.profile_days_from(text);
drop function if exists private.coach_links_welcome();
drop function if exists private.welcome_seed(uuid);
drop function if exists private.welcome_items();
drop function if exists private.profile_json(uuid, uuid);
drop function if exists private.profile_notes_ok(text);
drop function if exists private.profile_data_ok(jsonb);
drop function if exists private.profile_text_ok(jsonb, int);
drop function if exists private.profile_gear();
drop function if exists private.coach_checkin_templates_welcome_gone();
drop table if exists public.coach_student_profiles;
drop table if exists private.coach_welcome;
