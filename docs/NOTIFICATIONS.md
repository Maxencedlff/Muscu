# Notifications push

Contrat des notifications push de l'app iPhone (APNs). Ordre de mise en service : `docs/BUILD.md`.

## Ce que la personne reçoit

| Réglage (Réglages › Social et coach › Notifications) | Déclencheur côté serveur | Texte | Toucher |
|---|---|---|---|
| Réactions | ligne ajoutée dans `bravos` (première réaction d'une personne à une séance à moi) | « Nouvelle réaction » · « max.dlf a réagi ❤️ à ta séance Push » (emoji de sa réaction et nom de MA séance, 40 caractères, relus à l'envoi ; sans nom : « …à ta séance » ; réaction retirée entre-temps ou push_claim d'avant le 17/11 : « max.dlf a aimé ta séance ») | Historique › la séance (Historique si elle n'est pas sur l'iPhone) |
| Demandes d'abonnement | ligne `follows` en `pending` (jamais `ghost`) | « Nouvelle demande » · « max.dlf veut suivre tes séances » | Onglet Social (segment Social pour un coach) |
| Commentaires | ligne ajoutée dans `session_comments` par un autre sur une séance à moi | « Nouveau commentaire » · « max.dlf a commenté ta séance » | Historique › la séance (Historique si elle n'est pas sur l'iPhone) |
| Mon coach | `coach_notes` ajouté ou texte changé ; `coach_programmes` ajouté ou contenu changé | « Commentaire du coach » · « kevin a commenté ta séance » ; « Nouveau programme » · « kevin t'a envoyé un programme » (plan de nutrition : « Plan de nutrition ») | Historique › la séance ; Social › Mon coach |
| Messages | ligne ajoutée dans `coach_messages` par l'autre personne (mon coach, ou un de mes élèves) | « Nouveau message » · « kevin t'a envoyé un message » | Social (ou Coach) › la conversation (avec mon coach, ou avec cet élève), même app fermée |
| Séances de mes élèves (coachs seulement) | séance datée qui arrive dans `sessions` (insert avec `done_at`, ou `done_at` qui passe de null à une date) d'un élève lié, coach encore coach, séance de moins de 24 h et pas d'avant le lien | « Séance terminée » · « lea a terminé Push · 52 min » (nom et durée seulement, jamais une charge ni un exercice) | Coach › la fiche de l'élève › la séance |
| Séances de mes élèves, résumé (coachs seulement, même réglage) | au-delà de 3 séances notifiées dans l'heure, les suivantes s'ajoutent à un résumé (`20261117050000_messages_coach.sql`) | « Séances terminées » · « 12 élèves ont terminé leur séance » (un nombre, jamais un pseudo) | Coach › Élèves, filtre « Nouveautés » |
| Mon coach (bilan demandé, `checkin`) | demande de bilan créée pour moi : envoi « À la demande » du coach (`coach_checkin_send_now`) ou envoi planifié (`private.checkin_tick`, pg_cron toutes les 15 min) (`20261125010000_bilans_coach.sql`, docs/BILANS.md) | « Bilan à remplir » · « kevin t'a demandé ton bilan » (jamais le nom du bilan ni ses questions) | l'écran du bilan (`ref` = id de la demande) |
| Mon coach (rappel, `checkin_reminder`) | rappel du planning (`remind_after_h` heures après l'envoi), demande toujours ouverte | « Rappel : ton bilan » · « kevin attend ton bilan » | l'écran du bilan |
| Messages (visio planifiée : `visio_proposed`, `visio_accepted`, `visio_declined`, `visio_cancelled`) | visio planifiée proposée par le coach (à l'élève), acceptée ou refusée par l'élève (au coach), annulée par l'un (à l'autre) (`20261207030000_visio_notifications.sql`, PRÉPARÉE, PAS APPLIQUÉE ; relue à l'envoi : participants, lien valable, visio toujours dans cet état) | « Visio proposée » · « kevin te propose une visio » ; « Visio acceptée » · « lea a accepté ta visio » ; « Visio refusée » · « lea a refusé ta visio » ; « Visio annulée » · « kevin a annulé la visio » (pseudo seul, jamais le jour ni l'heure) | la conversation, comme un message (ref `@coach` pour l'élève, id de l'élève pour le coach) ; reçue ou au retour de l'app, la liste des visios est relue et les rappels locaux reprogrammés |

- **Rien sans accord** : les six réglages sont éteints par défaut (pas de ligne `push_prefs` = tout
  éteint). La fenêtre d'autorisation d'iOS ne s'ouvre qu'au toucher d'un interrupteur ou d'« Activer »
  dans la demande en contexte (ci-dessous) ; le jeton de l'iPhone n'est inscrit qu'à ce moment-là.
- **Demande en contexte** (`pushAskInContext`, js/features/push-ui.js ; règles `pushAskDecision`,
  js/data/push.js) : feuille d'iOS « Être prévenu quand ton coach t'écrit ? » (élève) ou « …quand un élève
  t'écrit ? » (coach), « Activer » / « Plus tard ». Moments : lien avec un coach accepté (après « C'est
  fait ! »), Mes élèves avec au moins un élève, ouverture d'une conversation. Jamais au premier lancement
  (celui des questions de départ : pas de séance, `onboarded` faux au chargement). « Activer » : fenêtre
  d'iOS, jeton, puis `push_set_prefs` avec `messages` et `coach` à vrai, plus `comments` pour l'élève et
  `student_sessions` pour le coach, le reste à `null` (inchangé). « Plus tard » : pas avant 7 jours, 2 fois au plus. Plus demandé une fois
  activé, refusé dans iOS ou déjà allumé ici. Mémoire sur l'iPhone : `mdlf_push_ask` `{ n, at, done }`.
- **Rappel à l'ouverture** (`pushRemindAtLaunch`, js/features/push-ui.js ; règles `pushRemindDecision`,
  js/data/push.js) : pour qui a un compte et ne reçoit rien (iOS pas d'accord, ou d'accord mais aucun type
  allumé ; jamais `unavailable`), feuille « Notifications désactivées » avec une phrase selon le rôle : coach
  « Tu ne reçois pas les messages de tes élèves. », élève d'un coach « …les messages et les programmes de ton
  coach. », social activé sans coach « …les bravos et les commentaires sur tes séances. » (ni coach, ni coach à
  soi, ni social : rien n'arriverait, pas de rappel). « Activer » : `prompt` ou `granted` → `pushEnableFor` (types
  de la demande en contexte, `reactions` et `comments` pour le social seul) ; `denied` → `openSettings` (présent
  dans toute build qui a le module), le chemin « Réglages › MDLF Training › Notifications » est dans la phrase,
  et au retour dans l'app, autorisées : les types allumés. Une fois par lancement, après les données du compte
  et Bienvenue / les questions de départ ; jamais au premier lancement, pendant une séance, avec une autre
  feuille ou un écran plein ouvert. Première fois : l'ouverture qui suit la mise à jour ; puis pas avant 7 jours,
  3 fois au plus (compté dès qu'il est montré). Une demande à la fois : pas de rappel dans les 7 jours qui suivent
  la demande en contexte, et inversement. Mémoire : `mdlf_push_remind` `{ n, at, done }`.
- **Refus d'iOS** : la conversation montre « Notifications désactivées · Réglages », qui ouvre les
  réglages de l'app dans l'app Réglages (`openSettings`, `UIApplication.openSettingsURLString`) ; s'il ne
  répond pas, Réglages › Notifications de l'app. L'autorisation est relue au retour au premier plan.
- **Écran verrouillé** : seul le pseudo de l'auteur apparaît, jamais le texte d'un commentaire, d'un
  message ni le nom d'un programme. La file ne garde d'ailleurs que l'id du commentaire ou du message.
  Exceptions, relues par `push_claim` à l'envoi : la séance d'un élève (nom et durée, au coach) et une
  réaction (son emoji, liste fermée, et le nom de ma propre séance ; décision de Maxence du 17/11).
- **Pas de doublon** : la même notification (destinataire, type, auteur, objet) n'est pas recréée pendant
  24 h (bravo retiré puis remis, commentaire retouché).
- **Anti-rafale (commentaires, messages)** : une salve d'un même auteur sonne une fois. Pas de nouvelle
  notification (destinataire, type, auteur) s'il y en a une de moins de 15 minutes ; pour un message,
  sauf si ce message a été lu depuis (lu entre-temps, le suivant sonne ; un message effacé, lien rompu
  puis renoué, compte quand même). Un commentaire
  supprimé ou masqué compte quand même (« publier, supprimer, republier » ne sonne qu'une fois). 15 min : regroupe
  une salve (un chat s'écrit en quelques messages en quelques minutes), plafonne à 4 notifications par
  heure et par auteur alors que 60 messages et 30 commentaires par heure sont permis, et rappelle un oubli
  au bout d'un quart d'heure. Plusieurs séances commentées d'affilée par la même personne : une seule
  notification (la première séance).
- **Blocage** : aucune notification entre deux comptes bloqués, y compris si le blocage est posé entre la
  mise en file et l'envoi (le chat lui-même ne regarde pas les blocages ; ses notifications si). Une
  demande fantôme ne notifie jamais (elle ne doit rien révéler).
- **Modération, relue aussi à l'envoi** (`private.push_valid`) : commentaire supprimé, masqué (3
  signalements), signalé par moi, ou dont l'auteur ne voit plus la séance (désabonné, social coupé, séance
  masquée) : rien. Message : lien coach ↔ élève rompu, rôle de coach retiré, conversation que j'ai
  signalée, ou déjà lu (conversation ouverte dans l'app) : rien.
- **Séances des élèves** (`20261116020000_notifications_seances_eleves.sql`) : réglage à part
  `student_sessions`, pas la colonne `coach` (elle veut dire « mon coach m'écrit », des comptes l'ont déjà
  allumée, et un coach qui a un coach doit pouvoir garder l'un sans l'autre). Une notification par élève et
  par heure au plus, et jamais deux fois la même séance en 24 h. Séances masquées aux abonnés comprises :
  le coach les voit déjà (`coach_student_sessions`). `ref` rendu : `<id de l'élève>/<id de la séance>`
  (l'id de l'élève seul au-delà de 64 caractères) ; nom (40 caractères) et durée en minutes relus par
  `push_claim`, séance supprimée ou lien rompu entre-temps : rien.
- **Résumé des séances** (`20261117050000_messages_coach.sql`, test de charge du 17/11 : un coach de 300
  élèves recevait jusqu'à 300 notifications par heure) : au plus 3 notifications « Séance terminée » par
  heure glissante et par coach, tous élèves confondus. Au-delà, l'élève est ajouté à un résumé
  (`student_digest`, une ligne en attente par coach, élèves distincts dans `push_outbox.actors`). Le résumé
  part 15 minutes après sa création, jamais dans l'heure qui suit le précédent : 3 notifications et un résumé
  par heure au plus. `push_claim` relit le nombre (`count` : élèves encore liés et non bloqués ; 0 : rien),
  `ref` vide, sans pseudo. Réglage `student_sessions` éteint : résumé en attente vidé.
- **Bilans** (`20261125010000_bilans_coach.sql`, docs/BILANS.md) : réglage « Mon coach » (`push_prefs.coach`),
  une notification par demande et un rappel au plus par demande (`reminded_at`). Relu à l'envoi
  (`private.push_valid`) : demande encore ouverte (ni répondue ni fermée par la période suivante), envoyée par ce
  coach à cet élève, toujours liés, coach encore coach, sans blocage ; sinon rien. Aucun mot accordé au coach :
  pas de forme demandée (`FORM_KINDS`).
- **Séance en cours** : le toucher d'une notification n'arrache jamais de l'écran de la séance.
- Les rappels de fin de repos restent des notifications locales (`LocalNotifications`), sans serveur.

## Données sur le serveur (`20261031900000_notifications_push.sql`, `20261031910000_notifications_messages.sql`, `20261116020000_notifications_seances_eleves.sql`, `20261117050000_messages_coach.sql`)

| Table | Contenu | Accès |
|---|---|---|
| `public.push_devices` | jeton APNs (hexadécimal, 64 à 200 caractères), compte, environnement (`production` / `sandbox`), dates | RPC seulement |
| `public.push_prefs` | six booléens par compte (`reactions`, `follows`, `coach`, `comments`, `messages`, `student_sessions`) | RPC seulement |
| `private.push_outbox` | file : destinataire, type, auteur, objet (id de séance, de programme, de commentaire ou de message ; jamais un texte), état d'envoi ; résumé des séances : élèves regroupés (`actors`) | déclencheurs et RPC de l'envoi |
| `private.push_apns_auth` | une ligne : jeton du fournisseur APNs (JWT d'une heure, pas la clé .p8), son `iat`, l'identifiant de clé | RPC de l'envoi |
| `public.push_voip_devices`, `private.voip_outbox` | jetons VoIP (PushKit) des iPhones et file des push VoIP de la visio qui sonne app fermée : contrat dans docs/VISIO.md, section 5 ter (`20261203010000_visio_voip.sql`) ; envoyés par la même fonction `push-send` (passe VoIP) | RPC seulement |

RLS activée sans politique et aucun GRANT de table : tout passe par des fonctions `security definer`
(`search_path = ''`, `auth.uid()`).

| RPC | Rôle | Effet |
|---|---|---|
| `push_register(token, env)` | authenticated | inscrit ou rafraîchit le jeton de cet appareil pour mon compte ; un jeton d'un autre compte passe au mien ; 10 appareils au plus |
| `push_unregister(token)` | authenticated | retire ce jeton s'il est à moi |
| `push_release(token)` | authenticated | retire ce jeton s'il est à un AUTRE compte (laissé sur cet iPhone par une session finie hors de l'app) ; le mien n'est jamais touché |
| `push_prefs()` | authenticated | `{ reactions, follows, coach, comments, messages, student_sessions }` |
| `push_set_prefs(reactions, follows, coach, comments, messages, student_sessions)` | authenticated | `null` = inchangé ; un type éteint vide sa file en attente. Les versions à 3 et 5 arguments restent (apps d'avant) et ne touchent pas aux types suivants |
| `push_claim(max_rows)` | service_role | prend la file (une ligne par appareil, `wanted` relu avec la modération), réaction : `reaction` (sorte actuelle, absente si retirée) et `label` (nom de ma séance, absent sans nom ou supprimée), `ref` = écran à ouvrir (séance du commentaire ; conversation : `@coach` pour l'élève, id de l'élève pour le coach, sans dépendre du compte chargé dans l'app), ménage : file de plus de 7 jours, appareils muets depuis 60 jours ; résumé des séances : `{ kind: 'student_digest', ref: '', count }`, pris 15 min après sa création et pas dans l'heure du précédent |
| `coach_push_off()` | authenticated | coach : `[uuid, …]`, ses élèves liés qui ne recevraient pas ses messages en notification (aucun appareil, ou « Messages » éteint) ; rien d'autre ; pas coach : `[]` ; 600 lectures par heure (`rate_limited`) ; l'app montre une cloche barrée |
| `push_done(ids, dead_tokens)` | service_role | solde les notifications traitées, retire les jetons morts |
| `push_auth_get()` | service_role | jeton du fournisseur APNs gardé `{ token, iat, key_id }`, ou `null` |
| `push_auth_swap(expected, token, iat, key_id)` | service_role | le remplace seulement s'il porte encore `expected` (`null` : pas encore de ligne) ; rend la ligne gagnante |

Suppression d'un jeton : « tout éteint », déconnexion (`pushForgetDevice`, avant la fin de session),
suppression du compte (cascade), réponse 410 / `BadDeviceToken` d'APNs, 60 jours sans nouvelles.

`mdlf_push` (`{ userId, token }`) n'est vidé qu'après une réponse **sans erreur** de `push_unregister` (ou
`push_release`). Déconnexion ou « Supprimer toutes les données » hors ligne, erreur du serveur, délai de 3 s
dépassé, ou plus de session (`push_unregister` ne ferait rien : aucun appel) : le marqueur reste, et la
connexion suivante d'un AUTRE compte passe par `push_release` (ci-dessous). Sans ce marqueur, le compte B
connecté ensuite recevrait les notifications de A. Si A revient, rien à faire : le jeton est déjà le sien.

Session finie hors de l'app (jeton de rafraîchissement refusé ou révoqué : événement `SIGNED_OUT`) : plus
de session, donc aucune RPC possible à ce moment. `mdlf_push` garde `{ userId, token }` ; à la connexion
suivante d'un AUTRE compte sur cet iPhone, `pushOnAccount` appelle `push_release` AVANT de relire les
réglages et de réinscrire le jeton (l'ordre inverse retirerait le jeton du nouveau compte). Même chose si
cette connexion est annulée au choix de fusion : `pushForgetDevice` voit que la session (lue par
`sb.auth.getSession`) n'est pas le compte du jeton et appelle `push_release`. Hors ligne : `mdlf_push`
reste, nouvel essai au prochain lancement. Limite assumée : entre la fin de session et la connexion
suivante, l'iPhone (celui de ce compte) peut encore recevoir ses notifications, au plus 60 jours. Même
limite après une déconnexion hors ligne.

Réinstallation ou nouvel iPhone : les réglages restent sur le compte, mais iOS n'a rien accordé ici
(`permission` = `prompt`) et l'iPhone n'a pas de jeton. Réglages › Notifications montre alors les
interrupteurs éteints (vrai pour cet iPhone) et une ligne « Réactiver sur cet iPhone » (`pushReactivate` :
fenêtre d'iOS puis jeton) ; la cellule des Réglages dit « À réactiver » (`pushNeedsReactivate`).

Tests : `tests/sql/push_test.sql` (anon, autre compte, défauts, déclencheurs, blocage, fantôme, file,
reprise, suppression du compte, `push_release`) et `tests/sql/push_messages_test.sql` (commentaires et
messages : réglages, salve, lu, masqué, signalé, bloqué, lien rompu, écran à ouvrir) ; `tests/sql/push_seances_test.sql` (séances des élèves : réglage, déclencheurs, débit, ce qui ne sonne jamais, écran, nom et durée) ; `tests/sql/messages_coach_test.sql` (résumé : seuil, élèves distincts, regroupement, un par heure, bloqué, lien rompu, réglage ; `coach_push_off`) ; retours arrière :
`tests/sql/rollback_messages_coach_check.sh`, `tests/sql/rollback_push_seances_check.sh`, `tests/sql/rollback_push_messages_check.sh` (pg_dump identique), puis `tests/sql/rollback_push_check.sh`.

## Envoi (`supabase/functions/push-send/`)

- Appelée chaque minute par la base (pg_cron + pg_net, `docs/BUILD.md`) avec l'en-tête
  `x-push-secret` ; `verify_jwt = false` (aucun jeton de session).
- Règles pures dans `push-policy.js` (testées par `tests/unit/push.mjs`) : textes, requête APNs
  (HTTP/2, `apns-push-type: alert`, `apns-topic`, priorité 10, expiration 24 h), suite donnée à chaque
  réponse (envoyée, jeton mort, nouvel essai, abandon).
- Jeton du fournisseur ES256 (`providerTokenCache`) : Apple refuse plus d'un nouveau jeton toutes les 20 min
  (429 `TooManyProviderTokenUpdates`). Une seule signature partagée par les 10 envois simultanés (promesse
  gardée), et par les instances de la fonction (qui vivent peu) : ligne `private.push_apns_auth`, renouvelée
  après 40 min par échange conditionnel (`push_auth_swap`), si bien que deux instances qui renouvellent
  ensemble gardent la même. 403 `InvalidProviderToken` ou `ExpiredProviderToken` : ce jeton est écarté une
  fois ; autre 403, ou réponse tardive pour un jeton déjà remplacé : rien ne change. Base injoignable : signé
  et gardé en mémoire.
- Secrets (jamais dans le dépôt) : `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `PUSH_CRON_SECRET`,
  `APNS_TOPIC` facultatif. Un secret APNs absent : 503 sans toucher à la file.
- Nouvel essai : la ligne reste en file, reprise 5 minutes plus tard, 5 essais au plus, abandonnée après 24 h.

## App

| Fichier | Rôle |
|---|---|
| `ios/App/App/PushPlugin.swift` (`MdlfPush`) | autorisation (`permission`, `requestPermission`), jeton (`register`), `openSettings`, notifications reçues par le routeur de Capacitor (`willPresent` : bannière et relecture des badges ; `didReceive` : toucher gardé jusqu'à l'abonnement du web) |
| `ios/App/App/AppDelegate.swift` | relaie le jeton d'APNs par NotificationCenter (`.capacitorDidRegisterForRemoteNotifications`) |
| `ios/App/App/App.entitlements` | `aps-environment = production` |
| `js/platform/native.js` | `Native.push.*` (sans effet dans le navigateur et sur une build antérieure : `unavailable`) |
| `js/data/push.js` | réglages, jeton, déconnexion, écran du toucher (`pushTarget`), logique testée par `tests/unit/push.mjs`. Les types « Commentaires » et « Messages » ne sont montrés que si le serveur les renvoie (serveur d'avant : 3 interrupteurs, `push_set_prefs` à 3 arguments) |
| `js/features/push-ui.js` | Réglages › Notifications, cellule des Réglages, toucher d'une notification, demande en contexte, rappel à l'ouverture |

E2E : `tests/test_notifications.py` (faux module `MdlfPush` et fausses RPC dans `tests/fake_account.py` ; demande en contexte marquée répondue sauf `__fakeOpts.pushAsk`, rappel à l'ouverture marqué fini sauf `__fakeOpts.pushRemind`).
