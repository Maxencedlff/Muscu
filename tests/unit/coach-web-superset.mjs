// ═══════════════════════════════════════════════════════════
//  Appli web du coach : superset créé et défait sur le site (« Enchaîner avec le suivant ») et séance renommée
//  (js/desk/prog-model.js), dans le contexte exact de la page (scripts de coach-web/index.html, main.js excepté).
//  Format : celui de l'app (des exercices consécutifs de même `ss`, js/data/supersets.js), passé par coachSentPayload.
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
  // Séance de test : 4 exercices, les deux derniers déjà en superset (ss 'a'), clés d'écran posées (deskPgDraft)
  const mk = () => run(`deskPgDraft({ name: 'Force', sessions: [{ key: 'sA', label: 'Haut', color: '#8E8E93', exercises: [
    { name: 'Développé couché', sets: 4, repMin: 6, repMax: 8, rest: 150 }, { name: 'Rowing barre', sets: 4, repMin: 8, repMax: 10 },
    { name: 'Curl incliné haltères', sets: 3, repMin: 10, repMax: 12, ss: 'a' }, { name: 'Extension triceps poulie haute', sets: 3, repMin: 10, repMax: 12, ss: 'a' } ] }] })`);

  test('coach web superset : créé et défait comme dans l\'app (ss consécutifs, jamais fondu avec un autre groupe)', () => {
    ctx.d = mk();
    const s = 'd.sessions[0]', k = i => run(`${s}.exercises[${i}]._k`);
    assert.equal(run(`deskPgLinked(${s}, '${k(0)}')`), false);
    assert.equal(run(`deskPgToggleLink(${s}, '${k(0)}')`), 'join');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1], [2, 3]]), 'deux groupes distincts, côte à côte');
    assert.notEqual(run(`${s}.exercises[0].ss`), run(`${s}.exercises[2].ss`), 'identifiant neuf : le groupe voisin reste à part');
    assert.match(run(`${s}.exercises[0].ss`), run('SS_ID_RE'), 'identifiant au format de l\'app');
    // Rowing + curl : les deux blocs ne font qu'un circuit de 4 (SS_MAX = 5)
    assert.equal(run(`deskPgToggleLink(${s}, '${k(1)}')`), 'join');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1, 2, 3]]));
    // Défaire au milieu : coupé après Rowing, deux supersets
    assert.equal(run(`deskPgToggleLink(${s}, '${k(1)}')`), 'split');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1], [2, 3]]));
    // Défaire un superset de deux : plus aucun ss (ssNormalize)
    assert.equal(run(`deskPgToggleLink(${s}, '${k(0)}')`), 'split');
    assert.equal(run(`'ss' in ${s}.exercises[0] || 'ss' in ${s}.exercises[1]`), false);
    assert.equal(run(`deskPgCanLink(${s}, '${k(3)}')`), false, 'dernier exercice : rien à enchaîner');
    assert.equal(run(`deskPgToggleLink(${s}, '${k(3)}')`), null);
    // Format envoyé : coachSentPayload (même nettoyage que l'app) garde les groupes, sans clé d'écran
    run(`deskPgToggleLink(${s}, '${k(0)}')`);
    const sent = run(`deskPgPayload(d, 'w_test')`);
    assert.equal(sent.ok, true);
    const xs = sent.data.sessions[0].exercises;
    assert.ok(xs[0].ss && xs[0].ss === xs[1].ss && xs[2].ss && xs[2].ss === xs[3].ss && xs[0].ss !== xs[2].ss, J(xs.map(e => e.ss)));
    assert.equal(xs.some(e => '_k' in e), false);
    // Relu par l'app comme un programme reçu : mêmes groupes
    ctx.sent = sent.data;
    assert.equal(J(run('ssBlocks(cleanSentProgramme(sent).sessions[0].exercises)')), J([[0, 1], [2, 3]]));
  });

  test('coach web superset : circuit plein (5) refusé, défaire toujours permis', () => {
    ctx.d = run(`deskPgDraft({ name: 'C', sessions: [{ key: 'sA', label: 'C', exercises: [1, 2, 3, 4, 5, 6].map(i => ({ name: 'Exo ' + i, sets: 3, ss: i <= 5 ? 'z' : undefined })) }] })`);
    const s = 'd.sessions[0]';
    assert.equal(run(`deskPgCanLink(${s}, ${s}.exercises[4]._k)`), false);
    assert.equal(run(`deskPgToggleLink(${s}, ${s}.exercises[4]._k)`), null);
    assert.equal(run(`deskPgToggleLink(${s}, ${s}.exercises[3]._k)`), 'split');
    assert.equal(J(run(`ssBlocks(${s}.exercises)`)), J([[0, 1, 2, 3], [4], [5]]));
  });

  test('coach web : séance renommée (40 caractères, jamais vide, clé gardée)', () => {
    ctx.d = mk();
    assert.equal(run(`deskPgRenameSession(d.sessions[0], '   Push   lourd ')`), true);
    assert.equal(run('d.sessions[0].label'), 'Push lourd');
    assert.equal(run('d.sessions[0].key'), 'sA', 'clé gardée : l\'élève garde son historique');
    assert.equal(run(`deskPgRenameSession(d.sessions[0], '  ')`), false, 'jamais vide');
    assert.equal(run(`deskPgRenameSession(d.sessions[0], 'Push lourd')`), false, 'même nom : rien ne change');
    assert.equal(run(`deskPgRenameSession(d.sessions[0], 'x'.repeat(60))`), true);
    assert.equal(run('d.sessions[0].label.length'), 40);
    assert.equal(run(`deskPgPayload(d, 'w_t').data.sessions[0].label`), 'x'.repeat(40));
  });
}
