# Revue d'Apple : note d'examen, compte de démo, captures des abonnements

Préparé le 31/10/2026 (branche `nuit-legal`) pour la première build payante. **Rien n'est envoyé ni créé
dans App Store Connect** : tout ce qui suit est à faire par Maxence. Règles lues le 31/10/2026 sur
https://developer.apple.com/app-store/review/guidelines/ , relues le 12/11/2026 (version « Last Updated:
October 16, 2026 ») pour l'audit du 12/11 : voir la section 6.

## 1. Ce que l'examen va regarder

| Règle | Exigence (texte d'Apple) | Où c'est dans l'app |
|---|---|---|
| 2.1(a) | « include demo account info (and turn on your back-end service!) if your app includes a login » ; aucun texte provisoire | Compte de démo (section 3) ; **les emplacements « À COMPLÉTER » des pages juridiques doivent être remplis avant l'envoi** (docs/JURIDIQUE.md). |
| 2.3.1(a) | « All new features, functionality, and product changes must be described with specificity in the Notes for Review section of App Store Connect » | Note d'examen (section 2) : chaque fonction de la build, photos de bilan comprises. Règle des mises à jour à chaud : section 6.2. |
| 2.5.2 | « nor may they download, install, or execute code which introduces or changes features or functionality of the app » | Mises à jour à chaud réservées aux corrections et aux contenus (IOS.md, docs/BUILD.md) : section 6.2. |
| 2.5.19 | « Don't include any hidden, dormant, or undocumented features in your app » | Aucune fonction cachée : les interrupteurs du serveur (`app_config`) sont des réglages d'exploitation décrits dans la note d'examen. Section 6.2. |
| 3.1.1 | « Apps may not use their own mechanisms to unlock content or functionality, such as license keys… » | **Fait le 12/11** : « J'ai un code » (code cadeau maison) n'existe plus dans l'app iOS, seul « J'ai un code d'offre Apple » reste. Section 6.1. |
| 5.1.1(ii) | « Ensure your purpose strings clearly and completely describe your use of the data » | Textes Appareil photo et Photothèque réécrits le 12/11 (envoi possible au coach). Section 6.4. |
| 5.1.3(ii) | « may not store personal health information in iCloud » | Poids, mensurations, repas cochés et sexe retirés de la copie iCloud clé-valeur le 12/11. Section 6.3. |
| 3.1.2(a) | Abonnement d'au moins 7 jours, « ongoing value », sur tous les appareils | Mensuel ou annuel ; séances synchronisées par le compte ; verrou ALLUMÉ dans la build d'examen (décision de Maxence, docs/PAYANT_V1.md). |
| 3.1.2(c) | Dire clairement ce que l'on obtient pour le prix ; exigences du Schedule 2 | Écran d'abonnement : ce que donne l'abonnement, prix et période en gros, essai en ligne secondaire, renouvellement automatique, résiliation 24 h avant, liens **Conditions d'utilisation**, **Conditions de vente**, **Confidentialité**. Captures : section 4. |
| 5.1.1(v) | « If your app supports account creation, you must also offer account deletion within the app. » ; utilisation sans compte quand c'est possible | Sans compte : programmes, bibliothèque, historique, progrès, export. Compte exigé seulement pour enregistrer une séance une fois l'abonnement en place. Suppression : Réglages › Compte › Supprimer mon compte (révocation de « Se connecter avec Apple » comprise). |

## 2. Note pour l'équipe d'examen (App Review Information › Notes), prête à coller
Remplacer les valeurs entre crochets. **Ne jamais mettre de vrai mot de passe dans le dépôt** : le compte
de démo se tape directement dans App Store Connect.

Limite d'App Store Connect : 4000 caractères ; la note fait moins (vérifié par `tests/unit/juridique.mjs`, marge laissée pour l'adresse, le mot de passe et le numéro). Le détail de chaque fonction est dans sa doc (docs/IMPORT_IA.md, docs/VISIO.md, docs/BILANS_MEDIA.md, docs/NUTRITION_V1.md, docs/COACH_WEB.md).

> MDLF Training is a strength-training log. No account needed for programs, library, history, progress and export.
>
> Subscriptions (3.1.2): paywall ON; recording a workout opens it (also Settings › Subscription). Personal plans (monthly, yearly, 3-month trial). Coach plans (10 to 100 students, 2-month trial) only for coaches we verified (French professional card); the demo account is one, so all ten products show. Each plan shows price, period, trial, renewal, cancellation, Terms of Use (Apple EULA + ours), Terms of Sale, Privacy Policy. Sandbox works; "Restore purchases" on the same screen.
>
> Account (5.1.1(v)): needed only to record workouts once subscribed (subscription tied to the account; our server verifies Apple's signed transactions), on another device, and for coaching. Apple first, then Google or an email code; no password. Settings › Account › Delete my account (also revokes Sign in with Apple).
>
> Demo account (verified coach, Google): [ADRESSE DU COMPTE GOOGLE DE DÉMO] / [MOT DE PASSE DU COMPTE GOOGLE DE DÉMO]. Your own Apple ID shows the personal plans.
>
> Coach plans: students who join with the coach's code are covered by the coach's In-App Purchase, within the tier, never charged; if it ends, 7 days, then they may subscribe.
>
> Codes: only Apple offer codes ("J'ai un code d'offre Apple"). No license keys.
>
> Check-in photos ("Photos de bilan"): a student (18+, stated) sends their coach 1 to 3 vault photos (Face ID), one by one, if the coach allows it; encrypted on the iPhone for that coach only; removable anytime.
>
> Check-in video and voice (new): in a check-in, "Ajouter une vidéo" (60 s) and "Ajouter un vocal" (2 min); nothing leaves before "Joindre au bilan". Re-encoded without metadata, encrypted on the iPhone for the coach only, 18+, removable anytime; the coach plays them in the app (Face ID) or on coach.mdlf.app. Nothing saved to Photos. Server switch, like photos.
>
> Program import: Programs › Add a program › "Importer un programme": paste, file, photos, scan or dictation, read on device (pdf.js, Vision, on-device Speech), then "Vérifier l'import". AI help (5.1.2(i)): "Lire avec l'aide de l'IA"; nothing is sent before a tap and a sheet naming Anthropic (Claude) and listing the lines, every time; usernames and health lines removed; never the account. Photos need a second prompt (sent as is), never stored; new: several photos (up to 10) under one prompt, sent one by one. 20 readings a day. Test: paste "Lundi\nDéveloppé couché 4x8\nZorglub 3x12".
>
> Shopping list (new): Nutrition › Liste de courses, computed on device from the diet plan; nothing sent.
>
> New program for a student (new, iPad coach mode and coach.mdlf.app): student's page › "+ Nouveau programme pour <student>".
>
> Video calls (new; 1.2, 2.5.4, 2.5.14, 5.1.1): "Appel vidéo" in Social › My coach and on a student's page (also coach.mdlf.app). Only coach and followed student, never if blocked, not under Communication Limits. WebRTC, end-to-end encrypted; Cloudflare TURN relay if needed, cannot decrypt. Not recorded; metadata kept 30 days; 90 min max. Rings 45 s (new: also with the app closed, CallKit via PushKit VoIP, 2.5.4: one push per real incoming call from the linked coach or student, always shown in CallKit; it holds only the call ID and username; not in Phone recents; off in China); or scheduled by the coach, accepted by the student, local reminders. "En appel" banner with duration; mute, camera, switch, hang up; "Plus" › Report (last 50 messages, handled within 24 h) and Block. Camera and microphone texts name calls and check-ins. When the app is closed, the call rings through CallKit (VoIP push, "voip" background mode only; Settings › "Sonner quand l'app est fermée" can turn it off). The "audio" background mode has been removed in this build (guideline 2.5.4). Test: demo coach on coach.mdlf.app or a 2nd device, a demo student, "Appel vidéo".
>
> Contact: Maxence de La Fouchardière, contact@mdlf.app, [NUMÉRO DE TÉLÉPHONE].

## 3. Comptes de démo : code fixe par adresse (01/12/2026, branche `soumission`)

Remplace l'ancien compte Google de démo. Les trous de l'ancien plan : Google demande souvent une vérification (téléphone,
« Est-ce bien vous ? ») quand un inconnu se connecte depuis Cupertino, ce qui bloque l'examen ; un mot de passe Google
partagé ouvre aussi Gmail, Drive et tout le reste ; le code par e-mail arrive dans une boîte que l'examinateur ne lit pas.

**Fonctionnement.** L'examinateur choisit « Continuer avec un e-mail », tape l'adresse de démo, puis le code fixe. Le
code normal de Supabase est d'abord essayé ; refusé, et seulement pour une adresse `@mdlf.app`, l'app appelle la
fonction `review-signin` (js/data/account.js, `reviewSignIn`). La fonction calcule l'empreinte HMAC-SHA-256 du code
(secret `REVIEW_CODE_PEPPER`), la base la compare (`public.review_signin_check`, migration 20261203020000), puis la
fonction relit l'adresse du compte (`auth.admin.getUserById`) et génère un lien magique pour elle (aucun e-mail envoyé)
que l'app ouvre (`verifyOtp` par `token_hash`). CORS limité à `capacitor://localhost`, `https://localhost` et
`https://muscu-eta.vercel.app`.

- **Deux comptes**, à adresse non devinable (`revue-<8 caractères>@mdlf.app` et `coach-revue-<8 caractères>@mdlf.app`,
  suffixe aléatoire rangé dans `~/.config/mdlf/revue_apple`, jamais dans le dépôt) : l'élève « nina.fit », sans rôle coach, liée au coach de démo, séances, programme
  envoyé, messages, bilans) et le coach « coach.revue » (coach validé, nécessaire pour montrer le mode coach : élèves,
  bilans, visio ; ses seuls élèves sont nina.fit et deux élèves fictifs @example.com). Aucun lien avec le compte
  maxencedlf ni avec un vrai élève. Script : `~/.local/share/mdlf/demo/creer_compte_revue.py` (à blanc par défaut).
- **Codes** : 6 chiffres tirés au hasard, dans `~/.config/mdlf/revue_apple` (600), jamais dans le dépôt ; seule
  l'empreinte va en base, et sans le secret de la fonction la base seule ne permet pas de retrouver le code.
- **Garde-fous** : interrupteur `app_config.review_login_on` (livré éteint) ; 10 codes faux par heure et par adresse,
  révocation automatique au 30e en 24 h ; même réponse pour une adresse inconnue et un code faux ; journal
  `private.review_access_log` (issue et heure, ni code ni IP, 180 jours ; refus off, revoked et rate_limited notés une
  fois par 5 minutes et par issue). Révocation (`private.review_revoke`, `creer_compte_revue.py --revoquer`) : accès
  marqué, sessions supprimées (jetons de rafraîchissement compris), identités autres que l'e-mail retirées. La révocation
  automatique fait de même et écrit l'alerte `ReviewAccessRevoked`, envoyée par e-mail par `alerte-admin`.
- **Compte verrouillé** (audit RSSI du 01/12/2026) : déclencheurs qui refusent d'y relier une identité Apple ou Google et
  d'en changer l'adresse (`updateUser`) ; le coach de démo ne crée aucune invitation et ne dépasse jamais 3 élèves.
- **Mise à jour à chaud** : le changement de l'app ne crée ni écran ni action (`node scripts/check-features-ota.mjs` :
  « Aucune fonction nouvelle »), il peut partir en OTA ; il sera de toute façon dans la build de soumission.
- Tests : `tests/sql/revue_apple_test.sql`, `tests/sql/revue_apple_rollback_test.sh`, `tests/deno/review_signin.test.ts`,
  `tests/test_compte.py` (`t_code_revue`).

## 4. Captures de revue des 10 abonnements
Champ « Capture d'écran pour la revue » de chaque abonnement (aujourd'hui `MISSING_METADATA`). Apple :
« A screenshot of the In-App Purchase that clearly shows the item or service being offered… Upload a
screenshot that meets any of the screenshot specifications your app supports. » (aide d'App Store Connect,
lue le 31/10/2026).

- Fichiers : `docs/revue/sombre/` (**à envoyer**, l'app est en noir pur) et `docs/revue/clair/` (contrôle),
  PNG **1320 × 2868** (iPhone 6,9 pouces, taille déjà acceptée pour la fiche de l'app), un par produit,
  nommés `NN-<identifiant du produit>.png`, dans l'ordre des niveaux du groupe.
- Ce sont les **écrans réels de l'app** (écran d'abonnement, verrou allumé, compte coach validé), la
  formule concernée au centre, avec son prix France, l'essai et les mentions 3.1.2. StoreKit et le serveur
  sont simulés aux prix France du 30/10 (aucun achat réel).
- Refaire les images : `PPL_URL=http://127.0.0.1:8843/ flock /tmp/ppl-e2e.lock python3 store/captures_revue.py sombre`
  (puis `clair`), serveur local lancé à la racine du dépôt.
- Si App Store Connect refuse la taille (cela arrive selon les forums des développeurs), une image
  640 × 920 a été signalée comme acceptée : réduire et recadrer depuis ces fichiers.

| Produit | Fichier |
|---|---|
| `com.mdlf.training.pro.monthly` | `01-com.mdlf.training.pro.monthly.png` |
| `com.mdlf.training.pro.yearly` | `02-com.mdlf.training.pro.yearly.png` |
| `com.mdlf.training.coach10.monthly` | `03-com.mdlf.training.coach10.monthly.png` |
| `com.mdlf.training.coach10.yearly` | `04-com.mdlf.training.coach10.yearly.png` |
| `com.mdlf.training.coach20.monthly` | `05-com.mdlf.training.coach20.monthly.png` |
| `com.mdlf.training.coach20.yearly` | `06-com.mdlf.training.coach20.yearly.png` |
| `com.mdlf.training.coach30.monthly` | `07-com.mdlf.training.coach30.monthly.png` |
| `com.mdlf.training.coach30.yearly` | `08-com.mdlf.training.coach30.yearly.png` |
| `com.mdlf.training.coachmax.monthly` | `09-com.mdlf.training.coachmax.monthly.png` |
| `com.mdlf.training.coachmax.yearly` | `10-com.mdlf.training.coachmax.yearly.png` |

Note de revue de chaque abonnement coach (champ « Review Notes » du produit), à coller :
> Coach plans are only offered in the app to accounts whose coach role was verified (qualified sports instructors). The demo account in the app's review information is a verified coach. A coach plan includes the coach's own full access and following up to 10 / 25 / 50 / 100 students.

## 5. Risques et choix à trancher avant l'envoi
0. **Chine continentale (règle 5.0, CallKit), ACTION OBLIGATOIRE de Maxence avant toute soumission d'une build avec la
   visio qui sonne app fermée** : App Store Connect › Tarifs et disponibilité › retirer « Chine continentale ». Voir 6.10.
1. **Codes cadeaux maison (règle 3.1.1)** : **tranché le 12/11 (option (b) dans l'app iOS)**, voir 6.1. Reste
   à décider par Maxence : garder la saisie des codes maison dans le navigateur, ou la retirer aussi (6.1, « Ce
   qui reste à décider »). **Android : retirée le 30/11/2026** (règle Paiements de Google Play, docs/ANDROID.md 1.2).
2. **Lien des conditions** : l'app ouvre `cgu.html`, qui renvoie en tête au contrat de licence standard
   d'Apple. Mettre aussi dans la **description de l'App Store** (FR et EN), comme Apple le demande pour
   le contrat standard :
   - FR : « Conditions d'utilisation (contrat de licence standard d'Apple) : https://www.apple.com/legal/internet-services/itunes/dev/stdeula/ · Conditions de vente : https://mdlf.app/cgv.html · Confidentialité : https://mdlf.app/privacy.html »
   - EN : « Terms of Use (Apple standard EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/ · Terms of Sale: https://mdlf.app/cgv.html · Privacy Policy: https://mdlf.app/privacy.html »
   Garder « Contrat de licence standard d'Apple » dans App Store Connect (pas de contrat personnalisé).
3. **Pages en ligne avant l'envoi** : les liens de l'écran d'abonnement mènent à mdlf.app ; les pages doivent
   être publiées (fusion, puis job `deploy`) et **sans emplacement « À COMPLÉTER »** (règle 2.1(a)).
4. **Statut de commerçant (DSA)** déclaré dans App Store Connect, cohérent avec les mentions légales.
5. **Lien TestFlight public** : jamais une fois le verrou allumé (docs/PAYANT_V1.md, « Sandbox accepté »).
6. **Confidentialité de l'app (étiquettes) et manifeste** : la lettre d'information fait servir l'adresse
   e-mail au marketing du développeur. Dans App Store Connect › Confidentialité de l'app › Adresse e-mail,
   cocher **« Publicité ou marketing du développeur »** (Developer's Advertising or Marketing) en plus de
   « Fonctionnalité de l'app », liée à l'identité, sans suivi. Le manifeste `PrivacyInfo.xcprivacy` le
   déclare déjà sur cette branche (`NSPrivacyCollectedDataTypePurposeDeveloperAdvertising`) ; il part avec
   la build d'examen (docs/NEWSLETTER.md, « Confidentialité chez Apple »).

## 6. Décisions de l'audit du 12/11/2026 (branche `audit-apple`)

Rapport : `docs/audits/audit-2026-11-12.md`, constats M3, M4, M5, m9, m10. Chaque règle est citée dans le texte
officiel relu le 12/11/2026 (https://developer.apple.com/app-store/review/guidelines/ , « Last Updated: October
16, 2026 »). Correction de citation : « hidden, dormant, or undocumented features » est la règle **2.5.19**, pas
2.3.1(a) comme l'écrivait l'audit ; 2.3.1(a) demande de décrire chaque fonction nouvelle dans la note d'examen.

### 6.1 Codes cadeaux (règle 3.1.1, constat M4)

Texte : « If you want to unlock features or functionality within your app, […] you must use in-app purchase. Apps
may not use their own mechanisms to unlock content or functionality, such as license keys, augmented reality
markers, QR codes […] ». Et 3.1.3(b) : « Apps that operate across multiple platforms may allow users to access
content, subscriptions, or features they have acquired in your app on other platforms or your web site […]
provided those items are also available as in-app purchases within the app ».

- **App iOS** : « J'ai un code » (champ du code cadeau MDLF, `redeem_gift_code`) n'est plus affiché, et l'action
  `pay-code` ne fait rien (`giftCodeInApp(Native.platform)`, js/data/access.js ; js/features/paywall-ui.js).
  Seul « J'ai un code d'offre Apple » reste (fenêtre d'Apple, codes d'offre d'abonnement d'App Store Connect,
  jusqu'à 1 an gratuit). Toute coquille iOS est concernée, même une ancienne sans StoreKit : rien ne s'y achète,
  mais un déblocage maison y serait le même mécanisme. La note sous les boutons et le guide (sujet « Gérer son
  abonnement », réservé à l'iPhone) ne parlent plus du code MDLF.
- **Navigateur et Android** : le champ reste (Android : à revoir avec les règles de paiement de Google Play
  avant la sortie Android, docs/ANDROID.md).
- **Accès lié au compte** : un code utilisé hors de l'app iOS donne un droit enregistré sur le compte ; l'app iOS
  le lit comme tout autre droit (3.1.3(b)). L'app iOS ne dit pas où saisir un code maison (pas d'incitation à
  sortir de l'achat intégré).
- **Partenaires et testeurs** : accès offert côté serveur (`private.grant`, sans saisie dans l'app), ou codes
  d'offre d'Apple.
- Tests : `tests/unit/access.mjs` (« code cadeau maison jamais saisi dans l'app iOS »), `tests/test_payant.py`
  (`t_achat` : parcours du code sur la coquille Android, absence du champ sur iOS, accès à vie lu sur iOS ;
  `t_achats_bloques`).

Ce qui reste à décider (Maxence) : l'**accès à vie** offert par code n'est vendu nulle part, ni en achat intégré
ni ailleurs ; 3.1.3(b) parle d'éléments « also available as in-app purchases ». Lecture prudente : un accès à vie
offert hors d'Apple reste acceptable comme cadeau du développeur au compte, mais un examinateur pourrait le
contester. Option sûre : n'offrir que des durées (jours) et des codes d'offre d'Apple.

### 6.2 Mises à jour à chaud et fonctions nouvelles (règles 2.5.2, 2.3.1(a), 2.5.19, constat M3)

Textes : 2.5.2 « Apps should be self-contained in their bundles, and may not […] download, install, or execute
code which introduces or changes features or functionality of the app » ; 2.3.1(a) « All new features,
functionality, and product changes must be described with specificity in the Notes for Review section of App
Store Connect (generic descriptions will be rejected) and accessible for review » ; 2.5.19 « Don't include any
hidden, dormant, or undocumented features in your app; your app's functionality should be clear to end users and
App Review ».

**Règle du projet (IOS.md, « Règle Apple », et docs/BUILD.md, « Mises à jour à chaud ou build ») :**
une mise à jour à chaud ne transporte que des **corrections** (bug, texte, mise en page, accessibilité, vitesse)
et des **contenus** (exercices, aliments, textes juridiques) d'une fonction déjà présente dans la dernière build
examinée par Apple. **Toute fonction nouvelle, ou tout changement de ce que fait une fonction, part dans une build
soumise** (TestFlight externe : revue bêta ; App Store : examen), décrite dans « What to Test » ou la note
d'examen.

Recensement du 12/11 : dernière build approuvée = **build 67** (TestFlight externe, revue bêta, construite depuis
`main` 2a0998d le 10/11 ; aucune version n'est encore passée par l'examen de l'App Store). Mises à jour à chaud
publiées depuis (runtime de la build 67) :

| Mise à jour | Commit | Contenu | Nature |
|---|---|---|---|
| 2026.11.10-aa8da2c (10/11) | 2f28660, aa8da2c | Nutrition rouvre sur aujourd'hui, « Revenir à aujourd'hui », toast « Ajouté à hier » | Correction (repas enregistré sur la veille) |
| même | 2f28660 | Aliment du plan : « Changer la quantité » et « Retirer pour aujourd'hui » (journal `removed`, « Remettre ») | **Fonction nouvelle** (action absente de la build 67) |
| 2026.11.12-b811616 (12/11) | b811616 | Sons : tous en lecture `.playback`, comme avant la build 67 | Correction |
| 2026.11.12-f50f417 (12/11) | 9e87d03 | RIR : noter la dernière série d'un exercice sous sa carte repliée | **Changement de fonction** (le RIR existait, son point d'entrée change) |

Avant la build 67, les fonctions envoyées par mise à jour à chaud (lot 2 du 30/10 : disques, échauffement, RIR ;
vague 2 du 08/11 : photos de bilan, Social V2) sont toutes dans le paquet web embarqué de la build 67 : elles ont
donc été vues par la revue bêta de cette build, mais la note « What to Test » ne les décrivait pas forcément.
À faire à la prochaine soumission (build 68) : décrire dans « What to Test » et dans la note d'examen les deux
lignes « fonction nouvelle » ci-dessus et les photos de bilan (paragraphe ajouté à la note, section 2).

**Interrupteurs du serveur** (`app_config.coach_photos_on`, `paywall_on`, `min_build`) : réglages
d'exploitation (incident, abus, maintenance), décrits dans la note d'examen, allumés dans la build examinée.
Ils ne servent jamais à montrer à Apple une app différente de celle des utilisateurs (docs/PHOTOS_BILAN.md,
« Éteindre la fonction »).

**Garde appliquée le 27/11/2026** (branche `import-build`), dans sa forme simple : `features.json` à la racine
déclare chaque écran (`SCREENS.set`) et les actions des fonctions nouvelles ; `store/derniere-build.json` liste les
fonctions de la dernière build examinée ; `scripts/check-features-ota.mjs`, lancé par `ota.yml` (étape « Aucune
fonction nouvelle »), refuse de publier une fonction absente de ce fichier ; `tests/unit/features.mjs` fait échouer
les tests quand un écran n'est pas déclaré ou qu'une action déclarée n'existe plus. À l'approbation d'une build, y
recopier ses identifiants. Pas encore fait : la copie de `features.json` dans la build par `ios.yml`.
Description d'origine : un fichier `features.json` versionné à la racine, liste des fonctions visibles (identifiant
stable, par exemple `nutrition.plan-item-remove`, `session.rir-last-set`, `coach.photos-bilan`). `ios.yml`
copie ce fichier dans la build (`dist/features.json`, donc dans l'empreinte `runtime` via
`scripts/runtime-version.mjs`) et l'attache à l'artefact TestFlight. `ota.yml` (ou `scripts/ota-bundle.py`)
refuse de publier si le `features.json` de `main` contient une fonction absente de celui de la dernière build
approuvée (lu dans l'artefact de la build, ou dans un fichier `store/derniere-build.json` mis à jour à
l'approbation) ; un test unitaire oblige à ajouter une entrée quand une nouvelle action `data-action` ou un
nouvel écran apparaît (même principe que le test qui oblige à classer toute clé de `data`). Limite : la garde
ne voit que ce qui est déclaré ; la relecture du motif reste nécessaire.

### 6.3 Copie iCloud sans donnée de santé (règle 5.1.3(ii), constat m10)

Texte : « Apps must not write false or inaccurate data into HealthKit or any other medical research or health
management apps, and may not store personal health information in iCloud ».

Les données de Santé (HealthKit) n'entraient déjà jamais dans `data` (`storableBodyKg`, js/data/measures.js).
Restaient les saisies manuelles, copiées en clair dans le stockage clé-valeur iCloud de l'app
(`NSUbiquitousKeyValueStore`, CloudBackupPlugin.swift). **Choix : les retirer de la copie iCloud** (`cloudCopy`,
js/platform/native.js), plutôt que les chiffrer avec la clé du coffre :

- Retirées : `bodyWeightKg`, `bodyWeightLog`, `bodyMeasures`, `dietLog` (repas cochés), `strengthSex`, et le
  poids noté avec chaque séance (`history[].bodyKg`). Toutes sont déjà dans `SYNC_LOCAL_ONLY` (jamais sur le
  serveur) ; un test unitaire le vérifie.
- Gardées sur l'iPhone : stockage de l'app, fichier `ppl_v2.json` des Documents (complet, dans la sauvegarde de
  l'iPhone que l'utilisateur règle et peut chiffrer), export.
- Pourquoi pas le chiffrement : la clé du coffre ne s'ouvre qu'après Face ID (`evaluatePolicy`) ; l'écrire à
  chaque enregistrement demanderait Face ID ou une seconde clé sans protection, et la reprise au premier
  lancement d'un nouvel iPhone dépendrait de l'arrivée du trousseau iCloud. Plus de code, plus de cas d'échec,
  pour une donnée qui a déjà deux autres copies.
- Prix : sur un nouvel iPhone restauré **seulement** depuis la copie iCloud de l'app (sans sauvegarde de
  l'iPhone ni export), les pesées, mensurations et repas cochés ne reviennent pas ; les séances, programmes et
  réglages, si. Dit dans privacy.html et dans le guide (« Copie iCloud »).
- Migration : aucune action. La première écriture qui suit la mise à jour remplace la copie iCloud par la copie
  filtrée (l'empreinte du texte filtré diffère de celle retenue). Une copie iCloud plus ancienne qui contient
  encore ces clés les rend à la reprise (c'est la donnée de la personne) ; une copie reprise sur un iPhone sans
  séance garde les pesées et mesures déjà saisies sur cet iPhone (`withDevicePrivate`).
- Tests : `tests/unit/run.mjs` (« native : copie iCloud sans poids, mensurations… », « migration », « reprise »,
  « clés retirées d'iCloud = SYNC_LOCAL_ONLY »).

### 6.4 Textes d'autorisation Appareil photo et Photothèque (règle 5.1.1(ii), constat m9)

Texte : « Ensure your purpose strings clearly and completely describe your use of the data ». Les deux textes
disaient que la photo « reste sur ton iPhone », alors qu'une photo du coffre peut partir chez le coach (photos
de bilan). Nouveaux textes (ios/App/App/Info.plist) :

- `NSCameraUsageDescription` : « MDLF Training utilise l'appareil photo pour scanner le code-barres d'un
  aliment, pour ta photo de profil et pour tes photos de progression. Elles sont gardées chiffrées dans ton coffre sur ton iPhone ;
  seules celles que tu choisis d'envoyer à ton coach comme photos de bilan partent, chiffrées pour lui seul. »
- `NSPhotoLibraryUsageDescription` : « MDLF Training ouvre ta photothèque pour choisir ta photo de profil,
  visible de tes amis et de ton coach, ou une photo de progression. Une photo de progression est gardée chiffrée dans ton coffre sur ton iPhone ; elle ne part que si tu choisis de
  l'envoyer à ton coach comme photo de bilan, chiffrée pour lui seul. »

Info.plist fait partie de l'empreinte `runtime` : ce changement demande une **nouvelle build** (commit à part,
à fusionner avec la build 68 ; fusionné seul dans `main`, il couperait les mises à jour à chaud de la build 67).
Test : `tests/unit/body-measures.mjs`.

### 6.5 Sauvegardes de la base dans la politique de confidentialité (constat M5)

Règle 5.1.1(i) : la politique doit « Explain its data retention/deletion policies ». RGPD art. 13.1.e et 13.2.a.
privacy.html (FR et EN, mise à jour du 12/11) annonce maintenant : sauvegardes chiffrées de la base (AES-256),
gardées **90 jours** chez GitHub (Microsoft, États-Unis, Data Privacy Framework) et en copies chiffrées sur le
poste de l'éditeur (30 dernières, environ un mois) ; après « Supprimer mon compte », les données restent dans ces
copies jusqu'à leur expiration, sans être consultées ni restaurées pour elles-mêmes. GitHub est ajouté aux
hébergeurs. Tests : `tests/unit/juridique.mjs`, `tests/test_juridique.py` (`t_confidentialite`).


### 6.6 Défis par mise à jour à chaud (décision du 24/11/2026)

Fonction nouvelle (docs/DEFIS.md : section Défis de l'accueil, fiche, rappel local, écran Défis des récaps).
**Décision : l'envoi par mise à jour à chaud est accepté**, par exception à la règle du projet de la section 6.2.
Raisons :
- l'app est en **TestFlight** (pas encore sur l'App Store) : les testeurs reçoivent la fonction comme une bêta ;
- l'objet de l'app ne change pas : un carnet d'entraînement qui note des répétitions. Le contrat du programme
  développeur (Apple Developer Program License Agreement, 3.3.1(B)) permet le code interprété téléchargé tant
  qu'il ne change pas l'objet principal de l'app tel qu'il a été présenté ; c'est le cas ici ;
- rien de natif ne change : les rappels utilisent le module de notifications locales déjà dans la build
  (`@capacitor/local-notifications`, celui de la fin du repos), l'autorisation n'est demandée qu'au moment où la
  personne allume le rappel.

À faire à la prochaine build soumise : décrire les défis dans « What to Test » et dans la note d'examen (section 2),
pour que la fonction ne reste pas « non documentée » (règle 2.5.19).

### 6.7 Import d'un programme : une build, pas de mise à jour à chaud (audit du 27/11/2026, B1)

Fonction nouvelle (docs/IMPORT_PROGRAMME.md) : deux écrans, le bouton d'« Ajouter un programme » changé, une entrée
sur la fiche d'un élève, les corrections retenues copiées sur le compte, deux modules natifs (Vision, Speech) et
deux autorisations. **Tout part dans la build construite depuis `import-build`**, Coller et PDF compris ; pas
d'exception comme celle des défis (6.6) : la garde `features.json` (6.2) refuse l'envoi à chaud. Paragraphe de la note
d'examen : section 2, « Importing a program ».

« What to Test » (TestFlight, prêt à coller) :

> Nouveau : importer un programme. Programme › Ajouter un programme › « Importer un programme » (et, pour un coach, sur la fiche d'un élève).
> 1. Colle un programme écrit (message, tableau, texte d'un PDF), ou choisis un fichier PDF, texte ou une image.
> 2. Photo : photographie une feuille, même écrite à la main. Scanner une feuille : cadre la page avec l'appareil photo, plusieurs pages possibles (« Page N sur M », Annuler).
> 3. Dicter : l'app demande l'exercice, puis les séries et les reps, une question à la fois (« J'ai fini » pour terminer). La dictée marche sans Internet ; elle n'apparaît pas si l'appareil ne sait pas reconnaître la voix hors ligne.
> 4. Vérifier l'import : chaque ligne d'origine au-dessus de ce que l'app a compris ; corrige un exercice, des séries ou retire une ligne, puis Enregistrer. Un programme trop long est signalé (« Programme incomplet »).
> 5. Tes corrections sont retenues pour le prochain import : Réglages › Programmes › Corrections retenues pour les voir et les oublier.
> 6. Aide de l'IA (avec un compte) : quand l'app hésite, « Lire avec l'aide de l'IA » en haut de Vérifier l'import. Rien ne part avant ton accord ; la feuille montre les lignes envoyées à Anthropic (Claude), sans les pseudos ni les lignes qui parlent de santé. Après une photo, « Envoyer la photo pour une meilleure lecture » est proposé en premier, avec un second accord. Annuler pendant la lecture, ou 30 s sans réponse : le résultat de l'app reste. Ce qui vient d'une photo est toujours « à vérifier ». 20 lectures par jour.
> À nous dire : ce qui a été mal lu (envoie la photo ou le texte), et sur quel iPhone ou iPad.

### 6.9 Vidéo et vocal d'un bilan : une build (30/11/2026, branche `bilans-media`)

Fonction nouvelle avec un module natif (`MdlfCheckinMedia`, ios/App/App/CheckinMediaPlugin.swift) et trois textes
d'accès changés (micro, appareil photo, photothèque) : **build** obligatoire, jamais à chaud. Déclarée dans
`features.json` (`bilan.video-vocal`), à ajouter à `store/derniere-build.json` à l'approbation. Note d'examen :
paragraphe « Video and voice message in a check-in » (section 2). App Privacy : **Audio Data** et **Photos or Videos**
(docs/revue/SOUMISSION.md, section 5). Interrupteur `app_config.checkin_media_on` **éteint à l'installation** (production sur le
plan gratuit de Supabase) : l'allumer après le passage au plan Pro et **avant** de soumettre la build qui décrit la
fonction (règle 2.5.19 : examinée allumée), sinon retirer le paragraphe de la note d'examen. Contrat : docs/BILANS_MEDIA.md.

### 6.8 Import aidé par l'IA : envoi à un tiers, accord à chaque fois (27/11/2026, branche `import-ia`)

Fonction nouvelle (docs/IMPORT_IA.md), donc dans une **build**, jamais à chaud : action `pimp-ai` déclarée dans
`features.json` (`programme.import-aide-ia`), à ajouter à `store/derniere-build.json` à l'approbation.

- **Règle 5.1.2(i)**, mise à jour d'Apple du 13/11/2025 : une app doit dire clairement où partent les données
  personnelles, « y compris vers une IA tierce », et obtenir une **permission explicite avant**. Des refus sont
  signalés sur les forums d'Apple quand seule la politique de confidentialité le dit. D'où une feuille d'accord à
  **chaque** envoi (texte comme photo), qui nomme Anthropic (Claude), dit ce qui part et ce qui est gardé ; la photo
  demande un second accord. Sans compte : rien n'est proposé à l'envoi (« Connecte-toi »).
- **App Privacy** : voir docs/revue/SOUMISSION.md, section 5 (« Import aidé par l'IA »).
- **Note d'examen** : paragraphe « AI help » ajouté à « Importing a program » (section 2).

### 6.9 Visio coach ↔ élève : une build, pas de mise à jour à chaud (01/12/2026, branche `visio`)

Fonction nouvelle (docs/VISIO.md), donc dans une **build** : actions `visio-call` (et la planification) déclarées dans
`features.json` (`coach.visio-appel`, `coach.visio-planifiee`), à ajouter à `store/derniere-build.json` à l'approbation.
La build change aussi le natif : `MediaCaptureGate` (caméra et micro de la vue web réservés à la page de l'app), textes
`NSCameraUsageDescription` et `NSMicrophoneUsageDescription`, et à l'origine le mode de fond `audio` (retiré le 07/12/2026 après
le refus 2.5.4 : il ne reste que le mode `voip`, section 6.10).

- **1.2** (contenu entre utilisateurs) : seulement un coach et son élève lié, jamais au hasard ; Signaler et Bloquer
  depuis l'appel ; contact publié (contact@mdlf.app).
- **2.5.14** : bandeau « En appel » et durée affichés tout l'appel ; iOS ajoute son point vert.
- **2.5.4** : le mode de fond `audio` a été refusé à l'examen et **retiré le 07/12/2026** ; seul reste le mode `voip`
  (sonnerie app fermée par CallKit). Sans `audio`, le micro peut se couper quand l'écran se verrouille ou que l'app
  passe en arrière-plan ; un appel lancé qui sonne encore est raccroché aussitôt (docs/VISIO.md).
- **5.1.1** : textes caméra et micro qui nomment l'appel vidéo ; un refus est respecté (« Caméra ou micro refusés »).
- **App Privacy** : rien de nouveau de « collecté » au sens d'Apple (le flux n'est pas conservé au-delà du temps réel ;
  les métadonnées d'appel servent seulement au fonctionnement, liées au compte déjà déclaré). Voir docs/VISIO.md,
  « App Store ».
- **Note d'examen** : paragraphe « Video calls » (section 2).

### 6.10 La visio sonne app fermée : PushKit VoIP et CallKit, une build (01/12/2026, branche `visio-callkit`)

**Action obligatoire de Maxence AVANT la soumission** : retirer la **Chine continentale** des pays de vente (App Store
Connect › l'app › Tarifs et disponibilité › Disponibilité › décocher « Chine continentale »). CallKit y est interdit
(règle 5.0 d'Apple, demande du MIIT) : une app qui l'utilise et reste en vente en Chine est refusée. L'app coupe aussi
CallKit d'elle-même dans le magasin chinois (`Storefront.countryCode == "CHN"`, VisioCallPlugin.swift), mais cela ne
dispense pas du retrait.

Fonction nouvelle (docs/VISIO.md, 5 ter), donc dans une **build** : `coach.visio-sonnerie-appli-fermee` déclarée dans
`features.json`, à ajouter à `store/derniere-build.json` à l'approbation. Natif : `VisioCallPlugin.swift` (PushKit,
CallKit), mode de fond `voip`, icône `CallKitIcon`.

Paragraphe pour l'examen (déjà fondu dans « Video calls », section 2 ; version longue si l'examen pose la question) :

> PushKit VoIP is used only for real-time incoming video calls between a coach and a student they are linked with (no
> other use: no marketing, no data sync, no keep-alive). The server sends one VoIP push when a call starts ringing (and
> one to dismiss it when it is answered, declined or cancelled); every VoIP push is reported to CallKit immediately, as
> required since iOS 13. The payload holds only the call identifier and the caller's username. The VoIP token is stored
> with the account only while video calls are available to that user (linked coach or student, not under Communication
> Limits), removed on sign-out and account deletion. Calls are not added to the Phone app's recents
> (includesCallsInRecents = false). CallKit is disabled for the China storefront and the app is not offered there.

- **2.5.4** (modes de fond) : `voip` sert seulement à recevoir l'appel qui sonne ; chaque push VoIP montre l'écran de
  CallKit (aucun push VoIP pour autre chose : ni notification, ni synchronisation, ni maintien en vie).
- **5.1.1** : le jeton VoIP n'est inscrit que si la visio est permise à ce compte, il est décrit dans privacy.html et
  retiré à la déconnexion et à la suppression du compte ; le push ne porte que l'id de l'appel et le pseudo ; rien dans
  l'historique de Téléphone.
- **5.0** (Chine) : voir l'action obligatoire ci-dessus.
- **App Privacy** : rien de nouveau à cocher (le jeton est un identifiant technique de l'appareil lié au compte, servant
  au fonctionnement, comme le jeton des notifications déjà déclaré).

