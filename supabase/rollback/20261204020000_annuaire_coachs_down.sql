-- ═══════════════════════════════════════════════════════════
--  Retour arrière de supabase/migrations/20261204020000_annuaire_coachs.sql (à lancer à la main, dans l'éditeur
--  SQL, sur décision de Maxence). Pas dans migrations/ : Supabase ne l'applique jamais de lui-même.
--
--  Avant : rien à faire côté app (une app à jour sur ce serveur cache « Trouver un coach », l'annuaire et les
--  demandes : les RPC répondent PGRST202).
--  Effet : les fiches de l'annuaire et les demandes pour rejoindre (en attente ou refusées) sont SUPPRIMÉES. Les liens
--  coach-élève créés par une demande acceptée restent (ce sont des liens comme les autres). Les signalements faits
--  depuis l'annuaire restent dans public.reports (target_ref = 'coach_directory').
--  Ordre : APRÈS le retour arrière de 20261204030000_passage_coach.sql s'il est appliqué (il efface la fiche et les
--  demandes d'un coach qui arrête), indépendant sinon.
-- ═══════════════════════════════════════════════════════════

begin;

drop trigger blocks_drop_coach_asks on public.blocks;
drop trigger coach_links_drop_asks on public.coach_links;
drop function private.block_drop_asks();
drop function private.coach_link_drop_asks();
drop function public.coach_join_answer(uuid, boolean);
drop function public.coach_join_inbox();
drop function public.coach_join_cancel();
drop function public.coach_join_ask(uuid, boolean);
drop function public.student_join_state();
drop function public.coach_directory_card(uuid, boolean);
drop function public.coach_directory_search(text, text, text, boolean, boolean, int);
drop function public.coach_directory_set(boolean, text, boolean, text[], int);
drop function public.coach_directory_me();
drop function private.student_ask_json(uuid);
drop function private.coach_dir_me_json(uuid);
drop function private.coach_dir_card(uuid, uuid);
drop function private.coach_dir_visible(uuid, uuid);
drop function private.coach_dir_open(uuid);
drop function private.coach_dir_limit(uuid);
drop function private.coach_dir_badge(uuid, uuid);
drop table public.coach_join_requests;
drop table public.coach_directory;
drop function private.dir_norm(text);
drop function private.coach_specialties();
delete from private.social_rate r where r.action in ('coach_directory', 'coach_dir_search', 'coach_join_ask');

commit;
