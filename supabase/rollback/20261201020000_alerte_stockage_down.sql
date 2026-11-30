-- Retour arrière de 20261201020000_alerte_stockage.sql (garde du stockage sur le plan gratuit, docs/BILANS_MEDIA.md).
-- Retire la tâche pg_cron et ses deux fonctions. Rien n'est effacé : les lignes StorageQuota* d'error_reports restent
-- (purgées à 90 jours) et checkin_media_on garde sa valeur (s'il a été coupé par la garde, le rallumer à la main).
-- Rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('garde-stockage-quotidienne');
  end if;
exception when others then null;   -- tâche déjà retirée
end
$cron$;
drop function if exists private.storage_quota_check();
drop function if exists private.storage_quota_alert(text, text);
