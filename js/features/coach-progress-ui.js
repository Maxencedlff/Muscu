// ═══════════════════════════════════════════════════════════
//  Progression des élèves, écrans du coach : le signal de chaque ligne de Mes élèves, le tri et sa
//  phrase d'explication. Le haut de la fiche d'un élève (« Cette semaine », depuis lundi) : js/features/coach-week-ui.js.
//  Règles (pures, testées) : js/data/coach-progress.js ; contrat : docs/COACH_SUIVI.md, « Progression ».
//
//  Une couleur, un sens : vert avec ↑ = record, orange = à relancer, gris = rien à faire. Le texte dit
//  toujours la même chose que la couleur (VoiceOver, daltonisme). Une ligne d'élève tient en 3 lignes :
//  nom, signal, puis sa phase en cours (ou à venir) ou, sans planning, sa dernière séance.
//  Rien au pointerdown : la ligne et les cellules s'ouvrent au clic.
// ═══════════════════════════════════════════════════════════
'use strict';

const PROGRESS_SORT_FOOT = 'Ordre : nouveautés à lire, élèves à relancer, records depuis lundi, puis les autres. Tes élèves ne se voient pas entre eux.';

// Signal d'une ligne : « 2 records depuis lundi » (médaille), « 9 jours sans séance » (à relancer)…
// À relancer : un triangle d'alerte devant le texte, au texte courant (l'orange reste à l'action, le rouge aux muscles)
function progressSignalHtml(pr) {
  // Record : la médaille au trait, comme la fiche et le bilan ; la flèche verte reste aux progressions (panel v4 t1)
  const arrow = pr.tone === 'up' ? `<span class="progress-sig__arrow" aria-hidden="true">${medalSvg(14)}</span>`
    : pr.tone === 'warn' ? `<span class="progress-sig__alert" aria-hidden="true">${icon('exclamationmark.triangle', 14)}</span>` : '';
  return `<span class="cell__sub progress-sig progress-sig--${pr.tone}">${arrow}${esc(pr.text)}</span>`;
}

// ── Carte d'un élève (refonte Coach v2, 15/11) ──────────────
// Dans le style de l'accueil et de l'Historique : à gauche une vignette carrée du groupe travaillé à sa dernière
// séance (img/muscles/<groupe>.webp, décorative), son avatar posé dans le coin ; sans groupe connu, l'avatar seul.
// Au milieu : nom et, à sa droite, ses séances depuis lundi (un point par jour, lundi à gauche, comme le site), signal
// (alerte s'il décroche), dernière séance ou phase, puis les pastilles de nouveautés. Texte agrandi : plus de vignette.
// Rien de nouveau n'est montré : la dernière séance, ses exercices et ses dates sont déjà ceux de sa fiche.

// Groupe de sa dernière séance : ses exercices s'ils sont déjà reçus (première page de ses séances), sinon ceux de
// la séance de même nom du programme d'où elle vient (le mien, ou un programme intégré) ; null sinon
function studentLastGroup(st) {
  const ls = st?.last_session;
  if (!ls) return null;
  const row = coach.sessions?.[st.user_id]?.rows?.[0];
  if (row && row.doneAt === ls.done_at) return sessionGroupOf(row.s.exercises);
  const prog = coachSentIdOf(ls.programme, account.user?.id) || ls.programme;
  if (!prog) return null;
  // Nom reçu : celui envoyé (« Corps entier », sessionPlainLabel) ou celui d'avant le 27/11 (« Full Body »)
  const key = progSessionsOf(data, prog).find(x => [x.label, sessionPlainLabel(x.key, x.label)].some(l => normName(l) === normName(ls.label)))?.key;
  return key ? sessionGroupOf(data.programmes?.[prog]?.exercises?.[key]) : null;
}
// Séances par jour depuis lundi (lundi → dimanche, coachFactsWeek : la semaine de la fiche et du site, décision du 10/12),
// seulement si toute la semaine est connue (faits de progression ou séances reçues), ou s'il n'a fait aucune séance des
// 7 derniers jours (coach_state le dit : aucune depuis lundi non plus) ; null sinon, et null pour un élève sans séance
function studentDays(st, now = Date.now()) {
  if (!st.last_session) return null;   // jamais venu : le signal le dit, pas de semaine vide en plus
  const w = coachFactsWeek(coachProgressFacts(st.user_id), now);
  if (w?.covered) return w.days;
  return !st.sessions_7d ? Array(7).fill(0) : null;
}
// Les 7 points (décoratifs) et leur phrase pour VoiceOver ; aujourd'hui entouré, les jours à venir en creux
function studentDaysHtml(days, now = Date.now()) {
  if (!days) return '';
  const today = (new Date(now).getDay() + 6) % 7;
  const n = days.reduce((a, x) => a + x, 0);
  const cls = (x, i) => `cstu__day${x ? ' cstu__day--on' : ''}${i === today ? ' cstu__day--today' : i > today ? ' cstu__day--next' : ''}`;
  return `<span class="cstu__days" aria-hidden="true">${days.map((x, i) => `<span class="${cls(x, i)}"></span>`).join('')}</span><span class="visually-hidden">, ${n ? `${plural(n, 'séance', 'séances')} depuis lundi` : 'aucune séance depuis lundi'}</span>`;
}
// Vignette (ou avatar seul) de la carte
function studentPicHtml(st) {
  const g = studentLastGroup(st);
  return `<span class="cstu__pic${g ? '' : ' cstu__pic--avatar'}">${g ? progThumbHtml(g, 'cstu__img') : ''}${personAvatar(st)}</span>`;
}

// Mes élèves : les élèves triés (sortStudentsByProgress), avec leur signal
function coachSortedStudents(students, now = Date.now()) {
  return sortStudentsByProgress(students, st => coachStudentProgress(st, now), st => chatUnreadOf(st.user_id))
    .map(({ st, pr }) => ({ st, pr }));
}
// Cloche barrée : cet élève ne reçoit pas mes messages en notification (coach_push_off, js/data/coach-chat.js)
function pushOffMarkHtml(uid) {
  return chatPushOffOf(uid) ? `<span class="push-off-mark" aria-hidden="true">${icon('bell.slash', 14)}</span><span class="visually-hidden">, notifications coupées</span>` : '';
}
// Carte d'un élève : texte en 3 lignes au plus (nom et régularité à sa droite, signal, dernière séance ou phase), les
// pastilles sur une ligne à part dessous
function coachStudentRowHtml(s, pr, now = Date.now()) {
  const unread = chatUnreadOf(s.user_id);
  // « Pas encore de séance » (signal) dit déjà ce que dirait « Aucune séance pour l'instant » : un seul message
  // (panel Apple de la vague 3) ; la 3e ligne ne reste que pour un planning
  const third = coachStudentPlanLine(s.user_id) || (pr.kind === 'never' ? '' : `<span class="cell__sub">${esc(studentLastLine(s))}</span>`);
  const diet = coachStudentDietLine(s.user_id, now);
  const days = studentDaysHtml(studentDays(s, now), now);
  const badges = s.new_sessions || unread ? `<span class="cs-badges">${sessionsBadgeHtml(s.new_sessions)}${chatBadgeHtml(unread)}</span>${unread ? `<span class="visually-hidden">, ${plural(unread, 'message non lu', 'messages non lus')}</span>` : ''}` : '';
  return `
          <button class="cell cell--nav social-row coach-student-row cstu${pr.tone === 'warn' ? ' cstu--warn' : ''}" data-action="coach-open-student" data-uid="${esc(s.user_id)}" data-signal="${esc(pr.kind)}" data-name="${esc(personName(s))}">
            <span class="social-row__main">${studentPicHtml(s)}<span class="cstu__col"><span class="social-row__text">
              <span class="cstu__top"><span class="social-row__name">${esc(personName(s))}</span>${pushOffMarkHtml(s.user_id)}${diet ? `<span class="cstu__sess"><span class="cstu__days-lbl" aria-hidden="true">Séances</span>${days}</span>` : days}</span>
              ${pr.kind === 'new' && !coachStudentPlanLine(s.user_id) ? '' : progressSignalHtml(pr)}
              ${third}${diet}
            </span>${badges ? `<span class="cstu__foot">${badges}</span>` : ''}</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
}

// Diète (js/data/diet-share.js), une ligne à part dès qu'un élève au moins partage : les 7 jours en mini-pastilles et
// « 3 j suivis sur 7 » (panel du 18/11 : voir tout le groupe sans ouvrir de fiche), « Diète non partagée » pour les autres.
// Aucun élève ne partage : rien (aucun bruit pour un coach qui ne suit pas de diète).
function coachStudentDietLine(uid, now = Date.now()) {
  if (typeof dietOverview === 'undefined' || dietOverview.available !== true || !Object.keys(dietOverview.students).length) return '';
  const ov = dietOverview.students[uid];
  if (!ov) return '<span class="cell__sub cstu__diet cstu__diet--off">Diète non partagée</span>';
  const today = dietDayKey(now), days = dietShareWeekDays(0, now);
  const dots = days.map(d => `<span class="cstu__ddot cdiet__dot cdiet__dot--${dietShareStatus(ov.days[d] || null, { today: d === today })}"></span>`).join('');
  const n = dietShareWeekCount(ov, now);
  return `<span class="cell__sub cstu__diet"><span>Diète</span><span class="cstu__ddots" aria-hidden="true">${dots}</span><span>${n} sur 7 suivi${n > 1 ? 's' : ''}</span></span>`;
}

// Séances prévues par semaine : celles du programme de sa phase en cours, si c'est un de mes programmes
// (le planning ne garde que le nom du programme : docs/COACH_SUIVI.md). null sinon.
function progressPlannedOf(uid) {
  if (!planAvailable()) return null;
  const cur = planCurrent(planOfStudent(uid) || []);
  if (!cur?.progName) return null;
  const id = coachSendableProgrammes().find(x => normName(progMeta(x).name) === normName(cur.progName));
  const n = id ? progSessionsOf(data, id).length : 0;
  return n ? { n, name: cur.progName } : null;
}

// En tête de Mes élèves : « Depuis lundi » (comme le signal de chaque élève et le site), trois chiffres d'un coup d'œil (records battus, élèves à relancer,
// séances pas encore vues, toutes dates), avec la même couleur que les lignes (vert ↑, orange, teinte). Rien à toucher : c'est
// la liste triée en dessous qui mène aux élèves. VoiceOver lit une phrase.
let coachTeamWeekAsked = '';   // élèves sans faits pour lesquels la progression a déjà été relue
function coachTeamWeekHtml(students) {
  if (!students?.length) return '';
  // Rien avant la première lecture de la progression : pas de « 0 record » qui devient « 2 records » (retours de Sophie)
  if (!progress.loadedAt && progress.available !== false) return '';
  // Élève arrivé après la dernière lecture (séances faites, pas encore de faits) : relu d'abord, au lieu de « 0 record » qui
  // devient « 2 records » au passage suivant (2e tour des juges du 27/11)
  // Une seule relecture par groupe d'élèves manquants : un élève que le serveur ne décrit pas ne bloque pas le résumé
  if (progress.available === true) {
    const missing = students.filter(st => st.last_session && !progress.facts?.[st.user_id]).map(st => st.user_id).sort().join(',');
    if (missing && (progress.loading || coachTeamWeekAsked !== missing)) {
      if (!progress.loading) { coachTeamWeekAsked = missing; coachProgressRefresh({ minAge: 0 }); }
      return '';
    }
  }
  const now = Date.now();
  const w = teamWeekSummary(students, st => coachStudentProgress(st, now));
  const tile = (val, lbl, tone) => `<span class="team-week__tile${val ? ` team-week__tile--${tone}` : ''}"><span class="team-week__val num">${val && tone === 'up' ? `${medalSvg(14)} ` : ''}${val}</span> <span class="team-week__lbl">${lbl}</span></span>`;
  // Séances pas encore vues : toutes dates (new_sessions du serveur, depuis la dernière visite de la fiche), pas la semaine
  // du titre ; le libellé dit donc un état, « non vue », pas « à voir » cette semaine (relecture du 08/12)
  const spoken = `Depuis lundi : ${plural(w.records, 'record', 'records')}, ${plural(w.warn, 'élève', 'élèves')} à relancer. En tout, ${plural(w.fresh, 'séance pas encore vue', 'séances pas encore vues')}.`;
  return `
        <div class="group-title">Depuis lundi</div>
        <div class="team-week" role="img" aria-label="${esc(spoken)}">
          ${tile(w.records, w.records > 1 ? 'records' : 'record', 'up')}
          ${tile(w.warn, 'à relancer', 'warn')}
          ${tile(w.fresh, w.fresh > 1 ? 'séances non vues' : 'séance non vue', 'new')}
        </div>`;
}
