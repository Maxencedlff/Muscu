// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : fiche d'un élève, onglet « Semaines » (docs/COACH_WEB.md, maquette 2-fiche-semaines)
//
//  Un tableau semaine par semaine avec ce que l'élève partage déjà avec son coach : poids (pesées partagées),
//  séances faites, volume, records, diète et eau (suivi de la diète partagé), mensurations partagées. Les défis ne
//  sont pas partagés avec le coach (docs/DEFIS.md) : le pied du tableau le dit. Courbe du poids sur 90 jours, puis
//  « Charges par exercice » (js/desk/loads.js, la même courbe que l'app iPhone).
//  Colonnes en plus (vague 2) : les suivis échelle, nombre ou automatiques du bilan le plus récent de l'élève, avec
//  la valeur du bilan dont la période tombe dans la semaine (deskCkWeekColumns, deskCkWeekValues).
//  Pas, sommeil et cardio (vague 3) : trois colonnes seulement si l'élève les partage (health.shared), moyennes de la
//  semaine sur les jours relevés (deskHealthWeek) ; sinon une phrase dans le pied du tableau ; serveur d'avant : rien.
//  Onglet « Bilans » : js/desk/review.js ; vague 4 : « Programme » (js/desk/programme.js), « Nutrition »
//  (js/desk/nutrition.js), « Messages » (js/desk/messages.js).
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_TABS = [['weeks', t('site.student.tabWeeks')], ['checkins', t('site.student.tabCheckins')], ['programme', t('site.student.tabProgram')], ['nutrition', t('site.student.tabNutrition')], ['messages', t('site.student.tabMessages')]];

// Une décimale toujours (« 62,0 », « 71,0 ») : les colonnes s'alignent
const DESK_NF1 = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const deskKg = v => DESK_NF1.format(v);
const deskSigned = (v, unit = '') => (v === null || v === undefined ? '' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${DESK_NF1.format(Math.abs(v))}${unit}`);
// Couleur d'un écart de poids : neutre (le sens voulu dépend de la phase, l'app ne le devine pas)
const deskNa = `<span class="faint" aria-label="${t('site.student.noData')}">—</span>`;

// Case Pas, Sommeil ou Cardio : valeur, nombre de jours comptés (title et lecteurs d'écran), « — » sans valeur
function deskHealthTd(kind, w) {
  const c = deskHealthCell(kind, w.health?.[kind] || null);
  return c ? `<td title="${esc(c.title)}">${esc(c.text)}${c.small ? `<small aria-hidden="true">${esc(c.small)}</small>` : ''}<span class="sr"> ${esc(c.sr)}</span></td>` : `<td>${deskNa}</td>`;
}

function deskWeekRowHtml(w, cols, ctx, ckCols = [], ckReq = null, hCols = []) {
  const name = `<b class="wn">${t('site.student.weekShort', { n: String(w.week) })}</b>${w.current ? ` <span class="tag">${t('site.student.current')}</span>` : ''}<small>${esc(w.range)}${w.phase ? ` · ${esc(w.phase)}` : ''}</small>`;
  const weight = !ctx.weightShared ? deskNa : w.weight ? `${deskKg(w.weight.avg)}${w.weight.delta !== null ? `<small>${esc(deskSigned(w.weight.delta))}</small>` : ''}` : deskNa;
  const vol = w.volume ? `${fmtNum(Math.round(w.volume / 10) / 100, 2)} t` : deskNa;
  const rec = w.records ? `<span class="gold-t">${deskIcon('trophy', 'xs gold')} ${w.records}</span>` : '<span class="faint">0</span>';
  const diet = !ctx.dietShared ? deskNa : w.diet && w.diet.noted ? `${t('site.student.ofN', { a: String(w.diet.ok), b: String(w.diet.noted) })}${w.diet.kcal ? `<small>${esc(fmtNum(w.diet.kcal))} kcal</small>` : ''}` : deskNa;
  const water = !ctx.dietShared ? deskNa : w.water !== null ? `${deskKg(w.water)} L` : deskNa;
  const ms = cols.map(k => `<td>${w.measures[k] !== undefined ? esc(deskKg(w.measures[k])) : deskNa}</td>`).join('');
  const ckv = ckCols.length ? deskCkWeekValues(w, ckReq, ckCols) : {};
  const ck = ckCols.map(c => `<td>${ckv[c.key] ? esc(ckv[c.key].text) : deskNa}</td>`).join('');
  const hl = hCols.map(([k]) => deskHealthTd(k, w)).join('');
  return `<tr class="${w.current ? 'cur' : ''}"><th scope="row">${name}</th><td>${weight}</td><td>${w.sessions || '<span class="faint">0</span>'}</td><td>${vol}</td><td>${rec}</td><td>${diet}</td><td>${water}</td>${hl}${ms}${ck}</tr>`;
}

function deskChartHtml(chart, weights) {
  if (!weights?.shared) return `<div class="group"><div class="row"><div class="grow muted">${t('site.student.weightNotShared', { coach: esc(coachWord('mon')) })}</div></div></div>`;
  if (!chart) return `<div class="group"><div class="row"><div class="grow muted">${t('site.student.chartTooFew')}</div></div></div>`;
  const pts = chart.points.map(p => `${p.x},${p.y}`).join(' ');
  return `<figure class="group chart"><svg viewBox="0 0 ${chart.w} ${chart.h}" role="img" aria-label="${esc(chart.desc)}">
    ${chart.ticks.map(t => `<line class="gl" x1="4" x2="${chart.right}" y1="${t.y}" y2="${t.y}"/><text class="ax" x="${chart.right + 4}" y="${t.y + 3.5}">${esc(fmtNum(t.kg, 1))}</text>`).join('')}
    ${chart.labels.map(l => `<text class="ax" x="${l.x}" y="${chart.h - 5}" text-anchor="${l.anchor}">${esc(l.text)}</text>`).join('')}
    <polyline class="ln" points="${pts}"/>
    ${chart.points.map((p, i) => `<circle class="pt${i === chart.points.length - 1 ? ' last' : ''}" cx="${p.x}" cy="${p.y}" r="${i === chart.points.length - 1 ? 3.2 : 2}"/>`).join('')}
  </svg></figure><div class="gfoot">${t('site.student.chartFoot', { count: esc(t('site.dash.weighIns', { n: chart.n })), delta: esc(deskSigned(chart.delta, ' kg')), date: esc(fmtDate(chart.first.date, 'short')) })}</div>`;
}

const DESK_TAB_PATH = { weeks: '', checkins: '/bilans', programme: '/programme', nutrition: '/nutrition', messages: '/messages' };

// tab : 'weeks' (Semaines), 'checkins' (Bilans), 'programme', 'nutrition' ou 'messages'
function deskStudentHtml(d, ui, tab = 'weeks') {
  const r = d.row;
  if (!r) return `<div class="crumb"><a href="#/">${deskIcon('back', 'xs')}${t('site.dash.title')}</a></div><div class="empty">${t('site.student.gone')}</div>`;
  const base = `#/eleve/${encodeURIComponent(r.id)}`;
  const badge = (k) => k === 'checkins' && r.ckToAnswer ? ` <span class="badge" aria-label="${esc(t('site.student.ckBadge', { n: r.ckToAnswer }))}">${r.ckToAnswer}</span>`
    : k === 'messages' && r.unread ? ` <span class="badge" aria-label="${esc(t('site.student.unreadBadge', { n: r.unread }))}">${r.unread}</span>` : '';
  const tabs = DESK_TABS.map(([k, l]) => `<a role="tab" href="${base}${DESK_TAB_PATH[k]}" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" id="tab-${k}"${tab === k ? ` aria-controls="panel-${k}"` : ''}>${esc(l)}${badge(k)}</a>`).join('');
  const sinceTxt = r.st.since ? t('site.student.since', { date: fmtDate(Date.parse(r.st.since), 'short') }) : '';
  const sub = [r.phase?.text, sinceTxt].filter(Boolean).join(' · ');
  const head = `<div class="crumb"><a href="#/">${deskIcon('back', 'xs')}${t('site.dash.title')}</a></div>
  <div class="head st-head">${deskAvatar(r.name, 'lg')}<div class="grow"><h1>${esc(r.name)}</h1><div class="sub">${esc(sub)}</div></div>
    <div class="head-btns">${tab === 'messages' ? '' : `<a class="btn" href="${base}/messages">${deskIcon('messages', 'sm')}${t('site.student.write')}</a>`}
      ${deskVisioBtnHtml(r)}<button type="button" class="btn tint" data-pg="send-mine">${deskIcon('send', 'sm')}${t('site.student.sendProgram')}</button></div></div>
  ${deskVisioPlanHtml(r)}<div class="tabs"><div class="seg" role="tablist" aria-label="${t('site.student.tabsLabel', { name: esc(r.name) })}">${tabs}</div></div>`;
  if (tab === 'messages') return `${head}<div role="tabpanel" id="panel-messages" aria-labelledby="tab-messages">${deskStudentMessagesHtml(r.id)}</div>`;
  if (tab === 'programme') return `${head}<div role="tabpanel" id="panel-programme" aria-labelledby="tab-programme">${deskPgHtml(r)}</div>`;
  if (tab === 'nutrition') return `${head}<div role="tabpanel" id="panel-nutrition" aria-labelledby="tab-nutrition">${deskNtHtml(r, d)}</div>`;
  if (tab === 'checkins') {
    const body = d.loading ? `<div class="empty" role="status">${t('site.student.loadingCk')}</div>` : d.error ? `<div class="empty" role="alert">${esc(deskErrorText(d.error))}<br><button type="button" class="btn tint" data-action="reload">${t('common.retry')}</button></div>` : deskRvPanelHtml(d, r);
    return `${head}<div role="tabpanel" id="panel-checkins" aria-labelledby="tab-checkins">${body}</div>`;
  }
  if (d.loading) return `${head}<div class="empty" role="status">${t('site.student.loadingWeeks')}</div>`;
  if (d.error) return `${head}<div class="empty" role="alert">${esc(deskErrorText(d.error))}<br><button type="button" class="btn tint" data-action="reload">${t('common.retry')}</button></div>`;
  const w = d.weeks.slice(0, ui.weeks);
  const cols = deskMeasureColumns(d.measures);
  const ctx = { weightShared: !!d.weights?.shared, dietShared: !!d.diet?.shared };
  const ckCols = d.checkins ? deskCkWeekColumns(d.checkins) : [];
  const hCols = deskHealthColumns(d.health);
  const s = deskStudentStats(d.weeks, d.weights, d.now);
  const waist = deskMeasureSummary(d.measures).find(m => m.key === 'waist') || deskMeasureSummary(d.measures)[0] || null;
  const stats = `<div class="stats" aria-label="${t('site.student.glance')}">
    <div class="stat"><span class="l">${deskIcon('weight', 'xs')}${t('site.student.avgWeight')}</span>${s.weight ? `<b>${deskKg(s.weight.avg)}<small>kg</small></b><span class="d muted">${s.weight.delta !== null ? t('site.student.inOneWeek', { delta: esc(deskSigned(s.weight.delta, ' kg')) }) : t('site.student.noWeighPrev')}</span>` : `<b class="faint">—</b><span class="d muted">${ctx.weightShared ? t('site.student.noWeigh7') : t('site.student.notSharedM')}</span>`}</div>
    <div class="stat"><span class="l">${deskIcon('programmes', 'xs')}${t('site.student.sessions')}</span><b>${s.sessions}</b><span class="d muted">${t('site.student.thisWeek')}</span></div>
    <div class="stat"><span class="l">${deskIcon('diet', 'xs')}${t('site.student.dietOk')}</span>${s.diet ? `<b>${s.diet.ok}<small>${t('site.student.daysOf7')}</small></b><span class="d muted">${t('site.student.weekN', { n: String(s.diet.week) })}</span>` : `<b class="faint">—</b><span class="d muted">${ctx.dietShared ? t('site.dash.dietNone') : t('site.student.notSharedF')}</span>`}</div>
    <div class="stat"><span class="l">${deskIcon('water', 'xs')}${t('site.student.water')}</span>${s.water !== null ? `<b>${deskKg(s.water)}<small>${t('site.student.lPerDay')}</small></b><span class="d muted">${t('site.student.lastWeek')}</span>` : `<b class="faint">—</b><span class="d muted">${ctx.dietShared ? t('site.dash.dietNone') : t('site.student.notSharedF')}</span>`}</div>
    <div class="stat"><span class="l">${deskIcon('trophy', 'xs')}${t('site.student.records')}</span><b>${s.records}</b><span class="d muted">${t('site.student.in4Weeks')}</span></div>
    <div class="stat"><span class="l">${deskIcon('tape', 'xs')}${esc(waist ? waist.label : t('site.student.measures'))}</span>${waist ? `<b>${deskKg(waist.cm)}<small>cm</small></b><span class="d muted">${waist.delta !== null ? t('site.student.sinceDelta', { delta: esc(deskSigned(waist.delta)), date: esc(fmtDate(waist.from, 'short')) }) : t('site.student.onDate', { date: esc(fmtDate(waist.at, 'short')) })}</span>` : `<b class="faint">—</b><span class="d muted">${d.measures?.shared ? t('site.student.noMeasure') : t('site.student.notSharedFP')}</span>`}</div>
  </div>`;
  const table = `<div class="group tscroll" tabindex="0" role="region" aria-label="${t('site.student.weekByWeek')}"><table class="wk">
    <caption class="sr">${t('site.student.tableCaption')}</caption>
    <thead><tr><th scope="col">${t('site.student.colWeek')}</th><th scope="col">${t('site.student.colWeight')}</th><th scope="col">${t('site.student.sessions')}</th><th scope="col">${t('site.student.colVolume')}</th><th scope="col">${t('site.student.records')}</th><th scope="col">${t('site.student.colDiet')}</th><th scope="col">${t('site.student.water')}</th>${hCols.map(([, l, u]) => `<th scope="col">${esc(l)}<small>${esc(u)}</small></th>`).join('')}${cols.map(k => `<th scope="col">${esc(bodyMeasureLabel(k))} (cm)</th>`).join('')}${ckCols.map(c => `<th scope="col" class="ckh">${esc(c.head)}</th>`).join('')}</tr></thead>
    <tbody>${w.map(x => deskWeekRowHtml(x, cols, ctx, ckCols, d.checkins, hCols)).join('')}</tbody></table></div>
    <p class="tscroll-hint" id="wk-hint" hidden>${deskIcon('chevron', 'xs')}${t('site.student.moreCols')}</p>
    ${ui.weeks < d.weeks.length ? `<button type="button" class="btn link more" data-action="more-weeks">${t('site.student.moreWeeks')}</button>` : ''}
    <div class="gfoot">${t('site.student.footFill', { name: esc(r.name), health: hCols.length ? t('site.student.footFillHealth') : '' })} ${t('site.student.footRules')}${hCols.length ? ` ${t('site.student.footHealth')}` : ''}${deskHealthStale(d.health, d.now) ? ` <span class="h-stale">${t('site.student.footStale', { date: esc(fmtDate(deskHealthStale(d.health, d.now), 'short')) })}</span>` : ''} ${t('site.student.footChallenges', { coach: esc(coachWord('le')) })}${d.health && d.health.shared === false ? ` <span class="h-off">${t('site.student.footOff', { name: esc(r.name), coach: esc(coachWord('mon')) })}</span>` : ''}${ckCols.length ? ` ${t('site.student.footCk')}` : ''}</div>`;
  const panel = `<div class="side-panel">
    <section class="gblock" aria-labelledby="h-chart"><h2 class="gh" id="h-chart">${t('site.student.dailyWeight')} <span class="r muted">${t('site.student.days90')}</span></h2>${deskChartHtml(d.chart, d.weights)}</section>
    ${deskLoadsHtml(r, d.loads)}
    <section class="gblock" aria-labelledby="h-meas"><h2 class="gh" id="h-meas">${t('site.student.measures')}</h2>${d.measures?.shared && deskMeasureSummary(d.measures).length
      ? `<div class="group">${deskMeasureSummary(d.measures).map(m => `<div class="row"><div class="grow">${esc(m.label)}</div><div class="v num"><span class="strong">${esc(fmtNum(m.cm, 1))} cm</span>${m.delta !== null ? ` <span class="muted">${esc(deskSigned(m.delta))}</span>` : ''}</div></div>`).join('')}</div><div class="gfoot">${t('site.student.measuresFoot')}</div>`
      : `<div class="group"><div class="row"><div class="grow muted">${d.measures?.shared ? t('site.student.noMeasureShared') : t('site.student.measuresNotShared')}</div></div></div>`}</section>
  </div>`;
  return `${head}<div role="tabpanel" id="panel-weeks" aria-labelledby="tab-weeks">${stats}<div class="cols wkc"><div class="tbl-col"><h2 class="gh">${t('site.student.weekByWeek')}</h2>${table}</div>${panel}</div></div>`;
}

// Tableau plus large que son cadre (beaucoup de colonnes partagées) : la colonne Semaine reste collée à gauche (CSS) et
// une ligne dit qu'il y a d'autres colonnes à droite, tant que le coach n'a pas défilé jusqu'au bout. Appelée après
// chaque rendu (deskPaint), au redimensionnement et au défilement du tableau.
function deskTableHints(root = document) {
  root.querySelectorAll('.tscroll').forEach(el => {
    const more = el.scrollWidth - el.clientWidth > 1;
    el.classList.toggle('more', more);
    const hint = el.nextElementSibling?.classList.contains('tscroll-hint') ? el.nextElementSibling : null;
    if (hint) hint.hidden = !more || el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
  });
}
window.addEventListener('resize', () => deskTableHints());
document.addEventListener('scroll', e => { if (e.target?.classList?.contains('tscroll')) deskTableHints(); }, true);
