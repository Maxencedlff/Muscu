// Erreurs de l'app trouvées par la chasse de la nuit du 06/12/2026 (hors séance passée : seance-passee.mjs).
// Chaque test échouait avant la correction.
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, reset, assert, sameJSON, ROOT }) {
  const j = v => JSON.stringify(v);
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

  test('dates : premier du mois écrit « 1er » dans les dates longues (app et site coach)', () => {
    const jan1 = new Date(2027, 0, 1, 0, 30).getTime(), dec1 = new Date(2026, 11, 1, 9).getTime();
    assert.equal(run(`fmtDate(${jan1}, 'day')`), 'vendredi 1er janvier');
    assert.equal(run(`fmtDate(${dec1}, 'long')`), 'mardi 1er décembre 2026');
    assert.equal(run(`fmtDate(${new Date(2026, 11, 11).getTime()}, 'day')`), 'vendredi 11 décembre', '11 : inchangé');
    assert.equal(run(`fmtDate(${new Date(2026, 11, 21).getTime()}, 'day')`), 'lundi 21 décembre', '21 : inchangé');
  });

  test('messages : brouillon au coach et commentaire gardés sur l\'appareil, au nom du compte', () => {
    reset();
    run(`account.user = { id: 'u1' }; globalThis.__d = deviceDrafts('mdlf_chat_drafts');`);
    run(`__d['coach:u2'] = "J'ai mal au genou droit depuis jeudi"`);
    // App relancée : nouvel objet, même stockage
    assert.equal(run(`deviceDrafts('mdlf_chat_drafts')['coach:u2']`), "J'ai mal au genou droit depuis jeudi");
    assert.equal(run(`deviceDrafts('mdlf_chat_drafts')['autre'] || ''`), '');
    run(`account.user = { id: 'u9' }`);
    assert.equal(run(`deviceDrafts('mdlf_chat_drafts')['coach:u2']`), undefined, 'autre compte : rien');
    run(`account.user = { id: 'u1' }; delete __d['coach:u2']`);
    assert.equal(run(`localStorage.getItem('mdlf_chat_drafts')`), null, 'envoyé : effacé');
    for (const [f, k] of [['js/features/coach-chat-ui.js', 'mdlf_chat_drafts'], ['js/features/comments-ui.js', 'mdlf_comment_drafts']]) {
      assert.ok(read(f).includes(`deviceDrafts('${k}')`), f);
      assert.ok(read('js/data/account.js').includes(`'${k}'`), `${k} effacé à la déconnexion`);
    }
    run('account.user = null');
  });

  test('coach : renvoyer depuis l\'iPhone garde les charges et la technique prescrites sur le site', () => {
    reset();
    run(`data.userProgrammes.u_force = { name: 'Force', sessions: { haut: { label: 'Haut' } }, order: ['haut'] };
      data.programmes.u_force = { exercises: { haut: [
        { id: 'e1', name: 'Développé couché', sets: 4, repMin: 8, repMax: 12 },
        { id: 'e2', name: 'Rowing barre', sets: 3, repMin: 8, repMax: 12 }] }, timers: {}, cooldowns: {} };`);
    // Ce que Léa a reçu du site
    const sent = { name: 'Force', sessions: [{ key: 'haut', label: 'Haut', exercises: [
      { name: 'Développé couché', sets: 4, repMin: 8, repMax: 12, loads: [52.5, 45, 45, 45], intens: 'topback' },
      { name: 'Rowing barre', sets: 3, repMin: 8, repMax: 12, load: 50 }] }] };
    const presc = run(`coachPrescFromSent(${j(sent)}, data, 'u_force')`);
    sameJSON(presc.haut.e1.loads, [52.5, 45, 45, 45]);
    assert.equal(presc.haut.e1.intens, 'topback');
    assert.equal(presc.haut.e2.load, 50);
    // Renvoi : charges et technique repartent
    const out = run(`programmeToSent(data, 'u_force', { prog: 'Nouvelle consigne', ex: {}, presc: ${j(presc)} })`);
    sameJSON(out.sessions[0].exercises[0].loads, [52.5, 45, 45, 45]);
    assert.equal(out.sessions[0].exercises[0].intens, 'topback');
    assert.equal(out.sessions[0].exercises[1].load, 50);
    assert.equal(out.consigne, 'Nouvelle consigne');
    // L'envoi attend la relecture du serveur
    assert.match(read('js/features/coach-ui.js'), /await dr\.sentLoad;/);
  });

  test('coach : programme envoyé depuis le site, nommé sur l\'iPhone (plus « Programme supprimé »)', async () => {
    reset();
    run(`account.user = { id: 'c0ach000-0000' }; coach.userId = account.user.id; coachSentProgsMemo.clear();
      sb = { rpc: async (fn, a) => fn === 'coach_student_programmes'
        ? { data: [{ id: 'w_mwurhnjs288q', sent_at: '2026-10-26T10:00:00Z', seen: true, data: { name: 'Programme de tom', sessions: [{ key: 'a', label: 'Séance A', exercises: [{ name: 'Squat', sets: 3 }] }] } }], error: null }
        : { data: null, error: { code: 'PGRST202' } } };`);
    assert.equal(run(`coachSentName('tom', 'w_mwurhnjs288q')`), 'Programme supprimé', 'avant la lecture');
    const r = await run(`coachLoadSentProgs('tom')`);
    assert.equal(r.ok, true); assert.equal(r.changed, true);
    assert.equal(run(`coachSentName('tom', 'w_mwurhnjs288q')`), 'Programme de tom');
    const local = run(`COACH_LOCAL_PREFIX + coachTag(account.user.id) + '_w_mwurhnjs288q'`);
    assert.equal(run(`coachOwnProgrammeName(${j(local)})`), 'Programme de tom', 'séance faite : « envoyé par toi »');
    run('account.user = null; sb = null');
  });
}
