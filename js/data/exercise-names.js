// ═══════════════════════════════════════════════════════════
//  Noms anglais des exercices et des muscles (docs/ANGLAIS.md) : affichage et recherche, données pures.
//  Chargé juste après js/data/exercise-catalogue.js (index qu'il complète au chargement). Noms :
//  js/core/lang/en/exercices.js (clés « ex:<nom de la fiche> »). Tests : tests/unit/exercise-names-en.mjs
// ═══════════════════════════════════════════════════════════
'use strict';

// Nom anglais d'une fiche, '' sans traduction
function catalogueEnName(e) { return I18N.en['ex:' + e.name] || ''; }
// Le nom anglais affiché (exName, « Bench Press (Barbell) ») retrouve aussi sa fiche, dans les deux langues ; il
// passe après les noms et alias, sans jamais en prendre la place (tests/unit/exercise-names-en.mjs)
EXERCISE_CATALOGUE.forEach(e => {
  const en = catalogueEnName(e);
  if (!en) return;
  if (!CATALOGUE_BY_NAME.has(normName(en))) CATALOGUE_BY_NAME.set(normName(en), e);
  if (!CATALOGUE_BY_LOOSE_KEY.has(looseKey(en))) CATALOGUE_BY_LOOSE_KEY.set(looseKey(en), e);
});

// Nom AFFICHÉ d'un exercice (docs/ANGLAIS.md) : les noms enregistrés restent ceux de la bibliothèque, en français
// (historique, records, programmes, clés nameKey : jamais réécrits). En anglais, un nom qui est exactement celui
// d'une fiche (aux accents, majuscules et espaces près), ou son ancien nom (RENAMED_EXERCISES), s'affiche sous son nom
// anglais usuel (js/core/lang/en/exercices.js, clés « ex:<nom de la fiche> ») ; un nom tapé par la personne (alias
// compris) s'affiche tel quel. En français : le nom tel quel. Mémorisé par nom : appelé à chaque ligne de chaque liste.
const EX_NAME_CACHE = new Map();
function exName(name) {
  if (LANG === 'fr' || !name) return name ?? '';
  const k = String(name);
  let v = EX_NAME_CACHE.get(k);
  if (v !== undefined) return v;
  const key = exerciseNameKey(k), e = CATALOGUE_BY_NAME.get(key);
  v = e && normName(e.name) === key ? (catalogueEnName(e) || k) : k;
  if (EX_NAME_CACHE.size >= 5000) EX_NAME_CACHE.clear();
  EX_NAME_CACHE.set(k, v);
  return v;
}

// En anglais, les mots anglais en plus (« chest », « back », « legs »…) : les mots français restent, la recherche
// française ne change pas
const MUSCLE_WORDS_EN = {
  chest: 'chest pecs', front_delts: 'shoulders delts front', side_delts: 'shoulders delts side', rear_delts: 'shoulders delts rear',
  traps: 'traps trapezius back', lats: 'lats back', lower_back: 'lower back', biceps: 'biceps arms', triceps: 'triceps arms',
  forearms: 'forearms arms grip', brachialis: 'brachialis arms', abs: 'abs core stomach', obliques: 'obliques abs core', glutes: 'glutes butt',
  quads: 'quads quadriceps thighs legs', hamstrings: 'hamstrings legs', adductors: 'adductors inner thighs legs', calves: 'calves legs',
};
if (isEn()) for (const id of Object.keys(MUSCLE_WORDS)) MUSCLE_WORDS[id] += ` ${MUSCLE_WORDS_EN[id]}`;

// « Also called » d'une fiche en anglais : seulement les alias anglais (les alias français, « squat arrière »,
// « tirage poitrine », « dc », servent à la recherche française), sans le nom déjà affiché en titre. Français : tous.
const ALIAS_FR = /[à-ÿœ]|\b(?:dc|sdt|di|dm|de|des|du|la|le|les|au|aux|un|une|sur|entre|deux|vis|a|avec|prise|large|barre|bras|banc|bancs|poulie|haute|basse|bas|assis|debout|tirage|traction|tractions|rowing|nuque|poitrine|menton|visage|corde|oiseau|pupitre|lombaire|sol|planche|gainage|roue|roulette|abdo|abdos|russe|bicyclette|cycliste|aspiration|ventre|rentrer|avant|presse|cuisses|jambes?|bulgare|ischios?|jambiers|tendues|abducteurs|adducteurs|pompes|fentes|chaise|murale|pont|fessier|genoux|poirier|coquillage|excentrique|coiffe|rotateurs)\b/i;
function exAliasesShown(e) {
  if (!isEn()) return e.aliases;
  const title = normName(exName(e.name));
  return e.aliases.filter(a => !ALIAS_FR.test(a) && normName(a) !== title);
}
