// ═══════════════════════════════════════════════════════════
//  Tests unitaires de la préparation Android (docs/ANDROID.md) :
//  - empreintes natives par plateforme : l'iOS ne bouge pas quand Android change ;
//  - pont natif (js/platform/native.js) dans une coquille Android simulée, et iOS inchangé ;
//  - cohérence des modules Kotlin avec le pont, avec les modules Swift et avec le manifeste ;
//  - Santé : le web (écrit pour iOS) face aux réponses de Health Connect, refus partiels compris ;
//  - lecture des nombres en Kotlin (horodatages longs) : jamais getDouble / getLong.
//  Chargés par run.mjs (même mini-exécuteur). Rien n'est compilé ici : pas de SDK Android requis.
// ═══════════════════════════════════════════════════════════

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runtimeSince, runtimeVersion, nativeModules } from '../../scripts/runtime-version.mjs';

const KOTLIN = 'android/app/src/main/java/com/mdlf/training';

export default function ({ test, assert, run, app, reset, nativeContext, ROOT }) {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

  // Petit dépôt jetable : un fichier Swift, un manifeste de modules, et (au besoin) Android
  const fakeRepo = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdlf-runtime-'));
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
    put('capacitor.config.json', '{"appId":"com.mdlf.training"}');
    put('ios/App/App/HealthPlugin.swift', 'import HealthKit');
    put('package-lock.json', JSON.stringify({ packages: {
      'node_modules/@capacitor/core': { version: '8.5.3' },
      'node_modules/@capacitor/ios': { version: '8.5.3' },
      'node_modules/@capacitor/cli': { version: '8.5.3' },
    } }));
    return { dir, put, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
  };

  test('android : empreinte iOS inchangée par le dossier android/ et par @capacitor/android', () => {
    const repo = fakeRepo();
    try {
      const before = runtimeVersion(repo.dir, 'ios');
      assert.match(before, /^[0-9a-f]{16}$/);
      repo.put('android/app/src/main/java/com/mdlf/training/HealthPlugin.kt', 'class HealthPlugin');
      repo.put('android/app/src/main/AndroidManifest.xml', '<manifest/>');
      const lock = JSON.parse(fs.readFileSync(path.join(repo.dir, 'package-lock.json'), 'utf8'));
      lock.packages['node_modules/@capacitor/android'] = { version: '8.5.3' };
      repo.put('package-lock.json', JSON.stringify(lock));
      assert.equal(runtimeVersion(repo.dir, 'ios'), before, 'préparer Android ne doit pas bloquer les mises à jour à chaud des iPhone');
      // Un vrai changement iOS change toujours l'empreinte iOS
      repo.put('ios/App/App/HealthPlugin.swift', 'import HealthKit // modifié');
      assert.notEqual(runtimeVersion(repo.dir, 'ios'), before);
    } finally { repo.done(); }
  });

  test('android : empreinte Android propre (préfixe, suit le Kotlin et les ressources, ignore iOS)', () => {
    const repo = fakeRepo();
    try {
      repo.put('android/app/src/main/java/com/mdlf/training/StorePlugin.kt', 'class StorePlugin');
      const a = runtimeVersion(repo.dir, 'android');
      assert.match(a, /^android-[0-9a-f]{16}$/, 'jamais égale à une empreinte iOS : un paquet iOS n\'est jamais appliqué sur Android');
      repo.put('ios/App/App/HealthPlugin.swift', 'import HealthKit // modifié');
      assert.equal(runtimeVersion(repo.dir, 'android'), a, 'le Swift ne compte pas pour Android');
      repo.put('android/app/src/main/java/com/mdlf/training/StorePlugin.kt', 'class StorePlugin // modifié');
      const b = runtimeVersion(repo.dir, 'android');
      assert.notEqual(b, a, 'Kotlin modifié : nouvelle coquille');
      repo.put('android/app/src/main/res/xml/config.xml', '<widget/>');
      assert.equal(runtimeVersion(repo.dir, 'android'), b, 'fichier généré par cap sync ignoré (même empreinte sur un clone neuf)');
      repo.put('android/app/src/main/res/values/colors.xml', '<resources/>');
      assert.notEqual(runtimeVersion(repo.dir, 'android'), b, 'ressource modifiée : nouvelle coquille');
      assert.throws(() => runtimeVersion(repo.dir, 'windows'), /Plateforme inconnue/);
    } finally { repo.done(); }
  });

  test('empreinte native : runtimeSeq = date du commit qui a fait apparaître la coquille (branche comprise)', () => {
    const repo = fakeRepo();
    const git = (args, date) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd: repo.dir, stdio: 'ignore',
      env: { ...process.env, GIT_AUTHOR_DATE: `@${date} +0000`, GIT_COMMITTER_DATE: `@${date} +0000`,
        GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });
    const commit = (msg, date) => { git(['add', '-A'], date); git(['commit', '-q', '-m', msg], date); };
    try {
      git(['init', '-q', '-b', 'main'], 1000);
      commit('coquille A', 1000);
      repo.put('js/app.js', 'contenu');
      commit('contenu seul', 2000);
      assert.equal(runtimeSince(repo.dir, 'ios'), 1000, 'un commit de contenu ne change pas la date de la coquille');
      // Branche de la build : nouvelle coquille B à 3000
      git(['checkout', '-q', '-b', 'build'], 3000);
      repo.put('ios/App/App/HealthPlugin.swift', 'import HealthKit // B');
      commit('coquille B', 3000);
      assert.equal(runtimeSince(repo.dir, 'ios'), 3000);
      // main publie plus tard (contenu plus récent) pour la coquille A : sa coquille reste plus ancienne
      git(['checkout', '-q', 'main'], 4000);
      repo.put('js/app.js', 'contenu 2');
      commit('contenu plus récent', 4000);
      assert.equal(runtimeSince(repo.dir, 'ios'), 1000, 'OTA de main : coquille plus ancienne que celle de la build');
      git(['merge', '-q', '--no-edit', 'build'], 5000);
      assert.equal(runtimeSince(repo.dir, 'ios'), 3000, 'après la fusion : même date que la build');
    } finally { repo.done(); }
  });

  test('empreinte native : fusion de deux coquilles différentes → date de la fusion (accepté)', () => {
    const repo = fakeRepo();
    const git = (args, date) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd: repo.dir, stdio: 'ignore',
      env: { ...process.env, GIT_AUTHOR_DATE: `@${date} +0000`, GIT_COMMITTER_DATE: `@${date} +0000`,
        GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });
    const commit = (msg, date) => { git(['add', '-A'], date); git(['commit', '-q', '-m', msg], date); };
    try {
      git(['init', '-q', '-b', 'main'], 1000);
      repo.put('ios/App/App/Other.swift', 'A');
      commit('coquille A', 1000);
      git(['checkout', '-q', '-b', 'b1'], 2000);
      repo.put('ios/App/App/HealthPlugin.swift', 'import HealthKit // B1');
      commit('coquille B1', 2000);
      git(['checkout', '-q', 'main'], 3000);
      repo.put('ios/App/App/Other.swift', 'A2');
      commit('coquille A2', 3000);
      assert.equal(runtimeSince(repo.dir, 'ios'), 3000);
      git(['merge', '-q', '--no-edit', 'b1'], 4000);
      // L'empreinte fusionnée (B1 + A2) ne ressemble à aucun parent : la fusion fait apparaître la coquille
      assert.equal(runtimeSince(repo.dir, 'ios'), 4000, 'date de la fusion');
    } finally { repo.done(); }
  });

  test('android : modules natifs comptés par plateforme (sans la CLI ni la coquille de l\'autre)', () => {
    const lock = { packages: {
      'node_modules/@capacitor/android': { version: '8.5.3' }, 'node_modules/@capacitor/ios': { version: '8.5.3' },
      'node_modules/@capacitor/cli': { version: '8.5.3' }, 'node_modules/@capgo/capacitor-updater': { version: '8.53.0' },
      'node_modules/@supabase/supabase-js': { version: '2.118.0' },
    } };
    assert.deepEqual(nativeModules(lock, 'ios'), ['node_modules/@capacitor/ios@8.5.3', 'node_modules/@capgo/capacitor-updater@8.53.0']);
    assert.deepEqual(nativeModules(lock, 'android'), ['node_modules/@capacitor/android@8.5.3', 'node_modules/@capgo/capacitor-updater@8.53.0']);
  });

  test('android : @capacitor/android à la même version exacte que @capacitor/core et @capacitor/ios', () => {
    const lock = JSON.parse(read('package-lock.json')).packages;
    const v = name => lock[`node_modules/@capacitor/${name}`]?.version;
    assert.ok(v('android'), '@capacitor/android installé');
    assert.equal(v('android'), v('core'));
    assert.equal(v('android'), v('ios'));
    assert.equal(JSON.parse(read('package.json')).dependencies['@capacitor/android'], v('android'), 'version figée (sinon npm monte aussi @capacitor/core)');
  });

  // ── Pont natif ────────────────────────────────────────────

  test('android : pont natif (plateforme, Health Connect, pas d\'Apple Music)', () => {
    const { Native } = nativeContext({ platform: 'android' });
    assert.equal(Native.isNative, true);
    assert.equal(Native.platform, 'android');
    assert.equal(Native.health.name, 'Health Connect');
    assert.equal(Native.music.available, false);
    assert.equal(Native.account.available, false, 'coquille sans MdlfAccount (build d\'avant) : rubrique Compte masquée');
    const withAccount = nativeContext({ platform: 'android', available: ['MdlfAccount'] }).Native;
    assert.equal(withAccount.account.available, true, 'AccountPlugin.kt présent : compte proposé sur Android');
  });

  test('android : MdlfAccount suit le contrat d\'AccountPlugin.swift (Google, session chiffrée, pas d\'Apple)', () => {
    const acc = kotlin('AccountPlugin.kt');
    assert.deepEqual(kotlinMethods(acc), swiftMethods('AccountPlugin.swift'), 'mêmes méthodes qu\'iOS');
    for (const m of bridgeCalls('Account')) assert.ok(kotlinMethods(acc).includes(m), `MdlfAccount.${m} manque sur Android`);
    // Apple : refus explicite, état « unknown » (le web ne demande rien à Apple)
    assert.match(acc, /fun signIn\(call: PluginCall\) \{\s*call\.reject\("[^"]+", "UNAVAILABLE"\)/);
    assert.match(acc, /fun credentialState\(call: PluginCall\) \{\s*call\.resolve\(JSObject\(\)\.put\("state", "unknown"\)\)/);
    // Google : bouton « Sign in with Google » de Credential Manager, nonce haché comme sur iOS, codes d'erreur du pont
    assert.match(acc, /GetSignInWithGoogleOption\.Builder\(clientId\)\.setNonce\(sha256Hex\(raw\)\)/);
    assert.match(acc, /"CANCELED"/);
    assert.match(acc, /"UNAVAILABLE"/);
    assert.match(acc, /GoogleIdTokenCredential\.createFrom\(credential\.data\)\.idToken/);
    // Session : clé AES-GCM de l'Android Keystore, jamais EncryptedSharedPreferences (dépréciée), jamais en clair
    assert.match(acc, /"AndroidKeyStore"/);
    assert.match(acc, /"AES\/GCM\/NoPadding"/);
    assert.doesNotMatch(acc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /EncryptedSharedPreferences|security-crypto/);
    assert.doesNotMatch(read('android/app/build.gradle'), /security-crypto/);
    assert.match(acc, /putString\(key, encrypt\(value\)\)/, 'valeur chiffrée avant d\'être écrite');
    // Jamais de client inventé : valeur de remplacement tant que Maxence n'a pas créé le client
    const res = read('android/app/src/main/res/values/google_sign_in.xml');
    const id = res.match(/name="mdlf_google_server_client_id"[^>]*>([^<]+)</)?.[1];
    assert.ok(id && (/REMPLACER/.test(id) || /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id)), `client Web : ${id}`);
    assert.match(acc, /contains\("REMPLACER", ignoreCase = true\)/, 'valeur de remplacement : bouton Google masqué');
    // Le fichier de session n'est jamais sauvegardé ni transféré (seules les copies des séances le sont)
    for (const rel of ['android/app/src/main/res/xml/data_extraction_rules.xml', 'android/app/src/main/res/xml/backup_rules.xml']) {
      assert.doesNotMatch(read(rel).replace(/<!--[\s\S]*?-->/g, ''), /mdlf_account|sharedpref/i, rel);
    }
    const gradle = read('android/app/build.gradle');
    for (const dep of ['androidx.credentials:credentials:', 'androidx.credentials:credentials-play-services-auth:', 'com.google.android.libraries.identity.googleid:googleid:']) {
      assert.ok(gradle.includes(dep), dep);
    }
  });

  test('android : nonce haché comme sur iOS (SHA-256 hexadécimal, ce que Supabase recalcule)', async () => {
    const swift = read('ios/App/App/AccountPlugin.swift');
    assert.match(swift, /SHA256\.hash\(data: Data\(raw\.utf8\)\)\.map \{ String\(format: "%02x", \$0\) \}/);
    assert.match(kotlin('AccountPlugin.kt'), /MessageDigest\.getInstance\("SHA-256"\)\.digest\(raw\.toByteArray\(Charsets\.UTF_8\)\)\.joinToString\(""\) \{ "%02x"\.format\(it\) \}/);
  });

  test('android : connexion Google par le pont (jeton rendu, fenêtre fermée = null), Apple jamais proposé', async () => {
    const seen = [];
    const plugins = { MdlfAccount: {
      signInGoogle: async ({ nonce }) => { seen.push(nonce); return { idToken: 'g.tok.sig' }; },
      googleStatus: async () => ({ available: true }),
      credentialState: async () => ({ state: 'unknown' }),
      signIn: async () => { throw Object.assign(new Error('Apple'), { code: 'UNAVAILABLE' }); },
    } };
    const { Native } = nativeContext({ platform: 'android', available: ['MdlfAccount'], plugins });
    assert.equal(JSON.stringify(await Native.account.signInGoogle('n1')), JSON.stringify({ idToken: 'g.tok.sig' }));
    assert.deepEqual(seen, ['n1'], 'nonce brut envoyé au module, qui le hache');
    assert.equal(await Native.account.googleAvailable(), true);
    assert.equal(await Native.account.credentialState('apple-sub'), 'unknown');
    await assert.rejects(Native.account.signIn('n2'), /Apple/, 'Apple : refus explicite (jamais proposé par l\'écran)');
    const cancelled = nativeContext({ platform: 'android', available: ['MdlfAccount'],
      plugins: { MdlfAccount: { signInGoogle: async () => { throw Object.assign(new Error('x'), { code: 'CANCELED' }); } } } }).Native;
    assert.equal(await cancelled.account.signInGoogle('n'), null, 'fenêtre fermée : null, sans message');
    // Textes : Google d'abord, pas d'Apple
    assert.match(read('js/data/platform-texts.js'), /signInProviders: \['google', 'email'\]/);
    assert.match(read('js/data/account.js'), /function appleSignInHere\(\) \{ return PT\.signInProviders\.includes\('apple'\); \}/);
  });

  test('android : iOS et navigateur inchangés (plateforme, Apple Santé, Apple Music)', () => {
    const ios = nativeContext({ platform: 'ios' }).Native;
    assert.equal(ios.platform, 'ios');
    assert.equal(ios.health.name, 'Apple Santé');
    assert.equal(ios.music.available, true);
    const web = nativeContext({ native: false }).Native;
    assert.equal(web.platform, 'web');
    assert.equal(web.music.available, false);
  });

  test('android : copies dans le dossier privé de l\'app, la sauvegarde Google sans données de santé, jamais iCloud', async () => {
    const ctx = nativeContext({ platform: 'android' });
    const { Native, calls } = ctx;
    assert.equal(await Native.boot(), false, 'rien à restaurer');
    assert.ok(!calls.some(c => c[0] === 'cloudLoad'), 'aucune attente d\'iCloud au démarrage');
    const json = JSON.stringify({ history: [{ id: 1, bodyKg: 81 }], bodyWeightKg: 80, bodyMeasures: [{ waist: 82 }], waterLog: { d: 1 }, strengthSex: 'm', unit: 'kg' });
    Native.backup(json);
    const writes = calls.filter(c => c[0] === 'writeFile');
    assert.deepEqual(writes.map(c => `${c[2]}/${c[1]}`), ['DATA/ppl_v2.json', 'DATA/ppl_v2_cloud.json']);
    assert.equal(ctx.file(), json, 'copie locale complète (transfert direct vers un nouveau téléphone)');
    const google = JSON.parse(ctx.files['ppl_v2_cloud.json']);
    for (const k of ['bodyWeightKg', 'bodyMeasures', 'waterLog', 'strengthSex']) assert.ok(!(k in google), `${k} jamais dans la sauvegarde Google`);
    assert.ok(!('bodyKg' in google.history[0]), 'poids noté avec la séance : jamais dans la sauvegarde Google');
    assert.equal(google.unit, 'kg', 'le reste y est, comme dans la copie iCloud');
    assert.ok(!calls.some(c => c[0] === 'cloudSave'));
  });

  test('android : la sauvegarde Google ne contient que la copie filtrée, le transfert direct la copie complète', () => {
    const rules = read('android/app/src/main/res/xml/data_extraction_rules.xml').replace(/<!--[\s\S]*?-->/g, '');
    const part = tag => [...(rules.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] || '').matchAll(/path="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(part('cloud-backup'), ['ppl_v2_cloud.json']);
    assert.deepEqual(part('device-transfer'), ['ppl_v2.json']);
    const legacy = read('android/app/src/main/res/xml/backup_rules.xml').replace(/<!--[\s\S]*?-->/g, '');
    assert.deepEqual([...legacy.matchAll(/path="([^"]+)"/g)].map(m => m[1]), ['ppl_v2_cloud.json'], 'Android 11 et avant : nuage et transfert mêlés, copie filtrée seulement');
    assert.match(read('js/platform/native.js'), /GOOGLE_BACKUP_FILE = 'ppl_v2_cloud\.json'/);
  });

  test('android : réinstallation, la copie complète est remise en place', async () => {
    const json = JSON.stringify({ history: [{ id: 1 }, { id: 2 }] });
    const ctx = nativeContext({ platform: 'android', fileData: json });
    assert.equal(await ctx.Native.boot(), true);
    assert.equal(ctx.storage.getItem('ppl_v2'), json);
    assert.ok(ctx.isReloaded());
  });

  test('android : nouveau téléphone restauré par Google, la copie filtrée est remise en place', async () => {
    const json = JSON.stringify({ history: [{ id: 1 }, { id: 2 }], unit: 'kg' });
    const ctx = nativeContext({ platform: 'android', files: { 'ppl_v2_cloud.json': json } });
    assert.equal(await ctx.Native.boot(), true);
    assert.equal(ctx.storage.getItem('ppl_v2'), json);
    // iOS ne lit jamais ce fichier
    const ios = nativeContext({ platform: 'ios', files: { 'ppl_v2_cloud.json': json } });
    assert.equal(await ios.Native.boot(), false);
  });

  test('android : iOS garde ses Documents et sa copie iCloud', async () => {
    const { Native, calls } = nativeContext({ platform: 'ios' });
    await Native.boot();
    assert.ok(calls.some(c => c[0] === 'cloudLoad'));
    Native.backup(JSON.stringify({ history: [{ id: 1 }] }));
    assert.deepEqual(calls.filter(c => c[0] === 'writeFile').map(c => c[2]), ['DOCUMENTS']);
    assert.ok(calls.some(c => c[0] === 'cloudSave'));
  });

  // ── Modules Kotlin ────────────────────────────────────────

  const kotlin = file => read(`${KOTLIN}/${file}`);
  const kotlinName = text => text.match(/@CapacitorPlugin\(\s*name = "(\w+)"/)?.[1];
  const kotlinMethods = text => [...text.matchAll(/@PluginMethod\s+fun (\w+)\(/g)].map(m => m[1]).sort();
  const swiftMethods = file => [...read(`ios/App/App/${file}`).matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map(m => m[1]).sort();
  const bridgeCalls = variable => [...new Set([...read('js/platform/native.js').matchAll(new RegExp(`\\b${variable}\\.(\\w+)\\(`, 'g'))].map(m => m[1]))]
    .filter(m => m !== 'addListener').sort();

  test('android : chaque module Kotlin est enregistré dans MainActivity, sous le nom du module iOS', () => {
    const registered = [...read(`${KOTLIN}/MainActivity.java`).matchAll(/registerPlugin\((\w+)\.class\)/g)].map(m => m[1]).sort();
    const files = fs.readdirSync(path.join(ROOT, KOTLIN)).filter(f => f.endsWith('Plugin.kt')).map(f => f.replace('.kt', '')).sort();
    assert.deepEqual(registered, files);
    const names = files.map(f => kotlinName(kotlin(`${f}.kt`))).sort();
    assert.deepEqual(names, ['MdlfAccount', 'MdlfHealth', 'MdlfLiveActivity', 'MdlfStore']);
    const bridge = read('js/platform/native.js');
    for (const n of ['MdlfAccount', 'MdlfHealth', 'MdlfLiveActivity']) assert.ok(bridge.includes(`plugin('${n}')`), `${n} branché dans le pont`);
  });

  test('android : Santé et repos ont les mêmes méthodes qu\'iOS et tout ce que le pont appelle', () => {
    const health = kotlinMethods(kotlin('HealthPlugin.kt'));
    // iOS seulement (build unique du 31/10) : le pont les attrape en UNIMPLEMENTED et se replie (une
    // séance en un seul entraînement « Musculation » par saveWorkout ; aucun sommeil lu)
    const IOS_ONLY = ['saveWorkouts', 'sleep'];
    // Partage des pas, du sommeil et du cardio avec le coach (25/11/2026, docs/SANTE_COACH.md) : jamais appelés sur
    // Android (le pont rend « non » avant l'appel : isAndroid), la case reste cachée
    const IOS_NEVER_ANDROID = ['requestDaysAuthorization', 'activityDays'];
    assert.deepEqual(health, swiftMethods('HealthPlugin.swift').filter(m => !IOS_ONLY.includes(m) && !IOS_NEVER_ANDROID.includes(m)));
    const bridge = read('js/platform/native.js');
    for (const m of IOS_ONLY) {
      assert.match(bridge, new RegExp(`await Health\\.${m}\\([^]{0,200}?catch \\(e\\) \\{ return e\\?\\.code === 'UNIMPLEMENTED'`), `Health.${m} : pas de repli UNIMPLEMENTED dans le pont`);
    }
    for (const m of IOS_NEVER_ANDROID) {
      assert.match(bridge, new RegExp(`if \\(!isNative \\|\\| isAndroid\\) return [^;]+;[^]{0,200}?await Health\\.${m}\\(`), `Health.${m} : appelé sur Android`);
    }
    for (const m of bridgeCalls('Health')) assert.ok(health.includes(m) || IOS_ONLY.includes(m) || IOS_NEVER_ANDROID.includes(m), `MdlfHealth.${m} manque sur Android`);
    const rest = kotlinMethods(kotlin('LiveActivityPlugin.kt'));
    assert.deepEqual(rest, swiftMethods('LiveActivityPlugin.swift'));
    for (const m of bridgeCalls('LiveActivity')) assert.ok(rest.includes(m), `MdlfLiveActivity.${m} manque sur Android`);
  });

  test('android : MdlfStore suit le contrat de StorePlugin.swift (branche payant)', () => {
    const store = kotlin('StorePlugin.kt');
    assert.deepEqual(kotlinMethods(store), ['current', 'finish', 'products', 'purchase', 'redeemCode', 'restore', 'status']);
    assert.ok(store.includes('"com.mdlf.training.pro.monthly", "com.mdlf.training.pro.yearly"'), 'mêmes abonnements, même ordre');
    assert.ok(store.includes('GIFT_ID = "com.mdlf.training.access.gift"'));
    assert.match(store, /notifyListeners\("transaction", payload, true\)/);
    assert.match(store, /notifyListeners\("change", payload, true\)/);
    // Jamais de droit décidé dans l'app : aucun appel réseau, aucune clé
    assert.doesNotMatch(store, /https?:\/\/(?!play\.google\.com\/redeem)/);
  });

  test('android : manifeste = exactement les autorisations Health Connect utilisées par le module', () => {
    const PERM = { ExerciseSessionRecord: 'EXERCISE', ActiveCaloriesBurnedRecord: 'ACTIVE_CALORIES_BURNED', WeightRecord: 'WEIGHT', DistanceRecord: 'DISTANCE' };
    const used = [...kotlin('HealthPlugin.kt').matchAll(/get(Read|Write)Permission\((\w+)::class\)/g)]
      .map(([, rw, cls]) => { assert.ok(PERM[cls], `type ${cls} sans autorisation connue`); return `android.permission.health.${rw.toUpperCase()}_${PERM[cls]}`; });
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    const declared = [...manifest.matchAll(/uses-permission android:name="(android\.permission\.health\.\w+)"/g)].map(m => m[1]);
    assert.deepEqual([...new Set(declared)].sort(), [...new Set(used)].sort());
    assert.match(manifest, /androidx\.health\.ACTION_SHOW_PERMISSIONS_RATIONALE/, 'politique de confidentialité jusqu\'à Android 13');
    assert.match(manifest, /android\.intent\.action\.VIEW_PERMISSION_USAGE[\s\S]*HEALTH_PERMISSIONS/, 'et à partir d\'Android 14');
    assert.match(manifest, /<package android:name="com\.google\.android\.apps\.healthdata" \/>/);
  });

  test('android : sauvegarde Google = les fichiers de copie du pont natif, rien d\'autre', () => {
    const files = ['BACKUP_FILE', 'GOOGLE_BACKUP_FILE'].map(n => read('js/platform/native.js').match(new RegExp(`\\b${n}\\s*=\\s*'([^']+)'`))[1]);
    for (const rel of ['android/app/src/main/res/xml/data_extraction_rules.xml', 'android/app/src/main/res/xml/backup_rules.xml']) {
      const includes = [...read(rel).matchAll(/<include domain="(\w+)" path="([^"]+)"/g)].map(m => `${m[1]}:${m[2]}`);
      assert.ok(includes.length > 0 && includes.every(i => files.some(f => i === `file:${f}`)), rel);
    }
    assert.doesNotMatch(read('android/app/src/main/res/xml/file_paths.xml'), /external-path/, 'stockage partagé jamais exposé');
  });

  test('android : icônes et écran de démarrage de la marque (adaptative + monochrome, fond noir pur)', () => {
    const res = 'android/app/src/main/res';
    const adaptive = read(`${res}/mipmap-anydpi-v26/ic_launcher.xml`);
    assert.match(adaptive, /<monochrome android:drawable="@mipmap\/ic_launcher_monochrome"\/>/, 'icône thématique d\'Android 13');
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const f of [`mipmap-${d}/ic_launcher_foreground.png`, `mipmap-${d}/ic_launcher_monochrome.png`, `drawable-${d}/ic_stat_mdlf.png`]) {
        assert.ok(fs.existsSync(path.join(ROOT, res, f)), f);
      }
      assert.ok(!fs.existsSync(path.join(ROOT, res, `mipmap-${d}/ic_launcher.png`)), 'image d\'exemple de Capacitor retirée');
    }
    assert.match(read(`${res}/values/colors.xml`), /<color name="mdlf_black">#000000<\/color>/);
    const styles = read(`${res}/values/styles.xml`);
    assert.match(styles, /windowSplashScreenBackground">@color\/mdlf_black/);
    assert.match(styles, /android:windowBackground">@color\/mdlf_black/);
  });

  // ── Nombres envoyés par le web ────────────────────────────
  // PluginCall.getDouble (Capacitor 8.5.3) rend null pour un Long, getLong pour tout ce qui n'est pas un
  // Long : un horodatage Date.now() (Long dans org.json) serait perdu, ou un petit entier pour getLong.
  // Pas de test instrumenté sur Android : la règle est contrôlée dans le source (CallArgs.kt).

  test('android : nombres lus sans getDouble / getLong / getFloat (horodatages longs perdus)', () => {
    const files = fs.readdirSync(path.join(ROOT, KOTLIN)).filter(f => f.endsWith('.kt'));
    for (const f of files) {
      const text = kotlin(f);
      assert.doesNotMatch(text, /\.get(Double|Long|Float)\(/, `${f} : lire les nombres avec epochMillis / number (CallArgs.kt)`);
      // getInt rend null pour un Long : seulement pour de petits nombres (jours)
      for (const [, key] of text.matchAll(/\.getInt\("(\w+)"/g)) assert.equal(key, 'days', `${f} : getInt("${key}")`);
    }
    const args = kotlin('CallArgs.kt');
    assert.match(args, /fun PluginCall\.epochMillis\(key: String\): Long\?[\s\S]*?data\.optDouble\(key, Double\.NaN\)/);
    assert.match(args, /fun PluginCall\.number\(key: String, fallback: Double\): Double[\s\S]*?data\.optDouble\(key, Double\.NaN\)/);
    const health = kotlin('HealthPlugin.kt');
    assert.match(health, /epochMillis\("start"\)/);
    assert.match(health, /epochMillis\("end"\)/);
    assert.match(kotlin('LiveActivityPlugin.kt'), /epochMillis\("endTime"\)/);
  });

  test('android : le web envoie bien des horodatages entiers longs (cas que getDouble perdait)', async () => {
    // Ce que reçoit le module : JSON.stringify d'un Date.now() n'a pas de virgule, au-delà de 2^31
    const sent = [];
    const { Native } = nativeContext({ platform: 'android', plugins: { MdlfHealth: { saveWorkout: async o => { sent.push(JSON.stringify(o)); return { saved: true }; } } } });
    const end = new Date(2026, 9, 31, 19).getTime();
    assert.equal(await Native.health.saveWorkout({ start: end - 3_600_000, end, kcal: 420 }), true);
    const [json] = sent;
    assert.match(json, /"start":\d{13},"end":\d{13},"kcal":420/);
    assert.ok(end > 2 ** 31, 'Long pour org.json');
  });

  // ── Santé : sémantique des autorisations ──────────────────
  // Health Connect simulé avec la logique de HealthPlugin.kt : chaque ensemble (poids et écriture ;
  // courses et vélo) n'est demandé qu'une fois, la fenêtre n'apparaît que pour un ensemble jamais
  // demandé, authorizationStatus ne porte que sur les courses. choose : ce que l'utilisateur accorde
  // dans la fenêtre (parmi ce qui est proposé). Branché derrière le vrai pont Android (native.js).
  const WRITE = ['write:session', 'write:kcal'], WEIGHT = ['read:weight'], WORKOUTS = ['read:session', 'read:distance'];
  const sameWindows = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);
  function healthConnect(choose) {
    const hc = { granted: new Set(), asked: { base: false, workouts: false }, windows: [], reads: 0 };
    // HealthConnectClient.readRecords : SecurityException si la lecture n'est pas accordée (doc Android),
    // que launchCall transforme en reject. Le module vérifie donc l'autorisation avant de lire.
    const readRecords = (perm, records) => {
      hc.reads++;
      if (!hc.granted.has(perm)) throw Object.assign(new Error('SecurityException'), { code: 'SECURITY' });
      return records;
    };
    const answer = () => ({ available: true, workouts: hc.granted.has('write:session'),
      workoutsRead: WORKOUTS.every(p => hc.granted.has(p)) });
    const impl = {
      requestAuthorization: async ({ workouts = true } = {}) => {
        const toAsk = [...(hc.asked.base ? [] : [...WRITE, ...WEIGHT]), ...(workouts && !hc.asked.workouts ? WORKOUTS : [])];
        if (toAsk.every(p => hc.granted.has(p))) return answer();
        hc.windows.push(toAsk);
        for (const p of choose(toAsk)) hc.granted.add(p);
        hc.asked.base = true;
        if (workouts) hc.asked.workouts = true;
        return answer();
      },
      authorizationStatus: async () => ({ available: true,
        request: hc.asked.workouts || WORKOUTS.every(p => hc.granted.has(p)) ? 'unnecessary' : 'shouldRequest' }),
      workouts: async () => ({ workouts: WORKOUTS.every(p => hc.granted.has(p))
        ? readRecords('read:session', [{ id: 'run1', activity: 'running', start: 1, end: 2, duration: 1, km: 5, source: 'Strava', productType: '', indoor: false, own: false }]) : [] }),
      bodyMass: async () => ({ samples: WEIGHT.every(p => hc.granted.has(p)) ? readRecords('read:weight', [{ date: 1, kg: 80 }]) : [] }),
      saveWorkout: async () => ({ saved: hc.granted.has('write:session') }),
    };
    // Comme registerPlugin de Capacitor : une méthode que le module Kotlin n'a pas (saveWorkouts, sleep,
    // iOS seulement) est rejetée avec le code UNIMPLEMENTED
    hc.plugin = new Proxy(impl, { get: (t, m) => (m in t || typeof m !== 'string' || m === 'then' ? t[m]
      : async () => { throw Object.assign(new Error(`"MdlfHealth.${m}()" is not implemented on android`), { code: 'UNIMPLEMENTED' }); }) });
    hc.Native = nativeContext({ platform: 'android', plugins: { MdlfHealth: hc.plugin } }).Native;
    return hc;
  }
  // Le contexte de l'app (apple-services.js) parle au pont Android simulé ; dialogues et dessins notés
  function withAndroidHealth(hc, fn) {
    app.__androidHealth = hc.Native.health;
    app.__dialogs = [];
    run(`var __savedHealth = Native.health, __savedNative = Native.isNative;
      Native.health = __androidHealth; Native.isNative = true;
      globalThis.render = () => {}; globalThis.dialog = async o => { __dialogs.push(o); };
      healthAuthAsked = null; resetWorkoutsAuth(); workoutCache = emptyWorkoutCache();`);
    const restore = () => run(`Native.health = __savedHealth; Native.isNative = __savedNative; delete globalThis.render; delete globalThis.dialog;
      data.healthOn = false; healthAuthAsked = null; resetWorkoutsAuth(); workoutCache = emptyWorkoutCache();
      weightCache = { at: 0, samples: [], failed: false };`);
    return Promise.resolve().then(fn).finally(restore);
  }
  const launch = () => run('healthAuthAsked = null; resetWorkoutsAuth(); workoutCache = emptyWorkoutCache(); weightCache = { at: 0, samples: [], failed: false }');

  test('android Santé : poids refusé, courses accordées, les courses sont lues et rien n\'est redemandé', async () => {
    reset();
    const hc = healthConnect(asked => asked.filter(p => p !== 'read:weight'));
    await withAndroidHealth(hc, async () => {
      await run(`actionHandlers.get('setting-health')()`);
      assert.equal(run('data.healthOn'), true, 'écriture accordée : Santé activé');
      assert.equal(hc.windows.length, 1, 'une seule fenêtre, tout proposé ensemble');
      assert.equal(await run('loadHealthWorkouts()'), true, 'courses lues malgré le refus du poids');
      assert.equal(run('workoutCache.list.length'), 1);
      assert.doesNotMatch(run('renderHealthWorkoutsCell()'), /data-action/, 'pas de cellule « Autorise » qui ne ferait plus rien');
      // Lancement suivant : fin de séance, envoi de l'historique, lecture du poids
      launch();
      run(`data.history = [{ id: 'h1', date: ${Date.now()}, duration: 3600000, programme: 'ppl', category: 'push', exercises: [{ name: 'Développé couché', sets: [{ weight: 80, reps: 8 }] }] }]`);
      // Une série de travail : une séance sans série n'est plus écrite dans Santé (build unique, health-export.js)
      await run('syncWorkoutToHealth(data.history[0])');
      assert.equal(run('data.history[0].healthSaved'), true);
      await run('bodyMassSamples()');
      // Poids refusé : liste vide comme iOS (« Aucune pesée lue »), jamais « Santé n'a pas répondu »
      // à réessayer sans fin, et la lecture vide est gardée le temps du cache
      assert.equal(run('weightCache.failed'), false, 'refus du poids : pas un échec de lecture');
      assert.doesNotMatch(run('renderBodyWeightCell()'), /retry-body-weight/, 'pas de cellule « réessayer » morte');
      assert.match(run('renderBodyWeightCell()'), /Aucune pesée|Lecture/);
      const reads = hc.reads;
      await run('bodyMassSamples()');
      assert.equal(hc.reads, reads, 'lecture vide gardée : Health Connect pas relu à chaque appel');
      await run('sendHistoryToHealth()');
      assert.equal(hc.windows.length, 1, 'aucune fenêtre Health Connect en plein bilan ni au lancement');
      assert.equal(app.__dialogs.length, 0);
    });
  });

  test('android Santé : courses refusées, un toucher sur « Autorise » explique où autoriser', async () => {
    reset();
    const hc = healthConnect(asked => asked.filter(p => !p.startsWith('read:') || p === 'read:weight'));
    await withAndroidHealth(hc, async () => {
      // Santé activé dans une donnée restaurée : seuls le poids et l'écriture sont demandés au lancement
      run('data.healthOn = true');
      await run('ensureHealthAuth()');
      sameWindows(hc.windows, [[...WRITE, ...WEIGHT]]);
      assert.equal(await run('workoutsAuthStatus()'), 'shouldRequest');
      assert.match(run('renderHealthWorkoutsCell()'), /data-action="health-workouts-auth"/);
      await run(`actionHandlers.get('health-workouts-auth')()`);
      sameWindows(hc.windows, [[...WRITE, ...WEIGHT], WORKOUTS], 'courses demandées seules, une fois');
      assert.equal(app.__dialogs.length, 1, 'refus : le toucher répond par un message');
      assert.equal(app.__dialogs[0].message, run('HEALTH_TEXT.refused'));
      assert.doesNotMatch(run('renderHealthWorkoutsCell()'), /data-action/, 'déjà demandé : plus de cellule morte');
      // Lancement suivant : jamais de fenêtre redemandée
      launch();
      await run('ensureHealthAuth()');
      assert.equal(await run('workoutsAuthStatus()'), 'unnecessary');
      assert.equal(await run('loadHealthWorkouts()'), false, 'lecture tentée, rien d\'accordé : liste vide');
      assert.equal(hc.windows.length, 2);
    });
  });

  test('android Santé : « Aucune pesée lue » indique le chemin Health Connect, pas les Réglages de l\'iPhone', () => {
    // Textes dans js/core/lang/*/restes.js (docs/ANGLAIS.md) : le code nomme la clé, le dictionnaire français le texte
    const src = read('js/features/apple-services.js');
    const fr = read('js/core/lang/fr/restes.js');
    const frText = key => fr.match(new RegExp(`'${key.replace('.', '\\.')}': '((?:[^'\\\\]|\\\\.)*)'`))?.[1] ?? '';
    const [android, ios] = src.match(/const HEALTH_TEXT = [\s\S]*?\n\} \}\);/)[0].split(/\n\}, ios: \{/);
    assert.match(android, /noWeight: t\('health\.noWeightAndroid'\)/);
    assert.match(ios, /noWeight: t\('health\.noWeightIos'\)/);
    assert.match(frText('health.noWeightAndroid'), /Health Connect › Autorisations des applications/);
    assert.doesNotMatch(frText('health.noWeightAndroid'), /iPhone/);
    assert.match(frText('health.noWeightIos'), /Réglages de l\\'iPhone/);
    const fill = src.match(/async function fillWeightGroup\(\)[\s\S]*?\n}\n/)[0];
    assert.match(fill, /t\('health\.noWeighIn'\)[\s\S]*\$\{HEALTH_TEXT\.noWeight\}/);
    assert.equal(frText('health.noWeighIn'), 'Aucune pesée lue');
  });

  test('android Santé : HealthPlugin.kt suit la sémantique simulée ci-dessus', () => {
    const health = kotlin('HealthPlugin.kt');
    const body = name => health.match(new RegExp(`fun ${name}\\([\\s\\S]*?\\n    }\\n`))?.[0] || '';
    const status = body('authorizationStatus');
    assert.match(status, /asked\(KEY_WORKOUTS\)/, '« unnecessary » = déjà demandé, comme iOS');
    assert.doesNotMatch(status, /weightPermissions|writePermissions/, 'le refus du poids ne bloque pas les courses');
    // readRecords lève une SecurityException sans autorisation : chaque lecture la vérifie d'abord
    assert.match(body('bodyMass'), /getGrantedPermissions\(\)[\s\S]*containsAll\(weightPermissions\)[\s\S]*readRecords/, 'poids refusé : liste vide, pas un échec');
    assert.match(body('workouts'), /getGrantedPermissions\(\)[\s\S]*containsAll\(workoutPermissions\)[\s\S]*readRecords/);
    const request = body('requestAuthorization');
    assert.match(request, /asked\(KEY_BASE\)/);
    assert.match(request, /asked\(KEY_WORKOUTS\)/);
    assert.match(request, /\.put\("workoutsRead"|answer\(granted\)/);
    const result = body('onPermissionsResult');
    assert.match(result, /putBoolean\(KEY_BASE, true\)/, 'réponse retenue');
    assert.match(result, /putBoolean\(KEY_WORKOUTS, true\)/);
    assert.match(health, /\.put\("workoutsRead", granted\.containsAll\(workoutPermissions\)\)/);
  });

  // ── Signature de release (android-release.yml) ───────────

  test('android : AAB signé par la clé d\'envoi lue dans l\'environnement, jamais de secret dans le dépôt', () => {
    const gradle = read('android/app/build.gradle');
    assert.match(gradle, /signingConfigs \{\s*release \{\s*if \(mdlfKeystore\) \{/);
    for (const v of ['MDLF_UPLOAD_KEYSTORE', 'MDLF_UPLOAD_KEYSTORE_PASSWORD', 'MDLF_UPLOAD_KEY_ALIAS', 'MDLF_UPLOAD_KEY_PASSWORD', 'MDLF_VERSION_CODE']) {
      assert.ok(gradle.includes(`System.getenv('${v}')`), `${v} lu dans l'environnement`);
    }
    assert.doesNotMatch(gradle, /(storePassword|keyPassword|keyAlias)\s+['"]/, 'aucun mot de passe ni alias écrit en dur');
    assert.match(gradle, /versionName mdlfPackage\.version/, 'versionName = package.json');
    assert.match(gradle, /versionCode mdlfVersionCode/);
    assert.doesNotMatch(gradle, /versionCode \d/, 'plus de versionCode écrit en dur');
    // Signature de test : jamais téléversable (autre paquet, bundle debuggable)
    assert.match(gradle, /if \(mdlfTestSigning\) \{\s*applicationIdSuffix '\.signaturetest'\s*debuggable true/);
    // Aucun keystore dans le dépôt
    const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
    assert.deepEqual(tracked.filter(f => /\.(jks|keystore|p12|pem)$/i.test(f) || /google-services\.json$/.test(f)), []);
    const ignore = read('.gitignore');
    assert.match(ignore, /\*\.jks/);
    assert.match(ignore, /\*\.keystore/);

    const wf = read('.github/workflows/android-release.yml');
    for (const name of ['ANDROID_UPLOAD_KEYSTORE_BASE64', 'ANDROID_UPLOAD_KEYSTORE_PASSWORD', 'ANDROID_UPLOAD_KEY_ALIAS', 'ANDROID_UPLOAD_KEY_PASSWORD']) {
      assert.ok(wf.includes(`secrets.${name}`), `secret ${name}`);
    }
    assert.match(wf, /VERSION_CODE_OFFSET: 1000\b/, 'décalage fixe du versionCode');
    assert.match(wf, /MDLF_VERSION_CODE=\$\(\( VERSION_CODE_OFFSET \+ GITHUB_RUN_NUMBER \)\)/, 'versionCode croissant');
    // Clé d'envoi : main seulement, environnement protégé, rien de lancé par les dépendances, clé effacée après signature
    assert.match(wf, /elif \[ "\$REF" != "refs\/heads\/main" \]; then[\s\S]{0,200}?echo "kind=test"/, 'jamais la clé d\'envoi hors de main');
    assert.match(wf, /npm ci --ignore-scripts && npm run android:sync/);
    assert.match(wf, /trap 'rm -f "\$RUNNER_TEMP\/upload\.jks" "\$RUNNER_TEMP\/test\.jks"' EXIT\s*\.\/gradlew --no-daemon bundleRelease/);
    assert.match(wf, /uses: gradle\/actions\/wrapper-validation@[0-9a-f]{40}/);
    assert.match(wf, /state tests\.yml\); A=\$\(state android\.yml\)/, 'garde : tests.yml et android.yml');
    assert.match(read('android/gradle/wrapper/gradle-wrapper.properties'), /^distributionSha256Sum=[0-9a-f]{64}$/m);
    assert.match(wf, /npm run android:sync/, 'contenu web construit par build-web.mjs');
    assert.match(wf, /fetch-depth: 0/, 'historique complet (runtimeSeq), comme ios.yml');
    assert.match(wf, /bundleRelease/);
    // Actions épinglées par empreinte ; jamais d'identifiants Git gardés
    for (const [, ref] of wf.matchAll(/uses: ([^\s]+)/g)) assert.match(ref, /@[0-9a-f]{40}$/, `${ref} épinglée par empreinte`);
    assert.match(wf, /persist-credentials: false/);
    assert.match(wf, /^permissions: \{\}$/m);
    // Clé de test : dite dans le résumé et le nom de l'artefact ; jamais envoyée à Google Play
    assert.match(wf, /SIGNATURE DE TEST/);
    assert.match(wf, /android-aab-SIGNATURE-DE-TEST-non-televersable/);
    assert.match(wf, /MDLF_TEST_SIGNING=true/);
    assert.match(wf, /if: \$\{\{ inputs\.play && env\.SIGNING == 'upload' && steps\.play\.outputs\.ok == 'true' \}\}/, 'envoi coupé sans compte de service, jamais avec la clé de test');
    assert.match(wf, /if \[ "\$EVENT" = "push" \]; then\s*echo "kind=test"/, 'à l\'envoi : toujours la clé de test');
  });
}
