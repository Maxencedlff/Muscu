// ═══════════════════════════════════════════════════════════
//  Scanner un aliment : code-barres → fiche du produit (Open Food Facts) → grammes → kcal et macros
//
//  - Entrée : « Scanner un code-barres » en tête de la feuille « Ajouter un aliment » (dietPickFood) ;
//    foodScanFlow() rend { food, g } et sert partout où l'on choisit un aliment (dietChooseFood).
//  - Lecture : module natif MdlfScanner (Native.scanner) ; sans lui (navigateur, Android, ancienne build),
//    le même bouton devient « Saisir un code-barres » : on tape les chiffres sous les barres.
//  - Fiche : produit déjà gardé dans Mes aliments → affiché tout de suite, sans réseau ; sinon recherche
//    sur Open Food Facts (js/data/food-scan.js), puis le produit est gardé dans Mes aliments. Introuvable,
//    valeurs incomplètes ou pas de réseau : « Créer l'aliment » (dietNewFood), code gardé pour le prochain scan.
//  - Tests : tests/test_scan_aliment.py simule le module natif (window.Capacitor) et la réponse d'Open Food
//    Facts (route Playwright) ; aucun appel réseau réel.
// ═══════════════════════════════════════════════════════════
'use strict';

let foodScanUa = null;   // User-Agent envoyé à Open Food Facts (version de l'app lue une fois)
async function foodScanUserAgent() {
  foodScanUa ||= offUserAgent(await Native.appVersion(), Native.platform);
  return foodScanUa;
}

// Bouton en tête de la feuille « Ajouter un aliment » : même icône et même sens, scanné ou tapé
function foodScanButtonHtml() {
  // En second, sous la recherche : la base Ciqual suffit pour un plan, le scan sert aux produits de marque
  return `<button class="diet-cand diet-cand--scan" data-pick="scan">${icon('barcode', 20)}<span class="diet-cand__name">${t('nutri.scanBrand')} <b>${Native.scanner.available ? t('nutri.scanBtn') : t('nutri.scanTypeBtn')}</b></span></button>`;
}

// Chiffres tapés à la main : code normalisé (EAN-13 ou EAN-8) ou null (annulé)
async function foodScanTypeCode(message = t('nutri.scanTypeMsg')) {
  let value = '';
  for (;;) {
    const raw = await dialog({ title: t('nutri.barcode'), message, input: { value, placeholder: '3017620422003', digits: true }, actions: [
      { label: t('common.cancel'), style: 'cancel' },
      { label: t('nutri.search'), style: 'preferred' },
    ] });
    if (raw === null || !String(raw).trim()) return null;
    const code = normBarcode(raw);
    if (code) return code;
    value = String(raw).trim();
    message = t('nutri.scanBadCode');
  }
}

// Code lu par la caméra (ou tapé si la caméra manque ou est refusée) ; null : rien à chercher
async function foodScanReadCode() {
  if (!Native.scanner.available) return foodScanTypeCode();
  const r = await Native.scanner.scan();
  if (r.canceled) return null;
  if (r.code) {
    const code = normBarcode(r.code, r.type);
    if (code) return code;
    return foodScanTypeCode(t('nutri.scanUnreadable'));
  }
  if (r.denied) {
    const v = await dialog({ title: t('nutri.camDeniedTitle'), message: t('nutri.camDeniedMsg'), actions: [
      { label: t('common.cancel'), style: 'cancel' },
      { label: t('nutri.typeCode'), value: 'type', style: 'preferred' },
    ] });
    return v === 'type' ? foodScanTypeCode() : null;
  }
  return foodScanTypeCode(t('nutri.camUnavailable'));
}

// ── Fiche du produit ────────────────────────────────────────

const FSCAN_STATES = {
  unknown: { title: t('nutri.scanUnknownTitle'), text: t('nutri.scanUnknownText') },
  incomplete: { title: t('nutri.scanIncompleteTitle'), text: t('nutri.scanIncompleteText') },
  offline: { title: t('nutri.scanOfflineTitle'), text: t('nutri.scanOfflineText'), retry: true },
  slow: { title: t('nutri.scanSlowTitle'), text: t('nutri.scanSlowText'), retry: true },
  error: { title: t('nutri.scanErrorTitle'), text: t('nutri.scanErrorText'), retry: true },
};
const fscanCodeHtml = code => `<p class="fscan__code num">${t('nutri.barcode')} ${dietSrPair(barcodeShown(code), barcodeSpoken(code))}</p>`;
const fscanSrcHtml = () => `<p class="fscan__src">${t('nutri.scanSource')}</p>`;

function fscanLoadingHtml(code) {
  return `<div class="fscan__state" role="status"><span class="fscan__spin" aria-hidden="true"></span>
      <p class="fscan__title">${t('nutri.scanLoading')}</p>${fscanCodeHtml(code)}</div>`;
}
function fscanStateHtml(kind, code) {
  const s = FSCAN_STATES[kind];
  return `<div class="fscan__state">
      <span class="fscan__icon" aria-hidden="true">${icon('barcode', 34)}</span>
      <h3 class="fscan__title" tabindex="-1">${esc(s.title)}</h3>
      ${fscanCodeHtml(code)}
      <p class="fscan__text">${esc(s.text)}</p>
      ${s.retry ? `<button class="btn btn--primary btn--full" data-fscan="retry">${t('common.retry')}</button>` : ''}
      <button class="btn ${s.retry ? 'btn--secondary' : 'btn--primary'} btn--full" data-fscan="create">${t('nutri.createFood')}</button>
      ${kind === 'unknown' || kind === 'incomplete' ? fscanSrcHtml() : ''}
    </div>`;
}
// Valeurs pour 100 g, la quantité (100 g d'office, ou 1 unité du paquet : « 1 pot ») et ce qu'elle apporte,
// recalculé à la frappe. units : dietQtyUnits(food)
function fscanFoundHtml(food, units = [], { kept = true } = {}) {
  const per = food.per;
  const row = (label, shown, spoken) => `<div class="fscan__row" role="listitem"><span class="fscan__k">${label}</span><span class="fscan__v num">${dietSrPair(shown, spoken)}</span></div>`;
  const g1 = v => fmtNum(v, 1);
  return `<div class="fscan__prod">
      <h3 class="fscan__name" tabindex="-1">${esc(foodName(food.name))}</h3>
      ${fscanCodeHtml(food.code)}
    </div>
    <div class="fscan__vals-title" aria-hidden="true">${t('nutri.per100')}</div>
    <div class="fscan__vals" role="list" aria-label="${t('nutri.per100Spoken')}">
      ${row(t('nutri.energy'), `${per.k} kcal${food.ecalc ? t('nutri.calculated') : ''}`, `${per.k} kilocalories${food.ecalc ? t('nutri.calculatedSpoken') : ''}`)}
      ${row(t('nutri.protein'), `${g1(per.p)} g`, t('nutri.gramsSpoken', { v: g1(per.p) }))}
      ${row(t('nutri.carbs'), `${g1(per.c)} g`, t('nutri.gramsSpoken', { v: g1(per.c) }))}
      ${row(t('nutri.fat'), `${g1(per.f)} g`, t('nutri.gramsSpoken', { v: g1(per.f) }))}
      ${food.salt != null ? row(t('nutri.salt'), `${fmtNum(food.salt, 2)} g`, t('nutri.gramsSpoken', { v: fmtNum(food.salt, 2) })) : ''}
    </div>
    ${units.length ? `<div class="fscan__qty">${dietQtyHtml(units, dietQtyInit(units, null))}</div>` : `
    <label class="diet-field fscan__qty"><span class="diet-field__label">${t('nutri.qty')}</span>
      <input id="fscanG" class="diet-field__input num" type="text" inputmode="decimal" autocomplete="off" value="100" aria-label="${t('nutri.qtyAria', { max: String(DIET_G_MAX) })}">
      <span class="diet-field__unit">g</span></label>`}
    <p class="fscan__total num" id="fscanTotal" aria-live="polite"></p>
    ${units.length ? '' : dietMacroLegendHtml()}
    <p class="diet-form__err" id="fscanErr" role="alert"></p>
    ${food.src === 'off' ? fscanSrcHtml() : `<p class="fscan__src">${t('nutri.scanOwn')}</p>`}
    ${kept ? `<p class="fscan__src">${t('nutri.scanKept')}</p>`
      : `<div class="fscan__full" role="note"><p>${t('nutri.scanFull', { max: String(DIET_FOODS_MAX) })}</p>
      <button class="btn btn--secondary btn--full" data-fscan="foods">${t('nutri.manageFoods')}</button></div>`}`;
}
// Même notation que partout (« Prot. 5 · Gluc. 50 »), plus « P 5 · G 50 » : des lettres seules (juges du 26/11)
function fscanTotalText(food, g) {
  if (g === null) return '';
  const m = dietItemMacros({ g, per: food.per });
  return dietSrPair(t('nutri.scanTotal', { g: fmtNum(g), kcal: dietN(m.kcal), macros: dietMacroAbbr(m) }),
    t('nutri.scanTotalSpoken', { g: fmtNum(g), kcal: dietN(m.kcal), macros: dietMacroGramsSpoken(m) }));
}

// Fiche d'un code : { food, g, por } (Ajouter), { create: nom } (Créer l'aliment) ou null (Annuler)
function foodScanSheet(code) {
  let food = null, busy = false, readQty = null;
  const body = `<div class="fscan" id="fscanBody">${fscanLoadingHtml(code)}</div>`;
  const p = sheet({ title: t('nutri.product'), confirm: t('nutrition.add'), body, onConfirm: panel => {
    if (!food) return false;
    if (readQty) { const q = readQty(); return q ? { food: dietOwnPick(food), g: q.g, por: q.por } : false; }
    const g = num($('#fscanG', panel).value, 1, DIET_G_MAX);
    if (g === null) { $('#fscanErr', panel).textContent = t('nutri.errQty', { max: fmtNum(DIET_G_MAX) }); return false; }
    return { food: dietOwnPick(food), g: Math.round(g), por: null };
  } });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  const box = $('#fscanBody', root), ok = $('.sheet__btn--confirm', root);
  ok.style.visibility = 'hidden';
  const show = (html, focusSel) => {
    box.innerHTML = html;
    const el = focusSel && $(focusSel, box);
    if (el) el.focus({ preventScroll: true });
  };
  const showFood = (f, { kept = true } = {}) => {
    food = f;
    const units = dietQtyUnits(f);
    show(fscanFoundHtml(f, units, { kept }), '.fscan__name');
    ok.style.visibility = '';
    // À l'unité : le contrôle donne résumé et macros, le total resterait une redite
    if (units.length) { readQty = dietQtyBind(box, units, dietQtyInit(units, null), f.per); return; }
    readQty = null;
    const upd = () => { $('#fscanTotal', box).innerHTML = fscanTotalText(f, num($('#fscanG', box).value, 1, DIET_G_MAX)); };
    $('#fscanG', box).addEventListener('input', upd);
    upd();
  };
  const lookup = async () => {
    if (busy) return;
    busy = true;
    show(fscanLoadingHtml(code));
    // Au-delà de 5 s : dire que c'est le site qui est lent (sinon on croit l'app bloquée)
    const slowTimer = setTimeout(() => { const el = root.querySelector('.fscan__state[role="status"] .fscan__title'); if (el) el.textContent = t('nutri.scanSlowNow'); }, 5000);
    const r = await offLookup(code, { userAgent: await foodScanUserAgent() });
    clearTimeout(slowTimer);
    busy = false;
    if (!root.isConnected) return;   // feuille fermée pendant la recherche
    if (r.status === 'found') {
      // Mes aliments plein : le produit s'ajoute quand même, sans y être gardé (fscanFoundHtml le dit)
      const full = dietScanFull(data, r.food);
      const kept = full ? null : dietSaveScanned(data, r.food);
      if (kept) save();
      const f = kept || (full ? r.food : null);
      if (f) { showFood(f, { kept: !!kept }); announce(t(full ? 'nutri.scanFoundFull' : 'nutri.scanFound', { name: f.name })); return; }
    }
    const kind = FSCAN_STATES[r.status] ? r.status : 'error';
    show(fscanStateHtml(kind, code), '.fscan__title');
    box.dataset.name = r.status === 'incomplete' ? r.name || '' : '';
  };
  root.addEventListener('click', ev => {
    const b = ev.target.closest('[data-fscan]');
    if (!b) return;
    if (b.dataset.fscan === 'retry') lookup();
    else if (b.dataset.fscan === 'foods') root._close({ manage: true });
    else root._close({ create: box.dataset.name || '' });
  });
  // Déjà scanné (ou créé après un code introuvable) : sur l'appareil, sans réseau
  const local = dietFoodByCode(data.dietFoods, code);
  if (local) showFood(local); else lookup();
  return p;
}

// Code-barres → { food, g, por } prêt pour foodToItem, ou null. Introuvable : création de l'aliment, code gardé
async function foodScanFlow() {
  const code = await foodScanReadCode();
  if (!code) return null;
  const r = await foodScanSheet(code);
  if (!r) return null;
  if (r.manage) { dietOpenFoods(); return null; }
  if (r.create !== undefined) {
    const made = await dietNewFood(r.create, { code });
    if (!made?.food) return null;
    const q = await dietAskQty(made.food);
    return q && { food: made.food, g: q.g, por: q.por };
  }
  return r;
}
