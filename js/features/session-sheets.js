// ═══════════════════════════════════════════════════════════
//  Feuilles de la séance : repos d'un exercice, ajout d'exercice, menu ⋯
// ═══════════════════════════════════════════════════════════
'use strict';

let restEditEi = null;  // exercice dont on règle le repos (feuille)

// Feuille de la séance : comme sheet(), mais sans barre Annuler/OK, non bloquante et mise à jour
// en direct (repos, ajout d'exercice). Fermée aussi par closeTransientUI() lors d'un changement d'écran.
function openSessSheet({ cls = '', label = '', html, full = false, onClose }) {
  document.querySelector(`.sess-sheet${cls ? '.' + cls : ''}`)?.remove();
  // Un simple message en ligne (sans « Annuler ») ne survit pas à l'ouverture d'une feuille : il réapparaissait après
  if (sessUndo && !sessUndo.onAction) { clearSessionUndo(); document.querySelectorAll('.ex-undo').forEach(e => e.remove()); }
  const root = document.createElement('div');
  root.className = `sess-sheet ${full ? 'sess-sheet--full' : ''} ${cls}`;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', label);
  root.innerHTML = `
    <div class="sess-sheet__backdrop"></div>
    <div class="sess-sheet__panel">
      <div class="sess-sheet__grabber" aria-hidden="true"></div>
      <div class="sess-sheet__body">${html}</div>
    </div>`;
  const panel = root.querySelector('.sess-sheet__panel');
  const body  = root.querySelector('.sess-sheet__body');
  let closed = false;
  root._close = () => {
    if (closed) return;
    closed = true;
    root.classList.add('sess-sheet--out');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => root.remove(), 220);
    onClose?.();
  };
  const onKey = ev => { if (ev.key === 'Escape') root._close(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('.sess-sheet__backdrop').addEventListener('click', () => root._close());

  // Glisser vers le bas depuis le haut de la feuille (contenu en haut de son défilement)
  let drag = null;
  panel.addEventListener('pointerdown', ev => {
    if (ev.target.closest('input, textarea') || body.scrollTop > 0) return;
    drag = { y0: ev.clientY, dy: 0 };
  });
  panel.addEventListener('pointermove', ev => {
    if (!drag) return;
    drag.dy = Math.max(0, ev.clientY - drag.y0);
    if (drag.dy > 6) { panel.style.transition = 'none'; panel.style.transform = `translateY(${drag.dy}px)`; }
  });
  const end = () => {
    if (!drag) return;
    const dy = drag.dy; drag = null;
    panel.style.transition = ''; panel.style.transform = '';
    if (dy > 110) root._close();
  };
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);

  document.body.appendChild(root);
  // Feuille presque aussi haute que l'écran : le fond est couvert, plus de titre de séance ni de « Terminer » coupés
  // derrière la poignée (panel t5) ; mesure sans la transformation de l'animation
  if (full || panel.offsetHeight > window.innerHeight - 120) root.classList.add('sess-sheet--tall');
  return root;
}

function closeSessSheets() {
  document.querySelectorAll('.sess-sheet').forEach(s => s._close?.());
  restSheetOpen = false;
}

// ── Repos d'un exercice : préréglages et ±15 s, sans clavier ──
function exRestSheetHtml(ei) {
  const ex = activeSession.exercises[ei];
  const v  = exRest(ex);
  return `
    <div class="rs rs--ex">
      <div class="rs__title">${t('rest.exTitle', { what: ssGroupOf(activeSession.exercises, ei) ? t('rest.afterRound') : esc(exName(ex.name)) })}</div>
      <div class="rs__value num" id="exRestValue" aria-label="${fmtRestSpoken(v)}">${fmtRest(v)}</div>
      <div class="rs-seg" role="group" aria-label="${t('rest.durationGroup')}">
        ${REST_PRESETS.map(p => `<button class="rs-seg__btn num" data-action="ex-rest-set" data-secs="${p}" aria-pressed="${v === p}" aria-label="${fmtRestSpoken(p)}">${fmtRest(p)}</button>`).join('')}
      </div>
      <div class="rs__adj">
        <button class="rs__round num" data-action="ex-rest-adj" data-d="-15" aria-label="${t('rest.minus15')}">−15</button>
        <button class="rs__done" data-action="sheet-done">${t('common.ok')}</button>
        <button class="rs__round num" data-action="ex-rest-adj" data-d="15" aria-label="${t('rest.plus15')}">+15</button>
      </div>
    </div>`;
}

// onClose : rafraîchir la carte (lien « Repos ») ou non, selon d'où la feuille est ouverte
function openExRestSheet(ei, onClose) {
  restEditEi = ei;
  openSessSheet({ cls: 'sess-sheet--exrest', label: t('rest.title'), html: exRestSheetHtml(ei), onClose: () => { restEditEi = null; onClose?.(); } });
}

function setExRest(ei, secs) {
  const ex = activeSession?.exercises[ei];
  if (!ex) return;
  secs = Math.min(600, Math.max(15, secs));
  const exData = sessExData(ex);
  if (exData) { exData.rest = secs; save(); } else ex.rest = secs;
  const val = $('#exRestValue');
  if (val) { val.textContent = fmtRest(secs); val.setAttribute('aria-label', fmtRestSpoken(secs)); }
  document.querySelectorAll('.sess-sheet--exrest .rs-seg__btn').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.secs === secs)));
  haptic();
}

// ── Ajouter (ou remplacer) un exercice : recherche dans la bibliothèque ──
// Une seule feuille pour deux cibles : la séance en cours ('session') et la séance passée ('past', qui reçoit
// le choix par onPick(name, sets)). Programme › Séance passe par la Bibliothèque en mode choix (« lib-pick »,
// js/features/library.js), suivie du réglage de l'exercice.
let ax = { target: 'session', replaceEi: null, exclude: new Set(), has: new Set(), around: [], onPick: null };
let axSets = 3;
let axMuscle = NO_MUSCLE_FILTER;   // filtre par muscle de la feuille, remis à zéro à chaque ouverture

// Exercice déjà dans la séance : proposé quand même (un bloc de plus, js/data/blocks.js), signalé en gris
const axItemHtml = n => `<button class="ax__item" data-action="ax-pick" data-name="${esc(n)}"><span class="ax__body"><span>${esc(exName(n))}</span>${ax.has.has(exerciseNameKey(n)) ? `<span class="ax__sub">${t('session.axAlreadyIn')}</span>` : exMusclesSubHtml({ name: n }, 'ax__sub')}</span></button>`;
const axHintHtml = txt => `<div class="ax__hint">${txt}</div>`;
// Recherche approchée : au plus 3 exercices, pour que « Créer » reste à portée de pouce, juste dessous
const AX_PARTIAL_MAX = 3;

// Recherche vide, sans filtre de muscle : d'abord ce qui est déjà fait (le plus utile pour aller vite) :
// les 5 plus récents (« Récents »), puis les autres exercices faits, du plus récent au plus ancien
// (« Déjà faits ») ; ensuite les exercices jamais faits qui travaillent les mêmes muscles que la séance
// (around : ses exercices ; les plus courants d'abord), puis le reste dans l'ordre de names. names :
// bibliothèque filtrée (matériel, exclusions) dans l'ordre d'exerciseLibrary. Renvoie { recent, done, same, rest }.
const AX_RECENT_MAX = 5, AX_SAME_MAX = 8;
function axSections(names, around = [], history = data.history) {
  // Clé qui ignore les renommages : « Extension triceps poulie » fait avant le 09/11/2026 compte comme
  // « Extension triceps poulie haute » (RENAMED_EXERCISES, js/data/exercise-catalogue.js)
  const byKey = new Map(names.map(n => [exerciseNameKey(n), n]));
  const doneKeys = [];   // exercices faits, du plus récent au plus ancien
  (history || []).slice().sort((a, b) => b.date - a.date).forEach(h => (h.exercises || []).forEach(e => {
    const k = exerciseNameKey(e.name);
    if (byKey.has(k) && !doneKeys.includes(k)) doneKeys.push(k);
  }));
  const taken = new Set(doneKeys);
  const index = chosenMusclesIndex();
  const target = new Set(around.flatMap(n => exerciseMuscles({ name: n }, index).primary));
  const same = target.size ? names.filter(n => !taken.has(exerciseNameKey(n)))
    .map(n => ({ n, common: exerciseMuscles({ name: n }, index).primary.filter(id => target.has(id)).length }))
    .filter(x => x.common).sort((a, b) => b.common - a.common || catalogueRank(a.n) - catalogueRank(b.n)).slice(0, AX_SAME_MAX).map(x => x.n) : [];
  same.forEach(n => taken.add(exerciseNameKey(n)));
  const done = doneKeys.map(k => byKey.get(k));
  return { recent: done.slice(0, AX_RECENT_MAX), done: done.slice(AX_RECENT_MAX), same, rest: names.filter(n => !taken.has(exerciseNameKey(n))) };
}
function axSectionsHtml(names) {
  const { recent, done, same, rest } = axSections(names, ax.around);
  if (!recent.length && !same.length) return names.map(axItemHtml).join('');
  const part = (title, list) => (list.length ? axHintHtml(title) + list.map(axItemHtml).join('') : '');
  return part(t('session.axRecent'), recent) + part(t('session.axDone'), done) + part(t('session.axSameMuscles'), same) + part(t('session.axAll'), rest);
}

function axListHtml(q) {
  const nq    = normName(q);
  // Nom d'un exercice créé : au plus EX_NAME_MAX (records du serveur), jamais d'invisibles seuls (U+200B)
  const query = hasVisible(q) ? clipText(q.trim(), EX_NAME_MAX).trim() : '';
  const eq    = data.exEquip;
  // Toute la bibliothèque (pas de coupure : un exercice ne doit jamais être introuvable sans le chercher)
  // Les exercices créés par la personne (sans matériel connu) restent visibles quel que soit le filtre
  const names = exerciseLibrary().filter(n => !ax.exclude.has(exerciseNameKey(n)) && (eq === 'all' || [eq, null].includes(equipmentOf(n)))
    && muscleFilterMatch(exerciseMuscles({ name: n }), axMuscle));
  // « Créer » reste toujours proposé (en dernier) dès que le nom exact n'existe pas, même quand un alias
  // ou un exercice proche correspond : une variante comme « Tractions lestées » doit avoir son propre suivi
  const create = query && !names.some(n => normName(n) === nq) ? axCreateHtml(query) : '';
  if (!query) {
    if (ax.replaceEi !== null) return axReplaceListHtml(names);
    // Défi (js/features/defis-ui.js) : les suggestions d'abord (pompes, tractions…), puis toute la bibliothèque
    if (ax.target === 'defi') {
      const sugg = DEFI_SUGGESTIONS.map(x => x.name).filter(n => names.some(m => sameExerciseName(m, n)));
      const keys = new Set(sugg.map(exerciseNameKey));
      return (sugg.length ? axHintHtml(t('session.axSuggestions')) + sugg.map(axItemHtml).join('') + axHintHtml(t('session.axAll')) : '')
        + names.filter(n => !keys.has(exerciseNameKey(n))).map(axItemHtml).join('');
    }
    if (names.length && !muscleFilterTargets(axMuscle)) return axSectionsHtml(names);
    return names.length ? names.map(axItemHtml).join('')
      : `<div class="ax__empty">${muscleFilterTargets(axMuscle) ? t('session.axNoneMuscle') : t('session.axNone')}</div>`;
  }
  // Recherche : le nom qui commence par le texte tapé d'abord, les correspondances avec une faute en dernier
  const scored = names.map(n => ({ n, score: exerciseMatchScore(n, q) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  if (scored.length) {
    const exact = scored.some(x => normName(x.n) === nq);
    const guess = !exact && scored[0].score === 1 ? axHintHtml(t('session.axDidYouMean')) : '';
    return guess + scored.map(x => axItemHtml(x.n)).join('') + create;
  }
  // Aucun exercice n'a tous les mots : les plus proches (une partie des mots), au-dessus de « Créer »
  const near = closestExercises(names, q, AX_PARTIAL_MAX);
  return (near.length ? axHintHtml(t('session.axClosest')) + near.map(axItemHtml).join('') : '') + create;
}

// Remplacer, recherche vide : d'abord les exercices qui partagent les muscles principaux de l'exercice
// remplacé (le plus de muscles en commun, puis le nom le plus proche), ensuite le reste de la bibliothèque.
function axReplaceListHtml(names) {
  const rep = activeSession?.exercises[ax.replaceEi];
  const ranked = rep ? sameMusclesFirst(rep, names) : { same: [], rest: names };
  if (!ranked.same.length) return ranked.rest.map(axItemHtml).join('') || `<div class="ax__empty">${t('session.axNone')}</div>`;
  return axHintHtml(t('session.axSameMusclesShort'))
    + ranked.same.map(axItemHtml).join('')
    + (ranked.rest.length ? axHintHtml(t('session.axOthers')) + ranked.rest.map(axItemHtml).join('') : '');
}

// Ligne « Créer » : les muscles devinés d'après le nom sont annoncés, puis proposés à la vérification après la création.
// Nom non reconnu : en séance, rien ne s'ouvre (choix proposé au bilan) ; ailleurs, la feuille des muscles suit.
function axCreateHtml(name) {
  const line = musclesLine(musclesOf(name));
  const sub  = line ? t('session.axGuessed', { muscles: line }) : (ax.target === 'session' ? t('session.axMusclesAtSummary') : t('session.axMusclesLater'));
  return `<button class="ax__item ax__item--create" data-action="ax-pick" data-name="${esc(name)}" aria-label="${t('session.axCreateAria', { name: esc(name), sub: esc(sub) })}">
    ${icon('plus', 18)}<span class="ax__body"><span>${t('session.axCreate', { name: esc(name) })}</span><span class="ax__sub">${esc(sub)}</span></span></button>`;
}

// Remplacer : la version plus facile ou plus dure du même mouvement, en un toucher
function axProgressionHtml(name) {
  const { easier, harder } = progressionOf(name);
  if (!easier && !harder) return '';
  const row = (n, lbl) => n ? `<button class="ax__item" data-action="ax-pick" data-name="${esc(n)}" aria-label="${t('session.axProgAria', { level: lbl, name: esc(exName(n)) })}">
      <span class="ax__body"><span class="ax__sub">${lbl}</span><span>${esc(exName(n))}</span></span></button>` : '';
  return `<div class="ax__list ax__prog">${row(easier, t('session.axEasier'))}${row(harder, t('session.axHarder'))}</div>`;
}

// Filtre de matériel : retenu d'une fois sur l'autre (data.exEquip), pour qui s'entraîne toujours au même endroit
function axEquipHtml() {
  return `<div class="ax__equip" role="group" aria-label="${t('session.axEquipment')}">
    ${[{ id: 'all', label: t('session.axEquipAll') }, ...EQUIPMENT].map(({ id, label }) =>
      `<button class="ax__chip" aria-pressed="${data.exEquip === id}" data-action="ax-equip" data-equip="${id}">${label}</button>`).join('')}
  </div>`;
}

// Pastilles du filtre par muscle, partagées avec la Bibliothèque (js/features/library.js)
// action : nom de l'action (« lib-muscle », « ax-muscle ») ; f : filtre en cours { group, muscle }.
// Première ligne : les grands groupes ; seconde, une fois un groupe choisi : ses muscles. Lignes qui
// défilent de côté, pour ne pas manger la hauteur de la liste.
// lead : pastille posée en tête de la ligne des groupes (Bibliothèque : le matériel replié). Avec elle, un groupe
// choisi est un niveau de navigation (titre et retour de la barre) : la ligne ne garde que les autres groupes, sans
// « Tous les muscles » (le retour le remplace) ni le groupe en cours (le titre le dit).
function muscleFilterHtml(action, f, lead = '') {
  const chip = (label, attrs, on) => `<button class="ax__chip" aria-pressed="${on}" data-action="${action}" ${attrs}>${esc(label)}</button>`;
  const g = MUSCLE_GROUP_BY_ID.get(f?.group);
  const nav = lead && g;
  const groups = [lead, ...(nav ? [] : [chip(t('session.muscleAll'), 'data-group=""', !g)]),
    ...MUSCLE_GROUPS.filter(x => !nav || x !== g).map(x => chip(x.label, `data-group="${x.id}"`, g?.id === x.id))].join('');
  const sub = g && g.muscles.length > 1
    ? `<div class="mf__row mf__row--sub" role="group" aria-label="${esc(t('session.musclesOf', { group: g.label }))}">${[chip(g.all, `data-group="${g.id}" data-muscle=""`, !f.muscle),
        ...g.muscles.map(id => chip(muscleLabel(id), `data-group="${g.id}" data-muscle="${id}"`, f.muscle === id))].join('')}</div>`
    : '';
  return `<div class="mf" data-mf="${action}"><div class="mf__row" role="group" aria-label="${t('session.muscleGroups')}">${groups}</div>${sub}</div>`;
}

// Toucher une pastille : nouveau filtre, pastilles redessinées en place
function muscleFilterTap(el, f) {
  const next = muscleFilterNext(f, el.dataset.group, 'muscle' in el.dataset ? el.dataset.muscle : undefined);
  const box = el.closest('.mf');
  if (box) box.outerHTML = muscleFilterHtml(box.dataset.mf, next);
  haptic();
  return next;
}

// Où placer l'exercice ajouté en séance (retour du 10/11) : « Ensuite » par défaut (orderAddSpot, js/data/session-order.js),
// ou « À la fin ». Rien à choisir quand les deux reviennent au même (séance finie, rien après l'exercice en cours).
let axPlace = 'next';
function axPlaceHtml() {
  const xs = activeSession?.exercises || [], spot = orderAddSpot(xs, currentSet()?.ei);
  if (!spot) return '';
  // Une rangée de 44 pt comme « Séries » : la liste des exercices reste visible sans défiler (iPhone SE)
  const opt = (place, label, spoken) => `<button class="segmented__btn ${axPlace === place ? 'segmented__btn--active' : ''}" aria-pressed="${axPlace === place}" data-action="ax-place" data-place="${place}" aria-label="${spoken}">${label}</button>`;
  return `
        <div class="ax__opt ax-place">
          <span class="ax-place__lbl">${t('session.axPlace')}<span class="ax-place__where" id="axPlaceWhere" aria-hidden="true">${axPlaceWhere(spot, xs)}</span></span>
          <div class="segmented seg-sm" role="group" aria-label="${t('session.axPlaceAria')}">
            ${opt('next', t('session.axNext'), t(spot.before ? 'session.axNextBeforeAria' : 'session.axNextAfterAria', { name: esc(exName(spot.ref.name)) }))}${opt('end', t('session.axAtEnd'), t('session.axEndAria', { name: esc(exName(xs.at(-1).name)) }))}
          </div>
        </div>`;
}
// Où ira l'exercice, sous « Placer » (lu par VoiceOver sur chaque choix)
function axPlaceWhere(spot, xs) {
  return axPlace === 'end' ? t('session.axAfter', { name: esc(exName(xs.at(-1).name)) }) : t(spot.before ? 'session.axBefore' : 'session.axAfter', { name: esc(exName(spot.ref.name)) });
}
// Place dans la liste du programme qui correspond à « Ensuite » : à côté de l'exercice de référence (superset entier),
// sinon à la fin (exercice de référence ajouté en séance, absent du programme)
function progAddIndex(list, spot) {
  const ri = spot?.ref?.exId ? list.findIndex(e => exIdOf(e) === spot.ref.exId && occOf(e) === occOf(spot.ref)) : -1;
  if (ri < 0) return list.length;
  const b = ssBlocks(list).find(x => x.includes(ri));
  return spot.before ? b[0] : b.at(-1) + 1;
}

// exclude : noms à ne pas proposer (par défaut : rien pour un ajout, l'exercice remplacé pour un remplacement) ;
// has : noms déjà dans la séance, proposés avec « Déjà dans la séance » (le même exercice deux fois : js/data/blocks.js)
function openAddExSheet({ target = 'session', replaceEi = null, exclude, has, onPick = null } = {}) {
  const inSession = (activeSession?.exercises || []).map(e => e.name);
  const repName = target === 'session' && replaceEi !== null ? activeSession?.exercises[replaceEi]?.name : null;
  const names = exclude ?? (repName ? [repName] : []);
  const here = has ?? (target === 'session' ? inSession : []);
  ax = { target, replaceEi: target === 'session' ? replaceEi : null, exclude: new Set(names.map(exerciseNameKey)), has: new Set(here.map(exerciseNameKey)),
    around: target === 'session' ? inSession : here, onPick };
  const rep   = ax.replaceEi !== null ? activeSession.exercises[ax.replaceEi] : null;
  axMuscle    = NO_MUSCLE_FILTER;
  axSets      = rep ? Math.max(1, rep.sets.filter(s => !s.done).length) : 3;   // les séries qui restent à faire
  axPlace     = 'next';
  const html = `
    <div class="ax">
      <div class="ax__bar">
        <button class="ax__cancel" data-action="sheet-done">${t('common.cancel')}</button>
        <div class="ax__title">${rep ? t('session.axReplaceTitle') : target === 'defi' ? t('session.axDefiTitle') : t('session.axAddTitle')}</div>
        <span class="ax__spacer"></span>
      </div>
      ${rep ? `<div class="ax__replacing">${t('session.axInsteadOf', { name: esc(exName(rep.name)) })}</div>${axProgressionHtml(rep.name)}` : ''}
      <input type="search" id="axSearch" maxlength="${EX_NAME_MAX}" class="ax__search" placeholder="${document.documentElement.classList.contains('type-xl') ? t('session.axSearch') : t('session.axSearchOrCreate')}" autocomplete="off"
             autocapitalize="sentences" enterkeyhint="done" aria-label="${t('session.axSearchAria')}">
      ${axEquipHtml()}
      ${muscleFilterHtml('ax-muscle', axMuscle)}
      ${target === 'defi' ? '' : `<div class="ax__opts">
        <div class="ax__opt">
          <span>${t('session.axSets')}</span>
          <div class="ax-stepper">
            <button data-action="ax-sets" data-d="-1" aria-label="${t('session.axOneLess')}">${icon('minus', 18)}</button>
            <span id="axSets" class="num" aria-live="polite">${axSets}</span>
            <button data-action="ax-sets" data-d="1" aria-label="${t('session.axOneMore')}">${icon('plus', 18)}</button>
          </div>
        </div>
        ${rep || target !== 'session' ? '' : `${axPlaceHtml()}${activeSession?.programme === FREE ? '' : `
        <label class="ax__opt">
          <span>${t('session.axToProgram')}</span>
          <input type="checkbox" id="axToProg" class="ax-switch" role="switch">
        </label>`}`}
      </div>`}
      <div class="ax__list" id="axList">${axListHtml('')}</div>
    </div>`;
  openSessSheet({ cls: 'sess-sheet--addex', label: rep ? t('session.axReplaceTitle') : target === 'defi' ? t('session.axDefiTitle') : t('session.axAddTitle'), html, full: true });
}

// Exercice choisi dans la feuille (liste, « Créer » ou touche Entrée), remis à sa cible
function axPick(name) {
  name = String(name || '').trim();
  if (!name) return;
  name = name.charAt(0).toUpperCase() + name.slice(1);  // nom créé en minuscules : « Hip thrust », pas « hip thrust »
  // Lu avant l'ajout, qui fait entrer le nom dans la bibliothèque
  const created = !exerciseLibrary().some(n => sameExerciseName(n, name));
  if (ax.target === 'defi') { document.querySelector('.sess-sheet--addex')?._close?.(); ax.onPick?.(name); return; }
  if (ax.target === 'past') ax.onPick?.(name, axSets);
  else pickExercise(name);
  // Hors séance, nom inventé : muscles devinés proposés à la vérification (un toucher sur OK les confirme,
  // fermer garde la devinette), muscles inconnus demandés. En séance, aucune feuille par-dessus
  // l'entraînement : les muscles inconnus sont demandés au bilan.
  if (ax.target === 'session') return;
  if (created && exerciseMuscles({ name }).source === 'rules') askMusclesToCheck(name);
  else askMusclesIfUnknown(name);
}

// Exercice ajouté (ou remplaçant) dans la séance en cours, éventuellement ajouté aussi au programme
function pickExercise(name) {
  if (!activeSession) return;
  const { programme: sp, category: sc } = activeSession;
  const list    = sessProg().exercises[sc] || (sessProg().exercises[sc] = []);
  // Déjà dans la séance : un bloc de plus du même exercice (js/data/blocks.js), même suivi, rang suivant ; il reprend le
  // bloc du programme de ce rang s'il existe (sa dernière fois, ses réglages)
  const others  = activeSession.exercises.filter((e, i) => i !== ax.replaceEi);
  const inSess  = others.find(e => sameExerciseName(e.name, name));
  const occ     = inSess ? nextOcc(others, inSess) : 1;
  // Nom renommé de la bibliothèque : l'exercice du programme enregistré sous l'ancien nom est repris (même suivi)
  let inProg    = list.find(e => sameExerciseName(e.name, name) && occOf(e) === occ);
  const toProg  = $('#axToProg')?.checked;
  let addedToProg = null;   // ajouté aussi au programme : « Annuler » l'en retire aussi
  const spot = ax.replaceEi === null && axPlace === 'next' ? orderAddSpot(activeSession.exercises, currentSet()?.ei) : null;
  if (toProg && !inProg && ax.replaceEi === null) {
    inProg = addedToProg = linkBlock(list, makeExercise(name, axSets));
    if (occOf(inProg) !== occ) { if (occ > 1) inProg.occ = occ; else delete inProg.occ; }
    list.splice(progAddIndex(list, spot), 0, inProg);   // même place que dans la séance : retenue la prochaine fois
    save();
  }
  let exId = inProg ? exIdOf(inProg) : inSess?.exId || resolveExId(sp, sc, name);
  if (exId?.startsWith('n:')) exId = null; // résolu à l'enregistrement, comme avant
  const exObj = { exId, name: inProg ? inProg.name : inSess ? inSess.name : name, ...(occ > 1 ? { occ } : {}), ...(blockRole(inProg) ? { role: blockRole(inProg) } : {}), measure: measureOf(inProg || { name }), ...(inProg?.tempo ? { tempo: inProg.tempo } : {}), ...(inProg?.tempoGuide === true ? { tempoGuide: true, tempoPrep: tempoPrepOf(inProg) } : {}), ...(cleanGrip(inProg?.grip) ? { grip: cleanGrip(inProg.grip) } : {}), sets: buildSets(sp, sc, { exId, name, ...blockFields(inProg || { occ }) }, axSets, inProg || {}) };
  applyIntensPlan(exObj, inProg?.intens, inProg?.intensOn);   // technique prescrite par le programme (js/data/intensif.js)
  if (blockRole(exObj)) setBlockRole(exObj, blockRole(exObj));   // pré-fatigue, échauffement : séries marquées
  let target;
  if (ax.replaceEi !== null) {
    // Les séries déjà validées sont du travail fait : l'ancien exercice les garde (sans ses séries
    // restantes) et le nouveau se place juste après ; « Annuler » rend la séance d'avant
    const before = clone(activeSession.exercises), old = activeSession.exercises[ax.replaceEi];
    const done = old?.sets.filter(s => s.done) || [];
    // Superset : le remplaçant prend sa place dans le groupe ; l'ancien, avec ses séries faites, en sort
    // et passe juste avant le groupe (le groupe garde sa taille et son repos)
    const xs = activeSession.exercises, g = ssGroupOf(xs, ax.replaceEi);
    if (g) exObj.ss = old.ss;
    if (done.length && g) {
      old.sets = done; delete old.ss;
      xs.splice(ax.replaceEi, 1, exObj); xs.splice(g[0], 0, old); target = ax.replaceEi + 1;
    } else if (done.length) { old.sets = done; xs.splice(ax.replaceEi + 1, 0, exObj); target = ax.replaceEi + 1; }
    else { activeSession.exercises.splice(ax.replaceEi, 1, exObj); target = ax.replaceEi; }
    sessionUndo(done.length ? t('session.replacedKept', { n: done.length }) : t('session.replaced'), {
      target: { ex: exObj }, onAction: () => restoreSessionExercises(before),
    });
    activeSession.lastEi = null; activeSession.lastDone = null;
  } else {
    const before = clone(activeSession.exercises), xs = activeSession.exercises;
    // « Ensuite » ou « À la fin » : chrono, série rouverte et RIR de la dernière série suivent leur exercice (remapSessionOrder)
    target = spot ? spot.at : xs.length;
    const next = [...xs], lastEx = xs[activeSession.lastEi];
    next.splice(target, 0, exObj);
    remapSessionOrder(next);
    // Placé avant l'exercice pas encore commencé : c'est lui qui suit (sinon l'exercice en cours le reste)
    activeSession.lastEi = spot?.before ? target : (lastEx ? next.indexOf(lastEx) : null);
    // En ligne, au-dessus de sa carte, avec « Annuler » comme un remplacement ou un échauffement (panel t6 : même geste,
    // même réponse)
    sessionUndo(addedToProg ? t('session.addedBoth') : t('session.added'), { target: { ex: exObj }, onAction: () => {
      if (addedToProg) { const i = list.indexOf(addedToProg); if (i >= 0) { list.splice(i, 1); save(); } }
      restoreSessionExercises(before);
    } });
  }
  closeSessSheets();
  haptic();
  persistSession();
  syncNativeRest();   // pendant un repos, la notification et la Live Activity annoncent le nouvel exercice suivant
  render();
  setTimeout(() => exCardOf(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}

// « Annuler » d'un remplacement ou d'un retrait : la liste d'avant revient ; série rouverte et chrono
// abandonnés, leurs positions (ei) ne valant plus
function restoreSessionExercises(before) {
  if (!activeSession) return;
  cancelEffort();
  editingSet = null;
  activeSession.exercises = before;
  activeSession.lastEi = null; activeSession.lastDone = null;
  persistSession();
  render();
}

// Tempo choisi pendant la séance : préréglage ou saisie libre, puis rappel seul ou guidé au son.
// Appliqué à l'exercice de la séance et à celui du programme (la prochaine fois aussi).
async function chooseSessionTempo(ei) {
  const ex = activeSession?.exercises[ei];
  if (!ex) return;
  const pick = await dialog({ type: 'sheet', title: t('session.tempo'), message: t('session.tempoMsg'), actions: [
    ...TEMPO_PRESETS.map(p => ({ label: `${p.label} ${shortTempo(p.tempo)}`, value: p.tempo })),
    { label: t('session.tempoCustom'), value: 'custom' },
    ...(ex.tempo ? [{ label: t('session.tempoNone'), value: 'none', style: 'destructive' }] : []),
    { label: t('common.cancel'), style: 'cancel' },
  ] });
  if (!pick || !activeSession) return;
  let tempo = null;
  if (pick === 'custom') {
    const raw = await askText({ title: t('session.tempoCustomTitle'), message: t('session.tempoCustomMsg'), value: ex.tempo ? shortTempo(ex.tempo) : '', placeholder: '3-1-1' });
    if (!raw) return;
    const parsed = parseTempo(raw);
    if (!parsed) { showToast(t('session.tempoBad'), { error: true }); return; }
    tempo = formatTempo(parsed);
  } else if (pick !== 'none') tempo = pick;
  let guide = false;
  if (tempo) {
    const mode = await dialog({ type: 'sheet', title: t('session.tempoOf', { tempo: shortTempo(tempo) }), message: t('session.tempoDuring'), actions: [
      { label: t('session.tempoReminder'), value: 'rappel', style: 'preferred' },
      { label: t('session.tempoGuided'), value: 'guide' },
      { label: t('common.cancel'), style: 'cancel' },
    ] });
    if (!mode || !activeSession) return;
    guide = mode === 'guide';
  }
  applyTempo(ex, tempo, guide);
  const inProg = sessExData(ex);   // le même bloc du programme (js/data/blocks.js)
  if (inProg) { applyTempo(inProg, tempo, guide); save(); }
  persistSession();
  render();
  showToast(tempo ? t(guide ? 'session.tempoSetGuided' : 'session.tempoOf', { tempo: shortTempo(tempo) }) : t('session.tempoRemoved'));
}

// ── « Comment faire » d'un exercice : fiche de la bibliothèque, s'il y a des consignes, une animation ou une vidéo ──
function hasHowTo(ex) { return !!(exerciseHowTo(ex.name) || exerciseMove(ex.name) || exerciseVideo(ex.name)); }
// Nom suivi de ⓘ : le dernier mot et ⓘ insécables, ⓘ ne tombe jamais seul au début d'une ligne (« Row » puis ⓘ
// dessous, demande de Maxence avec le panel Apple du 08/11)
function howToNameHtml(name) {
  const s = String(name || '').trim(), i = s.lastIndexOf(' ');
  // Dernier mot long (plus de 10 lettres, « concentration ») : sans le bloc insécable, pour qu'il se coupe à une césure
  // plutôt que d'être rogné sur iPhone SE (« concentratior », panel du 20/11) ; ⓘ le suit sans espace
  const last = i > 0 ? s.slice(i + 1) : s, head = esc(i > 0 ? s.slice(0, i + 1) : '');
  if (last.length > 10) return `${head}<span class="ex-howto__long">${esc(last)}${icon('info.circle', 15)}</span>`;
  return `${head}<span class="ex-howto__tail">${esc(last)}${icon('info.circle', 15)}</span>`;
}
// Nom tel que tapé : la fiche montre les muscles choisis pour lui (alias compris)
function openHowTo(ex) { navigate(makeRoute('library-ex', ex.name)); }

// ── Menu ⋯ d'un exercice ──
// Choix proposés pour l'exercice ei de la liste xs de la séance (curEi : exercice de la série en cours).
// Faire maintenant, Plus tard (js/data/session-order.js), Monter et Descendre gardent les
// supersets entiers (js/data/supersets.js) ; dans un groupe, le repos réglé est celui du tour.
// Menu court, lisible sans défiler sur iPhone SE (panels du 08/11, vague 3) : ce qui sert en séance d'abord (Remplacer,
// Choisir la prise, Comment faire), puis l'ordre (Plus tard ou Faire maintenant, superset), séparés par une bande ;
// les réglages rares dans « Plus d'options… » (exerciseMoreActions). « Retirer l'exercice », seule action destructive,
// dans son bloc au-dessus d'« Annuler », hors de la liste.
function exerciseMenuActions(xs, ei, curEi = null) {
  const ex = xs[ei], inGroup = !!ssGroupOf(xs, ei), order = orderChoiceFor(xs, ei, curEi);
  const band = (group, list) => list.map(a => ({ ...a, group }));
  return [
    ...band('ex', [
      { label: t('session.menuReplace'), value: 'replace' },
      // Prise (js/data/grips.js) : seulement pour les mouvements où elle compte
      ...(gripOptionsFor(ex) ? [{ label: t('session.menuGrip'), value: 'grip' }] : []),
      ...(hasHowTo(ex) ? [{ label: t('session.menuHowTo'), value: 'howto' }] : []),
    ]),
    ...band('order', [
      ...(order === 'now' ? [{ label: t('session.doNow'), value: 'now' }] : []),
      ...(order === 'later' ? [{ label: t('session.later'), value: 'later' }] : []),
      ...(xs.length > 1 ? [{ label: inGroup ? t('session.menuEditSuperset') : t('session.menuSupersetWith'), value: 'superset' }] : []),
    ]),
    ...band('more', [{ label: t('session.menuMore'), value: 'more' }]),
    { label: t('session.menuRemove'), value: 'remove', style: 'destructive', apart: true },
    { label: t('common.cancel'), style: 'cancel' },
  ];
}
// « Plus d'options… » : déplacer, réglages de séries et de repos, muscles
function exerciseMoreActions(xs, ei) {
  const ex = xs[ei], inGroup = !!ssGroupOf(xs, ei);
  return [
    // Note d'exercice (js/features/session-notes.js), relue la prochaine fois. Ici plutôt que dans le menu ⋯ :
    // celui-ci doit tenir sans défiler sur iPhone SE ; le lien « Note » est aussi au bout de l'exercice terminé
    { label: exNoteMenuLabel(ex), value: 'note' },
    // Rôle du bloc (js/features/blocks-ui.js) : Normal, Pré-fatigue, Échauffement
    { label: t('session.menuRole', { role: blockRoleLabel(ex) }), value: 'role' },
    ...(ssCanMove(xs, ei, -1) ? [{ label: t('session.menuUp'), value: 'up' }] : []),
    ...(ssCanMove(xs, ei, 1)  ? [{ label: t('session.menuDown'), value: 'down' }] : []),
    ...(inGroup ? [{ label: t('session.menuLeaveSuperset'), value: 'ss-leave' }] : []),
    // Échauffement (js/data/warmup.js) : exercice à charge sans série faite, hors superset (les tours s'enchaînent)
    ...(!inGroup && canWarmup(ex) ? [{ label: t('session.menuWarmup'), value: 'warmup' }] : []),
    // Techniques d'intensification (js/features/session-intensif.js)
    ...techMenuActions(ex),
    // Exercice unilatéral : chaque bras à part, ou les deux ensemble (js/features/session-unilateral.js)
    ...sideMenuActions(ex),
    ...(isBarbellExercise(ex) ? [{ label: t('session.menuPlates'), value: 'plates' }] : []),
    ...(measureOf(ex) === 'reps' ? [{ label: ex.tempo ? t('session.menuTempoOf', { tempo: shortTempo(ex.tempo) }) : t('session.tempo'), value: 'tempo' }] : []),
    // Seul moyen sans le balayage (VoiceOver : le « Supprimer » caché de chaque série ne lui est plus lu)
    ...(ex.sets.length > 1 ? [{ label: t('session.menuDelLastSet'), value: 'del-last-set' }] : []),
    { label: inGroup ? t('session.menuRoundRest') : t('session.menuRest'), value: 'rest' },
    { label: t('session.menuRestart'), value: 'restart' },
    { label: t('session.menuMuscles'), value: 'muscles' },
    { label: t('common.cancel'), style: 'cancel' },
  ];
}
async function exerciseMenu(ei) {
  const ex = activeSession.exercises[ei];
  if (!ex) return;
  let choice = await dialog({ type: 'sheet', title: exLabel(ex), actions: exerciseMenuActions(activeSession.exercises, ei, currentSet()?.ei) });
  if (choice === 'more' && activeSession?.exercises[ei] === ex) choice = await dialog({ type: 'sheet', title: exLabel(ex), actions: exerciseMoreActions(activeSession.exercises, ei) });
  if (!choice || !activeSession || activeSession.exercises[ei] !== ex) return;
  if (choice === 'now') { sessionDoNow(ei); return; }
  if (choice === 'later') { sessionDoLater(ei); return; }
  if (['up', 'down', 'replace', 'remove'].includes(choice)) cancelEffort();   // positions des séries modifiées
  const xs = activeSession.exercises;
  if (choice === 'grip') {
    openGripSheet(ei);
    return;
  } else if (choice === 'note') {
    await editExerciseNote(ei);
    return;
  } else if (choice === 'role') {
    await chooseSessionRole(ei);
    return;
  } else if (choice === 'up' || choice === 'down') {
    const moved = ssMove(xs, ei, choice === 'up' ? -1 : 1);
    if (moved) activeSession.exercises = moved;
    activeSession.lastEi = null; activeSession.lastDone = null;
    editingSet = null;
    syncNativeRest();   // pendant un repos : notification et Live Activity annoncent le nouvel exercice suivant
    render();
  } else if (choice === 'superset') {
    await sessionSupersetPick(ei);
    return;
  } else if (choice === 'ss-leave') {
    sessionSupersetLeave(ei);
    return;
  } else if (choice === 'howto') {
    openHowTo(ex);
  } else if (choice === 'replace') {
    openAddExSheet({ replaceEi: ei });
  } else if (choice === 'warmup') {
    openWarmupSheet(ei);
  } else if (choice === 'sides') {
    toggleSides(ei);
    return;
  } else if (choice === 'side-first') {
    toggleSideFirst(ei);
    return;
  } else if (choice === 'tech-pick') {
    await techMenuChoice(ei, choice);
    return;
  } else if (choice === 'plates') {
    openPlatesSheet(ei, Math.max(0, ex.sets.findIndex(s => !s.done)));
  } else if (choice === 'muscles') {
    if (await declareMusclesFor(ex.name)) render();
  } else if (choice === 'rest') {
    openExRestSheet(restEi(ei), render);
  } else if (choice === 'tempo') {
    await chooseSessionTempo(ei);
  } else if (choice === 'del-last-set') {
    deleteSet(ei, ex.sets.length - 1);
    return;
  } else if (choice === 'restart') {
    openRest(exRest(xs[restEi(ei)]));
  } else if (choice === 'remove') {
    const done = ex.sets.filter(s => s.done).length;
    if (done && !(await confirmSheet(t('session.removeTitle'), t('session.removeMsg', { n: done }), t('session.remove')))) return;
    const before = clone(xs);
    xs.splice(ei, 1);
    ssNormalize(xs);
    activeSession.lastEi = null; activeSession.lastDone = null;
    editingSet = null;
    render();
    sessionUndo(t('session.removed'), { target: { at: ei }, onAction: () => restoreSessionExercises(before) });
  }
  persistSession();
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'ex-menu': async (e, el) => {
    await exerciseMenu(parseInt(el.dataset.ei));
  },
  // Nom de l'exercice touché sur sa carte : même fiche que « Comment faire » du menu ⋯
  'ex-howto': (e, el) => {
    const ex = activeSession?.exercises[parseInt(el.dataset.ei)];
    if (ex && hasHowTo(ex)) openHowTo(ex);
  },
  'set-ex-rest': (e, el) => {
    const ei = parseInt(el.dataset.ei);
    if (!activeSession?.exercises[ei]) return;
    openExRestSheet(ei, render);
  },
  'ex-rest-set': (e, el) => {
    if (restEditEi !== null) setExRest(restEditEi, parseInt(el.dataset.secs));
  },
  'ex-rest-adj': (e, el) => {
    if (restEditEi !== null) setExRest(restEditEi, exRest(activeSession.exercises[restEditEi]) + parseInt(el.dataset.d));
  },
  'sheet-done': (e, el) => {
    el.closest('.sess-sheet')?._close?.();
  },
  'ax-sets': (e, el) => {
    axSets = Math.min(10, Math.max(1, axSets + parseInt(el.dataset.d)));
    const n = $('#axSets');
    if (n) n.textContent = axSets;
  },
  // Ensuite / À la fin : mis à jour sur place (VoiceOver reste sur le choix touché et annonce son état)
  'ax-place': (e, el) => {
    axPlace = el.dataset.place === 'end' ? 'end' : 'next';
    document.querySelectorAll('[data-action="ax-place"]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.place === axPlace));
      b.classList.toggle('segmented__btn--active', b.dataset.place === axPlace);
    });
    const xs = activeSession?.exercises || [], spot = orderAddSpot(xs, currentSet()?.ei), where = $('#axPlaceWhere');
    if (where && spot) where.innerHTML = axPlaceWhere(spot, xs);
    haptic();
  },
  'ax-equip': (e, el) => {
    data.exEquip = el.dataset.equip;
    save();
    document.querySelectorAll('[data-action="ax-equip"]').forEach(b => b.setAttribute('aria-pressed', String(b === el)));
    const list = $('#axList');
    if (list) { list.innerHTML = axListHtml($('#axSearch')?.value || ''); list.scrollTop = 0; }
  },
  'ax-muscle': (e, el) => {
    axMuscle = muscleFilterTap(el, axMuscle);
    const list = $('#axList');
    if (list) { list.innerHTML = axListHtml($('#axSearch')?.value || ''); list.scrollTop = 0; }
  },
  'ax-pick': (e, el) => {
    axPick(el.dataset.name);
  },
  'add-session-ex': () => {
    openAddExSheet();
  },
});
