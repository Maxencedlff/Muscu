// ═══════════════════════════════════════════════════════════
//  Dictionnaire français, textes communs (boutons, dates, unités, durées) : langue de référence (js/core/i18n.js).
//  Mêmes clés que js/core/lang/en/commun.js (tests/unit/i18n.mjs).
// ═══════════════════════════════════════════════════════════
'use strict';

i18nAdd('fr', {
  'common.cancel': 'Annuler',
  'common.ok': 'OK',
  'common.save': 'Enregistrer',
  'common.done': 'OK',
  'common.delete': 'Supprimer',
  'common.edit': 'Modifier',
  'common.close': 'Fermer',
  'common.back': 'Retour',
  'common.next': 'Suivant',
  'common.skip': 'Passer',
  'common.later': 'Plus tard',
  'common.retry': 'Réessayer',
  'common.continue': 'Continuer',
  'common.yes': 'Oui',
  'common.no': 'Non',
  'common.today': 'Aujourd\'hui',
  'common.yesterday': 'Hier',
  // Durées (js/core/util.js) : espaces insécables
  'common.durHM': '{h} h {m}',
  'common.durM': '{m} min',
  'common.spokenSeconds': { one: '{n} seconde', other: '{n} secondes' },
  'common.spokenMinutes': { one: '{n} minute', other: '{n} minutes' },
  'common.spokenMinSec': { one: '{n} minute {s}', other: '{n} minutes {s}' },
  // Champ numérique refusé (fieldNumMsg) ; {unit} commence par une espace quand il y en a une
  'common.fieldNumBetween': '{label} : entre {min} et {max}{unit}',
  'common.fieldIntBetween': '{label} : nombre entier entre {min} et {max}{unit}',
  // Comptes usuels (« 3 séries »)
  'common.sets': { one: '{n} série', other: '{n} séries' },
  'common.reps': { one: '{n} rep', other: '{n} reps' },
  'common.sessions': { one: '{n} séance', other: '{n} séances' },
  'common.exercises': { one: '{n} exercice', other: '{n} exercices' },
  'common.records': { one: '{n} record', other: '{n} records' },
  'common.days': { one: '{n} jour', other: '{n} jours' },
  'common.weeks': { one: '{n} semaine', other: '{n} semaines' },
  // Réglages › Apparence › Langue (js/features/settings.js)
  'common.language': 'Langue',
  'common.langAuto': 'Auto',
  'common.langFr': 'Français',
  'common.langEn': 'English',
  'common.languageFoot': 'Auto suit la langue de ton téléphone. L\'app redémarre pour changer de langue.',
});
