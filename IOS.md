# App iPhone (App Store)

L'app iPhone est la PWA embarquée dans une coquille native **Capacitor 8**. Le même code web sert
les deux : la PWA publiée par Vercel et l'app installée depuis l'App Store. Aucune réécriture,
aucun bundler.

## Pourquoi Capacitor

- Le code de l'app (js/, css/) est réutilisé tel quel : une seule base de code à tester et à faire
  évoluer.
- Il donne accès à ce qu'une PWA ne peut pas faire sur iOS : notification de fin de repos écran
  verrouillé, vrai Taptic Engine, écran allumé natif, copie de sécurité des données, et plus tard
  Santé, Apple Music et achats intégrés.
- La compilation iOS se fait sur les Mac de GitHub Actions : pas besoin de Mac.

## Organisation

| Élément | Rôle |
|---|---|
| `js/platform/native.js` | Pont vers iOS (`Native.*`). Dans le navigateur, `Native.isNative` vaut `false` et tout est sans effet |
| `capacitor.config.json` | Identifiant `com.mdlf.training`, nom, dossier web `dist/`, écran de démarrage, notifications |
| `scripts/build-web.mjs` | Copie le contenu web dans `dist/` (sans service worker) et vérifie que tout ce que charge `index.html` est présent |
| `ios/App/` | Projet Xcode (Swift Package Manager) : équipe `NMK739Z59B`, iPhone uniquement, portrait, iOS 16.4+, icônes, écran de démarrage, `PrivacyInfo.xcprivacy` |
| `scripts/brand-icons.py` | Génère toutes les images de la marque (PWA et iOS) depuis `js/data/app-icons.js` (voir « Icône de l'app ») |
| `ios/ExportOptions.plist` | Export App Store Connect avec envoi direct |
| `.github/workflows/ios.yml` | Compilation sur macOS : contrôle (simulateur) ou TestFlight |
| `privacy.html` | Page de confidentialité exigée par Apple (servie par Vercel) |
| `store/` | Fiche App Store (`FICHE_APP_STORE.md`), script et captures d'écran 6,9 pouces |

Les fichiers de l'app iOS sont exclus de la publication Vercel (`.vercelignore`).

## Fonctions natives (native.js)

| Fonction | Branchée dans | Effet dans l'app |
|---|---|---|
| `Native.haptic()` | `haptic()`, `timerDone()` | Taptic Engine (toucher, fin de repos) |
| `Native.scheduleRestEnd()` / `cancelRestEnd()` | `rest.js` | Notification « Repos terminé · Série 3 · Squat » à l'heure de fin, annulée si le repos est passé |
| `Native.liveActivity.start()` / `update()` / `end()` | `rest-activity.js` | Live Activity du repos sur l'écran verrouillé et dans la Dynamic Island (voir plus bas) |
| `Native.watch.send()` / `onAction()` / `onRequest()` | `watch.js` | Séance en cours sur l'Apple Watch, gestes de la montre (docs/WATCH_WIDGETS.md, build de la branche `build-ios`) |
| `Native.widget.setSnapshot()` | `home-widget.js` | Instantané du widget « Prochaine séance » dans le trousseau partagé avec l'extension (docs/WATCH_WIDGETS.md, build de la branche `build-ios`) |
| `Native.shortcuts.takeRequest()` / `onRequest()` | `siri.js` | « Démarrer ma séance » demandé à Siri (docs/WATCH_WIDGETS.md, build de la branche `build-ios`) |
| `Native.keepAwake()` | wake lock de `init.js` | Écran allumé pendant la séance |
| `Native.statusBar()` | `applyTheme()`, démarrage | Texte de la barre d'état adapté au thème |
| `Native.backup()` / `boot()` | `save()`, démarrage | Deux copies : `ppl_v2.json` dans les Documents de l'app (dans la sauvegarde iCloud de l'iPhone) et la copie iCloud de l'app (voir « Copie iCloud ») ; restaurées si le stockage web est vide, jamais écrasées avant |
| `Native.hideSplash()` | démarrage | Écran de démarrage retiré après le premier rendu (filet à 4 s) |
| `Native.account.*` | `account.js` | Compte : Apple (`signIn`, `credentialState`), Google (`signInGoogle`, `googleAvailable`), session dans le Trousseau (`storage`) ; voir « Compte » |
| `Native.appIcon.get()` / `set(nom)` | `app-icon.js` | Icône de l'app choisie dans Réglages (voir « Icône de l'app ») |
| `Native.ageRange.request()` | `js/data/age-range.js` | Tranche d'âge partagée par Apple (iOS 26), demandée à l'ouverture de l'onglet Social (voir « Tranche d'âge ») |
| `Native.push.*` | `js/data/push.js`, `js/features/push-ui.js` | Notifications push : autorisation d'iOS au toucher d'un interrupteur, jeton APNs, toucher d'une notification (voir « Notifications push ») |
| `Native.shareImage(dataUrl, nom)` | `share.js` | Image de la séance écrite dans le cache de l'app (`@capacitor/filesystem`), puis feuille de partage d'iOS (`@capacitor/share` 8.0.3 : Instagram, Messages, Photos…). « Enregistrer l'image » demande l'accès Photos en ajout seul (`NSPhotoLibraryAddUsageDescription`) |

L'autorisation des notifications est demandée au premier repos, au moment où elle a du sens.

### Copie iCloud (`CloudBackupPlugin.swift`)

But : retrouver ses séances après avoir supprimé l'app ou sur un nouvel iPhone, sans compte ni
serveur. La copie des Documents ne suffit pas : elle part avec l'app et ne revient qu'en restaurant
tout l'iPhone.

- Stockage clé-valeur d'iCloud (`NSUbiquitousKeyValueStore`) : le JSON de `ppl_v2` compressé
  (zlib), sa date et son nombre de séances. Limite d'Apple : 1 Mo par app ; au-delà de 900 Ko
  compressés (des années de séances), rien n'est écrit et la copie des Documents reste.
- Envoyé avec le fichier (même délai de 800 ms), **seulement s'il a changé** depuis la dernière
  copie acceptée (empreinte `ppl_cloud_sent`) : l'enregistrement de chaque démarrage n'écrit rien,
  donc ouvrir un vieil iPhone sans rien faire n'écrase pas la copie du nouveau. iOS envoie lui-même
  vers iCloud, par lots, et plus tard hors ligne.
- **Réinstallation** : sans donnée locale ni fichier, `boot()` attend la copie iCloud 2,5 s au plus
  (écran de démarrage), puis la restaure. Arrivée plus tard, ou lue au lancement suivant, elle est
  encore reprise tant qu'il n'y a aucune séance sur l'iPhone (événement `change`, gardé par Swift
  jusqu'à l'abonnement du web). Les enregistrements en attente sont annulés avant le rechargement.
- **Garde-fou, en deux couches** :
  - web (`pushCloud`) : l'écriture iCloud reste fermée tant qu'iCloud n'a pas répondu et qu'aucune
    séance n'existe ; l'état est gardé entre lancements (`ppl_cloud_ready`). Ouverte d'emblée pour
    qui avait déjà des séances avant cette version ;
  - Swift (`save`) : une donnée sans séance n'écrase jamais une copie qui en a, sauf `force`, posé
    par « Supprimer toutes les données » (`Native.eraseCloudOnNextSave()`), qui vide donc aussi
    la copie iCloud.
  Limite connue : réinstaller hors ligne puis enregistrer une séance avant toute connexion remplace
  l'ancienne copie (la sauvegarde iCloud de l'iPhone garde alors le fichier des Documents).
- Deux iPhone sur le même compte : la dernière modification gagne (pas de fusion).
- Entitlement `com.apple.developer.ubiquity-kvstore-identifier` (`App.entitlements`) ; capacité
  iCloud activée sur `com.mdlf.training` et profil App Store régénéré (secret `APPSTORE_PROFILE`).
- Confidentialité : copie dans le compte iCloud de l'utilisateur, aucun accès pour le développeur
  (pas une « collecte » au sens d'App Store Connect) ; `privacy.html` le dit.

### Santé et Apple Music (`js/features/apple-services.js`)

Modules Swift propres à l'app, enregistrés par `ios/App/App/MainViewController.swift` (avec la
Live Activity du repos, plus bas) :

| Module | Côté web | Rôle |
|---|---|---|
| `HealthPlugin.swift` (`MdlfHealth`) | `Native.health.*` | Autorisation (`requestAuthorization`, option `workouts: false` pour ne demander que le poids et l'écriture ; `authorizationStatus` : `request` (poids, écriture, courses et vélo) et `extra` (sommeil, distances du cardio), fenêtre encore à montrer ou non, sans rien afficher), séance détaillée (`saveWorkouts` : un HKWorkoutBuilder par entraînement du plan de `js/data/health-export.js`, type d'activité, pauses et reprises datées, énergie et distance réparties sur les intervalles actifs, identifiant de synchro `mdlf:<séance>:<rang>` pour qu'un nouvel envoi remplace au lieu de dupliquer ; `saveWorkout`, une seule « Musculation », reste pour les anciens appels), pesées des 90 derniers jours, courses et sorties vélo des 60 derniers jours (`workouts` : durée, distance, source, intérieur, `own` pour celles écrites par l'app), sommeil des 8 dernières nuits (`sleep` : début, fin, phase) |
| `MusicPlugin.swift` (`MdlfMusic`) | `Native.music.*` | Morceau en cours du lecteur Musique (titre, artiste, pochette), lecture, pause, suivant, précédent, événement `change` |

- Réglages › Services Apple : interrupteurs `data.healthOn` / `data.musicOn` (désactivés par défaut,
  autorisation demandée à l'activation).
- Fin de séance : `syncWorkoutToHealth(entry)` envoie les entraînements sans bloquer le bilan (build du
  31/10/2026 : `saveWorkouts` ; build antérieure : un seul « Musculation », comme avant). Énergie active nette :
  (MET − 1) × dernier poids × durée active (aucune estimation sans pesée) ; détail et sources dans
  `js/data/health-export.js`.
- Sommeil (même build) : ligne « Cette nuit : 7 h 12 de sommeil · moyenne 6 h 58 sur 7 nuits » sous la
  récupération de l'accueil, seulement s'il y a une nuit qui finit aujourd'hui ; relu au plus toutes les 15 min,
  jamais gardé ailleurs qu'en mémoire. Demandé avec les distances du cardio : à l'activation de Santé, ou par
  la ligne « Sommeil et cardio » de Réglages › Services Apple (tant que `extra` répond `shouldRequest`).
- Progrès : groupe « Poids corporel » (dernière pesée, tendance sur 30 jours, courbe).
- Courses et sorties vélo (Apple Watch, Strava, Nike Run Club…) : lecture des entraînements `.running` et
  `.cycling` et des distances `distanceWalkingRunning` / `distanceCycling` (build qui suit le 25/10/2026 ; une build
  plus ancienne répond `UNIMPLEMENTED`, traité comme une liste vide). Relues dans Santé avec un cache en mémoire
  de 5 minutes comme les pesées, **jamais copiées dans `data.history`** (copie iCloud et compte : règle 5.1.3) :
  lignes « Course · 5,2 km · 27 min · 5:12 /km · Apple Watch » dans Historique (non modifiables) et
  récupération des jambes sur l'accueil (à partir de 20 min : un trajet à vélo détecté par la montre reste
  dans l'Historique sans bloquer la séance jambes ; tout cardio libère ses muscles au bout de 24 h au plus).
  Écartées : celles écrites par MDLF, les doublons (même sortie de deux apps), une sortie déjà notée à la
  main (séance chronométrée qui la recouvre, ou séance saisie après coup de durée comparable à 30 % près).
- Autorisation : jamais de fenêtre iOS sans contexte. `ensureHealthAuth` (premier accès de chaque
  lancement) ne demande que le poids et l'écriture (`workouts: false`) : une installation qui a déjà répondu
  ne voit rien. La lecture des courses et du vélo est demandée à l'activation de Santé, ou, pour qui l'avait
  activé avant la build qui la lit, par la ligne « Courses et vélo de Santé » de Réglages › Services Apple
  (affichée tant que `authorizationStatus` répond `shouldRequest`) ; d'ici là, rien n'est lu.
- Séance : barre de lecture en haut, mise à jour par les notifications du lecteur.
- Capacité HealthKit activée sur `com.mdlf.training` (le profil App Store la contient) ; Apple Music
  passe par MediaPlayer et l'autorisation « Médias et Apple Music », sans capacité ni clé.

### Notifications push (`PushPlugin.swift`)

Contrat complet : `docs/NOTIFICATIONS.md` ; mise en service (capacité, clé .p8, profil, secrets,
planification) : `docs/BUILD.md`.

- Module `MdlfPush` sans dépendance npm (comme les autres modules de l'app) : il reprend le mécanisme du
  module officiel `@capacitor/push-notifications` (documentation Capacitor « Push Notifications », iOS) :
  `AppDelegate` relaie le jeton par `NotificationCenter` (`.capacitorDidRegisterForRemoteNotifications`,
  `.capacitorDidFailToRegisterForRemoteNotifications`), le module s'inscrit comme
  `bridge.notificationRouter.pushNotificationHandler`. Le routeur de Capacitor reste le seul délégué de
  `UNUserNotificationCenter` : les notifications locales (fin du repos) continuent d'aller à LocalNotifications.
- Toucher d'une notification : événement `tap` gardé jusqu'à l'abonnement du web (`retainUntilConsumed`),
  pour un lancement à froid par le toucher. App ouverte : bannière, son, et événement `received`.
- Environnement : `#if DEBUG` → sandbox, sinon production (TestFlight et App Store utilisent APNs de production).
  `App.entitlements` : `aps-environment = production` (Debug sur la CI : non signé).
- Changement natif : nouvelle build (les mises à jour à chaud ne le transportent pas).

### Live Activity du repos (écran verrouillé et Dynamic Island)

Pendant un repos, le compte à rebours s'affiche sur l'écran verrouillé et dans la Dynamic Island,
avec la séance (nom et couleur), l'heure de reprise et « Ensuite : Squat · série 3 · 80 kg × 8 ».

| Élément | Rôle |
|---|---|
| `ios/App/Shared/RestActivityAttributes.swift` | Données de la Live Activity (`ActivityAttributes`) : séance et couleur (fixes), heure de fin, durée totale et série suivante (variables). Compilé dans l'app **et** dans l'extension |
| `ios/App/App/LiveActivityPlugin.swift` (`MdlfLiveActivity`) | `start`, `update`, `end` ; opérations exécutées dans l'ordre d'arrivée ; reprend la Live Activity d'une séance restaurée au lieu d'en créer une autre ; au lancement, retire celle d'un repos déjà fini ; à la fermeture de l'app (`willTerminateNotification`), les retire toutes |
| `ios/App/RestActivity/` | Extension WidgetKit `com.mdlf.training.RestActivity` : écran verrouillé (`RestActivityViews.swift`), Dynamic Island compacte, minimale et étendue (`RestLiveActivity.swift`), marque MDLF Training (`Assets.xcassets`) |
| `js/features/rest-activity.js` | Données envoyées (`restActivityPayload`, logique pure testée) et branchement : `syncRestActivity()` appelé par `syncNativeRest()` (`rest.js`), qui aligne aussi la notification de fin de repos (début, ±15 s, autre durée, reprise), `endRestActivity()` dans `stopRest()` (fin, Passer, annulation, fin de séance) et à la reprise d'un repos déjà fini (page rechargée) |
| `scripts/ios/add-rest-activity-target.rb` | Crée la cible d'extension dans le projet Xcode (gem `xcodeproj`), idempotent |

- **Aucune mise à jour chaque seconde** : le temps restant et l'anneau sont dessinés par iOS à
  partir de l'heure de fin (`Text(timerInterval:)`, `ProgressView(timerInterval:)`). L'app n'envoie
  rien d'autre qu'au début, à ±15 s et à la fin, ce qui économise la batterie et reste juste app
  suspendue.
- **Repos fini app en arrière-plan** : la date de péremption (`staleDate`) vaut l'heure de fin ;
  passé cette heure, l'extension affiche « C'est reparti » sans que l'app ait à se réveiller. Au
  retour dans l'app, `restFinished()` la retire. L'écran verrouillé ajoute « Fini depuis 3 min »
  (`Text(_, style: .relative)`, avancé par iOS), pour rester juste même affiché longtemps.
- **App tuée pendant un repos** : sans push, rien ne termine la Live Activity côté serveur, et iOS
  la garde jusqu'à 8 h, puis 4 h de plus sur l'écran verrouillé (ActivityKit, « Displaying live data
  with Live Activities »). Fermée par l'utilisateur (balayage dans le sélecteur d'apps) au premier
  plan ou en arrière-plan actif, l'app reçoit `UIApplication.willTerminateNotification` et termine
  ses Live Activities (1 s au plus). **Limite** : une app suspendue puis tuée par le système (mémoire)
  ne reçoit aucun signal ; la Live Activity reste alors jusqu'au prochain lancement de l'app (retirée
  par `load()`) ou jusqu'à ce qu'iOS l'efface, en affichant depuis quand le repos est fini.
- **Activités terminées encore listées** : juste après `end(…, .immediate)`, une activité peut rester
  un instant dans `Activity.activities` ; seules celles à l'état `.active` ou `.stale` sont reprises.
- **Fin immédiate** (`dismissalPolicy: .immediate`), comme le demande Apple dès que la tâche est finie.
- **Couleur** : `var(--orange)` devient la couleur système `systemOrange` (claire ou sombre selon
  l'écran) ; une couleur de séance perso (`#RRGGBB`) est reprise telle quelle.
- **Taille** : textes bornés (séance 40, exercice 60, charge 30 caractères) sous la limite de 4 Ko.
- `NSSupportsLiveActivities = YES` dans `Info.plist`. Rien à demander côté app : iOS propose lui-même
  « Autoriser les Live Activities de MDLF Training ? » sur l'écran verrouillé la première fois
  (vu sur le simulateur iOS 26), et l'utilisateur peut les couper dans Réglages › MDLF Training.
- **Versions** : `MARKETING_VERSION` et `CURRENT_PROJECT_VERSION` sont réglées au niveau du projet
  (et non des cibles) : App Store Connect refuse une extension dont la version diffère de l'app.
- **Contrôle sur la CI** : en Debug, l'argument de lancement `-MDLFDemoRestActivity` démarre un repos
  factice ; ios.yml signe l'app ad hoc (sans quoi le simulateur ignore l'extension), puis photographie
  la Dynamic Island compacte, étendue (mise à jour avec alerte 22 s après) et l'écran verrouillé
  (⌘L de Simulator.app), pendant puis après le repos.

Références Apple : ActivityKit « Displaying live data with Live Activities », WidgetKit
`ActivityConfiguration` / `DynamicIsland`, HIG « Live Activities » (marge de 14 pt, hauteur
de 160 pt au plus, marque sans conteneur, contenu serré contre la caméra). Capacitor : « iOS custom
native code » (module enregistré par `MainViewController`).

### Icône de l'app (icônes alternatives)

Le signe : un « M » dessiné comme une barre chargée vue de face (les disques forment les
jambages, la barre qui fléchit forme le V), en aplat strict (aucun dégradé, reflet ni ombre).
Réglages › **Icône de l'app** (app iOS seulement, absente de la PWA) propose cinq variantes :

| Libellé | Jeu d'icônes (`Assets.xcassets`) | Fond | Signe |
|---|---|---|---|
| Orange (défaut) | `AppIcon` (+ variantes sombre et teintée d'iOS 18) | `#111111` | `#FF6A1A` |
| Fonte rouillée | `AppIcon-Rouille` | `#1B1815` | `#D9542B` |
| Inversée | `AppIcon-Inversee` | `#FF5A1F` | `#111111` |
| Craie | `AppIcon-Craie` | `#F1ECE3` | `#C9461F` |
| Signature | `AppIcon-Signature` (barre plus fléchie, plus fine) | `#E0582A` | `#15120F` |

| Élément | Rôle |
|---|---|
| `js/data/app-icons.js` | **Seule source** : catalogue `APP_ICONS` (libellé, jeu d'icônes, couleurs) et dessin du signe (`appIconSvg`). Les vignettes de Réglages sont ce même SVG, dessiné en ligne : aucune image à embarquer |
| `scripts/brand-icons.py` | Charge ce fichier avec Node, rend les SVG en PNG (CairoSVG, Pillow), de façon déterministe, et met à jour la liste des icônes alternatives du projet Xcode |
| `ios/App/App/AppIconPlugin.swift` (`MdlfAppIcon`) | `getName` → `{ supported, name? }`, `change({ name })` → `UIApplication.setAlternateIconName` sur le fil principal (`name` absent ou null : icône par défaut ; refus si les icônes alternatives ne sont pas prises en charge). Enregistré par `MainViewController.swift` |
| `js/features/app-icon.js` | Section de Réglages : grille de vignettes (`aria-pressed`, coche), un toucher = changement ; icône courante lue une fois au démarrage |
| `project.pbxproj` (cible App, Debug et Release) | `ASSETCATALOG_COMPILER_ALTERNATE_APP_ICON_NAMES` (écrit par le script) et `ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = YES` : Xcode compile les jeux alternatifs et remplit lui-même `CFBundleIcons` (rien dans Info.plist) |

- **Images produites** : `icon.svg`, `icon-192.png`, `icon-512.png` (aussi « maskable » : le signe
  tient dans la zone sûre de 80 %), `apple-touch-icon.png` ; `AppIcon` 1024 opaque (Apple refuse la
  transparence), `AppIcon-dark.png` (signe orange sur fond transparent : iOS pose son fond sombre),
  `AppIcon-tinted.png` (signe en niveaux de gris sur fond transparent : iOS applique la teinte) ;
  un 1024 opaque par icône alternative ; écran de démarrage `Splash` 2732 × 2732 (signe sur
  `#111111`) ; marque `MDLFMark` de la Live Activity (image gabarit, seul l'alpha compte).
- **Régénérer** après tout changement du catalogue ou du dessin, puis commiter le script et les
  images ensemble (les tests unitaires vérifient que jeux d'icônes, réglages Xcode et catalogue
  concordent) :

  ```bash
  python3 scripts/brand-icons.py
  ```
- **Ajouter une icône** : une ligne dans `APP_ICONS` (`asset` en `AppIcon-Nom`, sans accent),
  relancer le script, c'est tout. Une icône retirée du catalogue voit son jeu supprimé ; un nom
  natif inconnu (icône d'une ancienne version) s'affiche comme l'icône par défaut.
- **Alerte d'iOS** : après chaque changement, iOS affiche « Vous avez modifié l'icône de
  MDLF Training ». C'est le comportement imposé par le système ; elle n'est pas masquée.
- Changement natif : nouvelle version TestFlight / App Store (les mises à jour à chaud ne le
  transportent pas).

Références Apple : `UIApplication.setAlternateIconName(_:completionHandler:)`,
`supportsAlternateIcons`, réglage de compilation « Alternate App Icon Sets », HIG « App icons »
(variantes Default, Dark et Tinted d'iOS 18).

### Compte : Apple, Google, code par e-mail (`AccountPlugin.swift`)

Trois moyens de connexion, un seul parcours dans `js/data/account.js` (`finishSignIn`). Le code par
e-mail passe uniquement par supabase-js (aucun code natif). Apple et Google donnent un jeton
d'identité : le nonce brut vient du JS, Apple et Google reçoivent son SHA-256, Supabase le nonce brut.

**Google (SDK GoogleSignIn ≥ 10.1, Swift Package Manager)**

- Dépendance déclarée dans `project.pbxproj` (référence `XCRemoteSwiftPackageReference`
  « GoogleSignIn-iOS », `upToNextMajorVersion` 10.1.0, produit `GoogleSignIn` lié à la cible **App**
  seulement). Pas dans `CapApp-SPM/Package.swift` : ce fichier est régénéré par `npx cap sync`.
  Xcode (et la CI) résolvent le paquet à la compilation ; le `Package.resolved` créé dans
  `App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/` au premier build sur Mac est à committer
  pour figer les versions.
- `Info.plist` : `GIDClientID` et le schéma d'URL du client inversé (`CFBundleURLTypes`), renseignés le
  25/10/2026 (client iOS du projet Google Cloud « MDLF Training »). S'ils valaient encore
  `REMPLACER-CLIENT-ID-IOS`, `googleStatus` répond « indisponible » et l'app masque le bouton
  Google (sans ce garde-fou, le SDK lèverait une exception Objective-C si le schéma manquait).
- Retour de la fenêtre Google : `GIDSignIn.sharedInstance.handle(url)` dans `SceneDelegate`
  (`scene(_:openURLContexts:)`). L'app a une scène : iOS ne passe jamais par
  `AppDelegate.application(_:open:options:)`.
- Le SDK ne garde pas de session Google (`signOut()` juste après) : Supabase tient la session.
- Le nom renvoyé par Google (`identity_data.full_name` côté Supabase) n'est ni lu ni affiché ; seul le
  pseudo choisi dans l'app sert de nom (test unitaire `account.mjs`).

**Mettre en service Google** (Maxence, Google Cloud Console, projet « MDLF Training ») :

1. Écran de consentement OAuth : type externe, nom « MDLF Training », logo, lien vers privacy.html,
   droits `openid`, `email`, `profile` seulement ; publier (pas de vérification Google nécessaire pour
   ces droits de base).
2. Identifiants › Créer un ID client OAuth « iOS » : bundle `com.mdlf.training`, Team ID `NMK739Z59B`.
   Recopier l'ID client dans `Info.plist` : `GIDClientID` = l'ID complet, schéma d'URL =
   `com.googleusercontent.apps.` + la partie avant `.apps.googleusercontent.com`.
3. Créer aussi un ID client « Application Web » (Supabase en a besoin comme client principal) ; donner
   les deux ID et le secret Web à `scripts/supabase-auth-config.py`.
4. Nouvelle build (changement natif : les mises à jour à chaud ne le transportent pas).

**E-mail** : envoi des codes par Resend (SMTP), domaine d'envoi à acheter et vérifier chez Resend
(enregistrements SPF, DKIM, DMARC). Tant que le SMTP n'est pas configuré, Supabase n'écrit qu'aux
membres de l'équipe du projet (`email_address_not_authorized` : l'app l'explique). Réglages à appliquer :
`scripts/supabase-auth-config.py` (lecture seule par défaut).

**Écran Bienvenue** : seulement au tout premier lancement (pas de séance, carte « Où t'entraînes-tu ? »
pas encore passée, aucune copie restaurée : `Native.restoredAtBoot`, pas de session dans le Trousseau),
pendant l'écran de démarrage. Jamais un mur : « Commencer sans compte ».

**Manifeste de confidentialité** : `NSPrivacyCollectedDataTypeEmailAddress` (lié, sans suivi,
fonctionnement de l'app) ajouté pour les comptes e-mail et Google ; à reporter dans App Store Connect
(Confidentialité de l'app › Coordonnées › Adresse e-mail). GoogleSignIn embarque son propre manifeste.

**Non vérifiable sans Mac ni iPhone** : compilation du Swift (la CI `ios.yml` compile), fenêtre Google
réelle, remplissage automatique du code depuis Mail (`autocomplete="one-time-code"`), clavier
numérique, Face ID du trousseau.

### Abonnement (`StorePlugin.swift`, StoreKit 2)

Module `MdlfStore`, côté web `Native.store.*`. Le contrat complet (produits, prix, essai, serveur) est
dans `docs/PAYANT_V1.md` ; ici, seulement le natif.

| Appel | Rend |
|---|---|
| `status()` | `{ canMakePayments, subscriptionIds }`, sans réseau. `canMakePayments` est faux quand les achats sont bloqués (Temps d'écran, profil de gestion) : ne rien proposer |
| `products()` | Les deux abonnements avec le **prix localisé par Apple** (`displayPrice`), la période, et l'offre de lancement (l'essai gratuit de 3 mois, modèle B : `introEligible`, `offer`) si l'utilisateur y a droit. `missing` liste les produits qu'Apple n'a pas rendus (produit pas « Prêt à être envoyé », contrat Paid Apps non signé) : afficher un message, jamais un prix de secours |
| `purchase({ productId, appAccountToken? })` | `{ status: "success" \| "userCancelled" \| "pending" }` ; avec `"success"`, la transaction vérifiée et son `jws`. `"pending"` = « Demander la permission d'acheter » ou validation bancaire : la transaction arrivera par l'écouteur. Seuls les deux abonnements sont achetables, tout autre identifiant est refusé (`BAD_PRODUCT`) |
| `finish({ transactionId })` | À appeler **seulement après** que `verify-purchase` a accepté le JWS |
| `restore()` | `AppStore.sync()` (demande le mot de passe Apple : réservé au bouton « Restaurer mes achats »), puis les droits en cours |
| `current()` | `Transaction.currentEntitlements` avec le JWS de chacun, sans réseau ni fenêtre |
| `redeemCode()` | Feuille de codes d'offre d'abonnement d'iOS (`AppStore.presentOfferCodeRedeemSheet`) |
| Événement `transaction` (doublé en `change`) | Écouteur **permanent** `Transaction.updates` démarré au lancement : renouvellement, code utilisé, achat sur un autre iPhone, remboursement. Sans lui, un renouvellement passerait inaperçu |

- **Rien n'est cru sur parole** : toute transaction passe par `VerificationResult` ; une transaction
  `.unverified` est refusée, jamais transmise au web, jamais finie. Le JWS est vérifié une seconde fois
  par le serveur contre les certificats d'Apple.
- **`finish()` est à la main du web**, après le serveur : une transaction non finie est redonnée par
  StoreKit au lancement suivant (`Transaction.unfinished`, parcouru une fois au démarrage), donc un achat
  encaissé mais perdu par le réseau finit toujours par arriver. Le serveur est idempotent
  (`original_transaction_id` unique) : un renvoi ne crée rien en double.
- **Codes** : la feuille d'iOS est celle des **codes d'offre d'abonnement** (1 an gratuit au maximum,
  PAYANT_V1.md) ; la transaction arrive ensuite dans l'app par l'écouteur. Les codes cadeaux MDLF se
  saisissent dans un champ de l'app. L'« Accès offert » (non consommable) a été supprimé le 28/10.
- **iOS 16.4 minimum** (cible du projet) : `AppStore.presentOfferCodeRedeemSheet(in:)` suffit, le repli
  `SKPaymentQueue.presentCodeRedemptionSheet()` (déprécié depuis iOS 18) n'a pas lieu d'être.
  `Transaction.reason` (iOS 17+) est le seul champ protégé par une disponibilité.
- **Rien à ajouter au projet Xcode** : StoreKit est lié automatiquement par Swift (`import StoreKit`),
  sans capacité, sans entitlement et sans clé Info.plist. Le contrat **Paid Apps** et les coordonnées
  bancaires et fiscales, eux, sont indispensables, sinon `products()` ne rend rien.
- **Manifeste de confidentialité** : `NSPrivacyCollectedDataTypePurchaseHistory` (lié, sans suivi,
  fonctionnement de l'app), à reporter dans App Store Connect (Confidentialité de l'app › Achats) et
  dans `privacy.html`.
- **Essai de 15 minutes dans Xcode** (facultatif, demande un Mac) : un fichier de configuration
  StoreKit (`Configuration.storekit`) permet d'acheter dans le simulateur sans testeur Sandbox ; il
  faut l'ajouter au schéma (Run › Options › StoreKit Configuration). `environment` vaut alors `other`.
- **Non vérifiable sans Mac ni iPhone** : compilation du Swift (la CI `ios.yml` compile), feuille de
  paiement, feuille de codes, renouvellement réel, « Demander la permission d'acheter ».

### Tranche d'âge (`AgeRangePlugin.swift`, Declared Age Range)

Module `MdlfAgeRange`, côté web `Native.ageRange.request()`, décisions dans `js/data/age-range.js`.

| Élément | Rôle |
|---|---|
| `ios/App/App/AgeRangePlugin.swift` | `request()` : `AgeRangeService.shared.requestAgeRange(ageGates: 13, 15, 18, in: bridge.viewController)` sur le fil principal ; répond `{ status: "sharing", lowerBound?, upperBound?, communicationLimits }` (`activeParentalControls.contains(.communicationLimits)`), `{ status: "declined" }` (`.declinedSharing`) ou `{ status: "unavailable" }` (toute erreur `AgeRangeService.Error`, iOS antérieur au 26, SDK sans le framework). Ne rejette jamais. Protégé par `#if canImport(DeclaredAgeRange)` et `#available(iOS 26.0, *)` ; `isEligibleForAgeFeatures` (iOS 26.2) n'est pas utilisé |
| `App.entitlements` | `com.apple.developer.declared-age-range = true` |
| `js/data/age-range.js` | Catégorie (`ageBand`) : tranche qui n'exclut pas moins de 15 ans (13-15 au Texas compris) ou mineur avec « Limites de communication » → Amis masqué partout (`socialEnabled` : onglet avec une explication, bilan et Historique › Séance sans « Visible sur mon profil » ni commentaires, badge éteint, aucun écran des Amis ouvert par une notification, nouvelles séances masquées) et `social_disable` si Amis était activé ; moins de 15 ans → « Rejoindre un coach » masqué (coach déjà suivi gardé) ; « Limites de communication » → messages du coach coupés (`chatAvailable`) ; 15-17 ans → séances masquées aux abonnés par défaut (« Séances visibles par défaut » éteint tant qu'on ne l'allume pas) ; 18 ans ou plus, refus, indisponible, navigateur, Android → rien ne change |

- **Quand** : à l'ouverture de l'onglet Social, jamais au lancement (la fenêtre d'iOS arrive avec son
  contexte). Une fois par lancement au plus ; réponse gardée dans `mdlf_age_range` (appareil seulement,
  rien n'est envoyé au serveur) : tranche 30 jours, indisponible 7 jours, refus jamais redemandé. Apple
  garde lui-même la réponse et ne change de tranche qu'à la date anniversaire de la déclaration.
- **Seuils** : au plus trois, tranches de deux ans au moins ; la région peut imposer les siens
  (`ageBand` raisonne sur les bornes, pas sur nos seuils). Bornes absentes : `lowerBound` nil = sous le
  plus petit seuil, `upperBound` nil = au-dessus du plus grand.
- **Avant la build** : capacité « Declared Age Range » à activer sur `com.mdlf.training` et profil
  « MDLF Training App Store » à régénérer (secret `APPSTORE_PROFILE`), sinon la signature Release échoue
  (la CI Debug compile sans signer et ne le voit pas).
- **Lien faible** : framework introduit en iOS 26 alors que l'app vise 16.4. Lié en fort, dyld refuse de
  lancer l'app sur iOS 16 à 18. `OTHER_LDFLAGS = ("$(inherited)", "-weak_framework", DeclaredAgeRange)`
  dans les configurations Debug et Release de la cible App ; la CI le vérifie après chaque compilation
  (simulateur et archive TestFlight, avant l'envoi) avec `scripts/ios/check-weak-frameworks.sh`
  (`otool -l` : `LC_LOAD_WEAK_DYLIB` attendu, l'exécutable et `App.debug.dylib` en Debug).
- **Essai** : Apple fournit des cas de test en Sandbox (moins de 13 ans, 13-15, 16-17, 18 et plus ;
  Réglages › Développeur), voir « Testing age assurance in sandbox ».

Références Apple : « Requesting people's age range information in your app »,
`AgeRangeService.requestAgeRange(ageGates:_:_:in:)`, `AgeRangeService.Response`, `AgeRangeService.AgeRange`,
`AgeRangeService.Error`, entitlement `com.apple.developer.declared-age-range`.

### Import d'un programme : lecture et dictée sur l'iPhone (`PlanReaderPlugin.swift`, `PlanDictationPlugin.swift`)

Deux modules gratuits, sans réseau, qui fournissent le TEXTE d'un programme au moteur d'analyse
(`js/data/plan-parser.js`). Côté web : `js/platform/plan-reader.js` (`PlanReader`), chargé après `native.js`. Aucune
fonction ne lève : `{ ok: true, … }` ou `{ ok: false, reason, message }` (message prêt à afficher ; `web` :
« Disponible dans l'app iPhone et iPad », `unsupported` sur Android, `outdated` sur une build d'avant les modules).

| Pont (`PlanReader.*`) | Module Swift | Réponse |
|---|---|---|
| `sources()` | `MdlfPlanReader.sources` | `{ photos, camera, scan }` (simulateur : photos seul) |
| `pick(source, { limit, customWords, keepImage })` | `pick` : `photos` (PHPicker, sans autorisation, 1 à 10 ; l'app demande 10, `PlanReader.PHOTOS_MAX` ; plus de 10 pages rendues : `reason: 'too_many'`, « 10 photos au plus par import ; fais un second import pour la suite »), `camera` (UIImagePickerController), `scan` (VNDocumentCameraViewController : feuille détourée et redressée, 30 pages au plus) | `{ ok, source, pages, images? }` ; `keepImage` : `images`, alignée sur `pages`, une copie réduite (JPEG 1 600 px, 2 Mo) ou `null` par page, 10 pages au plus (build 185 ; module d'avant : `image` d'une image seule, repris par le pont) |
| `readImage({ path \| base64, customWords })` | `readImage` | `{ ok, pages: [page] }` |
| `readPdfScan({ path \| base64, maxPages, customWords })` | `readPdfScan` : chaque page rendue (PDFKit, ~300 ppp) puis lue | `{ ok, pages, pageCount, truncated, hasTextLayer }` |
| `readFile(file, opts)` | `readImage` ou `readPdfScan` | fichier d'un `<input type="file">`, envoyé en base64 (40 Mo au plus) |
| option `onProgress({ done, total })` de `pick`, `readImage`, `readPdfScan`, `readFile` | événement `progress` `{ done, total }`, émis au début (`done` 0) puis après chaque page | écouteur posé avant l'appel, retiré après ; valeurs bornées ; une erreur de l'écran ne remonte pas |
| `cancelRead()` | `cancelRead` : drapeau lu entre deux pages | `{ ok: true }` ; la lecture en cours rejette `CANCELED` (`reason: 'canceled'`) ; `outdated` sur une build sans la méthode |
| `dictation.status()` / `authorize()` | `MdlfPlanDictation.status` / `authorize` | `{ available, onDevice, speech, microphone }` (`authorized`, `denied`, `restricted`, `notDetermined`) |
| `dictation.start({ contextualStrings, allowServer, onPartial, onFinal, onError })` | `start` | `{ ok, onDevice }` ; puis `onPartial(texte)`, `onFinal({ text, segments, onDevice })` |
| `dictation.stop()` / `cancel()` | `stop` (attend le texte définitif, 3 s au plus) / `cancel` | `{ ok, text, segments }` / `{ ok }` |

`page = { width, height, text, lines: [{ text, confidence, box, words: [{ text, box }] }] }` ; `box = { x, y, w, h }`
de 0 à 1, origine en haut à gauche (Vision compte depuis le bas : converti dans le Swift). Les mots (suites sans
espace : « 4x10 » et « 90s » restent entiers) servent à reconstruire les colonnes d'un tableau.

- **Vision** : `VNRecognizeTextRequest` en mode `.accurate` (le seul qui lit l'écriture manuscrite), `fr-FR` puis
  `en-US`, correction linguistique, `customWords` = noms d'exercices envoyés par le JS (300 au plus).
- **Dictée** : `SFSpeechRecognizer` `fr-FR`, `requiresOnDeviceRecognition` dès que `supportsOnDeviceRecognition`.
  Sinon refus `OFFLINE_UNAVAILABLE`, « Dictée hors ligne indisponible sur cet appareil » : **jamais de bascule
  silencieuse** vers les serveurs d'Apple. `allowServer: true` (seule valeur acceptée) ne doit être envoyé qu'après
  un accord explicite donné dans l'app. `contextualStrings` : noms et alias de la bibliothèque (300 au plus). Arrêt
  automatique après 5 min, à un appel ou en arrière-plan ; la session audio est rendue telle qu'elle était.
- **Mémoire** : aucune image décodée en pleine taille. Octets (photothèque, fichier) → miniature ImageIO
  (`CGImageSourceCreateThumbnailAtIndex`, `kCGImageSourceThumbnailMaxPixelSize` 3 000, orientation EXIF appliquée) ;
  photo de l'appareil et page numérisée → 3 000 px au plus, dessinées une fois à cette taille ; page de PDF rendue à
  300 ppp bornée à 3 000 px, à l'échelle 1. Une page à la fois (`autoreleasepool`), les pages numérisées chargées à
  leur tour. Fond blanc sous une image transparente.
- **Entrées** : un `path` n'est lu que dans le conteneur de l'app (une mise à jour à chaud compromise ne lit rien
  d'autre) ; lecture par `FileHandle` bornée, sans API à motif déclaré.
- **Autorisations** : `NSCameraUsageDescription` (texte complété), `NSMicrophoneUsageDescription`,
  `NSSpeechRecognitionUsageDescription`. Photos passe par PHPicker : aucune autorisation.
- **Confidentialité** : rien ne quitte l'iPhone (images, voix, texte), donc rien de « collecté » au sens d'App Store
  Connect et rien à ajouter à `PrivacyInfo.xcprivacy`. Le programme créé est ensuite une donnée de l'app comme une
  autre (déjà déclarée). Si `allowServer` est un jour proposé, la voix part chez Apple (pas chez nous) : le dire dans
  `privacy.html` et dans l'écran d'accord.
- **Tests** : `tests/unit/plan-reader.mjs` (pont et contrat lu dans le vrai Swift), faux modules
  `tests/fake_plan_reader.py`, `tests/test_plan_reader.py` (pont dans la vraie page, sous la CSP).

## Vidéo et vocal d'un bilan (`CheckinMediaPlugin.swift`, build)

Contrat et chiffrement : docs/BILANS_MEDIA.md. Module maison `MdlfCheckinMedia` (`ios/App/App/CheckinMediaPlugin.swift`,
enregistré dans `MainViewController.swift`), côté JS `NativeMedia` (`js/platform/checkin-media-native.js`, chargé après `native.js`). Il ne fait que
produire un fichier local dans `tmp/mdlf-media` ; le chiffrement pour la clé du coach et l'envoi sont en JS. Rien n'est
écrit dans Photos ; les fichiers de plus de 24 h du dossier sont effacés au lancement.

| Méthode (JS) | Rend | Natif |
|---|---|---|
| `status()` | `{ camera, microphone }` (`authorized`, `denied`, `restricted`, `notDetermined`) | sans rien demander |
| `pickVideo({ source: 'camera' \| 'library', maxSeconds })` | `{ path, durationMs, bytes, width, height, mime: 'video/mp4' }` | `UIImagePickerController` (photothèque hors processus, sans accès à la photothèque ; sur iPad dans une fenêtre surgissante, exigée par UIKit, caméra en plein écran ; découpe d'iOS au-delà de `maxSeconds`, 5 à 60 s), puis AVAssetReader → AVAssetWriter : H.264 High, côté long 1280 px, 2 Mbit/s (1 Mbit/s si plus de 20 Mo, sinon `tooBig`), 30 i/s au plus, AAC 64 kbit/s mono, `writer.metadata = []` |
| `startVoice({ maxSeconds })`, `stopVoice()`, `cancelVoice()` | `{ started }`, `{ path, durationMs, bytes, mime: 'audio/mp4' }`, `{}` | `AVAudioRecorder` AAC 48 kbit/s mono 22,05 kHz (`.m4a`), 5 à 120 s ; session audio `.playAndRecord` (`.defaultToSpeaker`, `.allowBluetoothHFP`) puis rendue telle qu'elle était (comme la dictée) ; micro demandé par les fonctions de `PlanDictationPlugin` |
| `discard(path)` | `{}` | n'efface qu'un fichier de `tmp/mdlf-media` (chemin standardisé, pas de `..`) |
| `onLevel(cb)`, `onEnded(cb)` | niveau 0 à 1 (10 par seconde) ; `'limit'` ou `'interrupted'` (appel, arrière-plan) | événements `voiceLevel`, `voiceEnded` |
| `fileUrl(path)` | `capacitor://localhost/_capacitor_file_/…` | `Capacitor.convertFileSrc` |

Échecs, jamais d'exception : `{ canceled }`, `{ denied }`, `{ tooBig }`, `{ busy }`, `{ unavailable }` (pas de caméra,
navigateur, Android), `{ outdated }` (coquille d'avant le module), `{ failed }`.

Textes d'accès (Info.plist, mis à jour) : `NSMicrophoneUsageDescription` (dictée, puis message vocal et son d'une vidéo
chiffrés pour le coach seul), `NSCameraUsageDescription` (vidéo d'une exécution), `NSPhotoLibraryUsageDescription` (choix
d'une vidéo). **Demande une BUILD** (nouveau module natif, textes d'accès) : une mise à jour à chaud seule ne l'apporte
pas, et une app d'avant le module ne propose pas d'ajouter une vidéo ni un vocal (`available` faux). Fonction nouvelle :
à décrire dans la note d'examen (docs/revue/SOUMISSION.md, docs/REVUE_APPLE.md) et dans l'étiquette de confidentialité
(Audio Data, Photos or Videos).

## Mises à jour à chaud (sans repasser par Apple)

Le contenu web de l'app (js/, css/, index.html) peut être mis à jour sans nouvelle version
TestFlight / App Store, sur le modèle d'Expo Updates.

| Élément | Rôle |
|---|---|
| `@capgo/capacitor-updater` 8.53.0 (MPL-2.0) | Module natif : télécharge un zip, vérifie son SHA-256, l'installe, revient au contenu précédent si le nouveau ne démarre pas. **Mode manuel** (`autoUpdate: false`), **statistiques Capgo coupées** (`statsUrl: ""`) : aucun serveur tiers |
| `js/app/live-update.js` | Décision (`liveUpdateDecision`) et parcours (`checkLiveUpdate`) ; vérifie 3 s après le démarrage puis au retour au premier plan (au plus toutes les 6 h) |
| `scripts/build-web.mjs` | Embarque `window.MDLF_BUILD = { version, seq, runtime }` dans dist/ |
| `scripts/runtime-version.mjs` | Calcule l'empreinte native `runtime`, une par plateforme (testée dans `tests/unit/companions.mjs` et `tests/unit/android.mjs`) |
| `scripts/ota-bundle.py` | dist/ → `ota-site/` : `bundles/<version>.zip` (immuable), `manifest.json` (jamais en cache) ; chiffrement et signature Capgo si `OTA_CAPGO_PRIVATE_KEY` et `publicKey` sont posées (docs/BUILD.md) |
| `.github/workflows/ota.yml` | Job `gate` (workflow Tests vert sur le commit publié, construit depuis ce SHA), environnement GitHub `ota` à relecture obligatoire, tests, pages juridiques complètes et en ligne (`check-legal-online.mjs`, docs/JURIDIQUE.md), paquet, publication sur **https://mdlf-ota.vercel.app** (aussi servi sur **https://ota.mdlf.app**, adresse lue en premier par l'app), vérification en ligne du SHA-256 |

**Règles de sûreté**
- **Empreinte native (`runtime`)** : SHA-256 des fichiers Swift compilés (référencés dans une phase
  « Sources » du projet Xcode : du Swift préparé sur une branche mais pas encore ajouté au projet ne
  compte pas), d'Info.plist, des droits, du projet
  Xcode, de capacitor.config.json et des versions des modules natifs. Une mise à jour n'est appliquée
  que si elle a été construite pour la même coquille. Tout changement natif impose donc une version
  TestFlight / App Store ; une coquille plus ancienne ignore les contenus qui ne lui sont pas destinés.
  Calcul dans `scripts/runtime-version.mjs` : l'empreinte iOS ignore le dossier `android/` et `@capacitor/android`
  (préparer Android ne bloque jamais les mises à jour des iPhone) ; celle d'Android est à part
  (`android-…`, docs/ANDROID.md).
- **Jamais de retour en arrière** : `seq` (date du commit) doit être plus récent que le contenu en place.
- **Empreintes différentes** : `runtimeSeq` (date du commit qui a fait apparaître la coquille, `runtimeSince`
  dans `scripts/runtime-version.mjs`, historique git complet requis) dit laquelle est la plus récente. OTA pour
  une coquille plus récente : « Une nouvelle version de l'app est disponible dans TestFlight » (ou l'App Store) ;
  OTA pour une coquille plus ancienne, ou date absente : « Pas de mise à jour pour l'instant » (build 91 installée
  avant l'OTA faite pour elle, 17/11/2026 : `seq` seul ne le voit pas).
- **Démarrage confirmé** : `notifyAppReady` n'est appelé qu'après un démarrage réussi (pas sur
  l'écran de secours) ; sinon le module revient seul au contenu précédent au bout de 10 s, et la
  version fautive n'est jamais retentée.
- **Jamais en pleine séance** : téléchargée en arrière-plan, appliquée au prochain lancement
  (`next` + délai `kill`). Réglages › « Rechercher une mise à jour » l'applique tout de suite hors séance.
- Nouvelle version de l'app installée : retour au contenu d'origine (`resetWhenUpdate`).
- Seul du code commité est publiable (version « -local » refusée).
- **Adresses figées, notre domaine d'abord** (25/11/2026) : le manifeste est lu sur
  `https://ota.mdlf.app/manifest.json`, puis, seulement si notre domaine ne répond pas (réseau, DNS, délai de 8 s,
  erreur 5xx ; `otaShouldFallback`), sur `https://mdlf-ota.vercel.app/manifest.json`. Un refus net (404, 403…)
  n'appelle pas le repli. Les deux adresses servent le même projet Vercel aujourd'hui ; quand l'hébergement quittera
  Vercel (plan Hobby non commercial), il suffira de faire pointer `ota.mdlf.app` ailleurs (DNS), sans build.
- **Adresse du paquet figée** : `manifest.url` doit être sous `/bundles/` de l'une des deux origines
  (`otaBundleUrlAllowed`), sinon le manifeste est refusé. Le paquet est téléchargé sur l'origine dont le manifeste
  a répondu (`otaBundleFrom` : seul le nom du fichier est repris du manifeste, qu'ota.yml continue d'écrire avec
  l'adresse Vercel). Le repli est sûr : empreinte SHA-256 ou signature Capgo vérifiées par le module natif avec la
  clé publique compilée dans l'app, quelle que soit l'origine. CSP `connect-src` : les deux origines.

**Règle Apple (2.5.2, 2.3.1(a), 2.5.19)** : une app ne doit pas « download, install, or execute code
which introduces or changes features or functionality of the app » (2.5.2) ; toute fonction nouvelle
doit être décrite dans la note d'examen (2.3.1(a)) ; aucune fonction cachée ou dormante (2.5.19).
Règle du projet, sans exception :

- **Mise à jour à chaud = corrections et contenus** d'une fonction déjà présente dans la dernière build
  examinée par Apple : bug, texte, traduction, mise en page, accessibilité, vitesse, données (exercices,
  aliments, pages juridiques).
- **Toute fonction nouvelle, ou tout changement de ce que fait une fonction** (nouvel écran, nouvelle
  action, nouveau bouton qui fait autre chose, nouvelle donnée collectée ou envoyée) = **build soumise**
  (`ios.yml`, TestFlight externe puis App Store), décrite dans « What to Test » et la note d'examen
  (docs/REVUE_APPLE.md). Le code peut être fusionné dans `main` avant, mais aucune mise à jour à chaud
  ne part tant que la build qui l'apporte n'est pas approuvée.
- Doute = build. Les interrupteurs du serveur (`app_config`) sont des réglages d'exploitation, jamais un
  moyen de montrer à l'examen une app différente de celle des utilisateurs.

Recensement du 12/11/2026 et garde `features.json` proposée : docs/REVUE_APPLE.md, section 6.2.
La publication est **manuelle**, avec un motif obligatoire qui dit de quelle correction il s'agit :

```bash
gh workflow run ota.yml -R Maxencedlff/Muscu -f motif="Correction : …"
```

## Commandes

Node 22 est requis (`nvm use 22`).

```bash
npm ci                 # dépendances Capacitor
npm run web:build      # dist/
npm run ios:sync       # dist/ + cap sync ios (après un changement web ou de module natif)
npm run test:unit      # tests unitaires, dont ceux du pont natif
```

## Compilation sur GitHub

```bash
gh workflow run ios.yml -R Maxencedlff/Muscu --ref <branche>                     # contrôle
gh workflow run ios.yml -R Maxencedlff/Muscu --ref main -f testflight=true      # TestFlight
```

- **Contrôle** : compile pour le simulateur, lance l'app sur un iPhone virtuel et joint deux
  captures (artefact `captures-simulateur`). Aucun secret nécessaire.
- **TestFlight** : archive signée (signature automatique par la clé d'API), numéro de build =
  numéro du run, envoi sur App Store Connect.
- Image **macOS 26 avec Xcode 26** : Apple refuse tout envoi compilé avec un SDK antérieur à iOS 26.
- Les builds envoyées arrivent dans le groupe TestFlight interne « Interne » (accès à toutes les builds).
- Le dépôt étant privé, chaque compilation consomme des minutes macOS (environ 10 min par run,
  quota gratuit d'environ 200 min par mois).

### Secrets GitHub (mode TestFlight)

| Secret | Valeur |
|---|---|
| `ASC_KEY_ID` | Clé d'API App Store Connect au rôle **Admin** (`AVSJM6323R`, « MDLF CI ») |
| `ASC_ISSUER_ID` | `02dafbe1-af2c-4c38-9ddc-e66714e62e2d` |
| `ASC_KEY_P8` | Contenu du fichier `AuthKey_AVSJM6323R.p8` |
| `DIST_CERT_P12` / `DIST_CERT_PASSWORD` | Certificat « Apple Distribution » (expire le 16/10/2027) et sa clé, en base64 |
| `APPSTORE_PROFILE` | Profil « MDLF Training App Store » (IOS_APP_STORE, expire le 16/10/2027), en base64 |
| `APPSTORE_PROFILE_REST_ACTIVITY` | Profil « MDLF Training Rest Activity App Store » de l'extension `com.mdlf.training.RestActivity` (IOS_APP_STORE, même certificat, expire le 16/10/2027), en base64 |
| `APPSTORE_PROFILE_WATCH` | Profil « MDLF Training Watch App Store » de l'app Apple Watch `com.mdlf.training.watchkitapp` (IOS_APP_STORE, même certificat, créé le 31/10/2026), en base64 |

La signature est **manuelle** pour la configuration Release : la signature automatique d'Xcode
exige un appareil enregistré pour créer d'abord un profil de développement. Le certificat et le
profil ont été créés par l'API App Store Connect depuis le PC (clé privée générée localement,
copie dans `~/.config/apple/`). **À renouveler avant octobre 2027** : nouveau certificat
(`POST /v1/certificates`, type DISTRIBUTION), trois nouveaux profils (app, extension, montre), puis mise à jour
des cinq secrets. Le profil de l'app a été recréé le 31/10/2026 (capacité Push Notifications, `aps-environment`).

## Publier une version

1. Mettre à jour `MARKETING_VERSION` (ex. 1.1.0) dans `ios/App/App.xcodeproj/project.pbxproj` (réglages
   du projet, Debug et Release : l'app et l'extension la partagent).
2. Lancer le mode TestFlight sur `main`.
3. Tester la build dans TestFlight sur un vrai iPhone.
4. Dans App Store Connect : nouvelle version, sélectionner la build, « Soumettre pour vérification ».

### Avant la première sortie publique (pas nécessaire pour TestFlight)

Relevé du 23/10/2026 : le reste (HTTPS, aucune clé dans l'app, copie iCloud, confidentialité, pas de
cookies ni de pistage, contrastes, écrans de 8 téléphones et des pliables) est déjà en ordre.

- [x] **Mentions légales** (25/10/2026) : section « Mentions légales » de privacy.html (éditeur particulier
      non professionnel, art. 1-1 LCEN ; hébergeurs Vercel et Supabase ; avertissement santé), ouverte
      depuis Réglages › À propos › Mentions légales. Le contrat de licence standard
      d'Apple tient lieu de CGU, compte compris (le compte ne stocke que les données de l'utilisateur).
- [x] **VoiceOver** (25/10/2026) : arbre d'accessibilité contrôlé sur 22 écrans et feuilles (axe-core WCAG 2.2 AA
      + contrôles maison : cliquables sans rôle, boutons au nom réduit à un symbole, icônes non masquées).
      Corrigé : tableau des séries mal formé (role=table sans cellules → groupe, en-têtes masqués, « La
      dernière fois » lu), barres de semaines muettes, +/− et date de « Ajouter une séance passée », liste
      d'ajout d'exercice, compte « 1 séries ». Restent des contrastes du bleu système d'Apple sur gris
      (dialogues, « Passer »), gardés comme dans iOS. À refaire à la main sur iPhone de temps en temps.
- [x] **Fiche App Store** (25/10/2026, envoyée dans App Store Connect, captures en clair) : relire description et mots-clés, refaire les
      captures (`store/captures.py`), car l'app a beaucoup changé depuis (accueil, récupération par muscle,
      exercices sans salle).

## Suite prévue

| Objectif | Ce qu'il faut | Remarques |
|---|---|---|
| **Version payante** | Contrat « Paid Applications » + infos fiscales et bancaires (App Store Connect), Small Business Program (15 %) | Abonnement ou achat unique via StoreKit (RevenueCat simplifie la gestion des reçus) ; garder une partie gratuite |
| **Apple Watch, widget, Siri** | Fait sur la branche `build-ios` (cible MDLFWatch, widget dans RestActivity, profils) : docs/WATCH_WIDGETS.md | À essayer sur un vrai iPhone et une vraie montre |
| **Notifications push** | Fait sur la branche `nuit-build` (bravos, demandes, coach) : `docs/BUILD.md` | Les rappels de séance peuvent rester en notifications locales, sans serveur |
| **Mises à jour sans App Store** | Capacitor Live Updates (Appflow) ou équivalent | Seulement si les corrections web doivent arriver plus vite que la revue d'Apple |
