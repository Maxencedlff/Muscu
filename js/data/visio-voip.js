// ═══════════════════════════════════════════════════════════
//  La visio sonne app fermée (docs/VISIO.md, section 5 ter) : jeton VoIP de cet iPhone (PushKit) inscrit au serveur,
//  et événements de l'écran d'appel d'iOS (CallKit) traduits pour js/features/visio-ui.js. Sans affichage.
//
//  - Module natif : MdlfVisioCall (ios/App/App/VisioCallPlugin.swift), par Native.visioCall. Absent (navigateur,
//    Android, build d'avant) ou coupé (magasin chinois : CallKit y est interdit) : rien ne change, l'app sonne
//    seulement ouverte, comme avant.
//  - Serveur : supabase/migrations/20261203010000_visio_voip.sql. push_voip_register(token, env, secret) : le jeton
//    VoIP et le secret d'appareil (tiré par l'iPhone, gardé dans son trousseau : il permet à l'iPhone de refuser ou de
//    décrocher depuis l'écran d'iOS, sans vue web, par visio_voip_respond). push_voip_unregister et push_voip_release
//    comme les notifications (js/data/push.js). Serveur sans la migration (PGRST202) : rien n'est gardé.
//  - Inscrit seulement si la visio est permise ici (wanted, calculé par visio-ui.js : compte lié à un coach ou à des
//    élèves, serveur à jour, pas de « Limites de communication ») ; retiré sinon, et à la déconnexion.
//  - mdlf_voip = { userId, token } : dernier jeton inscrit, pour le retirer (même règle que mdlf_push).
// ═══════════════════════════════════════════════════════════
'use strict';

const VOIP_KEY = 'mdlf_voip';
const VOIP_RING_KEY = 'mdlf_voip_ring';   // 'off' : « Sonner quand l'app est fermée » éteint sur cet iPhone (allumé par défaut)
const VISIO_VOIP_GRACE_MS = 3000;   // app ouverte : l'écran d'iOS a 3 s pour arriver avant la sonnerie de l'app
const VOIP_EVENT_TYPES = ['incoming', 'answer', 'end', 'mute', 'audio', 'reset'];
const VOIP_END_REASONS = ['declined', 'hangup', 'unanswered', 'remote', 'failed'];

// native : appels connus de l'écran d'iOS, id → { state: 'ringing' | 'answered', at }
// again : demande arrivée pendant une passe (rejouée ensuite) ; next : promesse de la passe rejouée
const voip = { userId: null, registered: false, busy: null, again: null, next: null, region: false, native: new Map() };

function voipStored() {
  try { const v = JSON.parse(localStorage.getItem(VOIP_KEY)); return v && typeof v.token === 'string' && typeof v.userId === 'string' ? v : null; } catch { return null; }
}
function voipStore(v) { try { if (v) localStorage.setItem(VOIP_KEY, JSON.stringify(v)); else localStorage.removeItem(VOIP_KEY); } catch { /* rien */ } }

// Réglages › Notifications › « Sonner quand l'app est fermée » : réglage de cet iPhone, allumé par défaut. Éteint, le
// jeton VoIP quitte le compte (voipSync(false)) : l'appel sonne seulement app ouverte.
function voipRingOn() { try { return localStorage.getItem(VOIP_RING_KEY) !== 'off'; } catch { return true; } }
function voipSetRingOn(on) { try { if (on) localStorage.removeItem(VOIP_RING_KEY); else localStorage.setItem(VOIP_RING_KEY, 'off'); } catch { /* rien */ } }

// L'écran d'iOS sonne ici pour ce compte (jeton inscrit par ce compte sur cet iPhone)
function voipActive(uid = account.user?.id) { return !!Native.visioCall?.available && !!uid && voipStored()?.userId === uid; }

// Logique pure : que faire du jeton de cet iPhone ? stored = mdlf_voip, uid = compte connecté, wanted = visio permise,
// done = déjà inscrit pour ce compte pendant ce lancement. → { release, unregister, register }
function voipPlan({ uid, wanted, stored, done = false }) {
  const plan = { release: null, unregister: null, register: false };
  if (stored && uid && stored.userId !== uid) plan.release = stored.token;
  if (stored && uid && stored.userId === uid && !wanted) plan.unregister = stored.token;
  plan.register = !!(uid && wanted && !done);
  return plan;
}

// Événement de l'écran d'iOS ({ type, call, reason?, muted?, active? }) → propre, ou null
const VOIP_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function voipCleanEvent(e) {
  if (!e || typeof e !== 'object' || !VOIP_EVENT_TYPES.includes(e.type)) return null;
  if (e.type === 'reset') return { type: 'reset' };
  if (e.type === 'audio') return { type: 'audio', active: e.active === true };
  const call = typeof e.call === 'string' ? e.call.toLowerCase() : '';
  if (!VOIP_UUID.test(call)) return null;
  if (e.type === 'end') return { type: 'end', call, reason: VOIP_END_REASONS.includes(e.reason) ? e.reason : 'failed' };
  if (e.type === 'mute') return { type: 'mute', call, muted: e.muted === true };
  return { type: e.type, call };
}

async function voipRpc(fn, args) {
  if (!sb || !account.user) return { ok: false, kind: 'signed_out' };
  try {
    const { error } = await sb.rpc(fn, args);
    return error ? { ok: false, kind: socialErrorKind(error) || 'server' } : { ok: true };
  } catch (e) { return { ok: false, kind: socialErrorKind(e) || 'server' }; }
}

// Met le jeton de cet iPhone en accord avec wanted (appelé à chaque changement du compte ou du coach). Une passe à la
// fois. Demandée pendant une passe (« Sonner quand l'app est fermée » éteint pendant l'inscription, qui attend le jeton
// jusqu'à 15 s au premier lancement) : la dernière demande est gardée et rejouée à la fin de la passe, jamais oubliée
// (chasse du 07/12). Rend la promesse de la passe en cours, ou de la passe rejouée.
function voipSync(wanted) {
  if (!Native.visioCall?.available) return Promise.resolve(false);
  if (voip.busy) {
    voip.again = { wanted: !!wanted };
    return voip.busy.then(() => voip.next || false);
  }
  voip.busy = voipSyncNow(!!wanted).catch(() => false).finally(() => {
    voip.busy = null;
    const again = voip.again;
    voip.again = null;
    voip.next = again ? voipSync(again.wanted) : null;
  });
  return voip.busy;
}
async function voipSyncNow(wanted) {
  const uid = account.user?.id || null;
  if (uid !== voip.userId) { voip.userId = uid; voip.registered = false; }
  const plan = voipPlan({ uid, wanted: wanted && !voip.region, stored: voipStored(), done: voip.registered });
  if (plan.release) {
    const r = await voipRpc('push_voip_release', { token: plan.release });
    if (r.ok && voipStored()?.token === plan.release && voipStored()?.userId !== uid) voipStore(null);
  }
  if (plan.unregister) {
    const r = await voipRpc('push_voip_unregister', { token: plan.unregister });
    if (r.ok) voipStore(null);
  }
  if (!plan.register) return false;
  const st = await Native.visioCall.status();
  if (!st.available) {
    // Magasin chinois (CallKit interdit) : plus jamais inscrit pendant ce lancement, jeton laissé retiré
    if (st.reason === 'region') voip.region = true;
    const old = voipStored();
    if (old?.userId === uid && (await voipRpc('push_voip_unregister', { token: old.token })).ok) voipStore(null);
    return false;
  }
  const dev = await Native.visioCall.register({ url: ACCOUNT_CONFIG.url, key: ACCOUNT_CONFIG.publishableKey });
  if (!dev || account.user?.id !== uid) return false;
  const r = await voipRpc('push_voip_register', { token: dev.token, env: dev.environment, secret: dev.secret });
  if (!r.ok) return false;   // serveur sans la migration, hors ligne : réessayé au prochain changement
  voip.registered = true;
  voipStore({ userId: uid, token: dev.token });
  return true;
}

// Déconnexion, effacement : le jeton VoIP quitte le compte AVANT la fin de session (3 s au plus, comme
// pushForgetDevice) ; sinon il reste noté et la connexion suivante d'un autre compte le retire (push_voip_release)
let VOIP_FORGET_TIMEOUT_MS = 3000;
async function voipForgetDevice() {
  const st = voipStored();
  voip.registered = false;
  if (!st || !sb) return;
  const uid = await pushSessionUserId();
  if (!uid) return;
  const fn = uid !== st.userId ? 'push_voip_release' : 'push_voip_unregister';
  let timer;
  try {
    const res = await Promise.race([
      sb.rpc(fn, { token: st.token }),
      new Promise(r => { timer = setTimeout(() => r({ error: 'timeout' }), VOIP_FORGET_TIMEOUT_MS); }),
    ]);
    if (res?.error) return;
  } catch { return; } finally { clearTimeout(timer); }
  const now = voipStored();
  if (now?.token === st.token && now.userId === st.userId) voipStore(null);
}

// Appels de l'écran d'iOS : noter, oublier, savoir. Un appel qui sonne là-bas depuis plus de 60 s est oublié (iOS l'a
// déjà fermé au bout de 45 s).
function voipNativeSet(id, state, now = Date.now()) { voip.native.set(id, { state, at: now }); }
function voipNativeForget(id) { voip.native.delete(id); }
function voipNativeKnows(id, now = Date.now()) {
  const n = voip.native.get(id);
  if (n && n.state === 'ringing' && now - n.at > 60_000) { voip.native.delete(id); return null; }
  return n || null;
}
// Appels qui sonnent sur l'écran d'iOS mais plus au serveur, d'après une liste lue APRÈS leur arrivée (ids à fermer)
function voipStaleRinging(calls, loadedFrom, now = Date.now()) {
  const out = [];
  for (const [id, n] of voip.native) {
    if (n.state !== 'ringing' || !loadedFrom || loadedFrom <= n.at) continue;
    if (!calls.some(c => c.id === id && c.state === 'ringing' && visioRingAge(c, now) < VISIO_RING_MS)) out.push(id);
  }
  return out;
}
// Un appel de l'écran d'iOS sonne ou est en cours ici (bips de l'app retenus : holdSounds)
function voipNativeBusy(now = Date.now()) {
  for (const id of [...voip.native.keys()]) voipNativeKnows(id, now);
  return voip.native.size > 0;
}

// ── Son de l'appel : l'écran d'iOS rend la session audio avant la caméra et le micro ──
//
// Cause du bug du 04/12/2026 (« en visio personne ne s'entend, dans les deux sens », builds 209 et 230) : tant que
// l'appel de l'écran d'iOS (CallKit) est en cours, CallKit tient la session audio de l'app (lecture et enregistrement).
// La vue web joue et enregistre le son dans un autre processus, avec sa propre session, que WebKit ne peut pas activer
// pendant un appel CallKit : micro muet ET son de l'autre muet (forums Apple 767949, « CallKit breaks web based
// MediaStreams », et 685268). Avant de prendre la caméra et le micro, l'appel d'iOS est donc fermé (end(id) :
// « décroché ailleurs », rien n'est renvoyé au serveur), une fois l'app au premier plan (iOS l'y amène après le
// déverrouillage ; fermé plus tôt, l'app ne s'ouvrirait pas), puis on attend que CallKit ait rendu la session
// (didDeactivate, événement « audio » : voipAudioReleased) ou 1,5 s au plus. L'appel continue dans l'écran de l'app.
const VOIP_HANDOFF_VISIBLE_MS = 60_000;   // comme VISIO_ANSWERED_WAIT_MS : l'appelant attend 60 s après le décroché
const VOIP_HANDOFF_AUDIO_MS = 1_500;
let voipAudioWaiters = [];
function voipAudioReleased() { const w = voipAudioWaiters; voipAudioWaiters = []; for (const f of w) f(); }
// doc : la page (document), passée par l'écran (js/features/visio-ui.js) ; ici, aucune dépendance au DOM
function voipWhenVisible(maxMs, doc) {
  if (doc.visibilityState === 'visible') return Promise.resolve();
  return new Promise(res => {
    let t = null;
    const on = () => { if (doc.visibilityState === 'visible') done(); };
    const done = () => { doc.removeEventListener('visibilitychange', on); clearTimeout(t); res(); };
    t = setTimeout(done, maxMs);
    doc.addEventListener('visibilitychange', on);
  });
}
// true si l'appel d'iOS a été fermé pour rendre la session ; false s'il n'y en avait pas (rien à attendre)
async function voipHandOff(id, { end, doc, visibleMs = VOIP_HANDOFF_VISIBLE_MS, audioMs = VOIP_HANDOFF_AUDIO_MS }) {
  if (!voipNativeKnows(id)) return false;
  await voipWhenVisible(visibleMs, doc);
  if (!voipNativeKnows(id)) return false;
  const released = new Promise(res => { voipAudioWaiters.push(res); setTimeout(res, audioMs); });
  end(id);
  await released;
  return true;
}
