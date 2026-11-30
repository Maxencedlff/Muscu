-- Vérifications de 20261201020000_alerte_stockage.sql (garde du stockage sur le plan gratuit, docs/BILANS_MEDIA.md),
-- lancées par tests/sql/run.sh. Postgres local jetable ; tout se passe dans une transaction annulée à la fin.
begin;

create function pg_temp.serr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.serr(text) to authenticated, anon, service_role;

-- ── Droits : personne d'autre que l'administrateur et la tâche pg_cron ──
do $$
begin
  if has_function_privilege('anon', 'private.storage_quota_check()', 'execute') then raise 'anon lance la garde'; end if;
  if has_function_privilege('authenticated', 'private.storage_quota_check()', 'execute') then raise 'un compte lance la garde'; end if;
  if has_function_privilege('service_role', 'private.storage_quota_check()', 'execute') then raise 'service_role lance la garde'; end if;
  if has_function_privilege('authenticated', 'private.storage_quota_alert(text, text)', 'execute') then raise 'un compte écrit une alerte'; end if;
end $$;

-- Point de départ : interrupteur allumé (comme après l'allumage par Maxence), aucun fichier, aucune alerte
-- (ligne créée si besoin : la garde ne dépend que de app_config, même bilans-media démonté seul)
insert into public.app_config (key, value) values ('checkin_media_on', 'true'::jsonb) on conflict (key) do update set value = 'true'::jsonb;
delete from public.error_reports where build = 'serveur';
set local storage.allow_delete_query = 'true';
delete from storage.objects;
insert into storage.buckets (id, name) values ('garde-test', 'garde-test') on conflict do nothing;

create function pg_temp.files(n int, each_bytes bigint) returns void language sql as
$$ insert into storage.objects (bucket_id, name, metadata)
   select 'garde-test', 'f/' || gen_random_uuid(), jsonb_build_object('size', each_bytes, 'mimetype', 'application/octet-stream')
   from generate_series(1, n) $$;

-- ── Sous 700 Mo : rien ──
select pg_temp.files(6, 100000000);                           -- 600 Mo
insert into storage.objects (bucket_id, name, metadata) values ('garde-test', 'sans-taille', '{}'), ('garde-test', 'taille-folle', '{"size":"12abc"}');
do $$
declare r jsonb := private.storage_quota_check();
begin
  if (r->>'used_bytes')::bigint <> 600000000 then raise 'somme : % (les tailles absentes ou illisibles sont ignorées)', r; end if;
  if (r->>'near')::boolean or (r->>'alerted')::boolean then raise 'alerte sous 700 Mo : %', r; end if;
  if exists (select 1 from public.error_reports where build = 'serveur') then raise 'ligne écrite sous 700 Mo'; end if;
end $$;

-- ── 700 Mo : StorageQuotaNear, une seule fois par jour, interrupteur intact ──
select pg_temp.files(1, 150000000);                           -- 750 Mo
do $$
declare r jsonb := private.storage_quota_check(); e record;
begin
  if not (r->>'near')::boolean or (r->>'full')::boolean or not (r->>'alerted')::boolean then raise 'au-delà de 700 Mo : %', r; end if;
  select * into e from public.error_reports where build = 'serveur';
  if e.name <> 'StorageQuotaNear' or e.kind <> 'error' or e.platform <> 'web' or e.frames <> '[]'::jsonb then raise 'ligne : %', row_to_json(e); end if;
  if e.message ~ '[0-9@]' then raise 'message avec un chiffre'; end if;
  if (select value from public.app_config where key = 'checkin_media_on') <> 'true'::jsonb then raise 'coupé à 750 Mo'; end if;
  r := private.storage_quota_check();
  if (r->>'alerted')::boolean then raise 'seconde alerte le même jour'; end if;
  if (select count(*) from public.error_reports where build = 'serveur') <> 1 or (select hits from public.error_reports where build = 'serveur') <> 1 then
    raise 'seconde ligne ou compteur le même jour';
  end if;
  -- Le lendemain (ligne vieille de 21 h) : une nouvelle alerte
  update public.error_reports set last_at = now() - interval '21 hours', first_at = now() - interval '21 hours' where build = 'serveur';
  r := private.storage_quota_check();
  if not (r->>'alerted')::boolean then raise 'pas d''alerte le lendemain'; end if;
end $$;

-- ── 950 Mo : checkin_media_on coupé, StorageQuotaFull, photos de bilan non touchées ──
select pg_temp.files(1, 210000000);                           -- 960 Mo
do $$
declare r jsonb := private.storage_quota_check();
begin
  if not (r->>'full')::boolean or not (r->>'switched_off')::boolean or not (r->>'alerted')::boolean then raise 'au-delà de 950 Mo : %', r; end if;
  if (select value from public.app_config where key = 'checkin_media_on') <> 'false'::jsonb then raise 'interrupteur pas coupé'; end if;
  if not exists (select 1 from public.error_reports where name = 'StorageQuotaFull' and build = 'serveur' and message !~ '[0-9@]') then raise 'pas de StorageQuotaFull'; end if;
  if exists (select 1 from public.app_config where key like '%photo%' and value = 'false'::jsonb and updated_at > now() - interval '1 minute') then raise 'un réglage des photos touché'; end if;
  r := private.storage_quota_check();
  if (r->>'switched_off')::boolean or (r->>'alerted')::boolean then raise 'deuxième passage : ni coupure ni alerte attendues : %', r; end if;
  if (select count(*) from public.error_reports where name = 'StorageQuotaFull') <> 1 then raise 'StorageQuotaFull en double'; end if;
end $$;

-- ── La coupure ne dépend pas de l'alerte : limite globale d'error_reports atteinte ──
update public.app_config set value = 'true'::jsonb where key = 'checkin_media_on';
delete from public.error_reports;
insert into public.error_reports (kind, name, message, frames, build, platform)
  select 'error', 'Bourrage', 'message ' || chr(97 + (g % 26)) || chr(97 + (g / 26 % 26)) || chr(97 + (g / 676)), '[]', 'b', 'ios' from generate_series(0, 199) g;
do $$
declare r jsonb := private.storage_quota_check();
begin
  if not (r->>'switched_off')::boolean then raise 'coupure absente quand l''alerte est refusée : %', r; end if;
  if (r->>'alerted')::boolean then raise 'alerte comptée malgré la limite'; end if;
  if (select value from public.app_config where key = 'checkin_media_on') <> 'false'::jsonb then raise 'interrupteur pas coupé'; end if;
end $$;

rollback;
