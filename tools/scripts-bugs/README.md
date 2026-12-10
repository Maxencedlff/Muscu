# Scripts bugs

Rejoue les tests E2E existants (`tests/test_*.py`, Playwright) dans des **situations piège**, sans réécrire un seul test :
app tuée par iOS en pleine action, réseau coupé ou lent, double toucher, horloge à minuit ou à la fin du mois, texte
agrandi sur iPhone SE, app passée en arrière-plan. Les campagnes du 06 et du 07/12/2026 ont trouvé environ 70 erreurs
que la suite verte ne voyait pas, presque toutes dans ces familles. Le catalogue des familles est dans
`docs/SCRIPTS_BUGS.md`.

## Lancer

Un seul test, un seul piège (le plus rapide pour rejouer un constat du rapport : la commande y est écrite) :

```sh
cd tests
PPL_BUG=tue PPL_BUG_GRAINE=3 PPL_DEV='iPhone 13' PPL_THEME=dark PPL_URL=http://127.0.0.1:<port>/ python3 test_lot7_seance.py
```

Toute la suite (ou des lots) sous plusieurs pièges, avec tri et rapport :

```sh
PPL_URL=http://127.0.0.1:<port>/ PPL_DEVICES='iPhone 13' PPL_THEMES=dark PPL_JOBS=2 \
  python3 tools/scripts-bugs/lancer.py --pieges tue,double,horloge:minuit --graine 7 lot7_seance eau
# rapport : $PPL_SCRATCH/scripts-bugs-rapport/rapport.html (et .md)
```

Site du coach (`tests/test_coach_web*.py`, hors de `run_all.py`) : lot `coach`, seul ou avec d'autres, et toujours
compris quand aucun lot n'est donné. Chaque fichier tourne seul, dans un moteur (`PPL_ENGINES`, défaut chromium) ;
chaque `open_desk()` est un test pour le moteur, `check()` lui passe ses échecs, et un piège qui arrête un test arrête le
fichier sans échec (ses cas s'enchaînent dans un seul `main()`).

```sh
PPL_URL=http://127.0.0.1:<port>/ python3 tools/scripts-bugs/lancer.py --pieges tue,deux coach
```

Sur GitHub : workflow **Scripts bugs** (`.github/workflows/scripts-bugs.yml`), chaque nuit et à la demande
(choix des pièges, des parts, des lots et de la graine). Matrice piège × part, rapport en artefact
`scripts-bugs-rapport` et dans le résumé du run. Ne publie rien, aucun secret.

| Variable | Rôle |
|---|---|
| `PPL_BUG` | `<piège>[:<variante>]`, ex. `tue`, `horloge:finmois` ; `aucun` = moteur sans piège (témoin) |
| `PPL_BUG_GRAINE` | graine du hasard (défaut 1). Le tirage d'un test ne dépend que de la graine et du test : rejoué seul, il retombe sur la même étape |
| `PPL_BUG_PROBA` | probabilité de déclenchement par geste (sinon celle du piège) |

## Les pièges

| Piège | Ce qu'il fait | Ce qu'il signale lui-même |
|---|---|---|
| `tue` | à un geste tiré au hasard : arrière-plan, stockage gelé (processus tué), rechargement ; puis le test s'arrête. Le faux serveur (compte, site du coach) garde son état d'un chargement à l'autre, comme un vrai serveur | saisie perdue, clé effacée ou données raccourcies au redémarrage, changement en mémoire jamais enregistré |
| `reseau` | coupe le réseau 1 à 3 gestes (faux serveur, autres origines, `navigator.onLine`, événements) | — (erreurs JS et vérifications en échec) |
| `lent` | 2 à 3 s de plus sur chaque appel au serveur, 1 à 3 gestes ; un appel qui suit le précédent de moins de 1,5 s attend 3 fois moins (200 ms au moins) | — |
| `double` | chaque toucher est refait 80 ms après au même point, si la même cible y est encore | envoi en double au serveur, doublon dans les données |
| `horloge` | `minuit`, `finmois`, `an`, `3mois`, `fuseau` (UTC+14) ; données des tests décalées pareil | — |
| `texte` | racine à 28 px, écran de l'iPhone SE | textes coupés, textes qui se chevauchent, page plus large que l'écran |
| `onglet` | arrière-plan 0,2 à 2 s puis retour, au hasard | saisie effacée, clé effacée, données raccourcies |
| `mise_en_page` | écran de la variante pour chaque contexte, app et site du coach : `se` (320 × 568, défaut), `iphone` (390), `android` (412), `ipad` (820), `ordi` (1 440) ; un téléphone en paysage garde l'écran du test. Le workflow le joue en clair et en sombre | avant chaque geste et sur le dernier écran, en haut puis en bas après défilement (page et listes qui défilent), chaque écran une fois par processus : page qui défile de côté, élément hors de l'écran, texte coupé net ou par son cadre, texte qui dépasse de sa boîte, texte caché sous un autre élément, textes qui se chevauchent ou se collent, texte écrasé en colonne ; éléments en faute entourés en rouge sur la capture |
| `deux` | une fois par test connecté : second appareil sur le même compte, monté comme le premier juste avant un geste, qui rejoue ce geste ; séances dans un serveur partagé, synchros A, B, A, B | perte, résurrection, doublon après synchro ; appareils différents après synchro |

Pour tous, le moteur note aussi chaque **erreur JS** de la page (avec l'étape) et chaque **vérification du test en
échec** (`Results.check`), avec l'étape, les derniers gestes et une capture.

## Lire le rapport

Chaque constat est classé par le lanceur, qui rejoue seul chaque processus où quelque chose a cloché, deux fois :
sans piège (`PPL_BUG=aucun`, le témoin) et avec le même piège et la même graine (le rejeu).

- **piège** : absent du témoin et revenu au rejeu (dû au piège, reproductible), ou signalé par le piège lui-même ;
- **instable** : absent du témoin ET du rejeu : hasard de la machine, ou piège sensible au minutage (rejouer à la main) ;
- **normal** : échoue aussi sans piège (la suite a déjà ce problème).

« Dû au piège » ne veut pas dire « bug de l'app » : un test qui vérifie un envoi juste après le geste échoue sous
`reseau` même quand l'app fait bien son travail (elle renverra plus tard). Le tri final, vrai bug ou faux positif,
reste humain ; chaque faux positif compris doit devenir une règle du piège (liste d'exceptions, condition) pour
que le taux baisse d'une nuit à l'autre.

## Écrire un piège

Un fichier `tools/scripts-bugs/pieges/<nom>.py` avec une classe `Piege` qui dérive de `bugs.PiegeBase`. Le nom du
fichier est la valeur de `PPL_BUG`. Le plus petit exemple est `pieges/aucun.py`. Toutes les méthodes sont facultatives :

```python
from bugs import PiegeBase, ev, repos, stockage


class Piege(PiegeBase):
    nom = 'exemple'
    resume = 'Une phrase pour le rapport'
    proba = 0.2                 # par geste (PPL_BUG_PROBA la remplace)
    variantes = ()              # ex. ('minuit', 'finmois') : PPL_BUG=exemple:finmois ; la première est le défaut

    def options_contexte(self, opts):   # avant Browser.new_context : fuseau, taille d'écran…
        return opts

    def preparer_contexte(self, ctx):   # scripts posés avant l'app (ctx.add_init_script), routes
        ...

    def preparer_page(self, page):      # page créée, pas encore chargée (horloge…)
        ...

    def debut_test(self):               # nouveau test (run_main) : remettre l'état du piège à zéro
        ...

    def horloge(self, t):               # le test appelle page.clock.install(time=t) : rendre t, déplacé ou non
        return t

    def avant_action(self, action):     # juste avant un geste
        ...

    def apres_action(self, action):     # juste après : c'est là qu'on piège
        if not self.m.tirage():         # hasard du test, rejouable
            return
        self.m.declenches += 1          # compté dans le rapport (« Déclenchés »)
        page = action.page
        ...
        self.m.signaler(page, 'titre court du constat', 'détails', gravite='fort')

    def fin_contexte(self, ctx):        # contexte sur le point d'être fermé
        ...
```

`action` : `genre` (`clic`, `saisie`, `touche`), `methode` (`click`, `fill`…), `cible` (sélecteur), `page`, `locator`
(quand on peut le retrouver), `args`, `kwargs` et `sur_page` (pour rejouer le geste ailleurs : sur `Page`, `args[0]` est
le sélecteur), `etape`, et `infos`, un carnet libre entre `avant_action` et `apres_action`. Un contexte garde ses options
(`_bug_opts`), son navigateur (`_bug_browser`) et, comme chaque page, les scripts posés par le test (`_bug_scripts`) :
de quoi monter un second appareil identique.

Le moteur (`self.m`) donne : `tirage(p=None)`, `rng` (hasard du test), `signaler(page, titre, details, gravite,
capture=True)`, `declenches`, `test` (fichier, test, appareil, thème). Pour arrêter un test que le piège a rendu
impossible à continuer (page rechargée au milieu d'un parcours) : `raise FinDuTest()` ; il n'est pas compté en échec.
Outils communs de `bugs.py` : `ev(page, js, arg)` (evaluate brut), `repos(page)` (attendre l'app au repos sans
échouer), `stockage(page)`, `tableaux_stockage`, `retrecis` (données raccourcies), `visibilite(page, 'hidden')` avec
`VISIBILITE_JS`, `reseau(page, coupe, lent)` avec `RESEAU_JS`, `CHAMPS_JS` (saisies à l'écran),
`garder_faux_serveur(page)` (état du faux serveur rendu au prochain chargement, avec `ETAT_SB_JS` et `RESTAURE_SB_JS`),
`sans_volatil` (contenu sans identifiants ni horodatages, pour comparer).
Mise en page d'un écran (`mesures.py`, partagée par `texte` et `mise_en_page`) : `mesurer(page, ellipse, coupes_voulues,
defiler)` rend les constats (règles et fausses alertes écartées décrites en tête du fichier), `signaler(moteur, page,
constats, vus)` les note un titre à la fois, éléments entourés en rouge, `calme(page)` attend l'app au repos et la fin
des animations, `signature(page)` reconnaît un écran déjà mesuré, `TOUTE_TAILLE` repère les vérifications des tests qui
doivent tenir à toute taille (les autres sont « hors sujet » sous un piège qui change l'écran ou le texte).

Règles :
- **Rejouable** : tout hasard passe par `self.m.tirage()` ou `self.m.rng`, jamais `random` seul.
- **Les gestes du piège ne sont pas des étapes** : le moteur appelle les méthodes du piège hors piège, un clic fait
  dedans n'est pas re-piégé.
- **Pas de faux positif connu** : un signal doit montrer un vrai problème pour l'utilisateur. Ce qui est volontairement
  éphémère (recherche, champ marqué `data-bug-ephemere`, horodatages) est exclu dans le piège, avec la raison en
  commentaire.
- **Le titre d'un signal est fixe** (« saisie perdue »), les valeurs vont dans les détails : le rapport regroupe par titre.
- Ajouter le piège à la liste du workflow (`scripts-bugs.yml`, entrée `pieges` et valeur par défaut de la matrice) et
  au tableau ci-dessus.

## Comment ça s'accroche

`tests/fixtures.py` importe `bugs.py` si `PPL_BUG` est posé ; `bugs.activer()` enrobe dans Playwright les gestes
(`click`, `tap`, `fill`, `type`, `press`, `check`, `select_option`… de `Page`, `Locator` et `ElementHandle`),
`Browser.new_context`, `Browser.new_page`, `BrowserContext.new_page`, `BrowserContext.close` et `Clock.install`. Rien
d'autre ne change dans les tests ; sans `PPL_BUG`, aucun de ces enrobages n'existe. `run_main` signale le début de
chaque test au moteur (graine du test) et laisse passer `FinDuTest` ; `Results.check` lui transmet chaque échec.

Événements (une ligne JSON chacun) dans `$PPL_SCRATCH/scripts-bugs/evenements/`, captures dans
`$PPL_SCRATCH/scripts-bugs/captures/`. `lancer.py` les lit, rejoue et trie ; `rapport.py <dossier>` rassemble les
`resultat.json` d'un dossier et de ses sous-dossiers (artefacts des parts de la CI) en `rapport.md` et `rapport.html`.

## Essai du 07/12/2026 (branche pieges, 4 runs sur GitHub, graine 20261207)

| Piège | Parts | Déclenchés | Signaux | Faux positifs des signaux | Vrais |
|---|---|---|---|---|---|
| tue | 1-2/4 | 64 | 1 + 1 faible | 0 | code-barres tapé perdu |
| tue:brutal | 1/4 | 31 | 0 | 0 | — |
| double | 1-2/4 puis 1/4 | 489 → 226 | 12 → 2 → 0 | 12/12 au 1er essai (faux serveur à 0 ms), 0 après | — |
| horloge:minuit, finmois | 1-2/4, 1/4 | 299 | 0 (29 à trier → 0) | 29/29 au 1er essai (horloge du test déplacée), 0 après | — |
| onglet | 1/4 | 191 | 15 → 0 | 15/15 (feuille en train de se fermer), 0 après | — |
| texte | 1/4 | 76 → 14 | 76 → 14 | ~60 % (écran 320 px, textes rognés, .sr-text), corrigés | Push/Pull/Legs/« Autre… », « Avant 32,5 … », charge « 32,5 » coupée dans sa case, « kg par haltère » sur « Reps » |
| reseau, lent | 1/4 | 139, 216 | 0 | — | 16 et 2 vérifications à trier, surtout attendues (envoi vérifié pendant la coupure ; settle à 10 s dépassé par trois délais de 3 s) |

## Essai du 08/12/2026 (branche sb-fix1, graine 20261208, 4 parts, site du coach compris)

| Piège | Tests | Déclenchés | Signalés | À trier | Attendus | Lecture |
|---|---|---|---|---|---|---|
| deux | 578 | 97 | 0 | 0 | — | 1 faux positif au 1er tour (« Supprimer toutes les données » efface l'appareil, pas le compte), corrigé |
| tue | 505 | 260 | 7 + 6 faibles | 0 | — | vrais : saisies perdues (voir plus bas) ; faux : champs de connexion, exclus |
| double | 561 | 538 | 2 | 46 | — | faux : sorties de l'app, steppers, flèches, bascules, ligne suivante, alerte suivante (corrigés après cet essai) ; vrais : voir plus bas |
| reseau | 521 | 604 | 0 | 48 | 61 | « attendus » : vérifiés pendant la coupure ; reste surtout des délais de 30 s du test (parcours bloqué par la coupure) |
| lent | 580 | 857 | 0 | 1 | — | délais enchaînés raccourcis ; site du coach exclu (pas de suivi __idle) |
| texte | 579 | 59 | 59 | 123 | — | type-xl enfin posé : vraie mise en page d'iOS à 28 px ; « à trier » surtout des tests écrits pour le texte normal |

Vrais bugs vus par cet essai, corrigés le 08/12 (branche sb-fix2) :
- tue : brouillons gardés à chaque frappe et rendus à la réouverture du même écran pour le nom d'un nouvel exercice
  (ppl_ex_draft), le nom d'un nouveau programme (askText avec draft), les mensurations, le code coach, le commentaire du
  coach sur une séance et une phase du planning (option draft de sheet, scope : la cible visée). Au redémarrage, ils
  restent dans le stockage (signal faible « gardée mais pas remontrée ») jusqu'à la réouverture de leur écran ;
  mdlf_checkin_drafts : quitter l'écran « Envoyé » réécrivait un brouillon d'une demande envoyée, que la lecture suivante
  retirait (clé effacée) : plus de brouillon pour une demande qui n'est plus ouverte ;
- double : bouton du chrono d'effort inactif 400 ms après un toucher (il change de sens sous le doigt) ; « Plus tard »,
  « Maintenant », « Retirer » de Mes programmes et le « − » qui montre « Supprimer » : holdAction (js/app/actions.js),
  boutons de l'action inactifs le temps de l'animation ; social_enable : garde jusqu'à la fin de l'activation ;
  piège : window.open en accesseur, un test qui le remplace garde le relevé de sortie (juridique, maj_obligatoire) ;
- reseau : « Hors ligne » passe avant « Connecte-toi » dans l'aide de l'IA. Le cas de l'essai était en fait juste : la
  connexion du test (accountSignInWith, hors geste) avait échoué pendant la coupure, le compte n'était pas connecté ;
- texte : les 59 signaux venaient surtout d'un état impossible (test qui retire type-xl ou remet la racine à 17 px pour
  mesurer la mise en page normale) : plus relevés ; vrais corrigés : carte de reconnexion, titre d'une séance au nom
  hostile, noms sans coupure, « Reps en réserve » et Strava dans l'écran, « Filtrer… » à côté de « Toutes » dans
  l'Historique ; faux chevauchements retirés (details fermé, lignes cachées d'un line-clamp, ligne couverte par une
  carte), coupable nommé quand la page est trop large ; barre de séance coupée exprès (.livebar__title). Les 123
  « à trier » écrites pour le texte normal sont classées « hors sujet » (Piege.hors_sujet, colonne du rapport) : seules
  restent à trier les vérifications « rien de coupé / rien qui déborde / rien qui se chevauche ».

## Essai du 09/12/2026 (branche sb-mise-en-page, piège mise_en_page, graine 20261209, 5 écrans × 4 parts, clair et sombre)

| Tour | Signaux | Constats distincts | Lecture |
|---|---|---|---|
| 1 (mesure de Pépite reprise telle quelle) | 3 084 | 171 | tout le document mesuré, captures sans cadre rouge ; bouton transparent compté opaque ; chiffre au-dessus de sa barre, émoji, code coupé en morceaux, ligne balayée comptés |
| 2 (partie affichée, fausses alertes du tour 1 écartées) | 161 | 51 | restent : « … » ou limite de lignes posés par un parent (écartés ensuite), et surtout les polices du conteneur |
| rejoué en local, polices d'Apple | — | 24 fichiers | la moitié des constats du tour 2 disparaissent : DejaVu (CI) est 10 à 15 % plus large que SF Pro |
| 3 (après corrections, run 48439192432) | 96 | 25 | presque tout est un effet de police déjà vu en local ; un seul vrai défaut confirmé : séances en grand texte à 320 px (corrigé le 10/12) |

Preuve (règle de la grille) : sur 37e8643b, juste avant 8db7f2cd (données extrêmes du site coach), le piège voit le pseudo
de 20 lettres sur « Écrire » et le nom d'exercice sans espace sur « à » ; après, plus rien. Sur 60f60f55, juste avant
f35b2008 (sb-fix2, grand texte), la mesure commune voit la carte de reconnexion hors de l'écran, « Reps en réserve »
coupé, Strava chevauché, les noms hostiles (texte) et « Reps en réserve » hors de l'écran à 320 px (mise_en_page) ; après,
plus rien de tout ça.

Vrais défauts corrigés (chacun avec un test rouge avant, polices d'Apple) : message d'une saisie refusée écrasé dans la
colonne Séries ; barre d'envoi du Programme (412 à 820 px) ; segments des réglages d'un exercice (1 280, 1 440 px) ;
lignes d'aliment du plan diète (390, 412 px) ; à 320 px, carte de connexion, programme vide, nom du plan diète, en-tête
et « Notifications coupées » d'une conversation, lignes du suivi diète (site coach) ; quatre mesures du graphique,
ligne d'une technique, séances de Progrès › exercice (texte normal et grand texte), « ▶ Gauche » d'un superset (app). Tests :
tests/test_coach_web_mise_en_page.py, et fixtures.mise_en_page(page, zone) dans test_import, test_superset, test_cardio,
test_tempo_bras2, test_coach_web_extremes, test_muscles (grand texte). La page synthétique tests/test_mesures_mise_en_page.py garde un cas par
règle et par fausse alerte écartée.
