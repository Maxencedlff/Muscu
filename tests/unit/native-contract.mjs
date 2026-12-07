// Contrat JS ↔ natif de TOUS les modules maison (scripts bugs SB-215, SB-216, SB-358 généralisé).
//
// Pourquoi : un test qui imite le natif depuis le JS reste vert quand le natif ne répond pas à l'appel
// (méthode absente de pluginMethods = « not implemented » sur l'iPhone ; clé envoyée sous un autre nom =
// valeur ignorée en silence). Ici on lit le VRAI Swift (ios/App/**) et le VRAI Kotlin (android/**), et pour
// chaque appel `Module.methode({ clé… })` des fichiers js/platform/*.js on exige :
//   1. un module natif dont jsName (Swift) ou @CapacitorPlugin(name) (Kotlin) porte ce nom ;
//   2. la méthode déclarée dans pluginMethods ET implémentée (@objc func) côté Swift ;
//   3. chaque clé littérale de l'objet envoyé lue par le natif (call.getX("clé"), call.options["clé"]…) ;
//   4. chaque événement écouté (addListener('evt')) émis par le natif (notifyListeners("evt")) ;
//   5. côté Android, pour les modules qui y existent : la même méthode en @PluginMethod, sauf liste
//      ANDROID_SANS ci-dessous (méthodes coupées par le JS sur Android, raison à côté) ;
//   6. chaque fichier Swift de module (jsName) référencé par le projet Xcode (« LiveActivityPlugin introuvable », 17/10) ;
//   7. chaque appel natif protégé contre le rejet (SB-216 : module d'une build N-1, refus du système) : dans un
//      bloc try, passé à quiet(), ou suivi de .catch. addListener est à part : enregistré côté JS par Capacitor, et
//      seulement quand le module est présent (has…).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// Méthodes appelées par le JS qu'Android n'a pas : le JS les coupe sur Android (native.js, isAndroid / has…).
const ANDROID_SANS = {
  MdlfHealth: {
    saveWorkouts: 'séance détaillée : Android répond UNIMPLEMENTED, native.js écrit alors la séance en un seul entraînement',
    sleep: 'sommeil : Android répond UNIMPLEMENTED, native.js rend une liste vide',
    requestDaysAuthorization: 'partage santé avec le coach : coupé par native.js sur Android (isAndroid)',
    activityDays: 'partage santé avec le coach : coupé par native.js sur Android (isAndroid)',
  },
  MdlfStore: { environment: 'bac à sable StoreKit : iOS seulement ; Native.store.available est faux sur Android (ANDROID_BILLING_READY)' },
};
// Méthodes iOS appelées par le JS avant la build qui les apporte : l'appel est protégé (soundHas / has…) et a un repli.
// À retirer dès que la méthode est dans le Swift (le test le signale).
const IOS_ATTENTE_BUILD = {
  MdlfSound: { stop: 'bips 3-2-1 (08/12) : Swift dans bips-321 5cb502f1, pas encore buildé ; native.js teste soundHas(\'stop\') et joue sinon une note muette' },
};
// Clés relevées dans un sous-objet (ex. notes[].freq) et lues par le natif dans ce sous-objet, pas à la racine.
const CLES_IMBRIQUEES = { 'MdlfSound.play': {
  freq: 'notes[].freq, lue note par note par SoundPlugin.swift', start: 'notes[].start, idem', dur: 'notes[].dur, idem', vol: 'notes[].vol, idem',
  alert: 'ancienne clé lue par la build 67 seulement, gardée pour les coquilles anciennes (native.js)' } };
// Clés envoyées que le natif Android ignore volontairement (même méthode, sens inutile sur Android).
const ANDROID_CLES_IGNOREES = {
  'MdlfAccount.credentialState': { user: 'pas d\'identifiant Apple sur Android : le module répond toujours « unknown »' },
  'MdlfStore.purchase': { promoOfferId: 'offre promotionnelle signée : StoreKit seulement ; achats Android coupés (ANDROID_BILLING_READY)',
                          promoJws: 'idem promoOfferId' },
};

function walk(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/^(build|Pods|\.gradle|node_modules|DerivedData)$/.test(e.name)) walk(p, ext, out); }
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

// Objet littéral équilibré qui commence à src[i] === '{' ; '' si l'argument n'est pas un littéral
function literalAt(src, i) {
  if (src[i] !== '{') return '';
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  return '';
}
// Clés d'un objet littéral, à tous les niveaux d'accolades directes ({ a, b: x, ...(c ? { d } : {}) } → a, b, d)
function literalKeys(lit) {
  const body = lit.replace(/\([^()]*\(/g, '(').replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''");
  const keys = new Set();
  for (const m of body.matchAll(/[{,]\s*([A-Za-z_$][\w$]*)\s*(?=[,:}])/g)) keys.add(m[1]);
  return keys;
}

// Appels du JS : { module, method, keys, event, file, line }
function jsCalls(ROOT) {
  const files = fs.readdirSync(path.join(ROOT, 'js/platform')).filter(f => f.endsWith('.js')).map(f => `js/platform/${f}`);
  const calls = [];
  for (const file of files) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const vars = {};
    for (const m of src.matchAll(/const\s+(\w+)\s*=\s*(?:[^;\n]*?\?\s*)?(?:plugin|cap\.registerPlugin)\('(Mdlf\w+)'\)/g)) vars[m[1]] = m[2];
    for (const [v, module] of Object.entries(vars)) {
      for (const m of src.matchAll(new RegExp(`\\b${v}\\??\\.(\\w+)\\??\\.?\\(\\s*`, 'g'))) {
        const method = m[1];
        const at = m.index + m[0].length;
        const line = src.slice(0, m.index).split('\n').length;
        if (method === 'addListener' && /^\w+\s*,/.test(src.slice(at))) {
          // Écouteur passé par une fonction relais : listen('evt', …) dans le même fichier
          const relay = src.slice(at).match(/^(\w+)/)[1];
          const fn = src.slice(0, m.index).match(new RegExp(`(?:const|function)\\s+(\\w+)\\s*=?\\s*\\(\\s*${relay}\\b[^]*$`));
          for (const r of fn ? src.matchAll(new RegExp(`\\b${fn[1]}\\('(\\w+)'`, 'g')) : [])
            calls.push({ module, method, event: r[1], keys: new Set(), file, line: src.slice(0, r.index).split('\n').length });
          if (!fn) calls.push({ module, method, event: undefined, keys: new Set(), file, line });
        } else if (method === 'addListener') {
          const ev = src.slice(at).match(/^'(\w+)'/);
          calls.push({ module, method, event: ev?.[1], keys: new Set(), file, line });
        } else {
          calls.push({ module, method, keys: literalKeys(literalAt(src, at)), file, line });
        }
      }
    }
  }
  return calls;
}

// Ce que le natif lit : call.getString("k"), call.getInt("k"), call.options["k"], call.epochMillis("k"),
// call.number("k", …), call.data.optX("k"), call.hasOption("k")…
const nativeReads = src => new Set([...src.matchAll(
  /\b(?:get[A-Z]\w*|epochMillis|number|opt[A-Z]\w*|hasOption|has)\(\s*"(\w+)"|options\s*\[\s*"(\w+)"\s*\]/g)].map(m => m[1] || m[2]));
const nativeEvents = src => new Set([...src.matchAll(/notifyListeners\(\s*"(\w+)"/g)].map(m => m[1]));

function swiftModules(ROOT) {
  const mods = {};
  for (const p of walk(path.join(ROOT, 'ios'), '.swift')) {
    const src = fs.readFileSync(p, 'utf8');
    const js = src.match(/jsName\s*=\s*"(\w+)"/);
    if (!js) continue;
    const list = src.match(/pluginMethods\s*:\s*\[CAPPluginMethod\]\s*=\s*\[([\s\S]*?)\n\s*\]/);
    mods[js[1]] = {
      file: path.relative(ROOT, p), src,
      declared: new Set([...(list?.[1] || '').matchAll(/name:\s*"(\w+)"/g)].map(m => m[1])),
      implemented: new Set([...src.matchAll(/@objc\s+(?:public\s+)?func\s+(\w+)\s*\(\s*_\s+call\s*:\s*CAPPluginCall/g)].map(m => m[1])),
    };
  }
  return mods;
}
function kotlinModules(ROOT) {
  const mods = {};
  for (const p of walk(path.join(ROOT, 'android/app/src/main'), '.kt')) {
    const src = fs.readFileSync(p, 'utf8');
    const name = src.match(/@CapacitorPlugin\(\s*name\s*=\s*"(\w+)"/);
    if (!name) continue;
    mods[name[1]] = {
      file: path.relative(ROOT, p), src,
      implemented: new Set([...src.matchAll(/@PluginMethod(?:\([^)]*\))?\s+fun\s+(\w+)\s*\(/g)].map(m => m[1])),
    };
  }
  return mods;
}

export default function ({ test, assert, ROOT }) {
  const calls = jsCalls(ROOT);
  const swift = swiftModules(ROOT);
  const kotlin = kotlinModules(ROOT);
  const where = c => `${c.file}:${c.line}`;

  test('contrat natif : le relevé trouve les appels et les modules (garde de l\'outil)', () => {
    assert.ok(calls.length >= 80, `seulement ${calls.length} appels relevés dans js/platform`);
    assert.ok(Object.keys(swift).length >= 15, `seulement ${Object.keys(swift).length} modules Swift`);
    assert.ok(Object.keys(kotlin).length >= 4, `seulement ${Object.keys(kotlin).length} modules Kotlin`);
    // Le relevé des clés marche (sinon le point 3 serait vrai par hasard)
    assert.ok(calls.some(c => c.module === 'MdlfStore' && c.method === 'purchase' && c.keys.has('productId') && c.keys.has('appAccountToken')));
    assert.ok(calls.some(c => c.module === 'MdlfPlanReader' && c.method === 'pick' && c.keys.has('limit')));
    assert.ok(calls.some(c => c.module === 'MdlfCheckinMedia' && c.event === 'voiceLevel'), 'écouteur passé par listen() non relevé');
  });

  test('contrat natif : chaque module appelé existe côté Swift, méthode déclarée et implémentée', () => {
    const errs = [];
    for (const c of calls) {
      const m = swift[c.module];
      if (!m) { errs.push(`${where(c)} : module ${c.module} sans fichier Swift (jsName)`); continue; }
      if (c.method === 'addListener' || c.method === 'removeAllListeners') continue;
      if (IOS_ATTENTE_BUILD[c.module]?.[c.method]) continue;
      if (!m.declared.has(c.method)) errs.push(`${where(c)} : ${c.module}.${c.method} absent de pluginMethods (${m.file})`);
      if (!m.implemented.has(c.method)) errs.push(`${where(c)} : ${c.module}.${c.method} sans @objc func (${m.file})`);
    }
    for (const [mod, list] of Object.entries(IOS_ATTENTE_BUILD))
      for (const meth of Object.keys(list)) if (swift[mod]?.implemented.has(meth)) errs.push(`IOS_ATTENTE_BUILD.${mod}.${meth} : la méthode est dans le Swift, retirer l'exception`);
    // Et l'inverse : une méthode déclarée sans implémentation fait planter l'appel
    for (const [name, m] of Object.entries(swift))
      for (const d of m.declared) if (!m.implemented.has(d)) errs.push(`${name}.${d} déclaré dans pluginMethods sans @objc func (${m.file})`);
    assert.deepEqual(errs, []);
  });

  test('contrat natif : chaque clé envoyée par le JS est lue par le natif sous le même nom (Swift et Kotlin)', () => {
    const errs = [];
    for (const c of calls) {
      if (c.method === 'addListener' || !c.keys.size) continue;
      for (const [side, mods] of [['Swift', swift], ['Kotlin', kotlin]]) {
        const m = mods[c.module];
        if (!m || (side === 'Kotlin' && !m.implemented.has(c.method))) continue;
        const reads = nativeReads(m.src);
        for (const k of c.keys) if (!reads.has(k) && !CLES_IMBRIQUEES[`${c.module}.${c.method}`]?.[k] && !(side === 'Kotlin' && ANDROID_CLES_IGNOREES[`${c.module}.${c.method}`]?.[k])) errs.push(`${where(c)} : ${c.module}.${c.method} envoie « ${k} », jamais lu par ${m.file}`);
      }
    }
    assert.deepEqual(errs, []);
  });

  test('contrat natif : chaque événement écouté par le JS est émis par le natif', () => {
    const errs = [];
    for (const c of calls.filter(c => c.method === 'addListener')) {
      if (!c.event) { errs.push(`${where(c)} : ${c.module}.addListener sans nom d'événement littéral`); continue; }
      const m = swift[c.module];
      if (m && !nativeEvents(m.src).has(c.event)) errs.push(`${where(c)} : « ${c.event} » jamais émis par ${m.file}`);
      const k = kotlin[c.module];
      if (k && !nativeEvents(k.src).has(c.event) && !ANDROID_SANS[c.module]?.[`addListener:${c.event}`])
        errs.push(`${where(c)} : « ${c.event} » jamais émis par ${k.file}`);
    }
    assert.deepEqual(errs, []);
  });

  test('contrat natif : les modules Android répondent aux mêmes méthodes qu\'iOS (sauf coupures listées)', () => {
    const errs = [];
    for (const c of calls) {
      const k = kotlin[c.module];
      if (!k || c.method === 'addListener') continue;
      if (k.implemented.has(c.method)) continue;
      if (!ANDROID_SANS[c.module]?.[c.method]) errs.push(`${where(c)} : ${c.module}.${c.method} sans @PluginMethod dans ${k.file}`);
    }
    // Une exception devenue inutile (méthode ajoutée côté Android, ou plus appelée) doit être retirée
    for (const [mod, list] of Object.entries(ANDROID_SANS))
      for (const meth of Object.keys(list)) {
        if (kotlin[mod]?.implemented.has(meth)) errs.push(`ANDROID_SANS.${mod}.${meth} : la méthode existe maintenant sur Android, retirer l'exception`);
        if (!calls.some(c => c.module === mod && c.method === meth)) errs.push(`ANDROID_SANS.${mod}.${meth} : plus appelée par le JS, retirer l'exception`);
      }
    assert.deepEqual(errs, []);
  });

  test('contrat natif : chaque module Swift (jsName) est dans le projet Xcode (SB-215)', () => {
    const pbx = fs.readFileSync(path.join(ROOT, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
    const missing = Object.values(swift).map(m => path.basename(m.file)).filter(f => !pbx.includes(`/* ${f} in Sources */`));
    assert.deepEqual(missing, []);
  });

  test('contrat natif : chaque appel d\'un module maison est protégé contre le rejet (try, quiet ou .catch, SB-216)', () => {
    const acorn = createRequire(path.join(ROOT, 'package.json'))('acorn');
    const errs = [];
    let seen = 0;
    for (const f of fs.readdirSync(path.join(ROOT, 'js/platform')).filter(x => x.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(ROOT, 'js/platform', f), 'utf8');
      const vars = new Set([...src.matchAll(/const\s+(\w+)\s*=\s*(?:[^;\n]*?\?\s*)?(?:plugin|cap\.registerPlugin)\('(Mdlf\w+)'\)/g)].map(m => m[1]));
      const stack = [];
      const visit = n => {
        if (!n || typeof n.type !== 'string') return;
        stack.push(n);
        if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier'
            && vars.has(n.callee.object.name) && n.callee.property.name !== 'addListener') {
          seen++;
          let ok = false;
          for (let i = stack.length - 2; i >= 0; i--) {
            const a = stack[i], c = stack[i + 1];
            if (a.type === 'TryStatement' && a.block === c) { ok = true; break; }
            if (a.type === 'CallExpression' && a.callee.type === 'Identifier' && a.callee.name === 'quiet' && a.arguments.includes(c)) { ok = true; break; }
            if (a.type === 'MemberExpression' && a.object === c && a.property.name === 'catch') { ok = true; break; }
            // Fonction fléchée passée à un appel (withProgress(…, () => Reader.pick(…))) : la protection est autour de l'appel
            if (/Function/.test(a.type)) { if (a.type === 'ArrowFunctionExpression' && stack[i - 1]?.type === 'CallExpression' && stack[i - 1].arguments.includes(a)) continue; break; }
          }
          if (!ok) errs.push(`js/platform/${f}:${n.loc.start.line} : ${n.callee.object.name}.${n.callee.property.name}() sans try, quiet ni .catch`);
        }
        for (const k of Object.keys(n)) {
          const v = n[k];
          if (Array.isArray(v)) v.forEach(visit);
          else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v);
        }
        stack.pop();
      };
      visit(acorn.parse(src, { ecmaVersion: 'latest', locations: true }));
    }
    assert.ok(seen >= 70, `seulement ${seen} appels natifs relevés`);
    assert.deepEqual(errs, []);
  });
}
