// Scripts bugs, vague 1 (docs/SCRIPTS_BUGS.md) : SB-274 et SB-276 pour TOUTES les fonctions Edge (supabase/functions).
//
// SB-274 : refus sans authentification. Chaque fonction est rangée dans une famille (jeton de session, secret partagé de
//   la planification, ou publique par conception avec sa propre preuve) ; une fonction absente de ce registre fait
//   échouer le test (liste lue dans supabase/functions quand la lecture est permise). Sans jeton, avec un jeton refusé
//   par le serveur d'authentification (expiré, forgé, autre clé) ou avec la clé publique seule (anon) : 401, et rien
//   d'autre que le serveur d'authentification n'est appelé (aucune écriture).
// SB-276 : aucune clé ni secret dans les réponses, les en-têtes ou les journaux. Toutes les variables secrètes sont
//   remplies de valeurs FACTICES reconnaissables (clés ES256 tirées pour le test), puis chaque fonction est poussée dans
//   ses chemins d'erreur : corps illisible, base en 500, réseau qui lève une erreur portant l'adresse complète (comme
//   le fetch de Deno), service tiers (APNs, Resend, Strava, Cloudflare, Anthropic, Apple) en 500 ou injoignable.
//   console.* est capturé ; aucune valeur secrète (ni le jeton de session, ni les jetons Strava de l'utilisateur)
//   ne doit y apparaître.
import assert from 'node:assert/strict';
import { ENV_KEYS, FAKE_URL, fakeJwt, fakeUser, jsonResponse, nowS, USER_ID, type Handler } from './fake.ts';
import { sealTokens, tokenKey } from '../../supabase/functions/_shared/strava-crypto.js';

import { handler as alerteAdmin } from '../../supabase/functions/alerte-admin/index.ts';
import { handler as appstoreNotify } from '../../supabase/functions/appstore-notify/index.ts';
import { handler as coachPhotosPurge } from '../../supabase/functions/coach-photos-purge/index.ts';
import { handler as coachPromoOffer } from '../../supabase/functions/coach-promo-offer/index.ts';
import { handler as coachRequestAlert } from '../../supabase/functions/coach-request-alert/index.ts';
import { handler as coachWebOrphan } from '../../supabase/functions/coach-web-orphan/index.ts';
import { handler as deleteAccount } from '../../supabase/functions/delete-account/index.ts';
import { handler as errorReport } from '../../supabase/functions/error-report/index.ts';
import { handler as health } from '../../supabase/functions/health/index.ts';
import { handler as planImportAi } from '../../supabase/functions/plan-import-ai/index.ts';
import { handler as pushSend } from '../../supabase/functions/push-send/index.ts';
import { handler as report } from '../../supabase/functions/report/index.ts';
import { handler as reviewSignin } from '../../supabase/functions/review-signin/index.ts';
import { handler as revokeApple } from '../../supabase/functions/revoke-apple/index.ts';
import { handler as stravaConnect } from '../../supabase/functions/strava-connect/index.ts';
import { handler as stravaDisconnect } from '../../supabase/functions/strava-disconnect/index.ts';
import { handler as stravaExport } from '../../supabase/functions/strava-export/index.ts';
import { handler as verifyPurchase } from '../../supabase/functions/verify-purchase/index.ts';
import { handler as visioTurn } from '../../supabase/functions/visio-turn/index.ts';

// ── Secrets factices ───────────────────────────────────────
async function fakePem(): Promise<{ pem: string; body: string }> {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const body = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))));
  return { pem: `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`, body };
}
const STRAVA_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(0x5a)));   // 32 octets factices, base64
const [APNS, APPLE, IAP] = [await fakePem(), await fakePem(), await fakePem()];
// Valeurs secrètes (faux, pour les tests gitleaks:allow), chacune reconnaissable
const SECRET_ENV: Record<string, string> = {
  SUPABASE_SERVICE_ROLE_KEY: 'SECRETFAUX-service-role-7f3a91',
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'SECRETFAUX-sb-secret-7f3a92' }),
  PUSH_CRON_SECRET: 'SECRETFAUX-push-cron-7f3a93-0123456789',
  PHOTOS_PURGE_SECRET: 'SECRETFAUX-purge-7f3a94-0123456789',   // faux gitleaks:allow
  ADMIN_ALERT_SECRET: 'SECRETFAUX-alerte-7f3a95-0123456789',
  RESEND_API_KEY: 'SECRETFAUX-resend-7f3a96',
  STRAVA_CLIENT_SECRET: 'SECRETFAUX-strava-client-7f3a97',
  STRAVA_TOKEN_KEY: STRAVA_KEY,
  ANTHROPIC_API_KEY: 'SECRETFAUX-anthropic-7f3a98',   // faux gitleaks:allow
  CLOUDFLARE_TURN_API_TOKEN: 'SECRETFAUX-turn-7f3a99',   // faux gitleaks:allow
  CLOUDFLARE_ANALYTICS_TOKEN: 'SECRETFAUX-analytique-7f3a9a',   // faux gitleaks:allow
  REVIEW_CODE_PEPPER: 'abcdef0123456789'.repeat(4) + 'feedfacefeedface',
  APNS_KEY_P8: APNS.pem, APPLE_PRIVATE_KEY: APPLE.pem, APPLE_IAP_PRIVATE_KEY: IAP.pem,
};
// Réglages non secrets : présents pour que chaque fonction aille au bout de son chemin
const PLAIN_ENV: Record<string, string> = {
  SUPABASE_URL: FAKE_URL, SUPABASE_ANON_KEY: 'faux-anon-publique',
  APNS_KEY_ID: 'FAUXKEY001', APNS_TEAM_ID: 'FAUXTEAM01', APNS_TOPIC: 'com.mdlf.training',
  ADMIN_ALERT_EMAIL: 'admin@exemple.invalid', APPLE_KEY_ID: 'FAUXKEY002', APPLE_TEAM_ID: 'FAUXTEAM02', APPLE_CLIENT_ID: 'com.mdlf.training',
  APPLE_IAP_KEY_ID: 'FAUXKEY003', APPLE_ISSUER_ID: 'faux-issuer', STRAVA_CLIENT_ID: '12345', STRAVA_RETURN_URL: 'https://mdlf.app/strava.html',
  CLOUDFLARE_TURN_KEY_ID: 'abcdefabcdefabcdefabcdefabcdef01', CLOUDFLARE_ACCOUNT_ID: 'faux-compte-cloudflare',
};
const GOOD = fakeJwt({ sub: USER_ID, role: 'authenticated', exp: nowS() + 3600, session_id: '00000000-0000-4000-8000-0000000000aa' });
const STRAVA_ACCESS = 'SECRETFAUX-strava-acces-utilisateur';
const STRAVA_REFRESH = 'SECRETFAUX-strava-renouvellement-utilisateur';
// Ce qui ne doit JAMAIS sortir : chaque secret entier, le corps des clés privées, la clé interne de SUPABASE_SECRET_KEYS,
// le jeton de session de l'appelant (journaux) et les jetons Strava de l'utilisateur
const NEEDLES = [
  ...Object.entries(SECRET_ENV).filter(([k]) => !k.endsWith('PRIVATE_KEY') && k !== 'APNS_KEY_P8').map(([, v]) => v),
  'SECRETFAUX-sb-secret-7f3a92', APNS.body.slice(20, 60), APPLE.body.slice(20, 60), IAP.body.slice(20, 60),
  STRAVA_ACCESS, STRAVA_REFRESH,
];
const SECRET_HEADERS = { 'x-push-secret': SECRET_ENV.PUSH_CRON_SECRET, 'x-purge-secret': SECRET_ENV.PHOTOS_PURGE_SECRET, 'x-alerte-secret': SECRET_ENV.ADMIN_ALERT_SECRET };

// ── Registre des fonctions (SB-274) ──────────────────────
type Family = 'session' | 'secret' | 'public';
type Fn = { handler: Handler; family: Family; why?: string; body: unknown; deep?: Record<string, (body: string) => Response> };
const sealed = await sealTokens(await tokenKey(STRAVA_KEY), USER_ID, { access: STRAVA_ACCESS, refresh: STRAVA_REFRESH });
const LATER = new Date(Date.now() + 3 * 3600_000).toISOString();
const SOON = new Date(Date.now() + 60_000).toISOString();   // jeton Strava à renouveler : le secret client part chez Strava
const FNS: Record<string, Fn> = {
  'alerte-admin': { handler: alerteAdmin, family: 'secret', body: { name: 'StorageQuotaNear' },
    deep: { 'POST /rest/v1/rpc/srv_admin_alert_claim': () => jsonResponse({ claimed: true, used_bytes: 720000000 }) } },
  'appstore-notify': { handler: appstoreNotify, family: 'public', why: 'appelée par Apple : seule preuve, la signature d\'Apple (401 sinon, edge.test.ts)', body: { signedPayload: 'a.b.c' } },
  'coach-photos-purge': { handler: coachPhotosPurge, family: 'secret', body: {},
    deep: { 'POST /rest/v1/rpc/srv_coach_photo_purge_claim': () => jsonResponse([`${USER_ID}/a.jpg`]) } },
  'coach-promo-offer': { handler: coachPromoOffer, family: 'session', body: { productId: 'com.mdlf.training.coach10.monthly', introEligible: false },
    deep: { 'POST /rest/v1/rpc/srv_coach_promo_grant': () => jsonResponse({ ok: true, offer_id: 'faux-offre' }) } },
  'coach-request-alert': { handler: coachRequestAlert, family: 'session', body: {},
    deep: {
      'GET /rest/v1/coach_requests': () => jsonResponse({ user_id: USER_ID, card_name: 'Faux', card_number: 'X', diploma: 'BPJEPS', status: 'pending', created_at: new Date().toISOString(), notified_at: null }),
      'GET /rest/v1/user_profiles': () => jsonResponse({ username: 'faux.pseudo' }),
    } },
  'coach-web-orphan': { handler: coachWebOrphan, family: 'session', body: {} },
  'delete-account': { handler: deleteAccount, family: 'session', body: { code: 'faux-code-apple' } },
  'error-report': { handler: errorReport, family: 'public', why: 'remontée anonyme des erreurs : n\'écrit que des champs validés, limitée par appareil (error_report.test.ts)',
    body: { v: 1, kind: 'error', name: 'TypeError', message: 'x is not a function', frames: [], build: '2026.12.07-abc', platform: 'ios' } },
  health: { handler: health, family: 'public', why: 'sonde de disponibilité : rien d\'autre que ok et un temps (health.test.ts)', body: undefined },
  'plan-import-ai': { handler: planImportAi, family: 'session', body: { mode: 'lines', targets: [{ text: 'DC 4x8 2min', prev: '', next: '', session: 'Push' }] },
    deep: {
      'POST /rest/v1/rpc/plan_ai_cache_get': () => jsonResponse([]), 'POST /rest/v1/rpc/plan_ai_reserve': () => jsonResponse(1),
      'POST /rest/v1/rpc/plan_ai_settle': () => jsonResponse(0.01), 'POST /rest/v1/rpc/plan_ai_cache_put': () => jsonResponse(null),
    } },
  'push-send': { handler: pushSend, family: 'secret', body: {},
    deep: {
      'POST /rest/v1/rpc/push_voip_claim': (b) => jsonResponse(JSON.parse(b).p_kind === 'ring'
        ? [{ id: 9, kind: 'ring', reason: null, call: '0f0e0d0c-0b0a-4908-8706-050403020100', token: '7'.repeat(64), env: 'production', name: 'kim', wanted: true }] : []),
      'POST /rest/v1/rpc/push_claim': () => jsonResponse([{ id: 1, kind: 'follow_request', ref: '', token: 'ab'.repeat(32), env: 'production', actor_name: 'kim', wanted: true }]),
      'POST /rest/v1/rpc/push_auth_get': () => jsonResponse(null),
      'POST /rest/v1/rpc/push_auth_swap': (b) => jsonResponse(JSON.parse(b)),
      'POST /rest/v1/rpc/push_done': () => jsonResponse(null), 'POST /rest/v1/rpc/push_voip_done': () => jsonResponse(null),
    } },
  report: { handler: report, family: 'session', body: { target_user: '00000000-0000-4000-8000-000000000002', kind: 'profile', reason: 'spam' },
    deep: { 'POST /rest/v1/reports': () => jsonResponse({ id: 5, reporter_id: USER_ID, target_user: '00000000-0000-4000-8000-000000000002', target_username: 'x', kind: 'profile', target_ref: null, reason: 'spam', details: null, created_at: new Date().toISOString() }, 201) } },
  'review-signin': { handler: reviewSignin, family: 'public', why: 'connexion de l\'examen d\'Apple : seule preuve, le code à 6 chiffres vérifié par la base (review_signin.test.ts)',
    body: { email: 'revue.test@mdlf.app', code: '123456' },
    deep: { 'POST /rest/v1/rpc/review_signin_check': () => jsonResponse('0b0b0b0b-0000-4000-8000-000000000001') } },
  'revoke-apple': { handler: revokeApple, family: 'session', body: { code: 'faux-code-apple' } },
  'strava-connect': { handler: stravaConnect, family: 'session', body: {} },
  'strava-disconnect': { handler: stravaDisconnect, family: 'session', body: {},
    deep: { 'POST /rest/v1/rpc/strava_link_delete': () => jsonResponse([{ tokens: sealed }]) } },
  'strava-export': { handler: stravaExport, family: 'session',
    body: { session_id: 'seance-1', name: 'Push', sport_type: 'WeightTraining', start_date_local: new Date(Date.now() - 3600_000).toISOString().slice(0, 19), elapsed_time: 3600 },
    deep: {
      'POST /rest/v1/rpc/strava_export_begin': () => jsonResponse({ status: 'go' }),
      'POST /rest/v1/rpc/strava_link_get': () => jsonResponse([{ tokens: sealed, expires_at: SOON, scope: 'read,activity:write' }]),
      'POST /rest/v1/rpc/strava_export_finish': () => jsonResponse(null), 'POST /rest/v1/rpc/strava_link_tokens': () => jsonResponse(null),
      'POST /rest/v1/rpc/strava_link_delete': () => jsonResponse(null),
    } },
  'verify-purchase': { handler: verifyPurchase, family: 'session', body: { jws: 'a.b.c' } },
  'visio-turn': { handler: visioTurn, family: 'session', body: { call_id: '0f0e0d0c-0b0a-4908-8706-050403020100' },
    deep: { 'POST /rest/v1/rpc/visio_turn_grant': () => jsonResponse({ used_gb: 1, cap_gb: 700, last: false }) } },
};
// Une variante « deep » à 2 étages pour strava-export : jeton encore valable (création d'activité), en plus du renouvellement
const STRAVA_FRESH = { ...FNS['strava-export'].deep!, 'POST /rest/v1/rpc/strava_link_get': () => jsonResponse([{ tokens: sealed, expires_at: LATER, scope: 'read,activity:write' }]) };

// ── Faux réseau de ce fichier ────────────────────────────
// supabase : routes du faux Supabase (sinon 500 générique, comme PostgREST en panne) ;
// outside : 'throw' (TypeError portant l'URL complète, comme Deno) ou un statut rendu par tout service tiers.
type Net = { supabase?: Record<string, (body: string) => Response>; outside: 'throw' | number; authOk?: boolean; dbThrow?: boolean };
type Seen = { method: string; url: string; path: string; body: string };
function installNet(net: Net) {
  const seen: Seen[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = req.body ? await req.text() : '';
    const path = url.origin === FAKE_URL ? url.pathname : req.url;
    seen.push({ method: req.method, url: req.url, path, body });
    if (url.origin !== FAKE_URL) {
      if (net.outside === 'throw') throw new TypeError(`error sending request for url (${req.url}): connection refused`);
      return new Response(JSON.stringify({ error: 'panne du service', status: net.outside }), { status: net.outside, headers: { 'Content-Type': 'application/json' } });
    }
    if (req.method === 'GET' && path === '/auth/v1/user') {
      const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      return net.authOk !== false && jwt === GOOD ? jsonResponse(fakeUser()) : jsonResponse({ code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' }, 401);
    }
    if (net.dbThrow) throw new TypeError(`error sending request for url (${req.url}): connection reset`);
    const route = net.supabase?.[`${req.method} ${path}`];
    if (route) return route(body);
    return jsonResponse({ code: 'XX000', message: 'panne de la base', details: null, hint: null }, 500);
  };
  return { seen, restore: () => { globalThis.fetch = original; } };
}

const show = (x: unknown): string => {
  if (x instanceof Error) return `${x.name} ${x.message} ${x.stack ?? ''} ${x.cause ? show(x.cause) : ''}`;
  if (typeof x === 'string') return x;
  try { return JSON.stringify(x); } catch { return String(x); }
};

// Un appel avec tous les secrets, console capturée ; rend la réponse, son texte, les journaux et les appels sortis
async function run(fn: Fn, req: Request, net: Net) {
  for (const k of ENV_KEYS) Deno.env.delete(k);
  for (const [k, v] of Object.entries({ ...PLAIN_ENV, ...SECRET_ENV })) Deno.env.set(k, v);
  const logs: string[] = [];
  const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug };
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) console[k] = (...a: unknown[]) => { logs.push(a.map(show).join(' ')); };
  const n = installNet(net);
  try {
    let res: Response;
    try { res = await fn.handler(req); } catch (e) { logs.push(`EXCEPTION ${show(e)}`); res = new Response('exception', { status: 599 }); }
    const text = await res.text();
    return { res, text, headers: JSON.stringify([...res.headers]), logs: logs.join('\n'), seen: n.seen };
  } finally {
    n.restore();
    Object.assign(console, saved);
    for (const k of ENV_KEYS) Deno.env.delete(k);
  }
}

const reqFor = (name: string, fn: Fn, { auth, body }: { auth?: string | null; body?: unknown } = {}) => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: 'capacitor://localhost', 'x-forwarded-for': '203.0.113.7' };
  if (fn.family === 'secret') Object.assign(headers, SECRET_HEADERS);
  if (auth !== null) headers.Authorization = auth ?? `Bearer ${GOOD}`;
  const b = body === undefined ? fn.body : body;
  const method = name === 'health' ? 'GET' : 'POST';
  return new Request(`${FAKE_URL}/functions/v1/${name}`, { method, headers, body: method === 'GET' || b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b) });
};

function assertNoSecret(name: string, why: string, out: { text: string; headers: string; logs: string }) {
  for (const s of NEEDLES) {
    assert.ok(!out.text.includes(s), `${name} (${why}) : secret dans la réponse (${s.slice(0, 18)}…)`);
    assert.ok(!out.headers.includes(s), `${name} (${why}) : secret dans les en-têtes (${s.slice(0, 18)}…)`);
    assert.ok(!out.logs.includes(s), `${name} (${why}) : secret dans les journaux (${s.slice(0, 18)}…)\n${out.logs}`);
  }
  assert.ok(!out.logs.includes(GOOD), `${name} (${why}) : jeton de session de l'appelant dans les journaux`);
  assert.ok(!out.text.includes(GOOD), `${name} (${why}) : jeton de session renvoyé`);
}

// ── SB-274 ───────────────────────────────────────────────

Deno.test('SB-274 : chaque fonction de supabase/functions est rangée (session, secret ou publique justifiée)', {
  ignore: Deno.permissions.querySync({ name: 'read', path: 'supabase/functions' }).state !== 'granted',
}, () => {
  const dirs = [...Deno.readDirSync('supabase/functions')].filter((e) => e.isDirectory && !e.name.startsWith('_')).map((e) => e.name).sort();
  assert.deepEqual(Object.keys(FNS).sort(), dirs, 'fonction Edge sans famille d\'authentification dans tests/deno/secrets_toutes.test.ts');
});

Deno.test('SB-274 : registre complet et justifié (19 fonctions, toute fonction publique dit pourquoi)', () => {
  assert.equal(Object.keys(FNS).length, 19);
  for (const [name, fn] of Object.entries(FNS)) if (fn.family === 'public') assert.ok(fn.why && fn.why.length > 20, `${name} : publique sans raison`);
});

Deno.test('SB-274 : jeton de session absent, refusé (expiré, forgé, autre clé) ou clé anon seule → 401, aucune écriture', async () => {
  const anon = PLAIN_ENV.SUPABASE_ANON_KEY;
  const expired = fakeJwt({ sub: USER_ID, role: 'authenticated', exp: nowS() - 60 });
  const otherKey = GOOD.replace(/\.[^.]+$/, '.signature-d-une-autre-cle');
  const anonJwt = fakeJwt({ role: 'anon', iss: 'supabase', exp: nowS() + 3600 });
  const cases: [string, string | null, Record<string, string>?][] = [
    ['sans en-tête', null], ['expiré', `Bearer ${expired}`], ['autre clé', `Bearer ${otherKey}`],
    ['clé anon en jeton', `Bearer ${anon}`], ['jeton du rôle anon', `Bearer ${anonJwt}`], ['clé anon en apikey seule', null, { apikey: anon }],
  ];
  for (const [name, fn] of Object.entries(FNS)) {
    if (fn.family !== 'session') continue;
    for (const [why, auth, extra] of cases) {
      const req = reqFor(name, fn, { auth });
      for (const [k, v] of Object.entries(extra ?? {})) req.headers.set(k, v);
      const out = await run(fn, req, { supabase: fn.deep, outside: 200 });
      assert.equal(out.res.status, 401, `${name} (${why}) : ${out.res.status} ${out.text}`);
      const other = out.seen.filter((c) => !(c.method === 'GET' && c.path === '/auth/v1/user'));
      assert.deepEqual(other.map((c) => `${c.method} ${c.path}`), [], `${name} (${why}) : appel au-delà du serveur d'authentification`);
    }
  }
});

Deno.test('SB-274 : fonctions de la planification, mauvais secret (même avec un jeton de session valable) → 401, rien d\'appelé', async () => {
  for (const [name, fn] of Object.entries(FNS)) {
    if (fn.family !== 'secret') continue;
    for (const bad of ['', 'faux', SECRET_ENV.PUSH_CRON_SECRET + 'x']) {
      const req = reqFor(name, fn);
      for (const h of Object.keys(SECRET_HEADERS)) req.headers.set(h, bad);
      const out = await run(fn, req, { supabase: fn.deep, outside: 200 });
      assert.equal(out.res.status, 401, `${name} : secret « ${bad.slice(0, 10)} » accepté`);
      assert.equal(out.seen.length, 0, `${name} : appel réseau avant le refus`);
    }
    // Le secret d'une AUTRE fonction ne vaut pas
    const req = reqFor(name, fn);
    const own = { 'push-send': 'x-push-secret', 'coach-photos-purge': 'x-purge-secret', 'alerte-admin': 'x-alerte-secret' }[name]!;
    req.headers.set(own, name === 'push-send' ? SECRET_ENV.PHOTOS_PURGE_SECRET : SECRET_ENV.PUSH_CRON_SECRET);
    const out = await run(fn, req, { supabase: fn.deep, outside: 200 });
    assert.equal(out.res.status, 401, `${name} : secret d'une autre fonction accepté`);
  }
});

Deno.test('SB-274 : fonctions publiques, preuve absente ou fausse → refus sans écriture', async () => {
  // appstore-notify : signature d'Apple fausse → 401, base jamais appelée
  let out = await run(FNS['appstore-notify'], reqFor('appstore-notify', FNS['appstore-notify'], { auth: null }), { outside: 200 });
  assert.equal(out.res.status, 401);
  assert.equal(out.seen.length, 0);
  // review-signin : base qui refuse le code → 401, aucun lien magique demandé
  out = await run(FNS['review-signin'], reqFor('review-signin', FNS['review-signin'], { auth: null }),
    { supabase: { 'POST /rest/v1/rpc/review_signin_check': () => jsonResponse(null) }, outside: 200 });
  assert.equal(out.res.status, 401);
  assert.ok(!out.seen.some((c) => c.path.startsWith('/auth/v1/admin')), 'lien magique demandé sans code valable');
  // error-report : jamais le serveur d'authentification, n'écrit qu'error_reports
  out = await run(FNS['error-report'], reqFor('error-report', FNS['error-report']), { supabase: { 'POST /rest/v1/error_reports': () => jsonResponse(null, 201) }, outside: 200 });
  assert.equal(out.res.status, 202);
  assert.deepEqual(out.seen.map((c) => `${c.method} ${c.path}`), ['POST /rest/v1/error_reports']);
  // health : une lecture (ping) seulement
  out = await run(FNS.health, reqFor('health', FNS.health, { auth: null }), { supabase: { 'POST /rest/v1/rpc/ping': () => jsonResponse(1) }, outside: 200 });
  assert.ok(out.seen.every((c) => c.path === '/rest/v1/rpc/ping'), 'health appelle autre chose que ping');
});

// ── SB-276 ───────────────────────────────────────────────

Deno.test('SB-276 : aucune clé ni secret dans les réponses, en-têtes ou journaux, sur tous les chemins d\'erreur', async () => {
  const scenarios: [string, (name: string, fn: Fn) => [Request, Net]][] = [
    ['corps illisible', (n, f) => [reqFor(n, f, { body: '{"pas du json' }), { outside: 500 }]],
    ['base en 500', (n, f) => [reqFor(n, f), { outside: 500 }]],
    ['base injoignable', (n, f) => [reqFor(n, f), { outside: 'throw', dbThrow: true }]],
    ['serveur d\'authentification en panne', (n, f) => [reqFor(n, f), { outside: 500, authOk: false }]],
    ['service tiers en 500', (n, f) => [reqFor(n, f), { supabase: f.deep, outside: 500 }]],
    ['service tiers en 401', (n, f) => [reqFor(n, f), { supabase: f.deep, outside: 401 }]],
    ['service tiers injoignable', (n, f) => [reqFor(n, f), { supabase: f.deep, outside: 'throw' }]],
  ];
  let deepOutside = 0;
  for (const [name, fn] of Object.entries(FNS)) {
    for (const [why, make] of scenarios) {
      const [req, net] = make(name, fn);
      const out = await run(fn, req, net);
      assert.ok(!out.logs.includes('EXCEPTION'), `${name} (${why}) : exception non rattrapée\n${out.logs}`);
      assertNoSecret(name, why, out);
      if (fn.deep && why.startsWith('service tiers')) deepOutside += out.seen.filter((c) => !c.url.startsWith(FAKE_URL)).length;
    }
  }
  // Les scénarios « service tiers » vont vraiment jusqu'aux services (sinon le test ne prouverait rien)
  assert.ok(deepOutside >= 20, `trop peu d'appels aux services tiers : ${deepOutside}`);
  // strava-export, jeton encore valable : la création d'activité échoue chez Strava
  for (const outside of [500, 401, 'throw'] as const) {
    const out = await run(FNS['strava-export'], reqFor('strava-export', FNS['strava-export']), { supabase: STRAVA_FRESH, outside });
    assert.ok(out.seen.some((c) => c.url === 'https://www.strava.com/api/v3/activities'), 'création tentée');
    assertNoSecret('strava-export', `création ${outside}`, out);
  }
});

Deno.test('SB-276 : les secrets partent seulement vers leur propre service (jamais vers Supabase ni un autre tiers)', async () => {
  const owner: [string, string][] = [
    [SECRET_ENV.RESEND_API_KEY, 'https://api.resend.com/'], [SECRET_ENV.ANTHROPIC_API_KEY, 'https://api.anthropic.com/'],
    [SECRET_ENV.CLOUDFLARE_TURN_API_TOKEN, 'https://rtc.live.cloudflare.com/'], [SECRET_ENV.STRAVA_CLIENT_SECRET, 'https://www.strava.com/'],
    [STRAVA_ACCESS, 'https://www.strava.com/'], [STRAVA_REFRESH, 'https://www.strava.com/'],
  ];
  for (const [name, fn] of Object.entries(FNS)) {
    for (const outside of [500, 'throw'] as const) {
      for (const db of [fn.deep, name === 'strava-export' ? STRAVA_FRESH : undefined]) {
        if (!db) continue;
        const out = await run(fn, reqFor(name, fn), { supabase: db, outside });
        for (const c of out.seen) {
          const sent = `${c.url} ${c.body}`;
          for (const [secret, home] of owner) {
            if (sent.includes(secret)) assert.ok(c.url.startsWith(home), `${name} : secret de ${home} envoyé à ${c.url}`);
          }
          for (const s of [SECRET_ENV.PUSH_CRON_SECRET, SECRET_ENV.PHOTOS_PURGE_SECRET, SECRET_ENV.ADMIN_ALERT_SECRET, APNS.body.slice(20, 60), IAP.body.slice(20, 60), APPLE.body.slice(20, 60)]) {
            assert.ok(!sent.includes(s), `${name} : secret ou clé privée envoyé tel quel à ${c.url}`);
          }
        }
      }
    }
  }
});
