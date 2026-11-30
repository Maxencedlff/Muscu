// ═══════════════════════════════════════════════════════════
//  Liste de courses (Nutrition › Liste de courses, route diet-shop ; logique : js/data/shopping.js ; contrat :
//  docs/NUTRITION_V1.md, « Liste de courses »)
//
//  - Plan suivi seulement (le sien, ou celui reçu du coach). Période en contrôle segmenté : Cette semaine | 7 jours |
//    Au choix (feuille à cases des 14 prochains jours). Plan entraînement / repos : « Séances prévues » au stepper.
//  - Rayons (icône de la famille, « 2 sur 5 »), un toucher sur une ligne la coche (rond vert plein, comme un repas
//    coché) ; balayer à gauche retire (Annuler) ; « Retirer des articles… » fait de même par une feuille à cases
//    (VoiceOver, clavier, ou plusieurs d'un coup).
//  - « Ajouter un article » (à la main, rangé dans Autres), « Remettre les articles retirés », « Tout décocher ».
//  - Partager : texte par la feuille de partage (shareTextFlow), ce qui reste à prendre.
//  Rien n'est envoyé au serveur : la liste reste sur l'appareil (SYNC_LOCAL_ONLY).
// ═══════════════════════════════════════════════════════════
'use strict';

// Liste du plan suivi, telle qu'elle vaut aujourd'hui ; null sans plan suivi
function shopCtx() {
  const planId = data.dietActive, plan = dietActivePlan(data);
  if (!plan) return null;
  const today = dietDayKey(), s = shopState(data, planId, today);
  const trainDefault = shopTrainDefault(s.days.length, weeklyGoal());
  const view = shopView(plan, s, { trainDefault, grpOf: c => foodDb?.byCode.get(c)?.grp ?? null });
  return { planId, plan, s, today, train: s.train ?? trainDefault, view };
}

// Entrée depuis Nutrition (sous les repas) : seulement si le plan a des aliments
function shopEntryHtml(plan) {
  if (!plan || !dietPlanHasItems(plan)) return '';
  return `<div class="group group--gap"><button class="cell cell--nav shop-entry" data-action="go-diet-shop">
      ${dietActIconHtml('cart')}<span class="cell__body"><span class="cell__title">Liste de courses</span><span class="cell__sub">Les quantités de ton plan, rayon par rayon</span></span>${icon('chevron.right', 16)}</button></div>`;
}

const SHOP_PERIOD_LABEL = { week: 'Cette semaine', next7: '7 jours', pick: 'Au choix' };

function shopRowHtml(r) {
  const name = foodName(r.name);
  const sub = [r.qty?.sub, r.cooked ? 'pesé cuit' : '', r.extra ? 'ajouté à la main' : ''].filter(Boolean).join(' · ');
  const spoken = `${name}${r.qty ? `, ${r.qty.spoken}` : ''}${r.cooked ? ', pesé cuit' : ''}${r.done ? ', dans le panier' : ''}`;
  return `<button class="cell shop-row${r.done ? ' shop-row--done' : ''}" data-action="shop-toggle" data-swipe-del="shop-del" data-key="${esc(r.key)}" aria-pressed="${r.done}" aria-label="${esc(spoken)}">
        <span class="shop-check${r.done ? ' shop-check--on' : ''}" aria-hidden="true">${icon('checkmark', 16)}</span>
        <span class="cell__body" aria-hidden="true"><span class="cell__title shop-row__name">${esc(name)}</span>${sub ? `<span class="cell__sub num">${esc(sub)}</span>` : ''}</span>
        ${r.qty ? `<span class="shop-row__qty num" aria-hidden="true">${esc(r.qty.main)}</span>` : ''}
      </button>`;
}

function shopAisleHtml(g) {
  const done = g.rows.filter(r => r.done).length;
  return `<h2 class="group-title shop-aisle"><span class="shop-aisle__ico" aria-hidden="true">${icon(g.aisle.icon, 18)}</span><span class="shop-aisle__name">${esc(g.aisle.label)}</span>
        <span class="shop-aisle__n num">${done ? `${done} sur ${g.rows.length}` : g.rows.length}</span></h2>
      <div class="group shop-group">${g.rows.map(shopRowHtml).join('')}</div>`;
}

// Jours d'entraînement et de repos : stepper (entraînement / repos), ou ce que dit la semaine du plan
function shopDaysHtml(c) {
  const mode = c.plan.days?.mode, n = c.s.days.length;
  if (mode === 'session') {
    return `<div class="group shop-train"><div class="cell cell--ctl cell--wrap">
          <span class="cell__body"><span class="cell__title num" id="shopTrainVal">${plural(c.train, 'séance prévue', 'séances prévues')} sur ${plural(n, 'jour', 'jours')}</span><span class="cell__sub">Les autres jours prennent les repas des jours de repos.</span></span>
          <div class="stepper" role="group" aria-label="Séances prévues">
            <button data-action="shop-train" data-d="-1" aria-label="Une séance de moins"${c.train <= 0 ? ' disabled' : ''}>${icon('minus', 18)}</button>
            <button data-action="shop-train" data-d="1" aria-label="Une séance de plus"${c.train >= n ? ' disabled' : ''}>${icon('plus', 18)}</button>
          </div></div></div>`;
  }
  if (mode === 'week') {
    const k = shopKindCount(c.plan, c.s.days);
    return `<p class="shop-note">${k.t && k.r ? `${plural(k.t, 'jour', 'jours')} d'entraînement et ${k.r} de repos, comme le prévoit ton plan.` : k.t ? 'Que des jours d\'entraînement, comme le prévoit ton plan.' : 'Que des jours de repos, comme le prévoit ton plan.'}</p>`;
  }
  return '';
}

function renderShop() {
  const c = shopCtx();
  const share = c?.view.total ? `<button class="navbar__icon" data-action="shop-share" aria-label="Partager la liste">${icon('square.and.arrow.up', 22)}</button>` : '';
  const head = navBar({ title: 'Liste de courses', large: true, right: share });
  if (!c) return `<div class="view view--grouped shop-view">${head}<div class="scr"><div class="empty-note">Suis un plan de nutrition pour en tirer ta liste de courses.</div></div></div>`;
  const { s, view } = c, n = s.days.length;
  const seg = Object.entries(SHOP_PERIOD_LABEL).map(([p, l]) => `<button class="segmented__btn${s.period === p ? ' segmented__btn--active' : ''}" aria-pressed="${s.period === p}" data-action="shop-period" data-p="${p}">${l}</button>`).join('');
  const ratio = view.total ? view.done / view.total : 0;
  const progress = view.total ? `
        <div class="shop-progress" role="group" aria-label="${esc(`${view.done} articles sur ${view.total} dans le panier`)}">
          <span class="shop-progress__ico" aria-hidden="true">${icon('cart', 22)}</span>
          <span class="shop-progress__body" aria-hidden="true">
            <span class="shop-progress__txt"><b class="num">${view.done}</b> sur <span class="num">${view.total}</span> dans le panier</span>
            <span class="shop-bar"><span class="shop-bar__fill${view.done === view.total ? ' shop-bar__fill--full' : ''}" style="width:${(ratio * 100).toFixed(1)}%"></span></span>
          </span>
        </div>` : '';
  const empty = !view.planItems && !s.extra.length
    ? '<div class="empty-note">Ton plan n\'a pas encore d\'aliment. Ajoute-les dans Mon plan, ou ajoute un article ici.</div>' : '';
  return `
    <div class="view view--grouped shop-view">
      ${head}
      <div class="scr">
        <p class="shop-plan">Plan : <b>${esc(c.plan.name)}</b></p>
        <div class="segmented seg-full shop-period" role="group" aria-label="Période">${seg}</div>
        <p class="shop-range num">${esc(shopRangeText(s).replace(/^du /, 'Du '))} · ${plural(n, 'jour', 'jours')}</p>
        ${shopDaysHtml(c)}
        ${progress}
        ${empty}
        ${view.aisles.map(shopAisleHtml).join('')}
        <div class="group group--gap">
          <button class="cell cell--action" data-action="shop-add">${icon('plus', 20)}<span>Ajouter un article</span></button>
          ${view.total ? `<button class="cell cell--action" data-action="shop-remove-pick">${icon('trash', 20)}<span>Retirer des articles…</span></button>` : ''}
          ${view.gone ? `<button class="cell cell--action" data-action="shop-restore">${icon('arrow.clockwise', 20)}<span>Remettre ${view.gone > 1 ? `les ${view.gone} articles retirés` : 'l\'article retiré'}</span></button>` : ''}
          ${view.done ? `<button class="cell cell--action" data-action="shop-uncheck">${icon('xmark', 20)}<span>Tout décocher</span></button>` : ''}
        </div>
        <div class="group-foot">Quantités des repas prévus additionnées sur ces jours, sans les repas masqués, arrondies au-dessus pour l'achat. Les aliments pesés cuits sont comptés cuits. La liste reste sur ${thisPhone()}.</div>
      </div>
    </div>`;
}
SCREENS.set('diet-shop', {
  render: () => renderShop(),
  // Base Ciqual chargée pour ranger par sous-groupe (rayon plus juste) : la liste se redessine une fois prête
  enter: () => { if (!foodDb) loadFoods().then(db => { if (db && currentView() === 'diet-shop') render(); }); },
});

// Jours au choix : les 14 prochains, à cocher (même feuille que « Copier vers d'autres jours »)
async function shopPickDays(s, today) {
  const all = shopPeriodDays('next7', today).concat(shopPeriodDays('next7', shopAddDays(today, 7)));
  const sel = new Set(s.period === 'pick' ? s.days.filter(x => all.includes(x)) : []);
  const row = day => {
    const on = sel.has(day), title = dietDayTitle(day);
    return `<button type="button" class="sheet-list__row diet-dpick__row${on ? ' diet-dpick__row--on' : ''}" role="checkbox" aria-checked="${on}" data-spick="${day}">
          <span class="diet-dpick__txt"><span class="diet-dpick__title">${esc(title)}</span>${title === 'Aujourd\'hui' ? `<span class="diet-dpick__sub">${esc(shopDayShort(day))}</span>` : ''}</span>
          <span class="diet-dpick__mark" aria-hidden="true">${on ? icon('checkmark', 18) : ''}</span></button>`;
  };
  const rows = () => `<div class="sheet-list">${all.slice(0, 7).map(row).join('')}</div><div class="sheet-list">${all.slice(7).map(row).join('')}</div>
      <p class="diet-form__err" id="shopDaysErr" role="alert"></p>`;
  const p = sheet({ title: 'Jours des courses', confirm: 'OK', body: `<div class="diet-dpick shop-dpick">${rows()}</div>`, onConfirm: panel => {
    if (!sel.size) { $('#shopDaysErr', panel).textContent = 'Coche au moins un jour.'; return false; }
    return { days: [...sel].sort() };
  } });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  root?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-spick]');
    if (!b) return;
    const day = b.dataset.spick;
    if (sel.has(day)) sel.delete(day); else sel.add(day);
    haptic('light');
    $('.shop-dpick', root).innerHTML = rows();
  });
  const r = await p;
  return r?.days || null;
}

// Articles à retirer, à cocher : [clé] ou null
async function shopPickRows(rows) {
  const sel = new Set();
  const row = r => `<button type="button" class="sheet-list__row diet-dpick__row" role="checkbox" aria-checked="${sel.has(r.key)}" data-rpick="${esc(r.key)}">
          <span class="diet-dpick__txt"><span class="diet-dpick__title">${esc(foodName(r.name))}</span>${r.qty ? `<span class="diet-dpick__sub num">${esc(r.qty.main)}</span>` : ''}</span>
          <span class="diet-dpick__mark" aria-hidden="true">${sel.has(r.key) ? icon('checkmark', 18) : ''}</span></button>`;
  const body = () => `<div class="sheet-list">${rows.map(row).join('')}</div><p class="diet-form__err" id="shopRowsErr" role="alert"></p>`;
  const p = sheet({ title: 'Retirer des articles', confirm: 'Retirer', body: `<div class="diet-dpick shop-rpick">${body()}</div>`, onConfirm: panel => {
    if (!sel.size) { $('#shopRowsErr', panel).textContent = 'Coche au moins un article.'; return false; }
    return { keys: [...sel] };
  } });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  root?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-rpick]');
    if (!b) return;
    const k = b.dataset.rpick;
    if (sel.has(k)) sel.delete(k); else sel.add(k);
    haptic('light');
    const top = $('.sheet__body', root)?.scrollTop;
    $('.shop-rpick', root).innerHTML = body();
    if (top != null) $('.sheet__body', root).scrollTop = top;
  });
  const r = await p;
  return r?.keys || null;
}

registerActions({
  'go-diet-shop': () => navigate('diet-shop'),
  'shop-toggle': (e, el) => {
    const c = shopCtx();
    if (!c) return;
    const on = shopToggle(data, c.s, el.dataset.key);
    save(); haptic(on ? 'success' : 'light'); render();
    announce(on ? 'Dans le panier' : 'Retiré du panier');
  },
  'shop-del': (e, el) => {
    const c = shopCtx(), key = el.dataset.key;
    if (!c) return;
    const row = c.view.aisles.flatMap(g => g.rows).find(r => r.key === key);
    if (!row) return;
    const undo = shopRemove(data, c.s, key);
    save(); haptic('light'); render();
    showToast(`Retiré : ${foodName(row.name)}`, { action: 'Annuler', duration: 5000, onAction: () => {
      const now = shopCtx();
      if (!now) return;
      shopUndoRemove(data, now.s, undo);
      save(); render(); announce(`Remis : ${foodName(row.name)}`);
    } });
  },
  // Retirer plusieurs articles d'un coup (et la voie de VoiceOver, qui ne balaie pas) ; Annuler les remet tous
  'shop-remove-pick': async () => {
    const c = shopCtx();
    if (!c) return;
    const rows = c.view.aisles.flatMap(g => g.rows);
    const keys = await shopPickRows(rows);
    if (!keys?.length) return;
    let s = c.s;
    const undos = [];
    for (const k of keys) { undos.push(shopRemove(data, s, k)); s = shopState(data, c.planId, c.today); }
    save(); haptic('light'); render();
    showToast(keys.length > 1 ? `${keys.length} articles retirés` : `Retiré : ${foodName(rows.find(r => r.key === keys[0]).name)}`, { action: 'Annuler', duration: 5000, onAction: () => {
      for (const u of undos.reverse()) { const now = shopCtx(); if (now) shopUndoRemove(data, now.s, u); }
      save(); render(); announce('Articles remis');
    } });
  },
  'shop-period': async (e, el) => {
    const c = shopCtx(), p = el.dataset.p;
    if (!c || !SHOP_PERIODS.includes(p)) return;
    if (p === 'pick') {
      const days = await shopPickDays(c.s, c.today);
      if (!days) return;
      shopSetPeriod(data, shopCtx().s, 'pick', c.today, days);
    } else {
      if (c.s.period === p) return;
      shopSetPeriod(data, c.s, p, c.today);
    }
    save(); haptic('light'); render();
    const now = shopCtx();
    announce(`${SHOP_PERIOD_LABEL[now.s.period]}, ${plural(now.s.days.length, 'jour', 'jours')}`);
  },
  'shop-train': (e, el) => {
    const c = shopCtx();
    if (!c) return;
    const n = shopSetTrain(data, c.s, c.train + Number(el.dataset.d || 0));
    if (n === c.train) return;
    save(); haptic('light'); render();
    announce(`${plural(n, 'séance prévue', 'séances prévues')} sur ${c.s.days.length} jours`);
  },
  'shop-add': async () => {
    const c = shopCtx();
    if (!c) return;
    if (c.s.extra.length >= SHOP_EXTRA_MAX) { showToast(`${SHOP_EXTRA_MAX} articles ajoutés au plus`, { error: true }); return; }
    const name = await askText({ title: 'Ajouter un article', message: 'Il se range dans Autres.', placeholder: 'Par exemple : éponges', confirm: 'Ajouter', max: SHOP_NAME_MAX });
    if (!name) return;
    const now = shopCtx();
    if (!now || !shopAddExtra(data, now.s, name)) return;
    save(); haptic('light'); render();
    announce(`Ajouté : ${name}`);
  },
  'shop-restore': () => {
    const c = shopCtx();
    if (!c) return;
    const n = shopRestoreAll(data, c.s);
    if (!n) return;
    save(); haptic('light'); render();
    showToast(n > 1 ? `${n} articles remis` : 'Article remis');
  },
  'shop-uncheck': () => {
    const c = shopCtx();
    if (!c) return;
    const before = shopUncheckAll(data, c.s);
    save(); haptic('light'); render();
    showToast('Tout est décoché', { action: 'Annuler', duration: 5000, onAction: () => { shopWrite(data, before); save(); render(); } });
  },
  'shop-share': async () => {
    const c = shopCtx();
    if (!c || !c.view.total) return;
    await shopShare(c);
  },
});
// Texte partagé : ce qui reste à prendre, par rayon ; aucun nombre de calories
function shopShare(c) {
  const text = shopShareText(c.view, { range: shopRangeText(c.s), plan: c.plan.name });
  return shareTextFlow(text, { title: 'Liste de courses', copied: 'Liste copiée, à coller dans un message' });
}
