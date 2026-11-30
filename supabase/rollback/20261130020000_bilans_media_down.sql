-- ═══════════════════════════════════════════════════════════
--  Retour arrière de supabase/migrations/20261130020000_bilans_media.sql (à lancer à la main, dans l'éditeur SQL,
--  seulement si Maxence décide de retirer la vidéo et le vocal des bilans). Pas dans migrations/ : Supabase ne
--  l'applique jamais de lui-même.
--
--  Avant :
--  1. Revenir à une version de l'app et du site qui n'appellent plus ces fonctions (une app plus récente sur ce
--     serveur ne montre simplement plus « Ajouter une vidéo » ni « Ajouter un vocal » : PGRST202).
--  2. Vider le compartiment checkin-media par l'API Storage : tableau de bord (Storage › checkin-media › tout
--     sélectionner › Supprimer), ou la fonction coach-photos-purge après avoir effacé les lignes. Ce fichier refuse de
--     tourner (exception, rien ne change) tant qu'il reste un fichier dans le compartiment.
--  3. coach-photos-purge et delete-account peuvent rester : elles ignorent un compartiment ou une fonction absents
--     (chaque compartiment est traité à part).
--
--  Effet : les fichiers joints aux bilans (public.checkin_media, ce qui sert à les déchiffrer), les avis de suppression
--  par le coach (public.checkin_media_removed) et leur file de purge
--  sont SUPPRIMÉS, avec l'interrupteur app_config « checkin_media_on », le compartiment vide, ses trois politiques et
--  le schéma checkin_media_rls. Les lignes « checkin_media » du journal private.social_rate sont retirées. Rien n'est
--  mis de côté (données de santé). Photos de bilan, clés des coachs et bilans intacts.
--
--  Ordre : indépendant des autres retours arrière. Il passe aussi après ceux des bilans (20261125010000) et des photos de
--  bilan (20261107000000) : ses liens vers eux sont des déclencheurs, retirés avec leurs tables. Dans l'ordre normal
--  (le plus récent d'abord), il passe avant eux.
-- ═══════════════════════════════════════════════════════════

begin;

do $$
begin
  if exists (select 1 from storage.objects o where o.bucket_id = 'checkin-media') then
    raise exception 'Il reste des fichiers dans checkin-media : vide-le d''abord par l''API Storage (en-tête de ce fichier)';
  end if;
end
$$;

drop policy checkin_media_insert on storage.objects;
drop policy checkin_media_select on storage.objects;
drop policy checkin_media_delete on storage.objects;

drop function public.srv_checkin_media_purge_claim(int);
drop function public.srv_checkin_media_purge_done(text[]);
drop function public.coach_media_hide(uuid);
drop function public.coach_checkin_media(uuid);
drop function public.student_media_remove(uuid);
drop function public.student_media_commit(uuid);
drop function public.student_media_prepare(uuid, uuid, text, text, int, text, text);
drop function public.student_media_state();

drop function checkin_media_rls.can_upload(text);
drop function checkin_media_rls.can_read(text);
drop schema checkin_media_rls;

-- Déclencheurs posés sur les tables des bilans et des clés (absentes si leur retour arrière est déjà passé)
do $$ begin
  if to_regclass('public.coach_checkin_requests') is not null then
    drop trigger if exists checkin_media_request_gone on public.coach_checkin_requests;
  end if;
  if to_regclass('public.coach_photo_keys') is not null then
    drop trigger if exists checkin_media_key_gone on public.coach_photo_keys;
  end if;
end $$;
drop function private.checkin_media_request_gone();
drop function private.checkin_media_key_gone();
drop table public.checkin_media;   -- son déclencheur part avec elle
drop table public.checkin_media_removed;
drop table private.checkin_media_trash;
drop function private.checkin_media_trashed();
drop function private.checkin_media_path(uuid, uuid);
drop function private.checkin_media_limits();
drop function private.checkin_media_on();
delete from public.app_config c where c.key = 'checkin_media_on';

-- Compartiment vide (vérifié plus haut) : verrou de Supabase levé pour cette seule transaction
set local storage.allow_delete_query = 'true';
delete from storage.buckets b where b.id = 'checkin-media';

delete from private.social_rate r where r.action = 'checkin_media';

commit;
