# MDLF Training en anglais

L'app s'affiche en anglais quand la première langue du téléphone est l'anglais (toute variante : en-US, en-GB…).
Pour toute autre langue, elle reste en français. Le français est la langue de référence : ses textes sont
exactement ceux d'avant le chantier, à l'octet près (vérifié par les tests unitaires et Playwright existants).

## Mécanisme (vague 1)

| Pièce | Où | Rôle |
|---|---|---|
| Langue | `js/core/i18n.js` | `LANG` (`fr` / `en`) choisie au chargement. Ordre de lecture : `window.MDLF_LOCALE` (posé par la coquille iOS, `MainViewController.localeScript`, à partir de `Locale.preferredLanguages`), puis `navigator.languages`, puis `navigator.language`. `<html lang>` suit la langue. |
| Réglage | Réglages › Apparence › Langue | Auto, Français ou English. Gardé dans `localStorage` (`mdlf_lang`), sur l'appareil seulement, comme le thème. Changer de langue recharge l'app. Ce n'est pas un nouvel écran : `features.json` ne change pas. |
| Textes | `t('clé', { variables })` | Rend du texte brut, que l'appelant échappe. Pluriels `{ one, other }` choisis par `Intl.PluralRules` (en français, 0 et 1 prennent le singulier, comme l'ancien `n > 1`). Les nombres passés en variable s'écrivent dans la langue. Si la clé manque en anglais, l'app affiche le français. |
| Dictionnaires | `js/core/lang/fr/*.js`, `js/core/lang/en/*.js` | Un fichier par domaine, mêmes clés dans les deux langues : commun, compte, accueil, reglages, seance, bilan, programmes, bibliotheque, muscles, progres, donnees, ecrans. Il y a 2 184 clés. |
| Noms d'exercices | `js/core/lang/en/exercices.js`, `exName()` (`js/data/exercise-names.js`) | 191 noms anglais au style Strong / Hevy (« Bench Press (Barbell) »). Ils ne servent qu'à l'affichage : historique, programmes, records et clés gardent les noms français. Un nom tapé par la personne s'affiche tel quel. Un nom anglais tapé dans la recherche retrouve sa fiche. |
| Nombres, dates, heures | `LOCALE` (Intl) dans `js/core/util.js` | Exemples : « 1 032,5 » / « 1,032.5 », « jeu. 9 oct. » / « Thu, Oct 9 », « 18:30 » / « 6:30 PM ». Le réglage kg / lbs ne change pas. |
| Site du coach | `coach-web/index.html` | Fixé en français (`data-lang-lock="fr"`) tant qu'il n'est pas traduit. |
| Natif iOS | `ios/App/App/{fr,en}.lproj/InfoPlist.strings`, `L(fr, en)` (`ios/App/Shared/CompanionShared.swift`) | Autorisations (caméra, micro, dictée, photos, Face ID, Santé, Musique), widget, Live Activity, montre, lecteur de code, coffre. `CFBundleLocalizations` = fr, en. |

Tests :
- `tests/unit/i18n.mjs` : clés complètes dans les deux langues, mêmes variables, pluriels, choix de la langue, chargement par index.html et sw.js.
- `tests/unit/exercise-names-en.mjs` : un nom anglais par fiche, sans doublon, recherche dans les deux langues.
- `tests/test_anglais.py` : 16 écrans sur iPhone 13 WebKit, en-US et fr-FR, sombre et clair. En anglais, le test vérifie qu'aucun texte français ne reste (lettres accentuées, « », mots témoins). Dans les deux langues, il vérifie qu'il n'y a ni défilement horizontal ni texte coupé. Il teste aussi le réglage Langue.

Inventaire : `node tools/i18n/inventaire.mjs` compte les textes français qui restent, par fichier. `--textes <fichier>` les liste. La variable `INVENTAIRE_RACINE` permet de relever une autre copie du dépôt. C'est un relevé heuristique : il écarte les identifiants, les classes, les adresses et les commentaires.

## Inventaire (au 02/12/2026, avant et après la vague 1)

Il y a **10 126 textes relevés**, répartis ainsi :
- **9 541 dans l'app (JS)** ;
- **242 textes natifs iOS** ;
- **343 côté serveur**.

Sur ce total, il faut retirer environ 740 textes de reconnaissance, qui ne s'affichent pas et ne se traduisent pas : alias de la bibliothèque, mots du moteur d'import (plan-match, import-csv). Il faut aussi retirer environ 320 textes serveur qui sont des journaux ou des alertes envoyées à Maxence. Restent donc **environ 9 000 textes affichés**.

| Partie | Textes avant | Restant en français | Traduits en vague 1 |
|---|---:|---:|---:|
| Bibliothèque, exercices, muscles (dont 958 « Comment faire » et ~365 alias de reconnaissance) | 2 051 | 1 849 | 202 (191 noms d'exercices, muscles, matériel) |
| Coach (élèves, bilans, visio, photos) | 1 494 | 1 500 | 0 |
| Nutrition, eau, courses | 995 | 980 | 15 (carte de l'accueil) |
| Import de programme (photo, PDF, dictée, CSV) | 751 | 749 | 2 |
| Séance (séries, repos, techniques) | 682 | 189 | 493 (72 %) |
| Programmes (onglet, éditeur, générateur) | 557 | 394 | 163 (le générateur reste à faire) |
| Réglages | 544 | 368 | 176 |
| Premier lancement, connexion, compte | 404 | 71 | 333 (82 %) |
| Guide | 381 | 381 | 0 |
| Social | 374 | 372 | 2 |
| Serveur (notifications push 17, Strava 5, le reste en journaux) | 343 | 343 | 0 |
| Progrès et historique | 290 | 102 | 188 (65 %) |
| Abonnement et accès | 266 | 264 | 2 (8 clés PT reprises en anglais) |
| Natif iOS | 242 | 196 | 46 (+ 9 autorisations dans InfoPlist.strings) |
| Bilan et partage | 234 | 147 | 87 (les anciens libellés de records restent, ce sont des clés) |
| Récaps | 176 | 172 | 4 |
| Défis | 157 | 142 | 15 (carte de l'accueil) |
| Accueil et navigation | 150 | 29 | 121 (81 %) |
| Divers | 35 | 36 | 0 |
| **Total** | **10 126** | **8 284** | **1 842 (18 % du relevé, ~20 % des textes affichés)** |

Le reste « restant » des parties traduites ne sort pas sur les écrans de la vague 1 : branches françaises gardées pour comparaison, textes de reconnaissance, écrans voisins (vague 2). Sur les 16 écrans de la vague 1, le test Playwright ne trouve plus aucun texte français.

Ce que le serveur envoie :
- **Erreurs RPC** : le serveur ne renvoie que des codes (environ 350 `raise exception 'code'`). C'est l'app qui les traduit, dans ses tables (`ACCESS_ERROR_TEXT`, `account-auth.js`…). Celles du compte sont traduites, celles des autres domaines suivront leurs écrans.
- **Notifications push** : leurs textes sont écrits côté serveur, dans `supabase/functions/push-send/push-policy.js`, en français et, depuis la vague 3, en anglais selon la langue du compte (section Serveur plus bas).
- **E-mail du code de connexion** : son modèle est dans le tableau de bord Supabase, hors du dépôt. Il faudra passer `data: { lang }` à `signInWithOtp` et ajouter une condition `{{ if eq .Data.lang "en" }}` dans le modèle (vague 3).
- **Alertes envoyées à Maxence** (alerte-admin, report, coach-request-alert) : elles restent en français.

## Vague 2 (02/12/2026) : écrans du pratiquant

Traduits : Nutrition (jour, repas, aliments, scan), éditeur de plan, semaine, quantités, eau, liste de courses, Défis,
Récaps (écran et image), Guide (47 sujets iPhone, 42 Android), « Comment faire » des 191 fiches
(`js/core/lang/en/howto-1.js` et `howto-2.js`, clés `howto:<nom français>`, lus par `exerciseHowTo`), générateur de
programme, abonnement (écran, codes, mentions 3.1.2, `PLATFORM_TEXTS` entièrement en anglais par `platformTextsIn`),
Social (fil, profil, réactions, commentaires, parrainage), raccourcis Siri (`Localizable.strings` et
`AppShortcuts.strings`, fr et en). Dictionnaires : `nutrition`, `diete`, `defis`, `recaps`, `guide`, `generateur`,
`abonnement`, `social` ; 4 484 clés au total, plus 191 noms et 191 fiches « Comment faire ».

Choix à connaître :
- générateur : noms de séance et de programme qu'il fabrique ENREGISTRÉS dans la langue de l'app (noms libres,
  rien n'en dépend ; les exercices restent les noms français de la bibliothèque) ;
- lettre d'information : le serveur ne garde que la version du consentement ; le texte anglais est la version `v2`
  (docs/NEWSLETTER.md), le français reste `v1` ;
- eau : en anglais, petites quantités en ml (le français garde les cl) ;
- noms d'aliments : base Ciqual en français seulement. L'Anses a publié une table anglaise (`alim_nom_eng`) en 2020,
  pas confirmée pour 2025 : à ajouter à `scripts/prepare-foods.py` si elle existe (vague 3).

Relevé cumulé après la vague 2 : 6 147 textes restent en français sur 10 126 (3 979 traduits au sens du relevé), plus
les 958 consignes « Comment faire » et les ~130 textes de `PLATFORM_TEXTS` traduits dans des tables anglaises à part,
que le relevé compte encore (la table française reste la référence) : **environ 5 070 textes traduits, ~50 % du
relevé, ~56 % des ~9 000 textes affichés**. `tests/test_anglais.py` couvre 29 écrans (13 de plus).

## Vague 3 (02/12/2026) : coach, site du coach, serveur, aliments

Traduits : écrans du coach dans l'app (Mes élèves, fiche d'un élève, codes, offre pro, affiche, progression), bilans
(élève et coach, vidéos et vocaux), photos de bilan, coffre, « Relier un ordinateur », partage avec le coach, planning,
prescriptions, plans du coach, messages, visio, mode grand écran de l'iPad ; le site du coach entier (coach-web/ :
langue du navigateur, réglage Langue Auto / Français / English avec la même clé `mdlf_lang`, langue de l'APP passée au
cadre du mode grand écran par le message de session, `coach-embed/bridge-start.js`) ; noms des 3 110 aliments Ciqual
(colonne `alim_nom_eng` du XML officiel de la même table Ciqual 2025, `scripts/prepare-foods.py`, 12e colonne de
`data/foods.json`, affichage par `foodName`, recherche dans les deux langues). Dictionnaires : `coach`, `bilans`,
`photos`, `suivi`, `site`, `sitediete`. Tests : `tests/test_anglais.py` (33 écrans), `tests/test_coach_web_anglais.py`
(15 écrans du site, en-US et fr-FR, sombre et clair, 1440 et 820 px ; texte coupé en anglais là où le français tient),
`tests/unit/food-names-en.mjs`, `tests/unit/push.mjs`, `tests/unit/account.mjs`, `tests/deno/push_langue.test.ts`,
`tests/sql/langue_test.sql`.

**Serveur (migration écrite, PAS appliquée)** : `supabase/migrations/20261203060000_langue.sql`, table
`account_langs` (une ligne par compte, 'fr' | 'en', RLS sans accès direct), RPC `account_set_lang` (authenticated,
auth.uid() seulement) et `langs_for_push` (service_role) ; retour arrière `supabase/rollback/20261203060000_langue_down.sql`
(−41 dans `ORDRE.md`). L'app envoie sa langue au compte (`js/data/account-lang.js`), et la met aussi dans les
métadonnées du compte (`updateUser({ data: { lang } })`) pour le modèle d'e-mail. `push-send` rend chaque notification
dans la langue du destinataire (français si la fonction manque). Modèles d'e-mail bilingues : `supabase/templates/`
(`magic_link.html`, `confirmation.html`, `email_change.html`, `{{ if eq (printf "%v" .Data.lang) "en" }}`).
À faire à la main, dans l'ordre : 1) migration dans l'éditeur SQL ; 2) `supabase functions deploy push-send` ;
3) tableau de bord › Authentication › Emails › Templates : garder une copie des modèles actuels, poser les trois
modèles et leurs objets bilingues ; 4) essai : un code demandé app en anglais, puis en français. Limite : le tout
premier e-mail d'un compte existant qui n'a pas encore ouvert l'app à jour part en français.

**Consentements versionnés** : la lettre d'information a une version anglaise distincte (`v2`) ; l'accord Santé des
bilans aussi depuis la vague 4 (version 2, décision de Maxence, docs/BILANS.md).

Relevé cumulé après la vague 3, site du coach compris (11 506 textes relevés au départ : app 9 541, site 1 380, iOS
242, serveur 343) : 4 747 restent au relevé, dont environ 740 textes de reconnaissance, 320 journaux du serveur, les
958 consignes « Comment faire » et ~130 textes de `PLATFORM_TEXTS` traduits dans des tables anglaises à part.
**Environ 7 850 textes traduits, ~68 % du relevé, ~75 % des textes affichés.** Reste surtout : import de programme
(photo, PDF, dictée, CSV : ~750), le reste de la Bibliothèque et des fiches d'exercice, des écrans secondaires
(Strava, Santé, mensurations), les pages juridiques et la fiche App Store.

## Vague 4 (02/12/2026) : pages juridiques et fiche App Store

- **Pages juridiques** (privacy, cgu, cgv, mentions-legales, suppression-compte) : la partie anglaise de chaque page
  (après le français, ancre `#en`, `<div lang="en">`) est maintenant une traduction complète, section par section, du
  français de main (durées RGPD, SIRET, prix) ; le français fait foi, ce que dit la page. Même page, aucun script :
  rien ne change dans la publication (job `deploy`, `build-web-public.mjs`). Chaque ancre `X` du français a son
  pendant `X-en`. App en anglais : `LEGAL_URLS` = `LEGAL_URLS_EN` (`js/data/legal-links.js`, `#en` ou `#X-en`) ;
  `check-legal-online.mjs` vérifie les ancres des deux langues. `tests/unit/juridique.mjs` (`legalParity`) compare
  les deux langues : sections, ancres, structure, chiffres, e-mails, liens.
- **Fiche App Store** : `store/FICHE_APP_STORE_EN.md` (en-US), longueurs vérifiées par `tests/unit/store-fiche.mjs`
  (fiche française comprise). Note d'examen : une seule pour toutes les langues, déjà en anglais (docs/REVUE_APPLE.md).
- Libellés de l'app cités dans les pages anglaises : ceux des dictionnaires anglais ; quelques écrans pas encore
  traduits (import IA, accord des bilans) sont cités en français avec leur traduction entre parenthèses.

## Vague 4 (02/12/2026) : import, Bibliothèque, écrans restants — état final

Traduits : import de programme (texte, photo, scan, PDF, aide de l'IA, « Vérifier l'import », corrections retenues)
et import CSV Strong / Hevy ; le moteur comprend aussi un programme écrit en anglais (« 3 sets of 10 », « to failure »,
« AMRAP », « no rest », « rest 3-5 min », « 3 rounds of 12 » ; corpus `tests/fixtures/plans/55-anglais-libre.json`,
score français inchangé) ; reste de la Bibliothèque (alias anglais seuls en anglais, `exAliasesShown`), vidéos et vue
agrandie du personnage, mini-visites du tutoriel (titres = libellés anglais des écrans), diagnostic du son,
notifications, Santé, Strava, export CSV, montre (refaite après main), messages du son natif ; balayage de tous les
fichiers ; accord Santé des bilans en version anglaise distincte (version 2, `20261203070000_accord_sante_anglais.sql`).
Dictionnaires de la vague : `import`, `divers`, `restes`, `restes2` (`siterestes` vide : rien à ajouter au site).

**Mesure finale** : `tests/test_anglais_tout.py` ouvre CHAQUE route du routeur et des écrans (80 routes) téléphone en
anglais : **0 écran avec du français**. `tests/test_anglais.py` (33 parcours, sombre et clair) et
`tests/test_coach_web_anglais.py` (17 écrans du site) : verts. Le relevé `tools/i18n/inventaire.mjs` garde 4 166
morceaux, tous voulus : textes français de référence doublés par une table anglaise (« Comment faire » 958,
`PLATFORM_TEXTS` 129, programmes intégrés), mots de reconnaissance (alias de la bibliothèque, moteur d'import, import
CSV, bibliothèque de l'IA), valeurs enregistrées affichées traduites, journaux et alertes du serveur, erreurs natives
rendues au JS sous forme de codes, fragments d'attributs HTML.

**Reste en français, voulu** :
- les données des personnes (noms d'exercices, de séances, de plans, d'aliments tapés ; messages, notes, pseudos) ;
- les valeurs enregistrées par défaut (« Séance », « Plan de nutrition », « Séance libre »…), affichées traduites ;
- le texte français de référence des consentements (lettre d'information v1, accord Santé v1) ;
- les journaux internes et alertes à Maxence (serveur, son natif), le signalement envoyé à la modération ;
- la description du manifeste du site du coach (un manifeste n'a qu'une langue) ;
- la dictée d'un programme : masquée en anglais (le module natif ne reconnaît que le français ; une build qui lui
  passe la langue l'ouvrirait) ;
- la bibliothèque envoyée à l'IA de l'import : 137 fiches sur 191 sans leur nom anglais dans les alias (à ajouter
  dans `tools/plan-import-ia/bibliotheque.mjs` si les imports anglais par l'IA se trompent).

## Plan des vagues suivantes

1. **Vague 2, écrans du pratiquant** (faite, voir plus haut) :
   - Nutrition (écran, éditeur de plan, aliments, eau, courses) ;
   - Défis, Récaps et image du récap ;
   - Guide (`js/data/guide.js`) ;
   - « Comment faire » des exercices (`exercise-howto.js`, 958 textes) ;
   - générateur de programme ;
   - Abonnement (paywall, `PLATFORM_TEXTS` en anglais, mentions 3.1.2 : à relire avec la fiche App Store anglaise) ;
   - Social ;
   - mensurations et coffre à photos ;
   - Siri (`StartSessionIntent.swift` : catalogue de chaînes `.xcstrings`, à faire avec Xcode).
2. **Vague 3, coach et serveur** (faite, voir plus haut) :
   - écrans du coach dans l'app (élèves, bilans, visio, photos, prescriptions) ;
   - site du coach (retirer `data-lang-lock`) ;
   - notifications push dans la langue de l'appareil (langue envoyée avec le jeton) ;
   - e-mail du code de connexion en anglais ;
   - import de programme : messages, et reconnaissance des en-têtes anglais (déjà en partie en alias).
3. **Vague 4** (faite, voir plus haut). Reste avant la sortie en anglais :
   - relecture par un anglophone (app, pages juridiques, fiche App Store) ;
   - captures App Store en en-US (`store/captures_store.py` avec l'app en anglais) ;
   - panel de pratiquants américains.

Chaque vague : inventaire avant et après (`tools/i18n/inventaire.mjs`), écrans ajoutés à `tests/test_anglais.py`.

## Serveur (vague 3) : langue du compte, notifications push, e-mail du code

Le serveur ne devine pas la langue : c'est l'app qui la lui dit, à chaque lancement connecté et à chaque connexion
(`js/data/account-lang.js`, une fois par compte et par langue ; changer de langue dans Réglages recharge l'app, donc
renvoie). Deux endroits, parce que deux lecteurs :

| Lecteur | Où la langue est lue | Posée par |
|---|---|---|
| Notifications push (`push-send`) | `public.account_langs` (une ligne par compte, `fr` ou `en`, `fr` par défaut et sans ligne), lue par `langs_for_push(ids)` (clé serveur seulement) | `account_set_lang(p_lang)` (le compte connecté, pour lui seul) |
| E-mail du code (Supabase Auth) | `{{ .Data.lang }}` = `user_metadata.lang` du compte | compte neuf : `signInWithOtp({ options: { data: { lang } } })` ; ensuite `sb.auth.updateUser({ data: { lang } })` |

- Table à part, pas une colonne de `user_profiles` : y créer une ligne pour poser la langue ferait croire à l'app
  qu'un profil (pseudo) existe déjà. Migration `supabase/migrations/20261203060000_langue.sql`, retour arrière
  `supabase/rollback/20261203060000_langue_down.sql`, tests `tests/sql/langue_test.sql` et
  `tests/sql/langue_rollback_test.sh`.
- Pourquoi `updateUser` en plus de `options.data` : Supabase Auth n'écrit `options.data` qu'à la CRÉATION du compte
  (code source de supabase/auth, `magic_link.go` : un compte déjà confirmé passe directement à l'envoi). Pour un
  compte existant, le modèle lit les métadonnées déjà posées. Le premier e-mail d'un compte existant qui n'a jamais
  ouvert l'app à jour part donc en français ; les suivants dans sa langue.
- Notifications : tous les types de `PUSH_KINDS` ont leur version anglaise (`PUSH_KINDS_EN`, même contenu permis :
  pseudo, nom de la séance, durée, emoji, nombre d'élèves). Français à l'octet près sinon. Le push VoIP de la visio
  n'a pas de texte (l'écran d'appel d'iOS montre le pseudo) : rien à traduire.
- Serveur pas à jour : `account_set_lang` absent (PGRST202) est ignoré sans rien afficher ; `langs_for_push` absent :
  français pour tous, comme avant.

### Poser les modèles d'e-mail (à la main, tableau de bord de Supabase)

Modèles bilingues dans `supabase/templates/` : `magic_link.html` (compte existant : connexion et nouvelle connexion
avant suppression), `confirmation.html` (compte neuf : premier code), `email_change.html` (ajout d'une adresse à un
compte Apple ou Google). Chacun commence par `{{ if eq (printf "%v" .Data.lang) "en" }}` : anglais si la langue vaut
`en`, français sinon (langue absente, compte d'avant). `printf "%v"` plutôt que `eq .Data.lang "en"` : une
métadonnée absente ou d'un autre type ne fait jamais échouer le rendu (l'e-mail ne partirait pas).
`config.toml` n'est PAS modifié : il ne versionne que les fonctions, et un `supabase config push` avec une section
`[auth]` partielle écraserait les autres réglages d'authentification.

1. Appliquer d'abord la migration (éditeur SQL), puis publier `push-send` (`supabase functions deploy push-send`).
   Ordre indifférent pour l'app : chaque pièce absente est ignorée.
   Exception, l'accord Santé des bilans : `20261203070000_accord_sante_anglais.sql` AVANT l'OTA qui envoie la
   version 2 en anglais (sinon l'élève en anglais reçoit `invalid_version` et ne peut plus envoyer ses bilans ; l'app ne
   se rabat jamais sur la version 1, ce serait un accord au texte français).
2. Tableau de bord › Authentication › Emails › Templates. Avant de toucher : copier les modèles actuels (objet et
   corps) dans un fichier de côté, pour pouvoir revenir. Si le français d'aujourd'hui doit rester à l'identique,
   recoller son corps dans la branche `{{ else }}` à la place du nôtre.
3. « Magic Link » : objet
   `{{ if eq (printf "%v" .Data.lang) "en" }}Your MDLF Training sign-in code{{ else }}Ton code de connexion MDLF Training{{ end }}`,
   corps = contenu de `supabase/templates/magic_link.html`. Le code (`{{ .Token }}`) doit y rester.
4. « Confirm signup » : même objet, corps = `supabase/templates/confirmation.html`.
5. « Change Email Address » : objet
   `{{ if eq (printf "%v" .Data.lang) "en" }}Confirm your email address{{ else }}Confirme ton adresse e-mail{{ end }}`,
   corps = `supabase/templates/email_change.html`.
6. Vérifier : se connecter par e-mail avec l'app en anglais (Réglages › Langue › English), se déconnecter, redemander
   un code : objet et corps en anglais. Même essai en français. Un compte neuf créé avec l'app en anglais : premier
   code en anglais.

Retour arrière : recoller les modèles copiés à l'étape 2, puis `20261203060000_langue_down.sql` si besoin. Les
métadonnées `lang` des comptes peuvent rester (rien ne les lit plus).

## Publication

Ordre conseillé : 1) migrations `20261203060000_langue.sql` puis `20261203070000_accord_sante_anglais.sql` (éditeur
SQL ; la seconde AVANT toute OTA anglaise, sinon un élève en anglais ne peut plus envoyer ses bilans) ;
2) `supabase functions deploy push-send` ; 3) modèles d'e-mail de Supabase Auth (`supabase/templates/`) ;
4) pages juridiques sur mdlf.app (push sur main, job `deploy`) avant l'OTA ; 5) OTA du JS ou nouvelle build ;
6) fiche en-US dans App Store Connect (`store/FICHE_APP_STORE_EN.md`), à la main.


- **JS** : peut partir en mise à jour à chaud. Une langue n'est pas une fonction : `features.json` ne change pas, et `scripts/check-features-ota.mjs` l'accepte (« Aucune fonction nouvelle », vérifié après le rebase sur main du 02/12).
- **Natif** : il faut une nouvelle build pour InfoPlist.strings, `CFBundleLocalizations`, la langue d'iOS passée à la page (`MDLF_LOCALE`), le widget, la Live Activity, la montre, le lecteur et le coffre. Avec l'ancienne build, l'app suit `navigator.language` de la vue web. Une app déclarée en français seul peut y répondre « fr » : l'anglais n'est alors garanti que par le réglage Langue › English.
