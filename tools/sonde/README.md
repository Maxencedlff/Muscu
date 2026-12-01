# mdlf-sonde

Worker Cloudflare planifié (cron `*/5 * * * *`) qui surveille les sites et l'API de MDLF Training et
envoie un mail par **Email Routing** de Cloudflare quand une adresse tombe et quand elle revient.
Choisi à la place d'UptimeRobot (inscription protégée par un captcha, impossible à automatiser).
Contexte, limites et mise en service : `docs/SURVEILLANCE.md`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `logique.js` | Règles pures : cibles, jugement d'une réponse, compte des échecs, dédoublonnage, texte et MIME du mail |
| `worker.js` | Branchements Cloudflare : `fetch`, KV `ETAT`, binding `MAIL` (`send_email`), handler `scheduled` |
| `wrangler.toml` | Nom, cron, bindings. **Aucun secret** ; l'id du KV est mis par `deployer.sh` |
| `deployer.sh` | Crée le KV s'il manque et déploie avec `wrangler@3` |
| `sonde.test.mjs` | Tests Node : `node --test tools/sonde/` |

## Règles

- Chaque cible : `GET`, 10 s au plus, redirections suivies. Bonne si **code 200 et mot attendu** dans le
  corps (une page d'erreur servie en 200 est donc vue comme une panne).
- **Alerte après 2 échecs de suite** de la même adresse (une panne est signalée 5 à 10 min après son début).
- Pendant la panne : **un rappel par heure au plus**. Au retour : un mail « … répond de nouveau ».
  Un seul échec isolé ne donne aucun mail, ni à l'aller ni au retour.
- Plusieurs changements dans le même passage : **un seul mail** qui les liste.
- État : une clé `etat` dans le KV `mdlf-sonde-etat`, **écrite seulement quand elle change** (rien quand
  tout va bien ; le KV gratuit permet 1 000 écritures par jour, une panne en fait 12 par heure).
- Si l'envoi échoue, le nouvel état n'est pas gardé : le passage suivant refait le constat et réessaie.
- Pas de page publique : `workers_dev = false`, aucune route.

## Pourquoi le KV et pas le cache

La Cache API ne fait rien sur `*.workers.dev` et les Cron Triggers tournent sans cache
(https://developers.cloudflare.com/workers/cache/limitations/, exemple R2 de la doc Cache API) :
l'état serait perdu à chaque passage et les 2 échecs de suite jamais comptés. Sans KV, le Worker
s'arrête avec « KV ETAT absent » plutôt que d'alerter à tort.

## Mail

- Binding `send_email` nommé `MAIL`, limité à **une** adresse (`destination_address`), qui doit être une
  destination **vérifiée** d'Email Routing du compte : `maxdelafouch@gmail.com`, celle vers laquelle
  `contact@mdlf.app` est renvoyé. Changer d'adresse = la vérifier d'abord dans Email Routing.
- Expéditeur `sonde@mdlf.app`, MIME écrit à la main (texte brut UTF-8 en base64, sujet encodé RFC 2047).
- Sujets : « MDLF : coach.mdlf.app ne répond plus (depuis 10 min) », « MDLF : coach.mdlf.app répond de nouveau ».
- Indépendant de Supabase et de Resend : l'alerte part même si Supabase est tombé.

## Déployer

Jeton Cloudflare **à créer dans le tableau de bord** (My Profile › API Tokens › Create Token › Custom),
compte MDLF Training, permissions :

- Account › **Workers Scripts** › Edit
- Account › **Workers KV Storage** › Edit
- (facultatif, pour lire les destinations vérifiées) Account › **Email Routing Addresses** › Read

Le ranger dans `~/.config/mdlf/cloudflare_workers_token` (`chmod 600`), puis :

```sh
cd /mnt/c/Users/maxde/ppl-sonde
node --test tools/sonde/
tools/sonde/deployer.sh
```

Les jetons existants ne suffisent pas (vérifié le 01/12/2026) : `cloudflare_pages_token` liste les
Workers mais l'envoi d'un script est refusé (« No access to the specified resource »), et ni lui ni
`cloudflare_token` (DNS de la zone) n'ont accès au KV ni à Email Routing.

## Essai de l'alerte

```sh
tools/sonde/deployer.sh --essai https://mdlf.app/__sonde_test_404   # 6e cible qui renvoie 404
# attendre 2 passages (5 à 10 min), puis vérifier la boîte qui reçoit contact@mdlf.app
tools/sonde/deployer.sh                                              # retire la cible
```

Retirer la cible efface son état **sans mail de retour** (elle n'est pas « revenue », elle n'est plus
surveillée). Journaux : tableau de bord › Workers › mdlf-sonde › Logs (ou `npx wrangler@3 tail mdlf-sonde`).
