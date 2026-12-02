// Envoi des notifications push en file (contrat : docs/NOTIFICATIONS.md, règles : push-policy.js).
//
// 1. Appelée par la planification de la base (pg_cron + pg_net, chaque minute, docs/BUILD.md), jamais par
//    l'app : l'en-tête x-push-secret doit valoir le secret PUSH_CRON_SECRET (comparaison en temps
//    constant), sinon 401. Pas de jeton de session (verify_jwt = false dans config.toml).
// 2. Secrets APNs, posés dans le projet Supabase, jamais dans le dépôt : APNS_KEY_P8 (contenu du fichier
//    AuthKey_XXXXXXXXXX.p8), APNS_KEY_ID, APNS_TEAM_ID ; APNS_TOPIC facultatif (com.mdlf.training).
//    Un secret absent : 503 { error: 'not_configured' } AVANT de prendre la file (rien n'est perdu).
// 3. File prise par public.push_claim (clé serveur), 100 lignes par tour, 5 tours au plus par appel ;
//    une ligne par appareil. Lignes plus voulues (type éteint, blocage) ou sans appareil : soldées sans
//    envoi. Forme du coach (« Commentaire de la coach ») : public.push_actor_forms, seulement pour les commentaires ;
//    absente (migration 20261122010000 pas appliquée) ou en erreur : texte d'avant, rien n'est retenu. Langue du
//    destinataire (anglais : textes de PUSH_KINDS_EN) : public.langs_for_push, pour toutes les lignes voulues ; absente
//    (migration 20261203060000 pas appliquée) ou en erreur : français, rien n'est retenu. Envoi à APNs 10 par 10 (HTTP/2, fetch de Deno), suite donnée par apnsOutcome.
// 4. public.push_done solde les notifications traitées et retire les jetons morts. Les « nouvel essai »
//    restent en file (reprises 5 minutes plus tard, 5 essais au plus).
// 5. Réponse : { sent, dead, retry, dropped, skipped } ; aucun jeton ni contenu dans les journaux.
// 6. Push VoIP de la visio (docs/VISIO.md, 5 ter ; file : 20261203010000_visio_voip.sql) : à chaque appel, d'abord les
//    ring puis les end (public.push_voip_claim, une ligne par iPhone), envoyés tout de suite (topic <APNS_TOPIC>.voip,
//    push-type voip, topic sûr : voipTopic), soldés par public.push_voip_done (jetons partis gardés pour le end, jetons
//    morts retirés ; DeviceTokenNotForTopic en nombre : jetons gardés, alerte srv_voip_alert), sans
//    nouvel essai. Corps { "voip": true } (réveil par le déclencheur de visio_calls, pg_net) : cette passe seulement,
//    pour que ça sonne en une seconde. Serveur sans la migration (PGRST202) : passe sautée sans bruit. La réponse ne
//    porte la clé voip que si un push VoIP a été traité.
import { adminClient, env, json } from '../_shared/http.ts';
import { apnsOutcome, apnsRequest, apnsVoipRequest, FORM_KINDS, providerToken, providerTokenCache, pushMessage, sameSecret, settledIds, voipDoneArgs,
  voipMessage, voipOutcome, withActorForms, withLangs } from './push-policy.js';

// reaction et label (réaction) ; label et minutes (séance d'un élève) : relus par push_claim, facultatifs
type ClaimRow = { id: number; kind: string; ref: string; token: string | null; env: string | null; actor_name: string | null; wanted: boolean;
  reaction?: string | null; label?: string | null; minutes?: number | null; actor_form?: string | null; lang?: string };
type Result = { id: number; outcome: 'sent' | 'dead_token' | 'retry' | 'drop' | 'skip'; token?: string };

// Ligne de push_voip_claim (une par iPhone)
type VoipRow = { id: number; kind: string; reason: string | null; call: string; token: string | null; env: string | null; name: string | null; wanted: boolean };
type VoipTotal = { sent: number; dead: number; skipped: number; failed: number };

const BATCH = 100;
const VOIP_BATCH = 50;
const ROUNDS = 5;
const PARALLEL = 10;

// Jeton du fournisseur : une signature partagée par les envois simultanés et par les instances (gardé dans
// la base 40 min, règles et raisons dans providerTokenCache)
let auth: ReturnType<typeof providerTokenCache> | null = null;
function apnsAuth() {
  if (auth) return auth;
  const admin = adminClient();
  auth = providerTokenCache({
    keyId: env('APNS_KEY_ID'),
    now: () => Date.now() / 1000,
    sign: (iat: number) => providerToken({ keyP8: env('APNS_KEY_P8'), keyId: env('APNS_KEY_ID'), teamId: env('APNS_TEAM_ID'), nowS: iat }),
    load: async () => {
      const { data, error } = await admin.rpc('push_auth_get');
      if (error) throw new Error(error.code);
      return data;
    },
    swap: async (expected: string | null, next: { token: string; iat: number; key_id: string }) => {
      const { data, error } = await admin.rpc('push_auth_swap', { expected, token: next.token, iat: next.iat, key_id: next.key_id });
      if (error) throw new Error(error.code);
      return data;
    },
  });
  return auth;
}

async function sendOne(row: ClaimRow, topic: string): Promise<Result> {
  const msg = pushMessage(row);
  if ('skip' in msg) return { id: row.id, outcome: 'skip' };
  try {
    const jwt = await apnsAuth().get();
    const { url, init } = apnsRequest(row, msg, { topic, providerToken: jwt, nowS: Date.now() / 1000 });
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    let reason = '';
    if (res.status !== 200) { try { reason = String((await res.json())?.reason ?? ''); } catch { /* corps vide */ } }
    else await res.body?.cancel();
    const outcome = apnsOutcome(res.status, reason);
    if (res.status === 403) apnsAuth().refused(jwt, reason);   // écarté une fois, seulement s'il est en cause
    if (outcome === 'drop' || outcome === 'retry') console.error('push-send: APNs', res.status, reason, row.kind);
    return { id: row.id, outcome, token: row.token ?? undefined };
  } catch (e) {
    console.error('push-send: APNs injoignable', e instanceof Error ? e.name : 'erreur');
    return { id: row.id, outcome: 'retry' };
  }
}

// Un push VoIP : 'sent' | 'dead_token' | 'skip' | 'failed' (pas de nouvel essai : la sonnerie dure 45 s)
async function sendVoipOne(row: VoipRow, topic: string): Promise<{ id: number; outcome: string; token?: string }> {
  const msg = voipMessage(row);
  if ('skip' in msg) return { id: row.id, outcome: 'skip' };
  try {
    const jwt = await apnsAuth().get();
    const { url, init } = apnsVoipRequest(row, msg, { topic, providerToken: jwt, nowS: Date.now() / 1000 });
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8_000) });
    let reason = '';
    if (res.status !== 200) { try { reason = String((await res.json())?.reason ?? ''); } catch { /* corps vide */ } }
    else await res.body?.cancel();
    if (res.status === 403) apnsAuth().refused(jwt, reason);
    const outcome = voipOutcome(res.status, reason);
    if (outcome !== 'sent' && outcome !== 'dead_token') console.error('push-send: APNs VoIP', res.status, reason, row.kind);
    return { id: row.id, outcome, token: row.token ?? undefined };
  } catch (e) {
    console.error('push-send: APNs VoIP injoignable', e instanceof Error ? e.name : 'erreur');
    return { id: row.id, outcome: 'failed' };
  }
}

// Passe VoIP : les ring, puis les end (qui vont aux seuls iPhones qui ont reçu le ring, noté par push_voip_done)
async function sendVoip(admin: ReturnType<typeof adminClient>, topic: string): Promise<VoipTotal | null> {
  const total: VoipTotal = { sent: 0, dead: 0, skipped: 0, failed: 0 };
  let seen = 0;
  for (const kind of ['ring', 'end']) {
    const { data, error } = await admin.rpc('push_voip_claim', { max_rows: VOIP_BATCH, p_kind: kind });
    if (error) {
      // PGRST202 : migration 20261203010000 pas appliquée, cas prévu, rien au journal
      if (error.code !== 'PGRST202') console.error('push-send: push_voip_claim', error.code);
      return seen ? total : null;
    }
    const rows = (Array.isArray(data) ? data : []) as VoipRow[];
    if (!rows.length) continue;
    seen += rows.length;
    const results: { id: number; outcome: string; token?: string }[] = [];
    for (let i = 0; i < rows.length; i += PARALLEL) {
      results.push(...await Promise.all(rows.slice(i, i + PARALLEL).map((r) => sendVoipOne(r, topic))));
    }
    for (const r of results) {
      if (r.outcome === 'sent') total.sent++;
      else if (r.outcome === 'dead_token') total.dead++;
      else if (r.outcome === 'skip') total.skipped++;
      else total.failed++;
    }
    const { args, topicRefused } = voipDoneArgs(results);
    const { error: doneErr } = await admin.rpc('push_voip_done', args);
    if (doneErr) console.error('push-send: push_voip_done', doneErr.code);
    if (topicRefused) {
      // Topic faux (APNS_TOPIC) : jetons gardés, Maxence prévenu (error_reports, puis e-mail par alerte-admin)
      console.error('push-send: DeviceTokenNotForTopic en nombre, jetons VoIP gardés', topicRefused);
      const { error: alertErr } = await admin.rpc('srv_voip_alert', { p_count: topicRefused });
      if (alertErr) console.error('push-send: srv_voip_alert', alertErr.code);
    }
  }
  return seen ? total : null;
}

export async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = env('PUSH_CRON_SECRET');
  if (!secret || !sameSecret(req.headers.get('x-push-secret'), secret)) return json({ error: 'auth' }, 401);
  if (!env('APNS_KEY_P8') || !env('APNS_KEY_ID') || !env('APNS_TEAM_ID')) {
    console.error('push-send: secrets APNs absents, file laissée en attente');
    return json({ error: 'not_configured' }, 503);
  }
  const topic = env('APNS_TOPIC') || 'com.mdlf.training';
  const admin = adminClient();
  let voipOnly = false;
  try { voipOnly = (await req.json())?.voip === true; } catch { /* corps vide (planification) */ }
  const voip = await sendVoip(admin, topic);
  if (voipOnly) return json(voip ? { voip } : {});
  const total: { sent: number; dead: number; retry: number; dropped: number; skipped: number; voip?: VoipTotal } = { sent: 0, dead: 0, retry: 0, dropped: 0, skipped: 0 };
  if (voip) total.voip = voip;

  for (let round = 0; round < ROUNDS; round++) {
    const { data, error } = await admin.rpc('push_claim', { max_rows: BATCH });
    if (error) { console.error('push-send: push_claim', error.code); return json({ error: 'claim' }, 500); }
    let rows = (Array.isArray(data) ? data : []) as ClaimRow[];
    if (!rows.length) break;
    const formIds = rows.filter((r) => r.wanted && FORM_KINDS.includes(r.kind)).map((r) => r.id);
    if (formIds.length) {
      const { data: forms, error: formErr } = await admin.rpc('push_actor_forms', { ids: formIds });
      // PGRST202 : migration 20261122010000 pas appliquée, cas prévu, rien au journal
      if (formErr && formErr.code !== 'PGRST202') console.error('push-send: push_actor_forms', formErr.code);
      else rows = withActorForms(rows, forms) as ClaimRow[];
    }
    const langIds = [...new Set(rows.filter((r) => r.wanted).map((r) => r.id))];
    if (langIds.length) {
      const { data: langs, error: langErr } = await admin.rpc('langs_for_push', { ids: langIds });
      // PGRST202 : migration 20261203060000 pas appliquée, cas prévu, rien au journal
      if (langErr && langErr.code !== 'PGRST202') console.error('push-send: langs_for_push', langErr.code);
      else if (!langErr) rows = withLangs(rows, langs) as ClaimRow[];
    }
    const results: Result[] = [];
    for (let i = 0; i < rows.length; i += PARALLEL) {
      results.push(...await Promise.all(rows.slice(i, i + PARALLEL).map((r) => sendOne(r, topic))));
    }
    for (const r of results) {
      if (r.outcome === 'sent') total.sent++;
      else if (r.outcome === 'dead_token') total.dead++;
      else if (r.outcome === 'retry') total.retry++;
      else if (r.outcome === 'drop') total.dropped++;
      else total.skipped++;
    }
    const dead = [...new Set(results.filter((r) => r.outcome === 'dead_token' && r.token).map((r) => r.token as string))];
    const { error: doneErr } = await admin.rpc('push_done', { ids: settledIds(results), dead_tokens: dead });
    if (doneErr) { console.error('push-send: push_done', doneErr.code); return json({ error: 'done' }, 500); }
    if (rows.length < BATCH) break;
  }
  return json(total);
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
