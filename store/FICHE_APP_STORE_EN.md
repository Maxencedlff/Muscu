# Fiche App Store en anglais (en-US) : MDLF Training

Même format que `store/FICHE_APP_STORE.md` (fiche française). À coller dans App Store Connect › ton app ›
Distribution sur l'App Store › version 1.0, après avoir ajouté la langue **English (U.S.)** (menu des langues en
haut à droite de la fiche ; la langue principale reste le français). Les limites de longueur d'Apple sont entre
crochets ; elles sont vérifiées par `tests/unit/store-fiche.mjs`.

Ton : celui de Strong et Hevy (phrases courtes, fonctions concrètes), sans superlatif invérifiable. Chaque fonction
citée existe dans la build examinée (`store/derniere-build.json`, `features.json`, docs/). La 1.0 sort sans
abonnement (verrou payant éteint) : la fiche ne parle ni de prix, ni d'essai, ni d'abonnement.

## Informations de l'app

- **Nom** [30] : MDLF Training
- **Sous-titre** [30] : Workout Log & Gym Tracker
- **URL de confidentialité** : https://mdlf.app/privacy.html#en
- **URL d'assistance** : https://mdlf.app/privacy.html#contact-en

Catégories, classification par âge, copyright et questionnaire de confidentialité : communs à toutes les langues,
déjà remplis dans la fiche française.

## Texte promotionnel [170] (modifiable sans nouvelle version)

Log your sets in seconds, at the gym or at home. Every set starts from your last workout, and your rest timer stays on the Lock Screen.

## Description [4000]

MDLF Training is a strength training log for the gym and for home workouts. Log your sets in a few seconds and track your weights from one week to the next.

During your workout
• Every set is pre-filled with what you did last time. One tap on the check mark logs it.
• Home shows the records to beat in today's workout.
• The rest timer starts after each logged set. A notification tells you when it's over, even with your iPhone locked.
• With Live Activities, your rest timer and timed exercises stay on the Lock Screen and in the Dynamic Island.
• Set a tempo per exercise (3-1-1, for example), as a simple reminder or guided by sound.
• Leave the app mid-workout and pick up right where you left off.
• On Apple Watch: current exercise, planned weight, a Log set button and your rest countdown.

Programs
• Push Pull Legs, Upper / Lower, Full Body, Bro Split and Arnold Split are included, plus two home programs, bodyweight or dumbbells.
• Tell the app what equipment you have at home (dumbbells, bands, kettlebell, bench…) and it suggests exercises that match.
• Build your own programs and workouts, or let the program builder make one from your days and goals.
• Import a program you already have: paste it, open a PDF, take a photo or dictate it. Moving from Strong or Hevy? Import their CSV export and keep your history.
• The library has 191 exercises, each with its muscles, equipment and step-by-step instructions.
• Home takes each muscle's recovery into account to suggest today's workout.
• Send a program to a friend in a message.

Progress
• For each exercise, charts of volume, max weight and estimated 1RM. Touch the chart to read a value.
• A body map shows the muscles you worked this week or over four weeks.
• The overview gathers your records, your consistency and a calendar of your workouts.
• A summary appears at the end of each workout. Share it as an image to Instagram, Messages or Photos.
• Weekly, monthly and yearly recaps of your training.
• Challenges such as 100 push-ups a day, logged in several goes.

Nutrition
• Write a meal plan with foods and quantities: macros are calculated for you. Tick your meals as you eat them, and swap a food for an equivalent.
• Scan a barcode to add a packaged food, track your water and get a shopping list from your plan.

Train with a coach
• If your coach uses MDLF Training, join with their code. They send you programs and meal plans, follow your workouts and check-ins, and you can message or video call them.

Account
• The account is optional. Without one, the app works fully, even offline, and collects no personal data.
• Sign in with Apple, Google or an email code to back up your workouts and programs and get them back on a new iPhone.
• Delete your account from the app at any time.

Apple Health and Music
• If you turn it on, each finished workout is saved to Health as a "Traditional Strength Training" workout, with an estimate of calories burned. The app can also read your body weight from Health for that estimate and show its trend in Progress.
• Runs and rides saved in Health show up in your history and count toward leg recovery.
• With Apple Music, the current song shows during your workout, with play, pause, next and previous.

Light and dark mode, kg or lb, VoiceOver and iOS text sizes. Five app icons to choose from. Widgets and a Siri shortcut to start your next workout.

## Mots-clés [100, séparés par des virgules, sans espace]

weightlifting,strength,lifting,bodybuilding,ppl,push pull legs,1rm,routine,planner,program,coach

## Nouveautés de la version 1.0

First release on the App Store.

## Captures d'écran

Les captures de la fiche (`store/captures_store.py`) sont des écrans de l'app sans texte ajouté : il n'y a pas de
légende à traduire. Pour des captures en anglais, la même commande avec l'app en anglais (langue de l'appareil en-US
dans la coquille simulée) ; à générer avant de les envoyer dans la langue English (U.S.). Sinon App Store Connect
reprend les captures de la langue principale (français).

## Informations pour la revue d'Apple

Elles ne se traduisent pas : App Store Connect n'a qu'une note d'examen par version, pour toutes les langues. Elle est
déjà en anglais : `docs/REVUE_APPLE.md`, section 2 (moins de 4000 caractères, vérifié par `tests/unit/juridique.mjs`).
