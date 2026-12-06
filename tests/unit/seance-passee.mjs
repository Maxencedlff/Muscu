// Séance passée (js/features/add-session.js) : brouillon gardé sur l'appareil, séries gardées quand la séance type
// change, « Reprendre la dernière séance » fidèle, modification sans perte, délai de récupération, séance
// d'aujourd'hui jamais dans le futur. Erreurs trouvées par la chasse de la nuit du 06/12/2026.
// Le fichier est chargé dans le contexte commun ; routeur et rendu sont remplacés par des doublures.
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, reset, assert, sameJSON, ROOT }) {
  run(fs.readFileSync(path.join(ROOT, 'js/features/add-session.js'), 'utf8'));
  // Doublures posées le temps de chaque test, puis retirées (les autres tests gardent les vraies globales)
  const STUBS = ['currentView', 'render', 'navigate', 'routeTo', 'goBack', 'haptic', 'accessGate', '$', 'navBar', 'icon'];
  const stub = () => run(`globalThis.__saved = {}; for (const k of ${JSON.stringify(STUBS)}) { try { __saved[k] = eval(k); } catch { __saved[k] = undefined; } }
    globalThis.__view = 'add-session';
    currentView = () => __view; render = () => {}; navigate = v => { __view = v; addSessionEnter('push'); };
    routeTo = v => { addSessionLeave(); __view = v; }; goBack = () => { addSessionLeave(); __view = 'history'; };
    haptic = () => {}; accessGate = async () => true; $ = () => null; navBar = () => ''; icon = () => ''; document.querySelectorAll = () => []; if (!('histFilter' in globalThis)) globalThis.histFilter = 'all';
    globalThis.sessionStorage ||= new localStorage.constructor();`);
  const unstub = () => run(`delete document.querySelectorAll; for (const [k, v] of Object.entries(__saved)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }`);
  const t = (name, fn) => test(name, async () => { stub(); try { await fn(); } finally { unstub(); } });
  const act = (name, dataset = {}) => run(`handleAction(null, { dataset: ${JSON.stringify(dataset)} }, ${JSON.stringify(name)})`);
  const DAY = 86400e3;

  // Dernière séance Pousser : échauffement 10 × 10 puis série de travail ; Tirer : rowing unilatéral noté par bras
  function seed() {
    reset();
    const push = run(`data.programmes.ppl.exercises.push.map(e => ({ id: e.id, name: e.name }))`);
    const pull = run(`data.programmes.ppl.exercises.pull.map(e => ({ id: e.id, name: e.name }))`);
    const t = Date.now() - 2 * DAY;
    run(`data.history = [
      { id: 'hpull', programme: 'ppl', category: 'pull', date: ${t + 3600e3}, exercises: [
        { exId: ${JSON.stringify(run(`exIdOf(data.programmes.ppl.exercises.pull[0])`))}, name: ${JSON.stringify(pull[0].name)}, sideFirst: 'droit',
          presc: { kg: [30, 30], lo: 8, hi: 10 },
          sets: [{ weight: '30', reps: '10', side2: { weight: '30', reps: '9' } }, { weight: '30', reps: '10', side2: { weight: '30', reps: '8' } }] }] },
      { id: 'hpush', programme: 'ppl', category: 'push', date: ${t}, exercises: [
        { exId: ${JSON.stringify(run(`exIdOf(data.programmes.ppl.exercises.push[0])`))}, name: ${JSON.stringify(push[0].name)},
          sets: [{ weight: '10', reps: '10', warmup: true }, { weight: '32.5', reps: '8' }] }] }];
      data.programmes.ppl.timers = { pull: ${t + 3600e3}, push: ${t} };`);
    return { push, pull };
  }
  async function open(cat) {
    run(`__view = 'history'`);
    await act('go-add-session');
    if (cat && run('addCat') !== cat) await act('add-cat', { cat });
  }
  // Saisie dans un champ : recopie dans addSets puis écriture du brouillon, comme l'écouteur input de js/app/init.js
  const type = (exid, si, field, v) => run(`addSets[${JSON.stringify(exid)}][${si}].${field} = ${JSON.stringify(v)}; persistAddDraft();`);

  t('séance passée : brouillon dans localStorage, gardé quand iOS relance l\'app (sessionStorage vide)', async () => {
    const { push } = seed();
    await open('push');
    type(push[0].id, 0, 'weight', '82.5'); type(push[0].id, 0, 'reps', '8');
    assert.ok(run(`localStorage.getItem(ADD_DRAFT_KEY)`), 'brouillon écrit sur l\'appareil');
    // Relance : mémoire et sessionStorage perdus, localStorage gardé
    run(`sessionStorage.clear(); addSets = {}; addPrev = {}; addCat = 'legs';`);
    assert.equal(run('restoreAddDraft()'), true);
    assert.equal(run(`addSets[${JSON.stringify(push[0].id)}][0].reps`), '8');
    assert.equal(run(`addCat`), 'push');
  });

  t('séance passée : la dernière valeur tapée est dans le brouillon (plus de saisie de retard)', async () => {
    const { push } = seed();
    await open('push');
    type(push[0].id, 0, 'weight', '30'); type(push[0].id, 0, 'reps', '10');
    type(push[0].id, 1, 'weight', '30'); type(push[0].id, 1, 'reps', '9');
    const d = JSON.parse(run(`localStorage.getItem(ADD_DRAFT_KEY)`));
    assert.equal(d.addSets[push[0].id][1].reps, '9');
    // L'écouteur de add-session.js qui écrivait avant la recopie n'existe plus : seul init.js l'écrit, après
    const init = fs.readFileSync(path.join(ROOT, 'js/app/init.js'), 'utf8');
    assert.match(init, /if \(action === 'add-notes-input'\) addNotes = e\.target\.value;\s*persistAddDraft\(\);/);
    assert.ok(!/addEventListener\('input'/.test(fs.readFileSync(path.join(ROOT, 'js/features/add-session.js'), 'utf8')));
  });

  t('séance passée : « Reprendre la dernière séance » écrit le brouillon, et la reprise garde les indications', async () => {
    const { push } = seed();
    await open('push');
    await act('add-copy-prev');
    run('persistAddDraft()');   // finally du clic (js/app/init.js)
    assert.ok(run(`localStorage.getItem(ADD_DRAFT_KEY)`), 'brouillon écrit après le geste');
    run(`addPrev = {}; addSets = {};`);
    assert.equal(run('restoreAddDraft()'), true);
    assert.equal(run(`addPrev[${JSON.stringify(push[0].id)}].length`), 2, 'indications de la dernière séance recalculées');
    assert.equal(run(`renderAddSession().includes('add-copy-prev')`), true, 'bouton « Reprendre » toujours là');
    // Écran quitté : brouillon effacé
    run(`routeTo('history')`);
    assert.equal(run(`localStorage.getItem(ADD_DRAFT_KEY)`), null);
  });

  t('séance passée : changer de séance type garde les séries tapées (Pousser → Tirer → Pousser)', async () => {
    const { push } = seed();
    await open('push');
    type(push[0].id, 0, 'weight', '30'); type(push[0].id, 0, 'reps', '10');
    await act('add-cat', { cat: 'pull' });
    assert.ok(run(`addExtras.some(x => x.name === ${JSON.stringify(push[0].name)})`), 'gardées en exercice ajouté sur Tirer');
    await act('add-cat', { cat: 'push' });
    sameJSON(run(`[addSets[${JSON.stringify(push[0].id)}][0].weight, addSets[${JSON.stringify(push[0].id)}][0].reps]`), ['30', '10'], 'revenues sur l\'exercice du programme');
    assert.equal(run('addExtras.length'), 0, 'pas de doublon');
  });

  t('séance passée : « Reprendre » garde l\'échauffement et le second bras', async () => {
    const { push, pull } = seed();
    await open('push');
    await act('add-copy-prev');
    sameJSON(run(`addSets[${JSON.stringify(push[0].id)}][0]`), { weight: '10', reps: '10', warmup: true });
    const ex = run('pastSessionExercises()')[0];
    assert.equal(ex.sets[0].warmup, true, 'échauffement enregistré comme tel');
    await act('add-cat', { cat: 'pull' });
    await act('add-copy-prev');
    sameJSON(run(`addSets[${JSON.stringify(pull[0].id)}][1].side2`), { weight: '30', reps: '8' });
  });

  t('séance passée : modifier sans rien changer garde le premier bras et la charge prescrite', async () => {
    seed();
    run(`__view = 'history'`);
    await act('edit-session', { id: 'hpull' });
    await act('save-past-session');
    const e = run(`data.history.find(h => h.id === 'hpull').exercises[0]`);
    assert.equal(e.sideFirst, 'droit');
    sameJSON(e.presc, { kg: [30, 30], lo: 8, hi: 10 });
    sameJSON(e.sets[0].side2, { weight: '30', reps: '9' });
  });

  t('séance passée : redater une séance recule le délai de récupération', async () => {
    seed();
    const before = run('data.programmes.ppl.timers.pull');
    run(`__view = 'history'`);
    await act('edit-session', { id: 'hpull' });
    run(`addDate = localISO(Date.now() - 6 * ${DAY})`);
    await act('save-past-session');
    const after = run('data.programmes.ppl.timers.pull');
    assert.ok(after < before, 'délai recalé sur la séance redatée');
    assert.equal(after, run(`data.history.find(h => h.id === 'hpull').date`));
  });

  t('séance passée : datée d\'aujourd\'hui, jamais après maintenant', async () => {
    const { push } = seed();
    await open('push');
    type(push[0].id, 0, 'reps', '8');
    // 8 h du matin, ou un peu avant maintenant (horloge du contexte figée le temps de l'enregistrement)
    const eight = Math.min(new Date(new Date().setHours(8, 0, 0, 0)).getTime(), Date.now() - 60e3);
    run(`Date.__now = Date.now; Date.now = () => ${eight};`);
    try { await act('save-past-session'); } finally { run('Date.now = Date.__now'); }
    const h = run(`data.history.filter(h => h.id !== 'hpull' && h.id !== 'hpush')[0]`);
    assert.equal(h.date, eight, 'saisie à 8 h : datée de 8 h, pas de midi');
    assert.equal(run('data.programmes.ppl.timers.push'), eight, 'récupération comptée depuis l\'heure de saisie');
  });
}
