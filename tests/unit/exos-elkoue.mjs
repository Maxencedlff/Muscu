// ═══════════════════════════════════════════════════════════
//  Fiches demandées par le coach Elkoue (04/12/2026) : « Développé convergent » et « Sissy squat » ajoutés à la
//  bibliothèque, « Butterfly » déjà alias de Pec deck. Chaque fiche a tout ce que la bibliothèque exige (muscles,
//  sous-muscles et sources, consignes, matériel, progression, part du poids du corps, prise, alias d'import, liste
//  de l'import par IA), et la recherche de l'app comme celle du site coach trouve les trois noms en premier.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, reset, assert, ROOT }) {
  const J = v => JSON.stringify(v);
  const NEW = ['Développé convergent', 'Sissy squat'];

  test('Elkoue : les deux fiches dans la bibliothèque, muscles, matériel, sous-muscles sourcés, consignes', () => {
    reset();
    const e = n => JSON.parse(run(`JSON.stringify((e => e && { name: e.name, p: [...e.primary], s: [...e.secondary], equip: e.equip })(catalogueEntry(${J(n)})))`));
    assert.deepEqual(e('Développé convergent'), { name: 'Développé convergent', p: ['chest'], s: ['front_delts', 'triceps'], equip: 'salle' });
    assert.deepEqual(e('Sissy squat'), { name: 'Sissy squat', p: ['quads'], s: [], equip: 'aucun' });
    for (const n of NEW) {
      const parts = run(`EXERCISE_PARTS[${J(n)}]`);
      assert.ok(parts && Object.keys(parts.p).length && parts.src.length, `${n} : sous-muscles et sources`);
      parts.src.forEach(i => assert.ok(run(`EXERCISE_PART_SOURCES[${i}]`), `${n} : source ${i}`));
      const h = run(`exerciseHowTo(${J(n)})`);
      assert.ok(h, `${n} : Comment faire`);
    }
    // Droit fémoral plein au sissy squat (genou fléchi, hanche tendue : muscle bi-articulaire étiré)
    assert.equal(run(`EXERCISE_PARTS['Sissy squat'].p.rectus_femoris`), 2);
  });

  test('Elkoue : alias, progressions, poids du corps, prise', () => {
    reset();
    const own = n => run(`catalogueEntry(${J(n)})?.name ?? null`);
    for (const a of ['développé convergent machine', 'Converging chest press', 'Iso-lateral chest press', 'iso-lateral chest press machine', 'hammer strength bench'])
      assert.equal(own(a), 'Développé convergent', a);
    assert.equal(own('Sissy squat machine'), 'Sissy squat');
    assert.equal(own('sissy squats'), 'Sissy squat', 'pluriel');
    assert.equal(own('Butterfly'), 'Pec deck');
    assert.equal(run(`catalogueAliasOf('Butterfly')`), 'Pec deck', '« = Pec deck » sous le nom');
    assert.equal(own('chest press'), 'Développé couché machine', 'alias existant gardé');
    assert.deepEqual(JSON.parse(run(`JSON.stringify(progressionOf('Développé convergent'))`)), { easier: 'Développé couché machine', harder: 'Développé couché haltères' });
    assert.deepEqual(JSON.parse(run(`JSON.stringify(progressionOf('Sissy squat'))`)), { easier: 'Squat poids du corps', harder: 'Pistol squat assisté' });
    assert.equal(run(`bodyShare({ name: 'Sissy squat' })`), 0.88);
    assert.equal(run(`bodyShare({ name: 'Développé convergent' })`), 0, 'machine : charge seule');
    assert.equal(run(`measureOf({ name: 'Sissy squat' })`), 'reps');
    // Machine convergente : poignées fixes (pas de largeur), pronation ou neutre ; sissy squat sans prise
    assert.deepEqual(JSON.parse(run(`JSON.stringify(gripOptionsFor({ name: 'Développé convergent' }))`)), { family: 'press', hand: ['pronation', 'neutre'] });
    assert.equal(run(`gripOptionsFor({ name: 'Sissy squat' })`), null);
  });

  test('Elkoue : recherche de l\'app, les trois noms trouvent leur fiche en premier', () => {
    reset();
    const first = q => run(`exerciseLibrary().map(n => ({ n, s: exerciseMatchScore(n, ${J(q)}) })).filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s || a.n.localeCompare(b.n, 'fr'))[0]?.n`);
    assert.equal(first('Butterfly'), 'Pec deck');
    assert.equal(first('Développé convergent'), 'Développé convergent');
    assert.equal(first('Sissy squat'), 'Sissy squat');
    assert.equal(first('sissy'), 'Sissy squat');
  });

  test('Elkoue : import Hevy / Strong et liste de l\'import par IA', () => {
    reset();
    assert.equal(run(`matchImportedExercise('Iso-Lateral Chest Press (Machine)')`), 'Développé convergent');
    assert.equal(run(`matchImportedExercise('Chest Press (Machine)')`), 'Développé couché machine');
    assert.equal(run(`matchImportedExercise('Sissy Squat (Weighted)')`), 'Sissy squat');
    const lib = fs.readFileSync(path.join(ROOT, 'supabase/functions/plan-import-ai/library.js'), 'utf8');
    for (const n of NEW) assert.ok(lib.includes(`[${J(n)},`), `${n} dans library.js`);
  });

  test('Elkoue : site coach, « Ajouter un exercice » trouve la fiche par son nom ou un alias', () => {
    const html = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8');
    const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => path.normalize(path.join('coach-web', m[1])));
    const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, atob, btoa, TextEncoder, TextDecoder, crypto: globalThis.crypto,
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      navigator: {}, addEventListener() {}, document: { querySelector: () => null, getElementById: () => null, addEventListener() {} } };
    sandbox.window = sandbox;
    const ctx = vm.createContext(sandbox);
    for (const f of files.filter(f => !f.endsWith('main.js'))) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    const desk = code => JSON.parse(JSON.stringify(vm.runInContext(code, ctx)));
    assert.equal(desk(`deskPgSuggest('Butterfly')[0]`), 'Pec deck');
    assert.equal(desk(`deskPgAliasOf('Butterfly')`), 'Pec deck');
    assert.equal(desk(`deskPgSuggest('Développé convergent')[0]`), 'Développé convergent');
    assert.equal(desk(`deskPgAliasOf('Développé convergent')`), '', 'nom de la fiche : pas de mention');
    assert.equal(desk(`deskPgSuggest('Sissy squat')[0]`), 'Sissy squat');
    assert.equal(desk(`deskPgSuggest('chest press')[0]`), 'Développé couché machine', 'ordre de la bibliothèque à égalité');
    assert.equal(desk(`deskPgSuggest('squat').length`), 8, 'liste bornée');
    assert.deepEqual(desk(`deskPgSuggest('   ')`), []);
    assert.ok(!html.includes('<datalist'), 'plus de datalist (noms seuls, sans alias)');
  });
}
