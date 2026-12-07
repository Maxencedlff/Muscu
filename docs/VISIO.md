# Visio coach ↔ élève : contrat, conception, mise en production

> **ACTION OBLIGATOIRE DE MAXENCE, avant de soumettre à Apple une build avec la sonnerie app fermée (CallKit, section
> 5 ter)** : retirer la **Chine continentale** des pays de vente. App Store Connect › MDLF Training › **Tarifs et
> disponibilité** › Disponibilité des pays ou régions › décocher **Chine continentale** › Enregistrer. CallKit y est
> interdit (règle 5.0 d'Apple, demande du MIIT) : une app qui l'utilise et reste proposée en Chine est refusée.
> L'app coupe aussi CallKit d'elle-même dans le magasin chinois (`Storefront.countryCode == "CHN"`), ce qui ne dispense
> pas du retrait. Voir aussi docs/REVUE_APPLE.md, 6.10.

Décision de Maxence (01/12/2026, d'après l'étude `~/.local/share/mdlf/visio/etude.md`) : ses coachs veulent la visio.
On construit la **vraie visio dans l'app** : WebRTC en pair à pair, relais TURN de Cloudflare Realtime, signalisation
par Supabase Realtime, visios planifiées et appel immédiat, sur l'iPhone et sur coach.mdlf.app.

**État** : branche `visio`. Rien n'est appliqué ni déployé : migration `20261201010000_visio.sql` écrite et testée,
fonction Edge `visio-turn` écrite et testée, build iOS nécessaire.
Sonnerie app fermée (branche `visio-callkit`, section 5 ter) : migration `20261203010000_visio_voip.sql` et passe VoIP de
`push-send` écrites et testées, ni appliquées ni déployées ; build iOS nécessaire (PushKit, CallKit).

## 1. Conception en une page

```
 App (élève ou coach)                     Supabase (UE)                         Site du coach (ordinateur)
 ┌──────────────────┐   RPC visio_*      ┌────────────────────────┐   RPC     ┌──────────────────┐
 │ js/data/visio.js │ ─────────────────▶ │ public.visio_calls     │ ◀──────── │ desk/visio.js    │
 │                  │                    │ (métadonnées, 30 j)    │           │ (mêmes fichiers  │
 │ visio-rtc.js     │   canal privé      │ Realtime broadcast     │           │  js/data/ et     │
 │  (WebRTC)        │ ◀─ visio:<id> ───▶ │ (RLS realtime.messages)│ ◀───────▶ │  js/ui/)         │
 │                  │   « ça sonne »     │  rien n'est écrit      │           │                  │
 │                  │ ── visio-u:<uid> ▶ │                        │           │                  │
 │                  │                    │ Edge visio-turn ───────┼──▶ Cloudflare TURN (clé API)    │
 └────────┬─────────┘                    └────────────────────────┘           └────────┬─────────┘
          │            image et son : DTLS-SRTP, d'appareil à appareil                 │
          └─────────────── direct (STUN) ou par le relais TURN de Cloudflare ──────────┘
```

- **Pair à pair, toujours deux personnes** : un coach et SON élève lié. Pas de SFU : rien au milieu ne voit l'image.
- **Le serveur fait foi** : un message « ça sonne » ne fait que réveiller l'app, qui relit `visio_list()`. Le canal de
  l'appel n'est ouvert qu'aux deux participants d'un appel joignable (politiques RLS sur `realtime.messages`).
- **Rôles fixes dans la négociation** : le coach fait l'offre, l'élève répond (jamais deux offres croisées) ; l'élève
  demande une reprise (`restart`) quand la liaison tombe, le coach relance ICE (`iceRestart`).
- **Ça sonne app fermée** (branche `visio-callkit`, section 5 ter) : push VoIP (PushKit) et écran d'appel d'iOS
  (CallKit) sur l'iPhone de l'appelé. Sans cette build, ou sans la migration `20261203010000_visio_voip.sql`, l'appel
  immédiat sonne seulement si l'autre a l'app (au premier plan) ou le site ouvert ; sinon, on planifie.

## 2. Fichiers

| Fichier | Rôle |
|---|---|
| `supabase/migrations/20261201010000_visio.sql` | table `visio_calls`, RPC `visio_*`, `visio_turn_grant`, schéma `visio_rls`, politiques `visio_listen` / `visio_send` |
| `supabase/rollback/20261201010000_visio_down.sql` | retour arrière (vérifié par `tests/sql/visio_rollback_test.sh`) |
| `supabase/functions/visio-turn/` | identifiants TURN de 20 min (`index.ts`), règles pures (`visio-policy.js`) |
| `js/data/visio.js` | lignes du serveur, règles de temps, machine d'états de l'appel, RPC (`coachRpc` ou `{ rpc: deskRpc }`) |
| `js/data/visio-rtc.js` | l'appel WebRTC (`visioCallOpen`), canal Realtime, « ça sonne » |
| `js/ui/visio-view.js`, `css/visio.css` | écran d'appel et appel qui sonne, communs à l'app et au site |
| `js/ui/visio-sound.js` | sonnerie et retour d'appel, fabriqués dans le code (section 5 bis), communs à l'app et au site |
| `js/features/visio-ui.js` | app : cellules « Appel vidéo » et visios planifiées, appel qui sonne, arrière-plan, Signaler, Bloquer, rappels |
| `coach-web/js/desk/visio.js` | site : bouton de la fiche, visios planifiées, appel qui sonne |
| `ios/App/App/MainViewController.swift` | `MediaCaptureGate` : caméra et micro accordés à la seule page de l'app |
| `ios/App/App/Info.plist` | textes caméra et micro, `UIBackgroundModes` = `voip` (`audio` retiré le 07/12/2026, refus Apple 2.5.4) |
| `supabase/migrations/20261203010000_visio_voip.sql` | jetons VoIP (`push_voip_devices`), file des push VoIP (déclencheurs de `visio_calls`), `visio_voip_respond` (section 5 ter) |
| `supabase/rollback/20261203010000_visio_voip_down.sql` | retour arrière (vérifié par `tests/sql/visio_voip_rollback_test.sh`), avant celui de la visio |
| `supabase/functions/push-send/` | passe VoIP (`voipMessage`, `apnsVoipRequest`, `voipDoneArgs` dans `push-policy.js`) |
| `ios/App/App/VisioCallPlugin.swift` | `MdlfVisioCall` : PushKit, CallKit, secret d'appareil, Chine |
| `ios/App/App/Assets.xcassets/CallKitIcon.imageset` | icône de l'app en gabarit pour l'écran d'iOS |
| `js/data/visio-voip.js` | jeton VoIP inscrit ou retiré, événements de l'écran d'iOS nettoyés |

## 3. Serveur (migration `20261201010000_visio.sql`)

`public.visio_calls (id, student_id, coach_id, kind, state, by_coach, starts_at, duration_min, created_at, answered_at,
ended_at)`, clé étrangère `(student_id, coach_id)` → `coach_links` on delete cascade : un lien rompu (quitter, retirer,
blocage avec `20261127010000_blocage_coupe_coach.sql`, compte supprimé) efface ses appels. RLS activée, aucun GRANT
client. Lignes de plus de 30 jours purgées à chaque création et chaque nuit (pg_cron `purge-visio-30-jours`, 03:27 UTC). **Aucun média, aucun texte de signalisation en base.**

États calculés à la lecture (`private.visio_state`) : `ringing` plus vieux que 45 s → `missed` ; `live` de plus de 3 h →
`ended` ; `proposed` dont l'heure est passée → `expired` ; `accepted` 30 min après sa fin prévue → `past`.

Joignable (`private.visio_joinable`) : lien valable (élève lié, coach encore coach, aucun blocage dans un sens ou dans
l'autre, même sans 20261127010000) et appel qui sonne, en cours, ou visio acceptée dans sa fenêtre (10 min avant à 30 min
après la fin prévue).

| Fonction | Qui | Règles |
|---|---|---|
| `visio_list()` | les deux | `{ calls: [ligne] }` : appels qui sonnent ou en cours, visios à venir ou dans leur créneau, refus et annulations encore à venir. 1200 par heure. |
| `visio_call(student uuid default null)` | les deux | Appel immédiat : `student` = un de mes élèves (coach), null = mon coach. Termine un appel en cours entre nous deux, puis sonne. 30 par heure. |
| `visio_answer(call, accept)` | l'appelé | `ringing` → `live` ou `declined`. |
| `visio_join(call)` | les deux | Visio planifiée acceptée, dans sa fenêtre → `live`. |
| `visio_hangup(call)` | les deux | Appel immédiat → `ended` ; visio planifiée → redevient `accepted` (on peut la rejoindre de nouveau dans le créneau). |
| `visio_propose(student, starts_at, duration_min)` | coach | 5 min à 60 jours d'ici, 15 à 90 min, sans chevauchement avec SES autres visios (`overlap`), 10 à venir par élève (`too_many`), 30 propositions par 24 h. |
| `visio_respond(call, accept)` | élève | `proposed` encore à venir → `accepted` ou `declined`. |
| `visio_cancel(call)` | les deux | visio planifiée → `cancelled`. |
| `visio_turn_grant(p_user, p_call, p_cap_gb, p_real_gb)` | service_role | participant d'un appel joignable de moins de 90 min, 30 par heure, sous le plafond du mois (section 14). Appelée par `visio-turn` seulement. |

Ligne renvoyée : `{ id, kind, state, with, as_coach, mine, starts_at, duration_min, created_at, answered_at }`, vue de
l'appelant (`with` = l'autre). Erreurs : `not_found` (tout refus, blocage compris : rien n'est révélé), `invalid_slot`,
`overlap`, `too_many`, `rate_limited`. Serveur sans la migration : `PGRST202`, l'app et le site cachent tout.

**Canaux Realtime** (politiques sur `realtime.messages`, extension `broadcast` seulement, jamais presence ni
postgres_changes ; fonctions `visio_rls.can_listen` / `can_send`, `security definer`) :

| Sujet | Lire | Écrire |
|---|---|---|
| `visio:<id de l'appel>` | les deux participants, appel joignable | idem |
| `visio-u:<id du compte>` | ce compte seul | son coach, ou ses élèves liés (lien valable) |

Comme chez Supabase, les politiques lisent le sujet du canal (`realtime.topic()`), posé par le serveur Realtime à
l'abonnement. Realtime vérifie les droits **à l'abonnement** : un appel qui cesse d'être joignable pendant l'appel ferme
le canal au prochain abonnement (le média, lui, est déjà en pair à pair ; un blocage pendant l'appel raccroche côté app).

## 4. Fonction Edge `visio-turn`

`POST { call_id }` avec le jeton de session (`verify_jwt = false`, jeton relu par `auth.getUser`, 401 sinon). Ordre :
corps (400) → `visio_turn_grant` (404, 429) → Cloudflare `POST https://rtc.live.cloudflare.com/v1/turn/keys/<CLOUDFLARE_TURN_KEY_ID>/credentials/generate-ice-servers`
avec `Authorization: Bearer <CLOUDFLARE_TURN_API_TOKEN>` et `{ "ttl": 1200 }` (503 sans clé, 502 si Cloudflare échoue).
Réponse `{ iceServers, policy, ttl }`, `Cache-Control: no-store` : serveurs filtrés (seulement `stun:`, `turn:`, `turns:`
sur `stun.cloudflare.com` / `turn.cloudflare.com`, **sans le port 53** que les navigateurs bloquent), jamais la clé.
`policy` = `relay` si le secret `VISIO_RELAY_ONLY` vaut `1` (tout par le relais : aucune adresse IP échangée entre les
deux, coût plus élevé), sinon `all`. Sans identifiants (clé pas encore créée, panne), l'app se rabat sur STUN seul.

## 5. L'appel (js/data/visio-rtc.js)

1. Caméra avant et micro (720p au plus, 30 i/s ; annulation d'écho, réduction de bruit). Refus → « Caméra ou micro
   refusés ». Pas de caméra (ordinateur) → le son seul.
2. Identifiants TURN pour CET appel ; `not_found` → l'appel n'est plus joignable, fin.
3. Canal `visio:<id>` ; `hello` envoyé ; celui qui était là répond `hello` (`ack`).
4. Le coach crée la liaison et fait l'offre ; l'élève répond ; candidats ICE au fil de l'eau (gardés jusqu'à la
   description distante).
5. Connecté : vidéo bornée à **1,2 Mbit/s** et 30 i/s, `degradationPreference: balanced` (WebRTC baisse la définition
   puis la cadence quand le réseau faiblit : qualité adaptative). Messages `media` : micro, caméra, app en arrière-plan.
6. Coupure : reprise ICE au bout de 4 s (tout de suite si `failed`), abandon à 30 s (« Connexion perdue ») ; jamais deux
   offres de reprise à la fois (le coach ne relance que si `signalingState` est `stable`). L'autre est là mais rien ne se
   relie en 10 s (offre ou réponse perdue) : l'offre est refaite ; abandon à 30 s.
6 bis. Identifiants TURN de 20 min, renouvelés toutes les 15 min pendant l'appel (`setConfiguration`, sans couper).
7. Appel immédiat : personne au bout de 45 s → « Pas de réponse » ; dès que l'autre a décroché (« ça sonne » `answered`,
   ou liste relue), il a 60 s de plus pour arriver (demande d'accès à la caméra). Raccroché pendant la demande d'accès :
   caméra et micro reçus ensuite arrêtés aussitôt.
8. **Raccrocher** (règle du 30/11/2026, après « j'appuie sur raccrocher et ça raccroche pas » sur l'iPhone, build 193,
   pendant que ça sonnait) : un seul toucher (au clic, rien au pointerdown) ferme TOUT DE SUITE et localement l'écran,
   la caméra, le micro (pistes arrêtées) et la liaison (`pc.close`), sans rien attendre. Ensuite, en tâche de fond :
   `bye` sur le canal (laissé ouvert 1,5 s pour lui), « ça sonne » `cancel` à l'autre (fait taire sa sonnerie, ou
   termine son appel), `visio_hangup` avec 4 essais (0, 2, 6, 15 s ; 8 s au plus chacun : `visioHangupSoon`). Refuser
   suit la même règle (`visioDeclineSoon`). Un appel immédiat fini ici est noté (`visio.ended`) : ni une liste relue
   avant que le serveur le sache, ni un « ça sonne » en retard ne le font sonner ou rouvrir. Côté distant, en plus de
   `bye` et `cancel` : une liste lue après l'ouverture où l'appel immédiat n'est plus ni sonnant ni en cours le
   termine (`visioGoneFromList`).
   **Cause du bug** : `visioCallOpen` appelait les minuteries comme méthodes d'un objet (`{ setTimeout }.setTimeout`),
   ce que Safari et Chrome refusent (« Can only call Window.setTimeout on instances of Window ») ; Raccrocher attendait
   une de ces minuteries et levait avant de rien fermer. Les tests ne le voyaient pas : l'horloge simulée de Playwright
   remplace `setTimeout` par une fonction ordinaire. `tests/test_visio.py` remet des minuteries strictes
   (`STRICT_TIMERS`).

### 5 bis. Sonnerie

| Qui | Son | Arrêt |
|---|---|---|
| Celui qui appelle (app, site) | retour d'appel discret : 440 Hz, 1,5 s toutes les 5 s (tonalité française), volume bas | l'autre décroche (« ça sonne » `answered` ou liste relue), l'autre arrive, fin, 45 s |
| Celui qu'on appelle, app ouverte | sonnerie : deux carillons toutes les 3 s, et deux vibrations (Taptic Engine, réglage Vibrations respecté) | Répondre (au toucher, AVANT que l'appel ne prenne le micro), Refuser, l'autre annule, 45 s |
| Le coach sur le site | même sonnerie, titre de l'onglet qui clignote | idem |

- Sons fabriqués dans le code (`visioSoundWav` : WAV mono 16 bits en lien `blob:`, permis par les deux CSP), aucun
  fichier tiers, aucune licence.
- Lus par un élément `<audio>`, jamais par le module natif des bips (qui refixe la session audio d'iOS en `.playback`
  et couperait le micro) ni par Web Audio (qui change la catégorie de la session de toute l'app). Les bips de l'app sont
  retenus (`holdSounds`) dès que ça sonne et pendant l'appel.
- **Mode silencieux** : la vue web ne peut pas le lire. L'élément `<audio>` sonne donc même en silencieux (comme les
  bips de l'app aujourd'hui) ; seules les vibrations suivent le réglage Vibrations. Le respecter demande la build
  (CallKit, ou le module natif qui lit l'état du bouton : `selfTest` sait déjà le mesurer).
- **Site et règle d'autolecture** : Chrome et Safari refusent un son tant que la page n'a reçu aucun geste. Les sons
  sont préparés au premier clic ou à la première touche (`visioSoundUnlockOnGesture`, jamais au pointerdown) ; un
  coach qui n'a encore rien touché voit « Sonnerie bloquée par le navigateur : clique une fois dans la page après
  l'avoir ouverte pour l'entendre. » sur l'écran qui sonne, et le titre de l'onglet clignote quand même.
- **App fermée ou en arrière-plan** : l'écran d'appel d'iOS sonne (section 5 ter), avec la sonnerie d'iOS, le mode
  silencieux et Ne pas déranger respectés par iOS. Build d'avant, ou appelé sans iPhone inscrit (site seul) : rien ne
  sonne app fermée.

### 5 ter. Ça sonne app fermée : push VoIP et CallKit (branche `visio-callkit`, 01/12/2026)

Demande de Maxence : que la visio sonne quand l'app est fermée ou en arrière-plan, comme un vrai appel.

```
 Appelant (app ou site)          Supabase                                        iPhone de l'appelé
 visio_call ──────────────▶ visio_calls (ringing)
                             └ déclencheur → private.voip_outbox (ring)
                               └ pg_net → push-send { voip: true } ──▶ APNs (voip, com.mdlf.training.voip)
                                                                         └▶ PushKit → CallKit : « kim.vi · Vidéo MDLF »
                                       visio_voip_respond ◀── Refuser / Répondre (jeton VoIP + secret d'appareil)
 « ça sonne » answered/declined ◀── realtime.send          └ Répondre : l'app s'ouvre, visio_join, écran d'appel
 visio_answer / hangup ─────▶ déclencheur → voip_outbox (end) → push « fin » → l'écran d'iOS se ferme
```

**Serveur** (`20261203010000_visio_voip.sql`, après `20261201010000_visio.sql`) :
- `public.push_voip_devices (token, user_id, env, secret_hash, created_at, seen_at)` : le jeton VoIP de chaque iPhone
  (distinct du jeton des notifications, `push_devices`), 5 par compte, RLS sans politique, aucun GRANT ;
  `secret_hash` = SHA-256 d'un secret de 32 octets tiré par l'iPhone et gardé dans son trousseau (jamais en clair au
  serveur). RPC `push_voip_register(token, env, secret)`, `push_voip_unregister(token)`, `push_voip_release(token)`
  (comme les notifications : un jeton qui change de compte, une session finie hors de l'app). Muets 60 jours : retirés.
- `private.voip_outbox` : écrite par deux déclencheurs de `visio_calls`. **ring** à l'insertion d'un appel immédiat qui
  sonne, si l'appelé a un iPhone inscrit ; **end** quand cet appel cesse de sonner (décroché `answered`, refusé
  `declined`, raccroché, remplacé ou lien rompu `ended`), seulement s'il y a eu un ring. Puis `push-send` est réveillée
  tout de suite (pg_net, secret du coffre `push_cron_secret`, celui de la planification de chaque minute) ; coffre ou
  pg_net absents : la planification de chaque minute prend la file (un ring de plus de 40 s n'est plus voulu). Un vieil
  appel manqué (plus de 45 s) qui passe à `ended` n'envoie rien.
- `push_voip_claim(max_rows, p_kind)` (service_role) : ring d'abord, puis end ; une ligne par iPhone ; ring relu à
  l'envoi (appel qui sonne encore, ring de moins de 40 s, appelé destinataire, lien valable : `private.visio_pair_ok`,
  donc coach encore coach et aucun blocage) ; end seulement vers les iPhones qui ont reçu le ring
  (`sent_tokens`, notés par `push_voip_done`). Pas de nouvel essai : la sonnerie dure 45 s.
- `visio_voip_respond(token, secret, call, accept)` (anon et authenticated) : Refuser ou Répondre depuis l'écran
  d'iOS, envoyé par l'iPhone lui-même avec son jeton VoIP et son secret, sans session (la vue web peut ne pas tourner).
  Mêmes règles que `visio_answer` ; l'appelant est prévenu tout de suite (`realtime.send` sur `visio-u:<appelant>`,
  `answered` ou `declined`). Tout refus : `not_found`. 60 par heure et par compte.
- **Règles de la visio gardées** : seulement un coach et son élève lié, sans blocage (relu à l'envoi) ; mineurs : l'app
  n'inscrit le jeton que si la visio est permise (pas de « Limites de communication », mêmes règles que `visioSyncRing`)
  et le retire sinon ; débit : celui de `visio_call` (30 appels par heure), donc 30 ring et 30 end par heure au plus.
- **Contenu du push, et rien d'autre** : ring `{ mdlf_voip: { kind: 'ring', call, name } }` (pseudo de l'appelant,
  40 caractères), end `{ mdlf_voip: { kind: 'end', call, reason } }`. En-têtes : `apns-push-type: voip`,
  `apns-topic: com.mdlf.training.voip` (`APNS_TOPIC` + `.voip`), priorité 10, expiration 30 s (ring) ou 60 s (end).

**Corrections de l'audit RSSI du 01/12/2026 (branche `build-next`, avant la build) :**
- **M1** : un end n'est pris que si le ring du même appel est soldé (`sent_at`, posé par `push_voip_done` pour toutes
  les lignes traitées, ou par `push_voip_claim` pour un ring sans iPhone) ; sinon il reste en file (`claimed_at` nul)
  pour la passe suivante. Un ring pris mais jamais soldé (passe tombée en panne) ne bloque plus au-delà de 30 s. Avant :
  un appel annulé pendant l'envoi du ring pouvait sonner 45 s.
- **M2** : `visio_voip_respond` note l'iPhone qui répond (réglage de transaction `mdlf.voip_responder`, recopié dans
  `voip_outbox.skip_token`) : le end ne lui est pas envoyé. Côté iPhone, un end pour un appel inconnu ou déjà fini ici
  est signalé de la façon la plus discrète qu'iOS accepte : appel neuf (UUID tiré sur place, jamais celui d'un appel
  terminé), audio seul, fermé dans le rappel même de `reportNewIncomingCall` (`reportAndClose`), aucun événement au JS.
- **M3, harcèlement** : par couple appelant → appelé, 5 sonneries par 10 minutes et 10 par heure (`voip_outbox.caller`,
  compté par le déclencheur). Au-delà, l'appel reste possible et sonne app ouverte, mais aucun push VoIP ne part.
  Réglage **« Sonner quand l'app est fermée »** (Réglages › Social et coach › Notifications, groupe « Appels vidéo »,
  allumé par défaut, propre à cet iPhone : `mdlf_voip_ring`) : éteint, le jeton VoIP quitte le compte.
- **Mineur 1** : le jeton suit aussi la tranche d'âge d'Apple (`onAgeRangeChange`).
- **Mineur 5** : `APNS_TOPIC` n'existe pas dans les secrets (vérifié par son nom le 01/12/2026) : topic par défaut
  `com.mdlf.training`. Topic VoIP construit par `voipTopic` (espaces retirés, `.voip` jamais doublé, forme
  d'identifiant d'app exigée, sinon `com.mdlf.training`). DeviceTokenNotForTopic : un ou deux jetons d'une passe
  retirés ; au-delà (`VOIP_TOPIC_DEAD_MAX` = 2), aucun jeton retiré et alerte `VoipTopicRefused` dans `error_reports`
  (`srv_voip_alert`), envoyée par e-mail par `alerte-admin` (nom ajouté au journal, au jeton du jour et au déclencheur
  de 20261202010000).
- **Mineur 6** : lien coach ↔ élève rompu (`coach_links_voip_gone`) : les jetons VoIP de qui n'a plus aucun lien sont
  retirés (privacy.html dit vrai).

**Fonction `push-send`** (la fonction APNs existante, `supabase/functions/push-send/`) : à chaque appel, une passe VoIP
(ring puis end) avant la file des notifications ; corps `{ "voip": true }` (réveil par le déclencheur) : cette passe
seulement. Serveur sans la migration : passe sautée sans bruit. Même jeton du fournisseur (la clé .p8 marche pour la VoIP
en mode jeton) : **aucun nouveau secret, aucune nouvelle clé, aucun certificat VoIP**.

**iPhone** (`VisioCallPlugin.swift`, `MdlfVisioCall`, build nécessaire) :
- `PKPushRegistry` (type `.voIP`) créé dès le lancement (`AppDelegate` : iOS lance l'app en arrière-plan pour un push
  VoIP, souvent sans scène ni vue web). Jeton VoIP envoyé par le JS (`js/data/visio-voip.js`, `voipSync`) quand la visio
  est permise, retiré sinon et à la déconnexion (`voipForgetDevice`, `mdlf_voip`).
- **Chaque push VoIP est signalé à CallKit tout de suite** (`reportNewIncomingCall`, règle d'iOS 13 : sinon iOS tue
  l'app puis cesse de lui remettre ses push VoIP). Un push qui ne correspond à aucun appel qui sonne (push « fin » d'un
  appel inconnu, appel déjà fini ici, contenu illisible) est signalé puis fermé aussitôt ; un push « fin » pour un
  appel connu le signale de nouveau (iOS répond « déjà connu ») puis le ferme.
- `CXProviderConfiguration` : vidéo, un appel à la fois, poignée générique, **`includesCallsInRecents = false`** (rien
  dans l'historique de Téléphone), icône de l'app en gabarit (`CallKitIcon`). Nom affiché : le pseudo du push.
- **Répondre** : l'iPhone prévient le serveur lui-même (`visio_voip_respond`, accept) ; événement `answer` gardé
  jusqu'à l'abonnement du JS ; iOS amène l'app au premier plan pour un appel vidéo (après le déverrouillage) ; le JS
  ouvre l'écran d'appel et rejoint (`visio_answer`, ou `visio_join` si l'appel est déjà en cours au serveur).
- **Refuser** : refusé au serveur par l'iPhone (`visio_voip_respond`, decline), l'appelant prévenu ; si la vue web
  tourne, elle double le refus (`visioDeclineSoon`, sans effet de plus).
- **Annulé, refusé ou décroché ailleurs** : push « fin » ; ou, app ouverte, la liste relue (`voipStaleRinging`) et le
  « ça sonne » `cancel` ferment l'écran d'iOS (`Native.visioCall.ended`). Sans réponse en 45 s : fermé « sans réponse ».
- **L'appel d'iOS ne dure pas** (04/12/2026, section 5 quater) : une fois l'app au premier plan, il est fermé
  (« décroché ailleurs ») AVANT que la vue web ne prenne la caméra et le micro (`voipHandOff`), et l'appel continue
  dans l'écran de l'app. Donc plus de Raccrocher ni de Silence sur l'écran d'iOS pendant l'appel (le code qui les
  traite reste, pour une build qui garderait CallKit).
- **Session audio** : activée par CallKit au décroché (`didActivate`, catégorie `playAndRecord` en mode `videoChat`
  posée dans `CXAnswerCallAction`), puis rendue quand l'appel d'iOS est fermé (`didDeactivate`, événement `audio`
  attendu par `voipHandOff`, 1,5 s au plus). Les bips de l'app restent retenus : `holdSounds` côté JS (aussi tant que
  l'écran d'iOS sonne) et, côté natif, `SoundPlugin.play` ne touche à rien tant qu'un appel est connu de CallKit (`holdsAudio`).
- **App ouverte** : l'écran d'iOS sonne aussi (bannière d'appel) ; celui de l'app attend 3 s (`visioRingDeferred`) et
  ne sonne que si l'écran d'iOS n'arrive pas (push en retard, refusé par APNs). Décroché dans l'app alors que l'écran
  d'iOS sonne : il est fermé (« décroché ailleurs »), jamais passé en cours (`answerFromApp` n'est plus appelé : CallKit
  prendrait la session audio).
- **Chine** : magasin chinois (`Storefront.countryCode == "CHN"`, gardé pour le lancement suivant) : aucun registre
  PushKit, `status()` rend `region`, le JS retire le jeton. Et l'app doit être retirée de la Chine (encadré en tête).
- Mode de fond **`voip`** (`UIBackgroundModes`). Entitlements : `aps-environment` suffit (PushKit n'a pas d'entitlement à
  lui) ; le profil App Store a déjà la capacité Push Notifications : **pas de nouveau profil** (ios.yml inchangé).

**À vérifier sur un vrai iPhone** (TestFlight, APNs de production) : app tuée, écran verrouillé : ça sonne ; Répondre
écran verrouillé (Face ID, l'app s'ouvre sur l'appel, micro et caméra) ; Refuser (l'appelant voit « Appel refusé ») ;
l'appelant raccroche pendant que ça sonne (l'écran d'iOS se ferme) ; mode silencieux et Ne pas déranger ; app ouverte
(une seule sonnerie) ; rien dans Téléphone › Récents ; son pendant l'appel décroché depuis l'écran verrouillé.

### 5 quater. Son de l'appel et appel réduit (04/12/2026)

**Bug** (Maxence, vrais appareils, builds 209 et 230) : en visio, personne ne s'entend, dans les deux sens.

**Ce qui est prouvé** : le chemin du son du code commun est bon. `tests/test_visio.py` relie l'app et le site dans deux
Chromium (WebRTC réel) et lit `getStats()` des deux côtés : octets audio `outbound-rtp` ET `inbound-rtp` > 0 et qui
augmentent, piste du micro vivante, piste distante reçue, vidéo distante ni muette, ni à volume nul, ni en pause. Ce
contrôle manquait : un appel « relié, image des deux côtés » passait même sans aucun son.

**Cause probable (iPhone seulement, non mesurable sans l'appareil)** : les deux builds ont l'écran d'appel d'iOS
(CallKit, 5 ter). Tout appel reçu sur un iPhone inscrit passe par lui, même app ouverte (bannière, puis
`answerFromApp`), et l'appel CallKit restait en cours pendant toute la visio. CallKit tient alors la session audio de
l'app ; or la vue web (WKWebView) joue et enregistre le son dans un autre processus, avec sa propre session, que WebKit
ne peut pas activer pendant un appel CallKit : micro muet ET son de l'autre muet sur cet iPhone, donc personne ne
s'entend dans les deux sens (forums Apple [767949 « CallKit breaks web based MediaStreams »](https://developer.apple.com/forums/thread/767949),
[685268](https://developer.apple.com/forums/thread/685268) ; WebKit [167788](https://bugs.webkit.org/show_bug.cgi?id=167788) :
la vue web ignore la session de l'app).

**Correction (OTA, aucune build)** : `voipHandOff` (js/data/visio-voip.js), passé à `visioCallOpen` en `beforeMedia` :
appel d'iOS connu → on attend l'app au premier plan (60 s au plus ; fermé plus tôt, iOS n'ouvrirait pas l'app après le
déverrouillage), on le ferme (`Native.visioCall.ended(id, 'answeredElsewhere')`, rien n'est renvoyé au serveur), on
attend que CallKit ait rendu la session (`didDeactivate`, 1,5 s au plus), puis seulement caméra et micro. Décroché dans
l'app pendant que l'écran d'iOS sonne : fermé, plus jamais passé en cours. En plus : `play()` explicite sur la vidéo de
l'autre (relancé au toucher suivant si refusé), `muted = false`.

**À vérifier sur iPhone** (TestFlight 230 ou plus, OTA appliquée) :
1. le site appelle, l'iPhone app ouverte décroche sur la bannière d'iOS : les deux s'entendent ; idem en décrochant
   l'écran de l'app ; 2. app tuée, écran verrouillé, Répondre puis Face ID : l'app s'ouvre, l'écran d'iOS disparaît,
   les deux s'entendent ; 3. iPhone ↔ iPhone dans les deux sens ; 4. l'iPhone appelle le site (sans CallKit) : son
   des deux côtés ; 5. avec des AirPods ; 6. mode silencieux : l'appel s'entend quand même ; 7. une série validée (bip)
   juste avant l'appel puis 2 minutes d'appel : le son tient ; 8. réduire l'appel 1 minute : le son tient.
Si le son manque encore au cas 4 (sans CallKit), la cause est ailleurs : relever `Capacitor.Plugins.MdlfSound.diagnostics()`
(catégorie, session) depuis l'inspecteur web de Safari pendant l'appel.

**Appel réduit** (« compliqué de revenir sur l'appel si on quitte l'écran d'appel ») : bouton Réduire (chevron, en haut
à gauche de l'écran d'appel ; Échap sur le site). L'écran d'appel reste dans la page, invisible (`.vcall--mini`) :
caméra, micro, liaison et son de l'autre continuent (vérifié par `getStats` dans le test). L'app ou le site redevient
utilisable, et une barre verte opaque « Appel en cours · 2:14 · Revenir » (`visioReturnText`) reste en haut de tous
les écrans, la page et la barre de navigation descendues d'autant (`html.vcall-away`). Un toucher (au clic, jamais au
pointerdown) rouvre l'appel. Fin d'appel pendant qu'il est réduit : la barre dit « Appel terminé » puis disparaît.
App en arrière-plan : iOS coupe toujours la caméra (reprise au retour, section 6).

Machine d'états (`visioReduce`, pure, testée) : `media → joining → waiting → connecting → live ⇄ reconnecting → ended`
(raison : hangup, remote, declined, no-answer, denied, nomedia, failed, gone, signal).

## 6. iPhone (build nécessaire)

- **Caméra et micro de la vue web** : Capacitor 8 accorde d'office toute demande, de toute origine et de tout cadre
  (`WebViewDelegationHandler`). `MediaCaptureGate` (MainViewController.swift) ne les accorde qu'à `capacitor://localhost`
  dans la fenêtre principale : le cadre isolé du mode coach iPad est refusé. iOS demande l'accord une fois (textes
  `NSCameraUsageDescription` et `NSMicrophoneUsageDescription`, qui nomment maintenant l'appel vidéo) ; WebKit n'ajoute
  pas de seconde invite à chaque lancement. `allowsInlineMediaPlayback` est déjà posé par Capacitor (et
  `mediaTypesRequiringUserActionForPlayback = []`) : rien à ajouter.
- **Mode de fond `audio` RETIRÉ le 07/12/2026** (refus App Review, guideline 2.5.4 : aucun son audible en arrière-plan constaté). Conséquence : écran verrouillé pendant une visio lancée dans l'app, le micro peut se couper. Ancienne note : garde le micro quand l'écran se verrouille
  (WebKit le coupe sinon). Pas documenté par Apple ; tenue variable selon la version d'iOS (étude, 4.2). À vérifier sur un
  vrai iPhone. iOS coupe toujours la caméra en arrière-plan : l'autre voit « X a quitté l'app un instant », et au retour
  la caméra est reprise (nouvelle piste envoyée sans renégocier) avec le message « Ta caméra s'est coupée… Elle a repris. ».
- **Sons de l'app retenus pendant l'appel** (`holdSounds`, js/core/haptics-audio.js) : le module natif des bips refixe la
  session audio d'iOS en lecture seule (`.playback`), ce qui couperait le micro.
- **Mineurs** : mêmes règles que les messages : sous « Limites de communication » (`chatHiddenByAge`), aucune visio ;
  moins de 15 ans : « Rejoindre un coach » est déjà masqué.
- **Rappels locaux** : `Native.scheduleVisioReminders` (identifiants 7200 à 7263), 10 min avant et à l'heure, pour les
  visios acceptées, seulement si les notifications sont accordées (demande faite quand on accepte ou propose une visio).

## 7. Site du coach

Même écran (`js/ui/visio-view.js`, `css/visio.css` copié par `scripts/build-coach-web.mjs`), mêmes règles
(`{ rpc: deskRpc }`), sans « Retourner ». Bouton « Appel vidéo » dans l'en-tête de la fiche. Écoute de « ça sonne » tant
que l'onglet est visible, liste relue toutes les 30 s. Jamais dans l'app embarquée (iPad) : l'app a sa visio.

En-têtes (`coach-web/vercel.json`, seule source, traduits en `_headers` pour Cloudflare Pages) :
- `Permissions-Policy` : `camera=(self), microphone=(self)` (avant : `camera=()`, `microphone=()`, qui bloquaient tout) ;
- CSP `connect-src` : `wss://yopptmdjtnezmccdvaxf.supabase.co` ajouté (Realtime). **STUN et TURN n'y sont pas** : la CSP
  ne régit pas les connexions ICE de WebRTC, et Chrome refuse `stun:` ou `turn:` dans `connect-src` (« invalid source »,
  vu dans le test E2E du 01/12). Même ajout dans la CSP de l'app (`index.html`).

## 8. Sécurité (niveau RSSI)

| Menace | Réponse |
|---|---|
| Appeler n'importe qui (« Chatroulette », règle 1.2) | RPC et canaux : seulement un coach et SON élève lié ; `not_found` sinon |
| Appel malgré un blocage | `private.blocked_between` dans `visio_pair_ok` (RPC, canaux, TURN) ; avec 20261127010000, le lien et ses appels disparaissent |
| Écoute de la signalisation par un tiers | canal privé, RLS ; la signalisation ne contient que des SDP et candidats (pas de média) |
| Lecture du média par un serveur | DTLS-SRTP de bout en bout ; TURN ne fait que relayer ; aucun SFU |
| Vol de la clé TURN | clé dans les secrets de la fonction Edge, jamais chez le client ; identifiants de 20 min par appel, renouvelés pendant l'appel ; 30 par heure et par compte |
| Abus de TURN (bande passante) | identifiants seulement pour un appel joignable ; quota par compte ; suivi mensuel des Go chez Cloudflare |
| Adresse IP visible de l'autre | dit dans privacy.html ; `VISIO_RELAY_ONLY=1` la cache (tout par le relais) sans OTA |
| Caméra ouverte par un cadre ou une autre origine | `MediaCaptureGate` (iOS), `Permissions-Policy: camera=(self)` (site) |
| Spam d'appels | 30 appels par heure, sonnerie de 45 s, un seul appel en cours par couple, double toucher ignoré |
| Flot de « ça sonne » (épuiser le quota de relecture de l'autre) | relecture au plus toutes les 3 s, la dernière jamais perdue |
| Messages forgés sur le canal | `visioCleanSignal` (forme, taille : SDP ≤ 40 000, candidat ≤ 1000) ; un « ça sonne » ne déclenche qu'une relecture |
| Enregistrement | aucun, nulle part ; rien n'est stocké hors des métadonnées de planification (30 jours) |
| Signalement | depuis l'appel : `report_chat` (50 derniers messages joints, alerte e-mail), comme la messagerie |
| Push VoIP vers n'importe qui | ring écrit par le serveur seul (déclencheur), relu à l'envoi : appel qui sonne, coach et élève liés, sans blocage ; jamais demandé par l'app |
| Contenu du push lu sur l'écran verrouillé ou par Apple | id de l'appel et pseudo seulement |
| Refuser ou décrocher l'appel d'un autre (`visio_voip_respond`, ouvert à anon) | jeton VoIP ET secret de 256 bits de l'iPhone (empreinte SHA-256 seule au serveur), appelé de cet appel seulement, 60 par heure ; tout refus `not_found` |
| Jeton VoIP qui reste sur un iPhone passé à un autre compte | retiré à la déconnexion, repris ou libéré à la connexion suivante (`push_voip_release`), 60 jours sans nouvelles |
| Appels dans l'historique de Téléphone | `includesCallsInRecents = false` |

## 9. Plus tard (pas dans cette version)

- ~~Push VoIP + CallKit~~ : fait (section 5 ter). Reste : un appel sortant par CallKit (l'appelant garde l'écran de
  l'app) et la visio planifiée qui sonne à son heure (rappels locaux 10 min avant et à l'heure pour l'instant).
- Visios de groupe ou enregistrement : SFU Cloudflare Realtime (étude, « Comment grandir »).
- Suivre chaque mois les Go TURN dans le tableau de bord Cloudflare (gratuit jusqu'à 1000 Go).

## 10. Tests

- SQL : `tests/sql/visio_test.sql` (droits, qui appelle qui, réponse, sonnerie, fenêtre, créneau, chevauchement,
  canaux Realtime, TURN, rôle retiré, blocage, lien rompu), `tests/sql/visio_rollback_test.sh`.
- Deno : `tests/deno/visio_turn.test.ts` (jeton, base avant Cloudflare, nettoyage, port 53, pannes, relais seul).
- Unitaires : `tests/unit/visio.mjs` (règles, machine d'états, appel complet entre deux faux appareils : offre, qualité,
  micro, caméra, reprise, arrière-plan, changer de caméra, page rechargée).
- Push VoIP : `tests/sql/visio_voip_test.sql` (droits, inscription, file, relecture, réponse avec le secret, lien
  rompu, blocage), `tests/sql/visio_voip_rollback_test.sh` ; `tests/deno/push_voip.test.ts` (passe VoIP de push-send :
  en-têtes, contenu, jetons morts, serveur d'avant) ; `tests/unit/visio-voip.mjs` (jeton, Chine, événements, pont natif,
  module Swift).
- E2E : `tests/test_visio.py` : son dans les deux sens par `getStats` (5 quater), appel réduit puis rouvert (app et
  site, son et caméra qui continuent) ; raccrocher dans chaque phase des deux côtés (appel sortant qui sonne, annulé par l'app
  puis par le site ; serveur en panne puis revenu ; serveur lent de 10 s pendant un appel en cours ; rien ne rouvre),
  sonnerie et retour d'appel lancés puis arrêtés ; puis l'app et le site dans deux Chromium (`--use-fake-device-for-media-stream
  --use-fake-ui-for-media-stream --mute-audio`), WebRTC réel, image reçue des deux côtés, sombre et clair.
  `flock /tmp/ppl-e2e.lock python3 tests/test_visio.py`.

## 11. Mise en production (dans l'ordre, rien n'est fait par la branche)

1. **Cloudflare** (Maxence) : créer la clé TURN (section 12).
2. **Supabase** : secrets de la fonction : `CLOUDFLARE_TURN_KEY_ID` et `CLOUDFLARE_TURN_API_TOKEN` (posés le 01/12) ;
   facultatifs : `VISIO_TURN_CAP_GB` (700 par défaut), `CLOUDFLARE_ANALYTICS_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` (usage
   réel, section 14), `VISIO_RELAY_ONLY=1` (tout par le relais).
3. Migration `20261201010000_visio.sql` (éditeur SQL ou `supabase db push`), après `20261127010000_blocage_coupe_coach.sql`
   de préférence (sinon la visio refuse quand même un couple bloqué).
4. Fonction : `supabase functions deploy visio-turn` (config.toml : `verify_jwt = false`).
5. Vérifier Realtime : Réglages du projet › Realtime : « Private channels » permis (par défaut). Ne pas couper l'accès
   public des autres canaux (aucun autre n'est utilisé).
6. **Build iOS** (TestFlight) : Info.plist, `MediaCaptureGate`, mode de fond `voip` seulement (le mode `audio` est
   retiré depuis le 07/12/2026, refus 2.5.4). Tester sur un vrai iPhone : appel app ↔ site (Chrome et Safari), refus de
   la caméra ; écran verrouillé : le micro peut se couper (attendu sans mode `audio`).
7. App Store Connect : note d'examen (docs/REVUE_APPLE.md, section 2 et 6.9) ; App Privacy : rien à cocher de plus
   (voir plus bas) ; « What to Test ».
8. Site du coach : publié par le job `coach-web-deploy` une fois sur main (en-têtes `Permissions-Policy` et CSP).
9. `store/derniere-build.json` : ajouter `coach.visio-appel` et `coach.visio-planifiee` à l'approbation de la build.

**Sonnerie app fermée (section 5 ter), dans l'ordre, rien n'est fait par la branche :**

1. **App Store Connect (Maxence, obligatoire)** : retirer la Chine continentale (encadré en tête).
2. Migration `20261203010000_visio_voip.sql`, après celle de la visio (éditeur SQL ou `supabase db push`). Avant la
   build, elle ne change rien : aucun iPhone inscrit, aucun push.
3. `supabase functions deploy push-send --project-ref yopptmdjtnezmccdvaxf` (passe VoIP). **Aucun nouveau secret** :
   `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID` servent aussi à la VoIP (mode jeton) ; `APNS_TOPIC`, s'il est posé,
   doit rester `com.mdlf.training` (le `.voip` est ajouté par la fonction). Le secret du coffre `push_cron_secret` (déjà
   posé pour la planification) sert au réveil immédiat ; sans lui, ça sonne à la minute suivante au pire.
4. Rien à changer chez Apple Developer : la clé APNs (.p8) en mode jeton couvre tous les sujets de l'app, dont
   `com.mdlf.training.voip` ; aucun certificat VoIP ; profil App Store inchangé (Push Notifications déjà active).
5. Build iOS (TestFlight) : `VisioCallPlugin.swift`, mode de fond `voip`, icône. Tests sur un vrai iPhone (5 ter).
6. `store/derniere-build.json` : ajouter `coach.visio-sonnerie-appli-fermee` à l'approbation.
7. Retour arrière : `supabase/rollback/20261203010000_visio_voip_down.sql` (avant celui de la visio).

**App Privacy** (questionnaire d'Apple, « collecter » = conserver au-delà du traitement en temps réel) : la vidéo et le
son ne sont pas conservés → pas « Audio Data » ni « Photos or Videos ». Les métadonnées d'appel (qui, quand) sont liées
au compte déjà déclaré et servent au fonctionnement : rien de nouveau à déclarer si « Other User Content » ou
« Other Data Types » n'y figurent pas ; Maxence vérifie la fiche actuelle (store/FICHE_APP_STORE.md, « Confidentialité
de l'app ») et coche au besoin « Other Data Types › App Functionality, linked ».

## 12. Clé TURN chez Cloudflare (à faire par Maxence)

Les jetons du dépôt (`cloudflare_token` : DNS de la zone ; `cloudflare_pages_token` : Pages) n'ont pas le droit
Realtime : vérifié le 01/12/2026 par l'API (`GET /accounts/<compte>/calls/turn_keys` → `10000 Authentication error`).

1. https://dash.cloudflare.com → compte MDLF → **Realtime** (anciennement « Calls ») → **TURN Server** → **Create**
   (« Create TURN key »). Nom : `mdlf-visio`.
2. Cloudflare affiche **une seule fois** le **Turn Token ID** (32 caractères) et l'**API Token** de la clé : les copier.
3. Les mettre dans les secrets Supabase (étape 2 ci-dessus), jamais dans le dépôt ni dans un message.
4. Vérifier (depuis WSL, sans afficher le jeton) :
   `curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"ttl":60}' https://rtc.live.cloudflare.com/v1/turn/keys/$KEY_ID/credentials/generate-ice-servers | head -c 80`
   doit commencer par `{"iceServers":`.
5. Facturation : 0,05 $ par Go sortant au-delà de 1000 Go gratuits par mois (partagés avec le SFU) ; mettre une alerte
   de facturation dans le tableau de bord.

## 13. Relecture RSSI du 01/12/2026 (auditeur-senior)

Serveur jugé solide (contrôle d'accès, RLS, retour arrière). Corrigés dans la branche : Bloquer depuis l'appel qui ne
bloquait pas, caméra laissée allumée après un raccrochage pendant la demande d'accès, négociation sans délai, « Pas de
réponse » malgré un décroché, double toucher, rôle de l'appel sur le site, identifiants TURN de 4 h, reprises doublées,
sonnerie silencieuse, relectures en rafale, purge sans tâche planifiée, note d'examen. Restent des décisions de Maxence :
`VISIO_RELAY_ONLY=1` par défaut (adresse IP jamais échangée, surtout pour des élèves de 15 à 17 ans, au prix de plus de
trafic relayé). Le mode de fond `audio` a été retiré le 07/12/2026 (refus 2.5.4 de l'examen).

## 14. Zéro frais chez Cloudflare : le plafond est chez nous (01/12/2026)

**Ce que Cloudflare offre** (vérifié le 01/12/2026) : aucun plafond de dépense sur Realtime TURN. Les « spending
limits » ne couvrent que Workers et Durable Objects ([changelog du 13/11/2026](https://developers.cloudflare.com/changelog/post/2026-11-13-spend-management/)) ;
les **alertes de budget** (dépense prévue du mois, 10 $ par défaut sur un compte Pay-as-you-go) et les notifications
d'usage par produit **préviennent sans rien bloquer** ([Billable Usage et Budget alerts](https://developers.cloudflare.com/changelog/post/2026-04-13-billable-usage-dashboard-and-budget-alerts/),
[usage-based billing](https://developers.cloudflare.com/billing/understand/usage-based-billing/)). 1000 Go gratuits par mois,
puis 0,05 $ par Go sortant ([FAQ TURN](https://developers.cloudflare.com/realtime/turn/faq/)). À faire quand même par Maxence :
garder l'alerte de budget (Billing › Billable Usage › Budget alerts) à 1 $.

**Le plafond** (`public.visio_turn_grant`, appelé par `visio-turn` avant tout identifiant) :
- chaque identifiant donné est noté (`private.visio_turn_grants`) ; le volume du mois (UTC) est **estimé au pire** :
  chaque identifiant = un flux de 1,25 Mbit/s (1,2 de vidéo au plus + le son) que le relais envoie à cet appareil, sur
  la durée réelle (jusqu'au renouvellement suivant, à la fin de l'appel, 20 min au plus), pour chacun des deux
  participants, comme si tout l'appel passait par le relais (un appel direct compte quand même) ;
- **seuil : 700 Go estimés**, réglable par le secret `VISIO_TURN_CAP_GB` (1 à 1000, jamais au-delà du gratuit) ; au
  pire, 700 Go ≈ **620 heures d'appel relayé** par mois (deux flux de 1,25 Mbit/s) ;
- **usage réel prioritaire** si l'analytique est branchée : `visio-turn` lit `callsTurnUsageAdaptiveGroups`
  (`egressBytes` du mois pour notre clé, GraphQL `api.cloudflare.com`), en cache 5 min, gardé 1 h par la base. Le jeton
  de la clé TURN ne sert qu'à `rtc.live.cloudflare.com` : l'analytique demande un **jeton d'API distinct** au droit
  « Account › Account Analytics › Read » (secrets `CLOUDFLARE_ANALYTICS_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`). Sans lui, ou
  si la réponse est inutilisable, l'estimation sert ;
- **au plafond** : `visio_call` et le premier `visio_join` répondent `quota` ; `visio-turn` répond 503 `quota`.
  L'élève voit « Les appels vidéo sont indisponibles jusqu'au 1er du mois. Écris à ton coach en attendant. », le coach
  « … (limite mensuelle atteinte). Écris à ton élève en attendant. » (alerte dans l'app, dialogue sur le site). Un appel
  **déjà en cours** obtient un **dernier renouvellement** (20 min au plus) ; l'écran dit « Limite mensuelle des appels
  vidéo atteinte : l'appel peut se couper d'ici 20 minutes. » ;
- **Maxence prévenu** : une ligne `VisioQuotaTurn` dans `error_reports` au plafond, `VisioQuotaTurnNear` dès 80 %
  (regroupées par 24 h, lues par `scripts/erreurs-prod.mjs`).

**90 minutes par appel** : au serveur (`visio_state`, `visio_join` et `visio_turn_grant` : `call_limit`, compté depuis
le premier « Rejoindre », une visio planifiée dure 15 à 90 min) et dans l'app (« Plus que 10 minutes » à 80 min, fin
« Durée maximale atteinte : 90 minutes »).

## 15. Captures présentables

`tests/test_visio.py` prend une vraie vidéo factice : `PPL_VISIO_VIDEO_APP` (caméra de l'app) et `PPL_VISIO_VIDEO_DESK`
(caméra du site), fichiers `.mjpeg` faits avec ffmpeg depuis deux images de Wikimedia Commons, **gardés hors du dépôt**
(licences à attribution) : « Gym Working out » (Goya Johnson, CC BY-SA 4.0) et « Personal training instruction for
Bench press » (PTPioneer, CC BY 2.0). Sans eux, la mire de Chromium.

## 16. Chasse du 07/12/2026 : appels, sonnerie et notifications

Neuf erreurs trouvées par la chasse du 07/12 (parcours rejoués par `tests/test_visio_chasse.py`, règles par
`tests/unit/visio.mjs` et `tests/unit/visio-voip.mjs`) :

- **Site du coach, onglet caché** : l'écoute de « ça sonne » et la relecture des 30 s restent ouvertes onglet caché
  (autre onglet, fenêtre réduite ou recouverte) ; le titre de l'onglet clignote « Appel de … » tant que ça sonne, et la
  liste est relue au retour sur l'onglet.
- **Appelant parti pendant que ça sonne** (onglet fermé ou rechargé, app tuée ou suspendue par iOS) :
  - `pagehide` (app et site) raccroche, et `visioBeacon` envoie `visio_hangup` et le « ça sonne » cancel en `fetch`
    keepalive, avec le jeton de session gardé pendant l'appel (`visioKeepToken`) ;
  - l'appelé qui décroche un appel immédiat attend l'appelant **30 s** au plus (`waitMs`, `VISIO_CALLER_WAIT_MS`), puis
    « L'autre a quitté l'appel » (raison `absent`) : le serveur est prévenu, l'appel n'y reste plus ouvert 90 min ;
  - `visioGoneFromList` finit aussi un appel « live » où l'autre n'est jamais arrivé ici depuis 75 s ;
  - iPhone : depuis le retrait du mode `audio`, iOS suspend l'app en arrière-plan ; un appel que je lance et qui sonne
    encore est donc raccroché dès que l'app passe en arrière-plan (un appel déjà relié continue comme avant).
- **Déjà en appel, un 2e appel arrive** (app, écran d'iOS, site) : refusé tout de suite, l'écran d'iOS fermé avant
  qu'il ne prenne la session audio, et l'appelant reçoit « busy » puis « declined » (« Occupé : déjà en appel » ; une app
  d'avant lit « Appel refusé »). Serveur : `20261207020000_visio_occupe.sql`, pas de push VoIP vers un appelé déjà en
  appel « live » (un appel abandonné bloque la sonnerie app fermée 90 min au plus ; l'app ouverte sonne toujours).
- **Visios planifiées** : notification push à la proposition, à l'acceptation, au refus et à l'annulation
  (`20261207030000_visio_notifications.sql`, sortes `visio_*`, réglage « Messages », ref = la conversation) ; reçue
  ou touchée, l'app relit ses visios et reprogramme ses rappels locaux, comme à chaque retour au premier plan.
  **Limite** : un rappel local déjà programmé sur un iPhone resté fermé se déclenche quand même si la visio a été annulée
  entre-temps (la notification « Visio annulée » arrive avant) ; le vérifier au déclenchement demanderait des rappels
  envoyés par le serveur ou du code natif (build).
- **Sonnerie perdue pendant une relecture** : une relecture demandée pendant une autre est rejouée à sa fin.
- **Horloge de l'appareil** : la sonnerie compte ses 45 s depuis l'arrivée de l'appel sur CET appareil (`seenAt`,
  `visioRingAge`), jamais l'heure du serveur comparée à l'horloge locale ; le serveur ne renvoie « ringing » que pendant
  ses propres 45 s.
- **« Sonner quand l'app est fermée » éteint pendant une inscription** : la demande est gardée et rejouée à la fin.
- **Rappels et appels manqués** : le rappel porte l'appel et sa conversation (`extra`) ; le toucher ouvre Mon coach ou
  la fiche de l'élève, focus sur « Rejoindre la visio » (module LocalNotifications déjà dans l'app : aucune build). Un
  appel manqué laisse « Appel manqué · aujourd'hui à 14:02 » au-dessus de « Rappeler » (24 h, effacé au rappel) :
  noté sur l'appareil quand la sonnerie s'arrête sans réponse, et renvoyé par le serveur (`visio_list`, état
  `missed`, migration de la chasse) pour un appel manqué app fermée.
