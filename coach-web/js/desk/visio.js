// ═══════════════════════════════════════════════════════════
//  Visio sur ordinateur (docs/VISIO.md) : bouton « Appel vidéo » de la fiche d'un élève, appel qui sonne quand un
//  élève appelle, écran d'appel commun avec l'app (js/ui/visio-view.js). Logique de l'app reprise telle quelle :
//  js/data/visio.js (serveur, règles) et js/data/visio-rtc.js (WebRTC, canal Realtime), avec deskRpc et le client du
//  site. Jamais dans l'app embarquée (iPad) : l'app a sa propre visio, et le cadre isolé n'a ni caméra ni micro.
// ═══════════════════════════════════════════════════════════
'use strict';

const deskVisioOpts = { rpc: (fn, args) => deskRpc(fn, args) };
const deskVs = { live: null, ring: null, ringOff: null, ringUser: null, timer: null };

const deskVisioOn = () => !!desk.user && !deskHosted() && visio.available !== false && typeof RTCPeerConnection === 'function';
const deskVisioName = uid => view.dash?.rows?.find(r => r.id === uid)?.name || 'ton élève';

// Boutons de l'en-tête de la fiche (à côté d'« Écrire »)
function deskVisioBtnHtml(r) {
  if (!deskVisioOn() || !r) return '';
  return `<button type="button" class="btn" data-vs="call" data-id="${esc(r.id)}">${deskIcon('video', 'sm')}Appel vidéo</button>
      <button type="button" class="btn" data-vs="propose" data-id="${esc(r.id)}">${deskIcon('calendar', 'sm')}Proposer une visio</button>`;
}
// Visios prévues avec cet élève, sous l'en-tête de la fiche (mêmes règles que l'app : visioScheduled, visioStateText)
function deskVisioPlanHtml(r, now = Date.now()) {
  if (!deskVisioOn() || !r) return '';
  const list = visioScheduled(visio.calls, r.id, now).slice(0, 5);
  if (!list.length) return '';
  const rows = list.map(c => {
    const join = ['accepted', 'live'].includes(c.state) && visioJoinWindow(c, now)
      ? `<button type="button" class="btn fill" data-vs="join" data-id="${esc(c.id)}">${deskIcon('video', 'sm')}Rejoindre</button>` : '';
    const cancel = ['proposed', 'accepted'].includes(c.state) ? `<button type="button" class="btn link" data-vs="cancel" data-id="${esc(c.id)}">Annuler</button>` : '';
    return `<li><div class="row"><span class="grow"><span class="strong num">${esc(visioWhenText(c, now))}</span> <span class="t2">${esc(visioStateText(c, now))}</span></span>${join}${cancel}</div></li>`;
  }).join('');
  return `<section class="vs-plan" aria-labelledby="vs-plan-h"><h2 class="gh" id="vs-plan-h">Visios prévues</h2><ul class="group">${rows}</ul></section>`;
}

// Proposer un créneau : jour, heure, durée (dialogue modal, Échap annule) ; demain à la même heure ronde par défaut
function deskVisioPropose(id) {
  const name = deskVisioName(id);
  const d = new Date(Date.now() + 86400_000);
  d.setMinutes(0, 0, 0);
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm vs-dlg';
  dlg.setAttribute('aria-labelledby', 'vs-dlg-t');
  dlg.innerHTML = `<h2 id="vs-dlg-t" class="dlg-t">Proposer une visio à ${esc(name)}</h2>
    <form class="vs-form" method="dialog">
      <label class="fld"><span>Jour</span><input type="date" id="vs-day" required value="${localISO(d.getTime())}" min="${localISO(Date.now())}"></label>
      <label class="fld"><span>Heure</span><input type="time" id="vs-time" required value="${String(d.getHours()).padStart(2, '0')}:00"></label>
      <label class="fld"><span>Durée</span><select id="vs-dur" class="vs-sel">${VISIO_DURATIONS.map(m => `<option value="${m}"${m === 30 ? ' selected' : ''}>${m} min</option>`).join('')}</select></label>
      <p class="dlg-p" id="vs-err" role="alert"></p>
      <p class="dlg-p muted">${esc(name)} reçoit la proposition dans l'app et l'accepte ou la refuse. Une fois acceptée, un rappel lui arrive 10 minutes avant.</p>
      <div class="dlg-f"><button type="button" class="btn" data-cf="no">Annuler</button><button type="submit" class="btn fill">Proposer</button></div>
    </form>`;
  document.body.appendChild(dlg);
  const err = dlg.querySelector('#vs-err');
  dlg.addEventListener('click', e => { if (e.target.closest('[data-cf="no"]')) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const [y, mo, da] = dlg.querySelector('#vs-day').value.split('-').map(Number), [h, mi] = dlg.querySelector('#vs-time').value.split(':').map(Number);
    const at = new Date(y, (mo || 1) - 1, da || 1, h || 0, mi || 0).getTime(), dur = Number(dlg.querySelector('#vs-dur').value);
    const problem = visioSlotProblem(at, dur, visio.calls);
    if (problem) { err.textContent = visioErrorText(problem === 'overlap' ? 'overlap' : 'invalid_slot'); return; }
    const r = await visioPropose(id, at, dur, deskVisioOpts);
    if (!r.ok) { if (r.kind === 'signed_out') return deskEndSession(); err.textContent = visioErrorText(r.kind); return; }
    visioRingSend(deskClient(), id, { t: 'answered', call: r.call.id });
    dlg.close();
    deskToast(`Visio proposée à ${name}`);
    deskRender();
  });
  dlg.showModal();
  dlg.querySelector('#vs-day').focus();
}
async function deskVisioCancel(callId) {
  const c = visio.calls.find(x => x.id === callId);
  if (!c || !(await deskConfirm({ title: 'Annuler cette visio ?', text: `${visioWhenText(c)}. ${deskVisioName(c.with)} le verra dans l'app.`, ok: 'Annuler la visio', danger: true }))) return;
  const r = await visioCancel(callId, deskVisioOpts);
  if (!r.ok) { deskToast(visioErrorText(r.kind)); return; }
  visioRingSend(deskClient(), c.with, { t: 'answered', call: callId });
  deskRender();
}
async function deskVisioJoin(callId) {
  if (deskVs.live) return;
  const r = await visioJoin(callId, deskVisioOpts);
  if (!r.ok || !r.call) { deskVisioRefusal(r.kind); visioRefresh(deskVisioOpts); return; }
  visioRingSend(deskClient(), r.call.with, { t: 'answered', call: callId });
  deskVisioOpen(r.call, { instant: false });
}

async function deskVisioIce(callId) {
  const { data, error } = await deskClient().functions.invoke('visio-turn', { body: { call_id: callId } });
  if (error) {
    const e = new Error('visio-turn'), status = error.context?.status;
    let body = null;
    try { body = await error.context.json(); } catch { /* corps illisible */ }
    e.kind = status === 404 ? 'not_found' : status === 403 ? 'call_limit' : body?.error === 'quota' ? 'quota' : 'server';
    throw e;
  }
  return data;
}
function deskVisioLayer() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  document.getElementById('app').inert = true;
  return el;
}
function deskVisioUnlayer() { if (!deskVs.live && !deskVs.ring) document.getElementById('app').inert = false; }

function deskVisioOpen(row, { instant }) {
  if (deskVs.live) return;
  const name = deskVisioName(row.with);
  const live = deskVs.live = { id: row.id, other: row.with, name, el: deskVisioLayer(), call: null, view: null, kind: row.kind, openedAt: Date.now(), caller: instant, token: null };
  live.stopToken = visioKeepToken(deskClient(), live);   // pour prévenir le serveur et l'élève si l'onglet se ferme
  live.view = visioViewMount(live.el, { name, asCoach: row.asCoach, canFlip: false, canBlock: true,
    onHangup: () => { if (!live.closing) live.call.hangup(); }, onReport: () => deskVisioReport(), onBlock: () => deskVisioBlock(),
    // Réduit : le site redevient utilisable, l'appel continue (barre « Revenir » en haut) ; rouvert : le site passe dessous
    onMinimize: mini => { if (deskVs.live === live) document.getElementById('app').inert = !mini || !!deskVs.ring; } });
  live.call = visioCallOpen({ callId: row.id, asCoach: row.asCoach, instant, transport: visioRealtimeTransport(deskClient()), fetchIce: deskVisioIce,
    // Appel de l'élève décroché ici : il a 30 s pour se montrer (app fermée ou suspendue pendant que ça sonnait)
    waitMs: !instant && row.kind === 'instant' ? VISIO_CALLER_WAIT_MS : 0,
    onChange: st => { visioRingbackFor(live, st); live.view.update(st); if (st.phase === 'ended') deskVisioClosing(live, st); } });
  live.view.attach(live.call);
  live.view.update(live.call.state());
}
// Fin : caméra, micro et liaison déjà arrêtés ; raccroché ici, l'écran se ferme tout de suite, sinon après le message de
// fin (1,5 s). Serveur (plusieurs essais) et élève (« ça sonne » cancel, en plus du « bye ») prévenus en tâche de fond.
function deskVisioClosing(live, st) {
  if (live.closing) return;
  live.closing = true;
  live.stopToken?.();
  if (visioSoundNow() === 'ringback') visioSoundStop();
  if (live.kind === 'instant') visioMarkEnded(live.id);
  if (st.reason !== 'remote' && st.reason !== 'gone') {
    visioHangupSoon(live.id, deskVisioOpts);
    visioRingSend(deskClient(), live.other, { t: 'cancel', call: live.id });
  }
  if (st.reason === 'denied') deskToast('Autorise la caméra et le micro pour coach.mdlf.app (icône à gauche de l\'adresse), puis rappelle.');
  const close = () => {
    live.view.destroy();
    if (deskVs.live === live) deskVs.live = null;
    deskVisioUnlayer();
    visioRefresh(deskVisioOpts);
  };
  if (st.reason === 'hangup') close(); else setTimeout(close, 1500);
}
function deskVisioAnswered() {
  const live = deskVs.live;
  if (!live) return;
  live.answered = true;
  if (visioSoundNow() === 'ringback') visioSoundStop();
  live.call.answered();
}

// Refus : le plafond du mois dans un dialogue (texte long, avec quoi faire), le reste en bandeau
function deskVisioRefusal(kind) {
  if (kind === 'quota') deskConfirm({ title: 'Appels vidéo indisponibles', text: visioErrorText('quota', true), ok: 'OK', cancel: false });
  else deskToast(visioErrorText(kind, true));
}
async function deskVisioCall(id) {
  if (deskVs.live || deskVs.starting) return;
  deskVs.starting = true;
  let r;
  try { r = await visioStart(id, deskVisioOpts); } finally { deskVs.starting = false; }
  if (!r.ok || !r.call) { if (r.kind === 'signed_out') return deskEndSession(); deskVisioRefusal(r.kind); return; }
  visioRingSend(deskClient(), r.call.with, { t: 'ring', call: r.call.id });
  deskVisioOpen(r.call, { instant: true });
}

// Signaler depuis l'appel : même signalement que la messagerie (les 50 derniers messages sont joints)
async function deskVisioReport() {
  const live = deskVs.live;
  if (!live) return;
  const reason = await deskChoose({ title: `Signaler ${live.name}`,
    text: `Pourquoi ? ${live.name} ne saura pas que c'est toi. Les 50 derniers messages sont joints pour l'équipe de modération. La vidéo n'est jamais enregistrée.`,
    options: REPORT_REASONS.map(x => [x.reason, x.label]), ok: 'Signaler', danger: true });
  if (!reason) return;
  const r = await chatReport(live.other, reason, { ...deskVisioOpts, reportAlert: deskReportAlert });
  live.view.note(r.ok ? 'Signalement envoyé. Il sera traité sous 24 heures.' : r.kind === 'report_rate' ? 'Déjà 10 signalements en 24 heures : réessaie demain.' : coachErrorText(r.kind));
}
// Bloquer depuis l'appel : raccroche, puis bloque (le blocage coupe le suivi, docs/COACH_WEB.md « Blocage »)
async function deskVisioBlock() {
  const live = deskVs.live;
  if (!live) return;
  const ok = await deskConfirm({ title: `Bloquer ${live.name} ?`,
    text: `L'appel s'arrête. Bloquer coupe le suivi : vos messages, programmes, bilans et partages sont retirés, et ${live.name} ne pourra plus t'appeler. Personne n'est averti.`,
    ok: 'Bloquer', danger: true });
  if (!ok) return;
  live.call.hangup();
  const r = await deskRpc('block_user', { target: live.other });
  deskToast(r.ok ? `${live.name} est bloqué.` : coachErrorText(r.kind));
  if (r.ok) deskRefresh({ force: true });
}

// ── Appel qui sonne (un élève m'appelle) ────────────────────

function deskVisioRingShow(row) {
  if (deskVs.ring?.id === row.id || visio.ended.has(row.id)) return;
  // Déjà en appel : l'élève entend « Occupé » au lieu d'attendre 45 s
  if (deskVs.live) { if (deskVs.live.id !== row.id) deskVisioBusy(row); return; }
  deskVisioRingHide();
  const ring = deskVs.ring = { id: row.id, el: deskVisioLayer(), view: null, timer: null };
  ring.view = visioRingMount(ring.el, { name: deskVisioName(row.with),
    onAccept: () => deskVisioAnswer(row, true), onDecline: () => deskVisioAnswer(row, false) });
  ring.timer = setTimeout(() => { if (deskVs.ring === ring) deskVisioRingHide(); }, visioRingLeft(row));
  // Onglet caché ou derrière une autre fenêtre : son titre alterne « Appel de lea » tant que ça sonne
  ring.title = document.title;
  ring.blink = setInterval(() => { document.title = document.title === ring.title ? `Appel de ${deskVisioName(row.with)}` : ring.title; }, 1000);
  // Sonnerie : le navigateur la refuse si la page n'a reçu aucun clic depuis son ouverture (règle d'autolecture de
  // Chrome et Safari) ; l'écran qui sonne le dit alors, le titre de l'onglet clignote quand même
  visioSoundPlay('ring', { onBlocked: () => { if (deskVs.ring === ring) ring.view.note('Sonnerie bloquée par le navigateur : clique une fois dans la page après l\'avoir ouverte pour l\'entendre.'); } });
  deskAnnounce(`${deskVisioName(row.with)} t'appelle en vidéo`);
}
function deskVisioRingHide() {
  const ring = deskVs.ring;
  if (!ring) return;
  clearTimeout(ring.timer);
  clearInterval(ring.blink);
  visioSoundStop();
  document.title = ring.title;
  ring.view.destroy();
  deskVs.ring = null;
  deskVisioUnlayer();
}
// Déjà en appel : refusé tout de suite, l'élève prévenu (« Occupé », puis le refus pour une app d'avant)
async function deskVisioBusy(row) {
  visioMarkEnded(row.id);
  visioDeclineSoon(row.id, deskVisioOpts);
  await visioRingSend(deskClient(), row.with, { t: 'busy', call: row.id });
  visioRingSend(deskClient(), row.with, { t: 'declined', call: row.id });
}
// Répondre : sonnerie arrêtée au clic, appel ouvert une fois le serveur d'accord. Refuser : écran fermé tout de suite,
// l'élève et le serveur prévenus ensuite
async function deskVisioAnswer(row, accept) {
  visioSoundStop();
  if (!accept) {
    visioMarkEnded(row.id);
    deskVisioRingHide();
    visioRingSend(deskClient(), row.with, { t: 'declined', call: row.id });
    visioDeclineSoon(row.id, deskVisioOpts);
    return;
  }
  const r = await visioAnswer(row.id, true, deskVisioOpts);
  deskVisioRingHide();
  if (!r.ok) { visioMarkEnded(row.id); deskToast(r.kind === 'not_found' ? 'L\'appel est terminé.' : visioErrorText(r.kind)); return; }
  visioRingSend(deskClient(), row.with, { t: 'answered', call: row.id });
  deskVisioOpen(r.call || row, { instant: false });
}
// Le site est celui du coach : seuls les appels de SES élèves y sonnent (un coach qui a lui-même un coach répond dans l'app)
function deskVisioCheck() {
  const row = deskVisioOn() ? visioIncoming(visio.calls.filter(c => c.asCoach)) : null;
  const live = deskVs.live;
  if (live && visio.calls.some(c => c.id === live.id && c.state === 'live')) deskVisioAnswered();
  // Appel immédiat fini au serveur (l'élève a raccroché, son « bye » perdu) : fin ici aussi
  const gone = live && !live.closing && live.kind === 'instant'
    ? visioGoneFromList(live.id, live.openedAt, visio.calls, visio.loadedFrom, { alone: !live.call.state().peer }) : null;
  if (gone) live.call.end(gone);
  if (row) deskVisioRingShow(row);
  else if (deskVs.ring && !visio.calls.some(c => c.id === deskVs.ring.id && c.state === 'ringing')) deskVisioRingHide();
}
// Relecture sur « ça sonne » : au plus toutes les 3 s, la dernière jamais perdue (un flot de messages n'épuise pas le quota)
function deskVisioRingRefresh() {
  const wait = (deskVs.refreshAt || 0) + 3000 - Date.now();
  if (wait > 0) { if (!deskVs.refreshTimer) deskVs.refreshTimer = setTimeout(() => { deskVs.refreshTimer = null; deskVisioRingRefresh(); }, wait); return; }
  deskVs.refreshAt = Date.now();
  visioRefresh(deskVisioOpts);
}
function deskVisioOnRing(msg) {
  if (msg.t === 'busy' && deskVs.live?.id === msg.call) { deskVs.live.call.end('busy'); return; }
  if (msg.t === 'declined' && deskVs.live?.id === msg.call) { deskVs.live.call.end('declined'); return; }
  if (msg.t === 'answered' && deskVs.live?.id === msg.call) deskVisioAnswered();
  // cancel : l'élève a raccroché (ça sonnait, ou pendant l'appel) ; cet appel ne sonnera plus jamais ici
  if (msg.t === 'cancel') {
    const live = deskVs.live;
    if (deskVs.ring?.id === msg.call) { visioMarkEnded(msg.call); deskVisioRingHide(); }
    if (live?.id === msg.call && live.kind === 'instant') visioMarkEnded(msg.call);
    if (live?.id === msg.call && !live.closing) live.call.end('remote');
  }
  deskVisioRingRefresh();
}
// Écoute de mon canal « ça sonne » tant que je suis connecté, onglet caché compris (autre onglet, fenêtre réduite ou
// recouverte : avant le 07/12, l'écoute s'y coupait et rien ne sonnait) ; liste relue toutes les 30 s (un appel manqué
// par une coupure du canal sonne quand même). Onglet caché : le titre clignote (deskVisioRingShow).
function deskVisioSync() {
  const uid = deskVisioOn() ? desk.user.id : null;
  if (uid !== deskVs.ringUser) {
    deskVs.ringOff?.();
    deskVs.ringOff = uid ? visioRingListen(deskClient(), uid, deskVisioOnRing) : null;
    deskVs.ringUser = uid;
    if (uid) visioRefresh(deskVisioOpts);
  }
}
// Minuterie : au chargement de la page (plus bas) et au premier état du coach lu, jamais au chargement du script
function deskVisioTimer() {
  if (deskVs.timer) return;
  deskVs.timer = setInterval(() => {
    deskVisioSync();
    if (deskVs.ringUser && !deskVs.live) visioRefresh({ ...deskVisioOpts, minAge: 29_000 });
  }, 5000);
}
// Minuterie lancée dès la page chargée : un coach qui ouvre le site sans rien toucher entend aussi un élève l'appeler
// (avant le 30/11, l'écoute n'attendait qu'un premier état du coach lu, qui ne vient pas du tableau de bord seul)
window.addEventListener('load', () => deskVisioTimer());
// Sonneries préparées au premier clic ou à la première touche (Safari les joue ensuite sans geste)
visioSoundUnlockOnGesture();
// Sur ordinateur, changer d'onglet ne coupe pas la caméra : l'élève n'est pas prévenu d'une absence qui n'en est pas une.
// Retour sur l'onglet : liste relue tout de suite (le navigateur ralentit les minuteries d'un onglet caché)
document.addEventListener('visibilitychange', () => {
  deskVisioSync();
  if (document.visibilityState === 'visible' && deskVs.ringUser && !deskVs.live) visioRefresh({ ...deskVisioOpts, minAge: 5_000 });
});
// Onglet fermé ou rechargé pendant un appel : raccroché, serveur et élève prévenus par des requêtes qui survivent à la
// page (visioBeacon) ; sans ça, l'élève restait « En attente » (chasse du 07/12)
window.addEventListener('pagehide', () => {
  const live = deskVs.live;
  if (!live || live.closing) return;
  visioBeacon({ url: DESK_CONFIG.url, key: DESK_CONFIG.publishableKey, token: live.token }, live.id, live.other);
  live.call.hangup();
});
// Liste relue : appel qui sonne, et bouton de la fiche montré ou caché selon que le serveur a la visio
// Signature de ce que la fiche montre : boutons (visio.available !== false) et visios. Serveur lu pour la première fois
// sans rien de neuf (null → true, liste vide) : même signature, rien n'est redessiné sous les doigts du coach
const deskVisioSig = () => String(visio.available !== false) + JSON.stringify(visio.calls.map(c => [c.id, c.state]));
let deskVsAvail = deskVisioSig();
onCoachChange(() => {
  if (desk.user) { deskVisioTimer(); deskVisioSync(); }
  deskVisioCheck();
  // Liste changée (une visio acceptée, refusée…) : la fiche ouverte est redessinée
  const sig = deskVisioSig();
  if (sig !== deskVsAvail) { deskVsAvail = sig; if (desk.user && !deskVs.live) deskRender(); }
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-vs]');
  if (!el || el.closest('.vcall, .vring')) return;
  const a = el.dataset.vs, id = el.dataset.id;
  if (a === 'call') deskVisioCall(id);
  else if (a === 'propose') deskVisioPropose(id);
  else if (a === 'join') deskVisioJoin(id);
  else if (a === 'cancel') deskVisioCancel(id);
});
