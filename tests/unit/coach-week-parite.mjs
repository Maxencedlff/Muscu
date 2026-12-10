// « Depuis lundi » partout (décision de Maxence du 10/12, SB-475) : sur un même jeu de données, la liste Mes élèves de
// l'app (coachStudentProgress, studentDays, teamWeekSummary) et la liste Élèves du site (deskStudentRows,
// deskTeamSummary) donnent les mêmes séances, les mêmes records, les mêmes 7 jours et le même signal, à la limite de la
// semaine en heure de Paris : lundi 0 h 30 (la semaine vient de repartir à zéro) et dimanche 23 h 30 (elle est entière).
// Deux contextes : celui de l'app (run.mjs) et celui du site (scripts de coach-web/index.html, main.js excepté).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, assert, ROOT }) {
  const J = o => JSON.stringify(o);
  // Site : les scripts de la page dans leur ordre, comme coach-web.mjs
  const html = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => path.normalize(path.join('coach-web', m[1]))).filter(f => !f.endsWith('main.js'));
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } }; };
  const sandbox = { console, setTimeout, clearTimeout, Intl, atob, btoa, TextEncoder, TextDecoder, crypto: globalThis.crypto,
    localStorage: mem(), sessionStorage: mem(), navigator: {}, addEventListener() {},
    document: { querySelector: () => null, getElementById: () => null, addEventListener() {} } };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const site = code => vm.runInContext(code, ctx);
  // App : les pastilles de Mes élèves (studentDays) sont dans js/features/coach-progress-ui.js, hors de la liste de run.mjs
  if (run('typeof studentDays') !== 'function') run(fs.readFileSync(path.join(ROOT, 'js/features/coach-progress-ui.js'), 'utf8'));

  // Paris (heure de la montre) : décembre 2026, lundi 7 → dimanche 13, puis lundi 14
  const P = (d, h, mi = 0) => new Date(2026, 11, d, h, mi).getTime();   // évalué avec TZ = Europe/Paris (voir withParis)
  const withParis = fn => {
    const before = process.env.TZ;
    process.env.TZ = 'Europe/Paris';
    try { return fn(); } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
  };
  const rec = ex => [{ ex, kind: 'charge', before: 95, after: 100 }];
  const dataset = () => {
    // Habitude de 3 séances (lundi, mercredi, vendredi 18 h) sur les semaines du 16, du 23 et du 30 novembre
    const habit = [16, 18, 20, 23, 25, 27, 30].map(d => new Date(2026, 10, d, 18).getTime()).concat([P(2, 18), P(4, 18)]);
    const s = (at, records = []) => ({ at, records });
    const students = [
      // Ana : séance dimanche 13 à 23 h 15 (avec un record), puis lundi 14 à 0 h 10 (avec un record)
      { id: 'ana', sessions: [s(P(14, 0, 10), rec('Squat')), s(P(13, 23, 15), rec('Développé couché')), s(P(9, 18)), s(P(7, 18)), ...habit.map(t => s(t))] },
      // Ben : une seule séance cette semaine-là, lundi 7 à 0 h 10 (dimanche soir : en retard) ; dimanche 6 à 23 h 15 : semaine d'avant
      { id: 'ben', sessions: [s(P(7, 0, 10)), s(P(6, 23, 15)), ...habit.map(t => s(t))] },
      // Cléo : dernière séance il y a plus de 8 jours
      { id: 'cleo', sessions: [s(P(3, 18)), ...habit.map(t => s(t))] },
    ];
    for (const x of students) x.sessions.sort((a, b) => b.at - a.at);
    return students;
  };
  const compare = now => {
    const list = dataset().map(x => ({ ...x, sessions: x.sessions.filter(v => v.at <= now) }));
    const state = { is_coach: true, invites: [], students: list.map(x => ({ user_id: x.id, username: x.id, since: '2026-09-01T10:00:00Z',
      sessions_7d: x.sessions.filter(v => now - v.at < 7 * 864e5).length, new_sessions: 0, sent: [{ id: 'p1', sent_at: '2026-10-01T10:00:00Z', seen: true }],
      last_session: x.sessions.length ? { done_at: x.sessions[0].at, label: 'Push' } : null })) };
    const raw = { students: list.map(x => ({ student_id: x.id, sessions: x.sessions, first_at: new Date(2026, 8, 1).getTime(), last_record_at: null, unnoted_at: null })) };
    const s = site(`(() => { const now = ${now}; const rows = deskStudentRows({ state: cleanCoachState(${J(state)}), facts: cleanCoachProgress(${J(raw)}, now), now });
      return { rows: Object.fromEntries(rows.map(r => [r.id, { kind: r.pr.kind, tone: r.pr.tone, text: r.pr.text, done: r.sesDots.done, records: r.sesDots.records,
        days: r.sesDots.dots.map(d => d.n), warn: deskRowIn('warn', r) }])), sum: deskTeamSummary(rows) }; })()`);
    const a = run(`(() => { const now = ${now};
      progressReset('k1'); Object.assign(progress, { available: true, facts: cleanCoachProgress(${J(raw)}, now), loadedAt: now });
      try {
        const students = cleanCoachState(${J(state)}).students;
        const rows = Object.fromEntries(students.map(st => { const pr = coachStudentProgress(st, now), days = studentDays(st, now);
          return [st.user_id, { kind: pr.kind, tone: pr.tone, text: pr.text, done: pr.n7, records: pr.records.length, days, warn: pr.tone === 'warn' }]; }));
        const w = teamWeekSummary(students, st => coachStudentProgress(st, now));
        return { rows, sum: { sessions: students.reduce((n, st) => n + coachStudentProgress(st, now).n7, 0), records: w.records, warn: w.warn } };
      } finally { progressReset(null); } })()`);
    return { a, s };
  };

  test('depuis lundi partout : app et site, même jeu de données, lundi 0 h 30 heure de Paris (SB-475)', () => withParis(() => {
    const now = P(14, 0, 30);
    assert.equal(new Date(now).getHours(), 0, 'le processus suit bien l\'heure de Paris');
    const { a, s } = compare(now);
    for (const id of ['ana', 'ben', 'cleo']) {
      assert.equal(J(a.rows[id]), J(s.rows[id]), `${id} : même ligne dans l'app et sur le site`);
    }
    // Ana : seule la séance de 0 h 10 compte ; celle de dimanche 23 h 15 et son record sont la semaine d'avant
    assert.equal(J(a.rows.ana.days), J([1, 0, 0, 0, 0, 0, 0]));
    assert.equal(a.rows.ana.records, 1);
    assert.equal(a.rows.ana.text, '1 record depuis lundi');
    // Ben : 0 séance lundi 0 h 30, mais toute la semaine devant lui : pas « en baisse » (sur 7 jours glissants, il l'était)
    assert.equal(a.rows.ben.done, 0);
    assert.equal(a.rows.ben.warn, false);
    assert.equal(a.rows.ben.text, 'Aucune séance depuis lundi');
    assert.equal(a.rows.cleo.kind, 'inactive');
    assert.equal(J({ sessions: a.sum.sessions, records: a.sum.records, warn: a.sum.warn }), J({ sessions: s.sum.sessions, records: s.sum.records, warn: s.sum.warn }), 'même résumé en tête');
    assert.equal(J([a.sum.sessions, a.sum.records, a.sum.warn]), J([1, 1, 1]));
  }));

  test('depuis lundi partout : app et site, même jeu de données, dimanche 23 h 30 heure de Paris (SB-475)', () => withParis(() => {
    const now = P(13, 23, 30);
    const { a, s } = compare(now);
    for (const id of ['ana', 'ben', 'cleo']) {
      assert.equal(J(a.rows[id]), J(s.rows[id]), `${id} : même ligne dans l'app et sur le site`);
    }
    // Ana : lundi 7, mercredi 9 et dimanche 23 h 15 (avec son record)
    assert.equal(J(a.rows.ana.days), J([1, 0, 1, 0, 0, 0, 1]));
    assert.equal(a.rows.ana.done, 3);
    // Ben : lundi 7 à 0 h 10 compte, dimanche 6 à 23 h 15 non ; 1 sur 3 un dimanche soir sans séance : en retard
    assert.equal(J(a.rows.ben.days), J([1, 0, 0, 0, 0, 0, 0]));
    assert.equal(a.rows.ben.warn, true);
    assert.equal(a.rows.ben.text, 'En retard : 1 sur 3 d\'habitude, plus que 1 jour');
    assert.equal(J({ sessions: a.sum.sessions, records: a.sum.records, warn: a.sum.warn }), J({ sessions: s.sum.sessions, records: s.sum.records, warn: s.sum.warn }), 'même résumé en tête');
    assert.equal(J([a.sum.sessions, a.sum.records, a.sum.warn]), J([4, 1, 2]));
  }));
}
