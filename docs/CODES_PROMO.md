# Codes promo du lancement (1.1)

Demande de Maxence (02/12/2026) : des campagnes de codes de réduction pour le lancement de la version payante (1.1). Outil : `tools/codes-promo/` (hors app). **Rien n'est créé chez Apple** : les abonnements ne sont pas encore soumis, on lance le script pour de vrai avec Maxence le jour de la 1.1.

Contrat du payant : `docs/PAYANT_V1.md`. Ce fichier ne change rien au serveur ni à l'app.

## La grille

Chaque code donne **d'abord l'essai gratuit de base, PUIS la remise du code**, dans cet ordre, puis le prix normal.

| Remise | Pratiquants | Coachs |
|---|---|---|
| 100 % | 20 | 10 |
| 75 % | 30 | 15 |
| 50 % | 50 | 20 |
| 25 % | 70 | 30 |
| 10 % | 85 | 40 |
| 5 % | 100 | 50 |
| **Total** | **355** | **165** |

- **Pratiquant** : 3 mois d'essai (l'offre de lancement déjà réglée sur `pro.monthly`), puis **6 mois** à la remise du code.
- **Coach** : 2 mois d'essai (l'offre de lancement des huit abonnements coach depuis le 17/11), puis **4 mois** à la remise du code. **À confirmer par Maxence** : ce choix vient de ses notes (« 4 mois + 2 mois »), par analogie. Pour le changer : `COACH.remise_mois` dans `tools/codes-promo/campagne.py`.

## Ce qu'Apple permet (doc lue le 02/12/2026)

Sur iOS, une réduction sur un abonnement doit passer par l'achat intégré (règle 3.1.1) : les **codes cadeaux maison** du serveur ne s'utilisent pas dans l'app iOS (voir `docs/PAYANT_V1.md`). L'outil d'Apple qui correspond, ce sont les **codes d'offre d'abonnement** (« offer codes »).

Sources :
- https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-offer-codes (page d'aide App Store Connect) ;
- l'API App Store Connect : `POST /v1/subscriptionOfferCodes` (attributs `customerEligibilities`, `offerEligibility`, `offerMode`, `duration`, `numberOfPeriods`, `autoRenewEnabled`, prix par pays), `POST /v1/subscriptionOfferCodeOneTimeUseCodes` (`numberOfCodes`, `expirationDate`, `environment`), `GET /v1/subscriptionOfferCodeOneTimeUseCodes/{id}/values` (les codes, en CSV) : https://developer.apple.com/documentation/appstoreconnectapi/subscription-offer-codes ;
- le rapport « Subscription Offer Redemption » : https://developer.apple.com/help/app-store-connect/reference/reporting/subscription-offer-redemption-report.

Ce que dit Apple, point par point :
- **Gratuit** : oui. Trois types de prix : *Free* (`FREE_TRIAL`), *Pay as you go* (`PAY_AS_YOU_GO`, un prix réduit à chaque période), *Pay up front* (`PAY_UP_FRONT`, un seul paiement).
- **Durée** : les durées d'Apple sont 3 jours, 1 semaine, 2 semaines, 1, 2, 3 ou 6 mois, 1 an. Un code gratuit prend **une** de ces durées (une seule période) ; un code payé chaque mois prend 1 mois × N périodes.
- **Pas de pourcentage** : Apple demande **un prix par pays**, choisi parmi ses paliers de prix, jamais « −25 % ». L'outil calcule le prix visé et prend le palier d'Apple juste en dessous.
- **Plusieurs paliers de remise** : oui, une offre par palier. Au plus **10 offres actives par abonnement** ; une offre ne se modifie plus une fois créée, et une offre désactivée ne se réactive pas (tous ses codes deviennent invalides).
- **Essai PUIS remise** : oui. À la question « l'offre de lancement ? », la réponse **Yes** (API : `STACK_WITH_INTRO_OFFERS`) donne : « Eligible customers will redeem your app's introductory offer first, then automatically renew to the offer they redeemed with the code. » La réponse **No** (`REPLACE_INTRO_OFFERS`) donne le code seul, sans essai.
- **Éligibilité** : *New* (jamais abonné à aucun produit du groupe), *Existing* (abonné en ce moment), *Expired* (ancien abonné). L'essai de lancement n'existe que pour un nouvel abonné : la grille prend donc **New** seulement.
- **Codes à usage unique** (« one-time use codes ») : générés par Apple, **lots de 500 à 25 000** (bac à sable : 10 à 10 000), **valables 6 mois au plus** (fin à minuit heure du Pacifique), **un code par offre et par client**. Saisie par une **URL d'Apple**, dans l'App Store, ou dans l'app.
- **Codes personnalisés** (« PRINTEMPS ») : un mot réutilisable jusqu'à une limite d'utilisations. **Écartés**, comme pour l'offre élève du 30/10 : un mot se recopie sur les réseaux, le premier venu le prend.
- **Quota** : 1 million de codes par app et par trimestre, tous abonnements confondus.
- **Conditions** : l'app doit être **« Prête à la vente »** ; un code peut mettre **jusqu'à une heure** avant de marcher ; rôle Account Holder, Admin, App Manager ou Marketing.

Les **offres promotionnelles** (signées par notre serveur, déjà utilisées pour « l'essai coach pour qui a déjà eu un essai ») ne conviennent pas ici : elles s'adressent à des personnes déjà abonnées ou anciennes abonnées, et l'app devrait savoir à qui les donner (il faudrait un code maison pour décider, ce que la règle 3.1.1 rend fragile).

## Comment la grille est reproduite

**30 offres** de codes, une par palier de remise et par abonnement mensuel :
- pratiquant : 6 offres sur `com.mdlf.training.pro.monthly` ;
- coach : 6 offres sur **chacun** des 4 paliers coach mensuels (`coach10`, `coach20` = 25 élèves, `coach30` = 50 élèves, `coachmax` = 100 élèves). Un code d'offre appartient à **un seul abonnement** : on donne au coach le code du palier d'élèves qu'il choisit. Il y a donc 4 piles de codes coach par remise, et on n'en distribue au total que le nombre de la grille (par exemple 10 codes à 100 %, toutes piles confondues).

Réglage de chaque offre (`tools/codes-promo/campagne.py`) :

| Remise | Mode | Durée | Avec l'essai | Ce que vit la personne |
|---|---|---|---|---|
| 5 à 75 % | `PAY_AS_YOU_GO` | 1 mois × 6 (pratiquant) ou × 4 (coach) | `STACK_WITH_INTRO_OFFERS` | essai, puis 6 (ou 4) mois au prix réduit, puis prix normal |
| 100 %, pratiquant | `FREE_TRIAL` | 6 mois | `STACK_WITH_INTRO_OFFERS` | 3 mois d'essai, puis 6 mois gratuits, puis prix normal (9 mois gratuits) |
| 100 %, coach | `FREE_TRIAL` | **6 mois d'un bloc** | `REPLACE_INTRO_OFFERS` | 6 mois gratuits, puis prix normal |

- **Pourquoi le 100 % coach remplace l'essai** : Apple n'a pas de durée gratuite de 4 mois. 2 mois d'essai + 4 mois gratuits = 6 mois gratuits, qui existent : un seul bloc de 6 mois **à la place** de l'essai donne exactement le même résultat. Effet de bord sans gravité : l'essai de lancement n'est pas consommé (Apple : « If they cancel and resubscribe at any point, they're still eligible to redeem an introductory offer »).
- Toutes les offres : éligibilité **New**, renouvellement automatique **allumé**, les 5 pays (FRA, BEL, CHE, CAN, USA).
- **Prix** : prix en cours de l'abonnement dans chaque pays × (1 − remise), tronqué au centime, puis le **palier d'Apple le plus haut qui ne dépasse pas** ce prix. La remise réelle est donc toujours **au moins** celle promise (par exemple 6,49 € à −50 % : visé 3,24 €, palier 3,19 €, soit −50,8 %). Le tableau complet est dans « Prix calculés ».
- **Noms des offres** (« Offer Reference Name », c'est aussi ce que lit le rapport de suivi) : `Lancement 1.1 <abonnement> -<remise> pct <mois> mois`, par exemple `Lancement 1.1 pratiquant -50 pct 6 mois`, `Lancement 1.1 coach25 -10 pct 4 mois`.
- **Lots** : 500 codes par offre (le minimum d'Apple), soit **15 000 codes** générés pour 520 personnes. Le surplus n'est jamais donné ; il expire avec le lot. 15 000 sur 1 million par trimestre : sans souci.
- **Expiration** : veille de « jour de création + 6 mois » (création le 02/12/2026 → codes valables jusqu'au 01/06/2027).

## Prix calculés (à blanc du 02/12/2026, prix lus chez Apple)

Prix payé chaque mois pendant la remise, et remise réelle. 100 % : gratuit. Relancer le script à blanc avant le lancement : si un prix de base change, ces prix changent aussi.

| Abonnement | Remise | France | Belgique | Suisse | Canada | États-Unis |
|---|---|---|---|---|---|---|
| pratiquant | 75 % | 1,59 € (−75,5 %) | 1,59 € (−75,5 %) | 1,20 CHF (−76,0 %) | 1,99 $ CA (−75,0 %) | 1,49 $ (−75,1 %) |
| pratiquant | 50 % | 3,19 € (−50,8 %) | 3,19 € (−50,8 %) | 2,50 CHF (−50,0 %) | 3,99 $ CA (−50,0 %) | 2,99 $ (−50,0 %) |
| pratiquant | 25 % | 4,79 € (−26,1 %) | 4,79 € (−26,1 %) | 3,70 CHF (−26,0 %) | 5,99 $ CA (−25,0 %) | 4,49 $ (−25,0 %) |
| pratiquant | 10 % | 5,79 € (−10,7 %) | 5,79 € (−10,7 %) | 4,50 CHF (−10,0 %) | 7,19 $ CA (−10,0 %) | 5,39 $ (−10,0 %) |
| pratiquant | 5 % | 6,09 € (−6,1 %) | 6,09 € (−6,1 %) | 4,70 CHF (−6,0 %) | 7,59 $ CA (−5,0 %) | 5,69 $ (−5,0 %) |
| coach10 | 75 % | 4,99 € (−75,0 %) | 4,99 € (−75,0 %) | 3,70 CHF (−75,3 %) | 6,19 $ CA (−75,2 %) | 4,49 $ (−75,0 %) |
| coach10 | 50 % | 9,99 € (−50,0 %) | 9,99 € (−50,0 %) | 7,50 CHF (−50,0 %) | 12,49 $ CA (−50,0 %) | 8,99 $ (−50,0 %) |
| coach10 | 25 % | 14,99 € (−25,0 %) | 14,99 € (−25,0 %) | 11,00 CHF (−26,6 %) | 18,49 $ CA (−26,0 %) | 13,49 $ (−25,0 %) |
| coach10 | 10 % | 17,99 € (−10,0 %) | 17,99 € (−10,0 %) | 13,50 CHF (−10,0 %) | 22,49 $ CA (−10,0 %) | 16,00 $ (−11,0 %) |
| coach10 | 5 % | 18,99 € (−5,0 %) | 18,99 € (−5,0 %) | 14,00 CHF (−6,6 %) | 23,49 $ CA (−6,0 %) | 17,00 $ (−5,5 %) |
| coach25 | 75 % | 9,99 € (−75,0 %) | 9,99 € (−75,0 %) | 7,50 CHF (−75,0 %) | 12,49 $ CA (−75,0 %) | 8,69 $ (−75,1 %) |
| coach25 | 50 % | 19,99 € (−50,0 %) | 19,99 € (−50,0 %) | 15,00 CHF (−50,0 %) | 24,99 $ CA (−50,0 %) | 17,49 $ (−50,0 %) |
| coach25 | 25 % | 29,99 € (−25,0 %) | 29,99 € (−25,0 %) | 22,50 CHF (−25,0 %) | 37,49 $ CA (−25,0 %) | 26,00 $ (−25,6 %) |
| coach25 | 10 % | 35,99 € (−10,0 %) | 35,99 € (−10,0 %) | 27,00 CHF (−10,0 %) | 44,99 $ CA (−10,0 %) | 31,49 $ (−10,0 %) |
| coach25 | 5 % | 37,99 € (−5,0 %) | 37,99 € (−5,0 %) | 28,50 CHF (−5,0 %) | 47,49 $ CA (−5,0 %) | 33,00 $ (−5,6 %) |
| coach50 | 75 % | 17,49 € (−75,0 %) | 17,49 € (−75,0 %) | 12,50 CHF (−75,0 %) | 19,99 $ CA (−75,0 %) | 14,99 $ (−75,0 %) |
| coach50 | 50 % | 34,99 € (−50,0 %) | 34,99 € (−50,0 %) | 25,00 CHF (−50,0 %) | 39,99 $ CA (−50,0 %) | 29,99 $ (−50,0 %) |
| coach50 | 25 % | 52,00 € (−25,7 %) | 52,00 € (−25,7 %) | 37,50 CHF (−25,0 %) | 59,99 $ CA (−25,0 %) | 44,99 $ (−25,0 %) |
| coach50 | 10 % | 62,99 € (−10,0 %) | 62,99 € (−10,0 %) | 45,00 CHF (−10,0 %) | 71,99 $ CA (−10,0 %) | 53,99 $ (−10,0 %) |
| coach50 | 5 % | 66,00 € (−5,7 %) | 66,00 € (−5,7 %) | 47,50 CHF (−5,0 %) | 75,99 $ CA (−5,0 %) | 56,99 $ (−5,0 %) |
| coach100 | 75 % | 29,99 € (−75,0 %) | 29,99 € (−75,0 %) | 22,50 CHF (−75,0 %) | 32,49 $ CA (−75,0 %) | 24,99 $ (−75,0 %) |
| coach100 | 50 % | 59,99 € (−50,0 %) | 59,99 € (−50,0 %) | 45,00 CHF (−50,0 %) | 64,99 $ CA (−50,0 %) | 49,99 $ (−50,0 %) |
| coach100 | 25 % | 89,99 € (−25,0 %) | 89,99 € (−25,0 %) | 67,00 CHF (−25,5 %) | 97,00 $ CA (−25,3 %) | 74,99 $ (−25,0 %) |
| coach100 | 10 % | 107,99 € (−10,0 %) | 107,99 € (−10,0 %) | 81,00 CHF (−10,0 %) | 116,99 $ CA (−10,0 %) | 89,99 $ (−10,0 %) |
| coach100 | 5 % | 113,99 € (−5,0 %) | 113,99 € (−5,0 %) | 85,00 CHF (−5,5 %) | 122,99 $ CA (−5,3 %) | 94,99 $ (−5,0 %) |

## Le script

`tools/codes-promo/creer_offres.py`, **à blanc par défaut** :

```
python3 tools/codes-promo/creer_offres.py                 # à blanc : lit Apple (GET seulement), liste les 30 offres et leurs prix
python3 tools/codes-promo/creer_offres.py --hors-ligne    # à blanc sans réseau
python3 tools/codes-promo/creer_offres.py --public coach  # un seul public
python3 tools/codes-promo/creer_offres.py --pour-de-vrai --sandbox   # 10 codes bac à sable par offre (essai avec Maxence)
python3 tools/codes-promo/creer_offres.py --pour-de-vrai  # LE JOUR DU LANCEMENT : demande de taper CREER
```

- À blanc, il vérifie aussi que l'essai réglé chez Apple sur chaque abonnement est bien celui de la grille (3 mois pratiquant, 2 mois coach) dans les 5 pays ; sinon **ALERTE**, et `--pour-de-vrai` refuse de continuer.
- Pour de vrai : crée l'offre (ou reprend celle du même nom déjà active), demande le lot de 500 (sauf s'il existe déjà), télécharge les codes. **Relançable sans risque** : rien n'est créé deux fois.
- La lecture complète des prix prend environ 2 minutes (800 paliers de prix par pays et par abonnement).
- Client : `~/.config/apple/asc.py` (clé Admin). Tests : `python3 -m unittest discover -s tools/codes-promo -p 'test_*.py'` (faux App Store Connect, aucun appel réseau, codes `FAUX…`).

**Les codes ne sont JAMAIS dans le dépôt.** Ils vont dans `~/.config/mdlf/codes/1.1/` (dossier 700, fichiers 600, écrits en 600 dès la création) :
- `<public>-<abonnement>-<remise>pct.production.csv` : les 500 codes du lot ;
- `<public>-<abonnement>-<remise>pct.a_distribuer.txt` : les N premiers (N = la grille) ;
- `…sandbox.csv` : les codes bac à sable ;
- `offres.json` : id Apple de chaque offre, remise, nombre à distribuer, date de fin, date de création (lu par le suivi).

## Côté app (vérifié le 02/12/2026, rien à changer)

- **« J'ai un code d'offre Apple »** ouvre bien la feuille d'Apple : `data-action="pay-apple-code"` → `accessRedeemCode()` (`js/data/access.js`) → `MdlfStore.redeemCode()` → `AppStore.presentOfferCodeRedeemSheet(in:)` (`ios/App/App/StorePlugin.swift`). Fermer la feuille n'est pas une erreur. Le code utilisé revient par l'écouteur `Transaction.updates` → `verify-purchase` → `entitlements`. Test : `tests/test_payant.py` (la feuille est ouverte une fois).
- **Caché tant que `paywall_on` est faux** (la 1.0) : `payUiHidden()` remplace Réglages › Abonnement et l'écran Formules par la seule ligne « Accès complet pendant le lancement ». Test : `tests/test_payant.py` (« App iOS, verrou éteint »).
- **Facile à trouver une fois le paiement allumé** : Réglages › Abonnement › « J'ai un code d'offre Apple » (2 touchers), et sur l'écran **Formules**, sous « Restaurer mes achats ». Il faut être connecté (l'écran Abonnement le demande d'abord).
- **Le plus simple pour la personne** : lui envoyer le **lien d'Apple** avec le code déjà rempli, `https://apps.apple.com/redeem?ctx=offercodes&id=6823561962&code=<CODE>`. Pas besoin de trouver le champ : l'App Store ouvre la feuille, montre le prix exact et les conditions. L'achat arrive dans l'app à son lancement suivant (`Transaction.updates`) et se rattache au compte connecté.
- **Ne jamais distribuer un code avant `paywall_on = true`** : le lien marche même quand l'app cache le champ. Utilisé pendant la 1.0, l'essai d'Apple commencerait pour rien.

## Suivi : combien de codes de chaque palier sont utilisés

`tools/codes-promo/suivi_codes.py`, lecture seule, lit le rapport d'Apple **Subscription Offer Code Redemption** (Sales and Trends, `GET /v1/salesReports`, `reportType=SUBSCRIPTION_OFFER_CODE_REDEMPTION`, `SUMMARY`, `DAILY`, version `1_0`). Colonnes du rapport : Date, App Name, App Apple ID, Subscription Name, Subscription Apple ID, **Offer Reference Name**, Offer Code (vide pour un code à usage unique), Territory, **Redemptions**.

```
python3 tools/codes-promo/suivi_codes.py --vendeur <numéro de fournisseur>
python3 tools/codes-promo/suivi_codes.py --depuis 2027-01-10 --jusqu-a 2027-02-10 --json
```

Il additionne les utilisations par offre, puis par palier (public, remise), avec le détail par palier coach, et signale **TROP** si un palier dépasse le nombre de la grille (un code donné deux fois, ou plus de codes distribués que prévu). Rapports gardés dans `~/.config/mdlf/codes/1.1/rapports/` (600).
- **Numéro de fournisseur** (« Vendor number ») : en haut de App Store Connect › Paiements et rapports financiers. L'écrire une fois dans `~/.config/apple/ids.env` (`APPLE_VENDOR_NUMBER=…`) : il n'y est pas encore.
- Un jour de retard (Apple publie le rapport d'un jour le lendemain). Un jour sans utilisation n'a pas de rapport (404, normal).
- Le rapport compte par offre, **pas par code** : on sait combien de codes à −50 % ont servi, pas lesquels. Pour savoir qui a reçu quel code, tenir la liste de distribution à côté (fichier privé, jamais dans le dépôt).
- Plus tard, côté serveur : la transaction signée d'un code d'offre porte `offerType = 3` et `offerIdentifier` = le nom de l'offre ; `verify-purchase` ne garde aujourd'hui que l'essai (`intro_offer`). Ajouter une colonne `offer_name` à `subscription_payments` donnerait le suivi dans la base, compte par compte. Pas fait : le rapport d'Apple suffit pour compter.

## Procédure de lancement, pas à pas (avec Maxence)

Avant le jour J :
1. Les abonnements sont **soumis et acceptés**, l'app 1.1 est **Prête à la vente** (sinon aucun code ne marche).
2. **Confirmer le choix coach** (2 mois d'essai + 4 mois de remise, et le 100 % coach en 6 mois d'un bloc). Changer `campagne.py` s'il le faut, relancer les tests.
3. `python3 tools/codes-promo/creer_offres.py` (à blanc) : relire les 30 offres, les prix des 5 pays, **aucune ALERTE**.
4. Écrire le numéro de fournisseur dans `~/.config/apple/ids.env`.

Essai en bac à sable (facultatif, recommandé) :
5. `python3 tools/codes-promo/creer_offres.py --pour-de-vrai --sandbox --public pratiquant` : **crée les 6 offres pratiquant pour de vrai** (elles servent ensuite en production : une offre est commune aux deux environnements) et 10 codes bac à sable chacune. Vérifier sur un iPhone de test, compte Sandbox : 3 mois d'essai, puis le prix réduit. Une offre mal réglée ne se corrige pas : la désactiver dans App Store Connect et changer le nom (`CAMPAGNE`) avant d'en recréer une.

Jour J :
6. Le verrou est allumé (`paywall_on = true`, voir `docs/PAYANT_V1.md` « Allumer le verrou »).
7. `python3 tools/codes-promo/creer_offres.py --pour-de-vrai` → taper `CREER`. 30 offres, 30 lots de 500, codes dans `~/.config/mdlf/codes/1.1/`.
8. Attendre **une heure** (délai d'Apple), puis tester un code de chaque public avec le lien `https://apps.apple.com/redeem?ctx=offercodes&id=6823561962&code=<CODE>`.
9. Distribuer : à chaque personne **un** code de `…a_distribuer.txt`, en lien d'Apple. Coach : le code du fichier de son palier d'élèves (`coach-coach10-…`, `coach-coach25-…`, `coach-coach50-…`, `coach-coach100-…`). Noter qui a reçu quel code (fichier privé).
10. Chaque semaine : `python3 tools/codes-promo/suivi_codes.py`.
11. Avant la date de fin (6 mois), relancer une campagne si besoin (nouveau nom de campagne dans `campagne.py` : une offre ne se prolonge pas).

## Ce que Maxence fait à la main dans App Store Connect

L'API fait tout le reste (offres, prix, lots, téléchargement des codes, rapport). À la main :
- **Soumettre les abonnements** et mettre l'app en vente (captures de revue, contrat Paid Apps : `docs/PAYANT_V1.md`, « Ce qui reste à faire par Maxence »).
- **Trouver le numéro de fournisseur** (Paiements et rapports financiers).
- **Désactiver** une offre ratée ou à arrêter : Apps › MDLF Training › Monétisation › Abonnements › groupe « MDLF Training Acces » › l'abonnement › Codes d'offre › l'offre › Désactiver. **Définitif**, tous ses codes deviennent invalides.
- Lire les utilisations à l'œil, si besoin : même écran, ou Tendances › Abonnements.
- Hors grille : un code isolé « à la main » se fait dans le même écran (Codes d'offre › + ou « Générer des codes »), mais le lot fait toujours au moins 500 codes.

## Limites

- **Seulement les nouveaux abonnés** : quelqu'un qui a déjà eu un abonnement du groupe (même son essai, même en particulier avant de passer coach) ne peut pas utiliser ces codes. Pour un coach dans ce cas, il y a déjà « l'essai coach pour qui a déjà eu un essai » (offre promotionnelle, `docs/PAYANT_V1.md`). Ajouter *Expired* plus tard reste possible (nouvelle offre), mais sans essai : la personne aurait la remise seule.
- **Mensuel seulement** : une offre appartient à un abonnement ; les codes souscrivent au mensuel. Après la remise, la personne peut passer à l'annuel dans ses réglages Apple.
- **Un code coach vaut pour un palier d'élèves** : à vérifier en bac à sable ce que devient la remise si le coach change de palier pendant les 4 mois (Apple ne le dit pas sur la page d'aide). Dans le doute, lui dire de choisir son palier avant d'utiliser le code.
- **Prix en paliers d'Apple** : la remise affichée par Apple est un prix, pas un pourcentage ; elle est parfois un peu plus forte que promis (−50,8 % au lieu de −50 %), jamais plus faible.
- **500 codes au moins par offre** : on en génère 15 000 pour 520 personnes. Les codes non distribués restent dans le fichier privé et expirent.
- **6 mois** de validité au plus : passé la date de fin, un code non utilisé ne marche plus.
- **Le suivi compte, il ne nomme pas** : le rapport d'Apple ne dit pas quel code à usage unique a servi.
- **Partage** : un code à usage unique ne sert qu'une fois, mais celui qui le reçoit peut le donner à quelqu'un d'autre. Le rapport le verrait seulement si un palier dépasse la grille.

## Android (Google Play), plus tard

Sources : https://support.google.com/googleplay/android-developer/answer/6321495 (codes promo) et https://support.google.com/googleplay/android-developer/answer/12154973 (offres), lues le 02/12/2026.
- Les **codes promo de Google Play** (à usage unique : 10 000 par trimestre et par abonnement ; personnalisés : 2 000 à 99 999 utilisations) ne donnent **qu'un essai gratuit de 3 à 90 jours**, pas de remise. Ils ne reproduisent donc pas la grille (ni les pourcentages, ni les 9 mois gratuits). Création dans la Play Console seulement (pas d'API décrite).
- La grille se reproduit avec des **offres d'abonnement** Google, une par palier et par forfait de base : phase gratuite (3 jours à 3 ans), puis phase à prix réduit répété (1 à 52 périodes), puis prix normal. L'éligibilité **« Developer determined »** (« You solely decide the business logic and determine eligibility in your app ») permet de les réserver à qui a reçu un code : le code serait alors un **code maison vérifié par notre serveur** qui débloque l'offre, le paiement restant chez Google Play. À concevoir quand Android ouvrira la vente (`docs/ANDROID.md`).
