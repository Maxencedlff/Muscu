// Tests de la sonde : node --test tools/sonde/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { CIBLES, juger, sonder, avancer, composer, mime, duree, INTERVALLE_MS, RAPPEL_MS } from './logique.js';

// worker.js importe 'cloudflare:email', qui n'existe que chez Cloudflare : on le remplace par un faux.
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec === 'cloudflare:email') return { url: 'data:text/javascript,export class EmailMessage { constructor(f, t, r) { this.from = f; this.to = t; this.raw = r; } }', shortCircuit: true };
    return next(spec, ctx);
  }`));
const { passage, cibles } = await import('./worker.js');

const T0 = Date.UTC(2026, 11, 1, 10, 0);
const MIN = 60_000;
const coach = CIBLES[1];
const ok = c => ({ cible: c, ok: true, detail: '200' });
const ko = (c, detail = 'code HTTP 503') => ({ cible: c, ok: false, detail });
const tousOk = () => CIBLES.map(ok);
const avecCoach = r => CIBLES.map(c => (c === coach ? r : ok(c)));

test('juger : code 200 et mot attendu, sinon échec', () => {
  assert.equal(juger(coach, 200, '<title>MDLF Coach</title>').ok, true);
  assert.deepEqual(juger(coach, 200, '<title>Erreur Cloudflare</title>'), { ok: false, detail: '200 mais « MDLF Coach » absent' });
  assert.deepEqual(juger(coach, 404, 'MDLF Coach'), { ok: false, detail: 'code HTTP 404' });
  assert.equal(juger(CIBLES[4], 200, '{"ok":true,"db_ms":3}').ok, true);
  assert.equal(juger(CIBLES[4], 503, '{"ok":false}').ok, false);
});

test('sonder : délai dépassé et erreur réseau sont des échecs lisibles', async () => {
  // AbortSignal.timeout ne retient pas Node : un minuteur garde la boucle vivante le temps du test
  const lent = (url, opts) => new Promise((_, rej) => { const garde = setTimeout(() => {}, 1000); opts.signal.addEventListener('abort', () => { clearTimeout(garde); rej(opts.signal.reason); }); });
  assert.deepEqual(await sonder(coach, lent, 20), { ok: false, detail: 'pas de réponse en 0.02 s' });
  const casse = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await sonder(coach, casse), { ok: false, detail: 'erreur réseau (TypeError)' });
  const bon = async () => new Response('<title>MDLF Coach</title>', { status: 200 });
  assert.equal((await sonder(coach, bon)).ok, true);
});

test('tout va bien : aucun mail, état vide (le KV n\'est pas réécrit)', () => {
  const { etat, evenements } = avancer({}, tousOk(), T0);
  assert.deepEqual(etat, {});
  assert.deepEqual(evenements, []);
});

test('un seul échec : pas d\'alerte (fausse alerte évitée), puis retour sans mail', () => {
  const a = avancer({}, avecCoach(ko(coach)), T0);
  assert.equal(a.evenements.length, 0);
  assert.equal(a.etat[coach.url].echecs, 1);
  const b = avancer(a.etat, tousOk(), T0 + 5 * MIN);
  assert.deepEqual(b.evenements, [], 'jamais signalé en panne : pas de mail de retour');
  assert.deepEqual(b.etat, {});
});

test('deux échecs de suite : un mail de panne, daté du début probable', () => {
  const a = avancer({}, avecCoach(ko(coach)), T0);
  const b = avancer(a.etat, avecCoach(ko(coach)), T0 + 5 * MIN);
  assert.equal(b.evenements.length, 1);
  assert.equal(b.evenements[0].type, 'panne');
  const m = composer(b.evenements);
  assert.equal(m.sujet, 'MDLF : coach.mdlf.app ne répond plus (depuis 10 min)');
  assert.match(m.texte, /code HTTP 503/);
});

test('dédoublonnage : pas de second mail pendant la panne, un rappel par heure au plus', () => {
  let etat = avancer({}, avecCoach(ko(coach)), T0).etat;
  etat = avancer(etat, avecCoach(ko(coach)), T0 + 5 * MIN).etat; // mail de panne ici
  const envoyes = [];
  for (let t = T0 + 10 * MIN; t <= T0 + 5 * MIN + 2 * RAPPEL_MS; t += INTERVALLE_MS) {
    const r = avancer(etat, avecCoach(ko(coach)), t);
    etat = r.etat;
    envoyes.push(...r.evenements.map(e => [e.type, (t - T0) / MIN]));
  }
  assert.deepEqual(envoyes, [['rappel', 65], ['rappel', 125]]);
  assert.equal(etat[coach.url].echecs, 2 + 24);
});

test('retour : un mail « répond de nouveau » et l\'état est remis à zéro', () => {
  let etat = avancer({}, avecCoach(ko(coach)), T0).etat;
  etat = avancer(etat, avecCoach(ko(coach)), T0 + 5 * MIN).etat;
  const r = avancer(etat, tousOk(), T0 + 20 * MIN);
  assert.equal(r.evenements.length, 1);
  assert.equal(r.evenements[0].type, 'retour');
  assert.equal(composer(r.evenements).sujet, 'MDLF : coach.mdlf.app répond de nouveau');
  assert.match(composer(r.evenements).texte, /panne d'environ 25 min/);
  assert.deepEqual(r.etat, {});
  // Une nouvelle panne repart de zéro : encore 2 échecs avant d'alerter
  assert.equal(avancer(r.etat, avecCoach(ko(coach)), T0 + 25 * MIN).evenements.length, 0);
});

test('chaque adresse a son compte ; plusieurs changements = un seul mail', () => {
  const ota = CIBLES[2];
  let etat = avancer({}, CIBLES.map(c => (c === ota ? ko(ota) : ok(c))), T0).etat;
  // coach tombe au 2e passage seulement : ota alerte, coach non
  let r = avancer(etat, CIBLES.map(c => (c === ota ? ko(ota) : c === coach ? ko(coach) : ok(c))), T0 + 5 * MIN);
  assert.deepEqual(r.evenements.map(e => e.cible.nom), ['ota.mdlf.app']);
  r = avancer(r.etat, CIBLES.map(c => (c === ota ? ok(ota) : c === coach ? ko(coach) : ok(c))), T0 + 10 * MIN);
  assert.deepEqual(r.evenements.map(e => [e.type, e.cible.nom]), [['panne', 'coach.mdlf.app'], ['retour', 'ota.mdlf.app']]);
  assert.equal(composer(r.evenements).sujet, 'MDLF : 1 adresse ne répond plus, 1 répond de nouveau');
});

test('cible retirée de la liste : son état disparaît sans mail', () => {
  const essai = { nom: 'essai', url: 'https://mdlf.app/__sonde_test_404', mot: 'x' };
  let etat = avancer({}, [...tousOk(), ko(essai, 'code HTTP 404')], T0).etat;
  etat = avancer(etat, [...tousOk(), ko(essai, 'code HTTP 404')], T0 + 5 * MIN).etat;
  assert.equal(etat[essai.url].panne, true);
  const r = avancer(etat, tousOk(), T0 + 10 * MIN);
  assert.deepEqual(r.evenements, []);
  assert.deepEqual(r.etat, {});
});

test('duree', () => {
  assert.equal(duree(10 * MIN), '10 min');
  assert.equal(duree(65 * MIN), '1 h 05');
  assert.equal(duree(120 * MIN), '2 h');
});

test('MIME : en-têtes simples, sujet accentué encodé, corps UTF-8 en base64', () => {
  const raw = mime({ de: 'sonde@mdlf.app', a: 'x@example.com', sujet: 'MDLF : coach.mdlf.app répond de nouveau', texte: 'Été ✓', date: T0, id: 'abc' });
  const [tete, corps] = raw.split('\r\n\r\n');
  assert.match(tete, /^From: MDLF sonde <sonde@mdlf\.app>\r\nTo: <x@example\.com>\r\n/);
  assert.match(tete, /\r\nSubject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
  assert.match(tete, /\r\nDate: Tue, 01 Dec 2026 10:00:00 \+0000\r\n/);
  assert.match(tete, /\r\nMessage-ID: <abc@mdlf\.app>\r\n/);
  assert.match(tete, /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64$/);
  assert.equal(Buffer.from(corps.replace(/\r\n/g, ''), 'base64').toString('utf8'), 'Été ✓');
  const sujet = tete.match(/Subject: =\?UTF-8\?B\?(.+)\?=/)[1];
  assert.equal(Buffer.from(sujet, 'base64').toString('utf8'), 'MDLF : coach.mdlf.app répond de nouveau');
  assert.ok(!raw.split('\r\n').some(l => l.length > 998), 'lignes de 998 caractères au plus');
});

// Faux environnement Cloudflare pour passage()
function env({ envoiCasse = false, essai } = {}) {
  const kv = new Map();
  const envoyes = [];
  let ecritures = 0;
  return {
    kv, envoyes, ecritures: () => ecritures,
    e: {
      DESTINATAIRE: 'x@example.com',
      CIBLE_ESSAI: essai,
      ETAT: { get: async k => kv.get(k) ?? null, put: async (k, v) => { ecritures++; kv.set(k, v); } },
      MAIL: { send: async m => { if (envoiCasse) throw new Error('E_RECIPIENT_NOT_ALLOWED'); envoyes.push(m); } },
    },
  };
}

test('passage : bout à bout avec la cible d\'essai, envoi par MAIL, une écriture KV par changement', async t => {
  const essai = 'https://mdlf.app/__sonde_test_404';
  t.mock.method(globalThis, 'fetch', async url => (url === essai
    ? new Response('Not found', { status: 404 })
    : new Response('MDLF Training MDLF Coach "runtime" "ok":true', { status: 200 })));
  t.mock.method(console, 'log', () => {});
  const f = env({ essai });
  assert.equal(cibles(f.e).length, 6);
  await passage(f.e, T0);
  assert.equal(f.envoyes.length, 0);
  await passage(f.e, T0 + 5 * MIN);
  assert.equal(f.envoyes.length, 1);
  assert.equal(f.envoyes[0].from, 'sonde@mdlf.app');
  assert.equal(f.envoyes[0].to, 'x@example.com');
  assert.match(f.envoyes[0].raw, /To: <x@example\.com>/);
  await passage(f.e, T0 + 10 * MIN);
  assert.equal(f.envoyes.length, 1, 'pas de doublon');
  const ecrites = f.ecritures();
  // Cible retirée : état vidé, aucun mail
  delete f.e.CIBLE_ESSAI;
  await passage(f.e, T0 + 15 * MIN);
  assert.equal(f.envoyes.length, 1);
  assert.equal(f.kv.get('etat'), '{}');
  await passage(f.e, T0 + 20 * MIN);
  assert.equal(f.ecritures(), ecrites + 1, 'tout va bien : plus aucune écriture');
});

test('passage : envoi en échec, l\'état n\'est pas gardé et le passage suivant réessaie', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('erreur', { status: 502 }));
  t.mock.method(console, 'log', () => {});
  const f = env({ envoiCasse: true });
  await passage(f.e, T0);
  await assert.rejects(passage(f.e, T0 + 5 * MIN), /E_RECIPIENT_NOT_ALLOWED/);
  const etat = JSON.parse(f.kv.get('etat'));
  assert.equal(Object.values(etat)[0].echecs, 1, 'compte resté à 1 : la panne sera re-signalée');
  f.e.MAIL.send = async m => f.envoyes.push(m);
  await passage(f.e, T0 + 10 * MIN);
  assert.equal(f.envoyes.length, 1);
  assert.match(f.envoyes[0].raw, /Subject: =\?UTF-8\?B\?/);
});

test('passage : sans KV, erreur claire plutôt que des alertes fausses', async () => {
  await assert.rejects(passage({ MAIL: {} }, T0), /KV ETAT absent/);
});
