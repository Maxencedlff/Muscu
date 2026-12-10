// ═══════════════════════════════════════════════════════════
//  Bugs de synchro trouvés par les scripts bugs T03 (deux-appareils.mjs) le 08/12/2026, SB-434 à SB-440 : une
//  reproduction minimale de chacun, devenue test de régression une fois corrigé (branche sb-vague2-synchro).
//  BUGS_CONNUS : bugs encore présents dans le code de ce dépôt. Pour un bug de la liste, sa reproduction affiche
//  « BUG CONNU » au lieu d'échouer (et échoue s'il ne se reproduit plus), et les tests par propriétés de
//  deux-appareils.mjs évitent sa situation précise. Vide : tout est vérifié pleinement.
// ═══════════════════════════════════════════════════════════
import { FakeServer } from './faux-serveur.mjs';
import { rng } from './proprietes.mjs';

// Clé → true : bug présent (recordsResurrection SB-434, appareilVide SB-435, reglagesSansBase SB-436, reponsePerdue SB-437,
// recordsEcrasent SB-438, reponsePerdueProfil SB-439, exerciceEntier SB-440). Tous corrigés le 08/12 : liste vide
export const BUGS_CONNUS = {};

export default function ({ test, assert, appContext }) {
  // Deux appareils A et B sur U1, liés et synchronisés, A avec une séance push « P0 » de base
  async function pair(device, seed = 1) {
    const r = rng(seed);
    const world = { now: Date.UTC(2026, 11, 1, 8) };
    const server = new FakeServer(world.now);
    const A = device('A', world, server, r), B = device('B', world, server, r);
    A.login('U1'); B.login('U1');
    const at = () => { world.now += 3600_000; server.now = world.now; };
    return { A, B, server, world, at };
  }
  const report = (id, reproduced, what, fix = 'correction proposée sur la branche sb-vague2-synchro') => {
    if (reproduced) { console.log(`  (BUG CONNU ${id} : ${what} ; ${fix})`); return; }
    throw new Error(`${id} ne se reproduit plus : passer BUGS_CONNUS à false (tests/unit/bugs-synchro.mjs) et mettre à jour docs/SCRIPTS_BUGS.md`);
  };

  let device = null;
  const harness = async () => {
    if (!device) device = (await import('./deux-appareils.mjs')).deuxAppareils({ assert, appContext }).device;
    return device;
  };

  test('bug de synchro SB-434 : séance supprimée qui revient parce que l\'autre appareil a renoté ses records', async () => {
    const { A, B, at } = await pair(await harness());
    at(); A.kit('addSession', 'push', 50);
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    // B, hors ligne : une séance push plus lourde, datée avant celle que A va faire
    at(); B.kit('addSession', 'push', 100);
    at(); const s = A.kit('addSession', 'push', 60);   // record de charge sur A (50 → 60)
    at(); assert.equal(await A.sync(3), true);
    // B reçoit la séance de A : chez lui, 100 kg avant elle, pas de record ; records seuls changés, renvoyée
    at(); assert.equal(await B.sync(4), true);
    // A supprime sa séance, puis synchronise
    at(); A.kit('deleteSession', s);
    at(); assert.equal(await A.sync(5), true); assert.equal(await B.sync(6), true); assert.equal(await A.sync(7), true);
    const back = A.state().history.includes(s);
    if (BUGS_CONNUS.recordsResurrection) report('SB-434', back, 'séance supprimée revenue');
    else assert.equal(back, false, 'la séance supprimée ne revient pas');
  });

  test('bug de synchro SB-435 : appareil relié sans séance ni programme, ses changements écrasés par le compte', async () => {
    const { A, B, at } = await pair(await harness());
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    // A n'a aucune séance : il ajoute un exercice ; B change l'objectif de la semaine
    at(); const ex = A.kit('addExercise', 'push', 'Pec deck');
    at(); B.kit('setGoal', 5); assert.equal(await B.sync(3), true);
    at(); assert.equal(await A.sync(4), true);
    const lost = !Object.values(A.state().ex).flat().includes(ex);
    if (BUGS_CONNUS.appareilVide) report('SB-435', lost, 'exercice ajouté effacé par le compte');
    else assert.equal(lost, false, 'l\'exercice ajouté reste');
  });

  test('bug de synchro SB-436 : objectif de la semaine changé sur un appareil, annulé par l\'autre après une séance', async () => {
    const { A, B, at } = await pair(await harness());
    at(); A.kit('addSession', 'pull', 40); A.kit('setGoal', 3);   // objectif choisi (pas « Auto ») sur les deux appareils
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    at(); B.kit('setGoal', 5); assert.equal(await B.sync(3), true);
    at(); A.kit('addSession', 'push', 50);   // séance hors ligne : délais et dernières charges du programme changés
    at(); assert.equal(await A.sync(4), true); assert.equal(await B.sync(5), true);
    const goal = A.snapshot().doc.weeklyGoal, goalB = B.snapshot().doc.weeklyGoal;
    if (BUGS_CONNUS.reglagesSansBase) report('SB-436', goal !== 5 || goalB !== 5, `objectif revenu à ${goal} (B : ${goalB})`);
    else { assert.equal(goal, 5); assert.equal(goalB, 5); }
  });

  test('bug de synchro SB-437 : réponse perdue après l\'écriture du serveur, la séance supprimée ensuite revient', async () => {
    const { A, B, at } = await pair(await harness());
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    at(); const s = A.kit('addSession', 'push', 50);
    A.st.lose = 1;   // le serveur écrit, la réponse ne revient pas
    at(); assert.equal(await A.sync(3), false);
    A.st.lose = 0;
    at(); A.kit('deleteSession', s);
    at(); assert.equal(await A.sync(4), true); assert.equal(await B.sync(5), true);
    const back = A.state().history.includes(s) || B.state().history.includes(s);
    if (BUGS_CONNUS.reponsePerdue) report('SB-437', back, 'séance supprimée revenue après une réponse perdue');
    else assert.equal(back, false, 'la séance supprimée ne revient pas');
  });

  test('bug de synchro SB-438 : correction écrasée par l\'autre appareil qui renvoie les records d\'une copie périmée', async () => {
    const { A, B, at } = await pair(await harness());
    at(); A.kit('addSession', 'push', 50);
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    // B, hors ligne : une séance push plus lourde, datée avant celle que A va faire
    at(); B.kit('addSession', 'push', 100);
    at(); const s = A.kit('addSession', 'push', 60);
    at(); assert.equal(await A.sync(3), true);
    at(); A.kit('editSession', s, 65);   // A corrige sa séance
    // Les deux synchronisent en même temps : B lit la séance d'avant la correction, la renote et la renvoie
    at(); await Promise.all([A.sync(4), B.sync(4)]);
    at(); assert.equal(await A.sync(5), true); assert.equal(await B.sync(6), true); assert.equal(await A.sync(7), true);
    const w = A.snapshot().history.find(h => h.id === s)?.exercises?.[0]?.sets?.[0]?.weight;
    if (BUGS_CONNUS.recordsEcrasent) report('SB-438', w !== '65', `correction écrasée (charge ${w} au lieu de 65)`, 'correction à décider (choix de conception)');
    else assert.equal(w, '65', 'la correction reste');
  });

  test('bug de synchro SB-439 : envoi du profil sans réponse puis écrit par-dessus, l\'exercice supprimé ensuite ne revient pas', async () => {
    const { A, B, at } = await pair(await harness());
    at(); A.kit('addSession', 'push', 50);
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    const ex = A.state().ex.push[1];
    at(); A.kit('editExercise', 'push', ex, 120);
    A.st.lose = 1;   // le serveur écrit le profil, la réponse ne revient pas
    at(); assert.equal(await A.sync(3), false);
    A.st.lose = 0;
    at(); B.kit('setGoal', 4); assert.equal(await B.sync(4), true);   // B écrit par-dessus
    at(); A.kit('deleteExercise', 'push', ex);
    at(); assert.equal(await A.sync(5), true); assert.equal(await B.sync(6), true);
    const back = A.state().ex.push.includes(ex) || B.state().ex.push.includes(ex);
    if (BUGS_CONNUS.reponsePerdueProfil) report('SB-439', back, 'exercice supprimé revenu', 'correction à décider');
    else assert.equal(back, false, 'l\'exercice supprimé ne revient pas');
  });

  test('bug de synchro SB-440 : même exercice changé des deux côtés (séries ici, repos là-bas), les deux changements gardés', async () => {
    const { A, B, at } = await pair(await harness());
    at(); A.kit('addSession', 'push', 50);
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    const ex = A.state().ex.push[0];
    at(); B.run(`data.programmes.ppl.exercises.push.find(e => e.id === ${JSON.stringify(ex)}).sets = 6; data.programmes.ppl.exercises.push.find(e => e.id === ${JSON.stringify(ex)})._futur = 'b'; save(true)`);
    assert.equal(await B.sync(3), true);
    at(); A.kit('editExercise', 'push', ex, 150);
    at(); assert.equal(await A.sync(4), true); assert.equal(await B.sync(5), true);
    const got = [A, B].map(d => { const e = d.snapshot().doc.programmes.ppl.exercises.push.find(x => x.id === ex); return [e.sets, e.rest, e._futur]; });
    if (BUGS_CONNUS.exerciceEntier) report('SB-440', JSON.stringify(got[0]) !== JSON.stringify([6, 150, 'b']), `exercice ${JSON.stringify(got)}`, 'correction à décider');
    else assert.equal(JSON.stringify(got), JSON.stringify([[6, 150, 'b'], [6, 150, 'b']]), 'séries de B, repos de A, champ de B');
  });

  // Nuit du 09/12 (T05, graine 1388419962) : deux séances de la même séance type à la même date (séances passées
  // ajoutées le même jour : midi pile) arrivent dans un ordre différent sur chaque appareil ; sans départage, la
  // « dernière charge » (lastWeight, lastReps) et la dernière séance reprise (lastPerf) dépendaient de cet ordre
  test('bug de synchro SB-453 : deux séances à la même date, même dernière charge sur les deux appareils', async () => {
    const { A, B, server, at } = await pair(await harness());
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true);
    at(); A.kit('addSession', 'legs', 85); B.kit('addSession', 'legs', 36);
    assert.equal(await A.sync(3), true); assert.equal(await B.sync(4), true); assert.equal(await A.sync(5), true);
    const last = d => d.run(`(() => { const ex = data.programmes.ppl.exercises.legs[0];
      return [ex.lastWeight, ex.lastReps, lastPerf('ppl', 'legs', ex)?.ex.sets[0].weight, data.history.map(h => h.id).join()]; })()`);
    assert.equal(JSON.stringify(last(A)), JSON.stringify(last(B)), 'même dernière charge, même dernière séance, même ordre de l\'historique');
    // Sans départage, chaque appareil recalculait sa dernière charge et renvoyait le profil entier à chaque synchro
    // (audit du 10/12) : une fois convergés, plus aucune écriture
    const n = server.writes.length;
    for (let i = 0; i < 3; i++) { at(); assert.equal(await A.sync(6 + 2 * i), true); assert.equal(await B.sync(7 + 2 * i), true); }
    assert.deepEqual(server.writes.slice(n), [], 'plus aucune écriture une fois convergés');
  });

  // Audit RSSI du 08/12 sur sb-vague2-synchro, points 1 à 3
  test('synchro (audit du 08/12) : relances à froid, jamais un envoi du profil de plus', async () => {
    const { A, B, server, at } = await pair(await harness());
    at(); A.kit('addSession', 'push', 50); A.kit('setGoal', 3);
    at(); assert.equal(await A.sync(1), true); assert.equal(await B.sync(2), true); assert.equal(await A.sync(3), true);
    const n = server.writes.length;
    for (let i = 0; i < 4; i++) { at(); A.kit('relaunch'); B.kit('relaunch'); assert.equal(await A.sync(4 + i), true); assert.equal(await B.sync(4 + i), true); }
    assert.deepEqual(server.writes.slice(n), [], '4 relances : aucune écriture');
  });

  test('synchro (audit du 08/12) : l\'entrée de cet appareil ne sort jamais des accusés de réception (20 au plus)', async () => {
    const { A } = await pair(await harness());
    const r = A.run(`(() => {
      const v = {}; for (let i = 0; i < 30; i++) v['dev' + i] = 'w' + i;
      const keep = 'dev0', out = cleanSyncWrites(v, keep), meta = { dev: 'moi' }, d = { syncWrites: v };
      stampProfileWrite(d, meta);
      return { n: Object.keys(out).length, kept: out[keep], last: Object.keys(out).at(-1), mine: !!d.syncWrites.moi, n2: Object.keys(d.syncWrites).length };
    })()`);
    assert.equal(JSON.stringify(r), JSON.stringify({ n: 20, kept: 'w0', last: 'dev0', mine: true, n2: 20 }));
  });

  test('synchro (audit du 08/12) : séance refusée par le verrou de l\'abonnement puis supprimée, aucune suppression envoyée', async () => {
    const { A, server, at } = await pair(await harness());
    at(); assert.equal(await A.sync(1), true);
    server.paywall.add('U1');
    at(); const s = A.kit('addSession', 'push', 50);
    at(); await A.sync(2);
    assert.equal(server.sessions.has(`U1/${s}`), false, 'refusée par le verrou');
    at(); A.kit('deleteSession', s);
    const n = server.writes.length;
    for (let i = 0; i < 3; i++) { at(); await A.sync(3 + i); }
    assert.deepEqual(server.writes.slice(n).filter(w => w[0] === 'sessions'), [], 'aucune ligne de suppression, rien qui reparte');
    assert.equal(A.run(`Object.keys(loadSyncMeta('U1').inflight || {}).length`), 0, 'plus rien en cours d\'envoi');
  });
}
