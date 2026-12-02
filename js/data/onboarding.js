// ═══════════════════════════════════════════════════════════
//  Premier lancement : logique pure des trois questions (sans écran)
//
//  Où ? Combien de fois par semaine ? Quel niveau ? → un programme intégré (PROGRAMMES), la phrase qui
//  explique ce choix et les séances en clair. Les écrans sont dans js/features/onboarding.js.
// ═══════════════════════════════════════════════════════════
'use strict';

// Lieu : filtre de matériel de la feuille d'ajout d'exercice (data.exEquip, ids d'EQUIPMENT)
const ONB_PLACES = {
  salle:    { label: t('onboarding.placeGym'),       sub: t('onboarding.placeGymSub'),       equip: 'all' },
  halteres: { label: t('onboarding.placeDumbbells'), sub: t('onboarding.placeDumbbellsSub'), equip: 'halteres' },
  rien:     { label: t('onboarding.placeNone'),      sub: t('onboarding.placeNoneSub'),      equip: 'aucun' },
};
// Séances par semaine : la réponse devient aussi l'objectif de la carte « Cette semaine » de l'accueil (data.weeklyGoal)
const ONB_FREQS = [
  { n: 2, label: t('onboarding.freqTimes', { n: 2 }) },
  { n: 3, label: t('onboarding.freqTimes', { n: 3 }) },
  { n: 4, label: t('onboarding.freqTimes', { n: 4 }) },
  { n: 5, label: t('onboarding.freqOrMore', { n: 5 }) },
];
const ONB_LEVELS = {
  debutant: { label: t('onboarding.levelBeginner'), sub: t('onboarding.levelBeginnerSub') },
  confirme: { label: t('onboarding.levelTrained'),  sub: t('onboarding.levelTrainedSub') },
  // Ouvre le Sur mesure (niveau « reprise », limites à cocher) ; le programme conseillé reste celui d'un débutant
  reprise:  { label: t('onboarding.levelReturning'), sub: t('onboarding.levelReturningSub') },
};
// Réponses qui comptent comme un débutant pour le choix du programme et data.level
const ONB_GENTLE = ['debutant', 'reprise'];

// Programme conseillé, parmi les programmes intégrés seulement.
// - Sans matériel : Maison, le seul programme au poids du corps.
// - Haltères : Maison haltères, quel que soit le reste. Le filtre de matériel ne touche que la feuille
//   d'ajout d'exercice : Full Body ou Upper / Lower garderaient squat barre, presse et poulies.
// - En salle, la fréquence décide, le niveau départage :
//     qui débute ou reprend : Full Body quelle que soit la fréquence (regard neuf du 16/11 : Upper / Lower et PPL
//              commencent par le squat barre et durent 55 à 70 min). Full Body : machines et haltères d'abord,
//              une seule séance à retenir, environ 45 min ;
//     sinon, 2 fois : Full Body, seul moyen de travailler chaque muscle deux fois en deux séances ;
//            3 fois : PPL (plus de volume par muscle, une fois par semaine chacun) ;
//            4 fois : Upper / Lower, chaque muscle deux fois par semaine ;
//            5 fois ou plus : PPL (le cycle de trois repasse dans la semaine, chaque muscle presque deux fois).
//   Bro Split et Arnold Split ne sont jamais proposés d'office : un muscle une fois par semaine,
//   avec beaucoup de séances. Ils restent dans « Voir les autres programmes ».
// Réponse inconnue ou absente : la valeur la plus courante (salle, 3 fois, déjà entraîné).
function recommendProgramme({ place, perWeek, level } = {}) {
  if (place === 'rien') return 'maison';
  if (place === 'halteres') return 'maison_halteres';
  const n = Math.max(2, Math.min(5, parseInt(perWeek, 10) || 3));
  if (ONB_GENTLE.includes(level) || n === 2) return 'fullbody';
  return n === 4 ? 'upper_lower' : 'ppl';
}

// Pourquoi ce programme, en une ou deux phrases (écran de résultat, catalogue « Tous les programmes »).
// orMore : 5 se lit « 5 séances ou plus » (réponse « 5 fois ou plus »), pas dans le catalogue
function recommendReason(id, { perWeek, level, orMore = true } = {}) {
  const n = Math.max(2, Math.min(5, parseInt(perWeek, 10) || 3));
  const times = n >= 5 && orMore ? t('onboarding.reasonTimesMore', { n: 5 }) : t('onboarding.reasonTimes', { n });
  const beginner = ONB_GENTLE.includes(level);
  switch (id) {
    case 'fullbody':
      return t(beginner ? 'onboarding.reasonFullbodyBeginner' : 'onboarding.reasonFullbody', { times });
    case 'upper_lower':
      return t('onboarding.reasonUpperLower', { times });
    case 'ppl':
      return t(n >= 5 ? 'onboarding.reasonPpl5' : 'onboarding.reasonPpl', { times });
    case 'maison':
      return t('onboarding.reasonHome', { times });
    case 'maison_halteres':
      return t('onboarding.reasonHomeDumbbells', { times });
    // Jamais conseillés par les questions, décrits dans le catalogue (js/data/my-programmes.js)
    case 'bro':
      return t('onboarding.reasonBro', { times });
    case 'arnold':
      return t('onboarding.reasonArnold', { times });
    default:
      return '';
  }
}

// Séances d'un programme intégré pour l'écran de résultat : { cat, label, plain, muscles, color }
// plain : traduction du nom quand il est en anglais, sinon '' ; muscles en minuscules, séparés par « · »
function programmePreview(id) {
  const p = PROGRAMMES[id];
  if (!p) return [];
  return Object.entries(p.sessions).map(([cat, s]) => ({
    cat, label: s.label, color: s.color,
    plain: SESSION_PLAIN[cat] && SESSION_PLAIN[cat] !== s.label ? SESSION_PLAIN[cat] : '',   // « Jambes » du Bro Split : déjà en clair
    muscles: s.desc.split(' · ').map(m => m.toLowerCase()).join(' · '),
  }));
}
