# Défis : « 100 pompes par jour », noté d'un toucher

Demande de Maxence du 24/11/2026 : « un truc défi, qu'on pourrait voir à la fin de la première page. Genre si je veux
faire 100 pompes par jour, 20 tractions par jour. » Branche `defis`, rien en production.

Défi du mois (défi officiel commun, rejoint d'un toucher, qui crée un défi ordinaire relié par `official`) :
`docs/DEFIS_MOIS.md`.

Code : `js/data/defis.js` (logique pure), `js/features/defis-ui.js` (écrans), `css/defis.css`. Tests :
`tests/unit/defis.mjs`, `tests/test_defis.py` (lot `defis`), parcours `defis` de `tests/panel/parcours.py`.

## Ce que voit la personne

- **Accueil, tout en bas** (sous la semaine, donc sous « Ensuite ») : la section « Défis ».
  - Sans défi : une seule ligne « Lancer un défi », « Par exemple 100 pompes par jour ». Pas de carte vide.
  - Avec des défis : une carte par défi, avec l'anneau du jour, « 63 / 100 reps », « Fait » une fois l'objectif
    atteint, les boutons de pas, puis la série (« 5 jours de suite »). « Nouveau défi » à droite du titre, tant qu'il
    reste de la place (4 défis en cours au plus). « Défis terminés » en dernière ligne s'il y en a.
  - En pause : « En pause », sans boutons.
- **Créer** : la feuille de la bibliothèque (recherche, filtres, « Créer » pour un exercice inventé), avec les
  suggestions en tête (pompes, tractions, squat au poids du corps, gainage, dips, burpees ; un exercice déjà en défi
  n'est pas proposé). Ensuite, la feuille « Nouveau défi » : l'objectif par jour (proposé : 100 pompes, 20 tractions,
  120 s de gainage, sinon 50 reps ou 60 s), la durée (30 jours, 60 jours, sans fin, ou « Personnalisée » : voir
  « Durée au choix ») et le rappel. Un exercice mesuré en
  temps (`measureOf`) donne un objectif en secondes.
- **Noter** : un toucher sur « +10 » ajoute tout de suite (rien au pointerdown, un seul tap iOS), avec un retour
  haptique (succès quand l'objectif est atteint). La ligne de la série devient « +10 noté · 5 jours de suite » avec « Annuler » au même
  endroit et à la même hauteur : les boutons ne bougent pas et aucun toast ne les cache (règle 9 de la grille).
  « Annuler » ignore les touchers pendant 700 ms après son apparition (`DEFI_GUARD_MS`, comme les reps en réserve) :
  un double toucher sur « +10 » n'annule pas le premier. Il reste 8 s.
  - Les pas dépendent de l'objectif (`defiSteps`) : jusqu'à 10 → +1 +2 ; jusqu'à 30 → +1 +5 ; jusqu'à 60 → +5 +10 ;
    jusqu'à 150 → +5 +10 +20 ; jusqu'à 400 → +10 +25 +50 ; au-delà +25 +50 +100. En temps : +10 s +30 s, +15 s +30 s
    +1 min, ou +30 s +1 min +2 min. « Autre » ouvre le pavé numérique (« 1:30 » accepté pour un temps).
  - On note autant de fois qu'on veut dans la journée : 40 ajouts par jour au plus à la saisie ; le 41e est refusé
    avec sa raison (« 40 ajouts par jour au plus : corrige le total du jour »). Une fusion de deux appareils peut en
    donner plus : rien n'est coupé (400 gardés par jour).
  - On ne note ni un jour à venir, ni avant le début, ni après la fin du défi, ni plus de 58 jours en arrière.
- **Fiche** (toucher la carte) : grand titre au nom de l'exercice, objectif, durée et rappel ; anneau du jour et les
  mêmes boutons ; « Chiffres » (série, jours tenus sur jours écoulés, record d'un jour, total) ; la phrase « Les défis
  ne comptent pas dans Progrès » (« Compté à part : n'entre pas dans Progrès » ; « Jours de suite » et non
  « Série », qui veut déjà dire série de musculation) ; le calendrier du mois (rond vert plein : tenu ; gris plein : manqué ; pointillé :
  en pause ; anneau : aujourd'hui ; légende dessous ; mois précédents avec les flèches) ; le bonhomme avec le muscle
  travaillé en rouge (l'image de tête de la fiche de la bibliothèque, `libExHeroHtml` : vidéo du coach ou animation 3D quand il y en a une,
  montée par `mountExerciseVideo` au `mount` de l'écran, lecture automatique muette ; `t_video` de `tests/test_defis.py`
  vérifie que celle de chaque défi joue) ; « Jour par jour » (30 derniers
  jours notés) ; puis Modifier, Mettre en pause ou Reprendre, Arrêter le défi.
- **Calendrier** : sept colonnes qui tiennent toujours dans la largeur (chaque case 1/7, rangées de 44 pt de haut ;
  en texte agrandi les chiffres sont plafonnés et une case peut faire moins de 44 pt de large), légende sur plusieurs
  lignes ; les jours de plus de 2 mois sont grisés.
- **Lancer** : l'accueil défile jusqu'à la carte du nouveau défi, mise en avant 2 s (fond gris sobre, sans lueur) ;
  VoiceOver : « Dips lancé, 50 répétitions par jour ». Pompes est la première suggestion (sauf défi Pompes en cours).
- **Corriger un jour** : feuille « Total du jour », « Remplace les 3 ajouts du lundi 2 novembre. » ; toucher un jour du calendrier ou de la liste, taper le total. Annuler dans le toast. 0 vide
  le jour. Seulement les 58 derniers jours (`DEFI_EDIT_DAYS`) : au-delà, le jour ne garde que son total (voir
  Données) et n'est plus touchable.
- **Arrêter** : confirmation, puis le défi passe dans « Défis terminés » avec ses chiffres (Annuler dans le toast).
  Depuis sa fiche : Relancer, ou Supprimer (confirmation et Annuler). Un défi à durée (30, 60 jours ou personnalisée) se termine de lui-même
  le lendemain de son dernier jour (`defiCloseFinished` : au lancement, au retour au premier plan, à minuit sur
  l'accueil et après chaque fusion du compte). Arrêter garde le rappel réglé : Annuler ou Relancer le retrouve.
- Pas de flamme, pas d'emoji, pas de confettis : « 12 jours de suite » et « Fait ».

## Durée au choix (demande de Maxence du 01/12/2026)

« Pouvoir créer un défi de la durée qu'on veut, en jours ou en semaines. »

- **Écran** (création et Modifier, même feuille) : le segmenté « 30 jours · 60 jours · Sans fin · Personnalisée ».
  « Personnalisée » montre une ligne « Durée » : le nombre (pavé numérique) et « Jours · Semaines » ; proposé :
  6 semaines. Dessous : les bornes et le dernier jour (« De 1 à 52 semaines. Dernier jour : mardi 15 décembre. »,
  l'année si elle change), mis à jour à la frappe. Rien au pointerdown, segments gris (l'orange reste aux boutons
  pleins), texte agrandi : segments en colonne.
- **Bornes** : de 1 à 365 jours, ou de 1 à 52 semaines (`defiDuration`, `DEFI_DAYS_MAX`, `DEFI_WEEKS_MAX`) ; au-delà,
  « Durée : de 1 à 52 semaines. » sous le champ, qui reprend le focus. Modifier ne raccourcit jamais un défi sous
  les jours déjà faits (`defiMinDays`, pauses retirées) : « Le défi en est au jour 12 : 12 jours au moins. » ; pour
  finir avant, « Arrêter le défi ».
- **Texte dans l'unité choisie** : « 6 semaines » (jamais « 42 jours ») sur la fiche, « Semaine 2 sur 6 » dans
  l'anneau ; en jours « 45 jours », « Jour 12 sur 45 » (`defiLengthText`, `defiProgressText`). 30 jours tapés en
  personnalisé valent la durée toute prête « 30 jours ».
- **L'objectif reste par jour**, même en semaines (« 100 pompes par jour pendant 6 semaines »). Un objectif « par
  semaine » (700 pompes dans la semaine) n'est pas ajouté : il changerait tout ce qui est quotidien (anneau du jour,
  « Fait », jours tenus, série de jours, rappel « sauf si c'est déjà fait », calendrier) et poserait des questions
  sans réponse évidente (semaine du lundi ou du jour de départ, semaine en pause à moitié, série en semaines).
  Piste pour plus tard si on le demande.
- **Ce qui dépend de la durée** : le dernier jour (`defiLastDay`, pauses ajoutées), la fermeture le lendemain
  (`defiCloseFinished`), les ajouts refusés après la fin, les rappels (jusqu'au dernier jour), la fiche (« Jour n sur
  N »), les chiffres et les récaps (bornés à 800 et 400 jours : un an passe). Le compactage des vieux jours (60 jours)
  ne dépend pas de la durée : il garde le total de chaque jour. Un défi à durée terminé garde son journal depuis son
  début (365 jours et des pauses), sinon ses premiers jours passeraient pour manqués.

## Règles de calcul

- **Le jour est le jour local** (`localISO`, lu au moment du toucher). 23 h 59 compte pour aujourd'hui, 0 h 01 pour
  demain. L'accueil resté ouvert après minuit se redessine à la minute suivante (`startTicker`, js/features/dashboard.js,
  `data-day` de la section). Les jours s'additionnent sur le calendrier (`defiAddDays`, midi local) : rien ne saute aux
  changements d'heure.
- **Objectif daté** : `goals: [{ from, n }]`. Changer l'objectif vaut à partir d'aujourd'hui ; un jour passé garde le
  sien (`defiGoalOn`).
- **Jour tenu** : total du jour ≥ objectif du jour. **Manqué** : jour passé sous l'objectif. **Aujourd'hui** pas encore
  tenu ne casse pas la série. **Pause** : jours neutres, ni tenus ni manqués, la série continue et la fin du défi recule
  d'autant.
- **Série** (`defiStreak`) : jours tenus d'affilée jusqu'à aujourd'hui.

## Progrès : les défis ne comptent pas (décision)

Les reps des défis ne comptent **ni dans les séries par muscle, ni dans le volume, ni dans les records**. Raison :
100 pompes par jour, c'est 700 reps de pectoraux par semaine notées sans séries ni charge ; ajoutées aux séances, elles
feraient passer les pectoraux de « dans l'objectif » à « au-delà » et fausseraient tout le reste (volume, régularité,
niveau de force). Maxence est d'accord (24/11). La fiche le dit, et elle a ses propres chiffres. Les défis restent hors
de `data.history` : rien dans Progrès ne les lit.

## Récaps (semaine, mois, année)

Demande de Maxence du 24/11 : « dans le récap si c'est bien, avec une option si les gens ne veulent pas ».

- Un écran « Défis » titré par sa période (« Défis cette semaine », « Défis la semaine du 19 octobre », « Défis en
  octobre », « Défis en 2026 » : un récap d'octobre lu en novembre n'est pas « ce mois-ci »), après les autres et avant le résumé : le défi le plus tenu en grand (« Pompes,
  1 380 reps, 13 jours tenus sur 15 »), les autres en liste, et « Compté à part : n'entre pas dans Progrès ». Le résumé ajoute une ligne « Défi Pompes » seulement s'il lui reste une place (les séances d'abord).
- **Seulement si c'est bien** : seuls les défis qui ont au moins un jour tenu sur la période (`recapDefis`). Aucun
  défi sur la période : pas d'écran, jamais de bloc vide. Les jours en pause ne comptent pas.
- **Le réglage** : Réglages › Apparence › « Défis dans les récaps », allumé par défaut, montré seulement à qui a (eu)
  un défi. Coupé : ni l'écran, ni la ligne du résumé, donc ni l'image partagée (elle est dessinée depuis les mêmes
  écrans). Choisi plutôt qu'un interrupteur dans le récap : c'est le voisin de « Carte « Ta semaine » », le réglage
  d'affichage des récaps qui existe déjà ; le récap reste un écran à regarder et à partager, sans réglage dedans, et un
  seul réglage vaut pour la semaine, le mois et l'année. Icône : un drapeau (`flag`, propre aux défis).
- Stockage : `defisRecap: { on, at }`, daté, absent = allumé. Synchronisé avec le profil, le choix le plus récent
  gagne (`mergeDefisRecap`) ; un appareil resté sur une version d'avant, qui renvoie un profil sans la clé, ne le
  rallume pas (audit du 24/11, I2).

## Rappel (notification locale)

- Facultatif, à une heure choisie. L'interrupteur demande l'autorisation d'iOS au moment où on l'allume
  (`Native.requestNotificationPermission`) ; refusée : « Notifications refusées : autorise-les dans Réglages › MDLF
  Training › Notifications. », et le rappel reste éteint.
- `defiReminderPlan` prévoit les 14 prochains jours (un rappel par défi et par jour), **sauf aujourd'hui si c'est déjà
  fait**, sans les jours en pause ni après la fin. Replanifié à chaque ajout, annulation, correction ou réglage, au
  lancement, au retour au premier plan (l'heure locale suit un changement de fuseau) et après chaque fusion du compte
  (`defiRefresh`, `Native.scheduleDefiReminders`, identifiants 7100 à 7199, 64 au plus) ; rien n'est demandé à iOS à
  ce moment-là. Annulés quand les données de l'appareil sont effacées (`wipeLocalData`) et quand un autre compte
  remplace celui de l'iPhone (`keepOnlyDeviceSettings`). Texte factuel : « Pompes » / « Défi du jour : 100 reps ».
- PWA (navigateur) : l'interrupteur est grisé, « Dans l'app iPhone seulement : le navigateur n'envoie pas de
  rappel ».

## Données

```js
defis: {
  'k3j9x0q1': {
    id: 'k3j9x0q1', name: 'Pompes', measure: 'reps' | 'time',
    goals: [{ from: '2026-11-01', n: 100 }],      // objectif par jour, daté
    start: '2026-11-01', days: 42,                 // durée en jours, de 1 à 365 ; 0 : sans fin
    unit?: 'w',                                    // choisie en semaines : « 6 semaines » (days multiple de 7)
    length: 30 | 60 | 0,                           // la même durée pour les versions d'avant le 01/12 (0 : toute autre)
    remind: '18:00' | null,
    pauses: [{ from: '2026-11-10', to?: '2026-11-12' }],
    endedAt?: 1793...,                             // arrêté (Défis terminés)
    at: 1793...,                                   // dernière modification des réglages
    log: { '2026-11-01': [{ id: 'a1b2c3d4', n: 30, at: 1793... }],    // ajouts (40 par jour à la saisie), 800 jours
           '2026-08-01': [{ id: 'c20260801', n: 100, at: 1793... }] }, // plus de 60 jours : le total seul
    gone: [{ id: 'a1b2c3d4', at: 1793... }],       // ajouts retirés, gardés 120 jours
  },
  'old00001': { id: 'old00001', deleted: true, at: 1793... },          // supprimé : la trace seule (100 au plus)
},
defisRecap: { on: false, at: 1793... },            // « Défis dans les récaps » coupé (absent : allumé)
```

- **Stockage et synchro** : dans `ppl_v2` comme le reste, et sur le compte dans le **profil** (`profiles.doc`,
  `SYNC_PROFILE_KEYS`). Le serveur ne lit pas ce document (jsonb, garde de taille 900 Ko côté app) : **aucune
  migration**, rien à appliquer.
- **Taille** (audit du 24/11, I1). Un ajout pèse environ 45 octets, un jour réduit à son total aussi. Pour la borner :
  - un jour de plus de 60 jours ne garde que son total (`c` + date, le même identifiant sur tous les appareils ; à la
    fusion, un total fait foi sur les ajouts qu'il remplace : jamais de double compte) ;
  - un défi terminé garde sa dernière année ; 10 défis terminés au plus (les plus anciens deviennent des traces de
    suppression, datées de leur fin, donc pareilles sur chaque appareil) ; 100 traces au plus ;
  - mesuré le 24/11 (JSON des défis, après nettoyage) : 1 défi à 3 ajouts par jour pendant un an, 29 Ko ; 4 défis à
    6 ajouts par jour pendant un an, 148 Ko ; 4 défis à 10 ajouts par jour pendant deux ans, 281 Ko ; les mêmes plus
    10 défis terminés aussi chargés, 760 Ko (cas extrême, sous la garde de 900 Ko) ;
  - garde de taille (`profilePayloadForServer`, 900 Ko) : d'abord les défis terminés les plus anciens, puis les plans
    diète, enfin les journaux des défis en cours (leurs réglages partent toujours). Ce qui ne part pas reste sur
    l'iPhone (`account.defisTooBig`).
- **Fusion des conflits** (`mergeDefis`, appelée dans toutes les branches de `applyRemoteProfile`, comme la nutrition) :
  - hors de l'empreinte « modifié ici » du profil (`profileCoreHash`, comme la version de l'app) : un « +10 » hors
    ligne ne fait jamais gagner cet appareil sur l'objectif de la semaine ou le programme changés ailleurs (audit, B1) ;
  - réglages du défi : la version la plus récente (`at`) gagne ;
  - **versions d'avant le 01/12** (sans `days`) : elles ne lisent que `length` 30, 60 ou 0. Un défi de 45 jours ou de
    6 semaines leur arrive en `length: 0` : elles le montrent « sans fin » et ne le ferment jamais à tort (une fin à 30
    jours fermerait le défi, et la fermeture, plus récente, gagnerait partout). Quand elles renvoient le défi (un
    « +10 », un objectif changé, donc parfois plus récent), elles ont perdu `days` et `unit` : à la fusion, une version
    sans `days` qui gagne avec le même `length` que l'autre côté n'a pas touché à la durée, et la durée de l'autre
    côté est gardée (`mergeDefi`, `defiIsOld`) ; un `length` changé là-bas (30 jours choisi) est un vrai choix et
    gagne. Commutatif (testé dans les deux ordres, et par `applyRemoteProfile`) ;
  - ajouts : réunis par identifiant, moins ceux retirés d'un côté ou de l'autre (`gone`, réunis aussi et purgés par
    âge, jamais coupés à un nombre : couper casserait la commutativité). 30 pompes
    notées hors ligne sur l'iPhone et 40 sur l'iPad donnent 70 ; un ajout annulé ne revient jamais ;
  - suppression : une trace `deleted` (plus récente qu'une modification ailleurs, elle gagne) ;
  - commutative (testé) : l'ordre des appareils ne change rien.
- **Sans compte, hors ligne** : tout marche sur l'appareil ; la synchro rattrape au retour.
- **Copie iCloud et fichier de l'app** : compris (ce n'est pas une donnée de santé saisie, comme les séances).
- **Politique de confidentialité** (privacy.html, FR et EN) : les défis sont dans « Ce qui est copié sur le
  serveur » (exercice, objectif, durée, heure du rappel, reps ou secondes notées avec leur heure).
- **Revue Apple** : envoi par mise à jour à chaud accepté (docs/REVUE_APPLE.md, 6.6).
- **Export** : JSON complet (Réglages › Sauvegarde) ; CSV des séances : une ligne par jour noté, après les séances,
  « Défi » dans la colonne Séance, le total dans Reps, « Objectif 100 » dans Note.
- **Suppression du compte** : le profil part avec le compte (fonction `delete-account`) ; rien à ajouter.
- **Montre (plus tard)** : toute l'écriture passe par `defiAdd`, `defiUndo`, `defiToday`, sans écran. Un message de la
  montre (js/features/watch.js) n'aura qu'à appeler `defiAdd(data, id, n)` puis `save()`, et la liste des défis du
  jour à envoyer est `defiList(data).map(c => ({ id: c.id, name: c.name, ...defiToday(c), steps: defiSteps(defiGoal(c), c.measure) }))`.

## Coach : rien en V1, idée pour plus tard

Le coach ne voit pas les défis. Plus tard : les montrer dans le suivi de l'élève (avec son accord, comme la diète),
et laisser le coach proposer un défi (« 50 squats par jour pendant 30 jours »).

## Tests

- `tests/unit/defis.mjs` : création bornée, ajouts en plusieurs fois, Annuler, minuit et changement d'heure, série,
  pause, objectif daté, correction d'un jour, fusion de la synchro (commutative, ajouts hors ligne des deux côtés,
  annulés jamais ressuscités, suppression), profil synchronisé dans toutes les branches, pas des boutons, textes,
  export CSV, récap (réglage, période sans défi), rappels, arrêt et fin. Reproductions de l'audit du 24/11 : objectif de
  la semaine changé ailleurs gardé après un « +10 » (B1), défi de 30 jours fermé et plus rien après son dernier jour
  (B2), jours compactés, défis terminés bornés et garde de taille avant la diète (I1), réglage des récaps gardé face à
  un appareil d'avant (I2), traces purgées par âge et commutatives (m1), 80 ajouts gardés à la fusion (m2), rappel
  remis après Annuler (m3). Durée au choix : bornes (1 à 365 jours, 1 à 52 semaines), textes dans l'unité, dernier
  jour et fermeture de 6 semaines et de 45 jours, pause, rappels jusqu'au dernier jour, un an avec pauses (rien
  compté manqué à tort), Modifier jamais sous les jours faits, fusion avec un appareil d'avant (durée gardée, choix
  30 jours respecté, sans fin non ressuscité). Horloge fixée : aucun test ne dépend du jour où il tourne.
- `tests/test_defis.py` : accueil sur chaque appareil et thème (pas des boutons, +10, délai de garde, Annuler, cibles
  de 44 pt, textes coupés, VoiceOver), fiche, calendrier, correction ; création ; 4 défis au plus ; pause et arrêt ;
  minuit ; ligne « Lancer un défi » ; iPhone SE en texte agrandi ; Progrès inchangé ; récap avec et sans le bloc,
  image partagée. `t_duree` : création d'un défi de 6 semaines et d'un de 45 jours sur iPhone 13 (WebKit), en sombre
  et en clair (bornes, dernier jour, textes de la fiche, Modifier qui rouvre la durée, largeur, cibles de 44 pt),
  puis la feuille en texte agrandi sur iPhone SE.
