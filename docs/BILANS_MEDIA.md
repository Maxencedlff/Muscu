# Vidéo et message vocal dans un bilan

Demande validée par Maxence (30/11/2026) : dans un bilan, l'élève joint une **courte vidéo** (une exécution, 60 s au
plus) et un **message vocal** pour son coach. Le coach les voit et les écoute dans l'app (iPhone et iPad) et sur
coach.mdlf.app. Branche `bilans-media`. **Rien n'est appliqué, publié ni déployé** : migration, fonction serveur,
site, OTA et build attendent le feu vert de Maxence.

Contexte : docs/PHOTOS_BILAN.md (chiffrement des photos de bilan, clé du coach), docs/PHOTOS_WEB.md (ordinateur relié),
docs/BILANS.md (bilans configurables), docs/COACH_IPAD.md (mode grand écran).

## Contrat

### Chiffrement : celui des photos de bilan, tel quel

| Élément | Valeur |
|---|---|
| Clé du coach | La paire ECDH P-256 des photos de bilan (`coach_photo_keys`) : rien de nouveau à créer ni à relier. Un coach qui reçoit déjà les photos reçoit aussi les vidéos et les vocaux ; sur ordinateur, l'ordinateur relié (docs/PHOTOS_WEB.md) les ouvre aussi. |
| Clé d'un fichier | Paire ECDH éphémère par fichier, HKDF-SHA-256 (sel : clé éphémère ‖ clé du coach, info `mdlf-checkin-media-v1`), AES-GCM 256, IV de 96 bits neuf. |
| Données liées (AAD) | `mdlf-checkin-media-v1|id|élève|coach|key_id|bilan|kind|duration_ms` : le serveur ne peut ni déplacer un fichier vers un autre bilan, un autre élève ou un autre coach, ni changer sa sorte ou sa durée affichée. |
| Métadonnées | Vidéo : réencodée sur l'iPhone (H.264, 720p, sans piste de métadonnées), puis `mp4Scrub` neutralise en JavaScript toute boîte `udta`, `meta`, `uuid` restante (renommée `free`, contenu mis à zéro, décalages intacts) ; le coach refait la vérification (`mp4MetaFree`) après déchiffrement. Vocal : AAC dans un M4A, même nettoyage. |

### Sortes et bornes (client et serveur)

| | Vidéo (`video`) | Vocal (`voice`) |
|---|---|---|
| Format | `video/mp4` H.264 High, côté long 1280 px, 2 Mbit/s, 30 i/s, son AAC 64 kbit/s mono | `audio/mp4` AAC 48 kbit/s mono, 22,05 kHz |
| Durée | 1 à 60 s (`duration_ms` 1000 à 60000) | 1 à 120 s (1000 à 120000) |
| Taille du clair | 20 000 000 octets au plus | 2 000 000 octets au plus |
| Fichier chiffré (+16) | 32 o à 20 000 016 o | 32 o à 2 000 016 o |
| Par bilan | 2 | 1 |
| Par élève, chez ce coach | 24 | 24 |

Compartiment Storage **privé** `checkin-media` : `file_size_limit` 20 971 520 (20 Mio), `allowed_mime_types`
`application/octet-stream` seulement ; fichier à `<élève>/<id>`. Envois préparés : 20 par 24 h
(`private.rate_limit_window(me, 'checkin_media', 20, '24 hours')`).

### Serveur : `supabase/migrations/20261130020000_bilans_media.sql`

Table `public.checkin_media` :

```
id uuid PK (tiré par l'app), student_id, coach_id, request_id, key_id text, kind 'video' | 'voice', duration_ms int,
epk text, iv text, state 'pending' | 'ready', bytes int, created_at, sent_at
(student_id, coach_id) → coach_links on delete cascade
```

Bilan effacé (purge des 24 mois, retour arrière des bilans) et clé du coach changée ou effacée : **déclencheurs**
(`checkin_media_request_gone`, `checkin_media_key_gone`) plutôt que des clés étrangères, sur le modèle de
20261127040000 : les retours arrière des bilans (−22) et des photos (−7) restent lançables seuls. Même effet qu'une
cascade. Déclencheur après effacement : chemin en file dans `private.checkin_media_trash`. RLS sans politique, aucun GRANT.
Interrupteur `app_config.checkin_media_on`, **éteint à l'installation** (`false`, audit RSSI B1 : la production est sur
le plan gratuit de Supabase ; voir « Allumer la fonction »). Déclaration « 18 ans ou plus » :
`coach_photo_adults` (celle des photos de bilan), exigée pour les deux sortes.

| RPC | Qui | Rend / règles |
|---|---|---|
| `student_media_state()` | élève | `{ coach, enabled, ready, adult, key: { key_id, public_key } \| null, limits: { video: { per_request: 2, max_ms: 60000, max_bytes: 20000000 }, voice: { per_request: 1, max_ms: 120000, max_bytes: 2000000 }, total: 24 }, media: [{ id, request_id, kind, duration_ms, bytes, sent_at }], removed: [{ id, request_id, kind, duration_ms, removed_at }] }` (prêts et fichier encore présent, chez mon coach actuel, du plus récent ; `removed` : supprimés par le coach) |
| `student_media_prepare(media uuid, request uuid, kind text, key_id text, duration_ms int, epk text, iv text)` | élève | `{ id, path }` ; `not_found` (pas de coach, bilan pas à moi, d'un autre coach, blocage), `disabled`, `not_ready` (coach sans clé ou plus coach), `key_changed`, `not_adult`, `closed` (bilan déjà envoyé ou fermé), `invalid_media`, `too_many` (par bilan, par élève), `rate_limited` |
| `student_media_commit(media uuid)` | élève | `{ id, request_id, kind, duration_ms, bytes, sent_at }` ; bilan envoyé ou fermé depuis la préparation : `closed` ; fichier présent au bon chemin, 32 o au maximum de sa sorte (+16), sinon `not_uploaded` ; préparation de plus d'une heure : `not_found` ; déjà prêt : même réponse |
| `student_media_remove(media uuid)` | élève | silencieux, jamais limité, même éteint |
| `coach_checkin_media(student uuid)` | coach | `{ media: [{ id, path, request_id, kind, duration_ms, epk, iv, key_id, bytes, sent_at }] }` : prêts, de **bilans envoyés** (`answered_at` non nul), pour ma clé actuelle ; `not_found`, `disabled` |
| `coach_media_hide(media uuid)` | coach | « Supprimer » : efface un fichier reçu (comme un retrait) et laisse un avis à l'élève (`checkin_media_removed`) ; `not_found` si plus coach |
| `srv_checkin_media_purge_claim(n)` / `srv_checkin_media_purge_done(paths)` | clé serveur | file de purge, comme les photos ; le tour efface aussi les envois pas aboutis (plus d'une heure) et les fichiers d'un bilan fermé sans avoir été envoyé |

Politiques de `storage.objects` (schéma `checkin_media_rls`, non exposé) : INSERT seulement sur le chemin d'un envoi
préparé par l'élève lui-même il y a moins d'une heure ; SELECT sur son dossier, ou pour le coach destinataire, encore
coach, d'un fichier prêt d'un bilan envoyé ; DELETE sur son dossier ; aucune UPDATE.

Effacement (« même durée que les photos ») : retrait par l'élève, effacement par le coach, lien rompu, compte supprimé,
clé du coach changée, interrupteur sans effet sur le retrait ; en plus, avec le bilan lui-même (purge des bilans à 24
mois, `private.checkin_purge`) et avec un bilan fermé sans être envoyé.

### Natif : `ios/App/App/CheckinMediaPlugin.swift` (`MdlfCheckinMedia`, **build**)

| Méthode | Rend |
|---|---|
| `status()` | `{ camera, microphone }` : `authorized` \| `denied` \| `restricted` \| `notDetermined` |
| `pickVideo({ source: 'camera' \| 'library', maxSeconds })` | `{ path, durationMs, bytes, width, height, mime: 'video/mp4' }` ; sélecteur système (`UIImagePickerController`, hors processus, découpe intégrée au-delà de `maxSeconds`), puis réencodage (AVAssetReader → AVAssetWriter). Rejets `CANCELED`, `DENIED`, `TOO_BIG`, `FAILED`, `BUSY`. |
| `startVoice({ maxSeconds })` | `{ started: true }` ; `AVAudioRecorder` AAC ; rejets `DENIED`, `BUSY`, `FAILED` |
| `stopVoice()` | `{ path, durationMs, bytes, mime: 'audio/mp4' }` |
| `cancelVoice()` | `{}` : fichier effacé |
| `discard({ path })` | `{}` : efface un fichier rendu (seulement dans le dossier temporaire du module) |
| événements | `voiceLevel` `{ level }` (0 à 1, 10 par seconde), `voiceEnded` `{ reason: 'limit' \| 'interrupted' }` |

Le fichier est lu par la vue web (`Capacitor.convertFileSrc(path)` puis `fetch`), chiffré, envoyé, puis effacé
(`discard`). Rien n'est écrit dans Photos.

## Choix et pourquoi

| Question | Décision | Pourquoi |
|---|---|---|
| Où dans le bilan | Une rubrique « Pour <coach> » dans **chaque** bilan, pas un nouveau suivi du modèle | Rien à changer aux modèles du coach ni à la validation des réponses (`checkin_item_ok`, `checkin_value_ok`) ; le fichier est rattaché au bilan par sa propre table. Un coach qui ne veut pas de vidéos n'active pas la réception des photos. |
| Chiffrement | Celui des photos de bilan, avec la **même clé du coach** et une info HKDF à part | Rien de nouveau pour le coach (clé, Face ID, ordinateurs reliés) ; le domaine séparé empêche de faire passer un chiffré de photo pour une vidéo (test unitaire). |
| Quand le coach voit | Seulement les bilans **envoyés** (`answered_at`) | « Rien ne part avant Envoyer », comme les réponses : l'élève peut joindre, retirer, refaire avant. |
| Taille | Vidéo réencodée sur l'iPhone (H.264 High, 1280 px, 2 Mbit/s, 30 i/s ; AAC 64 kbit/s) ; vocal AAC 48 kbit/s | 60 s ≈ 15,5 Mo, 2 min de vocal ≈ 0,7 Mo. H.264 plutôt que HEVC : lu par tous les navigateurs du coach (Chrome et Firefox sous Windows ne lisent pas toujours HEVC). |
| Métadonnées | `writer.metadata = []` côté natif, puis `mp4Scrub` en JS (boîtes `udta`, `meta`, `uuid` renommées `free` et vidées, sans décaler les index), vérifié par `mp4MetaFree` avant l'envoi et après le déchiffrement | Défense en profondeur, comme `jpegMetaFree` pour les photos ; testé sur une vraie vidéo ffmpeg avec un lieu QuickTime. |
| Enregistrement du vocal | **Toucher pour démarrer, toucher pour arrêter** (pas « maintenir ») | Maintenir demanderait d'agir au pointerdown, interdit dans l'app (un seul toucher sur iOS, VoiceOver) ; durée et niveau visibles, réécouter et Refaire avant de joindre. |
| Choix de la vidéo | `UIImagePickerController` (caméra ou photothèque, hors processus) ; sur **iPad**, photothèque dans une **fenêtre surgissante** (popover), caméra en plein écran | Sélecteur système : aucun accès à la photothèque entière, découpe d'iOS au-delà de 60 s, pas d'autorisation Photos à demander. La documentation d'Apple (UIImagePickerController, « On iPad… ») : photothèque « Must use a popover » (sinon exception), caméra « Use full screen ». Fermée d'un toucher à côté : `presentationControllerDidDismiss` rend `CANCELED`. |
| Préparation | « Préparation de la vidéo… » (bouton occupé, annonce VoiceOver) **avant** l'appel au module, qui choisit puis réencode ; `BUSY` dit à part | Au retour du sélecteur, le réencodage prend quelques secondes sans écran natif : rien ne doit sembler figé. |
| Micro Bluetooth | `.allowBluetoothHFP` (nouveau nom d'`.allowBluetooth`, déprécié dans le SDK d'iOS 26) | Même option, nom actuel. |
| Fichier supprimé par le coach | Une ligne dans le bilan de l'élève (« Vidéo · 0:42, Supprimée par alex le … ») ; table `checkin_media_removed` (sorte, durée, bilan, date, rien du fichier), effacée avec le bilan et le lien | L'élève sait pourquoi son fichier n'est plus là. |
| Fichier effacé du stockage par l'élève (API, sa politique DELETE) | La ligne prête sans fichier n'est plus listée (élève et coach), aucun nouveau dépôt possible, la purge l'efface | Sondes de l'audit RSSI (P2), reprises dans `tests/sql/bilans_media_test.sql`. |
| Validation après l'envoi du bilan | `student_media_commit` refuse `closed` | Rien ne se joint à un bilan déjà envoyé (sonde P1). |
| Clé changée sur place | `checkin_media_key_gone` aussi `after update of key_id, coach_id` | Une clé modifiée par UPDATE efface ce qui était chiffré pour l'ancienne (sonde P3). |
| Pistes du MP4 | `mp4MetaFree` refuse toute piste dont le `hdlr` n'est ni `vide` ni `soun` | Une piste de métadonnées (`mebx`, `meta`) pourrait porter un lieu. |
| Après l'envoi | L'élève ne peut plus regarder son fichier (chiffré pour le coach seul) ; il voit sa sorte et sa durée et peut le retirer | Une copie lisible par l'élève demanderait une clé de l'élève : plus de surface pour peu de valeur. |
| Vocal de réponse du coach | **Plus tard** | L'élève n'a pas de clé : il faudrait lui en créer une (trousseau, Face ID, nouvel iPhone), comme au coach. Le coach répond par écrit (réponse du bilan, messages) en attendant. |
| iPad, mode grand écran | Comme les photos : le cadre isolé n'a pas la clé ; la section renvoie à l'app (fiche de l'élève, Face ID) ou à un ordinateur relié | Sur iPad hors mode grand écran, les écrans de l'app (`coach-media:UID`) marchent comme sur iPhone. `MDLF_COACH_HOST` pour les médias : piste suivante, avec celle des photos. |
| Lecture côté coach | Rien de déchiffré d'avance : « Regarder » / « Écouter » déchiffre CE fichier en `blob:` ; lecteur du système sans téléchargement ni image dans l'image ; fermé avec la session des photos | Un fichier de 15 Mo n'est déchiffré que s'il est lu ; la session se tient ouverte pendant la lecture (`timeupdate`). |

## Limites proposées et coût

Bornes (client, serveur, faux serveur, tests) : **2 vidéos de 60 s et 1 vocal de 2 min par bilan**, **24 vidéos et 24
vocaux par élève** chez son coach, 20 envois préparés par 24 h, 20 Mo par vidéo et 2 Mo par vocal (compartiment :
20 Mio par fichier).

Coût Supabase (tarifs de docs/PHOTOS_BILAN.md, sources [22] et [23] : plan Pro, 100 Go de stockage inclus puis
0,021 $ par Go et par mois ; 250 Go de sortie inclus puis 0,09 $ par Go) :

| Cas, bilan hebdomadaire | Envoyé par mois | Stocké au plafond (24 + 24) | Stockage au-delà du forfait | Sortie (coach qui lit une fois) |
|---|---|---|---|---|
| Courant : 1 vidéo de 30 s + 1 vocal de 1 min | ≈ 35 Mo | ≈ 195 Mo (atteint en 6 mois) | ≈ 0,004 $ par élève et par mois | ≈ 0,035 Go, dans le forfait |
| Maximum : 2 vidéos de 60 s + 1 vocal de 2 min | ≈ 137 Mo | ≈ 390 Mo | ≈ 0,008 $ par élève et par mois | ≈ 0,14 Go, dans le forfait |

Soit **moins d'un centime par élève et par mois**. 100 élèves au courant : ≈ 20 Go, dans les 100 Go du plan Pro
(0 $ de plus) ; 1 000 élèves : ≈ 195 Go, ≈ 2 $ par mois. **Sur le plan gratuit (1 Go), cinq élèves actifs suffisent à
le remplir** : la fonction s'allume d'abord sur le plan gratuit avec la garde du stockage, et demande le plan Pro dès
qu'elle sert vraiment (voir « Allumer la fonction »). Le plafond de 24 par sorte borne le pire cas ; au-delà,
l'élève retire d'anciens fichiers (ils partent aussi avec le bilan, au plus tard à 24 mois).

## Ce qui demande quoi

| Partie | Comment elle arrive |
|---|---|
| Migration `20261130020000_bilans_media.sql` | SQL, quand Maxence le dit, dans une transaction (`begin; … commit;`, éditeur SQL ou API de gestion), jamais `supabase db push` ; après les migrations des bilans (20261125010000, 20261127030000) et des photos (20261107000000), avant l'OTA et le site |
| Fonctions Edge | `coach-photos-purge` (purge aussi `checkin-media`) et `delete-account` (efface le dossier de l'élève dans `checkin-media`) à redéployer **après** la migration (`supabase functions deploy … --use-api`), `verify_jwt = false` inchangé ; la tâche pg_cron de la purge existe déjà |
| Avant la migration | Comme pour les photos : aucune politique du tableau de bord sur `storage.objects` qui s'ajouterait aux nôtres ; `checkin_media_rls` absent des schémas exposés (Data API) |
| App iPhone : module `MdlfCheckinMedia`, textes d'accès (micro, appareil photo, photothèque), manifeste de confidentialité | **BUILD iOS**, soumise à Apple, décrite dans la note d'examen (docs/REVUE_APPLE.md, section 2 et 6.9) ; jamais à chaud : `bilan.video-vocal` dans `features.json`, à ajouter à `store/derniere-build.json` à l'approbation. Une app d'avant le module ne propose rien (`available` faux). |
| App Store Connect, confidentialité | **Avant la build** : ajouter **Données audio** (Audio Data) ; garder **Photos ou vidéos** (description complétée) ; liées à l'identité, Fonctionnalité de l'app, pas de suivi (docs/revue/SOUMISSION.md, section 5) |
| privacy.html (FR et EN) | Paragraphes « Vidéo et message vocal dans un bilan » / « Video and voice message in a check-in » : publiés par le job `deploy` avec les pages juridiques, **avant** la build |
| Site du coach (lecteur, CSP `media-src blob:`) | Job `coach-web-deploy` de tests.yml, au push sur `main` une fois tous les tests verts : `npm run coach-web:build` (dist-coach/, en-têtes `_headers` tirés de `coach-web/vercel.json`, CSP comprise) puis Cloudflare Pages (projet `mdlf-coach`, coach.mdlf.app) ; donc à la fusion dans `main`, après la migration. Vérifié : `dist-coach/_headers` contient `media-src blob:` |
| Allumage | **Sur le plan gratuit de Supabase, avec la garde du stockage** (décision de Maxence du 30/11/2026, voir « Allumer la fonction ») : migration `20261201020000_alerte_stockage.sql` appliquée **avant** l'allumage ; passage au plan Pro prévu dès la première alerte. Tant qu'elle est éteinte, la build et le site ne proposent ni n'affichent rien de nouveau |
| Registre RGPD | Maxence : ajouter le traitement (vidéos et vocaux, données de santé possibles, consentement 9.2.a) au registre, et à l'AIPD des photos de bilan |

## Allumer la fonction (plan gratuit, avec la garde du stockage)

Décision de Maxence du 30/11/2026 : la fonction part dans la build 185 et s'allume **sur le plan gratuit** de Supabase
(1 Go de fichiers pour tout le projet : photos de profil, photos de bilan, vidéos et vocaux), protégée par une garde
automatique ; le **passage au plan Pro** (100 Go inclus) est prévu dès que la garde prévient.

### La garde : `supabase/migrations/20261201020000_alerte_stockage.sql`

Chaque nuit à 03:41 UTC, la tâche pg_cron `garde-stockage-quotidienne` lance `private.storage_quota_check()`, qui
additionne `metadata->>'size'` de tous les fichiers de `storage.objects` (tous compartiments) :

| Seuil (octets, puissances de 10) | Ce qui se passe |
|---|---|
| ≥ 700 000 000 (700 Mo) | Une ligne `StorageQuotaNear` dans `error_reports`, au plus une par jour. Rien n'est coupé. **Signal pour passer au plan Pro.** |
| ≥ 950 000 000 (950 Mo) | `checkin_media_on` passe à `false` tout seul (plus aucune nouvelle vidéo ni nouveau vocal : la place qui reste va aux photos de bilan), puis une ligne `StorageQuotaFull`, au plus une par jour. La coupure ne dépend pas de l'alerte (elle passe même si `error_reports` refuse la ligne). |

Les lignes ne portent **aucune donnée d'élève** : `kind` = `error`, le type dans `name` (`StorageQuotaNear`,
`StorageQuotaFull`), une phrase fixe dans `message` (sans chiffre, la table les refuse), `build` = `serveur`,
`platform` = `web`, comme les alertes du relais de la visio (`VisioQuotaTurn*`). Fonctions sans aucun droit pour
`anon`, `authenticated` ni `service_role`.

Limites, dites franchement :
- **une fois par jour** : un afflux dans la journée peut dépasser 950 Mo avant la tâche. Bornes qui le rendent peu
  probable : 20 envois préparés par élève et par 24 h, 20 Mo par vidéo ; au-delà de 1 Go, Supabase refuse les
  nouveaux fichiers (photos de bilan comprises) jusqu'au ménage ou au plan Pro ;
- **éteint = le coach ne voit plus les vidéos et vocaux déjà envoyés** (règle de l'interrupteur, voir « Éteindre la
  fonction ») : rien n'est effacé, tout revient au rallumage ;
- **personne n'est prévenu tout seul** : `error_reports` ne part ni par e-mail ni en notification. Maxence les voit en
  lançant `node scripts/erreurs-prod.mjs` (docs/ERREURS_PROD.md : après chaque OTA ou build, et dès qu'un testeur
  signale un plantage). Pour un coup d'œil direct : `select private.storage_quota_check();` dans l'éditeur SQL (rend
  la taille totale, sans rien écrire sous 700 Mo).

### Dans l'ordre

1. Migrations `20261130020000_bilans_media.sql` puis `20261201020000_alerte_stockage.sql` (après la visio,
   `20261201010000`), chacune dans une transaction ; vérifier la tâche : `select jobname, schedule from cron.job where
   jobname = 'garde-stockage-quotidienne';`.
2. Fonctions `coach-photos-purge` et `delete-account` redéployées.
3. Allumer, dans l'éditeur SQL (rôle `postgres`) :

```sql
update public.app_config set value = 'true'::jsonb, updated_at = now() where key = 'checkin_media_on';
select value from public.app_config where key = 'checkin_media_on';   -- true
```

Effet à la relecture suivante de l'app et du site (ouverture d'un bilan) ; aucune build ni OTA. Pour la revue d'Apple,
la build doit être examinée **allumée** (règle 2.5.19) : soumettre la build après l'allumage, ou dire dans la note
d'examen que la fonction est éteinte et ne pas la décrire. La migration de la garde ne rallume jamais l'interrupteur.

### Passage au plan Pro (prévu)

Au premier `StorageQuotaNear` (ou avant, dès quelques élèves actifs : environ cinq suffisent à remplir 1 Go, voir
« Limites proposées et coût ») : passer le projet au plan Pro dans le tableau de bord de Supabase, puis, si la garde
avait coupé, rallumer avec la requête ci-dessus. Les seuils de la garde restent ceux du plan gratuit : une fois au Pro,
les relever (nouvelle migration qui remplace `private.storage_quota_check`) ou retirer la garde
(`supabase/rollback/20261201020000_alerte_stockage_down.sql`), sinon elle couperait à 950 Mo sans raison.

## Éteindre la fonction

```sql
update public.app_config set value = 'false'::jsonb, updated_at = now() where key = 'checkin_media_on';
```

Éteint : plus d'ajout (`disabled`), le coach ne voit plus rien, l'élève retire encore ; la purge continue.

## Retour arrière

OTA et site d'avant, puis `supabase/rollback/20261130020000_bilans_media_down.sql` après avoir vidé le compartiment
`checkin-media` par l'API Storage (il refuse sinon). Il efface vidéos, vocaux et leur file, rien d'autre ; à défaire
**avant** les retours arrière des bilans (−22) et des photos (−7) si on les défait aussi. Ligne −32 de
supabase/rollback/ORDRE.md, vérifié par `tests/sql/bilans_media_rollback_test.sh` et `rollback_nuit_check.sh`. La garde
du stockage (−34, `20261201020000_alerte_stockage_down.sql`) se défait à part, avant ou sans les autres.

## Tests

- `node tests/unit/run.mjs` : `tests/unit/checkin-media.mjs` (MP4 : lieu, appareil, XMP neutralisés sans décalage ;
  chiffrement et données liées ; nettoyage ; parcours d'envoi avec faux serveur et faux module ; pont natif ; contrat
  avec le Swift, le projet Xcode et Info.plist ; chargement et CSP), `tests/unit/coach-photos-purge.mjs`.
- `bash tests/sql/run.sh` (`bilans_media_test.sql`, `alerte_stockage_test.sql`), `bash tests/sql/bilans_media_rollback_test.sh`,
  `bash tests/sql/alerte_stockage_rollback_test.sh`,
  `prod_order_test.sh`, `rollback_nuit_check.sh` ; `deno test tests/deno` (purge et suppression du compte).
- `python3 tests/test_bilans_media.py` : élève (iPhone SE et 13, sombre et clair), coach dans l'app, site du coach
  (Chromium 1440 px sombre, WebKit 820 px clair) ; faux serveur et faux module : `tests/fake_checkin_media.py`.
