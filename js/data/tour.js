// ═══════════════════════════════════════════════════════════
//  Visite de l'accueil et mini-visites des parties, logique pure (l'écran est dans js/features/tour.js)
//
//  Demande d'un coach partenaire (25/11) : au premier lancement, l'app s'assombrit et une bulle montre un vrai
//  élément de l'accueil avec une flèche : « si tu appuies là, ça fait ça ». Une phrase par étape.
//  Refonte du 02/12 (« il manque plein de choses ») : au-delà de 6 à 8 étapes on décroche. La visite de l'accueil
//  garde le tronc commun (Démarrer, Au programme, Nutrition, Défis, Progrès, Programme, puis Coach ou Social avec un
//  coach), et chaque partie a sa mini-visite de 1 à 4 étapes, montrée la première fois qu'on l'ouvre : la séance,
//  le partage du bilan, la nutrition et la liste de courses, une fiche défi, Mon coach (messages, appel vidéo,
//  bilans), Mes élèves côté coach, l'import d'un programme (photo, dictée, texte, fichier).
//
//  État sur l'appareil seulement (data.tour et data.tips, SYNC_LOCAL_ONLY de js/data/sync.js) :
//  data.tour :
//    absent  : rien à montrer (utilisateur d'avant la visite, compte retrouvé sur un nouvel iPhone) ;
//    'due'   : posé à la fin des questions du premier lancement, la visite part à la première arrivée sur l'accueil ;
//    'seen'  : montrée une fois, elle ne revient plus d'elle-même (Réglages › Aide › Revoir la visite).
//  data.tips : { [id de TIPS]: 'due' | 'seen' } ; absent : montrée à la première ouverture de la partie, à tous (les
//    anciens utilisateurs découvrent ainsi les parties récentes sans revoir la visite de l'accueil), sauf la séance et
//    le partage pour qui a déjà des séances (tipKnown). 'due' : demandée par Revoir la visite, montrée même dans ce cas.
//  Rien ici ne touche à l'écran : les sélecteurs sont des chaînes, l'écran les cherche et saute une étape
//  dont l'élément n'existe pas (la visite ne bloque jamais l'app).
// ═══════════════════════════════════════════════════════════
'use strict';

const TOUR_STATES = ['due', 'seen'];

// Fin des questions du premier lancement : la visite est à faire, sauf si elle a déjà été vue sur cet appareil
function tourMarkDue(d) {
  if (d.tour !== 'seen') d.tour = 'due';
}
function tourIsDue(d) { return d.tour === 'due'; }

// Étapes de la visite de l'accueil, dans l'ordre de l'écran (de haut en bas, puis la barre d'onglets). ctx :
//   live  : une séance est en cours (visite revue) : « Reprendre » à la place de Démarrer, sans les cibles ;
//   beat  : « À battre aujourd'hui » affiché (déjà une séance faite), sinon « Au programme » ;
//   coach : 'student' (élève qui a un coach), 'coach' (compte coach) ou rien. Mots accordés au coach de l'élève
//   (myCoachWord, js/data/coach-form.js : « Ma coach », « ta coach »).
// sel : élément à découper (fixed : dans une barre collée, jamais de défilement) ; title : le libellé visible de cet
// élément, mot pour mot (un mot = un sens). Six étapes, sept avec un coach : Historique n'y est plus (onglet qui se
// nomme lui-même), la séance a sa propre mini-visite (TIPS.seance).
function tourSteps(ctx = {}) {
  const steps = [
    ctx.live
      ? { id: 'start', sel: '.hero [data-action="resume-session"]', title: 'Reprendre',
        text: 'Rouvre ta séance en cours. Touche le rond à droite d\'une série pour la valider.' }
      : { id: 'start', sel: '.hero [data-action="start-session"]', title: 'Démarrer',
        text: 'Lance la séance du jour. L\'app te montre ensuite comment noter tes séries.' },
    ctx.beat
      ? { id: 'targets', sel: '.hero .targets', title: 'À battre aujourd\'hui',
        text: 'Ta dernière performance sur chaque exercice. Fais un peu mieux : une rep ou un peu plus de charge.' }
      : { id: 'targets', sel: '.hero .targets', title: 'Au programme',
        text: 'Les exercices du jour. Après ta première séance, tu verras ici ce qu\'il faut battre.' },
    // Carte Nutrition de l'accueil (plan suivi) ou ligne « Noter ce que je mange » (sans plan) : titre « Nutrition » dans les deux
    { id: 'nutrition', sel: '.diet-home .diet-home__open, .diet-start', title: 'Nutrition',
      text: 'Tes repas, tes calories du jour et ta liste de courses.' },
    { id: 'defis', sel: '.defis-home', title: 'Défis',
      text: 'Un petit objectif chaque jour, par exemple 100 pompes.' },
    { id: 'progress', fixed: true, sel: '.tabbar [data-tab="progress"]', title: 'Progrès',
      text: 'Tes records, les muscles travaillés, ton poids et tes récaps à partager.' },
    { id: 'program', fixed: true, sel: '.tabbar [data-tab="program"]', title: 'Programme',
      text: 'Tes séances. Change de programme, ou importe le tien en photo, en fichier ou à la voix.' },
  ];
  if (ctx.coach === 'student') {
    steps.push({ id: 'coach', fixed: true, sel: '.tabbar [data-tab="friends"]', title: 'Social',
      text: `Touche « ${myCoachWord('Mon')} » en haut : messages, appel vidéo et bilans.` });
  } else if (ctx.coach === 'coach') {
    steps.push({ id: 'coach', fixed: true, sel: '.tabbar [data-tab="friends"]', title: 'Coach',
      text: 'Tes élèves : leurs séances, leurs bilans, tes messages et l\'appel vidéo.' });
  }
  return steps;
}

// Mini-visites des parties, montrées à la première ouverture de leur écran (screens : noms de SCREENS de
// js/ui/router.js). Mêmes règles que la visite de l'accueil ; title null : le texte visible de l'élément lui-même
// (nom d'un exercice, « +10 », « Inviter un élève »). Une étape dont l'élément manque est sautée (photo et dictée
// seulement dans l'app iOS, bilans seulement si le coach en a envoyé) ; aucune trouvée : rien ne s'ouvre et la
// mini-visite reste à faire. text : fonction pour les mots accordés au coach.
const TIPS = {
  seance: {
    screens: ['session'],
    steps: () => [
      { id: 'set', sel: '.set-check-zone:not(.set-check-zone--wait)', title: 'Valider une série',
        text: 'Touche le rond quand ta série est faite. Le repos démarre tout seul.' },
      { id: 'howto', sel: '.ex-card .ex-howto', title: null,
        text: 'Touche le nom d\'un exercice pour voir comment le faire.' },
      { id: 'more', sel: '.ex-card__more', title: 'Options',
        text: 'Remplacer l\'exercice, le faire plus tard ou le retirer de la séance.' },
      { id: 'finish', fixed: true, sel: '#app .navbar [data-action="finish-session"]', title: 'Terminer',
        text: 'Enregistre ta séance. Tes records et ton bilan s\'affichent ensuite.' },
    ],
  },
  partage: {
    screens: ['summary'],
    steps: () => [
      { id: 'share', sel: '[data-action="share-story"]', title: 'Partager la séance',
        text: 'Ta séance en image, pour une story ou un message. Tu choisis ce qui s\'affiche.' },
    ],
  },
  nutrition: {
    screens: ['nutrition'],
    steps: () => [
      { id: 'meals', sel: '.diet-meals .diet-meal', title: 'Repas',
        text: 'Coche un repas quand tu l\'as mangé. Touche-le pour changer un aliment.' },
      { id: 'shop', sel: '.shop-entry', title: 'Liste de courses',
        text: 'Les quantités de ton plan pour la semaine, rayon par rayon.' },
      { id: 'plan', sel: '[data-action="diet-new-plan"]', title: 'Créer mon plan',
        text: `Tes repas de la journée et leurs calories. Le plan de ${myCoachWord('ton')} arrive aussi ici.` },
      { id: 'water', sel: '[data-action="water-on"]', title: 'Suivre l\'eau',
        text: 'Un objectif en litres et un toucher par verre bu.' },
    ],
  },
  defis: {
    screens: ['defi'],
    steps: () => [
      { id: 'add', sel: '.defi-view .defi-steps .defi-add', title: null,
        text: 'Touche-le après chaque série. « Autre » pour un nombre libre.' },
      { id: 'cal', sel: '.defi-cal-group', title: 'Calendrier',
        text: 'Touche un jour pour le corriger, jusqu\'à 2 mois en arrière.' },
      { id: 'pause', sel: '[data-action="defi-pause"]', title: 'Mettre en pause',
        text: 'Malade ou en voyage : ta série de jours est gardée.' },
    ],
  },
  coach: {
    screens: ['coach-mine'],
    steps: () => [
      { id: 'chat', sel: '.coach-mine-view [data-action="chat-open"]', title: 'Messages',
        text: `Écris à ${myCoachWord('ton')}, sa réponse arrive ici.` },
      { id: 'visio', sel: '.coach-mine-view .visio-call-cell', title: 'Appel vidéo',
        text: `Appelle ${myCoachWord('ton')} en vidéo. L'appel est chiffré et jamais enregistré.` },
      { id: 'checkin', sel: '.coach-mine-view [data-action="ck-open"]', title: 'Bilans',
        text: `Remplis les bilans de ${myCoachWord('ton')} : photos, vidéo ou message vocal.` },
      { id: 'progs', sel: '.coach-mine-view .coach-progs', title: 'Programmes reçus',
        text: 'Ajoute un programme reçu à tes programmes en un toucher.' },
    ],
  },
  coachPro: {
    screens: ['coach-students', 'friends'],
    steps: () => [
      { id: 'students', sel: '#coachRows > .cell, #coachRows > button', title: 'Élèves',
        text: 'Touche un élève : ses séances, son programme, ses bilans et l\'appel vidéo.' },
      { id: 'invite', sel: '[data-action="coach-invite"]', title: null,
        text: 'Ton élève saisit ce code dans Social pour te rejoindre.' },
    ],
  },
  import: {
    screens: ['plan-import'],
    steps: () => [
      { id: 'photo', sel: '.pimp-view [data-action="pimp-photo"]', title: 'Photo',
        text: 'Photographie ta feuille, même écrite à la main.' },
      { id: 'dictate', sel: '.pimp-view [data-action="pimp-dictate"]', title: 'Dicter',
        text: 'Dis ton programme à voix haute, exercice par exercice.' },
      { id: 'read', sel: '.pimp-view [data-action="pimp-read"]', title: 'Lire le programme',
        text: 'Après avoir collé le texte. Tu vérifies chaque exercice avant de l\'ajouter.' },
      { id: 'file', sel: '.pimp-view [data-action="pimp-file"]', title: 'Choisir un fichier',
        text: 'Un PDF, un texte, ou un export de Hevy ou de Strong.' },
    ],
  },
};
const TIP_IDS = Object.keys(TIPS);

// Mini-visite d'un écran (nom de SCREENS), ou null
function tipForScreen(screen) {
  return TIP_IDS.find(id => TIPS[id].screens.includes(screen)) || null;
}
// Déjà connue sans visite : qui a des séances sait valider une série ; le partage, qui en a fait plus d'une (le bilan de
// la toute première séance le montre encore)
function tipKnown(d, id) {
  const n = (d.history || []).length;
  if (id === 'seance') return n > 0;
  if (id === 'partage') return n > 1;
  return false;
}
function tipIsDue(d, id) {
  const st = d.tips?.[id];
  if (st === 'seen') return false;
  return st === 'due' || !tipKnown(d, id);
}
function tipMarkSeen(d, id) {
  d.tips = { ...(d.tips || {}), [id]: 'seen' };
}
// Réglages › Aide › Revoir la visite : chaque mini-visite revient à la prochaine ouverture de sa partie
function tipsReplay(d) {
  d.tips = Object.fromEntries(TIP_IDS.map(id => [id, 'due']));
}

// « Étape 2 sur 5 » : affiché et lu par VoiceOver avec le titre de la bulle
function tourCountLabel(i, n) { return `Étape ${i + 1} sur ${n}`; }

// Place de la bulle face à l'élément découpé (rectangles en px de la fenêtre, comme getBoundingClientRect).
//   target : { top, left, width, height } de l'élément ; view : { width, height, top, bottom } (marges sûres en haut
//   et en bas : barre d'état, barre d'accueil) ; bubble : { width, height } mesurés ; pad : marge du découpage ;
//   stops : bas des lignes de l'élément (une liste), pour rogner le trou entre deux lignes plutôt qu'au milieu d'un nom.
// Renvoie le trou (élément agrandi de pad, rogné à la fenêtre ; rogné aussi en hauteur pour laisser la place à la
// bulle quand l'élément est très haut), le côté de la bulle ('below' ou 'above'), sa position, et l'abscisse de la
// flèche dans la bulle (toujours face à l'élément, jamais sur un coin arrondi) ; maxHeight : hauteur plafonnée de la
// bulle quand elle ne tient pas entière (null sinon).
const TOUR_GAP = 12;      // entre le trou et la pointe de la flèche
const TOUR_ARROW = 10;    // hauteur de la flèche
const TOUR_EDGE = 12;     // marge de la bulle aux bords de l'écran
function tourPlace(target, view, bubble, pad = 6, stops = []) {
  const vTop = view.top || 0, vBottom = view.height - (view.bottom || 0);
  const need = TOUR_GAP + TOUR_ARROW + bubble.height;
  let hole = {
    top: Math.max(vTop, target.top - pad),
    left: Math.max(0, target.left - pad),
    right: Math.min(view.width, target.left + target.width + pad),
    bottom: Math.min(vBottom, target.top + target.height + pad),
  };
  const roomBelow = vBottom - hole.bottom, roomAbove = hole.top - vTop;
  let side;
  if (roomBelow >= need) side = 'below';
  else if (roomAbove >= need) side = 'above';
  else if (hole.bottom - hole.top > (vBottom - vTop) * 0.4) {
    // Ni dessus ni dessous, élément très haut (liste) : le trou est rogné par le bas, entre deux lignes, pour laisser
    // à la bulle au moins 55 % de l'écran (texte agrandi : elle défile au-delà)
    side = 'below';
    const room = TOUR_GAP + TOUR_ARROW + Math.min(bubble.height, (vBottom - vTop) * 0.55);
    const max = Math.max(hole.top + Math.min(44, target.height), vBottom - room);
    // Dernière ligne entière qui tient ; aucune : rogné à la place de la bulle, qui reste entière (texte agrandi)
    const stop = stops.filter(y => y + pad <= max && y > hole.top + 30).sort((a, b) => b - a)[0];
    hole.bottom = stop !== undefined ? stop + pad : max;
  } else {
    // Petit élément mais bulle trop haute (texte agrandi) : du côté le plus grand, la bulle défile, l'élément reste entier
    side = roomBelow >= roomAbove ? 'below' : 'above';
  }
  hole = { ...hole, width: Math.max(0, hole.right - hole.left), height: Math.max(0, hole.bottom - hole.top) };
  // Hauteur laissée à la bulle de ce côté : au-delà, son contenu défile (Passer et Suivant restent collés en bas)
  const room = (side === 'below' ? vBottom - hole.bottom : hole.top - vTop) - TOUR_GAP - TOUR_ARROW;
  const maxHeight = bubble.height > room ? Math.max(0, Math.floor(room)) : null;
  const height = maxHeight === null ? bubble.height : maxHeight;
  const width = Math.min(bubble.width, view.width - 2 * TOUR_EDGE);
  const center = (hole.left + hole.right) / 2;
  const left = Math.round(Math.min(Math.max(TOUR_EDGE, center - width / 2), view.width - TOUR_EDGE - width));
  const top = Math.round(side === 'below'
    ? Math.min(hole.bottom + TOUR_GAP + TOUR_ARROW, vBottom - height)
    : Math.max(vTop, hole.top - TOUR_GAP - TOUR_ARROW - height));
  const corner = 22;   // flèche hors des coins arrondis de la bulle
  const arrowX = Math.round(Math.min(Math.max(corner, center - left), width - corner));
  return { hole, side, top, left, width, arrowX, maxHeight };
}

// Défilement qui amène l'élément dans l'écran avant de le découper : renvoie le défilement voulu (scrollY), ou
// null s'il n'y a rien à faire (élément fixe, ou déjà visible avec la place de la bulle). Élément en haut de la zone
// utile (sous la barre de navigation : view.top), pour laisser la bulle dessous.
function tourScrollTarget(target, view, bubbleHeight, scrollY, maxScroll) {
  const vTop = view.top || 0, vBottom = view.height - (view.bottom || 0);
  const need = TOUR_GAP + TOUR_ARROW + bubbleHeight;
  const fitsBelow = target.top >= vTop && target.top + target.height + need <= vBottom;
  const fitsAbove = target.top - need >= vTop && target.top + target.height <= vBottom;
  if (fitsBelow || fitsAbove) return null;
  const want = Math.max(0, Math.min(maxScroll, Math.round(scrollY + target.top - vTop - 8)));
  return want === Math.round(scrollY) ? null : want;
}
