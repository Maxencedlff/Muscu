// ═══════════════════════════════════════════════════════════
//  Onglet Programme : séances du programme actif, Mes programmes, catalogue, programmes perso
// ═══════════════════════════════════════════════════════════
'use strict';

let progEditing = false;   // mode Modifier de la liste des séances (ordre)

function exSetsCount(cat, progId) {
  const list = data.programmes[progId]?.exercises?.[cat] || [];
  return { n: list.length, sets: list.reduce((a, e) => a + (parseInt(e.sets) || 0), 0) };
}

// Muscles les plus travaillés par les exercices d'une séance (« Pectoraux · Épaules · Triceps »), échappés :
// séances sans description (programme créé ou reçu d'un coach). Décompte de exercisesMuscleCount
// (js/features/progress-muscles.js), regroupé par nom court
function sessionMusclesSummary(progId, cat) {
  const count = new Map();
  exercisesMuscleCount(data.programmes[progId]?.exercises?.[cat] || []).forEach((w, id) => {
    const label = MUSCLE_BY_ID.get(id)?.short || muscleLabel(id);
    count.set(label, (count.get(label) || 0) + w);
  });
  return esc([...count.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([l]) => l).join(' · '));
}

// Petite vignette 3D d'un muscle, à gauche d'un exercice de Programme › Séance, comme la liste de Progrès ; cadrée
// sur le muscle (data-m, css/programme.css : un deltoïde reste lisible à 48 px) ; décorative, cachée en texte agrandi
function progRowThumbHtml(id) {
  return id ? `<span class="prow-thumb" data-m="${esc(id)}" aria-hidden="true"><img class="mgc__img" src="img/muscles/${id}.webp" alt="" width="600" height="400" decoding="async"></span>` : '';
}

// Vignette d'une carte de séance : celle du groupe principal (mainGroupOf, js/features/progress-muscles.js, comme
// l'accueil) ; pour les jambes, celle du muscle le plus travaillé (Legs commence par les quadriceps : la vue de dos
// des ischios contredisait le texte)
function progSessionThumbHtml(cat) {
  const list = prog().exercises[cat] || [], index = chosenMusclesIndex();
  let id = mainGroupOf(list, index);
  if (!id) return '';
  if (id === 'jambes') {
    const n = exercisesMuscleCount(list, index);
    id = MUSCLE_GROUP_BY_ID.get('jambes').muscles.slice().sort((x, y) => (n.get(y) || 0) - (n.get(x) || 0))[0];
  }
  return `<img class="mgc__img pcard__img" src="img/muscles/${id}.webp" alt="" aria-hidden="true" width="600" height="400" decoding="async">`;
}

// Vignette d'un programme (Mes programmes, Tous les programmes), d'après ses vrais exercices (ceux par défaut d'un
// programme intégré jamais ouvert). Un programme couvre presque toujours plusieurs groupes : le personnage entier,
// face et dos, avec en rouge les muscles qu'il travaille (bodyMapHtml, comme le récap de la semaine). Programme
// vraiment ciblé (plus de 60 % de ses exercices dans un groupe) : la vignette de ce groupe. Sans exercice : son
// initiale, en gris. Décorative : le nom et les séances sont écrits à côté.
const PROG_FOCUS_SHARE = 0.6;
function programmeExercises(id) {
  return Object.values((data.programmes[id] || makeProgData(id)).exercises || {}).flat();
}
// Groupe dominant (exercisesGroups, js/features/progress-muscles.js) s'il pèse plus de 60 % du programme, sinon null
function programmeFocusGroup(exs) {
  const groups = exercisesGroups(exs, chosenMusclesIndex());
  const total = groups.reduce((a, x) => a + x.n, 0);
  return groups.length && groups[0].n / total > PROG_FOCUS_SHARE ? groups[0].g.id : null;
}
function programmeLevels(exs) {
  const levels = {}, index = chosenMusclesIndex();
  exs.forEach(ex => {
    const m = exerciseMuscles(ex, index);
    m.secondary.forEach(k => { levels[k] = Math.max(levels[k] || 0, 0.4); });
    m.primary.forEach(k => { levels[k] = 1; });
  });
  return levels;
}
function progSquareHtml(id, pm) {
  const exs = programmeExercises(id);
  const focus = exs.length ? programmeFocusGroup(exs) : null;
  if (focus) return `<span class="psq psq--img" aria-hidden="true"><img class="mgc__img" src="img/muscles/${focus}.webp" alt="" width="600" height="400" decoding="async"></span>`;
  const levels = exs.length ? programmeLevels(exs) : {};
  if (Object.keys(levels).length) return `<span class="psq psq--body" aria-hidden="true">${bodyMapHtml(levels, { view: 'both' })}</span>`;
  // Programme sans exercice : vignette de la même taille que les autres (noms alignés), première lettre ou chiffre du nom
  // (« <b>Prise… » donnait « < »), sinon un haltère
  const letter = String(pm.name || '').match(/[\p{L}\p{N}]/u)?.[0];
  return `<span class="psq psq--empty" aria-hidden="true">${letter ? esc(letter.toUpperCase()) : icon('dumbbell', 20)}</span>`;
}

// Séance du programme en carte illustrée, comme « Autres séances » sur l'accueil : nom, muscles, exercices, séries et
// durée habituelle à gauche, vignette du groupe principal à droite (sessionThumbHtml, js/features/dashboard.js).
// VoiceOver lit le texte affiché, « environ 55 minutes » à la place de « ≈ 55 min » ; l'image est décorative.
function progSessionCardHtml(cat, progId) {
  const meta = sessionMeta(cat, progId), c = exSetsCount(cat, progId), mins = sessionMinutes(cat, progId);
  const muscles = meta.desc || sessionMusclesSummary(progId, cat);
  const facts = c.n ? [plural(c.n, 'exercice', 'exercices'), plural(c.sets, 'série', 'séries')] : ['Aucun exercice'];
  // « ≈ 55 min » à l'écran, « environ 55 minutes » pour VoiceOver : l'intitulé reste le texte affiché (WCAG 2.5.3)
  const duration = mins ? `\u00a0· <span aria-hidden="true">≈ ${mins} min</span><span class="sr-text">environ ${mins} minutes</span>` : '';
  return `
      <button class="cell cell--nav mgc pcard" data-action="open-prog-session" data-cat="${esc(cat)}" data-id="${esc(cat)}">
        <span class="cell__body mgc__text">
          <span class="cell__title pcard__name">${esc(sessionTitle(cat, progId))}</span>
          ${muscles ? `<span class="pcard__muscles">${muscles}</span>` : ''}
          <span class="cell__sub pcard__facts num">${facts.join('\u00a0· ')}${duration}</span>
        </span>
        ${progSessionThumbHtml(cat)}
        ${icon('chevron.right', 16)}
      </button>`;
}

// « Ordre des séances » : une ligne de la liste, comme « Ajouter une séance », et non un petit lien dans le titre
// (Maxence ne trouvait pas « Modifier l'ordre », 19/11). Flèches haut et bas : ≡ reste à la poignée seule (panel t1).
function orderSessionsCellHtml(action = 'toggle-prog-order', value = '') {
  return `<button class="cell cell--action" data-action="${action}">${icon('arrow.up.arrow.down', 20)}<span class="cell__body">Ordre des séances</span>${value ? `<span class="cell__value">${value}</span>` : ''}</button>`;
}
// Ordre des séances modifiable : programme créé, au moins deux séances
function canReorderSessions(pid = progFocusId()) {
  return isUserProg(pid) && sessionKeys(pid).length > 1;
}

// Entrée secondaire de l'onglet en liste iOS : icône neutre dans un carré gris (l'orange reste aux actions)
function progListIconHtml(name) {
  return `<span class="plist__icon" aria-hidden="true">${icon(name, 18)}</span>`;
}

// Page du programme actif (vote du 19/11, 7 juges sur 7 : « un programme, une page ») : tout ce qui règle le programme
// y vit, et seulement là. Ses séances dans l'ordre choisi (jamais triées par la récupération), « Ordre des séances »,
// « Ajouter une séance », puis l'envoyer, le renommer, le supprimer. On y arrive depuis la liste Programmes (racine de
// l'onglet), « Changer l'ordre » de l'accueil, ou en activant un programme.
function renderProgrammes() {
  const pid  = progFocusId();   // l'actif, ou le programme ouvert sans être utilisé (« programmes:<id> », coach)
  const pm   = progMeta(pid);
  const active = pid === data.activeProgramme;
  // Ligne du mode ordre : la séance ne s'ouvre pas, la poignée ≡ la déplace (js/ui/reorder.js)
  // Tête de file (la séance que l'accueil propose) : « Prochaine » à côté de son nom (panel t1, 17 juges)
  const head = isUserProg(pid) ? nextSessionCat(sessionKeys(pid)) : null;
  const nextTag = cat => cat === head ? ' <span class="ps-next">Prochaine</span>' : '';
  const editCell = (cat, progId) => {
    const label = sessionMeta(cat, progId).label;
    return `
      <div class="cell ed-row--edit ps-row">
        <span class="cell__body"><span class="cell__title">${label}${nextTag(cat)}</span></span>
        <button class="ed-handle ps-handle" data-action="reorder-menu" aria-label="Déplacer ${label}">${icon('line.3.horizontal', 22)}</button>
      </div>`;
  };
  const user = isUserProg(pid);
  const keys = sessionKeys(pid);
  const canReorder = canReorderSessions(pid);
  const editing = canReorder && progEditing;
  const sessions = `
      <div class="group-title group-title--row">
        <span>${editing ? 'Ordre des séances' : 'Séances'}</span>
      </div>
      <div class="group ps-list">
        ${keys.map(c => editing ? editCell(c, pid) : progSessionCardHtml(c, pid)).join('')}
        ${canReorder && !editing ? orderSessionsCellHtml() : ''}
        ${user && !editing ? `<button class="cell cell--action" data-action="add-custom-session">${icon('plus', 20)}<span>Ajouter une séance</span></button>` : ''}
      </div>
      ${editing ? `<div class="group-foot">Fais glisser ≡, ou touche-le pour Monter ou Descendre. L'accueil reprend cet ordre depuis le haut ; une séance faite repart à la fin.</div>` : ''}
      ${user ? '' : `<div class="group-foot">Les séances de ce programme sont fixes. Leurs exercices se modifient. Pour composer tes séances, crée un programme.</div>`}`;
  const manage = pid.startsWith('u_') ? `
      <div class="group group--gap">
        ${active ? '' : `<button class="cell cell--action" data-action="prog-use-me" data-id="${esc(pid)}">${icon('checkmark', 20)}<span>Utiliser pour mes séances</span></button>`}
        <button class="cell cell--nav" data-action="rename-programme">
          <span class="cell__body"><span class="cell__title">Renommer le programme</span></span>
          ${icon('chevron.right', 16)}
        </button>
        <button class="cell cell--destructive" data-action="delete-programme">Supprimer le programme</button>
      </div>` : '';

  return `
    <div class="view programmes view--grouped">
      ${navBar({ title: esc(pm.name), large: true, sub: `<p class="prog-info__note prog-page__state">${active ? 'Programme actif' : esc(progNotActiveText(pid))}</p>`,
        // Mode ordre : OK en haut à droite, le retour masqué le temps du réglage (comme le mode Modifier d'iOS, panel t1)
        ...(editing ? { left: '<span aria-hidden="true"></span>', right: '<button class="navbar__text navbar__text--bold" data-action="toggle-prog-order">OK</button>' } : {}) })}
      <div class="scr">
        ${coachEditorConsigneHtml(pid)}
        ${sessions}
        ${editing ? '' : `
        ${progSendHtml(pid)}
        ${manage}`}
      </div>
    </div>`;
}

// Programmes (racine de l'onglet Programme) : mes programmes (data.myProgrammes), dans leur ordre ; toucher un programme
// ouvre sa page (le programme actif : ses réglages ; un autre : sa fiche et « Utiliser ce programme »). « Modifier » :
// poignées ≡ pour ranger les programmes, ⊖ pour retirer un programme intégré (il reste dans « Tous les programmes ») ou
// supprimer un programme créé. Dessous : la Bibliothèque d'exercices et les plans de nutrition.
let myProgEditing = false;
function renderMyProgrammes() {
  const ids = data.myProgrammes || [];
  const info = id => {
    const pm = progMeta(id), keys = sessionKeys(id);
    const names = isUserProg(id)
      ? (keys.map(k => esc(sessionTitle(k, id))).join(' · ') || 'Aucune séance')   // copie de PPL : « Pousser · Tirer · Jambes », comme sa page
      : Object.values(pm.sessions).map(x => sessionPlainName(x.label) || x.label).join(' · ');
    return { pm, names };
  };
  const row = id => {
    const { pm, names } = info(id);
    const on = data.activeProgramme === id;
    return `
      <button class="cell cell--nav" data-action="open-my-prog" data-id="${esc(id)}">
        ${progSquareHtml(id, pm)}
        <span class="cell__body">
          <span class="cell__title">${esc(pm.name)}</span>
          ${on ? '<span class="cell__sub mp-active">Programme actif</span>' : ''}
          <span class="cell__sub mp-names">${names}</span>
          ${coachFromLine(id) ? `<span class="cell__sub coach-from">${coachFromLine(id)}</span>` : ''}
        </span>
        ${icon('chevron.right', 16)}
      </button>`;
  };
  // Mode Modifier : même ligne que les exercices d'une séance (⊖ puis bouton rouge, poignée ≡)
  const editRow = id => {
    const { pm } = info(id);
    const active = id === data.activeProgramme, created = !PROGRAMMES[id];
    const verb = created ? 'Supprimer' : 'Retirer';
    const minus = active
      ? '<span class="mp-keep" aria-hidden="true"></span>'
      : `<button class="ed-minus" data-action="ed-reveal" aria-label="${verb} ${esc(pm.name)}">${icon('minus', 14)}</button>`;
    return `
      <div class="cell ed-row ed-row--edit mp-row" data-id="${esc(id)}">
        ${minus}
        ${progSquareHtml(id, pm)}
        <span class="cell__body">
          <span class="cell__title ed-name">${esc(pm.name)}</span>
          ${active ? '<span class="cell__sub">Programme actif</span>' : ''}
        </span>
        ${active ? '' : `<button class="ed-del" data-action="${created ? 'delete-programme' : 'remove-my-prog'}" data-id="${esc(id)}">${verb}</button>`}
        <button class="ed-handle mp-handle" data-action="reorder-menu" aria-label="Déplacer ${esc(pm.name)}">${icon('line.3.horizontal', 22)}</button>
      </div>`;
  };
  const editing = myProgEditing;
  // Grand titre : « Mes programmes » compact ne laissait au retour que « Retour » (iPhone 13) ou le chevron (SE)
  // « Ranger » et non « Modifier » (panel t1, 38 juges : trois « Modifier » qui ne faisaient pas la même chose)
  const right = `<button class="navbar__text ${editing ? 'navbar__text--bold' : ''}" data-action="toggle-my-prog-edit">${editing ? 'OK' : 'Ranger'}</button>${editing ? '' : settingsButtonHtml()}`;
  return `
    <div class="view my-programmes view--grouped">
      ${navBar({ title: 'Programmes', right, large: true })}
      <div class="scr">
        <div class="group mp-list">${ids.map(editing ? editRow : row).join('')}
          ${editing ? '' : `<button class="cell cell--action" data-action="go-prog-add">${icon('plus', 20)}<span>Ajouter un programme</span></button>`}
        </div>
        ${editing
          ? '<div class="group-foot">Fais glisser ≡ pour ranger tes programmes. Un programme retiré reste dans « Tous les programmes ».</div>'
          : `<div class="group-foot">Touche un programme pour voir ses séances et ses réglages. Changer de programme garde l'historique.</div>
             <div class="group group--gap plist">
               <button class="cell cell--nav" data-action="go-library">
                 ${progListIconHtml('books.vertical')}
                 <span class="cell__body"><span class="cell__title">Bibliothèque d'exercices</span>
                   <span class="cell__sub">${EXERCISE_CATALOGUE.length} exercices</span></span>
                 ${icon('chevron.right', 16)}
               </button>
               ${dietProgrammeCellHtml(progListIconHtml('fork.knife'))}
             </div>`}
      </div>
    </div>`;
}

// Ajouter un programme : en créer un, ou en prendre un dans « Tous les programmes » (intégrés).
// Vignette du catalogue = séances par semaine en gros : tous ces programmes couvrent le corps entier, le personnage
// serait le même sur chaque ligne (« une icône = un sens ») ; il reste dans la fiche du programme.
function renderProgAdd() {
  const row = id => {
    const pm = PROGRAMMES[id], adv = PROGRAMME_ADVICE[id];
    const state = data.activeProgramme === id ? 'Actif' : inMyProgrammes(id) ? 'Ajouté' : '';
    return `
      <button class="cell cell--nav" data-action="open-prog-info" data-id="${esc(id)}">
        ${adv ? `<span class="psq psq--freq" aria-hidden="true"><b>${adv.perWeek}</b>/ sem</span>` : progSquareHtml(id, pm)}
        <span class="cell__body">
          <span class="cell__title">${esc(pm.name)}${pm.alias ? ` <span class="prog-sess__plain">(${esc(pm.alias)})</span>` : ''}</span>
          ${state ? `<span class="cell__sub prog-add__state">${state}</span>` : ''}
          <span class="cell__sub">${adv ? `<span class="psq-freq-txt">${adv.perWeek} séances par semaine\u00a0· </span><span class="sr-text psq-freq-sr">${adv.perWeek} séances par semaine, </span>` : ''}${Object.values(pm.sessions).map(x => esc(sessionPlainName(x.label) || x.label)).join(' · ')}</span>
        </span>
        ${icon('chevron.right', 16)}
      </button>`;
  };
  return `
    <div class="view prog-add view--grouped">
      ${navBar({ title: 'Ajouter un programme' })}
      <div class="scr">
        <div class="group plist">
          <button class="cell cell--nav" data-action="go-prog-gen">
            ${progListIconHtml('slider.horizontal.3')}
            <span class="cell__body"><span class="cell__title">Programme sur mesure</span>
              <span class="cell__sub">${GEN_QUESTIONS} questions, puis un programme modifiable</span></span>
            ${icon('chevron.right', 16)}
          </button>
          <button class="cell cell--action" data-action="new-programme">${icon('plus', 20)}<span>Créer un programme</span></button>
          <button class="cell cell--action prog-add__import" data-action="plan-import">${icon('square.and.arrow.down', 20)}<span>Importer un programme</span>${pimpNewBadgeHtml()}</button>
        </div>
        <div class="group-foot">« Créer un programme » part de zéro ou d'un programme existant. « Importer » lit un programme que tu as déjà : un texte, un PDF, ou tes séances de Hevy ou Strong.</div>
        <div class="group-title">Tous les programmes</div>
        <div class="group">${catalogueProgrammeIds().map(row).join('')}</div>
      </div>
    </div>`;
}

// Nom courant en salle d'un programme intégré (« PPL », « Full Body ») sous son nom en français : qui vient de Hevy ou de
// Strong le reconnaît, la débutante lit le français d'abord (juges du 26/11)
function progAliasHtml(id, cls = '') {
  const a = PROGRAMMES[id]?.alias;
  return a ? `<p class="prog-alias${cls ? ` ${cls}` : ''}">Appelé aussi ${esc(a)}</p>` : '';
}

// Séances d'un programme intégré expliquées en français (« Pousser (Push) », muscles en dessous) :
// écran de résultat du premier lancement et fiche du catalogue
// Sans pastille de couleur devant : en gris (design sobre), elle passait pour un bouton radio pas coché, « il reste un choix
// à faire » (Inès le 26/11)
function programmeSessionsHtml(id) {
  return programmePreview(id).map(s => `
    <div class="cell prog-sess">
      <span class="cell__body">
        <span class="cell__title">${s.plain ? `${esc(s.plain)} <span class="prog-sess__plain">(${esc(s.label)})</span>` : esc(s.label)}</span>
        <span class="cell__sub">${esc(s.muscles)}</span>
      </span>
    </div>`).join('');
}

// Fiche d'un programme du catalogue : pourquoi, muscles travaillés, séances ; l'ajouter ou l'utiliser
function renderProgInfo(id) {
  if (isUserProg(id) && !data.userProgrammes[id]?.archived) return renderUserProgInfo(id);   // créé, ou « Perso »
  const pm = PROGRAMMES[id];
  if (!pm || id === 'custom') return renderProgAdd();
  const adv = PROGRAMME_ADVICE[id] || {};
  const active = data.activeProgramme === id, mine = inMyProgrammes(id);
  return `
    <div class="view prog-info view--grouped">
      ${navBar({ title: pm.name, large: true })}
      <div class="scr">
        ${progAliasHtml(id, 'prog-info__alias')}
        ${mine && !active ? '<p class="prog-info__note">Déjà dans tes programmes</p>' : ''}
        <div class="prog-info__actions prog-info__actions--top">
          ${active
            ? '<p class="prog-info__state">Programme actif</p>'
            : `<button class="btn btn--primary prog-info__btn" data-action="prog-info-use" data-id="${esc(id)}">Utiliser ce programme</button>`}
          ${mine ? '' : `<button class="btn btn--secondary prog-info__btn" data-action="prog-info-add" data-id="${esc(id)}">Ajouter à mes programmes</button>`}
        </div>
        <p class="prog-info__why">${recommendReason(id, { ...adv, orMore: false })}</p>
        <div class="group group--pad prog-info__map">
          ${bodyMapHtml(programmeMuscleLevels(id), { captions: true, label: `Muscles travaillés par ${pm.name}` })}
        </div>
        <div class="group-title">Séances</div>
        <div class="group">${programmeSessionsHtml(id)}</div>
      </div>
    </div>`;
}

// Fiches : « Utiliser ce programme » juste sous le nom (visible sans défiler sur iPhone SE, texte agrandi compris).
// Fiche d'un programme créé qui n'est pas l'actif : ses séances dans leur ordre, les muscles travaillés, « Utiliser ce
// programme ». Ses réglages (ordre, exercices, nom) s'ouvrent une fois actif, dans sa page : un seul endroit.
function renderUserProgInfo(id) {
  const pm = progMeta(id), keys = sessionKeys(id), exs = programmeExercises(id);
  const levels = exs.length ? programmeLevels(exs) : {};
  // Coach : un de ses programmes qu'il envoie se règle sans devenir le sien (le programme d'un élève)
  const forOthers = typeof coachRole === 'function' && coachRole().isCoach && coachSendableProgrammes().includes(id);
  const rows = keys.map(k => `
    <div class="cell prog-sess">
      ${catBadge(sessionMeta(k, id).color)}
      <span class="cell__body"><span class="cell__title">${esc(sessionTitle(k, id))}</span>
        <span class="cell__sub">${plural((data.programmes[id]?.exercises?.[k] || []).length, 'exercice', 'exercices')}</span></span>
    </div>`).join('');
  return `
    <div class="view prog-info view--grouped">
      ${navBar({ title: esc(pm.name), large: true })}
      <div class="scr">
        <p class="prog-info__note">${coachFromLine(id) || 'Déjà dans tes programmes'}</p>
        <div class="prog-info__actions prog-info__actions--top">
          <button class="btn btn--primary prog-info__btn" data-action="prog-info-use" data-id="${esc(id)}">Utiliser ce programme</button>
          ${forOthers ? `<button class="btn btn--secondary prog-info__btn" data-action="prog-open-page" data-id="${esc(id)}">Modifier sans l'utiliser</button>` : ''}
        </div>
        <div class="group-foot">${forOthers ? 'Pour le programme d\'un élève : « Modifier sans l\'utiliser » garde tes propres séances.' : 'Une fois actif, tu règles ici ses séances, leur ordre et ses exercices.'}</div>
        ${Object.keys(levels).length ? `<div class="group group--pad prog-info__map">
          ${bodyMapHtml(levels, { captions: true, label: `Muscles travaillés par ${esc(pm.name)}` })}
        </div>` : ''}
        <div class="group-title">Séances</div>
        <div class="group">${rows || '<div class="cell"><span class="cell__body">Aucune séance</span></div>'}</div>
      </div>
    </div>`;
}

// Ordre des séances, depuis l'accueil (« Changer l'ordre ») : la page du programme actif, en mode ordre, dans
// l'onglet Programme (Programmes › le programme)
let progOrderFromHome = false;   // ordre ouvert par « Changer l'ordre » de l'accueil : OK y ramène
// Quitter la page du programme (autre onglet, retour) referme le mode ordre : il ne reste jamais ouvert en revenant
function leaveProgrammes() { progEditing = false; progOrderFromHome = false; }
function openSessionOrder() {
  progEditing = true;
  progOrderFromHome = nav.tab === 'train';
  const next = navClone(nav);
  next.tab = 'program';
  next.stacks.program = [TABS.program.root, 'programmes'];
  navCommit(next, 'fade', 'push');
}

// Active un programme (intégré ou créé) et prépare ses données à la première utilisation
function activateProgramme(id) {
  data.activeProgramme = id;
  const pd = data.programmes[id] ||= makeProgData(id);
  pd.exercises ||= {}; pd.timers ||= {}; pd.cooldowns ||= {};
  if (isUserProg(id)) {
    Object.keys(userSessions(id) || {}).forEach(cat => {
      if (!(cat in pd.timers)) pd.timers[cat] = null;
      if (!pd.exercises[cat])  pd.exercises[cat] = [];
    });
  }
  addCat     = firstSession();
  histFilter = 'all';
  progEditing = false;
  syncTimersFromHistory();
}

// Programme activé depuis l'onglet (créé, ou suivant d'un programme supprimé) : enregistré, puis sa page,
// juste sous la liste Programmes
function openProgramme(id) {
  activateProgramme(id);
  save();
  showActiveProgramme();
}
// Page du programme actif juste sous la liste Programmes (onglet Programme) ; ailleurs, poussée dans l'onglet courant
function showActiveProgramme() {
  if (nav.tab !== 'program') { routeTo('programmes'); return; }
  const next = navClone(nav);
  next.stacks.program = [TABS.program.root, 'programmes'];
  navCommit(next, 'push', 'replace');
}

// ── Programme créé pour soi ou pour un élève ────────────────
// Retours de Sophie (coach, 26/11) : le programme créé pour son élève devenait son « Programme actif » et remplaçait
// son propre entraînement à l'accueil. Un programme n'est désormais activé que si on le demande (« Pour moi »,
// « Utiliser ce programme », « Utiliser pour mes séances »). Les autres s'ouvrent dans leur page sans être utilisés
// (route « programmes:<id> », progFocusId de js/data/accessors.js).

// Nouveau programme perso : séances d'un programme intégré (copie) ou aucune. Rien n'est activé. → id
function createProgramme(name, start) {
  const id = 'u_' + uid();
  const sessions = {};
  let pdata = { exercises: {}, timers: {}, cooldowns: {} };
  if (start !== 'empty' && PROGRAMMES[start]) {
    Object.entries(PROGRAMMES[start].sessions).forEach(([cat, m]) => {
      sessions[cat] = { label: m.label, icon: '', desc: m.desc, color: m.color };
    });
    pdata = makeProgData(start);
  }
  pdata.exercises ||= {}; pdata.timers ||= {}; pdata.cooldowns ||= {};
  Object.keys(sessions).forEach(cat => { if (!(cat in pdata.timers)) pdata.timers[cat] = null; pdata.exercises[cat] ||= []; });
  data.userProgrammes[id] = { name, sessions, archived: false };
  data.programmes[id] = pdata;
  addMyProgramme(id);
  return id;
}
// Page d'un programme sans l'activer : sous la liste Programmes (onglet Programme), sinon poussée dans l'onglet
// courant (fiche d'un élève, onglet Coach)
function openProgrammePage(id) {
  if (id === data.activeProgramme) { showActiveProgramme(); return; }
  if (nav.tab !== 'program') { navigate(makeRoute('programmes', id)); return; }
  const next = navClone(nav);
  next.stacks.program = [TABS.program.root, makeRoute('programmes', id)];
  navCommit(next, 'push', 'push');
}
// « Créer un programme » : nom, point de départ, puis (coach) pour lui ou pour un élève. student : créé depuis la
// fiche de cet élève (« Créer un programme pour camille »), jamais activé. → id, ou null si annulé
async function newProgrammeFlow({ student = null } = {}) {
  const who = student ? personName(coachStudent(student)) : '';
  // Nom gardé jusqu'à la fin du parcours (iOS qui tue l'app pendant la saisie ou la question suivante)
  const draft = `ppl_draft_new_prog${student ? ':' + student : ''}`;
  const name = await askText({ title: 'Nouveau programme', message: student ? `Pour ${who}. Donne-lui un nom.` : 'Donne-lui un nom.',
    value: student ? `Programme de ${who}`.slice(0, 40) : '', placeholder: 'Ex : Force 5×5', confirm: 'Suivant', draft });
  if (!name) return null;
  try { return await newProgrammeAfterName(name, student); } finally { textDraftClear(draft); }
}
async function newProgrammeAfterName(name, student) {
  const start = await dialog({ type: 'sheet', title: `Partir de quoi pour « ${name} » ?`,
    message: 'Séances et exercices restent modifiables ensuite.',
    actions: [
      { label: 'Programme vide', value: 'empty', style: 'preferred' },
      ...Object.entries(PROGRAMMES).filter(([k]) => k !== 'custom').map(([k, pm]) => ({ label: `Copie ${elide('de', pm.name)}`, value: k })),
      { label: 'Annuler', style: 'cancel' },
    ] });
  if (!start) return null;
  // Compte coach : la question est posée, jamais devinée
  let mine = !student;
  if (!student && typeof coachRole === 'function' && coachRole().isCoach) {
    const r = await dialog({ title: `« ${name} » est pour qui ?`, message: 'Un programme pour un élève ne change pas tes propres séances.',
      actions: [{ label: 'Pour moi', value: 'me', style: 'preferred' }, { label: 'Pour un élève', value: 'student' }, { label: 'Annuler', style: 'cancel' }] });
    if (!r) return null;
    mine = r === 'me';
  }
  const id = createProgramme(name, start);
  if (mine) { openProgramme(id); showToast(`Programme « ${name} » créé`); }
  else { save(); openProgrammePage(id); showToast(`« ${name} » créé. Tes séances ne changent pas.`); }
  // Programme vide : on enchaîne sur sa première séance
  if (start === 'empty') openNewSession();
  return id;
}

// Sous-titre de la page d'un programme qui n'est pas l'actif
function progNotActiveText(pid) {
  const to = typeof coachSentToNames === 'function' ? coachSentToNames(pid) : '';
  return `${to ? `Envoyé à ${to}. ` : 'Pas ton programme actif. '}Tes séances restent sur ${progMeta(data.activeProgramme).name}.`;
}
// Élève dont on vient (fiche de l'élève sous la page du programme), sinon null
function progStudentFromNav() {
  const s = nav.stacks[nav.tab] || [];
  for (let i = s.length - 1; i > 0; i--) if (routeName(s[i]) === 'coach-student') return routeParams(s[i])[0] || null;
  return null;
}
// « Envoyer à <élève> » (« Renvoyer à » s'il l'a déjà reçu) quand on vient de la fiche de cet élève, sinon '' : bas de la
// page du programme et de l'éditeur d'une séance (renvoi sans revenir en arrière, retour du coach Elkoue du 06/12)
function progSendStudentBtn(pid) {
  if (typeof coachRole !== 'function' || !coachRole().isCoach || !coachSendableProgrammes().includes(pid)) return '';
  const uid = progStudentFromNav(), st = uid ? coachStudent(uid) : null;
  return st ? `<button class="btn btn--primary btn--full prog-send-btn" data-action="prog-send-student" data-id="${esc(pid)}" data-uid="${esc(uid)}">${coachSentTo(uid, pid) ? 'Renvoyer' : 'Envoyer'} à ${esc(personName(st))}</button>` : '';
}
// Bas de la page du programme. Deux gestes, deux mots, deux icônes (retours de Sophie : deux « Envoyer » qui ne
// faisaient pas la même chose) : « Envoyer à un élève » (avion en papier) le met dans l'app de l'élève, suivi compris ;
// « Partager une copie » (carré et flèche) ouvre la feuille de partage pour un texte. Sans compte coach : « Partager ».
function progSendHtml(pid) {
  const coachOk = typeof coachRole === 'function' && coachRole().isCoach && coachSendableProgrammes().includes(pid);
  if (!coachOk) return `
        <div class="group group--gap">
          <button class="cell cell--action" data-action="share-programme">${icon('square.and.arrow.up', 20)}<span>Partager ce programme</span></button>
        </div>
        <div class="group-foot">Une copie des séances et des exercices, à envoyer par message. Tes charges et ton historique ne partent pas.</div>`;
  const uid = progStudentFromNav(), st = uid ? coachStudent(uid) : null;
  const send = progSendStudentBtn(pid);
  return `
        ${send}
        <div class="group group--gap">
          ${st ? '' : `<button class="cell cell--action" data-action="prog-send-student" data-id="${esc(pid)}">${icon('paperplane', 20)}<span>Envoyer à un élève</span></button>`}
          <button class="cell cell--action" data-action="share-programme">${icon('square.and.arrow.up', 20)}<span>Partager une copie</span></button>
        </div>
        <div class="group-foot">« Envoyer à ${st ? esc(personName(st)) : 'un élève'} » : le programme arrive dans son app, avec tes consignes et tes charges, et tu suis ses séances. « Partager une copie » : un texte à envoyer par message, sans suivi.</div>`;
}

// Ordre de Mes programmes
makeReorderable({
  view: 'my-programmes', list: '.mp-list', row: '.mp-row', handle: '.mp-handle',
  onMove: (from, to) => { if (moveMyProgramme(from, to)) save(); },
  nameOf: i => progMeta((data.myProgrammes || [])[i]).name,
});

// Ordre des séances d'un programme perso
makeReorderable({
  view: 'programmes', list: '.ps-list', row: '.ps-row', handle: '.ps-handle',
  onMove: (from, to) => { if (moveSession(progFocusId(), from, to)) save(); },
  nameOf: i => sessionMeta(sessionKeys(progFocusId())[i], progFocusId()).label,
});

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'toggle-prog-order': () => {
    progEditing = !progEditing;
    if (!progEditing && progOrderFromHome) { progOrderFromHome = false; switchTab('train'); return; }   // OK : retour à l'accueil
    progOrderFromHome = false;
    render();
  },
  // « Programme … › » de l'accueil : la page du programme actif (panel t1 : on s'attend à son programme, pas à la liste)
  'go-active-programme': () => {
    myProgEditing = false;
    progEditing = false;
    progOrderFromHome = false;
    const next = navClone(nav);
    next.tab = 'program';
    next.stacks.program = [TABS.program.root, 'programmes'];
    navCommit(next, 'fade', 'push');
  },
  'open-session-order': () => openSessionOrder(),
  'go-program': () => {
    switchTab('program');
  },
  // « Programme … › » de l'accueil : la liste Programmes, racine de l'onglet Programme
  'go-my-programmes': () => {
    myProgEditing = false;
    switchTab('program', { reset: true });
  },
  'toggle-my-prog-edit': () => {
    myProgEditing = !myProgEditing; render();
  },
  'remove-my-prog': (e, el) => {
    if (removeMyProgramme(el.dataset.id)) { save(); render(); haptic(); holdAction('remove-my-prog'); }
  },
  'go-prog-add': () => {
    navigate('prog-add');
  },
  'open-prog-info': (e, el) => {
    navigate(makeRoute('prog-info', el.dataset.id));
  },
  'prog-info-add': (e, el) => {
    if (!addMyProgramme(el.dataset.id)) return;
    save(); render(); haptic();
    showToast(`${progMeta(el.dataset.id).name} ajouté`);
  },
  // Utiliser = ajouter et activer, puis retour à la racine de l'onglet (Programme ou Entraînement)
  // Onglet Programme : la page du programme devenu actif ; ailleurs (catalogue depuis l'accueil) : la racine
  'prog-info-use': (e, el) => {
    const id = el.dataset.id;
    if (!PROGRAMMES[id] && !(data.userProgrammes[id] && !data.userProgrammes[id].archived)) return;
    addMyProgramme(id);
    activateProgramme(id);
    save();
    haptic();
    // Onglet Programme : sa page, dont le grand titre est le nom (pas de toast, il cacherait une séance) ; ailleurs, un toast
    if (nav.tab === 'program') { showActiveProgramme(); return; }
    routeTo(nav.stacks[nav.tab][0]);
    showToast(`Programme : ${progMeta(id).name}`);
  },
  'open-prog-session': (e, el) => {
    editorEditing = false;
    navigate(makeRoute('editor', el.dataset.cat));
  },
  // Programmes : un toucher ouvre la page du programme (l'actif) ou sa fiche avec « Utiliser ce programme »
  'open-my-prog': (e, el) => {
    const id = el.dataset.id;
    progOrderFromHome = false;
    if (id === data.activeProgramme) { progEditing = false; navigate('programmes'); return; }
    navigate(makeRoute('prog-info', id));
  },
  'new-programme': async () => { await newProgrammeFlow(); },
  // Partage du programme affiché : feuille de partage d'iOS (app), du navigateur, sinon presse-papiers
  'share-programme': async () => {
    const id = progFocusId();
    await shareTextFlow(programmeShareText(programmeSharePayload(id)), { title: progMeta(id).name, copied: 'Copié, à coller dans un message' });
  },
  // Envoyer à un élève : celui d'où l'on vient, sinon on le choisit
  'prog-send-student': async (e, el) => {
    const pid = el.dataset.id;
    let uid = el.dataset.uid || null;
    if (!uid) {
      const list = (coach.state?.students || []).slice().sort((x, y) => personName(x).localeCompare(personName(y), 'fr'));
      if (!list.length) {
        await dialog({ title: 'Aucun élève pour l\'instant', message: 'Invite d\'abord un élève : onglet Coach, « Inviter un élève ».', actions: [{ label: 'OK', style: 'preferred' }] });
        return;
      }
      uid = await dialog({ type: 'sheet', title: `Envoyer « ${progMeta(pid).name} » à…`,
        actions: [...list.map(st => ({ label: personName(st), value: st.user_id })), { label: 'Annuler', style: 'cancel' }] });
      if (!uid) return;
    }
    navigate(makeRoute('coach-send', uid, pid));
  },
  'prog-open-page': (e, el) => { if (progEditable(el.dataset.id)) navigate(makeRoute('programmes', el.dataset.id)); },
  'prog-use-me': (e, el) => {
    const id = el.dataset.id;
    if (!progEditable(id)) return;
    activateProgramme(id);
    save();
    haptic();
    navReplaceQuiet('programmes');   // même page, désormais celle du programme actif
    render();
    showToast(`Programme : ${progMeta(id).name}`);
  },
  // Après chaque question, le programme est relu par son id : une synchro arrivée pendant la question (changement fait sur
  // l'iPad, retour au premier plan) remplace les objets de data.userProgrammes, et l'objet lu avant n'est plus enregistré
  // (SB-463, chasse programmes du 10/12)
  'rename-programme': async () => {
    const id = progFocusId(), was = data.userProgrammes[id];
    if (!was) return;
    const name = await askText({ title: 'Renommer le programme', value: was.name });
    if (!name) return;
    const up = data.userProgrammes[id];
    if (!up || up.archived) { showToast('Ce programme a été supprimé sur un autre appareil'); render(); return; }
    up.name = name; save(); render();
  },
  // Depuis l'onglet : le programme actif ; depuis Mes programmes › Modifier : celui de la ligne (data-id)
  'delete-programme': async (e, el) => {
    const id = el?.dataset.id || progFocusId(), was = data.userProgrammes[id];
    if (!was || was.archived) return;
    if (activeSession?.programme === id) {
      await dialog({ title: 'Séance en cours', message: 'Termine ou abandonne la séance de ce programme avant de le supprimer.', actions: [{ label: 'OK', style: 'preferred' }] });
      return;
    }
    const n = (data.history || []).filter(h => h.programme === id).length;
    if (!(await confirmSheet(`Supprimer « ${was.name} » ?`,
      `${n ? `Ses ${n} séance${n > 1 ? 's' : ''} déjà faite${n > 1 ? 's' : ''} restent dans l'historique et les progrès. ` : ''}Tu pourras le restaurer dans Réglages › Supprimés récemment.`,
      'Supprimer le programme'))) return;
    // Relu après la question (synchro pendant qu'elle était ouverte) ; déjà supprimé : rien à refaire
    const up = data.userProgrammes[id];
    if (!up || up.archived) { render(); return; }
    // Archivé et non effacé : l'historique garde les noms et couleurs des séances
    up.archived = true;
    data.myProgrammes = (data.myProgrammes || []).filter(x => x !== id);
    if (id === data.activeProgramme) {
      // Programme suivant de la liste, sinon PPL (remis dans la liste : l'actif y est toujours)
      const next = data.myProgrammes[0] || 'ppl';
      addMyProgramme(next);
      if (currentView() === 'my-programmes') { activateProgramme(next); save(); render(); }
      else openProgramme(next);
    } else if (currentView() === 'programmes') { save(); goBack(); }   // page d'un programme qui n'était pas l'actif
    else { save(); render(); }
    showToast('Programme supprimé');
  },
});
