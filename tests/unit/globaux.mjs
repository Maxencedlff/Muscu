// Noms globaux déclarés deux fois (scripts bugs SB-421), là où tools/archi/check.mjs ne regarde pas.
//
// Pourquoi : les scripts de l'app sont des scripts classiques qui partagent la portée globale. Après une fusion
// (COACH_PAGE 16/04, icône video 31/10, 17/11, 30/11), un même nom déclaré deux fois :
//   - avec let, const ou class : SyntaxError, le SECOND fichier entier ne se charge pas (écran vide) ;
//   - avec function ou var : le dernier écrase l'autre sans rien dire.
// L'architecture (regleCollisions) attrape un nom déclaré par deux fichiers DIFFÉRENTS d'une page. Ici, en plus :
//   1. un nom déclaré deux fois au premier niveau dans le MÊME fichier (fonction recopiée par la fusion) ;
//   2. un même <script> ou <link> chargé deux fois par une page (ligne doublée par la fusion : tous ses let/const
//      redéclarés).
import fs from 'node:fs';
import path from 'node:path';
import { chargerOutils, analyserFichier } from '../../tools/archi/analyse.mjs';
import { PAGES, DOSSIERS_JS, scriptsDeLaPage } from '../../tools/archi/check.mjs';

function jsFiles(root, dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) jsFiles(root, p, out);
    else if (p.endsWith('.js')) out.push(path.relative(root, p).split(path.sep).join('/'));
  }
  return out;
}

export default function ({ test, assert, ROOT }) {
  test('globaux : aucun nom déclaré deux fois au premier niveau d\'un même fichier (js/, coach-web/js/)', () => {
    const outils = chargerOutils(path.join(ROOT, 'node_modules'));
    const errs = [];
    let n = 0;
    for (const f of DOSSIERS_JS.flatMap(d => jsFiles(ROOT, path.join(ROOT, d)))) {
      const { decls } = analyserFichier(fs.readFileSync(path.join(ROOT, f), 'utf8'), outils);
      n++;
      const seen = new Map();
      for (const d of decls) {
        if (seen.has(d.nom)) errs.push(`${f}:${d.ligne} : ${d.nom} déjà déclaré ligne ${seen.get(d.nom)}`);
        else seen.set(d.nom, d.ligne);
      }
    }
    assert.ok(n > 250, `seulement ${n} fichiers relus`);
    assert.deepEqual(errs, []);
  });

  test('globaux : chaque page charge chaque script et chaque feuille de style une seule fois', () => {
    const errs = [];
    for (const page of PAGES) {
      const html = fs.readFileSync(path.join(ROOT, page), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      const scripts = scriptsDeLaPage(page, html);
      const css = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)].map(m => m[1]);
      for (const list of [scripts, css]) for (const [i, s] of list.entries()) if (list.indexOf(s) !== i) errs.push(`${page} : ${s} chargé deux fois`);
    }
    assert.deepEqual(errs, []);
  });
}
