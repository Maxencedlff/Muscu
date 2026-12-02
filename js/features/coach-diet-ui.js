// ═══════════════════════════════════════════════════════════
//  Coach : carte « Diète » de la fiche d'un élève (suivi de la diète partagé). Données : js/data/diet-share.js.
//
//  - 7 jours en pastilles (suivi, partiel, pas suivi, rien de noté ; aujourd'hui : en cours), seuils d'écart de
//    calories dits sous la bande ; un toucher sur un jour montre son détail dessous (repas cochés, calories et
//    écart, macros, eau, sel). Semaines d'avant : chevrons, 12 semaines au plus (le serveur garde 90 jours).
//  - Élève qui ne partage pas : « Diète non partagée » et où l'activer, sans aucun chiffre. Serveur sans la fonction, ou
//    lecture en échec : rien (jamais un « non partagé » faux).
//  - Couleurs : vert de l'avancée (--check-on, comme la nutrition) ; jamais l'orange des actions ni le rouge des
//    muscles. Tout texte venu du serveur passe par esc(). Rien au pointerdown.
// ═══════════════════════════════════════════════════════════
'use strict';

// Ma / Me : deux « M » de suite ne disaient pas lequel est aujourd'hui (panel nutri-final t1)
const CDIET_WD = t('cdiet.weekdays').split(',');
const cdietWeekday = day => (new Date(`${day}T12:00:00`).getDay() + 6) % 7;
const cdietTs = day => new Date(`${day}T12:00:00`).getTime();
const cdietGr = v => `${fmtNum(Math.round(v))} g`;
const cdietL = ml => `${fmtNum(Math.round(ml / 10) / 100, 2)} L`;

function cdietDotHtml(st) {
  const inner = st === 'ok' ? icon('checkmark', 14) : st === 'off' ? icon('minus', 14) : '';
  return `<span class="cdiet__dot cdiet__dot--${st}" aria-hidden="true">${inner}</span>`;
}

// Écart dit en clair : « 20 % sous l'objectif », « 12 % au-dessus de l'objectif », « pile l'objectif »
function cdietGapText(gap) {
  if (gap === null) return '';
  if (gap === 0) return t('cdiet.onGoal');
  return t(gap < 0 ? 'cdiet.pctBelow' : 'cdiet.pctAbove', { pct: String(Math.abs(gap)) });
}
const cdietPct = (v, goal) => (goal > 0 ? Math.round((v - goal) / goal * 100) : null);
// Dans une fourchette : « dans l'objectif », « sous l'objectif », « au-dessus de l'objectif »
// fmt : écart chiffré (« 0,5 L sous l'objectif », « 0,8 g au-dessus de l'objectif », panel du 18/11)
// ref : le mot du repère (« objectif » pour l'eau, « repère » pour le sel, comme chez l'élève)
function cdietRangeWord(v, lo, hi, fmt = null, ref = 'objectif') {
  const r = ref === 'repère' ? 'Ref' : 'Goal';
  // Sans signe : « 0,5 L sous l'objectif » (le mot dit déjà le sens, panel nutri-final t1)
  if (lo != null && v < lo) return t(`cdiet.below${r}`, { amt: fmt ? `${fmt(lo - v)} ` : '' });
  if (hi != null && v > hi) return t(`cdiet.above${r}`, { amt: fmt ? `${fmt(v - hi)} ` : '' });
  return lo != null || hi != null ? t(`cdiet.within${r}`) : '';
}
// Pourquoi un jour est partiel ou pas suivi : ce qui manque, en mots
function cdietWhy(x, status) {
  if (!['part', 'off'].includes(status)) return '';
  const gap = dietShareGap(x), g = x.goal || {};
  if (gap !== null && Math.abs(gap) > DIET_SHARE_OK_PCT) return t('cdiet.whyKcal', { gap: cdietGapText(gap) });
  if (g.p > 0 && x.p < g.p * DIET_SHARE_PROT_SHARE) return t('cdiet.whyProt', { gap: cdietGapText(cdietPct(x.p, g.p)) });
  const miss = x.meals.filter(m => !m.ok).length;
  return miss ? t('cdiet.mealsUnchecked', { n: miss }) : '';
}

function cdietDetailHtml(x, day, status) {
  const title = capitalize(fmtDate(cdietTs(day), 'day'));
  if (!x) {
    return `
          <div class="cell cdiet__detail"><span class="cell__body"><span class="cell__title">${esc(title)}</span>
            <span class="cell__sub">${status === 'today' ? t('cdiet.nothingToday') : t('cdiet.nothingThatDay')}</span></span></div>`;
  }
  const sub = [x.name, x.kind ? dietKindWord(x.kind) : ''].filter(Boolean).join(' · ');
  const done = x.meals.filter(m => m.ok), miss = x.meals.filter(m => !m.ok);
  const meals = x.meals.length
    ? [done.length ? done.map(m => m.n).join(', ') : '', miss.length ? t('cdiet.notChecked', { list: miss.map(m => m.n).join(', ') }) : ''].filter(Boolean).join(' · ')
    : t('cdiet.noMeals');
  const gap = dietShareGap(x), g = x.goal || {}, live = status === 'today';
  // Aujourd'hui pas fini : pas d'écart en %, la journée n'est pas jugée (panel du 18/11 : « 51 % sous » à midi trompait)
  const gapTxt = (v, goal) => (live ? t('diet.shareToday') : cdietGapText(cdietPct(v, goal)));
  const kcal = `${fmtNum(x.kcal)}${g.kcal ? ` / ${fmtNum(g.kcal)}` : ''} kcal`;
  const water = x.waterGoal ? [t('cdiet.waterGoal', { v: x.waterMin ? t('cdiet.span', { a: fmtNum(x.waterMin / 1000, 2), b: cdietL(x.waterGoal) }) : cdietL(x.waterGoal) }),
    live ? '' : cdietRangeWord(x.water, x.waterMin ?? x.waterGoal, x.waterMin != null ? x.waterGoal : null, ml => cdietL(ml))].filter(Boolean).join(' · ') : '';
  const salt = x.saltMin != null || x.saltMax != null
    // Sel : « repère 3 à 5 g », « 5 g au plus », comme chez l'élève (panel nutri-final, tour ciblé)
    ? [x.saltMin != null && x.saltMax != null ? t('cdiet.saltRange', { a: fmtNum(x.saltMin, 1), b: fmtNum(x.saltMax, 1) }) : x.saltMax != null ? t('cdiet.saltAtMost', { a: fmtNum(x.saltMax, 1) }) : t('cdiet.saltAtLeast', { a: fmtNum(x.saltMin, 1) }),
      live ? '' : cdietRangeWord(x.salt ?? 0, x.saltMin, x.saltMax, g2 => `${fmtNum(Math.round(g2 * 10) / 10, 1)} g`, 'repère')].filter(Boolean).join(' · ') : '';
  const row = (label, v, s) => `
          <div class="cell cdiet__detail"><span class="cell__body"><span class="cell__title">${label}</span>${s ? `<span class="cell__sub">${esc(s)}</span>` : ''}</span>${v ? `<span class="cell__value cdiet__val">${esc(v)}</span>` : ''}</div>`;
  return `
          <div class="cell cdiet__detail"><span class="cell__body"><span class="cell__title">${esc(title)}</span>${sub ? `<span class="cell__sub">${esc(sub)}</span>` : ''}${cdietWhy(x, status) ? `<span class="cell__sub cdiet__why">${t('cdiet.whyLine', { state: esc(capitalize(DIET_SHARE_WORDS[status])), why: esc(cdietWhy(x, status)) })}</span>` : ''}</span>
            <span class="cdiet__state cdiet__state--${status}">${esc(capitalize(DIET_SHARE_WORDS[status]))}</span></div>
          ${x.plan ? row(t('cdiet.mealsChecked'), x.meals.length ? t('cdiet.nOfM', { a: done.length, b: x.meals.length }) : '', meals) : ''}
          ${x.plan ? row(t('diet.kcalLabel'), kcal, live ? t('cdiet.liveNotJudged') : cdietGapText(gap)) : ''}
          ${x.plan ? [[t('diet.protLabel'), x.p, g.p], [t('diet.carbLabel'), x.c, g.c], [t('diet.fatLabel'), x.f, g.f]].map(([l, v, goal]) =>
    row(l, goal ? `${fmtNum(Math.round(v))} / ${cdietGr(goal)}` : cdietGr(v), goal ? gapTxt(v, goal) : '')).join('') : ''}
          ${row(t('water.title'), cdietL(x.water), water)}
          ${x.salt != null ? row(t('diet.saltLabel'), `${fmtNum(x.salt, 1)} g`, salt) : ''}`;
}

// Groupe « Diète » de la fiche (vide tant que rien n'est lu, si la lecture échoue ou si le serveur ne le connaît pas)
function coachDietTrackHtml(uid, who) {
  const f = coachDietOf(uid);
  if (!f.loadedAt || f.error) return '';
  if (!f.shared) {
    return `
        <div class="group-title">${t('cdiet.title')}</div>
        <div class="group"><div class="cell cdiet-off"><span class="cell__body"><span class="cell__title">${t('cdiet.notShared')}</span>
          <span class="cell__sub">${t('cdiet.notSharedSub', { who, coach: coachWord('mon', myOwnCoachForm()) })}</span></span></div>${cdietWriteBtn(uid, who, 'share')}</div>`;
  }
  const now = Date.now(), today = dietDayKey(now);
  const weeks = Math.min(DIET_SHARE_WEEKS - 1, Math.max(0, f.weeks | 0));
  const days = dietShareWeekDays(weeks, now);
  const withData = days.filter(d => f.days[d]);
  const stOf = d => dietShareStatus(f.days[d] || null, { today: d === today });
  // Jour montré d'office : aujourd'hui s'il est déjà suivi, sinon hier (une journée finie, panel du 18/11)
  const sel = days.includes(f.sel) ? f.sel : weeks === 0 ? (stOf(today) === 'ok' ? today : days[5]) : withData[withData.length - 1] || days[6];
  const counts = { ok: 0, part: 0, off: 0 };
  days.forEach(d => { const s = stOf(d); if (counts[s] !== undefined) counts[s]++; });
  const dots = days.map(d => {
    const st = stOf(d), x = f.days[d];
    const said = t('cdiet.dayAria', { day: capitalize(fmtDate(cdietTs(d), 'day')), state: DIET_SHARE_WORDS[st], kcal: x?.goal?.kcal ? t('cdiet.kcalAria', { a: fmtNum(x.kcal), b: fmtNum(x.goal.kcal) }) : '' });
    return `<button class="cdiet__day${d === sel ? ' cdiet__day--sel' : ''}${d === today ? ' cdiet__day--today' : ''}" data-action="coach-diet-day" data-uid="${esc(uid)}" data-day="${d}" aria-pressed="${d === sel}" aria-label="${esc(said)}">
              <span class="cdiet__wd" aria-hidden="true">${CDIET_WD[cdietWeekday(d)]}</span>${cdietDotHtml(st)}</button>`;
  }).join('');
  const range = weeks === 0 ? t('cdiet.last7') : t('plan.range', { from: fmtDate(cdietTs(days[0]), 'short'), to: fmtDate(cdietTs(days[6]), 'short') });
  const nav = (dir, label, off) => `<button class="cdiet__nav" data-action="coach-diet-week" data-uid="${esc(uid)}" data-dir="${dir}" aria-label="${label}"${off ? ' disabled' : ''}>${icon(dir > 0 ? 'chevron.left' : 'chevron.right', 18)}</button>`;
  const since = f.since ? t('cdiet.since', { date: esc(fmtDate(f.since, 'short')) }) : '';
  const warn = weeks === 0 && coachDietWarn(uid, now);
  const writeBtn = cdietWriteBtn(uid, who, 'warn');
  // Moyenne des jours notés et finis de la semaine (aujourd'hui en cours exclu) : la tendance d'un coup d'œil
  const past = days.filter(d => f.days[d] && !(d === today && stOf(d) === 'today')).map(d => f.days[d]);
  const mean = k => past.reduce((a, x) => a + (Number(x[k]) || 0), 0) / past.length;
  // Avec l'objectif moyen et l'écart (panel du 18/11, tour 3 : « je dois faire le calcul de tête »)
  const gmean = k => { const l = past.filter(x => x.goal?.[k] > 0); return l.length === past.length ? l.reduce((a, x) => a + x.goal[k], 0) / l.length : 0; };
  const vs = (v, g, unit) => `${fmtNum(Math.round(v))}${g ? ` / ${fmtNum(Math.round(g))}` : ''} ${unit}${g && cdietPct(v, g) ? ` (${cdietPct(v, g) > 0 ? '+' : '−'}${Math.abs(cdietPct(v, g))} %)` : ''}`;
  // Moyenne en lignes libellé / valeur, comme le détail d'un jour (panel nutri-final t1 : le paragraphe centré se lisait mal)
  const arow = (label, v, sub) => `
          <div class="cell cdiet__detail"><span class="cell__body"><span class="cell__title">${label}</span>${sub ? `<span class="cell__sub">${esc(sub)}</span>` : ''}</span><span class="cell__value cdiet__val num">${esc(v)}</span></div>`;
  const vsRow = (label, k, unit) => { const v = mean(k), g = gmean(k), pc = g ? cdietPct(v, g) : null;
    return arow(label, `${fmtNum(Math.round(v))}${g ? ` / ${fmtNum(Math.round(g))}` : ''} ${unit}`, pc === null ? '' : cdietGapText(pc)); };
  const avg = past.length >= 2 ? `
          <div class="group cdiet__avg">
          <div class="cell cdiet__detail"><span class="cell__body"><span class="cell__title">${t('cdiet.average')}</span><span class="cell__sub">${t('cdiet.avgSub', { n: past.length })}</span></span></div>
          ${vsRow(t('diet.kcalLabel'), 'kcal', 'kcal')}${vsRow(t('diet.protLabel'), 'p', 'g')}${arow(t('water.title'), cdietL(mean('water')), '')}${past.some(x => x.salt != null) ? arow(t('diet.saltLabel'), `${fmtNum(Math.round(mean('salt') * 10) / 10, 1)} g`, '') : ''}
          </div>` : '';
  return `
        <div class="group-title">${t('cdiet.title')}</div>
        <div class="cdiet">
          <div class="cdiet__head">
            ${nav(1, t('cdiet.prevWeek'), weeks >= DIET_SHARE_WEEKS - 1)}
            <span class="cdiet__range"><span class="cdiet__range-t">${esc(range)}</span><span class="cdiet__count num">${t('cdiet.daysOk', { n: counts.ok })}${counts.part ? ` · ${t('cdiet.partial', { n: counts.part })}` : ''}</span></span>
            ${nav(-1, t('cdiet.nextWeek'), weeks === 0)}
          </div>
          <div class="cdiet__days" role="group" aria-label="${esc(range)}">${dots}</div>
          <p class="cdiet__legend"><span class="cdiet__key">${cdietDotHtml('ok')}${t('cdiet.legOk')}</span> <span class="cdiet__key">${cdietDotHtml('part')}${t('cdiet.legPart')}</span> <span class="cdiet__key">${cdietDotHtml('off')}${t('cdiet.legOff')}</span> <span class="cdiet__key">${cdietDotHtml('none')}${t('cdiet.legNone')}</span> <span class="cdiet__key">${cdietDotHtml('today')}${t('cdiet.legToday')}</span></p>
          <details class="cdiet__rule"><summary>${t('cdiet.ruleTitle')}</summary><p>${t('cdiet.rule', { ok: String(DIET_SHARE_OK_PCT), prot: String(Math.round(DIET_SHARE_PROT_SHARE * 100)), part: String(DIET_SHARE_PART_PCT) })}</p></details>
          ${avg}
          ${warn ? `<div class="group cdiet__warn"><div class="cell"><span class="cell__body"><span class="cell__title">${t('cdiet.warn', { who })}</span></span></div>${writeBtn}</div>` : ''}
          <div class="group cdiet__group">${cdietDetailHtml(f.days[sel] || null, sel, stOf(sel))}
          </div>
        </div>
        <div class="group-foot">${t('cdiet.foot', { who, since })}</div>`;
}

// « Écrire à lea » : la conversation avec l'élève (Messages), un message déjà écrit dans le champ, jamais envoyé seul
// (panel du 18/11 : le coach débutant ne savait pas quoi écrire). Brouillon déjà commencé : gardé tel quel
const CDIET_MSG = {
  warn: who => t('cdiet.msgWarn', { who }),
  share: () => t('cdiet.msgShare', { coach: coachWord('mon', myOwnCoachForm()) }),
};
function cdietWriteBtn(uid, who, kind) {
  if (typeof chatAvailable !== 'function' || !chatAvailable()) return '';
  return `<button class="cell cell--action cdiet__write" data-action="coach-diet-write" data-uid="${esc(uid)}" data-kind="${kind}">${icon('text.bubble', 20)}<span class="cell__body"><span>${t('cdiet.writeTo', { who })}</span><span class="cell__sub">${t('cdiet.writeSub')}</span></span></button>`;
}

registerActions({
  'coach-diet-write': (e, el) => {
    const uid = el.dataset.uid, p = coachStudent(uid), mk = CDIET_MSG[el.dataset.kind];
    if (mk && !chatDrafts[uid]) chatDrafts[uid] = mk(p ? personName(p) : '');
    navigate(makeRoute('coach-chat', uid));
  },
  'coach-diet-day': (e, el) => { const f = coachDietOf(el.dataset.uid); f.sel = el.dataset.day; haptic('light'); render(); },
  'coach-diet-week': (e, el) => {
    const f = coachDietOf(el.dataset.uid);
    f.weeks = Math.min(DIET_SHARE_WEEKS - 1, Math.max(0, (f.weeks | 0) + Number(el.dataset.dir)));
    f.sel = null;
    render();
  },
});
