// ═══════════════════════════════════════════════════════════
//  Tests unitaires de la logique pure (sans navigateur)
//  Lancer depuis la racine du dépôt : node tests/unit/run.mjs
// ═══════════════════════════════════════════════════════════
//
// Les scripts de l'app sont des scripts classiques qui partagent la portée globale : on les
// charge dans l'ordre de index.html, dans un même contexte vm, avec un window, un document et
// un localStorage réduits au minimum. Les fonctions déclarées deviennent des propriétés du
// contexte ; les variables let/const (data, KEY…) se lisent et s'écrivent avec run().

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Scripts nécessaires, dans l'ordre de chargement de index.html
const SCRIPTS = [
  'js/platform/native.js',
  'js/platform/checkin-media-native.js',
  'js/core/util.js',
  'js/data/platform-texts.js',
  'js/data/programmes.js',
  'js/data/tempo.js',
  'js/data/grips.js',
  'js/data/session-order.js',
  'js/data/supersets.js',
  'js/data/machine-track.js',
  'js/data/plates.js',
  'js/data/warmup.js',
  'js/data/blocks.js',
  'js/data/intensif.js',
  'js/data/unilateral.js',
  'js/data/coach-presc.js',
  'js/data/rir.js',
  'js/data/notes.js',
  'js/data/strength-standards.js',
  'js/data/strength-levels.js',
  'js/data/body-measures.js',
  'js/data/food-portions.js',
  'js/data/nutrition.js',
  'js/data/diet-estimate.js',
  'js/data/shopping.js',
  'js/data/water.js',
  'js/data/defis.js',
  'js/data/design.js',
  'js/data/plan-aliases.js',
  'js/data/store.js',
  'js/data/clock-seen.js',
  'js/data/records.js',
  'js/data/accessors.js',
  'js/data/goals.js',
  'js/data/backup.js',
  'js/data/sync.js',
  'js/data/sync-programmes.js',
  'js/data/account-auth.js',
  'js/data/account.js',
  'js/data/age-range.js',
  'js/data/social.js',
  'js/data/social-reactions.js',
  'js/data/comments.js',
  'js/data/coach.js',
  'js/data/coach-sent.js',
  'js/data/coach-form.js',
  'js/data/coach-share.js',
  'js/data/coach-chat.js',
  'js/data/visio.js',
  'js/data/visio-rtc.js',
  'js/data/visio-voip.js',
  'js/data/coach-diet.js',
  'js/data/diet-share.js',
  'js/data/checkins.js',
  'js/data/checkin-student.js',
  'js/data/coach-plan.js',
  'js/data/coach-progress.js',
  'js/data/coach-ex-progress.js',
  'js/data/coach-checkin-send.js',
  'js/data/referral.js',
  'js/data/plans.js',
  'js/data/min-build.js',
  'js/data/access.js',
  'js/data/coach-pro.js',
  'js/data/coach-poster.js',
  'js/data/newsletter.js',
  'js/data/legal-links.js',
  'js/data/strava.js',
  'js/data/push.js',
  'js/data/prog-share.js',
  'js/data/trash.js',
  'js/data/muscles.js',
  'js/data/exercise-catalogue.js',
  'js/data/body-parts.js',
  'js/data/exercise-parts.js',
  'js/data/atlas.js',
  'js/data/measures.js',
  'js/data/import-csv.js',
  'js/data/plan-grammar.js',
  'js/data/plan-phonetic.js',
  'js/data/plan-match.js',
  'js/data/plan-table.js',
  'js/data/plan-blocks.js',
  'js/data/plan-parser.js',
  'js/data/plan-dictation.js',
  'js/data/plan-ai.js',
  'js/data/import-measures.js',
  'js/data/progress-photos.js',
  'js/data/photo-vault.js',
  'js/data/coach-photos.js',
  'js/data/checkin-media.js',
  'js/data/photo-link.js',
  'js/data/photo-link-phone.js',
  'js/data/profile-photo.js',
  'js/data/session-review.js',
  'js/data/coach-week.js',
  'js/data/health-workouts.js',
  'js/data/health-export.js',
  'js/data/health-sleep.js',
  'js/data/health-days.js',
  'js/data/effort-clock.js',
  'js/data/exercise-moves.js',
  'js/data/exercise-howto.js',
  'js/data/exercise-videos.js',
  'js/data/exercise-anims.js',
  'js/data/muscle-load.js',
  'js/data/recap.js',
  'js/data/app-icons.js',
  'js/data/guide.js',
  'js/data/onboarding.js',
  'js/data/tour.js',
  'js/data/my-programmes.js',
  'js/data/program-generator.js',
  'js/data/food-swap.js',
  'js/data/food-scan.js',
  'js/ui/forms.js',
  'js/ui/body-map.js',
  'js/ui/body-tip.js',
  'js/ui/visio-sound.js',
  'js/ui/body-zoom.js',
  'js/ui/medal.js',
  'js/app/actions.js',
  'js/ui/exercise-video.js',
  'js/features/rest-activity.js',
  'js/features/apple-services.js',
  'js/app/live-update.js',
  'js/features/share-stats.js',
  'js/features/share-canvas.js',
  'js/features/recap-canvas.js',
  'js/features/coach-poster-art.js',
  'js/features/dashboard.js',
  'js/features/session.js',
  'js/features/session-sheets.js',
  'js/features/blocks-ui.js',
  'js/features/grip-ui.js',
  'js/features/session-notes.js',
  'js/features/session-order-ui.js',
  'js/features/session-tools.js',
  'js/features/summary.js',
  'js/features/settings.js',
  'js/features/progress.js',
  'js/features/progress-muscles.js',
  'js/features/muscles.js',
  'js/features/progress-atlas.js',   // atlas de Progrès (atlasBoxHtml : page de groupe)
  'js/features/watch.js',
  'js/features/home-widget.js',
  'js/features/siri.js',
  'js/features/nutrition-ui.js',   // carte Nutrition de l'accueil (nutritionHomeCard)
  'js/features/water-ui.js',       // ligne Eau de cette carte (waterHomeRowHtml)
  'js/features/defis-ui.js',       // section Défis de l'accueil, fiche, rappels (defiReminderPlan)
];

// ── Environnement simulé ────────────────────────────────────

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}

const toasts = [];
// Contexte de l'app : tous les SCRIPTS chargés dans un « realm » neuf. Le contexte principal des tests en est un ;
// les tests à plusieurs appareils (deux-appareils.mjs, version-avant.mjs) en créent un par appareil, chacun avec son
// stockage, ses minuteries et son horloge (over : valeurs qui remplacent celles par défaut). scripts : liste à charger,
// extra : scripts chargés après (écrans de la séance, seance-proprietes.mjs), root : racine d'où les lire (une version
// d'avant extraite par git, version-avant.mjs)
const SOURCES = new Map();
function appContext(over = {}, { scripts = SCRIPTS, extra = [], root = ROOT } = {}) {
  const box = {
    console,
    AbortController, setTimeout, clearTimeout,   // vérification des mises à jour à chaud
    SCREENS: new Map(),     // écrans déclarés par js/features/nutrition-ui.js (routeur hors de ce contexte)
    setInterval: () => 0,   // passage de minuit de Nutrition (js/features/nutrition-ui.js) : jamais lancé ici
    atob,                                        // lecture des jetons du compte (jwtPayload)
    btoa, TextEncoder, TextDecoder, Blob, crypto: globalThis.crypto,   // coffre à photos (js/data/photo-vault.js)
    localStorage: new MemoryStorage(),
    navigator: {},
    document: { querySelector: () => null, getElementById: () => null },
    // Seule dépendance hors donnée : le toast « Stockage plein » de save() (js/core/dialogs.js)
    showToast: (msg, opts = {}) => { toasts.push({ msg, ...opts }); },
    announce: () => {},   // annonces VoiceOver (js/core/dialogs.js, hors de ce contexte)
    makeReorderable: () => {},   // glisser pour réordonner (js/ui/reorder.js, hors de ce contexte : accueil « Changer l'ordre »)
    ...over,
  };
  box.window = box;
  const c = vm.createContext(box);
  for (const file of [...scripts, ...extra]) {
    const full = path.join(root, file);
    if (!SOURCES.has(full)) SOURCES.set(full, fs.readFileSync(full, 'utf8'));
    vm.runInContext(SOURCES.get(full), c, { filename: file });
  }
  return c;
}
const ctx = appContext();

const run = code => vm.runInContext(code, ctx);
const app = ctx;

// Les objets du contexte viennent d'un autre « realm » : on compare leur JSON
const sameJSON = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

function reset({ unit = 'kg' } = {}) {
  ctx.localStorage.clear();
  toasts.length = 0;
  run('data = makeDefaultData(); data.schema = SCHEMA; dataBroken = false;');
  run(`data.unit = ${JSON.stringify(unit)};`);
}

// ── Mini-exécuteur ──────────────────────────────────────────

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// Espace fine insécable des milliers (fr-FR) et espace insécable
const NNBSP = ' ';
const NBSP  = ' ';

// ── Formats : nombres et charges ────────────────────────────

test('lastPerf : exercice déjà fait dans un autre programme, « Avant » repris par le nom', () => {
  const d = { history: [
    { id: 'b', date: 2, programme: 'ppl', category: 'pull', exercises: [{ exId: 'x1', name: 'Curl marteau', sets: [{ weight: '16', reps: '10' }] }] },
    { id: 'a', date: 1, programme: 'ppl', category: 'push', exercises: [{ exId: 'x2', name: 'Dips', sets: [{ weight: '5', reps: '8' }] }] },
  ] };
  // Même séance : la règle d'avant
  assert.equal(app.lastPerf('ppl', 'push', { exId: 'x2', name: 'Dips' }, d).h.id, 'a');
  // Nouveau programme, autre identifiant, même nom (casse et accents ignorés) : la dernière fois ailleurs
  const r = app.lastPerf('u_mon_prog', 'jour1', { exId: 'neuf', name: 'curl MARTEAU' }, d);
  assert.equal(r?.ex.sets[0].weight, '16');
  assert.equal(app.lastPerf('u_mon_prog', 'jour1', { exId: 'neuf', name: 'Squat' }, d), null, 'jamais fait : rien');
});

test('fmtNum : virgule décimale, milliers, entrée texte', () => {
  assert.equal(app.fmtNum(32.5), '32,5');
  assert.equal(app.fmtNum('32.5'), '32,5');
  assert.equal(app.fmtNum('32,5'), '32,5');
  assert.equal(app.fmtNum(1234.5), `1${NNBSP}234,5`);
  assert.equal(app.fmtNum(1.23456), '1,23');
  assert.equal(app.fmtNum(12.345, 1), '12,3');
  assert.equal(app.fmtNum(''), '');
  assert.equal(app.fmtNum('abc'), '');
  assert.equal(app.fmtNum(null), '');
});

test('toUnitW : kg arrondi au centième, lbs au dixième, vide → null', () => {
  reset();
  assert.equal(app.toUnitW('32.5'), 32.5);
  assert.equal(app.toUnitW(32.456), 32.46);
  assert.equal(app.toUnitW(''), null);
  assert.equal(app.toUnitW(null), null);
  assert.equal(app.toUnitW(undefined), null);
  assert.equal(app.toUnitW('abc'), null);
  assert.equal(app.toUnitW(0), 0);
  reset({ unit: 'lbs' });
  assert.equal(app.toUnitW(100), 220.5);
  assert.equal(app.toUnitW('20'), 44.1);
});

test('fmtW : texte à la française, sans unité', () => {
  reset();
  assert.equal(app.fmtW('32.5'), '32,5');
  assert.equal(app.fmtW(80), '80');
  assert.equal(app.fmtW(1000), `1${NNBSP}000`);
  assert.equal(app.fmtW(''), '');
  assert.equal(app.fmtW(null), '');
  reset({ unit: 'lbs' });
  assert.equal(app.fmtW(100), '220,5');
  assert.equal(app.fmtW(500), `1${NNBSP}102,3`);
});

test('fmtW plain : valeur de champ, virgule sans séparateur de milliers', () => {
  reset();
  assert.equal(app.fmtW('32.5', { plain: true }), '32,5');
  assert.equal(app.fmtW(1000, { plain: true }), '1000');
  assert.equal(app.fmtW('', { plain: true }), '');
  reset({ unit: 'lbs' });
  assert.equal(app.fmtW(500, { plain: true }), '1102,3');
  // Relue telle quelle par la validation de saisie
  assert.equal(app.num(app.fmtW(500, { plain: true }), 0, 3000), 1102.3);
});

test('storeW : saisie dans l\'unité affichée → kg stocké, aller-retour exact', () => {
  reset();
  assert.equal(app.storeW('32,5'), '32.5');
  assert.equal(app.storeW(''), '');
  assert.equal(app.storeW('abc'), '');
  reset({ unit: 'lbs' });
  for (const lbs of ['45', '135', '102.5', '1102,3']) {
    assert.equal(app.fmtW(app.storeW(lbs), { plain: true }), lbs.replace('.', ','), `aller-retour ${lbs} lbs`);
  }
});

test('fmtVolume : toujours en kg ou en lbs, jamais en tonnes (retour du 26/11)', () => {
  const sp = v => v.replace(/[\u00a0\u202f]/g, ' ');
  reset();
  assert.equal(sp(app.fmtVolume(0)), '0 kg');
  assert.equal(sp(app.fmtVolume(850.4)), '850 kg');
  assert.equal(sp(app.fmtVolume(4200)), '4 200 kg');
  assert.equal(sp(app.fmtVolume(12400)), '12 400 kg');
  assert.ok(app.fmtVolume(4200).includes('\u00a0kg'), 'espace insécable avant l\'unité');
  reset({ unit: 'lbs' });
  assert.equal(sp(app.fmtVolume(0)), '0 lbs');
  assert.equal(sp(app.fmtVolume(100)), '220 lbs');
  assert.equal(sp(app.fmtVolume(10000)), '22 046 lbs');
});

test('setTxt / bestSet : meilleure série affichée', () => {
  reset();
  const b = app.bestSet([{ weight: '30', reps: '10' }, { weight: '32.5', reps: '8' }, { weight: '32.5', reps: '6' }, { weight: '40', reps: '0' }]);
  assert.equal(b.w, 32.5);
  assert.equal(b.r, 8);
  assert.equal(app.setTxt(b), '32,5 kg × 8');
  assert.equal(app.setTxt(app.bestSet([{ weight: '', reps: '12' }])), '12 reps');
  assert.equal(app.setTxt(null), '');
  assert.equal(app.bestSet([]), null);
});

// ── Accueil : cibles du jour, semaine, objectif ─────────────

function seedPull(sets, extra = {}) {
  run(`data.activeProgramme = 'ppl';
    data.programmes.ppl.exercises.pull = [{ id: 'row', name: 'Rowing', sets: 3, ...${JSON.stringify(extra)} }];
    data.history = [{ id: 'h1', programme: 'ppl', category: 'pull', date: Date.now() - 86400000, duration: 3000000,
      exercises: [{ exId: 'row', name: 'Rowing', sets: ${JSON.stringify(sets)} }] }];`);
  return run("data.programmes.ppl.exercises.pull[0]");
}

test('exerciseTarget : +1 rep sous le haut de la fourchette, palier de charge au-dessus', () => {
  reset();
  let ex = seedPull([{ weight: '30', reps: '10' }, { weight: '32', reps: '9' }, { weight: '32', reps: '8' }]);
  sameJSON(app.exerciseTarget('pull', ex), { text: '32 kg × 10', gain: '1 rep', before: '32 kg × 9' }, 'dernière fois : la meilleure série');
  ex = seedPull([{ weight: '32', reps: '12' }, { weight: '32', reps: '12' }, { weight: '32', reps: '12' }]);
  sameJSON(app.exerciseTarget('pull', ex), { text: '34,5 kg × 8', gain: '2,5 kg', before: '32 kg × 12' }, 'charge augmentée : 4 reps sous le haut de la fourchette');
  ex = seedPull([{ weight: '32', reps: '8' }, { weight: '32', reps: '8' }], { repMax: 8 });
  sameJSON(app.exerciseTarget('pull', ex), { text: '34,5 kg × 8', gain: '2,5 kg', before: '32 kg × 8' }, 'reps fixes (8) : gardées avec la nouvelle charge');
  ex = seedPull([{ weight: '', reps: '15' }]);
  sameJSON(app.exerciseTarget('pull', ex), { text: '16 reps', gain: '1 rep', before: '15 reps' }, 'poids du corps : jamais de palier de charge');
  run('data.history = []');
  sameJSON(app.exerciseTarget('pull', ex), { text: '3 séries', gain: '', before: '' }, 'jamais fait');
});

test('exerciseTarget en lbs : palier de 5 lb', () => {
  reset({ unit: 'lbs' });
  // 40 kg (88,2 lb) : 5 lb font + 6 %, la charge monte (à 20 kg, + 11 % : des reps d'abord, progression.mjs)
  const ex = seedPull([{ weight: '40', reps: '12' }, { weight: '40', reps: '12' }]);
  const t = app.exerciseTarget('pull', ex);
  assert.equal(t.gain, '5 lb');
  assert.equal(t.text, '93,2 lbs × 8');
});

test('weekStats : séances depuis lundi seulement', () => {
  reset();
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  run(`data.history = [
    { id: 'a', programme: 'ppl', category: 'push', date: ${monday} + 3600000, exercises: [{ name: 'X', sets: [{ weight: '100', reps: '10' }] }] },
    { id: 'b', programme: 'ppl', category: 'pull', date: ${monday} - 3 * 86400000, exercises: [{ name: 'X', sets: [{ weight: '100', reps: '20' }] }] },
    { id: 'c', programme: 'ppl', category: 'legs', date: ${monday} - 40 * 86400000, exercises: [{ name: 'X', sets: [{ weight: '100', reps: '99' }] }] }];`);
  const ws = app.weekStats();
  assert.equal(ws.count, 1);
  assert.equal(ws.volume, undefined, 'volume de la semaine plus affiché : plus calculé');
  assert.equal(ws.days[0].length, 1, 'séance du lundi dans la première colonne');
  assert.equal(ws.days.flat().length, 1, 'semaines précédentes ignorées');
});

test('weekLine : séances du mois et de l\'année, rien de décourageant', () => {
  reset();
  const line = (month, year) => app.weekLine({ month, year });
  assert.equal(line(0, 0), '', 'aucune séance : ligne absente');
  assert.equal(line(9, 87), '9 séances ce mois · 87 cette année');
  assert.equal(line(1, 1), '1 séance ce mois', 'janvier : l\'année répéterait le mois');
  assert.equal(line(0, 12), '12 séances cette année', 'mois vide : pas de « 0 séance »');
  assert.equal(line(0, 1), '1 séance cette année');
  assert.ok(!/affil|série/.test(line(2, 5)), 'plus de série de semaines');
});

test('historyTotals : mois et année du calendrier local, total', () => {
  reset();
  const now = new Date(2026, 9, 26, 12).getTime();
  const at = (y, m, d) => new Date(y, m, d, 12).getTime();
  run(`data.history = ${JSON.stringify([at(2026, 9, 1), at(2026, 9, 25), at(2026, 0, 3), at(2025, 9, 20)].map((date, i) => ({ id: 'h' + i, date, exercises: [] })))}`);
  const t = app.historyTotals(now);
  assert.equal(t.month, 2); assert.equal(t.year, 3); assert.equal(t.total, 4);
  assert.equal(run('typeof computeStreak'), 'undefined', 'série de semaines supprimée');
});

test('weeklyGoal : séances du programme par défaut, réglage borné par sanitizeData', () => {
  reset();
  run("data.activeProgramme = 'ppl'");
  assert.equal(app.weeklyGoal(), 3);
  run('data.weeklyGoal = 5');
  assert.equal(app.weeklyGoal(), 5);
  const d = app.sanitizeData({ ...run('data'), weeklyGoal: 12 });
  assert.equal(d.weeklyGoal, undefined, 'hors bornes : retour à l\'automatique');
  assert.equal(app.sanitizeData({ ...run('data'), weeklyGoal: '4' }).weeklyGoal, 4);
});

test('sessionMinutes : médiane des dernières séances, sinon 2,5 min par série', () => {
  reset();
  seedPull([{ weight: '30', reps: '10' }]);
  assert.equal(app.sessionMinutes('pull'), 50);
  run('data.history = []');
  assert.equal(app.sessionMinutes('pull'), 10, '3 séries × 2,5 min arrondi à 5');
});

// ── Formats : durées et dates ───────────────────────────────

test('fmtClock : chrono de séance', () => {
  assert.equal(app.fmtClock(0), '0:00');
  assert.equal(app.fmtClock(12_000), '0:12');
  assert.equal(app.fmtClock(42 * 60_000 + 7_000), '42:07');
  assert.equal(app.fmtClock(3_727_000), '1:02:07');
  assert.equal(app.fmtClock(999), '0:00');
  assert.equal(app.fmtClock(-5_000), '0:00');
  assert.equal(app.fmtClock(undefined), '0:00');
});

test('fmtRest : repos en secondes, minutes au-delà d\'une heure', () => {
  assert.equal(app.fmtRest(90), '1:30');
  assert.equal(app.fmtRest(45), '0:45');
  assert.equal(app.fmtRest(44.6), '0:45');
  assert.equal(app.fmtRest(0), '0:00');
  assert.equal(app.fmtRest(-10), '0:00');
  assert.equal(app.fmtRest(NaN), '0:00');
  assert.equal(app.fmtRest(4500), '75:00');
});

test('fmtRestSpoken : temps de repos en toutes lettres pour VoiceOver', () => {
  assert.equal(app.fmtRestSpoken(105), '1 minute 45');
  assert.equal(app.fmtRestSpoken(120), '2 minutes');
  assert.equal(app.fmtRestSpoken(45), '45 secondes');
  assert.equal(app.fmtRestSpoken(1), '1 seconde');
  assert.equal(app.fmtRestSpoken(0), '0 seconde');
  assert.equal(app.fmtRestSpoken(-3), '0 seconde');
});

test('fmtDuration : durée en toutes lettres', () => {
  assert.equal(app.fmtDuration(42 * 60_000), `42${NBSP}min`);
  assert.equal(app.fmtDuration(69 * 60_000), `1${NBSP}h${NBSP}09`);
  assert.equal(app.fmtDuration(59_999), `0${NBSP}min`);
  assert.equal(app.fmtDuration(-1), `0${NBSP}min`);
});

test('fmtDate : relatif par défaut, styles nommés', () => {
  const now = new Date();
  assert.equal(app.fmtDate(Date.now()), 'Aujourd\'hui');
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12).getTime();
  assert.equal(app.fmtDate(yesterday), 'Hier');
  const old = new Date(2025, 9, 9, 14, 5).getTime(); // jeudi 9 octobre 2025
  assert.equal(app.fmtDate(old), now.getFullYear() === 2025 ? 'jeu. 9 oct.' : 'jeu. 9 oct. 2025');
  assert.equal(app.fmtDate(old, 'long'), 'jeudi 9 octobre 2025');
  assert.equal(app.fmtDate(old, 'day'), 'jeudi 9 octobre');
  assert.equal(app.fmtDate(old, 'short'), '9 oct.');
  assert.equal(app.fmtDate(old, 'month'), 'octobre 2025');
  assert.equal(app.fmtDate(new Date(old), 'month'), 'octobre 2025', 'accepte un objet Date');
  assert.equal(app.fmtTime(old), '14:05');
  assert.equal(app.localISO(old), '2025-10-09');
});

// ── 1RM ─────────────────────────────────────────────────────

test('calc1RM : formule d\'Epley arrondie au dixième, bornes', () => {
  assert.equal(app.calc1RM(100, 1), 100, 'une répétition : la charge elle-même (nuit du 06/12, c\'était 103,3)');
  assert.equal(app.calc1RM(140, 1), 140);
  assert.equal(app.calc1RM('100', '10'), 133.3);
  assert.equal(app.calc1RM('32.5', '8'), 41.2);
  assert.equal(app.calc1RM(100, 12), 140);
  assert.equal(app.calc1RM(100, 13), null, 'au-delà de 12 reps : pas d\'estimation');
  assert.equal(app.calc1RM(0, 5), null);
  assert.equal(app.calc1RM('', 5), null);
  assert.equal(app.calc1RM(100, 0), null);
});

test('recomputePRFromHistory : record, 1RM et dernière série', () => {
  reset();
  const d = run('data');
  const ex = d.programmes.ppl.exercises.push[0];
  d.history = [
    { id: 'h2', date: 2000, programme: 'ppl', category: 'push', exercises: [{ exId: ex.id, name: ex.name, sets: [{ weight: '30', reps: '10' }] }] },
    { id: 'h1', date: 1000, programme: 'ppl', category: 'push', exercises: [{ exId: ex.id, name: ex.name, sets: [{ weight: '32.5', reps: '6' }] }] },
  ];
  app.recomputePRFromHistory(d);
  sameJSON(ex.pr, { weight: '32.5', reps: '6' });
  assert.equal(ex.est1RM, 40);
  assert.equal(ex.lastWeight, '30', 'dernière série = séance la plus récente');
  assert.equal(ex.lastReps, '10');
});

// ── Saisie ──────────────────────────────────────────────────

test('num : virgule, bornes, entiers, vide', () => {
  assert.equal(app.num('32,5', 0, 100), 32.5);
  assert.equal(app.num(' 12 ', 0, 100), 12);
  assert.equal(app.num('', 0, 100), null);
  assert.equal(app.num(null, 0, 100), null);
  assert.equal(app.num('abc', 0, 100), null);
  assert.equal(app.num('101', 0, 100), null);
  assert.equal(app.num('-1', 0, 100), null);
  assert.equal(app.num('8.5', 0, 100, true), null);
  assert.equal(app.num('8', 0, 100, true), 8);
  assert.equal(app.num('Infinity', 0, Infinity), null);
});

test('num : écriture décimale simple seulement (hexadécimal, exposant, séparateurs multiples refusés)', () => {
  // Number() acceptait ces formes : « 0x14 » valait 20 kg, « 1e3 » 1000 kg (audit du 12/11, m3)
  for (const bad of ['0x14', '1e3', '1E3', '2,5,5', '1.2.3', '12abc', '1 000', '--1', '0b101', '0o7', '½', '١٢'])
    assert.equal(app.num(bad, 0, 1e6), null, bad);
  assert.equal(app.num('1,000', 0, 1000), 1, 'virgule décimale à la française');
  assert.equal(app.num(',5', 0, 10), 0.5);
  assert.equal(app.num('12,', 0, 100), 12);
  assert.equal(app.num('+3', 0, 10), 3);
  assert.equal(app.num('-2,5', -10, 10), -2.5);
  // Valeurs déjà numériques (données stockées, horodatages) : inchangées, bornes toujours appliquées
  assert.equal(app.num(1_700_000_000_000, 1_577_836_800_000, 4_102_444_800_000, true), 1_700_000_000_000);
  assert.equal(app.num(12.3456, 0, 100), 12.3456);
  assert.equal(app.num(NaN, 0, 100), null);
  assert.equal(app.num(Infinity, 0, Infinity), null);
  assert.equal(app.num(8.5, 0, 100, true), null);
});

test('cleanReps : chiffres seuls, séparateurs gardés pour être refusés (collage, clavier externe)', () => {
  assert.equal(app.cleanReps('12'), '12');
  assert.equal(app.cleanReps('abc'), '');
  assert.equal(app.cleanReps('1e3'), '13');
  assert.equal(app.cleanReps(' 1 0 '), '10');
  assert.equal(app.cleanReps('8,5'), '8,5');   // gardé pour être refusé, jamais 85 reps (SB-455, seance-extremes.mjs)
  assert.equal(app.cleanReps('<img src=x>'), '');
  assert.equal(app.cleanReps(null), '');
  assert.equal(app.cleanReps('123456'), '1234', 'quatre chiffres au plus (3600 s)');
});

test('weightOk : vide accepté (poids du corps), plafond 1000 kg / 2204,6 lbs', () => {
  reset();
  assert.equal(app.weightOk(''), true);
  assert.equal(app.weightOk('  '), true);
  assert.equal(app.weightOk('32,5'), true);
  assert.equal(app.weightOk('1000'), true);
  assert.equal(app.weightOk('1000,5'), false);
  assert.equal(app.weightOk('-1'), false);
  assert.equal(app.weightOk('abc'), false);
  for (const bad of ['0x14', '1e3', '1,000', '2,5,5', '32,555', '10000', '1 0'])
    assert.equal(app.weightOk(bad), false, `charge « ${bad} » refusée`);
  assert.equal(app.weightOk('32,25'), true);
  assert.equal(app.weightOk('0'), true);
  assert.equal(app.weightMsg(), 'Poids entre 0 et 1000 kg');
  reset({ unit: 'lbs' });
  assert.equal(app.weightOk('2204,6'), true);
  assert.equal(app.weightOk('2205'), false);   // 1000,17 kg : effacée au chargement suivant (SB-454)
  assert.equal(app.weightMsg(), 'Poids entre 0 et 2204,6 lbs');
});

// ── Nettoyage et migrations ─────────────────────────────────

// Donnée de schéma 2 (avant les exId), avec des valeurs abîmées
function legacyData() {
  return {
    activeProgramme: 'ppl',
    programmes: {
      ppl: {
        exercises: { push: [{ id: 'e1', name: 'Développé couché', sets: '4' }, { name: '' }, 'abc'], pull: 'abc' },
        timers: { push: 'x', pull: 1000 },
      },
      broken: 42,
    },
    defaultRest: '9999',
    unit: 'stone',
    history: [
      { date: '1700000000000', category: 'push', exercises: [{ name: 'developpe  COUCHE', sets: [{ weight: '80', reps: '8' }, { weight: 'abc', reps: '5' }, { reps: 'x' }] }] },
      { date: 1700100000000, category: 'push', exercises: [{ name: 'Inconnu', sets: [{ weight: 10, reps: 12 }] }] },
      { date: 'pas une date', category: 'push', exercises: [] },
      null,
    ],
  };
}

test('sanitizeData : retire ce qui ferait planter, garde le reste', () => {
  const d = app.sanitizeData(legacyData());
  sameJSON(Object.keys(d.programmes), ['ppl']);
  const push = d.programmes.ppl.exercises.push;
  assert.equal(push.length, 1);
  assert.equal(push[0].sets, 4);
  sameJSON(d.programmes.ppl.exercises.pull, []);
  assert.equal(d.programmes.ppl.timers.push, null);
  assert.equal(d.programmes.ppl.timers.pull, 1000);
  sameJSON(d.programmes.ppl.cooldowns, {});
  assert.equal(d.defaultRest, 90);
  assert.equal(d.unit, 'kg');
  assert.equal(d.history.length, 2, 'séance sans date lisible et entrée nulle retirées');
  assert.equal(d.history[0].date, 1700000000000, 'date texte convertie');
  sameJSON(d.history[0].exercises[0].sets, [{ weight: '80', reps: '8' }, { weight: '', reps: '5' }]);
  assert.equal(d.history[1].exercises[0].sets[0].reps, '12');
  assert.ok(d.history.every(h => typeof h.id === 'string' && h.id));
});

test('normalizeData : migration vers le schéma 3 (exId) et sauvegarde ppl_v2_backup', () => {
  reset();
  const raw = JSON.stringify(legacyData());
  const d = app.normalizeData(JSON.parse(raw), raw);
  assert.equal(d.schema, run('SCHEMA'));
  assert.equal(ctx.localStorage.getItem('ppl_v2_backup'), raw, 'texte d\'origine sauvegardé tel quel');
  assert.equal(d.history[0].date > d.history[1].date, true, 'historique trié du plus récent au plus ancien');
  const byName = Object.fromEntries(d.history.map(h => [h.exercises[0].name, h.exercises[0].exId]));
  assert.equal(byName['developpe  COUCHE'], 'e1', 'rattaché à l\'exercice du programme par nom normalisé');
  assert.equal(byName['Inconnu'], 'n:inconnu');
  assert.equal(d.soundOn, true);
  assert.equal(d.vibrateOn, true);
  sameJSON(d.userProgrammes, {});
  sameJSON(d.programmes.ppl.exercises.push[0].pr, { weight: '80', reps: '8' }, 'records recalculés');
});

test('normalizeData + sanitizeData : idempotents', () => {
  reset();
  const once  = app.sanitizeData(app.normalizeData(legacyData()));
  const first = JSON.stringify(once);
  const twice = app.sanitizeData(app.normalizeData(JSON.parse(first)));
  assert.equal(JSON.stringify(twice), first);
  const fresh = JSON.stringify(run('data'));
  assert.equal(JSON.stringify(app.sanitizeData(app.normalizeData(JSON.parse(fresh)))), fresh, 'donnée neuve inchangée');
});

test('loadData : migration depuis ppl_v1', () => {
  reset();
  ctx.localStorage.setItem('ppl_v1', JSON.stringify({
    exercises: { push: [{ id: 'e1', name: 'Dips', sets: 3 }] },
    defaultRest: 120,
    history: [{ id: 'h1', date: 1700000000000, category: 'push', exercises: [{ name: 'Dips', sets: [{ weight: '', reps: '10' }] }] }],
  }));
  const d = app.loadData();
  assert.equal(d.schema, run('SCHEMA'));
  assert.equal(d.defaultRest, 120);
  assert.equal(d.history[0].programme, 'ppl');
  assert.equal(d.history[0].exercises[0].exId, 'e1');
  sameJSON(d.programmes.ppl.timers, { push: null, pull: null, legs: null });
});

test('loadData : stockage vide → donnée par défaut, stockage illisible → exception', () => {
  reset();
  const d = app.loadData();
  assert.equal(d.schema, run('SCHEMA'));
  assert.equal(d.activeProgramme, 'ppl');
  assert.equal(d.programmes.ppl.exercises.push.length, 6);
  ctx.localStorage.setItem('ppl_v2', '{pas du json');
  assert.throws(() => app.loadData());
});

// ── Import ──────────────────────────────────────────────────

test('importText : fichier invalide refusé sans rien modifier', () => {
  reset();
  run('data.history.push({ id: "h1", date: 1, category: "push", exercises: [] }); save();');
  const before = ctx.localStorage.getItem('ppl_v2');
  for (const text of ['pas du json', 'null', '42', '{"foo":1}', JSON.stringify({ programmes: {}, activeProgramme: 'ppl', history: [{ date: 'x' }] })]) {
    sameJSON(app.importText(text), { ok: false, reason: 'invalid' }, text);
  }
  assert.equal(toasts.length, 0, 'aucun effet d\'écran');
  assert.equal(ctx.localStorage.getItem('ppl_v2'), before);
  assert.equal(run('data.history.length'), 1);
});

test('sanitizeData : champs facultatifs d\'exercice bornés (audit 18/10 : XSS par repMax)', () => {
  const d = app.sanitizeData({ programmes: { ppl: { exercises: { push: [
    { name: 'A', sets: 3, repMax: '12"><img src=x onerror=alert(1)>', rest: '9999', target: 'abc',
      muscles: ['chest', 'chest', '<b>', 42, 'x'.repeat(5000), ...Array(40).fill('triceps')] },
    { name: 'B', sets: 3, repMax: '15', rest: '120', target: '82.5', muscles: 'chest' },
  ] } } }, history: [] });
  const [a, b] = d.programmes.ppl.exercises.push;
  assert.equal(a.repMax, undefined, 'repMax invalide retiré');
  assert.equal(a.rest, null, 'repos hors bornes : repos par défaut');
  assert.equal(a.target, null);
  sameJSON(a.muscles, ['chest', 'triceps'], 'muscles dédoublonnés, identifiants seulement');
  assert.equal(b.repMax, 15);
  assert.equal(b.rest, 120);
  assert.equal(b.target, 82.5);
  assert.equal(b.muscles, undefined, 'muscles qui ne sont pas une liste : retirés');
});

test('sanitizeData : séries aberrantes de l\'historique écartées', () => {
  const d = app.sanitizeData({ programmes: {}, history: [{ date: 1, category: 'push', exercises: [{ name: 'A', sets: [
    { weight: '1e308', reps: '8' }, { weight: '80', reps: '99999999' }, { weight: '80', reps: '8' }, { weight: '', reps: '12' },
  ] }] }] });
  sameJSON(d.history[0].exercises[0].sets, [{ weight: '80', reps: '8' }, { weight: '', reps: '12' }]);
});

test('importText : fichier d\'une version plus récente refusé', () => {
  reset();
  for (const schema of [99, 'abc']) {
    sameJSON(app.importText(JSON.stringify({ schema, programmes: {}, activeProgramme: 'ppl', history: [] })), { ok: false, reason: 'invalid' }, String(schema));
  }
  assert.equal(app.importText(JSON.stringify({ schema: 3, programmes: {}, activeProgramme: 'ppl', history: [] })).ok, true);
});

test('freshData : donnée vide au schéma courant, la copie de secours survit au relancement', () => {
  reset();
  ctx.localStorage.setItem('ppl_v2_backup', '{"avant":"suppression"}');
  const fresh = JSON.stringify(app.freshData());
  app.normalizeData(JSON.parse(fresh), fresh);
  assert.equal(ctx.localStorage.getItem('ppl_v2_backup'), '{"avant":"suppression"}', 'aucune migration déclenchée');
  assert.equal(JSON.parse(fresh).schema, run('SCHEMA'));
});

test('moveSession : réordonne les séances d\'un programme perso, ordre conservé après rechargement', () => {
  reset();
  run(`data.userProgrammes.u_sem = { name: 'Semaine', archived: false, sessions: {} };
       ['Lundi', 'Mardi', 'Mercredi', 'Jeudi'].forEach(l => { data.userProgrammes.u_sem.sessions[newSessionId()] = { label: l, icon: '', desc: '', color: '#FF9500' }; });`);
  const labels = () => run('sessionKeys("u_sem").map(k => data.userProgrammes.u_sem.sessions[k].label)');
  sameJSON(labels(), ['Lundi', 'Mardi', 'Mercredi', 'Jeudi'], 'ordre de création');
  assert.equal(app.moveSession('u_sem', 3, 0), true);
  sameJSON(labels(), ['Jeudi', 'Lundi', 'Mardi', 'Mercredi']);
  app.moveSession('u_sem', 0, 3);
  app.moveSession('u_sem', 1, 2);
  sameJSON(labels(), ['Lundi', 'Mercredi', 'Mardi', 'Jeudi']);
  run('save(); data = loadData();');
  sameJSON(labels(), ['Lundi', 'Mercredi', 'Mardi', 'Jeudi'], 'ordre relu du stockage');
  assert.equal(app.moveSession('ppl', 0, 1), false, 'programme intégré : ordre fixe');
});

test('newSessionId : jamais une clé entière (elle passerait en tête de l\'objet)', () => {
  for (let i = 0; i < 2000; i++) assert.ok(!/^\d+$/.test(app.newSessionId()));
  sameJSON(app.moveItem(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
});

test('importText : ancien format ppl_v1 accepté, séances illisibles ignorées', () => {
  reset();
  const before = JSON.stringify(run('data'));
  const r = app.importText(JSON.stringify({
    exercises: { push: [{ id: 'e1', name: 'Dips', sets: 3 }] },
    history: [
      { date: 1700000000000, category: 'push', exercises: [{ name: 'Dips', sets: [{ weight: '20', reps: '8' }] }] },
      { date: 'x', category: 'push', exercises: [] },
    ],
    _theme: 'dark',
  }));
  assert.equal(r.ok, true);
  assert.equal(r.count, 1);
  assert.equal(r.skipped, 1);
  assert.equal(r.theme, 'dark');
  assert.equal(r.previous, before, 'donnée remplacée rendue pour « Annuler »');
  assert.equal(run('data.history.length'), 1);
  assert.equal(run('data.programmes.ppl.exercises.push[0].pr.weight'), '20');
  assert.equal(run('data.programmes.ppl.timers.push'), 1700000000000, 'délais recalés sur l\'historique importé');
  assert.equal(JSON.parse(ctx.localStorage.getItem('ppl_v2')).history.length, 1, 'écrit dans ppl_v2');
  assert.equal(toasts.length, 0, 'aucun effet d\'écran');
  app.undoImport(r.previous);
  assert.equal(JSON.stringify(run('data')), before, 'undoImport remet la donnée d\'avant');
});

test('importText : stockage plein → donnée d\'avant gardée', () => {
  reset();
  const before = JSON.stringify(run('data'));
  const setItem = ctx.localStorage.setItem;
  ctx.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try {
    sameJSON(app.importText(JSON.stringify({ activeProgramme: 'ppl', programmes: {}, history: [] })), { ok: false, reason: 'storage' });
  } finally { ctx.localStorage.setItem = setItem; }
  assert.equal(JSON.stringify(run('data')), before);
  assert.equal(toasts.at(-1)?.msg, 'Stockage plein : exporte tes données');
});

// ── Délais de récupération ──────────────────────────────────

function pushEntry(id, date) {
  return { id, date, programme: 'ppl', category: 'push', exercises: [] };
}

test('syncTimersFromHistory : avance jusqu\'à la dernière séance, ne recule jamais', () => {
  reset();
  run('data.history = [' + JSON.stringify(pushEntry('h2', 2000)) + ',' + JSON.stringify(pushEntry('h1', 1000)) + ']');
  app.syncTimersFromHistory();
  assert.equal(run('data.programmes.ppl.timers.push'), 2000);
  run('data.programmes.ppl.timers.push = 5000');
  app.syncTimersFromHistory();
  assert.equal(run('data.programmes.ppl.timers.push'), 5000, 'délai plus récent que l\'historique gardé');
});

test('« Passer le délai » survit à loadData + syncTimersFromHistory', () => {
  reset();
  run('data.history = [' + JSON.stringify(pushEntry('h1', 1000)) + ']; data.programmes.ppl.timers.push = 1000;');
  run('data.programmes.ppl.skipped = { push: 1500 }; save();');
  run('data = loadData();');
  app.syncTimersFromHistory();
  assert.equal(run('data.programmes.ppl.timers.push'), 1000, 'le délai garde la date de la dernière séance');
  assert.equal(run('data.programmes.ppl.skipped.push'), 1500, 'le passage est conservé');
  // Une séance faite après le passage le rend caduc : il est retiré au chargement suivant
  run('data.history.unshift(' + JSON.stringify(pushEntry('h2', 2000)) + '); data.programmes.ppl.timers.push = 2000; save();');
  run('data = loadData();');
  assert.equal(run('data.programmes.ppl.skipped'), undefined);
});

test('releaseTimer : retirer la séance la plus récente recule le délai', () => {
  reset();
  const h1 = pushEntry('h1', 1000), h2 = pushEntry('h2', 2000);
  run('data.history = [' + JSON.stringify(h1) + ']; data.programmes.ppl.timers.push = 2000;');
  app.releaseTimer({ ...h1, date: 1500 });
  assert.equal(run('data.programmes.ppl.timers.push'), 2000, 'une séance plus ancienne ne touche pas au délai');
  app.releaseTimer(h2);
  assert.equal(run('data.programmes.ppl.timers.push'), 1000, 'recul à la séance précédente');
  run('data.history = [];');
  app.releaseTimer(h1);
  assert.equal(run('data.programmes.ppl.timers.push'), null, 'plus aucune séance : prête');
});

// ── Programmes perso (userProgrammes) ───────────────────────

test('userProgrammes : nettoyage des programmes et séances perso', () => {
  const d = app.sanitizeData({
    activeProgramme: 'u_arch',
    programmes: {},
    userProgrammes: {
      u_ok:   { name: 'Full body', sessions: { a: { label: 'A', icon: '🔥', desc: 'Haut', color: '#FF9F0A' }, b: { label: ' ', color: 'red' }, c: 'x' } },
      u_arch: { name: '', sessions: null, archived: 1 },
      pirate: { name: 'Sans préfixe u_', sessions: {} },
      u_bad:  'x',
      u_keys: { name: 'Clés', sessions: { 'a" onfocus="alert(1)" autofocus x="': { label: 'XSS' }, 'avec espace': { label: 'E' },
                'point.': { label: 'P' }, [`${'k'.repeat(41)}`]: { label: 'Long' }, 'ok_-9': { label: 'OK' } } },
    },
    customSessions: { 'x"y': { label: 'X' }, abc123: { label: 'Bras' } },
  });
  sameJSON(Object.keys(d.userProgrammes.u_keys.sessions), ['ok_-9'], 'clé de séance invalide retirée');
  sameJSON(Object.keys(d.customSessions), ['abc123'], 'clé de séance perso invalide retirée');
  sameJSON(Object.keys(d.userProgrammes), ['u_ok', 'u_arch', 'u_keys']);
  const s = d.userProgrammes.u_ok.sessions;
  sameJSON(Object.keys(s), ['a', 'b']);
  sameJSON(s.a, { label: 'A', icon: '🔥', desc: 'Haut', color: '#FF9F0A' });
  sameJSON(s.b, { label: 'Séance', color: '#8E8E93', icon: '', desc: '' });   // icône gardée si présente (s.a), plus affichée
  assert.equal(d.userProgrammes.u_ok.archived, false);
  assert.equal(d.userProgrammes.u_arch.name, 'Programme');
  assert.equal(d.userProgrammes.u_arch.archived, true);
  assert.equal(d.activeProgramme, 'ppl', 'programme actif archivé → retour au PPL');
});

test('userProgrammes : accès (isUserProg, sessionKeys, progMeta, sessionMeta, rawLabel)', () => {
  reset();
  run(`data.userProgrammes.u_fb = { name: 'Full <b>', archived: false, sessions: {
    a: { label: 'Haut <i>', icon: '🔥', desc: 'Pecs & dos', color: '#FF9F0A' },
    b: { label: 'Bas', icon: '🦵', desc: '', color: 'var(--teal)' } } };
    data.activeProgramme = 'u_fb';`);
  assert.equal(app.isUserProg('u_fb'), true);
  assert.equal(app.isUserProg('custom'), true);
  assert.equal(app.isUserProg('ppl'), false);
  assert.equal(app.isUserProg('u_absent'), false);
  sameJSON(app.sessionKeys(), ['a', 'b']);
  sameJSON(app.sessionKeys('ppl'), ['push', 'pull', 'legs']);
  assert.equal(app.firstSession(), 'a');
  const meta = app.progMeta();
  assert.equal(meta.name, 'Full <b>');
  assert.equal(meta.desc, 'Haut <i> · Bas');
  assert.equal(meta.user, true);
  const sm = app.sessionMeta('a');
  assert.equal(sm.label, 'Haut &lt;i&gt;', 'libellé échappé pour le HTML');
  assert.equal(sm.desc, 'Pecs &amp; dos');
  assert.equal(sm.color, '#FF9F0A');
  assert.equal(app.rawLabel('a'), 'Haut <i>', 'libellé brut pour textContent');
  assert.equal(app.sessionMeta('zzz').color, '#8E8E93', 'séance inconnue : couleur neutre');
  assert.equal(app.userSessions('ppl'), null);
  assert.equal(app.userSessions('u_fb').b.label, 'Bas');
  sameJSON(app.userSessions('custom'), {}, 'Perso créé à la demande');
  assert.equal(app.progMeta('inconnu').name, 'Pousser, tirer, jambes', 'programme inconnu : le PPL');
});

// ── Utilitaires ─────────────────────────────────────────────

test('esc, normName, sameEx, plural, setsVolume', () => {
  assert.equal(app.esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(app.esc(null), '');
  assert.equal(app.normName('  Développé   Couché '), 'developpe couche');
  assert.equal(app.sameEx({ exId: 'a', name: 'X' }, { id: 'a', name: 'Y' }), true);
  assert.equal(app.sameEx({ exId: 'a', name: 'X' }, { id: 'b', name: 'X' }), false);
  assert.equal(app.sameEx({ name: 'Dips' }, { id: 'b', name: 'dips' }), true);
  assert.equal(app.plural(1, 'séance', 'séances'), '1 séance');
  assert.equal(app.plural(2, 'séance', 'séances'), '2 séances');
  assert.equal(app.setsVolume([{ weight: '20', reps: '10' }, { weight: '', reps: '5' }]), 200);
  assert.equal(app.sessionVolume([{ sets: [{ weight: '20', reps: '10' }] }, { sets: [{ weight: '2.5', reps: '4' }] }]), 210);
});

// ── Pont natif (app iOS) ────────────────────────────────────
// native.js est chargé seul dans un contexte neuf, avec une coquille Capacitor simulée qui
// enregistre chaque appel de module natif.

// cloud : copie iCloud simulée (MdlfCloudBackup) { data, sessions, synced }, avec le filet du
// module Swift (pas de donnée sans séance sur une copie qui en a, sauf force) ; cloud.emit(snap)
// simule un changement venu d'iCloud, cloud.saved liste les écritures acceptées.
// storage : stockage web d'un lancement précédent (relance de l'app) ;
// manualTimers : les minuteries attendent timers.flush() au lieu de partir tout de suite
// fileData : contenu de ppl_v2.json (copie complète) ; files : les autres fichiers de l'app, par nom (ex. ppl_v2_cloud.json,
// copie filtrée de la sauvegarde Google sur Android)
function nativeContext({ native = true, platform = 'ios', localData = null, fileData = null, files = {}, shareCancelled = false, cloud = {}, storage = new MemoryStorage(), manualTimers = false, plugins: extra = {}, available = [], headers } = {}) {
  const calls = [];
  const pending = [];
  if (localData !== null) storage.setItem('ppl_v2', localData);
  let reloaded = false;
  const plugins = {
    Filesystem: {
      writeFile: async (o) => {
        calls.push(['writeFile', o.path, o.directory]);
        // ppl_v2.json et toute écriture hors des copies (ex. image partagée) : file() ; copie Google : files
        if (o.path === 'ppl_v2_cloud.json') files[o.path] = o.data; else fileData = o.data;
        return { uri: `file:///${o.directory}/${o.path}` };
      },
      readFile: async (o) => {
        const data = o.path === 'ppl_v2_cloud.json' ? files[o.path] ?? null : fileData;
        if (data === null) throw new Error('absent');
        return { data };
      },
    },
    LocalNotifications: {
      checkPermissions:   async () => ({ display: 'prompt' }),
      requestPermissions: async () => { calls.push(['requestPermissions']); return { display: 'granted' }; },
      schedule: async (o) => { calls.push(['schedule', o.notifications[0].body]); },
      cancel:   async () => { calls.push(['cancel']); },
    },
    Share: {
      share: async (o) => { calls.push(['share', o.files]); if (shareCancelled) throw new Error(shareCancelled === true ? 'Share canceled' : shareCancelled); },
    },
    MdlfCloudBackup: {
      load: async (o) => { calls.push(['cloudLoad', o.waitMs]); return { synced: !!cloud.synced, ...(cloud.data ? { data: cloud.data } : {}) }; },
      save: async (o) => {
        calls.push(['cloudSave', o.sessions, !!o.force]);
        if (o.sessions === 0 && !o.force && cloud.sessions > 0) return { saved: false, reason: 'wouldErase' };
        Object.assign(cloud, { data: o.data, sessions: o.sessions });
        (cloud.saved ||= []).push(o.data);
        return { saved: true };
      },
      addListener: (ev, fn) => { if (ev === 'change') cloud.emit = fn; return Promise.resolve({ remove() {} }); },
    },
    ...extra,   // modules propres à un test (ex. MdlfAppIcon)
  };
  const box = {
    console, localStorage: storage,
    setTimeout: (f) => { if (!manualTimers) return f(); pending.push(f); return pending.length; },
    clearTimeout: (id) => { if (id) pending[id - 1] = null; },
    location: { reload() { reloaded = true; } },
    Capacitor: native ? {
      isNativePlatform: () => true,
      getPlatform: () => platform,   // 'ios' ou 'android' (coquille simulée)
      isPluginAvailable: (name) => available.includes(name),   // modules présents dans la coquille
      registerPlugin: (name) => plugins[name] || new Proxy({}, { get: (_, m) => async () => calls.push([name, m]) }),
      ...(headers ? { PluginHeaders: headers } : {}),   // méthodes publiées par chaque module natif
    } : undefined,
  };
  box.window = box;
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/platform/native.js'), 'utf8') + '\nthis.Native = Native;', c);
  const timers = { flush: () => pending.splice(0).forEach(f => f?.()) };
  return { Native: c.Native, calls, storage, cloud, timers, files, isReloaded: () => reloaded, file: () => fileData };
}

test('native : dans le navigateur, tout est sans effet', () => {
  const { Native, calls } = nativeContext({ native: false });
  assert.equal(Native.isNative, false);
  assert.equal(Native.haptic(), false);
  assert.equal(Native.keepAwake(true), false);
  Native.backup('{}');
  assert.equal(calls.length, 0);
});

test('native : coquille iOS sans runtime JS Capacitor → comportement web (jamais bloqué)', () => {
  const box = { console, localStorage: new MemoryStorage(), setTimeout() {}, clearTimeout() {},
                Capacitor: { isNativePlatform: () => true } };   // pas de registerPlugin
  box.window = box;
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/platform/native.js'), 'utf8') + '\nthis.Native = Native;', c);
  assert.equal(c.Native.isNative, false);
  assert.equal(c.Native.haptic(), false);
});

test('native : copie de sécurité écrite quand des données existaient au démarrage', () => {
  const n = nativeContext({ localData: '{"history":[1]}' });
  n.Native.backup('{"history":[1,2]}');
  assert.equal(n.file(), '{"history":[1,2]}');
});

test('native : premier lancement sans données → la copie n\'est pas écrasée avant boot()', async () => {
  const n = nativeContext({ fileData: '{"history":[42]}' });
  n.Native.backup('{"history":[]}');                 // donnée par défaut créée au chargement
  assert.equal(n.file(), '{"history":[42]}', 'copie intacte');
  assert.equal(await n.Native.boot(), true, 'rechargement demandé');
  assert.equal(n.storage.getItem('ppl_v2'), '{"history":[42]}', 'copie remise dans le stockage web');
  assert.equal(n.isReloaded(), true);
});

test('native : premier lancement sans copie → les sauvegardes reprennent après boot()', async () => {
  const n = nativeContext();
  assert.equal(await n.Native.boot(), false);
  n.Native.backup('{"history":[7]}');
  assert.equal(n.file(), '{"history":[7]}');
});

const tick = () => new Promise(r => setImmediate(r));

test('native : copie iCloud suivie quand il y avait des séances, sans renvoyer ce qu\'elle a déjà', async () => {
  const n = nativeContext({ localData: '{"history":[1]}' });
  n.Native.backup('{"history":[1,2]}');
  await tick();
  n.Native.backup('{"history":[1,2]}');              // ex. enregistrement de chaque démarrage
  await tick();
  sameJSON(n.cloud.saved, ['{"history":[1,2]}']);
  assert.equal(n.calls.filter(c => c[0] === 'cloudSave').length, 1, 'un vieil iPhone juste ouvert n\'écrit rien');
});

// Règle 5.1.3(ii) de l'App Store (« may not store personal health information in iCloud ») : poids,
// mensurations, repas cochés et sexe ne vont pas dans la copie iCloud clé-valeur (docs/REVUE_APPLE.md)
const HEALTHY = { history: [{ id: 'a', date: 1, bodyKg: 82.5, exercises: [] }, { id: 'b', date: 2, exercises: [] }],
  unit: 'kg', bodyWeightKg: 82, bodyWeightLog: [{ date: 1, kg: 82 }], bodyMeasures: { waist: [{ date: 1, cm: 80 }] },
  dietLog: { '2026-11-12': { checked: ['m1'] } }, strengthSex: 'm', dietPlans: { p1: { name: 'Sèche' } } };

test('native : copie iCloud sans poids, mensurations, repas ni sexe (règle 5.1.3(ii)), Documents complets', async () => {
  const n = nativeContext({ localData: '{"history":[1]}' });
  const full = JSON.stringify(HEALTHY);
  n.Native.backup(full);
  await tick();
  assert.equal(n.file(), full, 'Documents de l\'app : copie complète (sauvegarde de l\'iPhone)');
  const sent = JSON.parse(n.cloud.data);
  for (const k of ['bodyWeightKg', 'bodyWeightLog', 'bodyMeasures', 'dietLog', 'strengthSex']) assert.ok(!(k in sent), `${k} absent d'iCloud`);
  assert.ok(sent.history.every(h => !('bodyKg' in h)), 'poids noté avec la séance absent d\'iCloud');
  assert.equal(sent.history.length, 2, 'séances gardées');
  sameJSON(sent.dietPlans, HEALTHY.dietPlans, 'le reste (plans diète, réglages) part comme avant');
  assert.equal(sent.unit, 'kg');
  sameJSON(n.calls.find(c => c[0] === 'cloudSave'), ['cloudSave', 2, false], 'nombre de séances inchangé (garde wouldErase)');
});

test('native : copie iCloud sans clé privée → texte envoyé tel quel (aucune réécriture)', async () => {
  const n = nativeContext({ localData: '{"history":[1]}' });
  n.Native.backup('{"history":[1,2],"unit":"kg"}');
  await tick();
  sameJSON(n.cloud.saved, ['{"history":[1,2],"unit":"kg"}']);
});

test('native : migration, une copie iCloud écrite AVANT le filtre est remplacée au premier enregistrement', async () => {
  // Lancement d'avant : iCloud a reçu le JSON complet, son empreinte est retenue (ppl_cloud_sent)
  const full = JSON.stringify(HEALTHY);
  const storage = new MemoryStorage();
  storage.setItem('ppl_v2', full);
  let h = 0x811c9dc5;
  for (let i = 0; i < full.length; i++) { h ^= full.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  storage.setItem('ppl_cloud_sent', `${full.length}:${(h >>> 0).toString(16)}`);
  storage.setItem('ppl_cloud_ready', '1');
  const n = nativeContext({ storage, cloud: { data: full, sessions: 2 } });
  n.Native.backup(full);                             // enregistrement du démarrage, même donnée
  await tick();
  assert.equal(n.cloud.saved?.length, 1, 'la copie iCloud est réécrite une fois');
  assert.ok(!('bodyWeightLog' in JSON.parse(n.cloud.data)), 'les pesées ne sont plus dans iCloud');
  n.Native.backup(full);
  await tick();
  assert.equal(n.cloud.saved.length, 1, 'puis plus rien : l\'empreinte est celle de la copie filtrée');
});

test('native : copie iCloud reprise sur un iPhone sans séance → poids et mesures de cet iPhone gardés', async () => {
  const a = nativeContext();
  await a.Native.boot();
  a.storage.setItem('ppl_v2', JSON.stringify({ history: [], bodyWeightLog: [{ date: 5, kg: 80 }], strengthSex: 'f' }));
  a.cloud.emit({ data: JSON.stringify({ history: [{ id: 'x' }], unit: 'kg' }) });
  const d = JSON.parse(a.storage.getItem('ppl_v2'));
  assert.equal(d.history.length, 1, 'séances d\'iCloud reprises');
  sameJSON(d.bodyWeightLog, [{ date: 5, kg: 80 }], 'pesées de cet iPhone gardées');
  assert.equal(d.strengthSex, 'f');
  assert.equal(a.isReloaded(), true);
  // Ancienne copie iCloud qui avait encore ses pesées : elles reviennent (c'est la donnée de la personne)
  const b = nativeContext();
  await b.Native.boot();
  b.storage.setItem('ppl_v2', '{"history":[]}');
  b.cloud.emit({ data: JSON.stringify({ history: [{ id: 'y' }], bodyWeightLog: [{ date: 1, kg: 70 }] }) });
  sameJSON(JSON.parse(b.storage.getItem('ppl_v2')).bodyWeightLog, [{ date: 1, kg: 70 }]);
});

test('native : clés retirées d\'iCloud = clés jamais envoyées au serveur (SYNC_LOCAL_ONLY), connues de data', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/platform/native.js'), 'utf8');
  const keys = JSON.parse(src.match(/const CLOUD_PRIVATE_KEYS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const localOnly = run('SYNC_LOCAL_ONLY');
  for (const k of keys) assert.ok(localOnly.includes(k), `${k} dans SYNC_LOCAL_ONLY`);
  const store = fs.readFileSync(path.join(ROOT, 'js/data/store.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'js/data/body-measures.js'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'js/data/nutrition.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'js/data/water.js'), 'utf8');
  for (const k of [...keys, 'bodyKg']) assert.ok(new RegExp(`\\b${k}\\b`).test(store), `${k} : nom de clé encore utilisé par data`);
  assert.match(fs.readFileSync(path.join(ROOT, 'docs/REVUE_APPLE.md'), 'utf8'), /5\.1\.3\(ii\)[\s\S]*cloudCopy/, 'choix justifié dans docs/REVUE_APPLE.md');
});

test('native : « Supprimer toutes les données » vide aussi la copie iCloud (et seulement là)', async () => {
  const n = nativeContext({ localData: '{"history":[1]}', cloud: { data: '{"history":[1]}', sessions: 1 } });
  n.Native.backup('{"history":[]}');                 // donnée vide sans demande explicite : refusée
  await tick();
  assert.equal(n.cloud.data, '{"history":[1]}');
  n.Native.eraseCloudOnNextSave();
  n.Native.backup('{"history":[]}');
  await tick();
  assert.equal(n.cloud.data, '{"history":[]}');
  sameJSON(n.calls.filter(c => c[0] === 'cloudSave').at(-1), ['cloudSave', 0, true]);
});

test('native : réinstallation (rien sur l\'iPhone) → la copie iCloud est restaurée', async () => {
  const n = nativeContext({ cloud: { data: '{"history":[5,6]}', sessions: 2 } });
  assert.equal(await n.Native.boot(), true, 'rechargement demandé');
  assert.equal(n.storage.getItem('ppl_v2'), '{"history":[5,6]}');
  sameJSON(n.calls.find(c => c[0] === 'cloudLoad'), ['cloudLoad', 2500]);
});

test('native : la copie des Documents passe avant iCloud (iCloud pas consulté)', async () => {
  const n = nativeContext({ fileData: '{"history":[1]}', cloud: { data: '{"history":[9]}', sessions: 1 } });
  assert.equal(await n.Native.boot(), true);
  assert.equal(n.storage.getItem('ppl_v2'), '{"history":[1]}');
  assert.ok(!n.calls.some(c => c[0] === 'cloudLoad'));
});

test('native : iCloud vide et synchronisé → nouvelle donnée copiée tout de suite', async () => {
  const n = nativeContext({ cloud: { synced: true } });
  assert.equal(await n.Native.boot(), false);
  n.Native.backup('{"history":[]}');
  await tick();
  sameJSON(n.cloud.saved, ['{"history":[]}']);
});

test('native : iCloud muet → copie iCloud intacte jusqu\'à la 1re séance', async () => {
  const n = nativeContext();                         // iCloud n'a pas répondu dans le délai
  assert.equal(await n.Native.boot(), false);
  n.Native.backup('{"history":[]}');
  await tick();
  assert.equal(n.cloud.saved, undefined, 'donnée vide jamais envoyée : elle écraserait une vraie copie');
  n.Native.backup('{"history":[1]}');
  await tick();
  sameJSON(n.cloud.saved, ['{"history":[1]}']);
});

test('native : réinstallation, iCloud muet puis relance → rien d\'écrasé, la copie est reprise', async () => {
  const cloud = {};
  const first = nativeContext({ cloud });            // lancement 1 : iCloud muet, donnée par défaut
  await first.Native.boot();
  first.storage.setItem('ppl_v2', '{"history":[]}');
  first.Native.backup('{"history":[]}');
  await tick();
  Object.assign(cloud, { data: '{"history":[1,2,3]}', sessions: 3 });   // la copie arrive ensuite
  const second = nativeContext({ storage: first.storage, cloud });       // lancement 2, même stockage
  second.Native.backup('{"history":[]}');            // enregistrement du démarrage
  assert.equal(await second.Native.boot(), false);
  await tick();
  assert.equal(cloud.data, '{"history":[1,2,3]}', 'copie iCloud intacte');
  assert.equal(second.storage.getItem('ppl_v2'), '{"history":[1,2,3]}', 'et reprise');
  assert.equal(second.isReloaded(), true);
});

test('native : copie iCloud arrivée après le lancement → reprise seulement sans séance locale', async () => {
  const a = nativeContext();
  await a.Native.boot();
  a.storage.setItem('ppl_v2', '{"history":[]}');
  a.cloud.emit({ data: '{"history":[3,4]}' });
  assert.equal(a.storage.getItem('ppl_v2'), '{"history":[3,4]}');
  assert.equal(a.isReloaded(), true);

  const b = nativeContext();
  await b.Native.boot();
  b.storage.setItem('ppl_v2', '{"history":[7]}');   // séance déjà faite ici : on ne l'écrase pas
  b.cloud.emit({ data: '{"history":[3,4]}' });
  assert.equal(b.storage.getItem('ppl_v2'), '{"history":[7]}');
  assert.equal(b.isReloaded(), false);
});

test('native : reprise tardive → l\'enregistrement en attente est annulé (il réécrirait le vide)', async () => {
  const n = nativeContext({ manualTimers: true });
  await n.Native.boot();
  n.storage.setItem('ppl_v2', '{"history":[]}');
  n.Native.backup('{"history":[]}');                 // en attente (800 ms)
  n.cloud.emit({ data: '{"history":[3]}' });
  n.timers.flush();
  n.Native.backup('{"history":[]}');                 // un tap avant la fin du rechargement
  n.timers.flush();
  await tick();
  assert.equal(n.storage.getItem('ppl_v2'), '{"history":[3]}');
  assert.equal(n.file(), null, 'aucun fichier réécrit');
  assert.equal(n.cloud.saved, undefined, 'rien envoyé à iCloud');
});

test('native : module MdlfCloudBackup enregistré, compilé et autorisé (projet Xcode)', () => {
  const read = f => fs.readFileSync(path.join(ROOT, 'ios/App', f), 'utf8');
  assert.match(read('App/MainViewController.swift'), /registerPluginInstance\(CloudBackupPlugin\(\)\)/);
  assert.match(read('App/CloudBackupPlugin.swift'), /jsName = "MdlfCloudBackup"/);
  assert.match(read('App.xcodeproj/project.pbxproj'), /\/\* CloudBackupPlugin\.swift in Sources \*\/,/);
  assert.match(read('App/App.entitlements'), /com\.apple\.developer\.ubiquity-kvstore-identifier/);
});

test('native : notification de fin de repos (autorisation demandée une fois, puis programmée)', async () => {
  const n = nativeContext({ localData: '{}' });
  await n.Native.scheduleRestEnd(Date.now() + 90_000, 'Série 2 · Squat');
  await n.Native.scheduleRestEnd(Date.now() + 60_000, 'Série 3 · Squat');
  assert.equal(n.calls.filter(c => c[0] === 'requestPermissions').length, 1);
  sameJSON(n.calls.filter(c => c[0] === 'schedule').map(c => c[1]), ['Série 2 · Squat', 'Série 3 · Squat']);
  await n.Native.scheduleRestEnd(Date.now() - 1000, 'passé');   // heure passée : rien
  assert.equal(n.calls.filter(c => c[0] === 'schedule').length, 2);
});

test('native : Live Activity du repos relayée au module MdlfLiveActivity, rien dans le navigateur', () => {
  const web = nativeContext({ native: false });
  const state = { endTime: 1_700_000_090_000, total: 90, title: 'Push', color: 'orange', next: null };
  assert.equal(web.Native.liveActivity.start(state), false);
  assert.equal(web.Native.liveActivity.end(), false);
  assert.equal(web.calls.length, 0);
  const n = nativeContext({ localData: '{}' });
  n.Native.liveActivity.start(state);
  n.Native.liveActivity.update({ ...state, total: 105 });
  n.Native.liveActivity.end();
  sameJSON(n.calls.filter(c => c[0] === 'MdlfLiveActivity').map(c => c[1]), ['start', 'update', 'end']);
});

// ── Live Activity du repos (rest-activity.js) ───────────────

test('live activity : une seule teinte, l\'orange MDLF, quelle que soit la séance (plus d\'indigo)', () => {
  for (const c of ['var(--orange)', ' var(--teal) ', '#30b0c7', 'var(--indigo)', 'var(--label2)', 'red; x', undefined]) {
    assert.equal(app.restActivityTint(c), '#FF7A1A', String(c));
  }
});

test('live activity : série suivante (charge en kg ou lbs, poids du corps, sans reps)', () => {
  reset();
  const session = { exercises: [{ name: 'Squat', sets: [
    { weight: '80', reps: '8' }, { weight: '', reps: '12' }, { weight: '32.5', reps: '' }] }] };
  sameJSON(run(`restActivityNext(${JSON.stringify(session)}, { ei: 0, si: 0 })`), { exercise: 'Squat', set: 1, of: 3, load: '80 kg × 8' });
  sameJSON(run(`restActivityNext(${JSON.stringify(session)}, { ei: 0, si: 1 })`), { exercise: 'Squat', set: 2, of: 3, load: '12 reps' });
  sameJSON(run(`restActivityNext(${JSON.stringify(session)}, { ei: 0, si: 2 })`), { exercise: 'Squat', set: 3, of: 3, load: '' });
  assert.equal(run(`restActivityNext(${JSON.stringify(session)}, null)`), null, 'toutes les séries faites');
  assert.equal(run(`restActivityNext(${JSON.stringify(session)}, { ei: 4, si: 0 })`), null);
  // Pause d'un rest-pause : la reprise qui suit, sa charge, la série qu'elle prolonge
  sameJSON(run(`restActivityNext(${JSON.stringify(session)}, { ei: 0, si: 0, k: 0, label: 'Reprise 1', set: { weight: '80', reps: '4' } })`), { exercise: 'Squat · Reprise 1', set: 1, of: 3, load: '80 kg × 4' });
  reset({ unit: 'lbs' });
  assert.equal(run(`restActivityNext(${JSON.stringify(session)}, { ei: 0, si: 0 })`).load, '176,4 lbs × 8');
  // Échauffements (panel du 06/11) : numéro affiché, jamais l'indice ; l'échauffement se nomme
  reset();
  const warm = { exercises: [{ name: 'Squat', sets: [
    { weight: '40', reps: '8', warmup: true }, { weight: '60', reps: '5', warmup: true }, { weight: '80', reps: '8' }, { weight: '80', reps: '8' }] }] };
  sameJSON(run(`restActivityNext(${JSON.stringify(warm)}, { ei: 0, si: 2 })`), { exercise: 'Squat', set: 1, of: 2, load: '80 kg × 8' }, 'série 1/2 après 2 échauffements (échauffements hors total)');
  assert.equal(run(`restActivityNext(${JSON.stringify(warm)}, { ei: 0, si: 3 })`).set, 2);
  sameJSON(run(`restActivityNext(${JSON.stringify(warm)}, { ei: 0, si: 1 })`), { exercise: 'Squat · Échauffement 2', set: 1, of: 2, load: '60 kg × 5' });
});

test('live activity : données envoyées (séance, couleur, durée entière, textes bornés pour les 4 Ko d\'Apple)', () => {
  reset();
  const long = 'X'.repeat(200);
  const session = { category: 'push', programme: 'ppl', exercises: [{ name: long, sets: [{ weight: '20', reps: '10' }] }] };
  const p = run(`restActivityPayload(${JSON.stringify(session)}, { ei: 0, si: 0 }, { endTime: 1700000090000, total: 89.6 })`);
  assert.equal(p.title, 'Push');
  assert.equal(p.color, '#FF7A1A', 'orange MDLF, plus la couleur de la séance');
  assert.equal(p.total, 90);
  assert.equal(p.endTime, 1700000090000);
  assert.equal(p.next.exercise.length, 60);
  assert.ok(JSON.stringify(p).length < 1024);
  run(`data.userProgrammes = { u_test0001: { name: 'Perso', sessions: { a: { label: ${JSON.stringify('<b>' + long)}, icon: '', desc: '', color: '#FF3B30' } } } }`);
  const u = run(`restActivityPayload({ category: 'a', programme: 'u_test0001', exercises: [] }, null, { endTime: 1, total: 0 })`);
  assert.equal(u.title, ('<b>' + long).slice(0, 40), 'texte brut (pas de HTML côté natif), borné');
  assert.equal(u.color, '#FF7A1A', 'séance perso : même teinte');
  assert.equal(u.total, 1);
  assert.equal(u.next, null);
});

// ── Services Apple (Santé, Apple Music) ─────────────────────

test('santé : énergie active nette = (MET − 1) × poids × durée, rien sans pesée', () => {
  assert.equal(app.netKcal(5, 72, 3_600_000), 288, 'musculation : 4 MET au-dessus du repos');
  assert.equal(app.netKcal(5, 80, 45 * 60_000), 240);
  assert.equal(app.netKcal(5, null, 3_600_000), 0);
  assert.equal(app.netKcal(5, 72, 0), 0);
  assert.equal(app.netKcal(1, 72, 3_600_000), 0, 'repos : aucune énergie active');
});

test('santé et musique : rien dans le navigateur, même activés', async () => {
  reset();
  run('data.healthOn = true; data.musicOn = true;');
  assert.equal(run('healthEnabled() || musicEnabled()'), false);
  assert.equal(run('renderWeightGroup() + renderMusicBar() + renderAppleServicesGroup(() => "")'), '');
  sameJSON(await run('Native.health.bodyMass()'), []);
});

test('santé : poids pour les calories, celui de Santé (non modifiable) sinon celui de l\'app', () => {
  reset();
  run('data.bodyWeightKg = 70;');
  const cell = samples => run(`weightCache = ${samples === undefined ? '{ at: 0, samples: [] }' : `{ at: Date.now(), samples: ${JSON.stringify(samples)} }`};
    renderBodyWeightCell()`);
  assert.match(cell(undefined), /Lecture dans Santé/, 'pas encore lu');
  const fromHealth = cell([{ kg: 72.4, date: Date.UTC(2026, 9, 12) }]);
  assert.match(fromHealth, /72,4 kg/);
  assert.match(fromHealth, /Pris dans Santé · pesée du/);
  assert.doesNotMatch(fromHealth, /data-action/, 'pas de saisie quand Santé a une pesée');
  const manual = cell([]);
  assert.match(manual, /data-action="set-body-weight"/);
  assert.match(manual, /70 kg/);
  assert.match(manual, /Aucune pesée lue dans Santé/);
  // Lecture en échec : plus de « Lecture dans Santé… » sans fin, on propose de réessayer
  const failed = run(`weightCache = { at: 0, samples: [], failed: true }; renderBodyWeightCell()`);
  assert.match(failed, /data-action="retry-body-weight"/);
  assert.doesNotMatch(failed, /Lecture dans Santé/);
});

test('santé : la pesée de Santé n\'est jamais gardée dans une séance (iCloud, serveur)', () => {
  reset();
  // Migration unique : Santé activé, pesées de Santé retirées, poids saisi à la main gardé
  const d = run(`normalizeData({ healthOn: true, bodyWeightKg: 70, history: [
    { id: 'a', date: 1, category: 'push', exercises: [], bodyKg: 71.6 },
    { id: 'b', date: 2, category: 'push', exercises: [], bodyKg: 70 } ] })`);
  assert.equal(d.history.find(h => h.id === 'a').bodyKg, undefined);
  assert.equal(d.history.find(h => h.id === 'b').bodyKg, 70);
  assert.equal(d.healthKgPurged, true);
  // Une fois faite, la migration ne repasse plus (poids saisi changé ensuite : séances gardées)
  const again = run(`normalizeData({ healthOn: true, bodyWeightKg: 72, healthKgPurged: true, history: [{ id: 'b', date: 2, category: 'push', exercises: [], bodyKg: 70 }] })`);
  assert.equal(again.history[0].bodyKg, 70);
  // Pesée de Santé connue : rien à garder ; sinon le poids saisi
  run(`__origNative = Native.isNative; Native.isNative = true;
       data.healthOn = true; data.bodyWeightKg = 70; weightCache = { at: Date.now(), samples: [{ date: 1, kg: 71.6 }], failed: false };`);
  try {
    assert.equal(run('storableBodyKg()'), null);
    assert.equal(run('currentBodyKg()'), 71.6, 'le volume utilise quand même la pesée de Santé');
    run(`weightCache = { at: 0, samples: [], failed: false };`);
    assert.equal(run('storableBodyKg()'), 70);
  } finally { run('Native.isNative = __origNative;'); }
});

test('santé : autorisation demandée à iOS une seule fois par lancement, avant le premier accès', async () => {
  reset();
  run(`data.healthOn = true; healthAuthAsked = null; __auth = 0;
       __orig = { isNative: Native.isNative, health: Native.health };
       Native.isNative = true;
       Native.health = { authorize: async () => { __auth++; return { available: true, workouts: true }; },
                         bodyMass: async () => [{ date: 1e12, kg: 71.6 }], saveWorkouts: async (id, w) => ({ saved: w.length, total: w.length }) };
       weightCache = { at: 0, samples: [], failed: false };`);
  try {
    await run('bodyMassSamples()');
    run('retryBodyMass()');
    await run('bodyMassSamples()');
    await run(`syncWorkoutToHealth({ id: 'x', date: 2e12, duration: 3600000, exercises: [{ name: 'Squat', sets: [{ weight: '80', reps: '5' }] }] })`);
    assert.equal(run('__auth'), 1);
  } finally {
    run('Native.isNative = __orig.isNative; Native.health = __orig.health; healthAuthAsked = null;');
  }
});

test('santé : pesée cherchée sur 10 ans si rien sur 90 jours, échec signalé sans écraser la dernière lecture', async () => {
  reset();
  const asked = [];
  ctx.__asked = asked;
  run(`data.healthOn = true;
       __orig = { isNative: Native.isNative, health: Native.health };
       Native.isNative = true;
       Native.health = { bodyMass: async (days) => { __asked.push(days); return days > 90 ? [{ date: 1e12, kg: 71 }] : []; } };
       weightCache = { at: 0, samples: [], failed: false };`);
  try {
    sameJSON(await run('bodyMassSamples()'), [{ date: 1e12, kg: 71 }]);
    sameJSON(asked, [90, 3650]);
    run(`Native.health = { bodyMass: async () => null }; retryBodyMass();`);
    sameJSON(await run('bodyMassSamples()'), [{ date: 1e12, kg: 71 }], 'échec : dernière lecture gardée');
    assert.equal(run('weightCache.failed'), true);
  } finally {
    run('Native.isNative = __orig.isNative; Native.health = __orig.health;');
  }
});

test('santé : séance envoyée avec ses dates et les calories du poids le plus récent', async () => {
  reset();
  const sent = [];
  run('data.healthOn = true;');
  // Faux pont natif : app iOS, Santé autorisée, pesée de 72 kg (Native est une constante : on
  // remplace ses propriétés, puis on les remet)
  ctx.__sent = sent;
  run(`__orig = { isNative: Native.isNative, health: Native.health };
       Native.isNative = true;
       Native.health = { saveWorkouts: async (id, w) => { __sent.push({ id, w }); return { saved: w.length, total: w.length }; },
                         saveWorkout: async (w) => { __sent.push({ legacy: w }); return true; },
                         bodyMass: async () => [{ date: 1700000000000, kg: 72 }] };
       weightCache = { at: 0, samples: [] };`);
  const entry = () => ({ id: 's1', date: 1_700_003_600_000, duration: 3_600_000, exercises: [{ name: 'Squat', sets: [{ weight: '100', reps: '5' }] }] });
  try {
    const e = entry();
    await app.syncWorkoutToHealth(e);
    sameJSON(sent, [{ id: 's1', w: [{ activity: 'traditionalStrengthTraining', start: 1_700_000_000_000, end: 1_700_003_600_000,
      pauses: [], kcal: 288, km: 0, indoor: true, part: 0 }] }]);
    assert.equal(e.healthSaved, true);
    // Build antérieure (saveWorkouts absent) : un seul entraînement « Musculation », comme avant
    run(`Native.health.saveWorkouts = async () => 'unimplemented'`);
    await app.syncWorkoutToHealth(entry());
    sameJSON(sent[1], { legacy: { start: 1_700_000_000_000, end: 1_700_003_600_000, kcal: 288 } });
    run('data.healthOn = false;');
    await app.syncWorkoutToHealth(entry());
    assert.equal(sent.length, 2, 'désactivé : rien envoyé');
  } finally {
    run('Native.isNative = __orig.isNative; Native.health = __orig.health;');
  }
});

test('santé historique : durée habituelle = médiane des séances chronométrées, 1 h sinon', () => {
  reset();
  assert.equal(run('typicalDuration()'), 3_600_000);
  run(`data.history = [{ duration: 40*60000 }, { duration: 70*60000 }, { duration: 55*60000 }, { duration: 30000 }, {}]
        .map((h, i) => Object.assign({ id: 'h' + i, date: 1e12 + i, category: 'push', exercises: [{}] }, h))`);
  assert.equal(run('typicalDuration()'), 55 * 60_000, 'médiane de 40, 55, 70 min (30 s et sans durée ignorées)');
});

test('santé historique : dates d\'une séance chronométrée et d\'une séance saisie après coup (build antérieure)', () => {
  sameJSON(run('legacyWorkoutOf({ date: 10_000_000, duration: 3_000_000 }, 999, 80)'), { start: 7_000_000, end: 10_000_000, kcal: 267 });
  sameJSON(run('legacyWorkoutOf({ date: 10_000_000 }, 3_600_000, null)'), { start: 10_000_000, end: 13_600_000, kcal: 0 });
});

test('santé historique : tout envoyé une seule fois, les échecs restent à envoyer', async () => {
  reset();
  const sent = [];
  ctx.__sent = sent;
  run(`data.healthOn = true;
       data.history = [
         { id: 'a', date: 3e12, duration: 3600000, category: 'push', exercises: [{ name: 'Dips', sets: [{ weight: '', reps: '10' }] }] },
         { id: 'b', date: 2e12, category: 'pull', exercises: [{ name: 'Rowing barre', sets: [{ weight: '60', reps: '8' }] }] },
         { id: 'c', date: 1e12, category: 'legs', exercises: [{ name: 'Squat', sets: [{ weight: '80', reps: '5' }] }], healthSaved: true },
         { id: 'd', date: 4e12, category: 'legs', exercises: [] },
         { id: 'e', date: 5e12, category: 'legs', exercises: [{ name: 'Squat', sets: [{ weight: '40', reps: '5', warmup: true }] }] } ];
       __orig = { isNative: Native.isNative, health: Native.health };
       Native.isNative = true;
       let __fail = true;
       Native.health = { saveWorkouts: async (id, ws) => { if (id === 'b' && __fail) { __fail = false; return null; } __sent.push(ws[0].start); return { saved: ws.length, total: ws.length }; },
                         bodyMass: async () => [] };
       weightCache = { at: 0, samples: [] };`);
  try {
    sameJSON(run('healthBacklog().map(h => h.id)'), ['b', 'a'], 'du plus ancien au plus récent, sans les déjà envoyées ni les vides (échauffement seul compris)');
    await run('sendHistoryToHealth()');
    sameJSON(run('healthBacklog().map(h => h.id)'), ['b'], 'b a échoué : reste à envoyer');
    await run('sendHistoryToHealth()');
    sameJSON(run('healthBacklog().map(h => h.id)'), [], 'tout est envoyé');
    sameJSON(sent, [3e12 - 3_600_000, 2e12], 'chaque séance envoyée une seule fois');
  } finally {
    run('Native.isNative = __orig.isNative; Native.health = __orig.health;');
  }
});

test('calories : pesée de Santé en priorité, sinon poids de secours, sinon rien', async () => {
  reset();
  run(`data.healthOn = true; data.bodyWeightKg = 70;
       __o = { isNative: Native.isNative, health: Native.health };
       Native.isNative = true; weightCache = { at: 0, samples: [] };
       Native.health = { bodyMass: async () => __samples };`);
  try {
    ctx.__samples = [{ date: 1, kg: 82.4 }];
    assert.equal(await run('weightForCalories()'), 82.4, 'pesée Santé');
    run('weightCache = { at: 0, samples: [] }'); ctx.__samples = [];
    assert.equal(await run('weightForCalories()'), 70, 'poids de secours');
    run('weightCache = { at: 0, samples: [] }; data.bodyWeightKg = null');
    assert.equal(await run('weightForCalories()'), null, 'aucun poids : pas de calories');
  } finally { run('Native.isNative = __o.isNative; Native.health = __o.health;'); }
});

test('données : poids de secours borné (25 à 300 kg), null sinon', () => {
  assert.equal(run('normalizeData(Object.assign(makeDefaultData(), { bodyWeightKg: 72.5 }))').bodyWeightKg, 72.5);
  assert.equal(run('normalizeData(Object.assign(makeDefaultData(), { bodyWeightKg: 5000 }))').bodyWeightKg, null);
  assert.equal(run('normalizeData(Object.assign(makeDefaultData(), { bodyWeightKg: "70" }))').bodyWeightKg, null);
  assert.equal(run('num("70,5", 25, 300)'), 70.5, 'virgule du clavier français acceptée');
});

test('pesées saisies : une par jour, bornées, nettoyées, gardées par l\'export et l\'import', () => {
  reset();
  const day = (d, h = 12) => new Date(2026, 9, d, h).getTime();
  run(`logBodyWeight(72, ${day(1)}); logBodyWeight(73, ${day(2, 8)}); logBodyWeight(72.6, ${day(2, 20)})`);
  sameJSON(run('data.bodyWeightLog'), [{ date: day(2, 20), kg: 72.6 }, { date: day(1), kg: 72 }], 'la dernière du jour remplace la précédente');
  const d = run(`sanitizeData(Object.assign(makeDefaultData(), { bodyWeightLog: [{ date: ${day(3)}, kg: 5000 }, { date: 'x', kg: 70 }, null,
    { date: ${day(4)}, kg: 70, extra: 1 }, { date: ${day(4, 9)}, kg: 71 }] }))`);
  sameJSON(d.bodyWeightLog, [{ date: day(4), kg: 70 }], 'valeurs hors bornes, doublons du jour et champs inconnus retirés');
  assert.equal('bodyWeightLog' in run(`sanitizeData(Object.assign(makeDefaultData(), { bodyWeightLog: 'x' }))`), false, 'liste illisible retirée');
  run(`data.bodyWeightLog = Array.from({ length: 500 }, (_, i) => ({ date: ${day(1)} - i * 86400000, kg: 70 })); sanitizeData(data)`);
  assert.equal(run('data.bodyWeightLog.length'), run('BODY_LOG_MAX'), 'bornée');
  run(`data.bodyWeightLog = [{ date: ${day(5)}, kg: 71.2 }]`);
  const r = run('importText(JSON.stringify({ ...data, _theme: "dark" }))');
  assert.equal(r.ok, true);
  sameJSON(run('data.bodyWeightLog'), [{ date: day(5), kg: 71.2 }], 'export puis import : pesées gardées');
});

test('Apple Music : barre masquée sans morceau dans l\'app Musique, visible en pause', () => {
  assert.equal(app.musicBarIdle(null), true);
  assert.equal(app.musicBarIdle({ playing: false }), true, 'Spotify ou rien : l\'app Musique ne renvoie aucun titre');
  assert.equal(app.musicBarIdle({ title: 'Enter Sandman', playing: false }), false, 'morceau en pause : barre gardée');
  assert.equal(app.musicBarIdle({ title: 'Enter Sandman', playing: true }), false);
});

test('données : healthOn et musicOn désactivés par défaut, conservés ensuite', () => {
  const d = run('normalizeData(makeDefaultData())');
  assert.equal(d.healthOn, false); assert.equal(d.musicOn, false);
  const d2 = run('normalizeData(Object.assign(makeDefaultData(), { healthOn: true, musicOn: "oui" }))');
  assert.equal(d2.healthOn, true); assert.equal(d2.musicOn, false);
});

// ── Coquille iOS : les modules Swift de l'app sont bien joignables depuis le web ──
// Régression du 16/10/2026 : le SceneDelegate créait CAPBridgeViewController() directement, les
// modules Santé et Musique n'étaient jamais enregistrés (« not implemented on ios »).

test('iOS : SceneDelegate → MainViewController → chaque module Swift, noms identiques côté web', () => {
  const ios = p => fs.readFileSync(path.join(ROOT, 'ios/App/App', p), 'utf8');
  assert.match(ios('SceneDelegate.swift'), /rootViewController\s*=\s*MainViewController\(\)/, 'SceneDelegate doit créer MainViewController');
  // Feuille de partage refermée au retour d'une autre app : rapportée comme annulée, jamais comme
  // partagée (un verrouillage d'écran ne doit pas faire noter une sauvegarde jamais écrite).
  assert.match(ios('SceneDelegate.swift'), /done\?\(nil, false, nil, nil\)/, 'feuille refermée = annulation');
  assert.doesNotMatch(ios('SceneDelegate.swift'), /done\?\(nil, true,/, 'jamais un faux partage réussi');
  // Build 40 : un panneau d'extension (Instagram) posé sur la feuille ne doit pas empêcher de la refermer
  assert.doesNotMatch(ios('SceneDelegate.swift'), /presentedViewController == nil/, 'feuille refermée même sous un panneau d\'extension');
  assert.match(ios('SceneDelegate.swift'), /presentingViewController/, 'fermeture depuis le contrôleur qui présente la feuille');
  const main = ios('MainViewController.swift');
  const pbx = fs.readFileSync(path.join(ROOT, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
  // Ponts vers le natif : native.js, plus plan-reader.js (lecture et dictée d'un programme) et checkin-media-native.js
  // (vidéo et vocal d'un bilan)
  const native = ['native.js', 'plan-reader.js', 'checkin-media-native.js'].map(f => fs.readFileSync(path.join(ROOT, 'js/platform', f), 'utf8')).join('\n');
  // Tous les fichiers *Plugin.swift (10 au 02/11/2026, dont Store et Vault ; les 3 d'AppExtras ont leur test) : une fusion qui perdrait
  // une ligne registerPluginInstance doit casser ce test.
  const plugins = fs.readdirSync(path.join(ROOT, 'ios/App/App')).filter(f => f.endsWith('Plugin.swift'));
  assert.ok(plugins.length >= 10, `modules Swift trouvés : ${plugins.length}`);
  for (const file of plugins) {
    const src = ios(file);
    const cls = src.match(/public (?:final )?class (\w+): CAPPlugin/)[1];
    const jsName = src.match(/jsName = "(\w+)"/)[1];
    assert.match(main, new RegExp(`registerPluginInstance\\(${cls}\\(\\)\\)`), `${cls} enregistré par MainViewController`);
    // Régression du 17/10/2026 : un module présent sur le disque mais absent de la cible App
    // (« cannot find 'LiveActivityPlugin' in scope » à la compilation)
    assert.match(pbx, new RegExp(`${file} in Sources \\*/,`), `${file} compilé dans la cible App`);
    assert.match(native, new RegExp(`(?:p|registerP)lugin\\('${jsName}'\\)`), `js/platform appelle ${jsName}`);
    // Chaque méthode appelée par native.js est déclarée par le module Swift
    const declared = [...src.matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map(m => m[1]);
    for (const m of declared) assert.match(src, new RegExp(`@objc func ${m}\\(`), `${file} : ${m} implémentée`);
  }
});

test('iOS : Live Activity du repos (API exposée, activités vivantes, fin à la fermeture de l\'app)', () => {
  const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const src = read('ios/App/App/LiveActivityPlugin.swift');
  const native = read('js/platform/native.js');
  // Aucune méthode morte : chaque méthode déclarée est appelée par native.js, et inversement
  const declared = [...src.matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map(m => m[1]).sort();
  const used = [...native.matchAll(/LiveActivity\.(\w+)\(/g)].map(m => m[1]).sort();
  sameJSON(declared, ['end', 'start', 'update']);
  sameJSON([...new Set(used)], declared);
  // Une activité terminée encore listée n'est jamais reprise
  assert.doesNotMatch(src.replace(/static var liveActivities[\s\S]*?\n {4}\}/, ''), /RestActivity\.activities/);
  assert.match(src, /activityState == \.active \|\| \$0\.activityState == \.stale/);
  // App tuée par l'utilisateur : Live Activities terminées avant la fin du processus
  assert.match(src, /UIApplication\.willTerminateNotification/);
  assert.match(src, /done\.wait\(timeout: \.now\(\) \+ 1\)/);
  // Écran verrouillé périmé : depuis quand le repos est fini
  assert.match(read('ios/App/RestActivity/RestActivityViews.swift'), /state\.endDate, style: \.relative/);
});

test('iOS : extension RestActivity déclarée, embarquée et signée comme l\'app', () => {
  const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
  assert.match(read('ios/App/App/Info.plist'), /<key>NSSupportsLiveActivities<\/key>\s*<true\/>/, 'Live Activities autorisées par l\'app');
  assert.match(read('ios/App/RestActivity/Info.plist'), /com\.apple\.widgetkit-extension/);
  assert.match(pbx, /productType = "com\.apple\.product-type\.app-extension"/);
  assert.match(pbx, /RestActivity\.appex in Embed Foundation Extensions/, 'extension embarquée dans l\'app');
  // Attributs partagés : compilés dans les deux cibles (sinon l'app et l'extension ne parlent pas du même type)
  assert.equal((pbx.match(/RestActivityAttributes\.swift in Sources \*\/,/g) || []).length, 2);
  for (const f of ['RestActivityBundle.swift', 'RestLiveActivity.swift', 'RestActivityViews.swift'])
    assert.match(pbx, new RegExp(`${f} in Sources \\*/,`), `${f} compilé`);
  // App Store Connect exige la même version pour l'app et l'extension : une seule source (le projet)
  const targetConfigs = pbx.split('/* Begin XCBuildConfiguration section */')[1].split(/\n\t\t[0-9A-F]{24} \/\* (?:Debug|Release) \*\/ = /)
    .filter(c => /PRODUCT_BUNDLE_IDENTIFIER/.test(c));
  assert.equal(targetConfigs.length, 6, 'Debug et Release des trois cibles (app, RestActivity, montre)');
  for (const c of targetConfigs) assert.doesNotMatch(c, /MARKETING_VERSION|CURRENT_PROJECT_VERSION/);
  assert.match(pbx, /PROVISIONING_PROFILE_SPECIFIER = "MDLF Training Rest Activity App Store";/);
  // Export et CI : un profil par identifiant
  const exp = read('ios/ExportOptions.plist');
  assert.match(exp, /<key>com\.mdlf\.training<\/key>\s*<string>MDLF Training App Store<\/string>/);
  assert.match(exp, /<key>com\.mdlf\.training\.RestActivity<\/key>\s*<string>MDLF Training Rest Activity App Store<\/string>/);
  assert.match(read('.github/workflows/ios.yml'), /APPSTORE_PROFILE_REST_ACTIVITY/);
});

// ── Mises à jour à chaud ────────────────────────────────────

const OTA_SUM = 'a'.repeat(64);
const otaManifest = (o = {}) => ({ version: '2026.10.20-abc1234', seq: 2000, runtime: 'r1', url: 'https://mdlf-ota.vercel.app/bundles/2026.10.20-abc1234.zip', checksum: OTA_SUM, ...o });
const otaCtx = (o = {}) => ({ build: { version: 'x', seq: 1000, runtime: 'r1' }, shellRuntime: 'r1', failed: [], ...o });

test('mise à jour à chaud : décision (version, empreinte native, échecs, manifeste)', () => {
  const d = (m, c) => run(`liveUpdateDecision(${JSON.stringify(m)}, ${JSON.stringify(c)})`);
  assert.equal(d(otaManifest(), otaCtx()).download, true);
  assert.equal(d(otaManifest({ seq: 1000 }), otaCtx()).reason, 'à jour', 'même contenu');
  assert.equal(d(otaManifest({ seq: 900 }), otaCtx()).download, false, 'jamais de retour en arrière');
  assert.equal(d(otaManifest({ runtime: 'r2' }), otaCtx()).reason, 'pas encore publiée',
    'empreintes différentes sans date de coquille : rien n\'est affirmé');
  assert.equal(d(otaManifest({ runtime: 'r2', seq: 900 }), otaCtx()).reason, 'à jour',
    'OTA faite pour une build précédente, plus ancienne que le contenu en place : rien à demander');
  assert.equal(d(otaManifest(), otaCtx({ failed: ['2026.10.20-abc1234'] })).download, false, 'version en échec jamais retentée');
  assert.equal(d(otaManifest({ url: 'http://x/b.zip' }), otaCtx()).reason, 'manifeste invalide', 'HTTPS obligatoire');
  assert.equal(d(otaManifest({ checksum: 'abc' }), otaCtx()).reason, 'manifeste invalide', 'SHA-256 obligatoire');
  assert.equal(d(null, otaCtx()).reason, 'manifeste invalide');
  assert.equal(d(otaManifest(), otaCtx({ build: null })).download, false, 'PWA : jamais');
});

test('mise à jour à chaud : empreinte différente, build en retard (OTA pour une coquille plus récente)', async () => {
  const d = (m, c) => run(`liveUpdateDecision(${JSON.stringify(m)}, ${JSON.stringify(c)})`);
  const r = d(otaManifest({ runtime: 'r2', runtimeSeq: 1500 }), otaCtx({ build: { version: 'x', seq: 1000, runtime: 'r1', runtimeSeq: 800 } }));
  sameJSON(r, { download: false, reason: 'nouvelle build' });
  // « disponible » seulement si app_config.min_build dépasse la build installée ; sinon « arrive bientôt »
  const text = async ({ min = null, build = 91, env = null } = {}) => {
    ctx.__min = min; ctx.__build = build; ctx.__env = env;
    run(`__lu = { mb: minBuildFetch, ab: Native.appBuild, se: accessStoreEnvironment };
         minBuildFetch = async () => (__min === null ? { ok: false } : { ok: true, min: __min });
         Native.appBuild = async () => __build;
         accessStoreEnvironment = async () => __env;`);
    try { return await run('liveUpdateNoneText("nouvelle build")'); }
    finally { run('minBuildFetch = __lu.mb; Native.appBuild = __lu.ab; accessStoreEnvironment = __lu.se;'); }
  };
  assert.equal(await text({ min: 95 }), 'Une nouvelle version de l\'app est disponible dans TestFlight');
  assert.equal(await text({ min: 91 }), 'Une nouvelle version de l\'app arrive bientôt dans TestFlight', 'minimum déjà atteint : rien ne prouve une build');
  assert.equal(await text(), 'Une nouvelle version de l\'app arrive bientôt dans TestFlight', 'serveur injoignable');
  assert.equal(await text({ min: 95, env: 'production' }), 'Une nouvelle version de l\'app est disponible dans l\'App Store', 'app installée par l\'App Store');
  assert.equal(await text({ env: 'production' }), 'Une nouvelle version de l\'app arrive bientôt dans l\'App Store');
});

test('mise à jour à chaud : dates réelles du 17/11/2026 (build 91 et OTA 67b30b6) → « pas encore publiée »', () => {
  const d = (m, c) => run(`liveUpdateDecision(${JSON.stringify(m)}, ${JSON.stringify(c)})`);
  // Build 91 (build69-son, eb9b51d) : contenu 1794925349, coquille 1794920307 ; OTA 67b30b6 (main) : contenu
  // 1794950908, plus récent, mais pour l'ancienne coquille (1794566743). Valeurs de runtimeSince sur le dépôt.
  const r = d(otaManifest({ runtime: 'r90', seq: 1794950908, runtimeSeq: 1794566743 }),
    otaCtx({ build: { version: '2026.11.17-eb9b51d', seq: 1794925349, runtime: 'r91', runtimeSeq: 1794920307 }, shellRuntime: 'r91' }));
  sameJSON(r, { download: false, reason: 'pas encore publiée' });
});

test('mise à jour à chaud : empreinte différente, OTA pas encore publiée pour cette build (build 91, 17/11/2026)', async () => {
  const d = (m, c) => run(`liveUpdateDecision(${JSON.stringify(m)}, ${JSON.stringify(c)})`);
  // Contenu de la build plus ancien que l'OTA (seq), mais coquille de la build plus récente (runtimeSeq)
  const r = d(otaManifest({ runtime: 'r0', seq: 2000, runtimeSeq: 500 }), otaCtx({ build: { version: 'x', seq: 1000, runtime: 'r1', runtimeSeq: 800 } }));
  sameJSON(r, { download: false, reason: 'pas encore publiée' });
  assert.equal(await run('liveUpdateNoneText("pas encore publiée")'), 'Pas de mise à jour pour l\'instant');
  assert.equal(await run('liveUpdateNoneText("à jour")'), 'Tu as la dernière version');
});

test('mise à jour à chaud : paquet accepté seulement sous /bundles/ de ota.mdlf.app ou de mdlf-ota.vercel.app (audit M1)', () => {
  const bad = url => run(`liveUpdateDecision(${JSON.stringify(otaManifest({ url }))}, ${JSON.stringify(otaCtx())})`).reason;
  sameJSON(run('OTA_ORIGINS'), ['https://ota.mdlf.app/', 'https://mdlf-ota.vercel.app/'], 'origines figées, notre domaine d\'abord');
  assert.ok(Object.isFrozen(run('OTA_ORIGINS')));
  assert.ok(run('otaBundleUrlAllowed("https://mdlf-ota.vercel.app/bundles/2026.11.12-f50f417.zip")'));
  assert.ok(run('otaBundleUrlAllowed("https://ota.mdlf.app/bundles/2026.11.12-f50f417.zip")'));
  for (const url of [
    'https://ota.mdlf.app.evil.example/bundles/x.zip',          // notre domaine en préfixe d'un autre
    'https://evil.mdlf.app/bundles/x.zip',                      // autre sous-domaine
    'https://mdlf.app/bundles/x.zip',
    'http://ota.mdlf.app/bundles/x.zip',
    'https://ota.mdlf.app/bundles/../x.zip',
    'https://ota.mdlf.app@evil.example/bundles/x.zip',
    'https://evil.example/bundles/x.zip',                       // autre domaine
    'https://mdlf-ota.vercel.app.evil.example/bundles/x.zip',   // suffixe de domaine
    'https://evil.vercel.app/bundles/x.zip',                    // autre projet Vercel
    'https://MDLF-OTA.vercel.app/bundles/x.zip',                // casse
    'https://mdlf-ota.vercel.app:443/bundles/x.zip',            // port
    'http://mdlf-ota.vercel.app/bundles/x.zip',                 // http
    'https://mdlf-ota.vercel.app/x.zip',                        // hors /bundles/
    'https://mdlf-ota.vercel.app/api/ping.js',
    'https://mdlf-ota.vercel.app/bundlesx/x.zip',
    'https://mdlf-ota.vercel.app/bundles/',                     // pas de fichier
    'https://mdlf-ota.vercel.app/bundles/sub/x.zip',            // sous-dossier
    'https://mdlf-ota.vercel.app/bundles//evil.example/x.zip',  // « // »
    'https://mdlf-ota.vercel.app/bundles/../api/x.zip',         // remontée
    'https://mdlf-ota.vercel.app/bundles/..zip',
    'https://mdlf-ota.vercel.app/bundles/%2e%2e%2fapi%2fx.zip', // encodages
    'https://mdlf-ota.vercel.app/bundles/x%2Ezip',
    'https://mdlf-ota.vercel.app/bundles/x.zip%00',
    'https://mdlf-ota.vercel.app/bundles/x.zip?u=https://evil.example', // requête
    'https://mdlf-ota.vercel.app/bundles/x.zip#frag',
    'https://mdlf-ota.vercel.app@evil.example/bundles/x.zip',   // « @ » : vrai hôte evil.example
    'https://user@mdlf-ota.vercel.app/bundles/x.zip',
    'https://mdlf-ota.vercel.app/bundles/x@evil.example.zip',
    'https://mdlf-ota.vercel.app/bundles\\x.zip',               // barre inverse
    'https://mdlf-ota.vercel.app/bundles/x.zip ',               // espace, retour à la ligne
    'https://mdlf-ota.vercel.app/bundles/x.zip\n',
    ' https://mdlf-ota.vercel.app/bundles/x.zip',
    '//mdlf-ota.vercel.app/bundles/x.zip',                      // sans protocole
    'https://mdlf-ota.vercel.app/bundles/x.exe',                // pas un zip
    '', null,
  ]) assert.equal(bad(url), 'manifeste invalide', `refusé : ${JSON.stringify(url)}`);
  assert.equal(run('otaBundleUrlAllowed(["https://mdlf-ota.vercel.app/bundles/x.zip"])'), false, 'pas une chaîne');
});

test('mise à jour à chaud : manifeste signé (Capgo) accepté, clé de session transmise au module natif', async () => {
  const d = m => run(`liveUpdateDecision(${JSON.stringify(m)}, ${JSON.stringify(otaCtx())})`).reason;
  const signed = { checksum: 'L/cUKyz6Bt+jQ6aO==', sessionKey: 'qtD9Ol7XOmrZ2dPbdRQzaw==:u2aGLrKWgGASYQ+e/V==' };
  assert.equal(d(otaManifest(signed)), 'nouvelle version 2026.10.20-abc1234');
  assert.equal(d(otaManifest({ ...signed, sessionKey: 'pas-de-deux-points' })), 'manifeste invalide');
  assert.equal(d(otaManifest({ ...signed, sessionKey: '' })), 'manifeste invalide');
  assert.equal(d(otaManifest({ ...signed, checksum: 'abc def' })), 'manifeste invalide');
  assert.equal(d(otaManifest({ checksum: signed.checksum })), 'manifeste invalide', 'empreinte chiffrée sans clé de session');
  const { result, calls } = await otaScenario({ manifest: otaManifest(signed) });
  assert.equal(result.status, 'ready');
  sameJSON(calls[0], ['download', '2026.10.20-abc1234', signed.checksum, signed.sessionKey]);
});

test('mise à jour à chaud : ota.yml publie seulement un commit dont Tests est vert, derrière l\'environnement ota (audit M6)', () => {
  const ota = fs.readFileSync(path.join(ROOT, '.github/workflows/ota.yml'), 'utf8');
  const publish = ota.slice(ota.indexOf('\n  publish:'));
  assert.match(ota, /^permissions: \{\}$/m, 'aucun droit par défaut');
  assert.match(ota, /actions\/workflows\/tests\.yml\/runs\?head_sha=\$SHA/, 'attend Tests sur le SHA publié');
  assert.match(ota, /"completed success"\) echo "Tests verts\."; echo "sha=\$SHA" >> "\$GITHUB_OUTPUT"/);
  assert.match(publish, /needs: gate/);
  assert.match(publish, /environment: ota/);
  assert.match(publish, /ref: \$\{\{ needs\.gate\.outputs\.sha \}\}/, 'construit depuis le SHA vérifié, pas depuis main');
  assert.doesNotMatch(ota, /ref: main/);
  assert.doesNotMatch(ota, /paquet signé \(SHA-256\)/, 'une empreinte SHA-256 n\'est pas une signature');
  assert.match(ota, /secrets\.OTA_CAPGO_PRIVATE_KEY/);
});

const OTA_BG   = JSON.stringify([{ kind: 'background', value: '300000' }]);
const OTA_KILL = JSON.stringify([{ kind: 'kill' }]);

// answers : réponse de chaque origine (« error » : réseau, DNS, délai ; sinon un code HTTP), 200 par défaut.
// calls reçoit ['fetch', adresse] pour chaque manifeste demandé, et l'adresse du paquet passée au module natif.
async function otaScenario({ manifest = otaManifest(), session = null, now = false, bundles = [], current = 'builtin', answers = {} } = {}) {
  const calls = [];
  ctx.__calls = calls; ctx.__manifest = manifest; ctx.__bundles = bundles; ctx.__current = current; ctx.__answers = answers;
  ctx.activeSession = session;
  run(`window.MDLF_BUILD = { version: 'x', seq: 1000, runtime: 'r1' };
       __ota = { isNative: Native.isNative, ota: Native.ota, fetch: globalThis.fetch };
       Native.isNative = true;
       globalThis.fetch = async (u) => {
         if (!u.endsWith('/manifest.json')) throw new Error('adresse inattendue ' + u);
         const a = __answers[u.slice(0, -'manifest.json'.length)] ?? 200;
         if (__fetchLog) __calls.push(['fetch', u]);
         if (a === 'error') throw new TypeError('Load failed');
         return { ok: a >= 200 && a < 300, status: a, json: async () => __manifest };
       };
       Native.ota = {
         current: async () => ({ bundle: { id: __current } }),
         list: async () => __bundles,
         download: async (o) => { __calls.push(['download', o.version, o.checksum, ...(o.sessionKey ? [o.sessionKey] : []), ...(__fetchLog ? [o.url] : [])]); return { id: 'b1', version: o.version, status: 'success' }; },
         applyNow: async (id) => { __calls.push(['now', id]); return true; },
         applyAtNextLaunch: async (id, cond) => { __calls.push(['next', id]); __calls.push(['delay', JSON.stringify(cond)]); return true; },
       };`);
  try { return { result: await run(`checkLiveUpdate({ now: ${now} })`), calls }; }
  finally { run('Native.isNative = __ota.isNative; Native.ota = __ota.ota; globalThis.fetch = __ota.fetch; delete window.MDLF_BUILD;'); }
}
ctx.__fetchLog = false;

test('mise à jour à chaud : repli sur mdlf-ota.vercel.app seulement si notre domaine ne répond pas (réseau, DNS, 5xx)', () => {
  const fb = o => run(`otaShouldFallback(${JSON.stringify(o)})`);
  assert.equal(fb({ error: true }), true, 'réseau, DNS, délai dépassé');
  for (const st of [500, 502, 503, 504, 599]) assert.equal(fb({ status: st }), true, `HTTP ${st}`);
  for (const st of [200, 204, 304, 400, 403, 404, 429]) assert.equal(fb({ status: st }), false, `HTTP ${st} : réponse nette, pas de repli`);
  // Paquet : même origine que le manifeste qui a répondu, quel que soit l'hôte nommé par le manifeste
  const from = (u, o) => run(`otaBundleFrom(${JSON.stringify(u)}, ${JSON.stringify(o)})`);
  assert.equal(from('https://mdlf-ota.vercel.app/bundles/v1.zip', 'https://ota.mdlf.app/'), 'https://ota.mdlf.app/bundles/v1.zip');
  assert.equal(from('https://ota.mdlf.app/bundles/v1.zip', 'https://mdlf-ota.vercel.app/'), 'https://mdlf-ota.vercel.app/bundles/v1.zip');
  assert.equal(from('https://evil.example/bundles/v1.zip', 'https://ota.mdlf.app/'), null, 'paquet refusé : rien à télécharger');
  assert.equal(from('https://ota.mdlf.app/bundles/v1.zip', 'https://evil.example/'), null, 'origine inconnue');
});

test('mise à jour à chaud : notre domaine d\'abord, repli, paquet pris sur l\'origine qui a répondu', async () => {
  ctx.__fetchLog = true;
  const O1 = 'https://ota.mdlf.app/', O2 = 'https://mdlf-ota.vercel.app/';
  try {
    const ok = await otaScenario();
    sameJSON(ok.calls, [['fetch', O1 + 'manifest.json'], ['download', '2026.10.20-abc1234', OTA_SUM, O1 + 'bundles/2026.10.20-abc1234.zip'], ['next', 'b1'], ['delay', OTA_BG]],
      'notre domaine répond : le repli n\'est jamais appelé, le paquet vient de notre domaine (le manifeste nomme Vercel)');
    for (const a of ['error', 500, 503]) {
      const r = await otaScenario({ answers: { [O1]: a } });
      assert.equal(r.result.status, 'ready', `repli après ${a}`);
      sameJSON(r.calls.slice(0, 2), [['fetch', O1 + 'manifest.json'], ['fetch', O2 + 'manifest.json']]);
      assert.equal(r.calls[2][3], O2 + 'bundles/2026.10.20-abc1234.zip', 'paquet sur l\'origine de repli');
    }
    const net = await otaScenario({ answers: { [O1]: 404 } });
    assert.equal(net.result.status, 'error', '404 : pas de repli');
    sameJSON(net.calls, [['fetch', O1 + 'manifest.json']]);
    const none = await otaScenario({ answers: { [O1]: 'error', [O2]: 502 } });
    sameJSON(none.result, { status: 'error', reason: 'serveur de mise à jour injoignable' });
    // Repli sûr : le manifeste du repli passe par la même décision (paquet hors des origines refusé)
    const evil = await otaScenario({ answers: { [O1]: 'error' }, manifest: otaManifest({ url: 'https://evil.example/bundles/x.zip' }) });
    assert.equal(evil.result.status, 'none'); assert.equal(evil.calls.filter(c => c[0] === 'download').length, 0);
  } finally { ctx.__fetchLog = false; }
});

test('mise à jour à chaud : téléchargée (empreinte vérifiée), installée après 5 min en arrière-plan', async () => {
  const { result, calls } = await otaScenario();
  assert.equal(result.status, 'ready');
  sameJSON(calls, [['download', '2026.10.20-abc1234', OTA_SUM], ['next', 'b1'], ['delay', OTA_BG]]);
});

test('mise à jour à chaud : jamais installée en arrière-plan pendant une séance en cours', async () => {
  const { calls } = await otaScenario({ session: { exercises: [] } });
  sameJSON(calls.at(-1), ['delay', OTA_KILL], 'séance : seulement à la fermeture de l\'app, séance restaurée ensuite');
});

test('mise à jour à chaud : début et fin de séance rebasculent une mise à jour en file', async () => {
  const scenario = async ({ pending, session }) => {
    const calls = [];
    ctx.__calls = calls; ctx.__pending = pending; ctx.activeSession = session;
    run(`__ota2 = { isNative: Native.isNative, ota: Native.ota };
         Native.isNative = true;
         Native.ota = { pending: async () => __pending, setDelay: async (c) => { __calls.push(JSON.stringify(c)); return true; } };`);
    try { await run('otaSessionChanged()'); return calls; }
    finally { run('Native.isNative = __ota2.isNative; Native.ota = __ota2.ota;'); ctx.activeSession = null; }
  };
  sameJSON(await scenario({ pending: { id: 'b1' }, session: { exercises: [] } }), [OTA_KILL], 'début de séance');
  sameJSON(await scenario({ pending: { id: 'b1' }, session: null }), [OTA_BG], 'fin de séance');
  sameJSON(await scenario({ pending: null, session: { exercises: [] } }), [], 'rien en file : rien à faire');
});

test('mise à jour à chaud : « maintenant » appliquée tout de suite, sauf pendant une séance', async () => {
  assert.equal((await otaScenario({ now: true })).result.status, 'applied');
  const { result, calls } = await otaScenario({ now: true, session: { exercises: [] } });
  assert.equal(result.status, 'ready', 'séance en cours : attend la fin de la séance');
  sameJSON(calls.map(c => c[0]), ['download', 'next', 'delay']);
  sameJSON(calls.at(-1), ['delay', OTA_KILL], 'jamais en arrière-plan pendant la séance');
});

test('mise à jour à chaud : déjà téléchargée → pas de nouveau téléchargement ; en échec → jamais retentée', async () => {
  const ok = await otaScenario({ bundles: [{ id: 'b9', version: '2026.10.20-abc1234', status: 'success' }] });
  sameJSON(ok.calls, [['next', 'b9'], ['delay', OTA_BG]]);
  const ko = await otaScenario({ bundles: [{ id: 'b8', version: '2026.10.20-abc1234', status: 'error' }] });
  assert.equal(ko.result.status, 'none'); assert.equal(ko.calls.length, 0);
});

test('mise à jour à chaud : coquille native différente → rien n\'est téléchargé', async () => {
  const { result, calls } = await otaScenario({ manifest: otaManifest({ runtime: 'autre' }) });
  assert.equal(result.status, 'none'); assert.equal(calls.length, 0);
});

test('son : joué par iOS seulement si la coquille a le module (build 22+), sinon Web Audio', async () => {
  assert.equal(nativeContext({ native: false }).Native.sound.available, false, 'navigateur');
  assert.equal(nativeContext().Native.sound.available, false, 'build 21 : module absent');
  const c = nativeContext({ available: ['MdlfSound'] });
  assert.equal(c.Native.sound.available, true);
  c.Native.sound.play([{ freq: 660, start: 0, dur: .1 }]);
  await new Promise(r => setImmediate(r));
  assert.ok(c.calls.some(([n, m]) => n === 'MdlfSound' && m === 'play'), 'MdlfSound.play appelé');
  // Mélodies dans les bornes acceptées par SoundPlugin.swift (start < 5 s, dur < 2 s, 20 Hz–20 kHz)
  // (les timbres se composent avec des fonctions, woodblock() : le fichier est exécuté, pas découpé)
  const src = fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8');
  const mc = vm.createContext({ document: { addEventListener() {} } });
  vm.runInContext(src + '\nthis.MELODIES = MELODIES;', mc);
  const MELODIES = mc.MELODIES;
  assert.ok(Object.keys(MELODIES).length >= 5);
  for (const [name, notes] of Object.entries(MELODIES)) {
    for (const [f, s, d, g = 1] of notes) assert.ok(f > 20 && f < 20000 && s >= 0 && s < 5 && d > 0 && d < 2 && g > 0 && g <= 1, `${name} : note hors bornes`);
  }
});

test('haptic : le type demandé (medium, success) arrive au Taptic Engine, light par défaut', () => {
  const asked = [];
  const box = { data: { vibrateOn: true }, navigator: {}, document: { addEventListener() {} },
                Native: { haptic: k => { asked.push(k); return true; } } };
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8') + '\nthis.haptic = haptic;', c);
  c.haptic(); c.haptic('medium'); c.haptic('success'); c.haptic({ type: 'click' }); c.haptic('fort');
  sameJSON(asked, ['light', 'medium', 'success', 'light', 'light']);
  box.data.vibrateOn = false;
  c.haptic('medium');
  assert.equal(asked.length, 5, 'vibrations coupées dans les Réglages : rien');
});

test('sons : le volume choisi (Fort, Normal, Bas) part avec chaque note, Fort par défaut', () => {
  let sent = null;
  const box = { data: { soundOn: true }, navigator: {}, document: { addEventListener() {} },
                Native: { haptic: () => true, sound: { available: true, play: n => { sent = n; } } } };
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8') + '\nthis.playMelody = playMelody;', c);
  c.playMelody('restGo');
  assert.ok(sent.every(n => n.vol === 0.9), 'Fort par défaut');
  for (const [lvl, v] of [['normal', 0.6], ['bas', 0.35], ['inconnu', 0.9]]) {
    box.data.soundLevel = lvl; c.playMelody('restGo');
    assert.ok(sent.every(n => n.vol === v), lvl);
  }
  box.data.soundOn = false; sent = null; c.playMelody('restGo');
  assert.equal(sent, null, 'sons coupés : rien');
});

test('sons : tous passent alert:true (lecture iOS audible en mode silencieux, réglage éprouvé)', async () => {
  const alerts = {};
  const box = { data: { soundOn: true }, navigator: {}, document: { addEventListener() {} },
                Native: { haptic: () => true, sound: { available: true, play: (n, alert) => { box.last = alert; } } } };
  const c = vm.createContext(box);
  const src = fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8');
  vm.runInContext(src + '\nthis.playMelody = playMelody; this.names = Object.keys(MELODIES);', c);
  for (const name of c.names) { box.last = undefined; c.playMelody(name); alerts[name] = box.last; }
  assert.ok(Object.values(alerts).every(v => v === true), 'tous les sons en lecture iOS');
  assert.ok(Object.values(alerts).every(v => typeof v === 'boolean'), 'toujours un booléen');
  // Jusqu'au module : le paramètre part bien vers iOS (faux par défaut)
  const got = [];
  const n = nativeContext({ available: ['MdlfSound'], plugins: { MdlfSound: { play: async o => { got.push(o.alert); } } } });
  n.Native.sound.play([{ freq: 660, start: 0, dur: .1 }], true);
  n.Native.sound.play([{ freq: 660, start: 0, dur: .1 }]);
  await new Promise(r => setImmediate(r));
  sameJSON(got, [true, false]);
});

test('sons : décompte et GO de fin de repos baissent la musique (réglage, oui par défaut), rien d\'autre', () => {
  const sent = {};
  const box = { data: { soundOn: true }, navigator: {}, document: { addEventListener() {} },
                Native: { haptic: () => true, sound: { available: true, play: (n, alert, duck) => { box.last = duck; } } } };
  const c = vm.createContext(box);
  const src = fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8');
  vm.runInContext(src + '\nthis.playMelody = playMelody; this.names = Object.keys(MELODIES);', c);
  for (const name of c.names) { box.last = undefined; c.playMelody(name); sent[name] = box.last; }
  sameJSON(Object.keys(sent).filter(k => sent[k] === true).sort(), ['restCount', 'restGo']);
  assert.ok(Object.values(sent).every(v => typeof v === 'boolean'), 'toujours un booléen');
  box.data.duckMusic = false;
  c.playMelody('restGo');
  assert.equal(box.last, false, 'réglage coupé : musique jamais baissée');
});

test('sons : duck part vers iOS ; canDuck seulement si la coquille publie la méthode diagnostics (build 68)', async () => {
  const got = [];
  const n = nativeContext({ available: ['MdlfSound'], plugins: { MdlfSound: { play: async o => { got.push([o.alert, o.duck]); } } } });
  n.Native.sound.play([{ freq: 660, start: 0, dur: .1 }], true, true);
  n.Native.sound.play([{ freq: 660, start: 0, dur: .1 }], true);
  await new Promise(r => setImmediate(r));
  sameJSON(got, [[true, true], [true, false]]);
  assert.equal(n.Native.sound.canDuck, false, 'sans PluginHeaders');
  const b67 = [{ name: 'MdlfSound', methods: [{ name: 'play', rtype: 'promise' }] }];
  const b68 = [{ name: 'MdlfSound', methods: [{ name: 'play', rtype: 'promise' }, { name: 'diagnostics', rtype: 'promise' }] }];
  assert.equal(nativeContext({ available: ['MdlfSound'], headers: b67 }).Native.sound.canDuck, false, 'build 67');
  assert.equal(nativeContext({ available: ['MdlfSound'], headers: b68 }).Native.sound.canDuck, true, 'build 68');
  assert.equal(nativeContext({ native: false }).Native.sound.canDuck, false, 'navigateur');
});

// Contexte de haptics-audio.js avec une lecture iOS simulée : diag = état rendu par diagnostics()
function soundContext({ diag = null, canDuck = true, data = { soundOn: true } } = {}) {
  const sent = [];
  const box = { data, navigator: {}, document: { addEventListener() {} }, Date,
                setTimeout: (f) => { f(); return 1; },
                Native: { haptic: () => true, sound: { available: true, canDuck,
                  play: (notes, alert, duck) => { sent.push({ notes, duck }); },
                  diagnostics: async () => (typeof diag === 'function' ? diag() : diag) } } };
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8')
    + '\nthis.playMelody = playMelody; this.soundProblems = soundProblems; this.wakeAudio = wakeAudio;'
    + ' this.testRestEndSound = testRestEndSound; this.testPitches = testPitches; this.lastCheck = () => lastSoundCheck; this.audioCtx = () => audioCtx;', c);
  return { c, sent, box };
}
const SOUND_OK = { category: 'AVAudioSessionCategoryPlayback', sessionActive: true, engineRunning: true, journal: [] };

test('sons iOS : aucun contexte Web Audio dans l\'app (WebKit changerait la catégorie de toute la session)', () => {
  const { c } = soundContext();
  let created = 0;
  c.AudioContext = function () { created++; this.state = 'running'; };
  c.wakeAudio();
  assert.equal(created, 0, 'lecture iOS : pas de contexte Web Audio');
  assert.equal(c.audioCtx(), null);
});

test('sons iOS : état relu après chaque son ; panne détectée (catégorie, session, moteur, échec du journal)', () => {
  const { c } = soundContext();
  assert.equal(c.soundProblems(SOUND_OK).length, 0);
  assert.equal(c.soundProblems(null).length, 0, 'build ancienne : rien à dire');
  const now = Date.parse('2026-11-15T10:00:05Z');
  sameJSON(Array.from(c.soundProblems({ ...SOUND_OK, category: 'AVAudioSessionCategoryAmbient' })), ['catégorie AVAudioSessionCategoryAmbient']);
  assert.ok(c.soundProblems({ ...SOUND_OK, sessionActive: false })[0].includes('session'));
  assert.ok(c.soundProblems({ ...SOUND_OK, engineRunning: false })[0].includes('moteur'));
  const recent = { ...SOUND_OK, journal: ['2026-11-15T10:00:05Z échec lecture : refus (NSOSStatusErrorDomain 561015905)'] };
  sameJSON(Array.from(c.soundProblems(recent, now)), ['échec lecture : refus (NSOSStatusErrorDomain 561015905)']);
  const old = { ...SOUND_OK, journal: ['2026-11-15T09:50:00Z échec lecture : refus'] };
  assert.equal(c.soundProblems(old, now).length, 0, 'un vieil échec du journal ne compte plus');
});

test('sons iOS : lecture en panne → le son suivant force la remise en état (duck), le GO est rejoué', async () => {
  let state = { ...SOUND_OK, category: 'AVAudioSessionCategoryAmbient' };
  const { c, sent } = soundContext({ diag: () => state });
  const r1 = await c.playMelody('validation');
  assert.equal(r1.ok, false);
  sameJSON(sent.map(s => s.duck), [false], 'série validée : pas de duck');
  assert.equal(c.lastCheck().ok, false);
  state = SOUND_OK;
  await c.playMelody('validation');
  sameJSON(sent.map(s => s.duck), [false, true], 'son suivant : duck forcé, catégorie refixée par le module');
  await c.playMelody('validation');
  sameJSON(sent.map(s => s.duck), [false, true, false], 'remis en état : plus de duck forcé');
  // GO perdu : rejoué une seule fois, avec la remise en état
  state = { ...SOUND_OK, engineRunning: false };
  sent.length = 0;
  const go = await c.playMelody('restGo');
  assert.equal(sent.length, 2, 'GO rejoué une fois');
  assert.equal(sent[1].duck, true);
  assert.equal(go.ok, false, 'toujours en panne : la notification de fin de repos reste en filet');
});

test('sons iOS : build sans diagnostics → rien de relu, comportement d\'avant', async () => {
  const { c, sent } = soundContext({ canDuck: false, diag: () => { throw new Error('jamais appelé'); } });
  const r = await c.playMelody('restGo');
  assert.equal(r.ok, true);
  assert.equal(sent.length, 1);
});

test('Réglages › Tester la fin de repos : 3 bips de décompte puis le GO en un bloc, avec les vrais réglages', async () => {
  const { c, sent, box } = soundContext({ diag: SOUND_OK });
  box.data.soundLevel = 'normal';
  const r = await c.testRestEndSound();
  // Un seul envoi (une seconde juste entre les sons, tenue par la lecture : js/core/sound-cues.js)
  assert.equal(sent.length, 1);
  const firsts = sent[0].notes.filter((n, i, a) => i === 0 || n.start - a[i - 1].start > 0.15);
  sameJSON(firsts.map(n => [n.freq, n.start]), [[587, 0], [587, 1], [587, 2], [494, 3]]);
  assert.ok(sent.every(s => s.duck === true), 'décompte et GO baissent la musique (réglage par défaut)');
  assert.ok(sent.every(s => s.notes.every(n => n.vol === 0.6)), 'volume choisi');
  assert.equal(r.ok, true);
  box.data.duckMusic = false; sent.length = 0;
  await c.testRestEndSound();
  assert.ok(sent.every(s => s.duck === false), 'réglage coupé : musique jamais baissée');
});

test('Réglages › Tester les hauteurs : 440, 660, 880 puis 1320 Hz, un bip à la fois, numéro allumé avant chaque bip', async () => {
  const { c, sent, box } = soundContext({ diag: SOUND_OK });
  const steps = [];
  const delays = [];
  const realTimeout = box.setTimeout;
  box.setTimeout = (f, ms) => { if (ms >= 0 && ms % 800 === 0) delays.push(ms); return realTimeout(f, ms); };
  const r = await c.testPitches(i => steps.push([i, sent.length]));
  sameJSON(sent.map(s => s.notes.map(n => n.freq)), [[440], [660], [880], [1320]]);
  sameJSON(steps, [[0, 0], [1, 1], [2, 2], [3, 3]], 'le numéro s\'allume juste avant son bip');
  assert.ok([0, 800, 1600, 2400].every(ms => delays.includes(ms)), '0,8 s entre deux bips');
  assert.ok(sent.every(s => s.duck === false), 'test des hauteurs : musique jamais baissée');
  assert.equal(r.ok, true);
  box.data.soundOn = false; sent.length = 0;
  await c.testPitches();
  assert.equal(sent.length, 0, 'sons coupés : rien');
});

test('Native.sound.diagnostics : null hors app ou build sans la méthode, état du module sinon', async () => {
  assert.equal(await nativeContext({ native: false }).Native.sound.diagnostics(), null);
  assert.equal(await nativeContext({ available: ['MdlfSound'] }).Native.sound.diagnostics(), null, 'build 67');
  const b68 = [{ name: 'MdlfSound', methods: [{ name: 'play' }, { name: 'diagnostics' }] }];
  const n = nativeContext({ available: ['MdlfSound'], headers: b68, plugins: { MdlfSound: { diagnostics: async () => SOUND_OK } } });
  sameJSON(await n.Native.sound.diagnostics(), SOUND_OK);
  const ko = nativeContext({ available: ['MdlfSound'], headers: b68, plugins: { MdlfSound: { diagnostics: async () => { throw new Error('x'); } } } });
  assert.equal(await ko.Native.sound.diagnostics(), null);
  assert.equal(await nativeContext().Native.notificationPermission(), 'prompt');
  assert.equal(await nativeContext({ native: false }).Native.notificationPermission(), null);
});

// Coquille du 21/11/2026 : selfTest publié (diagnostic mesuré) et « reset » compris par play
const SOUND_B70 = [{ name: 'MdlfSound', methods: [{ name: 'play' }, { name: 'diagnostics' }, { name: 'selfTest' }] }];

test('Native.sound.selfTest : absent hors app, sur Android et dans les builds 68-69 ; reset envoyé seulement s\'il est compris', async () => {
  const b68 = [{ name: 'MdlfSound', methods: [{ name: 'play' }, { name: 'diagnostics' }] }];
  assert.equal(nativeContext({ native: false }).Native.sound.canSelfTest, false, 'navigateur');
  assert.equal(await nativeContext({ native: false }).Native.sound.selfTest([]), null, 'navigateur : null, sans erreur');
  assert.equal(nativeContext({ platform: 'android', available: ['MdlfSound'] }).Native.sound.canSelfTest, false, 'Android');
  assert.equal(nativeContext({ available: ['MdlfSound'], headers: b68 }).Native.sound.canSelfTest, false, 'build 68-69');
  const got = [];
  const res = { file: { played: true } };
  const n = nativeContext({ available: ['MdlfSound'], headers: SOUND_B70, plugins: { MdlfSound: {
    play: async o => { got.push(o); }, selfTest: async o => { got.push(o); return res; } } } });
  assert.equal(n.Native.sound.canSelfTest, true);
  assert.equal(await n.Native.sound.selfTest([{ name: 'GO', at: 3 }]), res);
  n.Native.sound.play([{ freq: 660, start: 0, dur: .1 }], true, false, true);
  n.Native.sound.play([{ freq: 660, start: 0, dur: .1 }], true, false);
  await new Promise(r => setImmediate(r));
  sameJSON(got.map(o => o.steps ? 'selfTest' : o.reset === true), ['selfTest', true, false]);
  assert.ok(!('reset' in got[2]), 'son ordinaire : forme d\'avant');
  const old = []; const o68 = nativeContext({ available: ['MdlfSound'], headers: b68, plugins: { MdlfSound: { play: async o => { old.push(o); } } } });
  o68.Native.sound.play([{ freq: 660, start: 0, dur: .1 }], true, false, true);
  await new Promise(r => setImmediate(r));
  assert.ok(!('reset' in old[0]), 'build 68-69 : jamais de reset');
  const ko = nativeContext({ available: ['MdlfSound'], headers: SOUND_B70, plugins: { MdlfSound: { selfTest: async () => { throw new Error('x'); } } } });
  assert.equal(await ko.Native.sound.selfTest([]), null, 'échec : null');
});

test('sons iOS (coquille du 21/11) : la panne relue se répare par « reset », sans changer la catégorie par un duck', async () => {
  let state = { ...SOUND_OK, engineRunning: false };
  const sent = [];
  const box = { data: { soundOn: true }, navigator: {}, document: { addEventListener() {} }, Date, setTimeout: (f) => { f(); return 1; },
                Native: { haptic: () => true, sound: { available: true, canDuck: true, canSelfTest: true,
                  play: (notes, alert, duck, reset) => { sent.push({ duck, reset }); }, diagnostics: async () => state } } };
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8') + '\nthis.playMelody = playMelody;', c);
  await c.playMelody('validation');
  state = SOUND_OK;
  await c.playMelody('validation');
  sameJSON(sent, [{ duck: false, reset: false }, { duck: false, reset: true }]);
  // GO perdu : rejoué une fois avec reset ; le duck du réglage reste celui de la fin de repos
  state = { ...SOUND_OK, engineRunning: false }; sent.length = 0;
  await c.playMelody('restGo');
  sameJSON(sent, [{ duck: true, reset: false }, { duck: true, reset: true }]);
});

test('Diagnostic du son : la vraie fin de repos confiée au module (3-2-1 puis GO, 1 s d\'écart, réglages)', async () => {
  let asked = null;
  const box = { data: { soundOn: false, soundLevel: 'bas', duckMusic: false }, navigator: {}, document: { addEventListener() {} },
                Native: { haptic: () => true, sound: { available: true, canDuck: true, canSelfTest: true,
                  play() {}, selfTest: async steps => { asked = steps; return { ok: 1 }; } } } };
  const c = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8') + '\nthis.runSoundSelfTest = runSoundSelfTest;', c);
  sameJSON(await c.runSoundSelfTest(), { ok: 1 });
  sameJSON(asked.map(s => [s.name, s.at, s.notes[0].freq, s.duck]),
    [['Décompte 3', 0, 587, false], ['Décompte 2', 1, 587, false], ['Décompte 1', 2, 587, false], ['GO', 3, 494, false]]);
  assert.ok(asked.every(s => s.notes.every(n => n.vol === 0.35)), 'volume choisi, même sons coupés (test demandé exprès)');
  box.Native.sound.canSelfTest = false;
  assert.equal(await c.runSoundSelfTest(), null, 'coquille sans selfTest : rien');
});

// Cas réel de la build 91 (22/11/2026, iPhone de Maxence, en séance) : moteur arrêté par une reconfiguration à
// 15:03:03, son de 15:03:06 jamais sorti, et pourtant tout l'état relu disait « joué »
const BUILD91_JOURNAL = ['2026-11-22T14:47:35Z interruption (début)', '2026-11-22T14:47:35Z moteur reconfiguré par iOS (en marche : false)',
  '2026-11-22T14:47:55Z interruption (fin)', '2026-11-22T14:47:56Z moteur reconfiguré par iOS (en marche : false)',
  '2026-11-22T14:51:06Z moteur reconfiguré par iOS (en marche : true)', '2026-11-22T15:03:03Z moteur reconfiguré par iOS (en marche : false)'];

test('son, cas de la build 91 : sans confirmation d\'iOS, jamais « joué » ; son non confirmé → panne, GO rejoué avec remise en état', async () => {
  const sentAt = Date.parse('2026-11-22T15:03:06Z');
  const base = { ...SOUND_OK, journal: BUILD91_JOURNAL };
  const { c } = soundContext();
  // État relu « sain » (catégorie, session, moteur) : seul lastPlay dit la vérité
  assert.equal(c.soundProblems(base, sentAt).length, 0, 'build 91 : rien ne permettait de voir la panne');
  const muet = { ...base, lastPlay: { at: '2026-11-22T15:03:06Z', via: 'moteur', played: false, detail: 'sortie muette (aucune confirmation d\'iOS)' } };
  sameJSON(Array.from(c.soundProblems(muet, sentAt)), ['son pas joué (sortie muette (aucune confirmation d\'iOS))']);
  assert.equal(c.soundProblems({ ...base, lastPlay: { at: '2026-11-22T15:03:06Z', via: 'repli', played: true } }, sentAt).length, 0, 'repli réussi : le son est sorti');
  assert.equal(c.soundProblems({ ...base, lastPlay: { at: '2026-11-22T15:03:06Z', via: 'son système' } }, sentAt).length, 1, 'son système seul : signalé');
  assert.equal(c.soundProblems({ ...base, lastPlay: { at: '2026-11-22T14:00:00Z', via: 'moteur', played: false } }, sentAt).length, 0, 'ancienne lecture : ne compte pas');

  // Coquille qui confirme : GO non confirmé → rejoué une fois avec « reset » ; lastSoundCheck ne dit pas « joué »
  const sent = [];
  let state = muet;
  const box = { data: { soundOn: true, duckMusic: false }, navigator: {}, document: { addEventListener() {} }, Date: class extends Date { static now() { return sentAt; } },
                setTimeout: (f) => { f(); return 1; },
                Native: { haptic: () => true, sound: { available: true, canDuck: true, canSelfTest: true,
                  play: (notes, alert, duck, reset) => { sent.push({ duck, reset }); }, diagnostics: async () => state } } };
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8') + '\nthis.playMelody = playMelody; this.lastCheck = () => lastSoundCheck;', ctx);
  const go = await ctx.playMelody('restGo');
  sameJSON(sent, [{ duck: false, reset: false }, { duck: false, reset: true }], 'GO rejoué avec remise en état');
  assert.equal(go.ok, false, 'notification de fin de repos gardée en filet');
  assert.equal(ctx.lastCheck().played, false);
  state = { ...base, lastPlay: { at: '2026-11-22T15:03:06Z', via: 'moteur', played: true } };
  await ctx.playMelody('validation');
  assert.equal(ctx.lastCheck().played, true, 'confirmé par iOS');
  state = base;   // build sans lastPlay
  await ctx.playMelody('validation');
  assert.equal(ctx.lastCheck().played, null, 'build sans confirmation : inconnu, pas « joué »');
});

test('son, cas de la build 91 : relu après la fin du son et le délai de confirmation (coquille qui confirme)', async () => {
  const delays = [];
  const box = { data: { soundOn: true }, navigator: {}, document: { addEventListener() {} }, Date,
                setTimeout: (f, ms) => { delays.push(ms); f(); return 1; },
                Native: { haptic: () => true, sound: { available: true, canDuck: true, canSelfTest: true, play() {}, diagnostics: async () => SOUND_OK } } };
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/haptics-audio.js'), 'utf8') + '\nthis.playMelody = playMelody;', ctx);
  await ctx.playMelody('restGo');   // 0,59 s de son
  assert.ok(delays.at(-1) >= 350 + 590 + 900 - 1, `relu après la confirmation ${delays}`);
  box.Native.sound.canSelfTest = false; delays.length = 0;
  await ctx.playMelody('restGo');
  // Build 68-69 : relu 350 ms après le départ de la dernière note (0,26 s pour le GO ; un bloc 3-2-1-GO : après le GO)
  assert.equal(delays.at(-1), 350 + 260, 'build 68-69 : relu après le départ de la dernière note');
});

test('Diagnostic du son, cas de la build 91 : « Pas joué » quand iOS ne confirme pas, même si le mélangeur a rendu du son ; repli compté joué', () => {
  const c = soundReportContext();
  const r = JSON.parse(JSON.stringify(SELF_OK));
  r.steps[3] = { ...r.steps[3], played: false, via: 'moteur' };              // niveau mesuré −11,6 dB, sortie muette
  r.steps[2] = { ...r.steps[2], peakDb: -160, buffers: 0, played: true, via: 'repli' };   // moteur à l'arrêt, repli entendu
  const rep = c.soundDiagReport(r);
  sameJSON(Array.from(rep.rows.find(x => x[0] === 'Bip de départ')), ['Bip de départ', 'Pas joué', false]);
  sameJSON(Array.from(rep.rows.find(x => x[0] === 'Décompte 1')), ['Décompte 1', 'Joué', true]);
  assert.equal(rep.title, 'L\'app n\'a pas joué le bip de départ');
  assert.ok(rep.text.includes('GO : pas joué') && rep.text.includes('confirmé non') && rep.text.includes('par repli'), rep.text);
});

test('Diagnostic du son (builds 68-69 et suivantes) : « Dernier son » ne dit « joué » que si iOS l\'a confirmé', async () => {
  const at = Date.parse('2026-11-22T15:03:09Z');
  const make = check => {
    const ctx = vm.createContext({ registerActions() {}, Date, Math, Number, Array, String, JSON, data: {}, lastSoundCheck: check,
      Native: { sound: { diagnostics: async () => ({ ...SOUND_OK, journal: BUILD91_JOURNAL }) }, notificationPermission: async () => 'granted' } });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/features/sound-diagnostic.js'), 'utf8') + '\nthis.soundStateText = soundStateText;', ctx);
    return ctx.soundStateText();
  };
  assert.ok((await make({ at, ok: true, reasons: [], played: null })).includes('envoyé, lecture non confirmée par iOS'));
  assert.ok((await make({ at, ok: true, reasons: [], played: true, via: 'moteur' })).includes('joué (confirmé par iOS)'));
  assert.ok((await make({ at, ok: true, reasons: [], played: true, via: 'repli' })).includes('joué par le repli'));
  const ko = await make({ at, ok: false, reasons: ['son pas joué (sortie muette)'], played: false });
  assert.ok(ko.includes('en panne : son pas joué') && !/· joué/.test(ko), ko);
});

// Rapport du diagnostic (js/features/sound-diagnostic.js), fonction pure
function soundReportContext() {
  const c = vm.createContext({ registerActions() {}, Date, Math, Number, Array, String, JSON });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/features/sound-diagnostic.js'), 'utf8') + '\nthis.soundDiagReport = soundDiagReport;', c);
  return c;
}
const SELF_OK = {
  before: { outputs: [{ type: 'Speaker', name: 'Speaker' }], outputVolume: 0.8, otherAudioPlaying: false, category: 'AVAudioSessionCategoryPlayback',
            mode: 'AVAudioSessionModeDefault', categoryOptions: ['mixWithOthers'], sessionActive: true, engineRunning: true,
            secondaryAudioShouldBeSilencedHint: false, sampleRate: 48000, journal: ['2026-11-21T10:00:00Z diagnostic du son fait'] },
  silentMode: 'on', silentMs: 4,
  file: { played: true, peakDb: -2.4, avgDb: -12.2, ms: 640 },
  steps: ['Décompte 3', 'Décompte 2', 'Décompte 1', 'GO'].map(name => ({ name, peakDb: -11.6, rmsDb: -15, buffers: 40, ducking: true, engineRunning: true })),
  after: { category: 'AVAudioSessionCategoryPlayback', sessionActive: true, engineRunning: true, journal: [] },
};

test('Diagnostic du son : verdict, action courte, cause, aide, « Joué » ou « Pas joué » par son ; dB et moteur dans la copie seulement', () => {
  const c = soundReportContext();
  const r = c.soundDiagReport(SELF_OK, { soundOn: true, soundLevel: 'fort', duckMusic: true, notifications: 'granted' });
  const row = k => r.rows.find(x => x[0] === k);
  assert.equal(r.ok, true);
  assert.equal(r.title, 'L\'app joue le son, c\'est l\'iPhone qui le bloque');
  assert.equal(r.detail, '', 'titre suffisant : pas de phrase redite');
  // Volume à 80 % : pas de « Monte le volume », Concentration d'abord, puis la sortie, puis le support
  assert.equal(r.action, 'Vérifie que le mode Concentration est coupé (Centre de contrôle).');
  assert.ok(r.help.startsWith('Le son sort par le haut‑parleur') && r.help.endsWith('envoie le diagnostic au support.'), r.help);
  const bas = JSON.parse(JSON.stringify(SELF_OK)); bas.before.outputVolume = 0.3;
  const rb = c.soundDiagReport(bas);
  assert.equal(rb.action, 'Monte le volume avec les boutons sur le côté.');
  assert.ok(rb.help.startsWith('Vérifie que le mode Concentration'), rb.help);
  assert.equal(row('Sortie')[1], 'Haut-parleur');
  assert.equal(row('Volume')[1], '80 %');
  sameJSON(Array.from(row('Mode silencieux')), ['Mode silencieux', 'Sans effet sur les sons de l\'app'], 'état estimé : copie seulement');
  sameJSON(Array.from(row('Son enregistré')), ['Son enregistré', 'Joué', true]);
  sameJSON(Array.from(row('Bip de départ')), ['Bip de départ', 'Joué', true]);
  assert.equal(row('Pendant ce test')[1], 'Tous les sons joués');
  assert.equal(row('Avant ce test')[1], 'Aucun incident');
  const vue = r.rows.map(x => `${x[0]} ${x[1]}`).join(' | ') + r.title + r.detail + r.action + r.help;
  assert.ok(!/dB|moteur|activé|désactivé|Maxence/.test(vue), `vue simple sans jargon ni état estimé : ${vue}`);
  for (const part of ['à envoyer à contact@mdlf.app', 'Verdict : L\'app joue le son', 'À faire : Vérifie que le mode Concentration', 'Speaker « Speaker »', 'Volume : 80',
    'Mode silencieux : on', 'GO : joué, pic −12', 'moteur oui', 'Session avant : Playback · Default · mixWithOthers', 'Notifications : granted', 'diagnostic du son fait'])
    assert.ok(r.text.includes(part), `texte copié : ${part}`);
  assert.ok(!r.text.includes('Maxence'), 'support, jamais un prénom');

  // GO muet (moteur arrêté), le reste joué : verdict nommé, action courte, comment fermer l'app
  const mute = JSON.parse(JSON.stringify(SELF_OK));
  mute.steps[3] = { ...mute.steps[3], peakDb: -160, buffers: 0, engineRunning: false };
  mute.before.outputs = [{ type: 'BluetoothA2DPOutput', name: 'AirPods de Max' }];
  mute.before.lastIncident = { kind: 'interruption', detail: 'Interruption (appel, Siri, alarme…)', at: '2026-11-21T10:02:00Z' };
  const m = c.soundDiagReport(mute);
  assert.equal(m.ok, false);
  assert.equal(m.title, 'L\'app n\'a pas joué le bip de départ');
  assert.equal(m.detail, 'Le problème vient de l\'app, pas de ton iPhone.');
  assert.equal(m.action, 'Ferme l\'app, rouvre‑la, puis refais le test.');
  assert.ok(m.help.includes('sélecteur d\'apps') && m.help.endsWith('envoie le diagnostic au support.'), m.help);
  sameJSON(Array.from(m.rows.find(x => x[0] === 'Bip de départ')), ['Bip de départ', 'Pas joué', false]);
  sameJSON(Array.from(m.rows.find(x => x[0] === 'Pendant ce test')), ['Pendant ce test', 'Le bip de départ n\'a pas été joué', false]);
  assert.ok(m.rows.find(x => x[0] === 'Avant ce test')[1].startsWith('Interruption (appel'));
  assert.equal(m.rows.find(x => x[0] === 'Sortie')[1], 'Bluetooth (AirPods de Max)');
  assert.ok(m.text.includes('GO : pas joué, pic −160') && m.text.includes('moteur non') && m.text.includes('Pendant ce test : Le bip de départ n\'a pas été joué'));
  // Tout joué vers des AirPods : l'aide nomme l'appareil qui prend le son
  const bt = JSON.parse(JSON.stringify(SELF_OK)); bt.before.outputs = [{ type: 'BluetoothA2DPOutput', name: 'AirPods de Max' }];
  assert.ok(c.soundDiagReport(bt).help.startsWith('Le son part vers AirPods de Max. Débranche‑le'), c.soundDiagReport(bt).help);
  const wired = JSON.parse(JSON.stringify(SELF_OK)); wired.before.outputs = [{ type: 'Headphones', name: '' }];
  assert.ok(c.soundDiagReport(wired).help.startsWith('Le son part vers Casque filaire.'));

  const two = JSON.parse(JSON.stringify(SELF_OK));
  two.steps[2].peakDb = -90; two.steps[3].peakDb = -90;
  const t2 = c.soundDiagReport(two);
  assert.equal(t2.title, 'L\'app n\'a pas joué le décompte 1 et le bip de départ');
  assert.equal(t2.rows.find(x => x[0] === 'Pendant ce test')[1], 'Le décompte 1 et le bip de départ n\'ont pas été joués');
  two.steps.forEach(s => { s.peakDb = -90; });
  assert.equal(c.soundDiagReport(two).title, 'L\'app n\'a pas joué la fin de repos', 'fichier seul');
  two.file = { played: false, error: 'lecture refusée par iOS' };
  const none = c.soundDiagReport(two);
  assert.equal(none.title, 'L\'app n\'a joué aucun son');
  assert.equal(none.rows.find(x => x[0] === 'Son enregistré')[1], 'Pas joué');
  assert.ok(none.text.includes('non joué (lecture refusée par iOS)'));
  const fileOnly = JSON.parse(JSON.stringify(SELF_OK)); fileOnly.file.peakDb = -120;
  const fo = c.soundDiagReport(fileOnly);
  assert.equal(fo.title, 'L\'app n\'a pas joué le son enregistré');
  assert.equal(fo.rows.find(x => x[0] === 'Pendant ce test')[1], 'Le son enregistré n\'a pas été joué');
  assert.equal(c.soundDiagReport({}).title, 'L\'app n\'a joué aucun son', 'résultat vide : pas d\'erreur');
});

// ── Sons du tempo guidé (tests dans tempo-sons.mjs) ─────────

(await import('./tempo-sons.mjs')).default({ test, assert, sameJSON, ROOT });
// Sons programmés des minuteurs : 3-2-1 régulier quoi qu'il arrive au JS (tests dans sound-cues.mjs)
(await import('./sound-cues.mjs')).default({ test, assert, ROOT });

// ── Muscles (tests/unit/muscles.mjs) ────────────────────────

(await import('./muscles.mjs')).default({ test, app, run, reset, sameJSON, assert, ROOT });
(await import('./atlas.mjs')).default({ test, app, run, sameJSON, assert, ROOT });
(await import('./supersets.mjs')).default({ test, app, run, reset, sameJSON, assert });

// ── Partage de séance (tests dans share.mjs) ────────────────

(await import('./share.mjs')).default({ test, app, run, reset, sameJSON, nativeContext });

// ── Icône de l'app (tests dans app-icons.mjs) ──────────────

(await import('./app-icons.mjs')).default({ test, app, run, sameJSON, assert, nativeContext });

// ── Supprimés récemment (tests dans trash.mjs) ─────────────

(await import('./trash.mjs')).default({ test, app, run, reset, assert });

// ── Séance libre (tests dans free-session.mjs) ─────────────

(await import('./free-session.mjs')).default({ test, app, run, reset, assert });
// ── Regard neuf du 16/11, mots et accès : noms en clair, export CSV, carte de sauvegarde (tests dans mots-yn2.mjs) ──
(await import('./mots-yn2.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Extension triceps poulie haute et basse (tests dans triceps-poulies.mjs) ──

(await import('./triceps-poulies.mjs')).default({ test, run, reset, assert, sameJSON });
(await import('./textes-affiches.mjs')).default({ test, assert, ROOT });
(await import('./liens.mjs')).default({ test, assert, ROOT });   // liens et actions en texte : css/liens.css tenue à jour

// ── Récupération par muscle (tests dans recovery.mjs) ──────

(await import('./recovery.mjs')).default({ test, app, run, reset, assert });
(await import('./rotation.mjs')).default({ test, run, reset, assert });

// ── Mesures : répétitions, durée, cardio (tests dans measures.mjs) ──

(await import('./measures.mjs')).default({ test, app, run, reset, assert, ROOT });

// ── Vacuum : maintiens guidés, transverse seul (tests dans vacuum.mjs) ──
(await import('./vacuum.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Comment faire : consignes des exercices (tests dans howto.mjs) ──

(await import('./howto.mjs')).default({ test, run, reset, assert });

// ── Course et vélo : allure, entraînements de Santé (tests dans cardio.mjs) ──

(await import('./cardio.mjs')).default({ test, run, reset, assert, sameJSON, nativeContext });
// ── Machines de cardio : réglage noté au chrono, bilan, rameur, alias affiché (tests dans machines.mjs) ──
(await import('./machines.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Fiches demandées par le coach Elkoue : convergent, sissy squat, Butterfly (tests dans exos-elkoue.mjs) ──
(await import('./exos-elkoue.mjs')).default({ test, run, reset, assert, ROOT });

// ── Mensurations et photos de progression (tests dans body-measures.mjs) ──
(await import('./body-measures.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });

// ── Synchronisation du compte (tests dans sync.mjs) ──
(await import('./sync.mjs')).default({ test, run, assert, sameJSON, ROOT });

// ── Compte : connexion, pseudo, avatar, identités (tests dans account.mjs) ──
(await import('./account.mjs')).default({ test, run, assert, sameJSON, nativeContext, ROOT });
// ── Préparation Android : empreintes natives, pont natif sur Android, modules Kotlin (tests dans android.mjs) ──
(await import('./android.mjs')).default({ test, assert, run, app, reset, nativeContext, ROOT });

// ── Strava : règles et chiffrement des fonctions serveur, export côté app (strava-server.mjs, strava.mjs) ──
(await import('./strava-server.mjs')).default({ test, assert, sameJSON, ROOT });
(await import('./strava.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Social : fonction serveur report (tests dans report.mjs) ──
(await import('./report.mjs')).default({ test, assert, sameJSON, ROOT });
// ── Tarifs du 30/10 : demande du rôle coach (tests dans coach-request.mjs) ──
(await import('./coach-request.mjs')).default({ test, assert, ROOT });
// ── Badge « Carte pro déclarée » des coachs (tests dans coach-card.mjs) ──
(await import('./coach-card.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Juridique : lettre d'information, pages juridiques, prix des CGV (tests dans juridique.mjs) ──
(await import('./juridique.mjs')).default({ test, run, assert, sameJSON, ROOT });

// ── Hébergement Cloudflare Pages : traduction des vercel.json, sites construits (tests dans hebergement.mjs) ──
(await import('./hebergement.mjs')).default({ test, assert, ROOT });
// ── Payant : signature d'Apple, achats et notifications (tests dans payant.mjs) ──
(await import('./payant.mjs')).default({ test, assert, sameJSON, ROOT });
// ── Fonctions Edge : garde de l'appelant (verify_jwt = false) (auth-guard.mjs) ──
(await import('./auth-guard.mjs')).default({ test, assert, sameJSON, ROOT });
// ── Social : logique pure (tests dans social.mjs) ──
(await import('./social.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Tranche d'âge partagée par Apple, effets sur le social (tests dans age-range.mjs) ──
(await import('./age-range.mjs')).default({ test, run, assert, sameJSON });
// ── Lecture et dictée d'un programme sur l'iPhone : pont js/platform/plan-reader.js, contrat du Swift (plan-reader.mjs) ──
(await import('./plan-reader.mjs')).default({ test, assert, sameJSON, ROOT });
// ── pdf.js embarqué (vendor/pdfjs/) : build legacy 4.10.38, empreintes sha256 figées (pdfjs-vendor.mjs) ──
(await import('./pdfjs-vendor.mjs')).default({ test, assert, ROOT });
// ── Import d'un programme : cas réels lus sur un iPhone (plan-reels.mjs, tools/plan-corpus/reels.mjs) ──
(await import('./plan-reels.mjs')).default({ test, assert });
// ── Garde des mises à jour à chaud : features.json et la dernière build examinée (features.mjs, docs/REVUE_APPLE.md 6.2) ──
(await import('./features.mjs')).default({ test, assert, ROOT });
// ── Prise d'un exercice et ordre de la séance (tests dans grips.mjs) ──
(await import('./grips.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Coach : nettoyage, programmes envoyés, import et mise à jour (tests dans coach.mjs) ──
(await import('./coach.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Commentaires et messages coach ↔ élève (tests dans comments.mjs et coach-chat.mjs) ──
(await import('./comments.mjs')).default({ test, run, assert, sameJSON, ROOT });
(await import('./coach-chat.mjs')).default({ test, run, assert, sameJSON });
// ── Visio coach ↔ élève (tests dans visio.mjs : règles, machine d'états, appel entre deux faux appareils) ──
(await import('./visio.mjs')).default({ test, run, assert, sameJSON });
// Visio qui sonne app fermée (push VoIP, CallKit) : jeton, événements de l'écran d'iOS, pont natif, module Swift
(await import('./visio-voip.mjs')).default({ test, run, assert, sameJSON, nativeContext, ROOT });
// ── Records notés dans la séance : types, règles, nettoyage, textes (tests dans records.mjs) ──
(await import('./records.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Partage avec le coach : consentement, pesées envoyées, volume relu avec le poids (tests dans coach-share.mjs) ──
(await import('./coach-share.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Planification du coach : phases, semaines, chevauchement, nettoyage (tests dans coach-plan.mjs) ──
// ── Générateur de programme sur mesure (tests dans program-generator.mjs) ──
(await import('./program-generator.mjs')).default({ test, run, reset, assert, sameJSON });
(await import('./coach-plan.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Progression des élèves : signal, semaines, phases, tri, faits du serveur (tests dans coach-progress.mjs) ──
(await import('./coach-progress.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Retours de Sophie (coach, 26/11) : courbes de charge, fourchette envoyée, programme réglé sans être actif, bilans ──
(await import('./retours-coach.mjs')).default({ test, run, assert, sameJSON });
// ── Parrainage : code saisi, état du serveur, rapport CSV (tests dans referral.mjs) ──
await (await import('./referral.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Relecture de la séance d'un autre : volume, écarts, records, douleur (tests dans review.mjs) ──
(await import('./review.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Accès payant : nettoyage, horloge de l'appareil, cache hors ligne, verrou (tests dans access.mjs) ──
(await import('./access.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Contrat du module natif StoreKit : clés réellement envoyées par le Swift (store-contract.mjs) ──
(await import('./store-contract.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Essai coach par offre promotionnelle d'Apple (promo-coach.mjs) ──
(await import('./promo-coach.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Version minimale de l'app : app_config.min_build, lien App Store ou TestFlight (min-build.mjs) ──
(await import('./min-build.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Guide de l'app : contenus et libellés (tests dans guide.mjs) ──
(await import('./guide.mjs')).default({ test, run, assert, ROOT });
// ── Premier lancement : questions et programme conseillé (tests dans onboarding.mjs) ──
(await import('./onboarding.mjs')).default({ test, run, assert });

// ── Mes programmes : migration, nettoyage, liste, catalogue (tests dans my-programmes.mjs) ──
(await import('./my-programmes.mjs')).default({ test, run, reset, assert });

// ── Dates du calendrier : semaines, jours écoulés (tests dans dates.mjs) ──
(await import('./dates.mjs')).default({ test, run, reset, assert, app });
// ── Horloge changée, durées impossibles, « 1er » du mois, heures d'un programme importé, 07/12 (tests dans horloge.mjs) ──
(await import('./horloge.mjs')).default({ test, run, reset, assert });
// ── Séances et exercices : programme, clés, volume (tests dans entries.mjs) ──
(await import('./entries.mjs')).default({ test, run, reset, assert, app, sameJSON });
// ── Tempo : notation, préréglages, sens de départ, phrase d'aide, horloge des phases (tests dans tempo.mjs) ──
(await import('./tempo.mjs')).default({ test, run, assert, app, sameJSON });
// ── Notes d'exercice, de série et de séance (tests dans notes.mjs) ──
(await import('./notes.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Outils de la séance (lot 2) : disques, échauffement, RIR et leurs exclusions (tests dans seance-outils.mjs) ──
(await import('./seance-outils.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Techniques d'intensification (tests dans intensif.mjs) ──
(await import('./intensif.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Séries notées par bras (tests dans unilateral.mjs) ──
(await import('./unilateral.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Import d'un programme : grammaire, reconnaissance, tableaux, corpus (tests dans plan-import.mjs) ──
(await import('./plan-import.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
(await import('./plan-import-reel.mjs')).default({ test, run, assert, sameJSON });
// ── Dictée libre « Tout d'un coup » : remise en lignes et corpus (tests dans plan-dictation.mjs) ──
(await import('./plan-dictation.mjs')).default({ test, run, assert, sameJSON });
// ── Import aidé par l'IA : règles de plan-import-ai et renfort dans l'app (tests dans plan-import-ai.mjs) ──
(await import('./plan-import-ai.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });

// ── Import depuis Hevy et Strong (tests dans import-csv.mjs) ──
(await import('./import-csv.mjs')).default({ test, run, reset, assert, app, sameJSON, ROOT });
// ── Import des mesures Hevy (tests dans import-measures.mjs) ──
(await import('./import-measures.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Récaps de la semaine, du mois et de l'année (tests dans recap.mjs) ──
(await import('./recap.mjs')).default({ test, run, reset, assert, app, sameJSON });
// ── Niveau de force (tests dans strength-levels.mjs) ──
(await import('./strength-levels.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Coffre à photos : code, chiffrement, essais, verrouillage (tests dans photo-vault.mjs) ──
(await import('./photo-vault.mjs')).default({ test, run, assert, app });
// ── Photos de bilan envoyées au coach : métadonnées, chiffrement de bout en bout (tests dans coach-photos.mjs) ──
(await import('./coach-photos.mjs')).default({ test, run, assert, app, sameJSON });
// ── Vidéo et message vocal d'un bilan (tests dans checkin-media.mjs) ──
(await import('./checkin-media.mjs')).default({ test, run, assert, app, sameJSON, ROOT });
(await import('./coach-photos-purge.mjs')).default({ test, assert, sameJSON, ROOT });

// ── Accueil et Mon profil : régularité, membre depuis, records récents, activité groupée (tests dans profile.mjs) ──
(await import('./profile.mjs')).default({ test, run, reset, assert, app, sameJSON });

// ── Santé détaillée : entraînements d'une séance, sommeil (tests dans health.mjs) ──
(await import('./health.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Notifications push : fonction serveur push-send (tests dans push.mjs) ──
(await import('./push.mjs')).default({ test, run, assert, sameJSON, ROOT });
// ── Apple Watch, widget et Siri (tests dans companions.mjs) ──
(await import('./companions.mjs')).default({ test, run, reset, assert, app, sameJSON, ctx, nativeContext, ROOT });

// ── Vidéos d'exercices des coachs (tests dans exercise-videos.mjs) ──
(await import('./exercise-videos.mjs')).default({ test, run, assert, ROOT });
// ── Animations 3D du personnage maison, repli sans vidéo (tests dans exercise-anims.mjs) ──
(await import('./exercise-anims.mjs')).default({ test, run, assert, ROOT });
// ── Ergonomie : objectif en séance, ligne du bilan, derniers records (tests dans ergo.mjs) ──
(await import('./ergo.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Reps fixes « 4 × 12 » (tests dans reps-fixes.mjs) ──

(await import('./reps-fixes.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Double progression quand le cran de charge est gros, 23/11 (tests dans progression.mjs) ──
(await import('./progression.mjs')).default({ test, run, reset, assert, sameJSON });
// Nutrition : plans bornés, macros, repas cochés, équivalences sur la vraie base Ciqual, plan du coach
(await import('./nutrition.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// Nutrition, règles fines (bornes et branches repérées par le test de mutation, tests dans nutrition-regles.mjs)
(await import('./nutrition-regles.mjs')).default({ test, run, reset, assert, sameJSON });
// Retours des coachs du 18/11 : alias, équivalences, jours du plan, envoi, eau en fourchette, sel
(await import('./nutrition-coachs.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// Objectifs du jour : proposition estimée (Mifflin-St Jeor) et protéines en g/kg
(await import('./diet-estimate.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// Eau : objectif en litres, ajouts, journal, plan du coach (docs/EAU.md)
(await import('./water.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
(await import('./defis.mjs')).default({ test, run, reset, assert, sameJSON });
// Réglages › Apparence › Design : couleur d'accent datée, synchro, jetons (tests dans design.mjs)
(await import('./design.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// Vitrine mdlf.app : contrastes, un seul orange, favicon et icônes (web-public/index.html)
(await import('./vitrine.mjs')).default({ test, assert, ROOT });
// Scanner un aliment : codes-barres, réponse d'Open Food Facts, Mes aliments (tests dans food-scan.mjs)
(await import('./food-scan.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// Quantités à l'unité : portions courantes, conversions, unité du paquet (tests dans food-portions.mjs)
(await import('./food-portions.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });

// ── Panel d'ergonomie Apple, vague 3 : règles pures corrigées (tests dans panel-apple.mjs) ──
(await import('./panel-apple.mjs')).default({ test, run, reset, assert, app, sameJSON, ROOT });

// ── Panel « yeux neufs » du 16/11, vague 1 (tests dans yeux-neufs.mjs) ──
(await import('./yeux-neufs.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Charge prescrite par le coach, 16/11 (tests dans coach-charges.mjs) ──
(await import('./coach-charges.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Saisie en séance, regard neuf du 16/11 (tests dans seance-saisie.mjs) ──
(await import('./seance-saisie.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Content-Security-Policy de la WebView (tests dans csp.mjs) ──
(await import('./csp.mjs')).default({ test, assert, ROOT });
// ── Photo de profil (tests dans profile-photo.mjs) ──
(await import('./profile-photo.mjs')).default({ test, run, app, assert, sameJSON, ROOT });

// ── Suivi de la diète par le coach, 18/11 (tests dans diet-share.mjs) ──
(await import('./diet-share.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });

// ── Inventaire des champs et règles de saisie, 20/11 (tests dans champs.mjs) ──
(await import('./champs.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });

// ── Affiche du coach, 20/11 (tests dans coach-poster.mjs) ──
(await import('./coach-poster.mjs')).default({ test, run, app, assert, sameJSON, ROOT });

// ── Accord du mot « coach », 22/11 (tests dans coach-form.mjs) ──
(await import('./coach-form.mjs')).default({ test, run, app, assert, sameJSON, ROOT });

// ── Appli web du coach, 24/11 (tests dans coach-web.mjs, contexte à part : scripts de coach-web/index.html) ──
(await import('./coach-web.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-bilans.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-v4.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-superset.mjs')).default({ test, assert, ROOT });   // site : superset (« Enchaîner avec … »), séance renommée
(await import('./coach-web-diete.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-diete-sync.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-sante.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-google.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-installer.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-drafts.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-textes.mjs')).default({ test, assert, ROOT });
(await import('./coach-web-nuit.mjs')).default({ test, assert, ROOT });
// ── Photos de bilan sur ordinateur, vague 5 (protocole « Relier un ordinateur », QR code) ──
(await import('./photo-link.mjs')).default({ test, app, assert, ROOT });
// ── Bilans configurables : contrat partagé app / web / serveur (tests dans bilans-contrat.mjs) ──
(await import('./bilans-contrat.mjs')).default({ test, run, assert, sameJSON });
// ── Bilans configurables, app de l'élève (tests dans checkins-eleve.mjs) ──
(await import('./checkins-eleve.mjs')).default({ test, run, reset, assert, sameJSON });
// ── Pas, sommeil et cardio de Santé, côté élève (tests dans sante-eleve.mjs) ──
(await import('./sante-eleve.mjs')).default({ test, run, reset, assert, sameJSON, nativeContext });
// ── Visite de l'accueil : état, étapes, place de la bulle, défilement (tests dans tour.mjs) ──
(await import('./tour.mjs')).default({ test, run, app, assert, ROOT });
// ── Mode coach grand écran sur iPad, 25/11 (tests dans coach-ipad.mjs, contextes à part) ──
(await import('./coach-ipad.mjs')).default({ test, assert, ROOT });
// ── Le même exercice deux fois, rôle d'un bloc, 26/11 (tests dans blocks.mjs) ──
(await import('./blocks.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Mise en page tablette, 26/11 (tests dans tablet.mjs, contextes à part) ──
(await import('./tablet.mjs')).default({ test, assert, ROOT });
// ── Textes propres au système, panel Android du 26/11 (tests dans platform-texts.mjs, contextes à part) ──
(await import('./platform-texts.mjs')).default({ test, assert, sameJSON, nativeContext, ROOT });

// ── Liste de courses, 30/11 (tests dans shopping.mjs) ──
(await import('./shopping.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
// ── Remontée des erreurs, 29/11 (tests dans error-report.mjs, contexte à part) ──
(await import('./error-report.mjs')).default({ test, assert, sameJSON, ROOT });
// Sauvegarde chiffrée des fichiers du Storage (scripts/sauvegarde-fichiers.mjs, docs/SAUVEGARDES.md)
(await import('./sauvegarde-fichiers.mjs')).default({ test, assert, ROOT });

// ── Erreurs de la chasse de la nuit du 06/12 (séance passée : tests dans seance-passee.mjs ; le reste dans nuit-app.mjs) ──
(await import('./seance-passee.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
(await import('./nuit-app.mjs')).default({ test, run, reset, assert, sameJSON, ROOT });
(await import('./coach-sent.mjs')).default({ test, run, reset, assert });
(await import('./coach-week.mjs')).default({ test, run, assert, sameJSON, ROOT });   // fiche élève : « Cette semaine » (retour de Thibault, 09/12)
(await import('./coach-week-parite.mjs')).default({ test, run, assert, ROOT });   // « depuis lundi » : app et site, même compte (10/12)
// Coach de l'app, relecture ligne à ligne du 08/12 : renvoi dans la minute, copies par élève, bilans, invitations…
(await import('./coach-relecture.mjs')).default({ test, run, reset, assert, ROOT });
// Erreur 50 : synchro des programmes à trois voies entre deux appareils du même compte
(await import('./sync-trois-voies.mjs')).default({ test, run, reset, assert, sameJSON });

// ── Scripts bugs, vague 1 (docs/SCRIPTS_BUGS.md) : contrôles statiques sans navigateur ──
(await import('./native-contract.mjs')).default({ test, assert, ROOT });   // contrat JS ↔ Swift et Kotlin (SB-215, SB-216)
(await import('./migrations-ordre.mjs')).default({ test, assert, ROOT });  // numéros, retours arrière, ORDRE.md (SB-294)
(await import('./sw-cache.mjs')).default({ test, assert, ROOT });          // ASSETS et nom du cache (SB-224, SB-225)
(await import('./safari15.mjs')).default({ test, assert, ROOT });          // syntaxe du site pour Safari 15 (SB-399)
(await import('./globaux.mjs')).default({ test, assert, ROOT });           // noms globaux en double (SB-421)

// ── Scripts bugs, vague 2 : tests par propriétés et version d'avant (tirages à graine, proprietes.mjs) ──
(await import('./deux-appareils.mjs')).default({ test, assert, sameJSON, appContext });   // T03 : SB-042, SB-056, SB-057
(await import('./bugs-synchro.mjs')).default({ test, assert, appContext });               // T03 : bugs trouvés (SB-434 à SB-437)
(await import('./regles-proprietes.mjs')).default({ test, run, reset, assert });         // T31 : règles métier (F08)
(await import('./seance-proprietes.mjs')).default({ test, assert, appContext });          // T31 : état d'une série (SB-135)
(await import('./seance-extremes.mjs')).default({ test, assert, appContext });            // séance, données extrêmes (SB-454 à SB-458, SB-139)
(await import('./version-avant.mjs')).default({ test, assert, appContext, ROOT });        // T05 : version publiée avant (SB-231)

// ── Exécution ───────────────────────────────────────────────

let failed = 0;
// UNIT_ONLY="séance passée" : seulement les tests dont le nom contient ce texte (mise au point)
const ONLY = process.env.UNIT_ONLY;
if (ONLY) tests.splice(0, tests.length, ...tests.filter(t => t.name.includes(ONLY)));
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ÉCHEC ${name}\n        ${String(err.message).split('\n').join('\n        ')}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} tests unitaires OK`);
process.exit(failed ? 1 : 0);
