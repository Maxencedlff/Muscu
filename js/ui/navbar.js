// ═══════════════════════════════════════════════════════════
//  Tab bar, mini-barre de séance et barre de navigation
// ═══════════════════════════════════════════════════════════
'use strict';

// Libellé et icône d'un onglet : ceux de TABS, sauf le 5e, « Social » ou « Coach » pour un compte coach
// (friendsTabMeta, js/features/social-ui.js ; docs/SOCIAL_V2.md)
function tabMeta(t) {
  return t === 'friends' && typeof friendsTabMeta === 'function' ? { ...TABS[t], ...friendsTabMeta() } : TABS[t];
}
function tabBtnInner(t) { const v = tabMeta(t); return `${icon(v.icon, 25)}<span class="tabbar__label">${v.label}</span>`; }
// Rôle connu ou changé (coach validé, déconnexion) : le 5e onglet suit, son badge est remis par updateTabBadge
function syncTabMeta() {
  const btn = $('.tabbar [data-tab="friends"]');
  if (!btn || btn.dataset.label === tabMeta('friends').label) return;
  const badge = btn.querySelector('.tabbar__badge');
  btn.innerHTML = tabBtnInner('friends');
  btn.dataset.label = tabMeta('friends').label;
  if (badge) btn.append(badge);
}

// Haut de la barre d'onglets quand elle est en bas de l'écran ; innerHeight sinon (cachée en séance, ou barre latérale
// de l'iPad en paysage, css/tablet.css). Seule mesure de « ce qui cache le bas de l'écran » : carte d'info du muscle,
// bulle du personnage, visite, réaction (audit iPad B1 : la barre latérale, en haut à 0, faisait défiler de 648 px)
function bottomBarTop() {
  const r = document.querySelector('.tabbar:not([hidden])')?.getBoundingClientRect();
  return r && r.height > 0 && r.height < innerHeight / 2 && r.bottom >= innerHeight - 1 ? r.top : innerHeight;
}

// Bord droit de la barre latérale de l'iPad quand elle est affichée (paysage, css/tablet.css), 0 sinon : le geste de
// retour part du bord gauche du contenu, juste à sa droite (js/ui/edge-swipe.js)
function sideBarRight() {
  const r = document.querySelector('.tabbar:not([hidden])')?.getBoundingClientRect();
  return r && r.height >= innerHeight / 2 && r.left <= 0.5 ? r.right : 0;
}

function ensureChrome() {
  if ($('.tabbar')) return;
  const bar = document.createElement('nav');
  bar.className = 'tabbar';
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', t('nav.sections'));
  bar.innerHTML = Object.entries(TABS).map(([t, v]) => `
    <button class="tabbar__btn" role="tab" data-action="${v.action}" data-tab="${t}" data-label="${tabMeta(t).label}" aria-selected="false">
      ${tabBtnInner(t)}
    </button>`).join('');
  const live = document.createElement('button');
  live.className = 'livebar';
  live.dataset.action = 'resume-session';
  live.hidden = true;
  document.body.append(live, bar);
}

// Badge de l'onglet Social (ou Coach) : demandes reçues en attente et nouveautés de l'activité (socialBadge,
// js/data/social.js : réactions à mes séances, demandes acceptées), annoncé par VoiceOver avec le nom de l'onglet
function updateTabBadge() {
  syncTabMeta();
  const btn = $('.tabbar [data-tab="friends"]');
  if (!btn) return;
  // Demandes reçues (Social) + nouveautés du coach (js/data/coach.js : programmes, commentaires de mon coach)
  // + messages non lus (js/data/coach-chat.js). Onglet Coach : les nouvelles séances des élèves n'y sont plus (17/11 :
  // la pastille compte les messages non lus ; à 300 élèves elle restait à « 99+ ») ; elles sont dans le filtre Nouveautés
  const coachTab = typeof coachTabOn === 'function' && coachTabOn();
  const social = socialBadge(), fromCoach = (coachTab ? coachBadgeStudent() : coachBadge()) + chatUnreadTotal(), n = social + fromCoach;
  // Onglet Coach : « Mes amis » montre sa part de la pastille, comme « Messages » (js/features/social-ui.js)
  const fseg = coachTab && typeof friendsSegCountHtml === 'function' ? $('.social-seg [data-seg="friends"]') : null;
  if (fseg) setHtmlIfChanged(fseg, `${t('nav.myFriends')}${friendsSegCountHtml()}`);
  let badge = btn.querySelector('.tabbar__badge');
  if (!n) { badge?.remove(); btn.removeAttribute('aria-label'); return; }
  if (!badge) { badge = document.createElement('span'); badge.className = 'tabbar__badge num'; badge.setAttribute('aria-hidden', 'true'); btn.append(badge); }
  badge.textContent = n > 99 ? '99+' : String(n);
  btn.setAttribute('aria-label', `${tabMeta('friends').label}, ${fromCoach || socialActivityNew() ? t('nav.badgeNew', { n: String(n) }) : t('nav.badgeRequests', { n: String(n) })}`);
}

function sessionCounts(sess = activeSession) {
  const total = sess.exercises.reduce((a, ex) => a + ex.sets.length, 0);
  const done  = sess.exercises.reduce((a, ex) => a + ex.sets.filter(setComplete).length, 0);   // série par bras : avec le bras droit
  return { total, done };
}

function updateChrome() {
  ensureChrome();
  const route = currentRoute();
  const inSession = route === 'session' && !!activeSession;
  // Séance, bilan et récap (story) en plein écran, sans tab bar ; fiche Exercice du programme (Annuler / OK) : tâche
  // modale, sans onglet qui la quitterait en perdant les changements (HIG Modality, panel vague 4)
  // Questions du Sur mesure : sans onglet non plus (panel du 26/11 : un toucher sur un onglet quittait le questionnaire)
  const full = inSession || route === 'summary' || ['recap', 'ex-edit'].includes(routeName(route))
    || (routeName(route) === 'prog-gen' && routeParams(route)[0] !== 'apercu');
  const bar = $('.tabbar');
  bar.hidden = full;
  bar.querySelectorAll('.tabbar__btn').forEach(b => {
    const on = b.dataset.tab === nav.tab;
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.classList.toggle('tabbar__btn--active', on);
  });
  updateTabBadge();
  const live = $('.livebar');
  const showLive = !!activeSession && !inSession;
  live.hidden = !showLive;
  document.body.classList.toggle('has-tabbar', !full);
  document.body.classList.toggle('has-livebar', showLive);
  if (showLive) {
    const lm = sessionMeta(activeSession.category, activeSession.programme);
    const { total, done } = sessionCounts();
    live.style.setProperty('--cat-color', lm.color);
    live.setAttribute('aria-label', t('nav.liveAria', { name: rawLabelShown(activeSession.category, activeSession.programme), done: String(done), sets: t('nav.liveSets', { n: String(total) }) }));
    live.innerHTML = `
      <span class="livebar__dot" aria-hidden="true"></span>
      <span class="livebar__title">${lm.label} · <span class="num">${done}/${total}</span></span>
      <span class="livebar__time num" id="livebar-elapsed">${fmtClock(Date.now() - activeSession.startedAt)}</span>
      <span class="livebar__rest num" id="livebar-rest" ${restActive ? '' : 'hidden'}>${fmtRest(restTimeLeft)}</span>
      <span class="livebar__chev" aria-hidden="true">${icon('chevron.right', 16)}</span>`;
  }
}

// ── Barre de navigation ──
// title : titre ; large : grand titre (racine d'onglet) ; back : libellé du retour (auto) ;
// left / right : HTML des actions ; sub : ligne sous le grand titre ;
// largeTitle : contenu du grand titre s'il diffère du titre compact (accueil : la date)
function navBar({ title = '', large, back, left = '', right = '', sub = '', extra = '', largeTitle = title } = {}) {
  const s = nav.stacks[nav.tab];
  const isRoot = s.length < 2;
  if (large === undefined) large = isRoot;
  if (back === undefined && !isRoot && !left) back = routeTitle(s[s.length - 2], s.length - 2 === 0);
  const backBtn = back ? `
    <button class="navbar__back" data-action="back" aria-label="${esc(t('nav.backTo', { name: back }))}">
      ${icon('chevron.left', 22)}<span class="navbar__back-label" data-full="${esc(back)}">${esc(back)}</span>
    </button>` : left;
  return `
    <header class="navbar ${large ? 'navbar--large' : 'navbar--compact'}">
      <div class="navbar__bar">
        <div class="navbar__side navbar__side--left">${backBtn}</div>
        <div class="navbar__title" ${large ? 'aria-hidden="true"' : ''}>${title}</div>
        <div class="navbar__side navbar__side--right">${right}</div>
      </div>
      ${extra}
    </header>
    ${large ? `<div class="navbar__largewrap"><h1 class="t-large navbar__large">${largeTitle}</h1>${sub}</div>` : ''}`;
}

// Bouton retour : une seule règle partout (barres de l'app, parcours de connexion js/features/auth-flow.js),
// celle de la barre de navigation d'iOS. Titre de l'écran précédent s'il tient en entier ET laisse au
// moins BACK_LABEL_GAP pt avant le titre centré ; sinon « Retour » ; sinon chevron seul (iPhone SE étroit, texte agrandi).
// Le titre de l'écran passe toujours avant le libellé de retour (panel t6 : « Plans diè… », « Photos d… », « Aujourd… »
// à côté d'un retour entier ; le panel t5 avait fait l'inverse).
// L'aria-label du bouton garde le nom de l'écran. Barre sans titre (connexion) : le libellé reste.
// Comme iOS, le titre quitte le centre de la barre (centré entre le retour et les boutons de droite, classe
// navbar__bar--wide-back) plutôt que de raccourcir le retour, s'il tient ainsi en entier : sur un iPhone 13,
// « ‹ Entraînement » au-dessus de « Réglages » devenait « ‹ Retour » alors que la droite était vide (panel Apple du
// 08/11). Écart minimal : 8 pt.
// Mesure refaite après la mise en page (image suivante), au changement de taille et une fois les
// polices chargées : une mesure prise trop tôt (boîtes vides) donnait le chevron seul à tort.
// Écart minimal en pt à la taille de texte par défaut (17 px), agrandi avec le texte : en AX33, 8 px laissaient
// « Entraînement » et « Réglages » se toucher à l'œil (panel du 21/11)
const BACK_LABEL_GAP = 8;
function backLabelGap() {
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 17;
  return Math.max(BACK_LABEL_GAP, BACK_LABEL_GAP * root / 17);
}
const BACK_FALLBACK = t('common.back');
function backLabelFits(btn, label) {
  // Sans tolérance : un libellé plus large d'un seul pixel s'affichait « Coa… » (iPhone SE, panel t6). Un faux « trop
  // large » (arrondi) ne coûte rien : le titre se décale simplement entre le retour et la droite.
  if (label.scrollWidth > label.clientWidth) return false;
  // Barre trop étroite ou bouton de droite coupé (« Renommer » poussé hors de l'écran par « ‹ Plans de nutrition »,
  // iPhone SE en AX33, panel du 16/11) : le libellé du retour cède sa place, même sans titre compact
  const bar = btn.closest('.navbar__bar'), right = bar?.querySelector('.navbar__side--right > .navbar__text');
  if (bar && (bar.scrollWidth > bar.clientWidth + 1 || (right && right.scrollWidth > right.clientWidth + 1))) return false;
  const title = btn.closest('.navbar__bar, .auth__bar')?.querySelector('.navbar__title');
  if (!title?.textContent.trim()) return true;
  // Titre compact pas encore affiché (grand titre ou titre du contenu encore visibles) : il ne prend pas de place,
  // comme sur iOS (panels de la vague 3 : chevron seul au lieu de « ‹ lea » sur les photos de bilan, iPhone SE).
  // Revu quand le titre apparaît (observeLargeTitle).
  if (title.closest('.navbar--echo:not(.navbar--collapsed), .navbar--large:not(.navbar--collapsed)')) return true;
  if (title.scrollWidth > title.clientWidth + 1) return false;   // titre coupé : le retour prend trop de place
  // Bord gauche du texte du titre (pas de sa boîte) ; bord droit du libellé en entier
  const range = document.createRange();
  range.selectNodeContents(title);
  return range.getBoundingClientRect().left - (label.getBoundingClientRect().left + label.scrollWidth) >= backLabelGap();
}
function fitBackLabelNow(scope = document) {
  // Titre sur sa ligne retiré d'abord : le retour se mesure dans la barre d'une seule ligne (sinon un second passage le
  // croyait entier, puis le titre revenait dans la barre et le coupait : « ‹ Pr… », texte agrandi)
  scope.querySelectorAll('.navbar__bar--stack').forEach(bar => bar.classList.remove('navbar__bar--stack'));
  scope.querySelectorAll('.navbar__back').forEach(btn => {
    const label = btn.querySelector('.navbar__back-label');
    if (!label) return;
    // Bouton hors de la page affichée (calque fermé, écran en train de partir) : rien à mesurer
    if (!btn.getClientRects().length) return;
    btn.classList.remove('navbar__back--icon');
    const bar = btn.closest('.navbar__bar');
    const full = label.dataset.full || label.textContent;
    for (const text of full === BACK_FALLBACK ? [full] : [full, BACK_FALLBACK]) {
      if (label.textContent !== text) label.textContent = text;
      bar?.classList.remove('navbar__bar--wide-back');
      if (backLabelFits(btn, label)) return;
      // Titre centré entre le retour et la droite au lieu du centre de la barre
      if (bar) { bar.classList.add('navbar__bar--wide-back'); if (backLabelFits(btn, label)) return; }
      bar?.classList.remove('navbar__bar--wide-back');
    }
    btn.classList.add('navbar__back--icon');
    // Chevron seul et titre encore coupé (« Photos de bilan » à côté de « Verrouiller », écran de 320 pt) : le titre se
    // centre entre le chevron et la droite, comme iOS, plutôt que d'être tronqué
    const title = bar?.querySelector('.navbar__title');
    if (title && title.scrollWidth > title.clientWidth + 1) bar.classList.add('navbar__bar--wide-back');
  });
  // Titre encore coupé (texte agrandi : « Nouvel exercice » entre « Annuler » et « OK », « Exercices » entre « Annuler »
  // et « Sélectionner » sur 320 pt) : centré entre les deux côtés, puis, s'il ne tient toujours pas, sur sa propre
  // ligne sous les boutons, en entier
  scope.querySelectorAll('.navbar__bar').forEach(bar => {
    const title = bar.querySelector(':scope > .navbar__title');
    if (!title || !title.getClientRects().length || !title.textContent.trim()) return;
    if (!bar.querySelector('.navbar__back')) bar.classList.remove('navbar__bar--wide-back');
    const cut = () => title.scrollWidth > title.clientWidth + 1;
    if (!cut()) return;
    bar.classList.add('navbar__bar--wide-back');
    // Sur sa ligne seulement en texte agrandi : en taille normale, le titre se tronque comme sur iOS (barre d'une ligne)
    if (cut() && document.documentElement.classList.contains('type-xl')) bar.classList.add('navbar__bar--stack');
  });
}
let backFitFrame = 0;
function fitBackLabel(scope = document) {
  fitBackLabelNow(scope);
  cancelAnimationFrame(backFitFrame);
  backFitFrame = requestAnimationFrame(() => fitBackLabelNow());   // toute la page (app et calque)
}
window.addEventListener('resize', () => fitBackLabel());
document.fonts?.ready.then(() => fitBackLabel());

// Libellé du bouton retour vers une route de la pile
function routeTitle(route, isRoot) {
  if (route === 'my-programmes') return t('nav.rtProgrammes');   // racine de l'onglet Programme : son grand titre
  if (route === 'programmes') return progNameShown(progFocusId());    // page du programme actif : son nom
  if (routeName(route) === 'programmes' && progEditable(routeParams(route)[0])) return progMeta(routeParams(route)[0]).name;   // programme réglé sans être actif (élève)
  if (isRoot && TAB_OF_ROOT[route]) return tabMeta(TAB_OF_ROOT[route]).label;
  const name = routeName(route);
  if (name === 'editor') { const cat = editorCatOf(route); return cat ? rawLabelShown(cat) : t('nav.rtSession'); }
  if (name.startsWith('coach')) return coachRouteTitle(route) || BACK_FALLBACK;
  if (name === 'prog-gen') return { toi: t('nav.rtGenCustom'), objectif: t('nav.rtGenGoal'), niveau: t('nav.rtGenLevel'), jours: t('nav.rtGenDays'), duree: t('nav.rtGenTime'), materiel: t('nav.rtGenEquipment'), options: t('nav.rtGenPriorities') }[routeParams(route)[0]] || t('nav.rtGenCustom');
  return {
    dashboard: t('nav.tabTrain'), history: t('nav.tabHistory'), stats: t('nav.tabProgress'),
    programmes: t('nav.tabProgram'), settings: t('nav.rtSettings'), 'settings-design': t('nav.rtDesign'), guide: t('nav.rtGuide'), account: t('nav.rtAccount'), session: t('nav.rtSession'), summary: t('nav.rtSummary'),
    'history-detail': t('nav.rtSession'), 'stats-ex': t('nav.rtExercise'), 'stats-overview': t('nav.rtOverview'), recaps: t('nav.rtRecaps'), recap: t('nav.rtRecap'),
    'body-measures': t('nav.rtMeasurements'), 'photo-vault': t('nav.rtVault'), 'body-measure': bodyMeasureLabel(routeParams(route)[0]) || t('nav.rtMeasure'),
    'prog-add': t('nav.rtAdd'), 'plan-aliases': t('nav.rtCorrections'), 'plan-import': routeParams(route)[0] === 'verifier' ? t('nav.rtVerify') : t('nav.rtImport'), 'prog-info': t('nav.tabProgram'), 'ex-edit': t('nav.rtExercise'), 'cs-edit': t('nav.rtCustomSession'),
    friends: tabMeta('friends').label, 'social-profile': socialPerson(routeParams(route)[0])?.username || t('nav.rtProfile'),
    'social-session': t('nav.rtSession'), 'social-manage': t('nav.rtManage'), 'social-rules': t('nav.rtRules'), 'social-me': t('nav.rtMyProfile'), strava: 'Strava',
    notifications: t('nav.rtNotifications'),
    'social-people': routeParams(route)[0] === 'followers' ? t('nav.rtFollowers') : t('nav.rtFollowing'),
    'add-session': editSessionId ? t('nav.rtEditSession') : t('nav.rtPastSession'),
    paywall: t('nav.rtPlans'), subscription: t('nav.rtSubscription'),
    library: t('nav.rtLibrary'), 'library-ex': t('nav.rtExercise'), 'guide-topic': t('nav.rtGuide'), 'stats-muscles': t('nav.rtMuscles'), 'stats-group': MUSCLE_GROUP_BY_ID.get(routeParams(route)[0])?.label || t('nav.rtMuscles'), 'muscles-unknown': t('nav.rtNoMuscles'),
    nutrition: t('nav.rtNutrition'), 'diet-plans': dietPlansTitle(), 'diet-settings': t('nav.rtSettings'), 'diet-send': t('nav.rtSend'),
    'diet-plan': (routeParams(route)[1] != null ? dietDayName(data.dietPlans?.[routeParams(route)[0]], Number(routeParams(route)[1])) : '') || data.dietPlans?.[routeParams(route)[0]]?.name || t('nav.rtPlan'),
  }[name] || BACK_FALLBACK;
}

// Grand titre : quand il sort de l'écran, le titre compact et le filet apparaissent.
// Écran dont le titre est posé dans le contenu (h1.scr-title ou h1.pv-title : coffre, photos de bilan, séance d'une
// amie, séance de l'historique…) sous une barre sans titre : la barre reprend ce titre quand il sort de l'écran, comme
// le grand titre d'iOS (panel Apple du 08/11 : barre restée vide au défilement). Le titre du contenu reste celui que
// lit VoiceOver ; la copie de la barre lui est cachée. data-bar-title : version courte pour la barre.
let largeObserver = null, largeScroll = null;
function observeLargeTitle() {
  largeObserver?.disconnect();
  if (largeScroll) { removeEventListener('scroll', largeScroll, true); largeScroll = null; }
  const bar = $('#app .navbar');
  if (!bar) return;
  let h1 = bar.parentElement?.querySelector('.navbar__large');
  if (!h1) {
    const title = bar.querySelector('.navbar__title');
    h1 = bar.parentElement?.querySelector('.scr h1.scr-title, .scr h1.pv-title[data-bar-title], .scr [data-echo-title]');   // titre d'un message centré (sans défilement) : seulement s'il a sa version courte
    if (!h1 || !title || title.textContent.trim()) return;   // barre qui a déjà son titre : rien à reprendre
    title.textContent = h1.dataset.barTitle || h1.textContent.trim();   // titre court si le long ne tient pas (« Coffre »)
    title.setAttribute('aria-hidden', 'true');
    bar.classList.add('navbar--echo');
  }
  if (!('IntersectionObserver' in window)) return;
  const top = bar.getBoundingClientRect().height;
  // Repliée dès que le grand titre COMMENCE à passer sous la barre (experts Apple, vague 3-t4 : « Coach » coupé à
  // mi-hauteur sous une barre sans titre) ; un titre coupé par le bas de l'écran ne compte pas
  const set = under => {
    if (bar.classList.contains('navbar--collapsed') === under) return;
    bar.classList.toggle('navbar--collapsed', under);
    h1.classList.toggle('navbar-echoed', under);   // le grand titre s'efface quand la barre le reprend : jamais deux fois, dont un coupé (panel t5)
    fitBackLabel(bar);   // le titre compact apparaît ou disparaît : le retour se raccourcit ou reprend son nom
  };
  largeObserver = new IntersectionObserver(([en]) => {
    set(en.intersectionRatio < 1 && en.boundingClientRect.top < (en.rootBounds?.top ?? top) + 1);
  }, { rootMargin: `-${Math.round(top)}px 0px 0px 0px`, threshold: [0, 0.99, 1] });
  largeObserver.observe(h1);
  // Saut de défilement (retour sur un élément, lien interne) : l'observateur peut ne rien signaler quand le titre passe
  // d'un coup de « entier » à « loin au-dessus » ; le défilement, lui, est toujours vu (panel t7 : barre vide en clair)
  // Marge de 12 points pour déplier : replier la barre change sa hauteur, donc la place du titre ; sans marge, la barre
  // pourrait se replier et se déplier sans fin autour du seuil
  largeScroll = () => {
    if (!h1.isConnected) return;
    const t = h1.getBoundingClientRect().top, b = bar.getBoundingClientRect().bottom;
    set(bar.classList.contains('navbar--collapsed') ? t < b + 12 : t < b - 1);
  };
  addEventListener('scroll', largeScroll, { capture: true, passive: true });
}
