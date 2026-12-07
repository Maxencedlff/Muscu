// ═══════════════════════════════════════════════════════════
//  Visio dans l'app (docs/VISIO.md) : cellule « Appel vidéo » de Mon coach et de la fiche d'un élève, appel qui
//  sonne, écran d'appel (js/ui/visio-view.js), arrière-plan, Signaler et Bloquer depuis l'appel.
//  Logique : js/data/visio.js (serveur, règles) et js/data/visio-rtc.js (WebRTC, canal Realtime).
//  App fermée ou en arrière-plan : l'écran d'appel d'iOS (CallKit, push VoIP : js/data/visio-voip.js, docs/VISIO.md 5 ter)
//  sonne à la place de l'écran de l'app ; ses gestes (Répondre, Refuser, Raccrocher, Silence) arrivent ici.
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

// Appel manqué de cette conversation (moins de 24 h, pas encore rappelé) : « Appel manqué · aujourd'hui à 14:02 »
function visioMissedHtml(key, now = Date.now()) {
  const m = visioMissedFor(visio.calls, key, visioMissedLoad(), now);
  if (!m) return '';
  const day = daysAgo(m.at, now) === 0 ? 'aujourd\'hui' : 'hier';
  const n = m.count > 1 ? ` (${m.count})` : '';
  return `<div class="cell visio-missed" role="status"><span class="cell__body"><span class="cell__title">Appel manqué${n}</span><span class="cell__sub num">${esc(visioName(key))} · ${day} à ${esc(fmtTime(m.at))}</span></span></div>`;
}

function visioCellHtml(key) {
  if (!visioAvailable() || !visioOther(key)) return '';
  const name = esc(visioName(key));
  return `
        <div class="group visio-group">
          ${visioMissedHtml(key)}
          <button class="cell cell--action visio-call-cell" data-action="visio-call" data-key="${esc(key)}">${icon('video', 20)}<span>${visioMissedFor(visio.calls, key) ? 'Rappeler' : 'Appel vidéo'}</span></button>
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
  visioHoldSounds();
  if (visioLive || visioRinging) return;
  const app = $('#app');
  if (app) app.inert = false;
}
// Aucun bip de l'app pendant un appel ni pendant que ça sonne : le module natif refixe la session audio d'iOS en
// lecture seule (.playback), ce qui couperait le micro de l'appel (holdSounds, js/core/haptics-audio.js)
function visioHoldSounds() { holdSounds(!!(visioLive || visioRinging || voipNativeBusy())); }

// Ouvre l'écran d'appel pour une ligne du serveur (appel immédiat qui sonne chez l'autre, ou en cours)
function visioOpen(row, { instant }) {
  if (visioLive) return;
  const key = visioKeyOf(row), name = visioName(key), other = row.with;
  const el = visioLayer('visio-call');
  const live = visioLive = { id: row.id, key, other, name, el, call: null, view: null, kind: row.kind, openedAt: Date.now(), caller: instant, token: null };
  // Jeton gardé pour prévenir le serveur et l'autre si la page se ferme (pagehide, visioBeacon)
  live.stopToken = visioKeepToken(sb, live);
  visioHoldSounds();
  live.view = visioViewMount(el, { name, asCoach: row.asCoach, canFlip: !!Native.isNative, canBlock: true,
    onHangup: () => visioHangupFlow(live), onReport: () => visioReportFlow(), onBlock: () => visioBlockFlow(),
    // Réduit : l'app redevient utilisable, l'appel continue (barre « Revenir » en haut) ; rouvert : l'app passe dessous
    onMinimize: mini => { const app = $('#app'); if (app && visioLive === live) app.inert = !mini || !!visioRinging; } });
  live.call = visioCallOpen({ callId: row.id, asCoach: row.asCoach, instant, transport: visioRealtimeTransport(sb), fetchIce: visioFetchIce,
    // Appel immédiat décroché ici : l'appelant a 30 s pour se montrer (parti pendant que ça sonnait : fin, pas d'attente sans fin)
    waitMs: !instant && row.kind === 'instant' ? VISIO_CALLER_WAIT_MS : 0,
    // Écran d'iOS (CallKit) encore en cours : fermé avant la caméra et le micro, sinon ni micro ni son (voipHandOff)
    beforeMedia: () => voipHandOff(row.id, { end: id => visioNativeEnded(id, 'answeredElsewhere'), doc: document }),
    onChange: st => { visioRingbackFor(live, st); live.view.update(st); if (st.phase === 'ended') visioClosing(live, st); } });
  live.view.attach(live.call);
  live.view.update(live.call.state());
  haptic();
}
// Fin de l'appel. Caméra, micro et liaison sont déjà arrêtés (visioCallOpen) ; raccroché ici, l'écran se ferme tout
// de suite, sinon après le message de fin (1,5 s). Puis, en tâche de fond : le serveur (plusieurs essais) et l'autre
// (« ça sonne » cancel, en plus du « bye » du canal)
function visioClosing(live, st) {
  if (live.closing) return;
  live.closing = true;
  live.stopToken?.();
  if (visioSoundNow() === 'ringback') visioSoundStop();
  if (live.kind === 'instant') visioMarkEnded(live.id);
  visioNativeEnded(live.id, st.reason === 'remote' || st.reason === 'declined' ? 'remote' : 'ended');
  if (st.reason !== 'remote' && st.reason !== 'gone') {
    visioHangupSoon(live.id);
    visioRingSend(sb, live.other, { t: 'cancel', call: live.id });
  }
  if (st.reason === 'denied') showToast('Caméra ou micro refusés : autorise-les dans Réglages.', { error: true });
  const close = () => {
    live.view.destroy();
    if (visioLive === live) visioLive = null;
    visioUnlayer();
    visioRefresh();
  };
  if (st.reason === 'hangup') close(); else setTimeout(close, 1500);
}
// Un seul toucher : l'appel se ferme ici et maintenant, le reste suit en tâche de fond
function visioHangupFlow(live = visioLive) {
  if (!live || live.closing) return;
  haptic();
  live.call?.hangup();
}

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
  live.call.hangup();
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

// App ouverte avec l'écran d'iOS inscrit : il sonne déjà (push VoIP), l'écran de l'app ne sonne pas en plus. Il a 3 s pour
// arriver (push en retard, refusé) ; passé ce délai, l'app sonne comme avant.
const visioRingWaitUntil = new Map();   // id → heure jusqu'où attendre l'écran d'iOS
function visioRingDeferred(row, now = Date.now()) {
  if (voipNativeKnows(row.id)) return true;
  if (!voipActive()) return false;
  if (!visioRingWaitUntil.has(row.id)) {
    visioRingWaitUntil.set(row.id, now + VISIO_VOIP_GRACE_MS);
    setTimeout(visioCheckIncoming, VISIO_VOIP_GRACE_MS + 50);
  }
  return now < visioRingWaitUntil.get(row.id);
}
function visioRingShow(row) {
  if (visio.ended.has(row.id) || visioRinging?.id === row.id) return;
  // Déjà en appel : l'autre entend « Occupé » au lieu d'attendre 45 s
  if (visioLive) { if (visioLive.id !== row.id) visioBusyDecline(row.id); return; }
  if (visioRingDeferred(row)) return;
  visioRingHide();
  const key = visioKeyOf(row);
  const el = visioLayer('visio-ring');
  const ring = visioRinging = { id: row.id, row, el, view: null, timer: null };
  visioHoldSounds();
  ring.view = visioRingMount(el, { name: visioName(key),
    onAccept: () => visioRingAnswer(row, true), onDecline: () => visioRingAnswer(row, false) });
  ring.timer = setTimeout(() => { if (visioRinging === ring) { visioMissedNote(row); visioRingHide(); } }, visioRingLeft(row));
  // Sonnerie (élément <audio>, jamais le module natif des bips) et deux vibrations à chaque carillon, toutes les 3 s
  visioSoundPlay('ring');
  const buzz = () => { haptic('medium'); ring.buzz2 = setTimeout(() => haptic('medium'), 450); };
  buzz();
  ring.tone = setInterval(buzz, 3000);
  announce(`${visioName(key)} t'appelle en vidéo`);
}
function visioRingHide() {
  const ring = visioRinging;
  if (!ring) return;
  visioSoundStop();
  clearTimeout(ring.timer);
  clearInterval(ring.tone);
  clearTimeout(ring.buzz2);
  ring.view.destroy();
  visioRinging = null;
  visioUnlayer();
}
// Répondre : la sonnerie s'arrête au toucher (avant que l'appel ne prenne le micro), l'appel s'ouvre une fois le
// serveur d'accord. Refuser : l'écran se ferme tout de suite, l'autre et le serveur sont prévenus ensuite.
async function visioRingAnswer(row, accept) {
  visioSoundStop();
  if (visioRinging?.id === row.id) { clearInterval(visioRinging.tone); clearTimeout(visioRinging.buzz2); }
  if (!accept) {
    visioMarkEnded(row.id);
    visioNativeEnded(row.id, 'declinedElsewhere');
    visioRingHide();
    visioRingSend(sb, row.with, { t: 'declined', call: row.id });
    visioDeclineSoon(row.id);
    return;
  }
  // L'écran d'iOS sonne aussi (arrivé après celui de l'app) : il se ferme (« décroché ailleurs ») au lieu de passer en
  // cours, sinon CallKit prendrait la session audio et la vue web n'aurait ni micro ni son (voipHandOff)
  visioAnswering.add(row.id);
  if (voipNativeKnows(row.id)?.state === 'ringing') visioNativeEnded(row.id, 'answeredElsewhere');
  const r = await visioAnswer(row.id, true).finally(() => visioAnswering.delete(row.id));
  visioRingHide();
  if (!r.ok) { visioMarkEnded(row.id); visioNativeEnded(row.id, 'failed'); showToast(r.kind === 'not_found' ? 'L\'appel est terminé.' : visioErrorText(r.kind), { error: true }); return; }
  visioRingSend(sb, row.with, { t: 'answered', call: row.id });
  visioOpen(r.call || row, { instant: false });
}

// ── Écran d'appel d'iOS (CallKit, push VoIP) ────────────────

const visioAnswering = new Set();   // décrochés en cours (app ou écran d'iOS) : un seul visio_answer par appel
let visioNativeQueue = [];          // gestes reçus avant le compte (app lancée par le décroché) : rejoués ensuite

// Appel fini ici ou ailleurs : l'écran d'iOS se ferme (sans rien renvoyer au serveur)
function visioNativeEnded(id, reason) {
  if (!voipNativeKnows(id)) return;
  voipNativeForget(id);
  Native.visioCall.ended(id, reason);
  visioHoldSounds();
}

// Déjà en appel ici, un autre appel arrive (app ou écran d'iOS) : refusé tout de suite, l'écran d'iOS fermé (il
// prendrait la session audio et couperait le son de l'appel en cours, bug du 04/12), et l'appelant entend « Occupé ».
// Le refus part au serveur ; si l'iPhone avait déjà décroché lui-même (visio_voip_respond : appel « live »), raccroché.
async function visioBusyDecline(id) {
  if (visio.ended.has(id)) { visioNativeEnded(id, 'declinedElsewhere'); return; }   // déjà refusé : l'écran d'iOS seul
  const known = visio.calls.find(c => c.id === id)?.with || null;
  visioMarkEnded(id);
  visioNativeEnded(id, 'declinedElsewhere');
  const other = known || (await visioOtherOf(id));   // lu avant le refus : ensuite, la liste ne l'a plus
  const r = await visioDeclineSoon(id);
  if (!r.ok && r.kind === 'not_found') await visioHangupSoon(id);
  if (!other) return;
  await visioRingSend(sb, other, { t: 'busy', call: id });   // avant « declined » : l'appelant lit « Occupé »
  visioRingSend(sb, other, { t: 'declined', call: id });
}
// L'autre participant d'un appel (liste lue sans la garder : l'appel est déjà fini ici)
async function visioOtherOf(id) {
  const r = await coachRpc('visio_list', {}).catch(() => null);
  return r?.ok ? cleanVisioList(r.data).find(c => c.id === id)?.with || null : null;
}

// Répondre sur l'écran d'iOS : l'app s'ouvre (iOS l'amène au premier plan pour un appel vidéo) et rejoint l'appel. Le
// serveur a peut-être déjà reçu le décroché de l'iPhone lui-même (visio_voip_respond, vue web pas encore prête) :
// visio_answer répond alors not_found, et visio_join rejoint l'appel en cours.
async function visioNativeAnswer(id) {
  if (visioLive?.id === id || visioAnswering.has(id)) return;
  if (visioLive) { visioBusyDecline(id); return; }
  visioAnswering.add(id);
  let r;
  try {
    if (visioRinging?.id === id) visioRingHide();
    r = await visioAnswer(id, true);
    if (!r.ok && r.kind === 'not_found') r = await visioJoin(id);
  } finally { visioAnswering.delete(id); }
  if (!r.ok || !r.call) {
    visioMarkEnded(id);
    visioNativeEnded(id, 'failed');
    showToast(r.ok || r.kind === 'not_found' ? 'L\'appel est terminé.' : visioErrorText(r.kind), { error: true });
    return;
  }
  visioRingSend(sb, r.call.with, { t: 'answered', call: id });
  visioOpen(r.call, { instant: false });
}

function visioNativeEvent(raw) {
  const e = voipCleanEvent(raw);
  if (!e) return;
  if (!account.user || !sb) { visioNativeQueue = [...visioNativeQueue.slice(-9), e]; return; }
  if (e.type === 'reset') { voip.native.clear(); visioHoldSounds(); return; }
  // Session audio rendue par CallKit : la vue web peut prendre le micro (voipHandOff)
  if (e.type === 'audio') { if (!e.active) voipAudioReleased(); return; }
  const id = e.call;
  if (e.type === 'incoming') {
    voipNativeSet(id, 'ringing');
    if (visio.ended.has(id)) { visioNativeEnded(id, 'remote'); return; }   // fini ici avant que le push n'arrive
    if (visioLive && visioLive.id !== id) { visioBusyDecline(id); return; }   // déjà en appel : « Occupé »
    if (visioRinging?.id === id) visioRingHide();   // l'écran d'iOS sonne : celui de l'app se tait
    visioHoldSounds();
    visioRefresh();
    return;
  }
  if (e.type === 'answer') { voipNativeSet(id, 'answered'); visioHoldSounds(); visioNativeAnswer(id); return; }
  if (e.type === 'mute') { if (visioLive?.id === id && !visioLive.closing) visioLive.call.setMic(!e.muted); return; }
  // end : Refuser (declined), Raccrocher (hangup), sonnerie finie (unanswered), appel fermé par iOS
  const wasRinging = voipNativeKnows(id)?.state === 'ringing';
  voipNativeForget(id);
  // Sonné sur l'écran d'iOS sans réponse (fin de la sonnerie, ou l'appelant a raccroché) : appel manqué
  if (wasRinging && (e.reason === 'unanswered' || e.reason === 'remote')) visioMissedNote(visio.calls.find(c => c.id === id));
  visioHoldSounds();
  if (visioLive?.id === id) { if (e.reason === 'hangup' || e.reason === 'declined') visioHangupFlow(visioLive); return; }
  if (e.reason === 'declined') {
    // L'iPhone a déjà refusé au serveur (visio_voip_respond) ; ceci double le refus si la vue web tournait
    visioMarkEnded(id);
    if (visioRinging?.id === id) visioRingHide();
    const row = visio.calls.find(c => c.id === id);
    if (row) visioRingSend(sb, row.with, { t: 'declined', call: id });
    visioDeclineSoon(id);
  } else if (e.reason === 'hangup') {
    visioMarkEnded(id);
    visioHangupSoon(id);
  }
}
function visioNativeFlush() {
  if (!account.user || !sb || !visioNativeQueue.length) return;
  const q = visioNativeQueue;
  visioNativeQueue = [];
  q.forEach(visioNativeEvent);
}
Native.visioCall?.onEvent?.(visioNativeEvent);

// Visio possible avec l'écran d'iOS ici : mêmes règles que l'écoute de « ça sonne » (compte lié, serveur à jour, pas de
// contrôle parental)
function visioVoipPossible() {
  const role = typeof coachRole === 'function' ? coachRole() : {};
  return !!(Native.visioCall?.available && account.user && visio.available === true && !chatHiddenByAge() && (role.isCoach || role.hasCoach));
}
// Jeton VoIP voulu : possible, et « Sonner quand l'app est fermée » allumé sur cet iPhone
function visioVoipWanted() { return visioVoipPossible() && voipRingOn(); }

// Réglages › Notifications : « Sonner quand l'app est fermée » (allumé par défaut ; éteint, le jeton VoIP quitte le compte)
function visioVoipSettingsHtml() {
  if (!visioVoipPossible()) return '';
  const on = voipRingOn();
  return `
        <div class="group-title">Appels vidéo</div>
        <div class="group">
          <button class="cell" data-action="voip-ring-toggle" role="switch" aria-checked="${on}">
            <span class="cell__body"><span class="cell__title">Sonner quand l'app est fermée</span>
              <span class="cell__sub">Un appel de ${coachRole().isCoach ? 'tes élèves' : myCoachWord('ton')} sonne comme un appel téléphonique.</span></span>
            ${switchHtml(on)}
          </button>
        </div>
        <div class="group-foot">Éteint, l'appel sonne seulement quand l'app est ouverte. Il n'apparaît jamais dans l'historique de Téléphone.</div>`;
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
  if (msg.t === 'busy' && visioLive?.id === msg.call) { visioLive.call.end('busy'); return; }
  if (msg.t === 'declined' && visioLive?.id === msg.call) { visioLive.call.end('declined'); return; }
  if (msg.t === 'cancel') visioNativeEnded(msg.call, 'remote');
  if (msg.t === 'answered' && visioLive?.id === msg.call) { visioLiveAnswered(); }
  // cancel : l'autre a raccroché (pendant que ça sonnait ou pendant l'appel) ; l'appel ne sonnera plus jamais ici
  if (msg.t === 'cancel') {
    const live = visioLive;
    if (live?.id === msg.call && live.kind === 'instant') visioMarkEnded(msg.call);
    if (visioRinging?.id === msg.call) { visioMissedNote(visioRinging.row); visioMarkEnded(msg.call); visioRingHide(); }
    if (live?.id === msg.call && !live.closing) live.call.end('remote');
  }
  visioRingRefresh();
}
// L'autre a décroché : plus de retour d'appel, plus de « Pas de réponse » à 45 s
function visioLiveAnswered() {
  const live = visioLive;
  if (!live) return;
  live.answered = true;
  if (visioSoundNow() === 'ringback') visioSoundStop();
  live.call.answered();
}
function visioCheckIncoming() {
  const row = visioAvailable() ? visioIncoming(visio.calls) : null;
  if (row) visioRingShow(row);
  else if (visioRinging && !visio.calls.some(c => c.id === visioRinging.id && c.state === 'ringing')) visioRingHide();
  // Écran d'iOS qui sonne encore pour un appel annulé, refusé ou décroché ailleurs (push « fin » perdu) : fermé à la relecture
  for (const id of voipStaleRinging(visio.calls, visio.loadedFrom)) visioNativeEnded(id, 'remote');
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

// Page fermée ou rechargée pendant un appel (navigateur, PWA) : raccroché, et le serveur et l'autre prévenus par des
// requêtes qui survivent à la page (visioBeacon). Sans ça, l'autre restait « En attente » (chasse du 07/12).
function visioLeave(live = visioLive) {
  if (!live || live.closing) return;
  visioBeacon({ url: ACCOUNT_CONFIG.url, key: ACCOUNT_CONFIG.publishableKey, token: live.token }, live.id, live.other);
  live.call.hangup();
}
window.addEventListener('pagehide', () => visioLeave());
// iPhone : depuis le retrait du mode de fond « audio » (07/12), iOS suspend l'app quelques secondes après son passage
// en arrière-plan. Un appel que je lance et qui sonne encore ne peut pas y survivre : il est raccroché tout de suite
// (l'autre ne décroche jamais dans le vide). Un appel déjà relié continue comme avant (suspend, puis reprise).
function visioLeaveIfRinging(live = visioLive) {
  if (!live || live.closing || !live.caller || live.kind !== 'instant' || live.answered) return false;
  if (!['media', 'joining', 'waiting'].includes(live.call.state().phase)) return false;
  visioLeave(live);
  return true;
}

document.addEventListener('visibilitychange', () => {
  const live = visioLive;
  if (live && !live.closing && document.visibilityState === 'hidden' && Native.platform === 'ios' && visioLeaveIfRinging(live)) { visioSyncRing(); return; }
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
  visioSoundStop();
  visioSyncRing();
  for (const id of [...voip.native.keys()]) visioNativeEnded(id, 'failed');
  voipSync(visioVoipWanted());
  visioNativeFlush();
});
// État du coach relu (premier plan, onglet) : la visio suit, la cellule et l'écoute aussi
onCoachChange(() => {
  visioCheckIncoming();
  // L'autre a décroché (liste relue) : l'appel ne finit plus en « Pas de réponse »
  const live = visioLive;
  if (live && visio.calls.some(c => c.id === live.id && c.state === 'live')) visioLiveAnswered();
  // Appel immédiat fini au serveur (l'autre a raccroché et son « bye » s'est perdu) : fin ici aussi
  const gone = live && !live.closing && live.kind === 'instant'
    ? visioGoneFromList(live.id, live.openedAt, visio.calls, visio.loadedFrom, { alone: !live.call.state().peer }) : null;
  if (gone) live.call.end(gone);
  visioSyncRing();
  voipSync(visioVoipWanted());
  // Première lecture seulement (jamais en boucle : une erreur attend le prochain premier plan)
  if (account.user && visio.available === null && !visio.loading && !visio.loadedAt && !visio.error && (coachRole().isCoach || coachRole().hasCoach)) visioRefresh();
});

registerActions({
  'visio-call': (e, el) => { visioMissedSeen(el.dataset.key); visioStartFlow(el.dataset.key); },
  'voip-ring-toggle': () => {
    haptic();
    voipSetRingOn(!voipRingOn());
    voip.registered = false;   // rallumé : réinscrit tout de suite
    voipSync(visioVoipWanted());
    if (typeof notifyPush === 'function') notifyPush();   // l'écran Notifications se redessine
  },
});
// Tranche d'âge d'Apple reçue ou changée (« Limites de communication ») : le jeton VoIP suit (audit RSSI, mineur 1)
if (typeof onAgeRangeChange === 'function') onAgeRangeChange(() => voipSync(visioVoipWanted()));
