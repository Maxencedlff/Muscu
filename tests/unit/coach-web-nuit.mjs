// ═══════════════════════════════════════════════════════════
//  Appli web du coach : erreurs trouvées par la chasse de la nuit du 05/12/2026 (logique pure, contexte exact de la
//  page : scripts de coach-web/index.html, main.js excepté).
//  - Fin de phase : « finit demain » pour une phase dont le dernier jour est demain (daysLeft compte aujourd'hui).
//  - Bilan mensuel : jamais « Le 32 » ni « Le 35 » pour le rappel et la date limite.
//  - Programme écrit pour un élève et envoyé à plusieurs : son pseudo ne part pas chez les autres.
//  - Séance vide ajoutée en trop à un programme créé sur le site : retirée.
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
  const NOW = run('new Date(2026, 10, 24, 15).getTime()');   // mardi 24/11/2026

  test('coach web nuit : fin de phase annoncée le bon jour (aujourd\'hui, demain, dans N jours)', () => {
    assert.equal(run('deskEndsIn(1)'), 'aujourd\'hui');
    assert.equal(run('deskEndsIn(2)'), 'demain');
    assert.equal(run('deskEndsIn(5)'), 'dans 4 jours');
    // Force d'une semaine commencée le 19/11 : dernier jour le 25/11 (demain) ; Mini cut jusqu'au 28/11
    const force = { id: 1, goal: 'cut', start: '2026-11-19', weeks: 1 }, cut = { id: 2, goal: 'cut', start: '2026-11-22', weeks: 1 };
    const items = run(`deskPlanningItems([{ id: 'h', name: 'hugo', phase: { phase: ${J(force)} } }, { id: 'i', name: 'ines', phase: { phase: ${J(cut)} } }], ${NOW})`);
    assert.match(items[0].text, /, finit demain$/, items[0].text);
    assert.match(items[1].text, /, finit dans 4 jours$/, items[1].text);
    assert.equal(run(`new Date(${items[1].when}).getDate()`), 28);
    assert.equal(run(`deskPhaseTodo([${J(force)}], ${NOW}).text`), 'Fin de phase demain : prévoir la suite');
    assert.equal(run(`deskPhaseTodo([{ id: 3, goal: 'cut', start: '2026-11-18', weeks: 1 }], ${NOW}).text`), 'Fin de phase aujourd\'hui : prévoir la suite');
  });

  test('coach web nuit : bilan mensuel, rappel et date limite toujours de vraies dates', () => {
    const b = { freq: 'month', weekday: 0, monthday: 28, send_hour: 18, remind_after_h: 24, due_after_h: 48 };
    const texts = [24, 48, 72, 120].map(h => run(`deskCkWhenText(${J(b)}, ${h})`));
    assert.deepEqual(texts, ['Le lendemain, 18 h', '2 jours après l\'envoi, 18 h', '3 jours après l\'envoi, 18 h', '5 jours après l\'envoi, 18 h']);
    assert.ok(!texts.some(t => /Le (29|3\d)/.test(t)), J(texts));
    assert.equal(run(`deskCkWhenText(${J({ ...b, monthday: 25 })}, 72)`), 'Le 28, 18 h', 'jour qui existe dans tous les mois : la date');
    assert.equal(run(`deskCkWhenText(${J({ ...b, monthday: 1 })}, 12)`), 'Le 2, 6 h');
  });

  test('coach web nuit : programme envoyé à plusieurs, le pseudo de l\'élève d\'origine ne part pas chez les autres', () => {
    const draft = { name: 'Programme de hugo', sessions: [{ key: 'sA', label: 'Séance A', color: '#8E8E93', exercises: [{ name: 'Squat', sets: 3, repMin: 8, repMax: 12 }] }] };
    assert.equal(run(`deskPgForOther(${J(draft)}, null, { from: 'hugo', to: 'nathan' }).name`), 'Programme de nathan');
    assert.equal(run(`deskPgForOther(${J({ ...draft, name: 'Hugo force 4 jours' })}, null, { from: 'hugo', to: 'camille' }).name`), 'camille force 4 jours');
    assert.equal(run(`deskPgForOther(${J({ ...draft, name: 'Programme d\'automne' })}, null, { from: 'tom', to: 'lea' }).name`), 'Programme d\'automne', 'pseudo en mot entier seulement');
    assert.equal(run(`deskPgForOther(${J({ ...draft, name: 'Sèche 4 jours' })}, null, { from: 'hugo', to: 'lea' }).name`), 'Sèche 4 jours');
    assert.equal(run(`deskPgForOther(${J(draft)}, null).name`), 'Programme de hugo', 'sans pseudos : le nom tel quel');
  });

  test('coach web : pseudo collé à un tiret, un tiret bas ou un chiffre, remplacé ; un autre mot jamais coupé', () => {
    const name = (n, from, to) => run(`deskPgNameFor(${J(n)}, ${J(from)}, ${J(to)})`);
    assert.equal(name('Force-hugo', 'hugo', 'nathan'), 'Force-nathan');
    assert.equal(name('hugo_ppl', 'hugo', 'nathan'), 'nathan_ppl');
    assert.equal(name('PPL hugo2', 'hugo', 'nathan'), 'PPL nathan2');
    assert.equal(name('PPL 2hugo', 'hugo', 'nathan'), 'PPL 2nathan');
    assert.equal(name('Hugo.force', 'hugo', 'lea'), 'lea.force');
    assert.equal(name('hugo-hugo', 'hugo', 'lea'), 'lea-lea', 'chaque occurrence');
    assert.equal(name('Programme d\'automne', 'tom', 'lea'), 'Programme d\'automne');
    assert.equal(name('Hugolin force', 'hugo', 'lea'), 'Hugolin force', 'mot plus long : intact');
    assert.equal(name('Bras-tomate', 'tom', 'lea'), 'Bras-tomate');
    assert.equal(name('Hugoé PPL', 'hugo', 'lea'), 'Hugoé PPL', 'lettre accentuée collée : intact');
    assert.equal(name('PPL hugo23', 'hugo2', 'lea'), 'PPL hugo23', 'pseudo finissant par un chiffre : pas dans un nombre plus long');
    assert.equal(name('PPL hugo2_v1', 'hugo2', 'lea'), 'PPL lea_v1');
    assert.equal(name('PPL (a+b)', 'a+b', 'lea'), 'PPL (lea)', 'caractères spéciaux du pseudo échappés');
  });

  test('coach web : toast de l\'envoi à plusieurs, le nom réellement envoyé', () => {
    assert.equal(run('deskPgSentToast(["Push Pull Legs", "Push Pull Legs"])'), '« Push Pull Legs » envoyé à 2 élèves');
    assert.equal(run('deskPgSentToast(["Programme de hugo"])'), '« Programme de hugo » envoyé à 1 élève');
    assert.equal(run('deskPgSentToast(["Programme de hugo", "Programme de nathan"])'), 'Programme envoyé à 2 élèves, au nom de chacun');
    assert.equal(run('deskPgSentToast([])'), '');
    // L'envoi relève le nom de chaque charge utile envoyée, pas pg.draft relu après coup
    const src = fs.readFileSync(path.join(ROOT, 'coach-web/js/desk/programme.js'), 'utf8');
    const fn = src.slice(src.indexOf('async function deskPgSendMany'), src.indexOf('async function deskPgReady'));
    assert.ok(/deskPgSentToast\(res\.sent\.map/.test(fn), 'toast tiré des noms envoyés');
    assert.ok(!/deskToast\([^)]*pg\.draft\.name/.test(fn), 'jamais pg.draft.name relu après l\'envoi');
  });

  test('coach web nuit : séance vide d\'un programme créé sur le site, retirée', () => {
    run('window.__d = deskPgBlank(\'hugo\', 0, 0).data; deskPgAddSession(__d); __d.sessions[0].exercises.push(deskPgNewExercise(\'Squat\'));');
    assert.equal(run('deskPgRemoveEmptySession(__d, 0)'), null, 'une séance avec des exercices reste');
    assert.equal(run('deskPgRemoveEmptySession(__d, 1).label'), 'Séance B');
    assert.equal(run('__d.sessions.length'), 1);
    assert.equal(run('deskPgEmptySession(__d)'), null, 'plus rien ne bloque l\'envoi');
    run('__d.sessions[0].exercises = []');
    assert.equal(run('deskPgRemoveEmptySession(__d, 0)'), null, 'jamais la dernière séance');
  });
}
