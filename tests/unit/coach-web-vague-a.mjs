// ═══════════════════════════════════════════════════════════
//  Appli web du coach, vague A « tout remplir vite » (docs/COACH_WEB.md) : logique pure de js/desk/prog-edit-model.js
//  et des champs ajoutés à deskPgPatch (tempo, lien de démonstration), dans le contexte exact de la page (scripts de
//  coach-web/index.html, main.js excepté). Superset au format de l'app (ss consécutifs, ssBlocks), séances (ajout,
//  nom, suppression, copie), copie du programme, valeurs par défaut, même repos, liste collée (planParse de l'app).
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, assert, ROOT }) {
  const html = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => path.normalize(path.join('coach-web', m[1])));
  const store = new Map();
  const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, atob, btoa, TextEncoder, TextDecoder, crypto: globalThis.crypto,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    navigator: {}, addEventListener() {}, document: { querySelector: () => null, getElementById: () => null, addEventListener() {} } };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of files.filter(f => !f.endsWith('main.js'))) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const run = code => vm.runInContext(code, ctx);
  const J = o => JSON.stringify(o);
  // Séance de test : 4 exercices, clés d'écran posées (deskPgDraft)
  const mk = () => run(`deskPgDraft({ name: 'Force', sessions: [{ key: 'sA', label: 'Haut', color: '#8E8E93', exercises: [
    { name: 'Développé couché', sets: 4, repMin: 6, repMax: 8, rest: 150 }, { name: 'Rowing barre', sets: 4, repMin: 8, repMax: 10 },
    { name: 'Curl incliné haltères', sets: 3, repMin: 10, repMax: 12, ss: 'a' }, { name: 'Extension triceps poulie haute', sets: 3, repMin: 10, repMax: 12, ss: 'a' } ] }] })`);

  test('coach web vague A : moteur d\'import de l\'app chargé dans l\'ordre de l\'app, fichiers du site présents', () => {
    for (const f of ['../js/data/plan-parser.js', '../js/data/plan-table.js', '../js/data/plan-match.js', '../js/data/import-csv.js', 'js/desk/prog-edit-model.js', 'js/desk/prog-tools.js'])
      assert.ok(html.includes(`<script src="${f}"></script>`), f);
    assert.ok(html.includes('<link rel="stylesheet" href="css/desk-prog.css">'));
    assert.equal(store.size, 0, 'rien d\'écrit sur l\'appareil au chargement');
  });

  test('coach web vague A : superset créé et défait comme dans l\'app (ss consécutifs, jamais fondu avec un autre groupe)', () => {
    ctx.d = mk();
    const s = 'd.sessions[0]', k = i => run(`${s}.exercises[${i}]._k`);
    assert.equal(run(`deskPgLinked(${s}, '${k(0)}')`), false);
    assert.equal(run(`deskPgToggleLink(${s}, '${k(0)}')`), 'join');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1], [2, 3]]), 'deux groupes distincts, côte à côte');
    assert.notEqual(run(`${s}.exercises[0].ss`), run(`${s}.exercises[2].ss`), 'identifiant neuf : le groupe voisin reste à part');
    // Rowing + curl : les deux blocs ne font qu'un circuit de 4 (SS_MAX = 5)
    assert.equal(run(`deskPgToggleLink(${s}, '${k(1)}')`), 'join');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1, 2, 3]]));
    assert.equal(run(`ssKind(4)`), 'Circuit');
    // Défaire au milieu : coupé après Rowing, deux supersets
    assert.equal(run(`deskPgToggleLink(${s}, '${k(1)}')`), 'split');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1], [2, 3]]));
    // Défaire un superset de deux : plus aucun ss (ssNormalize)
    run(`deskPgToggleLink(${s}, '${k(0)}')`);
    assert.equal(run(`'ss' in ${s}.exercises[0] || 'ss' in ${s}.exercises[1]`), false);
    assert.equal(run(`deskPgCanLink(${s}, '${k(3)}')`), false, 'dernier exercice : rien à enchaîner');
    // Format envoyé : cleanSentProgramme garde les groupes
    const sent = run(`deskPgPayload(d, 'w_test').data.sessions[0].exercises.map(e => e.ss || null)`);
    assert.equal(J(sent.map(Boolean)), J([false, false, true, true]));
  });

  test('coach web vague A : circuit plein (5) refusé, défaire toujours permis', () => {
    ctx.d = run(`deskPgDraft({ name: 'C', sessions: [{ key: 'sA', label: 'C', exercises: [1, 2, 3, 4, 5, 6].map(i => ({ name: 'Exo ' + i, sets: 3, ss: i <= 5 ? 'z' : undefined })) }] })`);
    const s = 'd.sessions[0]';
    assert.equal(run(`deskPgCanLink(${s}, ${s}.exercises[4]._k)`), false);
    assert.equal(run(`deskPgToggleLink(${s}, ${s}.exercises[4]._k)`), null);
    assert.equal(run(`deskPgToggleLink(${s}, ${s}.exercises[3]._k)`), 'split');
  });

  test('coach web vague A : séances ajoutées, renommées, supprimées, dupliquées ; programme dupliqué', () => {
    ctx.d = mk();
    const s1 = run('deskPgAddSession(d)');
    assert.equal(s1.label, 'Séance A', 'premier nom libre');
    assert.match(s1.key, /^s[A-Z0-9]+$/);
    assert.equal(run(`deskPgRenameSession(d.sessions[1], '   Jambes   lourdes ')`), true);
    assert.equal(run('d.sessions[1].label'), 'Jambes lourdes');
    assert.equal(run(`deskPgRenameSession(d.sessions[1], '  ')`), false, 'jamais vide');
    assert.equal(run(`deskPgRenameSession(d.sessions[1], 'x'.repeat(60))`), true);
    assert.equal(run('d.sessions[1].label.length'), 40);
    const c = run('deskPgCopySession(d, 0)');
    assert.equal(c.at, 1);
    assert.equal(run('d.sessions[1].label'), 'Haut (copie)');
    assert.equal(run('new Set(d.sessions.map(s => s.key)).size'), 3, 'clés uniques');
    assert.equal(J(run('d.sessions[1].exercises.map(e => e.name)')), J(run('d.sessions[0].exercises.map(e => e.name)')));
    assert.equal(run('d.sessions[1].exercises.some(e => d.sessions[0].exercises.some(f => f._k === e._k))'), false, 'clés d\'écran neuves');
    run('d.sessions[1].exercises[0].sets = 9');
    assert.equal(run('d.sessions[0].exercises[0].sets'), 4, 'copie indépendante');
    assert.equal(run(`deskPgCopyName('x'.repeat(40))`).length, 40);
    assert.equal(run('deskPgRemoveSession(d, 1).label'), 'Haut (copie)');
    assert.equal(run('deskPgRemoveSession(d, 0) && deskPgRemoveSession(d, 0)'), null, 'il reste toujours une séance');
    // Jusqu'à DESK_PG_SESS_MAX séances
    ctx.d = mk();
    for (let i = 0; i < 10; i++) run('deskPgAddSession(d)');
    assert.equal(run('d.sessions.length'), run('DESK_PG_SESS_MAX'));
    assert.equal(run('deskPgCopySession(d, 0)'), null);
    // Programme déjà envoyé : une séance supprimée chez le coach reste en retrait chez l'élève ; sa clé n'est jamais reprise
    ctx.d = mk();
    run('deskPgAddSession(d, true)');   // sB, programme pas encore envoyé : lettres
    assert.equal(run('d.sessions[1].key'), 'sB');
    run('deskPgRemoveSession(d, 1)');
    const k2 = run('deskPgAddSession(d, false).key'), k3 = run('deskPgCopySession(d, 0, false).s.key');
    assert.ok(k2 !== 'sB' && k3 !== 'sB' && k2 !== k3, `clés neuves ${k2} ${k3}`);
    assert.match(k2, run('SESSION_CAT_RE'));
        // Programme dupliqué : identifiant w_, nom « (copie) », mêmes séances, accepté par l'app
    ctx.d = mk();
    const p = run('deskPgCopyProgramme(d, 1764000000000, 0.5)');
    assert.match(p.id, run('COACH_PROG_ID_RE'));
    assert.ok(p.id.startsWith('w_'));
    assert.equal(p.data.name, 'Force (copie)');
    ctx.p = p;
    assert.equal(run(`deskPgPayload(p.data, p.id).ok`), true);
    assert.equal(run('d.name'), 'Force', 'l\'original ne bouge pas');
  });

  test('coach web vague A : tempo et lien de démonstration (https seulement) au format de l\'app', () => {
    ctx.d = mk();
    const e = 'd.sessions[0].exercises[0]';
    assert.equal(run(`deskPgPatch(${e}, 'tempo', '3 1 1 0')`), true);
    assert.equal(run(`${e}.tempo`), '3-1-1-0');
    assert.equal(run(`deskPgPatch(${e}, 'tempo', 'vite')`), false, 'illisible : refusé, l\'ancien reste');
    assert.equal(run(`${e}.tempo`), '3-1-1-0');
    run(`deskPgPatch(${e}, 'tempo', '')`);
    assert.equal(run(`'tempo' in ${e}`), false);
    for (const bad of ['http://youtu.be/x', 'javascript:alert(1)', 'data:text/html,x', '//youtu.be/x', 'https://exemple', 'https://a.com/a b', 'https://user@a.com/'])
      assert.equal(run(`deskPgPatch(${e}, 'demo', ${J(bad)})`), false, bad);
    assert.equal(run(`deskPgPatch(${e}, 'demo', 'https://www.instagram.com/reel/abc/')`), true);
    assert.equal(run(`cleanDemoUrl('HTTPS://youtu.be/x')`), 'https://youtu.be/x', 'préfixe en minuscules (openOutside)');
    assert.equal(J(run(`demoUrlInput('youtu.be/x')`)), J({ ok: true, url: 'https://youtu.be/x' }), 'même saisie que l\'app');
    const out = run(`deskPgPayload(d, 'w_t').data.sessions[0].exercises[0]`);
    assert.equal(out.demo, 'https://www.instagram.com/reel/abc/');
    assert.equal(run(`cleanSentProgramme({ name: 'x', sessions: [{ key: 'a', label: 'a', exercises: [{ name: 'Squat', sets: 3, demo: 'http://x.com/v' }] }] }).sessions[0].exercises[0].demo`), undefined, 'reçu : http retiré');
    run(`deskPgPatch(${e}, 'demo', '')`);
    assert.equal(run(`'demo' in ${e}`), false);
  });

  test('coach web vague A : valeurs par défaut du coach et même repos pour la séance', () => {
    assert.equal(J(run('deskPgCleanDefaults(null)')), J({ sets: 3, repMin: 8, repMax: 12, rest: null }), 'celles de l\'app');
    assert.equal(J(run(`deskPgCleanDefaults({ sets: '4', repMin: '6', repMax: '10', rest: '120' })`)), J({ sets: 4, repMin: 6, repMax: 10, rest: 120 }));
    assert.equal(J(run(`deskPgCleanDefaults({ sets: 99, repMin: null, repMax: 5, rest: 5 })`)), J({ sets: 10, repMin: null, repMax: 5, rest: 10 }), 'bornes, reps fixes');
    assert.equal(run(`deskPgCleanDefaults({ repMin: 12, repMax: 10 }).repMin < 10`), true, 'bas au-dessus du haut : ramené sous le haut');
    const e = run(`deskPgNewExercise('Squat', deskPgCleanDefaults({ sets: 5, repMin: null, repMax: 5, rest: 180 }))`);
    assert.equal(J([e.sets, e.repFixed, e.repMax, e.rest, 'repMin' in e]), J([5, true, 5, 180, false]));
    const g = run(`deskPgNewExercise('Gainage planche')`);
    assert.equal(run(`measureOf(${J(g)})`), 'time');
    assert.equal('repMax' in g || 'repFixed' in g, false, 'maintien : pas de reps');
    assert.equal(run(`deskPgDefaultsText(deskPgCleanDefaults({ sets: 4, repMin: 6, repMax: 10, rest: 120 }))`), '4 × 6 à 10, repos 2:00');
    ctx.d = mk();
    assert.equal(run(`deskPgRestAll(d.sessions[0], '90')`), 4);
    assert.equal(J(run('d.sessions[0].exercises.map(e => e.rest)')), J([90, 90, 90, 90]));
    assert.equal(run(`deskPgRestAll(d.sessions[0], '90')`), 0, 'déjà ce repos');
    run(`deskPgRestAll(d.sessions[0], '')`);
    assert.equal(run(`d.sessions[0].exercises.some(e => 'rest' in e)`), false, 'repos de l\'élève');
  });

  test('coach web vague A : liste collée lue par le moteur de l\'app (Excel, texte, séances, supersets, défauts)', () => {
    const def = 'deskPgCleanDefaults({ sets: 4, repMin: 6, repMax: 10, rest: 120 })';
    ctx.t = 'Exercice\tSéries\tReps\tRepos\nDéveloppé couché\t4\t6-8\t2 min\nRowing barre\t3\t10\t90 s\nA1 Curl haltères\t3\t12\t\nA2 Extension triceps poulie\t3\t12\t60 s\nMachin inventé\t\t\t';
    const r = run(`deskPgFromText(t, ${def})`);
    assert.equal(r.sessions.length, 1);
    const xs = r.sessions[0].exercises;
    assert.equal(xs[0].name, 'Développé couché barre');
    assert.equal(J([xs[0].sets, xs[0].repMin, xs[0].repMax, xs[0].rest]), J([4, 6, 8, 120]));
    assert.equal(J([xs[1].sets, xs[1].repFixed, xs[1].repMax, xs[1].rest]), J([3, true, 10, 90]));
    assert.ok(xs[2]._ss && xs[2]._ss === xs[3]._ss, 'A1 / A2 : superset lu');
    const odd = xs.find(e => e.name === 'Machin inventé');
    if (odd) assert.equal(J([odd.sets, odd.repMin, odd.repMax, odd.rest]), J([4, 6, 10, 120]), 'rien de dit : valeurs du coach');
    // Insertion : identifiants de groupe libres dans la séance, en fin de séance, 40 au plus
    ctx.d = mk();
    ctx.r = r;
    const n = run('deskPgInsert(d.sessions[0], r.sessions[0].exercises)');
    assert.equal(n, r.n);
    const blocks = run('ssBlocks(d.sessions[0].exercises).filter(b => b.length > 1)');
    assert.equal(J(blocks), J([[2, 3], [6, 7]]), 'deux supersets séparés : celui d\'avant, celui collé');
    assert.equal(run(`d.sessions[0].exercises.some(e => '_ss' in e)`), false);
    assert.equal(run(`deskPgPayload(d, 'w_t').ok`), true, 'accepté par l\'app');
    // Plusieurs séances lues : chacune devient une séance du programme
    ctx.t2 = 'Push\nDéveloppé couché 4x8\nDips 3x10\nPull\nTractions 4x6\nRowing barre 4x10 90s\nJambes\nSquat 5x5';
    const r2 = run(`deskPgFromText(t2, ${def})`);
    assert.equal(J(r2.sessions.map(s => s.label)), J(['Push', 'Pull', 'Jambes']));
    ctx.r2 = r2;
    assert.equal(run('deskPgInsertSessions(d, r2.sessions)'), 3);
    assert.equal(J(run('d.sessions.map(s => s.label)')), J(['Haut', 'Push', 'Pull', 'Jambes']));
    assert.equal(run('new Set(d.sessions.map(s => s.key)).size'), 4);
    // Vide, trop long : rien, coupé
    assert.equal(run(`deskPgFromText('   ', ${def}).n`), 0);
    ctx.big = Array.from({ length: 60 }, (_, i) => `Squat ${i} 3x8`).join('\n');
    assert.ok(run(`deskPgFromText(big, ${def}).sessions[0].exercises.length`) <= 40);
  });
}
