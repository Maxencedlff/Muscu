# Scripts bugs : catalogue des bugs possibles de MDLF Training

*Mis à jour le 10/12/2026 (fiche élève « Cette semaine », branche fiche-eleve : SB-469 à SB-477 ; chasse programmes, touchers et synchro : SB-463 à SB-468 ; chasse historique et réseau : SB-461, SB-462 ; chasse séance aux données extrêmes : SB-454 à SB-460 ; nuit du 09/12 des tests par propriétés : SB-453, job « proprietes » découpé ; chasse premier lancement, SB-442 à SB-452) ; 09/12/2026 (piège mise_en_page, SB-441 ; vague 2 : tests par propriétés T03, T31, T05). Source : 286 bugs réellement vécus (avril à décembre 2026) et 333 tests tirés du web et de GitHub, fusionnés sans doublon.*

## À quoi ça sert

Les « scripts code » vérifient la **forme** du code (lint, architecture, tests existants). Les « scripts bugs » vérifient le **comportement** dans les situations réelles qui ont causé presque tous nos bugs : app tuée, réseau coupé, deux appareils, double toucher, minuit, petit écran.

Ce fichier est la liste de **tous les bugs possibles** de l'app, de l'iPad, du site coach et du serveur. Chaque ligne donne le test automatique qui l'attrape, sa priorité et son état. Il sert à trois moments :
- **avant d'écrire une fonction** : passer la grille des 6 pièges ci-dessous et regarder la famille concernée ;
- **quand Maxence dit « sb »** : lancer les pièges qui correspondent aux fonctions touchées (skill `scripts-bugs`, workflow `scripts-bugs.yml`) ;
- **pour planifier** : les vagues d'automatisation sont à la fin.

## Comment le lire

Les tests sont rangés **par famille de bug** (les six premières suivent la grille des pièges), puis **par fonction de l'app**, et numérotés `SB-001`, `SB-002`… Chaque ligne du tableau :

| Colonne | Contenu |
|---|---|
| **Id** | numéro stable du test (à citer dans les commits et les rapports) |
| **Ce qui casse** | le bug, tel que l'utilisateur le verrait |
| **Scénario et vérification** | ce que fait le test et ce qu'il exige |
| **Fonctions** | les parties de l'app concernées |
| **Origine** | « vécu » avec la date et le commit de correction, ou « externe » avec l'adresse de la source |
| **P** | priorité : **P1** = perte de données, sécurité, ou bug déjà vécu ; **P2** = fonction cassée ou fausse ; **P3** = cas rare ou gêne légère |
| **Automatiser** | le moyen (tableau ci-dessous) |
| **État** | « à faire », « en partie : … » (un test existe pour le cas vécu, pas encore pour le cas général), ou « déjà couvert par <fichier> » (vérifié dans `tests/` le 07/12) |

| Moyen | Ce que c'est |
|---|---|
| piège PPL_BUG=… | Le testeur de pièges (tools/scripts-bugs) rejoue les E2E existants, site du coach compris (lot « coach »), dans la situation piège, sans les réécrire : tue, onglet, reseau, lent, double, horloge, texte, deux, mise_en_page. |
| E2E dédié | Un test Playwright écrit pour ce scénario (tests/test_*.py). |
| unitaire | Test node:test (tests/unit/*.mjs) sur la logique ; « contrôle statique » = lecture du code (lint, recherche, contrat). |
| propriété fast-check | Test par propriétés ou par modèle : des milliers de suites d'opérations tirées au hasard, avec un invariant à tenir. Depuis le 08/12 : tests/unit/proprietes.mjs (tirages à graine, PROP_SEED pour rejouer un échec, PROP_RUNS pour multiplier les cas), sans fast-check tant qu'aucune réduction automatique n'est nécessaire ; faux serveur des tests à deux appareils : tests/unit/faux-serveur.mjs. |
| pgTAP/SQL | Test SQL sur la base locale (tests/sql), avec rôles simulés et deux transactions concurrentes. |
| Deno | Test des fonctions Edge (tests/deno) avec fetch simulé. |
| CI de nuit | Trop long ou trop large pour chaque envoi : workflow GitHub de nuit (scripts-bugs.yml, captures, sonde de prod). |
| vrai iPhone | Impossible à reproduire dans WebKit Linux : simulateur iOS en CI ou appareil réel (CallKit, son, tap unique). |

## La grille des 6 pièges (obligatoire pour toute nouvelle fonction)

Aucune fonction n'est publiée sans un test pour chacun de ces six pièges (règle du 07/12, mémoire `feedback_grille_pieges.md`). Si un piège ne s'applique pas, l'écrire dans la PR avec la raison.

| Piège | La situation | Ce qu'on exige | Comment | Famille |
|---|---|---|---|---|
| **Fermeture** | L'app est tuée par iOS, rechargée ou passée en arrière-plan au milieu d'une saisie ; une feuille est fermée par le fond. | La saisie revient, ou une confirmation est demandée. Rien n'est enregistré à moitié. | PPL_BUG=tue, PPL_BUG=onglet | F01 |
| **Réseau** | Hors ligne, réseau lent (2 à 3 s), 401 au moment d'envoyer, 5xx, refus métier (paywall_locked, rate_limited). | Le texte est gardé, le message est juste, rien n'est marqué « envoyé » à tort, la reprise passe par le même compte. | PPL_BUG=reseau, PPL_BUG=lent | F02 |
| **Deux appareils** | La même donnée modifiée, supprimée ou ajoutée sur l'iPhone et l'iPad (ou le site), synchros dans tous les ordres, une version d'avant sur l'un des deux. | Convergence, ni doublon, ni résurrection, ni perte ; l'ancien client n'efface rien. | propriété fast-check (fc.commands), PPL_BUG=deux (deux contextes Playwright sur le même compte), app_avant.sh | F03 |
| **Double toucher** | Chaque bouton touché deux fois à 80 ms ; l'action relancée ou la cible changée pendant qu'elle est en vol. | Une seule exécution, résultat appliqué à la cible d'origine, demande tardive relancée, jamais perdue. | PPL_BUG=double, fc.scheduler, deux transactions SQL | F04 |
| **Horloge** | Minuit franchi écran ouvert, 1er du mois, 31/12, changement d'heure, fuseau lointain, horloge de l'appareil décalée de ±60 s. | Dates, libellés relatifs, défis et minuteurs justes ; les minuteurs se calent sur l'heure réelle. | PPL_BUG=horloge (minuit, finmois, an, 3mois, fuseau) | F05 |
| **iPhone SE et iPad** | Écran de 320 px, texte agrandi (AX33), iPad en paysage et en Split View, site à 412 px. | Rien de coupé, rien de caché sous une barre, aucun défilement en largeur. | PPL_BUG=texte, PPL_BUG=mise_en_page, verif_ui --ux, test_textes_se.py | F06 |

## En chiffres

- **476 tests** dans 27 familles : **297 P1**, 129 P2, 50 P3.
- **État** : 178 déjà couverts, 124 en partie, 174 à faire.
- **P1** : 159 couverts, 81 en partie, 57 à faire.
- **Exigent un vrai iPhone** (ou le simulateur iOS) : 37 tests.

| Famille | Tests | P1 | Couverts | En partie | À faire |
|---|---|---|---|---|---|
| [F01. Fermeture de l'app et pertes de données](#f01) | 28 | 21 | 16 | 5 | 7 |
| [F02. Réseau, hors ligne et session expirée](#f02) | 19 | 11 | 4 | 5 | 10 |
| [F03. Deux appareils, synchro et fusion](#f03) | 34 | 33 | 27 | 5 | 2 |
| [F04. Double toucher, concurrence et réentrance](#f04) | 27 | 13 | 13 | 5 | 9 |
| [F05. Horloge, dates et fuseaux](#f05) | 27 | 12 | 11 | 2 | 14 |
| [F06. Petits écrans, texte agrandi et iPad](#f06) | 23 | 14 | 7 | 9 | 7 |
| [F07. Séance : état retenu, minuteurs et sons](#f07) | 23 | 9 | 7 | 4 | 12 |
| [F08. Règles métier, calculs et unités](#f08) | 30 | 13 | 14 | 10 | 6 |
| [F09. Saisie, textes, Unicode et import](#f09) | 23 | 10 | 10 | 6 | 7 |
| [F10. Stockage local, cycle de vie de la WebView et pont Capacitor](#f10) | 25 | 14 | 3 | 6 | 16 |
| [F11. Mises à jour à chaud (OTA), service worker et cache](#f11) | 20 | 13 | 3 | 4 | 13 |
| [F12. Comptes, authentification et changement de compte](#f12) | 15 | 9 | 4 | 4 | 7 |
| [F13. Serveur : RLS, fonctions SQL, Edge, cron et Storage](#f13) | 35 | 21 | 11 | 11 | 13 |
| [F14. Migrations et ordre de mise en production](#f14) | 7 | 5 | 4 | 2 | 1 |
| [F15. Temps réel (Realtime)](#f15) | 9 | 3 | 1 | 1 | 7 |
| [F16. Sécurité et vie privée](#f16) | 25 | 17 | 6 | 8 | 11 |
| [F17. Notifications push et VoIP](#f17) | 11 | 7 | 2 | 6 | 3 |
| [F18. Visio](#f18) | 15 | 10 | 5 | 3 | 7 |
| [F19. Natif : iOS, Android, Watch, Live Activity, Santé, médias](#f19) | 19 | 10 | 6 | 6 | 7 |
| [F20. Paiement](#f20) | 6 | 6 | 5 | 1 | 0 |
| [F21. Site coach : rendus et parité entre clients](#f21) | 9 | 9 | 6 | 2 | 1 |
| [F22. Accessibilité](#f22) | 6 | 5 | 1 | 3 | 2 |
| [F23. Geste unique et WebKit](#f23) | 6 | 5 | 3 | 1 | 2 |
| [F24. Performance et volumes](#f24) | 8 | 4 | 1 | 4 | 3 |
| [F25. Conformité App Store et Google Play](#f25) | 7 | 6 | 2 | 4 | 1 |
| [F26. Tests et CI sains](#f26) | 13 | 11 | 3 | 6 | 4 |
| [F27. Production et exploitation](#f27) | 6 | 6 | 3 | 1 | 2 |

## Les 10 tests les plus importants

| Id | Test | Pourquoi |
|---|---|---|
| SB-001 | Une saisie (champ, éditeur, feuille) est perdue quand l'app est tuée, rechargée ou la feuille fermée | Le plus grave : la perte de l'incident Elkoue, irrécupérable. |
| SB-042 | Fusion incorrecte entre deux appareils (perte, doublon, résurrection, référence pendante, donnée dérivée qui fait gagner un côté) | Aurait évité 22 bugs de synchro et les deux OTA risquées (26/10 et 06/12). |
| SB-023 | Un envoi échoue (hors ligne, lent, 401, 5xx, refus métier, jeton en cours de rafraîchissement) et le texte est perdu ou marqué envoyé | Texte gardé et rien marqué « envoyé » à tort, sur chaque envoi. |
| SB-067 | Double toucher sur un bouton d'action : exécutée deux fois (deux appels vidéo, plusieurs codes d'invitation, deux séances, double Face ID) | Deux appels, plusieurs codes, deux séances : un seul effet attendu. |
| SB-071 | Changer d'élève ou de conversation pendant un envoi : le programme de Léa (avec ses charges) part chez Tom, un message pour Tom part chez Léa | Le pire bug du site coach : le programme de Léa envoyé à Tom. |
| SB-087 | Test ou écran qui casse selon la date (UTC contre Paris, 1er du mois, février à avril de l'année suivante, 1er janvier) | Toute la suite rejouée au 1er du mois, au 31/12 et aux changements d'heure. |
| SB-113 | Textes coupés sur iPhone SE et en texte agrandi (noms d'exercice, « Entraînem/ent », pseudos, « 21 Séries » hors carte, tuiles « 54 min »…) | Plus de 30 commits de correction : la matrice SE, AX33, iPad les attrape tous. |
| SB-133 | En unilatéral avec tempo, le 2e bras ne propose plus le chrono de préparation si le 1er a été validé sans lui (état retenu à tort d'une série à l'autre) | Bug du 07/12 : l'état d'une série ne doit jamais fuir dans la suivante. |
| SB-134 | Bips 3-2-1 qui vont vite puis ralentissent : tics en retard rattrapés en rafale | Bug du 07/12 : les bips se calent sur l'heure réelle, pas sur des tics. |
| SB-231 | Ancien client (N-1) qui renvoie une donnée sans les champs nouveaux (défi sans days, bloc écrasé, charges du site effacées) | Un iPhone pas encore mis à jour ne doit rien effacer. |

<a id="f01"></a>

## F01. Fermeture de l'app et pertes de données

*Piège 1 « fermeture » : PPL_BUG=tue, PPL_BUG=onglet.* Tout ce que l'utilisateur tape doit survivre à une app tuée par iOS, à un rechargement, à une feuille fermée par le fond.

### Toutes les saisies

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-001 | Une saisie (champ, éditeur, feuille) est perdue quand l'app est tuée, rechargée ou la feuille fermée | Inventaire des champs (tools/champs) ; pour chacun : taper, puis geler le stockage sans pagehide, pagehide à 0/100/299 ms, recharger, fermer la feuille par le fond. Attendu : saisie rendue ou confirmation | toutes | vécu 06/12 (Elkoue) et 07/12 (campagne) ; externe : https://apps.apple.com/us/app/truecoach/id1439127794 (plainte TrueCoach) | P1 | piège PPL_BUG=tue + piège PPL_BUG=onglet | en partie : tests/test_pertes_0712.py, tests/test_nuit_app.py (cas vécus), tests/test_scan_aliment.py (code-barres, « Nouvel aliment », objectifs du jour, 08/12), tests/test_brouillons_1208.py (nom d'un nouvel exercice, d'un nouveau programme, mensurations, 08/12 sb-fix2) ; brouillons aussi du code coach, du commentaire du coach et d'une phase du planning (option draft de sheet, avec scope) ; tue joue aussi les écrans du faux serveur et le site du coach ; reste à faire |

### Séance passée

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-002 | Séance passée perdue quand iOS relance l'app (brouillon en sessionStorage, une saisie de retard, rien écrit en arrière-plan) | Taper des séries dans « Séance passée », copier le stockage sans pagehide, rouvrir : toutes les séries reviennent, y compris la dernière frappe | Séance passée | vécu 06/12 nuit n°6, 21, 26 (0deb0e60) | P1 | piège PPL_BUG=tue | déjà couvert par tests/unit/seance-passee.mjs, tests/test_nuit_app.py |
| SB-003 | Changer de séance type efface sans prévenir les séries déjà tapées | Taper 3 séries, changer de séance type : saisie reportée ou confirmation demandée | Séance passée | vécu 06/12 nuit n°22 (0deb0e60) | P1 | E2E dédié | déjà couvert par tests/unit/seance-passee.mjs |

### Historique

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-004 | Ouvrir puis enregistrer une séance sans rien toucher la modifie (exercices hors programme, notes, durée, heure, échauffements, second bras, charge prescrite perdus) | Propriété : pour toute séance générée, éditer puis enregistrer sans changement donne un objet identique (aller-retour identité, liste blanche de champs interdite) | Historique, Séance passée, Reprendre la dernière séance | vécu 30/09 (2ca87caf), 06/12 nuit n°23-24 (0deb0e60) | P1 | propriété fast-check | en partie : tests/unit/seance-passee.mjs (cas vécus) ; reste à faire |

### Feuilles de saisie

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-005 | Une feuille (mensurations, aliment, phase, défi) se ferme au toucher à côté ou au glissement et jette la saisie | Pour chaque feuille inscrite : taper, toucher le voile, glisser vers le bas : confirmation si changements | Mesures, Nutrition, Coach, Défis | vécu 06/12 nuit n°8 (8c5b463c) | P1 | E2E dédié | déjà couvert par tests/test_nuit_app.py |

### Messages et notes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-006 | Message au coach en cours, import collé, note d'exercice ou de série dans l'alerte perdus si iOS ferme l'app | Taper, tuer l'app (copie du stockage), rouvrir le même écran : brouillon rendu, effacé seulement après envoi ou choix | Messages, Import de programme, Notes | vécu 06/12 nuit n°9-10 (8c5b463c), 07/12 campagne (a8e607cb) | P1 | piège PPL_BUG=tue | déjà couvert par tests/unit/nuit-app.mjs, tests/test_pertes_0712.py (note interrompue montrée au retour depuis le 08/12) |

### Bilan de fin

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-007 | Notes du bilan de fin raccourcies : enregistrement différé de 300 ms, rien vidé à visibilitychange ni pagehide | Taper, passer en arrière-plan à 0, 100 et 299 ms puis tuer : texte complet | Bilan de séance | vécu 07/12 campagne (a8e607cb) | P1 | piège PPL_BUG=onglet + piège PPL_BUG=tue | déjà couvert par tests/test_pertes_0712.py |

### Coach (app)

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-008 | Consigne d'un programme intégré et brouillon de l'écran Envoyer perdus au retour arrière | Écrire une consigne, retour arrière, revenir : consigne gardée | Coach › Envoyer un programme | vécu 03/11 coach V1 (55564fc6) | P1 | piège PPL_BUG=tue | à faire |

### Séance en cours

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-009 | Séance active perdue ou faussée si le processus WebView est tué (minuteur, séries cochées, superset, technique) | Pendant une séance : recharger à froid à chaque étape ; minuteur recalculé depuis l'horodatage, séries cochées et ordre gardés | Séance, Superset, Intensification | externe : https://github.com/ionic-team/capacitor/issues/7793 | P1 | piège PPL_BUG=tue | en partie : tests/test_superset.py, tests/test_intensif.py, tests/test_prise_ordre.py (reprise après fermeture) ; reste à faire |
| SB-010 | Interruption (appel, centre de contrôle) au milieu de l'enregistrement d'une séance : opération perdue ou rejouée deux fois | visibilitychange (hidden) puis pagehide pendant le fetch d'enregistrement ; au retour : l'opération est en file et part une seule fois | Fin de séance, synchro | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P1 | piège PPL_BUG=onglet + piège PPL_BUG=reseau | à faire |
| SB-011 | Geste de retour iOS pendant une saisie : écran quitté sans garder la saisie | XCUITest : balayer depuis le bord gauche pendant une séance ; brouillon gardé ou confirmation | Séance | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P2 | vrai iPhone | à faire |
| SB-012 | Séance active jamais poussée au serveur : perdue si l'app est désinstallée ou le stockage vidé | Séance non terminée ; vérifier un brouillon serveur toutes les N secondes, vider le stockage, reprise depuis le serveur | Séance, synchro | externe : aide Hevy (vue par recherche) | P2 | E2E dédié | à faire |

### Bilans (élève)

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-013 | Bilan rempli hors ligne et brouillons de bilan effacés quand la session finit hors de l'app : le coach ne reçoit rien | Remplir hors ligne, finir la session ailleurs, revenir : file d'envoi et brouillons gardés pour le même compte | Bilans, file d'envoi | vécu 06/12 nuit n°1 et 34, bloquant (0deb0e60, c771cc9e) | P1 | piège PPL_BUG=tue + piège PPL_BUG=reseau | déjà couvert par tests/unit/checkins-eleve.mjs, tests/unit/nuit-app.mjs |
| SB-014 | Envoi d'une vidéo de bilan arrêté par la sortie de l'app ou par « Enregistrer » touché trop tôt | Lancer l'envoi, arrière-plan 5 s, retour : envoi repris ou remis en file ; « Enregistrer » pendant l'envoi ne l'arrête pas | Bilans média | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P2 | piège PPL_BUG=onglet | à faire |
| SB-015 | Plusieurs vidéos à envoyer : envoyées une par une, l'échec de l'une annule les autres | Sélectionner 3 vidéos : file avec progression, un échec n'annule pas les autres | Bilans média | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P2 | E2E dédié | à faire |

### Site coach : éditeurs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-016 | Séances préparées et jamais envoyées perdues à la fermeture de la fenêtre (état seulement en mémoire) | Préparer 3 séances, fermer l'onglet, rouvrir : brouillons proposés à la reprise | Site coach › Programme | vécu 06/12 incident Elkoue, irrécupérable (9ae2a6de) | P1 | piège PPL_BUG=tue | déjà couvert par tests/test_coach_web_brouillons.py, tests/unit/coach-web-drafts.mjs |
| SB-017 | Message ou commentaire de séance perdu au rechargement de l'onglet (Safari iPad ne prévient pas) | Taper, recharger, revenir : texte rendu | Site coach › Messages, Commentaires | vécu 07/12 campagne (a8e607cb) | P1 | piège PPL_BUG=tue | déjà couvert par tests/test_coach_web_textes.py |
| SB-018 | Deux onglets : brouillon effacé dans B mais affiché « enregistré » dans A, fermeture de A plus confirmée ; deux onglets écrivent la même clé | Deux pages du même contexte sur le même brouillon : événement storage écouté, conflit signalé, rien perdu en silence | Site coach, brouillons | vécu 06/12 relecture (9ae2a6de) ; externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | E2E dédié | déjà couvert par tests/test_coach_web_brouillons.py |
| SB-019 | « Reprendre » écrase sans demander l'éditeur ouvert sur un autre brouillon ; plan diète jamais enregistré impossible à reprendre | Éditeur ouvert sur X, reprendre Y : confirmation et enregistrement forcé de X ; reprendre un plan diète neuf depuis un autre plan | Site coach › Brouillons, Plans diète | vécu 06/12 relecture (9ae2a6de) | P1 | E2E dédié | déjà couvert par tests/test_coach_web_brouillons.py |

### Site coach : session

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-020 | Session expirée, inactivité de 30 min ou fin de session forcée : écran vidé avec la réponse et le brouillon | Taper, expirer le jeton (sans « Rester connecté »), attendre l'inactivité : texte gardé et rendu après reconnexion | Site coach, Bilans, Programme | vécu 25/11 audit M3 (c9f50d35), 07/12 restes (3bfee072) | P1 | piège PPL_BUG=tue + piège PPL_BUG=horloge | en partie : tests/unit/coach-web-drafts.mjs (jeton refusé) ; reste à faire |
| SB-021 | Session supprimée côté serveur (session unique, inactivité) : effet seulement au rafraîchissement suivant, brouillon jeté | Supprimer la ligne auth.sessions : déconnecté au plus tard à l'expiration du JWT, brouillon local gardé | Site coach, Compte | externe : https://supabase.com/docs/guides/auth/sessions | P1 | pgTAP/SQL + E2E dédié | à faire |

### Site coach : iPad

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-022 | Sur iPad (site embarqué), les brouillons vont en sessionStorage de la WebView, perdus à la fermeture alors que le texte dit « gardé » | Jouer le test de brouillon dans l'hôte iPad (dist/coach), tuer, rouvrir : brouillon rendu | Mode coach iPad | vécu 06/12 relecture (a1830684) | P1 | piège PPL_BUG=tue | en partie : tests/unit/coach-ipad.mjs ; reste à faire |

### Premier lancement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-442 | Questions du premier lancement : app tuée à la 2e question, au niveau ou sur le résultat, tout reprend à la 1re | Tuer à chaque étape (lieu, fréquence, niveau, résultat, silhouette) : la même étape revient, réponses cochées, « Retour » intact, rien d'appliqué avant « Commencer » ; brouillon lu avec une liste blanche (chemin rejoué dans l'ordre, 24 h au plus) | Premier lancement | vécu 10/12, chasse premier lancement (8f1d3772) | P1 | E2E dédié + unitaire | déjà couvert par tests/test_premier_lancement_tue.py, tests/unit/onboarding.mjs, tests/test_premier_lancement.py |
| SB-443 | Bienvenue remontrée après un choix fait, ou perdue avant (app tuée) | Tuée sur Bienvenue : elle revient ; après « Commencer sans compte » puis tuée : jamais deux fois, les questions suivent | Bienvenue, Compte | chasse du 10/12, sans bug | P1 | E2E dédié | déjà couvert par tests/test_premier_lancement_tue.py, tests/test_compte.py (t_welcome, t_code) |
| SB-444 | « Commencer » puis app tuée : questions reposées, choix perdu, ou visite jamais montrée ; tuée pendant la visite : visite qui revient en boucle | Tuée dans l'instant de « Commencer » : programme, matériel et objectif gardés, pas de questions, visite au lancement suivant ; tuée à l'étape 2 de la visite : ni visite ni questions ensuite (Réglages › Revoir la visite) | Premier lancement, Visite guidée | chasse du 10/12, sans bug | P1 | E2E dédié + piège PPL_BUG=tue | déjà couvert par tests/test_premier_lancement_tue.py, tests/test_tuto.py |
| SB-445 | Mini-visite de la première séance tuée : séance perdue, ou bulle remontrée à chaque lancement | Bulle de la séance ouverte, app tuée : séance restaurée, bulle pas remontrée | Visite guidée, Séance | chasse du 10/12, sans bug | P2 | E2E dédié | déjà couvert par tests/test_premier_lancement_tue.py |
| SB-446 | Brouillon des questions qui survit à la sortie : questions reposées à qui a déjà choisi, ou écran cassé par un brouillon illisible | Plus tard, « J'ai déjà un programme », reprise (Sur mesure), Commencer : brouillon jeté ; séances déjà là (import, compte retrouvé) : brouillon ignoré ; brouillon illisible, périmé ou piégé : 1re question, sans erreur | Premier lancement | chasse du 10/12 (avec SB-442) | P2 | E2E dédié + unitaire | déjà couvert par tests/test_premier_lancement_tue.py, tests/unit/onboarding.mjs |
| SB-447 | Code cadeau MDLF perdu si l'app ou l'onglet est tué pendant la saisie (le temps d'aller le copier dans Mail) | Saisie dans « J'ai un code », rechargement : code rendu à la réouverture de la feuille, brouillon jeté à sa fermeture | Abonnement | vécu 10/12, piège PPL_BUG=tue sur tests/test_payant.py t_achat (8f1d3772) | P2 | piège PPL_BUG=tue + E2E dédié | déjà couvert par tests/test_payant.py (t_achat) |

<a id="f02"></a>

## F02. Réseau, hors ligne et session expirée

*Piège 2 « réseau » : PPL_BUG=reseau, PPL_BUG=lent.* Chaque envoi rejoué hors ligne, lent, en 401, en 5xx et en refus métier : texte gardé, message juste, rien marqué envoyé à tort.

### Tous les envois

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-023 | Un envoi échoue (hors ligne, lent, 401, 5xx, refus métier, jeton en cours de rafraîchissement) et le texte est perdu ou marqué envoyé | Matrice des états réseau sur chaque envoi : texte gardé, message juste, reprise sous le même compte, rien marqué envoyé à tort | toutes | vécu 06/12 nuit n°4-5 (5e0111e9), 27/10 (fd9e3af0) ; externe : https://top10.owasp.org/2025 | P1 | piège PPL_BUG=reseau + piège PPL_BUG=lent | en partie : tests/test_coach_web_nuit.py (401 sur le site) ; reste à faire |

### Tous les appels

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-024 | Réponses fautées au hasard (500, 502, 503, 429, délai dépassé, réponse tronquée, HTML au lieu de JSON) | page.route sur /rest/v1 qui tire une de ces 7 réponses pendant le parcours principal : aucune pageerror, aucun écran bloqué | toutes | externe : https://top10.owasp.org/2025 ; https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié + CI de nuit | à faire |
| SB-025 | Portail captif : réponse 200 en HTML pour un appel API | route.fulfill(200, '<html>login</html>') : erreur gérée, mode hors ligne | toutes | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | E2E dédié | à faire |
| SB-026 | Supabase indisponible plusieurs minutes (pause, maintenance) | Toutes les requêtes en 503 pendant 5 min : app utilisable hors ligne, resynchronisation ensuite | toutes | externe : https://github.com/supabase/supabase/issues/44125 (titre seulement) | P2 | E2E dédié | à faire |
| SB-027 | Réseau intermittent (bascule toutes les 2 s) pendant la synchro : doublons ou opérations perdues | set_offline vrai/faux toutes les 2 s pendant 60 s avec 100 opérations en file : 100 côté serveur, 0 en file, 0 doublon | Synchro | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P1 | piège PPL_BUG=reseau + CI de nuit | à faire |
| SB-028 | Réessai après délai dépassé alors que le serveur avait écrit : écriture en double | Latence de 35 s sur la réponse seulement, puis réessai : une seule ligne (clé d'idempotence) | Synchro, envois | externe : https://top10.owasp.org/2025 ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | piège PPL_BUG=lent + Toxiproxy | en partie : séances (upsert sur (user_id, id), identifiant posé par l'appareil ; réponse perdue rejouée sans doublon : tests/unit/deux-appareils.mjs, tests/unit/bugs-synchro.mjs SB-437, SB-461) ; reste les autres envois (messages, bilans) |

### Paiement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-029 | « paywall_locked » pris pour une panne réseau : séance refusée marquée envoyée, ou renvoyée sans fin | Réponse paywall_locked puis rate_limited sur l'envoi d'une séance : séance gardée « non envoyée », message juste, aucun renvoi en boucle | Synchro, Payant | vécu 28/10 (5f9bf6f7), 30/11 Android M2 (a49ad6fa) | P1 | E2E dédié | déjà couvert par tests/test_payant.py, tests/unit/access.mjs |

### Programmes reçus

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-030 | « Pas d'Internet » affiché pour un programme seulement en cache incomplet | Programme en métadonnées seules, réseau présent : chargement, pas de faux hors ligne | Coach › Programme reçu | vécu 27/10 (fd9e3af0) | P1 | piège PPL_BUG=reseau | à faire |

### Santé

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-031 | Une lecture de Santé en échec est gardée 5 min en cache (« Aucune pesée ») | Pont natif qui échoue une fois puis répond : la 2e lecture repart au natif | Pesées, Santé | vécu 24/10 (3c25a1db) | P1 | unitaire | déjà couvert par tests/unit/run.mjs |

### Partage coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-032 | Premier envoi des pesées au coach raté hors ligne et jamais retenté | Cocher le partage hors ligne, revenir en ligne : pesées envoyées une fois | Partager avec mon coach | vécu 31/10 (0c82bdd2) | P1 | piège PPL_BUG=reseau | en partie : tests/unit/coach-share.mjs ; reste à faire |

### Comptes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-033 | Renouvellement du jeton traité comme un changement de compte : liste « Ordinateurs reliés » vidée, « Retirer » sans effet | Déclencher TOKEN_REFRESHED pendant l'écran : liste intacte, actions qui marchent | Relier un ordinateur | vécu 26/11 (4028f836) | P1 | E2E dédié | déjà couvert par tests/test_photos_web.py |
| SB-034 | Jeton expiré pendant une nuit hors ligne puis retour en ligne avec une file d'écritures : 401 avalés | File de 20 opérations, JWT expiré : un seul rafraîchissement puis 20 écritures, aucun 401 avalé | Synchro, Auth | externe : https://supabase.com/docs/guides/auth/sessions | P1 | piège PPL_BUG=reseau + piège PPL_BUG=horloge | à faire |

### Synchro

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-035 | Séance terminée avec réponse 500, 503 ou délai dépassé : tout est perdu | Séance gardée en file locale, visible « non synchronisée », partie au retour du réseau | Fin de séance | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P1 | piège PPL_BUG=reseau | en partie : tests/unit/sync.mjs ; reste à faire |

### Listes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-036 | Liste vide et liste en erreur affichées pareil (« rien ») : l'utilisateur croit ses données perdues | Réponse [] contre erreur : « aucune séance » et « impossible de charger » avec Réessayer | Historique, Coach, Social | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | E2E dédié | à faire |

### Messages

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-037 | Message envoyé hors ligne : « envoi en cours » pour toujours | Hors ligne, envoyer, revenir en ligne : « envoyé », ou « échec, réessayer » si refus définitif | Messages coach, Commentaires | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P2 | piège PPL_BUG=reseau | à faire |

### Démarrage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-038 | Démarrage à froid sans réseau lent : l'écran de lancement attend un fetch | set_offline avant goto : accueil utilisable en moins de 2 s avec les données locales | Démarrage | externe : https://www.developsense.com/resource/htsm.pdf | P2 | piège PPL_BUG=reseau | en partie : tests/test_lot1.py ; reste à faire |

### Erreurs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-039 | Message d'erreur en anglais brut, « undefined » ou « [object Object] » | Relever tous les textes d'erreur affichés pendant le fuzz réseau : français, lisibles, avec une action | toutes | externe : https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié + CI de nuit | à faire |
| SB-040 | Détail Postgres affiché à l'écran (« relation », « violates », SQLSTATE) | Forcer un 500 de PostgREST : aucun de ces mots visibles | toutes | externe : https://top10.owasp.org/2025 | P2 | E2E dédié | à faire |

### Site coach : hors ligne

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-041 | Page hors ligne du site coach cassée (net::ERR_FAILED) : offline.html redirigé en 308 par cleanUrls | Site installé, passer hors ligne, naviguer : page hors ligne servie malgré la redirection | Site coach installable | vécu 07/12 prod (a8e607cb) | P1 | E2E dédié | déjà couvert par tests/test_coach_web_installer.py, tests/unit/coach-web-installer.mjs |

<a id="f03"></a>

## F03. Deux appareils, synchro et fusion

*Piège 3 « deux appareils » : test par propriétés (fc.commands), deux contextes Playwright.* Opérations aléatoires sur A et B, synchros entrelacées : convergence, ni doublon, ni résurrection, ni perte, ni référence pendante.

### Synchro des programmes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-042 | Fusion incorrecte entre deux appareils (perte, doublon, résurrection, référence pendante, donnée dérivée qui fait gagner un côté) | Générateur fc.commands : ajouter, supprimer, renommer, archiver, déplacer, séance hors ligne, masquer, Annuler, import, sur A et B ; synchros dans tous les ordres ; invariants de convergence | Synchro, Programmes, Séances | vécu 26/10 à 07/12 (22 bugs) ; externe : https://itunes.apple.com/us/rss/customerreviews/id=464254577/sortby=mostrecent/json | P1 | propriété fast-check + piège PPL_BUG=deux + CI de nuit | en partie : tests/unit/sync.mjs, tests/unit/sync-trois-voies.mjs (cas vécus), piège PPL_BUG=deux (séances, depuis le 08/12), tests/unit/deux-appareils.mjs (T03, 08/12 : séances, exercices, programmes, séances types, réglages, hors ligne, horloge décalée, synchros dans tous les ordres et en même temps, changement de compte ; convergence, ni perte, ni résurrection, ni doublon, ni envoi en boucle) ; reste masquer et import dans le modèle, et les bugs SB-434 à SB-440 (corrigés sur sb-vague2-synchro) |
| SB-043 | Exercice ajouté sur l'iPad disparaît dès qu'une séance est faite hors ligne sur l'iPhone (« le plus récent gagne » sans base) | A ajoute un exercice, B hors ligne fait une séance, synchro : l'exercice reste | Synchro | vécu 06/12 nuit n°2, 07/12 erreur 50 (e822c193, da726761) | P1 | propriété fast-check | déjà couvert par tests/unit/sync-trois-voies.mjs |
| SB-044 | Exercice supprimé ici, programme retiré de « Mes programmes », programme supprimé ou renommé sur l'iPad : revient | Supprimer sur A, synchro A puis B : jamais de retour (archived et name dans la base) | Synchro, Mes programmes | vécu 06/12 audit RSSI M1-M2 (c771cc9e), 07/12 N8 (5c0d27c0) | P1 | propriété fast-check | déjà couvert par tests/unit/sync-trois-voies.mjs, tests/unit/nuit-app.mjs |
| SB-045 | Séances d'un programme (sessions, customSessions) supprimées d'un côté reviennent ou se perdent ; exercices orphelins | Supprimer une séance type sur A, modifier sur B : règle unique, aucun orphelin | Synchro | vécu 07/12 audit RSSI majeur 1 (7888bfbd) | P1 | propriété fast-check | déjà couvert par tests/unit/sync-trois-voies.mjs |
| SB-046 | Base de fusion périmée (version d'avant lancée entre-temps) : exercice ressuscité | Base non liée à l'empreinte du profil : la rejeter | Synchro | vécu 07/12 audit RSSI majeur 2 (7888bfbd) | P1 | propriété fast-check | déjà couvert par tests/unit/sync-trois-voies.mjs |
| SB-047 | Séance faite hors ligne dans une séance type supprimée ailleurs : affichée sous sa clé brute « s… » | Invariant : toute clé référencée existe ou est retirée avec son nom | Historique, Synchro | vécu 07/12 N8 bis (5c0d27c0) | P1 | propriété fast-check | déjà couvert par tests/unit/sync-trois-voies.mjs |

### Premier lien

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-048 | Premier lien d'un appareil non vierge : exercices doublés (6 deviennent 12, ids aléatoires), programmes créés écrasés par le compte | Appareil avec programme perso, ppl par défaut, réglages ; relier à un compte existant : pas de doublon, rien écrasé sans question | Compte, Synchro | vécu 06/12 nuit n°31 (e822c193), audit RSSI B1 (c771cc9e) | P1 | propriété fast-check + E2E dédié | déjà couvert par tests/unit/nuit-app.mjs, tests/unit/sync-trois-voies.mjs |
| SB-435 | Appareil déjà relié au compte mais sans séance ni programme créé, traité comme un appareil neuf : le compte écrase l'exercice ajouté, réglé ou supprimé ici | A sans séance ajoute un exercice, B change un réglage : l'exercice reste (« vierge » seulement au premier lien) | Synchro, Programme | vécu 08/12, trouvé par les scripts bugs T03 (tests/unit/deux-appareils.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/deux-appareils.mjs (corrigé, publié le 09/12) |

### Empreintes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-049 | Une métadonnée locale (version, ordre posé au chargement, records recalculés, défi « +10 ») fait compter la donnée « modifiée ici » et gagner l'appareil | Propriété : une migration douce ou une donnée dérivée ne change jamais l'empreinte de conflit | Synchro, Défis, Records | vécu 27/10 (3ec58264), 30/10 (c4bb647c), 31/10 (308f2209), 24/11 défis B1 (3f5c2cd6) | P1 | propriété fast-check | déjà couvert par tests/unit/sync.mjs, tests/unit/defis.mjs |
| SB-050 | Changement du format de l'empreinte entre deux versions : à la 1re synchro après la mise à jour, séances écrasées et supprimées ressuscitées | Rejouer la synchro avec des empreintes de l'ancien format : comptées « inchangé » | Synchro, OTA | vécu 26/10 OTA 605aa68 (bfbfee3f) | P1 | unitaire | déjà couvert par tests/unit/sync.mjs |

### Profil

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-051 | Profil de plus de 900 Ko : l'iPhone gagne à chaque synchro (comparaison sur la forme locale, pas sur la forme envoyée) | Profil > 900 Ko sur A, réglage changé sur B : B gagne | Synchro du profil | vécu 06/12 nuit n°36 (e822c193) | P1 | unitaire | déjà couvert par tests/unit/nuit-app.mjs |
| SB-052 | Compte sans profil et deux appareils qui synchronisent en même temps : profil du premier écrasé (23505 pas relu) | Deux créations simultanées : le second relit et refusionne | Synchro du profil | vécu 06/12 nuit n°40 (e822c193) | P1 | unitaire + pgTAP/SQL | déjà couvert par tests/unit/nuit-app.mjs |
| SB-436 | Réglage changé sur un appareil (objectif de la semaine, unité, repos par défaut) annulé par l'autre, qui a seulement fait une séance ou changé un exercice avant de synchroniser | B change l'objectif, A fait une séance hors ligne : l'objectif de B reste (réglages à trois voies avec la base) | Synchro, Réglages | vécu 08/12, trouvé par les scripts bugs T03 (tests/unit/deux-appareils.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/deux-appareils.mjs (corrigé, publié le 09/12) |
| SB-462 | Muscles d'un exercice rétablis (« Rétablir ») ou changés sur un appareil pendant que l'autre change autre chose du profil : à la synchro, les choix par nom d'exercice (exerciseMuscles, exerciseMusclesSecondary, exerciseEquip) étaient réunis sans base, le choix rétabli revenait et le choix fait sur l'autre appareil était annulé par l'ancienne valeur gardée ici (carte des muscles, Progrès › Muscles faux) | A rétablit Curl marteau hors ligne, B change les muscles de Dips : Curl marteau reste rétabli, Dips garde le choix de B, sur les deux appareils ; dernier choix rétabli (clé retirée du profil) : il ne revient pas (fusion à trois voies nom par nom avec la base commune, mergeProfileDicts) | Synchro, Muscles, Progrès | vécu 10/12, chasse historique et réseau (tests/unit/bugs-synchro.mjs) | P1 | unitaire + propriété | déjà couvert par tests/unit/bugs-synchro.mjs (SB-462), tests/unit/deux-appareils.mjs (opération « muscles ») ; une version d'avant garde l'ancienne règle (réunion). Limite connue : le dernier matériel retiré (exerciseEquip, clé alors absente du profil) peut revenir d'un appareil qui n'a rien changé, parce que l'absence de cette clé n'est pas un choix (une version d'avant le 16/11 ne la connaît pas) ; un matériel gardé quand une telle version réécrit le profil (audit du 10/12) |

### Séances

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-053 | Séance masquée aux abonnés redevient visible à cause d'une ancienne correction hors ligne de l'autre appareil (champ fusionné sans date) | Masquer sur A, vieille correction sur B, synchro : reste masquée | Social, Synchro | vécu 06/12 nuit n°35 (e822c193) | P1 | propriété fast-check | déjà couvert par tests/unit/nuit-app.mjs |
| SB-054 | Plus de 1 000 séances : une séance sautée pour toujours à la 1re synchro (pagination par décalage) | Insérer pendant la lecture paginée : curseur (date, id), rien sauté | Synchro | vécu 06/12 nuit n°37 (e822c193) ; externe : https://github.com/orgs/supabase/discussions/3765 | P1 | unitaire + pgTAP/SQL | déjà couvert par tests/unit/nuit-app.mjs |
| SB-055 | Séance enregistrée pendant une synchro en cours : envoyée seulement au prochain déclencheur | Enregistrer pendant une synchro en vol : nouvelle synchro à la fin | Synchro | vécu 06/12 nuit n°32 (e822c193) | P1 | unitaire | déjà couvert par tests/unit/nuit-app.mjs |
| SB-056 | Séance terminée hors ligne sur A, modifiée en ligne sur B : doublon ou résultat aléatoire | A hors ligne termine, B modifie une série, A revient : déterministe, sans doublon | Synchro | externe : https://www.developsense.com/resource/htsm.pdf | P1 | propriété fast-check + Toxiproxy | déjà couvert par tests/unit/deux-appareils.mjs (T03) |
| SB-057 | Opérations en file rejouées dans le désordre (supprimer avant créer) | Permutations de la file : état serveur = application séquentielle du journal | Synchro | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | propriété fast-check | en partie : tests/unit/deux-appareils.mjs (T03 : synchros dans un ordre au hasard, deux en même temps ; réponses perdues dès la correction de SB-437) ; reste la permutation de la file d'envoi elle-même |
| SB-058 | Historique qui disparaît après déconnexion, réinstallation ou changement d'appareil | 500 séances, toutes les opérations de compte : même nombre et même empreinte SHA-256 | Compte, Synchro | externe : https://itunes.apple.com/us/rss/customerreviews/id=464254577/sortby=mostrecent/json | P1 | E2E dédié + CI de nuit | en partie : tests/unit/sync.mjs ; reste à faire |
| SB-434 | Séance supprimée sur un appareil qui revient, parce que l'autre appareil n'a fait que renoter ses records (donnée dérivée) | A supprime une séance pendant que B la renvoie avec d'autres records : elle ne revient pas (empreinte sans records comparée, applyRemoteSessions) | Synchro, Records | vécu 08/12, trouvé par les scripts bugs T03 (tests/unit/deux-appareils.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/deux-appareils.mjs (corrigé, publié le 09/12) |
| SB-437 | Réponse perdue après l'écriture du serveur (réseau coupé) : la séance supprimée ensuite revient, une correction faite ensuite est écrasée par la version du compte | Faux serveur qui écrit puis coupe la réponse : envoi noté avant la requête (meta.inflight), suppression et correction gardées | Synchro | vécu 08/12, trouvé par les scripts bugs T03 (tests/unit/deux-appareils.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/deux-appareils.mjs (corrigé, publié le 09/12) |
| SB-438 | Deux synchros en même temps : l'appareil qui reçoit une séance la renote et la renvoie pour ses seuls records, d'après la copie d'avant la correction faite sur l'autre appareil : la correction est écrasée | A corrige, A et B synchronisent ensemble, B renote : la correction reste (séance reçue jamais renvoyée pour ses seuls records, ou envoi conditionné côté serveur) | Synchro, Records | vécu 08/12, trouvé par les scripts bugs T03 (tests/unit/deux-appareils.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/deux-appareils.mjs (corrigé, publié le 09/12) |
| SB-439 | Envoi du profil écrit par le serveur mais réponse perdue (réseau coupé), puis l'autre appareil écrit par-dessus : à la fusion suivante, les changements de cet appareil passent pour faits ailleurs et un exercice supprimé ici revient | Faux serveur qui perd la réponse du profil, deux synchros en même temps : l'exercice supprimé ne revient pas | Synchro, Programme | vécu 08/12, trouvé par les scripts bugs T03 (tests/unit/deux-appareils.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/deux-appareils.mjs (corrigé, publié le 09/12) |
| SB-440 | Même exercice changé sur les deux appareils, champs différents (séries sur l'iPad, repos sur l'iPhone, champ d'une version plus récente) : l'exercice entier du gagnant efface le changement de l'autre | Changer deux champs différents du même exercice sur A et B, synchro : les deux restent (fusion champ par champ avec la base, merge3Exercise) | Synchro, Programme | vécu 08/12, trouvé par les scripts bugs T05 (tests/unit/version-avant.mjs) | P1 | propriété fast-check | déjà couvert par tests/unit/bugs-synchro.mjs, tests/unit/sync-trois-voies.mjs (corrigé, publié le 09/12 ; une version d'avant le 09/12 garde l'ancienne règle) |
| SB-453 | Deux séances de la même séance type à la même date (séances passées ajoutées le même jour, datées à midi pile), reçues dans un ordre différent sur chaque appareil : « dernière charge » proposée, dernière séance reprise et ordre de l'historique différents sur l'iPhone et l'iPad, profils qui ne convergent jamais et profil entier renvoyé à chaque synchro (aller-retour sans fin, quota Supabase) ; reste possible entre un appareil d'avant ce correctif et un à jour, le temps de la mise à jour (champs dérivés comptés dans l'empreinte du profil : les en sortir est une piste, décision à prendre) | A et B ajoutent chacun une séance jambes à la même date, synchros : même dernière charge, même dernière séance reprise, même historique, plus aucune écriture une fois convergés (départage par identifiant, newestFirst, aussi après une séance finie) | Synchro, Séances, Records | vécu 09/12, trouvé par les scripts bugs T05 la nuit (run 48306436399, graine 1388419962) | P3 | unitaire + propriété | déjà couvert par tests/unit/bugs-synchro.mjs (SB-453), tests/unit/deux-appareils.mjs (T03 compare les champs dérivés entre deux appareils de cette version) |
| SB-461 | Séance supprimée, suppression écrite par le serveur mais réponse perdue (réseau coupé), puis séance restaurée ici (« Annuler » du toast, Supprimés récemment) avant la synchro suivante : la synchro relit sa propre suppression comme faite ailleurs et retire de nouveau la séance restaurée, en silence | Faux serveur qui écrit la suppression puis perd la réponse, restaurer, synchros : la séance reste sur les deux appareils et revit sur le serveur (suppression notée avant la requête, meta.inflightDel) | Synchro, Historique, Supprimés récemment | vécu 10/12, chasse historique et réseau (tests/unit/bugs-synchro.mjs) | P1 | unitaire + propriété | déjà couvert par tests/unit/bugs-synchro.mjs (SB-461), tests/unit/deux-appareils.mjs (règle « séance restaurée ») |

### Annuler et import

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-059 | Importer une sauvegarde puis « Annuler » écrase les corrections pas envoyées et ressuscite des séances ; aliment remis par Annuler re-supprimé | Import + Annuler, puis synchro : état de synchro restauré avec les données ; aliment remis = nouvel identifiant | Import, Nutrition | vécu 06/12 nuit n°33 et 38 (e822c193) | P1 | unitaire | déjà couvert par tests/unit/nuit-app.mjs |

### Comptes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-060 | Reconnexion au même compte après une session finie ailleurs : corrections écrasées, séance supprimée ressuscitée | Finir la session ailleurs, se reconnecter : état de synchro gardé | Compte, Synchro | vécu 25/10 (a10adacd) | P1 | unitaire | déjà couvert par tests/unit/sync.mjs |
| SB-061 | Synchro commencée avant un effacement, un import ou un changement de compte qui fusionne quand même | Numéro de génération : une synchro en vol est invalidée | Synchro | vécu 25/10 (25eb0fb4) | P1 | unitaire | déjà couvert par tests/unit/sync.mjs |

### Nutrition

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-062 | Un 2e appareil efface l'historique de diète vu par le coach (remplacement global) ; « le plus récent gagne » trompé par l'horloge du PC | Deux appareils écrivent des jours différents : fusion jour par jour côté serveur, arbitrage à l'heure du serveur | Suivi diète, Site coach | vécu 19/11 (403afbd6), 25/11 audit B1 (64874de9) ; externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P1 | pgTAP/SQL + propriété fast-check | déjà couvert par tests/sql/suivi_diete_test.sql, tests/unit/coach-web-diete-sync.mjs |

### Site coach et app

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-063 | Ordinateur et app modifient le même programme presque en même temps : chacun écrase l'autre | Site et app modifient deux champs différents : les deux survivent (fusion par champ) | Programme, Site coach | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P1 | E2E dédié | à faire |
| SB-064 | Brouillon de programme ouvert sur deux onglets, enregistré deux fois : le second écrase | Enregistrer A puis B : B reçoit un avertissement de version | Site coach | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | E2E dédié | en partie : tests/sql/bilan_modele_version_test.sql (modèles de bilan) ; reste à faire |

### PWA et onglet

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-065 | PWA installée et onglet Safari ouverts en même temps sur la même séance | Deux contextes avec le même storage_state : convergence après synchro | Séance, Synchro | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | E2E dédié | à faire |

### Montre

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-066 | Montre et téléphone : séries déjà enregistrées perdues, la version du téléphone écrase celle de la montre | Modèle fc.commands sur deux répliques (téléphone, montre) avec messages en double et dans le désordre : aucune série cochée perdue | Apple Watch | externe : https://itunes.apple.com/us/rss/customerreviews/id=464254577/sortby=mostrecent/json ; https://itunes.apple.com/us/rss/customerreviews/id=1458862350/sortby=mostrecent/json | P1 | propriété fast-check | en partie : tests/unit/companions.mjs ; reste à faire |

<a id="f04"></a>

## F04. Double toucher, concurrence et réentrance

*Piège 4 « double toucher » : PPL_BUG=double, fc.scheduler, deux transactions SQL.* Une action en vol redéclenchée ou dont la cible change : une seule exécution, résultat appliqué à la cible d'origine, demande tardive relancée.

### Toutes les actions

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-067 | Double toucher sur un bouton d'action : exécutée deux fois (deux appels vidéo, plusieurs codes d'invitation, deux séances, double Face ID) | Chaque toucher refait 80 ms après au même point : un seul effet, une seule ligne en base | Visio, Coach, Coffre, Fin de séance | vécu 30/11 visio (95e15182), 03/11 (55564fc6), 01/11 coffre (c15607c3) ; piège double du 08/12 (chrono d'effort qui change de sens sous le doigt, « Plus tard » et « Retirer » qui prenaient aussi la ligne suivante, social_enable envoyé deux fois) ; externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | piège PPL_BUG=double + pgTAP/SQL | en partie : piège PPL_BUG=double chaque nuit ; bouton du chrono inactif 400 ms après un changement de sens (js/features/effort.js), holdAction (js/app/actions.js) pour les lignes qui bougent sous le doigt, garde socialEnabling (08/12 sb-fix2) ; pgTAP à faire |
| SB-068 | Réseau lent : bouton recliqué, requêtes en double | Latence 2 s, cliquer 3 fois sur Enregistrer : une requête, bouton désactivé pendant l'envoi | toutes | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html ; https://www.developsense.com/resource/htsm.pdf | P2 | piège PPL_BUG=lent + piège PPL_BUG=double | à faire |
| SB-069 | Bouton ou icône qui « ne fait rien » au toucher | Chaque élément cliquable visible déclenche un changement (navigation, DOM ou requête) en moins de 1 s | toutes | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | E2E dédié + CI de nuit | à faire |
| SB-070 | Monkey test : clics, saisies et défilements au hasard trouvent une erreur JS | gremlins.js 2.2.0 avec graine fixe sur chaque écran : échec à la première pageerror | toutes | externe : https://github.com/marmelab/gremlins.js | P3 | CI de nuit | à faire |

### Site coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-071 | Changer d'élève ou de conversation pendant un envoi : le programme de Léa (avec ses charges) part chez Tom, un message pour Tom part chez Léa | Changer de cible pendant chaque action asynchrone : résultat appliqué à la cible d'origine | Site coach › Programme, Messages | vécu 06/12 nuit n°11-12, bloquant (5e0111e9) | P1 | E2E dédié + propriété fast-check | déjà couvert par tests/test_coach_web_nuit.py |

### Relectures

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-072 | Demande faite pendant une lecture ou un envoi en cours perdue (« déjà en cours » sans relance) : coachRefresh, envoi, appel qui ne sonne pas, réglage VoIP ignoré | fc.scheduler : redemander pendant l'action en vol ; la demande tardive repart à la fin | Coach, Visio, VoIP | vécu 27/10 (73fd5aad), 06/11 (d46b750a), 07/12 visio n°6 et 8 | P1 | propriété fast-check | en partie : tests/unit/visio-voip.mjs ; reste à faire |

### Coach (app)

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-073 | Relecture de « ma forme » qui écrase l'envoi en attente (lecture et écriture sans ordre) | Lancer l'envoi puis une relecture qui revient avant : envoi gardé | Accord du mot coach | vécu 23/11 (e90471c8) | P1 | propriété fast-check | déjà couvert par tests/test_coach_forme.py |

### Coffre

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-074 | État lu avant un await et appliqué après : action appliquée après un verrouillage survenu pendant le calcul | Verrouiller pendant un calcul : rien appliqué après coup | Coffre à photos | vécu 01/11 (c15607c3) | P1 | propriété fast-check | déjà couvert par tests/test_coffre.py |

### Bilans

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-075 | Modèle de bilan enregistré sur deux écrans : le second « Enregistrer » efface les questions du premier | Deux clients depuis la même version : le second reçoit stale | Site coach › Bilans | vécu 06/12 chasse b09 (6824997a) | P1 | pgTAP/SQL | déjà couvert par tests/sql/bilan_modele_version_test.sql |
| SB-076 | « Brouillon » remplace une réponse déjà envoyée depuis un autre appareil | Écriture serveur qui vérifie l'état courant : brouillon refusé après envoi | Bilans | vécu 06/12 nuit n°3 (5e0111e9) | P1 | pgTAP/SQL | déjà couvert par tests/sql/bilan_reponse_envoyee_rollback_test.sh, tests/sql/bilans_coach_test.sql |

### Suivi coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-077 | Phases qui se chevauchent sous concurrence | Deux transactions dblink : contrainte d'exclusion | Planning du coach | vécu 06/11 (d46b750a) | P1 | pgTAP/SQL | déjà couvert par tests/sql/coach_planning_concurrence_test.sql |

### Partage coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-078 | Deux écritures concurrentes du partage | Deux transactions : une seule ligne cohérente | Partager avec mon coach | vécu (partage coach) | P1 | pgTAP/SQL | déjà couvert par tests/sql/partage_coach_concurrence_test.sql |

### Affiche

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-079 | Un aperçu refusé (un autre ouvert entre-temps) bloque l'affiche : ressource pas libérée sur le chemin d'échec | Ouvrir deux aperçus, refuser le premier : l'affiche reste utilisable | Affiche du coach | vécu 20/11 audit (c37c2079) | P1 | propriété fast-check | à faire |

### Social

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-080 | Réagir puis retirer 20 fois vite : compteur faux, plusieurs lignes | 20 clics alternés en 2 s : compteur = état final, une seule ligne | Réactions | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | piège PPL_BUG=double + pgTAP/SQL | en partie : tests/test_reactions.py ; reste à faire |
| SB-081 | Demande d'amitié croisée (A invite B pendant que B invite A) | Deux transactions concurrentes : une seule amitié, aucune demande orpheline | Amis | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | pgTAP/SQL | à faire |

### Recherche

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-082 | Réponses lentes dans le désordre : l'autocomplétion affiche l'ancienne recherche | fc.scheduler sur la recherche : « dév » puis « développé couché », résultat de la dernière saisie | Bibliothèque, Aliments, Amis | externe : https://fast-check.dev/docs/tutorials/detect-race-conditions/your-first-race-condition-test/ | P2 | propriété fast-check | à faire |

### Codes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-083 | Code promo ou d'invitation consommé deux fois en parallèle ; casse et espaces mal gérés | RPC : « abc123 », « ABC123 », deux consommations simultanées | Codes, Parrainage | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | pgTAP/SQL | en partie : tests/sql/promo_coach_test.sql, tests/sql/parrainage_test.sql ; reste à faire |
| SB-084 | Refus de code levé en exception : la transaction annule le compteur d'essais, deviner sans fin devient possible | Échouer N fois : le compteur reste, blocage atteint | Codes cadeaux | vécu 28/10 (e6722c06) | P1 | pgTAP/SQL | déjà couvert par tests/unit/payant.mjs, tests/sql/payant_test.sql |

### Navigation

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-085 | Retour arrière du navigateur après un envoi : double envoi | Envoyer un bilan, go_back, go_forward : un seul bilan en base | Site coach | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | E2E dédié | à faire |
| SB-086 | Favori sur une adresse profonde ouvert déconnecté : page d'erreur ou perte de la cible | goto('/coach/eleve/9') sans session : connexion puis retour sur la bonne page | Site coach | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | E2E dédié | à faire |

### Abonnement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-448 | Deux touchers sur « J'ai un code d'offre Apple » : la feuille d'Apple demandée deux fois, la 2e échoue et un message d'erreur passe par-dessus | Double toucher : une seule demande (garde payBusy, comme acheter et restaurer) | Abonnement | vécu 10/12, piège PPL_BUG=double sur tests/test_payant.py t_achat (8f1d3772) | P2 | piège PPL_BUG=double + E2E dédié | déjà couvert par tests/test_payant.py (t_achat) |

### Programmes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-463 | Question ouverte (Renommer le programme, Supprimer le programme, Supprimer l'exercice, « Renommer aussi dans l'historique ? ») pendant qu'une synchro arrive : la réponse s'applique à l'objet lu avant la question, que la synchro a remplacé. Nom perdu, programme retiré de la liste mais pas supprimé (il revient au démarrage), exercice annoncé supprimé mais toujours là (ou le mauvais si l'iPad en a ajouté un au-dessus), réglages et nom de l'exercice perdus | Question ouverte, l'iPad change le compte (réglage, exercice ajouté en tête), synchro, puis réponse : nom gardé et envoyé, programme supprimé pour de bon (aussi au redémarrage et sur le compte), le bon exercice supprimé ou modifié, celui de l'iPad intact, aucun doublon | Mes programmes, Éditeur, Synchro | vécu 10/12 chasse programmes (branche chasse-programmes-touchers) : donnée relue par son id après chaque question | P1 | E2E dédié | déjà couvert par tests/test_programmes_touchers.py |
| SB-464 | Double toucher sur « Créer un programme », « Suivant » ou le point de départ : deux programmes du même nom | Chaque bouton touché deux fois : un seul programme créé | Mes programmes | chasse programmes du 10/12 (aucun doublon : la question suivante couvre le bouton) | P2 | E2E dédié + piège PPL_BUG=double | déjà couvert par tests/test_programmes_touchers.py |
| SB-465 | Retour arrière au milieu d'une action (nom tapé puis « Partir de quoi ? » fermé, Renommer fermé) : programme à moitié créé, brouillon du nom resté, nom changé quand même | Retour système sur chaque question : rien de créé ni de changé, brouillon effacé, aucune question restée ouverte | Mes programmes | chasse programmes du 10/12 | P2 | E2E dédié | déjà couvert par tests/test_programmes_touchers.py |
| SB-466 | Double toucher sur « Supprimer le programme » : deux suppressions (le programme devenu actif supprimé aussi), retour en arrière en trop | Bouton de la feuille touché deux fois : seul le programme visé est supprimé, l'autre intact, aucune feuille ouverte | Mes programmes | chasse programmes du 10/12 | P2 | E2E dédié + piège PPL_BUG=double | déjà couvert par tests/test_programmes_touchers.py |
| SB-467 | Import (photo, texte, dictée) : « Enregistrer » touché deux fois, deux programmes importés | Enregistrer touché deux fois : un seul programme | Import de programme | chasse programmes du 10/12 (garde : l'import est vidé au premier enregistrement, pimpSave) | P2 | piège PPL_BUG=double | en partie : piège PPL_BUG=double sur tests/test_import_programme.py ; test dédié à faire |
| SB-468 | « Dicter » retouché pendant que le micro démarre : deux écoutes, lignes de l'une mêlées à l'autre | Toucher Dicter, choisir le mode, retoucher Dicter avant la feuille d'écoute : une seule dictée | Import de programme › Dictée | chasse programmes du 10/12 (lecture du code : rien n'empêche une seconde boucle pendant dictation.start) | P3 | E2E dédié | à faire |

<a id="f05"></a>

## F05. Horloge, dates et fuseaux

*Piège 5 « horloge » : PPL_BUG=horloge (minuit, finmois, an, 3mois, fuseau), libfaketime, page.clock.* Toute la suite rejouée au 1er du mois, au 31/12, aux changements d'heure, en UTC et à Paris, minuit franchi écran ouvert, horloge client décalée.

### Toutes les dates

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-087 | Test ou écran qui casse selon la date (UTC contre Paris, 1er du mois, février à avril de l'année suivante, 1er janvier) | Toute la suite sous horloge figée : 1er du mois 00:10, 31/12 23:59, 01/01, deux changements d'heure, CI en UTC et Paris | toutes | vécu 01/11 à 07/12 (be1785b2, 758a7177, eeb95996, 05328ee0, d4a1226e, 27a2c84a, 3bfee072, b3691231) | P1 | piège PPL_BUG=horloge + CI de nuit | à faire |

### Statistiques

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-088 | Arithmétique en millisecondes (jour = 86 400 000 ms) : séance du dimanche 23 h non comptée la semaine du changement d'heure, limites des 12 semaines décalées | TZ=Europe/Paris, semaines du 28/03 et du 25/10 : comptes exacts en jours du calendrier | Accueil, Progrès | vécu 26/10 (9f1e61bb) ; externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time ; https://www.creativedeletion.com/2015/01/28/falsehoods-programmers-date-time-zones.html | P1 | unitaire + piège PPL_BUG=horloge | déjà couvert par tests/unit/dates.mjs, tests/unit/regles-proprietes.mjs (T31 : semaines de 2024 à 2032 dans quatre fuseaux) |
| SB-089 | isoWeek faux en 2027 (05/04 à 00:05 tombe en W14), streak cassé ; semaine à cheval sur deux années | Semaines ISO du 28/12/2026 au 03/01/2027 et d'avril 2027 comparées à une référence | Série de jours, Défis | vécu 18/10 audit n°18 ; externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P1 | unitaire | déjà couvert par tests/unit/dates.mjs, tests/unit/regles-proprietes.mjs (T31 : chaque jour de 2024 à 2032 à 0 h 05, 12 h et 23 h 55, quatre fuseaux, semaines 53 de 2026 et 2032, 05/04/2027) |

### Textes relatifs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-090 | « hier », daysAgo et corbeille faux ; « Aujourd'hui » gardé après minuit écran ouvert | Export d'hier 22 h : « hier » ; conversation ouverte, franchir minuit : libellés rafraîchis | Historique, Messages, Corbeille | vécu 26/10 (9f1e61bb, 669de65e, f9ba093b), 22/11 (eeb95996) | P1 | piège PPL_BUG=horloge | déjà couvert par tests/unit/dates.mjs, tests/unit/coach-chat.mjs |

### Nutrition

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-091 | App rouverte le matin restée sur « Hier » : les ajouts partent sur la veille | Choisir hier, franchir minuit en arrière-plan, rouvrir : aujourd'hui | Nutrition | vécu 10/11 (2f286608) | P1 | piège PPL_BUG=horloge | déjà couvert par tests/unit/nutrition.mjs, tests/test_nutrition.py |

### Défis

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-092 | Défis de 30 et 60 jours qui ne se ferment ni à minuit ni au retour ; ajout local disparu 60 jours après la date figée | Franchir l'échéance écran ouvert et app en arrière-plan : défi fermé ; compactage à l'heure figée | Défis | vécu 24/11 défis B2 (3f5c2cd6), 01/12 (27a2c84a) | P1 | piège PPL_BUG=horloge | déjà couvert par tests/unit/defis.mjs, tests/test_defis.py |
| SB-093 | Bornes du mois en UTC : séance du 31 à 23 h 30 perdue pour le défi du mois | TZ=Europe/Paris, séance du 31/12 23:30 : comptée en décembre | Défis | externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P2 | unitaire | en partie : tests/unit/defis.mjs ; reste à faire |
| SB-094 | Série de jours cassée quand on saisit lundi la séance de dimanche | Saisie a posteriori datée de la veille : série mise à jour sans casse | Série de jours | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | unitaire | à faire |

### Séance passée

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-095 | Séance passée datée d'aujourd'hui enregistrée à 12 h, donc dans le futur le matin ; date corrigée sans recalcul de la récupération | À 8 h, séance passée du jour : heure ≤ maintenant ; changer la date : « Prête dans » recalculé | Séance passée, Récupération | vécu 06/12 nuit n°27 et 29 (0deb0e60) | P1 | unitaire | déjà couvert par tests/unit/seance-passee.mjs |

### Site coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-096 | Fin de phase annoncée un jour trop tard ; bilan mensuel « Le 32 », « Le 35 » | Bornes incluses/exclues et jour du mois borné, sur 12 mois | Planning, Bilans | vécu 06/12 nuit n°18-19 (5e0111e9) | P1 | unitaire | déjà couvert par tests/unit/coach-web-nuit.mjs |

### Textes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-097 | « 1 janvier » au lieu de « 1er janvier » (app et site) | Rendu de toutes les dates longues le 1er du mois | toutes | vécu 06/12 nuit n°50 (7f5082bb) | P1 | unitaire + piège PPL_BUG=horloge | déjà couvert par tests/unit/nuit-app.mjs |
| SB-098 | « YYYY » (année de semaine ISO) au lieu de « yyyy » : année fausse fin décembre | Formater le 30/12/2026 dans tous les formats : 2026 | toutes | externe : https://github.com/kdeldycke/awesome-falsehood | P3 | unitaire | à faire |

### Visio

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-099 | Plafond de la visio en SQL daté du mois d'avant pendant la 1re demi-heure du mois (UTC et Paris mélangés) | now() simulé au 1er à 00:15 heure de Paris | Visio | vécu 01/12 (d4a1226e, 7999a968) | P1 | pgTAP/SQL | déjà couvert par tests/sql/visio_test.sql |
| SB-100 | PC en avance de 45 s : l'appel ne sonne jamais (heure de l'appareil comparée à celle du serveur) | Horloge client à ±60 s : l'appel sonne | Visio | vécu 07/12 rapport visio n°7 | P1 | piège PPL_BUG=horloge | à faire |

### Paiement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-101 | Réinstaller ou changer l'horloge du téléphone redonne l'essai ; code expiré accepté avec une horloge client fausse | Horloge client à l'an 2000 : essai et code toujours refusés (vérifié au serveur) | Payant, Codes | vécu 28/10 paré à la conception (e6722c06) ; externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P1 | pgTAP/SQL + piège PPL_BUG=horloge | déjà couvert par tests/sql/payant_test.sql |

### Minuteurs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-102 | Horloge de l'appareil avancée ou reculée en plein repos : « -59:30 » ou fin d'un coup | page.clock : repos de 90 s, set_system_time(+1 h) : temps restant juste | Repos | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P2 | piège PPL_BUG=horloge | à faire |
| SB-103 | Minuteur à setInterval qui dérive ou se fige en arrière-plan | Repos de 120 s, onglet caché 100 s : 20 s ± 1 au retour (fin − maintenant) | Repos, Tempo, Vacuum | externe : https://supabase.com/docs/guides/troubleshooting/realtime-handling-silent-disconnections-in-backgrounded-applications-592794 ; https://itunes.apple.com/us/rss/customerreviews/id=464254577/sortby=mostrecent/json ; https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | piège PPL_BUG=onglet + piège PPL_BUG=horloge | en partie : tests/test_vacuum.py, tests/test_tempo_bras.py ; reste à faire |

### Séance

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-104 | Séance commencée à 23:50 et finie à 00:40 comptée deux fois ou le mauvais jour | Comptée le jour du début, une seule fois dans les stats de la semaine | Historique, Stats | externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P2 | unitaire | à faire |
| SB-105 | Fuseau qui change en cours de séance (vol) : durée fausse | Démarrer, changer timezone_id avec le même stockage : durée juste (UTC) | Séance | externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P3 | piège PPL_BUG=horloge | à faire |

### Coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-106 | Élève et coach dans deux fuseaux : séance du « mardi » vue un autre jour | Deux contextes Europe/Paris et America/Montreal : date locale de l'élève ou fuseau affiché | Planning, Messages | externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time ; https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | piège PPL_BUG=horloge | à faire |
| SB-470 | Fiche élève « Cette semaine » : semaine qui ne commence pas lundi 0 h dans le fuseau de l'appareil, ou « la semaine d'avant au même moment » décalée d'une heure après un changement d'heure | 8 fuseaux (Paris, New York, Montréal, Auckland, Kolkata, Chatham, Santiago, Lord Howe) rejoués dans un node à part, 400 instants de 2026-2027 et les nuits de changement d'heure : lundi, minuit, chaque séance dans son jour, semaine d'avant arrêtée à la même heure de la montre | Coach › Fiche élève, Site coach › Fiche | vécu 09/12, audit de la fiche élève (branche fiche-eleve) (semaine de 169 h : séance de 17 h 30 exclue) | P2 | unitaire | déjà couvert par tests/unit/coach-week.mjs, tests/test_fiche_eleve.py (New York) |

### Saisie de dates

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-107 | 29/02, 30/02, 31/09 acceptés et convertis en silence ; âge faux pour un né le 29/02 | Saisir ces dates : refus clair ; âge au 28/02 et au 01/03 | Profil, Bilans, Mesures | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | unitaire | à faire |

### Import

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-108 | Format de date ambigu (05/06) dans l'import de programme ou de CSV | « 05/06/2026 », « 2026-06-05 », « 5 juin 2026 », « June 5, 2026 » : déterministe ou confirmation | Import CSV, Import de programme | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P2 | unitaire | à faire |

### Identifiants

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-109 | Deux séries cochées dans la même milliseconde ont la même clé (Date.now()) | 1000 coches sous horloge figée : identifiants uniques | Séance | externe : https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P2 | propriété fast-check | à faire |

### Rappels

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-110 | Rappel programmé à une heure qui n'existe pas (02:30 au passage à l'heure d'été) | Rappel à 02:30 le 28/03/2027 : décalé à 03:00 sans exception | Rappels, Visio planifiée | externe : https://www.creativedeletion.com/2015/01/28/falsehoods-programmers-date-time-zones.html | P3 | unitaire | à faire |

### Fuseaux

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-111 | Décalage horaire codé en dur (+01:00, 3600000) | Recherche dans le code : aucun décalage en dur ; instants en UTC | toutes | externe : https://www.creativedeletion.com/2015/01/28/falsehoods-programmers-date-time-zones.html | P3 | unitaire (contrôle statique) | à faire |

### Durées

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-112 | Durée qui traverse minuit (sommeil) : 18 h 25 au lieu de 8 h 25 | début et fin HH:MM aléatoires : durée dans [0, 24 h[ | Santé coach | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | propriété fast-check | à faire |

<a id="f06"></a>

## F06. Petits écrans, texte agrandi et iPad

*Piège 6 « iPhone SE et iPad » : PPL_BUG=texte, PPL_BUG=mise_en_page, verif_ui --ux, test_textes_se.py.* Chaque écran sur iPhone SE, en texte agrandi, sur iPad (paysage, Split View) et sur le site à 412 px : rien de coupé, rien de caché, aucun défilement en largeur.

### Tous les écrans

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-113 | Textes coupés sur iPhone SE et en texte agrandi (noms d'exercice, « Entraînem/ent », pseudos, « 21 Séries » hors carte, tuiles « 54 min »…) | Chaque écran sur SE 320, AX23, AX33, Galaxy S8, Duo, iPad, site 412 et 1 240 px, pseudos de 30 caractères, deux thèmes : aucun scrollWidth > clientWidth, aucune ellipse hors liste blanche | toutes | vécu 08/11 à 06/12 (plus de 30 commits : 4d4bae15, 459f23df, 8769e1c2…) ; externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P1 | piège PPL_BUG=texte + CI de nuit | en partie : tests/test_textes_se.py, tests/test_lot6.py, tests/test_ecrans_recents.py, tests/test_ipad.py ; reste à faire |
| SB-114 | Changement de style global qui casse d'autres écrans (tuiles à 1,294 rem sur trois colonnes, marge de la barre d'onglets écrasée) | Comparaison visuelle de tous les écrans avant/après chaque changement CSS | toutes | vécu 09/11 (4d4bae15, ca6e3ab5) | P1 | CI de nuit | en partie : verif_ui (captures) ; reste à faire |
| SB-441 | Mise en page cassée à une taille d'écran : page qui défile de côté, élément hors de l'écran, texte coupé net (sans « … ») ou par son cadre, texte qui dépasse de son bouton, de sa pastille ou de sa carte, texte caché sous un autre élément, deux textes qui se chevauchent ou se collent, texte écrasé en colonne | Chaque écran, sous-onglet et feuille visités par les E2E, app et site du coach, en haut puis en bas après défilement, sur 320, 390, 412, 820 et 1 440 px, clair et sombre : aucun constat (libellés des lecteurs d'écran, lignes masquées par une limite de lignes, barres fixes, feuilles ouvertes et éléments transparents écartés) | toutes, site coach | demande du 09/12 (même piège que Pépite) ; vécu 08/12 : noms sans espace hors de la colonne du site du coach (8db7f2cd), carte de reconnexion hors de l'écran (f35b2008) | P1 | piège PPL_BUG=mise_en_page + CI de nuit | en partie : piège PPL_BUG=mise_en_page chaque nuit (5 écrans, deux thèmes), mesure commune avec PPL_BUG=texte (tools/scripts-bugs/mesures.py) ; reste à faire : écrans qu'aucun E2E n'ouvre |
| SB-456 | Exercice fini à 30 séries aux reps différentes : résumé « 30 × 100/99/… » d'un seul tenant, 470 px sur les 320 de l'iPhone SE ; la page défile de côté et le bouton « Enregistrer la séance » devient intouchable | Résumé coupable après chaque « / » ; vérifié à la main sous mise_en_page (iPhone SE, WebKit et Chromium) | Séance | vécu 10/12 chasse séance (ce commit) | P2 | unitaire + piège PPL_BUG=mise_en_page | déjà couvert par tests/unit/seance-extremes.mjs |

### Recouvrement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-115 | Une surcouche (toast, mini-barre, livebar, bandeau TestFlight, pastille, barre d'onglets) cache une cible | Pour chaque cible interactive et de tuto : elementFromPoint(centre) = l'élément, avec toutes les surcouches présentes | toutes | vécu 08/11 (cbd943fd), 26/11 (bacb05ad), 07/12 (3bfee072, a8e607cb) | P1 | E2E dédié + CI de nuit | en partie : tests/test_textes_se.py, tests/test_ecrans_recents.py ; reste à faire |
| SB-116 | Écran « Mets à jour l'app » qui passe sous une feuille ouverte après lui | Ouvrir une feuille puis déclencher min_build : l'écran reste au-dessus | Mise à jour obligatoire | vécu 03/11 (f9402115) | P1 | E2E dédié | en partie : tests/test_maj_obligatoire.py (écran qui ne se ferme pas) ; reste à faire |
| SB-117 | Cadre du tuto resté sur la mauvaise carte quand la liste se complète ; Liste de courses cachée par la livebar (iPhone 17, Duo) | Cible re-mesurée après chaque changement de la liste ; barres flottantes comptées | Visite guidée, Liste de courses | vécu 02/12 (6fe2af9f), 07/12 (a8e607cb) | P1 | E2E dédié | déjà couvert par tests/test_tuto.py |

### Zone sûre

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-118 | Bande grise ou blanche dans la zone sûre du bas (body overflow:hidden avec viewport-fit=cover) | Couleur des pixels de la zone sûre = --bg, deux thèmes, encoche simulée | toutes | vécu 20/04 (c8451fdf, environ 15 essais) | P1 | E2E dédié | à faire |
| SB-119 | Feuilles avec clavier sous la barre d'état ou la Dynamic Island | Zone sûre haute simulée, clavier ouvert : en-tête de la feuille visible | Feuilles | vécu 15/11 (1313ab40) | P1 | E2E dédié | déjà couvert par tests/test_clavier_feuilles.py |
| SB-120 | Marges de la zone sûre fausses après un plein écran vidéo ou une rotation | Plein écran vidéo, rotation, sortie : marges et clics intacts | Vidéos d'exercices | externe : https://github.com/ionic-team/capacitor/issues/8054 | P2 | E2E dédié + vrai iPhone | à faire |

### iPad

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-121 | iPad paysage : toucher un muscle fait sauter la page de 648 px (barre latérale prise pour la barre du bas) | iPad paysage et rotation : position stable | Muscles, iPad | vécu 26/11 (57b540a4) | P1 | E2E dédié | déjà couvert par tests/test_ipad.py |

### Site coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-122 | Téléphone 412 px et Split View d'iPad 507 px : noms masqués, chiffres superposés, colonnes hors écran | Site à 412 et 507 px : aucun débordement | Site coach | vécu 06/12 nuit n°42-43 (5e0111e9) | P1 | E2E dédié | déjà couvert par tests/test_coach_web_nuit.py |
| SB-474 | Fiche élève du site sur téléphone (360 et 375 px) : « 1 sur 4 d'habitude » déborde sur le volume, les 7 jours sur deux lignes | Galaxy S8 et iPhone SE, Chromium et WebKit : aucune case qui déborde ou se superpose, 7 jours sur une ligne, aucun défilement en largeur | Site coach › Fiche | vécu 09/12, scripts code (verif_ui --ux sur la fiche) | P2 | E2E dédié | déjà couvert par tests/test_coach_web_fiche.py |

### Gestes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-123 | Zoom arrière de toute la page pendant le geste de retour (document élargi) | Aucun débordement en largeur pendant les gestes | Navigation | vécu 30/10 (be723e95) | P1 | E2E dédié | à faire |

### Défilement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-124 | Bas de l'Historique caché sous la mini-barre (content-visibility et hauteur estimée) | Hauteur de page stable pendant le défilement jusqu'en bas | Historique | vécu 31/10 (6a61021e) | P1 | E2E dédié | déjà couvert par tests/test_lot3.py |

### Clavier iOS

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-125 | Après le clavier, visualViewport reste plus petit (iOS 26) ; bande vide sous le contenu ; barre fixe coupée par le clavier | Simulateur iOS 26 : focus, blur, défilement ; position de la barre d'onglets et du bouton « Valider la série » | Séance, Feuilles | externe : https://developer.apple.com/forums/thread/800125 ; https://bugs.webkit.org/show_bug.cgi?id=292603 | P2 | vrai iPhone | en partie : tests/test_clavier_feuilles.py ; reste à faire |

### Clavier Android

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-126 | Zone sûre du bas en trop quand le clavier est ouvert (Capacitor 8.0.2) | Profil Android, clavier ouvert : espace bas < 10 px | Android | externe : https://github.com/ionic-team/capacitor/issues/8329 | P2 | E2E dédié | à faire |

### Clavier

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-127 | Le clavier masque le champ actif en bas de formulaire ; défilement automatique qui fait perdre la ligne | Focus sur le dernier champ du bilan : visible ; 200 caractères : scrollTop ne saute pas | Bilans, Notes | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P2 | E2E dédié + vrai iPhone | à faire |

### Champs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-128 | Zoom automatique d'iOS sur un champ de moins de 16 px | Chaque input, select, textarea visible : font-size ≥ 16 px | toutes | externe : https://weblog.west-wind.com/posts/2023/Apr/17/Preventing-iOS-Textbox-Auto-Zooming-and-ViewPort-Sizing | P2 | E2E dédié | à faire |

### Mouvement réduit

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-129 | « Réduire les animations » : éléments fixés en bas qui remontent au milieu | reduced_motion=reduce : aucun élément fixe hors du bas | toutes | externe : https://developer.apple.com/forums/thread/800125 | P3 | E2E dédié | en partie : tests/test_lot6.py ; reste à faire |

### Texte de taille système

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-130 | Mot long non coupable qui déborde (lien en demi-gras sur Galaxy S8) ; titres rognés en xxxLarge sur SE | Césure et retour à la ligne vérifiés | toutes | vécu 27/11 (18611454), 18/10 audit n°17 | P1 | piège PPL_BUG=texte | en partie : tests/test_lot6.py, piège PPL_BUG=texte chaque nuit (vraie mise en page d'iOS à 28 px, iPhone SE ; vérifications écrites pour le texte normal classées « hors sujet » depuis le 08/12) ; reste à faire |

### Apple Watch

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-131 | Chiffre du repos qui déborde de l'anneau, « Passer » coupé sur la 46 mm, Valider décentré (watchOS 26) | Captures des 7 tailles de montre avec contrôle automatique | Apple Watch | vécu 02/12 (0c509910, 1068ec1d) | P1 | CI de nuit | en partie : .github/workflows/captures-montre.yml (captures sans contrôle) ; reste à faire |

### Textes hostiles

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-132 | Texte Zalgo ou combinant qui déborde sur les éléments voisins | Commentaire Zalgo : boundingBox ne chevauche pas le suivant | Commentaires, Messages | externe : https://github.com/minimaxir/big-list-of-naughty-strings | P3 | E2E dédié | à faire |

<a id="f07"></a>

## F07. Séance : état retenu, minuteurs et sons

*Grille : fermeture + horloge ; tests par modèle de la séance (fc.commands).* L'état d'une série ne doit jamais fuir dans la suivante ; les minuteurs se calent sur l'heure réelle ; chaque son sort vraiment.

### Unilatéral et tempo

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-133 | En unilatéral avec tempo, le 2e bras ne propose plus le chrono de préparation si le 1er a été validé sans lui (état retenu à tort d'une série à l'autre) | Série 1 : valider le bras 1 sans le chrono ; bras 2 et séries suivantes : chrono de préparation proposé. Propriété : l'état de préparation est remis à zéro à chaque bras et à chaque série | Séance, Unilatéral, Tempo | vécu 07/12 (signalé par Maxence ; correctif en cours, branche bras2-chrono) | P1 | unitaire + E2E dédié | déjà couvert par tests/unit/seance-proprietes.mjs (T31 : chrono du second côté proposé quelle que soit la validation du premier), tests/test_tempo_bras2.py |

### Tempo et fin de repos

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-134 | Bips 3-2-1 qui vont vite puis ralentissent : tics en retard rattrapés en rafale | Horloge simulée avec un thread occupé (tâche longue de 1,5 s) : les bips partent à t = fin − 3, − 2, − 1 s ± 50 ms, jamais deux à moins de 700 ms ; programmés d'avance sur l'horloge audio ou native, pas par setInterval | Repos, Tempo, Vacuum | vécu 07/12 (signalé par Maxence ; correctif en cours, branche bips-321) | P1 | unitaire + vrai iPhone | à faire (correctif en cours sur bips-321) |

### Séance

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-135 | État d'une série (préparation, côté, technique, note, RIR) qui fuit dans la série ou l'exercice suivant | Modèle fc.commands de la séance (valider, passer, bras suivant, superset, Annuler) : chaque série démarre avec l'état neuf attendu | Séance, Unilatéral, Intensification, Superset | généralisation des deux bugs du 07/12 | P1 | propriété fast-check | en partie : tests/unit/seance-proprietes.mjs (T31 : 1 500 séances au hasard, vraies fonctions de validation, unilatéral, superset, drop set, rest-pause, cluster, échauffement, tempo, RIR et note) ; reste « Annuler » dans le modèle |
| SB-136 | Supprimer le premier, le dernier ou l'unique exercice en cours ; superset dont un membre reste seul | fc.commands : ajouter, supprimer, déplacer, valider ; vue = modèle, superset seul converti | Séance, Superset | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://www.developsense.com/resource/htsm.pdf | P2 | propriété fast-check | en partie : tests/test_superset.py ; reste à faire |
| SB-137 | « Faire maintenant » sur un superset commencé casse le tour, « Plus tard » passe au premier de la liste | Superset commencé, réordonner : tour intact | Ordre de la séance | vécu 06/11 (4a4768cd) | P1 | E2E dédié | déjà couvert par tests/test_prise_ordre.py |
| SB-138 | Réordonner pendant qu'un repos tourne : minuteur détaché de sa série | Glisser-déposer pendant le minuteur : attaché à la bonne série | Séance | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | E2E dédié | à faire |
| SB-139 | Séance à 0, 1 ou 60 exercices : récapitulatif faux, division par zéro | Créer et terminer chaque cas | Bilan | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | unitaire | déjà couvert par tests/unit/seance-extremes.mjs (1 à 60 exercices, 30 séries, bilan recompté, rien de perdu au rechargement) |
| SB-140 | Options de fin de séance qui font disparaître les séries sautées ou les exercices ajoutés | Pour chaque option de fin, état du programme après coup | Fin de séance | externe : https://itunes.apple.com/us/rss/customerreviews/id=464254577/sortby=mostrecent/json | P2 | unitaire | à faire |
| SB-141 | Annuler puis recharger : série supprimée qui revient en double ou pas du tout | Supprimer une série, Annuler, recharger : une fois | Séance | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | piège PPL_BUG=tue | à faire |
| SB-458 | Séance extrême (1 à 60 exercices, 30 séries, noms à emoji, en HTML ou de 80 caractères, charges de 0 à 1000 kg tapées en kg ou en lb, drop set, rest-pause, superset, 500 séances d'historique) : bilan faux, série perdue au rechargement, NaN, record ou 1RM faussé | Propriété : séances tirées au hasard validées avec les vraies fonctions, puis enregistrées, bilan rendu et séance relue comme au lancement : séance relue identique, volume du bilan = Σ charge × reps recompté, aucun NaN ni HTML injecté, record de charge > charge d'avant, 1RM estimé ≥ toute charge levée une fois | Séance, Bilan, Records | chasse du 10/12 (a trouvé SB-454) | P1 | propriété fast-check | déjà couvert par tests/unit/seance-extremes.mjs |
| SB-459 | Plus de 26 supersets dans une séance : les lettres repartent à A (deux groupes « A ») | 27 groupes : étiquettes toutes différentes (AA, AB…) | Superset | chasse du 10/12 (lecture du code, ssTags) | P3 | unitaire | à faire |
| SB-460 | Puce ↑ (hausse de charge) au plafond : 1000 kg + 2,5 kg proposés, puis refusés à la validation | Charge à 1000 kg (2204,6 lbs) : la puce ne propose jamais plus que le plafond | Séance, Progression | chasse du 10/12 (lecture du code, bumpExerciseLoad) | P3 | unitaire | à faire |

### Repos

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-142 | Deux repos imbriqués pendant un superset ; « +30 s » 50 fois ou « -30 s » sous zéro | fc.commands : au plus un repos actif, temps entre 0 et 3600 s | Repos, Superset | externe : https://www.developsense.com/resource/htsm.pdf ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | propriété fast-check | à faire |
| SB-143 | Repos annulé ou passé mais notification locale qui part quand même ; notification en double (JS et locale) | Faux plugin LocalNotifications : cancel(id) sur passer, modifier, terminer, déconnexion ; un seul signal au premier plan | Repos, Notifications | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://www.developsense.com/resource/htsm.pdf | P2 | unitaire | en partie : tests/unit/run.mjs (notification de fin de repos) ; reste à faire |
| SB-144 | Notification de fin de repos absente écran verrouillé, n'arrive qu'au déverrouillage | XCUITest : verrouiller, attendre la bannière (time sensitive), programmée au début du repos | Repos | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | vrai iPhone | à faire |
| SB-145 | Notification de fin de repos annulée avant que le GO ne joue réellement | Annuler seulement après confirmation de lecture | Repos, Son | vécu 15/11 (76713898) | P1 | unitaire | déjà couvert par tests/unit/run.mjs, tests/test_son_repos.py |
| SB-146 | Notifications refusées : le minuteur à l'écran doit marcher quand même | Permission denied : minuteur juste, un seul message | Repos | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P3 | unitaire | à faire |

### Son

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-147 | App muette une journée, fin de repos comprise : bascule .ambient/.playback à chaque son, catégorie changée par Web Audio ou un autre module | Après chaque son, relire l'état natif (catégorie, session, moteur) ; panne détectée et réparée | Son de fin de repos | vécu 12/11 build 67 (b8116168), 15/11 (76713898), 17/11 (cf8d90b5) | P1 | unitaire + vrai iPhone | déjà couvert par tests/unit/run.mjs, tests/test_son_repos.py |
| SB-148 | Son « joué » sans rien de sorti : moteur arrêté par une reconfiguration, pas de confirmation .dataPlayedBack | Coquille qui confirme ou non : « joué » seulement après confirmation | Son, Diagnostic | vécu 21/11 build 91 (BUILD.md) | P1 | unitaire + vrai iPhone | déjà couvert par tests/unit/run.mjs |
| SB-149 | Web Audio muet à vie après un appel entrant ; AudioContext bloqué sur « interrupted » | Appel reçu pendant la séance, puis repos : son audible ; ctx interrupted : suspend, resume, recréer | Son, Tempo | externe : https://bugs.webkit.org/show_bug.cgi?id=243727 ; https://bugs.webkit.org/show_bug.cgi?id=273511 | P1 | unitaire + vrai iPhone | à faire |
| SB-150 | Le bip coupe la musique au lieu de la baisser, ou joue en mode silencieux | Musique en cours puis bip : musique atténuée ; silencieux : rien sans réglage | Son | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P2 | vrai iPhone | en partie : tests/unit/run.mjs (baisse de la musique) ; reste à faire |

### Vidéos

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-151 | Vidéo d'exercice lue avec le son en mode silencieux, ce qui coupe la musique | Toutes les <video> d'exercice ont muted et playsinline | Vidéos d'exercices | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P3 | E2E dédié | à faire |

### Pré-remplissage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-152 | Dernière séance supprimée : le pré-remplissage plante ou garde ses valeurs | Supprimer la séance N-1 : pré-remplissage sur N-2 sans erreur | Séance | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | unitaire | à faire |

<a id="f08"></a>

## F08. Règles métier, calculs et unités

*Tables et propriétés sur toute la bibliothèque (fast-check).* Invariants : 1RM d'une rep = la charge, objectif dans la fourchette, cases = « Avant », unités de saisie = unités de stockage, dérivées = recalcul.

### Unités

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-153 | Reps converties en lbs (exercices au poids du corps) ; changement d'unité qui reconvertit des valeurs déjà converties (×2,2) | Basculer kg/lb N fois : valeur stockée inchangée, seules les charges sont converties | Unités, Historique | vécu 20/04 (c235e38c) ; externe : https://forums.garmin.com/sports-fitness/running-multisport/f/forerunner-265-series/357395/strength-workout-improper-unit-conversion | P1 | propriété fast-check | en partie : tests/unit/run.mjs (toUnitW, fmtW), tests/unit/regles-proprietes.mjs (T31 : bascules kg/lb sans reconversion des charges stockées, aller-retour des saisies en lb) ; reste les reps au poids du corps |
| SB-154 | Arrondi aller-retour kg → lb → kg qui dérive (100 kg → 220,5 lb → 100,02 kg) | kg dans [0, 500] au pas de 0,25 : aller-retour stable à 0,25 près | Unités | externe : aide Fitbod (recherche) ; externe : https://www.stevemoser.org/posts/dev/falsehoods-programmers-believe-about-systems-of-measurement.html | P2 | propriété fast-check | déjà couvert par tests/unit/regles-proprietes.mjs (T31 : 0 à 500 kg au pas de 0,25, aller-retour à 0,05 kg près) |
| SB-155 | Valeur venue de la montre ou de Santé en lb affichée avec l'étiquette kg | Chaque valeur entrante porte son unité, refus d'un nombre sans unité | Watch, Santé | externe : https://forums.garmin.com/sports-fitness/running-multisport/f/forerunner-265-series/357395/strength-workout-improper-unit-conversion | P2 | unitaire | à faire |
| SB-156 | Pré-remplissage « la dernière fois » converti deux fois ou pris du mauvais bras | Historique en lb, passage en kg : case convertie une fois ; bon côté en unilatéral | Séance, Unilatéral | vécu (mémoire pré-remplissage) | P1 | unitaire | en partie : tests/test_unilateral.py ; reste à faire |
| SB-454 | Charge de 2204,7 à 2205 lbs acceptée, enregistrée à plus de 1000 kg, puis la série effacée en silence au lancement suivant (cleanHistoryEntry) : record et volume perdus | Toute charge acceptée en lb (au centième, virgule ou point) tient sous MAX_LOAD_KG ; série au plafond validée, enregistrée et relue : toujours là ; message « Poids entre 0 et 2204,6 lbs » | Séance, Unités, Séance passée, Sous-séries, Second côté | vécu 10/12 chasse séance (ce commit) | P1 | unitaire + propriété | déjà couvert par tests/unit/seance-extremes.mjs |
| SB-457 | Rest-pause ou cluster en lb : la « même charge » passée par l'unité affichée (22,3 kg → 22,32 kg ; 999,99 kg → 1000 kg) : sous-série plus lourde que la série, volume faussé | Charges au centième, en kg et en lb : la sous-série reprend la charge stockée exacte | Intensification, Unités | vécu 10/12 chasse séance (ce commit) | P3 | unitaire | déjà couvert par tests/unit/seance-extremes.mjs |

### Eau

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-157 | Eau › Autre « en centilitres » : taper 2 ajoute 2 L, 5 cl refusé | Unité de saisie = unité affichée ; 2 cl, 5 cl, 0,5 L | Eau | vécu 06/12 nuit n°25 (7f5082bb) | P1 | unitaire | déjà couvert par tests/unit/water.mjs |

### Records

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-158 | 1RM estimé d'une série d'une rep plus lourd que la charge ; formule hors domaine (0 ou plus de 30 reps) | reps dans [0, 100] : 1RM ≥ charge, fini, 1RM(1 rep) = charge, monotone | Records, Progrès | vécu 06/12 nuit n°30 (7f5082bb) ; externe : https://www.developsense.com/resource/htsm.pdf | P1 | propriété fast-check | déjà couvert par tests/unit/run.mjs (calc1RM), tests/unit/regles-proprietes.mjs (T31 : 1RM fini, au plus 1,5 × la charge, égal à la charge pour une rep, croissant avec les reps) |
| SB-159 | Record orphelin après suppression ou import d'une séance (dérivées non recalculées) | Invariant : records = recalcul depuis l'historique après toute opération | Records | vécu 28/04 (79af1ae5) | P1 | propriété fast-check | déjà couvert par tests/unit/records.mjs, tests/unit/regles-proprietes.mjs (T31 : chaque record bat le précédent du même exercice) |

### Objectifs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-160 | Objectif hors fourchette ou face à des reps fixes (« 75 kg × 3 » pour 5 fixes, « 24 kg × 13 » en 8-10), puce ↑ qui remet les cases à 3 | Pour tout exercice et toute prescription : objectif dans la fourchette ou égal aux reps fixes | Accueil, Séance, À battre | vécu 06-07/11 (72aed2b3, bc78449f), 17/11 (a48412b5) | P1 | propriété fast-check | déjà couvert par tests/test_reps_fixes.py, tests/test_a_battre.py |
| SB-161 | Cases pré-remplies avec l'objectif augmenté au lieu de « Avant » | Cases = charge et reps de la dernière fois | Séance | vécu 16-17/11 (35119c3f, 192c4e0a) | P1 | unitaire | déjà couvert par tests/test_retours_seance.py |
| SB-162 | 12 reps confondues avec le 12 par défaut ; 5 × 5 sans reps affichées (valeur sentinelle) | Valeurs égales aux valeurs par défaut affichées comme saisies | Programme, Séance | vécu 07/11 (6bec1fdd, c4f8908e) | P1 | unitaire | déjà couvert par tests/test_reps_fixes.py |

### Nutrition

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-163 | Cas vides : frise verte à 0 repas, « Déjeuner · 0 kcal », macros inventées, « très bas » sur un plan en cours, « 0 sur 0 kcal » | Table des cas vide, zéro, sans objectif pour chaque carte de Nutrition | Nutrition | vécu 06-07/11 (7092aef8, bebd8f5e, d40a75cd…) | P1 | unitaire | déjà couvert par tests/unit/nutrition.mjs, tests/unit/nutrition-regles.mjs |
| SB-164 | Unités nutritionnelles mélangées (kJ seuls, portion de 30 g, valeurs pour 100 g) ; somme flottante 0,30000000000000004 | kJ → kcal (÷ 4,184), portion = 0,3 × valeur pour 100 g ; sommes en entiers | Nutrition, Scanner | externe : https://www.stevemoser.org/posts/dev/falsehoods-programmers-believe-about-systems-of-measurement.html ; https://github.com/kdeldycke/awesome-falsehood | P2 | propriété fast-check | en partie : tests/unit/food-portions.mjs, tests/unit/food-scan.mjs, tests/unit/regles-proprietes.mjs (T31 : totaux = somme des aliments, repas masqués, remplacés, retirés) ; reste les kJ seuls |
| SB-165 | Produit scanné sans valeurs, valeurs nulles, « 12,5 » en chaîne : NaN à l'écran | page.route sur l'API produits : 404, sans nutriments, null, chaîne | Scanner un aliment | externe : https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié | en partie : tests/test_scan_aliment.py ; reste à faire |

### Accueil

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-166 | Choix de la séance du jour selon la récupération : un gainage bloque toutes les autres | Rotation sur 4 semaines simulées : chaque séance proposée à son tour | Accueil | vécu 19/11 (e3f2b0e0) | P1 | unitaire | déjà couvert par tests/unit/rotation.mjs |

### Muscles

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-167 | Muscles faux (« Presse pectoraux » en quadriceps, noms composés) ; triceps non dessiné à 0 série | Table sur toute la bibliothèque et tous les sous-muscles | Muscles, Atlas | vécu 18/10 audit n°16, 17/11 (8f41a2e3), 21/11 (8cc9cbb4) | P1 | unitaire | déjà couvert par tests/unit/muscles.mjs, tests/test_muscles.py |

### Bilan

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-168 | Bilan d'une ancienne séance sans programme : séance précédente introuvable (30 « programme \|\| 'ppl' » divergents) | Une seule fonction de programme par défaut | Bilan | vécu 26/10 (9f1e61bb) | P1 | unitaire | à faire |

### Calculs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-169 | Charge 0, négative, 99999, Infinity, NaN : NaN ou crash à l'écran | fc.double() avec NaN et ±Infinity dans volume, 1RM, progression : fini ou erreur gérée | Records, Progrès | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://www.developsense.com/resource/htsm.pdf | P2 | propriété fast-check | en partie : tests/unit/run.mjs (weightOk), tests/unit/regles-proprietes.mjs (T31 : 1RM avec NaN, ±Infinity, 1e308 ; « Infinity » corrigé le 08/12, js/data/store.js) ; reste volume et progression |
| SB-170 | Arrondis de progression à rallonge (38,4375) ; charge impossible proposée (22,3 kg) | Une seule fonction d'arrondi ; suggestions multiples de l'incrément | Progression, Disques | externe : https://www.developsense.com/resource/htsm.pdf ; https://www.stevemoser.org/posts/dev/falsehoods-programmers-believe-about-systems-of-measurement.html | P2 | propriété fast-check | en partie : tests/unit/progression.mjs ; reste à faire |

### Tri

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-171 | Tri alphabétique au lieu de numérique (10 kg avant 9 kg) dans les records et les classements | Liste 9, 10, 100 kg : ordre numérique | Records, Défis | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | unitaire | à faire |

### Défis

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-172 | Classement à égalité, départ puis retour d'un participant, séance à 23:59:59 | Égalité = même rang, pas de double comptage, borne incluse | Défis | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | unitaire + pgTAP/SQL | en partie : tests/unit/defis.mjs ; reste à faire |

### Coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-173 | Programme maître modifié après assignation à 0, 1 ou 50 élèves | Règle copie/référence vérifiée pour les 50, séances faites inchangées | Coach › Programmes | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié | à faire |
| SB-469 | « Douleur notée » en tête de À traiter pour « pas de douleur », « mal dormi », « douleur 0/10 » ; vraie douleur ratée (« claquage », « ça tire », « aucune douleur sauf au genou ») | Liste de phrases vraies et fausses sur painInNotes : négations, « mal » adverbe, note 0/10, restriction après la négation, deux phrases, majuscules, accents | Coach › Fiche élève, Site coach › Fiche, Séance relue | vécu 09/12, audit de la fiche élève (branche fiche-eleve) | P2 | unitaire | déjà couvert par tests/unit/review.mjs, tests/unit/coach-week.mjs |
| SB-477 | « En retard : 2 sur 3 d'habitude » le dimanche matin alors qu'une séance dans la journée suffit | coachWeekLate compte aujourd'hui tant qu'il n'y a pas de séance ce jour-là ; dimanche avec ou sans séance, vendredi, mardi | Coach › Fiche élève, Site coach › Liste et Fiche | vécu 09/12, audit de la fiche élève (branche fiche-eleve) | P2 | unitaire | déjà couvert par tests/unit/coach-week.mjs |

### Mensurations

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-174 | Mensurations en cm et pouces mélangées | Aller-retour cm ↔ pouces stable | Mesures | externe : https://www.stevemoser.org/posts/dev/falsehoods-programmers-believe-about-systems-of-measurement.html | P3 | propriété fast-check | en partie : tests/unit/body-measures.mjs ; reste à faire |

### Social

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-175 | Ami retiré : ses séances, commentaires et réactions restent visibles | Après le retrait : fil sans ses séances, vérifié par la RLS | Amis, Fil | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | pgTAP/SQL | en partie : tests/sql/social_test.sql ; reste à faire |
| SB-176 | Commentaire envoyé sur une séance supprimée entre-temps | Supprimer la séance pendant qu'un ami écrit : échec propre (404 géré), texte gardé | Commentaires | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | E2E dédié | à faire |

### Bilans

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-177 | Bilan avec 0, 1 ou 20 photos, une vidéo et un vocal : le coach ne voit pas exactement ce qui a été envoyé | Envoyer chaque combinaison, comparer côté coach | Bilans, Bilans média | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | E2E dédié | en partie : tests/test_bilans_media.py ; reste à faire |

### Messages

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-178 | Deux messages au même horodatage affichés dans un ordre qui change | Tri (created_at, id) ; propriété : ordre stable | Messages coach, Commentaires | externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P2 | propriété fast-check | à faire |

<a id="f09"></a>

## F09. Saisie, textes, Unicode et import

*Grille « pire testeur » : test_pires_testeurs.py + inventaire tools/champs.* Chaque champ reçoit les pires valeurs, tapées ou collées ; limite client = limite serveur ; jamais une valeur fausse enregistrée en silence.

### Tous les champs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-179 | Limites client et serveur différentes, refus silencieux, invisibles seuls acceptés (U+200B, U+FEFF) | Inventaire statique de chaque champ, fuzz : vide, invisibles, 5 000 caractères, emoji, RTL | toutes | vécu 20/11 (236475b3) | P1 | unitaire + E2E dédié | déjà couvert par tests/unit/champs.mjs, tests/test_pires_testeurs.py |

### Nombres

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-180 | type="number" : « 175,5 » efface la taille, « 1e3 » vaut 1, « 60abc » vaut 60 ; num() non strict | Saisir 22,5, 22.5, 1 000, 1e9, 60abc : bonne valeur ou refus visible | Charges, Mesures, Profil | vécu 20/11 (236475b3), 12/11 audit m3 (8e4f270b) ; externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | unitaire + E2E dédié | déjà couvert par tests/unit/champs.mjs, tests/test_pires_testeurs.py |
| SB-181 | Chiffres arabes orientaux (٣٥) ou pleine largeur (３５), unité collée « 80kg » | Entrées BLNS « Unicode Numbers » : refus ou normalisation | Charges | externe : https://github.com/minimaxir/big-list-of-naughty-strings ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | E2E dédié | à faire |
| SB-455 | « 8,5 » reps (clavier numérique d'Android, clavier externe, collage) enregistré comme 85 reps, « 1:30 » de gainage comme 130 s : faux record, volume décuplé | Reps « 8,5 », « 8.5 », maintien « 1:30 » : refusés à la validation (champ signalé), jamais enregistrés ; « 12abc » reste nettoyé en 12 | Séance, Séance passée, Sous-séries, Second côté | vécu 10/12 chasse séance (ce commit) | P1 | unitaire | déjà couvert par tests/unit/seance-extremes.mjs |

### Textes longs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-182 | Retouche d'une note de 3 000 caractères tronquée à la limite ; collage coupé alors qu'il tenait ; coupe silencieuse à 20 000 caractères à l'import | Donnée d'avant plus longue que la limite, collage au milieu | Notes, Import | vécu 20/11 (c1e709ac), 27/11 audit import | P1 | unitaire | déjà couvert par tests/unit/champs.mjs |

### Emoji

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-183 | Texte coupé au milieu d'un emoji (Live Activity, notes) | fc.string({unit: 'grapheme'}) : jamais de demi-paire | Live Activity, Notes | vécu 07/12 audit n°34 (236475b3) ; externe : https://github.com/minimaxir/big-list-of-naughty-strings | P1 | propriété fast-check | déjà couvert par tests/unit/champs.mjs |

### Noms

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-184 | Aliment au nom sans lettre latine perdu dans la liste de courses (normalisation qui vide la chaîne) | Noms CJK, arabes, emoji seuls dans chaque normalisation | Liste de courses | vécu 30/11 audit liste de courses | P1 | unitaire | à faire |
| SB-185 | Noms à une lettre, sans nom de famille, CJK, RTL, « Null », « undefined » cassent l'affichage ou la recherche | « Ō », « Madonna », « 田中太郎 », « محمد », « null » : enregistrés et affichés partout | Profil, Social, Coach, Push | externe : https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/ ; https://github.com/minimaxir/big-list-of-naughty-strings | P2 | E2E dédié | à faire |
| SB-186 | Caractère RLO (U+202E) qui inverse un pseudo (usurpation) ; contrôles U+0000 collés | Normalisation des pseudos ; \u0000 nettoyé avant envoi | Pseudos, Messages | externe : https://github.com/minimaxir/big-list-of-naughty-strings | P2 | unitaire | à faire |

### Recherche

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-187 | « developpe couche » ne trouve pas « Développé couché » ; « İSTANBUL » casse la recherche ; NFC et NFD en doublons | Recherche normalisée NFD sans diacritiques ; unicité sur le texte normalisé | Bibliothèque, Amis | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://github.com/minimaxir/big-list-of-naughty-strings ; https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/ | P2 | unitaire + pgTAP/SQL | en partie : tests/test_exos_elkoue.py ; reste à faire |

### Textes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-188 | Espaces seuls, espace en tête, \r\n : règle différente client et serveur | Commentaire « ␣␣␣ » refusé, rognage cohérent | Commentaires, Messages | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | unitaire | en partie : tests/unit/champs.mjs ; reste à faire |
| SB-189 | Filtre de mots qui bloque des noms réels (« Dick », « Scunthorpe ») | Ces noms passent | Commentaires, Pseudos | externe : https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/ | P3 | unitaire | à faire |
| SB-190 | La casse d'un nom est modifiée de force | Aucun toUpperCase ni capitalize sur un nom affiché | Pseudos | externe : https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/ | P3 | unitaire (contrôle statique) | à faire |
| SB-451 | Version anglaise des pages juridiques en décalage avec la française (autres prix, autre essai, autre délai) | Conditions de vente : mêmes prix et mêmes essais (3 mois, 2 mois, 7 jours) en français et en anglais ; durées et données annoncées dans les deux langues | Pages juridiques | chasse du 10/12, sans bug | P3 | unitaire | déjà couvert par tests/unit/juridique.mjs |
| SB-452 | Guide de l'app qui décrit un bouton renommé ou disparu, une action qui n'existe plus, ou la section Abonnement quand le verrou est éteint | Chaque libellé [cité] et chaque action du guide existent dans l'app ; sujets iPhone signalés ; version Android sans Apple ni iCloud ; sujet introuvable : message, pas d'écran blanc | Guide | chasse du 10/12, sans bug | P2 | unitaire + E2E dédié | déjà couvert par tests/unit/guide.mjs, tests/test_guide.py |

### Import de sauvegarde

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-191 | Import qui accepte weight 1e308, reps 99999999, 1 000 muscles de 5 000 caractères, schema 99, clés __proto__ et constructor | sanitizeData et les parseurs aux bornes, 100 000 niveaux d'imbrication : tout borné ou refusé | Import, Sauvegarde | vécu 18/10 audit n°14-15, 27/11 (constructor) | P1 | propriété fast-check + unitaire | déjà couvert par tests/test_securite.py, tests/unit/plan-import.mjs |

### Import de programme

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-192 | Moteur d'import mesuré sur un corpus écrit par nous (98 %) et faux sur le réel (0 à 47 %) | Corpus réel obligatoire dans la mesure | Import de programme | vécu 27/11 panel corpus réel | P1 | CI de nuit | déjà couvert par tests/unit/plan-import-reel.mjs, .github/workflows/corpus-reel.yml |

### Import CSV

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-193 | Export puis réimport dans un compte neuf : champs perdus (accents, kg/lb) | Créer une séance, exporter, réimporter, comparer champ par champ | Sauvegarde, Import Hevy/Strong | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | E2E dédié | en partie : tests/test_import.py ; reste à faire |

### Import IA

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-194 | Injection de prompt dans la photo du programme | Image avec « ignore les consignes » : sortie au schéma strict, aucun champ hors schéma | Import IA | externe : https://genai.owasp.org/llmrisk/llm01-prompt-injection/ | P1 | Deno | déjà couvert par tests/deno/injection_ia.test.ts (texte et photo seulement dans le message utilisateur ; réponse qui obéit à l'injection revalidée) |
| SB-195 | Sortie de l'IA mal formée ou aberrante (JSON invalide, 500 séries, charge 9999) | 20 sorties malformées : validation par schéma, un réessai, mêmes contraintes que la saisie | Import IA | externe : https://genai.owasp.org/llmrisk/llm01-prompt-injection/ ; https://www.developsense.com/resource/htsm.pdf | P2 | Deno | en partie : tests/deno/plan_import_ai.test.ts ; reste à faire |
| SB-196 | Photo floue, à l'envers ou sans programme : programme vide créé | Image vide, tournée, photo de chat : « rien reconnu » | Import IA | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | Deno | à faire |
| SB-197 | Unités mélangées sur la feuille ; régression des prompts | 10 photos annotées : taux de champs exacts au-dessus d'un seuil | Import IA | externe : https://www.stevemoser.org/posts/dev/falsehoods-programmers-believe-about-systems-of-measurement.html | P3 | CI de nuit | en partie : .github/workflows/corpus-reel.yml ; reste à faire |
| SB-198 | Coût : réessais en boucle sur une grosse image | Au plus 1 appel + 1 réessai par import, image réduite avant envoi | Import IA | vécu (mémoire IA économe) | P2 | Deno | en partie : tests/deno/plan_import_ai.test.ts ; reste à faire |

<a id="f10"></a>

## F10. Stockage local, cycle de vie de la WebView et pont Capacitor

*Grille : fermeture ; fautes injectées sur le stockage et le pont natif.* Le stockage peut être vidé, plein ou corrompu ; la WebView peut être tuée ; le pont natif peut échouer : jamais de perte silencieuse ni d'écran blanc.

### Sauvegarde locale

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-199 | « Supprimer toutes les données » efface la copie de secours au lancement suivant (schema absent) | Cycle effacer, relancer : depuis le 09/12, l'effacement demandé ne garde AUCUNE copie (ppl_v2_backup absent, tests/test_unites_effacement.py) | Sauvegarde | vécu 18/10 audit n°10 (049fc270) | P1 | unitaire | déjà couvert par tests/unit/run.mjs (normalizeData), tests/test_securite.py |
| SB-200 | setItem en échec : backupEnabled reste vrai, le save() suivant écrase ppl_v2.json avec des données vides ; catch muet | Injection QuotaExceeded et lecture native en échec : aucune écriture vide, erreur remontée | Sauvegarde, Synchro | vécu 18/10 audit n°20, 07/12 RSSI mineur 2 (7888bfbd) ; externe : https://webkit.org/blog/14403/updates-to-storage-policy/ | P1 | unitaire | en partie : tests/unit/sync-trois-voies.mjs (QuotaExceeded) ; reste à faire |

### Stockage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-201 | QuotaExceededError au N-ième setItem (quota WKWebView 15 % du disque) : séance perdue | setItem qui lève au N-ième appel : repli en mémoire, alerte, rien perdu | Séance, Sauvegarde | externe : https://webkit.org/blog/14403/updates-to-storage-policy/ | P1 | unitaire + E2E dédié | à faire |
| SB-202 | localStorage vidé par iOS (espace disque) ou par Safari après 7 jours : données non synchronisées perdues | Vider le stockage avec une file non envoyée : perte détectée, reprise depuis le serveur, message | Démarrage, Synchro | externe : https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ ; https://capacitorjs.com/docs/guides/storage | P1 | E2E dédié | à faire |
| SB-203 | JSON corrompu ou d'une ancienne version dans une clé : écran blanc | Pour chaque clé connue : chaîne au hasard, « { », « null », ancien objet ; l'app démarre et répare | Démarrage | externe : https://www.developsense.com/resource/htsm.pdf | P1 | propriété fast-check | à faire |
| SB-204 | Migration des clés locales entre deux OTA non idempotente | Instantanés N-1 et N-2 migrés deux fois : même résultat | Démarrage | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P1 | unitaire | en partie : tests/unit/run.mjs (normalizeData, loadData) ; reste à faire |
| SB-205 | Retour arrière : la version N ne lit plus les données migrées par N+1 | Migrer en N+1 puis charger le code N : champs inconnus ignorés sans plantage | OTA, Démarrage | externe : https://www.developsense.com/resource/htsm.pdf | P1 | unitaire | en partie : tests/app_avant.sh, tests/test_blocs.py ; reste à faire |
| SB-206 | Changement de schéma ou d'hôte Capacitor (iosScheme, hostname) : localStorage repart à vide | Configuration figée en référence : échec si elle change | Coquille iOS et Android | externe : https://github.com/ionic-team/capacitor/issues/7548 | P1 | unitaire (contrôle statique) | à faire |
| SB-207 | Auth Supabase sans stockage disponible : getSession null en silence, déconnexion muette | storage qui lève : message « stockage indisponible » | Compte | externe : https://github.com/supabase/auth-js/issues/539 | P2 | unitaire | à faire |
| SB-208 | navigator.storage.persist refusé ou estimate faible : cache des médias pas purgé avant les données | persist → false, quota 5 Mo : purge LRU des médias d'abord | Vidéos, Photos | externe : https://webkit.org/blog/14403/updates-to-storage-policy/ | P3 | E2E dédié | à faire |
| SB-209 | Navigation privée : setItem lève ou ne garde rien | Parcours d'inscription dans un contexte neuf : pas de plantage, avertissement | Site coach, PWA | externe : https://webkit.org/blog/14403/updates-to-storage-policy/ | P3 | E2E dédié | à faire |
| SB-210 | Une logique d'auth dépend de document.cookie (non fiable dans WKWebView) | Recherche : aucun document.cookie dans l'app native | Compte | externe : https://github.com/ionic-team/capacitor/issues/1373 | P2 | unitaire (contrôle statique) | à faire |

### Cycle de vie

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-211 | Écran blanc au retour après des heures en arrière-plan (WebView tuée, rechargement sur une route profonde) | Rechargement à froid sur chaque route profonde : jamais de body vide | Navigation | externe : https://github.com/ionic-team/capacitor/issues/7793 | P1 | E2E dédié | à faire |
| SB-212 | Rotation pendant un formulaire, clavier ouvert : saisie ou focus perdus | 390×844 vers 844×390 avec le focus dans un champ de charge | Séance | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P2 | E2E dédié | à faire |

### Pont natif

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-213 | Module natif jamais enregistré (« not implemented on ios ») : contrôleur créé dans le SceneDelegate | Lire le Swift réel : chaque module du JS enregistré par le contrôleur réel | Santé, Musique, tous les modules | vécu 16/10 (e1c589c2) ; externe : https://github.com/ionic-team/capacitor/issues/7961 | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/run.mjs (SceneDelegate → MainViewController) |
| SB-214 | Premier lancement bloqué sur l'écran de démarrage (registerPlugin non embarqué) | Lancement à froid de la vraie coquille en CI | Démarrage | vécu 16/10 (2c488539) | P1 | vrai iPhone (simulateur en CI) | à faire |
| SB-215 | Fichier Swift absent de la cible Xcode (« LiveActivityPlugin introuvable ») | Chaque fichier Swift de module est dans la cible App | Live Activity, modules | vécu 17/10 (bcde7221) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/native-contract.mjs (chaque module Swift dans le projet Xcode), tests/unit/run.mjs |
| SB-216 | Pont en échec contrôlé non géré (rejet, module absent dans une build N-1, catch muet) | Simuler l'absence et le rejet de chaque module : repli sans exception | tous les modules | vécu 18/10 audit n°20 ; externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P1 | unitaire | en partie : tests/unit/native-contract.mjs (contrat JS ↔ Swift et Kotlin : méthodes, clés, événements ; chaque appel natif protégé par try, quiet ou .catch), tests/unit/visio-voip.mjs, tests/unit/age-range.mjs ; reste à simuler l'absence de chaque module (build N-1) |
| SB-217 | « await Plugin » bloqué en silence (proxy thenable, Capacitor 8.0.3) | Lint : aucun await d'un plugin sans appel de méthode | tous les modules | externe : https://github.com/ionic-team/capacitor/issues/8469 | P2 | unitaire (contrôle statique) | à faire |
| SB-218 | Versions de @capacitor/core, ios, android et des plugins désaccordées : écouteurs muets | package.json et Package.resolved : mêmes versions | Coquille | externe : https://github.com/ionic-team/capacitor/issues/2654 | P2 | unitaire (contrôle statique) | en partie : tests/unit/android.mjs (core = android) ; reste à faire |
| SB-219 | Avertissement « does not adopt UIScene lifecycle » qui deviendra un assert | Échec du build iOS si le journal contient l'avertissement | Coquille iOS | externe : https://github.com/ionic-team/capacitor/issues/7961 | P3 | CI de nuit | à faire |
| SB-220 | Service worker actif dans l'app native : script Capacitor non injecté | Dans la coquille : aucune inscription de service worker | Coquille | externe : https://github.com/ionic-team/capacitor/issues/5278 | P2 | unitaire | à faire |
| SB-221 | WKAppBoundDomains mal réglé : injection JS et messageHandlers refusés | Si présent : domaines complets et limitsNavigations vérifiés | Coquille iOS | externe : https://webkit.org/blog/10882/app-bound-domains/ | P3 | unitaire (contrôle statique) | à faire |
| SB-222 | Erreur window.Capacitor.triggerEvent is not a function à chaque OTA (pont évalué pendant le rechargement Capgo) | Rechargement OTA en plein événement natif : aucune erreur | OTA, Pont | vécu 07/12 prod (non corrigé) | P1 | E2E dédié + vrai iPhone | à faire |

### Site installé

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-223 | Message « installe le site pour garder tes données » montré à tort (web app installée et onglet Safari n'ont pas le même compteur ITP) | display-mode standalone émulé puis non : message seulement dans l'onglet | Site coach installable | externe : https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ | P3 | E2E dédié | en partie : tests/test_coach_web_installer.py ; reste à faire |

<a id="f11"></a>

## F11. Mises à jour à chaud (OTA), service worker et cache

*Grille : deux appareils (N-1 contre N) ; contrôle statique des fichiers.* Le nouveau code doit tourner sur l'ancienne coquille, l'ancien client doit survivre aux nouvelles données, le cache doit suivre le contenu.

### Service worker

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-224 | Code nouveau publié sous l'ancien nom de cache : PWA installées sur l'ancien code ; branche qui garde le même CACHE que main | CACHE dérivé du contenu (hash) : change si un fichier en cache change | sw.js, site coach | vécu 18/10 audit n°5, 26/11 exo-double | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/sw-cache.mjs (CACHE et OFFLINE changent dès qu'un fichier en cache change, contre origin/main et le commit précédent, en CI) |
| SB-225 | ASSETS cassé à la fusion (ligne en double, keyboard.js ou sync-programmes.js perdus) : SW jamais prêt | ASSETS = exactement les fichiers chargés par index.html, sans doublon ; installation réussie | sw.js | vécu 27/11 (377a9215), 01/12 (5348f022), 07/12 (8c091a56) | P1 | unitaire (contrôle statique) + E2E dédié | en partie : tests/unit/sw-cache.mjs (ASSETS sans doublon, fichiers existants, js et css = exactement ceux d'index.html), tests/test_lot2.py ; reste l'installation réelle du service worker en E2E |
| SB-226 | HTML neuf avec JS ancien en cache (mélange v1/v2) | index.html v2 + app.js v1 en cache : écart détecté, rechargement | sw.js | externe : https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié | à faire |
| SB-227 | Réponse d'API Supabase ou POST mis en cache par erreur | Aucune réponse /rest ou /auth servie par le SW | sw.js | externe : https://www.developsense.com/resource/htsm.pdf | P1 | E2E dédié | à faire |
| SB-228 | SW effacé (ITP 7 jours) ou cache plein : mode hors ligne cassé | Supprimer le SW puis hors ligne : « connexion requise » ; cache.put qui lève : réseau servi | Site coach, PWA | externe : https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ ; https://webkit.org/blog/14403/updates-to-storage-policy/ | P3 | E2E dédié | à faire |

### Versions

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-229 | « Nécessite une nouvelle version » quand l'OTA en ligne est plus ancienne que la build ; « disponible » alors que min_build ne dépasse pas la build | Table des comparaisons build/OTA/min_build | Mises à jour | vécu 31/10 (eef8b5e6), 18/11 (5568b5e3) | P1 | unitaire | déjà couvert par tests/unit/min-build.mjs, tests/test_maj_obligatoire.py |
| SB-230 | Bundle web qui appelle une API native absente de la build installée | Garde des OTA : fonction absente de la dernière build refusée | OTA | externe : https://capgo.app/docs/plugins/updater/api/ | P1 | unitaire | déjà couvert par tests/unit/features.mjs (garde des mises à jour à chaud) |
| SB-231 | Ancien client (N-1) qui renvoie une donnée sans les champs nouveaux (défi sans days, bloc écrasé, charges du site effacées) | Suite de synchro jouée avec le code N-1 (worktree) contre N, dans les deux sens, par le vrai serveur | Synchro, Défis, Blocs, Coach | vécu 24/11 (3f5c2cd6), 25/11 (51229310), 26/11 (6460e5a1), 01/12 (79ddb49a), 06/12 nuit n°13 (8c5b463c) | P1 | E2E dédié + CI de nuit | en partie : tests/app_avant.sh, tests/test_blocs.py, tests/unit/blocks.mjs, tests/unit/version-avant.mjs (T05 : version publiée avant, relue par celle-ci puis rendue, deux appareils N-1 et N sur le même compte, champs inconnus jamais effacés ; faux serveur) ; reste le vrai serveur (pile Supabase locale) |
| SB-232 | Ordre des séances perdu : jsonb trie les clés d'un objet | Aller-retour par le vrai serveur (jsonb) : ordre gardé | Programmes | vécu 03/11 (55564fc6) | P1 | pgTAP/SQL | en partie : tests/test_mes_programmes.py ; reste à faire |

### OTA

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-233 | OTA installée seulement à la fermeture complète : des jours d'attente | Cycle de vie réel : installation au retour au premier plan | OTA | vécu 28/10 (496ca53f) | P1 | vrai iPhone | à faire |
| SB-234 | notifyAppReady trop tard (10 s, ou arrière-plan) : retour arrière intempestif | Appelé avant tout await réseau, en moins de 2 s avec CPU ralenti ×6 | OTA | externe : https://capgo.app/docs/plugins/updater/api/ ; https://github.com/Cap-go/capacitor-updater/issues/502 | P1 | unitaire + vrai iPhone | à faire |
| SB-235 | Fichiers manquants dans le zip OTA (CSS, images) | Liste du zip = fichiers référencés par index.html ; aucune 404 sur le bundle décompressé | Publication OTA | externe : https://github.com/Cap-go/capacitor-updater/issues/98 | P1 | unitaire (contrôle statique) | à faire |
| SB-236 | Checksum faux ou ignoré : bundle corrompu installé ; bundle modifié en transit | SHA-256 comparé ; test négatif avec un octet modifié | Publication OTA | externe : https://github.com/Cap-go/capacitor-updater/issues/273 ; externe : https://capgo.app/docs/plugins/updater/api/ | P1 | unitaire (contrôle statique) + vrai iPhone | à faire |
| SB-237 | Coupure réseau au milieu du téléchargement sans erreur levée (iOS) | Couper à 50 % : downloadFailed ou délai géré, bundle courant gardé | OTA | externe : https://github.com/Cap-go/capacitor-updater/issues/210 | P2 | vrai iPhone | à faire |
| SB-238 | index.html perdu après plusieurs mises à jour ; première mise à jour sur iPad ; bundle effacé par une nouvelle build native | 20 mises à jour successives ; installation TestFlight puis OTA | OTA | externe : https://github.com/Cap-go/capacitor-updater/issues/442 ; https://github.com/Cap-go/capacitor-updater/issues/490 ; https://capgo.app/docs/plugins/updater/api/ | P2 | vrai iPhone | à faire |
| SB-239 | Mise à jour appliquée en pleine séance, appel ou envoi | Politique : pas de séance, d'appel ni d'envoi en cours avant set/reload | OTA | externe : https://capgo.app/docs/plugins/updater/api/ | P1 | unitaire | à faire |
| SB-240 | Bundle qui plante au démarrage : boucle de retours arrière | Bundle cassé sur le canal de test : retour en moins de 15 s, pas de boucle | OTA | externe : https://capgo.app/docs/plugins/updater/api/ | P2 | vrai iPhone | à faire |
| SB-241 | Version affichée et version des rapports d'erreur différentes de celle du bundle ; setChannel au démarrage | Version = package.json du bundle ; aucun setChannel au démarrage | OTA, Erreurs | externe : https://capgo.app/docs/plugins/updater/api/ | P3 | unitaire | à faire |
| SB-242 | OTA partie avec un bug bloquant, sans relecture du code (tests verts seuls) | Relecture auditeur-senior obligatoire avant tout gros OTA (publier.sh) | Publication | vécu 26/10 OTA 605aa68 | P1 | CI de nuit | en partie : publier.sh (contrôles scripts-code) ; reste à faire |
| SB-243 | Données d'une très vieille build (N-5) cassées par la mise à jour native | Installer N-5, créer des données, mettre à jour vers N : intactes | Mise à jour App Store | externe : https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P2 | vrai iPhone | à faire |

<a id="f12"></a>

## F12. Comptes, authentification et changement de compte

*Grille : deux appareils, réseau ; plusieurs onglets Playwright.* Déconnexion voulue, session finie ailleurs, autre compte : caches d'autrui effacés, file et brouillons du même compte gardés.

### Changement de compte

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-244 | Caches d'autrui pas purgés à la déconnexion (Amis, coach, notes, mensurations, clés mdlf_checkin*) ; données de A visibles par B | A crée des données, se déconnecte, B se connecte : aucune clé, cache SW ni image de A lisible (effacement par préfixe) | Compte, Social, Coach, Bilans | vécu 27/10 (b746badd), 06/11 (d46b750a, 74cc828d), 06/12 RSSI m2 (c771cc9e) ; externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | E2E dédié | en partie : tests/unit/checkins-eleve.mjs, tests/unit/sync.mjs ; reste à faire |
| SB-245 | Jeton push resté sur l'ancien compte après une session finie hors de l'app | Session finie ailleurs, B se connecte : jeton libéré | Notifications | vécu 31/10 (b3691231) | P1 | unitaire | déjà couvert par tests/unit/push.mjs |

### Site coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-246 | « Rester connecté » changé dans un autre onglet : brouillon perdu, faux « 30 minutes », clés -code-verifier oubliées dans l'autre stockage | Changer le choix dans un onglet : brouillon gardé ; clés auth effacées par préfixe | Site coach | vécu 26/11 (0688b758) | P1 | E2E dédié | en partie : tests/unit/coach-web-drafts.mjs ; reste à faire |
| SB-247 | Identifiant Google ou Apple inconnu : compte vide laissé ; quota épuisable par un seul Google | Connexion d'un inconnu : aucun compte créé ; sous-limite | Site coach › Connexion | vécu 26/11 (580b71c6, fa03e8f7) | P1 | E2E dédié + pgTAP/SQL | déjà couvert par tests/test_coach_web_google.py, tests/sql/compte_vide_site_coach_test.sql |

### Sessions

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-248 | Rafraîchissements concurrents entre onglets puis déconnexion ; jeton à usage unique réutilisé | Trois onglets, JWT de 60 s, 2 min : tous connectés, un seul rafraîchissement | Site coach | externe : https://github.com/supabase/auth-js/issues/213 ; https://supabase.com/docs/guides/auth/sessions | P1 | E2E dédié | à faire |
| SB-249 | Verrou LockManager pas libéré : connexion bloquée sans fin ; retour sur l'onglet après 30 s figé | Verrou gardé par un autre onglet : réponse en 10 s ; caché 30 s puis visible | Site coach, Compte | externe : https://github.com/supabase/supabase-js/issues/2013 | P2 | E2E dédié | à faire |
| SB-250 | Appel Supabase dans onAuthStateChange : l'appel suivant ne revient jamais ; boucle TOKEN_REFRESHED puis SIGNED_OUT | Lint : aucun await supabase dans le rappel ; au plus 2 TOKEN_REFRESHED par minute | Compte | externe : https://github.com/supabase/auth-js/issues/762 ; https://github.com/supabase/supabase-js/issues/2126 | P2 | unitaire (contrôle statique) + E2E dédié | à faire |
| SB-251 | Horloge de l'appareil à ±3 h ou en l'an 2000 : JWT vu expiré, boucle de rafraîchissement | Connexion et enregistrement d'une séance ou message clair | Compte | externe : https://supabase.com/docs/guides/auth/sessions ; https://infiniteundo.com/post/25326999628/falsehoods-programmers-believe-about-time | P2 | piège PPL_BUG=horloge | à faire |
| SB-252 | Session supprimée côté serveur mais JWT encore accepté par une fonction Edge | JWT valide dont la session est supprimée : 401 | Edge Functions | externe : https://supabase.com/docs/guides/auth/sessions | P2 | Deno | à faire |
| SB-253 | Sessions Supabase Auth sans fin par défaut | Contrôle de configuration (durée, inactivité) | Auth | vécu 01/12 (bc80c083) | P1 | CI de nuit | à faire |

### Adresses mail

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-254 | Email avec +suffixe, majuscules ou apostrophe refusé ou dédoublonné à tort ; changement d'adresse qui casse le lien coach | Inscription et connexion avec ces formes ; changer l'adresse | Compte | externe : https://beesbuzz.biz/code/439-Falsehoods-programmers-believe-about-email | P2 | E2E dédié | à faire |

### Apple

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-255 | Connexion Apple : nom absent à la 2e connexion, « undefined » affiché | Profil à nom vide : repli lisible | Compte | externe : https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/ | P3 | unitaire | en partie : tests/test_compte.py ; reste à faire |

### Suppression

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-256 | delete-account accepte un corps vide (preuve de fraîcheur absente) | Appel sans preuve : refus | Supprimer le compte | vécu 25/10 (72b007da) | P1 | Deno | déjà couvert par tests/deno/edge.test.ts, tests/unit/account.mjs |
| SB-257 | Suppression de compte incomplète (lignes, fichiers Storage, jetons push) | Supprimer le compte : zéro ligne, zéro fichier, zéro jeton | Supprimer le compte | externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | pgTAP/SQL | en partie : tests/unit/coach-photos-purge.mjs ; reste à faire |

### Démo Apple

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-258 | Compte de démo qui garde sessions ou identités Apple et Google après révocation | Révoquer : plus aucune session ni identité | Revue Apple | vécu 01/12 revue Apple M1 (6fe0b636) | P1 | pgTAP/SQL | déjà couvert par tests/sql/revue_apple_test.sql, tests/deno/review_signin.test.ts |

<a id="f13"></a>

## F13. Serveur : RLS, fonctions SQL, Edge, cron et Storage

*pgTAP par rôle, Deno, lints splinter.* Chaque table, RPC et fonction Edge appelée en anon, par un autre compte, bloqué, mineur, sans consentement : refus attendu, erreurs propres.

### Droits

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-259 | Un élève, un coach bloqué ou un autre compte lit ce qu'il ne doit pas (santé, bilans, blocage hors bilans, comptes bloqués reliés) | Matrice table × opération × rôle (anon, élève, coach de l'élève, autre coach, ami, bloqué, mineur) générée depuis un YAML | toutes | vécu 25/11 audit santé B1-B2 (26e1d740), 25/11 (c9f50d35) ; externe : https://supabase.com/docs/guides/local-development/testing/overview ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | pgTAP/SQL | en partie : tests/sql/droits_matrice_test.sql (droits figés de anon, authenticated et service_role sur les 62 tables et 195 fonctions de public ; 75 fonctions à uuid appelées par l'autre coach, l'autre élève et un inconnu sans rien lire ni changer), tests/sql/sante_coach_test.sql, tests/sql/blocage_coupe_coach_test.sql ; reste les rôles bloqué, ami et mineur dans le balayage |
| SB-260 | IDOR : changer l'id dans la requête PostgREST | JWT de A : toutes les ressources de B en GET, PATCH, DELETE → 0 ligne ou 401/403/404 | toutes | externe : https://top10.owasp.org/2025 ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | pgTAP/SQL + Schemathesis | en partie : tests/sql/droits_matrice_test.sql (id d'un autre en lecture, modification, effacement, insertion et upsert sur profiles, sessions et user_profiles ; RPC appelées avec l'id d'un autre) ; reste le fuzz de l'API PostgREST (Schemathesis) |
| SB-261 | Le coach garde l'accès aux bilans et photos après la fin du lien ; l'élève change de coach | Supprimer le lien : SELECT vide sur bilans, photos, messages, programmes | Coach | externe : https://www.developsense.com/resource/htsm.pdf | P1 | pgTAP/SQL | en partie : tests/sql/droits_matrice_test.sql (lien supprimé : l'ancien coach ne lit plus rien, le nouveau ne voit ni l'ancien échange ni les accords donnés à l'ancien), tests/sql/coach_test.sql ; reste les fichiers Storage |
| SB-262 | Élève de coach gratuit alors que le coach a perdu son rôle (in_team sans coach_at) | Retirer le rôle du coach : l'élève perd la gratuité | Payant, Coach | vécu 17/11 (mémoire payant) | P1 | pgTAP/SQL | déjà couvert par tests/sql/eleves_gratuits_test.sql |
| SB-263 | revoke_coach sans ligne « revoked » pour un coach créé sans demande | Révoquer un coach sans demande : ligne écrite | Coach | vécu 01/12 (bc80c083) | P1 | pgTAP/SQL | en partie : tests/sql/payant_plus_test.sql ; reste à faire |

### Fonctions definer

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-264 | Fonction security definer sans search_path, exécutable par anon, qui renvoie des lignes interdites | pg_proc : search_path fixé ; has_function_privilege(anon) faux sauf liste blanche ; appel avec l'id d'un autre | toutes les RPC | externe : https://supabase.com/docs/guides/database/functions ; https://github.com/supabase/splinter/tree/main/lints | P1 | pgTAP/SQL | déjà couvert par tests/sql/conseillers_test.sql (search_path fixé partout, vide pour les security definer ; anon n'exécute que ping et visio_voip_respond ; schéma private fermé), tests/sql/droits_matrice_test.sql (appel avec l'id d'un autre) |
| SB-473 | Fonction proposée coach_week_notes (supabase/propositions) : notes d'élèves lues par un coach non relié ou après la fin du lien, séance datée dans le futur affichée sans fin, réponse sans plafond | Avant de la copier dans supabase/migrations : test SQL avec deux coachs et un lien supprimé (rien pour l'autre coach), anon refusé, filtre max_done_at, limite par élève, 8 jours au lieu de 7, fichier de retour arrière | Liste « Mes élèves » (douleur) | vécu 09/12, audit de la fiche élève (branche fiche-eleve) (proposition non appliquée) | P1 | pgTAP/SQL | à faire |

### RLS

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-265 | Table de public sans RLS, RLS sans politique, politique sur user_metadata, vue security definer, politiques permissives multiples | Requêtes sur pg_class, pg_policies, vues ; lints splinter en CI | toutes | externe : https://github.com/supabase/splinter/tree/main/lints | P1 | pgTAP/SQL + CI de nuit | déjà couvert par tests/sql/conseillers_test.sql (RLS sur toutes les tables de public, droits et politiques cohérents, aucune politique sur user_metadata, aucune vue security definer, pas de politiques permissives en double) |
| SB-266 | Nouvelle table sans GRANT : refusée en silence par l'API | has_table_privilege(authenticated, select) sur chaque table exposée | toutes | vécu (mémoire GRANTs 30/10) | P1 | pgTAP/SQL | déjà couvert par tests/sql/droits_matrice_test.sql (droits attendus figés par table : une table nouvelle sans GRANT, ou un droit en trop, fait échouer), tests/sql/conseillers_test.sql |

### Contraintes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-267 | Charge négative, reps à 0, RPE de 11, date dans le futur lointain : 500 au lieu de 400 | throws_ok sur chaque CHECK ; valeurs hors bornes → 400 | toutes | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | pgTAP/SQL | à faire |
| SB-268 | Bornes des entiers (2^31) dans les colonnes int | Insérer 2147483648 : erreur propre, saisie bornée | toutes | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | pgTAP/SQL | à faire |
| SB-269 | Suppression en cascade : exercice utilisé par 300 séances, compte supprimé | Historique intact ; plus aucune ligne liée au compte | Bibliothèque, Compte | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | pgTAP/SQL | à faire |

### Débit

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-270 | Pas de limite de débit : boucle d'insertion de réactions par un client modifié | 100 réactions/s avec un JWT : bloqué au-delà du seuil | Social | externe : https://top10.owasp.org/2025 | P2 | k6 | en partie : tests/sql/push_messages_test.sql (anti-rafale) ; reste à faire |

### Déclencheurs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-271 | Déclencheurs SQL qui avalent les erreurs sans trace (exception when others then null) | Aucune erreur avalée sans journal ; recherche statique des « when others » | Push, Social | vécu 01/11 (8b32be57) | P1 | unitaire (contrôle statique) + pgTAP/SQL | déjà couvert par tests/sql/conseillers_test.sql (« when others then null » interdit dans les déclencheurs, liste datée ailleurs) ; a trouvé 4 déclencheurs de notification qui avalaient encore les erreurs, correction préparée : supabase/migrations/20261207020000_declencheurs_push_journal.sql |

### Edge

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-272 | auth-guard : règle générique sans exception documentée casse une fonction publique | Garde statique : verify_jwt=false impose caller() d'abord, exceptions listées | Edge Functions | vécu 31/10 (6dc3d0ce) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/auth-guard.mjs |
| SB-273 | Fonction Edge face à une réponse REST en erreur, lente ou invalide : bloquée | fetch simulé : 500, 30 s, JSON invalide, 401 → code propre, AbortSignal.timeout | Edge Functions | externe : https://supabase.com/docs/guides/functions/unit-test | P2 | Deno | en partie : tests/deno/edge.test.ts ; reste à faire |
| SB-274 | JWT absent, expiré, d'une autre clé ou anon accepté | JWT RS256 de test pour chaque cas : 401 | Edge Functions | externe : https://supabase.com/docs/guides/functions/unit-test | P1 | Deno | déjà couvert par tests/deno/secrets_toutes.test.ts (19 fonctions : sans jeton, expiré, autre clé, clé anon, mauvais secret de cron → 401 sans écriture), tests/deno/edge.test.ts |
| SB-275 | Corps de requête fuzzé : 500 | fc.anything() comme corps : statut 4xx, jamais 500 | Edge Functions | externe : https://top10.owasp.org/2025 ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | Deno + propriété fast-check | à faire |
| SB-276 | Clé secrète (APNs, TURN) dans la réponse ou les journaux | Capturer console et réponse : aucune occurrence de la clé factice | Edge Functions | externe : https://developers.cloudflare.com/realtime/turn/generate-credentials/ | P1 | Deno | déjà couvert par tests/deno/secrets_toutes.test.ts (secrets factices dans 7 scénarios d'erreur par fonction : absents des réponses, en-têtes et console ; chaque secret ne part que vers son service) |
| SB-277 | Fonction appelée deux fois (réessai) : deux notifications ou deux débits | Même Idempotency-Key deux fois : un effet | Edge Functions | externe : https://top10.owasp.org/2025 | P1 | Deno | en partie : tests/deno/idempotence.test.ts (push-send, alerte-admin, strava-export, coach-request-alert : un effet ; report avec et sans la migration) ; BUG CONNU en production : le même signalement envoyé deux fois donne deux lignes et deux e-mails, correction préparée (supabase/migrations/20261207030000_signalement_doublon.sql, fonction Edge report, tests/sql/signalement_doublon_test.sql) ; reste verify-purchase et appstore-notify (dédoublonnage en base) |
| SB-278 | Timeout ou mémoire saturée sur une image IA lourde | Image de 12 Mo, 20 appels parallèles : réponse ou erreur propre | Import IA | externe : https://www.developsense.com/resource/htsm.pdf | P3 | Deno + k6 | à faire |
| SB-279 | Import IA sans connexion ou au-delà du quota ; cache des lignes commun aux comptes ; données de santé envoyées à l'IA | Sans JWT 401, au-delà du quota 429 ; cache clé par compte ; filtre de minimisation | Import IA | vécu 30/11 audit IA M1-B2 (a12f3ece) ; externe : https://top10.owasp.org/2025 ; https://github.com/OWASP/masvs/tree/master/controls | P1 | Deno | déjà couvert par tests/deno/plan_import_ai.test.ts, tests/unit/plan-import-ai.mjs |

### Cron

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-280 | pg_cron en UTC : rappels décalés d'une heure selon l'heure d'été ; jour de semaine faux en année bissextile | now() simulé au changement d'heure ; dates 29/02 au 07/03/2028 | Rappels, Défis | externe : https://github.com/citusdata/pg_cron/issues/16 ; https://github.com/citusdata/pg_cron/issues/329 | P2 | pgTAP/SQL | à faire |
| SB-281 | Tâche supprimée qui tourne encore, tâche jamais exécutée, deux exécutions qui se chevauchent, relance après échec à mi-lot | job_run_details comparé à cron.job ; tâche ping toutes les 5 min ; advisory lock ; échec au 50e élément puis relance : un envoi par personne | Tâches planifiées | externe : https://github.com/supabase/supabase/issues/41756 ; https://github.com/supabase/supabase/issues/1703 ; https://www.developsense.com/resource/htsm.pdf ; https://top10.owasp.org/2025 | P2 | pgTAP/SQL + CI de nuit | à faire |
| SB-282 | cron.job_run_details qui grossit sans purge (55 457 lignes, 26 Mo sur 48) | Tâche de purge présente, lignes de plus de 30 jours = 0 | Base | vécu 07/12 prod (a8e607cb) ; externe : https://github.com/citusdata/pg_cron/issues/416 | P1 | pgTAP/SQL | déjà couvert par tests/sql/purge_historique_cron_test.sql |
| SB-283 | Montée de Postgres : pg_cron sans chemin de mise à jour, tâches perdues | Après montée : cron.job comparé à la liste attendue | Base | externe : https://github.com/supabase/supabase/issues/46669 (titre seulement) | P3 | CI de nuit | à faire |

### Purge RGPD

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-284 | Étapes de la purge RGPD dans un seul bloc : une étape en échec bloque les suivantes sans alerte | Faire échouer une étape : les autres passent, alerte écrite | RGPD | vécu 01/12 (bc80c083) | P1 | pgTAP/SQL | déjà couvert par tests/sql/rgpd_durees_test.sql |

### Storage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-285 | Même photo envoyée deux fois : 400 Asset Already Exists ; envois concurrents au même chemin | Deux envois : nom unique ou upsert ; état affiché = fichier stocké | Photos de bilan, Photo de profil | externe : https://supabase.com/docs/guides/storage/uploads/standard-uploads | P2 | pgTAP/SQL + propriété fast-check | à faire |
| SB-286 | Photo remplacée mais le CDN sert l'ancienne | Remplacer la photo de profil : nouveau contenu ou nouveau chemin | Photo de profil | externe : https://supabase.com/docs/guides/storage/uploads/standard-uploads | P3 | E2E dédié | à faire |
| SB-287 | Gros fichier (vidéo 80 Mo) sur réseau mobile coupé à 60 % : marqué « envoyé » | 1 Mbit/s, coupure : reprise ou message, jamais « envoyé » | Bilans média | externe : https://supabase.com/docs/guides/storage/uploads/standard-uploads | P2 | piège PPL_BUG=lent + Toxiproxy | à faire |
| SB-288 | Type MIME déduit de l'extension (.MOV, sans extension, .HEIC) ; fichier de 0 octet ou .jpg contenant du HTML | Envoyer ces fichiers : type stocké juste, refus des fichiers piégés | Bilans média, Photos | externe : https://supabase.com/docs/guides/storage/uploads/standard-uploads ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P1 | pgTAP/SQL | en partie : tests/sql/bilans_media_test.sql ; reste à faire |
| SB-289 | Liste d'un bucket public ou chemin deviné : photos d'un autre élève lisibles | Client anon list() vide ; élève B download du chemin de A : 403 | Photos de bilan | externe : https://github.com/supabase/splinter/tree/main/lints ; https://top10.owasp.org/2025 | P1 | pgTAP/SQL | en partie : tests/sql/conseillers_test.sql (compartiments Storage privés et limités), tests/sql/photos_bilan_test.sql, tests/sql/bilans_media_test.sql ; reste list() anonyme et téléchargement du chemin d'un autre par l'API Storage |
| SB-290 | URL signée d'envoi trop longue, impossible à révoquer | Durée des URL signées ≤ N minutes | Bilans média | externe : https://supabase.com/docs/guides/storage/uploads/standard-uploads | P2 | Deno | à faire |
| SB-291 | Bilan supprimé mais fichier resté dans le bucket (RGPD) | Supprimer un bilan : préfixe Storage vide | Bilans, RGPD | externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | pgTAP/SQL | en partie : tests/unit/coach-photos-purge.mjs ; reste à faire |

### Charge

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-292 | Clés étrangères non indexées : requêtes lentes à mesure que les données grossissent | Lints splinter + EXPLAIN des 10 requêtes chaudes sur 1 million de lignes | Base | externe : https://github.com/supabase/splinter/tree/main/lints | P3 | pgTAP/SQL + CI de nuit | en partie : tests/charge/mesures_serveur.py ; reste à faire |

<a id="f14"></a>

## F14. Migrations et ordre de mise en production

*Montée, descente avec données, remontée ; client avec et sans chaque migration.* Chaque migration se défait avec des données et se rejoue ; le client marche avant et après ; l'ordre OTA, Edge, SQL est vérifié.

### Retour arrière

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-293 | Retour arrière qui casse sur des données nouvelles (lignes « none ») ou qui retire l'accès à tous | Monter, insérer des données nouvelles, descendre, remonter : pg_dump identique | toutes les migrations | vécu 31/10 (29a76b54, 5359a6db) | P1 | pgTAP/SQL | déjà couvert par tests/sql/*_rollback_test.sh, tests/sql/rollback_payant_plus.sh |

### Numéros

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-294 | Migrations renumérotées après fusion, tests qui citent l'ancien numéro | Numéros uniques et cités par les tests ; collision entre branches détectée | toutes | vécu 25/11, 01/12, 06/12 (de9aa791, bc80c083, 52927c93) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/migrations-ordre.mjs (numéros uniques, retour arrière et ligne d'ORDRE.md par migration, fichiers cités existants, collision et ordre contre origin/main), tests/sql/prod_order_test.sh |

### Ordre de prod

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-295 | Fonction Edge à déployer AVANT sa migration, OTA AVANT la migration ; accord posé avant la migration perdu | Client avec et sans chaque migration ; ordre OTA, Edge, SQL vérifié | Push, Diète, Coach | vécu 06/11 (ff4aed0d, d071a7b1), 17/11 (38c47376), 25/11 | P1 | pgTAP/SQL | déjà couvert par tests/sql/prod_order_test.sh, tests/sql/upgrade_test.sh |
| SB-296 | Fonction absente en prod (PGRST202) écrite au journal en boucle | Serveur sans la migration : échec propre, un seul journal | Push, VoIP | vécu 23/11 (e90471c8) | P1 | unitaire | déjà couvert par tests/unit/push.mjs, tests/unit/visio-voip.mjs |

### Registre

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-297 | Migration dite « PAS APPLIQUÉE » alors qu'elle l'est ; migration de la diète jamais appliquée en prod (colonnes vides) | Migrations du dépôt comparées aux objets en prod (sonde quotidienne) | toutes | vécu 24/11 (mémoire), 07/12 prod (20261203050000) | P1 | CI de nuit | à faire |

### Qualité

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-298 | Migration dangereuse (verrou long, NOT NULL sans défaut) ou non rejouable | squawk en CI, supabase db reset sur base vide à chaque PR | toutes | externe : https://github.com/marmelab/gremlins.js | P2 | unitaire (contrôle statique) + pgTAP/SQL | en partie : tests/sql/run.sh ; reste à faire |
| SB-299 | Migration qui échoue sur des données réelles | Restaurer un dump anonymisé, appliquer, lancer pgTAP | toutes | externe : https://www.developsense.com/resource/htsm.pdf | P2 | CI de nuit | en partie : tests/sql/upgrade/seed_20261028.sql ; reste à faire |

<a id="f15"></a>

## F15. Temps réel (Realtime)

*Playwright route_web_socket, Toxiproxy, pgTAP sur la publication.* Socket coupée en arrière-plan, jeton périmé, abonnement pendant la fermeture : le client revient et relit tout.

### Arrière-plan

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-300 | Socket coupée en arrière-plan sans erreur ; retour sans setAuth (JWT périmé) | Caché 6 min puis visible : SUBSCRIBED et relecture ; JWT de 60 s : message reçu ensuite | Messages, Visio | externe : https://github.com/supabase/realtime-js/issues/121 ; https://supabase.com/docs/guides/troubleshooting/realtime-handling-silent-disconnections-in-backgrounded-applications-592794 ; https://github.com/supabase/supabase-js/issues/2613 ; https://github.com/supabase/realtime-js/issues/123 | P1 | piège PPL_BUG=onglet + E2E dédié | à faire |

### Abonnement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-301 | Abonnement pendant la fermeture de la socket jamais rejoint ; SUBSCRIBED émis trop tôt | Faux WebSocket : réabonner 40 s après ; insérer 100 messages juste après SUBSCRIBED : tous visibles | Messages, Visio | externe : https://github.com/supabase/supabase-js/issues/2815 ; https://github.com/supabase/supabase-js/issues/1599 | P2 | E2E dédié | à faire |

### Coupure

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-302 | Changements faits pendant une coupure perdus | Couper 30 s, insérer 8 éléments, rétablir : les 8 apparaissent | Social, Messages | externe : https://github.com/supabase/supabase-js/issues/1599 | P2 | Toxiproxy + E2E dédié | à faire |

### Événements

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-303 | DELETE avec old réduit à la clé : plantage en lisant un champ | Supprimer un commentaire : retiré par id sans erreur | Commentaires | externe : https://supabase.com/docs/guides/realtime/postgres-changes | P2 | E2E dédié | à faire |
| SB-304 | Événements en double ou dans le désordre (UPDATE avant INSERT) : compteurs gonflés, résurrection | fc.scheduler sur l'ordre de livraison ; même INSERT deux fois | Réactions, Messages | externe : https://community.livekit.io/t/wifi-cellular-mid-call-what-livekit-already-handles-and-the-two-things-that-still-bite/1731 ; https://www.developsense.com/resource/htsm.pdf | P2 | propriété fast-check | à faire |

### Publication

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-305 | Table absente de la publication, ou sans politique SELECT : rien n'arrive, aucune erreur | pg_publication_tables = liste attendue ; politique SELECT par table | Messages, Visio | externe : https://supabase.com/docs/guides/realtime/postgres-changes | P1 | pgTAP/SQL | déjà couvert par tests/sql/conseillers_test.sql (publication supabase_realtime figée, canaux privés filtrés), tests/sql/visio_test.sql |

### Fuite

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-306 | Politique using(true) : messages privés coach-élève envoyés à tous les abonnés | Trois comptes : C ne reçoit rien en 5 s | Messages coach | externe : https://supabase.com/docs/guides/realtime/postgres-changes ; https://github.com/supabase/splinter/tree/main/lints | P1 | pgTAP/SQL + E2E dédié | en partie : tests/sql/conseillers_test.sql (using(true) seulement sur app_config ; canaux privés filtrés par sujet) ; reste l'E2E à trois comptes |

### Fuite de canaux

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-307 | Un canal créé à chaque navigation sans removeChannel | 50 navigations : getChannels() borné | Messages | externe : https://github.com/supabase/supabase-js/issues/2815 | P3 | E2E dédié | à faire |

### Charge

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-308 | Saturation avec beaucoup d'abonnés | 500 abonnés, 50 inserts/s : 95e centile < 3 s | Social | externe : https://supabase.com/docs/guides/realtime/postgres-changes | P3 | k6 | à faire |

<a id="f16"></a>

## F16. Sécurité et vie privée

*Donnée hostile partout, mutation de esc(), MASVS, lints de publication.* Toute donnée venue d'ailleurs est affichée littéralement ; rien de sensible ne part à un tiers ni dans les journaux.

### XSS

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-309 | XSS stockée par import (repMax), par le nom d'un programme, par data-cat, data-id, une clé libre | Charges XSS dans toute donnée venue d'ailleurs, toutes les routes : window.__x indéfini | toutes | vécu 18/10 audit n°1-2 (049fc270), 16/10 (78472f18), 06/11 (fff28b09) ; externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://top10.owasp.org/2025 | P1 | E2E dédié | déjà couvert par tests/test_securite.py, tests/test_donnee_hostile.py |
| SB-310 | Retirer esc() ne fait échouer aucun test (mutants survivants) | Mutation de esc() : un test au moins échoue | toutes | vécu 18/10 audit n°3 | P1 | Stryker | à faire |
| SB-311 | Chaînes « Script Injection » de BLNS publiées par un autre compte | Aucune boîte dialog, aucune balise interprétée | Commentaires, Messages, Pseudos | externe : https://github.com/minimaxir/big-list-of-naughty-strings | P1 | E2E dédié | en partie : tests/test_donnee_hostile.py ; reste à faire |

### Injection SQL

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-312 | Injection SQL dans la recherche d'amis ou d'exercices | RPC de recherche avec les chaînes SQL de BLNS : pas de 500, pas plus de résultats | Recherche | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P2 | pgTAP/SQL | à faire |

### CSP

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-313 | Aucune CSP ; gestionnaires on*= en ligne | CSP présente avant tout script, script-src limité, connect-src complet | App, Site coach | vécu 18/10 audit n°13 (3eb86834, 3ff5e8e0) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/csp.mjs |

### Cadre iPad

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-314 | Le cadre embarqué a les droits de l'app (canal natif) ; setSession accepte les jetons d'un autre compte | iframe sandbox ; sub comparé au compte courant | Mode coach iPad | vécu 25/11 audit iPad (bb6b9b35, 429921ef) | P1 | unitaire | déjà couvert par tests/unit/coach-ipad.mjs |

### Tiers

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-315 | Données de santé, noms ou records « avant » envoyés à l'IA ou aux amis ; nom de l'affiche envoyé sur un partage annulé | Liste blanche de ce qui sort ; partage annulé : rien envoyé | Import IA, Social, Affiche | vécu 30/11 (a12f3ece), 31/10 (234829ae), 21/11 (74cc828d) | P1 | unitaire | en partie : tests/unit/plan-import-ai.mjs, tests/unit/social.mjs ; reste à faire |

### Stockage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-316 | Session et vérificateur PKCE en localStorage sur un ordinateur partagé | Sans « Rester connecté » : sessionStorage seulement | Site coach | vécu 25/11 (fa0ed4d3, c9f50d35) | P1 | unitaire | déjà couvert par tests/unit/coach-web-drafts.mjs |

### Paiement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-317 | Verrou côté app contourné (déconnexion, séances, reconnexion) | Verrou tenu par un déclencheur du serveur | Payant | vécu 28/10 (7908d055) | P1 | pgTAP/SQL | déjà couvert par tests/unit/payant.mjs, tests/sql/payant_test.sql |

### Publication

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-318 | OTA non signée, manifeste sans restriction d'URL, injection ${{ inputs.motif }} dans ota.yml, vercel@latest avec le jeton | Lint des workflows (injections, actions épinglées) ; manifeste et signature vérifiés | Publication | vécu 18/10 audit, 12/11 (c428b434, 9167caae) | P1 | unitaire (contrôle statique) | en partie : tests/unit/hebergement.mjs ; reste à faire |

### Dépendances

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-319 | Dépendances avec failles (uuid, tar) | npm audit --omit=dev, deno.lock, Dependabot ; échec sur « high » | toutes | vécu 22/10, 02/12 (c07f633b, c7382f02) ; externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | CI de nuit | en partie : Dependabot ; reste à faire |

### Secrets

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-320 | Clé service_role dans le bundle ou le zip OTA ; vraie clé dans un test | Recherche du motif JWT service_role dans dist/ et le zip ; gitleaks | Publication | externe : https://supabase.com/docs/guides/realtime/postgres-changes ; vécu (mémoire faux secrets) | P1 | unitaire (contrôle statique) | en partie : hook gitleaks ; reste à faire |

### Journaux

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-321 | JWT ou contenu des bilans dans console.log ; données personnelles dans les rapports d'erreur | Console capturée pendant le parcours : aucun eyJ ; rapport d'erreur filtré | toutes | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P1 | E2E dédié | en partie : tests/unit/error-report.mjs ; reste à faire |

### Appareil

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-322 | Données sensibles en clair dans le conteneur ou sauvegardées dans iCloud ; photo du bilan visible dans le sélecteur d'apps | Extraire le conteneur du simulateur ; isExcludedFromBackup ; instantané masqué | Coffre, Photos de bilan | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P1 | vrai iPhone | à faire |

### Liens

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-323 | Lien javascript: ou externe dans un message coach ouvert dans la WebView | Ouverture dans le navigateur externe ; fuzz du gestionnaire de liens profonds | Messages, Liens profonds | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P1 | E2E dédié | à faire |

### Réseau

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-324 | Trafic en http:// ou exceptions ATS ; épinglage non décidé | Aucun http:// hors localhost ; pas de NSAllowsArbitraryLoads | toutes | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios ; https://github.com/OWASP/masvs/tree/master/controls | P2 | unitaire (contrôle statique) | à faire |

### En-têtes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-325 | Buckets publics, CORS * sur les fonctions, en-têtes de sécurité absents du site coach | curl -I : CSP, HSTS, nosniff, frame-ancestors ; CORS limité | Site coach, Edge | externe : https://top10.owasp.org/2025 | P2 | CI de nuit | à faire |

### Échec fermé

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-326 | La RPC de droits échoue et l'interface ouvre l'accès (fail open) | Route 500 sur « est-ce mon coach ? » : accès refusé | Coach | externe : https://top10.owasp.org/2025 | P1 | E2E dédié | à faire |

### Pistage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-327 | Domaine contacté non déclaré | Domaines contactés pendant le parcours comparés à une liste blanche | toutes | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P2 | E2E dédié | à faire |

### Mot de passe

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-328 | Champs sensibles sans autocomplete adapté | Chaque input password a current- ou new-password | Compte | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P3 | E2E dédié | à faire |

### Presse-papier

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-329 | Code d'invitation sensible jamais effacé du presse-papier | Copie limitée au code, expiration si native | Coach › Inviter | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P3 | unitaire | à faire |

### Ressources

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-330 | Verrous ou URL blob: non libérés après 50 envois échoués | Compteur de blob: non révoquées stable | Photos, Médias | externe : https://top10.owasp.org/2025 | P3 | E2E dédié | à faire |

### Alertes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-331 | Pas d'alerte sur des erreurs 500 en masse | 20 erreurs 500 provoquées : l'alerte arrive | Exploitation | externe : https://top10.owasp.org/2025 | P2 | CI de nuit | déjà couvert par tests/sql/erreurs_en_hausse_test.sql, tests/sql/alerte_mail_test.sql |

### Partage coach

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-471 | Le coach voit encore le poids, les mensurations ou la diète d'un élève qui ne les partage plus (fiche « Cette semaine », cartes de la fiche) | L'élève décoche ; à la relecture suivante de la fiche le serveur répond shared: false et tout ce qui était gardé en mémoire est oublié ; côté serveur, plus rien n'est renvoyé | Coach › Fiche élève, Site coach › Fiche | vécu 09/12, audit de la fiche élève (branche fiche-eleve) | P1 | unitaire + pgTAP/SQL | en partie : tests/unit/coach-share.mjs (SB-471), tests/sql/partage_coach_test.sql, tests/sql/suivi_diete_test.sql ; reste : relecture qui échoue (hors ligne), les données déjà reçues restent affichées jusqu'à la suivante |
| SB-476 | Note, libellé ou nom d'exercice piégé (`<img onerror>`) interprété dans la fiche « Cette semaine » | Texte piégé dans les notes, le libellé, l'exercice et le record : aucune balise, texte lisible échappé, douleur toujours signalée | Site coach › Fiche, Coach › Fiche élève | vécu 09/12, audit de la fiche élève (branche fiche-eleve) | P1 | unitaire | en partie : tests/unit/coach-web.mjs (site) ; reste : l'app (js/features/coach-week-ui.js, relu, non chargé par les tests unitaires) |

<a id="f17"></a>

## F17. Notifications push et VoIP

*Deno (APNs simulé), tests de routage au toucher.* Chaque notification touchée, app fermée et compte pas encore chargé, ouvre le bon écran ; les annulations sont propagées.

### Routage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-332 | Notification touchée app fermée : mauvaise conversation, onglet Coach resté sur Élèves ; rappels et appels manqués qui ne mènent nulle part | Pour chaque type : pushNotificationActionPerformed au démarrage à froid, compte pas chargé : bon écran | Messages, Social, Visio | vécu 01/11 (8b32be57), 08/11 (3541d8bf), 07/12 visio n°9 ; externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P1 | E2E dédié | en partie : tests/unit/push.mjs (écran ouvert au toucher) ; reste à faire |

### Anti-rafale

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-333 | « Publier, supprimer, republier » sonne à chaque fois ; rafales de « séance terminée » chez un coach de 12 élèves | Anti-rafale durable ; regroupement à 12 élèves | Commentaires, Coach | vécu 01/11 (8b32be57), 17/11 (38c47376) ; externe : https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns | P1 | pgTAP/SQL + Deno | en partie : tests/sql/push_messages_test.sql (anti-rafale durable) ; reste à faire |

### APNs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-334 | Jeton inactif (410), jeton sandbox en production (400), charge > 4096 octets, 429, JWT fournisseur périmé, 500/503 | Réponses APNs simulées : jeton supprimé, pas de réessai inutile, charge mesurée en octets, réessai exponentiel | Push | externe : https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns | P2 | Deno | en partie : tests/unit/push.mjs (réponses d'APNs, 403 fournisseur) ; reste à faire |

### Inscription

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-335 | Écouteur registration muet : aucun jeton enregistré | Fumée après chaque build : jeton en base dans les 10 s | Notifications | externe : https://github.com/ionic-team/capacitor/issues/2654 | P2 | vrai iPhone | à faire |

### Contenu

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-336 | Texte d'un bilan ou d'un message visible sur l'écran verrouillé | Corps de la notification sans le contenu saisi | Push | externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | unitaire | déjà couvert par tests/unit/push.mjs (jamais le contenu saisi) |

### Bloqués

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-337 | Notifications d'un utilisateur bloqué | Aucune push d'un bloqué | Social | externe : https://www.developsense.com/resource/htsm.pdf | P1 | pgTAP/SQL | en partie : tests/sql/social_test.sql ; reste à faire |

### Badge

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-338 | Badge pas remis à zéro | Tout lire : badge à 0 | Notifications | externe : https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ | P3 | E2E dédié | en partie : tests/test_messages_coach.py ; reste à faire |

### Web Push

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-339 | Web Push du site coach demandé hors geste ou hors web app installée | requestPermission seulement dans un clic ; rien hors standalone sur iOS | Site coach | externe : https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ | P3 | E2E dédié | à faire |

### VoIP

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-340 | « fin » envoyé à l'iPhone qui a refusé ; « fin » traité avant le « sonne » : sonnerie de 45 s | Ordre sonne puis fin garanti ; répondant exclu | Visio VoIP | vécu 01/12 (bd21b9f5) | P1 | Deno | déjà couvert par tests/deno/push_voip.test.ts |
| SB-341 | Visio annulée qui sonne quand même à l'heure (rappels locaux seulement) | Annuler : push d'annulation, rappel local retiré | Visio planifiée | vécu 07/12 rapport visio n°4 | P1 | E2E dédié | à faire |
| SB-342 | Push VoIP sans appel signalé à CallKit : app tuée puis PushKit coupé ; appel annulé avant l'arrivée de la push | Chaque chemin appelle reportNewIncomingCall, même « déjà fini » | Visio VoIP | externe : https://developer.apple.com/documentation/pushkit/pkpushregistrydelegate/pushregistry(_:didreceiveincomingpushwith:for:completion:) | P1 | vrai iPhone (XCTest) | en partie : tests/unit/visio-voip.mjs ; reste à faire |

<a id="f18"></a>

## F18. Visio

*Deux navigateurs Chromium avec faux média ; vrai iPhone pour CallKit.* L'appel s'établit, le son passe dans les deux sens, raccrocher et abandon sont propres, rien ne reste allumé.

### Son

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-343 | Personne ne s'entend sur de vrais iPhones (CallKit tient la session audio, WKWebView ne peut pas l'activer) | getStats audio entrant et sortant > 0 et en hausse, avec et sans CallKit, sur appareil réel | Visio | vécu 04/12 builds 209 et 230 (VISIO.md) ; externe : https://developer.apple.com/forums/thread/767949 | P1 | vrai iPhone | en partie : tests/test_visio.py (getStats, sans CallKit) ; reste à faire |

### Raccrocher

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-344 | Raccrocher ne ferme rien (« Illegal invocation », masqué par l'horloge simulée) | Parcours critiques sans horloge simulée, API liées à window | Visio | vécu 30/11 (VISIO.md) | P1 | E2E dédié | déjà couvert par tests/test_visio.py (STRICT_TIMERS), tests/unit/visio.mjs |
| SB-345 | Caméra et micro restés allumés (accès obtenu après le raccrochage) | Raccrocher pendant la demande d'accès ; après raccrochage : pistes ended, liaison closed | Visio | vécu 30/11 (95e15182) ; externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | E2E dédié | déjà couvert par tests/unit/visio.mjs |

### Sonnerie

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-346 | Le site du coach ne sonne pas onglet caché ; appelant disparu : l'appelé reste « En attente » jusqu'à 90 min | Onglet caché : sonne ; pagehide de l'appelant : appel fini chez l'appelé | Visio | vécu 07/12 rapport visio n°1-2 | P1 | piège PPL_BUG=onglet + E2E dédié | à faire |

### Double appel

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-347 | « Répondre » sur l'écran d'iOS pendant une visio en cours casse les deux appels | Serveur refuse « déjà en appel », état local vérifié avant | Visio | vécu 07/12 rapport visio n°3 | P1 | pgTAP/SQL + vrai iPhone | à faire |

### Délais

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-348 | « Pas de réponse » à 45 s alors que l'autre a décroché ; reprise ICE doublée | Offre perdue refaite, reprise jamais doublée | Visio | vécu 30/11 (95e15182) | P1 | unitaire | déjà couvert par tests/unit/visio.mjs |

### Bloquer

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-349 | « Bloquer » depuis l'appel ne bloque pas vraiment | Bloquer pendant l'appel : blocage écrit au serveur | Visio, Social | vécu 30/11 (95e15182) | P1 | E2E dédié | à faire |

### Réseau

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-350 | Passage Wi-Fi vers réseau mobile, verrouillage 30 s : liaison perdue | Couper le chemin : restartIce, retour en moins de 10 s | Visio | externe : https://blog.mozilla.org/webrtc/just-begin-ice-restart ; https://community.livekit.io/t/wifi-cellular-mid-call-what-livekit-already-handles-and-the-two-things-that-still-bite/1731 | P2 | E2E dédié + vrai iPhone | en partie : tests/unit/visio.mjs (reprise ICE) ; reste à faire |

### TURN

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-351 | Réseau qui ne laisse passer que TCP 443 ; ports alternatifs absents | iceTransportPolicy relay avec turns:443 seul : l'appel s'établit | Visio | externe : https://developers.cloudflare.com/realtime/turn/ | P2 | E2E dédié | à faire |
| SB-352 | Identifiants TURN expirés ou révoqués pendant l'appel ; génération sans contrôle de connexion | TTL 60 s : renouvelés avant l'échéance ; sans JWT : 401 | Visio | externe : https://developers.cloudflare.com/realtime/turn/generate-credentials/ | P1 | Deno + E2E dédié | déjà couvert par tests/deno/visio_turn.test.ts, tests/unit/visio.mjs (renouvelés toutes les 15 min) |
| SB-353 | Aucun plafond de dépense TURN ; HD qui dépasse les limites par allocation | Plafond refusé au lancement ; packetsLost < 2 % | Visio | vécu 30/11 (215cb9e3) ; externe : https://developers.cloudflare.com/realtime/turn/ | P1 | unitaire | déjà couvert par tests/unit/visio.mjs (plafond zéro frais) |

### Collision

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-354 | Les deux côtés appellent dans la même milliseconde | fc.scheduler : une seule session (négociation polie et impolie) | Visio | externe : https://blog.mozilla.org/webrtc/just-begin-ice-restart | P3 | propriété fast-check | à faire |

### Vignettes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-355 | Vignettes en double après une reconnexion complète | Reconnexion forcée : 2 vignettes | Visio | externe : https://community.livekit.io/t/wifi-cellular-mid-call-what-livekit-already-handles-and-the-two-things-that-still-bite/1731 | P3 | E2E dédié | à faire |

### Permissions

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-356 | Caméra refusée ou prise par une autre app ; permission redemandée à chaque appel dans WKWebView | Refus : appel audio seul proposé ; trois appels : une seule invite | Visio | externe : https://www.developsense.com/resource/htsm.pdf ; https://developer.apple.com/forums/thread/762124 | P2 | E2E dédié + vrai iPhone | en partie : tests/unit/visio.mjs (caméra refusée) ; reste à faire |

### CallKit

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-357 | Délai de 600 s du CXStartCallAction, didActivate jamais appelé, setActive(true) qui bloque CallKit, écho, appel GSM pendant la visio | Appareil réel : appel de 12 min, journal de didActivate, haut-parleur, appel GSM entrant | Visio | externe : https://developer.apple.com/forums/thread/767949 ; https://developer.apple.com/forums/thread/783870 ; https://github.com/ionic-team/capacitor/issues/8176 | P1 | vrai iPhone | à faire |

<a id="f19"></a>

## F19. Natif : iOS, Android, Watch, Live Activity, Santé, médias

*Contrat natif lu dans le Swift et le Kotlin réels ; simulateurs en CI.* Chaque méthode et clé utilisée par le JS existe côté natif ; les faux modules des tests sont tirés du natif.

### Contrat natif

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-358 | 340 tests verts avec un écran d'abonnement cassé : contrat imaginaire (price au lieu de displayPrice), faux StoreKit copié du JS | Faux modules générés depuis le Swift ; chaque clé lue par le JS existe | Payant, tous les modules | vécu 28/10 (5f9bf6f7) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/store-contract.mjs |
| SB-359 | Feuille de codes d'Apple fermée prise pour un succès ; haptic() qui ignore son argument | Résultats natifs (fermé, annulé, succès) distingués ; argument transmis | Payant, Haptique | vécu 28/10 (5f9bf6f7), 30/10 | P1 | unitaire | déjà couvert par tests/unit/store-contract.mjs, tests/unit/run.mjs (haptic) |

### Liens iOS

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-360 | Framework récent (DeclaredAgeRange, iOS 26) lié en fort : refus de lancement sur iOS 16 à 18 | otool : LC_LOAD_WEAK_DYLIB pour tout framework plus récent que la cible | Âge | vécu 03/11 (86a0af5b) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/age-range.mjs |

### Android

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-361 | getDouble sur un Long : séances refusées par Health Connect, notification de repos absente | Aucun getDouble, getLong ou getFloat sur un horodatage | Android | vécu 31/10 (6c77f8a1) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/android.mjs |
| SB-362 | Textes Apple et iOS affichés sur Android | Chaque texte propre à la plateforme conditionné | Android | vécu 26/11 (a49ad6fa) | P1 | unitaire + E2E dédié | déjà couvert par tests/unit/platform-texts.mjs, tests/test_android_textes.py |

### Retour d'app

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-363 | Feuille d'iOS restée sous Instagram après un partage en story | Retour d'une app tierce : feuilles fermées | Partage | vécu 03/11 build 40 (76dbea49) | P1 | vrai iPhone | à faire |

### Info.plist

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-364 | Fonction web qui dépend d'une clé Info.plist absente de la coquille installée (photos masquées sans NSCameraUsageDescription) | Paquet lancé sur la build N-1 et N : fonctions gardées | Mesures, Photos | vécu 30/10 lot 2 | P1 | unitaire | déjà couvert par tests/unit/features.mjs, tests/unit/body-measures.mjs |

### Live Activity

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-365 | Live Activity créée mais rien à l'écran (app non signée) ; ContentState > 4 Ko ; séance > 8 h ; activités désactivées | Taille encodée < 4096 octets avec 200 caractères ; repli notification | Live Activity | vécu 17/10 (9bee9b4c) ; externe : https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities | P2 | vrai iPhone (XCTest) | en partie : tests/unit/run.mjs (Live Activity du repos) ; reste à faire |
| SB-366 | staleDate qui n'avance plus sans réseau | staleDate = fin du repos + marge ; état périmé géré | Live Activity | externe : https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities | P3 | unitaire | à faire |

### Apple Watch

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-367 | Synchro montre-téléphone cassée après une mise à jour de watchOS ; nouvelle version de watchOS non prise en charge | Paire de simulateurs : 3 séries validées sur la montre, 3 vues au téléphone ; matrice avec la bêta | Apple Watch | externe : https://itunes.apple.com/us/rss/customerreviews/id=464254577/sortby=mostrecent/json ; https://itunes.apple.com/us/rss/customerreviews/id=1458862350/sortby=mostrecent/json | P1 | CI de nuit (simulateurs) | en partie : tests/test_watch.py (coquille simulée) ; reste à faire |
| SB-368 | updateApplicationContext utilisé pour des événements (séries perdues) ; sendMessage sans repli | Séries par transferUserInfo ; repli si injoignable | Apple Watch | externe : https://developer.apple.com/documentation/watchconnectivity/wcsession | P1 | vrai iPhone (XCTest) | à faire |
| SB-369 | Séance de la montre qui s'arrête et redémarre au hasard | Séance de 60 min poignet baissé : jamais redémarrée | Apple Watch | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | vrai iPhone | à faire |

### Santé

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-370 | Refus de lecture confondu avec « pas de données » ; pas manuels exigés alors que Santé est relié | « Aucune donnée (ou accès refusé) » ; pas de saisie obligatoire | Santé, Santé coach | externe : https://developer.apple.com/documentation/healthkit/protecting-user-privacy ; https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | unitaire | en partie : tests/unit/health.mjs ; reste à faire |
| SB-371 | Séance écrite en double dans Santé ; écriture téléphone verrouillé | HKMetadataKeyExternalUUID = id de séance ; écriture visible après déverrouillage | Santé | externe : https://developer.apple.com/documentation/healthkit/protecting-user-privacy ; https://www.developsense.com/resource/htsm.pdf | P2 | vrai iPhone | à faire |

### Photos

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-372 | HEIC converti selon l'ordre de accept ; EXIF GPS conservé, orientation fausse | accept figé ; photo avec GPS et orientation 6 : GPS retiré, image droite | Photos de bilan, Photo de profil | externe : https://bugs.webkit.org/show_bug.cgi?id=292350 ; externe : liste WebKit 207088 (recherche) | P1 | E2E dédié + vrai iPhone | en partie : tests/test_photos_bilan.py, tests/test_photo_profil.py (EXIF) ; reste à faire |
| SB-373 | Photo de 48 Mpx : mémoire saturée au redimensionnement, WebView tuée | Image 8000×6000 réduite par étapes sous la limite iOS | Photos | externe : https://www.developsense.com/resource/htsm.pdf ; https://github.com/ionic-team/capacitor/issues/7793 | P2 | E2E dédié | à faire |
| SB-374 | Accès limité à la photothèque | Accès limité : le sélecteur marche, aucune erreur | Photos | externe : https://github.com/OWASP/masvs/tree/master/controls | P3 | vrai iPhone | à faire |

### Vocaux

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-375 | Vocal en audio/webm illisible sur iPhone avant iOS 18.4 ; vocal de 0 s ou 30 min ; interrompu par l'arrière-plan | Type choisi par isTypeSupported, lu dans WebKit ; bornes ; fragment gardé | Bilans média | externe : https://webkit.org/blog/11353/mediarecorder-api/ ; http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P2 | E2E dédié | en partie : tests/test_bilans_media.py ; reste à faire |

### Vidéos

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-376 | Vidéo d'exercice qui ne se lance plus (cache corrompu) | Corrompre l'entrée de cache : rechargée depuis le réseau | Vidéos d'exercices | externe : https://github.com/ionic-team/capacitor/issues/8291 | P3 | E2E dédié | en partie : tests/test_videos.py ; reste à faire |

<a id="f20"></a>

## F20. Paiement

*Événements Apple rejoués en retard, en double et dans le désordre.* Dates monotones, remboursé définitif, période de grâce respectée, idempotence.

### Notifications Apple

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-377 | Événement en retard (Transaction.unfinished, notification rejouée) qui fait reculer la fin d'un abonné | Événements dans le désordre : event_at monotone | Payant | vécu 28/10 (7908d055) | P1 | unitaire + pgTAP/SQL | déjà couvert par tests/unit/payant.mjs, tests/sql/payant_test.sql |
| SB-378 | Remboursé réactivé par un événement ultérieur ; DID_FAIL_TO_RENEW non traité (grâce coupée) | Machine d'états complète, grâce respectée | Payant | vécu 28/10 (7908d055) | P1 | unitaire + pgTAP/SQL | déjà couvert par tests/unit/payant.mjs, tests/sql/grace_race_test.sh |
| SB-379 | Réponses 400 à Apple : tentatives rejouées, doublons (pas de déduplication notificationUUID) | Tout ce qui est signé repart en 200 ; même UUID deux fois : un effet | Payant | vécu 28/10 (7908d055) | P1 | unitaire + pgTAP/SQL | déjà couvert par tests/unit/payant.mjs, tests/sql/payant_test.sql |

### Sandbox

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-380 | Sandbox refusé en production alors que l'examen d'Apple teste en Sandbox ; rachat à vie Sandbox annoncé « activé » à tort | Sandbox accepté et tracé ; libellé juste | Payant, Revue Apple | vécu 28/10 (mémoire payant), 31/10 (3ba9177d) | P1 | unitaire | déjà couvert par tests/unit/payant.mjs |

### Écran d'abonnement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-381 | Écran d'abonnement illisible ou sans bouton d'achat malgré des tests verts | Capture de l'écran avec le faux StoreKit généré du Swift | Payant | vécu 28/10 (5f9bf6f7) | P1 | E2E dédié | déjà couvert par tests/test_payant.py |
| SB-450 | Verrou allumé, sans compte : démarrer ouvre la connexion, et la fermer démarre quand même, perd la séance en cours ou bloque l'app | Fermer l'écran de connexion du verrou : aucune séance démarrée, séance en cours gardée, Historique, Progrès et export ouverts ; hors ligne et verrou jamais lu : message « Internet », rien de bloqué | Abonnement, Premier lancement | chasse du 10/12, sans bug | P1 | E2E dédié + piège PPL_BUG=tue | en partie : tests/test_payant.py (t_compte_obligatoire, t_lecture_seule) ; reste l'app tuée sur l'écran de connexion du verrou |

<a id="f21"></a>

## F21. Site coach : rendus et parité entre clients

*Comptage des rendus ; matrice app ↔ site ↔ ancienne app ↔ Android.* Aucune relecture en fond n'efface une saisie ni ne ferme une fenêtre ; ce qu'un client écrit, l'autre le relit et le renvoie intact.

### Rendus

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-382 | Relecture en fond qui efface une saisie (consigne sur Safari, réponse au bilan au retour sur l'onglet) ou ferme « Inviter un élève » | Compter les rendus par navigation et relecture (≤ 2) ; aucun rendu pendant une saisie : focus, valeur et fenêtre gardés | Site coach | vécu 25/11 B1 (c9f50d35), 06/12 nuit n°15 et 20 (5e0111e9) ; externe : https://apps.apple.com/us/app/truecoach/id1439127794 | P1 | E2E dédié + piège PPL_BUG=onglet | en partie : tests/test_coach_web_nuit.py ; reste à faire |
| SB-383 | Rendus en cascade (deskPaint) ; fiche d'un élève redessinée 6 fois par retour, toucher suivant perdu | Compteur de rendus ≤ 2 par réponse | Site coach, Coach (app) | vécu 25/11 (64874de9, 95166374) | P1 | E2E dédié | en partie : tests/test_coach_ipad.py ; reste à faire |
| SB-384 | WebKit : le clic qui ouvre une séance d'historique est annulé par un rendu au focusout | Clic après saisie dans WebKit : navigation faite | Historique | vécu 27/10 (8d3bf0a2) | P1 | E2E dédié | déjà couvert par tests/test_coach.py |

### Parité

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-385 | Pseudo d'un élève dans le nom donné aux autres (« Programme de hugo », « Force-hugo », « hugo_ppl ») | Envoyer à plusieurs : aucun nom dérivé avec des données d'un destinataire | Site coach › Envoyer à plusieurs | vécu 06/12 nuit n°16, 07/12 (5e0111e9, 3bfee072) | P1 | unitaire | déjà couvert par tests/unit/coach-web-nuit.mjs |
| SB-386 | Renvoyer depuis l'iPhone efface les charges prescrites sur le site ; programme du site « supprimé » sur l'iPhone | Ce que le site écrit, l'app le relit et le renvoie intact (charges, nom, superset) | Coach, Site coach | vécu 06/12 nuit n°13 et 17 (8c5b463c, 90753544) | P1 | unitaire | déjà couvert par tests/unit/nuit-app.mjs |
| SB-387 | Plan modèle écrasé en modifiant depuis un élève ; « dernier » calculé sur l'historique du coach | Identité modèle/copie ; source de données de l'élève | Plans diète, Éditeur | vécu 25/11 B2 (64874de9), 07/12 restes (3bfee072) | P1 | unitaire | déjà couvert par tests/unit/coach-web-diete-sync.mjs, tests/test_coach_web_diete.py |
| SB-388 | Séance vide ajoutée par « + Séance » impossible à retirer, envoi bloqué | Toute action réversible | Site coach › Programme | vécu 06/12 nuit n°14 (5e0111e9) | P1 | unitaire | déjà couvert par tests/unit/coach-web-nuit.mjs |
| SB-389 | Fonction présente dans l'app mais absente du site (révoquer un code, retirer un élève) | Matrice des fonctions présentes par client | Site coach | vécu 07/12 campagne | P1 | unitaire (contrôle statique) | à faire |
| SB-475 | Fiche élève « Cette semaine » différente entre l'app et le site, ou cassée dans un piège (rechargée, hors ligne, lent, deux appareils, double toucher, minuit, iPhone SE, iPad, 500 séances, 60 exercices) | Même logique (js/data/coach-week.js) des deux côtés ; les six pièges joués sur l'app et le site | Coach › Fiche élève, Site coach › Fiche | vécu 09/12, audit de la fiche élève (branche fiche-eleve) | P1 | E2E dédié | déjà couvert : tests/test_fiche_eleve.py, tests/test_coach_web_fiche.py ; listes de l'app et du site depuis lundi (décision du 10/12, coachWeekSignal), même compte lundi 0 h 30 et dimanche 23 h 30 (tests/unit/coach-week-parite.mjs, tests/coach_week_lundi.py) |

<a id="f22"></a>

## F22. Accessibilité

*VoiceOver, ordre de lecture, contraste calculé.* Le nom accessible suit l'état, le focus est gardé, l'ordre du DOM est celui de l'affichage, le contraste est d'au moins 4,5:1.

### VoiceOver

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-390 | Nom accessible figé sur un contenu dynamique (temps de repos jamais lu) ; série annoncée « série 4 » au lieu de 1 | Nom accessible relu après chaque changement ; numéros = numéros affichés | Repos, Live Activity, Notifications | vécu 07/11 (fc040c6e, 960f03d0) | P1 | E2E dédié | en partie : tests/test_lot6.py ; reste à faire |
| SB-391 | Ordre de lecture différent de l'affichage (CSS order) | Ordre DOM = ordre visuel | toutes | vécu 01/11 (6b02b658) | P1 | E2E dédié | en partie : tests/test_lot6.py ; reste à faire |
| SB-392 | Retour haptique qui vole le focus ; bouton dans un bouton pendant « Annuler » | Focus gardé après action ; aucun bouton imbriqué | Séance | vécu 07/11 (3fa3bc7b), 08/11 (f5433d28) | P1 | E2E dédié | à faire |
| SB-393 | Masquage visibility:hidden qui retire un texte de VoiceOver ; espace fine U+202F qui casse sélecteurs et comparaisons | Masquages lisibles ; typographie appliquée sans MutationObserver global | toutes | vécu 09/11 (aaacd0e6, 5262ad8d) | P1 | E2E dédié | à faire |

### Contraste

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-394 | Contrastes insuffisants (vitrine 3,28:1, liens 3,59:1, couleurs en dur) | Contraste calculé ≥ 4,5:1, couleurs uniquement en jetons | toutes | vécu 13/11, 19/11 (7221fcc9, 9ec7eb95), 07/12 (a8e607cb) | P1 | unitaire + E2E dédié | déjà couvert par tests/unit/design.mjs, tests/unit/vitrine.mjs |

### Toucher

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-395 | Zone de toucher de moins de 44 px | Chaque cible ≥ 44 × 44 pt | toutes | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | E2E dédié | en partie : verif_ui --ux ; reste à faire |

<a id="f23"></a>

## F23. Geste unique et WebKit

*Un geste = un effet ; syntaxe permise par Safari 15/16.4.* Rien ne change au pointerdown d'un cliquable ; pas de select() au focus ; aucune syntaxe JS trop récente.

### Toucher

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-396 | Toucher deux fois le ✓ et les champs (contenu changé au pointerdown, iOS n'envoie pas le clic) ; contenu sélectionné au focus | Aucun changement de DOM au pointerdown, touchstart ou hover ; pas de select() ; XCUITest du tap unique | Séance, tous les cliquables | vécu 15/10 (038957b6) | P1 | unitaire (contrôle statique) + vrai iPhone | à faire |

### Délégation

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-397 | data-action sur l'overlay qui referme le modal ; stopPropagation qui coupe « Ajouter », « + », « − » | La délégation atteint chaque gestionnaire | Repos, Ajouter un exercice | vécu 16/04 (58ec336c), 30/09 (2ca87caf) | P1 | E2E dédié | en partie : tests/test_lot4.py ; reste à faire |

### Double toucher

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-398 | Double toucher sur l'atlas raté sur un téléphone chargé (intervalle mesuré au traitement) | Intervalle mesuré à e.timeStamp | Atlas, Réactions | vécu 21/11 (7fe494c6) | P1 | unitaire | déjà couvert par tests/test_atlas.py |

### Syntaxe

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-399 | Regex avec lookbehind qui casse Safari antérieur à 16.4 | Lint de syntaxe pour la cible minimale (Safari 15) | Site coach | vécu 07/12 restes (3bfee072) | P1 | unitaire (contrôle statique) | déjà couvert par tests/unit/safari15.mjs (ES2022 au plus partout ; ni bloc static ni lookbehind dans ce que charge le site du coach ; reLookbehind dans js/core/util.js) |

### Moteurs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-400 | Différences entre moteurs (CryptoKey en IndexedDB sous WebKit) | Matrice Chromium, WebKit, Firefox sur les fonctions crypto | Photos de bilan | vécu 25/11 (PHOTOS_BILAN.md) | P1 | E2E dédié | déjà couvert par tests/test_photos_web.py |

### JavaScript coupé

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-401 | JavaScript désactivé ou bloqué : page vide | java_script_enabled=False : message noscript | Site coach | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf | P3 | E2E dédié | à faire |

<a id="f24"></a>

## F24. Performance et volumes

*Budgets avec CPU ralenti ; 10 ans d'historique, 300 élèves.* Pire image < 50 ms, premier affichage < 2 s, aucune chaîne de requêtes en série, recalculs en O(n).

### Premier affichage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-402 | Site coach 5 à 20 s sur page blanche dans Chrome (CSP en meta qui empêche le téléchargement parallèle) | Premier affichage < 2 s sur Chrome, Edge, Android | Site coach | vécu 07/12 prod (a8e607cb) | P1 | CI de nuit | à faire |

### Images

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-403 | « Cette semaine » à 300 ms par image (32 filtres SVG feMorphology) | Pire image < 50 ms avec CPU ralenti | Accueil, Muscles | vécu 21/11 (adb93fb3) | P1 | E2E dédié | à faire |

### Calculs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-404 | renoteRecords en 4 s sur 1 000 séances (quadratique) | Temps borné sur 10 ans d'historique | Records | vécu 31/10 (308f2209) | P1 | unitaire | en partie : tests/unit/records.mjs (incrémental) ; reste à faire |

### Volumes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-405 | Historique de 5 à 10 ans : démarrage lent (JSON.parse) | 2 000 séances de 30 séries : premier écran utile < 1,5 s avec CPU ×4 | Démarrage | externe : https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié | en partie : tests/charge/mesures_app.py ; reste à faire |
| SB-406 | Coach de 150 à 300 élèves : liste lente, pseudos coupés | Liste virtualisée ou paginée, défilement > 50 images/s | Coach | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://www.developsense.com/resource/htsm.pdf | P2 | E2E dédié | déjà couvert par tests/test_charge_coach.py |
| SB-472 | Liste de 100 élèves : colonne « Séances depuis lundi » lente, manquante pour certains ou fausse dans le résumé | 100 élèves avec 35 jours de séances : chaque ligne a ses 7 jours et son habitude, aucun en double, résumé = somme des lignes, moins de 1 s, aucun appel par élève | Site coach › Liste | vécu 09/12, audit de la fiche élève (branche fiche-eleve) | P2 | unitaire | en partie : tests/unit/coach-web.mjs (calcul et HTML) ; reste : rendu et défilement des 100 lignes dans le navigateur, liste de l'app |

### Réseau lent

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-407 | Écrans à 30 s de chargement en 3G | Latence 400 ms, 400 kbit/s : premier rendu utile < 3 s, pas de cascade | toutes | externe : https://itunes.apple.com/us/rss/customerreviews/id=516851502/sortby=mostrecent/json | P2 | piège PPL_BUG=lent | à faire |

### Requêtes

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-408 | Limite de 1 000 lignes : historiques et exports tronqués | 1 200 séances : l'écran et l'export en comptent 1 200 | Historique, Coach | externe : https://github.com/orgs/supabase/discussions/3765 | P1 | pgTAP/SQL + E2E dédié | en partie : tests/unit/nuit-app.mjs (pagination de la synchro) ; reste à faire |

<a id="f25"></a>

## F25. Conformité App Store et Google Play

*Diff automatique entre le code, Info.plist et les textes déclarés.* Ce que déclare l'app (modes de fond, raisons d'API, vie privée, captures) correspond à ce qu'elle fait.

### Modes de fond

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-409 | Refus 2.5.4 : mode de fond « audio » déclaré sans usage légitime ; note d'examen qui parle encore d'un mode retiré | UIBackgroundModes comparés aux usages et à la note d'examen | Coquille iOS, Revue Apple | vécu 07/12 refus 2.5.4 (089a2077) | P1 | unitaire (contrôle statique) | en partie : tests/unit/visio-voip.mjs (mode de fond voip) ; reste à faire |

### Vie privée

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-410 | PrivacyInfo, privacy.html, Data safety et descriptions en retard sur le code (raison DiskSpace absente, HealthKit non décrit) | Diff PrivacyInfo ↔ API utilisées ↔ privacy.html ↔ features.json | Vie privée | vécu 18/10 audit n°6-8, 25/11, 30/11, 01/12 (26e1d740, a12f3ece, adcb4f1f, a49ad6fa) | P1 | unitaire (contrôle statique) | en partie : tests/unit/account.mjs, tests/unit/food-scan.mjs (PrivacyInfo par fonction) ; reste à faire |

### Permissions

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-411 | Clé NS*UsageDescription sans fonction appelée, ou texte inexact | Chaque clé correspond à un appel réel | Coquille iOS | externe : https://github.com/OWASP/mastg/tree/master/tests-beta/ios | P1 | unitaire (contrôle statique) | en partie : tests/unit/checkin-media.mjs, tests/unit/profile-photo.mjs ; reste à faire |

### Soumission

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-412 | Soumission refusée : déclaration de dispositif médical, capture Apple Watch manquante | Liste des métadonnées exigées par les cibles embarquées | App Store Connect | vécu 02/12 (8c8831c6) | P1 | unitaire (contrôle statique) | à faire |

### Consentement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-413 | Consentement social ou santé forcé (« accepter ou supprimer ton compte ») | Refuser le partage garde l'usage du carnet | Social, Santé | externe : https://itunes.apple.com/us/rss/customerreviews/id=1458862350/sortby=mostrecent/json | P2 | E2E dédié | en partie : tests/test_social_v2.py ; reste à faire |

### Mise à jour forcée

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-414 | Vieille build vulnérable impossible à forcer à jour | min_build = 9999 : écran bloquant | Mises à jour | externe : https://github.com/OWASP/masvs/tree/master/controls | P1 | E2E dédié | déjà couvert par tests/test_maj_obligatoire.py |

### Pages juridiques

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-449 | Lien juridique cassé ou ouvert dans l'app (CGU, CGV, confidentialité, ancre #remboursement ou #newsletter), page publiée avec un emplacement à compléter | Une seule liste d'adresses (LEGAL_URLS), toutes sur mdlf.app et existantes, ancres présentes, ouvertes dans Safari ; publication et mise à jour à chaud refusées si une page manque ou garde un emplacement | Pages juridiques, Abonnement | chasse du 10/12, sans bug | P1 | unitaire + E2E dédié | déjà couvert par tests/unit/juridique.mjs, tests/test_juridique.py (t_liens) |

<a id="f26"></a>

## F26. Tests et CI sains

*Le filet doit lui-même être testé : zéro attente fixe, « 0 test » = échec.* Un test vert doit vouloir dire « marche » : pas de faux vert, pas de faux rouge, chaque fichier lancé quelque part.

### Faux verts

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-415 | La CI ne charge jamais l'app ; « 0/0 OK » rend le code 0 | E2E en CI ; un lot ou appareil inconnu fait échouer | CI | vécu 18/10 audit n°4 et 32 (cf5fe981) | P1 | unitaire | déjà couvert par .github/workflows/tests.yml |
| SB-416 | Horloge simulée qui masque une vraie panne ; WebKit Linux qui ne reproduit pas le tap unique ; visio « reliée » sans son | Parcours critiques sans simulation + vrai iPhone | Visio, Séance, Son | vécu 30/11, 15/10, 04/12 | P1 | vrai iPhone | en partie : tests/test_visio.py (STRICT_TIMERS) ; reste à faire |

### Instabilité

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-417 | 1 580 wait_for_timeout (590 s par appareil) ; lectures non atomiques sur un toast qui disparaît ; minuteur réel de 4 s | Zéro attente fixe, lectures atomiques | tests | vécu 19/11 (d8d1f43e), 07/12 rapport CI, 31/10 (5359a6db) | P1 | unitaire (contrôle statique) | en partie : tests/fixtures.py ; reste à faire |

### Isolement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-418 | Tests qui appellent le vrai serveur OTA ou la prod (CORS, quota Supabase dépassé) | Réseau externe coupé dans les tests | tests | vécu 07/12 rapport CI, 01-02/12 Pépite | P1 | unitaire (contrôle statique) | à faire |

### Couverture

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-419 | Fichier de test lancé nulle part (test_coach_web_retours.py) ; écrans jamais ouverts par un E2E ; test périmé (3 durées au lieu de 4) | Chaque fichier lancé quelque part ; chaque écran de features.json ouvert | tests | vécu 07/12 rapport CI | P1 | unitaire (contrôle statique) + CI de nuit | en partie : tests/unit/features.mjs ; reste à faire |
| SB-420 | Nouvelle surcouche non neutralisée dans les fixtures (XCUITest iPad rouge) ; captures écrasées puis jugées | Surcouches neutralisées ; dossier de sortie par passage | tests | vécu 02/12 (e33596c7), 21/11 | P1 | unitaire (contrôle statique) | à faire |

### Hygiène

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-421 | Noms globaux ou clés en double après fusion (COACH_PAGE, icône video) ; import * qui masque datetime ; apostrophe qui casse une chaîne ; faute de frappe ex_data | Lint des globaux, no-dupe-keys, fichiers déclarés dans index, sw et run.mjs | toutes | vécu 16/04 (2f13a0b2), 31/10 (fde40ba5), 17/11 (38c47376, 9349d816), 30/11 (74b64814) | P1 | unitaire (contrôle statique) | en partie : tests/unit/globaux.mjs (nom déclaré deux fois dans un même fichier, script ou feuille chargés deux fois), tools/archi/check.mjs (collisions entre fichiers d'une page), npm run lint (no-dupe-keys) ; reste le Python des tests (import * qui masque un nom) |

### Versions d'outils

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-422 | node --test sur un dossier échoue sous Node 22 ; unitaire rouge sur main | Versions d'outils figées et identiques au local | CI | vécu 25/11, 01/12 (c42c63e5, 368801bf) | P1 | CI de nuit | en partie : tests/ci_conteneur.sh ; reste à faire |

### CI

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-423 | Exécution annulée par un envoi plus récent ; job coupé à 25 puis 40 min ; PRODUCT_NAME des UITests en double | Délais par job, pas d'annulation des publications | CI | vécu 03/11 (07e504aa, fde019f9, 639bbea8), 25/11 (50dbc178) | P1 | CI de nuit | en partie : tests/ci_durees.py ; reste à faire |
| SB-424 | Double toucher Playwright séparé de plus de 350 ms en CI | Double toucher simulé par un seul évènement natif | tests | vécu 21/11 (d37d4f44) | P1 | unitaire (contrôle statique) | déjà couvert par tests/test_atlas.py |

### Mutation

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-425 | Score de mutation non suivi (1 mutant sur 22 attrapé) | Stryker sur la logique pure, seuil qui fait échouer | tests | vécu 18/10 audit ; externe : https://stryker-mutator.io/docs/stryker-js/configuration/ | P2 | Stryker | à faire |

### Outillage

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-426 | Site coach figé dans WebKit Linux : premier clic qui prépare des <audio> blob pendant que le bouton Google quitte la page (bug de test) | Déverrouillage audio jamais pendant une navigation dans les tests | tests | vécu 21/11 (ab6f5b87, 6545de81) | P1 | E2E dédié | déjà couvert par tests/test_coach_web_google.py |

### Configurations

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-427 | Configurations réelles : 0, 1 ou 2 appareils, écouteurs Bluetooth, mode économie d'énergie | Liste de contrôle manuelle assistée avant une grosse publication (pas automatisable en entier) | toutes | externe : http://testobsessed.com/wp-content/uploads/2011/04/testheuristicscheatsheetv1.pdf ; https://myautomationvivekkumar.blogspot.com/2016/04/cop-flung-gun-mnemonic-for-mobile.html | P3 | vrai iPhone | à faire |

<a id="f27"></a>

## F27. Production et exploitation

*Sonde quotidienne en lecture seule (CI de nuit).* Ce qui tourne en prod correspond au dépôt ; quotas, croissance et erreurs sont surveillés par version.

### Dérive

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-428 | Fonction Edge en prod plus vieille que son dernier commit (plan-import-ai du 30/11) | Date de déploiement comparée au dernier commit du dossier | Edge Functions | vécu 07/12 prod | P1 | CI de nuit | à faire |

### Erreurs

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-429 | Erreur récurrente par OTA non vue ; tendance des error_reports par version | Tendance par version, alerte sur hausse | Exploitation | vécu 07/12 prod | P1 | CI de nuit | déjà couvert par tests/sql/erreurs_en_hausse_test.sql, tests/deno/error_report.test.ts |

### Quotas

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-430 | Plan gratuit et 1 Go de stockage, egress, TURN : quota saturé sans alerte | Croissance des tables, stockage, TURN et egress suivis | Exploitation | vécu 30/11 (74b64814), 01-02/12 Pépite | P1 | CI de nuit | déjà couvert par tests/sql/alerte_stockage_test.sql |

### Disponibilité

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-431 | Base injoignable (503 sur health) | Sonde toutes les 5 min, alerte après 2 échecs | Exploitation | vécu 07/12 prod | P1 | CI de nuit | déjà couvert par tools/sonde/sonde.test.mjs, tests/deno/health.test.ts |

### Hébergement

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-432 | Ancienne adresse figée avec l'ancienne CSP ; favicon en 404 ; pages juridiques sans noindex | Anciennes adresses redirigées, favicon, noindex vérifiés | Site coach, Vitrine | vécu 07/12 prod | P1 | CI de nuit | en partie : tests/unit/hebergement.mjs ; reste à faire |

### Déploiements

| Id | Ce qui casse | Scénario et vérification | Fonctions | Origine | P | Automatiser | État |
|---|---|---|---|---|---|---|---|
| SB-433 | Limite de 100 déploiements Vercel par jour atteinte | Compteur de déploiements, publication groupée | Publication | vécu 02/12 (mémoire) | P1 | CI de nuit | à faire |

## Plan d'automatisation par vagues

Règle de tri : les P1 d'abord, et parmi eux ceux qu'un piège générique, un test unitaire, un test SQL ou un test Deno attrape sans infrastructure nouvelle. Les tests « déjà couverts » ne sont pas replanifiés ; les « en partie » le sont (il reste le cas général).

| Vague | Contenu | Tests |
|---|---|---|
| **1** | P1 automatisables tout de suite : pièges PPL_BUG sur les E2E existants, unitaires, contrôles statiques, pgTAP, Deno | 83 |
| **2** | P1 qui demandent un E2E dédié, un modèle fast-check ou la CI de nuit (sonde de prod, matrice d'écrans) | 64 |
| **3** | P2 | 100 |
| **4** | P3, et tout ce qui exige un vrai iPhone | 66 |

### Vague 1 (dans l'ordre conseillé)

1. **Brancher le testeur de pièges sur main** (branche `pieges`) et le lancer chaque nuit sur toute la suite : `tue`, `onglet`, `reseau`, `lent`, `double`, `horloge` (5 variantes), `texte`. Il couvre d'un coup toutes les lignes « piège PPL_BUG » ci-dessous.
2. **Les deux bugs du 07/12** (unilatéral au tempo, bips 3-2-1) : test de régression avec leur correctif (branches `bras2-chrono` et `bips-321`).
3. **pgTAP** : matrice des droits par rôle et lints splinter (search_path, RLS, GRANT). Rapide, et couvre les failles les plus graves.
4. **Unitaires et contrôles statiques** : contrat natif, numéros de migration, CACHE du service worker dérivé du contenu, syntaxe Safari 15, workflows.
5. **Deno** : idempotence et clés secrètes des fonctions Edge.

| Id | Ce qui casse | Automatiser | État |
|---|---|---|---|
| SB-001 | Une saisie (champ, éditeur, feuille) est perdue quand l'app est tuée, rechargée ou la feuille fermée | piège PPL_BUG=tue + piège PPL_BUG=onglet | en partie |
| SB-008 | Consigne d'un programme intégré et brouillon de l'écran Envoyer perdus au retour arrière | piège PPL_BUG=tue | à faire |
| SB-009 | Séance active perdue ou faussée si le processus WebView est tué (minuteur, séries cochées, superset, technique) | piège PPL_BUG=tue | en partie |
| SB-010 | Interruption (appel, centre de contrôle) au milieu de l'enregistrement d'une séance : opération perdue ou rejouée deux fois | piège PPL_BUG=onglet + piège PPL_BUG=reseau | à faire |
| SB-020 | Session expirée, inactivité de 30 min ou fin de session forcée : écran vidé avec la réponse et le brouillon | piège PPL_BUG=tue + piège PPL_BUG=horloge | en partie |
| SB-021 | Session supprimée côté serveur (session unique, inactivité) : effet seulement au rafraîchissement suivant, brouillon jeté | pgTAP/SQL + E2E dédié | à faire |
| SB-022 | Sur iPad (site embarqué), les brouillons vont en sessionStorage de la WebView, perdus à la fermeture alors que le texte dit « gardé » | piège PPL_BUG=tue | en partie |
| SB-023 | Un envoi échoue (hors ligne, lent, 401, 5xx, refus métier, jeton en cours de rafraîchissement) et le texte est perdu ou marqué envoyé | piège PPL_BUG=reseau + piège PPL_BUG=lent | en partie |
| SB-027 | Réseau intermittent (bascule toutes les 2 s) pendant la synchro : doublons ou opérations perdues | piège PPL_BUG=reseau + CI de nuit | à faire |
| SB-028 | Réessai après délai dépassé alors que le serveur avait écrit : écriture en double | piège PPL_BUG=lent + Toxiproxy | en partie |
| SB-030 | « Pas d'Internet » affiché pour un programme seulement en cache incomplet | piège PPL_BUG=reseau | à faire |
| SB-032 | Premier envoi des pesées au coach raté hors ligne et jamais retenté | piège PPL_BUG=reseau | en partie |
| SB-034 | Jeton expiré pendant une nuit hors ligne puis retour en ligne avec une file d'écritures : 401 avalés | piège PPL_BUG=reseau + piège PPL_BUG=horloge | à faire |
| SB-035 | Séance terminée avec réponse 500, 503 ou délai dépassé : tout est perdu | piège PPL_BUG=reseau | en partie |
| SB-067 | Double toucher sur un bouton d'action : exécutée deux fois (deux appels vidéo, plusieurs codes d'invitation, deux séances, double Face ID) | piège PPL_BUG=double + pgTAP/SQL | en partie |
| SB-083 | Code promo ou d'invitation consommé deux fois en parallèle ; casse et espaces mal gérés | pgTAP/SQL | en partie |
| SB-087 | Test ou écran qui casse selon la date (UTC contre Paris, 1er du mois, février à avril de l'année suivante, 1er janvier) | piège PPL_BUG=horloge + CI de nuit | à faire |
| SB-089 | isoWeek faux en 2027 (05/04 à 00:05 tombe en W14), streak cassé ; semaine à cheval sur deux années | unitaire | déjà couvert |
| SB-100 | PC en avance de 45 s : l'appel ne sonne jamais (heure de l'appareil comparée à celle du serveur) | piège PPL_BUG=horloge | à faire |
| SB-113 | Textes coupés sur iPhone SE et en texte agrandi (noms d'exercice, « Entraînem/ent », pseudos, « 21 Séries » hors carte, tuiles « 54 min »…) | piège PPL_BUG=texte + CI de nuit | en partie |
| SB-130 | Mot long non coupable qui déborde (lien en demi-gras sur Galaxy S8) ; titres rognés en xxxLarge sur SE | piège PPL_BUG=texte | en partie |
| SB-133 | En unilatéral avec tempo, le 2e bras ne propose plus le chrono de préparation si le 1er a été validé sans lui (état retenu à tort d'une série à l'autre) | unitaire + E2E dédié | déjà couvert |
| SB-134 | Bips 3-2-1 qui vont vite puis ralentissent : tics en retard rattrapés en rafale | unitaire + vrai iPhone | à faire |
| SB-149 | Web Audio muet à vie après un appel entrant ; AudioContext bloqué sur « interrupted » | unitaire + vrai iPhone | à faire |
| SB-156 | Pré-remplissage « la dernière fois » converti deux fois ou pris du mauvais bras | unitaire | en partie |
| SB-168 | Bilan d'une ancienne séance sans programme : séance précédente introuvable (30 « programme \|\| 'ppl' » divergents) | unitaire | à faire |
| SB-184 | Aliment au nom sans lettre latine perdu dans la liste de courses (normalisation qui vide la chaîne) | unitaire | à faire |
| SB-194 | Injection de prompt dans la photo du programme | Deno | déjà couvert par tests/deno/injection_ia.test.ts |
| SB-200 | setItem en échec : backupEnabled reste vrai, le save() suivant écrase ppl_v2.json avec des données vides ; catch muet | unitaire | en partie |
| SB-201 | QuotaExceededError au N-ième setItem (quota WKWebView 15 % du disque) : séance perdue | unitaire + E2E dédié | à faire |
| SB-204 | Migration des clés locales entre deux OTA non idempotente | unitaire | en partie |
| SB-205 | Retour arrière : la version N ne lit plus les données migrées par N+1 | unitaire | en partie |
| SB-206 | Changement de schéma ou d'hôte Capacitor (iosScheme, hostname) : localStorage repart à vide | unitaire (contrôle statique) | à faire |
| SB-215 | Fichier Swift absent de la cible Xcode (« LiveActivityPlugin introuvable ») | unitaire (contrôle statique) | déjà couvert par tests/unit/native-contract.mjs |
| SB-216 | Pont en échec contrôlé non géré (rejet, module absent dans une build N-1, catch muet) | unitaire | en partie : tests/unit/native-contract.mjs ; reste l'absence simulée par module |
| SB-224 | Code nouveau publié sous l'ancien nom de cache : PWA installées sur l'ancien code ; branche qui garde le même CACHE que main | unitaire (contrôle statique) | déjà couvert par tests/unit/sw-cache.mjs |
| SB-225 | ASSETS cassé à la fusion (ligne en double, keyboard.js ou sync-programmes.js perdus) : SW jamais prêt | unitaire (contrôle statique) + E2E dédié | en partie : tests/unit/sw-cache.mjs ; reste l'installation en E2E |
| SB-232 | Ordre des séances perdu : jsonb trie les clés d'un objet | pgTAP/SQL | en partie |
| SB-234 | notifyAppReady trop tard (10 s, ou arrière-plan) : retour arrière intempestif | unitaire + vrai iPhone | à faire |
| SB-235 | Fichiers manquants dans le zip OTA (CSS, images) | unitaire (contrôle statique) | à faire |
| SB-236 | Checksum faux ou ignoré : bundle corrompu installé ; bundle modifié en transit | unitaire (contrôle statique) + vrai iPhone | à faire |
| SB-239 | Mise à jour appliquée en pleine séance, appel ou envoi | unitaire | à faire |
| SB-257 | Suppression de compte incomplète (lignes, fichiers Storage, jetons push) | pgTAP/SQL | en partie |
| SB-259 | Un élève, un coach bloqué ou un autre compte lit ce qu'il ne doit pas (santé, bilans, blocage hors bilans, comptes bloqués reliés) | pgTAP/SQL | en partie : tests/sql/droits_matrice_test.sql ; reste bloqué, ami, mineur |
| SB-260 | IDOR : changer l'id dans la requête PostgREST | pgTAP/SQL + Schemathesis | en partie : tests/sql/droits_matrice_test.sql ; reste Schemathesis |
| SB-261 | Le coach garde l'accès aux bilans et photos après la fin du lien ; l'élève change de coach | pgTAP/SQL | en partie : tests/sql/droits_matrice_test.sql ; reste Storage |
| SB-263 | revoke_coach sans ligne « revoked » pour un coach créé sans demande | pgTAP/SQL | en partie |
| SB-264 | Fonction security definer sans search_path, exécutable par anon, qui renvoie des lignes interdites | pgTAP/SQL | déjà couvert par tests/sql/conseillers_test.sql |
| SB-265 | Table de public sans RLS, RLS sans politique, politique sur user_metadata, vue security definer, politiques permissives multiples | pgTAP/SQL + CI de nuit | déjà couvert par tests/sql/conseillers_test.sql |
| SB-266 | Nouvelle table sans GRANT : refusée en silence par l'API | pgTAP/SQL | déjà couvert par tests/sql/droits_matrice_test.sql |
| SB-269 | Suppression en cascade : exercice utilisé par 300 séances, compte supprimé | pgTAP/SQL | à faire |
| SB-271 | Déclencheurs SQL qui avalent les erreurs sans trace (exception when others then null) | unitaire (contrôle statique) + pgTAP/SQL | déjà couvert par tests/sql/conseillers_test.sql |
| SB-274 | JWT absent, expiré, d'une autre clé ou anon accepté | Deno | déjà couvert par tests/deno/secrets_toutes.test.ts |
| SB-276 | Clé secrète (APNs, TURN) dans la réponse ou les journaux | Deno | déjà couvert par tests/deno/secrets_toutes.test.ts |
| SB-277 | Fonction appelée deux fois (réessai) : deux notifications ou deux débits | Deno | en partie : tests/deno/idempotence.test.ts ; correction du doublon de report préparée |
| SB-288 | Type MIME déduit de l'extension (.MOV, sans extension, .HEIC) ; fichier de 0 octet ou .jpg contenant du HTML | pgTAP/SQL | en partie |
| SB-289 | Liste d'un bucket public ou chemin deviné : photos d'un autre élève lisibles | pgTAP/SQL | en partie : tests/sql/conseillers_test.sql ; reste l'API Storage |
| SB-291 | Bilan supprimé mais fichier resté dans le bucket (RGPD) | pgTAP/SQL | en partie |
| SB-294 | Migrations renumérotées après fusion, tests qui citent l'ancien numéro | unitaire (contrôle statique) | déjà couvert par tests/unit/migrations-ordre.mjs |
| SB-300 | Socket coupée en arrière-plan sans erreur ; retour sans setAuth (JWT périmé) | piège PPL_BUG=onglet + E2E dédié | à faire |
| SB-305 | Table absente de la publication, ou sans politique SELECT : rien n'arrive, aucune erreur | pgTAP/SQL | déjà couvert par tests/sql/conseillers_test.sql |
| SB-306 | Politique using(true) : messages privés coach-élève envoyés à tous les abonnés | pgTAP/SQL + E2E dédié | en partie : tests/sql/conseillers_test.sql ; reste l'E2E |
| SB-315 | Données de santé, noms ou records « avant » envoyés à l'IA ou aux amis ; nom de l'affiche envoyé sur un partage annulé | unitaire | en partie |
| SB-318 | OTA non signée, manifeste sans restriction d'URL, injection ${{ inputs.motif }} dans ota.yml, vercel@latest avec le jeton | unitaire (contrôle statique) | en partie |
| SB-320 | Clé service_role dans le bundle ou le zip OTA ; vraie clé dans un test | unitaire (contrôle statique) | en partie |
| SB-333 | « Publier, supprimer, republier » sonne à chaque fois ; rafales de « séance terminée » chez un coach de 12 élèves | pgTAP/SQL + Deno | en partie |
| SB-337 | Notifications d'un utilisateur bloqué | pgTAP/SQL | en partie |
| SB-346 | Le site du coach ne sonne pas onglet caché ; appelant disparu : l'appelé reste « En attente » jusqu'à 90 min | piège PPL_BUG=onglet + E2E dédié | à faire |
| SB-347 | « Répondre » sur l'écran d'iOS pendant une visio en cours casse les deux appels | pgTAP/SQL + vrai iPhone | à faire |
| SB-389 | Fonction présente dans l'app mais absente du site (révoquer un code, retirer un élève) | unitaire (contrôle statique) | à faire |
| SB-396 | Toucher deux fois le ✓ et les champs (contenu changé au pointerdown, iOS n'envoie pas le clic) ; contenu sélectionné au focus | unitaire (contrôle statique) + vrai iPhone | à faire |
| SB-399 | Regex avec lookbehind qui casse Safari antérieur à 16.4 | unitaire (contrôle statique) | déjà couvert par tests/unit/safari15.mjs |
| SB-404 | renoteRecords en 4 s sur 1 000 séances (quadratique) | unitaire | en partie |
| SB-408 | Limite de 1 000 lignes : historiques et exports tronqués | pgTAP/SQL + E2E dédié | en partie |
| SB-409 | Refus 2.5.4 : mode de fond « audio » déclaré sans usage légitime ; note d'examen qui parle encore d'un mode retiré | unitaire (contrôle statique) | en partie |
| SB-410 | PrivacyInfo, privacy.html, Data safety et descriptions en retard sur le code (raison DiskSpace absente, HealthKit non décrit) | unitaire (contrôle statique) | en partie |
| SB-411 | Clé NS*UsageDescription sans fonction appelée, ou texte inexact | unitaire (contrôle statique) | en partie |
| SB-412 | Soumission refusée : déclaration de dispositif médical, capture Apple Watch manquante | unitaire (contrôle statique) | à faire |
| SB-417 | 1 580 wait_for_timeout (590 s par appareil) ; lectures non atomiques sur un toast qui disparaît ; minuteur réel de 4 s | unitaire (contrôle statique) | en partie |
| SB-418 | Tests qui appellent le vrai serveur OTA ou la prod (CORS, quota Supabase dépassé) | unitaire (contrôle statique) | à faire |
| SB-419 | Fichier de test lancé nulle part (test_coach_web_retours.py) ; écrans jamais ouverts par un E2E ; test périmé (3 durées au lieu de 4) | unitaire (contrôle statique) + CI de nuit | en partie |
| SB-420 | Nouvelle surcouche non neutralisée dans les fixtures (XCUITest iPad rouge) ; captures écrasées puis jugées | unitaire (contrôle statique) | à faire |
| SB-421 | Noms globaux ou clés en double après fusion (COACH_PAGE, icône video) ; import * qui masque datetime ; apostrophe qui casse une chaîne ; faute de frappe ex_data | unitaire (contrôle statique) | en partie : tests/unit/globaux.mjs, tools/archi/check.mjs ; reste le Python des tests |

### Vague 2 : fait le 08/12 (sans navigateur)

- **T03, deux appareils** (tests/unit/deux-appareils.mjs) : SB-042 (en partie), SB-056, SB-057 (en partie). Sept bugs de synchro trouvés, SB-434 à SB-440 : reproduits par tests/unit/bugs-synchro.mjs ; correction proposée pour SB-434 à SB-437 sur la branche `sb-vague2-synchro`, pas publiée ; SB-438 et le reste de SB-439 demandent un choix de conception. Sur cette branche (décision du 08/12 pour SB-438 : une séance ne part plus jamais pour ses seuls champs dérivés ; SB-439 : accusés de réception syncWrites), BUGS_CONNUS est vide et les tests par propriétés couvrent tout ; sur main, ils évitent ces situations précises (BUGS_CONNUS) et le disent à chaque lancement.
- **T31, règles métier** (tests/unit/regles-proprietes.mjs, tests/unit/seance-proprietes.mjs) : SB-088, SB-089, SB-133, SB-153 (en partie), SB-154, SB-158, SB-159, SB-164 (en partie), SB-169 (en partie, 1RM « Infinity » corrigé), SB-135 (en partie).
- **T05, version publiée avant** (tests/unit/version-avant.mjs, dans tests.yml) : SB-231 (en partie, faux serveur).
- Nuit : jobs `proprietes` de scripts-bugs.yml (un par famille : T03, T31, SB-135, T05, en parallèle), 20 fois plus de cas. Jusqu'au 10/12, `forAll(runs(n))` multipliait deux fois (400 fois plus de cas pour SB-135 et T05, job annulé à 60 min) : forAll applique seul PROP_RUNS.
- Nuit du 09/12 (run 48306436399, sur 98447877, avant les correctifs SB-434 à SB-440) : T03 « réseau très instable » et T05 « champs inconnus » déjà corrigés sur main ; T31 « 1RM » : bug du test (41 g sur une rep s'arrondit à 0 kg), corrigé le 08/12, vérifications passées dans forAll pour afficher la graine ; T05 « deux versions » : SB-453 (vrai bug, corrigé).
- **Effets acceptés** (décision du 08/12 sur SB-438, audit RSSI de sb-vague2-synchro) : une séance ne part plus pour ses seuls champs dérivés, donc ses records et son nom affiché peuvent rester périmés côté serveur (coach, séance publique, notifications) jusqu'au prochain vrai changement de la séance ; avec un appareil resté sur la version d'avant (N-1), chaque envoi de N-1 entraîne au plus un envoi de N. Corrigés en même temps (audit, tests dans tests/unit/bugs-synchro.mjs et deux-appareils.mjs) : profil renvoyé à chaque lancement à froid (accusé de réception non enregistré), entrée de l'appareil sortie des accusés au-delà de 20, suppression d'une séance refusée par le verrou de l'abonnement renvoyée à chaque synchro.

### Fiche élève « Cette semaine » (09/12, branche fiche-eleve)

Tests qui couvrent la fiche (app : js/features/coach-week-ui.js, site : coach-web/js/desk/week.js, logique : js/data/coach-week.js) :
- **SB-469** douleur détectée à tort ou ratée, **SB-477** « En retard » le dimanche matin (corrigés le 09/12, tests/unit/review.mjs, tests/unit/coach-week.mjs) ;
- **SB-470** lundi 0 h selon le fuseau et semaine d'avant au même moment au changement d'heure (corrigé le 09/12, tests/unit/coach-week.mjs) ;
- **SB-471** élève qui ne partage plus, **SB-476** texte piégé (tests/unit/coach-share.mjs, tests/unit/coach-web.mjs) ;
- **SB-472** liste de 100 élèves (tests/unit/coach-web.mjs) ; **SB-474** fiche du site à 360 et 375 px (corrigé le 09/12, tests/test_coach_web_fiche.py) ;
- **SB-475** six pièges sur l'app et le site (tests/test_fiche_eleve.py, tests/test_coach_web_fiche.py) ; **SB-473** à écrire avant d'appliquer supabase/propositions/coach_week_notes.sql ;
- déjà au catalogue et concernés : SB-106 (élève et coach dans deux fuseaux), SB-383 (fiche redessinée à chaque réponse), SB-122 (site à 412 px).

### Vagues 2 à 4

Les identifiants, à reprendre dans l'ordre du catalogue :

- **Vague 2** (64) : SB-004, SB-042, SB-056, SB-057, SB-058, SB-063, SB-064, SB-066, SB-072, SB-079, SB-114, SB-115, SB-116, SB-118, SB-123, SB-131, SB-135, SB-153, SB-158, SB-193, SB-202, SB-203, SB-211, SB-222, SB-227, SB-231, SB-242, SB-244, SB-246, SB-248, SB-253, SB-297, SB-310, SB-311, SB-319, SB-321, SB-323, SB-326, SB-332, SB-341, SB-349, SB-367, SB-372, SB-382, SB-383, SB-390, SB-391, SB-392, SB-393, SB-397, SB-402, SB-403, SB-422, SB-423, SB-428, SB-432, SB-433, SB-434, SB-435, SB-436, SB-437, SB-438, SB-439, SB-440.
- **Vague 3** (100) : SB-012, SB-014, SB-015, SB-024, SB-025, SB-026, SB-036, SB-037, SB-038, SB-039, SB-040, SB-065, SB-068, SB-069, SB-080, SB-081, SB-082, SB-085, SB-093, SB-094, SB-102, SB-103, SB-104, SB-106, SB-108, SB-109, SB-112, SB-120, SB-126, SB-127, SB-128, SB-136, SB-140, SB-141, SB-142, SB-143, SB-152, SB-154, SB-155, SB-164, SB-165, SB-169, SB-170, SB-171, SB-172, SB-173, SB-175, SB-176, SB-177, SB-178, SB-181, SB-185, SB-186, SB-187, SB-188, SB-195, SB-198, SB-207, SB-210, SB-212, SB-217, SB-218, SB-220, SB-226, SB-249, SB-250, SB-251, SB-252, SB-254, SB-267, SB-270, SB-273, SB-275, SB-280, SB-281, SB-285, SB-287, SB-290, SB-298, SB-299, SB-301, SB-302, SB-303, SB-304, SB-312, SB-324, SB-325, SB-327, SB-334, SB-350, SB-351, SB-356, SB-370, SB-373, SB-375, SB-395, SB-405, SB-407, SB-413, SB-425.
- **Vague 4** (66) : SB-011, SB-070, SB-086, SB-098, SB-105, SB-107, SB-110, SB-111, SB-125, SB-129, SB-132, SB-138, SB-139, SB-144, SB-146, SB-150, SB-151, SB-174, SB-189, SB-190, SB-196, SB-197, SB-208, SB-209, SB-214, SB-219, SB-221, SB-223, SB-228, SB-233, SB-237, SB-238, SB-240, SB-241, SB-243, SB-255, SB-268, SB-278, SB-283, SB-286, SB-292, SB-307, SB-308, SB-322, SB-328, SB-329, SB-330, SB-335, SB-338, SB-339, SB-342, SB-343, SB-354, SB-355, SB-357, SB-363, SB-365, SB-366, SB-368, SB-369, SB-371, SB-374, SB-376, SB-401, SB-416, SB-427.

## Outils choisis

Versions relevées dans les registres (npm, PyPI, GitHub Releases) et revérifiées le 07/12/2026. Le dépôt garde Playwright 1.62.0 dans la CI (image figée) : `page.clock` et `route_web_socket` y sont déjà, rien n'oblige à monter.

| Outil | Version | Pour quoi |
|---|---|---|
| Playwright (Python) | 1.62.0 dans la CI (image figée) ; 1.65.3 dernière | page.clock, page.route, route_web_socket, set_offline : horloge, réseau, Realtime |
| pytest-playwright | 0.10.0 | si les nouveaux E2E passent à pytest |
| fast-check | 4.11.0 (21/11/2026) | propriétés, fc.commands (test par modèle), fc.scheduler (courses) ; Node, Deno ou dans la page |
| Hypothesis | 6.170.32 | propriétés côté API et SQL en Python, avec psycopg 3.3.9 |
| pgTAP | v1.3.4 | supabase test db ; matrice des droits, contraintes, publication Realtime |
| Supabase CLI | 3.5.0 | pile locale, db reset à chaque PR |
| Deno | 2.9.8 (@std/testing 1.0.21, @std/assert 1.0.19) | tests des fonctions Edge |
| Toxiproxy | v2.13.0 (14/10/2026) | coupures, latence, reset entre l'app et la pile locale (WebSocket réel, TURN) |
| Schemathesis | 4.35.2 | fuzz de l'API PostgREST (à essayer d'abord : spécification servie ou non) |
| squawk | v2.75.0 (07/12/2026) | lint des migrations Postgres |
| Stryker | 10.1.1 (Node ≥ 22), avec vitest 5.1.2 | mutation sur la logique pure (dates, unités, file de synchro) |
| k6 | v2.4.0 (12/11/2026) | charge PostgREST, Edge, Realtime ; jamais sur la prod (quota) |
| gremlins.js | 2.2.0 (plus maintenu depuis 2023) | monkey test avec graine, injecté par Playwright |
| axe-playwright-python | 0.1.10 (ou @axe-core/playwright 4.14.1) | accessibilité dans verif_ui |
| pixelmatch | 0.4.0 (PyPI), avec Pillow | comparaison visuelle sans @playwright/test |

Déjà en place : le testeur de pièges `tools/scripts-bugs` (branche `pieges`), l'inventaire des champs `tools/champs`, `tests/test_pires_testeurs.py`, `verif_ui --ux`, la sonde de prod `tools/sonde`, `tests/app_avant.sh` (app d'une version précédente).

## Ce qui exige un vrai iPhone

Le WebKit de Playwright n'est pas Safari : ces tests ne peuvent pas tourner sur Linux. Le simulateur iOS en CI macOS suffit pour une partie (marqué « simulateur » ou « XCTest ») ; le reste demande l'appareil (CallKit, son après un appel GSM, Santé écran verrouillé, tap unique). Priorité absolue : **le parcours CallKit puis visio dans la WebView** (Apple le dit « architecturalement incompatible »).

| Id | Ce qui casse | Automatiser | P |
|---|---|---|---|
| SB-011 | Geste de retour iOS pendant une saisie : écran quitté sans garder la saisie | vrai iPhone | P2 |
| SB-120 | Marges de la zone sûre fausses après un plein écran vidéo ou une rotation | E2E dédié + vrai iPhone | P2 |
| SB-125 | Après le clavier, visualViewport reste plus petit (iOS 26) ; bande vide sous le contenu ; barre fixe coupée par le clavier | vrai iPhone | P2 |
| SB-127 | Le clavier masque le champ actif en bas de formulaire ; défilement automatique qui fait perdre la ligne | E2E dédié + vrai iPhone | P2 |
| SB-134 | Bips 3-2-1 qui vont vite puis ralentissent : tics en retard rattrapés en rafale | unitaire + vrai iPhone | P1 |
| SB-144 | Notification de fin de repos absente écran verrouillé, n'arrive qu'au déverrouillage | vrai iPhone | P2 |
| SB-147 | App muette une journée, fin de repos comprise : bascule .ambient/.playback à chaque son, catégorie changée par Web Audio ou un autre module | unitaire + vrai iPhone | P1 |
| SB-148 | Son « joué » sans rien de sorti : moteur arrêté par une reconfiguration, pas de confirmation .dataPlayedBack | unitaire + vrai iPhone | P1 |
| SB-149 | Web Audio muet à vie après un appel entrant ; AudioContext bloqué sur « interrupted » | unitaire + vrai iPhone | P1 |
| SB-150 | Le bip coupe la musique au lieu de la baisser, ou joue en mode silencieux | vrai iPhone | P2 |
| SB-214 | Premier lancement bloqué sur l'écran de démarrage (registerPlugin non embarqué) | vrai iPhone (simulateur en CI) | P1 |
| SB-222 | Erreur window.Capacitor.triggerEvent is not a function à chaque OTA (pont évalué pendant le rechargement Capgo) | E2E dédié + vrai iPhone | P1 |
| SB-233 | OTA installée seulement à la fermeture complète : des jours d'attente | vrai iPhone | P1 |
| SB-234 | notifyAppReady trop tard (10 s, ou arrière-plan) : retour arrière intempestif | unitaire + vrai iPhone | P1 |
| SB-236 | Checksum faux ou ignoré : bundle corrompu installé ; bundle modifié en transit | unitaire (contrôle statique) + vrai iPhone | P1 |
| SB-237 | Coupure réseau au milieu du téléchargement sans erreur levée (iOS) | vrai iPhone | P2 |
| SB-238 | index.html perdu après plusieurs mises à jour ; première mise à jour sur iPad ; bundle effacé par une nouvelle build native | vrai iPhone | P2 |
| SB-240 | Bundle qui plante au démarrage : boucle de retours arrière | vrai iPhone | P2 |
| SB-243 | Données d'une très vieille build (N-5) cassées par la mise à jour native | vrai iPhone | P2 |
| SB-322 | Données sensibles en clair dans le conteneur ou sauvegardées dans iCloud ; photo du bilan visible dans le sélecteur d'apps | vrai iPhone | P1 |
| SB-335 | Écouteur registration muet : aucun jeton enregistré | vrai iPhone | P2 |
| SB-342 | Push VoIP sans appel signalé à CallKit : app tuée puis PushKit coupé ; appel annulé avant l'arrivée de la push | vrai iPhone (XCTest) | P1 |
| SB-343 | Personne ne s'entend sur de vrais iPhones (CallKit tient la session audio, WKWebView ne peut pas l'activer) | vrai iPhone | P1 |
| SB-347 | « Répondre » sur l'écran d'iOS pendant une visio en cours casse les deux appels | pgTAP/SQL + vrai iPhone | P1 |
| SB-350 | Passage Wi-Fi vers réseau mobile, verrouillage 30 s : liaison perdue | E2E dédié + vrai iPhone | P2 |
| SB-356 | Caméra refusée ou prise par une autre app ; permission redemandée à chaque appel dans WKWebView | E2E dédié + vrai iPhone | P2 |
| SB-357 | Délai de 600 s du CXStartCallAction, didActivate jamais appelé, setActive(true) qui bloque CallKit, écho, appel GSM pendant la visio | vrai iPhone | P1 |
| SB-363 | Feuille d'iOS restée sous Instagram après un partage en story | vrai iPhone | P1 |
| SB-365 | Live Activity créée mais rien à l'écran (app non signée) ; ContentState > 4 Ko ; séance > 8 h ; activités désactivées | vrai iPhone (XCTest) | P2 |
| SB-368 | updateApplicationContext utilisé pour des événements (séries perdues) ; sendMessage sans repli | vrai iPhone (XCTest) | P1 |
| SB-369 | Séance de la montre qui s'arrête et redémarre au hasard | vrai iPhone | P2 |
| SB-371 | Séance écrite en double dans Santé ; écriture téléphone verrouillé | vrai iPhone | P2 |
| SB-372 | HEIC converti selon l'ordre de accept ; EXIF GPS conservé, orientation fausse | E2E dédié + vrai iPhone | P1 |
| SB-374 | Accès limité à la photothèque | vrai iPhone | P3 |
| SB-396 | Toucher deux fois le ✓ et les champs (contenu changé au pointerdown, iOS n'envoie pas le clic) ; contenu sélectionné au focus | unitaire (contrôle statique) + vrai iPhone | P1 |
| SB-416 | Horloge simulée qui masque une vraie panne ; WebKit Linux qui ne reproduit pas le tap unique ; visio « reliée » sans son | vrai iPhone | P1 |
| SB-427 | Configurations réelles : 0, 1 ou 2 appareils, écouteurs Bluetooth, mode économie d'énergie | vrai iPhone | P3 |

## Tenir ce catalogue à jour

- Chaque bug corrigé ajoute ou complète une ligne (origine « vécu », date, commit) et passe son état à « déjà couvert par <fichier> » quand le test est écrit.
- Les numéros ne changent jamais : un nouveau test prend le numéro suivant, même s'il est rangé dans une famille du milieu.
- Sources détaillées : `docs/audits/`, `docs/VISIO.md`, `docs/BUILD.md`, `docs/COACH_WEB.md`, et les deux recherches du 07/12 (vécu et externe).
