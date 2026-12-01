# Passage VoiceOver guidé (15 minutes, sur ton iPhone)

But : vérifier à l'oreille les 5 écrans clés de MDLF Training (Entraînement, séance en cours, Programme, Progrès, Coach).
Chaque étape donne le geste, puis ce que VoiceOver doit dire, tiré du vrai code (fichier:ligne, chemins depuis la racine
du dépôt). VoiceOver ajoute lui-même le rôle (« bouton », « onglet », « titre », « champ de texte », « sélectionné ») :
l'ordre exact de ces mots peut changer selon la version d'iOS, ce qui compte c'est le libellé entre guillemets.

Pour chaque ligne, coche la case quand c'est fait et note le résultat : `ok` ou `pas ok : ce que tu as entendu`.

Écrit le 01/12/2026 sur la branche `avant-sortie` (commit 27a2c84a). Si le code change, les numéros de ligne bougent.

---

## Les gestes à connaître

| Geste | Effet |
|---|---|
| Triple clic sur le bouton latéral | Allume ou éteint VoiceOver (une fois le raccourci réglé, voir plus bas) |
| Toucher un élément avec un doigt | VoiceOver le sélectionne et le lit (sans l'activer) |
| Balayer à droite avec un doigt | Élément suivant |
| Balayer à gauche avec un doigt | Élément précédent |
| Toucher deux fois avec un doigt | Active l'élément sélectionné (le « tap ») |
| Tourner deux doigts sur l'écran (rotor) | Choisit un mode : Titres, Boutons, Champs de formulaire, Repères... |
| Après le rotor : balayer vers le bas ou le haut avec un doigt | Va au titre (ou bouton, champ) suivant ou précédent |
| Frotter en Z avec deux doigts | Retour (comme le bouton retour) ; ferme aussi une feuille |
| Glisser vers le haut ou le bas avec trois doigts | Fait défiler la page |
| Toucher deux fois avec deux doigts | Toucher magique : lecture ou pause (met la parole en pause) |
| Toucher une fois avec deux doigts | Coupe la parole en cours |
| Balayer vers le haut avec deux doigts | Lit tout l'écran depuis le haut |
| Toucher avec quatre doigts en haut de l'écran | Premier élément ; en bas : dernier élément (la barre d'onglets est à la fin) |
| Champ sélectionné, toucher deux fois | Ouvre le clavier ; ensuite glisser le doigt sur une touche et lever pour la taper |
| Bouton latéral + volume haut | Capture d'écran (marche avec VoiceOver allumé) |

---

## 0 à 2 min : mise en place

- [ ] **Raccourci** : Réglages › Accessibilité › Raccourci d'accessibilité › coche « VoiceOver ».
  Attendu : un triple clic sur le bouton latéral dit « VoiceOver activé ». Résultat : ______
- [ ] **Sous-titres de VoiceOver** : Réglages › Accessibilité › VoiceOver › Panneau de sous-titres : active.
  Le texte dit s'affiche en bas de l'écran, donc il apparaîtra sur tes captures. Résultat : ______
- [ ] **Débit** : Réglages › Accessibilité › VoiceOver › Parole › Débit vers 50 % pour bien entendre. Résultat : ______
- [ ] **Données** : ouvre l'app sur un programme qui a déjà au moins une séance faite (pour avoir les valeurs « Avant »).
  Pour l'étape Coach : un compte coach avec au moins un élève (et, si tu peux, un compte élève sur un autre téléphone).
- [ ] **Allume VoiceOver** (triple clic), puis ouvre MDLF Training.

---

## 2 à 4 min : Entraînement (accueil)

- [ ] **Quatre doigts en bas de l'écran** (dernier élément), puis balaie à gauche pour parcourir la barre d'onglets.
  Attendu : « Entraînement », onglet, sélectionné ; puis « Historique », « Progrès », « Programme », « Social »
  (ou « Coach » sur un compte coach). Le groupe s'appelle « Sections ».
  Source : `js/ui/navbar.js:41-44`, `js/ui/router.js:11-16`, `js/features/social-ui.js:176`.
  Avec des nouveautés : « Coach, 3 nouveautés » (ou « Social, 2 demandes »), `js/ui/navbar.js:72`. Résultat : ______
- [ ] **Quatre doigts en haut de l'écran**, puis balaie à droite.
  Attendu : le grand titre est la date (« mardi 1 décembre »), titre ; le mot « Entraînement » n'est pas lu à cet endroit
  (`js/features/dashboard.js:467`, `js/ui/navbar.js:134` et `:139`). Puis « Réglages », bouton (`js/features/settings.js:426`),
  puis « Programme <nom> », bouton (`js/features/dashboard.js:451`). Résultat : ______
- [ ] **Balaie jusqu'à la carte de la prochaine séance.**
  Attendu : le repère « Prochaine séance » (`js/features/dashboard.js:351`), le nom de la séance en titre
  (`js/features/dashboard.js:355`), puis « Démarrer <nom de la séance> », bouton (`js/features/dashboard.js:329`).
  Séance pas encore récupérée : « Démarrer quand même » (`:330`) ou, pour un programme créé, l'avertissement
  « Attention : il reste 1 j 18 h de récupération (quadriceps) » lu avec le bouton (`:178`, `:321`, `:329`).
  La vignette du muscle n'est jamais lue (`:377`). Résultat : ______
- [ ] **Continue à balayer dans la carte.**
  Attendu : « À battre aujourd'hui » (ou « Au programme »), titre, puis « Modifier la séance : ses exercices et ses
  objectifs », bouton (`js/features/dashboard.js:241-242`). Chaque exercice : nom puis cible ; une charge du coach se lit
  « Prescrit par ton coach : ... » et pas « Coach : » (`:231`) ; un gain se lit « 1 rep de plus » (`:226`). Résultat : ______
- [ ] **Rotor sur Titres, balaie vers le bas.**
  Attendu : on saute à « Autres séances » (ou « Ensuite » pour un programme créé), titre (`js/features/dashboard.js:457`).
  Chaque carte se lit : nom, muscles, « 5 exercices · ≈ 60 min », « Prête » ou « Prête dans 1 j 18 h (quadriceps) »
  (`:193-194`, `:401-405`). Puis « Séance libre, Ajoute tes exercices au fil de la séance » (`:416-419`). Résultat : ______
- [ ] **Carte « Cette semaine ».**
  Attendu : « Cette semaine : 2 séances sur 3 (lundi Push, ...) », bouton (`js/features/dashboard.js:290-293`), suivi
  peut-être de « Voir les progrès » (attribut `aria-description`, `:292` : à vérifier, voir risques). Résultat : ______

---

## 4 à 9 min : séance en cours

- [ ] **Sélectionne « Démarrer <séance> » et touche deux fois.**
  Attendu en haut : « Réduire la séance », bouton (`js/features/session.js:445`) ; le titre de la séance avec « 0/12 · 0:00 »
  (`:441-444`) ; « Terminer », bouton (`:446`) ; « Séries validées », barre de progression (`:447`). Résultat : ______
- [ ] **Balaie jusqu'au premier exercice.**
  Attendu : le nom de l'exercice en titre, ou « <exercice>, comment faire », bouton (`js/features/session.js:619-620`) ;
  « 0 sur 4 séries validées » (`:621`) ; « Options de <exercice> », bouton (`:622`) ;
  « Repos 2 minutes, modifier », bouton (`:587`) ; « Record 80 kg × 8 » si un record existe (`:587`). Résultat : ______
- [ ] **Entre dans la série 1.**
  Attendu : le groupe « Séries de <exercice> » (`js/features/session.js:633`), puis dans l'ordre :
  « Série 1 » (`:954`), ou sur une barre « Disques à charger pour 60 kg, Série 1 », bouton (`:884`) ;
  « Avant 60 × 10. Ajouter une note », bouton (`js/features/session-notes.js:106-108`) ;
  « Charge, en kg », champ de texte (`js/features/session.js:964`), ou « Charge par haltère, en kg » (`:851`) ;
  « Répétitions », champ de texte (`:966`, `:858`) ;
  « Valider la série 1 », bouton (`:945`). Résultat : ______
- [ ] **Saisis la charge** : sélectionne « Charge, en kg », touche deux fois, tape un nombre, puis balaie vers
  « Répétitions » et tape un nombre. Attendu : chaque chiffre est dit au clavier, puis la valeur est relue dans le champ.
  Résultat : ______
- [ ] **Va sur une série plus bas sans valider la 1.**
  Attendu : « Série 3 : valide d'abord la série 1 », bouton estompé (`js/features/session.js:944`). Résultat : ______
- [ ] **Valide la série 1** : sélectionne « Valider la série 1 », touche deux fois.
  Attendu : l'annonce « Série 1 validée. Annuler disponible » (`js/features/session.js:1073`, `:1080`, `:32`), une ligne
  « Série 1 validée » avec un bouton « Annuler » (`:83`), et le focus de VoiceOver qui part sur « Valider la série 2 »
  (`:1161-1164`). Note si l'annonce est dite deux fois ou coupée (voir risques). Résultat : ______
- [ ] **Relis la série validée** (balaie à gauche depuis la série 2).
  Attendu : « Série 1 validée, 60 kilos, 10 répétitions. Modifier », bouton (`js/features/session.js:765`).
  Juste dessous, si le choix est proposé : « Répétitions en réserve, Série 1 » et les boutons « 2 en réserve, RPE 8 »
  (`:820-823`) ; après un choix, « RPE 8 » est annoncé (`:824`). Résultat : ______
- [ ] **Barre de repos** (elle apparaît en bas après la validation). Quatre doigts en bas, puis balaie à gauche.
  Attendu : le repère « Repos » (`js/features/rest.js:60`) ; « Repos, il reste 1 minute 45, ouvrir le détail », bouton
  (`:61`, `:121`) ; « Moins 15 secondes », « Plus 15 secondes », « Passer le repos » (`:68-70`) ;
  « Ensuite : <exercice> · Série 2 ... » (`:71-72`). Résultat : ______
- [ ] **Ouvre le détail du repos** : touche deux fois sur « Repos, il reste ... ».
  Attendu : le focus va seul sur « Repos », titre (`js/features/rest.js:81`, `js/core/dialogs.js:233-235`) ; puis
  « Réduire », bouton (`rest.js:82`) ; « Il reste 1 minute 30 » (arrondi aux 15 s, `:90`, `:119`) ;
  « Fin du repos à 14:32 » (`:91`) ; le groupe « Durée du repos » avec « 1 minute », « 1 minute 30 », « 2 minutes »...,
  le choix en cours dit sélectionné (`:94-95`) ; « Moins 15 secondes », « Passer le repos », « Plus 15 secondes »
  (`:98-100`). Le reste de l'écran ne doit plus être atteignable en balayant (`js/core/dialogs.js:229-232`). Résultat : ______
- [ ] **Laisse courir le repos, sans toucher** (touche une fois avec deux doigts pour couper la parole si besoin).
  Attendu : « 30 secondes », puis « 10 secondes » (`js/features/rest.js:176-177`), puis « Repos terminé, série 2 de
  <exercice> » (`:208`). Le chiffre qui défile n'est jamais lu tout seul (`aria-live="off"`, `:66`, `:90`). Résultat : ______
- [ ] **Frotte en Z** pour fermer la feuille (si elle est encore ouverte).
  Attendu : le focus revient sur le bouton qui l'a ouverte (`js/core/dialogs.js:236-247`). Résultat : ______
- [ ] **Touche deux fois sur « Terminer »** en haut à droite.
  Attendu : « Terminer la séance ? », puis « 1 / 12 séries · 6 min », puis les boutons « Enregistrer la séance »,
  « Abandonner la séance », « Continuer » (`js/features/summary.js:283-288`). Choisis « Continuer » si c'est une vraie
  séance ; sinon « Abandonner la séance », confirme « Abandonner » (`:374`) et écoute « Séance abandonnée » (`:375`).
  Après un vrai enregistrement : « Séance enregistrée » (`:401`). Résultat : ______

---

## 9 à 11 min : Programme

- [ ] **Quatre doigts en bas, balaie jusqu'à « Programme », touche deux fois.**
  Attendu : « Programmes », titre (`js/features/programme.js:229`) ; « Ranger », bouton, et « Réglages » (`:226`).
  Chaque programme : « <nom>, Programme actif, Push · Pull · Legs », bouton (`:192-201`) ; la vignette n'est pas lue
  (`:72-74`). Puis « Ajouter un programme » (`:232`) et « Bibliothèque d'exercices, 300 exercices » (`:238-240`).
  Résultat : ______
- [ ] **Ouvre le programme actif** (touche deux fois).
  Attendu : le focus se pose en haut du nouvel écran (sinon, note où il atterrit) ; « Retour : Programmes », bouton
  (`js/ui/navbar.js:127`) ; le nom du programme en titre et « Programme actif » (`js/features/programme.js:161`) ;
  chaque séance : « <nom>, muscles, 5 exercices · 18 séries · environ 55 minutes » (`:86-95`), jamais « ≈ ».
  Puis « Ordre des séances » (`:102`) et « Ajouter une séance » (`:146`) pour un programme créé. Résultat : ______
- [ ] **Rotor sur Titres** sur cet écran. Attendu : au moins le nom du programme. « Séances » n'est pas un titre dans le code
  (`js/features/programme.js:142-144`) : note si tu ne peux pas y sauter. Résultat : ______
- [ ] **Frotte en Z.** Attendu : retour à « Programmes ». Résultat : ______

---

## 11 à 13 min : Progrès

- [ ] **Onglet « Progrès »**, touche deux fois.
  Attendu : « Progrès », titre (`js/features/progress.js:309`). Résultat : ______
- [ ] **Carte des muscles.**
  Attendu : le groupe « Période » avec « Cette semaine » et « 4 semaines », l'un dit sélectionné
  (`js/features/muscles.js:218-219`, `js/data/muscle-load.js:10-11`). Le personnage n'est pas lu (`js/ui/body-map.js:294`) ;
  à sa place, une liste lue muscle par muscle : « Pectoraux : 12 séries par semaine, <niveau> » (`js/features/muscles.js:256-259`).
  Puis « Agrandir le personnage », bouton (`js/features/progress-atlas.js:100`) ; les muscles à travailler :
  « <muscle>, <état> : voir sur le personnage », bouton (`:27`), et « Voir les 4 autres muscles à travailler » (`:34`).
  Note combien de balayages il faut pour sortir de la liste. Résultat : ______
- [ ] **Groupes de muscles.**
  Attendu : « Pectoraux : +8 % de force sur 3 exercices en 3 mois, 12 séries par semaine », bouton
  (`js/features/progress-muscles.js:113-115`). Résultat : ______
- [ ] **Chiffres et semaines.**
  Attendu : « 5 séances ce mois-ci », « 40 séances cette année » (`js/features/progress.js:266-267`) ;
  « Séances par semaine, 4 dernières semaines : 2, 3, 1, et 2 cette semaine », image (`js/ui/vivant.js:28-30`) ;
  « Vue d'ensemble » et « Récaps, Semaine, mois et année » (`js/features/progress.js:271-280`). Résultat : ______
- [ ] **Ouvre un exercice** (balaie jusqu'à une ligne d'exercice, touche deux fois).
  Attendu : le nom en titre (`js/features/progress-chart.js:56`) ; le groupe « Mesure affichée » avec ses boutons, dont
  « 1RM estimé » (`:156-157`) ; le graphique lu comme une image : « Charge max : de 60 kg le 3 nov. à 70 kg le 28 nov.,
  +16 % » (`:166`, `:340-342`). Si 1RM : « Comment est calculé le 1RM estimé ? » (`:162`). Résultat : ______

---

## 13 à 15 min : Coach

### Côté coach (compte coach)

- [ ] **Onglet « Coach »**, touche deux fois.
  Attendu : « Coach », titre ; « Mon profil », bouton (`js/features/social-me-ui.js:23`) ; le groupe « Afficher » avec
  « Élèves », « Messages », « Mes amis », celui en cours dit sélectionné (`js/features/social-ui.js:191-193`).
  Résultat : ______
- [ ] **Liste des élèves.**
  Attendu : « Élèves (12) » (`js/features/coach-ui.js:781`) ; à partir de 9 élèves, « Rechercher un élève par son pseudo »,
  champ de recherche (`:782`) ; à partir de 20, le groupe « Filtrer les élèves » (`:714-715`).
  Chaque élève, un seul bouton : « <pseudo>, 3 jours de séance sur les 7 derniers, <signal>, Push · envoyé par toi · hier,
  2 nouvelles séances à voir, 1 message non lu » (`js/features/coach-progress-ui.js:62`, `:77`, `:88-97`,
  `js/features/coach-ui.js:45`, `:48-52`). Note si c'est trop long pour être compris. Résultat : ______
- [ ] **Ouvre un élève** (touche deux fois).
  Attendu : le pseudo en titre de niveau 1 et « Élève depuis le ... » (`js/features/coach-ui.js:983`) ; la carte
  « Dernière séance, Push, Hier, ... », bouton (`:923-933`) ; « Envoyer un programme », « Importer un programme »
  (`:991-992`). Ne touche pas « Retirer l'élève » (`:1003`). Note où le focus se pose à l'arrivée. Résultat : ______

### Côté élève (compte élève, onglet Social)

- [ ] **Onglet « Social »**, puis la ligne du coach.
  Attendu : « Mon coach, <pseudo>, 2 nouveautés », bouton (`js/features/coach-ui.js:119-121`), puis la ligne des messages
  (`js/features/coach-chat-ui.js:352-356`). Touche deux fois sur « Mon coach » : « Mon coach », titre
  (`js/features/coach-ui.js:449`), puis le pseudo du coach, lui aussi titre de niveau 1 (`:472`). Résultat : ______

---

## Fin : remettre les réglages

- [ ] Triple clic sur le bouton latéral. Attendu : « VoiceOver désactivé ».
- [ ] Si tu veux revenir comme avant : Réglages › Accessibilité › VoiceOver › Panneau de sous-titres : désactive ;
  Débit : remets ta valeur ; Raccourci d'accessibilité : tu peux le laisser (il ne fait rien tant que tu ne cliques pas trois fois).
- [ ] Si une séance d'essai a été enregistrée par erreur : Historique › la séance › supprime-la.

## Comment noter un défaut

1. Quand VoiceOver dit quelque chose de faux, de muet ou de trop long : fais tout de suite une capture (bouton latéral +
   volume haut). Avec le panneau de sous-titres, la phrase dite est sur la capture.
2. Dans la case de l'étape, écris : ce que tu as fait (geste), ce que VoiceOver a dit mot pour mot, ce qu'il aurait dû dire
   (la ligne « Attendu »).
3. Garde les captures dans OneDrive › Images › Screenshots : je les retrouve par la date.

---

## Risques à vérifier (repérés dans le code)

Classés du plus probable au moins probable. Chacun correspond à une étape ci-dessus.

1. **Le focus ne change pas de place quand on change d'écran.** Le routeur ne remet le focus que quand le même écran est
   redessiné (`js/ui/router.js:309-329`, `:339`, `:353`) ; en ouvrant un programme, un exercice de Progrès ou une fiche
   d'élève, rien ne pose le focus sur le titre ou le bouton retour. VoiceOver peut rester sur un élément disparu, ou
   repartir d'un endroit inattendu. Étapes : Programme, Progrès › exercice, Coach › élève.
2. **Validation d'une série : annonce dite deux fois ou coupée.** `sessionUndo` annonce « Série 1 validée. Annuler
   disponible » dans `#sr-polite` (`js/features/session.js:32`) et pose en même temps une ligne `role="status"` avec le même
   texte (`:83`) : deux régions vivantes pour un message. Le focus saute aussitôt sur « Valider la série 2 »
   (`:1161-1164`), dont la lecture peut couper l'annonce polie.
3. **Titres de section qui ne sont pas des titres.** Les « group-title » sont des `<div>` : le rotor Titres ne s'y arrête pas.
   « Séances » (`js/features/programme.js:142-144`), « Muscles » (`js/features/muscles.js:273`), « Muscles en 3 mois »
   (`js/features/progress-muscles.js:125`), « Derniers records » (`js/features/progress.js:241`), « Élèves (12) »
   (`js/features/coach-ui.js:781`), « Séances » de la fiche élève (`:1000`), « 7 derniers jours »
   (`js/features/coach-progress-ui.js:167`). Ailleurs, `coachTitle` en fait bien un `<h2>` (`js/features/coach-ui.js:69`).
4. **Carte des muscles et graphique : seulement au toucher.** Le personnage est caché à VoiceOver mais réagit au toucher
   (`data-action="body-tap"` sur un élément `aria-hidden`, `js/ui/body-map.js:294`) : la bulle d'un muscle n'est pas
   atteignable ; la liste de remplacement est longue, un muscle par balayage (`js/features/muscles.js:256-259`). Le
   graphique d'un exercice est un `<canvas>` dont le nom est vide au départ et rempli après le dessin
   (`js/features/progress-chart.js:166`, `:340`) ; choisir un point au doigt (`chartSelect`, `:345`) n'a pas d'équivalent.
5. **Ce que VoiceOver prononce sur des symboles.** « kg » dans « Charge, en kg » (`js/features/session.js:964`), « × » dans
   « Avant 60 × 10 » (`js/features/session-notes.js:108`), « 0/12 · 0:00 » dans le titre de la séance
   (`js/features/session.js:443`), « − » de « −15 % » (`js/features/progress.js:131`). Vérifie qu'il dit « kilos »,
   « fois », « 0 sur 12 », « moins » et pas « barre oblique » ou « multiplié par ».

Moins probables, à regarder au passage :

- `aria-description="Voir les progrès"` sur « Cette semaine » (`js/features/dashboard.js:292`) : attribut récent, WebKit
  peut ne pas le lire. Sans gravité, le nom du bouton reste juste.
- Accueil : le seul titre de niveau 1 est la date, « Entraînement » est caché (`js/ui/navbar.js:134`,
  `js/features/dashboard.js:467`). Le nom de l'écran n'est dit que par l'onglet.
- « Mon coach » : deux titres de niveau 1 de suite (`js/features/coach-ui.js:449` et `:472`).
- Barre d'onglets `role="tablist"` sans `tabpanel` ni `aria-controls` (`js/ui/navbar.js:41-44`) : VoiceOver dit « onglet,
  1 sur 5 », mais rien ne relie l'onglet au contenu. Gênant seulement si l'annonce sonne bizarre.
- Ligne d'un élève dans Mes élèves : un seul bouton qui lit 5 à 7 informations (`js/features/coach-progress-ui.js:89-97`).
- Le repos ne parle que si l'app est au premier plan : écran verrouillé, les annonces « 30 secondes » et « Repos terminé »
  (`js/features/rest.js:176-177`, `:208`) n'ont pas lieu, seule la notification reste.
- Le signal « À relancer » de la fiche élève est en `role="status"` (`js/features/coach-progress-ui.js:158`) : il peut être
  annoncé tout seul à l'ouverture de la fiche.

Ce qui est déjà bien fait dans le code (pas besoin de chercher là) : icônes SVG toutes cachées (`js/core/util.js:229-230`),
vignettes de muscles en `alt=""` et `aria-hidden` (`js/features/dashboard.js:377`), feuilles et dialogues qui prennent le
focus et rendent le reste inerte (`js/core/dialogs.js:221-249`), minuteur jamais lu à chaque seconde, bouton « Supprimer »
du balayage caché pour éviter les suppressions par erreur (`js/features/session.js:916`).

---

## axe-core dans verif_ui

**Oui, axe-core est déjà utilisé**, version **4.14.0**, copié en local (pas un paquet npm, pas `@axe-core/playwright` ni
`AxeBuilder`) :

- `/mnt/c/Users/maxde/verif-ui/vendor/axe.min.js:1` : `/*! axe v4.14.0`, avec `vendor/axe-core-LICENSE` (MPL 2.0) et la
  traduction `vendor/axe-fr.json`.
- `verif_ui.py:103-108` (`scripts_ux`) charge `axe.min.js`, `axe-fr.json` et `ux.js` ; `verif_ui.py:200-204` les injecte par
  `page.evaluate` quand `--ux` est passé (option déclarée `verif_ui.py:435`).
- `ux.js:24-38` : `axe.run(document, { runOnly: wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa ; target-size désactivé ;
  resultTypes: violations })`.
- `README.md:24` et `:107-109` le documentent ; `tests/test_verif_ui.py:82` vérifie qu'une règle axe (`[image-alt]`) sort en français.

**Dans le dépôt de l'app, rien** : ni `axe` dans `package.json`, ni dans `tests/` (les seuls « axe » trouvés sont les axes X/Y
des graphiques, `tests/test_lot7_ecrans.py:95-109`). L'app n'est contrôlée par axe qu'au travers de verif_ui.

**Ce que fait `--ux` exactement** (`ux.js`), pour chaque état × téléphone × thème, une fois la page chargée :

1. axe-core, règles WCAG 2.2 A et AA, violations seulement (`ux.js:24-38`). Les résultats « incomplets » (à revoir à la
   main, par exemple un contraste sur une image ou un dégradé) ne sont pas remontés.
2. Contrôle maison : zones de toucher sous 44 × 44 px (`ux.js:46-58`, seuil `CIBLE_MINI = 44`, `verif_ui.py:65`), à la
   place de la règle `target-size` d'axe (24 px).
3. Contrôle maison : textes coupés par `…` ou `line-clamp` (`ux.js:60-71`).
4. Contrôle maison : contraste des icônes cliquables contre le fond mesuré sur la capture (`ux.js:73` et suivantes,
   WCAG 1.4.11, 3:1), qu'axe ne fait pas.

**Ce qu'axe (et donc verif_ui) ne voit pas, et que ce passage VoiceOver voit :**

- **L'ordre de lecture réel** et le nombre de balayages pour atteindre un bouton (axe vérifie qu'un nom existe, pas qu'il
  vient au bon moment).
- **Les annonces `aria-live`** : axe lit une page figée, il n'entend jamais « Série 1 validée », « 30 secondes » ni
  « Repos terminé », ni une annonce en double ou coupée.
- **Le déplacement du focus** après un geste (validation, ouverture d'une feuille, changement d'écran) : axe ne fait aucun
  geste, il ne voit qu'un écran au repos par état localStorage.
- **Les gestes VoiceOver** (rotor, frotter en Z, toucher magique) et ce qui ne marche qu'au doigt (personnage, courbe).
- **La prononciation** de WebKit iOS (« kg », « × », « 0/12 ») et la façon dont VoiceOver combine nom, rôle et état.
- **Le vrai moteur** : verif_ui tourne sur WebKit et Chromium de Playwright, pas dans la WKWebView de Capacitor avec
  l'arbre d'accessibilité d'iOS ; un attribut comme `aria-description` peut passer axe et ne pas être lu sur l'iPhone.
