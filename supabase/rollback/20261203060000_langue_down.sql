-- ═══════════════════════════════════════════════════════════
--  Retour arrière de supabase/migrations/20261203060000_langue.sql (à lancer à la main, dans l'éditeur SQL,
--  seulement si Maxence décide de l'annuler). Pas dans migrations/ : Supabase ne l'applique jamais de lui-même.
--
--  Effet : les langues des comptes sont effacées. L'app à jour reste utilisable : account_set_lang absent est
--  ignoré sans rien afficher ; push-send revient au français pour tous (langs_for_push absent : ignoré). L'e-mail du
--  code n'en dépend pas (il lit les métadonnées du compte, qui restent). Ne dépend d'aucune autre migration,
--  aucune n'en dépend.
-- ═══════════════════════════════════════════════════════════

begin;
drop function if exists public.langs_for_push(bigint[]);
drop function if exists public.account_set_lang(text);
drop table if exists public.account_langs;
commit;
