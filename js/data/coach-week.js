// ═══════════════════════════════════════════════════════════
//  Fiche d'un élève : « Cette semaine » et sa dernière séance en clair, lisibles en 2 secondes (retour du coach
//  Thibault, 09/12/2026 : « pour voir ce qu'il a fait, je dois aller dans le programme puis dans la séance, en petit »).
//  Logique pure, sans DOM ni serveur, partagée par l'app (js/features/coach-week-ui.js) et le site du coach
//  (coach-web/js/desk/student.js). Contrat et inventaire des données : docs/COACH_FICHE_ELEVE.md.
//
//  - « Cette semaine » = depuis lundi 0 h (heure de l'appareil), la semaine du calendrier comme l'accueil et le tableau
//    Semaine par semaine du site ; plus les « 7 derniers jours » glissants dans la fiche (le coach dit « depuis lundi »).
//  - Seulement les séances que le coach a déjà reçues (coach_student_sessions, pages de 30) : aucun appel nouveau.
//    Semaine pas entièrement reçue (plus de 30 séances depuis lundi) : `covered` faux, l'écran écrit « 30 et plus ».
//  - D'habitude : médiane des 3 semaines d'avant, seulement si elles sont reçues en entier.
//  - Dernière séance : chaque exercice avec sa meilleure série de travail (la plus lourde, puis le plus de reps ; une
//    machine d'assistance : la plus petite aide) et la flèche contre la dernière fois (exerciseTrend de
//    js/data/session-review.js, la même que la page de la séance).
//  - À traiter : phase qui finit sans suite prévue (coachPhaseTodo, repris par le site : deskPhaseTodo).
// ═══════════════════════════════════════════════════════════
'use strict';

const CW_LINES_MAX = 8;        // exercices montrés de la dernière séance ; au-delà « Et 4 autres exercices »
const CW_HABIT_WEEKS = 3;      // habitude : médiane des 3 semaines d'avant
const CW_PHASE_SOON = 7;       // phase qui finit dans 7 jours ou moins sans suite : à prévoir

// Minuit local du jour de ts décalé de `days` jours du calendrier (setDate : 23 ou 25 h au changement d'heure)
function cwDayStart(ts, days = 0) { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); }
// Même heure locale, `days` jours du calendrier plus tôt
function cwSameTimeDaysAgo(ts, days) { const d = new Date(ts); d.setDate(d.getDate() - days); return d.getTime(); }
// Lundi 0 h de la semaine de ts
function coachWeekStart(ts) { const back = (new Date(ts).getDay() + 6) % 7; return cwDayStart(ts, -back); }

// rows : séances reçues [{ id, doneAt, s }] (du plus récent au plus ancien, coachSessions) ; complete : toutes reçues.
// → { start, done, covered, days: [7 nombres, lundi → dimanche], volume, records: [{ ex, r, at }], habit,
//     before: { done, volume } (semaine d'avant au même moment, null si pas reçue), lastAt,
//     daysSince, rows (séances de la semaine, de la plus récente) }
function coachWeekSummary(rows, { now = Date.now(), complete = false } = {}) {
  const list = (rows || []).filter(r => r && Number.isFinite(r.doneAt)).slice().sort((a, b) => b.doneAt - a.doneAt);
  const start = coachWeekStart(now), end = cwDayStart(start, 7);
  const oldest = list.length ? list[list.length - 1].doneAt : Infinity;
  const week = list.filter(r => r.doneAt >= start && r.doneAt < end);
  const days = Array(7).fill(0);
  week.forEach(r => { const i = Math.round((cwDayStart(r.doneAt) - start) / 86_400_000); if (i >= 0 && i < 7) days[Math.min(6, i)]++; });
  const volume = Math.round(week.reduce((a, r) => a + (reviewVolume(r.s?.exercises, reviewBodyKg(r.s)) || 0), 0));
  const records = [];
  week.forEach(r => (Array.isArray(r.s?.records) ? r.s.records : []).forEach(x => records.push({ ex: x.ex, r: x, at: r.doneAt })));
  records.sort((a, b) => (NOTED_RANK[b.r.kind] - NOTED_RANK[a.r.kind]) || (b.at - a.at));
  let habit = null;
  const habitFrom = cwDayStart(start, -7 * CW_HABIT_WEEKS);
  if (complete || oldest < habitFrom) {
    const counts = Array.from({ length: CW_HABIT_WEEKS }, (_, k) => {
      const a = cwDayStart(start, -7 * (k + 1)), b = cwDayStart(start, -7 * k);
      return list.filter(r => r.doneAt >= a && r.doneAt < b).length;
    });
    // Arrivé il y a moins de 3 semaines (aucune séance avant) : pas d'habitude inventée
    if (list.some(r => r.doneAt < start)) habit = progressMedian(counts);
  }
  // Semaine d'avant au même moment (de son lundi jusqu'à maintenant moins 7 jours) : la comparaison juste en milieu de
  // semaine (panel du 09/12 : « 6 600 kg sans point de comparaison »), seulement si cette semaine-là est reçue en entier
  let before = null;
  const bStart = cwDayStart(start, -7);
  if (complete || oldest < bStart) {
    // Même heure de la montre 7 jours du calendrier plus tôt : une semaine de 169 h (changement d'heure) ne décale rien
    const bEnd = cwSameTimeDaysAgo(now, 7);
    const bw = list.filter(r => r.doneAt >= bStart && r.doneAt <= bEnd);
    before = { done: bw.length, volume: Math.round(bw.reduce((a, r) => a + (reviewVolume(r.s?.exercises, reviewBodyKg(r.s)) || 0), 0)) };
  }
  const lastAt = list.length ? list[0].doneAt : null;
  return { start, done: week.length, covered: complete || oldest < start, days, volume, records, habit, before, lastAt,
    daysSince: lastAt === null ? null : Math.max(0, daysAgo(lastAt, now)), rows: week };
}

// Meilleure série de travail d'un exercice fait : { kg, reps } (kg 0 : au poids du corps sans lest), null sinon
function cwBestSet(ex) {
  const sets = doneSets(ex);
  if (!sets.length) return null;
  const aid = loadKind(ex) === 'aide';
  let best = null;
  for (const s of sets) {
    const kg = parseFloat(s.weight) || 0, reps = parseInt(s.reps) || 0;
    const better = !best || (aid ? (kg < best.kg) : (kg > best.kg)) || (kg === best.kg && reps > best.reps);
    if (better) best = { kg, reps };
  }
  return best;
}

// Dernière séance en clair : row = la séance, rows = ses séances reçues (comparaison).
// → { lines: [{ name, kind: 'load' | 'reps' | 'other' | 'none', kg, reps, sets, aid, rir, trend }], more }
//   rir : la plus petite réserve notée sur ses séries de travail (la série la plus dure), null sans RIR noté
//   load : charge × reps ; reps : poids du corps, meilleure série ; other : durée, distance, cardio (séries comptées) ;
//   none : prévu dans la séance, rien de fait.
function coachSessionLines(row, rows, max = CW_LINES_MAX) {
  if (!row?.s) return { lines: [], more: 0 };
  const rv = sessionReview(row, rows || []);
  const all = rv.exercises.map(x => {
    const e = x.ex, sets = doneSets(e).length || workSets(e.sets).length;
    const rirs = workSets(e.sets).map(st => cleanRir(st.rir)).filter(v => v !== null);
    const base = { name: e.name, sets, trend: x.trend || null, aid: false, kg: 0, reps: 0, rir: rirs.length ? Math.min(...rirs) : null };
    if (measureOf(e) !== 'reps') return { ...base, kind: workSets(e.sets).length ? 'other' : 'none' };
    const b = cwBestSet(e);
    if (!b) return { ...base, kind: 'none', sets: 0 };
    return { ...base, kind: b.kg > 0 ? 'load' : 'reps', kg: b.kg, reps: b.reps, aid: loadKind(e) === 'aide' };
  });
  return { lines: all.slice(0, max), more: Math.max(0, all.length - max) };
}

// Fin d'une phase : daysLeft compte aujourd'hui (phaseProgress) ; « aujourd'hui », « demain », « dans 3 jours »
function coachEndsIn(daysLeft) {
  const n = Math.max(0, daysLeft - 1);
  return n === 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : `dans ${n} jours`;
}
// Suite à prévoir : phase en cours qui finit dans 7 jours ou moins sans phase suivante, ou dernière phase terminée
// → { kind: 'phase-end' | 'phase-done', text } ; null sinon (serveur sans planification compris)
function coachPhaseTodo(phases, now = Date.now()) {
  if (!Array.isArray(phases) || !phases.length) return null;
  const today = localISO(now), cur = planCurrent(phases, today);
  if (planNext(phases, today)) return null;
  if (cur) {
    const left = phaseProgress(cur, today).daysLeft;
    if (left > CW_PHASE_SOON) return null;
    return { kind: 'phase-end', text: `Fin de phase ${coachEndsIn(left)} : prévoir la suite` };
  }
  return { kind: 'phase-done', text: 'Phase terminée : prévoir la suite' };
}

// « il y a 2 j » court pour une case : aujourd'hui, hier, « il y a 3 j », puis « il y a 2 sem. »
function coachAgoShort(daysSince) {
  if (daysSince === null || daysSince === undefined) return null;
  if (daysSince <= 0) return 'aujourd\'hui';
  if (daysSince === 1) return 'hier';
  if (daysSince < 14) return `il y a ${daysSince} j`;
  return `il y a ${Math.floor(daysSince / 7)} sem.`;
}

// Écart d'un nombre avec la semaine d'avant au même moment : { dir: 'up' | 'down' | 'same', d } ; null sans comparaison
function coachWeekGap(cur, prev) {
  if (prev === null || prev === undefined) return null;
  const d = cur - prev;
  return { dir: d > 0 ? 'up' : d < 0 ? 'down' : 'same', d };
}
// La même comparaison en mots, pour une case : « 112 kg de plus que la semaine d'avant à jeudi », « 1 de moins… »,
// « autant que… » ; fmt écrit l'écart (« 112 kg », « 1 ») ; null sans comparaison
function coachWeekGapText(cur, prev, fmt, now) {
  const g = coachWeekGap(cur, prev);
  if (!g) return null;
  const day = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'][(new Date(now).getDay() + 6) % 7];
  const ref = `la semaine d'avant à ${day}`;
  // Rien la semaine d'avant : le dire, pas « 6 600 kg de plus » (panel du 09/12)
  if (!prev) return { dir: 'none', text: `aucune séance ${ref}${cur ? '' : ' non plus'}` };
  return { dir: g.dir, text: g.dir === 'same' ? `autant que ${ref}` : `${fmt(Math.abs(g.d))} de ${g.dir === 'up' ? 'plus' : 'moins'} que ${ref}` };
}

// En retard sur l'habitude, compté sur la semaine du calendrier (panel du 09/12 : « moins de séances que d'habitude » un
// mardi contredisait « 1 de plus que la semaine d'avant ») : même en s'entraînant chaque jour qui reste, il ne rejoint
// plus son habitude. Aujourd'hui compte tant qu'il n'y a pas de séance ce jour-là (audit du 09/12 : dimanche matin, 2 sur
// 3 n'est pas « en retard », une séance dans la journée suffit). days : les 7 jours de coachWeekSummary (sans eux,
// aujourd'hui compte toujours). → { done, habit, left } ou null ; left : jours où il peut encore s'entraîner
function coachWeekLate(done, habit, now = Date.now(), days = null) {
  if (!(habit >= 1)) return null;
  const today = (new Date(now).getDay() + 6) % 7;
  const left = 6 - today + (days && days[today] ? 0 : 1);   // jours après aujourd'hui, dimanche compris, + aujourd'hui
  return done + left < habit ? { done, habit, left } : null;
}
function coachWeekLateText(l) { return `En retard : ${l.done} sur ${fmtNum(l.habit)} d'habitude, ${l.left ? `plus que ${plural(l.left, 'jour', 'jours')}` : 'semaine finie'}`; }
// Séances de la semaine dont les notes parlent de douleur (painInNotes, js/data/session-review.js), de la plus récente
function coachWeekPain(w) { return (w?.rows || []).filter(r => r.s?.notes && painInNotes(r.s.notes)); }

// ── Listes d'élèves (Mes élèves de l'app, Élèves du site) : la même semaine que la fiche ──
// Décision de Maxence du 10/12 : « depuis lundi » partout, plus de « 7 derniers jours » glissants dans la liste de l'app
// (audit du 09/12, SB-475 : la liste de l'app comptait sur 7 jours, celle du site et la fiche depuis lundi).

// Semaine d'un élève d'après ses faits (coach_progress, ou ses séances reçues : progressFactsFromRows) ; null sans faits.
// → { start, days: [7, lundi → dimanche], done, habit, records: [{ ex, r, at }], late (coachWeekLate) ou null,
//     covered : toute la semaine est connue (sinon les 7 jours ne sont pas montrés) }
function coachFactsWeek(facts, now = Date.now()) {
  if (!facts) return null;
  const rows = (facts.sessions || []).map(x => ({ doneAt: x.at, s: { exercises: [], records: x.records } }));
  const start = coachWeekStart(now);
  const w = coachWeekSummary(rows, { now, complete: facts.from <= cwDayStart(start, -7 * CW_HABIT_WEEKS) });
  return { start: w.start, days: w.days, done: w.done, habit: w.habit, records: w.records,
    late: coachWeekLate(w.done, w.habit, now, w.days), covered: facts.from <= w.start };
}
// Signal d'une ligne d'élève (studentProgress, js/data/coach-progress.js) recompté depuis lundi : séances et records de
// la semaine du calendrier ; « en baisse » seulement s'il ne peut plus rejoindre son habitude cette semaine (coachWeekLate),
// avec le texte de la fiche. Inactif, jamais venu ou nouveau : inchangés. Sans faits (wk null) : le signal tel quel.
function coachWeekSignal(pr, wk) {
  if (!wk) return pr;
  const base = { ...pr, n7: wk.done, records: wk.records };
  if (['inactive', 'never', 'new'].includes(pr.kind)) return base;
  if (pr.kind === 'fewer' && wk.late) return { ...base, habit: wk.habit, text: coachWeekLateText(wk.late) };
  if (wk.records.length) return { ...base, kind: 'records', tone: 'up', text: `${plural(wk.records.length, 'record', 'records')} depuis lundi` };
  if (pr.kind === 'stable') return base;
  return { ...base, kind: 'regular', tone: 'muted', text: wk.done ? `${plural(wk.done, 'séance', 'séances')} depuis lundi` : 'Aucune séance depuis lundi' };
}
