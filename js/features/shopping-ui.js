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
      ${dietActIconHtml('cart')}<span class="cell__body"><span class="cell__title">${t('shop.title')}</span><span class="cell__sub">${t('shop.entrySub')}</span></span>${icon('chevron.right', 16)}</button></div>`;
}

const SHOP_PERIOD_LABEL = { week: t('shop.periodWeek'), next7: t('shop.periodNext7'), pick: t('shop.periodPick') };

function shopRowHtml(r) {
  const name = foodName(r.name);
  const sub = [r.qty?.sub, r.cooked ? t('shop.cooked') : '', r.extra ? t('shop.extra') : ''].filter(Boolean).join(' · ');
  const spoken = `${name}${r.qty ? `, ${r.qty.spoken}` : ''}${r.cooked ? t('shop.shareCooked') : ''}${r.done ? t('shop.inCartSp') : ''}`;
  return `<button class="cell shop-row${r.done ? ' shop-row--done' : ''}" data-action="shop-toggle" data-swipe-del="shop-del" data-key="${esc(r.key)}" aria-pressed="${r.done}" aria-label="${esc(spoken)}">
        <span class="shop-check${r.done ? ' shop-check--on' : ''}" aria-hidden="true">${icon('checkmark', 16)}</span>
        <span class="cell__body" aria-hidden="true"><span class="cell__title shop-row__name">${esc(name)}</span>${sub ? `<span class="cell__sub num">${esc(sub)}</span>` : ''}</span>
        ${r.qty ? `<span class="shop-row__qty num" aria-hidden="true">${esc(r.qty.main)}</span>` : ''}
      </button>`;
}

function shopAisleHtml(g) {
  const done = g.rows.filter(r => r.done).length;
  return `<h2 class="group-title shop-aisle"><span class="shop-aisle__ico" aria-hidden="true">${icon(g.aisle.icon, 18)}</span><span class="shop-aisle__name">${esc(g.aisle.label)}</span>
        <span class="shop-aisle__n num">${done ? t('shop.doneOf', { done, n: g.rows.length }) : g.rows.length}</span></h2>
      <div class="group shop-group">${g.rows.map(shopRowHtml).join('')}</div>`;
}

// Jours d'entraînement et de repos : stepper (entraînement / repos), ou ce que dit la semaine du plan
function shopDaysHtml(c) {
  const mode = c.plan.days?.mode, n = c.s.days.length;
  if (mode === 'session') {
    return `<div class="group shop-train"><div class="cell cell--ctl cell--wrap">
          <span class="cell__body"><span class="cell__title num" id="shopTrainVal">${t('shop.trainOf', { train: t('shop.trainN', { n: c.train }), days: t('common.days', { n }) })}</span><span class="cell__sub">${t('shop.trainSub')}</span></span>
          <div class="stepper" role="group" aria-label="${t('shop.trainAria')}">
            <button data-action="shop-train" data-d="-1" aria-label="${t('shop.trainLess')}"${c.train <= 0 ? ' disabled' : ''}>${icon('minus', 18)}</button>
            <button data-action="shop-train" data-d="1" aria-label="${t('shop.trainMore')}"${c.train >= n ? ' disabled' : ''}>${icon('plus', 18)}</button>
          </div></div></div>`;
  }
  if (mode === 'week') {
    const k = shopKindCount(c.plan, c.s.days);
    return `<p class="shop-note">${k.t && k.r ? t('shop.weekMix', { n: k.t, r: k.r }) : t(k.t ? 'shop.weekTrainOnly' : 'shop.weekRestOnly')}</p>`;
  }
  return '';
}

function renderShop() {
  const c = shopCtx();
  const share = c?.view.total ? `<button class="navbar__icon" data-action="shop-share" aria-label="${t('shop.shareAria')}">${icon('square.and.arrow.up', 22)}</button>` : '';
  const head = navBar({ title: t('shop.title'), large: true, right: share });
  if (!c) return `<div class="view view--grouped shop-view">${head}<div class="scr"><div class="empty-note">${t('shop.noPlan')}</div></div></div>`;
  const { s, view } = c, n = s.days.length;
  const seg = Object.entries(SHOP_PERIOD_LABEL).map(([p, l]) => `<button class="segmented__btn${s.period === p ? ' segmented__btn--active' : ''}" aria-pressed="${s.period === p}" data-action="shop-period" data-p="${p}">${l}</button>`).join('');
  const ratio = view.total ? view.done / view.total : 0;
  const progress = view.total ? `
        <div class="shop-progress" role="group" aria-label="${esc(t('shop.progressAria', { done: view.done, total: view.total }))}">
          <span class="shop-progress__ico" aria-hidden="true">${icon('cart', 22)}</span>
          <span class="shop-progress__body" aria-hidden="true">
            <span class="shop-progress__txt">${t('shop.progress', { done: `<b class="num">${view.done}</b>`, total: `<span class="num">${view.total}</span>` })}</span>
            <span class="shop-bar"><span class="shop-bar__fill${view.done === view.total ? ' shop-bar__fill--full' : ''}" style="width:${(ratio * 100).toFixed(1)}%"></span></span>
          </span>
        </div>` : '';
  const empty = !view.planItems && !s.extra.length
    ? `<div class="empty-note">${t('shop.emptyPlan')}</div>` : '';
  return `
    <div class="view view--grouped shop-view">
      ${head}
      <div class="scr">
        <p class="shop-plan">${t('shop.sharePlan', { plan: `<b>${esc(c.plan.name)}</b>` })}</p>
        <div class="segmented seg-full shop-period" role="group" aria-label="${t('shop.periodAria')}">${seg}</div>
        <p class="shop-range num">${esc(shopRangeText(s).replace(/^du /, 'Du '))} · ${t('common.days', { n })}</p>
        ${shopDaysHtml(c)}
        ${progress}
        ${empty}
        ${view.aisles.map(shopAisleHtml).join('')}
        <div class="group group--gap">
          <button class="cell cell--action" data-action="shop-add">${icon('plus', 20)}<span>${t('shop.addItem')}</span></button>
          ${view.total ? `<button class="cell cell--action" data-action="shop-remove-pick">${icon('trash', 20)}<span>${t('shop.removeItems')}</span></button>` : ''}
          ${view.gone ? `<button class="cell cell--action" data-action="shop-restore">${icon('arrow.clockwise', 20)}<span>${t('shop.restore', { n: view.gone })}</span></button>` : ''}
          ${view.done ? `<button class="cell cell--action" data-action="shop-uncheck">${icon('xmark', 20)}<span>${t('shop.uncheckAll')}</span></button>` : ''}
        </div>
        <div class="group-foot">${t('shop.foot', { phone: thisPhone() })}</div>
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
          <span class="diet-dpick__txt"><span class="diet-dpick__title">${esc(title)}</span>${day === today ? `<span class="diet-dpick__sub">${esc(shopDayShort(day))}</span>` : ''}</span>
          <span class="diet-dpick__mark" aria-hidden="true">${on ? icon('checkmark', 18) : ''}</span></button>`;
  };
  const rows = () => `<div class="sheet-list">${all.slice(0, 7).map(row).join('')}</div><div class="sheet-list">${all.slice(7).map(row).join('')}</div>
      <p class="diet-form__err" id="shopDaysErr" role="alert"></p>`;
  const p = sheet({ title: t('shop.daysTitle'), confirm: t('common.ok'), body: `<div class="diet-dpick shop-dpick">${rows()}</div>`, onConfirm: panel => {
    if (!sel.size) { $('#shopDaysErr', panel).textContent = t('diet.pickOneDay'); return false; }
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
  const p = sheet({ title: t('shop.removeTitle'), confirm: t('shop.remove'), body: `<div class="diet-dpick shop-rpick">${body()}</div>`, onConfirm: panel => {
    if (!sel.size) { $('#shopRowsErr', panel).textContent = t('shop.pickOneItem'); return false; }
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
    announce(t(on ? 'shop.inCart' : 'shop.outCart'));
  },
  'shop-del': (e, el) => {
    const c = shopCtx(), key = el.dataset.key;
    if (!c) return;
    const row = c.view.aisles.flatMap(g => g.rows).find(r => r.key === key);
    if (!row) return;
    const undo = shopRemove(data, c.s, key);
    save(); haptic('light'); render();
    showToast(t('diet.toastRemoved', { what: foodName(row.name) }), { action: t('diet.undo'), duration: 5000, onAction: () => {
      const now = shopCtx();
      if (!now) return;
      shopUndoRemove(data, now.s, undo);
      save(); render(); announce(t('diet.toastRestored', { what: foodName(row.name) }));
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
    showToast(keys.length > 1 ? t('shop.removedN', { n: keys.length }) : t('diet.toastRemoved', { what: foodName(rows.find(r => r.key === keys[0]).name) }), { action: t('diet.undo'), duration: 5000, onAction: () => {
      for (const u of undos.reverse()) { const now = shopCtx(); if (now) shopUndoRemove(data, now.s, u); }
      save(); render(); announce(t('shop.restoredAll'));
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
    announce(`${SHOP_PERIOD_LABEL[now.s.period]}, ${t('common.days', { n: now.s.days.length })}`);
  },
  'shop-train': (e, el) => {
    const c = shopCtx();
    if (!c) return;
    const n = shopSetTrain(data, c.s, c.train + Number(el.dataset.d || 0));
    if (n === c.train) return;
    save(); haptic('light'); render();
    announce(t('shop.trainAnnounce', { train: t('shop.trainN', { n }), d: c.s.days.length }));
  },
  'shop-add': async () => {
    const c = shopCtx();
    if (!c) return;
    if (c.s.extra.length >= SHOP_EXTRA_MAX) { showToast(t('shop.extraFull', { n: SHOP_EXTRA_MAX }), { error: true }); return; }
    const name = await askText({ title: t('shop.addItem'), message: t('shop.addMsg'), placeholder: t('shop.addPh'), confirm: t('diet.add'), max: SHOP_NAME_MAX });
    if (!name) return;
    const now = shopCtx();
    if (!now || !shopAddExtra(data, now.s, name)) return;
    save(); haptic('light'); render();
    announce(t('diet.toastAdded', { what: name }));
  },
  'shop-restore': () => {
    const c = shopCtx();
    if (!c) return;
    const n = shopRestoreAll(data, c.s);
    if (!n) return;
    save(); haptic('light'); render();
    showToast(t('shop.restoredN', { n }));
  },
  'shop-uncheck': () => {
    const c = shopCtx();
    if (!c) return;
    const before = shopUncheckAll(data, c.s);
    save(); haptic('light'); render();
    showToast(t('shop.unchecked'), { action: t('diet.undo'), duration: 5000, onAction: () => { shopWrite(data, before); save(); render(); } });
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
  return shareTextFlow(text, { title: t('shop.title'), copied: t('shop.copied') });
}
