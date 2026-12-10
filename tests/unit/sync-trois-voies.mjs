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
      // iPad : superset A+B ; iPhone : séries de A changées. Champ par champ (SB-440) : A garde ses séries ET son groupe,
      // le superset reste entier ; jamais un groupe d'un seul exercice
      push(ipad)[0].ss = 'bb2'; push(ipad)[1].ss = 'bb2'; push(iphone)[0].sets = 6;
      sync();
      const x = push(iphone);
      return { n: x.filter(e => e.ss).length, sets: x[0].sets, ss: [x[0].ss, x[1].ss] };`);
    sameJSON(o, { n: 2, sets: 6, ss: ['bb2', 'bb2'] }, 'superset gardé entier, séries de l\'iPhone gardées');
    // Même exercice changé des deux côtés sur le même champ : le gagnant d'avant (cet appareil), et aucun groupe orphelin
    const o2 = call(`${SETUP}
      push(ipad)[0].ss = 'bb2'; push(ipad)[1].ss = 'bb2'; push(ipad)[0].sets = 2; push(iphone)[0].sets = 6; push(iphone)[0].ss = 'zz9';
      sync();
      const x = push(iphone), groups = {};
      x.forEach(e => { if (e.ss) groups[e.ss] = (groups[e.ss] || 0) + 1; });
      return { sets: x[0].sets, lone: Object.values(groups).filter(n => n < 2).length };`);
    sameJSON(o2, { sets: 6, lone: 0 }, 'conflit : cet appareil gagne, aucun groupe orphelin');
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

  // ── Listes des séances (audit RSSI du 07/12, majeur 1) : programme créé, séances perso ──
  // Programme u_x (séances s1, s2) synchronisé sur les deux appareils ; base notée avec ses séances
  const PERSO = `
    const clone = o => JSON.parse(JSON.stringify(o));
    const acc = makeDefaultData();
    acc.userProgrammes = { u_x: { name: 'Mon prog', archived: false, sessions: { s1: { label: 'A', icon: '', desc: '', color: '#ff0000' }, s2: { label: 'B', icon: '', desc: '', color: '#00ff00' } } } };
    acc.programmes.u_x = { exercises: { s1: [{ ...makeExercise('Y', 3), id: 'y1' }], s2: [{ ...makeExercise('Z', 3), id: 'z1' }, { ...makeExercise('W', 3), id: 'w1' }] }, timers: { s1: null, s2: null }, cooldowns: { s1: 72, s2: 72 } };
    acc.customSessions = { c1: { label: 'Bras', icon: '', desc: '', color: '#0000ff' }, c2: { label: 'Gainage', icon: '', desc: '', color: '#00ffff' } };
    acc.programmes.custom = { exercises: { c1: [{ ...makeExercise('Curl', 3), id: 'k1' }], c2: [{ ...makeExercise('Planche', 3), id: 'k2' }] },
      timers: { c1: null, c2: null }, cooldowns: { c1: 72, c2: 72 } };
    acc.myProgrammes = ['ppl', 'u_x', 'custom'];
    acc.history = [{ id: 'h1', programme: 'u_x', category: 's1', date: 1795000000000, exercises: [] }];
    sanitizeData(acc);
    const meta = emptySyncMeta('u1'); noteServerProfile(meta, profilePayload(acc));
    const ipad = clone(acc), iphone = clone(acc);
    const sync = () => applyRemoteProfile(iphone, { doc: profilePayload(ipad), updated_at: 't9' }, meta);
    // Séance supprimée comme le fait l'app (js/features/custom-session.js) : la séance, ses exercices, délais, récupération
    const drop = (d, pid, cat) => { delete (pid === 'custom' ? d.customSessions : d.userProgrammes[pid].sessions)[cat];
      for (const k of ['exercises', 'timers', 'cooldowns']) delete d.programmes[pid][k][cat]; };
    // Orphelins : exercices, délais ou récupération d'une séance absente de la liste (et l'inverse)
    const orphans = (d, pid) => { const s = Object.keys(pid === 'custom' ? d.customSessions : d.userProgrammes[pid].sessions), p = d.programmes[pid];
      return [...new Set([...Object.keys(p.exercises), ...Object.keys(p.timers), ...Object.keys(p.cooldowns)])].filter(c => !s.includes(c))
        .concat(s.filter(c => !Array.isArray(p.exercises[c])).map(c => 'vide:' + c)); };
    const view = (d, pid = 'u_x') => ({ sessions: Object.keys(pid === 'custom' ? d.customSessions : d.userProgrammes[pid].sessions),
      ex: Object.fromEntries(Object.entries(d.programmes[pid].exercises).map(([k, v]) => [k, v.map(e => e.name)])), orphans: orphans(d, pid) });
  `;

  test('synchro à trois voies : séance s2 supprimée sur l\'iPad, séance faite hors ligne dedans sur l\'iPhone, s2 disparaît des deux côtés', () => {
    const r = call(`${PERSO}
      drop(ipad, 'u_x', 's2');
      iphone.programmes.u_x.timers.s2 = 1796000000000; iphone.programmes.u_x.exercises.s2[0].lastWeight = '50';
      sync(); sanitizeData(iphone);
      const phone = view(iphone);
      // L'iPhone renvoie son profil ; l'iPad (inchangé depuis son envoi) le reçoit
      const ipadMeta = emptySyncMeta('u1'); noteServerProfile(ipadMeta, profilePayload(ipad));
      applyRemoteProfile(ipad, { doc: profilePayload(iphone), updated_at: 't10' }, ipadMeta); sanitizeData(ipad);
      return { phone, pad: view(ipad), order: iphone.userProgrammes.u_x.order };`);
    sameJSON(r.phone, { sessions: ['s1'], ex: { s1: ['Y'] }, orphans: [] }, 'iPhone : s2 supprimée, sans orphelin');
    sameJSON(r.pad, { sessions: ['s1'], ex: { s1: ['Y'] }, orphans: [] }, 'iPad : s2 ne revient pas');
    sameJSON(r.order, ['s1']);
  });

  test('synchro à trois voies : séance s3 ajoutée sur l\'iPad gardée avec ses exercices après une séance faite sur l\'iPhone', () => {
    const r = call(`${PERSO}
      ipad.userProgrammes.u_x.sessions.s3 = { label: 'C', icon: '', desc: '', color: '#0000ff' };
      ipad.programmes.u_x.exercises.s3 = [{ ...makeExercise('N', 3), id: 'n1' }]; ipad.programmes.u_x.timers.s3 = null; ipad.programmes.u_x.cooldowns.s3 = 72;
      iphone.programmes.u_x.timers.s1 = 1796000000000;
      sync(); sanitizeData(iphone);
      return { v: view(iphone), label: iphone.userProgrammes.u_x.sessions.s3?.label, timer: iphone.programmes.u_x.timers.s1 };`);
    sameJSON(r.v, { sessions: ['s1', 's2', 's3'], ex: { s1: ['Y'], s2: ['Z', 'W'], s3: ['N'] }, orphans: [] });
    assert.equal(r.label, 'C');
    assert.equal(r.timer, 1796000000000, 'délai de la séance de l\'iPhone gardé');
  });

  test('synchro à trois voies : séance supprimée d\'un côté, modifiée de l\'autre, gardée avec ses exercices', () => {
    // Supprimée sur l'iPad, renommée sur l'iPhone : gardée, exercices compris (rien de perdu)
    const a = call(`${PERSO}
      drop(ipad, 'u_x', 's2'); iphone.userProgrammes.u_x.sessions.s2.label = 'B2';
      sync(); sanitizeData(iphone); return { v: view(iphone), label: iphone.userProgrammes.u_x.sessions.s2?.label };`);
    sameJSON(a.v, { sessions: ['s1', 's2'], ex: { s1: ['Y'], s2: ['Z', 'W'] }, orphans: [] });
    assert.equal(a.label, 'B2');
    // Supprimée sur l'iPhone, exercice ajouté dedans sur l'iPad : gardée, avec la liste de l'iPad
    const b = call(`${PERSO}
      drop(iphone, 'u_x', 's2'); ipad.programmes.u_x.exercises.s2.push({ ...makeExercise('V', 3), id: 'v1' });
      sync(); sanitizeData(iphone); return view(iphone);`);
    sameJSON(b, { sessions: ['s1', 's2'], ex: { s1: ['Y'], s2: ['Z', 'W', 'V'] }, orphans: [] });
    // Supprimée sur l'iPhone, inchangée sur l'iPad : supprimée
    const c = call(`${PERSO}
      drop(iphone, 'u_x', 's2'); ipad.weeklyGoal = 4;
      sync(); sanitizeData(iphone); return view(iphone);`);
    sameJSON(c, { sessions: ['s1'], ex: { s1: ['Y'] }, orphans: [] });
  });

  test('synchro à trois voies : séances perso (customSessions), même règle', () => {
    const r = call(`${PERSO}
      drop(ipad, 'custom', 'c2');
      ipad.customSessions.c3 = { label: 'Mollets', icon: '', desc: '', color: '#ff00ff' }; ipad.programmes.custom.exercises.c3 = [{ ...makeExercise('Mollets debout', 3), id: 'k3' }];
      iphone.programmes.custom.timers.c2 = 1796000000000; iphone.customSessions.c1.label = 'Biceps';
      sync(); sanitizeData(iphone);
      return { v: view(iphone, 'custom'), c1: iphone.customSessions.c1.label };`);
    sameJSON(r.v, { sessions: ['c1', 'c3'], ex: { c1: ['Curl'], c3: ['Mollets debout'] }, orphans: [] });
    assert.equal(r.c1, 'Biceps', 'renommée sur l\'iPhone seulement : son nom');
  });

  // ── Programme créé supprimé ou renommé sur un appareil (constat N8 de l'audit du 07/12) ──
  test('synchro à trois voies : programme supprimé sur l\'iPad pendant une séance hors ligne sur l\'iPhone, il reste supprimé des deux côtés', () => {
    const r = call(`${PERSO}
      // Suppression comme dans l'app (js/features/programme.js) : archivé, retiré de Mes programmes
      ipad.userProgrammes.u_x.archived = true; ipad.myProgrammes = ['ppl', 'custom'];
      iphone.programmes.ppl.timers.pull = 1796000000000;
      iphone.history.push({ id: 'h2', programme: 'ppl', category: 'pull', date: 1796000000000, exercises: [] });
      sync(); sanitizeData(iphone);
      const phone = { my: iphone.myProgrammes, archived: iphone.userProgrammes.u_x.archived };
      // L'iPhone renvoie son profil ; l'iPad (inchangé depuis son envoi) le reçoit
      const ipadMeta = emptySyncMeta('u1'); noteServerProfile(ipadMeta, profilePayload(ipad));
      applyRemoteProfile(ipad, { doc: profilePayload(iphone), updated_at: 't10' }, ipadMeta); sanitizeData(ipad);
      return { phone, pad: { my: ipad.myProgrammes, archived: ipad.userProgrammes.u_x.archived }, timer: iphone.programmes.ppl.timers.pull };`);
    sameJSON(r.phone, { my: ['ppl', 'custom'], archived: true }, 'iPhone : supprimé, hors de Mes programmes');
    sameJSON(r.pad, { my: ['ppl', 'custom'], archived: true }, 'iPad : ne revient pas');
    assert.equal(r.timer, 1796000000000, 'séance de l\'iPhone gardée');
  });

  test('synchro à trois voies : programme actif sur l\'iPhone supprimé sur l\'iPad, l\'iPhone passe au programme de l\'iPad', () => {
    const r = call(`${PERSO}
      iphone.activeProgramme = ipad.activeProgramme = 'u_x'; meta.progBase = null; noteServerProfile(meta, profilePayload(ipad));
      ipad.userProgrammes.u_x.archived = true; ipad.myProgrammes = ['ppl', 'custom']; ipad.activeProgramme = 'custom';
      iphone.programmes.u_x.timers.s1 = 1796000000000;
      sync(); sanitizeData(iphone);
      return { active: iphone.activeProgramme, my: iphone.myProgrammes, archived: iphone.userProgrammes.u_x.archived };`);
    sameJSON(r, { active: 'custom', my: ['ppl', 'custom'], archived: true });
  });

  test('synchro à trois voies : programme renommé d\'un côté, le nouveau nom est gardé ; restauré d\'un côté, il revient', () => {
    const r = call(`${PERSO}
      ipad.userProgrammes.u_x.name = 'Force 5x5';
      iphone.programmes.u_x.timers.s1 = 1796000000000;
      sync(); sanitizeData(iphone);
      const a = iphone.userProgrammes.u_x.name;
      // Renommé sur l'iPhone, rien sur l'iPad : le nom de l'iPhone
      const meta2 = emptySyncMeta('u1'); noteServerProfile(meta2, profilePayload(acc));
      const phone2 = clone(acc); phone2.userProgrammes.u_x.name = 'Haut du corps'; const pad2 = clone(acc); pad2.weeklyGoal = 5;
      applyRemoteProfile(phone2, { doc: profilePayload(pad2), updated_at: 't9' }, meta2);
      // Supprimé avant la dernière synchro, restauré sur l'iPad : il revient sur l'iPhone
      const gone = clone(acc); gone.userProgrammes.u_x.archived = true; gone.myProgrammes = ['ppl', 'custom'];
      const meta3 = emptySyncMeta('u1'); noteServerProfile(meta3, profilePayload(gone));
      const phone3 = clone(gone), pad3 = clone(gone); pad3.userProgrammes.u_x.archived = false; pad3.myProgrammes = ['ppl', 'custom', 'u_x'];
      phone3.programmes.ppl.timers.pull = 1796000000000;
      applyRemoteProfile(phone3, { doc: profilePayload(pad3), updated_at: 't9' }, meta3); sanitizeData(phone3);
      return { a, b: phone2.userProgrammes.u_x.name, c: phone3.userProgrammes.u_x.archived, my: phone3.myProgrammes };`);
    sameJSON(r, { a: 'Force 5x5', b: 'Haut du corps', c: false, my: ['ppl', 'custom', 'u_x'] });
  });

  test('synchro à trois voies : base notée sans les champs des programmes (version d\'avant), règle d\'avant sans erreur', () => {
    const r = call(`${PERSO}
      delete meta.progBase.progs; meta.progBase.h = progBaseHash(meta.progBase);
      const ok = progBaseOf(meta) !== null;
      ipad.userProgrammes.u_x.archived = true; ipad.myProgrammes = ['ppl', 'custom'];
      iphone.programmes.ppl.timers.pull = 1796000000000;
      sync(); sanitizeData(iphone);
      return { ok, archived: iphone.userProgrammes.u_x.archived, my: iphone.myProgrammes };`);
    // Règle d'avant : le programme de cet appareil (non supprimé) gagne, il est remis dans Mes programmes
    sameJSON(r, { ok: true, archived: false, my: ['ppl', 'custom', 'u_x'] });
    // Une base d'avant ce champ garde la même empreinte : toujours valable après la mise à jour
    assert.equal(call(`${PERSO} const { progs, settings, dicts, ...old } = meta.progBase; return progBaseHash(old) === syncHash({ programmes: old.programmes, myProgrammes: old.myProgrammes, sessions: old.sessions });`), true);
  });

  test('synchro à trois voies : séance faite hors ligne dans une séance type supprimée ailleurs, son nom reste dans l\'historique', () => {
    const r = call(`${PERSO}
      drop(ipad, 'u_x', 's2'); drop(ipad, 'custom', 'c2');
      iphone.programmes.u_x.timers.s2 = 1796000000000;
      iphone.history.push({ id: 'h2', programme: 'u_x', category: 's2', date: 1796000000000, exercises: [] },
        { id: 'h3', programme: 'custom', category: 'c2', date: 1796000000000, exercises: [] });
      sync(); sanitizeData(iphone);
      data = iphone;
      const out = { keys: sessionKeys('u_x'), keysC: sessionKeys('custom'), label: rawLabel('s2', 'u_x'), labelC: rawLabel('c2', 'custom'),
        retired: iphone.userProgrammes.u_x.sessions.s2?.retired };
      // L'iPad reçoit le profil de l'iPhone : la séance retirée (nom de l'historique) sans qu'elle revienne dans ses listes
      const ipadMeta = emptySyncMeta('u1'); noteServerProfile(ipadMeta, profilePayload(ipad));
      applyRemoteProfile(ipad, { doc: profilePayload(iphone), updated_at: 't10' }, ipadMeta); sanitizeData(ipad);
      data = ipad;
      return { ...out, pad: sessionKeys('u_x'), padLabel: rawLabel('s2', 'u_x') };`);
    sameJSON(r, { keys: ['s1'], keysC: ['c1'], label: 'B', labelC: 'Gainage', retired: true, pad: ['s1'], padLabel: 'B' });
    // Sans séance faite dedans : supprimée pour de bon (test plus haut, rien de gardé)
    const gone = call(`${PERSO}
      drop(ipad, 'u_x', 's2'); iphone.programmes.u_x.timers.s1 = 1796000000000;
      sync(); return 's2' in iphone.userProgrammes.u_x.sessions;`);
    assert.equal(gone, false);
  });

  test('synchro à trois voies : base des séances absente ou abîmée, règle d\'avant', () => {
    for (const spoil of ['delete meta.progBase.sessions', 'meta.progBase.sessions.u_x.s2.label = "x"']) {
      const r = call(`${PERSO}
        ${spoil};
        ipad.userProgrammes.u_x.sessions.s3 = { label: 'C', icon: '', desc: '', color: '#0000ff' }; ipad.programmes.u_x.exercises.s3 = [{ ...makeExercise('N', 3), id: 'n1' }];
        iphone.programmes.u_x.timers.s1 = 1796000000000;
        const refused = progBaseOf(meta) === null; sync(); return refused && Object.keys(iphone.userProgrammes.u_x.sessions).join();`);
      assert.equal(r, 's1,s2', `${spoil} : liste de cet appareil, comme avant`);
    }
  });

  test('synchro à trois voies : base périmée (version d\'avant lancée entre-temps) refusée, rien ne ressuscite', () => {
    const r = call(`
      const clone = o => JSON.parse(JSON.stringify(o));
      const acc = makeDefaultData(); acc.history = [{ id: 'h1', programme: 'ppl', category: 'push', date: 1795000000000, exercises: [] }];
      const meta = emptySyncMeta('u1'); noteServerProfile(meta, profilePayload(acc));
      const P = d => d.programmes.ppl.exercises.push;
      // Version d'avant : l'iPad ajoute X, l'iPhone le reçoit ; empreinte du compte notée SANS toucher la base
      const srv1 = clone(acc); P(srv1).push({ ...makeExercise('X', 3), id: 'x1' });
      const iphone = clone(srv1); meta.profileHash = syncHash(profilePayload(srv1)); meta.profileCore = profileCoreHash(profilePayload(srv1)); meta.profileAt = 't1';
      const stale = progBaseOf(meta) === null;
      // De retour sur cette version : l'iPhone retire X hors ligne et fait une séance ; l'iPad change un autre réglage
      P(iphone).pop(); iphone.programmes.ppl.timers.pull = 1796000000000;
      const srv2 = clone(srv1); srv2.weeklyGoal = 5;
      applyRemoteProfile(iphone, { doc: profilePayload(srv2), updated_at: 't2' }, meta);
      return { stale, x: P(iphone).some(e => e.id === 'x1'), goal: iphone.weeklyGoal, ph: meta.progBase.ph === meta.profileHash, fresh: progBaseOf(meta) !== null };`);
    sameJSON(r, { stale: true, x: false, goal: 5, ph: true, fresh: true });
  });

  test('synchro à trois voies : un exercice une seule fois par programme (déplacé ici, modifié là-bas)', () => {
    const r = call(`${SETUP}
      const ex = push(iphone).splice(0, 1)[0]; iphone.programmes.ppl.exercises.pull.push(ex);
      push(ipad)[0].sets = 6;
      sync();
      const all = Object.entries(iphone.programmes.ppl.exercises).flatMap(([cat, xs]) => xs.filter(e => e.id === ex.id).map(e => ({ cat, sets: e.sets })));
      return all;`);
    sameJSON(r, [{ cat: 'pull', sets: 6 }], 'à sa nouvelle place, avec la modification de l\'iPad');
  });

  test('synchro : état de synchro non écrit, la base est retirée et l\'erreur remonte', () => {
    const r = call(`
      const meta = emptySyncMeta('u1'); noteServerProfile(meta, profilePayload(makeDefaultData()));
      localStorage.setItem(SYNC_OWNER_KEY, 'u1'); saveSyncMeta(meta);
      const ok = progBaseOf(loadSyncMeta('u1')) !== null;
      const reports = [], realCapture = globalThis.errReportCapture, realSet = localStorage.setItem;
      globalThis.errReportCapture = (e, kind) => reports.push(e.message + ':' + kind);
      // Stockage plein pour l'état complet ; l'état sans sa base passe
      localStorage.setItem = function (k, v) { if (k.startsWith(SYNC_META_PREFIX) && v.includes('"progBase":{')) { const e = new Error('plein'); e.name = 'QuotaExceededError'; throw e; } return realSet.call(this, k, v); };
      let a, b, c;
      try {
        a = saveSyncMeta(meta);
        const written = loadSyncMeta('u1');
        b = written.progBase == null && meta.progBase == null && written.profileHash === meta.profileHash;
        // Plus rien ne passe : false (la synchro s'arrête), base retirée de l'état déjà écrit si possible
        noteServerProfile(meta, profilePayload(makeDefaultData()));
        localStorage.setItem = function (k, v) { if (k.startsWith(SYNC_META_PREFIX)) throw new Error('plein'); return realSet.call(this, k, v); };
        c = saveSyncMeta(meta);
      } finally { localStorage.setItem = realSet; globalThis.errReportCapture = realCapture; }
      return { ok, a, b, c, reports: reports.length, kind: reports[0], stops: /if \\(!saveSyncMeta\\(meta\\)\\) throw new Error\\('storage'\\)/.test(syncNow.toString()) };`);
    sameJSON(r, { ok: true, a: true, b: true, c: false, reports: 2, kind: 'saveSyncMeta: QuotaExceededError:error', stops: true });
  });
}
