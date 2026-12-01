-- Retour arrière de 20261202030000_rgpd_durees.sql (durées de conservation tenues par le serveur).
-- Retire la tâche pg_cron « purge-rgpd-horaire », la purge horaire et le déclencheur qui délie les identifiants du
-- relais ; private.visio_purge (40 jours) et private.visio_relay_estimate_gb reprennent le texte de
-- 20261201010000_visio.sql. Rien n'est effacé ni rendu : ce qui a été purgé ne revient pas, les identifiants déjà
-- déliés restent sans compte. Après ce retour arrière, privacy.html promet de nouveau plus que le code (demande coach,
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
