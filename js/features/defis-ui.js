// ═══════════════════════════════════════════════════════════
//  Défis (docs/DEFIS.md, logique dans js/data/defis.js) : section « Défis » en bas de l'accueil, création, ajout
//  rapide, fiche d'un défi, défis terminés.
//
//  - Noter vite : un toucher sur « +10 » ajoute tout de suite (rien au pointerdown, un seul tap iOS). La ligne sous les
//    boutons dit « +10 noté » avec « Annuler » à sa place, sans décaler les boutons (jamais un toast par-dessus).
//    « Annuler » ignore les touchers pendant DEFI_GUARD_MS après son apparition : un double toucher sur « +10 » ne
//    l'annule pas.
//  - Couleurs : l'anneau et les jours tenus en vert (--check-on, « fait », comme la semaine de l'accueil), piste grise ;
//    boutons gris au texte orange (action) ; jamais de rouge (muscles et suppressions), ni flamme, ni confettis.
//  - Les reps des défis ne comptent pas dans Progrès : la fiche le dit.
// ═══════════════════════════════════════════════════════════
'use strict';

const DEFI_GUARD_MS = 700;
const DEFI_UNDO_MS  = 8000;
let defiUndoState = null;      // { id, day, entryId, n, shownAt, timer }
let defiMonthShown = null;     // { id, month: 'AAAA-MM' } : mois du calendrier de la fiche

// ── Visuels ─────────────────────────────────────────────────

// Anneau du jour : piste grise, arc vert ; plein et coché une fois l'objectif atteint ; vide à 0
function defiRingSvg(ratio, size = 44, reached = false) {
  const r = 18, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, ratio));
  const arc = p > 0 ? `<circle class="defi-ring__arc" cx="22" cy="22" r="${r}" stroke-dasharray="${(c * p).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 22 22)"/>` : '';
  const check = reached ? '<path class="defi-ring__check" d="M15.5 22.5l4.5 4.5 8.5-9"/>' : '';
  return `<svg class="defi-ring${reached ? ' defi-ring--done' : ''}" width="${size}" height="${size}" viewBox="0 0 44 44" aria-hidden="true" focusable="false">
    <circle class="defi-ring__track" cx="22" cy="22" r="${r}"/>${arc}${check}</svg>`;
}
function defiSpokenToday(c, today) {
  return t(today.reached ? 'defis.spokenTodayReached' : 'defis.spokenToday', { done: defiAmountSpoken(today.done, c.measure), goal: defiAmountSpoken(today.goal, c.measure) });
}

// ── Accueil ─────────────────────────────────────────────────

function defiStepsHtml(c, today, { day = '' } = {}) {
  const steps = defiSteps(today.goal, c.measure);
  const btn = n => `<button class="water-add defi-add num" data-action="defi-add" data-id="${esc(c.id)}" data-n="${n}"${day ? ` data-day="${esc(day)}"` : ''}
      aria-label="${esc(t('defis.addAria', { amount: defiAmountSpoken(n, c.measure), name: defiNameShown(c) }))}">${defiStepLabel(n, c.measure)}</button>`;
  return `<div class="defi-steps" role="group" aria-label="${esc(t('defis.logAria', { name: defiNameShown(c) }))}">${steps.map(btn).join('')}
      <button class="water-add defi-add defi-add--other" data-action="defi-other" data-id="${esc(c.id)}"${day ? ` data-day="${esc(day)}"` : ''} aria-label="${esc(t('defis.otherAria', { name: defiNameShown(c) }))}">${t('defis.other')}</button></div>`;
}
// Ligne sous les boutons : la série, ou « +10 noté » et Annuler juste après un ajout (même place, même hauteur)
function defiFootHtml(c) {
  const u = defiUndoState && defiUndoState.id === c.id ? defiUndoState : null;
  if (u) {
    return `<div class="defi-foot defi-foot--undo" id="defi-foot-${esc(c.id)}"><span class="defi-foot__text num"><b>${esc(t('defis.logged', { amount: defiStepLabel(u.n, c.measure) }))}</b> · ${esc(defiStreakText(defiStreak(c)))}</span>
      <button class="defi-foot__undo" data-action="defi-undo" data-id="${esc(c.id)}" aria-label="${esc(t('defis.undoAria', { amount: defiAmountSpoken(u.n, c.measure) }))}">${t('common.cancel')}</button></div>`;
  }
  const s = defiStreak(c);
  return `<div class="defi-foot" id="defi-foot-${esc(c.id)}"><span class="defi-foot__text">${esc(defiStreakText(s))}</span></div>`;
}
function defiHomeCardHtml(c) {
  const today = defiToday(c);
  if (today.paused) {
    return `<div class="defi-card defi-card--paused" data-id="${esc(c.id)}">
        <button class="defi-card__open" data-action="defi-open" data-id="${esc(c.id)}" aria-label="${esc(t('defis.pausedAria', { name: defiNameShown(c) }))}">
          ${defiRingSvg(0)}
          <span class="defi-card__text" aria-hidden="true"><span class="defi-card__name">${esc(defiNameShown(c))}</span><span class="defi-card__val">${t('defis.paused')}</span></span>
          ${icon('chevron.right', 14)}</button></div>`;
  }
  return `<div class="defi-card" data-id="${esc(c.id)}">
      <button class="defi-card__open" data-action="defi-open" data-id="${esc(c.id)}" aria-label="${esc(t('defis.cardAria', { name: defiNameShown(c), today: defiSpokenToday(c, today), streak: defiStreakText(defiStreak(c)) }))}">
        ${defiRingSvg(today.ratio, 44, today.reached)}
        <span class="defi-card__text" aria-hidden="true"><span class="defi-card__name">${esc(defiNameShown(c))}</span>
          <span class="defi-card__val num"><span class="defi-card__num"><b>${defiVal(today.done)}</b>\u00a0/\u00a0${defiVal(today.goal)}\u00a0${defiUnit(c)}</span>${today.reached ? ` · <span class="defi-card__done">${t('defis.done')}</span>` : ''}</span></span>
        ${icon('chevron.right', 14)}</button>
      ${defiStepsHtml(c, today)}
      ${defiFootHtml(c)}
    </div>`;
}
// Section de l'accueil : les défis en cours, ou une seule ligne pour en lancer un
function defisHomeHtml() {
  const list = defiList(data), ended = defiList(data, { ended: true });
  if (!list.length) {
    return `<section class="defis-home" aria-labelledby="homeDefis" data-day="${localISO()}"><h2 class="home-list__title" id="homeDefis">${t('defis.title')}</h2>
      <div class="home-card">
        <button class="home-cell" data-action="defi-new">
          <span class="home-cell__text"><span class="home-cell__name">${t('defis.startName')}</span><span class="home-cell__sub">${t('defis.startSub')}</span></span>
          ${icon('chevron.right', 14)}</button>
        ${ended.length ? defiEndedRowHtml(ended.length) : ''}
      </div></section>`;
  }
  const add = list.length < DEFI_MAX ? `<button class="home-list__btn" data-action="defi-new">${t('defis.new')}</button>` : '';
  return `<section class="defis-home" aria-labelledby="homeDefis" data-day="${localISO()}"><div class="home-list__head"><h2 class="home-list__title" id="homeDefis">${t('defis.title')}</h2>${add}</div>
      <div class="home-card defis-home__card">${list.map(defiHomeCardHtml).join('')}${ended.length ? defiEndedRowHtml(ended.length) : ''}</div></section>`;
}
function defiEndedRowHtml(n) {
  return `<button class="home-cell defi-ended-row" data-action="defi-ended"><span class="home-cell__text"><span class="home-cell__name defi-ended-row__name">${t('defis.ended')}</span></span>
      <span class="home-cell__status num">${n}</span>${icon('chevron.right', 14)}</button>`;
}

// ── Noter ───────────────────────────────────────────────────

function defiAddNow(id, n, day) {
  if (!(n > 0)) return;
  const c = defiGet(data, id);
  if (!c) return;
  day ||= localISO();
  const before = defiToday(c, day).reached;
  const ok = defiAddCheck(data, id, n, day);
  if (!ok.ok) {
    const last = defiLastDay(c);
    showToast(ok.error === 'full' ? t('challenge.errDayFull', { n: DEFI_DAY_ADDS })
      : ok.error === 'day' && last && day > last ? t('challenge.errOver')
      : ok.error === 'day' ? t('challenge.errDay') : t('challenge.errRange'), { error: true });
    return;
  }
  const r = defiAdd(data, id, n, day);
  save();
  const td = defiToday(c, r.day);
  haptic(!before && td.reached ? 'success' : 'light');
  clearTimeout(defiUndoState?.timer);
  defiUndoState = { id, day: r.day, entryId: r.entry.id, n, shownAt: Date.now(),
    timer: setTimeout(() => { defiUndoState = null; defiRefreshFoot(id); }, DEFI_UNDO_MS) };
  defiRepaint(id);
  defiPlanReminders();
  announce(t('challenge.loggedSpoken', { amount: defiAmountSpoken(n, c.measure), today: defiSpokenToday(c, td) }));
}
// Redessine la carte (ou la fiche) en gardant le focus sur le bouton touché (render le replace)
function defiRepaint() { render(); }
function defiRefreshFoot(id) {
  const el = document.getElementById(`defi-foot-${id}`), c = defiGet(data, id);
  if (el && c && !el.contains(document.activeElement)) el.outerHTML = defiFootHtml(c);
  else if (el && c) render();
}
function defiUndoNow(id) {
  const u = defiUndoState;
  if (!u || u.id !== id || Date.now() - u.shownAt < DEFI_GUARD_MS) return;
  clearTimeout(u.timer);
  defiUndoState = null;
  if (!defiUndo(data, id, u.day, u.entryId)) return;
  save(); haptic('light'); render(); defiPlanReminders();
  const c = defiGet(data, id);
  if (c) announce(t('challenge.undoneSpoken', { today: defiSpokenToday(c, defiToday(c, u.day)) }));
}

// Pavé : un nombre libre (reps), ou des secondes (« 90 », « 1:30 »)
function defiParseAmount(raw, measure) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (measure === 'time') {
    const m = s.match(/^(\d{1,3}):([0-5]\d)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
  }
  return /^\d{1,4}$/.test(s) ? Number(s) : null;
}
async function defiOtherDialog(c, { title, value = '', allowZero = false, message = '' } = {}) {
  const time = c.measure === 'time', max = DEFI_ADD_MAX[c.measure];
  const raw = await dialog({ title: title || defiNameShown(c), message: message || t(time ? 'challenge.padMsgTime' : 'challenge.padMsgReps'),
    input: { value, placeholder: time ? '60' : '25', unit: time ? 's' : 'reps', label: t(time ? 'challenge.padLabelTime' : 'challenge.padLabelReps'),
      validate: v => { const n = defiParseAmount(v, c.measure); return !String(v).trim() || (n !== null && n >= (allowZero ? 0 : 1) && n <= max) ? null : t('challenge.padRange', { min: String(allowZero ? 0 : 1), max: String(max) }); } },
    actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('common.ok'), style: 'preferred' }] });
  if (raw == null || !String(raw).trim()) return null;
  return defiParseAmount(raw, c.measure);
}

// ── Création ────────────────────────────────────────────────

function defiNew() {
  if (defiList(data).length >= DEFI_MAX) {
    dialog({ title: t('challenge.maxTitle', { n: DEFI_MAX }), message: t('challenge.maxMsg'), actions: [{ label: t('common.ok'), style: 'preferred' }] });
    return;
  }
  openAddExSheet({ target: 'defi', exclude: defiList(data).map(c => c.name), onPick: name => { setTimeout(() => defiCreateSheet(name), 240); } });
}
function defiSuggestedGoal(name, measure) {
  const s = DEFI_SUGGESTIONS.find(x => sameExerciseName(x.name, name));
  return s ? s.goal : measure === 'time' ? 60 : 50;
}
// Durée choisie dans la feuille : une durée toute prête (30, 60, 0) ou « Personnalisée » (un nombre, en jours ou en
// semaines). state : { len: 30 | 60 | 0 | 'custom', n, unit: 'd' | 'w', start, c? } ; c : le défi modifié (pauses)
function defiFormState(c) {
  const days = c ? defiDays(c) : 30, preset = !c || (c.unit !== 'w' && DEFI_LENGTHS.includes(days)) ? days : null;
  return preset !== null ? { len: preset, n: 6, unit: 'w', start: c?.start || localISO(), c }
    : { len: 'custom', n: c.unit === 'w' ? days / 7 : days, unit: c.unit === 'w' ? 'w' : 'd', start: c.start, c };
}
// Ligne sous la durée personnalisée : bornes, et le dernier jour quand le nombre est bon
function defiCustomFoot(state) {
  const bounds = t(state.unit === 'w' ? 'challenge.boundsWeeks' : 'challenge.boundsDays', { n: state.unit === 'w' ? DEFI_WEEKS_MAX : DEFI_DAYS_MAX });
  const days = defiDuration(state.n, state.unit);
  if (!days) return bounds;
  const last = defiLastDay({ start: state.start, days, pauses: state.c?.pauses || [] });
  const date = fmtDate(defiDate(last).getTime(), last.slice(0, 4) === localISO().slice(0, 4) ? 'day' : 'long');
  return t('challenge.lastDay', { bounds, date: defiLowerDate(date) });
}
// Réglages d'un défi (création et modification) : objectif, durée, rappel
function defiFormHtml({ measure, goal, state, remind, edit = false }) {
  const unit = measure === 'time' ? 's' : 'reps';
  const seg = (attr, v, on, lbl) => `<button type="button" class="segmented__btn ${on ? 'segmented__btn--active' : ''}" ${attr}="${v}" aria-pressed="${on}">${lbl}</button>`;
  const len = (v, lbl) => seg('data-len', v, state.len === v, lbl);
  const custom = state.len === 'custom';
  return `
    <div class="view--grouped defi-form">
      <div class="group-title">${t('challenge.goalTitle')}</div>
      <div class="group defi-form__goal">
        <div class="cell"><span class="cell__body"><span class="cell__title">${t(measure === 'time' ? 'challenge.goalCellTime' : 'challenge.goalCellReps')}</span></span>
          <span class="defi-form__field"><input id="defiGoal" class="defi-form__input num" type="text" inputmode="numeric" autocomplete="off" maxlength="4" value="${goal}" aria-label="${t(measure === 'time' ? 'challenge.goalAriaTime' : 'challenge.goalAriaReps')}"><span class="defi-form__unit" aria-hidden="true">${unit}</span></span></div>
      </div>
      ${edit ? `<div class="group-foot">${t('challenge.goalEditFoot')}</div>` : ''}
      <div class="group-title">${t('challenge.duration')}</div>
      <div class="segmented defi-form__len" role="group" aria-label="${t('challenge.durationAria')}">${len(30, t('common.days', { n: 30 }))}${len(60, t('common.days', { n: 60 }))}${len(0, t('challenge.noEnd'))}${len('custom', t('challenge.custom'))}</div>
      <div class="defi-form__custom"${custom ? '' : ' hidden'}>
        <div class="group"><div class="cell defi-form__lencell"><span class="cell__body"><span class="cell__title">${t('challenge.duration')}</span></span>
          <input id="defiLenN" class="defi-form__input defi-form__input--len num" type="text" inputmode="numeric" autocomplete="off" maxlength="3" value="${state.n}" aria-label="${t(state.unit === 'w' ? 'challenge.lenAriaWeeks' : 'challenge.lenAriaDays')}">
          <span class="segmented defi-form__unitseg" role="group" aria-label="${t('challenge.unitAria')}">${seg('data-unit', 'd', state.unit === 'd', t('challenge.unitDays'))}${seg('data-unit', 'w', state.unit === 'w', t('challenge.unitWeeks'))}</span></div></div>
        <div class="group-foot" id="defiLenFoot">${esc(defiCustomFoot(state))}</div>
      </div>
      <div class="group-title">${t('challenge.reminder')}</div>
      <div class="group${defiRemindAvailable() ? '' : ' group--disabled'}">
        <button type="button" class="cell" id="defiRemindOn" role="switch" aria-checked="${!!remind}"${defiRemindAvailable() ? '' : ' disabled'}>
          <span class="cell__body"><span class="cell__title">${t('challenge.remindMe')}</span><span class="cell__sub">${t(defiRemindAvailable() ? 'challenge.remindSub' : 'challenge.remindAppOnly')}</span></span>${switchHtml(!!remind)}</button>
        <label class="cell defi-form__time" ${remind ? '' : 'hidden'}><span class="cell__body"><span class="cell__title">${t('challenge.remindTime')}</span></span>
          <input id="defiRemind" type="time" class="defi-form__clock num" value="${remind || '18:00'}" aria-label="${t('challenge.remindTimeAria')}"></label>
      </div>
      <p class="defi-form__err" id="defiErr" role="alert"></p>
    </div>`;
}
function defiSegPick(panel, attr, b) {
  panel.querySelectorAll(`[${attr}]`).forEach(x => { const on = x === b; x.classList.toggle('segmented__btn--active', on); x.setAttribute('aria-pressed', String(on)); });
}
function defiFormWire(panel, state) {
  const foot = () => { $('#defiLenFoot', panel).textContent = defiCustomFoot(state); };
  panel.querySelectorAll('[data-len]').forEach(b => b.addEventListener('click', () => {
    state.len = b.dataset.len === 'custom' ? 'custom' : Number(b.dataset.len);
    defiSegPick(panel, 'data-len', b);
    $('.defi-form__custom', panel).hidden = state.len !== 'custom';
    $('#defiErr', panel).textContent = '';
    haptic();
  }));
  panel.querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => {
    state.unit = b.dataset.unit;
    defiSegPick(panel, 'data-unit', b);
    $('#defiLenN', panel).setAttribute('aria-label', t(state.unit === 'w' ? 'challenge.lenAriaWeeks' : 'challenge.lenAriaDays'));
    $('#defiErr', panel).textContent = '';
    foot(); haptic();
  }));
  $('#defiLenN', panel).addEventListener('input', e => {
    const v = e.target.value.replace(/\D/g, '');
    if (v !== e.target.value) e.target.value = v;
    state.n = v ? Number(v) : null;
    $('#defiErr', panel).textContent = '';
    foot();
  });
  $('#defiGoal', panel).addEventListener('input', () => { $('#defiErr', panel).textContent = ''; });   // message d'une saisie corrigée retiré
  const sw = $('#defiRemindOn', panel);
  sw.addEventListener('click', async () => {
    const on = sw.getAttribute('aria-checked') !== 'true';
    if (on && !(await defiNotifAllowed())) {
      $('#defiErr', panel).textContent = t('challenge.notifOff');
      return;
    }
    sw.setAttribute('aria-checked', String(on));
    sw.querySelector('.switch')?.classList.toggle('switch--on', on);
    $('.defi-form__time', panel).hidden = !on;
    $('#defiErr', panel).textContent = '';
    haptic();
  });
}
// Lu au moment de « Lancer » ou « OK » : { goal, length (jours), unit, remind }, ou null (raison dite sous les champs)
function defiFormRead(panel, measure, state) {
  const g = defiParseAmount($('#defiGoal', panel).value, 'reps');
  const remindOn = $('#defiRemindOn', panel).getAttribute('aria-checked') === 'true';
  const max = DEFI_GOAL_MAX[measure];
  const err = (msg, el) => { $('#defiErr', panel).textContent = msg; el?.focus(); return null; };
  if (g === null || g < 1 || g > max) return err(t(measure === 'time' ? 'challenge.goalErrTime' : 'challenge.goalErrReps', { max: fmtNum(max) }), $('#defiGoal', panel));
  const custom = state.len === 'custom', unit = custom && state.unit === 'w' ? 'w' : undefined;
  const length = custom ? defiDuration(state.n || -1, state.unit) : state.len;
  if (length === null) return err(t(state.unit === 'w' ? 'challenge.lenErrWeeks' : 'challenge.lenErrDays', { n: state.unit === 'w' ? DEFI_WEEKS_MAX : DEFI_DAYS_MAX }), $('#defiLenN', panel));
  // Modification : jamais plus court que les jours déjà faits (pour finir avant : Arrêter le défi)
  const min = state.c ? defiMinDays(state.c) : 1;
  if (length && length < min) {
    const atLeast = unit ? t('common.weeks', { n: Math.ceil(min / 7) }) : t('common.days', { n: min });
    return err(t('challenge.lenErrMin', { day: min, atLeast }), custom ? $('#defiLenN', panel) : null);
  }
  return { goal: g, length, unit, remind: remindOn ? ($('#defiRemind', panel).value || '18:00') : null };
}
async function defiCreateSheet(name) {
  const measure = measureOf({ name }) === 'time' ? 'time' : 'reps';
  const state = defiFormState(null);
  const body = `<p class="defi-form__ex">${esc(exName(name))}</p>${defiFormHtml({ measure, goal: defiSuggestedGoal(name, measure), state, remind: null })}`;
  const p = sheet({ title: t('challenge.newTitle'), confirm: t('challenge.start'), body, onConfirm: panel => {
    const f = defiFormRead(panel, measure, state);
    if (!f) return false;
    const r = defiCreate(data, { name, measure, ...f });
    if (!r.ok) { $('#defiErr', panel).textContent = r.error === 'full' ? t('challenge.maxShort', { n: DEFI_MAX }) : t(r.error === 'length' ? 'challenge.lenInvalid' : 'challenge.goalInvalid'); return false; }
    return r.id;
  } });
  const panel = document.querySelector('.sheet-root:last-of-type .sheet');
  if (panel) defiFormWire(panel, state);
  const id = await p;
  if (!id) return;
  save(); haptic('success'); render(); defiPlanReminders();
  const c = defiGet(data, id);
  defiShowNew(id);
  announce(t('challenge.startedSpoken', { name: defiNameShown(c), amount: defiAmountSpoken(defiGoal(c), c.measure) }));
}
// Nouveau défi : l'accueil défile jusqu'à sa carte, mise en avant un instant (fond sobre, sans lueur)
function defiShowNew(id) {
  // Après la fermeture de la feuille (220 ms) et le retour du focus, qui ferait remonter l'écran
  setTimeout(() => {
    const card = document.querySelector(`.defi-card[data-id="${CSS.escape(id)}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    card.classList.add('defi-card--new');
    setTimeout(() => card.classList.remove('defi-card--new'), 2400);
  }, 320);
}
async function defiEditSheet(id) {
  const c = defiGet(data, id);
  if (!c) return;
  const state = defiFormState(c);
  const p = sheet({ title: t('challenge.editTitle'), confirm: t('common.ok'), body: `<p class="defi-form__ex">${esc(defiNameShown(c))}</p>${defiFormHtml({ measure: c.measure, goal: defiGoal(c), state, remind: c.remind, edit: true })}`,
    onConfirm: panel => defiFormRead(panel, c.measure, state) || false });
  const panel = document.querySelector('.sheet-root:last-of-type .sheet');
  if (panel) defiFormWire(panel, state);
  const f = await p;
  if (!f) return;
  defiEdit(data, id, f);
  save(); haptic(); render(); defiPlanReminders();
}

// ── Fiche ───────────────────────────────────────────────────

function defiMonthOf(id, c) {
  if (defiMonthShown?.id === id) return defiMonthShown.month;
  const end = c.endedAt ? localISO(c.endedAt) : localISO();
  return end.slice(0, 7);
}
// Mois et jours écrits par Intl dans la langue de l'app (« novembre 2026 », « 3 novembre » ; « November 2026 », « November 3 »)
function defiMonthName(month) { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1, 12).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }); }
function defiDayName(day) { return defiDate(day).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' }); }
// Initiales des jours, lundi d'abord (le 1er janvier 2024 est un lundi) : L M M J V S D, M T W T F S S
const DEFI_WEEK_LETTERS = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i, 12).toLocaleDateString(LOCALE, { weekday: 'narrow' }));
const DEFI_STATE_WORDS = { done: t('challenge.stateDone'), missed: t('challenge.stateMissed'), paused: t('challenge.statePaused'), today: t('challenge.stateToday'), out: '' };
// Date dans une phrase : en minuscule en français (« jeudi 3 décembre »), telle quelle en anglais (« Thursday, December 3 »)
function defiLowerDate(s) { return isEn() ? s : s.toLowerCase(); }
// Heure du rappel : « 18 h 00 » en français, à la façon du téléphone en anglais (« 6:00 PM »)
function defiRemindText(hhmm) {
  if (!isEn()) return hhmm.replace(':', '\u00a0h\u00a0');
  const [h, m] = hhmm.split(':').map(Number);
  return fmtTime(new Date(2024, 0, 1, h, m).getTime());
}
// Grille du mois : lundi en premier, un rond par jour
function defiMonthHtml(c, month) {
  const today = localISO(), first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const nDays = new Date(y, m, 0).getDate(), lead = (defiDate(first).getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="defi-cal__cell defi-cal__cell--pad" aria-hidden="true"></span>');
  for (let dn = 1; dn <= nDays; dn++) {
    const day = `${month}-${String(dn).padStart(2, '0')}`, st = defiDayState(c, day, today), tot = defiDayTotal(c, day);
    const cls = `defi-cal__dot defi-cal__dot--${st}${day === today ? ' defi-cal__dot--now' : ''}`;
    const word = DEFI_STATE_WORDS[st];
    const label = `${defiDayName(day)}${word ? `, ${word}` : ''}${st !== 'out' && st !== 'paused' ? `, ${defiAmountSpoken(tot, c.measure)}` : ''}`;
    // La case est l'élément de liste ; le bouton (jour qu'on peut encore corriger) est dedans
    const editable = st !== 'out' && day >= defiEditFrom();
    cells.push(editable
      ? `<span class="defi-cal__cell" role="listitem"><button class="defi-cal__btn" data-action="defi-day" data-id="${esc(c.id)}" data-day="${day}" aria-label="${esc(t('challenge.dayEditAria', { label }))}"><span class="${cls}" aria-hidden="true">${dn}</span></button></span>`
      : `<span class="defi-cal__cell${st !== 'out' ? ' defi-cal__cell--locked' : ''}" role="listitem" aria-label="${esc(label)}"><span class="${cls}" aria-hidden="true">${dn}</span></span>`);
  }
  const prev = defiAddDays(first, -1).slice(0, 7), next = defiAddDays(`${month}-${nDays}`, 1).slice(0, 7);
  const canPrev = prev >= c.start.slice(0, 7), canNext = next <= today.slice(0, 7);
  const nav = (dir, on, lbl, ico) => `<button class="defi-cal__nav" data-action="defi-month" data-id="${esc(c.id)}" data-month="${dir}" aria-label="${lbl}"${on ? '' : ' disabled'}>${icon(ico, 18)}</button>`;
  return `<div class="defi-cal">
      <div class="defi-cal__head">${nav(prev, canPrev, t('challenge.prevMonth'), 'chevron.left')}<h3 class="defi-cal__title" aria-live="polite">${esc(defiMonthName(month).replace(/^./, s => s.toUpperCase()))}</h3>${nav(next, canNext, t('challenge.nextMonth'), 'chevron.right')}</div>
      <div class="defi-cal__week" aria-hidden="true">${DEFI_WEEK_LETTERS.map(l => `<span>${esc(l)}</span>`).join('')}</div>
      <div class="defi-cal__grid" role="list" aria-label="${esc(t('challenge.monthDaysAria', { month: defiMonthName(month) }))}">${cells.join('')}</div>
      <div class="defi-cal__key" aria-hidden="true">
        <span><i class="defi-cal__k defi-cal__k--done"></i>${t('challenge.keyDone')}</span><span><i class="defi-cal__k defi-cal__k--missed"></i>${t('challenge.keyMissed')}</span><span><i class="defi-cal__k defi-cal__k--paused"></i>${t('challenge.keyPaused')}</span>
      </div>
    </div>`;
}
// Jours notés, du plus récent au plus ancien (30 au plus ; le calendrier montre le reste)
function defiDaysListHtml(c) {
  const today = localISO();
  const days = Object.keys(c.log || {}).filter(d => d >= c.start).sort().reverse().slice(0, 30);
  if (!days.length) return `<div class="cell"><span class="cell__body"><span class="cell__sub">${t('challenge.nothingYet')}</span></span></div>`;
  return days.map(day => {
    const tot = defiDayTotal(c, day), g = defiGoalOn(c, day), st = defiDayState(c, day, today), n = (c.log[day] || []).length;
    const when = day === today ? t('common.today') : fmtDate(defiDate(day).getTime(), 'day');
    const said = { when, done: defiAmountSpoken(tot, c.measure), goal: defiAmountSpoken(g, c.measure), held: st === 'done' ? t('challenge.heldSuffix') : '' };
    if (day < defiEditFrom()) {
      return `<div class="cell" role="group" aria-label="${esc(t('challenge.dayAria', said))}">
        <span class="cell__body" aria-hidden="true"><span class="cell__title">${esc(when.replace(/^./, s => s.toUpperCase()))}</span></span>
        <span class="cell__value num defi-day__val${st === 'done' ? ' defi-day__val--done' : ''}" aria-hidden="true">${st === 'done' ? icon('checkmark', 12) : ''}${defiVal(tot)} / ${defiVal(g)}</span></div>`;
    }
    return `<button class="cell cell--nav" data-action="defi-day" data-id="${esc(c.id)}" data-day="${day}" aria-label="${esc(t('challenge.dayAriaEdit', { ...said, n }))}">
        <span class="cell__body" aria-hidden="true"><span class="cell__title">${esc(when.replace(/^./, s => s.toUpperCase()))}</span><span class="cell__sub num">${t('challenge.entries', { n })}</span></span>
        <span class="cell__value num defi-day__val${st === 'done' ? ' defi-day__val--done' : ''}" aria-hidden="true">${st === 'done' ? icon('checkmark', 12) : ''}${defiVal(tot)} / ${defiVal(g)}</span>${icon('chevron.right', 16)}</button>`;
  }).join('');
}
function renderDefi(id) {
  const c = defiGet(data, id);
  if (!c) return `<div class="view view--grouped">${navBar({ title: t('challenge.one') })}<div class="scr"><div class="empty-state"><div>${t('challenge.notFound')}</div><div class="empty-state__sub">${t('challenge.notFoundSub')}</div></div></div></div>`;
  const td = defiToday(c), s = defiStats(c), ended = !!c.endedAt;
  const month = defiMonthOf(id, c);
  const lenLine = defiProgressText(c, s.dayNo);
  const hero = ended ? `
      <div class="defi-hero defi-hero--ended"><div class="defi-hero__text"><p class="defi-hero__big num">${esc(defiTitle(c))}</p>
        <p class="defi-hero__sub">${esc(t('challenge.endedOn', { date: fmtDate(c.endedAt, 'day') }))}</p></div></div>`
    : `
      <div class="defi-hero" role="group" aria-label="${esc(t('challenge.heroAria', { done: defiAmountSpoken(td.done, c.measure), goal: defiAmountSpoken(td.goal, c.measure),
        state: `${td.reached ? t('challenge.reachedSuffix') : ''}${td.paused ? t('challenge.pausedSuffix') : ''}`, len: lenLine.replace(/\u00a0/g, ' ') }))}">
        <div class="defi-hero__ring" aria-hidden="true">${defiRingSvg(td.ratio, 96, td.reached)}</div>
        <div class="defi-hero__text" aria-hidden="true"><p class="defi-hero__big num"><span class="defi-hero__num"><b>${defiVal(td.done)}</b>\u00a0/\u00a0${defiVal(td.goal)}\u00a0${defiUnit(c)}</span></p>
          <p class="defi-hero__sub"><span>${td.paused ? t('challenge.heroPaused') : td.reached ? t('challenge.heroDone') : t('common.today')}</span><span class="defi-hero__len">${esc(lenLine)}</span></p></div>
      </div>
      ${td.paused ? '' : `${defiStepsHtml(c, td)}${defiFootHtml(c)}`}`;
  const muscles = typeof libExHeroHtml === 'function' ? libExHeroHtml(c.name) : '';
  const stat = (lbl, val, spoken) => `<div class="cell" role="listitem" aria-label="${esc(t('challenge.pair', { label: lbl, value: spoken || val }))}"><span class="cell__body" aria-hidden="true"><span class="cell__title">${lbl}</span></span><span class="cell__value num" aria-hidden="true">${esc(val)}</span></div>`;
  const actions = ended ? `
        <button class="cell cell--nav defi-act" data-action="defi-restart" data-id="${esc(id)}"><span class="cell__body"><span class="cell__title defi-act__t">${t('challenge.restart')}</span></span></button>
        <button class="cell defi-act defi-act--del" data-action="defi-delete" data-id="${esc(id)}"><span class="cell__body"><span class="cell__title">${t('challenge.delete')}</span></span></button>`
    : `
        <button class="cell cell--nav defi-act" data-action="defi-edit" data-id="${esc(id)}"><span class="cell__body"><span class="cell__title defi-act__t">${t('common.edit')}</span><span class="cell__sub">${t('challenge.editSub')}</span></span>${icon('chevron.right', 16)}</button>
        <button class="cell defi-act" data-action="defi-pause" data-id="${esc(id)}"><span class="cell__body"><span class="cell__title defi-act__t">${t(td.paused ? 'challenge.resume' : 'challenge.pause')}</span><span class="cell__sub">${t(td.paused ? 'challenge.resumeSub' : 'challenge.pauseSub')}</span></span></button>
        <button class="cell defi-act defi-act--del" data-action="defi-stop" data-id="${esc(id)}"><span class="cell__body"><span class="cell__title">${t('challenge.stop')}</span></span></button>`;
  return `
    <div class="view view--grouped defi-view">
      ${navBar({ title: esc(defiNameShown(c)), large: true })}
      <div class="scr">
        <p class="defi-view__goal">${esc(`${t('challenge.goalLine', { amount: defiAmount(defiGoal(c), c.measure), len: defiLengthText(c) })}${c.remind ? t('challenge.remindAt', { time: defiRemindText(c.remind) }) : ''}`)}</p>
        ${hero}
        <div class="group-title">${t('challenge.stats')}</div>
        <div class="group" role="list">
          ${stat(t('challenge.statStreak'), String(s.streak), defiStreakText(s.streak))}
          ${stat(t('challenge.statHeld'), t('challenge.heldOf', { n: s.held, of: s.held + s.missed }), t('challenge.heldOfSpoken', { n: s.held, of: s.held + s.missed }))}
          ${stat(t('challenge.statBest'), s.best ? defiAmount(s.best, c.measure) : '0', s.best ? `${defiAmountSpoken(s.best, c.measure)}${s.bestDay ? t('challenge.bestOn', { date: fmtDate(defiDate(s.bestDay).getTime(), 'day') }) : ''}` : t('challenge.none'))}
          ${stat(t('challenge.statTotal'), defiAmount(s.total, c.measure), defiAmountSpoken(s.total, c.measure))}
        </div>
        <div class="group-foot">${t('challenge.apart')}</div>
        <div class="group-title">${t('challenge.calendar')}</div>
        <div class="group defi-cal-group">${defiMonthHtml(c, month)}</div>
        <div class="group-foot">${t('challenge.calendarFoot')}</div>
        ${muscles ? `<div class="group-title">${t('progress.musclesWorked')}</div><div class="group defi-muscles">${muscles}</div>` : ''}
        <div class="group-title">${t('challenge.dayByDay')}</div>
        <div class="group">${defiDaysListHtml(c)}</div>
        <div class="group defi-acts">${actions}</div>
      </div>
    </div>`;
}
// mount : l'image de tête peut être une vidéo ou l'animation 3D (libExHeroHtml) ; sans montage, ni lecture automatique,
// ni affiche retirée au toucher : la vidéo jouait cachée sous son affiche (signalé sur iPhone le 30/11, défi tractions)
SCREENS.set('defi', { render: id => renderDefi(id), mount: () => mountExerciseVideo(), leave: () => { defiMonthShown = null; } });

function renderDefisEnded() {
  const list = defiList(data, { ended: true }).reverse();
  return `
    <div class="view view--grouped">
      ${navBar({ title: t('defis.ended'), large: true })}
      <div class="scr">
        <div class="group">${list.map(c => { const s = defiStats(c); return `<button class="cell cell--nav" data-action="defi-open" data-id="${esc(c.id)}">
          <span class="cell__body"><span class="cell__title">${esc(defiNameShown(c))}</span><span class="cell__sub num">${esc(t('challenge.endedSub', { n: s.held, amount: defiAmount(s.total, c.measure) }))}</span></span>${icon('chevron.right', 16)}</button>`; }).join('')
          || `<div class="cell"><span class="cell__body"><span class="cell__sub">${t('challenge.noneEnded')}</span></span></div>`}</div>
      </div>
    </div>`;
}
SCREENS.set('defis-ended', { render: () => renderDefisEnded() });

// Corriger un jour : son total (0 : rien)
async function defiDaySheet(id, day) {
  const c = defiGet(data, id);
  if (!c) return;
  const tot = defiDayTotal(c, day);
  const when = day === localISO() ? t('common.today') : fmtDate(defiDate(day).getTime(), 'day');
  const k = (c.log[day] || []).length;
  const whenLow = day === localISO() ? t('challenge.ofToday') : t('challenge.ofDay', { date: defiLowerDate(fmtDate(defiDate(day).getTime(), 'day')) });
  const n = await defiOtherDialog(c, { title: t('challenge.dayTotal'), value: tot ? String(tot) : '', allowZero: true,
    message: k > 1 ? t('challenge.replaceMany', { n: k, when: whenLow }) : k === 1 ? t('challenge.replaceOne', { when: whenLow }) : t('challenge.forDay', { when: whenLow }) });
  if (n === null || n === tot) return;
  const r = defiSetDay(data, id, day, n);
  if (!r) return;
  save(); haptic(); render(); defiPlanReminders();
  showToast(t('challenge.pair', { label: when.replace(/^./, x => x.toUpperCase()), value: defiAmount(n, c.measure) }), { action: t('challenge.undo'), screen: true, onAction: () => { defiRestoreDay(data, id, day, r.before); save(); render(); defiPlanReminders(); } });
}

// ── Rappels (notification locale, iPhone) ───────────────────

// Rappels : seulement dans l'app (notification locale) ; le navigateur n'en a pas
function defiRemindAvailable() { return typeof Native !== 'undefined' && !!Native.isNative && typeof Native.scheduleDefiReminders === 'function'; }
async function defiNotifAllowed() {
  if (!defiRemindAvailable()) return false;
  return (await Native.requestNotificationPermission?.()) === 'granted';
}
// Premier jour qu'on peut encore noter ou corriger (avant, le jour ne garde que son total : js/data/defis.js)
function defiEditFrom() { return localISO(Date.now() - DEFI_EDIT_DAYS * 86400000); }
// Rappels des 14 prochains jours (un par défi et par jour), sans aujourd'hui s'il est fait ou passé, ni les jours en pause
function defiReminderPlan(d = data, now = Date.now()) {
  const out = [];
  defiList(d).forEach((c, k) => {
    if (!c.remind) return;
    const [hh, mm] = c.remind.split(':').map(Number);
    for (let i = 0; i < 14; i++) {
      const day = defiAddDays(localISO(now), i), at = defiDate(day); at.setHours(hh, mm, 0, 0);
      if (at.getTime() <= now || defiPausedOn(c, day) || (defiLastDay(c) && day > defiLastDay(c))) continue;
      if (i === 0 && defiToday(c, day).reached) continue;
      out.push({ id: 7100 + k * 20 + i, at: at.getTime(), title: defiNameShown(c), body: t('challenge.remindBody', { amount: defiAmount(defiGoalOn(c, day), c.measure) }) });
    }
  });
  return out;
}
// Replanifiés à chaque geste, au lancement, au retour au premier plan (heure locale : un fuseau changé est suivi) et
// après chaque fusion du compte ; annulés quand les données de l'appareil sont effacées (defiCancelReminders)
function defiPlanReminders() {
  if (!defiRemindAvailable()) return;
  Native.scheduleDefiReminders(defiReminderPlan());
}
function defiCancelReminders() { if (defiRemindAvailable()) Native.scheduleDefiReminders([]); }
// Défis à durée finis : fermés (lancement, retour, minuit, fusion), puis rappels replanifiés
function defiRefresh() {
  if (defiCloseFinished(data)) save();
  defiPlanReminders();
}
onAccountChange(kind => { if (kind === 'merged') defiPlanReminders(); });   // lancement et retour : js/app/init.js

// ── Actions ─────────────────────────────────────────────────

registerActions({
  'defi-new': () => defiNew(),
  'defi-open': (e, el) => navigate(makeRoute('defi', el.dataset.id)),
  'defi-ended': () => navigate('defis-ended'),
  'defi-add': (e, el) => defiAddNow(el.dataset.id, Number(el.dataset.n), el.dataset.day),
  'defi-other': async (e, el) => {
    const c = defiGet(data, el.dataset.id);
    if (!c) return;
    const n = await defiOtherDialog(c, { title: t('challenge.addTitle', { name: defiNameShown(c) }) });
    if (n) defiAddNow(c.id, n, el.dataset.day);
  },
  'defi-undo': (e, el) => defiUndoNow(el.dataset.id),
  'defi-month': (e, el) => { defiMonthShown = { id: el.dataset.id, month: el.dataset.month }; haptic(); render(); },
  'defi-day': (e, el) => defiDaySheet(el.dataset.id, el.dataset.day),
  'defi-edit': (e, el) => defiEditSheet(el.dataset.id),
  'defi-pause': (e, el) => {
    const c = defiGet(data, el.dataset.id);
    if (!c) return;
    const on = !defiPaused(c);
    if (!defiPause(data, c.id, on)) return;
    save(); haptic(); render(); defiPlanReminders();
    announce(t(on ? 'challenge.pausedSpoken' : 'challenge.resumedSpoken'));
  },
  'defi-stop': async (e, el) => {
    const c = defiGet(data, el.dataset.id);
    if (!c) return;
    const v = await dialog({ type: 'sheet', title: t('challenge.stopTitle', { name: defiNameShown(c) }), message: t('challenge.stopMsg'),
      actions: [{ label: t('challenge.stop'), value: 'stop', style: 'destructive' }, { label: t('common.cancel'), style: 'cancel' }] });
    if (v !== 'stop' || !defiStop(data, c.id)) return;
    save(); haptic(); defiPlanReminders();
    goBack();
    showToast(t('challenge.stoppedToast', { name: defiNameShown(c) }), { action: t('challenge.undo'), onAction: () => { defiResume(data, c.id); save(); render(); defiPlanReminders(); } });
  },
  'defi-restart': (e, el) => {
    if (!defiResume(data, el.dataset.id)) { dialog({ title: t('challenge.maxTitle', { n: DEFI_MAX }), message: t('challenge.maxMsgRestart'), actions: [{ label: t('common.ok'), style: 'preferred' }] }); return; }
    save(); haptic(); render(); defiPlanReminders();
  },
  'defi-delete': async (e, el) => {
    const c = defiGet(data, el.dataset.id);
    if (!c) return;
    const v = await dialog({ type: 'sheet', title: t('challenge.deleteTitle', { name: defiNameShown(c) }), message: t('challenge.deleteMsg', { device: thisPhone() }),
      actions: [{ label: t('challenge.delete'), value: 'del', style: 'destructive' }, { label: t('common.cancel'), style: 'cancel' }] });
    if (v !== 'del') return;
    const before = defiDelete(data, c.id);
    if (!before) return;
    save(); haptic(); goBack();
    showToast(t('challenge.deletedToast', { name: defiNameShown(c) }), { action: t('challenge.undo'), onAction: () => { data.defis[c.id] = { ...before, at: Date.now() }; save(); render(); } });
  },
});
