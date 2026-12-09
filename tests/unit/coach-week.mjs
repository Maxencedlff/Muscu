// Fiche d'un élève, « Cette semaine » (js/data/coach-week.js, docs/COACH_FICHE_ELEVE.md) : semaine du calendrier depuis
// lundi (minuit, changement d'heure), habitude seulement si les 3 semaines d'avant sont reçues, meilleure série et flèche
// de chaque exercice de la dernière séance, 60 exercices, fin de phase à prévoir.
export default function ({ test, run, assert, sameJSON }) {
  // Jeudi 10 décembre 2026, 18 h (heure locale)
  const NOW = run('new Date(2026, 11, 10, 18).getTime()');
  const at = (d, h = 18, mi = 0) => run(`new Date(2026, 11, ${d}, ${h}, ${mi}).getTime()`);
  const sets = list => list.map(([w, r, wu]) => ({ weight: String(w), reps: String(r), ...(wu ? { warmup: true } : {}) }));
  const row = (id, doneAt, exercises, extra = {}) => ({ id, doneAt, s: { label: 'Legs', category: 'legs', programme: 'ppl', exercises, ...extra } });
  const legs = (squat, presse) => [{ name: 'Squat barre', sets: sets([[60, 10, true], [squat, 5], [squat, 4]]) }, { name: 'Presse à cuisses', sets: sets([[presse, 10]]) }];

  test('cette semaine : depuis lundi 0 h, jours lundi → dimanche, volume sans échauffement, records', () => {
    const rows = [row('a', at(9), legs(100, 200), { records: [{ ex: 'Presse à cuisses', kind: 'charge', before: 190, after: 200 }] }),
      row('b', at(7, 0, 5), legs(100, 200)), row('c', at(6, 23, 55), legs(100, 200))];
    const w = run(`coachWeekSummary(${JSON.stringify(rows)}, { now: ${NOW}, complete: true })`);
    assert.equal(w.done, 2, 'dimanche 23 h 55 : semaine d\'avant');
    sameJSON(w.days, [1, 0, 1, 0, 0, 0, 0]);
    assert.equal(w.volume, 2 * (100 * 9 + 2000), 'échauffement exclu');
    assert.equal(w.records.length, 1);
    assert.equal(w.daysSince, 1);
    assert.equal(w.covered, true);
  });

  test('cette semaine : lundi 0 h 01 tout repart à zéro ; dimanche 23 h 59 la semaine est entière', () => {
    const rows = [row('a', at(13, 20), legs(100, 200)), row('b', at(9), legs(100, 200))];
    assert.equal(run(`coachWeekSummary(${JSON.stringify(rows)}, { now: ${at(13, 23, 59)}, complete: true }).done`), 2);
    const mon = run(`coachWeekSummary(${JSON.stringify(rows)}, { now: ${at(14, 0, 1)}, complete: true })`);
    assert.equal(mon.done, 0);
    sameJSON(mon.days, [0, 0, 0, 0, 0, 0, 0]);
    assert.equal(mon.daysSince, 1);
  });

  test('cette semaine : changement d\'heure (lundi 26 octobre 2026, semaine de 169 h) compté en jours du calendrier', () => {
    const now = run('new Date(2026, 10, 1, 22).getTime()');   // dimanche 1er novembre
    const rows = [row('a', run('new Date(2026, 9, 26, 0, 30).getTime()'), legs(100, 200)), row('b', run('new Date(2026, 10, 1, 21).getTime()'), legs(100, 200))];
    const w = run(`coachWeekSummary(${JSON.stringify(rows)}, { now: ${now}, complete: true })`);
    assert.equal(w.done, 2);
    sameJSON(w.days, [1, 0, 0, 0, 0, 0, 1]);
  });

  test('habitude : médiane des 3 semaines d\'avant, seulement si elles sont reçues ; arrivé cette semaine : aucune', () => {
    const r = [row('a', at(9), legs(1, 1))];
    [1, 3].forEach((d, i) => r.push(row('w1' + i, at(d), legs(1, 1))));                  // semaine du 30 nov. : 2
    [24, 25, 26].forEach((d, i) => r.push(row('w2' + i, run(`new Date(2026, 10, ${d}, 18).getTime()`), legs(1, 1))));   // 23 nov. : 3
    [17, 18, 19, 20].forEach((d, i) => r.push(row('w3' + i, run(`new Date(2026, 10, ${d}, 18).getTime()`), legs(1, 1))));   // 16 nov. : 4
    assert.equal(run(`coachWeekSummary(${JSON.stringify(r)}, { now: ${NOW}, complete: true }).habit`), 3);
    assert.equal(run(`coachWeekSummary(${JSON.stringify(r.slice(0, 3))}, { now: ${NOW}, complete: false }).habit`), null, 'pas reçues en entier');
    assert.equal(run(`coachWeekSummary(${JSON.stringify(r.slice(0, 1))}, { now: ${NOW}, complete: true }).habit`), null, 'arrivé cette semaine');
    assert.equal(run(`coachWeekSummary([], { now: ${NOW}, complete: true }).daysSince`), null);
  });

  test('semaine pas reçue en entier (plus de 30 séances depuis lundi) : covered faux', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row('x' + i, at(10, 8) + i * 60_000, legs(1, 1)));
    assert.equal(run(`coachWeekSummary(${JSON.stringify(rows)}, { now: ${NOW}, complete: false }).covered`), false);
  });

  test('dernière séance en clair : meilleure série, flèche contre la dernière fois, poids du corps, durée, rien de fait', () => {
    const prev = row('p', at(2), [...legs(102.5, 190), { name: 'Dips', sets: sets([['', 10]]) }, { name: 'Leg curl', sets: sets([[40, 12]]) }]);
    const cur = row('c', at(9), [...legs(100, 200), { name: 'Dips', sets: sets([['', 12], ['', 9]]) }, { name: 'Leg curl', sets: sets([[40, 12]]) },
      { name: 'Gainage', measure: 'time', sets: sets([['', 60]]) }, { name: 'Fentes', sets: [{ weight: '20', reps: '' }] }]);
    const out = run(`coachSessionLines(${JSON.stringify(cur)}, ${JSON.stringify([cur, prev])})`);
    sameJSON(out.lines.map(l => [l.name, l.kind, l.kg, l.reps, l.trend?.dir ?? null]), [
      ['Squat barre', 'load', 100, 5, 'down'], ['Presse à cuisses', 'load', 200, 10, 'up'], ['Dips', 'reps', 0, 12, 'up'],
      ['Leg curl', 'load', 40, 12, 'same'], ['Gainage', 'other', 0, 0, null], ['Fentes', 'none', 0, 0, null]]);
    assert.equal(out.more, 0);
  });

  test('60 exercices : 8 montrés, les autres comptés', () => {
    const many = row('m', at(9), Array.from({ length: 60 }, (_, j) => ({ name: `Ex ${j}`, sets: sets([[20 + j, 10]]) })));
    const out = run(`coachSessionLines(${JSON.stringify(many)}, [])`);
    assert.equal(out.lines.length, 8);
    assert.equal(out.more, 52);
    assert.equal(run(`coachSessionLines(null, []).lines.length`), 0);
  });

  test('fin de phase à prévoir, partagée avec le site (deskPhaseTodo) ; « il y a » court', () => {
    const p = { id: 1, goal: 'mini_cut', start: '2026-11-16', weeks: 4 };
    assert.equal(run(`coachPhaseTodo([${JSON.stringify(p)}], ${NOW})?.text`), 'Fin de phase dans 3 jours : prévoir la suite');
    assert.equal(run(`coachPhaseTodo([${JSON.stringify(p)}, ${JSON.stringify({ ...p, id: 2, start: '2026-12-14' })}], ${NOW})`), null, 'suite prévue');
    assert.equal(run(`coachPhaseTodo([${JSON.stringify({ ...p, start: '2026-10-01' })}], ${NOW})?.kind`), 'phase-done');
    assert.equal(run(`coachPhaseTodo(null, ${NOW})`), null);
    sameJSON([0, 1, 3, 13, 20].map(d => run(`coachAgoShort(${d})`)), ['aujourd\'hui', 'hier', 'il y a 3 j', 'il y a 13 j', 'il y a 2 sem.']);
  });

  test('semaine d\'avant au même moment, écart en mots, « rien » plutôt que « 6 600 kg de plus »', () => {
    const rows = [row('a', at(9), legs(100, 200)), row('b', at(2, 10), legs(100, 200)), row('c', at(4), legs(100, 200)), row('d', at(5), legs(100, 200))];
    const w = run(`coachWeekSummary(${JSON.stringify(rows)}, { now: ${NOW}, complete: true })`);
    sameJSON(w.before, { done: 1, volume: 100 * 9 + 2000 }, 'semaine d\'avant jusqu\'à jeudi 3, 18 h : mercredi 2 compté, vendredi 4 et samedi 5 exclus');
    assert.equal(run(`coachWeekGapText(1, 2, String, ${NOW}).text`), '1 de moins que la semaine d\'avant à jeudi');
    assert.equal(run(`coachWeekGapText(2, 2, String, ${NOW}).text`), 'autant que la semaine d\'avant à jeudi');
    assert.equal(run(`coachWeekGapText(6600, 0, String, ${NOW}).text`), 'aucune séance la semaine d\'avant à jeudi');
    assert.equal(run(`coachWeekGapText(1, null, String, ${NOW})`), null);
  });

  test('en retard sur l\'habitude : seulement quand les jours qui restent ne suffisent plus', () => {
    assert.equal(run(`coachWeekLate(1, 4, ${at(8, 10)})`), null, 'mardi, 1 sur 4 : 5 jours restent');
    sameJSON(run(`coachWeekLate(0, 4, ${at(11, 10)})`), { done: 0, habit: 4, left: 2 }, 'vendredi, 0 sur 4');
    assert.equal(run(`coachWeekLateText(coachWeekLate(0, 4, ${at(11, 10)}))`), 'En retard : 0 sur 4 d\'habitude, plus que 2 jours');
    assert.equal(run(`coachWeekLate(0, 0, ${at(13, 10)})`), null, 'sans habitude');
    assert.equal(run(`coachWeekLate(2, 3, ${at(13, 10)})`)?.left, 0, 'dimanche : dernier jour');
    const pain = row('p', at(9), legs(1, 1), { notes: 'Douleur au genou droit' });
    const ok = row('q', at(8), legs(1, 1), { notes: 'Pas mal du tout' });
    const w = run(`coachWeekSummary(${JSON.stringify([pain, ok])}, { now: ${NOW}, complete: true })`);
    sameJSON(run(`coachWeekPain(${JSON.stringify(w)}).map(r => r.id)`), ['p']);
    sameJSON(['Genou un peu sensible', 'genou droit qui tire en fin de séance', 'Je tire plus lourd au rowing', 'Pas mal du tout'].map(x => run(`painInNotes(${JSON.stringify(x)})`)),
      [true, true, false, false], 'douleur dite simplement, jamais « je tire » ni « pas mal »');
  });
}
