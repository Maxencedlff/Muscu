// ═══════════════════════════════════════════════════════════
//  Plan diète, compléments du plan (audit coach du 04/12/2026, n° 9, 10 et frictions) : logique pure, sans affichage.
//  Chargé juste après nutrition.js (son nettoyage appelle ces fonctions au moment voulu, jamais au chargement).
//
//  - Compléments du plan (plan.supps) : [{ id, name, dose?, when? }], 12 au plus ; aucun macro (créatine, magnésium…).
//  - Remplacements choisis par le coach (item.alts) : 1 à 3 aliments « ou », chacun à kcal égales de l'aliment prévu
//    (dietAltItem) ; l'élève en prend un d'un toucher pour la journée (dietSetSwap, comme un équivalent).
//  - Heure du repas (meal.time) : « HH:MM », facultative.
//  - Objectifs en g par kg de poids de corps (dietPerKgTargets) : protéines, glucides, lipides → grammes et kcal.
//  - Liste collée (Excel, texte) : « 60 g flocons d'avoine » par ligne, colonnes tabulées, titres de repas
//    (dietParsePaste, puis dietResolvePaste avec la base d'aliments).
//  Une app d'avant ces champs les écarte au nettoyage (cleanDietPlan ne garde que ce qu'il connaît) : rien ne casse.
// ═══════════════════════════════════════════════════════════
'use strict';

const DIET_SUPP_MAX = 12;
const DIET_SUPP_NAME_MAX = 40;
const DIET_SUPP_TEXT_MAX = 30;
const DIET_ALT_MAX = 3;
// Noms proposés (le coach peut écrire n'importe quel autre nom)
const DIET_SUPP_NAMES = ['Créatine', 'Whey', 'Caséine', 'Magnésium', 'Vitamine D', 'Oméga 3', 'Caféine', 'Multivitamines', 'Zinc',
  'Fer', 'Vitamine C', 'Vitamine B12', 'Électrolytes', 'Bêta-alanine', 'Citrulline', 'Collagène', 'Glutamine', 'Mélatonine',
  'Ashwagandha', 'BCAA'];
const DIET_SUPP_WHEN = ['Au réveil', 'Matin', 'Midi', 'Soir', 'Avant la séance', 'Après la séance', 'Au coucher'];
const DIET_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

// ── Nettoyage (appelé par cleanDietItem, cleanDietMeal, cleanDietPlan de js/data/nutrition.js) ──

// Heure d'un repas : « 7:30 », « 7h30 », « 7 » remis en « 07:30 », « 07:00 » ; null si illisible
function cleanDietTime(v) {
  if (typeof v !== 'string') return null;
  const m = /^\s*(\d{1,2})(?:\s*[:hH.]\s*(\d{0,2}))?\s*$/.exec(v);
  if (!m) return null;
  const t = `${m[1].padStart(2, '0')}:${(m[2] || '0').padStart(2, '0')}`;
  return DIET_TIME_RE.test(t) ? t : null;
}
// « 07:30 » → « 7 h 30 », « 12:00 » → « 12 h »
function dietTimeText(t) {
  const m = DIET_TIME_RE.exec(t || '');
  if (!m) return '';
  return `${Number(m[1])} h${m[2] === '00' ? '' : ` ${m[2]}`}`;
}

// Compléments du plan : nom obligatoire, dose et moment facultatifs ; doublons de nom écartés
function cleanDietSupps(v) {
  if (!Array.isArray(v)) return null;
  const ids = new Set(), names = new Set(), out = [];
  for (const s of v.slice(0, DIET_SUPP_MAX * 2)) {
    if (!dietIsObj(s)) continue;
    const name = dietText(s.name, DIET_SUPP_NAME_MAX), key = dietNameKey(name);
    if (!name || names.has(key)) continue;
    let id = typeof s.id === 'string' && DIET_PART_RE.test(s.id) ? s.id : uid();
    while (ids.has(id)) id = uid();
    ids.add(id); names.add(key);
    const dose = dietText(s.dose, DIET_SUPP_TEXT_MAX), when = dietText(s.when, DIET_SUPP_TEXT_MAX);
    out.push({ id, name, ...(dose ? { dose } : {}), ...(when ? { when } : {}) });
    if (out.length >= DIET_SUPP_MAX) break;
  }
  return out.length ? out : null;
}
// « Créatine · 5 g · Après la séance »
function dietSuppText(s) { return [s.name, s.dose, s.when].filter(Boolean).join(' · '); }

// Remplacements d'un aliment : aliments propres (sans identifiant ni remplacement à eux), autre nom que l'aliment, 3 au plus
function cleanDietAlts(v, item) {
  if (!Array.isArray(v)) return null;
  const seen = new Set([dietNameKey(item?.name)]), out = [];
  for (const a of v.slice(0, DIET_ALT_MAX * 2)) {
    const c = dietIsObj(a) ? cleanDietItem({ ...a, alts: undefined, id: 'x' }) : null;
    if (!c || seen.has(dietNameKey(c.name))) continue;
    seen.add(dietNameKey(c.name));
    delete c.id;
    out.push(c);
    if (out.length >= DIET_ALT_MAX) break;
  }
  return out.length ? out : null;
}

// ── Remplacements choisis par le coach ──────────────────────

// Grammes de l'aliment food (valeurs pour 100 g : per) qui donnent les kcal de item ; pesée arrondie comme un équivalent
function dietAltGrams(item, per) {
  const kcal = dietItemMacros(item).kcal;
  if (!(kcal > 0) || !(per?.k > 0)) return item.g;
  return Math.max(1, Math.min(DIET_G_MAX, swapRoundG(kcal * 100 / per.k)));
}
// Remplacement à kcal égales : aliment de la base (ou perso) → aliment du plan sans identifiant, null s'il est illisible
function dietAltItem(item, food) {
  const it = foodToItem(food, dietAltGrams(item, food.per));
  if (!it) return null;
  delete it.id;
  return it;
}
// Ajoute un remplacement (pas l'aliment lui-même, pas deux fois, 3 au plus) → { ok } ou { ok: false, kind }
function dietAddAlt(item, food) {
  const alt = item && food ? dietAltItem(item, food) : null;
  if (!alt) return { ok: false, kind: 'server' };
  const list = item.alts || [];
  if (list.length >= DIET_ALT_MAX) return { ok: false, kind: 'alts_full' };
  if (dietNameKey(alt.name) === dietNameKey(item.name) || list.some(a => dietNameKey(a.name) === dietNameKey(alt.name))) return { ok: false, kind: 'alt_same' };
  item.alts = [...list, alt];
  return { ok: true, alt };
}
function dietRemoveAlt(item, i) {
  if (!item?.alts?.[i]) return false;
  item.alts = item.alts.filter((_, j) => j !== i);
  if (!item.alts.length) delete item.alts;
  return true;
}
// Quantité de l'aliment changée : chaque remplacement suit, toujours à kcal égales
function dietRescaleAlts(item) {
  if (!item?.alts) return;
  for (const a of item.alts) { a.g = dietAltGrams(item, a.per); delete a.por; }
}
// Le remplacement choisi pour la journée est-il l'alternative a ? (même nom, même aliment de la base)
function dietIsAltPick(swap, a) { return !!swap && !!a && swap.name === a.name && (swap.food ?? null) === (a.food ?? null); }
// « ou Pâtes 160 g, Patate douce 600 g »
function dietAltsText(item) { return item?.alts?.length ? `ou ${item.alts.map(a => `${foodName(a.name)} ${a.g} g`).join(', ')}` : ''; }

// ── Objectifs en g par kg ───────────────────────────────────

const DIET_PERKG_BOUNDS = { p: DIET_PKG_BOUNDS, c: [0, 12], f: [0.3, 3] };
const DIET_PERKG_LABEL = { p: 'Protéines', c: 'Glucides', f: 'Lipides' };
// v = { kg, p, c, f } tels que tapés (g/kg) → { targets: { p?, c?, f?, kcal? } } ou { err, field }. kcal seulement avec les trois
function dietPerKgTargets(v) {
  const kg = num(String(v?.kg ?? '').trim(), DIET_EST_BOUNDS.kg[0], DIET_EST_BOUNDS.kg[1]);
  if (kg === null) return { field: 'kg', err: `Poids : de ${DIET_EST_BOUNDS.kg[0]} à ${DIET_EST_BOUNDS.kg[1]} kg.` };
  const out = {};
  for (const k of ['p', 'c', 'f']) {
    const raw = String(v?.[k] ?? '').trim();
    if (!raw) continue;
    const [lo, hi] = DIET_PERKG_BOUNDS[k], r = num(raw, lo, hi);
    if (r === null) return { field: k, err: `${DIET_PERKG_LABEL[k]} : de ${fmtNum(lo, 1)} à ${fmtNum(hi, 1)} g/kg.` };
    out[k] = Math.round(r * kg);
  }
  if (!Object.keys(out).length) return { field: 'p', err: 'Indique au moins un macro en g/kg.' };
  if (['p', 'c', 'f'].every(k => out[k] != null)) out.kcal = Math.round(4 * out.p + 4 * out.c + 9 * out.f);
  return { targets: out };
}

// ── Liste collée (Excel, Google Sheets, texte) ──────────────

const DIET_PASTE_MAX = 60;   // lignes lues
const DIET_PASTE_UNITS = { kg: 1000, g: 1, gr: 1, gramme: 1, grammes: 1, ml: 1, cl: 10, l: 1000 };
const DIET_MEAL_WORDS = /^(petit[ -]?d[eé]j(euner)?|d[eé]jeuner|d[iî]ner|collation|go[uû]ter|souper|brunch|en[- ]cas|repas( \d+)?|avant (la )?s[eé]ance|apr[eè]s (la )?s[eé]ance|pr[eé][- ]?training|post[- ]?training|pr[eé][- ]?s[eé]ance|post[- ]?s[eé]ance|matin|midi|soir)$/i;
const DIET_QTY = '(\\d+(?:[.,]\\d+)?)\\s*(kg|grammes?|gr|g|ml|cl|l)?\\b\\.?';
// Ligne → { name } (titre de repas), { query, g } (grammes), { query, n } (unités, « 2 œufs »), ou null (vide)
function dietParsePasteLine(raw) {
  let t = String(raw ?? '').replace(/[  ]/g, ' ').replace(/^\s*(?:[-•*–·]|\d+[.)])\s+/, '').trim();
  if (!t) return null;
  // Colonnes (Excel) : la cellule chiffrée donne la quantité, l'unité peut être dans sa propre cellule
  if (t.includes('\t') || t.includes(';')) {
    const cells = t.split(/[\t;]/).map(x => x.trim()).filter(Boolean);
    const qi = cells.findIndex(x => new RegExp(`^${DIET_QTY}$`, 'i').test(x));
    if (qi >= 0) {
      const unitCell = cells[qi + 1] && /^(kg|grammes?|gr|g|ml|cl|l)$/i.test(cells[qi + 1]) ? cells[qi + 1] : '';
      const name = cells.filter((_, i) => i !== qi && !(unitCell && i === qi + 1)).join(' ');
      t = `${cells[qi]}${unitCell ? ` ${unitCell}` : ''} ${name}`.trim();
    } else t = cells.join(' ');
  }
  const head = /:\s*$/.test(t) || (!/\d/.test(t) && DIET_MEAL_WORDS.test(t.replace(/[:.]$/, '').trim()));
  if (head) return { name: t.replace(/\s*:\s*$/, '').trim() };
  const lead = new RegExp(`^${DIET_QTY}\\s*(?:x\\s*)?(?:de\\s+|d['’]\\s*)?(.+)$`, 'i').exec(t);
  const tail = lead ? null : new RegExp(`^(.+?)[\\s:,=–-]+${DIET_QTY}$`, 'i').exec(t);
  const [qty, unit, name] = lead ? [lead[1], lead[2], lead[3]] : tail ? [tail[2], tail[3], tail[1]] : [null, null, t];
  const query = String(name).replace(/^(?:de\s+|d['’]\s*)/i, '').replace(/[:,;.]+$/, '').trim();
  if (!query) return null;
  if (qty === null) return { query };
  const n = Number(qty.replace(',', '.'));
  if (!(n > 0)) return { query };
  if (unit) return { query, g: Math.round(n * DIET_PASTE_UNITS[unit.toLowerCase()]) };
  return { query, n };
}
function dietParsePaste(text) {
  return String(text ?? '').split(/\r\n|\r|\n/).slice(0, DIET_PASTE_MAX).map(dietParsePasteLine).filter(Boolean);
}
// Lignes lues → avec l'aliment trouvé : [{ ...ligne, food?, g?, por?, cands, sure }] (titres gardés tels quels).
// Quantité sans unité : en unités si l'aliment en a et que le nombre est petit (« 2 œufs »), sinon en grammes
function dietResolvePaste(lines, { own = [] } = {}) {
  return lines.map(l => {
    if (l.name) return l;
    const cands = searchFoods(l.query, { own, limit: 5 }), sure = cands.length > 0 && foodSearchExact(l.query, cands);
    const food = cands[0]?.food || null;
    return { ...l, cands: cands.map(x => x.food), sure, ...(food ? dietPasteQty(l, food) : {}), food };
  });
}
// Quantité d'une ligne pour cet aliment : { g, por }
function dietPasteQty(l, food) {
  if (l.g != null) return { g: Math.max(1, Math.min(DIET_G_MAX, l.g)), por: null };
  const units = dietQtyUnits(food);
  if (l.n != null && l.n <= 12 && units.length) {
    const q = dietQtyValue(units, 0, String(l.n));
    if (!q.err) return { g: q.g, por: q.por };
  }
  if (l.n != null) return { g: Math.max(1, Math.min(DIET_G_MAX, Math.round(l.n))), por: null };
  // Pas de quantité : 1 unité si l'aliment en a, sinon 100 g
  if (units.length) { const q = dietQtyValue(units, 0, '1'); if (!q.err) return { g: q.g, por: q.por }; }
  return { g: 100, por: null };
}
// Recherche avec une quantité en tête ou en fin (« 60 avoine », « 2 oeufs », « riz 150 g ») : { query, g?, n? } si un
// nombre est tapé, null sinon (la recherche reste la recherche)
function dietInlineQty(text) {
  const l = /\d/.test(text || '') ? dietParsePasteLine(text) : null;
  return l && !l.name && (l.g != null || l.n != null) && l.query.length >= 2 ? l : null;
}
