# RGPD : liste de relecture avant la sortie

Date : 1er décembre 2026.
Document de travail, pas un avis juridique. Il sert à préparer ta relecture, seul ou avec un juriste.
Statut : rien n'est changé dans le code ni dans `privacy.html`. Tout a été lu en lecture seule (dépôt, branche
`avant-sortie`), sans aucun appel à la base de production ni à mdlf.app.

Comment lire :
- `privacy.html:N` = ligne du fichier HTML (partie française, lignes 1 à ~250).
- Une migration est citée par son nom de fichier (`supabase/migrations/…sql:ligne`).
- « À vérifier par Maxence » = affirmation sur un service extérieur (DPA, localisation, durée d'un journal),
  pas vérifiée ici, sans recherche web.
- Attention : les en-têtes des migrations disent souvent « ÉCRITE, PAS APPLIQUÉE », mais certaines sont en
  production (exemple : `20261127050000_sante_coach.sql` dit « pas appliquée », `docs/SANTE_COACH.md` dit
  « appliquée le 25/11/2026 »). L'état réel de la prod n'a pas été vérifié ici.

Sommaire : 1. Santé · 2. Consentement · 3. Mineurs · 4. Durées · 5. Suppression du compte · 6. Sous-traitants ·
7. AIPD · 8. Registre · 9. Écarts privacy.html / code · 10. Tes décisions

---

## 1. Données de santé (RGPD art. 9)

### Ce qui est traité

| Donnée | Où | Part au serveur ? | Base légale dite dans privacy.html |
|---|---|---|---|
| Poids du corps (réglage, pesées, poids noté avec la séance) | iPhone | Seulement les pesées saisies, si « Poids du corps » est coché pour le coach | **Aucune base dite** (`privacy.html:86`) |
| Mensurations | iPhone | Seulement si « Mensurations » est coché pour le coach | **Aucune base dite** (`privacy.html:87`) |
| Photos de progression | iPhone (coffre chiffré) | Seulement une photo envoyée au coach, chiffrée pour lui | 9.2.a, photo par photo (`privacy.html:92`) |
| Vidéo et vocal de bilan | Envoyés chiffrés au coach | Oui, chiffrés | 9.2.a, fichier par fichier |
| Pas, sommeil, cardio (Apple Santé) | Lus dans Santé | Un résumé par jour si « Pas, sommeil et cardio » est coché | 9.2.a |
| Suivi de diète (résumé par jour) | iPhone | Si « Suivi de ma diète » est coché | 9.2.a |
| Plans de nutrition | iPhone, iCloud | Copie sur le compte avec un accord à part | Accord daté, article non cité |
| Réponses de bilan (sommeil, stress, digestion, humeur, libido, douleurs) | Serveur | Oui, à l'envoi | 9.2.a, accord daté et versionné |
| Cycle menstruel | Serveur | Oui, avec un accord séparé et 18 ans déclarés | 9.2.a, accord séparé |
| Séances (charges, répétitions, notes) | Serveur avec un compte | Oui, et le coach voit tout | Aucune base dite |
| Sexe, âge, taille | iPhone seulement | Jamais (vérifié : `js/data/sync.js:74-78`, `SYNC_LOCAL_ONLY`) | Sans objet |

### Recueil du consentement dans l'app (vérifié)

- Pas, sommeil, cardio : feuille d'accord avant la fenêtre d'iOS (`js/features/coach-share-ui.js:266-275`),
  accord daté et versionné sur le serveur (`20261127050000_sante_coach.sql:63-73`, version `sante-2026-11-25`).
- Bilans : accord daté avec numéro de version du texte (`20261127030000_bilans_accord_majeur.sql:24-37`), refus du
  serveur sans accord (`no_health_consent`).
- Cycle : accord séparé, avec la déclaration « 18 ans ou plus » (`js/data/checkin-student.js:398-403`).
- Poids, mensurations, diète : **un simple interrupteur** sur un écran qui explique ce qui part, sans feuille de
  confirmation (`js/features/coach-share-ui.js:257-283`). Accord daté côté serveur (`coach_shares.granted_at`), mais
  sans version du texte (la version n'est posée que pour `health`, `20261127050000_sante_coach.sql:66-70`).
- Retrait : décocher efface les données envoyées (clé étrangère `on delete cascade` vers `coach_shares`). Séparé par
  donnée et retirable : oui.

### À cocher

- [ ] Faire confirmer par le juriste que **les séances** (charges, répétitions, notes libres) ne sont pas des données
  de santé en elles-mêmes, ou le deviennent par croisement avec le poids (CNIL : donnée de santé « par croisement »).
  Le coach voit toutes les séances, notes comprises, sans accord art. 9 (`privacy.html:84`).
- [ ] Faire confirmer que **le poids et les mensurations partagés** avec le coach sont des données de santé, et
  ajouter leur base légale (9.2.a) dans `privacy.html:86-87`, comme pour la diète.
- [ ] Demander si un **interrupteur** (poids, mensurations, diète) suffit pour un consentement « explicite », ou s'il
  faut la même feuille d'accord que pour Santé.
- [ ] Demander si les **plans de nutrition** copiés sur le compte (`docs/NUTRITION_V1.md:325-341`) doivent citer
  l'art. 9.2.a dans `privacy.html` (aujourd'hui « ton accord », sans article).
- [ ] Demander si la **photo envoyée à Anthropic** (import IA, « rien n'y est masqué, ni information de santé ») peut
  rester sur l'art. 6.1.a, ou s'il faut un consentement 9.2.a (`privacy.html:228-229`).
- [ ] Vérifier le point « retrait de l'accord des bilans » : les bilans déjà envoyés **restent chez le coach** jusqu'à
  la fin du suivi ou 24 mois (`privacy.html:130`, `20261127030000_bilans_accord_majeur.sql:11-13`). L'art. 7.3 dit que
  le retrait ne rend pas illicite le passé, mais l'art. 17.1.b demande d'effacer quand le consentement est retiré et
  qu'il n'y a pas d'autre base. Question directe pour le juriste.

---

## 2. Consentement : quelle base pour quel traitement

D'après `privacy.html` (partie FR).

| Traitement | Base dite | Recueil et retrait dans le code |
|---|---|---|
| Photo de profil | Consentement 6.1.a (`privacy.html:52`) | Ajout volontaire, « Retirer la photo » |
| Nom de l'affiche coach | Consentement 6.1.a | Partage de l'affiche ; retrait par suppression du compte ou e-mail |
| Accord du mot coach | Consentement 6.1.a | Choix dans Réglages |
| Partage diète, Santé, photos, vidéos, bilans, cycle | Consentement explicite 9.2.a | Voir section 1 |
| Lettre d'information | Consentement 6.1.a + L34-5 CPCE | Interrupteur, version du texte gardée |
| Import aidé par l'IA | Consentement 6.1.a, à chaque envoi | Feuille d'accord à chaque envoi |
| Visio | Contrat 6.1.b (`privacy.html:117`) | Appel lancé par l'utilisateur |
| Abonnement | Exécution du contrat | Apple |
| Badge carte pro | « Ta demande (exécution du service) » | Retrait possible sauf pendant une revue |
| Demande du rôle coach | Mesures précontractuelles | Demande volontaire |
| Diagnostics (erreurs) | Intérêt légitime | **Aucun moyen de s'y opposer dans l'app** |
| Compte et synchro des séances | **Non dite** | |
| Social (abonnés, réactions, commentaires) | **Non dite** | Activation volontaire, déclaration 15 ans |
| Suivi par un coach (séances, messages, planning, programmes) | **Non dite** | Code d'invitation, déclaration 15 ans |
| Partage poids et mensurations | **Non dite** | Interrupteur |
| Signalements et modération | **Non dite** | |
| Notifications push | **Non dite** | Interrupteurs, accord d'iOS |
| Parrainage et calcul des commissions | **Non dite** | |
| Sauvegardes, journaux de sécurité, limites de fréquence | **Non dite** | |

- [ ] Ajouter une base légale à chaque traitement marqué « Non dite » (art. 13.1.c). Pistes à faire valider :
  contrat (compte, synchro, Social, coach, push), intérêt légitime (modération, sécurité, sauvegardes),
  obligation légale ou intérêt légitime (parrainage, comptabilité).
- [ ] Diagnostics en intérêt légitime : prévoir un moyen de s'opposer (art. 21), par exemple un interrupteur dans
  Réglages, ou faire confirmer que ce n'est pas nécessaire. Demander aussi si l'envoi depuis l'appareil relève de
  l'art. 82 de la loi Informatique et Libertés (accès au terminal).
- [ ] Demander si un consentement 6.1.a est la bonne base pour le « mot coach » et le nom de l'affiche (le contrat
  pourrait suffire, et un consentement doit pouvoir se retirer aussi simplement qu'il se donne).
- [ ] Preuve des consentements (art. 7.1) : l'accord Santé et l'accord des bilans ont une version de texte ; poids,
  mensurations, diète, plans de nutrition n'en ont pas. Décider s'il faut la version partout.

---

## 3. Mineurs de 15 à 17 ans

### Ce que disent les textes (à faire confirmer)

- RGPD art. 8 : pour un service en ligne fondé sur le consentement, l'âge du consentement seul est fixé par chaque
  pays (entre 13 et 16 ans).
- Loi Informatique et Libertés, art. 45 : 15 ans en France ; en dessous, accord conjoint du mineur et du titulaire de
  l'autorité parentale.

### Ce que fait l'app (vérifié)

- Social : déclaration « J'ai 15 ans ou plus » obligatoire côté serveur (`20261026050000_social.sql:299-311`,
  `age_ok`), mais seule la date d'activation est gardée (`social_at`), pas la déclaration elle-même.
- Rejoindre un coach : déclaration 15 ans **seulement dans l'app** (`js/features/coach-ui.js:276-311`) ;
  `coach_join(code)` ne reçoit ni ne garde aucune déclaration (`20261030000000_payant_tarifs.sql:552`).
- Tranche d'âge d'Apple (iOS 26, si l'utilisateur accepte) : moins de 15 ans possible ou « Limites de
  communication » : Social et « Rejoindre un coach » masqués (`js/data/age-range.js:1-45`). Gardée sur l'iPhone.
- 18 ans déclarés pour : photos de bilan, vidéos et vocaux, libido, cycle (`public.coach_photo_adults`,
  `20261107000000_photos_bilan.sql:90-93` ; `20261127030000_bilans_accord_majeur.sql:14-20`).
- Un élève de 15 à 17 ans peut donc : être suivi par un coach adulte, lui écrire, l'appeler en visio, lui envoyer ses
  pesées, mensurations, diète, pas, sommeil et cardio, et ses réponses de bilan (sauf libido et cycle).
- Compte (synchro, abonnement) : **aucun âge demandé**. Un enfant de moins de 15 ans peut créer un compte.
- Le coach est un éducateur sportif à carte professionnelle (vérifiée à la main, `20261030000000_payant_tarifs.sql:24-34`).

### À faire trancher

- [ ] Un mineur de 15 à 17 ans peut-il donner seul un **consentement explicite art. 9** (santé, diète) ? L'art. 45
  vise les services de la société de l'information ; le juriste doit dire s'il couvre aussi les données sensibles.
- [ ] Faut-il **garder la preuve** de la déclaration 15 ans (date, version du texte), surtout pour le coach, où le
  serveur ne garde rien ?
- [ ] Faut-il un **âge minimum pour le compte** lui-même (CGU, écran de création), ou la base « contrat » suffit-elle
  pour un moins de 15 ans ?
- [ ] Visio et messages entre un coach adulte et un mineur : décider si c'est permis, limité ou interdit (la visio
  n'est coupée que par le contrôle parental Apple, `privacy.html:108`).
- [ ] La déclaration sur l'honneur suffit-elle, sans contrôle d'âge ? (Pas de vérification réelle : la tranche Apple
  est facultative et seulement sur iOS 26.)

---

## 4. Durée de conservation de chaque donnée

« Opportuniste » = la purge ne tourne que quand un nouvel événement du même type arrive (pas de tâche planifiée).
Elle ne garantit donc pas un « au plus tard ».

| Donnée | Durée réelle dans le code (preuve) | Durée dans privacy.html | Écart |
|---|---|---|---|
| Compte, séances, programmes, réglages communs | Tant que le compte existe ; aucune purge des comptes inactifs | Tant que le compte existe (`privacy.html:59`) | Non (mais voir 10) |
| Sauvegardes GitHub | 90 jours (`.github/workflows/sauvegarde-base.yml:132`) | 90 jours (`privacy.html:57`) | Non |
| Sauvegardes locales | 30 dernières archives, rotation au nombre, pas à l'âge (`~/.local/share/mdlf/sauvegardes/sauvegarde_locale.sh:16`) | 30 copies, « environ un mois » | Faible : si le PC est éteint longtemps, une copie peut dépasser 90 jours |
| Exports JSON ponctuels de la prod sur le PC | Aucune durée (`~/.local/share/mdlf/sauvegardes/prod_2026111*`, `prod_20261126_demo`) | Rien | **Oui** (voir 9) |
| Signalements profil, séance, badge | 12 mois, cron (`20261026050000_social.sql:653`) ; **effacés si le compte signalé est supprimé** (`:114`) | 12 mois (`privacy.html:74`) | **Oui** (voir 9) |
| Signalements de commentaire | 12 mois, cron (`20261031500000_commentaires.sql:547`) ; effacés si l'auteur ou le propriétaire de la séance supprime son compte (`:79-80`) | 12 mois (`privacy.html:72`) | **Oui** |
| Signalements de conversation | 12 mois, cron (`20261031510000_chat_coach.sql:333`), gardés si le compte visé part (pas de clé étrangère, `:69-71`) | 12 mois, même si le compte signalé est supprimé | Non |
| Demande du rôle coach | Tant que le compte existe ; **aucune purge** après refus ou retrait (`20261030000000_payant_tarifs.sql:241-253, 365-387`) | Rôle actif, puis 1 an après un refus ou un retrait (`privacy.html:100`) | **Oui** |
| Badge carte pro | Retiré par l'admin : ligne gardée sans limite (`20261117090000_badge_carte_pro.sql:24-25, 217`) | Tant que tu gardes le badge (`privacy.html:101`) | **Oui** (mineur) |
| Diète partagée | 90 jours, cron (`20261118010000_suivi_diete_coach.sql:320`) | 90 jours | Non |
| Pas, sommeil, cardio partagés | 90 jours, cron (`20261127050000_sante_coach.sql:338`) | 90 jours | Non |
| Pesées et mensurations partagées | Tant que la case est cochée et le lien existe ; 400 pesées au plus | Idem (`privacy.html:86-87`) | Non |
| Bilans | 24 mois après envoi, cron (`20261125010000_bilans_coach.sql:549, 1171`) | 24 mois | Non |
| Photos, vidéos, vocaux de bilan | Jusqu'au retrait, fin du lien ou fin du bilan ; fichiers par `coach-photos-purge` | Idem, fichier effacé « dans l'heure » | À vérifier : la tâche horaire est créée à la main (`docs/PHOTOS_BILAN.md:218-220`), pas par une migration |
| Photo de profil | Jusqu'au retrait ; fichier par la même purge | Effacé « dans l'heure » | Même réserve |
| Messages coach, planning, programmes envoyés | Jusqu'à la fin du suivi (cascade sur `coach_links`) | Idem | Non |
| Visio, appels | 30 jours, cron (`20261201010000_visio.sql:216-219, 488`) | 30 jours, et aussitôt si le suivi s'arrête (`privacy.html:113`) | Non pour les appels |
| Visio, identifiants TURN donnés | **40 jours**, survivent à la fin du suivi (`20261201010000_visio.sql:139-150, 219`) | Rien | **Oui** |
| Ordinateurs reliés du coach | 30 jours sans usage, 90 jours au plus ; purge opportuniste (`20261127040000_photos_web_appairage.sql:57, 100`) | 30 / 90 jours | Faible (opportuniste) |
| Rapports d'erreur | 90 jours après la dernière occurrence ; purge opportuniste, dans le déclencheur d'insertion (`20261129010000_erreurs_prod.sql:54`) | « Au plus tard 90 jours » (`privacy.html:224`) | **Oui** (opportuniste) |
| Import IA, journal des lectures | 70 jours ; opportuniste (`20261130010000_import_ia.sql:92`) ; compte mis à null à la suppression | 70 jours au plus (`privacy.html:229`) | Faible (opportuniste) |
| Import IA, cache des réponses | 30 jours ; opportuniste (`:146`) ; clé liée au compte (`supabase/functions/plan-import-ai/core.ts:136-138`) | 30 jours | Faible (opportuniste) |
| Jeton de notification | 60 jours sans ouvrir l'app (`20261031900000_notifications_push.sql:265`, appelé chaque minute) | 60 jours | Non |
| File des notifications (qui, quoi, pour qui) | 7 jours (`20261031900000_notifications_push.sql:47-57, 264`) | Rien | Oui (mineur, non annoncé) |
| Changement de formule coach | 30 jours ; opportuniste (`20261116030000_eleves_gratuits.sql:73`) | « 30 jours au plus » (`privacy.html:167`) | **Oui** (opportuniste) |
| Notifications Apple traitées | 30 jours ; opportuniste (`20261029000000_payant_modele_b.sql:362`) | Rien | Mineur (pas de donnée perso directe) |
| Journal des moyens de connexion | 30 jours ; opportuniste (`20261026020000_journal_identites.sql:30-55`) | Rien | Oui (non annoncé) |
| Limites de fréquence (`private.social_rate`) | Effacées seulement quand le même compte refait la même action (`20261027100000_coach.sql:144`) | Rien | Oui (non annoncé) |
| Comptes vides du site coach | 30 jours, empreinte d'identité retirée après 24 h (`20261128010000_compte_vide_site_coach.sql:128-129`) | Rien | Oui (non annoncé, mineur) |
| Interdiction de photo de profil (note admin) | Sans limite tant que le compte existe (`20261117010000_photo_profil.sql:66-70`) | Rien | Oui (mineur) |
| Parrainage : ligne anonyme et paiements | Sans limite (`20261031400000_parrainage.sql:96-101`, `20261101000000_parrainage_payant.sql:67`, `on delete set null`) | « Restent » sans durée (`privacy.html:154`) | À fixer (durée comptable ?) |
| Achats Apple (`entitlement_claims`) | Tant que le compte existe (cascade, `20261028000000_payant.sql:144-145`) | Effacés avec le compte | Non |
| Journaux Resend, Supabase (API, Auth), Cloudflare, Vercel | Selon chaque service | « Durée limitée selon sa politique » (Resend seulement) | À vérifier par Maxence |
| Boîte contact@mdlf.app (alertes de signalement, demandes coach) | Aucune règle | Rien | **Oui** (voir 9) |

- [ ] Relire ce tableau ligne par ligne et corriger soit le code, soit `privacy.html`.
- [ ] Décider d'une durée pour les comptes inactifs (CNIL : pas de conservation sans limite).

---

## 5. Suppression du compte

### Ce que fait `delete-account` (vérifié, `supabase/functions/delete-account/index.ts`)

1. Vérifie l'identité : preuve Apple ou connexion de moins de 10 minutes, et aucun moyen de connexion ajouté ou retiré
   depuis 24 h (`:3-13`, `:60-66`).
2. Révoque l'accès « Se connecter avec Apple », au mieux (`:68`).
3. Révoque Strava, au mieux (fonction en sommeil, `docs/STRAVA.md`) (`:69`).
4. Supprime l'utilisateur (`auth.admin.deleteUser`) : tout ce qui a `on delete cascade` vers `auth.users` part.
5. Efface ensuite les fichiers de ses dossiers dans `coach-photos`, `profile-photos`, `checkin-media` (`:43-56`) ;
   en cas d'échec, la purge planifiée les retrouve.

### Ce qui reste après la suppression

- [ ] Sauvegardes GitHub chiffrées : jusqu'à 90 jours (annoncé).
- [ ] Sauvegardes locales chiffrées : 30 dernières (annoncé), voir la réserve de durée en section 4.
- [ ] Exports JSON en clair sur le PC (non annoncé, voir 9).
- [ ] Lignes anonymisées (`user_id` mis à null) : import IA (`20261130010000_import_ia.sql:42`), identifiants TURN
  (`20261201010000_visio.sql:145`), parrainage et paiements, codes d'offre coach (`20261030000000_payant_tarifs.sql:589-590`).
- [ ] Cache de l'import IA : 30 jours, sans lien direct avec le compte (empreinte qui contient l'identifiant).
- [ ] Rapports d'erreur : jamais liés au compte (annoncé).
- [ ] Signalements de conversation où la personne est visée : gardés 12 mois (annoncé).
- [ ] Identifiants TURN de l'autre participant d'un appel : gardent l'identifiant de l'appel, 40 jours.
- [ ] E-mails déjà reçus dans contact@mdlf.app (signalements, demande coach avec nom et numéro de carte).
- [ ] Journaux techniques : Resend, Supabase (journaux de l'API et de l'authentification, adresses IP), Cloudflare.
  À vérifier par Maxence.
- [ ] Copie iCloud de l'app et sauvegarde de l'iPhone : chez l'utilisateur, hors de ton contrôle (annoncé).
- [ ] Google : l'accès reste dans le compte Google tant que l'utilisateur ne le retire pas (annoncé, `privacy.html:59`).
- [ ] Délai : immédiat sur la base ; fichiers « dans l'heure » si la tâche horaire `coach-photos-purge` est bien en
  place en production (à vérifier, `docs/PHOTOS_BILAN.md:218-220`).

---

## 6. Sous-traitants et autres destinataires

| Service | Rôle | Données | Localisation annoncée | Transfert hors UE annoncé | À faire |
|---|---|---|---|---|---|
| Supabase (Supabase Pte. Ltd., Singapour) | Base, Auth, Storage, Realtime, fonctions | Tout ce qui est sur le serveur, adresses e-mail, IP de connexion | UE, Irlande (`privacy.html:56`) | **Rien n'est dit** : entité à Singapour, support et sous-traitants possiblement hors UE | [ ] Signer ou accepter le DPA (plan gratuit : à vérifier par Maxence) ; [ ] ajouter la base du transfert dans privacy.html |
| GitHub (GitHub, Inc., États-Unis) | Sauvegardes chiffrées **et exécution du dump en clair** sur ses machines | Base complète | États-Unis | DPF + clauses types (`privacy.html:57`) | [ ] Vérifier qu'un DPA couvre un compte personnel gratuit (à vérifier par Maxence) ; [ ] corriger le texte (voir 9) |
| Cloudflare (Cloudflare, Inc., États-Unis) | Sites (Pages), DNS, mises à jour (ota.mdlf.app), relais TURN | IP, heure, volume ; paquets chiffrés | Au plus près, sans garantie UE | DPF + clauses types (`privacy.html:111`) | [ ] Accepter le DPA de Cloudflare (à vérifier par Maxence) |
| Vercel (Vercel Inc., États-Unis) | Secours des sites, mises à jour des anciennes builds, cron `/api/ping` | IP | États-Unis | **Rien n'est dit** | [ ] Vérifier DPA et transfert ; [ ] plan Hobby réservé à un usage non commercial (`docs/HEBERGEMENT.md:6-9`) : décider de couper ou de payer |
| Resend (Resend, Inc., États-Unis) | Codes de connexion, alertes à l'équipe, lettre (plus tard) | Adresse e-mail, code ; alertes : identifiants, pseudo, motif, nom et numéro de carte coach | États-Unis | Clauses types (`privacy.html:58`) | [ ] DPA Resend ; [ ] dire dans privacy.html que les alertes contiennent ces données |
| Anthropic (Anthropic, PBC, États-Unis) | Lecture IA de l'import | Lignes douteuses du programme, photo telle quelle | États-Unis | Clauses types dans le DPA des conditions commerciales (`privacy.html:229`) | [ ] Vérifier que le DPA s'applique à ton compte API ; [ ] vérifier la durée de 30 jours et la règle « pas d'entraînement » (à vérifier par Maxence) |
| Apple | Connexion, achats, notifications (APNs), Santé, copie iCloud, tranche d'âge | Identifiant anonyme, transactions, jeton et contenu court des notifications | Non dit | Non dit | [ ] Question juriste : sous-traitant (APNs) ou responsable distinct (connexion, App Store, iCloud) ? |
| Google | Connexion, sauvegarde Android | Identifiant, e-mail, nom, URL de photo | Non dit | Non dit | [ ] Question juriste : responsable distinct ? |
| Open Food Facts (association, France) | Recherche d'un code-barres, appel direct depuis l'appareil | Numéro du code-barres, IP | France | Sans objet | [ ] Question juriste : destinataire responsable distinct, pas un sous-traitant ? |
| Boîte de contact@mdlf.app (fournisseur inconnu ici) | Réception des alertes et des demandes de droits | Voir Resend | Non dit | Non dit | [ ] Dire où est hébergée la boîte, et l'ajouter si c'est un sous-traitant |
| Strava | En sommeil (`docs/STRAVA.md`), absent de privacy.html | Rien aujourd'hui | | | [ ] Rien avant le rallumage |

- [ ] Mettre la liste des sous-traitants à jour dans `mentions-legales.html` : GitHub y manque alors qu'il est dans
  `privacy.html:246`.
- [ ] Les coachs : faire qualifier leur rôle. Ils voient et gèrent des données de santé de leurs élèves, écrivent des
  notes et une note sur 10 que l'élève ne voit pas, importent les programmes de leurs élèves vers l'IA (« tu es
  responsable de ce que tu envoies pour lui », `privacy.html:229`). Responsable distinct, responsable conjoint
  (art. 26) ou autre ? Cela change les CGU des coachs et `docs/CONDITIONS_COACH.md`.

---

## 7. AIPD (analyse d'impact, art. 35)

Pourquoi elle est probablement obligatoire (à faire confirmer) : les lignes directrices européennes (WP248) disent
qu'une AIPD est en principe requise quand au moins deux critères sont réunis. Ici :

- Données sensibles : santé (poids, mensurations, photos de corps, sommeil, diète, bilans, cycle, libido).
- Personnes vulnérables : mineurs de 15 à 17 ans.
- Croisement de données : séances, poids, diète, Santé, bilans, réunis chez le coach.
- Suivi régulier d'une personne par un tiers (le coach), avec des bilans planifiés.
- Échelle : à évaluer avec le nombre d'utilisateurs attendu.

`docs/PHOTOS_BILAN.md:115` et `docs/BILANS_MEDIA.md:143` notent déjà « AIPD à envisager » pour les photos, vidéos et
vocaux.

- [ ] Produire une AIPD, au moins pour : partage avec le coach (poids, mensurations, diète, Santé), bilans, photos,
  vidéos et vocaux, visio.
- [ ] Contenu : description des traitements et des flux, nécessité et proportionnalité, risques pour les personnes
  (accès illégitime, modification, disparition), mesures (chiffrement de bout en bout des photos, RLS, purges,
  accords datés), avis sur les risques qui restent.
- [ ] Outil : le logiciel PIA de la CNIL (gratuit) ; garder l'export avec ce document.
- [ ] Demander au juriste si un **DPO** est obligatoire (art. 37.1.c : données de santé « à grande échelle » comme
  activité de base).

---

## 8. Registre des traitements (art. 30)

L'exemption des moins de 250 salariés ne joue pas pour les données sensibles ni pour un traitement régulier : le
registre est à tenir. Traitements tirés du code :

- [ ] Compte et connexion (Apple, Google, code e-mail), journal des moyens de connexion, suppression du compte.
- [ ] Synchronisation des séances, programmes, exercices, notes, défis, réglages communs, version de l'app.
- [ ] Social : recherche, abonnés, séances visibles, réactions, commentaires, activité, blocages.
- [ ] Photo de profil et sa modération.
- [ ] Signalements et modération (4 tables, alertes e-mail).
- [ ] Suivi par un coach : lien, séances vues, programmes et plans envoyés, commentaires, messages, planning, notes du
  coach, code d'invitation.
- [ ] Partages avec le coach : poids, mensurations, diète, pas, sommeil, cardio (données de santé).
- [ ] Bilans : questions, réponses, accord daté, cycle, déclaration 18 ans, retour et note du coach.
- [ ] Photos de bilan, vidéos et vocaux chiffrés, ordinateurs reliés du coach.
- [ ] Visio : planification, relais TURN et son plafond.
- [ ] Nutrition : copie des plans sur le compte, recherche Open Food Facts.
- [ ] Import aidé par l'IA (Anthropic), quotas et cache.
- [ ] Demande du rôle coach (nom, numéro de carte, diplôme) et badge carte pro.
- [ ] Abonnement Apple, codes cadeaux, élèves offerts, changement de formule.
- [ ] Parrainage et commissions.
- [ ] Lettre d'information.
- [ ] Notifications push.
- [ ] Rapports d'erreur.
- [ ] Sauvegardes (GitHub et locales) et exports ponctuels.
- [ ] Demandes d'exercice des droits (contact@mdlf.app).
- [ ] Strava : à ajouter seulement au rallumage.

Pour chacun : finalité, base légale, catégories de données et de personnes, destinataires, transferts, durée,
mesures de sécurité.

---

## 9. ÉCARTS entre privacy.html et le code

Classés du plus grave au moins grave. Chaque écart a été vérifié dans le code.

### 9.1 Sauvegardes : la clé n'est pas « que chez l'éditeur », et GitHub voit la base en clair

- privacy.html : « chiffrée (AES-256) avec une clé que seul l'éditeur détient » ; GitHub, « sous-traitant qui ne peut
  pas la lire » (`privacy.html:57`).
- Code : la phrase de chiffrement est un secret GitHub Actions (`SAUVEGARDE_CLE`,
  `.github/workflows/sauvegarde-base.yml:113-123`). Le dump est fait **en clair** sur la machine de GitHub (`:70`), puis
  restauré en clair dans un Postgres jetable de cette machine (`:84-96`), avant d'être chiffré.
- Aussi : sur ton PC, la clé (`~/.config/mdlf/sauvegarde_cle`) est sur le même disque que les archives.
- Aussi : `docs/SAUVEGARDES.md` dit « Dépôt public par moments ». Sur un dépôt public, les artefacts sont
  téléchargeables par d'autres comptes GitHub (à vérifier par Maxence) : ils restent chiffrés, mais exposés.
- [ ] Corriger le texte, ou changer le montage (par exemple chiffrement avec une clé publique, sans phrase secrète chez
  GitHub ; le dump en clair sur le runner resterait à dire).

### 9.2 Exports en clair de tables de production sur ton PC

- privacy.html décrit seulement des sauvegardes chiffrées, 30 copies locales (`privacy.html:57`).
- Constaté : `~/.local/share/mdlf/sauvegardes/prod_20261117_payant/tables/`, `prod_20261118_vague3/tables/` (fichiers
  JSON par table : `public.coach_shared_weights.json`, `public.coach_shared_measures.json`, `public.coach_messages.json`,
  `private.identity_events.json`…) et `prod_20261126_demo/` (liens coach, élèves). Non chiffrés, sans durée, hors
  rotation. Contenu non ouvert au-delà des noms et d'un en-tête.
- [ ] Les effacer ou les chiffrer, et fixer une règle pour les exports de travail (durée, chiffrement).

### 9.3 Demande du rôle coach : « 1 an après un refus ou un retrait » n'existe pas

- privacy.html : « Conservation : tant que ton rôle coach est actif, puis 1 an après un refus ou un retrait »
  (`privacy.html:100`).
- Code : `public.coach_requests` (`20261030000000_payant_tarifs.sql:241-253`) ; `reject_coach` et `revoke_coach`
  (`:365-387`) ne font que changer le statut. Aucune purge, aucun cron. La demande reste tant que le compte existe.
- [ ] Ajouter une purge datée sur `decided_at`, ou corriger le texte.

### 9.4 Visio : des traces gardées 40 jours, même après la fin du suivi

- privacy.html : « Ces informations sont effacées 30 jours après l'appel, et aussitôt si le suivi s'arrête »
  (`privacy.html:113`).
- Code : `private.visio_turn_grants` (compte, appel, heure de chaque identifiant TURN), sans clé vers l'appel, purgé à
  40 jours (`20261201010000_visio.sql:139-150, 219`). La table sert au plafond de dépense.
- [ ] Le dire dans privacy.html (finalité : plafond de Cloudflare, 40 jours), ou ramener à 30 jours et couper le lien
  avec le compte à la fin du suivi.

### 9.5 Signalements effacés quand le compte signalé est supprimé

- privacy.html : « Les signalements sont gardés 12 mois, puis effacés » (`privacy.html:74`) ; pour les commentaires,
  « 12 mois, comme les autres signalements » (`privacy.html:72`).
- Code : `public.reports.target_user ... on delete cascade` (`20261026050000_social.sql:114`) ;
  `public.comment_reports.author_id` et `session_owner` en cascade (`20261031500000_commentaires.sql:79-80`). Un compte
  signalé qui se supprime efface les signalements contre lui. (Pour les conversations, c'est cohérent : pas de clé,
  `20261031510000_chat_coach.sql:69-71`.)
- Effacer plus tôt n'est pas un problème RGPD en soi, mais le texte est faux et la modération perd ses preuves.
- [ ] Choisir : garder 12 mois comme les conversations (et le dire), ou écrire « effacés aussi si le compte visé est
  supprimé ».

### 9.6 Purges « au plus tard » qui ne sont pas planifiées

- privacy.html promet des maximums : rapports d'erreur « au plus tard 90 jours » (`privacy.html:224`), import IA
  « 70 jours au plus » (`privacy.html:229`), changement de formule « 30 jours au plus » (`privacy.html:167`),
  ordinateurs reliés « au plus tard 90 jours ».
- Code : ces purges ne tournent que quand un nouvel événement arrive (`20261129010000_erreurs_prod.sql:54`, et
  seulement pour une erreur nouvelle, pas un doublon ; `20261130010000_import_ia.sql:92, 146` ;
  `20261116030000_eleves_gratuits.sql:73` ; `20261127040000_photos_web_appairage.sql:100`). Sans activité, rien
  n'est effacé.
- [ ] Ajouter une tâche pg_cron par table (comme pour la visio et la santé), ou adoucir le texte.

### 9.7 Badge retiré par l'administrateur gardé sans limite

- privacy.html : « Conservation : tant que tu gardes le badge » (`privacy.html:101`).
- Code : un badge retiré par l'admin passe en `removed` et la ligne (numéro, motif, note) reste jusqu'à un `delete` à la
  main (`20261117090000_badge_carte_pro.sql:24-25, 37-38, 217`). Un coach qui perd son rôle garde aussi sa ligne.
- [ ] Fixer une durée (par exemple 1 an, comme la demande coach) et la dire.

### 9.8 Traces techniques non annoncées

- Journal des moyens de connexion, 30 jours (`20261026020000_journal_identites.sql:30-55`).
- File des notifications (destinataire, auteur, type), 7 jours (`20261031900000_notifications_push.sql:47-57, 264`).
- Limites de fréquence par compte et par action, sans durée fixe (`20261027100000_coach.sql:144`).
- Comptes vides du site coach, 30 jours (`20261128010000_compte_vide_site_coach.sql:128-129`).
- Interdiction de photo de profil avec note de l'admin, sans durée (`20261117010000_photo_profil.sql:66-70`).
- Supabase Auth garde en principe l'IP et le navigateur de chaque session et un journal d'audit (à vérifier par
  Maxence, sans requête sur la prod depuis ce document) ; ces tables sont dans les sauvegardes (`docs/SAUVEGARDES.md`,
  « schéma auth, sessions »). privacy.html ne parle de l'IP que « le temps de la requête » (`privacy.html:39`).
- [ ] Ajouter un paragraphe « Sécurité et journaux techniques » à privacy.html (finalité, durée).

### 9.9 Alertes à l'équipe : contenu et boîte de réception

- privacy.html dit qu'une alerte part par Resend (`privacy.html:74, 100`), sans dire ce qu'elle contient ni combien de
  temps elle reste dans la boîte.
- Code : l'e-mail de demande coach contient le nom sur la carte, le numéro de carte et le diplôme
  (`supabase/functions/coach-request-alert/alert-policy.js:24-34`) ; l'e-mail de signalement contient les identifiants
  du signalant et du visé, le pseudo et les détails (`supabase/functions/report/report-policy.js:88-106`).
- [ ] Fixer une règle de tri de la boîte contact@mdlf.app (même durée que la table), et dire où elle est hébergée.

### 9.10 Informations obligatoires qui manquent dans privacy.html

- Base légale absente pour plusieurs traitements, dont le partage du poids et des mensurations (section 2).
- Droits : `privacy.html:239` cite accès, rectification, effacement, opposition, retrait. Manquent la limitation
  (art. 18), la portabilité (art. 20) et les directives après le décès (art. 85 de la loi Informatique et Libertés).
- Transfert hors UE de Supabase (entité à Singapour) et de Vercel non dit.
- [ ] Compléter ces trois points.

### 9.11 Petits écarts entre pages

- `mentions-legales.html` (section « Hébergement et prestataires ») ne cite pas GitHub, que `privacy.html:246` cite.
- `docs/JURIDIQUE.md` cite encore Vercel comme hébergeur principal (les sites sont chez Cloudflare depuis le 25/11,
  `docs/HEBERGEMENT.md:3`).
- [ ] Aligner.

### Points vérifiés et cohérents

- Poids noté avec une séance : retiré avant l'envoi au serveur (`js/data/sync.js:114, 119`).
- Sexe, année de naissance, taille, mensurations, pesées, repas cochés, eau : jamais synchronisés
  (`js/data/sync.js:74-78`).
- Rapports d'erreur : appel anonyme, IP jamais écrite (empreinte salée en mémoire,
  `supabase/functions/error-report/index.ts:3-8, 16-23`), message sans chiffres ni @ refusé par la base
  (`20261129010000_erreurs_prod.sql:23`).
- Import IA : aucun texte gardé, cache lié au compte (`supabase/functions/plan-import-ai/core.ts:136-138`), compte mis à
  null à la suppression (`20261130010000_import_ia.sql:42`), Haiku seul, journaux de la bibliothèque coupés
  (`supabase/functions/plan-import-ai/index.ts:57-60`).
- Santé partagée et diète : 90 jours par cron, effacées en décochant (cascade).
- Bilans : 24 mois par cron ; accord daté et versionné ; libido et cycle refusés sans déclaration 18 ans.
- Signalements : purge à 12 mois par cron pour les trois tables.
- Appels visio : 30 jours par cron, effacés avec le lien.
- Jetons de notification : 60 jours, purge appelée chaque minute.
- Suppression du compte : cascade, fichiers des trois compartiments, révocation Apple et Strava au mieux.
- Strava : en sommeil, absent de privacy.html, cohérent avec `docs/STRAVA.md`.
- Photos de bilan, vidéos, vocaux : seul le chiffré est sur le serveur ; la purge horaire existe dans le code
  (`supabase/functions/coach-photos-purge/index.ts`).
- Comparaison FR et EN : pas faite ligne à ligne ; aucun écart n'a sauté aux yeux dans les passages lus.

---

## 10. Ce qui demande ta décision ou ton feu vert

- [ ] **Sauvegardes** : garder le montage actuel et corriger le texte, ou passer à un chiffrement par clé publique
  (9.1). Effacer ou chiffrer les exports en clair du PC (9.2).
- [ ] **Durées** : ajouter les purges manquantes (demande coach, badge retiré, tâches cron des purges opportunistes,
  TURN) ou adapter privacy.html. Chaque correction de code est une migration à appliquer avec ton feu vert.
- [ ] **Signalements** du compte supprimé : garder 12 mois ou effacer (9.5).
- [ ] **Comptes inactifs** : durée au bout de laquelle un compte non utilisé est effacé (avec un e-mail avant ?).
- [ ] **Mineurs** : visio et messages coach adulte et mineur, âge minimum du compte, preuve de la déclaration 15 ans.
- [ ] **Consentement** : feuille d'accord pour poids, mensurations, diète, comme pour Santé ; version du texte partout.
- [ ] **Diagnostics** : interrupteur pour s'opposer ou non.
- [ ] **Retrait de l'accord des bilans** : effacer les bilans déjà envoyés ou les laisser chez le coach (avis juriste).
- [ ] **Vercel Hobby** pour un usage commercial : couper le secours ou passer à un plan payant.
- [ ] **Juriste** : lui donner ce document, `privacy.html`, `cgu.html`, `cgv.html`, `mentions-legales.html`,
  `docs/CONDITIONS_COACH.md` et `docs/juridique/contrats/`. Questions principales : séances et poids en art. 9,
  consentement des 15-17 ans aux données de santé, rôle des coachs (responsables ?), qualification d'Apple, Google et
  Open Food Facts, AIPD et DPO, retrait de l'accord des bilans.
- [ ] **Hors code** : accepter les DPA (Supabase, Cloudflare, Resend, Anthropic, GitHub, Vercel), faire l'AIPD avec
  l'outil PIA de la CNIL, tenir le registre (section 8).
- [ ] **État de la prod** : vérifier toi-même quelles migrations sont appliquées, pour que privacy.html ne décrive que ce
  qui marche le jour de la sortie (visio, vidéos et vocaux, import IA, rapports d'erreur sont marqués « pas appliquée »
  dans leurs en-têtes).
