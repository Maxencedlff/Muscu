// ═══════════════════════════════════════════════════════════
//  Guide de l'app : sujets regroupés par thème (Réglages › Guide de l'app)
//  Donnée seule : l'écran est dans js/features/guide.js
// ═══════════════════════════════════════════════════════════
'use strict';

// Chaque sujet : id (unique, sert de route « guide-topic:ID »), title, icon (symbole du sprite
// d'index.html), color (pastille : blue, green, orange, red, indigo, teal, purple), lead (une ou deux
// phrases), steps (au plus 5 étapes ou points), ordered (étapes à suivre dans l'ordre), iphone (réservé
// à l'app iPhone), related (sujets liés), actions (data-action des éléments décrits).
//
// Textes : js/core/lang/fr/guide.js et js/core/lang/en/guide.js (guide.<sujet>Title, …Lead, …S1 à S5), lus au
// chargement (changer de langue recharge l'app) ; ceux qui nomment le coach sont relus à chaque affichage (getters).
// Libellés de l'app entre crochets : « [Réglages] › [Repos par défaut] ». L'écran les met en valeur,
// et les tests unitaires (tests/unit/guide.mjs) vérifient que chaque libellé et chaque action existent
// bien dans le code, en anglais comme en français : un bouton renommé sans mise à jour du guide fait échouer les tests.
// Ton : tutoiement, phrases courtes, chemin exact pour chaque geste.

// Mots accordés au coach (« ton coach », « ta coach » ; « your coach » en anglais), relus à chaque texte :
// variables des textes du guide (js/core/lang/*/guide.js)
function guideCoachVars() {
  return { tonCoach: myCoachWord('Ton'), tonCoachLow: myCoachWord('ton'), monCoach: myCoachWord('Mon'), monCoachLow: myCoachWord('mon'),
    unCoach: coachWord('un'), leCoach: coachWord('le'), il: coachWord('il') };
}

// Photos de progression présentes ici (navigateur, ou app iOS dont la build a l'autorisation de l'appareil photo)
const GUIDE_PHOTOS = photosAllowedHere();
// Sujets écrits pour l'app iPhone (et le navigateur) ; l'app Android en lit une version adaptée (GUIDE_ANDROID)
const GUIDE_SECTIONS_IOS = [
  {
    id: 'commencer', title: t('guide.sectionCommencer'),
    topics: [
      {
        id: 'accueil', title: t('guide.accueilTitle'), icon: 'dumbbell', color: 'blue',
        lead: t('guide.accueilLead'),
        steps: [t('guide.accueilS1'), t('guide.accueilS2'), t('guide.accueilS3'), t('guide.accueilS4'), t('guide.accueilS5')],
        related: ['lancer-seance', 'recuperation', 'objectif'],
        actions: ['start-session', 'session-actions', 'go-settings', 'tour-replay'],
      },
      {
        id: 'choisir-programme', title: t('guide.choisirProgrammeTitle'), icon: 'list.bullet', color: 'indigo',
        lead: t('guide.choisirProgrammeLead'),
        steps: [
          t('guide.choisirProgrammeS1'),
          t('guide.choisirProgrammeS2'),
          t('guide.choisirProgrammeS3'),
          t('guide.choisirProgrammeS4'),
          t('guide.choisirProgrammeS5'),
        ],
        related: ['creer-programme', 'modifier-seance'],
        actions: ['go-active-programme', 'go-my-programmes', 'open-my-prog', 'go-prog-add', 'open-prog-info', 'prog-info-add', 'prog-info-use', 'toggle-my-prog-edit', 'remove-my-prog'],
      },
      {
        id: 'reglages', title: t('guide.reglagesTitle'), icon: 'gear', color: 'blue',
        lead: t('guide.reglagesLead'),
        steps: [t('guide.reglagesS1'), t('guide.reglagesS2'), t('guide.reglagesS3'), t('guide.reglagesS4'), t('guide.reglagesS5')],
        related: ['repos', 'objectif'],
        actions: ['go-settings', 'setting-rest', 'setting-unit', 'setting-sound', 'setting-vibrate', 'set-theme', 'set-silhouette'],
      },
    ],
  },
  {
    id: 'seance', title: t('guide.sectionSeance'),
    topics: [
      {
        id: 'lancer-seance', title: t('guide.lancerSeanceTitle'), icon: 'play', color: 'green', ordered: true,
        lead: t('guide.lancerSeanceLead'),
        steps: [
          t('guide.lancerSeanceS1'),
          t('guide.lancerSeanceS2'),
          t('guide.lancerSeanceS3'),
          t('guide.lancerSeanceS4'),
          t('guide.lancerSeanceS5'),
        ],
        related: ['noter-serie', 'terminer', 'recuperation'],
        actions: ['start-session', 'session-actions', 'resume-session', 'start-free-session'],
      },
      {
        id: 'noter-serie', title: t('guide.noterSerieTitle'), icon: 'checkmark', color: 'green',
        lead: t('guide.noterSerieLead'),
        steps: [t('guide.noterSerieS1'), t('guide.noterSerieS2'), t('guide.noterSerieS3'), t('guide.noterSerieS4'), t('guide.noterSerieS5')],
        related: ['charges', 'repos', 'records'],
        actions: ['validate-set', 'edit-set', 'save-edit-set', 'delete-set', 'add-set'],
      },
      {
        id: 'charges', title: t('guide.chargesTitle'), icon: 'dumbbell', color: 'blue',
        lead: t('guide.chargesLead'),
        steps: [t('guide.chargesS1'), t('guide.chargesS2'), t('guide.chargesS3'), t('guide.chargesS4')],
        related: ['noter-serie', 'lest', 'augmenter-charge'],
        actions: ['setting-unit'],
      },
      {
        id: 'repos', title: t('guide.reposTitle'), icon: 'timer', color: 'orange',
        lead: t('guide.reposLead'),
        steps: [t('guide.reposS1'), t('guide.reposS2'), t('guide.reposS3'), t('guide.reposS4'), t('guide.reposS5')],
        related: ['ecran-verrouille', 'menu-exercice'],
        actions: ['rest-adjust', 'skip-rest', 'expand-rest', 'collapse-rest', 'set-rest', 'set-ex-rest', 'setting-rest'],
      },
      {
        id: 'ecran-verrouille', title: t('guide.ecranVerrouilleTitle'), icon: 'timer', color: 'orange', iphone: true,
        lead: t('guide.ecranVerrouilleLead'),
        steps: [t('guide.ecranVerrouilleS1'), t('guide.ecranVerrouilleS2'), t('guide.ecranVerrouilleS3'), t('guide.ecranVerrouilleS4')],
        related: ['repos', 'duree'],
        actions: [],
      },
      {
        id: 'menu-exercice', title: t('guide.menuExerciceTitle'), icon: 'ellipsis', color: 'indigo',
        lead: t('guide.menuExerciceLead'),
        steps: [
          t('guide.menuExerciceS1'),
          t('guide.menuExerciceS2'),
          t('guide.menuExerciceS3'),
          t('guide.menuExerciceS4'),
          t('guide.menuExerciceS5'),
        ],
        related: ['ajouter-exercice', 'comment-faire', 'tempo', 'ordre-seance'],
        actions: ['ex-menu'],
      },
      {
        id: 'intensification', title: t('guide.intensificationTitle'), icon: 'flame', color: 'red',
        lead: t('guide.intensificationLead'),
        steps: [
          t('guide.intensificationS1'),
          t('guide.intensificationS2'),
          t('guide.intensificationS3'),
          t('guide.intensificationS4'),
          t('guide.intensificationS5'),
        ],
        related: ['menu-exercice', 'regler-exercice'],
      },
      {
        id: 'ordre-seance', title: t('guide.ordreSeanceTitle'), icon: 'list.bullet', color: 'orange',
        lead: t('guide.ordreSeanceLead'),
        steps: [t('guide.ordreSeanceS1'), t('guide.ordreSeanceS2'), t('guide.ordreSeanceS3'), t('guide.ordreSeanceS4'), t('guide.ordreSeanceS5')],
        related: ['menu-exercice', 'noter-serie'],
        actions: ['ex-later', 'ex-menu'],
      },
      {
        id: 'ajouter-exercice', title: t('guide.ajouterExerciceTitle'), icon: 'plus', color: 'blue',
        lead: t('guide.ajouterExerciceLead'),
        steps: [
          t('guide.ajouterExerciceS1'),
          t('guide.ajouterExerciceS2'),
          t('guide.ajouterExerciceS3'),
          t('guide.ajouterExerciceS4'),
          t('guide.ajouterExerciceS5'),
        ],
        related: ['bibliotheque', 'menu-exercice'],
        actions: ['add-session-ex', 'ax-pick', 'ax-equip', 'ax-muscle', 'ax-sets'],
      },
      {
        id: 'comment-faire', title: t('guide.commentFaireTitle'), icon: 'info.circle', color: 'teal',
        lead: t('guide.commentFaireLead'),
        steps: [t('guide.commentFaireS1'), t('guide.commentFaireS2'), t('guide.commentFaireS3'), t('guide.commentFaireS4')],
        related: ['bibliotheque', 'menu-exercice'],
        actions: ['ex-howto', 'go-library', 'open-library-ex'],
      },
      {
        id: 'terminer', title: t('guide.terminerTitle'), icon: 'checkmark', color: 'green', ordered: true,
        lead: t('guide.terminerLead'),
        steps: [t('guide.terminerS1'), t('guide.terminerS2'), t('guide.terminerS3'), t('guide.terminerS4')],
        related: ['partager-seance', 'records', 'historique'],
        actions: ['finish-session', 'summary-done'],
      },
    ],
  },
  {
    id: 'programmes', title: t('guide.sectionProgrammes'),
    topics: [
      {
        id: 'creer-programme', title: t('guide.creerProgrammeTitle'), icon: 'pencil', color: 'purple', ordered: true,
        lead: t('guide.creerProgrammeLead'),
        steps: [
          t('guide.creerProgrammeS1'),
          t('guide.creerProgrammeS2'),
          t('guide.creerProgrammeS3'),
          t('guide.creerProgrammeS4'),
          t('guide.creerProgrammeS5'),
        ],
        related: ['modifier-seance', 'choisir-programme', 'corbeille'],
        actions: ['new-programme', 'add-custom-session', 'toggle-prog-order', 'rename-programme', 'delete-programme'],
      },
      {
        id: 'modifier-seance', title: t('guide.modifierSeanceTitle'), icon: 'list.bullet', color: 'purple',
        lead: t('guide.modifierSeanceLead'),
        steps: [
          t('guide.modifierSeanceS1'),
          t('guide.modifierSeanceS2'),
          t('guide.modifierSeanceS3'),
          t('guide.modifierSeanceS4'),
          t('guide.modifierSeanceS5'),
        ],
        related: ['regler-exercice', 'recuperation'],
        actions: ['open-prog-session', 'go-editor', 'add-ex', 'lib-pick', 'lib-pick-multi', 'lib-pick-create', 'toggle-edit-mode', 'set-cooldown', 'del-ex'],
      },
      {
        id: 'regler-exercice', title: t('guide.reglerExerciceTitle'), icon: 'pencil', color: 'purple',
        lead: t('guide.reglerExerciceLead'),
        steps: [
          t('guide.reglerExerciceS1'),
          t('guide.reglerExerciceS2'),
          t('guide.reglerExerciceS3'),
          t('guide.reglerExerciceS4'),
          t('guide.reglerExerciceS5'),
        ],
        related: ['tempo', 'augmenter-charge', 'duree'],
        actions: ['edit-ex', 'save-ex', 'cancel-ex', 'ex-sets', 'ex-rest', 'ex-measure'],
      },
      {
        id: 'prise', title: t('guide.priseTitle'), icon: 'dumbbell', color: 'purple',
        lead: t('guide.priseLead'),
        steps: [t('guide.priseS1'), t('guide.priseS2'), t('guide.priseS3'), t('guide.priseS4'), t('guide.priseS5')],
        related: ['regler-exercice', 'programme-coach'],
        actions: ['ex-grip-pick', 'ex-grip', 'sess-grip'],
      },
      {
        id: 'bibliotheque', title: t('guide.bibliothequeTitle'), icon: 'dumbbell', color: 'teal',
        lead: t('guide.bibliothequeLead'),
        steps: [
          t('guide.bibliothequeS1'),
          t('guide.bibliothequeS2'),
          t('guide.bibliothequeS3'),
          t('guide.bibliothequeS4'),
          t('guide.bibliothequeS5'),
        ],
        related: ['comment-faire', 'ajouter-exercice'],
        actions: ['go-library', 'lib-equip', 'lib-muscle', 'open-library-ex', 'open-stats-ex'],
      },
      {
        id: 'partager-programme', title: t('guide.partagerProgrammeTitle'), icon: 'square.and.arrow.up', color: 'indigo',
        lead: t('guide.partagerProgrammeLead'),
        steps: [t('guide.partagerProgrammeS1'), t('guide.partagerProgrammeS2'), t('guide.partagerProgrammeS3'), t('guide.partagerProgrammeS4')],
        related: ['creer-programme'],
        actions: ['share-programme'],
      },
    ],
  },
  {
    id: 'cardio', title: t('guide.sectionCardio'),
    topics: [
      {
        id: 'cardio', title: t('guide.cardioTitle'), icon: 'flame', color: 'red',
        lead: t('guide.cardioLead'),
        steps: [t('guide.cardioS1'), t('guide.cardioS2'), t('guide.cardioS3'), t('guide.cardioS4'), t('guide.cardioS5')],
        related: ['courses-sante', 'recuperation'],
        actions: ['stats-cardio-mode', 'ex-measure'],
      },
      {
        id: 'duree', title: t('guide.dureeTitle'), icon: 'timer', color: 'teal', ordered: true,
        lead: t('guide.dureeLead'),
        steps: [t('guide.dureeS1'), t('guide.dureeS2'), t('guide.dureeS3'), t('guide.dureeS4'), t('guide.dureeS5')],
        related: ['ecran-verrouille', 'regler-exercice'],
        actions: ['start-effort', 'stop-effort', 'cancel-effort'],
      },
      {
        id: 'lest', title: t('guide.lestTitle'), icon: 'dumbbell', color: 'orange',
        lead: t('guide.lestLead'),
        steps: [t('guide.lestS1'), t('guide.lestS2'), t('guide.lestS3'), t('guide.lestS4'), t('guide.lestS5')],
        related: ['poids-corps', 'records'],
        actions: ['set-body-weight'],
      },
      {
        id: 'tempo', title: t('guide.tempoTitle'), icon: 'timer', color: 'indigo',
        lead: t('guide.tempoLead'),
        steps: [t('guide.tempoS1'), t('guide.tempoS2'), t('guide.tempoS3'), t('guide.tempoS4'), t('guide.tempoS5')],
        related: ['regler-exercice', 'menu-exercice'],
        actions: ['ex-tempo', 'ex-tempo-guide', 'ex-tempo-prep', 'start-effort'],
      },
    ],
  },
  {
    id: 'progres', title: t('guide.sectionProgres'),
    topics: [
      {
        id: 'records', title: t('guide.recordsTitle'), icon: 'flame', color: 'orange',
        lead: t('guide.recordsLead'),
        steps: [t('guide.recordsS1'), t('guide.recordsS2'), t('guide.recordsS3'), t('guide.recordsS4'), t('guide.recordsS5')],
        related: ['progres', 'augmenter-charge'],
        actions: ['info-1rm'],
      },
      {
        id: 'augmenter-charge', title: t('guide.augmenterChargeTitle'), icon: 'chart', color: 'green',
        lead: t('guide.augmenterChargeLead'),
        steps: [
          t('guide.augmenterChargeS1'),
          t('guide.augmenterChargeS2'),
          t('guide.augmenterChargeS3'),
          t('guide.augmenterChargeS4'),
          t('guide.augmenterChargeS5'),
        ],
        related: ['regler-exercice', 'records'],
        actions: ['bump-weight'],
      },
      {
        id: 'progres', title: t('guide.progresTitle'), icon: 'chart', color: 'green',
        lead: t('guide.progresLead'),
        steps: [t('guide.progresS1'), t('guide.progresS2'), t('guide.progresS3'), t('guide.progresS4'), t('guide.progresS5')],
        related: ['records', 'muscles'],
        actions: ['go-stats', 'open-stats-ex', 'stats-mode', 'go-stats-overview'],
      },
      {
        // Photos absentes de l'app iOS tant que sa build n'a pas l'autorisation de l'appareil photo
        // (photosAllowedHere, js/data/progress-photos.js, chargé avant ce fichier)
        id: 'mesures', title: t(GUIDE_PHOTOS ? 'guide.mesuresTitlePhotos' : 'guide.mesuresTitle'), icon: 'ruler', color: 'teal',
        lead: t(GUIDE_PHOTOS ? 'guide.mesuresLeadPhotos' : 'guide.mesuresLead'),
        get steps() { const coach = guideCoachVars(); return [
          t('guide.mesuresS1'),
          ...(GUIDE_PHOTOS ? [
            t('guide.mesuresPhotosS2'),
            t('guide.mesuresPhotosS3'),
            t('guide.mesuresPhotosS4'),
            t('guide.mesuresPhotosS5', coach),
          ] : [
            t('guide.mesuresS2', coach),
            t('guide.mesuresS3'),
          ]),
        ]; },
        related: ['poids-corps', 'export'],
        actions: ['go-body-measures', 'bm-add', 'open-body-measure', ...(GUIDE_PHOTOS ? ['go-photo-vault', 'photo-add'] : [])],
      },
      {
        id: 'muscles', title: t('guide.musclesTitle'), icon: 'chart', color: 'red',
        lead: t('guide.musclesLead'),
        steps: [t('guide.musclesS1'), t('guide.musclesS2'), t('guide.musclesS3'), t('guide.musclesS4'), t('guide.musclesS5')],
        related: ['recuperation', 'progres'],
        actions: ['muscle-span', 'go-stats-muscles', 'declare-muscles', 'reset-muscles'],
      },
      {
        id: 'recuperation', title: t('guide.recuperationTitle'), icon: 'clock.history', color: 'green',
        lead: t('guide.recuperationLead'),
        steps: [
          t('guide.recuperationS1'),
          t('guide.recuperationS2'),
          t('guide.recuperationS3'),
          t('guide.recuperationS4'),
          t('guide.recuperationS5'),
        ],
        related: ['accueil', 'modifier-seance'],
        actions: ['set-cooldown', 'session-actions'],
      },
      {
        id: 'objectif', title: t('guide.objectifTitle'), icon: 'flame', color: 'orange',
        lead: t('guide.objectifLead'),
        steps: [t('guide.objectifS1'), t('guide.objectifS2'), t('guide.objectifS3')],
        related: ['accueil', 'progres'],
        actions: ['setting-weekly-goal'],
      },
      {
        id: 'historique', title: t('guide.historiqueTitle'), icon: 'clock.history', color: 'blue',
        lead: t('guide.historiqueLead'),
        steps: [t('guide.historiqueS1'), t('guide.historiqueS2'), t('guide.historiqueS3'), t('guide.historiqueS4'), t('guide.historiqueS5')],
        related: ['seance-passee', 'corbeille', 'partager-seance'],
        actions: ['hist-filter', 'open-history', 'edit-session', 'delete-session', 'swipe-delete-session'],
      },
      {
        id: 'seance-passee', title: t('guide.seancePasseeTitle'), icon: 'plus', color: 'blue', ordered: true,
        lead: t('guide.seancePasseeLead'),
        steps: [
          t('guide.seancePasseeS1'),
          t('guide.seancePasseeS2'),
          t('guide.seancePasseeS3'),
          t('guide.seancePasseeS4'),
          t('guide.seancePasseeS5'),
        ],
        related: ['historique'],
        actions: ['go-add-session', 'add-other', 'add-copy-prev', 'add-past-ex', 'save-past-session'],
      },
      {
        id: 'partager-seance', title: t('guide.partagerSeanceTitle'), icon: 'square.and.arrow.up', color: 'purple',
        lead: t('guide.partagerSeanceLead'),
        steps: [t('guide.partagerSeanceS1'), t('guide.partagerSeanceS2'), t('guide.partagerSeanceS3')],
        related: ['terminer', 'historique'],
        actions: ['share-story', 'share-story-send'],
      },
      {
        id: 'corbeille', title: t('guide.corbeilleTitle'), icon: 'trash', color: 'red',
        lead: t('guide.corbeilleLead'),
        steps: [t('guide.corbeilleS1'), t('guide.corbeilleS2'), t('guide.corbeilleS3'), t('guide.corbeilleS4')],
        related: ['historique', 'creer-programme'],
        actions: ['go-trash', 'trash-session', 'trash-programme', 'trash-empty'],
      },
    ],
  },
  {
    id: 'apple', title: t('guide.sectionApple'),
    topics: [
      {
        id: 'sante', title: t('guide.santeTitle'), icon: 'flame', color: 'red', iphone: true,
        lead: t('guide.santeLead'),
        steps: [t('guide.santeS1'), t('guide.santeS2'), t('guide.santeS3'), t('guide.santeS4'), t('guide.santeS5')],
        related: ['poids-corps', 'courses-sante'],
        actions: ['setting-health', 'health-backfill'],
      },
      {
        id: 'poids-corps', title: t('guide.poidsCorpsTitle'), icon: 'chart', color: 'teal',
        lead: t('guide.poidsCorpsLead'),
        steps: [t('guide.poidsCorpsS1'), t('guide.poidsCorpsS2'), t('guide.poidsCorpsS3'), t('guide.poidsCorpsS4'), t('guide.poidsCorpsS5')],
        related: ['lest', 'sante'],
        actions: ['set-body-weight', 'retry-body-weight'],
      },
      {
        id: 'courses-sante', title: t('guide.coursesSanteTitle'), icon: 'clock.history', color: 'green', iphone: true,
        lead: t('guide.coursesSanteLead'),
        steps: [t('guide.coursesSanteS1'), t('guide.coursesSanteS2'), t('guide.coursesSanteS3'), t('guide.coursesSanteS4')],
        related: ['sante', 'cardio', 'recuperation'],
        actions: ['health-workouts-auth'],
      },
      {
        id: 'musique', title: t('guide.musiqueTitle'), icon: 'music', color: 'red', iphone: true,
        lead: t('guide.musiqueLead'),
        steps: [t('guide.musiqueS1'), t('guide.musiqueS2'), t('guide.musiqueS3'), t('guide.musiqueS4')],
        related: ['sante'],
        actions: ['setting-music', 'music-play', 'music-pause', 'music-next', 'music-previous'],
      },
    ],
  },
  {
    id: 'coach', title: t('guide.sectionCoach'),
    topics: [
      {
        id: 'rejoindre-coach', title: t('guide.rejoindreCoachTitle', guideCoachVars()), icon: 'person.2', color: 'indigo', iphone: true, ordered: true,
        get lead() { return t('guide.rejoindreCoachLead', guideCoachVars()); },
        get steps() { const coach = guideCoachVars(); return [
          t('guide.rejoindreCoachS1', coach),
          t('guide.rejoindreCoachS2', coach),
          t('guide.rejoindreCoachS3', coach),
          t('guide.rejoindreCoachS4', coach),
        ]; },
        related: ['programme-coach', 'coacher'],
        actions: ['coach-open-settings', 'coach-join', 'coach-age', 'coach-accept', 'coach-leave'],
      },
      {
        id: 'programme-coach', title: t('guide.programmeCoachTitle', guideCoachVars()), icon: 'list.bullet', color: 'indigo', iphone: true,
        get lead() { return t('guide.programmeCoachLead', guideCoachVars()); },
        get steps() { const coach = guideCoachVars(); return [
          t('guide.programmeCoachS1'),
          t('guide.programmeCoachS2'),
          t('guide.programmeCoachS3', coach),
          t('guide.programmeCoachS4', coach),
        ]; },
        related: ['rejoindre-coach', 'modifier-seance'],
        actions: ['coach-add-prog', 'coach-tip'],
      },
      {
        id: 'coacher', title: t('guide.coacherTitle'), icon: 'person.2', color: 'purple', iphone: true,
        lead: t('guide.coacherLead'),
        steps: [t('guide.coacherS1'), t('guide.coacherS2'), t('guide.coacherS3'), t('guide.coacherS4'), t('guide.coacherS5')],
        related: ['rejoindre-coach', 'programme-coach'],
        actions: ['coach-invite', 'coach-comment', 'coach-send', 'coach-remove'],
      },
    ],
  },
  {
    id: 'compte', title: t('guide.sectionCompte'),
    topics: [
      {
        id: 'compte', title: t('guide.compteTitle'), icon: 'gear', color: 'blue', iphone: true,
        lead: t('guide.compteLead'),
        steps: [t('guide.compteS1'), t('guide.compteS2'), t('guide.compteS3'), t('guide.compteS4'), t('guide.compteS5')],
        related: ['icloud', 'export'],
        actions: ['go-account', 'account-sync', 'account-sign-out', 'account-delete'],
      },
      {
        id: 'icloud', title: t('guide.icloudTitle'), icon: 'arrow.clockwise', color: 'teal', iphone: true,
        lead: t('guide.icloudLead'),
        steps: [t('guide.icloudS1'), t('guide.icloudS2'), t('guide.icloudS3'), t('guide.icloudS4'), t('guide.icloudS5')],
        related: ['compte', 'export'],
        actions: ['wipe-data'],
      },
      {
        id: 'export', title: t('guide.exportTitle'), icon: 'square.and.arrow.up', color: 'indigo',
        lead: t('guide.exportLead'),
        steps: [
          t(GUIDE_PHOTOS ? 'guide.exportS1Photos' : 'guide.exportS1'),
          t('guide.exportS2'),
          t('guide.exportS3'),
          t('guide.exportS4'),
          t(GUIDE_PHOTOS ? 'guide.exportS5Photos' : 'guide.exportS5'),
        ],
        related: ['icloud', 'compte', 'corbeille'],
        actions: ['export', 'import', 'wipe-data'],
      },
    ],
  },
  {
    id: 'abonnement', title: t('guide.sectionAbonnement'),
    topics: [
      {
        id: 'essai', title: t('guide.essaiTitle'), icon: 'flame', color: 'orange', iphone: true,
        lead: t('guide.essaiLead'),
        steps: [
          t('guide.essaiS1'),
          t('guide.essaiS2'),
          t('guide.essaiS3'),
          t('guide.essaiS4'),
          t('guide.essaiS5', guideCoachVars()),
        ],
        related: ['abonnement-gerer', 'compte'],
        actions: ['pay-open', 'pay-buy'],
      },
      {
        id: 'abonnement-gerer', title: t('guide.abonnementGererTitle'), icon: 'gear', color: 'blue', iphone: true,
        lead: t('guide.abonnementGererLead'),
        steps: [
          t('guide.abonnementGererS1'),
          t('guide.abonnementGererS2'),
          t('guide.abonnementGererS3'),
          t('guide.abonnementGererS4'),
          t('guide.abonnementGererS5'),
        ],
        related: ['essai', 'compte'],
        actions: ['access-open-settings', 'pay-manage', 'pay-restore', 'pay-apple-code'],
      },
    ],
  },
];

// ── App Android (vague A, 30/11/2026, docs/ANDROID.md) ──────────────────────────────────────────────────────
// false : sujet absent sur Android (fonction propre à l'iPhone : écran verrouillé et Dynamic Island, Apple Music, copie
// iCloud, abonnement qui ne s'achète pas encore sur Android). Objet : champs remplacés (Health Connect au lieu
// d'Apple Santé, rien sur Face ID ni le trousseau iCloud : pas de coffre à photos sur Android pour l'instant),
// iphone: false pour un sujet désormais ouvert sur Android (compte, coach). Les autres sujets restent tels quels.
const GUIDE_ANDROID = {
  'ecran-verrouille': false,
  repos: {
    related: ['menu-exercice'],
    steps: [t('guide.reposS1'), t('guide.reposS2'), t('guide.reposS3'), t('guide.reposS4'), t('guide.androidReposS5')],
  },
  'partager-programme': {
    steps: [t('guide.partagerProgrammeS1'), t('guide.partagerProgrammeS2'), t('guide.partagerProgrammeS3'), t('guide.androidPartagerProgrammeS4')],
  },
  musique: false,
  icloud: false,
  essai: false,
  'abonnement-gerer': false,
  sante: {
    title: t('guide.androidSanteTitle'), iphone: false,
    lead: t('guide.androidSanteLead'),
    steps: [t('guide.androidSanteS1'), t('guide.androidSanteS2'), t('guide.androidSanteS3'), t('guide.androidSanteS4'), t('guide.androidSanteS5')],
  },
  'courses-sante': {
    iphone: false,
    lead: t('guide.androidCoursesSanteLead'),
    steps: [t('guide.coursesSanteS1'), t('guide.androidCoursesSanteS2'), t('guide.coursesSanteS3'), t('guide.androidCoursesSanteS4')],
  },
  'poids-corps': {
    lead: t('guide.androidPoidsCorpsLead'),
    steps: [
      t('guide.androidPoidsCorpsS1'),
      t('guide.androidPoidsCorpsS2'),
      t('guide.androidPoidsCorpsS3'),
      t('guide.androidPoidsCorpsS4'),
      t('guide.poidsCorpsS5'),
    ],
  },
  lest: {
    steps: [t('guide.lestS1'), t('guide.lestS2'), t('guide.lestS3'), t('guide.androidLestS4'), t('guide.lestS5')],
  },
  mesures: {
    title: t('guide.mesuresTitle'),
    lead: t('guide.androidMesuresLead'),
    get steps() { return [
      t('guide.mesuresS1'),
      t('guide.androidMesuresS2', guideCoachVars()),
      t('guide.mesuresS3'),
    ]; },
  },
  compte: {
    iphone: false,
    steps: [t('guide.androidCompteS1'), t('guide.compteS2'), t('guide.androidCompteS3'), t('guide.androidCompteS4'), t('guide.androidCompteS5')],
    related: ['export'],
  },
  'rejoindre-coach': { iphone: false },
  'programme-coach': { iphone: false },
  coacher: { iphone: false },
};

// Sections vues sur Android : sujets retirés ou adaptés. Copie qui garde les getters (textes accordés au coach,
// recalculés à chaque lecture) ; une section vidée disparaît.
function guideAndroid(sections, overrides = GUIDE_ANDROID) {
  return sections.map(s => ({ ...s, topics: s.topics.filter(t => overrides[t.id] !== false).map(t => {
    const copy = Object.create(Object.getPrototypeOf(t), Object.getOwnPropertyDescriptors(t));
    const o = overrides[t.id];
    if (o) Object.defineProperties(copy, Object.getOwnPropertyDescriptors(o));
    return copy;
  }) })).filter(s => s.topics.length);
}
const GUIDE_SECTIONS = byPlatform({ ios: GUIDE_SECTIONS_IOS, android: guideAndroid(GUIDE_SECTIONS_IOS) });

// Tous les sujets, dans l'ordre de l'écran, chacun avec sa section
// Section ajoutée en place (pas de copie) : les textes accordés au coach (getters) restent calculés à chaque lecture
const GUIDE_TOPICS = GUIDE_SECTIONS.flatMap(s => s.topics.map(t => Object.assign(t, { section: s.id })));

function guideTopic(id) { return GUIDE_TOPICS.find(t => t.id === id) || null; }

// Texte brut d'un sujet (libellés sans crochets) : recherche et VoiceOver
function guidePlain(str) { return String(str ?? '').replace(/\[([^\]]+)\]/g, '$1'); }

// Libellés de l'app cités par un sujet : « [Réglages] › [Repos par défaut] » → ['Réglages', 'Repos par défaut']
function guideLabels(topic) {
  return [topic.lead, ...(topic.steps || [])].flatMap(s => [...String(s).matchAll(/\[([^\]]+)\]/g)].map(m => m[1]));
}

// Recherche : chaque mot tapé (sans accents ni majuscules) doit apparaître dans le titre ou le texte
function guideSearch(query) {
  const words = normName(query).split(' ').filter(Boolean);
  if (!words.length) return GUIDE_TOPICS;
  return GUIDE_TOPICS.filter(t => {
    const hay = normName([t.title, t.lead, ...(t.steps || [])].map(guidePlain).join(' '));
    return words.every(w => hay.includes(w));
  });
}
