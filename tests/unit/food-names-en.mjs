// ═══════════════════════════════════════════════════════════
//  Noms anglais des aliments (Ciqual 2025, colonne en de data/foods.json, docs/NUTRITION_V1.md « Noms anglais ») :
//  - chaque aliment de la base a son nom anglais Ciqual, chaque alias aussi ;
//  - foodName : nom anglais en anglais, nom d'origine (Œ compris) en français et pour un nom tapé ;
//  - la recherche trouve les mots anglais en anglais, sans changer la recherche française ;
//  - les plans gardent le nom français enregistré.
//  L'app des autres tests est en français : l'anglais se teste dans un contexte vm à part (langue choisie : English).
// ═══════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, assert, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const langFiles = l => fs.readdirSync(path.join(ROOT, 'js/core/lang', l)).filter(f => f.endsWith('.js')).sort().map(f => `js/core/lang/${l}/${f}`);
  const FILES = ['js/core/i18n.js', ...langFiles('fr'), ...langFiles('en'), 'js/core/util.js',
    'js/data/food-portions.js', 'js/data/nutrition.js', 'js/data/food-swap.js'];
  const foods = JSON.parse(read('data/foods.json'));
  const load = lang => {
    const box = {
      console, Intl,
      navigator: { languages: ['en-US'], language: 'en-US' },
      localStorage: { getItem: k => (k === 'mdlf_lang' ? lang : null), setItem() {}, removeItem() {} },
      document: { documentElement: { dataset: {}, lang: 'fr', classList: { contains: () => false } } },
    };
    box.window = box;
    const c = vm.createContext(box);
    vm.runInContext('var data = {};', c);
    for (const f of FILES) vm.runInContext(read(f), c, { filename: f });
    c.__foods = foods;
    vm.runInContext('setFoodDb(__foods)', c);
    return code => { const v = vm.runInContext(code, c); return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; };
  };
  const en = load('en'), fr = load('fr');
  const J = JSON.stringify;
  const RIZ_CUIT = 9104, OEUF_DUR = 22010;

  test('aliments en anglais : chaque aliment et chaque alias a son nom anglais Ciqual', () => {
    const i = foods.cols.indexOf('en');
    assert.equal(i, 11, 'nom anglais en 12e colonne');
    assert.deepEqual(foods.foods.filter(r => typeof r[i] !== 'string' || !r[i].trim()).map(r => r[0]), [], 'aliments sans nom anglais');
    assert.deepEqual(foods.alias.filter(a => typeof a[2] !== 'string' || !a[2].trim()).map(a => a[0]), [], 'alias sans nom anglais');
    assert.equal(en(`foodDb.byCode.get(${RIZ_CUIT}).en`), 'Rice, white, cooked, no added salt');
    assert.equal(en('foodDb.enByName.size'), foods.foods.length + foods.alias.length);
  });

  test('aliments en anglais : foodName affiche l\'anglais en anglais, rien ne change en français', () => {
    assert.equal(en('foodName("Oeuf dur")'), 'Egg, hard-boiled');
    assert.equal(fr('foodName("Oeuf dur")'), 'Œuf dur', 'français : Œ comme avant');
    assert.equal(en('foodName("Crème de riz")'), 'Cream of rice', 'alias : son propre nom anglais');
    assert.equal(en('foodName("Farine de riz")'), 'Rice flour', 'aliment Ciqual de l\'alias (« Valeurs Ciqual : … »)');
    assert.equal(fr('foodName("Crème de riz")'), 'Crème de riz');
    assert.equal(en('foodName("Mon shaker maison")'), 'Mon shaker maison', 'nom tapé : tel quel');
    assert.equal(en('foodName("Oeufs brouillés de mamie")'), 'Œufs brouillés de mamie', 'nom tapé : Œ comme en français');
    // Base pas encore chargée : le nom d'origine (les plans restent lisibles)
    assert.equal(en('(() => { const db = foodDb; foodDb = null; const n = foodName("Oeuf dur"); foodDb = db; return n; })()'), 'Œuf dur');
  });

  test('aliments en anglais : le plan garde le nom français enregistré', () => {
    const it = en(`foodToItem(foodDb.byCode.get(${OEUF_DUR}), 50)`);
    assert.equal(it.name, 'Oeuf dur');
    assert.equal(en('foodToItem(foodDb.foods.find(f => f.name === "Crème de riz"), 40).of'), 'Farine de riz');
  });

  test('aliments en anglais : étiquette cru / cuit retirée du nom anglais', () => {
    assert.equal(en('foodNameBesideTag("Riz blanc, cuit, sans sel ajouté", "cuit")'), 'Rice, white, no added salt');
    assert.equal(fr('foodNameBesideTag("Riz blanc, cuit, sans sel ajouté", "cuit")'), 'Riz blanc, sans sel ajouté');
    const raw = en('foodDb.foods.find(f => !f.alias && /, raw$/.test(f.en) && foodCookTag(f) === "cru")');
    assert.ok(raw, 'un aliment cru de la base');
    assert.equal(en(`foodNameBesideTag(${J(raw.name)}, "cru")`), raw.en.replace(/, raw$/, ''));
  });

  test('aliments en anglais : la recherche trouve les mots anglais en anglais, la française ne change pas', () => {
    const first = (ctx, q) => ctx(`searchFoods(${J(q)}, { limit: 5 }).map(x => x.food.name)`);
    assert.ok(first(en, 'white rice cooked').includes('Riz blanc, cuit, sans sel ajouté'), 'white rice cooked');
    assert.ok(first(en, 'chicken breast').some(n => /^(Blanc|Filet) de poulet|^Poulet, filet/.test(n)), 'chicken breast');
    assert.ok(first(en, 'olive oil').includes('Huile d\'olive vierge extra'), 'olive oil');
    assert.ok(first(en, 'oats').includes('Flocons d\'avoine'), 'pluriel tapé, singulier de Ciqual : « oats » trouve « Oat flakes »');
    assert.ok(first(en, 'potatoes').includes('Pomme de terre, bouillie/cuite à l\'eau'), '« potatoes » trouve « Potato, boiled… »');
    assert.ok(first(en, 'riz blanc').includes('Riz blanc, cuit, sans sel ajouté'), 'mots français : trouvés aussi en anglais');
    assert.deepEqual(first(fr, 'chicken'), [], 'français : le nom anglais n\'est pas cherché');
    assert.equal(en('foodSearchExact("olive oil", searchFoods("olive oil"))'), true);
    assert.equal(fr('foodSearchExact("olive oil", searchFoods("olive oil"))'), false);
  });
}
