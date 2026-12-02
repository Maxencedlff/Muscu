// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : onglet Nutrition de la fiche (#/eleve/<id>/nutrition ; docs/COACH_WEB.md, vague 4 ;
//  maquette 5-nutrition)
//
//  - Plan diète envoyé à l'élève (coach_student_programmes : ce que j'ai envoyé ; serveur d'avant : mon plan gardé sur
//    mon compte), ses objectifs, la date d'envoi et s'il l'a ouvert.
//  - Semaine cochée, seulement si l'élève partage « Suivi de ma diète » (coach_student_diet) : 7 pastilles (suivi,
//    partiel, pas suivi, rien de noté), le détail d'un jour (repas cochés, avec les aliments du plan), calories et
//    macros face à l'objectif, eau, sel, moyennes de la semaine. Sans partage : rien d'autre que l'endroit où l'activer.
//  - Envoi : un de mes plans (coachDietPayload, comme l'app ; l'élève doit avoir accepté les plans de son coach).
//  - Modifier le plan reçu par l'élève, ou en créer un : l'éditeur des plans diète (js/desk/diet-editor.js), dans
//    l'onglet (#/eleve/<id>/nutrition/edit, …/new, …/<plan>), avec la recherche Ciqual.
// ═══════════════════════════════════════════════════════════
'use strict';

const nt = { id: null, loading: false, kind: null, via: null, diets: [], back: 0, sel: null, busy: false, at: 0 };

async function deskNtOpen(id, { force = false } = {}) {
  if (!force && nt.id === id && (nt.loading || Date.now() - nt.at < DESK_REFRESH_MS)) return;
  if (nt.id !== id) Object.assign(nt, { back: 0, sel: null });
  Object.assign(nt, { id, loading: true, kind: null, diets: [], at: Date.now() });
  deskRender();
  const [sent, doc] = await Promise.all([deskLoadSentProgs(id), deskDoc()]);
  if (nt.id !== id) return;
  nt.loading = false;
  if (sent.ok) { nt.via = 'sent'; nt.diets = sent.data.diets; }
  else if (sent.kind === 'missing') {
    nt.via = 'doc';
    const st = deskChatRow(id)?.st, plans = doc.data?.dietPlans || {};
    nt.diets = (st?.sent || []).filter(x => isDietSentId(x.id)).sort((a, b) => b.sentAt - a.sentAt).map(x => {
      const planId = Object.keys(plans).find(k => dietSentId(k) === x.id && !plans[k].archived);
      return planId ? { id: x.id, sentAt: x.sentAt, seen: x.seen, data: plans[planId] } : null;
    }).filter(Boolean);
  } else if (sent.kind === 'signed_out') return deskEndSession();
  else nt.kind = sent.kind;
  deskRender();
}

const deskNtL = ml => `${fmtNum(Math.round(ml / 100) / 10, 1)} L`;
const deskNtPctTxt = (v, goal) => (goal ? t('sited.pct', { v: String(Math.round(v / goal * 100)) }) : '');

// Barre de progression en SVG (la CSP refuse les styles en ligne) : couleur neutre, jamais l'orange des actions
function deskNtBar(pct) {
  const w = Math.max(0, Math.min(100, pct || 0));
  return `<svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="bar-b" width="100" height="6" rx="3"/><rect class="bar-f" width="${w}" height="6" rx="3"/></svg>`;
}

function deskNtPlanHtml(r) {
  const p = nt.diets[0] || null;
  const base = `#/eleve/${encodeURIComponent(r.id)}/nutrition`;
  const btn = `<div class="ck-acts nt-acts">${p ? `<a class="btn tint" href="${base}/edit" data-dt="edit-sent">${deskIcon('pen', 'sm')}${esc(t('sited.ntEditPlan'))}</a>` : ''}
    <a class="btn" href="${base}/new" data-dt="new-for">${deskIcon('plus', 'sm')}${esc(t('diet.createPlan'))}</a>
    <button type="button" class="btn" data-nt="send" ${nt.busy ? 'disabled aria-busy="true"' : ''}>${deskIcon('send', 'sm')}${esc(t('sited.ntSendMine'))}</button></div>`;
  if (!p) {
    return `<div class="head nt-head"><div class="grow"><h2 class="ed-t">${esc(t('sited.ntPlanTitle'))}</h2><div class="sub">${esc(t('sited.ntNoPlanSent', { name: r.name }))}</div></div>${btn}</div>`;
  }
  const line = [deskNtPlanHead(p.data), t('sited.sentOn', { date: fmtDate(p.sentAt, 'short') }), p.seen ? t('sited.seenBy', { name: r.name }) : t('sited.notOpened')].filter(Boolean).join(' · ');
  // Repas du plan loin de son objectif (plan sur un jour) : dit une fois, avec où le corriger
  const k = p.data.days?.mode ? null : deskNtDayKcal(p.data);
  const gapNote = k?.gap ? t(k.gap < 0 ? 'sited.ntGapUnder' : 'sited.ntGapOver', { v: fmtNum(Math.abs(k.gap)) }) : '';
  return `<div class="head nt-head"><div class="grow"><h2 class="ed-t">${esc(t('sited.ntPlanNamed', { name: dietPlanNameShown(p.data) }))}</h2><div class="sub" id="nt-plan-line">${esc(line)}</div></div>${btn}</div>
    ${gapNote ? `<p class="gfoot pg-note warn" id="nt-plan-gap">${esc(gapNote)}</p>` : ''}
    ${nt.via === 'doc' ? `<p class="gfoot pg-note">${esc(t('sited.ntViaDoc'))}</p>` : ''}
    ${p.data.consigne ? `<p class="gfoot pg-note">${esc(t('sited.ntConsigne', { text: p.data.consigne }))}</p>` : ''}`;
}

function deskNtHtml(r, d) {
  // …/nutrition/<edit | new | plan> : l'éditeur des plans diète, dans l'onglet (js/desk/diet-editor.js)
  if (deskRoute().part) return deskDtFrameHtml(r);
  if (nt.id !== r.id || nt.loading) return `<div class="empty" role="status">${esc(t('sited.ntLoading'))}</div>`;
  if (nt.kind) return `<div class="empty" role="alert">${esc(deskErrorText(nt.kind))}<br><button type="button" class="btn tint" data-nt="retry">${esc(t('common.retry'))}</button></div>`;
  const plan = deskNtPlanHtml(r);
  if (d.loading || !d.weeks) return `${plan}<div class="empty" role="status">${esc(t('sited.ntLoadingWeek'))}</div>`;
  const diet = d.diet;
  if (!diet) return `${plan}<div class="empty">${t('sited.ntNoServer')}</div>`;
  if (!diet.shared) {
    return `${plan}<div class="empty"><b>${esc(t('sited.ntNotShared', { name: r.name }))}</b><br>${esc(t('sited.ntNotSharedHow', { name: r.name, myCoach: coachWord('mon') }))}</div>`;
  }
  const now = d.now || Date.now();
  const days = deskNtWeek(diet, nt.back, now);
  const firstDay = days[0].ts;
  const sel = days.find(x => x.day === nt.sel) || [...days].reverse().find(x => x.status !== 'future' && x.x) || days.find(x => x.status !== 'future') || days[0];
  const pdata = nt.diets[0]?.data || null;
  const word = { ok: t('sited.stOk'), part: t('sited.stPart'), off: t('sited.stOff'), none: t('sited.stNone'), today: t('sited.stToday'), future: t('sited.stFuture') };
  const dot = s => (s === 'future' ? '<i class="f"></i>' : `<i class="${{ ok: 's', part: 'p', off: 'n', none: 'z', today: 'c' }[s]}"></i>`);
  const strip = `<div class="group nt-days" role="radiogroup" aria-label="${esc(t('sited.ntDaysAria'))}">${days.map(x => `<button type="button" role="radio" class="nt-day${x.day === sel.day ? ' on' : ''}" aria-checked="${x.day === sel.day}" data-nt="day" data-v="${x.day}" ${x.status === 'future' ? 'aria-disabled="true"' : ''}
      aria-label="${esc(t('sited.pair', { a: deskCap(fmtDate(x.ts, 'day')), b: word[x.status] }))}"><span class="t2">${x.dow}</span><b class="tnum">${x.num}</b><span class="dp big">${dot(x.status)}</span></button>`).join('')}</div>
    <div class="legend"><span><span class="dp"><i class="s"></i></span> ${esc(word.ok)}</span><span><span class="dp"><i class="p"></i></span> ${esc(word.part)}</span><span><span class="dp"><i class="n"></i></span> ${esc(word.off)}</span><span><span class="dp"><i class="z"></i></span> ${esc(word.none)}</span></div>`;
  const wk = `<div class="nt-tools"><div class="wksel group"><button type="button" class="btn link ic" data-nt="older" ${nt.back >= DESK_NT_WEEKS - 1 ? 'aria-disabled="true"' : ''} aria-label="${t('sited.ntPrevWeek')}">${deskIcon('back', 'sm')}</button>
      <span class="lab" aria-live="polite"><b>${esc(t('sited.weekN', { n: deskIsoWeek(firstDay) }))}</b> <small class="muted">${esc(deskWeekRange(deskDayStart(firstDay)))}</small></span>
      <button type="button" class="btn link ic" data-nt="newer" ${nt.back === 0 ? 'aria-disabled="true"' : ''} aria-label="${esc(t('sited.ntNextWeek'))}">${deskIcon('chevron', 'sm')}</button></div>
      <span class="muted">${esc(deskNtWeekText(days))}</span></div>`;
  const x = sel.x, title = deskCap(fmtDate(sel.ts, 'day'));
  const pday = deskNtPlanDay(pdata, x, sel.ts);
  const meals = deskNtMeals(x, pday);
  const head = [title, x?.kind ? DESK_NT_KIND[x.kind] : '', word[sel.status].toLowerCase()].filter(Boolean).join(' · ');
  const mealsHtml = !x ? `<div class="group"><div class="row"><span class="grow muted">${t(sel.status === 'today' ? 'sited.ntNothingToday' : 'sited.ntNothingDay')}</span></div></div>`
    : meals.length ? `<ul class="group" aria-labelledby="h-nt-day">${meals.map(m => `<li><div class="row nt-meal"><span class="${m.ok ? 'green' : 'faint'} nt-ck" aria-hidden="true">${m.ok ? deskIcon('check') : '…'}</span>
        <span class="grow"><b>${esc(dietNameShown(m.name))}</b>${m.items ? `<span class="t2 blk">${esc(m.items)}</span>` : ''}</span>${m.kcal !== null ? `<span class="v num">${esc(fmtNum(m.kcal))} kcal</span>` : ''}<span class="v nt-st ${m.ok ? 'green' : 'warn'}">${esc(t(m.ok ? 'sited.ntChecked' : 'sited.ntNotChecked'))}</span></div></li>`).join('')}</ul>`
      : `<div class="group"><div class="row"><span class="grow muted">${esc(t('sited.ntNoMeals'))}</span></div></div>`;
  // Deux chiffres, chacun nommé : ce que prévoit le plan pour les repas cochés, ce que l'élève a noté (aliments
  // remplacés ou ajoutés compris, que le coach ne voit pas)
  const ck = x ? deskNtCheckedKcal(meals) : null;
  const eatGap = ck && x.kcal > 0 && Math.abs(x.kcal - ck.kcal) > ck.kcal * 0.1 ? x.kcal - ck.kcal : null;
  const ckHtml = ck ? `<div class="gfoot" id="nt-ck-kcal"><b>${esc(t('sited.ntCheckedKcal', { kcal: fmtNum(ck.kcal) }))}</b>${eatGap !== null
    ? ` ${esc(t(eatGap > 0 ? 'sited.ntEatMore' : 'sited.ntEatLess', { name: r.name, kcal: fmtNum(x.kcal), d: fmtNum(Math.abs(eatGap)) }))}` : ''}</div>` : '';
  const left = `<div class="nt-main">${wk}${strip}<h3 class="gh gap" id="h-nt-day">${esc(head)}</h3>${mealsHtml}${ckHtml}
    <div class="gfoot">${esc(t('sited.ntChecksFoot', { name: r.name }))}</div></div>`;
  const macros = deskNtMacros(x);
  const gap = x ? dietShareGap(x) : null;
  const unit = m => (m.unit === 'g' ? ' g' : ' kcal');
  const dayPanel = x ? `<section class="gblock" aria-labelledby="h-nt-mac"><h3 class="gh" id="h-nt-mac">${esc(t('sited.ntLoggedBy', { day: title, name: r.name }))}</h3><ul class="group mac" aria-labelledby="h-nt-mac">
      ${macros.map(m => `<li><div class="row blk-row"><div class="mac-l"><span class="grow">${esc(m.label)}${m.key === 'kcal' && gap !== null ? ` <span class="muted sm-t">${esc(t('sited.pct', { v: `${gap > 0 ? '+' : gap < 0 ? '−' : '±'}${Math.abs(gap)}` }))}</span>` : m.pct !== null ? ` <span class="muted sm-t">${esc(t('sited.pct', { v: String(m.pct) }))}</span>` : ''}</span>
        <span class="num"><span class="strong">${esc(`${fmtNum(m.v)}${unit(m)}`)}</span>${m.goal ? ` <span class="muted">${esc(t('sited.goalV', { v: `${fmtNum(m.goal)}${unit(m)}` }))}</span>` : ''}</span></div>${m.goal ? deskNtBar(m.pct) : ''}</div></li>`).join('')}
      <li><div class="row">${deskIcon('water', 'sm')}<span class="grow">${esc(t('nutri.water'))}</span><span class="v num"><span class="strong">${esc(deskNtL(x.water))}</span>${x.waterGoal ? ` <span class="muted">${esc(t('sited.goalV', { v: deskNtL(x.waterGoal) }))}</span>` : ''}</span></div></li>
      ${x.salt !== null ? `<li><div class="row"><span class="grow">${esc(t('nutri.salt'))}</span><span class="v num"><span class="strong">${esc(fmtNum(x.salt, 1))} g</span>${x.saltMax ? ` <span class="muted">${esc(t('sited.atMostV', { v: `${fmtNum(x.saltMax, 1)} g` }))}</span>` : ''}</span></div></li>` : ''}
    </ul></section>` : '';
  const av = deskNtAverages(days);
  const avPanel = av ? `<section class="gblock" aria-labelledby="h-nt-av"><h3 class="gh" id="h-nt-av">${esc(t('sited.ntWeekAvg', { n: deskIsoWeek(firstDay) }))} <span class="r muted">${esc(t('sited.ntDaysLogged', { n: av.n }))}</span></h3><ul class="group" aria-labelledby="h-nt-av">
      <li><div class="row"><span class="grow">${esc(t('nutri.kcalLabel'))}${av.gap !== null ? ` <span class="muted sm-t">${esc(t('sited.pct', { v: `${av.gap > 0 ? '+' : av.gap < 0 ? '−' : '±'}${Math.abs(av.gap)}` }))}</span>` : ''}</span><span class="v num"><span class="strong">${esc(`${fmtNum(av.kcal)} kcal`)}</span>${av.goalKcal ? ` <span class="muted">${esc(t('sited.goalV', { v: `${fmtNum(av.goalKcal)} kcal` }))}</span>` : ''}</span></div></li>
      <li><div class="row"><span class="grow">${esc(t('nutri.protein'))}${av.goalP ? ` <span class="muted sm-t">${esc(deskNtPctTxt(av.p, av.goalP))}</span>` : ''}</span><span class="v num"><span class="strong">${esc(fmtNum(av.p))} g</span>${av.goalP ? ` <span class="muted">${esc(t('sited.goalV', { v: `${fmtNum(av.goalP)} g` }))}</span>` : ''}</span></div></li>
      ${av.water !== null ? `<li><div class="row"><span class="grow">${esc(t('nutri.water'))}${av.waterGoal ? ` <span class="muted sm-t">${esc(deskNtPctTxt(av.water, av.waterGoal))}</span>` : ''}</span><span class="v num"><span class="strong">${esc(fmtNum(av.water, 1))} L</span>${av.waterGoal ? ` <span class="muted">${esc(t('sited.goalV', { v: `${fmtNum(av.waterGoal, 1)} L` }))}</span>` : ''}</span></div></li>` : ''}
      ${av.salt !== null ? `<li><div class="row"><span class="grow">${esc(t('nutri.salt'))}</span><span class="v num"><span class="strong">${esc(fmtNum(av.salt, 1))} g</span>${av.saltMax ? ` <span class="muted">${esc(t('sited.atMostV', { v: `${fmtNum(av.saltMax, 1)} g` }))}</span>` : ''}</span></div></li>` : ''}
    </ul><div class="gfoot">${esc(t('sited.ntRules', { ok: String(DIET_SHARE_OK_PCT), p: String(Math.round(DIET_SHARE_PROT_SHARE * 100)), part: String(DIET_SHARE_PART_PCT) }))}</div></section>` : '';
  const write = sel.status !== 'future' ? `<a class="btn tint wide gap-t" href="#/eleve/${encodeURIComponent(r.id)}/messages" data-nt="write" data-v="${sel.day}">${deskIcon('messages', 'sm')}${esc(t('sited.ntWrite', { name: r.name, day: isEn() ? new Date(sel.ts).toLocaleDateString(LOCALE, { weekday: 'long' }) : fmtDate(sel.ts, 'day').split(' ')[0] }))}</a>` : '';
  return `${plan}<div class="cols nut">${left}<div class="side-panel nt-side">${dayPanel}${avPanel}${write}</div></div>`;
}

// ── Gestes ──────────────────────────────────────────────────

async function deskNtSend(id) {
  if (nt.busy) return;
  const name = deskChatRow(id)?.name || t('sited.yourClient');
  const doc = await deskDoc();
  const ids = doc.data ? coachSendableDiets(doc.data) : [];
  if (!ids.length) {
    deskToast(doc.kind ? deskErrorText(doc.kind) : t('sited.ntNoPlans'));
    return;
  }
  const plans = doc.data.dietPlans;
  const sentIds = new Set(nt.diets.map(x => x.id));
  const choice = await deskChoose({ title: t('sited.ntSendTitle'), text: t('sited.ntSendText', { name }),
    options: ids.map(k => [k, dietPlanNameShown(plans[k]), [deskNtPlanLine(plans[k]), sentIds.has(dietSentId(k)) ? t('sited.ntAlreadySent') : ''].filter(Boolean).join(' · ')]), ok: t('sited.send') });
  if (!choice) return;
  const v = coachDietPayload(doc.data, choice);
  if (!v.ok) { deskToast(coachErrorText(v.kind)); return; }
  nt.busy = true; deskRender();
  const r = await deskSendProg(id, v.progId, v.data);
  nt.busy = false;
  if (!r.ok) { if (r.kind === 'signed_out') return deskEndSession(); deskToast(coachErrorText(r.kind)); deskRender(); return; }
  deskToast(t('sited.ntSent', { name: dietPlanNameShown(v.data.diet), who: name }));
  await deskNtOpen(id, { force: true });
  deskRefresh({ force: true });
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-nt]');
  if (!el) return;
  const route = deskRoute();
  if (route.tab !== 'nutrition' || el.getAttribute('aria-disabled') === 'true') { if (el.getAttribute('aria-disabled') === 'true') e.preventDefault(); return; }
  const a = el.dataset.nt;
  if (a === 'retry') deskNtOpen(route.id, { force: true });
  else if (a === 'send') deskNtSend(route.id);
  else if (a === 'day') { nt.sel = el.dataset.v; deskRender(); document.querySelector(`[data-nt="day"][data-v="${el.dataset.v}"]`)?.focus(); }
  else if (a === 'older' || a === 'newer') {
    nt.back = Math.max(0, Math.min(DESK_NT_WEEKS - 1, nt.back + (a === 'older' ? 1 : -1))); nt.sel = null; deskRender(); document.querySelector(`[data-nt="${a}"]`)?.focus();
  } else if (a === 'write') {
    // Brouillon du message, rien n'est envoyé : le coach le complète dans l'onglet Messages
    const ts = new Date(`${el.dataset.v}T12:00:00`).getTime();
    if (!ms.drafts[route.id]) ms.drafts[route.id] = t('sited.ntDraftAbout', { day: fmtDate(ts, 'day') });
    setTimeout(() => { const box = document.getElementById('chat-in'); if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } }, 0);
  }
});
