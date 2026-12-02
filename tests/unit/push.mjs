// Notifications push : règles de la fonction serveur push-send (supabase/functions/push-send/push-policy.js)
// et cohérence avec la migration (types, format du jeton). Clé de signature générée pour le test (jamais une
// vraie clé APNs), jetons d'appareil faux et évidents.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, assert, sameJSON, ROOT }) {
  const load = () => import(path.join(ROOT, 'supabase/functions/push-send/push-policy.js'));
  const FAKE_TOKEN = 'ab'.repeat(32);
  const row = (o = {}) => ({ id: 1, kind: 'reaction', ref: 's-1', token: FAKE_TOKEN, env: 'production', actor_name: 'max.dlf', wanted: true, ...o });

  test('push : textes par type, pseudo seul, jamais le contenu saisi', async () => {
    const { pushMessage, withActorForms, FORM_KINDS } = await load();
    // Réaction : son emoji et le nom de ma séance (relus par push_claim) ; sans sorte : texte générique, jamais « bravo »
    sameJSON(pushMessage(row({ reaction: 'like', label: 'Push' })), { title: 'Nouvelle réaction', body: 'max.dlf a réagi ❤️ à ta séance Push', kind: 'reaction', ref: 's-1' });
    assert.equal(pushMessage(row({ reaction: 'fire' })).body, 'max.dlf a réagi 🔥 à ta séance', 'séance sans nom');
    sameJSON(pushMessage(row()), { title: 'Nouvelle réaction', body: 'max.dlf a aimé ta séance', kind: 'reaction', ref: 's-1' });
    assert.equal(pushMessage(row({ reaction: '<b>x</b>', label: 'Push' })).body, 'max.dlf a aimé ta séance', 'sorte inconnue : générique, jamais le texte reçu');
    assert.equal(pushMessage(row({ reaction: 'toString' })).body, 'max.dlf a aimé ta séance', 'clé héritée : générique');
    assert.equal(pushMessage(row({ reaction: 'wow', label: 'L\n' + 'y'.repeat(80) })).body, `max.dlf a réagi 😮 à ta séance L${'y'.repeat(39)}`, 'nom borné à 40, une ligne');
    assert.ok(!/bravo/i.test(JSON.stringify([pushMessage(row()), pushMessage(row({ reaction: 'clap' }))])), 'plus de « bravo »');
    assert.equal(pushMessage(row({ kind: 'follow_request', ref: '' })).body, 'max.dlf veut suivre tes séances');
    assert.equal(pushMessage(row({ kind: 'coach_note' })).body, 'max.dlf a commenté ta séance');
    // Accord de la coach (push_actor_forms, docs/COACH_FORME.md) : « de la coach » pour elle, sinon le texte d'avant
    assert.equal(pushMessage(row({ kind: 'coach_note' })).title, 'Commentaire du coach', 'forme inconnue');
    for (const f of ['il', 'neutre', 'femme', null]) assert.equal(pushMessage(row({ kind: 'coach_note', actor_form: f })).title, 'Commentaire du coach', String(f));
    assert.equal(pushMessage(row({ kind: 'coach_note', actor_form: 'elle' })).title, 'Commentaire de la coach');
    const formed = withActorForms([{ id: 1, kind: 'coach_note' }, { id: 2, kind: 'coach_note' }, { id: 3, kind: 'reaction' }], { 1: 'elle', 2: 'chat', 9: 'il' });
    sameJSON(formed.map(r => r.actor_form ?? null), ['elle', null, null], 'forme posée par id, valeur inconnue écartée');
    sameJSON(withActorForms([{ id: 1 }], null), [{ id: 1 }], 'réponse absente : lignes inchangées');
    sameJSON(withActorForms([{ id: 1 }], ['elle']), [{ id: 1 }], 'réponse hors format : ignorée');
    sameJSON([...FORM_KINDS], ['coach_note'], 'push_actor_forms demandé pour les commentaires seulement');
    assert.equal(pushMessage(row({ kind: 'coach_programme', ref: 'prog1' })).body, 'max.dlf t’a envoyé un programme');
    sameJSON(pushMessage(row({ kind: 'comment', ref: 's-2' })), { title: 'Nouveau commentaire', body: 'max.dlf a commenté ta séance', kind: 'comment', ref: 's-2' });
    const uid = '00000000-0000-0000-0000-0000000000aa';
    sameJSON(pushMessage(row({ kind: 'chat_message', ref: uid })), { title: 'Nouveau message', body: 'max.dlf t’a envoyé un message', kind: 'chat_message', ref: uid });
    // Séance d'un élève (au coach) : nom et durée, rien d'autre
    sameJSON(pushMessage(row({ kind: 'student_session', ref: `${uid}/s-1`, actor_name: 'lea', label: 'Push', minutes: 52 })),
      { title: 'Séance terminée', body: 'lea a terminé Push · 52 min', kind: 'student_session', ref: `${uid}/s-1` });
    assert.equal(pushMessage(row({ kind: 'student_session', actor_name: 'lea' })).body, 'lea a terminé une séance');
    assert.equal(pushMessage(row({ kind: 'student_session', actor_name: 'lea', label: 'Jambes', minutes: 0 })).body, 'lea a terminé Jambes', 'durée hors bornes : omise');
    assert.equal(pushMessage(row({ kind: 'student_session', actor_name: 'lea', minutes: '52' })).body, 'lea a terminé une séance', 'durée en texte : omise');
    assert.equal(pushMessage(row({ kind: 'student_session', actor_name: 'lea', label: 'a\nb' + 'x'.repeat(80) })).body.length < 70, true, 'nom borné, une ligne');
    const leak = pushMessage(row({ kind: 'student_session', actor_name: 'lea', label: 'Push', weight: '140', exercises: [{ name: 'Squat' }] }));
    assert.ok(!/140|Squat/.test(JSON.stringify(leak)), 'aucune charge ni exercice');
    // La ligne de push_claim n'a jamais de texte saisi ; même si elle en avait, il ne partirait pas
    const sneaky = pushMessage(row({ kind: 'chat_message', ref: uid, body: 'texte privé', text: 'texte privé' }));
    assert.ok(!JSON.stringify(sneaky).includes('privé'), 'texte saisi dans la notification');
    assert.equal(pushMessage(row({ actor_name: null })).body, 'Quelqu’un a aimé ta séance');
    assert.equal(pushMessage(row({ actor_name: 'a\nb\u0007' })).body.startsWith('ab '), true, 'caractères de contrôle retirés');
    assert.equal([...pushMessage(row({ actor_name: 'x'.repeat(200) })).body].length < 80, true, 'pseudo borné');
    // Résumé des séances (coach) : un nombre, jamais un pseudo, aucun écran précis
    sameJSON(pushMessage(row({ kind: 'student_digest', ref: 'ignoré', actor_name: 'lea', count: 12 })),
      { title: 'Séances terminées', body: '12 élèves ont terminé leur séance', kind: 'student_digest', ref: '' });
    assert.equal(pushMessage(row({ kind: 'student_digest', ref: '', actor_name: null, count: 1 })).body, '1 élève a terminé sa séance');
    // Bilan demandé et rappel (docs/BILANS.md) : le pseudo du coach seul, ref = id de la demande, jamais le nom du bilan
    const req = '7d1e2c3b-0000-4000-8000-000000000001';
    sameJSON(pushMessage(row({ kind: 'checkin', ref: req, actor_name: 'kevin' })),
      { title: 'Bilan à remplir', body: 'kevin t’a demandé ton bilan', kind: 'checkin', ref: req });
    sameJSON(pushMessage(row({ kind: 'checkin_reminder', ref: req, actor_name: 'kevin' })),
      { title: 'Rappel : ton bilan', body: 'kevin attend ton bilan', kind: 'checkin_reminder', ref: req });
    assert.equal(pushMessage(row({ kind: 'checkin', ref: req, actor_name: null })).body, 'Quelqu’un t’a demandé ton bilan');
    for (const f of ['il', 'elle', 'neutre']) assert.equal(pushMessage(row({ kind: 'checkin', ref: req, actor_form: f })).title, 'Bilan à remplir', `forme ${f} : texte neutre`);
    assert.ok(!JSON.stringify(pushMessage(row({ kind: 'checkin_reminder', ref: req, name: 'Bilan cycle et libido', label: 'Hebdo' }))).match(/cycle|libido|Hebdo/),
      'nom du bilan jamais montré');
    assert.ok(!FORM_KINDS.includes('checkin') && !FORM_KINDS.includes('checkin_reminder'), 'pas de forme demandée pour un bilan');
  });

  test('push : chaque type en français (langue absente ou autre) et en anglais (lang en, posée par langs_for_push)', async () => {
    const { pushMessage, withLangs, PUSH_KINDS, PUSH_KINDS_EN } = await load();
    const uid = '11111111-2222-4333-8444-555555555555';
    // [ligne, français attendu, anglais attendu] : tous les types de PUSH_KINDS, plus le plan de nutrition
    const cases = [
      [{ reaction: 'like', label: 'Push' }, ['Nouvelle réaction', 'max.dlf a réagi ❤️ à ta séance Push'], ['New Reaction', 'max.dlf reacted ❤️ to your workout Push']],
      [{}, ['Nouvelle réaction', 'max.dlf a aimé ta séance'], ['New Reaction', 'max.dlf liked your workout']],
      [{ kind: 'follow_request', ref: '' }, ['Nouvelle demande', 'max.dlf veut suivre tes séances'], ['New Follow Request', 'max.dlf wants to follow your workouts']],
      [{ kind: 'coach_note' }, ['Commentaire du coach', 'max.dlf a commenté ta séance'], ['Comment from Your Coach', 'max.dlf commented on your workout']],
      [{ kind: 'coach_note', actor_form: 'elle' }, ['Commentaire de la coach', 'max.dlf a commenté ta séance'], ['Comment from Your Coach', 'max.dlf commented on your workout']],
      [{ kind: 'coach_programme', ref: 'prog1' }, ['Nouveau programme', 'max.dlf t’a envoyé un programme'], ['New Program', 'max.dlf sent you a program']],
      [{ kind: 'coach_programme', ref: 'diet_1' }, ['Plan de nutrition', 'max.dlf t’a envoyé un plan de nutrition'], ['Meal Plan', 'max.dlf sent you a meal plan']],
      [{ kind: 'comment', ref: 's-2' }, ['Nouveau commentaire', 'max.dlf a commenté ta séance'], ['New Comment', 'max.dlf commented on your workout']],
      [{ kind: 'chat_message', ref: uid }, ['Nouveau message', 'max.dlf t’a envoyé un message'], ['New Message', 'max.dlf sent you a message']],
      [{ kind: 'student_session', ref: `${uid}/s-1`, label: 'Push', minutes: 52 }, ['Séance terminée', 'max.dlf a terminé Push · 52 min'], ['Workout Finished', 'max.dlf finished Push · 52 min']],
      [{ kind: 'student_session', ref: `${uid}/s-1` }, ['Séance terminée', 'max.dlf a terminé une séance'], ['Workout Finished', 'max.dlf finished a workout']],
      [{ kind: 'student_digest', ref: '', count: 12 }, ['Séances terminées', '12 élèves ont terminé leur séance'], ['Workouts Finished', '12 clients finished their workouts']],
      [{ kind: 'student_digest', ref: '', count: 1 }, ['Séances terminées', '1 élève a terminé sa séance'], ['Workouts Finished', '1 client finished their workout']],
      [{ kind: 'checkin', ref: uid }, ['Bilan à remplir', 'max.dlf t’a demandé ton bilan'], ['Check-In Due', 'max.dlf asked for your check-in']],
      [{ kind: 'checkin_reminder', ref: uid }, ['Rappel : ton bilan', 'max.dlf attend ton bilan'], ['Reminder: Your Check-In', 'max.dlf is waiting for your check-in']],
      [{ kind: 'chat_message', ref: uid, actor_name: null }, ['Nouveau message', 'Quelqu’un t’a envoyé un message'], ['New Message', 'Someone sent you a message']],
    ];
    const seen = new Set();
    for (const [o, [frT, frB], [enT, enB]] of cases) {
      seen.add(o.kind || 'reaction');
      for (const lang of [undefined, 'fr', 'de', 'EN']) {
        const m = pushMessage(row({ ...o, lang }));
        sameJSON([m.title, m.body], [frT, frB], `français (${lang}) : ${o.kind || 'reaction'}`);
      }
      const en = pushMessage(row({ ...o, lang: 'en' }));
      sameJSON([en.title, en.body], [enT, enB], `anglais : ${o.kind || 'reaction'}`);
      assert.equal(en.kind, pushMessage(row(o)).kind);
      assert.equal(en.ref, pushMessage(row(o)).ref, 'même écran au toucher');
      assert.ok(!/[àâçéèêëîïôûù«»]/i.test(en.title + en.body), `aucun texte français en anglais : ${en.body}`);
    }
    sameJSON([...seen].sort(), Object.keys(PUSH_KINDS).sort(), 'chaque type vérifié');
    sameJSON(Object.keys(PUSH_KINDS_EN).sort(), Object.keys(PUSH_KINDS).sort(), 'mêmes types en anglais');
    // Mêmes règles de contenu en anglais : nom borné, jamais une charge ni le texte reçu
    assert.ok(!/140|Squat|texte privé/.test(JSON.stringify([
      pushMessage(row({ kind: 'student_session', label: 'Push', weight: '140', exercises: [{ name: 'Squat' }], lang: 'en' })),
      pushMessage(row({ kind: 'chat_message', ref: uid, body: 'texte privé', lang: 'en' }))])));
    assert.equal(pushMessage(row({ reaction: '<b>x</b>', lang: 'en' })).body, 'max.dlf liked your workout', 'sorte inconnue : générique');
    sameJSON(pushMessage(row({ kind: 'toString', lang: 'en' })), { skip: 'unknown_kind' }, 'clé héritée : aucun type');
    sameJSON(pushMessage(row({ kind: 'student_digest', ref: '', count: 0, lang: 'en' })), { skip: 'invalid_count' });
    // Réponse de langs_for_push posée sur les lignes : 'en' seulement, rien d'autre ne change
    const rows = [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })];
    sameJSON(withLangs(rows, { 1: 'en', 2: 'de', 9: 'en' }).map(r => r.lang ?? null), ['en', null, null]);
    sameJSON(withLangs(rows, null), rows, 'réponse absente');
    sameJSON(withLangs(rows, ['en']), rows, 'réponse en liste');
    sameJSON(withLangs(rows, { toString: 'en' }), rows, 'clé héritée');
    assert.equal(rows[0].lang, undefined, 'lignes d\'origine intactes');
  });

  test('push : rien sans accord, sans appareil ni type connu', async () => {
    const { pushMessage } = await load();
    sameJSON(pushMessage(row({ wanted: false })), { skip: 'unwanted' });
    sameJSON(pushMessage(row({ token: null })), { skip: 'no_device' });
    sameJSON(pushMessage(row({ token: 'ZZ'.repeat(32) })), { skip: 'no_device' });
    sameJSON(pushMessage(row({ kind: 'pub' })), { skip: 'unknown_kind' });
    // Résumé des séances : un nombre d'élèves entier, sinon rien
    for (const count of [undefined, 0, -1, 1.5, '12', 10001]) sameJSON(pushMessage(row({ kind: 'student_digest', ref: '', count })), { skip: 'invalid_count' });
  });

  test('push : requête APNs (hôte, en-têtes, charge utile, expiration 24 h)', async () => {
    const { pushMessage, apnsRequest } = await load();
    const r = row({ reaction: 'like', label: 'Push' });
    const req = apnsRequest(r, pushMessage(r), { topic: 'com.mdlf.training', providerToken: 'faux.jeton.fournisseur', nowS: 1_800_000_000 });
    assert.equal(req.url, `https://api.push.apple.com/3/device/${FAKE_TOKEN}`);
    sameJSON(req.init.headers, { authorization: 'bearer faux.jeton.fournisseur', 'apns-push-type': 'alert', 'apns-topic': 'com.mdlf.training',
      'apns-priority': '10', 'apns-expiration': '1800086400', 'content-type': 'application/json' });
    sameJSON(JSON.parse(req.init.body), { aps: { alert: { title: 'Nouvelle réaction', body: 'max.dlf a réagi ❤️ à ta séance Push' }, sound: 'default', 'thread-id': 'reaction' },
      mdlf: { kind: 'reaction', ref: 's-1' } });
    assert.ok(Buffer.byteLength(req.init.body) < 4096, 'sous la limite de 4 Ko');
    const sb = row({ env: 'sandbox' });
    assert.match(apnsRequest(sb, pushMessage(sb), { topic: 't', providerToken: 'x', nowS: 0 }).url, /^https:\/\/api\.sandbox\.push\.apple\.com\/3\/device\//);
  });

  test('push : réponses d\'APNs → envoyé, jeton mort, nouvel essai, abandon', async () => {
    const { apnsOutcome, settledIds } = await load();
    assert.equal(apnsOutcome(200), 'sent');
    assert.equal(apnsOutcome(410, 'Unregistered'), 'dead_token');
    assert.equal(apnsOutcome(400, 'BadDeviceToken'), 'dead_token');
    assert.equal(apnsOutcome(400, 'DeviceTokenNotForTopic'), 'dead_token');
    assert.equal(apnsOutcome(403, 'ExpiredProviderToken'), 'retry');
    assert.equal(apnsOutcome(429, 'TooManyRequests'), 'retry');
    assert.equal(apnsOutcome(503), 'retry');
    assert.equal(apnsOutcome(0), 'retry', 'réseau');
    assert.equal(apnsOutcome(400, 'PayloadTooLarge'), 'drop');
    // Notification 1 sur deux appareils : soldée seulement si aucun n'est à réessayer
    sameJSON(settledIds([{ id: 1, outcome: 'sent' }, { id: 1, outcome: 'retry' }, { id: 2, outcome: 'dead_token' }, { id: 3, outcome: 'skip' }]), [2, 3]);
  });

  test('push : jeton du fournisseur ES256 vérifiable avec la clé publique', async () => {
    const { providerToken, pemToDer } = await load();
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    assert.ok(pemToDer(pem).length > 100);
    const jwt = await providerToken({ keyP8: pem, keyId: 'FAKEKEY123', teamId: 'FAKETEAM12', nowS: 1_800_000_000.7 });
    const [h, c, s] = jwt.split('.');
    sameJSON(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'FAKEKEY123' });
    sameJSON(JSON.parse(Buffer.from(c, 'base64url')), { iss: 'FAKETEAM12', iat: 1_800_000_000 });
    const ok = crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
    assert.equal(ok, true, 'signature r || s de 64 octets (JWS)');
    await assert.rejects(providerToken({ keyP8: pem, keyId: '', teamId: 'T', nowS: 0 }));
    await assert.rejects(providerToken({ keyP8: '', keyId: 'K', teamId: 'T', nowS: 0 }));
  });

  // Faux magasin partagé (la ligne private.push_apns_auth) et fausse signature : jetons « jwt-1 », « jwt-2 »…
  const authFakes = ({ stored = null, nowS = 1_800_000_000 } = {}) => {
    const f = { stored, nowS, signs: 0, loads: 0, swaps: [] };
    f.deps = {
      keyId: 'FAKEKEY123',
      now: () => f.nowS,
      sign: async (iat) => { f.signs++; await new Promise(r => setTimeout(r, 5)); return `jwt-${f.signs}@${iat}`; },
      load: async () => { f.loads++; return f.stored; },
      // Comparer-et-échanger : remplacé seulement si la ligne est encore celle attendue
      swap: async (expected, next) => { f.swaps.push(expected); if ((f.stored?.token ?? null) === expected) f.stored = next; return f.stored; },
    };
    return f;
  };

  test('push : jeton du fournisseur signé une seule fois pour 10 envois simultanés, puis gardé 40 min', async () => {
    const { providerTokenCache } = await load();
    const f = authFakes();
    const cache = providerTokenCache(f.deps);
    const tokens = await Promise.all(Array.from({ length: 10 }, () => cache.get()));
    assert.equal(f.signs, 1, 'une seule signature');
    assert.equal(new Set(tokens).size, 1);
    sameJSON(f.stored, { token: 'jwt-1@1800000000', iat: 1_800_000_000, key_id: 'FAKEKEY123' });
    f.nowS += 39 * 60;
    assert.equal(await cache.get(), 'jwt-1@1800000000', 'encore valable');
    assert.equal(f.signs, 1);
    f.nowS += 2 * 60;
    assert.equal(await cache.get(), `jwt-2@${1_800_000_000 + 41 * 60}`, 'renouvelé après 40 min');
  });

  test('push : jeton du fournisseur repris d\'une instance à l\'autre, une seule instance le renouvelle', async () => {
    const { providerTokenCache } = await load();
    const f = authFakes({ stored: { token: 'jwt-autre@1800000000', iat: 1_800_000_000 - 600, key_id: 'FAKEKEY123' } });
    assert.equal(await providerTokenCache(f.deps).get(), 'jwt-autre@1800000000', 'nouvelle instance : pas de signature');
    assert.equal(f.signs, 0);
    // Ligne périmée, deux instances en même temps : la seconde prend celui de la première
    f.stored = { token: 'vieux', iat: f.nowS - 3600, key_id: 'FAKEKEY123' };
    const [a, b] = await Promise.all([providerTokenCache(f.deps).get(), providerTokenCache(f.deps).get()]);
    assert.equal(a, b, 'même jeton pour les deux instances');
    assert.equal(f.stored.token, a);
    // Autre clé (APNS_KEY_ID changé) : jeton refait
    f.stored = { token: 'autre-cle', iat: f.nowS, key_id: 'OLDKEY0000' };
    assert.notEqual(await providerTokenCache(f.deps).get(), 'autre-cle');
    // Magasin injoignable : signé et gardé en mémoire, l'envoi continue
    const g = authFakes();
    g.deps.load = async () => { throw new Error('réseau'); };
    g.deps.swap = async () => { throw new Error('réseau'); };
    const c = providerTokenCache(g.deps);
    assert.equal(await c.get(), 'jwt-1@1800000000');
    assert.equal(await c.get(), 'jwt-1@1800000000');
    assert.equal(g.signs, 1);
  });

  test('push : 403 sur le jeton du fournisseur → refait une seule fois, et seulement pour ces raisons', async () => {
    const { providerTokenCache } = await load();
    const f = authFakes();
    const cache = providerTokenCache(f.deps);
    const t1 = await cache.get();
    cache.refused(t1, 'Forbidden');
    cache.refused(t1, 'BadEnvironmentKeyIdInToken');
    assert.equal(await cache.get(), t1, 'autre raison : jeton gardé');
    for (let i = 0; i < 10; i++) cache.refused(t1, 'ExpiredProviderToken');   // 10 envois refusés en même temps
    const after = await Promise.all(Array.from({ length: 10 }, () => cache.get()));
    assert.equal(f.signs, 2, 'une seule nouvelle signature');
    assert.equal(new Set(after).size, 1);
    assert.notEqual(after[0], t1);
    cache.refused(t1, 'InvalidProviderToken');   // réponse tardive pour l'ancien jeton : ignorée
    assert.equal(await cache.get(), after[0]);
    assert.equal(f.signs, 2);
    // Le jeton refusé ne revient pas du magasin (une autre instance l'y aurait laissé)
    const g = authFakes({ stored: { token: 'refuse', iat: 1_800_000_000, key_id: 'FAKEKEY123' } });
    const c = providerTokenCache(g.deps);
    assert.equal(await c.get(), 'refuse');
    c.refused('refuse', 'InvalidProviderToken');
    assert.notEqual(await c.get(), 'refuse');
    assert.deepEqual(g.swaps, ['refuse'], 'échange conditionné au jeton refusé');
  });

  test('push : secret de la planification comparé exactement', async () => {
    const { sameSecret } = await load();
    assert.equal(sameSecret('faux-secret-de-test', 'faux-secret-de-test'), true);
    assert.equal(sameSecret('faux-secret-de-tesT', 'faux-secret-de-test'), false);
    assert.equal(sameSecret('', ''), false, 'secret vide : jamais d\'accord');
    assert.equal(sameSecret(null, 'x'), false);
  });

  test('push : mêmes types et même format de jeton que la migration', async () => {
    const { PUSH_KINDS, validDeviceToken } = await load();
    const dir = path.join(ROOT, 'supabase/migrations');
    const all = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    const sql = fs.readFileSync(path.join(dir, '20261031900000_notifications_push.sql'), 'utf8');
    // Dernière contrainte posée sur push_outbox.kind (la plus récente migration qui l'a changée)
    const checks = [...all.matchAll(/push_outbox_kind_check\s+check \(kind in \(([^)]+)\)\)|create table private\.push_outbox[\s\S]*?kind\s+text not null check \(kind in \(([^)]+)\)\)/g)]
      .map(m => [null, m[1] || m[2]]);
    assert.ok(checks.length >= 2, 'contrainte de push_outbox.kind introuvable');
    const kinds = checks.at(-1)[1].match(/'([a-z_]+)'/g).map(k => k.slice(1, -1));
    assert.ok(kinds.includes('comment') && kinds.includes('chat_message'));
    sameJSON(Object.keys(PUSH_KINDS).sort(), kinds.sort());
    assert.ok(sql.includes("'^[0-9a-f]{64,200}$'"));
    assert.equal(validDeviceToken(FAKE_TOKEN), true);
    assert.equal(validDeviceToken('ab'), false);
    assert.equal(validDeviceToken(FAKE_TOKEN.toUpperCase()), false);
  });
  // ── App : réglages, autorisation d'iOS, jeton (js/data/push.js) ──
  // Faux pont natif et faux serveur : chaque appel est noté dans __calls
  const withFakes = async ({ permission = 'prompt', answer = 'granted', token = FAKE_TOKEN, prefs = { reactions: false, follows: false, coach: false } } = {}, fn) => {
    run(`__calls = []; __saved = { isNative: Native.isNative, push: Native.push, avail: accountAvailable, user: account.user, sb };
      Native.isNative = true; accountAvailable = () => true; account.user = { id: 'u-test' };
      globalThis.__prefs = ${JSON.stringify(prefs)};
      Native.push = { permission: async () => { __calls.push('permission'); return ${JSON.stringify(permission)}; },
        requestPermission: async () => { __calls.push('request'); return ${JSON.stringify(answer)}; },
        register: async () => { __calls.push('register'); return ${JSON.stringify(token)} ? { token: ${JSON.stringify(token)}, environment: 'production' } : null; } };
      globalThis.__session = 'u-test';
      sb = { auth: { getSession: async () => ({ data: { session: __session ? { user: { id: __session } } : null }, error: null }) },
        rpc: async (fn, args) => { __calls.push(fn + ':' + JSON.stringify(args || {}));
        if (fn === 'push_set_prefs') { for (const k in args) if (args[k] !== null) __prefs[k] = args[k]; return { data: __prefs, error: null }; }
        if (fn === 'push_prefs') return { data: __prefs, error: null };
        return { data: null, error: null }; } };
      localStorage.removeItem('mdlf_push'); push.prefs = null; push.busy = null; push.userId = null; push.permission = null;`);
    try { await fn(); } finally {
      run(`Native.isNative = __saved.isNative; Native.push = __saved.push; accountAvailable = __saved.avail; account.user = __saved.user; sb = __saved.sb;
        localStorage.removeItem('mdlf_push'); push.prefs = null; push.busy = null;`);
    }
  };

  test('push app : réglages nettoyés, tout éteint par défaut', () => {
    sameJSON(run(`cleanPushPrefs({ reactions: true, follows: 'oui', coach: 1, pub: true })`), { reactions: true, follows: false, coach: false });
    sameJSON(run(`cleanPushPrefs(null)`), { reactions: false, follows: false, coach: false });
    // Serveur à jour : les 5 types ; serveur d'avant (3 clés) : les nouveaux ne sont pas montrés
    sameJSON(run(`cleanPushPrefs({ reactions: false, follows: false, coach: false, comments: true, messages: false })`),
      { reactions: false, comments: true, follows: false, coach: false, messages: false });
    sameJSON(run(`pushShownTypes(cleanPushPrefs({ reactions: true, follows: false, coach: false })).map(t => t.id)`), ['reactions', 'follows', 'coach']);
    sameJSON(run(`pushShownTypes(cleanPushPrefs({ reactions: true, follows: false, coach: false, comments: false, messages: false })).map(t => t.id)`),
      ['reactions', 'comments', 'follows', 'coach', 'messages']);
    assert.equal(run(`pushAnyOn(cleanPushPrefs({ reactions: false, follows: false, coach: false, comments: false, messages: true }))`), true);
    assert.equal(run(`pushAnyOn(cleanPushPrefs({}))`), false);
    assert.equal(run(`pushPossible()`), false, 'navigateur : jamais');
  });

  test('push app : allumer demande à iOS au toucher, inscrit le jeton, puis le réglage', async () => {
    await withFakes({}, async () => {
      sameJSON(await run(`pushSetPref('reactions', true)`), { ok: true });
      sameJSON(run('__calls'), ['permission', 'request', 'register',
        `push_register:${JSON.stringify({ token: FAKE_TOKEN, env: 'production' })}`,
        'push_set_prefs:{"reactions":true,"follows":null,"coach":null}']);
      sameJSON(run(`JSON.parse(localStorage.getItem('mdlf_push'))`), { userId: 'u-test', token: FAKE_TOKEN });
      // Tout éteint : le jeton quitte le compte
      run('__calls = []');
      sameJSON(await run(`pushSetPref('reactions', false)`), { ok: true });
      sameJSON(run('__calls'), ['push_set_prefs:{"reactions":false,"follows":null,"coach":null}', `push_unregister:${JSON.stringify({ token: FAKE_TOKEN })}`]);
      assert.equal(run(`localStorage.getItem('mdlf_push')`), null);
    });
  });

  test('push app : serveur à jour, les 5 types envoyés (null = inchangé)', async () => {
    await withFakes({ permission: 'granted', prefs: { reactions: false, follows: false, coach: false, comments: false, messages: false } }, async () => {
      await run('pushLoad()');
      run('__calls = []');
      sameJSON(await run(`pushSetPref('messages', true)`), { ok: true });
      assert.ok(run('__calls').includes('push_set_prefs:{"reactions":null,"comments":null,"follows":null,"coach":null,"messages":true}'), run('__calls').join(' | '));
      assert.equal(run('push.prefs.messages'), true);
    });
    // Serveur d'avant : un type nouveau ne s'allume pas (aucun appel)
    await withFakes({ permission: 'granted' }, async () => {
      await run('pushLoad()');
      run('__calls = []');
      sameJSON(await run(`pushSetPref('comments', true)`), { ok: false, reason: 'busy' });
      assert.ok(!run('__calls').some(c => c.startsWith('push_set_prefs')));
    });
  });

  test('push app : refus d\'iOS, jeton impossible, build sans module : rien d\'écrit sur le serveur', async () => {
    await withFakes({ answer: 'denied' }, async () => {
      sameJSON(await run(`pushSetPref('follows', true)`), { ok: false, reason: 'denied' });
      assert.ok(!run('__calls').some(c => c.startsWith('push_')), 'aucun appel au serveur');
    });
    await withFakes({ permission: 'granted', token: '' }, async () => {
      sameJSON(await run(`pushSetPref('coach', true)`), { ok: false, reason: 'register' });
      assert.ok(!run('__calls').some(c => c.startsWith('push_set_prefs')));
      assert.ok(!run('__calls').includes('request'), 'déjà autorisé : pas de fenêtre');
    });
    await withFakes({ permission: 'unavailable' }, async () => {
      sameJSON(await run(`pushSetPref('coach', true)`), { ok: false, reason: 'unavailable' });
    });
    await withFakes({}, async () => {
      sameJSON(await run(`pushSetPref('pub', true)`), { ok: false, reason: 'busy' }, 'type inconnu');
    });
  });

  // Build avec le module MdlfPush avant la mise en service du serveur (migration 20261031900000 pas
  // appliquée : PostgREST répond PGRST202 « fonction introuvable ») : rien ne casse, rien n'est gardé
  test('push app : serveur sans les fonctions push → échec propre, aucun jeton gardé', async () => {
    await withFakes({ permission: 'granted' }, async () => {
      run(`sb.rpc = async fn => { __calls.push(fn); return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + fn } }; }`);
      assert.equal(await run('pushLoad()'), false, 'réglages illisibles');
      assert.ok(run('push.error'), 'erreur notée pour l\'écran');
      assert.equal(run('push.prefs'), null, 'aucun réglage inventé');
      sameJSON(await run(`pushSetPref('reactions', true)`), { ok: false, reason: 'register' });
      assert.equal(run(`localStorage.getItem('mdlf_push')`), null, 'jeton refusé par le serveur : pas gardé');
      await run('pushForgetDevice()');   // déconnexion : rien à retirer, aucune exception
      assert.equal(run('push.busy'), null);
    });
  });

  test('push app : déconnexion → jeton retiré avant la fin de session', async () => {
    await withFakes({ permission: 'granted' }, async () => {
      await run(`pushSetPref('reactions', true)`);
      run('__calls = []');
      await run('pushForgetDevice()');
      sameJSON(run('__calls'), [`push_unregister:${JSON.stringify({ token: FAKE_TOKEN })}`]);
      run('__calls = []');
      await run('pushForgetDevice()');
      sameJSON(run('__calls'), [], 'rien d\'inscrit : aucun appel');
    });
  });

  test('push app : déconnexion hors ligne, refusée ou trop lente → jeton gardé, retiré à la connexion de B', async () => {
    // Sans ce marqueur, B se connecte, push_release ne part pas et les notifications de A arrivent chez B
    const failures = {
      'hors ligne': `async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } })`,
      'erreur du serveur': `async () => ({ data: null, error: { code: '57014', message: 'canceling statement' } })`,
      'exception': `async () => { throw new TypeError('Failed to fetch'); }`,
      'délai dépassé': `() => new Promise(() => {})`,
    };
    for (const [label, unregister] of Object.entries(failures)) {
      await withFakes({ permission: 'granted' }, async () => {
        await run(`pushSetPref('reactions', true)`);
        run(`globalThis.__rpc0 = sb.rpc; sb.rpc = (fn, a) => fn === 'push_unregister' ? (__calls.push(fn), (${unregister})()) : __rpc0(fn, a);
          __pushTimeoutMs = PUSH_FORGET_TIMEOUT_MS; PUSH_FORGET_TIMEOUT_MS = 20; __calls = []`);
        try { await run('pushForgetDevice()'); } finally { run('PUSH_FORGET_TIMEOUT_MS = __pushTimeoutMs'); }
        assert.ok(run('__calls').includes('push_unregister'), label);
        sameJSON(run(`JSON.parse(localStorage.getItem('mdlf_push'))`), { userId: 'u-test', token: FAKE_TOKEN }, `${label} : marqueur gardé`);
        // B se connecte sur cet iPhone, sans rien allumer : le jeton de A part d'abord
        run(`sb.rpc = __rpc0; __prefs = { reactions: false, follows: false, coach: false }; __calls = []; account.user = { id: 'u-b' }; __session = 'u-b'`);
        await run('pushOnAccount()');
        assert.equal(run('__calls')[0], `push_release:${JSON.stringify({ token: FAKE_TOKEN })}`, label);
        assert.equal(run(`localStorage.getItem('mdlf_push')`), null, `${label} : retiré, marqueur vidé`);
      });
    }
  });

  test('push app : « Supprimer les données » déconnecté → jeton gardé pour la connexion suivante, aucun appel sans session', async () => {
    await withFakes({}, async () => {
      run(`localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-a', token: '${FAKE_TOKEN}' })); account.user = null; __session = null`);
      await run('pushForgetDevice()');
      sameJSON(run('__calls'), [], 'push_unregister ne fait rien sans session');
      sameJSON(run(`JSON.parse(localStorage.getItem('mdlf_push'))`), { userId: 'u-a', token: FAKE_TOKEN });
    });
  });

  test('push app : inscription faite pendant le retrait → la nouvelle reste', async () => {
    const OTHER = 'cd'.repeat(32);
    await withFakes({ permission: 'granted' }, async () => {
      await run(`pushSetPref('reactions', true)`);
      run(`globalThis.__rpc0 = sb.rpc; sb.rpc = async (fn, a) => { if (fn === 'push_unregister') localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-test', token: '${OTHER}' })); return __rpc0(fn, a); }`);
      await run('pushForgetDevice()');
      assert.equal(run(`JSON.parse(localStorage.getItem('mdlf_push')).token`), OTHER);
    });
  });

  test('push app : session de A finie hors de l\'app, B se connecte → jeton de A retiré avant tout le reste', async () => {
    // B n'allume rien : sans ce retrait, les notifications de A continueraient d'arriver ici
    await withFakes({ permission: 'granted' }, async () => {
      run(`localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-a', token: '${FAKE_TOKEN}' })); account.user = { id: 'u-b' }; __session = 'u-b'`);
      await run('pushOnAccount()');
      const calls = run('__calls');
      assert.equal(calls[0], `push_release:${JSON.stringify({ token: FAKE_TOKEN })}`, `retrait d'abord ${calls}`);
      assert.ok(!calls.some(c => c.startsWith('push_register')), 'rien d\'allumé pour B : pas d\'inscription');
      assert.equal(run(`localStorage.getItem('mdlf_push')`), null);
    });
    // B a un type allumé : retrait, puis inscription pour B (jamais l'inverse : B garderait le jeton)
    await withFakes({ permission: 'granted', prefs: { reactions: true, follows: false, coach: false } }, async () => {
      run(`localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-a', token: '${FAKE_TOKEN}' })); account.user = { id: 'u-b' }; __session = 'u-b'`);
      await run('pushOnAccount()');
      const calls = run('__calls').filter(c => c.startsWith('push_re'));
      assert.equal(calls.length, 2, `${calls}`);
      assert.ok(calls[0].startsWith('push_release') && calls[1].startsWith('push_register'), `ordre ${calls}`);
      sameJSON(run(`JSON.parse(localStorage.getItem('mdlf_push'))`), { userId: 'u-b', token: FAKE_TOKEN });
    });
    // A se reconnecte : son jeton est gardé (rien à retirer)
    await withFakes({ permission: 'granted' }, async () => {
      run(`localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-test', token: '${FAKE_TOKEN}' }))`);
      await run('pushOnAccount()');
      assert.ok(!run('__calls').some(c => c.startsWith('push_release')));
      assert.notEqual(run(`localStorage.getItem('mdlf_push')`), null);
    });
    // Hors ligne : gardé pour un nouvel essai au prochain lancement
    await withFakes({ permission: 'granted' }, async () => {
      run(`localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-a', token: '${FAKE_TOKEN}' }));
        const rpc = sb.rpc; sb.rpc = async (fn, a) => fn === 'push_release' ? { data: null, error: { message: 'TypeError: Failed to fetch' } } : rpc(fn, a);`);
      assert.equal(await run('pushReleaseOther("u-test")'), false);
      assert.equal(run(`JSON.parse(localStorage.getItem('mdlf_push')).userId`), 'u-a');
    });
  });

  test('push app : fusion annulée sous la session de B, jeton laissé par A → push_release (push_unregister ne retire que les miens)', async () => {
    await withFakes({}, async () => {
      run(`localStorage.setItem('mdlf_push', JSON.stringify({ userId: 'u-a', token: '${FAKE_TOKEN}' })); __session = 'u-b'`);
      await run('pushForgetDevice()');
      sameJSON(run('__calls'), [`push_release:${JSON.stringify({ token: FAKE_TOKEN })}`]);
    });
  });

  test('push app : réglages allumés sur le compte, iPhone sans accord (réinstallation) → à réactiver (écran : tests/test_notifications.py)', async () => {
    await withFakes({ permission: 'prompt', prefs: { reactions: true, follows: false, coach: true } }, async () => {
      await run('pushOnAccount()');
      assert.ok(!run('__calls').some(c => c === 'request' || c === 'register'), 'aucune fenêtre d\'iOS sans toucher');
      assert.equal(run('pushNeedsReactivate()'), true);
      run('__calls = []');
      sameJSON(await run('pushReactivate()'), { ok: true });
      sameJSON(run('__calls'), ['permission', 'request', 'register', `push_register:${JSON.stringify({ token: FAKE_TOKEN, env: 'production' })}`]);
      assert.equal(run('pushNeedsReactivate()'), false);
      sameJSON(run('push.prefs'), { reactions: true, follows: false, coach: true }, 'réglages du compte gardés');
    });
    // Tout éteint : rien à réactiver
    await withFakes({ permission: 'prompt' }, async () => {
      await run('pushLoad()');
      assert.equal(run('pushNeedsReactivate()'), false);
    });
    // Refus d'iOS à la réactivation : rien sur le serveur
    await withFakes({ permission: 'prompt', answer: 'denied', prefs: { reactions: true, follows: false, coach: false } }, async () => {
      await run('pushLoad()');
      sameJSON(await run('pushReactivate()'), { ok: false, reason: 'denied' });
      assert.ok(!run('__calls').some(c => c.startsWith('push_register')));
    });
  });

  test('push app : écran ouvert au toucher', () => {
    const t = (p, h = []) => run(`pushTarget(${JSON.stringify(p)}, ${JSON.stringify(h)})`);
    sameJSON(t({ kind: 'reaction', ref: 's1' }, [{ id: 's1' }]), { tab: 'history', screen: 'history-detail', params: ['s1'] });
    sameJSON(t({ kind: 'coach_note', ref: 'absente' }, [{ id: 's1' }]), { tab: 'history', screen: null, params: [] }, 'séance pas sur cet appareil');
    sameJSON(t({ kind: 'follow_request', ref: '' }), { tab: 'friends', screen: null, params: [] });
    sameJSON(t({ kind: 'coach_programme', ref: 'p1' }), { tab: 'friends', screen: 'coach-mine', params: [] });
    sameJSON(t({ kind: 'comment', ref: 's1' }, [{ id: 's1' }]), { tab: 'history', screen: 'history-detail', params: ['s1'] });
    sameJSON(t({ kind: 'comment', ref: '' }, [{ id: 's1' }]), { tab: 'history', screen: null, params: [] }, 'commentaire disparu');
    const student = '00000000-0000-0000-0000-0000000000b2';
    // Clé décidée par le serveur (push_open_ref) : rien ne dépend du compte connecté
    assert.equal(run('CHAT_COACH'), '@coach', 'même clé que push_open_ref');
    sameJSON(t({ kind: 'chat_message', ref: '@coach' }), { tab: 'friends', screen: 'coach-chat', params: ['@coach'], seg: 'students' }, 'élève : avec mon coach');
    sameJSON(t({ kind: 'chat_message', ref: student }), { tab: 'friends', screen: 'coach-chat', params: [student], seg: 'messages' }, 'coach : avec cet élève, la boîte Messages dessous');
    sameJSON(t({ kind: 'student_digest', ref: '' }), { tab: 'friends', screen: null, params: [], seg: 'students', filter: 'fresh' }, 'résumé des séances : Élèves, Nouveautés');
    sameJSON(t({ kind: 'chat_message', ref: '../x' }), { tab: 'friends', screen: null, params: [] }, 'ref inattendu : onglet Social');
    sameJSON(t({ kind: 'chat_message', ref: '' }), { tab: 'friends', screen: null, params: [] });
    const st = '00000000-0000-0000-0000-0000000000c1';
    sameJSON(t({ kind: 'student_session', ref: `${st}/s-1` }), { tab: 'friends', screen: 'coach-session', params: [st, 's-1'], via: ['coach-student', st] });
    sameJSON(t({ kind: 'student_session', ref: `${st}/hk:a/b` }), { tab: 'friends', screen: 'coach-session', params: [st, 'hk:a/b'], via: ['coach-student', st] });
    sameJSON(t({ kind: 'student_session', ref: st }), { tab: 'friends', screen: 'coach-student', params: [st] });
    sameJSON(t({ kind: 'student_session', ref: 'pas-un-id/s-1' }), { tab: 'friends', screen: null, params: [] });
    assert.equal(t({ kind: 'inconnu' }), null);
    assert.equal(t(null), null);
  });

  // ── Demande en contexte (coach ↔ élève) ──
  test('push demande : jamais au premier lancement, 7 jours après « Plus tard », 2 fois au plus', () => {
    const P5 = { reactions: false, comments: false, follows: false, coach: false, messages: false };
    const D = o => run(`pushAskDecision(${JSON.stringify({ role: 'student', permission: 'prompt', prefs: P5, state: {}, now: 1e12, firstLaunch: false, ...o })})`);
    assert.equal(D({}), 'ask');
    assert.equal(D({ role: 'coach' }), 'ask');
    assert.equal(D({ firstLaunch: true }), 'skip', 'premier lancement');
    assert.equal(D({ state: { n: 1, at: 1e12 - 6 * 86400_000 } }), 'skip', '6 jours après « Plus tard »');
    assert.equal(D({ state: { n: 1, at: 1e12 - 7 * 86400_000 } }), 'ask', '7 jours après');
    assert.equal(D({ state: { n: 2, at: 1 } }), 'skip', 'deux fois en tout');
    assert.equal(D({ state: { done: true } }), 'skip', 'déjà répondu « Activer »');
    assert.equal(D({ permission: 'denied' }), 'skip', 'refus d\'iOS : la fenêtre ne revient pas');
    assert.equal(D({ permission: 'unavailable' }), 'skip', 'build sans le module');
    assert.equal(D({ permission: 'granted' }), 'ask', 'autorisé (fin du repos) mais types éteints');
    assert.equal(D({ permission: 'granted', prefs: { ...P5, messages: true } }), 'done', 'déjà allumé ici');
    assert.equal(D({ permission: 'prompt', prefs: { ...P5, messages: true } }), 'ask', 'réinstallation : à réactiver');
    assert.equal(D({ prefs: { reactions: false, follows: false, coach: false } }), 'skip', 'serveur sans les messages');
    assert.equal(D({ prefs: null }), 'skip', 'réglages illisibles');
    assert.equal(D({ role: 'autre' }), 'skip');
    sameJSON(run(`pushAskWanted('student', ${JSON.stringify(P5)})`), ['messages', 'coach', 'comments']);
    sameJSON(run(`pushAskWanted('coach', ${JSON.stringify(P5)})`), ['messages', 'coach'], 'serveur sans les séances des élèves');
    const P6 = { ...P5, student_sessions: false };
    sameJSON(run(`pushAskWanted('coach', ${JSON.stringify(P6)})`), ['messages', 'coach', 'student_sessions']);
    assert.equal(D({ role: 'coach', permission: 'granted', prefs: { ...P6, messages: true } }), 'ask', 'coach : messages allumés, pas les séances');
    assert.equal(D({ role: 'coach', permission: 'granted', prefs: { ...P6, messages: true, student_sessions: true } }), 'done');
    assert.equal(D({ role: 'student', permission: 'granted', prefs: { ...P6, messages: true } }), 'done', 'élève : les séances des élèves ne comptent pas');
    // Mémoire de l'iPhone
    run(`localStorage.removeItem('mdlf_push_ask'); pushAskLater(5); pushAskLater(9)`);
    sameJSON(run(`pushAskStored()`), { n: 2, at: 9 });
    run(`pushAskDone()`);
    sameJSON(run(`pushAskStored()`), { n: 2, at: 9, done: true });
    run(`localStorage.setItem('mdlf_push_ask', '{pas du json'); `);
    sameJSON(run(`pushAskStored()`), {}, 'mémoire illisible : rien');
    run(`localStorage.removeItem('mdlf_push_ask')`);
  });

  test('push demande : « Activer » élève → iOS, jeton, puis messages, coach et commentaires (le reste inchangé)', async () => {
    const P5 = { reactions: false, follows: true, coach: false, comments: false, messages: false };
    await withFakes({ prefs: P5 }, async () => {
      run(`localStorage.removeItem('mdlf_push_ask')`);
      assert.equal(await run(`pushAskCheck('student', 1e12, false)`), 'ask');
      run('__calls = []');
      sameJSON(await run(`pushEnableFor('student')`), { ok: true });
      sameJSON(run('__calls'), ['permission', 'request', 'register',
        `push_register:${JSON.stringify({ token: FAKE_TOKEN, env: 'production' })}`,
        'push_set_prefs:{"reactions":null,"comments":true,"follows":null,"coach":true,"messages":true}']);
      sameJSON(run('push.prefs'), { reactions: false, comments: true, follows: true, coach: true, messages: true });
      assert.equal(run(`pushAskDecision({ role: 'student', permission: 'granted', prefs: push.prefs, state: {}, now: 1e12, firstLaunch: false })`), 'done', 'plus rien à demander');
      assert.equal(await run(`pushAskCheck('student', 1e12, true)`), 'skip', 'premier lancement : aucun appel utile');
    });
    await withFakes({ permission: 'granted', prefs: { reactions: true, follows: false, coach: false, comments: false, messages: false } }, async () => {
      await run('pushLoad()');
      run('__calls = []');
      sameJSON(await run(`pushEnableFor('coach')`), { ok: true });
      assert.ok(!run('__calls').includes('request'), 'déjà autorisé : pas de fenêtre');
      assert.ok(run('__calls').includes('push_set_prefs:{"reactions":null,"comments":null,"follows":null,"coach":true,"messages":true}'), run('__calls').join(' | '));
    });
    // Refus d'iOS : rien sur le serveur
    await withFakes({ answer: 'denied', prefs: P5 }, async () => {
      await run('pushLoad()');
      run('__calls = []');
      sameJSON(await run(`pushEnableFor('student')`), { ok: false, reason: 'denied' });
      assert.ok(!run('__calls').some(c => c.startsWith('push_')), 'aucun appel au serveur');
      assert.equal(run('pushDeniedHere()'), true, 'la conversation montre la ligne vers Réglages');
    });
    run(`localStorage.removeItem('mdlf_push_ask')`);
  });

  // ── Rappel à l'ouverture « Notifications désactivées » ──
  test('push rappel : qui le voit (permission, types allumés, rôle)', () => {
    const P6 = { reactions: false, comments: false, follows: false, coach: false, messages: false, student_sessions: false };
    const D = o => run(`pushRemindDecision(${JSON.stringify({ role: 'student', permission: 'prompt', prefs: P6, state: {}, askState: {}, now: 1e12, firstLaunch: false, ...o })})`);
    assert.equal(D({}), 'show', 'jamais demandé à iOS');
    assert.equal(D({ permission: 'denied' }), 'show', 'refusé dans iOS : rappelé (Activer ouvre Réglages)');
    assert.equal(D({ permission: 'granted' }), 'show', 'iOS d\'accord mais aucun type allumé');
    assert.equal(D({ permission: 'granted', prefs: { ...P6, reactions: true } }), 'done', 'reçoit déjà quelque chose');
    assert.equal(D({ permission: 'prompt', prefs: { ...P6, messages: true } }), 'show', 'réinstallation : allumé sur le compte, rien ici');
    assert.equal(D({ permission: 'denied', prefs: { ...P6, messages: true } }), 'show', 'allumé sur le compte, coupé dans iOS');
    assert.equal(D({ permission: 'unavailable' }), 'skip', 'build sans le module, navigateur');
    assert.equal(D({ permission: null }), 'skip');
    assert.equal(D({ prefs: null }), 'skip', 'réglages illisibles (hors ligne)');
    for (const role of ['student', 'coach', 'solo']) assert.equal(D({ role }), 'show', role);
    assert.equal(D({ role: null }), 'skip', 'ni coach, ni élève, ni social : rien n\'arriverait');
    assert.equal(D({ role: 'solo', prefs: { follows: false, coach: false } }), 'skip', 'serveur sans aucun type utile');
    assert.equal(D({ role: 'solo', prefs: { reactions: false, follows: false, coach: false } }), 'show', 'serveur d\'avant : les bravos suffisent');
    // Rôle
    assert.equal(run(`pushRemindRole({ isCoach: true, hasCoach: true, social: true })`), 'coach');
    assert.equal(run(`pushRemindRole({ isCoach: false, hasCoach: true, social: false })`), 'student');
    assert.equal(run(`pushRemindRole({ isCoach: false, hasCoach: false, social: true })`), 'solo');
    assert.equal(run(`pushRemindRole({ isCoach: false, hasCoach: false, social: false })`), null);
    // Types allumés par « Activer »
    sameJSON(run(`pushAskWanted('solo', ${JSON.stringify(P6)})`), ['reactions', 'comments']);
    sameJSON(run(`pushAskWanted('student', ${JSON.stringify(P6)})`), ['messages', 'coach', 'comments']);
    sameJSON(run(`pushAskWanted('coach', ${JSON.stringify(P6)})`), ['messages', 'coach', 'student_sessions']);
  });

  test('push rappel : premier lancement, séance, 7 jours, 3 fois, demande en contexte récente', () => {
    const P6 = { reactions: false, comments: false, follows: false, coach: false, messages: false, student_sessions: false };
    const DAY = 86400_000, NOW = 1e12;
    const D = o => run(`pushRemindDecision(${JSON.stringify({ role: 'coach', permission: 'prompt', prefs: P6, state: {}, askState: {}, now: NOW, firstLaunch: false, ...o })})`);
    assert.equal(D({}), 'show', 'première ouverture après la mise à jour : tout de suite');
    assert.equal(D({ firstLaunch: true }), 'skip', 'premier lancement d\'un nouveau venu');
    assert.equal(D({ inSession: true }), 'skip', 'séance en cours');
    assert.equal(D({ state: { n: 1, at: NOW - 6 * DAY } }), 'skip', '6 jours après « Plus tard »');
    assert.equal(D({ state: { n: 1, at: NOW - 7 * DAY } }), 'show', '7 jours après');
    assert.equal(D({ state: { n: 2, at: NOW - 30 * DAY } }), 'show', 'troisième fois');
    assert.equal(D({ state: { n: 3, at: 1 } }), 'skip', '3 fois au plus');
    assert.equal(D({ state: { done: true } }), 'skip', 'activé par le rappel');
    assert.equal(D({ askState: { n: 1, at: NOW - 2 * DAY } }), 'skip', 'demande en contexte il y a 2 jours : une à la fois');
    assert.equal(D({ askState: { n: 1, at: NOW - 8 * DAY } }), 'show');
    assert.equal(D({ askState: { done: true } }), 'show', 'demande en contexte répondue, notifications toujours coupées');
    // Mémoire de l'iPhone
    run(`localStorage.removeItem('mdlf_push_remind'); pushRemindLater(5); pushRemindLater(9)`);
    sameJSON(run(`pushRemindStored()`), { n: 2, at: 9 });
    run(`pushRemindDone()`);
    sameJSON(run(`pushRemindStored()`), { n: 2, at: 9, done: true });
    run(`localStorage.setItem('mdlf_push_remind', '{pas du json')`);
    sameJSON(run(`pushRemindStored()`), {}, 'mémoire illisible : rien');
    // Rappel montré il y a moins de 7 jours : la demande en contexte attend
    assert.equal(run(`pushRemindRecent(${NOW}, { n: 1, at: ${NOW - DAY} })`), true);
    assert.equal(run(`pushRemindRecent(${NOW}, { done: true })`), false);
    run(`localStorage.removeItem('mdlf_push_remind')`);
  });

  test('push rappel : lecture de l\'état, « Activer » d\'un élève sans coach (bravos et commentaires)', async () => {
    const P6 = { reactions: false, comments: false, follows: false, coach: false, messages: false, student_sessions: false };
    // iOS déjà d'accord (fin du repos) mais aucun type allumé
    await withFakes({ permission: 'granted', prefs: P6 }, async () => {
      run(`localStorage.removeItem('mdlf_push_remind'); localStorage.removeItem('mdlf_push_ask')`);
      assert.equal(await run(`pushRemindCheck('solo', { now: 1e12, firstLaunch: false })`), 'show');
      assert.equal(await run(`pushRemindCheck('solo', { now: 1e12, firstLaunch: true })`), 'skip');
      assert.equal(await run(`pushRemindCheck(null, { now: 1e12, firstLaunch: false })`), 'skip');
      run('__calls = []');
      sameJSON(await run(`pushEnableFor('solo')`), { ok: true });
      assert.ok(run('__calls').includes('push_set_prefs:{"reactions":true,"comments":true,"follows":null,"coach":null,"messages":null}'), run('__calls').join(' | '));
      assert.equal(await run(`pushRemindCheck('solo', { now: 1e12, firstLaunch: false })`), 'done', 'reçoit désormais');
      // Demande en contexte : attend 7 jours après le rappel
      run(`pushRemindLater(1e12 - 86400_000)`);
      assert.equal(await run(`pushAskCheck('student', 1e12, false)`), 'skip', 'rappel d\'hier : pas de demande en contexte');
    });
    run(`localStorage.removeItem('mdlf_push_remind')`);
  });
}
