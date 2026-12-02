// ═══════════════════════════════════════════════════════════
//  Importer un programme (docs/IMPORT_PROGRAMME.md) : le coach colle son programme (message, tableau, texte d'un
//  PDF) ou choisit un fichier, l'app le comprend et le montre à vérifier avant de l'enregistrer.
//  Routes : plan-import:texte[:élève] (coller ou choisir un fichier), plan-import:verifier[:élève] (« Vérifier
//  l'import » : ligne source au-dessus, ce qui est compris dessous ; « À vérifier » et « Pas compris » sur un fond
//  gris, jamais en orange, réservé aux boutons). Un toucher sur une ligne : changer l'exercice, les séries et reps,
//  ou la retirer. Chaque exercice corrigé est retenu (js/data/plan-aliases.js) pour le prochain import.
//  Accès : Programme › Ajouter un programme, et la fiche d'un élève (coach). Logique : js/data/plan-*.js ;
//  lecture d'un PDF : js/features/plan-pdf.js. Renfort de l'IA (docs/IMPORT_IA.md) : « Lire avec l'aide de l'IA »,
//  proposé quand le moteur hésite (js/data/plan-ai.js), appel à la fonction serveur plan-import-ai.
// ═══════════════════════════════════════════════════════════
'use strict';

const PIMP_TEXT_MAX = 20000;   // caractères collés (un programme de 6 séances tient en 3 000)
const PIMP_FILE_MAX = 15 * 1024 * 1024;
// Import en cours : texte collé, brouillon compris, nom, élève (coach), corrections à retenir { brut: nom }
let pimp = null;

function pimpState(student = null) {
  if (!pimp || pimp.student !== student) pimp = { text: '', draft: null, name: '', student, learn: {}, source: 'texte', photos: null, ai: null };
  return pimp;
}
function openPlanImport(student = null) {
  pimpState(student);
  navigate(makeRoute('plan-import', 'texte', ...(student ? [student] : [])));
}

// Lecture sur l'appareil, iPhone ou iPad (Apple Vision, dictée hors ligne : js/platform/plan-reader.js) : proposée seulement
// quand le module natif est là ; sinon l'écran reste sur Coller et Choisir un fichier
const pimpReader = () => typeof PlanReader !== 'undefined' && PlanReader.available === true;
// Dicter n'est proposé que si la dictée marche hors ligne sur cet appareil (status().onDevice, demandé une fois sans rien
// autoriser) : jamais de bascule vers les serveurs d'Apple (texte de NSSpeechRecognitionUsageDescription, Info.plist)
// En anglais, pas de dictée : le module natif ne reconnaît que le français (SFSpeechRecognizer fr-FR, PlanDictationPlugin.swift)
// et le moteur ne remet en lignes qu'une dictée française (planDictationText) ; à rouvrir avec une build qui prend la langue
let pimpDictOnDevice = null;
const pimpDictation = () => {
  if (isEn() || typeof PlanReader === 'undefined' || PlanReader.dictation?.available !== true) return false;
  if (pimpDictOnDevice === null) {
    pimpDictOnDevice = false;
    Promise.resolve(PlanReader.dictation.status()).then(r => {
      pimpDictOnDevice = r?.available === true && r?.onDevice === true;
      if (pimpDictOnDevice && routeName(currentRoute()) === 'plan-import') render();
    }).catch(() => {});
  }
  return pimpDictOnDevice === true;
};

// Pastille « Nouveau » sur « Importer un programme » (Programme › Ajouter un programme, fiche d'un élève) : grise, jusqu'au
// premier import enregistré sur cet appareil
const PIMP_DONE_KEY = 'ppl_pimp_done';
function pimpNewBadgeHtml() {
  let done = false;
  try { done = localStorage.getItem(PIMP_DONE_KEY) === '1'; } catch { /* stockage illisible : pastille montrée */ }
  return done ? '' : `<span class="pimp-new">${t('planimp.newBadge')}</span>`;
}
function pimpMarkDone() { try { localStorage.setItem(PIMP_DONE_KEY, '1'); } catch { /* pastille encore montrée */ } }

// ── Écran 1 : coller le texte ou choisir un fichier ──────────
function renderPimpText(student) {
  const st = pimpState(student || null);
  const who = student ? personName(coachStudent(student)) : '';
  return `
    <div class="view view--grouped pimp-view">
      ${navBar({ title: t('planimp.title') })}
      <div class="scr">
        <p class="pimp-lead">${who ? t('planimp.leadStudent', { name: esc(who) }) : t('planimp.leadSelf')}${pimpReader() ? t('planimp.leadSheet') : ''}${t('planimp.leadRest')}</p>
        ${pimpReader() || pimpDictation() ? `<div class="group pimp-sources">
          ${pimpReader() ? `<button class="cell cell--action" data-action="pimp-photo">${icon('camera', 20)}<span>${t('planimp.photo')}</span></button>
          <button class="cell cell--action" data-action="pimp-scan">${icon('doc.on.doc', 20)}<span>${t('planimp.scan')}</span></button>` : ''}
          ${pimpDictation() ? `<button class="cell cell--action" data-action="pimp-dictate">${icon('waveform', 20)}<span>${t('planimp.dictate')}</span></button>` : ''}
        </div>
        <div class="group-title">${t('planimp.orPaste')}</div>` : ''}
        <div class="group group--pad">
          <label class="sr-text" for="pimpText">${t('planimp.textLabel')}</label>
          <textarea id="pimpText" class="pimp-text" rows="10" autocapitalize="sentences" spellcheck="false"
            placeholder="${esc(t('planimp.placeholder')).replace(/\n/g, '&#10;')}">${esc(st.text)}</textarea>
        </div>
        <div class="group-foot">${t('planimp.textFoot')}</div>
        <div class="prog-info__actions">
          <button class="btn btn--primary btn--full" data-action="pimp-read">${t('planimp.readBtn')}</button>
        </div>
        <div class="group group--gap">
          <button class="cell cell--action" data-action="pimp-file">${icon('doc.text', 20)}<span>${t('planimp.chooseFile')}</span></button>
        </div>
        <div class="group-foot">${t('planimp.fileFoot')}${esc(pimpPrivacyText())}</div>
      </div>
    </div>`;
}

// Ce qui part, en clair (privacy.html, « corrections retenues à l'import d'un programme ») : la photo, la voix et le
// texte sont lus sur l'appareil ; avec un compte, le programme enregistré et les corrections y sont copiés
function pimpPrivacyText() {
  const what = pimpReader() ? (pimpDictation() ? 'planimp.privacyAll' : 'planimp.privacyPhoto') : 'planimp.privacyText';
  return `${t(what, { device: thisPhone() })} ${typeof account !== 'undefined' && account.user ? t('planimp.privacyAccount') : t('planimp.privacyNoAccount')}`;
}

// ── Écran 2 : Vérifier l'import ──────────────────────────────
const PIMP_LEVEL = { check: t('planimp.levelCheck'), unknown: t('planimp.levelUnknown') };
// Ce qui est compris d'une ligne, en clair : « 4 × 8 à 12 · repos 2 min · dernière série en drop set »
function pimpPrescText(p) {
  const bits = [];
  const reps = p.amrap ? 'max' : p.seconds ? t('planimp.secs', { n: fmtNum(p.seconds) }) : p.repMax !== undefined ? (p.repMin !== undefined && p.repMin < p.repMax ? t('planimp.repRange', { a: String(p.repMin), b: String(p.repMax) }) : `${p.repMax}`) : '';
  if (p.sets !== undefined && reps) bits.push(`${p.sets} × ${reps}`);
  else if (p.sets !== undefined) bits.push(t('common.sets', { n: p.sets }));
  else if (reps) bits.push(p.seconds ? reps : t('planimp.repsN', { r: reps }));
  if (p.rest > 0) bits.push(t('planimp.rest', { time: fmtRest(p.rest) }));
  if (p.rest === 0) bits.push(t('planimp.noRest'));
  if (p.load) bits.push(`${fmtNum(p.load)} kg`);
  if (p.pct) bits.push(t('planimp.pct', { v: fmtNum(p.pct) }));
  if (p.rpe) bits.push(`RPE ${fmtNum(p.rpe)}`);
  if (p.rir !== undefined) bits.push(`RIR ${p.rir}`);
  if (p.tempo) bits.push(`tempo ${p.tempo}`);
  if (p.tech) bits.push(p.tech === 'topback' ? t('planimp.topBack') : t(p.techWhere === 'all' ? 'planimp.techAll' : 'planimp.techLast', { tech: TECHS[p.tech].label.toLowerCase() }));
  if (p.uni) bits.push(t('planimp.perSide'));
  if (p.weighted) bits.push(t('planimp.weighted'));
  return bits.join(' · ');
}
function pimpWhyText(it) {
  if (it.level === 'unknown') return it.guess ? t('planimp.whyGuess', { name: exName(it.guess) }) : t('planimp.whyUnknown');
  const w = it.why || [];
  if (w.includes('illisible')) return t('planimp.whyIllegible');
  if (w.includes('photo')) return t('planimp.whyPhoto');
  if (w.includes('nom')) return t('planimp.whyName');
  if (w.includes('nombre')) return t('planimp.whyNumber');
  if (w.includes('matériel')) return t('planimp.whyEquip');
  if (w.includes('séries')) return t('planimp.whySets');
  if (w.includes('reps')) return t('planimp.whyReps');
  return '';
}
function pimpRowHtml(it) {
  const presc = pimpPrescText(it.presc);
  const lvl = PIMP_LEVEL[it.level];
  const why = pimpWhyText(it);
  const name = (it.name && exName(it.name)) || it.raw || t('planimp.exercise');
  const label = `${name}${presc ? `, ${presc}` : ''}${lvl ? `, ${lvl}` : ''}${it.ai ? t('planimp.rowAi') : ''}${t('planimp.rowLine', { src: it.src.trim() })}`;
  return `
    <button class="cell cell--nav pimp-row${it.level !== 'sure' ? ` pimp-row--${it.level}` : ''}" data-action="pimp-line" data-id="${esc(it.id)}" aria-label="${esc(label)}">
      <span class="cell__body">
        <span class="pimp-src" aria-hidden="true">${esc(clipText(it.src.trim(), 140))}</span>
        <span class="cell__title">${it.ss ? `<span class="pimp-ss" aria-hidden="true">${esc(it.ssTag || '')}</span>` : ''}${esc(name)}</span>
        ${presc ? `<span class="cell__sub num">${esc(presc)}</span>` : ''}
        ${lvl ? `<span class="cell__sub pimp-why">${esc(lvl)}${why ? ` · ${esc(why)}` : ''}</span>` : ''}
        ${it.ai && !lvl ? `<span class="cell__sub">${t('planimp.readWithAi')}</span>` : ''}
      </span>
      ${icon('chevron.right', 16)}
    </button>`;
}
function renderPimpReview(student) {
  const st = pimpState(student || null);
  const d = st.draft;
  if (!d) return renderPimpText(student);
  const items = d.sessions.flatMap(s => s.items).filter(it => !it.removed);
  const nCheck = items.filter(x => x.level === 'check').length, nUnk = items.filter(x => x.level === 'unknown').length;
  const summary = !items.length ? t('planimp.sumNone')
    : `${t('planimp.sumItems', { n: items.length })}${nCheck ? t('planimp.sumCheck', { n: nCheck }) : ''}${nUnk ? t('planimp.sumUnknown', { n: nUnk }) : ''}.`;
  const sessions = d.sessions.map((s, si) => {
    const list = s.items.filter(it => !it.removed);
    if (!list.length) return '';
    const tags = ssTags(list.map(it => ({ ss: it.ss })));
    list.forEach((it, k) => { it.ssTag = tags[k] || ''; });
    return `
        <div class="group-title pimp-sess"><span>${esc(s.label)}</span>
          <button class="pimp-sess__btn" data-action="pimp-session" data-i="${si}" aria-label="${t('planimp.renameAria', { name: esc(s.label) })}">${t('planimp.rename')}</button></div>
        <div class="group">${list.map(pimpRowHtml).join('')}</div>`;
  }).join('');
  const notes = d.lines.filter(l => l.role === 'note' && l.text.trim()).map(l => l.text.trim());
  const cut = pimpCutText(st);
  return `
    <div class="view view--grouped pimp-view">
      ${navBar({ title: t('planimp.reviewTitle') })}
      <div class="scr">
        <p class="pimp-lead" role="status">${esc(summary)}${items.length ? t('planimp.tapToFix') : ''}</p>
        ${pimpAiHtml(st, 'top')}
        ${cut ? `<div class="group pimp-cut"><div class="cell"><span class="cell__body"><span class="cell__title">${t('planimp.cutTitle')}</span><span class="cell__sub">${esc(cut)}</span></span></div></div>` : ''}
        <div class="group">
          <button class="cell cell--nav" data-action="pimp-name">
            <span class="cell__body"><span class="cell__sub">${t('planimp.progName')}</span><span class="cell__title">${esc(pimpName())}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>
        ${sessions}
        ${notes.length ? `
        <div class="group-title">${t('planimp.notesTitle', { n: notes.length })}</div>
        <div class="group pimp-notes">${notes.slice(0, 30).map(n => `<div class="cell"><span class="cell__body"><span class="cell__sub">${esc(clipText(n, 160))}</span></span></div>`).join('')}</div>
        <div class="group-foot">${t('planimp.notesFoot')}</div>` : ''}
        <div class="prog-info__actions">
          <button class="btn ${pimpAiProposed(st) ? 'btn--secondary' : 'btn--primary'} btn--full" data-action="pimp-save" ${items.length ? '' : 'disabled'}>${t('planimp.saveBtn')}</button>
          <button class="btn btn--secondary btn--full" data-action="pimp-edit-text">${t('planimp.editText')}</button>
        </div>
        ${pimpAiHtml(st, 'bottom')}
        <div class="group-foot">${st.student ? t('planimp.footStudent', { name: esc(personName(coachStudent(st.student))) }) : t('planimp.footSelf')}${t('planimp.footLearn')}</div>
      </div>
    </div>`;
}
// Limites atteintes : texte coupé à PIMP_TEXT_MAX ou par le moteur, 300 exercices, 14 séances (plan-parser.js) : dit en clair
function pimpCutText(st) {
  const c = st?.draft?.cut || {}, out = [];
  if (st?.pagesCut) out.push(t('planimp.cutPages', { a: String(st.pagesCut.pagesRead), b: String(st.pagesCut.pageCount) }));
  if (st?.textCut || c.text) out.push(t('planimp.cutText', { n: fmtNum(PIMP_TEXT_MAX) }));
  if (c.items) out.push(t('planimp.cutItems', { n: String(PARSE_MAX_ITEMS) }));
  if (c.sessions) out.push(t('planimp.cutSessions', { n: String(PARSE_MAX_SESSIONS) }));
  if (!out.length) return '';
  const list = out.join(', ');
  return t('planimp.cutEnd', { list: `${list[0].toUpperCase()}${list.slice(1)}` });
}
const pimpName = () => (pimp?.name || pimp?.draft?.title || t('planimp.defaultName')).slice(0, SESSION_LABEL_MAX);
SCREENS.set('plan-import', { render: (step, student) => (step === 'verifier' ? renderPimpReview(student) : renderPimpText(student)) });

// ── Lecture ─────────────────────────────────────────────────
function pimpRead(text, source = 'texte', { pagesRead = 0, pageCount = 0 } = {}) {
  const st = pimpState(pimp?.student || null);
  const full = String(text ?? '');
  st.text = full.slice(0, PIMP_TEXT_MAX);
  st.textCut = full.length > PIMP_TEXT_MAX;
  st.pagesCut = pagesRead && pageCount > pagesRead ? { pagesRead, pageCount } : null;
  st.source = source;
  st.draft = planParse(st.text, { learned: planLearnedAliases() });
  st.name = '';
  st.learn = {};
  st.ai = null;
  st.photos = null;   // photos de cet import : posées ensuite par l'appelant (fichier image, ou copies réduites du module)
  const route = makeRoute('plan-import', 'verifier', ...(st.student ? [st.student] : []));
  if (routeName(currentRoute()) === 'plan-import' && routeParams(currentRoute())[0] === 'verifier') render(); else navigate(route);
}
function pimpItem(id) {
  for (const s of pimp?.draft?.sessions || []) { const it = s.items.find(x => x.id === id); if (it) return it; }
  return null;
}

// Changer l'exercice : les plus proches d'abord (supposition du moteur, puis recherche approchée), recherche libre,
// ou garder le nom écrit (exercice créé sous ce nom)
let pimpPickFor = null;
function pimpPickListHtml(q) {
  const it = pimpItem(pimpPickFor);
  if (!it) return '';
  const names = catalogueNames();
  const query = String(q || '').trim();
  let list;
  if (!query) {
    const near = closestExercises(names, it.raw, 6);
    list = [...new Set([it.name, it.guess, ...near].filter(n => n && catalogueEntry(n)))];
  } else {
    list = names.map(n => ({ n, score: exerciseMatchScore(n, query) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.n);
    if (!list.length) list = closestExercises(names, query, 6);
  }
  const rows = list.slice(0, 40).map(n => `<button class="imp-pick" data-action="pimp-pick" data-name="${esc(n)}"><span class="imp-row__body"><span>${esc(exName(n))}</span>${exMusclesSubHtml({ name: n }, 'imp-row__sub')}</span></button>`).join('');
  const keep = it.raw ? `<button class="imp-pick imp-pick--keep" data-action="pimp-pick" data-name="" data-keep="1">${t('planimp.keepAsNew', { raw: esc(clipText(it.raw, 40)) })}</button>` : '';
  return `${!query && list.length ? `<div class="imp__hint">${t('planimp.closest')}</div>` : ''}${rows || `<div class="sheet-empty">${t('planimp.noExercise')}</div>`}${keep}`;
}
async function pimpPickExercise(it) {
  pimpPickFor = it.id;
  await sheet({ title: t('planimp.whichExercise'), cancel: t('common.cancel'), confirm: '', focus: '#pimpSearch',
    body: `<p class="imp__lead">${t('planimp.inYourText', { src: esc(clipText(it.raw || it.src, 80)) })}</p>
      <input type="search" id="pimpSearch" maxlength="${SEARCH_MAX}" class="search" placeholder="${t('planimp.searchPh')}" autocomplete="off" aria-label="${t('planimp.searchAria')}">
      <div class="sheet-list imp-pick-list" id="pimpPickList">${pimpPickListHtml('')}</div>` });
  pimpPickFor = null;
}
document.addEventListener('input', ev => {
  if (ev.target?.id === 'pimpSearch') { const l = $('#pimpPickList'); if (l) l.innerHTML = pimpPickListHtml(ev.target.value.slice(0, SEARCH_MAX)); }
  // Pas de maxlength sur la zone : un texte collé trop long serait coupé sans rien dire ; il l'est à la lecture, et dit
  else if (ev.target?.id === 'pimpText' && pimp) pimp.text = ev.target.value.slice(0, PIMP_TEXT_MAX + 1);
});

// Séries et reps : la même grammaire que l'import (« 4x10 », « 3 × 8-12 repos 90 s », « 3 × 45 s »)
function pimpPrescInput(p) {
  const reps = p.amrap ? 'max' : p.seconds ? t('planimp.inputSecs', { n: String(p.seconds) }) : p.repMax !== undefined ? (p.repMin !== undefined && p.repMin < p.repMax ? `${p.repMin}-${p.repMax}` : `${p.repMax}`) : '';
  return [p.sets !== undefined || reps ? `${p.sets ?? 3} x ${reps || 10}` : '', p.rest > 0 ? t('planimp.rest', { time: fmtRest(p.rest) }) : ''].filter(Boolean).join(' ');
}
async function pimpEditPresc(it) {
  const v = await askText({ title: t('planimp.setsReps'), message: t('planimp.prescExamples'), value: pimpPrescInput(it.presc),
    placeholder: t('planimp.prescPh'), max: 60, confirm: t('common.ok'),
    validate: s => (planHasWork(planReadLine(s).presc) ? null : t('planimp.prescInvalid')) });
  if (v === null) return;
  const r = planReadLine(v).presc;
  // Ce qui n'est pas réécrit (technique, tempo, charge) reste ; séries, reps et repos sont remplacés
  const keep = { ...it.presc };
  ['sets', 'repMin', 'repMax', 'amrap', 'seconds', 'rest', 'pyramid'].forEach(k => delete keep[k]);
  it.presc = { ...keep, ...r };
  planGrade(it);
  haptic(); render();
}

// Enregistrement : programme perso (ou pour l'élève), corrections retenues dans le dictionnaire appris
function pimpSave() {
  const st = pimp;
  if (!st?.draft) return;
  const name = pimpName();
  const { up, pd } = planDraftProgramme(st.draft, name);
  if (!up.order.length) return;
  const previous = JSON.stringify(data);
  const id = 'u_' + uid();
  data.userProgrammes[id] = up;
  data.programmes[id] = pd;
  addMyProgramme(id);
  let learned = 0;
  // Les exercices choisis par l'IA et gardés par le coach : appris par le moteur pour le prochain import
  st.learn = { ...planAiLearnable(st.draft), ...st.learn };
  Object.entries(st.learn).forEach(([raw, nm]) => { if (planLearnAlias(raw, nm)) learned++; });
  // Programme actif jamais fait (le PPL d'office) et import pour soi : le programme importé devient l'actif
  const untouched = !st.student && !isUserProg(data.activeProgramme) && !(data.history || []).some(h => h.programme === data.activeProgramme);
  if (untouched) activateProgramme(id);
  if (!save()) { data = JSON.parse(previous); showToast(t('planimp.storageFull'), { error: true }); return; }
  const student = st.student;
  pimp = null;
  pimpMarkDone();
  haptic();
  // Les deux écrans de l'import cèdent la place à la page du programme : le retour mène à l'écran d'avant l'import
  const next = navClone(nav), s = next.stacks[next.tab];
  while (s.length > 1 && routeName(s[s.length - 1]) === 'plan-import') s.pop();
  const page = id === data.activeProgramme ? 'programmes' : makeRoute('programmes', id);
  if (next.tab === 'program') next.stacks.program = [TABS.program.root, page]; else s.push(page);
  navCommit(next, 'push', 'replace');
  showToast(student ? t('planimp.savedStudent', { name, student: personName(coachStudent(student)) })
    : `${t('planimp.saved', { name })}${learned ? t('planimp.savedLearned', { n: learned }) : ''}`);
}

// Fichier : PDF (texte lu par pdf.js), texte, ou export CSV de Hevy et Strong (import des séances, js/features/import-ui.js)
function pimpChooseFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = `.pdf,application/pdf,.txt,text/plain,.csv,text/csv,.md${pimpReader() ? ',image/*' : ''}`;
  inp.onchange = async ev => {
    const file = ev.target.files?.[0];
    if (!file) return;
    if (file.size > PIMP_FILE_MAX) { showToast(t('planimp.fileTooBig'), { error: true }); return; }
    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    try {
      // Image (capture d'écran, photo enregistrée) : lue par Vision
      if (/^image\//.test(file.type) && pimpReader()) {
        const r = await pimpReading(onProgress => PlanReader.readFile(file, { customWords: planDictationWords('exercice'), onProgress }), true);
        if (r.ok) { pimpRead(planTextFromPages(r.pages), 'photo-fichier'); pimp.photos = [{ image: file, text: pimp.text }]; pimpRefreshAi(); } else if (r.message) showToast(r.message, { error: r.reason !== 'canceled' });
        return;
      }
      if (isPdf) {
        showToast(t('planimp.readingPdf'));
        const r = await planPdfText(await file.arrayBuffer());
        if (!r.text.trim() && pimpReader()) {
          const scan = await pimpReading(onProgress => PlanReader.readFile(file, { customWords: planDictationWords('exercice'), onProgress }), true);
          if (scan.ok) { pimpRead(planTextFromPages(scan.pages), 'scan', scan.truncated ? { pagesRead: scan.pages.length, pageCount: scan.pageCount } : {}); return; }
          if (scan.message) showToast(scan.message, { error: scan.reason !== 'canceled' });
          return;
        }
        if (!r.text.trim()) { await dialog({ title: t('planimp.noPdfTextTitle'), message: t('planimp.noPdfText'), actions: [{ label: t('common.ok'), style: 'preferred' }] }); return; }
        pimpRead(r.text, 'pdf');
        return;
      }
      const text = await file.text();
      if (/\.csv$/i.test(file.name) || detectCsvFormat(parseCsv(text.slice(0, 4000), 2).header)) { importOtherAppText(text); return; }
      pimpRead(text, 'fichier');
    } catch {
      showToast(t('planimp.fileUnreadable'), { error: true });
    }
  };
  inp.click();
}

// Lecture par Vision, page par page : feuille « Page N sur M » avec Annuler (PlanReader.cancelRead, la lecture s'arrête
// avant la page suivante). Ouverte tout de suite pour un fichier, à la première page lue pour Photo et Scanner (le
// sélecteur d'Apple passe d'abord)
async function pimpReading(task, eager = false) {
  let root = null, over = false;
  const open = () => {
    if (root || over) return;
    sheet({ title: t('planimp.reading'), cancel: t('common.cancel'), confirm: '',
      body: `<p class="pimp-dict" id="pimpProgress" role="status" aria-live="polite">${t('planimp.readingNow')}</p>` })
      .then(() => { if (!over) PlanReader.cancelRead?.(); });
    const roots = document.querySelectorAll('.sheet-root:not(.sheet-root--out)');
    root = roots[roots.length - 1] || null;
  };
  if (eager) open();
  const onProgress = ({ done, total } = {}) => {
    open();
    const el = $('#pimpProgress');
    if (el && total > 1) el.textContent = t('planimp.pageOf', { a: String(Math.min(done + 1, total)), b: String(total) });
  };
  try { return await task(onProgress); } finally { over = true; root?._close?.(null); }
}
// Photo, appareil photo ou feuille numérisée : pages lues par Vision, mises en lignes et colonnes par planTextFromPages.
// keepImage : le module rend aussi une copie réduite (JPEG, 1600 px) de chaque page (10 au plus), gardée en mémoire le
// temps de l'import pour « Envoyer les photos » sans rouvrir de sélecteur, avec le texte de sa page (lecture du moteur
// gardée pour une page que l'IA ne lit pas). Module d'avant la build 185 : une seule image a sa copie
async function pimpFromReader(source) {
  const r = await pimpReading(onProgress => PlanReader.pick(source, { limit: PlanReader.PHOTOS_MAX, customWords: planDictationWords('exercice'), onProgress, keepImage: true }));
  // Trop de photos : dit dans une alerte (jamais une lecture coupée sans rien dire), rien n'est lu
  if (r.reason === 'too_many') { await dialog({ title: t('planimp.tooManyPhotos'), message: `${r.message}.`, actions: [{ label: t('common.ok'), style: 'preferred' }] }); return; }
  if (!r.ok) { if (r.message) showToast(r.message, { error: r.reason !== 'canceled' }); return; }
  const text = planTextFromPages(r.pages);
  if (!text.trim()) { showToast(t('planimp.noTextInImage')); return; }
  pimpRead(text, source);
  if (r.images?.length === r.pages.length) {
    pimp.photos = r.pages.map((p, i) => ({ image: r.images[i] || null, text: planTextFromPages([p]) }));
    pimpRefreshAi();
  }
}
// La photo gardée change l'offre de l'aide de l'IA (« Envoyer la photo ») : l'écran Vérifier est redessiné
function pimpRefreshAi() { if (routeName(currentRoute()) === 'plan-import') render(); }
// Dictée : feuille de choix, « Pas à pas » en tête (l'app demande « Quel exercice ? » puis « Combien de séries et de
// reps ? », vocabulaire réduit à chaque question : la plus fiable), puis « Tout d'un coup » (tout le programme d'une
// traite ; le bloc dicté est remis en lignes, une séance ou un exercice par ligne, par planDictationText, js/data/
// plan-dictation.js, avant l'écran Vérifier habituel ; l'aide de l'IA y est proposée comme ailleurs quand le moteur
// hésite). PIMP_DICT_FREE : interrupteur de la feuille de choix (false : pas à pas seul, sans feuille)
const PIMP_DICT_FREE = true;
const PIMP_STEPS = [{ q: t('planimp.whichExercise'), words: 'exercice', hint: t('planimp.dictExHint') },
  { q: t('planimp.howManySetsReps'), words: 'prescription', hint: t('planimp.dictPrescHint') }];
async function pimpDictate() {
  const mode = !PIMP_DICT_FREE ? 'guide' : await dialog({ type: 'sheet', title: t('planimp.dictTitle'), message: t('planimp.dictOffline', { device: thisPhone() }), actions: [
    { label: t('planimp.dictGuide'), value: 'guide', style: 'preferred', sub: t('planimp.dictGuideSub') },
    { label: t('planimp.dictFree'), value: 'libre', sub: t('planimp.dictFreeSub') },
    { label: t('common.cancel'), style: 'cancel' }] });
  if (!mode) return;
  const lines = [];
  let step = 0;
  for (;;) {
    const guide = mode === 'guide', st = PIMP_STEPS[step % 2];
    let partial = '';
    const go = await PlanReader.dictation.start({ contextualStrings: planDictationWords(guide ? st.words : 'tout'),
      onPartial: heard => { partial = heard; const el = $('#pimpDict'); if (el) el.textContent = heard; } });
    if (!go.ok) { if (go.message) showToast(go.message, { error: go.reason !== 'canceled' }); return; }
    const done = await sheet({ title: guide ? st.q : t('planimp.dictYour'), cancel: t('common.cancel'), confirm: guide ? t('common.next') : t('planimp.dictDone'),
      body: `<p class="imp__lead">${esc(guide ? st.hint : t('planimp.dictFreeHint'))}</p>
        <p class="pimp-dict" id="pimpDict" role="status" aria-live="polite">${esc(lines.length ? t('planimp.dictLines', { n: lines.length }) : '')}</p>
        ${guide && lines.length ? `<button class="imp-pick imp-pick--keep" data-action="pimp-dict-end">${t('planimp.dictEnd')}</button>` : ''}` });
    // « J'ai fini » à la question suivante : ce qui vient d'être dit n'est pas gardé, le reste est lu.
    // Annuler : toute la dictée est abandonnée, rien n'est lu
    if (done === null) {
      await PlanReader.dictation.cancel();
      const end = pimpDictEnd;
      pimpDictEnd = false;
      if (!end) return;
      break;
    }
    const r = await PlanReader.dictation.stop();
    const said = (r.ok ? r.text : partial).trim();
    // Réponse vide : la même question revient (l'exercice et ses séries ne se décalent pas)
    if (!said) { showToast(t('planimp.dictNothing')); continue; }
    lines.push(said);
    if (!guide) break;
    step++;
  }
  pimpDictEnd = false;
  if (!lines.length) return;
  // Tout d'un coup : un seul bloc, remis en lignes (la zone « Modifier le texte » montre ces lignes, faciles à corriger)
  pimpRead(mode === 'guide' ? lines.join('\n') : planDictationText(lines.join(' ')), 'dictee');
}
let pimpDictEnd = false;

registerActions({
  'pimp-photo': async () => {
    const v = await dialog({ type: 'sheet', title: t('planimp.photoTitle'), actions: [{ label: t('planimp.takePhoto'), value: 'camera', style: 'preferred' },
      { label: t('planimp.choosePhotos'), value: 'photos', sub: t('planimp.photosMax', { n: String(PlanReader.PHOTOS_MAX) }) }, { label: t('common.cancel'), style: 'cancel' }] });
    if (v) await pimpFromReader(v);
  },
  'pimp-scan': () => pimpFromReader('scan'),
  'pimp-dictate': () => pimpDictate(),
  'pimp-dict-end': () => { pimpDictEnd = true; closeTopSheet(); },
  'plan-import': (e, el) => openPlanImport(el?.dataset?.uid || null),
  'pimp-read': () => {
    const typed = ($('#pimpText')?.value ?? pimp?.text ?? '').slice(0, PIMP_TEXT_MAX + 1);
    if (!typed.trim()) { showToast(t('planimp.pasteFirst')); $('#pimpText')?.focus(); return; }
    haptic();
    pimpRead(typed);
  },
  'pimp-file': () => pimpChooseFile(),
  'pimp-edit-text': () => { if (pimp) navigate(makeRoute('plan-import', 'texte', ...(pimp.student ? [pimp.student] : []))); },
  'pimp-line': async (e, el) => {
    const it = pimpItem(el.dataset.id);
    if (!it) return;
    const v = await dialog({ type: 'sheet', title: (it.name && exName(it.name)) || it.raw || t('planimp.line'), message: it.src.trim().slice(0, 200), actions: [
      { label: it.level === 'unknown' ? t('planimp.chooseEx') : t('planimp.changeEx'), value: 'ex', style: it.level === 'unknown' || it.why?.includes('nom') || it.why?.includes('matériel') ? 'preferred' : 'default' },
      { label: t('planimp.editPresc'), value: 'presc' },
      { label: t('planimp.removeLine'), value: 'rm', style: 'destructive' },
      { label: t('common.cancel'), style: 'cancel' }] });
    if (v === 'ex') await pimpPickExercise(it);
    else if (v === 'presc') await pimpEditPresc(it);
    else if (v === 'rm') { it.removed = true; haptic(); render(); }
  },
  'pimp-pick': (e, el) => {
    const it = pimpItem(pimpPickFor);
    if (!it) return;
    const name = el.dataset.keep ? it.raw : catalogueEntry(el.dataset.name)?.name;
    if (!name) return;
    it.name = name.slice(0, EX_NAME_MAX); it.score = 1; it.how = 'manual';
    if (it.raw) pimp.learn[it.raw] = it.name;
    planGrade(it);
    closeTopSheet();
    haptic(); render();
  },
  'pimp-name': async () => {
    const v = await askText({ title: t('planimp.progName'), value: pimpName(), max: SESSION_LABEL_MAX, placeholder: t('planimp.namePh') });
    if (v && pimp) { pimp.name = v; render(); }
  },
  'pimp-session': async (e, el) => {
    const s = pimp?.draft?.sessions[+el.dataset.i];
    if (!s) return;
    const v = await askText({ title: t('planimp.sessionName'), value: s.label, max: SESSION_LABEL_MAX, placeholder: t('planimp.sessionPh') });
    if (v) { s.label = v; render(); }
  },
  'pimp-save': () => pimpSave(),
  'pimp-ai': () => pimpAskAi(),
});

// ── Réglages › Corrections retenues ─────────────────────────
// Les corrections apprises à l'import (mots lus → nom de l'exercice, js/data/plan-aliases.js), copiées sur le compte
// (privacy.html) : listées, les plus récentes d'abord ; chacune s'oublie (pierre tombale datée : la synchro ne la
// ramène pas d'un autre appareil), ou toutes d'un coup
function renderPlanAliases() {
  const list = planAliasesList();
  const rows = list.map(a => `
          <button class="cell cell--nav" data-action="pimp-alias" data-key="${esc(a.key)}" aria-label="${esc(t('planimp.aliasAria', { key: a.key, name: exName(a.name) }))}">
            <span class="cell__body"><span class="cell__sub">${t('planimp.quoted', { s: esc(clipText(a.key, 60)) })}</span><span class="cell__title">${esc(exName(a.name))}</span></span>
            ${icon('chevron.right', 16)}
          </button>`).join('');
  return `
    <div class="view view--grouped pimp-view">
      ${navBar({ title: t('group.planAliasesCell') })}
      <div class="scr">
        <p class="pimp-lead">${t('planimp.aliasesLead')}${account.user ? t('planimp.aliasesAccount') : ''}</p>
        ${list.length ? `<div class="group">${rows}</div>
        <div class="group">
          <button class="cell cell--destructive" data-action="pimp-aliases-forget"><span class="cell__title">${t('planimp.forgetAll')}</span></button>
        </div>` : `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${t('planimp.noAliases')}</span></span></div></div>`}
      </div>
    </div>`;
}
SCREENS.set('plan-aliases', { render: () => renderPlanAliases() });
// Cellule de Réglages (js/features/settings.js), seulement quand il y a quelque chose à voir
function planAliasesSettingsHtml() {
  const n = planAliasesList().length;
  if (!n) return '';
  return `
        <div class="group-title">${t('group.planAliases')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="go-plan-aliases">
            ${cellIco('square.and.arrow.down', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('group.planAliasesCell')}</span></span>
            <span class="cell__value num">${n}</span>
            ${icon('chevron.right', 16)}
          </button>
        </div>
        <div class="group-foot">${t('group.planAliasesFoot')}</div>`;
}

registerActions({
  'go-plan-aliases': () => navigate('plan-aliases'),
  'pimp-alias': async (e, el) => {
    const key = el.dataset.key, name = planLearnedAliases()[key];
    if (typeof name !== 'string') return;
    const v = await dialog({ type: 'sheet', title: t('planimp.quoted', { s: clipText(key, 60) }), message: t('planimp.aliasReadAs', { name: exName(name) }), actions: [
      { label: t('planimp.forgetOne'), value: 'rm', style: 'destructive' }, { label: t('common.cancel'), style: 'cancel' }] });
    if (v !== 'rm' || !planForgetAliasKey(key)) return;
    save(); haptic(); render();
  },
  'pimp-aliases-forget': async () => {
    const n = planAliasesList().length;
    if (!n) return;
    const v = await dialog({ title: t('planimp.forgetAllQ'), message: t('planimp.forgetAllMsg', { n }),
      actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('planimp.forgetAll'), value: 'rm', style: 'destructive' }] });
    if (v !== 'rm') return;
    const now = Date.now();
    planAliasesList().forEach(a => planForgetAliasKey(a.key, data, now));
    save(); haptic(); render();
  },
});
