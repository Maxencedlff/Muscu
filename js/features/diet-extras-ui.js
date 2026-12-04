// ═══════════════════════════════════════════════════════════
//  Nutrition, ajouts du 04/12/2026 (audit coach, n° 9 et 10) : écrans et gestes. Logique : js/data/diet-extras.js.
//  - Compléments du plan : liste sous les repas (Nutrition), groupe du plan (ajouter, modifier, retirer ; lu seul
//    dans un plan du coach).
//  - « Au choix » : sous un aliment du plan, les aliments que le coach propose à la place ; l'élève en prend un d'un
//    toucher pour la journée (compté dans ses totaux), un toucher de plus remet l'aliment prévu. Dans l'éditeur :
//    « Ajouter un aliment au choix » (quantité calculée à kcal égales).
//  - Heure du repas : devant son nom ; « Ajouter une heure » dans le menu du repas.
// ═══════════════════════════════════════════════════════════
'use strict';

const dietMealTimeHtml = meal => (meal?.time ? `<span class="diet-meal__time num">${esc(dietTimeText(meal.time))}</span>` : '');

// ── Nutrition (journée de l'élève) ──────────────────────────

// Aliments au choix sous un aliment du plan : un toucher le prend pour la journée, un toucher sur le choix en cours (ou
// sur l'aliment prévu) remet le plan
function dietAltRowHtml(it, pr, day) {
  if (!it.alts?.length || pr.removed?.includes(it.id)) return '';
  const swap = pr.swaps[it.id], onAlt = it.alts.findIndex(a => dietIsAltPick(swap, a));
  const chip = (a, i, on) => `<button class="diet-alt${on ? ' diet-alt--on' : ''}" data-action="diet-alt" data-item="${esc(it.id)}" data-alt="${i}" data-day="${day}" aria-pressed="${on}"
      aria-label="${esc(`${foodName(a.name)}, ${dietQtySpoken(a)}${on ? ', choisi. Remettre ' + foodName(it.name) : ''}`)}">${esc(`${foodName(a.name)} ${dietQtyText(a)}`)}</button>`;
  const chips = [...(onAlt >= 0 ? [chip(it, -1, false)] : []), ...it.alts.map((a, i) => chip(a, i, i === onAlt))].join('');
  return `<div class="diet-alts" role="group" aria-label="${esc(`Au choix à la place de ${foodName(it.name)}`)}"><span class="diet-alts__lbl" aria-hidden="true">Ou</span>${chips}</div>`;
}
// Compléments du plan suivi, sous les repas (sans calories, sans coche)
function dietSuppsDayHtml(plan) {
  const list = plan?.supps || [];
  if (!list.length) return '';
  return `<h2 class="group-title">Compléments</h2>
        <div class="group">${list.map(s => `<div class="cell"><span class="cell__body"><span class="cell__title">${esc(s.name)}</span>${s.dose || s.when ? `<span class="cell__sub">${esc([s.dose, s.when].filter(Boolean).join(' · '))}</span>` : ''}</span></div>`).join('')}</div>`;
}

// ── Plan (éditeur, ou plan du coach lu seul) ────────────────

function dietSuppsGroupHtml(id, plan, ro) {
  const list = plan.supps || [];
  if (ro && !list.length) return '';
  const row = s => {
    const body = `<span class="cell__body"><span class="cell__title">${esc(s.name)}</span>${s.dose || s.when ? `<span class="cell__sub">${esc([s.dose, s.when].filter(Boolean).join(' · '))}</span>` : ''}</span>`;
    return ro ? `<div class="cell">${body}</div>`
      : `<button class="cell cell--nav" data-action="diet-supp-menu" data-id="${esc(id)}" data-supp="${esc(s.id)}">${body}${icon('chevron.right', 16)}</button>`;
  };
  return `<div class="group-title">Compléments</div>
        <div class="group">${list.map(row).join('')}${ro || list.length >= DIET_SUPP_MAX ? '' : `<button class="cell cell--action" data-action="diet-supp-add" data-id="${esc(id)}">${icon('plus', 20)}<span>Ajouter un complément</span></button>`}</div>
        <div class="group-foot">${ro ? 'Prescrits avec ce plan.' : 'Facultatif. Sans calories : ils s\'affichent sous les repas, dans Nutrition.'}</div>`;
}
// « Au choix : Pâtes 160 g, Patate douce 600 g » sous un aliment du plan
function dietAltsSubHtml(it) { return it.alts?.length ? `<span class="cell__sub diet-alts-sub">${esc(`Au choix : ${it.alts.map(a => `${foodName(a.name)} ${a.g} g`).join(', ')}`)}</span>` : ''; }

// Heure du repas (« 12:30 », « 7h », vide : sans heure) → true si elle a changé
async function dietAskMealTime(meal) {
  const v = await dialog({ title: 'Heure du repas', message: 'Facultative. Par exemple 7:30 ou 12h. Vide : sans heure.', input: { value: meal.time || '', placeholder: '12:30', text: true, max: 5 },
    actions: [{ label: 'Annuler', style: 'cancel' }, { label: 'OK', style: 'preferred' }] });
  if (v == null) return false;
  const t = cleanDietTime(v);
  if (String(v).trim() && !t) { showToast('Heure illisible : par exemple 7:30 ou 12h', { error: true }); return false; }
  if (t) meal.time = t; else delete meal.time;
  return true;
}

// Aliment au choix : recherche (ou création, code-barres), quantité calculée à kcal égales → true s'il est ajouté
async function dietAddAltFlow(it) {
  const pick = await dietPickFood();
  let food = null;
  if (pick === 'scan') food = (await foodScanFlow())?.food || null;
  else if (pick === 'new' || pick?.create !== undefined) food = (await dietNewFood(pick === 'new' ? '' : pick.create.charAt(0).toUpperCase() + pick.create.slice(1)))?.food || null;
  else food = pick?.food || null;
  if (!food) return false;
  const r = dietAddAlt(it, food);
  if (!r.ok) { showToast(r.kind === 'alts_full' ? `${DIET_ALT_MAX} aliments au choix au plus` : 'Déjà proposé', { error: true }); return false; }
  showToast(`Au choix : ${foodName(r.alt.name)}, ${r.alt.g} g`);
  return true;
}

// Complément : nom (proposés, ou autre), dose, moment
async function dietAskSuppName(current = '') {
  const v = await dialog({ type: 'sheet', title: current ? 'Nom du complément' : 'Ajouter un complément', actions: [
    ...DIET_SUPP_NAMES.map(n => ({ label: n, value: n })), { label: 'Autre nom…', value: '__other' }, { label: 'Annuler', style: 'cancel' }] });
  if (v !== '__other') return v || null;
  return askText({ title: 'Nom du complément', value: current, placeholder: 'Spiruline', max: DIET_SUPP_NAME_MAX });
}
async function dietAskSuppDose(s) {
  const v = await dialog({ title: `Dose de ${s.name}`, message: 'Facultative. Par exemple 5 g, 2 gélules, 1 000 UI.', input: { value: s.dose || '', placeholder: '5 g', text: true, max: DIET_SUPP_TEXT_MAX },
    actions: [{ label: 'Annuler', style: 'cancel' }, { label: 'OK', style: 'preferred' }] });
  if (v == null) return false;
  const t = dietText(v, DIET_SUPP_TEXT_MAX);
  if (t) s.dose = t; else delete s.dose;
  return true;
}
async function dietAskSuppWhen(s) {
  const v = await dialog({ type: 'sheet', title: `Quand prendre ${s.name} ?`, actions: [
    ...DIET_SUPP_WHEN.map(n => ({ label: n, value: n })), ...(s.when ? [{ label: 'Sans moment', value: '__none' }] : []), { label: 'Annuler', style: 'cancel' }] });
  if (!v) return false;
  if (v === '__none') delete s.when; else s.when = v;
  return true;
}

registerActions({
  // Journée : prendre un aliment au choix (ou remettre l'aliment prévu)
  'diet-alt': (e, el) => {
    const day = el.dataset.day || dietDayKey(), planId = data.dietActive;
    const it = dietDayPlan(data, planId, day)?.meals.flatMap(m => m.items).find(x => x.id === el.dataset.item);
    if (!it?.alts) return;
    const i = Number(el.dataset.alt), a = it.alts[i], back = i < 0 || el.getAttribute('aria-pressed') === 'true';
    dietSetSwap(data, planId, it.id, back ? null : a, day);
    haptic(); save(); render();
    announce(back ? `Remis : ${foodName(it.name)}` : `${foodName(a.name)}, ${dietQtySpoken(a)}, à la place de ${foodName(it.name)}`);
  },
  'diet-supp-add': async (e, el) => {
    const plan = dietPlanOf(el.dataset.id);
    if (!plan || plan.fromCoach || (plan.supps?.length || 0) >= DIET_SUPP_MAX) return;
    const name = await dietAskSuppName();
    if (!name) return;
    const list = cleanDietSupps([...(plan.supps || []), { name }]) || [];
    const s = list.at(-1);
    if (!s || dietNameKey(s.name) !== dietNameKey(dietText(name, DIET_SUPP_NAME_MAX))) { showToast('Déjà dans la liste', { error: true }); return; }
    plan.supps = list;
    await dietAskSuppDose(s);
    await dietAskSuppWhen(s);
    dietTouch(plan); save(); haptic(); render();
    showToast(`Ajouté : ${dietSuppText(s)}`);
  },
  'diet-supp-menu': async (e, el) => {
    const plan = dietPlanOf(el.dataset.id), s = plan?.supps?.find(x => x.id === el.dataset.supp);
    if (!s || plan.fromCoach) return;
    const choice = await dialog({ type: 'sheet', title: s.name, message: [s.dose, s.when].filter(Boolean).join(' · '), actions: [
      { label: s.dose ? 'Changer la dose' : 'Ajouter une dose', value: 'dose' },
      { label: s.when ? 'Changer le moment' : 'Ajouter un moment', value: 'when' },
      { label: 'Renommer', value: 'name' },
      { label: 'Retirer', value: 'rm', style: 'destructive' },
      { label: 'Annuler', style: 'cancel' },
    ] });
    if (choice === 'dose') { if (!(await dietAskSuppDose(s))) return; }
    else if (choice === 'when') { if (!(await dietAskSuppWhen(s))) return; }
    else if (choice === 'name') {
      const n = dietText(await dietAskSuppName(s.name) || '', DIET_SUPP_NAME_MAX);
      if (!n) return;
      if (plan.supps.some(x => x !== s && dietNameKey(x.name) === dietNameKey(n))) { showToast('Déjà dans la liste', { error: true }); return; }
      s.name = n;
    } else if (choice === 'rm') {
      const i = plan.supps.indexOf(s);
      plan.supps.splice(i, 1);
      if (!plan.supps.length) delete plan.supps;
      dietTouch(plan); save(); render();
      showToast(`Retiré : ${s.name}`, { action: 'Annuler', duration: 5000, onAction: () => {
        const p = dietPlanOf(el.dataset.id);
        if (!p) return;
        p.supps = cleanDietSupps([...(p.supps || []).slice(0, i), s, ...(p.supps || []).slice(i)]) || undefined;
        dietTouch(p); save(); render();
      } });
      return;
    } else return;
    dietTouch(plan); save(); render();
  },
});
