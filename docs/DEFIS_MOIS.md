# Défi du mois : un défi officiel de l'app, commun à tout le monde

Demande de Maxence du 02/12/2026 : « chaque mois, un défi officiel de l'app, qu'on choisit de rejoindre ou non. Le défi
est commun à tout le monde, par exemple 3 000 pompes en décembre ou 100 squats par jour pendant 30 jours. » Branche
`defi-mois`, rien en production. **Fonction nouvelle** (`features.json` : `defis.defi-du-mois`) : elle part dans une
build, jamais par mise à jour à chaud.

Code : `js/data/defi-mois.js` (logique, appels au serveur), `js/features/defi-mois-ui.js` (écrans), fin de
`css/defis.css`. Serveur : `supabase/migrations/20261205010000_defis_officiels.sql` (tables, RLS, RPC) et
`20261205020000_defis_officiels_2027.sql` (contenu). Contenu versionné : `supabase/contenu/defis_officiels_2027.json`.
Défis ordinaires : `docs/DEFIS.md`.

## Ce que voit la personne

- **Accueil, plus haut, discret** : une ligne « Défi du mois », le titre et le personnage, tant qu'on n'a ni rejoint
  ni écarté le défi. Elle ouvre l'écran du défi.
- **Section Défis (bas de l'accueil), en tête** : la carte « Défi du mois » : titre (« 3 000 pompes en décembre »),
  nombre de participants, personnage au muscle principal en rouge, **Rejoindre** (bouton plein, orange) et **Pas ce
  mois-ci** (gris).
  - Rejoint : la carte devient le cumul du mois (« 20 / 3 000 reps », barre verte), « Dans les temps » ou « 120 de
    retard sur le rythme », « 1 245 participants · 62 % dans les temps ». Le défi local relié apparaît dessous, avec
    ses boutons de pas : c'est là qu'on note.
  - Pas ce mois-ci : une seule ligne « Défi du mois » reste dans Défis (on peut changer d'avis), plus rien plus haut ;
    Annuler dans le toast.
- **Fin du mois** : en tête de Défis, le bilan du mois fini, une fois : « Tu as fait 2 850 sur 3 000, 62 % des
  participants ont réussi. » ; s'il est réussi, la médaille et « Badge décembre ». « OK » le retire.
- **Écran du défi** (`defi-mois`) : personnage en grand, titre, phrase du défi, dates ; Rejoindre ou, rejoint, « Toi »
  (cumul, barre, rythme, « Pour finir : 112 reps par jour », jours restants, rang « 34e sur 1 245 », « Noter dans mon
  défi ») ; « Participants » (nombre, part dans les temps) ; « Classement » ; « Badges ». La fiche du défi local relié
  a une ligne « Défi du mois de décembre » qui y mène.
- **Classement** : facultatif, éteint par défaut (« Apparaître dans le classement », avec ton pseudo et ton total du
  mois). Seulement avec le Social activé et utilisable sur l'appareil (`socialEnabled` : la tranche d'âge d'Apple
  comprise) ; sinon le nombre de participants seul et la phrase « Le classement montre le pseudo de ceux qui l'ont
  choisi et ont activé le Social. ». 10 lignes au plus, rang, avatar, pseudo, total.
- Un toucher sur iOS (rien au pointerdown) ; Rejoindre est désactivé le temps de la réponse : un double toucher ne
  rejoint qu'une fois. Sombre et clair ; l'orange seulement sur les boutons pleins.

## Règles

- **Le mois** est celui de Paris côté serveur (`private.defi_mois_today`). Le défi s'affiche le 1er (politique RLS
  `defis_officiels_ouverts` : jamais d'avance) et se ferme le dernier jour (on ne rejoint plus). Le cumul est encore
  accepté 3 jours après la fin (appareil resté hors ligne), puis figé.
- **Objectif** : le total du mois (`goal`, reps ou secondes) ; `per_day` est le rythme proposé. Un défi « par jour »
  (« 100 fentes par jour pendant 30 jours ») est un total de 3 000 sur le mois : c'est le total qui compte, ce qui reste
  simple (pas de jours manqués à expliquer au serveur).
- **Rejoindre** crée un défi local ordinaire (`docs/DEFIS.md`) relié par `official: '2027-12'` : nom de l'exercice,
  du jour jusqu'au dernier jour du mois, objectif du jour = ce qui reste réparti sur les jours qui restent
  (`defiMoisDailyGoal` : 97 par jour le 1er décembre, 112 le 5). Il se ferme de lui-même le lendemain du dernier jour
  (`defiCloseFinished`). Ses reps ne comptent pas dans Progrès, comme tout défi. 4 défis en cours au plus : au-delà,
  « 4 défis au plus : arrête-en un pour rejoindre », avant tout appel au serveur.
- **Dans les temps** : cumul ≥ objectif × jours écoulés / jours qui restaient, comptés depuis le jour où la personne a
  rejoint (heure de Paris ; jours écoulés = jusqu'à la veille) : qui rejoint le 5 n'est pas en retard le 5. Même calcul
  dans l'app (`defiMoisBehind`, départ = début du défi relié, sinon `since` du serveur) et sur le serveur.
- **Réussi** : cumul ≥ objectif à la fin du mois. Badge : chaque mois fini réussi.
- **Défi local arrêté** : la participation reste, avec son cumul. **Supprimé** : la participation est retirée
  (`defi_mois_leave`) à la synchro suivante.
- **Lien gardé à la synchro** : `official` est posé à la création et jamais retiré ; une version d'avant qui renvoie le
  défi sans lui ne le fait pas perdre (`mergeDefi`).

## Données et confidentialité

- **Serveur** : `defis_officiels` (mois, titre, exercice, mesure, objectif, rythme, phrase) ; `defis_officiels_participants`
  (mois, compte, cumul, choix du classement, dates). Rien d'autre : ni jour par jour, ni heure d'un ajout, ni séance, ni
  poids, ni donnée de Santé. Le cumul est un nombre de reps ou de secondes noté à la main.
- **Envoi** : seul le cumul du mois (`defiMoisTotal` : les jours du mois du défi relié), s'il a changé. À la relecture
  de l'état (au plus toutes les 10 minutes : lancement, retour au premier plan, synchro du compte, ouverture de
  l'écran), 4 s après un ajout, une annulation ou une correction, et tout de suite après une fusion du compte (ajouts
  faits sur un autre appareil).
- **Ce que voient les autres** : le nombre de participants et la part dans les temps, sans nom ; le pseudo et le total
  seulement au classement, si on l'a choisi, avec le Social activé. Jamais un compte bloqué ou bloquant.
- **Mineurs** (règles du Social, `docs/SOCIAL_V1.md`) : le classement suppose `social_at` (pseudo et case « 15 ans ou
  plus ») ; un mineur que la tranche d'âge d'Apple écarte a son Social désactivé par l'app, donc ni pseudo au
  classement, ni classement à l'écran. Rejoindre et le nombre de participants restent : rien n'y identifie personne.
  Social désactivé : le choix du classement est oublié (déclencheur `user_profiles_defi_mois_social_off`) ; un Social
  rallumé ne remet pas le pseudo au classement sans un nouveau choix.
- **Signaler, bloquer** (règle 1.2 d'Apple, contenu des autres) : toucher la ligne d'un autre au classement ouvre
  « Signaler » (motifs du Social, file commune `public.reports`, alerte par la fonction Edge `report`) et « Bloquer »
  (blocage du Social : on ne se voit plus nulle part). Par le pseudo affiché : le serveur ne donne jamais d'identifiant.
- **Limites** (journal `private.social_rate`) : lecture 120 par heure, rejoindre 10 par 24 h, cumul 60 par heure,
  classement 30 par 24 h, quitter 10 par 24 h. Cumul borné : 2 000 reps ou 1 h par jour écoulé depuis qu'on a rejoint,
  plus un jour (fuseau) : personne ne prend la tête du classement le 1er avec le total du mois.
- **Jamais un cumul écrasé** : un appareil qui n'a encore rien envoyé ce mois-ci n'envoie pas un total plus bas que
  celui du compte (défi relié recréé avant que la synchro n'apporte le premier) ; « Noter sur cet appareil » n'est
  proposé que si le compte n'a encore rien noté, sinon « Ton défi arrive avec la synchro de ton compte. ».
- **Sur l'appareil** : `mdlf_defi_mois` (dernier état lu, mois écartés, bilans vus, dernier cumul envoyé et défi relié
  par mois, choix du classement), relu seulement pour le même compte, effacé à la déconnexion (il contient des pseudos).
- **Suppression du compte** : les participations partent en cascade avec le compte.
- **privacy.html** (FR et EN) : « Ce qui est copié sur le serveur » dit la participation et le total du mois, et qui
  voit quoi.
- Compte requis : sans compte, ou serveur sans la migration (`PGRST202`, redemandé au plus toutes les 6 h, délai gardé
  sur l'appareil), rien ne s'affiche, même l'état gardé.
- **Limite connue** : l'app ouvre et ferme la carte au jour de l'appareil, le serveur au jour de Paris. Hors de France,
  la carte peut se montrer ou se cacher quelques heures plus tôt ou plus tard au changement de mois ; rejoindre et
  envoyer suivent toujours le serveur.

## Serveur (RPC, rôle `authenticated` seulement)

| Fonction | Renvoie | Règles |
|---|---|---|
| `defi_mois_state()` | `jsonb { current, last, badges }` | `current` : défi du mois (ou null) avec `participants`, `joined`, `my_total`, `in_board` ; pour un participant `on_time_pct`, `my_rank`, `board` (null sans Social activé). `last` : mois d'avant si j'y ai participé (`my_total`, `participants`, `success_pct`, `succeeded`). `badges` : mois finis réussis. |
| `defi_mois_join(month text, board boolean default false)` | comme `defi_mois_state` | Mois en cours seulement (`not_found` avant, `closed` après). `board` ignoré sans Social. Deux fois : sans effet. |
| `defi_mois_progress(month text, total int)` | `void` | Participant (`not_found` sinon), jusqu'à 3 jours après la fin (`closed`), `invalid_total` hors de 0 à 2 000 reps (ou 3 600 s) × jours du mois. |
| `defi_mois_board(month text, on_board boolean)` | `void` | `social_not_enabled` pour l'allumer sans Social. |
| `defi_mois_leave(month text)` | `void` | Mois en cours seulement. |
| `defi_mois_report(month text, username text, reason text)` | `bigint` (id du signalement) | Quelqu'un que le classement montre à l'appelant, sinon `not_found` ; `invalid_reason` hors des motifs du Social. |
| `defi_mois_block(month text, username text)` | `void` | Même règle ; blocage du Social (`block_user`). |

Erreurs (P0001) : `not_found`, `closed`, `invalid_total`, `invalid_reason`, `social_not_enabled`, `rate_limited`.
`current.since` : jour où l'on a rejoint (Paris), départ du rythme. Les fonctions
`private.defi_mois_*_on` prennent la date en paramètre : les tests SQL ne dépendent pas du jour.

## Contenu de 2027

Fichier versionné `supabase/contenu/defis_officiels_2027.json`, recopié tel quel par la migration
`20261205020000_defis_officiels_2027.sql` (`tests/unit/defi-mois.mjs` compare les deux). Faisables à la maison, sans
matériel, un exercice différent ou presque chaque mois :

| Mois | Défi | Rythme |
|---|---|---|
| Janvier | 3 100 squats | 100 par jour |
| Février | 2 minutes de gainage par jour (56 min) | 120 s |
| Mars | 1 550 pompes | 50 |
| Avril | 100 fentes par jour pendant 30 jours (3 000) | 100 |
| Mai | 1 000 burpees | 33 |
| Juin | 3 000 ponts fessiers | 100 |
| Juillet | 30 minutes de marche rapide par jour (15 h 30) | 1 800 s |
| Août | 6 200 jumping jacks | 200 |
| Septembre | 90 secondes de chaise par jour (45 min) | 90 s |
| Octobre | 3 100 crunchs | 100 |
| Novembre | 1 minute de gainage latéral par jour (30 min) | 60 s |
| Décembre | 3 000 pompes | 97 |

Les **pas** (« 10 000 pas par jour ») ne sont pas un défi : ils demanderaient une mesure que les défis n'ont pas (une
version d'avant de l'app les lirait comme des reps bornées à 2 000 par jour) et viendraient de Santé, donnée qu'on
n'envoie pas. La marche rapide, en minutes notées à la main, les remplace en juillet.

Un défi à corriger, ou ceux de 2028 : une nouvelle migration (même requête, rejouable, `on conflict do update`) et un
nouveau fichier de contenu, jamais à la main dans l'éditeur SQL.

## Mise en production

Ordre : `supabase/rollback/ORDRE.md`, point 25. Les deux migrations avant la build qui porte la carte, et avant le
1er janvier 2027. Retours arrière : `20261205020000_defis_officiels_2027_down.sql` puis
`20261205010000_defis_officiels_down.sql` (vérifiés par `tests/sql/defis_officiels_rollback_test.sh`).

## Tests

- `tests/sql/defis_officiels_test.sql` : droits (RLS, GRANT, RPC), défi invisible avant son mois, rejoindre le mois en
  cours seulement, cumul (bornes, délai de 3 jours), participants, part dans les temps, rang, classement (choisi, Social
  des deux côtés, blocage, identifiants jamais exposés), bilan, badges, limite de débit, quitter, suppression du
  compte, contenu de 2027 faisable.
- `tests/unit/defi-mois.mjs` : contenu identique à la migration, exercices de la bibliothèque avec un muscle en rouge,
  mesure cohérente, objectif du 1er = rythme ; état nettoyé ; défi local relié (dates, objectif, en retard, fermé) ;
  cumul du mois ; lien gardé à la fusion ; serveur simulé (un seul envoi du cumul, rien d'autre que le mois et le total,
  4 défis au plus, supprimé = quitter, autre compte, serveur sans la migration) ; textes du bilan. Horloge fixée.
- `tests/test_defi_mois.py` (iPhone 13 en WebKit et Pixel 7, sombre et clair ; iPhone SE en texte agrandi), horloge
  figée au 5 décembre 2027 : ligne discrète, carte, bilan et badge, Rejoindre en double toucher, défi relié (112 par
  jour), cumul envoyé, écran, classement, sans Social, Pas ce mois-ci et Annuler, serveur sans la migration ; cibles
  de 44 pt, textes coupés, orange seulement sur les boutons pleins, personnage chargé.
