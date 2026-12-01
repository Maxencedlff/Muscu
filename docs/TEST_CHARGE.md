# Test de charge avec k6 : le plan

État au 01/12/2026 : **plan et scripts écrits, rien n'est lancé.** Aucun projet créé, aucun compte de charge, aucune
requête envoyée. **Jamais contre la production** : les scripts refusent l'adresse du projet `yopptmdjtnezmccdvaxf`
avant toute requête (`tools/charge/garde.mjs`, repris dans `mdlf.k6.js`), et `seed.sql` refuse une base qui contient
un seul vrai compte.

Déjà dans le dépôt, à ne pas confondre : `charge-coach.yml` mesure **l'app côté coach** avec 50, 150 et 300 élèves,
dans un navigateur simulé, sans serveur. Ici, on mesure **le serveur** (Supabase) avec beaucoup d'utilisateurs à la fois.

## 1. La question

Avec 100, 500 puis 1 000 personnes qui ouvrent l'app en même temps, est-ce que le serveur répond vite, sans erreur, et
qu'est-ce qui lâche en premier (processeur de la base, connexions, fonctions Edge, une requête SQL lente) ?

## 2. Les fichiers (`tools/charge/`)

| Fichier | Rôle |
|---|---|
| `garde.mjs` | Refuse la production et tout hôte qui n'est ni Supabase local ni `<ref>.supabase.co` |
| `preparer.mjs` | Crée les comptes `charge-0001@charge.test`… par l'API d'administration du projet de **test**, les connecte, écrit `out/users.json` (jetons, ignoré par git, droits 600). Mot de passe tiré au hasard, jamais écrit |
| `seed.sql` | Profils (social allumé), 20 coachs validés avec 20 élèves chacun, abonnements du social en anneau, 60 séances par compte. Rejouable. Essayé le 01/12 sur un Postgres local jetable (migrations du dépôt) : 500 comptes, 400 liens coach, 2 500 abonnements, 30 000 séances en 4 s ; les deux gardes refusent bien |
| `mdlf.k6.js` | Le test k6 (scénarios et seuils ci-dessous) |
| `.gitignore` | `out/` |

## 3. Les scénarios (ce que l'app fait vraiment)

Une itération k6 = une personne qui ouvre l'app, d'après `syncNow` (`js/data/account.js:835`) et les appels RPC de l'app.

| Étape | Requête | Part des itérations |
|---|---|---|
| Droit d'accès | `rpc/my_access` | 100 % |
| Synchro, réception | `GET sessions` avec curseur `updated_at` (complète la 1re fois, puis le delta moins 5 min) | 100 % |
| Synchro, profil | `GET profiles` | 100 % |
| Synchro, envoi | `POST sessions?on_conflict=user_id,id` (upsert d'une séance) puis upsert du profil | 40 % |
| Social | `rpc/social_state`, `rpc/feed` | 50 % |
| Activité | `rpc/my_activity` | 20 % |
| Coach | `rpc/coach_state`, `rpc/coach_student_sessions` (un élève au hasard), `rpc/coach_progress` | chaque itération d'un coach |
| Élève | `rpc/student_inbox` | 30 % des itérations d'élève |
| Import IA **simulé** | `functions/v1/plan-import-ai` sans clé Anthropic : réponse `503 ai_off` attendue | 1 % |

Puis une pause de 20 à 40 secondes. Ordre de grandeur : 1 000 utilisateurs simultanés ≈ 150 requêtes par seconde.

**Import IA simulé, pourquoi.** Appeler le vrai modèle sous charge coûterait de l'argent chez Anthropic et ne mesurerait
qu'Anthropic. Sans `ANTHROPIC_API_KEY`, la fonction fait tout le chemin jusqu'au modèle (jeton vérifié, corps validé,
démarrage de la fonction) puis répond `ai_off`. Garde : si la fonction répond 200 (vraie clé posée par erreur sur le
projet de test), `setup()` refuse de démarrer et le test s'arrête net en cours de route.

Non couverts, exprès : `verify-purchase` (il faudrait de vraies transactions Apple signées), `delete-account`,
la visio, l'envoi des notifications (APNs), le Storage (photos, médias). À tester à part si besoin.

## 4. Les paliers

| Palier | Comptes à préparer | Durée | Lancer |
|---|---|---|---|
| 100 | `--comptes 100` (avec `--coachs 4 --eleves 20`) | 8 min | `k6 run -e PALIER=100 ...` |
| 500 | `--comptes 500` | 8 min | `-e PALIER=500` |
| 1 000 | `--comptes 1000` | 8 min | `-e PALIER=1000` |

Montée en 2 minutes, 5 minutes de plateau, descente en 1 minute. **On ne passe au palier suivant que si le précédent
tient tous ses seuils.** Entre deux paliers : 10 minutes de repos et lecture des chiffres de Supabase.

## 5. Les seuils (un seuil franchi = palier raté)

| Mesure | Seuil |
|---|---|
| Requêtes en échec (`http_req_failed`) | moins de 1 % |
| Contrôles réussis (`checks`) | plus de 99 % |
| `my_access`, `profile_get`, `social_state` | 95 % sous 500 ms |
| `sync_pull`, `coach_state`, `student_inbox` | 95 % sous 800 ms |
| `sync_push`, `profile_push`, `feed`, `my_activity`, `coach_student_sessions` | 95 % sous 1 s |
| `coach_progress` | 95 % sous 1,5 s |
| `plan_import_ai` (simulé) | 95 % sous 3 s (démarrage à froid compris) |

À relever aussi, côté Supabase (tableau de bord › Reports, et Database › Query performance) :
- processeur et mémoire de la base, nombre de connexions ;
- les 10 requêtes les plus lentes (`pg_stat_statements`) : c'est là que se trouve la correction, en général un index ;
- erreurs 5xx et temps des fonctions Edge (Edge Functions › Logs) ;
- sortie réseau (egress) consommée.

## 6. Où lancer : obtenir un environnement de test

| | A. Supabase local (`supabase start`) | B. Projet Supabase jetable (gratuit) |
|---|---|---|
| Coût | 0 | 0 (plan gratuit) |
| Ce qu'il mesure | **tes requêtes SQL** (une requête lente le sera partout), pas la capacité de Supabase : les chiffres dépendent du PC | le vrai réseau, la vraie instance. **La production est aussi sur le plan gratuit** (instance Nano) : un projet jetable gratuit est donc **la même taille** que la prod, c'est le test le plus parlant |
| Préparer | Docker ; `supabase start` ; `supabase db reset` (applique `supabase/migrations/`) ; `supabase functions serve plan-import-ai` | créer le projet (eu-west-1), appliquer les migrations (`supabase db push` vers ce projet), déployer `plan-import-ai` **sans** secret |
| Risque | mémoire de WSL (règle : ne pas le faire planter) ; 1 000 utilisateurs k6 + Supabase local sur le même PC fausse tout | aucun pour la prod si les gardes sont respectées ; données factices seulement |

**Recommandé : A pour mettre au point (palier 100), puis B pour les vrais chiffres (100, 500, 1 000).**

Lancer k6 depuis **GitHub Actions** plutôt que depuis le PC pour B (règle : le long part en parallèle sur GitHub) :
un runner Linux tient 1 000 utilisateurs k6 (quelques Go de mémoire). Dépôt privé : environ 10 minutes par palier,
soit 30 minutes de quota en tout. Le workflow n'est pas écrit : il demanderait les secrets du **projet de test**
(URL, clé publique, clé serveur), jamais ceux de la production.

### Limites du plan gratuit (supabase.com/pricing et docs/guides/auth/rate-limits, lus le 01/12/2026)

- **Instance** : processeur partagé, 500 Mo de mémoire. Si le palier 1 000 échoue, c'est peut-être la vraie limite de
  la production d'aujourd'hui : c'est une information, pas un échec du test.
- **Auth, limites par adresse IP** : connexions et inscriptions **30 par 5 minutes**, jeton (mot de passe, rafraîchissement)
  **150 par 5 minutes**. Préparer 1 000 comptes depuis un seul PC prendrait plus d'une demi-heure : relever ces limites
  dans le **projet de test** (Authentication › Rate Limits ; en local, `[auth.rate_limit]` de `supabase/config.toml` du
  dossier de test) le temps de la préparation. Les jetons durent 1 h par défaut : préparer juste avant chaque palier, ou
  allonger la durée des jetons dans le projet de test seulement.
- **Fonctions Edge** : 500 000 appels par mois ; ce test en fait quelques centaines.
- **Sortie réseau** : 5 Go par mois. La première réception de chaque compte fait environ 60 séances (dizaines de Ko) ;
  ensuite, le curseur ne renvoie que le delta. 1 000 comptes × 3 paliers reste sous 1 Go. Ne pas retirer le curseur.
- **Pause après 7 jours** sans requête : sans effet sur un projet jetable.
- **Usage acceptable** : la doc de Supabase ne dit rien d'un test de charge sur un projet gratuit (Supabase publie
  lui-même des tests k6 : supabase.com/blog/automating-performance-tests). Rester sur ces trois paliers courts.

## 7. Déroulé (le jour où tu donnes le feu vert)

- [ ] Installer k6 (version figée, par exemple `grafana/k6` en conteneur ou le paquet officiel).
- [ ] Environnement A ou B prêt, migrations appliquées, `plan-import-ai` déployée **sans** `ANTHROPIC_API_KEY`.
- [ ] Limites de l'Auth relevées **sur le projet de test**.
- [ ] `SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SECRET_KEY=... node tools/charge/preparer.mjs --comptes 100 --coachs 4 --eleves 20`
- [ ] `psql "<connexion du projet de test>" -v coachs=4 -v eleves=20 -f tools/charge/seed.sql`
- [ ] `k6 run -e SUPABASE_URL=... -e SUPABASE_ANON_KEY=... -e PALIER=100 tools/charge/mdlf.k6.js`
- [ ] Noter les chiffres (résumé k6 + Supabase), puis 500 et 1 000 si 100 passe.
- [ ] Fin : supprimer le projet jetable (B) ou `supabase stop --no-backup` (A), effacer `tools/charge/out/`.
- [ ] Écrire les résultats dans ce fichier (date, palier, p95 par requête, ce qui a lâché, correction proposée).

## Ce qui demande ton feu vert

1. Créer l'environnement de test (local, ou projet jetable gratuit).
2. Lancer les paliers (et dans quel ordre ; proposé : 100 en local, puis 100, 500, 1 000 sur le projet jetable).
3. Écrire le workflow GitHub qui lance k6 (secrets du projet de test seulement).
