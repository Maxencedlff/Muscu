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
const DESK_CW_TODO_TAB = { pain: '/messages', checkin: '/bilans', unread: '/messages', diet: '/nutrition', inactive: '/messages', never: '/messages', fewer: '/messages',
  noprog: '/programme', 'phase-end': '/programme', 'phase-done': '/programme' };

const deskCwCap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const deskCwKg = kg => `${fmtNum(kg, 1)} kg`;
function deskCwLineValue(l) {
  if (l.kind === 'load') return `${l.aid ? 'aide ' : ''}${deskCwKg(l.kg)} × ${l.reps}`;
  if (l.kind === 'reps') return plural(l.reps, 'rep', 'reps');
  if (l.kind === 'other') return plural(l.sets, 'série', 'séries');
  return 'pas fait';
}
// Flèche contre la dernière fois : orange en hausse (l'accent du site), grise en baisse (jamais rouge), rien si égal (dit aux lecteurs d'écran)
function deskCwTrendHtml(tr) {
  if (!tr) return '<span class="sr">, première fois</span>';
  if (tr.dir === 'same') return '<span class="sr">, identique à la dernière fois</span>';
  const txt = `${tr.dir === 'up' ? '↑' : '↓'} ${tr.text}`;
  return `<span class="cw-tr ${tr.dir === 'up' ? 'cw-up' : 'muted'} num" aria-hidden="true">${esc(txt)}</span><span class="sr">, ${tr.dir === 'up' ? 'en hausse' : 'en baisse'} de ${esc(tr.text)} depuis la dernière fois</span>`;
}

// Séance dont les exercices sont montrés, par élève (la plus récente par défaut)
const deskCw = { sel: new Map() };
const DESK_CW_DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DESK_CW_DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

// « ↑ 6 600 kg de plus que la semaine d'avant à mardi » ; '' sans comparaison
function deskCwBeforeHtml(cur, prev, fmt, now) {
  const g = coachWeekGapText(cur, prev, fmt, now);
  if (!g) return '';
  // Flèche neutre (grise) : plus de séances qu'une semaine en retard n'est pas une bonne nouvelle (panel du 09/12)
  const arrow = g.dir === 'up' ? '<span aria-hidden="true">↑ </span>' : g.dir === 'down' ? '<span aria-hidden="true">↓ </span>' : '';
  return `<span class="d muted cw-bef">${arrow}${esc(g.text)}</span>`;
}
// Les 7 jours, lundi à gauche : plein = séance, contour = aujourd'hui, pâle = à venir
function deskCwDaysHtml(w, now) {
  const today = (new Date(now).getDay() + 6) % 7;
  const on = DESK_CW_DAY_NAMES.filter((_, i) => w.days[i] > 0);
  return `<span class="cw-days" role="img" aria-label="${esc(on.length ? `Jours de séance : ${on.join(', ')}` : 'Aucun jour de séance depuis lundi')}">${DESK_CW_DAYS.map((l, i) =>
    `<span class="cw-day${w.days[i] ? ' on' : ''}${i === today ? ' today' : ''}${i > today ? ' next' : ''}" aria-hidden="true"><small>${l}</small><i></i></span>`).join('')}</span>`;
}
// Une ligne d'exercice : nom, séries et réserve ; meilleure série et flèche ; courbe en un clic quand il en a une. Nom
// accessible = le texte visible plus « voir sa courbe » (pas d'aria-label : la commande vocale dit ce qu'elle voit, WCAG 2.5.3)
function deskCwExHtml(l, loadKeys, i) {
  const key = normName(l.name), curve = l.kind === 'load' && loadKeys.has(key);
  const sub = l.kind === 'none' ? '' : [plural(l.sets, 'série', 'séries'), l.rir !== null ? `${plural(l.rir, 'rep', 'reps')} en réserve au plus dur` : ''].filter(Boolean).join(' · ');
  const body = `<span class="grow"><span class="blk" dir="auto">${esc(l.name)}</span>${sub ? `<span class="t2 blk">${esc(sub)}</span>` : ''}</span>
      <span class="v num"><span class="strong">${esc(deskCwLineValue(l))}</span>${l.kind === 'none' ? '' : deskCwTrendHtml(l.trend)}</span>`;
  return curve
    ? `<button type="button" class="row cw-ex" id="cw-ex-${i}" data-ld="pick" data-key="${esc(key)}">${body}<span class="sr"> : voir sa courbe de charge</span>${deskIcon('chevron', 'sm')}</button>`
    : `<div class="row cw-ex${l.kind === 'none' ? ' muted' : ''}">${body}</div>`;
}

// d : view.student (sessions, now, loads) ; r : ligne du tableau de bord (todo, lastAt)
function deskThisWeekHtml(d, r) {
  const rows = d.sessions || [];
  const now = d.now || Date.now();
  // La fiche lit 12 semaines : assez pour l'habitude (3 semaines d'avant) et la semaine d'avant
  const w = coachWeekSummary(rows, { now, complete: true });
  const lastAt = r.lastAt ?? w.lastAt;
  const ago = lastAt === null ? null : coachAgoShort(Math.max(0, daysAgo(lastAt, now)));
  const base = `#/eleve/${encodeURIComponent(r.id)}`;
  const kg = v => `${fmtNum(v)} kg`;
  const stats = `<div class="stats cw-stats" aria-label="Cette semaine, depuis lundi">
    <div class="stat"><span class="l">${deskIcon('check', 'xs')}Séances</span><b>${w.done}${w.habit ? `<small>sur ${esc(fmtNum(w.habit))} d'habitude</small>` : ''}</b>${deskCwDaysHtml(w, now)}${deskCwBeforeHtml(w.done, w.before?.done ?? null, String, now)}</div>
    <div class="stat"><span class="l">${deskIcon('bolt', 'xs')}Volume</span>${w.volume > 0 ? `<b>${esc(fmtNum(w.volume))}<small>kg</small></b>` : '<b class="faint">—</b>'}${(w.before && w.before.done ? deskCwBeforeHtml(w.volume, w.before.volume, kg, now) : '') || '<span class="d muted">depuis lundi</span>'}</div>
    <div class="stat"><span class="l">${deskIcon('trophy', 'xs')}Records</span><b>${w.records.length}</b><span class="d muted">${w.records[0] ? esc(w.records.map(x => x.ex).filter((x, i, a) => a.indexOf(x) === i).join(', ')) : 'aucun depuis lundi'}</span></div>
    <div class="stat"><span class="l">${deskIcon('calendar', 'xs')}Dernière séance</span><b>${ago ? esc(deskCwCap(ago)) : '<span class="faint">—</span>'}</b><span class="d muted">${lastAt === null ? 'pas encore de séance' : esc(fmtDate(lastAt, 'short'))}</span></div>
  </div>`;
  // Douleur dans les notes d'une séance de la semaine : à lire en premier, avec ses mots (panel du 09/12)
  const pain = coachWeekPain(w).map(x => ({ kind: 'pain', tone: 'warn', text: `Douleur notée ${fmtDate(x.doneAt).toLowerCase()} : « ${x.s.notes} »`, act: true }));
  const todo = [...pain, ...(r.todo || []).filter(t => t.act)];
  const todoHtml = todo.length
    ? `<div class="group">${todo.map(t => `<a class="row cw-todo" href="${base}${DESK_CW_TODO_TAB[t.kind] || ''}" data-todo="${esc(t.kind)}">${t.kind === 'pain' ? deskIcon('bandage', 'sm') : ''}<span class="grow">${t.tone === 'badge' ? `<span class="badge" aria-hidden="true">${t.n}</span> <span class="sr">${t.n} </span>` : ''}${esc(t.text)}</span>${deskIcon('chevron', 'sm')}</a>`).join('')}</div>`
    : '<div class="group"><div class="row"><div class="grow muted">Rien à traiter.</div></div></div>';
  // Séances depuis lundi (de la plus récente), chacune avec ses notes ; sans séance cette semaine : la dernière
  const all = rows.slice().sort((a, b) => b.doneAt - a.doneAt);
  const list = w.rows.length ? w.rows : all.slice(0, 1);
  const shown = list.find(x => x.id === deskCw.sel.get(r.id)) || list[0] || null;
  let sessHtml = '', exHtml;
  if (!shown) exHtml = `<div class="group"><div class="row"><div class="grow muted">${lastAt === null ? 'Pas encore de séance.' : 'Aucune séance sur 12 semaines.'}</div></div></div>`;
  else {
    sessHtml = `<div class="group cw-sess" role="group" aria-label="${w.rows.length ? 'Séances depuis lundi' : 'Dernière séance'}">${list.map((x, i) => {
      const on = x === shown, vol = reviewVolume(x.s.exercises, reviewBodyKg(x.s));
      const facts = [plural(x.s.exercises.length, 'exercice', 'exercices'), vol > 0 ? kg(Math.round(vol)) : '', Array.isArray(x.s.records) && x.s.records.length ? plural(x.s.records.length, 'record', 'records') : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="row cw-s${on ? ' on' : ''}" id="cw-s-${i}" data-cw-sel="${esc(x.id)}" aria-pressed="${on}">
        <span class="grow"><span class="blk"><b dir="auto">${esc(x.s.label)}</b> <span class="muted">${esc(deskCwCap(fmtDate(x.doneAt)))}</span></span><span class="t2 blk num">${esc(facts)}</span>
        ${x.s.notes ? `<span class="cw-note blk${painInNotes(x.s.notes) ? ' pain' : ''}"><span class="sr">Notes de l'élève : </span>« ${esc(x.s.notes)} »</span>` : '<span class="t2 blk">Pas de note de l\'élève</span>'}</span>${on ? deskIcon('check', 'sm') : ''}</button>`;
    }).join('')}</div>`;
    const { lines, more } = coachSessionLines(shown, rows, DESK_CW_LINES);
    const keys = new Set((d.loads || []).map(x => x.key));
    exHtml = `<div class="group cw-exs">${lines.map((l, i) => deskCwExHtml(l, keys, i)).join('') || '<div class="row"><div class="grow muted">Aucun exercice noté.</div></div>'}${more ? `<div class="row"><div class="grow muted">Et ${esc(plural(more, 'autre exercice', 'autres exercices'))}</div></div>` : ''}</div>
      <div class="gfoot">Meilleure série de chaque exercice, sans l'échauffement ; flèche : par rapport à la dernière fois. Un clic sur un exercice montre sa courbe de charge.</div>`;
  }
  const sessTitle = w.rows.length ? `Séances depuis lundi <span class="r muted">${esc(plural(w.rows.length, 'séance', 'séances'))}</span>` : 'Dernière séance';
  const exTitle = shown ? `Exercices · ${esc(shown.s.label)}, ${esc(fmtDate(shown.doneAt, 'short'))}` : 'Exercices';
  return `<section class="cw-desk" aria-labelledby="h-cw"><h2 class="gh" id="h-cw">Cette semaine <span class="muted">depuis lundi</span></h2>${stats}
    <div class="cols cw-cols">
      <section class="gblock cw-todo-b" aria-labelledby="h-cw-todo"><h2 class="gh" id="h-cw-todo">À traiter</h2>${todoHtml}</section>
      <section class="gblock" aria-labelledby="h-cw-last">${sessHtml ? `<h2 class="gh" id="h-cw-sess">${sessTitle}</h2>${sessHtml}` : ''}<h2 class="gh${sessHtml ? ' gap' : ''}" id="h-cw-last">${exTitle}</h2>${exHtml}</section>
    </div></section>`;
}

// Choix de la séance montrée ; clic sur un exercice : sa courbe (js/desk/loads.js l'a déjà choisie), amenée à l'écran
document.addEventListener('click', e => {
  const s = e.target.closest?.('[data-cw-sel]');
  if (s) {
    const uid = view.student?.id;
    if (!uid || deskCw.sel.get(uid) === s.dataset.cwSel) return;
    deskCw.sel.set(uid, s.dataset.cwSel);
    deskRender();
    deskAnnounce(`Exercices : ${s.querySelector('b')?.textContent || ''}`);
    return;
  }
  if (e.target.closest?.('.cw-ex[data-ld]')) document.getElementById('h-loads')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
});

// Double clic sur une ligne « À traiter » : le premier clic ouvre l'onglet ; le second tomberait sur ce qui est sous la
// souris dans le nouvel onglet (un lien vers Bilans à 1440 px). Il est ignoré pendant 500 ms après l'ouverture.
let deskCwNavAt = 0;
document.addEventListener('click', e => {
  if (e.detail > 1 && Date.now() - deskCwNavAt < 500) { e.preventDefault(); e.stopPropagation(); return; }
  if (e.target.closest?.('.cw-todo')) deskCwNavAt = Date.now();
}, true);
