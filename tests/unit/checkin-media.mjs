// ═══════════════════════════════════════════════════════════
//  Vidéo et message vocal d'un bilan (js/data/checkin-media.js, js/platform/checkin-media-native.js) : métadonnées
//  d'un MP4 neutralisées, chiffrement de bout en bout pour la clé des photos de bilan, nettoyage de ce que rend le
//  serveur, bornes, parcours d'envoi avec un faux serveur et un faux module natif, pont natif, contrat avec le vrai
//  Swift et les textes d'accès. Clés tirées au hasard par le test ; MP4 construits octet par octet (aucune vraie
//  vidéo, aucune vraie voix). Le Swift n'est pas compilé ici (ios.yml le compile).
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, assert, app, sameJSON, ROOT }) {
  const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const ascii = s => [...s].map(c => c.charCodeAt(0));
  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const box = (type, ...kids) => { const body = kids.flat(); return [...u32(body.length + 8), ...ascii(type), ...body]; };
  const GPS = ascii('+48.8566+002.3522/');
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41'));
  const mvhd = box('mvhd', new Array(100).fill(0));
  const tkhd = box('tkhd', new Array(84).fill(0));
  const mdia = box('mdia', box('mdhd', new Array(24).fill(0)), box('hdlr', ascii('\0\0\0\0\0\0\0\0vide'), new Array(12).fill(0), ascii('Core Media Video\0')));
  const udta = box('udta', box('\xa9xyz', u32(0), GPS), box('\xa9mak', ascii('Apple')));
  const meta = box('meta', u32(0), box('hdlr', new Array(20).fill(0)), box('keys', ascii('com.apple.quicktime.location.ISO6709')));
  const mdat = box('mdat', new Array(64).fill(7));
  const mp4 = (...top) => new Uint8Array(top.flat());
  const clean = () => mp4(ftyp, box('moov', mvhd, box('trak', tkhd, mdia)), mdat);
  const dirty = () => mp4(ftyp, box('moov', mvhd, box('trak', tkhd, mdia, udta), meta, udta), box('uuid', new Array(16).fill(1), ascii('<x:xmpmeta/>')), mdat);
  const has = (bytes, needle) => Buffer.from(bytes).includes(Buffer.from(needle));

  test('vidéo de bilan : MP4 sans métadonnées accepté, lieu, appareil, XMP neutralisés sans décaler le fichier', () => {
    assert.equal(app.mp4MetaFree(clean()), true, 'MP4 propre');
    const d = dirty();
    assert.equal(app.mp4MetaFree(d), false, 'udta (©xyz : lieu), meta (clés QuickTime), uuid (XMP)');
    assert.ok(has(d, GPS), 'le lieu est dans le fichier d\'origine');
    const s = app.mp4Scrub(d);
    assert.equal(s.removed, 4, 'udta de la piste, meta et udta de moov, uuid du premier niveau');
    assert.equal(s.bytes.length, d.length, 'même taille : les décalages des index restent justes');
    assert.ok(!has(s.bytes, GPS) && !has(s.bytes, ascii('Apple')) && !has(s.bytes, ascii('xmpmeta')) && !has(s.bytes, ascii('ISO6709')), 'plus rien de lisible');
    assert.ok(has(s.bytes, ascii('Core Media Video')), 'le reste intact (nom technique de la piste)');
    assert.equal(app.mp4MetaFree(s.bytes), true, 'vérifié propre après');
    assert.ok(has(d, GPS), 'l\'original n\'est pas modifié (copie)');
    // Mal formés : refusés (null / faux), jamais envoyés
    assert.equal(app.mp4Scrub(new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9])), null, 'JPEG');
    assert.equal(app.mp4Scrub(mp4(box('moov', mvhd), mdat)), null, 'sans ftyp en tête');
    assert.equal(app.mp4Scrub(mp4(ftyp, mdat)), null, 'sans moov');
    assert.equal(app.mp4MetaFree(dirty().subarray(0, 60)), false, 'tronqué');
    assert.equal(app.mp4MetaFree(new Uint8Array(0)), false, 'vide');
    const lying = clean(); lying[3] = 200;   // ftyp annonce plus que le fichier
    assert.equal(app.mp4Scrub(lying), null, 'boîte qui déborde');
    // Taille 0 (jusqu'à la fin) et taille sur 64 bits : lues
    const tail = mp4(ftyp, box('moov', mvhd), [0, 0, 0, 0, ...ascii('mdat'), 1, 2, 3]);
    assert.equal(app.mp4MetaFree(tail), true, 'mdat de taille 0 en dernier');
    const big = mp4(ftyp, box('moov', mvhd), [0, 0, 0, 1, ...ascii('mdat'), 0, 0, 0, 0, 0, 0, 0, 20, 9, 9, 9, 9]);
    assert.equal(app.mp4MetaFree(big), true, 'mdat en taille 64 bits');
    // Pistes : image et son seulement ; une piste de métadonnées (mebx, meta), de texte ou sans hdlr : refusé
    const trakOf = h => box('trak', tkhd, box('mdia', box('mdhd', new Array(24).fill(0)), box('hdlr', ascii(`\0\0\0\0\0\0\0\0${h}`), new Array(12).fill(0))));
    assert.equal(app.mp4MetaFree(mp4(ftyp, box('moov', mvhd, trakOf('vide'), trakOf('soun')), mdat)), true, 'image et son');
    for (const h of ['meta', 'mebx', 'text', 'sbtl', 'tmcd']) assert.equal(app.mp4Scrub(mp4(ftyp, box('moov', mvhd, trakOf('vide'), trakOf(h)), mdat)), null, `piste « ${h} » refusée`);
    assert.equal(app.mp4MetaFree(mp4(ftyp, box('moov', mvhd, box('trak', tkhd)), mdat)), false, 'piste sans mdia');
    // M4A d'un vocal (AAC) : même forme
    assert.equal(app.mp4MetaFree(mp4(box('ftyp', ascii('M4A '), u32(0)), mdat, box('moov', mvhd, box('trak', tkhd, mdia)))), true, 'M4A, moov après mdat');
  });

  const COACH = '00000000-0000-0000-0000-0000000000c1', STUDENT = '00000000-0000-0000-0000-0000000000e1';
  const REQ = '11111111-2222-4333-8444-555555555555', KEY_ID = 'cd'.repeat(16), ID = '0d9c3f0e-6a52-4bfb-9a51-6b1f6d9e2a10';
  const m = (o = {}) => ({ id: ID, student: STUDENT, coach: COACH, keyId: KEY_ID, request: REQ, kind: 'video', durationMs: 42_000, ...o });
  const pair = async () => {
    const p = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const pub = app.bytesToB64(new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey)));
    return { priv: p.privateKey, pub };
  };

  test('vidéo de bilan : chiffrée pour la clé du coach, rouverte par lui seul, données liées au bilan, à la sorte et à la durée', async () => {
    const coach = await pair(), other = await pair();
    const plain = clean();
    const s = await app.ckmSeal(coach.pub, plain, m());
    assert.match(s.epk, /^B[A-P][A-Za-z0-9+/]{84}[AEIMQUYcgkosw048]=$/, 'clé éphémère : forme du serveur');
    assert.match(s.iv, /^[A-Za-z0-9+/]{16}$/);
    assert.equal(s.ct.length, plain.length + 16, 'chiffré + étiquette GCM');
    assert.ok(!has(s.ct, ascii('ftyp')), 'rien du clair');
    const row = { epk: s.epk, iv: s.iv };
    sameJSON([...await app.ckmOpen(coach, row, s.ct, m())], [...plain], 'le coach rouvre');
    assert.equal(await app.ckmOpen(other, row, s.ct, m()), null, 'autre clé (autre coach)');
    for (const [what, o] of [['autre bilan', { request: '11111111-2222-4333-8444-555555555556' }], ['autre élève', { student: COACH }],
      ['sorte changée', { kind: 'voice' }], ['durée changée', { durationMs: 41_000 }], ['autre fichier', { id: REQ }], ['autre clé annoncée', { keyId: 'ef'.repeat(16) }]]) {
      assert.equal(await app.ckmOpen(coach, row, s.ct, m(o)), null, what);
    }
    const t = s.ct.slice(); t[10] ^= 1;
    assert.equal(await app.ckmOpen(coach, row, t, m()), null, 'chiffré modifié');
    const s2 = await app.ckmSeal(coach.pub, plain, m());
    assert.notEqual(s2.epk, s.epk, 'une clé éphémère par fichier');
    // Pas la même dérivation que les photos : un chiffré de photo ne passe pas pour une vidéo
    const ph = await app.coachPhotoSeal(coach.pub, plain, { id: ID, student: STUDENT, coach: COACH, keyId: KEY_ID, takenOn: '2026-11-30', pose: 'face' });
    assert.equal(await app.ckmOpen(coach, { epk: ph.epk, iv: ph.iv }, ph.ct, m()), null, 'domaine séparé (info HKDF)');
  });

  test('vidéo de bilan : réponses du serveur nettoyées (chemin, clés, bornes), durées affichées', () => {
    const good = { id: ID, request_id: REQ, kind: 'video', duration_ms: 42_000, bytes: 9_000_000, sent_at: '2026-11-30T10:00:00Z' };
    const st = app.cleanStudentMedia({ coach: true, enabled: true, ready: true, adult: true, key: { key_id: KEY_ID, public_key: 'B' + 'A'.repeat(86) + '=' }, media: [good, { ...good, kind: 'photo' }, { ...good, duration_ms: 61_000 }, { ...good, id: 'x' }] });
    assert.equal(st.media.length, 1, 'sorte, durée et identifiant vérifiés');
    sameJSON(st.media[0], { id: ID, requestId: REQ, kind: 'video', durationMs: 42_000, bytes: 9_000_000, sentAt: Date.parse('2026-11-30T10:00:00Z') });
    assert.equal(app.cleanStudentMedia({ ready: true, key: null }).ready, false, 'prêt seulement avec une clé');
    assert.equal(app.cleanStudentMedia({}).enabled, true, 'seul un false explicite éteint');
    const rm = app.cleanStudentMedia({ removed: [{ id: ID, request_id: REQ, kind: 'voice', duration_ms: 3000, removed_at: '2026-11-30T11:00:00Z' }, { id: 'x', request_id: REQ, kind: 'voice', duration_ms: 1 }, { id: ID, request_id: REQ, kind: 'photo', duration_ms: 3000 }] }).removed;
    sameJSON(rm, [{ id: ID, requestId: REQ, kind: 'voice', durationMs: 3000, at: Date.parse('2026-11-30T11:00:00Z') }], 'supprimés par le coach : nettoyés');
    const epk = 'B' + 'A'.repeat(86) + '=', iv = 'A'.repeat(16);
    const row = { ...good, path: `${STUDENT}/${ID}`, epk, iv, key_id: KEY_ID };
    assert.equal(app.cleanCoachMedia({ media: [row] }, STUDENT).length, 1);
    assert.equal(app.cleanCoachMedia({ media: [{ ...row, path: `${COACH}/${ID}` }] }, STUDENT).length, 0, 'chemin d\'un autre dossier');
    assert.equal(app.cleanCoachMedia({ media: [{ ...row, epk: 'x' }] }, STUDENT).length, 0, 'clé éphémère illisible');
    assert.equal(app.cleanCoachMedia({ media: [{ ...row, kind: 'voice', duration_ms: 120_001 }] }, STUDENT).length, 0, 'vocal de plus de 2 min');
    assert.equal(app.ckmClock(42_400), '0:42'); assert.equal(app.ckmClock(65_000), '1:05'); assert.equal(app.ckmClock(120_000), '2:00');
    assert.equal(app.ckmSpoken(1_000), '1 seconde'); assert.equal(app.ckmSpoken(42_000), '42 secondes'); assert.equal(app.ckmSpoken(65_000), '1 minute 5'); assert.equal(app.ckmSpoken(120_000), '2 minutes');
    const list = [{ id: 'a', requestId: REQ, kind: 'voice', sentAt: 1 }, { id: 'b', requestId: REQ, kind: 'video', sentAt: 3 }, { id: 'c', requestId: REQ, kind: 'video', sentAt: 2 }, { id: 'd', requestId: 'x', kind: 'video', sentAt: 0 }];
    sameJSON(app.ckmOfRequest(list, REQ).map(x => x.id), ['c', 'b', 'a'], 'vidéos puis vocal, dans l\'ordre d\'envoi');
    // Mêmes bornes que le serveur
    sameJSON(JSON.parse(JSON.stringify(app.CKM_KINDS ?? run('CKM_KINDS'))), {
      video: { perRequest: 2, maxMs: 60000, maxBytes: 20000000, mime: 'video/mp4' }, voice: { perRequest: 1, maxMs: 120000, maxBytes: 2000000, mime: 'audio/mp4' } });
    const sql = read('supabase/migrations/20261130020000_bilans_media.sql');
    for (const n of ['60000', '120000', '20000000', '2000000', '20971520']) assert.ok(sql.includes(n), `borne ${n} dans la migration`);
  });

  // Parcours d'envoi : faux serveur (RPC et Storage) et faux module natif, dans le contexte de l'app
  async function attach({ commitError = null, adult = true, ageBand = undefined, media = [], pin = null, file = { path: '/tmp/mdlf-media/a.mp4', durationMs: 42_000, bytes: 0 } } = {}) {
    const coach = await pair();
    const bytes = dirty();
    const calls = [], discarded = [], uploads = [], removed = [];
    app.__ckm = { calls, discarded, uploads, removed, bytes, coachPub: coach.pub, commitError, adult, media };
    run(`
      __ckmSaved = { sb, nm: { ...NativeMedia }, fetch: globalThis.fetch, band: typeof ageRange !== 'undefined' ? ageRange.stored : undefined };
      account.user = { id: '${STUDENT}' }; ckmReset('${STUDENT}');
      coach.state = { coach: { user_id: '${COACH}', username: 'alex' }, students: [], is_coach: false };
      Object.assign(NativeMedia, { available: true, fileUrl: p => 'mdlf-file://' + p, discard: async p => { __ckm.discarded.push(p); return {}; } });
      globalThis.fetch = async url => ({ ok: true, arrayBuffer: async () => __ckm.bytes.slice().buffer });
      sb = {
        rpc: async (fn, args) => { __ckm.calls.push([fn, args]);
          if (fn === 'student_media_commit' && __ckm.commitError) return { data: null, error: { message: __ckm.commitError, code: 'P0001' } };
          if (fn === 'student_media_commit') return { data: { id: args.media, request_id: '${REQ}', kind: 'video', duration_ms: 42000, bytes: 1234, sent_at: '2026-11-30T10:00:00Z' }, error: null };
          return { data: { id: args?.media, path: '${STUDENT}/' + args?.media }, error: null }; },
        storage: { from: b => ({
          upload: async (p, blob, o) => { __ckm.uploads.push({ b, p, o, bytes: new Uint8Array(await blob.arrayBuffer()) }); return { error: null }; },
          remove: async paths => { __ckm.removed.push(...paths); return { error: null }; } }) },
      };
      ckm.state = cleanStudentMedia({ coach: true, enabled: true, ready: true, adult: __ckm.adult, key: { key_id: '${KEY_ID}', public_key: __ckm.coachPub }, media: __ckm.media });
    `);
    if (pin) run(`cph.userId = '${STUDENT}'; cphPinKey(${JSON.stringify(pin)}, '${COACH}');`);
    if (ageBand !== undefined) run(`ageRange.stored = ${JSON.stringify({ communicationLimits: false, at: Date.now(), ...ageBand })};`);
    app.__ckm.file = file;
    try {
      const r = await run(`ckmAttach('${REQ}', 'video', __ckm.file)`);
      return { r: JSON.parse(JSON.stringify(r)), calls, discarded, uploads, removed, coach, state: JSON.parse(JSON.stringify(run('ckm.state'))) };
    } finally {
      run(`sb = __ckmSaved.sb; Object.assign(NativeMedia, __ckmSaved.nm); globalThis.fetch = __ckmSaved.fetch; if (typeof ageRange !== 'undefined') ageRange.stored = __ckmSaved.band;
        account.user = null; coach.state = null; ckmReset(null); localStorage.clear();`);
    }
  }

  test('vidéo de bilan : envoi préparé, chiffré, déposé, validé ; fichier temporaire effacé ; serveur ne voit que du chiffré', async () => {
    const { r, calls, discarded, uploads, coach, state } = await attach();
    assert.equal(r.ok, true, JSON.stringify(r));
    sameJSON(calls.map(c => c[0]), ['student_media_prepare', 'student_media_commit']);
    const prep = calls[0][1];
    assert.equal(prep.request, REQ); assert.equal(prep.kind, 'video'); assert.equal(prep.key_id, KEY_ID); assert.equal(prep.duration_ms, 42_000);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].b, 'checkin-media'); assert.equal(uploads[0].p, `${STUDENT}/${prep.media}`);
    assert.equal(uploads[0].o.upsert, false, 'jamais de remplacement'); assert.equal(uploads[0].o.contentType, 'application/octet-stream');
    assert.ok(!has(uploads[0].bytes, GPS) && !has(uploads[0].bytes, ascii('ftyp')), 'chiffré, rien du clair');
    const plain = await app.ckmOpen(coach, { epk: prep.epk, iv: prep.iv }, uploads[0].bytes, m({ id: prep.media }));
    assert.ok(plain && app.mp4MetaFree(plain) && !has(plain, GPS), 'le coach rouvre un fichier sans le lieu');
    sameJSON(discarded, ['/tmp/mdlf-media/a.mp4'], 'fichier temporaire effacé');
    assert.equal(state.media.length, 1, 'joint, visible dans l\'état');
  });

  test('vidéo de bilan : échec de validation → rien ne reste (ligne et fichier retirés), fichier temporaire effacé', async () => {
    const { r, calls, removed, discarded } = await attach({ commitError: 'not_uploaded' });
    assert.equal(r.ok, false); assert.equal(r.kind, 'not_uploaded');
    sameJSON(calls.map(c => c[0]), ['student_media_prepare', 'student_media_commit', 'student_media_remove']);
    assert.equal(removed.length, 1, 'fichier déposé retiré');
    assert.equal(discarded.length, 1);
  });

  test('vidéo de bilan : refus avant tout appel (âge, bilan plein, trop long), fichier temporaire toujours effacé', async () => {
    let t = await attach({ adult: false });
    assert.equal(t.r.kind, 'not_adult'); assert.equal(t.calls.length, 0); assert.equal(t.discarded.length, 1);
    t = await attach({ ageBand: { status: 'sharing', lowerBound: 13, upperBound: 15 } });
    assert.equal(t.r.kind, 'not_adult', 'tranche d\'âge d\'Apple sous 18 ans : jamais, quoi qu\'ait déclaré l\'élève'); assert.equal(t.calls.length, 0);
    const two = [0, 1].map(i => ({ id: `0d9c3f0e-6a52-4bfb-9a51-6b1f6d9e2a1${i}`, request_id: REQ, kind: 'video', duration_ms: 5000, bytes: 1, sent_at: null }));
    t = await attach({ media: two });
    assert.equal(t.r.kind, 'request_full', '2 vidéos par bilan'); assert.equal(t.calls.length, 0);
    const many = Array.from({ length: 24 }, (_, i) => ({ id: `0d9c3f0e-6a52-4bfb-9a51-6b1f6d9e2a${String(i).padStart(2, '0')}`, request_id: '11111111-2222-4333-8444-5555555555aa', kind: 'video', duration_ms: 5000, bytes: 1, sent_at: null }));
    t = await attach({ media: many });
    assert.equal(t.r.kind, 'too_many', '24 vidéos par élève');
    // Clé du coach autre que celle retenue au dernier envoi : rien ne part tant que l'élève ne l'a pas acceptée
    t = await attach({ pin: 'BP' + 'A'.repeat(84) + 'A=' });
    assert.equal(t.r.kind, 'key_changed', 'clé retenue différente'); assert.equal(t.calls.length, 0); assert.equal(t.uploads.length, 0);
    t = await attach({ file: { path: '/tmp/mdlf-media/b.mp4', durationMs: 61_000, bytes: 1 } });
    assert.equal(t.r.kind, 'too_long'); assert.equal(t.calls.length, 0); sameJSON(t.discarded, ['/tmp/mdlf-media/b.mp4']);
  });

  test('vidéo de bilan : sans module natif (navigateur, Android, ancienne build), rien n\'est proposé', () => {
    run(`account.user = { id: '${STUDENT}' }; coach.state = { coach: { user_id: '${COACH}' }, students: [], is_coach: false };
      ckm.state = cleanStudentMedia({ coach: true, ready: true, adult: true, key: { key_id: '${KEY_ID}', public_key: 'B' + 'A'.repeat(86) + '=' } });`);
    try {
      assert.equal(run('NativeMedia.available'), false, 'contexte de test : pas de coquille');
      assert.equal(run(`ckmCanAdd('${REQ}', 'video').why`), 'unavailable');
      run(`NativeMedia.available = true;`);
      assert.equal(run(`ckmCanAdd('${REQ}', 'voice').ok`), true);
      run(`ckm.state.enabled = false;`);
      assert.equal(run(`ckmCanAdd('${REQ}', 'voice').why`), 'disabled', 'interrupteur du serveur');
    } finally { run(`NativeMedia.available = false; account.user = null; coach.state = null; ckmReset(null);`); }
  });

  // ── Pont natif (js/platform/checkin-media-native.js) ──
  function bridge({ platform = 'ios', available = ['MdlfCheckinMedia'], impl = {} } = {}) {
    const calls = [], listeners = {};
    const mod = new Proxy({}, { get: (_, k) => {
      if (k === 'addListener') return (ev, fn) => { (listeners[ev] ||= []).push(fn); return Promise.resolve({ remove: async () => { listeners[ev] = listeners[ev].filter(f => f !== fn); } }); };
      return async o => { calls.push([k, o]); if (impl[k]) return impl[k](o); return {}; };
    } });
    const b = { console, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: { userAgent: 'test' },
      Capacitor: { isNativePlatform: () => true, getPlatform: () => platform, isPluginAvailable: n => available.includes(n), registerPlugin: n => (n === 'MdlfCheckinMedia' ? mod : new Proxy({}, { get: () => async () => ({}) })),
        convertFileSrc: p => `capacitor://localhost/_capacitor_file_${p}` } };
    b.window = b;
    const c = vm.createContext(b);
    vm.runInContext(read('js/platform/native.js') + '\n' + read('js/platform/checkin-media-native.js') + '\nthis.NM = NativeMedia;', c);
    return { NM: c.NM, calls, listeners, emit: (ev, d) => (listeners[ev] || []).slice().forEach(f => f(d)) };
  }
  const err = code => Object.assign(new Error(code), { code });

  test('vidéo de bilan, pont natif : iPhone seulement, retours nettoyés, refus traduits, jamais d\'exception', async () => {
    assert.equal(bridge({ platform: 'android' }).NM.available, false, 'Android : rien');
    assert.equal(bridge({ available: [] }).NM.available, false, 'coquille d\'avant le module');
    sameJSON(await bridge({ available: [] }).NM.pickVideo({}), { unavailable: true });
    const ok = bridge({ impl: { pickVideo: () => ({ path: '/tmp/mdlf-media/x.mp4', durationMs: 41_999.6, bytes: 9e6, width: 720, height: 1280, mime: 'video/mp4' }) } });
    sameJSON(await ok.NM.pickVideo({ source: 'camera', maxSeconds: 60 }), { path: '/tmp/mdlf-media/x.mp4', durationMs: 42_000, bytes: 9_000_000, width: 720, height: 1280, mime: 'video/mp4' });
    sameJSON(ok.calls[0], ['pickVideo', { source: 'camera', maxSeconds: 60 }]);
    assert.equal(ok.NM.fileUrl('/tmp/mdlf-media/x.mp4'), 'capacitor://localhost/_capacitor_file_/tmp/mdlf-media/x.mp4');
    for (const [code, out] of [['CANCELED', { canceled: true }], ['DENIED', { denied: true }], ['TOO_BIG', { tooBig: true }], ['BUSY', { busy: true }], ['UNIMPLEMENTED', { outdated: true }], ['X', { failed: true }]]) {
      sameJSON(await bridge({ impl: { pickVideo: () => { throw err(code); } } }).NM.pickVideo({}), out, code);
    }
    sameJSON(await bridge({ impl: { pickVideo: () => ({ path: 3 }) } }).NM.pickVideo({}), { failed: true }, 'réponse illisible');
    const v = bridge({ impl: { startVoice: () => ({ started: true }), stopVoice: () => ({ path: '/tmp/mdlf-media/v.m4a', durationMs: 5000, bytes: 30000, mime: 'audio/mp4' }) } });
    sameJSON(await v.NM.startVoice({ maxSeconds: 120 }), { started: true });
    assert.equal((await v.NM.stopVoice()).mime, 'audio/mp4');
    const seen = [];
    const off = v.NM.onLevel(l => seen.push(l));
    await new Promise(r => setImmediate(r));
    v.emit('voiceLevel', { level: 0.5 }); v.emit('voiceLevel', { level: 3 });
    off();
    await new Promise(r => setImmediate(r));
    v.emit('voiceLevel', { level: 0.2 });
    sameJSON(seen, [0.5, 1], 'niveau borné à 0…1, plus rien après le retrait');
    const ends = []; v.NM.onEnded(x => ends.push(x)); await new Promise(r => setImmediate(r));
    v.emit('voiceEnded', { reason: 'limit' }); v.emit('voiceEnded', { reason: '??' });
    sameJSON(ends, ['limit', 'interrupted']);
    sameJSON(await bridge({ impl: { discard: () => { throw err('X'); } } }).NM.discard('/tmp/x'), {}, 'effacement : jamais d\'exception');
  });

  test('vidéo de bilan, natif : module enregistré et compilé, méthodes du Swift = celles du pont, textes d\'accès vrais', () => {
    const swift = read('ios/App/App/CheckinMediaPlugin.swift');
    assert.match(swift, /jsName = "MdlfCheckinMedia"/);
    for (const meth of ['status', 'pickVideo', 'startVoice', 'stopVoice', 'cancelVoice', 'discard']) {
      assert.match(swift, new RegExp(`CAPPluginMethod\\(name: "${meth}"`), `méthode ${meth} publiée`);
      assert.ok(read('js/platform/checkin-media-native.js').includes(`CheckinMedia.${meth}(`), `méthode ${meth} appelée par le pont`);
    }
    for (const ev of ['voiceLevel', 'voiceEnded']) assert.ok(swift.includes(`"${ev}"`), `événement ${ev}`);
    for (const code of ['CANCELED', 'DENIED', 'TOO_BIG', 'BUSY', 'FAILED']) assert.ok(swift.includes(`"${code}"`), `rejet ${code}`);
    assert.match(swift, /metadata = \[\]/, 'aucune métadonnée écrite par AVAssetWriter');
    assert.match(read('ios/App/App/MainViewController.swift'), /registerPluginInstance\(CheckinMediaPlugin\(\)\)/);
    const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
    assert.equal(pbx.split('\n').filter(l => l.includes('CheckinMediaPlugin.swift')).length, 4, 'fichier, référence, groupe, phase Sources');
    const plist = read('ios/App/App/Info.plist');
    const text = k => (plist.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`)) || [])[1] || '';
    assert.doesNotMatch(text('NSMicrophoneUsageDescription'), /micro seulement quand/, 'le micro ne sert plus seulement à la dictée');
    assert.match(text('NSMicrophoneUsageDescription'), /message vocal/);
    assert.match(text('NSMicrophoneUsageDescription'), /chiffré/);
    assert.match(text('NSCameraUsageDescription'), /vidéo/);
    assert.match(text('NSPhotoLibraryUsageDescription'), /vidéo/);
  });

  test('vidéo de bilan : chargés par l\'app, le service worker et le site du coach ; CSP qui lit les fichiers déchiffrés', () => {
    const index = read('index.html'), sw = read('sw.js'), site = read('coach-web/index.html'), vercel = read('coach-web/vercel.json');
    for (const f of ['js/platform/checkin-media-native.js', 'js/data/checkin-media.js', 'js/features/checkin-media-ui.js', 'js/features/coach-media-ui.js']) {
      assert.ok(index.includes(`src="${f}"`), `${f} dans index.html`);
      assert.ok(sw.includes(`'/${f}'`), `${f} dans le cache du service worker`);
    }
    assert.ok(index.indexOf('js/data/coach-photos.js') < index.indexOf('js/data/checkin-media.js'), 'après les photos de bilan');
    assert.ok(index.indexOf('js/platform/native.js') < index.indexOf('js/platform/checkin-media-native.js'));
    assert.match(index, /media-src 'self' blob:/, 'app : lecture des fichiers déchiffrés');
    assert.ok(site.includes('src="../js/data/checkin-media.js"') && site.includes('src="js/desk/media.js"'));
    assert.match(site, /media-src blob:/); assert.match(vercel, /media-src blob:/);
    // Politique de confidentialité (FR et EN) et manifeste : vidéo, vocal, chiffrés pour le coach, retrait
    const pv = read('privacy.html'), cut = pv.indexOf('<hr>');
    assert.match(pv.slice(0, cut), /id="media-bilan"[\s\S]*chiffré sur ton iPhone pour ton coach seul[\s\S]*retirer/);
    assert.match(pv.slice(cut), /id="media-bilan-en"[\s\S]*encrypted on your iPhone for your coach only[\s\S]*remove/);
    assert.match(read('ios/App/App/PrivacyInfo.xcprivacy'), /NSPrivacyCollectedDataTypeAudioData/);
  });
}
