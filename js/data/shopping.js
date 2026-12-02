// ═══════════════════════════════════════════════════════════
//  Liste de courses tirée du plan de nutrition suivi (docs/NUTRITION_V1.md, « Liste de courses »). Logique pure.
//
//  - Période : « Cette semaine » (aujourd'hui → dimanche), « 7 jours » (aujourd'hui et les 6 suivants) ou des jours au
//    choix parmi les 14 prochains. Les jours sont figés dans la liste quand elle est faite : les coches tiennent tant
//    que la liste vaut ; une liste dont tous les jours sont passés repart neuve (mêmes réglages, sans les coches).
//  - Additions : chaque jour prend le jour du plan qui lui revient. Semaine : le jour de la semaine ; entraînement /
//    repos : on ne sait pas d'avance quels jours la personne s'entraîne, elle dit combien (« Séances prévues »,
//    par défaut son objectif de séances par semaine rapporté à la période) ; un seul jour : le même partout.
//    Repas masqués exclus (dietShownMeals), comme dans la journée et les totaux.
//  - Même aliment dans plusieurs repas ou plusieurs jours : une ligne (code Ciqual, sinon nom sans casse ni accents).
//  - Rayon (SHOP_AISLES) : sous-groupe Ciqual quand la base est chargée (grp), sinon famille du plan et nom.
//  - Quantité lisible : à l'unité quand l'aliment en a une qui s'achète (œufs, pots, bananes, filets… pas les
//    cuillères ni les doses), arrondie au-dessus ; sinon poids arrondi au-dessus (g, kg) ou volume (ml, L).
//  - État (data.shopList) : jours, séances prévues, articles cochés, retirés, ajoutés à la main. Sur l'appareil
//    seulement (SYNC_LOCAL_ONLY, js/data/sync.js) : rien de nouveau ne part vers le serveur ni vers un tiers.
//  Chargé avant store.js (sanitizeShop dans sanitizeData) ; foodName, foodCookTag (food-swap.js, chargé après) ne
//  sont lus qu'à l'appel.
// ═══════════════════════════════════════════════════════════
'use strict';

// Noms des rayons dans la langue de l'app (fixée au chargement : changer de langue recharge l'app)
const SHOP_AISLES = [
  { id: 'fl', label: t('shop.aisleFl'), icon: 'food.r' },
  { id: 'vp', label: t('shop.aisleVp'), icon: 'food.v' },
  { id: 'cr', label: t('shop.aisleCr'), icon: 'food.l' },
  { id: 'ep', label: t('shop.aisleEp'), icon: 'food.f' },
  { id: 'sg', label: t('shop.aisleSg'), icon: 'snowflake' },
  { id: 'au', label: t('shop.aisleAu'), icon: 'bag' },
];
const SHOP_AISLE_IDS = SHOP_AISLES.map(a => a.id);
const SHOP_PERIODS = ['week', 'next7', 'pick'];
const SHOP_PICK_DAYS = 14;     // jours proposés au choix : aujourd'hui et les 13 suivants
const SHOP_EXTRA_MAX = 50;     // articles ajoutés à la main
const SHOP_NAME_MAX = 60;      // nom d'un article ajouté
const SHOP_KEYS_MAX = 400;     // articles cochés ou retirés gardés
const SHOP_KEY_RE = /^(c\d{1,7}|n[a-z0-9 %]{1,60}|x[A-Za-z0-9_-]{1,24})$/;

// ── Jours ───────────────────────────────────────────────────

function shopAddDays(day, n) {
  const t = new Date(`${day}T12:00:00`);
  t.setDate(t.getDate() + n);
  return localISO(t.getTime());
}
const shopRange = (day, n) => Array.from({ length: n }, (_, i) => shopAddDays(day, i));
// Jours d'une période à partir d'aujourd'hui ; pick : jours choisis, gardés s'ils sont dans les 14 prochains
function shopPeriodDays(period, today, picked = []) {
  if (period === 'week') return shopRange(today, 7 - dietWeekdayOf(today));
  if (period === 'next7') return shopRange(today, 7);
  const ok = new Set(shopRange(today, SHOP_PICK_DAYS));
  return [...new Set(Array.isArray(picked) ? picked : [])].filter(x => ok.has(x)).sort();
}
// Séances prévues par défaut : objectif de la semaine rapporté au nombre de jours (3 par semaine, 4 jours → 2)
function shopTrainDefault(n, perWeek) {
  const w = Math.min(7, Math.max(0, Math.round(Number(perWeek) || 0)));
  return Math.min(n, Math.round(w * n / 7));
}
// Jour du plan de chaque jour de la liste : [{ day, i }]. Entraînement / repos : les train premiers jours comptent
// comme jours d'entraînement (seul le nombre change le total : l'ordre n'est pas une prévision)
function shopDayIndexes(plan, days, train = 0) {
  const mode = plan?.days?.mode;
  if (mode === 'week') return days.map(day => ({ day, i: dietWeekdayOf(day) }));
  if (mode === 'session') return days.map((day, k) => ({ day, i: k < train ? 0 : 1 }));
  return days.map(day => ({ day, i: 0 }));
}
// Jours d'entraînement et de repos de la liste : { t, r } (plan d'un seul jour : null)
function shopKindCount(plan, days, train = 0) {
  if (!plan?.days) return null;
  const idx = shopDayIndexes(plan, days, train);
  const t = idx.filter(x => dietDayKindAt(plan, x.i) === 't').length;
  return { t, r: idx.length - t };
}

// ── Rayons ──────────────────────────────────────────────────

const shopNameKey = name => portionKey(String(name ?? '').split(' · ').pop());
// Rayon d'un aliment : nom d'abord (surgelé, whey, skyr…), puis sous-groupe Ciqual (grp, si la base est chargée), puis
// famille du plan. x : { name, fam }
function shopAisle(x, grp = null) {
  const k = shopNameKey(x?.name), fam = x?.fam;
  if (/\bsurgel/.test(k)) return 'sg';
  if (/\b(glace|glaces|sorbet|sorbets|creme glacee|cremes glacees)\b/.test(k) && !/\bthe glace|\bcafe glace/.test(k)) return 'sg';
  if (/\bwhey\b|proteines? en poudre|poudre de proteines?/.test(k)) return 'ep';
  if (/\b(skyr|cottage|petit suisse|fromage blanc|yaourt)\b/.test(k)) return 'cr';
  if (/^oeufs?\b/.test(k)) return 'cr';
  if (/\b(appertise|appertisee|appertises|en conserve|en boite)\b/.test(k)) return 'ep';
  if (Number.isInteger(grp)) {
    const g = Math.floor(grp / 100);
    if (grp === 101 || grp === 102) return 'au';             // salades composées, soupes préemballées : traiteur
    if (grp === 201 || grp === 204) return /\b(sec|seche|secs|seches|seche|deshydrate|confit)\b/.test(k) ? 'ep' : 'fl';
    if (grp === 202) return /pomme de terre|patate douce|igname|manioc|topinambour/.test(k) ? 'fl' : 'ep';
    if (grp === 302 || grp === 705) return 'au';             // pains, viennoiseries : boulangerie
    if (grp === 410) return 'cr';                            // œufs
    if (grp === 504 || grp === 901 || grp === 903) return 'cr';   // crèmes, beurres, margarines
    if (g === 4) return 'vp';
    if (g === 5) return 'cr';
    if (g === 8) return 'sg';
    if (g === 1) return 'au';
    return 'ep';
  }
  if (fam === 'r' || fam === 'e') return /\b(sec|seche|secs|seches|deshydrate|soupe|veloute)\b/.test(k) ? 'ep' : 'fl';
  if (fam === 'v') return 'vp';
  if (fam === 'l') return 'cr';
  if (fam === 'g') return /^(beurre(?! de (cacahuete|arachide|amande|noisette|cajou))|creme|margarine|matiere grasse)/.test(k) ? 'cr' : 'ep';
  if (fam === 'f') {
    if (/^(pomme de terre|patate douce)/.test(k)) return 'fl';
    if (/^(pain|baguette)\b/.test(k) && !/\bpain de mie|pain grille|pain azyme/.test(k)) return 'au';
    return 'ep';
  }
  if (fam === 's') return /^(croissant|pain au chocolat|pain aux raisins|brioche|viennoiserie|chausson)/.test(k) ? 'au' : 'ep';
  if (fam === 'p') return 'au';
  return 'ep';
}

// ── Quantités ───────────────────────────────────────────────

// Unités qu'on n'achète pas (« 13 cuillères à soupe d'huile », « 6 doses de whey » ne disent rien en magasin)
const SHOP_UNIT_SKIP = /^(cuill|c a |dose|tasse|mug|verre|bol|carre|portion|unite)/;
// Unité d'achat d'un article : celle choisie dans le plan, sinon celle de la table des portions
function shopUnit(x) {
  for (const u of [x?.por, ...foodPortions({ name: x?.name })]) {
    if (u && u.g > 0 && !SHOP_UNIT_SKIP.test(portionKey(u.u))) return { u: u.u, pl: u.pl || u.u, g: u.g, ...(u.half ? { half: true } : {}) };
  }
  return null;
}
// Nombre d'unités à acheter : arrondi au-dessus, avec 10 % de marge (101 g d'œufs restent 2 œufs) ; ½ pour la baguette
function shopUnitCount(g, u) {
  const n = g / u.g, step = u.half ? 0.5 : 1;
  return Math.max(step, Math.ceil((n - 0.1) / step) * step);
}
const shopIsLiquid = x => x?.fam === 'b' || /^(lait|boisson|eau)\b(?!.*\b(poudre|concentre|en poudre)\b)/.test(shopNameKey(x?.name));
// Poids (ou volume) arrondi au-dessus comme on achète : 5 g sous 100 g, 10 g sous 1 kg, 100 g au-delà (« 1,2 kg »)
function shopAmountText(g, liquid = false) {
  const v = Math.max(0, Math.round(g));
  if (liquid) return v >= 1000 ? `${fmtNum(Math.ceil(v / 100) / 10, 1)} L` : `${Math.max(50, Math.ceil(v / 50) * 50)} ml`;
  if (v >= 1000) return `${fmtNum(Math.ceil(v / 100) / 10, 1)} kg`;
  if (v >= 100) return `${Math.ceil(v / 10) * 10} g`;
  return `${Math.max(5, Math.ceil(v / 5) * 5)} g`;
}
const shopAmountSpoken = s => s.replace(/ kg$/, ` ${t('shop.kilos')}`).replace(/ g$/, ` ${t('shop.grams')}`).replace(/ L$/, ` ${t('shop.litres')}`).replace(/ ml$/, ` ${t('shop.millilitres')}`);
// Quantité affichée : { main, sub, spoken } ; « 14 œufs » et « 700 g » dessous, ou « 1,2 kg » seul
function shopQty(x) {
  const liquid = shopIsLiquid(x), amount = shopAmountText(x.g, liquid), u = shopUnit(x);
  if (!u) return { main: amount, sub: '', spoken: shopAmountSpoken(amount) };
  const n = shopUnitCount(x.g, u);
  return { main: portionText(n, u), sub: amount, n, spoken: t('shop.qtySpoken', { unit: portionSpoken(n, u), amount: shopAmountSpoken(amount) }) };
}

// ── Liste ───────────────────────────────────────────────────

// Pesé cuit (« Riz blanc, cuit », « Poulet grillé ») : dit sous le nom, la quantité à acheter crue est moindre. Féculents,
// viandes, poissons et légumes seulement : un œuf dur ou une compote « cuite » s'achètent tels quels
function shopWeighedCooked(x) {
  if (typeof foodCookTag !== 'function' || !['f', 'v', 'e'].includes(x?.fam) || /^oeufs?\b/.test(shopNameKey(x.name))) return false;
  return foodCookTag(x) === 'cuit';
}

// Clé d'un aliment : code Ciqual, sinon nom (sans casse ni accents) ; la même dans tous les repas et tous les jours
function shopItemKey(it) {
  if (Number.isInteger(it?.food) && it.food > 0) return `c${it.food}`;
  const k = portionKey(it?.name).slice(0, 60).trim();
  return k ? `n${k}` : null;
}
// Articles tirés du plan pour ces jours : [{ key, name, fam, food, g, por, aisle, qty, cooked }], rangés par rayon puis
// par nom. grpOf(code) : sous-groupe Ciqual (base chargée), sinon null
function shopBuild(plan, days, { train = 0, grpOf = null } = {}) {
  const map = new Map();
  if (!plan) return [];
  for (const { i } of shopDayIndexes(plan, days, train)) {
    for (const m of dietShownMeals(dietDayObj(plan, i))) {
      for (const it of m.items || []) {
        const key = shopItemKey(it);
        if (!key || !(it.g > 0)) continue;
        const x = map.get(key) || { key, name: it.name, fam: it.fam, food: Number.isInteger(it.food) ? it.food : null, g: 0, por: null };
        x.g += it.g;
        if (!x.por && it.por) x.por = { u: it.por.u, pl: it.por.pl, g: it.por.g };
        map.set(key, x);
      }
    }
  }
  const out = [...map.values()].map(x => ({ ...x, aisle: shopAisle(x, grpOf && x.food ? grpOf(x.food) : null), qty: shopQty(x),
    cooked: shopWeighedCooked(x) }));
  return out.sort((a, b) => SHOP_AISLE_IDS.indexOf(a.aisle) - SHOP_AISLE_IDS.indexOf(b.aisle) || a.name.localeCompare(b.name, LOCALE));
}

// ── État (data.shopList) ────────────────────────────────────

const shopKeys = v => [...new Set((Array.isArray(v) ? v : []).filter(k => typeof k === 'string' && SHOP_KEY_RE.test(k)))].slice(-SHOP_KEYS_MAX);
function cleanShopExtras(v) {
  const ids = new Set(), out = [];
  for (const x of Array.isArray(v) ? v : []) {
    const id = typeof x?.id === 'string' && /^x[A-Za-z0-9_-]{1,24}$/.test(x.id) ? x.id : null;
    const name = dietText(x?.name, SHOP_NAME_MAX);
    if (!id || !name || ids.has(id)) continue;
    ids.add(id);
    out.push({ id, name, ...(x.done === true ? { done: true } : {}) });
  }
  return out.slice(0, SHOP_EXTRA_MAX);
}
// État lu (fichier importé, autre version) : null s'il est illisible
function cleanShopList(v) {
  if (!dietIsObj(v) || typeof v.plan !== 'string' || !DIET_ID_RE.test(v.plan) || !SHOP_PERIODS.includes(v.period)) return null;
  const days = [...new Set((Array.isArray(v.days) ? v.days : []).filter(x => typeof x === 'string' && DIET_DAY_RE.test(x)))].sort().slice(0, SHOP_PICK_DAYS);
  if (!days.length) return null;
  const out = { plan: v.plan, period: v.period, days, checked: shopKeys(v.checked), gone: shopKeys(v.gone), extra: cleanShopExtras(v.extra) };
  if (Number.isInteger(v.train) && v.train >= 0 && v.train <= days.length) out.train = v.train;
  return out;
}
function sanitizeShop(d) {
  if (d.shopList === undefined) return;
  const s = cleanShopList(d.shopList);
  if (s) d.shopList = s; else delete d.shopList;
}
// Liste en vigueur pour ce plan aujourd'hui (rien n'est écrit) : celle gardée, sinon une neuve. Neuve aussi quand le
// plan suivi a changé, ou quand tous ses jours sont passés (même période ; les jours au choix deviennent « cette
// semaine ») ; les articles ajoutés à la main et pas encore pris restent
function shopState(d, planId, today = dietDayKey()) {
  const s = cleanShopList(d.shopList);
  if (s && s.plan === planId && s.days[s.days.length - 1] >= today) return s;
  const period = s && s.plan === planId && s.period !== 'pick' ? s.period : 'week';
  return { plan: planId, period, days: shopPeriodDays(period, today), checked: [], gone: [], extra: (s?.extra || []).filter(x => !x.done) };
}
function shopWrite(d, s) { d.shopList = cleanShopList(s) || undefined; if (!d.shopList) delete d.shopList; }
// Nouvelle période : jours recalculés, coches et retraits gardés (mêmes aliments), séances prévues remises par défaut
function shopSetPeriod(d, s, period, today = dietDayKey(), picked = []) {
  const days = shopPeriodDays(period, today, picked);
  if (!SHOP_PERIODS.includes(period) || !days.length) return false;
  const next = { ...s, period, days };
  delete next.train;
  shopWrite(d, next);
  return true;
}
function shopSetTrain(d, s, n) {
  const train = Math.max(0, Math.min(s.days.length, Math.round(n)));
  shopWrite(d, { ...s, train });
  return train;
}
const shopToggleIn = (list, key, on) => (on ? [...list.filter(k => k !== key), key] : list.filter(k => k !== key));
// Coche (ou décoche) un article du plan ou ajouté ; renvoie le nouvel état coché
function shopToggle(d, s, key) {
  const ex = s.extra.find(x => x.id === key);
  if (ex) {
    const on = !ex.done;
    shopWrite(d, { ...s, extra: s.extra.map(x => (x.id === key ? { id: x.id, name: x.name, ...(on ? { done: true } : {}) } : x)) });
    return on;
  }
  const on = !s.checked.includes(key);
  shopWrite(d, { ...s, checked: shopToggleIn(s.checked, key, on) });
  return on;
}
// Retire un article (du plan : caché de la liste ; ajouté : supprimé) ; renvoie de quoi Annuler
function shopRemove(d, s, key) {
  const i = s.extra.findIndex(x => x.id === key);
  if (i >= 0) {
    const gone = s.extra[i];
    shopWrite(d, { ...s, extra: s.extra.filter(x => x.id !== key) });
    return { extra: gone, index: i };
  }
  shopWrite(d, { ...s, gone: shopToggleIn(s.gone, key, true) });
  return { key };
}
function shopUndoRemove(d, s, undo) {
  if (undo?.extra) {
    const extra = s.extra.filter(x => x.id !== undo.extra.id);
    extra.splice(Math.min(undo.index, extra.length), 0, undo.extra);
    shopWrite(d, { ...s, extra });
  } else if (undo?.key) shopWrite(d, { ...s, gone: s.gone.filter(k => k !== undo.key) });
}
// Remet tous les articles du plan retirés
function shopRestoreAll(d, s) { const n = s.gone.length; shopWrite(d, { ...s, gone: [] }); return n; }
// Ajoute un article à la main : son identifiant, ou null (nom vide, liste pleine)
function shopAddExtra(d, s, name) {
  const n = dietText(name, SHOP_NAME_MAX);
  if (!n || s.extra.length >= SHOP_EXTRA_MAX) return null;
  const id = `x${uid()}`;
  shopWrite(d, { ...s, extra: [...s.extra, { id, name: n }] });
  return id;
}
// Tout décocher (nouvelles courses sur la même liste) ; renvoie l'état d'avant pour Annuler
function shopUncheckAll(d, s) {
  shopWrite(d, { ...s, checked: [], extra: s.extra.map(x => ({ id: x.id, name: x.name })) });
  return s;
}

// ── Vue et texte partagé ────────────────────────────────────

// Rayons à afficher : [{ aisle, rows: [{ key, name, qty, cooked, done, extra? }] }] ; articles retirés à part (gone)
function shopView(plan, s, opts = {}) {
  const items = shopBuild(plan, s.days, { train: s.train ?? opts.trainDefault ?? 0, grpOf: opts.grpOf });
  const gone = new Set(s.gone), checked = new Set(s.checked);
  const rows = items.filter(x => !gone.has(x.key)).map(x => ({ key: x.key, name: x.name, fam: x.fam, aisle: x.aisle, qty: x.qty, cooked: x.cooked, done: checked.has(x.key) }));
  for (const x of s.extra) rows.push({ key: x.id, name: x.name, aisle: 'au', qty: null, cooked: false, done: x.done === true, extra: true });
  const aisles = SHOP_AISLES.map(a => ({ aisle: a, rows: rows.filter(r => r.aisle === a.id) })).filter(g => g.rows.length);
  return { aisles, total: rows.length, done: rows.filter(r => r.done).length, gone: items.filter(x => gone.has(x.key)).length, planItems: items.length };
}
// « du lun. 30 nov. au dim. 6 déc. », « mer. 2 déc. », jours au choix : « 3 jours : lun. 30 nov., mer. 2, ven. 4 déc. »
// En anglais : « Mon Nov 30 to Sun Dec 6 ». Jour de la semaine abrégé par Intl (« lun. », « Mon »)
function shopDayShort(day) { return fmtDate(new Date(`${day}T12:00:00`).getTime(), 'short'); }
let shopWeekdayFmt = null;
function shopWeekdayShort(day) {
  shopWeekdayFmt ||= new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
  return shopWeekdayFmt.format(new Date(`${day}T12:00:00`));
}
function shopRangeText(s) {
  const d = s.days, one = x => `${shopWeekdayShort(x)} ${shopDayShort(x)}`;
  if (d.length === 1) return one(d[0]);
  const contiguous = d.every((x, i) => !i || shopAddDays(d[i - 1], 1) === x);
  if (contiguous) return t('shop.rangeFromTo', { from: one(d[0]), to: one(d[d.length - 1]) });
  return d.map(one).join(', ');
}
// Texte envoyé par la feuille de partage : ce qui reste à prendre (tout, si tout est coché), par rayon
function shopShareText(view, { range = '', plan = '' } = {}) {
  const left = view.done < view.total;
  const lines = [`${t('shop.title')}${range ? ` (${range})` : ''}`];
  if (plan) lines.push(t('shop.sharePlan', { plan }));
  for (const g of view.aisles) {
    const rows = g.rows.filter(r => !left || !r.done);
    if (!rows.length) continue;
    lines.push('', g.aisle.label);
    for (const r of rows) {
      const n = typeof foodName === 'function' ? foodName(r.name) : r.name;
      const qty = r.qty ? t('shop.shareQty', { main: r.qty.main.replace(/ /g, ' '), sub: r.qty.sub ? ` (${r.qty.sub.replace(/ /g, ' ')})` : '' }) : '';
      lines.push(`- ${n}${qty}${r.cooked ? t('shop.shareCooked') : ''}`);
    }
  }
  return lines.join('\n');
}
