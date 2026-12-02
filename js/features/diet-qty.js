// ═══════════════════════════════════════════════════════════
//  Choix de la quantité d'un aliment : en grammes, ou à l'unité quand l'aliment en a une (« 2 œufs · 100 g »).
//  Portions : js/data/food-portions.js. La quantité est rendue en grammes (g) avec l'unité choisie (por) à côté.
//
//  - Contrôle segmenté « Grammes | œuf » (deux unités au plus : « c. à soupe | c. à café »), boutons − et + (pas
//    de 1, ½ pour la baguette, 10 g en grammes) et champ que l'on peut aussi taper. Rien au pointerdown.
//  - Sous le champ : résumé « 2 œufs · 100 g · 134 kcal » (lu « 2 œufs, 100 grammes, 134 kilocalories »), macros en
//    toutes lettres, et la note « 1 œuf : environ 50 g, poids moyen. » seulement quand le poids est estimé.
//  - Sert à la feuille de quantité (dietAskQty : plan, ajout du jour) et à la fiche d'un produit scanné.
//  - Nouvel aliment de la base qui existe cru et cuit, cherché sans dire la cuisson : rappel « Pesé cuit ? Choisis la
//    version cuite. » sous la quantité, l'autre version prise d'un toucher sur un lien secondaire (dietQtyTwinHtml).
// ═══════════════════════════════════════════════════════════
'use strict';

const QTY_G_STEP = 10;   // pas des boutons − et + en grammes

// Unités proposées pour cet aliment : celles de la table ou du paquet, plus l'unité déjà choisie (aliment du plan)
// Sous 10 g, une décimale (« 2,9 g » comme sur le paquet, pas « 2 g ») ; au-delà, l'entier
const qtyN = v => (v < 10 ? fmtNum(Math.round(v * 10) / 10, 1) : dietN(v));
// dietQtyUnits, dietQtyLabel, dietQtyInit et dietQtyValue (logique pure, partagée avec l'appli web du coach) :
// js/data/food-portions.js

// HTML du contrôle. units : dietQtyUnits ; st : dietQtyInit
function dietQtyHtml(units, st) {
  const seg = units.length ? `
      <div class="segmented seg-full qty__mode" role="group" aria-label="${t('diet.qtyModeAria')}">
        <button type="button" class="segmented__btn" data-qmode="-1">${t('diet.qtyGrams')}</button>
        ${units.map((u, i) => `<button type="button" class="segmented__btn" data-qmode="${i}" aria-label="${t('diet.qtyUnitAria', { u: esc(portionUnitShown(u.u)) })}">${esc(dietQtyLabel(u))}</button>`).join('')}
      </div>` : '';
  return `<div class="qty" data-qty>
      ${seg}
      <div class="qty__row">
        <button type="button" class="qty__step" data-qstep="-1">${icon('minus', 20)}</button>
        <label class="diet-field qty__field">
          <input id="qtyVal" class="diet-field__input num" type="text" inputmode="decimal" autocomplete="off" value="${esc(String(st.v))}">
          <span class="diet-field__unit" id="qtyUnit" aria-hidden="true"></span></label>
        <button type="button" class="qty__step" data-qstep="1">${icon('plus', 20)}</button>
      </div>
      <p class="qty__eq num" id="qtyEq" aria-live="polite"></p>
      <p class="qty__macros num" id="qtyMacros"></p>
      <p class="qty__hint" id="qtyHint"></p>
      <p class="diet-form__err" id="qtyErr" role="alert"></p>
    </div>`;
}

// Branche le contrôle placé dans root. per : valeurs pour 100 g. onChange(valeur) à chaque changement.
// Renvoie read() : { g, por } ou null (message affiché sous le champ)
function dietQtyBind(root, units, st, per, onChange = null) {
  const box = $('[data-qty]', root), input = $('#qtyVal', box);
  let mode = st.mode;
  const fmtV = v => (Number.isInteger(v) ? String(v) : fmtNum(v, 1));
  const paint = () => {
    const u = units[mode];
    for (const b of box.querySelectorAll('[data-qmode]')) {
      const on = Number(b.dataset.qmode) === mode;
      b.classList.toggle('segmented__btn--active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const r = dietQtyValue(units, mode, input.value);
    const nShown = mode >= 0 && !r.err ? r.por.n : null;
    $('#qtyUnit', box).textContent = mode < 0 ? 'g' : portionUnitWord(nShown ?? 1, u);
    input.setAttribute('aria-label', mode < 0 ? t('diet.qtyGramsAria', { max: String(DIET_G_MAX) }) : t('diet.qtyCountAria', { pl: portionUnitShown(u.pl, 2) }));
    const stepLabel = mode < 0 ? t('diet.gramsSp', { g: QTY_G_STEP }) : u.half ? t('diet.qtyHalf', { u: portionUnitShown(u.u) }) : `1 ${portionUnitShown(u.u)}`;
    $('[data-qstep="-1"]', box).setAttribute('aria-label', t('diet.qtyLess', { s: stepLabel }));
    $('[data-qstep="1"]', box).setAttribute('aria-label', t('diet.qtyMore', { s: stepLabel }));
    // Note de portion seulement pour un poids estimé (table) ; celui d'un paquet est déjà dans le résumé
    $('#qtyHint', box).textContent = mode >= 0 && u.about ? t('diet.qtyAbout', { u: portionUnitShown(u.u), g: fmtNum(u.g) }) : '';
    $('#qtyErr', box).textContent = '';
    if (r.err) { $('#qtyEq', box).textContent = ''; $('#qtyMacros', box).textContent = ''; onChange?.(null); return; }
    const m = dietItemMacros({ g: r.g, per }), kcal = data.dietHideNumbers ? null : dietN(m.kcal);
    const shown = `${r.por ? `${portionText(r.por.n, r.por)} · ` : ''}${r.g} g${kcal !== null ? ` · ${kcal} kcal` : ''}`;
    const spoken = `${r.por ? `${portionSpoken(r.por.n, r.por)}, ` : ''}${t('diet.gramsSp', { g: String(r.g) })}${kcal !== null ? t('diet.kcalSp', { k: kcal }) : ''}`;
    $('#qtyEq', box).innerHTML = dietSrPair(esc(shown), esc(spoken));
    // Macros en toutes lettres (« P/G/L » n'est pas compris d'une débutante), masquées avec les calories
    $('#qtyMacros', box).innerHTML = kcal === null ? '' : dietSrPair(
      t('diet.qtyMacros', { p: qtyN(m.p), c: qtyN(m.c), f: qtyN(m.f) }), dietMacroGramsSpoken(m));
    onChange?.(r);
  };
  box.addEventListener('click', ev => {
    const mb = ev.target.closest('[data-qmode]'), sb = ev.target.closest('[data-qstep]');
    if (mb) {
      const next = Number(mb.dataset.qmode);
      if (next === mode) return;
      // Conversion : 2 œufs → 100 g ; 120 g → 2 œufs (arrondi au pas de l'unité)
      const r = dietQtyValue(units, mode, input.value);
      const g = r.err ? null : r.g;
      mode = next;
      if (g !== null) input.value = fmtV(mode < 0 ? g : portionClampN(g / units[mode].g, units[mode]));
      paint();
      haptic('light');
    } else if (sb) {
      const dir = Number(sb.dataset.qstep), cur = num(input.value, 0, Infinity) ?? 0;
      if (mode < 0) input.value = String(Math.min(DIET_G_MAX, Math.max(1, Math.round(cur / QTY_G_STEP) * QTY_G_STEP + dir * QTY_G_STEP)));
      else { const s = portionStep(units[mode]); input.value = fmtV(Math.min(PORTION_N_MAX, Math.max(s, portionClampN(cur || s, units[mode]) + dir * s))); }
      paint();
      haptic('light');
    }
  });
  input.addEventListener('input', paint);
  paint();
  return () => {
    const r = dietQtyValue(units, mode, input.value);
    if (r.err) { $('#qtyErr', box).textContent = r.err; return null; }
    return r;
  };
}

// Rappel cru / cuit (vague 4) : l'aliment existe dans l'autre version (« Riz blanc, cru » et « Riz blanc, cuit ») ;
// on pèse souvent cuit ce que le plan dit cru, et l'écart des calories va du simple au triple. Un toucher prend l'autre
function dietQtyTwinHtml(twin) {
  const cooked = foodCookTag(twin) === 'cuit';
  const ask = t(cooked ? 'diet.twinCooked' : 'diet.twinRaw');
  // Lien secondaire sous la quantité (panel vague 4 : en tête de feuille, en orange gras, il passait pour l'action principale)
  return `<p class="qty__twin" role="note">${ask} ${t('diet.twinDiff')}
      <button type="button" class="qty__twin-btn" data-qtwin aria-label="${t(cooked ? 'diet.twinTakeCookedAria' : 'diet.twinTakeRawAria', { name: esc(foodName(twin.name)) })}">${t(cooked ? 'diet.twinTakeCooked' : 'diet.twinTakeRaw')}</button></p>`;
}

// Feuille de quantité : { g, por } (por null en grammes) ou null. init : aliment du plan ({ g, por }) pour une
// modification. Sans unité connue : la saisie en grammes d'avant (alerte à champ).
// twin : nouveau choix (pas une modification) : rappel cru / cuit quand l'autre version existe ; la feuille rend alors
// { g, por, food } si la personne la prend
async function dietAskQty(food, init = null, { twin = false } = {}) {
  const units = dietQtyUnits(food, init?.por);
  const other = twin && !init ? foodCookTwin(food) : null;
  if (!units.length && !other) {
    const g = await dietAskGrams(food, init?.g ?? 100);
    return g == null ? null : { g: Math.round(g), por: null };
  }
  const st = dietQtyInit(units, init);
  let read = null;
  const title = elideName(foodName(food.name));
  // Sans unité : en grammes, clavier ouvert d'office comme l'alerte à champ
  const p = sheet({ title, confirm: t('common.ok'), body: `${dietQtyHtml(units, st)}${other ? dietQtyTwinHtml(other) : ''}`,
    focus: units.length ? null : '#qtyVal', onConfirm: () => read?.() || false });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  read = dietQtyBind(root, units, st, food.per);
  root?.addEventListener('click', ev => { if (ev.target.closest('[data-qtwin]')) root._close({ twin: true }); });
  const r = await p;
  if (!r?.twin) return r;
  const q = await dietAskQty(other, null);
  return q && { ...q, food: other };
}
