// ═══════════════════════════════════════════════════════════
//  Programme envoyé rouvert par le coach dans l'app (js/data/coach-sent.js, retour du coach Elkoue du 06/12/2026) :
//  copie modifiable d'un programme du site (w_…) qui garde charges et supersets, renvoyée sous le même identifiant,
//  jamais en double, et identifiant d'envoi gardé par sanitizeData. Parcours complet : tests/test_prog_envoye.py.
// ═══════════════════════════════════════════════════════════
export default function ({ test, run, reset, assert }) {
  const j = JSON.stringify;
  const val = expr => JSON.parse(JSON.stringify(run(expr)));   // objets du contexte vm ramenés à ce royaume
  const SENT = { name: 'Programme de lokjon', sessions: [{ key: 'a', label: 'Séance A', color: '#34C759', exercises: [
    { name: 'Squat barre', sets: 4, repMin: 6, repMax: 8, load: 80, loads: [90] },
    { name: 'Développé couché', sets: 3, repMax: 10 },
    { name: 'Tractions', sets: 3, repMax: 10 }] }] };

  test('coach : programme du site copié dans mes programmes, charges gardées, pas activé', () => {
    reset();
    const r = val(`(() => { const id = coachCopySent(data, 'w_abc123', ${j(SENT)}, 1000); save();
      return { id, up: data.userProgrammes[id], ex: data.programmes[id].exercises.a, mine: data.myProgrammes.includes(id), act: data.activeProgramme,
        send: coachSendIdOf(id), local: coachLocalOfSent('w_abc123') }; })()`);
    assert.match(r.id, /^u_/);
    assert.equal(r.up.sentId, 'w_abc123'); assert.equal(r.up.sentSyncAt, 1000); assert.equal(r.up.name, 'Programme de lokjon');
    assert.equal(r.ex[0].load, 80); assert.deepEqual(r.ex[0].loads, [90]); assert.equal(r.ex[0].repMin, 6);
    assert.equal(r.mine, true); assert.notEqual(r.act, r.id);
    assert.equal(r.send, 'w_abc123'); assert.equal(r.local, r.id);
  });

  test('coach : copie renvoyée sous l\'identifiant du site, superset et charges dans l\'envoi', () => {
    reset();
    const r = val(`(() => { const id = coachCopySent(data, 'w_abc123', ${j(SENT)}, 1000);
      const xs = data.programmes[id].exercises.a; xs[1].ss = 'g1'; xs[2].ss = 'g1';
      const raw = programmeToSent(data, id); return { id, v: coachSentPayload(raw, coachSendIdOf(id)) }; })()`);
    assert.equal(r.v.ok, true);
    const xs = r.v.data.sessions[0].exercises;
    assert.equal(xs[0].load, 80); assert.deepEqual(xs[0].loads, [90]);
    assert.ok(xs[1].ss && xs[1].ss === xs[2].ss && !xs[0].ss, 'superset envoyé');
  });

  test('coach : nouvelle version du site, la même copie est mise à jour (pas de doublon, identifiants gardés)', () => {
    reset();
    const r = val(`(() => { const id = coachCopySent(data, 'w_abc123', ${j(SENT)}, 1000);
      const eid = data.programmes[id].exercises.a[0].id;
      const v2 = ${j(SENT)}; v2.sessions[0].exercises[0].load = 82.5;
      const id2 = coachCopySent(data, 'w_abc123', v2, 2000);
      return { same: id === id2, n: Object.values(data.userProgrammes).filter(u => u.sentId === 'w_abc123').length,
        load: data.programmes[id].exercises.a[0].load, keep: data.programmes[id].exercises.a[0].id === eid, at: data.userProgrammes[id].sentSyncAt }; })()`);
    assert.deepEqual(r, { same: true, n: 1, load: 82.5, keep: true, at: 2000 });
  });

  test('coach : mon programme de l\'app reste le sien ; envoi illisible refusé ; sentId abîmé retiré au chargement', () => {
    reset();
    const r = val(`(() => {
      data.userProgrammes.u_force = { name: 'Force', sessions: {}, archived: false };
      const own = coachLocalOfSent('u_force'), builtin = coachLocalOfSent('ppl'), none = coachLocalOfSent('w_zzz');
      const bad = coachCopySent(data, 'w_abc', { sessions: [] }), badId = coachCopySent(data, 'pas bon !', ${j(SENT)});
      const d = { userProgrammes: { u_a: { name: 'A', sessions: {}, sentId: 'w ok?', sentSyncAt: 5 }, u_b: { name: 'B', sessions: {}, sentId: 'w_b', sentSyncAt: -1 } } };
      sanitizeData(d);
      return { own, builtin, none, bad, badId, a: [d.userProgrammes.u_a.sentId, d.userProgrammes.u_a.sentSyncAt], b: [d.userProgrammes.u_b.sentId, d.userProgrammes.u_b.sentSyncAt] }; })()`);
    assert.equal(r.own, 'u_force'); assert.equal(r.builtin, 'ppl'); assert.equal(r.none, null);
    assert.equal(r.bad, null); assert.equal(r.badId, null);
    assert.deepEqual(r.a, [null, null]); assert.deepEqual(r.b, ['w_b', null]);
  });
}
