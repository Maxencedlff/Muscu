// ═══════════════════════════════════════════════════════════
//  Réglages de la nutrition et accords (Nutrition V1, docs/NUTRITION_V1.md « Accords »)
//
//  Deux accords, deux finalités (données de santé : CNIL, RGPD article 9, consentement explicite) :
//  - « Copier mes plans sur mon compte » (dietConsent, js/data/nutrition.js) : plans, objectifs et aliments
//    perso copiés sur le serveur pour les retrouver sur ses appareils. Sans lui, tout reste sur l'iPhone.
//    Question posée une fois, avec un compte, dès qu'un plan existe. Retiré : le profil renvoyé ne les
//    contient plus, ils sont effacés du serveur et restent sur l'iPhone.
//  - « Recevoir les plans diète de mon coach » (élève, js/data/coach-diet.js : student_set_share('diet')) :
//    sans lui, le coach ne peut pas envoyer (serveur à jour) et l'app n'affiche rien du plan (invitation).
//    Retiré : les plans diète que le serveur gardait pour l'élève sont effacés (déclencheur).
//  Questions courtes (deux phrases), « En savoir plus » ouvre privacy.html#nutrition.
//  - Écran diet-settings : Mes aliments, masquer les calories et les grammes de macros, afficher la série, les accords.
//  - Écran diet-foods (Mes aliments) : aliments créés ou scannés, un toucher pour en retirer un.
// ═══════════════════════════════════════════════════════════
'use strict';

let dietConsentOpen = false;   // une seule question à la fois

function dietOpenPrivacy() { window.open(LEGAL_URLS.nutrition, '_blank'); }

// Question courte ; actions : [oui, non] ; « En savoir plus » ouvre le détail et repose la question au retour
async function dietAskShort(title, message, yes, no) {
  if (dietConsentOpen) return null;
  dietConsentOpen = true;
  try {
    for (;;) {
      const v = await dialog({ title, message, actions: [
        { label: yes, value: 'yes', style: 'preferred' },
        { label: no, value: 'no' },   // un vrai choix (enregistré), pas « Annuler »
        { label: t('diet.learnMore'), value: 'more' },
      ] });
      if (v !== 'more') return v === 'yes' ? true : v === 'no' ? false : null;   // null : fermée sans choisir
      dietOpenPrivacy();
    }
  } finally { dietConsentOpen = false; }
}

// Accord « copier sur mon compte » ; renvoie true s'il est donné
async function dietAskConsent() {
  if (dietConsentOn(data)) return true;
  const coachText = t(coachRole().isCoach ? 'diet.consentCoachText' : 'diet.consentText');
  const v = await dietAskShort(t('diet.consentTitle'),
    t('diet.consentMsg', { text: coachText, phone: thisPhone() }),
    t('diet.consentYes'), t('diet.consentKeep', { phone: thisPhone() }));
  if (v === null) return false;
  dietSetConsent(data, v);
  save();
  dietSyncSoon();
  return v;
}
// À l'ouverture de Nutrition ou des plans : une fois, avec un compte, quand un plan existe
function dietMaybeAskConsent() {
  if (!account.user || data.dietConsentAsked || data.dietConsent || !dietPlanIds(data).length) return;
  setTimeout(() => { if (!data.dietConsentAsked && !data.dietConsent) dietAskConsent().then(() => render()); }, 400);
}
function dietSyncSoon() {
  if (account.user && typeof syncNow === 'function') syncNow().catch?.(() => {});
}

// Accord « recevoir les plans diète de mon coach » (élève) ; renvoie true s'il est donné
// quiet : le plan en attente est pris juste après (diet-take), pas de « Touche Utiliser »
async function dietAskCoachAccept({ quiet = false } = {}) {
  if (dietCoachAccepted()) return true;
  const who = coachName();
  const v = await dietAskShort(t('diet.coachAskTitle', { who }), t('diet.coachAskMsg'), t('diet.coachAskYes'), t('diet.coachAskNo'));
  if (!v) return false;
  return dietCoachApply(true, { quiet });
}
async function dietCoachApply(on, { quiet = false } = {}) {
  const r = await dietCoachSetAccept(on);
  if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return false; }
  save();
  haptic();
  // Plan en attente : message court, entier même en texte agrandi maximal (4 lignes au plus, panel t6)
  if (!quiet) showToast(on ? (dietPending() ? t('diet.coachPending') : t('diet.coachAccepted', { coach: myCoachWord('du') })) : t('diet.coachDeleted', { coach: myCoachWord('du') }));
  coachRefresh();
  return on;
}

function renderDietSettings() {
  const sw = (action, on, title, sub = '') => `
          <button class="cell" data-action="${action}" role="switch" aria-checked="${on}">
            <span class="cell__body"><span class="cell__title">${title}</span>${sub ? `<span class="cell__sub">${sub}</span>` : ''}</span>
            ${switchHtml(on)}
          </button>`;
  const c = data.dietConsent;
  const since = c?.on ? t('diet.consentSince', { date: esc(fmtDate(Date.parse(c.at), 'short')) }) : c ? t('diet.consentLocal', { phone: thisPhone() }) : '';
  const hasCoach = account.user && !!myCoach();
  return `
    <div class="view view--grouped diet-settings-view">
      ${navBar({ title: t('nav.rtSettings'), large: true, largeTitle: t('diet.settingsTitle') })}
      <div class="scr">
        <div class="group-title">${t('diet.foodsGroup')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="go-diet-foods">
            <span class="cell__body"><span class="cell__title">${t('diet.myFoods')}</span><span class="cell__sub">${t('diet.myFoodsSub')}</span></span>
            <span class="cell__value num">${(data.dietFoods || []).length}</span>${icon('chevron.right', 16)}</button>
        </div>
        <div class="group-title">${t('diet.dayMeals')}</div>
        <div class="group" role="radiogroup" aria-label="${t('diet.dayMeals')}">
          ${[[false, t('diet.dayFilled'), t('diet.dayFilledSub')], [true, t('diet.dayEmpty'), t('diet.dayEmptySub')]].map(([blank, title, sub]) => {
            const on = dietEmptyDaysFor(data, data.dietActive) === blank;
            return `
          <button class="cell cell--pick" data-action="diet-day-mode" data-blank="${blank}" role="radio" aria-checked="${on}">
            <span class="cell__body"><span class="cell__title">${title}</span><span class="cell__sub">${sub}</span></span>
            <span class="cell__check">${on ? icon('checkmark', 20) : ''}</span>
          </button>`;
          }).join('')}
        </div>
        <div class="group-foot">${t('diet.dayModeFoot')}</div>
        <div class="group-title">${t('diet.display')}</div>
        <div class="group">
          ${sw('diet-hide-numbers', data.dietHideNumbers === true, t('diet.hideNumbers'), t('diet.hideNumbersSub'))}
          ${sw('diet-streak', data.dietStreakOff !== true, t('diet.streak'), t('diet.streakSub'))}
        </div>
        ${waterSettingsGroupHtml()}
        ${account.user ? `
        <div class="group-title">${t('diet.account')}</div>
        <div class="group">
          ${sw('diet-consent', dietConsentOn(data), t('diet.consentSwitch'), since)}
        </div>
        ${account.dietTooBig ? `<p class="diet-low" role="note">${t('diet.tooBig')}</p>` : ''}
        <div class="group-foot">${t('diet.consentFoot')}</div>` : ''}
        ${hasCoach ? `
        <div class="group-title">${t('diet.coachGroup')}</div>
        <div class="group">
          ${sw('diet-coach-toggle', dietCoachAccepted(), t('diet.coachSwitch', { who: nameBreakHtml(coachName()) }))}
        </div>
        <div class="group-foot">${t('diet.coachFoot', { coach: myCoachWord('Ton') })}</div>` : ''}
        <div class="group-foot diet-foot">${PT.dietFoot()}</div>
        <div class="group group--gap"><button class="cell cell--nav" data-action="diet-privacy">
          <span class="cell__body"><span class="cell__title">${t('diet.privacy')}</span></span>${icon('chevron.right', 16)}</button></div>
      </div>
    </div>`;
}
SCREENS.set('diet-settings', { render: () => renderDietSettings() });

// ── Mes aliments (vague 4) ──────────────────────────────────
// Aliments créés ou scannés, 200 au plus : la liste, un toucher pour retirer (Annuler dans le toast). Ouvert depuis
// les réglages, et quand Mes aliments est plein (création, scan) : jamais le plus ancien retiré en silence.
// Retirer ne change aucun plan : chaque aliment du plan garde ses propres valeurs pour 100 g
function dietOpenFoods() { navigate('diet-foods'); }
function dietFoodCellHtml(x) {
  const hide = data.dietHideNumbers === true, per = x.per;
  const kind = t(x.code ? 'diet.foodScanned' : 'diet.foodCreated');
  const shown = hide ? kind : `${kind} · 100 g · ${per.k} kcal · ${dietMacroAbbr(per, { fmt: fmtNum })}`;
  const spoken = hide ? kind : t('diet.foodSpoken', { kind, k: String(per.k), m: dietMacroWords(per, fmtNum).replace(/ g /g, ` ${t('shop.grams')} `) });
  return `<button class="cell cell--nav" data-action="diet-food-menu" data-id="${esc(x.id)}">
      ${dietFoodIconHtml(x)}<span class="cell__body"><span class="cell__title">${esc(foodName(x.name))}</span><span class="cell__sub num">${dietSrPair(esc(shown), esc(spoken))}</span></span>${icon('ellipsis', 18)}</button>`;
}
function renderDietFoods() {
  const list = data.dietFoods || [], full = list.length >= DIET_FOODS_MAX;
  return `
    <div class="view view--grouped diet-foods-view">
      ${navBar({ title: t('diet.myFoods'), large: true })}
      <div class="scr">
        ${list.length ? `
        ${full ? `<p class="diet-low" role="note">${icon('info.circle', 14)}<span>${t('diet.foodsFull', { n: String(DIET_FOODS_MAX) })}</span></p>` : ''}
        <p class="diet-foods__count num">${t('diet.foodsCount', { n: list.length, max: String(DIET_FOODS_MAX) })}</p>
        ${dietMacroLegendHtml()}
        <div class="group">${list.map(dietFoodCellHtml).join('')}</div>
        <div class="group-foot">${t('diet.foodsFoot')}</div>`
          : `<div class="empty-note">${t('diet.foodsEmpty')}</div>`}
      </div>
    </div>`;
}
SCREENS.set('diet-foods', { render: () => renderDietFoods() });

registerActions({
  'go-diet-settings': () => navigate('diet-settings'),
  'go-diet-foods': () => dietOpenFoods(),
  'diet-food-menu': async (e, el) => {
    const x = (data.dietFoods || []).find(f => f.id === el.dataset.id);
    if (!x) return;
    const v = await dialog({ type: 'sheet', title: foodName(x.name), message: t('diet.foodMenuMsg'),
      actions: [{ label: t('diet.foodRemove'), value: 'del', style: 'destructive' }, { label: t('common.cancel'), style: 'cancel' }] });
    if (v !== 'del') return;
    const gone = dietRemoveFood(data, x.id);
    if (!gone) return;
    save(); haptic('light'); render(); dietSyncSoon();
    showToast(t('diet.toastRemoved', { what: foodName(x.name) }), { action: t('diet.undo'), duration: 5000, onAction: () => {
      if (dietRestoreFood(data, gone)) { save(); render(); dietSyncSoon(); announce(t('diet.toastRestored', { what: foodName(x.name) })); }
    } });
  },
  'diet-privacy': () => dietOpenPrivacy(),
  // Repas du jour : pré-remplis par le plan ou vides (js/data/nutrition.js, dietSetEmptyDays)
  'diet-day-mode': (e, el) => {
    const blank = el.dataset.blank === 'true';
    if (dietEmptyDaysFor(data, data.dietActive) === blank) return;
    dietSetEmptyDays(data, blank);
    save(); haptic(); render();
    announce(t(blank ? 'diet.dayEmptyAnnounce' : 'diet.dayFilledAnnounce'));
  },
  'diet-hide-numbers': () => {
    if (data.dietHideNumbers) delete data.dietHideNumbers; else data.dietHideNumbers = true;
    save(); haptic(); render();
  },
  'diet-streak': () => {
    if (data.dietStreakOff) delete data.dietStreakOff; else data.dietStreakOff = true;
    save(); haptic(); render();
  },
  'diet-consent': async () => {
    if (dietConsentOn(data)) {
      if (!(await confirmSheet(t('diet.consentOffTitle'), t('diet.consentOffMsg', { phone: thisPhone() }), t('diet.consentOff')))) return;
      dietSetConsent(data, false);
      save();
      dietSyncSoon();
      showToast(t('diet.consentOffDone', { phone: thisPhone() }));
    } else if (await dietAskConsent()) showToast(t('diet.consentOnDone'));
    render();
  },
  'diet-coach-accept': async () => { await dietAskCoachAccept(); render(); },
  'diet-coach-toggle': async () => {
    if (dietCoachAccepted()) {
      if (!(await confirmSheet(t('diet.coachStopTitle'), PT.dietCoachRemove(myCoachWord('ton')), t('diet.coachStop')))) return;
      await dietCoachApply(false);
    } else await dietAskCoachAccept();
    render();
  },
});
