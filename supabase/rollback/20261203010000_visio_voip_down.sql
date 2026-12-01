-- Retour arrière de 20261203010000_visio_voip.sql (la visio sonne app fermée : push VoIP et CallKit, docs/VISIO.md,
-- section 5 ter). À passer AVANT celui de la visio (20261201010000_visio_down.sql). Après lui, l'app d'une build avec
-- CallKit ne s'inscrit plus (push_voip_register absent, PGRST202) et sonne comme avant, app ouverte seulement ; push-send
-- (même déployé avec la passe VoIP) n'envoie plus rien de VoIP (push_voip_claim absent). EFFACE les jetons VoIP des
-- iPhones et la file des push VoIP. Rejouable.
drop trigger if exists visio_calls_voip_end on public.visio_calls;
drop trigger if exists visio_calls_voip_ring on public.visio_calls;
drop function if exists public.push_voip_done(jsonb, text[]);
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
