// ═══════════════════════════════════════════════════════════
//  Horloge changée et dates (tour « programmes et dates » du 07/12) : séance datée dans le futur (horloge avancée puis
//  remise à l'heure, autre appareil en avance), durée impossible, premier du mois écrit « 1er », heure dans l'en-tête
//  d'un programme importé. Le comportement dans le vrai navigateur : tests/test_horloge.py.
// ═══════════════════════════════════════════════════════════

export default function ({ test, run, reset, assert }) {
  const H = 3600_000, D = 24 * H;
  // « Maintenant » de l'app figé : Date.now() et new Date() sans argument (même procédé que dates.mjs)
  function atNow(ts, fn) {
    run(`globalThis.__RealDate ||= Date;
      globalThis.Date = class extends __RealDate {
        constructor(...a) { if (a.length) super(...a); else super(${ts}); }
        static now() { return ${ts}; }
      };`);
    try { return fn(); }
    finally { run('globalThis.Date = __RealDate;'); }
  }
  const REAL = Date.UTC(2026, 11, 7, 17, 0);   // lundi 7 décembre 2026, 18 h à Paris
  const AHEAD = REAL + 91 * D;                   // horloge avancée de trois mois
  const legsEntry = (id, date) => `{ id: '${id}', date: ${date}, programme: 'ppl', category: 'legs', duration: 1800000,
    exercises: [{ name: 'Squat barre', sets: [{ weight: '100', reps: '5' }] }] }`;

  // Séance de jambes enregistrée l'horloge avancée, puis l'app relancée à la vraie date
  function futureLegs() {
    reset();
    atNow(AHEAD, () => run(`data.history = [${legsEntry('fut', AHEAD)}]; data.programmes.ppl.timers.legs = ${AHEAD}; save(true);`));
    atNow(REAL, () => run('data = loadData(); syncTimersFromHistory();'));
  }

  test('horloge remise à l\'heure : la séance datée dans le futur attend sa récupération normale, pas des mois', () => {
    futureLegs();
    const cd = run('getCooldown("legs")') * H;
    atNow(REAL, () => {
      const st = run('catStatus("legs")');
      assert.equal(st.ready, false, 'jambes faites « tout à l\'heure » : pas prêtes tout de suite');
      assert.ok(st.remaining > 0 && st.remaining <= cd, `reste ${st.remaining / D} j, au plus la récupération (${cd / D} j)`);
      assert.equal(run('data.history[0].date'), AHEAD, 'date de la séance gardée telle quelle');
      assert.equal(run('data.programmes.ppl.timers.legs'), REAL, 'délai ramené à maintenant');
    });
    // Relancée le lendemain puis après la récupération : le délai ne repart pas de chaque lancement
    atNow(REAL + D, () => {
      run('data = loadData(); syncTimersFromHistory();');
      assert.equal(run('data.programmes.ppl.timers.legs'), REAL, 'délai ramené une seule fois');
      assert.ok(run('catStatus("legs").remaining') <= cd - D + 60_000, 'le temps restant diminue');
    });
    atNow(REAL + cd + H, () => {
      run('data = loadData(); syncTimersFromHistory();');
      assert.equal(run('catStatus("legs").ready'), true, 'prête après la récupération normale');
      assert.equal(run('catStatus("push").ready'), true, 'les autres séances ne sont pas retenues');
    });
  });

  test('horloge remise à l\'heure : « Ignorer le délai » libère la séance, la séance suivante compte normalement', () => {
    futureLegs();
    atNow(REAL + H, () => {
      run('(prog().skipped ||= {}).legs = Date.now(); save(true);');
      assert.equal(run('catStatus("legs").ready'), true, 'délai ignoré : prête');
      run('data = loadData();');
      assert.equal(run('catStatus("legs").ready'), true, 'toujours prête après une relance');
    });
    // Nouvelle séance de jambes à la vraie date : elle bloque de nouveau, comme d'habitude
    atNow(REAL + 2 * D, () => {
      run(`data.history.unshift(${legsEntry('neuf', REAL + 2 * D)}); data.programmes.ppl.timers.legs = ${REAL + 2 * D}; save(true); data = loadData();`);
      assert.equal(run('catStatus("legs").ready'), false, 'nouvelle séance : récupération');
    });
  });

  test('horloge remise à l\'heure : séance libre datée dans le futur, muscles retenus au plus la récupération', () => {
    reset();
    const cd = run('getCooldown("legs")') * H;
    atNow(REAL, () => {
      run(`data.history = [{ id: 'lib', date: ${AHEAD}, programme: 'free', category: 'free', exercises: [{ name: 'Squat barre', sets: [{ weight: '100', reps: '5' }] }] }]`);
      const st = run('catStatus("legs")');
      assert.ok(st.remaining <= cd, `séance libre du futur : ${st.remaining / D} j au plus ${cd / D}`);
    });
  });

  test('synchro : séance et délai d\'un autre appareil en avance ramenés à maintenant, quelques minutes d\'avance tolérées', () => {
    reset();
    atNow(REAL, () => {
      run(`data.history = [${legsEntry('autre', REAL + 30 * D)}]; data.programmes.ppl.timers.legs = ${REAL + 30 * D};
        data.programmes.ppl.timers.push = ${REAL + 2 * 60_000}; data.programmes.ppl.skipped = { pull: ${REAL + 30 * D} }; sanitizeData(data);`);
      assert.equal(run('data.programmes.ppl.timers.legs'), REAL, 'délai d\'un appareil en avance : maintenant');
      assert.equal(run('data.programmes.ppl.timers.push'), REAL + 2 * 60_000, 'deux minutes d\'avance : gardé (marge)');
      assert.equal(run('data.history.length'), 1, 'séance gardée');
      assert.equal(run('data.history[0].date'), REAL + 30 * D, 'date de la séance gardée');
      assert.ok(run('catStatus("legs").remaining') <= run('getCooldown("legs")') * H);
    });
  });

  test('horloge remise à l\'heure : supprimer la séance datée dans le futur libère son délai', () => {
    futureLegs();
    atNow(REAL + H, () => {
      run(`data.history.push(${legsEntry('vieille', REAL - 10 * D)});`);
      run('(() => { const e = data.history.find(h => h.id === "fut"); data.history = data.history.filter(h => h !== e); releaseTimer(e); })()');
      assert.equal(run('data.programmes.ppl.timers.legs'), REAL - 10 * D, 'délai revenu à la séance d\'avant');
      assert.equal(run('catStatus("legs").ready'), true);
    });
  });

  test('durée de séance : jamais négative ni de plusieurs jours (horloge changée pendant la séance)', () => {
    assert.equal(run('boundDuration(-91 * 86400000)'), 0);
    assert.equal(run('boundDuration(NaN)'), 0);
    assert.equal(run('boundDuration(undefined)'), 0);
    assert.equal(run('boundDuration(45 * 60000)'), 45 * 60000);
    assert.equal(run('boundDuration(91 * 86400000)'), run('SESSION_MAX_MS'));
    // Séance commencée l'horloge avancée, finie après la remise à l'heure
    reset();
    atNow(REAL, () => {
      // active-session.js n'est pas chargé ici : la séance en cours et sa note posées sur le contexte
      run(`globalThis.sessionNotes ??= ''; globalThis.__prevActive = globalThis.activeSession; globalThis.activeSession = { programme: 'ppl', category: 'pull', startedAt: ${AHEAD}, exercises: [] }`);
      const e = run('sessionHistoryEntry("ppl", "pull")');
      assert.ok(e.duration >= 0 && e.duration <= run('SESSION_MAX_MS'), `durée enregistrée ${e.duration}`);
      run('globalThis.activeSession = globalThis.__prevActive; delete globalThis.__prevActive');
    });
    // Anciennes données : totaux et moyennes jamais négatifs
    reset();
    atNow(REAL, () => {
      run(`data.history = [
        { id: 'neg', date: ${REAL - D}, programme: 'ppl', category: 'pull', duration: -7861201564, exercises: [{ name: 'Rowing', sets: [{ weight: '30', reps: '10' }] }] },
        { id: 'ok', date: ${REAL - 2 * D}, programme: 'ppl', category: 'push', duration: 3600000, exercises: [{ name: 'Dips', sets: [{ weight: '', reps: '10' }] }] }]`);
      const t = run(`recapTotals(data.history)`);
      assert.equal(t.duration, 3600000, 'total : la durée impossible ne compte pas');
    });
  });

  test('premier du mois : « 1er » dans tous les formats de date, jamais « 1 mars »', () => {
    const sp = s => s.replace(/[  ]/g, ' ');
    const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)}, 'short')`)), '1er mars');
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)}, 'dayMonth')`)), '1er mars');
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)}, 'dayMonthYear')`)), '1er mars 2027');
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)}, 'shortYear')`)), '1er mars 2027');
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)}, 'long')`)), 'lundi 1er mars 2027');
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)}, 'weekdayNum')`)), 'lundi 1er');
    assert.equal(sp(run(`fmtDate(${at(2021, 3, 11)}, 'shortYear')`)), '11 mars 2021', 'le « 1 » d\'une année ou du 11 reste');
    assert.equal(sp(run(`fmtDate(${at(2027, 3, 12)}, 'short')`)), '12 mars');
    atNow(at(2027, 3, 10), () => assert.equal(sp(run(`fmtDate(${at(2027, 3, 1)})`)), 'lun. 1er mars'));
    assert.equal(run(`fmtDayNum(${at(2027, 3, 1)})`), '1er');
    assert.equal(run(`fmtDayNum(new Date(${at(2027, 3, 21)}))`), '21');
    // Bilan mensuel : période qui finit le 1er (« au 1 mars » avant le 07/12)
    const r3 = `{ id: 'd', name: 'M', sentAt: ${at(2027, 3, 1)} }`, r4 = `{ id: 'e', name: 'M', sentAt: ${at(2027, 2, 1)} }`;
    assert.match(sp(run(`checkinPeriodText(${r3}, [${r3}, ${r4}])`)), /^Du 1er au 28 févr\.$|au 1er mars$/);
    const a = `{ id: 'a', name: 'H', sentAt: ${at(2027, 3, 1)} }`, b = `{ id: 'b', name: 'H', sentAt: ${at(2027, 2, 21)} }`;
    assert.equal(sp(run(`checkinPeriodText(${a}, [${a}, ${b}])`)), 'Du 22 févr. au 1er mars');
  });

  test('import d\'un programme : « Dimanche 00:10 » et les autres heures ouvrent une séance', () => {
    const text = ['Lundi 23h50 : Push', 'DC 4x8 2min', 'Dimanche 00:10', 'Tractions 4xmax', 'Mercredi 7:05', 'Curl 3x12 1:30',
      'Jeudi 18 h 30 - Jambes', 'Presse 4x12', 'Vendredi 9h', 'Gainage 3 x 45 s'].join('\n');
    const d = run(`planParse(${JSON.stringify(text)})`);
    const got = d.sessions.map(s => [s.label, s.items.map(i => i.name)]);
    assert.equal(JSON.stringify(got.map(g => g[0])), JSON.stringify(['Lundi 23h50 : Push', 'Dimanche 00:10', 'Mercredi 7:05', 'Jeudi 18 h 30 - Jambes', 'Vendredi 9h']));
    assert.equal(JSON.stringify(got.map(g => g[1].length)), '[1,1,1,1,1]', 'chaque exercice sous sa séance');
    assert.equal(d.sessions[1].items[0].presc.amrap, true, 'tractions au max sous Dimanche');
    assert.equal(d.sessions[2].items[0].presc.rest, 90, '« 1:30 » d\'un exercice reste un repos');
    assert.equal(d.sessions[4].items[0].presc.seconds, 45);
    // Une heure suivie d'un exercice sur la même ligne : séance puis exercice
    const inl = run(`planParse('Samedi 0:10 : Tractions 4x8')`);
    assert.equal(inl.sessions.length, 1);
    assert.equal(inl.sessions[0].label, 'Samedi 0:10');
    assert.equal(inl.sessions[0].items[0].presc.repMax, 8);
    // La barre d'état d'une capture reste du bruit
    assert.equal(run(`planParse('Orange 09:41 4G\\nLundi\\nSquat 5x5').sessions.map(s => s.label).join()`), 'Lundi');
  });
  test('séance passée minuit (décision du 07/12) : datée de son début, récupération depuis la fin', () => {
    reset();
    // Paris (process.env.TZ) : dimanche 6 décembre 2026 23 h 50 → lundi 7 décembre 0 h 10
    const before = process.env.TZ; process.env.TZ = 'Europe/Paris';
    try {
      const start = new Date(2026, 11, 6, 23, 50).getTime(), end = new Date(2026, 11, 7, 0, 10).getTime();
      const entry = atNow(end, () => {
        run(`globalThis.sessionNotes ??= ''; globalThis.__prevActive = globalThis.activeSession;
          globalThis.activeSession = { programme: 'ppl', category: 'legs', startedAt: ${start}, exercises: [] }`);
        try { return run('sessionHistoryEntry("ppl", "legs")'); }
        finally { run('globalThis.activeSession = globalThis.__prevActive; delete globalThis.__prevActive'); }
      });
      assert.equal(entry.date, start, 'datée de son début (dimanche)');
      assert.equal(entry.endedAt, end, 'fin gardée');
      assert.equal(entry.duration, 20 * 60_000);
      // Enregistrée comme le fait saveSessionEntry, avec une séance de jambes
      run(`data.history = [{ ...${JSON.stringify({ ...entry, exercises: [{ name: 'Squat barre', sets: [{ weight: '100', reps: '5' }] }] })} }];
        data.programmes.ppl.timers.legs = entryEnd(data.history[0]); save(true); data = loadData();`);
      assert.equal(run('data.history[0].endedAt'), end, 'endedAt gardé au chargement (nettoyage)');
      assert.equal(run('entryStart(data.history[0])'), start);
      assert.equal(run('entryEnd(data.history[0])'), end);
      atNow(end + 60_000, () => {
        // Semaine : comptée dans celle du dimanche, pas dans la nouvelle
        assert.equal(run('weekStats().count'), 0, 'lundi 0 h 11 : semaine neuve, la séance est restée au dimanche');
        assert.equal(run(`weekStats(${start}).count`), 1, 'semaine du dimanche : comptée');
        // Récupération depuis la fin
        run('syncTimersFromHistory()');
        assert.equal(run('data.programmes.ppl.timers.legs'), end, 'délai depuis la fin');
        const cd = run('getCooldown("legs")') * H;
        assert.equal(run('catStatus("legs").readyAt'), end + cd, 'prête à fin + récupération');
        assert.equal(run('muscleLastWorked().get("quads")?.force?.date'), end, 'muscles : depuis la fin');
      });
      // Santé, Strava, bilan : début = date ; ancienne séance sans endedAt : début = date − durée
      assert.equal(run(`entryStart({ date: ${end}, duration: 1200000 })`), start);
      const plan = run(`healthWorkoutPlan(data.history[0])`);
      assert.ok(plan.length && plan[0].start === start && plan[0].end === end, `Santé : ${JSON.stringify(plan[0] && [plan[0].start, plan[0].end])}`);
      // Séance ordinaire (même jour) : date = fin, pas d'endedAt
      const same = atNow(end + 3 * H, () => {
        run(`globalThis.__prevActive = globalThis.activeSession; globalThis.activeSession = { programme: 'ppl', category: 'push', startedAt: ${end + 2 * H}, exercises: [] }`);
        try { return run('sessionHistoryEntry("ppl", "push")'); }
        finally { run('globalThis.activeSession = globalThis.__prevActive; delete globalThis.__prevActive'); }
      });
      assert.equal(same.date, end + 3 * H); assert.equal(same.endedAt, undefined);
      // Horloge changée pendant la séance (début dans le futur) : pas de date de début
      const odd = atNow(end, () => {
        run(`globalThis.__prevActive = globalThis.activeSession; globalThis.activeSession = { programme: 'ppl', category: 'pull', startedAt: ${end + 91 * D}, exercises: [] }`);
        try { return run('sessionHistoryEntry("ppl", "pull")'); }
        finally { run('globalThis.activeSession = globalThis.__prevActive; delete globalThis.__prevActive'); }
      });
      assert.equal(odd.date, end); assert.equal(odd.endedAt, undefined);
      // Séances déjà enregistrées : inchangées ; endedAt impossible retiré
      run(`data.history = [{ id: 'old1', date: ${end}, duration: 1200000, programme: 'ppl', category: 'legs', exercises: [] },
        { id: 'bad', date: ${end}, endedAt: ${end - 1}, programme: 'ppl', category: 'push', exercises: [] }]; sanitizeData(data);`);
      assert.equal(run('data.history[0].date'), end, 'ancienne séance passée minuit : date gardée (fin)');
      assert.equal(run('"endedAt" in data.history[0]'), false);
      assert.equal(run('"endedAt" in data.history[1]'), false, 'endedAt avant le début : retiré');
    } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
  });
}
