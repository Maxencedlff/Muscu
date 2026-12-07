// ═══════════════════════════════════════════════════════════
//  Sons programmés des minuteurs (js/core/sound-cues.js) : décompte 3-2-1 et GO du repos, secondes de l'effort, tempo
// ═══════════════════════════════════════════════════════════
//
// Bug du 07/12/2026 (iPhone de Maxence) : bips du 3-2-1 irréguliers, « vite puis lent ». Chaque bip partait d'un tic JS
// et d'un appel natif à lui seul. Ici : les sons à venir partent d'un bloc, leurs écarts inscrits dans les notes.
// Horloge simulée (Date.now de la sandbox) : ces tests vérifient la logique ; tests/test_bips_321.py mesure à l'horloge
// réelle dans un navigateur, page chargée.
//
// La fausse lecture iOS suit le vrai module : un nouveau son remplace celui en cours (.interrupts), stop coupe tout.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, assert, ROOT }) {
  const src = ['js/core/haptics-audio.js', 'js/core/sound-cues.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');

  function bench() {
    const clock = { now: 1_000_000 };
    const calls = [];          // { at, notes } ; stop : notes null
    const listeners = [];
    const box = {
      data: { soundOn: true }, navigator: {},
      document: { visibilityState: 'visible', addEventListener: (type, fn) => { if (type === 'visibilitychange') listeners.push(fn); } },
      Native: { haptic: () => true, sound: { available: true, canDuck: false,
        play: notes => calls.push({ at: clock.now, notes }), stop: () => calls.push({ at: clock.now, notes: null }) } },
      Date: { now: () => clock.now },
    };
    const c = vm.createContext(box);
    vm.runInContext(src + '\nthis.api = { startCueTimer, stopCueTimer, refreshCues, cuePlayed, cuesFromClock, playMelody, MELODIES };', c);
    // Sons réellement sortis : chaque note jouée à l'heure de son appel + start, sauf si un appel suivant l'a coupée
    const heard = () => {
      const out = [];
      calls.forEach((call, i) => {
        const cut = calls[i + 1]?.at ?? Infinity;
        for (const n of call.notes || []) { const t = call.at + n.start * 1000; if (t < cut) out.push({ t: Math.round(t), freq: n.freq }); }
      });
      return out;
    };
    const run = (until, step, each = () => {}) => {
      while (clock.now < until) { clock.now = Math.min(until, clock.now + step); each(); c.api.refreshCues(); }
    };
    return { c, clock, calls, heard, run, box, hide: v => { box.document.visibilityState = v; listeners.forEach(f => f()); } };
  }

  const COUNT = 587, GO = 494;
  // Instants des premières notes de chaque son (une mélodie a plusieurs notes : on garde son départ)
  const starts = (heard, freqs) => heard.filter(h => freqs.includes(h.freq)).map(h => h.t)
    .filter((t, i, a) => i === 0 || t - a[i - 1] > 150);

  function restPlan(end) {
    return (from, to) => [3, 2, 1, 0].map(s => ({ at: end - s * 1000, melody: s ? 'restCount' : 'restGo' })).filter(b => b.at >= from && b.at <= to);
  }

  test('sons programmés : cuesFromClock trouve chaque changement de seconde à la milliseconde près', () => {
    const { c } = bench();
    const end = 1_010_123;
    const got = c.api.cuesFromClock(t => { const k = Math.ceil((end - t) / 1000); return { key: k, melody: k <= 3 && k >= 0 ? 'tick' : null }; },
      end - 4500, end + 200);
    assert.deepEqual(JSON.parse(JSON.stringify(got.map(b => b.at))), [end - 3000, end - 2000, end - 1000, end]);
  });

  test('sons programmés : 3-2-1 et GO du repos partent en un seul appel, une seconde exacte entre chaque', () => {
    const b = bench();
    const end = b.clock.now + 8000;
    b.c.api.startCueTimer('rest', restPlan(end));
    b.run(end + 500, 250);
    assert.equal(b.calls.length, 1, `un seul envoi ${b.calls.length}`);
    assert.ok(end - 3000 - b.calls[0].at >= 1200, 'envoyé avec de l\'avance sur le 3');
    const t = starts(b.heard(), [COUNT, GO]);
    assert.deepEqual(t, [end - 3000, end - 2000, end - 1000, end], 'chaque son à son instant');
    assert.ok(b.c.api.cuePlayed(end, 'restGo'), 'GO programmé : le repos ne le relance pas');
  });

  test('sons programmés : JS gelé 1,4 s juste avant le 3, les écarts ne bougent pas', () => {
    const b = bench();
    const end = b.clock.now + 6000;
    b.c.api.startCueTimer('rest', restPlan(end));
    b.run(end - 3400, 250);
    b.clock.now = end - 2000;   // aucun tic entre end - 3,4 s et end - 2 s
    b.run(end + 300, 250);
    assert.deepEqual(starts(b.heard(), [COUNT, GO]), [end - 3000, end - 2000, end - 1000, end]);
  });

  test('sons programmés : un son en retard de plus de 300 ms est sauté, pas joué en rafale', () => {
    const b = bench();
    const end = b.clock.now + 2600;      // premier tic à 2,6 s de la fin : « 3 » manqué de 400 ms
    b.c.api.startCueTimer('rest', restPlan(end), b.clock.now - 5000);
    b.run(end + 300, 250);
    assert.deepEqual(starts(b.heard(), [COUNT, GO]), [end - 2000, end - 1000, end], '3 sauté, 2-1-GO à l\'heure');
    const b2 = bench();
    const end2 = b2.clock.now + 2800;    // « 3 » manqué de 200 ms : joué tout de suite
    b2.c.api.startCueTimer('rest', restPlan(end2), b2.clock.now - 5000);
    b2.run(end2 + 300, 250);
    assert.deepEqual(starts(b2.heard(), [COUNT, GO]), [end2 - 2800, end2 - 2000, end2 - 1000, end2]);
  });

  test('sons programmés : +15 s pendant le décompte, le reste est coupé puis reprogrammé sur la nouvelle fin', () => {
    const b = bench();
    let end = b.clock.now + 6000;
    let plan = restPlan(end);
    b.c.api.startCueTimer('rest', (f, t) => plan(f, t));
    b.run(end - 2500, 100);                          // « 3 » joué
    end += 15000; plan = restPlan(end);
    b.c.api.refreshCues();
    assert.equal(b.calls.at(-1).notes, null, 'son programmé coupé (stop)');
    b.run(end + 300, 100);
    const t = starts(b.heard(), [COUNT, GO]);
    assert.deepEqual(t, [end - 15000 - 3000, end - 3000, end - 2000, end - 1000, end], `ancien 3, puis 3-2-1-GO sur la nouvelle fin ${t}`);
  });

  test('sons programmés : app cachée puis revenue, rien ne sonne caché, rien n\'est rejoué', () => {
    const b = bench();
    const end = b.clock.now + 6000;
    b.c.api.startCueTimer('rest', restPlan(end));
    b.run(end - 2900, 100);                          // « 3 » joué
    b.hide('hidden');
    assert.equal(b.calls.at(-1).notes, null, 'caché : sons coupés');
    b.clock.now = end - 1500;                        // retour : « 2 » manqué de 500 ms
    b.hide('visible');
    b.run(end + 300, 100);
    assert.deepEqual(starts(b.heard(), [COUNT, GO]), [end - 3000, end - 1000, end], '2 sauté, 3 jamais rejoué');
  });

  test('sons programmés : un son ordinaire pendant le décompte part avec lui, sans le couper', () => {
    const b = bench();
    const end = b.clock.now + 6000;
    b.c.api.startCueTimer('rest', restPlan(end));
    b.run(end - 2600, 100);
    b.c.api.playMelody('validation');
    const h = b.heard();
    assert.ok(h.some(x => x.freq === 660 && x.t === end - 2600), 'série validée jouée tout de suite');
    b.run(end + 300, 100);
    assert.deepEqual(starts(b.heard(), [COUNT, GO]), [end - 3000, end - 2000, end - 1000, end], 'décompte intact');
  });

  test('sons programmés : métronome continu (tempo), un son par seconde, sans trou ni double, envois entre deux sons', () => {
    const b = bench();
    const t0 = b.clock.now + 50;
    // Un coup léger chaque seconde pendant 12 s
    b.c.api.startCueTimer('effort', (from, to) => b.c.api.cuesFromClock(t => ({ key: Math.floor((t - t0) / 1000), melody: t >= t0 ? 'tempoTick' : null }), from, to), t0);
    let n = 0;
    b.run(t0 + 12_000, 100, () => { if (++n % 13 === 0) b.clock.now += 350; });   // un tic sur 13 gelé 350 ms
    const ticks = starts(b.heard(), [b.c.api.MELODIES.tempoTick[0][0]]).filter(t => t <= t0 + 12_000);
    assert.equal(ticks.length, 13, `13 coups ${ticks.length}`);
    ticks.forEach((t, i) => assert.equal(t, t0 + i * 1000, `coup ${i} à l'heure`));
    for (const call of b.calls.slice(1)) {
      const k = (call.at - t0) % 1000;
      assert.ok(k > 150, `nouvel envoi entre deux sons (${k} ms après un coup)`);
    }
  });

  test('sons programmés : stopCueTimer coupe ce qui reste, et seulement s\'il reste quelque chose', () => {
    const b = bench();
    const end = b.clock.now + 4000;
    b.c.api.startCueTimer('rest', restPlan(end));
    b.run(end - 2500, 100);
    b.c.api.stopCueTimer('rest');
    assert.equal(b.calls.at(-1).notes, null, 'Passer : sons à venir coupés');
    const b2 = bench();
    const end2 = b2.clock.now + 4000;
    b2.c.api.startCueTimer('rest', restPlan(end2));
    b2.run(end2 + 10, 100);
    const n = b2.calls.length;
    b2.c.api.stopCueTimer('rest');
    assert.equal(b2.calls.length, n, 'fin naturelle : le GO en cours n\'est pas coupé');
  });
}
