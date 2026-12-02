// ═══════════════════════════════════════════════════════════
//  Programmes intégrés et bibliothèque d'exercices
// ═══════════════════════════════════════════════════════════
'use strict';

// Noms en français (juges du 26/11 : « PPL », « Full Body », « Bro Split », du jargon de salle pour une débutante) ;
// alias : le nom courant en salle et dans Hevy ou Strong, écrit en petit sous le nom (catalogue, fiche, premier lancement)
const PROGRAMMES = {
  ppl: {
    name: 'Pousser, tirer, jambes', alias: 'PPL', desc: 'Pousser · Tirer · Jambes', icon: icon('dumbbell'),
    sessions: {
      push: { label: 'Push', desc: 'Pectoraux · Épaules · Triceps', color: 'var(--orange)' },
      pull: { label: 'Pull', desc: 'Dos · Biceps · Trapèzes',       color: 'var(--indigo)' },
      legs: { label: 'Legs', desc: 'Quadriceps · Ischio · Mollets', color: 'var(--teal)' },
    },
    defaults: {
      push: [['Développé couché haltères',4],['Développé incliné haltères',3],['Écarté haltères plat',3],['Développé militaire haltères',4],['Élévations latérales',4],['Extension triceps poulie haute',3]],
      pull: [['Rowing haltère unilatéral',4],['Tirage vertical prise large',4],['Tirage horizontal câble',3],['Curl biceps haltères',3],['Curl marteau',3]],
      legs: [['Squat barre',4],['Presse à cuisses',4],['Fentes marchées haltères',3],['Leg curl machine',3],['Extension quadriceps',3],['Mollets debout',4]],
    },
  },
  upper_lower: {
    name: 'Haut et bas du corps', alias: 'Upper / Lower', desc: 'Haut · Bas du corps', icon: icon('dumbbell'),
    sessions: {
      upper: { label: 'Upper', desc: 'Pecs · Dos · Épaules · Bras',              color: 'var(--orange)' },
      lower: { label: 'Lower', desc: 'Quadriceps · Ischio · Mollets · Fessiers', color: 'var(--indigo)' },
    },
    defaults: {
      upper: [['Développé couché haltères',4],['Tirage vertical prise large',4],['Rowing haltère unilatéral',3],['Développé militaire haltères',3],['Curl biceps haltères',3],['Extension triceps poulie haute',3]],
      lower: [['Squat barre',4],['Presse à cuisses',4],['Fentes marchées haltères',3],['Leg curl machine',3],['Extension quadriceps',3],['Mollets debout',4]],
    },
  },
  fullbody: {
    name: 'Corps entier', alias: 'Full Body', desc: 'Tout le corps à chaque séance · 3×/semaine', icon: icon('dumbbell'),
    sessions: {
      fullbody: { label: 'Full Body', desc: 'Jambes · Dos · Pectoraux · Bras', color: 'var(--teal)' },
    },
    defaults: {
      // Conseillé à qui débute ou reprend (js/data/onboarding.js) : machines et haltères, pas de barre libre,
      // 15 séries, environ 45 min. Changé le 17/11 (squat barre en premier, 21 séries) : seuls les programmes
      // activés ensuite le prennent, les exercices sont copiés à l'activation (makeProgData)
      fullbody: [['Presse à cuisses',3],['Développé couché machine',3],['Tirage vertical prise large',3],['Développé militaire haltères',2],['Leg curl machine',2],['Curl biceps haltères',2]],
    },
  },
  bro: {
    name: 'Un muscle par jour', alias: 'Bro Split', desc: 'Un muscle par jour : pecs, dos, épaules, bras, jambes', icon: icon('dumbbell'),
    sessions: {
      chest:     { label: 'Pecs',      desc: 'Pectoraux',           color: 'var(--orange)' },
      back:      { label: 'Dos',       desc: 'Dos · Trapèzes',       color: 'var(--indigo)' },
      shoulders: { label: 'Épaules',   desc: 'Épaules',             color: 'var(--yellow)' },
      arms:      { label: 'Bras',      desc: 'Biceps · Triceps',    color: 'var(--purple)' },
      legs:      { label: 'Jambes',    desc: 'Quadriceps · Ischio', color: 'var(--teal)' },
    },
    defaults: {
      chest:     [['Développé couché haltères',4],['Développé incliné haltères',4],['Écarté haltères plat',3],['Dips',3]],
      back:      [['Tractions pronation',4],['Tirage vertical prise large',4],['Rowing barre',4],['Rowing haltère unilatéral',3]],
      shoulders: [['Développé militaire haltères',4],['Élévations latérales',4],['Élévations frontales',3],['Oiseau (élévations arrière)',3]],
      arms:      [['Curl biceps haltères',4],['Curl marteau',3],['Extension triceps poulie haute',4],['Extension triceps unilatéral',3]],
      legs:      [['Squat barre',4],['Presse à cuisses',4],['Fentes marchées haltères',3],['Leg curl machine',3],['Extension quadriceps',3],['Mollets debout',4]],
    },
  },
  arnold: {
    name: 'Muscles par deux', alias: 'Arnold Split', desc: 'Pecs+Dos · Épaules+Bras · Jambes', icon: icon('dumbbell'),
    sessions: {
      chest_back:     { label: 'Pecs & Dos',       desc: 'Pectoraux · Dos',              color: 'var(--orange)' },
      shoulders_arms: { label: 'Épaules & Bras',   desc: 'Épaules · Biceps · Triceps',   color: 'var(--yellow)' },
      legs:           { label: 'Jambes',           desc: 'Quadriceps · Ischio · Mollets', color: 'var(--teal)' },
    },
    defaults: {
      chest_back:     [['Développé couché haltères',4],['Écarté haltères plat',3],['Tirage vertical prise large',4],['Rowing haltère unilatéral',4],['Tractions pronation',3]],
      shoulders_arms: [['Développé militaire haltères',4],['Élévations latérales',4],['Curl biceps haltères',3],['Curl marteau',3],['Extension triceps poulie haute',3]],
      legs:           [['Squat barre',4],['Presse à cuisses',4],['Fentes marchées haltères',3],['Leg curl machine',3],['Mollets debout',4]],
    },
  },
  // À la maison : poids du corps seul, puis haltères et banc (mêmes noms que la bibliothèque)
  maison: {
    name: 'Maison', desc: 'Poids du corps · aucun matériel', icon: icon('dumbbell'),
    sessions: {
      haut: { label: 'Haut du corps', desc: 'Pectoraux · Dos · Épaules · Bras', color: 'var(--orange)' },
      bas:  { label: 'Bas du corps',  desc: 'Quadriceps · Fessiers · Abdos',   color: 'var(--teal)' },
    },
    defaults: {
      haut: [['Pompes',4],['Rowing sous une table',4],['Pompes pike (épaules)',3],['Dips sur chaise',3],['Superman',3],['Gainage (planche)',3]],
      bas:  [['Squat poids du corps',4],['Fentes',3],['Pont fessier',4],['Mollets sur une marche',3],['Gainage latéral',3],['Grimpeur',3]],
    },
  },
  maison_halteres: {
    name: 'Maison haltères', desc: 'Haltères et banc · Pousser · Tirer · Jambes', icon: icon('dumbbell'),
    sessions: {
      push: { label: 'Push', desc: 'Pectoraux · Épaules · Triceps', color: 'var(--orange)' },
      pull: { label: 'Pull', desc: 'Dos · Biceps · Trapèzes',       color: 'var(--indigo)' },
      legs: { label: 'Legs', desc: 'Quadriceps · Ischio · Fessiers', color: 'var(--teal)' },
    },
    defaults: {
      push: [['Développé couché haltères',4],['Développé incliné haltères',3],['Développé militaire haltères',3],['Élévations latérales',3],['Extension triceps couché haltères',3]],
      pull: [['Rowing haltère unilatéral',4],['Rowing haltères buste penché',3],['Pull-over haltère',3],['Oiseau (élévations arrière)',3],['Curl biceps haltères',3],['Curl marteau',3]],
      legs: [['Squat gobelet',4],['Soulevé de terre roumain haltères',4],['Fentes bulgares',3],['Hip thrust haltère',3],['Mollets sur une marche',4]],
    },
  },
  custom: {
    name: 'Perso', desc: 'Séances personnalisées', icon: icon('pencil'),
    sessions: {}, defaults: {},
  },
};

// Noms anglais des séances, en clair. Affichage seulement : les données gardent leurs clés et leurs libellés
// (« Push »), l'historique et la synchro en dépendent. Premier lancement (programmePreview, js/data/onboarding.js)
// et partout où la place le permet (sessionTitle, js/data/accessors.js : « Pousser (Push) »)
// En anglais, le nom en clair est le nom anglais de chaque séance intégrée (« Pecs » → « Chest », « Jambes » → « Legs ») :
// sessionTitle et sessionPlainName (js/data/accessors.js) rendent alors l'anglais sans autre changement.
const SESSION_PLAIN = isEn()
  ? Object.fromEntries(['push', 'pull', 'legs', 'upper', 'lower', 'fullbody', 'chest', 'back', 'shoulders', 'arms', 'chest_back', 'shoulders_arms', 'haut', 'bas']
    .map(k => [k, t(`program.session.${k}`)]))
  : { push: 'Pousser', pull: 'Tirer', legs: 'Jambes', upper: 'Haut du corps', lower: 'Bas du corps', fullbody: 'Corps entier' };

// ── Programmes intégrés dans la langue de l'app (docs/ANGLAIS.md) ──
// PROGRAMMES garde ses textes français : le nom d'une séance part dans l'historique (label), il est copié dans les
// programmes créés à partir d'un intégré et sert à les reconnaître (sessionPlainName). On ne traduit qu'à l'affichage,
// et seulement un texte intégré resté tel quel : un nom tapé par la personne s'affiche comme elle l'a écrit.
// Textes : js/core/lang/*/programmes.js (program.name.<id>, program.desc.<id>, program.session.<clé>,
// program.sessionDesc.<id>.<clé>) ; le dictionnaire français reprend mot pour mot ceux d'ici (tests/unit/my-programmes.mjs).

// Nom affiché d'un programme : l'intégré id dans la langue de l'app, sinon name tel quel (texte brut)
function builtinProgName(id, name) {
  const p = Object.prototype.hasOwnProperty.call(PROGRAMMES, id) ? PROGRAMMES[id] : null;
  return isEn() && p && name === p.name ? t(`program.name.${id}`) : name;
}
// Nom affiché du programme id (intégré, créé ou séance libre), texte brut
function progNameShown(id) { id = id || progFocusId(); return builtinProgName(id, progMeta(id).name); }
// Description d'un programme intégré dans la langue de l'app (catalogue)
function progDescShown(id) {
  const p = PROGRAMMES[id];
  return p ? (isEn() ? t(`program.desc.${id}`) : p.desc) : '';
}
// Nom courant en salle (« PPL ») : en français sous le nom ; en anglais seulement s'il dit autre chose que le nom
function progAliasShown(id) {
  const a = PROGRAMMES[id]?.alias || '';
  return a && isEn() && a === builtinProgName(id, PROGRAMMES[id].name) ? '' : a;
}
// Nom affiché d'une séance : celui d'une séance intégrée resté tel quel (même clé, même nom, copies comprises) dans la
// langue de l'app, sinon label tel quel (texte brut)
let builtinSessionLabels = null;   // « clé\0nom » des séances intégrées
function sessionLabelShown(key, label) {
  if (!isEn()) return label;
  builtinSessionLabels ||= new Set(Object.values(PROGRAMMES).flatMap(p => Object.entries(p.sessions).map(([k, s]) => `${k}\0${s.label}`)));
  return builtinSessionLabels.has(`${key}\0${label}`) ? t(`program.session.${key}`) : label;
}
// Muscles d'une séance intégrée (« Pectoraux · Épaules · Triceps ») dans la langue de l'app, desc tel quel sinon
let builtinSessionDescs = null;    // texte français → clé du dictionnaire
function sessionDescShown(desc) {
  if (!isEn() || !desc) return desc;
  builtinSessionDescs ||= new Map(Object.entries(PROGRAMMES).flatMap(([id, p]) => Object.entries(p.sessions).map(([k, s]) => [s.desc, `program.sessionDesc.${id}.${k}`])));
  const key = builtinSessionDescs.get(desc);
  return key ? t(key) : desc;
}

// Bibliothèque : exercices déjà faits (les plus récents d'abord), puis ceux des programmes et du
// catalogue des muscles (js/data/muscles.js)
function exerciseLibrary() {
  const seen = new Map();
  // Un nom renommé de la bibliothèque (« Extension triceps poulie ») est proposé sous son nom actuel, une seule fois
  const add  = n => { if (!n) return; const k = exerciseNameKey(n); if (!seen.has(k)) seen.set(k, currentExerciseName(n)); };
  (data.history || []).slice().sort((a, b) => b.date - a.date).forEach(h => (h.exercises || []).forEach(e => add(e.name)));
  const rest = [];
  Object.values(PROGRAMMES).forEach(p => Object.values(p.defaults || {}).forEach(list => list.forEach(([n]) => rest.push(n))));
  Object.values(data.programmes || {}).forEach(p => Object.values(p.exercises || {}).forEach(list => (list || []).forEach(e => rest.push(e.name))));
  rest.push(...catalogueNames());
  rest.sort((a, b) => a.localeCompare(b, 'fr')).forEach(add);
  return [...seen.values()];
}
