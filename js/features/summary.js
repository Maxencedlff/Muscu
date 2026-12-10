// ═══════════════════════════════════════════════════════════
//  Fin de séance : enregistrement et bilan
// ═══════════════════════════════════════════════════════════
'use strict';

let lastSummary = null;  // bilan de la séance qui vient d'être enregistrée

// Meilleure série (la plus lourde, puis le plus de reps). Contrairement à bestSet(), les séries
// sans reps comptent aussi : la tendance du bilan se calcule sur toute la dernière séance.
// ex facultatif : avec une machine d'assistance, moins d'aide est meilleur (w comparé en négatif)
function summaryBestSet(sets, ex = null) {
  const sign = ex && isAssisted(ex) ? -1 : 1;
  return recordSets(sets).reduce((b, s) => {   // jamais l'échauffement (js/data/warmup.js) ; par bras : le meilleur côté
    const w = sign * (parseFloat(s.weight) || 0), r = parseInt(s.reps) || 0;
    if (!b || w > b.w || (w === b.w && r > b.r)) return { w, r, s };
    return b;
  }, null);
}

// Tendance de la meilleure série par rapport à la dernière fois : 'up', 'same', 'down' (null sans précédent)
function bestSetTrend(b, pb) {
  if (!pb) return null;
  if (b.w > pb.w || (b.w === pb.w && b.r > pb.r)) return 'up';
  return b.w === pb.w && b.r === pb.r ? 'same' : 'down';
}

function buildSummary(entry) {
  const prevH = data.history.find(h => h !== entry && h.category === entry.category && entryProg(h) === entryProg(entry));
  let cur = 0, prev = 0, curCommon = 0;
  const rows = [], e1rm = [];
  // Records notés dans la séance à l'enregistrement (sessionRecords, js/data/records.js)
  const noted = entryRecords(entry);
  const priorOf = sessionPriorOf(entry, data.history);   // séries d'avant la séance, pour le 1RM estimé
  entry.exercises.forEach(ex => {
    const pex = prevH?.exercises.find(e => sameBlock(e, ex));   // le même bloc la dernière fois (js/data/blocks.js)
    const v = exVolume(ex, ex.sets, entryBodyKg(entry));
    cur  += v;
    // Hausse sur le même périmètre que la dernière fois : un exercice ajouté aujourd'hui n'entre pas dans
    // l'écart (sinon « ↑ 1,2 t » ne serait que le volume de l'exercice ajouté)
    const prevSl = pex ? workSets(pex.sets).slice(0, workSets(ex.sets).length) : [];
    if (pex) curCommon += comparableVolume(ex, ex.sets, entryBodyKg(entry), prevSl);
    // Même nombre de séries de travail des deux côtés (échauffements retirés avant de couper : sinon
    // l'échauffement d'aujourd'hui ferait entrer une série de travail de plus de la dernière fois, ou
    // celui de la dernière fois en ferait sortir une)
    // Exercice à un bras : une série notée sur une ligne compte pour les deux bras des deux côtés de la comparaison
    // (comparableVolume, js/data/unilateral.js) : refaire la même chose par bras ne paraît pas une hausse
    prev += pex ? comparableVolume(pex, prevSl, entryBodyKg(prevH), ex.sets) : 0;
    const b = summaryBestSet(ex.sets, ex), pb = summaryBestSet(pex?.sets, ex);
    // Exercice réduit à son échauffement (séries de travail non faites) : la série la plus lourde quand même
    const bs = b || summaryBestSet(ex.sets.map(s => ({ ...s, warmup: undefined })), ex);
    const trend = b ? bestSetTrend(b, pb) : null;
    // Progrès de la meilleure série (ligne sous le titre) : charge gagnée, sinon reps gagnées ; durée, cardio et aide à part
    const gain = trend === 'up' && measureOf(ex) === 'reps' && !isAssisted(ex) ? (b.w > pb.w ? { w: b.w - pb.w } : { r: b.r - pb.r }) : null;
    rows.push({ name: blockName(ex, entry.exercises), weight: bs.s.weight, reps: bs.s.reps, dist: bs.s.dist, measure: measureOf(ex), kind: setKind(ex), trend, gain });
  });
  // 1RM estimé battu sans autre record : pour soi seulement (jamais noté dans la séance ni partagé) ; un seul par exercice,
  // ses blocs ensemble (le même exercice deux fois, js/data/blocks.js)
  exerciseGroups(entry.exercises).forEach(({ ex }) => {
    const e1s = !noted.some(r => normName(r.ex) === normName(ex.name)) && e1rmRecordSet(ex, priorOf(ex));
    if (e1s) e1rm.push({ name: ex.name, label: 'Record 1RM est.', weight: e1s.weight, reps: e1s.reps, measure: 'reps', kind: setKind(ex) });
  });
  const records = [...noted.map(r => ({ name: r.ex, label: notedLabel(r), txt: notedValueTxt(r) })), ...e1rm];
  return {
    id: entry.id, programme: entry.programme, category: entry.category, date: entry.date, endedAt: entry.endedAt,
    duration: entry.duration, sets: entry.exercises.reduce((a, e) => a + workSets(e.sets).length, 0),   // séries de travail
    volume: cur, delta: prevH ? curCommon - prev : null, records, rows,
    recordCount: noted.length,   // « N records battus » : la règle de l'historique et de Progrès (recordCount), sans le 1RM estimé
    // Sans charge comptée (poids du corps inconnu, gainage…) : le total de reps remplace « 0 kg »
    reps: entry.exercises.filter(ex => measureOf(ex) === 'reps').reduce((a, ex) => a + volumeSets(ex.sets).reduce((b, s) => b + (parseInt(s.reps) || 0), 0), 0),   // sous-séries comprises
    needsBodyKg: !entryBodyKg(entry) && entry.exercises.some(ex => bodyShare(ex) > 0),
  };
}

// Ligne sous le titre du bilan : ce qui a progressé (« 1 record battu · +1 rep sur développé couché »), la
// plus forte hausse de charge d'abord, sinon de reps ; rien de battu : la régularité (« Séance faite · 3 cette semaine »).
// weekCount : séances de la semaine, celle-ci comprise (weekStats, js/features/dashboard.js)
function summaryLine(sm, weekCount = weekStats(sm.date).count) {
  const parts = [];
  const n = sm.recordCount ?? 0;
  if (n) parts.push(plural(n, 'record battu', 'records battus'));
  const top = sm.rows.filter(r => r.gain).sort((a, b) => (b.gain.w || 0) - (a.gain.w || 0) || (b.gain.r || 0) - (a.gain.r || 0))[0];
  if (top) {
    // Nom en minuscule dans la phrase, sauf un sigle (« RDL »)
    const name = /^.\p{Ll}/u.test(top.name) ? top.name.charAt(0).toLowerCase() + top.name.slice(1) : top.name;
    parts.push(`+${top.gain.w ? `${fmtW(top.gain.w)} ${unitLbl()}` : plural(top.gain.r, 'rep', 'reps')} sur ${name}`);
  }
  if (parts.length) return parts.join(' · ');
  return `Séance faite · ${weekCount > 1 ? `${weekCount} cette semaine` : 'la 1re cette semaine'}`;
}

const TREND_HTML = {
  up:   '<span class="sum-trend sum-trend--up" aria-label="en progrès">↑</span>',
  down: '<span class="sum-trend sum-trend--down" aria-label="en baisse">↓</span>',
  // Égal : rien à l'écran (un « = » gris ne se lisait pas, vague 3-t4), dit à VoiceOver
  same: '<span class="sum-trend" aria-hidden="true"></span><span class="visually-hidden">, comme la dernière fois</span>',
};
const NO_TREND_HTML = '<span class="sum-trend" aria-hidden="true"></span>';

// « 32,5 kg × 10 » (reps seules au poids du corps)
function summarySetTxt(r) {
  if ((r.measure && r.measure !== 'reps') || (r.kind && r.kind !== 'charge')) return esc(measureSetTxt(r, r.measure || 'reps', r.kind));
  return hasLoad(r.weight) ? `${loadTimes(r.weight)}${esc(r.reps)}` : `${esc(r.reps)} reps`;
}

// Volume : écart avec la dernière séance du même type, rien s'il n'y en a pas ou s'il est nul
// Valeur d'une tuile du bilan : l'unité (« min », « h », « t », « kg ») au corps du nombre, comme l'historique (panel t5) ;
// elle peut passer dessous (« 19,6 k » puis « lbs ») pour tenir dans un tiers d'iPhone SE (panel du 07/11)
function sumTileValueHtml(txt) {
  // « 936 kg » jamais coupé entre le nombre et l'unité
  return esc(txt).replace(/(\d) (?=[A-Za-z])/g, '$1\u00a0').replace(/[A-Za-z]+(?: [A-Za-z]+)?/g, u => `<span class="sum-tile__unit">${u}</span>`);
}

// « ↑ 32 kg sur la dernière fois » : l'écart dit par rapport à quoi (panel t5 : « ↑ 32 kg » seul se lisait comme une
// charge ou un record ; panel t6 : pas d'anglicisme « vs ») ; VoiceOver entend la phrase entière. Écart sous 1 % du
// volume : rien (panel t6 : + 0,6 % mis en avant en vert gras comme un progrès)
// Durée sous la minute : « < 1 min », dit « moins d'une minute » (juges du 26/11 : « 0 min » après une séance courte)
function sumDurationHtml(ms) {
  if ((ms || 0) >= 60000) return sumTileValueHtml(fmtDuration(ms));
  return `<span aria-hidden="true">&lt;\u00a01<span class="sum-tile__unit">\u00a0min</span></span><span class="visually-hidden">moins d'une minute</span>`;
}

function summaryDeltaHtml(delta, volume = 0) {
  if (delta === null || Math.round(delta) === 0 || Math.abs(delta) < volume * 0.01) return '';
  const v = fmtVolume(Math.abs(delta)), up = delta > 0;
  // Juges du 26/11 : « ↑ 124 kg sur la dernière fois » mal dit, sur 3 lignes : « 124 kg de plus », puis « que la dernière
  // fois » dessous ; en mots, sans signe ni flèche (panel t6 : pas de signe moins)
  const more = up ? 'de plus' : 'de moins';
  return `<span class="sum-tile__delta ${up ? 'sum-tile__delta--up' : ''}"><span aria-hidden="true"><span class="sum-tile__delta-n">${v} ${more}</span> <span class="sum-tile__delta-why">que la dernière fois</span></span><span class="visually-hidden">, ${v} ${more} que la dernière fois</span></span>`;
}

function summaryRecordsHtml(records) {
  if (!records.length) return '';
  return `
        <div class="sum-section-title">Nouveaux records</div>
        <div class="sum-list sum-records">
          ${records.map(r => `
            <div class="sum-row sum-record">
              ${medalSvg(24)}
              <div class="sum-row__main"><div class="sum-row__name">${esc(r.name)}</div><div class="sum-row__sub">${r.label}</div></div>
              <div class="sum-row__val num">${r.txt != null ? esc(r.txt) : summarySetTxt(r)}</div>
            </div>`).join('')}
        </div>`;
}

function summaryRowsHtml(rows) {
  return rows.map(r => `
            <div class="sum-row">
              <div class="sum-row__main"><div class="sum-row__name">${esc(r.name)}</div><div class="sum-row__sub">Meilleure série</div></div>
              <div class="sum-row__val num">${summarySetTxt(r)}</div>
              ${TREND_HTML[r.trend] || NO_TREND_HTML}
            </div>`).join('');
}

// Exercices de la séance dont l'app ne connaît pas les muscles : choisis ici plutôt qu'en pleine série
function summaryUnknownMusclesHtml(h) {
  const index = chosenMusclesIndex();
  const names = [...new Map((h?.exercises || []).filter(e => !musclesKnown(exerciseMuscles(e, index)))
    .map(e => [normName(e.name), e.name])).values()];
  if (!names.length) return '';
  return `
        <div class="sum-section-title">Muscles à choisir</div>
        <div class="sum-list">
          ${names.map(n => `
            <button class="sum-row sum-row--action" data-action="declare-muscles" data-name="${esc(n)}">
              <div class="sum-row__main"><div class="sum-row__name">${esc(n)}</div><div class="sum-row__sub">Pour la récupération et Progrès</div></div>
              <span class="sum-row__cta">Choisir</span>
            </button>`).join('')}
        </div>`;
}

// Ordre de la séance faite (Faire maintenant, Plus tard, exercice ajouté « Ensuite ») différent de celui du programme :
// un toucher le garde pour la prochaine fois (retour du 10/11 et réponse du coach : « ça te le garde en mémoire »).
// Jamais automatique : « Plus tard » sert aussi à contourner une machine prise un jour. Programme reçu d'un coach :
// c'est la copie de l'élève qui change (comme Programme › Séance › Modifier).
function summaryOrderList(sm) { return data.programmes[sm.programme]?.exercises?.[sm.category] || null; }
// orderIds : ordre de la séance à la fin (orderByStart sur toute la liste : exercices commencés à leur place, puis ceux
// pas faits dans l'ordre de la séance), posé par « Terminer » ; sinon l'ordre de l'historique
function summaryOrderNext(sm, h) { return orderProgrammeLike(summaryOrderList(sm), sm.orderIds || (h?.exercises || []).map(blockKey)); }
function summaryOrderHtml(sm, h) {
  if (sm.orderKept) return `
        <div class="sum-list sum-order" id="sumOrder" role="status" tabindex="-1">
          <div class="sum-row">
            <div class="sum-row__main"><div class="sum-row__name">Ordre gardé</div><div class="sum-row__sub">La prochaine séance ${esc(sessionTitle(sm.category, sm.programme))} suivra cet ordre</div></div>
            <span class="sum-order__check" aria-hidden="true">${icon('checkmark', 18)}</span>
          </div>
        </div>`;
  if (!summaryOrderNext(sm, h)) return '';
  return `
        <div class="sum-list sum-order" id="sumOrder">
          <button class="sum-row sum-row--action" data-action="summary-keep-order">
            <div class="sum-row__main"><div class="sum-row__name">Garder cet ordre</div><div class="sum-row__sub">Même ordre à la prochaine séance</div></div>
            <span class="sum-row__cta">Garder</span>
          </button>
        </div>`;
}

// Personnage face et dos en tête du bilan, muscles de la séance en rouge (même composant que l'historique et l'image
// partagée) : le moment le plus gratifiant n'est plus tout en texte (panel efficacité-design du 30/11). '' quand l'app ne
// connaît aucun muscle de la séance. Décoratif pour VoiceOver : les muscles sont dits par la liste des exercices.
function summaryBodyHtml(h) {
  const levels = h ? sessionMuscleLevels(h) : {};
  return Object.keys(levels).length ? bodyMapHtml(levels, { view: 'both', className: 'sum-hero__body' }) : '';
}

function renderSummary() {
  const sm = lastSummary;
  if (!sm) return renderDashboard();
  const meta = sessionMeta(sm.category, sm.programme);
  const h    = data.history.find(x => x.id === sm.id);
  const date = fmtDate(sm.date, 'day') + ' · ' + entryTimeText(sm);   // passée minuit : « dimanche 28 février · 23:50 → 00:10 »
  // Médailles animées au premier affichage seulement (le bilan se redessine : poids du corps, muscles…)
  const pop = !sm.shown;
  sm.shown = true;
  return `
    <div class="view summary${pop ? ' summary--pop' : ''}" style="--cat-color:${meta.color}">
      <div class="summary-content">
        <div class="sum-head">
          <h1 class="sum-title">${esc(sessionTitle(sm.category, sm.programme))}</h1>
          <div class="sum-date">${esc(date)}</div>
          <p class="sum-line">${sm.recordCount ? medalSvg(18) : ''}<span>${esc(summaryLine(sm))}</span></p>
        </div>
        <div class="sum-tiles sum-tiles--hero">
          <div class="sum-tile"><div class="sum-tile__label">Durée</div><div class="sum-tile__value num">${sumDurationHtml(sm.duration)}</div></div>
          ${sm.volume > 0 || !sm.reps
            ? `<div class="sum-tile sum-tile--hero">${summaryBodyHtml(h)}<div class="sum-tile__label">Soulevé</div><div class="sum-tile__value num">${sumTileValueHtml(fmtVolume(sm.volume))}</div>${summaryDeltaHtml(sm.delta, sm.volume)}</div>`
            : `<div class="sum-tile sum-tile--hero">${summaryBodyHtml(h)}<div class="sum-tile__label">Reps</div><div class="sum-tile__value num">${sm.reps}</div></div>`}
          <div class="sum-tile"><div class="sum-tile__label">Séries</div><div class="sum-tile__value num">${sm.sets}</div></div>
        </div>
        ${sm.needsBodyKg ? `<button class="sum-hint" data-action="set-body-weight">Ajoute ton poids pour compter les exercices au poids du corps ${icon('chevron.right', 14)}</button>` : ''}
        ${shareStoryButton(sm.id, 'sum-share')}
        ${summaryRecordsHtml(sm.records)}
        ${summaryStrengthHtml(h)}
        <div class="sum-section-title">Exercices</div>
        <div class="sum-list">
          ${summaryRowsHtml(sm.rows)}
        </div>
        ${summaryOrderHtml(sm, h)}
        ${summaryUnknownMusclesHtml(h)}
        <div class="sum-section-title">Notes</div>
        <textarea id="summaryNotes" class="sum-notes" rows="3" maxlength="${SESSION_NOTES_MAX}" placeholder="Comment s'est passée la séance ?"
                  aria-label="Notes de séance">${esc(h?.notes || '')}</textarea>
        ${coachNotesHint()}
        ${summarySocialGroup(h)}
        ${stravaSummaryGroup(h)}
        <div class="sum-done-bar"><button class="sum-done" data-action="summary-done">Terminé</button></div>
      </div>
    </div>`;
}

// Poids du corps saisi depuis le bilan : la séance le reçoit et le bilan est recalculé (volume, indication)
function refreshSummaryBodyKg() {
  const h = lastSummary && data.history.find(x => x.id === lastSummary.id);
  if (!h || h.bodyKg || !currentBodyKg()) return;
  if (storableBodyKg()) h.bodyKg = storableBodyKg();   // pesée de Santé : relue, jamais gardée
  lastSummary = { ...buildSummary(h), orderKept: lastSummary.orderKept, orderIds: lastSummary.orderIds };
}

// Notes du bilan : enregistrées au fil de la frappe
// Note longue (panel controle-champs t5 : 3 lignes visibles, la 4e coupée, en texte très grand) : la zone grandit avec le
// texte jusqu'à la moitié de l'écran, puis défile ; le message d'un collage coupé reste à l'écran
function fitSummaryNotes(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, Math.round(innerHeight * 0.5))}px`;
  const warn = el.dataset.fieldNote && document.getElementById(el.dataset.fieldNote);
  if (warn?.classList.contains('field-warn')) warn.scrollIntoView({ block: 'center' });
}
let summaryNotesTimer = null;
function summaryNotesInput(value) {
  const h = lastSummary && data.history.find(x => x.id === lastSummary.id);
  if (!h) return;
  const v = hasVisible(value) ? value.trim() : '';   // espaces ou invisibles seuls (U+200B) : pas de note
  h.notes = v === h.notes ? v : clipEdit(v, h.notes, SESSION_NOTES_MAX).trim();   // jamais plus courte que la note d'avant
  clearTimeout(summaryNotesTimer);
  summaryNotesTimer = setTimeout(flushSummaryNotes, 300);
}
// Note tapée dans les 300 ms avant la mise en arrière-plan ou la fermeture : enregistrée tout de suite (js/app/init.js,
// visibilitychange et pagehide ; campagne du 07/12 : iOS tuait l'app avant l'enregistrement)
function flushSummaryNotes() {
  if (!summaryNotesTimer) return;
  clearTimeout(summaryNotesTimer);
  summaryNotesTimer = null;
  save();
}

// ── Terminer la séance ──────────────────────────────────────

// Feuille « Terminer la séance ? » : 'save', 'discard' ou rien (continuer)
function askFinishSession(done, total) {
  const dur = fmtDuration(boundDuration(Date.now() - activeSession.startedAt));
  return dialog({ type: 'sheet',
    title: done ? 'Terminer la séance ?' : 'Aucune série validée',
    message: done ? `${done} / ${total} séries · ${dur}` : 'Valide au moins une série pour enregistrer la séance.',
    actions: [
      ...(done ? [{ label: 'Enregistrer la séance', value: 'save', style: 'preferred' }] : []),
      { label: 'Abandonner la séance', value: 'discard', style: 'destructive' },
      { label: done ? 'Continuer' : 'Continuer la séance', style: 'cancel' },
    ] });
}

// Séance close sans bilan : retour à l'accueil avec un message
function leaveSession(message) {
  endSession();
  routeTo('dashboard'); startTicker();
  showToast(message);
}

// Entrée d'historique : seules les séries validées, exercices vides écartés
function sessionHistoryEntry(sp, sc) {
  const end = Date.now(), start = activeSession.startedAt;
  // Passée minuit (commencée la veille, finie ce jour) : datée de son début, fin gardée dans endedAt (entryEnd, js/core/util.js).
  // Pas pour une horloge changée pendant la séance (début après la fin, ou plus long que SESSION_MAX_MS)
  const overnight = Number.isFinite(start) && start < end && end - start <= SESSION_MAX_MS && localISO(start) !== localISO(end);
  const entry = {
    id:         uid(),
    programme:  sp,
    category:   sc,
    date:       overnight ? start : end,
    ...(overnight ? { endedAt: end } : {}),
    duration:   boundDuration(end - start),   // jamais négative ni de plusieurs jours (horloge changée)
    notes:      hasVisible(sessionNotes) ? clipText(sessionNotes.trim(), SESSION_NOTES_MAX).trim() : '',
    ...(storableBodyKg() ? { bodyKg: storableBodyKg() } : {}),
    ...(newSessionHidden() ? { hidden: true } : {}),   // Réglages › Social et coach › Séances visibles par défaut éteint
    exercises:  orderByStart(activeSession.exercises)   // ordre où les exercices ont été commencés
      .map(ex => ({
        exId: ex.exId || resolveExId(sp, sc, ex.name),
        name: ex.name,
        ...blockFields(ex),   // rang et rôle du bloc (js/data/blocks.js) : « Avant » du même bloc la prochaine fois
        ...(storedMeasure(ex) ? { measure: storedMeasure(ex) } : {}),
        ...(ex.tempo ? { tempo: ex.tempo } : {}),   // fait au tempo : plus dur, à ne pas comparer sans le savoir
        ...(ssId(ex) ? { ss: ex.ss } : {}),         // superset, affiché comme tel dans Historique et pour les abonnés
        ...(cleanGrip(ex.grip, ex) ? { grip: cleanGrip(ex.grip, ex) } : {}),   // prise (js/data/grips.js), même exercice pour les records
        ...(cleanNote(ex.note) ? { note: cleanNote(ex.note) } : {}),   // note d'exercice (js/data/notes.js), relue la prochaine fois
        // Premier bras d'un exercice noté par bras (js/data/unilateral.js), pour nommer les côtés dans l'historique
        ...(ex.sideFirst === 'droit' && ex.sets.some(hasSide2) ? { sideFirst: 'droit' } : {}),
        // warmup (js/data/warmup.js) et rir (js/data/rir.js) : champs facultatifs, ignorés par une version précédente
        sets: ex.sets.filter(s => s.done).map(s => ({ weight: s.weight, reps: s.reps, ...(s.dist ? { dist: s.dist } : {}), ...(s.machine ? { machine: s.machine } : {}),
          ...(isWarmupSet(s) ? { warmup: true } : {}), ...(cleanRir(s.rir) !== null ? { rir: cleanRir(s.rir) } : {}),
          ...(cleanNote(s.note) ? { note: cleanNote(s.note) } : {}),   // note de série (js/data/notes.js)
          ...techFields(s, { doneOnly: true }),   // technique et sous-séries validées (js/data/intensif.js)
          ...sideFields(s, { doneOnly: true }) })),   // second côté validé d'une série notée par bras (js/data/unilateral.js)
        // Charge prescrite par le coach, alignée sur les séries validées (js/data/coach-presc.js) : le coach voit l'écart
        ...(historyPresc(ex, ex.sets.filter(s => s.done)) ? { presc: historyPresc(ex, ex.sets.filter(s => s.done)) } : {}),
      }))
      .filter(ex => ex.sets.length),
  };
  ssNormalize(entry.exercises);   // exercice vide écarté : un groupe réduit à un seul n'en est plus un
  return entry;
}

// Enregistre la séance ; stockage plein : rien n'est perdu, la séance reste active et on propose
// d'exporter (séance comprise) avant de tout remettre comme avant. Renvoie l'entrée, ou null.
async function saveSessionEntry() {
  const sp = activeSession.programme, sc = activeSession.category;
  // Séance libre : ni programme ni délai de récupération (FREE n'entre jamais dans data.programmes)
  if (sp !== FREE && !data.programmes[sp]) data.programmes[sp] = { exercises: {}, timers: {}, cooldowns: {} };
  const timers    = sp === FREE ? {} : data.programmes[sp].timers;
  const prevTimer = timers[sc] ?? null;
  const entry     = sessionHistoryEntry(sp, sc);
  // Records battus, notés dans la séance (partagés avec elle : amis, coach) ; tableau vide sans record
  entry.records   = sessionRecords(entry, data.history);
  timers[sc] = entryEnd(entry);   // récupération depuis la fin, même datée de la veille (passée minuit)
  data.history.unshift(entry);
  data.history.sort(newestFirst);   // séance passée du jour (midi) plus récente qu'une séance finie le matin (SB-453)
  recomputePRFromHistory();
  if (save(true)) return entry;

  const act = await dialog({ title: 'Espace de stockage plein',
    message: 'Exporte tes données pour ne pas perdre cette séance.',
    actions: [
      { label: 'Plus tard', style: 'cancel' },
      { label: 'Exporter', value: 'export', style: 'preferred' },
    ] });
  if (act === 'export') await exportData(themePref());
  data.history = data.history.filter(h => h !== entry);
  timers[sc] = prevTimer;
  recomputePRFromHistory();
  return null;
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'finish-session': async () => {
    if (editingSet && !saveEditedSet()) return;   // correction en cours d'une série validée : enregistrée d'abord
    closeSessSheets();
    const { total, done } = sessionSetCounts();
    const choice = await askFinishSession(done, total);
    if (choice === 'discard') {
      if (done && !(await confirmSheet('Abandonner la séance ?', `Les ${done} séries validées seront perdues.`, 'Abandonner'))) return;
      leaveSession('Séance abandonnée');
      return;
    }
    if (choice !== 'save') return;
    // Mode lecture seule (verrou allumé, plus le droit d'écrire) : l'abonnement est proposé et la
    // séance en cours reste en cours, avec toutes ses séries. Rien n'est supprimé.
    // Séance COMMENCÉE avec le droit d'écrire (writeOk) : elle s'enregistre même si l'accès a pris fin
    // pendant la séance ; le serveur l'accepte dans sa grâce bornée (24 h après la fin de l'accès,
    // 2 séances au plus), et s'il la refuse quand même, elle reste sur l'iPhone sans rien perdre.
    if (!activeSession.writeOk && !(await accessGate())) return;

    // La séance a pu disparaître entre-temps (séance perso supprimée, import) : elle est
    // enregistrée quand même : l'historique sait afficher une catégorie inconnue (sessionMeta)
    const entry = await saveSessionEntry();
    if (!entry) return;
    syncWorkoutToHealth(entry);   // app iOS : entraînement dans Santé, sans attendre
    // Bilan : records notés à l'enregistrement (et 1RM estimé battu, pour soi)
    lastSummary = buildSummary(entry);
    lastSummary.orderIds = orderByStart(activeSession.exercises).map(blockKey);   // « Garder cet ordre » (summaryOrderHtml), par bloc
    if (lastSummary.records.length) recordSound(); else finishSound();
    haptic(lastSummary.recordCount ? 'success' : 'light');   // record : avec la médaille qui apparaît (css/session.css)
    endSession();
    openSummary(); window.scrollTo(0, 0);
    // Le bilan montre déjà que la séance est enregistrée : pas de toast sur son titre, annonce VoiceOver.
    // Ferme le toast « Série validée · Annuler » de la dernière série, devenu sans objet.
    document.querySelectorAll('.toast').forEach(t => t.remove());
    announce('Séance enregistrée');
  },
  'summary-keep-order': () => {
    const sm = lastSummary, list = sm && summaryOrderList(sm);
    const next = list && summaryOrderNext(sm, data.history.find(x => x.id === sm.id));
    if (!next) return;
    list.splice(0, list.length, ...next);
    save();
    sm.orderKept = true;
    haptic();
    render();
    $('#sumOrder')?.focus({ preventScroll: true });   // VoiceOver lit « Ordre gardé » à la place du bouton touché
  },
  'summary-done': () => {
    const ta = $('#summaryNotes');
    if (ta) summaryNotesInput(ta.value);
    clearTimeout(summaryNotesTimer);
    save();
    lastSummary = null;
    routeTo('dashboard'); startTicker();
  },
});
