// ═══════════════════════════════════════════════════════════
//  Scripts bugs T31 (docs/SCRIPTS_BUGS.md, famille F08) : règles métier vérifiées par propriétés, sur des milliers de
//  valeurs tirées au hasard (proprietes.mjs : graine affichée en cas d'échec, PROP_SEED pour rejouer).
//  1RM (SB-158, SB-169), durées (SB-112), kg ↔ lb (SB-153, SB-154), totaux de nutrition (SB-164), récupération,
//  semaines (SB-088, SB-089), records monotones (SB-159).
// ═══════════════════════════════════════════════════════════
import { forAll, runs } from './proprietes.mjs';

const DAY = 86_400_000;

export default function ({ test, run, reset, assert }) {
  const J = v => JSON.stringify(v);

  test('scripts bugs T31 : 1RM estimé, jamais plus de 1,5 × la charge, égal à la charge pour une rep, croissant avec les reps (SB-158, SB-169)', async () => {
    reset();
    // Tirage ET vérifications dans forAll : un échec affiche sa graine (PROP_SEED), comme les autres propriétés
    await forAll(1, r => {
      const cases = [];
      for (let i = 0; i < runs(4000); i++) {
        const w = r.pick([r.int(0, 2000) / 4, r.real(-50, 1200), 0, -1, 1e308, NaN, Infinity, -Infinity, '', '80,5', 'abc', null]);
        const reps = r.pick([r.int(-3, 100), r.real(0, 15), 0, 1, 12, 13, NaN, '', '8', null]);
        cases.push([w, reps]);
      }
      const out = run(`${J(cases.map(([w, x]) => [typeof w === 'number' && !Number.isFinite(w) ? String(w) : w, typeof x === 'number' && !Number.isFinite(x) ? String(x) : x]))}
        .map(([w, r]) => [w === 'NaN' ? NaN : w === 'Infinity' ? Infinity : w === '-Infinity' ? -Infinity : w, r === 'NaN' ? NaN : r])
        .map(([w, r]) => ({ w, r, rm: calc1RM(w, r), one: calc1RM(w, 1), ladder: [1,2,3,4,5,6,7,8,9,10,11,12].map(n => calc1RM(w, n)) }))`);
      for (const { w, r: reps, rm, one, ladder } of out) {
        const kg = parseFloat(w) || 0;
        const at = `calc1RM(${J(w)}, ${J(reps)}) = ${rm}`;
        if (rm === null) continue;
        assert.ok(Number.isFinite(rm), `${at} : fini`);
        assert.ok(rm >= 0, `${at} : jamais négatif (une charge de quelques grammes s'arrondit à 0)`);
        assert.ok(rm <= 1.5 * kg + 0.05, `${at} : au plus 1,5 × la charge`);
        assert.ok(rm >= kg - 0.05, `${at} : au moins la charge`);
        assert.ok(Math.abs(one - Math.round(kg * 10) / 10) < 1e-9, `calc1RM(${J(w)}, 1) = ${one} : la charge`);
        for (let n = 1; n < ladder.length; n++) assert.ok(ladder[n] >= ladder[n - 1], `1RM croissant avec les reps (${J(w)} : ${ladder})`);
      }
      // Cas du 09/12 (nuit, run 48306436399) : 41 g sur une rep s'arrondit à 0 kg, ce n'est pas un 1RM négatif
      assert.equal(run('calc1RM(0.04094186006113887, 1)'), 0);
    });
  });

  test('scripts bugs T31 : durées jamais négatives, début toujours avant la fin (séance passée minuit, horloge reculée)', async () => {
    await forAll(1, r => {
      const items = Array.from({ length: runs(3000) }, () => {
        const date = r.pick([Date.UTC(2026, 11, 8, 23, 50), Date.UTC(2026, 2, 29, 1, 30), r.int(0, 2e12)]);
        return { date, duration: r.pick([r.int(-1e7, 3e7), 0, null, NaN, 1e15, -5]), ...(r.bool(0.4) ? { endedAt: date + r.int(-3e6, 9e6) } : {}) };
      });
      const out = run(`${J(items)}.map(h => ({ s: entryStart(h), e: entryEnd(h), b: boundDuration(h.duration), f: fmtDuration(h.duration), f2: fmtDuration(entryEnd(h) - entryStart(h)) }))`);
      out.forEach((o, i) => {
        const at = J(items[i]);
        assert.ok(o.b >= 0 && Number.isFinite(o.b), `boundDuration ≥ 0 : ${at}`);
        assert.ok(o.s <= o.e, `début ≤ fin : ${at} (${o.s} > ${o.e})`);
        assert.ok(!/-/.test(o.f) && !/NaN/.test(o.f), `durée affichée « ${o.f} » : ${at}`);
        assert.ok(!/-/.test(o.f2) && !/NaN/.test(o.f2), `durée affichée « ${o.f2} » : ${at}`);
      });
    });
  });

  test('scripts bugs T31 : kg ↔ lb réversibles, valeur stockée en kg jamais reconvertie (SB-153, SB-154)', async () => {
    reset({ unit: 'lbs' });
    await forAll(1, r => {
      // Saisie en lb (une décimale au plus) : stockée en kg, réaffichée à l'identique
      const lbs = Array.from({ length: runs(3000) }, () => r.pick([r.int(0, 2200) / 2, r.int(0, 11000) / 10, 45, 135, 225, 315, 0.5]));
      const back = run(`${J(lbs)}.map(v => fmtW(storeW(String(v).replace('.', ',')), { plain: true }))`);
      back.forEach((b, i) => assert.equal(b, String(lbs[i]).replace('.', ','), `${lbs[i]} lb → kg → lb`));
      // kg au pas de 0,25 (disques) : affiché en lb, ressaisi tel quel (champ vidé puis retapé), retombe PILE sur la
      // même charge (SB-154 : pas de dérive ; storeW prend le kg au 0,25 qui se réaffiche à l'identique)
      const kgs = Array.from({ length: runs(2000) }, () => r.int(0, 2000) / 4);
      const rt = run(`${J(kgs)}.map(kg => parseFloat(storeW(fmtW(kg, { plain: true }))))`);
      rt.forEach((k, i) => assert.equal(k, kgs[i], `${kgs[i]} kg → lb → ${k} kg`));
      // Basculer l'unité N fois ne touche pas aux charges stockées (seul l'affichage change)
      const n = r.int(1, 9);
      const same = run(`(() => { const w = data.history?.[0]; data.history = [{ id: 'u1', date: 1, programme: 'ppl', category: 'push', exercises: [{ name: 'Squat', sets: [{ weight: '102.5', reps: '5' }, { weight: '', reps: '12' }] }] }];
        const before = JSON.stringify(data.history);
        for (let i = 0; i < ${n}; i++) { data.unit = data.unit === 'lbs' ? 'kg' : 'lbs'; sanitizeData(data); }
        return JSON.stringify(data.history) === before; })()`);
      assert.equal(same, true, `historique inchangé après ${n} bascules d'unité`);
    });
    reset();
  });

  test('kg → lb → kg sans modification : la charge stockée reste EXACTEMENT la même (keepW, tour « compte et réglages » du 09/12)', async () => {
    // Charges stockées de toutes formes : pas des disques, saisies au centième, conversions de lb à 3 décimales, chaînes
    // et nombres (poids du corps, objectif d'un exercice), « 32.5 » du tour (devenu 32,523 kg et un faux record)
    await forAll(1, r => {
      const kgs = Array.from({ length: runs(4000) }, () => r.pick([r.int(0, 4000) / 4, r.int(0, 100000) / 100, r.int(0, 1000000) / 1000, r.int(25, 300)]));
      const cases = kgs.map((kg, i) => (i % 3 === 0 ? kg : String(kg))).concat(['32.5', 80, '80', '36.287', '102.5', '0', 0.25, '1000']);
      for (const unit of ['lbs', 'kg']) {
        reset({ unit });
        const out = run(`${J(cases)}.map(kg => [keepW(kg, fmtW(kg, { plain: true })), keepW(kg, fmtW(kg)), inputW({ dataset: { kg: String(kg) }, value: fmtW(kg, { plain: true }) })])`);
        out.forEach(([plain, spaced, field], i) => {
          const want = String(cases[i]);
          assert.equal(plain, want, `${unit} : ${J(cases[i])} kg affiché « ${run(`fmtW(${J(cases[i])}, { plain: true })`)} » et validé tel quel → ${plain}`);
          assert.equal(spaced, want, `${unit} : ${J(cases[i])} kg, affichage avec séparateur de milliers, validé tel quel → ${spaced}`);
          assert.equal(field, want, `${unit} : champ data-kg ${J(cases[i])} non modifié → ${field}`);
        });
        // Basculer kg ↔ lb N fois et valider à chaque fois sans rien changer : toujours la même chaîne
        const n = r.int(2, 12);
        const chain = run(`${J(cases.slice(0, 500))}.map(kg => { let w = String(kg); for (let i = 0; i < ${n}; i++) { data.unit = data.unit === 'lbs' ? 'kg' : 'lbs'; w = keepW(w, fmtW(w, { plain: true })); } return w; })`);
        chain.forEach((w, i) => assert.equal(w, String(cases[i]), `${n} bascules kg ↔ lb, validé tel quel : ${cases[i]} → ${w}`));
      }
      // Une valeur CHANGÉE est bien convertie : en lb, la saisie se réaffiche à l'identique
      reset({ unit: 'lbs' });
      const typed = Array.from({ length: runs(2000) }, () => r.int(1, 22000) / 10);
      const back = run(`${J(typed)}.map(v => fmtW(keepW('32.5', String(v).replace('.', ',')), { plain: true }))`);
      back.forEach((b, i) => assert.equal(b, String(typed[i]).replace('.', ','), `${typed[i]} lb tapé à la place de 71,7 → ${b}`));
      // Vide ou illisible : comme storeW
      assert.equal(J(run(`[keepW('32.5', ''), keepW('', '70'), keepW(null, 'abc')]`)), J(['', '31.75', '']));
    });
    reset();
  });

  test('scripts bugs T31 : totaux de nutrition = somme des aliments (repas masqués, remplacés, retirés) (SB-164)', async () => {
    reset();
    await forAll(300, r => {
      const food = () => ({ id: 'f' + r.int(0, 1e9).toString(36), name: r.pick(['Riz', 'Poulet', 'Skyr', 'Avocat']), g: r.pick([0, r.int(1, 500), r.real(0, 300)]),
        per: { k: r.int(0, 900), p: r.real(0, 90), c: r.real(0, 90), f: r.real(0, 90), ...(r.bool() ? { s: r.real(0, 5) } : {}) } });
      const meals = Array.from({ length: r.int(0, 6) }, (_, i) => ({ id: 'm' + i, name: 'Repas ' + i, hidden: r.bool(0.2), items: Array.from({ length: r.int(0, 6) }, food) }));
      const swaps = {};
      meals.forEach(m => m.items.forEach(it => { if (r.bool(0.2)) swaps[it.id] = { ...food(), id: it.id }; }));
      const plan = { id: 'p1', name: 'Plan', meals };
      const got = run(`dietPlanMacros(${J(plan)}, ${J(swaps)})`);
      const want = { kcal: 0, p: 0, c: 0, f: 0, s: 0, su: 0 };
      for (const m of meals) {
        if (m.hidden) continue;
        for (const it0 of m.items) {
          const it = Object.hasOwn(swaps, it0.id) ? swaps[it0.id] : it0, q = (it.g || 0) / 100;
          want.kcal += it.per.k * q; want.p += it.per.p * q; want.c += it.per.c * q; want.f += it.per.f * q;
          if (typeof it.per.s === 'number') want.s += it.per.s * q; else want.su += 1;
        }
      }
      for (const k of Object.keys(want)) assert.ok(Math.abs(got[k] - want[k]) < 1e-6, `${k} : ${got[k]} au lieu de ${want[k]}`);
      for (const k of Object.keys(want)) assert.ok(got[k] >= 0, `${k} jamais négatif`);
      // Un repas, aliments retirés ce jour-là : comptés pour rien
      const m = meals.find(x => x.items.length);
      if (m) {
        const removed = m.items.filter(() => r.bool()).map(x => x.id);
        const sub = run(`dietMealMacros(${J(m)}, null, ${J(removed)}).kcal`);
        const exp = m.items.filter(x => !removed.includes(x.id)).reduce((a, x) => a + x.per.k * (x.g || 0) / 100, 0);
        assert.ok(Math.abs(sub - exp) < 1e-6, `aliments retirés : ${sub} au lieu de ${exp}`);
      }
    });
  });

  test('scripts bugs T31 : récupération jamais négative ni au-delà du délai, séances dans le futur comprises', async () => {
    await forAll(120, r => {
      reset();
      const now = Date.UTC(2026, 11, 8, 10) + r.int(-3 * DAY, 3 * DAY);
      const cats = ['push', 'pull', 'legs'];
      const hist = Array.from({ length: r.int(0, 8) }, (_, i) => {
        const cat = r.pick(cats), date = now + r.pick([-r.int(0, 10 * DAY), r.int(0, 3 * DAY), -r.int(0, 3 * 3600_000)]);
        return { id: 'h' + i, programme: 'ppl', category: cat, date, duration: r.int(0, 7200_000), ...(r.bool(0.2) ? { endedAt: date + r.int(1, 3600_000) } : {}),
          exercises: [{ name: r.pick(['Développé couché', 'Tractions', 'Squat', 'Curl biceps', 'Gainage']), sets: [{ weight: '50', reps: String(r.int(0, 12)) }] }] };
      }).sort((a, b) => b.date - a.date);
      const cds = Object.fromEntries(cats.map(c => [c, r.pick([0, 24, 48, 72, 96])]));
      const out = run(`(() => {
        data.history = ${J(hist)};
        const p = data.programmes.ppl;
        for (const [c, h] of Object.entries(${J(cds)})) p.cooldowns[c] = h;
        for (const h of data.history) if (h.date > (p.timers[h.category] || 0)) p.timers[h.category] = entryEnd(h);
        return ${J(cats)}.map(c => ({ c, cd: getCooldown(c) * 3600000, st: catStatus(c, ${now}) }));
      })()`);
      for (const { c, cd, st } of out) {
        assert.ok(st.remaining <= cd, `${c} : ${st.remaining} ms restants pour un délai de ${cd} ms`);
        assert.equal(st.ready, st.remaining <= 0, `${c} : prête quand il ne reste rien`);
        assert.ok(Number.isFinite(st.remaining), `${c} : fini`);
      }
    });
    reset();
  });

  test('scripts bugs T31 : semaines (lundi 0 h, numéro ISO), jamais de chevauchement ni de trou, fuseau de Paris et changements d\'heure (SB-088, SB-089)', () => {
    const tz = process.env.TZ;
    try {
      for (const zone of ['Europe/Paris', 'UTC', 'America/Montreal', 'Pacific/Auckland']) {
        process.env.TZ = zone;
        // Tous les jours de 2024 à 2032, à 3 heures de la journée (dont 0 h 05 et 23 h 55)
        const out = run(`(() => {
          const res = [];
          let prevWs = null, prevWeek = null, prevYear = null;
          for (let d = new Date(2024, 0, 1, 12); d.getFullYear() < 2033; d.setDate(d.getDate() + 1)) {
            for (const [h, m] of [[0, 5], [12, 0], [23, 55]]) {
              const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
              const ws = weekStart(t), dws = new Date(ws);
              if (!(ws <= t && t < addDays(ws, 7))) res.push('hors de sa semaine ' + new Date(t).toString());
              if (dws.getDay() !== 1 || dws.getHours() !== 0 || dws.getMinutes() !== 0) res.push('début pas un lundi 0 h ' + dws.toString());
              if (prevWs !== null && ws !== prevWs && ws !== addDays(prevWs, 7)) res.push('trou ou chevauchement ' + new Date(prevWs).toString() + ' → ' + dws.toString());
              const w = checkinIsoWeek(t), y = new Date(t + (3 - ((new Date(t).getDay() + 6) % 7)) * 86400000).getFullYear();
              if (w < 1 || w > 53) res.push('semaine ' + w);
              if (prevWeek !== null && ws === prevWs && w !== prevWeek) res.push('numéro changé dans la semaine ' + new Date(t).toString());
              if (prevWeek !== null && ws !== prevWs && !(w === prevWeek + 1 || (w === 1 && y !== prevYear))) res.push('numéro ' + prevWeek + ' puis ' + w + ' le ' + new Date(t).toString());
              prevWs = ws; prevWeek = w; prevYear = y;
            }
          }
          return res.slice(0, 5);
        })()`);
        assert.equal(J(out), '[]', `fuseau ${zone}`);
      }
      // Références : ISO 8601 (semaines 53 de 2026 et de 2032, 05/04/2027 en semaine 14)
      process.env.TZ = 'Europe/Paris';
      assert.equal(run('checkinIsoWeek(new Date(2026, 11, 31, 12).getTime())'), 53);
      assert.equal(run('checkinIsoWeek(new Date(2027, 0, 3, 12).getTime())'), 53);
      assert.equal(run('checkinIsoWeek(new Date(2027, 0, 4, 0, 5).getTime())'), 1);
      assert.equal(run('checkinIsoWeek(new Date(2027, 3, 5, 0, 5).getTime())'), 14);
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  });

  test('scripts bugs T31 : records notés monotones (chaque record bat le précédent du même exercice) (SB-159)', async () => {
    await forAll(60, r => {
      reset();
      const names = ['Développé couché', 'Squat', 'Tractions lestées'];
      const t0 = Date.UTC(2026, 0, 5, 18);
      const hist = Array.from({ length: r.int(2, 40) }, (_, i) => ({
        id: 'r' + i, programme: 'ppl', category: 'push', date: t0 + i * 3 * DAY + r.pick([0, 0, -3 * DAY]), duration: 3600_000, records: [],
        exercises: names.filter(() => r.bool(0.7)).map(name => ({ name, sets: Array.from({ length: r.int(1, 4) }, () => ({
          weight: r.pick(['', String(r.int(10, 60) * 2.5)]), reps: String(r.int(0, 12)), ...(r.bool(0.15) ? { warmup: true } : {}) })) })),
      }));
      const out = run(`(() => {
        data.history = ${J(hist)}.sort((a, b) => b.date - a.date);
        const first = data.history.reduce((a, h) => (h.date < a.date ? h : a), data.history[0]);
        renoteRecords(first);
        return data.history.slice().sort((a, b) => a.date - b.date).map(h => ({ date: h.date, records: h.records }));
      })()`);
      const last = new Map();   // exercice + sorte → dernière valeur battue
      let prevDate = null;
      const pending = [];
      for (const h of out) {
        // Séances à la même date : aucune n'est « d'avant » l'autre, comparées ensemble à ce qui précède
        if (h.date !== prevDate) { pending.splice(0).forEach(([k, v]) => last.set(k, Math.max(last.get(k) ?? -Infinity, v))); prevDate = h.date; }
        for (const rec of h.records || []) {
          if (!['charge', 'lest', 'reps'].includes(rec.kind)) continue;
          const k = `${rec.ex}\u0000${rec.kind}\u0000${rec.kind === 'reps' ? rec.w : ''}`;
          assert.ok(rec.after > rec.before, `record ${J(rec)} : après > avant`);
          if (last.has(k)) assert.ok(rec.before >= last.get(k), `record ${J(rec)} : avant ${rec.before} < record précédent ${last.get(k)}`);
          pending.push([k, rec.after]);
        }
      }
    });
    reset();
  });
}

