// ═══════════════════════════════════════════════════════════
//  Premier lancement : trois questions puis le programme conseillé, en plein écran
//
//  Où ? → Combien de fois par semaine ? → Ton niveau ? → résultat (programme en clair, pourquoi,
//  silhouettes Femme et Homme aux muscles du programme surlignés, séances). Un toucher sur une
//  réponse passe à la suivante ; « Retour » en haut à gauche, « Plus tard » en haut à droite (rien n'est imposé, comme avant).
//  Sur mesure (js/features/program-generator-ui.js) visible sans être imposé (regard neuf du 16/11) : niveau « Je reprends
//  ou j'ai une douleur », et « Ajuster à mon temps et mon matériel » sous « Commencer ». Première question : « J'ai déjà
//  un programme » (catalogue, création) et « Je suis coach » (demande du rôle, js/features/coach-pro-ui.js).
//  Plein écran plutôt qu'une carte de l'accueil : sans explication, l'accueil montrait « Push » à qui
//  ne sait pas ce qu'est un PPL ; les questions passent avant, une par écran, comme Bienvenue.
//  Calque bâti comme celui des écrans du compte (css/account.css, .auth) : app inerte dessous (MODAL_SEL).
//  La règle de choix est dans js/data/onboarding.js (testée sans navigateur).
// ═══════════════════════════════════════════════════════════
'use strict';

const onb = { root: null, steps: [], place: null, perWeek: null, level: null };
const ONB_QUESTIONS = ['place', 'freq', 'level'];

// Brouillon des réponses (chasse du 10/12, SB-442) : iOS qui tue l'app à la 2e question ou sur le résultat faisait
// tout reprendre à la 1re. Écrit à chaque étape, rendu à la réouverture (même étape, réponses cochées, « Retour »
// intact), jeté à chaque vraie sortie (closeOnboarding). Lecture et nettoyage : onboardingDraft (js/data/onboarding.js).
const ONB_DRAFT_KEY = 'ppl_onb_draft';
function onbDraftSave() {
  try {
    localStorage.setItem(ONB_DRAFT_KEY, JSON.stringify({ at: Date.now(), steps: onb.steps, place: onb.place, perWeek: onb.perWeek, level: onb.level }));
  } catch { /* stockage plein : les questions reprendront au début */ }
}
function onbDraftClear() { try { localStorage.removeItem(ONB_DRAFT_KEY); } catch { /* rien à jeter */ } }
function onbDraftRead() {
  let raw = null;
  try { raw = localStorage.getItem(ONB_DRAFT_KEY); } catch { /* stockage indisponible */ }
  const draft = onboardingDraft(raw);
  if (raw !== null && !draft) onbDraftClear();   // périmé ou illisible : jeté
  return draft;
}

// Nouvel utilisateur seulement : rien de répondu, aucune séance (même règle que l'ancienne carte),
// pas de séance en cours restaurée
function onboardingNeeded() {
  return !data.onboarded && !(data.history || []).length && !activeSession;
}

// Appelé au démarrage (init.js), après Bienvenue s'il était ouvert. Le drapeau data.onboarded n'est
// posé que sur un vrai choix : l'app fermée en cours de route rouvre sur l'étape où elle était (brouillon).
function maybeShowOnboarding() {
  if (!onboardingNeeded() || onb.root) return;
  const draft = onbDraftRead();
  Object.assign(onb, { steps: [], place: null, perWeek: null, level: null }, draft || {});
  const root = document.createElement('div');
  root.className = 'onb';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'onbTitle');
  onb.root = root;
  document.body.appendChild(root);
  if (draft) paintOnboarding(); else onbGo('place');
}

function closeOnboarding() {
  const root = onb.root;
  if (!root) return;
  onb.root = null;
  onbDraftClear();   // toute fermeture suit un vrai choix (data.onboarded posé)
  if (root.contains(document.activeElement)) document.activeElement.blur();
  root.classList.add('onb--out');
  setTimeout(() => root.remove(), reduceMotion.matches ? 0 : 240);
}

function onbGo(step) { onb.steps.push(step); onbDraftSave(); paintOnboarding(); }
function onbBack() {
  if (onb.steps.length < 2) return;
  onb.steps.pop();
  onbDraftSave();
  paintOnboarding({ back: true });
}

function paintOnboarding({ back = false } = {}) {
  const step = onb.steps[onb.steps.length - 1];
  const q = ONB_QUESTIONS.indexOf(step);
  const left = onb.steps.length > 1
    ? `<button class="auth__nav navbar__back" data-action="onb-back" aria-label="Retour">${icon('chevron.left', 22)}<span class="navbar__back-label">Retour</span></button>`
    : '';
  // Avancement des questions (trois traits), rien sur le résultat
  const progress = q >= 0
    ? `<div class="onb__progress" role="progressbar" aria-label="Question ${q + 1} sur 3" aria-valuemin="1" aria-valuemax="3" aria-valuenow="${q + 1}">
        ${ONB_QUESTIONS.map((s, i) => `<span class="onb__dot${i <= q ? ' onb__dot--on' : ''}"></span>`).join('')}</div>`
    : '';
  const right = q >= 0 ? '<button class="auth__nav" data-action="onb-later">Plus tard</button>' : '';
  onb.root.innerHTML = `
    <div class="auth__bar onb__bar"><span class="onb__side">${left}</span>${progress}<span class="onb__side onb__side--end">${right}</span></div>
    <div class="auth__page onb__page onb__page--${step}${back ? ' onb__page--back' : ''} view--grouped">${ONB_STEPS[step]()}</div>`;
  onb.root.scrollTop = 0;
  fitBackLabel(onb.root);
  onb.root.querySelector('#onbTitle')?.focus({ preventScroll: true });
}

// Réponse : rangée de groupe iOS, coche sur la réponse déjà donnée (après « Retour »)
function onbOption(action, value, label, sub, on) {
  return `
    <button class="cell cell--nav onb__opt" data-action="${action}" data-val="${value}" aria-pressed="${on}">
      <span class="cell__body">
        <span class="cell__title onb__opt-title">${label}</span>
        ${sub ? `<span class="cell__sub onb__opt-sub">${sub}</span>` : ''}
      </span>
      ${on ? `<span class="cell__check">${icon('checkmark', 20)}</span>` : icon('chevron.right', 16)}
    </button>`;
}

function onbQuestion(title, lead, options) {
  return `
      <h1 class="auth__title auth__title--left" id="onbTitle" tabindex="-1">${title}</h1>
      ${lead ? `<p class="auth__lead auth__lead--left">${lead}</p>` : ''}
      <div class="group onb__group">${options}</div>`;
}

const ONB_STEPS = {
  // Trait d'union insécable dans le titre : jamais « entraînes- / tu »
  place: () => `${onbQuestion('Où t\'entraînes\u2011tu&nbsp;?',
    'L\'app choisit un programme et des exercices adaptés. Tu pourras tout changer.',
    Object.entries(ONB_PLACES).map(([k, p]) => onbOption('onb-place', k, p.label, p.sub, onb.place === k)).join(''))}
      <div class="onb__links">
        <button class="auth__skip onb__link" data-action="onb-have">J'ai déjà un programme</button>
        <button class="auth__skip onb__link onb__link--quiet" data-action="onb-coach">Je suis coach</button>
      </div>`,

  freq: () => onbQuestion('Combien de séances par semaine&nbsp;?',
    'Sur une semaine normale. Ce sera l\'objectif affiché sur l\'accueil.',
    ONB_FREQS.map(f => onbOption('onb-freq', f.n, f.label, '', onb.perWeek === f.n)).join('')),

  // Panel « yeux neufs » du 16/11 : qui vient de Strong ou de Hevy ne trouvait pas l'import (Réglages › Données seulement)
  level: () => `${onbQuestion('Ton niveau&nbsp;?', '',
    Object.entries(ONB_LEVELS).map(([k, l]) => onbOption('onb-level', k, l.label, l.sub, onb.level === k)).join(''))}
      <button class="auth__skip onb__import" data-action="onb-import">Importer mon historique Strong ou Hevy</button>`,

  result: () => {
    const id = recommendProgramme(onb);
    return `
      <p class="onb__eyebrow">Ton programme${PROGRAMMES[id].alias ? ` · ${esc(PROGRAMMES[id].alias)}` : ''}</p>
      <h1 class="auth__title auth__title--left" id="onbTitle" tabindex="-1">${esc(PROGRAMMES[id].name)}</h1>
      <p class="auth__lead auth__lead--left onb__reason">${recommendReason(id, onb)}</p>
      <p class="onb__label" id="onbBodies">Quelle silhouette te ressemble&nbsp;?</p>
      <div class="onb__bodies" role="group" aria-labelledby="onbBodies">${onbBodiesHtml(programmeMuscleLevels(id))}</div>
      <div class="group onb__group">${programmeSessionsHtml(id)}</div>
      <button class="auth__skip onb__others" data-action="onb-others">Voir les autres programmes</button>
      <div class="onb__actions">
        <button class="btn btn--primary auth__primary" data-action="onb-start">Commencer</button>
        <button class="auth__skip onb__custom" data-action="onb-custom">Ajuster à mon temps et mon matériel</button>
      </div>`;
  },
};

// Silhouettes Femme et Homme côte à côte, muscles du programme surlignés : un toucher choisit
// (data.silhouette, comme Réglages › Affichage). La choisie est encadrée et cochée, l'autre atténuée.
// Rien de coché tant qu'on n'a pas répondu (regard neuf du 16/11 : « Homme » coché d'office) ; ailleurs,
// bodySilhouette() garde son dessin par défaut.
function onbBodiesHtml(levels) {
  const cur = SILHOUETTES.some(([v]) => v === data.silhouette) ? data.silhouette : null;
  return SILHOUETTES.map(([v, l]) => `
    <button class="onb__body${cur === v ? ' onb__body--on' : ''}" data-action="onb-silhouette" data-val="${v}"
      aria-pressed="${cur === v}" aria-label="Silhouette ${l.toLowerCase()}">
      ${bodyMapHtml(levels, { body: v })}
      <span class="onb__body-name" aria-hidden="true">${cur === v ? icon('checkmark', 14) : ''}${l}</span>
    </button>`).join('');
}

// Réponses appliquées : programme (seul dans Mes programmes), filtre de matériel, objectif de la semaine
function applyOnboarding() {
  const id = recommendProgramme(onb);
  // Nouvel utilisateur : Mes programmes commence par le conseil seul (pas le PPL par défaut, jamais choisi)
  data.myProgrammes = [id];
  activateProgramme(id);
  data.exEquip = ONB_PLACES[onb.place]?.equip || 'all';
  if (onb.perWeek) data.weeklyGoal = onb.perWeek;
  const level = onb.level === 'reprise' ? 'debutant' : onb.level;   // repère de séries d'un débutant
  if (TRAINING_LEVELS.includes(level)) data.level = level;
  data.onboarded = true; tourMarkDue(data);
  save();
}

// Sur mesure prérempli avec les réponses données ; le conseil est appliqué d'abord : quitter le générateur le laisse
function onbOpenGenerator() {
  const pre = { place: onb.place, perWeek: onb.perWeek, level: onb.level };
  applyOnboarding();
  closeOnboarding();
  openProgGen(pre);
}

registerActions({
  'onb-place': (e, el) => { onb.place = el.dataset.val in ONB_PLACES ? el.dataset.val : null; haptic(); onbGo('freq'); },
  'onb-freq': (e, el) => { onb.perWeek = ONB_FREQS.find(f => f.n === +el.dataset.val)?.n || null; haptic(); onbGo('level'); },
  'onb-level': (e, el) => {
    onb.level = el.dataset.val in ONB_LEVELS ? el.dataset.val : null;
    haptic();
    // Reprise ou douleur : directement le Sur mesure (niveau « reprise », limites à cocher), le conseil débutant en attendant
    if (onb.level === 'reprise') onbOpenGenerator();
    else onbGo('result');
  },
  'onb-back': () => onbBack(),
  // Comme l'ancien « Plus tard » : aucun choix imposé, la question ne revient plus
  'onb-later': () => { data.onboarded = true; tourMarkDue(data); save(); closeOnboarding(); render(); },
  'onb-silhouette': (e, el) => {
    if (!SILHOUETTES.some(([v]) => v === el.dataset.val)) return;
    data.silhouette = el.dataset.val;
    save();
    const box = onb.root?.querySelector('.onb__bodies');
    if (box) box.innerHTML = onbBodiesHtml(programmeMuscleLevels(recommendProgramme(onb)));
    box?.querySelector(`[data-val="${data.silhouette}"]`)?.focus({ preventScroll: true });
    haptic();
  },
  'onb-start': () => { applyOnboarding(); haptic(); closeOnboarding(); render(); },
  // Import Strong / Hevy : réponses données appliquées (niveau sans réponse : déjà entraîné, recommendProgramme), puis le
  // choix du fichier, dans le même toucher (iOS n'ouvre le sélecteur de fichiers que sur un geste)
  'onb-import': () => { applyOnboarding(); closeOnboarding(); render(); handleAction(null, null, 'import-other-app'); },
  // Conseil appliqué (actif, dans Mes programmes), puis le catalogue pour en essayer un autre
  'onb-others': () => { applyOnboarding(); closeOnboarding(); navigate('prog-add'); },
  // Sur mesure (lien discret, jamais imposé) : conseil appliqué comme « Voir les autres », puis le générateur
  // prérempli avec les trois réponses ; le quitter laisse le programme conseillé
  'onb-custom': () => onbOpenGenerator(),
  // Déjà un programme : rien n'est imposé, Ajouter un programme (le créer, ou le prendre dans le catalogue)
  'onb-have': () => { data.onboarded = true; tourMarkDue(data); save(); haptic(); closeOnboarding(); navigate('prog-add'); },
  // Coach : la demande du rôle (connexion d'abord si besoin) ; ses séances à lui se règlent plus tard
  'onb-coach': async () => {
    data.onboarded = true; tourMarkDue(data); save(); haptic(); closeOnboarding(); render();
    if (!account.user && (await openAuthFlow()) !== 'signed-in') return;
    navigate('coach-request');
  },
});
