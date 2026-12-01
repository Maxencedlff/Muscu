# Surveillance

État au 01/12/2026 (feu vert de Maxence : « oui global ») : **écrit et testé, rien n'est branché en production.**
- Fonction `health` : écrite et testée (`supabase/functions/health/`, `tests/deno/health.test.ts`), **pas déployée**.
- Alerte « erreurs en hausse » : migration `20261203030000_erreurs_en_hausse.sql` écrite et testée, **pas appliquée** ;
  `alerte-admin` à redéployer avec.
- UptimeRobot : compte et sondes **à créer ensemble** (pas à pas plus bas).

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
  vers une fonction `verify_jwt = false` (405 de la fonction elle-même), donc UptimeRobot peut la sonder tel quel.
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

**Déployer (à faire par toi, rien n'est déployé) :**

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
| Alertes | e-mail (SMS et appel listés ; 5 intégrations, le webhook semble réservé au plan Team) | e-mail, Slack | ce qu'on code : un e-mail par Resend depuis le Worker | ce qu'on code : échec du job (e-mail de GitHub) ou Resend |
| Page de statut | oui | 1 page | non | non |
| Usage commercial | **autorisé** : « available for any use, including commercial and business use » (conditions du 26/05/2026) | non précisé sur la page des prix | autorisé | autorisé |
| Coût | **0 €**. Premier payant (Solo) : 9 €/mois en annuel | **0 €**. Payant : 21 $/mois en annuel par bloc de 50 sondes | **0 €** (Workers gratuits : 5 Cron Triggers, 100 000 requêtes par jour, 10 ms de CPU par exécution) | **0 €** en dépôt public. En dépôt privé : chaque job compte **au moins 1 minute** ; toutes les 5 min = 8 640 min par mois, au-delà des ~2 000 min gratuites |
| Point faible | intervalle de 5 min | 10 sondes seulement | **même fournisseur que les sites** : si Cloudflare tombe, la sonde tombe avec ; code et secret Resend à maintenir | dépôt public : planification coupée après 60 jours sans activité ; dépôt privé : trop cher en minutes |

Sources : https://uptimerobot.com/pricing/, https://uptimerobot.com/terms, https://betterstack.com/pricing,
https://betterstack.com/docs/uptime/check-frequency/, https://developers.cloudflare.com/health-checks/,
https://developers.cloudflare.com/workers/platform/limits/,
https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows,
https://docs.github.com/en/billing/reference/actions-runner-pricing.

Remarque : fin 2024, UptimeRobot avait réservé son plan gratuit à l'usage non commercial (rapporté par des tiers). Ses
conditions actuelles disent le contraire. À relire le jour où tu crées le compte.

## Recommandation

**UptimeRobot gratuit pour les sondes, et une alerte maison dans Supabase pour les erreurs. Coût : 0 €.**

- UptimeRobot : cinq sondes Keyword (section « UptimeRobot, pas à pas »), toutes les 5 minutes, alerte par e-mail sur ton adresse.
  Il est indépendant de Cloudflare, de Supabase et de GitHub, il a assez de sondes pour la suite, et ses conditions
  autorisent l'usage commercial.
- Si tu veux 3 minutes et une page de statut publique : Better Stack gratuit fait l'affaire (10 sondes suffisent).
- Écartés : Cloudflare (la sonde tomberait avec les sites) et GitHub Actions (trop de minutes en dépôt privé, retards).
- Ordre de grandeur : une panne est vue en 5 à 10 minutes (deux sondes ratées de suite, réglage conseillé pour éviter
  les fausses alertes).

## UptimeRobot, pas à pas (à faire ensemble)

Toutes les sondes sont de type **Keyword** (gratuit) : UptimeRobot fait un `GET`, vérifie le code HTTP **et** la
présence d'un mot dans la réponse. Une page d'erreur de Cloudflare ou de Vercel servie en 200 est donc vue comme une
panne, ce qu'une simple sonde HTTP ne verrait pas.

### 1. Le compte (5 min)

1. https://uptimerobot.com › **Sign up**, plan **Free**, avec ton adresse e-mail. Relire au passage les conditions
   (usage commercial autorisé au 26/05/2026, voir plus haut).
2. Confirmer l'adresse (e-mail d'UptimeRobot). Elle devient le premier « Alert contact ».
3. *My Settings* › fuseau horaire **Europe/Paris**.

### 2. Les cinq sondes (2 min chacune)

Pour chacune : **+ New monitor** › *Monitor type* **Keyword** › remplir comme ci-dessous › *Alert contacts* : ton
e-mail › **Create monitor**.

| # | Friendly name | URL | Keyword | Alert when | Intervalle |
|---|---|---|---|---|---|
| 1 | `mdlf.app` | `https://mdlf.app/privacy.html` | `MDLF Training` | *Keyword not exists* | 5 min |
| 2 | `coach.mdlf.app` | `https://coach.mdlf.app/` | `MDLF Coach` | *Keyword not exists* | 5 min |
| 3 | `ota.mdlf.app` | `https://ota.mdlf.app/manifest.json` | `"runtime"` | *Keyword not exists* | 5 min |
| 4 | `OTA ancienne (build 133)` | `https://mdlf-ota.vercel.app/manifest.json` | `"runtime"` | *Keyword not exists* | 5 min |
| 5 | `Supabase health` | `https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health` | `"ok":true` | *Keyword not exists* | 5 min |

Mots vérifiés le 01/12/2026 sur les vraies réponses (titre de `privacy.html`, titre du site du coach, clé `runtime`
des deux manifestes, identiques). La sonde 5 attend le déploiement de `health` : la créer juste après.
Réglages communs : *Case sensitive* coché, délai (*Timeout*) **30 s**, et dans *Advanced* › notifier après **2 échecs
de suite** si le plan gratuit le propose (sinon une alerte à chaque échec : l'accepter, et l'ajuster après deux
semaines). Pas de sonde sur `rest/v1/rpc/ping` : il faut un `POST` et un en-tête `apikey`, que le plan gratuit ne
permet pas d'envoyer d'après la page des prix (à revérifier ce jour-là) ; `health` le remplace.

### 3. L'essai de l'alerte (10 min)

1. Créer une sonde 6 temporaire : Keyword, `https://mdlf.app/sonde-essai-404`, mot `MDLF Training`.
2. Attendre l'e-mail « Monitor is DOWN » (5 à 10 min), puis **supprimer** la sonde.
3. Noter ici la date de l'essai et le délai réel.

### 4. Plus tard

- Le jour où la build 133 n'est plus utilisée : supprimer la sonde 4.
- Si une page de statut publique est voulue : *Status pages* › une page avec les sondes 1, 2 et 5 (gratuit).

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

### Pourquoi pas UptimeRobot pour ça

Une sonde extérieure ne lit pas la base sans une clé. Exposer un compteur d'erreurs sans authentification serait une
porte de plus ; la tâche pg_cron reste à l'intérieur.

## Mise en service (dans cet ordre)

- [ ] Branche `sauve-fichiers` dans `main`.
- [ ] `supabase functions deploy health` puis les deux `curl` plus haut.
- [ ] Compte UptimeRobot, les cinq sondes, l'essai de l'alerte (section « UptimeRobot, pas à pas »).
- [ ] `supabase functions deploy alerte-admin`, puis la migration `20261203030000_erreurs_en_hausse.sql`.
- [ ] Après deux semaines : revoir le seuil de 50 et la fréquence des e-mails.
- [ ] Le jour où la build 133 n'est plus utilisée : retirer la sonde `mdlf-ota.vercel.app`.
