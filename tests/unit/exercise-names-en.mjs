// ═══════════════════════════════════════════════════════════
//  Noms anglais des exercices et des muscles (docs/ANGLAIS.md, js/core/lang/en/exercices.js et */muscles.js) :
//  - chaque fiche de la bibliothèque a son nom anglais, aucune clé « ex: » sans fiche, aucun nom anglais en double ;
//  - exName : nom anglais en anglais (ancien nom renommé compris), le nom tel quel en français et pour un nom tapé ;
//  - le nom anglais retrouve sa fiche (catalogueEntry) et la trouve à la recherche, dans les deux langues ;
//  - muscles, matériel, prises et atlas en anglais ; les noms français de l'atlas reprennent BODY_PARTS mot pour mot.
//  L'app des autres tests est en français : l'anglais se teste dans un contexte vm à part (langue choisie : English).
// ═══════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, assert, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const langFiles = l => fs.readdirSync(path.join(ROOT, 'js/core/lang', l)).filter(f => f.endsWith('.js')).sort().map(f => `js/core/lang/${l}/${f}`);
  const FILES = ['js/core/i18n.js', ...langFiles('fr'), ...langFiles('en'), 'js/core/util.js', 'js/data/muscles.js',
    'js/data/exercise-catalogue.js', 'js/data/exercise-names.js', 'js/data/grips.js', 'js/data/body-parts.js', 'js/data/exercise-parts.js', 'js/data/atlas.js'];
  // Appareil réglé en anglais (Réglages › Langue : English)
  const load = lang => {
    const box = {
      console, Intl,
      navigator: { languages: ['en-US'], language: 'en-US' },
      localStorage: { getItem: k => (k === 'mdlf_lang' ? lang : null), setItem() {}, removeItem() {} },
      document: { documentElement: { dataset: {}, lang: 'fr', classList: { contains: () => false } } },
    };
    box.window = box;
    const c = vm.createContext(box);
    vm.runInContext('var data = { programmes: {}, history: [] };', c);
    for (const f of FILES) vm.runInContext(read(f), c, { filename: f });
    // Objets d'un autre contexte : recopiés, pour que deepEqual compare les valeurs et non les prototypes
    return code => { const v = vm.runInContext(code, c); return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; };
  };
  const en = load('en'), fr = load('fr');

  test('noms anglais : chaque fiche en a un, aucune clé sans fiche, aucun doublon, chacun retrouve sa fiche', () => {
    assert.equal(en('LANG'), 'en');
    const names = en('EXERCISE_CATALOGUE.map(e => e.name)');
    const keys = en('Object.keys(I18N.en).filter(k => k.startsWith("ex:")).map(k => k.slice(3))');
    assert.deepEqual(names.filter(n => !keys.includes(n)), [], 'fiches sans nom anglais');
    assert.deepEqual(keys.filter(k => !names.includes(k)), [], 'clés « ex: » qui ne désignent aucune fiche');
    const shown = names.map(n => en(`exName(${JSON.stringify(n)})`));
    const norm = shown.map(s => en(`normName(${JSON.stringify(s)})`));
    assert.deepEqual(shown.filter((s, i) => norm.indexOf(norm[i]) !== i), [], 'noms anglais en double');
    // Le nom anglais, et sa forme tapée en minuscules sans parenthèses, retrouvent la fiche (sans en déplacer aucune)
    for (const ctx of [en, fr]) {
      const lost = ctx(`EXERCISE_CATALOGUE.filter(e => { const n = I18N.en['ex:' + e.name];
        return catalogueEntry(n) !== e || catalogueEntry(n.toLowerCase().replace(/[()]/g, '')) !== e; }).map(e => e.name)`);
      assert.deepEqual(lost, [], 'nom anglais qui ne retrouve pas sa fiche');
      assert.deepEqual(ctx('EXERCISE_CATALOGUE.filter(e => catalogueEntry(e.name) !== e).map(e => e.name)'), [], 'fiche déplacée');
    }
    // Les alias déjà connus gardent leur fiche
    assert.equal(fr('catalogueEntry("bench press").name'), 'Développé couché barre');
    assert.equal(fr('catalogueEntry("Pull up").name'), 'Tractions pronation');
  });

  test('noms anglais : exName rend l\'anglais en anglais, le nom tel quel en français et pour un nom tapé', () => {
    assert.equal(en('exName("Développé couché barre")'), 'Bench Press (Barbell)');
    assert.equal(en('exName("developpe COUCHE  barre")'), 'Bench Press (Barbell)', 'accents, majuscules et espaces près');
    assert.equal(en('exName("Extension triceps poulie")'), 'Triceps Pushdown (Cable)', 'ancien nom (RENAMED_EXERCISES)');
    assert.equal(en('exName("Tractions pronation")'), 'Pull Up');
    assert.equal(en('exName("Haussements d\'épaules haltères")'), 'Shrug (Dumbbell)');
    assert.equal(en('exName("bench press")'), 'bench press', 'alias tapé : tel quel');
    assert.equal(en('exName("Mon exercice à moi")'), 'Mon exercice à moi', 'nom tapé : tel quel');
    assert.equal(en('exName("")'), '');
    assert.equal(en('exName(null)'), '');
    assert.equal(en('exName("Développé couché barre")'), 'Bench Press (Barbell)', 'mémorisé : même réponse');
    assert.equal(fr('exName("Développé couché barre")'), 'Développé couché barre');
    assert.equal(fr('exName("Extension triceps poulie")'), 'Extension triceps poulie', 'français : jamais réécrit');
    assert.equal(run('exName("Développé couché barre")'), 'Développé couché barre', 'app des tests : en français');
  });

  test('noms anglais : la recherche trouve la fiche par son nom anglais, dans les deux langues', () => {
    for (const ctx of [en, fr]) {
      assert.ok(ctx('exerciseMatches("Développé couché barre", "Bench Press (Barbell)")'));
      assert.ok(ctx('exerciseMatches("Tirage vertical prise large", "lat pulldown cable")'));
      assert.ok(ctx('exerciseMatches("Haussements d\'épaules haltères", "shrug dumbbell")'));
      assert.ok(!ctx('exerciseMatches("Squat barre", "bench press")'));
    }
    assert.equal(en('exerciseMatchScore("Développé couché barre", "bench")'), 3, 'anglais : le nom affiché commence par la recherche');
    assert.ok(en('exerciseMatches("Développé couché barre", "chest")'), 'anglais : mot de muscle anglais');
    assert.ok(fr('exerciseMatches("Développé couché barre", "pectoraux")'), 'français : mots de muscle inchangés');
  });

  test('noms anglais : muscles, groupes, matériel, prises et atlas en anglais ; atlas français = BODY_PARTS', () => {
    assert.equal(en('MUSCLES.map(m => m.label).join(", ")'),
      'Chest, Front Delts, Side Delts, Rear Delts, Traps, Lats, Lower Back, Biceps, Brachialis, Triceps, Forearms, Abs, Obliques, Glutes, Quads, Hamstrings, Adductors, Calves');
    assert.equal(fr('muscleLabel("hamstrings")'), 'Ischio-jambiers');
    assert.equal(en('musclesLine({ primary: ["front_delts", "side_delts", "triceps"] })'), 'Shoulders · Triceps');
    assert.equal(en('MUSCLE_GROUPS.map(g => g.label).join(", ")'), 'Chest, Back, Shoulders, Arms, Abs, Legs');
    assert.equal(en('EQUIPMENT.map(q => q.label).join(", ")'), 'Bodyweight, Dumbbells & Bench, Pull-up Bar & Dips, Bands, Kettlebell, Cardio, Gym');
    assert.equal(en('deepMuscleLabel("transverse", true)'), 'Transverse Abdominis (deep)');
    assert.equal(en('gripText({ hand: "neutre", width: "serree", tool: "triangle" })'), 'Close neutral grip · Triangle Handle');
    assert.equal(fr('gripText({ hand: "neutre", width: "serree", tool: "triangle" })'), 'Prise serrée neutre · Triangle');
    assert.equal(en('gripText({ hand: "supination" })'), 'Underhand grip');
    assert.equal(en('atlasRole(2) + " / " + atlasRole(1) + " / " + atlasRole(0)'), 'Primary muscle / Secondary muscle / Not worked by this exercise');
    assert.equal(en('atlasPartTitle("teres_minor")'), 'Rotator Cuff, teres minor');
    assert.equal(fr('atlasPartTitle("teres_minor")'), 'Coiffe des rotateurs, petit rond');
    assert.equal(en('atlasDetailList(["vastus_lateralis", "vastus_medialis"])'), 'vastus lateralis and medialis');
    assert.equal(en('atlasDetailList(["triceps_long", "triceps_lateral"])'), 'long and lateral heads');
    assert.equal(fr('atlasDetailList(["vastus_lateralis", "vastus_medialis"])'), 'vastes latéral et médial');
    // Chaque sous-muscle a son nom anglais ; le français de l'atlas reprend BODY_PARTS (fichier généré) mot pour mot
    assert.deepEqual(en('BODY_PARTS.parts.filter(p => atlasPart(p.id).name === p.name && !/^[A-Z][a-z]+$/.test(p.name)).map(p => p.id)'), [], 'sous-muscles sans anglais');
    assert.deepEqual(fr('BODY_PARTS.parts.filter(p => atlasPart(p.id).name !== p.name).map(p => p.id)'), []);
    assert.deepEqual(fr('BODY_PARTS.parts.filter(p => I18N.fr[atlasKey("part", p.id)] === undefined).map(p => p.id)'), [], 'clé manquante');
  });
}
