-- ═══════════════════════════════════════════════════════════
--  Signalement envoyé deux fois : une seule ligne et un seul e-mail (scripts bugs SB-277, 07/12/2026).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Retour arrière :
--  supabase/rollback/20261207030000_signalement_doublon_down.sql.
--
--  Avant : la fonction Edge report insère à chaque appel. Un réessai après un délai dépassé (le serveur avait déjà
--  écrit) ou un deuxième toucher sur « Signaler » créait deux lignes dans public.reports et deux e-mails à
--  contact@mdlf.app (tests/deno/idempotence.test.ts, « BUG CONNU »).
--  Après : le même signalement (même auteur, même compte visé, même type, même référence, même motif, mêmes détails)
--  refait moins de 10 minutes après le premier est refusé par le déclencheur avec l'erreur 'duplicate' (P0001). Le verrou par
--  auteur, déjà pris, range les appels simultanés l'un après l'autre : le second voit le premier. La fonction Edge
--  report répond alors { ok: true, duplicate: true }, sans second e-mail (elle retente seulement l'alerte de la
--  ligne d'origine si elle n'était pas partie). Un second envoi avec des détails ajoutés est un autre signalement. Les signalements de commentaires ne sont pas
--  touchés (référence comment_reports:<id> unique, déjà dédoublonnés par comment_reports_once).
--  Ordre : publier d'abord la fonction Edge report (elle sait lire 'duplicate'), puis cette migration ; dans l'autre
--  ordre, le second envoi d'un doublon répond 500 (le premier est enregistré). Mêmes droits (create or replace).
-- ═══════════════════════════════════════════════════════════

create or replace function private.report_before_insert() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  perform pg_advisory_xact_lock(hashtextextended('report:' || new.reporter_id::text, 0));
  if exists (select 1 from public.reports r
             where r.reporter_id = new.reporter_id and r.target_user = new.target_user and r.kind = new.kind
               and r.target_ref is not distinct from new.target_ref and r.reason = new.reason
               and r.details is not distinct from new.details
               and r.created_at > now() - interval '10 minutes') then
    raise exception 'duplicate' using errcode = 'P0001';
  end if;
  if (select count(*) from public.reports r
      where r.reporter_id = new.reporter_id and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  new.created_at := now();
  new.notified_at := null;
  new.target_username := (select p.username from public.user_profiles p where p.user_id = new.target_user);
  delete from public.reports r where r.created_at < now() - interval '12 months';
  return new;
end
$$;
