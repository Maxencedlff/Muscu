-- ═══════════════════════════════════════════════════════════
--  Retour arrière de supabase/migrations/20261204010000_verification_coachs.sql (à lancer à la main, dans
--  l'éditeur SQL, sur décision de Maxence). Pas dans migrations/ : Supabase ne l'applique jamais de lui-même.
--
--  Avant : rien à faire côté app (le site du coach cache l'écran de vérification quand admin_coach_queue répond
--  PGRST202) ; la fonction Edge coach-request-alert d'avant ignore le mode { decision }.
--  Effet : la liste des administrateurs, le journal des décisions et la date d'envoi des e-mails de décision sont
--  SUPPRIMÉS. Les demandes et leurs décisions (public.coach_requests) restent ; on revalide dans l'éditeur SQL.
--  Ordre : indépendant (aucune autre migration ne s'appuie sur celle-ci).
-- ═══════════════════════════════════════════════════════════

begin;

drop function public.srv_coach_decision_release(uuid);
drop function public.srv_coach_decision_claim(uuid, uuid);
drop function public.admin_coach_decide(uuid, text, text);
drop function public.admin_coach_queue();
drop function private.eaps_url(text);
drop trigger coach_requests_mail_reset on public.coach_requests;
drop function private.coach_request_mail_reset();
drop function private.require_admin();
drop function private.is_admin(uuid);
alter table public.coach_requests drop column decision_mailed_at;
drop table private.admin_log;
drop table private.admins;
delete from private.social_rate r where r.action = 'admin_decide';

commit;
