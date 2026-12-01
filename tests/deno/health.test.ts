// Fonction health (sonde de surveillance, docs/SURVEILLANCE.md) appelée pour de vrai avec un faux réseau (tests/deno/fake.ts) :
// une seule requête légère (rpc/ping, clé publique), réponse minimale sans secret ni donnée, CORS fermé, limites de débit.
import assert from 'node:assert/strict';
import { call, FAKE_ENV, jsonResponse, request } from './fake.ts';
import { handler, resetForTests } from '../../supabase/functions/health/index.ts';
import { healthBody, makeDbCache } from '../../supabase/functions/health/health-policy.js';

const PING_OK = { 'POST /rest/v1/rpc/ping': () => jsonResponse('2026-12-01T10:00:00.123+00:00') };
const from = (ip: string, method = 'GET') => request(method, { headers: { 'x-forwarded-for': ip } });
const AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

Deno.test('health : base joignable → 200 {ok, db_ms, at}, un seul appel rpc/ping avec la clé publique', async () => {
  resetForTests();
  const { res, body, calls } = await call(handler, from('192.0.2.10'), { routes: PING_OK });
  assert.equal(res.status, 200);
  const b = body as Record<string, unknown>;
  assert.deepEqual(Object.keys(b).sort(), ['at', 'db_ms', 'ok']);
  assert.equal(b.ok, true);
  assert.ok(Number.isInteger(b.db_ms) && (b.db_ms as number) >= 0);
  assert.match(String(b.at), AT);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ['POST /rest/v1/rpc/ping']);
  assert.equal(calls[0].auth, `Bearer ${FAKE_ENV.SUPABASE_ANON_KEY}`, 'clé publique, jamais la clé serveur');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});

Deno.test('health : aucun secret ni donnée dans la réponse', async () => {
  resetForTests();
  const { res, body } = await call(handler, from('192.0.2.11'), { routes: PING_OK });
  const raw = JSON.stringify(body) + JSON.stringify([...res.headers]);
  for (const v of Object.values(FAKE_ENV)) assert.ok(!raw.includes(v), `fuite : ${v}`);
  assert.ok(!raw.includes('2026-12-01T10:00:00.123'), 'réponse de la base recopiée');
});

Deno.test('health : base en erreur ou injoignable → 503 {ok:false, at}, sans détail', async () => {
  for (const route of [() => jsonResponse({ message: 'détail interne' }, 500), () => { throw new TypeError('réseau coupé'); }]) {
    resetForTests();
    const { res, body } = await call(handler, from('192.0.2.12'), { routes: { 'POST /rest/v1/rpc/ping': route } });
    assert.equal(res.status, 503);
    assert.deepEqual(Object.keys(body as object).sort(), ['at', 'ok']);
    assert.equal((body as { ok: boolean }).ok, false);
  }
});

Deno.test('health : CORS fermé, autres méthodes refusées sans toucher la base', async () => {
  for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    resetForTests();
    const { res, calls } = await call(handler, request(m, { headers: { Origin: 'https://exemple.invalid' } }), { routes: PING_OK });
    assert.equal(res.status, 405, m);
    assert.equal(calls.length, 0, `${m} a touché la base`);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null, `${m} ouvre CORS`);
  }
  resetForTests();
  const { res } = await call(handler, request('GET', { headers: { Origin: 'https://exemple.invalid' } }), { routes: PING_OK });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null, 'GET ouvre CORS');
});

Deno.test('health : HEAD → même statut, sans corps', async () => {
  resetForTests();
  const { res, body } = await call(handler, from('192.0.2.13', 'HEAD'), { routes: PING_OK });
  assert.equal(res.status, 200);
  assert.equal(body, '');
});

Deno.test('health : résultat de la base gardé 10 s, une rafale ne fait qu\'une requête', async () => {
  resetForTests();
  let pings = 0;
  const routes = { 'POST /rest/v1/rpc/ping': () => { pings++; return jsonResponse('2026-12-01T10:00:00+00:00'); } };
  for (let i = 0; i < 5; i++) assert.equal((await call(handler, from(`192.0.2.${20 + i}`), { routes })).res.status, 200);
  assert.equal(pings, 1);
});

Deno.test('health : 30 appels par minute et par adresse, une autre adresse passe', async () => {
  resetForTests();
  let last = 0;
  for (let i = 0; i < 31; i++) last = (await call(handler, from('192.0.2.50'), { routes: PING_OK })).res.status;
  assert.equal(last, 429);
  assert.equal((await call(handler, from('192.0.2.51'), { routes: PING_OK })).res.status, 200);
});

Deno.test('health : 120 appels par minute pour toute l\'instance, puis 429 sans toucher la base', async () => {
  resetForTests();
  for (let i = 0; i < 120; i++) assert.equal((await call(handler, from(`198.51.100.${i}`), { routes: PING_OK })).res.status, 200);
  const { res, calls } = await call(handler, from('203.0.113.9'), { routes: PING_OK });
  assert.equal(res.status, 429);
  assert.equal(calls.length, 0);
});

Deno.test('health-policy : corps minimal et cache borné dans le temps', () => {
  const now = new Date('2026-12-01T10:00:00.456Z');
  assert.deepEqual(healthBody({ ok: true, ms: 12.6 }, now), { ok: true, db_ms: 13, at: '2026-12-01T10:00:00Z' });
  assert.deepEqual(healthBody({ ok: false, ms: 3000 }, now), { ok: false, at: '2026-12-01T10:00:00Z' });
  const c = makeDbCache(1000);
  assert.equal(c.get(0), null);
  c.set({ ok: true, ms: 1 }, 0);
  assert.deepEqual(c.get(999), { ok: true, ms: 1 });
  assert.equal(c.get(1000), null);
});
