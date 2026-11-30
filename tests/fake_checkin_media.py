"""Faux serveur et faux module natif de la vidéo et du message vocal d'un bilan (docs/BILANS_MEDIA.md,
supabase/migrations/20261130020000_bilans_media.sql, ios/App/App/CheckinMediaPlugin.swift).

FAKE_CHECKIN_MEDIA est injecté APRÈS tests/fake_account.py et tests/fake_checkins.py : ses RPC vont sur __sb.extraRpc
(student_media_state, student_media_prepare, student_media_commit, student_media_remove, coach_checkin_media,
coach_media_hide), avec les règles de la migration (bilan à moi, ouvert, de mon coach actuel ; clé du coach ;
« 18 ans ou plus » ; 2 vidéos et 1 vocal par bilan, 24 par sorte ; fichier déposé à la bonne taille ; le coach ne voit
que les bilans répondus). Le compartiment privé `checkin-media` est __sb.mediaStorage (upload sans remplacement,
createSignedUrl servi par le fetch de la page, remove de mon dossier, list). Lien rompu : tout est effacé.
__sb.md.on = false : interrupteur éteint (disabled).

Faux module natif (window.__fakeMedia) : NativeMedia (js/platform/checkin-media-native.js) disponible, pickVideo et
stopVoice rendent un fichier de tmp/mdlf-media, servi au même chemin que capacitor://localhost/_capacitor_file_ par
la route du test (vraie vidéo et vrai M4A fabriqués par ffmpeg, avec un lieu dans les métadonnées). Appels notés dans
__fakeMedia.calls, fichiers effacés dans __fakeMedia.discarded ; __fakeMedia.level(x) et .end(reason) jouent les
événements du micro. Identifiants et clés factices.
"""

FAKE_CHECKIN_MEDIA = r"""
(() => {
  const sb = window.__sb;
  if (!sb) return;
  const co = sb.co;
  const now = () => Date.now();
  const iso = t => new Date(t).toISOString();
  const err = message => ({ data: null, error: { code: 'P0001', message, details: null, hint: null } });
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, PUB = /^B[A-P][A-Za-z0-9+/]{84}[AEIMQUYcgkosw048]=$/;
  const LIM = { video: { per: 2, max: 60000, bytes: 20000016 }, voice: { per: 1, max: 120000, bytes: 2000016 } };
  const md = sb.md = { media: [], objs: {}, on: true, signed: [], removed: [] };
  const path = m => `${m.student}/${m.id}`;
  const json = m => ({ id: m.id, request_id: m.request, kind: m.kind, duration_ms: m.duration_ms, bytes: m.bytes, sent_at: m.sent_at });
  const reqOf = id => (sb.ck?.requests || []).find(r => r.id === id);
  const drop = pred => { md.media = md.media.filter(m => !pred(m)); };
  (sb.onUnlink ||= []).push(student => { drop(m => m.student === student); md.removed = md.removed.filter(x => x.student !== student); });
  sb.extraRpc ||= {};
  Object.assign(sb.extraRpc, {
    student_media_state: me => {
      const l = sb.linkOf(me), k = l && co.coachAt[l.coach] ? co.pkeys[l.coach] : null;
      return { coach: !!l, enabled: md.on, ready: !!k, adult: !!co.adults[me], key: k ? { key_id: k.key_id, public_key: k.public_key } : null,
        limits: { video: { per_request: 2, max_ms: 60000, max_bytes: 20000000 }, voice: { per_request: 1, max_ms: 120000, max_bytes: 2000000 }, total: 24 },
        media: l ? md.media.filter(m => m.student === me && m.coach === l.coach && m.state === 'ready' && md.objs[path(m)]).sort((a, b) => b.sent_at.localeCompare(a.sent_at)).map(json) : [],
        removed: l ? md.removed.filter(x => x.student === me && x.coach === l.coach).map(x => ({ id: x.id, request_id: x.request, kind: x.kind, duration_ms: x.duration_ms, removed_at: x.at })) : [] };
    },
    student_media_prepare: (me, a) => {
      if (!md.on) return err('disabled');
      const l = sb.linkOf(me), r = reqOf(a.request);
      if (!l || !r || r.student !== me || r.coach !== l.coach || sb.blockedBetween(me, l.coach)) return err('not_found');
      const k = co.pkeys[l.coach];
      if (!k || !co.coachAt[l.coach]) return err('not_ready');
      if (a.key_id !== k.key_id) return err('key_changed');
      if (!co.adults[me]) return err('not_adult');
      if (r.answered_at || r.cancelled_at) return err('closed');
      const lim = LIM[a.kind];
      if (!UUID.test(a.media || '') || !lim || !Number.isInteger(a.duration_ms) || a.duration_ms < 1000 || a.duration_ms > lim.max
        || !PUB.test(a.epk || '') || !/^[A-Za-z0-9+/]{16}$/.test(a.iv || '') || md.media.some(m => m.id === a.media)) return err('invalid_media');
      const mine = md.media.filter(m => m.student === me && m.kind === a.kind);
      if (mine.filter(m => m.request === r.id).length >= lim.per || mine.length >= 24) return err('too_many');
      const m = { id: a.media, student: me, coach: l.coach, request: r.id, key_id: k.key_id, kind: a.kind, duration_ms: a.duration_ms, epk: a.epk, iv: a.iv, state: 'pending', bytes: null, created_at: now(), sent_at: null };
      md.media.push(m);
      return { id: m.id, path: path(m) };
    },
    student_media_commit: (me, { media }) => {
      const m = md.media.find(x => x.id === media && x.student === me);
      if (!m) return err('not_found');
      if (m.state === 'ready') return json(m);
      if (!md.on) return err('disabled');
      const rq = reqOf(m.request);
      if (rq && (rq.answered_at || rq.cancelled_at)) return err('closed');
      const o = md.objs[path(m)];
      if (!o || o.size < 32 || o.size > LIM[m.kind].bytes) return err('not_uploaded');
      Object.assign(m, { state: 'ready', bytes: o.size, sent_at: iso(now()) });
      return json(m);
    },
    student_media_remove: (me, { media }) => { drop(m => m.id === media && m.student === me); return null; },
    coach_checkin_media: (me, { student }) => {
      const l = sb.linkOf(student);
      if (!l || l.coach !== me || !co.coachAt[me] || sb.blockedBetween(me, student)) return err('not_found');
      if (!md.on) return err('disabled');
      const key = co.pkeys[me]?.key_id;
      return { media: md.media.filter(m => m.student === student && m.coach === me && m.state === 'ready' && m.key_id === key && reqOf(m.request)?.answered_at && md.objs[path(m)])
        .map(m => ({ ...json(m), path: path(m), epk: m.epk, iv: m.iv, key_id: m.key_id })) };
    },
    coach_media_hide: (me, { media }) => {
      if (!co.coachAt[me]) return err('not_found');
      md.media.filter(m => m.id === media && m.coach === me && m.state === 'ready')
        .forEach(m => md.removed.push({ id: m.id, student: m.student, coach: m.coach, request: m.request, kind: m.kind, duration_ms: m.duration_ms, at: iso(now()) }));
      drop(m => m.id === media && m.coach === me);
      return null;
    },
  });
  // Compartiment privé : dépôt d'un envoi préparé par moi, lecture de mon dossier ou d'un fichier prêt d'un bilan répondu
  // qui m'est destiné, effacement de mon dossier
  const stErr = (msg, statusCode = '403') => ({ data: null, error: { name: 'StorageApiError', message: msg, statusCode } });
  const PREFIX = 'https://yopptmdjtnezmccdvaxf.supabase.co/storage/v1/object/sign/checkin-media/';
  const signed = new Map();
  const canRead = (me, p) => p.split('/')[0] === me || md.media.some(m => path(m) === p && m.coach === me && m.state === 'ready' && co.coachAt[me] && reqOf(m.request)?.answered_at);
  sb.mediaStorage = {
    upload: async (p, blob, o = {}) => {
      const me = sb.meId();
      md.uploads = (md.uploads || 0) + 1;
      if (!me || !md.media.some(m => path(m) === p && m.student === me && m.state === 'pending')) return stErr('new row violates row-level security policy');
      if (md.objs[p]) return stErr('The resource already exists', '409');
      if (o.upsert !== false || o.contentType !== 'application/octet-stream') return stErr('bad upload', '400');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.length > 20971520) return stErr('The object exceeded the maximum allowed size', '413');
      md.objs[p] = { bytes, size: bytes.length, owner: me };
      return { data: { path: p }, error: null };
    },
    createSignedUrl: async (p, expiresIn) => {
      const me = sb.meId(), o = md.objs[p];
      if (!me || !o || !canRead(me, p)) return stErr('Object not found', '400');
      md.signed.push([p, expiresIn]);
      const url = PREFIX + encodeURIComponent(p) + '?token=faux-' + md.signed.length;
      signed.set(url, new Blob([o.bytes], { type: 'application/octet-stream' }));
      return { data: { signedUrl: url }, error: null };
    },
    remove: async paths => { const me = sb.meId(); const gone = paths.filter(p => md.objs[p] && p.split('/')[0] === me); gone.forEach(p => delete md.objs[p]); return { data: gone.map(name => ({ name })), error: null }; },
    list: async folder => ({ data: Object.keys(md.objs).filter(p => p.startsWith(folder + '/')).map(p => ({ name: p.split('/')[1] })), error: null }),
  };
  const pageFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const u = typeof input === 'string' ? input : input?.url;
    if (u && u.startsWith(PREFIX)) { const b = signed.get(u); return Promise.resolve(b ? new Response(b, { status: 200 }) : new Response('not found', { status: 400 })); }
    return pageFetch(input, init);
  };

  // ── Faux module natif ──
  const fm = window.__fakeMedia = { calls: [], discarded: [], level: () => {}, end: () => {}, video: { durationMs: 2000 }, voice: { durationMs: 3000 }, deny: null, hold: false, release: null, n: 0 };
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof NativeMedia === 'undefined' || window.__noFakeMedia) return;
    const levels = new Set(), ends = new Set();
    let rec = false;
    fm.level = x => levels.forEach(f => f(x));
    fm.end = r => ends.forEach(f => f(r));
    Object.assign(NativeMedia, {
      available: true,
      async status() { return { camera: 'authorized', microphone: 'authorized' }; },
      async pickVideo(o) { fm.calls.push(['pickVideo', o]); if (fm.deny === 'camera') return { denied: true }; if (fm.deny === 'busy') return { busy: true };
        if (fm.hold) await new Promise(r => { fm.release = r; });
        return { path: `/tmp/mdlf-media/v${++fm.n}.mp4`, durationMs: fm.video.durationMs, bytes: 40000, width: 320, height: 180, mime: 'video/mp4' }; },
      async startVoice(o) { fm.calls.push(['startVoice', o]); if (fm.deny === 'mic') return { denied: true }; rec = true; return { started: true }; },
      async stopVoice() { fm.calls.push(['stopVoice']); if (!rec) return { failed: true }; rec = false;
        return { path: `/tmp/mdlf-media/a${++fm.n}.m4a`, durationMs: fm.voice.durationMs, bytes: 20000, width: 0, height: 0, mime: 'audio/mp4' }; },
      async cancelVoice() { fm.calls.push(['cancelVoice']); rec = false; return {}; },
      async discard(p) { fm.discarded.push(p); return {}; },
      onLevel(cb) { levels.add(cb); return () => levels.delete(cb); },
      onEnded(cb) { ends.add(cb); return () => ends.delete(cb); },
      fileUrl(p) { return typeof p === 'string' ? `/_capacitor_file_${p}` : null; },
    });
  });
})();
"""
