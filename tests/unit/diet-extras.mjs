// ═══════════════════════════════════════════════════════════
//  Plan diète, ajouts de l'audit coach du 04/12/2026 (js/data/diet-extras.js, js/desk/diet-edit-model.js) : compléments,
//  aliments au choix à kcal égales, heure du repas, objectifs en g/kg, liste collée, recherche des noms courants.
//  Contexte de la page du coach (scripts de coach-web/index.html, main.js excepté) sur la vraie base Ciqual.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, assert, ROOT }) {
  const html = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => path.normalize(path.join('coach-web', m[1])));
  const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, atob, btoa, TextEncoder, TextDecoder, crypto: globalThis.crypto,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}, addEventListener() {}, document: { querySelector: () => null, getElementById: () => null, addEventListener() {} } };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of files.filter(f => !f.endsWith('main.js'))) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const run = code => vm.runInContext(code, ctx);
  const J = o => JSON.stringify(o);
  const eq = (a, b, msg) => assert.equal(J(a), J(b), msg);
  ctx.__foods = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/foods.json'), 'utf8'));
  run('setFoodDb(__foods)');
  const rice = () => run(`foodToItem(foodDb.byCode.get(9104), 150)`);   // Riz blanc, cuit : 150 g

  test('diète (ajouts) : heure du repas lue et remise en forme, rien sinon', () => {
    eq(['7:30', '07h30', '7', '12 h', '23:59', '24:00', '7:60', 'midi', '', null].map(v => run(`cleanDietTime(${J(v)})`)),
      ['07:30', '07:30', '07:00', '12:00', '23:59', null, null, null, null, null]);
    assert.equal(run(`dietTimeText('07:30')`), '7 h 30');
    assert.equal(run(`dietTimeText('12:00')`), '12 h');
    const m = run(`cleanDietMeal({ id: 'm1', name: 'Déjeuner', time: '12h30', items: [] })`);
    assert.equal(m.time, '12:30');
    assert.equal(run(`cleanDietMeal({ id: 'm1', name: 'Déjeuner', time: 'n importe', items: [] })`).time, undefined);
  });

  test('diète (ajouts) : compléments nettoyés (nom obligatoire, doublons écartés, 12 au plus, textes bornés)', () => {
    const p = run(`cleanDietPlan({ name: 'P', meals: [], supps: [{ name: ' Créatine ', dose: '5 g', when: 'Après la séance' }, { name: 'créatine' }, { name: '' }, { dose: '2' }, 'x',
      { name: 'Magnésium', dose: '${'x'.repeat(50)}' }] })`);
    eq(p.supps.map(s => [s.name, s.dose ?? null, s.when ?? null]), [['Créatine', '5 g', 'Après la séance'], ['Magnésium', 'x'.repeat(30), null]]);
    assert.ok(p.supps.every(s => /^[A-Za-z0-9_-]{1,24}$/.test(s.id)));
    assert.equal(run(`cleanDietPlan({ name: 'P', meals: [], supps: Array.from({ length: 20 }, (_, i) => ({ name: 'C' + i })) }).supps.length`), 12);
    assert.equal(run(`cleanDietPlan({ name: 'P', meals: [], supps: [] }).supps`), undefined, 'liste vide : pas de clé');
    assert.equal(run(`dietSuppText({ name: 'Créatine', dose: '5 g', when: 'Matin' })`), 'Créatine · 5 g · Matin');
  });

  test('diète (ajouts) : aliment au choix à kcal égales, 3 au plus, jamais l\'aliment lui-même ni en double', () => {
    ctx.__it = rice();
    const kcal = run('dietItemMacros(__it).kcal');
    const r = run(`dietAddAlt(__it, foodDb.byCode.get(9811))`);   // Pâtes cuites
    assert.ok(r.ok);
    const alt = run('__it.alts[0]');
    assert.equal(alt.id, undefined, 'sans identifiant');
    assert.ok(Math.abs(run('dietItemMacros(__it.alts[0]).kcal') - kcal) <= 10, 'mêmes calories, à la pesée près');
    assert.equal(run(`dietAddAlt(__it, foodDb.byCode.get(9811)).kind`), 'alt_same');
    assert.equal(run(`dietAddAlt(__it, foodDb.byCode.get(9104)).kind`), 'alt_same', 'pas l\'aliment lui-même');
    assert.ok(run(`dietAddAlt(__it, foodDb.byCode.get(4102)).ok`));   // Patate douce
    assert.ok(run(`dietAddAlt(__it, foodDb.byCode.get(9683)).ok`));   // Semoule
    assert.equal(run(`dietAddAlt(__it, foodDb.byCode.get(9341)).kind`), 'alts_full');
    assert.match(run('dietAltsText(__it)'), /^ou Pâtes sèches, standard, cuites, sans sel ajouté \d+\sg, Patate douce, cuite \d+\sg, Semoule/);
    // Quantité changée : chaque choix suit, toujours à kcal égales
    run('__it.g = 300; dietRescaleAlts(__it)');
    assert.ok(Math.abs(run('dietItemMacros(__it.alts[0]).kcal') - 2 * kcal) <= 15);
    assert.ok(run('dietRemoveAlt(__it, 2) && dietRemoveAlt(__it, 1) && dietRemoveAlt(__it, 0)'));
    assert.equal(run('__it.alts'), undefined);
  });

  test('diète (ajouts) : aliments au choix nettoyés, envoyés à l\'élève, pris pour la journée sans leurs propres choix', () => {
    ctx.__it = rice();
    run(`dietAddAlt(__it, foodDb.byCode.get(9811)); dietAddAlt(__it, foodDb.byCode.get(4102))`);
    const plan = { name: 'Sèche', meals: [{ id: 'm1', name: 'Déjeuner', time: '12:30', items: [run('__it')] }], supps: [{ name: 'Créatine', dose: '5 g' }] };
    ctx.__plan = plan;
    const sent = run('dietToSent(__plan)');
    assert.equal(sent.diet.meals[0].time, '12:30');
    assert.equal(sent.diet.meals[0].items[0].alts.length, 2);
    assert.equal(sent.diet.supps[0].name, 'Créatine');
    const back = run(`cleanSentDiet(${J(sent)})`);
    eq(back.meals[0].items[0].alts.map(a => a.food), [9811, 4102]);
    // Forme abîmée : écartée seule, l'aliment reste
    const bad = run(`cleanDietItem({ ...${J(plan.meals[0].items[0])}, alts: [{ name: 'x' }, 'y', { ...${J(plan.meals[0].items[0].alts[0])}, alts: [1] }] })`);
    eq(bad.alts.map(a => a.food), [9811]);
    assert.equal(bad.alts[0].alts, undefined, 'un choix n\'a jamais ses propres choix');
    // Une version d'avant ces champs : cleanDietPlan d'alors ne gardait que ce qu'il connaît ; ici la journée
    const d = { dietPlans: { p1: { ...back, updatedAt: 1 } }, dietActive: 'p1', dietLog: {} };
    ctx.__d = d;
    run(`dietSetSwap(__d, 'p1', ${J(plan.meals[0].items[0].id)}, __d.dietPlans.p1.meals[0].items[0].alts[1], '2026-12-04')`);
    const sw = run(`__d.dietLog['2026-12-04'].swaps[${J(plan.meals[0].items[0].id)}]`);
    assert.equal(sw.food, 4102);
    assert.equal(sw.alts, undefined);
    assert.ok(run(`dietIsAltPick(__d.dietLog['2026-12-04'].swaps[${J(plan.meals[0].items[0].id)}], __d.dietPlans.p1.meals[0].items[0].alts[1])`));
  });

  test('diète (ajouts) : objectifs en g/kg → grammes et kcal, bornes dites', () => {
    eq(run(`dietPerKgTargets({ kg: '80', p: '2', c: '4', f: '1' })`), { targets: { p: 160, c: 320, f: 80, kcal: 2640 } });
    eq(run(`dietPerKgTargets({ kg: '72,5', p: '1,8', c: '', f: '' })`), { targets: { p: 131 } });
    assert.equal(run(`dietPerKgTargets({ kg: '', p: '2' })`).field, 'kg');
    assert.equal(run(`dietPerKgTargets({ kg: '80', p: '9' })`).field, 'p');
    assert.equal(run(`dietPerKgTargets({ kg: '80', p: '', c: '', f: '' })`).field, 'p');
  });

  test('diète (ajouts) : lignes collées (texte, Excel), titres de repas, quantités et unités', () => {
    const p = l => run(`dietParsePasteLine(${J(l)})`);
    eq(p("60 g flocons d'avoine"), { query: "flocons d'avoine", g: 60 });
    eq(p('- 2 oeufs'), { query: 'oeufs', n: 2 });
    eq(p('riz basmati cuit 150g'), { query: 'riz basmati cuit', g: 150 });
    eq(p('250 ml de lait demi-écrémé'), { query: 'lait demi-écrémé', g: 250 });
    eq(p('Poulet\t120\tg'), { query: 'Poulet', g: 120 });
    eq(p('150\tRiz blanc'), { query: 'Riz blanc', n: 150 });   // sans unité : des grammes au-delà de 12 (dietPasteQty)
    eq(p('Banane'), { query: 'Banane' });
    eq(p('Déjeuner :'), { name: 'Déjeuner' });
    eq(p('Petit-déjeuner'), { name: 'Petit-déjeuner' });
    eq(p('0,2 kg de patate douce'), { query: 'patate douce', g: 200 });
    assert.equal(p('   '), null);
    const rows = run(`dietResolvePaste(dietParsePaste("Petit-déjeuner\\n60 g flocons d'avoine\\n1 banane\\n2 oeufs\\nzzzqqq 40 g"))`);
    assert.equal(rows[0].name, 'Petit-déjeuner');
    assert.equal(rows[1].food.code, 32140);
    assert.equal(rows[1].g, 60);
    assert.equal(rows[2].food.code, 13005, 'banane : la banane, pas la plantain');
    assert.ok(rows[2].por && rows[2].g > 50, 'une banane : à l\'unité');
    assert.equal(rows[3].food.code, 22010);
    assert.equal(rows[3].por?.n, 2);
    assert.equal(rows[4].food, null);
    eq(run(`dietInlineQty('60 avoine')`), { query: 'avoine', n: 60 });
    assert.equal(run(`dietInlineQty('avoine')`), null);
    assert.equal(run(`dietPasteQty({ n: 60 }, foodDb.byCode.get(32140)).g`), 60, '60 sans unité, pas d\'unité courte : des grammes');
  });

  test('diète (ajouts) : la recherche met en tête le nom simple et courant (Entrée le prend)', () => {
    const first = q => run(`searchFoods(${J(q)})[0].food.code`);
    eq(['banane', 'pomme', 'lait', 'tomate', 'beurre', 'bana', 'pomme de terre', 'riz basmati'].map(first), [13005, 13039, 19041, 20385, 16400, 13005, 4003, 9125]);
    assert.match(run(`searchFoods('poulet cru')[0].food.name`), /cru/, 'la cuisson tapée garde son ordre');
  });

  test('diète (ajouts) : éditeur du site, liste collée rangée dans les repas, compléments et heure', () => {
    ctx.__day = { meals: [{ id: 'b', name: 'Petit-déjeuner', items: [], base: 'b' }, { id: 'l', name: 'Déjeuner', items: [], base: 'l', hidden: true }] };
    const rows = run(`dietResolvePaste(dietParsePaste("60 g flocons d'avoine\\nDéjeuner :\\n150 g riz\\nCollation :\\n1 banane\\nzzzqqq"))`);
    ctx.__rows = rows;
    eq(run(`deskDtApplyPaste(__day, 'b', __rows)`), { added: 3, skipped: 1, full: 0 });
    eq(run('__day.meals.map(m => [m.name, m.items.map(i => i.food), !!m.hidden])'),
      [['Petit-déjeuner', [32140], false], ['Déjeuner', [9104], false], ['Collation', [13005], false]]);
    run(`deskDtSetMealTime(__day, 'b', '7h')`);
    assert.equal(run('__day.meals[0].time'), '07:00');
    run(`deskDtSetMealTime(__day, 'b', '')`);
    assert.equal(run('__day.meals[0].time'), undefined);
    ctx.__p = { name: 'P', meals: [] };
    const a = run(`deskDtAddSupp(__p, 'Créatine')`);
    assert.ok(a.ok);
    assert.ok(run(`deskDtSetSupp(__p, ${J(a.id)}, 'dose', '5 g')`));
    assert.equal(run(`deskDtSetSupp(__p, ${J(a.id)}, 'name', '')`), false, 'nom vide refusé');
    assert.equal(run(`deskDtAddSupp(__p, 'créatine').ok`), true);
    assert.equal(run('__p.supps[1].name'), 'créatine 2', 'même nom : numéroté');
    assert.ok(run(`deskDtRemoveSupp(__p, ${J(a.id)})`));
    assert.equal(run('__p.supps.length'), 1);
    // Quantité changée dans l'éditeur : les choix suivent
    ctx.__d2 = { meals: [{ id: 'm', name: 'M', items: [rice()] }] };
    run(`deskDtAddAlt(__d2, 'm', __d2.meals[0].items[0].id, foodDb.byCode.get(9811))`);
    const g0 = run('__d2.meals[0].items[0].alts[0].g');
    run(`deskDtSetQty(__d2.meals[0].items[0], [], -1, '300')`);
    assert.ok(run('__d2.meals[0].items[0].alts[0].g') >= g0 * 1.8);
  });
}
