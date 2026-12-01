# Surveillance : PROPOSITION à valider

État au 01/12/2026 : **proposition, rien n'est branché.** Aucun compte créé chez un service de surveillance, aucune
fonction déployée, aucune migration appliquée. Tout ce qui suit attend ton feu vert.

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
| API Supabase (fonctions Edge) | `GET https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health` | 200, `{"ok":true}` | **non, à créer** (voir plus bas) |

`ping()` prouve que la passerelle, PostgREST et la base répondent. Il ne dit rien des **fonctions Edge** (achats,
suppression du compte, alertes) : d'où la fonction `health`.

### Fonction `health` à créer (proposition)

- `supabase/functions/health/index.ts`, `verify_jwt = false` dans `config.toml` (comme `error-report`).
- `GET` seulement. Fait **une** requête à la base avec la clé serveur (`select now()` par `public.ping`), mesure le temps,
  répond `200 {"ok":true,"db_ms":<n>}` ou `503 {"ok":false}`. Ne lit aucune donnée, ne rend aucun secret ni aucune version.
- Coût : une sonde toutes les 5 minutes = **8 640 appels par mois**, sur 500 000 compris dans le plan gratuit (1,7 %).
- Tests : `tests/deno/health.test.ts` (200, 503 base injoignable, 405 autre méthode). Règle du dépôt : test, puis
  `controle-supabase` après le déploiement.
- À vérifier sur un projet de test : qu'une fonction `verify_jwt = false` réponde **sans** en-tête `apikey`. Si la
  passerelle l'exige, les services gratuits qui n'envoient pas d'en-tête perso ne pourront sonder que `ping`.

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

- UptimeRobot : six sondes HTTPS (le tableau plus haut), toutes les 5 minutes, alerte par e-mail sur ton adresse.
  Il est indépendant de Cloudflare, de Supabase et de GitHub, il a assez de sondes pour la suite, et ses conditions
  autorisent l'usage commercial.
- Si tu veux 3 minutes et une page de statut publique : Better Stack gratuit fait l'affaire (10 sondes suffisent).
- Écartés : Cloudflare (la sonde tomberait avec les sites) et GitHub Actions (trop de minutes en dépôt privé, retards).
- Ordre de grandeur : une panne est vue en 5 à 10 minutes (deux sondes ratées de suite, réglage conseillé pour éviter
  les fausses alertes).

## Alerte « les erreurs grimpent » (dans Supabase, avec alerte-admin)

À condition que `error_reports` et `alerte-admin` soient en service (`docs/ERREURS_PROD.md`, `docs/ALERTE_MAIL.md`).

### Règle proposée

Une tâche pg_cron **toutes les 15 minutes** (`private.error_spike_check()`) compte, hors build `serveur` :
- les **erreurs nouvelles** de la dernière heure (`first_at > now() - interval '1 hour'`) ;
- les **occurrences** de la dernière heure (somme des `hits` des lignes touchées, `last_at > now() - interval '1 hour'`).

Elle alerte si **20 erreurs nouvelles ou plus** en une heure, ou **100 occurrences ou plus**. Seuils de départ, à revoir
après deux semaines de vrais chiffres (`node scripts/erreurs-prod.mjs`). Au plus un e-mail par jour (jeton du jour,
déjà en place).

### Ce qu'il faut écrire (rien n'est fait)

1. Migration (+ retour arrière + tests SQL, règles du dépôt) :
   - ajouter `ErreursEnHausse` à la liste de `srv_admin_alert_claim`, avec les chiffres du moment
     (`new_1h`, `hits_1h`, et la build la plus touchée) ;
   - `private.error_spike_check()` et sa tâche pg_cron.
   - **Piège** : `error_reports` refuse toute ligne au-delà de **200 erreurs nouvelles par heure**. Une alerte écrite dans
     `error_reports` pendant une vraie avalanche serait refusée, donc jamais envoyée. La fonction doit appeler
     `alerte-admin` **directement par pg_net** (même en-tête `x-alerte-secret` lu dans le coffre que le déclencheur
     `error_reports_admin_alert`), sans passer par une ligne.
2. `supabase/functions/alerte-admin/alert-policy.js` : ajouter `ErreursEnHausse` à `ALERT_NAMES` et son texte
   (« MDLF : erreurs de l'app en hausse », « 34 erreurs nouvelles et 180 occurrences en une heure, surtout sur la
   version 2026.12.02-abc1234. Lire : node scripts/erreurs-prod.mjs --jours 1 »). Aucune donnée d'élève, comme les autres.
3. `tests/deno/alerte_admin.test.ts` : le nouveau nom et son texte.

### Pourquoi pas UptimeRobot pour ça

Une sonde extérieure ne lit pas la base sans une clé. Exposer un compteur d'erreurs sans authentification serait une
porte de plus ; la tâche pg_cron reste à l'intérieur.

## Mise en service (après ton feu vert, dans cet ordre)

- [ ] Fonction `health` : écrite, testée, déployée (`supabase functions deploy health`).
- [ ] Compte UptimeRobot (gratuit) avec ton adresse ; les six sondes ; « 2 échecs de suite » avant l'alerte.
- [ ] Essai : mettre une sonde sur une adresse qui n'existe pas (`https://mdlf.app/sonde-essai-404`) et vérifier
  que l'e-mail arrive, puis la supprimer.
- [ ] Migration de l'alerte d'erreurs, puis `alerte-admin` redéployée.
- [ ] Essai de l'alerte : `select private.error_spike_check();` sur un projet de test avec des lignes factices
  (jamais en production).
- [ ] Le jour où la build 133 n'est plus utilisée : retirer la sonde `mdlf-ota.vercel.app`.

## Ce qui demande ton feu vert

1. Le choix du service : UptimeRobot (recommandé) ou Better Stack.
2. La création du compte, à ton nom, avec ton adresse e-mail.
3. La fonction `health` (nouvelle fonction Edge publique, sans donnée).
4. La migration de l'alerte « erreurs en hausse » et ses seuils de départ (20 nouvelles ou 100 occurrences par heure).
