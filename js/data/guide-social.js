// ═══════════════════════════════════════════════════════════
//  Guide de l'app : sections « Social » et « Questions sur l'app et tes données » (Réglages › Aide), rangées à part
//  de js/data/guide.js (taille), mêmes règles d'écriture (en-tête de js/data/guide.js) et mêmes tests
//  (tests/unit/guide.mjs). Chargé juste avant js/data/guide.js, qui les place dans GUIDE_SECTIONS_IOS.
//  Les réponses sur les données reprennent privacy.html ; go : le réglage dont parle la réponse, d'un toucher.
//  Donnée seule : l'écran est dans js/features/guide.js
// ═══════════════════════════════════════════════════════════
'use strict';

// Photos de progression présentes ici (navigateur, ou app iOS dont la build a l'autorisation de l'appareil photo)
const GUIDE_DATA_PHOTOS = photosAllowedHere();

const GUIDE_SECTION_SOCIAL = {
  id: 'social', title: 'Social',
  topics: [
    {
      id: 'social-activer', title: 'Activer le social', icon: 'person.2', color: 'blue', ordered: true,
      lead: 'Le social est éteint au départ. Il demande un compte gratuit et un pseudo.',
      steps: [
        'Ouvre l\'onglet [Social].',
        'Choisis ton [Pseudo], puis allume [J\'ai 15 ans ou plus].',
        'Touche [Activer]. On peut maintenant te trouver par ton pseudo.',
        'Personne ne voit tes séances tant que tu n\'as pas accepté sa demande.',
      ],
      related: ['social-suivre', 'social-visibilite'],
      actions: ['social-choose-username', 'social-age', 'social-enable'],
    },
    {
      id: 'social-suivre', title: 'Suivre un ami', icon: 'person.2', color: 'blue',
      lead: 'Tape le pseudo de ton ami dans la recherche, en haut de [Social].',
      steps: [
        'Touche [Suivre] : ton ami reçoit une demande. Ses séances arrivent dans ton fil quand il accepte.',
        'Une demande reçue s\'affiche sous [Veulent te suivre] : [Accepter], ou la croix pour refuser.',
        '[Inviter un ami] envoie ton pseudo par message.',
        'Tire le fil vers le bas pour l\'actualiser.',
      ],
      related: ['social-reagir', 'social-visibilite'],
      actions: ['social-follow', 'social-accept', 'social-refuse', 'social-invite'],
    },
    {
      id: 'social-reagir', title: 'Réagir et commenter', icon: 'heart', color: 'red',
      lead: 'Chaque séance d\'un ami a sa carte dans le fil. Touche la carte pour voir ses séries.',
      steps: [
        '[J\'aime] d\'un toucher, ou deux touchers rapides sur les chiffres de la carte.',
        '[Réagir] propose d\'autres réactions : 👏, 🔥, 💪, 🏆 ou 😮. Une seule par séance, que tu peux changer.',
        '[Commenter] ouvre la séance sur ses commentaires.',
        'Ton avatar, en haut à droite, ouvre [Mon profil] : qui a réagi à tes séances et qui te suit.',
      ],
      related: ['social-suivre'],
      actions: ['social-react', 'social-react-more', 'social-open-comments', 'social-me'],
    },
    {
      id: 'social-visibilite', title: 'Qui voit mes séances', icon: 'eye', color: 'teal',
      lead: 'Seules les personnes dont tu as accepté la demande voient tes séances.',
      steps: [
        'Elles voient le nom, la date, la durée, les exercices, les séries et tes records.',
        'Jamais tes notes, ton poids ni tes données Santé.',
        'Éteins [Visible sur mon profil] au bilan d\'une séance, ou dans l\'historique, pour la cacher.',
        'Dans [Mon profil], touche « te suivent » puis [Retirer] pour qu\'une personne ne te suive plus.',
      ],
      related: ['social-bloquer', 'donnees-amis'],
      actions: ['history-hide', 'summary-visible', 'social-people', 'social-remove-follower'],
    },
    {
      id: 'social-bloquer', title: 'Bloquer, signaler, arrêter', icon: 'exclamationmark.triangle', color: 'red',
      lead: 'Tout se fait depuis le profil d\'une personne : touche son pseudo.',
      steps: [
        '[Bloquer] coupe tout dans les deux sens. Personne n\'en est averti.',
        '[Signaler] : l\'équipe lit chaque signalement sous 24 heures.',
        'Pour tout arrêter : [Mon profil] › [Gérer] › [Désactiver le social]. Tu retrouves tout si tu réactives.',
      ],
      related: ['social-visibilite'],
      actions: ['social-block', 'social-report', 'social-manage', 'social-disable'],
    },
  ],
};

const GUIDE_SECTION_DONNEES = {
  id: 'donnees', title: 'Questions sur l\'app et tes données', short: 'Tes données',
  topics: [
    {
      id: 'donnees-stockees', group: 'Tes données', title: 'Ce qui est gardé, et où', icon: 'archivebox', color: 'blue',
      lead: 'Sans compte, tout reste sur ton appareil. Avec un compte, tes séances et tes programmes sont aussi copiés sur notre serveur, en Irlande.',
      get steps() { return [
        'Copiés : séances (avec leurs notes), programmes, exercices perso, défis et réglages communs.',
        `Jamais copiés : Santé, ton poids, tes mensurations et tes photos, sauf ce que tu partages toi-même avec ${myCoachWord('ton')}.`,
        'Pas de publicité, pas de traceur, rien n\'est vendu.',
      ]; },
      go: { action: 'go-account', label: 'Ouvrir mon compte' },
      related: ['donnees-duree', 'donnees-export'],
      actions: ['go-account'],
    },
    {
      id: 'donnees-duree', group: 'Tes données', title: 'Combien de temps', icon: 'clock.history', color: 'teal',
      lead: 'Tes données restent tant que ton compte existe. Supprimer le compte efface tout du serveur.',
      get steps() { return [
        'Les sauvegardes chiffrées du serveur s\'effacent au plus tard 90 jours après.',
        `Pas, sommeil et diète partagés avec ${myCoachWord('ton')} : les 90 derniers jours seulement.`,
        'Bilans : 24 mois. Appels vidéo : 30 jours. Signalements et questions aux développeurs : 12 mois.',
        'Le détail de chaque donnée est sur la page Confidentialité.',
      ]; },
      go: { action: 'open-legal', data: { page: 'privacy' }, label: 'Lire la page Confidentialité' },
      related: ['donnees-supprimer'],
      actions: ['open-legal'],
    },
    {
      id: 'donnees-export', group: 'Tes données', title: 'Exporter mes données', icon: 'square.and.arrow.up', color: 'indigo',
      lead: 'Un fichier de sauvegarde contient toutes tes séances, tes programmes et tes réglages.',
      steps: [
        'Va dans [Réglages] › [Sauvegarde], puis exporte le fichier.',
        'Tu peux le garder ou le réimporter sur un autre appareil.',
        'Pour une copie de ce qui est sur le serveur, écris à contact@mdlf.app.',
      ],
      go: { action: 'go-backup', label: 'Ouvrir la sauvegarde' },
      related: ['donnees-supprimer'],
      actions: ['go-backup'],
    },
    {
      id: 'donnees-supprimer', group: 'Tes données', title: 'Supprimer mes données', icon: 'trash', color: 'red',
      lead: 'Deux boutons, selon ce que tu veux effacer.',
      steps: [
        '[Supprimer toutes les données], dans [Réglages], efface cet appareil seulement.',
        '[Supprimer mon compte], dans [Compte], efface tout du serveur tout de suite, après une nouvelle connexion pour confirmer.',
        'Sans l\'app, écris à contact@mdlf.app.',
      ],
      go: { action: 'go-account', label: 'Ouvrir mon compte' },
      related: ['donnees-duree', 'donnees-export'],
      actions: ['go-account', 'wipe-data'],
    },
    {
      id: 'donnees-coach', group: 'Qui voit quoi', get title() { return `Ce que voit ${myCoachWord('mon')}`; }, icon: 'coach', color: 'indigo',
      get lead() { return `${myCoachWord('Ton')} voit ton pseudo, ton avatar et toutes tes séances avec leurs notes, même celles cachées à tes amis.`; },
      get steps() { return [
        'Tes données Santé et tes programmes perso ne sont jamais montrés.',
        `Poids, mensurations, diète, pas et sommeil : seulement ce que tu coches dans [Partager avec ${myCoachWord('mon')}]. Tout est décoché au départ.`,
        'Photos, vidéos et vocaux : seulement ceux que tu envoies toi-même, chiffrés de bout en bout.',
        'Les autres élèves ne te voient pas.',
      ]; },
      get go() { return coachRole().hasCoach ? { action: 'coach-open-share', label: `Partager avec ${myCoachWord('mon')}` } : { action: 'coach-open-settings', label: `Rejoindre ${coachWord('un')}` }; },
      related: ['donnees-amis', 'rejoindre-coach'],
      actions: ['coach-open-share', 'coach-open-settings'],
    },
    {
      id: 'donnees-amis', group: 'Qui voit quoi', title: 'Ce que voient mes amis', icon: 'person.2', color: 'blue',
      lead: 'Le social est éteint au départ. Allumé, seules les personnes que tu acceptes voient tes séances.',
      steps: [
        'Elles voient le nom, la date, la durée, les exercices, les séries et les records de chaque séance.',
        'Jamais tes notes, ton poids ni tes données Santé.',
        'Une séance se cache avec [Visible sur mon profil].',
      ],
      get go() { return socialEnabled() ? { action: 'social-manage', label: 'Gérer le social' } : { action: 'go-friends', label: 'Ouvrir Social' }; },
      related: ['social-visibilite', 'donnees-coach'],
      actions: ['social-manage', 'go-friends'],
    },
    {
      id: 'donnees-sante', group: 'Santé, photos et visio', title: 'Mes données Santé', icon: 'flame', color: 'red', iphone: true,
      lead: 'Apple Santé est éteint au départ. Ce que l\'app y lit reste sur ton iPhone.',
      get steps() { return [
        'L\'app y écrit tes séances. Elle y lit ton poids, tes courses et ton sommeil.',
        `Rien de Santé ne part, sauf si tu coches « Pas, sommeil et cardio » pour ${myCoachWord('ton')} : un résumé par jour.`,
        'Tu retires l\'accès dans les Réglages de l\'iPhone › Santé.',
      ]; },
      go: { action: 'go-settings', label: 'Ouvrir les Réglages' },
      related: ['sante', 'donnees-coach'],
      actions: ['go-settings'],
    },
    // Photos de progression : seulement là où elles existent (navigateur, ou build avec l'appareil photo)
    ...(GUIDE_DATA_PHOTOS ? [{
      id: 'donnees-photos', group: 'Santé, photos et visio', title: 'Mes photos', icon: 'camera', color: 'teal', iphone: true,
      lead: 'Tes photos de progression restent sur ton iPhone, dans un coffre qui s\'ouvre avec Face ID.',
      get steps() { return [
        'Elles ne vont ni sur le serveur, ni dans l\'export, ni dans la copie iCloud de l\'app.',
        `Une photo envoyée à ${myCoachWord('ton')} est chiffrée de bout en bout. Tu peux la retirer quand tu veux.`,
        `Ta photo de profil n'est vue que par les amis que tu as acceptés et par ${myCoachWord('ton')}.`,
      ]; },
      go: { action: 'go-photo-vault', label: 'Ouvrir mes photos' },
      related: ['mesures'],
      actions: ['go-photo-vault'],
    }] : []),
    {
      id: 'donnees-visio', group: 'Santé, photos et visio', title: 'Les appels vidéo', icon: 'video', color: 'green',
      get lead() { return `Un appel vidéo va directement de ton appareil à celui de ${myCoachWord('ton')}, chiffré de bout en bout. Rien n'est enregistré.`; },
      get steps() { return [
        `Seulement entre ${coachWord('un')} et son élève, jamais avec quelqu'un d'autre.`,
        'Le serveur garde seulement qui appelle qui, et quand, 30 jours.',
        'Si le réseau l\'impose, un relais de Cloudflare transmet le flux chiffré sans pouvoir le lire.',
      ]; },
      go: { action: 'push-open', label: 'Ouvrir les notifications' },
      related: ['donnees-coach'],
      actions: ['push-open'],
    },
  ],
};
