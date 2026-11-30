// Liste de courses (docs/NUTRITION_V1.md, « Liste de courses ») : jours d'une période, additions (repas masqués, jours du
// plan, entraînement / repos), arrondis, unités d'achat, rayons, état (coches, retraits, ajouts), texte partagé, synchro.
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, reset, assert, sameJSON, ROOT }) {
  const j = v => JSON.stringify(v);
  const foods = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/foods.json'), 'utf8'));
  const NB = ' ';
  const WED = '2026-12-02';   // un mercredi
  const it = (id, name, food, fam, g, extra = {}) => ({ id, name, food, fam, g, per: { k: 100, p: 10, c: 10, f: 2 }, src: food ? 'ciqual-2025' : 'perso', ...extra });
  const OEUF = it('o', 'Oeuf dur', 22010, 'v', 100, { por: { n: 2, u: 'œuf', pl: 'œufs', g: 50 } });
  const POULET = it('p', 'Poulet, filet, sans peau, cru', 36017, 'v', 150);
  const RIZ = it('r', 'Riz blanc, cuit', 9104, 'f', 200);
  const BANANE = it('b', 'Banane, chair sans peau, crue', 13005, 'r', 120);
  const plan = (meals, days) => ({ name: 'Sèche', meals, ...(days ? { days } : {}) });
  const build = (p, days, o = {}) => run(`shopBuild(${j(p)}, ${j(days)}, ${j(o)})`);
  const byKey = (list, k) => list.find(x => x.key === k);
  const nb = v => String(v).replace(/[\u00a0\u202f]/g, ' ');

  test('courses : jours de la période (cette semaine jusqu\'à dimanche, 7 jours, au choix parmi 14)', () => {
    sameJSON(run(`shopPeriodDays('week', '${WED}')`), ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    sameJSON(run(`shopPeriodDays('week', '2026-12-06')`), ['2026-12-06'], 'dimanche : le jour même');
    const n7 = run(`shopPeriodDays('next7', '2026-12-28')`);
    assert.equal(n7.length, 7);
    assert.equal(n7[6], '2027-01-03', 'passage d\'année');
    sameJSON(run(`shopPeriodDays('week', '2026-10-21')`), ['2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'], 'semaine du changement d\'heure : 5 jours, sans doublon ni trou');
    sameJSON(run(`shopPeriodDays('pick', '${WED}', ['2026-12-10', '2026-12-03', '2026-12-03', '2026-12-16', '2026-12-01', 'x'])`), ['2026-12-03', '2026-12-10'],
      'jours au choix : triés, sans doublon, ni passés, ni au-delà de 14 jours');
  });

  test('courses : séances prévues par défaut (objectif de la semaine rapporté aux jours)', () => {
    assert.equal(run('shopTrainDefault(7, 4)'), 4);
    assert.equal(run('shopTrainDefault(4, 3)'), 2);
    assert.equal(run('shopTrainDefault(2, 7)'), 2);
    assert.equal(run('shopTrainDefault(5, 0)'), 0);
  });

  test('courses : additions sur les jours, même aliment dans deux repas en une ligne, repas masqués exclus', () => {
    const p = plan([
      { id: 'm1', name: 'Déjeuner', items: [POULET, RIZ] },
      { id: 'm2', name: 'Dîner', items: [{ ...POULET, id: 'p2', g: 100 }] },
      { id: 'm3', name: 'Collation', hidden: true, items: [BANANE] },
    ]);
    const l = build(p, ['2026-12-02', '2026-12-03', '2026-12-04']);
    assert.equal(byKey(l, 'c36017').g, 750, '(150 + 100) × 3');
    assert.equal(byKey(l, 'c9104').g, 600);
    assert.equal(byKey(l, 'c13005'), undefined, 'repas masqué : pas dans la liste');
    assert.equal(nb(byKey(l, 'c36017').qty.main), '5 filets', 'filet de poulet de 150 g (table des portions)');
    assert.equal(byKey(l, 'c36017').qty.sub, `750${NB}g`);
    assert.equal(byKey(l, 'c9104').qty.main, `600${NB}g`, 'riz : pas d\'unité, le poids');
    // Aliment perso sans code : même nom dans deux repas (casse et accents), une ligne
    const q = plan([{ id: 'm1', name: 'A', items: [it('s1', 'Skyr nature', null, 'l', 150)] }, { id: 'm2', name: 'B', items: [it('s2', 'SKYR Nature', null, 'l', 100)] }]);
    const k = build(q, [WED]);
    assert.equal(k.length, 1);
    assert.equal(k[0].g, 250);
    assert.equal(nb(k[0].qty.main), '2 pots', '250 g de skyr : 2 pots de 125 g');
  });

  test('courses : semaine du coach (chaque jour son menu) et entraînement / repos (séances prévues)', () => {
    const more = ['t', 'r', 'r', 'r', 'r', 'r'].map(() => ({ meals: [{ id: 'm1', name: 'Déjeuner', items: [{ ...RIZ, g: 100 }] }] }));
    const week = plan([{ id: 'm1', name: 'Déjeuner', items: [RIZ] }], { mode: 'week', kinds: ['t', 't', 'r', 'r', 'r', 'r', 'r'], more });
    // Lundi 30/11 (200 g) puis mardi … dimanche (100 g chacun)
    assert.equal(byKey(build(week, ['2026-11-30', '2026-12-01', '2026-12-02']), 'c9104').g, 400);
    sameJSON(run(`shopKindCount(${j(week)}, ['2026-11-30', '2026-12-01', '2026-12-02'])`), { t: 2, r: 1 });
    const sess = plan([{ id: 'm1', name: 'Déjeuner', items: [RIZ] }], { mode: 'session', more: [{ meals: [{ id: 'm1', name: 'Déjeuner', items: [{ ...RIZ, g: 50 }] }] }] });
    const days = run(`shopPeriodDays('next7', '${WED}')`);
    assert.equal(byKey(build(sess, days, { train: 3 }), 'c9104').g, 3 * 200 + 4 * 50);
    assert.equal(byKey(build(sess, days, { train: 0 }), 'c9104').g, 7 * 50);
    assert.equal(byKey(build(sess, days, { train: 7 }), 'c9104').g, 7 * 200);
    sameJSON(run(`shopKindCount(${j(sess)}, ${j(days)}, 3)`), { t: 3, r: 4 });
    assert.equal(run(`shopKindCount(${j(plan([]))}, ${j(days)})`), null, 'plan d\'un seul jour');
  });

  test('courses : arrondis pratiques (g, kg, ml, L), toujours au-dessus', () => {
    const t = (g, liquid = false) => run(`shopAmountText(${g}, ${liquid})`);
    assert.equal(t(1150), `1,2${NB}kg`);
    assert.equal(t(1000), `1${NB}kg`);
    assert.equal(t(1201), `1,3${NB}kg`);
    assert.equal(t(455), `460${NB}g`);
    assert.equal(t(100), `100${NB}g`);
    assert.equal(t(42), `45${NB}g`);
    assert.equal(t(3), `5${NB}g`);
    assert.equal(t(999.6), `1${NB}kg`, 'grammes arrondis d\'abord : pas de « 1,1 kg » pour 1 000 g');
    assert.equal(t(1500, true), `1,5${NB}L`);
    assert.equal(t(200, true), `200${NB}ml`);
    assert.equal(t(30, true), `50${NB}ml`);
  });

  test('courses : unités d\'achat (12 œufs, 2 ½ baguettes), jamais en cuillères ni en doses', () => {
    const q = x => { const r = run(`shopQty(${j(x)})`); return { ...r, main: nb(r.main), spoken: nb(r.spoken) }; };
    assert.equal(q({ name: 'Oeuf dur', fam: 'v', g: 600, por: { u: 'œuf', pl: 'œufs', g: 50 } }).main, '12 œufs');
    assert.equal(q({ name: 'Oeuf dur', fam: 'v', g: 600 }).main, '12 œufs', 'unité de la table sans choix dans le plan');
    assert.equal(q({ name: 'Oeuf dur', fam: 'v', g: 604 }).main, '12 œufs', 'marge de 10 % : 12,08 œufs restent 12');
    assert.equal(q({ name: 'Oeuf dur', fam: 'v', g: 630 }).main, '13 œufs');
    assert.equal(q({ name: 'Oeuf dur', fam: 'v', g: 600 }).sub, `600${NB}g`);
    assert.match(q({ name: 'Oeuf dur', fam: 'v', g: 600 }).spoken, /^12 œufs, environ 600 grammes$/);
    assert.equal(q({ name: 'Pain blanc (par ex. : baguette, boule…)', fam: 'f', g: 560 }).main, '2 ½ baguettes');
    assert.equal(q({ name: 'Banane, chair sans peau, crue', fam: 'r', g: 840 }).main, '7 bananes');
    assert.equal(q({ name: 'Banane, chair sans peau, crue', fam: 'r', g: 20 }).main, '1 banane', 'au moins une');
    assert.equal(q({ name: 'Huile d\'olive vierge extra', fam: 'g', g: 105 }).main, '110 g', 'cuillères : pas une unité d\'achat');
    assert.equal(q({ name: 'Whey', fam: 'v', g: 210 }).main, '210 g', 'doses : grammes');
    assert.equal(q({ name: 'Lait demi-écrémé, pasteurisé', fam: 'l', g: 1400 }).main, '1,4 L', 'lait : en litres, pas en verres');
    assert.equal(q({ name: 'Skyr nature', fam: 'l', g: 375, por: { u: 'pot', pl: 'pots', g: 150 } }).main, '3 pots', 'unité du plan (pot de 150 g) d\'abord');
  });

  test('courses : rayons d\'après la famille Ciqual (sous-groupe quand la base est chargée, sinon famille et nom)', () => {
    const a = (name, fam, grp = null) => run(`shopAisle(${j({ name, fam })}, ${j(grp)})`);
    // Sans la base
    assert.equal(a('Poulet, filet, sans peau, cru', 'v'), 'vp');
    assert.equal(a('Saumon, cru', 'v'), 'vp');
    assert.equal(a('Oeuf dur', 'v'), 'cr');
    assert.equal(a('Fromage blanc, nature, 0% MG', 'l'), 'cr');
    assert.equal(a('Beurre à 82% MG, doux', 'g'), 'cr');
    assert.equal(a('Beurre de cacahuète ou Pâte d\'arachide', 'g'), 'ep');
    assert.equal(a('Huile d\'olive vierge extra', 'g'), 'ep');
    assert.equal(a('Banane, chair sans peau, crue', 'r'), 'fl');
    assert.equal(a('Abricot, dénoyauté, sec', 'r'), 'ep', 'fruit sec : épicerie');
    assert.equal(a('Pomme de terre, bouillie/cuite à l\'eau', 'f'), 'fl');
    assert.equal(a('Riz blanc, cuit', 'f'), 'ep');
    assert.equal(a('Pain blanc (par ex. : baguette, boule…)', 'f'), 'au', 'boulangerie : Autres');
    assert.equal(a('Pain de mie, courant', 'f'), 'ep');
    assert.equal(a('Haricot vert, surgelé, cru', 'e'), 'sg');
    assert.equal(a('Glace ou crème glacée, en bac', 's'), 'sg');
    assert.equal(a('Thon, au naturel, appertisé, égoutté', 'v'), 'ep', 'conserve : épicerie');
    assert.equal(a('Whey', 'v'), 'ep', 'aliment perso compté en viande par ses macros : la whey reste en épicerie');
    assert.equal(a('Skyr', 'v'), 'cr');
    assert.equal(a('Pizza au fromage, préemballée', 'p'), 'au');
    // Avec la vraie base (sous-groupe Ciqual)
    run(`setFoodDb(${j(foods)})`);
    const g = code => run(`foodDb.byCode.get(${code})?.grp ?? null`);
    const real = code => { const f = run(`foodDb.byCode.get(${code})`); return run(`shopAisle(${j({ name: f.name, fam: f.fam })}, ${j(g(code))})`); };
    assert.equal(real(36017), 'vp', 'poulet');
    assert.equal(real(22010), 'cr', 'œuf (sous-groupe 410)');
    assert.equal(real(16400), 'cr', 'beurre (901)');
    assert.equal(real(13005), 'fl', 'banane');
    assert.equal(real(9104), 'ep', 'riz');
    const ice = foods.foods.find(r => r[8] === 801);
    assert.equal(real(ice[0]), 'sg', `glace (801) : ${ice[1]}`);
    for (const r of foods.foods) assert.ok(run(`SHOP_AISLE_IDS`).includes(real(r[0])), `${r[1]} : un rayon connu`);
  });

  test('courses : rayons et lignes rangés, aliments cuits signalés', () => {
    const l = build(plan([{ id: 'm', name: 'Repas', items: [RIZ, BANANE, POULET, OEUF] }]), [WED]);
    sameJSON(l.map(x => x.aisle), ['fl', 'vp', 'cr', 'ep']);
    assert.equal(byKey(l, 'c9104').cooked, true, 'riz cuit : pesé cuit');
    assert.equal(byKey(l, 'c36017').cooked, false);
    assert.equal(byKey(l, 'c22010').cooked, false, 'œuf dur : s\'achète tel quel');
  });

  test('courses : coches, retraits avec Annuler, articles ajoutés, tout décocher', () => {
    reset();
    const p = plan([{ id: 'm', name: 'Repas', items: [RIZ, POULET] }]);
    run(`data.dietPlans = { d_sec00001: ${j(p)} }; data.dietActive = 'd_sec00001';`);
    const st = () => run(`shopState(data, 'd_sec00001', '${WED}')`);
    assert.equal(st().period, 'week');
    assert.equal(st().days.length, 5);
    assert.equal(run('data.shopList'), undefined, 'lire ne crée rien');
    assert.equal(run(`shopToggle(data, shopState(data, 'd_sec00001', '${WED}'), 'c9104')`), true);
    sameJSON(st().checked, ['c9104']);
    assert.equal(run(`shopToggle(data, shopState(data, 'd_sec00001', '${WED}'), 'c9104')`), false);
    sameJSON(st().checked, []);
    const undo = run(`shopRemove(data, shopState(data, 'd_sec00001', '${WED}'), 'c36017')`);
    sameJSON(st().gone, ['c36017']);
    let v = run(`shopView(data.dietPlans.d_sec00001, shopState(data, 'd_sec00001', '${WED}'))`);
    assert.equal(v.total, 1);
    assert.equal(v.gone, 1);
    run(`shopUndoRemove(data, shopState(data, 'd_sec00001', '${WED}'), ${j(undo)})`);
    sameJSON(st().gone, []);
    const id = run(`shopAddExtra(data, shopState(data, 'd_sec00001', '${WED}'), '  Éponges  ')`);
    assert.match(id, /^x/);
    assert.equal(st().extra[0].name, 'Éponges');
    assert.equal(run(`shopAddExtra(data, shopState(data, 'd_sec00001', '${WED}'), '   ')`), null, 'nom vide refusé');
    run(`shopToggle(data, shopState(data, 'd_sec00001', '${WED}'), ${j(id)})`);
    assert.equal(st().extra[0].done, true);
    v = run(`shopView(data.dietPlans.d_sec00001, shopState(data, 'd_sec00001', '${WED}'))`);
    sameJSON([v.total, v.done], [3, 1]);
    assert.equal(v.aisles.at(-1).aisle.id, 'au', 'ajouté à la main : Autres');
    // Retirer un ajout, puis Annuler : remis à sa place
    const u2 = run(`shopRemove(data, shopState(data, 'd_sec00001', '${WED}'), ${j(id)})`);
    assert.equal(st().extra.length, 0);
    run(`shopUndoRemove(data, shopState(data, 'd_sec00001', '${WED}'), ${j(u2)})`);
    assert.equal(st().extra[0].id, id);
    run(`shopToggle(data, shopState(data, 'd_sec00001', '${WED}'), 'c9104')`);
    run(`shopUncheckAll(data, shopState(data, 'd_sec00001', '${WED}'))`);
    sameJSON([st().checked, st().extra[0].done], [[], undefined]);
    // Restaurer tout
    run(`shopRemove(data, shopState(data, 'd_sec00001', '${WED}'), 'c9104'); shopRemove(data, shopState(data, 'd_sec00001', '${WED}'), 'c36017')`);
    assert.equal(run(`shopRestoreAll(data, shopState(data, 'd_sec00001', '${WED}'))`), 2);
    sameJSON(st().gone, []);
  });

  test('courses : période et séances prévues gardées ; liste passée ou autre plan : neuve, ajouts non pris gardés', () => {
    reset();
    run(`data.dietPlans = { d_sec00001: ${j(plan([{ id: 'm', name: 'Repas', items: [RIZ] }]))}, d_aut00002: ${j(plan([]))} }; data.dietActive = 'd_sec00001';`);
    const S = (day = WED, pid = 'd_sec00001') => run(`shopState(data, '${pid}', '${day}')`);
    run(`shopSetPeriod(data, shopState(data, 'd_sec00001', '${WED}'), 'next7', '${WED}')`);
    run(`shopSetTrain(data, shopState(data, 'd_sec00001', '${WED}'), 3)`);
    run(`shopToggle(data, shopState(data, 'd_sec00001', '${WED}'), 'c9104')`);
    run(`shopAddExtra(data, shopState(data, 'd_sec00001', '${WED}'), 'Pris')`);
    run(`shopAddExtra(data, shopState(data, 'd_sec00001', '${WED}'), 'À prendre')`);
    run(`shopToggle(data, shopState(data, 'd_sec00001', '${WED}'), shopState(data, 'd_sec00001', '${WED}').extra[0].id)`);
    sameJSON([S().period, S().days.length, S().train, S().checked], ['next7', 7, 3, ['c9104']]);
    assert.equal(run(`shopSetTrain(data, shopState(data, 'd_sec00001', '${WED}'), 99)`), 7, 'borné aux jours');
    // Une semaine plus tard, le dernier jour (8/12) est encore à venir le 08 ; le 09 la liste est passée
    assert.equal(S('2026-12-08').checked.length, 1);
    const fresh = S('2026-12-09');
    sameJSON([fresh.period, fresh.days[0], fresh.checked, fresh.extra.map(x => x.name), fresh.train], ['next7', '2026-12-09', [], ['À prendre'], undefined]);
    // Autre plan suivi : liste neuve, période par défaut
    const other = S(WED, 'd_aut00002');
    sameJSON([other.period, other.checked, other.extra.map(x => x.name)], ['week', [], ['À prendre']]);
    // Jours au choix passés : « cette semaine »
    run(`shopSetPeriod(data, shopState(data, 'd_sec00001', '${WED}'), 'pick', '${WED}', ['2026-12-03'])`);
    assert.equal(S('2026-12-04').period, 'week');
    assert.equal(run(`shopSetPeriod(data, shopState(data, 'd_sec00001', '${WED}'), 'pick', '${WED}', [])`), false, 'aucun jour coché : refusé');
  });

  test('courses : état nettoyé (fichier importé, autre version), bornes', () => {
    const c = v => run(`cleanShopList(${j(v)})`);
    assert.equal(c(null), null);
    assert.equal(c({ plan: 'pas un id', period: 'week', days: [WED] }), null);
    assert.equal(c({ plan: 'd_x1', period: 'mois', days: [WED] }), null);
    assert.equal(c({ plan: 'd_x1', period: 'week', days: [] }), null);
    const out = c({ plan: 'd_x1', period: 'pick', days: [WED, WED, 'x', ...Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 10).padStart(2, '0')}`)],
      train: 50, checked: ['c9104', 'c9104', '<img>', '__proto__', 'n riz blanc'], gone: 'x',
      extra: [{ id: 'xa', name: '<b>Éponges</b>  ' }, { id: 'xa', name: 'doublon' }, { id: 'pas bon', name: 'a' }, { id: 'xb', name: '' }, { id: 'xc', name: 'Lessive', done: true }] });
    assert.equal(out.days.length, 14);
    assert.equal(out.train, undefined, 'séances au-delà des jours : écartées');
    sameJSON(out.checked, ['c9104', 'n riz blanc']);
    sameJSON(out.gone, []);
    sameJSON(out.extra.map(x => x.id), ['xa', 'xc']);
    assert.equal(out.extra[1].done, true);
    reset();
    run(`data.shopList = { plan: 'x', period: 'week', days: [] }; sanitizeShop(data);`);
    assert.equal(run('data.shopList'), undefined, 'illisible : retiré');
  });

  test('courses : texte partagé, par rayon, ce qui reste à prendre, sans calories', () => {
    const p = plan([{ id: 'm', name: 'Repas', items: [{ ...RIZ, g: 600 }, OEUF, POULET] }]);
    const s = { plan: 'd_x1', period: 'week', days: [WED, '2026-12-03'], checked: ['c36017'], gone: [], extra: [{ id: 'xa', name: 'Éponges' }] };
    const v = run(`shopView(${j(p)}, ${j(s)})`);
    const txt = nb(run(`shopShareText(${j(v)}, { range: shopRangeText(${j(s)}), plan: 'Sèche' })`));
    assert.equal(txt, ['Liste de courses (du mer. 2 déc. au jeu. 3 déc.)', 'Plan : Sèche', '', 'Crémerie', '- Œuf dur : 4 œufs (200 g)',
      '', 'Épicerie', '- Riz blanc, cuit : 1,2 kg, pesé cuit', '', 'Autres', '- Éponges'].join('\n'));
    assert.doesNotMatch(txt, /kcal|calorie|Poulet/, 'poulet déjà dans le panier : pas envoyé');
    // Tout coché : la liste entière
    const all = run(`shopShareText(shopView(${j(p)}, ${j({ ...s, checked: ['c36017', 'c9104', 'c22010'], extra: [{ id: 'xa', name: 'Éponges', done: true }] })}))`);
    assert.match(all, /Poulet/);
    assert.equal(nb(run(`shopRangeText(${j({ days: [WED, '2026-12-04'] })})`)), 'mer. 2 déc., ven. 4 déc.');
    assert.equal(nb(run(`shopRangeText(${j({ days: [WED] })})`)), 'mer. 2 déc.');
  });

  test('courses : la liste reste sur l\'appareil (jamais dans le profil du compte)', () => {
    reset();
    assert.ok(run('SYNC_LOCAL_ONLY').includes('shopList'));
    assert.ok(!run('SYNC_PROFILE_KEYS').includes('shopList'));
    run(`data.shopList = { plan: 'd_x1', period: 'week', days: ['${WED}'], checked: [], gone: [], extra: [{ id: 'xa', name: 'Éponges' }] };`);
    assert.equal(run('JSON.stringify(profilePayload(data))').includes('Éponges'), false);
  });
}
