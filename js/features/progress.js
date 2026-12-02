// ═══════════════════════════════════════════════════════════
//  Progrès : index des exercices tiré de l'historique
// ═══════════════════════════════════════════════════════════
'use strict';

// Courbe d'un exercice : « Charge max » à l'ouverture depuis une liste, la grandeur de la tendance de la liste (panel Apple
// du 08/11 : la liste disait +13 % de charge max, la fiche s'ouvrait sur le volume à +35 %)
let statsMode = 'charge';   // 'charge' | 'volume' | '1rm' | 'effort'

// Mesures d'un exercice dans une séance
function exPoint(h, e) {
  const sets = workSets(e.sets).filter(s => (parseInt(s.reps) || 0) > 0);   // sans l'échauffement (js/data/warmup.js)
  if (!sets.length) return null;
  const rpe  = meanRpe(sets);   // effort moyen noté (RIR, js/data/rir.js), null sans note
  // Série notée par bras : charge, reps, 1RM et meilleure série du meilleur côté ; volume et reps des deux (js/data/unilateral.js)
  const rec = sets.map(recordSet);
  const wts = rec.map(s => parseFloat(s.weight) || 0);
  // Durée et cardio se suivent comme le poids du corps : sur le champ reps (secondes, minutes)
  // Aide sans poids du corps : la charge saisie est une aide, suivie en reps (sinon un progrès paraîtrait une baisse)
  let hasWeight = measureOf(e) === 'reps' && !isAssisted(e) && wts.some(w => w > 0);
  // Poids du corps : seulement s'il est connu aujourd'hui, pour que toutes les séances d'un exercice
  // soient comptées dans la même unité (kg effectifs), jamais un mélange de reps et de kg
  const bodyKg = bodyShare(e) && currentBodyKg() ? entryBodyKg(h) : null;
  if (bodyKg) {
    const loads = rec.map(s => effectiveLoad(s, e, bodyKg));
    const volume = exVolume(e, sets, bodyKg);
    const best1RM = Math.max(0, ...rec.map((s, i) => calc1RM(loads[i], s.reps)).filter(v => v !== null));
    return { date: h.date, hid: h.id, sets, hasWeight: true, totalReps: volumeSets(sets).reduce((a, s) => a + (parseInt(s.reps) || 0), 0),
      volume, maxLoad: Math.max(...loads), best1RM, maxReps: Math.max(...rec.map(s => parseInt(s.reps) || 0)), best: bestSet(rec, e), bodyKg, rpe };
  }
  // Reps des sous-séries d'un drop set comprises, comme le volume (js/data/intensif.js)
  const totalReps = volumeSets(sets).reduce((a, s) => a + (parseInt(s.reps) || 0), 0);
  const volume    = hasWeight ? setsVolume(sets) : totalReps;
  const maxLoad   = hasWeight ? Math.max(...wts) : 0;
  const best1RM   = hasWeight ? Math.max(0, ...rec.map(s => calc1RM(s.weight, s.reps)).filter(v => v !== null)) : 0;
  const maxReps   = Math.max(...rec.map(s => parseInt(s.reps) || 0));
  return { date: h.date, hid: h.id, sets, hasWeight, totalReps, volume, maxLoad, best1RM, maxReps, best: bestSet(rec), rpe, ...cardioPoint(e, sets) };
}

// « 5,2 km · 27 min · 5:12 /km » : une séance de cardio en une ligne (séries additionnées)
function cardioPointTxt(p, kind) {
  return [p.dist > 0 ? `${fmtNum(p.dist)} km` : '', `${p.totalReps} min`, fmtPace(p.pace, kind)].filter(Boolean).join(' · ');
}

// Cardio : distance totale (km) et allure moyenne de la séance (minutes et km des séries qui ont les deux)
function cardioPoint(e, sets) {
  if (measureOf(e) !== 'cardio') return {};
  const dist = sets.reduce((a, s) => a + (parseFloat(s.dist) || 0), 0);
  const timed = sets.filter(s => parseFloat(s.dist) > 0);
  const pace = cardioPace(dist, timed.reduce((a, s) => a + setMinutes(s), 0), paceKind(e));
  return { dist: Math.round(dist * 100) / 100, pace };
}

// Tous les exercices de l'historique, tous programmes confondus, regroupés par exId
function exerciseIndex() {
  const map = new Map();
  const hist = (data.history || []).slice().sort((a, b) => a.date - b.date);
  // Le même exercice plusieurs fois dans une séance (blocs, js/data/blocks.js) : un seul point, avec toutes ses séries
  hist.forEach(h => exerciseGroups(h.exercises).forEach(({ ex: e }) => {
    const key = exKey(e);
    const p = exPoint(h, e);
    if (!p) return;
    let it = map.get(key);
    if (!it) { it = { exId: key, name: e.name, points: [], cat: h.category, prog: entryProg(h) }; map.set(key, it); }
    it.name = e.name; it.measure = measureOf(e); it.unit = MEASURES[it.measure].unit; it.cat = h.category; it.prog = entryProg(h);
    p.measure = it.measure;
    it.points.push(p);
  }));
  // Une courbe, une grandeur : celle de la dernière séance. Les séances notées dans une autre mesure (vacuum en
  // répétitions avant le 16/11/2026, mesure changée à la main) restent dans l'Historique, jamais lues « 12 s »
  map.forEach(it => { it.points = it.points.filter(p => p.measure === it.measure); });
  return map;
}

// Section d'un exercice : la séance où il a été fait la dernière fois (si elle existe encore et le contient), sinon une
// séance du programme actif, d'un autre programme, ou « Autres ». Karim le 26/11 : après l'import de Hevy, Squat ou Curl
// étaient rangés sous le PPL d'office jamais fait (même identifiant d'exercice), le reste sous le programme Hevy
function exSection(it) {
  const match = (list) => (list || []).some(x => exIdOf(x) === it.exId || (String(it.exId).startsWith('n:') && sameExerciseName(x.name, it.name)));
  const pid = data.activeProgramme;
  const live = (p, cat) => (isUserProg(p) ? !!userSessions(p)?.[cat] && !userSessions(p)[cat].retired : !!PROGRAMMES[p]?.sessions?.[cat]);
  if (it.prog && it.cat && it.prog !== FREE && live(it.prog, it.cat) && match(data.programmes[it.prog]?.exercises?.[it.cat])) {
    return { key: it.prog + ':' + it.cat, cat: it.cat, prog: it.prog };
  }
  for (const cat of sessionKeys(pid)) if (match(data.programmes[pid]?.exercises?.[cat])) return { key: pid + ':' + cat, cat, prog: pid };
  for (const [p, pd] of Object.entries(data.programmes)) {
    if (p === pid) continue;
    for (const cat of Object.keys(pd.exercises || {})) {
      if (match(pd.exercises[cat]) && (!isUserProg(p) || userSessions(p)?.[cat])) return { key: p + ':' + cat, cat, prog: p };
    }
  }
  return { key: 'other', cat: null, prog: null };
}

function isBodyweight(it) { return it.points.every(p => !p.hasWeight); }
function mainMetric(it, p) { return isBodyweight(it) ? p.maxReps : p.maxLoad; }

// Tendance « +13 % depuis mai » : du premier au dernier point de la courbe affichée, ce que l'œil lit (vague 3-t4 :
// une moyenne des 3 dernières séances contre les 3 premières ne correspondait pas aux points montrés)
function trendPct(vals) {
  const n = vals.length;
  if (n < 2 || !(vals[0] > 0)) return null;
  return Math.round((vals[n - 1] - vals[0]) / vals[0] * 100);
}
// Position horizontale de chaque point d'une courbe, de 0 à 1, selon sa date : deux séances à trois semaines d'écart
// sont plus loin l'une de l'autre que deux séances à deux jours (panel Apple du 08/11 : points espacés selon leur
// rang alors que l'axe porte des dates). Un seul point : au milieu ; toutes les dates égales : selon le rang.
function chartXFracs(dates) {
  const n = dates.length;
  if (n === 1) return [0.5];
  const t0 = dates[0], span = dates[n - 1] - t0;
  return dates.map((t, i) => (span > 0 ? Math.min(1, Math.max(0, (t - t0) / span)) : i / (n - 1)));
}
// Graduations rondes d'un axe (pas de 1, 2, 2,5 ou 5 × 10^k ; 2 à 4 graduations), bornes arrondies vers l'extérieur :
// « 20 / 25 / 30 » plutôt que « 20,5 / 24,6 / 28,6 » (panel Apple de la vague 3)
function chartNiceTicks(lo, hi) {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / 3, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw);
  const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
  const out = [];
  for (let v = a; v <= b + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}
// « depuis mai », « depuis mai 2025 » : début de la période d'une tendance
function sinceTxt(ts, now = Date.now()) {
  const d = new Date(ts), opts = { month: 'long' };
  if (d.getFullYear() !== new Date(now).getFullYear()) opts.year = 'numeric';
  return t('progress.since', { month: d.toLocaleDateString(LOCALE, opts) });
}
function pctTxt(p) { return t('progress.pct', { sign: p > 0 ? '+' : p < 0 ? '−' : '', n: String(Math.abs(p)) }); }

// dates facultatives : points placés selon la date, comme la grande courbe de la fiche (chartXFracs), pour que les deux
// tracés aient la même forme (panel t6 : la mini-courbe les plaçait au rang)
function sparkline(vals, dates = null) {
  const W = 60, H = 24;
  if (vals.length < 2) return `<svg class="spark" width="${W}" height="${H}" aria-hidden="true"></svg>`;
  const min = Math.min(...vals), max = Math.max(...vals), r = (max - min) || 1;
  const fx = dates && dates.length === vals.length ? chartXFracs(dates) : vals.map((_, i) => i / (vals.length - 1));
  const pts = vals.map((v, i) => `${(fx[i] * (W - 4) + 2).toFixed(1)},${(H - 3 - (v - min) / r * (H - 6)).toFixed(1)}`);
  const last = pts[pts.length - 1].split(',');
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="2.2" fill="currentColor"/></svg>`;
}

// Exercices dont la charge max de la semaine dépasse le record d'avant la semaine
function weekRecordCount(idx) {
  const ws = weekStart();
  let records = 0;
  idx.forEach(it => {
    if (isBodyweight(it)) return;
    const before = it.points.filter(p => p.date < ws).map(p => p.maxLoad);
    const week   = it.points.filter(p => p.date >= ws).map(p => p.maxLoad);
    if (before.length && week.length && Math.max(...week) > Math.max(...before)) records++;
  });
  return records;
}

// Sections : séances du programme actif d'abord, puis autres programmes, puis Autres ;
// exercices dans l'ordre du programme à l'intérieur de chaque section
function statsSections(idx) {
  const sections = new Map();
  sessionKeys().forEach(c => sections.set(data.activeProgramme + ':' + c, { cat: c, prog: data.activeProgramme, items: [] }));
  idx.forEach(it => {
    const s = exSection(it);
    if (!sections.has(s.key)) sections.set(s.key, { cat: s.cat, prog: s.prog, items: [] });
    sections.get(s.key).items.push(it);
  });
  // Hors programme : rangés par muscle principal (« Pectoraux », « Épaules », « Abdominaux »), plus un « Autres » fourre-tout
  // où Dips, Face pull et Crunch câble se côtoyaient (juges du 26/11) ; sans muscle reconnu : « Autres exercices »
  if (sections.has('other')) {
    const o = sections.get('other'), mIdx = chosenMusclesIndex(), byMuscle = new Map();
    sections.delete('other');
    for (const it of o.items) {
      const m = MUSCLES.find(x => x.id === exerciseMuscles({ exId: it.exId, name: it.name }, mIdx).primary?.[0]);
      const title = m ? (m.short || m.label) : '';
      const k = 'other:' + title;
      if (!byMuscle.has(k)) byMuscle.set(k, { cat: null, prog: null, title, items: [] });
      byMuscle.get(k).items.push(it);
    }
    [...byMuscle.entries()].sort(([a], [b]) => (a === 'other:') - (b === 'other:') || a.localeCompare(b, LANG)).forEach(([k, v]) => sections.set(k, v));
  }
  sections.forEach(sec => {
    if (!sec.cat) return;
    const order = (data.programmes[sec.prog]?.exercises?.[sec.cat] || []).map(x => x.id);
    sec.items.sort((a, b) => (order.indexOf(a.exId) + 1 || 999) - (order.indexOf(b.exId) + 1 || 999));
  });
  return sections;
}

// Cellule d'un exercice : vignette du muscle principal, dernière performance, courbe et tendance, sur toutes ses séances
// comme la courbe « Charge max » de sa fiche (même chiffre aux deux endroits). Sans évolution, ni courbe ni « 0 % » :
// « Stable » en gris (une ligne plate répétée sur la moitié de la liste ne disait rien, revue du 15/11).
// recent : seulement les 12 dernières semaines (détail d'un groupe : le même calcul que sa force, exWindowPct)
function statsRow(it, { recent = false } = {}) {
  const pts  = recent ? windowPoints(it) : it.points;
  const bw   = isBodyweight(it);
  const vals = pts.map(p => mainMetric(it, p));
  const last = it.points[it.points.length - 1];
  const tp   = trendPct(vals);
  const cls  = tp > 0 ? 'txt-up' : tp < 0 ? 'txt-down' : 'txt-flat';
  const perf = it.measure === 'cardio' ? cardioPointTxt(last, paceKind(it)) : bw ? `${last.maxReps} ${it.unit || 'reps'}` : setTxt(last.best, { name: it.name });
  // Détail d'un groupe : l'évolution sous le nom, avec sa période (« +8 % en 3 mois », la force du groupe), sans
  // mini-courbe : le nom garde toute la largeur (panel Progrès t2 : « Déve co… » sur iPhone SE)
  if (recent) {
    const trend = tp === null ? '' : tp === 0 ? t('progress.stable3m') : t('progress.pct3m', { pct: pctTxt(tp) });
    return `
      <button class="cell cell--nav prow prow--group" data-action="open-stats-ex" data-ex="${esc(it.exId)}">
        ${progThumbHtml(exMainMuscle(it.name), 'prow__img')}
        <span class="cell__body">
          <span class="cell__title prow__name">${esc(exName(it.name))}</span>
          <span class="cell__sub num">${perf}${trend ? ` · <span class="prow__period ${cls}">${trend}</span>` : ''}</span>
        </span>
        ${icon('chevron.right', 16)}
      </button>`;
  }
  const trail = tp === null ? '' : tp === 0 ? `<span class="prow__trend prow__trend--stable">${t('progress.stable')}</span>`
    : `<span class="prow__spark ${cls}">${sparkline(vals, pts.map(p => p.date))}</span><span class="prow__trend num ${cls}">${pctTxt(tp)}</span>`;
  return `
      <button class="cell cell--nav prow" data-action="open-stats-ex" data-ex="${esc(it.exId)}">
        ${progThumbHtml(exMainMuscle(it.name), 'prow__img')}
        <span class="cell__body">
          <span class="cell__title prow__name">${esc(exName(it.name))}</span>
          <span class="cell__sub num">${perf}</span>
        </span>
        ${trail}
        ${icon('chevron.right', 16)}
      </button>`;
}

function statsSectionTitle(sec, key) {
  if (key.startsWith('other')) return sec.title ? t('progress.sectionOffProg', { muscle: esc(sec.title) }) : t('progress.otherExercises');
  const label = sessionMeta(sec.cat, sec.prog).label;
  // Autre programme : « Bras, programme Bras & épaules » (avant « Bras · Bras & épaules », lu comme un titre en double)
  return sec.prog === data.activeProgramme || sec.prog === FREE ? label : t('progress.sectionProg', { session: label, program: esc(progNameShown(sec.prog)) });
}

// Carte « Derniers records » en tête de Progrès : les 3 plus récents (lignes : recordRowsHtml, js/ui/medal.js)
function statsRecordsHtml() {
  const recs = recentRecords();
  return recs.length ? `<div class="group-title">${t('progress.recentRecords')}</div><div class="group stats-records">${recordRowsHtml(recs)}</div>` : '';
}

// Progrès sans séance : l'invitation et le geste qui la suit (Entraînement), plutôt qu'un écran éteint à zéro
function statsStartHtml() {
  return `<div class="group stats-start">
          <div class="cell stats-start__msg">${icon('chart', 22)}<p class="stats-empty">${t('progress.startMsg')}</p></div>
          <button class="cell cell--action" data-action="go-home"><span class="cell__title">${t('progress.startWorkout')}</span></button>
        </div>`;
}

// Séances des 4 dernières semaines du calendrier, sur leur propre ligne sous les chiffres du mois et de l'année (panel
// vague 4 : posées sous « ce mois-ci », elles semblaient le détailler), la semaine en cours à droite
function statsWeekBars() {
  if (!data.history?.length) return '';
  const counts = weekCounts(data.history.map(h => new Date(h.date).getTime()));
  const bars = counts ? weekBarsSvg(counts, '') : '';
  return bars ? `<div class="cell progress-week__row stats-weeks">
            <span class="cell__body"><span class="cell__title">${t('progress.weeksTitle')}</span><span class="cell__sub">${t('progress.weeksSub')}</span></span>
            ${bars}
          </div>` : '';
}

// Chiffres du mois et de l'année, semaines, Vue d'ensemble et Récaps
function statsNavGroupHtml(records, { monthCount, yearCount }) {
  return `<div class="group stats-head">
          <div class="stat-pair">
            <div class="stat-pair__item"><span class="stat-pair__val num">${monthCount}</span><span class="stat-pair__lbl">${t('progress.monthLbl', { n: monthCount })}</span></div>
            <div class="stat-pair__item"><span class="stat-pair__val num">${yearCount}</span><span class="stat-pair__lbl">${t('progress.yearLbl', { n: yearCount })}</span></div>
          </div>
          ${statsWeekBars()}
          <button class="cell cell--nav" data-action="go-stats-overview">
            ${icon('chart', 22)}
            <span class="cell__body"><span class="cell__title">${t('progress.overview')}</span>${records ? `<span class="cell__sub">${t('progress.weekRecords', { n: records })}</span>` : ''}</span>
            ${icon('chevron.right', 16)}
          </button>
          <button class="cell cell--nav" data-action="go-recaps">
            ${icon('calendar', 22)}
            <span class="cell__body"><span class="cell__title">${t('progress.recaps')}</span><span class="cell__sub">${t('progress.recapsSub')}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}

function renderStats() {
  const idx  = exerciseIndex();
  const now  = new Date();
  const monthCount = (data.history || []).filter(h => { const d = new Date(h.date); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).length;
  const yearCount = historyTotals().year;
  const records = weekRecordCount(idx);
  const has = !!data.history?.length;

  let list = '';
  statsSections(idx).forEach((sec, key) => {
    if (sec.items.length) list += `<div class="group-title">${statsSectionTitle(sec, key)}</div><div class="group">${sec.items.map(it => statsRow(it)).join('')}</div>`;
  });
  const tail = `${renderWeightGroup()}${renderBodyMeasuresGroup()}
        ${idx.size ? list : has ? `<div class="empty-note">${t('progress.emptyList')}</div>` : ''}`;
  const pair = { monthCount, yearCount };

  // Avec des séances : la carte des muscles (face et dos) d'abord, puis les groupes (Maxence, 16/11 : « montrer
  // la carte des muscles en premier serait plus judicieux ») ; sans séance : l'invitation d'abord
  const top = has ? `${renderMuscleCard()}${progGroupCardsHtml(idx)}${statsNavGroupHtml(records, pair)}${statsRecordsHtml()}`
    : `${statsStartHtml()}${statsNavGroupHtml(records, pair)}${renderMuscleCard()}`;

  return `
    <div class="view stats view--grouped">
      ${navBar({ title: t('progress.title') })}
      <div class="scr">
        ${top}
        ${tail}
      </div>
    </div>`;
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'go-stats': (e, el) => {
    if (el.closest('.tabbar')) switchTab('progress'); else navigate('stats');
  },
  'stats-mode': (e, el) => {
    statsMode = el.dataset.mode; render();
  },
  'stats-cardio-mode': (e, el) => {
    cardioMode = el.dataset.mode; render();
  },
  'open-stats-ex': (e, el) => {
    statsMode = 'charge';
    navigate(makeRoute('stats-ex', el.dataset.ex));
  },
  'go-stats-overview': () => {
    navigate('stats-overview');
  },
  'info-1rm': async () => {
    await dialog({ title: t('progress.e1rm'), message: t('progress.e1rmInfo'),
      actions: [{ label: t('common.ok'), value: true, style: 'preferred' }] });
  },
});
