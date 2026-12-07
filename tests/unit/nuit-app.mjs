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

  // ── Synchro du compte ──
  const call = (expr) => run(`(() => { ${expr} })()`);
  
  // Audit RSSI du 06/12 (B1, M1, M2) : les programmes sont réunis programme entier par programme entier, Mes programmes
  // n'est réuni qu'au premier lien
  test('synchro : premier lien, le ppl par défaut de l\'appareil ne double pas le ppl du compte (6 exercices, pas 12)', () => {
    const r = call(`
      const d = makeDefaultData(); d.history = [{ id: 'h1', programme: 'u_x', category: 'a', date: 1795000000000, exercises: [] }];
      const acc = makeDefaultData(); acc.programmes.ppl.exercises.push[0].lastWeight = '80';
      const meta = emptySyncMeta('u1');
      applyRemoteProfile(d, { doc: profilePayload(acc), updated_at: 't1' }, meta);
      return { n: d.programmes.ppl.exercises.push.length, acc: acc.programmes.ppl.exercises.push.length, w: d.programmes.ppl.exercises.push[0].lastWeight };`);
    assert.equal(r.n, r.acc, `push : ${r.n} exercices, compte : ${r.acc}`);
    assert.equal(r.w, '80', 'version du compte');
  });

  test('synchro : premier lien, le ppl par défaut intact n\'est pas ajouté à Mes programmes du compte qui ne l\'a pas', () => {
    const r = call(`
      const d = makeDefaultData(); d.userProgrammes.u_new = { name: 'Neuf', sessions: { a: { label: 'A' } }, order: ['a'] };
      d.programmes.u_new = { exercises: { a: [] }, timers: {}, cooldowns: {} }; d.myProgrammes = ['ppl', 'u_new'];
      const acc = { unit: 'kg', activeProgramme: 'u_old', myProgrammes: ['u_old'], userProgrammes: { u_old: { name: 'Vieux', sessions: {} } }, programmes: {} };
      applyRemoteProfile(d, { doc: acc, updated_at: 't1' }, emptySyncMeta('u1'));
      const d2 = makeDefaultData(); d2.history = [{ id: 'h', programme: 'ppl', category: 'push', date: 1795000000000, exercises: [] }];
      applyRemoteProfile(d2, { doc: acc, updated_at: 't1' }, emptySyncMeta('u1'));
      return { mine: d.myProgrammes, used: d2.myProgrammes };`);
    sameJSON(r.mine, ['u_old', 'u_new']);
    sameJSON(r.used, ['u_old', 'ppl'], 'ppl utilisé ici : gardé');
  });

  test('synchro : un exercice supprimé ici ne revient pas quand l\'autre appareil a fait une séance', () => {
    const r = call(`
      const d = makeDefaultData(); d.history = [{ id: 'h1', programme: 'ppl', category: 'pull', date: 1795000000000, exercises: [] }];
      const base = JSON.parse(JSON.stringify(d));
      const meta = emptySyncMeta('u1'); meta.profileHash = syncHash(profilePayload(d)); meta.profileCore = profileCoreHash(profilePayload(d));
      const victim = d.programmes.ppl.exercises.push[0].id;
      d.programmes.ppl.exercises.push.splice(0, 1);
      const rem = JSON.parse(JSON.stringify(base)); rem.programmes.ppl.timers.pull = 1796000000000;
      applyRemoteProfile(d, { doc: profilePayload(rem), updated_at: 't1' }, meta);
      return d.programmes.ppl.exercises.push.some(e => e.id === victim);`);
    assert.equal(r, false);
  });

  test('synchro : un programme retiré de Mes programmes ici ne revient pas', () => {
    const r = call(`
      const d = makeDefaultData(); d.history = [{ id: 'h1', programme: 'ppl', category: 'pull', date: 1795000000000, exercises: [] }];
      d.myProgrammes = ['ppl', 'fb'];
      const base = JSON.parse(JSON.stringify(d));
      const meta = emptySyncMeta('u1'); meta.profileHash = syncHash(profilePayload(d)); meta.profileCore = profileCoreHash(profilePayload(d));
      d.myProgrammes = ['ppl'];
      const rem = JSON.parse(JSON.stringify(base)); rem.weeklyGoal = 5;
      applyRemoteProfile(d, { doc: profilePayload(rem), updated_at: 't1' }, meta);
      return { mine: d.myProgrammes, goal: d.weeklyGoal };`);
    sameJSON(r.mine, ['ppl']);
  });

  test('synchro : premier lien d\'un appareil sans séance, le programme créé dessus est gardé et part sur le compte', () => {
    const r = call(`
      const d = { history: [], unit: 'kg', activeProgramme: 'u_force', myProgrammes: ['u_force'],
        userProgrammes: { u_force: { name: 'Force 5x5', sessions: { a: { label: 'A' } }, order: ['a'] } },
        programmes: { ppl: { exercises: {}, timers: {} }, u_force: { exercises: { a: [{ id: 's', name: 'Squat', sets: 5 }] }, timers: {} } } };
      const meta = { profileHash: null, profileAt: null };
      const remote = { unit: 'kg', activeProgramme: 'ppl', myProgrammes: ['ppl'], userProgrammes: { u_vieux: { name: 'Vieux', sessions: {} } }, programmes: { ppl: { exercises: {}, timers: {} } } };
      applyRemoteProfile(d, { doc: remote, updated_at: 't1' }, meta);
      return { ups: Object.keys(d.userProgrammes).sort(), mine: d.myProgrammes, prog: !!d.programmes.u_force, push: syncHash(profilePayload(d)) !== meta.profileHash };`);
    sameJSON(r.ups, ['u_force', 'u_vieux']);
    assert.ok(r.mine.includes('u_force'), 'toujours dans Mes programmes');
    assert.equal(r.prog, true);
    assert.equal(r.push, true, 'part sur le compte');
  });

  test('synchro : profil de plus de 900 Ko, l\'iPhone inchangé prend l\'objectif changé sur l\'iPad', () => {
    const r = call(`
      const big = 'x'.repeat(60000);
      const plans = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['d_p' + i, { name: 'Plan ' + i, note: big, meals: [] }]));
      const d = { history: [{ id: 'x' }], unit: 'kg', weeklyGoal: 3, dietConsent: { on: true, at: '2026-11-01T00:00:00.000Z' }, dietPlans: plans };
      const sized = profilePayloadForServer(d);
      // Ce que syncNow retient après l'envoi (account.js) : l'empreinte du document allégé
      const meta = { profileHash: syncHash(sized.doc), profileCore: profileCoreHash(sized.doc), profileAt: 't0' };
      const remote = { ...sized.doc, weeklyGoal: 5 };
      applyRemoteProfile(d, { doc: remote, updated_at: 't1' }, meta);
      return { dropped: sized.dietDropped, goal: d.weeklyGoal, plans: Object.keys(d.dietPlans || {}).length };`);
    assert.equal(r.dropped, true, 'plans restés sur l\'iPhone');
    assert.equal(r.goal, 5, 'objectif de l\'iPad repris');
    assert.equal(r.plans, 20, 'plans gardés ici');
  });

  test('synchro : séance masquée sur l\'iPad, une correction hors ligne de l\'iPhone ne la rend pas visible', () => {
    const r = call(`
      const s = { id: 's-jour', date: 1e12, category: 'push', exercises: [{ name: 'DC', sets: [{ weight: '60', reps: '8' }] }] };
      const meta = { pushed: { 's-jour': syncHash(sessionPayload(s)) }, pushedCore: {} };
      const local = { ...s, exercises: [{ name: 'DC', sets: [{ weight: '62.5', reps: '8' }] }] };
      const remote = { ...sessionPayload(s), hidden: true };
      const m = applyRemoteSessions([local], [{ id: 's-jour', data: remote, deleted_at: null, updated_at: 't1' }], meta);
      return { hidden: m.history[0].hidden, w: m.history[0].exercises[0].sets[0].weight, push: planSessionPush(m.history, meta).upserts.map(u => u.data.hidden) };`);
    assert.equal(r.hidden, true);
    assert.equal(r.w, '62.5', 'charge corrigée gardée');
    sameJSON(r.push, [true], 'renvoyée masquée');
  });

  test('synchro : plus de 1000 séances, lecture par pages sans décalage (une séance modifiée entre deux pages)', async () => {
    const r = await run(`(async () => {
      const at = i => '2026-11-01T10:00:' + String(Math.floor(i / 100)).padStart(2, '0') + '.' + String(i % 100).padStart(6, '0') + '+00:00';
      let rows = Array.from({ length: 1005 }, (_, i) => ({ id: 's' + String(i).padStart(4, '0'), data: {}, deleted_at: null, updated_at: at(i) }));
      let pages = 0;
      const saved = sb;
      sb = { from: () => {
        const q = { or: null, off: null };
        const chain = new Proxy({}, { get: (_, m) => {
          if (m === 'then') return (ok, ko) => {
            pages++;
            let list = rows.slice().sort((a, b) => a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.id < b.id ? -1 : 1);
            if (q.or) { const parts = q.or.split('"'), t = parts[1], id = parts[5]; list = list.filter(x => x.updated_at > t || (x.updated_at === t && x.id > id)); }
            if (q.off) list = list.slice(q.off[0], q.off[1] + 1);
            const page = list.slice(0, 1000);
            // Entre la 1re et la 2e page, l'iPhone corrige s0004 : elle passe en fin de liste
            if (pages === 1) rows.find(x => x.id === 's0004').updated_at = '2026-11-02T00:00:00.000000+00:00';
            return Promise.resolve({ data: page, error: null }).then(ok, ko);
          };
          return (...a) => { if (m === 'or') q.or = a[0]; if (m === 'range') q.off = a; return chain; };
        } });
        return chain;
      } };
      try { const got = await pullSessions(null); return { n: new Set(got.map(x => x.id)).size, has4: got.some(x => x.id === 's0004') }; }
      finally { sb = saved; }
    })()`);
    assert.equal(r.n, 1005, 'toutes les séances lues');
    assert.equal(r.has4, true);
  });

  // Forme vérifiée le 07/12/2026 contre le vrai PostgREST de prod (GET en lecture seule, clé publique) : ce filtre passe
  // l'analyse (une virgule ou une parenthèse oubliée rend 400 PGRST100 « failed to parse logic tree »), et sur app_config
  // (seule table lisible sans compte) le même arbre (a > x) ou (a = x et b > y) rend exactement les lignes après le
  // curseur. Valeurs entre guillemets : « + », « : » et « . » des dates n'y sont pas des séparateurs ; un guillemet dans
  // l'identifiant casserait l'arbre, d'où la forme des identifiants ([A-Za-z0-9_-], js/data/store.js).
  test('synchro : filtre de la page suivante, la syntaxe PostgREST vérifiée (ou, et, valeurs entre guillemets)', async () => {
    const r = await run(`(async () => {
      const ors = [];
      let n = 0;
      const saved = sb;
      sb = { from: () => {
        const chain = new Proxy({}, { get: (_, m) => {
          if (m === 'then') return (ok, ko) => {
            n++;
            const page = n === 1 ? Array.from({ length: 1000 }, (_, i) => ({ id: 's' + i, updated_at: '2026-12-07T10:00:00.123456+00:00' })) : [];
            return Promise.resolve({ data: page, error: null }).then(ok, ko);
          };
          return (...a) => { if (m === 'or') ors.push(a[0]); return chain; };
        } });
        return chain;
      } };
      try { await pullSessions(null); return ors; } finally { sb = saved; }
    })()`);
    assert.equal(r.length, 1);
    assert.equal(r[0], 'updated_at.gt."2026-12-07T10:00:00.123456+00:00",and(updated_at.eq."2026-12-07T10:00:00.123456+00:00",id.gt."s999")');
    // Forme d'un arbre PostgREST : opérandes col.op."valeur", séparés par des virgules, and(...) parenthésé
    const V = '[a-z_]+\\.(gt|eq)\\."[^"\\\\]*"';
    assert.match(r[0], new RegExp(`^${V},and\\(${V},${V}\\)$`));
    // Les identifiants de séances gardés sur l'appareil n'ont jamais de guillemet
    assert.match(read('js/data/store.js'), /\^\[A-Za-z0-9_-\]\{1,64\}\$/);
  });

  test('synchro : séance enregistrée pendant une synchro en cours, une nouvelle synchro part à la fin', async () => {
    reset();
    run(`account.user = { id: 'U' }; sb = { from: () => null }; account.syncing = true; syncAgain = false;`);
    assert.equal(await run('syncNow()'), false);
    assert.equal(run('syncAgain'), true, 'demande retenue');
    assert.match(read('js/data/account.js'), /if \(syncAgain\) \{ syncAgain = false; scheduleSync\(0\); \}/);
    run('account.syncing = false; syncAgain = false; account.user = null; sb = null; clearTimeout(syncTimer);');
  });

  test('synchro : compte sans profil, deux appareils en même temps, le second ne l\'écrase pas (création conditionnelle)', async () => {
    reset();
    const r = await run(`(async () => {
      localStorage.clear(); syncHoldUntil = 0;
      localStorage.setItem('mdlf_sync_owner', 'U');
      account.user = { id: 'U', created_at: '2026-01-01T00:00:00Z', identities: [] };
      data.history = [{ id: 'h1', date: 1, category: 'push', exercises: [] }];
      data.userProgrammes = { u_haut_bas: { name: 'Haut / bas', sessions: { h: { label: 'Haut' } }, order: ['h'] } };
      data.programmes.u_haut_bas = { exercises: { h: [] }, timers: {}, cooldowns: {} };
      // L'iPad a créé le profil juste après la lecture « pas de profil » de l'iPhone
      const srv = { prof: null, reads: 0, writes: [] };
      const ipadDoc = { unit: 'kg', userProgrammes: { u_full: { name: 'Full body', sessions: { f: { label: 'F' } }, order: ['f'] } }, programmes: { u_full: { exercises: { f: [] }, timers: {}, cooldowns: {} } } };
      sb = { from: table => {
        const q = { op: 'select', eq: {} };
        const chain = new Proxy({}, { get: (_, m) => {
          if (m === 'then') return (ok, ko) => Promise.resolve((() => {
            if (table === 'sessions') return { data: q.op === 'select' ? [] : null, error: null };
            if (table !== 'profiles') return { data: null, error: null };
            if (q.op === 'select') { srv.reads++; const p = srv.prof; if (srv.reads === 1) srv.prof = { doc: ipadDoc, updated_at: 't-ipad' }; return { data: srv.reads === 1 ? null : p && JSON.parse(JSON.stringify(p)), error: null }; }
            if (q.op === 'insert') { srv.writes.push('insert'); if (srv.prof) return { data: null, error: { code: '23505', message: 'duplicate key' } }; srv.prof = { doc: q.patch.doc, updated_at: 't-new' }; return { data: { updated_at: 't-new' }, error: null }; }
            if (q.op === 'upsert') { srv.writes.push('upsert'); srv.prof = { doc: q.patch.doc, updated_at: 't-up' }; return { data: { updated_at: 't-up' }, error: null }; }
            if (q.op === 'update') { srv.writes.push('update'); if (!srv.prof || srv.prof.updated_at !== q.eq.updated_at) return { data: [], error: null }; srv.prof = { doc: q.patch.doc, updated_at: 't-2' }; return { data: [{ updated_at: 't-2' }], error: null }; }
          })()).then(ok, ko);
          return (...a) => { if (['insert', 'upsert', 'update'].includes(m)) { q.op = m; q.patch = a[0]; } if (m === 'eq') q.eq[a[0]] = a[1]; return chain; };
        } });
        return chain;
      } };
      try {
        await syncNow();
        return { writes: srv.writes, server: Object.keys(srv.prof.doc.userProgrammes || {}).sort(), local: Object.keys(data.userProgrammes).sort() };
      } finally { sb = null; account.user = null; }
    })()`);
    assert.ok(!r.writes.includes('upsert'), `aucune écriture non conditionnée (${r.writes})`);
    sameJSON(r.server, ['u_full', 'u_haut_bas'], 'les deux programmes sur le compte');
    sameJSON(r.local, ['u_full', 'u_haut_bas']);
  });

  test('import puis « Annuler » : l\'état de synchro d\'avant revient (corrections et suppressions pas encore envoyées)', () => {
    reset();
    run(`localStorage.setItem('mdlf_sync_U', JSON.stringify({ userId: 'U', cursor: 'c', pushed: { 's-a': 'h8', 's-b': 'hb' } }));
      data.history = [{ id: 's-a', date: 2, programme: 'ppl', category: 'push', exercises: [{ name: 'DC', sets: [{ weight: '60', reps: '12' }] }] }];`);
    const r = run(`importText(JSON.stringify({ activeProgramme: 'ppl', programmes: {}, history: [] }))`);
    assert.equal(r.ok, true);
    assert.equal(run(`localStorage.getItem('mdlf_sync_U')`), null, 'import : état oublié');
    run(`undoImport(${j(r.previous)})`);
    assert.ok(run(`localStorage.getItem('mdlf_sync_U')`), 'Annuler : état de synchro remis');
    assert.equal(JSON.parse(run(`localStorage.getItem('mdlf_sync_U')`)).pushed['s-b'], 'hb', 'la suppression de s-b partira');
    run('syncHoldUntil = 0; clearTimeout(syncTimer);');
  });

  test('aliment perso retiré puis remis (Annuler) : plus effacé par l\'autre appareil', () => {
    const r = call(`
      const per = { k: 100, p: 10, c: 5, f: 2 };
      const skyr = { id: 'f_skyr01', name: 'Skyr maison', fam: 'l', per };
      const iphone = { history: [{ id: 'x' }], dietConsent: { on: true, at: '2026-11-01T00:00:00.000Z' }, dietFoods: [skyr] };
      const undo = dietRemoveFood(iphone, 'f_skyr01');
      // Le retrait est parti, l'iPad l'a reçu : son compte porte dietFoodsGone = [f_skyr01]
      const account = { dietConsent: { on: true, at: '2026-11-01T00:00:00.000Z' }, dietFoods: [], dietFoodsGone: ['f_skyr01'], dietSyncV: DIET_SYNC_V };
      dietRestoreFood(iphone, undo);
      const d = JSON.parse(JSON.stringify(iphone));
      mergeDietProfile(d, Object.fromEntries(SYNC_DIET_ALL_KEYS.map(k => [k, iphone[k]])), account, false, null);
      return (d.dietFoods || []).map(f => f.name);`);
    sameJSON(r, ['Skyr maison']);
  });
}
