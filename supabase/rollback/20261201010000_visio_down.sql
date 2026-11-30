-- Retour arrière de 20261201010000_visio.sql (visio coach ↔ élève, docs/VISIO.md).
-- Avant : supprimer la fonction Edge visio-turn et ses secrets (CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN,
-- VISIO_RELAY_ONLY) ; l'app cache alors « Appel vidéo » (fonction absente, PGRST202). EFFACE les visios planifiées
-- et l'historique des appels (métadonnées seulement : aucun média n'a jamais été gardé), et le relevé du plafond du relais
-- (identifiants donnés, usage du mois). Les lignes VisioQuotaTurn* d'error_reports restent (purgées à 90 jours). Rejouable.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('purge-visio-30-jours');
  end if;
exception when others then null;   -- tâche déjà retirée
end
$cron$;
drop policy if exists visio_send on realtime.messages;
drop policy if exists visio_listen on realtime.messages;
drop function if exists visio_rls.can_send(text);
drop function if exists visio_rls.can_listen(text);
drop function if exists visio_rls.topic_id(text, text);
drop schema if exists visio_rls;
drop function if exists public.visio_turn_grant(uuid, uuid, numeric, numeric);
drop function if exists public.visio_list();
drop function if exists public.visio_cancel(uuid);
drop function if exists public.visio_respond(uuid, boolean);
drop function if exists public.visio_propose(uuid, timestamptz, integer);
drop function if exists public.visio_hangup(uuid);
drop function if exists public.visio_join(uuid);
drop function if exists public.visio_answer(uuid, boolean);
drop function if exists public.visio_call(uuid);
drop function if exists private.visio_purge();
drop function if exists private.visio_alert(text, text);
drop function if exists private.visio_relay_capped();
drop function if exists private.visio_relay_used_gb();
drop function if exists private.visio_relay_estimate_gb();
drop function if exists private.visio_month_start();
drop function if exists private.visio_json(public.visio_calls, uuid);
drop function if exists private.visio_mine(uuid, uuid);
drop function if exists private.visio_pair(uuid, uuid);
drop function if exists private.visio_joinable(public.visio_calls);
drop function if exists private.visio_pair_ok(uuid, uuid);
drop function if exists private.visio_state(public.visio_calls);
drop table if exists public.visio_calls;
drop table if exists private.visio_turn_usage;
drop table if exists private.visio_turn_grants;
-- Compteurs de débit de la visio (journal commun private.social_rate)
delete from private.social_rate r where r.action in ('visio_call', 'visio_propose', 'visio_list', 'visio_turn');
