// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : aperçu de la liste de courses d'un plan (docs/COACH_WEB.md, « Plans diète »)
//
//  Bouton « Liste de courses » de l'éditeur : ce que l'élève achètera pour une semaine (lundi → dimanche), rayon par
//  rayon, avec les mêmes règles que l'app (js/data/shopping.js : additions sans les repas masqués, arrondis, unités,
//  rayons Ciqual). Plan entraînement / repos : le coach dit combien de séances par semaine. « Copier la liste » met le
//  texte de l'app dans le presse-papiers. Lecture seule : rien n'est gardé ni envoyé.
// ═══════════════════════════════════════════════════════════
'use strict';

// Lundi de la semaine en cours (AAAA-MM-JJ)
function deskShopMonday(today = dietDayKey()) { return shopAddDays(today, -dietWeekdayOf(today)); }

function deskShopView(plan, train) {
  const days = shopPeriodDays('next7', deskShopMonday());
  const s = { plan: 'd_apercu', period: 'next7', days, checked: [], gone: [], extra: [], train };
  return { s, view: shopView(plan, s, { grpOf: c => foodDb?.byCode.get(c)?.grp ?? null }) };
}

function deskShopListHtml(view) {
  if (!view.total) return `<div class="empty">${t('sited.shopEmpty')}</div>`;
  return view.aisles.map(g => `<h3 class="gh gap"><span>${esc(g.aisle.label)}</span><span class="r num">${g.rows.length}</span></h3>
    <ul class="group" aria-label="${esc(g.aisle.label)}">${g.rows.map(r => `<li><div class="row"><span class="grow">${esc(foodName(r.name))}${r.cooked ? `<span class="t2 blk">${esc(t('shop.cooked'))}</span>` : ''}</span>
      <span class="v num"><b>${esc(r.qty.main)}</b>${r.qty.sub ? `<span class="t2 blk">${esc(r.qty.sub)}</span>` : ''}</span></div></li>`).join('')}</ul>`).join('');
}

function deskShopDialog(plan) {
  const dlg = deskDtDialog('dt-dlg shop-dlg', t('shop.title'));
  const session = plan.days?.mode === 'session';
  let train = 4;
  const paint = () => {
    const { view } = deskShopView(plan, train);
    const stepper = session ? `<div class="shop-train"><span class="grow">${esc(t('sited.shopWorkouts'))}<span class="t2 blk">${esc(t('shop.trainSub'))}</span></span>
        <button type="button" class="btn ic" data-shop="minus" aria-label="${esc(t('shop.trainLess'))}" ${train <= 0 ? 'disabled' : ''}>−</button>
        <b class="num" aria-live="polite">${train}</b>
        <button type="button" class="btn ic" data-shop="plus" aria-label="${esc(t('shop.trainMore'))}" ${train >= 7 ? 'disabled' : ''}>+</button></div>` : '';
    dlg.innerHTML = `<h2 class="dlg-t">${esc(t('sited.shopTitle', { name: dietPlanNameShown(plan) }))}</h2>
      <p class="dlg-p">${t('sited.shopText')}</p>
      ${stepper}
      <div class="shop-list">${deskShopListHtml(view)}</div>
      <div class="dlg-f"><button type="button" class="btn" data-shop="close">${esc(t('common.close'))}</button>${view.total ? `<button type="button" class="btn fill" data-shop="copy">${deskIcon('copy', 'sm')}${esc(t('sited.shopCopy'))}</button>` : ''}</div>`;
    frTypoNode(dlg);
  };
  paint();
  dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-shop]');
    if (!b) return;
    const a = b.dataset.shop;
    if (a === 'close') { dlg.close(); return; }
    if (a === 'minus' || a === 'plus') {
      train = Math.max(0, Math.min(7, train + (a === 'plus' ? 1 : -1)));
      paint();
      dlg.querySelector(`[data-shop="${a}"]`)?.focus();
      return;
    }
    if (a === 'copy') {
      const { s, view } = deskShopView(plan, train);
      try { await navigator.clipboard.writeText(shopShareText(view, { range: shopRangeText(s), plan: dietPlanNameShown(plan) })); deskToast(t('sited.shopCopied')); }
      catch { deskToast(t('sited.shopCopyFail')); }
    }
  });
  dlg.showModal();
  dlg.querySelector('[data-shop="close"]')?.focus();
  // Base Ciqual : rayons plus justes une fois chargée
  if (!foodDb) loadFoods(DESK_FOODS_URL).then(db => { if (db && dlg.open) paint(); });
}
