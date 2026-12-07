// Syntaxe acceptée par Safari 15 dans le code du site du coach, et par Safari 16.4 dans celui de l'app (SB-399).
//
// Pourquoi : le 07/12 (3bfee072), une expression régulière avec lookbehind ((?<=…)) a failli partir sur le site du
// coach : sur un Safari d'avant 16.4, c'est une SyntaxError qui empêche TOUT le fichier de se charger (écran vide).
// ESLint lit le code en ES2023 et ne voit rien. Le site se dit ouvert à « Safari macOS » sans version
// (docs/COACH_WEB.md) ; l'app, elle, ne tourne que sur iOS 16.4 et plus (IPHONEOS_DEPLOYMENT_TARGET) et Android
// (Chrome). Ici chaque fichier est relu par acorn en ES2022 (dernière version que Safari 15 lit entièrement : champs
// et méthodes privés, await de haut niveau, « #x in obj ») : acorn refuse toute syntaxe plus récente, dont le
// drapeau v des expressions régulières (ES2024, Safari 17). Puis, dans les fichiers que charge le site du coach
// (coach-web/js, coach-web/sw.js et les fichiers ../js/ de coach-web/index.html), on refuse aussi :
//   - les blocs « static { } » de classe (Safari 16.4) ;
//   - le lookbehind (?<= / (?<! dans une expression régulière littérale ou passée à RegExp() (Safari 16.4) : passer
//     par reLookbehind() (js/core/util.js), qui garde le motif exact partout et le simplifie sur un vieux Safari.
// Hors syntaxe : le code appelle aussi Object.hasOwn et Array.prototype.at (Safari 15.4) ; le plancher réel des
// fonctions est donc Safari 15.4, celui de la SYNTAXE (ce qui casse un fichier entier) Safari 15.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const DIRS = ['js', 'coach-web/js', 'coach-embed'];
const FILES = ['sw.js', 'coach-web/sw.js'];
const LOOKBEHIND = /\(\?<[=!]/;

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'vendor' && e.name !== 'node_modules') walkFiles(p, out); }
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
function visit(node, fn) {
  if (!node || typeof node.type !== 'string') return;
  fn(node);
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (Array.isArray(v)) v.forEach(c => visit(c, fn));
    else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v, fn);
  }
}

export default function ({ test, assert, ROOT }) {
  const acorn = createRequire(path.join(ROOT, 'package.json'))('acorn');
  const files = [...DIRS.flatMap(d => walkFiles(path.join(ROOT, d))), ...FILES.map(f => path.join(ROOT, f))];
  const siteHtml = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const siteShared = new Set([...siteHtml.matchAll(/<script[^>]*\ssrc="\.\.\/([^"]+\.js)"/g)].map(m => path.join(ROOT, m[1])));
  const forSite = f => f.startsWith(path.join(ROOT, 'coach-web') + path.sep) || siteShared.has(f);
  const parse = src => {
    for (const sourceType of ['script', 'module']) {
      try { return acorn.parse(src, { ecmaVersion: 2022, sourceType, locations: true, allowHashBang: true }); }
      catch (e) { if (sourceType === 'module') throw e; }
    }
  };

  test('Safari 15 : syntaxe ES2022 au plus partout ; sans bloc static ni lookbehind dans ce que charge le site du coach', () => {
    assert.ok(files.length > 250, `seulement ${files.length} fichiers relus`);
    assert.ok(siteShared.size > 40 && siteShared.has(path.join(ROOT, 'js/core/util.js')), 'fichiers partagés du site mal relus');
    const errs = [];
    for (const f of files) {
      const rel = path.relative(ROOT, f);
      let ast;
      try { ast = parse(fs.readFileSync(f, 'utf8')); }
      catch (e) { errs.push(`${rel} : ${e.message} (syntaxe plus récente qu'ES2022)`); continue; }
      const strict = forSite(f);
      visit(ast, n => {
        const at = `${rel}:${n.loc.start.line}`;
        if ((n.type === 'NewExpression' || n.type === 'CallExpression') && n.callee.type === 'Identifier' && n.callee.name === 'RegExp') {
          const flags = n.arguments[1]?.type === 'Literal' ? String(n.arguments[1].value) : '';
          if (flags.includes('v')) errs.push(`${at} : drapeau v passé à RegExp() (Safari 17)`);
        }
        if (!strict) return;
        if (n.type === 'StaticBlock') errs.push(`${at} : bloc static { } de classe (Safari 16.4)`);
        if (n.type === 'Literal' && n.regex && LOOKBEHIND.test(n.regex.pattern)) errs.push(`${at} : lookbehind dans /${n.regex.pattern.slice(0, 60)}…/ (Safari 16.4 ; passer par reLookbehind)`);
        if ((n.type === 'NewExpression' || n.type === 'CallExpression') && n.callee.type === 'Identifier' && n.callee.name === 'RegExp') {
          const a = n.arguments[0];
          const text = a?.type === 'Literal' ? String(a.value) : a?.type === 'TemplateLiteral' ? a.quasis.map(q => q.value.cooked).join('') : '';
          if (LOOKBEHIND.test(text)) errs.push(`${at} : lookbehind passé à RegExp() (Safari 16.4 ; passer par reLookbehind)`);
        }
      });
    }
    assert.deepEqual(errs, []);
  });

  test('Safari 15 : reLookbehind garde le motif exact, et son repli sans lookbehind compile (vieux Safari)', () => {
    const util = fs.readFileSync(path.join(ROOT, 'js/core/util.js'), 'utf8');
    const strip = new Function(`${util.match(/^const RE_LOOKBEHIND = .*$/m)[0]}; return RE_LOOKBEHIND;`)();
    let calls = 0;
    for (const f of files) {
      visit(parse(fs.readFileSync(f, 'utf8')), n => {
        if (n.type !== 'CallExpression' || n.callee.name !== 'reLookbehind') return;
        const [a, fl] = n.arguments;
        assert.equal(a?.type, 'Literal', `${path.relative(ROOT, f)}:${n.loc.start.line} : motif de reLookbehind non littéral`);
        const flags = fl ? String(fl.value) : '';
        calls++;
        const simple = String(a.value).replace(strip, '');
        assert.ok(!LOOKBEHIND.test(simple), `${path.relative(ROOT, f)}:${n.loc.start.line} : lookbehind restant après repli : ${simple}`);
        assert.doesNotThrow(() => new RegExp(simple, flags), `${path.relative(ROOT, f)}:${n.loc.start.line} : repli qui ne compile pas`);
      });
    }
    assert.ok(calls >= 6, `seulement ${calls} appels de reLookbehind relevés`);
  });

  test('Safari 15 : le contrôle attrape bien un lookbehind et un bloc static (garde de l\'outil)', () => {
    const found = [];
    visit(acorn.parse('const r = /(?<=a)b/; class A { static { } }', { ecmaVersion: 2022, locations: true }), n => {
      if (n.type === 'StaticBlock') found.push('static');
      if (n.type === 'Literal' && n.regex && LOOKBEHIND.test(n.regex.pattern)) found.push('lookbehind');
    });
    assert.deepEqual(found.sort(), ['lookbehind', 'static']);
    assert.throws(() => acorn.parse('const r = /[\\p{L}--a]/v;', { ecmaVersion: 2022 }), 'acorn doit refuser le drapeau v en ES2022');
    const pbx = fs.readFileSync(path.join(ROOT, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
    const min = Math.min(...[...pbx.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([\d.]+);/g)].map(m => Number(m[1])));
    assert.ok(min >= 16.4, `app pour iOS ${min} : le lookbehind de js/ n'y est plus permis, durcir ce test`);
  });
}
