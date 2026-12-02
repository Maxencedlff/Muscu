// ═══════════════════════════════════════════════════════════
//  Chiffres du moteur d'import de programme sur le corpus (docs/IMPORT_PROGRAMME.md, « Mesure »)
//  node tools/plan-corpus/mesure.mjs            tableau par catégorie
//  node tools/plan-corpus/mesure.mjs --erreurs  plus le détail des lignes fausses
//  node tools/plan-corpus/mesure.mjs --json     résultat complet en JSON
//  Les seuils (90 % propre, 75 % libre et photo) sont vérifiés par tests/unit/plan-import.mjs.
//  ATTENTION : photo, photo-tableau et dictee sont des chiffres de LABORATOIRE (bruit de photo simulé par
//  tests/unit/plan-corpus-lib.mjs, dictées écrites à la main), pas de vraies photos ni de vraie voix. Les cas réels,
//  lus sur un iPhone, se mesurent avec tools/plan-corpus/reels.mjs (tests/fixtures/plans/reels/README.md).
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCorpus, measure } from '../../tests/unit/plan-corpus-lib.mjs';

// Catégories mesurées sur des entrées simulées : marquées « labo » dans le tableau
export const PLAN_LAB_KINDS = ['dictee', 'photo', 'photo-tableau'];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Seuls les scripts dont le moteur a besoin, dans l'ordre de index.html
export const PLAN_ENGINE_SCRIPTS = ['js/core/i18n.js', 'js/core/lang/fr/commun.js', 'js/core/lang/fr/compte.js', 'js/core/lang/fr/accueil.js', 'js/core/lang/fr/reglages.js', 'js/core/lang/fr/seance.js', 'js/core/lang/fr/bilan.js', 'js/core/lang/fr/programmes.js', 'js/core/lang/fr/bibliotheque.js', 'js/core/lang/fr/muscles.js', 'js/core/lang/fr/progres.js', 'js/core/lang/fr/donnees.js', 'js/core/lang/fr/ecrans.js', 'js/core/lang/fr/nutrition.js', 'js/core/lang/fr/diete.js', 'js/core/lang/fr/defis.js', 'js/core/lang/fr/recaps.js', 'js/core/lang/fr/guide.js', 'js/core/lang/fr/generateur.js', 'js/core/lang/fr/abonnement.js', 'js/core/lang/fr/social.js', 'js/core/lang/fr/coach.js', 'js/core/lang/fr/bilans.js', 'js/core/lang/fr/photos.js', 'js/core/lang/fr/suivi.js', 'js/core/lang/fr/site.js', 'js/core/lang/fr/sitediete.js', 'js/core/lang/fr/import.js', 'js/core/lang/fr/divers.js', 'js/core/lang/fr/restes.js', 'js/core/lang/fr/restes2.js', 'js/core/lang/fr/siterestes.js', 'js/core/lang/en/commun.js', 'js/core/lang/en/compte.js', 'js/core/lang/en/accueil.js', 'js/core/lang/en/reglages.js', 'js/core/lang/en/seance.js', 'js/core/lang/en/bilan.js', 'js/core/lang/en/programmes.js', 'js/core/lang/en/bibliotheque.js', 'js/core/lang/en/muscles.js', 'js/core/lang/en/progres.js', 'js/core/lang/en/donnees.js', 'js/core/lang/en/ecrans.js', 'js/core/lang/en/nutrition.js', 'js/core/lang/en/diete.js', 'js/core/lang/en/defis.js', 'js/core/lang/en/recaps.js', 'js/core/lang/en/guide.js', 'js/core/lang/en/generateur.js', 'js/core/lang/en/abonnement.js', 'js/core/lang/en/social.js', 'js/core/lang/en/coach.js', 'js/core/lang/en/bilans.js', 'js/core/lang/en/photos.js', 'js/core/lang/en/suivi.js', 'js/core/lang/en/site.js', 'js/core/lang/en/sitediete.js', 'js/core/lang/en/import.js', 'js/core/lang/en/divers.js', 'js/core/lang/en/restes.js', 'js/core/lang/en/restes2.js', 'js/core/lang/en/siterestes.js', 'js/core/lang/en/howto-1.js', 'js/core/lang/en/howto-2.js', 'js/core/lang/en/exercices.js', 'js/core/util.js', 'js/data/tempo.js', 'js/data/warmup.js', 'js/data/intensif.js', 'js/data/muscles.js',
  'js/data/exercise-catalogue.js', 'js/data/exercise-names.js', 'js/data/import-csv.js', 'js/data/plan-grammar.js', 'js/data/plan-phonetic.js', 'js/data/plan-match.js', 'js/data/plan-table.js', 'js/data/plan-blocks.js',
  'js/data/plan-parser.js', 'js/data/plan-aliases.js'];

export function planEngine() {
  const ctx = vm.createContext({ console, window: {}, document: { querySelector: () => null, getElementById: () => null }, navigator: {}, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of PLAN_ENGINE_SCRIPTS) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx;
}
export const engineParse = ctx => input => ctx.planParse(input.boxes ? ctx.planTextFromBoxes(input.boxes) : input.text);

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const ctx = planEngine();
  const corpus = loadCorpus(ROOT);
  const r = measure(corpus, engineParse(ctx));
  if (process.argv.includes('--json')) { console.log(JSON.stringify({ ...r, laboratoire: PLAN_LAB_KINDS }, null, 1)); process.exit(0); }
  const pct = v => `${(v * 100).toFixed(1).replace('.', ',')} %`;
  console.log(`Corpus : ${corpus.length} plans, ${r.details.length} cas mesurés\n`);
  console.log('Catégorie             Plans  Lignes  Justes   Exercice  Prescription  En trop  Séances justes');
  const order = ['propre', 'tableau', 'libre', 'dictee', 'photo', 'photo-tableau'];
  let tot = { plans: 0, lines: 0, ok: 0, extra: 0, exOk: 0, prOk: 0 };
  for (const k of order.filter(k => r.by[k])) {
    const b = r.by[k];
    Object.keys(tot).forEach(x => { tot[x] += b[x]; });
    console.log(`${(PLAN_LAB_KINDS.includes(k) ? `${k} (labo)` : k).padEnd(21)} ${String(b.plans).padStart(5)}  ${String(b.lines).padStart(6)}  ${pct(b.lineRate).padStart(7)}  ${pct(b.exRate).padStart(8)}  ${pct(b.prRate).padStart(12)}  ${String(b.extra).padStart(7)}  ${b.sessionsOk}/${b.plans}`);
  }
  console.log(`${'total'.padEnd(21)} ${String(tot.plans).padStart(5)}  ${String(tot.lines).padStart(6)}  ${pct(tot.ok / (tot.lines + tot.extra)).padStart(7)}  ${pct(tot.exOk / tot.lines).padStart(8)}  ${pct(tot.prOk / tot.lines).padStart(12)}  ${String(tot.extra).padStart(7)}`);
  console.log('\n(labo) : chiffres de laboratoire. Photo = bruit de lecture simulé sur le texte du corpus, dictée = texte écrit à la main ;');
  console.log('ni vraie photo lue par Apple Vision, ni vraie voix. Cas réels : node tools/plan-corpus/reels.mjs');
  if (process.argv.includes('--erreurs')) {
    for (const d of r.details.filter(x => x.errors.length)) {
      console.log(`\n${d.id} [${d.kind}] ${d.ok}/${d.lines}${d.extra ? `, ${d.extra} en trop` : ''}${d.sessionsExp !== d.sessionsGot ? `, séances ${d.sessionsGot} au lieu de ${d.sessionsExp}` : ''}`);
      d.errors.forEach(e => console.log(`  ${String(e.line).slice(0, 60).padEnd(60)}  ${e.why.join(' ; ')}`));
    }
  }
}
