#!/usr/bin/env node
// Préparation d'un test de charge (docs/TEST_CHARGE.md) : crée les comptes de charge sur un projet de TEST, les connecte
// et écrit leurs jetons dans tools/charge/out/users.json (ignoré par git). JAMAIS la production (garde.mjs).
//
//   SUPABASE_URL=https://<ref de test>.supabase.co SUPABASE_ANON_KEY=<clé publique de test> \
//   SUPABASE_SECRET_KEY=<clé serveur de test> node tools/charge/preparer.mjs --comptes 1000
//
// Puis : psql "<connexion du projet de test>" -v coachs=20 -v eleves=20 -f tools/charge/seed.sql
//
// Rôles (la MÊME règle que seed.sql, garder les deux ensemble) : comptes 1 à C = coachs ; C+1 à C+C×E = élèves, l'élève k
// rattaché au coach ((k - C - 1) % C) + 1 ; le reste = pratiquants seuls. Tous ont le social allumé.
//
// Les comptes s'appellent charge-0001@charge.test… (domaine réservé aux tests, aucun e-mail ne part : création par
// l'API d'administration avec email_confirm). Le mot de passe est tiré au hasard à chaque préparation, jamais écrit.
// Les jetons valent la durée réglée dans Auth (1 h par défaut) : préparer juste avant chaque palier.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTarget } from './garde.mjs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : def; };
const N = arg('comptes', 1000), COACHS = arg('coachs', 20), ELEVES = arg('eleves', 20);
const target = checkTarget(process.env.SUPABASE_URL);
if (!target.ok) { console.error(`Refusé : ${target.error}`); process.exit(2); }
const URL_ = target.url, ANON = process.env.SUPABASE_ANON_KEY || '', SECRET = process.env.SUPABASE_SECRET_KEY || '';
if (!ANON || !SECRET) { console.error('SUPABASE_ANON_KEY et SUPABASE_SECRET_KEY (du projet de TEST) sont requises'); process.exit(2); }
if (!(N >= 1 && N <= 5000) || !(COACHS >= 0) || COACHS * (ELEVES + 1) > N) { console.error('Nombres incohérents (--comptes, --coachs, --eleves)'); process.exit(2); }

const email = (n) => `charge-${String(n).padStart(4, '0')}@charge.test`;
const PASSWORD = randomBytes(24).toString('base64url');   // à usage unique, jamais écrit
const admin = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function roleOf(n) {
  if (n <= COACHS) return { role: 'coach' };
  if (n <= COACHS + COACHS * ELEVES) return { role: 'eleve', coach: ((n - COACHS - 1) % COACHS) + 1 };
  return { role: 'seul' };
}

// Requête avec reprise sur 429 et 5xx (limites de l'Auth : docs/TEST_CHARGE.md, « Limites »)
async function call(path, init, tries = 8) {
  for (let t = 0; ; t++) {
    const res = await fetch(`${URL_}${path}`, init);
    if ((res.status === 429 || res.status >= 500) && t < tries) { await pause(Math.min(60_000, 2000 * 2 ** t)); continue; }
    return res;
  }
}

// Comptes déjà là (préparation relancée) : e-mail → id
async function existing() {
  const out = new Map();
  for (let page = 1; ; page++) {
    const res = await call(`/auth/v1/admin/users?page=${page}&per_page=1000`, { headers: admin });
    if (!res.ok) throw new Error(`liste des comptes : ${res.status}`);
    const users = (await res.json()).users || [];
    for (const u of users) out.set(u.email, u.id);
    // Garde : un projet de test jetable n'a QUE des comptes de charge
    const real = users.find((u) => !/^charge-\d{4}@charge\.test$/.test(u.email || ''));
    if (real) throw new Error('ce projet a de vrais comptes : préparation refusée (projet jetable seulement)');
    if (users.length < 1000) return out;
  }
}

async function ensureUser(n, known) {
  const id = known.get(email(n));
  const res = id
    ? await call(`/auth/v1/admin/users/${id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ password: PASSWORD }) })
    : await call('/auth/v1/admin/users', { method: 'POST', headers: admin, body: JSON.stringify({ email: email(n), password: PASSWORD, email_confirm: true }) });
  if (!res.ok) throw new Error(`compte ${n} : ${res.status}`);
  return (await res.json()).id;
}

async function signIn(n) {
  const res = await call('/auth/v1/token?grant_type=password', {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email(n), password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`connexion ${n} : ${res.status}`);
  const j = await res.json();
  return { token: j.access_token, expires_at: j.expires_at };
}

// n tâches, `width` à la fois
async function pool(n, width, fn) {
  const out = new Array(n); let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < n) { const i = next++; out[i] = await fn(i + 1); } }));
  return out;
}

const known = await existing();
console.log(`Projet de test ${URL_} : ${known.size} comptes de charge déjà là, ${N} voulus.`);
const ids = await pool(N, 5, (n) => ensureUser(n, known));
console.log('Comptes prêts. Connexions (lentes si les limites de l\'Auth ne sont pas relevées)…');
const sessions = await pool(N, 3, signIn);

const users = ids.map((uid, i) => ({ n: i + 1, uid, ...roleOf(i + 1), ...sessions[i] }));
for (const u of users) if (u.role === 'eleve') u.coach_uid = users[u.coach - 1].uid;
for (const u of users) if (u.role === 'coach') u.students = users.filter((s) => s.coach === u.n).map((s) => s.uid);

const dir = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'users.json'), JSON.stringify(users), { mode: 0o600 });
console.log(`Écrit : ${join(dir, 'users.json')} (${users.length} comptes, jetons valables jusqu'à ${new Date(Math.min(...users.map((u) => u.expires_at)) * 1000).toISOString()}).`);
console.log(`Ensuite : psql "<connexion du projet de test>" -v coachs=${COACHS} -v eleves=${ELEVES} -f tools/charge/seed.sql`);
