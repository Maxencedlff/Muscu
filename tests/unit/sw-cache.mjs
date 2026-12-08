// Service workers : liste ASSETS et nom du cache (scripts bugs SB-224, SB-225).
//
// Pourquoi : trois fusions (27/11, 01/12, 07/12) ont cassé ASSETS (ligne en double, keyboard.js ou
// sync-programmes.js perdus : l'installation échoue et l'app reste sur l'ancien code), et du code nouveau a été
// publié sous l'ancien nom de cache (PWA installées gardées sur l'ancien code ; branche au même CACHE que main).
// Sans navigateur, on exige :
//   1. sw.js : ASSETS sans doublon, chaque fichier existant, et les js/css d'ASSETS = exactement ceux d'index.html ;
//   2. le nom du cache change dès qu'un fichier mis en cache change : comparé à origin/main (une branche qui touche
//      un fichier en cache doit changer CACHE, et ne pas prendre le même nom que main avec un autre contenu), et sur
//      main au commit précédent. Même règle pour coach-web/sw.js (OFFLINE et ses FILES).
// La règle 2 ne joue qu'en CI (variable CI) ou avec SB_CACHE=1 : en local, un fichier en cours d'écriture ne doit pas
// faire échouer chaque essai ; elle a besoin de l'historique git (fetch-depth: 0 dans tests.yml).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SW = [
  // sw : fichier, nom de la constante du cache, nom de la liste, page qui charge les scripts, préfixe des chemins
  { sw: 'sw.js', cacheVar: 'CACHE', listVar: 'ASSETS', html: 'index.html', base: '' },
  { sw: 'coach-web/sw.js', cacheVar: 'OFFLINE', listVar: 'FILES', html: null, base: 'coach-web/' },
];

const noComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
function parse(src, { cacheVar, listVar }) {
  const s = noComments(src);
  const cache = s.match(new RegExp(`const ${cacheVar}\\s*=\\s*'([^']+)'`))?.[1];
  const start = s.indexOf(`const ${listVar}`);
  const list = start < 0 ? [] : [...s.slice(start, s.indexOf('];', start)).matchAll(/'([^']+)'/g)].map(m => m[1]);
  return { cache, list };
}
const git = (ROOT, ...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

export default function ({ test, assert, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

  test('sw.js : ASSETS sans doublon, fichiers existants, js et css = exactement ceux d\'index.html (SB-225)', () => {
    const { cache, list } = parse(read('sw.js'), SW[0]);
    assert.match(cache || '', /^ppl-v\d+$/, 'CACHE introuvable dans sw.js');
    assert.ok(list.length > 200, `ASSETS mal relu (${list.length} entrées)`);
    assert.deepEqual(list.filter((x, i) => list.indexOf(x) !== i), [], 'ASSETS : entrées en double');
    assert.deepEqual(list.filter(a => a !== '/' && !fs.existsSync(path.join(ROOT, a))), [], 'ASSETS : fichiers absents du dépôt');
    const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
    const loaded = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^"]+\.(?:js|css))"/g)].map(m => '/' + m[1].replace(/^\.?\//, ''));
    assert.deepEqual(loaded.filter(r => !list.includes(r)), [], 'index.html charge des fichiers absents d\'ASSETS (hors ligne : écran blanc)');
    assert.deepEqual(list.filter(a => /\.(js|css)$/.test(a) && !loaded.includes(a)), [], 'ASSETS garde des js/css qu\'index.html ne charge plus');
    const { list: files } = parse(read('coach-web/sw.js'), SW[1]);
    assert.deepEqual(files.filter(f => !fs.existsSync(path.join(ROOT, 'coach-web', f))), [], 'coach-web/sw.js : FILES absents');
  });

  test('sw.js : le nom du cache change quand un fichier en cache change (contre main et le commit précédent, SB-224)', () => {
    if (!process.env.CI && process.env.SB_CACHE !== '1') return;
    let head, main;
    try { head = git(ROOT, 'rev-parse', 'HEAD'); main = git(ROOT, 'rev-parse', 'origin/main'); }
    catch { assert.fail('historique git ou origin/main absent : tests.yml doit garder fetch-depth: 0'); }
    const errs = [];
    for (const conf of SW) {
      const now = parse(read(conf.sw), conf);
      const files = [conf.sw, ...now.list.filter(a => a !== '/').map(a => conf.base + a.replace(/^\//, ''))]
        .filter(f => fs.existsSync(path.join(ROOT, f)));
      // Base : main ; sur main lui-même, ses parents. Un commit de fusion poussé en avance rapide a pour 1er parent la
      // branche (déjà au nouveau nom) et pour autre parent l'ancien main : il suffit que le nom diffère d'UN parent dont
      // les fichiers ont changé (le main publié), sinon chaque fusion d'une branche à jour échouerait (faux positif du 08/12).
      // Sur la CI d'un envoi sur main, l'état publié avant l'envoi (github.event.before) est la vraie base.
      const before0 = process.env.PPL_BASE_SHA;
      const okBefore = before0 && !/^0+$/.test(before0) && (() => { try { git(ROOT, 'cat-file', '-e', `${before0}^{commit}`); return true; } catch { return false; } })();
      const parents = head === main ? (okBefore ? [before0] : git(ROOT, 'rev-list', '--parents', '-n', '1', head).split(' ').slice(1)) : ['origin/main'];
      const errsHere = [];
      let okParent = false;
      for (const base of parents) {
        let before;
        try { before = parse(git(ROOT, 'show', `${base}:${conf.sw}`), conf); } catch { continue; }
        const changed = git(ROOT, 'diff', '--name-only', base, '--', ...files).split('\n').filter(Boolean)
          .filter(f => f !== conf.sw || JSON.stringify(parse(read(f), conf).list) !== JSON.stringify(before.list));
        if (changed.length && now.cache === before.cache)
          errsHere.push(`${conf.sw} : ${conf.cacheVar} = '${now.cache}' comme ${base}, mais ${changed.length} fichier(s) en cache changé(s) : ${changed.slice(0, 5).join(', ')}`);
        else okParent = true;
      }
      if (!okParent) errs.push(...errsHere);
    }
    assert.deepEqual(errs, []);
  });
}
