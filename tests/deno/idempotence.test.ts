// Scripts bugs, vague 1 (docs/SCRIPTS_BUGS.md) : SB-277, une fonction Edge appelée deux fois (réessai de l'app, de
// pg_net ou de la planification, à la suite ou en même temps) ne produit son effet qu'une fois.
//
// Le faux Supabase de ce fichier GARDE un état (file des notifications, jeton du jour, réservation d'un envoi Strava,
// demande de coach, signalement) et imite les verrous de la base (une ligne prise n'est rendue qu'une fois). Les effets
// sont comptés là où ils sortent : requêtes à APNs, e-mails à Resend, activités créées chez Strava.
//
// Hors de ce fichier :
// - plan-import-ai : même plan deux fois → la seconde ne coûte rien (plan_import_ai.test.ts, cache) ;
// - verify-purchase et appstore-notify : la déduplication est dans la base (srv_access_event par notificationUUID,
//   srv_access_purchase par transaction d'origine, srv_subscription_payment réécrit la même ligne), tests SQL ; un JWS
//   d'Apple ne peut pas être fabriqué devant la racine épinglée par le handler.
import assert from 'node:assert/strict';
import { fakeJwt, fakeUser, installFakeNetwork, jsonResponse, nowS, request, resetEnv, USER_ID, ENV_KEYS, type Call, type Handler } from './fake.ts';
import { sealTokens, tokenKey } from '../../supabase/functions/_shared/strava-crypto.js';
import { handler as pushSend } from '../../supabase/functions/push-send/index.ts';
import { handler as alerteAdmin } from '../../supabase/functions/alerte-admin/index.ts';
import { handler as stravaExport } from '../../supabase/functions/strava-export/index.ts';
import { handler as coachRequestAlert } from '../../supabase/functions/coach-request-alert/index.ts';
import { handler as report } from '../../supabase/functions/report/index.ts';

type Route = (c: Call) => Response | Promise<Response>;
const JWT = fakeJwt({ sub: USER_ID, role: 'authenticated', exp: nowS() + 3600 });
const users = { [JWT]: fakeUser() };
const RESEND = 'POST https://api.resend.com/emails';
const bearer = { Authorization: `Bearer ${JWT}` };

// Plusieurs appels de la même fonction sur UN faux réseau (état partagé), à la suite ou en parallèle
async function calls(handler: Handler, reqs: () => Request, { n = 2, parallel = false, env = {}, routes }: {
  n?: number; parallel?: boolean; env?: Record<string, string>; routes: Record<string, Route>;
}) {
  resetEnv(env);
  const net = installFakeNetwork({ users, routes });
  try {
    const one = async () => { const res = await handler(reqs()); const text = await res.text(); let body: unknown = text; try { body = JSON.parse(text); } catch { /* texte */ } return { status: res.status, body }; };
    const out = parallel ? await Promise.all(Array.from({ length: n }, one)) : await (async () => { const r = []; for (let i = 0; i < n; i++) r.push(await one()); return r; })();
    return { out, calls: net.calls };
  } finally {
    net.restore();
    for (const k of ENV_KEYS) Deno.env.delete(k);
  }
}
// Un tour d'attente du faux serveur : laisse les autres appels en vol avancer (imite la latence du réseau)
const tick = () => new Promise((r) => setTimeout(r, 1));

// ── push-send : la file est prise par la base, chaque notification part une fois ──

const PUSH_SECRET = 'faux-secret-push-de-test-0123456789';   // faux, pour les tests gitleaks:allow
const APNS = 'https://api.push.apple.com/3/device/';
async function fakeP8() {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))))}\n-----END PRIVATE KEY-----`;   // faux, pour les tests gitleaks:allow
}
const pushEnv = async () => ({ PUSH_CRON_SECRET: PUSH_SECRET, APNS_KEY_P8: await fakeP8(), APNS_KEY_ID: 'FAUXKEY001', APNS_TEAM_ID: 'FAUXTEAM01' });

// File imitant push_claim (FOR UPDATE SKIP LOCKED : une ligne prise n'est plus rendue) et push_done (soldée)
function pushQueue(rows: Record<string, unknown>[], voip: Record<string, unknown>[] = []) {
  const taken = new Set<number>(), settled = new Set<number>();
  const voipTaken = new Set<number>();
  const routes: Record<string, Route> = {
    'POST /rest/v1/rpc/push_claim': async (c) => {
      await tick();
      const max = JSON.parse(c.body).max_rows as number;
      const free = rows.filter((r) => !taken.has(r.id as number) && !settled.has(r.id as number)).slice(0, max);
      for (const r of free) taken.add(r.id as number);
      return jsonResponse(free);
    },
    'POST /rest/v1/rpc/push_done': (c) => { for (const id of JSON.parse(c.body).ids) settled.add(id); return jsonResponse(null); },
    'POST /rest/v1/rpc/push_voip_claim': async (c) => {
      await tick();
      const kind = JSON.parse(c.body).p_kind;
      const free = voip.filter((r) => r.kind === kind && !voipTaken.has(r.id as number));
      for (const r of free) voipTaken.add(r.id as number);
      return jsonResponse(free);
    },
    'POST /rest/v1/rpc/push_voip_done': () => jsonResponse(null),
    'POST /rest/v1/rpc/push_auth_get': () => jsonResponse(null),
    'POST /rest/v1/rpc/push_auth_swap': (c) => jsonResponse(JSON.parse(c.body)),
  };
  const tokens = [...rows, ...voip].map((r) => r.token as string);
  for (const t of tokens) routes[`POST ${APNS}${t}`] = async () => { await tick(); return new Response(null, { status: 200 }); };
  return { routes, settled };
}
const tok = (i: number) => i.toString(16).padStart(2, '0').repeat(32);
const pushRows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, kind: 'comment', ref: `s${i}`, token: tok(i + 1), env: 'production', actor_name: 'kim', wanted: true }));

for (const parallel of [false, true]) {
  Deno.test(`SB-277 push-send : planification lancée deux fois ${parallel ? 'en même temps' : 'à la suite'} → chaque notification part une fois`, async () => {
    const rows = pushRows(25);
    const voip = [{ id: 900, kind: 'ring', reason: null, call: '0f0e0d0c-0b0a-4908-8706-050403020100', token: 'e'.repeat(64), env: 'production', name: 'kim', wanted: true }];
    const q = pushQueue(rows, voip);
    const { out, calls: sent } = await calls(pushSend, () => request('POST', { headers: { 'x-push-secret': PUSH_SECRET } }), { parallel, n: 3, env: await pushEnv(), routes: q.routes });
    assert.ok(out.every((o) => o.status === 200), JSON.stringify(out));
    const perToken = new Map<string, number>();
    for (const c of sent.filter((c) => c.url.startsWith(APNS))) perToken.set(c.url, (perToken.get(c.url) ?? 0) + 1);
    assert.equal(perToken.size, 26, 'toutes les notifications sont parties');
    assert.deepEqual([...perToken.values()].filter((v) => v !== 1), [], 'une notification envoyée plus d\'une fois');
    assert.equal(q.settled.size, 25, 'toutes soldées');
    const sum = out.reduce((s, o) => s + ((o.body as { sent: number }).sent ?? 0), 0);
    assert.equal(sum, 25, 'les réponses comptent chaque envoi une fois');
  });
}

// ── alerte-admin : jeton du jour pris par la base, un seul e-mail ──

const ALERT_SECRET = 'faux-secret-alerte-de-test-0123456789';   // faux, pour les tests gitleaks:allow
for (const parallel of [false, true]) {
  Deno.test(`SB-277 alerte-admin : même alerte deux fois ${parallel ? 'en même temps' : 'à la suite'} → un seul e-mail`, async () => {
    let claimed = false;
    const { out, calls: sent } = await calls(alerteAdmin, () => request('POST', { headers: { 'x-alerte-secret': ALERT_SECRET }, body: { name: 'StorageQuotaNear' } }), {
      parallel, n: 3,
      env: { ADMIN_ALERT_SECRET: ALERT_SECRET, ADMIN_ALERT_EMAIL: 'admin@exemple.invalid', RESEND_API_KEY: 'faux-resend-de-test' },
      routes: {
        // Imite srv_admin_alert_claim : insert … on conflict do nothing, une seule prise par jour
        'POST /rest/v1/rpc/srv_admin_alert_claim': async () => { await tick(); const first = !claimed; claimed = true; return jsonResponse({ claimed: first, used_bytes: 720000000 }); },
        [RESEND]: async () => { await tick(); return jsonResponse({ id: 'faux' }); },
      },
    });
    assert.equal(sent.filter((c) => c.url === 'https://api.resend.com/emails').length, 1);
    assert.equal(out.filter((o) => (o.body as { sent?: boolean }).sent === true).length, 1);
    assert.ok(out.every((o) => o.status === 200));
  });
}

// ── strava-export : réservation par la base, une seule activité chez Strava ──

const STRAVA_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(0x33)));   // 32 octets factices
const STRAVA_ENV = { STRAVA_CLIENT_ID: '12345', STRAVA_CLIENT_SECRET: 'faux-secret-strava', STRAVA_TOKEN_KEY: STRAVA_KEY };
const SEANCE = { session_id: 'seance-42', name: 'Push', sport_type: 'WeightTraining', start_date_local: new Date(Date.now() - 3600_000).toISOString().slice(0, 19), elapsed_time: 3600 };
async function stravaRoutes() {
  const sealed = await sealTokens(await tokenKey(STRAVA_KEY), USER_ID, { access: 'faux-acces', refresh: 'faux-renouvellement' });
  // Imite strava_export_begin / strava_export_finish : go (réservé), busy (déjà en cours), done (déjà envoyé)
  const state = new Map<string, { busy: boolean; activity: string | null }>();
  let created = 0;
  const routes: Record<string, Route> = {
    'POST /rest/v1/rpc/strava_export_begin': async (c) => {
      await tick();
      const id = JSON.parse(c.body).p_session_id;
      const s = state.get(id);
      if (s?.activity) return jsonResponse({ status: 'done', activity_id: Number(s.activity) });
      if (s?.busy) return jsonResponse({ status: 'busy' });
      state.set(id, { busy: true, activity: null });
      return jsonResponse({ status: 'go' });
    },
    'POST /rest/v1/rpc/strava_export_finish': (c) => {
      const b = JSON.parse(c.body);
      state.set(b.p_session_id, { busy: false, activity: b.p_activity_id });
      return jsonResponse(null);
    },
    'POST /rest/v1/rpc/strava_link_get': () => jsonResponse([{ tokens: sealed, expires_at: new Date(Date.now() + 3 * 3600_000).toISOString(), scope: 'read,activity:write' }]),
    'POST https://www.strava.com/api/v3/activities': async () => { await tick(); created++; return jsonResponse({ id: 987654321 + created }, 201); },
  };
  return { routes, created: () => created };
}

Deno.test('SB-277 strava-export : même séance envoyée deux fois à la suite → une activité, la seconde répond « déjà envoyée » avec le même id', async () => {
  const s = await stravaRoutes();
  const { out } = await calls(stravaExport, () => request('POST', { headers: bearer, body: SEANCE }), { env: STRAVA_ENV, routes: s.routes });
  assert.equal(s.created(), 1);
  assert.deepEqual(out.map((o) => o.status), [200, 200]);
  assert.equal((out[1].body as { already?: boolean }).already, true);
  assert.equal((out[0].body as { activity_id: string }).activity_id, (out[1].body as { activity_id: string }).activity_id);
});

Deno.test('SB-277 strava-export : même séance envoyée deux fois en même temps → une activité, l\'autre 409 busy', async () => {
  const s = await stravaRoutes();
  const { out } = await calls(stravaExport, () => request('POST', { headers: bearer, body: SEANCE }), { parallel: true, env: STRAVA_ENV, routes: s.routes });
  assert.equal(s.created(), 1);
  assert.deepEqual(out.map((o) => o.status).sort(), [200, 409]);
});

// ── coach-request-alert : demande de coach, un e-mail à l'administrateur ──

function coachRequestRoutes() {
  const row = { user_id: USER_ID, card_name: 'Faux Nom', card_number: 'FAUX-000', diploma: 'BPJEPS', status: 'pending', created_at: new Date().toISOString(), notified_at: null as string | null };
  let mails = 0;
  const routes: Record<string, Route> = {
    'GET /rest/v1/coach_requests': async () => { await tick(); return jsonResponse([{ ...row }]); },
    'PATCH /rest/v1/coach_requests': (c) => {
      // .is('notified_at', null) : posé seulement s'il ne l'était pas
      if (c.url.includes('notified_at=is.null') && row.notified_at) return jsonResponse([]);
      row.notified_at = JSON.parse(c.body).notified_at; return jsonResponse([]);
    },
    'GET /rest/v1/user_profiles': () => jsonResponse([{ username: 'kim.test' }]),
    [RESEND]: async () => { await tick(); mails++; return jsonResponse({ id: 'faux' }); },
  };
  return { routes, mails: () => mails };
}

Deno.test('SB-277 coach-request-alert : alerte redemandée à la suite → un seul e-mail', async () => {
  const r = coachRequestRoutes();
  const { out } = await calls(coachRequestAlert, () => request('POST', { headers: bearer, body: {} }), { n: 3, env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes });
  assert.equal(r.mails(), 1);
  assert.deepEqual(out.map((o) => (o.body as { notified: boolean }).notified), [true, false, false]);
});

// Lecture, envoi, puis notified_at : deux appels simultanés lisent tous deux « pas encore prévenu ». Choix voulu
// « au moins une fois » : poser notified_at AVANT l'envoi perdrait l'alerte si Resend échoue ou si la fonction
// s'arrête entre les deux (une demande de coach jamais vue). Le doublon reste borné à l'e-mail de l'administrateur.
Deno.test('SB-277 coach-request-alert : deux appels simultanés → au plus deux e-mails (au moins une fois, voulu), jamais zéro', async () => {
  const r = coachRequestRoutes();
  await calls(coachRequestAlert, () => request('POST', { headers: bearer, body: {} }), { parallel: true, env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes });
  assert.ok(r.mails() >= 1 && r.mails() <= 2, `${r.mails()} e-mails`);
});

// ── report : signalement et son alerte ──

const TARGET = '00000000-0000-4000-8000-000000000002';
// dedupe : imite le déclencheur de supabase/migrations/20261207030000_signalement_doublon.sql (même signalement moins
// de 10 min après, détails compris : erreur P0001 'duplicate', comme PostgREST la rend). failFirst : Resend refuse le
// premier e-mail. Les lectures et mises à jour appliquent les filtres PostgREST envoyés (eq., is.null, gt.).
function reportRoutes({ dedupe = false, failFirst = false } = {}) {
  const rows: Record<string, unknown>[] = [];
  let mails = 0, resendCalls = 0;
  const matches = (url: string) => {
    const filters = [...new URL(url).searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
    return (r: Record<string, unknown>) => filters.every(([col, f]) => {
      const v = r[col] ?? null;
      if (f === 'is.null') return v === null;
      if (f.startsWith('eq.')) return v !== null && String(v) === f.slice(3);
      if (f.startsWith('gt.')) return v !== null && String(v) > f.slice(3);
      throw new Error(`filtre non imité : ${col}=${f}`);
    });
  };
  const routes: Record<string, Route> = {
    'POST /rest/v1/reports': async (c) => {
      await tick();
      const b = JSON.parse(c.body);
      const same = (r: Record<string, unknown>) => r.reporter_id === b.reporter_id && r.target_user === b.target_user
        && r.kind === b.kind && (r.target_ref ?? null) === (b.target_ref ?? null) && r.reason === b.reason
        && (r.details ?? null) === (b.details ?? null);
      if (dedupe && rows.some(same)) return jsonResponse({ code: 'P0001', message: 'duplicate', details: null, hint: null }, 400);
      const row = { id: rows.length + 1, ...b, target_username: 'cible', created_at: new Date().toISOString(), notified_at: null };
      rows.push(row);
      return jsonResponse(row, 201);
    },
    'GET /rest/v1/reports': async (c) => {
      await tick();
      const found = rows.filter(matches(c.url)).sort((x, y) => Number(y.id) - Number(x.id));
      return jsonResponse(found.slice(0, 1).map((r) => ({ ...r })));
    },
    // Une seule requête à la fois touche la ligne (comme le verrou de ligne de Postgres) : la prise est atomique
    'PATCH /rest/v1/reports': (c) => {
      const hit = rows.filter(matches(c.url));
      for (const r of hit) Object.assign(r, JSON.parse(c.body));
      return jsonResponse(hit.map((r) => ({ id: r.id })));
    },
    [RESEND]: async () => {
      await tick();
      if (failFirst && resendCalls++ === 0) return jsonResponse({ message: 'indisponible' }, 500);
      mails++;
      return jsonResponse({ id: 'faux' });
    },
  };
  return { routes, rows, mails: () => mails };
}

Deno.test('SB-277 report : alerte d\'un signalement déjà enregistré (report_id) redemandée à la suite ou en même temps → un seul e-mail', async () => {
  for (const parallel of [false, true]) {
    const r = reportRoutes();
    r.rows.push({ id: 7, reporter_id: USER_ID, target_user: TARGET, target_username: 'cible', kind: 'profile', target_ref: null, reason: 'spam', details: null, created_at: new Date().toISOString(), notified_at: null });
    const { out } = await calls(report, () => request('POST', { headers: bearer, body: { report_id: 7 } }), { n: 3, parallel, env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes });
    assert.ok(out.every((o) => o.status === 200));
    assert.equal(r.mails(), 1);
  }
});

// BUG CONNU EN PRODUCTION (SB-277, 07/12/2026) : sans la migration 20261207030000_signalement_doublon.sql (préparée,
// pas appliquée), le même signalement envoyé deux fois (réessai après un délai dépassé alors que le serveur avait
// écrit, ou deuxième toucher sur « Signaler ») crée DEUX lignes dans public.reports et DEUX e-mails à contact@mdlf.app.
// Ce test décrit la base actuelle ; le suivant, la base avec la migration. Retirer celui-ci une fois la migration
// appliquée.
Deno.test('SB-277 report : BUG CONNU sans la migration 20261207030000, même signalement deux fois → deux lignes et deux e-mails', async () => {
  const r = reportRoutes();
  const body = { target_user: TARGET, kind: 'profile', reason: 'spam' };
  const { out } = await calls(report, () => request('POST', { headers: bearer, body }), { env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes });
  assert.ok(out.every((o) => o.status === 200));
  assert.equal(r.rows.length, 2);
  assert.equal(r.mails(), 2);
});

Deno.test('SB-277 report : avec la migration 20261207030000, même signalement deux fois → une ligne, un e-mail, deux réponses 200', async () => {
  for (const concurrent of [false, true]) {
    const r = reportRoutes({ dedupe: true });
    const body = { target_user: TARGET, kind: 'profile', reason: 'spam' };
    const { out } = await calls(report, () => request('POST', { headers: bearer, body }), { env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes, parallel: concurrent });
    assert.ok(out.every((o) => o.status === 200), JSON.stringify(out.map((o) => o.status)));
    assert.equal(r.rows.length, 1);
    assert.equal(r.mails(), 1);
  }
});

Deno.test('SB-277 report : Resend en échec au premier envoi, le même signalement renvoyé rattrape l\'alerte → un seul e-mail', async () => {
  const r = reportRoutes({ dedupe: true, failFirst: true });
  const body = { target_user: TARGET, kind: 'session', target_ref: 's1', reason: 'spam', details: 'texte' };
  const { out, calls: sent } = await calls(report, () => request('POST', { headers: bearer, body }), { n: 3, env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes });
  assert.deepEqual(out.map((o) => o.status), [200, 200, 200]);
  assert.deepEqual(out.map((o) => (o.body as { duplicate?: boolean }).duplicate ?? false), [false, true, true]);
  assert.equal(r.rows.length, 1, 'une seule ligne');
  assert.equal(sent.filter((c) => c.url === 'https://api.resend.com/emails').length, 2, 'refusé, puis rattrapé une fois, puis plus rien');
  assert.equal(r.mails(), 1, 'un seul e-mail accepté');
  assert.notEqual(r.rows[0].notified_at, null, 'notified_at posé après le rattrapage');
});

Deno.test('SB-277 report : doublon d\'un signalement déjà alerté → aucun e-mail de plus ; autres détails → nouveau signalement', async () => {
  const r = reportRoutes({ dedupe: true });
  const base = { target_user: TARGET, kind: 'profile', reason: 'spam' };
  let i = 0;
  const bodies = [base, base, { ...base, details: 'ajout' }];
  const { out } = await calls(report, () => request('POST', { headers: bearer, body: bodies[i++] }), { n: 3, env: { RESEND_API_KEY: 'faux-resend' }, routes: r.routes });
  assert.deepEqual(out.map((o) => (o.body as { duplicate?: boolean }).duplicate ?? false), [false, true, false]);
  assert.equal(r.rows.length, 2);
  assert.equal(r.mails(), 2);
});
