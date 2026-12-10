// ═══════════════════════════════════════════════════════════
//  Synchronisation du compte : fusion à trois voies des programmes (erreur 50, deux appareils du même compte).
//  Logique pure, sans réseau ; appelée par applyRemoteProfile (js/data/sync.js, chargé avant : stableJson, syncHash,
//  profileCoreHash, dietPlanHashes) et par syncNow (js/data/account.js : noteServerProfile après l'envoi du profil).
//  Séparée de sync.js (limite de taille d'ARCHITECTURE.md) : base commune, listes, exercices, séances, champs des
//  programmes créés.
// ═══════════════════════════════════════════════════════════
'use strict';

// ── Programmes : fusion à trois voies (erreur 50, deux appareils du même compte) ──
// Exercice ajouté sur l'iPad, séance faite hors ligne sur l'iPhone : la séance touche le programme (délais, dernière
// charge), le profil est « modifié des deux côtés » et le programme entier d'un appareil écrasait celui de l'autre.
// Base commune : meta.progBase, les programmes et Mes programmes tels qu'ils sont sur le compte à la dernière synchro
// (noteServerProfile), au nom du compte (meta est rangé par compte, mdlf_sync_<id>, et la base porte son identifiant).
// Avec elle, chaque différence est attribuée au côté qui l'a faite : ajouté d'un côté (absent de la base) → gardé ;
// supprimé d'un côté et inchangé de l'autre → supprimé ; modifié des deux côtés → le côté qui gagne déjà (remoteWins) ;
// ordre : celui du côté qui l'a changé. Sans base sûre (premier lien, appareil d'avant ce champ, base illisible) :
// la règle d'avant, programme entier, sans risque de doublon (les exercices par défaut ont un identifiant tiré au
// hasard sur chaque appareil : sans base, rien ne dit que deux « Développé couché » sont le même).
// Valeurs que l'appareil recalcule depuis son historique (recomputePRFromHistory) : ne comptent pas comme une
// modification, et ne sont pas gardées dans la base
const PROG_DERIVED = ['lastWeight', 'lastReps', 'pr', 'est1RM'];
const isPlainObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
function progStrip(programmes) {
  return JSON.parse(JSON.stringify(programmes ?? null, (k, v) => (PROG_DERIVED.includes(k) ? undefined : v)));
}
const sameStripped = (a, b) => stableJson(progStrip(a)) === stableJson(progStrip(b));
// Listes de séances des programmes modifiables (séances perso : customSessions ; programmes créés : userProgrammes[id].sessions),
// par identifiant de programme (celui de doc.programmes) : { custom: {...}, u_x: {...} }
function progSessionLists(doc) {
  const out = {};
  if (isPlainObj(doc.customSessions)) out.custom = doc.customSessions;
  if (isPlainObj(doc.userProgrammes)) {
    for (const [id, up] of Object.entries(doc.userProgrammes)) if (isPlainObj(up?.sessions)) out[id] = up.sessions;
  }
  return JSON.parse(JSON.stringify(out));
}
// Champs des programmes créés suivis à trois voies (constat N8 de l'audit du 07/12) : supprimé (archived) ou renommé sur
// l'iPad, il ne revient pas parce que l'iPhone a fait une séance hors ligne. archived ramené à un booléen (absent = false)
const PROG_FIELDS = ['archived', 'name'];
const progFieldsOf = up => ({ archived: up?.archived === true, name: typeof up?.name === 'string' ? up.name : null });
function progFieldLists(doc) {
  const out = {};
  if (isPlainObj(doc.userProgrammes)) for (const [id, up] of Object.entries(doc.userProgrammes)) if (isPlainObj(up)) out[id] = progFieldsOf(up);
  return out;
}
// Réglages simples du profil (objectif de la semaine, unité, repos par défaut…), à trois voies eux aussi : l'objectif changé
// sur l'iPad n'est plus annulé parce que l'iPhone a fait une séance ou changé un exercice avant de synchroniser
// (scripts bugs T03, deux-appareils.mjs). Absents de la base (notée par une version d'avant) : la règle d'avant
const PROFILE_SETTINGS = ['activeProgramme', 'defaultRest', 'unit', 'weeklyGoal', 'exEquip', 'onboarded', 'sideFirst', 'silhouette', 'level', 'sessionVisibleDefault'];
function profileSettingsOf(doc) {
  const out = {};
  for (const k of PROFILE_SETTINGS) if (doc?.[k] !== undefined) out[k] = JSON.parse(JSON.stringify(doc[k]));
  return out;
}
// Choix par nom d'exercice (muscles principaux et secondaires, matériel d'un exercice créé), à trois voies nom par nom
// (SB-462) : réunis sans base, un choix rétabli sur un appareil revenait de l'autre, et un choix changé ailleurs était
// annulé par l'ancienne valeur gardée ici. Absents de la base (notée par une version d'avant) : la règle d'avant (réunion)
const PROFILE_DICTS = ['exerciseMuscles', 'exerciseMusclesSecondary', 'exerciseEquip'];
function profileDictsOf(doc) {
  const out = {};
  for (const k of PROFILE_DICTS) if (isPlainObj(doc?.[k])) out[k] = JSON.parse(JSON.stringify(doc[k]));
  return out;
}
// progs, settings absents (base notée avant ces champs) : hors de l'empreinte (stableJson ignore undefined), la base reste valable
// dicts (10/12, SB-462) : comme progs et settings, une base d'avant garde son empreinte ; une base notée ici est refusée par
// une version d'avant (empreinte différente), qui repasse à la règle « programme entier » le temps d'une synchro
const progBaseHash = b => syncHash({ programmes: b.programmes, myProgrammes: b.myProgrammes, sessions: b.sessions, progs: b.progs, settings: b.settings, dicts: b.dicts });
// Base enregistrée en même temps que l'empreinte du profil du compte (meta.profileHash) : partout où l'appareil sait
// ce qu'il y a sur le compte (identique, reçu, envoyé). ph : l'empreinte qu'elle accompagne. Une version d'avant ce
// champ (retour arrière de l'app) met à jour meta.profileHash sans toucher la base : périmée, elle est refusée
// Profil envoyé dont la réponse peut se perdre (réseau coupé après l'écriture du serveur) : ce qu'il faudrait noter s'il
// est arrivé. Relu tel quel du compte ensuite (même empreinte), c'est le nôtre : la base commune devient lui, sinon
// nos propres changements y passeraient pour des changements faits ailleurs (un exercice supprimé ici revenait)
// Accusé de réception d'un envoi du profil : identifiant noté dans data.syncWrites sous celui de cet appareil (meta.dev,
// tiré au premier envoi, rangé avec l'état de synchro du compte). Renvoie l'identifiant
function stampProfileWrite(d, meta) {
  meta.dev ||= uid() + uid();
  const write = uid() + uid();
  d.syncWrites = cleanSyncWrites({ ...(d.syncWrites || {}), [meta.dev]: write }, meta.dev) || { [meta.dev]: write };
  return write;
}
// write : identifiant de cet envoi, noté aussi dans le profil envoyé (syncWrites[meta.dev], js/data/sync.js)
function noteProfileInflight(meta, doc, hash = syncHash(doc), write = null) {
  const tmp = { userId: meta.userId };
  noteServerProfile(tmp, doc, hash);
  meta.profileInflight = { write, state: { profileHash: tmp.profileHash, profileCore: tmp.profileCore, dietPlans: tmp.dietPlans, progBase: tmp.progBase } };
}
// Profil du compte relu : notre envoi est arrivé s'il est identique à ce qui est parti, ou s'il porte encore notre accusé
// de réception (un autre appareil a écrit par-dessus en le recopiant)
function adoptProfileInflight(meta, remoteHash, remoteDoc = null) {
  const f = meta.profileInflight;
  if (!f || typeof f !== 'object' || !f.state || typeof f.state !== 'object') return false;
  const ours = f.state.profileHash === remoteHash || (typeof f.write === 'string' && !!meta.dev && remoteDoc?.syncWrites?.[meta.dev] === f.write);
  if (!ours) return false;
  Object.assign(meta, f.state);
  delete meta.profileInflight;
  return true;
}
function noteServerProfile(meta, doc, hash = syncHash(doc)) {
  delete meta.profileInflight;
  meta.profileHash = hash; meta.profileCore = profileCoreHash(doc); meta.dietPlans = dietPlanHashes(doc.dietPlans);
  const p = { programmes: isPlainObj(doc.programmes) ? progStrip(doc.programmes) : {}, myProgrammes: Array.isArray(doc.myProgrammes) ? doc.myProgrammes.slice() : null,
    sessions: progSessionLists(doc), progs: progFieldLists(doc), settings: profileSettingsOf(doc), dicts: profileDictsOf(doc) };
  meta.progBase = { u: meta.userId ?? null, ph: hash, h: progBaseHash(p), ...p };
}
// Base sûre ou null : même compte, notée avec l'empreinte du compte que connaît cet appareil (sinon périmée : une
// version d'avant a synchronisé entre-temps), empreinte intacte (stockage abîmé, état d'une autre version : on ne s'en
// sert pas). null ramène à la règle d'avant (programme entier)
function progBaseOf(meta) {
  const b = meta?.progBase;
  if (!isPlainObj(b) || !isPlainObj(b.programmes) || !isPlainObj(b.sessions) || (b.u ?? null) !== (meta.userId ?? null)) return null;
  if (typeof b.ph !== 'string' || b.ph !== meta.profileHash) return null;
  try { return b.h === progBaseHash(b) ? b : null; } catch { return null; }
}
// Valeur à trois voies : changée d'un seul côté → ce côté ; des deux → le gagnant. Objets : clé par clé. newest :
// délais des séances (timers, dates) changés des deux côtés, le plus récent
function merge3Value(b, l, r, remoteWins, newest = false) {
  const eq = (x, y) => stableJson(x) === stableJson(y);
  if (eq(l, r) || eq(r, b)) return l;
  if (eq(l, b)) return r;
  if (isPlainObj(b) && isPlainObj(l) && isPlainObj(r)) {
    const out = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const v = merge3Value(b[k], l[k], r[k], remoteWins, newest);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (newest && typeof l === 'number' && typeof r === 'number') return Math.max(l, r);
  return remoteWins ? r : l;
}
// Liste à trois voies, éléments reconnus par keyOf (identifiant d'exercice, ou l'identifiant lui-même pour Mes
// programmes). null si une liste a un élément sans clé ou en double : l'appelant garde alors la règle d'avant.
// pick(b, l, r) : élément présent des deux côtés
function merge3List(b, l, r, keyOf, remoteWins, pick) {
  const index = xs => {
    const m = new Map();
    for (const x of xs) { const k = keyOf(x); if (typeof k !== 'string' || !k || m.has(k)) return null; m.set(k, x); }
    return m;
  };
  const bm = index(b), lm = index(l), rm = index(r);
  if (!bm || !lm || !rm) return null;
  const keep = new Map();
  for (const k of new Set([...lm.keys(), ...rm.keys()])) {
    const inL = lm.has(k), inR = rm.has(k);
    if (inL && inR) keep.set(k, pick(bm.get(k), lm.get(k), rm.get(k)));
    else if (!bm.has(k)) keep.set(k, inL ? lm.get(k) : rm.get(k));                 // ajouté d'un seul côté
    else {                                                                            // supprimé d'un côté
      const other = inL ? lm.get(k) : rm.get(k);
      if (!sameStripped(other, bm.get(k))) keep.set(k, other);                       // modifié de l'autre : gardé
    }
  }
  // Ordre : celui du côté qui l'a changé (éléments communs aux trois), puis les éléments de l'autre côté placés après
  // leur voisin d'avant
  const common = xs => xs.map(keyOf).filter(k => bm.has(k) && lm.has(k) && rm.has(k)).join('\n');
  const [first, second] = common(l) === common(b) ? [r, l] : common(r) === common(b) ? [l, r] : remoteWins ? [r, l] : [l, r];
  const order = first.map(keyOf).filter(k => keep.has(k));
  second.forEach((x, i) => {
    const k = keyOf(x);
    if (!keep.has(k) || order.includes(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const p = order.indexOf(keyOf(second[j])); if (p >= 0) { at = p + 1; break; } }
    order.splice(at, 0, k);
  });
  return order.map(k => keep.get(k));
}
// Supersets après la fusion : les membres d'un même groupe réunis à la place du premier (un exercice ajouté de l'autre
// côté ne coupe jamais un groupe en deux), puis les groupes d'un seul exercice défaits (ssNormalize)
function ssRegroupMerged(xs) {
  const out = [], done = new Set();
  for (const ex of xs) {
    const id = ssId(ex);
    if (!id) { out.push(ex); continue; }
    if (done.has(id)) continue;
    done.add(id);
    out.push(...xs.filter(e => ssId(e) === id));
  }
  return ssNormalize(out.map(e => ({ ...e })));   // copies : ssNormalize retire ss en place, jamais sur le document reçu
}
// Un exercice des deux côtés : modifié d'un seul côté → ce côté, des deux → le gagnant. Les valeurs recalculées ici
// (PROG_DERIVED) restent celles de cet appareil
// Modifié des deux côtés (SB-440, 08/12) : champ par champ avec la base (merge3Value), le gagnant seulement pour un même
// champ changé des deux côtés ; avant, l'exercice entier du gagnant effaçait le champ changé ou ajouté de l'autre côté
// (repos réglé ici, séries changées sur l'iPad : les séries de l'iPad perdues)
function merge3Exercise(b, l, r, remoteWins) {
  const both = b && !sameStripped(l, b) && !sameStripped(r, b) && !sameStripped(l, r) && isPlainObj(b) && isPlainObj(l) && isPlainObj(r);
  const win = both ? merge3Value(progStrip(b), progStrip(l), progStrip(r), remoteWins)
    : b && sameStripped(l, b) ? r : b && sameStripped(r, b) ? l : sameStripped(l, r) ? l : remoteWins ? r : l;
  if (win === l) return l;
  const out = { ...win };
  for (const k of PROG_DERIVED) if (k in l) out[k] = l[k]; else delete out[k];
  return out;
}
// Un programme des deux côtés, avec sa base : séance par séance, exercice par exercice ; le reste (délais, consigne,
// séances passées à la main) clé par clé. null si une liste est illisible (règle d'avant pour ce programme)
function merge3Programme(b, l, r, remoteWins) {
  if (![b, l, r].every(p => isPlainObj(p) && isPlainObj(p.exercises))) return null;
  const { exercises: be, ...bRest } = b, { exercises: le, ...lRest } = l, { exercises: re, ...rRest } = r;
  const rest = {};
  for (const k of new Set([...Object.keys(lRest), ...Object.keys(rRest)])) {
    const v = merge3Value(bRest[k], lRest[k], rRest[k], remoteWins, k === 'timers');
    if (v !== undefined) rest[k] = v;
  }
  const exercises = {};
  for (const cat of new Set([...Object.keys(le), ...Object.keys(re)])) {
    const bl = Array.isArray(be[cat]) ? be[cat] : [], ll = le[cat], rl = re[cat];
    if (Array.isArray(ll) && Array.isArray(rl)) {
      const m = merge3List(bl, ll, rl, e => e?.id, remoteWins, (x, y, z) => merge3Exercise(x, y, z, remoteWins));
      if (!m) return null;
      exercises[cat] = ssRegroupMerged(m);
    } else {
      // Séance présente d'un seul côté : ajoutée → gardée ; supprimée de l'autre sans que celui-ci la change → supprimée
      const one = ll !== undefined ? ll : rl;
      if (!(cat in be) || !sameStripped(one, be[cat])) exercises[cat] = one;
    }
  }
  return { ...rest, exercises: progDedupe(exercises, be, remoteWins) };
}
// Un exercice une seule fois par programme après la fusion : déplacé d'une séance à l'autre d'un côté et modifié de
// l'autre, il serait gardé aux deux places. Gardé là où il n'était pas dans la base (le déplacement), sinon à sa première
// place, avec la modification de l'autre place (merge3Exercise) ; son groupe de superset reste celui de sa place
function progDedupe(exercises, baseEx, remoteWins) {
  const baseOf = new Map();
  for (const [cat, xs] of Object.entries(isPlainObj(baseEx) ? baseEx : {})) {
    if (Array.isArray(xs)) for (const e of xs) if (typeof e?.id === 'string' && !baseOf.has(e.id)) baseOf.set(e.id, { cat, e });
  }
  const at = new Map(), all = new Map();
  for (const [cat, xs] of Object.entries(exercises)) {
    if (!Array.isArray(xs)) continue;
    for (const e of xs) {
      const id = e?.id;
      if (typeof id !== 'string' || !id) continue;
      all.set(id, [...(all.get(id) || []), e]);
      const prev = at.get(id), home = baseOf.get(id)?.cat;
      if (prev === undefined || (prev.cat === home && cat !== home)) at.set(id, { cat, e });
    }
  }
  if ([...all.values()].every(xs => xs.length < 2)) return exercises;
  const out = {};
  for (const [cat, xs] of Object.entries(exercises)) {
    if (!Array.isArray(xs)) { out[cat] = xs; continue; }
    const kept = [];
    for (const e of xs) {
      const id = e?.id;
      if (typeof id !== 'string' || !id || (all.get(id) || []).length < 2) { kept.push(e); continue; }
      const pick = at.get(id);
      if (pick.cat !== cat || pick.e !== e || kept.some(k => k?.id === id)) continue;
      let v = e;
      for (const o of all.get(id)) if (o !== e) v = merge3Exercise(baseOf.get(id)?.e, v, o, remoteWins);
      const one = { ...v };
      if (e.ss !== undefined) one.ss = e.ss; else delete one.ss;
      kept.push(one);
    }
    out[cat] = kept.length === xs.length && kept.every((k, i) => k === xs[i]) ? xs : ssNormalize(kept.map(k => ({ ...k })));
  }
  return out;
}
// Programmes modifiés des deux côtés : à trois voies avec la base, sinon programme entier (règle d'avant)
function mergeProgrammes(local, remote, base, remoteWins) {
  const out = remoteWins ? { ...local, ...remote } : { ...remote, ...local };
  if (!base) return out;
  for (const id of Object.keys(remote)) {
    if (!Object.hasOwn(local, id) || !Object.hasOwn(base.programmes, id)) continue;
    const m = merge3Programme(base.programmes[id], local[id], remote[id], remoteWins);
    if (m) out[id] = m;
  }
  return out;
}

// Séances des programmes modifiables (erreur 50, suite) : leur liste (séances perso : customSessions ; programmes créés :
// userProgrammes[id].sessions) fusionnée à trois voies comme les exercices, puis les exercices accordés à cette liste. Une
// séance supprimée sur l'iPad ne revient pas vide sur l'iPhone, une séance ajoutée sur l'iPad n'y est pas perdue.
// - présente des deux côtés : merge3Value (nom, couleur changés d'un seul côté → ce côté) ;
// - d'un seul côté, absente de la base : ajoutée, gardée ;
// - d'un seul côté, dans la base : supprimée de l'autre, supprimée ici aussi, sauf si le côté qui l'a encore l'a modifiée
//   (nom, couleur, exercices). Une séance faite ne touche que délais et dernières charges : elle ne la garde pas.
//   Une séance de l'historique y a été faite (hors ligne, avant d'apprendre la suppression) : gardée comme séance retirée
//   (retired, comme celles qu'un coach retire : jamais listée, nom et couleur gardés pour l'historique, sinon affichée
//   sous sa clé « s… » en gris).
// Ensuite : exercices, délais et récupération d'une séance retirée de la liste effacés (aucun orphelin) ; une séance
// gardée sans exercices fusionnés reprend ceux du côté qui l'a (cet appareil d'abord) ; chaque exercice une fois.
// Avant les séances : supprimé (archived) et nom de chaque programme créé, à trois voies (mergeProgFields).
// d : données déjà fusionnées ; local, remote : valeurs d'avant la fusion (jamais modifiées) ; base : progBaseOf ;
// history : l'historique de cet appareil après réception des séances du compte
function mergeProgSessions(d, local, remote, base, remoteWins, history = d.history) {
  mergeProgFields(d, local, remote, base, remoteWins);
  const done = new Set((Array.isArray(history) ? history : []).filter(h => typeof h?.category === 'string').map(h => `${entryProg(h)}\n${h.category}`));
  const ls = progSessionLists(local), rs = progSessionLists(remote);
  const exOf = (doc, id, cat) => doc.programmes?.[id]?.exercises?.[cat];
  for (const id of new Set([...Object.keys(ls), ...Object.keys(rs)])) {
    const b = base.sessions[id], l = ls[id], r = rs[id];
    if (!isPlainObj(b) || !isPlainObj(l) || !isPlainObj(r)) continue;   // sans base ou d'un seul côté : règle d'avant
    const sessions = {};
    for (const cat of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (cat in l && cat in r) {
        const v = merge3Value(b[cat], l[cat], r[cat], remoteWins);
        if (v !== undefined) sessions[cat] = v;
        continue;
      }
      const [side, doc] = cat in l ? [l, local] : [r, remote];
      const changed = stableJson(side[cat]) !== stableJson(b[cat]) || !sameStripped(exOf(doc, id, cat), exOf(base, id, cat));
      if (!(cat in b) || changed) sessions[cat] = side[cat];
      else if (done.has(`${id}\n${cat}`)) sessions[cat] = { ...side[cat], retired: true };
    }
    if (id === 'custom') d.customSessions = sessions;
    else if (isPlainObj(d.userProgrammes?.[id])) d.userProgrammes = { ...d.userProgrammes, [id]: { ...d.userProgrammes[id], sessions } };
    else continue;
    const p = d.programmes?.[id];
    if (!isPlainObj(p) || !isPlainObj(p.exercises)) continue;
    const next = { ...p, exercises: { ...p.exercises } };
    const perCat = ['exercises', 'timers', 'cooldowns', 'skipped'].filter(k => isPlainObj(next[k]));
    for (const k of perCat) if (k !== 'exercises') next[k] = { ...next[k] };
    for (const cat of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (!(cat in sessions)) for (const k of perCat) delete next[k][cat];
    }
    for (const cat of Object.keys(sessions)) {
      if (Array.isArray(next.exercises[cat])) continue;
      const own = exOf(local, id, cat) ?? exOf(remote, id, cat);
      next.exercises[cat] = Array.isArray(own) ? JSON.parse(JSON.stringify(own)) : [];
    }
    next.exercises = progDedupe(next.exercises, base.programmes[id]?.exercises, remoteWins);
    if (isPlainObj(next.skipped) && !Object.keys(next.skipped).length) delete next.skipped;
    d.programmes = { ...d.programmes, [id]: next };
  }
}

// Supprimé (archived) et nom d'un programme créé, présent des deux côtés et dans la base : merge3Value (changé d'un seul
// côté → ce côté). Sans ces champs dans la base (notée par une version d'avant) : la règle d'avant, cet appareil gagne.
// Supprimé à la fin : hors de Mes programmes (cleanMyProgrammes ne le remet plus) ; programme actif ici, il laisse la
// place à celui de l'autre côté, sinon au premier de Mes programmes, sinon PPL (comme la suppression dans l'app)
function mergeProgFields(d, local, remote, base, remoteWins) {
  if (!isPlainObj(base.progs) || !isPlainObj(local.userProgrammes) || !isPlainObj(remote.userProgrammes)) return;
  for (const [id, bp] of Object.entries(base.progs)) {
    const l = local.userProgrammes[id], r = remote.userProgrammes[id];
    if (!isPlainObj(bp) || !isPlainObj(l) || !isPlainObj(r) || !isPlainObj(d.userProgrammes?.[id])) continue;
    const lf = progFieldsOf(l), rf = progFieldsOf(r), next = { ...d.userProgrammes[id] };
    for (const k of PROG_FIELDS) {
      const v = merge3Value(bp[k], lf[k], rf[k], remoteWins);
      if (k === 'archived') next.archived = v === true;
      else if (typeof v === 'string' && v.trim()) next.name = v;
    }
    d.userProgrammes = { ...d.userProgrammes, [id]: next };
    if (!next.archived) continue;
    if (Array.isArray(d.myProgrammes)) d.myProgrammes = d.myProgrammes.filter(x => x !== id);
    if (d.activeProgramme === id) {
      const other = remote.activeProgramme, ok = x => typeof x === 'string' && x !== id && (d.myProgrammes || []).includes(x);
      d.activeProgramme = ok(other) ? other : (d.myProgrammes || [])[0] || 'ppl';
      if (Array.isArray(d.myProgrammes) && !d.myProgrammes.includes(d.activeProgramme)) d.myProgrammes = [...d.myProgrammes, d.activeProgramme];
    }
  }
}

// Choix par nom d'exercice (PROFILE_DICTS) à trois voies avec la base, nom par nom : ajouté, changé ou retiré d'un seul
// côté → ce côté ; des deux → le gagnant. local : valeurs d'avant la fusion (profileDictsOf) ; remote : document du compte
function mergeProfileDicts(d, local, remote, base, remoteWins) {
  if (!isPlainObj(base.dicts)) return;
  for (const k of PROFILE_DICTS) {
    // Absente du compte sans que son absence soit un choix (exerciseEquip : une version d'avant le 16/11 réécrit le profil
    // sans elle) : pas un retrait, la réunion faite par applyRemoteProfile reste (audit du 10/12)
    if (!(k in remote) && !SYNC_ABSENT_IS_CHOICE.includes(k)) continue;
    // Absent = aucun choix : dictionnaire vide, fusionné nom par nom comme les autres (sinon un côté vidé, ou créé des
    // deux côtés depuis la base, remplaçait l'autre en entier)
    const l = local[k] ?? {}, r = isPlainObj(remote[k]) ? remote[k] : {}, b = base.dicts[k] ?? {};
    const v = merge3Value(b, l, r, remoteWins);
    if (isPlainObj(v) && Object.keys(v).length) d[k] = v; else delete d[k];
  }
}

// Réglages simples (PROFILE_SETTINGS) à trois voies avec la base : changé d'un seul côté → ce côté ; des deux → le gagnant.
// local : valeurs d'avant la fusion (profileSettingsOf) ; remote : document du compte
function mergeProfileSettings(d, local, remote, base, remoteWins) {
  if (!isPlainObj(base.settings)) return;
  for (const k of PROFILE_SETTINGS) {
    const v = merge3Value(base.settings[k], local[k], remote[k], remoteWins);
    if (v === undefined || v === null && local[k] === undefined && remote[k] === undefined) delete d[k]; else d[k] = v;
  }
}
