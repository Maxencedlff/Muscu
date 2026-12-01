/* global __ENV, __VU, open */
// Test de charge de MDLF Training avec k6 (docs/TEST_CHARGE.md). JAMAIS la production : l'adresse du projet de
// production est refusée avant toute requête. Écrit le 01/12/2026, jamais lancé.
//
//   k6 run -e SUPABASE_URL=https://<ref de test>.supabase.co -e SUPABASE_ANON_KEY=<clé publique de test> \
//          -e PALIER=100 tools/charge/mdlf.k6.js
//
// PALIER = 100, 500 ou 1000 utilisateurs simultanés : montée en 2 min, 5 min de plateau, descente en 1 min.
// Comptes et jetons : tools/charge/out/users.json, écrit par preparer.mjs, puis données par seed.sql.
//
// Une itération = un utilisateur qui ouvre l'app, comme le fait l'app (js/data/account.js, syncNow) :
//  - toujours : my_access (droit d'accès), réception des séances (curseur updated_at, complète à la 1re fois), profil ;
//  - 40 % : il enregistre une séance (upsert sessions sur (user_id, id)) et le profil repart ;
//  - 50 % : social (social_state, feed) ; 20 % : activité (my_activity) ;
//  - coach : coach_state, séances d'un élève (coach_student_sessions), coach_progress ;
//  - élève : 30 % boîte de réception (student_inbox) ;
//  - 1 % : import aidé par l'IA SIMULÉ (plan-import-ai sans clé Anthropic : 503 ai_off attendu). Si la fonction
//    répond 200, une vraie clé est posée sur le projet de test : le test s'arrête net (coût réel chez Anthropic).
// Puis une pause de 20 à 40 s (l'utilisateur fait sa série), comme un vrai usage.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import { SharedArray } from 'k6/data';

// ── Garde : même règle que tools/charge/garde.mjs (k6 n'importe pas les modules Node) ──
const PROD_REF = 'yopptmdjtnezmccdvaxf';
function checkTarget(raw) {
  const m = /^(https?):\/\/([^/:]+)(:\d+)?\/?$/.exec(String(raw || ''));
  if (!m) return { ok: false, error: 'SUPABASE_URL absente ou illisible' };
  const host = m[2].toLowerCase();
  if (host.includes(PROD_REF)) return { ok: false, error: 'adresse de PRODUCTION refusée' };
  const local = host === 'localhost' || host === '127.0.0.1' || host === 'host.docker.internal';
  const cloud = /^[a-z0-9]{20}\.supabase\.co$/.test(host);
  if (!local && !cloud) return { ok: false, error: `hôte inattendu : ${host}` };
  if (cloud && m[1] !== 'https') return { ok: false, error: 'https obligatoire' };
  return { ok: true, url: `${m[1]}://${host}${m[3] || ''}` };
}
const target = checkTarget(__ENV.SUPABASE_URL);
if (!target.ok) throw new Error(`Refusé : ${target.error}`);
const BASE = target.url;
const ANON = __ENV.SUPABASE_ANON_KEY || '';
if (!ANON) throw new Error('SUPABASE_ANON_KEY (clé publique du projet de TEST) requise');

const PALIER = Number(__ENV.PALIER || 100);
if (![100, 500, 1000].includes(PALIER)) throw new Error('PALIER = 100, 500 ou 1000');

const USERS = new SharedArray('users', () => JSON.parse(open('./out/users.json')));
if (USERS.length < PALIER) throw new Error(`users.json a ${USERS.length} comptes, il en faut ${PALIER} (preparer.mjs --comptes ${PALIER})`);

// Seuils (docs/TEST_CHARGE.md, « Seuils ») : un seuil franchi fait échouer le palier
export const options = {
  scenarios: {
    ouverture: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [{ duration: '2m', target: PALIER }, { duration: '5m', target: PALIER }, { duration: '1m', target: 0 }],
      gracefulRampDown: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:my_access}': ['p(95)<500'],
    'http_req_duration{name:sync_pull}': ['p(95)<800'],
    'http_req_duration{name:profile_get}': ['p(95)<500'],
    'http_req_duration{name:sync_push}': ['p(95)<1000'],
    'http_req_duration{name:profile_push}': ['p(95)<1000'],
    'http_req_duration{name:social_state}': ['p(95)<500'],
    'http_req_duration{name:feed}': ['p(95)<1000'],
    'http_req_duration{name:my_activity}': ['p(95)<1000'],
    'http_req_duration{name:coach_state}': ['p(95)<800'],
    'http_req_duration{name:coach_student_sessions}': ['p(95)<1000'],
    'http_req_duration{name:coach_progress}': ['p(95)<1500'],
    'http_req_duration{name:student_inbox}': ['p(95)<800'],
    'http_req_duration{name:plan_import_ai}': ['p(95)<3000'],
  },
  // Rien de personnel ne sort : ce ne sont que des comptes de charge, mais les jetons ne vont pas dans le résumé
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

const headers = (u, extra) => Object.assign({ apikey: ANON, Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' }, extra || {});
const rpc = (u, name, body) => http.post(`${BASE}/rest/v1/rpc/${name}`, JSON.stringify(body || {}), { headers: headers(u), tags: { name } });
const ok = (res, label) => check(res, { [`${label} 2xx`]: (r) => r.status >= 200 && r.status < 300 });
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Avant le premier utilisateur : la cible répond, et l'import IA est bien SIMULÉ (aucune clé Anthropic posée)
export function setup() {
  const u = USERS[0];
  const ping = http.post(`${BASE}/rest/v1/rpc/ping`, '{}', { headers: { apikey: ANON, 'Content-Type': 'application/json' } });
  if (ping.status !== 200) fail(`ping : ${ping.status} (projet de test injoignable ?)`);
  const ai = http.post(`${BASE}/functions/v1/plan-import-ai`, JSON.stringify(aiBody()), { headers: headers(u) });
  if (ai.status === 200) fail('plan-import-ai répond 200 : une vraie clé Anthropic est posée sur le projet de test. Retire ANTHROPIC_API_KEY avant le test.');
  return { start: Date.now() };
}

function aiBody() {
  return { mode: 'plan', lines: ['Push A', 'Développé couché 4x8', 'Développé incliné haltères 3x10', 'Écarté poulie 3x12'] };
}

// Curseur de réception par utilisateur (dans ce VU), comme meta.cursor de l'app
const cursors = {};

export default function () {
  const u = USERS[(__VU - 1) % PALIER];

  ok(rpc(u, 'my_access'), 'my_access');

  // Réception des séances : complète la 1re fois (60 séances), puis seulement ce qui a changé (moins 5 min, comme l'app)
  let q = `${BASE}/rest/v1/sessions?select=id,data,deleted_at,updated_at&order=updated_at,id&limit=1000`;
  if (cursors[u.uid]) q += `&updated_at=gt.${encodeURIComponent(new Date(Date.parse(cursors[u.uid]) - 5 * 60000).toISOString())}`;
  const pull = http.get(q, { headers: headers(u), tags: { name: 'sync_pull' } });
  if (ok(pull, 'sync_pull')) {
    const rows = pull.json() || [];
    for (const r of rows) if (r.updated_at && (!cursors[u.uid] || r.updated_at > cursors[u.uid])) cursors[u.uid] = r.updated_at;
  }
  ok(http.get(`${BASE}/rest/v1/profiles?select=doc,updated_at`, { headers: headers(u), tags: { name: 'profile_get' } }), 'profile_get');

  if (Math.random() < 0.4) {
    const now = new Date().toISOString();
    const id = `charge-k6-${exec.vu.idInTest}-${exec.vu.iterationInScenario}`;
    const data = { date: Date.now(), duration: 3200, label: 'Push', category: 'muscu',
      exercises: [{ name: 'Développé couché', sets: [{ weight: 62.5, reps: 8 }, { weight: 62.5, reps: 8 }, { weight: 60, reps: 9 }] }] };
    ok(http.post(`${BASE}/rest/v1/sessions?on_conflict=user_id,id`, JSON.stringify([{ user_id: u.uid, id, data, client_mod: now, deleted_at: null }]),
      { headers: headers(u, { Prefer: 'resolution=merge-duplicates,return=minimal' }), tags: { name: 'sync_push' } }), 'sync_push');
    ok(http.post(`${BASE}/rest/v1/profiles?on_conflict=user_id`, JSON.stringify({ user_id: u.uid, doc: { unit: 'kg', weeklyGoal: 4, charge: now } }),
      { headers: headers(u, { Prefer: 'resolution=merge-duplicates,return=minimal' }), tags: { name: 'profile_push' } }), 'profile_push');
  }

  if (Math.random() < 0.5) {
    ok(rpc(u, 'social_state'), 'social_state');
    ok(rpc(u, 'feed'), 'feed');
  }
  if (Math.random() < 0.2) ok(rpc(u, 'my_activity'), 'my_activity');

  if (u.role === 'coach') {
    ok(rpc(u, 'coach_state'), 'coach_state');
    if (u.students && u.students.length) ok(rpc(u, 'coach_student_sessions', { student: pick(u.students) }), 'coach_student_sessions');
    ok(rpc(u, 'coach_progress'), 'coach_progress');
  } else if (u.role === 'eleve' && Math.random() < 0.3) {
    ok(rpc(u, 'student_inbox'), 'student_inbox');
  }

  if (Math.random() < 0.01) {
    const ai = http.post(`${BASE}/functions/v1/plan-import-ai`, JSON.stringify(aiBody()), { headers: headers(u), tags: { name: 'plan_import_ai' } });
    if (ai.status === 200) exec.test.abort('plan-import-ai a répondu 200 : vraie clé Anthropic posée, test arrêté');
    check(ai, { 'plan_import_ai simulé (503 ai_off)': (r) => r.status === 503 && /ai_off/.test(r.body || '') });
  }

  sleep(20 + Math.random() * 20);
}
