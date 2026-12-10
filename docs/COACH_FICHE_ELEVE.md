# Fiche d'un élève : ce que le coach doit voir, et en combien de temps

Retour du coach Thibault (Elkoue), 09/12/2026 : « quand j'ouvre la fiche d'un élève, je ne vois pas assez vite ce qu'il a
fait. Il faut aller dans le programme, puis dans la séance, où les chiffres sont écrits en petit. En milieu de semaine, je
veux voir d'un coup d'œil ce qu'il a fait depuis lundi. »

Objectif : répondre à « qu'a fait mon élève cette semaine ? » en **1 toucher** (ouvrir la fiche) et en **moins de 2 s**,
dans l'app du coach (iPhone, iPad) et sur coach.mdlf.app.

## 1. Inventaire, par fréquence d'usage

Règle de vie privée : on ne montre que ce qui existe déjà côté serveur pour le coach, c'est-à-dire ce que l'élève
partage (règles RLS existantes). Rien de nouveau n'est lu sans une migration validée.

### Chaque jour (en haut de la fiche, sans toucher)

| Donnée | D'où elle vient | Partage |
|---|---|---|
| Séances faites depuis lundi, sur prévues (programme de la phase en cours) ou « d'habitude » (médiane des 3 semaines d'avant) | `coach_student_sessions` (pages de 30) | toujours (lien coach) |
| Jours de séance de la semaine, lundi à gauche | idem | toujours |
| Volume de la semaine (charge × reps, sans échauffement ; poids du corps compté s'il est partagé) | idem, `sessionReview` | toujours |
| Records battus cette semaine, avec l'exercice et l'ancienne valeur | `s.records` notés par l'app de l'élève | toujours |
| Dernière séance : il y a combien de temps | `coach_state.last_session` | toujours |
| Dernière séance en clair : chaque exercice, meilleure série (charge × reps) et flèche ↑ ↓ contre la dernière fois | séances reçues, `exerciseTrend` | toujours |
| Alerte « à relancer » : 8 jours sans séance, séances en baisse, jamais venu | `coach_progress` / `studentProgress` | toujours |
| Messages non lus | `coach_chat` (fils) | toujours |
| Diète non suivie depuis 3 jours | `coach_diet_overview` | si la diète est partagée |
| Bilan rempli, à relire (réponses sur le site) | `coach_checkins_*` | bilans demandés par le coach |
| Phase qui se termine dans 7 jours sans suite prévue | planification (`coach_plans`) | toujours |

### Chaque semaine (un toucher de plus)

| Donnée | Où | Partage |
|---|---|---|
| Séance entière : séries, RIR/RPE, notes de l'élève (douleur mise en avant), séries prévues/faites avec mon programme | page de la séance | toujours |
| Courbe de charge par exercice sur 12 semaines | « Charges par exercice » | toujours |
| Poids du corps : moyenne 7 j, écart, courbe 90 j | fiche, onglet Semaines (site) | si le poids est partagé |
| Diète et eau : jours suivis, kcal, eau par jour | carte Diète, onglet Nutrition | si la diète est partagée |
| Bilans : réponses (échelles, nombres, textes), photos et vidéos chiffrées | onglet Bilans (site), coffre photos | bilans demandés ; photos chiffrées |
| Semaine par semaine (12 semaines) : séances, volume, records, poids, diète, eau | onglet Semaines (site) | selon partages |

### De temps en temps

| Donnée | Où | Partage |
|---|---|---|
| Mensurations et leur écart | fiche, Semaines | si partagées |
| Pas, sommeil, cardio (Santé) | colonnes de Semaines (site) | si la santé est partagée |
| Planning des phases, programmes envoyés (ouvert ou non, utilisé ou non) | Planification, Programmes envoyés | toujours |
| Visios prévues, appel | cellule Visio | toujours |
| Historique complet des séances (500 et plus, pages de 30) | liste « Séances » | toujours |

Pas montré, faute de donnée ou de partage : défis (pas partagés avec le coach, docs/DEFIS.md) ; dernière ouverture de
l'app (« last seen ») ; séances **manquées** au sens d'un jour prévu (le programme n'a pas de jours fixes : on montre
« faites sur prévues » à la place) ; volume par muscle (calculable depuis les séances, laissé pour plus tard).

### Ce que montrent les concurrents (pages officielles, lues le 09/12/2026)

- **Everfit** : fiche en onglets ; Training = séances faites sur 7 et 30 j, prévues la semaine suivante, résultat de la
  dernière séance ; Check-in Dashboard = % d'assiduité et tendance sur 4 semaines, bilans envoyés ou manqués, programmes
  bientôt finis, « At Risk / Needs Attention », colonne « Last active ».
  help.everfit.io/en/articles/2972171-understanding-the-client-overview ; help.everfit.io/en/articles/16000596-review-client-insights
- **TrueCoach** : compliance 7/30/90 j (exercices faits sur assignés) ; chute de 20 % : « Needs Attention » ; « Due Soon »
  (programme bientôt fini) ; onglet Metrics (poids, charges des exercices clés).
  help.truecoach.co/en/articles/2403738-compliance-rates ; truecoach.co/features/dashboard/ ; help.truecoach.co/en/articles/3047471-metrics
- **Trainerize** : compliance entraînement et nutrition de la semaine en cours sur la fiche ; « clients à risque » ;
  vue « dernier message il y a plus de 30 jours ».
  trainerize.com/blog/trainerize-update-drive-client-and-trainer-results-with-compliance-and-engagement-metrics/
- **Hevy Coach** : vue d'ensemble du client, fil d'activité, adhérence, progression exercice par exercice.
  hevycoach.com ; hevyapp.com/features/strength-coach/
- **Ekklo** : qui progresse, qui décroche ; retours après chaque séance (difficulté, douleur) ; bilans.
  ekklo.com ; ekklo.com/features/session-feedback

Ce qui revient partout : assiduité de la semaine, alerte automatique « à relancer », programme bientôt fini, résumé en
haut et détail en onglets. Tout est repris ici avec nos données, sauf « last seen » (demanderait une migration).

## 2. L'écran

En haut de la fiche, dans cet ordre, sans rien à toucher :

1. **À traiter** (seulement s'il y a quelque chose) : à relancer, messages non lus, diète non suivie, fin de phase,
   bilan rempli. Chaque ligne mène à l'endroit où ça se traite (Messages, Planification ; sur le site : l'onglet).
2. **Cette semaine, depuis lundi** : quatre cases (séances faites sur prévues ou d'habitude, volume, records, dernière
   séance « hier », « il y a 3 j »), puis les sept jours en pastilles comme l'accueil.
3. **Dernière séance** : la carte illustrée (le bonhomme avec les muscles en rouge), puis chaque exercice en clair,
   en gros : « Squat barre 100 kg × 5 ↓ −2,5 kg ». Un toucher ouvre la séance entière.
4. **Records de la semaine**, avec l'ancienne valeur.

Puis, comme avant : courbes par exercice, messages, visio, planification, envois, bilans, diète, poids, toutes les séances.

Design : full Apple, listes iOS, noir pur en sombre, un seul orange (boutons), vert seulement pour ↑, gris pour ↓ (jamais
rouge), pas de dégradé ; une icône = un sens. « Cette semaine » = semaine du calendrier, comme l'accueil et le tableau du
site. Les listes Mes élèves de l'app et Élèves du site comptent aussi depuis lundi (décision de Maxence du 10/12, écart relevé
par l'audit du 09/12, SB-475) : une seule règle, `coachFactsWeek` et `coachWeekSignal` (`js/data/coach-week.js`), pour
les 7 pastilles, le signal (« 2 records depuis lundi », « En retard : 1 sur 3 d'habitude ») et le résumé en tête.

## 3. Réalisation

- Logique pure partagée : `js/data/coach-week.js` (`coachWeekSummary`, `coachSessionLines`, `coachPhaseTodo`), chargée
  telle quelle par l'app et par le site. Écrans : `js/features/coach-week-ui.js` (app), `coach-web/js/desk/week.js` (site).
- Aucun appel serveur nouveau, aucune migration : séances, messages, diète, planning et bilans déjà lus par la fiche.
- Pas de nouvel écran (`SCREENS.set`) : rien à déclarer dans features.json ; mise à jour à chaud possible le jour où
  elle sera décidée (rien n'est publié par ce chantier).
- Tests : `tests/unit/coach-week.mjs`, `tests/test_fiche_eleve.py` (app : pièges, extrêmes, iPhone SE en texte agrandi,
  iPad, clair et sombre), `tests/test_coach_web_fiche.py` (site : 768, 1024, 1440 px, trois moteurs).

## 4. Panel de 5 coachs (09/12/2026) et ce qui a changé

Débutant 8 élèves, coach chargé 40 élèves, préparateur physique, coach nutrition et recomposition, Elkoue. Tâche : « en
milieu de semaine, que fait mon élève, est-ce qu'il progresse, qu'est-ce que je dois faire ? ». Les 4 pistes ont été
validées par les 5 et intégrées :

- **semaine d'avant au même moment** : « 1 de moins que la semaine d'avant à mardi », « aucune séance la semaine d'avant
  à mardi » (`coachWeekSummary().before`, `coachWeekGapText`), flèches neutres (grises) ;
- **courbe en un clic** depuis la ligne d'un exercice (site : le bloc Charges par exercice choisit l'exercice et vient à
  l'écran ; app : l'écran Charges par exercice s'ouvre sur lui) ;
- **liste des élèves depuis lundi** : colonne « Séances depuis lundi » (7 jours, « 1 sur 4 » faites sur l'habitude),
  résumé et records depuis lundi ; « En retard » seulement quand les jours qui restent ne suffisent plus
  (`coachWeekLate`), plus de « moins de séances que d'habitude » un mardi ;
- **notes de l'élève** de chaque séance depuis lundi, et une douleur notée en tête de « À traiter » avec ses mots
  (`painInNotes` : « sensible » et « qui tire » ajoutés ; le 09/12, négations « pas de douleur », « douleur 0/10 » et
  « mal dormi » écartées, « claquage », « ça tire » ajoutés, SB-469). « En retard » compte aujourd'hui tant qu'il n'y a pas de
  séance ce jour-là (SB-477).

Aussi : un seul accent orange (jours faits, diète suivie, flèche en hausse ; plus de vert), séries et reps en réserve
sur chaque exercice, kcal et eau face à l'objectif du plan, volume en kg partout (plus de « t »), poids moyen et diète
sur 7 jours dans « Cette semaine » de l'app quand l'élève les partage.

Pas fait, demande une migration (préparée, NON appliquée) : la douleur sur la ligne de la liste. coach_progress() ne
renvoie pas les notes ; `supabase/propositions/coach_week_notes.sql` propose une fonction qui les rend pour tous les
élèves en un appel. À valider avant de la copier dans supabase/migrations/.
