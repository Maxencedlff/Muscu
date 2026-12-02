-- Retour arrière de 20261205010000_defis_officiels.sql (défi du mois, docs/DEFIS_MOIS.md). À lancer APRÈS celui de
-- 20261205020000_defis_officiels_2027.sql. EFFACE les défis du mois et toutes les participations (cumuls, classement,
-- badges) ; les lignes de private.social_rate des actions defi_* partent avec leur purge habituelle (24 h). L'app
-- n'affiche plus la carte « Défi du mois » (fonction absente : rien à l'écran) ; les défis locaux rejoints restent des
-- défis ordinaires sur l'iPhone. Rejouable.
drop function if exists public.defi_mois_state();
drop function if exists public.defi_mois_join(text, boolean);
drop function if exists public.defi_mois_progress(text, int);
drop function if exists public.defi_mois_board(text, boolean);
drop function if exists public.defi_mois_leave(text);
drop function if exists public.defi_mois_report(text, text, text);
drop function if exists public.defi_mois_block(text, text);
drop trigger if exists user_profiles_defi_mois_social_off on public.user_profiles;
drop function if exists private.defi_mois_social_off();
drop function if exists private.defi_mois_block_on(uuid, text, text, date);
drop function if exists private.defi_mois_report_on(uuid, text, text, text, date);
drop function if exists private.defi_mois_board_user(uuid, date, text);
drop function if exists private.defi_mois_leave_on(uuid, text, date);
drop function if exists private.defi_mois_board_on(uuid, text, boolean, date);
drop function if exists private.defi_mois_progress_on(uuid, text, int, date);
drop function if exists private.defi_mois_join_on(uuid, text, boolean, date);
drop function if exists private.defi_mois_state_on(uuid, date);
drop table if exists public.defis_officiels_participants;
drop function if exists private.defi_mois_open(text, date, int);
drop function if exists private.defi_mois_json(public.defis_officiels);
drop function if exists private.defi_mois_since(timestamptz, date, date);
drop table if exists public.defis_officiels;
drop function if exists private.defi_mois_days(date);
drop function if exists private.defi_mois_month(text);
drop function if exists private.defi_mois_today();
delete from private.social_rate where action in ('defi_state', 'defi_join', 'defi_progress', 'defi_board', 'defi_leave');
