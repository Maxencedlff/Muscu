// Défis (docs/DEFIS.md, js/data/defis.js, js/features/defis-ui.js) : jours, séries, minuit, pauses, fusion de la synchro,
// export CSV, récaps, rappels. Les heures sont construites dans le contexte de l'app (new Date(a, m, j, h, mi) : heure
// locale, quel que soit le fuseau de la machine qui lance les tests).
export default function ({ test, run, reset, assert, sameJSON }) {
  const T = (y, m, d, h = 12, mi = 0) => run(`new Date(${y}, ${m - 1}, ${d}, ${h}, ${mi}).getTime()`);
  const j = v => JSON.stringify(v);
  // Défi « Pompes » 100 par jour, lancé le 1er novembre 2026 à 9 h
  const make = (extra = {}) => {
    reset();
    const now = T(2026, 11, 1, 9);
    const r = run(`defiCreate(data, ${j({ name: 'Pompes', goal: 100, length: 30, ...extra })}, ${now})`);
    assert.equal(r.ok, true);
    return r.id;
  };

  test('défis : création bornée (nom, objectif, 4 au plus) et nettoyage', () => {
    reset();
    const now = T(2026, 11, 1);
    assert.equal(run(`defiCreate(data, { name: '  ', goal: 10 }, ${now}).error`), 'name');
    assert.equal(run(`defiCreate(data, { name: 'Pompes', goal: 0 }, ${now}).error`), 'goal');
    assert.equal(run(`defiCreate(data, { name: 'Pompes', goal: 2001 }, ${now}).error`), 'goal');
    for (let i = 0; i < 4; i++) assert.equal(run(`defiCreate(data, { name: 'D${i}', goal: 10 }, ${now}).ok`), true);
    assert.equal(run(`defiCreate(data, { name: 'D5', goal: 10 }, ${now}).error`), 'full', '4 défis au plus');
    run(`data.defis.zz = { name: '<b>', goals: 'x' }; data.defis['bad id!'] = { name: 'x' }; sanitizeData(data)`);
    assert.equal(run('Object.keys(data.defis).length'), 4, 'défis illisibles retirés');
    run('data.defisRecap = { on: "non" }; sanitizeData(data)');
    assert.equal(run('data.defisRecap'), undefined);
  });

  test('défis : noter en plusieurs fois, total du jour, Annuler', () => {
    const id = make();
    const a = run(`defiAdd(data, '${id}', 30, '2026-11-01', ${T(2026, 11, 1, 8)})`);
    run(`defiAdd(data, '${id}', 40, '2026-11-01', ${T(2026, 11, 1, 12)})`);
    run(`defiAdd(data, '${id}', 30, '2026-11-01', ${T(2026, 11, 1, 19)})`);
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-01')`), 100);
    assert.equal(run(`defiDayState(data.defis['${id}'], '2026-11-01', '2026-11-01')`), 'done');
    assert.equal(run(`defiUndo(data, '${id}', '2026-11-01', '${a.entry.id}')`), true);
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-01')`), 70);
    assert.equal(run(`data.defis['${id}'].gone.some(g => g.id === '${a.entry.id}')`), true, 'ajout annulé gardé dans gone');
    assert.equal(run(`defiAdd(data, '${id}', 10, '2026-11-09', ${T(2026, 11, 2)})`), null, 'jamais un jour à venir');
    assert.equal(run(`defiAdd(data, '${id}', 10, '2026-10-31', ${T(2026, 11, 2)})`), null, 'jamais avant le début');
    assert.equal(run(`defiAdd(data, '${id}', 0, '2026-11-01', ${T(2026, 11, 2)})`), null);
    assert.equal(run(`defiAdd(data, '${id}', 1001, '2026-11-01', ${T(2026, 11, 2)})`), null, 'un ajout : 1 000 au plus');
  });

  test('défis : minuit, 23 h 59 compte pour le jour, 0 h 01 pour le lendemain (heure locale)', () => {
    const id = make();
    const late = run(`localISO(${T(2026, 11, 3, 23, 59)})`), early = run(`localISO(${T(2026, 11, 4, 0, 1)})`);
    assert.equal(late, '2026-11-03');
    assert.equal(early, '2026-11-04');
    run(`defiAdd(data, '${id}', 50, localISO(${T(2026, 11, 3, 23, 59)}), ${T(2026, 11, 3, 23, 59)})`);
    run(`defiAdd(data, '${id}', 20, localISO(${T(2026, 11, 4, 0, 1)}), ${T(2026, 11, 4, 0, 1)})`);
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-03')`), 50);
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-04')`), 20);
    // Changement d'heure (25 octobre 2026 en France) : l'addition de jours reste sur le calendrier
    assert.equal(run(`defiAddDays('2026-10-24', 1)`), '2026-10-25');
    assert.equal(run(`defiAddDays('2026-10-25', 1)`), '2026-10-26');
    assert.equal(run(`defiAddDays('2026-03-28', 2)`), '2026-03-30');
    assert.equal(run(`defiDaysBetween('2026-10-24', '2026-10-27')`), 3);
  });

  test('défis : série, aujourd\'hui pas encore fait ne la casse pas, un jour manqué si', () => {
    const id = make();
    for (const d of ['01', '02', '03', '04']) run(`defiAdd(data, '${id}', 100, '2026-11-${d}', ${T(2026, 11, 6)})`);
    const c = `data.defis['${id}']`;
    assert.equal(run(`defiStreak(${c}, '2026-11-05')`), 4, 'le 5 en cours : la série reste à 4');
    run(`defiAdd(data, '${id}', 100, '2026-11-05', ${T(2026, 11, 6)})`);
    assert.equal(run(`defiStreak(${c}, '2026-11-05')`), 5);
    assert.equal(run(`defiStreak(${c}, '2026-11-07')`), 0, 'le 6 manqué');
    const s = run(`defiStats(${c}, '2026-11-07')`);
    sameJSON({ held: s.held, missed: s.missed, total: s.total, best: s.best }, { held: 5, missed: 1, total: 500, best: 100 });
    assert.equal(run(`defiStreakText(12)`), '12 jours de suite');
    assert.equal(run(`defiStreakText(1)`), '1 jour de suite');
  });

  test('défis : pause, jours neutres, la série continue et la fin recule', () => {
    const id = make();
    const c = `data.defis['${id}']`;
    run(`defiAdd(data, '${id}', 100, '2026-11-01', ${T(2026, 11, 2)}); defiAdd(data, '${id}', 100, '2026-11-02', ${T(2026, 11, 2)})`);
    assert.equal(run(`defiPause(data, '${id}', true, ${T(2026, 11, 3, 8)})`), true);
    assert.equal(run(`defiPause(data, '${id}', false, ${T(2026, 11, 6, 8)})`), true);
    sameJSON(run(`${c}.pauses`), [{ from: '2026-11-03', to: '2026-11-05' }]);
    assert.equal(run(`defiDayState(${c}, '2026-11-04', '2026-11-06')`), 'paused');
    run(`defiAdd(data, '${id}', 100, '2026-11-06', ${T(2026, 11, 6, 9)})`);
    assert.equal(run(`defiStreak(${c}, '2026-11-06')`), 3, 'pause sautée');
    assert.equal(run(`defiLastDay(${c})`), '2026-12-03', '30 jours + 3 jours de pause');
    // Pause et reprise le même jour : rien ne reste
    const id2 = make();
    run(`defiPause(data, '${id2}', true, ${T(2026, 11, 3, 8)}); defiPause(data, '${id2}', false, ${T(2026, 11, 3, 9)})`);
    sameJSON(run(`data.defis['${id2}'].pauses`), []);
  });

  test('défis : changer l\'objectif ne réécrit pas les jours passés', () => {
    const id = make();
    const c = `data.defis['${id}']`;
    run(`defiAdd(data, '${id}', 100, '2026-11-01', ${T(2026, 11, 1, 20)})`);
    run(`defiEdit(data, '${id}', { goal: 150 }, ${T(2026, 11, 2, 8)})`);
    assert.equal(run(`defiGoalOn(${c}, '2026-11-01')`), 100);
    assert.equal(run(`defiGoalOn(${c}, '2026-11-02')`), 150);
    assert.equal(run(`defiDayState(${c}, '2026-11-01', '2026-11-03')`), 'done', 'le 1er reste tenu à 100');
  });

  test('défis : corriger un jour passé et Annuler la correction', () => {
    const id = make();
    const c = `data.defis['${id}']`;
    run(`defiAdd(data, '${id}', 40, '2026-11-01', ${T(2026, 11, 1, 20)}); defiAdd(data, '${id}', 20, '2026-11-01', ${T(2026, 11, 1, 21)})`);
    const r = run(`defiSetDay(data, '${id}', '2026-11-01', 100, ${T(2026, 11, 3)})`);
    assert.equal(run(`defiDayTotal(${c}, '2026-11-01')`), 100);
    assert.equal(run(`${c}.gone.length`), 2, 'anciens ajouts retirés pour de bon (synchro)');
    run(`defiRestoreDay(data, '${id}', '2026-11-01', ${j(r.before)}, ${T(2026, 11, 3)})`);
    assert.equal(run(`defiDayTotal(${c}, '2026-11-01')`), 60);
    run(`defiSetDay(data, '${id}', '2026-11-01', 0, ${T(2026, 11, 3)})`);
    assert.equal(run(`${c}.log['2026-11-01']`), undefined, '0 : jour vidé');
  });

  test('défis : fusion de la synchro, ajouts hors ligne des deux côtés gardés, annulés jamais ressuscités, commutative', () => {
    const id = make();
    run(`defiAdd(data, '${id}', 30, '2026-11-01', ${T(2026, 11, 1, 8)})`);
    const base = run(`JSON.parse(JSON.stringify(data.defis))`);
    // Appareil A : +40 ; appareil B : +30 puis annule le premier ajout commun
    const A = JSON.parse(j(base)), B = JSON.parse(j(base));
    A[id].log['2026-11-01'].push({ id: 'aaaa1', n: 40, at: T(2026, 11, 1, 12) });
    const first = B[id].log['2026-11-01'][0].id;
    B[id].log['2026-11-01'] = [{ id: 'bbbb1', n: 30, at: T(2026, 11, 1, 13) }];
    B[id].gone = [{ id: first, at: T(2026, 11, 1, 13) }];
    const m1 = run(`mergeDefis(${j(A)}, ${j(B)}, ${T(2026, 11, 2)})`), m2 = run(`mergeDefis(${j(B)}, ${j(A)}, ${T(2026, 11, 2)})`);
    sameJSON(m1, m2, 'commutative');
    sameJSON(m1[id].log['2026-11-01'].map(e => e.id), ['aaaa1', 'bbbb1'], 'les deux ajouts, sans celui annulé');
    // Réglages : le plus récent gagne
    A[id].goals = [{ from: '2026-11-01', n: 120 }]; A[id].at = T(2026, 11, 1, 14);
    B[id].remind = '07:30'; B[id].at = T(2026, 11, 1, 15);
    const m3 = run(`mergeDefis(${j(A)}, ${j(B)}, ${T(2026, 11, 2)})`);
    assert.equal(m3[id].remind, '07:30');
    assert.equal(m3[id].log['2026-11-01'].length, 2, 'ajouts réunis quel que soit le gagnant');
    // Suppression plus récente : le défi ne revient pas
    const D = { [id]: { id, deleted: true, at: T(2026, 11, 1, 16) } };
    const m4 = run(`mergeDefis(${j(A)}, ${j(D)}, ${T(2026, 11, 2)})`);
    assert.equal(m4[id].deleted, true);
  });

  test('défis : synchro du profil, partent avec le profil et sont fusionnés dans toutes les branches', () => {
    // Horloge de l'app figée au 1er novembre : applyRemoteProfile fusionne à Date.now(), et 60 jours après le
    // 01/11 (dès le 31/12/2026) ce jour serait compacté (DEFI_COMPACT_DAYS) et l'ajout local disparaîtrait du total
    run(`__realNow = Date.now; Date.now = () => ${T(2026, 11, 1, 12)}`);
    try { syncDefisCase(); } finally { run('Date.now = __realNow'); }
  });
  const syncDefisCase = () => {
    const id = make();
    run(`defiAdd(data, '${id}', 30, '2026-11-01', ${T(2026, 11, 1, 8)})`);
    assert.equal(run(`'defis' in profilePayload(data)`), true);
    assert.equal(run(`SYNC_PROFILE_KEYS.includes('defisRecap') && !SYNC_ABSENT_IS_CHOICE.includes('defisRecap')`), true);
    const remote = run(`JSON.parse(JSON.stringify(data.defis))`);
    remote[id].log['2026-11-01'].push({ id: 'rrrr1', n: 50, at: T(2026, 11, 1, 10) });
    // Profil inchangé ici (empreinte connue) : le compte ne remplace pas, il fusionne (l'ajout local reste)
    run(`defiAdd(data, '${id}', 5, '2026-11-01', ${T(2026, 11, 1, 11)})`);
    const meta = run(`(() => { const m = emptySyncMeta('u'); m.profileHash = syncHash(profilePayload(data)); return m; })()`);
    run(`__meta = ${j(meta)}`);
    run(`applyRemoteProfile(data, { doc: { ...profilePayload(data), defis: ${j(remote)} }, updated_at: '2026-11-01T12:00:00Z' }, __meta)`);
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-01')`), 85, '30 + 50 du compte + 5 d\'ici');
    // Appareil vierge : rien de perdu non plus
    run(`data.history = []`);
    run(`applyRemoteProfile(data, { doc: { defis: ${j(remote)} }, updated_at: '2026-11-01T13:00:00Z' }, emptySyncMeta('u'))`);
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-01')`), 85);
  };

  test('défis : boutons de pas selon l\'objectif, textes, titre', () => {
    sameJSON(run('defiSteps(100)'), [5, 10, 20]);
    sameJSON(run('defiSteps(20)'), [1, 5]);
    sameJSON(run('defiSteps(120, "time")'), [15, 30, 60]);
    assert.equal(run('defiStepLabel(60, "time")'), '+1 min');
    assert.equal(run('defiAmount(90, "time")'), '1 min 30 s');
    assert.equal(run('defiAmountSpoken(90, "time")'), '1 minute 30 secondes');
    assert.equal(run('defiVal(90)'), '90', 'un temps en secondes : « 90 / 120 s », jamais « 1:30 / 2:00 s »');
    assert.equal(run('defiParseAmount("1:30", "time")'), 90);
    assert.equal(run('defiParseAmount("abc", "reps")'), null);
    const id = make();
    assert.equal(run(`defiTitle(data.defis['${id}'], 100)`), '100 pompes par jour');
  });

  test('défis : export CSV (une ligne par jour), JSON complet', () => {
    const id = make();
    run(`defiAdd(data, '${id}', 60, '2026-11-01', ${T(2026, 11, 1, 8)}); defiAdd(data, '${id}', 40, '2026-11-01', ${T(2026, 11, 1, 9)})`);
    const csv = run('historyCsv(data)');
    assert.match(csv, /2026-11-01;Défi;Pompes;;;100;;Objectif 100/);
    assert.equal(run(`JSON.parse(JSON.stringify(data)).defis['${id}'].log['2026-11-01'].length`), 2);
  });

  test('défis : récap de la période, seulement les défis avec un jour tenu, coupé par le réglage', () => {
    const id = make();
    for (const d of ['01', '02', '03']) run(`defiAdd(data, '${id}', 100, '2026-11-${d}', ${T(2026, 11, 4)})`);
    run(`defiAdd(data, '${id}', 50, '2026-11-04', ${T(2026, 11, 4)})`);
    const p = run(`recapPeriod('month', ${T(2026, 11, 15)}, ${T(2026, 12, 2)})`);
    const list = run(`recapDefis(${j(p)}, ${T(2026, 11, 5)})`);
    sameJSON(list.map(x => [x.name, x.total, x.held, x.days]), [['Pompes', 350, 3, 5]], '5 jours comptés au 5 novembre');
    assert.equal(run(`recapDefiHeld(${j(list[0])})`), '3 jours tenus sur 5');
    run('data.defisRecap = { on: false, at: 5 }');
    sameJSON(run(`recapDefis(${j(p)}, ${T(2026, 11, 5)})`), [], 'réglage coupé : rien');
    run('delete data.defisRecap');
    const empty = run(`recapPeriod('month', ${T(2026, 9, 15)}, ${T(2026, 12, 2)})`);
    sameJSON(run(`recapDefis(${j(empty)}, ${T(2026, 11, 5)})`), [], 'aucun défi sur la période : pas de bloc');
  });

  test('défis : rappels, pas aujourd\'hui si c\'est fait, rien en pause, 14 jours au plus', () => {
    const id = make({ remind: '18:00' });
    const now = T(2026, 11, 1, 9);
    let plan = run(`defiReminderPlan(data, ${now})`);
    assert.equal(plan.length, 14);
    assert.equal(plan[0].at, T(2026, 11, 1, 18));
    run(`defiAdd(data, '${id}', 100, '2026-11-01', ${now})`);
    plan = run(`defiReminderPlan(data, ${now})`);
    assert.equal(plan[0].at, T(2026, 11, 2, 18), 'fait aujourd\'hui : demain');
    run(`defiPause(data, '${id}', true, ${now})`);
    assert.equal(run(`defiReminderPlan(data, ${now}).length`), 0);
    assert.match(run(`defiReminderPlan(data, ${now}).map(x => x.body).join('')`), /^$/);
  });

  test('défis : arrêter, relancer, supprimer (trace pour la synchro), terminé après 30 jours', () => {
    const id = make();
    assert.equal(run(`defiStop(data, '${id}', ${T(2026, 11, 5)})`), true);
    assert.equal(run('defiList(data).length'), 0);
    assert.equal(run('defiList(data, { ended: true }).length'), 1);
    assert.equal(run(`defiResume(data, '${id}', ${T(2026, 11, 5)})`), true);
    run(`defiDelete(data, '${id}', ${T(2026, 11, 6)})`);
    sameJSON(run(`data.defis['${id}']`), { id, deleted: true, at: T(2026, 11, 6) });
    const id2 = make();
    assert.equal(run(`defiCloseFinished(data, ${T(2026, 12, 1, 8)})`), 1, 'le 1er décembre : 30 jours passés');
    assert.equal(run(`!!data.defis['${id2}'].endedAt`), true);
  });

  test('défis : textes sobres, sans emoji ni point d\'exclamation, ni flamme', () => {
    const src = run(`[defiStreakText(3), defiTitle({ name: 'Pompes', measure: 'reps', goals: [{ from: '2026-11-01', n: 100 }] }, 100)].join(' ')`);
    assert.doesNotMatch(src, /[!\u{1F300}-\u{1FAFF}]/u);
  });

  // ── Audit du 24/11 (repro.mjs, repro2.mjs, r3.mjs) ──

  test('défis (audit B1) : un « +10 » hors ligne ne fait pas gagner cet appareil sur l\'objectif changé ailleurs', () => {
    const id = make();
    run(`data.history = [{ id: 'h1', date: 1, programme: 'ppl', category: 'push', exercises: [] }]; data.weeklyGoal = 3; sanitizeData(data)`);
    run(`__meta = emptySyncMeta('u'); __meta.profileHash = syncHash(profilePayload(data)); __meta.profileCore = profileCoreHash(profilePayload(data))`);
    run(`__remote = JSON.parse(JSON.stringify(profilePayload(data))); __remote.weeklyGoal = 5`);   // l'iPad : 5 séances
    run(`defiAdd(data, '${id}', 10, '2026-11-15', ${T(2026, 11, 15, 10)})`);   // date fixe : le test ne dépend plus du jour où il tourne                                      // l'iPhone, hors ligne : +10
    run(`applyRemoteProfile(data, { doc: __remote, updated_at: '2026-11-24T10:00:00Z' }, __meta)`);
    assert.equal(run('data.weeklyGoal'), 5, 'weeklyGoal de l\'iPad gardé');
    assert.equal(run(`defiDayTotal(data.defis['${id}'], '2026-11-15')`), 10, 'le +10 reste');
  });

  test('défis (audit B2) : un défi de 30 jours se ferme, plus rien noté après son dernier jour', () => {
    reset();
    const id = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 30 }, ${T(2026, 10, 1, 9)}).id`);
    assert.equal(run(`defiLastDay(data.defis['${id}'])`), '2026-10-30');
    assert.equal(run(`defiAddCheck(data, '${id}', 100, '2026-10-31', ${T(2026, 10, 31, 10)}).error`), 'day', 'après le dernier jour : refusé');
    assert.equal(run(`defiCloseFinished(data, ${T(2026, 10, 31, 8)})`), 1);
    assert.equal(run('defiList(data).length'), 0);
    // Fermé aussi à la fusion du compte
    reset();
    const id2 = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 30 }, ${T(2026, 10, 1, 9)}).id`);
    run(`__meta = emptySyncMeta('u'); __meta.profileHash = 'x'`);
    run(`applyRemoteProfile(data, { doc: { defis: JSON.parse(JSON.stringify(data.defis)), weeklyGoal: 4 }, updated_at: '2026-11-24T10:00:00Z' }, __meta)`);
    assert.equal(run(`!!data.defis['${id2}'].endedAt`), true, 'fusion : défi fini fermé');
  });

  test('défis (audit I1) : vieux jours réduits à leur total, 10 défis terminés au plus, garde de taille avant la diète', () => {
    reset();
    const now = T(2026, 11, 24);
    const id = run(`defiCreate(data, { name: 'Tractions pronation', goal: 20, length: 0 }, ${T(2024, 9, 1)}).id`);
    run(`(() => { const c = data.defis['${id}']; let day = '2024-09-01'; for (let i = 0; i < 815; i++) { c.log[day] = Array.from({ length: 20 }, () => ({ id: uid(), n: 1, at: ${T(2024, 9, 1)} + i * 86400000 })); day = defiAddDays(day, 1); } })()`);
    run(`sanitizeDefis(data, ${now})`);
    const c = `data.defis['${id}']`;
    assert.equal(run(`${c}.log['2026-01-10'].length`), 1, 'jour de plus de 60 jours : un seul total');
    assert.equal(run(`${c}.log['2026-01-10'][0].id`), 'c20260110');
    assert.equal(run(`defiDayTotal(${c}, '2026-01-10')`), 20, 'total gardé');
    assert.equal(run(`${c}.log['2026-11-10'].length`), 20, 'jour récent : ses ajouts');
    const bytes = run('profileBytes(profilePayload(data))');
    assert.ok(bytes < 120000, `2 ans de 20 ajouts par jour : ${bytes} octets`);
    // Fusion d'un jour compacté avec ses ajouts d'origine (appareil resté en retard) : pas de double compte
    const raw = run(`({ '${id}': { ...JSON.parse(JSON.stringify(${c})), log: { '2026-01-10': Array.from({ length: 20 }, (_, k) => ({ id: 'r' + k, n: 1, at: 1 })) } } })`);
    assert.equal(run(`defiDayTotal(mergeDefis(data.defis, ${j(raw)}, ${now})['${id}'], '2026-01-10')`), 20);
    assert.equal(run(`defiDayTotal(mergeDefis(${j(raw)}, data.defis, ${now})['${id}'], '2026-01-10')`), 20);
    // 12 défis terminés : les 10 plus récents restent, les autres deviennent des traces
    reset();
    for (let k = 0; k < 12; k++) run(`(() => { const r = defiCreate(data, { name: 'D${k}', goal: 10 }, ${T(2026, 1, 1)}); defiStop(data, r.id, ${T(2026, 2, 1)} + ${k}); })()`);
    run(`sanitizeDefis(data, ${now})`);
    assert.equal(run('defiList(data, { ended: true }).length'), 10);
    assert.equal(run('Object.values(data.defis).filter(c => c.deleted).length'), 2);
    // Défi terminé : sa dernière année de journal
    reset();
    const id3 = run(`defiCreate(data, { name: 'Pompes', goal: 10, length: 0 }, ${T(2024, 1, 1)}).id`);
    run(`data.defis['${id3}'].log = { '2024-02-01': [{ id: 'a1', n: 5, at: 1 }], '2026-06-01': [{ id: 'a2', n: 5, at: 1 }] }; defiStop(data, '${id3}', ${T(2026, 7, 1)}); sanitizeDefis(data, ${now})`);
    sameJSON(run(`Object.keys(data.defis['${id3}'].log)`), ['2026-06-01']);
    // Garde de taille : défis terminés sacrifiés avant les plans diète
    reset();
    run(`data.dietConsent = { on: true, at: '2026-11-01T00:00:00Z' }; data.dietPlans = { d1: { name: 'P', meals: [], targets: { kcal: 2000 } } }`);
    run(`(() => { const r = defiCreate(data, { name: 'Gros', goal: 10, length: 0 }, ${now}); data.defis[r.id].endedAt = ${now}; data.defis[r.id].log = { '2026-11-20': Array.from({ length: 400 }, () => ({ id: uid(), n: 1, at: 1 })) }; data.defis[r.id].pad = 'x'.repeat(950000); })()`);
    const sized = run('profilePayloadForServer(data)');
    assert.equal(sized.defisDropped, true);
    assert.equal(sized.dietDropped, false, 'la diète part toujours');
    assert.ok('dietPlans' in sized.doc);
  });

  test('défis (audit I2) : un appareil resté sur une version d\'avant ne rallume pas « Défis dans les récaps »', () => {
    const id = make();
    run(`data.history = [{ id: 'h1', date: 1, programme: 'ppl', category: 'push', exercises: [] }]; data.defisRecap = { on: false, at: ${T(2026, 11, 20)} }; sanitizeData(data)`);
    run(`__meta = emptySyncMeta('u'); __meta.profileHash = syncHash(profilePayload(data)); __meta.profileCore = profileCoreHash(profilePayload(data))`);
    run(`__old = JSON.parse(JSON.stringify(profilePayload(data))); delete __old.defis; delete __old.defisRecap; __old.appSeenAt = 'x'; __old.weeklyGoal = 4`);
    run(`applyRemoteProfile(data, { doc: __old, updated_at: '2026-11-24T11:00:00Z' }, __meta)`);
    assert.equal(run('defisRecapOn(data)'), false, 'toujours coupé');
    assert.equal(run(`!!data.defis['${id}']`), true, 'défis gardés');
    // Choix plus récent ailleurs : il gagne
    sameJSON(run(`mergeDefisRecap({ on: false, at: 5 }, { on: true, at: 9 })`), { on: true, at: 9 });
    sameJSON(run(`mergeDefisRecap({ on: true, at: 9 }, { on: false, at: 5 })`), { on: true, at: 9 });
  });

  test('défis (audit m1) : traces retirées purgées par âge, commutatives, jamais coupées à 300', () => {
    const id = make();
    const now = T(2026, 11, 3);
    run(`__A = JSON.parse(JSON.stringify(data.defis)); __B = JSON.parse(JSON.stringify(data.defis));
      __A['${id}'].gone = Array.from({ length: 300 }, (_, i) => ({ id: 'a' + i, at: ${now} })); __B['${id}'].gone = Array.from({ length: 300 }, (_, i) => ({ id: 'b' + i, at: ${now} }));
      __B['${id}'].log = { '2026-11-02': [{ id: 'a5', n: 30, at: 1 }] }`);
    assert.equal(run(`stableJson(mergeDefis(__A, __B, ${now})) === stableJson(mergeDefis(__B, __A, ${now}))`), true);
    assert.equal(run(`defiDayTotal(mergeDefis(__A, __B, ${now})['${id}'], '2026-11-02')`), 0, 'annulé sur A : ne revient pas');
    run(`__M = mergeDefis(__A, __B, ${now}); __C = JSON.parse(JSON.stringify(data.defis)); __C['${id}'].log = { '2026-11-02': [{ id: 'a5', n: 30, at: 1 }] }`);
    assert.equal(run(`defiDayTotal(mergeDefis(__M, __C, ${now})['${id}'], '2026-11-02')`), 0, 'puis avec un appareil en retard : toujours pas');
    assert.equal(run(`cleanDefiGone([{ id: 'x1', at: ${T(2026, 6, 1)} }], ${now}).length`), 0, 'trace de plus de 120 jours oubliée');
  });

  test('défis (audit m2) : 40 ajouts par jour à la saisie, rien de perdu à la fusion', () => {
    const id = make();
    for (let k = 0; k < 40; k++) run(`defiAdd(data, '${id}', 1, '2026-11-02', ${T(2026, 11, 2, 9)} + ${k})`);
    assert.equal(run(`defiAddCheck(data, '${id}', 1, '2026-11-02', ${T(2026, 11, 2, 10)}).error`), 'full');
    const other = run(`(() => { const o = JSON.parse(JSON.stringify(data.defis)); o['${id}'].log['2026-11-02'] = Array.from({ length: 40 }, (_, k) => ({ id: 'o' + k, n: 1, at: 5 })); return o; })()`);
    assert.equal(run(`defiDayTotal(mergeDefis(data.defis, ${j(other)}, ${T(2026, 11, 3)})['${id}'], '2026-11-02')`), 80, '40 + 40 : tout reste');
  });

  // ── Durée au choix (demande du 01/12) : de 1 à 365 jours ou de 1 à 52 semaines ──
  test('défis (durée) : bornes, jours ou semaines, texte dans l\'unité choisie', () => {
    reset();
    const now = T(2026, 11, 1, 9);
    for (const [n, u, v] of [[1, 'd', 1], [365, 'd', 365], [366, 'd', null], [0, 'd', 0], [1.5, 'd', null], [-3, 'd', null],
      [1, 'w', 7], [6, 'w', 42], [52, 'w', 364], [53, 'w', null]]) assert.equal(run(`defiDuration(${n}, '${u}')`), v, `${n} ${u}`);
    assert.equal(run(`defiCreate(data, { name: 'A', goal: 10, length: 366 }, ${now}).error`), 'length');
    assert.equal(run(`defiCreate(data, { name: 'A', goal: 10, length: 7.5 }, ${now}).error`), 'length');
    const w = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 42, unit: 'w' }, ${now}).id`);
    const d = run(`defiCreate(data, { name: 'Dips', goal: 50, length: 45 }, ${now}).id`);
    const one = run(`defiCreate(data, { name: 'Burpees', goal: 50, length: 7, unit: 'w' }, ${now}).id`);
    sameJSON(run(`[data.defis['${w}'].days, data.defis['${w}'].unit, data.defis['${w}'].length]`), [42, 'w', 0]);
    sameJSON(run(`[data.defis['${d}'].days, data.defis['${d}'].unit, data.defis['${d}'].length]`), [45, undefined, 0]);
    assert.equal(run(`defiLengthText(data.defis['${w}'])`), '6 semaines', 'pas « 42 jours »');
    assert.equal(run(`defiLengthText(data.defis['${d}'])`), '45 jours');
    assert.equal(run(`defiLengthText(data.defis['${one}'])`), '1 semaine');
    assert.equal(run(`defiLengthText({ days: 1 })`), '1 jour');
    assert.equal(run(`defiLengthText({ days: 0 })`), 'Sans fin');
    assert.equal(run(`defiProgressText(data.defis['${w}'], 12)`), 'Semaine 2 sur 6');
    assert.equal(run(`defiProgressText(data.defis['${d}'], 50)`), 'Jour 45 sur 45', 'jamais au-delà de la durée');
    // Une unité qui ne tombe pas juste n'est pas gardée ; 30 jours reste la durée toute prête (lue par les versions d'avant)
    run(`data.defis['${d}'].unit = 'w'; sanitizeData(data)`);
    assert.equal(run(`data.defis['${d}'].unit`), undefined);
    const p30 = run(`(() => { data.defis = {}; return defiCreate(data, { name: 'P', goal: 10, length: 30 }, ${now}).id; })()`);
    sameJSON(run(`[data.defis['${p30}'].days, data.defis['${p30}'].length]`), [30, 30]);
    // Défi d'une version d'avant (length seul) : relu tel quel
    run(`data.defis.vieux001 = { id: 'vieux001', name: 'Squat', measure: 'reps', goals: [{ from: '2026-10-01', n: 50 }], start: '2026-10-01', length: 60, remind: null, pauses: [], at: 5, log: {}, gone: [] }; sanitizeData(data)`);
    sameJSON(run(`[data.defis.vieux001.days, data.defis.vieux001.length, defiLastDay(data.defis.vieux001, ${now})]`), [60, 60, '2026-11-29']);
  });

  test('défis (durée) : 6 semaines et 45 jours, dernier jour, plus rien après, fermeture, rappels', () => {
    reset();
    const now = T(2026, 11, 1, 9);
    const w = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 42, unit: 'w', remind: '18:00' }, ${now}).id`);
    const d = run(`defiCreate(data, { name: 'Dips', goal: 50, length: 45 }, ${now}).id`);
    assert.equal(run(`defiLastDay(data.defis['${w}'], ${now})`), '2026-12-12');
    assert.equal(run(`defiLastDay(data.defis['${d}'], ${now})`), '2026-12-15');
    assert.equal(run(`defiAddCheck(data, '${d}', 10, '2026-12-15', ${T(2026, 12, 15, 20)}).ok`), true, 'dernier jour : on note');
    assert.equal(run(`defiAddCheck(data, '${d}', 10, '2026-12-16', ${T(2026, 12, 16, 8)}).error`), 'day', 'lendemain : refusé');
    const plan = run(`defiReminderPlan(data, ${T(2026, 12, 5, 9)}).filter(r => r.title === 'Pompes').map(r => localISO(r.at))`);
    assert.equal(plan.at(-1), '2026-12-12', 'rappels jusqu\'au dernier jour, pas après');
    assert.equal(run(`defiCloseFinished(data, ${T(2026, 12, 12, 23, 58)})`), 0, 'pas avant la fin du dernier jour');
    assert.equal(run(`defiCloseFinished(data, ${T(2026, 12, 13, 0, 1)})`), 1, '6 semaines : fermé le lendemain');
    assert.equal(run(`localISO(data.defis['${w}'].endedAt)`), '2026-12-12');
    assert.equal(run(`defiCloseFinished(data, ${T(2026, 12, 16, 0, 1)})`), 1, '45 jours : fermé le lendemain');
    // Pause de 3 jours : la fin recule d'autant
    reset();
    const p = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 45 }, ${now}).id`);
    run(`data.defis['${p}'].pauses = [{ from: '2026-11-10', to: '2026-11-12' }]`);
    assert.equal(run(`defiLastDay(data.defis['${p}'], ${now})`), '2026-12-18');
  });

  test('défis (durée) : un an, pauses comprises, rien de perdu ni compté manqué à tort', () => {
    reset();
    const id = run(`defiCreate(data, { name: 'Pompes', goal: 10, length: 365 }, ${T(2025, 11, 1, 9)}).id`);
    run(`data.defis['${id}'].pauses = [{ from: '2026-01-01', to: '2026-01-20' }]`);
    assert.equal(run(`defiLastDay(data.defis['${id}'], ${T(2026, 6, 1)})`), '2026-11-20', '365 jours + 20 jours de pause');
    // Tous les jours tenus (sauf la pause)
    run(`(() => { const c = data.defis['${id}']; for (let day = '2025-11-01'; day <= '2026-11-20'; day = defiAddDays(day, 1)) if (!defiPausedOn(c, day)) c.log[day] = [{ id: 'c' + day.replace(/-/g, ''), n: 10, at: 1 }]; })()`);
    const end = T(2026, 11, 21, 8);
    assert.equal(run(`defiCloseFinished(data, ${end})`), 1);
    run(`sanitizeDefis(data, ${T(2026, 11, 30)})`);
    const s = run(`defiStats(data.defis['${id}'], '2026-11-30')`);
    assert.equal(s.held, 365, `365 jours tenus (${s.held})`);
    assert.equal(s.missed, 0, 'le début du défi, gardé au nettoyage, n\'est pas compté manqué');
    assert.equal(s.dayNo, 365);
    assert.equal(run(`defiStreak(data.defis['${id}'], '2026-11-20')`), 365);
    assert.equal(run(`defiPeriodSummary(data, '2026-01-01', '2026-12-31', '2026-11-30')[0].held`), 324 - 20, 'récap de l\'année 2026 (1er janvier au 20 novembre, sans la pause)');
    // Taille d'un an compacté : petite
    assert.ok(run('profileBytes(profilePayload(data))') < 40000);
  });

  test('défis (durée) : modifier, passer en semaines, jamais plus court que les jours faits', () => {
    reset();
    const id = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 30 }, ${T(2026, 11, 1, 9)}).id`);
    const now = T(2026, 11, 12, 10);   // jour 12
    assert.equal(run(`defiMinDays(data.defis['${id}'], ${now})`), 12);
    assert.equal(run(`defiEdit(data, '${id}', { length: 11, goal: 5 }, ${now})`), false, 'plus court que les 12 jours faits : refusé');
    assert.equal(run(`defiGoal(data.defis['${id}'])`), 100, 'refusé : rien de changé');
    assert.equal(run(`defiEdit(data, '${id}', { length: 56, unit: 'w' }, ${now})`), true);
    sameJSON(run(`[data.defis['${id}'].days, data.defis['${id}'].unit, data.defis['${id}'].length, defiLengthText(data.defis['${id}'])]`), [56, 'w', 0, '8 semaines']);
    assert.equal(run(`defiEdit(data, '${id}', { length: 60 }, ${now})`), true);
    sameJSON(run(`[data.defis['${id}'].days, data.defis['${id}'].unit, data.defis['${id}'].length]`), [60, undefined, 60]);
    assert.equal(run(`defiEdit(data, '${id}', { length: 0 }, ${now})`), true, 'sans fin');
    assert.equal(run(`defiLastDay(data.defis['${id}'], ${now})`), null);
    assert.equal(run(`defiEdit(data, '${id}', { length: 400 }, ${now})`), false);
  });

  test('défis (durée, synchro) : un appareil resté sur une version d\'avant ne casse pas un défi de 45 jours', () => {
    reset();
    const now = T(2026, 11, 10, 9);
    const id = run(`defiCreate(data, { name: 'Pompes', goal: 100, length: 42, unit: 'w' }, ${T(2026, 11, 1, 9)}).id`);
    // Ce que renvoie l'ancienne version : length hors de [30, 60, 0] lu 0, days et unit oubliés ; puis elle change
    // l'objectif (plus récent) et note 20 pompes
    const oldOf = (extra = '') => run(`(() => { const o = JSON.parse(JSON.stringify(data.defis)); const c = o['${id}']; delete c.days; delete c.unit; c.length = 0; ${extra}; return o; })()`);
    const old = oldOf(`c.goals.push({ from: '2026-11-10', n: 80 }); c.at = ${now}; c.log['2026-11-10'] = [{ id: 'old1', n: 20, at: ${now} }]`);
    run(`defiAdd(data, '${id}', 30, '2026-11-10', ${now} - 1000)`);
    for (const [a, b] of [['data.defis', j(old)], [j(old), 'data.defis']]) {
      const m = run(`mergeDefis(${a}, ${b}, ${now})['${id}']`);
      sameJSON([m.days, m.unit, m.length], [42, 'w', 0], 'durée de 6 semaines gardée');
      assert.equal(run(`defiGoalOn(${j(m)}, '2026-11-10')`), 80, 'l\'objectif changé là-bas gagne');
      assert.equal(run(`defiDayTotal(${j(m)}, '2026-11-10')`), 50, 'ajouts des deux appareils réunis');
    }
    assert.equal(run(`stableJson(mergeDefis(data.defis, ${j(old)}, ${now})) === stableJson(mergeDefis(${j(old)}, data.defis, ${now}))`), true, 'commutative');
    // Même date de modification (l'ancienne version n'a fait que renvoyer le défi) : rien ne change non plus
    const same = oldOf();
    for (const [a, b] of [['data.defis', j(same)], [j(same), 'data.defis']]) {
      const m = run(`mergeDefis(${a}, ${b}, ${now})['${id}']`);
      sameJSON([m.days, m.unit], [42, 'w']);
    }
    // Là-bas on choisit vraiment 30 jours : ce choix gagne
    const thirty = oldOf(`c.length = 30; c.at = ${now}`);
    const m30 = run(`mergeDefis(data.defis, ${j(thirty)}, ${now})['${id}']`);
    sameJSON([m30.days, m30.unit, m30.length], [30, undefined, 30]);
    // Par le profil du compte (applyRemoteProfile), comme dans l'app
    run(`__meta = emptySyncMeta('u'); __meta.profileHash = 'x'`);
    run(`applyRemoteProfile(data, { doc: { defis: ${j(old)}, weeklyGoal: 4 }, updated_at: '2026-11-24T10:00:00Z' }, __meta)`);
    sameJSON(run(`[data.defis['${id}'].days, data.defis['${id}'].unit, defiLengthText(data.defis['${id}'])]`), [42, 'w', '6 semaines']);
    // Ici, la version nouvelle passe en sans fin : un vieil état « 6 semaines » ne revient pas
    reset();
    const id2 = run(`defiCreate(data, { name: 'Dips', goal: 50, length: 45 }, ${T(2026, 11, 1, 9)}).id`);
    const before = run('JSON.parse(JSON.stringify(data.defis))');
    run(`defiEdit(data, '${id2}', { length: 0 }, ${now})`);
    for (const [a, b] of [['data.defis', j(before)], [j(before), 'data.defis']]) assert.equal(run(`mergeDefis(${a}, ${b}, ${now})['${id2}'].days`), 0);
    // Un nouvel appareil sur un défi d'avant (30 jours, sans days) : rien ne change
    const legacy = { [id2]: { ...before[id2], days: undefined, length: 30, at: 1 } };
    delete legacy[id2].days;
    assert.equal(run(`mergeDefis(${j(legacy)}, {}, ${now})['${id2}'].days`), 30);
  });

  test('défis (audit m3) : Arrêter puis Annuler remet le rappel', () => {
    const id = make({ remind: '07:30' });
    run(`defiStop(data, '${id}', ${T(2026, 11, 2)}); defiResume(data, '${id}', ${T(2026, 11, 2)})`);
    assert.equal(run(`data.defis['${id}'].remind`), '07:30');
    assert.ok(run(`defiReminderPlan(data, ${T(2026, 11, 2, 6)}).length`) > 0);
  });
}
