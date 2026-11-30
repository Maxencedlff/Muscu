-- Alerte par e-mail à Maxence quand une alerte serveur importante est écrite dans error_reports
-- (docs/ALERTE_MAIL.md). Feu vert de Maxence du 30/11/2026.
--
-- Les quatre alertes qui demandent une action (StorageQuotaNear, StorageQuotaFull : garde du stockage,
-- 20261201020000_alerte_stockage.sql ; VisioQuotaTurnNear, VisioQuotaTurn : relais de la visio, 20261201010000_visio.sql)
-- et AlerteEssai (essai à la main) :
--  1. un déclencheur après insertion sur error_reports (build « serveur » seulement) appelle la fonction Edge
--     alerte-admin par pg_net, avec le secret partagé du coffre (vault, nom admin_alert_secret) dans l'en-tête
--     x-alerte-secret. Le corps ne porte que le nom de l'alerte. Le déclencheur ne bloque jamais l'insertion : coffre,
--     pg_net ou secret absents, il ne fait rien ;
--  2. la fonction prend le jeton du jour par public.srv_admin_alert_claim (au plus un e-mail par nom et par jour de
--     Paris, private.admin_alert_sent), qui rend aussi les chiffres du moment (stockage utilisé, relais du mois),
--     et l'envoie par Resend. Envoi raté : public.srv_admin_alert_release rend le jeton du jour.
-- Aucune donnée d'élève : ni le déclencheur ni la fonction ne lisent autre chose que le nom de l'alerte et des sommes.
-- Le coffre et les secrets de la fonction (ADMIN_ALERT_SECRET, ADMIN_ALERT_EMAIL) se posent hors du dépôt.
-- Retour arrière : supabase/rollback/20261202010000_alerte_mail_down.sql.

create table private.admin_alert_sent (
  name text not null check (name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai')),
  day date not null,
  at timestamptz not null default now(),
  primary key (name, day)
);
revoke all on table private.admin_alert_sent from public, anon, authenticated, service_role;

-- Jour de Paris : « un e-mail par jour » au sens de Maxence
create function private.admin_alert_day() returns date
  language sql stable set search_path = '' as
$$ select (now() at time zone 'Europe/Paris')::date $$;

-- Jeton du jour pour p_name, et les chiffres à mettre dans l'e-mail. { claimed: false } si déjà pris aujourd'hui.
create function public.srv_admin_alert_claim(p_name text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_name is null or p_name not in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai') then
    raise exception 'name' using errcode = 'P0001';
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

-- Envoi raté : le jeton du jour est rendu, la prochaine alerte du même nom pourra partir
create function public.srv_admin_alert_release(p_name text) returns void
  language sql security definer set search_path = '' as
$$ delete from private.admin_alert_sent s where s.name = p_name and s.day = private.admin_alert_day() $$;

revoke all on function private.admin_alert_day(), public.srv_admin_alert_claim(text), public.srv_admin_alert_release(text)
  from public, anon, authenticated, service_role;
grant execute on function public.srv_admin_alert_claim(text), public.srv_admin_alert_release(text) to service_role;

-- Déclencheur : appel de la fonction Edge par pg_net (envoyé après la validation de la transaction)
create function private.admin_alert_notify() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare secret text;
begin
  -- Déjà envoyé aujourd'hui : pas d'appel du tout (VisioQuotaTurnNear peut revenir chaque jour)
  if exists (select 1 from private.admin_alert_sent s where s.name = new.name and s.day = private.admin_alert_day()) then
    return null;
  end if;
  select d.decrypted_secret into secret from vault.decrypted_secrets d where d.name = 'admin_alert_secret' limit 1;
  if coalesce(secret, '') = '' then return null; end if;
  perform net.http_post(
    url := 'https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/alerte-admin',
    body := jsonb_build_object('name', new.name),
    headers := jsonb_build_object('content-type', 'application/json', 'x-alerte-secret', secret),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  return null;   -- coffre ou pg_net absents, file pleine : l'alerte reste écrite, seul l'e-mail manque
end
$$;
revoke all on function private.admin_alert_notify() from public, anon, authenticated, service_role;

create trigger error_reports_admin_alert after insert on public.error_reports
  for each row
  when (new.build = 'serveur' and new.name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai'))
  execute function private.admin_alert_notify();
