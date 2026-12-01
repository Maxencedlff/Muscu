# Alerte par e-mail à Maxence

Feu vert de Maxence du 30/11/2026. Les alertes serveur qui demandent une action ne restent plus muettes dans
`error_reports` : chacune part par e-mail, **au plus une fois par jour et par type** (jour de Paris).

| Alerte (`error_reports.name`, build `serveur`) | Écrite par | Ce que dit l'e-mail |
|---|---|---|
| `StorageQuotaNear` | garde du stockage (`20261201020000_alerte_stockage.sql`, pg_cron 03:41 UTC) | « Stockage Supabase à 72 % (720 Mo sur 1 Go). Passe au plan Pro : supabase.com/dashboard › Billing. » |
| `StorageQuotaFull` | même garde, au-delà de 950 Mo | même ligne, vidéos et vocaux coupés, rallumer `checkin_media_on` après le passage au Pro |
| `VisioQuotaTurnNear` | `public.visio_turn_grant` (fonction `visio-turn`), à 80 % du plafond | relais à N % du plafond du mois (Go utilisés sur `VISIO_TURN_CAP_GB`) |
| `VisioQuotaTurn` | même fonction, au plafond | nouveaux appels refusés jusqu'au mois prochain |
| `AlerteEssai` | à la main, pour essayer la chaîne | objet « MDLF : essai de l'alerte automatique » |
| `ErreursEnHausse` (pas une ligne d'`error_reports` : appel direct) | `private.error_spike_check` (`20261203030000_erreurs_en_hausse.sql`, pg_cron toutes les 15 min, **pas appliquée**), plus de 50 occurrences en 15 min ; **au plus un e-mail par heure** | « 180 erreurs de l'app en 15 minutes, dont 34 erreurs nouvelles, surtout sur la version … » (`docs/SURVEILLANCE.md`) |
| `PurgeRgpd` | `private.rgpd_purge` (`20261203050000_rgpd_durees.sql`, pg_cron chaque heure, **pas appliquée**) : une étape de la purge a échoué (ligne `PurgeRgpd` d'`error_reports`, l'étape dans le message) ; au plus un e-mail par jour | « Une étape de la purge horaire des durées de conservation a échoué… » ; alerte-admin redéployée avec ce nom, sinon 400 et rien ne part |

Aucune donnée d'élève : seulement le nom de l'alerte et des sommes (octets du stockage, Go du relais).

## Chaîne

1. `error_reports` reçoit la ligne. Le déclencheur `error_reports_admin_alert` (migration `20261202010000_alerte_mail.sql`)
   appelle la fonction Edge `alerte-admin` par `pg_net`, en-tête `x-alerte-secret` lu dans le coffre
   (`vault`, nom `admin_alert_secret`), corps `{ "name": … }`. Il ne bloque jamais l'insertion et n'appelle pas si
   l'e-mail du jour est déjà parti.
2. `alerte-admin` vérifie le secret (`ADMIN_ALERT_SECRET`, temps constant), le nom, prend le jeton du jour
   (`public.srv_admin_alert_claim`, qui rend aussi les chiffres du moment) et envoie par Resend
   (`RESEND_API_KEY`, expéditeur `noreply@mdlf.app`, le même domaine que le SMTP de l'Auth) à `ADMIN_ALERT_EMAIL`.
   Envoi raté : jeton rendu (`srv_admin_alert_release`), la prochaine alerte du même nom repartira.

Limite connue : si `error_reports` refuse la ligne (200 erreurs par heure atteintes), pas de ligne, donc pas d'e-mail ;
la garde du stockage coupe quand même, et repasse le lendemain.

## Secrets (hors du dépôt)

- Fonction Edge : `ADMIN_ALERT_SECRET` (aléatoire, 48 caractères), `ADMIN_ALERT_EMAIL` (adresse de Maxence).
- Coffre de la base : `select vault.create_secret('<même valeur>', 'admin_alert_secret');`

## Essai

`insert into public.error_reports (kind, name, message, frames, build, platform) values ('error', 'AlerteEssai', 'essai de l alerte par e-mail', '[]', 'serveur', 'web');`
puis effacer la ligne. Un seul essai par jour (jeton du jour) ; pour en refaire un :
`delete from private.admin_alert_sent where name = 'AlerteEssai';`

## Tests et retour arrière

- `tests/deno/alerte_admin.test.ts` (fonction, textes), `tests/deno/edge.test.ts` (refus communs) ;
- `tests/sql/alerte_mail_test.sql` (droits, déclencheur, jeton du jour, chaîne depuis la garde du stockage) ;
- `tests/sql/alerte_mail_rollback_test.sh` ; retour arrière `supabase/rollback/20261202010000_alerte_mail_down.sql`.
