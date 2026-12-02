# Pages juridiques de MDLF Training

Préparées le 31/10/2026 (branche `nuit-legal`), sur la base du payant (tarifs du 30/10). Statut de
l'éditeur : **Maxence de La Fouchardière, entrepreneur individuel (EI), micro-entreprise**, SIREN
104 499 660, 34 rue du Plateau, 78210 Saint-Cyr-l'École, franchise en base de TVA. Contact public :
contact@mdlf.app (adresse déjà utilisée dans le dépôt). **Brouillons à faire relire** (par un juriste
avant la mise en ligne payante si possible) : rien n'est publié tant que la branche n'est pas fusionnée.

## Les pages
Pages statiques à la racine du dépôt, une seule feuille de style (`legal.css`, clair et sombre, noir pur),
**aucun script** (la CSP de mdlf.app n'autorise que le script de `web-public/index.html`). Chacune a le
texte français puis sa traduction anglaise complète (`#en`, chaque ancre `X` devenant `X-en`, parité vérifiée par
`tests/unit/juridique.mjs`), le français prévaut ; l'app en anglais ouvre la partie anglaise (docs/ANGLAIS.md, vague 4). Publiées sur mdlf.app par le job
`deploy` de `.github/workflows/tests.yml` (copie dans `web-public/`).

| Page | Contenu |
|---|---|
| `mentions-legales.html` | Éditeur EI (nom, adresse, SIREN, SIRET, RNE, TVA, téléphone, directeur de publication), hébergeurs (Cloudflare pour les sites depuis le 25/11/2026, docs/HEBERGEMENT.md ; Vercel pour le téléchargement des mises à jour ; Supabase, Resend, GitHub pour les sauvegardes chiffrées), vendeur des abonnements (Apple Distribution International), médiateur, signalement, propriété, santé. LCEN art. 1-1 ; mention « EI » (art. L526-22 du Code de commerce). |
| `cgu.html` | Conditions d'utilisation : complètent le **contrat de licence standard d'Apple (EULA)**, lié en tête. Compte, Social et coach (15 ans), règles de la communauté, contenus, suspension motivée, santé, disponibilité, responsabilité, modification (préavis de 30 jours), droit applicable. |
| `cgv.html` | Conditions de vente des abonnements : vente par Apple (mandataire ; commerçant officiel ADI), ce que donne l'abonnement, **grille des prix** (identique à `docs/PAYANT_V1.md`, vérifiée par `tests/unit/juridique.mjs`), offre élève, essai de 3 mois avec moyen de paiement, renouvellement et changement de formule, **rétractation chez Apple** (14 jours, souscription initiale), **résiliation par Apple**, **politique de remboursement** (`#remboursement`, tout passe par reportaproblem.apple.com), codes, réclamation, **médiation** (`#mediation`), droit applicable. |
| `privacy.html` | Mise à jour : mentions de l'éditeur professionnel (plus « particulier non professionnel »), responsable du traitement et droits, liens vers les trois pages, section **Lettre d'information** (`#newsletter`, FR et EN), courriel de connexion qui ne sert plus « jamais » mais « jamais à de la publicité ». |

## Liens depuis l'app
Une seule liste d'adresses : `js/data/legal-links.js` (`LEGAL_URLS`).
- **Réglages › Informations légales** : Confidentialité, Conditions d'utilisation, Conditions de vente,
  Mentions légales (ouvertes dans Safari).
- **Écran d'abonnement** (règle 3.1.2) : « Conditions d'utilisation » (cgu.html, qui renvoie à l'EULA
  d'Apple), « Conditions de vente » (nouveau), « Confidentialité ».
- **Compte › Lettre d'information** : lien Confidentialité vers `privacy.html#newsletter`.
- Les builds déjà installées ouvrent encore `privacy.html#mentions` : l'ancre est gardée.

## Emplacements à compléter avant la mise en ligne
Marqués en jaune dans les pages (`<span class="a-completer">`). `tests/unit/juridique.mjs` vérifie que
chacun est listé ici.

**Ne pas fusionner `nuit-legal` dans `main` tant que ces emplacements ne sont pas remplis.** Garde
automatique en plus : le job `deploy` lance `node scripts/check-legal-pages.mjs privacy.html
mentions-legales.html cgu.html cgv.html` **avant** de copier les pages ; s'il reste un emplacement
(`class="a-completer"`, « À COMPLÉTER », « À VÉRIFIER », « TO COMPLETE », « TO CHECK »), le job échoue et
rien n'est publié sur mdlf.app une fois l'app sortie (voir « TestFlight ou sortie » plus bas) (ni ces pages, ni le reste de `web-public/`). À lancer à la main avant la
fusion pour voir ce qui manque.

**Mise à jour à chaud et TestFlight** : l'app ouvre ces pages (écran d'abonnement : lien vers les
conditions exigé par la règle 3.1.2 d'Apple), mais ni `ota.yml` ni `ios.yml` ne les publient. Les deux
lancent donc, avant toute publication (OTA) ou signature (mode testflight), la même garde des
emplacements puis `node scripts/check-legal-online.mjs` : chaque adresse de `LEGAL_URLS`
(`js/data/legal-links.js`) doit répondre en ligne (2xx) avec ses ancres (`#newsletter`,
`#remboursement`). Tant que le job `deploy` n'a pas mis les pages sur mdlf.app (emplacements, panne
Vercel), aucune OTA ni build ne part vers une page 404. Ordre après la fusion : job `deploy` vert, puis
OTA ou build. État au 31/10/2026 : `mentions-legales.html`, `cgu.html`, `cgv.html` en 404 et
`privacy.html` en ligne sans `#newsletter`, donc garde rouge (attendu).

**TestFlight ou sortie (03/11/2026).** Tant que l'app n'est que sur TestFlight, verrou éteint, les
gardes signalent les emplacements restants sans bloquer : les testeurs ne paient rien, et les pages
se mettent à jour par OTA. Elles redeviennent bloquantes :
- `ios.yml` : build lancée avec `sortie=true`, celle qu'on soumet à l'App Store ;
- `ota.yml` et le job `deploy` de `tests.yml` : variable du dépôt `MDLF_SORTIE` à `true`.

Avant de soumettre ou d'allumer le verrou : `gh variable set MDLF_SORTIE -R Maxencedlff/Muscu -b true`,
puis la build avec `-f testflight=true -f sortie=true`.

**Remplis le 02/12/2026 (1.0 sans paiement).** La 1.0 sort sans abonnement, pour passer l'examen d'Apple
tôt ; le paiement viendra en 1.1. Le contrôle trouve 0 emplacement :
- **SIRET** 104 499 660 00025 et **code APE** 6201Z (FR et EN) ; **immatriculation** : entrepreneur
  individuel immatriculé au RNE, aucun numéro RCS.
- **Cloudflare** (hébergeur, LCEN art. 6) : l'adresse déjà publiée (101 Townsend St, San Francisco) et le
  téléphone que Cloudflare, Inc. déclare à la SEC (+1 888 993 5273, couverture de ses rapports 10-K/10-Q).
- **Médiateur** : aucune vente dans la 1.0, donc pas encore de médiateur (l'obligation de l'art. L612-1 vise
  les litiges de consommation nés d'un contrat de vente ou de service). Mentions légales, CGU et CGV le
  disent et annoncent sa désignation avant l'ouverture des abonnements ; la réclamation reste à
  contact@mdlf.app.
- **CGU** : en vigueur le 2 décembre 2026 (date certaine plutôt qu'un événement futur : elles s'appliquent
  déjà aux comptes existants, TestFlight compris).
- **CGV** : gardées dans la build et en ligne (liens de l'app, garde `check-legal-online.mjs` sur
  `#remboursement`), marquées « pas encore en vigueur : les abonnements ne sont pas proposés dans cette
  version », sans date d'entrée en vigueur.

**À l'ouverture des abonnements : adhérer à la CM2C (48 € pour 3 ans), puis renseigner le médiateur et dater
les CGV.** (Coordonnées du médiateur dans `cgv.html` article 11 FR et 6 EN, `mentions-legales.html`
« Médiation » FR et EN, et la phrase du médiateur dans `cgu.html` articles 10 et 6 EN.)

## Choix faits (les plus sûrs et les plus simples)
- **EULA** : on garde le **contrat standard d'Apple** (pas de contrat personnalisé dans App Store Connect),
  complété par nos CGU. Dans App Store Connect, laisser « Contrat de licence standard » et mettre dans la
  description de l'app les liens des Conditions d'utilisation (EULA d'Apple ou cgu.html) et de la
  Confidentialité (voir `docs/REVUE_APPLE.md`).
- **Rétractation et remboursement** : décrits comme ce qu'Apple applique (Conditions générales des services
  multimédias d'Apple, mise à jour du 14/09/2026), avec renvoi vers ces conditions qui priment ; aucun
  engagement de remboursement direct, impossible techniquement.
- **Prix** : grille France TTC, TVA collectée par Apple ; « TVA non applicable, art. 293 B du CGI » pour
  les factures propres de l'éditeur.
- **Tutoiement** comme dans tout le reste de l'app et de `privacy.html`.
- **Pas de plateforme européenne RLL** (fermée le 20/07/2025).

## À faire hors du code (Maxence)
- Statut de **commerçant (trader) au titre du DSA** dans App Store Connect (Business › statut de
  commerçant) : adresse, téléphone et e-mail affichés sur la fiche de l'App Store dans l'UE ; les mêmes
  que dans les mentions légales.
- Adhésion au médiateur (`docs/MEDIATEUR.md`), à l'ouverture des abonnements (1.1).
- Remplir les emplacements (tableau ci-dessus), relire les quatre pages, vérifier
  `node scripts/check-legal-pages.mjs privacy.html mentions-legales.html cgu.html cgv.html`, puis fusion et
  publication (le job `deploy` les met en ligne avec le site).

## Micro-entreprise et contrats des coachs (03/11/2026)
- `docs/juridique/MICRO_ENTREPRISE_APPS.md` : la micro-entreprise couvre la vente d'abonnements, mais
  l'activité déclarée est à modifier (édition d'applications), avec RCS, taux de 21,2 % et numéro de TVA
  intracommunautaire. Sources officielles en fin de note.
- `docs/juridique/contrats/` : trois projets à faire relire, pour les coachs partenaires :
  `A_CESSION_DROITS_VIDEOS_ET_IMAGE.md` (vidéos d'exercices), `B_INFLUENCE_COMMERCIALE.md` (publications
  Instagram, loi du 9 juin 2023), `C_APPORT_AFFAIRES_COMMISSION.md` (code et commission). Les choix à faire
  sont listés à la fin de chacun.
