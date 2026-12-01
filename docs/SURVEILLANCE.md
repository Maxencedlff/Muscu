# Surveillance

État au 01/12/2026 (feu vert de Maxence : « oui global ») :
- Fonction `health` : **déployée** (répond `{"ok":true,…}` le 01/12/2026).
- Sondes extérieures : **Worker Cloudflare `mdlf-sonde`** (`tools/sonde/`), écrit et testé, **pas encore déployé** :
  aucun des jetons Cloudflare rangés ne peut créer un Worker (section « Sonde Cloudflare »). Il remplace
  UptimeRobot, dont l'inscription demande un captcha et ne peut donc pas être faite par script.
- Alerte « erreurs en hausse » : migration `20261203030000_erreurs_en_hausse.sql` écrite et testée, **pas appliquée** ;
  `alerte-admin` à redéployer avec.

## Ce qu'on veut savoir, et vite

1. Un des sites ne répond plus : **mdlf.app**, **coach.mdlf.app**, **ota.mdlf.app** (Cloudflare Pages, `docs/HEBERGEMENT.md`).
2. L'API Supabase ne répond plus (comptes, synchro, coach, achats).
3. Les erreurs de l'app grimpent d'un coup dans `error_reports` (après une OTA ou une build, `docs/ERREURS_PROD.md`).

Les points 1 et 2 demandent une **sonde extérieure** : un service ne peut pas se surveiller lui-même (si Supabase tombe,
une tâche planifiée dans Supabase tombe avec). Le point 3 se fait **dans Supabase**, avec la chaîne d'alerte qui existe
déjà (`alerte-admin` + Resend, `docs/ALERTE_MAIL.md`).

## Les adresses à sonder

| Sonde | Adresse | Réponse attendue | Existe ? |
|---|---|---|---|
| Site public | `https://mdlf.app/privacy.html` | 200, contient « MDLF Training » | oui (page déclarée à l'App Store) |
| Site du coach | `https://coach.mdlf.app/` | 200 | oui |
| Mises à jour à chaud | `https://ota.mdlf.app/manifest.json` | 200, JSON | oui. La racine `/` n'a rien à servir : sonder le manifeste |
| OTA, ancienne adresse | `https://mdlf-ota.vercel.app/manifest.json` | 200 | oui. **À garder tant que la build 133 est en usage** : elle ne lit que cette adresse |
| API Supabase (base) | `POST https://yopptmdjtnezmccdvaxf.supabase.co/rest/v1/rpc/ping`, en-tête `apikey` = clé publique | 200, une date | oui : `public.ping()` (`20261025000000_comptes.sql:65`), déjà appelée chaque jour par le cron Vercel (`ota-api/ping.js`) |
| API Supabase (fonctions Edge) | `GET https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health` | 200, `{"ok":true,…}` | **écrite, pas déployée** (voir plus bas) |

`ping()` prouve que la passerelle, PostgREST et la base répondent. Il ne dit rien des **fonctions Edge** (achats,
suppression du compte, alertes) : d'où la fonction `health`.

### Fonction `health`

- `supabase/functions/health/index.ts` (règles pures dans `health-policy.js`), `verify_jwt = false` dans `config.toml`.
  Vérifié le 01/12/2026 sur la production avec `error-report` : la passerelle laisse passer un appel **sans aucun en-tête**
  vers une fonction `verify_jwt = false` (405 de la fonction elle-même), donc une sonde extérieure peut l'appeler telle quelle.
- `GET` ou `HEAD` seulement (405 sinon, `OPTIONS` compris). **CORS fermé** : aucun `Access-Control-Allow-Origin`.
- **Une** requête légère : `public.ping()` (`select now()`, aucune table) avec la clé **publique**, 3 s au plus, résultat
  gardé 10 s (une rafale fait au plus 6 requêtes par minute à la base).
- Réponse : `200 {"ok":true,"db_ms":12,"at":"2026-12-01T10:00:00Z"}` ou `503 {"ok":false,"at":"…"}`. Ni secret, ni
  version, ni donnée, ni détail d'erreur. `Cache-Control: no-store`.
- Limites en mémoire : 30 appels par minute par adresse (empreinte salée, jamais gardée), 120 par minute pour
  l'instance, puis 429 sans toucher la base.
- Coût : une sonde toutes les 5 minutes = 8 640 appels par mois, sur 500 000 compris dans le plan gratuit (1,7 %).
- Tests : `tests/deno/health.test.ts` (200, 503 base en erreur ou injoignable, 405 et CORS, HEAD, cache, deux limites),
  `tests/deno/edge.test.ts`, `tests/unit/auth-guard.mjs` (anonyme, base touchée après la méthode et la limite).

**Déployer (fait ; pour un redéploiement) :**

```sh
cd /mnt/c/Users/maxde/ppl-training   # une fois la branche sauve-fichiers dans main
supabase functions deploy health --project-ref yopptmdjtnezmccdvaxf
curl -s https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health        # → {"ok":true,"db_ms":…,"at":"…"}
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health   # → 405
```
Puis `controle-supabase` (règle du dépôt après un déploiement).

## Les options comparées (vérifiées sur le web le 01/12/2026)

| | UptimeRobot (gratuit) | Better Stack Uptime (gratuit) | Cloudflare (gratuit) | GitHub Actions planifié |
|---|---|---|---|---|
| Sondes | **50** | **10** | Health Checks : **0** en gratuit (10 sur Pro). Reste un Worker lancé par Cron Trigger | autant qu'on veut dans un job |
| Fréquence | **5 min** | **3 min** | Worker : la fréquence du cron (1 min possible) | **5 min au mieux**, avec des retards, et des exécutions parfois sautées quand GitHub est chargé |
| Alertes | e-mail (SMS et appel listés ; 5 intégrations, le webhook semble réservé au plan Team) | e-mail, Slack | ce qu'on code : un e-mail par Email Routing (binding `send_email`) depuis le Worker | ce qu'on code : échec du job (e-mail de GitHub) ou Resend |
| Page de statut | oui | 1 page | non | non |
| Usage commercial | **autorisé** : « available for any use, including commercial and business use » (conditions du 26/05/2026) | non précisé sur la page des prix | autorisé | autorisé |
| Coût | **0 €**. Premier payant (Solo) : 9 €/mois en annuel | **0 €**. Payant : 21 $/mois en annuel par bloc de 50 sondes | **0 €** (Workers gratuits : 5 Cron Triggers, 100 000 requêtes par jour, 10 ms de CPU par exécution) | **0 €** en dépôt public. En dépôt privé : chaque job compte **au moins 1 minute** ; toutes les 5 min = 8 640 min par mois, au-delà des ~2 000 min gratuites |
| Point faible | intervalle de 5 min | 10 sondes seulement | **même fournisseur que les sites** : si Cloudflare tombe, la sonde tombe avec ; code à maintenir | dépôt public : planification coupée après 60 jours sans activité ; dépôt privé : trop cher en minutes |

Sources : https://uptimerobot.com/pricing/, https://uptimerobot.com/terms, https://betterstack.com/pricing,
https://betterstack.com/docs/uptime/check-frequency/, https://developers.cloudflare.com/health-checks/,
https://developers.cloudflare.com/workers/platform/limits/,
https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows,
https://docs.github.com/en/billing/reference/actions-runner-pricing.

Remarque : fin 2024, UptimeRobot avait réservé son plan gratuit à l'usage non commercial (rapporté par des tiers). Ses
conditions actuelles disent le contraire. À relire le jour où tu crées le compte.

## Solution retenue : un Worker Cloudflare planifié

**Décidé le 01/12/2026, à la place d'UptimeRobot** : l'inscription à UptimeRobot passe par un captcha, qu'on
ne contourne pas, donc impossible à faire par script. Un Worker
planifié sur le compte Cloudflare de MDLF Training se déploie entièrement en ligne de commande et coûte 0 €.

Ce qui avait fait écarter Cloudflare reste vrai et c'est **sa limite propre** : la sonde tourne chez le même
fournisseur que trois des sites. **Si Cloudflare tombe entièrement, la sonde tombe avec, et aucun mail ne part.**
Elle voit en revanche une panne de Pages seule, de Vercel (ancienne adresse OTA) et de Supabase, et son envoi
par Email Routing ne dépend ni de Supabase ni de Resend.

## Sonde Cloudflare (`mdlf-sonde`)

Code, tests et déploiement : `tools/sonde/` (README). Résumé :

- **Cron `*/5 * * * *`**, cinq cibles, `GET` avec 10 s de délai, bonne si **code 200 et mot attendu** :

| Cible | Adresse | Mot attendu |
|---|---|---|
| `mdlf.app` | `https://mdlf.app/privacy.html` | `MDLF Training` |
| `coach.mdlf.app` | `https://coach.mdlf.app/` | `MDLF Coach` |
| `ota.mdlf.app` | `https://ota.mdlf.app/manifest.json` | `"runtime"` |
| `mdlf-ota.vercel.app (build 133)` | `https://mdlf-ota.vercel.app/manifest.json` | `"runtime"` |
| `Supabase health` | `https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health` | `"ok":true` |

  Mots vérifiés le 01/12/2026 sur les vraies réponses. `rest/v1/rpc/ping` n'est pas sondé : `health` l'appelle.
- **Alerte après 2 échecs de suite** pour la même adresse (panne vue en 5 à 10 min), **un mail à la panne, un au
  retour, au plus un rappel par heure** ; plusieurs changements au même passage = un seul mail.
- **État** dans un KV Workers (`mdlf-sonde-etat`, gratuit), écrit seulement quand il change. Pas le cache : la
  Cache API ne fait rien sur `workers.dev` ni dans un Cron Trigger (doc Cloudflare, voir le README).
- **Mail** par le binding `send_email` d'Email Routing, de `sonde@mdlf.app` vers `maxdelafouch@gmail.com` (la
  destination vérifiée vers laquelle `contact@mdlf.app` est renvoyé), MIME écrit à la main, en français :
  « MDLF : coach.mdlf.app ne répond plus (depuis 10 min) », puis « MDLF : coach.mdlf.app répond de nouveau ».
- Pas d'appel à `alerte-admin` : l'intérêt est que l'alerte parte même quand Supabase est tombé, et cela éviterait
  de mettre le secret d'alerte dans le Worker.
- Coût : 288 passages par jour, 6 requêtes chacun, bien sous les limites gratuites (100 000 requêtes par jour,
  5 Cron Triggers, 1 000 écritures KV par jour).

### Ce qu'il manque pour la mettre en route

Un jeton Cloudflare avec **Workers Scripts › Edit** et **Workers KV Storage › Edit** (le README dit comment le
créer), rangé dans `~/.config/mdlf/cloudflare_workers_token`. Vérifié le 01/12/2026 : `cloudflare_pages_token`
liste les Workers mais l'envoi d'un script est refusé, et aucun jeton rangé n'a accès au KV ni à Email Routing.
Ensuite : `tools/sonde/deployer.sh`, puis l'essai (README : `--essai https://mdlf.app/__sonde_test_404`, attendre
2 passages, vérifier le mail de panne, redéployer sans la cible).

### Limites

- **Cloudflare entièrement en panne = plus de sonde et plus de mail** (même fournisseur que mdlf.app, coach et ota).
  Pour couvrir ce cas, il faudrait une sonde ailleurs (UptimeRobot ou Better Stack créé à la main).
- Les passages partent des centres de Cloudflare : une panne vue seulement depuis certains réseaux peut échapper.
- Une panne de moins de 5 à 10 minutes peut passer sans mail (choix voulu contre les fausses alertes).
- Pas de page de statut publique.
- Un seul destinataire ; en changer demande d'abord de le vérifier dans Email Routing.
- Les Cron Triggers peuvent avoir un léger retard ; ce n'est pas un service d'astreinte.

## Alerte « les erreurs grimpent » (dans Supabase, avec alerte-admin)

Écrite le 01/12/2026, **pas appliquée** : `supabase/migrations/20261203030000_erreurs_en_hausse.sql`.

### Règle

Une tâche pg_cron `erreurs-en-hausse` **toutes les 15 minutes** (`:07, :22, :37, :52`) lance `private.error_spike_check()` :
- elle additionne les occurrences (`hits`) de toutes les erreurs de l'app (build `serveur` exclue) et compare au total
  du passage précédent (`private.error_spike_state`) : la différence = **occurrences des 15 dernières minutes**. Les lignes
  purgées à 90 jours ne peuvent que la réduire : jamais de fausse alerte ;
- **plus de 50 occurrences en 15 minutes** → appel direct d'`alerte-admin` par pg_net (secret du coffre
  `admin_alert_secret`, comme le déclencheur `error_reports_admin_alert`). Pas de ligne dans `error_reports` : sa limite
  de 200 erreurs nouvelles par heure la refuserait pendant une vraie avalanche ;
- **au plus un e-mail par heure** (heure glissante) : `srv_admin_alert_claim('ErreursEnHausse')` ne rend le jeton qu'une
  heure après le dernier envoi, et la tâche n'appelle même pas la fonction avant. Les autres alertes gardent leur jeton du jour.
- E-mail : « MDLF : erreurs de l'app en hausse », « 180 erreurs de l'app en 15 minutes, dont 34 erreurs nouvelles,
  surtout sur la version 2026.12.02-abc1234. Lire : node scripts/erreurs-prod.mjs --jours 1. » Aucune donnée d'élève ;
  la version n'est recopiée que si elle a le format d'une build.

Seuil de départ, à revoir après deux semaines de vrais chiffres (`node scripts/erreurs-prod.mjs`) : une constante
(`threshold`) dans la fonction.

### Fichiers

- Migration `supabase/migrations/20261203030000_erreurs_en_hausse.sql`, retour arrière
  `supabase/rollback/20261203030000_erreurs_en_hausse_down.sql` (−36 dans `supabase/rollback/ORDRE.md`).
- `supabase/functions/alerte-admin/alert-policy.js` : `ErreursEnHausse` et son texte.
- Tests : `tests/sql/erreurs_en_hausse_test.sql` (droits, premier passage, seuil 50 / 51, build `serveur` exclue, sans
  secret, une par heure, rendu du jeton, purge, pg_net en panne), `tests/sql/erreurs_en_hausse_rollback_test.sh`,
  `tests/deno/alerte_admin.test.ts`.

### Appliquer (à faire par toi, dans cet ordre)

1. Redéployer `alerte-admin` (sinon elle refuse le nom, 400, et rien ne part) :
   `supabase functions deploy alerte-admin --project-ref yopptmdjtnezmccdvaxf`
2. Appliquer la migration dans l'éditeur SQL (ou `supabase db push`), puis vérifier :
   `select jobname, schedule from cron.job where jobname = 'erreurs-en-hausse';` → une ligne.
3. Premier passage à la main : `select private.error_spike_check();` → `{"called": false, …}` (il ne fait que noter le total).

Retour arrière : `supabase/rollback/20261203030000_erreurs_en_hausse_down.sql` dans l'éditeur SQL ; `alerte-admin` peut rester.

### Pourquoi pas la sonde pour ça

Une sonde extérieure ne lit pas la base sans une clé. Exposer un compteur d'erreurs sans authentification serait une
porte de plus ; la tâche pg_cron reste à l'intérieur.

## Mise en service (dans cet ordre)

- [ ] Branche `sauve-fichiers` dans `main`.
- [x] `supabase functions deploy health` (répond le 01/12/2026).
- [ ] Jeton Workers, `tools/sonde/deployer.sh`, puis l'essai de l'alerte (section « Sonde Cloudflare »).
- [ ] `supabase functions deploy alerte-admin`, puis la migration `20261203030000_erreurs_en_hausse.sql`.
- [ ] Après deux semaines : revoir le seuil de 50 et la fréquence des e-mails.
- [ ] Le jour où la build 133 n'est plus utilisée : retirer la cible `mdlf-ota.vercel.app` de `tools/sonde/logique.js`.
