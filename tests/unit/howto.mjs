// « Comment faire » (js/data/exercise-howto.js) : une consigne par exercice de la bibliothèque, au bon format ;
// en anglais (js/core/lang/en/howto-1.js et howto-2.js), chaque entrée a sa traduction, même nombre de consignes
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// App réglée en anglais (Réglages › Langue : English), dans un contexte vm à part (comme exercise-names-en.mjs)
function loadEn() {
  const langFiles = l => fs.readdirSync(path.join(ROOT, 'js/core/lang', l)).filter(f => f.endsWith('.js')).sort().map(f => `js/core/lang/${l}/${f}`);
  const files = ['js/core/i18n.js', ...langFiles('fr'), ...langFiles('en'), 'js/core/util.js', 'js/data/muscles.js',
    'js/data/exercise-catalogue.js', 'js/data/exercise-names.js', 'js/data/exercise-howto.js'];
  const box = {
    console, Intl,
    navigator: { languages: ['en-US'], language: 'en-US' },
    localStorage: { getItem: k => (k === 'mdlf_lang' ? 'en' : null), setItem() {}, removeItem() {} },
    document: { documentElement: { dataset: {}, lang: 'fr', classList: { contains: () => false } } },
  };
  box.window = box;
  const c = vm.createContext(box);
  vm.runInContext('var data = { programmes: {}, history: [] };', c);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
  return code => { const v = vm.runInContext(code, c); return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; };
}

export default function ({ test, run, reset, assert }) {
  test('comment faire : chaque exercice de la bibliothèque a ses consignes', () => {
    reset();
    const missing = run('catalogueNames()').filter(n => !run(`exerciseHowTo(${JSON.stringify(n)})`));
    assert.equal(missing.length, 0, `sans consignes dans exercise-howto.js : ${missing.join(', ')}`);
    run('Object.keys(EXERCISE_HOWTO)').forEach(n =>
      assert.equal(run(`catalogueEntry(${JSON.stringify(n)})?.name`), n, `${n} : absent de la bibliothèque`));
    const progNames = run(`[...new Set(Object.values(PROGRAMMES).flatMap(p => Object.values(p.defaults).flatMap(l => l.map(([n]) => n))))]`);
    progNames.forEach(n => assert.ok(run(`exerciseHowTo(${JSON.stringify(n)})`), `${n} : pas de consignes`));
    assert.ok(run(`exerciseHowTo('Pull-ups')`), 'par alias');
    assert.equal(run(`exerciseHowTo('Mon exercice inventé')`), null);
  });

  test('comment faire : format des consignes (3 à 5 phrases courtes, erreur fréquente)', () => {
    reset();
    const isLine = s => typeof s === 'string' && s === s.trim() && s.length >= 8 && s.length <= 100
      && /^[A-ZÀ-Ý0-9]/.test(s) && !/[.!;:,]$/.test(s) && !/\s{2}/.test(s);
    run('Object.entries(EXERCISE_HOWTO)').forEach(([n, h]) => {
      assert.ok(Array.isArray(h) && h.length === 2 && Array.isArray(h[0]), `${n} : [consignes, erreur]`);
      const [cues, mistake] = h;
      assert.ok(cues.length >= 3 && cues.length <= 5, `${n} : ${cues.length} consignes`);
      [...cues, mistake].forEach(s => assert.ok(isLine(s), `${n} : « ${s} »`));
      assert.equal(new Set(cues).size, cues.length, `${n} : consigne en double`);
    });
    run('Object.keys(EXERCISE_MOVES)').forEach(n => assert.equal(run(`catalogueEntry(${JSON.stringify(n)})?.name`), n));
    assert.equal(run(`exerciseMove('Pompes')`), null, 'mannequin en bâtons retiré');
  });

  test('comment faire en anglais : chaque entrée traduite, même nombre de consignes, ni accent ni « »', () => {
    const en = loadEn();
    assert.equal(en('LANG'), 'en');
    const howto = en('EXERCISE_HOWTO');
    const keys = en('Object.keys(I18N.en).filter(k => k.startsWith("howto:")).map(k => k.slice(6))');
    assert.deepEqual(Object.keys(howto).filter(n => !keys.includes(n)), [], 'entrées sans traduction anglaise');
    assert.deepEqual(keys.filter(k => !(k in howto)), [], 'clés « howto: » qui ne désignent aucune entrée');
    const isLine = s => typeof s === 'string' && s === s.trim() && s.length >= 8 && s.length <= 100
      && /^[A-Z0-9]/.test(s) && !/[.!;:,]$/.test(s) && !/\s{2}/.test(s);
    keys.forEach(n => {
      const h = en(`I18N.en[${JSON.stringify('howto:' + n)}]`);
      assert.ok(Array.isArray(h) && h.length === 2 && Array.isArray(h[0]), `${n} : [consignes, erreur]`);
      const [cues, mistake] = h;
      assert.equal(cues.length, howto[n][0].length, `${n} : nombre de consignes différent du français`);
      assert.equal(new Set(cues).size, cues.length, `${n} : consigne en double`);
      [...cues, mistake].forEach(s => {
        assert.ok(isLine(s), `${n} : “${s}”`);
        assert.ok(!/[À-ÿ«»]/.test(s), `${n} : accent français ou « » dans “${s}”`);
      });
    });
    // exerciseHowTo lit l'anglais, par le nom de la fiche comme par un alias
    assert.equal(en('exerciseHowTo("Marche rapide").mistake'), 'Lengthening your stride instead of picking up the cadence');
    assert.equal(en('exerciseHowTo("Squat barre").cues.length'), 5);
    assert.equal(run('exerciseHowTo("Marche rapide").mistake'), howto['Marche rapide'][1], 'app des tests : en français');
  });
}
