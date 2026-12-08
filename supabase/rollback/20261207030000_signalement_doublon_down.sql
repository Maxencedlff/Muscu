-- Retour arrière de 20261207030000_signalement_doublon.sql : private.report_before_insert reprend son texte de
-- 20261026050000_social.sql (le même signalement envoyé deux fois redonne deux lignes et deux e-mails). Aucune donnée
-- touchée ; droits gardés (create or replace). Rejouable. La fonction Edge report peut rester telle quelle : sans
-- l'erreur 'duplicate', elle se comporte comme avant.

create or replace function private.report_before_insert() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  perform pg_advisory_xact_lock(hashtextextended('report:' || new.reporter_id::text, 0));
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
