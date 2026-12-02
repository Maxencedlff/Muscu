# Coachs, vague du 04/12/2026 : vérification, annuaire, passage élève ↔ coach

Demandes de Maxence du 02/12/2026, faites simplement. Trois migrations ÉCRITES, PAS APPLIQUÉES, chacune avec son retour
arrière et ses tests SQL ; l'app a de nouveaux écrans (déclarés dans `features.json`) : **il faut une build** avant l'OTA.

| # | Migration | Retour arrière | Tests |
|---|---|---|---|
| 1 | `20261204010000_verification_coachs.sql` | `supabase/rollback/20261204010000_verification_coachs_down.sql` | `tests/sql/verification_coachs_test.sql` |
| 2 | `20261204020000_annuaire_coachs.sql` | `supabase/rollback/20261204020000_annuaire_coachs_down.sql` | `tests/sql/annuaire_coachs_test.sql` |
| 3 | `20261204030000_passage_coach.sql` | `supabase/rollback/20261204030000_passage_coach_down.sql` | `tests/sql/passage_coach_test.sql` |

Les trois retours arrière (ensemble dans l'ordre 3, 2, 1, puis chacun seul) : `tests/sql/coachs_v2_rollback_test.sh` ;
ordre réel de la production : `tests/sql/prod_order_test.sh` ; démontage complet : `tests/sql/rollback_nuit_check.sh`.

## 1. Vérification des coachs

**Avant** : la demande (nom sur la carte, numéro, diplôme ; `docs/PAYANT_V1.md`, « Rôle coach ») se validait dans
l'éditeur SQL, et le coach ne l'apprenait qu'en rouvrant l'app.

- **Écran de vérification** sur le site du coach : `https://coach.mdlf.app/#/verification` (`coach-web/js/desk/verify.js`).
  Réservé aux comptes de `private.admins` (aucun par la migration ; Maxence s'ajoute à la main :
  `insert into private.admins (user_id, note) values ('<uuid>', 'Maxence');`). Un autre compte ne voit ni l'entrée de la
  barre ni l'écran (`not_found`), et chaque décision est revérifiée par le serveur.
- **Ce qu'il montre** : les demandes en attente, les plus anciennes d'abord, avec pseudo, nom sur la carte, numéro,
  diplôme, date, et **le lien de la fiche officielle** sur `recherche-educateur.sports.gouv.fr` (`/CartePro/<numéro>` quand
  le numéro a la forme du portail EAPS, sinon la page de recherche). **Aucune lecture automatique** du site du ministère :
  on vérifie soi-même (nom, numéro, validité). Pas de photo de carte : aucun fichier n'est demandé.
- **En un geste** : « Valider » (confirmation, puis `private.approve_coach` : rôle et code permanent) ; « Refuser » : un
  motif tout fait ou écrit (5 à 500 caractères, montré au coach), puis « Refuser et prévenir ». Une demande ne se décide
  qu'une fois (`not_pending`, même depuis deux onglets) ; 300 décisions par heure ; journal `private.admin_log`.
- **E-mail au coach** : juste après la décision, l'écran appelle la fonction Edge `coach-request-alert` avec
  `{ decision: <uuid> }`. La base vérifie que l'appelant est administrateur et que l'e-mail n'est pas déjà parti
  (`srv_coach_decision_claim`, clé serveur seulement, rend l'adresse du compte), Resend envoie (expéditeur
  `noreply@mdlf.app`, réponse à `contact@mdlf.app`) ; envoi raté : jeton rendu (`srv_coach_decision_release`), « Envoyer
  l'e-mail » dans les décisions récentes (30 jours). Une décision prise dans l'éditeur SQL apparaît là aussi, e-mail à envoyer.
- **Alerte d'une nouvelle demande** (inchangée) : l'e-mail à contact@mdlf.app donne maintenant le lien de l'écran ; les
  commandes SQL restent en secours.
- **Côté coach** (`coach-request`, `js/features/coach-pro-ui.js`) : un statut clair, une icône chacun :
  « En cours de vérification » (réponse sous 48 h, ici et par e-mail), « Vérifié », « Refusé » avec « Pourquoi » et le
  motif, puis « Faire une nouvelle demande ». Rien de nouveau au serveur pour cela (`coach_request_state` le donnait déjà).

| Fonction | Qui | Renvoie | Règles |
|---|---|---|---|
| `admin_coach_queue()` | administrateur | `{ pending: [...], decided: [...], me }` | `not_found` pour tout autre compte |
| `admin_coach_decide(target, decision, reason)` | administrateur | état de la demande + `mailed: false` | `invalid_decision`, `reason_required`, `not_pending`, `rate_limited` |
| `srv_coach_decision_claim(p_admin, p_user)` | clé serveur | `{ claimed, email, status, reason, username }` | `claimed: false` + `why` (`not_admin`, `no_email`, `nothing`) |
| `srv_coach_decision_release(p_user)` | clé serveur | — | l'e-mail redevient « à envoyer » |

**Mise en production** : migration 1, puis la fonction Edge `coach-request-alert` (mode `{ decision }`), puis le site du
coach, puis `insert into private.admins …`. Une fonction d'avant ignore `{ decision }` (aucun e-mail, l'écran propose de
renvoyer). Point à vérifier : Resend vers une adresse privée d'Apple (`privaterelay.appleid.com`) demande que
`noreply@mdlf.app` soit déclaré dans « Sign in with Apple » › Email Sources (déjà le cas pour le SMTP de l'Auth s'il passe).

## 2. Recherche des coachs (annuaire)

**Avant** : un élève ne trouvait un coach que par son code ou le QR de son affiche (toujours possible).

- **Facultatif** : le coach choisit d'apparaître (Réglages › Coach › « Ma fiche dans l'annuaire », écran `coach-dir`) :
  sa ville (2 à 60 caractères) et/ou « En ligne » (l'un des deux au moins), 0 à 4 spécialités dans une liste fermée
  (Musculation, Force, Prise de muscle, Perte de poids, Remise en forme, Préparation physique, Débutants, Coaching féminin,
  Seniors, Nutrition), une limite d'élèves facultative **bornée par son palier** (`private.coach_student_limit` : verrou
  éteint 50 au moins, allumé celle de sa formule). Pseudo obligatoire. « Enregistrer » ; aperçu de ce que voient les élèves.
- **Visible, et rien d'autre** : pseudo, avatar, ville ou « en ligne », spécialités, badge « Carte pro déclarée », et
  « Complet » s'il n'a plus de place. Ni nombre d'élèves, ni formule, ni numéro de carte, ni date du rôle. N'apparaît pas :
  un compte sans le rôle, caché, sans pseudo, bloqué dans un sens ou dans l'autre, ou qui a retiré cet élève.
- **Élève** : onglet Social et Réglages › Coach, « Trouver un coach » sous « Rejoindre un coach » (écran `coach-find`) :
  pseudo, ville, « En ligne seulement », une spécialité ; 30 par page. Fiche (`coach-card:UID`) : spécialités, **le même
  consentement que l'aperçu d'un code** (`coachConsentHtml` : ce que le coach verra, pourra faire, seulement si tu le
  choisis, jamais visible), « Demander à rejoindre ». Une demande en attente au plus (une autre la remplace, dit avant),
  sans texte libre (pas de message entre inconnus), annulable ; 10 par 24 h.
- **Coach** : « Demandes pour te rejoindre » (Réglages › Coach, et en tête de Mes élèves quand il y en a) → `coach-asks` :
  « Accepter » (le lien est créé sous le verrou de l'équipe, palier et limite relus : `tier_full` sinon ; le parrainage
  attribue l'élève comme pour un code), « Refuser » (confirmé ; l'élève le voit, ne redemande pas ce coach pendant 30 jours),
  et ⋯ pour Signaler ou Bloquer.
- **Mineurs (règles du Social)** : recherche, fiche et demande exigent « J'ai 15 ans ou plus » (`age_ok`, comme
  `social_enable` ; acquis si le social est déjà activé) ; l'app cache l'annuaire quand la tranche d'âge d'Apple
  n'exclut pas moins de 15 ans ou impose les « Limites de communication » (`socialHiddenByAge`).
- **Signaler et Bloquer (règle 1.2 d'Apple)** : sur la fiche d'un coach et sur une demande reçue. Signaler passe par la
  file commune (fonction Edge `report`, `kind: 'profile'`, `target_ref: 'coach_directory'`, puis proposition de bloquer) ;
  Bloquer = `block_user` : le compte disparaît de la recherche et les demandes entre les deux sont effacées (déclencheur).
- **Nettoyage** : un lien créé (code, QR, demande acceptée) efface les demandes en attente de l'élève ; refus effacés après 30 jours.
- RLS activée sur `coach_directory` et `coach_join_requests`, aucun GRANT client : tout passe par les RPC.

| Fonction | Renvoie | Erreurs |
|---|---|---|
| `coach_directory_me()` | `{ listed, city, online, specialties, max_students, tier_limit, students, open, pending }` | `not_coach` |
| `coach_directory_set(listed, city, online, specialties, max_students)` | idem | `not_coach`, `username_required`, `invalid_city`, `invalid_specialty`, `invalid_limit`, `place_required`, `rate_limited` (60 par 24 h) |
| `coach_directory_search(q, specialty, city, online_only, age_ok, page)` | `{ coaches: [fiche], more }` | `age_required`, `invalid_specialty`, `rate_limited` (300 par heure) |
| `coach_directory_card(coach, age_ok)` | fiche | `age_required`, `not_found` |
| `student_join_state()` | `{ pending: p \| null, declined: [p] }` | — |
| `coach_join_ask(coach, age_ok)` | idem | `username_required`, `age_required`, `not_found`, `already_coached`, `declined`, `coach_full`, `rate_limited` |
| `coach_join_cancel()` | idem | — |
| `coach_join_inbox()` | `{ requests: [p], open }` | `not_coach` |
| `coach_join_answer(student, accept)` | `{ accepted, student }` | `not_coach`, `not_found`, `already_coached`, `tier_full` |

Fiche : `{ user_id, username, avatar, city, online, specialties, badge, open, asked }`.

## 3. Passage d'élève à coach, et l'inverse

- **Élève → coach** (rien au serveur) : sous « Devenir coach », « Ce qui change » : séances, programmes et progrès restent ;
  son coach reste son coach s'il le veut (il peut le quitter dans Réglages › Coach) ; accueillir des élèves après la
  validation : verrou allumé, un abonnement coach (qui couvre aussi ses élèves selon le palier) ; verrou éteint (aujourd'hui),
  sans abonnement. Un compte peut être coach et élève (deux conversations séparées, `docs/COACH_V1.md`).
- **Coach → pratiquant** : Réglages › Coach › « Arrêter d'être coach » (en dernier) → `coach-stop` : pour ses élèves
  (prévenus, détachés, programmes ajoutés gardés, 7 jours d'accès offert s'il les couvrait et que le verrou est allumé),
  pour lui (séances et programmes gardés, son propre coach gardé, fiche de l'annuaire, codes de 7 jours et badge retirés,
  code permanent rendu s'il redevient coach), son abonnement coach (« Gérer mon abonnement » : c'est Apple qui le change),
  puis une feuille de confirmation. Pour redevenir coach : une nouvelle demande, vérifiée comme la première.
- **Serveur** (`coach_step_down()` → `{ students, coach_product }`) : sous le verrou de l'équipe, une ligne d'adieu par
  élève (`public.coach_farewells` : pseudo du coach, date, `cover_until`), puis les liens supprimés (cascades habituelles :
  programmes non importés, commentaires, messages, partages, photos, plans) ; élèves retirés oubliés, codes de 7 jours
  effacés, badge effacé s'il était affiché (suspendu ou retiré par l'administrateur : gardé), fiche et demandes de
  l'annuaire effacées, demande du rôle effacée, `coach_at` retiré (par `private.coach_role_off` : aucune fonction publique
  ne touche `coach_at`). Journal `private.coach_stepdowns`.
- **Verrou payant** : un élève que l'abonnement du coach couvrait (`private.coach_cover` : active ou grace) garde 7 jours
  d'accès offert (`private.coach_cover_grace`, la règle d'un rôle retiré) : `private.coach_cover` lit `cover_until` quand
  l'élève n'a plus de coach. Verrou éteint : rien ne change pour personne.
- **Élève prévenu** : `student_farewell()` (`{ name, at, cover_until }` ou null ; rien s'il a retrouvé ce coach) est lu une
  fois par lancement quand il n'a pas de coach ; l'onglet Social montre « remi a arrêté le coaching », les programmes
  gardés, la fin de l'accès offert (verrou allumé), et « Trouver un coach » juste dessous ; fermer appelle
  `student_farewell_seen()`. Adieux gardés 90 jours.
- Le retrait du rôle par l'administrateur (`private.revoke_coach`) ne change pas : élèves gardés, 7 jours de grâce.

## Tests

- SQL : les trois fichiers `*_test.sql` (droits, règles, cascades, grâce), `coachs_v2_rollback_test.sh`.
- Unitaires : `tests/unit/coachs-v2.mjs` (logique pure de l'app et du site, e-mails, migrations, features.json).
- Deno : `tests/deno/coach_decision.test.ts` (mode `{ decision }` de coach-request-alert).
- E2E app : `tests/test_coachs_v2.py` (sombre et clair, horloge figée au 2 décembre 2026, 10 h, Paris) ; site :
  `tests/test_coach_web_verification.py` (Chromium et WebKit, 1440 et 390 px). Faux serveur : `tests/fake_coachs_v2.py`.
