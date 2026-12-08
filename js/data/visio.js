// ═══════════════════════════════════════════════════════════
//  Visio coach ↔ élève : appels au serveur et logique pure, sans affichage (contrat : docs/VISIO.md)
//
//  - Serveur : supabase/migrations/20261201010000_visio.sql. RPC visio_list, visio_call, visio_answer, visio_join,
//    visio_hangup, visio_propose, visio_respond, visio_cancel (coachRpc de js/data/coach.js : même compte, mêmes
//    erreurs traduites ; l'appli web du coach passe { rpc: deskRpc }, comme pour les messages).
//  - Une visio par lien coach ↔ élève, désignée par la clé des messages : CHAT_COACH (« avec mon coach », je suis
//    l'élève) ou l'identifiant d'un de mes élèves (je suis son coach). Le serveur relit le lien à chaque appel.
//  - Deux façons de démarrer : l'appel immédiat (ça sonne 45 s chez l'autre s'il a l'app ou le site ouvert) et la
//    visio planifiée (le coach propose un créneau, l'élève accepte, rappel local 10 min avant et à l'heure, puis
//    « Rejoindre » de 10 min avant à 30 min après la fin prévue).
//  - Le média ne passe jamais par ici : js/data/visio-rtc.js relie les deux appareils en WebRTC.
//  - Mineurs : mêmes règles que les messages (chatHiddenByAge, contrôle parental d'Apple) : aucune visio.
//  - Serveur sans visio (migration pas appliquée, PGRST202) : visio.available = false, l'écran cache tout.
// ═══════════════════════════════════════════════════════════
'use strict';

const VISIO_RING_MS = 45_000;                 // sonnerie d'un appel immédiat (private.visio_state)
const VISIO_EARLY_MS = 10 * 60_000;           // une visio planifiée se rejoint 10 min avant…
const VISIO_LATE_MS = 30 * 60_000;            // …jusqu'à 30 min après sa fin prévue
const VISIO_DURATIONS = [15, 30, 45, 60, 90]; // minutes proposées (le serveur accepte 15 à 90)
const VISIO_MAX_MIN = 90;                     // un appel dure 90 min au plus (call_limit), avertissement à 80
const VISIO_MIN_AHEAD_MS = 5 * 60_000;        // une visio se propose au moins 5 min à l'avance…
const VISIO_MAX_AHEAD_MS = 60 * 86400_000;    // …et au plus 60 jours
const VISIO_NOTIF_BASE = 7200;                // identifiants des rappels locaux (7200 à 7263)
const VISIO_NOTIF_MAX = 64;
const VISIO_ALONE_MS = 75_000;                // appel en cours au serveur mais l'autre jamais arrivé ici : fini au bout de 75 s
const VISIO_STATES = ['ringing', 'proposed', 'accepted', 'live', 'ended', 'declined', 'cancelled', 'missed', 'expired', 'past'];

// ended : appels immédiats finis ici (raccroché, refusé, sonnerie arrêtée) : une liste relue avant que le serveur le
// sache ne les fait plus jamais sonner ni rouvrir. loadedFrom : heure de DÉPART de la dernière lecture réussie.
// again : relecture demandée pendant une lecture en cours (rejouée à sa fin : un « ça sonne » arrivé pendant n'est
// jamais perdu). seen : id → heure (de CET appareil) où l'appel a été vu sonner pour la première fois.
const visio = { userId: null, available: null, calls: [], loadedAt: 0, loadedFrom: 0, loading: false, error: null, ended: new Set(), again: null, seen: new Map() };
let visioSeq = 0;   // +1 au changement de compte : une réponse arrivée après n'écrit plus rien

// ── Logique pure : ce que renvoie le serveur ─────────────────

const VISIO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Ligne de visio_list : { id, kind, state, with, asCoach, mine, startsAt, durationMin, createdAt, answeredAt }, ou null
function cleanVisioCall(r) {
  if (!r || typeof r !== 'object') return null;
  const at = v => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
  const startsAt = at(r.starts_at), createdAt = at(r.created_at);
  if (typeof r.id !== 'string' || !VISIO_UUID.test(r.id) || typeof r.with !== 'string' || !VISIO_UUID.test(r.with)
      || !['instant', 'scheduled'].includes(r.kind) || !VISIO_STATES.includes(r.state) || startsAt === null || createdAt === null) return null;
  const d = Number(r.duration_min);
  return { id: r.id, kind: r.kind, state: r.state, with: r.with, asCoach: r.as_coach === true, mine: r.mine === true,
    startsAt, durationMin: Number.isInteger(d) && d >= 15 && d <= VISIO_MAX_MIN ? d : 30, createdAt, answeredAt: at(r.answered_at) };
}
function cleanVisioList(raw) {
  const list = Array.isArray(raw?.calls) ? raw.calls : [];
  return list.map(cleanVisioCall).filter(Boolean).slice(0, 200);
}
// Clé de la conversation d'un appel (même clé que les messages)
function visioKeyOf(call) { return call.asCoach ? call.with : CHAT_COACH; }
function visioArgs(key) { return key === CHAT_COACH ? {} : { student: key }; }

// ── Logique pure : règles de temps ──────────────────────────

// Depuis quand un appel sonne, d'après l'horloge de CET appareil : l'heure où il a été vu sonner pour la première fois
// (seenAt, posée par visioRefresh et visioPut). Jamais l'heure de création du serveur comparée à l'horloge locale : un
// appareil en avance de 45 s ne sonnait jamais (chasse du 07/12). Le serveur ne renvoie « ringing » que pendant ses
// 45 s : seenAt borne seulement une liste lue il y a longtemps.
function visioRingAge(c, now = Date.now()) { return now - (Number.isFinite(c?.seenAt) ? c.seenAt : now); }
function visioRingLeft(c, now = Date.now()) { return Math.max(1000, VISIO_RING_MS - visioRingAge(c, now)); }
// Appel immédiat qui sonne chez moi (le serveur le dit, et vu sonner ici il y a moins de 45 s)
function visioIncoming(calls, now = Date.now()) {
  return calls.find(c => c.kind === 'instant' && c.state === 'ringing' && !c.mine && visioRingAge(c, now) < VISIO_RING_MS) || null;
}
// Pose seenAt sur les appels qui sonnent (gardée d'une lecture à l'autre ; at : départ de la lecture) ; seen est taillé
function visioStampSeen(calls, at, seen = visio.seen) {
  for (const c of calls) {
    if (c.kind !== 'instant' || c.state !== 'ringing') continue;
    if (!seen.has(c.id)) seen.set(c.id, at);
    c.seenAt = seen.get(c.id);
  }
  if (seen.size > 50) for (const id of [...seen.keys()].slice(0, seen.size - 50)) seen.delete(id);
  return calls;
}
// Visio planifiée acceptée, dans sa fenêtre pour rejoindre (10 min avant, 30 min après la fin prévue)
function visioJoinWindow(call, now = Date.now()) {
  if (call.kind !== 'scheduled' || !['accepted', 'live'].includes(call.state)) return false;
  return now >= call.startsAt - VISIO_EARLY_MS && now <= call.startsAt + call.durationMin * 60_000 + VISIO_LATE_MS;
}
// Visios planifiées d'une conversation, de la plus proche à la plus lointaine (refusées et annulées comprises,
// pour que le coach voie la réponse) ; celles dont le créneau est passé n'y sont plus
function visioScheduled(calls, key, now = Date.now()) {
  return calls.filter(c => c.kind === 'scheduled' && visioKeyOf(c) === key
      && c.startsAt + c.durationMin * 60_000 + VISIO_LATE_MS > now
      && ['proposed', 'accepted', 'live', 'declined', 'cancelled'].includes(c.state))
    .sort((a, b) => a.startsAt - b.startsAt);
}
// Créneau proposé par le coach : null s'il est bon, sinon 'too_soon', 'too_far', 'duration' ou 'overlap' (avec une
// autre de MES visios prévues, tous élèves confondus : le serveur refuse aussi)
function visioSlotProblem(startsAt, durationMin, calls = [], now = Date.now()) {
  if (!Number.isFinite(startsAt) || startsAt < now + VISIO_MIN_AHEAD_MS) return 'too_soon';
  if (startsAt > now + VISIO_MAX_AHEAD_MS) return 'too_far';
  if (!Number.isInteger(durationMin) || durationMin < 15 || durationMin > VISIO_MAX_MIN) return 'duration';
  const end = startsAt + durationMin * 60_000;
  const clash = calls.some(c => c.kind === 'scheduled' && c.asCoach && ['proposed', 'accepted', 'live'].includes(c.state)
    && c.startsAt < end && startsAt < c.startsAt + c.durationMin * 60_000);
  return clash ? 'overlap' : null;
}
// Rappels locaux des visios acceptées : 10 min avant et à l'heure, seulement dans le futur ; 64 au plus (limite
// d'iOS pour toute l'app : les défis prennent 7100 à 7199, la visio 7200 à 7263). nameOf(clé) : nom de l'autre.
function visioReminderPlan(calls, nameOf, now = Date.now()) {
  const out = [];
  const accepted = calls.filter(c => c.kind === 'scheduled' && c.state === 'accepted' && c.startsAt > now - 60_000)
    .sort((a, b) => a.startsAt - b.startsAt);
  for (const c of accepted) {
    const who = nameOf(visioKeyOf(c)) || (c.asCoach ? 'ton élève' : myCoachWord('ton'));
    const at = fmtTime(c.startsAt);
    for (const [when, title, body] of [
      [c.startsAt - VISIO_EARLY_MS, `Visio avec ${who} dans 10 min`, `À ${at}. Ouvre l'app pour la rejoindre.`],
      [c.startsAt, `Visio avec ${who} maintenant`, 'Touche pour ouvrir l\'app et rejoindre la visio.'],
    ]) if (when > now && out.length < VISIO_NOTIF_MAX) out.push({ id: VISIO_NOTIF_BASE + out.length, at: when, title, body, call: c.id, key: visioKeyOf(c) });
  }
  return out;
}
// Ligne d'une visio planifiée : « Demain à 18:30 · 30 min » (jours du calendrier, comme le reste de l'app)
function visioWhenText(call, now = Date.now()) {
  const days = -daysAgo(call.startsAt, now);
  const day = days === 0 ? 'Aujourd\'hui' : days === 1 ? 'Demain' : fmtDate(call.startsAt, 'day').replace(/^./, ch => ch.toUpperCase());
  return `${day} à ${fmtTime(call.startsAt)} · ${call.durationMin} min`;
}
function visioStateText(call, now = Date.now()) {
  if (call.state === 'declined') return call.asCoach ? 'Refusée' : 'Tu as refusé';
  if (call.state === 'cancelled') return 'Annulée';
  if (call.state === 'proposed') return call.asCoach ? 'En attente de réponse' : 'À confirmer';
  if (visioJoinWindow(call, now)) return 'Tu peux la rejoindre';
  return 'Confirmée';
}

// ── Logique pure : machine d'états de l'appel en cours ───────
//
// Phases : media (caméra et micro demandés) → joining (canal de l'appel) → waiting (l'autre n'est pas là) →
// connecting (négociation WebRTC) → live (image et son) ⇄ reconnecting (réseau perdu) → ended (fin, avec reason).
// reason : hangup (moi), remote (l'autre a raccroché), denied (caméra ou micro refusés), nomedia (aucune caméra ni
// micro), failed (connexion impossible ou perdue), no-answer (personne en 45 s), declined, busy (l'autre est déjà en
// appel), absent (j'ai décroché, l'appelant n'est jamais arrivé : parti pendant que ça sonnait), gone (appel plus
// joignable : lien rompu, blocage), signal (canal injoignable), quota (plafond mensuel du relais : zéro frais), limit
// (90 minutes atteintes). limitSoon : plus que 10 minutes ; turnLast : plafond atteint pendant l'appel.
function visioInitial(now = Date.now()) {
  return { phase: 'media', reason: null, mic: true, cam: true, hasCam: true, remoteMic: true, remoteCam: true, remoteAway: false,
    selfAway: false, startedAt: null, openedAt: now, peer: false, limitSoon: false, turnLast: false };
}
function visioReduce(s, e) {
  if (!s || s.phase === 'ended') return s;
  const end = reason => ({ ...s, phase: 'ended', reason });
  switch (e?.type) {
    case 'media-ok': return s.phase === 'media' ? { ...s, phase: 'joining', hasCam: e.video !== false, cam: e.video !== false } : s;
    case 'media-denied': return end('denied');
    case 'media-error': return end('nomedia');
    case 'joined': return s.phase === 'joining' ? { ...s, phase: 'waiting' } : s;
    case 'peer': return ['waiting', 'live', 'connecting', 'reconnecting'].includes(s.phase) ? { ...s, phase: s.phase === 'live' ? 'reconnecting' : 'connecting', peer: true } : s;
    case 'connected': return ['connecting', 'reconnecting', 'waiting'].includes(s.phase) ? { ...s, phase: 'live', startedAt: s.startedAt ?? e.at ?? Date.now(), peer: true } : s;
    case 'lost': return s.phase === 'live' || s.phase === 'connecting' ? { ...s, phase: 'reconnecting' } : s;
    case 'failed': return end('failed');
    case 'timeout': return s.phase === 'waiting' || s.phase === 'joining' ? end('no-answer') : s;
    case 'declined': return end('declined');
    case 'busy': return end('busy');
    case 'absent': return end('absent');
    case 'bye': return end('remote');
    case 'hangup': return end('hangup');
    case 'gone': return end('gone');
    case 'signal-error': return end('signal');
    case 'quota': return end('quota');
    case 'limit': return end('limit');
    case 'limit-soon': return { ...s, limitSoon: true };
    case 'turn-last': return { ...s, turnLast: true };
    case 'mic': return { ...s, mic: !!e.on };
    case 'cam': return { ...s, cam: !!e.on && s.hasCam };
    case 'remote-media': return { ...s, remoteMic: e.mic !== false, remoteCam: e.cam !== false, remoteAway: e.away === true };
    case 'away': return { ...s, selfAway: !!e.on };
    default: return s;
  }
}
// Durée affichée de l'appel : « 3:07 », « 1:02:45 »
function visioClock(s, now = Date.now()) {
  if (s?.startedAt == null) return '';
  const t = Math.max(0, Math.floor((now - s.startedAt) / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
// Texte de la barre « Revenir » (appel réduit) : « Appel en cours · 2:14 » une fois relié
function visioReturnText(st, now = Date.now()) {
  if (st.phase === 'ended') return visioEndText(st.reason);
  if (st.phase === 'live') return `Appel en cours · ${visioClock(st, now)}`;
  if (st.phase === 'reconnecting') return 'Appel en cours · reconnexion…';
  return 'Appel vidéo en cours';
}

const VISIO_END_TEXT = {
  hangup: 'Appel terminé', remote: 'Appel terminé', declined: 'Appel refusé', 'no-answer': 'Pas de réponse',
  busy: 'Occupé : déjà en appel', absent: 'L\'autre a quitté l\'appel',
  denied: 'Caméra ou micro refusés', nomedia: 'Aucune caméra ni aucun micro trouvés', failed: 'Connexion perdue',
  gone: 'Appel impossible', signal: 'Connexion impossible', limit: 'Durée maximale atteinte : 90 minutes',
};
// Plafond mensuel du relais (zéro frais chez Cloudflare) : même texte au lancement et en fin d'appel
const VISIO_QUOTA_TEXT = {
  student: () => `Les appels vidéo sont indisponibles jusqu'au 1er du mois. Écris à ${myCoachWord('ton')} en attendant.`,
  coach: () => 'Les appels vidéo sont indisponibles jusqu\'au 1er du mois (limite mensuelle atteinte). Écris à ton élève en attendant.',
};
function visioQuotaText(asCoach) { return VISIO_QUOTA_TEXT[asCoach ? 'coach' : 'student'](); }
function visioEndText(reason, asCoach = false) { return reason === 'quota' ? visioQuotaText(asCoach) : VISIO_END_TEXT[reason] || VISIO_END_TEXT.failed; }
const VISIO_ERROR_TEXT = {
  offline: 'Pas d\'Internet : réessaie avec du réseau.',
  rate_limited: 'Trop d\'appels d\'un coup. Réessaie dans une heure.',
  not_found: 'Cet appel n\'est plus possible.',
  invalid_slot: 'Choisis un créneau entre 5 minutes et 60 jours d\'ici.',
  overlap: 'Tu as déjà une visio prévue sur ce créneau.',
  too_many: 'Déjà 10 visios prévues avec cette personne.',
  missing: 'La visio n\'est pas encore disponible.',
  call_limit: 'Un appel dure 90 minutes au plus.',
  server: 'La visio ne répond pas. Réessaie dans un instant.',
};
function visioErrorText(kind, asCoach = false) {
  if (kind === 'quota') return visioQuotaText(asCoach);
  return VISIO_ERROR_TEXT[kind] || VISIO_ERROR_TEXT.server;
}

// ── Appels au serveur ───────────────────────────────────────

// Visio proposée à cette personne : compte connecté, serveur à jour, pas de contrôle parental (messages compris)
function visioAvailable() { return !!account.user && visio.available !== false && !chatHiddenByAge(); }

function visioReset(userId) {
  visioSeq++;
  Object.assign(visio, { userId, available: null, calls: [], loadedAt: 0, loadedFrom: 0, loading: false, error: null, ended: new Set(), again: null, seen: new Map() });
}

// Relit visio_list (rpc : coachRpc dans l'app, deskRpc sur le site). true si la liste a pu être lue. Demandée pendant
// une lecture en cours : une seconde lecture part à la fin de celle-ci (la première est peut-être partie avant
// l'appel qui vient de sonner)
async function visioRefresh({ rpc = coachRpc, minAge = 0 } = {}) {
  if (minAge && Date.now() - visio.loadedAt < minAge) return !visio.error;
  if (visio.loading) { visio.again = rpc; return !visio.error; }
  const seq = visioSeq, from = Date.now();
  visio.loading = true;
  let r;
  try { r = await rpc('visio_list', {}); } catch { r = { ok: false, kind: 'server' }; }
  if (seq !== visioSeq) return false;
  visio.loading = false;
  if (r.ok) { visio.calls = visioStampSeen(visioDropEnded(cleanVisioList(r.data)), from); visio.available = true; visio.error = null; visio.loadedAt = Date.now(); visio.loadedFrom = from; }
  else if (r.kind === 'missing') { visio.available = false; visio.calls = []; visio.error = null; }
  else visio.error = r.kind;
  notifyCoach();
  const again = visio.again;
  visio.again = null;
  if (again) return visioRefresh({ rpc: again });
  return r.ok;
}
// Remplace (ou ajoute) une ligne renvoyée par une RPC, puis prévient l'écran
function visioPut(raw) {
  const c = cleanVisioCall(raw);
  if (!c || !visioDropEnded([c]).length) return null;
  visioStampSeen([c], Date.now());
  visio.calls = [...visio.calls.filter(x => x.id !== c.id), c];
  notifyCoach();
  return c;
}
async function visioAct(fn, args, rpc) {
  const r = await rpc(fn, args);
  if (!r.ok) return { ok: false, kind: r.kind };
  // row : la ligne lue même si l'appel est déjà fini ici (visioPut la refuse alors) ; sert à savoir qui prévenir
  return { ok: true, call: r.data && typeof r.data === 'object' ? visioPut(r.data) : null, row: cleanVisioCall(r.data) };
}
const visioStart = (key, { rpc = coachRpc } = {}) => visioAct('visio_call', visioArgs(key), rpc);
const visioAnswer = (id, accept, { rpc = coachRpc } = {}) => visioAct('visio_answer', { call: id, accept: !!accept }, rpc);
const visioJoin = (id, { rpc = coachRpc } = {}) => visioAct('visio_join', { call: id }, rpc);
const visioRespond = (id, accept, { rpc = coachRpc } = {}) => visioAct('visio_respond', { call: id, accept: !!accept }, rpc);
const visioPropose = (student, startsAt, durationMin, { rpc = coachRpc } = {}) =>
  visioAct('visio_propose', { student, starts_at: new Date(startsAt).toISOString(), duration_min: durationMin }, rpc);
async function visioHangup(id, { rpc = coachRpc } = {}) {
  const r = await rpc('visio_hangup', { call: id });
  if (r.ok) { visio.calls = visio.calls.filter(c => c.id !== id || c.kind === 'scheduled'); notifyCoach(); }
  return r;
}

// ── Fin d'un appel : locale d'abord, serveur ensuite ────────
// Raccrocher ne dépend jamais du serveur : l'écran se ferme tout de suite, puis visio_hangup (ou le refus) part en
// tâche de fond, avec plusieurs essais. Un appel immédiat fini ici est noté : ni la liste relue, ni un « ça sonne » en
// retard ne le font sonner ou rouvrir.
const VISIO_RETRY_MS = [0, 2_000, 6_000, 15_000];   // essais du serveur après une fin locale
const VISIO_RPC_TIMEOUT_MS = 8_000;                 // un essai qui ne répond pas est abandonné (le suivant part)

function visioMarkEnded(id) {
  if (!id) return;
  visio.ended.add(id);
  // Appel immédiat seulement : une visio planifiée raccrochée se rejoint de nouveau dans son créneau
  const before = visio.calls.length;
  visio.calls = visioDropEnded(visio.calls);
  if (visio.calls.length !== before) notifyCoach();
}
function visioDropEnded(calls) { return calls.filter(c => c.kind !== 'instant' || !visio.ended.has(c.id)); }

// fn() → { ok, kind } ; rejouée jusqu'au succès ou à un refus définitif (not_found : l'appel est déjà fini ou
// injoignable ; missing : serveur sans visio ; signed_out). Résout le dernier résultat.
async function visioRetry(fn, { delays = VISIO_RETRY_MS, timeoutMs = VISIO_RPC_TIMEOUT_MS, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let r = { ok: false, kind: 'server' };
  for (const d of delays) {
    if (d) await wait(d);
    try {
      let timer;
      const late = new Promise(res => { timer = setTimeout(() => res({ ok: false, kind: 'timeout' }), timeoutMs); });
      r = await Promise.race([Promise.resolve().then(fn), late]).finally(() => clearTimeout(timer));
    } catch { r = { ok: false, kind: 'server' }; }
    if (r?.ok || ['not_found', 'missing', 'signed_out'].includes(r?.kind)) return r;
  }
  return r;
}
// Raccroché ici (ou appel fini pour une autre raison que l'autre) : le serveur le saura, quoi qu'il arrive au réseau
function visioHangupSoon(id, { rpc = coachRpc, ...opts } = {}) { return visioRetry(() => visioHangup(id, { rpc }), opts); }
// Refusé ici : l'écran qui sonne est déjà fermé, le refus part ensuite
function visioDeclineSoon(id, { rpc = coachRpc, ...opts } = {}) { return visioRetry(() => visioAnswer(id, false, { rpc }), opts); }

// L'appel immédiat en cours (ouvert à openedAt) a-t-il fini chez l'autre ou au serveur ? Vrai seulement d'après une
// liste lue APRÈS l'ouverture (une lecture partie avant ne connaît pas encore l'appel). null s'il continue, sinon la
// raison de fin pour visioCallOpen().end : 'declined' (refusé), 'remote' (absent, fini, manqué), 'absent' (en cours au
// serveur, mais l'autre n'est jamais arrivé ici depuis 75 s : alone = aucun pair vu ; appelant parti pendant que ça
// sonnait, chasse du 07/12)
function visioGoneFromList(id, openedAt, calls = visio.calls, loadedFrom = visio.loadedFrom, { alone = false, now = Date.now() } = {}) {
  if (!loadedFrom || loadedFrom <= openedAt) return null;
  const c = calls.find(x => x.id === id);
  if (c?.state === 'live' && alone && now - openedAt > VISIO_ALONE_MS) return 'absent';
  if (c && ['ringing', 'live'].includes(c.state)) return null;
  return c?.state === 'declined' ? 'declined' : 'remote';
}
async function visioCancel(id, { rpc = coachRpc } = {}) {
  const r = await rpc('visio_cancel', { call: id });
  if (r.ok) { visio.calls = visio.calls.map(c => (c.id === id ? { ...c, state: 'cancelled' } : c)); notifyCoach(); }
  return r;
}

// ── Page fermée ou rechargée pendant un appel : le serveur et l'autre prévenus quand même ──
// pagehide ne laisse pas finir une requête ordinaire (supabase-js) : visio_hangup et le « ça sonne » cancel partent en
// fetch keepalive, avec le jeton de session gardé pendant l'appel (cfg = { url, key, token }). Au mieux : sans jeton,
// hors ligne, rien ne part (l'autre finit seul : 30 s sans l'appelant, chasse du 07/12).
function visioBeacon(cfg, callId, other, doFetch = typeof fetch === 'function' ? fetch : null) {
  if (!doFetch || !cfg?.url || !cfg.key || !cfg.token || !VISIO_UUID.test(callId || '')) return false;
  const headers = { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: `Bearer ${cfg.token}` };
  const post = (path, body) => {
    try { Promise.resolve(doFetch(cfg.url + path, { method: 'POST', headers, body: JSON.stringify(body), keepalive: true, credentials: 'omit' })).catch(() => {}); }
    catch { /* page déjà partie */ }
  };
  post('/rest/v1/rpc/visio_hangup', { call: callId });
  if (VISIO_UUID.test(other || '')) {
    // Même requête que httpSend de supabase-js (canal privé visio-u:<id>, événement ring)
    post(`/realtime/v1/api/broadcast/${encodeURIComponent(`visio-u:${other}`)}/events/ring?private=true`, { t: 'cancel', call: callId });
  }
  return true;
}
// Jeton de session gardé à jour pendant l'appel (pagehide ne peut pas attendre getSession) ; rend une fonction qui arrête
function visioKeepToken(client, holder, everyMs = 4 * 60_000) {
  const read = () => Promise.resolve(client?.auth?.getSession?.()).then(r => { holder.token = r?.data?.session?.access_token || holder.token || null; }, () => {});
  read();
  const t = setInterval(read, everyMs);
  return () => clearInterval(t);
}

// ── Appels manqués : une trace dans l'app ───────────────────
// Deux sources : les appels immédiats « missed » que le serveur renvoie (visio_list, 24 h, 20261208030000_visio_manques.sql)
// et ceux notés ici (la sonnerie de l'app ou de l'écran d'iOS s'est arrêtée sans réponse), pour un serveur d'avant.
// Gardé sur l'appareil : mdlf_visio_missed = { uid, list: [{ id, key, at }], seen: [id] } ; « vu » quand on rappelle.
// Rangé par compte (uid) et effacé à la déconnexion (CROSS_USER_CACHE_KEYS, js/data/account.js) : le compte suivant
// sur cet iPhone ne voit jamais les appels manqués d'un autre (audit RSSI du 08/12).
const VISIO_MISSED_KEY = 'mdlf_visio_missed';
const VISIO_MISSED_MS = 24 * 3600_000;
const visioMissedUid = () => (typeof account === 'object' && account?.user?.id) || null;
function visioMissedLoad() {
  try {
    const v = JSON.parse(localStorage.getItem(VISIO_MISSED_KEY));
    if (!v || !v.uid || v.uid !== visioMissedUid()) return { list: [], seen: [] };
    const list = Array.isArray(v?.list) ? v.list.filter(m => m && VISIO_UUID.test(m.id) && typeof m.key === 'string' && Number.isFinite(m.at)) : [];
    const seen = Array.isArray(v?.seen) ? v.seen.filter(id => typeof id === 'string') : [];
    return { list, seen };
  } catch { return { list: [], seen: [] }; }
}
function visioMissedSave(v) {
  const uid = visioMissedUid();
  if (!uid) return;   // sans compte : rien n'est gardé
  const keep = { uid, list: v.list.slice(-20), seen: v.seen.slice(-40) };
  try { localStorage.setItem(VISIO_MISSED_KEY, JSON.stringify(keep)); } catch { /* stockage plein ou coupé */ }
}
// Appel qui a sonné ici sans réponse (row : ligne de visio_list)
function visioMissedNote(row, at = Date.now()) {
  if (!row || row.kind !== 'instant' || row.mine || !VISIO_UUID.test(row.id || '')) return;
  const v = visioMissedLoad();
  if (v.list.some(m => m.id === row.id) || v.seen.includes(row.id)) return;
  v.list.push({ id: row.id, key: visioKeyOf(row), at });
  visioMissedSave(v);
}
// Rappelé (ou ouvert) : les appels manqués de cette conversation ne sont plus montrés
function visioMissedSeen(key, calls = visio.calls) {
  const v = visioMissedLoad();
  const ids = [...v.list.filter(m => m.key === key).map(m => m.id),
    ...calls.filter(c => c.kind === 'instant' && c.state === 'missed' && !c.mine && visioKeyOf(c) === key).map(c => c.id)];
  if (!ids.length) return;
  v.seen = [...v.seen, ...ids.filter(id => !v.seen.includes(id))];
  v.list = v.list.filter(m => m.key !== key);
  visioMissedSave(v);
}
// Dernier appel manqué d'une conversation, de moins de 24 h et pas encore vu : { id, at } ou null
function visioMissedFor(calls, key, local = visioMissedLoad(), now = Date.now()) {
  const server = calls.filter(c => c.kind === 'instant' && c.state === 'missed' && !c.mine && visioKeyOf(c) === key).map(c => ({ id: c.id, at: c.createdAt }));
  const all = [...server, ...local.list.filter(m => m.key === key)]
    .filter(m => !local.seen.includes(m.id) && now - m.at < VISIO_MISSED_MS && m.at <= now + 5 * 60_000);
  if (!all.length) return null;
  const last = all.reduce((a, b) => (b.at > a.at ? b : a));
  return { id: last.id, at: last.at, count: new Set(all.map(m => m.id)).size };
}
