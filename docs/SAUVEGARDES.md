# Sauvegardes de la base

L'offre gratuite de Supabase ne fait **aucune** sauvegarde (ni quotidienne, ni PITR). Le workflow
`.github/workflows/sauvegarde-base.yml` en fait une chaque nuit (02:41 UTC) et à la demande :

```sh
gh workflow run sauvegarde-base.yml -R Maxencedlff/Muscu
```

## Ce que contient une sauvegarde

Un artefact GitHub `mdlf-base-AAAAMMJJ-HHMM` gardé **90 jours**, qui contient un seul fichier
`mdlf-base-….tar.gpg` (archive tar chiffrée en AES-256, gpg symétrique). Déchiffrée, l'archive donne
`sauvegarde/` :

| Fichier | Contenu |
|---|---|
| `base.dump` | `pg_dump -Fc` de toute la base : `public`, `auth` (comptes, identités Apple/Google, sessions), `storage` (buckets et métadonnées des fichiers), `private`, `coach_photo_rls`, `cron` (tâches planifiées), `vault` (secrets **chiffrés**) |
| `roles.sql` | Rôles et appartenances (`pg_dumpall --roles-only`), **sans mots de passe** |
| `comptes.txt` | Nombre de lignes de chaque table au moment du dump |
| `comptes.sql` | La requête qui produit `comptes.txt` (à relancer après une restauration) |
| `infos.txt` | Date, version du serveur et de pg_dump, commit |

Chaque nuit, le workflow **restaure** le dump dans un Postgres jetable et compare les comptes de
lignes : il échoue si une table qui a des lignes en prod revient vide.

### Ce qui n'est PAS dans la sauvegarde

- **Les fichiers eux-mêmes** du Storage (photos de bilan, etc.) : seules leurs métadonnées
  (`storage.objects`) y sont. Ils ont leur propre sauvegarde depuis le 01/12/2026 : section
  « Fichiers du Storage » plus bas.
- **Les mots de passe des rôles** et les réglages du projet (Auth, SMTP, URL de redirection, secrets
  des fonctions Edge) : ils se règlent par la Management API ou le tableau de bord.
- **Les secrets du Vault** sont exportés chiffrés avec une clé propre au projet Supabase : sur un
  nouveau projet, ils sont illisibles. Les recréer à la main (`push_cron_secret`,
  `photos_purge_secret`, valeurs dans `~/.config/mdlf/`).
- **Le code des fonctions Edge** : il est dans le dépôt (`supabase/functions/`).

## Règle : jamais d'export en clair (01/12/2026)

Aucune copie de la base de production, entière ou en partie (une table en JSON, un `\copy`, un `pg_dump` de
travail avant une migration), ne reste en clair sur un disque, ni sur le PC ni dans un dépôt. Une copie de travail se
chiffre dès sa création, avec la même phrase (`gpg --symmetric --cipher-algo AES256 --passphrase-file
~/.config/mdlf/sauvegarde_cle`), en écrivant directement dans le chiffrement (`… | gpg … -o fichier.gpg`, jamais un
fichier en clair chiffré ensuite), et s'efface au plus tard 90 jours après, comme les sauvegardes (`privacy.html`,
« Jamais d'extraction en clair »). Une copie déchiffrée pour une restauration se fait dans un dossier jetable, effacé
juste après.

Garde : `tests/unit/juridique.mjs` (« jamais d'export en clair ») refuse tout script de `scripts/`, `tools/` ou
`.github/workflows/` qui lance `pg_dump`, `pg_dumpall` ou `\copy` sans `gpg --symmetric`, et tout artefact GitHub
d'un tel workflow qui ne finit pas par `.gpg`. Aucun script d'export de tables n'existe dans le dépôt aujourd'hui : les
exports en clair de novembre (`prod_2026111*`, `prod_20261126_demo`) ont été effacés du PC.

## Où sont les clés

- Phrase de déchiffrement : secret CI `SAUVEGARDE_CLE`, copie locale `~/.config/mdlf/sauvegarde_cle`
  (chmod 600). **Sans elle, les sauvegardes sont perdues** : en garder une copie hors du PC
  (gestionnaire de mots de passe).
- Mot de passe de la base : secret CI `SUPABASE_DB_PASSWORD`, copie locale
  `~/.config/mdlf/supabase_db_pass`. S'il est changé, mettre à jour le secret :
  `gh secret set SUPABASE_DB_PASSWORD -R Maxencedlff/Muscu < ~/.config/mdlf/supabase_db_pass`.

## Restaurer

Il faut `pg_restore` de la **même version majeure** que le serveur (Postgres 17 aujourd'hui, voir
`infos.txt`). Sous Ubuntu/WSL : dépôt PGDG puis `sudo apt install postgresql-17 postgresql-client-17`.

### 1. Télécharger et déchiffrer

```sh
mkdir -p ~/restauration && cd ~/restauration
gh run list -R Maxencedlff/Muscu -w sauvegarde-base.yml -L 5          # choisir une exécution réussie
gh run download <id> -R Maxencedlff/Muscu                             # donne mdlf-base-…/mdlf-base-….tar.gpg
gpg --batch --pinentry-mode loopback --passphrase-file ~/.config/mdlf/sauvegarde_cle \
    -d mdlf-base-*/mdlf-base-*.tar.gpg | tar -xf -
cat sauvegarde/infos.txt
```

### 2a. Vérifier dans un Postgres local jetable (sans toucher la prod)

Le chemin du dossier de la socket (`-k`) doit faire moins de ~100 caractères : travailler dans un
dossier court comme `~/restauration`.

```sh
B=/usr/lib/postgresql/17/bin; D=$PWD/pg
$B/initdb -D $D/data -U postgres -A trust
$B/pg_ctl -D $D/data -o "-p 55432 -k $D -c listen_addresses=''" -l $D/log start
psql "host=$D port=55432 user=postgres dbname=postgres" -q -f sauvegarde/roles.sql      # erreurs sur postgres/supabase_admin : normales
$B/pg_restore -d "host=$D port=55432 user=postgres dbname=postgres" sauvegarde/base.dump  # erreurs pg_cron/pg_net/vault : normales (extensions Supabase)
psql "host=$D port=55432 user=postgres dbname=postgres" -AtF' ' -f sauvegarde/comptes.sql > restaures.txt
diff sauvegarde/comptes.txt restaures.txt && echo "Comptes identiques"
$B/pg_ctl -D $D/data stop -m fast                                                      # puis rm -rf pg
```

### 2b. Remettre en production (base perdue ou abîmée)

1. **Nouveau projet Supabase** (recommandé) ou projet existant vidé, en Postgres 17, même région
   (eu-west-1). Sur un projet Supabase, les extensions pg_cron, pg_net et supabase_vault existent :
   les erreurs du test local disparaissent.
2. Restaurer **sans** les rôles (Supabase les crée déjà), en tant que `postgres` par le pooler en mode
   session :
   ```sh
   export PGPASSWORD=…   # mot de passe de la base du projet cible
   C="host=aws-0-eu-west-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.<ref> sslmode=require"
   pg_restore -d "$C" --no-owner --no-privileges -n public -n private -n coach_photo_rls sauvegarde/base.dump
   pg_restore -d "$C" --data-only -n auth -n storage --disable-triggers sauvegarde/base.dump
   ```
   Les schémas `auth` et `storage` appartiennent à Supabase : on n'y remet que les **données**
   (comptes, identités, buckets, métadonnées). Les droits (GRANT, RLS) de `public` viennent du dump
   sans `--no-privileges` si le projet cible a les mêmes rôles : relancer alors la 1re commande sans
   `--no-privileges` sur un projet neuf, ou rejouer `supabase/migrations/`.
3. Recréer les tâches cron et les secrets du Vault (voir plus haut), redéployer les fonctions Edge
   et leurs secrets, régler Auth (site_url, redirections, Apple, Google, SMTP).
4. Relancer `comptes.sql` sur la nouvelle base et comparer à `comptes.txt`.
5. Si la référence du projet a changé : mettre à jour l'URL et la clé publique dans l'app
   (nouvelle mise à jour), et `PGUSER` dans `sauvegarde-base.yml`.

## Fichiers du Storage

Aucune sauvegarde de Supabase ne contient les fichiers, sur aucun plan. Depuis le 01/12/2026, **chaque nuit**, une
archive chiffrée de **tous les buckets** (aujourd'hui `coach-photos`, `profile-photos`, `checkin-media`), avec la même
clé et le même chiffrement que la base (gpg symétrique AES-256, phrase `SAUVEGARDE_CLE`) :

| Où | Quand | Gardée | Fichier |
|---|---|---|---|
| Artefact GitHub (`.github/workflows/sauvegarde-fichiers.yml`) | 02:53 UTC | **30 jours** (GitHub efface les plus anciens) | `mdlf-fichiers-AAAAMMJJ-HHMM.tar.gpg` |
| PC, `~/.local/share/mdlf/sauvegardes/fichiers/` (`sauvegarde_fichiers_locale.sh`, lancé à la fin de `sauvegarde_locale.sh`, tâche Windows `MDLF_Sauvegarde_base`) | 03:10 heure de Paris | **30 dernières** | `mdlf-fichiers-AAAAMMJJ-HHMM-local.tar.gpg` |

Le cœur est `scripts/sauvegarde-fichiers.mjs` (testé par `tests/unit/sauvegarde-fichiers.mjs` contre un faux Storage local) :
- il liste chaque bucket et ses dossiers par l'API Storage, télécharge les fichiers **en mémoire**, et sort une archive
  tar sur sa sortie standard, **directement dans gpg** : rien n'est jamais écrit en clair sur le disque, et le script
  refuse d'écrire vers un terminal ;
- le journal ne donne que des nombres par bucket (fichiers, Mo), **jamais un nom de fichier** (les chemins portent des
  identifiants de comptes) ni la clé ;
- les fichiers des bilans, déjà chiffrés de bout en bout par l'app (`docs/PHOTOS_BILAN.md`, `docs/BILANS_MEDIA.md`),
  sont copiés tels quels, octet pour octet, sans être lus : la copie reste illisible sans la clé du coach ;
- dans l'archive, seulement des noms fixes : `sauvegarde-fichiers/manifeste.json` (réglages des buckets ; pour chaque
  fichier : bucket, chemin, type, taille, sha256) et `sauvegarde-fichiers/objets/000001…` ;
- taille : le plan gratuit plafonne à 1 Go ; au-delà de 1,5 Go le script s'arrête en échec (le plan Pro sera alors
  pris, `docs/ALERTE_MAIL.md`). Aujourd'hui : 0 fichier (vérifié le 01/12/2026), l'archive fait moins de 1 Ko ;
- chaque nuit, l'archive est relue : déchiffrée **en mémoire** (tube `gpg -d | … verifie`), chaque taille et chaque
  empreinte comparées au manifeste.

### Clé de lecture du Storage

- **CI** : secret `SUPABASE_STORAGE_KEY`, **à créer** (sans lui, le workflow échoue avec « Secret SUPABASE_STORAGE_KEY
  manquant »). Recommandé : une clé secrète **dédiée**, révocable seule, plutôt que la clé `default` :
  tableau de bord › Project Settings › API Keys › *Secret keys* › **New secret key**, nom `sauvegarde-fichiers`, puis
  ```sh
  gh secret set SUPABASE_STORAGE_KEY -R Maxencedlff/Muscu     # coller la clé sb_secret_… quand il la demande
  ```
  Une clé secrète a tous les droits côté serveur (Supabase ne propose pas de clé Storage en lecture seule) : elle ne
  sert qu'à ce workflow, qui ne lit que l'API Storage.
- **PC** : rien à faire, la clé est relue chaque nuit par l'API de gestion (`~/.config/mdlf/supabase_token`) et reste en mémoire.

### Restaurer les fichiers

Toujours **après** la base (2b plus haut) : la base remet les métadonnées (`storage.objects`) et les buckets, les fichiers
viennent ensuite. Rien n'est écrit en clair : l'archive passe de `gpg -d` au script par un tube.

```sh
cd /mnt/c/Users/maxde/ppl-training
# Archive : la plus récente du PC, ou un artefact GitHub
gh run list -R Maxencedlff/Muscu -w sauvegarde-fichiers.yml -L 5
gh run download <id> -R Maxencedlff/Muscu -D ~/restauration      # donne mdlf-fichiers-…/mdlf-fichiers-….tar.gpg
A=~/restauration/mdlf-fichiers-*/mdlf-fichiers-*.tar.gpg          # ou ~/.local/share/mdlf/sauvegardes/fichiers/<le plus récent>
G="gpg --batch --quiet --pinentry-mode loopback --passphrase-file $HOME/.config/mdlf/sauvegarde_cle -d"

# 1. Contrôle seul : déchiffre, vérifie chaque taille et chaque empreinte, n'envoie rien
$G $A | node scripts/sauvegarde-fichiers.mjs verifie

# 2. Cible : URL et clé secrète du projet où restaurer (clé gardée dans la variable, jamais dans un fichier)
export SUPABASE_URL=https://<ref>.supabase.co
read -rs SUPABASE_STORAGE_KEY && export SUPABASE_STORAGE_KEY

# 3a. Essai sans risque : un seul bucket vers un bucket fictif, créé par le script
$G $A | node scripts/sauvegarde-fichiers.mjs restaure --bucket profile-photos --vers essai-restauration
# 3b. Tout restaurer (les buckets absents sont recréés avec leurs réglages ; un fichier déjà présent est gardé)
$G $A | node scripts/sauvegarde-fichiers.mjs restaure
#     Sur la production elle-même, le script exige --production ; --remplace écrase les fichiers déjà présents
```

Ce qui est vérifié avant le premier envoi : l'archive entière (tailles, sha256, noms de buckets et de chemins), sinon
rien n'est envoyé. Ensuite : `select bucket_id, count(*) from storage.objects group by 1;` doit redonner les comptes du
journal de la sauvegarde. Après l'essai 3a, supprimer le bucket `essai-restauration` (tableau de bord › Storage).

**Essai fait le 01/12/2026** : sur un faux Storage local (`tests/unit/sauvegarde-fichiers.mjs`, à chaque envoi en CI),
1 005 fichiers dans trois buckets (dossiers imbriqués, plus d'une page de liste, fichier vide, binaire, blob chiffré
comme un bilan) : sauvegarde → vrai gpg → fichier chiffré sans aucun clair → `gpg -d` → restauration dans un autre faux
Storage, **identique octet pour octet** ; un seul bucket vers un bucket fictif ; archive abîmée, mauvaise phrase et
production sans `--production` refusées sans rien envoyer. Sur la vraie production (lecture seule) : sauvegarde de
0 fichier dans les trois buckets, chiffrée puis relue.

## Choix retenus

- **Artefact chiffré plutôt que dépôt dédié** : pas de jeton supplémentaire avec droit d'écriture
  dans les secrets CI ; 90 jours de profondeur ; une archive fait ~1 Mo, très loin du quota.
  Limite : si le dépôt Muscu est supprimé, les sauvegardes partent avec. Pour une copie hors GitHub,
  télécharger de temps en temps une archive (elle reste chiffrée).
- **Fichiers : un workflow à part, 30 jours**, plutôt qu'une étape de plus dans celui de la base : une panne du Storage
  ne fait pas échouer la sauvegarde de la base, et 30 jours d'archives d'au plus 1 Go restent raisonnables (90 jours ×
  1 Go serait trop). Une copie complète chaque nuit plutôt qu'incrémentale : plus simple à restaurer, et rien en clair
  à garder entre deux nuits pour comparer.
- **gpg plutôt qu'age** : présent d'office sur les runners et sous WSL, rien à installer.
- **Pooler en mode session** : la connexion directe n'existe qu'en IPv6, absente des runners
  GitHub. Le mode transaction (port 6543) ne convient pas à pg_dump.
- **Pas de restriction d'adresses IP sur la base** : les runners GitHub changent d'adresse à chaque
  exécution ; filtrer casserait la sauvegarde. La base est protégée par SSL imposé et un mot de passe
  aléatoire de 40 caractères.
- **Dépôt public par moments** : GitHub désactive les workflows planifiés d'un dépôt public sans
  activité depuis 60 jours ; un e-mail prévient, il suffit de le réactiver.
