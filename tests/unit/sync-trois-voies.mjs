// Erreur 50 : deux appareils du même compte. Exercice ajouté sur l'iPad, séance faite hors ligne sur l'iPhone : le
// programme entier de l'iPhone écrasait celui de l'iPad. Fusion à trois voies avec la base commune (meta.progBase,
// js/data/sync.js) ; sans base sûre, la règle d'avant (programme entier), sans doublon possible (audit RSSI du 06/12 : B1,
// M1, M2).
export default function ({ test, run, reset, assert, sameJSON }) {
  const call = expr => run(`(() => { ${expr} })()`);
  // Compte synchronisé sur deux appareils : même donnée des deux côtés, base notée sur chacun (dernière synchro).
  // ipad() et iphone() : modifications de chaque appareil ; renvoie l'iPhone après réception du profil de l'iPad
  const SETUP = `
    const clone = o => JSON.parse(JSON.stringify(o));
    const acc = makeDefaultData(); acc.history = [{ id: 'h1', programme: 'ppl', category: 'push', date: 1795000000000, exercises: [] }];
    acc.programmes.ppl.timers.push = 1795000000000;
    const meta = emptySyncMeta('u1'); noteServerProfile(meta, profilePayload(acc));
    const ipad = clone(acc), iphone = clone(acc);
    const push = d => d.programmes.ppl.exercises.push;
    const names = d => push(d).map(e => e.name);
    const sync = () => applyRemoteProfile(iphone, { doc: profilePayload(ipad), updated_at: 't9' }, meta);
    // Séance faite hors ligne sur l'iPhone : délai et dernière charge du programme changés
    const seance = d => { d.programmes.ppl.timers.pull = 1796000000000; push(d)[0].lastWeight = '82,5'; push(d)[0].pr = { weight: '82,5', reps: '6' }; };
  `;

  test('synchro à trois voies : exercice ajouté sur l\'iPad gardé après une séance faite hors ligne sur l\'iPhone', () => {
    const r = call(`${SETUP}
      push(ipad).push({ ...makeExercise('Pec deck', 3), id: 'new1' });
      seance(iphone);
      const changed = sync();
      return { changed, names: names(iphone), n: push(acc).length, timer: iphone.programmes.ppl.timers.pull, w: push(iphone)[0].lastWeight,
        willPush: syncHash(profilePayload(iphone)) !== meta.profileHash };`);
    assert.equal(r.changed, true);
    assert.equal(r.names.length, r.n + 1, 'un exercice de plus, aucun doublon');
    assert.equal(r.names.at(-1), 'Pec deck', 'l\'exercice de l\'iPad est là, à sa place');
    assert.equal(r.timer, 1796000000000, 'délai de la séance de l\'iPhone gardé');
    assert.equal(r.w, '82,5', 'dernière charge de cet appareil gardée');
    assert.equal(r.willPush, true, 'le résultat repart vers le compte');
  });

  test('synchro à trois voies : exercice supprimé ici ne revient pas, supprimé sur l\'autre appareil ne revient pas non plus', () => {
    const r = call(`${SETUP}
      const gone = push(iphone)[1].id, goneIpad = push(ipad)[2].id;
      push(iphone).splice(1, 1); seance(iphone);
      push(ipad).splice(2, 1); ipad.programmes.ppl.timers.legs = 1796500000000;
      sync();
      const ids = push(iphone).map(e => e.id);
      return { here: ids.includes(gone), there: ids.includes(goneIpad), n: ids.length, base: push(acc).length };`);
    assert.equal(r.here, false, 'supprimé ici');
    assert.equal(r.there, false, 'supprimé sur l\'iPad');
    assert.equal(r.n, r.base - 2);
  });

  test('synchro à trois voies : supprimé d\'un côté mais modifié de l\'autre, l\'exercice est gardé (rien de perdu)', () => {
    const r = call(`${SETUP}
      const id = push(acc)[1].id;
      push(iphone).splice(1, 1); seance(iphone);
      push(ipad)[1].sets = 5;
      sync();
      return push(iphone).find(e => e.id === id)?.sets;`);
    assert.equal(r, 5);
  });

  test('synchro à trois voies : premier lien sans base, 6 exercices et pas 12 (règle d\'avant, programme entier)', () => {
    const r = call(`
      const d = makeDefaultData(); d.history = [{ id: 'h1', programme: 'u_x', category: 'a', date: 1795000000000, exercises: [] }];
      const acc = makeDefaultData(); acc.programmes.ppl.exercises.push[0].lastWeight = '80';
      const meta = emptySyncMeta('u1');
      applyRemoteProfile(d, { doc: profilePayload(acc), updated_at: 't1' }, meta);
      const n = Object.values(d.programmes.ppl.exercises).map(l => l.length), m = Object.values(acc.programmes.ppl.exercises).map(l => l.length);
      // Synchro suivante, la base est posée : toujours aucun doublon
      const again = JSON.parse(JSON.stringify(acc)); again.weeklyGoal = 4;
      d.programmes.ppl.timers.push = 1796000000000;
      applyRemoteProfile(d, { doc: profilePayload(again), updated_at: 't2' }, meta);
      return { n, m, n2: Object.values(d.programmes.ppl.exercises).map(l => l.length), base: !!progBaseOf(meta),
        ids: d.programmes.ppl.exercises.push.map(e => e.id).join() === acc.programmes.ppl.exercises.push.map(e => e.id).join() };`);
    sameJSON(r.n, r.m);
    sameJSON(r.n2, r.m, 'deuxième synchro : même nombre');
    assert.equal(r.base, true, 'base posée après la synchro');
    assert.equal(r.ids, true, 'identifiants du compte');
  });

  test('synchro à trois voies : modifications des deux côtés', () => {
    const r = call(`${SETUP}
      // Même exercice modifié des deux côtés : celui qui gagne déjà la règle actuelle (cet appareil, le compte connu)
      push(ipad)[0].sets = 5; push(iphone)[0].sets = 2;
      // Exercices différents modifiés de chaque côté : les deux modifications gardées
      push(ipad)[1].rest = 120; push(iphone)[2].target = 60;
      // Ordre changé sur l'iPad seulement : son ordre ; exercice ajouté sur l'iPhone après son voisin
      const [a, b] = push(ipad).splice(3, 2); push(ipad).unshift(b, a);
      const v = push(iphone)[0].id;
      push(iphone).splice(1, 0, { ...makeExercise('Dips', 3), id: 'dips' });
      // Réglages du programme : délai changé des deux côtés, le plus récent
      ipad.programmes.ppl.timers.legs = 1797000000000; iphone.programmes.ppl.timers.legs = 1796000000000;
      ipad.programmes.ppl.cooldowns.push = 48;
      sync();
      const x = push(iphone);
      return { sets: x.find(e => e.id === v).sets, rest: x[3]?.rest, target: x.find(e => e.name === push(acc)[2].name).target,
        order: x.map(e => e.name), want: [push(acc)[4].name, push(acc)[3].name, push(acc)[0].name, 'Dips', ...push(acc).slice(1, 3).map(e => e.name), ...push(acc).slice(5).map(e => e.name)],
        legs: iphone.programmes.ppl.timers.legs, cd: iphone.programmes.ppl.cooldowns.push };`);
    assert.equal(r.sets, 2, 'conflit : cet appareil gagne, comme avant');
    assert.equal(r.target, 60);
    sameJSON(r.order, r.want, 'ordre de l\'iPad, Dips après son voisin');
    assert.equal(r.legs, 1797000000000);
    assert.equal(r.cd, 48);
    const rest = call(`${SETUP}
      push(ipad)[1].rest = 120; seance(iphone); sync(); return push(iphone)[1].rest;`);
    assert.equal(rest, 120, 'modifié sur l\'iPad seulement : sa version');
  });

  test('synchro à trois voies : supersets, jamais coupés ni orphelins', () => {
    const r = call(`${SETUP}
      // iPad : superset des deux premiers ; iPhone : exercice ajouté entre eux
      push(ipad)[0].ss = 'aa1'; push(ipad)[1].ss = 'aa1';
      push(iphone).splice(1, 0, { ...makeExercise('Dips', 3), id: 'dips' }); seance(iphone);
      sync();
      const x = push(iphone);
      return { ss: x.map(e => e.ss || ''), names: x.map(e => e.name), tags: ssTags(x) };`);
    sameJSON(r.ss.slice(0, 3), ['aa1', 'aa1', ''], 'groupe d\'un seul tenant');
    assert.equal(r.names[2], 'Dips', 'l\'ajout passe après le groupe');
    sameJSON(r.tags, { 0: 'A1', 1: 'A2' });
    const o = call(`${SETUP}
      // iPad : superset A+B ; iPhone : A modifié (conflit sur A, cet appareil gagne : A sans groupe) → B ne reste pas seul
      push(ipad)[0].ss = 'bb2'; push(ipad)[1].ss = 'bb2'; push(iphone)[0].sets = 6;
      sync();
      return push(iphone).filter(e => e.ss).length;`);
    assert.equal(o, 0, 'aucun groupe orphelin');
    const d = call(`${SETUP}
      // Superset défait sur l'iPad, séance sur l'iPhone : défait ici aussi
      for (const dev of [acc, ipad, iphone]) { push(dev)[0].ss = 'cc3'; push(dev)[1].ss = 'cc3'; }
      noteServerProfile(meta, profilePayload(acc));
      delete push(ipad)[0].ss; delete push(ipad)[1].ss; seance(iphone);
      sync();
      return push(iphone).filter(e => e.ss).length;`);
    assert.equal(d, 0);
  });

  test('synchro à trois voies : base absente ou abîmée, règle d\'avant (programme entier de cet appareil)', () => {
    for (const spoil of ['delete meta.progBase', 'meta.progBase.h = "x"', 'meta.progBase = "{"', 'meta.progBase.programmes = []',
      'meta.progBase.programmes.ppl.exercises.push[0].sets = 9']) {
      const r = call(`${SETUP}
        ${spoil};
        push(ipad).push({ ...makeExercise('Pec deck', 3), id: 'new1' });
        seance(iphone);
        sync();
        return { n: push(iphone).length, base: push(acc).length, ids: new Set(push(iphone).map(e => e.id)).size };`);
      assert.equal(r.n, r.base, `${spoil} : programme entier de cet appareil, comme avant`);
      assert.equal(r.ids, r.n, 'aucun doublon');
    }
    // Liste illisible (identifiant en double) : la règle d'avant pour ce programme
    const dup = call(`${SETUP}
      push(ipad).push({ ...push(ipad)[0] }); seance(iphone); sync(); return push(iphone).length === push(acc).length;`);
    assert.equal(dup, true);
  });

  test('synchro à trois voies : la base d\'un compte ne sert jamais à un autre compte sur le même appareil', () => {
    reset();
    const r = call(`${SETUP}
      // Base notée pour u1, état relu pour u2 (même appareil) : refusée
      const other = { ...JSON.parse(JSON.stringify(meta)), userId: 'u2' };
      const a = progBaseOf(other) === null, b = progBaseOf(meta) !== null;
      // Rangement par compte : l'état de u1 n'est jamais relu pour u2
      localStorage.setItem(SYNC_OWNER_KEY, 'u1'); saveSyncMeta(meta);
      const c = progBaseOf(loadSyncMeta('u1')) !== null;
      localStorage.setItem(SYNC_OWNER_KEY, 'u2');
      const e = loadSyncMeta('u2').progBase == null;
      localStorage.setItem('mdlf_sync_u2', JSON.stringify({ ...meta, userId: 'u2' }));
      const f = progBaseOf(loadSyncMeta('u2')) === null;
      // Synchro de u2 avec la base de u1 : règle d'avant
      push(ipad).push({ ...makeExercise('Pec deck', 3), id: 'new1' }); seance(iphone);
      applyRemoteProfile(iphone, { doc: profilePayload(ipad), updated_at: 't9' }, other);
      return { a, b, c, e, f, n: push(iphone).length === push(acc).length };`);
    sameJSON(r, { a: true, b: true, c: true, e: true, f: true, n: true });
    reset();
  });

  test('synchro à trois voies : Mes programmes, ajouté sur l\'iPad gardé, retiré ici ne revient pas', () => {
    const r = call(`${SETUP}
      for (const dev of [acc, ipad, iphone]) dev.myProgrammes = ['ppl', 'fb', 'ul'];
      noteServerProfile(meta, profilePayload(acc));
      ipad.myProgrammes = ['ppl', 'fb', 'ul', 'bro'];
      iphone.myProgrammes = ['ppl', 'ul']; seance(iphone);
      sync();
      return iphone.myProgrammes;`);
    sameJSON(r, ['ppl', 'ul', 'bro']);
  });

  test('synchro à trois voies : la base suit le compte (reçu, identique, envoyé)', () => {
    const r = call(`${SETUP}
      push(ipad).push({ ...makeExercise('Pec deck', 3), id: 'new1' });
      // iPhone inchangé : le compte fait foi, base = le compte
      applyRemoteProfile(iphone, { doc: profilePayload(ipad), updated_at: 't9' }, meta);
      const a = meta.progBase.programmes.ppl.exercises.push.length;
      // Les valeurs recalculées (dernière charge, records) ne sont pas dans la base
      const b = 'lastWeight' in meta.progBase.programmes.ppl.exercises.push[0];
      return { a, b, n: push(ipad).length, account: /noteServerProfile\\(meta, doc, docHash\\)/.test(syncNow.toString()) };`);
    assert.equal(r.a, r.n);
    assert.equal(r.b, false);
    assert.equal(r.account, true, 'base notée après l\'envoi du profil (syncNow)');
  });
}
