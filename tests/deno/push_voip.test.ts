// push-send, push VoIP de la visio (docs/VISIO.md, 5 ter) : le handler est appelé pour de vrai avec une file simulée
// (push_voip_claim, push_claim) ; les requêtes parties vers APNs sont relues dans les appels notés par le faux réseau,
// qui répond comme APNs quand le test le déclare. Clé de signature générée pour le test (jamais une vraie clé APNs),
// jetons d'appareil faux et évidents.
import assert from 'node:assert/strict';
import { call, jsonResponse, request } from './fake.ts';
import { handler as pushSend } from '../../supabase/functions/push-send/index.ts';
import { apnsVoipRequest, voipDoneArgs, voipMessage, voipTopic } from '../../supabase/functions/push-send/push-policy.js';

const PUSH_SECRET = 'faux-secret-push-de-test-0123456789';   // faux, pour les tests gitleaks:allow
const PHONE = '7'.repeat(64);
const IPAD = '8'.repeat(64);
const CALL = '0f0e0d0c-0b0a-4908-8706-050403020100';
const APNS = 'https://api.push.apple.com/3/device/';

async function fakeP8(): Promise<string> {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey));
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`;
}

const ring = (o: Record<string, unknown> = {}) => ({ id: 1, kind: 'ring', reason: null, call: CALL, token: PHONE, env: 'production', name: 'kevin', wanted: true, ...o });
const end = (o: Record<string, unknown> = {}) => ({ id: 2, kind: 'end', reason: 'declined', call: CALL, token: PHONE, env: 'production', name: null, wanted: true, ...o });

// Une passe de push-send. file : sorte → lignes ; apns : jeton → statut (et raison) rendus par le faux APNs
async function pass({ body, file = {}, apns = {}, claimMissing = false }: {
  body?: unknown; file?: Record<string, unknown[]>; apns?: Record<string, [number, string?]>; claimMissing?: boolean;
} = {}) {
  const claims: string[] = [];
  const done: unknown[] = [];
  const alerts: unknown[] = [];
  let regular = 0;
  const routes: Record<string, (c: { body: string }) => Response> = {
    'POST /rest/v1/rpc/push_voip_claim': (c) => {
      if (claimMissing) return jsonResponse({ code: 'PGRST202', message: 'Could not find the function' }, 404);
      const k = JSON.parse(c.body).p_kind as string;
      claims.push(k);
      const rows = file[k] ?? [];
      file[k] = [];
      return jsonResponse(rows);
    },
    'POST /rest/v1/rpc/push_voip_done': (c) => { done.push(JSON.parse(c.body)); return jsonResponse(null); },
    'POST /rest/v1/rpc/srv_voip_alert': (c) => { alerts.push(JSON.parse(c.body)); return jsonResponse(null); },
    'POST /rest/v1/rpc/push_claim': () => { regular++; return jsonResponse([]); },
    'POST /rest/v1/rpc/push_auth_get': () => jsonResponse(null),
    'POST /rest/v1/rpc/push_auth_swap': (c) => jsonResponse(JSON.parse(c.body)),
  };
  for (const [token, [status, reason]] of Object.entries(apns)) {
    routes[`POST ${APNS}${token}`] = () => (status === 200 ? new Response(null, { status }) : jsonResponse({ reason }, status));
  }
  const { res, body: out, calls } = await call(pushSend, request('POST', { headers: { 'x-push-secret': PUSH_SECRET }, body }), {
    env: { PUSH_CRON_SECRET: PUSH_SECRET, APNS_KEY_P8: await fakeP8(), APNS_KEY_ID: 'FAUXKEY777', APNS_TEAM_ID: 'FAUXTEAM77' },
    routes,
  });
  const sentToApns = calls.filter((c) => c.url.startsWith(APNS));
  return { res, out, claims, done, alerts, regular, sentToApns };
}

Deno.test('push VoIP : ring envoyé en voip au topic .voip, avec l\'id de l\'appel et le pseudo seulement', async () => {
  const { res, out, claims, done, regular, sentToApns } = await pass({ body: { voip: true }, file: { ring: [ring()] }, apns: { [PHONE]: [200] } });
  assert.equal(res.status, 200);
  assert.deepEqual(out, { voip: { sent: 1, dead: 0, skipped: 0, failed: 0 } });
  assert.deepEqual(claims, ['ring', 'end'], 'ring d\'abord, puis end');
  assert.equal(regular, 0, 'réveil VoIP : la file des notifications attend la minute suivante');
  assert.equal(sentToApns.length, 1);
  assert.deepEqual(JSON.parse(sentToApns[0].body), { mdlf_voip: { kind: 'ring', call: CALL, name: 'kevin' } });
  assert.deepEqual(done, [{ ids: [1], sent: { '1': [PHONE] }, dead_tokens: [] }], 'jeton parti noté pour le end, ring soldé');
});

Deno.test('push VoIP : en-têtes (push-type voip, topic de l\'app + .voip, priorité 10, expiration courte)', () => {
  const now = 1_800_000_000;
  const r = apnsVoipRequest(ring(), voipMessage(ring()), { topic: 'com.mdlf.training', providerToken: 'jwt', nowS: now });
  assert.equal(r.url, `${APNS}${PHONE}`);
  assert.equal(r.init.headers['apns-push-type'], 'voip');
  assert.equal(r.init.headers['apns-topic'], 'com.mdlf.training.voip');
  assert.equal(r.init.headers['apns-priority'], '10');
  assert.equal(r.init.headers['apns-expiration'], String(now + 30));
  assert.equal(r.init.headers.authorization, 'bearer jwt');
  const e = apnsVoipRequest(end({ env: 'sandbox' }), voipMessage(end()), { topic: 'com.mdlf.training', providerToken: 'jwt', nowS: now });
  assert.ok(e.url.startsWith('https://api.sandbox.push.apple.com/3/device/'));
  assert.equal(e.init.headers['apns-expiration'], String(now + 60));
  assert.deepEqual(JSON.parse(e.init.body), { mdlf_voip: { kind: 'end', call: CALL, reason: 'declined' } });
});

Deno.test('push VoIP : rien d\'envoyé pour une ligne plus voulue, sans iPhone, mal formée ; pseudo nettoyé', () => {
  assert.deepEqual(voipMessage(ring({ wanted: false })), { skip: 'unwanted' });
  assert.deepEqual(voipMessage(ring({ token: null })), { skip: 'no_device' });
  assert.deepEqual(voipMessage(ring({ call: 'pas-un-uuid' })), { skip: 'invalid_call' });
  assert.deepEqual(voipMessage(ring({ kind: 'autre' })), { skip: 'unknown_kind' });
  assert.equal((voipMessage(ring({ name: `ke\nvin${'x'.repeat(80)}` })) as { name: string }).name, `kevin${'x'.repeat(35)}`);
  assert.equal((voipMessage(ring({ name: null })) as { name: string }).name, 'Quelqu’un');
  assert.equal((voipMessage(end({ reason: '<script>' })) as { reason: string }).reason, 'ended', 'raison inconnue : ended');
  // Rien d'autre que kind, call et name (ring) ou reason (end)
  assert.deepEqual(Object.keys(voipMessage(ring())).sort(), ['call', 'kind', 'name']);
  assert.deepEqual(Object.keys(voipMessage(end())).sort(), ['call', 'kind', 'reason']);
});

Deno.test('push VoIP : jeton mort retiré, échec d\'APNs sans nouvel essai, end après le ring', async () => {
  const { out, done, sentToApns } = await pass({
    body: { voip: true },
    file: { ring: [ring(), ring({ token: IPAD }), ring({ id: 3, wanted: false })], end: [end({ id: 4 })] },
    apns: { [PHONE]: [200], [IPAD]: [410, 'Unregistered'] },
  });
  assert.equal(sentToApns.length, 3, 'deux ring et un end ; la ligne plus voulue ne part pas');
  assert.deepEqual(out, { voip: { sent: 2, dead: 1, skipped: 1, failed: 0 } });
  assert.deepEqual(done, [{ ids: [1, 3], sent: { '1': [PHONE] }, dead_tokens: [IPAD] }, { ids: [4], sent: { '4': [PHONE] }, dead_tokens: [] }]);
  // APNs en panne : compté, soldé quand même (la sonnerie ne dure que 45 s)
  const down = await pass({ body: { voip: true }, file: { ring: [ring()] }, apns: { [PHONE]: [503, 'ServiceUnavailable'] } });
  assert.deepEqual(down.out, { voip: { sent: 0, dead: 0, skipped: 0, failed: 1 } });
  assert.deepEqual(down.done, [{ ids: [1], sent: {}, dead_tokens: [] }], 'soldé quand même : le end peut partir');
});

Deno.test('push VoIP : la planification de chaque minute fait aussi la passe VoIP, la réponse d\'avant sans file VoIP', async () => {
  const withVoip = await pass({ file: { ring: [ring()] }, apns: { [PHONE]: [200] } });
  assert.equal(withVoip.regular, 1, 'file des notifications prise aussi');
  assert.deepEqual(withVoip.out, { sent: 0, dead: 0, retry: 0, dropped: 0, skipped: 0, voip: { sent: 1, dead: 0, skipped: 0, failed: 0 } });
  const empty = await pass({});
  assert.deepEqual(empty.out, { sent: 0, dead: 0, retry: 0, dropped: 0, skipped: 0 });
  // Serveur sans la migration (PGRST202) : passe sautée, la file des notifications part comme avant
  const old = await pass({ claimMissing: true });
  assert.deepEqual(old.out, { sent: 0, dead: 0, retry: 0, dropped: 0, skipped: 0 });
  assert.equal(old.regular, 1);
  const oldWake = await pass({ body: { voip: true }, claimMissing: true });
  assert.deepEqual(oldWake.out, {});
});

Deno.test('push VoIP : voipDoneArgs regroupe les jetons partis par ligne et solde toutes les lignes', () => {
  assert.deepEqual(voipDoneArgs([
    { id: 1, outcome: 'sent', token: PHONE }, { id: 1, outcome: 'sent', token: IPAD }, { id: 2, outcome: 'dead_token', token: IPAD },
    { id: 3, outcome: 'skip' }, { id: 4, outcome: 'failed', token: PHONE },
  ]), { args: { ids: [1, 2, 3, 4], sent: { '1': [PHONE, IPAD] }, dead_tokens: [IPAD] }, topicRefused: 0 });
});

Deno.test('push VoIP : topic construit de façon sûre depuis APNS_TOPIC', () => {
  assert.equal(voipTopic(undefined), 'com.mdlf.training.voip', 'secret absent (cas du 01/12/2026)');
  assert.equal(voipTopic(' com.mdlf.training '), 'com.mdlf.training.voip');
  assert.equal(voipTopic('com.mdlf.training.voip'), 'com.mdlf.training.voip', '.voip jamais doublé');
  for (const bad of ['', 'com', 'com.mdlf training', 'com.mdlf.training\n', 'https://x.y', 'com..mdlf']) {
    assert.equal(voipTopic(bad), 'com.mdlf.training.voip', JSON.stringify(bad));
  }
});

Deno.test('push VoIP : DeviceTokenNotForTopic — un ou deux jetons retirés ; en nombre, aucun retiré et alerte', async () => {
  const toks = ['1', '2', '3'].map((d) => d.repeat(64));
  const few = await pass({ body: { voip: true }, file: { ring: [ring({ token: toks[0] })] }, apns: { [toks[0]]: [400, 'DeviceTokenNotForTopic'] } });
  assert.deepEqual(few.done, [{ ids: [1], sent: {}, dead_tokens: [toks[0]] }]);
  assert.deepEqual(few.alerts, []);
  const many = await pass({
    body: { voip: true }, file: { ring: toks.map((t, i) => ring({ id: i + 1, token: t })) },
    apns: Object.fromEntries(toks.map((t) => [t, [400, 'DeviceTokenNotForTopic'] as [number, string]])),
  });
  assert.deepEqual(many.done, [{ ids: [1, 2, 3], sent: {}, dead_tokens: [] }], 'jamais de suppression en masse');
  assert.deepEqual(many.alerts, [{ p_count: 3 }]);
});
