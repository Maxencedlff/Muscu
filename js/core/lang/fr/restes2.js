// Dictionnaire français, domaine « restes2 » (docs/ANGLAIS.md, vague 4). Mêmes clés dans js/core/lang/en/restes2.js.
'use strict';

i18nAdd('fr', {
  // Séance passée (js/features/add-session.js) : unité de la colonne de charge, lest ou aide
  'swa.unitLest': 'lest',
  'swa.unitAide': 'aide',
});

// ── Balayage final (préfixe swb.) ───────────────────────────
i18nAdd('fr', {
  // Montre (js/features/watch.js) : série qui ne se valide pas depuis la montre
  'swb.watchEffort': 'Chrono en cours sur l\'iPhone',
  'swb.watchMeasure': 'Série à saisir sur l\'iPhone',
  'swb.watchEditing': 'Correction en cours sur l\'iPhone',
  'swb.watchOdd': 'À confirmer sur l\'iPhone',
  'swb.watchSideDefault': 'Bras droit à noter sur l\'iPhone',
  'swb.watchSide': '{side} à noter sur l\'iPhone',
  // Écran de secours, donnée illisible (js/app/init.js)
  'swb.rescueTitle': 'Données illisibles',
  'swb.rescueMsg': 'L\'app n\'arrive pas à lire tes données. Rien n\'a été effacé : choisis quoi faire.',
  'swb.rescueRestore': 'Restaurer la sauvegarde précédente',
  'swb.rescueExport': 'Exporter les données brutes',
  'swb.rescueReset': 'Réinitialiser',
  'swb.rescueBackupBroken': 'La sauvegarde est illisible elle aussi',
  'swb.rescueResetTitle': 'Tout réinitialiser ?',
  'swb.rescueResetMsg': 'Ton historique et tes exercices seront effacés. Exporte d\'abord les données brutes si tu veux les garder.',
  // Enregistrement impossible (js/data/store.js)
  'swb.storageFull': 'Stockage plein : exporte tes données',
  // Icônes de l'app (js/data/app-icons.js)
  'swb.iconOrange': 'Orange',
  'swb.iconRust': 'Fonte rouillée',
  'swb.iconChalk': 'Craie',
  'swb.iconBlue': 'Bleue',
  'swb.iconXmas': 'Noël',
  // Machines de cardio (js/data/machine-track.js) : unités, grandeurs, champs de fin, texte de la série
  'swb.machUnitLevel': 'Niveau',
  'swb.machUnitLevelShort': 'niveau',
  'swb.machUnitSpm': 'Marches/min',
  'swb.machUnitSpmShort': 'marches/min',
  'swb.machUnitSpmSpoken': 'marches par minute',
  'swb.machUnitKmhSpoken': 'kilomètres heure',
  'swb.machUnitMphSpoken': 'miles heure',
  'swb.machUnitPctSpoken': 'pour cent',
  'swb.machSlotPace': 'Allure',
  'swb.machSlotSpeed': 'Vitesse',
  'swb.machSlotIncline': 'Inclinaison',
  'swb.machSlotResistance': 'Résistance',
  'swb.machFloors': 'Étages',
  'swb.machFloorsHint': 'Tel que la machine l\'affiche',
  'swb.machFloorsUnit': 'étages',
  'swb.machCadence': 'Cadence',
  'swb.machCadenceHint': 'Tours par minute affichés',
  'swb.machCadenceUnit': 'tr/min',
  'swb.machCadenceSpoken': 'tours par minute',
  'swb.machDamper': 'Résistance',
  'swb.machDamperHint': 'Damper Concept2 de 1 à 10, ou niveau',
  'swb.machDamperSpoken': 'résistance',
  'swb.machLevelVal': 'niveau {v}',
  'swb.machAvgLevelVal': 'niveau moy. {v}',
  'swb.machAvgVal': '{txt} moy.',
  'swb.machFloorsVal': { one: '{v} étage', other: '{v} étages' },
  'swb.machCadenceVal': '{n} tr/min',
  'swb.machDamperVal': 'résistance {n}',
});
