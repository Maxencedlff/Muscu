// Fiche profil de l'élève (js/data/coach-profile.js) : forme canonique (celle que le serveur accepte), textes, et ce que
// le bilan « Accueil » met dans la fiche.
export default function ({ test, run, assert, sameJSON }) {
  const clean = v => run(`cleanCoachProfile(${JSON.stringify(v)})`);

  test('Fiche profil : forme canonique, clés vides ou inconnues retirées', () => {
    sameJSON(clean(null), {});
    sameJSON(clean([1, 2]), {});
    sameJSON(clean({ goals: '  Perdre 5 kg  ', injuries: '', food: '   ', gearNote: 'Salle\r\nà 10 min', pirate: 'x' }),
      { goals: 'Perdre 5 kg', gearNote: 'Salle\nà 10 min' });
    sameJSON(clean({ gear: ['bands', 'gym', 'gym', 'yacht'], days: [7, 1, 1, 0, 8, '3'], minutes: 59.6, level: 'advanced' }),
      { gear: ['gym', 'bands'], days: [1, 7], minutes: 60, level: 'advanced' });
    sameJSON(clean({ gear: [], days: [], minutes: 10, level: 'expert' }), {});
    sameJSON(clean({ minutes: 241 }), {});
    sameJSON(clean({ minutes: 240 }), { minutes: 240 });
    sameJSON(clean({ minutes: '60' }), {});
  });

  test('Fiche profil : nettoyer deux fois ne change rien (canonique = idempotent), textes bornés', () => {
    const raw = { goals: 'a'.repeat(1500), injuries: 'Genou\n\n\n\n\ngauche', gear: ['pullup', 'home'], days: [5, 3], minutes: 45, level: 'beginner' };
    const once = clean(raw);
    sameJSON(clean(once), once);
    assert.equal(once.goals.length, 1000);
    assert.equal(once.injuries, 'Genou\n\n\ngauche');
    assert.equal(run(`cleanCoachProfileNotes(${JSON.stringify('n'.repeat(5000))})`).length, 4000);
    assert.equal(run('cleanCoachProfileNotes(42)'), '');
  });

  test('Fiche profil : résumé et lignes lisibles', () => {
    assert.equal(run("profileSummary({ level: 'intermediate', days: [1, 3, 5], minutes: 60, gear: ['gym', 'dumbbells'] })"), 'Intermédiaire · 3 j/sem · 60 min · Salle, Haltères');
    assert.equal(run('profileSummary({})'), '');
    assert.equal(run('profileDaysText([1,2,3,4,5])'), 'Du lundi au vendredi');
    assert.equal(run('profileDaysText([1,2,3,4,5,6,7])'), 'Tous les jours');
    assert.equal(run('profileDaysText([6,7])'), 'Le week-end');
    assert.equal(run('profileDaysText([1,3,5])'), 'lundi, mercredi et vendredi');
    assert.equal(run('profileDaysText([2])'), 'mardi');
    sameJSON(run("profileRows({ goals: 'Force', days: [2, 4], minutes: 90, gear: ['home'], gearNote: 'Deux haltères de 10 kg' })"),
      [['Objectifs', 'Force'], ['Disponibilités', 'mardi et jeudi · 90 min par séance'], ['Matériel', 'Maison · Deux haltères de 10 kg']]);
  });

  test('Fiche profil : réponses du serveur nettoyées (notes jamais chez l\'élève)', () => {
    const c = run(`cleanCoachProfileReply({ data: { goals: 'x', gear: ['nope'] }, notes: ' secret ', updated_at: '2026-12-04T10:00:00Z',
      welcome: { request_id: 'r1', sent_at: '2026-12-01T10:00:00Z', answered_at: null } })`);
    sameJSON(c.data, { goals: 'x' });
    assert.equal(c.notes, 'secret');
    assert.equal(c.welcome.requestId, 'r1');
    assert.equal(c.welcome.answeredAt, null);
    const s = run("cleanStudentProfileReply({ coach: true, data: { level: 'beginner' }, notes: 'jamais' })");
    sameJSON(s.data, { level: 'beginner' });
    assert.equal('notes' in s, false);
    assert.equal(run('cleanStudentProfileReply({ coach: true, data: null }).data'), null);
  });

  test('Bilan Accueil : les réponses remplissent la fiche (jours, matériel, niveau, « non » ignoré)', () => {
    const f = v => run(`coachProfileFromWelcome(${JSON.stringify(v)})`);
    sameJSON(f({ qprofgoal: 'Prendre du muscle', qprofhurt: 'Non.', qproffood: 'Arachide', qprofgear: 'En salle, et des élastiques à la maison',
      qprofdays: 'Lundi, mercredi et le week-end', qproftime: 75, qproflevl: 3 }),
    { goals: 'Prendre du muscle', food: 'Arachide', gearNote: 'En salle, et des élastiques à la maison', gear: ['gym', 'home', 'bands'],
      days: [1, 3, 6, 7], minutes: 75, level: 'intermediate' });
    sameJSON(f({ qprofdays: 'mardi ou vendredi', qproflevl: 1, qproftime: 300 }), { days: [2, 5], minutes: 240, level: 'beginner' });
    sameJSON(f({ qproftime: 0.2 }), {});
    sameJSON(f({ qprofdays: 'tous les jours', qproflevl: 5 }), { days: [1, 2, 3, 4, 5, 6, 7], level: 'advanced' });
    sameJSON(f({ qprofdays: 'Sam. et dim.', qprofgear: 'Barre de traction et haltères au garage' }),
      { gearNote: 'Barre de traction et haltères au garage', gear: ['home', 'dumbbells', 'pullup'], days: [6, 7] });
    sameJSON(f({ qprofgear: 'Pas de matériel', qprofgoal: 'non' }), {});
    sameJSON(f({ qprofdays: 'je marche beaucoup, merci' }), {});
    sameJSON(f({ qprofdays: 'Du lundi au vendredi' }), { days: [1, 2, 3, 4, 5] });
    sameJSON(f({ qprofdays: 'En semaine, le soir' }), { days: [1, 2, 3, 4, 5] });
    sameJSON(f({ qprofdays: 'sam-lun' }), { days: [1, 6, 7] });
    sameJSON(f({ qprofhurt: 'aucune', qproffood: 'rien' }), {});
    sameJSON(f(null), {});
  });

  test('Bilan Accueil : seuls les champs vides de la fiche sont remplis', () => {
    sameJSON(run("coachProfileFillEmpty({ goals: 'Du coach', days: [1] }, { goals: 'De l\\'élève', level: 'beginner', days: [2, 3] })"),
      { goals: 'Du coach', days: [1], level: 'beginner' });
  });
}
