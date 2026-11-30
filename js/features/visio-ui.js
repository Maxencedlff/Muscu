// ═══════════════════════════════════════════════════════════
//  Visio dans l'app (docs/VISIO.md) : cellule « Appel vidéo » de Mon coach et de la fiche d'un élève, appel qui
//  sonne, écran d'appel (js/ui/visio-view.js), arrière-plan, Signaler et Bloquer depuis l'appel.
//  Logique : js/data/visio.js (serveur, règles) et js/data/visio-rtc.js (WebRTC, canal Realtime).
// ═══════════════════════════════════════════════════════════
'use strict';

let visioLive = null;     // appel ouvert : { id, key, other, name, call, view, el }
let visioRinging = null;  // appel qui sonne chez moi : { id, view, el, timer }
let visioRingOff = null;  // ferme l'écoute de mon canal « ça sonne »
let visioRingUser = null;

// Nom et compte de l'autre pour une conversation (clé des messages)
function visioPerson(key) { return key === CHAT_COACH ? myCoach() : coachStudent(key); }
function visioName(key) { const p = visioPerson(key); return p ? personName(p) : (key === CHAT_COACH ? myCoachWord('ton') : 'ton élève'); }
function visioOther(key) { return visioPerson(key)?.user_id || null; }

// Identifiants TURN de cet appel (fonction Edge visio-turn) ; lève { kind: 'not_found' } si l'appel n'est plus joignable
async function visioFetchIce(callId) {
  const { data, error } = await sb.functions.invoke('visio-turn', { body: { call_id: callId } });
  if (error) { const e = new Error('visio-turn'); e.kind = await visioTurnErrorKind(error); throw e; }
  return data;
}
// Refus de visio-turn : not_found (404), call_limit (403), quota (503 { error: 'quota' } : plafond du mois), sinon server
async function visioTurnErrorKind(error) {
  const status = error?.context?.status;
  if (status === 404) return 'not_found';
  if (status === 403) return 'call_limit';
  let body = null;
  try { body = await error.context.json(); } catch { /* corps illisible */ }
  return body?.error === 'quota' ? 'quota' : 'server';
}

// ── Cellule de Mon coach et de la fiche d'un élève ──────────

function visioCellHtml(key) {
  if (!visioAvailable() || !visioOther(key)) return '';
  const name = esc(visioName(key));
  return `
        <div class="group visio-group">
          <button class="cell cell--action visio-call-cell" data-action="visio-call" data-key="${esc(key)}">${icon('video', 20)}<span>Appel vidéo</span></button>
          ${key === CHAT_COACH ? '' : `<button class="cell cell--action visio-propose-cell" data-action="visio-propose" data-key="${esc(key)}">${icon('calendar', 20)}<span>Proposer une visio</span></button>`}
        </div>
        ${visioPlanHtml(key)}
        <div class="group-foot">Ça sonne chez ${name} si ${key === CHAT_COACH ? 'l\'app ou son site de coach est ouvert' : 'l\'app est ouverte'}. La vidéo va directement de ton appareil au sien, chiffrée de bout en bout, et n'est jamais enregistrée.</div>`;
}

// ── Écran d'appel ───────────────────────────────────────────

function visioLayer(cls) {
  const el = document.createElement('div');
  el.className = cls;
  document.body.appendChild(el);
  const app = $('#app');
  if (app) app.inert = true;
  return el;
}
function visioUnlayer() {
  if (visioLive || visioRinging) return;
  const app = $('#app');
  if (app) app.inert = false;
}

// Ouvre l'écran d'appel pour une ligne du serveur (appel immédiat qui sonne chez l'autre, ou en cours)
function visioOpen(row, { instant }) {
  if (visioLive) return;
  const key = visioKeyOf(row), name = visioName(key), other = row.with;
  const el = visioLayer('visio-call');
  const live = visioLive = { id: row.id, key, other, name, el, call: null, view: null };
  holdSounds(true);   // aucun bip de l'app pendant l'appel (session audio d'iOS : le micro resterait coupé)
  live.view = visioViewMount(el, { name, asCoach: row.asCoach, canFlip: !!Native.isNative, canBlock: true,
    onHangup: () => visioHangupFlow(), onReport: () => visioReportFlow(), onBlock: () => visioBlockFlow() });
  live.call = visioCallOpen({ callId: row.id, asCoach: row.asCoach, instant, transport: visioRealtimeTransport(sb), fetchIce: visioFetchIce,
    onChange: st => { live.view.update(st); if (st.phase === 'ended') visioClosing(live, st); } });
  live.view.attach(live.call);
  live.view.update(live.call.state());
  haptic();
}
// Fin de l'appel : serveur prévenu, message de fin 1,5 s, puis l'écran se ferme
function visioClosing(live, st) {
  if (live.closing) return;
  live.closing = true;
  if (st.reason !== 'remote' && st.reason !== 'gone') visioHangup(live.id);
  if (st.reason === 'no-answer' || (st.reason === 'hangup' && !st.startedAt)) visioRingSend(sb, live.other, { t: 'cancel', call: live.id });
  if (st.reason === 'denied') showToast('Caméra ou micro refusés : autorise-les dans Réglages.', { error: true });
  setTimeout(() => {
    live.view.destroy();
    if (visioLive === live) { visioLive = null; holdSounds(false); }
    visioUnlayer();
    visioRefresh();
  }, 1500);
}
async function visioHangupFlow() { haptic(); await visioLive?.call?.hangup(); }

// Signaler depuis l'appel : l'appel continue (on peut raccrocher ensuite). Même signalement que la messagerie
// (report_chat : les 50 derniers messages sont joints ; la vidéo n'étant jamais enregistrée, rien de l'appel)
async function visioReportFlow() {
  const live = visioLive;
  if (!live) return;
  const reason = await dialog({ type: 'sheet', title: `Signaler ${live.name}`,
    message: `Pourquoi ? ${live.name} ne saura pas que c'est toi. Les 50 derniers messages sont joints pour l'équipe de modération. La vidéo n'est jamais enregistrée.`,
    actions: [...REPORT_REASONS.map(x => ({ label: x.label, value: x.reason })), { label: 'Annuler', style: 'cancel' }] });
  if (!reason || visioLive !== live) return;
  const r = await chatReport(live.key, reason);
  live.view.note(r.ok ? 'Signalement envoyé. Il sera traité sous 24 heures.' : r.kind === 'report_rate' ? socialErrorText(r.kind) : coachErrorText(r.kind));
  if (r.ok) haptic('success');
}
// Bloquer depuis l'appel : d'abord la question (rien n'est coupé si on annule), puis l'appel raccroché et le blocage
// fait (le serveur coupe aussi le suivi, 20261127010000_blocage_coupe_coach.sql)
async function visioBlockFlow() {
  const live = visioLive;
  if (!live) return;
  const ok = await blockCoachFlow(live.other, live.key);
  if (!ok || visioLive !== live) return;
  await live.call.hangup();
  const r = await socialBlock(live.other);
  socialToast(r, `${live.name} bloqué, suivi arrêté`);
  coachRefresh();
}

// Refus du serveur : le plafond du mois (texte long, et la solution : écrire) dans une alerte, le reste en toast
function visioRefusal(kind, asCoach) {
  if (kind === 'quota') { dialog({ title: 'Appels vidéo indisponibles', message: visioErrorText('quota', asCoach), actions: [{ label: 'OK', style: 'preferred' }] }); return; }
  showToast(visioErrorText(kind), { error: true });
}

// Lancer un appel immédiat
let visioStarting = false;   // double toucher : un seul appel
async function visioStartFlow(key) {
  if (visioLive || visioStarting) return;
  visioStarting = true;
  let r;
  try { r = await visioStart(key); } finally { visioStarting = false; }
  if (!r.ok || !r.call) { visioRefusal(r.kind, key !== CHAT_COACH); return; }
  visioRingSend(sb, r.call.with, { t: 'ring', call: r.call.id });
  visioOpen(r.call, { instant: true });
}

// ── Appel qui sonne chez moi ────────────────────────────────

function visioRingShow(row) {
  if (visioLive || visioRinging?.id === row.id) return;
  visioRingHide();
  const key = visioKeyOf(row);
  const el = visioLayer('visio-ring');
  const ring = visioRinging = { id: row.id, el, view: null, timer: null };
  ring.view = visioRingMount(el, { name: visioName(key),
    onAccept: () => visioRingAnswer(row, true), onDecline: () => visioRingAnswer(row, false) });
  ring.timer = setTimeout(() => { if (visioRinging === ring) visioRingHide(); }, Math.max(1000, VISIO_RING_MS - (Date.now() - row.createdAt)));
  // Sonnerie : les bips de l'app (réglage Son respecté) et une vibration, toutes les 3 s tant que ça sonne
  const tone = () => { haptic('medium'); playMelody('restCount'); };
  tone();
  ring.tone = setInterval(tone, 3000);
  announce(`${visioName(key)} t'appelle en vidéo`);
}
function visioRingHide() {
  const ring = visioRinging;
  if (!ring) return;
  clearTimeout(ring.timer);
  clearInterval(ring.tone);
  ring.view.destroy();
  visioRinging = null;
  visioUnlayer();
}
async function visioRingAnswer(row, accept) {
  const r = await visioAnswer(row.id, accept);
  visioRingHide();
  if (!r.ok) { showToast(r.kind === 'not_found' ? 'L\'appel est terminé.' : visioErrorText(r.kind), { error: true }); return; }
  visioRingSend(sb, row.with, { t: accept ? 'answered' : 'declined', call: row.id });
  if (accept) visioOpen(r.call || row, { instant: false });
}

// Message sur mon canal « ça sonne » : rien n'est cru, la liste est relue
let visioRingRefreshAt = 0, visioRingRefreshTimer = null;
function visioRingRefresh() {
  const wait = visioRingRefreshAt + 3000 - Date.now();
  if (wait > 0) { if (!visioRingRefreshTimer) visioRingRefreshTimer = setTimeout(() => { visioRingRefreshTimer = null; visioRingRefresh(); }, wait); return; }
  visioRingRefreshAt = Date.now();
  visioRefresh();
}
function visioOnRing(msg) {
  if (msg.t === 'declined' && visioLive?.id === msg.call) { visioLive.call.end('declined'); return; }
  if (msg.t === 'answered' && visioLive?.id === msg.call) visioLive.call.answered();
  if (msg.t === 'cancel' && visioRinging?.id === msg.call) visioRingHide();
  visioRingRefresh();
}
function visioCheckIncoming() {
  const row = visioAvailable() ? visioIncoming(visio.calls) : null;
  if (row) visioRingShow(row);
  else if (visioRinging && !visio.calls.some(c => c.id === visioRinging.id && c.state === 'ringing')) visioRingHide();
}

// Écoute ouverte tant que l'app est au premier plan, avec un compte qui a un coach ou des élèves
function visioSyncRing() {
  const role = typeof coachRole === 'function' ? coachRole() : {};
  const want = !!(account.user && sb && document.visibilityState === 'visible' && visio.available !== false && !chatHiddenByAge() && (role.isCoach || role.hasCoach));
  const uid = want ? account.user.id : null;
  if (uid === visioRingUser) return;
  visioRingOff?.();
  visioRingOff = uid ? visioRingListen(sb, uid, visioOnRing) : null;
  visioRingUser = uid;
}

// ── Arrière-plan : iOS coupe la caméra ──────────────────────

document.addEventListener('visibilitychange', () => {
  const live = visioLive;
  if (live && !live.closing) {
    if (document.visibilityState === 'hidden') live.call.suspend();
    else live.call.resume().then(back => { if (back) live.view.note('Ta caméra s\'est coupée pendant que l\'app était en arrière-plan. Elle a repris.'); });
  }
  visioSyncRing();
  if (document.visibilityState === 'visible' && account.user) visioRefresh({ minAge: 15_000 });
});

onAccountChange(() => {
  const id = account.user?.id || null;
  if (id === visio.userId) return;
  visioReset(id);
  if (visioLive) visioLive.call.end('gone');
  visioRingHide();
  visioSyncRing();
});
// État du coach relu (premier plan, onglet) : la visio suit, la cellule et l'écoute aussi
onCoachChange(() => {
  visioCheckIncoming();
  // L'autre a décroché (liste relue) : l'appel ne finit plus en « Pas de réponse »
  if (visioLive && visio.calls.some(c => c.id === visioLive.id && c.state === 'live')) visioLive.call.answered();
  visioSyncRing();
  // Première lecture seulement (jamais en boucle : une erreur attend le prochain premier plan)
  if (account.user && visio.available === null && !visio.loading && !visio.loadedAt && !visio.error && (coachRole().isCoach || coachRole().hasCoach)) visioRefresh();
});

registerActions({
  'visio-call': (e, el) => { visioStartFlow(el.dataset.key); },
});
