// ═══════════════════════════════════════════════════════════
//  Effort visé prescrit par le coach (vague B, n° 7 de l'audit du 04/12/2026) : RPE ou RIR, et % du 1RM, champs
//  facultatifs d'un exercice. Format envoyé, prescription pour un élève, import de programme, séance de l'élève, site
//  du coach. Logique : js/data/coach-presc.js
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, reset, assert, sameJSON, ROOT }) {
  const S = JSON.stringify;
  const clean = e => run(`cleanSentProgramme(${S({ name: 'P', sessions: [{ key: 'a', label: 'A', exercises: [{ name: 'Squat barre', sets: 3, ...e }] }] })}).sessions[0].exercises[0]`);

  test('Effort visé : bornes, une seule cible (RPE avant RIR), ancienne forme écartée', () => {
    reset();
    sameJSON(clean({ rpe: 8, pct: 75 }), { name: 'Squat barre', sets: 3, rpe: 8, pct: 75 });
    sameJSON(clean({ rpe: '8,5' }), { name: 'Squat barre', sets: 3, rpe: 8.5 }, 'demi-point, virgule acceptée');
    sameJSON(clean({ rir: 2 }), { name: 'Squat barre', sets: 3, rir: 2 });
    sameJSON(clean({ rir: 0 }), { name: 'Squat barre', sets: 3, rir: 0 }, '0 RIR : jusqu\'à l\'échec');
    sameJSON(clean({ rpe: 9, rir: 1 }), { name: 'Squat barre', sets: 3, rpe: 9 }, 'les deux : le RPE seul');
    sameJSON(clean({ rpe: 8.3, rir: 6, pct: 120 }), { name: 'Squat barre', sets: 3 }, 'hors bornes : rien');
    sameJSON(clean({ rpe: 5.5, pct: 29 }), { name: 'Squat barre', sets: 3 });
    sameJSON(clean({ rir: 1.5, pct: 72.5 }), { name: 'Squat barre', sets: 3 }, 'RIR et % entiers');
    // Programme local : mêmes règles au chargement
    run(`data.programmes.ppl.exercises.push[0].rpe = 11; data.programmes.ppl.exercises.push[0].rir = 3; data.programmes.ppl.exercises.push[0].pct = '80'; sanitizeData(data)`);
    sameJSON(run(`[data.programmes.ppl.exercises.push[0].rpe, data.programmes.ppl.exercises.push[0].rir, data.programmes.ppl.exercises.push[0].pct]`), [undefined, 3, 80]);
  });

  test('Effort visé : textes de l\'élève et du coach, charge tirée du 1RM estimé', () => {
    reset();
    sameJSON(run(`prescEffortParts({ rpe: 8, pct: 75 })`), ['RPE 8', '75 % 1RM']);
    sameJSON(run(`prescEffortParts({ rir: 2 })`), ['2 RIR']);
    assert.equal(run(`prescEffortSpoken({ rpe: 8.5, pct: 75 })`), 'effort 8,5 sur 10, 75 % du max');
    assert.equal(run(`prescEffortSpoken({ rir: 1 })`), '1 rep en réserve');
    assert.equal(run(`prescEffortSpoken({ rir: 0 })`), 'aucune rep en réserve');
    assert.equal(run(`prescPctKg({ pct: 75 }, 110)`), 82.5, '75 % de 110 kg, au cran de 2,5 kg');
    assert.equal(run(`prescPctKg({ pct: 80 }, 103, 5)`), 80, 'machine à crans de 5 kg');
    assert.equal(run(`prescPctKg({ pct: 75 }, null)`), null, '1RM inconnu : pas de charge');
    assert.equal(run(`prescPctKg({}, 100)`), null);
  });

  test('Effort visé : prescrit pour un élève (programmeToSent), « Aucun » retire celui du programme', () => {
    reset();
    run(`data.programmes.ppl.exercises.push = [{ id: 'dc', name: 'Développé couché', sets: 3, repMin: 8, repMax: 12, rpe: 7 }]`);
    const sent = over => run(`programmeToSent(data, 'ppl', ${S(over)}).sessions.find(s => s.key === 'push').exercises[0]`);
    const keep = sent({});
    sameJSON([keep.rpe, keep.rir, keep.pct], [7, undefined, undefined], 'celui du programme');
    const o = sent({ presc: { push: { dc: { rir: 2, pct: 75 } } } });
    sameJSON([o.rpe, o.rir, o.pct], [undefined, 2, 75], 'RIR à la place du RPE du programme');
    const none = sent({ presc: { push: { dc: { effort: 'none' } } } });
    sameJSON([none.rpe, none.rir], [undefined, undefined], '« Aucun » pour cet élève');
    sameJSON(run(`cleanCoachPresc({ rpe: 8, rir: 2, pct: 200 }, 3)`), { rpe: 8 });
    assert.equal(run(`cleanCoachPresc({ effort: 'none', rpe: 9 }, 3).effort`), undefined, 'une valeur l\'emporte sur « Aucun »');
  });

  test('Effort visé : reçu par l\'élève, gardé dans son programme, montré en séance avec la charge du 1RM', () => {
    reset();
    for (const k of ['routeTo', 'requestWakeLock', 'otaSessionChanged']) run(`globalThis.${k} ||= () => {}`);
    run(`globalThis.__ef = { render, persistSession, sp: globalThis.sessProg }; render = () => {}; persistSession = () => {};
      globalThis.sessProg = () => data.programmes[activeSession.programme];`);
    try {
      const item = { id: 'force', sentAt: 1, data: { name: 'Force', sessions: [{ key: 'sB', label: 'Bas', color: '#34C759', exercises: [
        { name: 'Squat barre', sets: 3, repMin: 6, repMax: 8, rpe: 8, pct: 75 }, { name: 'Presse à cuisses', sets: 3, repMax: 12, rir: 2, load: 120, pct: 70 }] }] } };
      const id = run(`importCoachProgramme(data, ${S(item)}, { user_id: 'abcdefgh', username: 'max' })`);
      sameJSON(run(`data.programmes['${id}'].exercises.sB.map(e => [e.rpe, e.rir, e.pct])`), [[8, undefined, 75], [undefined, 2, 70]]);
      assert.equal(run(`coachProgrammeStatus(data, ${S(item)}).modified`), false, 'empreinte stable avec ces champs');
      run(`data.activeProgramme = '${id}'; data.programmes['${id}'].exercises.sB[0].est1RM = 110; startSession('sB')`);
      const first = run(`exEffortHtml(activeSession.exercises[0])`);
      assert.match(first, /RPE 8 · 75 % 1RM ≈ 82,5 kg/);
      assert.match(first, /Visé : effort 8 sur 10, 75 % du max, environ 82,5 kilos/);
      sameJSON(run(`activeSession.exercises[0].sets.map(s => s.weight)`).filter(Boolean), [], 'la charge du % est proposée, jamais écrite dans les cases');
      // Charge prescrite en kg : le % reste affiché, sans charge tirée du 1RM (la charge du coach fait foi)
      assert.match(run(`exGoalHtml(activeSession.exercises[1])`), /Coach : 120 kg/);
      assert.match(run(`exEffortHtml(activeSession.exercises[1])`), /2 RIR · 70 % 1RM</);
      // Exercice fini : la ligne s'en va
      run(`activeSession.exercises[0].sets.forEach(s => { s.weight = '80'; s.reps = '7'; s.done = true; })`);
      assert.equal(run(`exEffortHtml(activeSession.exercises[0])`), '');
    } finally {
      run(`render = __ef.render; persistSession = __ef.persistSession; globalThis.sessProg = __ef.sp; activeSession = null;`);
    }
  });

  test('Effort visé : import d\'un programme, RPE, RIR et % en champs quand c\'est sans ambiguïté', () => {
    reset();
    const ex = txt => {
      const d = run(`planParse(${S(`Jambes\n${txt}`)})`);
      return run(`planExercise(${S(d.sessions[0].items[0])})`);
    };
    const a = ex('Squat 4x6 RPE 8 75%');
    sameJSON([a.rpe, a.rir, a.pct, a.consigne], [8, undefined, 75, undefined]);
    const b = ex('Presse 3x10 RIR 2');
    sameJSON([b.rpe, b.rir, b.consigne], [undefined, 2, undefined]);
    const c = ex('Squat 4x6 RPE 8 RIR 2');
    sameJSON([c.rpe, c.rir], [undefined, undefined], 'les deux : ambigu, laissé en consigne');
    assert.match(c.consigne, /RPE 8 · RIR 2/);
    const d = ex('Squat 5x5 RPE 5');
    assert.equal(d.rpe, undefined); assert.match(d.consigne, /RPE 5/, 'sous 6 : en consigne');
  });

  test('Effort visé : site du coach, réglé dans les Réglages de l\'exercice et envoyé', () => {
    const html = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8');
    const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => path.normalize(path.join('coach-web', m[1])));
    const store = new Map();
    const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, atob, btoa, TextEncoder, TextDecoder, crypto: globalThis.crypto,
      localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
      navigator: {}, addEventListener() {}, document: { querySelector: () => null, getElementById: () => null, addEventListener() {} } };
    sandbox.window = sandbox;
    const ctx = vm.createContext(sandbox);
    for (const f of files.filter(f => !f.endsWith('main.js'))) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    const desk = code => vm.runInContext(code, ctx);
    desk(`globalThis.__e = { name: 'Squat barre', sets: 3, repMin: 6, repMax: 8 }`);
    assert.equal(desk(`deskPgPatch(__e, 'effortVal', '8')`), false, 'sans mode choisi : rien');
    assert.equal(desk(`deskPgPatch(__e, 'effortMode', 'rpe')`), true);
    sameJSON(desk(`deskPgEffort(__e)`), { mode: 'rpe', val: 8, pct: null }, 'RPE 8 proposé d\'office');
    assert.equal(desk(`deskPgPatch(__e, 'effortVal', '8,5')`), true);
    assert.equal(desk(`deskPgPatch(__e, 'effortVal', '11')`), false, 'hors bornes : refusé, la valeur reste');
    assert.equal(desk(`__e.rpe`), 8.5);
    assert.equal(desk(`deskPgPatch(__e, 'effortMode', 'rir')`), true);
    sameJSON(desk(`[__e.rpe, __e.rir]`), [undefined, 2]);
    assert.equal(desk(`deskPgPatch(__e, 'pct', '75')`), true);
    assert.equal(desk(`deskPgPatch(__e, 'pct', '150')`), false);
    const out = desk(`deskPgPayload({ name: 'P', sessions: [{ key: 'a', label: 'A', color: '#8E8E93', exercises: [__e] }] }, 'p1')`);
    sameJSON([out.ok, out.data.sessions[0].exercises[0].rir, out.data.sessions[0].exercises[0].pct], [true, 2, 75]);
    assert.equal(desk(`deskPgPatch(__e, 'effortMode', '')`), true);
    assert.equal(desk(`deskPgPatch(__e, 'pct', '')`), true);
    sameJSON(desk(`deskPgEffort(__e)`), { mode: '', val: null, pct: null }, 'Aucun et % vidé');
  });
}
