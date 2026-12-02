// ═══════════════════════════════════════════════════════════
//  Réglages › Données › Sauvegarde › Importer depuis une autre app (Hevy, Strong ; mesures Hevy)
//  Choix du fichier CSV, aperçu (séances, exercices reconnus ou à créer, liens à la main), import.
//  Logique dans js/data/import-csv.js ; ici seulement l'écran et l'enregistrement.
// ═══════════════════════════════════════════════════════════
'use strict';

// Import en cours d'aperçu : fichier lu, liens posés à la main, options
let imp = null;
const IMP_LIST_MAX = 200;   // noms à créer affichés au plus (le reste est compté)
const IMP_SOURCE = { hevy: 'Hevy', strong: 'Strong' };
// Nombre passé à t() : écrit tel quel en français (comme avant, « 1032 »), à l'anglaise en anglais (« 1,032 »)
const impN = n => (isEn() ? n : String(n));

// Fichier choisi : lu, reconnu, puis l'aperçu s'ouvre ; sinon un message dit quoi exporter
function importOtherAppText(text) {
  // Mesures Hevy (Export Measurements) : leur propre aperçu
  const measures = readMeasuresCsv(text);
  if (measures.reason !== 'format') {
    if (measures.ok) openMeasuresImport(measures);
    else showToast(measures.reason === 'size' ? t('csv.fileTooBig') : t('csv.noMeasures'), { error: true, duration: 6000 });
    return;
  }
  const plan = readImportCsv(text);
  if (!plan.ok) {
    const msg = plan.reason === 'size' ? t('csv.fileTooBig')
      : plan.reason === 'empty' ? t('csv.noSessions')
      : t('csv.notRecognized');
    showToast(msg, { error: true, duration: 6000 });
    return;
  }
  imp = { plan, links: {}, keepWarmups: false, unit: data.unit === 'lbs' ? 'lbs' : 'kg' };
  openImportPreview();
}

// Essai à blanc sur une copie : ce que l'import ferait avec les choix actuels (doublons compris)
function importDryRun() {
  return applyImport(imp.plan, imp, clone(data));
}

function importPreviewHtml() {
  const { plan } = imp;
  const r = importDryRun();
  const first = plan.sessions[0].date, last = plan.sessions.at(-1).date;
  // « du 14 janv. au 1 févr. 2026 » (année du début seulement si elle diffère)
  const y = ts => new Date(ts).getFullYear();
  const day = ts => `${fmtDate(ts, 'short')}${y(ts) !== y(last) || ts === last ? ` ${y(ts)}` : ''}`;
  const range = plan.sessions.length === 1 ? t('csv.rangeOn', { day: day(first) }) : t('csv.rangeFromTo', { from: day(first), to: day(last) });
  const unknown = plan.names.filter(n => !n.match);
  const row = (label, value) => `<li class="sheet-list__row"><span>${label}</span><span class="sheet-list__meta num">${value}</span></li>`;
  const linkRow = n => {
    const linked = imp.links[n.raw];
    return `<li class="sheet-list__row imp-row">
      <span class="imp-row__body"><span class="imp-row__name">${esc(n.raw)}</span>
        <span class="imp-row__sub">${linked ? `→ ${esc(exName(linked))}` : t('common.sessions', { n: impN(n.count) })}</span></span>
      <button class="imp-row__btn" data-action="imp-link" data-raw="${esc(n.raw)}" aria-label="${t(linked ? 'csv.linkEditAria' : 'csv.linkAria', { name: esc(n.raw) })}">${linked ? t('csv.linkEdit') : t('csv.link')}</button>
    </li>`;
  };
  return `
    <div class="imp" id="impSheet">
      <p class="imp__lead">${t('common.sessions', { n: impN(plan.sessions.length) })} ${esc(range)}.</p>
      <ul class="sheet-list">
        ${row(t('csv.rowAdd'), r.added)}
        ${r.duplicates ? row(t('csv.rowDup'), r.duplicates) : ''}
        ${row(t('csv.rowRecognized'), `${r.recognized} / ${plan.names.length}`)}
        ${r.created ? row(t('csv.rowCreated'), r.created) : ''}
        ${plan.skippedRows ? row(t('csv.rowSkipped'), plan.skippedRows) : ''}
      </ul>
      ${plan.weightUnit ? '' : `
      <div class="imp__ctl">
        <span class="imp__ctl-label">${t('csv.unitLabel')}</span>
        <div class="segmented seg-sm" role="group" aria-label="${t('csv.unitAria')}">
          ${['kg', 'lbs'].map(u => `<button class="segmented__btn ${imp.unit === u ? 'segmented__btn--active' : ''}" aria-pressed="${imp.unit === u}" data-action="imp-unit" data-val="${u}">${u === 'kg' ? 'kg' : 'lb'}</button>`).join('')}
        </div>
      </div>`}
      ${plan.warmups ? `
      <ul class="sheet-list">
        <li class="sheet-list__row imp-row">
          <button class="imp__switch" data-action="imp-warmups" role="switch" aria-checked="${imp.keepWarmups}">
            <span class="imp-row__body"><span class="imp-row__name">${t('csv.keepWarmups')}</span>
              <span class="imp-row__sub">${t('csv.warmupsSub', { sets: t('common.sets', { n: impN(plan.warmups) }) })}</span></span>
            ${switchHtml(imp.keepWarmups)}
          </button>
        </li>
      </ul>` : ''}
      ${unknown.length ? `
      <div class="imp__title">${t('csv.unknownTitle', { n: impN(unknown.length) })}</div>
      <ul class="sheet-list">${unknown.slice(0, IMP_LIST_MAX).map(linkRow).join('')}
        ${unknown.length > IMP_LIST_MAX ? `<li class="sheet-list__row"><span class="imp-row__sub">${t('csv.andMore', { n: impN(unknown.length - IMP_LIST_MAX) })}</span></li>` : ''}
      </ul>` : ''}
      <p class="imp__foot">${t('csv.foot', { source: IMP_SOURCE[plan.format], account: account.user ? t('csv.footAccount') : '' })}</p>
    </div>`;
}

function refreshImportPreview() {
  const el = $('#impSheet');
  if (el) el.outerHTML = importPreviewHtml();
}

async function openImportPreview() {
  const plan = imp.plan;
  const done = await sheet({ title: t('csv.sheetTitle', { source: IMP_SOURCE[plan.format] }), cancel: t('common.cancel'), confirm: t('csv.confirm'),
    body: importPreviewHtml(), onConfirm: () => { runImport(); return true; } });
  if (done === null) imp = null;
}

// Import : copie d'avant gardée pour « Annuler » ; la synchro attend la fin de ce délai (rien ne part
// d'une séance qu'on pourrait retirer). Stockage plein : la donnée d'avant est remise.
function runImport() {
  if (!imp) return;
  const previous = JSON.stringify(data);
  // Programme actif jamais fait (le PPL d'office, celui conseillé au premier lancement) : le programme importé le remplace,
  // ses séances et ses records se rangent dessous dans Progrès (Karim le 26/11 : exercices de Hevy éparpillés sous un PPL vide)
  // Seulement un programme intégré : un programme créé ou reçu d'un coach (isUserProg) n'est jamais remplacé, même pas encore fait
  const untouched = !isUserProg(data.activeProgramme) && !(data.history || []).some(h => h.programme === data.activeProgramme);
  const r = applyImport(imp.plan, imp);
  imp = null;
  if (!r.added) {
    data = JSON.parse(previous);
    showToast(r.duplicates ? t('csv.nothingDup') : t('csv.nothing'));
    return;
  }
  try { localStorage.setItem(BACKUP_KEY, previous); } catch { /* copie de secours facultative */ }
  accountHoldSync(IMPORT_UNDO_MS);
  recomputePRFromHistory();
  if (!save()) { data = JSON.parse(previous); showToast(t('csv.storageFull'), { error: true }); return; }
  const switched = untouched && r.programme && data.activeProgramme !== r.programme && data.userProgrammes?.[r.programme];
  if (switched) { addMyProgramme(r.programme); activateProgramme(r.programme); save(); }
  syncTimersFromHistory();
  render();
  const extra = [switched ? t('csv.switched', { name: data.userProgrammes[r.programme].name }) : '', r.duplicates ? t('csv.dupPresent', { n: impN(r.duplicates) }) : '', r.created ? t('csv.created', { n: impN(r.created) }) : ''].filter(Boolean);
  showToast(t('csv.success', { what: t('common.sessions', { n: impN(r.added) }), extra: extra.length ? ` (${extra.join(', ')})` : '' }), {
    action: t('csv.undo'), duration: IMPORT_UNDO_MS,
    onAction: () => { undoImport(previous); render(); showToast(t('csv.undone')); },
  });
}

// ── Mesures Hevy : pesées et mensurations (js/data/import-measures.js) ──
// Aperçu calculé sur une copie, puis import avec « Annuler » comme pour les séances. Rien ne part sur le
// compte (pesées et mensurations restent sur l'appareil) : pas d'attente de synchro.
function measuresPreviewHtml(plan) {
  const r = applyMeasuresImport(plan, clone(data));
  const first = plan.days[0].date, last = plan.days.at(-1).date;
  const y = ts => new Date(ts).getFullYear();
  const day = ts => `${fmtDate(ts, 'short')}${y(ts) !== y(last) || ts === last ? ` ${y(ts)}` : ''}`;
  const range = plan.days.length === 1 ? t('csv.rangeOn', { day: day(first) }) : t('csv.rangeFromTo', { from: day(first), to: day(last) });
  const row = (label, value) => `<li class="sheet-list__row"><span>${label}</span><span class="sheet-list__meta num">${value}</span></li>`;
  const skipped = plan.skippedRows + plan.outOfRange;
  return `
    <div class="imp" id="impSheet">
      <p class="imp__lead">${t('csv.measDays', { n: impN(plan.days.length) })} ${esc(range)}.</p>
      <ul class="sheet-list">
        ${row(t('csv.rowWeights'), r.weights)}
        ${row(t('csv.rowMeasures'), r.measures)}
        ${r.kept ? row(t('csv.rowKept'), r.kept) : ''}
        ${skipped ? row(t('csv.rowSkippedVals'), skipped) : ''}
      </ul>
      ${r.dropped ? `<p class="imp__foot">${t('csv.droppedFoot', { dropped: t('csv.dropped', { n: impN(r.dropped) }), max: impN(BODY_MEASURE_MAX) })}</p>` : ''}
      ${plan.ignored.length ? `<p class="imp__foot">${t('csv.ignored', { list: esc(plan.ignored.join(', ')) })}</p>` : ''}
      <p class="imp__foot">${t('csv.measFoot', { health: healthEnabled() ? t('csv.measHealth') : '', phone: thisPhone() })}</p>
    </div>`;
}

async function openMeasuresImport(plan) {
  await sheet({ title: t('csv.measTitle'), cancel: t('common.cancel'), confirm: t('csv.confirm'),
    body: measuresPreviewHtml(plan), onConfirm: () => { runMeasuresImport(plan); return true; } });
}

function runMeasuresImport(plan) {
  const previous = JSON.stringify(data);
  const r = applyMeasuresImport(plan);
  if (!r.weights && !r.measures) {
    data = JSON.parse(previous);
    showToast(r.kept ? t('csv.nothingNoted') : t('csv.nothing'));
    return;
  }
  try { localStorage.setItem(BACKUP_KEY, previous); } catch { /* copie de secours facultative */ }
  if (!save()) { data = JSON.parse(previous); showToast(t('csv.storageFull'), { error: true }); return; }
  if (r.weights) coachShareWeightsChanged();   // pesées partagées avec le coach (case cochée) : la liste repart
  if (r.measures) coachShareMeasuresChanged();   // mensurations partagées (case cochée) : pareil
  render();
  const parts = [r.weights ? t('csv.weighins', { n: impN(r.weights) }) : '', r.measures ? t('csv.measurements', { n: impN(r.measures) }) : ''].filter(Boolean);
  showToast(t('csv.success', { what: parts.join(', '), extra: '' }), {
    action: t('csv.undo'), duration: IMPORT_UNDO_MS,
    onAction: () => { undoImport(previous); if (r.weights) coachShareWeightsChanged(); if (r.measures) coachShareMeasuresChanged(); render(); showToast(t('csv.undone')); },
  });
}

// ── Relier un nom non reconnu à un exercice de la bibliothèque ──
let impLinkRaw = null;
function impPickListHtml(q) {
  const names = catalogueNames();
  const query = q.trim();
  const base = impLinkRaw.match(/^(.*?)\s*\(/)?.[1] || impLinkRaw;
  let list;
  if (!query) {
    const near = closestExercises(names, base, 5);
    list = near.length ? near : [];
  } else {
    list = names.map(n => ({ n, score: exerciseMatchScore(n, query) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.n);
    if (!list.length) list = closestExercises(names, query, 5);
  }
  const rows = list.slice(0, 40).map(n => `<button class="imp-pick" data-action="imp-pick" data-name="${esc(n)}"><span class="imp-row__body"><span>${esc(exName(n))}</span>${exMusclesSubHtml({ name: n }, 'imp-row__sub')}</span></button>`).join('');
  const keep = imp.links[impLinkRaw] ? `<button class="imp-pick imp-pick--keep" data-action="imp-pick" data-name="">${t('csv.keepAsIs', { name: esc(impLinkRaw) })}</button>` : '';
  return `${!query && list.length ? `<div class="imp__hint">${t('csv.closest')}</div>` : ''}${rows || `<div class="sheet-empty">${t('csv.noExercise')}</div>`}${keep}`;
}

async function openImportLinkSheet(raw) {
  impLinkRaw = raw;
  await sheet({ title: t('csv.linkTitle'), cancel: t('common.cancel'), confirm: '', focus: '#impSearch',
    body: `<p class="imp__lead">${t('csv.linkLead', { name: esc(raw) })}</p>
      <input type="search" id="impSearch" maxlength="${SEARCH_MAX}" class="search" placeholder="${t('csv.searchPh')}" autocomplete="off" aria-label="${t('csv.searchAria')}">
      <div class="sheet-list imp-pick-list" id="impPickList">${impPickListHtml('')}</div>` });
  impLinkRaw = null;
}

// Saisie dans la recherche de la feuille de lien
document.addEventListener('input', ev => {
  if (ev.target?.id !== 'impSearch') return;
  const list = $('#impPickList');
  if (list) list.innerHTML = impPickListHtml(ev.target.value.slice(0, 80));
});

// Ferme la feuille la plus haute (celle du lien), la feuille d'aperçu reste dessous
function closeTopSheet() {
  const roots = document.querySelectorAll('.sheet-root:not(.sheet-root--out)');
  roots[roots.length - 1]?._close?.(null);
}

registerActions({
  'import-other-app': () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.csv,text/csv,text/comma-separated-values,text/plain';
    inp.onchange = ev => {
      const file = ev.target.files[0]; if (!file) return;
      if (file.size > IMPORT_MAX_BYTES) { showToast(t('csv.fileTooBig'), { error: true }); return; }
      const reader = new FileReader();
      reader.onload = re => importOtherAppText(String(re.target.result));
      reader.readAsText(file);
    };
    inp.click();
  },
  'imp-unit': (e, el) => {
    if (!imp || !['kg', 'lbs'].includes(el.dataset.val)) return;
    imp.unit = el.dataset.val; refreshImportPreview();
  },
  'imp-warmups': () => {
    if (!imp) return;
    imp.keepWarmups = !imp.keepWarmups; refreshImportPreview();
  },
  'imp-link': (e, el) => { if (imp) openImportLinkSheet(el.dataset.raw); },
  'imp-pick': (e, el) => {
    if (!imp || impLinkRaw === null) return;
    const name = el.dataset.name;
    if (name && catalogueEntry(name)) imp.links[impLinkRaw] = catalogueEntry(name).name; else delete imp.links[impLinkRaw];
    closeTopSheet();
    refreshImportPreview();
  },
});
