// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : planning de l'élève modifiable (audit « coach pressé » du 04/12/2026, n° 15 ; contrat :
//  docs/COACH_SUIVI.md, « Planification »). Avant : la phase en cours en lecture seule dans l'en-tête de la fiche.
//
//  - Fiche, onglet Semaines, en tête du panneau de droite : « Planning » (phases en cours et à venir, puis les 3
//    dernières terminées), « Ajouter une phase ». Une phase touchée s'ouvre dans un dialogue : objectif, nom, début,
//    durée en semaines (fin calculée), programme, note (jamais vue par l'élève), « Supprimer la phase ».
//  - Logique et bornes de l'app, jamais recopiées (js/data/coach-plan.js : planSaveArgs, planOverlap, planNextStart,
//    phaseProgress, cleanPlanPhases) ; mêmes RPC (coach_plan_save, coach_plan_delete), qui rendent toutes les phases
//    de l'élève. Serveur sans la planification (coach_plans illisible) : rien ne s'affiche.
//  Couleur d'un objectif : une classe (ph-g-<objectif>, css/desk-phases.css), la CSP interdit les styles en ligne.
// ═══════════════════════════════════════════════════════════
'use strict';

let deskPhBusy = false;

// view : état de main.js (absent des tests unitaires, qui dessinent la fiche sans lui : rien d'affiché)
const deskPhasesOf = id => (typeof view !== 'undefined' && view.dash?.plans ? view.dash.plans[id] || [] : null);
const deskPhDot = goal => `<span class="ph-dot ph-g-${esc(planGoal(goal).goal)}" aria-hidden="true"></span>`;

// Section « Planning » de l'onglet Semaines ; '' sur un serveur sans planification
function deskPhasesHtml(r, now = Date.now()) {
  const phases = deskPhasesOf(r.id);
  if (!phases) return '';
  const today = localISO(now), list = planSorted(phases);
  const live = list.filter(p => phaseProgress(p, today).status !== 'done');
  const done = list.filter(p => phaseProgress(p, today).status === 'done').reverse().slice(0, 3);
  const row = p => {
    const st = phaseStatusText(p, today), sub = [phaseRangeText(p), p.progName ? `Programme : ${p.progName}` : ''].filter(Boolean).join(' · ');
    return `<li><button type="button" class="row ph-row" data-ph="edit" data-id="${p.id}" aria-label="${esc(`${phaseTitle(p)}, ${st}. ${sub}. Modifier`)}">
      ${deskPhDot(p.goal)}<span class="grow"><b>${esc(phaseTitle(p))}</b><span class="t2 blk">${esc(sub)}</span></span><span class="v">${esc(st)}</span><span class="chev">${deskIcon('chevron', 'sm')}</span></button></li>`;
  };
  return `<section class="gblock" aria-labelledby="h-plan"><h2 class="gh" id="h-plan">Planning</h2>
    <ul class="group" aria-labelledby="h-plan">${live.map(row).join('')}${done.length ? `<li class="ph-sep t2">Terminées</li>${done.map(row).join('')}` : ''}
      <li><button type="button" class="row act" data-ph="add" ${deskPhBusy ? 'disabled' : ''}>${deskIcon('plus', 'sm')}<span class="grow">Ajouter une phase</span></button></li></ul>
    <div class="gfoot">${esc(r.name)} voit ses phases dans l'app, sans tes notes.</div></section>`;
}

// Dialogue d'une phase (phase null : nouvelle). Échap ou Annuler ferment sans rien changer.
function deskPhaseDialog(id, phase = null) {
  const phases = deskPhasesOf(id) || [], name = view.dash?.rows?.find(x => x.id === id)?.name || 'ton élève';
  const today = localISO(Date.now());
  const f = phase ? { ...phase } : { id: null, goal: 'bulk', name: '', start: planNextStart(phases, today), weeks: 8, progName: '', note: '' };
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm ph-dlg';
  dlg.setAttribute('aria-labelledby', 'ph-t');
  dlg.innerHTML = `<h2 id="ph-t" class="dlg-t">${phase ? 'Modifier la phase' : `Nouvelle phase pour ${esc(name)}`}</h2>
    <form class="vs-form" method="dialog" novalidate>
      <label class="fld"><span>Objectif</span><select id="ph-goal" class="vs-sel">${PLAN_GOALS.map(g => `<option value="${g.goal}"${g.goal === f.goal ? ' selected' : ''}>${esc(g.label)}</option>`).join('')}</select></label>
      <label class="fld"><span>Nom <span class="t2">(facultatif)</span></span><input type="text" id="ph-name" maxlength="${PLAN_NAME_MAX}" value="${esc(f.name || '')}" placeholder="${esc(planGoal(f.goal).label)}" autocomplete="off"></label>
      <div class="ph-two">
        <label class="fld"><span>Début</span><input type="date" id="ph-start" required value="${esc(f.start)}"></label>
        <label class="fld"><span>Durée en semaines</span><input type="number" id="ph-weeks" required min="1" max="${PLAN_MAX_WEEKS}" step="1" inputmode="numeric" value="${f.weeks}"></label>
      </div>
      <p class="dlg-p muted num" id="ph-end" aria-live="polite"></p>
      <label class="fld"><span>Programme <span class="t2">(facultatif)</span></span><input type="text" id="ph-prog" maxlength="${PLAN_PROG_MAX}" value="${esc(f.progName || '')}" placeholder="Ex : Sèche 4 jours" autocomplete="off"></label>
      <label class="fld sm"><span>Note</span><textarea id="ph-note" rows="3" maxlength="${PLAN_NOTE_MAX}" placeholder="Facultatif" aria-describedby="ph-note-h">${esc(f.note || '')}</textarea>
        <span class="t2" id="ph-note-h">Visible par toi uniquement. N'y note pas de données de santé.</span></label>
      <p class="dlg-p ph-err" id="ph-err" role="alert"></p>
      <div class="dlg-f">${phase ? '<button type="button" class="btn link danger-t ph-del" data-cf="del">Supprimer la phase</button>' : ''}<button type="button" class="btn" data-cf="no">Annuler</button><button type="submit" class="btn fill">Enregistrer</button></div>
    </form>`;
  frTypoNode(dlg);
  document.body.appendChild(dlg);
  const $d = s => dlg.querySelector(s), err = $d('#ph-err');
  const read = () => ({ id: f.id, goal: $d('#ph-goal').value, name: $d('#ph-name').value, start: $d('#ph-start').value,
    weeks: Number($d('#ph-weeks').value), progName: $d('#ph-prog').value, note: $d('#ph-note').value });
  const refresh = () => {
    const v = read();
    $d('#ph-name').placeholder = planGoal(v.goal).label;
    $d('#ph-end').textContent = planDayNum(v.start) !== null && Number.isInteger(v.weeks) && v.weeks >= 1 && v.weeks <= PLAN_MAX_WEEKS
      ? `Fin le ${fmtDate(planTs(planAddDays(v.start, v.weeks * 7 - 1)), 'day')}` : '';
  };
  dlg.addEventListener('input', refresh);
  dlg.addEventListener('change', refresh);
  dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-cf]');
    if (!b) return;
    if (b.dataset.cf === 'no') { dlg.close(); return; }
    dlg.close();
    if (!(await deskConfirm({ title: 'Supprimer cette phase ?', text: `${phaseTitle(phase)}, ${phaseRangeText(phase).toLowerCase()}.`, ok: 'Supprimer', danger: true }))) return;
    deskPhaseSend(id, 'coach_plan_delete', { student: id, phase_id: phase.id }, 'Phase supprimée');
  });
  dlg.addEventListener('close', () => dlg.remove());
  $d('form').addEventListener('submit', async e => {
    e.preventDefault();
    const v = read();
    const a = planSaveArgs(id, v);
    if (a.error) { err.textContent = a.error === 'start' ? 'Choisis une date de début.' : a.error === 'weeks' ? `Durée : de 1 à ${PLAN_MAX_WEEKS} semaines.` : deskErrorText(a.error === 'too_long' ? 'too_long' : 'invalid_phase'); return; }
    const other = planOverlap(phases, v);
    if (other) { err.textContent = `Chevauche « ${phaseTitle(other)} » (${phaseRangeText(other).toLowerCase()}) : change la date ou la durée.`; return; }
    const ok = await deskPhaseSend(id, 'coach_plan_save', a.args, phase ? 'Phase modifiée' : 'Phase ajoutée', err);
    if (ok) dlg.close();
  });
  refresh();
  dlg.showModal();
  $d('#ph-goal').focus();
}

// Enregistrement ou suppression : le serveur rend toutes les phases de l'élève → tableau de bord et semaines recalculés
async function deskPhaseSend(id, fn, args, okText, errEl = null) {
  if (deskPhBusy) return false;
  deskPhBusy = true;
  const r = await deskRpc(fn, args);
  deskPhBusy = false;
  if (!r.ok) {
    if (r.kind === 'signed_out') { deskEndSession(); return false; }
    if (errEl) errEl.textContent = deskErrorText(r.kind); else deskToast(deskErrorText(r.kind));
    return false;
  }
  if (view.dash) {
    view.dash.plans = { ...(view.dash.plans || {}), [id]: cleanPlanPhases(r.data, true) };
    view.dash.rows = deskStudentRows({ ...view.dash, now: Date.now() });
  }
  deskRender();
  deskToast(okText);
  if (deskRoute().id === id) deskOpenStudent(id, { force: true });   // semaines : la phase de chaque semaine
  return true;
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-ph]');
  if (!el || el.closest('dialog') || deskRoute().name !== 'student') return;
  const id = deskRoute().id;
  if (el.dataset.ph === 'add') deskPhaseDialog(id);
  else if (el.dataset.ph === 'edit') {
    const p = (deskPhasesOf(id) || []).find(x => String(x.id) === el.dataset.id);
    if (p) deskPhaseDialog(id, p);
  }
});
