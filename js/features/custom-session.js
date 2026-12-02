// ═══════════════════════════════════════════════════════════
//  Séance perso : nom, description (plus de choix de couleur : la couleur de séance ne colore plus rien,
//  direction « sobre », une seule teinte d'action ; celle d'une séance existante est gardée telle quelle)
// ═══════════════════════════════════════════════════════════
'use strict';

let csEditId    = null;   // séance modifiée, null pour une nouvelle séance
let csColor     = '#FF9500';   // gardée dans les données (anciennes versions, export), jamais choisie
let csProg      = 'custom';   // programme modifiable visé par l'écran Séance perso
// Séance Perso : nom, description
function renderCsEdit() {
  const isEdit   = csEditId !== null;
  const existing = isEdit ? (userSessions(csProg)?.[csEditId] || {}) : {};
  return `
    <div class="view cs-edit view--grouped">
      ${navBar({ title: isEdit ? t('session.csEditTitle') : t('session.csNewTitle'),
          left: `<button class="navbar__text" data-action="close-cs-modal">${t('common.cancel')}</button>`,
          right: `<button class="navbar__text navbar__text--bold" data-action="save-cs-modal">${t('common.ok')}</button>` })}
      <div class="scr">
        <div class="group-title">${t('session.csName')}</div>
        <div class="group">
          <div class="cell cell--field"><input type="text" id="csName" class="field" value="${esc(existing.label)}" maxlength="${SESSION_LABEL_MAX}"
               placeholder="${t('session.csNamePh')}" autocomplete="off" aria-label="${t('session.csNameAria')}"></div>
          <div class="cell cell--field"><input type="text" id="csDesc" class="field" value="${esc(existing.desc)}" maxlength="${SESSION_DESC_MAX}"
               placeholder="${t('session.csDescPh')}" autocomplete="off" aria-label="${t('session.csDescAria')}"></div>
        </div>
        ${isEdit ? `
        <div class="group group--gap">
          <button class="cell cell--destructive" data-action="delete-custom-session">${t('session.csDelete')}</button>
        </div>` : ''}
      </div>
    </div>`;
}

// Écran « Nouvelle séance » du programme actif (ou de Perso pour un programme intégré)
function openNewSession() {
  csProg = isUserProg(progFocusId()) ? progFocusId() : 'custom';
  csEditId = null; csColor = '#FF9500';
  navigate('cs-edit');
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'add-custom-session': openNewSession,
  'edit-custom-session': (e, el) => {
    const id = el.dataset.id;
    csProg = isUserProg(progFocusId()) ? progFocusId() : 'custom';
    const cs = userSessions(csProg)?.[id] || {};
    csEditId = id; csColor = cs.color || '#FF9500';
    navigate('cs-edit');
  },
  'close-cs-modal': () => {
    csEditId = null; goBack();
  },
  'save-cs-modal': () => {
    const id = csEditId || newSessionId();
    const store = userSessions(csProg);
    if (!store) return;
    const prev = store[id];
    // Seul ce qui a été modifié est borné (maxlength, et clipText pour un collage) : un nom ou une description d'avant,
    // plus long que la limite d'aujourd'hui, reste entier quand on ne change que la couleur. Invisible seul : pas un nom
    const kept = (v, old, max) => (v === String(old ?? '').trim() ? v : clipEdit(v, old, max).trim());   // retouché : borné, jamais sous l'ancien
    const name = kept($('#csName')?.value.trim() ?? '', prev?.label, SESSION_LABEL_MAX);
    const desc = kept($('#csDesc')?.value.trim() || '', prev?.desc, SESSION_DESC_MAX);
    if (!name || !hasVisible(name)) { flagInvalid($('#csName'), t('session.csNeedName')); return; }
    // L'icône n'est plus choisie ni affichée : celle d'une séance existante est gardée telle quelle
    store[id] = { label: name, icon: prev?.icon || '', desc, color: csColor };

    // Emplacements exercices / chrono / récupération
    const pd = data.programmes[csProg] ||= { exercises: {}, timers: {}, cooldowns: {} };
    pd.exercises ||= {}; pd.timers ||= {}; pd.cooldowns ||= {};
    if (!pd.exercises[id])  pd.exercises[id]  = [];
    if (!pd.timers[id])     pd.timers[id]     = null;
    if (pd.cooldowns[id] == null) pd.cooldowns[id] = 72;

    const wasEdit = csEditId !== null;
    csEditId = null;
    if (!addCat || !sessionKeys().includes(addCat)) addCat = firstSession();

    save();
    showToast(wasEdit ? t('session.csEdited') : t('session.csCreated'));
    if (wasEdit) { goBack(); return; }
    // Nouvelle séance : on enchaîne sur ses exercices, Bibliothèque ouverte en mode choix. L'écran du nom est
    // remplacé, le retour ramène donc à la liste des séances.
    editorEditing = false;
    navigate(makeRoute('editor', id), { replace: true });
    setTimeout(() => { if (currentRoute() === makeRoute('editor', id)) openLibPick(id); }, 380);
  },
  'delete-custom-session': async (e, el) => {
    // Depuis l'écran de la séance (data-id) ou depuis « Nom et description » (csEditId)
    if (el.dataset.id) { csEditId = el.dataset.id; csProg = isUserProg(progFocusId()) ? progFocusId() : 'custom'; }
    const id = csEditId, pid = csProg;
    const running = activeSession && activeSession.programme === pid && activeSession.category === id;
    if (running && !(await confirmSheet(t('session.csRunningTitle'), t('session.csRunningMsg'), t('common.delete')))) return;
    const n = (data.history || []).filter(h => h.category === id && h.programme === pid).length;
    const msg = n ? t('session.csDeleteHistory', { n })
                  : t('session.csDeleteExercises');
    if (!(await confirmSheet(t('session.csDeleteTitle'), msg, t('common.delete')))) return;
    if (running) endSession();
    const store = userSessions(pid);
    if (id && store) {
      delete store[id];
      const pd = data.programmes[pid];
      if (pd) {
        delete pd.exercises?.[id];
        delete pd.timers?.[id];
        delete pd.cooldowns?.[id];
      }
      data.history = (data.history || []).filter(h => !(h.category === id && h.programme === pid));
    }
    csEditId = null;
    addCat   = firstSession();
    save();
    routeTo('programmes');
  },
});
