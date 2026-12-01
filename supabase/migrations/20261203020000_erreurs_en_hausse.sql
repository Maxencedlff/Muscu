-- Alerte « les erreurs de l'app grimpent » (docs/SURVEILLANCE.md), par e-mail à Maxence avec la chaîne alerte-admin
-- (docs/ALERTE_MAIL.md). PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence ; alerte-admin doit être redéployée
-- avec (nom ErreursEnHausse dans alert-policy.js), sinon elle refuse le nom (400) et rien ne part.
--
-- Toutes les 15 minutes (pg_cron), private.error_spike_check() :
--  1. additionne les occurrences (hits) de toutes les erreurs de l'app dans error_reports (build « serveur » exclue) et
--     la compare au total du passage précédent (private.error_spike_state) : la différence = occurrences des
--     15 dernières minutes. Les lignes purgées après 90 jours ne peuvent que la réduire : jamais de fausse alerte ;
--  2. au-delà de 50 occurrences (seuil de départ, à revoir après deux semaines de vrais chiffres), appelle alerte-admin
--     DIRECTEMENT par pg_net, avec le secret du coffre (admin_alert_secret) comme le déclencheur error_reports_admin_alert.
--     Pas de ligne dans error_reports : pendant une vraie avalanche, sa limite de 200 erreurs nouvelles par heure la
--     refuserait et l'alerte ne partirait jamais ;
--  3. au plus un e-mail par heure : srv_admin_alert_claim('ErreursEnHausse') ne rend le jeton qu'une heure après le
--     dernier envoi (heure glissante, colonne mail_at), et la tâche n'appelle même pas la fonction avant.
-- Chiffres de l'e-mail : occurrences des 15 minutes, erreurs nouvelles des 15 minutes, version la plus touchée. Aucune
-- donnée d'élève (ni compte, ni message d'erreur, ni appareil).
-- Les autres alertes gardent leur jeton du jour (private.admin_alert_sent) : srv_admin_alert_claim et
-- srv_admin_alert_release reprennent le texte de 20261202010000_alerte_mail.sql, avec ErreursEnHausse en plus.
-- Retour arrière : supabase/rollback/20261203020000_erreurs_en_hausse_down.sql.

create table private.error_spike_state (
  id boolean primary key default true check (id),   -- une seule ligne
  hits_total bigint not null,
  checked_at timestamptz not null,
  last_hits integer not null default 0,
  last_new integer not null default 0,
  last_build text,
  mail_at timestamptz
);
revoke all on table private.error_spike_state from public, anon, authenticated, service_role;

create function private.error_spike_check() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  threshold constant integer := 50;
  st private.error_spike_state;
  total bigint;
  delta bigint := 0;
  fresh integer;
  top text;
  called boolean := false;
  secret text;
begin
  select coalesce(sum(e.hits), 0) into total from public.error_reports e where e.build <> 'serveur';
  select count(*) into fresh from public.error_reports e
    where e.build <> 'serveur' and e.first_at > now() - interval '15 minutes';
  select e.build into top from public.error_reports e
    where e.build <> 'serveur' and e.last_at > now() - interval '15 minutes'
    group by e.build order by sum(e.hits) desc, e.build limit 1;
  select * into st from private.error_spike_state for update;
  if found then
    delta := greatest(total - st.hits_total, 0);
    update private.error_spike_state set hits_total = total, checked_at = now(),
      last_hits = least(delta, 2147483647)::integer, last_new = fresh, last_build = top;
  else
    insert into private.error_spike_state (hits_total, checked_at, last_new, last_build) values (total, now(), fresh, top);
  end if;

  if delta > threshold and (st.mail_at is null or st.mail_at <= now() - interval '1 hour') then
    begin
      select d.decrypted_secret into secret from vault.decrypted_secrets d where d.name = 'admin_alert_secret' limit 1;
      if coalesce(secret, '') <> '' then
        perform net.http_post(
          url := 'https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/alerte-admin',
          body := jsonb_build_object('name', 'ErreursEnHausse'),
          headers := jsonb_build_object('content-type', 'application/json', 'x-alerte-secret', secret),
          timeout_milliseconds := 10000);
        called := true;
      end if;
    exception when others then
      called := false;   -- coffre ou pg_net absents, file pleine : le prochain passage réessaiera
    end;
  end if;
  return jsonb_build_object('hits_15m', delta, 'new_15m', fresh, 'top_build', top, 'called', called);
end
$$;
revoke all on function private.error_spike_check() from public, anon, authenticated, service_role;

-- Jeton : du jour pour les alertes de 20261202010000, de l'heure glissante pour ErreursEnHausse
create or replace function public.srv_admin_alert_claim(p_name text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_name is null or p_name not in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'ErreursEnHausse') then
    raise exception 'name' using errcode = 'P0001';
  end if;
  if p_name = 'ErreursEnHausse' then
    update private.error_spike_state s set mail_at = now()
      where s.mail_at is null or s.mail_at <= now() - interval '1 hour'
      returning jsonb_build_object('claimed', true, 'hits_15m', s.last_hits, 'new_15m', s.last_new, 'top_build', s.last_build)
      into out;
    return coalesce(out, jsonb_build_object('claimed', false));
  end if;
  insert into private.admin_alert_sent (name, day) values (p_name, private.admin_alert_day()) on conflict do nothing;
  if not found then return jsonb_build_object('claimed', false); end if;
  out := jsonb_build_object('claimed', true);
  if p_name like 'Storage%' or p_name = 'AlerteEssai' then
    out := out || jsonb_build_object('used_bytes', (select coalesce(sum((o.metadata->>'size')::bigint), 0)
      from storage.objects o where o.metadata->>'size' ~ '^[0-9]{1,15}$'));
  end if;
  if p_name like 'Visio%' then
    begin
      out := out || jsonb_build_object('used_gb', private.visio_relay_used_gb(),
                                       'cap_gb', (select u.cap_gb from private.visio_turn_usage u limit 1));
    exception when others then null;   -- visio démontée : l'e-mail part sans chiffres
    end;
  end if;
  return out;
end
$$;

-- Envoi raté : le jeton est rendu (ErreursEnHausse : seulement celui pris dans les 5 dernières minutes)
create or replace function public.srv_admin_alert_release(p_name text) returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  if p_name = 'ErreursEnHausse' then
    update private.error_spike_state s set mail_at = null where s.mail_at > now() - interval '5 minutes';
    return;
  end if;
  delete from private.admin_alert_sent s where s.name = p_name and s.day = private.admin_alert_day();
end
$$;

-- Toutes les 15 minutes, décalé de 7 minutes (pas en même temps que bilans-coach-envoi). Sans l'extension (Postgres
-- local des tests), la fonction s'appelle à la main. cron.schedule avec un nom remplace la tâche du même nom : rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('erreurs-en-hausse', '7,22,37,52 * * * *', $job$select private.error_spike_check()$job$);
  end if;
end
$cron$;
