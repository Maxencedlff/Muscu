-- Retour arrière de 20261203050000_rgpd_durees.sql (durées de conservation tenues par le serveur).
-- Retire la tâche pg_cron « purge-rgpd-horaire », la purge horaire et le déclencheur qui délie les identifiants du
-- relais ; private.visio_purge (40 jours) et private.visio_relay_estimate_gb reprennent le texte de
-- 20261201010000_visio.sql. Rien n'est effacé ni rendu : ce qui a été purgé ne revient pas, les identifiants déjà
-- déliés restent sans compte. EFFACE les lignes « revoked » sans demande (coach créé sans demande puis retiré)
-- et le jeton du jour PurgeRgpd ; les lignes PurgeRgpd d'error_reports restent (purgées à 90 jours). Après ce retour arrière, privacy.html promet de nouveau plus que le code (demande coach,
-- badge retiré, purges au passage) : revenir aussi au texte d'avant. Rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('purge-rgpd-horaire');
  end if;
exception when others then null;   -- tâche déjà retirée
end
$cron$;
drop function if exists private.rgpd_purge();
drop function if exists private.rgpd_alert(text);
drop trigger if exists visio_calls_forget_grants on public.visio_calls;
drop function if exists private.visio_call_forget_grants();

create or replace function private.visio_relay_estimate_gb() returns numeric
  language sql stable security definer set search_path = '' as
$$
  with g as (
    select g.at, lead(g.at) over (partition by g.user_id, g.call_id order by g.at) as next_at,
      case when c.id is null then g.at + interval '20 minutes'
           when c.state in ('ended', 'declined', 'cancelled') then coalesce(c.ended_at, g.at)
           else now() end as call_end
    from private.visio_turn_grants g
    left join public.visio_calls c on c.id = g.call_id
    where g.at >= private.visio_month_start()
  )
  select round(coalesce(sum(greatest(0, extract(epoch from
      least(coalesce(g.next_at, g.call_end), g.call_end, g.at + interval '20 minutes', now()) - g.at))), 0)
    * 1250000 / 8 / 1e9, 3)
  from g
$$;

create or replace function private.visio_purge() returns void
  language sql security definer set search_path = '' as
$$
  delete from public.visio_calls c
  where c.created_at < now() - interval '30 days' and c.starts_at < now() - interval '30 days';
  delete from private.visio_turn_grants g where g.at < now() - interval '40 days';
$$;
revoke all on function private.visio_relay_estimate_gb(), private.visio_purge() from public, anon, authenticated, service_role;

-- 7. Alerte PurgeRgpd retirée de la liste : srv_admin_alert_claim reprend le texte de 20261203030000 (état exact d'avant,
-- qui refuse aussi VoipTopicRefused et ReviewAccessRevoked : leurs e-mails ne partent plus, comme avant cette migration) ;
-- déclencheur et contrainte reprennent la liste de 20261203020000_revue_apple.sql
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

revoke all on function public.srv_admin_alert_claim(text) from public, anon, authenticated, service_role;
grant execute on function public.srv_admin_alert_claim(text) to service_role;
drop trigger if exists error_reports_admin_alert on public.error_reports;
create trigger error_reports_admin_alert after insert on public.error_reports
  for each row
  when (new.build = 'serveur' and new.name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked'))
  execute function private.admin_alert_notify();
delete from private.admin_alert_sent where name = 'PurgeRgpd';
alter table private.admin_alert_sent drop constraint if exists admin_alert_sent_name_check;
alter table private.admin_alert_sent add constraint admin_alert_sent_name_check
  check (name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked'));

-- 5. Rôle retiré sans demande : texte de 20261030000000_payant_tarifs.sql, colonnes de nouveau obligatoires
create or replace function private.revoke_coach(uid uuid, reason text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
begin
  update public.user_profiles p set coach_at = null where p.user_id = uid;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  update public.coach_requests r set status = 'revoked', reason = left(revoke_coach.reason, 500),
         decided_at = now(), updated_at = now()
   where r.user_id = uid;
  return private.coach_request_json(uid);
end
$$;

revoke all on function private.revoke_coach(uuid, text) from public, anon, authenticated, service_role;
delete from public.coach_requests where card_name is null or card_number is null or diploma is null;
alter table public.coach_requests drop constraint if exists coach_requests_filled;
alter table public.coach_requests alter column card_name set not null,
  alter column card_number set not null, alter column diploma set not null;
