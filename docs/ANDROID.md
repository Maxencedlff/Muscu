# MDLF Training sur Android

État au 30 novembre 2026 : **vague A (ouverture du test fermé), partie code faite**. Le projet Android existe
(Capacitor 8, même contenu web que l'iPhone), avec ses modules natifs, son icône et son thème noir pur, le **compte**
(`MdlfAccount` : Google et code par e-mail) et un **AAB de release signé** par `android-release.yml`. **Rien n'est
publié**, aucun compte Google Play n'est créé. Le Kotlin est compilé par la CI (`android.yml`, APK de débogage ;
`android-release.yml`, AAB), jamais lancé sur un vrai téléphone. Plan complet des vagues : hors dépôt
(`~/.local/share/mdlf/android/plan.md`).

L'iPhone reste la priorité (feuille de route : Android « après la sortie iPhone »). Rien ici ne change
le comportement de l'app iOS : son empreinte native est identique (`117834dea8c35add` avant et après),
donc les mises à jour à chaud continuent d'arriver sur les iPhone sans nouvelle build.

## 1. Ce qui est fait

| Élément | Où | Remarque |
|---|---|---|
| Plateforme Android Capacitor 8.5.3 (même version que `@capacitor/core` et `@capacitor/ios`, figée) | `android/`, `package.json` | `npm run android:sync` construit `dist/` (empreinte Android) puis copie dans le projet |
| Android 8 minimum (`minSdk 26`), cible Android 16 (`targetSdk 36`) | `android/variables.gradle` | 26 : imposé par Health Connect ; Capacitor 8 demande 24 |
| Kotlin 2.2.20, coroutines 1.10.2 | `android/build.gradle`, `variables.gradle` | Mêmes versions que `@capacitor/filesystem` |
| **MdlfHealth** : Health Connect 1.1.0 | `HealthPlugin.kt` | Mêmes méthodes et réponses que `HealthPlugin.swift` |
| **MdlfLiveActivity** : repos en cours | `LiveActivityPlugin.kt` | Notification continue avec compte à rebours système |
| **MdlfStore** : Google Play Billing 9.1.0 | `StorePlugin.kt` | Même contrat que `StorePlugin.swift` (branche payant) ; **non branché au serveur** |
| Lecture des nombres envoyés par le web (horodatages longs) | `CallArgs.kt` | `optDouble`, jamais `getDouble` / `getLong` (voir 3.4) |
| Politique de confidentialité pour Health Connect | `PermissionsRationaleActivity.kt`, manifeste | Montre `privacy.html` embarquée (exigée par Health Connect) |
| Icône adaptative + monochrome (Android 13), icône des notifications, écran de démarrage noir pur | `scripts/brand-icons.py --android` | Générées depuis `js/data/app-icons.js`, comme iOS |
| Images de la fiche Play (icône 512, image 1024 × 500) | `android/store/` | Non embarquées dans l'app |
| Sauvegarde Google limitée à `ppl_v2_cloud.json`, copie **sans données de santé** (voir 1.1) | `res/xml/data_extraction_rules.xml`, `backup_rules.xml` | Remplace la copie iCloud, mêmes données |
| Textes propres à Android (Google Play, « téléphone », sauvegarde Google), panel du 26/11 | `js/data/platform-texts.js`, `byPlatform` (`js/platform/native.js`) | Voir 1.2 ; iOS : textes inchangés (test) |
| Achats coupés sur Android tant que le serveur ne vérifie pas Google Play | `ANDROID_BILLING_READY` (`js/platform/native.js`), `Native.store.soon` | Voir 1.2 |
| Version minimale et bannière TestFlight propres à iOS | `PT.minBuildKey` (`min_build_android`), `PT.latestNativeBuild` | Sans cela, la build 1 d'Android était « trop ancienne » face au minimum d'iOS |
| Portrait seulement, comme sur iPhone | manifeste | |
| Pont natif conscient de la plateforme | `js/platform/native.js` | `Native.platform` : `'ios'`, `'android'`, `'web'` |
| Réglages › « Santé » (Health Connect) sans Apple Music sur Android | `js/features/apple-services.js` | iOS : textes inchangés |
| Empreinte native par plateforme | `scripts/runtime-version.mjs` | iOS ignore `android/` et `@capacitor/android` ; Android préfixée `android-` |
| Compilation de contrôle (APK de débogage + lint) | `.github/workflows/android.yml` | Seulement quand Android change, ou à la main |
| Tests unitaires | `tests/unit/android.mjs` | Empreintes, pont natif simulé Android et iOS, cohérence Kotlin ↔ Swift ↔ pont ↔ manifeste, Santé face à Health Connect (refus partiels), lecture des nombres, compte, signature de release |
| **MdlfAccount** : connexion Google (Credential Manager), session chiffrée (Android Keystore) | `AccountPlugin.kt`, `res/values/google_sign_in.xml` | Même contrat qu'`AccountPlugin.swift` ; pas d'Apple (voir 4.1). Client Web à renseigner (voir 9) |
| **AAB signé** : clé d'envoi lue dans les secrets, `versionCode` automatique, `versionName` de `package.json` | `.github/workflows/android-release.yml`, `android/app/build.gradle` | Clé de TEST jetable si les secrets manquent, AAB refusé par Google Play (voir 8) |
| Champ « J'ai un code » retiré de l'app Android | `giftCodeInApp` (`js/data/access.js`) | Règle Paiements de Google Play, comme la règle 3.1.1 d'iOS (voir 1.2) |
| « Relier un ordinateur » : « bientôt sur Android » au lieu de « Mets à jour l'app » | `PT.plinkScanUnavailable` | Pas de lecteur de QR code Android avant la vague C |
| **Verrou payant sans effet sur Android** tant qu'on n'y achète rien | `accessLockApplies` (`js/data/access.js`) | Voir 5.1 |
| Page web de suppression du compte (exigée par Google Play), FR et EN | `suppression-compte.html` → https://mdlf.app/suppression-compte.html | Publiée avec les pages juridiques (job `deploy`), liée depuis `privacy.html` |
| Tests JVM du Kotlin (sans appareil) : nonce SHA-256, chiffrement de la session aller-retour, valeur altérée refusée | `android/app/src/test/…/AccountCryptoTest.kt`, `testDebugUnitTest` dans `android.yml` | La clé du Keystore n'existe pas hors appareil : même code (`seal` / `unseal`) avec une clé AES logicielle |
| Tests E2E Android (Pixel 7, Chromium, coquille Android simulée) | `tests/test_android_compte.py`, `tests/test_android_textes.py` | Compte, QR, code, verrou ; iOS en témoin |

### Modules natifs : iOS → Android

| Module iOS (Swift) | Android | Choix |
|---|---|---|
| `MdlfHealth` (HealthKit) | **Health Connect** | Mêmes données, rien d'autre (voir 3.1) |
| `MdlfLiveActivity` (ActivityKit) | **Notification continue** | Android n'a pas de Live Activity (voir 3.2) |
| `MdlfStore` (StoreKit 2, branche payant) | **Google Play Billing 9** | Le serveur décide, comme sur iOS (voir 3.3) |
| `MdlfSound` (AVAudioEngine) | Aucun : Web Audio | Android ne coupe pas le son des médias en mode silencieux : la raison d'être du module iOS n'existe pas. `Native.sound.available` est faux, les bips restent en Web Audio |
| `MdlfCloudBackup` (iCloud) | Aucun : sauvegarde Google | `ppl_v2.json` (complet) et `ppl_v2_cloud.json` (sans données de santé) dans le dossier privé de l'app (`DATA`) ; seul le second part dans la sauvegarde Google (voir 1.1) ; `Native.boot` remet en place le premier, sinon le second |
| `MdlfMusic` (Apple Music) | Aucun | Pas d'équivalent ouvert sur Android (Spotify a fermé son kit). Cellule masquée |
| `MdlfAppIcon` (icônes alternatives) | Aucun | Possible avec des `activity-alias`, mais l'app redémarre et l'icône disparaît un instant de l'écran d'accueil : pas digne de l'iPhone. La rubrique se masque seule (`supported: false`) |
| `MdlfAccount` (Apple, Google, Trousseau) | **Credential Manager + Android Keystore** | Google et code par e-mail ; Apple jamais proposé (voir 4.1) |
| `MdlfPush` (APNs) | À faire (vague C) : Firebase Cloud Messaging | Masqué (`Native.push` indisponible) |
| `MdlfVault` (Face ID, trousseau iCloud) | À faire (vague C) : `BiometricPrompt` + Keystore, Block Store | Cellule « bientôt sur Android » |
| `MdlfScanner` (code-barres, QR) | À faire (vague C) : Google code scanner | Code-barres saisi à la main ; QR « bientôt sur Android » |
| `MdlfAgeRange` (Declared Age Range) | À faire : Play Age Signals | Règle des 15 ans par la date de naissance seulement |
| `MdlfWatch`, `MdlfWidget`, `MdlfShortcuts` | Wear OS (pas prévu), widget Glance et raccourci d'app (vague C) | Masqués |
| `MdlfPlanReader`, `MdlfPlanDictation` | ML Kit, Photo Picker, `SpeechRecognizer` (vague C) | « Coller » et « Choisir un fichier » seulement |
| `MdlfCheckinMedia` (branche `bilans-media`) | Media3 Transformer, MediaRecorder (vague C) | Masqué |

### 1.1 Sauvegarde Google : choix du 26/11 (données de santé exclues)

Le panel du 26/11 a relevé que la sauvegarde Google emportait `ppl_v2.json`, donc le poids, les mensurations, les repas
cochés, l'eau et le sexe, sans que `privacy.html` le dise. **Choix : exclure ces données de la sauvegarde Google**, plutôt
que de le déclarer :

- c'est exactement la règle de l'iPhone : la copie iCloud de l'app n'a jamais ces données (règle 5.1.3(ii), `cloudCopy`) ;
  une seule promesse pour les deux systèmes, « ces données de santé ne quittent jamais le téléphone par l'app » ;
- la fiche Sécurité des données (Data safety) et `privacy.html` restent simples et vraies : aucune donnée de santé saisie
  à la main ne part vers un service en ligne, ni chez nous ni chez Google ;
- la perte est faible : séances, programmes et réglages reviennent quand même ; le reste revient par un transfert direct
  d'un téléphone à l'autre (câble ou sans fil, sans serveur) ou par un export, comme sur iPhone.

Mise en œuvre : `Native.backup` écrit `ppl_v2.json` complet (copie de sécurité locale, transfert direct seulement :
`<device-transfer>`) et `ppl_v2_cloud.json` filtré par `cloudCopy` (seul fichier de `<cloud-backup>` ; Android 11 et
avant : seul fichier de `backup_rules.xml`, qui ne distingue pas nuage et transfert). `privacy.html` FR et EN le disent
(`#sauvegarde-android`, `#sauvegarde-android-en`). Data safety : « données de santé et de forme » collectées = **non** (elles
restent sur l'appareil) ; la sauvegarde Android du système n'est pas une collecte par l'app. **Correction du 30/11 :
cette phrase ne valait que sans compte.** Dès qu'il y a un compte, les séances synchronisées et ce qui est partagé au
coach sont des « Fitness info » et « Health info » au sens de Google : la vraie grille est en 6.1.

### 1.2 Textes et achat sur Android (panel du 26/11)

- **Une seule règle** : `byPlatform({ ios, android })` (`js/platform/native.js`) ; le navigateur prend la variante iOS
  (textes d'avant). Les variantes sont toutes dans `js/data/platform-texts.js` (`PT.<clé>`), mêmes clés des deux côtés ;
  `tests/unit/platform-texts.mjs` fige les textes iOS (`textes-ios.json`, relevé sur le code d'avant) et refuse toute
  mention d'Apple, d'iPhone, d'iCloud ou de Face ID côté Android, sauf la phrase vraie « abonnement pris sur iPhone ».
- **Achat** : `StorePlugin.kt` existe, mais `verify-purchase-android` non (5). `ANDROID_BILLING_READY = false` coupe
  `Native.store.available` sur Android et allume `Native.store.soon` : l'écran d'abonnement dit « L'abonnement n'est pas
  encore proposé sur Android. Il arrivera avec Google Play. », sans formule, sans « Restaurer », sans code de boutique ;
  un abonné iPhone garde son accès en se connectant au même compte. Les textes Google Play (débit sur le compte Google
  Play, résiliation dans Play Store › Paiements et abonnements, lien profond
  `play.google.com/store/account/subscriptions?sku=…&package=com.mdlf.training`, « J'ai un code Google Play ») sont
  prêts et s'affichent dès que le drapeau passe à `true`.
- **Compte** (`MdlfAccount` Kotlin, 30/11) : Google d'abord, pas de « Continuer avec Apple », « nouveau
  téléphone », « données Health Connect ». Un compte créé sur iPhone et relié à Apple garde sa ligne Apple dans
  Réglages › Compte (pour la retirer), se confirme par Google ou un code e-mail avant la suppression, et l'app dit
  ensuite où retirer l'accès côté Apple (appleid.apple.com) : `appleSignInHere()` (`js/data/account.js`).
- **Codes cadeaux maison** (30/11) : le champ « J'ai un code » n'existe plus dans l'app Android
  (`giftCodeInApp('android')` faux). La règle Paiements de Google Play réserve Play Billing à l'accès payant dans
  l'app ; un code offert n'est pas un achat, mais les codes de coachs partenaires (commission) s'en approchent :
  même prudence que sur iOS. Une fois l'achat ouvert, seul « J'ai un code Google Play » (fenêtre du Play Store)
  reste.
- **Coffre à photos** : pas de module Android ; la cellule dit « bientôt sur Android », jamais Face ID ni trousseau iCloud.
- **Bouton retour** : l'historique de la vue web (comportement par défaut de Capacitor, aucun écouteur `backButton`)
  ferme d'abord la feuille ou le dialogue ouvert, puis revient à l'écran précédent ; vérifié par
  `tests/test_android_textes.py` (Chromium, Pixel 7).
- **Marges des barres système** : Android 15+ impose le plein écran ; Capacitor 8 (SystemBars, `insetsHandling: 'css'`
  par défaut) et `viewport-fit=cover` donnent les bonnes valeurs à `env(safe-area-inset-*)` avec une WebView Chromium
  140 ou plus (mise à jour par le Play Store depuis septembre 2025). Une WebView plus ancienne rendrait 0 : à vérifier
  sur un vrai téléphone (5 de la section 4) ; repli possible en lisant `var(--safe-area-inset-*)` injectées par Capacitor.
- **Polices** : `system-ui` donne Roboto (ou la police de la marque) sur Android ; rien à changer.
- **Cibles tactiles et Material** : l'app garde son dessin (choix « Apple » de la marque) ; cibles de 44 px au moins
  (test), Material en demande 48 dp : à revoir après les essais sur téléphone si les testeurs le relèvent.

Modules Capacitor officiels déjà compatibles Android sans rien faire : haptique, notifications locales,
écran allumé, barre d'état, écran de démarrage, fichiers, partage, app, mises à jour à chaud (Capgo).

### 1.3 Permissions (manifeste fusionné)

Liste exacte : étape « Permissions du manifeste fusionné » d'`android.yml` (journal du job), qui échoue si
`USE_FINGERPRINT` revient.

| Permission | Qui la déclare | Pourquoi |
|---|---|---|
| `INTERNET` | l'app | Compte, synchro, mises à jour |
| `POST_NOTIFICATIONS` | l'app | Fin du repos, repos en cours ; demandée au premier repos |
| `health.WRITE_EXERCISE`, `WRITE_ACTIVE_CALORIES_BURNED`, `READ_WEIGHT`, `READ_EXERCISE`, `READ_DISTANCE` | l'app | Health Connect (3.1), à déclarer dans la Play Console |
| `com.android.vending.BILLING` | l'app et Play Billing | Abonnements (pas encore ouverts) |
| `VIBRATE` | `@capacitor/haptics` | Vibrations |
| `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM` | `@capacitor/local-notifications` | Notification de fin de repos reprogrammée au redémarrage, à l'heure ; `SCHEDULE_EXACT_ALARM` accordée dans les réglages du téléphone, sans déclaration Play |
| `USE_BIOMETRIC` | `androidx.biometric` (tiré par `androidx.credentials`) | Pas utilisée aujourd'hui (la connexion Google passe par la fenêtre de Google Play services) ; servira au coffre à photos (vague C) |
| `USE_FINGERPRINT` | `androidx.biometric` | **Retirée** (`tools:node="remove"`) : ancienne permission d'Android 6 à 8, inutile à la connexion Google |
| Permissions propres à AndroidX (`…DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`) et aux services Google Play (`ACCESS_NETWORK_STATE`…) | bibliothèques | Fonctionnement interne, rien à déclarer |
| `FOREGROUND_SERVICE` | une bibliothèque (aucun module Capacitor ; vraisemblablement WorkManager, tiré par les services Google) | L'app ne lance aucun service de premier plan. Relevée par `android.yml` le 30/11 ; à identifier (rapport de fusion du manifeste) si la Play Console demande un type de service |

## 2. Mises à jour à chaud

`scripts/runtime-version.mjs` calcule une empreinte par plateforme. Le manifeste publié par `ota.yml` porte
l'empreinte **iOS** : une app Android (empreinte `android-…`) le refuse toujours (« nécessite une
nouvelle version de l'app »). Aucune mise à jour à chaud n'arrive donc sur Android tant qu'un canal
Android n'existe pas. Quand il le faudra : un second manifeste (`manifest-android.json`) construit avec
`node scripts/build-web.mjs --android`, et l'adresse choisie dans `live-update.js` selon
`Native.platform`. Google Play autorise ces mises à jour pour du contenu web interprété (règle
« Device and Network Abuse » : pas de code exécutable natif téléchargé), mais la règle de prudence
reste celle d'Apple : corrections seulement.

## 3. Modules natifs en détail

### 3.1 Santé : Health Connect (`MdlfHealth`)

- **Données** (mêmes qu'Apple Santé) : écriture de `ExerciseSessionRecord` (« Musculation »,
  `EXERCISE_TYPE_STRENGTH_TRAINING`) et `ActiveCaloriesBurnedRecord` ; lecture de `WeightRecord`,
  `ExerciseSessionRecord` (course, tapis, vélo, vélo d'appartement) et `DistanceRecord`. Le manifeste
  déclare exactement ces 5 autorisations (test unitaire).
- **Disponibilité** : intégré au système depuis Android 14 ; avant, appli à installer. `available` est
  faux tant que `getSdkStatus` ne répond pas `SDK_AVAILABLE` ; le web propose alors d'installer ou de
  mettre à jour Health Connect.
- **Doublons** : chaque séance porte un `clientRecordId` (`mdlf-session-<début>`) : « Envoyer
  l'historique dans Santé » deux fois ne crée pas de doublon.
- **Historique** : sans `READ_HEALTH_DATA_HISTORY` (non demandée), Health Connect ne rend que les
  30 jours précédant la première autorisation, puis tout ce qui suit. Assez pour les pesées et les
  courses récentes ; à revoir si besoin.
- **Autorisations, même sens qu'iOS** : le web (`apple-services.js`) a été écrit pour HealthKit, qui ne
  montre sa fenêtre qu'une fois par type et ne dit pas si une lecture est refusée. Health Connect, lui,
  remontrerait sa fenêtre tant qu'une autorisation manque. Le module retient donc « déjà demandé » par
  ensemble (poids et écriture ; courses et vélo) dans des SharedPreferences, hors sauvegarde Google :
  - `requestAuthorization` n'ouvre la fenêtre que pour un ensemble jamais demandé et pas accordé ; sinon
    il rend l'état réel sans rien montrer (jamais de fenêtre en plein bilan de séance ou au lancement) ;
  - `authorizationStatus` ne porte que sur les courses et le vélo : `unnecessary` = déjà demandé
    (quelle que soit la réponse) ou accordé. Un refus du poids ne bloque pas la lecture des courses ;
  - `requestAuthorization` rend en plus `workoutsRead` (lecture des courses accordée), qu'iOS ne peut pas
    dire : refusée après « Courses et vélo de Santé », le web affiche où autoriser (Health Connect ›
    Autorisations des applications). Health Connect ne remontre de toute façon plus sa fenêtre après
    deux refus ;
  - `bodyMass` et `workouts` vérifient l'autorisation avant de lire : `readRecords` lève une
    `SecurityException` quand elle manque, que le web prendrait pour « Santé n'a pas répondu » (à
    réessayer sans fin, relu à chaque appel). Refusée, la lecture rend une liste vide, comme HealthKit :
    Progrès affiche « Aucune pesée lue » avec le chemin Health Connect.

### 3.2 Repos en cours (`MdlfLiveActivity`)

Notification **continue et silencieuse** (canal « Repos en cours », importance basse) : titre
« Repos · Push », série suivante en texte, compte à rebours dessiné par le système
(`setUsesChronometer` + `setChronometerCountDown`), donc juste même app suspendue. Retirée seule à la
fin (`setTimeoutAfter`), même si l'app est tuée ; la sonnerie reste la notification de fin de repos de
`@capacitor/local-notifications`. Couleur de la séance (mêmes noms que l'extension iOS).

Plus tard (Android 16, « Live Updates ») : `Notification.ProgressStyle` et `setRequestPromotedOngoing`
pour l'afficher en haut de l'écran et sur l'écran toujours allumé, au plus près de la Dynamic Island.
Non fait : API récente, à essayer sur un vrai téléphone.

**Exactitude de l'alarme** : la notification de fin de repos passe par `@capacitor/local-notifications`,
qui déclare `SCHEDULE_EXACT_ALARM`. Depuis Android 14, cette autorisation n'est plus accordée d'office :
sans elle, l'alarme peut arriver avec quelques secondes, voire minutes, de retard en veille. Le compte à
rebours de la notification continue reste juste. Décision à prendre (voir 6).

### 3.3 Abonnements : Google Play Billing (`MdlfStore`)

Même contrat que `StorePlugin.swift` pour que l'écran d'abonnement soit le même :

| Méthode | Android |
|---|---|
| `status()` | `{ canMakePayments, subscriptionIds, giftId }` |
| `products()` | `{ products, missing, canMakePayments }` ; prix formatés par Google, essai gratuit dans `introductoryOffer` |
| `purchase({ productId, appAccountToken })` | `{ status: success \| pending \| userCancelled \| unknown }` ; `appAccountToken` part chez Google en `obfuscatedAccountId` |
| `finish({ transactionId })` | `transactionId` = `purchaseToken` ; confirme l'achat (acknowledge) s'il ne l'est pas déjà |
| `restore()` / `current()` | Achats en cours relus chez Google (pas de fenêtre de connexion) |
| `redeemCode()` | Ouvre la page « Utiliser un code » du Play Store ; l'achat arrive par l'écouteur |
| Événements `transaction` et `change` | Achat, renouvellement, achat sur un autre appareil, rattrapage au lancement (`source`) |

Une transaction Android porte `platform: 'android'`, `purchaseToken`, `orderId`, `packageName`,
`productId`, `purchasedAt`, `acknowledged`, `autoRenewing`, `subscription`, `gift` (pas de `jws`).

**Règle de sûreté (identique à iOS)** : l'app ne décide jamais d'un droit. Le serveur vérifie le
`purchaseToken` auprès de Google et écrit `entitlements`.

**Différence importante** : Google **rembourse automatiquement** un achat non confirmé sous 3 jours.
Le serveur doit donc confirmer lui-même (voir 5) ; `finish()` côté app n'est qu'un filet.

Produits Play à créer (mêmes identifiants qu'App Store Connect) : abonnements
`com.mdlf.training.pro.monthly` (offre de base `monthly`, P1M) et `com.mdlf.training.pro.yearly`
(offre de base `yearly`, P1Y), avec l'essai éventuel en offre ; produit ponctuel
`com.mdlf.training.access.gift` (jamais mis en vente, seulement par code promo).

### 3.4 Nombres reçus du web (`CallArgs.kt`)

Piège de Capacitor 8.5.3 (`PluginCall.java`) : `getDouble` ne convertit que `Double`, `Float` et
`Integer`, `getLong` que `Long` ; tout le reste donne `null`. Or org.json lit un entier JSON en
`Integer` s'il tient sur 32 bits, en `Long` sinon : un horodatage `Date.now()` (≈ 1,76 × 10¹²) arrive
en `Long`, et `getDouble("start")` rendrait `null` (chaque séance refusée par Santé, notification du
repos jamais affichée). Les modules lisent donc les nombres par `epochMillis(…)` et `number(…)`
(`JSONObject.optDouble`, qui accepte tout nombre). Un test unitaire interdit `getDouble`, `getLong` et
`getFloat` dans les fichiers `.kt`, et `getInt` hors des petits nombres (`days`).

## 4. Reste à faire dans le code (avant les testeurs)

1. ~~Compte sur Android~~ **fait le 30/11**, voir 4.1. Reste : le client Web à renseigner et les clients
   Android à créer (section 9), puis un essai sur un vrai téléphone.
2. **Brancher le paiement** : écran d'abonnement (branche payant) sur `Native.store` quel que soit le
   système, fonction serveur `verify-purchase-android` (voir 5).
3. **Retour arrière** : le bouton retour d'Android passe par l'historique de la vue web (comportement
   par défaut de Capacitor), que le routeur de l'app utilise déjà (écrans et feuilles). À vérifier sur
   un vrai téléphone : feuilles, dialogues, séance en cours, écran de démarrage.
4. **Textes iOS restants** : faits le 26/11 pour l'abonnement, le compte, Bienvenue, le coffre, l'eau, la diète, les
   Réglages (1.2). Reste le **Guide de l'app** (`js/data/guide.js`, écrit pour iOS : Apple Santé, copie iCloud, « Gérer
   chez Apple ») : masquer ses sujets `iphone: true` sur Android ou en écrire la version Android.
5. **Essais sur téléphones** : un Pixel (Android 15/16) et un Samsung (One UI, Health Connect intégré),
   clair et sombre, barre de navigation à gestes et à 3 boutons (marges `env(safe-area-inset-*)` fournies
   par le module SystemBars de Capacitor 8).

### 4.1 Compte (`AccountPlugin.kt`)

| Méthode (même nom qu'iOS) | Android |
|---|---|
| `signInGoogle({ nonce })` | Credential Manager, `GetSignInWithGoogleOption` (fenêtre du bouton) pour le **client Web** (`serverClientId`) ; Google reçoit `sha256(nonce)` en hexadécimal, Supabase le nonce brut. `{ idToken }` ; fermée : `CANCELED` ; aucun compte Google sur le téléphone : `NO_ACCOUNT` (l'app dit « Ajoute un compte Google au téléphone, ou continue avec un e-mail. ») ; non configuré : `UNAVAILABLE` |
| `googleStatus()` | `{ available }` : faux tant que `mdlf_google_server_client_id` contient `REMPLACER` (bouton Google masqué, code e-mail seul) |
| `signIn` (Apple) | `UNAVAILABLE` : jamais proposé par l'écran (`PT.signInProviders` = Google, e-mail) |
| `credentialState` | `'unknown'` |
| `getItem` / `setItem` / `removeItem` | Session de supabase-js chiffrée AES-256-GCM par une clé de l'Android Keystore, dans les SharedPreferences privées `mdlf_account` : ni sauvegarde Google, ni transfert. Désinstaller l'app efface la session (le Trousseau d'iOS, lui, la garde) |

## 5. Serveur (à faire, rien n'est écrit)

- Fonction Edge `verify-purchase-android` : reçoit `{ purchaseToken, productId }` du compte connecté,
  appelle `purchases.subscriptionsv2.get` (API Google Play Developer, compte de service dans les secrets
  Supabase, jamais dans le dépôt), vérifie `packageName`, l'état, la date de fin et que
  `obfuscatedExternalAccountId` correspond au compte, écrit `entitlements` (même table qu'iOS,
  `platform = 'android'`, `purchase_token` unique), puis **confirme** l'achat
  (`purchases.subscriptions.acknowledge`).
- Notifications en temps réel de Google (RTDN, Pub/Sub → fonction Edge) : renouvellements, résiliations,
  remboursements, suspension, comme les notifications serveur d'Apple.
- Migration + retour arrière + tests SQL (autre compte, anonyme), selon les règles du dépôt.
- `privacy.html` FR/EN : ajouter le jeton d'achat Google quand il partira au serveur.
- Côté app : `accessSendEntitlements` / `accessVerifyPurchase` (`js/data/access.js`) n'envoient qu'un JWS d'Apple ;
  ajouter l'envoi du `purchaseToken` vers `verify-purchase-android`, puis passer `ANDROID_BILLING_READY` à `true`
  (`js/platform/native.js`) : les textes Google Play (`js/data/platform-texts.js`) s'affichent alors d'eux-mêmes.
- `app_config.min_build_android` : version minimale propre à Android (absente = jamais bloqué).

### 5.1 Verrou payant sur Android (garde-fou du 30/11)

Le compte existe maintenant sur Android, mais rien ne s'y achète (`ANDROID_BILLING_READY = false`). Si le verrou
s'allumait (`paywall_on`), un Android connecté sans abonnement serait bloqué sans aucun moyen de payer. Règle :
**`accessLockApplies()` (`js/data/access.js`) est faux tant que `Native.store.soon` est vrai**, et alors `canWrite()`
vaut toujours vrai, aucune connexion n'est exigée (`accessSignInRequired`), le verrou jamais lu ne bloque pas
(`accessUnknownExpired`). Cette exception ne fait qu'**ouvrir** (jamais fermer) et disparaît d'elle-même quand le
drapeau passe à `true` (vague B). Tests : `tests/unit/access.mjs` (« accès Android : verrou allumé sans effet… ») et
`tests/test_android_compte.py`.

**Limite, côté serveur** : le serveur refuse toujours les séances d'un compte sans droit quand `paywall_on` est vrai
(déclencheur `paywall_locked`). Côté app (audit RSSI du 30/11, M2) : ces séances restent sur le téléphone, ne sont
renvoyées qu'une fois par heure (`accessServerWriteRight`, le droit venu du seul garde-fou ne compte pas), et
l'accueil affiche leur nombre sur Android même quand `canWrite()` est vrai (« N séances gardées sur ce téléphone, pas
sur le compte : l'abonnement n'est pas encore proposé sur Android »).

**ACTION BLOQUANTE DE LA VAGUE B (rien n'est appliqué au serveur aujourd'hui)** : avant d'allumer `paywall_on`, une
garde serveur doit protéger les comptes Android tant qu'ils ne peuvent rien acheter. Deux possibilités, à trancher
avec Maxence :
1. **Accès offert automatique** aux comptes qui écrivent depuis Android : migration (+ retour arrière, tests SQL)
   qui accorde un droit `gift` daté, borné à la sortie de l'achat Google Play, aux comptes vus sur Android ;
   retiré quand `verify-purchase-android` est en service. Prérequis : le serveur ne connaît pas aujourd'hui la
   plateforme d'un compte (rien ne l'envoie) ; il faut d'abord la noter (profil ou connexion).
2. **Contrôle dans l'outil d'administration** : avant l'allumage, la liste des comptes vus sur Android sans droit
   actif, avec un bouton « offrir l'accès » ; l'allumage du verrou est refusé tant que la liste n'est pas vide.
Tant que ni l'un ni l'autre n'existe : **ne pas allumer le verrou**.

## 6. Plan de publication (Google Play)

### Étape 0 : compte (Maxence)
- Compte développeur Google Play **personnel** (25 $ une fois), vérification d'identité (pièce
  d'identité, adresse), vérification d'un téléphone Android avec l'app Play Console. Un compte
  **organisation** (numéro D-U-N-S) échappe au test fermé mais demande une structure (société).
- Profil de paiement (marchand) pour vendre les abonnements ; taux Google : 15 % sur les abonnements.

### Étape 1 : app et test interne (sans attente)
- Créer l'app « MDLF Training » (`com.mdlf.training`), gratuite avec achats intégrés.
- **Clé d'envoi** : Maxence la crée (section 8) ; **Play App Signing** activé (Google garde la clé de l'app).
  Signature de release par variables d'environnement (`android/app/build.gradle`) et AAB signé par
  `android-release.yml` : **faits le 30/11**. Le tout premier AAB s'envoie à la main dans la Play Console.
- Test interne (jusqu'à 100 testeurs, disponible en quelques minutes) : Maxence et Cyril, pour essayer
  Health Connect, le repos, les achats (comptes de test de licence : achats sans être débité).

### Étape 2 : test fermé, **12 testeurs pendant 14 jours** (obligatoire pour un compte personnel)
- Exigence Google pour les comptes personnels créés après le 13 novembre 2023 : au moins **12 testeurs
  inscrits au test fermé, sans interruption pendant les 14 derniers jours**, avant de pouvoir demander
  l'accès à la production (puis questionnaire sur le test, examen de quelques jours).
- Viser **15 à 20 inscrits** : il en faut 12 inscrits **sans interruption** pendant 14 jours ; un
  testeur qui se désinscrit ne compte plus, d'où la marge. Sources : amis, salle, testeurs iPhone qui ont un Android,
  coachs partenaires. Liste par groupe Google ou liste d'adresses e-mail dans la Play Console.
- D'après des guides non officiels (à vérifier dans l'aide Play Console le moment venu) : une nouvelle
  version pendant le test ne remet pas le compteur à zéro, mettre le test en pause si. Demander aux testeurs d'**ouvrir l'app** plusieurs fois (Google regarde l'engagement) et de
  répondre au formulaire de retour.
- Calendrier : J0 test fermé ouvert, J14 demande d'accès à la production, ~J21 accès accordé.

### Étape 3 : fiche Play et déclarations
- **Fiche** : nom (30 caractères), description courte (80), description longue (4000), icône 512
  (`android/store/play-icon-512.png`), image de présentation 1024 × 500
  (`android/store/play-feature-1024x500.png`, à habiller), **au moins 2 captures** de téléphone
  (idéalement 4 à 8, en sombre et en clair), catégorie « Santé et remise en forme », e-mail de contact,
  adresse de la politique de confidentialité (page publique de `privacy.html`).
- **Classification du contenu** (questionnaire IARC), **public cible** (15 ans et plus, comme les Amis),
  **publicités** : aucune.
- **Sécurité des données** (Data safety) : grille complète en 6.1.
- **Health Connect** : formulaire de déclaration des autorisations santé dans la Play Console
  (justifier chacune des 5 autorisations, vidéo de démonstration possible), et déclaration « appli de
  santé ». Sans elle, la version est refusée.
- **Alarmes exactes** : garder `SCHEDULE_EXACT_ALARM` (minuteur de repos = fonction principale, la
  personne l'accorde dans les réglages) ou le retirer et accepter un léger retard en veille (voir 3.2).
- **Suppression du compte** : URL à donner dans la Play Console (Contenu de l'application › Sécurité des données, et
  Suppression des données) : **https://mdlf.app/suppression-compte.html** (`suppression-compte.html`, FR et EN, publiée
  par le job `deploy` de `tests.yml` avec les autres pages juridiques).

### 6.1 Grille de la fiche Sécurité des données (Data safety)

Établie le 30/11/2026 d'après ce que l'app **Android** envoie réellement (vague A : compte Google ou code e-mail, pas
d'achat, pas de notification push, pas de coffre ni de lecteur de programme), `privacy.html` et la fiche iOS
(`docs/revue/SOUMISSION.md`, section 5). Définitions de Google relues le 30/11 (aide Play Console, « Provide
information for Google Play's Data safety section ») : **collecter** = envoyer hors de l'appareil (ce qui reste sur
le téléphone ne compte pas, ni ce qui est **chiffré de bout en bout** et illisible par nous) ; **partager** = donner à
un tiers, **sauf** à un prestataire qui traite pour nous (Supabase, Resend, Anthropic), ou un transfert voulu par
l'utilisateur (son coach, ses amis du Social). Une donnée **facultative** seulement si chacun peut refuser
(le compte est facultatif : tout ce qui en dépend l'est).

**Questions générales**
- L'app collecte-t-elle ou partage-t-elle des données ? **Oui** (collecte ; aucun partage).
- Toutes les données sont-elles chiffrées en transit ? **Oui** (HTTPS partout : Supabase, fonctions Edge, pages).
- Les utilisateurs peuvent-ils demander la suppression ? **Oui** : dans l'app (Réglages › Compte › Supprimer mon
  compte) et par https://mdlf.app/suppression-compte.html.
- Examen de sécurité indépendant : non. Programme Familles : non.

**Données collectées** (partagées : **non** pour toutes ; traitées de façon éphémère : non)

| Catégorie › type (Google) | Collecté | Facultatif | Finalités | Ce que c'est |
|---|---|---|---|---|
| Infos personnelles › **Adresse e-mail** | Oui | Oui (compte) | Fonctionnement de l'app, Gestion du compte, Communications du développeur | Connexion par code ; adresse donnée par Google ; lettre d'information si la personne s'y inscrit |
| Infos personnelles › **Nom** | Oui | Oui | Gestion du compte, Fonctionnement de l'app | Nom transmis par Google (gardé par Supabase Auth, jamais affiché) ; nom de la carte professionnelle (demande coach) |
| Infos personnelles › **ID utilisateur** | Oui | Oui | Fonctionnement de l'app, Gestion du compte | Identifiant du compte, identifiant Google (`sub`), pseudo |
| Infos personnelles › **Autres infos** | Oui | Oui | Fonctionnement de l'app | Numéro de carte professionnelle et diplôme (demande du rôle coach) |
| Santé et remise en forme › **Infos sur la remise en forme** | Oui | Oui | Fonctionnement de l'app | Séances synchronisées (exercices, séries, charges, répétitions, durées, records), défis ; vues par le coach rejoint et, en partie, par les amis du Social |
| Santé et remise en forme › **Infos sur la santé** | Oui | Oui | Fonctionnement de l'app | **Seulement si l'élève coche le partage** avec son coach : pesées et mensurations saisies dans l'app ; **suivi de la diète** (« Suivi de ma diète », résumé par jour : nom du plan, type de jour, nom de chaque repas et s'il est coché, calories et macros des repas notés, objectifs du jour, eau bue et sel avec leurs objectifs ; 90 jours gardés ; `privacy.html#partage-diete`). Plans de nutrition copiés sur le compte avec l'accord de la personne. Health Connect : rien n'est envoyé (lu et écrit sur le téléphone) |
| Messages › **Autres messages dans l'appli** | Oui | Oui | Fonctionnement de l'app | Messages entre coach et élève, commentaires du Social |
| Photos et vidéos › **Photos** | Oui | Oui | Fonctionnement de l'app | Photo de profil (MDLF Pro, offerte aux coachs), sans métadonnées. Les photos de bilan sont chiffrées de bout en bout : **non collectées** (et pas encore sur Android) |
| Activité dans l'appli › **Autre contenu généré par l'utilisateur** | Oui | Oui | Fonctionnement de l'app | Programmes et exercices perso, notes de séance, avatar emoji, réactions, signalements, corrections retenues à l'import ; lignes d'un programme envoyées à l'IA (Anthropic, sous-traitant) après accord à chaque fois |
| Infos et performances de l'appli › **Journaux de plantage** | Oui | **Non** (tout utilisateur de l'app installée) | Fonctionnement de l'app | Rapport d'erreur sans donnée personnelle (type, message nettoyé, fichiers et lignes de l'app, version, plateforme), `js/data/error-report.js` |
| Infos et performances de l'appli › **Diagnostics** | Oui | Oui (compte) | Fonctionnement de l'app | Version du contenu de l'app et date de son premier lancement, envoyées avec le profil |

**Traitée de façon éphémère (à déclarer dans le formulaire, absente de la fiche publique)** : la **recherche de
pseudo** (Social) part au serveur le temps de la requête, n'est ni gardée ni notée (`search_profiles`,
`privacy.html#recherche`) : Activité dans l'appli › Historique des recherches dans l'appli, collecté, **traité de façon
éphémère : Oui**, facultatif, Fonctionnement de l'app.

**Envoyé à un tiers par une action de l'utilisateur (exception au partage)** : le **numéro de code-barres** saisi
(Nutrition › Ajouter un aliment) part directement du téléphone vers **Open Food Facts** pour trouver le produit, sans
compte ni identifiant. Exception de Google « transfert initié par l'utilisateur, qu'il s'attend à voir » : rien à
cocher en partage ; aucune donnée personnelle, et le produit trouvé reste dans les aliments perso (sur le compte avec
l'accord pour les plans, ligne Infos sur la santé).

**Non collectés** : position ; adresse, téléphone ; infos financières (vague A : rien ne s'achète sur Android, aucun
code dans l'app) ; e-mails et SMS ; audio ; fichiers ; agenda ; contacts ; applis installées ; navigation ; identifiants de l'appareil (pas de notification push sur
Android) ; données Health Connect ; poids, mensurations et sexe non partagés ; photos de progression (restent sur le
téléphone) ; sauvegarde Google (copie de l'utilisateur chez Google, sans données de santé, 1.1).

**À mettre à jour avant chaque vague**
- **Vague B (achat Google Play)** : ajouter Infos financières › **Historique des achats** (Oui, facultatif ;
  Fonctionnement de l'app, Gestion du compte) : produit, dates, jeton d'achat, et pour le parrainage prix, devise et
  pays ; plus `privacy.html` (jeton d'achat Google).
- **Vague C** : notifications (FCM) → Appareil ou autres ID › **ID de l'appareil ou autres ID** ; photo d'un
  programme envoyée à l'IA → Photos ; vidéo et vocal du bilan : chiffrés de bout en bout, non collectés ; partage
  des pas, du sommeil et du cardio avec le coach → Infos sur la santé (déjà cochée).

### Étape 4 : pré-inscription (optionnelle, avant la sortie)
- Possible une fois les conditions des comptes personnels remplies (test fermé), avec une fiche
  complète, la classification faite, un AAB dans le canal de pré-inscription et les pays choisis.
- **90 jours au plus** par pays, ensuite il faut publier. Deux campagnes au plus en même temps.
- À la sortie, les inscrits reçoivent une notification et l'app s'installe seule sur les téléphones
  compatibles (Android 6+, hors comptes d'enfants de moins de 13 ans).
- Récompense possible : un produit ponctuel gratuit dédié (pas un abonnement), par exemple un mois
  offert ou un thème ; à livrer obligatoirement (sinon suspension).
- Intérêt pour nous : en parler sur Instagram pendant les 14 jours de test, récolter des inscrits,
  sortir sur Android le même jour que la campagne.

### Étape 5 : production
- Déploiement progressif (10 %, 50 %, 100 %), surveillance d'Android vitals (plantages, ANR).
- `versionCode` incrémenté à chaque envoi (`android/app/build.gradle`).

## 7. Commandes

```bash
npm ci
npm run android:sync          # dist/ (empreinte Android) puis cap sync android
python3 scripts/brand-icons.py --android   # images Android seulement (iOS intact)
cd android && ./gradlew assembleDebug      # demande un JDK 21 et le SDK Android (ANDROID_HOME)
```

Sur la machine actuelle : JDK 21 présent (`/usr/lib/jvm/java-21-openjdk-amd64`), **pas de SDK Android**
(ni `sdkmanager`, ni `adb`). Le workflow `android.yml` compile sur GitHub (APK de débogage et rapport
de lint en artefacts). Pour compiler en local : installer les outils en ligne de commande Android
(environ 3 Go avec la plateforme 36 et Gradle), puis `sdkmanager "platforms;android-36"
"build-tools;36.0.0"`.

## 8. Signature et envoi (clé d'envoi, `android-release.yml`)

- **Lancer** : `gh workflow run android-release.yml -R Maxencedlff/Muscu` (depuis `main`), puis approuver le
  déploiement dans l'onglet Actions (environnement protégé). Garde : `tests.yml` vert pour le même commit, et
  `android.yml` aussi s'il a tourné (il ne tourne que quand Android change). `versionName` = `package.json`.
- **`versionCode` = 1000 + numéro d'exécution du workflow** (`VERSION_CODE_OFFSET`). Croissant et jamais réutilisé ;
  le décalage laisse 1 à 999 à un envoi fait à la main. Si le workflow est un jour renommé ou recréé (son numéro
  repart de 1), relever le décalage au-dessus du dernier `versionCode` envoyé : Google refuse un numéro déjà vu.
- Job de signature durci : `npm ci --ignore-scripts` (aucun script d'une dépendance ne tourne à côté de la clé),
  wrapper Gradle vérifié (`gradle/actions/wrapper-validation` et `distributionSha256Sum`), clé effacée dès la fin de
  `bundleRelease`.
  Artefact `android-aab` (30 jours), à envoyer à la main la première fois (Play Console › Tester › Tests internes).
- **Sans secrets** (ou à chaque envoi qui touche `android-release.yml` ou `android/app/build.gradle`) : clé de TEST
  jetable générée dans le job, résumé « SIGNATURE DE TEST », artefact `android-aab-SIGNATURE-DE-TEST-non-televersable`,
  paquet `com.mdlf.training.signaturetest` et bundle debuggable : Google Play le refuse.
- **Envoi automatique** à la piste interne (`-f play=true`) : coupé tant que le secret `PLAY_SERVICE_ACCOUNT_JSON`
  (compte de service de la Play Console, droit « Publier ») n'existe pas ; jamais avec la clé de test.

### Créer la clé d'envoi (Maxence, une seule fois)

Dans WSL (JDK 21 déjà installé). `keytool` demande le mot de passe sans l'afficher ; avec PKCS12, la clé a le même mot
de passe que le fichier.

```bash
mkdir -p ~/.config/mdlf/android && chmod 700 ~/.config/mdlf/android
keytool -genkeypair -v -keystore ~/.config/mdlf/android/mdlf-upload.jks -storetype PKCS12 \
  -alias upload -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Maxence de La Fouchardiere, O=MDLF Training, C=FR"
chmod 600 ~/.config/mdlf/android/mdlf-upload.jks
# Empreintes (SHA-1 pour le client OAuth Android de la clé d'envoi, section 9)
keytool -list -v -keystore ~/.config/mdlf/android/mdlf-upload.jks -alias upload | grep -E 'SHA1|SHA256'
```

**Sauvegarde** : le fichier `.jks` et son mot de passe à deux endroits hors du PC (gestionnaire de mots de passe avec
le fichier en pièce jointe, et une clé USB ou le disque externe). Perdue, la clé d'envoi se remplace par le support de
Google (Play Console › Intégrité de l'application › Demander la réinitialisation de la clé d'envoi) : c'est l'intérêt
de Play App Signing, la clé de l'app reste chez Google.

### Poser les secrets sans les afficher

Les secrets vont **obligatoirement** dans l'environnement GitHub `android-release`, jamais en secrets du dépôt (dépôt
public). L'environnement existe depuis le 30/11 : **branche `main` seulement** (politique de branche personnalisée)
et **validation de Maxencedlff** à chaque lancement ; le workflow refuse en plus la clé d'envoi hors de
`refs/heads/main`. Pour le recréer à l'identique, puis poser les secrets (`gh secret set` sans `--body` demande la
valeur sans l'écho) :

```bash
ME=$(gh api users/Maxencedlff -q .id)
printf '{"reviewers":[{"type":"User","id":%s}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' "$ME" \
  | gh api -X PUT repos/Maxencedlff/Muscu/environments/android-release --input - > /dev/null
gh api -X POST repos/Maxencedlff/Muscu/environments/android-release/deployment-branch-policies -f name=main -f type=branch > /dev/null
base64 -w0 ~/.config/mdlf/android/mdlf-upload.jks | gh secret set ANDROID_UPLOAD_KEYSTORE_BASE64 --env android-release -R Maxencedlff/Muscu
gh secret set ANDROID_UPLOAD_KEYSTORE_PASSWORD --env android-release -R Maxencedlff/Muscu   # saisie masquée
gh secret set ANDROID_UPLOAD_KEY_PASSWORD --env android-release -R Maxencedlff/Muscu        # le même mot de passe
gh secret set ANDROID_UPLOAD_KEY_ALIAS --env android-release -R Maxencedlff/Muscu --body upload
gh secret list --env android-release -R Maxencedlff/Muscu
```

## 9. Client OAuth Android (connexion Google)

Le jeton Google est demandé pour le **client Web** (celui que Supabase utilise déjà pour le site du coach) ; son `aud`
est donc déjà accepté par Supabase. Le **client Android** ne figure nulle part dans le code : Google vérifie seulement
qu'un client Android du **même projet** porte le paquet et l'empreinte SHA-1 de la clé qui a signé l'app installée.
Avec Play App Signing, l'app installée depuis Google Play est signée par **la clé de Google**, pas par la clé d'envoi.

1. **Google Cloud Console**, projet du client iOS (`374163315572-…`, `ios/App/App/Info.plist`) › Google Auth Platform
   › Clients (ou API et services › Identifiants).
2. **Client Web** : ouvrir le client de type « Application Web » (celui dont le secret est dans Supabase, Authentication
   › Sign In / Providers › Google). Copier son **ID client** dans
   `android/app/src/main/res/values/google_sign_in.xml` (`mdlf_google_server_client_id`, à la place de
   `REMPLACER_PAR_LE_CLIENT_WEB…`) et le committer : ce n'est pas un secret. Tant qu'il n'y est pas, le bouton Google
   reste masqué sur Android (code e-mail seul).
3. **Client Android n° 1 (Google Play)** : Créer un client › type **Android** › nom « MDLF Training Android (Play) »,
   paquet **`com.mdlf.training`**, SHA-1 = **clé de signature de l'application** lue dans la Play Console › Tester et
   publier › Configuration › Intégrité de l'application › Signature de l'application (disponible après le premier AAB
   envoyé).
4. **Client Android n° 2 (clé d'envoi)**, facultatif : même paquet, SHA-1 de la clé d'envoi (commande de la section
   8). Sert seulement à un AAB installé hors de Google Play (bundletool) ; le partage interne d'applications a sa
   propre clé, affichée au même endroit de la Play Console : un 3e client si on l'utilise.
5. **Supabase** › Authentication › Sign In / Providers › Google : « Client IDs » doit contenir l'ID du client Web
   (déjà là pour le site du coach) et celui du client iOS ; **rien à ajouter pour Android**. Ne pas cocher « Skip
   nonce check » (l'app envoie un nonce, comme sur iOS).
6. **Écran de consentement** (Google Auth Platform › Audience) : déjà en production pour iOS ; rien à changer.
7. Essai : un AAB du test interne installé depuis Google Play, « Continuer avec Google ». Erreur « [10] » ou
   « developer console is not set up correctly » : SHA-1 ou paquet du client Android faux.

## 10. Demande de suppression du compte par e-mail (procédure)

Page publique : https://mdlf.app/suppression-compte.html (exigée par Google Play). Elle promet : vérification par
l'adresse du compte, suppression après la réponse depuis cette adresse, confirmation sous un mois (RGPD, art. 12).

1. **Demande reçue** à contact@mdlf.app : noter la date (le délai d'un mois court à partir d'elle).
2. **Trouver le compte** : Supabase › Authentication › Users, recherche par l'adresse e-mail de la demande (ou par le
   pseudo : table `user_profiles`, puis son `id`). Compte Apple seul sans e-mail (adresse masquée d'Apple) : chercher
   l'adresse relais `…@privaterelay.appleid.com` qui a écrit, sinon demander de supprimer depuis l'iPhone.
3. **Vérifier** : écrire **à l'adresse e-mail du compte** (jamais seulement à l'adresse qui a écrit, si elle diffère)
   pour demander la confirmation. Sans réponse depuis cette adresse, rien n'est supprimé.
4. **Supprimer**, une fois la réponse reçue : comme la fonction `delete-account` (Supabase › Authentication › Users ›
   l'utilisateur › Delete user : les lignes du compte partent en cascade), puis vider le dossier `<id du compte>/`
   des compartiments Storage `coach-photos` et `profile-photos` (la suppression du compte n'efface pas les fichiers ;
   à défaut, la purge planifiée `coach-photos-purge` les retrouve). Un abonnement en cours n'est pas arrêté : le
   rappeler dans la réponse (résiliation dans la boutique).
5. **Confirmer** par e-mail à l'adresse du compte : compte supprimé, sauvegardes chiffrées effacées sous 90 jours.

