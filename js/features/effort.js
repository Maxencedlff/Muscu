// ═══════════════════════════════════════════════════════════
//  Chrono d'effort : séries mesurées en durée (gainage, chaise, L-sit, suspension…)
//  ▶ sur la série en cours → préparation → effort → série validée → repos lancé tout seul
// ═══════════════════════════════════════════════════════════
'use strict';

// État dans la séance (persisté avec elle, repris après un rechargement) :
// activeSession.effort = { ei, si, start, target, sides, side1Held?, side2Start? } : voir effortClock
// (js/data/effort-clock.js) ; sides = 2 pour un exercice tenu d'un côté puis de l'autre.
// kind 'tempo' : série guidée au tempo (effort-tempo.js) ; kind 'machine' : cardio sur machine (effort-machine.js)
// Tout se calcule depuis les horodatages : le chrono reste juste si l'app passe en arrière-plan.
let effortInterval = null;
let effortLastSecond = null;  // dernière seconde affichée (bips et annonces une seule fois)
let effortLastCue = null;     // dernière consigne d'un maintien guidé (annoncée une seule fois)

// Effort encore valable (série existante, à faire, mesurée en durée) ; sinon il est abandonné
function effortStillValid() {
  const e = activeSession?.effort;
  const ex = e && activeSession.exercises[e.ei], s = ex?.sets[e.si];
  const m = measureOf(ex);
  // Second côté seul (only2) : la série est validée, son second côté reste à faire
  if (e?.only2) return !!(s?.done && hasSide2(s) && !s.side2.done && Number.isFinite(e.start) && e.kind === 'tempo' && e.tempo && m === 'reps');
  if (e?.kind === 'machine') return !!(s && !s.done && Number.isFinite(e.start) && hasMachineClock(ex) && e.cur && e.log);
  return !!(s && !s.done && Number.isFinite(e.start) && (e.kind === 'tempo' ? m === 'reps' && e.tempo : m === 'time'));
}

function effortSheetHtml() {
  const e = activeSession.effort, ex = activeSession.exercises[e.ei];
  return `
    <div class="rs rs--effort">
      <div class="rs__top">
        <button class="rs__collapse rs__collapse--left" data-action="cancel-effort">Annuler</button>
        <h2 class="rs__title" tabindex="-1">${esc(ex.name)}</h2>
      </div>
      <div class="rs__ring">
        <svg class="rest-ring rest-ring--big" viewBox="0 0 220 220" aria-hidden="true">
          <circle cx="110" cy="110" r="100" class="rest-ring__track"/>
          <circle cx="110" cy="110" r="100" class="rest-ring__bar" stroke-dasharray="${RING_BIG}" stroke-dashoffset="${RING_BIG}"/>
        </svg>
        <div class="rs__center">
          <div class="rs__time num" role="timer" aria-live="off" id="effortTime"></div>
          <div class="rs__resume rs__resume--pair"><span id="effortSub"></span>${effortStepHtml(ex, e)}</div>
        </div>
      </div>
      <div class="rs__adj">
        <button class="rs__skip rs__done" data-action="stop-effort" id="effortStop">Arrêter</button>
      </div>
      ${e.kind === 'tempo' ? `<div class="rs__next">Tempo ${shortTempo(formatTempo(e.tempo))} · ${esc(tempoSentence(e.tempo, ex.name))}</div>`
        : ex.sets[e.si].prev?.reps ? `<div class="rs__next">Dernière fois : ${fmtSeconds(ex.sets[e.si].prev.reps)}</div>` : ''}
    </div>`;
}

// « Série 2 sur 3 » ; maintien guidé (vacuum) : « Maintien 2 sur 5 · 20 s »
// « Maintien 1 sur 5 » et « 15 s » sur deux lignes : en une seule, la ligne débordait sur l'anneau (panel 17/11)
function effortStepHtml(ex, e) {
  const n = setNoun(ex);
  const step = `${n[0].toUpperCase()}${n.slice(1)} ${e.si + 1} sur ${ex.sets.length}`;
  return `<span>${esc(step)}</span>${holdGuide(ex) && e.target ? `<span>${esc(fmtSeconds(e.target))}</span>` : ''}`;
}

function updateEffortUI() {
  if (!effortStillValid()) { cancelEffort(); return; }
  if (activeSession.effort.kind === 'tempo') { updateTempoUI(activeSession.effort); return; }
  if (activeSession.effort.kind === 'machine') { updateMachineUI(activeSession.effort); return; }
  const e = activeSession.effort, c = effortClock(e), two = e.sides === 2;
  const guide = holdGuide(activeSession.exercises[e.ei]), cue = holdCue(guide, c);   // maintien guidé (vacuum)
  const time = $('#effortTime'), sub = $('#effortSub'), bar = $('.sess-sheet--effort .rest-ring__bar'), stop = $('#effortStop');
  const sideTxt = two ? `Côté ${c.side} · ` : '';
  if (c.phase === 'prep') {
    if (time) time.textContent = String(c.prepLeft);
    if (sub) sub.textContent = cue || 'Mets-toi en position';
    if (stop) stop.textContent = 'Commencer';
    if (bar) bar.setAttribute('stroke-dashoffset', RING_BIG * (c.prepLeft / EFFORT_PREP_S));
  } else if (c.phase === 'switch') {
    if (time) time.textContent = String(c.switchLeft);
    if (sub) sub.textContent = 'Change de côté';
    if (stop) stop.textContent = 'Commencer';
    if (bar) bar.setAttribute('stroke-dashoffset', RING_BIG * (c.switchLeft / EFFORT_SWITCH_S));
  } else {
    if (time) time.textContent = fmtRest(e.target ? c.left : c.elapsed);
    if (sub) sub.textContent = cue || sideTxt + (e.target ? `Objectif ${fmtSeconds(e.target)}` : 'Chrono libre');
    if (stop) stop.textContent = two && c.side === 1 ? 'Côté suivant' : 'Arrêter';
    if (bar) bar.setAttribute('stroke-dashoffset', e.target ? RING_BIG * (1 - c.left / e.target) : 0);
  }
  // Bips (effortCuePlan, programmés d'avance) ; départs annoncés (VoiceOver) et marqués d'une vibration
  refreshCues();
  const key = effortKey(e, c);
  if (key !== effortLastSecond) {
    const [lastPhase, lastSide] = String(effortLastSecond || '').split(':');
    if (c.phase === 'switch' && lastPhase !== 'switch') { announce('Change de côté'); haptic(); }
    // Maintien guidé : chaque consigne de la préparation est dite une fois (« Expire tout ton air », « Rentre le nombril »)
    const lastCue = effortLastCue; effortLastCue = cue;
    if (guide && c.phase === 'prep' && cue !== lastCue) announce(cue);
    if (c.phase === 'effort' && lastPhase && (lastPhase !== 'effort' || lastSide !== String(c.side))) {
      announce(guide ? guide.start : two ? `Côté ${c.side}, vas-y` : 'Vas-y'); haptic();
      afterPaint(syncEffortActivity);   // écran verrouillé : décompte du côté qui commence
    }
    if (c.phase === 'effort' && e.target && c.left === 10 && e.target > 15) announce('10 secondes');
  }
  effortLastSecond = key;
  if (c.phase === 'done') finishEffort(c.endAt, e.side1Held != null ? Math.min(e.side1Held, e.target) : e.target);
}

// Seconde affichée d'un effort en durée (bips et annonces une seule fois par seconde)
function effortKey(e, c) {
  return `${c.phase}:${c.side}:${c.phase === 'prep' ? c.prepLeft : c.phase === 'switch' ? c.switchLeft : (e.target ? c.left : 'x')}`;
}
// Son du passage à une seconde : chaque seconde de préparation et de changement de côté, puis les 3 dernières
function effortMelody(e, c) {
  return c.phase === 'prep' || c.phase === 'switch' || (e.target && c.phase === 'effort' && c.left >= 1 && c.left <= 3) ? 'tick' : null;
}

// Sons du chrono en cours, calés sur ses horodatages et programmés d'avance (js/core/sound-cues.js) : un tic JS en
// retard ne décale plus un bip. Tempo : tempoCuePlan ; machine de cardio : aucun.
function effortCuePlan(from, to) {
  const e = activeSession?.effort;
  if (!e || !effortStillValid() || e.kind === 'machine') return [];
  if (e.kind === 'tempo') return tempoCuePlan(e, from, to);
  return cuesFromClock(t => { const c = effortClock(e, t); return { key: effortKey(e, c), melody: effortMelody(e, c) }; }, from, to);
}

// ▶ sur une série en durée : un seul chrono à la fois (un repos en cours s'arrête)
// Série validée dont le second côté reste à faire (✓ touché au premier bras) : ▶ de la ligne du second côté, guidé au
// tempo pour ce côté seul (tempoSide2Effort, js/features/effort-tempo.js)
function startEffort(ei, si) {
  const ex = activeSession?.exercises[ei], s = ex?.sets[si];
  const side2 = s?.done ? tempoSide2Effort(ex, s, ei, si) : null;
  if (!s || (s.done && !side2)) return;
  // Chrono déjà lancé sur cette série (feuille fermée d'un glissement, ▶ touché deux fois) : il est rouvert, pas relancé
  const cur = activeSession.effort;
  if ((cur?.kind === 'machine' || cur?.kind === 'tempo') && cur.ei === ei && cur.si === si && effortStillValid()) { openEffortSheet(); runEffortClock(); return; }
  if (restActive) { stopRest(); closeRestSheet(); removeRestUI(); }
  const target = num(s.reps, 1, MEASURES.time.max, true);
  // Machine de cardio : chrono qui part tout de suite (la machine tourne déjà), sans préparation
  activeSession.effort = side2 || tempoEffort(ex, s, ei, si) || machineEffort(ex, s, ei, si)
    || { ei, si, start: Date.now() + EFFORT_PREP_S * 1000, target, sides: bothSides(ex) ? 2 : 1 };
  effortLastSecond = null; effortLastCue = null;
  persistSession();
  haptic();
  openEffortSheet();
  runEffortClock();
}

function openEffortSheet() {
  if (activeSession.effort.kind === 'machine') { openMachineSheet(); return; }
  closeSessSheets();
  const root = openSessSheet({ cls: 'sess-sheet--effort', label: 'Chrono', html: effortSheetHtml() });
  root.style.setProperty('--cat-color', sessionMeta(activeSession.category, activeSession.programme).color);
  updateEffortUI();
}

function runEffortClock() {
  clearInterval(effortInterval);
  // Sons depuis le début de la préparation (son premier bip compris), jamais d'avant
  const e0 = activeSession.effort;
  startCueTimer('effort', effortCuePlan, Math.min(Date.now(), e0.start - (e0.prep || EFFORT_PREP_S) * 1000));
  // Tempo : 100 ms pour que les notes tombent juste au changement de phase
  effortInterval = setInterval(updateEffortUI, activeSession.effort.kind === 'tempo' ? 100 : 200);
  // App en arrière-plan : la notification annonce la fin de l'effort (le repos suit au retour)
  if (activeSession.effort.target) {
    const e = activeSession.effort, ex = activeSession.exercises[e.ei];
    const total = e.sides === 2 ? 2 * e.target + EFFORT_SWITCH_S : e.target;
    afterPaint(() => Native.scheduleRestEnd(e.start + total * 1000, `Repos ${fmtRest(exRest(ex))}`, `${ex.name} terminé`));
  }
}

function clearEffort() {
  clearInterval(effortInterval); effortInterval = null; effortLastSecond = null; effortLastCue = null;
  stopCueTimer('effort');
  if (activeSession) delete activeSession.effort;
}

// Fin de l'effort (objectif atteint ou « Arrêter ») : durée tenue enregistrée, série validée,
// repos calé sur la vraie fin de l'effort (si l'app revient en retard, le repos a déjà avancé)
// opts.undoSides : série au tempo d'un exercice à un bras passée par bras (finishTempo), défait par « Annuler »
function finishEffort(endAt, held, opts = {}) {
  if (!activeSession?.effort) return;               // déjà fini (horloge et retour au premier plan)
  const { ei, si, kind } = activeSession.effort;
  const guide = kind ? null : holdGuide(activeSession.exercises[ei]);
  clearEffort();                                     // d'abord : plus de seconde validation possible
  document.querySelector('.sess-sheet--effort')?._close?.();
  const s = activeSession.exercises[ei]?.sets[si];
  if (!s || s.done) return;
  const prevReps = s.reps;
  s.reps = String(Math.max(1, Math.round(held)));
  Native.cancelRestEnd();
  validateSet(ei, si, { restFrom: endAt, prevReps, ...(opts.undoSides ? { undoSides: opts.undoSides } : {}) });
  const ex = activeSession.exercises[ei], two = kind === 'tempo' && hasSide2(s);
  const side2 = two && s.side2.done ? `, ${sideWord(ex, 2)} ${s.side2.reps}` : two ? `, au tour ${sideFem(ex) ? 'de la' : 'du'} ${sideWord(ex, 2)}` : '';
  announce(kind !== 'tempo' ? `${guide ? guide.end : 'Terminé'}, ${fmtSeconds(s.reps)} tenues`
    : two ? `Terminé, ${sideWord(ex, 1)} ${s.reps}${side2}` : `Terminé, ${s.reps} reps`);
}

// Bouton du bas : « Commencer » (passe la préparation ou le changement de côté), « Côté suivant »
// (chrono libre à deux côtés), « Arrêter » (fin anticipée : le temps tenu est enregistré)
// Le bouton change de sens sous le doigt (« Commencer » devient « Arrêter » ou « Bras suivant ») : il reste inactif le
// temps du changement, un second toucher juste après le premier (double toucher, doigt qui rebondit) ne fait donc
// jamais l'action suivante (scripts bugs du 08/12)
const EFFORT_STOP_HOLD_MS = 400;
function stopEffortEarly() {
  stopEffortStep();
  const b = activeSession?.effort && $('#effortStop');
  if (!b || b.disabled) return;
  b.disabled = true;
  setTimeout(() => { b.disabled = false; }, EFFORT_STOP_HOLD_MS);
}
function stopEffortStep() {
  const e = activeSession?.effort;
  if (!e) return;
  if (e.kind === 'tempo') { stopTempoEarly(e); return; }
  if (e.kind === 'machine') { stopMachine(e); return; }
  const c = effortClock(e), now = Date.now();
  if (c.phase === 'prep') { e.start = now; }
  else if (c.phase === 'switch') {
    if (e.target) e.start = now - (e.target + EFFORT_SWITCH_S) * 1000;   // côté 2 démarre maintenant
    else e.side2Start = now;
  } else if (e.sides === 2 && c.side === 1) {
    // Côté 1 terminé avant l'objectif (ou chrono libre) : on garde le temps tenu, puis changement de côté
    e.side1Held = c.elapsed;
    if (e.target) e.start = now - e.target * 1000;
    else e.side2Start = now + EFFORT_SWITCH_S * 1000;
  } else {
    // Fin : avec deux côtés, la série vaut le côté le plus faible
    const held = e.sides === 2 && e.side1Held != null ? Math.min(e.side1Held, c.elapsed) : c.elapsed;
    finishEffort(now, held);
    return;
  }
  persistSession(); updateEffortUI();
}

function cancelEffort() {
  if (!activeSession?.effort) return;
  clearEffort();
  Native.cancelRestEnd();
  if (!restActive) endRestActivity();
  document.querySelector('.sess-sheet--effort')?._close?.();
  persistSession();
}

// Séance restaurée (rechargement, mise à jour à chaud) : effort repris, ou terminé s'il l'est déjà
function resumeEffort() {
  if (!activeSession?.effort) return;
  if (!effortStillValid()) { clearEffort(); persistSession(); return; }
  if (activeSession.effort.kind === 'tempo') {   // pas de guidage sans l'app : reprise à la répétition atteinte
    const e = activeSession.effort;
    if (!e.pausedRep) pauseTempo(e);
    resumeTempoAfterPause(e); openEffortSheet(); runEffortClock(); return;
  }
  if (activeSession.effort.kind === 'machine') { openEffortSheet(); runEffortClock(); return; }   // chrono ou bilan, là où il en était
  const c = effortClock(activeSession.effort);
  if (c.phase === 'done') { const e = activeSession.effort; finishEffort(c.endAt, e.side1Held != null ? Math.min(e.side1Held, e.target) : e.target); return; }
  openEffortSheet();
  runEffortClock();
}

// Retour au premier plan : l'effort fini pendant l'absence est validé à son heure de fin
document.addEventListener('visibilitychange', () => {
  const e = activeSession?.effort;
  if (!e) return;
  if (e.kind === 'tempo') { if (document.visibilityState === 'hidden') pauseTempo(e); else { resumeTempoAfterPause(e); runEffortClock(); updateEffortUI(); } return; }
  if (document.visibilityState === 'visible') updateEffortUI();
});

registerActions({
  'start-effort': (e, el) => startEffort(parseInt(el.dataset.ei), parseInt(el.dataset.si)),
  'stop-effort': () => stopEffortEarly(),
  'cancel-effort': () => (activeSession?.effort?.kind === 'machine' ? cancelMachine(activeSession.effort) : cancelEffort()),
});
