-- Retour arrière de 20261203020000_revue_apple.sql (comptes de démo de l'examen d'Apple). Rejouable.
-- Les comptes Auth de démo ne sont pas supprimés ici (creer_compte_revue.py --revoquer d'abord : sessions et identités).
-- L'alerte par e-mail reprend la liste de 20261203010000 (sans ReviewAccessRevoked) ; une ligne ReviewAccessRevoked déjà
-- dans le journal des alertes est retirée pour que la contrainte repasse.
drop trigger if exists identities_review_guard on auth.identities;
drop trigger if exists users_review_guard on auth.users;
drop trigger if exists coach_invites_review_guard on public.coach_invites;
drop trigger if exists coach_links_review_guard on public.coach_links;
drop function if exists public.review_signin_check(text, text);
drop function if exists private.review_revoke(text);
drop function if exists private.review_log(text, text);
drop function if exists private.review_alert();
drop function if exists private.review_identity_guard();
drop function if exists private.review_email_guard();
drop function if exists private.review_invite_guard();
drop function if exists private.review_students_guard();
drop table if exists private.review_access_log;
drop table if exists private.review_access;
delete from public.app_config where key = 'review_login_on';
do $c$ begin
  if to_regclass('private.admin_alert_sent') is not null then delete from private.admin_alert_sent where name = 'ReviewAccessRevoked'; end if;
end $c$;
-- Liste des alertes de 20261203010000_visio_voip.sql, recopiée telle quelle
do $do$
begin
  if to_regclass('private.admin_alert_sent') is null or to_regclass('public.error_reports') is null then return; end if;
  execute $ex$
alter table private.admin_alert_sent drop constraint admin_alert_sent_name_check
  $ex$;
  execute $ex$
alter table private.admin_alert_sent add constraint admin_alert_sent_name_check
  check (name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused'))
  $ex$;
  execute $ex$
create or replace function public.srv_admin_alert_claim(p_name text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_name is null or p_name not in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused') then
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
drop trigger error_reports_admin_alert on public.error_reports
  $ex$;
  execute $ex$
create trigger error_reports_admin_alert after insert on public.error_reports
  for each row
  when (new.build = 'serveur' and new.name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused'))
  execute function private.admin_alert_notify()
  $ex$;
end
$do$;
