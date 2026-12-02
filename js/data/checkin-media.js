// ═══════════════════════════════════════════════════════════
//  Vidéo et message vocal d'un bilan (sans DOM) : nettoyage des métadonnées, chiffrement de bout en bout, appels au
//  serveur. Contrat et choix : docs/BILANS_MEDIA.md ; serveur : supabase/migrations/20261130020000_bilans_media.sql ;
//  écrans : js/features/checkin-media-ui.js (élève), js/features/coach-media-ui.js (coach dans l'app),
//  coach-web/js/desk/media.js (coach sur ordinateur). Chargé aussi par l'appli web du coach (seules les fonctions
//  pures et ckmFetchWith y servent).
//
//  - Même chiffrement que les photos de bilan (js/data/coach-photos.js) : la clé du coach est la même (rien à créer
//    ni à relier de plus), une paire ECDH éphémère par fichier, HKDF-SHA-256 (info propre aux médias), AES-GCM 256 ;
//    identifiant, élève, coach, clé, bilan, sorte et durée liés en données authentifiées.
//  - L'élève filme ou choisit une vidéo, ou enregistre un vocal, par le module natif (NativeMedia,
//    ios/App/App/CheckinMediaPlugin.swift) : le fichier est déjà réencodé (H.264 720p, AAC). Ici, toute boîte de
//    métadonnées restante (udta, meta, uuid : lieu, appareil, date) est neutralisée (mp4Scrub), vérifiée
//    (mp4MetaFree), puis le fichier est chiffré et envoyé. Le fichier temporaire est effacé dans tous les cas.
//  - Chaque fichier est joint à UN bilan ouvert ; le coach ne le voit qu'une fois le bilan envoyé. L'élève le retire
//    quand il veut, avant ou après l'envoi (RGPD 7.3 et 17).
//  - Serveur pas à jour (PGRST202) : missing, rien ne s'affiche. Interrupteur app_config.checkin_media_on à false :
//    plus d'ajout proposé, le retrait reste.
// ═══════════════════════════════════════════════════════════
'use strict';

const CKM_BUCKET = 'checkin-media';
const CKM_INFO = 'mdlf-checkin-media-v1';
// Bornes, les mêmes que le serveur (student_media_prepare, student_media_commit)
const CKM_KINDS = {
  video: { perRequest: 2, maxMs: 60_000, maxBytes: 20_000_000, mime: 'video/mp4' },
  voice: { perRequest: 1, maxMs: 120_000, maxBytes: 2_000_000, mime: 'audio/mp4' },
};
const CKM_TOTAL = 24;                   // par sorte et par élève, chez ce coach
const CKM_MIN_MS = 1000;
const CKM_URL_TTL_S = 60;               // URL signée : lue aussitôt, jamais affichée
const CKM_RETRY_MS = 10 * 60_000;       // serveur sans la fonction : nouvel essai après 10 min
// Formes reprises des photos de bilan (js/data/coach-photos.js, chargé avant) : une seule définition
const CKM_ID_RE = CPH_ID_RE;
const CKM_PUB_RE = CPH_PUB_RE;
const CKM_IV_RE = CPH_IV_RE;
const ckmEnc = new TextEncoder();

// ── Métadonnées d'un MP4 / M4A (logique pure) ───────────────

// Boîtes (ISO BMFF) entre start et end : [{ type, start, size, head }] (head : taille de l'en-tête, 8 ou 16).
// null si une boîte déborde ou est illisible. Taille 0 : jusqu'à la fin ; taille 1 : taille sur 64 bits.
function mp4Boxes(b, start = 0, end = b.length) {
  const out = [];
  let i = start;
  while (i < end) {
    if (i + 8 > end) return null;
    let size = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    let head = 8;
    if (size === 1) {
      if (i + 16 > end) return null;
      const hi = ((b[i + 8] << 24) >>> 0) + (b[i + 9] << 16) + (b[i + 10] << 8) + b[i + 11];
      const lo = ((b[i + 12] << 24) >>> 0) + (b[i + 13] << 16) + (b[i + 14] << 8) + b[i + 15];
      size = hi * 2 ** 32 + lo;
      head = 16;
    } else if (size === 0) size = end - i;
    if (size < head || i + size > end || !/^[\x20-\x7e\xa9]{4}$/.test(type)) return null;
    out.push({ type, start: i, size, head });
    i += size;
  }
  return out;
}
// Boîtes qui portent des métadonnées (lieu ©xyz, appareil, date, XMP) : au premier niveau, dans moov et dans chaque trak
const MP4_META_TYPES = new Set(['udta', 'meta', 'uuid']);
const MP4_DESCEND = new Set(['moov', 'trak']);
// Pistes permises : image et son. Toute autre (piste de métadonnées « meta » / « mebx » qui porterait un lieu, sous-titres,
// minutage) fait refuser le fichier : l'iPhone n'en écrit pas, rien ne doit en passer
const MP4_HANDLERS = new Set(['vide', 'soun']);
// Type de la piste (hdlr de son mdia), ou null si elle n'en a pas de lisible
function mp4TrakHandler(b, trak) {
  const kids = mp4Boxes(b, trak.start + trak.head, trak.start + trak.size);
  const mdia = kids?.find(x => x.type === 'mdia');
  const inner = mdia && mp4Boxes(b, mdia.start + mdia.head, mdia.start + mdia.size);
  const h = inner?.find(x => x.type === 'hdlr');
  if (!h || h.size < h.head + 12) return null;
  const i = h.start + h.head + 8;   // version et drapeaux (4), pre_defined (4), puis le type
  return String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
}
// Toutes les boîtes à neutraliser, ou null si le fichier n'est pas un MP4 bien formé (ftyp en tête, moov et mdat)
function mp4MetaBoxes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const top = mp4Boxes(b);
  if (!top || !top.length || top[0].type !== 'ftyp' || !top.some(x => x.type === 'moov') || !top.some(x => x.type === 'mdat')) return null;
  const found = [];
  const walk = (list, depth) => {
    for (const x of list) {
      if (MP4_META_TYPES.has(x.type)) { found.push(x); continue; }
      if (x.type === 'trak' && !MP4_HANDLERS.has(mp4TrakHandler(b, x))) return false;
      if (MP4_DESCEND.has(x.type) && depth < 3) {
        const kids = mp4Boxes(b, x.start + x.head, x.start + x.size);
        if (!kids) return false;
        if (walk(kids, depth + 1) === false) return false;
      }
    }
    return true;
  };
  return walk(top, 0) ? found : null;
}
// Copie du fichier où chaque boîte de métadonnées devient une boîte « free » remplie de zéros : même taille, mêmes
// décalages (les tables d'index de moov restent justes). → { bytes, removed } ou null (pas un MP4 lisible)
function mp4Scrub(bytes) {
  const found = mp4MetaBoxes(bytes);
  if (!found) return null;
  const out = new Uint8Array(bytes);   // copie : l'original n'est pas touché
  for (const x of found) {
    out.fill(0, x.start + x.head, x.start + x.size);
    out.set([0x66, 0x72, 0x65, 0x65], x.start + 4);   // « free »
  }
  return { bytes: out, removed: found.length };
}
// Aucune boîte de métadonnées (vérifié avant l'envoi, et par le coach après le déchiffrement)
function mp4MetaFree(bytes) { const f = mp4MetaBoxes(bytes); return !!f && f.length === 0; }

// ── Chiffrement (WebCrypto) ─────────────────────────────────

// Données authentifiées : tout ce que le serveur garde en clair à côté du chiffré
function ckmAad(m) { return ckmEnc.encode([CKM_INFO, m.id, m.student, m.coach, m.keyId, m.request, m.kind, m.durationMs].join('|')); }
async function ckmAesKey(priv, pub, epkRaw, coachRaw, usage) {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array(epkRaw.length + coachRaw.length);
  salt.set(epkRaw, 0); salt.set(coachRaw, epkRaw.length);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: ckmEnc.encode(CKM_INFO) }, ikm, { name: 'AES-GCM', length: 256 }, false, [usage]);
}
// Élève : fichier chiffré pour la clé publique du coach → { epk, iv, ct }
async function ckmSeal(coachPubB64, plain, meta) {
  const coachRaw = b64ToBytes(coachPubB64);
  const coachPub = await crypto.subtle.importKey('raw', coachRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const epkRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const aes = await ckmAesKey(eph.privateKey, coachPub, epkRaw, coachRaw, 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ckmAad(meta) }, aes, plain));
  return { epk: bytesToB64(epkRaw), iv: bytesToB64(iv), ct };
}
// Coach : fichier déchiffré, ou null (autre clé, chiffré ou données liées modifiés). session : { priv, pub }
async function ckmOpen(session, row, ct, meta) {
  try {
    const epkRaw = b64ToBytes(row.epk);
    const epk = await crypto.subtle.importKey('raw', epkRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const aes = await ckmAesKey(session.priv, epk, epkRaw, b64ToBytes(session.pub), 'decrypt');
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(row.iv), additionalData: ckmAad(meta) }, aes, ct));
  } catch { return null; }
}

// ── Textes et nettoyage de ce que renvoie le serveur ────────

// Durée « 0:42 », « 1:05 »
function ckmClock(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
// Durée dite par VoiceOver : « 42 secondes », « 1 minute 5 »
function ckmSpoken(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)), m = Math.floor(s / 60), r = s % 60;
  if (!m) return t('common.spokenSeconds', { n: s });
  return r ? t('common.spokenMinSec', { n: m, s: r }) : t('common.spokenMinutes', { n: m });
}
const ckmKindOk = k => Object.hasOwn(CKM_KINDS, k);
const ckmDurOk = (kind, ms) => ckmKindOk(kind) && Number.isInteger(ms) && ms >= CKM_MIN_MS && ms <= CKM_KINDS[kind].maxMs;
const ckmTime = v => { const n = Date.parse(v); return Number.isFinite(n) ? n : null; };
function ckmCleanItem(m) {
  return m && CKM_ID_RE.test(m.id) && CKM_ID_RE.test(m.request_id) && ckmDurOk(m.kind, m.duration_ms)
    ? { id: m.id, requestId: m.request_id, kind: m.kind, durationMs: m.duration_ms, bytes: Number.isInteger(m.bytes) ? m.bytes : 0, sentAt: ckmTime(m.sent_at) } : null;
}
// student_media_state() → { coach, enabled, ready, adult, key, media: [{ id, requestId, kind, durationMs, bytes, sentAt }],
// removed: [{ id, requestId, kind, durationMs, at }] }
function cleanStudentMedia(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const k = r.key && typeof r.key === 'object' && /^[0-9a-f]{32}$/.test(r.key.key_id) && CKM_PUB_RE.test(r.key.public_key) ? { key_id: r.key.key_id, public_key: r.key.public_key } : null;
  const media = (Array.isArray(r.media) ? r.media : []).slice(0, 2 * CKM_TOTAL).map(ckmCleanItem).filter(Boolean);
  // Supprimés par le coach : l'élève en est prévenu dans le bilan (sorte et durée)
  const removed = (Array.isArray(r.removed) ? r.removed : []).slice(0, 4 * CKM_TOTAL)
    .filter(x => x && CKM_ID_RE.test(x.id) && CKM_ID_RE.test(x.request_id) && ckmKindOk(x.kind) && Number.isInteger(x.duration_ms))
    .map(x => ({ id: x.id, requestId: x.request_id, kind: x.kind, durationMs: x.duration_ms, at: ckmTime(x.removed_at) }));
  return { coach: r.coach === true, enabled: r.enabled !== false, ready: r.ready === true && !!k, adult: r.adult === true, key: k, media, removed };
}
// coach_checkin_media() → [{ id, path, requestId, kind, durationMs, epk, iv, keyId, bytes, sentAt }] (chemin vérifié)
function cleanCoachMedia(raw, student) {
  const list = raw && typeof raw === 'object' && Array.isArray(raw.media) ? raw.media : [];
  return list.slice(0, 2 * CKM_TOTAL).map(m => {
    const c = ckmCleanItem(m);
    return c && m.path === `${student}/${m.id}` && CKM_PUB_RE.test(m.epk) && CKM_IV_RE.test(m.iv) && /^[0-9a-f]{32}$/.test(m.key_id)
      ? { ...c, path: m.path, epk: m.epk, iv: m.iv, keyId: m.key_id } : null;
  }).filter(Boolean);
}
// Médias d'un bilan, vidéos d'abord puis vocal, du plus ancien au plus récent
function ckmOfRequest(list, requestId) {
  return (list || []).filter(m => m.requestId === requestId)
    .sort((a, b) => (a.kind === b.kind ? (a.sentAt || 0) - (b.sentAt || 0) : a.kind === 'video' ? -1 : 1));
}

// ── Élève : état, ajout, retrait ────────────────────────────

const ckm = { userId: null, state: null, loading: false, error: null, missing: false, triedAt: 0, busy: null };
let ckmSeq = 0;
const ckmHooks = [];
function onCkmChange(cb) { ckmHooks.push(cb); }
function ckmNotify() { ckmHooks.forEach(cb => { try { cb(); } catch { /* écran absent */ } }); }

// Module natif présent (iPhone, build avec CheckinMediaPlugin) : sans lui, rien n'est proposé
function ckmNative() { return !!(typeof NativeMedia !== 'undefined' && NativeMedia.available); }
// Tranche d'âge d'Apple connue et autre que « 18 ans ou plus » : rien n'est proposé (règle des photos de bilan)
function ckmAgeBlocked() { return typeof cphAgeBlocked === 'function' && cphAgeBlocked(); }
// Connus du serveur (sert aussi à retirer ce qui est déjà parti)
function ckmListed() { return !!(account.user && coachRole().hasCoach && ckm.state && !ckm.missing); }
function ckmDisabled() { return ckm.state?.enabled === false; }
function ckmShown() { return ckmListed() && !ckmDisabled() && !ckmAgeBlocked(); }
// Ce que le bilan peut encore recevoir de cette sorte : { ok } ou { ok: false, why }
function ckmCanAdd(requestId, kind) {
  if (!ckmKindOk(kind)) return { ok: false, why: 'invalid_media' };
  if (!ckmNative()) return { ok: false, why: 'unavailable' };
  if (!ckmShown()) return { ok: false, why: ckmAgeBlocked() ? 'not_adult' : ckmDisabled() ? 'disabled' : 'loading' };
  if (!ckm.state.ready) return { ok: false, why: 'not_ready' };
  const mine = ckm.state.media.filter(m => m.kind === kind);
  if (mine.filter(m => m.requestId === requestId).length >= CKM_KINDS[kind].perRequest) return { ok: false, why: 'request_full' };
  if (mine.length >= CKM_TOTAL) return { ok: false, why: 'too_many' };
  return { ok: true };
}

async function ckmRefresh({ minAge = 0, now = Date.now() } = {}) {
  if (!account.user || !coachRole().hasCoach) { ckm.state = null; return false; }
  if (ckm.loading || (ckm.missing && now - ckm.triedAt < CKM_RETRY_MS)) return false;
  if (minAge && ckm.state && now - ckm.triedAt < minAge) return true;
  ckm.loading = true;
  ckm.triedAt = now;
  const seq = ckmSeq;
  const r = await coachRpc('student_media_state');
  if (seq !== ckmSeq) return false;
  ckm.loading = false;
  if (!r.ok) { ckm.error = r.kind; ckm.missing = r.kind === 'missing'; if (ckm.missing) ckm.state = null; ckmNotify(); return false; }
  ckm.state = cleanStudentMedia(r.data);
  ckm.error = null; ckm.missing = false;
  ckmNotify();
  return true;
}

// Octets d'un fichier rendu par le module natif (dossier temporaire de l'app), lus par la vue web
async function ckmReadFile(path) {
  const url = NativeMedia.fileUrl(path);
  if (!url) return null;
  const res = await fetch(url, { cache: 'no-store' });
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

// Joint un fichier du module natif à un bilan ouvert : nettoyé, vérifié, chiffré, préparé (accord horodaté sur le
// serveur), envoyé, validé. Échec : rien ne reste sur le serveur. Le fichier temporaire est effacé dans tous les cas.
// file : { path, durationMs, bytes }. → { ok, media? } ou { ok: false, kind }
async function ckmAttach(requestId, kind, file) {
  if (ckm.busy) return { ok: false, kind: 'busy' };
  const can = ckmCanAdd(requestId, kind);
  if (!can.ok) { if (file?.path) NativeMedia.discard(file.path); return { ok: false, kind: can.why }; }
  ckm.busy = kind;
  ckmNotify();
  const seq = ckmSeq;
  let plain = null, sealed = null;
  try {
    const st = ckm.state, coachId = myCoach()?.user_id, me = account.user?.id;
    if (!st?.key || !coachId || !me) return { ok: false, kind: 'not_ready' };
    if (!st.adult) return { ok: false, kind: 'not_adult' };
    // Clé du coach autre que celle retenue au dernier envoi (photos ou fichiers) : l'élève doit d'abord l'accepter
    // (js/features/checkin-media-ui.js, ckmChecks), comme pour les photos (cphSend)
    const pin = typeof cphPinOf === 'function' ? cphPinOf() : null;
    if (pin && pin !== st.key.public_key) return { ok: false, kind: 'key_changed' };
    const durationMs = Math.round(Number(file?.durationMs));
    if (!ckmDurOk(kind, durationMs)) return { ok: false, kind: durationMs > CKM_KINDS[kind].maxMs ? 'too_long' : 'too_short' };
    const raw = await ckmReadFile(file.path);
    if (!raw) return { ok: false, kind: 'unreadable' };
    if (raw.length > CKM_KINDS[kind].maxBytes) { raw.fill(0); return { ok: false, kind: 'too_big' }; }
    const clean = mp4Scrub(raw);
    raw.fill(0);
    if (!clean || !mp4MetaFree(clean.bytes)) return { ok: false, kind: 'unreadable' };
    plain = clean.bytes;
    const meta = { id: crypto.randomUUID(), student: me, coach: coachId, keyId: st.key.key_id, request: requestId, kind, durationMs };
    sealed = await ckmSeal(st.key.public_key, plain, meta);
    plain.fill(0);
    const prep = await coachRpc('student_media_prepare', { media: meta.id, request: requestId, kind, key_id: meta.keyId, duration_ms: durationMs, epk: sealed.epk, iv: sealed.iv });
    if (seq !== ckmSeq) return { ok: false, kind: 'signed_out' };
    if (!prep.ok) return { ok: false, kind: prep.kind };
    const path = `${me}/${meta.id}`;
    const up = await ckmUpload(path, sealed.ct);
    const done = up.ok ? await coachRpc('student_media_commit', { media: meta.id }) : up;
    if (!done.ok) {
      await coachRpc('student_media_remove', { media: meta.id });   // rien ne reste à moitié envoyé
      if (up.ok) await ckmStorageRemove([path]);
      return { ok: false, kind: done.kind };
    }
    // Clé qui a servi : retenue comme pour les photos (même clé du coach, même alerte si elle change)
    if (typeof cphPinKey === 'function') cphPinKey(st.key.public_key, coachId);
    const item = ckmCleanItem(done.data);
    if (item && ckm.state) ckm.state.media = [item, ...ckm.state.media.filter(m => m.id !== item.id)];
    return { ok: true, media: item };
  } catch {
    return { ok: false, kind: 'server' };
  } finally {
    plain?.fill(0);
    sealed?.ct?.fill(0);
    if (file?.path) NativeMedia.discard(file.path);
    if (seq === ckmSeq) { ckm.busy = null; ckmNotify(); }
  }
}

// Chiffré vers le compartiment privé (jamais de remplacement : upsert faux)
// Dépôt et effacement : la brique commune des photos de bilan (e2eUpload, e2eRemove de js/data/coach-photos.js)
function ckmUpload(path, ct) { return e2eUpload(CKM_BUCKET, path, ct); }
function ckmStorageRemove(paths) { return e2eRemove(CKM_BUCKET, paths); }

// Retirer : la ligne d'abord (le coach perd l'accès et ce qui sert à déchiffrer disparaît), puis le fichier (la
// purge du serveur s'en charge aussi si l'appareil n'y arrive pas)
async function ckmRemove(id) {
  if (!CKM_ID_RE.test(id || '')) return { ok: false, kind: 'not_found' };
  const r = await coachRpc('student_media_remove', { media: id });
  if (!r.ok) return r;
  await ckmStorageRemove([`${account.user.id}/${id}`]);
  if (ckm.state) ckm.state.media = ckm.state.media.filter(m => m.id !== id);
  ckmNotify();
  return { ok: true };
}
// Lien rompu (quitter le coach) : le serveur a effacé les lignes ; les fichiers de mon dossier partent aussi
async function ckmForgetAll(userId) {
  if (ckm.state) ckm.state.media = [];
  if (!sb?.storage || !userId) return;
  try {
    const { data } = await sb.storage.from(CKM_BUCKET).list(userId, { limit: 100 });
    const paths = (data || []).map(o => o?.name).filter(n => CKM_ID_RE.test(n || '')).map(n => `${userId}/${n}`);
    await ckmStorageRemove(paths);
  } catch { /* la purge du serveur s'en charge */ }
}

// ── Coach : médias d'un élève ───────────────────────────────

// students : { [uid]: { media, loading, error, loadedAt } } ; missing : serveur sans la fonction ou médias éteints
const ckmCoach = { students: {}, missing: false, triedAt: 0 };
function ckmCoachOf(uid) { return ckmCoach.students[uid] ||= { media: [], loading: false, error: null, loadedAt: 0 }; }
function ckmCoachShown() { return !!(account.user && coachRole().isCoach && !ckmCoach.missing && typeof cphCoachShown === 'function' && cphCoachShown() && cphCoach.key); }

// Liste (métadonnées, rien de déchiffré) des médias de bilans envoyés, pour ma clé actuelle
async function ckmCoachLoad(uid, { now = Date.now() } = {}) {
  if (!CKM_ID_RE.test(uid || '') || !cphCoach.key) return { ok: false, kind: 'not_ready' };
  if (ckmCoach.missing && now - ckmCoach.triedAt < CKM_RETRY_MS) return { ok: false, kind: 'missing' };
  const f = ckmCoachOf(uid);
  if (f.loading) return { ok: true };
  f.loading = true;
  const seq = ckmSeq;
  const r = await coachRpc('coach_checkin_media', { student: uid });
  if (seq !== ckmSeq) return { ok: false, kind: 'signed_out' };
  f.loading = false;
  ckmCoach.triedAt = now;
  if (!r.ok) {
    // Serveur pas à jour ou médias éteints : rien ne s'affiche (nouvel essai après 10 min)
    if (r.kind === 'missing' || r.kind === 'disabled') { ckmCoach.missing = true; f.media = []; }
    f.error = r.kind; ckmNotify(); return r;
  }
  ckmCoach.missing = false;
  f.media = cleanCoachMedia(r.data, uid).filter(m => m.keyId === cphCoach.key?.key_id);
  f.error = null; f.loadedAt = now;
  ckmNotify();
  return { ok: true };
}
// Un fichier déchiffré (Blob vidéo ou audio), partagé par l'app et l'appli web du coach : client supabase-js,
// session { priv, pub }, mon identifiant ; alive() faux (session refermée pendant la lecture) : rien ne sort. Le
// chiffré n'est jamais gardé (cache: 'no-store'), le clair n'existe qu'en Blob en mémoire.
async function ckmFetchWith({ client, session, me, uid, m, alive = () => true }) {
  if (!session?.priv || !me || !client?.storage) return null;
  try {
    const { data, error } = await client.storage.from(CKM_BUCKET).createSignedUrl(m.path, CKM_URL_TTL_S);
    if (error || !data?.signedUrl) return null;
    const res = await fetch(data.signedUrl, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return null;
    const ct = new Uint8Array(await res.arrayBuffer());
    const plain = await ckmOpen(session, m, ct, { id: m.id, student: uid, coach: me, keyId: m.keyId, request: m.requestId, kind: m.kind, durationMs: m.durationMs });
    if (!plain || !alive() || !mp4MetaFree(plain)) return null;
    return new Blob([plain], { type: CKM_KINDS[m.kind].mime });
  } catch { return null; }
}
async function ckmCoachFetch(uid, m) {
  const session = cphCoach.session;
  return ckmFetchWith({ client: sb, session, me: account.user?.id, uid, m, alive: () => cphCoach.session === session });
}
// Coach : ne plus voir un fichier reçu (effacé comme un retrait de l'élève)
async function ckmCoachHide(uid, id) {
  const r = await coachRpc('coach_media_hide', { media: id });
  if (!r.ok) return r;
  const f = ckmCoachOf(uid);
  f.media = f.media.filter(m => m.id !== id);
  ckmNotify();
  return { ok: true };
}

// ── Déclencheurs ────────────────────────────────────────────

function ckmReset(userId) {
  ckmSeq++;
  Object.assign(ckm, { userId, state: null, loading: false, error: null, missing: false, triedAt: 0, busy: null });
  Object.assign(ckmCoach, { students: {}, missing: false, triedAt: 0 });
}
if (typeof onAccountChange === 'function') {
  onAccountChange(() => {
    const id = account.user?.id || null;
    if (id !== ckm.userId) ckmReset(id);
  });
}
