-- Retour arrière de 20261203010000_visio_voip.sql (la visio sonne app fermée : push VoIP et CallKit, docs/VISIO.md,
-- section 5 ter). À passer AVANT celui de la visio (20261201010000_visio_down.sql). Après lui, l'app d'une build avec
-- CallKit ne s'inscrit plus (push_voip_register absent, PGRST202) et sonne comme avant, app ouverte seulement ; push-send
-- (même déployé avec la passe VoIP) n'envoie plus rien de VoIP (push_voip_claim absent). EFFACE les jetons VoIP des
-- iPhones et la file des push VoIP. Rejouable.
-- Alerte VoipTopicRefused : retirée de l'e-mail (journal du jour, jeton du jour et déclencheur reprennent le texte de
-- 20261202010000_alerte_mail.sql) ; ses lignes d'error_reports restent (purgées à 90 jours)
do $do$
begin
  if to_regclass('private.admin_alert_sent') is null or to_regclass('public.error_reports') is null then return; end if;
  execute $ex$
delete from private.admin_alert_sent where name = 'VoipTopicRefused'
  $ex$;
  execute $ex$
alter table private.admin_alert_sent drop constraint if exists admin_alert_sent_name_check
  $ex$;
  execute $ex$
alter table private.admin_alert_sent add constraint admin_alert_sent_name_check
  check (name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai'))
  $ex$;
  execute $ex$
create or replace function public.srv_admin_alert_claim(p_name text) returns jsonb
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
$$
  $ex$;
  execute $ex$
drop trigger if exists error_reports_admin_alert on public.error_reports
  $ex$;
  execute $ex$
create trigger error_reports_admin_alert after insert on public.error_reports
  for each row
  when (new.build = 'serveur' and new.name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai'))
  execute function private.admin_alert_notify()
  $ex$;
end
$do$;
drop function if exists public.srv_voip_alert(integer);
drop trigger if exists coach_links_voip_gone on public.coach_links;
drop function if exists private.voip_link_gone();
drop trigger if exists visio_calls_voip_end on public.visio_calls;
drop trigger if exists visio_calls_voip_ring on public.visio_calls;
drop function if exists public.push_voip_done(bigint[], jsonb, text[]);
drop function if exists public.push_voip_claim(integer, text);
drop function if exists private.visio_voip_enqueue();
drop function if exists private.voip_wake();
drop function if exists public.visio_voip_respond(text, text, uuid, boolean);
drop function if exists public.push_voip_release(text);
drop function if exists public.push_voip_unregister(text);
drop function if exists public.push_voip_register(text, text, text);
drop function if exists private.voip_secret_hash(text);
drop table if exists private.voip_outbox;
drop table if exists public.push_voip_devices;
-- Comptes de débit de ces fonctions (private.social_rate, ménage de rate_limit_window)
delete from private.social_rate r where r.action in ('voip_register', 'visio_voip_respond');
