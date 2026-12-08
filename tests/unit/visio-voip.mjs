// La visio sonne app fermée (js/data/visio-voip.js, js/platform/native.js : Native.visioCall ; docs/VISIO.md, 5 ter) :
// que faire du jeton VoIP (inscrire, retirer, libérer), inscription avec le module natif et le serveur simulés (région
// chinoise, serveur d'avant, compte changé pendant l'inscription), déconnexion, événements de l'écran d'iOS nettoyés,
// appels de CallKit fermés à la relecture, et le pont natif (réponses du module Swift vérifiées). Jetons et secrets FAUX.
// Serveur : supabase/migrations/20261203010000_visio_voip.sql ; module : ios/App/App/VisioCallPlugin.swift.
import fs from 'node:fs';
import path from 'node:path';

const TOKEN = 'ab'.repeat(32);       // faux jeton VoIP
const SECRET = 'cd'.repeat(32);      // faux secret d'appareil
const CALL = '0f0e0d0c-0b0a-4908-8706-050403020100';

export default function ({ test, run, assert, sameJSON, nativeContext, ROOT }) {
  test('visio VoIP : que faire du jeton (inscrire, retirer, libérer celui d\'un autre compte)', () => {
    const plan = o => run(`voipPlan(${JSON.stringify(o)})`);
    sameJSON(plan({ uid: 'u1', wanted: true, stored: null }), { release: null, unregister: null, register: true });
    sameJSON(plan({ uid: 'u1', wanted: true, stored: null, done: true }), { release: null, unregister: null, register: false }, 'une fois par lancement');
    sameJSON(plan({ uid: 'u1', wanted: false, stored: { userId: 'u1', token: TOKEN } }), { release: null, unregister: TOKEN, register: false });
    sameJSON(plan({ uid: 'u2', wanted: true, stored: { userId: 'u1', token: TOKEN } }), { release: TOKEN, unregister: null, register: true }, 'jeton laissé par un autre compte');
    sameJSON(plan({ uid: 'u2', wanted: false, stored: { userId: 'u1', token: TOKEN } }), { release: TOKEN, unregister: null, register: false });
    sameJSON(plan({ uid: null, wanted: false, stored: { userId: 'u1', token: TOKEN } }), { release: null, unregister: null, register: false }, 'sans compte : rien (pas de session)');
  });

  test('visio VoIP : « Sonner quand l\'app est fermée » allumé par défaut, éteint gardé sur cet iPhone', () => {
    run("localStorage.removeItem('mdlf_voip_ring')");
    assert.equal(run('voipRingOn()'), true);
    run('voipSetRingOn(false)');
    assert.equal(run('voipRingOn()'), false);
    assert.equal(run("localStorage.getItem('mdlf_voip_ring')"), 'off');
    run('voipSetRingOn(true)');
    assert.equal(run('voipRingOn()'), true);
    assert.equal(run("localStorage.getItem('mdlf_voip_ring')"), null);
  });

  test('visio VoIP : événements de l\'écran d\'iOS nettoyés, rien d\'inconnu ne passe', () => {
    const clean = e => run(`voipCleanEvent(${JSON.stringify(e)})`);
    sameJSON(clean({ type: 'incoming', call: CALL.toUpperCase() }), { type: 'incoming', call: CALL });
    sameJSON(clean({ type: 'answer', call: CALL, extra: 'x' }), { type: 'answer', call: CALL });
    sameJSON(clean({ type: 'end', call: CALL, reason: 'declined' }), { type: 'end', call: CALL, reason: 'declined' });
    sameJSON(clean({ type: 'end', call: CALL, reason: '<script>' }), { type: 'end', call: CALL, reason: 'failed' });
    sameJSON(clean({ type: 'mute', call: CALL, muted: true }), { type: 'mute', call: CALL, muted: true });
    sameJSON(clean({ type: 'mute', call: CALL, muted: 'oui' }), { type: 'mute', call: CALL, muted: false });
    sameJSON(clean({ type: 'audio', active: true }), { type: 'audio', active: true });
    sameJSON(clean({ type: 'reset', call: 'x' }), { type: 'reset' });
    for (const bad of [null, 3, {}, { type: 'answer' }, { type: 'answer', call: 'pas-un-uuid' }, { type: 'eval', call: CALL }]) {
      assert.equal(run(`voipCleanEvent(${JSON.stringify(bad)})`), null, JSON.stringify(bad));
    }
  });

  test('visio VoIP : appels de CallKit oubliés après 60 s, fermés à la relecture s\'ils ne sonnent plus au serveur', () => {
    run('voip.native.clear()');
    const t0 = Date.parse('2026-12-01T17:00:00Z');
    run(`voipNativeSet('${CALL}', 'ringing', ${t0})`);
    assert.ok(run(`voipNativeKnows('${CALL}', ${t0 + 10_000})`));
    assert.equal(run(`voipNativeBusy(${t0 + 10_000})`), true, 'bips retenus');
    // Liste lue AVANT l'arrivée du push : ne dit rien
    sameJSON(run(`voipStaleRinging([], ${t0 - 1})`), []);
    // Liste lue après : l'appel sonne encore → rien ; plus là (annulé, refusé, décroché ailleurs) → à fermer
    const ringing = `[{ id: '${CALL}', state: 'ringing', createdAt: ${t0} }]`;
    sameJSON(run(`voipStaleRinging(${ringing}, ${t0 + 1000}, ${t0 + 2000})`), []);
    sameJSON(run(`voipStaleRinging([{ id: '${CALL}', state: 'declined', createdAt: ${t0} }], ${t0 + 1000}, ${t0 + 2000})`), [CALL]);
    // Décroché : jamais fermé par la relecture (l'appel est en cours)
    run(`voipNativeSet('${CALL}', 'answered', ${t0})`);
    sameJSON(run(`voipStaleRinging([], ${t0 + 1000}, ${t0 + 2000})`), []);
    run(`voipNativeSet('${CALL}', 'ringing', ${t0})`);
    assert.equal(run(`voipNativeKnows('${CALL}', ${t0 + 61_000})`), null, 'sonnerie de plus de 60 s oubliée');
    assert.equal(run(`voipNativeBusy(${t0 + 61_000})`), false);
  });

  // Module natif et serveur simulés : status, register, rpc
  const withFakes = async ({ status = { available: true, reason: null }, device = { token: TOKEN, environment: 'production', secret: SECRET }, rpcError = null } = {}, fn) => {
    run(`__vcalls = []; __vsaved = { vc: Native.visioCall, user: account.user, sb };
      account.user = { id: 'u-test' };
      Native.visioCall = { available: true,
        status: async () => { __vcalls.push('status'); return ${JSON.stringify(status)}; },
        register: async (o) => { __vcalls.push('register:' + o.url + ':' + !!o.key); return ${JSON.stringify(device)}; } };
      globalThis.__vsession = 'u-test';
      sb = { auth: { getSession: async () => ({ data: { session: __vsession ? { user: { id: __vsession } } : null }, error: null }) },
        rpc: async (fn, args) => { __vcalls.push(fn + ':' + JSON.stringify(args || {})); return { data: null, error: ${JSON.stringify(rpcError)} }; } };
      localStorage.removeItem('mdlf_voip'); voip.userId = null; voip.registered = false; voip.region = false; voip.busy = null;`);
    try { await fn(); } finally {
      run(`Native.visioCall = __vsaved.vc; account.user = __vsaved.user; sb = __vsaved.sb; localStorage.removeItem('mdlf_voip');
        voip.userId = null; voip.registered = false; voip.region = false; voip.busy = null;`);
    }
  };

  test('visio VoIP : inscription (module natif, puis serveur), une fois par lancement, retirée quand la visio n\'est plus permise', async () => {
    await withFakes({}, async () => {
      assert.equal(await run('voipSync(true)'), true);
      sameJSON(run('__vcalls'), ['status', `register:${run('ACCOUNT_CONFIG.url')}:true`,
        `push_voip_register:${JSON.stringify({ token: TOKEN, env: 'production', secret: SECRET })}`]);
      sameJSON(run(`JSON.parse(localStorage.getItem('mdlf_voip'))`), { userId: 'u-test', token: TOKEN }, 'le secret n\'est jamais gardé par le web');
      assert.equal(run('voipActive()'), true);
      run('__vcalls = []');
      assert.equal(await run('voipSync(true)'), false, 'déjà inscrit');
      sameJSON(run('__vcalls'), []);
      // Coach retiré, contrôle parental : le jeton quitte le compte
      assert.equal(await run('voipSync(false)'), false);
      sameJSON(run('__vcalls'), [`push_voip_unregister:${JSON.stringify({ token: TOKEN })}`]);
      assert.equal(run(`localStorage.getItem('mdlf_voip')`), null);
      assert.equal(run('voipActive()'), false);
    });
  });

  test('visio VoIP (chasse 07/12) : « Sonner quand l\'app est fermée » éteint pendant l\'inscription → rejoué ensuite, jeton retiré', async () => {
    await withFakes({}, async () => {
      run('voip.again = null; voip.next = null');
      const first = run('voipSync(true)');            // inscription en cours (attente du jeton)
      const off = run('voipSync(false)');             // interrupteur éteint pendant ce temps
      assert.equal(await first, true);
      await off;
      assert.ok(run('__vcalls').some(c => c.startsWith('push_voip_unregister')), 'la demande n\'est pas oubliée');
      assert.equal(run(`localStorage.getItem('mdlf_voip')`), null);
      assert.equal(run('voip.busy'), null);
      run('voip.again = null; voip.next = null');
    });
  });

  test('visio VoIP : magasin chinois → jamais inscrit, jeton déjà inscrit retiré', async () => {
    await withFakes({ status: { available: false, reason: 'region' } }, async () => {
      run(`localStorage.setItem('mdlf_voip', JSON.stringify({ userId: 'u-test', token: '${TOKEN}' }))`);
      assert.equal(await run('voipSync(true)'), false);
      sameJSON(run('__vcalls'), ['status', `push_voip_unregister:${JSON.stringify({ token: TOKEN })}`], 'register jamais appelé');
      assert.equal(run(`localStorage.getItem('mdlf_voip')`), null);
      run('__vcalls = []');
      await run('voipSync(true)');
      sameJSON(run('__vcalls'), [], 'plus rien pendant ce lancement');
    });
  });

  test('visio VoIP : serveur sans la migration (PGRST202), module sans jeton → rien de gardé', async () => {
    await withFakes({ rpcError: { code: 'PGRST202', message: 'Could not find the function' } }, async () => {
      assert.equal(await run('voipSync(true)'), false);
      assert.equal(run(`localStorage.getItem('mdlf_voip')`), null);
    });
    await withFakes({ device: null }, async () => {
      assert.equal(await run('voipSync(true)'), false);
      sameJSON(run('__vcalls'), ['status', `register:${run('ACCOUNT_CONFIG.url')}:true`], 'aucun appel au serveur sans jeton');
    });
  });

  test('visio VoIP : autre compte connecté sur cet iPhone → jeton de l\'ancien libéré d\'abord ; déconnexion → retiré', async () => {
    await withFakes({}, async () => {
      run(`localStorage.setItem('mdlf_voip', JSON.stringify({ userId: 'u-autre', token: '${'ef'.repeat(32)}' }))`);
      await run('voipSync(true)');
      sameJSON(run('__vcalls.filter(c => c.startsWith("push_voip"))'), [
        `push_voip_release:${JSON.stringify({ token: 'ef'.repeat(32) })}`,
        `push_voip_register:${JSON.stringify({ token: TOKEN, env: 'production', secret: SECRET })}`]);
      run('__vcalls = []');
      await run('voipForgetDevice()');
      sameJSON(run('__vcalls'), [`push_voip_unregister:${JSON.stringify({ token: TOKEN })}`]);
      assert.equal(run(`localStorage.getItem('mdlf_voip')`), null);
    });
    // Hors ligne ou sans session : le jeton reste noté (retiré à la connexion suivante d'un autre compte)
    await withFakes({}, async () => {
      run(`localStorage.setItem('mdlf_voip', JSON.stringify({ userId: 'u-test', token: '${TOKEN}' })); __vsession = null`);
      await run('voipForgetDevice()');
      sameJSON(run('__vcalls'), []);
      assert.ok(run(`localStorage.getItem('mdlf_voip')`));
    });
  });

  test('visio VoIP, pont natif : absent hors app, réponses du module Swift vérifiées', async () => {
    // Coquille sans le module (build d'avant) : rien
    const old = nativeContext({ available: [] });
    assert.equal(old.Native.visioCall.available, false);
    sameJSON(await old.Native.visioCall.status(), { available: false, reason: 'missing' });
    assert.equal(await old.Native.visioCall.register({ url: 'https://x', key: 'k' }), null);
    // Android : jamais (CallKit est d'iOS)
    assert.equal(nativeContext({ platform: 'android', available: ['MdlfVisioCall'] }).Native.visioCall.available, false);
    const calls = [];
    let answer = { token: TOKEN, environment: 'sandbox', secret: SECRET };
    const n = nativeContext({ available: ['MdlfVisioCall'], plugins: { MdlfVisioCall: {
      status: async () => ({ available: false, reason: 'region' }),
      register: async (o) => { calls.push(['register', o]); return answer; },
      answer: async (o) => { calls.push(['answer', o]); },
      ended: async (o) => { calls.push(['ended', o]); },
      addListener: (ev, fn) => { calls.push(['listen', ev]); fn({ type: 'incoming', call: CALL }); return Promise.resolve({ remove() {} }); },
    } } });
    assert.equal(n.Native.visioCall.available, true);
    sameJSON(await n.Native.visioCall.status(), { available: false, reason: 'region' });
    sameJSON(await n.Native.visioCall.register({ url: 'https://s', key: 'k' }), { token: TOKEN, environment: 'sandbox', secret: SECRET });
    answer = { token: 'pas-hexa', environment: 'production', secret: SECRET };
    assert.equal(await n.Native.visioCall.register({ url: 'https://s', key: 'k' }), null, 'jeton mal formé refusé');
    answer = { token: TOKEN, environment: 'production', secret: 'court' };
    assert.equal(await n.Native.visioCall.register({ url: 'https://s', key: 'k' }), null, 'secret mal formé refusé');
    n.Native.visioCall.answer(CALL);
    n.Native.visioCall.ended(CALL, 'remote');
    const seen = [];
    n.Native.visioCall.onEvent(e => seen.push(e));
    await new Promise(r => setImmediate(r));
    sameJSON(calls.filter(c => c[0] !== 'register'), [['answer', { call: CALL }], ['ended', { call: CALL, reason: 'remote' }], ['listen', 'call']]);
    sameJSON(seen, [{ type: 'incoming', call: CALL }]);
  });

  test('visio VoIP : l\'écran d\'iOS (CallKit) est fermé et rend la session audio AVANT la caméra et le micro, app au premier plan', async () => {
    const CALL = '0f0e0d0c-0b0a-4908-8706-050403020100';
    const doc = () => { const ls = new Set(); return { visibilityState: 'hidden', addEventListener: (k, f) => ls.add(f), removeEventListener: (k, f) => ls.delete(f),
      show() { this.visibilityState = 'visible'; for (const f of [...ls]) f(); }, get n() { return ls.size; } }; };
    // Aucun appel d'iOS connu : rien à attendre, rien de fermé
    const ended = [];
    assert.equal(await run('voipHandOff')(CALL, { end: id => ended.push(id), doc: doc() }), false);
    // Décroché sur l'écran d'iOS, app encore en arrière-plan : rien n'est fermé avant le premier plan
    run(`voipNativeSet('${CALL}', 'answered')`);
    const d = doc();
    let done = false;
    const p = run('voipHandOff')(CALL, { end: id => { ended.push(id); run(`voipNativeForget('${CALL}')`); }, doc: d, audioMs: 5000 }).then(v => { done = v; });
    await new Promise(r => setImmediate(r));
    assert.equal(ended.length, 0, 'app en arrière-plan : l\'écran d\'iOS reste (sinon l\'app ne s\'ouvrirait pas)');
    d.show();
    await new Promise(r => setImmediate(r));
    sameJSON(ended, [CALL]);
    assert.equal(done, false, 'on attend que CallKit ait rendu la session');
    run('voipAudioReleased()');
    await p;
    assert.equal(done, true);
    assert.equal(d.n, 0, 'écoute de visibilitychange retirée');
    // Session jamais rendue (événement perdu) : 1,5 s au plus, puis on continue
    run(`voipNativeSet('${CALL}', 'answered')`);
    const t = Date.now();
    assert.equal(await run('voipHandOff')(CALL, { end: () => {}, doc: { visibilityState: 'visible' }, audioMs: 30 }), true);
    assert.ok(Date.now() - t >= 25);
    run(`voipNativeForget('${CALL}')`);
  });

  test('visio VoIP, iOS : module Swift (PushKit, CallKit, Chine), mode de fond voip, icône, bips retenus', () => {
    const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
    const swift = read('ios/App/App/VisioCallPlugin.swift');
    // Un appel signalé à CallKit pour CHAQUE push VoIP (règle d'iOS 13) : chaque branche du push appelle reportNewIncomingCall
    const push = swift.slice(swift.indexOf('didReceiveIncomingPushWith'), swift.indexOf('private static func cleanName'));
    assert.match(push, /ring\(id/); assert.match(push, /remoteEnd\(id/); assert.match(push, /reportAndClose\(UUID\(\)/);
    for (const fn of ['private func ring(', 'private func remoteEnd(', 'private func reportAndClose(']) {
      const body = swift.slice(swift.indexOf(fn), swift.indexOf('\n    }\n', swift.indexOf(fn)));
      assert.match(body, /reportNewIncomingCall\(with:/, `${fn} signale l'appel à CallKit`);
      assert.match(body, /completion\(\)/, `${fn} rend la main à PushKit`);
    }
    assert.match(swift, /includesCallsInRecents = false/, 'pas dans l\'historique de Téléphone');
    assert.match(swift, /supportsVideo = true/);
    assert.match(swift, /UIImage\(named: "CallKitIcon"\)/);
    assert.match(swift, /desiredPushTypes = \[\.voIP\]/);
    assert.match(swift, /countryCode/); assert.match(swift, /"CHN"/);
    assert.match(swift, /visio_voip_respond/);
    assert.match(swift, /kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/, 'secret jamais synchronisé');
    assert.doesNotMatch(swift, /kSecAttrSynchronizable/);
    assert.match(swift, /didActivate audioSession/); assert.match(swift, /didDeactivate audioSession/);
    assert.match(read('ios/App/App/AppDelegate.swift'), /VisioCallCenter\.shared\.start\(\)/, 'registre PushKit créé au lancement');
    assert.match(read('ios/App/App/SoundPlugin.swift'), /VisioCallCenter\.shared\.holdsAudio/, 'bips retenus pendant un appel');
    assert.match(read('ios/App/App/Info.plist'), /<key>UIBackgroundModes<\/key>\s*<array>\s*<string>voip<\/string>\s*<\/array>/, 'voip seul');
    // « audio » retiré le 07/12/2026 : refus App Review 2.5.4 (aucun son audible en arrière-plan)
    assert.doesNotMatch(read('ios/App/App/Info.plist'), /<string>audio<\/string>/);
    const icon = JSON.parse(read('ios/App/App/Assets.xcassets/CallKitIcon.imageset/Contents.json'));
    assert.equal(icon.properties['template-rendering-intent'], 'template');
    for (const im of icon.images) assert.ok(fs.existsSync(path.join(ROOT, 'ios/App/App/Assets.xcassets/CallKitIcon.imageset', im.filename)), im.filename);
    // Topic VoIP et push-type voip côté serveur ; rien d'autre que l'id et le pseudo dans un ring
    const policy = read('supabase/functions/push-send/push-policy.js');
    assert.match(policy, /'apns-push-type': 'voip'/); assert.match(policy, /'apns-topic': voipTopic\(topic\)/);
    assert.match(policy, /VOIP_TOPIC_DEAD_MAX = 2/, 'jamais de suppression en masse sur DeviceTokenNotForTopic');
  });
}
