// Fonction visio-turn (identifiants TURN de la visio, docs/VISIO.md) appelée pour de vrai avec un faux réseau
// (tests/deno/fake.ts) : jeton exigé, appel vérifié par la base AVANT Cloudflare, clé jamais renvoyée, réponse de
// Cloudflare nettoyée (port 53 et serveurs étrangers retirés), politique relais, pannes. Clé et jetons FACTICES.
import assert from 'node:assert/strict';
import { call, fakeJwt, fakeUser, jsonResponse, nowS, request, USER_ID } from './fake.ts';
import { handler } from '../../supabase/functions/visio-turn/index.ts';

const JWT = fakeJwt({ sub: USER_ID, role: 'authenticated', exp: nowS() + 3600 });
const users = { [JWT]: fakeUser() };
const CALL = '0f0e0d0c-0b0a-4908-8706-050403020100';
const KEY_ID = 'abcdefabcdefabcdefabcdefabcdef01';           // faux identifiant de clé (32 hex)
const TOKEN = 'faux-'.repeat(6);          // faux jeton (« faux-faux-… »), jamais un vrai
const env = { CLOUDFLARE_TURN_KEY_ID: KEY_ID, CLOUDFLARE_TURN_API_TOKEN: TOKEN };
const CF = `POST https://rtc.live.cloudflare.com/v1/turn/keys/${KEY_ID}/credentials/generate-ice-servers`;
const CF_REPLY = { iceServers: [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
  { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp', 'turn:evil.example.com:3478'],
    username: 'faux-utilisateur', credential: 'faux-mot-de-passe' },
] };
const grantOk = { 'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ used_gb: 1.5, cap_gb: 700, source: 'estimate', last: false }) };
const post = (body: unknown, auth = true) => request('POST', { body, headers: auth ? { Authorization: `Bearer ${JWT}` } : {} });

Deno.test('visio-turn : participant d\'un appel joignable → serveurs de Cloudflare nettoyés, jeton jamais renvoyé', async () => {
  const { res, body, calls } = await call(handler, post({ call_id: CALL }), { env, users, routes: { ...grantOk, [CF]: () => jsonResponse(CF_REPLY, 201) } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const b = body as { iceServers: { urls: string[]; username?: string }[]; policy: string; ttl: number };
  assert.deepEqual(b.iceServers[0].urls, ['stun:stun.cloudflare.com:3478'], 'port 53 retiré');
  assert.deepEqual(b.iceServers[1].urls, ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], 'port 53 et serveur étranger retirés');
  assert.equal(b.policy, 'all');
  assert.equal(b.ttl, 1200);
  assert.ok(!JSON.stringify(body).includes(TOKEN) && !JSON.stringify(body).includes(KEY_ID), 'clé ou jeton dans la réponse');
  // La base d'abord (avec l'appelant relu sur le serveur), puis Cloudflare avec le jeton de la clé
  const order = calls.map((c) => `${c.method} ${c.path}`);
  const g = order.indexOf('POST /rest/v1/rpc/visio_turn_grant'), cf = order.indexOf(CF);
  assert.ok(g >= 0 && cf > g, order.join(' | '));
  assert.deepEqual(JSON.parse(calls[g].body), { p_user: USER_ID, p_call: CALL, p_cap_gb: 700, p_real_gb: null }, 'seuil par défaut, pas d\'analytique : estimation');
  assert.equal(calls[cf].auth, `Bearer ${TOKEN}`);
  assert.deepEqual(JSON.parse(calls[cf].body), { ttl: 1200 });
});

Deno.test('visio-turn : sans jeton, mauvais corps, appel refusé ou trop de demandes → Cloudflare jamais appelé', async () => {
  const cases: [Request, Record<string, () => Response>, number][] = [
    [post({ call_id: CALL }, false), grantOk, 401],
    [post({ call_id: 'pas-un-uuid' }), grantOk, 400],
    [post('{pas du json'), grantOk, 400],
    [post({ call_id: CALL }), { 'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ code: 'P0001', message: 'not_found' }, 400) }, 404],
    [post({ call_id: CALL }), { 'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ code: 'P0001', message: 'rate_limited' }, 400) }, 429],
    [post({ call_id: CALL }), { 'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ code: 'P0001', message: 'call_limit' }, 400) }, 403],
    [post({ call_id: CALL }), { 'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ quota: true, used_gb: 701, cap_gb: 700 }) }, 503],
  ];
  for (const [req, routes, status] of cases) {
    const { res, calls } = await call(handler, req, { env, users, routes: { ...routes, [CF]: () => jsonResponse(CF_REPLY, 201) } });
    assert.equal(res.status, status);
    assert.ok(!calls.some((c) => c.path.startsWith('https://rtc.live.cloudflare.com')), 'Cloudflare appelé malgré le refus');
  }
  const { res } = await call(handler, request('GET', { headers: { Authorization: `Bearer ${JWT}` } }), { env, users });
  assert.equal(res.status, 405);
});

Deno.test('visio-turn : clé absente → 503 ; Cloudflare en panne ou réponse inutilisable → 502', async () => {
  assert.equal((await call(handler, post({ call_id: CALL }), { users, routes: grantOk })).res.status, 503);
  assert.equal((await call(handler, post({ call_id: CALL }), { env: { ...env, CLOUDFLARE_TURN_KEY_ID: 'court' }, users, routes: grantOk })).res.status, 503);
  for (const reply of [() => jsonResponse({ error: 'x' }, 401), () => jsonResponse({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }] }, 201),
    () => jsonResponse({ iceServers: [{ urls: ['turn:evil.example.com:3478'], username: 'a', credential: 'b' }] }, 201)]) {
    assert.equal((await call(handler, post({ call_id: CALL }), { env, users, routes: { ...grantOk, [CF]: reply } })).res.status, 502);
  }
});

Deno.test('visio-turn : VISIO_RELAY_ONLY=1 → policy relay (aucune adresse IP échangée entre les deux)', async () => {
  const { body } = await call(handler, post({ call_id: CALL }), { env: { ...env, VISIO_RELAY_ONLY: '1' }, users, routes: { ...grantOk, [CF]: () => jsonResponse(CF_REPLY, 201) } });
  assert.equal((body as { policy: string }).policy, 'relay');
});

Deno.test('visio-turn : plafond zéro frais : seuil réglable, usage réel de Cloudflare (analytique) prioritaire et en cache 5 min', async () => {
  const ACCOUNT = '0123456789abcdef0123456789abcdef';            // faux compte
  const aenv = { ...env, VISIO_TURN_CAP_GB: '650', CLOUDFLARE_ANALYTICS_TOKEN: 'faux-'.repeat(5), CLOUDFLARE_ACCOUNT_ID: ACCOUNT };
  const GQL = 'POST https://api.cloudflare.com/client/v4/graphql';
  let gql = 0;
  const routes = { ...grantOk, [CF]: () => jsonResponse(CF_REPLY, 201),
    [GQL]: () => { gql++; return jsonResponse({ data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [{ sum: { egressBytes: 123_456_789_000 } }] }] } } }); } };
  const first = await call(handler, post({ call_id: CALL }), { env: aenv, users, routes });
  assert.equal(first.res.status, 200);
  const q = first.calls.find((c) => c.path === 'https://api.cloudflare.com/client/v4/graphql')!;
  assert.equal(q.auth, `Bearer ${'faux-'.repeat(5)}`);
  const vars = JSON.parse(q.body).variables;
  assert.equal(vars.a, ACCOUNT);
  assert.equal(vars.k, KEY_ID, 'usage de NOTRE clé TURN');
  assert.match(vars.s, /^\d{4}-\d{2}-01T00:00:00\.000Z$/, 'depuis le 1er du mois UTC');
  const g = first.calls.find((c) => c.path === '/rest/v1/rpc/visio_turn_grant')!;
  assert.deepEqual(JSON.parse(g.body), { p_user: USER_ID, p_call: CALL, p_cap_gb: 650, p_real_gb: 123.457 });
  await call(handler, post({ call_id: CALL }), { env: aenv, users, routes });
  assert.equal(gql, 1, 'second appel servi par le cache');
  // Seuil hors bornes : 700 par défaut ; jamais au-delà des 1000 Go gratuits
  for (const bad of ['2000', 'abc', '0']) {
    const r = await call(handler, post({ call_id: CALL }), { env: { ...env, VISIO_TURN_CAP_GB: bad }, users, routes });
    assert.equal(JSON.parse(r.calls.find((c) => c.path === '/rest/v1/rpc/visio_turn_grant')!.body).p_cap_gb, 700, bad);
  }
});

Deno.test('visio-turn : analytique en erreur (droit manquant) → estimation du serveur, appel servi', async () => {
  const aenv = { ...env, CLOUDFLARE_ANALYTICS_TOKEN: 'faux-'.repeat(5), CLOUDFLARE_ACCOUNT_ID: 'fedcba9876543210fedcba9876543210' };
  const { res, calls } = await call(handler, post({ call_id: CALL }), { env: aenv, users, routes: { ...grantOk, [CF]: () => jsonResponse(CF_REPLY, 201),
    'POST https://api.cloudflare.com/client/v4/graphql': () => jsonResponse({ data: null, errors: [{ message: 'not authorized' }] }) } });
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(calls.find((c) => c.path === '/rest/v1/rpc/visio_turn_grant')!.body).p_real_gb, null);
});

Deno.test('visio-turn : dernier renouvellement au plafond signalé au client (last)', async () => {
  const { body } = await call(handler, post({ call_id: CALL }), { env, users, routes: { [CF]: () => jsonResponse(CF_REPLY, 201),
    'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ used_gb: 702, cap_gb: 700, source: 'estimate', last: true }) } });
  assert.equal((body as { last: boolean }).last, true);
});
