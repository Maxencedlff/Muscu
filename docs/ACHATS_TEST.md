# Achats de test : la liste à suivre sur ton iPhone

État au 01/12/2026 : **document préparé, rien n'est lancé.** Aucun réglage du serveur n'a été changé.
Contrat des achats : `docs/PAYANT_V1.md`. Produits : ceux du dépôt (`supabase/functions/verify-purchase/purchase-policy.js`,
`ios/App/App/StorePlugin.swift`), aucun n'est inventé ici.

Sources Apple et Google lues le 01/12/2026 :
- renouvellements accélérés du Sandbox : https://developer.apple.com/help/app-store-connect/test-in-app-purchases/manage-sandbox-apple-account-settings
- réglages Sandbox sur l'iPhone : https://developer.apple.com/documentation/storekit/testing-in-app-purchases-with-sandbox
- renouvellements dans TestFlight : https://developer.apple.com/help/app-store-connect/test-a-beta-version/subscription-renewal-rate-in-testflight
- remboursements de test : https://developer.apple.com/documentation/storekit/testing-refund-requests
- codes d'offre : https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-subscription-offer-codes
- Google Play : https://developer.android.com/google/play/billing/test et https://support.google.com/googleplay/android-developer/answer/6062777

---

# Partie 1 : App Store (TestFlight et Sandbox)

## 0. À trancher avant de commencer (bloquant)

L'écran des formules ne s'affiche que si le serveur dit `paywall_on = true` (`paywallOn()`, `js/data/access.js:233`).
Ce réglage est **global** (`app_config.paywall_on`) : l'allumer en production allume le verrou pour tout le monde.
Sans lui, « Voir les formules » et « Voir les formules coach » n'apparaissent pas (`js/features/paywall-ui.js:540`).
Restent visibles même verrou éteint : « Gérer chez Apple », « Restaurer mes achats », « J'ai un code d'offre Apple ».

Trois façons de tester. **Il faut ton feu vert sur l'une d'elles.**

| Option | Ce qu'il faut | Risque |
|---|---|---|
| A. **Testeurs du verrou** (recommandée) | Une petite migration : une liste de comptes (`app_config.paywall_testers`) pour qui `my_access()` répond `paywall_on = true`, et le déclencheur `paywall_locked` aussi. Tout le monde reste verrou éteint. | Faible. Migration, retour arrière et tests SQL à écrire (pas faits). |
| B. Projet Supabase de test | Un projet jetable avec les migrations, les fonctions `verify-purchase` et `appstore-notify`, et une build TestFlight qui pointe dessus (autre URL et autre clé publique). | Lourd : une build à part, l'URL de notification Sandbox d'App Store Connect à changer le temps du test. |
| C. Verrou allumé en production pendant une fenêtre courte | `update public.app_config set value = 'true'::jsonb ...` puis `false`. | **Déconseillé** : tous les comptes sont verrouillés pendant la fenêtre, et les anciennes builds échouent à la synchro (`docs/PAYANT_V1.md`, « Builds déjà installées »). |

La suite suppose l'option A (ou B). Les requêtes SQL sont **en lecture seule** : éditeur SQL du projet, ou
`node scripts/erreurs-prod.mjs` pour le même accès en lecture.

## 1. Préparer (10 minutes, une fois)

- [ ] **Contrat Paid Apps** signé dans App Store Connect. Sans lui, StoreKit ne rend aucun produit (`missing`).
- [ ] Les **dix abonnements** sont « Prêts à soumettre » ou approuvés, dans le groupe `MDLF Training Acces` (id 22520671) :

| Formule | Mensuel | Annuel | Essai (offre de lancement) |
|---|---|---|---|
| Particulier | `com.mdlf.training.pro.monthly` | `com.mdlf.training.pro.yearly` | 3 mois |
| Coach 10 élèves | `com.mdlf.training.coach10.monthly` | `com.mdlf.training.coach10.yearly` | 2 mois |
| Coach 25 élèves | `com.mdlf.training.coach20.monthly` | `com.mdlf.training.coach20.yearly` | 2 mois |
| Coach 50 élèves | `com.mdlf.training.coach30.monthly` | `com.mdlf.training.coach30.yearly` | 2 mois |
| Coach 100 élèves | `com.mdlf.training.coachmax.monthly` | `com.mdlf.training.coachmax.yearly` | 2 mois |

  Offre promotionnelle « essai coach » (coach qui a déjà eu un essai) : `com.mdlf.training.<palier>.<période>.essai2mois`,
  sur les huit abonnements coach. Il n'existe aucun autre produit : `com.mdlf.training.access.gift` et
  `com.mdlf.training.lifetime` sont refusés par le serveur (`unknown_product`).
- [ ] **URL de notification** : App Store Connect › App › Informations sur l'app › Notifications du serveur App Store.
  Les **deux** champs (Production **et** Sandbox) pointent vers la fonction `appstore-notify`
  (`https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/appstore-notify`, version 2). Sans le champ Sandbox, aucun
  renouvellement, remboursement ni expiration de test n'arrive au serveur.
- [ ] Secrets de `verify-purchase` posés : `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY`, `APPLE_ISSUER_ID`. Sinon tout achat
  répond 503 `apple_api_unconfigured`.
- [ ] Ton compte MDLF de test est dans la liste des testeurs du verrou (option A). Note son `user_id`
  (Authentication › Users) : il sert dans toutes les requêtes ci-dessous (`<uid>`).
- [ ] Pour les tests coach : un **second compte** MDLF au rôle coach validé
  (`select private.approve_coach('<uid coach>', 'Compte de test des achats');`) et un **troisième** compte élève.

### Quel identifiant Apple ?

- **TestFlight** (cas normal, sans Mac) : ton vrai identifiant Apple. Les achats passent en **Sandbox** et ne coûtent
  rien. Un abonnement se renouvelle **une fois par jour, 6 fois au plus**, quelle que soit sa durée, puis s'arrête.
- **Compte Sandbox** (renouvellements accélérés) : il faut le menu **Réglages › Développeur**, qui n'apparaît qu'en mode
  développeur (iPhone branché une fois à Xcode). Crée le testeur dans App Store Connect › Utilisateurs et accès ›
  Sandbox, puis sur l'iPhone : Réglages › Développeur › Compte Sandbox. Durées par défaut : **1 mois = 5 minutes,
  2 mois = 10 minutes, 3 mois = 15 minutes, 1 an = 1 heure**, **12 renouvellements au plus**. Vitesse réglable au
  même endroit (Gérer › Vitesse de renouvellement) ou dans App Store Connect.
- Dans les deux cas, le serveur enregistre `environment = 'Sandbox'` sur chaque transaction.

### Les requêtes à garder ouvertes

```sql
-- 1. Droit d'accès calculé, tel que l'app le reçoit
select private.access_json('<uid>');
-- 2. Instantané du compte
select status, product_id, expires_at, original_transaction_id, updated_at from public.entitlements where user_id = '<uid>';
-- 3. Transactions Apple vérifiées du compte
select product_id, expires_at, revoked_at, event_at, intro_offer, environment, updated_at
from public.entitlement_claims where user_id = '<uid>' order by updated_at desc;
-- 4. Paiements notés (parrainage)
select product_id, environment, purchased_at, expires_at, price_milli, currency, storefront
from public.subscription_payments where user_id = '<uid>' order by purchased_at desc;
-- 5. Notifications d'Apple reçues (dédoublonnage)
select notification_uuid, at from public.appstore_notifications order by at desc limit 10;
```

`private.access_json(uuid)` est réservée au rôle `postgres` (celui de l'éditeur SQL). La colonne `status` de la
requête 2 n'est que le dernier instantané, réécrit à chaque appel de l'app.

Journaux : tableau de bord Supabase › Edge Functions › `verify-purchase` (ou `appstore-notify`) › Logs. Aucun
identifiant de transaction n'y est écrit, seulement le type d'évènement et la cause d'un refus.

## 2. Achat du particulier avec l'essai (10 minutes)

- [ ] Ouvre l'app (build TestFlight récente), connecte-toi au compte de test.
- [ ] Réglages › Abonnement : « État » ne dit plus « Accès complet » (verrou éteint) mais l'état du serveur.
- [ ] « Voir les formules » : les prix et l'essai sont **lus chez StoreKit** (« 3 mois gratuits », 6,49 €/mois, 55,00 €/an).
  Les mentions de la règle 3.1.2 sont sous les boutons, avec les liens Conditions, Conditions de vente, Confidentialité.
- [ ] Choisis **`pro.monthly`**. La feuille d'Apple dit « Environnement : Sandbox ». Valide.
- [ ] Dans l'app : Réglages › Abonnement affiche « Essai gratuit jusqu'au <date>, puis 6,49 € par mois ».
- [ ] Serveur :
  - requête 2 : `status = active`, `product_id = com.mdlf.training.pro.monthly`, `expires_at` = fin de l'essai ;
  - requête 3 : une ligne, `intro_offer = true`, `environment = Sandbox`, `revoked_at` vide ;
  - requête 4 : une ligne au prix 0 (période d'essai) ;
  - journaux de `verify-purchase` : réponse 200 ; ceux d'`appstore-notify` : `SUBSCRIBED` traité.
- [ ] Enregistre une séance : elle part au serveur (pas de bandeau « séances gardées sur ce téléphone »).

Erreurs possibles et ce qu'elles veulent dire (`docs/PAYANT_V1.md`, « Edge Functions ») : `apple_api_unconfigured`
(secrets absents), `bad_environment` (fichier StoreKit local de Xcode, refusé exprès), `transaction_taken` (cette
transaction appartient déjà à un autre compte MDLF), `unknown_product` (produit hors des dix).

## 3. Renouvellement accéléré (15 à 60 minutes, ou 1 jour en TestFlight)

- [ ] Compte Sandbox : attends la fin de l'essai (3 mois = **15 minutes**), puis chaque mois (**5 minutes**).
  TestFlight : reviens le lendemain.
- [ ] Requête 2 : `expires_at` avance à chaque renouvellement. Requête 3 : `intro_offer` passe à `false` après l'essai.
- [ ] Requête 4 : une ligne par période, au prix plein (6 490 milli-euros, `currency = EUR`).
- [ ] Requête 5 : une ligne par `DID_RENEW` reçu. Journaux `appstore-notify` : `DID_RENEW` traité, `matched: true`.
- [ ] Dans l'app, **sans la rouvrir** pendant le test : rouvre-la à la fin, Réglages › Abonnement montre
  « Renouvellement le <date> » à jour.
- [ ] Après le dernier renouvellement (12 en Sandbox, 6 en TestFlight) : `EXPIRED` arrive, `status = expired`.
  L'app passe en lecture seule (Historique, Progrès, export ouverts ; nouvelle séance = écran d'abonnement).

## 4. Annulation (5 minutes)

- [ ] Réglages › Abonnement › « Gérer chez Apple » (ou Réglages iPhone › ton nom › Abonnements, en Sandbox :
  Réglages › Développeur › Compte Sandbox › Gérer). Annule l'abonnement.
- [ ] Journaux `appstore-notify` : `DID_CHANGE_RENEWAL_STATUS` traité. L'accès **reste** jusqu'à `expires_at`.
- [ ] À la fin de la période : `EXPIRED`, `status = expired`, l'app en lecture seule. Rien n'est supprimé.
- [ ] Réabonne-toi : l'accès revient tout seul, **sans nouvel essai** (un essai par identifiant Apple et par groupe).

## 5. Restauration (5 minutes)

- [ ] Supprime l'app, réinstalle-la depuis TestFlight, reconnecte le **même** compte MDLF.
- [ ] Réglages › Abonnement › « Restaurer mes achats ». L'état revient (`verify-purchase` répond 200).
- [ ] Essai de sécurité : connecte un **autre** compte MDLF sur le même iPhone et touche « Restaurer ». Le serveur
  refuse (`transaction_taken`, 409) : un abonnement ne sert qu'à un compte. L'app le dit clairement.

## 6. Remboursement (10 minutes, avec une limite)

Apple ne propose le remboursement de test que **depuis l'app**, par `beginRefundRequest` ou `refundRequestSheet`.
**L'app n'appelle aucune de ces deux fonctions aujourd'hui** (aucune trace dans `StorePlugin.swift` ni dans
`js/features/paywall-ui.js`). Trois possibilités :

- [ ] **(recommandé, feu vert)** Ajouter dans une build de test un bouton caché « Demander un remboursement (test) »
  qui appelle `Transaction.beginRefundRequest`. En Sandbox, tout motif est accepté d'office : la transaction reçoit
  `revocationDate`, et Apple envoie `REFUND`. Pour essayer un refus : motif « Autre » et taper `DECLINE`
  (`REFUND_DECLINED`). Pour un remboursement partiel : taper `GRANT_PRORATED`. Aucun e-mail en test.
- [ ] Sinon, Xcode › StoreKit Transaction Manager › Refund : ne teste que l'app, car le serveur refuse l'environnement
  Xcode (`bad_environment`). Utile pour l'affichage, pas pour le serveur.
- [ ] Sinon, ne tester que la partie serveur avec les tests du dépôt (`tests/unit/payant.mjs`, `tests/deno`), qui jouent
  déjà `REFUND` et `REVOKE`.

Ce qu'il faut voir après un `REFUND` :
- [ ] Requête 3 : `revoked_at` rempli. Requête 2 : `status = expired`. L'app passe en lecture seule au prochain
  lancement ou au retour au premier plan.
- [ ] Un `REFUND_DECLINED` n'est pas traité (`handled: false`, 200) : l'accès ne bouge pas.
- [ ] Réabonnement après le remboursement : l'accès revient tout seul s'il porte une période plus lointaine
  (`docs/PAYANT_V1.md`, « Réouverture après un remboursement »).

## 7. Changement de palier (coach, 20 minutes)

Avec le compte coach validé, **et un autre identifiant Apple Sandbox** que celui du particulier si tu veux voir l'essai
coach (un seul essai par identifiant Apple pour tout le groupe).

- [ ] Réglages › Abonnement › « Voir les formules coach » : quatre paliers, 10, 25, 50 et 100 élèves, prix lus chez
  StoreKit (19,99 €, 39,99 €, 69,99 €, 119,99 € par mois en France).
- [ ] Achète **`coach10.monthly`**. Requête 2 : `product_id = com.mdlf.training.coach10.monthly`.
  `select private.coach_student_limit('<uid coach>');` (éditeur SQL) : 10. Dans l'app, Réglages › Coach le dit aussi.
- [ ] Fais entrer **11 élèves** (comptes de test) : le 11e est refusé (`tier_full`), l'app propose `coach20`.
- [ ] **Montée** vers `coach20.monthly` : immédiate chez Apple, avec remboursement au prorata. Même
  `original_transaction_id`, nouveau `product_id`. Limite 25 tout de suite.
- [ ] **Descente** vers `coach10.monthly` : Apple l'applique **au renouvellement suivant**. Au moment du choix,
  `appstore-notify` reçoit `DID_CHANGE_RENEWAL_PREF`, **non traité** (`handled: false`, normal) : rien ne change.
  Au renouvellement (`DID_RENEW`), `product_id` passe à `coach10`. Les élèves au-delà de 10 gardent l'accès
  **7 jours** (`coach_cover.state = grace`), puis `over_limit`.
- [ ] Mensuel vers annuel du même palier : traité comme une descente (appliqué au renouvellement).
- [ ] Élève couvert : son Réglages › Abonnement dit « Offert par ton coach <nom> », « Rien à payer ».
  `select l.coach_id, l.student_id, private.coach_cover(l.student_id) from public.coach_links l;`
- [ ] **Essai coach pour qui a déjà eu un essai** (offre `essai2mois`) : avec le compte particulier qui a déjà eu son
  essai, devenu coach validé. Chaque palier affiche « 2 mois offerts ». La feuille d'Apple montre l'offre. Requête 3 :
  la transaction porte l'offre (offerType 2), `intro_offer` reste `false` (limite connue : l'app dit « Renouvellement le »
  et non « Essai gratuit jusqu'au »). `select * from private.coach_promo_admin order by last_signed_at desc;`

## 8. Code d'offre Apple (10 minutes)

**Aucun code d'offre n'est actif aujourd'hui** : le seul (« Eleve de coach -25 pct 12 mois ») a été désactivé le
17/11/2026. Pour tester la chaîne, il faut en créer un de test (feu vert).

- [ ] App Store Connect › abonnement `pro.monthly` › Codes d'offre : crée une offre de test (par exemple 1 mois
  gratuit, nouveaux abonnés), puis un lot de **codes Sandbox** (10 au minimum). Ils sont à usage unique.
- [ ] Les codes Sandbox se saisissent dans **Réglages › Développeur › Compte Sandbox › Codes d'offre** (iOS 16.3 et plus).
  La page `apps.apple.com/redeem` ne vaut que pour les codes de production. Des développeurs signalent que la saisie
  échoue sous TestFlight (forums Apple, non confirmé par la doc) : c'est le point « non résolu » de `docs/PAYANT_V1.md`.
- [ ] Dans l'app : « J'ai un code d'offre Apple » ouvre la feuille d'Apple. Fermer la feuille sans code n'est pas
  un succès (`{ presented: false, cancelled: true }`).
- [ ] Après la saisie, la transaction arrive par l'écouteur `Transaction.updates` puis `verify-purchase` : requête 3,
  nouvelle ligne ou même ligne mise à jour, `intro_offer = false` (un code d'offre n'est pas l'offre de lancement).
- [ ] À la fin : **désactive** l'offre de test dans App Store Connect.

Ne pas confondre avec les **codes cadeaux maison** (« J'ai un code », `redeem_gift_code`), qui ne passent pas par Apple.

## 9. Après les tests

- [ ] Retire ton compte de la liste des testeurs du verrou (option A).
- [ ] Liste des accès Sandbox restants (lecture seule) :
  `select c.user_id, p.username, c.product_id, c.expires_at, c.revoked_at from public.entitlement_claims c left join public.user_profiles p using (user_id) where c.environment = 'Sandbox' order by c.updated_at desc;`
- [ ] Rappel : tout testeur TestFlight a l'app gratuite (Sandbox). **Jamais de lien TestFlight public une fois le verrou
  allumé.**

---

# Partie 2 : Google Play (après la vague B)

**À faire seulement après la vague B** (`docs/ANDROID.md`, section 5). Aujourd'hui, `verify-purchase-android` n'existe pas,
`ANDROID_BILLING_READY = false` (`js/platform/native.js`) : l'app Android dit « L'abonnement n'est pas encore proposé
sur Android » et n'envoie rien au serveur. **Ne pas allumer le verrou avant la garde serveur Android** (`docs/ANDROID.md` 5.1).

Produits prévus côté Android (`android/app/src/main/java/com/mdlf/training/StorePlugin.kt:375`) :
`com.mdlf.training.pro.monthly` (offre de base `monthly`) et `com.mdlf.training.pro.yearly` (offre de base `yearly`).
**Pas de palier coach sur Android dans le code actuel.** Le code Android connaît aussi `com.mdlf.training.access.gift`
(produit ponctuel), que le serveur iOS refuse depuis le 28/10 : écart à trancher avant la vague B.

## 1. Préparer

- [ ] Play Console › Paramètres › Paramètres des applications Play › Paramètres de monétisation › **Test des licences** :
  ajoute l'adresse Gmail de chaque testeur. Un testeur de licence n'est jamais débité.
- [ ] Les deux abonnements créés et actifs, avec l'essai éventuel en offre.
- [ ] Notifications en temps réel (RTDN, Pub/Sub) branchées sur la fonction serveur prévue.
- [ ] Le testeur installe l'app par le **test interne** (pas par un APK copié à la main).

## 2. Cartes de test (dans la feuille de paiement de Google)

| Carte | Effet |
|---|---|
| Test card, always approves | Achat accepté |
| Test card, always declines | Achat refusé, ou échec de renouvellement si on la met en cours d'abonnement |
| Slow test card, approves after a few minutes | Achat « en attente » (`pending`), puis accepté |
| Slow test card, declines after a few minutes | « En attente », puis refusé |
| Test card, approves then charges back | Contestation de paiement simulée |

## 3. Durées accélérées pour les testeurs de licence

1 semaine ou 1 mois = **5 minutes**, 3 mois = 10 minutes, 6 mois = 15 minutes, 1 an = 30 minutes. Essai gratuit :
3 minutes. Période de grâce : 5 minutes. Suspension du compte : 10 minutes. **6 renouvellements au plus.**
L'app Play Billing Lab permet de forcer la grâce ou la suspension, et de refaire l'essai.

## 4. La liste

- [ ] Achat `pro.monthly` avec « always approves » : le serveur écrit le droit, puis **confirme** l'achat. Sans
  confirmation, Google **rembourse tout seul au bout de 3 minutes** en test (3 jours en vrai) : c'est le premier
  contrôle à faire.
- [ ] Achat avec « slow, approves » : l'app affiche « en attente », aucun droit tant que ce n'est pas accepté.
- [ ] Renouvellement : toutes les 5 minutes, 6 fois. Le serveur suit par les notifications.
- [ ] Échec de paiement : passe la carte sur « always declines » pendant l'abonnement. Période de grâce, puis suspension.
- [ ] Annulation : Play Store › Paiements et abonnements › Abonnements › Annuler. L'accès reste jusqu'à la fin.
- [ ] Remboursement : Play Console › Commandes › la commande de test › Rembourser (et Révoquer). Le droit tombe.
- [ ] Restauration : désinstalle, réinstalle, « Restaurer mes achats ».
- [ ] Code promo : Play Console › Codes promo (500 par trimestre et par app). Saisie par « J'ai un code Google Play »
  (fenêtre du Play Store) ou play.google.com › Utiliser.
- [ ] Compte relié sur iPhone et Android : un abonné iPhone garde son accès sur Android, et inversement.
- [ ] Serveur : mêmes contrôles que la partie 1 (`entitlements`), avec `platform = 'android'` et le jeton d'achat unique.

---

## Ce qui demande ton feu vert

1. **L'option de test** (A, B ou C, section 0). Recommandé : A, une migration « testeurs du verrou ».
2. **Le bouton de remboursement de test** dans une build TestFlight (section 6), ou accepter de ne tester le
   remboursement que côté serveur.
3. **Un code d'offre de test** dans App Store Connect (section 8), à désactiver ensuite.
4. Le sort de `com.mdlf.training.access.gift` côté Android, avant la vague B.
