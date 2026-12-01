# Le lendemain d'une build (ou d'une OTA) : la routine

État au 01/12/2026 : **routine écrite, rien n'est automatisé.** 15 minutes, le lendemain matin d'une build TestFlight
ou d'une mise à jour à chaud. Tout est **en lecture seule**.

Sources Apple (lues le 01/12/2026) : https://developer.apple.com/documentation/xcode/acquiring-crash-reports-and-diagnostic-logs,
https://developer.apple.com/documentation/appstoreconnectapi/beta-feedback-crash-submissions,
https://developer.apple.com/documentation/appstoreconnectapi/power-and-performance-metrics-and-logs.

## 1. Les plantages natifs (Swift : son, Live Activity, Santé, achats…)

Les erreurs JavaScript remontent par `error-report` ; les plantages **natifs** ne passent que par Apple.

- [ ] **App Store Connect › TestFlight › Retours › Plantages** : les plantages que les testeurs ont envoyés avec un
  commentaire (feuille « Envoyer un retour » après un plantage). Regarder la build, l'appareil, la version d'iOS.
- [ ] **Xcode › Window › Organizer › Crashes** (si tu as un Mac sous la main) : les rapports regroupés par signature, pour
  TestFlight et l'App Store. Les testeurs TestFlight les envoient toujours, quels que soient leurs réglages de partage.
  Apple ne donne pas de délai dans sa doc actuelle : compter jusqu'à un jour, d'où le lendemain. Ne passent **pas** par
  là : arrêts par le chien de garde (watchdog), manque de mémoire (jetsam), surchauffe.
- [ ] **Sans Mac : l'API d'App Store Connect.** Le client existe déjà (`~/.config/apple/asc.py`, clé Admin rangée à côté) :

  ```sh
  # Plantages envoyés par les testeurs TestFlight (avec commentaire et journal)
  python3 ~/.config/apple/asc.py GET "/v1/apps/6823561962/betaFeedbackCrashSubmissions?limit=20"
  python3 ~/.config/apple/asc.py GET "/v1/betaFeedbackCrashSubmissions/<id>/crashLog"
  # Signatures de plantage et de blocage d'une build (versions App Store, utilisateurs qui partagent leurs analyses)
  python3 ~/.config/apple/asc.py GET "/v1/builds/<id de la build>/diagnosticSignatures"
  python3 ~/.config/apple/asc.py GET "/v1/diagnosticSignatures/<id>/logs"
  # Lancement, blocages, mémoire, batterie par build
  python3 ~/.config/apple/asc.py GET "/v1/builds/<id de la build>/perfPowerMetrics"
  ```

  Id de la build : `python3 ~/.config/apple/asc.py GET "/v1/builds?filter[app]=6823561962&sort=-uploadedDate&limit=3"`.
  Les diagnostics et métriques concernent surtout l'**App Store** : avant la sortie, la source utile est
  `betaFeedbackCrashSubmissions`. Ces appels n'ont pas été essayés : à valider au premier usage.
- [ ] Proposition (non faite) : un petit script `scripts/plantages-asc.py` qui enchaîne ces appels pour la dernière build
  et rend un tableau « signature, nombre, appareils, première date ». À écrire si la routine devient quotidienne.

## 2. Les erreurs JavaScript (`error_reports`)

- [ ] `node scripts/erreurs-prod.mjs --jours 1` puis `--version <build du jour>` (`docs/ERREURS_PROD.md`).
- [ ] Une erreur **nouvelle** sur la build du jour, ou plus de 10 occurrences : ouvrir la pile (fichier, ligne), la
  reproduire, corriger par la voie rapide (`docs/BUILD.md`).
- [ ] Rien du tout alors que des testeurs ont ouvert l'app : vérifier que `error-report` répond (la remontée se coupe
  d'elle-même au premier refus, jusqu'au lancement suivant).

## 3. Le serveur

- [ ] Tableau de bord Supabase › Edge Functions : erreurs 4xx et 5xx de la nuit, surtout `verify-purchase`,
  `appstore-notify`, `delete-account`.
- [ ] Logs de l'API (Logs › API) : pics de 401 ou de 500 après la publication.
- [ ] La sauvegarde de la nuit est verte : `gh run list -R Maxencedlff/Muscu -w sauvegarde-base.yml -L 1`.

## 4. Qui a reçu la nouvelle version

Lecture seule, éditeur SQL :

```sql
-- Version du contenu de l'app vue par compte (profiles.doc.appVersion, js/data/sync.js:158)
select doc->>'appVersion' as version, count(*) from public.profiles
where (doc->>'appSeenAt') is not null group by 1 order by 2 desc limit 10;
```

- [ ] La version du jour monte. Une OTA n'atteint que les builds de **même empreinte native** (`docs/BUILD.md`) : si elle
  ne monte pas, c'est peut-être la build qui manque, pas l'OTA.
- [ ] Anciennes builds qui synchronisent encore sans `my_access()` (à faire tomber à zéro avant d'allumer le verrou,
  `docs/PAYANT_V1.md`, « Builds déjà installées »).

## 5. Le chronomètre de vitesse réelle (« option 3 »)

### Ce qui existe

- **Aucun chronomètre dans l'app.** Vérifié dans le code le 01/12/2026 : pas de `performance.mark`, pas de mesure du
  démarrage ni des touchers ; les `performance.now()` de `js/` ne servent qu'aux animations (`recap.js`, `body-zoom.js`,
  `vivant.js`). La branche `a11y-perf` (fusionnée) a rendu l'app plus rapide avec un long historique, sans rien mesurer
  sur l'iPhone.
- **Sur le PC** : l'option `--perf` de verif_ui (WebKit et Chromium). Elle ne ralentit pas WebKit comme un iPhone : ce
  ne sont pas de vrais temps d'iPhone.
- **Chez Apple** : métriques de lancement et de blocages (`perfPowerMetrics`, Organizer › Metrics), seulement pour les
  utilisateurs qui partagent leurs analyses, surtout en version App Store, avec du retard.

### Ce qu'il faudrait (proposition, rien n'est écrit)

Un module `js/data/chrono.js`, local d'abord :
- **Démarrage** : du début du chargement de la page (`performance.timeOrigin`) au premier affichage utile de l'accueil
  (`performance.mark('accueil-pret')` posé par le routeur). Le temps natif avant la vue web (lancement de Capacitor)
  n'est pas visible en JavaScript : il viendrait de MetricKit (`MXAppLaunchMetric`), donc d'une build.
- **Touchers lents** : pour chaque toucher (`pointerup` puis le prochain affichage, `requestAnimationFrame` + `setTimeout`),
  noter ceux de **plus de 200 ms**, avec l'écran et l'action (`data-action`), jamais le contenu.
- **Changement d'écran** : temps du routeur entre la demande et l'affichage.
- **Stockage** : les 200 dernières mesures dans `localStorage`, rien n'est envoyé. Aucun nouveau traitement de données,
  donc rien à changer dans `privacy.html` ni dans les étiquettes d'Apple.
- **Écran caché** : par exemple sept touchers sur le numéro de version dans les Réglages, écran « Vitesse » : médiane et pire valeur du
  démarrage, liste des touchers lents, bouton « Copier » pour te les envoyer.
- Passe par une **OTA** (JavaScript seulement), outil sans effet visible pour l'utilisateur (règle 2.5.2, comme
  `error-report`).
- Plus tard, si utile : remontée anonyme et facultative (comme `error-report`), qui demanderait alors une mise à jour de
  la politique de confidentialité.

Routine, une fois le chronomètre en place :
- [ ] Le lendemain d'une build : ouvrir l'écran « Vitesse » sur ton iPhone, comparer la médiane du démarrage et le nombre
  de touchers lents à la build d'avant. Plus de 20 % plus lent : chercher avant de publier plus loin.

L'**option 2** (simulateur iOS sur un runner macOS de GitHub, XCUITest) reste possible, mais les minutes macOS comptent
10 fois en dépôt privé.

## Ce qui demande ton feu vert

1. Écrire le chronomètre (option 3) et son écran caché, puis le publier par OTA.
2. Écrire le script `plantages-asc.py`.
