// ═══════════════════════════════════════════════════════════
//  Séance passée : saisie, modification, brouillon
// ═══════════════════════════════════════════════════════════
'use strict';

let addCat        = firstSession();
let addDate       = localISO();
let addSets       = {};
let addExtras     = [];  // exercices hors programme dans une séance passée : { key, name, exId }
let addProg       = 'ppl'; // programme de la séance passée (celui de la séance modifiée)
let addPrev       = {};  // valeurs de la dernière séance, affichées en placeholder
let editSessionId = null;
let addNotes      = '';
let editOrig      = null;    // copie complète de la séance modifiée, prise à l'ouverture : « Remettre » une séance qui
                             // n'est plus dans Supprimés récemment garde tous ses champs (hidden, tempo, prise, records…)
let pastSaving    = false;   // enregistrement en cours (accès vérifié) : un double toucher sur OK n'enregistre qu'une fois

// Brouillon de la séance passée : dans localStorage, comme la séance en cours (iOS peut tuer l'app en
// arrière-plan, et une relance repart avec un sessionStorage vide)
const ADD_DRAFT_KEY = 'ppl_add_draft';
let addSnapshot = null;
function addState() {
  return JSON.stringify({ addCat, addDate, addSets, addExtras, addNotes, addProg, editSessionId, editOrig });
}
function addDirty() { return addSnapshot !== null && addState() !== addSnapshot; }

// Crochets de l'écran (routeur) : ouvert par la navigation, on mémorise l'état de départ
// pour savoir s'il a été modifié ; quitté, le brouillon n'a plus lieu d'être
function addSessionEnter(dir) {
  if (dir === 'push' || dir === 'up') addSnapshot = addState();
}
function addSessionLeave() {
  addSnapshot = null;
  try { localStorage.removeItem(ADD_DRAFT_KEY); sessionStorage.removeItem(ADD_DRAFT_KEY); } catch {}
}

// Écrit le brouillon tant que l'écran est ouvert et modifié : après chaque saisie (une fois la valeur recopiée
// dans addSets par js/app/init.js), après chaque geste (« Reprendre », série ou exercice ajouté, séance type
// changée) et au passage en arrière-plan
function persistAddDraft() {
  if (currentView() !== 'add-session' || addSnapshot === null) return;
  try {
    if (addDirty()) localStorage.setItem(ADD_DRAFT_KEY, addState());
    else localStorage.removeItem(ADD_DRAFT_KEY);
  } catch {}
}

function restoreAddDraft() {
  try {
    // Ancien brouillon gardé dans sessionStorage (version précédente) : repris aussi
    const raw = localStorage.getItem(ADD_DRAFT_KEY) || sessionStorage.getItem(ADD_DRAFT_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || typeof d.addSets !== 'object' || !d.addSets) return false;
    ({ addCat, addDate, addSets, addExtras, addNotes, addProg } = d);
    editSessionId = d.editSessionId || null;
    editOrig = editSessionId && d.editOrig?.id === editSessionId ? d.editOrig : null;
    addExtras = Array.isArray(addExtras) ? addExtras : [];
    addProgFresh = null;
    // Valeurs de la dernière séance (indications grises, « Reprendre ») : recalculées, elles ne sont pas saisies
    addPrev = addPrevFor(addCat);
    return true;
  } catch { return false; }
}

// Données du programme de la séance passée (une séance d'un autre programme reste modifiable).
// Programme jamais lancé : préparé comme à l'activation (makeProgData) et gardé pendant la saisie,
// pour que les exercices affichés soient ceux enregistrés. Séance libre : aucun exercice prévu.
let addProgFresh = null;   // { id, pd }
function addProgData() {
  if (data.programmes[addProg]) return data.programmes[addProg];
  if (addProg === FREE) return { exercises: {}, timers: {}, cooldowns: {} };
  if (addProgFresh?.id !== addProg) addProgFresh = { id: addProg, pd: makeProgData(addProg) };
  return addProgFresh.pd;
}

// Programmes proposés par « Autre… » : ceux qui ont des séances, sauf le programme en cours de saisie
function addProgChoices() {
  const mine     = Object.entries(data.userProgrammes || {}).filter(([, p]) => !p.archived).map(([id]) => id);
  const builtins = Object.keys(PROGRAMMES).filter(id => id !== 'custom' || sessionKeys('custom').length);
  return [...new Set([data.activeProgramme, ...mine, ...builtins])]
    .filter(id => id !== addProg && sessionKeys(id).length);
}

// Séries déjà saisies, gardées quand le programme ou la séance type change : exercices du programme avec une
// saisie, puis exercices ajoutés (mesure, rang et rôle compris)
function addTypedBlocks() {
  const typed = sets => (sets || []).some(st => String(st.reps ?? '').trim() !== '' || String(st.weight ?? '').trim() !== '' || String(st.dist ?? '').trim() !== '');
  const kept = [];
  (addProgData().exercises[addCat] || []).forEach(ex => {
    const sets = addSets[ex.id];
    if (typed(sets)) kept.push({ key: 'x_' + uid(), name: ex.name, exId: exIdOf(ex), ...blockFields(ex), ...(storedMeasure(ex) ? { measure: storedMeasure(ex) } : {}), sets });
  });
  addExtras.forEach(x => kept.push({ ...x, sets: addSets[x.key] }));
  return kept;
}
// Remet les séries gardées dans la nouvelle séance : sur le même exercice du programme (même bloc) s'il y est,
// sinon en exercice ajouté
function addRestoreBlocks(kept) {
  const progEx = addProgData().exercises[addCat] || [];
  const taken = {};
  kept.forEach(({ key, sets, ...x }) => {
    const ex = sets?.length ? progEx.find(e => !(e.id in taken) && sameBlock(e, x) && !(addSets[e.id] || []).some(s => String(s.reps ?? '').trim() !== '')) : null;
    if (ex) { addSets[ex.id] = sets; taken[ex.id] = true; return; }
    addExtras.push({ key, ...x });
    addSets[key] = sets?.length ? sets : [{ weight: '', reps: '' }];
  });
}

// Change le programme de la séance passée sans toucher au programme actif.
// Les séries déjà saisies sont gardées : elles deviennent des exercices ajoutés.
function switchAddProg(id) {
  const kept = addTypedBlocks();
  addProg = id;
  addCat  = id === FREE ? FREE : sessionKeys(id)[0] || '';
  initAddSets(addCat);
  addRestoreBlocks(kept);
  haptic();
  render();
}

// Valeurs de la dernière séance de chaque exercice d'une séance type (placeholders, « Reprendre »)
function addPrevFor(cat) {
  const prev = {};
  (addProgData().exercises[cat] || []).forEach(ex => { prev[ex.id] = lastPerf(addProg, cat, ex)?.ex.sets || []; });
  return prev;
}

// Valeurs vides : la dernière séance sert de placeholder (bouton « Reprendre la dernière séance »)
function initAddSets(cat) {
  addSets   = {};
  addPrev   = addPrevFor(cat);
  addExtras = [];
  (addProgData().exercises[cat] || []).forEach(ex => {
    addSets[ex.id] = Array.from({ length: ex.sets }, () => ({ weight: '', reps: '' }));
  });
}

// Série recopiée dans le formulaire (séance modifiée, « Reprendre la dernière séance ») : échauffement, côté
// droit d'un exercice noté par bras, réglage de la machine et technique gardés. withNotes : rir et note de série
// (seulement pour une séance modifiée : la dernière séance ne dit rien de celle d'aujourd'hui)
function addFormSet(s, { withNotes = false } = {}) {
  return { weight: s.weight, reps: s.reps, ...(s.dist ? { dist: s.dist } : {}), ...(s.machine ? { machine: s.machine } : {}),
    ...(isWarmupSet(s) ? { warmup: true } : {}),
    ...(withNotes && cleanRir(s.rir) !== null ? { rir: cleanRir(s.rir) } : {}), ...(withNotes && cleanNote(s.note) ? { note: cleanNote(s.note) } : {}),
    ...techFields(s), ...sideFields(s) };
}

// Séance en cours de modification retirée de l'historique pendant la correction (supprimée sur un autre appareil,
// synchro arrivée entre-temps, js/data/account.js) : la saisie reste, l'écran le dit, et OK demande s'il faut la remettre
function editTargetGone() {
  return !!editSessionId && !(data.history || []).some(h => h.id === editSessionId);
}

function addGoneBanner() {
  return `
      <div class="add-gone" role="status">
        ${icon('exclamationmark.triangle', 18)}
        <span class="add-gone__text"><b>Séance supprimée sur un autre appareil.</b> Tes modifications sont gardées : touche OK pour la remettre.</span>
      </div>`;
}
// Données reçues du compte pendant la saisie (js/features/account-ui.js, renderAfterMerge) : seul le bandeau change,
// posé ou retiré sur place. Jamais de rendu complet ici : un champ en cours de frappe garderait sa valeur, mais le
// rendu fait à sa sortie remplacerait le bouton OK au milieu du toucher (toucher perdu)
function addSessionMerged() {
  const view = document.querySelector('.view.add-session');
  if (!view) return;
  const banner = view.querySelector('.add-gone');
  if (editTargetGone() && !banner) view.querySelector('.add-session-meta')?.insertAdjacentHTML('beforebegin', addGoneBanner());
  else if (!editTargetGone() && banner) banner.remove();
}

function addHasReps() {
  return Object.values(addSets).some(sets => (sets || []).some(s => String(s.reps ?? '').trim() !== ''));
}

// Rangée d'une série : la dernière séance (prev) sert de placeholder. ex : { name, measure? } pour la mesure
// (charge × reps, lest ou aide, durée, cardio : mêmes champs que pendant la séance)
function addSetRow(key, si, s, prev, ex) {
  const m = measureOf(ex), M = MEASURES[m], cardio = m === 'cardio';
  const firstUnit = cardio ? 'km' : m === 'time' ? 'lest' : { charge: unitLbl(), lest: 'lest', aide: 'aide' }[loadKind(ex)];
  const firstVal  = cardio ? (s.dist ? fmtNum(s.dist) : '') : fmtW(s.weight, { plain: true });
  const firstPh   = cardio ? (prev?.dist ? fmtNum(prev.dist) : '—') : (prev?.weight ? fmtW(prev.weight, { plain: true }) : '—');
  return `
      <div class="set-row set-row--active">
        <span class="set-num">S${si + 1}</span>
        <div class="input-group">
          <input type="text" inputmode="decimal" autocomplete="off" class="set-input" placeholder="${firstPh}" aria-label="${cardio ? 'Distance' : 'Charge'} série ${si + 1}"
                 value="${firstVal}" ${cardio ? '' : kgAttr(s.weight)} data-action="${cardio ? 'add-dist' : 'add-weight'}" data-exid="${esc(key)}" data-si="${si}">
          <span class="input-unit">${firstUnit}</span>
        </div>
        <div class="input-group">
          <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="set-input set-input--required" placeholder="${prev ? esc(prev.reps) : '0'}" aria-label="${m === 'reps' ? 'Répétitions' : `Durée en ${M.spoken}`} série ${si + 1}"
                 value="${esc(s.reps)}" data-action="add-reps" data-m="${m}" data-exid="${esc(key)}" data-si="${si}">
          <span class="input-unit">${M.unit}</span>
        </div>
      </div>`;
}

// Bloc d'un exercice : séries, boutons + / − et, pour un exercice ajouté, « Retirer »
function addExerciseBlock(key, name, prev, removable, ex = { name }) {
  const sets = addSets[key] || [];
  return `
      <div class="exercise-block">
        <div class="exercise-header">
          <span class="exercise-name">${esc(name)}</span>
          <div style="display:flex;gap:6px">
            <button class="sets-adj" data-action="add-set-row" data-exid="${esc(key)}" aria-label="Ajouter une série, ${esc(name)}">+</button>
            <button class="sets-adj" data-action="rem-set-row" data-exid="${esc(key)}" aria-label="Retirer une série, ${esc(name)}"
                    ${sets.length <= 1 ? 'disabled' : ''} style="opacity:${sets.length <= 1 ? .3 : 1}">−</button>
            ${removable ? `<button class="sets-adj" data-action="rem-extra-ex" data-exid="${esc(key)}" title="Retirer" aria-label="Retirer l'exercice ${esc(name)}">${icon('xmark', 16)}</button>` : ''}
          </div>
        </div>
        ${sets.map((s, si) => addSetRow(key, si, s, prev[si], ex)).join('')}
      </div>`;
}

function renderAddSession() {
  const exercises = addProgData().exercises[addCat] || [];
  const hasPrev   = !editSessionId && exercises.some(ex => addPrev[ex.id]?.length);

  // Cas courant : séances du programme actif, plus « Autre… » en bout de rangée.
  // Autre programme ou séance libre : une ligne le rappelle au-dessus, avec « Changer ».
  const elsewhere = addProg !== data.activeProgramme;
  const progRow = elsewhere ? `
        <div class="add-prog-row">
          <span class="add-prog-row__name">${addProg === FREE ? 'Séance libre' : `Programme ${esc(progMeta(addProg).name)}`}</span>
          <button class="navbar__text" data-action="add-other">Changer</button>
        </div>` : '';
  const catBtns = sessionKeys(addProg).map(c => {
    const meta     = sessionMeta(c, addProg);
    const isActive = addCat === c;
    return `
      <button class="cat-sel-btn ${isActive ? 'cat-sel-btn--active' : ''}"
              data-action="add-cat" data-cat="${esc(c)}"
              style="${isActive ? `border-color:${meta.color};color:${meta.color};background:color-mix(in srgb, ${meta.color} 10%, transparent)` : ''}">
        ${meta.icon} ${meta.label}
      </button>`;
  }).join('');

  return `
    <div class="view add-session">
      ${navBar({ title: editSessionId ? 'Modifier la séance' : 'Séance passée', large: false,
        left: `<button class="navbar__text" data-action="cancel-add-session">Annuler</button>`,
        right: `<button class="navbar__text navbar__text--bold" data-action="save-past-session" ${addHasReps() ? '' : 'disabled'}>${editSessionId ? 'OK' : 'Ajouter'}</button>` })}
      ${editTargetGone() ? addGoneBanner() : ''}
      <div class="add-session-meta">
        ${progRow}
        ${addProg === FREE ? '' : `<div class="cat-selector">${catBtns}${elsewhere ? '' : `
          <button class="cat-sel-btn cat-sel-btn--other" data-action="add-other" aria-label="Autre programme ou séance libre">Autre…</button>`}</div>`}
        <div class="date-row">
          <label class="date-label" for="addDate">Date de la séance</label>
          <input type="date" id="addDate" class="date-input"
                 value="${addDate}" max="${localISO()}" data-action="add-date">
        </div>
      </div>
      <div class="add-session-content">
        ${hasPrev ? `<button class="btn btn--secondary btn--full add-copy-prev" data-action="add-copy-prev">Reprendre la dernière séance</button>` : ''}
        ${exercises.map(ex => addExerciseBlock(ex.id, addBlockTitle(ex, exercises), addPrev[ex.id] || [], false, ex)).join('')}
        ${addExtras.map(x => addExerciseBlock(x.key, addBlockTitle(x, [...exercises, ...addExtras]), [], true, x)).join('')}
        ${addProg === FREE && !addExtras.length ? `<p class="add-free-hint">Ajoute les exercices faits. Ils comptent dans les progrès, le programme ne change pas.</p>` : ''}
        <button class="session-add-ex-btn" data-action="add-past-ex">
          + Ajouter un exercice
        </button>
        <div class="session-notes-block">
          <div class="session-notes-label">Notes</div>
          <textarea class="session-notes-input" data-action="add-notes-input" maxlength="${SESSION_NOTES_MAX}"
                    placeholder="Comment s'est passée la séance ? (facultatif)">${esc(addNotes)}</textarea>
        </div>
      </div>
    </div>`;
}

// Date valide et passée, reps entre 1 et 100, charge vide ou entre 0 et 1000 ; sinon le champ fautif est signalé
function addSessionInputsValid(dateEl) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(addDate || '') || addDate > localISO()) {
    flagInvalid(dateEl, 'Choisis une date');
    return false;
  }
  const bad = [...document.querySelectorAll('[data-action="add-reps"], [data-action="add-weight"], [data-action="add-dist"]')].find(inp => {
    const v = inp.value.trim();
    if (inp.dataset.action === 'add-weight') return !weightOk(v);
    if (inp.dataset.action === 'add-dist') return !distOk(v);
    return v !== '' && num(v, 1, (MEASURES[inp.dataset.m] || MEASURES.reps).max, true) === null;
  });
  if (bad) {
    const a = bad.dataset.action;
    flagInvalid(bad, a === 'add-reps' ? (MEASURES[bad.dataset.m] || MEASURES.reps).msg : a === 'add-dist' ? distMsg() : weightMsg());
    return false;
  }
  return true;
}

// Titre d'un bloc de la séance passée : « Extension quadriceps (2e) », rôle en clair (« · Pré-fatigue », js/data/blocks.js)
function addBlockTitle(ex, xs) {
  return `${blockName(ex, xs)}${blockRole(ex) ? ` · ${blockRoleLabel(ex)}` : ''}`;
}

// Exercices saisis (séries avec des reps) : ceux du programme dans leur ordre, puis les ajouts. Bloc du même exercice
// (js/data/blocks.js) : le suivi commun, son rang, et son rôle (séries marquées)
function pastSessionExercises() {
  // warmup, rir et note de série : gardés tels quels d'une séance modifiée (le formulaire ne les saisit pas)
  const clean = sets => (sets || []).filter(s => String(s.reps ?? '').trim() !== '')
    .map(s => ({ weight: s.weight, reps: String(parseInt(s.reps)), ...(s.dist ? { dist: s.dist } : {}), ...(s.machine ? { machine: s.machine } : {}),
      ...(isWarmupSet(s) ? { warmup: true } : {}), ...(cleanRir(s.rir) !== null ? { rir: cleanRir(s.rir) } : {}), ...(cleanNote(s.note) ? { note: cleanNote(s.note) } : {}), ...techFields(s), ...sideFields(s) }));
  // Bloc sans rôle : séries laissées telles quelles (setBlockRole sans rôle retirerait les échauffements notés)
  const withRole = (e, role) => role ? setBlockRole(e, role) : e;
  const exercises = (addProgData().exercises[addCat] || [])
    .map(ex => {
      const sets = clean(addSets[ex.id]);
      return sets.length ? withRole({ exId: exIdOf(ex), name: ex.name, ...blockFields(ex), ...(storedMeasure(ex) ? { measure: storedMeasure(ex) } : {}), sets }, blockRole(ex)) : null;
    })
    .filter(Boolean);
  addExtras.forEach(x => {
    const { key, name, exId, measure } = x;
    const sets = clean(addSets[key]);
    const m = storedMeasure({ name, measure });
    if (sets.length) exercises.push(withRole({ exId: exId || resolveExId(addProg, addCat, name), name, ...blockFields(x), ...(m ? { measure: m } : {}), sets }, blockRole(x)));
  });
  return exercises;
}

// Ajoute la séance passée à l'historique, ou remplace la séance modifiée. Renvoie la séance enregistrée, ou null si la
// séance modifiée n'est plus dans l'historique (supprimée ailleurs pendant la correction) : rien n'est alors touché, ni
// historique ni délai de récupération, et la saisie reste. revive : elle est remise sous son identifiant, avec la saisie
// (choix « Remettre » quand elle n'est plus dans Supprimés récemment)
function storePastSession(exercises, { revive = false } = {}) {
  const pData = addProgData();
  const [y, m, d] = addDate.split('-').map(Number);
  // Midi, mais jamais après maintenant : une séance saisie le matin pour aujourd'hui n'est pas dans le futur
  // (sinon elle passe devant les séances suivantes et la récupération part de midi)
  const timestamp = Math.min(new Date(y, m - 1, d, 12, 0, 0).getTime(), addDate === localISO() ? Date.now() : Infinity);
  let savedDate = timestamp;

  if (!data.history) data.history = [];
  let entry = null, old = null;
  if (editSessionId) {
    let idx = data.history.findIndex(h => h.id === editSessionId);
    if (idx === -1 && revive) {
      // Remise sous son identifiant depuis la copie prise à l'ouverture (tous ses champs, dont hidden : une séance
      // masquée aux abonnés le reste), puis corrigée comme d'habitude. Sans copie (brouillon d'une version d'avant) :
      // seulement les champs du formulaire
      const base = editOrig?.id === editSessionId ? JSON.parse(JSON.stringify(editOrig))
        : { id: editSessionId, programme: addProg, category: addCat, date: timestamp, notes: '', exercises: [] };
      data.history.push(base);
      idx = data.history.length - 1;
    }
    if (idx === -1) return null;
    {   // séance modifiée : remplacée en gardant ses champs
      old = data.history[idx];
      // Superset, tempo, prise et note de la séance d'origine : repris par exercice (exId, sinon nom)
      const was = e => (old.exercises || []).find(o => (o.exId && o.exId === e.exId && occOf(o) === occOf(e))) || (old.exercises || []).find(o => normName(o.name) === normName(e.name));
      exercises.forEach(e => {
        const o = was(e);
        if (ssId(o)) e.ss = o.ss;
        if (o?.tempo && !e.tempo) e.tempo = o.tempo;
        if (cleanGrip(o?.grip) && !e.grip) e.grip = cleanGrip(o.grip);   // js/data/grips.js
        if (cleanNote(o?.note) && !e.note) e.note = cleanNote(o.note);   // note d'exercice (js/data/notes.js)
        // Premier bras (sinon les côtés s'inversent dans l'historique) et charge prescrite par le coach (l'écart reste visible)
        if (o?.sideFirst === 'droit' && !e.sideFirst && e.sets.some(hasSide2)) e.sideFirst = 'droit';
        if (o?.presc && !e.presc) e.presc = o.presc;
      });
      ssNormalize(ssGather(exercises));
      // Même jour : on garde l'heure d'origine
      savedDate = localISO(old.date) === addDate ? old.date : timestamp;
      entry = data.history[idx] = { ...old, programme: addProg, category: addCat, date: savedDate,
        // Note d'avant non retouchée : gardée entière, même plus longue que la limite de saisie d'aujourd'hui
        notes: addNotes.trim() === String(old.notes ?? '').trim() ? (old.notes ?? '').trim()
          : hasVisible(addNotes) ? clipEdit(addNotes.trim(), old.notes, SESSION_NOTES_MAX).trim() : '', exercises };
    }
  } else {
    entry = { id: uid(), programme: addProg, category: addCat, date: timestamp, notes: hasVisible(addNotes) ? clipText(addNotes.trim(), SESSION_NOTES_MAX).trim() : '', exercises };
    data.history.push(entry);
    addNotes = '';
  }
  // Séance passée minuit redatée à un autre jour : sa fin (endedAt) ne vaut plus, elle redevient datée de sa fin
  if (old && entry && entry.endedAt !== undefined && entry.date !== old.date) delete entry.endedAt;
  if (entry) savedDate = entryEnd(entry);   // récupération depuis la fin (séance passée minuit gardée au même jour)
  data.history.sort((a, b) => b.date - a.date);
  editSessionId = null;
  editOrig = null;
  // Records notés (js/data/records.js) : ceux de cette séance, puis ceux des séances d'après, qui ont pu
  // en gagner ou en perdre (à l'ancienne place aussi, si la séance a changé de date ou de séance type)
  if (entry) {
    entry.records = sessionRecords(entry, data.history);
    renoteRecords(entry);
    if (old) renoteRecords(old);
  }

  // Séance modifiée qui fixait le délai (redatée, autre séance type ou programme) : il recule à la séance d'avant
  if (old && entryProg(old) !== FREE) releaseTimer(old);
  // Séance libre : aucun programme, donc aucun délai de récupération
  if (addProg === FREE) return entry;
  // Le délai de récupération ne bouge que si cette séance est plus récente
  if (!data.programmes[addProg]) data.programmes[addProg] = pData;
  const timers = data.programmes[addProg].timers;
  if (savedDate > (timers[addCat] || 0)) timers[addCat] = savedDate;
  return entry;
}

// Séance modifiée supprimée ailleurs pendant la correction : remettre (avec la saisie) ou abandonner, au choix. Jamais
// recréée en douce (la suppression de l'autre appareil était voulue), jamais perdue en silence (la saisie reste tant
// qu'aucun choix n'est fait). Renvoie 'restore', 'discard' ou null (alerte fermée)
async function askReviveEdited() {
  return dialog({ type: 'alert', title: 'Séance supprimée',
    message: 'Cette séance a été supprimée sur un autre appareil. La remettre avec tes modifications ?', actions: [
      { label: 'Abandonner', value: 'discard', style: 'destructive' },
      { label: 'Remettre', value: 'restore', style: 'preferred' },
    ] });
}

// Exercice choisi dans la feuille d'ajout : il rejoint les ajouts de la séance passée
function addPastExercise(name, sets) {
  const key = 'x_' + uid();
  // Déjà dans la séance : un bloc de plus du même exercice (suivi commun, rang suivant : js/data/blocks.js)
  const xs = [...(addProgData().exercises[addCat] || []), ...addExtras];
  const same = xs.find(e => sameExerciseName(e.name, name));
  const occ = same ? nextOcc(xs, same) : 1;
  addExtras.push({ key, name: same ? same.name : name, exId: same ? exIdOf(same) || null : null, ...(occ > 1 ? { occ } : {}) });
  addSets[key] = Array.from({ length: sets }, () => ({ weight: '', reps: '' }));
  closeSessSheets();
  haptic();
  render();
  setTimeout(() => {
    const blocks = document.querySelectorAll('.exercise-block');
    blocks[blocks.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 100);
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'go-add-session': async () => {
    if (!(await accessGate())) return;   // mode lecture seule : l'abonnement est proposé
    addProg       = data.activeProgramme;
    addProgFresh  = null;
    addCat        = firstSession();
    addDate       = localISO();
    editSessionId = null;
    editOrig = null;
    addNotes      = '';
    initAddSets(addCat);
    navigate('add-session');
  },
  'edit-session': async (e, el) => {
    const session = (data.history || []).find(h => h.id === el.dataset.id);
    if (!session) return;
    if (!(await accessGate())) return;   // mode lecture seule : l'abonnement est proposé
    editSessionId = session.id;
    editOrig = JSON.parse(JSON.stringify(session));
    addProg = entryProg(session);
    addCat  = session.category;
    addDate = localISO(session.date);
    initAddSets(addCat);
    const taken = {};
    session.exercises.forEach(ex => {
      // Même bloc du programme (même exercice, même rang : js/data/blocks.js), une seule fois
      const exData = (addProgData().exercises[addCat] || []).find(e => sameBlock(e, ex) && !(e.id in taken));
      // Réglage de la machine noté au chrono : gardé (la durée modifiée à la main reprend le pas, setMinutes)
      const sets   = ex.sets.map(s => addFormSet(s, { withNotes: true }));
      if (exData) { addSets[exData.id] = sets; taken[exData.id] = true; return; }
      const key = 'x_' + uid();
      addExtras.push({ key, name: ex.name, exId: ex.exId || null, ...blockFields(ex), ...(ex.measure ? { measure: ex.measure } : {}) });
      addSets[key] = sets.length ? sets : [{ weight: '', reps: '' }];
    });
    addNotes = session.notes || '';
    navigate('add-session');
  },
  'cancel-add-session': async () => {
    if (addDirty()) {
      const choice = await dialog({ type: 'sheet', actions: [
        { label: 'Ignorer les modifications', value: 'discard', style: 'destructive' },
        { label: 'Continuer la modification', style: 'cancel' },
      ] });
      if (choice !== 'discard') return;
    }
    addSnapshot = null;
    goBack();
  },
  'add-cat': (e, el) => {
    if (el.dataset.cat === addCat) return;
    // Séries déjà tapées gardées (même exercice dans la nouvelle séance type, sinon exercice ajouté)
    const kept = addTypedBlocks();
    addCat = el.dataset.cat;
    initAddSets(addCat);
    addRestoreBlocks(kept);
    render();
  },
  'add-other': async () => {
    const choices = addProgChoices();
    const choice = await dialog({ type: 'sheet', title: 'Séance passée',
      message: 'Séance d\'un autre programme ou hors programme. Le programme actif ne change pas.', actions: [
        ...(addProg !== FREE ? [{ label: 'Séance libre', value: FREE, style: 'preferred' }] : []),
        ...choices.map(id => ({ label: id === data.activeProgramme ? `${progMeta(id).name} (actuel)` : progMeta(id).name, value: id })),
        { label: 'Annuler', style: 'cancel' },
      ] });
    if (choice) switchAddProg(choice);
  },
  'add-copy-prev': () => {
    Object.entries(addPrev).forEach(([id, prev]) => {
      if (!prev.length) return;
      addSets[id] = prev.map(s => addFormSet(s));
    });
    render();
  },
  'add-date': (e, el) => { addDate = el.value; },
  'add-set-row': (e, el) => {
    const exid = el.dataset.exid;
    if (!addSets[exid]) addSets[exid] = [];
    addSets[exid].push({ weight: '', reps: '' });
    render();
  },
  'rem-extra-ex': (e, el) => {
    const exid = el.dataset.exid;
    addExtras = addExtras.filter(x => x.key !== exid);
    delete addSets[exid];
    render();
  },
  'rem-set-row': (e, el) => {
    const exid = el.dataset.exid;
    if (addSets[exid]?.length > 1) addSets[exid].pop();
    render();
  },
  'save-past-session': async () => {
    // Double toucher sur OK pendant la vérification de l'accès : un seul enregistrement (le second créerait une séance
    // de plus, la modification étant déjà faite)
    if (pastSaving) return;
    pastSaving = true;
    let allowed;
    try { allowed = await accessGate(); } finally { pastSaving = false; }
    if (!allowed || currentView() !== 'add-session') return;   // mode lecture seule : la saisie reste, rien n'est supprimé
    const dateEl = $('#addDate');
    if (dateEl) addDate = dateEl.value;
    const notesEl = $('.session-notes-input');
    if (notesEl) addNotes = notesEl.value;
    if (!addSessionInputsValid(dateEl)) return;

    const exercises = pastSessionExercises();
    if (!exercises.length) { showToast('Ajoute un exercice avec charge et reps'); return; }

    const wasEdit = !!editSessionId;
    let revived = false;
    if (editTargetGone()) {
      const choice = await askReviveEdited();
      if (currentView() !== 'add-session') return;
      if (choice === 'discard') {
        addSnapshot = null;   // pas de « Ignorer les modifications ? » : le choix vient d'être fait
        editSessionId = null;
        editOrig = null;
        goBack();
        showToast('Modifications abandonnées');
        return;
      }
      if (choice !== 'restore') return;   // alerte fermée : la saisie reste à l'écran
      // Remise depuis Supprimés récemment (superset, tempo, prise et notes d'origine gardés), puis corrigée comme
      // d'habitude ; plus dans la corbeille : remise sous son identifiant avec la saisie (storePastSession, revive)
      if (editTargetGone()) restoreFromTrash(editSessionId);
      revived = true;
    }
    if (!storePastSession(exercises, { revive: revived })) {
      // Garde-fou : jamais de « Séance modifiée » pour une séance qui n'a pas été enregistrée
      showToast('Séance introuvable : modifications gardées', { error: true });
      render();
      return;
    }
    recomputePRFromHistory();
    save();
    showToast(revived ? 'Séance remise avec tes modifications' : wasEdit ? 'Séance modifiée' : 'Séance ajoutée');
    histFilter = 'all';   // une séance d'un autre programme ou libre resterait masquée par le filtre
    routeTo('history');
  },
  // Même feuille de recherche que la séance en cours ; un exercice déjà saisi peut revenir (un bloc de plus,
  // js/data/blocks.js), il est signalé « Déjà dans la séance »
  'add-past-ex': () => {
    const names = [...(addProgData().exercises[addCat] || []).map(ex => ex.name), ...addExtras.map(x => x.name)];
    openAddExSheet({ target: 'past', exclude: [], has: names, onPick: addPastExercise });
  },
});
