// Fiche d'un élève, « Cette semaine » (js/data/coach-week.js, docs/COACH_FICHE_ELEVE.md) : semaine du calendrier depuis
// lundi (minuit, changement d'heure), habitude seulement si les 3 semaines d'avant sont reçues, meilleure série et flèche
// de chaque exercice de la dernière séance, 60 exercices, fin de phase à prévoir.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export default function ({ test, run, assert, sameJSON, ROOT }) {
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
    assert.equal(run(`coachWeekLate(1, 4, ${at(8, 10)})`), null, 'mardi, 1 sur 4 : 6 jours restent, aujourd\'hui compris');
    sameJSON(run(`coachWeekLate(0, 4, ${at(11, 10)})`), { done: 0, habit: 4, left: 3 }, 'vendredi, 0 sur 4 : vendredi, samedi, dimanche');
    assert.equal(run(`coachWeekLateText(coachWeekLate(0, 4, ${at(11, 10)}))`), 'En retard : 0 sur 4 d\'habitude, plus que 3 jours');
    assert.equal(run(`coachWeekLate(0, 0, ${at(13, 10)})`), null, 'sans habitude');
    // Audit du 09/12 : dimanche matin, 2 sur 3 et rien aujourd'hui : une séance dans la journée suffit, pas « en retard »
    assert.equal(run(`coachWeekLate(2, 3, ${at(13, 9)}, [1, 0, 1, 0, 0, 0, 0])`), null, 'dimanche matin : aujourd\'hui compte');
    assert.equal(run(`coachWeekLate(2, 3, ${at(13, 9)})`), null, 'sans les jours : aujourd\'hui compte aussi');
    sameJSON(run(`coachWeekLate(2, 4, ${at(13, 20)}, [1, 0, 0, 0, 0, 0, 1])`), { done: 2, habit: 4, left: 0 }, 'dimanche, séance déjà faite : semaine finie');
    assert.equal(run(`coachWeekLateText({ done: 2, habit: 4, left: 0 })`), 'En retard : 2 sur 4 d\'habitude, semaine finie');
    const pain = row('p', at(9), legs(1, 1), { notes: 'Douleur au genou droit' });
    const ok = row('q', at(8), legs(1, 1), { notes: 'Pas mal du tout' });
    const w = run(`coachWeekSummary(${JSON.stringify([pain, ok])}, { now: ${NOW}, complete: true })`);
    sameJSON(run(`coachWeekPain(${JSON.stringify(w)}).map(r => r.id)`), ['p']);
    sameJSON(['Genou un peu sensible', 'genou droit qui tire en fin de séance', 'Je tire plus lourd au rowing', 'Pas mal du tout'].map(x => run(`painInNotes(${JSON.stringify(x)})`)),
      [true, true, false, false], 'douleur dite simplement, jamais « je tire » ni « pas mal »');
  });

  // SB-442 (docs/SCRIPTS_BUGS.md) : la semaine commence lundi 0 h dans le fuseau de l'appareil, quel qu'il soit. Le processus
  // de ces tests a un seul fuseau : chaque fuseau est rejoué dans un node à part (TZ), sur 400 instants tirés dans 2026 et
  // 2027 plus les nuits de changement d'heure. Exige : lundi, minuit (01 h seulement si minuit n'existe pas ce jour-là),
  // début ≤ instant < début + 7 jours du calendrier, et chaque séance comptée une fois dans le bon jour.
  test('cette semaine : lundi 0 h et semaine d\'avant au même moment justes dans 8 fuseaux, changements d\'heure compris (SB-442)', () => {
    const file = path.join(ROOT, 'js/data/coach-week.js');
    const probe = `
      const vm = require('node:vm'), fs = require('node:fs');
      const ctx = { reviewVolume: () => 0, reviewBodyKg: () => null, NOTED_RANK: {}, progressMedian: a => a.slice().sort((x, y) => x - y)[1],
        daysAgo: (t, n) => Math.round((new Date(n).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5) };
      vm.createContext(ctx);
      vm.runInContext(fs.readFileSync(${JSON.stringify(file)}, 'utf8').replace(/^export .*$/m, ''), ctx);
      let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const from = Date.UTC(2026, 0, 1), span = 2 * 365 * 864e5, bad = [];
      const at = [...Array.from({ length: 400 }, () => from + Math.floor(rnd() * span)),
        Date.UTC(2026, 2, 29, 0, 30), Date.UTC(2026, 9, 25, 0, 30), Date.UTC(2026, 2, 8, 7, 30), Date.UTC(2026, 10, 1, 6, 30),
        Date.UTC(2026, 8, 6, 3, 30), Date.UTC(2026, 3, 5, 2, 30), Date.UTC(2026, 3, 4, 13, 30), Date.UTC(2026, 8, 26, 13, 30)];
      for (const now of at) {
        const s = ctx.coachWeekStart(now), d = new Date(s), end = ctx.cwDayStart(s, 7);
        if (d.getDay() !== 1) bad.push(['pas un lundi', now, s]);
        if (d.getHours() > 1 || d.getMinutes() || d.getSeconds() || (d.getHours() === 1 && new Date(s - 36e5).getDate() === d.getDate())) bad.push(['pas minuit', now, s]);
        if (!(s <= now && now < end)) bad.push(['hors semaine', now, s]);
        const rows = Array.from({ length: 7 }, (_, i) => ({ id: 'r' + i, doneAt: ctx.cwDayStart(s, i) + 12 * 36e5, s: { exercises: [] } }));
        const w = ctx.coachWeekSummary(rows, { now: end - 1, complete: true });
        if (w.done !== 7 || w.days.join() !== '1,1,1,1,1,1,1') bad.push(['jours', now, w.days.join()]);
        // Semaine d'avant « au même moment » : même heure de la montre 7 jours plus tôt, même si elle a duré 167 ou 169 h
        // (audit du 09/12 : l'écart en millisecondes décalait la limite d'une heure)
        const n = new Date(now), same = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 7, n.getHours(), n.getMinutes()).getTime();
        const prevStart = ctx.cwDayStart(s, -7);
        if (same - 20 * 6e4 >= prevStart) {
          const b = ctx.coachWeekSummary([{ id: 'a', doneAt: same - 20 * 6e4, s: {} }, { id: 'b', doneAt: same + 20 * 6e4, s: {} }], { now, complete: true }).before;
          if (!b || b.done !== 1) bad.push(['semaine precedente', now, b && b.done]);
        }
      }
      process.stdout.write(JSON.stringify(bad.slice(0, 3)));`;
    for (const tz of ['Europe/Paris', 'America/New_York', 'America/Montreal', 'Pacific/Auckland', 'Asia/Kolkata', 'Pacific/Chatham', 'America/Santiago', 'Australia/Lord_Howe']) {
      const out = execFileSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
      sameJSON(JSON.parse(out), [], tz);
    }
  });
}
