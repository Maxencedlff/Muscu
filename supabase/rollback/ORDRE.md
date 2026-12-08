# Retours arrière : ordre de démontage

Les fichiers `*_down.sql` de ce dossier défont une migration de `supabase/migrations/`. Supabase ne les applique jamais de lui-même : chacun se lance à la main dans l'éditeur SQL, sur décision de Maxence, après avoir lu son en-tête (ce qu'il faut couper avant, ce qui est effacé, ce qui est mis de côté).

## Règle

**Toujours de la migration la plus récente vers la plus ancienne.** Cet ordre est le seul vérifié marche par marche par `tests/sql/rollback_nuit_check.sh`, qui compare après chaque retour arrière le `pg_dump` complet (schéma, droits, politiques, déclencheurs et données) avec celui d'une base où la migration n'a jamais été appliquée.

| # | Retour arrière | Dépend de (à démonter avant) | Peut se lancer seul sur la pile complète |
|---|---|---|---|
| −50 | `20261208050000_bilan_limite_envoi_down.sql` (bilans à la demande : `public.coach_checkin_send_now` reprend le texte de `20261125010000_bilans_coach.sql`, un envoi qui n'ouvre aucune demande compte de nouveau dans les 30 envois des 24 heures ; aucune donnée touchée ; l'app peut rester) | rien | oui (vérifié par `tests/sql/bilan_limite_envoi_rollback_test.sh`) ; à défaire avant −22 (bilans) |
| −49 | `20261208040000_grace_seance_minuit_down.sql` (grâce de fin d'abonnement d'une séance passée minuit : `private.sessions_paywall` reprend le texte de `20261203040000_testeurs_verrou.sql`, début d'une séance = `date − duration`, `endedAt` ignoré ; aucune donnée touchée ; l'app peut rester, une séance passée minuit voit seulement sa grâce calculée comme avant ; `private.session_public` reprend le texte de `20261129020000_seance_publique_blocs.sql`, `endedAt` plus transmis aux amis ni au coach) | rien | oui (vérifié par `tests/sql/grace_seance_minuit_rollback_test.sh`) ; à défaire avant −39 (testeurs du verrou) et −30 (blocs de la séance publique), qui réécrivent les mêmes fonctions |
| −48 | `20261208030000_visio_manques_down.sql` (appels manqués : `public.visio_list` reprend le texte de `20261201010000_visio.sql`, plus d'appels manqués dans la liste ; aucune donnée touchée ; l'app ignore simplement leur absence) | rien | oui (vérifié par `tests/sql/visio_manques_rollback_test.sh`) ; à défaire avant le retour arrière de la visio |
| −47 | `20261208020000_visio_notifications_down.sql` (notifications des visios planifiées : déclencheur `visio_calls_push` et `private.push_on_visio` retirés, notifications `visio_*` encore en file EFFACÉES, contrainte de `push_outbox.kind`, `push_wanted` et `push_valid` repris de `20261125010000_bilans_coach.sql`, `push_open_ref` de `20261031910000_notifications_messages.sql` ; `push-send` peut rester, il ne reçoit plus ces sortes) | rien | oui (vérifié par `tests/sql/visio_notifications_rollback_test.sh`) ; à défaire avant la visio et les bilans (`20261125010000`) |
| −46 | `20261208010000_visio_occupe_down.sql` (occupé : `private.visio_voip_enqueue` reprend le texte de `20261203010000_visio_voip.sql`, l'écran d'iOS sonne de nouveau chez un appelé déjà en appel ; aucune donnée touchée) | rien | oui (vérifié par `tests/sql/visio_occupe_rollback_test.sh`) ; à défaire avant le push VoIP de la visio |
| −45 | `20261207030000_signalement_doublon_down.sql` (signalement en double : `private.report_before_insert` reprend son texte de 20261026050000, le même signalement envoyé deux fois redonne deux lignes et deux e-mails ; aucune donnée touchée ; la fonction Edge `report` peut rester, sans l'erreur `duplicate` elle fait comme avant) | rien | oui (vérifié par `tests/sql/signalement_doublon_rollback_test.sh`) ; indépendant des autres lots |
| −44 | `20261207020000_declencheurs_push_journal_down.sql` (déclencheurs des notifications : `push_on_bravo`, `push_on_follow`, `push_on_coach_note` et `push_on_coach_programme` reprennent le texte de 20261031900000, une notification ratée est de nouveau avalée sans trace au journal ; aucune donnée touchée) | rien | oui (vérifié par `tests/sql/declencheurs_push_journal_rollback_test.sh`) ; indépendant des autres lots |
| −43 | `20261207010000_purge_historique_cron_down.sql` (purge de l'historique pg_cron : tâche `purge-historique-cron` et `private.cron_history_purge` retirées ; les exécutions déjà effacées de `cron.job_run_details` ne reviennent pas, simple historique ; la table regrossit ensuite sans limite) | rien | oui (vérifié par `tests/sql/purge_historique_cron_rollback_test.sh`) ; indépendant des autres lots |
| −42 | `20261206020000_bilan_modele_version_down.sql` (contrôle de version des modèles de bilan : `coach_template_save(uuid, text, jsonb, timestamptz)` retirée, la version à trois arguments reprend le texte de −22 ; aucune donnée touchée ; remettre aussi le site du coach d'avant, sinon il enregistre sans contrôle) | rien | oui (vérifié par `tests/sql/bilan_modele_version_rollback_test.sh`) ; à défaire avant −22 (il réécrit `coach_template_save`) ; indépendant de −41 (fonctions différentes), l'ordre entre les deux est libre : `rollback_nuit_check.sh` démonte par horodatage, donc −41 avant −42 |
| −41 | `20261206051500_bilan_reponse_envoyee_down.sql` (réponse au bilan déjà envoyée : `coach_checkin_review` reprend le texte de −22, un brouillon sur une réponse envoyée en remplace de nouveau le texte ; aucune donnée touchée ; le site coach reste compatible) | rien | oui (vérifié par `tests/sql/bilan_reponse_envoyee_rollback_test.sh`) ; à défaire avant −22 (il réécrit `coach_checkin_review`) |
| −40 | `20261203050000_rgpd_durees_down.sql` (durées de conservation RGPD : tâche pg_cron `purge-rgpd-horaire`, fonction `private.rgpd_purge` et déclencheur `visio_calls_forget_grants` retirés ; `private.visio_purge` (40 jours) et `private.visio_relay_estimate_gb` reprennent le texte de −33 ; rien n'est effacé ni rendu ; revenir aussi au texte d'avant de `privacy.html`, qui promet sinon plus que le code) | rien | oui (vérifié par `tests/sql/rgpd_durees_rollback_test.sh`) ; à défaire avant −38, −37, −36, −35, −33 et −29 (il réécrit `srv_admin_alert_claim`, le déclencheur `error_reports_admin_alert` et `visio_purge`) |
| −39 | `20261203040000_testeurs_verrou_down.sql` (testeurs du verrou payant : liste `private.paywall_testers` EFFACÉE, `private.access_paywall_on(uuid)` retirée ; `access_json`, `sessions_paywall`, `sessions_paywall_update`, `coach_student_limit` et `coach_tier_state` reprennent leur texte d'avant, verrou global seul) | rien | oui (vérifié par `tests/sql/testeurs_verrou_rollback_test.sh`) ; à défaire avant −13 et −10 (il réécrit leurs fonctions) |
| −38 | `20261203030000_erreurs_en_hausse_down.sql` (alerte « erreurs en hausse » : tâche pg_cron `erreurs-en-hausse`, `private.error_spike_check` et son état retirés ; `srv_admin_alert_claim` / `srv_admin_alert_release` reprennent le texte de −37 (avec VoipTopicRefused et ReviewAccessRevoked) ; rien d'autre effacé, `alerte-admin` peut rester) | rien | oui (vérifié par `tests/sql/erreurs_en_hausse_rollback_test.sh`) ; à défaire avant −37 (accès de revue) et −35 (alerte par e-mail) : il réécrit leurs fonctions |
| −37 | `20261203020000_revue_apple_down.sql` (comptes de démo de l'examen d'Apple : `review_signin_check`, journal et accès retirés, gardes `identities_review_guard`, `users_review_guard`, `coach_invites_review_guard`, `coach_links_review_guard` retirées, `review_login_on` retiré ; lancer avant `creer_compte_revue.py --revoquer` pour fermer les sessions ; retirer aussi la fonction Edge `review-signin` et son secret `REVIEW_CODE_PEPPER` ; l'alerte par e-mail reprend la liste de −36, sans ReviewAccessRevoked) | rien | oui (vérifié par `tests/sql/revue_apple_rollback_test.sh`) ; à défaire avant −36 (push VoIP), qui étend la même liste d'alertes |
| −36 | `20261203010000_visio_voip_down.sql` (la visio sonne app fermée, push VoIP et CallKit : déclencheurs `visio_calls_voip_ring` et `visio_calls_voip_end`, fonctions `push_voip_*` et `visio_voip_respond` retirées ; jetons VoIP des iPhones et file des push VoIP EFFACÉS ; l'app sonne de nouveau seulement ouverte ; `push-send` peut rester, sa passe VoIP ne trouve plus rien ; déclencheur `coach_links_voip_gone` et `srv_voip_alert` retirés ; l'alerte par e-mail reprend la liste de −35, sans VoipTopicRefused) | rien | oui (vérifié par `tests/sql/visio_voip_rollback_test.sh`) ; à défaire avant −35 (alerte par e-mail) et −33 (visio) |
| −35 | `20261202010000_alerte_mail_down.sql` (alerte par e-mail à Maxence : déclencheur `error_reports_admin_alert`, fonctions `srv_admin_alert_claim` / `srv_admin_alert_release` et journal `private.admin_alert_sent` retirés ; supprimer aussi à la main la fonction Edge `alerte-admin`, ses secrets et le secret du coffre `admin_alert_secret`) | rien | oui (vérifié par `tests/sql/alerte_mail_rollback_test.sh`) |
| −34 | `20261201020000_alerte_stockage_down.sql` (garde du stockage sur le plan gratuit : tâche pg_cron `garde-stockage-quotidienne` et fonctions `private.storage_quota_check` / `storage_quota_alert` retirées ; rien d'effacé, lignes StorageQuota* d'error_reports gardées ; `checkin_media_on` garde sa valeur, à rallumer à la main si la garde l'a coupé) | rien | oui (vérifié par `tests/sql/alerte_stockage_rollback_test.sh`) ; à défaire avant −32 et −29 si on démonte aussi bilans-media ou error_reports (sinon sans effet) |
| −33 | `20261201010000_visio_down.sql` (visio coach ↔ élève : défaire d'abord −36 (push VoIP) s'il est en place ; supprimer d'abord la fonction Edge `visio-turn` et ses secrets ; visios planifiées et historique des appels EFFACÉS, métadonnées seulement, aucun média gardé ; politiques `visio_listen` et `visio_send` retirées de `realtime.messages` ; l'app cache « Appel vidéo ») | rien | oui (vérifié par `tests/sql/visio_rollback_test.sh`) |
| −32 | `20261130020000_bilans_media_down.sql` (vidéo et vocal joints aux bilans : vider d'abord le compartiment `checkin-media` par l'API Storage, il refuse sinon ; fichiers joints (ce qui sert à les déchiffrer) et leur file de purge EFFACÉS, rien mis de côté ; interrupteur `checkin_media_on`, politiques et schéma `checkin_media_rls` retirés ; photos de bilan, clés des coachs et bilans intacts ; `coach-photos-purge` et `delete-account` peuvent rester) | rien | oui (vérifié par `tests/sql/bilans_media_rollback_test.sh`, aussi après −25, −22 et −7 : ses liens vers les bilans et les clés sont des déclencheurs, pas des clés étrangères) |
| −31 | `20261130010000_import_ia_down.sql` (import aidé par l'IA : supprimer d'abord la fonction Edge `plan-import-ai` et le secret `ANTHROPIC_API_KEY` ; journal des appels (quotas, dépense) et cache de résultats EFFACÉS, aucun texte importé dedans ; l'app garde le moteur gratuit) | rien | oui (vérifié par `tests/sql/import_ia_rollback_test.sh`) |
| −30 | `20261129020000_seance_publique_blocs_down.sql` (séance publique : rôle et rang des blocs plus transmis aux amis et au coach ; `private.session_public` reprend le texte de 20261120010000 ; rien n'est effacé, les champs restent dans `sessions.data`) | rien | oui (vérifié par `tests/sql/seance_publique_blocs_rollback_test.sh`) ; à défaire avant −19 (il réécrit `private.session_public`) |
| −29 | `20261129010000_erreurs_prod_down.sql` (remontée des erreurs de l'app : supprimer d'abord la fonction Edge `error-report` ; rapports d'erreur reçus EFFACÉS, aucune donnée personnelle dedans ; l'app arrête d'envoyer au premier refus) | rien | oui (vérifié par `tests/sql/erreurs_prod_rollback_test.sh`) |
| −28 | `20261128010000_compte_vide_site_coach_down.sql` (site du coach : plus aucun compte Google ou Apple tout neuf et vide effacé après la connexion ; journal des comptes effacés (fournisseur, heure, empreinte de l'identité) EFFACÉ, avec les fonctions `coach_web_orphan_claim`, `coach_web_orphan_release` et `private.coach_web_account_empty` ; aucun compte touché) | rien | oui (vérifié par `tests/sql/compte_vide_site_coach_rollback_test.sh`) ; la fonction Edge `coach-web-orphan` peut rester (elle ne supprime plus rien) |
| −27 | `20261127050000_sante_coach_down.sql` (santé partagée avec le coach : consentements `health` et jours de pas, sommeil et cardio EFFACÉS ; `student_shares`, `private.share_kind_open` et la contrainte de `coach_shares.kind` reprennent le texte de 20261118010000, `coach_student_weeks` celui de −21, `private.checkin_kinds` et `private.checkin_number` celui de −22 ; tâche pg_cron `purge-sante-coach-90-jours` retirée ; refusé tant qu'un modèle de bilan a un suivi Sommeil en heures) | rien | oui (vérifié par `tests/sql/sante_coach_rollback_test.sh`) ; à défaire avant −22, −21 et le suivi de la diète (il réécrit leurs fonctions) |
| −26 | `20261127040000_photos_web_appairage_down.sql` (« Relier cet ordinateur » : appairages en cours et ordinateurs reliés EFFACÉS, chaque ordinateur perd l'accès aux photos ; photos, clés des coachs et app intactes) | rien | oui (vérifié par `tests/sql/photos_web_appairage_rollback_test.sh`, aussi après −7) |
| −25 | `20261127030000_bilans_accord_majeur_down.sql` (accords datés pour les bilans EFFACÉS ; plus d'accord exigé avant l'envoi ; libido et cycle de nouveau rendus sans la déclaration des 18 ans ; les déclarations « 18 ans ou plus » faites par l'accord du cycle restent dans `coach_photo_adults`) | rien | oui (vérifié par `tests/sql/bilans_accord_majeur_rollback_test.sh`, données comprises) ; à défaire avant −22 (bilans) et −7 (photos : `coach_photo_adults`) |
| −24 | `20261127010000_blocage_coupe_coach_down.sql` (un blocage ne coupe plus le lien coach et deux comptes bloqués peuvent se relier ; les liens déjà coupés et ce que leur cascade a effacé NE REVIENNENT PAS) | rien | oui (vérifié par `tests/sql/blocage_coupe_coach_rollback_test.sh`, données comprises) |
| −23 | `20261126010000_programmes_envoyes_coach_down.sql` (programmes envoyés relus par l'appli web du coach ; ne touche à aucune donnée, l'appli web revient à la version gardée sur le compte du coach) | rien | oui (vérifié par `tests/sql/programmes_envoyes_coach_rollback_test.sh`) |
| −22 | `20261125010000_bilans_coach_down.sql` (bilans configurables : modèles, groupes, plannings, demandes, réponses, retours et accords du cycle EFFACÉS ; notifications `checkin` et `checkin_reminder` en file retirées ; `push_wanted`, `push_valid` et la contrainte de la file reprennent le texte de −15 ; tâches pg_cron `bilans-coach-envoi` et `bilans-coach-purge` retirées ; `push-send` peut rester) | rien | oui (vérifié par `tests/sql/bilans_coach_rollback_test.sh`, données comprises) ; à défaire avant −15, −9 (il réécrit leurs `push_wanted` et `push_valid`) et −7 (ses réponses citent `coach_photos`) |
| −21 | `20261124010000_semaines_coach_down.sql` (fiche Semaines du web en un appel ; ne touche à aucune donnée, l'appli web revient aux lectures une par une) | rien | oui (vérifié par `tests/sql/semaines_coach_rollback_test.sh`) |
| −20 | `20261122010000_forme_coach_down.sql` (efface les formes choisies par les coachs ; l'app revient à « ton coach », push-send à « Commentaire du coach ») | rien | oui ; à défaire avant les notifications push (0) : `push_actor_forms` lit leur file |
| −19 | `20261120010000_seance_publique_par_bras_down.sql` (en production depuis le 20/11/2026 ; amis et coach ne voient plus le bras droit, rien n'est effacé des séances) | rien | oui (vérifié) |
| −18 | `20261120020000_nom_affiche_coach_down.sql` (efface les noms d'affiche envoyés ; Mon coach revient au pseudo seul) | rien | oui |
| −17a | `20261118010000_suivi_diete_coach_down.sql` (suivi de la diète par le coach : consentements `diet_log` et jours partagés SUPPRIMÉS, purge pg_cron `purge-diete-coach-90-jours` retirée ; `student_shares` et `private.share_kind_open` reprennent le texte de −6 ; ligne ajoutée le 07/12/2026, elle manquait au tableau) | santé partagée avec le coach (−27) : elle réécrit après lui `student_shares` et `private.share_kind_open` | oui, une fois −27 défait (vérifié par `tests/sql/rollback_nuit_check.sh`) ; à défaire avant les plans diète (−6) |
| −17 | `20261117090000_badge_carte_pro_down.sql` (efface les déclarations ; les signalements restent dans `public.reports`) | rien | oui (vérifié) |
| −16 | `20261117060000_reaction_jaime_down.sql` (chaque ❤️ redevient un 👏 ; `push_claim` reprend celui du résumé des séances, −15) | rien | oui (vérifié) |
| −15 | `20261117050000_messages_coach_down.sql` (résumé des séances et `coach_push_off` : résumés en file effacés, une notification par élève et par heure comme avant ; push-send peut rester) | J'aime (−16) : il reprend son `push_claim` | oui pour les autres lots (vérifié, sans `reaction_jaime_test.sql`) ; défaire −16 avant pour garder le texte de la notification d'une réaction |
| −14 | `20261117040000_promo_coach_down.sql` (supprimer d'abord la fonction Edge `coach-promo-offer` ; demandes d'offre et comptes déjà coachs mis de côté dans `private.promo_coach_archive_*`) | rien | oui (vérifié) |
| −13 | `20261117030000_grille_coach_down.sql` (grille coach du 17/11 : retour aux limites 10, 20, 30, illimité ; remettre aussi les prix dans App Store Connect) | rien | non lancé seul dans `rollback_nuit_check.sh` étape 5 : les tests des tarifs et des élèves offerts attendent la grille du 17/11 ; vérifié marche par marche (étapes 2, 3, 6) et dans `prod_order_test.sh` |
| −12 | `20261117020000_charge_coach_down.sql` (fonctions d'avant : mêmes réponses, plus lentes ; envoi de programmes revenu à 30 par 24 h) | rien | oui (vérifié) |
| −11 | `20261117010000_photo_profil_down.sql` (vider d'abord le compartiment `profile-photos` par l'API Storage : il refuse sinon ; redéployer ensuite `coach-photos-purge` dans sa version d'avant, qui ne connaît pas ce compartiment) | rien | oui (vérifié) |
| −10 | `20261116030000_eleves_gratuits_down.sql` (élèves offerts par leur coach : retour à l'élève payant et au code d'offre −25 %) | rien | non lancé seul dans `rollback_nuit_check.sh` étape 5 : les tests des tarifs et du payant attendent la règle du 16/11 ; vérifié marche par marche (étapes 2, 3, 6) et dans `prod_order_test.sh` |
| −9 | `20261116020000_notifications_seances_eleves_down.sql` | résumé des séances (−15) : il remplace ses fonctions et s'appuie sur `student_sessions` ; J'aime (−16) : il remplace son `push_claim` | oui pour les autres lots (vérifié, sans `messages_coach_test.sql`) ; refuse s'il reste un résumé en file : défaire −16 puis −15 avant |
| −8 | `20261116010000_charge_prescrite_down.sql` | rien | oui (vérifié) |
| −7 | `20261107000000_photos_bilan_down.sql` (vider d'abord le compartiment `coach-photos` par l'API Storage : il refuse sinon ; il retire lui-même la tâche pg_cron `coach-photos-purge` et le secret Vault `photos_purge_secret` ; restent à la main `supabase functions delete coach-photos-purge` et `supabase secrets unset PHOTOS_PURGE_SECRET`) | rien | oui (vérifié) |
| −6 | `20261106200000_plans_diete_coach_down.sql` | rien | oui (vérifié) |
| −5 | `20261106100000_seance_publique_intensif_prise_down.sql` | rien | oui (vérifié) |
| −4 | `20261106000000_coach_progression_down.sql` | rien | oui (vérifié) |
| −3 | `20261105010000_partage_mensurations_down.sql` | plans diète du coach (−6) : il réécrit après lui la contrainte de `coach_shares.kind`, `share_kind_open` et `student_shares` | oui pour les autres lots (vérifié) ; l'accord des plans diète ne marche plus alors : défaire −6 avant |
| −2 | `20261105000000_coach_planning_down.sql` | rien | oui (vérifié) |
| −1 | `20261101000000_parrainage_payant_down.sql` | rien | oui (vérifié) |
| 0a | `20261031910000_notifications_messages_down.sql` | séances des élèves (−8) : elles remplacent ses fonctions | non |
| 0 | `20261031900000_notifications_push_down.sql` | notifications des messages et commentaires (0a) : elles remplacent ses fonctions | non |
| 1 | `20261031620000_strava_down.sql` (Strava en sommeil : migration à ne pas appliquer au lancement, docs/STRAVA.md) | rien | oui (vérifié) |
| 2 | `20261031510000_chat_coach_down.sql` | notifications des messages (0a) : son déclencheur lit coach_messages | non |
| 3 | `20261031500000_commentaires_down.sql` | notifications des messages (0a) : elles s'appuient sur les commentaires ; le chat (2) avant, conseillé par son en-tête | non |
| 4 | `20261031400000_parrainage_down.sql` | parrainage du payant (−1) : la table des paiements référence les attributions | non, refuse sans rien changer |
| 5 | `20261031300000_partage_coach_down.sql` | mensurations partagées (−3) : leur table s'appuie sur `coach_shares` ; plans diète du coach (−6) : son accord et son déclencheur sont sur `coach_shares` | non |
| 6 | `20261031230000_newsletter_down.sql` | rien | oui (vérifié) |
| 7 | `20261031200000_reactions_profil_down.sql` | J'aime (−15) : il réécrit `set_reaction` et `reaction_top` ; commentaires (3) | non |
| 8 | `20261031100000_records_series_down.sql` | progression des élèves (−4) : `coach_progress` lit `private.session_records` ; séance publique (−5) de préférence avant (seul, il remplace aussi son `session_public`) | non (seul, tout le reste marche : vérifié sans les tests de la progression ni de la séance publique) |
| 9 | `20261031000000_payant_plus_down.sql` | rien | oui (vérifié) |
| 10 | `20261030000000_payant_tarifs_down.sql` | payant plus (9), élèves offerts (−10) | non, refuse sans rien changer |
| 11 | `20261029000000_payant_modele_b_down.sql` | tarifs (10) | non, refuse sans rien changer |

« Dépend de » : la migration plus récente réécrit des fonctions de celle-ci (my_activity, réécrite par les commentaires, pour 7 ; access_json, access_refresh, access_claim, srv_access_* pour 10 et 11). Les retours arrière 4, 10 et 11 s'arrêtent d'eux-mêmes (exception, transaction annulée) si la migration du dessus est encore en place. Pour 7, suivre l'ordre : lancé avant 3, il retire mark_activity_seen et my_shown_sessions que les commentaires utilisent.

Les retours arrière marqués « oui (vérifié) » ont été lancés seuls sur la pile complète, puis les tests SQL de tous les autres lots ont été relancés et sont verts : ils ne cassent aucune migration postérieure restée en place.

## En production : ordre de la mise en production, et son inverse

**État de la production relu le 17/11/2026** (lecture seule : fonctions et colonnes présentes, `entitlements` encore au format du 28/10 avec `trial_started_at` et des lignes `trial`) : toutes les migrations de `main` jusqu'au lot 3 (notifications push et des messages comprises), `20261028000000_payant.sql`, puis, dans cet ordre :

- `20261105000000_coach_planning.sql`, `20261105010000_partage_mensurations.sql`, `20261106000000_coach_progression.sql`, `20261106100000_seance_publique_intensif_prise.sql` (07/11 vers 20 h, avant l'OTA 2026.11.7-2633219) ;
- `20261106200000_plans_diete_coach.sql` (juste après cette OTA) ;
- `20261107000000_photos_bilan.sql` (vague 2, avec la fonction `coach-photos-purge`, son secret et sa planification) ;
- `20261116010000_charge_prescrite.sql`, puis la fonction Edge `push-send` redéployée (v7), puis `20261116020000_notifications_seances_eleves.sql` (12 et 13 de l'ancienne liste, en production le 17/11/2026, dans cet ordre).

Chacune dans une transaction par l'éditeur SQL (API de gestion). Les migrations du payant datées d'avant (modèle B, tarifs, payant plus, lettre, parrainage du payant) n'y étaient **pas** : elles sont arrivées **après** des migrations plus récentes qu'elles (liste ci-dessous).

### État de la production au 17/11/2026, après la mise en production du payant (feu vert de Maxence)

**Les 10 migrations de la liste ci-dessous sont en production**, appliquées le 17/11/2026 entre 14 h 30 et 14 h 45 (heure de Paris), dans cet ordre, chacune dans sa transaction (`begin; … commit;` par l'API de gestion), **verrou `paywall_on` toujours éteint**. Rien d'autre : Strava (`20261031620000`) n'est pas appliquée.

- **Avant** (lecture seule) : `entitlements` = 3 `trial`, 2 `coach_team` ; les 191 fonctions et 480 colonnes, contraintes, déclencheurs et politiques de la production identiques, empreinte par empreinte, à une copie locale (Postgres 17) des migrations de la liste du haut.
- **Après chaque migration** : mêmes empreintes (source des fonctions, `SECURITY DEFINER`, réglages, colonnes, contraintes, déclencheurs, politiques) que la même copie locale avancée d'une marche ; à la fin 250 fonctions et 642 objets identiques, et les droits effectifs d'`anon`, `authenticated` et `service_role` sur 308 tables et fonctions identiques. `entitlements` : 5 `none` (les `trial` et `coach_team` du 28/10 sont devenus `none`).
- **Répétition** juste avant : `prod_order_test.sh` vert (Postgres 17), puis les 10 migrations rejouées sur une copie locale chargée des **données réelles** de la production (droits des 6 comptes identiques à ceux relus ensuite en production).
- **Droits réels relus en production** (RPC appelées comme chaque compte, transaction annulée) : les 6 comptes ont `can_write` vrai ; les 3 coachs (dont Dylan et Elkoue) gardent leur rôle (limite 50 verrou éteint) et leur code permanent créé par les tarifs ; Cyril reste élève de Dylan, eleve_demo et lilou de maxencedlf. `coach_cover` des 3 élèves = `ended` (aucun abonnement coach) : sans effet verrou éteint, mais **ils perdraient l'accès si le verrou était allumé sans abonnement coach de leur coach**.
- **Secrets** posés (`supabase secrets set`) : `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY` (clé In-App Purchase `78L95MG5FL`), `APPLE_ISSUER_ID`.
- **Fonctions Edge**, toutes `verify_jwt = false` (jeton vérifié dans le code : 401 `{"error":"auth"}` sans jeton, contrôlé) : `verify-purchase` v6 (était v4 du 28/10 en `verify_jwt = true` : la passerelle ne vérifie que l'ancien secret HS256, le projet signe en ES256), `appstore-notify` v7 (la v5 du 13/11 avait déjà ce code), `coach-request-alert` v1, puis après les migrations 6 à 10 : `coach-photos-purge` v5 (purge lancée une fois à la main par la commande de sa tâche pg_cron : `{"removed":0,"failed":false}` ; tâche `coach-photos-purge` toujours chaque heure à 17), `delete-account` v14, `coach-promo-offer` v1. `report`, `revoke-apple` et `push-send` inchangées (code identique à la branche ; leur numéro de version a avancé d'un cran au téléchargement de sauvegarde, corps identique).
- `profile_photo_rls` n'est pas exposé par l'API (schémas exposés : `public`, `graphql_public`) ; compartiment `profile-photos` privé.
- **App Store Connect** : code d'offre « Eleve de coach -25 pct 12 mois » (`9a963bbc-…`) **désactivé** ; aucun code d'offre actif sur `pro.monthly`.
- **Sauvegarde d'avant** : `~/.local/share/mdlf/sauvegardes/prod_20261117_payant/` (définitions et droits des fonctions, colonnes, contraintes, déclencheurs, politiques, index, cron, compartiments, contenu JSON des 43 tables public et private, code déployé des fonctions Edge en ESZIP et en source `edge/src_<fonction>/`, code d'offre avant et après).
- **Défaire** : retours arrière de la liste dans l'ordre inverse (10 → 1, en-tête de chaque fichier). Côté fonctions : supprimer `coach-promo-offer` avant −10 ; avant −1 (modèle B), redéployer `verify-purchase` depuis `edge/src_verify-purchase/` de la sauvegarde (v4, ancienne signature) et `appstore-notify` depuis le parent de `d589cca` (la v5 d'avant envoyait déjà `p_intro` et `p_environment` : aucune notification d'Apple n'a jamais été reçue, `appstore_notifications` et `entitlement_claims` étaient vides) ; `coach-photos-purge` et `delete-account` d'avant depuis `edge/src_<fonction>/` après −7 (photo de profil). Code d'offre : PATCH `active: true`.

### État de la production au 18/11/2026, après la vague 3 (feu vert de Maxence)

**La production est à jour de toute la liste ci-dessous (1 à 13)**, verrou `paywall_on` toujours éteint, Strava (`20261031620000`) toujours pas appliquée. Le 18/11/2026, depuis la branche `vague-3` (`acd5a9a`), entre 06 h 36 et 06 h 39 (heure de Paris), dans cet ordre :

1. Fonction Edge `push-send` redéployée (`supabase functions deploy push-send --use-api --yes`) : **v9**, `verify_jwt = false` inchangé, `index.ts` et `push-policy.js` (❤️ et `student_digest`). La v8 d'avant avait le code de la v7 du 17/11 (même `ezbr_sha256` `cc6e8447…`, numéro avancé par le téléchargement de sauvegarde).
2. `20261117050000_messages_coach.sql`, puis `20261117060000_reaction_jaime.sql`, puis `20261117090000_badge_carte_pro.sql`, chacune dans sa transaction (`begin; … commit;` par l'API de gestion).

- **Avant** (lecture seule) : les 250 fonctions, 642 objets (colonnes, contraintes, déclencheurs, politiques) et les droits effectifs d'`anon`, `authenticated` et `service_role` sur 308 tables et fonctions identiques, empreinte par empreinte, à une copie locale (Postgres 17) des migrations de la production jusqu'à `20261117040000`.
- **Répétition** juste avant, en local : `prod_order_test.sh`, `rollback_messages_coach_check.sh`, `rollback_reaction_jaime_check.sh` et `rollback_nuit_check.sh` verts. `rollback_nuit_check.sh` a échoué une fois sur trois passages (`commentaires_test.sql`, « vue : pastille », pendant l'étape « 20261105010000 seul ») puis est repassé vert en entier : test probablement sensible à l’horloge (deux `now()` de transactions successives), lot des commentaires du 31/10, sans lien avec la vague 3.
- **Après chaque migration** : mêmes empreintes que la même copie locale avancée d'une marche ; à la fin 262 fonctions, 673 objets et 322 droits identiques. Droits : `coach_push_off` à `authenticated` seul ; `coach_card_state`, `coach_card_declare`, `coach_card_withdraw`, `coach_card_badge`, `report_coach_card` à `authenticated` (et `service_role`) ; `public.coach_cards`, `private.coach_cards_review` et les fonctions privées sans aucun droit d'API ; rien d'`anon`.
- **RPC relues sur les vrais comptes** (appelées comme chaque compte, transaction annulée) : `set_reaction` avec `like` acceptée ; `push_claim` rend `reaction: like` et le nom de la séance pour une réaction, et un résumé `{ kind: student_digest, ref: '', count: 1 }` au-delà de 3 séances notifiées dans l'heure ; `coach_push_off` rend les élèves sans notification des 2 coachs qui en ont, `[]` pour les autres ; badge : déclaration d'un faux numéro, badge vu par une élève sans le numéro, `not_coach` pour un élève. Droits et accès des 6 comptes (`access_state`, `my_access`, `coach_tier_state`, `coach_state`…) identiques avant et après ; les 10 réactions existantes (toutes 👏) intactes ; file, appareils, réglages, tâches pg_cron et signalements inchangés ; aucune carte déclarée, aucun ❤️, aucun résumé en base.
- **Notifications** : aucune envoyée (aucune ligne soldée depuis) ; appels de la planification `push-send` à 200 (`{"sent":0,…}`) chaque minute avant, pendant et après.
- `controle-supabase` : 0 haut (96 moyen, 76 bas ; écarts avec la veille : les 6 RPC ajoutées, `coach_cards` sous RLS sans politique et son index pas encore servi).
- **Sauvegarde d'avant** : `~/.local/share/mdlf/sauvegardes/prod_20261118_vague3/` (définitions et droits des fonctions, droits effectifs, colonnes, contraintes, déclencheurs, politiques, index, cron, compartiments, contenu JSON des 55 tables public et private, empreintes d'avant, code déployé de `push-send` en ESZIP et en source `edge/src_push-send_v7/`, les 3 retours arrière).
- **Défaire** : OTA d'avant, puis `20261117090000_badge_carte_pro_down.sql`, `20261117060000_reaction_jaime_down.sql`, `20261117050000_messages_coach_down.sql`, dans cet ordre. `push-send` peut rester ; pour revenir à la v7, redéployer depuis `edge/src_push-send_v7/` de la sauvegarde (après le retour arrière de `20261117050000`, sinon un résumé en file serait soldé sans envoi).

### Ordre appliqué (vérifié par `tests/sql/prod_order_test.sh`)

Production simulée avec des données dans l'ordre ci-dessus, puis cette liste ; schéma obtenu identique à une base neuve, tests de tous les lots verts, puis retours arrière dans l'ordre inverse, état d'avant retrouvé à chaque marche.

1. `20261029000000_payant_modele_b.sql` (contrôle avant, lecture seule : `select status, count(*) from public.entitlements group by 1;` ; les lignes `trial` deviennent `none` : sans effet tant que le verrou `paywall_on` est éteint, `can_write` reste vrai pour tous)
2. `20261030000000_payant_tarifs.sql`
3. `20261031000000_payant_plus.sql`
4. `20261031230000_newsletter.sql`
5. `20261101000000_parrainage_payant.sql`
6. `20261116030000_eleves_gratuits.sql` (élèves offerts par leur coach, décision du 16/11/2026, docs/PAYANT_V1.md) : APRÈS 1 à 3 (il réécrit `access_json` des tarifs) ; collée avant, elle échoue dans sa transaction sans rien changer (`prod_order_test.sh`, étape 6). Aucune fonction Edge à redéployer pour elle.
7. `20261117010000_photo_profil.sql` (photo de profil, docs/PHOTO_PROFIL.md : indépendante, passe aussi seule sur la production de départ, étape 7 ; avec `coach-photos-purge` redéployée, qui purge aussi ce compartiment, et `delete-account` ; avant l'OTA qui montre la cellule). Renommée le 17/11 (anciens noms `20261116000000` puis `20261117000000`) pour garder l'ordre des dates égal à l'ordre de la production.
8. `20261117020000_charge_coach.sql` (charge côté coach, mesures de `tests/charge/` : séances lues 3 fois plus vite à réponse identique, progression sans relire 182 jours, envoi de programmes à 30 + 2 par élève sur 24 h ; après 20261116010000 (en production) et les plans diète, dont elle réécrit les fonctions ; sans OTA)
9. `20261117030000_grille_coach.sql` (grille coach du 17/11/2026 : 10, 25, 50, 100 élèves, docs/PAYANT_V1.md) : APRÈS 6 (il réécrit `coach_tier_state` des élèves offerts). Aucune fonction Edge à redéployer. Les prix se changent dans App Store Connect, à part.
10. `20261117040000_promo_coach.sql` (essai coach par offre promotionnelle d'Apple, docs/PAYANT_V1.md) : APRÈS 6 (il relit le journal des descentes de palier `private.coach_tier_log`) ; puis la fonction Edge `coach-promo-offer` (secrets de `verify-purchase`), puis la build 69 avec l'OTA.
11. `20261117050000_messages_coach.sql` (boîte Messages du coach, test de charge du 17/11 : résumé des séances au-delà de 3 par heure, `coach_push_off`) : la fonction Edge `push-send` (avec `push-policy.js`, version qui connaît aussi ❤️) redéployée AVANT (elle doit connaître `student_digest`, sinon la ligne est soldée sans envoi), puis la migration, puis l'OTA (une app d'avant ignore `coach_push_off` ; une app à jour sur un serveur d'avant ne montre aucune cloche). Aucune dépendance au payant : passe aussi seule après 20261116020000. En production depuis le 18/11/2026 (section ci-dessous).
12. `20261117060000_reaction_jaime.sql` (réaction ❤️ « J'aime », docs/SOCIAL_V1.md « J'aime ») : APRÈS 11, dont elle reprend `push_claim` (résumé des séances) en y ajoutant la réaction ; renommée le 17/11 (ancien nom `20261117000000`, plus ancien que la production) ; **avant** l'OTA. Une app à jour sur un serveur d'avant ne peut pas aimer (`invalid_reaction`) ; une app d'avant sur ce serveur ignore les ❤️ sans planter. push-send peut passer juste avant ou juste après la migration : sans les nouveaux champs il dit « lea a aimé ta séance », l'ancien push-send dit encore « Bravo ! » tant qu'il n'est pas redéployé. Retour arrière : l'ordre inverse (OTA d'avant, puis `20261117060000_reaction_jaime_down.sql` ; push-send peut rester).
13. `20261117090000_badge_carte_pro.sql` (badge « Carte pro déclarée », docs/COACH_V1.md « Badge carte pro ») : indépendante (nouvelle table `coach_cards`, aucune fonction existante réécrite), aucune fonction Edge ; avant l'OTA qui montre la section « Carte professionnelle ». Une app d'avant l'ignore.

14. `20261118010000_suivi_diete_coach.sql` (suivi de la diète par le coach, docs/NUTRITION_V1.md « Suivi de la diète par le coach » : consentement `diet_log`, table `coach_shared_diet_days`, 90 jours glissants, purge pg_cron `purge-diete-coach-90-jours`) : APRÈS `20261106200000_plans_diete_coach.sql` (en production), dont elle reprend `student_shares` et `private.share_kind_open` ; indépendante des autres. Aucune fonction Edge. Avant ou après l'OTA, au choix : une app d'avant ignore `diet_log`, une app à jour sur un serveur d'avant ne montre ni la case ni la carte. Feu vert de Maxence le 19/11/2026 sur la migration, le consentement séparé et les 90 jours ; elle reste à appliquer avec la publication de la nutrition, après le panel. Contrôle après : `select jobname, schedule from cron.job where jobname = 'purge-diete-coach-90-jours';` (une ligne). Retour arrière : OTA d'avant si voulu, puis `20261118010000_suivi_diete_coach_down.sql` (efface les jours partagés et leurs consentements), AVANT tout retour arrière des plans diète.
15. `20261120010000_seance_publique_par_bras.sql` (bras droit d'une série notée par bras, `side2`, et premier bras, `sideFirst`, dans la séance publique : amis et coach, docs/UNILATERAL.md) : APRÈS `20261117020000_charge_coach.sql`, dont elle reprend `private.session_public` à l'octet près. Aucune fonction Edge. **Appliquée en production le 20/11/2026** (feu vert de Maxence), après vérification que la fonction en production était bien celle de 20261117020000 ; une séance d'essai sort `side2` et `sideFirst`. Une app d'avant ignore les deux champs. Retour arrière : `20261120010000_seance_publique_par_bras_down.sql` (amis et coach ne voient plus le bras droit, rien n'est effacé des séances), AVANT tout retour arrière de 20261117020000.

16. `20261122010000_forme_coach.sql` (accord « Ma coach », docs/COACH_FORME.md) : indépendante (nouvelle table `coach_forms`, aucune fonction existante réécrite, `push_claim` inchangé) ; puis `push-send` redéployée (elle tolère l'absence de `push_actor_forms`), puis l'OTA. Une app d'avant l'ignore ; une app à jour sur un serveur d'avant écrit « ton coach ». Retour arrière : `20261122010000_forme_coach_down.sql` (push-send peut rester).

17. `20261125010000_bilans_coach.sql` (bilans configurables par le coach, docs/BILANS.md « Mise en production ») :
    APRÈS `20261117050000_messages_coach.sql` (en production), dont elle reprend `push_wanted`, `push_valid` et la
    contrainte `push_outbox_kind_check`, et `20261107000000_photos_bilan.sql` (en production) ; `push_claim` inchangé.
    `push-send` redéployée AVANT (elle doit connaître `checkin` et `checkin_reminder`), puis la migration, puis
    contrôle `select jobname, schedule from cron.job where jobname like 'bilans-coach-%';` (deux lignes), puis
    l'appli web du coach et l'OTA. Retour arrière : OTA et web d'avant, puis `20261125010000_bilans_coach_down.sql`.

18. `20261126010000_programmes_envoyes_coach.sql` (appli web du coach, vague 4, docs/COACH_WEB.md « Serveur de la vague 4 ») :
    indépendante (une fonction de lecture, `coach_student_programmes`, aucune table, aucune fonction existante réécrite),
    aucune fonction Edge. **Avant le site de la vague 4** (conseillé) : sans elle, l'onglet Programme ne fait que lire la
    version gardée sur le compte du coach (un programme déjà envoyé n'est pas renvoyable d'ici, « Envoyer à plusieurs »
    est coupé : jamais de charges prescrites effacées chez un élève). Retour arrière : le site d'avant si voulu, puis
    `20261126010000_programmes_envoyes_coach_down.sql`.

19. `20261127050000_sante_coach.sql` (pas, sommeil et cardio partagés avec le coach, vague 3 de la santé : consentement
    `health`, table `coach_shared_health_days`, 90 jours glissants, purge pg_cron `purge-sante-coach-90-jours`) : APRÈS
    `20261118010000_suivi_diete_coach.sql` (`student_shares`, `private.share_kind_open`), 17 (`private.checkin_kinds`,
    `private.checkin_number` : Sommeil aussi en heures par nuit) et `20261124010000_semaines_coach.sql`
    (`coach_student_weeks` rend `health`), dont elle reprend les fonctions. Aucune fonction Edge. Avant ou après l'OTA :
    une app d'avant ignore `health`, une app à jour sur un serveur d'avant ne montre pas la case. Contrôle après :
    `select jobname, schedule from cron.job where jobname = 'purge-sante-coach-90-jours';` (une ligne). Retour arrière :
    OTA d'avant si voulu, puis `20261127050000_sante_coach_down.sql`, AVANT tout retour arrière de 17, de la fiche
    Semaines ou du suivi de la diète. Numérotée 20261127050000 pour passer APRÈS `20261127010000_blocage_coupe_coach.sql`
    (un blocage coupe le lien coach, donc efface aussi l'accord et les jours de santé) et APRÈS
    `20261127030000_bilans_accord_majeur.sql` (toutes deux déjà en production le 25/11), puis de
    `20261127040000_photos_web_appairage.sql` (−26, autre branche), dans l'ordre réel d'application. APPLIQUÉE en
    production le 25/11/2026 (table `coach_shared_health_days` et tâche pg_cron présentes).
    Elle ne redéfinit aucune fonction de la 030000 (`private.checkin_kinds` et `private.checkin_number` viennent de 17) ;
    elle garde sa propre vérification du blocage (défense en profondeur) et marche avec ou sans la 010000
    (tests/sql/sante_coach_test.sql). À défaire AVANT la 030000 et la 010000 si l'on devait les défaire aussi.

20. `20261127040000_photos_web_appairage.sql` (photos de bilan sur ordinateur, docs/PHOTOS_WEB.md) : APRÈS
    `20261107000000_photos_bilan.sql` (en production), et après `20261127010000` (blocage, en production),
    `20261127020000` (Santé) et `20261127030000` (accord des bilans) quand leurs branches passent avant ; indépendante
    d'elles (suite SQL verte avec 010000, 030000 puis celle-ci, vérifié le 25/11/2026) ; deux tables, des RPC, un déclencheur sur `coach_photo_keys`, aucune
    fonction existante réécrite, aucune fonction Edge. Avant le site de la vague 5 (sans elle, « Relier cet ordinateur »
    dit que le serveur n'a pas encore la fonction). Retour arrière : le site d'avant si voulu, puis
    `20261127040000_photos_web_appairage_down.sql`. APPLIQUÉE en production après le contre-audit (feu vert de Maxence).

21. `20261128010000_compte_vide_site_coach.sql` (site du coach : compte vide créé par « Se connecter avec Google » ou
    Apple effacé aussitôt, docs/COACH_WEB.md « Identifiant inconnu : aucun compte laissé ») : indépendante (une table
    dans private, les fonctions `coach_web_orphan_claim` et `coach_web_orphan_release` exécutables par service_role seulement et `private.coach_web_account_empty` (requête d'administration), aucune fonction existante
    réécrite). Ordre : cette migration, PUIS la fonction Edge `coach-web-orphan` (`supabase functions deploy
    coach-web-orphan`, verify_jwt = false dans config.toml), PUIS le site. Sans la migration, la fonction répond
    { deleted: false } ; sans la fonction, le site déconnecte quand même le compte neuf et affiche le message (le
    compte vide reste alors, comme avant). Retour arrière : le site d'avant si voulu, puis
    `20261128010000_compte_vide_site_coach_down.sql`.

22. `20261129020000_seance_publique_blocs.sql` (le même exercice deux fois, js/data/blocks.js) : PRÉPARÉE, PAS APPLIQUÉE,
    en attente du feu vert de Maxence. Réécrit `private.session_public` (texte de 20261120010000 plus `role` et `occ` en
    liste blanche). Indépendante de l'app : l'app d'aujourd'hui lit les deux champs s'ils arrivent, une version d'avant
    les ignore. Retour arrière : `20261129020000_seance_publique_blocs_down.sql`.

23. `20261203040000_testeurs_verrou.sql` (testeurs du verrou payant, docs/PAYANT_V1.md « Testeurs du verrou ») :
    PRÉPARÉE, PAS APPLIQUÉE. Ne dépend que du payant (en production) : APRÈS `20261117030000_grille_coach.sql`, dont elle
    reprend `coach_tier_state`. Aucune fonction Edge, aucune OTA : l'app suit déjà `paywall_on` rendu par `my_access()`.
    La liste est vide après la migration ; un compte s'y ajoute à la main
    (`insert into private.paywall_testers (user_id, note) values ('<uid>', 'achats de test');`). Contrôle après, verrou
    global toujours éteint : `select value from public.app_config where key = 'paywall_on';` (false). Retour arrière :
    `20261203040000_testeurs_verrou_down.sql` (efface la liste).

24. `20261203050000_rgpd_durees.sql` (durées de conservation tenues par le serveur, relecture RGPD du 01/12/2026) :
    PRÉPARÉE, PAS APPLIQUÉE. APRÈS toutes les migrations d'avant, visio (`20261201010000`), import aidé par l'IA
    (`20261130010000`), rapports d'erreur (`20261129010000`) et ordinateurs reliés (`20261127040000`) compris : elle
    purge leurs tables, et APRÈS `20261203030000_erreurs_en_hausse.sql` (elle reprend son `srv_admin_alert_claim`, avec
    le nom `PurgeRgpd`). Redéployer `alerte-admin` (alert-policy.js connaît `PurgeRgpd`), sinon l'alerte d'une purge en
    échec reste dans `error_reports` sans e-mail. Elle efface aussi les sessions Supabase Auth sans usage depuis 90 jours
    (`auth.sessions`) : si le rôle postgres n'y a pas droit, l'étape échoue seule et l'alerte `PurgeRgpd` le dit.
    Avec elle, publier la version de `privacy.html` du même commit (elle décrit ces durées). Contrôle
    après : `select jobname, schedule from cron.job where jobname = 'purge-rgpd-horaire';` (une ligne, `11 * * * *`).
    Retour arrière : `20261203050000_rgpd_durees_down.sql` (rien n'est rendu), puis le texte d'avant de `privacy.html`.

25. `20261207010000_purge_historique_cron.sql` (purge quotidienne de l'historique pg_cron, campagne de tests du 07/12/2026 :
    `cron.job_run_details` faisait 55 000 lignes, 26 Mo sur 48) : PRÉPARÉE, PAS APPLIQUÉE. Indépendante des autres
    migrations, à tout moment. Contrôle après : `select jobname, schedule from cron.job where jobname = 'purge-historique-cron';`
    (une ligne, `17 4 * * *`). Première purge tout de suite si voulu : `select private.cron_history_purge();` (rend le
    nombre de lignes effacées), puis une fois, hors transaction, `vacuum full cron.job_run_details;` pour rendre la place
    au plan gratuit. Retour arrière : `20261207010000_purge_historique_cron_down.sql`.

26. `20261208010000_visio_occupe.sql` (chasse aux erreurs du 07/12/2026, erreur 3) : PRÉPARÉE, PAS APPLIQUÉE. Après
    `20261203010000_visio_voip.sql`. Plus d'écran d'appel d'iOS chez un appelé déjà en appel (live) ; l'app ouverte
    répond « occupé ». Retour arrière : `20261208010000_visio_occupe_down.sql`.
27. `20261208020000_visio_notifications.sql` (erreur 4) : PRÉPARÉE, PAS APPLIQUÉE. Après la visio et les bilans
    (`20261125010000`). `push-send` (push-policy.js : sortes `visio_*`) se déploie AVANT, sinon ces notifications sont
    ignorées (`unknown_kind`) ; l'OTA qui ouvre la conversation au toucher peut suivre. Retour arrière :
    `20261208020000_visio_notifications_down.sql`.
28. `20261208030000_visio_manques.sql` (erreur 9) : PRÉPARÉE, PAS APPLIQUÉE. Après la visio. `visio_list` renvoie aussi les
    appels manqués des dernières 24 h (5 au plus) ; une app d'avant les ignore. Retour arrière :
    `20261208030000_visio_manques_down.sql`.

Mise en production de la vague 3 : `push-send` d'abord (une seule fonction Edge : `index.ts` et `push-policy.js` partent ensemble), puis 11, 12 et 13 dans cet ordre, puis l'OTA. Retour arrière : OTA d'avant, puis 13, 12, 11 défaits dans cet ordre (`push-send` peut rester).

Les fonctions Edge du payant (`verify-purchase`, `appstore-notify`, puis `coach-request-alert`) se déploient juste APRÈS 1 à 3 : elles envoient `p_intro` et `p_environment`, que la base du 28/10 ne connaît pas (docs/PAYANT_V1.md, « Mise en production »).

Jamais `20261031620000_strava.sql` au lancement (Strava en sommeil, docs/STRAVA.md).

Chaque fichier se colle dans l'éditeur SQL, dans cet ordre, l'un après l'autre. Pas de `supabase db push` : il refuse ces fichiers, plus anciens que la dernière migration appliquée ; et **jamais `supabase db push --include-all`**, qui pousserait d'un coup tout ce qui manque (et Strava).

Pour défaire en production : l'ordre inverse de cette liste (21 → 1), avant tout retour arrière plus ancien (tableau du haut).

## Ce qui est mis de côté, pas effacé

- `private.parrainage_archive_*` (parrainage : partenaires, conditions des coachs, attributions, virements) ;
- `private.tarifs_archive_*` (demandes de rôle coach, codes d'offre Apple) ;
- `private.parrainage_payant_archive_payments` (paiements d'Apple notés pour les commissions) ;
- `private.modele_b_archive_*` (offre de lancement et environnement de chaque transaction, plafonds d'élèves gratuits) ;
- `private.payant_plus_*` (accès à vie offerts puis retirés).

Aucun rôle de l'API n'y a accès. Les effacer à la main quand ils ne servent plus. Une nouvelle montée de la migration ne les relit pas.

## Ce qui ne revient pas

- Modèle B : la date de début de l'essai maison (recréée à maintenant pour chaque compte, qui repart pour 90 jours) et les transactions « Accès offert » d'Apple, effacées par la migration. La colonne `entitlements.trial_started_at` revient en dernière position : seule différence de forme avec le 28/10, sans effet.
- Tarifs : les codes permanents des coachs (12 caractères, refusés par la contrainte d'avant).

## Vérifier

```sh
bash tests/sql/rollback_nuit_check.sh     # tous les retours arrière : seuls, puis démontage complet
bash tests/sql/prod_order_test.sh         # mise en production dans l'ordre réel, puis son inverse
bash tests/sql/rollback_lot3_check.sh     # lot 3 : démontage complet et chaque marche seule
bash tests/sql/rollback_check.sh          # réactions, avec données
bash tests/sql/rollback_social_check.sh   # commentaires et chat, avec données
bash tests/sql/rollback_push_check.sh     # notifications push
bash tests/sql/rollback_reaction_jaime_check.sh   # J'aime : ❤️ redevenu 👏, base identique
bash tests/sql/photos_bilan_rollback_test.sh   # photos de bilan : planification et secret de la purge retirés
bash tests/sql/bilans_coach_rollback_test.sh   # bilans configurables : schéma, droits et données d'avant
bash tests/sql/blocage_coupe_coach_rollback_test.sh   # blocage qui coupe le lien coach
bash tests/sql/bilans_accord_majeur_rollback_test.sh   # accord daté des bilans, questions réservées aux 18 ans
bash tests/sql/sante_coach_rollback_test.sh    # santé partagée avec le coach : schéma d'avant, puis la migration repasse
bash tests/sql/visio_voip_rollback_test.sh     # push VoIP de la visio : jetons et file retirés, schéma d'avant
bash tests/sql/bilan_modele_version_rollback_test.sh   # contrôle de version des modèles de bilan
bash tests/sql/purge_historique_cron_rollback_test.sh   # purge de l'historique pg_cron : tâche et fonction retirées, schéma d'avant
bash tests/sql/declencheurs_push_journal_rollback_test.sh   # déclencheurs des notifications : erreurs de nouveau avalées, schéma d'avant
bash tests/sql/signalement_doublon_rollback_test.sh   # signalement en double : doublon de nouveau accepté, schéma et signalements d'avant
bash tests/sql/visio_occupe_rollback_test.sh   # visio : pas de sonnerie d'iOS chez un appelé déjà en appel
bash tests/sql/visio_notifications_rollback_test.sh   # visio : notifications des visios planifiées, file nettoyée
bash tests/sql/visio_manques_rollback_test.sh   # visio : appels manqués retirés de visio_list
bash tests/sql/bilan_limite_envoi_rollback_test.sh   # bilans à la demande : un envoi qui n'ouvre rien compte de nouveau
```

Postgres local jetable, rien n'est envoyé au projet Supabase.
