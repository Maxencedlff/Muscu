-- Vérifications de 20261207010000_purge_historique_cron.sql (lancées par tests/sql/run.sh) : la purge efface les
-- exécutions pg_cron finies depuis plus de 7 jours (ou commencées depuis plus de 7 jours sans fin), garde les autres,
-- refuse de tout effacer, et aucun rôle de l'API ne peut l'appeler. pg_cron n'existe pas sur le Postgres local : sa
-- table est imitée (mêmes colonnes utiles) dans une transaction annulée à la fin, rien ne reste pour les autres tests.
\set ON_ERROR_STOP 1
begin;
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then return; end if;
  create schema if not exists cron;
  create table cron.job_run_details (runid bigserial primary key, jobid bigint, status text, start_time timestamptz, end_time timestamptz);
end
$$;
insert into cron.job_run_details (jobid, status, start_time, end_time) values
  (900001, 'succeeded', now() - interval '30 days', now() - interval '30 days' + interval '1 second'),   -- vieille : effacée
  (900001, 'succeeded', now() - interval '8 days', now() - interval '8 days'),                         -- vieille : effacée
  (900001, 'failed', now() - interval '9 days', null),                                                 -- sans fin, vieille : effacée
  (900001, 'succeeded', now() - interval '6 days', now() - interval '6 days'),                         -- récente : gardée
  (900001, 'running', now() - interval '1 minute', null);                                              -- en cours : gardée

do $$
declare n bigint; left_ bigint;
begin
  if has_function_privilege('anon', 'private.cron_history_purge(interval)', 'execute')
    or has_function_privilege('authenticated', 'private.cron_history_purge(interval)', 'execute')
    or has_function_privilege('service_role', 'private.cron_history_purge(interval)', 'execute') then
    raise 'cron_history_purge : exécutable par un rôle de l''API';
  end if;
  n := private.cron_history_purge();
  if n <> 3 then raise 'cron_history_purge : % lignes effacées, 3 attendues', n; end if;
  select count(*) into left_ from cron.job_run_details where jobid = 900001;
  if left_ <> 2 then raise 'cron_history_purge : % lignes restantes, 2 attendues', left_; end if;
  begin
    perform private.cron_history_purge(interval '1 hour');
    raise 'cron_history_purge : garde d''un jour absente';
  exception when raise_exception then
    if sqlerrm not like 'cron_history_purge : garder%' then raise; end if;
  end;
end
$$;
rollback;
