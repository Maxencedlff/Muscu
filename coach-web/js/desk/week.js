// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : haut de la fiche « Semaines » d'un élève, « Cette semaine » en 2 secondes (retour du coach
//  Thibault, 09/12/2026 ; docs/COACH_FICHE_ELEVE.md). La même règle que l'app iPhone (js/data/coach-week.js, chargé tel
//  quel) sur les séances que la fiche a déjà lues (view.student.sessions, main.js) : aucun appel nouveau.
//    - quatre chiffres depuis lundi : séances (et l'habitude), volume, records, dernière séance ;
//    - À traiter : les lignes « à faire » du tableau de bord (deskTodo, model.js), chacune menant à son onglet ;
//    - la dernière séance, exercice par exercice : meilleure série (charge × reps) et flèche contre la dernière fois.
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_CW_LINES = 12;   // exercices de la dernière séance montrés sur ordinateur ; au-delà « Et 4 autres exercices »

// Onglet où se traite chaque ligne « à faire » (deskTodo)
const DESK_CW_TODO_TAB = { checkin: '/bilans', unread: '/messages', diet: '/nutrition', inactive: '/messages', never: '/messages', fewer: '/messages',
  noprog: '/programme', 'phase-end': '/programme', 'phase-done': '/programme' };

const deskCwCap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const deskCwKg = kg => `${fmtNum(kg, 1)} kg`;
function deskCwLineValue(l) {
  if (l.kind === 'load') return `${l.aid ? 'aide ' : ''}${deskCwKg(l.kg)} × ${l.reps}`;
  if (l.kind === 'reps') return plural(l.reps, 'rep', 'reps');
  if (l.kind === 'other') return plural(l.sets, 'série', 'séries');
  return 'pas fait';
}
// Flèche contre la dernière fois : verte en hausse, grise en baisse (jamais rouge), rien si égal (dit aux lecteurs d'écran)
function deskCwTrendHtml(tr) {
  if (!tr) return '<span class="sr">, première fois</span>';
  if (tr.dir === 'same') return '<span class="sr">, identique à la dernière fois</span>';
  const txt = `${tr.dir === 'up' ? '↑' : '↓'} ${tr.text}`;
  return `<span class="cw-tr ${tr.dir === 'up' ? 'green' : 'muted'} num" aria-hidden="true">${esc(txt)}</span><span class="sr">, ${tr.dir === 'up' ? 'en hausse' : 'en baisse'} de ${esc(tr.text)} depuis la dernière fois</span>`;
}

// d : view.student (sessions, now) ; r : ligne du tableau de bord (todo, lastAt)
function deskThisWeekHtml(d, r) {
  const rows = d.sessions || [];
  const now = d.now || Date.now();
  // La fiche lit 12 semaines : assez pour l'habitude (3 semaines d'avant)
  const w = coachWeekSummary(rows, { now, complete: true });
  const lastAt = r.lastAt ?? w.lastAt;
  const ago = lastAt === null ? null : coachAgoShort(Math.max(0, daysAgo(lastAt, now)));
  const base = `#/eleve/${encodeURIComponent(r.id)}`;
  const stats = `<div class="stats cw-stats" aria-label="Cette semaine, depuis lundi">
    <div class="stat"><span class="l">${deskIcon('programmes', 'xs')}Séances</span><b>${w.done}</b><span class="d muted">${w.habit !== null ? esc(`${fmtNum(w.habit)} d'habitude`) : 'depuis lundi'}</span></div>
    <div class="stat"><span class="l">${deskIcon('bolt', 'xs')}Volume</span>${w.volume > 0 ? `<b>${esc(fmtNum(w.volume))}<small>kg</small></b>` : '<b class="faint">—</b>'}<span class="d muted">depuis lundi</span></div>
    <div class="stat"><span class="l">${deskIcon('trophy', 'xs')}Records</span><b>${w.records.length}</b><span class="d muted">${w.records[0] ? esc(w.records[0].ex) : 'depuis lundi'}</span></div>
    <div class="stat"><span class="l">${deskIcon('calendar', 'xs')}Dernière séance</span><b>${ago ? esc(deskCwCap(ago)) : '<span class="faint">—</span>'}</b><span class="d muted">${lastAt === null ? 'pas encore de séance' : esc(fmtDate(lastAt, 'short'))}</span></div>
  </div>`;
  const todo = (r.todo || []).filter(t => t.act);
  const todoHtml = todo.length
    ? `<div class="group">${todo.map(t => `<a class="row cw-todo" href="${base}${DESK_CW_TODO_TAB[t.kind] || ''}" data-todo="${esc(t.kind)}"><span class="grow">${t.tone === 'badge' ? `<span class="badge" aria-hidden="true">${t.n}</span> <span class="sr">${t.n} </span>` : ''}${esc(t.text)}</span>${deskIcon('chevron', 'sm')}</a>`).join('')}</div>`
    : '<div class="group"><div class="row"><div class="grow muted">Rien à traiter.</div></div></div>';
  const last = rows.slice().sort((a, b) => b.doneAt - a.doneAt)[0] || null;
  let lastHtml;
  if (!last) lastHtml = `<div class="group"><div class="row"><div class="grow muted">${lastAt === null ? 'Pas encore de séance.' : 'Aucune séance sur 12 semaines.'}</div></div></div>`;
  else {
    const { lines, more } = coachSessionLines(last, rows, DESK_CW_LINES);
    const cells = lines.map(l => `<div class="row cw-ex${l.kind === 'none' ? ' muted' : ''}"><span class="grow" dir="auto">${esc(l.name)}</span><span class="v num"><span class="strong">${esc(deskCwLineValue(l))}</span>${l.kind === 'none' ? '' : deskCwTrendHtml(l.trend)}</span></div>`).join('');
    lastHtml = `<div class="group cw-exs">${cells || '<div class="row"><div class="grow muted">Aucun exercice noté.</div></div>'}${more ? `<div class="row"><div class="grow muted">Et ${esc(plural(more, 'autre exercice', 'autres exercices'))}</div></div>` : ''}</div>
      <div class="gfoot">Meilleure série de chaque exercice, sans l'échauffement. Flèche : par rapport à la dernière fois.</div>`;
  }
  const lastHead = last ? `${esc(last.s.label)} <span class="r muted">${esc(deskCwCap(fmtDate(last.doneAt)))}</span>` : '';
  return `<section class="cw-desk" aria-labelledby="h-cw"><h2 class="gh" id="h-cw">Cette semaine <span class="muted">depuis lundi</span></h2>${stats}
    <div class="cols cw-cols">
      <section class="gblock cw-todo-b" aria-labelledby="h-cw-todo"><h2 class="gh" id="h-cw-todo">À traiter</h2>${todoHtml}</section>
      <section class="gblock" aria-labelledby="h-cw-last"><h2 class="gh" id="h-cw-last">Dernière séance${lastHead ? ` · ${lastHead}` : ''}</h2>${lastHtml}</section>
    </div></section>`;
}
