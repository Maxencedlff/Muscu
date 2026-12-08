// ═══════════════════════════════════════════════════════════
//  Visio : l'appel en cours, en WebRTC pair à pair, sans affichage (contrat : docs/VISIO.md)
//
//  - Média : directement d'un appareil à l'autre (DTLS-SRTP, chiffré de bout en bout), ou par le relais TURN de
//    Cloudflare quand le réseau empêche la liaison directe (le relais transmet des paquets qu'il ne peut pas lire).
//    Rien n'est enregistré, ni ici ni sur un serveur.
//  - Identifiants TURN : fonction Edge visio-turn (20 min, demandés pour CET appel, renouvelés toutes les 15 min). Sans eux (clé pas encore créée,
//    panne de Cloudflare), STUN seul : la liaison directe marche sur la plupart des réseaux.
//  - Signalisation : canal Realtime privé « visio:<id de l'appel> » (supabase-js), ouvert aux deux participants
//    seulement (politiques de realtime.messages). Messages { t, from, … } : hello, offer, answer, ice, media
//    (micro, caméra, app en arrière-plan), restart, bye. C'est le coach qui fait l'offre (rôles fixes : jamais deux
//    offres croisées) ; l'élève répond et demande une reprise (restart) si la liaison tombe.
//  - « Ça sonne » : canal privé « visio-u:<id du compte> » de l'appelé, écrit par httpSend (sans s'abonner) ; il ne
//    fait que réveiller l'app de l'autre, qui relit visio_list (le serveur fait foi).
//  - Qualité adaptative : 720p à 30 i/s au plus, 1,2 Mbit/s au plus pour la vidéo ; WebRTC baisse la définition
//    puis la cadence quand le réseau faiblit (degradationPreference « balanced »).
//  - Arrière-plan (iPhone) : iOS coupe la caméra ; suspend() prévient l'autre, resume() reprend la caméra au retour.
//  - Tout ce qui touche au navigateur est passé en option (média, RTCPeerConnection, canal) : tests unitaires sans
//    navigateur (tests/unit/visio.mjs) et faux canal dans les tests E2E.
// ═══════════════════════════════════════════════════════════
'use strict';

const VISIO_MAX_BITRATE = 1_200_000;      // vidéo, bit/s (1 à 1,5 Mbit/s d'après l'étude)
const VISIO_WAIT_MS = 45_000;             // appel immédiat : personne au bout de 45 s → « Pas de réponse »
const VISIO_RESTART_MS = 4_000;           // liaison coupée depuis 4 s : reprise ICE
const VISIO_GIVE_UP_MS = 30_000;          // toujours coupée au bout de 30 s : appel perdu
const VISIO_NEGO_MS = 10_000;             // l'autre est là mais rien ne se relie en 10 s : l'offre est refaite
const VISIO_ANSWERED_WAIT_MS = 60_000;    // l'autre a décroché (accès à la caméra en cours) : on l'attend 60 s de plus
const VISIO_CALLER_WAIT_MS = 30_000;      // j'ai décroché un appel immédiat : l'appelant (déjà là) a 30 s pour se montrer
const VISIO_ICE_REFRESH_MS = 15 * 60_000; // identifiants TURN de 20 min, renouvelés toutes les 15 min pendant l'appel
const VISIO_LIMIT_MS = 90 * 60_000;       // 90 minutes au plus par appel (le serveur aussi : call_limit)
const VISIO_LIMIT_WARN_MS = 80 * 60_000;  // avertissement à 80 minutes
const VISIO_BYE_LINGER_MS = 1_500;        // raccroché : le canal reste ouvert ce temps-là pour que « bye » parte
const VISIO_STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478'] }];
const VISIO_SIG_TYPES = ['hello', 'offer', 'answer', 'ice', 'media', 'restart', 'bye'];

// Contraintes de la caméra et du micro (caméra avant au départ)
function visioConstraints(facing = 'user', audio = true) {
  return {
    audio: audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
  };
}

// Message de signalisation reçu, vérifié (taille, forme) ; null s'il est inutilisable
function visioCleanSignal(m) {
  if (!m || typeof m !== 'object' || !VISIO_SIG_TYPES.includes(m.t) || typeof m.from !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(m.from)) return null;
  const out = { t: m.t, from: m.from };
  if (m.t === 'hello') { out.coach = m.coach === true; out.ack = m.ack === true; }
  if (m.t === 'offer' || m.t === 'answer') {
    const d = m.sdp;
    if (!d || typeof d.sdp !== 'string' || d.sdp.length > 40_000 || d.type !== m.t) return null;
    out.sdp = { type: d.type, sdp: d.sdp };
  }
  if (m.t === 'ice') {
    const c = m.candidate;
    if (!c || typeof c.candidate !== 'string' || c.candidate.length > 1000) return null;
    out.candidate = { candidate: c.candidate, sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid.slice(0, 32) : null,
      sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null };
  }
  if (m.t === 'media') { out.mic = m.mic !== false; out.cam = m.cam !== false; out.away = m.away === true; }
  return out;
}

// Serveurs ICE donnés par visio-turn : { iceServers, policy } ; repli STUN seul (et jamais « relay » sans TURN)
function visioIceConfig(r) {
  const servers = Array.isArray(r?.iceServers) ? r.iceServers.filter(s => s && (typeof s.urls === 'string' || Array.isArray(s.urls))) : [];
  const turn = servers.some(s => [].concat(s.urls).some(u => /^turns?:/.test(u)));
  if (!turn) return { iceServers: VISIO_STUN_ONLY, iceTransportPolicy: 'all', turn: false };
  return { iceServers: servers, iceTransportPolicy: r.policy === 'relay' ? 'relay' : 'all', turn: true };
}

// Identifiant de cet appareil dans l'appel (change à chaque ouverture : une page rechargée est un nouveau pair)
function visioPeerId() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

// ── Canal Realtime (supabase-js) ────────────────────────────

// Transport de signalisation sur un client supabase-js : open(sujet, onMessage) → { ready, send, close }
function visioRealtimeTransport(client) {
  return {
    open(topic, onMessage) {
      const ch = client.channel(topic, { config: { private: true, broadcast: { self: false, ack: true } } });
      ch.on('broadcast', { event: 'sig' }, msg => onMessage(msg?.payload));
      const ready = (async () => {
        await client.realtime?.setAuth?.();
        await new Promise((resolve, reject) => ch.subscribe((status, err) => {
          if (status === 'SUBSCRIBED') resolve();
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') reject(err || new Error(status));
        }));
      })();
      return {
        ready,
        send: payload => ch.send({ type: 'broadcast', event: 'sig', payload }).catch(() => 'error'),
        close: () => { try { client.removeChannel(ch); } catch { /* déjà fermé */ } },
      };
    },
  };
}
// « Ça sonne » chez to (identifiant du compte) : { t: 'ring' | 'cancel' | 'answered' | 'declined', call }
async function visioRingSend(client, to, payload) {
  try {
    await client.realtime?.setAuth?.();
    const ch = client.channel(`visio-u:${to}`, { config: { private: true } });
    try { await ch.httpSend('ring', payload); } finally { client.removeChannel(ch); }
    return true;
  } catch { return false; }
}
// Écoute mon canal « ça sonne » ; renvoie une fonction qui le ferme
function visioRingListen(client, me, onRing) {
  const ch = client.channel(`visio-u:${me}`, { config: { private: true } });
  ch.on('broadcast', { event: 'ring' }, msg => {
    const p = msg?.payload;
    if (p && typeof p.call === 'string' && ['ring', 'cancel', 'answered', 'declined', 'busy'].includes(p.t)) onRing({ t: p.t, call: p.call });
  });
  Promise.resolve(client.realtime?.setAuth?.()).catch(() => {}).then(() => ch.subscribe());
  return () => { try { client.removeChannel(ch); } catch { /* déjà fermé */ } };
}

// ── L'appel ─────────────────────────────────────────────────
//
// visioCallOpen({ callId, asCoach, transport, fetchIce, media, makePc, onChange, timers, now, peerId, instant })
//   callId    : identifiant de l'appel (visio_calls) ; asCoach : je suis le coach (je fais l'offre)
//   transport : visioRealtimeTransport(sb) en vrai ; fetchIce(callId) → { iceServers, policy } ou lève
//   media     : navigator.mediaDevices ; makePc(config) → RTCPeerConnection ; onChange(instantané) à chaque changement
//   instant   : appel immédiat (personne au bout de 45 s : « Pas de réponse ») ; une visio planifiée attend l'autre
//   waitMs    : sans instant, délai pour que l'autre se montre (appel immédiat décroché ici : l'appelant a fermé ou
//               rechargé sa page pendant que ça sonnait, ou iOS a suspendu son app → fin « absent », jamais une attente sans fin)
//   beforeMedia : promesse attendue avant de prendre la caméra et le micro (iPhone : l'écran d'appel d'iOS rend la
//               session audio avant, voir voipHandOff dans js/data/visio-voip.js)
// Renvoie { state(), localStream(), remoteStream(), setMic(on), setCam(on), switchCamera(), suspend(), resume(),
//   hangup(), end(reason), ready } ; hangup() et end() ferment l'appel tout de suite (rien n'est attendu) ; `ready` se résout quand le canal est ouvert (ou l'appel fini).
function visioCallOpen(opts) {
  const { callId, asCoach, transport, fetchIce, onChange = () => {}, instant = false } = opts;
  const media = opts.media || (typeof navigator !== 'undefined' ? navigator.mediaDevices : null);
  const makePc = opts.makePc || (cfg => new RTCPeerConnection(cfg));
  // Minuteries appelées en fonctions libres : { setTimeout, clearTimeout } appelé comme méthode lève « Illegal
  // invocation » (Chrome) ou « Can only call Window.setTimeout on instances of Window » (Safari), ce qui bloquait
  // Raccrocher et la mise en relation sur les vrais appareils (les tests, à l'horloge simulée, ne le voyaient pas)
  const T = opts.timers || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: t => clearTimeout(t) };
  const now = opts.now || (() => Date.now());
  const me = opts.peerId || visioPeerId();
  let s = visioInitial(now());
  let local = null, remote = null, pc = null, pcPeer = null, chan = null, remotePeer = null, facing = 'user', ice = null;
  let pending = [], waitTimer = null, lostTimer = null, giveUpTimer = null, negoTimer = null, iceTimer = null, limitTimers = null, closed = false;
  let lingerChan = false;   // raccroché ici : le canal reste ouvert 1,5 s, le temps que « bye » parte

  const emit = () => { try { onChange(snapshot()); } catch { /* écran absent */ } };
  const dispatch = e => { const before = s; s = visioReduce(s, e); if (s !== before) { if (s.phase === 'ended') cleanup(); emit(); } };
  const snapshot = () => ({ ...s, facing, turn: !!ice?.turn });
  const send = m => (chan && !closed ? chan.send({ ...m, from: me }) : null);
  const clear = t => { if (t) T.clearTimeout(t); return null; };
  const sendMedia = () => send({ t: 'media', mic: s.mic, cam: s.cam, away: s.selfAway });

  function cleanup() {
    if (closed) return;
    closed = true;
    waitTimer = clear(waitTimer); lostTimer = clear(lostTimer); giveUpTimer = clear(giveUpTimer); negoTimer = clear(negoTimer); iceTimer = clear(iceTimer);
    for (const t of limitTimers || []) clear(t);
    try { pc?.close(); } catch { /* déjà fermé */ }
    for (const t of local?.getTracks?.() || []) { try { t.stop(); } catch { /* déjà arrêté */ } }
    const c = chan, shut = () => { try { c?.close(); } catch { /* déjà fermé */ } };
    if (lingerChan && c) T.setTimeout(shut, VISIO_BYE_LINGER_MS); else shut();
  }

  function videoSender() { return pc?.getSenders?.().find(x => x.track?.kind === 'video') || null; }
  async function capBitrate() {
    const snd = videoSender();
    if (!snd?.getParameters) return;
    try {
      const p = snd.getParameters();
      if (!p.encodings || !p.encodings.length) p.encodings = [{}];
      p.encodings[0].maxBitrate = VISIO_MAX_BITRATE;
      p.encodings[0].maxFramerate = 30;
      p.degradationPreference = 'balanced';
      await snd.setParameters(p);
    } catch { /* navigateur sans réglage : WebRTC s'adapte seul */ }
  }

  // Reprise : le coach refait l'offre (iceRestart), seulement si aucune n'est déjà en route ; l'élève la demande
  function restart() {
    if (closed) return;
    if (!asCoach) { send({ t: 'restart' }); return; }
    if (pc && pc.signalingState === 'stable') negotiate(true);
  }
  // L'autre est là : 10 s pour se relier, sinon l'offre est refaite (offre ou réponse perdue), puis abandon à 30 s
  function armNegotiation() {
    negoTimer = clear(negoTimer);
    if (!giveUpTimer) giveUpTimer = T.setTimeout(() => { giveUpTimer = null; dispatch({ type: 'failed' }); }, VISIO_GIVE_UP_MS);
    negoTimer = T.setTimeout(() => {
      negoTimer = null;
      if (s.phase !== 'connecting' && s.phase !== 'reconnecting') return;
      if (asCoach && pc) negotiate(true); else restart();
    }, VISIO_NEGO_MS);
  }
  // Identifiants TURN renouvelés pendant l'appel (ils ne valent que 20 min : un identifiant obtenu pour un appel qui
  // sonne ne sert pas des heures), pris par la liaison sans la couper (setConfiguration)
  function armIceRefresh() {
    iceTimer = clear(iceTimer);
    if (!ice?.turn) return;
    iceTimer = T.setTimeout(async () => {
      iceTimer = null;
      if (closed) return;
      try {
        const raw = await fetchIce(callId);
        const next = visioIceConfig(raw);
        if (next.turn && !closed) { ice = next; pc?.setConfiguration?.({ ...pc.getConfiguration?.(), iceServers: next.iceServers, iceTransportPolicy: next.iceTransportPolicy }); }
        // Dernier renouvellement au plafond du mois : 20 min de relais au plus, l'écran le dit, plus de renouvellement
        if (raw?.last === true) { dispatch({ type: 'turn-last' }); return; }
      } catch (e) {
        if (e?.kind === 'quota') { dispatch({ type: 'turn-last' }); return; }
        if (e?.kind === 'call_limit') { dispatch({ type: 'limit' }); return; }
        /* appel plus joignable ou panne : la liaison en cours continue */
      }
      armIceRefresh();
    }, VISIO_ICE_REFRESH_MS);
  }

  function onConnState() {
    const st = pc?.connectionState;
    if (st === 'connected') {
      lostTimer = clear(lostTimer); giveUpTimer = clear(giveUpTimer); negoTimer = clear(negoTimer);
      dispatch({ type: 'connected', at: now() });
      // 90 minutes au plus depuis la première liaison (une reprise ne remet pas le compteur à zéro)
      if (!limitTimers) {
        const left = Math.max(0, s.startedAt + VISIO_LIMIT_MS - now());
        limitTimers = [T.setTimeout(() => dispatch({ type: 'limit-soon' }), Math.max(0, left - (VISIO_LIMIT_MS - VISIO_LIMIT_WARN_MS))),
          T.setTimeout(() => dispatch({ type: 'limit' }), left)];
      }
      capBitrate();
      sendMedia();
    } else if (st === 'disconnected' || st === 'failed') {
      dispatch({ type: 'lost' });
      if (st === 'failed') restart();
      else if (!lostTimer) lostTimer = T.setTimeout(() => { lostTimer = null; restart(); }, VISIO_RESTART_MS);
      if (!giveUpTimer) giveUpTimer = T.setTimeout(() => { giveUpTimer = null; dispatch({ type: 'failed' }); }, VISIO_GIVE_UP_MS);
    }
  }

  // Liaison neuve (nouveau pair, ou première fois) : mes pistes ajoutées, celles de l'autre reçues
  function freshPc(peer) {
    try { pc?.close(); } catch { /* déjà fermé */ }
    pending = [];
    pcPeer = peer;
    remote = null;
    pc = makePc({ iceServers: ice.iceServers, iceTransportPolicy: ice.iceTransportPolicy, bundlePolicy: 'max-bundle' });
    for (const t of local.getTracks()) pc.addTrack(t, local);
    pc.onicecandidate = e => { if (e.candidate) send({ t: 'ice', candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = e => { remote = e.streams?.[0] || remote || (typeof MediaStream !== 'undefined' ? new MediaStream() : null); if (!e.streams?.[0] && remote?.addTrack) remote.addTrack(e.track); emit(); };
    pc.onconnectionstatechange = onConnState;
    return pc;
  }
  async function negotiate(iceRestart = false) {
    if (!pc || closed || !asCoach) return;
    try {
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      await pc.setLocalDescription(offer);
      send({ t: 'offer', sdp: { type: 'offer', sdp: pc.localDescription?.sdp ?? offer.sdp } });
    } catch { dispatch({ type: 'failed' }); }
  }
  async function flush() {
    const list = pending; pending = [];
    for (const c of list) { try { await pc.addIceCandidate(c); } catch { /* candidat périmé */ } }
  }

  async function onSignal(raw) {
    const m = visioCleanSignal(raw);
    if (!m || m.from === me || closed) return;
    if (m.t === 'hello') {
      if (!m.ack) send({ t: 'hello', coach: asCoach, ack: true });   // l'autre arrive après moi : je me présente
      if (m.from !== remotePeer) {
        remotePeer = m.from;
        waitTimer = clear(waitTimer);
        dispatch({ type: 'peer' });
        armNegotiation();
        if (asCoach) { freshPc(m.from); await negotiate(); }
      }
      return;
    }
    if (m.from !== remotePeer && m.t !== 'offer') return;   // message d'un pair d'avant (page rechargée)
    if (m.t === 'offer' && !asCoach) {
      if (m.from !== remotePeer) { remotePeer = m.from; waitTimer = clear(waitTimer); dispatch({ type: 'peer' }); armNegotiation(); }
      if (!pc || pcPeer !== m.from) freshPc(m.from);
      try {
        await pc.setRemoteDescription(m.sdp);
        await flush();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        send({ t: 'answer', sdp: { type: 'answer', sdp: pc.localDescription?.sdp ?? answer.sdp } });
      } catch { dispatch({ type: 'failed' }); }
    } else if (m.t === 'answer' && asCoach && pc?.signalingState === 'have-local-offer') {
      try { await pc.setRemoteDescription(m.sdp); await flush(); } catch { dispatch({ type: 'failed' }); }
    } else if (m.t === 'ice' && pc && pcPeer === m.from) {
      if (pc.remoteDescription) { try { await pc.addIceCandidate(m.candidate); } catch { /* candidat périmé */ } } else pending.push(m.candidate);
    } else if (m.t === 'media') dispatch({ type: 'remote-media', mic: m.mic, cam: m.cam, away: m.away });
    else if (m.t === 'restart' && asCoach) restart();
    else if (m.t === 'bye') dispatch({ type: 'bye' });
  }

  // Raccroché pendant la demande d'accès (le navigateur ne bloque pas la page) : la caméra et le micro reçus ensuite
  // sont arrêtés aussitôt, jamais laissés allumés
  const keep = stream => {
    if (!closed) { local = stream; return true; }
    for (const t of stream?.getTracks?.() || []) { try { t.stop(); } catch { /* déjà arrêté */ } }
    return false;
  };
  async function getLocal() {
    if (!media?.getUserMedia) { dispatch({ type: 'media-error' }); return false; }
    try { if (!keep(await media.getUserMedia(visioConstraints(facing)))) return false; dispatch({ type: 'media-ok', video: true }); return true; }
    catch (e) {
      if (closed) return false;
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') { dispatch({ type: 'media-denied' }); return false; }
      // Pas de caméra (ordinateur sans webcam) : le son seul
      try { if (!keep(await media.getUserMedia({ audio: visioConstraints().audio, video: false }))) return false; dispatch({ type: 'media-ok', video: false }); return true; }
      catch (e2) { dispatch({ type: e2?.name === 'NotAllowedError' ? 'media-denied' : 'media-error' }); return false; }
    }
  }

  const ready = (async () => {
    if (opts.beforeMedia) { try { await opts.beforeMedia(); } catch { /* on prend le micro quand même */ } }
    if (closed || !(await getLocal()) || closed) return;
    try { ice = visioIceConfig(await fetchIce(callId)); }
    catch (e) {
      if (e?.kind === 'not_found') { dispatch({ type: 'gone' }); return; }
      if (e?.kind === 'quota') { dispatch({ type: 'quota' }); return; }      // plafond du mois : aucun nouvel appel
      if (e?.kind === 'call_limit') { dispatch({ type: 'limit' }); return; }
      ice = visioIceConfig(null);
    }
    if (closed) return;
    chan = transport.open(`visio:${callId}`, m => { onSignal(m); });
    try { await chan.ready; } catch { dispatch({ type: 'signal-error' }); return; }
    if (closed) return;
    dispatch({ type: 'joined' });
    if (instant) waitTimer = T.setTimeout(() => { waitTimer = null; dispatch({ type: 'timeout' }); }, VISIO_WAIT_MS);
    else if (opts.waitMs > 0 && !remotePeer) waitTimer = T.setTimeout(() => { waitTimer = null; dispatch({ type: 'absent' }); }, opts.waitMs);
    send({ t: 'hello', coach: asCoach });
    armIceRefresh();
  })();

  return {
    ready,
    state: snapshot,
    localStream: () => local,
    remoteStream: () => remote,
    // Statistiques de la liaison (RTCStatsReport), null sans liaison : paquets de son et d'image envoyés et reçus
    stats: () => (pc && !closed && pc.getStats ? pc.getStats() : Promise.resolve(null)),
    setMic(on) { for (const t of local?.getAudioTracks?.() || []) t.enabled = !!on; dispatch({ type: 'mic', on }); sendMedia(); },
    setCam(on) { for (const t of local?.getVideoTracks?.() || []) t.enabled = !!on && s.hasCam; dispatch({ type: 'cam', on }); sendMedia(); },
    // Caméra avant ou arrière (iPhone, tablette) : nouvelle piste envoyée à la place de l'ancienne, sans renégocier
    async switchCamera() {
      if (!local || !s.hasCam || closed) return false;
      const next = facing === 'user' ? 'environment' : 'user';
      return replaceVideo(next);
    },
    // App en arrière-plan : iOS coupe la caméra ; l'autre est prévenu
    suspend() { if (closed) return; dispatch({ type: 'away', on: true }); sendMedia(); },
    // Retour au premier plan : caméra reprise si iOS l'a arrêtée, puis l'autre est prévenu. true si elle a été reprise
    async resume() {
      if (closed) return false;
      const v = local?.getVideoTracks?.()[0];
      const restarted = s.hasCam && (!v || v.readyState === 'ended' || v.muted) ? await replaceVideo(facing) : false;
      dispatch({ type: 'away', on: false });
      sendMedia();
      return restarted;
    },
    // L'autre a décroché (« ça sonne » answered, ou liste relue) : plus de « Pas de réponse » à 45 s ; il a encore 60 s
    // pour arriver (demande d'accès à la caméra la première fois)
    answered() {
      if (closed || !instant || s.phase !== 'waiting' || !waitTimer) return;
      waitTimer = clear(waitTimer);
      waitTimer = T.setTimeout(() => { waitTimer = null; dispatch({ type: 'timeout' }); }, VISIO_ANSWERED_WAIT_MS);
    },
    // Raccrocher : tout est fermé TOUT DE SUITE (caméra, micro, liaison), sans rien attendre ; « bye » part sur le
    // canal, laissé ouvert 1,5 s pour lui. Le serveur est prévenu par l'écran (visioHangupSoon), en tâche de fond.
    hangup() {
      if (closed) return Promise.resolve();
      if (chan) { lingerChan = true; try { Promise.resolve(chan.send({ t: 'bye', from: me })).catch(() => {}); } catch { /* canal fermé */ } }
      dispatch({ type: 'hangup' });
      return Promise.resolve();
    },
    end(reason) { dispatch({ type: ['declined', 'gone', 'busy', 'absent'].includes(reason) ? reason : 'bye' }); },
  };

  async function replaceVideo(nextFacing) {
    let stream;
    try { stream = await media.getUserMedia({ audio: false, video: visioConstraints(nextFacing).video }); } catch { return false; }
    const track = stream.getVideoTracks()[0];
    if (!track || closed) { for (const t of stream.getTracks()) t.stop(); return false; }
    track.enabled = s.cam;
    const old = local.getVideoTracks()[0];
    try { await videoSender()?.replaceTrack(track); } catch { /* liaison pas encore ouverte : piste ajoutée à la suivante */ }
    if (old) { local.removeTrack(old); old.stop(); }
    local.addTrack(track);
    facing = nextFacing;
    emit();
    return true;
  }
}
