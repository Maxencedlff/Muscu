// Visio coach ↔ élève (js/data/visio.js, js/data/visio-rtc.js, supabase/functions/visio-turn/visio-policy.js) :
// lignes du serveur, règles de temps (sonnerie, fenêtre pour rejoindre, créneau, rappels), machine d'états de
// l'appel, et l'appel lui-même entre deux faux appareils (faux WebRTC, faux canal) : qui fait l'offre, candidats
// mis en attente, reprise après coupure, caméra coupée puis reprise au retour de l'arrière-plan, raccrocher.
// Aucun réseau, aucune vraie caméra. Contrat : docs/VISIO.md ; serveur : supabase/migrations/20261201010000_visio.sql.
import { callIdOf, cleanIceServers, icePolicy, turnConfig } from '../../supabase/functions/visio-turn/visio-policy.js';

const ID = '0f0e0d0c-0b0a-4908-8706-050403020100';
const OTHER = '11111111-2222-4333-8444-555555555555';
const H = 3600_000, M = 60_000;

export default function ({ test, run, assert, sameJSON }) {
  const row = o => JSON.stringify({ id: ID, kind: 'instant', state: 'ringing', with: OTHER, as_coach: false, mine: false,
    starts_at: '2026-12-01T17:00:00Z', duration_min: 30, created_at: '2026-12-01T17:00:00Z', answered_at: null, ...o });

  test('visio : lignes du serveur nettoyées, refus de ce qui est mal formé', () => {
    const c = run(`cleanVisioCall(${row({})})`);
    sameJSON(c, { id: ID, kind: 'instant', state: 'ringing', with: OTHER, asCoach: false, mine: false, startsAt: Date.parse('2026-12-01T17:00:00Z'),
      durationMin: 30, createdAt: Date.parse('2026-12-01T17:00:00Z'), answeredAt: null });
    for (const bad of [{ id: 'x' }, { with: 'pas-un-uuid' }, { kind: 'groupe' }, { state: 'enregistré' }, { starts_at: 'demain' }]) {
      assert.equal(run(`cleanVisioCall(${row(bad)})`), null, JSON.stringify(bad));
    }
    assert.equal(run(`cleanVisioCall(${row({ duration_min: 999 })})`).durationMin, 30);
    assert.equal(run(`cleanVisioList({ calls: [${row({})}, null, 3, ${row({ id: 'x' })}] }).length`), 1);
    assert.equal(run(`cleanVisioList(null).length`), 0);
    // Clé de la conversation : la même que les messages
    assert.equal(run(`visioKeyOf(cleanVisioCall(${row({})}))`), run('CHAT_COACH'));
    assert.equal(run(`visioKeyOf(cleanVisioCall(${row({ as_coach: true })}))`), OTHER);
    sameJSON(run(`visioArgs(CHAT_COACH)`), {});
    sameJSON(run(`visioArgs('${OTHER}')`), { student: OTHER });
  });

  test('visio : appel qui sonne chez moi pendant 45 s seulement, jamais mon propre appel', () => {
    const t0 = Date.parse('2026-12-01T17:00:00Z');
    const calls = `visioStampSeen([cleanVisioCall(${row({})})], ${t0}, new Map())`;
    assert.ok(run(`visioIncoming(${calls}, ${t0 + 44_000})`));
    assert.equal(run(`visioIncoming(${calls}, ${t0 + 46_000})`), null);
    assert.equal(run(`visioIncoming([cleanVisioCall(${row({ mine: true })})], ${t0 + 1000})`), null);
    assert.equal(run(`visioIncoming([cleanVisioCall(${row({ state: 'live' })})], ${t0 + 1000})`), null);
  });

  test('visio planifiée : fenêtre pour rejoindre de 10 min avant à 30 min après la fin', () => {
    const start = Date.parse('2026-12-01T17:00:00Z');
    const c = `cleanVisioCall(${row({ kind: 'scheduled', state: 'accepted' })})`;
    assert.equal(run(`visioJoinWindow(${c}, ${start - 11 * M})`), false);
    assert.equal(run(`visioJoinWindow(${c}, ${start - 10 * M})`), true);
    assert.equal(run(`visioJoinWindow(${c}, ${start + 60 * M})`), true);
    assert.equal(run(`visioJoinWindow(${c}, ${start + 61 * M})`), false);
    assert.equal(run(`visioJoinWindow(cleanVisioCall(${row({ kind: 'scheduled', state: 'proposed' })}), ${start})`), false, 'pas encore acceptée');
  });

  test('visio planifiée : créneau (5 min à 60 jours, 15 à 120 min, sans chevauchement avec MES visios)', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    const mine = `[cleanVisioCall(${row({ kind: 'scheduled', state: 'accepted', as_coach: true, mine: true, starts_at: '2026-12-02T17:00:00Z', duration_min: 60 })})]`;
    assert.equal(run(`visioSlotProblem(${now + 4 * M}, 30, [], ${now})`), 'too_soon');
    assert.equal(run(`visioSlotProblem(${now + 61 * 24 * H}, 30, [], ${now})`), 'too_far');
    assert.equal(run(`visioSlotProblem(${now + H}, 10, [], ${now})`), 'duration');
    assert.equal(run(`visioSlotProblem(${now + H}, 30, [], ${now})`), null);
    assert.equal(run(`visioSlotProblem(${Date.parse('2026-12-02T17:30:00Z')}, 30, ${mine}, ${now})`), 'overlap');
    assert.equal(run(`visioSlotProblem(${Date.parse('2026-12-02T18:00:00Z')}, 30, ${mine}, ${now})`), null, 'juste après : permis');
    // Une visio refusée ou annulée ne bloque pas le créneau
    const declined = mine.replace("'accepted'", "'declined'").replace('"accepted"', '"declined"');
    assert.equal(run(`visioSlotProblem(${Date.parse('2026-12-02T17:30:00Z')}, 30, ${declined}, ${now})`), null);
  });

  test('visio planifiée : liste de la conversation et textes', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    const list = `[cleanVisioCall(${row({ id: OTHER, kind: 'scheduled', state: 'accepted', starts_at: '2026-12-03T17:00:00Z' })}),
      cleanVisioCall(${row({ kind: 'scheduled', state: 'proposed', starts_at: '2026-12-02T08:00:00Z' })}),
      cleanVisioCall(${row({ id: '22222222-2222-4222-8222-222222222222', kind: 'scheduled', state: 'accepted', starts_at: '2026-11-30T08:00:00Z' })})]`;
    const l = run(`visioScheduled(${list}, CHAT_COACH, ${now})`);
    sameJSON(l.map(c => c.id), [ID, OTHER], 'la plus proche d\'abord, la passée retirée');
    assert.equal(run(`visioScheduled(${list}, '${OTHER}', ${now}).length`), 0, 'pas la conversation d\'un autre');
    assert.equal(run(`visioStateText(cleanVisioCall(${row({ kind: 'scheduled', state: 'proposed' })}), ${now})`), 'À confirmer');
    assert.equal(run(`visioStateText(cleanVisioCall(${row({ kind: 'scheduled', state: 'proposed', as_coach: true })}), ${now})`), 'En attente de réponse');
    assert.equal(run(`visioStateText(cleanVisioCall(${row({ kind: 'scheduled', state: 'declined', as_coach: true })}), ${now})`), 'Refusée');
    const tomorrow = run(`(() => { const d = new Date(${now}); d.setDate(d.getDate() + 1); d.setHours(18, 30, 0, 0); return d.getTime(); })()`);
    assert.equal(run(`visioWhenText({ startsAt: ${tomorrow}, durationMin: 45 }, ${now})`), 'Demain à 18:30 · 45 min');
  });

  test('visio planifiée : rappels locaux 10 min avant et à l\'heure, futurs seulement, 64 au plus', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    const start = Date.parse('2026-12-01T10:05:00Z');
    const plan = run(`visioReminderPlan([cleanVisioCall(${row({ kind: 'scheduled', state: 'accepted', starts_at: '2026-12-01T10:05:00Z' })}),
      cleanVisioCall(${row({ id: OTHER, kind: 'scheduled', state: 'proposed', starts_at: '2026-12-01T12:00:00Z' })})], k => k === CHAT_COACH ? 'Sophie' : null, ${now})`);
    assert.equal(plan.length, 1, '10 min avant déjà passé ; une visio pas encore acceptée n\'a pas de rappel');
    assert.equal(plan[0].at, start);
    assert.equal(plan[0].id, 7200);
    assert.equal(plan[0].title, 'Visio avec Sophie maintenant');
    const many = run(`visioReminderPlan(Array.from({ length: 40 }, (_, i) => ({ id: 'c' + i, kind: 'scheduled', state: 'accepted', asCoach: true, with: '${OTHER}',
      startsAt: ${now} + (i + 1) * 86400000, durationMin: 30 })), () => 'Léa', ${now})`);
    assert.equal(many.length, 64);
    assert.equal(many[63].id, 7263);
    assert.match(many[0].title, /^Visio avec Léa dans 10 min$/);
  });

  test('visio : machine d\'états de l\'appel', () => {
    const go = (...evs) => run(`[${evs.map(e => JSON.stringify(e)).join(',')}].reduce(visioReduce, visioInitial(0))`);
    assert.equal(go({ type: 'media-ok' }).phase, 'joining');
    assert.equal(go({ type: 'media-ok' }, { type: 'joined' }).phase, 'waiting');
    assert.equal(go({ type: 'media-ok' }, { type: 'joined' }, { type: 'peer' }).phase, 'connecting');
    const live = go({ type: 'media-ok' }, { type: 'joined' }, { type: 'peer' }, { type: 'connected', at: 5000 });
    assert.equal(live.phase, 'live');
    assert.equal(live.startedAt, 5000);
    const back = go({ type: 'media-ok' }, { type: 'joined' }, { type: 'peer' }, { type: 'connected', at: 5000 }, { type: 'lost' }, { type: 'connected', at: 9000 });
    assert.equal(back.phase, 'live');
    assert.equal(back.startedAt, 5000, 'la durée continue après une reprise');
    assert.equal(go({ type: 'media-denied' }).reason, 'denied');
    assert.equal(go({ type: 'media-ok' }, { type: 'joined' }, { type: 'timeout' }).reason, 'no-answer');
    assert.equal(go({ type: 'media-ok' }, { type: 'joined' }, { type: 'peer' }, { type: 'timeout' }).phase, 'connecting', 'pas de « Pas de réponse » une fois l\'autre là');
    // Fin : état absorbant
    const ended = go({ type: 'media-ok' }, { type: 'hangup' }, { type: 'connected' }, { type: 'bye' });
    assert.equal(ended.phase, 'ended');
    assert.equal(ended.reason, 'hangup');
    // Sans caméra : le son seul, la caméra ne se rallume pas
    const audio = go({ type: 'media-ok', video: false }, { type: 'cam', on: true });
    assert.equal(audio.cam, false);
    const r = go({ type: 'media-ok' }, { type: 'remote-media', mic: false, cam: true, away: true });
    assert.equal(r.remoteMic, false);
    assert.equal(r.remoteAway, true);
    assert.equal(run(`visioClock({ startedAt: 0 }, 3_727_000)`), '1:02:07');
    assert.equal(run(`visioClock({ startedAt: 0 }, 187_000)`), '3:07');
    assert.equal(run(`visioEndText('declined')`), 'Appel refusé');
    assert.equal(run(`visioEndText('inconnu')`), 'Connexion perdue');
  });

  test('visio : signalisation reçue vérifiée (forme, taille), serveurs ICE avec repli STUN', () => {
    const from = 'abcdefgh12345678';
    sameJSON(run(`visioCleanSignal({ t: 'hello', from: '${from}', coach: true, extra: 1 })`), { t: 'hello', from, coach: true, ack: false });
    assert.equal(run(`visioCleanSignal({ t: 'hello', from: 'x' })`), null, 'identifiant trop court');
    assert.equal(run(`visioCleanSignal({ t: 'eval', from: '${from}' })`), null);
    assert.equal(run(`visioCleanSignal({ t: 'offer', from: '${from}', sdp: { type: 'answer', sdp: 'v=0' } })`), null, 'type incohérent');
    assert.equal(run(`visioCleanSignal({ t: 'offer', from: '${from}', sdp: { type: 'offer', sdp: 'x'.repeat(40001) } })`), null);
    assert.equal(run(`visioCleanSignal({ t: 'ice', from: '${from}', candidate: { candidate: 'x'.repeat(1001) } })`), null);
    sameJSON(run(`visioCleanSignal({ t: 'media', from: '${from}', mic: false })`), { t: 'media', from, mic: false, cam: true, away: false });
    sameJSON(run(`visioIceConfig(null)`), { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }], iceTransportPolicy: 'all', turn: false });
    sameJSON(run(`visioIceConfig({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }], policy: 'relay' })`).iceTransportPolicy, 'all', 'jamais relay sans TURN');
    const t = run(`visioIceConfig({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'u', credential: 'c' }], policy: 'relay' })`);
    assert.equal(t.iceTransportPolicy, 'relay');
    assert.equal(t.turn, true);
  });

  test('visio-turn : règles pures (corps, clé, nettoyage des serveurs, politique)', () => {
    assert.equal(callIdOf({ call_id: ID }), ID);
    assert.equal(callIdOf({ call_id: ID.toUpperCase() }), null);
    assert.equal(callIdOf(null), null);
    const env = o => k => o[k];
    assert.equal(turnConfig(env({})), null);
    assert.equal(turnConfig(env({ CLOUDFLARE_TURN_KEY_ID: 'abc', CLOUDFLARE_TURN_API_TOKEN: 'x'.repeat(30) })), null);
    assert.ok(turnConfig(env({ CLOUDFLARE_TURN_KEY_ID: 'a'.repeat(32), CLOUDFLARE_TURN_API_TOKEN: 'faux-'.repeat(6) })));
    const s = cleanIceServers({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' },
      { urls: ['turns:turn.cloudflare.com:5349?transport=tcp', 'turn:turn.cloudflare.com:53?transport=udp', 'javascript:alert(1)'], username: 'u', credential: 'c', extra: 'x' }] });
    assert.deepEqual(s, [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turns:turn.cloudflare.com:5349?transport=tcp'], username: 'u', credential: 'c' }]);
    assert.equal(cleanIceServers({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'] }] }), null, 'TURN sans identifiant');
    assert.equal(cleanIceServers({}), null);
    assert.equal(icePolicy(env({ VISIO_RELAY_ONLY: '1' })), 'relay');
    assert.equal(icePolicy(env({})), 'all');
  });

  // ── L'appel entre deux faux appareils ──────────────────────
  // Faux WebRTC : une offre et une réponse échangées relient les deux liaisons (connectionState « connected »),
  // la coupure est simulée par cut(). Faux canal : un bus en mémoire par sujet, livraison asynchrone, dans l'ordre.
  const harness = `(() => {
    const buses = {};
    const transport = log => ({ open(topic, onMessage) {
      const bus = buses[topic] ||= []; const me = { onMessage }; bus.push(me);
      return { ready: Promise.resolve(), send: async p => { log.push(p.t); for (const o of [...bus]) if (o !== me) await Promise.resolve().then(() => o.onMessage(JSON.parse(JSON.stringify(p)))); return 'ok'; },
        close: () => { bus.splice(bus.indexOf(me), 1); } };
    } });
    const pcs = [];
    class FakePc {
      constructor(cfg) { this.cfg = cfg; this.senders = []; this.connectionState = 'new'; this.signalingState = 'stable'; this.localDescription = null; this.remoteDescription = null; this.cands = []; this.params = {}; pcs.push(this); }
      addTrack(track, stream) { const s = { track, getParameters: () => ({ ...this.params }), setParameters: async p => { this.params = p; }, replaceTrack: async t => { s.track = t; } }; this.senders.push(s); this.stream = stream; return s; }
      getSenders() { return this.senders; }
      async createOffer(o) { this.restarted = !!o?.iceRestart; return { type: 'offer', sdp: 'v=0 offre ' + pcs.indexOf(this) }; }
      async createAnswer() { return { type: 'answer', sdp: 'v=0 réponse ' + pcs.indexOf(this) }; }
      async setLocalDescription(d) { this.localDescription = d; this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
        setTimeout(() => this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 }) } }), 0);
        if (d.type === 'answer') this.up(); }
      async setRemoteDescription(d) { this.remoteDescription = d; this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable'; if (d.type === 'answer') this.up(); }
      async addIceCandidate(c) { if (!this.remoteDescription) throw new Error('trop tôt'); this.cands.push(c); }
      up() { setTimeout(() => { if (this.closed) return; this.connectionState = 'connected'; this.onconnectionstatechange?.(); this.ontrack?.({ streams: [{ id: 'distant' }], track: {} }); }, 0); }
      cut(st = 'disconnected') { this.connectionState = st; this.onconnectionstatechange?.(); }
      close() { this.closed = true; }
    }
    const track = kind => ({ kind, enabled: true, readyState: 'live', muted: false, stop() { this.readyState = 'ended'; } });
    const stream = (v = true) => { const t = [track('audio')].concat(v ? [track('video')] : []);
      return { getTracks: () => [...t], getAudioTracks: () => t.filter(x => x.kind === 'audio'), getVideoTracks: () => t.filter(x => x.kind === 'video'),
        addTrack: x => t.push(x), removeTrack: x => t.splice(t.indexOf(x), 1) }; };
    const media = (mode = 'ok') => ({ asked: [], async getUserMedia(c) { this.asked.push(c);
      if (mode === 'denied') { const e = new Error('non'); e.name = 'NotAllowedError'; throw e; }
      if (mode === 'nocam' && c.video) { const e = new Error('pas de caméra'); e.name = 'NotFoundError'; throw e; }
      return c.audio ? stream(!!c.video) : { getVideoTracks: () => [track('video')], getTracks() { return this.getVideoTracks(); } }; } });
    // Minuteries manuelles : rien n'attend pour de vrai
    const timers = () => { const list = []; return { list, setTimeout: (f, ms) => { const t = { f, ms }; list.push(t); return t; }, clearTimeout: t => { const i = list.indexOf(t); if (i >= 0) list.splice(i, 1); },
      fire: ms => { for (const t of list.filter(x => x.ms === ms)) { list.splice(list.indexOf(t), 1); t.f(); } } }; };
    const settle = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)); };
    return { transport, FakePc, media, timers, settle, pcs };
  })()`;

  test('visio : deux appareils se relient (offre du coach), qualité bornée, micro et caméra, raccrocher', async () => {
    const h = run(`globalThis.__vh = ${harness}`);
    const logC = [], logS = [];
    const ice = async () => ({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'u', credential: 'c' }], policy: 'all' });
    const mk = (asCoach, log, states, tm, md = h.media()) => run('visioCallOpen')({ callId: ID, asCoach, transport: h.transport(log), fetchIce: ice, media: md,
      makePc: cfg => new h.FakePc(cfg), timers: tm, onChange: st => states.push(st.phase), instant: true });
    const sc = [], ss = [], tc = h.timers(), ts = h.timers();
    const student = mk(false, logS, ss, ts);
    await student.ready;
    assert.equal(student.state().phase, 'waiting');
    assert.ok(ts.list.some(t => t.ms === 45_000), 'sonnerie de 45 s armée');
    const coach = mk(true, logC, sc, tc);
    await coach.ready;
    await h.settle();
    assert.equal(coach.state().phase, 'live', sc.join(' → '));
    assert.equal(student.state().phase, 'live', ss.join(' → '));
    assert.ok(!ts.list.some(t => t.ms === 45_000), 'sonnerie arrêtée quand l\'autre arrive');
    assert.ok(logC.includes('offer') && !logS.includes('offer'), 'seul le coach fait l\'offre');
    assert.ok(logS.includes('answer'));
    const [pc] = h.pcs;
    assert.equal(pc.cfg.iceTransportPolicy, 'all');
    assert.equal(pc.cfg.iceServers[0].username, 'u', 'identifiants TURN de visio-turn');
    assert.equal(pc.senders.find(s => s.track.kind === 'video').getParameters().encodings[0].maxBitrate, 1_200_000);
    // Micro coupé : piste éteinte ici, l'autre le sait
    coach.setMic(false);
    await h.settle();
    assert.equal(coach.localStream().getAudioTracks()[0].enabled, false);
    assert.equal(student.state().remoteMic, false);
    coach.setCam(false);
    await h.settle();
    assert.equal(student.state().remoteCam, false);
    // Raccrocher : l'autre voit « Appel terminé », caméra et micro arrêtés
    await student.hangup();
    await h.settle();
    assert.equal(student.state().reason, 'hangup');
    assert.equal(coach.state().phase, 'ended');
    assert.equal(coach.state().reason, 'remote');
    assert.ok(coach.localStream().getTracks().every(t => t.readyState === 'ended'), 'caméra et micro arrêtés');
  });

  test('visio : le son part et arrive (piste du micro ajoutée à la liaison, contrainte audio, rien attendu avant beforeMedia)', async () => {
    const h = run(`${harness}`);
    const ice = async () => null;
    const md = h.media();
    let go;
    const gate = new Promise(r => { go = r; });
    const c = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: ice, media: md,
      makePc: cfg => new h.FakePc(cfg), timers: h.timers(), beforeMedia: () => gate });
    await h.settle();
    assert.equal(md.asked.length, 0, 'ni caméra ni micro avant que l\'écran d\'iOS ait rendu la session');
    go();
    await c.ready;
    assert.equal(md.asked.length, 1);
    assert.equal(md.asked[0].audio.echoCancellation, true, 'micro demandé, annulation d\'écho');
    assert.equal(c.localStream().getAudioTracks().length, 1);
    const s = run(`${harness}`);
    const st = run('visioCallOpen')({ callId: ID, asCoach: false, transport: s.transport([]), fetchIce: ice, media: s.media(), makePc: cfg => new s.FakePc(cfg), timers: s.timers() });
    const co = run('visioCallOpen')({ callId: ID, asCoach: true, transport: s.transport([]), fetchIce: ice, media: s.media(), makePc: cfg => new s.FakePc(cfg), timers: s.timers() });
    await st.ready; await co.ready; await s.settle();
    assert.equal(co.state().phase, 'live');
    for (const pc of s.pcs) assert.ok(pc.senders.some(x => x.track.kind === 'audio' && x.track.enabled), 'piste du micro envoyée des deux côtés');
    assert.equal(await run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: cfg => new h.FakePc(cfg), timers: h.timers() }).stats(), null, 'stats() sans liaison : null');
    // Raccroché pendant beforeMedia : ni caméra ni micro pris ensuite
    let go2;
    const md2 = h.media();
    const c2 = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: ice, media: md2, makePc: cfg => new h.FakePc(cfg), timers: h.timers(), beforeMedia: () => new Promise(r => { go2 = r; }) });
    await c2.hangup();
    go2();
    await c2.ready;
    assert.equal(md2.asked.length, 0);
  });

  test('visio : barre « Revenir » de l\'appel réduit', () => {
    const t0 = Date.parse('2026-12-04T10:00:00Z');
    assert.equal(run(`visioReturnText({ phase: 'live', startedAt: ${t0} }, ${t0 + 134_000})`), 'Appel en cours · 2:14');
    assert.equal(run(`visioReturnText({ phase: 'waiting', startedAt: null })`), 'Appel vidéo en cours');
    assert.equal(run(`visioReturnText({ phase: 'reconnecting', startedAt: ${t0} })`), 'Appel en cours · reconnexion…');
    assert.equal(run(`visioReturnText({ phase: 'ended', reason: 'remote' })`), 'Appel terminé');
  });

  test('visio : personne au bout de 45 s → « Pas de réponse » ; caméra refusée ; sans caméra : le son seul', async () => {
    const h = run(`${harness}`);
    const ice = async () => null;
    const tm = h.timers();
    const lone = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: tm, instant: true });
    await lone.ready;
    tm.fire(45_000);
    assert.equal(lone.state().reason, 'no-answer');
    const denied = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media('denied'), makePc: c => new h.FakePc(c), timers: h.timers() });
    await denied.ready;
    assert.equal(denied.state().reason, 'denied');
    const audio = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media('nocam'), makePc: c => new h.FakePc(c), timers: h.timers() });
    await audio.ready;
    assert.equal(audio.state().phase, 'waiting');
    assert.equal(audio.state().hasCam, false);
    assert.equal(audio.state().turn, false, 'repli STUN seul sans identifiants TURN');
    // Appel plus joignable (lien rompu, blocage) : visio-turn répond not_found
    const gone = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: async () => { const e = new Error('x'); e.kind = 'not_found'; throw e; },
      media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await gone.ready;
    assert.equal(gone.state().reason, 'gone');
  });

  test('visio : liaison coupée → reprise ICE par le coach, puis abandon au bout de 30 s', async () => {
    const h = run(`${harness}`);
    const ice = async () => null;
    const tc = h.timers(), ts = h.timers();
    const student = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: ts });
    await student.ready;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: tc });
    await coach.ready;
    await h.settle();
    const cpc = h.pcs[0];
    cpc.cut('disconnected');
    assert.equal(coach.state().phase, 'reconnecting');
    tc.fire(4_000);
    await h.settle();
    assert.equal(cpc.restarted, true, 'nouvelle offre avec iceRestart');
    assert.equal(coach.state().phase, 'live', 'reprise');
    // Côté élève : coupure → demande de reprise au coach
    const spc = h.pcs[1];
    spc.cut('failed');
    await h.settle();
    assert.equal(cpc.restarted, true);
    // Toujours coupé au bout de 30 s : appel perdu
    cpc.cut('failed');
    tc.fire(30_000);
    assert.equal(coach.state().reason, 'failed');
  });

  test('visio : arrière-plan (caméra coupée par iOS) → l\'autre prévenu, caméra reprise au retour ; changer de caméra', async () => {
    const h = run(`${harness}`);
    const ice = async () => null;
    const md = h.media();
    const student = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: ice, media: md, makePc: c => new h.FakePc(c), timers: h.timers() });
    await student.ready;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await coach.ready;
    await h.settle();
    student.suspend();
    await h.settle();
    assert.equal(coach.state().remoteAway, true);
    const before = student.localStream().getVideoTracks()[0];
    before.readyState = 'ended';   // iOS a arrêté la caméra
    await student.resume();
    await h.settle();
    assert.equal(coach.state().remoteAway, false);
    const after = student.localStream().getVideoTracks()[0];
    assert.notEqual(after, before, 'nouvelle piste vidéo');
    assert.equal(h.pcs[1].senders.find(s => s.track.kind === 'video').track, after, 'envoyée sans renégocier');
    assert.equal(student.state().facing, 'user');
    assert.equal(await student.switchCamera(), true);
    assert.equal(student.state().facing, 'environment');
    assert.equal(md.asked.at(-1).video.facingMode, 'environment');
    await coach.hangup();
  });

  test('visio : page de l\'autre rechargée (nouveau pair) → nouvelle liaison', async () => {
    const h = run(`${harness}`);
    const ice = async () => null;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await coach.ready;
    const s1 = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await s1.ready;
    await h.settle();
    assert.equal(coach.state().phase, 'live');
    s1.end('bye');   // l'onglet de l'élève se ferme sans raccrocher (aucun bye envoyé)
    const s2 = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await s2.ready;
    await h.settle();
    assert.equal(s2.state().phase, 'live');
    assert.equal(coach.state().phase, 'live');
    assert.ok(h.pcs[0].closed, 'ancienne liaison du coach fermée');
  });

  test('visio (raccrocher, 30/11) : minuteries du navigateur appelées en fonctions libres, raccroché tout de suite', async () => {
    const h = run(`${harness}`);
    // Comme Chrome et Safari : setTimeout appelé comme méthode d'un autre objet lève (« Illegal invocation »)
    const real = run('setTimeout'), realClear = run('clearTimeout');
    const strict = function (f, ms) { if (this !== undefined && this !== globalThis && this?.constructor?.name !== 'Window') throw new TypeError('Illegal invocation'); return real(f, ms); };
    run('globalThis').setTimeout = strict;
    run('globalThis').clearTimeout = function (t) { if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation'); return realClear(t); };
    try {
      const log = [];
      const call = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport(log), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), instant: true });
      await call.ready;
      assert.equal(call.state().phase, 'waiting', 'en attente (minuterie de 45 s armée sans erreur)');
      // Un seul toucher : fin immédiate, sans attendre, caméra et micro arrêtés, « bye » parti
      call.hangup();
      assert.equal(call.state().phase, 'ended');
      assert.equal(call.state().reason, 'hangup');
      assert.ok(call.localStream().getTracks().every(t => t.readyState === 'ended'), 'caméra et micro arrêtés');
      await h.settle();
      assert.ok(log.includes('bye'), '« bye » envoyé');
    } finally { run('globalThis').setTimeout = real; run('globalThis').clearTimeout = realClear; }
  });

  test('visio (raccrocher, 30/11) : serveur prévenu en tâche de fond, plusieurs essais ; appel fini jamais rouvert', async () => {
    const wait = () => Promise.resolve();
    let n = 0;
    const flaky = async () => (++n < 3 ? { ok: false, kind: 'server' } : { ok: true });
    sameJSON(await run('visioRetry')(flaky, { wait }), { ok: true });
    assert.equal(n, 3, 'trois essais');
    n = 0;
    sameJSON(await run('visioRetry')(async () => { n++; return { ok: false, kind: 'not_found' }; }, { wait }), { ok: false, kind: 'not_found' });
    assert.equal(n, 1, 'refus définitif : pas d\'autre essai');
    // Serveur qui ne répond jamais : chaque essai abandonné, le dernier résultat rendu
    n = 0;
    const r = await run('visioRetry')(() => { n++; return new Promise(() => {}); }, { delays: [0, 1, 1], timeoutMs: 5 });
    assert.equal(r.kind, 'timeout');
    assert.equal(n, 3);
    // Serveur en panne (exception) : rien ne remonte
    assert.equal((await run('visioRetry')(() => { throw new Error('panne'); }, { wait, delays: [0, 0] })).ok, false);
    // Appel immédiat fini ici : retiré de la liste, une liste relue ne le fait plus sonner
    run(`visioReset('moi')`);
    run(`visio.calls = [cleanVisioCall(${row({})})]`);
    run(`visioMarkEnded('${ID}')`);
    assert.equal(run('visio.calls.length'), 0);
    assert.equal(run(`visioDropEnded([cleanVisioCall(${row({})})]).length`), 0);
    assert.equal(run(`visioDropEnded([cleanVisioCall(${row({ kind: 'scheduled', state: 'accepted' })})]).length`), 1, 'une visio planifiée se rejoint de nouveau');
    assert.equal(run(`visioIncoming(visioDropEnded([cleanVisioCall(${row({})})]), Date.parse('2026-12-01T17:00:05Z'))`), null);
    run(`visioReset('moi')`);
  });

  test('visio (raccrocher, 30/11) : appel fini chez l\'autre vu à la liste relue, seulement si elle est partie après l\'ouverture', () => {
    const live = `[cleanVisioCall(${row({ state: 'live' })})]`;
    assert.equal(run(`visioGoneFromList('${ID}', 1000, ${live}, 2000)`), null, 'en cours');
    assert.equal(run(`visioGoneFromList('${ID}', 1000, [], 2000)`), 'remote', 'absent : fini');
    assert.equal(run(`visioGoneFromList('${ID}', 1000, [], 500)`), null, 'lecture partie avant l\'ouverture : rien conclu');
    assert.equal(run(`visioGoneFromList('${ID}', 1000, [], 0)`), null);
    assert.equal(run(`visioGoneFromList('${ID}', 1000, [cleanVisioCall(${row({ state: 'declined' })})], 2000)`), 'declined');
    assert.equal(run(`visioGoneFromList('${ID}', 1000, [cleanVisioCall(${row({ state: 'missed' })})], 2000)`), 'remote');
  });

  test('visio (sonnerie, 30/11) : sons fabriqués ici, WAV mono 16 bits, boucles de 3 s et 5 s', () => {
    for (const [kind, loop] of [['ring', 3], ['ringback', 5]]) {
      const buf = run(`visioSoundWav(VISIO_SOUND_SPECS.${kind}, 8000)`);
      const v = new DataView(buf), tag = o => String.fromCharCode(...new Uint8Array(buf, o, 4));
      assert.equal(tag(0), 'RIFF'); assert.equal(tag(8), 'WAVE'); assert.equal(tag(36), 'data');
      assert.equal(v.getUint16(22, true), 1, 'mono');
      assert.equal(v.getUint16(34, true), 16, '16 bits');
      assert.equal(v.getUint32(40, true), loop * 8000 * 2, `${kind} : ${loop} s`);
      let peak = 0;
      for (let i = 44; i < buf.byteLength; i += 2) peak = Math.max(peak, Math.abs(v.getInt16(i, true)));
      assert.ok(peak > 2000 && peak <= 32767, `${kind} : audible sans saturer (${peak})`);
    }
    // Retour d'appel discret : bien moins fort que la sonnerie
    const peakOf = k => { const b = run(`visioSoundWav(VISIO_SOUND_SPECS.${k}, 8000)`), v = new DataView(b); let p = 0; for (let i = 44; i < b.byteLength; i += 2) p = Math.max(p, Math.abs(v.getInt16(i, true))); return p; };
    assert.ok(peakOf('ringback') < peakOf('ring') / 3);
  });

  test('visio (relecture du 01/12) : raccroché pendant la demande d\'accès → caméra et micro reçus ensuite arrêtés', async () => {
    const h = run(`${harness}`);
    let give;
    const slow = { getUserMedia: () => new Promise(r => { give = r; }) };
    const call = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: async () => null, media: slow, makePc: c => new h.FakePc(c), timers: h.timers() });
    await call.hangup();
    assert.equal(call.state().phase, 'ended');
    const tracks = [{ kind: 'video', stop() { this.stopped = true; } }, { kind: 'audio', stop() { this.stopped = true; } }];
    give({ getTracks: () => tracks, getAudioTracks: () => [tracks[1]], getVideoTracks: () => [tracks[0]] });
    await call.ready;
    assert.ok(tracks.every(t => t.stopped), 'pistes arrêtées');
    assert.equal(call.localStream(), null);
  });

  test('visio (relecture du 01/12) : offre perdue → refaite au bout de 10 s ; reprise jamais doublée', async () => {
    const h = run(`${harness}`);
    const tc = h.timers(), ts = h.timers();
    // Canal qui perd la première offre du coach
    const base = h.transport([]);
    let dropped = 0;
    const lossy = { open(topic, on) { const c = base.open(topic, on); return { ...c, send: p => (p.t === 'offer' && !dropped++ ? Promise.resolve('ok') : c.send(p)) }; } };
    const student = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: ts });
    await student.ready;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: lossy, fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: tc });
    await coach.ready;
    await h.settle();
    assert.equal(student.state().phase, 'connecting', 'bloqué sans l\'offre');
    assert.ok(tc.list.some(t => t.ms === 10_000), 'minuterie de négociation armée');
    tc.fire(10_000);
    await h.settle();
    assert.equal(coach.state().phase, 'live');
    assert.equal(student.state().phase, 'live');
    // Une demande de reprise pendant qu'une offre est en route n'en refait pas une deuxième
    const pc = h.pcs[0];
    pc.signalingState = 'have-local-offer';
    let offers = 0; const orig = pc.createOffer.bind(pc); pc.createOffer = async o => { offers++; return orig(o); };
    pc.cut('failed');
    await h.settle();
    assert.equal(offers, 0, 'reprise ignorée tant qu\'une offre est en route');
    // Toujours rien au bout de 30 s : abandon
    tc.fire(30_000);
    assert.equal(coach.state().reason, 'failed');
  });

  test('visio (relecture du 01/12) : l\'autre a décroché → plus de « Pas de réponse » à 45 s, 60 s de plus pour arriver', async () => {
    const h = run(`${harness}`);
    const tm = h.timers();
    const call = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: tm, instant: true });
    await call.ready;
    call.answered();
    assert.ok(!tm.list.some(t => t.ms === 45_000) && tm.list.some(t => t.ms === 60_000));
    tm.fire(45_000);
    assert.equal(call.state().phase, 'waiting');
    tm.fire(60_000);
    assert.equal(call.state().reason, 'no-answer');
  });

  test('visio (relecture du 01/12) : identifiants TURN renouvelés toutes les 15 min sans couper la liaison', async () => {
    const h = run(`${harness}`);
    const tc = h.timers();
    let n = 0;
    const ice = async () => ({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'u' + (++n), credential: 'c' }], policy: 'all' });
    const student = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await student.ready;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: tc });
    await coach.ready;
    await h.settle();
    const pc = h.pcs[0];
    let set = null; pc.getConfiguration = () => pc.cfg; pc.setConfiguration = c => { set = c; };
    tc.fire(15 * 60_000);
    await h.settle();
    assert.equal(set?.iceServers[0].username, 'u3', 'nouveaux identifiants posés');
    assert.ok(tc.list.some(t => t.ms === 15 * 60_000), 'renouvellement suivant armé');
    assert.equal(coach.state().phase, 'live');
  });

  test('visio (plafond zéro frais) : refusé au lancement → « indisponibles jusqu\'au 1er du mois » ; au plafond pendant l\'appel : continue, prévenu', async () => {
    const h = run(`${harness}`);
    const quota = async () => { const e = new Error('x'); e.kind = 'quota'; throw e; };
    const refused = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: quota, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await refused.ready;
    assert.equal(refused.state().reason, 'quota');
    assert.match(run(`visioEndText('quota', false)`), /^Les appels vidéo sont indisponibles jusqu'au 1er du mois\. Écris à ton coach en attendant\.$/);
    assert.match(run(`visioEndText('quota', true)`), /jusqu'au 1er du mois \(limite mensuelle atteinte\)\. Écris à ton élève/);
    assert.equal(run(`visioErrorText('quota', true)`), run(`visioEndText('quota', true)`));
    // En cours d'appel : dernier renouvellement (last) → l'appel continue, l'écran le dit, plus aucun renouvellement
    let n = 0;
    const ice = async () => ({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'u', credential: 'c' }], policy: 'all', last: ++n > 2 });
    const tc = h.timers();
    const student = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await student.ready;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: ice, media: h.media(), makePc: c => new h.FakePc(c), timers: tc });
    await coach.ready;
    await h.settle();
    h.pcs[0].getConfiguration = () => ({}); h.pcs[0].setConfiguration = () => {};
    tc.fire(15 * 60_000);
    await h.settle();
    assert.equal(coach.state().phase, 'live');
    assert.equal(coach.state().turnLast, true);
    assert.ok(!tc.list.some(t => t.ms === 15 * 60_000), 'plus de renouvellement après le dernier');
  });

  test('visio : 90 minutes au plus par appel, avertissement à 80', async () => {
    const h = run(`${harness}`);
    const tc = h.timers();
    const student = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: h.timers() });
    await student.ready;
    const coach = run('visioCallOpen')({ callId: ID, asCoach: true, transport: h.transport([]), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: tc });
    await coach.ready;
    await h.settle();
    const delays = tc.list.map(t => t.ms);
    assert.ok(delays.some(d => d > 79 * 60_000 && d <= 80 * 60_000) && delays.some(d => d > 89 * 60_000 && d <= 90 * 60_000), delays.join(','));
    tc.list.filter(t => t.ms <= 80 * 60_000 && t.ms > 79 * 60_000).forEach(t => t.f());
    assert.equal(coach.state().limitSoon, true);
    tc.list.filter(t => t.ms > 89 * 60_000).forEach(t => t.f());
    assert.equal(coach.state().reason, 'limit');
    assert.equal(run(`visioEndText('limit')`), 'Durée maximale atteinte : 90 minutes');
    assert.equal(run(`visioSlotProblem(${Date.now()} + 3600000, 120, [], ${Date.now()})`), 'duration', 'visio planifiée : 90 min au plus');
  });

  test('visio-turn (plafond) : seuil réglable borné aux 1000 Go gratuits, usage de l\'analytique de Cloudflare, cache par configuration', async () => {
    const m = await import('../../supabase/functions/visio-turn/visio-policy.js');
    const env = o => k => o[k];
    assert.equal(m.capGb(env({})), 700);
    assert.equal(m.capGb(env({ VISIO_TURN_CAP_GB: '650' })), 650);
    assert.equal(m.capGb(env({ VISIO_TURN_CAP_GB: '1500' })), 700, 'jamais au-delà du gratuit');
    assert.equal(m.analyticsConfig(env({ CLOUDFLARE_ANALYTICS_TOKEN: 'faux-'.repeat(5) })), null, 'sans compte');
    assert.equal(m.parseTurnUsage({ data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [{ sum: { egressBytes: 2_500_000_000 } }] }] } } }), 2.5);
    assert.equal(m.parseTurnUsage({ errors: [{ message: 'non' }] }), null);
    assert.equal(m.parseTurnUsage({ data: {} }), null);
    assert.equal(m.monthStartIso(Date.parse('2026-12-17T08:00:00Z')), '2026-12-01T00:00:00.000Z');
    const c = m.makeUsageCache(1000);
    c.set('a', 3, 0);
    assert.equal(c.get('a', 500), 3);
    assert.equal(c.get('b', 500), undefined, 'autre configuration');
    assert.equal(c.get('a', 1500), undefined, 'périmé');
    // 700 Go au pire (deux flux de 1,25 Mbit/s) ≈ 622 heures d'appel relayé par mois
    const hours = 700e9 / (2 * 1.25e6 / 8 * 3600);
    assert.ok(hours > 620 && hours < 625, String(hours));
  });

  // ── Chasse du 07/12 : visio, appels et notifications ──

  test('visio (chasse 07/12) : horloge en avance ou en retard → ça sonne quand même 45 s, comptées depuis l\'arrivée ici', () => {
    const t0 = Date.parse('2026-12-01T17:00:00Z');
    // Appareil en avance de 60 s : avant, now - createdAt = 60 s → jamais de sonnerie
    const ahead = `visioStampSeen([cleanVisioCall(${row({})})], ${t0 + 60_000}, new Map())`;
    assert.ok(run(`visioIncoming(${ahead}, ${t0 + 61_000})`), 'en avance : sonne');
    assert.ok(run(`visioIncoming(${ahead}, ${t0 + 104_000})`), 'encore 45 s depuis l\'arrivée');
    assert.equal(run(`visioIncoming(${ahead}, ${t0 + 106_000})`), null);
    assert.equal(run(`visioRingLeft(${ahead}[0], ${t0 + 70_000})`), 35_000);
    // En retard de 10 min : la sonnerie ne dure pas 10 min de plus
    const behind = `visioStampSeen([cleanVisioCall(${row({})})], ${t0 - 600_000}, new Map())`;
    assert.equal(run(`visioIncoming(${behind}, ${t0 - 600_000 + 46_000})`), null);
    // Vu une fois : gardé d'une lecture à l'autre (la sonnerie ne repart pas de zéro)
    const kept = run(`(() => { const m = new Map(); visioStampSeen([cleanVisioCall(${row({})})], 1000, m); return visioStampSeen([cleanVisioCall(${row({})})], 9000, m)[0].seenAt; })()`);
    assert.equal(kept, 1000);
    // Seuls les appels immédiats qui sonnent sont datés
    assert.equal(run(`visioStampSeen([cleanVisioCall(${row({ state: 'live' })})], 5, new Map())[0].seenAt`), undefined);
  });

  test('visio (chasse 07/12) : relecture demandée pendant une lecture → rejouée à la fin, jamais perdue', async () => {
    run('visioReset(null)');
    const ring = row({ id: OTHER, with: ID });
    const r = await run(`(async () => {
      let n = 0, release;
      const rpc = () => { n++; if (n === 1) return new Promise(res => { release = () => res({ ok: true, data: { calls: [] } }); });
        return Promise.resolve({ ok: true, data: { calls: [${ring}] } }); };
      const first = visioRefresh({ rpc });
      const second = visioRefresh({ rpc });   // « ça sonne » pendant la première lecture
      release();
      await first; await second;
      return { n, calls: visio.calls.map(c => c.state), again: visio.again };
    })()`);
    assert.equal(r.n, 2, 'une seconde lecture est partie');
    sameJSON(r.calls, ['ringing'], 'l\'appel arrivé entre-temps est vu');
    assert.equal(r.again, null);
    run('visioReset(null)');
  });

  test('visio (chasse 07/12) : appel décroché ici, appelant parti pendant que ça sonnait → fin « absent », jamais d\'attente sans fin', async () => {
    const h = run(`${harness}`);
    const tm = h.timers();
    // L'élève décroche (instant: false), l'appelant n'est plus là
    const call = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: async () => null, media: h.media(),
      makePc: c => new h.FakePc(c), timers: tm, instant: false, waitMs: run('VISIO_CALLER_WAIT_MS') });
    await call.ready;
    assert.equal(call.state().phase, 'waiting');
    assert.ok(tm.list.some(t => t.ms === 30_000), 'délai de 30 s armé');
    call.answered();   // la liste dit « live » : rien ne change pour l'appelé
    assert.ok(tm.list.some(t => t.ms === 30_000) && !tm.list.some(t => t.ms === 60_000));
    tm.fire(30_000);
    assert.equal(call.state().reason, 'absent');
    assert.equal(run(`visioEndText('absent')`), 'L\'autre a quitté l\'appel');
    // Visio planifiée rejointe (sans waitMs) : elle attend l'autre, sans délai
    const tm2 = h.timers();
    const plan = run('visioCallOpen')({ callId: ID, asCoach: false, transport: h.transport([]), fetchIce: async () => null, media: h.media(),
      makePc: c => new h.FakePc(c), timers: tm2, instant: false });
    await plan.ready;
    assert.ok(!tm2.list.some(t => [30_000, 45_000].includes(t.ms)));
    // L'appelant est là : le délai tombe dès son « bonjour »
    const tc = h.timers(), ts = h.timers();
    const coach = run('visioCallOpen')({ callId: OTHER, asCoach: true, transport: h.transport([]), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: tc, instant: true });
    await coach.ready;
    const student = run('visioCallOpen')({ callId: OTHER, asCoach: false, transport: h.transport([]), fetchIce: async () => null, media: h.media(), makePc: c => new h.FakePc(c), timers: ts, instant: false, waitMs: 30_000 });
    await student.ready;
    await h.settle();
    assert.ok(!ts.list.some(t => t.ms === 30_000), 'délai arrêté : l\'appelant est arrivé');
    assert.equal(student.state().phase, 'live');
    await coach.hangup(); await h.settle();
  });

  test('visio (chasse 07/12) : liste relue, appel « live » sans l\'autre depuis 75 s → fini ; occupé', () => {
    const live = `[cleanVisioCall(${row({ state: 'live' })})]`;
    assert.equal(run(`visioGoneFromList('${ID}', 1000, ${live}, 2000, { alone: true, now: 1000 + 76_000 })`), 'absent');
    assert.equal(run(`visioGoneFromList('${ID}', 1000, ${live}, 2000, { alone: true, now: 1000 + 30_000 })`), null, 'trop tôt');
    assert.equal(run(`visioGoneFromList('${ID}', 1000, ${live}, 2000, { alone: false, now: 1000 + 600_000 })`), null, 'l\'autre est là');
    // Occupé : fin propre, texte, et end('busy') depuis l'écran
    const s = run(`visioReduce({ ...visioInitial(0), phase: 'waiting' }, { type: 'busy' })`);
    assert.equal(s.reason, 'busy');
    assert.equal(run(`visioEndText('busy')`), 'Occupé : déjà en appel');
    assert.equal(run(`visioReduce({ ...visioInitial(0), phase: 'live' }, { type: 'absent' }).reason`), 'absent');
  });

  test('visio (chasse 07/12) : page fermée pendant un appel → serveur et autre prévenus en keepalive', () => {
    const sent = run(`(() => { const out = []; const ok = visioBeacon({ url: 'https://x.supabase.co', key: 'pk', token: 'jwt' }, '${ID}', '${OTHER}',
      (u, o) => { out.push({ u, keepalive: o.keepalive, auth: o.headers.Authorization, apikey: o.headers.apikey, body: JSON.parse(o.body) }); return Promise.resolve(); });
      return { ok, out }; })()`);
    assert.equal(sent.ok, true);
    sameJSON(sent.out[0], { u: 'https://x.supabase.co/rest/v1/rpc/visio_hangup', keepalive: true, auth: 'Bearer jwt', apikey: 'pk', body: { call: ID } });
    sameJSON(sent.out[1], { u: `https://x.supabase.co/realtime/v1/api/broadcast/${encodeURIComponent('visio-u:' + OTHER)}/events/ring?private=true`,
      keepalive: true, auth: 'Bearer jwt', apikey: 'pk', body: { t: 'cancel', call: ID } });
    assert.equal(run(`visioBeacon({ url: 'u', key: 'k', token: null }, '${ID}', '${OTHER}', () => { throw new Error('jamais'); })`), false, 'sans jeton : rien');
    assert.equal(run(`visioBeacon({ url: 'u', key: 'k', token: 't' }, 'pas-un-id', '${OTHER}', () => { throw new Error('jamais'); })`), false);
  });

  test('visio (chasse 07/12) : appel manqué gardé 24 h, montré une fois, effacé au rappel', () => {
    run(`__vmUser = account.user; account.user = { id: 'compte-a' }`);
    run(`localStorage.removeItem('mdlf_visio_missed')`);
    const t0 = Date.parse('2026-12-01T17:00:00Z');
    run(`visioMissedNote(cleanVisioCall(${row({})}), ${t0})`);
    run(`visioMissedNote(cleanVisioCall(${row({})}), ${t0 + 5})`);   // noté deux fois : une seule trace
    run(`visioMissedNote(cleanVisioCall(${row({ mine: true, id: OTHER })}), ${t0})`);   // mon propre appel : jamais
    sameJSON(run(`visioMissedFor([], CHAT_COACH, visioMissedLoad(), ${t0 + 60_000})`), { id: ID, at: t0, count: 1 });
    assert.equal(run(`visioMissedFor([], CHAT_COACH, visioMissedLoad(), ${t0 + 25 * H})`), null, 'plus de 24 h');
    assert.equal(run(`visioMissedFor([], '${OTHER}', visioMissedLoad(), ${t0 + 60_000})`), null, 'autre conversation');
    // Le serveur renvoie aussi les manqués (visio_list) : réunis, sans doublon
    const srv = `[cleanVisioCall(${row({ id: OTHER, state: 'missed', created_at: '2026-12-01T17:10:00Z' })})]`;
    sameJSON(run(`visioMissedFor(${srv}, CHAT_COACH, visioMissedLoad(), ${t0 + 20 * M})`), { id: OTHER, at: t0 + 10 * M, count: 2 });
    run(`visioMissedSeen(CHAT_COACH, ${srv})`);
    assert.equal(run(`visioMissedFor(${srv}, CHAT_COACH, visioMissedLoad(), ${t0 + 20 * M})`), null, 'rappelé : plus montré');
    run(`visioMissedNote(cleanVisioCall(${row({})}), ${t0})`);
    assert.equal(run(`visioMissedFor([], CHAT_COACH, visioMissedLoad(), ${t0 + M})`), null, 'déjà vu : pas noté de nouveau');
    {   // stockage abîmé : rien de cassé
      run(`localStorage.setItem('mdlf_visio_missed', '{pas du json')`);
      sameJSON(run('visioMissedLoad()'), { list: [], seen: [] });
    }
    run(`localStorage.removeItem('mdlf_visio_missed')`);
    run(`account.user = __vmUser`);
  });

  test('visio (audit RSSI 08/12) : appel manqué de A jamais vu par B sur le même appareil (déconnexion, ou clé laissée)', () => {
    const t0 = Date.parse('2026-12-01T17:00:00Z');
    run(`__vmUser = account.user; account.user = { id: 'compte-a' }; localStorage.removeItem('mdlf_visio_missed')`);
    run(`visioMissedNote(cleanVisioCall(${row({})}), ${t0})`);
    assert.ok(run(`visioMissedFor([], CHAT_COACH, visioMissedLoad(), ${t0 + M})`), 'A voit son appel manqué');
    // Déconnexion de A (caches d'un compte effacés), connexion de B : rien
    assert.ok(run('CROSS_USER_CACHE_KEYS.includes("mdlf_visio_missed")'));
    run('clearCrossUserCaches()');
    run(`account.user = { id: 'compte-b' }`);
    assert.equal(run(`visioMissedFor([], CHAT_COACH, visioMissedLoad(), ${t0 + M})`), null, 'B après la déconnexion de A');
    // Clé laissée par A (session finie sans déconnexion) : rangée par compte, B ne la lit pas
    run(`account.user = { id: 'compte-a' }; visioMissedNote(cleanVisioCall(${row({})}), ${t0}); account.user = { id: 'compte-b' }`);
    assert.equal(run(`visioMissedFor([], CHAT_COACH, visioMissedLoad(), ${t0 + M})`), null, 'B ne lit pas la clé de A');
    // Sans compte : rien n'est gardé
    run(`account.user = null; localStorage.removeItem('mdlf_visio_missed'); visioMissedNote(cleanVisioCall(${row({})}), ${t0})`);
    assert.equal(run(`localStorage.getItem('mdlf_visio_missed')`), null);
    run(`account.user = __vmUser; localStorage.removeItem('mdlf_visio_missed')`);
  });

  test('visio (chasse 07/12) : rappels locaux avec l\'appel et la conversation ; toucher et push ouvrent la conversation', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    const plan = run(`visioReminderPlan([cleanVisioCall(${row({ kind: 'scheduled', state: 'accepted', as_coach: true, starts_at: '2026-12-01T10:30:00Z' })})], () => 'Léa', ${now})`);
    assert.equal(plan.length, 2);
    assert.ok(plan.every(n => n.call === ID && n.key === OTHER), 'id de l\'appel et clé de la conversation');
    const t = p => run(`pushTarget(${JSON.stringify(p)}, [])`);
    sameJSON(t({ kind: 'visio_reminder', ref: '@coach' }), { tab: 'friends', screen: 'coach-mine', params: [], seg: 'students' });
    sameJSON(t({ kind: 'visio_cancelled', ref: OTHER }), { tab: 'friends', screen: 'coach-student', params: [OTHER], seg: 'students' });
    for (const kind of ['visio_proposed', 'visio_accepted', 'visio_declined']) assert.equal(t({ kind, ref: '@coach' }).screen, 'coach-mine', kind);
    sameJSON(t({ kind: 'visio_proposed', ref: '../x' }), { tab: 'friends', screen: null, params: [] });
  });
}
