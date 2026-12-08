// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : logique pure de l'onglet Programme (docs/COACH_WEB.md, vague 4 ; maquette 4-programme)
//
//  Format : exactement celui de l'app iPhone. Le brouillon est un programme envoyé (cleanSentProgramme, js/data/coach.js)
//  que le coach modifie champ par champ avec les règles de l'app : séries 1 à 10, fourchette (repMin < repMax) ou reps
//  fixes (repFixed), charge prescrite pour toutes les séries (load) ou série par série (loads, js/data/coach-presc.js),
//  repos 10 à 600 s, technique et séries visées (intens, intensOn : intensFieldsFor, js/data/intensif.js), consigne
//  (cleanConsigne, 500 caractères). Il repart par coachSentPayload (même nettoyage et même limite de 200 Ko que l'app),
//  donc l'élève reçoit ce que l'app lui aurait envoyé.
//  Sources du brouillon : ce que l'élève a reçu (coach_student_programmes), sinon la version du programme gardée sur mon
//  compte (profiles.doc : programmeToSent, comme l'écran Envoyer de l'app).
//  « La dernière fois » : studentLastLoads (js/data/coach-presc.js) sur les séances reçues par le coach.
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_PG_RESTS = [30, 45, 60, 75, 90, 120, 150, 180, 240, 300];   // repos proposés (s) ; '' : celui de l'élève
const DESK_PG_TECHS = [['', 'Aucune'], ['drop', 'Drop set'], ['rp', 'Rest-pause'], ['cluster', 'Cluster'], ['topback', INTENS_PLANS.topback.label]];
const DESK_PG_SETS_MAX = 10;   // séries d'un exercice (cleanSentProgramme)
const DESK_PG_EX_MAX = 40;     // exercices d'une séance
let deskPgSeq = 0;

// Document de mon compte gardé au strict nécessaire : mes programmes (lus par programmeToSent) et mes plans diète
// (cleanDietPlans de js/data/nutrition.js)
function deskDocClean(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { programmes: obj(raw.programmes), userProgrammes: obj(raw.userProgrammes), customSessions: obj(raw.customSessions),
    myProgrammes: Array.isArray(raw.myProgrammes) ? raw.myProgrammes.filter(x => typeof x === 'string').slice(0, 200) : [],
    dietPlans: cleanDietPlans(raw.dietPlans) };
}
// Mes programmes que je peux envoyer (même règle que l'app : coachSendableProgrammes) : [{ id, name, sessions }]
function deskSendableProgs(doc) {
  if (!doc) return [];
  return coachSendableProgrammes(doc).map(id => {
    // Noms des séances comme dans l'app (« Corps entier », sessionPlainLabel de js/data/accessors.js)
    const raw = programmeToSent(doc, id);
    raw?.sessions?.forEach(s => { s.label = sessionPlainLabel(s.key, s.label); });
    const v = coachSentPayload(raw, id);
    return v.ok ? { id, name: v.data.name, sessions: v.data.sessions.length, data: v.data } : null;
  }).filter(Boolean);
}

// Ce que le nettoyage de l'app (cleanSentProgramme, js/data/coach.js) ne reprend pas d'un programme reçu : séances
// au-delà de 20, exercices au-delà de DESK_PG_EX_MAX par séance. Dit au coach dans l'éditeur (un programme de 60
// exercices s'ouvrait coupé à 40 sans un mot, tour du 08/12) : { sessions: n en trop, cut: [{ label, n }] }, null si rien
function deskPgCutOf(raw) {
  const list = Array.isArray(raw?.sessions) ? raw.sessions : [];
  const cut = list.slice(0, 20).filter(s => Array.isArray(s?.exercises) && s.exercises.length > DESK_PG_EX_MAX)
    .map(s => ({ label: String(typeof s.label === 'string' && s.label.trim() ? s.label : 'Séance').replace(/\s+/g, ' ').trim().slice(0, 40), n: s.exercises.length }));
  const sessions = Math.max(0, list.length - 20);
  return cut.length || sessions ? { sessions, cut } : null;
}
// Phrase de deskPgCutOf pour l'éditeur
function deskPgCutText(c) {
  if (!c) return '';
  const parts = c.cut.map(x => `« ${x.label} » reçue avec ${x.n} exercices : ${DESK_PG_EX_MAX} exercices au plus par séance, seuls les ${DESK_PG_EX_MAX} premiers sont repris ici.`);
  if (c.sessions) parts.push(`${c.sessions > 1 ? `${c.sessions} séances` : '1 séance'} en trop : 20 séances au plus par programme.`);
  return parts.join(' ');
}

// Brouillon modifiable : copie du programme envoyé, une clé d'écran par exercice (_k, jamais envoyée)
function deskPgDraft(sent) {
  const d = JSON.parse(JSON.stringify(sent));
  for (const s of d.sessions) for (const e of s.exercises) e._k = `x${++deskPgSeq}`;
  return d;
}
// Programme tel qu'il partira (sans les clés d'écran), passé par le nettoyage de l'app
function deskPgPayload(draft, progId) {
  const raw = JSON.parse(JSON.stringify(draft, (k, v) => (k === '_k' ? undefined : v)));
  return coachSentPayload(raw, progId);
}
// Empreinte comparable (changements pas encore envoyés)
function deskPgSnapshot(draft, progId) { const v = deskPgPayload(draft, progId); return v.ok ? JSON.stringify(v.data) : ''; }

// Nombre entier saisi (tour « données extrêmes » du 08/12 : « 12,5 » donnait 12 puis 10, « 0 » donnait 1, sans un mot) :
// virgule acceptée, arrondi au plus proche (12,5 → 13, comme Math.round), puis ramené dans [lo, hi].
// { n, why } : why null (pris tel quel), 'round' (arrondi), 'lo' / 'hi' (ramené à la borne), 'bad' (illisible, n null)
function deskPgNum(v, lo, hi) {
  const raw = String(v ?? '').trim();
  if (!NUM_RE.test(raw)) return { n: null, why: 'bad' };
  const x = Number(raw.replace(',', '.')), r = Math.round(x);
  if (r < lo) return { n: lo, why: 'lo' };
  if (r > hi) return { n: hi, why: 'hi' };
  return { n: r, why: r === x ? null : 'round' };
}
const deskPgInt = (v, lo, hi) => deskPgNum(v, lo, hi).n;
// Message court sous le champ quand la saisie n'est pas prise telle quelle (null sinon) ; one / many : « série » / « séries »
function deskPgNumNote(r, lo, hi, one, many) {
  const w = n => (n > 1 ? many : one);
  if (r.why === 'lo') return `${lo} ${w(lo)} au moins.`;
  if (r.why === 'hi') return `${hi} ${w(hi)} au plus.`;
  if (r.why === 'round') return `Arrondi à ${r.n} ${w(r.n)}.`;
  if (r.why === 'bad') return `Nombre entier de ${lo} à ${hi} ; valeur d'avant gardée.`;
  return null;
}
// Charge tapée refusée (hors 0 à 500 kg, ou illisible : « 1e3 », « -5 ») : la charge d'avant reste, ce message le dit.
// null si la saisie est prise (vide compris : pas de charge prescrite)
function deskPgKgNote(value) {
  const raw = String(value ?? '').trim();
  if (raw === '' || cleanPrescKg(raw) !== null) return null;
  const x = NUM_RE.test(raw) ? Number(raw.replace(',', '.')) : NaN;
  return x > PRESC_KG_MAX ? `${PRESC_KG_MAX} kg au plus ; charge d'avant gardée.` : `Charge de 0 à ${PRESC_KG_MAX} kg ; charge d'avant gardée.`;
}

// Reps d'un exercice pour l'écran : { fixed, lo, hi } (lo null en reps fixes)
function deskPgReps(e) {
  const f = fixedReps(e);
  if (f) return { fixed: true, lo: null, hi: f };
  const span = repSpanOf(e);
  return { fixed: false, lo: span ? span[0] : null, hi: parseInt(e.repMax) || 12 };
}
// Charge prescrite pour l'écran : { mode: 'one' | 'sets', load, loads: [kg | null] × séries }
function deskPgLoads(e) {
  const n = e.sets || 3, f = prescLoadFields(e, n);
  const perSet = Array.isArray(f.loads) && f.loads.length > 0;
  return { mode: perSet ? 'sets' : 'one', load: f.load ?? null, loads: Array.from({ length: n }, (_, i) => prescKgAt(f, i)) };
}
// Technique pour l'écran : { tech: '' | drop | rp | cluster | topback, where: 'last' | 'all' | [n] }
function deskPgTech(e) {
  return { tech: canTech(e) ? intensTechOf(e) || '' : '', where: intensWhereOf(e) || 'last' };
}

// Un champ changé par le coach, ramené aux règles de l'app. Rend true si l'exercice a changé. out.note : message à
// montrer sous le champ quand la saisie a été refusée ou ramenée aux règles (deskPgNumNote, deskPgKgNote)
function deskPgPatch(e, field, value, out = {}) {
  const before = JSON.stringify(e);
  const reps = deskPgReps(e), loads = deskPgLoads(e), tech = deskPgTech(e);
  if (field === 'sets') {
    const r = deskPgNum(value, 1, DESK_PG_SETS_MAX), n = r.n;
    out.note = deskPgNumNote(r, 1, DESK_PG_SETS_MAX, 'série', 'séries');
    if (n === null) return false;
    e.sets = n;
    // Charge commune gardée en repli (prescKgAt : loads[i], sinon load) : une série ajoutée la reprend
    const f = prescLoadFields(e, n);
    delete e.load; delete e.loads;
    Object.assign(e, f);
    deskPgSetTech(e, tech.tech, Array.isArray(tech.where) ? tech.where.filter(x => x <= n) : tech.where);
  } else if (field === 'repMax' || field === 'repMin') {
    const rh = field === 'repMax' ? deskPgNum(value, 1, 100) : null;
    if (rh) out.note = deskPgNumNote(rh, 1, 100, 'rep', 'reps');
    const hi = rh ? rh.n : reps.hi;
    if (hi === null) return false;
    e.repMax = hi;
    if (reps.fixed || hi < 2) { e.repFixed = true; delete e.repMin; }
    else {
      // Fourchette : le bas reste écrit (un haut seul hors 12 se lirait en reps fixes, fixedReps) ; bas refusé (vide,
      // au-dessus du haut) : celui d'avant, ramené sous le haut
      delete e.repFixed;
      const rl = field === 'repMin' ? deskPgNum(value, 1, 99) : null, typed = rl ? rl.n : null;
      if (rl) out.note = typed !== null && typed >= hi ? `Le bas doit rester sous le haut (${hi}) ; valeur d'avant gardée.` : deskPgNumNote(rl, 1, 99, 'rep', 'reps');
      const lo = typed !== null && typed < hi ? typed : reps.lo ?? Math.max(1, hi - 4);
      e.repMin = Math.min(lo, hi - 1);
    }
  } else if (field === 'repsMode') {
    if (value === 'fixed') { e.repFixed = true; delete e.repMin; }
    else { delete e.repFixed; const lo = Math.max(1, reps.hi - 4); if (lo < reps.hi) e.repMin = lo; }
  } else if (field === 'load') {
    // Charge refusée (999, -5, 1e3) : celle d'avant reste (elle partait effacée, sans message, tour du 08/12)
    out.note = deskPgKgNote(value);
    if (out.note) return false;
    deskPgSetLoads(e, 'one', cleanPrescKg(String(value).trim()), []);
  } else if (field.startsWith('loads.')) {
    const n = e.sets || 3, i = parseInt(field.slice(6), 10);
    if (!(i >= 0 && i < n)) return false;
    out.note = deskPgKgNote(value);
    if (out.note) return false;
    const own = Array.from({ length: n }, (_, j) => (Array.isArray(e.loads) ? cleanPrescKg(e.loads[j]) : null));
    own[i] = cleanPrescKg(String(value).trim());
    const f = prescLoadFields({ load: e.load, loads: own }, n);
    delete e.load; delete e.loads;
    Object.assign(e, f);
    if (!e.loads && e.load === undefined && own.some(x => x !== null)) e.loads = own;
  } else if (field === 'loadMode') {
    const common = loads.load ?? loads.loads.find(x => x !== null) ?? null;
    if (value === 'sets') {
      // Série par série : chaque série écrite (la charge commune gardée en repli)
      delete e.load; delete e.loads;
      Object.assign(e, prescLoadFields({ load: common, loads: loads.loads }, e.sets || 3));
      if (!Array.isArray(e.loads) && common !== null) e.loads = Array.from({ length: e.sets || 3 }, () => common);
    } else deskPgSetLoads(e, 'one', common, []);
  } else if (field === 'rest') {
    const v = String(value) === '' ? null : deskPgInt(value, 10, 600);
    if (v === null) delete e.rest; else e.rest = v;
  } else if (field === 'tech') {
    deskPgSetTech(e, value, tech.where);
  } else if (field === 'where') {
    deskPgSetTech(e, tech.tech, value);
  } else if (field === 'consigne') {
    const c = cleanConsigne(value);
    if (c) e.consigne = c; else delete e.consigne;
  } else if (field === 'role') {
    // Normal, Pré-fatigue, Échauffement (js/data/blocks.js) : le même exercice peut revenir dans la séance
    if (Object.hasOwn(BLOCK_ROLES, value)) e.role = value; else delete e.role;
  } else return false;
  return JSON.stringify(e) !== before;
}
function deskPgSetLoads(e, mode, load, list) {
  delete e.load; delete e.loads;
  if (mode === 'sets') Object.assign(e, prescLoadFields({ loads: list }, e.sets));
  else if (load !== null && load !== undefined) e.load = load;
}
function deskPgSetTech(e, tech, where) {
  delete e.intens; delete e.intensOn;
  if (!tech || !canTech(e)) return;
  Object.assign(e, intensFieldsFor(tech, where, e.sets));
}
// Séries visées après un toucher sur « Série n » (plusieurs séries possibles, au moins une)
function deskPgToggleSet(where, n, sets) {
  const cur = Array.isArray(where) ? where.slice() : where === 'all' ? Array.from({ length: sets }, (_, i) => i + 1) : [sets];
  const next = cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n].sort((a, b) => a - b);
  return next.length ? next : cur;
}

// « + Nouveau programme pour <élève> » (fiche, panel efficacité-design du 30/11 : le coach ne pouvait envoyer qu'un de
// ses programmes, à créer d'abord dans l'app) : programme vide, une séance « Séance A », nommé pour l'élève. Il ne vit que
// dans l'éditeur jusqu'à l'envoi (rien n'est écrit sur le compte du coach) ; son identifiant (w_…) suit COACH_PROG_ID_RE
const DESK_PG_SESS_MAX = 7;   // séances d'un programme créé ici (une par jour de la semaine)
const DESK_PG_SESS_KEYS = 'ABCDEFG';
function deskPgBlank(studentName, now = Date.now(), rand = Math.random()) {
  const name = `Programme de ${String(studentName || '').trim() || 'mon élève'}`.slice(0, 40).trim();
  const id = `w_${now.toString(36)}${Math.floor(rand * 36 ** 4).toString(36).padStart(4, '0')}`;
  return { id, data: { name, sessions: [deskPgNewSession(0)] } };
}
function deskPgNewSession(i) {
  const k = DESK_PG_SESS_KEYS[i] || String(i + 1);
  return { key: `s${k}`, label: `Séance ${k}`, color: '#8E8E93', exercises: [] };
}
// Séance ajoutée au programme créé ici : la lettre suivante libre ; null au-delà de DESK_PG_SESS_MAX
function deskPgAddSession(draft) {
  if (!draft || draft.sessions.length >= DESK_PG_SESS_MAX) return null;
  const used = new Set(draft.sessions.map(s => s.key));
  const i = [...DESK_PG_SESS_KEYS].findIndex((_, j) => !used.has(deskPgNewSession(j).key));
  const s = deskPgNewSession(i < 0 ? draft.sessions.length : i);
  draft.sessions.push(s);
  return s;
}
// Envoi d'un programme créé ici : chaque séance a au moins un exercice (une séance vide arriverait vide chez l'élève)
function deskPgEmptySession(draft) { return draft?.sessions.find(s => !s.exercises.length) || null; }
// Séance i retirée, seulement si elle est vide et pas la dernière : la séance retirée, sinon null
function deskPgRemoveEmptySession(draft, i) {
  const s = draft?.sessions[i];
  if (!s || s.exercises.length || draft.sessions.length < 2) return null;
  draft.sessions.splice(i, 1);
  return s;
}
// Renommer une séance (programme créé ici ou déjà envoyé : la clé ne change pas, l'élève garde son historique ; l'app
// reprend le nom reçu, importCoachProgramme de js/data/coach.js). 40 caractères (cleanSentProgramme), jamais vide.
// Rend true si le nom a changé.
function deskPgRenameSession(s, label) {
  const t = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  if (!s || !t || t === s.label) return false;
  s.label = t;
  return true;
}

// Nouvel exercice : valeurs de l'app (3 séries, 8 à 12 reps, repos de l'élève)
function deskPgNewExercise(name) {
  const n = String(name || '').trim().slice(0, 80);
  if (!n) return null;
  const e = { name: currentExerciseName(n), sets: 3, repMin: 8, repMax: 12, _k: `x${++deskPgSeq}` };
  if (measureOf(e) !== 'reps') { delete e.repMin; delete e.repMax; }
  return e;
}
// « Ajouter un exercice » : fiches de la bibliothèque qui répondent au texte tapé, avec la recherche de l'app
// (exerciseMatchScore, js/data/muscles.js : nom, alias, une faute), les meilleures d'abord, l'ordre de la bibliothèque à
// égalité. « Butterfly » trouve Pec deck : la liste du navigateur (datalist) ne lisait que les noms des fiches.
const DESK_PG_SUGG_MAX = 8;
function deskPgSuggest(query, max = DESK_PG_SUGG_MAX) {
  const q = String(query || '').trim();
  if (!q) return [];
  return catalogueNames().map((name, i) => ({ name, i, score: exerciseMatchScore(name, q) })).filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).map(x => x.name);
}
// Nom de la fiche quand le texte tapé en est un alias (« Butterfly » → « Pec deck »), '' sinon
function deskPgAliasOf(query) { return catalogueAliasOf(String(query || '').trim()) || ''; }
// ── Ordre des exercices et des séances (même modèle que l'app : l'ordre des tableaux, rien d'autre) ──
// Un superset = des exercices CONSÉCUTIFS de même `ss` (js/data/supersets.js, ssBlocks) : on déplace toujours un BLOC
// entier (un exercice seul, ou tout son superset, comme « Plus tard » de la séance, js/data/session-order.js), jamais un
// exercice au milieu d'un groupe : le superset arrive intact chez l'élève.
const deskPgBlocks = s => ssBlocks(s.exercises).map(b => b.map(i => s.exercises[i]));
// Bloc de l'exercice k : { blocks, bi } (bi = -1 si k n'est pas dans la séance)
function deskPgBlockOf(s, k) {
  const blocks = deskPgBlocks(s);
  return { blocks, bi: blocks.findIndex(b => b.some(e => e._k === k)) };
}
// Nom lu d'un bloc : « Squat », « Superset Développé couché + Rowing barre »
function deskPgBlockName(b) { return b.length > 1 ? `${ssKind(b.length)} ${b.map(e => e.name).join(' + ')}` : b[0]?.name || ''; }
// Place le bloc de l'exercice k au rang `to` parmi les blocs (0 = en tête). Rend { pos, n } (pos 1 = le premier) ou null
// si rien ne bouge (rang hors bornes, ou le même). Deux groupes qui finiraient côte à côte avec le même `ss` se
// fondraient en un seul : le bloc déplacé prend alors un identifiant libre.
function deskPgMoveTo(s, k, to) {
  const { blocks, bi } = deskPgBlockOf(s, k);
  if (bi < 0 || !Number.isInteger(to) || to < 0 || to >= blocks.length || to === bi) return null;
  const [b] = blocks.splice(bi, 1);
  blocks.splice(to, 0, b);
  const id = ssId(b[0]);
  if (b.length > 1 && [blocks[to - 1], blocks[to + 1]].some(x => x && ssId(x[0]) === id)) {
    const used = new Set(s.exercises.map(ssId));
    let n = 1;
    while (used.has(`g${n}`)) n++;
    b.forEach(e => { e.ss = `g${n}`; });
  }
  s.exercises = blocks.flat();
  return { pos: to + 1, n: blocks.length };
}
// Monter (−1) ou Descendre (+1) d'un cran : le bloc passe par-dessus le bloc voisin
function deskPgMove(s, k, delta) {
  const { bi } = deskPgBlockOf(s, k);
  return bi < 0 ? null : deskPgMoveTo(s, k, bi + delta);
}
// Ordre des séances : la séance `from` passe au rang `to` (l'élève reçoit les séances dans l'ordre du tableau, comme
// depuis l'app : importCoachProgramme, js/data/coach.js). Rend { pos, n } ou null.
function deskPgMoveSession(draft, from, to) {
  const list = draft?.sessions || [];
  if (!(from >= 0 && from < list.length && to >= 0 && to < list.length) || from === to) return null;
  const [x] = list.splice(from, 1);
  list.splice(to, 0, x);
  return { pos: to + 1, n: list.length };
}

// ── Superset : « Enchaîner avec le suivant » (même modèle que l'app : des exercices consécutifs de même `ss`) ──
const deskPgIdx = (s, k) => s.exercises.findIndex(e => e._k === k);
// L'exercice k est-il enchaîné avec celui qui le suit ?
function deskPgLinked(s, k) {
  const i = deskPgIdx(s, k), a = s.exercises[i], b = s.exercises[i + 1];
  return !!(a && b && ssId(a) && ssId(a) === ssId(b));
}
// Peut-on basculer le lien (il y a un suivant, et le groupe ne dépasse pas SS_MAX exercices) ? Le défaire est toujours permis.
function deskPgCanLink(s, k) {
  const i = deskPgIdx(s, k);
  if (i < 0 || i >= s.exercises.length - 1) return false;
  if (deskPgLinked(s, k)) return true;
  const blocks = ssBlocks(s.exercises), A = blocks.find(b => b.includes(i)), B = blocks.find(b => b.includes(i + 1));
  return A.length + B.length <= SS_MAX;
}
// Identifiant de groupe que personne ne porte dans la séance (« g1 », « g2 »… ; SS_ID_RE de js/data/supersets.js)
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

// « La dernière fois » : séries de travail de la dernière séance qui a cet exercice, en texte (« 45 × 7 · 40 × 9, 9, 8 »)
// et face à la fourchette prescrite. rows : séances reçues (cleanCoachSessionRow). → { text, status, word, doneAt, kg } | null
function deskPgLast(rows, e) {
  if (!e || measureOf(e) !== 'reps' || blockRole(e)) return null;   // pré-fatigue, échauffement : rien à comparer
  const last = studentLastLoads(rows, e.name);
  if (!last) return null;
  const runs = [];
  last.kg.forEach((kg, i) => { const r = runs[runs.length - 1]; if (r && r.kg === kg) r.reps.push(last.reps[i]); else runs.push({ kg, reps: [last.reps[i]] }); });
  const text = runs.map(r => `${fmtNum(r.kg, 2)} × ${r.reps.join(', ')}`).join(' · ');
  const p = prescReps(e);
  let status = null;
  if (p) status = last.reps.some(n => n < p.lo) ? 'under' : last.reps.every(n => n >= p.hi) ? 'top' : 'in';
  const fixed = !!fixedReps(e);
  const word = { under: fixed ? 'Sous les reps prévues' : 'Sous la fourchette', top: fixed ? 'Reps atteintes : monter' : 'Haut de fourchette : monter', in: 'Dans la fourchette' }[status] || '';
  return { text, status, word, doneAt: last.doneAt, kg: last.kg };
}

// Charge prescrite loin de ce que l'élève a fait la dernière fois (juges du 26/11 : « prescrit 45 kg » à côté de
// « 55 × 8, 8, 8, haut de fourchette : monter ») : écart d'un cran de charge (loadStepKg, 2,5 kg à la barre) ou plus,
// entre la plus lourde prescrite et la plus lourde faite. Charge proposée : celle faite, un cran au-dessus si le haut de
// la fourchette est atteint. → { presc, done, next } (kg) | null
function deskPgLoadGap(e, last) {
  if (!last?.kg?.length || measureOf(e) !== 'reps') return null;
  const ld = deskPgLoads(e), list = (ld.mode === 'sets' ? ld.loads : [ld.load]).filter(v => v > 0);
  if (!list.length) return null;
  const presc = Math.max(...list), done = Math.max(...last.kg);
  const step = loadStepKg(e);
  if (!(done > 0) || Math.abs(done - presc) < step - 1e-9) return null;
  const next = Math.round((last.status === 'top' ? done + step : done) * 4) / 4;
  return { presc, done, next };
}
// Applique la charge proposée : la plus lourde prescrite passe à `next`, les autres séries bougent d'autant (une série
// allégée reste plus légère que la lourde, du même écart). Rend true si l'exercice a changé.
function deskPgApplyNext(e, next) {
  const ld = deskPgLoads(e), list = (ld.mode === 'sets' ? ld.loads : [ld.load]).filter(v => v > 0);
  if (!list.length || !(next > 0)) return false;
  const delta = next - Math.max(...list);
  if (!delta) return false;
  const move = v => (v > 0 ? Math.max(0.25, Math.round((v + delta) * 4) / 4) : v);
  if (ld.mode === 'sets') deskPgSetLoads(e, 'sets', null, ld.loads.map(move));
  else deskPgSetLoads(e, 'one', move(ld.load), []);
  return true;
}

// Programme pour un autre élève (Envoyer à plusieurs) : la même séance, mais SES charges prescrites. Charge d'un
// exercice reprise de ce qu'il a reçu (même séance, même exercice), sinon aucune ; reps, séries, technique : celles-ci.
// names : { from, to } : pseudo de l'élève pour qui le programme a été écrit, et de celui qui le reçoit ; le nom du
// programme ne donne jamais le pseudo d'un élève à un autre (« Programme de hugo » devient « Programme de nathan »)
function deskPgForOther(draft, theirs, names = {}) {
  const out = JSON.parse(JSON.stringify(draft));
  out.name = deskPgNameFor(out.name, names.from, names.to);
  for (const s of out.sessions) {
    const ts = theirs?.sessions?.find(x => x.key === s.key);
    for (const e of s.exercises) {
      // Le même exercice deux fois (blocs, js/data/blocks.js) : le bloc de même rang chez lui
      const rank = s.exercises.filter(x => sameExerciseName(x.name, e.name)).indexOf(e);
      const te = ts?.exercises.filter(x => sameExerciseName(x.name, e.name))[rank];
      deskPgSetLoads(e, 'one', null, []);
      if (te) Object.assign(e, prescLoadFields(te, e.sets));
    }
  }
  return out;
}
function deskPgNameFor(name, from, to) {
  const f = String(from || '').trim(), n = String(name || '');
  if (!f) return n;
  // Le pseudo entre deux non-lettres : seul (« Programme de tom »), collé à un tiret, un tiret bas ou un chiffre
  // (« Force-hugo », « hugo_ppl », « PPL hugo2 »), jamais au milieu d'un autre mot (« Programme d'automne »). Un pseudo
  // qui commence ou finit par un chiffre ne se colle pas à un autre chiffre (« hugo2 » n'est pas dans « hugo23 »).
  // Sans lookbehind : Safari d'avant 16.4 ne le connaît pas.
  const L = '\\p{L}\\p{M}';
  const before = /^\p{N}/u.test(f) ? `${L}\\p{N}` : L, after = /\p{N}$/u.test(f) ? `${L}\\p{N}` : L;
  const re = new RegExp(`(^|[^${before}])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^${after}])`, 'giu');
  if (!re.test(n)) return n;
  return n.replace(re, `$1${String(to || '').trim() || 'toi'}`).replace(/\s+/g, ' ').trim().slice(0, 40);
}
// Toast de « Envoyer à plusieurs » : le nom réellement envoyé (names : celui reçu par chaque élève, dans l'ordre des
// envois réussis), jamais le brouillon relu après l'envoi. Un nom adapté à chaque élève (pseudo remplacé) : pas de nom.
function deskPgSentToast(names) {
  const list = (names || []).filter(Boolean), uniq = [...new Set(list)];
  if (!list.length) return '';
  const who = plural(list.length, 'élève', 'élèves');
  return uniq.length === 1 ? `« ${uniq[0]} » envoyé à ${who}` : `Programme envoyé à ${who}, au nom de chacun`;
}
// Texte de l'envoi : « envoyé le 26 oct., vu par Léa » / « pas encore ouvert »
function deskPgSentText(p, name) {
  if (!p?.sentAt) return '';
  return `envoyé le ${fmtDate(p.sentAt, 'short')} · ${p.seen ? `vu par ${name}` : 'pas encore ouvert'}`;
}
