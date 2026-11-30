# Import d'un programme aidé par l'IA

Décision de Maxence (27/11/2026) : l'import utilise **d'abord le moteur gratuit, sur le téléphone**
(docs/IMPORT_PROGRAMME.md). Claude ne vient **qu'en renfort** : quand le moteur hésite, ou si le coach touche « Lire
avec l'aide de l'IA ». Les crédits viennent du forfait de Maxence (200 $ par mois) ; un espace de travail « MDLF
Training » de la Console Anthropic, avec sa propre limite de dépense, porte la clé.

Objectif : **le moins de crédits possible, au plus près de 100 % de lignes justes.**

## Le circuit

1. **Le moteur lit** (planParse). `planAiAdvice` (js/data/plan-ai.js) décide :
   - rien n'est proposé si tout est sûr (simple lien neutre « Lire avec l'aide de l'IA » en bas de l'écran) ;
   - bouton plein, en haut, si le moteur hésite : au moins une ligne « pas comprise », ou deux douteuses, ou une sur
     cinq (lignes « à vérifier », et lignes non reprises qui portent un nombre ET un mot d'exercice de la
     bibliothèque, `planAiExerciseWord` : un exercice peut-être manqué, « Burpees x 20 ») ;
   - **mode lines** : seulement les lignes douteuses, chacune avec le titre de sa séance, la ligne d'avant et
     d'après si elles portent un mot d'exercice (40 au plus) ; **mode plan** : tout le texte quand plus de la moitié
     est douteuse ; **mode image** : la photo, seulement sur choix et second accord ;
   - **jamais la santé** (`planAiHealth`) : une ligne qui parle de poids, taille, tour de…, IMC, tension, douleur,
     blessure, maladie, traitement, grossesse ou règles ne part pas, ni comme ligne, ni comme voisine, ni en mode plan
     (elle y part vide, les numéros de ligne restent) ; « poids du corps », « weighted », « medicine ball » restent des
     mots de salle. Test : « Poids 82 kg » ne part pas (`tests/unit/plan-import-ai.mjs`).
2. **Accord à chaque envoi** (règle 5.1.2(i) d'Apple, docs/REVUE_APPLE.md 6.8) : feuille qui nomme Anthropic (Claude),
   dit ce qui part et ce qui est gardé, et **montre les lignes envoyées** (liste dépliable « Voir les lignes
   envoyées », `planAiSentLines`). Masqués avant l'envoi (`planAiNames`, `planAiRedact`) : le pseudo de l'élève, le
   pseudo du compte et le nom d'affiche du coach, entiers et mot à mot. La feuille dit vrai : « Le pseudo de l'élève
   et le tien sont retirés, et les lignes qui parlent de santé ne partent pas ; évite d'y laisser un nom ou une
   information de santé. » Quand l'import vient d'une photo (prise, choisie ou fichier image), **« Envoyer la photo
   pour une meilleure lecture » est le choix en tête** (style preferred), le texte en second ; la photo demande un
   second accord : « La photo part telle quelle à Anthropic pour être lue : rien n'y est masqué, ni nom ni
   information de santé. MDLF Training ne la garde pas ; Anthropic l'efface sous 30 jours. » Elle n'est pas
   redemandée : le module natif rend une copie réduite (JPEG, 1 600 px, `keepImage`) gardée en mémoire le temps de
   l'import. **Plusieurs photos** (build 185 : une copie par page, 10 au plus ; au-delà, numérisation longue, le
   texte seul) : « Envoyer les N photos pour une meilleure lecture », **un seul second accord pour le lot**, qui dit
   combien partent (« Les N photos partent telles quelles à Anthropic pour être lues, une par une : … Chacune compte
   pour une lecture avec l'IA du jour. … ») ; le serveur ne lit qu'une image par demande (contrat inchangé), l'app
   envoie donc les photos **une par une**, chacune compte pour une lecture du quota ; « Lecture avec l'aide de
   l'IA… photo 2 sur 4 » avec Annuler ; résultats fusionnés dans l'ordre des pages (`planAiPhotoBatch`,
   `planAiPhotosDraft`, `planAiMergePages` : une page sans titre de séance continue la séance d'avant). Arrêt en
   route (quota du jour, pause, délai, Annuler) : les photos déjà lues restent, les autres pages gardent la lecture
   du moteur, et c'est dit (« 2 photos sur 4 lues avec l'aide de l'IA (…). Les autres pages gardent la lecture du
   moteur. ») ; rien de lu : comme une photo seule, message et lecture du moteur intacte. Module d'avant la build
   185 : une seule image a sa copie, plusieurs pages : le texte seul. Le coach qui importe pour un élève est
   responsable de ce qu'il envoie (privacy.html).
3. **La fonction serveur `plan-import-ai`** (supabase/functions/plan-import-ai) :
   - `index.ts` : vrai appelant (jeton relu, 401 sinon), vrai magasin (SQL), client du SDK officiel
     `@anthropic-ai/sdk` 1.8.0, clé `ANTHROPIC_API_KEY` (Deno.env), adresse et journal du SDK fixés dans le code ;
   - `core.ts` : le déroulé (taille, validation, cache, réservation, appel, règlement), testé sans réseau ;
   - `plan-ai-policy.js` : entrée, consigne, schéma, contrôle des nombres, brouillon, coût (logique pure) ;
   - `library.js` : les 191 fiches de la bibliothèque, générées par `node tools/plan-import-ia/bibliotheque.mjs`
     (un test unitaire refuse une copie périmée).
4. **Le résultat** revient dans le même écran « Vérifier » (`planAiApplyLines`, `planAiAdopt`), mêmes niveaux
   (sûr, à vérifier, pas compris) ; « Lu avec l'aide de l'IA » sous une ligne relue. **Tout ce qui vient d'une photo
   est au plus « à vérifier »** (« Lu sur la photo par l'IA : vérifie ») : le serveur contrôle les nombres sur la
   ligne que le modèle a lui-même transcrite, ce contrôle ne prouve donc rien. Le message de fin compte les lignes
   vraiment changées (mode lines et plan, `planAiChanged`) ; pour une photo, il dit le nombre d'exercices lus, tous
   à vérifier. À l'enregistrement, chaque
   exercice choisi par l'IA et gardé par le coach entre dans le **dictionnaire appris** (`planAiLearnable`) : le
   moteur gratuit le refait seul la fois suivante.

Hors ligne, sans compte, quota du jour (le nombre vient de la réponse du serveur, `limit`, lu dans la base), plafond
du mois, fonction absente ou en panne, **30 s sans réponse** ou **Annuler** (bouton sous « Lecture avec l'aide de
l'IA… ») : un message clair (rien pour Annuler), et le résultat du moteur reste. Une réponse arrivée après est ignorée.

## Justesse : ce que le serveur refuse

- **L'exercice est un numéro de fiche** (`exercise_id`) de la bibliothèque ou null. Un numéro plutôt qu'une
  énumération des 191 noms : le schéma passe de 4 358 tokens à quelques centaines (mesuré avec `count_tokens`).
  Numéro inexistant : inconnu.
- **Chaque nombre doit être écrit dans la ligne**, en chiffres, en lettres (« vingt-cinq », « dix-huit ») ou en
  durée (« 1'30 », « 2 min », « une minute trente », « 1:30 ») ; sinon il est retiré et la ligne passe « à vérifier ».
  En mode plan, un exercice peut couvrir jusqu'à 4 lignes qui se suivent (`line_end` : « Chin-up » puis « 8 reps »).
- Bornes de l'app : séries 1 à 10, reps 1 à 100, repos 0 (seulement s'il est écrit) ou 10 à 600 s, charge, %, RPE,
  RIR, tempo écrit.
- Consigne : ne rien inventer ; une ligne illisible est « pas comprise », jamais devinée ; un doute = « à vérifier ».

## Modèle et cascade

**En production : Haiku 5.5 seul, cascade coupée** (`PROD_OPTIONS` d'index.ts : `cascade: false`, `modelImage`
Haiku ; vérifié par `tests/deno/plan_import_ai.test.ts` : une ligne refusée ne fait aucun second appel, aucune image
ne part à Sonnet). La cascade décrite ci-dessous reste dans core.ts pour les mesures (serveur local).

**Claude Haiku 5.5** (`claude-haiku-5-5`) lit tout, `effort: 'low'`, sortie structurée (`output_config.format`,
schéma strict). C'est le modèle le moins cher de la gamme (0,10 $ / 0,50 $ par million de tokens en entrée / sortie,
lecture du cache 0,01 $) ; la tâche est de l'extraction contrainte par un schéma et contrôlée par le serveur, le cas
pour lequel Anthropic le recommande. `max_tokens` large (4 000 en mode lines, 12 000 en plan) : la réflexion,
active d'office sur ce modèle, compte dedans, et seul ce qui est produit est payé.

**Claude Sonnet 5.5** (`claude-sonnet-5-5`, 2 $ / 10 $), cascade allumée (mesure seulement), ne reçoit que les lignes dont la réponse **échoue à la
validation** (nombre absent, borne, fiche inexistante ; 30 lignes au plus), ou une réponse entière inutilisable. Pas
de montée sur une réponse « incertaine » : mesuré plus cher et moins juste (ci-dessous). Une ligne incertaine reste
« à vérifier » pour le coach. Pas de bêta de repli côté serveur (`fallbacks`) : un refus garde le résultat du moteur,
et le coût resterait calculé sur le modèle réellement servi.

Chaque appel : délai de 55 s, **aucune nouvelle tentative** (`maxRetries: 0`), réservé au pire cas puis réglé au coût
réel. Le modèle n'est jamais Opus.

## Coûts et abus

Migration `20261130010000_import_ia.sql` (retour arrière `supabase/rollback/20261130010000_import_ia_down.sql`),
**non appliquée** :

- `plan_ai_reserve` : 20 imports aidés par jour et par compte (jour de Paris ; la cascade d'un import compte une
  fois ; 4 appels au plus par import ; le quota est redit dans le détail de l'erreur, que la fonction rend à l'app
  en `limit`), puis le **plafond du mois** : dépense réglée + réservations au pire cas,
  convertie en euros au taux prudent 1 $ = 1 €, jamais au-delà de **15 €** (`private.plan_ai_settings`) ;
- `plan_ai_settle` : coût réel calculé **par la base**, par modèle (`private.plan_ai_prices`, mêmes prix que
  `PRICES` du code, vérifié par un test), à partir des tokens facturés : entrée, sortie (réflexion comprise),
  écriture et lecture du cache ; un appel coupé sans tokens reste compté au pire cas ;
- `plan_ai_cache_get` / `plan_ai_cache_put` : cache de résultats par empreinte SHA-256, **toujours par compte** :
  en mode lines, le compte, la ligne, la ligne d'avant, celle d'après et la séance (normalisées) ; en mode plan, le
  compte et toutes les lignes. Jamais la réponse d'un compte servie à un autre (une consigne glissée dans le contexte
  reste chez son auteur ; test Deno « aucune réponse du cache ne passe d'un compte à l'autre »). 30 jours ; la valeur
  ne contient que des numéros (lignes, fiches, séries, reps), **jamais le texte**. Les photos ne sont pas mises en
  cache. La réponse à l'app ne dit ni le cache ni l'usage (`exposeUsage`, serveur de mesure seulement) : rien ne
  révèle qu'une ligne a déjà été importée ;
- tables dans `private`, fonctions exécutables seulement par `service_role`.

Le prompt caching d'Anthropic porte sur la consigne et la bibliothèque (préfixe identique, environ 8 000 tokens),
pour Haiku seulement : Sonnet est appelé trop rarement pour que l'écriture du cache (1,25 fois le prix) se rembourse.

## Prix (vérifiés le 27/11/2026)

https://platform.claude.com/docs/en/about-claude/pricing : Haiku 5.5 (prompt de moins de 100 000 tokens) 0,10 $
entrée, 0,125 $ écriture du cache 5 min, 0,01 $ lecture, 0,50 $ sortie ; Sonnet 5.5 2 $, 2,50 $, 0,10 $, 10 $.

## Mesure (27/11/2026, en local, clé de l'espace « MDLF Training »)

`node tools/plan-import-ia/mesure.mjs` lance `tools/plan-import-ia/serveur.ts` (vrai cœur, vrai client, magasin en
mémoire, plafond de campagne de 3 $ tenu d'un lancement à l'autre) et rejoue ce que fait l'app. Résultats détaillés
dans `~/.local/share/mdlf/import-ia/` (jamais dans le dépôt). **Dépense de toute la campagne : 2,84 $.** Une ligne est
juste si exercice, prescription, séance et superset sont justes (`scorePlan`) ; une ligne inventée compte fausse.

Corpus réel (tests/fixtures/plans/reels, branche `corpus-reel`) : tableaux blancs de CrossFit, carnets, captures
d'applis, PDF, et 90 dictées réelles reconnues par SFSpeechRecognizer (dont des voix de synthèse : texte parfois
illisible même pour un humain, « quatre séries de ligne avec Domi reco »). L'aide y est proposée à chaque import.

| Variante | Imports | Moteur seul | Final | $ par import | Appels Sonnet |
|---|---|---|---|---|---|
| Haiku seul, texte (Vision, pdf.js, dictées) | 112 | 8,8 % | 19,0 % | 0,0009 | 0 |
| Haiku seul, **photo envoyée** | 13 | (Vision : 8,2 %) | **32,9 %** | 0,0015 | 0 |
| Cascade « doute » (1re mesure : monte aussi sur incertain) | 112 | 8,8 % | 17,8 % | 0,0213 | 107 |
| Cascade « validation » (réglage retenu), documents | 22 | 6,8 % | 24,6 % | 0,0063 | 4 |
| Même plan importé une 2e fois (cache de résultats) | 112 | | identique | **0** | 0 |

Corpus écrit (tests/fixtures/plans : plans écrits à l'aveugle, photo et tableau photographié simulés), réglage
retenu :

| | Imports | Sans aucun modèle | Moteur seul | Final | $ par import |
|---|---|---|---|---|---|
| propre | 18 | 83 % | 96,1 % | 96,1 % | 0,0001 |
| photo (labo) | 18 | 44 % | 78,9 % | 81,5 % | 0,0003 |
| tableau | 10 | 70 % | 99,2 % | 99,2 % | 0,0020 |
| photo-tableau (labo) | 10 | 50 % | 92,2 % | 95,3 % | 0,0039 |
| **tout** | 56 | **62,5 %** | 89,7 % | **91,0 %** | **0,0012** |

(Arrêté à 56 cas sur 98 par le plafond de la campagne ; sur les 98, le moteur seul n'appellerait aucun modèle dans
57 % des imports, et enverrait 2 ou 3 lignes sinon.) Deux passes identiques diffèrent de 1 à 2 points : les
échantillons sont petits.

Lecture : sur un plan propre, Claude n'est presque jamais appelé ; quand il l'est, il ne relit que 2 ou 3 lignes
pour 0,0003 $ environ. Le gros gain est sur les photos manuscrites ou les tableaux blancs, **surtout avec la photo**
(32,9 % contre 16 à 19 % à partir du texte lu par Vision). La montée vers Sonnet coûte environ 0,02 $ par appel
(8 600 tokens d'entrée), 20 fois un import Haiku.

## Mesure sur les lots apprentissage et contrôle (28/11/2026, moteur du corpus réel + IA)

`node tools/plan-import-ia/mesure.mjs --lots` (branche `import-final` : moteur amélioré de `corpus-reel` et renfort de
`import-ia`). Un import = un document lu comme l'app le lirait (Apple Vision, pdf.js, Tesseract en approximation pour
les photos locales sans sortie Vision) ou une dictée SFSpeechRecognizer (chaque voix) ; 131 imports, dont 29 sources
photo (photos locales non libres envoyées à Anthropic seulement, jamais sur GitHub). Partage des lots fait avant toute
modification du moteur (tools/plan-corpus/lots.json) ; le lot de contrôle ne donne que des chiffres. Sur ce corpus
réel, le moteur hésite presque toujours : l'aide est proposée à 98 % des imports. **Dépense de la campagne : 3,44 $**
(appels coupés comptés au pire cas), plafond 4 $.

Variantes : (a) moteur seul ; (b) Haiku 5.5 sur les lignes douteuses (ou le texte entier), à partir du texte ; (c)
comme (b), mais la photo part à Haiku pour une source photo ; (d) comme (c), photo lue par Sonnet 5.5 ; (e) cascade :
(c) puis montée vers Sonnet 5.5 des lignes qui échouent à la validation.

| Lot | Variante | Imports | Justes | Photos : justes | $ / import | $ / photo | Sans appel | Appels Sonnet |
|---|---|---|---|---|---|---|---|---|
| contrôle | (a) moteur seul | 53 | 14,0 % | 19,3 % (12) | 0 | 0 | 100 % | 0 |
| contrôle | (b) Haiku, texte | 53 | 16,8 % | 16,3 % | 0,00094 | 0,00136 | 1,9 % | 0 |
| contrôle | (c) Haiku, photo | 53 | **28,2 %** | **37,8 %** | 0,00130 | 0,00158 | 1,9 % | 0 |
| contrôle | (d) Sonnet, photo | 53 | 22,1 % | 31,0 % | 0,01759 | 0,07492 | 1,9 % | 11 |
| contrôle | (e) cascade | 53 | 27,9 % | 38,9 % | 0,00445 | 0,01125 | 1,9 % | 7 |
| apprentissage | (a) moteur seul | 78 | 16,7 % | 24,1 % (17) | 0 | 0 | 100 % | 0 |
| apprentissage | (b) Haiku, texte | 78 | 15,1 % | 13,3 % | 0,00089 | 0,00129 | 1,3 % | 0 |
| apprentissage | (c) Haiku, photo | 78 | 22,5 % | 28,3 % | 0,00092 | 0,00147 | 1,3 % | 0 |
| apprentissage | (d) Sonnet, photo | 78 | 16,9 % | 18,8 % | 0,01352 | 0,05926 | 1,3 % | 17 |
| apprentissage | (e) cascade | 78 | 24,7 % | 39,6 % | 0,00449 | 0,01062 | 1,3 % | 10 |

Lecture :
- **la photo envoyée à Haiku est le seul vrai gain** : +18,5 points sur les photos du contrôle (19,3 → 37,8 %) pour
  0,0016 $ ;
- Haiku à partir du texte ne gagne presque rien sur ce corpus (contrôle +2,8 points, apprentissage −1,6) : deux passes
  identiques de (b) ont différé de 4 points (20,6 % puis 16,8 % au contrôle), c'est le bruit de la mesure ; les
  dictées de voix de synthèse (36 imports sur 53 au contrôle) restent illisibles même pour le modèle ;
- **Sonnet sur la photo ne vaut pas son prix** : 20 à 40 fois plus cher (0,03 $ par photo réussie), 9 photos sur 29
  coupées au délai de 55 s, et pas plus juste : sur les seules photos lues par les deux, 16/26 contre 6/29 au contrôle
  (6 photos) mais 16/111 contre 24/105 à l'apprentissage (13 photos) ;
- la montée vers Sonnet sur échec de la validation (e) triple le coût (0,0044 $ au lieu de 0,0013) pour 0 point au
  contrôle (27,9 contre 28,2 %) et +2,2 points à l'apprentissage.

Réglage recommandé : moteur d'abord ; si la source est une photo et que le moteur hésite, **proposer d'abord
« Envoyer la photo »** (Haiku, second accord) ; sinon Haiku sur les lignes douteuses ; montée vers Sonnet coupée
(`cascade: false`) tant qu'une mesure plus large ne montre pas de gain au contrôle ; pas de Sonnet pour la photo
(option `modelImage` gardée dans core.ts pour une future mesure, non branchée en production).

## Coût estimé par import aidé

- **Texte, quelques lignes douteuses** (cas courant) : 0,0003 à 0,0008 $ ;
- **texte entier** (mode plan) : 0,0015 à 0,002 $ ;
- **avec la photo** : environ 0,0015 $ ;
- **pas de montée vers Sonnet en production** (`cascade: false`) : aucun surcoût. Allumée (mesure), une montée
  coûtait environ 0,02 $ de plus (un import sur cinq sur les documents difficiles, presque jamais sur un plan propre).

Coût mesuré du réglage de production, variante (c) du 28/11 : **0,0009 à 0,0013 $ par import aidé**, 0,0015 à
0,0016 $ pour une photo.

- **dictée libre « Tout d'un coup »** (mode lines, aucun mode serveur nouveau) : une dictée sur trois du corpus écrit
  appelle l'IA, pour 1,2 ligne ; question d'environ 250 tokens, consigne et bibliothèque d'environ 8 400 tokens
  (cache), réponse médiane 560 tokens (réflexion comprise, mode lines mesuré le 27/11) : **0,0004 $ avec le cache
  chaud, 0,0014 $ à froid** (écriture du cache), soit 0,0001 à 0,0005 $ par dictée en moyenne.

Avec le plafond de 15 € par mois, cela fait plusieurs milliers d'imports aidés ; le quota de 20 par jour et par
compte empêche un seul compte de le vider.

## Recommandation de réglage (appliquée : `PROD_OPTIONS`, index.ts)

1. Haiku 5.5 seul, `effort: 'low'`, pour tout (texte et photo).
2. **Aucune montée vers Sonnet 5.5** (`cascade: false`) : mesurée le 28/11, elle triple le coût pour 0 point au lot
   de contrôle ; à rallumer seulement si une mesure plus large montre un gain au contrôle. Jamais Sonnet sur la photo
   (20 à 40 fois plus cher, pas plus juste).
3. Cache de résultats (par compte) et prompt caching de Haiku allumés.
4. « Envoyer la photo pour une meilleure lecture » en tête quand l'import vient d'une photo (toujours avec le second
   accord) : c'est là que l'IA apporte le plus (+18,5 points sur les photos du contrôle).
5. Garder les seuils de proposition tels quels (57 à 62 % des imports d'un plan écrit n'appellent aucun modèle).

## Contrôles

- `node tests/unit/run.mjs` : `tests/unit/plan-import-ai.mjs` (entrée, nombres, schéma strict, brouillon, coût,
  bibliothèque à jour ; côté app : proposition, corps envoyé sans nom, fusion, apprentissage) et la garde 401
  (`tests/unit/auth-guard.mjs`, cœur séparé) ;
- `deno test` : `tests/deno/plan_import_ai.test.ts`, faux client et faux magasin, sans réseau (refus sans jeton,
  quota et son nombre, plafond, taille, validation, cascade, cache sans texte et par compte, photo jamais gardée,
  réglages de production : aucun second appel, aucune image à Sonnet, aucun usage rendu ; aucune fuite de la clé) ;
- `bash tests/sql/run.sh` (`import_ia_test.sql`) et `bash tests/sql/import_ia_rollback_test.sh` ;
- E2E : `t_aide_ia` (fausse fonction, clair et sombre : lignes montrées, santé écartée, Annuler, délai, quota lu
  dans la réponse) et `t_aide_ia_photo` (photo prise avec le faux module : copie gardée, « Envoyer la photo » en tête,
  second accord, aucun sélecteur rouvert, tout « à vérifier ») et `t_aide_ia_photos` (4 photos : un seul accord qui
  dit le nombre, une demande par photo dans l'ordre, « photo 2 sur 4 », quota atteint à la 3e : 2 lues gardées, le
  moteur pour le reste, dit) dans `tests/test_import_programme.py` ; unitaires `planAiMergePages` et
  `planAiPhotoBatch` (tests/unit/plan-import-ai.mjs).

## À déployer (rien ne l'est)

1. Maxence : appliquer la migration `20261130010000_import_ia.sql` (retour arrière prêt) ;
2. le secret : `supabase secrets set ANTHROPIC_API_KEY=…` (clé de l'espace « MDLF Training », limite de dépense de
   la Console à 20 $ par mois) ;
3. la fonction : `supabase functions deploy plan-import-ai` (`verify_jwt = false` dans config.toml, jeton vérifié
   dans le code) ;
4. la build TestFlight (action `pimp-ai` dans `features.json`, `programme.import-aide-ia` à ajouter à
   `store/derniere-build.json` à l'approbation) ;
5. App Store Connect : App Privacy (docs/revue/SOUMISSION.md, section 5) et la note d'examen (docs/REVUE_APPLE.md,
   section 2, « AI help »).

Ordre : migration, secret, fonction, puis la build. Avant la fonction, l'app dit « Aide de l'IA indisponible » (404).
