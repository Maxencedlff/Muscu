// ═══════════════════════════════════════════════════════════
//  Fiche d'un élève dans l'app du coach (iPhone et iPad) : le haut de la fiche répond en un coup d'œil à « qu'a fait mon
//  élève cette semaine ? » (retour du coach Thibault, 09/12/2026). De haut en bas :
//    1. À traiter : seulement s'il y a quelque chose (à relancer, messages non lus, diète, suite de phase, bilan rempli) ;
//    2. Cette semaine (depuis lundi) : séances faites sur prévues, volume, records, dernière séance, jours en pastilles ;
//    3. Dernière séance (carte de tête, js/features/coach-ui.js), puis ses exercices en clair : charge × reps et flèche
//       contre la dernière fois. Toucher un exercice ouvre la séance entière ;
//    4. Records de la semaine, avec l'exercice et l'ancienne valeur.
//  Logique pure : js/data/coach-week.js ; contrat : docs/COACH_FICHE_ELEVE.md. Rien de nouveau n'est lu du serveur : les
//  séances, la diète, les messages et le planning déjà chargés par la fiche. Rien au pointerdown.
// ═══════════════════════════════════════════════════════════
'use strict';

const CW_RECORDS_SHOWN = 3;   // records de la semaine listés ; les suivants comptés

// Charge dans l'unité de l'app : « 80 kg », « 176,4 lbs »
const cwKg = kg => `${fmtW(kg)} ${unitLbl()}`;

// Texte d'une ligne d'exercice : « 80 kg × 8 », « 12 reps », « aide 20 kg × 8 », « 3 séries »
function cwLineValue(l) {
  if (l.kind === 'load') return `${l.aid ? 'aide ' : ''}${cwKg(l.kg)} × ${l.reps}`;
  if (l.kind === 'reps') return plural(l.reps, 'rep', 'reps');
  if (l.kind === 'other') return plural(l.sets, 'série', 'séries');
  return 'pas fait';
}

// ── 1. À traiter ────────────────────────────────────────────

// Ce que le coach a à faire pour cet élève : [{ kind, text, sub?, action?, key? }], du plus urgent
function coachTodoItems(uid, now = Date.now()) {
  const st = coachStudent(uid);
  if (!st) return [];
  const out = [], pr = coachStudentProgress(st, now);
  const w = coachWeekOf(uid, now);
  // Douleur dans ses notes de la semaine : en premier, avec ses mots
  coachWeekPain(w).forEach(r => out.push({ kind: 'pain', text: `Douleur notée ${fmtDate(r.doneAt).toLowerCase()}`, sub: `« ${r.s.notes} »`, action: 'coach-open-session', id: r.id }));
  // « En baisse » : compté depuis lundi (coachWeekLate) dès que ses séances sont lues, comme les cases en dessous
  const late = pr.kind === 'fewer' && w ? coachWeekLate(w.done, w.habit, now, w.days) : null;
  if (pr.tone === 'warn' && (pr.kind !== 'fewer' || !w || late)) {
    out.push({ kind: pr.kind, text: late ? coachWeekLateText(late) : pr.text, sub: 'Lui écrire', action: chatAvailable() ? 'chat-open' : null });
  }
  const unread = chatUnreadOf(uid);
  if (unread) out.push({ kind: 'unread', text: plural(unread, 'message non lu', 'messages non lus'), action: 'chat-open' });
  if (pr.kind !== 'diet' && typeof coachDietWarn === 'function' && coachDietWarn(uid, now)) out.push({ kind: 'diet', text: DIET_SHARE_WARN_TEXT });
  const phase = planAvailable() ? coachPhaseTodo(planOfStudent(uid) || [], now) : null;
  if (phase) out.push({ kind: phase.kind, text: phase.text, action: 'plan-open' });
  // Bilan rempli ces 7 derniers jours : les réponses se lisent sur le site (aucun écran de lecture dans l'app)
  const ck = typeof coachCkLatest === 'function' && coachCk.available === true ? coachCkLatest(uid) : null;
  if (ck?.answeredAt && daysAgo(ck.answeredAt, now) <= 6) out.push({ kind: 'checkin', text: `Bilan rempli ${daysAgo(ck.answeredAt, now) ? `le ${fmtDate(ck.answeredAt, 'short')}` : 'aujourd\'hui'}`, sub: 'À lire sur coach.mdlf.app, rubrique Bilans' });
  return out;
}
const CW_TODO_ICON = { unread: 'text.bubble', diet: 'fork.knife', 'phase-end': 'calendar', 'phase-done': 'calendar', checkin: 'doc.text' };
function coachTodoHtml(uid) {
  const items = coachTodoItems(uid);
  if (!items.length) return '';
  const rows = items.map(x => {
    const ic = `<span class="coach-cell__icon cw-todo__icon" aria-hidden="true">${icon(CW_TODO_ICON[x.kind] || 'exclamationmark.triangle', 20)}</span>`;
    const body = `<span class="cell__body"><span class="cell__title">${esc(x.text)}</span>${x.sub ? `<span class="cell__sub">${esc(x.sub)}</span>` : ''}</span>`;
    if (!x.action) return `<div class="cell cw-todo" data-todo="${esc(x.kind)}">${ic}${body}</div>`;
    const attr = x.action === 'chat-open' ? `data-key="${esc(uid)}"` : `data-uid="${esc(uid)}"${x.id ? ` data-id="${esc(x.id)}"` : ''}`;
    return `<button class="cell cell--nav cw-todo" data-todo="${esc(x.kind)}" data-action="${x.action}" ${attr}>${ic}${body}${icon('chevron.right', 16)}</button>`;
  }).join('');
  return `
        <div class="group-title">À traiter</div>
        <div class="group cw-todos">${rows}</div>`;
}

// ── 2. Cette semaine ────────────────────────────────────────

function coachWeekOf(uid, now = Date.now()) {
  const f = coachSessions(uid);
  if (!f.loadedAt) return null;
  return coachWeekSummary(f.rows, { now, complete: f.end });
}
// Case : valeur, libellé, détail (même dessin que la page d'une séance)
function cwTile(val, lbl, ...subs) {
  return `<div class="tile"><span class="tile__val num">${val}</span><span class="tile__lbl">${esc(lbl)}</span>${subs.filter(Boolean).map(x => `<span class="tile__delta num">${x}</span>`).join('')}</div>`;
}
// « ↑ 112 kg de plus que la semaine d'avant à jeudi » (HTML) ; '' sans comparaison
function cwBeforeHtml(cur, prev, fmt, now) {
  const g = coachWeekGapText(cur, prev, fmt, now);
  if (!g) return '';
  // Flèche neutre (grise) : plus de séances qu'une semaine en retard n'est pas une bonne nouvelle (panel du 09/12)
  const arrow = g.dir === 'up' ? '<span aria-hidden="true">↑ </span>' : g.dir === 'down' ? '<span aria-hidden="true">↓ </span>' : '';
  return `${arrow}${esc(g.text)}`;
}
function coachThisWeekHtml(uid) {
  const st = coachStudent(uid);
  if (!st?.last_session) return '';   // jamais venu : la carte de tête le dit (« Pas encore de séance »)
  const now = Date.now(), w = coachWeekOf(uid, now), f = coachSessions(uid);
  const title = '<div class="group-title">Cette semaine <span class="cw-since">depuis lundi</span></div>';
  if (!w) {
    const msg = f.error ? coachOfflineNote(f.error, 'Pas d\'Internet. Sa semaine s\'affichera quand le réseau reviendra.') : '<div class="empty-note">Chargement…</div>';
    return `${title}${msg}`;
  }
  const planned = progressPlannedOf(uid);
  const done = w.covered ? String(w.done) : `${w.done}+`;
  const sessVal = planned ? `${done}<small> sur ${planned.n}</small>` : done;
  const sessSub = planned ? `prévues : ${planned.name}` : w.habit ? `${fmtNum(w.habit)} d'habitude` : '';
  const recVal = w.records.length ? `${medalSvg(14)} ${w.records.length}` : '0';
  const ago = coachAgoShort(w.daysSince);
  const tiles = [
    cwTile(sessVal, w.done > 1 || planned ? 'Séances' : 'Séance', esc(sessSub), cwBeforeHtml(w.done, w.before?.done ?? null, String, now)),
    cwTile(w.volume > 0 ? esc(fmtVolume(w.volume)) : '—', 'Volume', w.before?.done ? cwBeforeHtml(w.volume, w.before.volume, fmtVolume, now) : ''),   // sans séance la semaine d'avant : dit une fois, sous Séances
    cwTile(recVal, w.records.length > 1 ? 'Records' : 'Record'),
    cwTile(ago ? esc(capitalize(ago)) : '—', 'Dernière séance'),
  ].join('');
  // Les 7 jours, lundi à gauche, aujourd'hui entouré (comme la carte « Cette semaine » de l'accueil)
  const today = (new Date(now).getDay() + 6) % 7;
  const dots = WEEK_DAYS.map((l, i) => weekDayHtml(l, w.days[i] > 0, i === today)).join('');
  const on = WEEK_NAMES.filter((_, i) => w.days[i] > 0);
  const gs = coachWeekGapText(w.done, w.before?.done ?? null, String, now), bef = gs ? `, ${gs.text}` : '';
  const spoken = `Cette semaine : ${plural(w.done, 'séance', 'séances')}${planned ? ` sur ${planned.n} prévues` : ''}${on.length ? ` (${on.join(', ')})` : ''}${bef}, ${w.volume > 0 ? `volume ${fmtVolume(w.volume)}` : 'aucun volume'}, ${plural(w.records.length, 'record', 'records')}${ago ? `, dernière séance ${ago}` : ''}.`;
  const pr = coachStudentProgress(st, now);
  const sig = pr.kind === 'stable' ? `<div class="cell progress-week__sig" role="status">${progressSignalHtml(pr)}</div>` : '';
  return `
        ${title}
        <div class="cw-week" role="group" aria-label="${esc(spoken)}">
          <div class="tiles tiles--4 cw-tiles" aria-hidden="true">${tiles}</div>
          <div class="group progress-week">
            <div class="cell cw-days" aria-hidden="true"><span class="week__days">${dots}</span></div>${sig}${cwBodyHtml(uid, now)}
          </div>
        </div>`;
}

// Records de la semaine, sous la dernière séance (le nombre est déjà dans les cases : la liste dit lesquels)
function coachWeekRecordsHtml(uid) {
  const w = coachWeekOf(uid);
  if (!w?.records.length) return '';
  const recs = w.records.slice(0, CW_RECORDS_SHOWN).map(x => notedRecordCell(x.r)).join('');
  const more = w.records.length > CW_RECORDS_SHOWN
    ? `<div class="cell"><span class="cell__sub">Et ${plural(w.records.length - CW_RECORDS_SHOWN, 'autre record', 'autres records')}, dans ses séances</span></div>` : '';
  return `
        <div class="group-title">${w.records.length > 1 ? 'Records de la semaine' : 'Record de la semaine'}</div>
        <div class="group cw-records">${recs}${more}</div>`;
}

// ── 3. Dernière séance, exercice par exercice ───────────────

function coachLastLinesHtml(uid) {
  const f = coachSessions(uid), st = coachStudent(uid);
  const row = f.rows[0];
  if (!row || !st?.last_session || row.doneAt !== st.last_session.done_at) return '';
  const { lines, more } = coachSessionLines(row, f.rows);
  if (!lines.length) return '';
  const curves = new Set(exerciseLoadSeries(f.rows).map(x => x.key));
  const cells = lines.map(l => {
    const tr = l.kind === 'none' ? '' : reviewTrendHtml(l.trend);
    const sub = l.kind === 'none' ? '' : [plural(l.sets, 'série', 'séries'), l.rir !== null ? `${plural(l.rir, 'rep', 'reps')} en réserve au plus dur` : ''].filter(Boolean).join(' · ');
    // Charge notée : un toucher ouvre sa courbe ; sinon la séance
    const key = normName(l.name), act = l.kind === 'load' && curves.has(key)
      ? `data-action="coach-ex-curve" data-uid="${esc(uid)}" data-key="${esc(key)}"` : `data-action="coach-open-session" data-uid="${esc(uid)}" data-id="${esc(row.id)}"`;
    return `
            <button class="cell cell--nav cw-ex${l.kind === 'none' ? ' cw-ex--none' : ''}" ${act}>
              <span class="cell__body"><span class="cell__title" dir="auto">${esc(l.name)}</span>${sub ? `<span class="cell__sub num">${esc(sub)}</span>` : ''}</span>
              <span class="cw-ex__val"><span class="cw-ex__set num">${esc(cwLineValue(l))}</span>${tr}</span>
              ${icon('chevron.right', 16)}
            </button>`;
  }).join('');
  const tail = more ? `
            <button class="cell cell--nav" data-action="coach-open-session" data-uid="${esc(uid)}" data-id="${esc(row.id)}"><span class="cell__body"><span class="cell__sub">Et ${plural(more, 'autre exercice', 'autres exercices')}</span></span>${icon('chevron.right', 16)}</button>` : '';
  return `
        <div class="group cw-exs" aria-label="Exercices de sa dernière séance">${cells}${tail}</div>
        <div class="group-foot">Meilleure série de chaque exercice, sans l'échauffement. Flèche : par rapport à la dernière fois. Un toucher sur un exercice montre sa courbe de charge.</div>${coachWeekNotesHtml(uid)}`;
}

// Notes laissées par l'élève sur ses séances depuis lundi (sa dernière séance sinon) : lues sans ouvrir chaque séance
function coachWeekNotesHtml(uid) {
  const w = coachWeekOf(uid), f = coachSessions(uid);
  const list = (w?.rows.length ? w.rows : f.rows.slice(0, 1)).filter(r => r.s?.notes);
  if (!list.length) return '';
  const cells = list.map(r => `
            <button class="cell cell--nav cw-note" data-action="coach-open-session" data-uid="${esc(uid)}" data-id="${esc(r.id)}">
              <span class="cell__body"><span class="cell__sub">${esc(`${capitalize(fmtDate(r.doneAt))} · ${r.s.label}`)}</span><span class="cell__title cw-note__txt">« ${esc(r.s.notes)} »</span></span>
              ${icon('chevron.right', 16)}
            </button>`).join('');
  return `
        <div class="group-title">${list.length > 1 ? 'Ses notes de la semaine' : 'Ses notes'}</div>
        <div class="group cw-notes">${cells}</div>`;
}

// Poids et diète en une ligne chacun, sur 7 jours (période écrite), seulement s'il les partage (panel du 09/12 : « il faut
// descendre loin pour voir le poids et la diète »)
function cwBodyHtml(uid, now = Date.now()) {
  const out = [];
  const wf = typeof coachWeightsOf === 'function' ? coachWeightsOf(uid) : null;
  if (wf?.shared && wf.weights.length) {
    const avg = (a, b) => { const l = wf.weights.filter(x => daysAgo(x.date, now) >= a && daysAgo(x.date, now) <= b).map(x => x.kg); return l.length ? l.reduce((s, v) => s + v, 0) / l.length : null; };
    const cur = avg(0, 6), prev = avg(7, 13);
    if (cur !== null) {
      const d = prev !== null ? Math.round((cur - prev) * 10) / 10 : null;
      const dTxt = d === null ? '' : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmtW(Math.abs(d))} ${unitLbl()} en 1 semaine`;
      out.push(['Poids moyen (7 jours)', `${fmtW(Math.round(cur * 10) / 10)} ${unitLbl()}`, dTxt]);
    }
  }
  const df = typeof coachDietOf === 'function' ? coachDietOf(uid) : null;
  if (df?.loadedAt && df.shared) out.push(['Diète suivie (7 jours)', `${dietShareWeekCount(df, now) || 0} sur 7`, 'jours suivis']);
  return out.map(([l, v, sub]) => `<div class="cell cw-body"><span class="cell__body"><span class="cell__title">${esc(l)}</span>${sub ? `<span class="cell__sub num">${esc(sub)}</span>` : ''}</span><span class="cell__value num">${esc(v)}</span></div>`).join('');
}

// Ligne d'exercice de la fiche : sa courbe (écran Charges par exercice ouvert sur lui)
registerActions({
  'coach-ex-curve': (e, el) => { expSel.set(el.dataset.uid, el.dataset.key); navigate(makeRoute('coach-ex-progress', el.dataset.uid)); },
});
