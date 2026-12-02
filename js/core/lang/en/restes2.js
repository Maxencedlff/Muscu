// Dictionnaire anglais, domaine « restes2 » (docs/ANGLAIS.md, vague 4). Mêmes clés dans js/core/lang/fr/restes2.js.
'use strict';

i18nAdd('en', {
  // Séance passée (js/features/add-session.js) : unité de la colonne de charge, lest ou aide
  'swa.unitLest': 'added',
  'swa.unitAide': 'assist',
});

// ── Balayage final (préfixe swb.) ───────────────────────────
i18nAdd('en', {
  // Montre (js/features/watch.js) : série qui ne se valide pas depuis la montre
  'swb.watchEffort': 'Timer running on your iPhone',
  'swb.watchMeasure': 'Log this set on your iPhone',
  'swb.watchEditing': 'Editing on your iPhone',
  'swb.watchOdd': 'Confirm on your iPhone',
  'swb.watchSideDefault': 'Right arm: log it on your iPhone',
  'swb.watchSide': '{side}: log it on your iPhone',
  // Écran de secours, donnée illisible (js/app/init.js)
  'swb.rescueTitle': 'Unreadable Data',
  'swb.rescueMsg': 'The app can’t read your data. Nothing was deleted. Choose what to do.',
  'swb.rescueRestore': 'Restore Previous Backup',
  'swb.rescueExport': 'Export Raw Data',
  'swb.rescueReset': 'Reset',
  'swb.rescueBackupBroken': 'The backup can’t be read either',
  'swb.rescueResetTitle': 'Reset Everything?',
  'swb.rescueResetMsg': 'Your history and exercises will be erased. Export the raw data first if you want to keep it.',
  // Enregistrement impossible (js/data/store.js)
  'swb.storageFull': 'Storage full: export your data',
  // Icônes de l'app (js/data/app-icons.js)
  'swb.iconOrange': 'Orange',
  'swb.iconRust': 'Rusty Iron',
  'swb.iconChalk': 'Chalk',
  'swb.iconBlue': 'Blue',
  'swb.iconXmas': 'Christmas',
  // Machines de cardio (js/data/machine-track.js) : unités, grandeurs, champs de fin, texte de la série
  'swb.machUnitLevel': 'Level',
  'swb.machUnitLevelShort': 'level',
  'swb.machUnitSpm': 'Steps/min',
  'swb.machUnitSpmShort': 'steps/min',
  'swb.machUnitSpmSpoken': 'steps per minute',
  'swb.machUnitKmhSpoken': 'kilometers per hour',
  'swb.machUnitMphSpoken': 'miles per hour',
  'swb.machUnitPctSpoken': 'percent',
  'swb.machSlotPace': 'Pace',
  'swb.machSlotSpeed': 'Speed',
  'swb.machSlotIncline': 'Incline',
  'swb.machSlotResistance': 'Resistance',
  'swb.machFloors': 'Floors',
  'swb.machFloorsHint': 'As shown on the machine',
  'swb.machFloorsUnit': 'floors',
  'swb.machCadence': 'Cadence',
  'swb.machCadenceHint': 'RPM shown on the console',
  'swb.machCadenceUnit': 'rpm',
  'swb.machCadenceSpoken': 'revolutions per minute',
  'swb.machDamper': 'Damper',
  'swb.machDamperHint': 'Concept2 damper from 1 to 10, or level',
  'swb.machDamperSpoken': 'damper',
  'swb.machLevelVal': 'level {v}',
  'swb.machAvgLevelVal': 'avg. level {v}',
  'swb.machAvgVal': '{txt} avg.',
  'swb.machFloorsVal': { one: '{v} floor', other: '{v} floors' },
  'swb.machCadenceVal': '{n} rpm',
  'swb.machDamperVal': 'damper {n}',
});
