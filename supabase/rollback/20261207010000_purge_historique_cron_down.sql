-- Retour arrière de 20261207010000_purge_historique_cron.sql (purge de l'historique des tâches pg_cron).
-- Retire la tâche pg_cron « purge-historique-cron » et private.cron_history_purge. Les exécutions déjà effacées de
-- cron.job_run_details ne reviennent pas (simple historique, rien d'autre n'en dépend) ; la table regrossit ensuite
-- sans limite, comme avant. Rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('purge-historique-cron');
  end if;
exception when others then null;   -- tâche déjà retirée
end
$cron$;
drop function if exists private.cron_history_purge(interval);
