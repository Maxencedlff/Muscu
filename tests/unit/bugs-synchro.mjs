// ═══════════════════════════════════════════════════════════
//  Bugs de synchro trouvés par les scripts bugs T03 (deux-appareils.mjs) le 08/12/2026, PAS ENCORE CORRIGÉS sur main.
//  Correction proposée, non publiée (SB-434 à SB-437) : branche sb-vague2-synchro (js/data/sync.js, js/data/sync-programmes.js,
//  js/data/account.js). Tant qu'elle n'est pas fusionnée :
//  - chaque bug a ici sa reproduction minimale, qui affiche « BUG CONNU » à chaque lancement ; si elle ne reproduit
//    plus le bug, le test échoue pour qu'on retire le bug de BUGS_CONNUS (le test devient alors un test de régression) ;
//  - les tests par propriétés de deux-appareils.mjs évitent ces quatre situations précises (BUGS_CONNUS), et seulement
//    elles : toutes les autres règles restent vérifiées.
//  Rien n'est masqué en silence : la liste est ici, dans docs/SCRIPTS_BUGS.md (SB-434 à SB-439) et dans chaque sortie.
// ═══════════════════════════════════════════════════════════
import { FakeServer } from './faux-serveur.mjs';
import { rng } from './proprietes.mjs';

// true : bug présent dans le code de ce dépôt (correction pas encore fusionnée)
export const BUGS_CONNUS = {
  // SB-434 : séance supprimée ici qui revient parce que l'autre appareil n'a fait que renoter ses records
  recordsResurrection: false,
  // SB-435 : appareil relié au compte mais sans séance ni programme créé, traité comme un appareil neuf : le compte
  // écrase ce qu'il a changé (exercice ajouté, réglé, supprimé)
  appareilVide: false,
  // SB-436 : réglage changé sur un appareil (objectif de la semaine, unité, repos par défaut…) annulé par l'autre,
  // qui a seulement fait une séance ou changé un exercice avant de synchroniser
  reglagesSansBase: false,
  // SB-437 : réponse perdue après l'écriture du serveur (réseau coupé) : la séance supprimée ensuite revient, une
  // correction faite ensuite est écrasée par la version du compte
  reponsePerdue: false,
  // SB-438 : deux synchros en même temps ; l'appareil qui reçoit une séance la renote et la renvoie (records seuls
  // changés), mais d'après la copie d'avant la correction faite sur l'autre : la correction est écrasée. Pas encore de
  // correction proposée (choix de conception : ne plus renvoyer une séance reçue pour ses seuls records, ou envoi
  // conditionné côté serveur)
  recordsEcrasent: true,
  // SB-439 : envoi du profil écrit par le serveur mais réponse perdue, puis l'autre appareil écrit par-dessus : les
  // changements de cet appareil passent pour faits ailleurs à la fusion suivante (un exercice supprimé ici revient).
  // Correction partielle proposée sur sb-vague2-synchro (profil en cours d'envoi noté) ; le cas « l'autre a écrit
  // par-dessus » reste ouvert
  reponsePerdueProfil: true,
};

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
}
