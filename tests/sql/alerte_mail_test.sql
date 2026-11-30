-- Vérifications de 20261202010000_alerte_mail.sql (alerte par e-mail à Maxence, docs/ALERTE_MAIL.md), lancées par
-- tests/sql/run.sh. Postgres local jetable ; tout se passe dans une transaction annulée à la fin. pg_net et le coffre
-- (vault) n'existent pas ici : de faux net.http_post et vault.decrypted_secrets notent les appels.
begin;

-- ── Droits : la fonction Edge (service_role) seulement ──
do $$
begin
  if has_function_privilege('anon', 'public.srv_admin_alert_claim(text)', 'execute') then raise 'anon prend un jeton'; end if;
  if has_function_privilege('authenticated', 'public.srv_admin_alert_claim(text)', 'execute') then raise 'un compte prend un jeton'; end if;
  if has_function_privilege('authenticated', 'public.srv_admin_alert_release(text)', 'execute') then raise 'un compte rend un jeton'; end if;
  if not has_function_privilege('service_role', 'public.srv_admin_alert_claim(text)', 'execute') then raise 'service_role sans jeton'; end if;
  if has_function_privilege('service_role', 'private.admin_alert_notify()', 'execute') then raise 'service_role lance le déclencheur'; end if;
  if has_table_privilege('service_role', 'private.admin_alert_sent', 'select') then raise 'journal lisible'; end if;
end $$;

-- Faux pg_net et faux coffre
create schema if not exists net;
create table net.calls (url text, body jsonb, headers jsonb, timeout_milliseconds int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language plpgsql as
$$ begin
  if body->>'name' = 'VisioQuotaTurn' and exists (select 1 from net.calls n where n.url = 'panne') then raise 'pg_net en panne'; end if;
  insert into net.calls values (url, body, headers, timeout_milliseconds); return 1;
end $$;
create schema if not exists vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

delete from public.error_reports where build = 'serveur';
delete from private.admin_alert_sent;
set local storage.allow_delete_query = 'true';
delete from storage.objects;
insert into storage.buckets (id, name) values ('alerte-test', 'alerte-test') on conflict do nothing;
insert into storage.objects (bucket_id, name, metadata) values
  ('alerte-test', 'a', '{"size": 700000000}'), ('alerte-test', 'b', '{"size": 20000000}'), ('alerte-test', 'c', '{"size": "x"}');

create function pg_temp.alert(p_name text, p_build text default 'serveur') returns void language sql as
$$ insert into public.error_reports (kind, name, message, frames, build, platform)
   values ('error', p_name, 'essai ' || p_name || ' ' || translate(md5(random()::text), '0123456789', 'ghijklmnop'), '[]'::jsonb, p_build, 'web') $$;

-- ── Coffre sans secret : alerte écrite, aucun appel ──
select pg_temp.alert('StorageQuotaNear');
do $$
begin
  if not exists (select 1 from public.error_reports where name = 'StorageQuotaNear') then raise 'alerte non écrite'; end if;
  if exists (select 1 from net.calls) then raise 'appel sans secret'; end if;
end $$;

-- ── Avec le secret : un appel par alerte importante, nom seul dans le corps ──
insert into vault.decrypted_secrets values ('admin_alert_secret', 'faux-secret-alerte-sql');   -- faux, pour les tests
select pg_temp.alert('VisioQuotaTurnNear');
select pg_temp.alert('TypeError');                       -- autre nom : rien
select pg_temp.alert('StorageQuotaFull', 'v1.2.3');      -- pas le serveur : rien
do $$
declare c record;
begin
  if (select count(*) from net.calls) <> 1 then raise 'appels : %', (select json_agg(n) from net.calls n); end if;
  select * into c from net.calls;
  if c.url <> 'https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/alerte-admin' then raise 'adresse : %', c.url; end if;
  if c.body <> '{"name": "VisioQuotaTurnNear"}'::jsonb then raise 'corps : %', c.body; end if;
  if c.headers->>'x-alerte-secret' <> 'faux-secret-alerte-sql' then raise 'secret absent de l''en-tête'; end if;
end $$;

-- ── Jeton du jour : un par nom et par jour, chiffres du moment, rendu après un envoi raté ──
do $$
declare r jsonb;
begin
  r := public.srv_admin_alert_claim('StorageQuotaNear');
  if r <> '{"claimed": true, "used_bytes": 720000000}'::jsonb then raise 'premier jeton : %', r; end if;
  r := public.srv_admin_alert_claim('StorageQuotaNear');
  if r <> '{"claimed": false}'::jsonb then raise 'second jeton le même jour : %', r; end if;
  r := public.srv_admin_alert_claim('StorageQuotaFull');
  if not (r->>'claimed')::boolean then raise 'autre nom bloqué : %', r; end if;
  perform public.srv_admin_alert_release('StorageQuotaNear');
  r := public.srv_admin_alert_claim('StorageQuotaNear');
  if not (r->>'claimed')::boolean then raise 'jeton non rendu : %', r; end if;
  -- Hier ne compte pas
  update private.admin_alert_sent set day = day - 1 where name = 'StorageQuotaNear';
  r := public.srv_admin_alert_claim('StorageQuotaNear');
  if not (r->>'claimed')::boolean then raise 'jeton d''hier bloque aujourd''hui'; end if;
  r := public.srv_admin_alert_claim('VisioQuotaTurnNear');
  if not (r->>'claimed')::boolean or not (r ? 'used_gb') or (r->>'cap_gb')::numeric <> 700 then raise 'jeton visio : %', r; end if;
  begin
    perform public.srv_admin_alert_claim('TypeError');
    raise 'nom inconnu accepté';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'name' then raise; end if;
  end;
end $$;

-- ── Déjà envoyé aujourd'hui : le déclencheur n'appelle plus ──
delete from net.calls;
select pg_temp.alert('VisioQuotaTurnNear');
do $$ begin if exists (select 1 from net.calls) then raise 'appel alors que l''e-mail du jour est parti'; end if; end $$;

-- ── pg_net en panne : l'alerte est quand même écrite ──
insert into net.calls (url) values ('panne');
select pg_temp.alert('VisioQuotaTurn');
do $$
begin
  if not exists (select 1 from public.error_reports where name = 'VisioQuotaTurn') then raise 'alerte perdue avec pg_net en panne'; end if;
end $$;

-- ── Chaîne réelle : la garde du stockage déclenche l'appel ──
delete from net.calls; delete from private.admin_alert_sent; delete from public.error_reports where build = 'serveur';
do $$
declare r jsonb := private.storage_quota_check();
begin
  if not (r->>'alerted')::boolean then raise 'garde : %', r; end if;
  if (select body->>'name' from net.calls) is distinct from 'StorageQuotaNear' then raise 'garde sans appel'; end if;
end $$;

rollback;
