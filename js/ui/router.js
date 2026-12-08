// ═══════════════════════════════════════════════════════════
//  Navigation : onglets, piles, historique du navigateur, rendu
// ═══════════════════════════════════════════════════════════
'use strict';

let renderedView = null;   // nom du dernier écran dessiné par paint()
let paintedRoute = null, paintedHtml = null;   // route et gabarit de ce dessin (renderIfChanged)
let navPaintPending = false;   // show() a lancé enter() et n'a pas encore dessiné l'écran (renderIfChanged)

// Racine de chaque onglet : les fonctions renderXxx gardent leur nom de vue historique
const TABS = {
  train:    { root: 'dashboard', label: 'Entraînement', icon: 'dumbbell',      action: 'go-home' },
  history:  { root: 'history',   label: 'Historique',   icon: 'clock.history', action: 'go-history' },
  progress: { root: 'stats',     label: 'Progrès',      icon: 'chart',         action: 'go-stats' },
  program:  { root: 'my-programmes', label: 'Programme',    icon: 'list.bullet',   action: 'go-program' },
  friends:  { root: 'friends',   label: 'Social',       icon: 'person.2',      action: 'go-friends' },   // js/features/social-ui.js ; « Coach » pour un compte coach (friendsTabMeta)
};
const TAB_OF_ROOT = Object.fromEntries(Object.entries(TABS).map(([t, v]) => [v.root, t]));

let nav = { tab: 'train', stacks: { train: ['dashboard'], history: ['history'], progress: ['stats'], program: ['my-programmes'], friends: ['friends'] } };
let navIndex   = 0;     // position dans l'historique du navigateur
let navHist    = [];    // copie des états poussés, pour savoir si history.back() mène au bon écran
let navDup     = [];    // entrées poussées à l'ouverture d'une feuille (même écran que la précédente)
let ignorePop  = 0;     // popstate provoqués par l'app elle-même
let shownKey   = null;  // clé du dernier écran affiché par show()
let skipTransition = false;
const scrollMem = {};   // défilement par écran (clé = onglet + pile)
const snapMem   = {};   // dernier rendu de chaque écran, montré sous le geste de retour (screenImage)
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
// Le défilement de chaque écran est géré par l'app, pas par le navigateur
try { history.scrollRestoration = 'manual'; } catch {}
// Navigateur piloté par les tests : pas de transitions, sauf demande explicite (window.__pplTransitions)
const transitionsOff = () => navigator.webdriver && !window.__pplTransitions;

// Image HTML d'un écran telle qu'il est affiché, pour le geste de retour (js/ui/edge-swipe.js). innerHTML ne lit que
// le HTML de départ des champs, pas ce qu'ils contiennent : un message envoyé, resté comme contenu initial du
// <textarea> d'un rendu fait pendant la frappe, réapparaissait dans la saisie vidée pendant le glissement (16/11).
// La copie reçoit donc la valeur courante de chaque champ (texte, case cochée, choix) ; jamais un mot de passe.
function screenImage(root = $('#app')) {
  const copy = root.cloneNode(true);
  const live = root.querySelectorAll('input, textarea, select'), dup = copy.querySelectorAll('input, textarea, select');
  live.forEach((el, i) => {
    const c = dup[i];
    if (el.tagName === 'TEXTAREA') c.textContent = el.value;
    else if (el.tagName === 'SELECT') [...c.options].forEach((o, j) => o.toggleAttribute('selected', !!el.options[j]?.selected));
    else if (el.type === 'checkbox' || el.type === 'radio') c.toggleAttribute('checked', el.checked);
    else if (el.type === 'password' || el.type === 'file') c.removeAttribute('value');
    else c.setAttribute('value', el.value);
  });
  return copy.innerHTML;
}

// Une route est le nom d'un écran suivi de ses paramètres encodés : « history-detail:ab12cd »,
// « ex-edit:push:2 ». Chaque entrée des piles porte ainsi l'écran et ce qu'il affiche.
function makeRoute(name, ...params) { return [name, ...params.map(p => encodeURIComponent(String(p)))].join(':'); }
function routeName(route) { return String(route).split(':')[0]; }
function routeParams(route) { return String(route).split(':').slice(1).map(decodeURIComponent); }

// Programme réglé sans être utilisé (js/data/accessors.js, progFocusId) : celui de la page « programmes:<id> » la plus
// haute de la pile affichée, et des écrans ouverts depuis elle (séance du programme, exercice, bibliothèque, Envoyer).
// « programmes » sans paramètre : le programme actif.
function navProgFocus(n = nav) {
  const s = n.stacks[n.tab] || [];
  for (let i = s.length - 1; i > 0; i--) if (routeName(s[i]) === 'programmes') return routeParams(s[i])[0] || null;
  return null;
}
progFocusOf = () => navProgFocus();

function currentRoute(n = nav) { const s = n.stacks[n.tab]; return s[s.length - 1]; }
// Nom de l'écran affiché ; `view` en est la lecture seule (console, tests)
function currentView() { return routeName(currentRoute()); }
Object.defineProperty(window, 'view', { get: currentView, configurable: true });
function navKey(n = nav) { return n.tab + '/' + n.stacks[n.tab].join('/'); }
function navClone(n) { return { tab: n.tab, stacks: Object.fromEntries(Object.entries(n.stacks).map(([k, v]) => [k, v.slice()])) }; }
function navSame(a, b) { return !!a && !!b && JSON.stringify(a) === JSON.stringify(b); }
// Transitions : la séance monte depuis le bas et redescend, les autres écrans glissent
function pushDir(route) { return route === 'session' ? 'up' : 'push'; }
function popDir(n = nav) { return currentRoute(n) === 'session' ? 'down' : 'pop'; }
function navHash(n) { const s = n.stacks[n.tab]; return '#' + n.tab + (s.length > 1 ? '/' + s.slice(1).join('/') : ''); }

// Retire les écrans qui n'ont plus de sens (séance terminée entre-temps)
function navSanitize(n) {
  const out = navClone(n);
  if (!TABS[out.tab]) out.tab = 'train';
  for (const t of Object.keys(TABS)) {
    let s = Array.isArray(out.stacks[t]) ? out.stacks[t] : [];
    s = s.filter((r, i) => i === 0 || (r !== TABS[t].root && (r !== 'session' || activeSession)
      && (r !== 'summary' || (t === 'train' && lastSummary)) && (r !== 'strava' || stravaEnabled())));
    if (s[0] !== TABS[t].root) s.unshift(TABS[t].root);
    out.stacks[t] = s;
  }
  return out;
}

function navWrite(mode) {
  const st = { idx: navIndex, nav: navClone(nav) };
  try {
    if (mode === 'push') history.pushState(st, '', navHash(nav));
    else history.replaceState(st, '', navHash(nav));
  } catch {}
  navHist[navIndex] = navClone(nav);
  navDup[navIndex] = false;
  if (mode === 'push') navDup.length = navIndex + 1;
}

// Feuille ou dialogue ouvert : une entrée d'historique en plus, que le retour système consomme
// pour fermer la feuille au lieu de quitter l'écran (ou l'app, à la racine d'un onglet)
const OPEN_MODAL_SEL = '.ios-dialog:not(.ios-dialog--out), .sheet-root:not(.sheet-root--out), .sess-sheet:not(.sess-sheet--out)';
new MutationObserver(() => {
  if (navDup[navIndex] || !document.querySelector(OPEN_MODAL_SEL)) return;
  navIndex++;
  navHist.length = navIndex;
  navHist[navIndex] = navClone(nav);
  try { history.pushState({ idx: navIndex, nav: navClone(nav), modal: true }, '', navHash(nav)); } catch {}
  navDup.length = navIndex;
  navDup[navIndex] = true;
}).observe(document.body, { childList: true });

// Bilan d'une séance terminée : toujours dans l'onglet Entraînement (#train/summary), à la place de la séance
function openSummary() {
  const next = navClone(nav);
  next.tab = 'train';
  next.stacks.train = ['dashboard', 'summary'];
  navCommit(next, 'push', 'replace');
}

// Change d'état de navigation. mode : 'push' (nouvelle entrée), 'replace', 'back' (retour d'un cran)
function navCommit(next, dir, mode = 'push') {
  saveScroll();
  clearScreenToasts();
  next = navSanitize(next);
  // Entrée d'une feuille fermée : le nouvel écran la remplace, et le retour la saute
  if (mode === 'push' && navDup[navIndex]) mode = 'replace';
  const k = navIndex - (navDup[navIndex] ? 2 : 1);
  if (mode === 'back' && k >= 0 && navSame(navHist[k], next)) {
    // Le retour système et le bouton retour restent synchronisés : on recule vraiment dans l'historique
    ignorePop++;
    const d = k - navIndex;
    navIndex = k;
    nav = next;
    history.go(d);
  } else if (mode === 'push') {
    navIndex++;
    navHist.length = navIndex;
    nav = next;
    navWrite('push');
  } else {
    nav = next;
    navWrite('replace');
  }
  show(dir);
}

function navigate(route, { replace = false } = {}) {
  const next = navClone(nav);
  const s = next.stacks[next.tab];
  if (replace) s[s.length - 1] = route; else s.push(route);
  navCommit(next, pushDir(route), replace ? 'replace' : 'push');
}

// Remplace l'écran courant par une autre route du même écran sans le redessiner : l'écran met lui-même à jour la
// partie qui change (Nutrition, changement de jour : ni glissement de tout l'écran, ni retour en haut, retour du 16/11)
function navReplaceQuiet(route) {
  const next = navClone(nav), s = next.stacks[next.tab];
  s[s.length - 1] = route;
  nav = navSanitize(next);
  navWrite('replace');
  shownKey = navKey();
}

function goBack() {
  const s = nav.stacks[nav.tab];
  if (s.length < 2) return;
  const next = navClone(nav);
  next.stacks[next.tab].pop();
  navCommit(next, popDir(), 'back');
}

// Revient à un écran déjà dans la pile, sinon à la racine d'un onglet, sinon empile
function routeTo(route) {
  const s = nav.stacks[nav.tab];
  const i = s.lastIndexOf(route);
  if (i >= 0) {
    if (i === s.length - 1) { show('none'); return; }
    const next = navClone(nav);
    next.stacks[next.tab] = s.slice(0, i + 1);
    navCommit(next, popDir(), i === s.length - 2 ? 'back' : 'replace');
    return;
  }
  const tab = TAB_OF_ROOT[route];
  if (tab) { switchTab(tab, { reset: true, mode: nav.stacks[nav.tab].includes('session') ? 'replace' : 'push' }); return; }
  navigate(route);
}

function switchTab(tab, { reset = false, mode = 'push' } = {}) {
  const next = navClone(nav);
  if (tab === nav.tab) {
    // Toucher l'onglet actif : retour à la racine, puis en haut de page
    if (next.stacks[tab].length > 1) {
      next.stacks[tab] = [TABS[tab].root];
      navCommit(next, 'pop', 'replace');
    }
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    return;
  }
  next.tab = tab;
  if (reset) next.stacks[tab] = [TABS[tab].root];
  navCommit(next, 'fade', mode);
}

window.addEventListener('popstate', e => {
  if (ignorePop > 0) { ignorePop--; return; }
  const st = e.state;
  if (!st || !st.nav) return;
  const fromDup  = !!navDup[navIndex];
  const hadModal = !!document.querySelector(OPEN_MODAL_SEL);
  const backward = (st.idx || 0) < navIndex;
  saveScroll();
  const prev = nav;
  nav = navSanitize(st.nav);
  navIndex = st.idx || 0;
  navHist[navIndex] = navClone(nav);
  navDup[navIndex] = !!st.modal;
  // Écran devenu invalide (séance terminée) : on corrige l'entrée courante
  if (!navSame(nav, st.nav)) navWrite('replace');
  if (navSame(prev, nav)) {
    // Même écran : ce retour ferme la feuille ouverte ; si elle était déjà fermée, on recule encore
    closeTransientUI();
    if (backward && fromDup && !hadModal) history.back();
    return;
  }
  const dir = prev.tab !== nav.tab ? 'fade'
    : nav.stacks[nav.tab].length < prev.stacks[prev.tab].length ? popDir(prev)
    : nav.stacks[nav.tab].length > prev.stacks[prev.tab].length ? pushDir(currentRoute()) : 'none';
  closeTransientUI();
  show(dir);
});

// Une feuille ou un dialogue ouvert ne doit pas survivre à un changement d'écran
function closeTransientUI() {
  document.querySelectorAll('.sheet-root').forEach(el => el._close?.(null));
  document.querySelectorAll('.sess-sheet').forEach(el => el._close?.());
  document.querySelectorAll('.ios-dialog').forEach(el => el._close?.());
}

function saveScroll() { scrollMem[navKey()] = window.scrollY; }

// ── Rendu ───────────────────────────────────────────────────

// Réaffiche l'écran courant en gardant le défilement (après une modification de la donnée).
// Pour changer d'écran : navigate(route), goBack(), routeTo(route) ou switchTab(tab).
function render() { paint(); }
// Redessin pour une donnée relue en fond (pas pour un geste) : rien n'est touché si l'écran dessiné serait le même.
// Le retour sur la fiche d'un élève relit séances, pesées, mensurations et diète : cinq redessins complets à
// l'identique, chacun avec ~400 calques d'images des personnages, bloquaient WebKit plusieurs secondes sur petit
// iPhone (le toucher suivant restait sans effet). Donnée arrivée pendant enter() : rien non plus, le dessin de la
// navigation, juste après, la montre (et la transition part bien de l'écran quitté). Vrai si l'écran a été redessiné.
// screen.render est appelé même sans redessin : l'appelant remet ce qu'il pose à côté du gabarit s'il en dépend
// (chartState, js/features/coach-ui.js).
function renderIfChanged() {
  if (navPaintPending) return false;
  applyDesign();
  const route = currentRoute(), name = routeName(route);
  const html = screenOf(name).render(...routeParams(route));
  if (renderedView === name && route === paintedRoute && html === paintedHtml) return false;
  paint(window.scrollY, html);
  return true;
}

// Écrans, par nom de route (route inconnue : l'accueil). Les fonctions sont définies par les
// fichiers chargés après celui-ci : elles ne sont résolues qu'à l'appel.
//   render(...params) : gabarit HTML, reçoit les paramètres de la route (editor et ex-edit les
//                       lisent eux-mêmes : editorCatOf, editExIdxOf)
//   mount({ first })  : après chaque dessin (first : l'écran vient d'être ouvert)
//   enter({ dir })    : à chaque affichage par la navigation ; leave() : quand on le quitte
//   shown()           : juste après le dessin de la navigation (défilement voulu, au lieu du haut de page)
const SCREENS = new Map([
  ['dashboard',      { render: () => renderDashboard(), mount: () => { mountHealthWorkouts('dashboard', render); mountSleep(); maybeStartTour(); }, leave: () => tourLeave() }],   // Santé : récupération, sommeil ; visite de l'accueil (js/features/tour.js)
  ['programmes',     { render: () => renderProgrammes(), leave: () => leaveProgrammes() }],   // Programmes › page du programme actif ; leave : mode ordre refermé
  ['session',        { render: () => activeSession ? renderSession() : onActiveProgramme(renderDashboard),   // séance finie : l'accueil du programme actif
                       mount: ({ first }) => { if (activeSession) { afterSessionRender(first); mountMusicBar(); } }, // centre la série courante
                       enter: () => requestWakeLock(), leave: () => { releaseWakeLock(); curNameObserver?.disconnect(); curNameObserver = null; } }],
  ['editor',         { render: () => renderEditor() }],
  ['history',        { render: () => renderHistory(), mount: () => { mountHealthWorkouts('history', refreshHistoryList); if (socialEnabled()) socialLoadMyReactions({ minAge: SOCIAL_REFRESH_MS }); } }],   // « 👏 2 » (Social activé)
  ['stats',          { render: () => renderStats(), mount: () => fillWeightGroup() }],
  ['settings',       { render: () => renderSettings(), mount: () => { fillAppVersion(); fillBodyWeightCell(); fillHealthWorkoutsCell(); } }],
  ['add-session',    { render: () => renderAddSession(), enter: ({ dir }) => addSessionEnter(dir), leave: () => addSessionLeave() }],
  ['summary',        { render: () => renderSummary() }],          // Entraînement › Bilan
  ['history-detail', { render: id => renderHistoryDetail(id), mount: () => { historyReactionsMount(routeParams(currentRoute())[0]); historyCommentsMount(routeParams(currentRoute())[0]); coachHistoryMount(); } }],   // qui a réagi, commentaires (Social activé)
  ['stats-ex',       { render: exId => renderStatsExercise(exId), mount: () => drawCharts() }],
  ['stats-group',    { render: id => renderStatsGroup(id) }],   // Progrès › un groupe de muscles (js/features/progress.js)
  ['stats-overview', { render: () => renderStatsOverview() }],
  ['body-measures',  { render: () => renderBodyMeasures() }],   // Progrès › Mesures (js/features/body-measures-ui.js)
  ['photo-vault',    { render: () => renderPhotoVault(), mount: o => mountPhotoVault(o), leave: () => leavePhotoVault() }],   // Mesures › coffre à photos (js/features/photo-vault-ui.js), refermé en le quittant
  ['body-measure',   { render: key => renderBodyMeasure(key), mount: () => drawCharts() }],   // courbe d'une mensuration
  ['recaps',         { render: () => renderRecaps() }],                                 // Progrès › Récaps
  ['recap',          { render: key => renderRecap(key), mount: () => recapMount(), leave: () => recapLeave() }],   // écrans d'un récap (js/features/recap.js)
  ['my-programmes',  { render: () => renderMyProgrammes() }],   // racine de l'onglet Programme : la liste Programmes
  ['prog-add',       { render: () => renderProgAdd() }],
  ['prog-info',      { render: id => renderProgInfo(id) }],      // fiche d'un programme de « Tous les programmes »
  ['ex-edit',        { render: () => renderExEdit() }],
  ['cs-edit',        { render: () => renderCsEdit() }],
  ['settings-design', { render: () => renderDesign() }],      // Réglages › Apparence › Design (js/features/design-ui.js)
  ['trash',          { render: () => renderTrash() }],          // Réglages › Supprimés récemment
  ['backup',         { render: () => renderBackup() }],         // Réglages › Données › Sauvegarde (export, import)
]);
function screenOf(name) { return SCREENS.get(name) || SCREENS.get('dashboard'); }

// Bouton qui a le focus (VoiceOver, clavier) dans l'écran redessiné : son data-action et ses data-*, pour le
// retrouver après innerHTML. Sans ça, toucher l'élastique, un RIR, le niveau du son ou cocher un repas
// renvoyait VoiceOver en haut de l'écran (panel du 07/11). Boutons seulement : jamais un champ (clavier iOS)
function focusedActionSelectors() {
  const el = document.activeElement;
  if (!el || !$('#app').contains(el)) return null;
  // Liste ou champ qui porte un id (dates du comparateur de photos) : retrouvé par son id, sinon VoiceOver repartait en haut
  if ((el.tagName === 'SELECT' || el.tagName === 'INPUT') && el.id) return [`#${CSS.escape(el.id)}`];
  if (el.tagName !== 'BUTTON' || !el.dataset.action) return null;
  const attr = ([k, v]) => `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(v)}"]`;
  const all = Object.entries(el.dataset);
  // Exact d'abord, puis la même action sur le même exercice (data-ei), puis la même action
  return [all, all.filter(([k]) => k === 'action' || k === 'ei'), all.filter(([k]) => k === 'action')].map(list => list.map(attr).join(''));
}
function restoreFocus(sels) {
  if (!sels || (document.activeElement && document.activeElement !== document.body)) return;
  // Jamais une erreur de focus ne casse un rendu (valeur de data-* inattendue : sélecteur refusé)
  try {
    const el = sels.map(sel => $('#app').querySelector(sel)).find(Boolean);
    el?.focus({ preventScroll: true });
  } catch { /* focus non restauré, rendu intact */ }
}

// html : gabarit déjà calculé pour la route courante (renderIfChanged), sinon screen.render
function paint(scrollY = window.scrollY, html = null) {
  if (typeof closeBodyTip === 'function') closeBodyTip();   // bulle d'un muscle (js/ui/body-tip.js) : jamais d'un écran à l'autre
  const route = currentRoute();
  const name  = routeName(route);
  const screen = screenOf(name);
  applyDesign();   // couleur d'accent (js/data/design.js) : un choix reçu d'un autre appareil s'applique ici
  const focusSels = renderedView === name ? focusedActionSelectors() : null;   // même écran redessiné seulement
  paintedHtml = html ?? screen.render(...routeParams(route));
  paintedRoute = route;
  navPaintPending = false;
  $('#app').innerHTML = paintedHtml;
  // Typographie appliquée tout de suite, pas par l'observateur après coup : les espaces insécables changent les retours à la
  // ligne, et la position rendue plus bas (retour arrière) glissait de quelques dizaines de pixels (panel t5)
  frTypoNode($('#app'));
  updateChrome();
  observeLargeTitle();
  fitBackLabel();
  fitNumbers($('#app'));   // chiffres des tuiles entiers dans leur case (js/ui/fit-numbers.js)
  tabletAfterRender($('#app'));   // iPad : titres de groupe gardés avec leur groupe dans les deux colonnes (js/ui/tablet.js)
  window.scrollTo(0, scrollY);
  restoreFocus(focusSels);
  screen.mount?.({ first: renderedView !== name });
  renderedView = name;
  if (typeof maybeStartTip === 'function') maybeStartTip(name);   // mini-visite de la partie, à sa première ouverture (js/features/tour.js)
}

// Affiche l'écran courant après un changement de navigation, avec la transition qui va avec
let shownName = null;   // nom du dernier écran affiché par show(), pour son crochet leave()
function show(dir = 'none') {
  // Image de l'écran quitté, pour le geste de retour ; jamais celle du coffre à photos (dates, poses, URL d'images)
  if (shownKey && dir === 'push' && shownName !== 'photo-vault') snapMem[shownKey] = screenImage();
  const key = navKey();
  shownKey = key;
  const target = (dir === 'pop' || dir === 'down' || dir === 'fade') ? (scrollMem[key] || 0) : 0;
  const name = currentView();

  if (shownName && shownName !== name) { screenOf(shownName).leave?.(); dropScreenToast(); }
  shownName = name;
  navPaintPending = true;
  screenOf(name).enter?.({ dir });

  // shown() : après le dessin de la navigation (pas après un redessin lancé par enter), ex. défiler jusqu'à une partie
  const update = () => { paint(target); screenOf(name).shown?.(); startTicker(); };
  const animate = dir !== 'none' && !skipTransition && !transitionsOff() && !reduceMotion.matches && typeof document.startViewTransition === 'function' && !document.hidden;
  if (!animate) { update(); return; }
  document.documentElement.dataset.navDir = dir;
  try {
    const vt = document.startViewTransition(update);
    // Une navigation pendant une transition (toucher d'une notification, double toucher) annule la précédente :
    // ready et finished rejettent alors en AbortError, sans conséquence ; rejet capté pour ne pas remonter d'erreur
    vt.ready.catch(() => {});
    vt.finished.catch(() => {}).finally(() => { delete document.documentElement.dataset.navDir; });
  } catch { update(); }
}

// Démarrage : #train, ou un écran repris au-dessus de la racine de son onglet
// (start = { tab, route } : séance restaurée, séance passée en cours de saisie)
function navBoot(start = null) {
  navIndex = 0; navHist = []; navDup = [];
  navWrite('replace');
  if (start) {
    if (start.tab !== nav.tab) { nav.tab = start.tab; navWrite('replace'); }
    nav.stacks[start.tab].push(start.route);
    navIndex = 1; navWrite('push');
  }
  show('none');
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  // Retour : la séance reste en cours, joignable par la mini-barre
  'back': () => {
    if (currentView() === 'ex-edit') exDraftDrop();   // brouillon de Programme › Exercice abandonné, gardé ou non
    exDraft = null;
    goBack();
  },
  // Onglets (tab bar) et écrans empilés dans l'onglet courant
  'go-home': () => {
    switchTab('train');
  },
});
