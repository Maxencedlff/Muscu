// ═══════════════════════════════════════════════════════════
//  Guide de l'app : sujets regroupés par thème (Réglages › Guide de l'app). Donnée seule : écran dans js/features/guide.js
// ═══════════════════════════════════════════════════════════
'use strict';

// Chaque sujet : id (unique, sert de route « guide-topic:ID »), title, icon (symbole du sprite
// d'index.html), color (pastille : blue, green, orange, red, indigo, teal, purple), lead (une ou deux
// phrases), steps (au plus 5 étapes ou points), ordered (étapes à suivre dans l'ordre), iphone (réservé
// à l'app iPhone), related (sujets liés), actions (data-action des éléments décrits).
//
// Libellés de l'app entre crochets : « [Réglages] › [Repos par défaut] ». L'écran les met en valeur,
// et les tests unitaires (tests/unit/guide.mjs) vérifient que chaque libellé et chaque action existent
// bien dans le code : un bouton renommé sans mise à jour du guide fait échouer les tests.
// Ton : tutoiement, phrases courtes, chemin exact pour chaque geste.

// Photos de progression présentes ici (navigateur, ou app iOS dont la build a l'autorisation de l'appareil photo)
const GUIDE_PHOTOS = photosAllowedHere();
// Sujets écrits pour l'app iPhone (et le navigateur) ; l'app Android en lit une version adaptée (GUIDE_ANDROID)
const GUIDE_SECTIONS_IOS = [
  {
    id: 'commencer', title: 'Commencer',
    topics: [
      {
        id: 'accueil', title: 'L\'écran Entraînement', icon: 'dumbbell', color: 'blue',
        lead: 'L\'onglet [Entraînement] s\'ouvre au lancement. Il te propose la prochaine séance de ton programme. La visite et les conseils de chaque partie se revoient dans [Réglages] › [Revoir la visite].',
        steps: [
          'La carte du haut montre la séance du jour. Touche [Démarrer] pour la lancer.',
          '[À battre aujourd\'hui] rappelle ta dernière performance sur les premiers exercices, avec un petit objectif en plus.',
          '[Cette semaine] compte tes séances face à ton objectif. Touche la carte pour ouvrir [Progrès].',
          '[Ensuite] (ton programme) ou [Autres séances] (programme intégré) liste les autres séances et le temps de récupération restant.',
          'La roue en haut à droite ouvre les [Réglages], ton compte compris.',
        ],
        related: ['lancer-seance', 'recuperation', 'objectif'],
        actions: ['start-session', 'session-actions', 'go-settings', 'tour-replay'],
      },
      {
        id: 'choisir-programme', title: 'Choisir un programme', icon: 'list.bullet', color: 'indigo',
        lead: 'Tes programmes sont dans l\'onglet [Programme], dans l\'ordre que tu choisis. L\'app en propose 7, de Corps entier (Full Body) à Un muscle par jour (Bro Split).',
        steps: [
          'Va dans [Programme] et touche celui que tu veux, puis [Utiliser ce programme]. Le programme actif porte la mention « Programme actif ».',
          '[Ajouter un programme] › [Tous les programmes] : chaque fiche décrit le programme et ses muscles. [Ajouter à mes programmes] le range dans ta liste. [Utiliser ce programme] l\'active tout de suite.',
          '[Ranger], en haut de la liste, range tes programmes avec la poignée ≡. [Retirer] enlève un programme de ta liste ; il reste dans [Tous les programmes].',
          'Sur l\'accueil, la ligne « Programme » sous la date ouvre la page de ton programme.',
          'Changer de programme garde ton historique.',
        ],
        related: ['creer-programme', 'modifier-seance'],
        actions: ['go-active-programme', 'go-my-programmes', 'open-my-prog', 'go-prog-add', 'open-prog-info', 'prog-info-add', 'prog-info-use', 'toggle-my-prog-edit', 'remove-my-prog'],
      },
      {
        id: 'reglages', title: 'Réglages de base', icon: 'gear', color: 'blue',
        lead: 'Ouvre les [Réglages] avec la roue en haut à droite de l\'accueil ou de l\'onglet [Programme].',
        steps: [
          '[Repos par défaut] : le repos entre deux séries, pour les exercices qui n\'ont pas le leur.',
          '[Unité] : kg ou lbs. Tout l\'affichage suit, tes séances ne changent pas.',
          '[Sons] et [Vibrations] : bips du repos et retour au toucher. [Volume] : [Fort] pour entendre les bips par-dessus la musique.',
          '[Thème] : [Auto], [Clair] ou [Sombre].',
          '[Silhouette] : la carte des muscles en version [Femme] ou [Homme].',
        ],
        related: ['repos', 'objectif'],
        actions: ['go-settings', 'setting-rest', 'setting-unit', 'setting-sound', 'setting-vibrate', 'set-theme', 'set-silhouette'],
      },
    ],
  },
  {
    id: 'seance', title: 'Pendant la séance',
    topics: [
      {
        id: 'lancer-seance', title: 'Lancer une séance', icon: 'play', color: 'green', ordered: true,
        lead: 'Une séance se lance depuis l\'onglet [Entraînement].',
        steps: [
          'Touche [Démarrer] sur la prochaine séance. Pour une autre, touche-la dans [Ensuite] ou [Autres séances], puis [Démarrer].',
          'Si la récupération n\'est pas finie, une ligne te prévient. Dans un programme intégré, le bouton devient [Démarrer quand même] ; dans ton programme, il reste [Démarrer].',
          'Les séries sont remplies avec ta dernière séance. Sous le nom de l\'exercice, [Objectif] rappelle la série à battre. Il passe au vert quand tu l\'atteins.',
          'La flèche en haut à gauche réduit la séance sans l\'arrêter. Une barre en bas de l\'écran permet d\'y revenir.',
          'Hors programme, touche [Séance libre] sous tes séances. Elle commence vide et ton programme ne change pas.',
        ],
        related: ['noter-serie', 'terminer', 'recuperation'],
        actions: ['start-session', 'session-actions', 'resume-session', 'start-free-session'],
      },
      {
        id: 'noter-serie', title: 'Noter une série', icon: 'checkmark', color: 'green',
        lead: 'Chaque ligne est une série. La colonne [Avant] montre ce que tu as fait la dernière fois.',
        steps: [
          'Tape la charge et les reps. Une case vide prend la valeur grise, ton objectif.',
          'Touche le rond à droite pour valider. Le repos démarre tout seul.',
          'Après une erreur, [Annuler] reste quelques secondes sur la ligne, à la place de [Avant].',
          'Touche une série validée pour la corriger. Glisse-la vers la gauche pour la [Supprimer]. Avec VoiceOver, [Supprimer] est juste avant la série.',
          'Le bouton [Série] sous l\'exercice ajoute une série.',
        ],
        related: ['charges', 'repos', 'records'],
        actions: ['validate-set', 'edit-set', 'save-edit-set', 'delete-set', 'add-set'],
      },
      {
        id: 'charges', title: 'Charges en kg ou en lbs', icon: 'dumbbell', color: 'blue',
        lead: 'La charge se tape dans la colonne [kg] (ou [lbs]), avec une virgule ou un point.',
        steps: [
          '[Réglages] › [Unité] passe tout l\'affichage en kg ou en lbs. Tes séances ne sont pas modifiées.',
          'Si tu changes la charge d\'une série, la suivante prend la même.',
          'Laisse la charge vide pour un exercice sans poids.',
          'Une valeur loin de tes habitudes, comme 180 reps au lieu de 18, demande une confirmation : [Valeur inhabituelle].',
        ],
        related: ['noter-serie', 'lest', 'augmenter-charge'],
        actions: ['setting-unit'],
      },
      {
        id: 'repos', title: 'Repos et minuteur', icon: 'timer', color: 'orange',
        lead: 'Le repos démarre quand tu valides une série. Il se règle sans quitter la séance.',
        steps: [
          'En bas de l\'écran : [−15] ou [+15] secondes, ou [Passer].',
          'Touche le chrono pour l\'agrandir et choisir une durée toute prête. [Réduire] le referme.',
          'Le lien « Repos » sous le nom de l\'exercice change le repos de cet exercice. Il est gardé dans le programme.',
          'Le repos de tous les autres exercices se règle dans [Réglages] › [Repos par défaut].',
          'Dans l\'app iPhone, une notification annonce la fin du repos quand l\'app est en arrière-plan.',
        ],
        related: ['ecran-verrouille', 'menu-exercice'],
        actions: ['rest-adjust', 'skip-rest', 'expand-rest', 'collapse-rest', 'set-rest', 'set-ex-rest', 'setting-rest'],
      },
      {
        id: 'ecran-verrouille', title: 'Le repos sur l\'écran verrouillé', icon: 'timer', color: 'orange', iphone: true,
        lead: 'Dans l\'app iPhone, le repos en cours s\'affiche sur l\'écran verrouillé, et dans la Dynamic Island des iPhone qui en ont une.',
        steps: [
          'Le compte à rebours y tourne tout seul, avec la série qui suit.',
          'Il suit tes changements : 15 secondes en plus ou en moins, autre durée.',
          'Le chrono d\'un exercice en durée, comme le gainage, s\'y affiche aussi.',
          'Il disparaît dès que le repos se termine ou que tu le passes.',
        ],
        related: ['repos', 'duree'],
        actions: [],
      },
      {
        id: 'menu-exercice', title: 'Le menu ··· d\'un exercice', icon: 'ellipsis', color: 'indigo',
        lead: 'Le bouton ··· à droite du nom d\'un exercice regroupe ses options pendant la séance.',
        steps: [
          '[Plus tard] met l\'exercice en dernier, [Faire maintenant] le passe avant celui en cours. [Monter] et [Descendre] le déplacent d\'un cran.',
          '[Comment faire] ouvre les consignes de l\'exercice.',
          '[Remplacer l\'exercice], [Régler le repos] et [Tempo] agissent sur cet exercice.',
          '[Relancer le repos] redémarre le chrono.',
          '[Retirer l\'exercice] l\'enlève de cette séance seulement. Le programme ne change pas.',
        ],
        related: ['ajouter-exercice', 'comment-faire', 'tempo', 'ordre-seance'],
        actions: ['ex-menu'],
      },
      {
        id: 'intensification', title: 'Techniques d\'intensification', icon: 'flame', color: 'red',
        lead: 'Une série peut porter une technique d\'intensification, notée sur une petite ligne en dessous.',
        steps: [
          'Touche le numéro d\'une série (un point dessous l\'indique). À la barre, au tempo ou en superset : ··· › [Technique d\'intensification…].',
          'Drop set (charge baissée, sans repos), rest-pause et cluster (même charge après 15 à 20 s) ajoutent une ligne sous la série. Elle se valide comme une série.',
          'Lourde (ta série la plus lourde) et Allégée (une série plus légère après) marquent la série, sans ligne en plus.',
          'Les lignes du dessous comptent dans le volume, jamais dans les records.',
          'Pour la poser à chaque séance : [Technique] dans la fiche de l\'exercice du programme.',
        ],
        related: ['menu-exercice', 'regler-exercice'],
      },
      {
        id: 'ordre-seance', title: 'Une machine est prise', icon: 'list.bullet', color: 'orange',
        lead: 'Pendant la séance, tu peux changer l\'ordre des exercices.',
        steps: [
          'Touche [Plus tard] en bas de l\'exercice en cours. Il passe en dernier et le suivant prend sa place.',
          'Pour un autre exercice, touche une de ses séries. Ou ··· › [Faire maintenant] pour le passer avant.',
          '[Monter] et [Descendre], dans le même menu, le déplacent d\'un cran.',
          'Un superset se déplace toujours en entier. Les séries déjà validées sont gardées.',
          'Pour revenir en arrière, touche [Annuler] dans le message.',
        ],
        related: ['menu-exercice', 'noter-serie'],
        actions: ['ex-later', 'ex-menu'],
      },
      {
        id: 'ajouter-exercice', title: 'Ajouter ou remplacer un exercice', icon: 'plus', color: 'blue',
        lead: '[Ajouter un exercice], en bas de la séance, ouvre la recherche dans la bibliothèque.',
        steps: [
          'Tape un nom ou un muscle. Les pastilles de matériel ([Haltères et banc]…) et de muscles ([Bras], puis [Biceps]…) réduisent la liste.',
          'Choisis le nombre de [Séries]. Active [Ajouter au programme] pour le retrouver la prochaine fois.',
          'Un exercice introuvable ? [Créer] l\'ajoute avec le nom tapé.',
          'Pour remplacer : ··· › [Remplacer l\'exercice]. Les exercices des mêmes muscles sont en tête, avec [Plus facile] et [Plus dur].',
          'Les séries déjà validées restent sur l\'ancien exercice.',
        ],
        related: ['bibliotheque', 'menu-exercice'],
        actions: ['add-session-ex', 'ax-pick', 'ax-equip', 'ax-muscle', 'ax-sets'],
      },
      {
        id: 'comment-faire', title: 'Comment faire un exercice', icon: 'info.circle', color: 'teal',
        lead: 'Chaque exercice de la bibliothèque a sa fiche : les consignes et l\'erreur la plus fréquente.',
        steps: [
          'Pendant la séance, touche le nom de l\'exercice (suivi d\'un i) ou ··· › [Comment faire].',
          'Hors séance : [Programme] › [Bibliothèque d\'exercices], puis l\'exercice.',
          'La fiche montre aussi les muscles travaillés, le matériel et une version plus facile ou plus dure.',
          'Un exercice que tu as créé n\'a pas de fiche.',
        ],
        related: ['bibliotheque', 'menu-exercice'],
        actions: ['ex-howto', 'go-library', 'open-library-ex'],
      },
      {
        id: 'terminer', title: 'Terminer la séance', icon: 'checkmark', color: 'green', ordered: true,
        lead: 'Touche [Terminer] en haut à droite quand tu as fini.',
        steps: [
          '[Enregistrer la séance] la range dans l\'historique. [Abandonner la séance] la supprime.',
          'Seules les séries validées sont enregistrées.',
          'Le bilan affiche la durée, le volume, les séries et tes [Nouveaux records].',
          'Écris une note si tu veux, puis touche [Terminé].',
        ],
        related: ['partager-seance', 'records', 'historique'],
        actions: ['finish-session', 'summary-done'],
      },
    ],
  },
  {
    id: 'programmes', title: 'Programmes',
    topics: [
      {
        id: 'creer-programme', title: 'Créer un programme', icon: 'pencil', color: 'purple', ordered: true,
        lead: 'Un programme à toi peut avoir autant de séances que tu veux.',
        steps: [
          '[Programme] › [Ajouter un programme] › [Créer un programme]. Donne-lui un nom, puis pars d\'un [Programme vide] ou d\'une copie.',
          '[Ajouter une séance] : nom et description.',
          '[Ordre des séances] range les séances avec la poignée ≡, par exemple dans l\'ordre de ta semaine. Sur l\'accueil, [Changer l\'ordre] ouvre le même écran.',
          'L\'accueil te propose les séances dans cet ordre. Celle que tu fais repasse en fin de file.',
          'En bas de la page du programme : [Renommer le programme] ou [Supprimer le programme]. Un programme supprimé va dans [Supprimés récemment].',
        ],
        related: ['modifier-seance', 'choisir-programme', 'corbeille'],
        actions: ['new-programme', 'add-custom-session', 'toggle-prog-order', 'rename-programme', 'delete-programme'],
      },
      {
        id: 'modifier-seance', title: 'Modifier une séance', icon: 'list.bullet', color: 'purple',
        lead: 'Dans l\'onglet [Programme], touche ton programme, puis une séance pour voir et changer ses exercices.',
        steps: [
          '[Ajouter un exercice] ouvre la bibliothèque. Touche un exercice : son réglage s\'ouvre, [OK] l\'ajoute. [Sélectionner] pour en prendre plusieurs.',
          '[Modifier] affiche la poignée ≡ pour changer l\'ordre, et le bouton − pour supprimer un exercice.',
          '[Récupération] : 24, 48, 72 ou 96 h avant que la séance soit de nouveau prête.',
          'Dans tes propres programmes, [Nom et description] et [Supprimer la séance] sont en bas de l\'écran.',
          'Depuis l\'accueil, [Modifier les exercices] ouvre directement la prochaine séance.',
        ],
        related: ['regler-exercice', 'recuperation'],
        actions: ['open-prog-session', 'go-editor', 'add-ex', 'lib-pick', 'lib-pick-multi', 'lib-pick-create', 'toggle-edit-mode', 'set-cooldown', 'del-ex'],
      },
      {
        id: 'regler-exercice', title: 'Régler un exercice', icon: 'pencil', color: 'purple',
        lead: 'Dans une séance du programme, touche un exercice pour ouvrir sa fiche.',
        steps: [
          '[Séries] et [Repos] : le nombre de séries et un repos propre à cet exercice.',
          '[Mesure] : [Reps], [Durée] pour les maintiens comme le gainage, ou [Cardio] pour la distance et les minutes.',
          '[Tempo] : la vitesse de chaque rep.',
          '[Progression] : un [Objectif] de charge, puis les reps. [Fourchette] : [Bas de fourchette] et [Haut de fourchette], par exemple 8 à 12. [Fixe] : [Reps par série], par exemple 4\u00a0×\u00a012.',
          'Renommer un exercice garde son historique. L\'app propose de renommer aussi tes anciennes séances.',
        ],
        related: ['tempo', 'augmenter-charge', 'duree'],
        actions: ['edit-ex', 'save-ex', 'cancel-ex', 'ex-sets', 'ex-rest', 'ex-measure'],
      },
      {
        id: 'prise', title: 'Type de prise', icon: 'dumbbell', color: 'purple',
        lead: 'Précise la prise des tirages, rowings, tractions, développés, curls et soulevés de terre.',
        steps: [
          'Dans [Programme], touche la séance puis l\'exercice : rubrique [Prise]. Pendant la séance : ··· › [Choisir la prise].',
          '[Pronation] : paumes vers l\'avant ou vers le bas. [Supination] : paumes vers toi. [Neutre] : paumes face à face.',
          'Choisis aussi la largeur et la poignée quand l\'exercice en a. Touche à nouveau un choix pour le retirer.',
          'La prise s\'affiche sous le nom de l\'exercice pendant la séance. Si elle a changé depuis la dernière fois, l\'app te le rappelle.',
          'Records et colonne Avant restent ceux de l\'exercice. Pour suivre une variante à part, crée un exercice à son nom.',
        ],
        related: ['regler-exercice', 'programme-coach'],
        actions: ['ex-grip-pick', 'ex-grip', 'sess-grip'],
      },
      {
        id: 'bibliotheque', title: 'La bibliothèque d\'exercices', icon: 'dumbbell', color: 'teal',
        lead: '[Programme] › [Bibliothèque d\'exercices] liste tous les exercices connus de l\'app, rangés par zone du corps.',
        steps: [
          'Cherche par nom, muscle ou matériel, ou filtre par matériel et par groupe de muscles ([Dos], puis [Grand dorsal]…).',
          'Chaque fiche montre [Comment faire], les [Muscles], le [Matériel] et la [Mesure].',
          'Pour un exercice au poids du corps, [Poids du corps soulevé] indique la part de ton poids que tu soulèves.',
          '[Plus facile] et [Plus dur] mènent aux variantes de l\'exercice.',
          '[Voir les progrès] apparaît si tu as déjà fait l\'exercice.',
        ],
        related: ['comment-faire', 'ajouter-exercice'],
        actions: ['go-library', 'lib-equip', 'lib-muscle', 'open-library-ex', 'open-stats-ex'],
      },
      {
        id: 'partager-programme', title: 'Envoyer un programme', icon: 'square.and.arrow.up', color: 'indigo',
        lead: '[Programme] › [Envoyer ce programme] l\'envoie par message.',
        steps: [
          'Le message liste les séances, les exercices, les séries, le tempo et le repos.',
          'Le message ne contient ni tes charges ni ton historique.',
          'La personne lit le programme dans le message. Elle ne peut pas encore l\'importer dans l\'app.',
          'Hors de l\'app iPhone, le texte est copié : colle-le dans un message.',
        ],
        related: ['creer-programme'],
        actions: ['share-programme'],
      },
    ],
  },
  {
    id: 'cardio', title: 'Cardio et poids du corps',
    topics: [
      {
        id: 'cardio', title: 'Course, vélo, rameur', icon: 'flame', color: 'red',
        lead: 'Le cardio se note en distance et en minutes.',
        steps: [
          'Ajoute-le comme un autre exercice : [Course à pied], [Vélo], [Rameur], [Escaliers], [Tapis de course], [Corde à sauter]…',
          'Chaque série a deux cases : [km] et [Durée] en minutes.',
          'Escaliers, tapis, vélo d\'appartement, elliptique et rameur : ▶ lance un chrono. Note le niveau ou la vitesse avec − et +. [Arrêter] ouvre le [Bilan].',
          'L\'allure se calcule seule : min/km à pied, km/h à vélo, temps aux 500 m au rameur. [Progrès] montre ta [Meilleure allure] et ta [Plus longue distance].',
          'Un exercice que tu as créé peut passer en cardio : fiche de l\'exercice › [Mesure] › [Cardio].',
        ],
        related: ['courses-sante', 'recuperation'],
        actions: ['stats-cardio-mode', 'ex-measure'],
      },
      {
        id: 'duree', title: 'Gainage et exercices en durée', icon: 'timer', color: 'teal', ordered: true,
        lead: 'Les maintiens (gainage, chaise, suspension) se notent en secondes. L\'app les chronomètre.',
        steps: [
          'Touche ▶ à la place du numéro de la série en cours.',
          'Tu as 5 secondes pour te mettre en position, puis le chrono compte jusqu\'à ton temps de la dernière fois.',
          'Pour un exercice à faire des deux côtés, comme le gainage latéral : côté 1, 5 secondes pour changer, puis côté 2.',
          'À la fin, la série est validée et le repos démarre. [Arrêter] termine plus tôt et garde le temps tenu.',
          'Pour porter du poids, remplis la colonne « +kg ».',
        ],
        related: ['ecran-verrouille', 'regler-exercice'],
        actions: ['start-effort', 'stop-effort', 'cancel-effort'],
      },
      {
        id: 'lest', title: 'Poids du corps et lest', icon: 'dumbbell', color: 'orange',
        lead: 'Pour les tractions, les dips et les pompes, la colonne de charge devient « +kg » : le lest que tu ajoutes.',
        steps: [
          'Laisse-la vide si tu fais l\'exercice sans lest.',
          'Sur une machine d\'assistance, la colonne s\'appelle [Aide]. Baisser l\'aide est un progrès.',
          'Le volume compte la part de ton poids que tu soulèves : environ 95 % aux tractions et aux dips, 65 % aux pompes.',
          'Ce calcul utilise ton poids : [Réglages] › [Poids du corps], ou Apple Santé dans l\'app iPhone.',
          'Un lest plus lourd que jamais affiche [Record lest].',
        ],
        related: ['poids-corps', 'records'],
        actions: ['set-body-weight'],
      },
      {
        id: 'tempo', title: 'Tempo', icon: 'timer', color: 'indigo',
        lead: 'Le tempo fixe la durée de chaque phase d\'une rep. 3-1-1 : 3 s pour descendre, 1 s en bas, 1 s pour remonter.',
        steps: [
          'Dans [Programme], touche la séance puis l\'exercice : rubrique [Tempo]. Pendant la séance : ··· › [Tempo].',
          'Choisis [Contrôlé], [Lent], [Très lent], [Explosif] ou un tempo [Personnalisé] (X : le plus vite possible).',
          '[Rappel seulement] affiche le tempo sous le nom de l\'exercice.',
          '[Guidé au son] : touche ▶ sur la série. Après la [Préparation], un son marque chaque phase. L\'écran affiche « Descends », « Tiens », « Pousse ».',
          'Seules les reps complètes comptent. Un tempo lent demande une charge plus légère.',
        ],
        related: ['regler-exercice', 'menu-exercice'],
        actions: ['ex-tempo', 'ex-tempo-guide', 'ex-tempo-prep', 'start-effort'],
      },
    ],
  },
  {
    id: 'progres', title: 'Suivre ses progrès',
    topics: [
      {
        id: 'records', title: 'Records', icon: 'flame', color: 'orange',
        lead: 'Un record s\'affiche sous la série dès que tu la valides.',
        steps: [
          '[Record charge] : plus lourd que jamais sur cet exercice.',
          '[Record reps] : plus de reps à ta charge record.',
          '[Record 1RM est.] : ta charge maximale estimée pour 1 rep (1RM).',
          'Le bilan de fin de séance les regroupe sous [Nouveaux records], avec une médaille.',
          'En tête de [Progrès], [Derniers records] montre les trois plus récents ; chaque exercice garde son [Record].',
        ],
        related: ['progres', 'augmenter-charge'],
        actions: ['info-1rm'],
      },
      {
        id: 'augmenter-charge', title: 'Quand augmenter la charge', icon: 'chart', color: 'green',
        lead: 'L\'app indique quand monter la charge.',
        steps: [
          'Quand toutes tes séries de la dernière fois atteignent le haut de la fourchette, une pastille « ↑ +2,5 kg » s\'affiche près du nom.',
          'Touche-la : les séries qui restent prennent 2,5 kg de plus (5 lbs en livres).',
          'La fourchette se règle dans la fiche de l\'exercice : [Haut de fourchette] (12 par défaut) et [Bas de fourchette], facultatif. Avec un bas, la nouvelle charge repart du bas : 8 à 12, puis 8 plus lourd.',
          'En reps fixes ([Fixe], par exemple 4\u00a0×\u00a012), la pastille s\'affiche quand toutes tes séries atteignent ce nombre. La nouvelle charge garde le même nombre de reps.',
          'Sur l\'accueil, [À battre aujourd\'hui] propose la même hausse, ou une rep de plus. Si la hausse est grosse pour ta charge (8 à 10,5 kg), des reps en plus d\'abord.',
        ],
        related: ['regler-exercice', 'records'],
        actions: ['bump-weight'],
      },
      {
        id: 'progres', title: 'Progrès et courbes', icon: 'chart', color: 'green',
        lead: 'L\'onglet [Progrès] montre tes séances du mois et de l\'année, puis tous tes exercices.',
        steps: [
          'Chaque exercice affiche sa dernière performance, une mini-courbe et sa tendance en %.',
          'Touche-le pour la courbe complète, sur la même grandeur que sa tendance : [Charge max], puis [Volume] ou [1RM est.].',
          'Pose le doigt sur la courbe pour lire une séance.',
          'Un [Objectif] de charge, réglé dans la fiche de l\'exercice, ajoute une barre de progression.',
          '[Vue d\'ensemble] affiche le calendrier du mois, tes séances par semaine et ton total de séances.',
        ],
        related: ['records', 'muscles'],
        actions: ['go-stats', 'open-stats-ex', 'stats-mode', 'go-stats-overview'],
      },
      {
        // Photos absentes de l'app iOS tant que sa build n'a pas l'autorisation de l'appareil photo
        // (photosAllowedHere, js/data/progress-photos.js, chargé avant ce fichier)
        id: 'mesures', title: GUIDE_PHOTOS ? 'Mensurations et photos' : 'Mensurations', icon: 'ruler', color: 'teal',
        lead: `Dans [Progrès] › [Mensurations], note tes tours de poitrine, de taille, de bras…${GUIDE_PHOTOS ? ' et garde des photos de progression' : ''}.`,
        get steps() { return [
          '[Ajouter des mesures] : la date, puis les mesures prises, en cm ou en pouces. Laisse vide le reste. Touche une mesure pour voir sa courbe.',
          ...(GUIDE_PHOTOS ? [
            'Les photos sont dans le [Coffre à photos]. Il s\'ouvre avec Face ID ou le code de l\'iPhone et se ferme quand tu quittes l\'app. Sa clé est dans ton trousseau iCloud : le coffre te suit sur un nouvel iPhone.',
            '[Ajouter une photo] ouvre la caméra ou la pellicule. Choisis [Face], [Profil] ou [Dos]. La photo est chiffrée dans le coffre, hors de ta pellicule. [Avant / après] compare deux dates.',
            'Les mensurations restent sur l\'iPhone et dans l\'export, hors copie iCloud. Les photos restent sur l\'iPhone seulement. Tes amis ne voient ni les unes ni les autres.',
            `${myCoachWord('Ton')} voit une photo seulement si tu la lui envoies depuis le coffre. Elle est chiffrée pour ${myCoachWord('ton')} seulement. Retire-la dans [${myCoachWord('Mon')}] › [Photos de bilan].`,
          ] : [
            `Les mensurations restent sur l'iPhone et dans sa sauvegarde. Elles ne vont ni dans la copie iCloud ni sur nos serveurs. Ni tes amis ni ${myCoachWord('ton')} ne les voient.`,
            'L\'export contient tes mensurations. [Supprimer toutes les données] les supprime.',
          ]),
        ]; },
        related: ['poids-corps', 'export'],
        actions: ['go-body-measures', 'bm-add', 'open-body-measure', ...(GUIDE_PHOTOS ? ['go-photo-vault', 'photo-add'] : [])],
      },
      {
        id: 'muscles', title: 'Muscles travaillés', icon: 'chart', color: 'red',
        lead: 'La carte [Muscles] de l\'onglet [Progrès] colore la silhouette selon le nombre de séries reçues par chaque muscle.',
        steps: [
          'Choisis la période : [4 semaines] (les 28 derniers jours, en moyenne par semaine, montrée d\'abord) ou [Cette semaine] (depuis lundi).',
          'Une série compte 1 pour un muscle ciblé, ½ pour un muscle qui aide. Par semaine : gris, aucune série ; rouge pâle, 1 à 9 ; rouge plein, 10 et plus.',
          'Touche un muscle pour voir ses séries. Abdominaux : grand droit. Obliques : flancs. [À travailler] liste les muscles sous l\'objectif (gris ou rouge pâle sur le personnage), [Séries par muscle] donne le détail.',
          'Les muscles des exercices de la bibliothèque sont vérifiés. ··· › [Muscles ciblés] les modifie, ou les choisit pour un exercice créé. [Rétablir les muscles par défaut] annule ce choix.',
          'La silhouette se change dans [Réglages] › [Silhouette].',
        ],
        related: ['recuperation', 'progres'],
        actions: ['muscle-span', 'go-stats-muscles', 'declare-muscles', 'reset-muscles'],
      },
      {
        id: 'recuperation', title: 'Récupération', icon: 'clock.history', color: 'green',
        lead: 'Dans un programme intégré, l\'accueil tient compte de la récupération de tes muscles pour proposer la séance suivante. Dans ton programme, il suit ton ordre et te prévient seulement si un muscle n\'est pas reposé.',
        steps: [
          'Chaque séance a un délai de 24, 48, 72 ou 96 h, réglé dans la séance du programme : [Récupération].',
          'Dans [Ensuite] ou [Autres séances], le temps qu\'il reste s\'affiche à côté de la séance, avec le muscle qui récupère.',
          'Un muscle travaillé par une autre séance compte aussi : l\'accueil te dit lequel et quand.',
          'Après du cardio, ses muscles sont bloqués 24 h au plus. Un gainage ne retient pas une séance qui travaille d\'autres muscles.',
          'Dans un programme intégré, pour ne pas attendre, touche la séance dans [Autres séances], puis [Ignorer le délai].',
        ],
        related: ['accueil', 'modifier-seance'],
        actions: ['set-cooldown', 'session-actions'],
      },
      {
        id: 'objectif', title: 'Objectif par semaine', icon: 'flame', color: 'orange',
        lead: 'La carte [Cette semaine] de l\'accueil compte tes séances face à ton objectif.',
        steps: [
          '[Réglages] › [Objectif] : [Auto] suit le nombre de séances de ton programme, ou choisis de 2 à 6 séances.',
          'Sous chaque jour, une pastille cochée montre quand tu t\'es entraîné.',
          'Dessous : ton nombre de séances du mois et de l\'année.',
        ],
        related: ['accueil', 'progres'],
        actions: ['setting-weekly-goal'],
      },
      {
        id: 'historique', title: 'Historique', icon: 'clock.history', color: 'blue',
        lead: 'L\'onglet [Historique] liste toutes tes séances, mois par mois.',
        steps: [
          'Le champ [Rechercher] trouve une séance par exercice ou par note.',
          'Les boutons du haut filtrent par séance. [Toutes] affiche tout.',
          'Touche une séance pour son détail : durée, volume, séries et notes.',
          '[Modifier] la corrige. Glisse-la vers la gauche, ou ouvre-la, pour la [Supprimer].',
          'Une séance supprimée reste 30 jours dans [Supprimés récemment].',
        ],
        related: ['seance-passee', 'corbeille', 'partager-seance'],
        actions: ['hist-filter', 'open-history', 'edit-session', 'delete-session', 'swipe-delete-session'],
      },
      {
        id: 'seance-passee', title: 'Ajouter une séance passée', icon: 'plus', color: 'blue', ordered: true,
        lead: 'Une séance faite sans l\'app s\'ajoute après coup.',
        steps: [
          '[Historique] › bouton + en haut à droite.',
          'Choisis la séance, ou [Autre…] pour un autre programme ou une [Séance libre], hors programme.',
          'Règle la [Date de la séance] et remplis les séries. [Reprendre la dernière séance] recopie la précédente.',
          '[Ajouter un exercice] si besoin, puis touche [Ajouter].',
          'Une séance libre compte dans tes progrès sans toucher à ton programme.',
        ],
        related: ['historique'],
        actions: ['go-add-session', 'add-other', 'add-copy-prev', 'add-past-ex', 'save-past-session'],
      },
      {
        id: 'partager-seance', title: 'Partager une séance', icon: 'square.and.arrow.up', color: 'purple',
        lead: '[Partager la séance] crée une image au format story Instagram.',
        steps: [
          'Le bouton est dans le bilan de fin de séance et dans le détail d\'une séance de l\'[Historique].',
          'L\'image reprend la durée, le volume, les séries, tes records et les muscles travaillés.',
          'Touche [Partager] pour l\'envoyer ou l\'enregistrer.',
        ],
        related: ['terminer', 'historique'],
        actions: ['share-story', 'share-story-send'],
      },
      {
        id: 'corbeille', title: 'Supprimés récemment', icon: 'trash', color: 'red',
        lead: 'Une séance ou un programme supprimé passe d\'abord par cette liste.',
        steps: [
          'Ouvre [Réglages] › [Supprimés récemment].',
          'Une séance y reste 30 jours. Un programme y reste jusqu\'à ce que tu le restaures.',
          'Touche une séance : [Restaurer dans l\'historique] ou [Supprimer définitivement].',
          'Touche un programme pour le [Restaurer].',
        ],
        related: ['historique', 'creer-programme'],
        actions: ['go-trash', 'trash-session', 'trash-programme', 'trash-empty'],
      },
    ],
  },
  {
    id: 'apple', title: 'Santé et musique',
    topics: [
      {
        id: 'sante', title: 'Apple Santé', icon: 'flame', color: 'red', iphone: true,
        lead: 'L\'app iPhone peut enregistrer tes séances dans Apple Santé et y lire ton poids. La connexion est coupée au départ.',
        steps: [
          'Active-la dans [Réglages] › [Services Apple] › [Apple Santé], puis autorise l\'accès.',
          'Chaque séance terminée devient un entraînement de musculation dans Santé, avec sa durée et ses calories estimées. Le cardio au chrono d\'une machine garde son type : course, vélo, rameur…',
          '[Envoyer l\'historique dans Santé] y ajoute tes anciennes séances.',
          'L\'app lit aussi ton poids, ton sommeil (ta nuit s\'affiche sur l\'accueil), tes courses et tes sorties vélo.',
          'Ces données restent sur ton iPhone. Elles ne vont ni sur ton compte ni dans la copie iCloud.',
        ],
        related: ['poids-corps', 'courses-sante'],
        actions: ['setting-health', 'health-backfill'],
      },
      {
        id: 'poids-corps', title: 'Poids du corps', icon: 'chart', color: 'teal',
        lead: 'Ton poids sert au volume des exercices au poids du corps et aux calories envoyées à Santé.',
        steps: [
          'Sans Santé : [Réglages] › [Poids du corps], puis tape ton poids. Chaque saisie est gardée, une par jour.',
          'L\'onglet [Progrès] affiche ton [Poids corporel] : dernière pesée, tendance sur 30 jours et courbe. Sans Santé, touche la ligne pour ajouter une pesée.',
          'Avec Santé : l\'app prend ta dernière pesée. Pour la changer, pèse-toi dans l\'app Santé.',
          'Ton poids reste sur le téléphone, dans sa sauvegarde et dans tes exports. Il ne va ni sur ton compte ni dans la copie iCloud.',
          'Si le bilan te propose d\'ajouter ton poids, touche la ligne pour le saisir.',
        ],
        related: ['lest', 'sante'],
        actions: ['set-body-weight', 'retry-body-weight'],
      },
      {
        id: 'courses-sante', title: 'Courses et vélo de Santé', icon: 'clock.history', color: 'green', iphone: true,
        lead: 'Avec Santé activé, tes courses et sorties vélo enregistrées par l\'Apple Watch ou une app comme Strava apparaissent dans l\'app.',
        steps: [
          'Elles s\'affichent dans l\'[Historique] à leur date, avec le filtre [Toutes].',
          'Elles ne se modifient pas ici : elles restent dans Santé.',
          'Une sortie de 20 minutes ou plus compte dans la récupération de tes muscles.',
          'Si les [Réglages] affichent [Courses et vélo de Santé] avec une flèche, touche la ligne pour autoriser leur lecture.',
        ],
        related: ['sante', 'cardio', 'recuperation'],
        actions: ['health-workouts-auth'],
      },
      {
        id: 'musique', title: 'Apple Music', icon: 'music', color: 'red', iphone: true,
        lead: 'Tu pilotes l\'app Musique d\'Apple sans quitter ta séance. La connexion est coupée au départ.',
        steps: [
          'Active [Réglages] › [Services Apple] › [Apple Music], puis autorise l\'accès.',
          'Lance un morceau dans l\'app Musique. Pendant la séance, une barre en haut l\'affiche.',
          'Elle propose morceau précédent, lecture ou pause, et morceau suivant.',
          'Spotify, Deezer et les autres apps ne peuvent pas être pilotées.',
        ],
        related: ['sante'],
        actions: ['setting-music', 'music-play', 'music-pause', 'music-next', 'music-previous'],
      },
    ],
  },
  GUIDE_SECTION_SOCIAL,   // js/data/guide-social.js
  {
    id: 'coach', title: 'Coach',
    topics: [
      {
        id: 'rejoindre-coach', title: `Rejoindre ${coachWord('un')}`, icon: 'coach', color: 'indigo', iphone: true, ordered: true,
        get lead() { return `${myCoachWord('Ton')} suit tes séances, t'envoie des programmes et commente tes séances. Il faut un compte.`; },
        get steps() { return [
          `Demande un code à ${myCoachWord('ton')}. Il faut un compte et un pseudo : l'app te le demande s'il manque.`,
          `En haut de l'onglet [Social], touche [Rejoindre ${coachWord('un')}] (ou [Réglages] › [Coach]), puis saisis le code ou colle le message reçu.`,
          `Tu vois qui est ${coachWord('le')} et ce qu'${coachWord('il')} verra : toutes tes séances et leur note de séance, ton poids et tes mensurations seulement si tu choisis de les partager, jamais Santé. Coche [J'ai 15 ans ou plus], puis [Accepter].`,
          `[Quitter ${myCoachWord('mon')}] arrête tout, quand tu veux. Les programmes déjà ajoutés restent chez toi.`,
        ]; },
        related: ['programme-coach', 'coacher'],
        actions: ['coach-open-settings', 'coach-join', 'coach-age', 'coach-accept', 'coach-leave'],
      },
      {
        id: 'programme-coach', title: `Programme reçu d'${coachWord('un')}`, icon: 'list.bullet', color: 'indigo', iphone: true,
        get lead() { return `Un programme envoyé par ${myCoachWord('ton')} arrive sur l'accueil et dans [Social] › [${myCoachWord('Mon')}].`; },
        get steps() { return [
          'Touche [Ajouter à mes programmes] : il rejoint tes programmes, tu peux l\'utiliser tout de suite.',
          'Ses consignes s\'affichent dans la séance du programme et pendant la séance, sous le nom de l\'exercice. Un toucher les replie.',
          `Quand ${myCoachWord('ton')} le modifie, touche [Mettre à jour]. Si tu l'as changé toi aussi, l'app te demande avant de remplacer ta version.`,
          `Ses commentaires sont dans [${myCoachWord('Mon')}] et dans [Historique], sous la séance. Une carte de l'accueil te prévient.`,
        ]; },
        related: ['rejoindre-coach', 'modifier-seance'],
        actions: ['coach-add-prog', 'coach-tip'],
      },
      {
        id: 'coacher', title: 'Suivre des élèves', icon: 'coach', color: 'purple', iphone: true,
        lead: 'Avec un compte coach, le dernier onglet s\'appelle [Coach] : il s\'ouvre sur tes élèves.',
        steps: [
          '[Élèves] montre ta semaine (records, élèves à relancer, nouveautés), puis tes élèves, les plus urgents en haut : touche un élève pour voir ses séances. [Mes amis] garde tes amis et ton fil.',
          '[Inviter un élève] crée un code valable 7 jours et ouvre le partage. Tes élèves ne se voient pas entre eux.',
          'Dans une séance, [Commenter] laisse un mot que l\'élève lit dans son historique.',
          '[Envoyer un programme] : choisis un de tes programmes, ajoute des consignes, puis envoie.',
          '[Retirer l\'élève] arrête le coaching.',
        ],
        related: ['rejoindre-coach', 'programme-coach'],
        actions: ['coach-invite', 'coach-comment', 'coach-send', 'coach-remove'],
      },
    ],
  },
  {
    id: 'compte', title: 'Compte et sauvegarde',
    topics: [
      {
        id: 'compte', title: 'Compte', icon: 'gear', color: 'blue', iphone: true,
        lead: 'Le compte est facultatif. Il sauvegarde tes séances et tes programmes en ligne.',
        steps: [
          'En haut des [Réglages], touche [Se connecter] : [Continuer avec Apple], Google ou un code reçu par e-mail.',
          'La sauvegarde se fait après chaque séance. [Sauvegarder maintenant] la lance tout de suite.',
          'Sur un autre iPhone, connecte-toi de la même façon pour tout retrouver.',
          'Ton poids et tes données Santé restent sur l\'iPhone.',
          '[Se déconnecter] garde tes données sur l\'iPhone. [Supprimer mon compte] efface le compte.',
        ],
        related: ['icloud', 'export'],
        actions: ['go-account', 'account-sync', 'account-sign-out', 'account-delete'],
      },
      {
        id: 'icloud', title: 'Copie iCloud', icon: 'arrow.clockwise', color: 'teal', iphone: true,
        lead: 'Dans l\'app iPhone, tes données sont copiées dans ton iCloud, sans rien à régler.',
        steps: [
          'Si tu réinstalles l\'app ou changes d\'iPhone avec le même compte iCloud, tes séances, programmes et réglages reviennent au lancement.',
          'Ton poids, tes mensurations et les repas cochés n\'y sont pas (règle d\'Apple sur les données de santé) : ils reviennent avec la sauvegarde de l\'iPhone ou un export.',
          'Le fichier de l\'app fait aussi partie de la sauvegarde iCloud de ton iPhone.',
          'La copie est dans ton iCloud : personne d\'autre n\'y a accès.',
          '[Supprimer toutes les données] vide aussi cette copie.',
        ],
        related: ['compte', 'export'],
        actions: ['wipe-data'],
      },
      {
        id: 'export', title: 'Exporter et importer', icon: 'square.and.arrow.up', color: 'indigo',
        lead: 'Un export est un fichier avec toutes tes données, à garder où tu veux.',
        steps: [
          `[Réglages] › [Sauvegarde] › [Exporter les données]. Le fichier contient tes mensurations${GUIDE_PHOTOS ? ', pas tes photos de progression' : ''}.`,
          'Sans compte, la ligne [Dernière sauvegarde] passe en orange après 14 jours sans export.',
          '[Importer une sauvegarde] remplace les données de l\'app par celles du fichier (avec un compte, ses séances s\'ajoutent aux tiennes) ; [Annuler] reste disponible quelques secondes.',
          'Tu viens de Hevy ou Strong ? [Importer depuis une autre app] ajoute les séances de leur fichier CSV d\'export, après un aperçu.',
          `[Supprimer toutes les données] efface tout sur cet appareil${GUIDE_PHOTOS ? ', photos comprises' : ''}.`,
        ],
        related: ['icloud', 'compte', 'corbeille'],
        actions: ['export', 'import', 'wipe-data'],
      },
    ],
  },
  GUIDE_SECTION_DONNEES,  // js/data/guide-social.js
  {
    id: 'abonnement', title: 'Abonnement',
    topics: [
      {
        id: 'essai', title: 'Essai et formules', icon: 'flame', color: 'orange', iphone: true,
        lead: 'L\'app commence par un essai gratuit de trois mois. Ensuite, un abonnement permet d\'enregistrer de nouvelles séances.',
        steps: [
          'Le bandeau de l\'onglet [Entraînement] rappelle les jours d\'essai qui te restent. Touche-le pour voir les formules.',
          'Deux formules, mensuelle ou annuelle. Les prix affichés sont ceux d\'Apple, dans ta monnaie.',
          'Après l\'essai, ton [Historique], tes [Progrès] et [Exporter les données] restent ouverts : rien n\'est supprimé.',
          'Sans abonnement, [Démarrer] une séance ou l\'enregistrer te propose les formules.',
          `Un élève suivi par ${coachWord('un')} garde l'accès sans rien payer.`,
        ],
        related: ['abonnement-gerer', 'compte'],
        actions: ['pay-open', 'pay-buy'],
      },
      {
        id: 'abonnement-gerer', title: 'Gérer son abonnement', icon: 'gear', color: 'blue', iphone: true,
        lead: 'Tout se passe dans [Réglages] › [Abonnement] : l\'état de ton accès, sa date de fin et les boutons utiles.',
        steps: [
          '[Gérer chez Apple] ouvre les réglages de ton identifiant Apple : c\'est là qu\'on change de formule ou qu\'on arrête.',
          '[Restaurer mes achats] retrouve un abonnement déjà payé, par exemple sur un nouvel iPhone.',
          '[J\'ai un code d\'offre Apple] ouvre la fenêtre d\'Apple pour saisir un code d\'offre reçu d\'Apple.',
          'Les paiements passent par Apple : l\'app ne voit jamais ta carte.',
          '[Conditions d\'utilisation] et [Confidentialité] sont en bas de l\'écran.',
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
    steps: [
      'En bas de l\'écran : [−15] ou [+15] secondes, ou [Passer].',
      'Touche le chrono pour l\'agrandir et choisir une durée toute prête. [Réduire] le referme.',
      'Le lien « Repos » sous le nom de l\'exercice change le repos de cet exercice. Il est gardé dans le programme.',
      'Le repos de tous les autres exercices se règle dans [Réglages] › [Repos par défaut].',
      'Une notification montre le temps qui reste et annonce la fin du repos quand l\'app est en arrière-plan.',
    ],
  },
  'partager-programme': {
    steps: [
      'Le message liste les séances, les exercices, les séries, le tempo et le repos.',
      'Le message ne contient ni tes charges ni ton historique.',
      'La personne lit le programme dans le message. Elle ne peut pas encore l\'importer dans l\'app.',
      'La feuille de partage du téléphone s\'ouvre : choisis l\'app de messages.',
    ],
  },
  musique: false,
  icloud: false,
  essai: false,
  'abonnement-gerer': false,
  sante: {
    title: 'Health Connect', iphone: false,
    lead: 'L\'app peut enregistrer tes séances dans Health Connect et y lire ton poids. La connexion est coupée au départ.',
    steps: [
      'Active-la dans [Réglages] › [Santé] › [Health Connect], puis autorise l\'accès dans la fenêtre de Health Connect.',
      'Chaque séance terminée devient un entraînement de musculation dans Health Connect, avec sa durée et ses calories estimées.',
      '[Envoyer l\'historique dans Santé] y ajoute tes anciennes séances, sans doublon.',
      'L\'app lit aussi ton poids, tes courses et tes sorties vélo.',
      'Ces données restent sur ton téléphone. Elles ne vont ni sur ton compte ni dans la sauvegarde Google.',
    ],
  },
  'courses-sante': {
    iphone: false,
    lead: 'Avec Health Connect activé, tes courses et sorties vélo enregistrées par une montre ou une app comme Strava apparaissent dans l\'app.',
    steps: [
      'Elles s\'affichent dans l\'[Historique] à leur date, avec le filtre [Toutes].',
      'Elles ne se modifient pas ici : elles restent dans Health Connect.',
      'Une sortie de 20 minutes ou plus compte dans la récupération de tes muscles.',
      'Si les [Réglages] affichent [Courses et vélo de Santé] avec une flèche, touche la ligne : l\'app dit où les autoriser dans Health Connect.',
    ],
  },
  'poids-corps': {
    lead: 'Ton poids sert au volume des exercices au poids du corps et aux calories envoyées à Health Connect.',
    steps: [
      'Sans Health Connect : [Réglages] › [Poids du corps], puis tape ton poids. Chaque saisie est gardée, une par jour.',
      'L\'onglet [Progrès] affiche ton [Poids corporel] : dernière pesée, tendance sur 30 jours et courbe. Sans Health Connect, touche la ligne pour ajouter une pesée.',
      'Avec Health Connect : l\'app prend ta dernière pesée. Pour la changer, pèse-toi dans Health Connect ou l\'app qui y écrit.',
      'Ton poids reste sur le téléphone et dans tes exports. Il ne va ni sur ton compte ni dans la sauvegarde Google.',
      'Si le bilan te propose d\'ajouter ton poids, touche la ligne pour le saisir.',
    ],
  },
  lest: {
    steps: [
      'Laisse-la vide si tu fais l\'exercice sans lest.',
      'Sur une machine d\'assistance, la colonne s\'appelle [Aide]. Baisser l\'aide est un progrès.',
      'Le volume compte la part de ton poids que tu soulèves : environ 95 % aux tractions et aux dips, 65 % aux pompes.',
      'Ce calcul utilise ton poids : [Réglages] › [Poids du corps], ou Health Connect.',
      'Un lest plus lourd que jamais affiche [Record lest].',
    ],
  },
  mesures: {
    title: 'Mensurations',
    lead: 'Dans [Progrès] › [Mensurations], note tes tours de poitrine, de taille, de bras…',
    get steps() { return [
      '[Ajouter des mesures] : la date, puis les mesures prises, en cm ou en pouces. Laisse vide le reste. Touche une mesure pour voir sa courbe.',
      `Les mensurations restent sur le téléphone et dans l'export. Elles ne vont ni dans la sauvegarde Google ni sur nos serveurs, sauf si tu choisis de les partager avec ${myCoachWord('ton')}. Tes amis ne les voient pas.`,
      'L\'export contient tes mensurations. [Supprimer toutes les données] les supprime.',
    ]; },
  },
  compte: {
    iphone: false,
    steps: [
      'En haut des [Réglages], touche [Se connecter] : [Continuer avec Google] ou un code reçu par e-mail.',
      'La sauvegarde se fait après chaque séance. [Sauvegarder maintenant] la lance tout de suite.',
      'Sur un autre téléphone, connecte-toi de la même façon pour tout retrouver.',
      'Ton poids et tes données Health Connect restent sur le téléphone.',
      '[Se déconnecter] garde tes données sur le téléphone. [Supprimer mon compte] efface le compte.',
    ],
    related: ['export'],
  },
  'rejoindre-coach': { iphone: false }, 'donnees-sante': false, 'donnees-photos': false,   // Santé : dit par « sante » ; pas de coffre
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
