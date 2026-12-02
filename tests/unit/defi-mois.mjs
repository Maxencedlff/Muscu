// Défi du mois (docs/DEFIS_MOIS.md, js/data/defi-mois.js) : contenu de 2027 (fichier versionné identique à sa
// migration, faisable, exercices de la bibliothèque avec leur personnage), état du serveur nettoyé, défi local relié
// (début, fin, objectif du jour), cumul du mois, fusion de la synchro (lien gardé), appels au serveur simulés (rejoindre,
// cumul envoyé une fois, défi supprimé = quitter, serveur sans la migration), textes du bilan. Horloge fixée : chaque
// date est passée aux fonctions, rien ne dépend du jour où le test tourne.
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, reset, assert, ROOT }) {
  const T = (y, m, d, h = 12) => run(`new Date(${y}, ${m - 1}, ${d}, ${h}).getTime()`);
  const j = v => JSON.stringify(v);
  const NN = ' ', NB = ' ';
  const content = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase/contenu/defis_officiels_2027.json'), 'utf8')).defis;
  const dec = { month: '2027-12', title: '3 000 pompes en décembre', exercise: 'Pompes', measure: 'reps', goal: 3000, per_day: 97,
    blurb: 'Moins de 100 par jour.', participants: 1245, joined: false, my_total: 0, in_board: false, on_time_pct: null, my_rank: null, board: null };
  const state = (cur = dec, extra = {}) => ({ current: cur, last: null, badges: [], ...extra });

  test('défi du mois : le contenu de 2027 est exactement celui de sa migration', () => {
    const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261205020000_defis_officiels_2027.sql'), 'utf8');
    const q = "'((?:[^']|'')*)'";
    const re = new RegExp(`\\(${q}, ${q}, ${q}, ${q}, (\\d+), (\\d+),\\s*${q}\\)`, 'g');
    const rows = [...sql.matchAll(re)].map(m => ({ month: m[1].slice(0, 7), title: m[2].replace(/''/g, "'"), exercise: m[3].replace(/''/g, "'"),
      measure: m[4], goal: Number(m[5]), per_day: Number(m[6]), blurb: m[7].replace(/''/g, "'") }));
    assert.deepEqual(rows, content, 'migration et fichier versionné identiques');
    assert.deepEqual(content.map(x => x.month), Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`), 'un défi par mois de 2027');
  });

  test('défi du mois : 12 défis faisables, exercices de la bibliothèque, personnage en rouge, objectif du 1er = rythme proposé', () => {
    for (const x of content) {
      const days = run(`defiMoisDaysIn('${x.month}')`);
      assert.ok(run(`!!catalogueEntry(${j(x.exercise)})`), `${x.month} : ${x.exercise} dans la bibliothèque`);
      const m = run(`measureOf({ name: ${j(x.exercise)} })`);
      assert.equal(x.measure, ['time', 'cardio'].includes(m) ? 'time' : 'reps', `${x.month} : mesure de ${x.exercise}`);
      assert.ok(run(`isMuscleId(exerciseMuscles({ name: ${j(x.exercise)} }).primary?.[0])`), `${x.month} : un muscle en rouge`);
      assert.ok(x.per_day * days >= x.goal, `${x.month} : le rythme atteint l'objectif`);
      assert.ok(x.per_day <= run(`DEFI_GOAL_MAX[${j(x.measure)}]`), `${x.month} : objectif du jour dans les bornes des défis`);
      assert.equal(run(`defiMoisDailyGoal(${j({ ...x, perDay: x.per_day })}, '${x.month}-01')`), x.per_day, `${x.month} : objectif du 1er`);
      assert.ok(x.title.length <= 80 && x.blurb.length <= 200, `${x.month} : textes bornés`);
      assert.ok(x.title.includes(run(`defiMoisName('${x.month}')`)) || /par jour pendant/.test(x.title), `${x.month} : le mois dans le titre (${x.title})`);
    }
    assert.ok(new Set(content.map(x => x.exercise)).size >= 10, 'variés');
  });

  test('défi du mois : état du serveur nettoyé (textes bornés, valeurs hors bornes écartées)', () => {
    const s = run(`defiMoisClean(${j(state({ ...dec, joined: true, my_total: 1200, on_time_pct: 62, my_rank: 34,
      board: [{ rank: 1, username: 'lea', avatar: '🦊', total: 2000, me: false }, { rank: 'x', username: 'zz', total: 1 }, { rank: 2, username: '', total: 3 }] }, { badges: ['2027-01', 'nope', 3] }))})`);
    assert.equal(s.current.title, '3 000 pompes en décembre');
    assert.equal(s.current.perDay, 97);
    assert.equal(s.current.onTimePct, 62);
    assert.equal(s.current.board.length, 1, 'lignes illisibles du classement écartées');
    assert.deepEqual(JSON.parse(JSON.stringify(s.badges)), ['2027-01']);
    assert.equal(run(`defiMoisClean(${j(state({ ...dec, month: '2027-13' }))}).current`), null, 'mois illisible');
    assert.equal(run(`defiMoisClean(${j(state({ ...dec, measure: 'kg' }))}).current`), null, 'mesure inconnue');
    assert.equal(run(`defiMoisClean(${j(state({ ...dec, goal: -5 }))}).current`), null, 'objectif hors bornes');
    assert.equal(run(`defiMoisClean(${j(state({ ...dec, on_time_pct: 140 }))}).current.onTimePct`), null);
    assert.equal(run('defiMoisClean(null).current'), null);
  });

  test('défi du mois : rejoindre crée un défi local ordinaire, relié, du jour au dernier jour du mois', () => {
    reset();
    const off = run(`defiMoisClean(${j(state())}).current`);
    let r = run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 12, 1, 9)})`);
    assert.equal(r.ok, true);
    let c = run(`data.defis['${r.id}']`);
    assert.equal(c.name, 'Pompes');
    assert.equal(c.official, '2027-12');
    assert.equal(c.start, '2027-12-01');
    assert.equal(c.days, 31);
    assert.equal(c.goals[0].n, 97, 'le 1er : le rythme proposé');
    assert.equal(run(`defiLastDay(data.defis['${r.id}'])`), '2027-12-31');
    assert.equal(run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 12, 2)}).id`), r.id, 'rejoindre deux fois : le même défi');
    run(`defiAdd(data, '${r.id}', 30, '2027-12-02', ${T(2027, 12, 2)}); defiStop(data, '${r.id}', ${T(2027, 12, 2, 13)})`);
    assert.equal(run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 12, 3)}).id`), r.id, 'arrêté puis rejoint : le même défi reprend');
    assert.equal(run(`!!data.defis['${r.id}'].endedAt`), false);
    assert.equal(run(`defiMoisTotal(data.defis['${r.id}'], '2027-12')`), 30, 'ses reps restent comptées');
    // En retard (le 20) : ce qui reste, sur les 12 jours qui restent
    reset();
    r = run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 12, 20)})`);
    c = run(`data.defis['${r.id}']`);
    assert.equal(c.days, 12);
    assert.equal(c.goals[0].n, 250);
    assert.equal(run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2028, 1, 1)}).error`), 'closed', 'fermé le lendemain du dernier jour');
    assert.equal(run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 11, 30)}).error`), 'closed', 'pas avant le 1er');
    // Se ferme de lui-même le lendemain du dernier jour, comme tout défi à durée
    reset();
    r = run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 12, 1)})`);
    assert.equal(run(`defiCloseFinished(data, ${T(2027, 12, 31, 23)})`), 0);
    assert.equal(run(`defiCloseFinished(data, ${T(2028, 1, 1, 0)})`), 1);
  });

  test('défi du mois : cumul du mois, retard sur le rythme, lien gardé à la synchro et au nettoyage', () => {
    reset();
    const off = run(`defiMoisClean(${j(state())}).current`);
    const id = run(`defiMoisJoinLocal(data, ${j(off)}, ${T(2027, 12, 1)}).id`);
    run(`defiAdd(data, '${id}', 100, '2027-12-01', ${T(2027, 12, 1)})`);
    run(`defiAdd(data, '${id}', 50, '2027-12-02', ${T(2027, 12, 2)})`);
    run(`data.defis['${id}'].log['2028-01-01'] = [{ id: 'zz1', n: 500, at: 1 }]`);
    assert.equal(run(`defiMoisTotal(data.defis['${id}'], '2027-12')`), 150, 'seulement les jours du mois');
    // Le 3 : 2 jours écoulés, rythme 3 000 × 2 / 31 = 194 → 44 de retard
    assert.equal(run(`defiMoisBehind(${j(off)}, 150, '2027-12-03')`), 44);
    assert.equal(run(`defiMoisBehind(${j(off)}, 150, '2027-12-01')`), 0, 'le 1er : dans les temps');
    // Rejoint le 5 : pas en retard le 5 ; le 6, un jour sur les 27 qui restaient : 3 000 / 27 = 112
    assert.equal(run(`defiMoisBehind(${j(off)}, 0, '2027-12-05', '2027-12-05')`), 0, 'rejoint le jour même');
    assert.equal(run(`defiMoisBehind(${j(off)}, 0, '2027-12-06', '2027-12-05')`), 112);
    assert.equal(run(`defiMoisBehind(${j(off)}, 0, '2028-01-02', '2027-12-05')`), 3000, 'mois fini : tout l\'objectif');
    run('sanitizeData(data)');
    assert.equal(run(`data.defis['${id}'].official`), '2027-12', 'gardé au nettoyage');
    run(`data.defis['${id}'].official = 'pas un mois'; sanitizeData(data)`);
    assert.equal(run(`data.defis['${id}'].official`), undefined, 'lien illisible retiré');
    // Version d'avant (sans official) plus récente : le lien reste
    const a = { id: 'x1', name: 'Pompes', measure: 'reps', goals: [{ from: '2027-12-01', n: 97 }], start: '2027-12-01', days: 31, official: '2027-12', at: 10, log: {}, gone: [], pauses: [] };
    const b = { ...a, official: undefined, at: 20, goals: [{ from: '2027-12-01', n: 120 }] };
    for (const [l, r] of [[a, b], [b, a]]) {
      const m = run(`mergeDefis(${j({ x1: l })}, ${j({ x1: r })}, ${T(2027, 12, 5)}).x1`);
      assert.equal(m.official, '2027-12');
      assert.equal(m.goals[0].n, 120, 'les réglages les plus récents gagnent');
    }
  });

  test('défi du mois : bilan et textes', () => {
    const last = { month: '2027-12', measure: 'reps', goal: 3000, myTotal: 2850, participants: 1245, successPct: 62 };
    assert.equal(run(`defiMoisBilanText(${j(last)})`), `Tu as fait 2${NN}850 sur 3${NN}000, 62${NB}% des participants ont réussi.`);
    assert.equal(run(`defiMoisBilanText(${j({ ...last, participants: 1 })})`), `Tu as fait 2${NN}850 sur 3${NN}000.`, 'seul : pas de part');
    assert.equal(run('defiMoisAmount(55800, "time")'), `15${NB}h${NB}30`);
    assert.equal(run('defiMoisAmount(3360, "time")'), `56${NB}min`);
    assert.equal(run('defiMoisAmount(45, "time")'), `45${NB}s`);
    assert.equal(run('defiMoisParticipantsText(1245)'), `1${NN}245 participants`);
    assert.equal(run('defiMoisParticipantsText(1)'), '1 participant');
  });

  test('défi du mois : serveur simulé (rejoindre, cumul envoyé une fois, supprimé = quitter, serveur sans la migration)', async () => {
    reset();
    run('__dmSrv = { state: null, calls: [], fail: null }');
    run(`sb = { rpc: async (fn, args) => {
      __dmSrv.calls.push([fn, args]);
      if (__dmSrv.fail) return { data: null, error: __dmSrv.fail };
      if (fn === 'defi_mois_state') return { data: __dmSrv.state, error: null };
      if (fn === 'defi_mois_join') { __dmSrv.state.current.joined = true; __dmSrv.state.current.participants++; return { data: __dmSrv.state, error: null }; }
      return { data: null, error: null };
    } }; account.user = { id: 'u1' };`);
    run(`__dmSrv.state = ${j(state())}`);
    await run('defiMoisRefresh({ force: true })');
    assert.equal(run('defiMoisCurrent().participants'), 1245);
    // Rejoindre : participation, puis défi local relié
    const r = await run(`defiMoisJoin(${T(2027, 12, 3)})`);
    assert.equal(r.ok, true);
    assert.equal(run(`data.defis['${r.id}'].official`), '2027-12');
    assert.equal(run('defiMoisCurrent().joined'), true);
    assert.deepEqual(JSON.parse(run('JSON.stringify(__dmSrv.calls.find(c => c[0] === "defi_mois_join")[1])')), { month: '2027-12', board: false }, 'classement éteint par défaut');
    // Cumul envoyé une fois, puis seulement s'il change
    run(`defiAdd(data, '${r.id}', 40, '2027-12-03', ${T(2027, 12, 3)})`);
    await run(`defiMoisPush(${T(2027, 12, 3)})`);
    await run(`defiMoisPush(${T(2027, 12, 3)})`);
    const sent = () => JSON.parse(run('JSON.stringify(__dmSrv.calls.filter(c => c[0] === "defi_mois_progress").map(c => c[1]))'));
    assert.deepEqual(sent(), [{ month: '2027-12', total: 40 }], 'une seule fois');
    // Rien d'autre ne part : ni les jours, ni l'heure
    assert.deepEqual(Object.keys(sent()[0]).sort(), ['month', 'total']);
    // Défi relié recréé sur un appareil neuf (synchro pas encore arrivée) : jamais un total plus bas que celui du compte
    run('defiMois.pushed = {}; defiMois.state.current.myTotal = 500');
    await run(`defiMoisPush(${T(2027, 12, 3)})`);
    assert.equal(sent().length, 1, 'le cumul du compte n\'est pas remis à 40');
    // Une annulation faite ici, elle, part
    run(`defiMois.pushed['2027-12'] = 40; defiMois.state.current.myTotal = 40; defiAdd(data, '${r.id}', 5, '2027-12-03', ${T(2027, 12, 3)})`);
    await run(`defiMoisPush(${T(2027, 12, 3)})`);
    assert.deepEqual(sent().at(-1), { month: '2027-12', total: 45 });
    // Plafond comme le serveur : 2 000 par jour écoulé depuis qu'on a rejoint, plus un jour
    assert.equal(run(`defiMoisCap(defiMoisCurrent(), '2027-12-03', '2027-12-03')`), 4000);
    assert.equal(run(`defiMoisCap(defiMoisCurrent(), '2028-01-02', '2027-12-01')`), 62000, 'jamais plus que le mois');
    // 4 défis déjà en cours : refusé avant le serveur
    reset();
    run('account.user = { id: "u1" }; __dmSrv.calls = []');
    run(`__dmSrv.state = ${j(state())}; defiMois.state = defiMoisClean(__dmSrv.state)`);
    for (let i = 0; i < 4; i++) run(`defiCreate(data, { name: 'D${i}', goal: 10 }, ${T(2027, 12, 1)})`);
    assert.equal((await run(`defiMoisJoin(${T(2027, 12, 3)})`)).kind, 'full');
    assert.equal(run('__dmSrv.calls.length'), 0, 'aucun appel');
    // Défi relié supprimé : on quitte le défi du mois
    reset();
    run(`account.user = { id: "u1" }; __dmSrv.calls = []; __dmSrv.state = ${j(state())}; defiMois.state = defiMoisClean(__dmSrv.state)`);
    const r2 = await run(`defiMoisJoin(${T(2027, 12, 3)})`);
    run(`defiDelete(data, '${r2.id}', ${T(2027, 12, 4)})`);
    await run(`defiMoisPush(${T(2027, 12, 4)})`);
    assert.ok(run('__dmSrv.calls.some(c => c[0] === "defi_mois_leave" && c[1].month === "2027-12")'), 'participation retirée');
    assert.equal(run('defiMoisCurrent().joined'), false);
    // Autre compte : rien de l'état d'avant
    run('account.user = { id: "u2" }');
    assert.equal(run('defiMoisCurrent()'), null);
    // Serveur sans la migration : rien, et pas de nouvel appel avant 6 h
    run('account.user = { id: "u3" }; __dmSrv.calls = []; __dmSrv.fail = { code: "PGRST202", message: "Could not find the function public.defi_mois_state" }');
    await run('defiMoisRefresh({ force: true })');
    await run('defiMoisRefresh({ force: true })');
    assert.equal(run('__dmSrv.calls.length'), 1);
    assert.equal(run('defiMoisCurrent()'), null);
    // Erreurs du serveur traduites
    assert.equal(run('defiMoisErrorKind({ code: "P0001", message: "closed" })'), 'closed');
    assert.equal(run('defiMoisErrorKind({ message: "TypeError: Failed to fetch" })'), 'offline');
    run('sb = null; account.user = null; __dmSrv.fail = null');
  });
}
