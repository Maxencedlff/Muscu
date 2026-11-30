# Visio coach ↔ élève : contrat, conception, mise en production

Décision de Maxence (01/12/2026, d'après l'étude `~/.local/share/mdlf/visio/etude.md`) : ses coachs veulent la visio.
On construit la **vraie visio dans l'app** : WebRTC en pair à pair, relais TURN de Cloudflare Realtime, signalisation
par Supabase Realtime, visios planifiées et appel immédiat, sur l'iPhone et sur coach.mdlf.app.

**État** : branche `visio`. Rien n'est appliqué ni déployé : migration `20261201010000_visio.sql` écrite et testée,
fonction Edge `visio-turn` écrite et testée, build iOS nécessaire.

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
- **Pas de push VoIP ni de CallKit** dans cette version (à faire plus tard, voir section 9) : l'appel immédiat sonne si
  l'autre a l'app (au premier plan) ou le site ouvert ; sinon, on planifie.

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
| `ios/App/App/Info.plist` | textes caméra et micro, `UIBackgroundModes` = `audio` |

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
- **App fermée ou en arrière-plan** : rien ne sonne (la vue web ne tourne pas). Il faudrait une build : PushKit (push
  VoIP) + CallKit (écran d'appel d'iOS, sonnerie et mode silencieux gérés par iOS ; Apple impose d'afficher CallKit à
  chaque push VoIP), une fonction Edge qui envoie le push à `visio_call`, et les certificats VoIP. Étape intermédiaire
  sans CallKit : push APNs normal « Ton coach t'appelle » (son de notification d'iOS, mode silencieux respecté).

Machine d'états (`visioReduce`, pure, testée) : `media → joining → waiting → connecting → live ⇄ reconnecting → ended`
(raison : hangup, remote, declined, no-answer, denied, nomedia, failed, gone, signal).

## 6. iPhone (build nécessaire)

- **Caméra et micro de la vue web** : Capacitor 8 accorde d'office toute demande, de toute origine et de tout cadre
  (`WebViewDelegationHandler`). `MediaCaptureGate` (MainViewController.swift) ne les accorde qu'à `capacitor://localhost`
  dans la fenêtre principale : le cadre isolé du mode coach iPad est refusé. iOS demande l'accord une fois (textes
  `NSCameraUsageDescription` et `NSMicrophoneUsageDescription`, qui nomment maintenant l'appel vidéo) ; WebKit n'ajoute
  pas de seconde invite à chaque lancement. `allowsInlineMediaPlayback` est déjà posé par Capacitor (et
  `mediaTypesRequiringUserActionForPlayback = []`) : rien à ajouter.
- **Mode de fond `audio`** (`UIBackgroundModes`), recommandé par l'étude : garde le micro quand l'écran se verrouille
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

## 9. Plus tard (pas dans cette version)

- **Push VoIP + CallKit** (vrai écran d'appel d'iOS, ça sonne app fermée) : SDK natif à la place de la vue web, PushKit
  impose CallKit à chaque push (étude, 4.3). Étape intermédiaire possible : push APNs normal « Ton coach t'appelle ».
- Visios de groupe ou enregistrement : SFU Cloudflare Realtime (étude, « Comment grandir »).
- Suivre chaque mois les Go TURN dans le tableau de bord Cloudflare (gratuit jusqu'à 1000 Go).

## 10. Tests

- SQL : `tests/sql/visio_test.sql` (droits, qui appelle qui, réponse, sonnerie, fenêtre, créneau, chevauchement,
  canaux Realtime, TURN, rôle retiré, blocage, lien rompu), `tests/sql/visio_rollback_test.sh`.
- Deno : `tests/deno/visio_turn.test.ts` (jeton, base avant Cloudflare, nettoyage, port 53, pannes, relais seul).
- Unitaires : `tests/unit/visio.mjs` (règles, machine d'états, appel complet entre deux faux appareils : offre, qualité,
  micro, caméra, reprise, arrière-plan, changer de caméra, page rechargée).
- E2E : `tests/test_visio.py` : raccrocher dans chaque phase des deux côtés (appel sortant qui sonne, annulé par l'app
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
6. **Build iOS** (TestFlight) : Info.plist, `MediaCaptureGate`, mode de fond audio. Tester sur un vrai iPhone :
   appel app ↔ site (Chrome et Safari), écran verrouillé pendant l'appel (le son tient-il ?), refus de la caméra.
7. App Store Connect : note d'examen (docs/REVUE_APPLE.md, section 2 et 6.9) ; App Privacy : rien à cocher de plus
   (voir plus bas) ; « What to Test ».
8. Site du coach : publié par le job `coach-web-deploy` une fois sur main (en-têtes `Permissions-Policy` et CSP).
9. `store/derniere-build.json` : ajouter `coach.visio-appel` et `coach.visio-planifiee` à l'approbation de la build.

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
trafic relayé) et le mode de fond `audio` à valider sur un vrai iPhone avant la soumission (sinon le retirer).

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
