# Coach V1 : contrat entre le serveur et l'app

Décisions de Maxence (26 et 27/10/2026) :
- un coach suit des élèves ; il garde toutes les fonctions d'un utilisateur normal ;
- **depuis le 30/10** (docs/PAYANT_V1.md, « Tarifs du 30/10 ») : plus d'élève gratuit (un élève a −25 % pendant 12 mois avec le code de son coach) ; **remplacé le 16/11/2026** : l'élève ne paie rien, l'abonnement coach le comprend dans la limite de son palier (« Élèves offerts par leur coach ») ; le rôle coach est une **demande vérifiée à la main** (carte professionnelle d'éducateur sportif) ; le coach paie un **abonnement à paliers** (10, 20, 30 élèves, illimité), refus `tier_full` au-delà ; chaque coach a un **code permanent** de 12 caractères ;
- pas de messagerie en V1 ; à la place, des **consignes** (sur un programme ou un exercice) et un **commentaire** du coach sur une séance (31/10/2026 : messages texte ajoutés, voir « Messages ») ;
- **envoi de programmes** du coach vers l'élève ;
- les élèves d'un même coach ne se voient pas entre eux ;
- notifications push : pas en V1 (elles demandent une build). Un badge dans l'app à la place. Depuis la build 31 : « Mon coach » et, le 01/11/2026, « Messages » (docs/NOTIFICATIONS.md).

Hors V1 : paiement, push, plusieurs coachs pour un élève, groupes d'élèves (messagerie : ajoutée le 31/10/2026, voir « Messages »).

## Principes (mêmes règles que docs/SOCIAL_V1.md)
- **Écritures par fonction seulement** : RPC `security definer`, `set search_path = ''`, utilisateur pris dans `auth.uid()`. Aucune écriture directe sur les nouvelles tables, RLS activée, GRANT explicites (`anon` n'a rien, `authenticated` seulement EXECUTE sur les RPC).
- **Erreurs** en snake_case : `not_coach`, `already_coached`, `invalid_code`, `team_full`, `not_found`, `rate_limited`, `too_long`, `invalid_programme` et `username_required` (ajoutés par le serveur, voir « Précisions du serveur »).
- **Indépendant du social** : être coach ou élève ne demande pas d'avoir activé le social, et ne rend visible dans aucune recherche. Un blocage social entre deux comptes n'empêche pas une relation coach (c'est l'élève qui l'a choisie avec un code) ; l'élève peut quitter à tout moment.
- **Tranche d'âge partagée par Apple** (app iOS seulement, `js/data/age-range.js`) : moins de 15 ans possible → « Rejoindre un coach » masqué (onglet Social, Réglages › Coach, parrainage ; un coach déjà suivi reste) ; mineur avec « Limites de communication » → messages coupés côté app (`chatAvailable`, erreur `age_limited`). Le serveur n'en sait rien.
- **Suppression du compte** : tout part en cascade avec `auth.users`.

## Données
- `user_profiles.coach_at timestamptz` : non nul = coach. Écrit seulement par l'administrateur (aucune RPC ne le pose). La migration ne touche aucun compte : Maxence est déclaré coach par une commande SQL lancée à part.
- `coach_invites (code text primary key, coach_id, created_at, expires_at)` : code d'invitation de 8 caractères lisibles (sans 0/O/1/I), valable 7 jours, au plus 5 codes actifs par coach.
- `coach_links (coach_id, student_id unique, created_at)` : un élève a au plus UN coach. Limite d'élèves = palier de l'abonnement coach (`tier_full`, 20261030), au moins 50 verrou éteint ; `team_full` ne sort plus.
- `coach_programmes (coach_id, student_id, id text, data jsonb, sent_at, seen_at)`, clé `(student_id, id)` : programmes envoyés. `data` = programme complet (voir plus bas), 200 Ko au plus.
- `coach_notes (coach_id, student_id, session_id text, text, updated_at, seen_at)`, clé `(student_id, session_id)` : commentaire du coach sur une séance de l'élève, 1000 caractères au plus, `seen_at` pour le badge.

## Accès gratuit des élèves (Payant V1, 28/10/2026) : RETIRÉ le 30/10, voir docs/PAYANT_V1.md
Calculé par `private.access_coach_free(uid)` (migration `20261029000000_payant_modele_b.sql`), lu par `my_access()` (`status: 'coach_team'`, `coach_team: true`) et par le verrou des séances. Contrat complet : `docs/PAYANT_V1.md`, « Élèves de coach ».
- **Le coach doit avoir encore le rôle** (`user_profiles.coach_at` non nul). Retirer le rôle à un coach retire l'accès gratuit de ses élèves au prochain calcul (avant le 28/10, ils restaient gratuits pour toujours : bogue corrigé).
- **Au plus 10 élèves gratuits par coach**, dans l'ordre des liens (`coach_links.created_at`, les plus anciens d'abord). Au-delà, l'élève reste suivi (le coach voit ses séances, lui envoie des programmes et des commentaires) mais il lui faut son propre abonnement ou un code cadeau. Quand un ancien élève part, le suivant entre dans les 10.
- Plafond propre à un coach : `private.coach_free_limits (coach_id, max_free)`, hors de l'API (absent : 10). Pour le relever :
  `insert into private.coach_free_limits (coach_id, max_free) values ('<uuid>', 25) on conflict (coach_id) do update set max_free = excluded.max_free, updated_at = now();`
- Le plafond de 50 élèves suivis (`team_full`) ne change pas : il borne le suivi, pas la gratuité.
- Côté élève, Réglages › Abonnement dit : « Accès offert par ton coach tant qu'il te suit ».

## Ce que le coach voit d'un élève
Ses séances complètes, notes de séance comprises, **sans** `healthSaved` ni le `bodyKg` de `sessions.data` : liste blanche `private.session_for_coach` = celle de `private.session_public` + `notes` + `hidden` + `id` (donc, depuis la migration 20261031100000_records_series.sql, les records notés, l'échauffement et le RIR de chaque série : voir docs/SOCIAL_V1.md). `bodyKg` n'apparaît que si l'élève partage son poids avec ce coach (voir « Partage avec le coach »). Les séances masquées aux abonnés restent visibles du coach (il est là pour ça), et l'écran d'acceptation le dit.
Ses programmes perso : non en V1 (le coach envoie les siens).

## Séances faites avec le programme du coach (ajout du 27/10)
- Une séance faite avec un programme reçu a pour `programme` l'id local `u_c<8 caractères du coach>_<prog_id>` (voir plus bas) : le coach la reconnaît à son propre préfixe et l'affiche « Ton programme : <nom> ». Une séance faite avec le programme d'un ancien coach n'est pas attribuée au nouveau.
- `coach_links.coach_seen_at timestamptz` : dernière fois que le coach a ouvert les séances de cet élève. `coach_state().students[]` ajoute `new_sessions` (séances terminées après `coach_seen_at`) et `last_session: { done_at, label, programme }`. `badge` côté coach = nombre total de `new_sessions`.
- `coach_mark_seen(student uuid)` : pose `coach_seen_at = now()` (appelé à l'ouverture des séances de l'élève).
- App : dans « Mes élèves », pastille du nombre de nouvelles séances et ligne « Push · ton programme · hier » ; dans les séances d'un élève, les séances faites avec un programme du coach portent la mention « Ton programme ». Badge de l'onglet Social (Coach pour un coach) = social + coach (élève ou coach).

## Partage avec le coach (ajout du 30/10, migration 20261031300000_partage_coach.sql)
Décision de Maxence : l'élève choisit, donnée par donnée, ce que son coach voit en plus de ses séances. Tout est décoché par défaut, révocable à tout moment.
- **Données** : `weight` (poids du corps) ouverte. `sleep`, `steps`, `resting_hr` prévues dans le modèle (contrainte de `coach_shares.kind`, `COACH_SHARE_KINDS` de js/data/coach-share.js) mais refusées (`invalid_kind`) et non affichées tant que la build HealthKit n'est pas là (`private.share_kind_open`).
- **Consentement** : `coach_shares (student_id, coach_id, kind, granted_at)`, clé `(student_id, kind)`, clé étrangère vers `coach_links (student_id, coach_id)` on delete cascade : quitter, être retiré, supprimer un des comptes efface le consentement.
- **Pesées** : `coach_shared_weights (student_id, at bigint ms, kg numeric(5,2))`, séparées des séances (jamais dans `sessions.data`, `bodyWeightLog` reste dans `SYNC_LOCAL_ONLY`), clé étrangère vers `coach_shares (student_id, 'weight')` on delete cascade : décocher efface toutes les pesées envoyées, historique compris ; le coach n'en garde aucune copie côté serveur. Seules les pesées **saisies dans l'app** (`data.bodyWeightLog`) partent, jamais une pesée de Santé.
- **bodyKg d'une séance** (vue du coach) : `private.coach_session_body(coach, élève, done_at)` vérifie le consentement poids à chaque appel et donne la dernière pesée partagée au plus tard à `done_at` (aucune avant la 1re pesée). L'app compte alors le poids du corps dans le volume (js/data/session-review.js) ; l'écart avec la séance d'avant est calculé sous une même règle (les deux avec leur poids, sinon aucune). Rien pour les amis : `private.session_public` et le fil ne changent pas.
- **Envoi** : miroir des pesées de l'appareil (date ramenée au début du jour : l'heure de la pesée ne part pas), au cochage et à chaque pesée saisie ; à la relecture (`coachRefresh`), seulement si cet appareil a déjà envoyé pour ce coach et que ses pesées ont changé (empreinte locale `mdlf_coach_share`). Un second appareil sans pesées n'écrase donc rien à la connexion ; une pesée saisie sur un appareil qui en a moins remplace la liste (les pesées ne se synchronisent pas entre appareils). Décocher n'est jamais limité ; cocher : 60 par heure.

| Fonction | Renvoie | Règles |
|---|---|---|
| `student_shares()` | `jsonb` | `{ coach: bool, shares: { weight: { granted_at, n, last_at } } }` : seulement les données cochées pour le coach actuel. |
| `student_set_share(kind text, enabled boolean)` | `jsonb` (= `student_shares()`) | Sans coach : `not_found` ; donnée inconnue ou pas ouverte : `invalid_kind`. Recocher garde `granted_at`. Décocher efface les pesées, jamais limité ; cocher : 60 par heure. |
| `student_share_weights(weights jsonb)` | `int` (pesées gardées) | `[{ date, kg }]` : sans consentement `not_shared` ; pas une liste ou élément hors bornes (date entière après 2000 et au plus 24 h dans le futur, kg 25 à 300) `invalid_data` ; plus de 400 ou plus de 64 Ko `too_long`. Remplace toute la liste ; même instant : la dernière. 60 envois par heure. |
| `coach_student_weights(student uuid)` | `jsonb` | Coach de cet élève, encore coach, sinon `not_found`. `{ shared, since, weights: [{ date, kg }] }` du plus récent ; sans partage : `shared: false`, liste vide. |

App : Réglages › Social et coach › « Partager avec mon coach » (élève suivi seulement ; aussi dans Réglages › Coach) → écran `coach-share` (une case par donnée ouverte, texte de ce que le coach verra). Coach : sur la fiche d'un élève qui partage, groupe « Poids du corps » (dernière pesée, tendance sur 30 jours, courbe de Progrès) ; page séance : pied de page « Son poids du corps (61,4 kg) compte pour les exercices au poids du corps » (texte raccourci le 26/11/2026, retours de Sophie).

Mensurations partagées (05/11/2026) : même modèle, case « Mensurations », contrat dans `docs/COACH_SUIVI.md` (« Bilan »). Planification des phases par élève : même document.

Suivi de la diète (18/11/2026, migration `20261118010000_suivi_diete_coach.sql`, ÉCRITE, PAS APPLIQUÉE) : même modèle, case « Suivi de ma diète », kind `diet_log` (distinct de `diet`, l'accord des plans envoyés). Un résumé par jour, 90 jours glissants, table `coach_shared_diet_days`. Fonctions : `student_share_diet_days(days jsonb)` (miroir, 92 jours et 128 Ko au plus, 120 envois par heure, `not_shared` / `invalid_data` / `too_long`), `coach_student_diet(student uuid)` (`{ shared, since, days }`, `not_found` sinon), `coach_diet_overview()` (`{ students: [{ student_id, since, days: [[jour, kcal, objectif, cochés, repas]] }] }`, 4 derniers jours, pour « À relancer »). App : carte « Diète » de la fiche, signal « 3 jours hors diète ». Contrat complet : `docs/NUTRITION_V1.md`, « Suivi de la diète par le coach ».

## Messages (31/10/2026, migration `20261031510000_chat_coach.sql`)

Demande de Maxence (feuille de route « Plus tard » : chat coach), choix pris par défaut (à valider) :
- texte seul (ni photo, ni vocal, ni pièce jointe), 2000 caractères par message ;
- une conversation par lien coach ↔ élève, **seulement entre un coach et ses élèves liés** ; les élèves d'un même coach ne se voient jamais ;
- **effacée en cascade** dès que le lien est rompu (l'élève quitte, le coach le retire, un compte est supprimé) : rejoindre de nouveau repart d'une conversation vide ;
- pas de temps réel : relecture toutes les 15 s tant que la conversation est à l'écran, et avec l'état du coach (ouverture de l'app, premier plan, onglet Social ou Coach) ;
- pas de suppression ni de modification d'un message envoyé en V1 ; pas de liste de mots interdits (conversation privée entre deux personnes qui se sont choisies) ;
- **« Signaler » garde une preuve** (corrigé le 31/10/2026 après relecture : avant, seul le profil était signalé et quitter effaçait tout) : `report_chat` copie les 50 derniers messages dans `chat_reports`, sans lien vers `coach_links`, puis l'alerte par e-mail part ; quitter ou retirer ensuite n'efface pas la copie ;
- **consentement** : l'écran « Rejoindre » liste « Des messages » dans « Ce que X pourra faire » ; les élèves liés avant la messagerie voient une fois « Ton coach peut t'écrire » dans Mon coach (fermée, ou conversation ouverte : plus redite, `mdlf_chat_intro_seen` sur l'appareil) ;
- indépendant du social, comme le reste du coach : un blocage social ne coupe pas la conversation (il faut quitter le coach ou retirer l'élève).

### Règles
- **Conversation désignée par l'élève** : le coach passe `student` (son élève), l'élève passe `null` (« avec mon coach »). Un compte à la fois coach et élève a deux conversations séparées, sans ambiguïté. Chaque appel relit le lien (`private.chat_thread`) et vérifie que le coach a encore le rôle : sinon `not_found`, des deux côtés (rôle retiré : conversation fermée, mais pas effacée tant que le lien existe).
- **Données** : `coach_messages (id bigint identity, student_id, coach_id, from_coach, body, created_at)`, clé étrangère vers `coach_links (student_id, coach_id)` on delete cascade ; RLS activée, aucun GRANT client. Non-lus : `coach_links.chat_coach_read` et `chat_student_read`, id du dernier message lu par chacun.
- **Non-lus** : messages de l'autre au-delà de ma marque. La marque n'avance que par `chat_mark_read`, jusqu'au dernier message que l'app a reçu (`up_to`) : un message arrivé après la lecture de l'app reste non lu. **Écrire ne vaut pas lecture** (avant le 31/10/2026, `chat_send` marquait lu jusqu'à mon message, donc aussi un message de l'autre arrivé juste avant et jamais affiché). Envoi et marque d'une même conversation passent l'un après l'autre (verrou par lien).
- **Signalement** (`report_chat(reason, student)`) : copie des 50 derniers messages (`[{ id, from_coach, body, at }]`, du plus ancien au plus récent) dans `chat_reports (reporter_id, target_user, student_id, coach_id, reason, messages, created_at)`. Aucune clé vers `coach_links` ni vers le compte signalé : la copie survit au départ de l'élève, au retrait par le coach et à la suppression du compte signalé ; effacée avec le compte de celui qui signale ; purgée à 12 mois (déclencheur et pg_cron `purge-chat-reports-12-mois`). Une ligne dans `public.reports` (`kind: 'profile'`, `target_ref: 'chat_reports:<id>'`, details : où lire la copie) ; l'app demande ensuite l'alerte par e-mail à la fonction Edge `report` (`{ report_id }`). Limite : celle de `public.reports` (10 par 24 h, tous types confondus). Lire une conversation signalée : requête en bas de la migration.
- **Texte** : nettoyé comme les commentaires ; 1 à 2000 caractères (`empty_message`, `too_long`).
- **Limites** : 60 messages par heure et 500 par 24 h ; `chat_messages` 900 lectures par heure, `chat_threads` et `chat_mark_read` 600.
- **Erreurs** : `not_found`, `empty_message`, `too_long`, `invalid_reason`, `rate_limited`.

| Fonction | Renvoie | Règles |
|---|---|---|
| `chat_threads()` | `jsonb` | `{ coach: { unread, last } \| null, students: [{ student_id, unread, last }], unread }`, `last = { id, mine, body (120 caractères), at } \| null`. `coach` : avec mon coach (s'il a encore le rôle) ; `students` : mes élèves (si je suis coach). |
| `chat_messages(student uuid default null, before_id bigint default null, after_id bigint default null)` | `table(id bigint, mine boolean, body text, at timestamptz)` | 50 par page. Sans curseur : les plus récents, du plus récent au plus ancien ; `before_id` : plus anciens (même ordre) ; `after_id` : plus récents, du plus ancien au plus récent (relecture). |
| `chat_send(body text, student uuid default null)` | `jsonb { id, mine, body, at }` | Voir les règles. |
| `chat_mark_read(student uuid default null, up_to bigint default null)` | `void` | Conversation lue jusqu'à `up_to` (dernier message reçu par l'app ; null : jusqu'au dernier). La marque ne recule jamais. |
| `report_chat(reason text, student uuid default null)` | `bigint` | Id de la ligne de `public.reports`. Voir « Signalement ». |

### App
- **Entrées** : cellule « Messages » (aperçu du dernier message sur deux lignes au plus, coupé par « … » comme dans Messages d'iOS, voulu : le message entier est dans la conversation ; nombre de non-lus) dans Mon coach (élève) et sur la fiche d'un élève (coach) ; pastille bleue 💬 N par élève dans Mes élèves ; les non-lus s'ajoutent aux pastilles « Mon coach » / « Mes élèves » et au badge de l'onglet Social ou Coach (gardés sur l'appareil, `mdlf_chat`, pour un badge juste hors ligne).
- **Conversation** (`coach-chat:@coach` ou `coach-chat:<id de l'élève>`) : bulles façon Messages (les miennes à droite à la teinte, celles de l'autre à gauche en gris), heure, séparateurs « Aujourd'hui », « Hier », date ; « Afficher les messages précédents » ; saisie collée au-dessus de la barre d'onglets ; menu ⋯ « Signaler » (annonce que les 50 derniers messages sont joints, puis que la copie est gardée même si le suivi s'arrête). Ouverte : marquée lue jusqu'au dernier message reçu ; relue toutes les 15 s et juste après chaque envoi (seulement les nouveaux, `after_id` = dernier message reçu du serveur, jamais mon propre envoi) ; pendant la frappe, seule la liste est redessinée. Lien rompu : « les messages ont été effacés ».
- **Serveur sans messagerie** (fonction absente, PostgREST `PGRST202`) : la cellule « Messages » n'apparaît pas.
- **privacy.html** : « Messages » dans Coach (FR et EN), avec la copie gardée 12 mois en cas de signalement.

### Boîte de réception du coach (17/11/2026, validée par Maxence)
Test de charge du 17/11 (300 élèves) : une seule liste de 35 000 px sans filtres, pastille de l'onglet bloquée à « 99+ », aucun envoi groupé, refus d'envoi qui disait « une heure » au lieu de 24 h. Sans 6e onglet (iOS rangerait le 6e dans « Plus »).
- **Onglet Coach** : segments **Élèves | Messages | Mes amis** (`SOCIAL_SEGS`).
- **Messages** : une ligne par conversation existante, comme Messages d'iOS (avatar ou photo, pseudo, heure `chatListTime`, dernier message sur une ligne, « Toi : » devant les miens) ; non-lues en tête avec leur nombre, puis la plus récente ; recherche par pseudo sur tous les élèves (aussi ceux sans conversation, pour en commencer une) ; 40 lignes, puis 40 de plus en défilant ; un toucher ouvre `coach-chat:<élève>`, le retour revient sur Messages. Nombre de non-lus sur le bouton du segment.
- **Pastille de l'onglet Coach** : messages non lus (plus ce que mon propre coach m'envoie, et les demandes du social). Les nouvelles séances des élèves n'y sont plus : elles sont dans le filtre Nouveautés. « 99+ » seulement sur cette pastille ; partout ailleurs, nombres exacts.
- **Mes élèves** au-delà de 20 élèves : filtres **Tous · À relancer · Nouveautés · Sans programme** avec compteurs exacts (`COACH_FILTERS`, `coachFilterCounts`) ; « Sans programme » : aucun programme envoyé par moi, un plan diète ne compte pas. 40 cartes, la suite en défilant.
- **Notification** : un message ouvre la conversation (segment Messages dessous) ; le résumé des séances (`student_digest`, docs/NOTIFICATIONS.md) ouvre Élèves filtré sur Nouveautés.
- **Cloche barrée** (`bell.slash`, grise, après le pseudo) : élève sans notification de mes messages (`coach_push_off`), dans Mes élèves, Messages et l'envoi à plusieurs.
- **Élève** : « Messages » juste sous « Mon coach », en tête de Social, avec ses non-lus (un toucher) ; « Mon coach » ne les compte plus une deuxième fois.
- **Envoi à plusieurs élèves** (Envoyer › « Envoyer à plusieurs élèves », route `coach-send-many:UID:PROG`) : cases à cocher et « Tous », l'élève d'origine coché d'office ; mêmes consignes que l'écran Envoyer, et pour chaque élève la charge prescrite lors de son dernier envoi de ce programme. Un `coach_send_programme` par élève, 4 à la fois. Limite du serveur : 30 + 2 par élève suivi sur 24 h glissantes ; plus d'élèves cochés que la limite : dit avant ; refus en cours : arrêt, « Envoyé à X sur Y », la vraie durée (« Réessaie dans 24 h », `send_rate`), les élèves restants restent cochés.

### Ordre de mise en production
Migration d'abord, puis la fonction Edge `report` (mode `{ report_id }`), puis l'OTA (une app à jour sur un serveur d'avant cache la cellule ; avec une fonction `report` d'avant, le signalement est enregistré mais l'alerte ne part pas : `notified_at` nul, requête de rattrapage). Retour arrière : `supabase/rollback/20261031510000_chat_coach_down.sql`, vérifié par `tests/sql/rollback_social_check.sh`.

## Badge carte pro (17/11/2026, migration `20261117090000_badge_carte_pro.sql`, ÉCRITE, PAS APPLIQUÉE)

Validé par Maxence le 17/11, en deux temps : d'abord un badge **déclaratif**, plus tard une vérification d'identité (FranceConnect, dossier dans `~/.local/share/mdlf/franceconnect/`).

- **Qui** : un coach validé (`user_profiles.coach_at`). Réglages › Coach › « Carte professionnelle » : déclarer, changer de numéro, retirer le badge. Prérempli avec le numéro de sa demande du rôle coach s'il a la bonne forme.
- **Libellé exact** : « Carte pro déclarée ». Jamais « vérifiée » ni « certifié » (test `tests/unit/coach-card.mjs`). La section du coach rappelle que le badge ne dit pas que la carte a été vérifiée.
- **Format** : celui des cartes du portail EAPS, `^[0-9]{2}[0-9AB][0-9]{2}ED[0-9]{4,5}$` (département sur 3 caractères dont 02A/02B et 971…, année sur 2 chiffres, `ED`, numéro d'ordre ; ex. `04912ED0123`). Espaces, points, tirets, barres ignorés ; minuscules acceptées. Format relevé sur des cartes publiées, pas sur un texte officiel qui le décrit (voir le README FranceConnect).
- **Qui voit quoi** : le numéro, le coach (`coach_card_state`) et l'administrateur (éditeur SQL) seulement ; `public.coach_cards` n'a aucun GRANT client. Tout compte connecté lit `coach_card_badge(coach)` = `{ shown, declared_at }`, `shown` faux si pas de déclaration, suspendue, retirée, coach sans rôle, ou blocage entre les deux comptes.
- **Où** : profil d'un autre (`social-profile`, sous le nom), Mon coach (élève), aperçu « Rejoindre » (`coach-join`), Mon profil du coach. Lu à l'arrivée sur ces écrans, gardé 5 min (`coachBadgeLoad`).
- **Signaler ce badge** (profil d'un coach, Mon coach) : `report_coach_card(coach, details)` écrit dans `public.reports` (`kind = 'profile'`, `target_ref = 'coach_card'`, `reason = 'autre'`, détails préfixés « Badge « Carte pro déclarée » signalé »), puis l'app demande l'alerte e-mail à la fonction Edge `report` (`{ report_id }`, inchangée) **dès le premier signalement**. **Le badge n'est suspendu qu'à partir de 2 signalements venant de 2 comptes différents** (décision de Maxence, 17/11), comptés depuis la déclaration ou la dernière revue (`private.coach_card_reporters`) ; au premier, rien ne change à l'écran. Un signalement par compte et par déclaration (rejoué : `null`, l'app dit « Tu as déjà signalé ce badge »). Limite commune : 10 signalements par 24 h (`rate_limited`).
- **Revue** (éditeur SQL) : `select * from private.coach_cards_review;` (badges suspendus, et badges signalés par un seul compte ; `reporters` = comptes différents depuis la déclaration ou la revue ; `fiche` = `https://recherche-educateur.sports.gouv.fr/CartePro/<numéro>`, la fiche officielle avec sa photo, à comparer à la photo de profil du coach) puis `select private.coach_card_restore('<uuid>', 'note');` (badge rendu, compteur remis à zéro : seuls les signalements d'après la revue comptent) ou `select private.coach_card_remove('<uuid>', 'motif');` (retiré : le coach voit le motif et ne peut plus redéclarer ; `delete from public.coach_cards where user_id = '<uuid>'` le lui permet de nouveau). Usurpation : suppression du compte (CGU, « Social et coach »).
- **Suspendu ou retiré** : le coach ne peut ni changer de numéro ni retirer le badge (`card_suspended`, `card_removed`), sinon il effacerait la suspension.
- **Plus tard** : `verified_at`, `verify_method = 'franceconnect'`, état `verified`. Aucune fonction ne les écrit ; l'app montre `verified` comme `declared`. Changer de numéro efface la vérification ; la revue d'un badge vérifié le rend vérifié.

| Fonction | Renvoie | Règles |
|---|---|---|
| `coach_card_state()` | `jsonb` | `{ status: none\|declared\|suspended\|removed\|verified, card_number, declared_at, suspended_at, removed_reason }`, le sien seulement. |
| `coach_card_declare(card_number text)` | `jsonb` (état) | `not_coach`, `invalid_card`, `card_suspended`, `card_removed`, `rate_limited` (5 par 24 h ; le même numéro ne compte pas et ne change pas la date). |
| `coach_card_withdraw()` | `jsonb` (état) | Efface la déclaration ; `card_suspended`, `card_removed`. |
| `coach_card_badge(coach uuid)` | `jsonb` | `{ shown, declared_at }`, jamais le numéro. |
| `report_coach_card(coach uuid, details text default null)` | `bigint` ou `null` | Id de la ligne de `public.reports` ; `not_found` (pas de badge, soi-même, bloqué, ex-coach), `rate_limited`. |

**Ordre de mise en production** : migration d'abord (la fonction `report` n'a pas à changer), puis l'OTA. Une app à jour sur un serveur d'avant cache la section (RPC absente) et ne montre aucun badge. Retour arrière : `supabase/rollback/20261117090000_badge_carte_pro_down.sql` (les signalements restent dans `public.reports`), vérifié par `tests/sql/rollback_nuit_check.sh`.

## Plan diète (05/11/2026, sans migration)
Le coach envoie un plan diète par le même canal que les programmes : `coach_send_programme(student, 'diet_<plan>', { kind: 'diet', v: 1, diet })`. Sans `name` au premier niveau, une app d'avant la nutrition l'écarte ; l'app actuelle le range dans `inbox.diets` et le retire des « Programmes envoyés ». Contrat complet : `docs/NUTRITION_V1.md`, « Coach : envoi sans migration ».

## Fonctions RPC (rôle `authenticated`)

| Fonction | Renvoie | Règles |
|---|---|---|
| `coach_state()` | `jsonb` | `{ is_coach, coach: p\|null, removed: [p], students: [p + { last_session_at, sessions_7d, new_sessions, last_session, sent }], invites: [{ code, expires_at }], badge, badge_coach, badge_student }`, `p = { user_id, username, avatar, since }`. `badge` (élève) = programmes non vus + commentaires non vus. |
| `coach_create_invite()` | `text` (code) | `not_coach` si pas coach. 5 codes actifs au plus (le plus ancien est remplacé). |
| `coach_revoke_invite(code text)` | `void` | |
| `coach_join(code text)` | `jsonb p` (le coach) | `invalid_code` (inconnu ou expiré), `already_coached` (a déjà un coach), `not_found` (son propre code), `team_full`. 10 essais par heure (`rate_limited`). Le code reste utilisable par d'autres élèves jusqu'à expiration. |
| `coach_preview(code text)` | `jsonb p` | Montre qui est le coach avant d'accepter ; mêmes erreurs que `coach_join`, sans rien créer. |
| `coach_leave()` | `void` | L'élève quitte son coach : lien, programmes envoyés non importés et commentaires supprimés côté serveur (les programmes déjà importés restent chez l'élève). |
| `coach_remove_student(student uuid)` | `void` | Même effet, à l'initiative du coach ; l'élève ne peut plus revenir avant `coach_allow_student`. |
| `coach_allow_student(student uuid)` | `void` | Lève l'interdiction de revenir posée par `coach_remove_student`. Silencieux si l'élève est inconnu. |
| `coach_student_sessions(student uuid, before_at bigint default null, before_id text default null)` | `table(id, done_at, s jsonb, note text)` | Coach de cet élève seulement, sinon `not_found`. 30 par page, triées par `(done_at, id)` décroissant. `note` = son commentaire. |
| `coach_mark_seen(student uuid)` | `void` | Coach de cet élève seulement, sinon `not_found`. Pose `coach_seen_at = now()` : `new_sessions` repart de zéro. |
| `coach_send_programme(student uuid, prog_id text, data jsonb)` | `void` | Coach de cet élève seulement. Remplace un envoi du même `prog_id` (mise à jour), `seen_at` remis à null. 30 envois par jour. |
| `coach_set_note(student uuid, session_id text, text text)` | `void` | Texte vide = supprime. `seen_at` remis à null. |
| `student_inbox()` | `jsonb` | Élève : `{ programmes: [{ id, data, sent_at, seen }], notes: [{ session_id, text, updated_at, seen }] }`. |
| `student_mark_seen(kind text, ref text)` | `void` | `kind` = `programme` ou `note`. |
| `coach_push_off()` | `jsonb` | Coach : `[uuid, …]`, identifiants de ses élèves liés qui ne recevraient pas ses messages en notification (aucun appareil inscrit, ou réglage « Messages » éteint), et rien d'autre (ni date, ni appareil, ni autre réglage) ; pas coach : `[]` ; sans compte : `not_signed_in` ; 600 lectures par heure (`rate_limited`). Migration `20261117050000_messages_coach.sql` (17/11/2026) ; l'app montre une cloche barrée à côté de ces élèves (Élèves, Messages). Serveur d'avant (`PGRST202`) : aucune cloche. |

## Précisions du serveur (migration 20261027100000_coach.sql, 27/10)
Points que le tableau ne disait pas, tranchés côté serveur ; l'app doit les connaître :
- **Pseudo obligatoire pour être élève** : `coach_preview` et `coach_join` lèvent `username_required` si l'appelant n'a pas de pseudo (comme `social_enable`), avant même de regarder le code. Sinon le coach verrait plusieurs élèves sans nom. L'app propose alors de choisir un pseudo.
- **Saisie du code** : majuscules, espaces et tirets ignorés (`abcd-efgh` = `ABCDEFGH`). Un code dont le coach n'a plus le rôle répond `invalid_code`.
- **`coach_join` rejoué** (coupure réseau) vers le coach qu'on a déjà : renvoie le coach, sans erreur. `already_coached` seulement pour un autre coach. Même chose pour `coach_preview`.
- **`coach_preview`** renvoie `since: null` (aucun lien encore) ; `coach_join`, la date du lien.
- **Débit de `coach_preview` + `coach_join`** : 10 par heure à eux deux (aperçu puis acceptation = 2). Seuls les appels réussis comptent : Postgres annule l'écriture du compteur quand la fonction lève une erreur. La protection contre la devinette est la taille du code (32^8 combinaisons).
- **`coach_create_invite`** : en plus de 5 codes actifs, 20 créations par 24 h (`rate_limited`).
- **`coach_send_programme`** : `prog_id` = 1 à 64 caractères `[A-Za-z0-9_-]` et `data` = objet JSON, sinon `invalid_programme` ; plus de 200 Ko (texte JSON) : `too_long`.
- **`coach_set_note`** : texte rogné des espaces ; séance inexistante ou supprimée : `not_found`.
- **`coach_student_sessions`** : séances non supprimées et datées, au plus 24 h dans le futur (comme le fil Amis). `s` = liste blanche `private.session_public` + `id`, `notes` (texte, 2000 caractères au plus) et `hidden` (`true` ou absent).
- **`coach_state().students[]`** : `{ user_id, username, avatar, since, last_session_at, sessions_7d, new_sessions, last_session, sent }`. `sent` = `[{ id, sent_at, seen }]`, les programmes que je lui ai envoyés, du plus récent au plus ancien ; `seen` = l'élève l'a ouvert ou ajouté (`student_mark_seen`), remis à `false` à chaque nouvel envoi du même `id`. Coach seulement : un élève ou un autre coach n'en voit rien. `last_session` = `null` sans séance ; `label` et `programme` peuvent valoir `null`. `badge_student` = programmes et commentaires non vus de mon coach ; `badge_coach` = somme des `new_sessions` de mes élèves ; `badge` = leur somme (gardé pour la compatibilité). Un compte à la fois coach et élève a les deux, séparés.
- **`new_sessions`** : séances dont la date (`done_at`) est postérieure à `coach_seen_at`, ou à la date du lien tant que le coach n'a rien ouvert (un nouvel élève n'arrive pas avec tout son historique en « nouveau »). Une séance faite hors ligne puis synchronisée plus tard, mais datée d'avant la dernière ouverture, ne compte pas.
- **`coach_mark_seen(student)`** : `not_found` si ce n'est pas mon élève ou si je ne suis plus coach.
- **Rôle retiré par l'administrateur** : le coach reçoit `not_coach` (inviter, envoyer, commenter) ou `not_found` (séances, vu) ; `students` et `invites` sont vides ; ses élèves voient encore le lien (pour le quitter) et leur boîte. `coach_remove_student` marche toujours.
- **Élève retiré** (`coach_remove_student`) : il ne peut plus revenir, avec aucun code de ce coach (même un code créé après) ; `coach_preview` et `coach_join` lui répondent `invalid_code`, comme pour un code faux. `coach_state().removed` = `[p]` (coach seulement, `since` = date du retrait) pour proposer « Autoriser à revenir » : `coach_allow_student(student uuid)` lève l'interdiction (silencieux si l'élève est inconnu ou pas retiré) ; l'élève doit ensuite rejoindre avec un code valable. Quitter de soi-même (`coach_leave`) n'interdit rien.
- **Silencieux** (aucune erreur) : `coach_revoke_invite` d'un code inconnu ou d'un autre, `coach_remove_student` d'un non-élève, `student_mark_seen` d'une référence ou d'un `kind` inconnus, `coach_leave` sans coach.
- **Tri de `student_inbox`** : programmes par `sent_at` décroissant, commentaires par `updated_at` décroissant ; commentaires des séances supprimées exclus.

## Programme envoyé (`data`)
Format de js/data/prog-share.js étendu, validé par l'app à la réception :
`{ name, consigne?, sessions: [{ key, label, color, exercises: [{ name, sets, rest?, measure?, tempo?, repMax?, repMin?, repFixed?, load?, loads?, rpe?, rir?, pct?, intens?, intensOn?, ss?, grip?, consigne?, role? }] }] }`.
- Le même exercice peut revenir dans une séance (26/11/2026, js/data/blocks.js) : pré-fatigue au début, vraies séries à la fin. Chez l'élève, les blocs d'un même nom se reprennent dans l'ordre à chaque envoi (même `id`, même rang) ; un bloc de plus rejoint le suivi du premier (un seul historique, mêmes records). `role` : `'prefat'` (Pré-fatigue) ou `'warmup'` (Échauffement), absent = Normal ; ses séries sont marquées échauffement (hors records, volume, séries par muscle). Une appli d'avant voit deux fois l'exercice et ignore `role`.
- Charge prescrite (16/11/2026) : `load` (kg pour toutes les séries) et `loads` (série par série), voir « Charge prescrite » plus bas.
- Effort visé (04/12/2026, vague B coach) : `rpe` (6 à 10 par demi-point) OU `rir` (0 à 5, entier), et `pct` (% du 1RM, entier de 30 à 100), voir « Effort visé » plus bas.
- Reps : fourchette `repMin` à `repMax` (« 8 à 12 »), toujours écrite en entier à l'envoi depuis le 26/11/2026 (`sentRangesExplicit`, app et appli web : un bas non réglé part comme le bas appliqué, 4 sous le haut ; avant, seul le haut partait), ou reps fixes `repFixed: true` avec le nombre dans `repMax` (« 4 × 12 », jamais avec `repMin`). Une appli d'avant `repFixed` ignore le champ et lit le seul haut : même hausse de charge quand toutes les séries l'atteignent ; seul l'objectif après la hausse diffère (4 sous le haut au lieu du même nombre).
- `consigne` (programme ou exercice) : texte du coach, 500 caractères au plus.
- À l'import, l'élève reçoit un programme perso (`userProgrammes`, id `u_c<8 premiers caractères alphanumériques de l'id du coach>_<prog_id>`, choix du 27/10 : deux coachs qui envoient le même `prog_id` ne s'écrasent jamais, et le coach reconnaît ses programmes ; un import plus ancien `u_c<prog_id>` du même coach garde sa place), marqué `fromCoach: { coachId, name, sentAt, hash, keptAt? }`. Un nouvel envoi du même `prog_id` met à jour le programme importé (exercices et consignes), en gardant les `id` d'exercices dont le nom ne change pas dans la même séance, pour garder l'historique et les records.
- `order: [clés]` : ordre des séances de tout programme perso (pas seulement reçu), synchronisé dans le profil, parce que jsonb trie les clés d'un objet. Absent, l'ordre des clés de l'appareil fait foi (migration douce) ; une empreinte de profil d'avant ce champ compte comme « inchangé ici » à la synchro.
- `retired: true` sur une séance : séance retirée par le coach dans un nouvel envoi. Gardée pour l'historique (nom, couleur), jamais listée (accueil, programme, choix de séance).
- Consigne d'un programme intégré que le coach envoie : gardée dans `programmes[id].consigne` (les programmes intégrés n'ont pas d'entrée `userProgrammes`).
- L'élève peut l'utiliser comme n'importe quel programme ; s'il le modifie, un nouvel envoi lui demande avant d'écraser.

## Charge prescrite (16/11/2026)
Demande de Maxence : « le coach peut prescrire les charges si besoin et les reps ». Depuis yn-v1, l'app ne monte plus
seule la charge d'un programme reçu d'un coach (ni pastille ↑, ni + 2,5 kg, ni reps au-delà du haut de la fourchette) :
c'est le coach qui décide, et il peut désormais le dire. Logique : js/data/coach-presc.js ; écran : js/features/coach-presc-ui.js.

**Format** (exercice du programme envoyé, puis du programme importé) : deux champs facultatifs.
- `load` : kg, nombre de 0 à 500 (au gramme), pour toutes les séries de travail ;
- `loads` : `[kg | null]`, série de travail par série de travail (`null` = `load`), autant que de séries au plus.
  Utile pour un top set plus lourd et des back-off plus légers (`intens: 'topback'`).
- Les reps restent `repMin` / `repMax` / `repFixed` (fourchette ou reps fixes). Le coach peut les changer pour cet élève
  dans le même écran : elles remplacent celles du programme dans l'envoi seulement.
- Pas de pourcentage de 1RM en V1 : il demanderait le 1RM de l'élève, que le coach ne connaît pas toujours et que l'app
  estime (jamais un record) ; une charge en kg dit la même chose sans ambiguïté.
- **Rétrocompatibilité** : une app d'avant ce champ ne garde que les champs qu'elle connaît (`cleanSentProgramme`) : elle
  reçoit le programme sans charge, sans erreur. L'app actuelle borne les valeurs (hors bornes : écartées) et
  `sanitizeData` les revalide au chargement. Le serveur ne valide pas le contenu du programme (objet JSON, 200 Ko).

**Coach** (écran Envoyer, `coach-send:UID:PROG`) : sous chaque exercice en répétitions, « Prescrire une charge » (ou
« Charge : 60 kg × 8 · Modifier ») ouvre `coach-presc:UID:PROG:CAT:EXID` :
- Reps : Fourchette ou Fixe, reprises du programme ;
- Charge : « Toutes les séries », puis « Série par série » (vide = la charge de toutes les séries ; séries nommées Top
  set / Back-off si le programme le prescrit) ; clavier numérique, de 0 à 500 kg par demi-kilo (0 à 1 102 lb par
  demi-livre), refus signalé sur le champ ;
- « Reprendre sa dernière fois » : les charges de la dernière séance de l'élève sur cet exercice, quand ses séances sont
  chargées (fiche de l'élève ouverte avant).
- Rien n'est écrit dans le programme du coach : la prescription est propre à l'élève, gardée sur l'appareil du coach
  (`mdlf_coach_presc`, par élève et programme) et reprise au prochain envoi. D'une semaine sur l'autre : rouvrir
  Envoyer, changer la charge, renvoyer ; le renvoi du même `prog_id` met à jour le programme de l'élève (règle d'avant :
  il garde ses identifiants d'exercice, donc son historique et ses records).

**Élève** (séance d'un programme reçu) :
- Cases pré-remplies avec la charge prescrite. Reps : reps fixes → ce nombre ; fourchette → si la charge est celle de la
  dernière fois, ses reps d'alors ramenées dans la fourchette (il continue sa double progression) ; sinon le bas de la
  fourchette (même règle qu'après une hausse de charge, `goalRepsAfterBump`).
- Sous le nom : « Coach : 60 kg × 8 » (« Coach : 100 kg puis 90 kg × 3–5 » série par série), lu « Prescrit par ton
  coach : 60 kilos, 8 reps » ; la même chose sur l'accueil. « Avant » garde la dernière fois.
- Il note ce qu'il fait vraiment : rien ne l'en empêche. Une charge changée passe à la série suivante seulement si elle
  avait la même prescription (jamais d'un top set à un back-off).
- Sans charge prescrite, programme du coach : les reps pré-remplies restent dans sa fourchette (plafonnées au haut,
  relevées au bas), comme l'objectif affiché (panel du 16/11 : « 3–5 reps », « Objectif 72,5 kg × 5 » au-dessus de cases
  à 8, 8, 8, 7).

**Séance enregistrée** : `presc: { kg: [kg | null, une valeur par série enregistrée, null pour l'échauffement], lo, hi }`
sur l'exercice ; série en cours : `pk` (kg prescrits). Le coach le reçoit par `private.session_for_coach`
(migration `20261116010000_charge_prescrite.sql` : tableau `presc` au premier niveau, aligné sur `exercises`, coach
seulement, jamais les amis) et lit sous l'exercice : « Prescrit 60 kg × 8 · série 1 à 62,5 kg » ou « · fait comme
prévu ». Sans la migration, l'écart ne lui parvient pas ; rien d'autre ne change.

## Effort visé (04/12/2026, vague B coach, n° 7 de l'audit « coach pressé »)

Trois champs facultatifs d'un exercice, nettoyés par `prescEffortFields` (js/data/coach-presc.js) partout où passe un
programme (`cleanSentProgramme`, `programmeToSent`, `sanitizeData`, `importCoachProgramme`) : `rpe` (6 à 10, demi-points)
**ou** `rir` (0 à 5) — une seule cible d'effort, le RPE l'emporte si les deux arrivent — et `pct` (% du 1RM, 30 à 100).
- **Coach, app** : écran « Charge et reps » (Envoyer › Prescrire), groupe « Effort visé » : Aucun / RPE / RIR, sa valeur,
  et « % du 1RM ». Rangé dans la prescription de l'élève (`cleanCoachPresc`, `applyCoachPresc`) : il remplace l'effort du
  programme ; « Aucun » alors que le programme en porte un l'enlève pour cet élève (`effort: 'none'`). L'écran Envoyer
  et l'aperçu de l'élève le lisent (« RPE 8 », « 2 RIR », « 75 % 1RM », `coachExPlanParts`).
- **Coach, site** : Réglages de l'exercice › « Effort visé » (Aucun, RPE proposé à 8, RIR proposé à 2) et « % 1RM »
  (`deskPgPatch` : `effortMode`, `effortVal`, `pct`) ; étiquettes sur la ligne de l'exercice.
- **Élève, séance** : sous le nom (`exEffortHtml`), en gris : « RPE 8 · 75 % 1RM ≈ 82,5 kg », la charge calculée sur son
  1RM estimé de l'exercice (`est1RM`, arrondi au cran `loadStepKg`) quand aucune charge n'est prescrite en kg. Proposée
  seulement : les cases gardent « Avant » ou la charge prescrite. Rien une fois l'exercice fini.
- **Import** : RPE seul, RIR seul et % du max dans ces bornes vont dans les champs (`planEffort`, js/data/plan-parser.js) ;
  RPE et RIR ensemble, ou une valeur hors bornes, restent écrits dans la consigne.
- **Rétrocompatibilité** : une app d'avant écarte les trois champs (son `cleanSentProgramme` ne les connaît pas). Aucune
  migration serveur : le programme voyage dans `coach_programmes.data` (200 Ko, validé par l'app). Nouveau dans l'app :
  `coach.effort-vise` de features.json (build).

## App
- **Réglages › Coach** (tout le monde) : « Rejoindre un coach » (saisie du code, puis aperçu du coach et de ce qu'il verra, puis « Accepter ») ; si suivi : le coach, « Quitter mon coach ».
- **Onglet Social** (06/11/2026, docs/SOCIAL_V2.md) : « Mon coach » en tête (élève), avec le badge ; « Rejoindre un coach » en bas pour qui n'a pas de coach. Compte coach : l'onglet s'appelle « Coach » et s'ouvre sur le segment Élèves (Mes élèves), le segment Social garde ses amis. Utilisable sans avoir activé le social pour cette partie.
- **Coach › Mes élèves** : liste (dernière séance, séances sur 7 jours), « Inviter un élève » (code + partage du texte d'invitation avec la feuille de partage), codes actifs ; un élève → ses séances (détail comme Historique, notes comprises) avec « Commenter », « Envoyer un programme » (choisir un de mes programmes, ajouter des consignes au programme et par exercice), « Retirer l'élève ».
- **Élève** : programme reçu → carte « Nouveau programme de <coach> » (Mon coach et accueil) avec « Ajouter à mes programmes » ; consignes visibles dans Programme › Séance, dans la séance (sous le nom de l'exercice, repliable) ; commentaire du coach dans Historique › Séance.
- **Badge** : sur l'onglet Social (ou Coach) = badge social + badge coach.
- Hors ligne : messages clairs, rien de perdu.

## Retours de Sophie (coach, 26/11/2026)
Parcours réel d'une coach peu à l'aise avec la technique, sur iPhone SE, puis 16 juges sur captures :
- **Programme pour un élève** : Fiche › « Envoyer un programme » propose d'abord « Créer un programme pour <élève> » (nom,
  point de départ), puis ses programmes. Le programme créé n'est **jamais activé** : il s'ouvre dans sa page (route
  `programmes:<id>`, `progFocusId` de js/data/accessors.js) où ses séances et exercices se règlent, avec « Envoyer à
  <élève> » en bas. Dans l'onglet Programme, « Créer un programme » demande à un coach « Pour moi » ou « Pour un élève ».
  Un programme envoyé se rouvre sans l'utiliser : fiche du programme › « Modifier sans l'utiliser ». Séance, widget,
  montre, Siri et délais de récupération lisent toujours le programme actif (`onActiveProgramme`).
- **Deux gestes, deux mots** : page d'un programme, compte coach : « Envoyer à un élève » (avion en papier : choix de
  l'élève, puis l'écran Envoyer) et « Partager une copie » (feuille de partage ; refusée par le navigateur : copié, avec
  un toast). Sans compte coach : « Partager ce programme ».
- **Fiche d'un élève** : « Charges par exercice » (js/data/coach-ex-progress.js : la série de travail la plus lourde de
  chaque séance, 12 semaines) ; « Envoyer un bilan » (js/data/coach-checkin-send.js : un de mes modèles, sinon un modèle
  fourni enregistré à la volée, puis `coach_checkin_send_now` ; docs/BILANS.md), dernière demande et son état dessous.
  Serveur sans les bilans : rien n'apparaît.
- **Chiffres** : « N records en 7 jours » compte tous les records des séances (plus un par exercice), comme les cartes ;
  la carte de tête prend le volume de la page de la séance (`sessionReview`) ; le résumé de Mes élèves attend la
  première lecture de la progression ; « séances à voir » ne compte plus les messages (ils sont sur « Messages », et
  « Mes amis » montre sa part de la pastille de l'onglet).
- **Inviter** : un toucher crée le code ET ouvre le partage ; un code de 7 jours encore bon au moins 24 h est repartagé
  au lieu d'en créer un autre (`coachReusableInvite`).
- **Charge prescrite** : bas de la fourchette écrit en vrai chiffre (plus un texte d'exemple gris) ; « Lourde » et
  « Allégée » au lieu de « Top set » et « Back-off » (TECHS, js/data/intensif.js).

## Fiche profil (vague B, 04/12/2026)

Fiche de l'élève tenue par son coach : objectifs, niveau, jours disponibles et durée d'une séance, matériel, blessures et
douleurs, allergies, plus des **notes privées** que l'élève ne voit jamais. Serveur :
`supabase/migrations/20261206010000_fiche_eleve.sql` (table `coach_student_profiles`, clé vers le lien : effacée en
quittant le coach, en étant retiré ou avec un des comptes). Forme des données : `cleanCoachProfile` de
`js/data/coach-profile.js`, la seule acceptée (`invalid_profile` sinon) ; 120 enregistrements par heure.

- App, coach : cellule « Profil » de la fiche d'un élève (résumé « Intermédiaire · 3 j/sem · 60 min · Salle »), feuille
  d'édition (puces d'un toucher, textes, notes avec cadenas), « Enregistrer ».
- App, élève : « Ma fiche » dans Mon coach, en lecture seule, sans les notes ; rien si la fiche est vide.
- Bilan « Accueil » : modèle créé une fois par coach (`coach_welcome`, appelé à l'ouverture de Mes élèves et au démarrage
  du site), envoyé d'office à chaque nouvel élève ; ses réponses (questions `qprof…`) remplissent les champs vides de la
  fiche, jamais ce que le coach a écrit (`coachProfileFromWelcome`, mêmes règles que `private.profile_fill`).
- Serveur sans la migration (PGRST202) : rien ne s'affiche dans l'app, le site dit que la fiche arrive bientôt.
- Tests : `tests/unit/coach-profile.mjs`, `tests/test_coach_profil.py` (app), `tests/test_coach_web_profil.py` (site),
  faux serveur `tests/fake_profile.py`.
