// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : tableau de bord « Élèves » (docs/COACH_WEB.md, maquette 1-tableau-de-bord)
//
//  Liste réelle des élèves (deskStudentRows), ceux qui demandent une action en tête ; pastilles des 7 derniers jours
//  (séances, diète partagée) ; recherche (touche /) ; segments ; code d'invitation. J / K passent d'un élève à l'autre,
//  Entrée ouvre sa fiche (c'est un lien).
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_DIET_WORDS = { ok: t('site.dash.dietOk'), part: t('site.dash.dietPart'), off: t('site.dash.dietOff'), none: t('site.dash.dietNone'), today: t('site.dash.dietToday') };

function deskAvatar(name, cls = '') { return `<span class="av ${cls}" aria-hidden="true">${esc((name || '?').charAt(0).toUpperCase())}</span>`; }

function deskSesDotsHtml(r) {
  if (!r.sesDots) return `<span class="muted">${r.n7 ? t('common.sessions', { n: r.n7 }) : '—'}</span>`;
  const label = t('site.dash.sesDots', { list: r.n7 ? t('common.sessions', { n: r.n7 }) : t('site.dash.sesNone') });
  return `<span class="ses" role="img" aria-label="${esc(label)}">${r.sesDots.map(d => `<i class="${d.n ? 'd' : ''}"></i>`).join('')}<b aria-hidden="true">${r.n7}</b></span>`;
}
function deskDietDotsHtml(r) {
  if (r.dietShared === null) return '<span class="faint">—</span>';
  if (!r.dietDots) return `<span class="muted">${t('site.dash.dietNotShared')}</span>`;
  const words = r.dietDots.map(d => `${DESK_WEEKDAYS[new Date(`${d.day}T12:00:00`).getDay()]} ${DESK_DIET_WORDS[d.status]}`).join(', ');
  const cls = { ok: 's', part: 'p', off: 'n', none: 'z', today: 'c' };
  return `<span class="dp" role="img" aria-label="${esc(t('site.dash.dietDots', { words }))}">${r.dietDots.map(d => `<i class="${cls[d.status]}"></i>`).join('')}</span>`;
}
function deskTodoHtml(r) {
  return r.todo.slice(0, DESK_TODO_SHOWN).map(t => {
    if (t.tone === 'badge') return `<span><span class="badge" aria-hidden="true">${t.n}</span><span class="sr">${t.n} </span> ${esc(t.text)}</span>`;
    if (t.tone === 'up') return `<span class="green">${deskIcon('trophy', 'xs gold')} ${esc(t.text)}</span>`;
    if (t.tone === 'dot') return `<span><span class="dot" aria-hidden="true"></span>${esc(t.text)}</span>`;
    return `<span class="${t.tone === 'warn' ? 'warn' : 'muted'}">${esc(t.text)}</span>`;
  }).join('');
}
function deskStudentRowHtml(r, now) {
  const sub = r.phase ? r.phase.text : '';
  const when = r.lastAt ? deskAgo(r.lastAt, now) : t('site.dash.noSessionYet');
  return `<li><a class="row" href="#/eleve/${encodeURIComponent(r.id)}" data-student="${esc(r.id)}">
    <span class="who">${deskAvatar(r.name)}<span class="who-t"><b>${esc(r.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}<small class="when-n">${esc(when)}</small></span></span>
    <span class="c-ses">${deskSesDotsHtml(r)}</span>
    <span class="c-diet">${deskDietDotsHtml(r)}</span>
    <span class="todo">${deskTodoHtml(r)}</span>
    <span class="when"><span class="sr">${t('site.dash.lastSessionSr')}</span>${esc(when)}</span>
    <span class="chev">${deskIcon('chevron', 'sm')}</span>
  </a></li>`;
}
function deskListHtml(rows, now, label, { header = true } = {}) {
  if (!rows.length) return '';
  return `<div class="group lst">${header ? `<div class="row hdr" aria-hidden="true"><span>${t('site.dash.colStudent')}</span><span>${t('site.dash.colSessions')}</span><span>${t('site.dash.colDiet')}</span><span>${t('site.dash.colTodo')}</span><span class="r">${t('site.dash.colLast')}</span><span></span></div>` : ''}
    <ul aria-label="${esc(label)}">${rows.map(r => deskStudentRowHtml(r, now)).join('')}</ul></div>`;
}
// Légende des pastilles « Diète (7 j) » (juges du 26/11 : elle n'existait que dans l'onglet Nutrition), sous la liste,
// seulement si un élève partage sa diète ; « En cours » seulement si une pastille du jour est affichée
function deskDietLegendHtml(rows) {
  const st = new Set(rows.flatMap(r => (r.dietDots || []).map(d => d.status)));
  if (!st.size) return '';
  const it = (c, t) => `<span><span class="dp"><i class="${c}"></i></span> ${t}</span>`;
  return `<div class="legend dash-leg" id="diet-legend"><span class="leg-t">${t('site.dash.legendTitle')}</span>${it('s', t('site.dash.legOk'))}${it('p', t('site.dash.legPart'))}${it('n', t('site.dash.legOff'))}${it('z', t('site.dash.legNone'))}${st.has('today') ? it('c', t('site.dash.legToday')) : ''}</div>`;
}

function deskInviteHtml(d) {
  if (!d.code) return `<div class="group"><div class="row"><div class="grow">${t('site.dash.noCode')}</div><button type="button" class="btn tint" data-action="new-invite">${t('site.dash.newCode')}</button></div></div>`;
  const valid = d.codeExpires ? t('site.dash.codeUntil', { date: fmtDate(d.codeExpires, 'short') }) : t('site.dash.codePermanent');
  return `<div class="group"><div class="row"><div class="grow"><span class="big tnum" id="invite-code">${esc(deskCodeText(d.code))}</span><div class="t2">${esc(valid)}</div></div>
    <button type="button" class="btn tint" data-action="copy-code" data-code="${esc(d.code)}">${deskIcon('copy', 'sm')}${t('site.dash.copy')}</button></div></div>
    <div class="gfoot">${t('site.dash.inviteFoot', { coach: esc(coachWord('un', d.form)) })}${d.tier && d.tier.limit !== null ? ` ${t('site.dash.tierLine', { offered: esc(t('site.dash.tierOffered', { n: d.tier.limit })), free: esc(t('site.dash.tierFree', { n: d.tier.free })) })}` : ''}</div>`;
}

function deskDashboardHtml(d, ui) {
  const now = d.now, all = d.rows;
  const counts = deskFilterCounts(all);
  const filter = ui.filter in counts ? ui.filter : 'todo';
  const found = deskSearch(all, ui.query);
  const sum = deskTeamSummary(all);
  const plan = d.plans ? deskPlanningItems(all, now).slice(0, 4) : [];
  const date = fmtDate(now, 'day');
  const segs = DESK_FILTERS.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === filter}" class="${k === filter ? 'on' : ''}" data-action="filter" data-filter="${k}">${esc(l)}<em>${counts[k]}</em></button>`).join('');
  let list;
  if (ui.query.trim()) {
    list = found.length ? `<div class="gh">${esc(t('site.dash.found', { n: found.length }))}</div>${deskListHtml(found, now, t('site.dash.searchResults'))}`
      : `<div class="empty">${t('site.dash.notFound', { q: esc(ui.query.trim()) })}</div>`;
  } else if (!all.length) {
    list = `<div class="empty"><b>${t('site.dash.emptyTitle')}</b><br>${t('site.dash.emptyText')}</div>`;
  } else if (filter === 'todo') {
    const todo = all.filter(r => r.act), rest = all.filter(r => !r.act);
    list = (todo.length ? `<div class="gh">${t('site.dash.todoHead')}</div>${deskListHtml(todo, now, t('site.dash.todoLabel'))}` : `<div class="empty">${t('site.dash.allDone')}</div>`)
      + (rest.length ? `<div class="gh gap">${t('site.dash.restHead')}</div>${deskListHtml(rest, now, t('site.dash.restLabel'), { header: !todo.length })}` : '');
  } else {
    const rows = all.filter(r => deskRowIn(filter, r));
    list = rows.length ? deskListHtml(rows, now, DESK_FILTERS.find(x => x[0] === filter)[1]) : `<div class="empty">${t('site.dash.filterEmpty')}</div>`;
  }
  const stats = `<div class="stats summary-inline" aria-label="${t('site.dash.thisWeek')}">
    <div class="stat"><span class="l">${deskIcon('messages', 'xs')}${t('site.dash.unread')}</span><b>${sum.unread}</b></div>
    <div class="stat"><span class="l">${deskIcon('programmes', 'xs')}${t('site.dash.sessions7')}</span><b>${sum.sessions}</b></div>
    <div class="stat"><span class="l">${deskIcon('trophy', 'xs')}${t('site.dash.records7')}</span><b>${sum.records}</b></div>
    <div class="stat"><span class="l">${t('site.dash.filterWarn')}</span><b>${sum.warn}</b></div></div>`;
  const rail = `<div class="rail">
    <section class="gblock" aria-labelledby="h-week"><h2 class="gh" id="h-week">${t('site.dash.thisWeek')}</h2><div class="group">
      <div class="row">${deskIcon('messages', 'sm')}<div class="grow">${t('site.dash.unread')}</div><div class="v">${sum.unread ? `<span class="badge">${sum.unread}</span>` : '0'}</div></div>
      <div class="row">${deskIcon('programmes', 'sm')}<div class="grow">${t('site.dash.sessions7')}</div><div class="v num">${sum.sessions}</div></div>
      <div class="row"><span class="gold">${deskIcon('trophy', 'sm')}</span><div class="grow">${t('site.dash.recordsSet')}</div><div class="v num">${sum.records}</div></div>
      <div class="row"><span class="warn">${deskIcon('students', 'sm')}</span><div class="grow">${t('site.dash.filterWarn')}</div><div class="v num">${sum.warn}</div></div>
    </div></section>
    ${plan.length ? `<section class="gblock" aria-labelledby="h-plan"><h2 class="gh" id="h-plan">${t('site.dash.planning')}</h2><div class="group">${plan.map(p => `<a class="row" href="#/eleve/${encodeURIComponent(p.id)}"><div class="grow">${esc(p.name)}<div class="t2">${esc(p.text)}</div></div><div class="v${p.when ? '' : ' warn'}">${p.when ? esc(fmtDate(p.when, 'short')) : t('site.dash.toPlan')}</div></a>`).join('')}</div></section>` : ''}
    <section class="gblock" aria-labelledby="h-inv"><h2 class="gh" id="h-inv">${t('site.dash.invite')}</h2>${deskInviteHtml(d)}</section>
  </div>`;
  return `<div class="head"><div class="grow"><h1 class="title">${t('site.dash.title')}</h1><div class="sub">${t('site.dash.sub', { date: esc(date.charAt(0).toUpperCase() + date.slice(1)), students: esc(t('site.dash.students', { n: all.length })), week: String(deskIsoWeek(now)) })}</div></div>
    <button type="button" class="btn" data-action="invite">${deskIcon('plus', 'sm')}${t('site.dash.invite')}</button></div>
  <div class="head tools">
    <label class="search">${deskIcon('search', 'sm')}<span class="sr">${t('site.dash.searchSr')}</span><input type="search" id="q" placeholder="${t('site.dash.searchPh')}" value="${esc(ui.query)}" autocomplete="off" spellcheck="false" enterkeyhint="search" aria-keyshortcuts="/"></label>
    <div class="seg" role="radiogroup" aria-label="${t('site.dash.filterLabel')}">${segs}</div>
  </div>
  ${stats}
  <div class="cols dash"><div class="list-col">${list}${deskDietLegendHtml(ui.query.trim() ? found : all)}</div>${rail}</div>
  <dialog id="invite-dialog" aria-labelledby="inv-title"><h2 id="inv-title" class="dlg-t">${t('site.dash.invite')}</h2>${deskInviteHtml(d)}<form method="dialog" class="dlg-f"><button class="btn">${t('common.close')}</button></form></dialog>`;
}
