-- ═══════════════════════════════════════════════════════════
--  La visio sonne app fermée : push VoIP (PushKit) et écran d'appel d'iOS (CallKit). Contrat : docs/VISIO.md, section
--  5 ter. ÉCRITE, PAS APPLIQUÉE : attend le feu vert de Maxence, après 20261201010000_visio.sql. Retour arrière :
--  supabase/rollback/20261203010000_visio_voip_down.sql. Tests : tests/sql/visio_voip_test.sql.
--
--  1. public.push_voip_devices : le jeton VoIP de chaque iPhone (PushKit, distinct du jeton des notifications de
--     public.push_devices), son environnement APNs, et l'empreinte SHA-256 d'un secret d'appareil (32 octets tirés au
--     hasard par l'iPhone, gardés dans son trousseau). Le secret permet à l'iPhone de répondre à l'appel (Refuser ou
--     Répondre sur l'écran d'iOS) quand la vue web ne tourne pas encore : public.visio_voip_respond. 5 appareils par
--     compte, inscrits par l'app seulement si la visio lui est permise (compte lié à un coach ou à des élèves, pas de
--     « Limites de communication » : mêmes règles que la visio, côté app), jamais en Chine continentale (CallKit y est
--     interdit : l'iPhone ne s'inscrit pas).
--  2. private.voip_outbox : file des push VoIP, écrite par un déclencheur sur public.visio_calls :
--       ring : appel immédiat qui commence à sonner (insert, state = 'ringing'), vers les iPhones de l'appelé ;
--       end  : ce même appel qui cesse de sonner (décroché : answered, refusé : declined, raccroché, annulé, lien rompu :
--              ended), seulement vers les iPhones qui ont reçu le ring (sent_tokens), pour fermer l'écran d'iOS.
--     Puis la fonction push-send est réveillée tout de suite (pg_net, secret push_cron_secret du coffre, celui de la
--     planification chaque minute) : la sonnerie part en une seconde, pas à la minute suivante. Coffre ou pg_net
--     absents : rien n'est bloqué, la planification de chaque minute prend la file (un ring de plus de 40 s n'est plus
--     voulu).
--  3. Ce que le push contient : l'id de l'appel et le pseudo de l'appelant (ring), l'id de l'appel et la raison (end).
--     Rien d'autre : ni l'heure, ni le rôle, ni un texte. Relu à l'envoi (push_voip_claim) : appel encore en train de
--     sonner, lien valable (coach encore coach, aucun blocage : private.visio_pair_ok), appelé bien destinataire.
--  4. Débit : celui de visio_call (30 appels par heure et par compte), donc 30 ring et 30 end par heure au plus pour un
--     appelé et par appelant ; visio_voip_respond : 60 par heure et par compte ; inscription : 60 par heure.
--  Écritures par fonction seulement (security definer, search_path vide), RLS activée sans politique, aucun GRANT de
--  table. Erreurs : not_signed_in, invalid_token, not_found, rate_limited.
-- ═══════════════════════════════════════════════════════════

create table public.push_voip_devices (
  token       text primary key check (token ~ '^[0-9a-f]{64,200}$'),
  user_id     uuid not null references auth.users(id) on delete cascade,
  env         text not null check (env in ('production', 'sandbox')),
  secret_hash bytea not null check (length(secret_hash) = 32),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now()
);
create index push_voip_devices_user on public.push_voip_devices (user_id);
alter table public.push_voip_devices enable row level security;
revoke all on table public.push_voip_devices from public, anon, authenticated, service_role;

create table private.voip_outbox (
  id          bigint generated always as identity primary key,
  call_id     uuid not null,
  recipient   uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('ring', 'end')),
  reason      text check (reason in ('answered', 'declined', 'ended')),
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  sent_tokens text[] not null default '{}',
  check ((kind = 'end') = (reason is not null))
);
create index voip_outbox_pending on private.voip_outbox (kind, id) where claimed_at is null;
create index voip_outbox_call on private.voip_outbox (call_id, recipient, kind);
create index voip_outbox_created on private.voip_outbox (created_at);
revoke all on table private.voip_outbox from public, anon, authenticated, service_role;

-- ── Appareils (authenticated) ────────────────────────────

-- Empreinte du secret d'appareil (64 caractères hexadécimaux), null s'il n'a pas cette forme
create function private.voip_secret_hash(secret text) returns bytea
  language sql immutable set search_path = '' as
$$ select case when secret ~ '^[0-9a-f]{64}$' then pg_catalog.sha256(convert_to(secret, 'UTF8')) end $$;

-- Inscrit ou rafraîchit le jeton VoIP de cet iPhone pour mon compte (et son secret d'appareil) ; un jeton d'un autre
-- compte passe au mien (le jeton fait foi, comme push_register) ; 5 appareils au plus
create function public.push_voip_register(token text, env text, secret text) returns void
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid()); h bytea := private.voip_secret_hash(secret);
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if token is null or token !~ '^[0-9a-f]{64,200}$' or env is null or env not in ('production', 'sandbox') or h is null then
    raise exception 'invalid_token' using errcode = 'P0001';
  end if;
  perform private.rate_limit_window(me, 'voip_register', 60, interval '1 hour');
  insert into public.push_voip_devices (token, user_id, env, secret_hash, seen_at) values (token, me, env, h, clock_timestamp())
    on conflict on constraint push_voip_devices_pkey do update
      set user_id = excluded.user_id, env = excluded.env, secret_hash = excluded.secret_hash, seen_at = excluded.seen_at,
          created_at = case when public.push_voip_devices.user_id = excluded.user_id then public.push_voip_devices.created_at else now() end;
  delete from public.push_voip_devices d
    where d.user_id = me and d.token in (select x.token from public.push_voip_devices x where x.user_id = me
                                         order by x.seen_at desc offset 5);
end
$$;

-- Retire le jeton VoIP de cet iPhone de mon compte (déconnexion, visio plus permise) ; celui d'un autre : rien
create function public.push_voip_unregister(token text) returns void
  language sql security definer set search_path = '' as
$$ delete from public.push_voip_devices d where d.token = push_voip_unregister.token and d.user_id = (select auth.uid()) $$;

-- Jeton VoIP laissé sur un AUTRE compte (session finie hors de l'app) : retiré à la connexion du compte suivant ; le
-- mien n'est jamais touché (comme push_release)
create function public.push_voip_release(token text) returns void
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  delete from public.push_voip_devices d where d.token = push_voip_release.token and d.user_id <> me;
end
$$;

-- ── Réponse depuis l'écran d'appel d'iOS (anon : la vue web peut ne pas tourner) ──

-- Refuser ou Répondre sur l'écran de CallKit, envoyé par l'iPhone lui-même (VisioCallPlugin.swift) avec son jeton VoIP
-- et son secret d'appareil, sans session : l'app peut avoir été lancée en arrière-plan par le push, sans vue web.
-- Mêmes règles que visio_answer : appelé d'un appel immédiat qui sonne, lien valable. L'appelant est prévenu tout de
-- suite par son canal « ça sonne » (realtime.send, au mieux). Rend { state }. Tout refus : not_found (rien n'est révélé).
create function public.visio_voip_respond(token text, secret text, call uuid, accept boolean) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid; c public.visio_calls; caller uuid;
begin
  select d.user_id into me from public.push_voip_devices d
    where d.token = visio_voip_respond.token and d.secret_hash = private.voip_secret_hash(visio_voip_respond.secret);
  if me is null or call is null or accept is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'visio_voip_respond', 60, interval '1 hour');
  c := private.visio_mine(me, call);
  if c.kind <> 'instant' or private.visio_state(c) <> 'ringing' or (me = c.coach_id) = c.by_coach then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.visio_calls v set
    state = case when accept then 'live' else 'declined' end,
    answered_at = case when accept then now() end,
    ended_at = case when accept then null else now() end
    where v.id = c.id returning * into c;
  update public.push_voip_devices d set seen_at = now() where d.token = visio_voip_respond.token;
  caller := case when c.by_coach then c.coach_id else c.student_id end;
  begin
    perform realtime.send(jsonb_build_object('t', case when accept then 'answered' else 'declined' end, 'call', c.id),
                          'ring', 'visio-u:' || caller::text, true);
  exception when others then null;   -- Realtime absent : l'appelant relit la liste (ou « Pas de réponse » à 45 s)
  end;
  return jsonb_build_object('state', c.state);
end
$$;

-- ── File et réveil de push-send (déclencheur) ────────────

-- Réveille push-send (pg_net, après la validation de la transaction) avec le secret de la planification ; coffre ou
-- pg_net absents, file pleine : rien (la planification de chaque minute prend la file)
create function private.voip_wake() returns void
  language plpgsql security definer set search_path = '' as
$$
declare secret text;
begin
  select d.decrypted_secret into secret from vault.decrypted_secrets d where d.name = 'push_cron_secret' limit 1;
  if coalesce(secret, '') = '' then return; end if;
  perform net.http_post(
    url := 'https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/push-send',
    body := jsonb_build_object('voip', true),
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', secret),
    timeout_milliseconds := 10000);
exception when others then
  null;
end
$$;

-- Appel immédiat qui commence ou cesse de sonner → ring ou end dans la file. Ne bloque jamais l'appel.
create function private.visio_voip_enqueue() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare c public.visio_calls; callee uuid; why text;
begin
  if tg_op = 'INSERT' then
    c := new;
    if c.kind <> 'instant' or c.state <> 'ringing' then return null; end if;
    callee := case when c.by_coach then c.student_id else c.coach_id end;
    if not exists (select 1 from public.push_voip_devices d where d.user_id = callee) then return null; end if;
    insert into private.voip_outbox (call_id, recipient, kind) values (c.id, callee, 'ring');
  else
    c := old;
    -- Seulement un appel qui sonnait vraiment (un ancien « ringing » manqué, à plus de 45 s, ne compte pas)
    if c.kind <> 'instant' or private.visio_state(c) <> 'ringing' then return null; end if;
    if tg_op = 'UPDATE' and new.state = 'ringing' then return null; end if;
    callee := case when c.by_coach then c.student_id else c.coach_id end;
    if not exists (select 1 from private.voip_outbox o where o.call_id = c.id and o.recipient = callee and o.kind = 'ring') then
      return null;
    end if;
    why := case when tg_op = 'UPDATE' and new.state = 'live' then 'answered'
                when tg_op = 'UPDATE' and new.state = 'declined' then 'declined' else 'ended' end;
    insert into private.voip_outbox (call_id, recipient, kind, reason) values (c.id, callee, 'end', why);
  end if;
  perform private.voip_wake();
  return null;
exception when others then
  return null;   -- la sonnerie de l'app ne dépend jamais de la file
end
$$;

create trigger visio_calls_voip_ring after insert on public.visio_calls
  for each row execute function private.visio_voip_enqueue();
create trigger visio_calls_voip_end after update of state or delete on public.visio_calls
  for each row execute function private.visio_voip_enqueue();

-- ── Envoi (service_role, fonction push-send) ─────────────

-- Prend la file d'une sorte (p_kind : 'ring' d'abord, puis 'end', pour qu'un end voie les jetons du ring envoyé dans la
-- même passe) : une ligne par appareil, { id, kind, reason, call, token, env, name, wanted }. ring : tous les iPhones
-- de l'appelé ; name = pseudo de l'appelant ; wanted relu (appel qui sonne encore, file de moins de 40 s, lien
-- valable, appelé destinataire). end : seulement les iPhones qui ont reçu le ring, toujours voulu. Chaque ligne prise
-- est soldée (pas de nouvel essai : une sonnerie de plus de 40 s n'a plus de sens). Ménage : file de plus d'un jour,
-- appareils muets depuis 60 jours.
create function public.push_voip_claim(max_rows integer, p_kind text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_kind is null or p_kind not in ('ring', 'end') then raise exception 'kind' using errcode = 'P0001'; end if;
  delete from private.voip_outbox o where o.created_at < now() - interval '1 day';
  delete from public.push_voip_devices d where d.seen_at < now() - interval '60 days';
  with picked as (
    select o.id from private.voip_outbox o
    where o.claimed_at is null and o.kind = p_kind
    order by o.id
    limit greatest(1, least(coalesce(max_rows, 50), 200))
    for update skip locked
  ), taken as (
    update private.voip_outbox o set claimed_at = now() from picked p where o.id = p.id returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'kind', t.kind, 'reason', t.reason, 'call', t.call_id, 'token', d.token, 'env', d.env,
      'name', case when t.kind = 'ring' then up.username end,
      'wanted', t.kind = 'end' or coalesce(
        c.id is not null and c.kind = 'instant' and private.visio_state(c) = 'ringing'
        and t.created_at > now() - interval '40 seconds'
        and t.recipient = case when c.by_coach then c.student_id else c.coach_id end
        and private.visio_pair_ok(c.student_id, c.coach_id), false)
    ) order by t.id, d.token), '[]'::jsonb) into out
  from taken t
  join public.push_voip_devices d on d.user_id = t.recipient
    and (t.kind = 'ring' or d.token = any (coalesce((select array_agg(x) from private.voip_outbox r, unnest(r.sent_tokens) x
                                                      where r.call_id = t.call_id and r.recipient = t.recipient and r.kind = 'ring'), '{}')))
  left join public.visio_calls c on c.id = t.call_id
  left join public.user_profiles up on up.user_id = case when c.by_coach then c.coach_id else c.student_id end;
  return out;
end
$$;

-- Solde l'envoi : sent = { "<id>": [jetons partis] } (gardés sur la ligne : le end ira à ces iPhones seulement),
-- dead_tokens = jetons refusés par APNs (410, BadDeviceToken, DeviceTokenNotForTopic), retirés
create function public.push_voip_done(sent jsonb, dead_tokens text[]) returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  if jsonb_typeof(sent) = 'object' then
    update private.voip_outbox o
      set sent_tokens = array(select distinct x from unnest(o.sent_tokens || array(
            select v from jsonb_array_elements_text(sent -> o.id::text) v where v ~ '^[0-9a-f]{64,200}$')) x order by x)
      where sent ? o.id::text and jsonb_typeof(sent -> o.id::text) = 'array';
  end if;
  delete from public.push_voip_devices d where d.token = any (coalesce(dead_tokens, '{}'));
end
$$;

-- ── Droits ───────────────────────────────────────────────

revoke all on function private.voip_secret_hash(text), private.voip_wake(), private.visio_voip_enqueue()
  from public, anon, authenticated, service_role;
revoke all on function public.push_voip_register(text, text, text), public.push_voip_unregister(text),
  public.push_voip_release(text), public.visio_voip_respond(text, text, uuid, boolean),
  public.push_voip_claim(integer, text), public.push_voip_done(jsonb, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.push_voip_register(text, text, text), public.push_voip_unregister(text),
  public.push_voip_release(text) to authenticated;
grant execute on function public.visio_voip_respond(text, text, uuid, boolean) to anon, authenticated;
grant execute on function public.push_voip_claim(integer, text), public.push_voip_done(jsonb, text[]) to service_role;
