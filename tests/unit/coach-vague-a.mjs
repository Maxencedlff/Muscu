// Vague A du coach (audit « coach pressé » du 04/12) côté app : lien vidéo de démonstration (cleanDemoUrl, demoUrlInput,
// format d'envoi, import chez l'élève, sauvegarde) et duplication d'une séance ou d'un programme (js/data/programme-copy.js)
export default function ({ test, run, reset, assert, sameJSON }) {
  const seed = () => run(`
    data.userProgrammes.u_force = { name: 'Force', archived: false, consigne: 'Progresse doucement', order: ['sA', 'sB'], sessions: {
      sA: { label: 'Haut', icon: '', desc: 'Pecs', color: '#FF9500' }, sB: { label: 'Bas', icon: '', desc: '', color: '#34C759' } } };
    data.programmes.u_force = { timers: { sA: 120 }, cooldowns: { sA: 48, sB: 72 }, exercises: {
      sA: [{ id: 'e1', name: 'Développé couché', sets: 4, rest: 120, tempo: '3-1-1-0', ss: 'g1', consigne: 'Coudes serrés', demo: 'https://youtu.be/abc', lastWeight: '80', pr: { weight: '80', reps: '8' } },
           { id: 'e2', name: 'Rowing', sets: 4, ss: 'g1' },
           { id: 'e4', name: 'Développé couché', sets: 2, exId: 'e1', occ: 2, role: 'prefat' }],
      sB: [{ id: 'e3', name: 'Squat', sets: 5, repMax: 5, measure: 'reps' }] } };
    data.myProgrammes.push('u_force');`);

  test('vague A : cleanDemoUrl n\'accepte qu\'une adresse https complète', () => {
    reset();
    const ok = ['https://youtu.be/abc', 'https://www.instagram.com/reel/x/?igsh=1', 'https://drive.google.com/file/d/1/view'];
    ok.forEach(u => assert.equal(run(`cleanDemoUrl(${JSON.stringify(u)})`), u, u));
    const ko = ['http://youtu.be/abc', 'javascript:alert(1)', 'data:text/html,x', 'https://a', 'https://u:p@ex.com/', 'https://ex.com/a b',
      '//ex.com/x', 'ex.com', `https://ex.com/${'a'.repeat(300)}`, 'https://ex.com/"x', 42, null];
    ko.forEach(u => assert.equal(run(`cleanDemoUrl(${JSON.stringify(u)})`), null, String(u)));
  });

  test('vague A : saisie du lien (demoUrlInput) : https ajouté, http refusé, vide = retiré', () => {
    reset();
    sameJSON(run(`demoUrlInput('  ')`), { ok: true, url: null });
    sameJSON(run(`demoUrlInput('youtu.be/abc')`), { ok: true, url: 'https://youtu.be/abc' });
    assert.equal(run(`demoUrlInput('http://youtu.be/abc')`).ok, false);
    assert.match(run(`demoUrlInput('http://youtu.be/abc')`).msg, /https/);
    assert.equal(run(`demoUrlInput('javascript:alert(1)')`).ok, false);
    assert.equal(run(`demoUrlInput('pas un lien')`).ok, false);
  });

  test('vague A : le lien de démo part avec le programme, arrive chez l\'élève, survit à la sauvegarde et se retire', () => {
    reset();
    seed();
    const sent = run(`cleanSentProgramme(programmeToSent(data, 'u_force'))`);
    assert.equal(sent.sessions[0].exercises[0].demo, 'https://youtu.be/abc');
    assert.equal(run(`cleanSentProgramme({ name: 'x', sessions: [{ key: 'a', exercises: [{ name: 'Squat', demo: 'http://x.com/a' }] }] })`).sessions[0].exercises[0].demo, undefined, 'http écarté à la réception');
    const item = { id: 'u_force', data: sent, sentAt: 1000, seen: false };
    reset();
    run(`importCoachProgramme(data, ${JSON.stringify(item)}, { user_id: 'c1', username: 'max' })`);
    assert.equal(run('data.programmes.u_cc1_u_force.exercises.sA[0].demo'), 'https://youtu.be/abc');
    run('save(); data = loadData();');
    assert.equal(run('data.programmes.u_cc1_u_force.exercises.sA[0].demo'), 'https://youtu.be/abc', 'gardé par sanitizeData');
    run('data.programmes.u_cc1_u_force.exercises.sA[1].demo = "javascript:alert(1)"; save(); data = loadData();');
    assert.equal(run('data.programmes.u_cc1_u_force.exercises.sA[1].demo'), undefined, 'adresse invalide retirée au chargement');
    // Mise à jour du coach sans le lien : retiré chez l'élève
    const v2 = JSON.parse(JSON.stringify(item)); delete v2.data.sessions[0].exercises[0].demo; v2.sentAt = 2000;
    run(`importCoachProgramme(data, ${JSON.stringify(v2)}, { user_id: 'c1', username: 'max' })`);
    assert.equal(run('data.programmes.u_cc1_u_force.exercises.sA[0].demo'), undefined);
  });

  test('vague A : dupliquer une séance (clé neuve après l\'original, réglages gardés, suivi neuf)', () => {
    reset();
    seed();
    const k = run(`duplicateSession(data, 'u_force', 'sA')`);
    assert.ok(k && k !== 'sA');
    const up = run('data.userProgrammes.u_force');
    sameJSON(up.order, ['sA', k, 'sB'], 'juste après l\'original');
    sameJSON(Object.keys(up.sessions), ['sA', k, 'sB']);
    assert.equal(up.sessions[k].label, 'Haut (copie)');
    assert.equal(up.sessions[k].desc, 'Pecs');
    const [a, b] = [run('data.programmes.u_force.exercises.sA'), run(`data.programmes.u_force.exercises[${JSON.stringify(k)}]`)];
    assert.equal(b.length, 3);
    sameJSON(b.map(x => [x.name, x.sets, x.ss || null, x.tempo || null, x.consigne || null, x.demo || null, x.role || null]),
      a.map(x => [x.name, x.sets, x.ss || null, x.tempo || null, x.consigne || null, x.demo || null, x.role || null]));
    assert.ok(b.every((x, i) => x.id !== a[i].id), 'identifiants neufs');
    assert.equal(b[2].exId, b[0].id, 'le 2e bloc suit la copie du 1er');
    assert.equal(b[0].lastWeight, '');
    assert.equal(b[0].pr, null);
    assert.equal(run(`data.programmes.u_force.cooldowns[${JSON.stringify(k)}]`), 48);
    assert.equal(run(`data.programmes.u_force.timers[${JSON.stringify(k)}]`), null);
    assert.equal(a[0].lastWeight, '80', 'l\'original ne bouge pas');
    assert.equal(run(`duplicateSession(data, 'ppl', 'push')`), null, 'programme intégré : séances fixes');
    assert.equal(run(`duplicateSession(data, 'u_force', 'zz')`), null);
    // Nom long : le suffixe tient dans 40 caractères
    run(`data.userProgrammes.u_force.sessions.sB.label = '${'B'.repeat(40)}'`);
    const k2 = run(`duplicateSession(data, 'u_force', 'sB')`);
    const l2 = run(`data.userProgrammes.u_force.sessions[${JSON.stringify(k2)}].label`);
    assert.ok(l2.length <= 40 && l2.endsWith(' (copie)'));
    run('save(); data = loadData();');
    assert.equal(run('sessionKeys("u_force").length'), 4, 'gardée par sanitizeData');
  });

  test('vague A : dupliquer un programme (perso, reçu d\'un coach ou intégré)', () => {
    reset();
    seed();
    run(`data.userProgrammes.u_force.fromCoach = { coachId: 'c1', name: 'max', sentAt: 1 }; data.userProgrammes.u_force.sessions.sOld = { label: 'Vieux', icon: '', desc: '', color: '#8E8E93', retired: true };`);
    const id = run(`duplicateProgramme(data, 'u_force')`);
    assert.match(id, /^u_/);
    const up = run(`data.userProgrammes[${JSON.stringify(id)}]`);
    assert.equal(up.name, 'Force (copie)');
    assert.equal(up.fromCoach, undefined, 'jamais marqué reçu d\'un coach');
    assert.equal(up.consigne, 'Progresse doucement');
    sameJSON(up.order, ['sA', 'sB'], 'séance retirée par le coach laissée de côté');
    const xs = run(`data.programmes[${JSON.stringify(id)}].exercises.sA`);
    assert.equal(xs[0].demo, 'https://youtu.be/abc');
    assert.notEqual(xs[0].id, 'e1');
    assert.ok(run(`data.myProgrammes.at(-1) === ${JSON.stringify(id)}`), 'en fin de Mes programmes');
    assert.notEqual(run('data.activeProgramme'), id, 'jamais activé');
    const ppl = run(`duplicateProgramme(data, 'ppl')`);
    const pu = run(`data.userProgrammes[${JSON.stringify(ppl)}]`);
    assert.ok(pu.name.endsWith(' (copie)'));
    sameJSON(Object.keys(pu.sessions), run('Object.keys(PROGRAMMES.ppl.sessions)'));
    assert.ok(run(`data.programmes[${JSON.stringify(ppl)}].exercises.push.length`) > 0);
    assert.equal(run(`duplicateProgramme(data, 'custom')`), null);
    assert.equal(run(`duplicateProgramme(data, 'inconnu')`), null);
    run('save(); data = loadData();');
    assert.ok(run(`!!data.userProgrammes[${JSON.stringify(id)}] && data.programmes[${JSON.stringify(id)}].exercises.sA.length === 3`), 'gardé au rechargement');
  });
}
