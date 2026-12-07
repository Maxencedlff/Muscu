-- ═══════════════════════════════════════════════════════════
--  Purge de l'historique des tâches pg_cron (campagne de tests du 07/12/2026).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Indépendante des autres migrations : elle ne touche qu'à
--  l'historique de pg_cron. Retour arrière : supabase/rollback/20261207010000_purge_historique_cron_down.sql.
--
--  pg_cron écrit une ligne par exécution dans cron.job_run_details et ne l'efface jamais. Avec les tâches de chaque
--  minute (push-send, bilans) et de chaque heure, la table faisait 55 000 lignes et 26 Mo sur les 48 de la base le
--  07/12/2026 (plan gratuit : 500 Mo). private.cron_history_purge() efface chaque jour (04:17 UTC, tâche
--  « purge-historique-cron ») les exécutions finies depuis plus de 7 jours ; une exécution sans fin (en cours, ou
--  interrompue) compte à partir de son début. Recommandation de Supabase pour pg_cron.
--  La place libérée est réutilisée par la table (autovacuum) ; pour rendre tout de suite les 26 Mo, lancer une fois à
--  la main, hors transaction, après la première purge : vacuum full cron.job_run_details;
--  Sans l'extension (Postgres local des tests), la fonction existe mais rien n'est planifié.
-- ═══════════════════════════════════════════════════════════

create or replace function private.cron_history_purge(keep interval default interval '7 days') returns bigint
  language plpgsql set search_path = '' as
$$
declare n bigint;
begin
  if keep < interval '1 day' then raise exception 'cron_history_purge : garder au moins un jour'; end if;
  delete from cron.job_run_details d where coalesce(d.end_time, d.start_time) < now() - keep;
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function private.cron_history_purge(interval) from public, anon, authenticated, service_role;

-- Chaque jour (04:17 UTC) avec pg_cron. cron.schedule avec un nom remplace la tâche du même nom : rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-historique-cron', '17 4 * * *', $job$select private.cron_history_purge()$job$);
  end if;
end
$cron$;
