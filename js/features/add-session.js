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

const ADD_DRAFT_KEY = 'ppl_add_draft';
let addSnapshot = null;
function addState() {
  return JSON.stringify({ addCat, addDate, addSets, addExtras, addNotes, addProg, editSessionId });
}
function addDirty() { return addSnapshot !== null && addState() !== addSnapshot; }

// Crochets de l'écran (routeur) : ouvert par la navigation, on mémorise l'état de départ
// pour savoir s'il a été modifié ; quitté, le brouillon n'a plus lieu d'être
function addSessionEnter(dir) {
  if (dir === 'push' || dir === 'up') addSnapshot = addState();
}
function addSessionLeave() {
  addSnapshot = null;
  try { sessionStorage.removeItem(ADD_DRAFT_KEY); } catch {}
}

// Les saisies sont gardées dans sessionStorage tant que l'écran est ouvert
document.addEventListener('input', () => {
  if (currentView() !== 'add-session') return;
  try { sessionStorage.setItem(ADD_DRAFT_KEY, addState()); } catch {}
});

function restoreAddDraft() {
  try {
    const raw = sessionStorage.getItem(ADD_DRAFT_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || typeof d.addSets !== 'object') return false;
    ({ addCat, addDate, addSets, addExtras, addNotes, addProg } = d);
    editSessionId = d.editSessionId || null;
    addExtras = Array.isArray(addExtras) ? addExtras : [];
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

// Change le programme de la séance passée sans toucher au programme actif.
// Les séries déjà saisies sont gardées : elles deviennent des exercices ajoutés.
function switchAddProg(id) {
  const kept = [];
  (addProgData().exercises[addCat] || []).forEach(ex => {
    const sets = addSets[ex.id] || [];
    if (sets.some(st => String(st.reps ?? '').trim() !== '' || String(st.weight ?? '').trim() !== '')) {
      kept.push({ key: 'x_' + uid(), name: ex.name, exId: exIdOf(ex), ...blockFields(ex), sets });
    }
  });
  addExtras.forEach(x => kept.push({ ...x, sets: addSets[x.key] }));
  addProg = id;
  addCat  = id === FREE ? FREE : sessionKeys(id)[0] || '';
  initAddSets(addCat);
  kept.forEach(({ key, sets, ...x }) => { addExtras.push({ key, ...x }); addSets[key] = sets; });
  haptic();
  render();
}

// Valeurs vides : la dernière séance sert de placeholder (bouton « Reprendre la dernière séance »)
function initAddSets(cat) {
  addSets   = {};
  addPrev   = {};
  addExtras = [];
  (addProgData().exercises[cat] || []).forEach(ex => {
    const prevSets = lastPerf(addProg, cat, ex)?.ex.sets || [];
    addPrev[ex.id] = prevSets;
    addSets[ex.id] = Array.from({ length: ex.sets }, () => ({ weight: '', reps: '' }));
  });
}

function addHasReps() {
  return Object.values(addSets).some(sets => (sets || []).some(s => String(s.reps ?? '').trim() !== ''));
}

// Rangée d'une série : la dernière séance (prev) sert de placeholder. ex : { name, measure? } pour la mesure
// (charge × reps, lest ou aide, durée, cardio : mêmes champs que pendant la séance)
function addSetRow(key, si, s, prev, ex) {
  const m = measureOf(ex), M = MEASURES[m], cardio = m === 'cardio';
  const firstUnit = cardio ? 'km' : m === 'time' ? t('swa.unitLest') : { charge: unitLbl(), lest: t('swa.unitLest'), aide: t('swa.unitAide') }[loadKind(ex)];
  const firstVal  = cardio ? (s.dist ? fmtNum(s.dist) : '') : fmtW(s.weight, { plain: true });
  const firstPh   = cardio ? (prev?.dist ? fmtNum(prev.dist) : '—') : (prev?.weight ? fmtW(prev.weight, { plain: true }) : '—');
  return `
      <div class="set-row set-row--active">
        <span class="set-num">S${si + 1}</span>
        <div class="input-group">
          <input type="text" inputmode="decimal" autocomplete="off" class="set-input" placeholder="${firstPh}" aria-label="${t(cardio ? 'session.addDistAria' : 'session.addWeightAria', { n: String(si + 1) })}"
                 value="${firstVal}" data-action="${cardio ? 'add-dist' : 'add-weight'}" data-exid="${esc(key)}" data-si="${si}">
          <span class="input-unit">${firstUnit}</span>
        </div>
        <div class="input-group">
          <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="set-input set-input--required" placeholder="${prev ? esc(prev.reps) : '0'}" aria-label="${m === 'reps' ? t('session.addRepsAria', { n: String(si + 1) }) : t('session.addTimeAria', { unit: M.spoken, n: String(si + 1) })}"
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
            <button class="sets-adj" data-action="add-set-row" data-exid="${esc(key)}" aria-label="${t('session.addSetAria', { name: esc(name) })}">+</button>
            <button class="sets-adj" data-action="rem-set-row" data-exid="${esc(key)}" aria-label="${t('session.remSetAria', { name: esc(name) })}"
                    ${sets.length <= 1 ? 'disabled' : ''} style="opacity:${sets.length <= 1 ? .3 : 1}">−</button>
            ${removable ? `<button class="sets-adj" data-action="rem-extra-ex" data-exid="${esc(key)}" title="${t('session.remove')}" aria-label="${t('session.remExerciseAria', { name: esc(name) })}">${icon('xmark', 16)}</button>` : ''}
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
          <span class="add-prog-row__name">${addProg === FREE ? t('session.freeSession') : t('session.programName', { name: esc(progNameShown(addProg)) })}</span>
          <button class="navbar__text" data-action="add-other">${t('session.change')}</button>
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
      ${navBar({ title: editSessionId ? t('session.csEditTitle') : t('session.pastTitle'), large: false,
        left: `<button class="navbar__text" data-action="cancel-add-session">${t('common.cancel')}</button>`,
        right: `<button class="navbar__text navbar__text--bold" data-action="save-past-session" ${addHasReps() ? '' : 'disabled'}>${editSessionId ? t('common.ok') : t('session.add')}</button>` })}
      <div class="add-session-meta">
        ${progRow}
        ${addProg === FREE ? '' : `<div class="cat-selector">${catBtns}${elsewhere ? '' : `
          <button class="cat-sel-btn cat-sel-btn--other" data-action="add-other" aria-label="${t('session.otherProgAria')}">${t('session.other')}</button>`}</div>`}
        <div class="date-row">
          <label class="date-label" for="addDate">${t('session.pastDate')}</label>
          <input type="date" id="addDate" class="date-input"
                 value="${addDate}" max="${localISO()}" data-action="add-date">
        </div>
      </div>
      <div class="add-session-content">
        ${hasPrev ? `<button class="btn btn--secondary btn--full add-copy-prev" data-action="add-copy-prev">${t('session.copyLast')}</button>` : ''}
        ${exercises.map(ex => addExerciseBlock(ex.id, addBlockTitle(ex, exercises), addPrev[ex.id] || [], false, ex)).join('')}
        ${addExtras.map(x => addExerciseBlock(x.key, addBlockTitle(x, [...exercises, ...addExtras]), [], true, x)).join('')}
        ${addProg === FREE && !addExtras.length ? `<p class="add-free-hint">${t('session.pastFreeHint')}</p>` : ''}
        <button class="session-add-ex-btn" data-action="add-past-ex">
          ${t('session.addExercisePlus')}
        </button>
        <div class="session-notes-block">
          <div class="session-notes-label">${t('session.notes')}</div>
          <textarea class="session-notes-input" data-action="add-notes-input" maxlength="${SESSION_NOTES_MAX}"
                    placeholder="${t('session.pastNotesPh')}">${esc(addNotes)}</textarea>
        </div>
      </div>
    </div>`;
}

// Date valide et passée, reps entre 1 et 100, charge vide ou entre 0 et 1000 ; sinon le champ fautif est signalé
function addSessionInputsValid(dateEl) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(addDate || '') || addDate > localISO()) {
    flagInvalid(dateEl, t('session.pickDate'));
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
  return `${blockNameShown(ex, xs)}${blockRole(ex) ? ` · ${blockRoleLabel(ex)}` : ''}`;
}

// Exercices saisis (séries avec des reps) : ceux du programme dans leur ordre, puis les ajouts. Bloc du même exercice
// (js/data/blocks.js) : le suivi commun, son rang, et son rôle (séries marquées)
function pastSessionExercises() {
  // warmup, rir et note de série : gardés tels quels d'une séance modifiée (le formulaire ne les saisit pas)
  const clean = sets => (sets || []).filter(s => String(s.reps ?? '').trim() !== '')
    .map(s => ({ weight: s.weight, reps: String(parseInt(s.reps)), ...(s.dist ? { dist: s.dist } : {}), ...(s.machine ? { machine: s.machine } : {}),
      ...(isWarmupSet(s) ? { warmup: true } : {}), ...(cleanRir(s.rir) !== null ? { rir: cleanRir(s.rir) } : {}), ...(cleanNote(s.note) ? { note: cleanNote(s.note) } : {}), ...techFields(s), ...sideFields(s) }));
  const exercises = (addProgData().exercises[addCat] || [])
    .map(ex => {
      const sets = clean(addSets[ex.id]);
      return sets.length ? setBlockRole({ exId: exIdOf(ex), name: ex.name, ...blockFields(ex), ...(storedMeasure(ex) ? { measure: storedMeasure(ex) } : {}), sets }, blockRole(ex)) : null;
    })
    .filter(Boolean);
  addExtras.forEach(x => {
    const { key, name, exId, measure } = x;
    const sets = clean(addSets[key]);
    const m = storedMeasure({ name, measure });
    if (sets.length) exercises.push(setBlockRole({ exId: exId || resolveExId(addProg, addCat, name), name, ...blockFields(x), ...(m ? { measure: m } : {}), sets }, blockRole(x)));
  });
  return exercises;
}

// Ajoute la séance passée à l'historique, ou remplace la séance modifiée
function storePastSession(exercises) {
  const pData = addProgData();
  const [y, m, d] = addDate.split('-').map(Number);
  const timestamp = new Date(y, m - 1, d, 12, 0, 0).getTime();
  let savedDate = timestamp;

  if (!data.history) data.history = [];
  let entry = null, old = null;
  if (editSessionId) {
    const idx = data.history.findIndex(h => h.id === editSessionId);
    if (idx !== -1) {
      old = data.history[idx];
      // Superset, tempo, prise et note de la séance d'origine : repris par exercice (exId, sinon nom)
      const was = e => (old.exercises || []).find(o => (o.exId && o.exId === e.exId && occOf(o) === occOf(e))) || (old.exercises || []).find(o => normName(o.name) === normName(e.name));
      exercises.forEach(e => {
        const o = was(e);
        if (ssId(o)) e.ss = o.ss;
        if (o?.tempo && !e.tempo) e.tempo = o.tempo;
        if (cleanGrip(o?.grip) && !e.grip) e.grip = cleanGrip(o.grip);   // js/data/grips.js
        if (cleanNote(o?.note) && !e.note) e.note = cleanNote(o.note);   // note d'exercice (js/data/notes.js)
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
  data.history.sort((a, b) => b.date - a.date);
  editSessionId = null;
  // Records notés (js/data/records.js) : ceux de cette séance, puis ceux des séances d'après, qui ont pu
  // en gagner ou en perdre (à l'ancienne place aussi, si la séance a changé de date ou de séance type)
  if (entry) {
    entry.records = sessionRecords(entry, data.history);
    renoteRecords(entry);
    if (old) renoteRecords(old);
  }

  // Séance libre : aucun programme, donc aucun délai de récupération
  if (addProg === FREE) return;
  // Le délai de récupération ne bouge que si cette séance est plus récente
  if (!data.programmes[addProg]) data.programmes[addProg] = pData;
  const timers = data.programmes[addProg].timers;
  if (savedDate > (timers[addCat] || 0)) timers[addCat] = savedDate;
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
    addNotes      = '';
    initAddSets(addCat);
    navigate('add-session');
  },
  'edit-session': async (e, el) => {
    const session = (data.history || []).find(h => h.id === el.dataset.id);
    if (!session) return;
    if (!(await accessGate())) return;   // mode lecture seule : l'abonnement est proposé
    editSessionId = session.id;
    addProg = entryProg(session);
    addCat  = session.category;
    addDate = localISO(session.date);
    initAddSets(addCat);
    const taken = {};
    session.exercises.forEach(ex => {
      // Même bloc du programme (même exercice, même rang : js/data/blocks.js), une seule fois
      const exData = (addProgData().exercises[addCat] || []).find(e => sameBlock(e, ex) && !(e.id in taken));
      // Réglage de la machine noté au chrono : gardé (la durée modifiée à la main reprend le pas, setMinutes)
      const sets   = ex.sets.map(s => ({ weight: s.weight, reps: s.reps, ...(s.dist ? { dist: s.dist } : {}), ...(s.machine ? { machine: s.machine } : {}),
        ...(isWarmupSet(s) ? { warmup: true } : {}), ...(cleanRir(s.rir) !== null ? { rir: cleanRir(s.rir) } : {}), ...(cleanNote(s.note) ? { note: cleanNote(s.note) } : {}), ...techFields(s), ...sideFields(s) }));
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
        { label: t('session.discardChanges'), value: 'discard', style: 'destructive' },
        { label: t('session.keepEditing'), style: 'cancel' },
      ] });
      if (choice !== 'discard') return;
    }
    addSnapshot = null;
    goBack();
  },
  'add-cat': (e, el) => {
    addCat = el.dataset.cat;
    const extras = addExtras.map(x => ({ ...x, sets: addSets[x.key] }));
    initAddSets(addCat);
    extras.forEach(({ key, name, exId, sets }) => { addExtras.push({ key, name, exId }); addSets[key] = sets; });
    render();
  },
  'add-other': async () => {
    const choices = addProgChoices();
    const choice = await dialog({ type: 'sheet', title: t('session.pastTitle'),
      message: t('session.pastOtherMsg'), actions: [
        ...(addProg !== FREE ? [{ label: t('session.freeSession'), value: FREE, style: 'preferred' }] : []),
        ...choices.map(id => ({ label: id === data.activeProgramme ? t('session.progCurrent', { name: progNameShown(id) }) : progNameShown(id), value: id })),
        { label: t('common.cancel'), style: 'cancel' },
      ] });
    if (choice) switchAddProg(choice);
  },
  'add-copy-prev': () => {
    Object.entries(addPrev).forEach(([id, prev]) => {
      if (!prev.length) return;
      addSets[id] = prev.map(s => ({ weight: s.weight, reps: s.reps, ...(s.dist ? { dist: s.dist } : {}) }));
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
    if (!(await accessGate())) return;   // mode lecture seule : la saisie reste, rien n'est supprimé
    const dateEl = $('#addDate');
    if (dateEl) addDate = dateEl.value;
    const notesEl = $('.session-notes-input');
    if (notesEl) addNotes = notesEl.value;
    if (!addSessionInputsValid(dateEl)) return;

    const exercises = pastSessionExercises();
    if (!exercises.length) { showToast(t('session.pastNeedEx')); return; }

    const wasEdit = !!editSessionId;
    storePastSession(exercises);
    recomputePRFromHistory();
    save();
    showToast(wasEdit ? t('session.csEdited') : t('session.pastAdded'));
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
