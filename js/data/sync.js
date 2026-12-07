// ═══════════════════════════════════════════════════════════
//  Synchronisation du compte MDLF : logique pure, sans réseau (js/data/account.js fait les appels)
//
//  Serveur (Supabase, supabase/migrations) : une ligne par séance (sessions : id, data, deleted_at,
//  updated_at) et un document de profil (profiles.doc : programmes et réglages communs).
//  Hors ligne d'abord : la donnée locale reste la référence ; le serveur n'en est qu'une copie partagée
//  entre les appareils du compte.
//
//  Détection des changements par empreinte : meta.pushed[id] est l'empreinte de la séance telle
//  qu'elle est sur le serveur (ou 'deleted'). Une séance locale dont l'empreinte diffère a changé
//  ici depuis la dernière synchro : elle part, et une version distante ne l'écrase pas (si la même
//  séance a changé sur deux appareils, le dernier envoi gagne).
//  Séance sans empreinte connue (première liaison de cet appareil, réinstallation, état de synchro
//  remis à zéro après un import) : le compte fait foi. Ses versions et ses suppressions s'appliquent ;
//  seules les séances absentes du compte partent.
//
//  Ne part jamais : le poids du corps (pesée de Santé ou saisi : règle Apple 5.1.3, déclaration de
//  confidentialité) et les réglages propres à l'appareil. Le profil part par liste autorisée
//  (SYNC_PROFILE_KEYS) : une nouvelle clé reste sur l'appareil tant qu'on ne l'y ajoute pas.
// ═══════════════════════════════════════════════════════════
'use strict';

// Profil partagé entre les appareils du compte. silhouette (carte des muscles), level (niveau du premier
// lancement, repère de la bulle des muscles) : réponses de la personne,
// le même sur tous ses appareils comme l'unité ; pas une donnée de santé. myProgrammes (liste ordonnée,
// modifiée des deux côtés : à trois voies avec la base commune, sinon remplacée en bloc ; mergeProgrammes) : un
// programme créé sur un autre appareil y revient par cleanMyProgrammes (store.js) après la fusion.
// sessionVisibleDefault (Réglages › Social et coach) :
// préremplit « Visible sur mon profil » à la fin d'une séance, même choix sur tous les appareils.
// dietPlans, dietActive, dietFoods (js/data/nutrition.js) : plans diète (les miens et ceux reçus d'un coach),
// plan suivi et aliments perso (dietFoodsGone : identifiants de ceux retirés de Mes aliments, pour qu'un autre appareil
// ne les fasse pas revenir) : seulement avec l'accord (SYNC_DIET_CONSENT_KEYS) ; dietConsent : cet accord daté.
// planAliases, planAliasesAt (js/data/plan-aliases.js) : corrections retenues à l'import d'un programme (mots lus et nom de
// l'exercice) et leurs dates, pour qu'un import fait sur l'iPad reconnaisse ce que le coach a corrigé sur son iPhone ;
// fusionnées clé par clé, la plus récente gagne (mergePlanAliases), une correction oubliée ne revient pas. Écrit dans
// privacy.html ; liste et effacement : Réglages › Programmes › Corrections retenues.
// appVersion / appSeenAt (noteAppVersion) : version du contenu de l'app et date où elle a été vue,
// pour savoir côté serveur qui a quelle version ; le dernier appareil lancé l'emporte, rien d'autre ne part.
const SYNC_PROFILE_KEYS = ['activeProgramme', 'programmes', 'userProgrammes', 'customSessions', 'defaultRest', 'unit',
  'weeklyGoal', 'exEquip', 'onboarded', 'exerciseMuscles', 'exerciseMusclesSecondary', 'exerciseEquip', 'sideFirst', 'silhouette', 'myProgrammes',
  'level', 'sessionVisibleDefault', 'appVersion', 'appSeenAt', 'dietPlans', 'dietActive', 'dietFoods', 'dietFoodsGone', 'dietConsent',
  'defis', 'defisRecap', 'design', 'planAliases', 'planAliasesAt'];
// defis (js/data/defis.js, docs/DEFIS.md) : toujours fusionnés (mergeDefis : réglages au plus récent, ajouts réunis
// moins ceux retirés), jamais recopiés tels quels, dans toutes les branches de applyRemoteProfile ; defisRecap
// (« Défis dans les récaps », { on, at }) : le choix le plus récent gagne, absent du compte il reste tel quel ici.
// Les deux sont hors de l'empreinte « modifié ici » (profileCoreHash) : un « +10 » ne fait pas gagner cet appareil
// sur l'objectif de la semaine ou le programme changés ailleurs (audit du 24/11, B1)
const SYNC_DEFIS_KEYS = ['defis', 'defisRecap'];
// design (Réglages › Apparence › Design, { accent, at }, js/data/design.js) : même règle que defisRecap, le choix le plus
// récent gagne (mergeDesign) ; absent du compte (appareil resté sur une version d'avant), il reste tel quel ici. Hors de
// l'empreinte « modifié ici » : changer de couleur ne fait pas gagner cet appareil sur le reste du profil
// planAliases et planAliasesAt : même chose, fusion datée clé par clé (mergePlanAliases, js/data/plan-aliases.js) ; une
// correction faite à l'import ne fait pas gagner cet appareil sur le reste du profil
const SYNC_CHOICE_KEYS = ['design', 'planAliases', 'planAliasesAt'];
// Clés de nutrition copiées seulement avec l'accord de la personne (dietConsent.on, js/data/nutrition.js) :
// sans accord, ou accord retiré, elles ne partent pas et le profil envoyé les efface du serveur. L'accord
// lui-même ({ on, at }) part toujours : un refus fait sur un appareil vaut pour les autres.
const SYNC_DIET_CONSENT_KEYS = ['dietPlans', 'dietActive', 'dietFoods', 'dietFoodsGone'];
// Restent sur l'appareil (liste tenue pour le test qui oblige à classer toute nouvelle clé).
// lastAccount : moyen et pseudo du dernier compte connecté ici (reconnexion après une restauration iCloud).
// rirOn (sélecteur RIR), recordOn (ligne Record en séance) et plates (barre et disques de la salle) : préférences d'affichage et de matériel,
// comme les sons : propres à l'appareil.
// bodyMeasures : mensurations (js/data/body-measures.js), aussi privées que le poids ; les photos de
// progression ne sont même pas dans data (IndexedDB, js/data/progress-photos.js).
// recapCardOff (carte « Ta semaine » de l'accueil coupée) : affichage de cet appareil, comme les sons ;
// sur le compte, son absence (carte rallumée) devrait en plus compter comme un choix (SYNC_ABSENT_IS_CHOICE)
// strengthSex (Réglages › Entraînement › Sexe, repères du niveau de force) : donnée personnelle facultative,
// gardée sur l'appareil comme le poids du corps ; jamais envoyée au serveur
// dietLog (repas cochés et aliments remplacés, js/data/nutrition.js) : ce que la personne a mangé, jour par
// jour ; sur l'appareil seulement en V1 (le montrer au coach demandera son accord, docs/NUTRITION_V1.md)
// tour (visite de l'accueil, js/data/tour.js) : vue sur cet appareil ; un nouvel iPhone retrouve le compte sans la visite
// shopList (liste de courses, js/data/shopping.js) : coches et articles ajoutés, propres à l'appareil (fusionner des coches
// entre deux téléphones demanderait une règle à part pour un gain faible) ; rien de nouveau ne part vers le serveur
// waterLog (ce qui a été bu, js/data/water.js) : même règle que dietLog ; waterOn, waterGoalL, waterCups, waterTrainOff : réglages de l'appareil
const SYNC_LOCAL_ONLY = ['history', 'trash', 'bodyWeightKg', 'bodyWeightLog', 'bodyMeasures', 'healthOn', 'musicOn', 'soundOn', 'soundLevel', 'duckMusic', 'vibrateOn',
  'lastExport', 'healthKgPurged', 'schema', 'lastAccount', 'rirOn', 'recordOn', 'plates', 'recapCardOff', 'strengthSex', 'dietLog',
  'dietConsentAsked', 'dietHideNumbers', 'dietStreakOff', 'dietEmptyDays', 'dietCoachConsent', 'dietProteinPerKg',
  'birthYear', 'heightCm', 'dietEstGoal', 'dietEstActivity', 'dietEstSex',
  'waterLog', 'waterOn', 'waterGoalL', 'waterCups', 'waterTrainOff',
  'saltLog', 'dietRecentFoods', 'tour', 'tips', 'shopList'];   // sel ajouté (docs/NUTRITION_V1.md, « Sel ») et derniers aliments choisis : sur l'appareil seulement
// Clés dont l'absence est un choix fait sur un appareil (objectif « Auto », derniers muscles rétablis) :
// absentes du compte, elles sont retirées ici aussi. Toutes les versions qui synchronisent les envoient.
// Les autres clés absentes du compte sont gardées ici : un appareil resté sur une version qui ne les
// connaît pas encore (myProgrammes, silhouette) renvoie un profil sans elles, il ne les a pas effacées.
const SYNC_ABSENT_IS_CHOICE = ['weeklyGoal', 'exerciseMuscles', 'exerciseMusclesSecondary'];
// Dictionnaires du profil fusionnés élément par élément (programmes, exercices perso…) : rien n'est perdu
const SYNC_UNION_KEYS = ['programmes', 'userProgrammes', 'customSessions', 'exerciseMuscles', 'exerciseMusclesSecondary', 'exerciseEquip'];   // nutrition : mergeDietProfile

// État de synchro vide d'un compte : curseur serveur, empreintes envoyées, profil
function emptySyncMeta(userId) { return { userId, cursor: null, pushed: {}, pushedCore: {}, profileHash: null, profileCore: null, profileAt: null, progBase: null }; }

// JSON aux clés triées : deux objets égaux donnent la même empreinte, quel que soit l'ordre des clés
function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
// Empreinte FNV-1a 32 bits (comparaison seulement, aucune sécurité)
function syncHash(v) {
  const s = stableJson(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

// Séance telle qu'elle part sur le serveur : sans le poids du corps, avec son nom affiché (label,
// rawLabel du programme et de la séance) calculé au moment de la synchro, pour les abonnés qui n'ont pas
// les programmes perso de la personne (docs/SOCIAL_V1.md). Seule lecture de `data` de ce fichier (noms
// des séances perso, profil synchronisé avant l'envoi). Le nom fait partie de l'empreinte : renommer
// une séance perso renvoie une fois ses séances ; l'ajout du champ (Social V1) les renvoie toutes une
// fois ; une empreinte enregistrée sans label compte comme « inchangée ici » (sessionUnchangedSince),
// sinon une correction ou une suppression faite sur un autre appareil serait écrasée à cette occasion. hidden : séance
// masquée aux abonnés (true, absent sinon), envoyée telle quelle.
function sessionPayload(h) {
  const { bodyKg, label, ...rest } = h;
  return typeof h.category === 'string' ? { ...rest, label: rawLabel(h.category, entryProg(h)) } : rest;
}
// Empreinte d'une séance au format d'avant Social V1 (sans label ; bodyKg n'est jamais parti) :
// meta.pushed garde ces empreintes jusqu'au premier envoi de la séance avec son nom
function legacySessionHash(h) { const { bodyKg, label, ...rest } = h; return syncHash(rest); }
// Séance inchangée ici depuis la dernière synchro : son empreinte enregistrée est celle de son payload
// actuel, ou celle de l'ancien format (appareil mis à jour depuis : la séance n'a pas changé pour autant ;
// elle repartira une fois avec son nom, planSessionPush, si le compte ne l'a pas modifiée entre-temps)
//
// Records notés (h.records) : donnée dérivée, recalculée ici par renoteRecords (js/data/records.js) quand
// une séance passée est ajoutée, modifiée ou supprimée. Ce recalcul ne compte pas comme « modifié ici » :
// meta.pushedCore[id] garde l'empreinte de la séance sans ses records (sessionCoreHash), et une séance
// dont seuls les records ont changé reste « inchangée ici ». Sinon une suppression faite ailleurs serait
// ignorée (séance ressuscitée) ou une correction faite ailleurs écrasée. Les records repartent quand même
// (planSessionPush compare l'empreinte complète) ; après une version distante appliquée, ils sont
// recalculés ici (renoteMerged). État de synchro d'avant ce champ (pas de pushedCore) : repris à la
// première synchro (applyRemoteSessions) pour les séances inchangées ici ; seuls des records renotés
// avant cette première synchro comptent encore comme « modifiés ici ». core : knownCore(meta, id).
function sessionUnchangedSince(known, h, core) {
  return known === syncHash(sessionPayload(h)) || known === legacySessionHash(h)
    || (core != null && core === sessionCoreHash(sessionPayload(h)));
}
// Empreinte d'une séance telle qu'elle part (payload), sans ses records notés
function sessionCoreHash(payload) { const { records, ...rest } = payload || {}; return syncHash(rest); }
// Empreintes de la séance telle qu'elle est sur le serveur (hash : complète, core : sans les records),
// ou 'deleted' (core oublié). pushedCore[id] garde la paire { hash, core } : core ne vaut que pour
// l'empreinte qu'il accompagne (knownCore)
function notePushed(meta, id, hash, core) {
  meta.pushed[id] = hash;
  meta.pushedCore ||= {};
  if (hash === 'deleted' || core == null) delete meta.pushedCore[id]; else meta.pushedCore[id] = { hash, core };
}
// Empreinte sans records de la séance sur le serveur, ou null si elle n'est pas sûre : une version
// d'avant pushedCore (retour arrière de l'app) écrit meta.pushed[id] sans toucher pushedCore, et une
// valeur seule (format du 31/10/2026, jamais publié) ne dit pas pour quelle empreinte elle a été notée
function knownCore(meta, id) {
  const known = meta.pushed?.[id], c = meta.pushedCore?.[id];
  if (known === undefined || known === 'deleted' || !c || typeof c !== 'object') return null;
  return c.hash === known && typeof c.core === 'string' ? c.core : null;
}
// Séance reçue du compte : sans son nom (recalculé ici à l'envoi, jamais stocké dans l'historique)
function remoteEntry(rowData, id) { const { label, ...rest } = rowData; return { ...rest, id }; }
// Version du contenu de l'app notée dans le profil au démarrage (js/app/init.js). Renvoie true si elle
// a changé (à enregistrer) : appVersion = version du contenu (window.MDLF_BUILD, absent dans la PWA :
// rien n'est noté), appSeenAt = date ISO du premier lancement de cette version sur cet appareil.
function noteAppVersion(d, version, now = new Date()) {
  if (typeof version !== 'string' || !version || d.appVersion === version) return false;
  d.appVersion = version;
  d.appSeenAt  = now.toISOString();
  return true;
}

// Profil tel qu'il part sur le serveur : au-delà de SYNC_PROFILE_MAX_BYTES (le serveur refuserait tout le
// document, et la synchro de tout le profil serait bloquée), les plans diète restent sur l'iPhone et le reste
// part ; dietDropped le dit à l'écran (Réglages de la nutrition)
const SYNC_PROFILE_MAX_BYTES = 900 * 1024;
function profileBytes(doc) { return new TextEncoder().encode(JSON.stringify(doc)).length; }
// Ordre : d'abord les défis terminés (les plus anciens d'abord : ils restent sur l'iPhone), puis les plans diète, puis
// les journaux des défis en cours (leurs réglages partent toujours). defisDropped : des défis ne sont pas partis
function profilePayloadForServer(d) {
  const doc = profilePayload(d);
  if (profileBytes(doc) <= SYNC_PROFILE_MAX_BYTES) return { doc, dietDropped: false, defisDropped: false };
  const slim = { ...doc };
  let defisDropped = false;
  if (slim.defis) {
    slim.defis = { ...slim.defis };
    const ended = Object.values(slim.defis).filter(c => c && !c.deleted && c.endedAt).sort((a, b) => a.endedAt - b.endedAt);
    for (const c of ended) {
      if (profileBytes(slim) <= SYNC_PROFILE_MAX_BYTES) break;
      delete slim.defis[c.id]; defisDropped = true;
    }
  }
  if (profileBytes(slim) <= SYNC_PROFILE_MAX_BYTES) return { doc: slim, dietDropped: false, defisDropped };
  for (const k of SYNC_DIET_CONSENT_KEYS) delete slim[k];
  const dietDropped = SYNC_DIET_CONSENT_KEYS.some(k => k in doc);
  if (profileBytes(slim) > SYNC_PROFILE_MAX_BYTES && slim.defis) {
    slim.defis = Object.fromEntries(Object.entries(slim.defis).map(([id, c]) => [id, c && !c.deleted ? { ...c, log: {}, gone: [] } : c]));
    defisDropped = true;
  }
  return { doc: slim, dietDropped, defisDropped };
}

// Profil partagé : seulement les clés autorisées
// Version de la fusion des plans diète que connaît cet appareil (fusion à trois voies, mergeDietProfile) : écrite dans
// le profil avec les plans (jamais gardée dans data). L'appli web du coach ne modifie les plans du compte que si le
// profil la porte : un iPhone d'avant remettrait sinon son ancienne version d'un plan modifié sur le site
const DIET_SYNC_V = 1;
function profilePayload(d) {
  const out = {};
  const diet = d.dietConsent?.on === true;
  for (const k of SYNC_PROFILE_KEYS) if (d[k] !== undefined && (diet || !SYNC_DIET_CONSENT_KEYS.includes(k))) out[k] = d[k];
  if (diet) out.dietSyncV = DIET_SYNC_V;
  return out;
}

// Empreinte du profil sans l'ordre des séances des programmes perso (userProgrammes[k].order, posé au
// chargement et à l'enregistrement depuis le 27/10/2026, js/data/store.js : userSessionOrder). Comme
// legacySessionHash : une empreinte enregistrée avant ce champ compte comme « inchangé ici », sinon la
// première synchro après la mise à jour ferait gagner cet appareil sur les changements faits ailleurs.
// Seul champ ajouté d'office à tout le monde par cette version (consigne, retired, fromCoach n'existent
// que si la personne a un coach ou en est un, et ne sont jamais posés au chargement).
function profileHashBeforeOrder(doc) {
  const ups = doc?.userProgrammes;
  if (!ups || typeof ups !== 'object') return syncHash(doc);
  const out = {};
  for (const [k, up] of Object.entries(ups)) {
    if (up && typeof up === 'object') { const { order, ...rest } = up; out[k] = rest; } else out[k] = up;
  }
  return syncHash({ ...doc, userProgrammes: out });
}
// Clés du profil que l'app change d'elle-même (noteAppVersion) : elles partent sur le compte, mais ne
// comptent pas comme « modifié ici » ; sinon une mise à jour de l'app, notée avant la première synchro,
// ferait gagner cet appareil sur les changements faits ailleurs entre-temps
const SYNC_PROFILE_VOLATILE = ['appVersion', 'appSeenAt'];
// Empreinte du profil sans ces clés (meta.profileCore). Une empreinte enregistrée avant elles (profil sans
// appVersion) est égale à celle-ci tant que rien d'autre n'a changé
function profileCoreHash(doc) {
  const out = { ...(doc || {}) };
  for (const k of [...SYNC_PROFILE_VOLATILE, ...SYNC_DEFIS_KEYS, ...SYNC_CHOICE_KEYS]) delete out[k];
  return syncHash(out);
}
// Ordres locaux des séances, gardés quand le profil reçu n'en a pas encore (compte rempli par une version
// précédente : ses clés arrivent triées par jsonb, l'ordre de cet appareil est le bon)
function keepLocalOrders(d, before) {
  for (const [k, up] of Object.entries(d.userProgrammes || {})) {
    if (up && typeof up === 'object' && !Array.isArray(up.order) && Array.isArray(before[k])) up.order = before[k];
  }
}

// Appareil vierge (aucune séance ni aucun programme créé ici) : à la liaison, le compte fait foi (nouvel iPhone,
// réinstallation). Un programme perso créé avant la première connexion n'est pas une valeur par défaut : il est réuni
// avec ceux du compte (fusion), jamais effacé
function isBlankData(d) {
  return !(d.history || []).length && !Object.keys(d.userProgrammes || {}).length && !Object.keys(d.customSessions || {}).length;
}

// Ce qui doit partir : séances nouvelles ou modifiées ici, et suppressions (tombstones)
function planSessionPush(history, meta) {
  const local = new Map(history.map(h => [h.id, h]));
  const upserts = [];
  for (const h of history) {
    const data = sessionPayload(h), hash = syncHash(data);
    if (meta.pushed[h.id] !== hash) upserts.push({ id: h.id, data, hash, core: sessionCoreHash(data) });
  }
  const deletes = Object.keys(meta.pushed).filter(id => meta.pushed[id] !== 'deleted' && !local.has(id));
  return { upserts, deletes };
}

// Séances reçues du serveur appliquées à l'historique local. Renvoie { history (trié, plus récente
// d'abord), changed, removed (séances retirées ici, pour « Supprimés récemment »), applied (séances
// ajoutées ou remplacées par leur version distante : leurs records et ceux d'après sont à renoter),
// recordsOnly (identifiants des séances remplacées par une version distante qui ne diffère de la
// dernière connue que par ses records : records gardés tels quels, renoteMerged) } ;
// meta.pushed et meta.pushedCore sont tenus à jour. Règles :
// - séance modifiée ici depuis la dernière synchro : la version locale gagne (elle partira) ;
// - inchangée ici, ou sans empreinte connue : la version distante remplace la locale (poids du corps
//   local gardé) ; une séance dont seuls les records notés ont changé ici compte comme inchangée ;
// - suppression distante : appliquée sauf si la séance a changé ici depuis la dernière synchro ;
// - séance supprimée ici (encore à envoyer) : pas de résurrection, sauf si elle a changé ailleurs.
function applyRemoteSessions(history, rows, meta) {
  const byId = new Map(history.map((h, i) => [h.id, i]));
  const out = history.slice();
  const removedIds = new Set();
  const applied = [], recordsOnly = [];
  let changed = false;
  // État de synchro d'avant pushedCore, ou empreinte sans records qui n'accompagne plus l'empreinte connue
  // (knownCore) : reprise des séances inchangées ici, pour que les records renotés ensuite ne comptent
  // plus comme « modifiés ici » ; sinon oubliée (la séance compte comme modifiée ici si elle a changé)
  meta.pushedCore ||= {};
  for (const h of history) {
    const known = meta.pushed[h.id];
    if (known === undefined || known === 'deleted' || knownCore(meta, h.id) != null) continue;
    const payload = sessionPayload(h);
    if (known === syncHash(payload)) meta.pushedCore[h.id] = { hash: known, core: sessionCoreHash(payload) };
    else delete meta.pushedCore[h.id];
  }
  for (const row of rows) {
    if (!row || typeof row.id !== 'string') continue;
    const i = byId.get(row.id), local = i === undefined ? null : out[i];
    const known = meta.pushed[row.id];
    const core = knownCore(meta, row.id);
    const changedHere = !!local && known !== undefined && !sessionUnchangedSince(known, local, core);
    if (row.deleted_at) {
      if (local && !changedHere) { removedIds.add(row.id); changed = true; }
      if (!changedHere) notePushed(meta, row.id, 'deleted');
      continue;
    }
    if (!row.data || typeof row.data !== 'object') continue;
    const remoteHash = syncHash(row.data), remoteCore = sessionCoreHash(row.data);
    if (!local) {
      // supprimée ici, suppression encore à envoyer (empreinte de l'ancien format : même séance renvoyée
      // avec son nom par un appareil à jour)
      if (known === remoteHash || known === legacySessionHash(row.data)) continue;
      out.push(remoteEntry(row.data, row.id));
      byId.set(row.id, out.length - 1);
      applied.push(out[out.length - 1]);
      notePushed(meta, row.id, remoteHash, remoteCore);
      changed = true;
    } else if (syncHash(sessionPayload(local)) === remoteHash) {
      notePushed(meta, row.id, remoteHash, remoteCore);
    } else if (!changedHere) {
      out[i] = { ...remoteEntry(row.data, row.id), ...(local.bodyKg !== undefined ? { bodyKg: local.bodyKg } : {}) };
      // Seuls ses records ont changé ailleurs (renotés par l'appareil qui a fait le geste) : pas à renoter
      // ici, sinon deux appareils qui les calculent autrement (versions différentes) se les renverraient
      // sans fin. Sans empreinte sûre (core null) : version réellement modifiée ailleurs
      if (core != null && core === remoteCore) recordsOnly.push(row.id); else applied.push(out[i]);
      notePushed(meta, row.id, remoteHash, remoteCore);
      changed = true;
    }
    // sinon : modifiée ici depuis la dernière synchro, la version locale partira au prochain envoi. Seule exception, la
    // confidentialité : masquée aux abonnés sur l'autre appareil, elle le reste (une correction de charge faite hors
    // ligne ici ne la rend jamais visible de nouveau ; dans le doute, masquée)
    else if (row.data.hidden === true && local.hidden !== true) {
      out[i] = { ...local, hidden: true };
      changed = true;
    }
  }
  const removed = out.filter(h => removedIds.has(h.id));
  const kept = removed.length ? out.filter(h => !removedIds.has(h.id)) : out;
  if (changed) kept.sort((a, b) => b.date - a.date);
  return { history: kept, changed, removed, applied: applied.filter(h => !removedIds.has(h.id)),
    recordsOnly: recordsOnly.filter(id => !removedIds.has(id)) };
}

// Records notés après une fusion (merged : applyRemoteSessions), recalculés dans history (modifié en
// place) avec la bibliothèque de cet appareil : séances reçues ou supprimées ailleurs, et celles d'après
// (elles repartiront si leurs records changent, sans compter comme « modifiées ici »). Les séances dont
// seuls les records ont changé ailleurs (merged.recordsOnly) gardent ceux reçus : l'appareil qui a fait
// le geste publie les records dérivés, les autres ne les contestent pas. Une séance reçue en même temps
// qu'une autre réellement modifiée ailleurs a été renotée là-bas avec elle : ses records reçus valent.
function renoteMerged(merged, history) {
  const ids = new Set(merged.recordsOnly || []);
  const keep = history.filter(h => ids.has(h.id)).map(h => [h, h.records]);
  const n = renoteRecordsFrom([...(merged.applied || []), ...(merged.removed || [])], history);
  for (const [h, records] of keep) { if (records === undefined) delete h.records; else h.records = records; }
  return n;
}

// Profil reçu (doc, updated_at) appliqué aux données locales (modifiées en place). Renvoie true si
// quelque chose a changé ici.
// - appareil vierge : copie exacte du compte ;
// - profil local inchangé depuis la dernière synchro : copie du compte, mais une clé absente du compte
//   n'est retirée ici que si son absence est un choix (SYNC_ABSENT_IS_CHOICE) ;
// - première liaison (aucune empreinte connue) : le compte gagne, ce qui n'existe qu'ici est ajouté
//   (un programme créé sur cet iPhone, par exemple) ;
// - modifié des deux côtés : cet appareil gagne, ce qui n'existe que sur le compte est ajouté.
//   Limite connue : sans tombstone de programme, un programme supprimé ailleurs revient dans ce cas
//   (les programmes perso supprimés sont archivés, pas effacés : cas rare et sans perte).
// Nutrition (plans, plan suivi, aliments perso, accord), règle à part, appliquée après les autres dans toutes
// les branches de applyRemoteProfile :
// - accord : la décision la plus récente (at) gagne, d'où qu'elle vienne ; un retrait fait ailleurs n'est
//   jamais annulé par un appareil qui avait encore l'ancien accord, et réciproquement ;
// - accord retenu refusé : rien n'est pris du compte, les plans de l'iPhone restent tels quels ;
// - accord donné : union des plans (aucun plan de l'iPhone n'est perdu, même sur un appareil sans séance ou
//   quand l'accord arrive d'un autre appareil) ; en cas de même plan des deux côtés, le compte gagne si rien
//   n'a changé ici (un plan supprimé, donc archivé, ailleurs le reste ici), sinon cet appareil gagne ;
// - plan suivi : celui de l'iPhone s'il existe encore, sinon celui du compte ;
// - aliments perso : union, sans ceux retirés de Mes aliments sur l'un ou l'autre appareil (dietFoodsGone).
// local : valeurs d'avant la fusion ; remoteDoc : document brut du compte ; remoteFirst : le compte gagne par plan
function dietConsentTime(c) {
  const t = c && typeof c === 'object' && typeof c.on === 'boolean' && typeof c.at === 'string' ? Date.parse(c.at) : NaN;
  return Number.isFinite(t) ? t : null;
}
function mergeDietProfile(d, local, remoteDoc, remoteFirst, base = null) {
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const lt = dietConsentTime(local.dietConsent), rt = dietConsentTime(remoteDoc.dietConsent);
  const consent = rt != null && (lt == null || rt > lt) ? { on: remoteDoc.dietConsent.on, at: remoteDoc.dietConsent.at }
    : lt != null ? local.dietConsent : undefined;
  const set = (k, v) => { if (v === undefined) delete d[k]; else d[k] = v; };
  set('dietConsent', consent);
  const take = consent?.on === true && remoteDoc.dietConsent?.on === true;   // le compte n'a des plans qu'avec accord
  const lp = isObj(local.dietPlans) ? local.dietPlans : null;
  const rp = take && isObj(remoteDoc.dietPlans) ? cleanDietPlans(remoteDoc.dietPlans) : null;
  const plans = lp && rp ? (remoteFirst ? { ...lp, ...rp } : { ...rp, ...lp }) : lp || rp || undefined;
  // Même plan des deux côtés, différent : fusion à trois voies avec l'empreinte du plan au dernier échange (base,
  // meta.dietPlans, comme meta.pushed pour les séances). Modifié d'un seul côté : ce côté gagne, sans regarder
  // l'horloge (l'appli web du coach, docs/COACH_WEB.md « Plans diète », est un appareil comme un autre). Modifié des deux
  // côtés : vrai conflit, le plus récemment modifié (updatedAt) gagne. Sans empreinte (premier échange depuis cette
  // version) : la règle d'avant
  if (lp && rp && plans && base) {
    for (const id of Object.keys(rp)) {
      if (!lp[id] || !Object.hasOwn(base, id)) continue;
      const lh = dietPlanHash(lp[id]), rh = dietPlanHash(rp[id]);
      if (lh === rh) continue;
      if (lh === base[id]) plans[id] = rp[id];
      else if (rh === base[id]) plans[id] = lp[id];
      else {
        const a = Number(lp[id].updatedAt), b = Number(rp[id].updatedAt);
        if (Number.isFinite(a) && Number.isFinite(b) && a !== b) plans[id] = b > a ? rp[id] : lp[id];
      }
    }
  }
  // Appareil resté sur une version d'avant les jours du plan : il renvoie le plan sans days. Le plan reçu sans days
  // garde ceux du plan local au même identifiant (audit du 19/11 : sinon un vieil appareil efface la semaine)
  if (lp && rp && plans) for (const id of Object.keys(rp)) if (plans[id] === rp[id] && !rp[id].days && lp[id]?.days) plans[id] = { ...rp[id], days: lp[id].days };
  set('dietPlans', plans && Object.keys(plans).length ? plans : undefined);
  // Aliments perso : union, sauf ceux retirés sur l'un ou l'autre appareil (dietFoodsGone, union lui aussi)
  const gone = cleanDietFoodsGone([...(take && Array.isArray(remoteDoc.dietFoodsGone) ? remoteDoc.dietFoodsGone : []), ...(Array.isArray(local.dietFoodsGone) ? local.dietFoodsGone : [])]);
  set('dietFoodsGone', gone.length ? gone : undefined);
  const lf = Array.isArray(local.dietFoods) ? local.dietFoods : [];
  const rf = take && Array.isArray(remoteDoc.dietFoods) ? remoteDoc.dietFoods : [];
  const foods = cleanDietFoods((remoteFirst ? [...rf, ...lf] : [...lf, ...rf]).filter(x => !gone.includes(x?.id)));
  set('dietFoods', foods.length ? foods : undefined);
  const alive = id => typeof id === 'string' && plans?.[id] && !plans[id].archived;
  set('dietActive', alive(local.dietActive) ? local.dietActive : take && alive(remoteDoc.dietActive) ? remoteDoc.dietActive : undefined);
}
const SYNC_DIET_ALL_KEYS = [...SYNC_DIET_CONSENT_KEYS, 'dietConsent'];
// Empreinte d'un plan (forme nettoyée : la même des deux côtés) et empreintes de tous les plans d'un profil
function dietPlanHash(p) { const c = cleanDietPlan(p); return c ? syncHash(c) : null; }
function dietPlanHashes(plans) {
  const out = {};
  if (plans && typeof plans === 'object' && !Array.isArray(plans)) for (const id of Object.keys(plans)) { const h = dietPlanHash(plans[id]); if (h) out[id] = h; }
  return out;
}
// Défis : la version de l'appareil et celle du compte réunies (rien de perdu d'un côté ni de l'autre)
// Défis 30 ou 60 jours finis entre-temps : fermés aussitôt (defiCloseFinished)
function mergeDefisProfile(d, local, remoteDoc, now = Date.now()) {
  const m = mergeDefis(local.defis, remoteDoc.defis, now);
  if (Object.keys(m).length) d.defis = m; else delete d.defis;
  defiCloseFinished(d, now);
  const r = mergeDefisRecap(local.defisRecap, remoteDoc.defisRecap);
  if (r) d.defisRecap = r; else delete d.defisRecap;
}
// Choix datés (SYNC_CHOICE_KEYS) : le plus récent des deux, jamais effacé par un compte qui ne l'a pas
function mergeChoiceProfile(d, local, remoteDoc) {
  const v = mergeDesign(local.design, remoteDoc.design);
  if (v) d.design = v; else delete d.design;
  planAliasesStore(d, mergePlanAliases(local, remoteDoc));
}

// ── Programmes : fusion à trois voies (erreur 50, deux appareils du même compte) ──
// Exercice ajouté sur l'iPad, séance faite hors ligne sur l'iPhone : la séance touche le programme (délais, dernière
// charge), le profil est « modifié des deux côtés » et le programme entier d'un appareil écrasait celui de l'autre.
// Base commune : meta.progBase, les programmes et Mes programmes tels qu'ils sont sur le compte à la dernière synchro
// (noteServerProfile), au nom du compte (meta est rangé par compte, mdlf_sync_<id>, et la base porte son identifiant).
// Avec elle, chaque différence est attribuée au côté qui l'a faite : ajouté d'un côté (absent de la base) → gardé ;
// supprimé d'un côté et inchangé de l'autre → supprimé ; modifié des deux côtés → le côté qui gagne déjà (remoteWins) ;
// ordre : celui du côté qui l'a changé. Sans base sûre (premier lien, appareil d'avant ce champ, base illisible) :
// la règle d'avant, programme entier, sans risque de doublon (les exercices par défaut ont un identifiant tiré au
// hasard sur chaque appareil : sans base, rien ne dit que deux « Développé couché » sont le même).
// Valeurs que l'appareil recalcule depuis son historique (recomputePRFromHistory) : ne comptent pas comme une
// modification, et ne sont pas gardées dans la base
const PROG_DERIVED = ['lastWeight', 'lastReps', 'pr', 'est1RM'];
const isPlainObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
function progStrip(programmes) {
  return JSON.parse(JSON.stringify(programmes ?? null, (k, v) => (PROG_DERIVED.includes(k) ? undefined : v)));
}
const sameStripped = (a, b) => stableJson(progStrip(a)) === stableJson(progStrip(b));
// Listes de séances des programmes modifiables (séances perso : customSessions ; programmes créés : userProgrammes[id].sessions),
// par identifiant de programme (celui de doc.programmes) : { custom: {...}, u_x: {...} }
function progSessionLists(doc) {
  const out = {};
  if (isPlainObj(doc.customSessions)) out.custom = doc.customSessions;
  if (isPlainObj(doc.userProgrammes)) {
    for (const [id, up] of Object.entries(doc.userProgrammes)) if (isPlainObj(up?.sessions)) out[id] = up.sessions;
  }
  return JSON.parse(JSON.stringify(out));
}
const progBaseHash = b => syncHash({ programmes: b.programmes, myProgrammes: b.myProgrammes, sessions: b.sessions });
// Base enregistrée en même temps que l'empreinte du profil du compte (meta.profileHash) : partout où l'appareil sait
// ce qu'il y a sur le compte (identique, reçu, envoyé). ph : l'empreinte qu'elle accompagne. Une version d'avant ce
// champ (retour arrière de l'app) met à jour meta.profileHash sans toucher la base : périmée, elle est refusée
function noteServerProfile(meta, doc, hash = syncHash(doc)) {
  meta.profileHash = hash; meta.profileCore = profileCoreHash(doc); meta.dietPlans = dietPlanHashes(doc.dietPlans);
  const p = { programmes: isPlainObj(doc.programmes) ? progStrip(doc.programmes) : {}, myProgrammes: Array.isArray(doc.myProgrammes) ? doc.myProgrammes.slice() : null,
    sessions: progSessionLists(doc) };
  meta.progBase = { u: meta.userId ?? null, ph: hash, h: progBaseHash(p), ...p };
}
// Base sûre ou null : même compte, notée avec l'empreinte du compte que connaît cet appareil (sinon périmée : une
// version d'avant a synchronisé entre-temps), empreinte intacte (stockage abîmé, état d'une autre version : on ne s'en
// sert pas). null ramène à la règle d'avant (programme entier)
function progBaseOf(meta) {
  const b = meta?.progBase;
  if (!isPlainObj(b) || !isPlainObj(b.programmes) || !isPlainObj(b.sessions) || (b.u ?? null) !== (meta.userId ?? null)) return null;
  if (typeof b.ph !== 'string' || b.ph !== meta.profileHash) return null;
  try { return b.h === progBaseHash(b) ? b : null; } catch { return null; }
}
// Valeur à trois voies : changée d'un seul côté → ce côté ; des deux → le gagnant. Objets : clé par clé. newest :
// délais des séances (timers, dates) changés des deux côtés, le plus récent
function merge3Value(b, l, r, remoteWins, newest = false) {
  const eq = (x, y) => stableJson(x) === stableJson(y);
  if (eq(l, r) || eq(r, b)) return l;
  if (eq(l, b)) return r;
  if (isPlainObj(b) && isPlainObj(l) && isPlainObj(r)) {
    const out = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const v = merge3Value(b[k], l[k], r[k], remoteWins, newest);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (newest && typeof l === 'number' && typeof r === 'number') return Math.max(l, r);
  return remoteWins ? r : l;
}
// Liste à trois voies, éléments reconnus par keyOf (identifiant d'exercice, ou l'identifiant lui-même pour Mes
// programmes). null si une liste a un élément sans clé ou en double : l'appelant garde alors la règle d'avant.
// pick(b, l, r) : élément présent des deux côtés
function merge3List(b, l, r, keyOf, remoteWins, pick) {
  const index = xs => {
    const m = new Map();
    for (const x of xs) { const k = keyOf(x); if (typeof k !== 'string' || !k || m.has(k)) return null; m.set(k, x); }
    return m;
  };
  const bm = index(b), lm = index(l), rm = index(r);
  if (!bm || !lm || !rm) return null;
  const keep = new Map();
  for (const k of new Set([...lm.keys(), ...rm.keys()])) {
    const inL = lm.has(k), inR = rm.has(k);
    if (inL && inR) keep.set(k, pick(bm.get(k), lm.get(k), rm.get(k)));
    else if (!bm.has(k)) keep.set(k, inL ? lm.get(k) : rm.get(k));                 // ajouté d'un seul côté
    else {                                                                            // supprimé d'un côté
      const other = inL ? lm.get(k) : rm.get(k);
      if (!sameStripped(other, bm.get(k))) keep.set(k, other);                       // modifié de l'autre : gardé
    }
  }
  // Ordre : celui du côté qui l'a changé (éléments communs aux trois), puis les éléments de l'autre côté placés après
  // leur voisin d'avant
  const common = xs => xs.map(keyOf).filter(k => bm.has(k) && lm.has(k) && rm.has(k)).join('\n');
  const [first, second] = common(l) === common(b) ? [r, l] : common(r) === common(b) ? [l, r] : remoteWins ? [r, l] : [l, r];
  const order = first.map(keyOf).filter(k => keep.has(k));
  second.forEach((x, i) => {
    const k = keyOf(x);
    if (!keep.has(k) || order.includes(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const p = order.indexOf(keyOf(second[j])); if (p >= 0) { at = p + 1; break; } }
    order.splice(at, 0, k);
  });
  return order.map(k => keep.get(k));
}
// Supersets après la fusion : les membres d'un même groupe réunis à la place du premier (un exercice ajouté de l'autre
// côté ne coupe jamais un groupe en deux), puis les groupes d'un seul exercice défaits (ssNormalize)
function ssRegroupMerged(xs) {
  const out = [], done = new Set();
  for (const ex of xs) {
    const id = ssId(ex);
    if (!id) { out.push(ex); continue; }
    if (done.has(id)) continue;
    done.add(id);
    out.push(...xs.filter(e => ssId(e) === id));
  }
  return ssNormalize(out.map(e => ({ ...e })));   // copies : ssNormalize retire ss en place, jamais sur le document reçu
}
// Un exercice des deux côtés : modifié d'un seul côté → ce côté, des deux → le gagnant. Les valeurs recalculées ici
// (PROG_DERIVED) restent celles de cet appareil
function merge3Exercise(b, l, r, remoteWins) {
  const win = b && sameStripped(l, b) ? r : b && sameStripped(r, b) ? l : sameStripped(l, r) ? l : remoteWins ? r : l;
  if (win === l) return l;
  const out = { ...win };
  for (const k of PROG_DERIVED) if (k in l) out[k] = l[k]; else delete out[k];
  return out;
}
// Un programme des deux côtés, avec sa base : séance par séance, exercice par exercice ; le reste (délais, consigne,
// séances passées à la main) clé par clé. null si une liste est illisible (règle d'avant pour ce programme)
function merge3Programme(b, l, r, remoteWins) {
  if (![b, l, r].every(p => isPlainObj(p) && isPlainObj(p.exercises))) return null;
  const { exercises: be, ...bRest } = b, { exercises: le, ...lRest } = l, { exercises: re, ...rRest } = r;
  const rest = {};
  for (const k of new Set([...Object.keys(lRest), ...Object.keys(rRest)])) {
    const v = merge3Value(bRest[k], lRest[k], rRest[k], remoteWins, k === 'timers');
    if (v !== undefined) rest[k] = v;
  }
  const exercises = {};
  for (const cat of new Set([...Object.keys(le), ...Object.keys(re)])) {
    const bl = Array.isArray(be[cat]) ? be[cat] : [], ll = le[cat], rl = re[cat];
    if (Array.isArray(ll) && Array.isArray(rl)) {
      const m = merge3List(bl, ll, rl, e => e?.id, remoteWins, (x, y, z) => merge3Exercise(x, y, z, remoteWins));
      if (!m) return null;
      exercises[cat] = ssRegroupMerged(m);
    } else {
      // Séance présente d'un seul côté : ajoutée → gardée ; supprimée de l'autre sans que celui-ci la change → supprimée
      const one = ll !== undefined ? ll : rl;
      if (!(cat in be) || !sameStripped(one, be[cat])) exercises[cat] = one;
    }
  }
  return { ...rest, exercises: progDedupe(exercises, be, remoteWins) };
}
// Un exercice une seule fois par programme après la fusion : déplacé d'une séance à l'autre d'un côté et modifié de
// l'autre, il serait gardé aux deux places. Gardé là où il n'était pas dans la base (le déplacement), sinon à sa première
// place, avec la modification de l'autre place (merge3Exercise) ; son groupe de superset reste celui de sa place
function progDedupe(exercises, baseEx, remoteWins) {
  const baseOf = new Map();
  for (const [cat, xs] of Object.entries(isPlainObj(baseEx) ? baseEx : {})) {
    if (Array.isArray(xs)) for (const e of xs) if (typeof e?.id === 'string' && !baseOf.has(e.id)) baseOf.set(e.id, { cat, e });
  }
  const at = new Map(), all = new Map();
  for (const [cat, xs] of Object.entries(exercises)) {
    if (!Array.isArray(xs)) continue;
    for (const e of xs) {
      const id = e?.id;
      if (typeof id !== 'string' || !id) continue;
      all.set(id, [...(all.get(id) || []), e]);
      const prev = at.get(id), home = baseOf.get(id)?.cat;
      if (prev === undefined || (prev.cat === home && cat !== home)) at.set(id, { cat, e });
    }
  }
  if ([...all.values()].every(xs => xs.length < 2)) return exercises;
  const out = {};
  for (const [cat, xs] of Object.entries(exercises)) {
    if (!Array.isArray(xs)) { out[cat] = xs; continue; }
    const kept = [];
    for (const e of xs) {
      const id = e?.id;
      if (typeof id !== 'string' || !id || (all.get(id) || []).length < 2) { kept.push(e); continue; }
      const pick = at.get(id);
      if (pick.cat !== cat || pick.e !== e || kept.some(k => k?.id === id)) continue;
      let v = e;
      for (const o of all.get(id)) if (o !== e) v = merge3Exercise(baseOf.get(id)?.e, v, o, remoteWins);
      const one = { ...v };
      if (e.ss !== undefined) one.ss = e.ss; else delete one.ss;
      kept.push(one);
    }
    out[cat] = kept.length === xs.length && kept.every((k, i) => k === xs[i]) ? xs : ssNormalize(kept.map(k => ({ ...k })));
  }
  return out;
}
// Programmes modifiés des deux côtés : à trois voies avec la base, sinon programme entier (règle d'avant)
function mergeProgrammes(local, remote, base, remoteWins) {
  const out = remoteWins ? { ...local, ...remote } : { ...remote, ...local };
  if (!base) return out;
  for (const id of Object.keys(remote)) {
    if (!Object.hasOwn(local, id) || !Object.hasOwn(base.programmes, id)) continue;
    const m = merge3Programme(base.programmes[id], local[id], remote[id], remoteWins);
    if (m) out[id] = m;
  }
  return out;
}

// Séances des programmes modifiables (erreur 50, suite) : leur liste (séances perso : customSessions ; programmes créés :
// userProgrammes[id].sessions) fusionnée à trois voies comme les exercices, puis les exercices accordés à cette liste. Une
// séance supprimée sur l'iPad ne revient pas vide sur l'iPhone, une séance ajoutée sur l'iPad n'y est pas perdue.
// - présente des deux côtés : merge3Value (nom, couleur changés d'un seul côté → ce côté) ;
// - d'un seul côté, absente de la base : ajoutée, gardée ;
// - d'un seul côté, dans la base : supprimée de l'autre, supprimée ici aussi, sauf si le côté qui l'a encore l'a modifiée
//   (nom, couleur, exercices). Une séance faite ne touche que délais et dernières charges : elle ne la garde pas.
// Ensuite : exercices, délais et récupération d'une séance retirée de la liste effacés (aucun orphelin) ; une séance
// gardée sans exercices fusionnés reprend ceux du côté qui l'a (cet appareil d'abord) ; chaque exercice une fois.
// d : données déjà fusionnées ; local, remote : valeurs d'avant la fusion (jamais modifiées) ; base : progBaseOf
function mergeProgSessions(d, local, remote, base, remoteWins) {
  const ls = progSessionLists(local), rs = progSessionLists(remote);
  const exOf = (doc, id, cat) => doc.programmes?.[id]?.exercises?.[cat];
  for (const id of new Set([...Object.keys(ls), ...Object.keys(rs)])) {
    const b = base.sessions[id], l = ls[id], r = rs[id];
    if (!isPlainObj(b) || !isPlainObj(l) || !isPlainObj(r)) continue;   // sans base ou d'un seul côté : règle d'avant
    const sessions = {};
    for (const cat of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (cat in l && cat in r) {
        const v = merge3Value(b[cat], l[cat], r[cat], remoteWins);
        if (v !== undefined) sessions[cat] = v;
        continue;
      }
      const [side, doc] = cat in l ? [l, local] : [r, remote];
      const changed = stableJson(side[cat]) !== stableJson(b[cat]) || !sameStripped(exOf(doc, id, cat), exOf(base, id, cat));
      if (!(cat in b) || changed) sessions[cat] = side[cat];
    }
    if (id === 'custom') d.customSessions = sessions;
    else if (isPlainObj(d.userProgrammes?.[id])) d.userProgrammes = { ...d.userProgrammes, [id]: { ...d.userProgrammes[id], sessions } };
    else continue;
    const p = d.programmes?.[id];
    if (!isPlainObj(p) || !isPlainObj(p.exercises)) continue;
    const next = { ...p, exercises: { ...p.exercises } };
    const perCat = ['exercises', 'timers', 'cooldowns', 'skipped'].filter(k => isPlainObj(next[k]));
    for (const k of perCat) if (k !== 'exercises') next[k] = { ...next[k] };
    for (const cat of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (!(cat in sessions)) for (const k of perCat) delete next[k][cat];
    }
    for (const cat of Object.keys(sessions)) {
      if (Array.isArray(next.exercises[cat])) continue;
      const own = exOf(local, id, cat) ?? exOf(remote, id, cat);
      next.exercises[cat] = Array.isArray(own) ? JSON.parse(JSON.stringify(own)) : [];
    }
    next.exercises = progDedupe(next.exercises, base.programmes[id]?.exercises, remoteWins);
    if (isPlainObj(next.skipped) && !Object.keys(next.skipped).length) delete next.skipped;
    d.programmes = { ...d.programmes, [id]: next };
  }
}

// Programme ppl par défaut jamais touché sur cet appareil (aucune séance ppl, exercices et délais d'usine ; les
// identifiants d'exercices, tirés au hasard, ne comptent pas). Au premier lien, il n'est pas ajouté à Mes programmes
// du compte qui ne l'a pas
function pplUntouched(d) {
  if ((d.history || []).some(h => h?.programme === 'ppl')) return false;
  const strip = p => JSON.stringify(p, (k, v) => k === 'id' ? undefined : v);
  return !d.programmes?.ppl || strip(d.programmes.ppl) === strip(makeProgData('ppl'));
}

function applyRemoteProfile(d, remote, meta) {
  if (!remote?.doc || typeof remote.doc !== 'object') return false;
  if (meta.profileAt && remote.updated_at && remote.updated_at <= meta.profileAt) return false;
  meta.profileAt = remote.updated_at || meta.profileAt;
  const doc = profilePayload(remote.doc);
  // Profil local sous la forme qui part sur le serveur (garde de taille : plans diète ou défis trop lourds restés ici).
  // Comparé au document complet, un profil de plus de 900 Ko semblait toujours « modifié ici » et cet appareil
  // annulait les réglages changés ailleurs
  const localServerDoc = profilePayloadForServer(d).doc;
  const remoteHash = syncHash(doc), localHash = syncHash(localServerDoc);
  if (localHash === remoteHash) { noteServerProfile(meta, doc, remoteHash); return false; }
  const localDiet = Object.fromEntries(SYNC_DIET_ALL_KEYS.map(k => [k, d[k]]));
  const localDefis = { defis: d.defis, defisRecap: d.defisRecap };
  const localChoice = { design: d.design, planAliases: d.planAliases, planAliasesAt: d.planAliasesAt };
  const blank = isBlankData(d);
  const before = Object.fromEntries(Object.entries(d.userProgrammes || {}).filter(([, up]) => Array.isArray(up?.order)).map(([k, up]) => [k, up.order.slice()]));
  // Inchangé ici : empreinte égale, ou égale sans l'ordre des séances ajouté par une version précédente,
  // ou égale sans la version de l'app (SYNC_PROFILE_VOLATILE : notée au démarrage, avant la synchro)
  const localDoc = localServerDoc, localCore = profileCoreHash(localDoc);
  const unchangedHere = meta.profileHash === localHash
    || (meta.profileHash != null && (meta.profileHash === profileHashBeforeOrder(localDoc) || meta.profileHash === localCore))
    || (meta.profileCore != null && meta.profileCore === localCore);
  if (blank || unchangedHere) {
    // Appareil vierge : ses clés ne sont que les valeurs par défaut, copie exacte (Mes programmes se
    // reconstruit alors depuis l'historique du compte, cleanMyProgrammes)
    // La version de l'app reste celle de cet appareil (elle partira au prochain envoi)
    const ownVersion = Object.fromEntries(SYNC_PROFILE_VOLATILE.filter(k => d[k] !== undefined).map(k => [k, d[k]]));
    // Nutrition : jamais recopiée telle quelle (ni effacée parce que le compte ne l'a pas) : mergeDietProfile
    for (const k of SYNC_PROFILE_KEYS) {
      if (SYNC_DIET_ALL_KEYS.includes(k) || SYNC_DEFIS_KEYS.includes(k) || SYNC_CHOICE_KEYS.includes(k)) continue;
      if (k in doc) d[k] = doc[k]; else if (blank || SYNC_ABSENT_IS_CHOICE.includes(k)) delete d[k];
    }
    Object.assign(d, ownVersion);
    keepLocalOrders(d, before);
    mergeDietProfile(d, localDiet, remote.doc, true, meta.dietPlans || null);
    mergeDefisProfile(d, localDefis, remote.doc);
    mergeChoiceProfile(d, localChoice, remote.doc);
    noteServerProfile(meta, doc, remoteHash);
    return true;
  }
  const remoteWins = meta.profileHash == null;
  const pplFresh = remoteWins && pplUntouched(d);   // lu avant que les programmes du compte ne le remplacent
  // Base commune (fusion à trois voies) : jamais au premier lien, où le compte gagne et rien n'est commun
  const base = remoteWins ? null : progBaseOf(meta);
  const localProg = { programmes: d.programmes, userProgrammes: d.userProgrammes, customSessions: d.customSessions };   // avant la fusion
  for (const [k, v] of Object.entries(doc)) {
    if (SYNC_DIET_ALL_KEYS.includes(k) || SYNC_DEFIS_KEYS.includes(k) || SYNC_CHOICE_KEYS.includes(k)) continue;
    const both = SYNC_UNION_KEYS.includes(k) && v && typeof v === 'object' && d[k] && typeof d[k] === 'object';
    // Mes programmes, premier lien seulement : la liste des deux côtés réunie (un programme créé ici avant la connexion
    // reste dans la liste). Ensuite, la version locale gagne comme les autres réglages : un programme retiré ici ne
    // revient pas
    if (remoteWins && k === 'myProgrammes' && Array.isArray(v) && Array.isArray(d[k])) {
      const skipPpl = pplFresh && !v.includes('ppl');
      d[k] = [...new Set([...v, ...d[k].filter(id => !(skipPpl && id === 'ppl'))])];
    }
    // Ensuite, avec la base : à trois voies (ajouté ou retiré d'un seul côté, ordre du côté qui l'a changé)
    else if (base && Array.isArray(base.myProgrammes) && k === 'myProgrammes' && Array.isArray(v) && Array.isArray(d[k])) {
      d[k] = merge3List(base.myProgrammes, d[k], v, id => id, remoteWins, (b, l) => l) || d[k];
    }
    else if (both && k === 'programmes') d[k] = mergeProgrammes(d[k], v, base, remoteWins);
    else if (both) d[k] = remoteWins ? { ...d[k], ...v } : { ...v, ...d[k] };
    else if (remoteWins || d[k] === undefined) d[k] = v;
  }
  // Listes des séances (userProgrammes, customSessions) : à trois voies avec la base, exercices accordés à la liste
  if (base) mergeProgSessions(d, localProg, doc, base, remoteWins);
  keepLocalOrders(d, before);
  mergeDietProfile(d, localDiet, remote.doc, remoteWins, meta.dietPlans || null);
  mergeDefisProfile(d, localDefis, remote.doc);
  mergeChoiceProfile(d, localChoice, remote.doc);
  // Empreinte du compte : le résultat de la fusion, différent, partira au prochain envoi
  noteServerProfile(meta, doc, remoteHash);
  return true;
}
