-- Retour arrière de 20261204010000_questions_dev.sql (questions aux développeurs, liens des réseaux de MDLF).
-- EFFACE les questions reçues (public.dev_questions) et la ligne app_config.social_links : la page « Suivre MDLF »
-- disparaît de l'app, « Poser une question » répond « indisponible ». Rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('purge-questions-dev');
  end if;
exception when others then null;   -- tâche déjà retirée
end
$cron$;
drop policy if exists app_config_anon_social_links on public.app_config;
delete from public.app_config where key = 'social_links';
drop table if exists public.dev_questions;
drop function if exists private.dev_question_before_insert();
drop function if exists private.dev_questions_purge();
