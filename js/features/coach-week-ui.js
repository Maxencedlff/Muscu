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
  if (pr.tone === 'warn') out.push({ kind: pr.kind, text: pr.text, sub: 'Lui écrire', action: chatAvailable() ? 'chat-open' : null });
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
    const attr = x.action === 'chat-open' ? `data-key="${esc(uid)}"` : `data-uid="${esc(uid)}"`;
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
function cwTile(val, lbl, sub = '') {
  return `<div class="tile"><span class="tile__val num">${val}</span><span class="tile__lbl">${esc(lbl)}</span>${sub ? `<span class="tile__delta num">${esc(sub)}</span>` : ''}</div>`;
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
  const sessSub = planned ? `prévues : ${planned.name}` : w.habit !== null ? `${fmtNum(w.habit)} d'habitude` : '';
  const recVal = w.records.length ? `${medalSvg(14)} ${w.records.length}` : '0';
  const ago = coachAgoShort(w.daysSince);
  const tiles = [
    cwTile(sessVal, w.done > 1 || planned ? 'Séances' : 'Séance', sessSub),
    cwTile(w.volume > 0 ? esc(fmtVolume(w.volume)) : '—', 'Volume'),
    cwTile(recVal, w.records.length > 1 ? 'Records' : 'Record'),
    cwTile(ago ? esc(capitalize(ago)) : '—', 'Dernière séance'),
  ].join('');
  // Les 7 jours, lundi à gauche, aujourd'hui entouré (comme la carte « Cette semaine » de l'accueil)
  const today = (new Date(now).getDay() + 6) % 7;
  const dots = WEEK_DAYS.map((l, i) => weekDayHtml(l, w.days[i] > 0, i === today)).join('');
  const on = WEEK_NAMES.filter((_, i) => w.days[i] > 0);
  const spoken = `Cette semaine : ${plural(w.done, 'séance', 'séances')}${planned ? ` sur ${planned.n} prévues` : ''}${on.length ? ` (${on.join(', ')})` : ''}, ${w.volume > 0 ? `volume ${fmtVolume(w.volume)}` : 'aucun volume'}, ${plural(w.records.length, 'record', 'records')}${ago ? `, dernière séance ${ago}` : ''}.`;
  const pr = coachStudentProgress(st, now);
  const sig = pr.kind === 'stable' ? `<div class="cell progress-week__sig" role="status">${progressSignalHtml(pr)}</div>` : '';
  return `
        ${title}
        <div class="cw-week" role="group" aria-label="${esc(spoken)}">
          <div class="tiles tiles--4 cw-tiles" aria-hidden="true">${tiles}</div>
          <div class="group progress-week">
            <div class="cell cw-days" aria-hidden="true"><span class="week__days">${dots}</span></div>${sig}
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
  const cells = lines.map(l => {
    const tr = l.kind === 'none' ? '' : reviewTrendHtml(l.trend);
    return `
            <button class="cell cell--nav cw-ex${l.kind === 'none' ? ' cw-ex--none' : ''}" data-action="coach-open-session" data-uid="${esc(uid)}" data-id="${esc(row.id)}">
              <span class="cell__body"><span class="cell__title" dir="auto">${esc(l.name)}</span></span>
              <span class="cw-ex__val"><span class="cw-ex__set num">${esc(cwLineValue(l))}</span>${tr}</span>
              ${icon('chevron.right', 16)}
            </button>`;
  }).join('');
  const tail = more ? `
            <button class="cell cell--nav" data-action="coach-open-session" data-uid="${esc(uid)}" data-id="${esc(row.id)}"><span class="cell__body"><span class="cell__sub">Et ${plural(more, 'autre exercice', 'autres exercices')}</span></span>${icon('chevron.right', 16)}</button>` : '';
  return `
        <div class="group cw-exs" aria-label="Exercices de sa dernière séance">${cells}${tail}</div>
        <div class="group-foot">Meilleure série de chaque exercice, sans l'échauffement. Flèche : par rapport à la dernière fois.</div>`;
}
