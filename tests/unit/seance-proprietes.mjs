// ═══════════════════════════════════════════════════════════
//  Scripts bugs SB-135 (T31, docs/SCRIPTS_BUGS.md) : l'état d'une série ne déborde jamais sur la suivante.
//  Des milliers de séances tirées au hasard (échauffement, unilatéral noté par bras, superset, drop set, rest-pause,
//  cluster, tempo guidé), validées dans un ordre au hasard avec les VRAIES fonctions de la séance (validateSet de
//  js/features/session.js, validateSide2 de session-unilateral.js, validateSub de session-intensif.js), sans DOM :
//  l'affichage, les sons et le repos sont des fonctions vides ici.
//  Après chaque geste :
//  - une série où l'on n'a rien fait garde son état d'origine (ni validée, ni second côté, ni sous-série, ni technique,
//    ni RIR, ni note venus de la précédente) ; seules sa charge et ses reps peuvent être reprises (pré-remplissage) ;
//  - le second côté d'une série au tempo guidé propose le chrono de préparation dès qu'il est l'étape suivante, quelle
//    que soit la façon dont le premier côté a été validé (SB-133, généralisé) ;
//  - une série finie n'a plus d'étape à faire (setNextStep), et son repos est le repos normal.
// ═══════════════════════════════════════════════════════════
import vm from 'node:vm';
import { forAll, runs } from './proprietes.mjs';

const EXTRA = ['js/data/active-session.js', 'js/features/session-gestures.js', 'js/features/session-unilateral.js', 'js/features/session-intensif.js', 'js/features/effort-tempo.js'];

export default function ({ test, assert, appContext }) {
  test('scripts bugs SB-135 : l\'état d\'une série ne déborde jamais sur la suivante (unilatéral, superset, drop set, échauffement, tempo)', async () => {
    const noop = () => {};
    const c = appContext({
      setTimeout: () => 0, clearTimeout: noop, requestAnimationFrame: noop, addEventListener: noop, removeEventListener: noop,
      document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: noop, activeElement: null, documentElement: { classList: { toggle: noop, add: noop, remove: noop } } },
    }, { extra: EXTRA });
    const run = code => vm.runInContext(code, c);
    // Ce qui touche l'écran, le son et le repos : sans effet ici (le repos est relevé pour la règle « repos normal »)
    run(`
      globalThis.__rest = [];
      render = () => {}; haptic = () => {}; afterPaint = () => {}; scrollToCurrent = () => {}; focusCurrentSet = () => {};
      openRest = (s) => __rest.push(['open', s]); stopRest = () => __rest.push(['stop']); resumeRest = () => {}; restSnapshot = () => null;
      closeSessSheets = () => {}; sessionUndo = () => {}; syncWatch = () => {}; announce = () => {}; validationSound = () => {}; globalThis.capitalize ??= s => s.charAt(0).toUpperCase() + s.slice(1);   // js/features/history.js, hors de ce contexte
    `);
    const J = v => JSON.stringify(v);
    let n = 0;
    await forAll(runs(1500), r => {
      n++;
      // Séance au hasard : 1 à 4 exercices, superset possible entre deux voisins
      const nEx = r.int(1, 4);
      const exs = Array.from({ length: nEx }, (_, i) => {
        const uni = r.bool(0.5), tempo = r.bool(0.4);
        const name = uni ? r.pick(['Rowing un bras', 'Curl concentration un bras', 'Fente bulgare une jambe']) : r.pick(['Développé couché', 'Squat', 'Tirage horizontal']);
        const warm = r.int(0, 2), work = r.int(1, 4);
        const sets = [
          ...Array.from({ length: warm }, () => ({ weight: '20', reps: '10', plannedWeight: '20', prev: null, done: false, warmup: true })),
          ...Array.from({ length: work }, () => ({ weight: String(r.int(8, 40) * 2.5), reps: r.pick(['', '8', '10', '12']), plannedWeight: '', prev: r.bool() ? { weight: '50', reps: '8' } : null, done: false })),
        ];
        return { id: 'e' + i, exId: 'x' + i, name, sets, ...(tempo ? { tempo: '3-1-1-0', tempoGuide: true } : {}), rest: 90 };
      });
      if (nEx > 1 && r.bool(0.4)) { const i = r.int(0, nEx - 2); exs[i].ss = 'ab'; exs[i + 1].ss = 'ab'; }
      const prep = { techs: [], sides: [] };
      exs.forEach((ex, ei) => {
        if (/un bras|une jambe/.test(ex.name) && r.bool(0.7)) prep.sides.push(ei);
        ex.sets.forEach((s, si) => { if (!s.warmup && r.bool(0.35)) prep.techs.push([ei, si, r.pick(['drop', 'restpause', 'cluster', 'top', 'backoff', 'drop']), r.int(0, 2)]); });
      });
      run(`activeSession = { programme: 'ppl', category: 'push', startedAt: Date.now(), exercises: ${J(exs)} };
        for (const [ei, si, t, more] of ${J(prep.techs)}) { const s = activeSession.exercises[ei].sets[si]; applyTech(s, t); for (let k = 0; k < more; k++) addSubSet(s); }
        for (const ei of ${J(prep.sides)}) exSides(activeSession.exercises[ei]);
        globalThis.__fresh = JSON.parse(JSON.stringify(activeSession.exercises));`);
      // État d'une série hors charge et reps (ce qui ne doit jamais venir d'une autre série)
      const STATE = `s => JSON.stringify({ done: !!s.done, warmup: !!s.warmup, tech: s.tech ?? null, rir: s.rir ?? null, note: s.note ?? null,
        sub: (s.sub || []).map(x => !!x.done), side2: s.side2 ? { done: !!s.side2.done, sub: (s.side2.sub || []).map(x => !!x.done) } : null })`;
      const touched = new Set();
      for (let g = 0; g < 80; g++) {
        // Gestes possibles maintenant : valider une série à faire (dans l'ordre ou non), son second côté, une sous-série
        const moves = run(`(() => {
          const out = [];
          activeSession.exercises.forEach((ex, ei) => ex.sets.forEach((s, si) => {
            if (!s.done) { out.push(['set', ei, si]); return; }
            const nx = setNextStep(s);
            if (!nx) return;
            if (nx.k < 0) out.push(['side2', ei, si]); else out.push(['sub', ei, si, nx.k, nx.side]);
          }));
          return out;
        })()`);
        if (!moves.length) break;
        // Le plus souvent l'étape en cours (la suite naturelle), parfois une autre série plus loin
        const mv = r.bool(0.8) ? moves[0] : r.pick(moves);
        const [kind, ei, si] = mv;
        touched.add(`${ei}:${si}`);
        const before = run(`(${STATE})(activeSession.exercises[${ei}].sets[${si}])`);
        run(`__rest.length = 0;`);
        if (kind === 'set') run(`validateSet(${ei}, ${si})`);
        else if (kind === 'side2') {
          // Second côté au tempo guidé : le chrono de préparation est proposé (SB-133), quelle que soit la validation du premier
          const due = run(`(() => { const ex = activeSession.exercises[${ei}], s = ex.sets[${si}]; return { due: tempoSide2Due(ex, s), tempo: ex.tempoGuide === true && !!unilateralLimb(ex) }; })()`);
          if (due.tempo) assert.equal(due.due, true, `chrono de préparation du second côté proposé (exercice ${ei}, série ${si})`);
          run(`validateSide2({ ei: '${ei}', si: '${si}' })`);
        } else {
          // Reps de la sous-série tapées quand rien n'est proposé (ni saisie, ni « Avant »)
          run(`(() => { const s = activeSession.exercises[${ei}].sets[${si}], x = (${mv[4]} === 2 ? s.side2 : s).sub[${mv[3]}];
            if (!String(x.reps ?? '').trim() && !x.prev?.reps) x.reps = '${r.int(2, 8)}'; })()`);
          run(`validateSub({ ei: '${ei}', si: '${si}', k: '${mv[3]}', side: '${mv[4]}' })`);
        }
        const after = run(`(${STATE})(activeSession.exercises[${ei}].sets[${si}])`);
        assert.notEqual(after, before, `le geste ${J(mv)} fait avancer la série`);
        // RIR et note posés sur la série qu'on vient de valider, parfois (sélecteur RIR, note de série)
        if (r.bool(0.3)) run(`activeSession.exercises[${ei}].sets[${si}].rir = ${r.int(0, 4)}`);
        if (r.bool(0.15)) run(`activeSession.exercises[${ei}].sets[${si}].note = 'Coude'`);
        // Les séries jamais touchées : état d'origine
        const leaks = run(`(() => {
          const st = ${STATE}, out = [];
          activeSession.exercises.forEach((ex, ei) => ex.sets.forEach((s, si) => {
            if (${J([...touched])}.includes(ei + ':' + si)) return;
            const f = __fresh[ei].sets[si];
            if (st(s) !== st(f)) out.push({ ei, si, now: st(s), was: st(f) });
          }));
          return out;
        })()`);
        assert.equal(J(leaks), '[]', `état reçu d'une autre série après ${J(mv)} (cas ${n})`);
        // Série finie : plus rien à faire, et le repos qui suit est le repos normal (jamais la pause d'une technique)
        const fin = run(`(() => { const s = activeSession.exercises[${ei}].sets[${si}]; return { complete: setSteps(s).every(st => st.x?.done), next: setNextStep(s), pause: techPauseAfter(s) }; })()`);
        if (fin.complete) {
          assert.equal(fin.next, null, `série finie sans étape à faire (${J(mv)})`);
          assert.equal(fin.pause, null, `série finie : repos normal (${J(mv)})`);
        }
      }
    });
    run('activeSession = null;');
  });
}
