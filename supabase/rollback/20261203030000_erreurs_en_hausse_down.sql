-- Retour arrière de 20261203030000_erreurs_en_hausse.sql (alerte « les erreurs de l'app grimpent », docs/SURVEILLANCE.md).
-- Retire la tâche pg_cron erreurs-en-hausse, private.error_spike_check et son état (total des occurrences, heure du dernier
-- e-mail) ; srv_admin_alert_claim reprend le texte de 20261203020000_revue_apple.sql (VoipTopicRefused et ReviewAccessRevoked
-- gardés, le nom ErreursEnHausse de nouveau refusé) et srv_admin_alert_release celui de 20261202010000_alerte_mail.sql. Rien d'autre n'est effacé : error_reports et le jeton du jour des autres
-- alertes restent. alerte-admin peut rester telle quelle (elle reçoit 400 de la base pour ce nom, sans e-mail).
-- Rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('erreurs-en-hausse');
  end if;
exception when others then null;   -- tâche déjà retirée
end
$cron$;
drop function if exists private.error_spike_check();

create or replace function public.srv_admin_alert_claim(p_name text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_name is null or p_name not in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked') then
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
create or replace function public.srv_admin_alert_release(p_name text) returns void
  language sql security definer set search_path = '' as
$$ delete from private.admin_alert_sent s where s.name = p_name and s.day = private.admin_alert_day() $$;

drop table if exists private.error_spike_state;
