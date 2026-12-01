-- Vérifications de 20261203020000_erreurs_en_hausse.sql (alerte « les erreurs de l'app grimpent », docs/SURVEILLANCE.md),
-- lancées par tests/sql/run.sh. Postgres local jetable ; tout se passe dans une transaction annulée à la fin. pg_net et
-- le coffre (vault) n'existent pas ici : de faux net.http_post et vault.decrypted_secrets notent les appels.
begin;

-- ── Droits : la tâche planifiée seule lance le contrôle, la fonction Edge seule prend le jeton ──
do $$
begin
  if has_function_privilege('anon', 'private.error_spike_check()', 'execute') then raise 'anon lance le contrôle'; end if;
  if has_function_privilege('authenticated', 'private.error_spike_check()', 'execute') then raise 'un compte lance le contrôle'; end if;
  if has_function_privilege('service_role', 'private.error_spike_check()', 'execute') then raise 'service_role lance le contrôle'; end if;
  if has_table_privilege('service_role', 'private.error_spike_state', 'select') then raise 'état lisible'; end if;
  if has_table_privilege('authenticated', 'private.error_spike_state', 'select') then raise 'état lisible par un compte'; end if;
  if has_function_privilege('authenticated', 'public.srv_admin_alert_claim(text)', 'execute') then raise 'un compte prend un jeton'; end if;
  if not has_function_privilege('service_role', 'public.srv_admin_alert_claim(text)', 'execute') then raise 'service_role sans jeton'; end if;
  if not has_function_privilege('service_role', 'public.srv_admin_alert_release(text)', 'execute') then raise 'service_role sans retour du jeton'; end if;
end $$;

-- Faux pg_net et faux coffre
create schema if not exists net;
create table net.calls (url text, body jsonb, headers jsonb, timeout_milliseconds int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language plpgsql as
$$ begin
  if exists (select 1 from net.calls n where n.url = 'panne') then raise 'pg_net en panne'; end if;
  insert into net.calls values (url, body, headers, timeout_milliseconds); return 1;
end $$;
create schema if not exists vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

delete from public.error_reports;
delete from private.error_spike_state;

-- Une erreur de l'app (message sans chiffre, comme l'exige la table), puis n occurrences de plus
create function pg_temp.err(p_build text default '2026.12.03-abc1234') returns bigint language sql as
$$ insert into public.error_reports (kind, name, message, frames, build, platform)
   values ('error', 'TypeError', 'essai ' || translate(md5(random()::text), '0123456789', 'ghijklmnop'), '[]'::jsonb, p_build, 'ios')
   returning id $$;
create function pg_temp.more(p_id bigint, n int) returns void language sql as
$$ update public.error_reports set hits = hits + n, last_at = now() where id = p_id $$;
create function pg_temp.spike() returns jsonb language sql as $$ select private.error_spike_check() $$;
create table pg_temp.ids (k text primary key, id bigint);

-- ── Premier passage : état noté, rien d'appelé même avec des erreurs déjà là ──
insert into pg_temp.ids values ('a', pg_temp.err());
select pg_temp.more((select id from pg_temp.ids where k = 'a'), 99);
do $$
declare r jsonb := pg_temp.spike();
begin
  if (r->>'hits_15m')::int <> 0 or (r->>'called')::boolean then raise 'premier passage : %', r; end if;
  if (select hits_total from private.error_spike_state) <> 100 then raise 'total : %', (select hits_total from private.error_spike_state); end if;
end $$;

-- ── Coffre sans secret : au-delà du seuil, aucun appel ──
select pg_temp.more((select id from pg_temp.ids where k = 'a'), 60);
do $$
declare r jsonb := pg_temp.spike();
begin
  if (r->>'hits_15m')::int <> 60 or (r->>'called')::boolean then raise 'sans secret : %', r; end if;
  if exists (select 1 from net.calls) then raise 'appel sans secret'; end if;
end $$;

insert into vault.decrypted_secrets values ('admin_alert_secret', 'faux-secret-hausse-sql');   -- faux, pour les tests

-- ── 50 occurrences : seuil non dépassé ; les alertes du serveur ne comptent pas ──
select pg_temp.more((select id from pg_temp.ids where k = 'a'), 50);
insert into public.error_reports (kind, name, message, frames, build, platform)
  values ('error', 'GardeEssai', 'garde: essai', '[]'::jsonb, 'serveur', 'web');   -- nom hors du déclencheur d'alerte-admin
update public.error_reports set hits = 500 where build = 'serveur';
do $$
declare r jsonb := pg_temp.spike();
begin
  if (r->>'hits_15m')::int <> 50 or (r->>'called')::boolean then raise 'seuil : %', r; end if;
  if exists (select 1 from net.calls) then raise 'appel au seuil'; end if;
end $$;

-- ── 51 occurrences (dont une erreur nouvelle sur une autre version) : un appel, nom seul dans le corps ──
insert into pg_temp.ids values ('b', pg_temp.err('2026.12.03-def5678'));
select pg_temp.more((select id from pg_temp.ids where k = 'b'), 49);
select pg_temp.more((select id from pg_temp.ids where k = 'a'), 1);
do $$
declare r jsonb := pg_temp.spike(); c record;
begin
  if (r->>'hits_15m')::int <> 51 or not (r->>'called')::boolean then raise 'au-delà du seuil : %', r; end if;
  if (r->>'new_15m')::int <> 2 then raise 'erreurs nouvelles : %', r; end if;
  if r->>'top_build' <> '2026.12.03-abc1234' then raise 'version la plus touchée : %', r; end if;
  if (select count(*) from net.calls) <> 1 then raise 'appels : %', (select json_agg(n) from net.calls n); end if;
  select * into c from net.calls;
  if c.url <> 'https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/alerte-admin' then raise 'adresse : %', c.url; end if;
  if c.body <> '{"name": "ErreursEnHausse"}'::jsonb then raise 'corps : %', c.body; end if;
  if c.headers->>'x-alerte-secret' <> 'faux-secret-hausse-sql' then raise 'secret absent de l''en-tête'; end if;
end $$;

-- ── Jeton : un par heure glissante, avec les chiffres du passage, rendu après un envoi raté ──
do $$
declare r jsonb;
begin
  r := public.srv_admin_alert_claim('ErreursEnHausse');
  if r <> '{"claimed": true, "hits_15m": 51, "new_15m": 2, "top_build": "2026.12.03-abc1234"}'::jsonb then raise 'premier jeton : %', r; end if;
  r := public.srv_admin_alert_claim('ErreursEnHausse');
  if r <> '{"claimed": false}'::jsonb then raise 'second jeton dans l''heure : %', r; end if;
  perform public.srv_admin_alert_release('ErreursEnHausse');
  r := public.srv_admin_alert_claim('ErreursEnHausse');
  if not (r->>'claimed')::boolean then raise 'jeton non rendu : %', r; end if;
  -- Les autres alertes gardent leur jeton du jour, indépendant
  r := public.srv_admin_alert_claim('StorageQuotaNear');
  if not (r->>'claimed')::boolean or not (r ? 'used_bytes') then raise 'jeton du stockage : %', r; end if;
  r := public.srv_admin_alert_claim('StorageQuotaNear');
  if (r->>'claimed')::boolean then raise 'stockage : deux jetons le même jour'; end if;
end $$;

-- ── E-mail parti il y a moins d'une heure : la tâche n'appelle plus ──
delete from net.calls;
select pg_temp.more((select id from pg_temp.ids where k = 'a'), 200);
do $$
declare r jsonb := pg_temp.spike();
begin
  if (r->>'hits_15m')::int <> 200 or (r->>'called')::boolean then raise 'dans l''heure : %', r; end if;
  if exists (select 1 from net.calls) then raise 'deuxième e-mail dans l''heure'; end if;
end $$;

-- ── Une heure plus tard : de nouveau un appel et un jeton ; un retour arrivé tard ne rend pas un vieux jeton ──
update private.error_spike_state set mail_at = now() - interval '61 minutes';
select pg_temp.more((select id from pg_temp.ids where k = 'a'), 80);
do $$
declare r jsonb := pg_temp.spike();
begin
  if not (r->>'called')::boolean or (select count(*) from net.calls) <> 1 then raise 'une heure après : %', r; end if;
  if not (public.srv_admin_alert_claim('ErreursEnHausse')->>'claimed')::boolean then raise 'jeton une heure après'; end if;
  update private.error_spike_state set mail_at = now() - interval '10 minutes';
  perform public.srv_admin_alert_release('ErreursEnHausse');
  if (select mail_at from private.error_spike_state) is null then raise 'vieux jeton rendu'; end if;
end $$;

-- ── Lignes purgées : le total baisse, jamais de différence négative ni d'alerte ──
delete from net.calls;
update private.error_spike_state set mail_at = null;
delete from public.error_reports where id = (select id from pg_temp.ids where k = 'a');
do $$
declare r jsonb := pg_temp.spike();
begin
  if (r->>'hits_15m')::int <> 0 or (r->>'called')::boolean then raise 'après purge : %', r; end if;
end $$;

-- ── pg_net en panne : le contrôle ne casse pas, le passage suivant réessaiera ──
insert into net.calls (url) values ('panne');
select pg_temp.more((select id from pg_temp.ids where k = 'b'), 90);
do $$
declare r jsonb := pg_temp.spike();
begin
  if (r->>'called')::boolean or (r->>'hits_15m')::int <> 90 then raise 'pg_net en panne : %', r; end if;
end $$;

-- ── Nom inconnu toujours refusé ──
do $$
begin
  perform public.srv_admin_alert_claim('ErreursEnBaisse');
  raise 'nom inconnu accepté';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'name' then raise; end if;
end $$;

rollback;
