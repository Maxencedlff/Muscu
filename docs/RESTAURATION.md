# Restaurer une sauvegarde dans un projet de test jetable

État au 01/12/2026 : **procédure écrite, rien n'est lancé.** Aucun projet créé, aucune restauration faite. Complète
`docs/SAUVEGARDES.md` (contenu des sauvegardes, clés, commandes de base), sans le recopier.

Le but : prouver, une fois avant la sortie puis tous les trois mois, qu'une sauvegarde **se remet vraiment en
service** sur Supabase, pas seulement dans un Postgres nu (ce que le workflow fait déjà chaque nuit).

## 1. Ce que Supabase permet (doc lue le 01/12/2026)

Sources : https://supabase.com/docs/guides/platform/backups, https://supabase.com/pricing,
https://supabase.com/docs/guides/platform/clone-project,
https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore.

| | Plan gratuit (aujourd'hui) | Pro (25 $/mois) | PITR (option du Pro) |
|---|---|---|---|
| Sauvegarde automatique | **aucune** (« Automatic backups: Not included ») | **une par jour, gardée 7 jours** (14 en Team, jusqu'à 30 en Enterprise) | restauration **à la seconde près** sur la fenêtre choisie |
| Prix | 0 | 25 $/mois, 10 $ de calcul inclus (instance Micro) | 7 jours ≈ **100 $/mois** (0,137 $/h), 14 jours ≈ 200 $, 28 jours ≈ 400 $. Pas besoin d'une instance plus grosse. Les sauvegardes quotidiennes s'arrêtent quand le PITR est allumé |
| « Restaurer dans un nouveau projet » | non | oui (plans payants, sauvegardes physiques) : même région, schéma, données, rôles, comptes Auth | oui |
| Fichiers du Storage | **jamais dans aucune sauvegarde** de Supabase, quel que soit le plan : seulement leurs métadonnées | idem | idem |

Ce que « Restaurer dans un nouveau projet » ne copie pas : fichiers du Storage, fonctions Edge, réglages Auth et clés
d'API, réglages Realtime, intégrations. Les tâches pg_cron et pg_net **repartent dès la fin** de la restauration.

**Ce qui est en place aujourd'hui, gratuit :** le pg_dump chiffré de chaque nuit (`.github/workflows/sauvegarde-base.yml`,
02:41 UTC, AES-256 par gpg, artefact GitHub gardé 90 jours, restauration de contrôle dans un Postgres jetable). C'est
exactement « l'alternative gratuite tout de suite » : **elle existe déjà**, il ne manque que l'essai sur un vrai projet
Supabase (ce document) et la copie des fichiers du Storage (section 6).

## 2. Où restaurer : deux cibles possibles

| Cible | Pour | Contre |
|---|---|---|
| **A. Supabase local** (`supabase start`, Docker) | Rien en ligne, aucune donnée ne quitte le PC. Mêmes schémas `auth`, `storage`, extensions pg_cron, pg_net, vault | Docker sous WSL : plusieurs Go de mémoire (règle : ne pas faire planter WSL). Pas le vrai réseau Supabase (pooler, SSL) |
| **B. Projet Supabase jetable** (gratuit, eu-west-1, Postgres 17) | Le vrai chemin d'une panne : pooler, SSL, rôles de Supabase | **Copie de données réelles** dans un second projet : à supprimer le jour même. Le plan gratuit compte un nombre limité de projets actifs : vérifie combien tu en as déjà |

Recommandation : **B une fois avant la sortie** (c'est le seul essai qui prouve la remise en service), puis A tous les
trois mois si tu préfères ne plus copier de données réelles en ligne.

## 3. Règles de sûreté du projet jetable (à lire avant)

- [ ] Nom explicite : `mdlf-restauration-essai-AAAAMMJJ`, même organisation, région **eu-west-1** (Irlande, comme la
  production : la politique de confidentialité annonce l'Union européenne).
- [ ] **Aucun SMTP** réglé dans Auth : sinon une action de test pourrait écrire à de vrais utilisateurs.
- [ ] **Aucune fonction Edge déployée avec de vrais secrets** (APNs, Resend, Apple, Anthropic, Strava) : sinon une
  tâche ou un essai pourrait pousser une notification sur un vrai iPhone ou écrire à quelqu'un.
- [ ] Tâches planifiées : vérifier qu'il n'y en a aucune (`select jobname from cron.job;`, voir l'étape 4.5).
- [ ] Mot de passe de la base généré au hasard, gardé seulement le temps de l'essai.
- [ ] **Projet supprimé le jour même**, après les contrôles. Noter la date de suppression (preuve pour le registre
  des traitements, `docs/RGPD_RELECTURE.md`).

## 4. Étapes (cible B), avec le temps estimé

Prérequis : `pg_restore` et `psql` en **version 17** (`sudo apt install postgresql-client-17`, dépôt PGDG,
`docs/SAUVEGARDES.md`), `gh` connecté, la phrase `~/.config/mdlf/sauvegarde_cle`.

| # | Étape | Temps |
|---|---|---|
| 1 | Créer le projet jetable (tableau de bord › New project), attendre qu'il soit prêt | 5 min |
| 2 | Télécharger et déchiffrer la dernière sauvegarde réussie (`docs/SAUVEGARDES.md`, « 1. Télécharger et déchiffrer ») | 3 min |
| 3 | Restaurer `public`, `private`, `coach_photo_rls`, puis les **données** de `auth` et `storage` (`docs/SAUVEGARDES.md`, « 2b », avec la chaîne de connexion du projet jetable, pooler en mode session, port 5432) | 5 à 10 min (dump d'environ 1 Mo aujourd'hui) |
| 4 | Contrôles (section 5) | 15 min |
| 5 | Supprimer le projet (Settings › General › Delete project), effacer le dossier `~/restauration` | 2 min |
| | **Total** | **30 à 40 min** |

Détails de l'étape 3 :
1. `pg_restore ... -n public -n private -n coach_photo_rls` puis `pg_restore --data-only -n auth -n storage --disable-triggers`.
2. Erreurs attendues : propriétaire `supabase_admin` sur quelques objets ; si une erreur bloque, la doc de Supabase
   conseille de commenter les lignes `ALTER ... OWNER TO "supabase_admin"` (passer par un `pg_restore -f` vers un fichier SQL).
3. Droits : sur un projet neuf, relancer la première commande **sans** `--no-privileges`, ou rejouer `supabase/migrations/`
   avant les données.
4. Le schéma `cron` n'est **pas** restauré par ces commandes : aucune tâche ne repart. Contrôle : `select count(*) from cron.job;` → 0.
5. Les secrets du coffre (`vault`) sont illisibles sur un autre projet (clé propre au projet) : normal, ne pas les recréer
   pour un essai.

## 5. Ce qu'il faut vérifier après la restauration

- [ ] **Comptes de lignes** : `psql "$C" -AtF' ' -f sauvegarde/comptes.sql > restaures.txt && diff sauvegarde/comptes.txt restaures.txt`
  → identiques (hors `cron`, `vault` et tables vidées exprès).
- [ ] **RLS active partout** :
  `select tablename from pg_tables where schemaname = 'public' and not rowsecurity;` → aucune ligne.
- [ ] **Aucun droit oublié pour `anon`** : `select table_name, privilege_type from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public';`
  → seulement ce que prévoient les migrations (`app_config`, colonnes `key` et `value`).
- [ ] **Conseiller de Supabase** sur le projet jetable : `supabase_advisors.sh <ref du projet jetable>` (ou Advisors dans le
  tableau de bord) : pas plus d'alertes qu'en production.
- [ ] **Fonctions SQL** : même nombre que la production
  (`select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private');`).
- [ ] **Comptes** : `select count(*) from auth.users;` et `select provider, count(*) from auth.identities group by 1;`
  (Apple, Google, e-mail) identiques à `comptes.txt`.
- [ ] **Un compte lit ses données** : en SQL, `set role authenticated; set request.jwt.claims = '{"sub":"<uid de ton compte>","role":"authenticated"}'; select count(*) from public.sessions;`
  → tes séances, et `select count(*) from public.sessions where user_id <> '<uid>';` → 0. Puis `reset role;`.
- [ ] **Droit d'accès** : `select private.access_json('<uid>');` rend le même état qu'en production.
- [ ] **Storage** : `select bucket_id, count(*) from storage.objects group by 1;` donne les métadonnées, mais **les fichiers
  n'existent pas** (une photo de bilan ne s'ouvrirait pas). C'est attendu ; voir section 6.
- [ ] Noter dans ce fichier la date, la sauvegarde utilisée (`infos.txt`), le temps réel et les surprises.

## 6. Le trou à combler : les fichiers du Storage

Trois espaces de fichiers (`coach-photos`, `checkin-media`, `profile-photos`) ne sont **dans aucune sauvegarde**, ni la
nôtre ni celle du Pro. Une perte du projet perdrait les photos de bilan (chiffrées pour le coach), les vidéos et vocaux
des bilans, et les photos de profil. Les données des séances, elles, sont aussi sur les iPhones.

Proposition (à valider, rien n'est fait) : ajouter au workflow de nuit une copie des objets par l'API S3 du Storage
de Supabase (clé S3 dédiée en lecture seule, dans les secrets CI), chiffrée comme la base, en artefact séparé. À peser :
le volume (jusqu'à 1 Go sur le plan gratuit, plus de 90 jours × 1 Go en artefacts serait trop), donc plutôt une copie
**incrémentale** vers un stockage chiffré hors GitHub, ou accepter la perte des médias en cas de panne totale et le dire
dans la politique de confidentialité. Les photos de bilan sont déjà chiffrées de bout en bout : leur copie ne serait
lisible que par le coach.

## 7. Après la sortie : passer au Pro ?

- Le Pro (25 $/mois) ajoute 7 jours de sauvegardes quotidiennes et la restauration dans un nouveau projet en quelques
  clics. Il sera de toute façon nécessaire avant 1 Go de stockage (alerte `StorageQuotaNear`, `docs/ALERTE_MAIL.md`).
- Le PITR (≈ 100 $/mois) n'est utile que si perdre jusqu'à 24 h d'écritures est grave : les séances vivent aussi sur
  les iPhones et repartent à la synchro suivante. **Pas nécessaire au lancement.**
- Garder le pg_dump chiffré même au Pro : 90 jours de profondeur, hors de Supabase.

## Ce qui demande ton feu vert

1. **Créer le projet jetable** (copie de données réelles en ligne pendant l'essai, supprimée le jour même), ou choisir
   la cible locale A.
2. La date de l'essai (avant la sortie) et la fréquence ensuite (proposé : tous les trois mois).
3. La sauvegarde des fichiers du Storage (section 6) : copie chiffrée, ou perte acceptée et dite.
4. Le passage au Pro (et non au PITR) au moment de la sortie ou à la première alerte de stockage.
