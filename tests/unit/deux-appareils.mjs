// ═══════════════════════════════════════════════════════════
//  Scripts bugs T03 (docs/SCRIPTS_BUGS.md, SB-042, SB-056, SB-057) : deux appareils du même compte et un serveur,
//  des suites d'opérations tirées au hasard, sur le VRAI code de synchro (syncNow de js/data/account.js,
//  js/data/sync.js, js/data/sync-programmes.js, js/data/store.js) chargé dans un contexte par appareil.
//
//  Opérations : séance faite, corrigée, supprimée, remise ; exercice ajouté, modifié, supprimé ; programme créé,
//  renommé, supprimé (archivé) ; séance type ajoutée ou supprimée ; objectif de la semaine ; hors ligne ; réponse
//  perdue (le serveur a écrit, l'appareil croit à un échec) ; horloge de l'appareil décalée ; relance de l'app ;
//  synchros dans un ordre au hasard, parfois deux en même temps.
//
//  Ce qui doit tenir à la fin (tout le monde en ligne, quelques synchros) :
//  - les deux appareils et le serveur ont le même historique et le même profil (convergence) ;
//  - rien de supprimé ne revient, sauf modifié ailleurs sans le savoir (règle de js/data/sync.js : rien de perdu) ;
//  - rien d'ajouté ne se perd, la dernière correction d'une séance ou d'un exercice reste ;
//  - aucun doublon (séance, exercice, programme) ;
//  - une synchro de plus n'écrit plus rien (aucun envoi du profil en boucle) ;
//  - un appareil qui change de compte n'envoie rien de l'ancien compte au nouveau, et inversement.
//
//  « Vu » : un appareil connaît une opération faite ailleurs si l'autre l'a envoyée (synchro réussie après elle) et
//  que lui a synchronisé après. Les règles « rien ne revient » et « la dernière correction reste » ne s'appliquent
//  qu'aux opérations faites en connaissance de cause ; deux gestes faits sans se voir ont leur règle de conflit à
//  eux (le dernier envoi gagne, une suppression ne gagne jamais sur une correction), vérifiée par la convergence.
// ═══════════════════════════════════════════════════════════
import vm from 'node:vm';
import { FakeServer } from './faux-serveur.mjs';
import { forAll } from './proprietes.mjs';
import { BUGS_CONNUS } from './bugs-synchro.mjs';

const DAY = 86_400_000;

// Boîte à outils posée dans chaque appareil : les gestes de l'app tels que les font ses écrans (summary.js,
// history.js, trash.js, programme.js, custom-session.js, programme-editor.js), sans le DOM
const KIT = `
  globalThis.__kit = {
    state() {
      const meta = account.user ? loadSyncMeta(account.user.id) : null;
      return {
        history: (data.history || []).map(h => h.id),
        trash: (data.trash || []).map(t => t.entry.id),
        ex: Object.fromEntries(Object.entries(data.programmes.ppl.exercises).map(([c, l]) => [c, l.map(e => e.id)])),
        ups: Object.fromEntries(Object.entries(data.userProgrammes || {}).map(([id, up]) => [id, { archived: !!up.archived, sessions: Object.keys(up.sessions || {}) }])),
        user: account.user?.id || null,
        pushed: meta ? meta.pushed : {},
      };
    },
    addSession(cat, w) {
      const p = 'ppl', list = data.programmes[p].exercises[cat] || [];
      const entry = { id: uid(), programme: p, category: cat, date: Date.now() - 3600000, duration: 3600000,
        exercises: list.slice(0, 2).map(e => ({ exId: e.id, name: e.name, sets: [{ weight: String(w), reps: '8', done: true }] })) };
      if (!entry.exercises.length) entry.exercises.push({ name: 'Pompes', sets: [{ weight: String(w), reps: '8', done: true }] });
      entry.records = sessionRecords(entry, data.history);
      data.programmes[p].timers[cat] = entryEnd(entry);
      data.history.unshift(entry);
      recomputePRFromHistory();
      save(true);
      return entry.id;
    },
    editSession(id, marker) {
      const h = data.history.find(x => x.id === id);
      if (!h) return false;
      if (!h.exercises?.[0]?.sets?.[0]) h.exercises = [{ name: 'Pompes', sets: [{ weight: '', reps: '8', done: true }] }, ...(h.exercises || [])];
      h.exercises[0].sets[0].weight = String(marker);
      renoteRecords(h); syncTimersFromHistory(); recomputePRFromHistory(); save(true);
      return true;
    },
    deleteSession(id) {
      const removed = moveToTrash(id);
      if (!removed) return false;
      releaseTimer(removed); renoteRecords(removed); syncTimersFromHistory(); recomputePRFromHistory(); save(true);
      return true;
    },
    restoreSession(id) {
      if (!restoreFromTrash(id)) return false;
      syncTimersFromHistory(); recomputePRFromHistory(); save(true);
      return true;
    },
    addExercise(cat, name) {
      const ex = makeExercise(name, 3);
      data.programmes.ppl.exercises[cat].push(ex); save(true);
      return ex.id;
    },
    editExercise(cat, id, rest) {
      const ex = data.programmes.ppl.exercises[cat].find(e => e.id === id);
      if (!ex) return false;
      ex.rest = rest; save(true);
      return true;
    },
    deleteExercise(cat, id) {
      const list = data.programmes.ppl.exercises[cat], i = list.findIndex(e => e.id === id);
      if (i < 0) return false;
      list.splice(i, 1); save(true);
      return true;
    },
    moveExercise(cat, from, to) {
      const list = data.programmes.ppl.exercises[cat];
      if (!list[from] || to >= list.length) return false;
      moveItem(list, from, to); save(true);
      return true;
    },
    createProgramme(name) {
      const id = 'u_' + uid(), sid = newSessionId();
      data.userProgrammes[id] = { name, sessions: { [sid]: { label: 'Haut', icon: '', desc: '', color: '#FF9500' } }, archived: false };
      data.programmes[id] = { exercises: { [sid]: [makeExercise('Tractions', 3)] }, timers: { [sid]: null }, cooldowns: { [sid]: 72 } };
      addMyProgramme(id); save(true);
      return id;
    },
    renameProgramme(id, name) { const up = data.userProgrammes[id]; if (!up) return false; up.name = name; save(true); return true; },
    archiveProgramme(id) {
      const up = data.userProgrammes[id];
      if (!up || up.archived) return false;
      up.archived = true; data.myProgrammes = (data.myProgrammes || []).filter(x => x !== id); save(true);
      return true;
    },
    addSessionType(pid, label) {
      const store = userSessions(pid);
      if (!store) return null;
      const id = newSessionId();
      store[id] = { label, icon: '', desc: '', color: '#34C759' };
      const pd = data.programmes[pid] ||= { exercises: {}, timers: {}, cooldowns: {} };
      pd.exercises ||= {}; pd.timers ||= {}; pd.cooldowns ||= {};
      pd.exercises[id] = []; pd.timers[id] = null; pd.cooldowns[id] = 72;
      save(true);
      return id;
    },
    deleteSessionType(pid, id) {
      const store = userSessions(pid);
      if (!store?.[id]) return false;
      delete store[id];
      const pd = data.programmes[pid];
      if (pd) { delete pd.exercises?.[id]; delete pd.timers?.[id]; delete pd.cooldowns?.[id]; }
      data.history = (data.history || []).filter(h => !(h.category === id && h.programme === pid));
      save(true);
      return true;
    },
    setGoal(n) { data.weeklyGoal = n; save(true); return true; },
    // Muscles choisis pour un nom d'exercice (Progrès › Muscles) ; muscle null : « Rétablir »
    setMuscles(name, muscle) {
      if (muscle) setDeclaredMuscles(name, { primary: [muscle], secondary: [] }); else resetChosenMuscles({ name });
      save(true);
      return true;
    },
    muscles(name) { return declaredMuscles(name)?.[0] ?? null; },
    relaunch() { data = loadData(); return true; },
    // Ce que l'appareil a, sous la forme qui part sur le serveur (comparaison entre appareils et avec le serveur)
    snapshot() {
      const sessions = Object.fromEntries((data.history || []).map(h => [h.id, syncHash(sessionPayload(h))]));
      return { sessions, profile: syncHash(profilePayloadForServer(data).doc), ids: (data.history || []).map(h => h.id),
        doc: JSON.parse(JSON.stringify(profilePayloadForServer(data).doc)),
        history: JSON.parse(JSON.stringify(data.history || [])) };
    },
  };
`;

// Le harnais (appareils, scénario, règles), repris par version-avant.mjs (T05 : un appareil sur la version publiée avant)
export function deuxAppareils({ assert, appContext }) {
  // Un appareil : contexte de l'app à lui (stockage, minuteries jamais lancées, horloge décalable, hasard à graine).
  // version : { scripts, root } d'une autre version de l'app (appContext), celle-ci par défaut
  function device(name, world, server, r, version = {}) {
    const st = { offline: false, lose: 0, skew: 0, syncs: [] };
    const c = appContext({ setTimeout: () => 0, clearTimeout: () => {}, navigator: { onLine: true } }, version);
    const vmEval = code => vm.runInContext(code, c);
    const run = vmEval;
    c.__now = () => world.now + st.skew;
    c.__random = () => r.next();
    const parse = vmEval('JSON.parse');
    c.__sb = server.client({
      name,
      user: () => vmEval('account.user?.id ?? null'),
      offline: () => st.offline,
      // SB-439 (bug connu) : réponse perdue seulement sur les séances tant que celle du profil n'est pas corrigée
      lose: table => st.lose > 0 && !(BUGS_CONNUS.reponsePerdueProfil && table === 'profiles') && r.bool(st.lose),
      parse: s => parse(s),
    });
    vmEval(`
      Math.random = __random;
      (() => { const D = Date; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(__now()); } static now() { return __now(); } }; })();
      data = freshData(); dataBroken = false; save(true);
      sb = __sb;
    `);
    vmEval(KIT);
    const kit = (fn, ...args) => vmEval(`__kit.${fn}(...${JSON.stringify(args)})`);
    return {
      name, st, run, kit, c,
      login(user) { vmEval(`localStorage.setItem(SYNC_OWNER_KEY, ${JSON.stringify(user)}); account.user = { id: ${JSON.stringify(user)}, identities: [], created_at: '2026-11-01T00:00:00Z' };`); },
      async sync(step) {
        const ok = await vmEval('syncNow()');
        if (ok) st.syncs.push(step);
        return ok;
      },
      state: () => kit('state'),
      snapshot: () => kit('snapshot'),
    };
  }

  // Journal des opérations : { step, dev, kind, id, marker? } ; seen(dev, e, at) : dev connaissait e à l'étape at
  function seenBy(devs, ev, by, at) {
    if (ev.dev === by) return true;
    const from = devs[ev.dev].st.syncs.find(s => s >= ev.step);   // premier envoi réussi après l'opération
    if (from == null) return false;
    return devs[by].st.syncs.some(s => s > from && s <= at);
  }

  // versions : { A: { scripts, root }, B: … } pour mettre un appareil sur une autre version de l'app (T05) ;
  // before(devs) : appelé après le premier lien des deux appareils (données propres à un test)
  async function scenario(r, { steps, offline = 0.15, lose = 0.1, skew = true, concurrent = true, versions = {}, before = null }) {
    // Bugs connus pas encore corrigés (bugs-synchro.mjs) : leurs quatre situations précises ne sont pas provoquées
    if (BUGS_CONNUS.reponsePerdue) lose = 0;                       // SB-437 : réponse perdue après l'écriture
    if (BUGS_CONNUS.appareilVide && !before) {                     // SB-435 : appareil relié sans séance ni programme
      before = async devs => { for (const d of Object.values(devs)) { d.kit('createProgramme', `Base ${d.name}`); await d.sync(0); } };
    }
    const world = { now: Date.UTC(2026, 11, 1, 8) };
    const server = new FakeServer(world.now);
    const devs = { A: device('A', world, server, r, versions.A), B: device('B', world, server, r, versions.B) };
    const log = [];
    let step = 0;
    const note = (dev, kind, id, extra = {}) => log.push({ step, dev, kind, id, ...extra });
    const tick = () => { step++; world.now += r.int(1, 180) * 60_000; server.now = world.now; };

    // Avant le compte : deux séances sur A ; B vierge. Premier lien de A puis de B
    for (const cat of ['push', 'pull']) { tick(); note('A', 'session-add', devs.A.kit('addSession', cat, 40)); }
    devs.A.login('U1'); devs.B.login('U1');
    tick(); assert.equal(await devs.A.sync(step), true, 'premier lien de A');
    tick(); assert.equal(await devs.B.sync(step), true, 'premier lien de B');
    if (before) { await before(devs); tick(); }

    // Mise au point : DBG_ID=<id> suit une séance ou un exercice à chaque étape
    const dbg = (op, name) => {
      const id = process.env.DBG_ID, row = server.sessions.get('U1/' + id);
      const at = d => { const st = d.state(); return `${st.history.includes(id) ? 'H' : st.trash.includes(id) ? 'T' : Object.values(st.ex).flat().includes(id) ? 'E' : '-'}${st.pushed[id] ? '(' + st.pushed[id] + ')' : ''}`; };
      console.log(`${step} ${name}:${op} A=${at(devs.A)} B=${at(devs.B)} serveur=${row ? (row.deleted_at ? 'supprimée' : 'vivante') + ' ' + row.updated_at : '-'}`);
    };
    const doSync = async n => { const ok = await devs[n].sync(step); note(n, 'sync', ok ? 'ok' : 'échec'); };
    const names = { n: 0 };
    for (let i = 0; i < steps; i++) {
      tick();
      const name = r.pick(['A', 'B']), dev = devs[name], s = dev.state();
      const op = r.weighted([[10, 'sync'], [3, 'sync2'], [6, 'session-add'], [5, 'session-edit'], [4, 'session-del'], [2, 'session-restore'],
        [4, 'ex-add'], [4, 'ex-edit'], [3, 'ex-del'], [1, 'ex-move'], [2, 'prog-create'], [2, 'prog-rename'], [1, 'prog-archive'],
        [1, 'st-add'], [1, 'st-del'], [2, 'goal'], [4, 'muscles'], [3, 'net'], [1, 'clock'], [1, 'relaunch']]);
      const cat = r.pick(['push', 'pull', 'legs']);
      const marker = 100 + step;   // charge ≤ MAX_LOAD_KG (une série plus lourde est écartée par sanitizeData)
      switch (op) {
        case 'sync': await doSync(name); break;
        case 'sync2': {
          // Les deux appareils en même temps : lectures et écritures entrelacées (mise à jour conditionnelle du profil)
          if (!concurrent) { await doSync(name); break; }
          await Promise.all([doSync('A'), doSync('B')]);
          break;
        }
        case 'session-add': note(name, 'session-add', dev.kit('addSession', cat, r.int(20, 120))); break;
        case 'session-edit': if (s.history.length) {
          // Contenu d'avant la correction, sans records (SB-438, bugs-synchro.mjs)
          const id = r.pick(s.history), prev = dev.run(`(h => h ? sessionCoreHash(sessionPayload(h)) : null)(data.history.find(x => x.id === ${JSON.stringify(id)}))`);
          dev.kit('editSession', id, marker); note(name, 'session-edit', id, { marker, prev });
        } break;
        case 'session-del': if (s.history.length) {
          // Empreinte sans records connue de l'appareil qui supprime (SB-434, bugs-synchro.mjs)
          const id = r.pick(s.history), core = dev.run(`knownCore(loadSyncMeta(account.user.id), ${JSON.stringify(id)})`);
          dev.kit('deleteSession', id); note(name, 'session-del', id, { core });
        } break;
        case 'session-restore': if (s.trash.length) { const id = r.pick(s.trash); if (dev.kit('restoreSession', id)) { note(name, 'session-edit', id); note(name, 'session-restore', id); } } break;
        case 'ex-add': { const n = `Exo ${++names.n}`; note(name, 'ex-add', dev.kit('addExercise', cat, n), { cat, n }); break; }
        case 'ex-edit': if (s.ex[cat].length) { const id = r.pick(s.ex[cat]); const rest = 10 + step % 590; dev.kit('editExercise', cat, id, rest); note(name, 'ex-edit', id, { cat, marker: rest }); } break;
        case 'ex-del': if (s.ex[cat].length) { const id = r.pick(s.ex[cat]); dev.kit('deleteExercise', cat, id); note(name, 'ex-del', id, { cat }); } break;
        case 'ex-move': if (s.ex[cat].length > 1) { const from = r.int(0, s.ex[cat].length - 1); const id = s.ex[cat][from]; dev.kit('moveExercise', cat, from, r.int(0, s.ex[cat].length - 1)); note(name, 'ex-move', id, { cat }); } break;
        case 'prog-create': note(name, 'prog-add', dev.kit('createProgramme', `Prog ${++names.n}`)); break;
        case 'prog-rename': { const ids = Object.keys(s.ups); if (ids.length) { const id = r.pick(ids); dev.kit('renameProgramme', id, `Nom ${marker}`); note(name, 'prog-edit', id, { marker: `Nom ${marker}` }); } break; }
        case 'prog-archive': { const ids = Object.keys(s.ups).filter(id => !s.ups[id].archived); if (ids.length) { const id = r.pick(ids); dev.kit('archiveProgramme', id); note(name, 'prog-archive', id); } break; }
        case 'st-add': { const ids = Object.keys(s.ups); if (ids.length) { const pid = r.pick(ids); const sid = dev.kit('addSessionType', pid, `Séance ${marker}`); if (sid) note(name, 'st-add', sid, { pid }); } break; }
        case 'st-del': { const ids = Object.keys(s.ups).filter(id => s.ups[id].sessions.length > 1); if (ids.length) { const pid = r.pick(ids); const sid = r.pick(s.ups[pid].sessions); dev.kit('deleteSessionType', pid, sid); note(name, 'st-del', sid, { pid }); } break; }
        case 'goal': { const n = r.int(1, 7); dev.kit('setGoal', n); note(name, 'goal', 'weeklyGoal', { marker: n }); break; }
        case 'muscles': {
          const exName = r.pick(['Curl marteau', 'Dips', 'Oiseau']), m = r.pick([null, 'chest', 'triceps', 'forearms', 'rear_delts']);
          dev.kit('setMuscles', exName, m); note(name, 'muscles', exName, { marker: dev.kit('muscles', exName) });   // choix de la bibliothèque : effacé
          break;
        }
        case 'net':
          dev.st.offline = r.bool(offline * 3); dev.st.lose = r.bool(0.3) ? lose * 3 : 0;
          note(name, 'net', dev.st.offline ? 'hors-ligne' : dev.st.lose ? 'pertes' : 'en-ligne');
          break;
        case 'clock': if (skew) { dev.st.skew = r.pick([0, 60_000, -60_000, 3_600_000, -3_600_000, 2 * DAY, -2 * DAY, -30 * DAY]); note(name, 'clock', dev.st.skew / 60_000 + 'min'); } break;
        case 'relaunch': dev.kit('relaunch'); note(name, 'relaunch', ''); break;
      }
      if (process.env.DBG_ID) dbg(op, name);
    }

    // Fin : tout le monde en ligne, synchros jusqu'au calme
    for (const d of Object.values(devs)) { d.st.offline = false; d.st.lose = 0; }
    for (let round = 0; round < 3; round++) for (const n of ['A', 'B']) { tick(); assert.equal(await devs[n].sync(step), true, `synchro finale de ${n}`); if (process.env.DBG_ID) dbg('fin', n); }
    return { devs, server, log, step, tick: () => { tick(); return step; } };
  }

  // Les règles, sur l'état final
  // rules : sortes d'opérations dont la règle est vérifiée (toutes par défaut) ; commonProfile : profils comparés sur les
  // clés que les deux appareils envoient (deux versions de l'app, T05)
  async function check({ devs, server, log, tick }, { rules = null, commonProfile = false } = {}) {
    const sa = devs.A.snapshot(), sb = devs.B.snapshot();
    const trace = () => `\njournal : ${log.map(e => `${e.step}:${e.dev}:${e.kind}:${e.id}${e.marker != null ? '=' + e.marker : ''}`).join(' ')}`;
    // Convergence : mêmes séances, même profil, et c'est ce que le serveur a
    assert.deepEqual(Object.keys(sa.sessions).sort(), Object.keys(sb.sessions).sort(), `mêmes séances sur A et B${trace()}`);
    // Contenu saisi identique partout (A, B, serveur) ; les champs dérivés (records, nom affiché) restent propres à chaque
    // appareil et ne partent qu'avec un changement de contenu (décision du 08/12, SB-438). Calculé ici, pareil pour deux
    // versions de l'app (T05)
    const stable = v => Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v ?? null);
    const content = h => { const rest = { ...(h || {}) }; for (const k of ['records', 'label', 'bodyKg']) delete rest[k]; return stable(rest); };
    const ca = new Map(sa.history.map(h => [h.id, content(h)])), cb = new Map(sb.history.map(h => [h.id, content(h)]));
    const live = server.liveSessions('U1');
    for (const id of Object.keys(sa.sessions)) {
      assert.equal(ca.get(id), cb.get(id), `séance ${id} identique sur A et B${trace()}`);
      assert.equal(content({ ...live[id], id }), ca.get(id), `séance ${id} identique sur le serveur${trace()}`);
    }
    assert.deepEqual(Object.keys(live).sort(), Object.keys(sa.sessions).sort(), `le serveur a les mêmes séances${trace()}`);
    if (commonProfile) {
      // Clés triées (comme syncHash) : l'ordre des clés d'un objet n'a pas de sens (jsonb le change)
      const stable = v => Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v ?? null);
      // Champs dérivés des exercices (PROG_DERIVED, js/data/sync-programmes.js : dernière charge, record, 1RM) : recalculés
      // par chaque appareil avec SON code ; une version d'avant peut les calculer autrement (départage de deux séances à
      // la même date, SB-453, nuit du 09/12). Comparés entre deux appareils de cette version (T03), pas entre deux versions
      const DERIVED = ['lastWeight', 'lastReps', 'pr', 'est1RM'];
      const strip = d => JSON.parse(JSON.stringify(d, (k, v) => (DERIVED.includes(k) ? undefined : v)));
      sa.doc = strip(sa.doc); sb.doc = strip(sb.doc);
      const keys = Object.keys(sa.doc).filter(k => k in sb.doc), pick = d => stable(keys.map(k => [k, d[k]]));
      const diff = keys.filter(k => stable(sa.doc[k]) !== stable(sb.doc[k]));
      assert.equal(pick(sa.doc), pick(sb.doc), `même profil sur A et B (clés communes ; différentes : ${diff.map(k => `${k} A=${JSON.stringify(sa.doc[k]).slice(0, 300)} B=${JSON.stringify(sb.doc[k]).slice(0, 300)}`).join(' ; ')})${trace()}`);
    } else assert.equal(sa.profile, sb.profile, `même profil sur A et B${trace()}\nA ${JSON.stringify(sa.doc)}\nB ${JSON.stringify(sb.doc)}`);
    // Aucun doublon
    assert.equal(new Set(sa.ids).size, sa.ids.length, 'aucune séance en double');
    for (const d of [sa, sb]) {
      for (const [cat, list] of Object.entries(d.doc.programmes?.ppl?.exercises || {})) {
        const ids = list.map(e => e.id);
        assert.equal(new Set(ids).size, ids.length, `aucun exercice en double dans ${cat}${trace()}`);
        const names = list.map(e => e.name).filter(n => /^Exo \d+$/.test(n));
        assert.equal(new Set(names).size, names.length, `aucun exercice ajouté en double dans ${cat}${trace()}`);
      }
    }
    const final = { sessions: new Map(sa.history.map(h => [h.id, h])), doc: sa.doc };
    const exAt = id => { for (const [cat, list] of Object.entries(final.doc.programmes?.ppl?.exercises || {})) { const e = list.find(x => x.id === id); if (e) return { cat, e }; } return null; };
    const on = (kinds, id) => log.filter(e => kinds.includes(e.kind) && e.id === id);
    for (const ev of log) {
      if (rules && !rules.includes(ev.kind)) continue;
      const later = kinds => on(kinds, ev.id).filter(e => e.step > ev.step);
      const othersSeen = kinds => on(kinds, ev.id).filter(e => e.step < ev.step && e.dev !== ev.dev).every(e => seenBy(devs, e, ev.dev, ev.step));
      const where = `(${ev.kind} ${ev.id} par ${ev.dev} à l'étape ${ev.step})${trace()}`;
      switch (ev.kind) {
        case 'session-add':
          if (!on(['session-del'], ev.id).length) assert.ok(final.sessions.has(ev.id), `séance ajoutée perdue ${where}`);
          break;
        case 'session-del':
          if (!later(['session-edit', 'session-add']).length && othersSeen(['session-edit', 'session-add'])) {
            // SB-434 (bug connu) : revenue à l'identique, seuls ses records renotés par l'autre appareil
            if (BUGS_CONNUS.recordsResurrection && final.sessions.has(ev.id) && ev.core != null
              && devs.A.run(`sessionCoreHash(sessionPayload(data.history.find(h => h.id === ${JSON.stringify(ev.id)})))`) === ev.core) break;
            assert.ok(!final.sessions.has(ev.id), `séance supprimée revenue ${where}`);
          }
          break;
        case 'session-edit':
          if (ev.marker != null && !later(['session-edit', 'session-del']).length && othersSeen(['session-edit', 'session-del'])) {
            // SB-438 (bug connu) : revenue exactement au contenu d'avant la correction (records renotés d'une copie périmée)
            if (BUGS_CONNUS.recordsEcrasent && final.sessions.has(ev.id) && ev.prev != null
              && devs.A.run(`sessionCoreHash(sessionPayload(data.history.find(h => h.id === ${JSON.stringify(ev.id)})))`) === ev.prev) break;
            assert.equal(final.sessions.get(ev.id)?.exercises?.[0]?.sets?.[0]?.weight, String(ev.marker), `correction perdue ${where}`);
          }
          break;
        case 'session-restore':
          // Restaurée ici, rien supprimé ensuite, toute suppression d'ailleurs connue ici : elle reste (SB-461, réponse
          // perdue de sa propre suppression)
          if (!later(['session-del']).length && othersSeen(['session-del']))
            assert.ok(final.sessions.has(ev.id), `séance restaurée supprimée de nouveau ${where}`);
          break;
        case 'ex-add':
          if (!on(['ex-del'], ev.id).length) assert.ok(exAt(ev.id), `exercice ajouté perdu ${where}`);
          break;
        case 'ex-del':
          if (!later(['ex-edit', 'ex-move']).length && othersSeen(['ex-edit', 'ex-move']))
            assert.ok(!exAt(ev.id), `exercice supprimé revenu ${where}`);
          break;
        case 'ex-edit':
          if (!later(['ex-edit', 'ex-del']).length && othersSeen(['ex-edit', 'ex-move']) && exAt(ev.id))
            assert.equal(exAt(ev.id).e.rest, ev.marker, `réglage d'exercice perdu ${where}`);
          break;
        case 'prog-add':
          assert.ok(final.doc.userProgrammes?.[ev.id], `programme créé perdu ${where}`);
          break;
        case 'prog-archive':
          if (!later(['prog-edit']).length && othersSeen(['prog-edit']))
            assert.equal(final.doc.userProgrammes?.[ev.id]?.archived, true, `programme supprimé revenu ${where}`);
          break;
        case 'prog-edit':
          if (!later(['prog-edit', 'prog-archive']).length && othersSeen(['prog-edit', 'prog-archive']))
            assert.equal(final.doc.userProgrammes?.[ev.id]?.name, ev.marker, `nouveau nom perdu ${where}`);
          break;
        case 'st-add': {
          const pid = ev.pid;
          if (!on(['st-del'], ev.id).length && final.doc.userProgrammes?.[pid])
            assert.ok(final.doc.userProgrammes[pid].sessions?.[ev.id], `séance type ajoutée perdue ${where}`);
          break;
        }
        case 'st-del':
          if (!later(['st-add']).length && othersSeen(['st-add']))
            assert.ok(!final.doc.userProgrammes?.[ev.pid]?.sessions?.[ev.id], `séance type supprimée revenue ${where}`);
          break;
        case 'muscles':
          // Choix ou « Rétablir » fait en connaissance des autres : il reste (SB-462)
          if (!later(['muscles']).length && othersSeen(['muscles']))
            for (const d of ['A', 'B']) assert.equal(devs[d].kit('muscles', ev.id), ev.marker, `muscles de ${ev.id} perdus sur ${d} ${where}`);
          break;
        case 'goal':
          if (BUGS_CONNUS.reglagesSansBase) break;   // SB-436 (bug connu) : réglage annulé par l'autre appareil
          if (!later(['goal']).length && othersSeen(['goal'])) assert.equal(final.doc.weeklyGoal, ev.marker, `objectif perdu ${where}`);
          break;
      }
    }
    // Plus rien à écrire : une synchro de plus sur chaque appareil ne touche pas le serveur
    const before = server.writes.length;
    for (const n of ['A', 'B', 'A']) assert.equal(await devs[n].sync(tick()), true);
    assert.deepEqual(server.writes.slice(before), [], `envoi en boucle après convergence${trace()}`);
    // Relance à froid de chaque appareil (données relues du stockage, rien en mémoire) puis synchro : toujours rien
    // (audit du 08/12, majeur 1 : l'accusé de réception du profil le renvoyait à chaque lancement)
    for (const n of ['A', 'B']) { devs[n].kit('relaunch'); assert.equal(await devs[n].sync(tick()), true); }
    for (const n of ['A', 'B']) { devs[n].kit('relaunch'); assert.equal(await devs[n].sync(tick()), true); }
    assert.deepEqual(server.writes.slice(before), [], `envoi après une relance à froid${trace()}`);
  }

  return { device, scenario, check };
}

export default function ({ test, assert, sameJSON, appContext }) {
  const { scenario, check } = deuxAppareils({ assert, appContext });
  const avoided = Object.entries(BUGS_CONNUS).filter(([, on]) => on).map(([k]) => k);
  if (avoided.length) {
    test('scripts bugs T03 : situations des bugs connus pas encore corrigés, évitées par les tests ci-dessous', () => {
      console.log(`  (T03 : évitées tant que la correction n'est pas fusionnée : ${avoided.join(', ')} ; bugs-synchro.mjs)`);
    });
  }

  test('scripts bugs T03 : deux appareils, opérations et synchros au hasard, convergence sans perte ni résurrection (SB-042, SB-056, SB-057)', async () => {
    await forAll(25, async r => check(await scenario(r, { steps: r.int(20, 60) })));
  });

  test('scripts bugs T03 : réseau très instable (réponses perdues, hors ligne), deux synchros en même temps', async () => {
    await forAll(10, async r => check(await scenario(r, { steps: r.int(30, 60), offline: 0.3, lose: 0.3 })));
  });

  // Changement de compte sur B (« Les retirer de cet iPhone », keepOnlyDeviceSettings de js/features/account-ui.js) :
  // rien de U1 ne part chez U2, et B n'écrit plus rien chez U1
  test('scripts bugs T03 : changement de compte, aucun mélange entre deux comptes', async () => {
    await forAll(10, async r => {
      const sc = await scenario(r, { steps: r.int(10, 30) });
      const { devs, server } = sc;
      const u1Sessions = new Set(Object.keys(server.liveSessions('U1')));
      const from = server.writes.length;
      // B passe à U2 : même chemin que finishSignIn (état de synchro oublié, appareil rattaché au nouveau compte) après
      // que l'écran a retiré les séances de l'autre compte
      devs.B.run(`clearSyncMetas();
        const keep = {}; for (const k of SYNC_LOCAL_ONLY) if (k !== 'history' && k !== 'trash' && data[k] !== undefined) keep[k] = data[k];
        data = Object.assign(freshData(), keep); save(true);`);
      devs.B.login('U2');
      for (let i = 0; i < 6; i++) {
        const step = sc.tick();
        if (r.bool()) devs.B.kit('addSession', r.pick(['push', 'pull', 'legs']), 50);
        if (r.bool()) devs.A.kit('addSession', r.pick(['push', 'pull', 'legs']), 60);
        await devs[r.pick(['A', 'B'])].sync(step);
      }
      await devs.A.sync(sc.tick()); await devs.B.sync(sc.tick());
      const u2 = Object.keys(server.liveSessions('U2'));
      assert.ok(u2.every(id => !u1Sessions.has(id)), 'aucune séance de U1 chez U2');
      assert.ok(devs.B.snapshot().ids.every(id => !u1Sessions.has(id)), 'aucune séance de U1 sur B');
      const u1After = [...server.sessions.entries()].filter(([k]) => k.startsWith('U1/'));
      assert.ok(u1After.every(([, row]) => !u2.includes(row.id)), 'aucune séance de U2 chez U1');
      sameJSON(server.writes.slice(from).filter(w => w[2] === 'U1' && w[4] === 'B'), [], 'B n\'écrit plus rien chez U1');
      const u2Prog = Object.keys(server.profile('U2')?.userProgrammes || {});
      const u1Prog = new Set(Object.keys(server.profile('U1')?.userProgrammes || {}));
      assert.ok(u2Prog.every(id => !u1Prog.has(id)), `aucun programme de U1 chez U2 (${u2Prog})`);
    });
  });
}
