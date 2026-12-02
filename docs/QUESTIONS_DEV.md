# Questions aux développeurs, FAQ des données et « Suivre MDLF »

Demandes de Maxence (02/12/2026), branche `social-clair`. Trois ajouts dans Réglages › Aide.

| Ajout | Où | Nature (features.json) | Part en |
|---|---|---|---|
| Questions sur l'app et tes données | Guide, section `donnees` (route `guide:donnees`), ouverte depuis Réglages › Aide | contenu d'un écran existant (`ecran.guide`, `ecran.guide-topic`) | mise à jour à chaud possible |
| Poser une question aux développeurs | écran `dev-contact` | fonction nouvelle `reglages.question-developpeurs` | build |
| Suivre MDLF | écran `follow-mdlf` | fonction nouvelle `reglages.suivre-mdlf` | build |

## 1. Questions sur l'app et tes données

Neuf réponses courtes (`js/data/guide-social.js`, `GUIDE_SECTION_DONNEES`), tirées de privacy.html et du code :
ce qui est gardé et où, ce que voit le coach, ce que voient les amis, combien de temps, exporter, supprimer, Santé,
photos, visio. Chaque réponse a un bouton `go` qui ouvre le bon réglage d'un toucher (Compte, Partager avec mon
coach, Gérer le social, Confidentialité, Sauvegarde, Réglages, Mes photos, Notifications). Santé et photos sont
absentes sur Android (pas de Santé d'Apple, pas de coffre). Le guide gagne aussi une section « Social » (activer,
suivre, réagir et commenter, qui voit mes séances, bloquer et signaler), qui n'existait pas.

Toute phrase qui change une règle de privacy.html doit changer ici aussi : `tests/unit/guide.mjs` vérifie que les
libellés et actions cités existent, pas le sens.

## 2. Poser une question aux développeurs

- **Écran** (`js/features/contact-dev-ui.js`) : sujet (Question sur l'app, Un problème, Une idée, Mes données, Autre
  chose), message (10 à 2 000 caractères, compteur), adresse pour répondre (celle du compte d'office, modifiable ou
  vide), capture facultative, Envoyer. Sans compte : « Se connecter », et contact@mdlf.app.
- **Ce qui part** : seulement ce que la personne écrit, la version de l'app (`1.4 (212) contenu …` dans l'app,
  `web vNNN` sur le site) et la plateforme. Jamais une séance, un poids, une donnée Santé ajoutés par l'app ; le
  formulaire le dit. La capture est redessinée sur un canevas (aucune métadonnée), 1 280 px au plus, JPEG ≤ 700 ko.
- **Fonction serveur** `supabase/functions/contact-dev` : jeton de session obligatoire, validation par
  `contact-policy.js` (tests : `tests/unit/contact-dev.mjs`), insertion dans `public.dev_questions` par la clé
  serveur, e-mail par Resend à `CONTACT_DEV_TO` (contact@mdlf.app par défaut), adresse de la personne en
  `reply_to`, capture en pièce jointe (jamais gardée sur le serveur). Resend en panne : la question reste
  enregistrée (`notified_at` nul).
- **Limites** : 3 questions par 24 h et par compte, 200 pour tous (déclencheur de la table, 429 `rate_limited`) ;
  une minute entre deux envois sur l'appareil.
- **Délai** : réponse sous 7 jours ouvrés (cgv.html, « Réclamations »), dit sur l'écran et dans l'e-mail.
- **Conservation** : 12 mois (purge au passage et tâche pg_cron `purge-questions-dev`), cascade avec le compte.
  privacy.html, section `#questions` (FR) et `#questions-en` (EN), datée du 2 décembre 2026 : **à relire par
  Maxence** (docs/JURIDIQUE.md).

## 3. Suivre MDLF

- Liens dans `app_config.social_links` (objet `{ instagram, tiktok, youtube, facebook, x, reddit }`), lisible sans
  compte (politique `app_config_anon_social_links`). Livré vide : ni ligne dans les Réglages, ni page.
- L'app ne garde un lien qu'en https, sur le domaine de son réseau, sans identifiants ni port
  (`js/data/social-links.js`) ; un réseau sans lien valable n'apparaît pas. Ouverture par `window.open` : l'app du
  réseau si elle est installée (lien universel), sinon le navigateur.
- **Icônes** : pas de logo de marque. Vérifié le 02/12/2026 sur les chartes : Facebook n'autorise que le bleu ou le
  blanc officiels, jamais recoloré ; YouTube seulement « Almost Black » ou blanc ; X noir ou blanc ; TikTok noir ou
  blanc, nom à côté, et autorisation écrite demandée côté développeurs ; Reddit privilégie l'OrangeRed et demande
  souvent une autorisation ; Instagram accepte une couleur unie. Pas de règle commune possible pour une ligne grise
  sobre : chaque réseau a donc un pictogramme maison (sa lettre dans un carré neutre) et son nom écrit.

Ajouter un lien (sans mise à jour) :

```sql
update public.app_config set value = value || '{"instagram": "https://www.instagram.com/mdlf.training"}'::jsonb,
  updated_at = now() where key = 'social_links';
```

## Déploiement (écrit, PAS appliqué)

Sur feu vert de Maxence seulement, dans cet ordre :

1. Migration `supabase/migrations/20261204010000_questions_dev.sql` (éditeur SQL du projet, après toutes les
   précédentes). Retour arrière : `supabase/rollback/20261204010000_questions_dev_down.sql` (efface les questions
   et `social_links`).
2. Secret facultatif : `supabase secrets set CONTACT_DEV_TO=contact@mdlf.app -p <projet>` (`RESEND_API_KEY` existe
   déjà, partagé avec `report`).
3. Fonction : `supabase functions deploy contact-dev --project-ref <projet>` (`verify_jwt = false` dans
   `supabase/config.toml` : le jeton est vérifié dans le code).
4. Build TestFlight (deux fonctions nouvelles), « What to Test » : Réglages › Aide › Poser une question, Suivre MDLF.
5. Liens des réseaux : la requête ci-dessus, quand les comptes existent.

Avant l'étape 3, l'écran répond « Envoi indisponible pour l'instant. Écris à contact@mdlf.app. » (404).
