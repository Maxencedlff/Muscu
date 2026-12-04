// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : logique pure des gains de saisie de l'onglet Programme (docs/COACH_WEB.md, « Vague A :
//  tout remplir vite »). Sans écran ni réseau ; même format que l'app (prog-model.js), rien de neuf côté élève sauf le
//  lien de démonstration (`demo`, cleanDemoUrl de js/data/store.js).
//  - Séances : ajouter (même après le premier envoi), renommer, supprimer, dupliquer ; dupliquer le programme.
//  - Superset : « Enchaîner avec le suivant » pose le même `ss` sur les deux blocs (js/data/supersets.js), le défaire
//    coupe le groupe après cet exercice. Même modèle que l'app : des exercices consécutifs de même `ss`.
//  - Valeurs par défaut du coach (séries, fourchette, repos) pour chaque nouvel exercice ; même repos pour la séance.
//  - Liste collée (Excel, Google Sheets, texte) : le moteur d'import de l'app (planParse, planExercise de
//    js/data/plan-parser.js), ramenée au format envoyé par cleanSentProgramme.
// ═══════════════════════════════════════════════════════════
'use strict';

// ── Valeurs par défaut du coach ──
// { sets 1-10, repMin (null : reps fixes), repMax 1-100, rest (s, null : celui de l'élève) } ; celles de l'app par défaut
const DESK_PG_DEF = Object.freeze({ sets: 3, repMin: 8, repMax: 12, rest: null });
function deskPgCleanDefaults(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const sets = deskPgInt(r.sets, 1, DESK_PG_SETS_MAX) ?? DESK_PG_DEF.sets;
  const repMax = deskPgInt(r.repMax, 1, 100) ?? DESK_PG_DEF.repMax;
  const lo = r.repMin === null ? null : deskPgInt(r.repMin, 1, 99);
  const repMin = lo !== null && lo < repMax ? lo : r.repMin === null || repMax < 2 ? null : Math.max(1, Math.min(repMax - 1, DESK_PG_DEF.repMin));
  const rest = r.rest === null || r.rest === '' || r.rest === undefined ? null : deskPgInt(r.rest, 10, 600);
  return { sets, repMin, repMax, rest };
}
// Valeurs par défaut posées sur un exercice (seulement ce que la liste collée n'a pas dit : `has`)
function deskPgApplyDefaults(e, def, has = {}) {
  if (!has.sets) e.sets = def.sets;
  if (measureOf(e) === 'reps' && !has.reps) {
    e.repMax = def.repMax;
    delete e.repMin; delete e.repFixed;
    if (def.repMin === null) e.repFixed = true; else e.repMin = def.repMin;
  }
  if (!has.rest) { if (def.rest) e.rest = def.rest; else delete e.rest; }
  return e;
}
// Résumé lu des valeurs par défaut : « 3 × 8 à 12, repos de l'élève »
function deskPgDefaultsText(def) {
  const reps = def.repMin === null ? `${def.repMax}` : `${def.repMin} à ${def.repMax}`;
  return `${def.sets} × ${reps}, ${def.rest ? `repos ${fmtRest(def.rest)}` : 'repos de l\'élève'}`;
}

// ── Séances ──
const deskPgClone = o => JSON.parse(JSON.stringify(o));
const deskPgRekey = s => { s.exercises.forEach(e => { e._k = `x${++deskPgSeq}`; }); return s; };
// Clé d'une nouvelle séance, conforme à SESSION_CAT_RE et unique dans le programme.
// - Programme jamais envoyé à cet élève (fresh) : la lettre suivante libre (« sC », puis « s8 »…).
// - Programme déjà envoyé : une clé JAMAIS vue (« s » + 8 caractères au hasard). L'élève garde en retrait les séances
//   supprimées (importCoachProgramme, js/data/coach.js) avec leur historique et leur récupération : reprendre la clé
//   d'une séance supprimée la ferait revenir sous le nom de la nouvelle (relecture du 04/12).
function deskPgFreeKey(draft, fresh = true, rand = Math.random) {
  const used = new Set(draft.sessions.map(s => s.key));
  if (!fresh) {
    let k;
    do k = `s${Math.floor(rand() * 36 ** 8).toString(36).padStart(8, '0')}`; while (used.has(k) || !SESSION_CAT_RE.test(k));
    return k;
  }
  for (let i = 0; i < 40; i++) { const k = deskPgNewSession(i).key; if (!used.has(k)) return k; }
  let n = draft.sessions.length + 1;
  while (used.has(`s${n}`)) n++;
  return `s${n}`;
}
// Nom libre : « Séance C » (la lettre suivante qu'aucune séance ne porte)
function deskPgFreeLabel(draft) {
  const used = new Set(draft.sessions.map(s => normName(s.label)));
  for (let i = 0; i < 26; i++) { const l = `Séance ${String.fromCharCode(65 + i)}`; if (!used.has(normName(l))) return l; }
  return `Séance ${draft.sessions.length + 1}`;
}
// Séance ajoutée en dernier ; null au-delà de DESK_PG_SESS_MAX. fresh : programme jamais envoyé à cet élève (deskPgFreeKey)
function deskPgAddSession(draft, fresh = true) {
  if (!draft || draft.sessions.length >= DESK_PG_SESS_MAX) return null;
  const s = { key: deskPgFreeKey(draft, fresh), label: deskPgFreeLabel(draft), color: '#8E8E93', exercises: [] };
  draft.sessions.push(s);
  return s;
}
// Renommer : 40 caractères (cleanSentProgramme), jamais vide. Rend true si le nom a changé.
function deskPgRenameSession(s, label) {
  const t = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  if (!s || !t || t === s.label) return false;
  s.label = t;
  return true;
}
// Supprimer la séance i (il en reste toujours une). Rend la séance retirée, ou null.
function deskPgRemoveSession(draft, i) {
  if (!draft || draft.sessions.length < 2 || !(i >= 0 && i < draft.sessions.length)) return null;
  return draft.sessions.splice(i, 1)[0];
}
// Nom d'une copie : « Push (copie) », coupé avant le suffixe pour tenir dans `max`
function deskPgCopyName(name, max = 40) {
  const suffix = ' (copie)';
  return `${String(name || '').trim().slice(0, max - suffix.length).trim()}${suffix}`;
}
// Dupliquer la séance i : la copie juste après elle, nouvelle clé, mêmes exercices (supersets compris, leur `ss` ne vaut
// que dans la séance). Rend { s, at } ou null au-delà de DESK_PG_SESS_MAX.
function deskPgCopySession(draft, i, fresh = true) {
  const src = draft?.sessions[i];
  if (!src || draft.sessions.length >= DESK_PG_SESS_MAX) return null;
  const s = deskPgRekey(deskPgClone(src));
  s.key = deskPgFreeKey(draft, fresh);
  s.label = deskPgCopyName(src.label);
  draft.sessions.splice(i + 1, 0, s);
  return { s, at: i + 1 };
}
// Dupliquer le programme : nouvel identifiant (programme créé ici, w_…), « Nom (copie) », tout le reste à l'identique
function deskPgCopyProgramme(draft, now = Date.now(), rand = Math.random()) {
  const data = deskPgClone(draft);
  data.name = deskPgCopyName(draft.name);
  data.sessions.forEach(deskPgRekey);
  return { id: deskPgBlank('', now, rand).id, data };
}

// ── Superset : « Enchaîner avec le suivant » ──
const deskPgIdx = (s, k) => s.exercises.findIndex(e => e._k === k);
// L'exercice k est-il enchaîné avec celui qui le suit ?
function deskPgLinked(s, k) {
  const i = deskPgIdx(s, k), a = s.exercises[i], b = s.exercises[i + 1];
  return !!(a && b && ssId(a) && ssId(a) === ssId(b));
}
// Peut-on l'enchaîner (il y a un suivant, et le groupe ne dépasse pas SS_MAX exercices) ? Le défaire est toujours permis.
function deskPgCanLink(s, k) {
  const i = deskPgIdx(s, k);
  if (i < 0 || i >= s.exercises.length - 1) return false;
  if (deskPgLinked(s, k)) return true;
  const blocks = ssBlocks(s.exercises), A = blocks.find(b => b.includes(i)), B = blocks.find(b => b.includes(i + 1));
  return A.length + B.length <= SS_MAX;
}
// Identifiant de groupe que personne ne porte dans la séance (« g1 », « g2 »…)
function deskPgFreeSs(s) {
  const used = new Set(s.exercises.map(ssId));
  let n = 1;
  while (used.has(`g${n}`)) n++;
  return `g${n}`;
}
// Enchaîner (les deux blocs ne font plus qu'un groupe) ou défaire (le groupe est coupé après k). Rend 'join', 'split'
// ou null. ssNormalize retire un `ss` resté seul : un superset de deux défait rend deux exercices simples.
function deskPgToggleLink(s, k) {
  if (!deskPgCanLink(s, k)) return null;
  const i = deskPgIdx(s, k), xs = s.exercises;
  if (deskPgLinked(s, k)) {
    const id = ssId(xs[i]), tail = [];
    for (let j = i + 1; j < xs.length && ssId(xs[j]) === id; j++) tail.push(xs[j]);
    const fresh = deskPgFreeSs(s);
    tail.forEach(e => { e.ss = fresh; });
    ssNormalize(xs);
    return 'split';
  }
  const blocks = ssBlocks(xs), A = blocks.find(b => b.includes(i)), B = blocks.find(b => b.includes(i + 1));
  const fresh = deskPgFreeSs(s);   // toujours neuf : un autre groupe plus loin peut porter le même identifiant
  [...A, ...B].forEach(j => { xs[j].ss = fresh; });
  return 'join';
}

// ── Même repos pour toute la séance ──
// rest : secondes (10 à 600), ou '' (celui de l'élève). Rend le nombre d'exercices changés.
function deskPgRestAll(s, rest) {
  let n = 0;
  for (const e of s?.exercises || []) if (deskPgPatch(e, 'rest', rest)) n++;
  return n;
}

// ── Liste collée (Excel, Google Sheets, texte, PDF copié) ──
const DESK_PG_PASTE_MAX = 20000;   // caractères lus (une séance tient en quelques centaines)
// Un élément lu par planParse → exercice au format envoyé (+ clé d'écran). Ce que la ligne ne dit pas (séries, reps,
// repos) prend les valeurs par défaut du coach ; un nom pas reconnu reste tel quel (exercice personnalisé).
function deskPgFromItem(it, def) {
  const p = it.presc || {}, ex = planExercise(it);
  const raw = { name: currentExerciseName(ex.name), sets: ex.sets };
  for (const f of ['measure', 'repMax', 'repMin', 'repFixed', 'rest', 'tempo', 'load', 'intens', 'intensOn', 'consigne']) if (ex[f] !== undefined && ex[f] !== null) raw[f] = ex[f];
  deskPgApplyDefaults(raw, def, { sets: p.sets !== undefined, reps: p.repMax !== undefined, rest: p.rest > 0 });
  const clean = cleanSentProgramme({ name: 'x', sessions: [{ key: 'sA', label: 'x', exercises: [raw] }] });
  const e = clean?.sessions[0]?.exercises[0];
  if (!e) return null;
  e._k = `x${++deskPgSeq}`;
  if (it.ss) e._ss = it.ss;   // groupe lu (A1 / A2, « + ») : identifiant posé à l'insertion (deskPgInsert)
  return e;
}
// Texte collé → { sessions: [{ label, exercises, unknown }], n, unknown, cut }
function deskPgFromText(text, def) {
  const t = String(text ?? '').slice(0, DESK_PG_PASTE_MAX);
  if (!t.trim()) return { sessions: [], n: 0, unknown: 0, cut: false };
  const d = planParse(t);
  const sessions = d.sessions.map(s => {
    const items = s.items.slice(0, DESK_PG_EX_MAX);
    const exercises = [], unknown = [];
    items.forEach(it => { const e = deskPgFromItem(it, def); if (e) { exercises.push(e); if (!it.name) unknown.push(e.name); } });
    return { label: String(s.label || '').slice(0, 40).trim() || 'Séance', exercises, unknown };
  }).filter(s => s.exercises.length);
  const cut = !!(d.cut?.text || d.cut?.items || d.cut?.sessions) || d.sessions.some(s => s.items.length > DESK_PG_EX_MAX);
  return { sessions, n: sessions.reduce((a, s) => a + s.exercises.length, 0), unknown: sessions.reduce((a, s) => a + s.unknown.length, 0), cut };
}
// Exercices lus ajoutés en fin de séance (40 au plus) ; les groupes lus reçoivent des identifiants libres de la séance.
// Rend le nombre d'exercices ajoutés.
function deskPgInsert(s, exercises) {
  const room = Math.max(0, DESK_PG_EX_MAX - s.exercises.length), add = exercises.slice(0, room), ids = new Map();
  for (const e of add) {
    const g = e._ss;
    delete e._ss;
    delete e.ss;
    if (g) { if (!ids.has(g)) ids.set(g, deskPgFreeSs(s)); e.ss = ids.get(g); }
    s.exercises.push(e);
  }
  ssNormalize(s.exercises);
  return add.length;
}
// Plusieurs séances lues (« Lundi », « Push », « Séance B ») : chacune devient une séance du programme, à la suite.
// Rend le nombre de séances ajoutées (celles au-delà de DESK_PG_SESS_MAX restent dehors).
function deskPgInsertSessions(draft, parsed, fresh = true) {
  let n = 0;
  for (const ps of parsed) {
    const s = deskPgAddSession(draft, fresh);
    if (!s) break;
    deskPgRenameSession(s, ps.label);
    deskPgInsert(s, ps.exercises);
    n++;
  }
  return n;
}
