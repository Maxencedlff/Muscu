// ═══════════════════════════════════════════════════════════
//  Bibliothèque d'exercices : muscles, matériel, alias, progressions
//  Données pures, lues par js/data/muscles.js (reconnaissance) et la feuille d'ajout
// ═══════════════════════════════════════════════════════════
'use strict';

// ── Bibliothèque : exercices connus et leurs muscles ─────────
// [nom, muscles principaux, muscles secondaires, matériel (EQUIPMENT), alias facultatifs séparés par « | »] ; tous les exercices de PROGRAMMES y figurent
// (vérifié par les tests unitaires). Elle complète aussi la recherche de la feuille d'ajout.
// Muscles vérifiés un par un (audit du 25/10/2026) : principal = moteur du mouvement (« Target » d'ExRx.net,
// muscle le plus activé en EMG), secondaire = synergiste notable (compté pour une demi-série). Ce sont les
// muscles par défaut : la personne peut les modifier dans l'app (après confirmation) et les rétablir
// (musclesVerified, muscles.js) ; une correction pour tous se fait ici, source à l'appui.
// Exemples de sources : développé militaire, deltoïde antérieur principal (ExRx ; Coratella 2022, Front.
// Physiol.) ; pull-over haltère, pectoral autant que grand dorsal (Marchetti et Uchida 2011, J. Appl.
// Biomech.) ; bird dog, lombaires et grand fessier bien au-dessus des abdominaux (Ekstrom 2007, JOSPT) ;
// marche latérale élastique, moyen fessier, aucun travail des adducteurs (EMG, PubMed 22845002) ; rotation
// externe haltère (L-fly), sous-épineux et petit rond rangés avec l'épaule postérieure, faute de groupe pour
// la coiffe (ExRx, « Dumbbell Lying External Rotation »), comme la rotation externe élastique ; oiseau poulie
// vis-à-vis, deltoïde postérieur, trapèze moyen en synergiste (ExRx, « Cable Rear Delt Fly »).
// Abdominaux (abs : grand droit) et obliques (obliques : oblique externe et interne) séparés le 30/10/2026 : la
// flexion du tronc (crunch, relevés de jambes, roue) reste au grand droit ; la rotation (rotations russes, bûcheron,
// crunch oblique), la flexion latérale et le gainage sur le côté vont aux obliques, qui sont les premiers en EMG
// sur le gainage latéral (Ekstrom 2007, JOSPT, « side bridge ») et la cible d'ExRx pour « Cable Twist », « Side
// Bend » et « Pallof press » (anti-rotation). La planche travaille les deux (Ekstrom 2007 : grand droit et oblique
// externe élevés, érecteurs du rachis faibles). Le transverse, profond, n'a pas de zone : il est cité dans les
// fiches « Comment faire » (vacuum, gainage, dead bug) et c'est le seul muscle du vacuum (DEEP_MUSCLES ci-dessous).
// Muscles profonds (16/11/2026) : sans zone sur le personnage (rien à colorer en surface : le transverse est sous les
// obliques et le grand droit, OpenStax 11.4) et sans compte de séries par semaine (aucune dose hebdomadaire établie
// pour lui, contrairement aux séries de Schoenfeld 2017). Un exercice qui ne vise qu'eux n'a aucun muscle principal :
// le vacuum (Urquhart 2005, EMG à fil fin : transverse avant oblique interne, grand droit peu actif ; docs/VACUUM.md).
// group : groupe de la Bibliothèque où il se range (MUSCLE_GROUPS, muscles.js).
const DEEP_MUSCLES = {
  transverse: { label: t('muscle.transverse'), long: t('muscle.transverseLong'), group: 'abdominaux' },
};
const DEEP_TARGETS = { Vacuum: ['transverse'] };
function deepMuscleLabel(id, long = false) { return (long ? DEEP_MUSCLES[id]?.long : DEEP_MUSCLES[id]?.label) || ''; }
// Noms libres qui ne visent qu'un muscle profond : vus avant MUSCLE_RULES (musclesOf, muscles.js), pour qu'un
// « Vacuum à genoux » ne colore pas le grand droit. rk : clé de règle du nom (ruleKey) ; null sans muscle profond
const DEEP_RULES = [[/vacuum|hollowing|aspiration du ventre|rentrer le ventre|drawing in/, ['transverse']]];
function deepRuleMuscles(rk) {
  const deep = DEEP_RULES.find(([re]) => re.test(rk));
  return deep ? Object.freeze({ primary: [], secondary: [], deep: deep[1], source: 'rules' }) : null;
}
// Mots de recherche des muscles profonds (searchWords) : le vacuum est trouvé par « transverse », « abdos », « ventre »
// (en anglais, aussi par « abs », « core », « stomach »)
const DEEP_WORDS = { transverse: `transverse abdominaux abdos ventre${isEn() ? ' abs abdominis core stomach' : ''}` };
function deepMuscleWords(m) { return (m?.deep || []).map(id => DEEP_WORDS[id] || ''); }
// Muscles connus : au moins un principal, ou un muscle profond (vacuum) ; sinon l'app les demande
function musclesKnown(m) { return !!(m?.primary?.length || m?.deep?.length); }
// Filtre par muscle : un muscle profond passe dans son groupe (DEEP_MUSCLES.group), seulement le groupe entier choisi
function deepInGroup(m, f) {
  return !!f?.group && !f.muscle && (m?.deep || []).some(id => DEEP_MUSCLES[id]?.group === f.group);
}
// Matériel nécessaire, pour filtrer la bibliothèque quand on s'entraîne sans salle (feuille d'ajout).
// Chaque exercice a une seule catégorie : celle du matériel le plus lourd qu'il demande.
// Ordre = ordre des filtres ; les identifiants sont repris tels quels par sanitizeData (store.js).
// short : libellé des lignes de la Bibliothèque (sous-titre tenu sur une ligne), le libellé entier sinon
const EQUIPMENT = [
  { id: 'aucun',    label: t('equip.none') },
  { id: 'halteres', label: t('equip.dumbbells'), short: t('equip.dumbbellsShort') },
  { id: 'barre',    label: t('equip.bar'), short: t('equip.barShort') },
  { id: 'elastique', label: t('equip.bands') },
  { id: 'kettlebell', label: t('equip.kettlebell') },
  { id: 'cardio',   label: t('equip.cardio') },
  { id: 'salle',    label: t('equip.gym') },
];
const EXERCISE_CATALOGUE = [
  // Pectoraux
  ['Développé couché barre',           'chest',                  'front_delts triceps', 'salle', 'bench press|dc|bp|développé couché|bench|barbell bench press|flat bench press'],
  ['Développé couché haltères',        'chest',                  'front_delts triceps', 'halteres', 'dumbbell bench press|db bench press|dumbbell bench'],
  ['Développé incliné barre',          'chest front_delts',      'triceps', 'salle', 'incline bench press|incline barbell press|incline bench|développé incliné'],
  ['Développé incliné haltères',       'chest front_delts',      'triceps', 'halteres', 'incline dumbbell press|incline dumbbell bench press|incline db press'],
  ['Développé décliné',                'chest',                  'front_delts triceps', 'salle', 'decline bench press|decline press'],
  ['Développé couché machine',         'chest',                  'front_delts triceps', 'salle', 'chest press|chest press machine|machine chest press|chest press assis|presse pectorale|presse à pectoraux'],
  // Machine convergente (Hammer Strength, iso-latérale) : les poignées se rapprochent en fin de poussée, chaque bras
  // pousse seul ; mêmes muscles que le développé couché machine (demandé par le coach Elkoue, 04/12/2026)
  ['Développé convergent',             'chest',                  'front_delts triceps', 'salle', 'développé convergent machine|converging chest press|iso-lateral chest press|iso-lateral chest press machine|iso lateral chest press|hammer strength bench|hammer strength chest press|chest press convergente'],
  ['Écarté haltères plat',             'chest',                  'front_delts', 'halteres', 'écarté haltères|écarté couché|dumbbell fly|dumbbell flyes|dumbbell flies'],
  ['Écarté poulie vis-à-vis',          'chest',                  'front_delts', 'salle', 'cable fly|crossover|écarté poulie|cable crossover|cable flyes|cable flies|écarté câble|écarté câbles'],
  ['Pec deck',                         'chest',                  'front_delts', 'salle', 'écarté machine|butterfly|peck deck|pec fly|pec dec|pec deck machine|machine fly|pec flyes'],
  ['Pompes',                           'chest',                  'front_delts triceps abs', 'aucun', 'push-up|push up'],
  ['Dips',                             'chest triceps',          'front_delts', 'barre', 'barres parallèles|chest dips|parallel bar dips|dips barres parallèles'],
  // Dos
  ['Soulevé de terre',                 'glutes hamstrings lower_back', 'quads adductors traps forearms lats', 'salle', 'deadlift|sdt|dead lift|dead-lift|conventional deadlift|barbell deadlift|soulevé de terre barre'],
  ['Tractions pronation',              'lats',                   'biceps brachialis rear_delts traps forearms', 'barre', 'pull-ups|pull up|traction|tractions prise large|wide grip pull up'],
  ['Tractions prise serrée',           'lats biceps',            'brachialis forearms traps', 'barre', 'close grip pull up'],
  ['Tirage vertical prise large',      'lats',                   'biceps brachialis rear_delts traps', 'salle', 'tirage poitrine|lat pulldown|poulie haute|pulldown|tirage nuque|tirage poulie haute|wide grip lat pulldown'],
  ['Tirage vertical prise serrée',     'lats',                   'biceps brachialis forearms traps rear_delts', 'salle', 'close grip lat pulldown|close grip pulldown|tirage vertical serré'],
  ['Tirage horizontal câble',          'lats traps',             'rear_delts biceps brachialis forearms', 'salle', 'seated row|rowing assis|tirage assis|poulie basse|tirage horizontal poulie|tirage horizontal|seated cable row|cable row|rowing poulie basse|tirage poulie basse'],
  ['Rowing barre',                     'lats traps',             'rear_delts biceps lower_back brachialis', 'salle', 'barbell row|rowing buste penché barre|bent over row|bent over barbell row|rowing barre buste penché|rowing barre penché|pendlay row'],
  ['Rowing haltère unilatéral',        'lats',                   'traps rear_delts biceps', 'halteres', 'dumbbell row|rowing un bras|one arm dumbbell row|single arm dumbbell row|rowing unilatéral|rowing 1 bras|rowing bûcheron|rowing bûcheron un bras|rowing bûcheron 1 bras'],
  ['Rowing barre T',                     'lats traps',             'rear_delts biceps brachialis lower_back', 'salle', 'rowing t-bar|t bar|t bar row'],
  ['Pull-over poulie',                 'lats',                   'chest triceps', 'salle', 'pull over|cable pullover'],
  ['Haussements d\'épaules haltères',                  'traps',                  'forearms', 'halteres', 'shrugs haltères|shrug|haussements d\'épaules|dumbbell shrug'],
  ['Extension lombaires',              'lower_back',             'glutes hamstrings', 'salle', 'hyperextension|banc lombaire|back extension'],
  ['Face pull',                        'rear_delts',             'traps side_delts', 'salle', 'tirage visage|tirage corde'],
  // Épaules
  ['Développé militaire barre',        'front_delts',            'side_delts triceps traps chest', 'salle', 'ohp|overhead press|military press|développé militaire|barbell overhead press|standing press|strict press'],
  ['Développé militaire haltères',     'front_delts',            'side_delts triceps traps chest', 'halteres', 'shoulder press haltères|dumbbell shoulder press|développé épaules haltères|seated dumbbell press'],
  ['Développé Arnold',                 'front_delts',            'side_delts triceps traps chest', 'halteres', 'arnold press|arnold|développé arnold haltères'],
  ['Élévations latérales',             'side_delts',             'traps', 'halteres', 'lateral raise|élévations latérales haltères|dumbbell lateral raise|side raise|side lateral raise'],
  ['Élévations latérales poulie',      'side_delts',             'traps', 'salle', 'cable lateral raise|élévations latérales câble'],
  ['Élévations frontales',             'front_delts',            'side_delts chest traps', 'halteres', 'front raise|élévations frontales haltères'],
  ['Oiseau (élévations arrière)',      'rear_delts',             'traps', 'halteres', 'reverse fly|élévations arrière|oiseau|oiseau haltères|rear delt fly|dumbbell reverse fly|bent over reverse fly|reverse flyes'],
  ['Oiseau poulie vis-à-vis',          'rear_delts',             'traps', 'salle', 'oiseau poulie vis a vis|oiseau poulie|reverse cable fly|cable rear delt fly'],
  ['Rotation externe haltère',         'rear_delts',             '', 'halteres', 'l-fly|l fly|lfly|dumbbell external rotation|rotation externe haltères'],
  ['Rowing menton',                    'side_delts traps',       'front_delts biceps brachialis', 'salle', 'upright row|tirage menton'],
  // Bras
  ['Curl biceps barre',                'biceps',                 'brachialis forearms', 'salle', 'curl ez|barbell curl|curl barre|curl barre ez|ez bar curl|ez curl'],
  ['Curl biceps haltères',             'biceps',                 'brachialis forearms', 'halteres', 'dumbbell curl|curl haltères'],
  ['Curl marteau',                     'brachialis biceps forearms', '',              'halteres', 'hammer curl|curl marteau haltères|curl prise neutre'],
  ['Curl pupitre',                     'biceps',                 'brachialis forearms', 'salle', 'preacher curl|larry scott|curl larry scott|pupitre'],
  ['Curl incliné',                     'biceps',                 'brachialis forearms', 'halteres', 'incline curl|incline dumbbell curl|curl incliné haltères'],
  ['Curl poulie',                      'biceps',                 'brachialis forearms', 'salle', 'cable curl|curl câble|curl poulie basse'],
  ['Curl inversé',                     'brachialis forearms',    'biceps',      'halteres', 'reverse curl|curl pronation|curl inversé barre|reverse barbell curl'],
  ['Curl concentration',               'biceps',                 'brachialis', 'halteres', 'concentration curl|curl concentré'],
  // Poulie haute (pushdown, la version standard) : reprend la fiche, l'historique et les programmes de l'ancien
  // « Extension triceps poulie » (09/11/2026), devenu son alias (RENAMED_EXERCISES ci-dessous). Poulie basse :
  // dos à la poulie basse, bras au-dessus de la tête (« extension corde au-dessus de la tête, poulie basse »,
  // Fitadium) ; la corde nuque se fait, elle, à la poulie haute, buste penché en avant.
  ['Extension triceps poulie haute',   'triceps',                '', 'salle', 'extension triceps poulie|pushdown|triceps poulie|triceps poulie haute|corde triceps|triceps pushdown|rope pushdown|extension triceps corde|cable pushdown|push down triceps'],
  ['Extension triceps poulie basse',   'triceps',                '', 'salle', 'extension triceps poulie bas|triceps poulie basse|triceps poulie bas|extension triceps poulie basse au-dessus de la tête|low cable overhead triceps extension|overhead cable triceps extension low pulley'],
  ['Extension triceps unilatéral',     'triceps',                '', 'halteres', 'extension triceps unilatérale|extension triceps un bras'],
  ['Extension nuque',                  'triceps',                '', 'halteres', 'extension nuque haltère|overhead dumbbell triceps extension|overhead dumbbell extension'],
  ['Barre au front',                   'triceps',                '', 'salle', 'skull crusher|extension triceps couché barre|barre front'],
  ['Développé couché prise serrée',    'triceps chest',          'front_delts', 'salle', 'close grip bench|close grip bench press|dc serré|développé serré|développé couché serré'],
  ['Kickback triceps',                 'triceps',                '', 'halteres', 'extension triceps buste penché|triceps kickback|kickback haltère'],
  ['Curl poignets',                    'forearms',               '', 'halteres', 'wrist curl'],
  ['Marche du fermier',                'forearms traps',         'abs obliques', 'halteres', 'farmer walk|farmer carry|farmer\'s carry'],   // gainage du tronc en marchant : grand droit et obliques (McGill 2009, JSCR, « farmer's walk »)
  // Abdominaux : flexion du tronc = grand droit (abs) ; rotation, flexion latérale et gainage sur le côté = obliques
  ['Crunch',                           'abs',                    '', 'aucun', 'crunches|crunch au sol'],
  ['Crunch poulie',                    'abs',                    '', 'salle', 'cable crunch|crunch câble'],
  ['Gainage (planche)',                'abs',                    'obliques', 'aucun', 'planche|plank|planche gainage'],   // Ekstrom 2007 : grand droit et oblique externe élevés, érecteurs du rachis faibles
  ['Relevés de jambes',                'abs',                    '', 'aucun', 'leg raise|relevés de jambes au sol|lying leg raise'],
  ['Roue abdominale',                  'abs',                    'obliques lats', 'salle', 'ab wheel|ab roller|roue abdo|roulette abdo|ab wheel rollout'],   // Escamilla 2006 : rollout, grand droit puis obliques
  ['Rotations russes',                 'obliques',               'abs', 'aucun', 'russian twist|twist russe'],   // rotation du tronc : obliques, grand droit en gainage
  ['Crunch oblique',                   'obliques',               'abs', 'aucun', 'crunch croisé|oblique crunch|crunch obliques|crunch latéral|side crunch'],   // flexion avec rotation : obliques d'abord (ExRx, « Twisting Crunch »)
  ['Crunch vélo',                      'abs obliques',           '', 'aucun', 'bicycle crunch|crunch bicyclette|crunch cycliste|crunch pédalage'],   // flexion + rotation alternées : grand droit et obliques à égalité (ACE 2001, « bicycle maneuver »)
  ['Bûcheron poulie',                  'obliques',               'abs', 'salle', 'bûcheron|bûcheron à la poulie|woodchop|wood chop|cable woodchop|cable twist|woodchopper'],   // ExRx, « Cable Twist » : cible obliques
  ['Pallof press',                     'obliques',               'abs', 'salle', 'pallof|press pallof'],   // anti-rotation : obliques (et transverse, sans zone)
  ['Flexion latérale haltère',         'obliques',               'lower_back', 'halteres', 'side bend|dumbbell side bend|flexion latérale|flexions latérales|inclinaison latérale|flexion latérale haltères'],   // ExRx, « Dumbbell Side Bend » : obliques, carré des lombes en synergiste (rangé avec les lombaires)
  ['Vacuum',                           '',                       '', 'aucun', 'stomach vacuum|vacuum abdominal|aspiration du ventre|rentrer le ventre'],   // transverse seul (DEEP_TARGETS) : grand droit peu actif (Urquhart 2005), jamais en rouge ni compté en séries
  // Jambes
  ['Squat barre',                      'quads glutes',           'adductors lower_back', 'salle', 'back squat|barbell squat|squat arrière'],
  ['Squat avant',                      'quads',                  'glutes lower_back adductors', 'salle', 'front squat|squat avant barre'],
  ['Squat gobelet',                     'quads glutes',           'adductors', 'halteres', 'goblet squat|squat goblet|squat gobelet haltère'],
  ['Squat haltères',                    'quads glutes',           'adductors hamstrings', 'halteres', 'squat haltère|squat aux haltères|squat avec haltères|dumbbell squat|squat 2 haltères'],
  ['Hack squat',                       'quads',                  'glutes', 'salle', 'squat machine|hack squats'],
  ['Presse à cuisses',                 'quads glutes',           'adductors', 'salle', 'leg press|presse|presse cuisses|presse jambes|presse à jambes|presse 45'],
  ['Presse à cuisses sumo',            'quads glutes',           'adductors', 'salle', 'presse sumo|leg press sumo|sumo leg press|wide stance leg press|presse pieds écartés|presse cuisses sumo'],
  ['Fentes marchées haltères',         'quads glutes',           'hamstrings adductors', 'halteres', 'walking lunges|fentes marchées'],
  ['Fentes bulgares',                  'quads glutes',           'hamstrings adductors', 'halteres', 'squat bulgare|bulgarian split squat|split squat|bulgarian squat|bulgare'],
  ['Extension quadriceps',             'quads',                  '', 'salle', 'leg extension|legs extension|extension jambes|extension des jambes|quad extension'],
  ['Leg curl machine',                 'hamstrings',             'calves', 'salle', 'curl ischios machine|curl jambes|leg curl assis|leg curl allongé|leg curl|hamstring curl|curl ischios|curl ischio jambiers'],
  ['Soulevé de terre roumain',         'hamstrings glutes',      'lower_back adductors', 'salle', 'rdl|romanian deadlift|jambes tendues|sdt jambes tendues|stiff leg deadlift|sldl'],
  ['Hip thrust',                       'glutes',                 'hamstrings', 'salle', 'poussée de hanches|hip trust|his trust|hipthrust|hip thrusts|barbell hip thrust'],
  ['Abducteurs machine',               'glutes',                 '', 'salle', 'abduction|hip abduction|abducteurs|abduction machine|machine abducteurs'],
  ['Adducteurs machine',               'adductors',              '', 'salle', 'adduction|adducteurs|adduction machine|machine adducteurs|hip adduction'],
  ['Mollets debout',                   'calves',                 '', 'aucun', 'calf raise|standing calf raise'],
  ['Mollets assis',                    'calves',                 '', 'salle', 'seated calf raise'],
  // Haltères et banc (à la maison)
  ['Développé au sol haltères',        'chest triceps',          'front_delts', 'halteres', 'floor press|dumbbell floor press|développé au sol'],
  ['Écarté incliné haltères',          'chest',                  'front_delts', 'halteres', 'incline dumbbell fly|incline fly|écarté incliné'],
  ['Pull-over haltère',                'chest',             'triceps lats', 'halteres', 'dumbbell pullover'],
  ['Rowing haltères buste penché',     'lats traps',             'rear_delts biceps lower_back', 'halteres', 'bent over dumbbell row|rowing deux haltères'],
  ['Extension triceps couché haltères','triceps',                '',            'halteres', 'dumbbell skull crusher|barre au front haltères|lying dumbbell triceps extension'],
  ['Soulevé de terre roumain haltères','hamstrings glutes',      'lower_back adductors',  'halteres', 'rdl haltères|jambes tendues haltères|dumbbell rdl|dumbbell romanian deadlift'],
  ['Hip thrust haltère',               'glutes',                 'hamstrings',  'halteres', 'poussée de hanches haltère|dumbbell hip thrust'],
  ['Montées sur banc haltères',                 'quads glutes',           'hamstrings',  'halteres', 'step-up haltères|step up|montées sur banc|dumbbell step up'],
  // Barre de traction et barres à dips
  ['Tractions supination',             'lats biceps',            'brachialis forearms traps',    'barre', 'chin-up|chin up'],
  ['Tractions australiennes',          'lats traps',             'rear_delts biceps', 'barre', 'rowing inversé|inverted row|australian pull-up'],
  ['Relevés de genoux suspendu',       'abs',                    'forearms',    'barre', 'knee raise|hanging knee raise|relevés de genoux|relevés de genoux à la barre'],
  // Sans matériel (poids du corps)
  ['Pompes inclinées',                 'chest',                  'front_delts triceps', 'aucun', 'pompes mains surélevées|incline push up'],
  ['Pompes déclinées',                 'chest front_delts',      'triceps abs', 'aucun', 'decline push up|pompes pieds surélevés'],
  ['Pompes diamant',                   'triceps chest',          'front_delts', 'aucun', 'pompes serrées|diamond push-up|pompes triangle'],
  ['Pompes pike (épaules)',            'front_delts',            'side_delts triceps traps chest', 'aucun', 'pike push up|pompes pike'],
  ['Dips sur chaise',                  'triceps',                'chest front_delts', 'aucun', 'bench dips|chair dips|dips banc|dips sur banc|dips entre deux bancs'],
  ['Squat poids du corps',             'quads glutes',           'adductors',   'aucun', 'air squat|bodyweight squat'],
  ['Squat sauté',                      'quads glutes',           'calves',      'aucun', 'jump squat'],
  ['Fentes',                           'quads glutes',           'hamstrings adductors', 'aucun', 'lunges|fentes avant|fentes arrière'],
  ['Chaise contre le mur',             'quads',                  'glutes',      'aucun', 'wall sit|la chaise|chaise murale|wall squat'],
  ['Pont fessier',                     'glutes',                 'hamstrings',  'aucun', 'glute bridge|hip bridge'],
  ['Pont fessier unilatéral',          'glutes',                 'hamstrings',  'aucun', 'single leg glute bridge|pont fessier une jambe'],
  ['Curl nordique',                    'hamstrings',             'glutes calves', 'aucun', 'nordic curl|nordic hamstring curl|nordic'],
  ['Mollets sur une marche',           'calves',                 '',            'aucun'],
  ['Superman',                         'lower_back',             'glutes hamstrings', 'aucun'],
  ['Gainage latéral',                  'obliques glutes',               'lower_back abs',      'aucun', 'side plank|planche latérale'],   // Ekstrom 2007 : premier exercice pour l'oblique externe, moyen fessier haut
  ['Grimpeur',                'abs',                    'quads front_delts obliques chest', 'aucun', 'mountain climbers|mountain climber'],
  ['Burpees',                          'quads chest glutes',            'front_delts triceps abs calves', 'aucun'],
  // Sans matériel : versions faciles et difficiles
  ['Pompes contre le mur',             'chest',                  'front_delts triceps', 'aucun', 'wall push up'],
  ['Pompes sur les genoux',            'chest',                  'front_delts triceps', 'aucun', 'pompes genoux|knee push up'],
  ['Pompes archer',                    'chest',                  'front_delts triceps', 'aucun', 'archer push up'],
  ['Pompes en équilibre (épaules)',    'front_delts',            'side_delts triceps traps chest', 'aucun', 'handstand push-up|hspu|pompes poirier|pompes en équilibre'],
  ['Squat sur chaise',                 'quads glutes',           'adductors',   'aucun', 'assis debout'],
  ['Fentes sautées',                   'quads glutes',           'calves',      'aucun', 'jump lunges'],
  ['Pistol squat assisté',             'quads glutes',           'adductors',   'aucun'],
  ['Pistol squat',                     'quads glutes',           'adductors abs', 'aucun', 'squat une jambe|pistol'],
  ['Shrimp squat',                     'quads glutes',           'hamstrings',  'aucun'],
  // Genoux qui avancent, talons levés, hanches tendues : le droit fémoral, bi-articulaire, travaille étiré (demandé par
  // le coach Elkoue, 04/12/2026) ; au poids du corps, avec un appui ou sur la machine
  ['Sissy squat',                      'quads',                  '',            'aucun', 'sissy squat machine|sissy squats|sissy squat assisté|sissy'],
  ['Rowing sous une table',            'lats traps',             'rear_delts biceps', 'aucun'],
  ['Dead bug',                         'abs',                    'obliques',            'aucun'],
  ['Bird dog',                         'lower_back glutes',      'obliques front_delts', 'aucun', 'chien d\'arrêt'],
  ['Gainage creux',                    'abs',                    'obliques quads',            'aucun', 'hollow body|hollow hold'],
  ['L-sit',                            'abs quads',                    'triceps lats traps', 'aucun', 'l sit'],
  ['Clamshell',                        'glutes',                 '',            'aucun', 'coquillage'],
  // Barre de traction et barres à dips : progression vers la traction et le muscle-up
  ['Suspension passive',               'forearms',               'lats', 'barre', 'dead hang'],
  ['Tractions négatives',              'lats',            'forearms biceps brachialis rear_delts traps',    'barre', 'traction excentrique|negative pull up'],
  ['Tractions avec élastique',         'lats',                   'biceps rear_delts brachialis traps forearms', 'barre', 'traction assistée|band assisted pull up|traction élastique'],
  ['Tractions archer',                 'lats',                   'biceps rear_delts brachialis traps forearms', 'barre', 'archer pull up'],
  ['Muscle-up',                        'lats chest',             'triceps biceps', 'barre'],
  ['Front lever',                      'lats abs',               'rear_delts triceps chest traps',  'barre'],
  ['Dips négatifs',                    'chest triceps',          'front_delts', 'barre'],
  ['Toes to bar',                      'abs quads',                    'forearms lats obliques', 'barre', 'pieds à la barre|t2b|ttb'],
  // Élastiques
  ['Rowing élastique',                 'lats traps',             'rear_delts biceps', 'elastique', 'tirage élastique|band row'],
  ['Pull-apart élastique',             'rear_delts',             'traps',       'elastique', 'écartement élastique|band pull apart|pull apart'],
  ['Face pull élastique',              'rear_delts',             'traps side_delts', 'elastique', 'band face pull'],
  ['Curl élastique',                   'biceps',                 'brachialis forearms',    'elastique', 'band curl'],
  ['Extension triceps élastique',      'triceps',                '',            'elastique', 'band pushdown|band triceps extension'],
  ['Développé épaules élastique',      'front_delts',            'side_delts triceps', 'elastique', 'band shoulder press'],
  ['Pompes avec élastique',            'chest',                  'front_delts triceps', 'elastique'],
  ['Squat élastique',                  'quads glutes',           'adductors',   'elastique', 'band squat'],
  ['Good morning élastique',           'hamstrings glutes',      'lower_back',  'elastique', 'band good morning'],
  ['Marche latérale élastique',        'glutes',                 '',              'elastique', 'monster walk|lateral band walk|band walk'],
  ['Rotation externe élastique',       'rear_delts',             '',            'elastique', 'rotation externe épaule|coiffe des rotateurs|band external rotation'],
  // Kettlebell
  ['Swing kettlebell',                 'glutes hamstrings',      'lower_back traps', 'kettlebell', 'kettlebell swing|swing|russian swing'],
  ['Soulevé de terre kettlebell',      'glutes hamstrings',      'lower_back quads', 'kettlebell', 'kettlebell deadlift'],
  ['Squat gobelet kettlebell',         'quads glutes',           'adductors',   'kettlebell', 'kettlebell goblet squat'],
  ['Rowing kettlebell',                'lats traps',             'rear_delts biceps brachialis', 'kettlebell', 'kettlebell row'],
  ['Épaulé kettlebell (clean)',        'glutes hamstrings',      'traps lower_back', 'kettlebell', 'kettlebell clean|épaulé kettlebell'],
  ['Arraché kettlebell',               'glutes hamstrings',      'traps side_delts lower_back front_delts', 'kettlebell', 'kettlebell snatch'],
  ['Turkish get-up',                   'abs obliques front_delts',                    'glutes side_delts chest traps triceps', 'kettlebell', 'relevé turc|tgu'],   // le passage sur le coude est une flexion-rotation du tronc
  ['Halo kettlebell',                  'front_delts side_delts', 'traps abs',   'kettlebell', 'kettlebell halo'],
  ['Thruster kettlebell',              'quads front_delts',      'glutes triceps', 'kettlebell', 'kettlebell thruster'],
  ['Développé épaule kettlebell',      'front_delts',            'side_delts triceps', 'kettlebell', 'kettlebell press|kettlebell overhead press'],
  // Cardio : durée et distance (js/data/measures.js) ; course et vélo : allure en min/km ou km/h (paceKind),
  // et nom des entraînements lus dans Santé (js/data/health-workouts.js)
  ['Course à pied',                    'quads calves',           'hamstrings glutes', 'cardio', 'running|footing|jogging|courir|course extérieure'],
  ['Tapis de course',                  'quads calves',           'hamstrings glutes', 'cardio', 'tapis|treadmill'],
  ['Trail',                            'quads calves',           'hamstrings glutes', 'cardio', 'course en nature|trail running'],
  ['Fractionné (course)',              'quads calves hamstrings glutes',           '', 'cardio', 'fractionné|interval running'],
  ['Vélo',                             'quads',                  'calves glutes hamstrings', 'cardio', 'vélo de route|cyclisme|vtt|bike|cycling'],
  ['Vélo d\'appartement',              'quads',                  'calves glutes hamstrings', 'cardio', 'vélo stationnaire|home trainer|spinning|indoor cycling'],
  ['Rameur',                           'lats quads glutes',             'biceps hamstrings lower_back traps rear_delts', 'cardio', 'ergomètre|rowing ergo|rower'],
  ['Vélo elliptique',                  'quads glutes',           'hamstrings',  'cardio', 'elliptique|elliptical|cross trainer'],
  // Escaliers (stair climber à marches qui défilent, ou stepper à pédales) : la montée sollicite surtout
  // quadriceps et grand fessier, les mollets poussent en fin d'appui, ischios en synergistes (EMG de la montée
  // d'escalier et du stair stepping : Brown et al. 1994, J. Orthop. Sports Phys. Ther. ; ExRx, « Stair climb »)
  ['Escaliers',                        'quads glutes',           'calves hamstrings', 'cardio', 'stepper|stair climber|stairmaster|stepmill|escalier|stair master|step mill|climbmill|powermill'],
  ['Corde à sauter',                   'calves quads',           '',            'cardio', 'jump rope|skipping rope'],
  ['Marche rapide',                    'quads calves',           'glutes',      'cardio', 'marche'],
  ['Jumping jacks',                    'calves quads',           'side_delts glutes adductors',  'aucun', 'jumping jack'],
  // Salle : variantes courantes (smith, machines, poulies)
  ['Good morning',                     'hamstrings glutes lower_back',      '',  'salle'],
  ['Soulevé de terre sumo',            'glutes quads',           'hamstrings adductors lower_back traps forearms', 'salle', 'sdt sumo|sumo deadlift'],
  ['Rack pull',                        'glutes lower_back',      'hamstrings traps forearms', 'salle'],
  ['Kickback fessier poulie',          'glutes',                 'hamstrings',  'salle', 'kickback poulie fessier|glute kickback|kickback fessier'],
  ['Hip thrust machine',               'glutes',                 'hamstrings',  'salle'],
  ['Squat smith',                      'quads glutes',           'adductors',   'salle', 'squat guidé|smith squat|squat multipower'],
  ['Pendulum squat',                   'quads',                  'glutes',      'salle', 'pendulum'],
  ['Développé incliné smith',          'chest front_delts',      'triceps',     'salle', 'di smith|incline smith press|développé incliné multipower'],
  ['Développé militaire smith',        'front_delts',            'side_delts triceps', 'salle', 'smith shoulder press|développé militaire multipower'],
  ['Développé épaules machine',        'front_delts',            'side_delts triceps', 'salle', 'shoulder press machine|machine shoulder press'],
  ['Élévations latérales machine',     'side_delts',             'traps',       'salle', 'élévation latérale machine|machine lateral raise|lateral raise machine'],
  ['Pec deck inversé',                 'rear_delts',             'traps',       'salle', 'reverse pec deck|butterfly inversé|rear delt machine|reverse fly machine|oiseau machine'],
  ['Écarté poulie basse',              'chest',                  'front_delts', 'salle', 'low cable fly|écarté poulie bas|low to high cable fly'],
  ['Rowing machine',                   'lats traps',             'rear_delts biceps brachialis', 'salle', 'rowing assis machine|chest supported row|machine row|seated machine row'],
  ['Tirage bras tendus poulie',        'lats',                   'triceps',     'salle', 'straight arm pulldown|pull-down bras tendus|tirage bras tendus'],
  ['Extension triceps corde nuque',    'triceps',                '',            'salle', 'overhead triceps extension|extension au-dessus de la tête|overhead cable extension|extension nuque poulie'],
  ['JM press',                         'triceps',                'chest',       'salle'],
  ['Curl araignée',                    'biceps',                 'brachialis',            'salle', 'spider curl'],
  ['Tractions assistées (machine)',    'lats',                   'biceps rear_delts brachialis traps', 'salle', 'assisted pull-up|machine à tractions'],
  ['Dips assistés (machine)',          'chest triceps',          'front_delts', 'salle', 'assisted dips|dips assistés'],
  // Demandés par les coachs partenaires (05/11/2026)
  ['Élévations crucifix',              'side_delts',             'traps',       'salle', 'crucifix|élévations crucifix poulie|cable crucifix|cable y raise croisé|élévation latérale poulie croisée'],
  ['Élévations Y',                     'side_delts traps',             'rear_delts', 'halteres', 'y raise|y-raise|élévation en y|élévations en y|y raise incliné'],
  ['Kelso shrug',                      'traps',                  'rear_delts',  'halteres', 'kelso|kelso shrugs|shrug kelso|shrug buste penché'],
  ['Développé décliné smith',          'chest',                  'front_delts triceps', 'salle', 'decline smith press|développé décliné multipower|dd smith'],
  ['Belt squat',                       'quads glutes',           'adductors',   'salle', 'belt squat machine|squat ceinture|squat à la ceinture'],
  ['Mollets à la presse',              'calves',                 '',            'salle', 'leg press calf raise|mollets presse'],
  ['Crunch machine',                   'abs',                    '',            'salle', 'machine crunch|ab crunch machine'],
].map(([name, primary, secondary, equip, aliases = '']) => Object.freeze({
  name, primary: primary.split(' ').filter(Boolean), secondary: secondary.split(' ').filter(Boolean), equip,
  deep: Object.freeze(DEEP_TARGETS[name] || []),
  aliases: Object.freeze(aliases.split('|').map(a => a.trim()).filter(Boolean)),
}));
// Par nom normalisé et par alias : un ancien nom (« Pull-ups ») ou le nom anglais retrouve sa fiche ;
// puis par clé souple (looseKey, muscles.js) pour les pluriels, tirets et espaces tapés autrement.
// Le nom anglais affiché retrouve aussi sa fiche : ajouté à ces deux index par js/data/exercise-names.js
const CATALOGUE_BY_NAME = new Map(EXERCISE_CATALOGUE.flatMap(e =>
  [e.name, ...e.aliases].map(n => [normName(n), e])));
const CATALOGUE_BY_LOOSE_KEY = new Map(EXERCISE_CATALOGUE.flatMap(e =>
  [e.name, ...e.aliases].map(n => [looseKey(n), e])));

// Exercices unilatéraux (un bras ou une jambe à la fois, toujours) : chaque série peut se noter par côté et un drop set
// s'y fait de chaque côté (js/data/unilateral.js, docs/UNILATERAL.md). Seulement ceux qui ne se font jamais à deux
// bras en même temps : ni « Kickback triceps », ni « Élévations latérales » (les deux se font aussi à deux bras ; un nom
// saisi « … à un bras » est reconnu à part). Valeur : le membre, pour nommer les côtés (« Bras gauche »).
const UNILATERAL_EXERCISES = Object.freeze({
  'Rowing haltère unilatéral': 'bras', 'Curl concentration': 'bras', 'Extension triceps unilatéral': 'bras',
  'Fentes bulgares': 'jambe', 'Pont fessier unilatéral': 'jambe', 'Pistol squat': 'jambe', 'Pistol squat assisté': 'jambe',
  'Shrimp squat': 'jambe',
});

// Fiches renommées : ancien nom (normalisé) → nom actuel. Les séances, records et programmes déjà enregistrés
// gardent leur nom et leur identifiant (rien n'est réécrit) : l'ancien nom reste un alias de la fiche, et
// sameExerciseName rapproche les deux noms quand un identifiant doit être retrouvé par le nom (séance libre,
// import, bibliothèque de la feuille d'ajout), pour que la courbe, les records et « la dernière fois » continuent.
const RENAMED_EXERCISES = new Map([
  ['extension triceps poulie', 'Extension triceps poulie haute'],   // 09/11/2026 : poulie haute et poulie basse séparées
]);
// Nom actuel d'un nom renommé, sinon le nom tel quel
function currentExerciseName(name) { return RENAMED_EXERCISES.get(normName(name)) || name; }
// Clé de comparaison d'un nom d'exercice qui ignore les renommages de la bibliothèque
function exerciseNameKey(name) { return normName(currentExerciseName(name)); }
function sameExerciseName(a, b) { return exerciseNameKey(a) === exerciseNameKey(b); }

function catalogueNames() { return EXERCISE_CATALOGUE.map(e => e.name); }
// Nom affiché d'un exercice (anglais) : exName, js/data/exercise-names.js
// Nom de la fiche quand le nom tapé en est un alias ou une forme proche (« Pec fly » → « Pec deck »,
// « Hack squats » → « Hack squat ») : affiché discrètement « = Pec deck » sous le nom (aliasNoteHtml).
// null si le nom est celui de la fiche (aux accents, majuscules et espaces près) ou hors bibliothèque.
function catalogueAliasOf(name) {
  const e = catalogueEntry(name || '');
  return e && normName(e.name) !== normName(name) ? e.name : null;
}
// Matériel d'un exercice de la bibliothèque (id d'EQUIPMENT), null pour un nom saisi librement
function equipmentOf(name) { return CATALOGUE_BY_NAME.get(normName(name))?.equip ?? customEquipOf(name); }
// Matériel choisi pour un exercice créé par la personne (data.exerciseEquip, par nom normalisé ; Programme › Exercice).
// Un nom de la bibliothèque garde toujours le sien.
function customEquipOf(name) {
  const id = (typeof data === 'undefined' ? null : data)?.exerciseEquip?.[normName(name)];
  return EQUIPMENT.some(q => q.id === id) ? id : null;
}
function setCustomEquip(name, id) {
  const key = normName(name);
  if (!key || CATALOGUE_BY_NAME.get(key)) return;
  if (id && EQUIPMENT.some(q => q.id === id)) (data.exerciseEquip ||= {})[key] = id;
  else if (data.exerciseEquip) { delete data.exerciseEquip[key]; if (!Object.keys(data.exerciseEquip).length) delete data.exerciseEquip; }
}
// Fiche de la bibliothèque d'un nom (nom exact, alias, abréviation développée ou clé souple), null sinon
// Mémorisée par nom : la bibliothèque ne change pas, et measureOf la demande pour chaque exercice de chaque séance
const CATALOGUE_ENTRY_CACHE = new Map();
function catalogueEntry(name) {
  const k = String(name ?? '');
  if (CATALOGUE_ENTRY_CACHE.has(k)) return CATALOGUE_ENTRY_CACHE.get(k);
  if (CATALOGUE_ENTRY_CACHE.size >= 5000) CATALOGUE_ENTRY_CACHE.clear();
  const e = CATALOGUE_BY_NAME.get(normName(k)) || CATALOGUE_BY_NAME.get(ruleKey(k)) || CATALOGUE_BY_LOOSE_KEY.get(looseKey(k)) || null;
  CATALOGUE_ENTRY_CACHE.set(k, e);
  return e;
}
// Rang dans la bibliothèque, qui place le mouvement de référence d'une famille avant ses variantes
// (« Tractions pronation » avant « Tractions archer ») ; -1 hors bibliothèque (exercice de la personne)
const CATALOGUE_RANK = new Map(EXERCISE_CATALOGUE.map((e, i) => [e, i]));
function catalogueRank(name) { const e = catalogueEntry(name); return e ? CATALOGUE_RANK.get(e) : -1; }

// ── Progressions : du plus facile au plus dur ───────────────
// Proposées dans « Remplacer l'exercice » (« Plus facile » / « Plus dur ») : qui n'arrive pas encore à
// une traction trouve d'un toucher l'étape d'avant. Tous les noms sont dans la bibliothèque (testé).
const PROGRESSIONS = [
  ['Pompes contre le mur', 'Pompes inclinées', 'Pompes sur les genoux', 'Pompes', 'Pompes déclinées', 'Pompes archer'],
  ['Suspension passive', 'Tractions australiennes', 'Tractions négatives', 'Tractions avec élastique', 'Tractions pronation', 'Tractions archer', 'Muscle-up'],
  ['Dips sur chaise', 'Dips négatifs', 'Dips'],
  ['Squat sur chaise', 'Squat poids du corps', 'Sissy squat', 'Pistol squat assisté', 'Pistol squat'],
  ['Pont fessier', 'Pont fessier unilatéral'],
  ['Dead bug', 'Gainage (planche)', 'Gainage creux', 'L-sit'],
  ['Relevés de jambes', 'Relevés de genoux suspendu', 'Toes to bar'],
  ['Pompes pike (épaules)', 'Pompes en équilibre (épaules)'],
  // Machine guidée à deux mains, puis bras indépendants (convergente), puis haltères libres
  ['Développé couché machine', 'Développé convergent', 'Développé couché haltères'],
];
// { easier, harder } : noms voisins dans sa progression (null aux extrémités ou hors progression)
function progressionOf(name) {
  const own = catalogueEntry(name)?.name || name;
  for (const chain of PROGRESSIONS) {
    const i = chain.indexOf(own);
    if (i >= 0) return { easier: chain[i - 1] || null, harder: chain[i + 1] || null };
  }
  return { easier: null, harder: null };
}
