-- Retour arrière de 20261202010000_alerte_mail.sql (alerte par e-mail à Maxence, docs/ALERTE_MAIL.md).
-- Retire le déclencheur d'error_reports, les deux fonctions de la fonction Edge et le journal des envois du jour.
-- Les lignes d'error_reports restent. À faire aussi à la main, hors du dépôt : supprimer la fonction Edge alerte-admin,
-- ses secrets (ADMIN_ALERT_SECRET, ADMIN_ALERT_EMAIL) et le secret du coffre :
--   delete from vault.secrets where name = 'admin_alert_secret';
-- Rejouable.
drop trigger if exists error_reports_admin_alert on public.error_reports;
drop function if exists private.admin_alert_notify();
drop function if exists public.srv_admin_alert_release(text);
drop function if exists public.srv_admin_alert_claim(text);
drop function if exists private.admin_alert_day();
drop table if exists private.admin_alert_sent;
