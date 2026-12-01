-- Retour arrière de 20261203010000_revue_apple.sql (comptes de démo de l'examen d'Apple). Rejouable.
-- Les comptes Auth de démo ne sont pas supprimés ici (supprimer_compte_revue : ~/.local/share/mdlf/demo).
drop function if exists public.review_signin_check(text, text);
drop table if exists private.review_access_log;
drop table if exists private.review_access;
delete from public.app_config where key = 'review_login_on';
