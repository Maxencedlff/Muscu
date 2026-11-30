-- Garde du stockage sur le plan gratuit de Supabase (1 Go de fichiers), pour la vidéo et le vocal des bilans
-- (docs/BILANS_MEDIA.md, « Plan gratuit : garde du stockage »). PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence.
--
-- Chaque nuit (03:41 UTC, pg_cron), private.storage_quota_check() additionne la taille de tous les fichiers du
-- projet (storage.objects, metadata->>'size' : photos de profil, photos de bilan, vidéos et vocaux, tous compartiments) :
--  - au-delà de 700 Mo : une ligne « StorageQuotaNear » dans error_reports (au plus une par jour) ;
--  - au-delà de 950 Mo : l'interrupteur checkin_media_on passe à false tout seul (plus de nouvelle vidéo ni de nouveau
--    vocal, ce qui garde la place des photos de bilan) et une ligne « StorageQuotaFull » est ajoutée (au plus une par jour).
-- Mo et Go comptés en puissances de 10 (700 000 000 et 950 000 000 octets) : la garde se déclenche avant la limite
-- de Supabase, quelle que soit son unité. La ligne d'error_reports ne porte AUCUNE donnée d'élève (ni compte, ni fichier,
-- ni taille exacte) : le type dans `name`, une phrase fixe dans `message` (les chiffres y sont refusés par la table),
-- build « serveur », plateforme « web », comme private.visio_alert (20261201010000_visio.sql).
-- La migration ne rallume jamais checkin_media_on : Maxence l'allume lui-même (éditeur SQL), et le rallume de même après
-- un passage au plan Pro ou un ménage.
-- Retour arrière : supabase/rollback/20261201020000_alerte_stockage_down.sql.

create function private.storage_quota_alert(p_name text, p_message text) returns boolean
  language plpgsql security definer set search_path = '' as
$$
begin
  -- Au plus une ligne par jour et par type (20 h : la tâche de la veille ne bloque pas celle du jour)
  if exists (select 1 from public.error_reports e where e.name = p_name and e.build = 'serveur'
             and e.last_at > now() - interval '20 hours') then
    return false;
  end if;
  insert into public.error_reports (kind, name, message, frames, build, platform)
    values ('error', p_name, p_message, '[]'::jsonb, 'serveur', 'web');
  return true;
exception when others then
  return false;   -- limite globale de 200 erreurs par heure atteinte : la coupure ne doit pas en dépendre
end
$$;

create function private.storage_quota_check() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  near constant bigint := 700000000;
  full_at constant bigint := 950000000;
  used bigint;
  switched boolean := false;
  alerted boolean := false;
begin
  select coalesce(sum((o.metadata->>'size')::bigint), 0) into used
    from storage.objects o where o.metadata->>'size' ~ '^[0-9]{1,15}$';
  if used >= full_at then
    -- La coupure d'abord, dans tous les cas : l'alerte peut échouer sans la défaire
    update public.app_config set value = 'false'::jsonb, updated_at = now()
      where key = 'checkin_media_on' and value is distinct from 'false'::jsonb;
    switched := found;
    alerted := private.storage_quota_alert('StorageQuotaFull',
      'storage: plus de neuf cent cinquante Mo sur le Go du plan gratuit, videos et vocaux des bilans coupes (checkin_media_on), photos gardees');
  elsif used >= near then
    alerted := private.storage_quota_alert('StorageQuotaNear',
      'storage: plus de sept cents Mo sur le Go du plan gratuit, passer au plan Pro ou faire de la place');
  end if;
  return jsonb_build_object('used_bytes', used, 'near', used >= near, 'full', used >= full_at,
                            'switched_off', switched, 'alerted', alerted);
end
$$;

revoke all on function private.storage_quota_alert(text, text), private.storage_quota_check() from public, anon, authenticated, service_role;

-- Tâche quotidienne (03:41 UTC) avec pg_cron, disponible sur Supabase. Sans l'extension (Postgres local des tests),
-- la fonction s'appelle à la main. cron.schedule avec un nom remplace la tâche du même nom : rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('garde-stockage-quotidienne', '41 3 * * *', $job$select private.storage_quota_check()$job$);
  end if;
end
$cron$;
