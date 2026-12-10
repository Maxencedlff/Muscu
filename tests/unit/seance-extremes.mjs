// ═══════════════════════════════════════════════════════════
//  Chasse aux bugs « séance, données extrêmes » du 10/12 (docs/SCRIPTS_BUGS.md, F07 et F08 : SB-454 à SB-458, SB-139)
//  Séances vides, énormes (60 exercices, 30 séries, 500 séances d'historique), noms à emoji, très longs, RTL ou en HTML,
//  charges à 0, au centième, au plafond, en kg et en lb, reps de 1 à 100, virgule et point : rien ne plante, rien ne se
//  perd au rechargement, rien ne s'affiche en NaN, et ni les records, ni le 1RM, ni le volume ne sont faussés.
//  Les VRAIES fonctions de la séance (validateSet, sessionHistoryEntry, sessionRecords, buildSummary, renderSummary),
//  sans DOM : l'affichage, les sons et le repos sont des fonctions vides ici (comme seance-proprietes.mjs).
// ═══════════════════════════════════════════════════════════
import vm from 'node:vm';
import { forAll } from './proprietes.mjs';

const EXTRA = ['js/data/active-session.js', 'js/features/session-gestures.js', 'js/features/session-unilateral.js', 'js/features/session-intensif.js', 'js/features/effort-tempo.js'];

// Noms extrêmes : emoji composés, 80 caractères (EX_NAME_MAX), mot sans coupure, arabe, HTML, guillemets
const NAMES = ['Développé couché', '🏋️‍♂️💪 Squat 🦵', 'Tirage ' + 'horizontal'.repeat(7), '<img src=x onerror=alert(1)>', 'تمرين الصدر',
  'Curl « marteau » & "co"', 'Rowing un bras', 'Fente bulgare une jambe', 'Anticonstitutionnellementissimement', 'Dips'];

export default function ({ test, assert, appContext }) {
  const noop = () => {};
  const session = () => {
    const c = appContext({
      setTimeout: () => 0, clearTimeout: noop, requestAnimationFrame: noop, addEventListener: noop, removeEventListener: noop,
      document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: noop, activeElement: null, documentElement: { classList: { toggle: noop, add: noop, remove: noop } } },
    }, { extra: EXTRA });
    const run = code => vm.runInContext(code, c);
    run(`render = () => {}; haptic = () => {}; afterPaint = () => {}; scrollToCurrent = () => {}; focusCurrentSet = () => {};
      openRest = () => {}; stopRest = () => {}; resumeRest = () => {}; restSnapshot = () => null; closeSessSheets = () => {};
      sessionUndo = () => {}; syncWatch = () => {}; announce = () => {}; validationSound = () => {};
      globalThis.capitalize ??= s => s.charAt(0).toUpperCase() + s.slice(1);   // js/features/history.js, hors de ce contexte
      // Bilan : morceaux d'écran des autres parties (partage, social, Strava, coach, force), hors de ce contexte
      for (const k of ['shareStoryButton', 'summarySocialGroup', 'stravaSummaryGroup', 'coachNotesHint', 'summaryStrengthHtml'])
        if (typeof globalThis[k] !== 'function') globalThis[k] = () => '';
      data = makeDefaultData(); data.schema = SCHEMA;`);
    return run;
  };
  const J = v => JSON.stringify(v);

  // ── SB-454 : charge en lb au plafond ───────────────────────
  test('scripts bugs SB-454 : toute charge acceptée en lb tient sous 1000 kg et survit au rechargement', () => {
    const run = session();
    run(`data.unit = 'lbs'`);
    // Toutes les valeurs au centième de 2 200 à 2 206 lbs, virgule et point
    const bad = run(`(() => { const out = [];
      for (let c = 220000; c <= 220600; c++) { const v = (c / 100).toFixed(2);
        for (const typed of [v, v.replace('.', ',')]) if (weightOk(typed) && !(parseFloat(storeW(typed)) <= MAX_LOAD_KG)) out.push(typed + ' → ' + storeW(typed)); }
      return out.slice(0, 5); })()`);
    assert.equal(J(bad), '[]', 'charge acceptée mais enregistrée au-delà de 1000 kg (effacée au chargement suivant)');
    assert.equal(run(`weightOk('2205')`), false, '2205 lbs (1000,17 kg) refusé');
    assert.equal(run(`weightOk('2204,6')`), true, '2204,6 lbs (1000 kg affichés en lb) accepté');
    assert.equal(run(`weightMsg()`), 'Poids entre 0 et 2204,6 lbs', 'le message dit la vraie borne');
    // Série au plafond validée, séance enregistrée puis relue comme au lancement : la série est toujours là
    const kept = run(`(() => {
      activeSession = { programme: 'ppl', category: 'push', startedAt: Date.now() - 600000,
        exercises: [{ id: 'e0', exId: 'x0', name: 'Squat', rest: 90, sets: [{ weight: storeW('2204,6'), reps: '1', plannedWeight: '', prev: null, done: false }] }] };
      validateSet(0, 0);
      const h = JSON.parse(JSON.stringify(sessionHistoryEntry('ppl', 'push')));
      return cleanHistoryEntry(h) && h.exercises.length === 1 && h.exercises[0].sets.length === 1 ? fmtW(h.exercises[0].sets[0].weight, { plain: true }) : null;
    })()`);
    assert.equal(kept, '2204,6', 'série au plafond gardée après le nettoyage du chargement');
  });

  // ── SB-455 : reps à virgule ou à deux-points ───────────────
  test('scripts bugs SB-455 : « 8,5 » reps ou « 1:30 » de maintien refusés, jamais enregistrés comme 85 reps ou 130 s', () => {
    const run = session();
    for (const [name, measure, typed] of [['Développé couché', 'reps', '8,5'], ['Développé couché', 'reps', '8.5'], ['Gainage', 'time', '1:30']]) {
      const s = run(`(() => {
        activeSession = { programme: 'ppl', category: 'push', startedAt: Date.now(),
          exercises: [{ id: 'e0', exId: 'x0', name: ${J(name)}, measure: ${J(measure)}, rest: 90, sets: [{ weight: '80', reps: cleanReps(${J(typed)}), plannedWeight: '', prev: null, done: false }] }] };
        validateSet(0, 0);
        return activeSession.exercises[0].sets[0];
      })()`);
      assert.equal(s.done, false, `« ${typed} » (${measure}) refusé à la validation, pas enregistré comme ${s.reps}`);
    }
    // Les saisies qui ne sont que du bruit restent nettoyées
    assert.equal(run(`cleanReps('12abc')`), '12');
    assert.equal(run(`cleanReps('<img src=x>')`), '');
  });

  // ── SB-456 : résumé d'un exercice fini à 30 séries ─────────
  test('scripts bugs SB-456 : le résumé « 30 × 12/11/… » d\'un exercice fini peut passer à la ligne après chaque « / »', () => {
    const run = session();
    const txt = run(`doneSummary({ name: 'Développé couché', sets: Array.from({ length: 30 }, (_, i) => ({ weight: '142.5', reps: String(100 - i), done: true })) })`);
    assert.ok(txt.startsWith('30 × 100/'), txt);
    assert.equal(txt.split('/').length, 30, 'une barre entre chaque série');
    assert.ok(txt.split('/').slice(1).every(p => p.startsWith('​')), `coupure possible après chaque « / » : ${J(txt)}`);
  });

  // ── SB-457 : rest-pause et cluster en lb ───────────────────
  test('scripts bugs SB-457 : rest-pause et cluster reprennent la charge stockée exacte, en lb comme en kg', () => {
    const run = session();
    for (const unit of ['kg', 'lbs']) {
      run(`data.unit = '${unit}'`);
      const bad = run(`(() => { const out = [];
        for (const w of ['22.3', '32.5', '31.75', '20.41', '999.99', '1000', '0.5', '61.23']) for (const t of ['rp', 'cluster']) {
          const got = subAutoKg({ weight: w, tech: t, sub: [{ auto: true }, { auto: true }] }, 0);
          if (got !== w) out.push(t + ' ' + w + ' → ' + got);
        }
        // Drop set arrondi au matériel jusqu'à la charge de la série : la même, exacte
        const d = subAutoKg({ weight: '22.3', tech: 'drop', sub: [{ auto: true }] }, 0, { round: () => 1e9 });
        if (d !== '22.3') out.push('drop 22.3 → ' + d);
        return out; })()`);
      assert.equal(J(bad), '[]', `sous-série à la même charge que la série (${unit})`);
    }
  });

  // ── Séance extrême de bout en bout (SB-139, SB-458) ────────
  test('scripts bugs SB-139, SB-458 : séances extrêmes (1 à 60 exercices, 30 séries, emoji, HTML, kg et lb) : bilan juste, rien de perdu', async () => {
    const run = session();
    // Historique de 500 séances, une fois : records d'avant à battre
    run(`(() => { const now = Date.now(); for (let i = 0; i < 500; i++) data.history.push({ id: 'h' + String(i).padStart(3, '0'), date: now - (i + 1) * 43200000,
      programme: 'ppl', category: 'push', duration: 3600000, notes: '', exercises: ${J(NAMES)}.map((n, k) => ({ exId: 'x' + k, name: n,
        sets: Array.from({ length: 4 }, (_, j) => ({ weight: String((k * 7 + j + i % 13) * 2.5 % 400), reps: String(1 + (i + j) % 20) })) })) });
      data.history.sort(newestFirst); recomputePRFromHistory(); globalThis.__hist = JSON.stringify(data.history); })()`);
    // Charges tapées dans l'unité affichée, telles qu'un utilisateur les écrirait (virgule ou point)
    const LOADS = { kg: ['0', '0,25', '0.5', '22,5', '22.5', '142,5', '999,99', '1000', ''], lbs: ['0', '0,5', '45', '71,7', '225', '315.5', '2204,6', '2205', '2204,7', ''] };
    await forAll(25, r => {
      const unit = r.pick(['kg', 'lbs']);
      const nEx = r.weighted([[1, 1], [3, r.int(2, 8)], [1, 60]]);
      const exs = Array.from({ length: nEx }, (_, i) => {
        const nSets = r.weighted([[3, r.int(1, 5)], [1, 30]]);
        return { id: 'e' + i, exId: 'x' + (i % NAMES.length), name: NAMES[i % NAMES.length], rest: 90,
          sets: Array.from({ length: nSets }, (_, j) => ({ typed: r.pick(LOADS[unit]), reps: String(r.pick([1, 2, 5, 8, 12, 30, 99, 100])), warmup: j === 0 && nSets > 2 && r.bool(0.3) })) };
      });
      const techs = exs.flatMap((ex, ei) => ex.sets.map((s, si) => (!s.warmup && r.bool(0.15) ? [ei, si, r.pick(['drop', 'rp', 'cluster'])] : null)).filter(Boolean));
      if (nEx > 3 && r.bool(0.5)) { exs[1].ss = 'ab'; exs[2].ss = 'ab'; }
      const out = run(`(() => {
        data.history = JSON.parse(__hist); data.unit = '${unit}'; recomputePRFromHistory();
        const exs = ${J(exs)};
        activeSession = { programme: 'ppl', category: 'push', startedAt: Date.now() - 3600000, exercises: exs.map(ex => ({ ...ex,
          sets: ex.sets.map(s => ({ weight: weightOk(s.typed) ? storeW(s.typed) : '', reps: s.reps, plannedWeight: '', prev: null, done: false, ...(s.warmup ? { warmup: true } : {}) })) })) };
        for (const [ei, si, t] of ${J(techs)}) { const s = activeSession.exercises[ei].sets[si]; applyTech(s, t); s.sub.forEach(x => { x.reps = '3'; }); }
        activeSession.exercises.forEach((ex, ei) => ex.sets.forEach((s, si) => { validateSet(ei, si); (s.sub || []).forEach((x, k) => validateSub({ ei: String(ei), si: String(si), k: String(k), side: '1' })); }));
        sessionNotes = '🔥'.repeat(2500);
        const entry = sessionHistoryEntry('ppl', 'push');
        const prior = JSON.parse(JSON.stringify(data.history));
        entry.records = sessionRecords(entry, data.history);
        data.history.unshift(entry); data.history.sort(newestFirst); recomputePRFromHistory();
        lastSummary = buildSummary(entry);
        const html = renderSummary();
        // Relu comme au lancement suivant (sauvegarde, puis nettoyage de chaque séance)
        const reread = JSON.parse(JSON.stringify(entry));
        const ok = cleanHistoryEntry(reread);
        // Volume attendu, recompté à la main : charge × reps des séries de travail et de leurs sous-séries
        let vol = 0;
        for (const ex of entry.exercises) if (measureOf(ex) === 'reps')
          for (const s of ex.sets.filter(s => !s.warmup)) for (const x of [s, ...(s.sub || [])]) vol += (parseFloat(x.weight) || 0) * parseInt(x.reps);
        // Charge record d'avant de chaque exercice (même programme, même séance)
        const before = {};
        for (const h of prior) if (h.category === 'push') for (const ex of h.exercises) for (const s of ex.sets) if (!s.warmup)
          before[ex.name] = Math.max(before[ex.name] ?? 0, parseFloat(s.weight) || 0);
        const pr = {};
        for (const ex of data.programmes.ppl.exercises.push || []) pr[ex.name] = ex.est1RM;
        return { n: entry.exercises.length, sets: entry.exercises.map(e => e.sets.length), rereadOk: ok, rereadSets: ok ? reread.exercises.map(e => e.sets.length) : null,
          same: ok && JSON.stringify(reread.exercises.map(e => e.sets)) === JSON.stringify(entry.exercises.map(e => e.sets)),
          notes: Array.from(entry.notes).length, vol, smVol: lastSummary.volume, smSets: lastSummary.sets,
          bad: (html.match(/.{0,40}(NaN|undefined|Infinity|\\[object).{0,20}/g) || []).slice(0, 3), injected: /<img src=x/.test(html),
          records: entry.records.map(x => ({ ...x, prev: before[x.ex] ?? null })),
          maxOne: Object.fromEntries(entry.exercises.map(e => [e.name, Math.max(0, ...e.sets.filter(s => !s.warmup && parseInt(s.reps) === 1).map(s => parseFloat(s.weight) || 0))])), pr };
      })()`);
      const ctx = `(${unit}, ${nEx} exercices)`;
      // Chaque série validée est dans la séance, et la séance relue est identique (rien d'effacé au chargement suivant)
      assert.equal(out.n, nEx, `tous les exercices enregistrés ${ctx}`);
      assert.equal(J(out.sets), J(exs.map(e => e.sets.length)), `toutes les séries enregistrées ${ctx}`);
      assert.ok(out.rereadOk && out.same, `séance relue identique au lancement suivant ${ctx} : ${J(out.rereadSets)} pour ${J(out.sets)}`);
      assert.equal(out.notes, 2000, 'notes coupées à 2000 caractères, emoji entiers');
      // Bilan : volume recompté, aucun NaN, aucun HTML injecté
      assert.ok(Number.isFinite(out.smVol) && Math.abs(out.smVol - out.vol) < 1e-6 * Math.max(1, out.vol), `volume du bilan ${out.smVol} = ${out.vol} ${ctx}`);
      assert.equal(J(out.bad), '[]', `bilan sans NaN ni undefined ${ctx}`);
      assert.equal(out.injected, false, 'nom en HTML échappé');
      // Records : une charge record dépasse vraiment la charge d'avant ; 1RM estimé jamais sous une série d'une rep
      for (const rec of out.records) if (rec.kind === 'charge') assert.ok(rec.after > rec.before && rec.before === rec.prev, `record de charge juste ${J(rec)}`);
      for (const [name, one] of Object.entries(out.maxOne)) if (one > 0 && out.pr[name] != null) assert.ok(out.pr[name] >= one, `1RM estimé de ${name} (${out.pr[name]}) ≥ ${one}, charge levée une fois`);
    });
  });
}
