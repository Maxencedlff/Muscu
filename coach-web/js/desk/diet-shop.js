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
  if (!view.total) return '<div class="empty">Ce plan n\'a pas encore d\'aliment.</div>';
  return view.aisles.map(g => `<h3 class="gh gap"><span>${esc(g.aisle.label)}</span><span class="r num">${g.rows.length}</span></h3>
    <ul class="group" aria-label="${esc(g.aisle.label)}">${g.rows.map(r => `<li><div class="row"><span class="grow">${esc(foodName(r.name))}${r.cooked ? '<span class="t2 blk">pesé cuit</span>' : ''}</span>
      <span class="v num"><b>${esc(r.qty.main)}</b>${r.qty.sub ? `<span class="t2 blk">${esc(r.qty.sub)}</span>` : ''}</span></div></li>`).join('')}</ul>`).join('');
}

function deskShopDialog(plan) {
  const dlg = deskDtDialog('dt-dlg shop-dlg', 'Liste de courses');
  const session = plan.days?.mode === 'session';
  let train = 4;
  const paint = () => {
    const { view } = deskShopView(plan, train);
    const stepper = session ? `<div class="shop-train"><span class="grow">Séances par semaine<span class="t2 blk">Les autres jours prennent les repas des jours de repos.</span></span>
        <button type="button" class="btn ic" data-shop="minus" aria-label="Une séance de moins" ${train <= 0 ? 'disabled' : ''}>−</button>
        <b class="num" aria-live="polite">${train}</b>
        <button type="button" class="btn ic" data-shop="plus" aria-label="Une séance de plus" ${train >= 7 ? 'disabled' : ''}>+</button></div>` : '';
    dlg.innerHTML = `<h2 class="dlg-t">${esc(`Liste de courses · ${plan.name}`)}</h2>
      <p class="dlg-p">Ce que ton élève achète pour une semaine, du lundi au dimanche, rayon par rayon. Quantités des repas prévus additionnées, sans les repas masqués, arrondies au-dessus. Ton élève la retrouve dans l'app, sous Nutrition.</p>
      ${stepper}
      <div class="shop-list">${deskShopListHtml(view)}</div>
      <div class="dlg-f"><button type="button" class="btn" data-shop="close">Fermer</button>${view.total ? `<button type="button" class="btn fill" data-shop="copy">${deskIcon('copy', 'sm')}Copier la liste</button>` : ''}</div>`;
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
      try { await navigator.clipboard.writeText(shopShareText(view, { range: shopRangeText(s), plan: plan.name })); deskToast('Liste copiée'); }
      catch { deskToast('Copie impossible'); }
    }
  });
  dlg.showModal();
  dlg.querySelector('[data-shop="close"]')?.focus();
  // Base Ciqual : rayons plus justes une fois chargée
  if (!foodDb) loadFoods(DESK_FOODS_URL).then(db => { if (db && dlg.open) paint(); });
}
