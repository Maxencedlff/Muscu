// ═══════════════════════════════════════════════════════════
//  Plans diète : liste et éditeur (Nutrition V1, docs/NUTRITION_V1.md)
//
//  - Programme › Plans diète (diet-plans) : mes plans et ceux reçus d'un coach, le plan suivi d'abord,
//    « Créer un plan ». Un coach y prépare aussi les plans de ses élèves (envoi depuis la fiche de l'élève).
//  - Un plan (diet-plan:ID) : suivre ce plan, total prévu, objectifs du jour (fixés par la personne ou son
//    coach ; une estimation est proposée sur demande, js/data/diet-estimate.js), repas et leurs aliments. Ajouter un aliment : recherche dans la base Ciqual
//    ou dans mes aliments perso, puis la quantité en grammes ; les macros se calculent seules.
//  - Plan reçu d'un coach : lecture seule (le coach le modifie et le renvoie) ; le remplacement d'un
//    aliment pour la journée reste possible dans Nutrition.
// ═══════════════════════════════════════════════════════════
'use strict';

const dietPlanOf = id => { const p = data.dietPlans?.[id]; return p && !p.archived ? p : null; };
const dietMealOf = (plan, mealId) => plan?.meals.find(m => m.id === mealId) || null;
// Plan perso (ni reçu d'un coach, ni préparé par un coach) : ses repas sont des « repas types » facultatifs, ce que la
// personne mange d'habitude, pour le copier vite dans sa journée ; l'essentiel est le journal du jour et les objectifs
// (retour de Maxence du 16/11 : « c'est pas parce que j'ai mangé un truc que demain c'est ce repas que j'ai prévu »).
// Un plan de coach garde ses repas prévus : c'est un menu à suivre
function dietPersonal(plan) { return !!plan && !plan.fromCoach && !coachRole().isCoach; }
function dietHasMealItems(plan) { return dietShownMeals(plan).some(m => m.items.length); }
// Choisir un autre repas (« Déplacer vers… ») : nom du repas choisi, ou null
async function dietPickMeal(plan, exceptId, title) {
  const others = dietShownMeals(plan).filter(m => m.id !== exceptId);
  if (!others.length) return null;
  return dialog({ type: 'sheet', title, actions: [...others.map(m => ({ label: dietMealNameShown(m), value: m.id })), { label: t('common.cancel'), style: 'cancel' }] });
}
function dietMealsNoun(plan) { return t(dietPersonal(plan) ? 'diet.nounMine' : 'diet.nounPlan'); }
// Plans dont la personne a demandé à composer des repas types (le temps de la session : tant qu'aucun aliment n'y est,
// l'écran du plan ne montre que les objectifs)
const dietComposing = new Set();

// Titre de la liste : « Plans de nutrition » pour tout le monde, coach compris (juges du 26/11 : « Mes diètes » côté coach,
// « Plans de nutrition » côté pratiquant, pour le même objet)
function dietPlansTitle() { return t('diet.plansTitle'); }
// Organisation des jours en deux mots (liste des plans, cellule Jours)
function dietDaysWord(plan) { return t(plan?.days?.mode === 'week' ? 'diet.modeWeek' : plan?.days?.mode === 'session' ? 'diet.modeSession' : 'diet.modeOne'); }
function renderDietPlans() {
  const ids = dietPlanIds(data);
  const row = id => {
    const p = data.dietPlans[id], mac = dietPlanMacros(p), on = data.dietActive === id, name = dietPlanNameShown(p);
    const sub = [p.days ? dietDaysWord(p) : t('diet.meals', { n: dietShownMeals(p).length }), `${dietN(mac.kcal)} kcal${p.days ? t('diet.firstDayTag') : ''}`, p.fromCoach ? t('diet.fromCoach', { who: p.fromCoach.name || coachWord('ton', coachFormOf(p.fromCoach.coachId)) }) : ''].filter(Boolean).join(' · ');
    return `<button class="cell cell--nav" data-action="diet-open-plan" data-id="${esc(id)}" aria-label="${esc(name)}, ${esc(sub)}${on ? t('diet.onSp') : ''}">
        <span class="cell__body"><span class="cell__title">${esc(name)}</span><span class="cell__sub num">${esc(sub)}</span></span>
        ${on ? `<span class="cell__value diet-on">${t('diet.on')}</span>` : ''}
        ${icon('chevron.right', 16)}
      </button>`;
  };
  const isCoach = coachRole().isCoach;
  return `
    <div class="view view--grouped diet-plans-view">
      ${navBar({ title: dietPlansTitle() })}
      <div class="scr">
        <div class="group">
          ${ids.map(row).join('')}
          <button class="cell cell--action" data-action="diet-new-plan">${icon('plus', 20)}<span>${t('diet.createPlan')}</span></button>
        </div>
        ${dietSettingsCellHtml()}
        <div class="group-foot">${isCoach ? t('diet.plansFootCoach') : ''}${t('diet.plansFoot')}</div>
      </div>
    </div>`;
}

function dietTargetsText(plan) {
  const tg = plan.targets;
  if (!tg) return t('diet.perPlan');
  return [tg.kcal ? `${dietN(tg.kcal)} kcal` : '', ...DIET_MACROS.map(m => (tg[m.k] ? `${m.short}\u00a0${tg[m.k]}` : '')),
    tg.water ? `${t('water.title')} ${waterGoalText({ l: tg.water, min: tg.waterMin || null })}` : '', dietSaltTargetText(tg)].filter(Boolean).join(' · ');
}
// Objectifs en toutes lettres, unités au choix : « 2 000 kilocalories, 150 grammes de protéines » (VoiceOver) ou
// « 2 000 kcal, 150 g de protéines » (confirmation d'envoi au coach, où « P 150 » ne se comprenait pas à côté de
// « 34 g de protéines de moins », panel t6)
function dietTargetsWords(plan, kcal, g) {
  const tg = plan.targets;
  if (!tg) return t('diet.perPlan');
  return [tg.kcal ? `${dietN(tg.kcal)}${kcal}` : '', ...DIET_MACROS.map(m => (tg[m.k] ? t('diet.macroOf', { v: `${tg[m.k]}${g}`, label: m.label.toLowerCase() }) : '')),
    tg.water ? t('diet.waterOf', { v: tg.waterMin ? t('diet.fromTo', { min: fmtNum(tg.waterMin, 2), max: fmtNum(tg.water, 2) }) : fmtNum(tg.water, 2), unit: kcal === ' kcal' ? 'L' : t('shop.litres') }) : '',
    dietSaltTargetText(tg, kcal === ' kcal' ? 'g' : t('shop.grams'))].filter(Boolean).join(', ');
}
// « Sel 3 à 5 g », « Sel 5 g au plus »
function dietSaltTargetText(tg, unit = 'g') {
  const g = dietSaltGoal({ targets: tg });
  return g ? t('diet.salt', { v: dietSaltGoalText(g).replace('\u00a0g', `\u00a0${unit}`) }) : '';
}
function dietTargetsSpoken(plan) { return dietTargetsWords(plan, ' kilocalories', ` ${t('shop.grams')}`); }
function dietTargetsHtml(plan) { return dietSrPair(esc(dietTargetsText(plan)), esc(dietTargetsSpoken(plan))); }
// Ligne « Objectifs du jour » de l'éditeur : dit aussi ce qui n'est pas fixé (« P 144 » seul laissait croire que les
// calories ne se réglaient pas, retour du 16/11)
function dietTargetsCellHtml(plan) {
  const tg = plan.targets;
  // Sans objectif : le repère est le total des repas (types ou prévus) ; sans aucun aliment, il n'y a pas de repère
  if (!tg) return esc(t(!dietHasMealItems(plan) ? 'diet.none' : dietPersonal(plan) ? 'diet.noneMine' : 'diet.nonePlan'));
  if (tg.kcal) return dietTargetsHtml(plan);
  return dietSrPair(esc(t('diet.noKcalGoal', { v: dietTargetsText(plan) })), esc(t('diet.noKcalGoalSp', { v: dietTargetsSpoken(plan) })));
}

function dietPlanItemCell(plan, meal, it, ro) {
  const m = dietItemMacros(it);
  const inner = `${dietFoodIconHtml(it)}<span class="cell__body"><span class="cell__title">${esc(foodName(it.name))}</span>
      <span class="cell__sub num">${dietSrPair(`${esc(dietQtyText(it))} · ${dietN(m.kcal)} kcal${it.ecalc ? t('diet.calcTag') : ''} · ${dietMacroAbbr(m)}`,
        `${esc(dietQtySpoken(it))}, ${dietN(m.kcal)} kilocalories${it.ecalc ? t('diet.calcSp') : ''}, ${dietMacroGramsSpoken(m)}`)}</span></span>`;
  return ro ? `<div class="cell">${inner}</div>`
    : `<button class="cell cell--nav" data-action="diet-item-menu" data-swipe-del="diet-plan-item-del" data-meal="${esc(meal.id)}" data-item="${esc(it.id)}">${inner}${icon('chevron.right', 16)}</button>`;
}

function renderDietPlan(id, dayParam) {
  const root = dietPlanOf(id);
  // Grand titre : le nom du plan entier, même long (iPhone SE) ; la barre compacte, qui le coupe, vient au défilement
  if (!root) return `<div class="view view--grouped diet-plan-view">${navBar({ title: t('diet.planTitle') })}<div class="scr"><div class="empty-note">${t('diet.planGone')}</div></div></div>`;
  // Plan à plusieurs jours : la vue des jours (dietWeekHtml), puis un écran par jour (diet-plan:ID:I)
  const di = dietRouteDayIndex(root, dayParam);
  if (root.days && di === null) return renderDietWeek(id, root);
  const plan = di ? dietDayView(root, di) : root, dayScreen = di !== null;
  const ro = !!plan.fromCoach, on = data.dietActive === id, total = dietPlanMacros(plan);
  const personal = dietPersonal(plan), filled = dietHasMealItems(plan);
  const showMeals = !personal || filled || dietComposing.has(id), gap = dietTargetGap(plan, dietMealsNoun(plan), ro && root.fromCoach ? 0.05 : 0.1);
  const right = ro || dayScreen ? '' : `<button class="navbar__text" data-action="diet-rename" data-id="${esc(id)}">${t('diet.rename')}</button>`;
  const meals = dietShownMeals(plan).map(meal => `
        <div class="group-title group-title--row diet-meal-title">
          <span>${esc(dietMealNameShown(meal))}</span>
          ${ro ? '' : `<button class="group-title__btn diet-meal-edit" data-action="diet-meal-menu" data-meal="${esc(meal.id)}" aria-label="${t('diet.editMealAria', { name: esc(dietMealNameShown(meal)) })}">${t('common.edit')}</button>`}
        </div>
        <div class="group">
          ${meal.items.map(it => dietPlanItemCell(plan, meal, it, ro)).join('')}
          ${ro ? (meal.items.length ? '' : `<div class="cell"><span class="cell__sub">${t('diet.noFood')}</span></div>`)
            : `<button class="cell cell--action" data-action="diet-add-food" data-meal="${esc(meal.id)}">${icon('plus', 20)}<span>${t('diet.addFood')}</span></button>`}
        </div>
        ${meal.items.length ? `<div class="group-foot num">${meal.note ? `${esc(meal.note)} · ` : ''}${dietSrPair(dietMacroLine(dietMealMacros(meal)), dietMacroSpoken(dietMealMacros(meal)))}</div>`
          : meal.note ? `<div class="group-foot">${esc(meal.note)}</div>` : ''}`).join('');   /* repas vide : pas de ligne de zéros (panel Apple vague 4) */
  return `
    <div class="view view--grouped diet-plan-view">
      ${navBar({ title: esc(dayScreen ? dietDayName(root, di) : dietPlanNameShown(plan)), right, large: true })}
      <div class="scr${dayScreen ? ' diet-dayswipe' : ''}"${dayScreen ? ` data-plan="${esc(id)}" data-dayi="${di}"` : ''}>
        ${dayScreen ? dietDayHeadHtml(id, root, di, ro) : `<div class="group">
          ${on ? `<div class="cell"><span class="cell__body"><span class="cell__title">${t('diet.current')}</span><span class="cell__sub">${t('diet.currentSub')}</span></span><span class="diet-on-mark" aria-hidden="true">${icon('checkmark', 18)}</span></div>`
            : `<button class="cell cell--action" data-action="diet-follow" data-id="${esc(id)}">${icon('checkmark', 20)}<span>${t('diet.follow')}</span></button>`}
        </div>
        <div class="group-foot diet-plan-lead">${t(personal ? 'diet.leadMine' : 'diet.leadPlan')}</div>
        ${dietPlanInfoHtml(id, root, ro)}`}
        <div class="group-title">${t(dayScreen ? 'diet.goals' : 'diet.perDay')}</div>
        ${dietMacroLegendHtml()}
        <div class="group">
          ${personal && !filled ? '' : `<div class="cell"><span class="cell__body"><span class="cell__title">${t(personal ? 'diet.totalMine' : 'diet.totalPlan')}</span><span class="cell__sub num">${dietSrPair(DIET_MACROS.map(x => `${x.label}\u00a0${dietN(total[x.k])}\u00a0g`).join(' · '), dietMacroGramsSpoken(total))}</span></span><span class="cell__value num">${dietN(total.kcal)} kcal</span></div>`}
          ${ro ? `<div class="cell"><span class="cell__body"><span class="cell__title">${t('diet.dailyGoals')}</span><span class="cell__sub num">${dietTargetsHtml(plan)}</span></span></div>`
            : `<button class="cell cell--nav" data-action="diet-targets" data-id="${esc(id)}"${dayScreen ? ` data-dayi="${di}"` : ''}><span class="cell__body"><span class="cell__title">${t('diet.dailyGoals')}</span><span class="cell__sub num">${dietTargetsCellHtml(plan)}</span></span>${icon('chevron.right', 16)}</button>`}
        </div>
        ${gap ? `<p class="diet-gap" role="note">${icon('info.circle', 14)}<span>${esc(gap)}${ro && root.fromCoach ? t('diet.gapCoach') : ''}</span></p>` : ''}
        <div class="group-foot">${ro ? t('diet.footCoach', { who: esc(plan.fromCoach.name || coachWord('ton', coachFormOf(plan.fromCoach.coachId))), e: coachWord('e', coachFormOf(plan.fromCoach.coachId)) })
          : personal ? `${plan.targets ? '' : t('diet.footMineSet')}${t('diet.footMineLog')}`
            : t('diet.footPlan')}</div>
        ${dietLowKcal(plan) ? dietLowNoteHtml(!!plan.targets?.kcal) : ''}
        ${personal ? (showMeals ? `<div class="group-title diet-types-title">${t('diet.typesTitle')}</div>
        <div class="group-foot diet-types-foot">${t('diet.typesFoot')}</div>`
          : `<div class="group group--gap"><button class="cell cell--action" data-action="diet-compose" data-id="${esc(id)}">${icon('plus', 20)}<span>${t('diet.typesAdd')}</span></button></div>
        <div class="group-foot">${t('diet.typesAddFoot')}</div>`) : ''}
        ${showMeals ? meals : ''}
        ${personal && filled ? `<div class="group group--gap"><button class="cell cell--action" data-action="diet-clear-meals" data-id="${esc(id)}">${icon('trash', 20)}<span>${t('diet.typesClear')}</span></button></div>` : ''}
        ${!ro && personal ? dietHiddenMealsHtml(plan) : ''}
        ${ro || !showMeals || plan.meals.length >= DIET_MEAL_MAX ? '' : `<div class="group group--gap"><button class="cell cell--action" data-action="diet-add-meal" data-id="${esc(id)}">${icon('plus', 20)}<span>${t('diet.addMeal')}</span></button></div>`}
        ${dayScreen ? dietDayFootHtml(id, root, di, ro) : dietPlanActsHtml(id, root, ro)}
        ${dietSourceFoot()}
      </div>
    </div>`;
}
// Repas masqués (repas de base d'un plan perso) : en pied de liste, un toucher les réaffiche à leur place
function dietHiddenMealsHtml(plan) {
  const hidden = plan.meals.filter(m => m.hidden);
  if (!hidden.length) return '';
  return `<div class="group-title">${t('diet.hiddenTitle')}</div>
        <div class="group">${hidden.map(m => `<button class="cell cell--action" data-action="diet-meal-show" data-meal="${esc(m.id)}">${icon('eye', 20)}<span>${t('diet.showMeal', { name: esc(dietMealNameShown(m)) })}</span></button>`).join('')}</div>
        <div class="group-foot">${t('diet.hiddenFoot')}</div>`;
}
SCREENS.set('diet-plans', { render: () => renderDietPlans(), enter: () => { dietMaybeAskConsent(); } });
SCREENS.set('diet-plan', { render: (id, day) => renderDietPlan(id, day), enter: () => { loadFoods(); } });

// Plan affiché par l'éditeur (route diet-plan:ID ou diet-plan:ID:JOUR), modifiable seulement s'il est à moi.
// plan : le jour affiché (ses repas et objectifs ; le plan lui-même pour le jour 1), root : le plan, day : son index
function dietEditedPlan() {
  const [name, id, dp] = [routeName(currentRoute()), ...routeParams(currentRoute())];
  const root = name === 'diet-plan' ? dietPlanOf(id) : null;
  if (!root || root.fromCoach) return null;
  const day = dietRouteDayIndex(root, dp) ?? 0;
  return { id, root, day, plan: dietDayObj(root, day) };
}
// Jour du plan relu après un geste (Annuler) : celui de ed
const dietEdDay = ed => dietDayObj(dietPlanOf(ed.id), ed.day);
function dietSaved() { const e = dietEditedPlan(); if (e) dietTouch(e.root); save(); render(); }
// Index du jour d'une route (null : la vue des jours, ou un plan d'un seul jour)
function dietRouteDayIndex(plan, dp) {
  if (!plan?.days || dp == null || dp === '') return null;
  const i = Number(dp);
  return Number.isInteger(i) && i >= 0 && i < dietPlanDays(plan).length ? i : null;
}
// Le plan vu comme un seul jour (rendu, feuille des objectifs) : ses champs, avec les repas et objectifs du jour i
function dietDayView(plan, i) {
  if (!i) return plan;
  const o = dietDayObj(plan, i), v = { ...plan, meals: o.meals };
  if (o.targets) v.targets = o.targets; else delete v.targets;
  return v;
}

// ── Feuille de recherche d'un aliment ───────────────────────

// « Créer « whey » » en tête des résultats quand rien ne correspond pile à ce qui est tapé (vague 4) : le nom est
// prérempli dans la feuille de création. Le bouton « Créer un aliment » du bas reste, vide
function dietFoodCreateHtml(q) {
  const cut = dietCutName(q);
  return cut ? `<button class="diet-cand diet-cand--create" data-pick="create">${icon('plus', 18)}<span class="diet-cand__body"><span class="diet-cand__name">${t('diet.createQ', { q: esc(cut) })}</span>
      <span class="diet-cand__sub">${t('diet.labelValues')}</span></span></button>` : '';
}
// Ligne d'un résultat : étiquette « cru » ou « cuit » quand le nom Ciqual le dit, puis les valeurs pour 100 g
function dietFoodRowHtml(x, i) {
  const tag = foodCookTag(x.food);
  return `
        <button class="diet-cand" data-pick="${i}">
          ${dietFoodIconHtml(x.food)}
          <span class="diet-cand__body"><span class="diet-cand__name">${esc(foodName(foodNameBesideTag(x.food.name, tag)))}</span>
            ${x.food.of ? `<span class="diet-cand__of">${t('diet.ciqualOf', { name: esc(foodName(x.food.of)) })}</span>` : ''}
            <span class="diet-cand__sub num">${tag ? `<span class="diet-tag" aria-hidden="true">${foodCookTagText(tag)}</span>` : ''}${x.own ? t('diet.mineTag') : ''}${dietSrPair(`100 g · ${x.food.per.k} kcal${x.food.ecalc ? t('diet.calcTag') : ''} · ${dietMacroAbbr(x.food.per, { fmt: fmtNum })}`,
              t('diet.per100Sp', { k: String(x.food.per.k), calc: x.food.ecalc ? t('diet.calcSp') : '', m: dietMacroWords(x.food.per, fmtNum).replace(/ g /g, ` ${t('shop.grams')} `) }))}</span></span>
        </button>`;
}
function dietFoodResultsHtml(q, res = searchFoods(q, { own: data.dietFoods || [] })) {
  if (!foodDb && !(data.dietFoods || []).length) return `${dietFoodCreateHtml(q)}<p class="diet-pick__note">${t('diet.dbDown')}</p>`;
  if (!q.trim()) return `${dietRecentHtml()}<p class="diet-pick__note">${t('diet.searchHint')}${foodDb ? t('diet.searchCount', { n: dietN(foodDb.byCode.size) }) : ''}</p>`;
  const create = foodSearchExact(q, res) ? '' : dietFoodCreateHtml(q);
  if (!res.length) return `${create}<p class="diet-pick__note">${t('diet.noResult', { q: esc(q) })}</p>`;
  return `${create}${dietMacroLegendHtml('diet-legend--list')}${res.map(dietFoodRowHtml).join('')}`;
}
// Derniers aliments choisis (saisie rapide) : en tête de la feuille tant que rien n'est tapé, avec la dernière quantité
function dietRecentFoodOf(it) {
  return { code: it.food || null, name: it.name, fam: it.fam, per: it.per, src: it.src, ...(it.ecalc ? { ecalc: true } : {}), ...(it.of ? { of: it.of } : {}) };
}
function dietRecentHtml() {
  const list = cleanDietRecent(data.dietRecentFoods).slice(0, 5);
  if (!list.length) return '';
  return `<p class="diet-pick__head">${t('diet.recent')}</p>${list.map((it, i) => `
        <button class="diet-cand" data-pick="r${i}">
          ${dietFoodIconHtml(it)}
          <span class="diet-cand__body"><span class="diet-cand__name">${esc(foodName(it.name))}</span>
            <span class="diet-cand__sub num">${esc(t('diet.lastTime', { v: dietQtyText(it) }))}</span></span>
        </button>`).join('')}`;
}
// Renvoie l'aliment choisi ({ food } de searchFoods), 'new' (créer un aliment), { create: nom } (créer, nom tapé),
// 'scan' (code-barres) ou null
async function dietPickFood() {
  await loadFoods();
  let results = [], query = '';
  // Recherche d'abord (la table Ciqual suffit, retour des coachs du 18/11 : « il faut scanner chaque aliment ? ») ; le
  // scan ensuite, pour un produit de marque
  const body = `
    <div class="diet-pick">
      <div class="social-search diet-pick__search"><span class="social-search__icon" aria-hidden="true">${icon('magnifyingglass', 17)}</span>
        <input type="search" id="dietFoodSearch" maxlength="${SEARCH_MAX}" class="search social-search__input" placeholder="${t('diet.search')}" autocomplete="off" enterkeyhint="search" aria-label="${t('diet.searchAria')}"></div>
      ${foodScanButtonHtml()}
      <div class="diet-pick__list" id="dietFoodList">${dietFoodResultsHtml('')}</div>
      <p class="sr-text" id="dietFoodCount" aria-live="polite"></p>
      <button class="diet-cand diet-cand--new" data-pick="new">${icon('plus', 18)}<span class="diet-cand__name">${t('diet.createFood')}</span></button>
    </div>`;
  const p = sheet({ title: t('diet.addFood'), cancel: t('common.cancel'), confirm: '', body, focus: '#dietFoodSearch' });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  root?.addEventListener('input', ev => {
    if (ev.target.id !== 'dietFoodSearch') return;
    query = ev.target.value;
    results = searchFoods(query, { own: data.dietFoods || [] });
    $('#dietFoodList', root).innerHTML = dietFoodResultsHtml(query, results);
    // VoiceOver : nombre de résultats dit à chaque frappe (la liste changeait sans rien annoncer, panel vague 4)
    clearTimeout(root._countT);
    root._countT = setTimeout(() => {
      const c = $('#dietFoodCount', root);
      if (c) c.textContent = !query.trim() ? '' : results.length ? t('diet.results', { n: results.length }) : t('diet.noResults');
    }, 500);
  });
  root?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-pick]');
    if (!b) return;
    const k = b.dataset.pick;
    if (/^r\d$/.test(k)) {
      const it = cleanDietRecent(data.dietRecentFoods)[Number(k.slice(1))];
      root._close(it ? { food: dietRecentFoodOf(it), recent: it, query: '' } : null);
      return;
    }
    const hit = results[Number(k)];
    root._close(k === 'new' || k === 'scan' ? k : k === 'create' ? { create: dietCutName(query) } : hit ? { ...hit, query } : null);
  });
  return p;
}

// Choix d'un aliment (recherche, code-barres ou création) puis de sa quantité : { food, g, por } ou null (por : unité choisie).
// Sert au plan ; réutilisable partout où l'on ajoute un aliment
async function dietChooseFood() {
  const r = await dietChooseFood0();
  if (r?.food) dietNoteRecent(data, foodToItem(r.food, r.g, r.por));
  return r;
}
async function dietChooseFood0() {
  const pick = await dietPickFood();
  if (pick === 'scan') return foodScanFlow();
  // Nom tapé repris avec une majuscule (« whey » → « Whey »), comme le clavier le ferait
  const typed = pick?.create, chosen = pick === 'new' ? await dietNewFood() : typed !== undefined ? await dietNewFood(typed.charAt(0).toUpperCase() + typed.slice(1)) : pick;
  if (!chosen?.food) return null;
  // Rappel cru / cuit : la feuille de quantité peut rendre l'autre version (q.food). Pas quand la recherche disait déjà
  // « cuit » ou « cru » : la version est choisie exprès (panel vague 4, « riz blanc cuit » puis « Pesé cru ? »)
  // Récent : la dernière quantité proposée d'office
  const q = await dietAskQty(chosen.food, chosen.recent || null, { twin: !chosen.recent && !foodQuerySaysCook(chosen.query) });
  return q && { food: q.food || chosen.food, g: q.g, por: q.por };
}

// Aliment perso : nom et valeurs pour 100 g (étiquette du paquet) ; gardé dans mes aliments.
// code : code-barres introuvable sur Open Food Facts, gardé pour retrouver l'aliment au prochain scan
async function dietNewFood(name = '', { code = null } = {}) {
  const field = (id, label, unit, max) => `
      <label class="diet-field"><span class="diet-field__label">${label}</span>
        <input id="${id}" class="diet-field__input num" type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${t('diet.fieldAria', { label, max: String(max) })}">
        <span class="diet-field__unit">${unit}</span></label>`;
  const codeHint = code ? '<p class="diet-form__hint num">' + t('diet.barcode') + dietSrPair(barcodeShown(code), barcodeSpoken(code)) + t('diet.barcodeNext') + '</p>' : '';
  const body = `
    <div class="diet-form">
      <label class="diet-field diet-field--name"><span class="diet-field__label">${t('diet.name')}</span>
        <input id="dietFoodName" class="diet-field__input" type="text" maxlength="${DIET_FOOD_NAME_MAX}" autocomplete="off" autocapitalize="sentences" value="${esc(name)}" placeholder="${esc(t('diet.foodNamePh'))}"></label>
      ${codeHint}
      <p class="diet-form__hint">${t('diet.newFoodHint')}</p>
      <div class="diet-fields">${field('dietFoodK', t('diet.energy'), 'kcal', 900)}${field('dietFoodP', DIET_T_ROWS[1][1], 'g', 100)}${field('dietFoodC', DIET_T_ROWS[2][1], 'g', 100)}${field('dietFoodF', DIET_T_ROWS[3][1], 'g', 100)}</div>
      <label class="diet-field"><span class="diet-field__label">${t('diet.portion')}</span>
        <input id="dietFoodPortion" class="diet-field__input num" type="text" inputmode="decimal" autocomplete="off" placeholder="${t('diet.optional')}" aria-label="${esc(t('diet.portionAria'))}">
        <span class="diet-field__unit">g</span></label>
      <p class="diet-form__hint">${t('diet.portionHint')}</p>
      <label class="diet-field"><span class="diet-field__label">${t('diet.family')}</span>
        <select id="dietFoodFam" class="diet-field__input diet-field__select" aria-label="${t('diet.familyAria')}">
          <option value="">${t('diet.familyAuto')}</option>
          ${DIET_FAMS.filter(f => f !== 'a').map(f => `<option value="${f}">${esc(FOOD_FAM_LABEL[f])}</option>`).join('')}
        </select></label>
      <p class="diet-form__hint">${t('diet.familyHint')}</p>
      <p class="diet-form__hint">${t('diet.energyHint')}</p>
      <p class="diet-form__err" id="dietFoodErr" role="alert"></p>
    </div>`;
  return sheet({ title: t('diet.newFood'), confirm: t('common.ok'), body, focus: '#dietFoodName', onConfirm: panel => {
    const v = id => $(id, panel).value;
    // Règles de l'aliment perso : js/data/nutrition.js (dietFoodFromForm), partagées avec l'appli web du coach
    const r = dietFoodFromForm({ name: v('#dietFoodName'), k: v('#dietFoodK'), p: v('#dietFoodP'), c: v('#dietFoodC'), f: v('#dietFoodF'),
      portion: v('#dietFoodPortion'), fam: $('#dietFoodFam', panel)?.value }, { code });
    // Sans nom (invisibles seuls compris) : le champ Nom revient à l'écran, entouré de rouge, « Entre un nom » dessous
    if (r.field === 'name') { flagInvalid($('#dietFoodName', panel), r.err); return false; }
    // Message au bas d'une longue feuille : amené à l'écran (sur iPhone SE il restait sous le pli)
    if (r.err) { const e = $('#dietFoodErr', panel); e.textContent = r.err; e.scrollIntoView({ block: 'nearest' }); return false; }
    return { made: r.food };
  } }).then(r => (r?.made ? dietKeepFood(r.made) : null));
}
// Garde un aliment créé dans Mes aliments. Plein (200) : jamais le plus ancien retiré en silence (vague 4) ; la
// personne choisit : l'ajouter quand même sans le garder, ou faire de la place dans Mes aliments
async function dietKeepFood(food) {
  if (dietFoodsFull(data.dietFoods, food)) {
    const v = await dialog({ title: t('diet.foodsFullTitle'), message: t('diet.foodsFullMsg', { n: String(DIET_FOODS_MAX) }),
      actions: [{ label: t('diet.addOnce'), value: 'once', style: 'preferred' }, { label: t('diet.manageFoods'), value: 'manage' }, { label: t('common.cancel'), style: 'cancel' }] });
    if (v === 'manage') dietOpenFoods();
    return v === 'once' ? { food: dietOwnPick(food) } : null;
  }
  dietKeepOwnFood(data, food);
  return { food: dietOwnPick(food) };
}

async function dietAskGrams(food, value = 100) {
  const base = t('diet.gramsMsg', { k: String(food.per.k) });
  const p = askNumber({ title: elideName(foodName(food.name)), message: base,   // macros déjà dans la liste : l'alerte reste courte en texte agrandi
    value: String(value), unit: 'g', min: 1, max: DIET_G_MAX, decimal: true });   // « 12,5 » g : arrondi par dietAskQty
  // Calories de la quantité tapée, à chaque chiffre (panel nutri-final t1 : « je dois calculer de tête ») ; sans
  // abréviation de macros (lues lettre par lettre, panel du 07/11)
  const inp = document.querySelector('.ios-dialog .ios-dialog__input'), msg = document.querySelector('.ios-dialog .ios-dialog__msg');
  if (inp && msg) {
    const paint = () => {
      const g = num(inp.value, 1, DIET_G_MAX);
      msg.textContent = g && g !== 100 ? `${base} ${t('diet.gramsFor', { g: fmtNum(g), k: fmtNum(Math.round(food.per.k * g / 100)) })}` : base;
    };
    inp.addEventListener('input', paint);
    paint();
  }
  return p;
}

// ── Objectifs du jour ───────────────────────────────────────

// Feuille en trois temps, dans la même feuille (pas de feuille sur une feuille) :
//  - saisie (edit) : Calories, Protéines, Glucides, Lipides ; un champ vide = pas d'objectif (« Aucun »), le total
//    des repas prévus est écrit à part (en gris dans le champ, il passait pour une valeur fixée : retour de
//    Maxence du 16/11, « je peux pas modifier les kcal ? ») ; protéines en g ou en g/kg (poids des Réglages) ;
//  - questions (ask) : « Me proposer des objectifs », 6 réponses, poids (Réglages) et sexe (niveau de force) pré-remplis ;
//  - proposition (result) : valeurs, explication en une ligne, « Utiliser ces objectifs » ou « Ajuster ».
// Un coach prépare les plans de ses élèves : ni g/kg ni poids pré-rempli (ce serait son poids, pas le leur).
// Rend { targets } (null = aucun objectif) ou null si annulée
const DIET_T_ROWS = [['kcal', t('diet.kcalLabel'), 'kcal'], ['p', t('diet.protLabel'), 'g'], ['c', t('diet.carbLabel'), 'g'], ['f', t('diet.fatLabel'), 'g']];

function dietTargetsEditHtml(tg, total, kg, plan, auto) {
  const row = (k, label, unit) => {
    const dot = k === 'kcal' ? '' : `<i class="diet-dot diet-dot--${k}" aria-hidden="true"></i>`;
    const unitHtml = k === 'p' && kg
      // Choix de l'unité : un vrai bouton (fond gris, flèches haut et bas comme un menu iOS). Avant le 26/11, un « g » orange
      // seul que personne ne prenait pour un bouton (retours de Gérard et des juges)
      ? `<button type="button" class="diet-field__unitbtn" data-tunit aria-label="${t('diet.unitG')}"><span class="diet-field__unittxt">g</span>${icon('chevron.up.chevron.down', 12)}</button>`
      : `<span class="diet-field__unit" aria-hidden="true">${unit}</span>`;
    // Champ et unité ensemble : au grand texte ils passent sous le nom d'un bloc, jamais l'unité seule à la ligne
    // Champ vide : un tiret (« Aucun g » ne voulait rien dire, « Pas d'objectif » était coupé au grand texte) ; VoiceOver dit
    // « vide pour aucun objectif », et la note sous les champs le dit à l'écran
    return `<label class="diet-field"><span class="diet-field__label">${dot}${label}</span>
        <span class="diet-field__val"><input id="dietT_${k}" class="diet-field__input num" type="text" inputmode="${k === 'p' ? 'decimal' : 'numeric'}" autocomplete="off"
          value="${tg[k] == null ? '' : k === 'kcal' ? fmtNum(tg[k]) : tg[k]}" placeholder="—" aria-label="${t('diet.targetAria', { label, unit: t(k === 'kcal' ? 'diet.inKcal' : 'diet.inGrams') })}">
        ${unitHtml}</span></label>`;
  };
  const word = t(dietPersonal(plan) ? 'diet.wordMine' : 'diet.wordPlan');
  // Macros en toutes lettres (« P 116 g · G 164 g » : des lettres seules, une troisième notation relevée le 26/11)
  const planned = t('diet.plannedLine', { word, kcal: dietN(total.kcal), m: dietMacroWords(total) });
  const plannedSpoken = t('diet.plannedSp', { word, kcal: dietN(total.kcal), m: dietMacroGramsSpoken(total) });
  // Sans repas types, pas de « Repas types : 0 kcal » : seulement ce que veut dire un champ vide
  const hint = dietHasMealItems(plan) ? t('diet.hintTotal', { pair: dietSrPair(esc(planned), esc(plannedSpoken)) }) : t('diet.hintEmpty');
  // Carte « Proposition » en tête (auto : pas pour un coach) ; sinon le lien « Me proposer des objectifs » d'avant
  const card = auto ? `<section class="diet-tg__card" id="dietTCard" aria-label="${esc(t('diet.cardAria'))}"></section>` : '';
  const propose = auto ? '' : `<button type="button" class="diet-tg__link" data-tpropose>${t('diet.propose')}</button>`;
  // Eau (docs/EAU.md) : seulement dans un plan préparé par un coach ; la personne règle la sienne sur la carte Eau
  // Fourchette (18/11, « entre 3 et 5 L ») : deux champs, « de » et « à » ; un seul rempli : un objectif simple
  const range = (k, label, unit, lo, hi, digits, what) => `<div class="diet-field diet-field--range"><span class="diet-field__label">${label}</span>
        <input id="dietT_${k}Min" class="diet-field__input diet-field__input--lo num" type="text" inputmode="decimal" autocomplete="off"
          value="${lo == null ? '' : fmtNum(lo, digits)}" placeholder="min" aria-label="${t('diet.rangeMinAria', { what, unit: t(unit === 'L' ? 'shop.litres' : 'shop.grams') })}">
        <span class="diet-field__to" aria-hidden="true">${t('diet.to')}</span>
        <input id="dietT_${k}Max" class="diet-field__input num" type="text" inputmode="decimal" autocomplete="off"
          value="${hi == null ? '' : fmtNum(hi, digits)}" placeholder="max" aria-label="${t('diet.rangeMaxAria', { what, unit: t(unit === 'L' ? 'shop.litres' : 'shop.grams') })}">
        <span class="diet-field__unit" aria-hidden="true">${unit}</span></div>`;
  const water = dietPersonal(plan) ? '' : range('water', t('water.title'), 'L', tg.waterMin, tg.water, 2, t('diet.waterPerDay'));
  const salt = range('salt', t('diet.saltLabel'), 'g', tg.saltMin, tg.saltMax, 1, t('diet.saltPerDay'));
  return `<div data-tstep="edit">
      ${card}
      <div class="diet-fields">${DIET_T_ROWS.map(r => row(...r)).join('')}${water}${salt}</div>
      <p class="diet-tg__pkg num" id="dietTPkg" aria-live="polite"></p>
      <p class="diet-form__hint num">${hint}</p>
      <p class="diet-form__hint diet-tg__saltnote" id="dietTSaltNote" aria-live="polite"></p>
      <p class="diet-form__err" id="dietTErr" role="alert"></p>
      <div class="diet-tg__links">
        ${propose}
        <button type="button" class="diet-tg__link" data-tclear>${t('diet.noGoal')}</button>
      </div>
    </div>`;
}

// Segment court (« Masse », « Maintien », « Sèche ») : « Prise de masse » passait sur deux lignes et serrait son segment
const DIET_SOURCES_TEXT = t('diet.sources');
const dietGoalShort = g => (g === DIET_EST_GOALS.gain ? t('diet.goalGainShort') : g.label);
// Sources de la proposition derrière un lien (des références savantes en plein milieu de la feuille, juges du 26/11)
function dietSourcesHtml(text) {
  return `<details class="diet-tg__src"><summary class="diet-tg__link">${t('diet.sourcesLink')}</summary><p class="diet-form__hint">${text}</p></details>`;
}
function dietTargetsAskHtml(pre) {
  // Gabarits sans gabarit imbriqué (le contrôle des tirets de tests/unit/nutrition.mjs lit les chaînes à plat)
  const segBtn = (name, cur) => ([v, l]) => '<button type="button" class="segmented__btn' + (v === cur ? ' segmented__btn--active' : '')
    + '" data-tseg="' + name + '" data-v="' + v + '" aria-pressed="' + (v === cur) + '">' + l + '</button>';
  const seg = (name, opts, cur, label) => `<div class="segmented seg-full diet-tg__seg" role="group" aria-label="${label}">
      ${opts.map(segBtn(name, cur)).join('')}</div>`;
  const options = Object.entries(DIET_EST_ACTIVITY).map(([k, a]) => '<option value="' + k + '"' + (k === pre.activity ? ' selected' : '') + '>' + a.label + '</option>').join('');
  // spoken : l'unité en toutes lettres (« années », « centimètres », « kilos »)
  const field = (id, label, unit, value, mode, spoken) => `<label class="diet-field"><span class="diet-field__label">${label}</span>
      <input id="${id}" class="diet-field__input num" type="text" inputmode="${mode}" autocomplete="off" value="${value ?? ''}" aria-label="${t('diet.askFieldAria', { label, unit: spoken })}">
      <span class="diet-field__unit" aria-hidden="true">${unit}</span></label>`;
  return `<div data-tstep="ask" hidden>
      <h3 class="diet-tg__title" tabindex="-1">${t(pre.auto ? 'diet.completeInfo' : 'diet.propose')}</h3>
      <p class="diet-tg__q">${t('diet.yourGoal')}</p>
      ${seg('goal', Object.entries(DIET_EST_GOALS).map(([k, g]) => [k, dietGoalShort(g)]), pre.goal, t('diet.yourGoal'))}
      <p class="diet-tg__q">${t('diet.yourActivity')}</p>
      <label class="diet-field">
        <select id="dietEAct" class="diet-field__input diet-field__select diet-tg__select" aria-label="${t('diet.yourActivity')}">
          ${options}
        </select>${icon('chevron.up.chevron.down', 14)}</label>
      <p class="diet-tg__q">${t('diet.you')}</p>
      ${seg('sex', [['male', t('diet.male')], ['female', t('diet.female')]], pre.sex, t('diet.sex'))}
      <div class="diet-fields">${field('dietEAge', t('diet.age'), t('diet.yearsShort'), pre.age ?? '', 'numeric', t('diet.years'))}${field('dietECm', t('diet.height'), 'cm', pre.cm ?? '', 'numeric', t('diet.centimeters'))}${field('dietEKg', t('diet.weight'), 'kg', pre.kg ? fmtNum(pre.kg, 1) : '', 'decimal', t('shop.kilos'))}</div>
      ${pre.auto ? `<p class="diet-form__hint">${t('diet.keptInSettings', { phone: thisPhone() })}</p>` : ''}
      <p class="diet-form__err" id="dietEErr" role="alert"></p>
      <div class="diet-tg__acts">
        <button type="button" class="btn btn--primary btn--full diet-tg__go" data-tcalc>${pre.auto ? t('common.save') : t('diet.calculate')}</button>
        <button type="button" class="diet-tg__link diet-tg__back" data-tback>${t('common.back')}</button>
      </div>
    </div>`;
}

function dietTargetsResultHtml() {
  return `<div data-tstep="result" hidden>
      <h3 class="diet-tg__title" tabindex="-1">${t('diet.suggestion')}</h3>
      <div class="diet-fields" id="dietEOut"></div>
      <p class="diet-tg__why num" id="dietEWhy"></p>
      <p class="diet-tg__why diet-tg__why--macros num" id="dietEWhyM"></p>
      <p class="diet-form__hint">${t('diet.estimateNote')}</p>
      ${dietSourcesHtml(DIET_SOURCES_TEXT)}
      <div class="diet-tg__acts">
        <button type="button" class="btn btn--primary btn--full diet-tg__go" data-tuse>${t('diet.useGoals')}</button>
        <button type="button" class="diet-tg__link diet-tg__back" data-tadjust>${t('diet.adjust')}</button>
      </div>
    </div>`;
}

async function dietTargetsSheet(plan) {
  const tg = plan.targets || {}, total = dietPlanMacros(plan), isCoach = coachRole().isCoach;
  const kg0 = isCoach ? null : currentBodyKg();
  const kg = kg0 && kg0 >= DIET_EST_BOUNDS.kg[0] && kg0 <= DIET_EST_BOUNDS.kg[1] ? kg0 : null;
  // Sexe : celui déclaré dans Réglages › Entraînement (niveau de force), jamais la silhouette (un choix d'affichage)
  // Proposition automatique (demande de Maxence du 16/11) : pas pour un coach, qui prépare les plans de ses élèves
  const auto = !isCoach;
  // Sexe : celui de Réglages › Entraînement ; « Ne pas préciser » là-bas : celui donné ici, gardé à part (dietEstSex)
  const autoState = () => dietAutoInputs({ sex: strengthSex() || data.dietEstSex, kg: currentBodyKg(), birthYear: data.birthYear, heightCm: data.heightCm,
    goal: data.dietEstGoal, activity: data.dietEstActivity });
  const a0 = autoState().inputs;
  const pre = auto ? { auto, goal: a0.goal, activity: a0.activity, sex: a0.sex, kg, age: a0.age, cm: a0.cm } : { goal: 'keep', activity: 'mid', sex: null, kg };
  const body = `<div class="diet-form diet-tg">${dietTargetsEditHtml(tg, total, kg, plan, auto)}${dietTargetsAskHtml(pre)}${dietTargetsResultHtml()}</div>`;
  // pExact : grammes exacts derrière le champ tant qu'il n'est pas retouché (144 g affichés « 1,9 g/kg » restent
  // 144 g, pas 142 : l'arrondi du ratio ne change jamais un objectif en silence)
  let perKg = !!kg && data.dietProteinPerKg === true, proposal = null, pExact = tg.p ?? null;
  const p = sheet({ title: t('diet.dailyGoals'), confirm: t('common.ok'), body, onConfirm: panel => {
    // Règles de saisie : js/data/nutrition.js (dietTargetsFromForm), partagées avec l'appli web du coach
    const val = q => { const x = $(q, panel); return x ? x.value : undefined; };
    const r = dietTargetsFromForm({ kcal: val('#dietT_kcal'), p: val('#dietT_p'), c: val('#dietT_c'), f: val('#dietT_f'),
      waterMin: val('#dietT_waterMin'), waterMax: val('#dietT_waterMax'), saltMin: val('#dietT_saltMin'), saltMax: val('#dietT_saltMax') }, { perKg, kg, pExact });
    if (r.err) {
      $('#dietTErr', panel).textContent = r.err;
      $(`#dietT_${r.field}`, panel)?.focus();
      return false;
    }
    if (kg) { if (perKg) data.dietProteinPerKg = true; else delete data.dietProteinPerKg; }
    return { targets: r.targets };
  } });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  if (!root) return p;
  const okBtn = $('.sheet__btn--confirm', root), pIn = $('#dietT_p', root), unitBtn = $('[data-tunit]', root);
  const show = next => {
    for (const el of root.querySelectorAll('[data-tstep]')) el.hidden = el.dataset.tstep !== next;
    okBtn.style.visibility = next === 'edit' ? '' : 'hidden';   // OK enregistre la saisie : seulement sur elle
    $(`[data-tstep="${next}"] ${next === 'edit' ? '#dietT_kcal' : '.diet-tg__title'}`, root)?.focus({ preventScroll: true });
    $('.sheet__body', root).scrollTop = 0;
  };
  // Protéines : unité, et l'autre écriture dessous (« = 142 g pour 74,5 kg », « 1,9 g/kg pour 74,5 kg »)
  const paintP = () => {
    if (!unitBtn) return;
    $('.diet-field__unittxt', unitBtn).textContent = perKg ? 'g/kg' : 'g';
    // Intitulé qui commence par le texte affiché (« g », « g/kg ») : Contrôle vocal et axe (label-content-name-mismatch)
    unitBtn.setAttribute('aria-label', t(perKg ? 'diet.unitGkg' : 'diet.unitG'));
    pIn.setAttribute('aria-label', t('diet.protAria', { unit: perKg ? t('diet.gPerKgWords') : t('shop.grams') }));
    const raw = pIn.value.trim(), kgTxt = `${fmtNum(kg, 1)} kg (${t('nav.rtSettings')})`;
    let line = '';
    if (raw && perKg) { const g = pExact ?? dietProteinGrams(raw, kg); line = g ? t('diet.protEq', { g: fmtNum(g), kg: kgTxt }) : ''; }
    else if (raw) { const r = dietProteinPerKg(num(raw, 1, DIET_TARGET_MAX.p), kg); line = r ? t('diet.protPerKg', { r: fmtNum(r, 1), kg: kgTxt }) : ''; }
    $('#dietTPkg', root).textContent = line;
  };
  if (unitBtn && perKg && tg.p) pIn.value = fmtNum(dietProteinPerKg(tg.p, kg), 1);
  paintP();
  // Carte « Proposition » : calculée à l'ouverture avec le poids du moment (un nouveau poids la met à jour), jamais
  // appliquée sans « Appliquer ». Il ne reste à choisir que l'objectif et l'activité, gardés pour la fois suivante
  let cardProp = null;
  const paintCard = () => {
    const box = $('#dietTCard', root);
    if (!box) return;
    const a = autoState();
    cardProp = a.missing.length || a.minor ? null : dietEstimate(a.inputs);
    const head = '<h3 class="diet-tg__title">' + t('diet.suggestion') + '</h3>';
    if (a.minor) { box.innerHTML = head + '<p class="diet-tg__cardtxt">' + t('diet.adultsOnly') + '</p>'; return; }
    if (a.missing.length) {
      box.innerHTML = head + '<p class="diet-tg__cardtxt">' + t('diet.missing', { list: esc(dietMissingText(a.missing)) }) + '</p>'
        + '<button type="button" class="diet-tg__link" data-tcomplete>' + t('diet.complete') + '</button>';
      return;
    }
    if (!cardProp) { box.innerHTML = head + '<p class="diet-tg__cardtxt">' + t('diet.noSuggestion') + '</p>'; return; }
    const segBtn = ([v, l]) => '<button type="button" class="segmented__btn' + (v === a.inputs.goal ? ' segmented__btn--active' : '') + '" data-tcgoal="' + v + '" aria-pressed="' + (v === a.inputs.goal) + '">' + l + '</button>';
    const options = Object.entries(DIET_EST_ACTIVITY).map(([k, x]) => '<option value="' + k + '"' + (k === a.inputs.activity ? ' selected' : '') + '>' + x.label + '</option>').join('');
    const line = fmtNum(cardProp.kcal) + '\u00a0kcal · ' + dietMacroAbbr(cardProp, { fmt: String });
    const spoken = t('diet.propSp', { k: fmtNum(cardProp.kcal), p: String(cardProp.p), c: String(cardProp.c), f: String(cardProp.f) });
    box.innerHTML = head
      + '<div class="segmented seg-full diet-tg__seg" role="group" aria-label="' + t('diet.yourGoal') + '">' + Object.entries(DIET_EST_GOALS).map(([k, g]) => [k, dietGoalShort(g)]).map(segBtn).join('') + '</div>'
      + '<label class="diet-field diet-tg__actfield"><select id="dietCAct" class="diet-field__input diet-field__select diet-tg__select" aria-label="' + t('diet.yourActivity') + '">' + options + '</select>' + icon('chevron.up.chevron.down', 14) + '</label>'
      + '<p class="diet-tg__prop num" id="dietCProp">' + dietSrPair(esc(line), esc(spoken)) + '</p>'
      + '<p class="diet-tg__why num">' + esc(cardProp.why) + '</p>'
      + '<p class="diet-tg__why diet-tg__why--macros num">' + esc(cardProp.whyMacros) + '</p>'
      + '<p class="diet-form__hint">' + t('diet.estimateShort') + '</p>' + dietSourcesHtml(DIET_SOURCES_TEXT)
      + '<div class="diet-tg__cardacts"><button type="button" class="btn btn--primary diet-tg__apply" data-tapply>' + t('diet.apply') + '</button>'
      + '<button type="button" class="diet-tg__link" data-tcadjust>' + t('diet.adjust') + '</button></div>';
  };
  paintCard();
  root.addEventListener('change', ev => {
    if (ev.target.id !== 'dietCAct') return;
    data.dietEstActivity = ev.target.value; save(); paintCard();
  });
  pIn.addEventListener('input', () => { pExact = null; paintP(); });
  // Sel au-dessus du repère de l'OMS : dit au coach, sans rien bloquer
  const paintSalt = () => {
    const v = ['#dietT_saltMax', '#dietT_saltMin'].map(q => num($(q, root)?.value || '', DIET_SALT_T[0], DIET_SALT_T[1])).find(x => x != null);
    const note = $('#dietTSaltNote', root);
    if (note) note.textContent = v != null && v > DIET_SALT_WHO ? t('diet.saltWho') : '';
  };
  root.addEventListener('input', ev => { if (/^dietT_salt/.test(ev.target.id || '')) paintSalt(); });
  paintSalt();
  const fill = v => { pExact = v?.p ?? null; for (const k of DIET_TARGET_KEYS) $(`#dietT_${k}`, root).value = v?.[k] != null ? (k === 'p' && perKg ? fmtNum(dietProteinPerKg(v.p, kg), 1) : k === 'kcal' ? fmtNum(v[k]) : String(v[k])) : ''; paintP(); };
  root.addEventListener('click', ev => {
    const el = ev.target.closest('[data-tunit], [data-tclear], [data-tpropose], [data-tback], [data-tcalc], [data-tuse], [data-tadjust], [data-tseg], [data-tcgoal], [data-tapply], [data-tcadjust], [data-tcomplete]');
    if (!el) return;
    if (el.matches('[data-tcgoal]')) {
      data.dietEstGoal = el.dataset.tcgoal; save(); haptic('light'); paintCard();
    } else if (el.matches('[data-tapply]') && cardProp) {
      root._close({ targets: cleanDietTargets({ kcal: cardProp.kcal, p: cardProp.p, c: cardProp.c, f: cardProp.f, water: tg.water, waterMin: tg.waterMin, saltMin: tg.saltMin, saltMax: tg.saltMax }) });
    } else if (el.matches('[data-tcadjust]') && cardProp) {
      fill(cardProp); haptic('light');
      $('#dietT_kcal', root)?.focus({ preventScroll: true });
    } else if (el.matches('[data-tcomplete]')) show('ask');
    else if (el.matches('[data-tunit]')) {
      // Conversion de la valeur en cours : 144 g ↔ 1,9 g/kg
      const raw = pIn.value.trim();
      const g = raw ? (pExact ?? (perKg ? dietProteinGrams(raw, kg) : num(raw, 1, DIET_TARGET_MAX.p))) : null;
      perKg = !perKg;
      if (g) { pIn.value = perKg ? fmtNum(dietProteinPerKg(g, kg), 1) : String(Math.round(g)); pExact = Math.round(g); }
      paintP(); haptic('light');
    } else if (el.matches('[data-tclear]')) {
      fill(null); for (const q of ['#dietT_waterMin', '#dietT_waterMax', '#dietT_saltMin', '#dietT_saltMax']) { const x = $(q, root); if (x) x.value = ''; }
      $('#dietTErr', root).textContent = ''; paintSalt(); haptic('light');
      showToast(t('diet.goalsCleared'));
    } else if (el.matches('[data-tpropose]')) show('ask');
    else if (el.matches('[data-tback], [data-tadjust]')) {
      if (el.matches('[data-tadjust]') && proposal) fill(proposal);
      show('edit');
    } else if (el.matches('[data-tseg]')) {
      for (const b of root.querySelectorAll(`[data-tseg="${el.dataset.tseg}"]`)) {
        const on = b === el;
        b.classList.toggle('segmented__btn--active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      haptic('light');
    } else if (el.matches('[data-tcalc]')) {
      const seg = n => $(`[data-tseg="${n}"].segmented__btn--active`, root)?.dataset.v ?? null;
      const age = num($('#dietEAge', root).value, DIET_EST_BOUNDS.age[0], DIET_EST_BOUNDS.age[1], true);
      const cm = num($('#dietECm', root).value, DIET_EST_BOUNDS.cm[0], DIET_EST_BOUNDS.cm[1]);
      const w = num($('#dietEKg', root).value, DIET_EST_BOUNDS.kg[0], DIET_EST_BOUNDS.kg[1]);
      const b = k => ({ min: String(DIET_EST_BOUNDS[k][0]), max: String(DIET_EST_BOUNDS[k][1]) });
      const err = !seg('sex') ? t('diet.errSex')
        : age === null ? t('diet.errAge', b('age'))
          : cm === null ? t('diet.errHeight', b('cm'))
            : w === null ? t('diet.errWeight', b('kg')) : '';
      $('#dietEErr', root).textContent = err;
      if (err) return;
      if (auto) {
        // Compléter mes infos : gardées dans Réglages (sur l'iPhone seulement), puis retour à la carte, calculée
        data.birthYear = new Date().getFullYear() - age;
        data.heightCm = Math.round(cm);
        if (data.strengthSex === undefined) data.strengthSex = seg('sex'); else if (!strengthSex()) data.dietEstSex = seg('sex');
        if (!currentBodyKg()) data.bodyWeightKg = Math.round(w * 10) / 10;
        data.dietEstGoal = seg('goal') || 'keep';
        data.dietEstActivity = $('#dietEAct', root).value;
        save();
        paintCard();
        show('edit');
        return;
      }
      proposal = dietEstimate({ sex: seg('sex'), kg: w, cm, age, activity: $('#dietEAct', root).value, goal: seg('goal') });
      if (!proposal) return;
      const cell = (k, label, v, unit, spoken) => {
        const dot = k === 'kcal' ? '' : '<i class="diet-dot diet-dot--' + k + '" aria-hidden="true"></i>';
        const val = dietSrPair(fmtNum(v) + ' ' + unit, fmtNum(v) + ' ' + spoken);
        return `<div class="diet-field"><span class="diet-field__label">${dot}${label}</span><span class="diet-field__input num diet-tg__val">${val}</span></div>`;
      };
      $('#dietEOut', root).innerHTML = cell('kcal', DIET_T_ROWS[0][1], proposal.kcal, 'kcal', 'kilocalories')
        + DIET_T_ROWS.slice(1).map(([k, l]) => cell(k, l, proposal[k], 'g', t('shop.grams'))).join('');
      $('#dietEWhy', root).textContent = proposal.why;
      $('#dietEWhyM', root).textContent = proposal.whyMacros;
      show('result');
    } else if (el.matches('[data-tuse]') && proposal) {
      root._close({ targets: cleanDietTargets({ kcal: proposal.kcal, p: proposal.p, c: proposal.c, f: proposal.f, water: tg.water, waterMin: tg.waterMin, saltMin: tg.saltMin, saltMax: tg.saltMax }) });
    }
  });
  return p;
}

// Déplacer un aliment d'un repas type à un autre (« j'ai mis dans petit-déj ce qui devrait être dans déjeuner », 16/11) ;
// Annuler le remet à sa place
async function dietMovePlanItem(ed, meal, it) {
  const to = await dietPickMeal(ed.plan, meal.id, t('diet.moveTitle', { name: foodName(it.name) }));
  const target = to && dietMealOf(ed.plan, to);
  if (!target) return;
  if (target.items.length >= DIET_ITEM_MAX) { showToast(t('diet.itemMax', { n: DIET_ITEM_MAX }), { error: true }); return; }
  const i = meal.items.indexOf(it);
  meal.items.splice(i, 1);
  target.items.push(it);
  haptic();
  dietSaved();
  showToast(t('diet.movedTo', { name: dietMealNameShown(target) }), { action: t('diet.undo'), duration: 6000, onAction: () => {
    const p = dietEdDay(ed), from = dietMealOf(p, meal.id), back = dietMealOf(p, target.id);
    if (!from || !back) return;
    const j = back.items.findIndex(x => x.id === it.id);
    if (j < 0) return;
    back.items.splice(j, 1);
    from.items.splice(Math.min(i, from.items.length), 0, it);
    dietTouch(dietPlanOf(ed.id)); save(); render();
  } });
}

// ── Actions ─────────────────────────────────────────────────

registerActions({
  'go-diet-plans': () => navigate('diet-plans'),
  'diet-open-plan': (e, el) => navigate(makeRoute('diet-plan', el.dataset.id)),
  'diet-new-plan': async () => {
    // Limite : jamais un plan retiré en silence ; on le dit avant de créer
    if (!dietCanCreate(data, coachRole().isCoach)) {
      showToast(t('diet.planMax', { n: coachRole().isCoach ? DIET_PLAN_MAX_COACH : DIET_PLAN_MAX }), { error: true });
      return;
    }
    const name = await askText({ title: t('diet.newPlan'), message: t(coachRole().isCoach ? 'diet.newPlanCoach' : 'diet.newPlanMsg'),
      placeholder: t('nutri.planMine'), confirm: t('diet.create') });
    if (!name) return;
    // Premier plan : suivi d'office, sauf pour un coach (js/data/nutrition.js, dietNewPlan)
    const id = dietNewPlan(data, name, { isCoach: coachRole().isCoach });
    save();
    haptic();
    navigate(makeRoute('diet-plan', id));
    // Avec un compte : l'accord pour copier les plans, demandé une fois (js/features/diet-settings.js)
    dietMaybeAskConsent();
  },
  'diet-follow': (e, el) => {
    const plan = dietPlanOf(el.dataset.id);
    if (!plan) return;
    data.dietActive = el.dataset.id;
    save(); haptic(); render();
    showToast(t('diet.nowFollowing', { name: dietPlanNameShown(plan) }));
  },
  'diet-rename': async (e, el) => {
    const plan = dietPlanOf(el.dataset.id);
    if (!plan || plan.fromCoach) return;
    const name = await askText({ title: t('diet.planName'), value: plan.name, confirm: t('common.ok') });
    if (!name) return;
    plan.name = dietText(name, DIET_NAME_MAX);
    dietSaved();
  },
  'diet-targets': async (e, el) => {
    const plan = dietPlanOf(el.dataset.id), di = Number(el.dataset.dayi) || 0;
    if (!plan || plan.fromCoach) return;
    const r = await dietTargetsSheet(dietDayView(plan, di));
    if (!r) return;
    // Plan relu après la feuille et enregistré quel que soit l'écran affiché (dietSaved ne garde que sur l'éditeur)
    const p = dietPlanOf(el.dataset.id), o = dietDayObj(p, di);
    if (!p || p.fromCoach || !o) return;
    if (r.targets) o.targets = r.targets; else delete o.targets;
    dietTouch(p); save(); render();
  },
  'diet-compose': (e, el) => { dietComposing.add(el.dataset.id); render(); },
  // Vider les repas types (plan perso) : aliments retirés, repas gardés (le journal s'y rattache) ; Annuler les remet
  'diet-clear-meals': (e, el) => {
    const plan = dietPlanOf(el.dataset.id);
    if (!dietPersonal(plan) || !dietHasMealItems(plan)) return;
    const before = plan.meals.map(m => m.items);
    for (const m of plan.meals) m.items = [];
    dietComposing.delete(el.dataset.id);
    dietSaved();
    showToast(t('diet.typesCleared'), { action: t('diet.undo'), duration: 6000, onAction: () => {
      const p = dietPlanOf(el.dataset.id);
      if (!p) return;
      p.meals.forEach((m, i) => { if (before[i] && !m.items.length) m.items = before[i]; });
      dietTouch(p); save(); render();
    } });
  },
  'diet-add-meal': async () => {
    const ed = dietEditedPlan();
    if (!ed || ed.plan.meals.length >= DIET_MEAL_MAX) return;
    const name = await askText({ title: t('diet.newMeal'), placeholder: t('nutri.mealSnack'), confirm: t('diet.add') });
    if (!name) return;
    if (dietMealNameTaken(ed.plan, name)) { showToast(t('diet.mealTaken'), { error: true }); return; }
    ed.plan.meals.push({ id: uid(), name: dietText(name, DIET_NAME_MAX), items: [] });
    dietSaved();
  },
  'diet-meal-menu': async (e, el) => {
    const ed = dietEditedPlan(), meal = dietMealOf(ed?.plan, el.dataset.meal);
    if (!meal) return;
    const i = ed.plan.meals.indexOf(meal);
    const shown = dietMealNameShown(meal);
    const choice = await dialog({ type: 'sheet', title: shown, actions: [
      { label: t('diet.rename'), value: 'rename' },
      ...(ed.plan.meals.length < DIET_MEAL_MAX ? [{ label: t('diet.mealDuplicate'), value: 'copy' }] : []),
      ...(ed.root.days ? [{ label: t('diet.mealToDays'), value: 'days' }] : []),
      { label: t(meal.note ? 'diet.noteEdit' : 'diet.noteAdd'), value: 'note' },
      ...(i > 0 ? [{ label: t('diet.moveUp'), value: 'up' }] : []),
      ...(i < ed.plan.meals.length - 1 ? [{ label: t('diet.moveDown'), value: 'down' }] : []),
      // Repas de base : masqué, jamais supprimé (« supprimer le dîner n'a aucun sens », 16/11) ; repas ajouté : supprimé
      meal.base ? { label: t('diet.mealHide'), value: 'hide' } : { label: t('diet.mealDelete'), value: 'delete', style: 'destructive' },
      { label: t('common.cancel'), style: 'cancel' },
    ] });
    if (choice === 'days') { await dietCopyMealFlow(ed, meal); return; }
    if (choice === 'copy') {
      dietCopyMeal(ed.plan, meal.id);
      showToast(t('diet.mealCopied', { name: shown }));
    } else if (choice === 'rename') {
      const name = await askText({ title: t('diet.mealName'), value: meal.name });
      if (!name) return;
      if (dietMealNameTaken(ed.plan, name, meal.id)) { showToast(t('diet.mealTaken'), { error: true }); return; }
      meal.name = dietText(name, DIET_NAME_MAX);
    } else if (choice === 'note') {
      const r = await coachTextSheet({ title: t('diet.mealNoteTitle'), value: meal.note || '', placeholder: t('diet.mealNotePh'),
        max: DIET_NOTE_MAX, existing: false, confirm: t('common.ok') });
      if (r == null) return;
      const note = dietText(r, DIET_NOTE_MAX);
      if (note) meal.note = note; else delete meal.note;
    } else if (choice === 'up' || choice === 'down') {
      moveItem(ed.plan.meals, i, choice === 'up' ? i - 1 : i + 1);
    } else if (choice === 'hide') {
      meal.hidden = true;
      dietSaved();
      showToast(t('diet.mealHidden', { name: shown }), { action: t('diet.undo'), duration: 6000, onAction: () => {
        const m = dietMealOf(dietEdDay(ed), meal.id);
        if (m) { delete m.hidden; dietTouch(dietPlanOf(ed.id)); save(); render(); }
      } });
      return;
    } else if (choice === 'delete') {
      if (!(await confirmSheet(t('diet.mealDelTitle'), meal.items.length ? t('diet.mealDelMsg', { name: shown, n: meal.items.length }) : t('diet.mealDelEmpty', { name: shown }), t('common.delete')))) return;
      ed.plan.meals.splice(i, 1);
      dietSaved();
      showToast(t('diet.mealDeleted', { name: shown }), { action: t('diet.undo'), duration: 6000, onAction: () => {
        const p = dietEdDay(ed);
        if (!p || p.meals.some(m => m.id === meal.id) || p.meals.length >= DIET_MEAL_MAX) return;
        p.meals.splice(Math.min(i, p.meals.length), 0, meal);
        dietTouch(dietPlanOf(ed.id)); save(); render();
      } });
      return;
    } else return;
    dietSaved();
  },
  'diet-meal-show': (e, el) => {
    const ed = dietEditedPlan(), meal = dietMealOf(ed?.plan, el.dataset.meal);
    if (!meal) return;
    delete meal.hidden;
    dietSaved();
    showToast(t('diet.mealShown', { name: dietMealNameShown(meal) }));
  },
  'diet-add-food': async (e, el) => {
    const ed = dietEditedPlan(), meal = dietMealOf(ed?.plan, el.dataset.meal);
    if (!meal) return;
    if (meal.items.length >= DIET_ITEM_MAX) { showToast(t('diet.itemMax', { n: DIET_ITEM_MAX }), { error: true }); return; }
    const pick = await dietChooseFood();
    if (!pick) return;
    const it = foodToItem(pick.food, pick.g, pick.por);
    if (!it) return;
    meal.items.push(it);
    haptic();
    dietSaved();
    // Saisie rapide : Annuler retire l'aliment ajouté
    showToast(t('diet.toastAdded', { what: foodName(it.name) }), { action: t('diet.undo'), duration: 5000, onAction: () => {
      const m = dietMealOf(dietEdDay(ed), meal.id), j = m ? m.items.findIndex(x => x.id === it.id) : -1;
      if (j < 0) return;
      m.items.splice(j, 1); dietTouch(dietPlanOf(ed.id)); save(); render(); announce(t('diet.toastRemoved', { what: foodName(it.name) }));
    } });
  },
  'diet-item-menu': async (e, el) => {
    const ed = dietEditedPlan(), meal = dietMealOf(ed?.plan, el.dataset.meal);
    const it = meal?.items.find(x => x.id === el.dataset.item);
    if (!it) return;
    const choice = await dialog({ type: 'sheet', title: foodName(it.name), message: t('diet.itemMsg', { qty: dietQtyText(it), k: dietN(dietItemMacros(it).kcal), m: dietMacroWords(dietItemMacros(it)),
      of: it.of ? t('diet.itemOf', { name: foodName(it.of) }) : '' }), actions: [
      { label: t('diet.itemSwap'), value: 'swap' },
      { label: t('diet.itemQty'), value: 'qty' },
      ...(dietShownMeals(ed.plan).length > 1 ? [{ label: t('diet.itemMove'), value: 'move' }] : []),
      { label: t('diet.itemRemove'), value: 'remove', style: 'destructive' },
      { label: t('common.cancel'), style: 'cancel' },
    ] });
    if (choice === 'swap') {
      // Équivalent dans le plan lui-même (le coach change l'aliment pour tous les jours où il est) ; Annuler le remet
      const c = await dietPickSwap(it);
      if (!c) return;
      const nu = dietSwapItem(it, c);
      const j = meal.items.indexOf(it);
      if (!nu || j < 0) return;
      meal.items[j] = nu;
      haptic();
      dietSaved();
      showToast(t('diet.replacedBy', { name: foodName(nu.name) }), { action: t('diet.undo'), duration: 6000, onAction: () => {
        const m = dietMealOf(dietEdDay(ed), meal.id), k = m ? m.items.findIndex(x => x.id === nu.id) : -1;
        if (k < 0) return;
        m.items[k] = it; dietTouch(dietPlanOf(ed.id)); save(); render();
      } });
      return;
    } else if (choice === 'qty') {
      const q = await dietAskQty(it, it);
      if (!q) return;
      it.g = q.g;
      if (q.por) it.por = q.por; else delete it.por;
    } else if (choice === 'move') {
      dietMovePlanItem(ed, meal, it);
      return;
    } else if (choice === 'remove') {
      meal.items = meal.items.filter(x => x !== it);
    } else return;
    dietSaved();
  },
  // Balayé vers la gauche (js/ui/swipe-row.js) : retiré du repas, Annuler le remet à sa place
  'diet-plan-item-del': (e, el) => {
    const ed = dietEditedPlan(), meal = dietMealOf(ed?.plan, el.dataset.meal);
    const i = meal ? meal.items.findIndex(x => x.id === el.dataset.item) : -1;
    if (i < 0) return;
    const [it] = meal.items.splice(i, 1);
    haptic('light');
    dietSaved();
    showToast(t('diet.removedFromMeal', { name: foodName(it.name) }), { action: t('diet.undo'), duration: 5000, onAction: () => {
      const m = dietMealOf(dietEdDay(ed), meal.id);
      if (!m || m.items.some(x => x.id === it.id)) return;
      m.items.splice(Math.min(i, m.items.length), 0, it);
      dietTouch(dietPlanOf(ed.id)); save(); render();
    } });
  },
  'diet-duplicate': (e, el) => {
    if (!dietCanCreate(data, coachRole().isCoach)) {
      showToast(t('diet.planMax', { n: coachRole().isCoach ? DIET_PLAN_MAX_COACH : DIET_PLAN_MAX }), { error: true });
      return;
    }
    const nid = dietDuplicatePlan(data, el.dataset.id);
    if (!nid) return;
    save();
    haptic();
    navigate(makeRoute('diet-plan', nid), { replace: true });
    showToast(t('diet.duplicated'));
  },
  'diet-delete': async (e, el) => {
    const id = el.dataset.id, plan = dietPlanOf(id);
    if (!plan) return;
    if (!(await confirmSheet(t('diet.planDelTitle'), t('diet.planDelMsg', { name: dietPlanNameShown(plan), more: plan.fromCoach ? t('diet.planDelCoach', { coach: coachWord('Ton', coachFormOf(plan.fromCoach.coachId)) }) : '' }), t('common.delete')))) return;
    dietArchivePlan(data, id);
    save();
    goBack();
    showToast(t('diet.planDeleted'));
  },
});
