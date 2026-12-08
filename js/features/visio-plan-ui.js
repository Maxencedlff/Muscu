// ═══════════════════════════════════════════════════════════
//  Visios planifiées dans l'app (docs/VISIO.md) : le coach propose un créneau depuis la fiche de l'élève, l'élève
//  accepte ou refuse dans Mon coach, rappels locaux 10 min avant et à l'heure, puis « Rejoindre » de 10 min avant à
//  30 min après la fin prévue. Logique : js/data/visio.js ; écran d'appel : js/features/visio-ui.js.
// ═══════════════════════════════════════════════════════════
'use strict';

const VISIO_PLAN_SHOWN = 5;   // visios listées par conversation
let visioRemindSig = null;    // dernier jeu de rappels envoyé à iOS (rien n'est reprogrammé s'il n'a pas changé)

// Visios prévues d'une conversation, une carte par visio avec ce qu'on peut y faire
function visioPlanHtml(key, now = Date.now()) {
  const list = visioScheduled(visio.calls, key, now).slice(0, VISIO_PLAN_SHOWN);
  if (!list.length) return '';
  const rows = list.map(c => {
    const id = esc(c.id), here = c.state === 'live' ? ' · déjà commencée' : '';
    const info = `<div class="cell visio-slot__info"><span class="cell__body"><span class="cell__title num">${esc(visioWhenText(c, now))}</span><span class="cell__sub">${esc(visioStateText(c, now))}${here}</span></span></div>`;
    let acts = '';
    if (c.state === 'proposed' && !c.asCoach) {
      acts = `<button class="cell cell--action" data-action="visio-accept" data-id="${id}">${icon('checkmark', 20)}<span>Accepter</span></button>
          <button class="cell cell--destructive" data-action="visio-decline" data-id="${id}">Refuser</button>`;
    } else if (['accepted', 'live'].includes(c.state) && visioJoinWindow(c, now)) {
      acts = `<button class="cell cell--action" data-action="visio-join" data-id="${id}">${icon('video', 20)}<span>Rejoindre la visio</span></button>`;
    }
    if (['proposed', 'accepted'].includes(c.state) && !(c.state === 'proposed' && !c.asCoach)) {
      acts += `<button class="cell cell--destructive" data-action="visio-cancel" data-id="${id}">Annuler la visio</button>`;
    }
    return `<div class="group visio-slot">${info}${acts}</div>`;
  }).join('');
  return `<div class="group-title">Visios prévues</div>${rows}`;
}

// Rappels locaux des visios acceptées (seulement si la liste a changé)
function visioReminders() {
  if (!Native.isNative || typeof Native.scheduleVisioReminders !== 'function') return;
  const plan = visioAvailable() ? visioReminderPlan(visio.calls, key => visioName(key)) : [];
  const sig = JSON.stringify(plan.map(n => [n.id, n.at, n.title]));
  if (sig === visioRemindSig) return;
  visioRemindSig = sig;
  Native.scheduleVisioReminders(plan);
}

// Prévenir l'autre (s'il a l'app ou le site ouvert) qu'une visio a changé : il relit sa liste
function visioNudge(call) { if (call?.with) visioRingSend(sb, call.with, { t: 'answered', call: call.id }); }
const visioCallById = id => visio.calls.find(c => c.id === id) || null;

// Coach : proposer un créneau (date, heure, durée), demain à la même heure ronde par défaut
async function visioProposeSheet(uid) {
  const d = new Date(Date.now() + 86400_000);
  d.setMinutes(0, 0, 0);
  const day = localISO(d.getTime()), time = `${String(d.getHours()).padStart(2, '0')}:00`;
  const durations = VISIO_DURATIONS.map(m => `<option value="${m}"${m === 30 ? ' selected' : ''}>${m} min</option>`).join('');
  const body = `
    <div class="plan-form visio-form">
      <div class="plan-form__row"><label class="plan-form__label" for="visioDay">Jour</label>
        <input type="date" id="visioDay" class="date-input" value="${day}" min="${localISO(Date.now())}"></div>
      <div class="plan-form__row"><label class="plan-form__label" for="visioTime">Heure</label>
        <input type="time" id="visioTime" class="date-input" value="${time}"></div>
      <label class="plan-form__row"><span class="plan-form__label">Durée</span>
        <select id="visioDur" class="plan-form__select">${durations}</select></label>
      <p class="plan-form__hint" id="visioErr" role="alert"></p>
      <p class="plan-form__hint">${esc(visioName(uid))} reçoit la proposition dans l'app et l'accepte ou la refuse. Une fois acceptée, vous recevez tous les deux un rappel 10 minutes avant.</p>
    </div>`;
  await sheet({ title: 'Proposer une visio', confirm: 'Proposer', body,
    onConfirm: async panel => {
      const [y, mo, da] = $('#visioDay', panel).value.split('-').map(Number), [h, mi] = $('#visioTime', panel).value.split(':').map(Number);
      const at = new Date(y, (mo || 1) - 1, da || 1, h || 0, mi || 0).getTime(), dur = Number($('#visioDur', panel).value);
      const err = $('#visioErr', panel);
      const problem = visioSlotProblem(at, dur, visio.calls);
      if (problem) { err.textContent = visioErrorText(problem === 'overlap' ? 'overlap' : 'invalid_slot'); return false; }
      const r = await visioPropose(uid, at, dur);
      if (!r.ok) { err.textContent = visioErrorText(r.kind); return false; }
      visioNudge(r.call);
      Native.requestNotificationPermission?.();
      haptic('success');
      announce('Visio proposée');
      return true;
    } });
}

async function visioRespondFlow(id, accept) {
  const r = await visioRespond(id, accept);
  if (!r.ok) { showToast(visioErrorText(r.kind), { error: true }); visioRefresh(); return; }
  visioNudge(r.call);
  if (accept) { await Native.requestNotificationPermission?.(); visioRemindSig = null; visioReminders(); }
  haptic(accept ? 'success' : 'light');
  announce(accept ? 'Visio acceptée' : 'Visio refusée');
}
async function visioCancelFlow(id) {
  const c = visioCallById(id);
  if (!c) return;
  const ok = await dialog({ type: 'sheet', title: 'Annuler cette visio ?', message: `${visioWhenText(c)}. ${visioName(visioKeyOf(c))} le verra dans l'app.`,
    actions: [{ label: 'Annuler la visio', value: true, style: 'destructive' }, { label: 'Garder', style: 'cancel' }] });
  if (ok !== true) return;
  const r = await visioCancel(id);
  if (!r.ok) { showToast(visioErrorText(r.kind), { error: true }); return; }
  visioNudge(c);
  announce('Visio annulée');
}
async function visioJoinFlow(id) {
  if (visioLive) return;
  const r = await visioJoin(id);
  if (!r.ok || !r.call) { visioRefusal(r.kind, visioCallById(id)?.asCoach); visioRefresh(); return; }
  visioNudge(r.call);
  visioOpen(r.call, { instant: false });
}

// Toucher d'un rappel (« Visio avec … maintenant ») : la conversation s'ouvre là où est « Rejoindre », et le bouton de
// CET appel reçoit le focus dès qu'il est affiché (liste relue au lancement : 20 s au plus)
let visioFocusCall = null;   // { id, until }
function visioReminderOpen({ call, key }) {
  if (!VISIO_UUID.test(call) || (key !== CHAT_COACH && !VISIO_UUID.test(key))) return;
  visioFocusCall = { id: call, until: Date.now() + 20_000 };
  openPushTarget({ kind: 'visio_reminder', ref: key });
  visioFocusJoin();
}
function visioFocusJoin() {
  const f = visioFocusCall;
  if (!f) return;
  if (Date.now() > f.until) { visioFocusCall = null; return; }
  requestAnimationFrame(() => {
    const b = document.querySelector(`[data-action="visio-join"][data-id="${f.id}"]`);
    if (!b || visioFocusCall !== f) return;
    visioFocusCall = null;
    b.scrollIntoView({ block: 'center' });
    b.focus({ preventScroll: true });
  });
}
// Abonné une fois tous les scripts lus (openPushTarget est dans js/features/push-ui.js, chargé après)
document.addEventListener('DOMContentLoaded', () => Native.onVisioReminderTap?.(visioReminderOpen));

onCoachChange(() => { visioReminders(); visioFocusJoin(); });

registerActions({
  'visio-propose': (e, el) => { visioProposeSheet(el.dataset.key); },
  'visio-accept': (e, el) => { visioRespondFlow(el.dataset.id, true); },
  'visio-decline': (e, el) => { visioRespondFlow(el.dataset.id, false); },
  'visio-cancel': (e, el) => { visioCancelFlow(el.dataset.id); },
  'visio-join': (e, el) => { visioJoinFlow(el.dataset.id); },
});
