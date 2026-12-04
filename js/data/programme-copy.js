// ═══════════════════════════════════════════════════════════
//  Dupliquer une séance ou un programme (audit « coach pressé » du 04/12, n° 5) : logique pure, sans écran.
//
//  Une copie garde tout le réglage (séries, reps, repos, tempo, technique, superset, prise, consigne, lien de démo,
//  rôle du bloc…) et repart d'un suivi NEUF : identifiants d'exercice nouveaux (exId des blocs du même exercice
//  renvoyé vers la copie du premier bloc), ni records, ni dernière série. L'historique de l'original n'est jamais touché.
//  Une séance copiée prend une clé libre et se place juste après l'original ; un programme copié est un programme perso
//  (u_…), jamais marqué « reçu d'un coach » (fromCoach), ajouté en fin de Mes programmes, jamais activé.
//  L'appelant enregistre (save) et redessine.
// ═══════════════════════════════════════════════════════════
'use strict';

const COPY_PROG_NAME_MAX = 40;
const COPY_SUFFIX = ' (copie)';

// « Push (copie) », le nom raccourci pour que le suffixe tienne dans max caractères
function copyName(name, max) {
  const base = String(name ?? '').trim() || 'Sans nom';
  const room = Math.max(1, max - COPY_SUFFIX.length);
  return `${[...base].slice(0, room).join('').trim()}${COPY_SUFFIX}`;
}

// Exercices copiés : réglages gardés, suivi neuf. newId : générateur d'identifiants (uid de js/core/util.js)
function copyExerciseList(list, newId = uid) {
  const src = Array.isArray(list) ? list.filter(e => e && typeof e === 'object') : [];
  const ids = new Map();   // ancien identifiant → nouveau
  const out = src.map(e => {
    const c = JSON.parse(JSON.stringify(e));
    c.id = newId();
    if (typeof e.id === 'string') ids.set(e.id, c.id);
    c.lastWeight = ''; c.lastReps = ''; c.pr = null; c.est1RM = null;
    return c;
  });
  // Bloc de plus du même exercice (js/data/blocks.js) : suit la copie de son premier bloc, sinon son propre suivi
  out.forEach(c => {
    if (c.exId === undefined) return;
    const to = ids.get(c.exId);
    if (to && to !== c.id) c.exId = to; else delete c.exId;
  });
  ssNormalize(out);
  return out;
}

// Séances d'un programme modifiable de d (perso u_… ou l'ancien « Perso »), null pour un programme intégré
function copySessionsOf(d, progId) {
  if (progId === 'custom') return (d.customSessions ||= {});
  return d.userProgrammes?.[progId]?.sessions || null;
}

// Copie de la séance `key` du programme progId, placée juste après elle. → nouvelle clé, ou null (programme intégré,
// séance inconnue ou retirée par un coach)
function duplicateSession(d, progId, key, { newId = uid, newKey = () => 's' + uid() } = {}) {
  const store = copySessionsOf(d, progId);
  const src = store?.[key];
  if (!src || src.retired) return null;
  let k = newKey();
  while (store[k] || !SESSION_CAT_RE.test(k)) k = 's' + newId();
  const pd = d.programmes[progId] ||= { exercises: {}, timers: {}, cooldowns: {} };
  pd.exercises ||= {}; pd.timers ||= {}; pd.cooldowns ||= {};
  // Clé insérée juste après l'original (l'ordre des clés fait l'ordre des séances, sauf up.order)
  const entries = Object.entries(store);
  const copy = { label: copyName(src.label, SESSION_LABEL_MAX), icon: src.icon || '', desc: src.desc || '', color: src.color };
  Object.keys(store).forEach(x => delete store[x]);
  entries.forEach(([x, v]) => { store[x] = v; if (x === key) store[k] = copy; });
  const up = progId === 'custom' ? null : d.userProgrammes[progId];
  if (up && Array.isArray(up.order)) {
    const at = up.order.indexOf(key);
    if (at >= 0) up.order.splice(at + 1, 0, k); else up.order.push(k);
  }
  pd.exercises[k] = copyExerciseList(pd.exercises[key], newId);
  pd.timers[k] = null;
  pd.cooldowns[k] = pd.cooldowns[key] ?? 72;
  return k;
}

// Copie du programme progId (perso, reçu d'un coach ou intégré) en programme perso. → nouvel identifiant, ou null
function duplicateProgramme(d, progId, { newId = uid } = {}) {
  const up = d.userProgrammes?.[progId];
  const pm = PROGRAMMES[progId];
  if ((!up && !pm) || progId === 'custom') return null;
  let id = 'u_' + newId();
  while (d.userProgrammes[id] || PROGRAMMES[id]) id = 'u_' + newId();
  const srcPd = d.programmes[progId] || makeProgData(progId);
  const sessions = {}, exercises = {}, timers = {}, cooldowns = {};
  const keys = up ? userSessionOrder(up).filter(k => !up.sessions[k]?.retired) : Object.keys(pm.sessions);
  keys.forEach(k => {
    const s = up ? up.sessions[k] : pm.sessions[k];
    sessions[k] = { label: s.label, icon: s.icon || '', desc: s.desc || '', color: s.color };
    exercises[k] = copyExerciseList(srcPd.exercises?.[k], newId);
    timers[k] = null;
    cooldowns[k] = srcPd.cooldowns?.[k] ?? 72;
  });
  const name = up ? up.name : pm.name;
  const copy = { name: copyName(name, COPY_PROG_NAME_MAX), sessions, order: keys.slice(), archived: false };
  const consigne = cleanConsigne(up ? up.consigne : srcPd.consigne);
  if (consigne) copy.consigne = consigne;
  d.userProgrammes[id] = copy;
  d.programmes[id] = { exercises, timers, cooldowns };
  addMyProgramme(id, d);
  return id;
}
