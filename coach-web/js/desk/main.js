// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : démarrage, routes, connexion, gestes (docs/COACH_WEB.md)
//
//  Routes (hash, aucune configuration de serveur) : #/ tableau de bord, #/eleve/<id> fiche Semaines,
//  #/eleve/<id>/bilans[/<bilan>] onglet Bilans, #/eleve/<id>/programme[/<séance>], #/eleve/<id>/nutrition,
//  #/eleve/<id>/messages, #/messages[/<élève>] Messages, #/bilans Mes bilans, #/bilans-recus Bilans reçus, #/reglages,
//  #/plans-diete[/<plan>] Plans diète, #/eleve/<id>/nutrition/<edit | new | plan> éditeur d'un plan diète.
//  Quitter un écran avec des changements pas enregistrés (bilan en cours d'édition, réponse en cours, programme
//  modifié pas envoyé, plan diète pas enregistré) demande confirmation : le lien revient en arrière tant que le coach n'a pas dit oui.
//  Programme, plan diète et modèle de bilan sont en plus gardés en brouillon sur l'ordinateur (js/desk/drafts.js).
//  Connexion avec Apple (js/desk/apple.js), Google (js/desk/google.js) ou par code e-mail ; seul un compte coach validé (coach_state().is_coach) entre, et chaque RPC le revérifie
//  sur le serveur. 28 min sans geste : bandeau « Toujours là ? » ; 30 min : la réponse en cours part en brouillon, l'écran
//  est vidé, puis déconnexion. Avec « Rester connecté sur cet ordinateur » (js/desk/api.js, deskKeep) : ni bandeau ni
//  fin après 30 min, la session ne se ferme qu'après 90 jours sans aucune ouverture. Données relues au retour sur l'onglet (60 s au moins d'écart), et toutes les 90 s sur le
//  tableau de bord et Bilans reçus quand l'onglet est visible (rien n'est redessiné si rien n'a changé).
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_REFRESH_MS = 60_000;
const DESK_POLL_MS = 90_000;
const DESK_IDLE_WARN_MS = DESK_IDLE_MS - 2 * 60_000;
// login.error : message d'erreur (rouge, role=alert) ; errField : il porte sur le champ (bordure rouge, aria-invalid) ;
// login.info : information neutre en haut du formulaire (session fermée pour inactivité), jamais une erreur de saisie
const ui = { filter: 'todo', query: '', weeks: DESK_WEEKS_SHOWN, login: { step: 'email', email: '', busy: false, error: '', errField: false, info: '' } };
const DESK_EXPIRED_TEXT = {
  idle: 'Session fermée après 30 minutes sans activité : reconnecte-toi.',
  keep: 'Session fermée après 90 jours sans visite : reconnecte-toi.',
  moved: '« Rester connecté sur cet ordinateur » a changé dans un autre onglet : reconnecte-toi ici.',
  out: 'Tu t’es déconnecté dans un autre onglet : reconnecte-toi ici.',
};
// Interrupteur « Rester connecté sur cet ordinateur » (écran de connexion et Réglages)
function deskKeepRowHtml(where) {
  const on = deskKeep();
  return `<div class="row keep"><div class="grow"><span id="keep-l-${where}">Rester connecté sur cet ordinateur</span><span class="t2 blk" id="keep-d-${where}">Seulement sur ton ordinateur personnel${on ? ' : la session reste ouverte tant que tu reviens au moins une fois tous les 90 jours.' : '.'}</span></div>
    <button type="button" class="switch" role="switch" id="keep-${where}" aria-checked="${on}" aria-labelledby="keep-l-${where}" aria-describedby="keep-d-${where}" data-action="keep"><span></span></button></div>`;
}
const view = { dash: null, dashAt: 0, dashError: null, student: null, notCoach: false, appleNew: false };

const DESK_ERRORS = {
  offline: 'Pas d\'Internet : vérifie ta connexion et réessaie.',
  signed_out: 'Ta session est terminée : reconnecte-toi.',
  not_found: 'Cet élève ne te suit plus.',
  rate_limited: 'Trop de demandes : réessaie dans une minute.',
  server: 'Le serveur ne répond pas. Réessaie dans un instant.',
};
function deskErrorText(kind) { return DESK_ERRORS[kind] || DESK_ERRORS.server; }
// Connexion : textes de l'app (AUTH_ERROR_TEXT), sauf ceux propres à l'iPhone
function deskAuthText(kind) {
  if (kind === 'disabled' || kind === 'no_account' || kind === 'not_authorized') return 'Aucun compte MDLF n\'utilise cette adresse pour se connecter. Prends l\'adresse de ton compte coach (dans l\'app : Réglages › Compte).';
  return AUTH_ERROR_TEXT[kind] || DESK_ERRORS[kind] || DESK_ERRORS.server;
}

function deskRoute() {
  const h = location.hash || '#/';
  const m = /^#\/eleve\/([0-9a-f-]{1,64})(?:\/(bilans|programme|nutrition|messages)(?:\/([0-9a-z_-]{1,64}))?)?$/i.exec(h);
  if (m) {
    const tab = { bilans: 'checkins', programme: 'programme', nutrition: 'nutrition', messages: 'messages' }[m[2]] || 'weeks';
    return { name: 'student', id: decodeURIComponent(m[1]), tab, request: tab === 'checkins' ? m[3] || null : null, part: tab === 'programme' || tab === 'nutrition' ? m[3] || null : null };
  }
  const mm = /^#\/messages(?:\/([0-9a-f-]{1,64}))?$/i.exec(h);
  if (mm) return { name: 'messages', id: mm[1] ? decodeURIComponent(mm[1]) : null };
  const dd = /^#\/plans-diete(?:\/([A-Za-z0-9_-]{1,64}))?$/.exec(h);
  if (dd) return { name: 'diets', id: dd[1] || null };
  if (h === '#/reglages') return { name: 'settings' };
  if (h === '#/bilans') return { name: 'bilans' };
  if (h === '#/bilans-recus') return { name: 'received' };
  return { name: 'dash' };
}

// Verrou contre les rendus en cascade : remplacer #app fait perdre le focus au champ en cours (blur, change), dont le
// geste peut demander un rendu PENDANT celui-ci (innerHTML réentrant : NotFoundError). Ce rendu-là est refait juste
// après, avec l'état à jour (queueMicrotask)
let deskPainted = '';
let deskPainting = false, deskPaintAgain = null;
function deskPaint(html, opts = {}) {
  if (deskPainting) { if (!deskPaintAgain) { deskPaintAgain = opts; queueMicrotask(() => { const o = deskPaintAgain; deskPaintAgain = null; deskRender(o); }); } return; }
  deskPainting = true;
  try { deskPaint0(html, opts); } finally { deskPainting = false; }
}
function deskPaint0(html, { focusMain = false, quiet = false } = {}) {
  const root = document.getElementById('app');
  // Relecture régulière (quiet) qui ne change rien à l'écran : rien n'est redessiné (focus, sélection, défilement intacts)
  if (quiet && html === deskPainted) { if (deskTyped) { const el = document.getElementById(deskTyped.id); el?.focus({ preventScroll: true }); if (el?.setSelectionRange && deskTyped.caret !== null) el.setSelectionRange(deskTyped.caret, deskTyped.caret); deskTyped = null; } return; }
  deskPainted = html;
  // Champ quitté par deskCommitTyping juste avant ce rendu : c'est lui qui retrouve le focus et le curseur
  const typed = deskTyped; deskTyped = null;
  const ae = typed && document.activeElement === document.body ? null : document.activeElement;
  const active = typed && !ae ? typed.id : ae?.id;
  const caret = typed && !ae ? typed.caret : active && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && ae.type !== 'email' ? ae.selectionStart : null;
  const sy = window.scrollY;
  // Cadres qui défilent seuls (fil des messages) : position gardée d'un rendu à l'autre, en bas s'ils y étaient
  const keep = [...root.querySelectorAll('[data-keep-scroll]')].map(el => ({ key: el.dataset.keepScroll, top: el.scrollTop, gap: el.scrollHeight - el.scrollTop - el.clientHeight }));
  // Lecteurs en cours (vidéo et vocal d'un bilan, js/desk/media.js) : le même élément est remis à sa place, la lecture
  // continue (un élément retiré puis remis dans la même tâche n'est pas mis en pause)
  const players = [...root.querySelectorAll('[data-keep-node]')];
  // Fenêtres ouvertes dans la page (« Inviter un élève ») : rouvertes après le rendu, jamais fermées par une relecture
  const dialogs = [...root.querySelectorAll('dialog[open][id]')].map(d => d.id);
  root.innerHTML = html;
  dialogs.forEach(id => { const d = document.getElementById(id); if (d && !d.open && d.isConnected) d.showModal(); });
  players.forEach(old => { const neu = old.id && document.getElementById(old.id); if (neu && neu !== old && neu.dataset.keepNode === old.dataset.keepNode) neu.replaceWith(old); });
  frTypoNode(root);
  deskRoving(root);
  root.querySelectorAll('[data-keep-scroll]').forEach(el => {
    const k = keep.find(x => x.key === el.dataset.keepScroll);
    if (!k || k.gap < 40 || ms.stick) el.scrollTop = el.scrollHeight;
    else if (ms.prepend) el.scrollTop = el.scrollHeight - el.clientHeight - k.gap;
    else el.scrollTop = k.top;
  });
  ms.stick = false; ms.prepend = false;
  deskTableHints(root);
  if (active && document.getElementById(active)) {
    const el = document.getElementById(active); el.focus({ preventScroll: true });
    if (caret !== null && el.setSelectionRange) el.setSelectionRange(caret, caret);
  } else if (focusMain) document.getElementById('main')?.focus({ preventScroll: true });
  if (!focusMain && window.scrollY !== sy) window.scrollTo(0, sy);
}
// Compteurs de la barre latérale : bilans à répondre, modèles de bilan
function deskCounts() {
  return { checkins: view.dash?.ckOv ? deskCkToAnswer(view.dash.ckOv, view.dash.rows.map(r => r.id)).length : null, templates: bl.setup ? bl.setup.templates.length : null,
    unread: view.dash?.threads ? view.dash.rows.reduce((a, r) => a + (r.unread || 0), 0) : 0, diets: dt.acc ? deskDtPlanIds(dt.acc).length : null };
}

// ── Écrans ──────────────────────────────────────────────────

function deskLoginHtml() {
  const l = ui.login;
  const email = l.step === 'email';
  return `<main class="login" id="main" tabindex="-1"><div class="login-card">
    <div class="brand lg">MDLF <span>Coach</span></div>
    <h1 class="title">${email ? 'Connexion' : 'Code reçu par e-mail'}</h1>
    <p class="sub">${email ? 'Avec le compte coach de ton app MDLF Training : Apple, Google, ou un code à 6 chiffres reçu par e-mail.' : `Code envoyé à ${esc(l.email)}. Il est valable 10 minutes.`}</p>
    <p class="info" id="login-info" role="status">${esc(l.info)}</p>
    ${email ? deskLoginButtonsHtml(l.busy) : ''}
    <form class="login-f" data-form="${email ? 'email' : 'code'}" novalidate>
      ${email
    ? `<label class="fld"><span>Adresse e-mail</span><input id="login-email" type="email" name="email" autocomplete="email" inputmode="email" required value="${esc(l.email)}" ${l.error && l.errField ? 'aria-invalid="true" aria-describedby="login-err"' : ''}></label>`
    : `<label class="fld"><span>Code à 6 chiffres</span><input id="login-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" required ${l.error && l.errField ? 'aria-invalid="true" aria-describedby="login-err"' : ''}></label>`}
      <p class="err" id="login-err" role="alert">${esc(l.error)}</p>
      <button class="btn tint lg wide" ${l.busy ? 'disabled aria-busy="true"' : ''}>${email ? 'Recevoir un code' : 'Se connecter'}</button>
      ${email ? '' : '<button type="button" class="btn link" data-action="login-back">Changer d\'adresse ou renvoyer un code</button>'}
    </form>
    <div class="group login-keep">${deskKeepRowHtml('login')}</div>
    <p class="note">${deskApple.state === 'off'
    ? 'Ton compte utilise seulement Apple ? La connexion avec Apple n\'a pas pu se charger (réseau, bloqueur de contenu) : recharge la page, ou ajoute ton adresse e-mail dans l\'app, Réglages › Compte › Moyens de connexion.'
    : 'Ton compte utilise seulement Apple ou Google ? Choisis le même bouton que dans l\'app, avec le même identifiant.'}</p>
    <p class="note">Sur un ordinateur partagé, la session se ferme après 30 minutes sans activité.</p>
  </div></main>`;
}
// Apple puis Google, puis « ou » et l'e-mail (chaque bouton disparaît si son script n'a pas pu se charger)
function deskLoginButtonsHtml(busy) {
  const apple = deskAppleButtonHtml(busy, { separator: false });
  return `${apple}${deskGoogleButtonHtml(busy)}<div class="or" role="separator" aria-label="ou"><span aria-hidden="true">ou</span></div>`;
}
function deskNotCoachHtml() {
  return `<main class="login" id="main" tabindex="-1"><div class="login-card"><div class="brand lg">MDLF <span>Coach</span></div>
    <h1 class="title">Réservé aux coachs</h1>
    <p class="sub">${view.appleNew
    ? 'Cet identifiant n\'avait pas encore de compte MDLF. Déconnecte-toi, puis reconnecte-toi avec le même identifiant Apple ou Google que dans l\'app.'
    : 'Ce compte n\'est pas un compte coach validé. La demande se fait dans l\'app : Réglages › Coach › Devenir coach.'}</p>
    <button type="button" class="btn lg wide" data-action="signout">${deskIcon('signout', 'sm')}Se déconnecter</button></div></main>`;
}
function deskSettingsHtml() {
  const email = desk.user?.email || '';
  return deskFrame({ active: 'settings', students: view.dash?.rows.length ?? null, counts: deskCounts(), main: `<div class="head"><div class="grow"><h1 class="title">Réglages</h1></div></div>
    <section class="narrow" aria-labelledby="h-acc"><h2 class="gh" id="h-acc">Compte</h2><div class="group">
      <div class="row"><div class="grow">Connecté${email ? ` avec ${esc(email)}` : ''}</div></div>
      ${deskHosted() ? (deskHost.exit ? `<button type="button" class="row act" data-action="host-exit">${deskIcon('back', 'sm')}<span class="grow">Revenir à l'appli</span></button>` : '')
    : `${deskKeepRowHtml('settings')}<button type="button" class="row act" data-action="signout">${deskIcon('signout', 'sm')}<span class="grow">Se déconnecter de cet ordinateur</span></button>`}
    </div><div class="gfoot">Ton iPhone reste connecté. ${deskKeep()
    ? 'Sur cet ordinateur, la session reste ouverte : elle se ferme après 90 jours sans visite, ou avec « Se déconnecter ». Seuls tes brouillons pas encore envoyés y sont gardés, effacés avec « Se déconnecter ».'
    : 'Sur cet ordinateur, la session se ferme aussi après 30 minutes sans activité. Rien de tes élèves n\'y est gardé : tes brouillons pas encore envoyés partent avec la session.'}</div></section>
    ${deskInstallSettingsHtml()}
    ${deskPhSettingsHtml()}` });
}

// Champ du programme ou d'un plan diète en cours de frappe (texte changé, pas encore quitté) quand un rendu arrive
// (relecture de fond : liste des visios, tableau de bord) : quitté AVANT le calcul du rendu, pour que son « change »
// entre dans le brouillon et dans ce rendu. Sinon le rendu remettait l'ancien texte (Safari ne donne jamais ce « change »
// pour un champ retiré, Chromium pas toujours) et la consigne tapée était perdue sans bruit. Le focus et le curseur
// reviennent dans le nouveau champ (deskPaint0). Les autres champs (messages, réponse au bilan, recherche) suivent déjà
// chaque frappe : rien à faire, et jamais de focus perdu pendant qu'on écrit.
let deskTyped = null;
function deskCommitTyping() {
  const ae = document.activeElement;
  if (deskPainting || deskTyped || !ae?.id || !ae.matches?.('[data-pg-f], [data-dt-f]') || !(ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) return;
  if (ae.value === ae.defaultValue || !document.getElementById('app')?.contains(ae)) return;
  deskTyped = { id: ae.id, caret: ae.selectionStart ?? null };
  ae.blur();
}
function deskRender(opts = {}) {
  if (!desk.user) { deskPaint(deskLoginHtml(), opts); return; }
  deskCommitTyping();
  // Chaque geste passe par un rendu : brouillon des éditeurs 300 ms après (js/desk/drafts.js)
  deskDraftSchedule();
  if (view.notCoach) { deskPaint(deskNotCoachHtml(), opts); return; }
  const route = deskRoute();
  if (route.name === 'settings') { deskPaint(deskSettingsHtml(), opts); return; }
  if (!view.dash) {
    const body = view.dashError ? `<div class="empty" role="alert">${esc(deskErrorText(view.dashError))}<br><button type="button" class="btn tint" data-action="reload">Réessayer</button></div>`
      : '<div class="empty" role="status">Chargement de tes élèves…</div>';
    deskPaint(deskFrame({ active: 'students', main: body }), opts); return;
  }
  const frame = (active, main) => deskFrame({ active, students: view.dash.rows.length, counts: deskCounts(), main });
  if (route.name === 'student') {
    const s = view.student && view.student.id === route.id ? view.student : null;
    const row = view.dash.rows.find(r => r.id === route.id) || null;
    const d = s ? { ...s, row } : { row, loading: !!row };
    deskPaint(frame('students', deskStudentHtml(d, ui, route.tab)), opts);
    return;
  }
  if (route.name === 'messages') { deskPaint(frame('messages', deskMessagesHtml(route)), opts); return; }
  if (route.name === 'bilans') { deskPaint(frame('templates', deskBilansHtml()), opts); return; }
  if (route.name === 'received') { deskPaint(frame('checkins', deskReceivedHtml(view.dash)), opts); return; }
  if (route.name === 'diets') { deskPaint(frame('diet', deskDtLibHtml(route)), opts); return; }
  deskPaint(frame('students', deskDashboardHtml(view.dash, ui)), opts);
}

// ── Données ─────────────────────────────────────────────────

async function deskRefresh({ force = false, quiet = false } = {}) {
  if (!desk.user || (!force && Date.now() - view.dashAt < DESK_REFRESH_MS)) return;
  view.dashAt = Date.now();
  const r = await deskLoadDashboard(Date.now());
  if (!r.ok) {
    if (r.kind === 'signed_out') return deskEndSession();
    view.dashError = r.kind; deskRender(); return;
  }
  if (!r.data.state.is_coach) { view.notCoach = true; deskRender(); return; }
  view.dashError = null;
  view.dash = { ...r.data, rows: deskStudentRows(r.data) };
  // Résumés des conversations partagés avec js/data/coach-chat.js (non-lus remis à zéro par chatMarkRead)
  chat.threads = view.dash.threads;
  if (view.dash.threads) chat.available = true;
  deskRender({ quiet });
  // Rappel « Installer sur cet appareil », une seule fois sur l'appareil, une fois le coach entré (js/desk/install.js)
  deskInstallMaybeHint();
  const route = deskRoute();
  if (route.name === 'student') deskOpenStudent(route.id);
  // Onglets de la vague 4 : à l'ouverture seulement (ensuite, chacun relit ses données lui-même)
  if (force) deskOpenTab(route);
  // Nombre de modèles (barre latérale) et écran Mes bilans : relus avec le tableau de bord
  deskOpenBilans({ keep: true, quiet });
  // Textes gardés à la fin de la session précédente (jeton refusé) : repris une fois, après la reconnexion
  deskStashRestore();
}
async function deskOpenStudent(id, { force = false } = {}) {
  // Même élève déjà affiché : relu en arrière-plan, sans « Chargement… » ni perte de la réponse en cours d'écriture
  const same = view.student?.id === id && !view.student.error && !view.student.loading;
  if (!force && view.student?.id === id && !view.student.error && Date.now() - view.student.at < DESK_REFRESH_MS) return;
  if (!view.dash?.rows.some(r => r.id === id)) { deskRender(); return; }
  if (same) view.student.at = Date.now();
  else {
    view.student = { id, loading: true, at: Date.now() };
    // Réponses gardées à la fin de la session précédente (deskStashTexts) : reprises dans la fiche de cet élève
    rv.drafts = { ...(rv.kept[id] || {}) };
    delete rv.kept[id];
    rv.sel = deskRoute().request;
    deskRender();
  }
  const now = Date.now();
  const [r, ck] = await Promise.all([deskLoadWeeks(id, DESK_WEEKS_MAX, now), deskLoadStudentCheckins(id)]);
  if (deskRoute().id !== id || view.student?.id !== id) return;
  if (!r.ok) {
    if (r.kind === 'signed_out') return deskEndSession();
    // Relecture de fond qui échoue (réseau) : la fiche affichée reste ; l'élève parti, lui, s'affiche
    if (same && r.kind !== 'not_found') return;
    view.student = { id, error: r.kind, at: Date.now() }; deskRender(); return;
  }
  const prev = same ? view.student : null;
  const phases = view.dash.plans ? view.dash.plans[id] || [] : null;
  const weeks = deskWeeks({ ...r.data, phases, now, count: DESK_WEEKS_MAX });
  view.student = { id, at: Date.now(), now, weeks, weights: r.data.weights, measures: r.data.measures, diet: r.data.diet, health: r.data.health ?? null, sessions: r.data.sessions,
    chart: deskWeightChart(r.data.weights, now),
    // Charges par exercice : la logique de la fiche de l'app (js/data/coach-ex-progress.js), sur les mêmes séances
    loads: exerciseLoadSeries(r.data.sessions, now),
    // Bilans de l'élève (null : serveur sans les bilans ou lecture refusée ; ckKind dit pourquoi)
    checkins: ck.ok ? ck.data : prev?.checkins || null, ckKind: ck.ok || prev?.checkins ? null : ck.kind };
  deskRender();
}
// forget : « Se déconnecter de cet ordinateur » oublie aussi le lien des photos (ordinateur partagé) ; une session
// fermée après 30 minutes sans geste le garde (c'est l'ordinateur du coach qui revient)
async function deskEndSession({ expired = false, forget = false } = {}) {
  // Jeton refusé par le serveur (expiré, révoqué) : ce qui était écrit et pas envoyé est gardé pour cet onglet, puis
  // repris après la reconnexion (deskStashRestore). Jamais pour « Se déconnecter » ni la fin pour inactivité (ordinateur
  // partagé : la réponse au bilan y part en brouillon sur le serveur, rien d'autre ne reste). Le programme en cours
  // d'écriture aussi : son brouillon est écrit tout de suite et reste dans l'onglet sans « Rester connecté » (deskSignOut,
  // keepTab ; un autre coach qui s'y connecte l'efface sans le voir : deskDraftMetas)
  const tokenLost = !forget && !expired;
  if (tokenLost) deskDraftFlush();
  if (tokenLost && deskStashTexts()) { rv.drafts = {}; ms.drafts = {}; ms.note = null; }
  deskPhLock('signout');
  // Embarquée dans l'app : la session appartient à l'hôte, on lui rend la main
  if (deskHosted()) { deskHost.exit?.(); return; }
  if (forget) await deskPhForget({ server: true });
  deskWipe();
  await deskSignOut({ forgetKeep: forget, keepTab: tokenLost });
  if (expired) deskMarkExpired();
  Object.assign(view, { dash: null, student: null, notCoach: false, dashAt: 0 });
  location.hash = '#/';
  location.reload();
}

// ── Textes pas envoyés, gardés à la fin de la session ───────
// Réponses aux bilans, messages et commentaire de séance en cours : copiés dans le sessionStorage de l'onglet (il
// survit au rechargement qui suit la déconnexion, part avec l'onglet), avec le compte du coach et l'écran ouvert. Repris
// une seule fois, par le même coach, dans les 24 heures ; un autre compte ne les voit jamais (effacés).
const DESK_STASH_KEY = 'mdlf_coach_web_stash';
const DESK_STASH_TTL_MS = 86_400_000;
// true : rien à garder, ou gardé ; false : stockage refusé (les textes restent en mémoire : la sortie est confirmée)
function deskStashTexts() {
  if (deskHosted() || !desk.user) return false;
  const items = [], sid = view.student?.id, list = view.student?.checkins || [];
  for (const [id, d] of Object.entries(rv.drafts)) {
    const r = list.find(x => x.id === id);
    if (sid && r && !r.review?.sent && String(d.reply || '').trim() && JSON.stringify(d) !== JSON.stringify(deskRvSaved(r))) items.push({ k: 'rv', sid, id, reply: d.reply, score: d.score });
  }
  for (const [id, t] of Object.entries(ms.drafts)) if (String(t || '').trim()) items.push({ k: 'chat', sid: id, text: t });
  if (deskNoteDirty()) items.push({ k: 'note', sid: ms.note.student, session: ms.note.sid, text: ms.note.text });
  if (!items.length) return true;
  try { window.sessionStorage.setItem(DESK_STASH_KEY, JSON.stringify({ v: 1, coach: desk.user.id, at: Date.now(), route: location.hash, items })); return true; }
  catch { return false; }
}
// Après la connexion (tableau de bord lu) : textes remis à leur place, écran d'avant rouvert, et le coach le sait
function deskStashRestore() {
  let s = null;
  try {
    const raw = window.sessionStorage.getItem(DESK_STASH_KEY);
    if (!raw) return;
    window.sessionStorage.removeItem(DESK_STASH_KEY);
    s = JSON.parse(raw);
  } catch { return; }
  if (!s || s.v !== 1 || s.coach !== desk.user?.id || !Array.isArray(s.items) || !(Date.now() - s.at < DESK_STASH_TTL_MS)) return;
  const mine = id => typeof id === 'string' && !!view.dash?.rows.some(r => r.id === id);
  const str = (t, max) => (typeof t === 'string' ? t.slice(0, max) : '');
  let n = 0;
  for (const x of s.items.slice(0, 100)) {
    if (!x || !mine(x.sid)) continue;
    if (x.k === 'rv' && typeof x.id === 'string' && str(x.reply, CHECKIN_REPLY_MAX).trim()) {
      const d = { reply: str(x.reply, CHECKIN_REPLY_MAX), score: Number.isInteger(x.score) && x.score >= 1 && x.score <= 10 ? x.score : null };
      if (view.student?.id === x.sid) rv.drafts[x.id] = d; else (rv.kept[x.sid] ||= {})[x.id] = d;   // fiche déjà ouverte : tout de suite
      n++;
    } else if (x.k === 'chat' && str(x.text, CHAT_MAX + 100).trim()) { ms.drafts[x.sid] ||= str(x.text, CHAT_MAX + 100); n++; }
    else if (x.k === 'note' && typeof x.session === 'string' && str(x.text, COACH_NOTE_MAX).trim()) { ms.note = { sid: x.session, student: x.sid, text: str(x.text, COACH_NOTE_MAX), orig: '' }; n++; }
  }
  if (!n) return;
  if (typeof s.route === 'string' && /^#\/(eleve|messages)\/[0-9a-f-]+/i.test(s.route) && location.hash !== s.route) location.hash = s.route;
  else deskRender();
  deskToast('Ta session s\'était fermée : ce que tu avais écrit est gardé. Relis-le puis envoie-le.');
}

// Écran vidé avant la déconnexion et le rechargement : aucune donnée d'élève ne reste affichée, même sous la fenêtre
// « Quitter le site ? » du navigateur (changements pas enregistrés ailleurs que dans la réponse)
function deskWipe() {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  deskIdleBanner(false);
  deskInstallHintClose();
  const t = document.getElementById('toast'); if (t) { t.hidden = true; t.textContent = ''; }
  deskPainted = '';
  document.getElementById('app').innerHTML = '<main class="login" id="main" tabindex="-1"><div class="login-card"><div class="brand lg">MDLF <span>Coach</span></div><p class="sub" role="status">Session fermée.</p></div></main>';
}

// ── Fin de session après 30 min sans geste ──────────────────

let deskIdleEnding = false, deskIdleBack = null;
// Bandeau « Toujours là ? » (hors de #app : un rendu ne l'efface pas) ; le focus revient où il était quand il part
function deskIdleBanner(show) {
  const el = document.getElementById('idle');
  if (!show) {
    if (!el) return;
    const back = deskIdleBack; deskIdleBack = null;
    const had = el.contains(document.activeElement);
    el.remove();
    if (had && back?.isConnected) back.focus({ preventScroll: true });
    return;
  }
  if (el) return;
  deskIdleBack = document.activeElement;
  const b = document.createElement('div');
  b.id = 'idle'; b.className = 'idle'; b.setAttribute('role', 'alertdialog');
  b.setAttribute('aria-labelledby', 'idle-t'); b.setAttribute('aria-describedby', 'idle-d');
  b.innerHTML = `<div class="grow"><b id="idle-t">Toujours là ?</b><span class="t2 blk" id="idle-d">Sans geste de ta part, la session se ferme dans 2 minutes. Une réponse en cours sera gardée en brouillon.</span></div>
    <button type="button" class="btn tint" data-action="idle-stay">Continuer</button>`;
  frTypoNode(b);
  document.body.appendChild(b);
  b.querySelector('button').focus({ preventScroll: true });
}
// Geste du coach : la session continue, le bandeau part
function deskActivity() {
  if (deskIdleEnding) return;
  deskTouch();
  deskIdleBanner(false);
}
async function deskIdleEnd() {
  if (deskIdleEnding) return;
  deskIdleEnding = true;
  // Écran vidé tout de suite ; la réponse en cours part en brouillon (8 s au plus : un serveur qui ne répond pas ne
  // retarde pas la fermeture), puis déconnexion et rechargement
  deskWipe();
  await Promise.race([deskRvSaveDrafts(), new Promise(r => setTimeout(r, 8000))]);
  await deskEndSession({ expired: true });
}
function deskIdleTick() {
  if (!desk.user || deskIdleEnding || deskHosted()) return;
  const idle = deskIdleFor();
  if (idle > deskIdleLimit()) { deskIdleEnd(); return; }
  if (!deskKeep() && idle > DESK_IDLE_WARN_MS) deskIdleBanner(true);
}
// « Rester connecté sur cet ordinateur » : choix changé, session déplacée (js/desk/api.js, deskSetKeep) ; décoché
// pendant la session, les 30 minutes repartent de maintenant
// Écran de connexion : seul l'interrupteur change (pas de nouveau rendu : l'adresse ou le code déjà tapés restent)
function deskKeepToggle(where) {
  const on = !deskKeep();
  if (!deskSetKeep(on)) { deskToast('Ton navigateur bloque le stockage : impossible de garder la session.'); return; }
  if (!desk.user) {
    const row = document.getElementById(`keep-${where}`)?.closest('.row');
    if (row) row.outerHTML = deskKeepRowHtml(where);
    deskPainted = '';
  } else { deskTouch(); deskIdleBanner(false); deskRender(); }
  document.getElementById(`keep-${where}`)?.focus();
  if (desk.user) deskToast(on ? 'Session gardée sur cet ordinateur' : 'La session se fermera après 30 minutes sans activité');
}
// Choix changé dans un autre onglet (la session y a été déplacée) : la réponse en cours part en brouillon tant que la
// session est encore en mémoire, l'écran est vidé, puis la page se recharge et le dit. Écran de connexion : l'interrupteur
// est redessiné. Avec « Rester connecté », la session est partagée par les onglets : effacée dans un autre (« Se
// déconnecter », alors que le choix, coché par défaut, n'était peut-être écrit nulle part), même fermeture ici.
// Jamais embarquée (pas de choix).
window.addEventListener('storage', async e => {
  const out = e.key === DESK_AUTH_KEY && e.newValue === null && deskKeep();
  if ((e.key !== DESK_KEEP_KEY && e.key !== null && !out) || deskHosted() || deskIdleEnding) return;
  if (!desk.user) { deskPainted = ''; deskRender(); return; }
  deskIdleEnding = true;
  deskWipe();
  await Promise.race([deskRvSaveDrafts(), new Promise(r => setTimeout(r, 8000))]);
  try { window.sessionStorage.setItem(DESK_MOVED_KEY, out ? 'out' : '1'); } catch { /* message perdu */ }
  location.reload();
});

// ── Gestes ──────────────────────────────────────────────────

async function deskCopy(code) {
  try { await navigator.clipboard.writeText(code); deskToast('Code copié'); }
  catch { deskToast(`Code : ${deskCodeText(code)}`); }
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'filter') { ui.filter = el.dataset.filter; deskRender(); }
  else if (a === 'copy-code') deskCopy(el.dataset.code);
  else if (a === 'invite') document.getElementById('invite-dialog')?.showModal();
  else if (a === 'new-invite') { const r = await deskNewInvite(); if (r.ok) { view.dash.code = r.code; view.dash.codeExpires = Date.now() + 7 * 86_400_000; deskRender(); } else deskToast(deskErrorText(r.kind)); }
  else if (a === 'more-weeks') { ui.weeks = DESK_WEEKS_MAX; deskRender(); }
  else if (a === 'reload') { if (deskRoute().name === 'student') deskOpenStudent(deskRoute().id, { force: true }); else deskRefresh({ force: true }); }
  else if (a === 'signout') deskEndSession({ forget: true });
  else if (a === 'idle-stay') deskActivity();
  else if (a === 'keep') deskKeepToggle(el.id === 'keep-settings' ? 'settings' : 'login');
  else if (a === 'host-exit') { if (await deskLeaveAllOk()) deskHost?.exit?.(); }
  else if (a === 'apple') deskAppleClick();
  else if (a === 'google') deskGoogleClick();
  else if (a === 'login-back') { Object.assign(ui.login, { step: 'email', error: '', info: '' }); deskRender(); document.getElementById('login-email')?.focus(); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.query = e.target.value.slice(0, SEARCH_MAX); deskRender(); }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const l = ui.login;
  if (l.busy) return;
  if (f.dataset.form === 'email') {
    const email = normalizeEmail(f.email.value);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { Object.assign(l, { error: AUTH_ERROR_TEXT.email, errField: true, info: '' }); l.email = f.email.value; deskRender(); document.getElementById('login-email')?.focus(); return; }
    Object.assign(l, { busy: true, error: '', info: '', email }); deskRender();
    const r = await deskSendCode(email);
    Object.assign(l, { busy: false, step: r.ok ? 'code' : 'email', error: r.ok ? '' : deskAuthText(r.kind), errField: !r.ok });
    deskRender();
    document.getElementById(r.ok ? 'login-code' : 'login-email')?.focus();
  } else {
    const code = String(f.code.value || '').replace(/\D/g, '');
    if (code.length !== 6) { Object.assign(l, { error: AUTH_ERROR_TEXT.invalid, errField: true }); deskRender(); document.getElementById('login-code')?.focus(); return; }
    Object.assign(l, { busy: true, error: '' }); deskRender();
    const r = await deskVerifyCode(code);
    Object.assign(l, { busy: false, error: r.ok ? '' : deskAuthText(r.kind), errField: !r.ok });
    if (!r.ok) { deskRender(); document.getElementById('login-code')?.focus(); return; }
    deskRender({ focusMain: true });
    deskRefresh({ force: true });
  }
});
// Apple : signIn() part dans le geste (aucune attente avant) ; seul un coach validé entre ensuite (deskRefresh)
async function deskAppleClick() {
  const l = ui.login;
  if (l.busy) return;
  const run = deskAppleSignIn();
  Object.assign(l, { busy: true, error: '', errField: false, info: '' }); deskRender();
  const r = await run;
  Object.assign(l, { busy: false, error: r.ok || !r.kind ? '' : DESK_APPLE_TEXT[r.kind] || deskAuthText(r.kind) });
  if (!r.ok) { deskRender(); document.getElementById('apple-signin')?.focus(); return; }
  if (!(await deskUnknownIdentity('apple', r))) { deskRender(); document.getElementById('apple-signin')?.focus(); return; }
  view.appleNew = !!r.isNew;
  deskRender({ focusMain: true });
  deskRefresh({ force: true });
}
// Identifiant Apple ou Google peut-être tout neuf pour MDLF (compte créé par cette connexion) : le serveur efface le
// compte s'il est vide et né de cette connexion, la session est fermée ici et la page explique comment relier
// l'identifiant dans l'app. Rien ne reste (docs/COACH_WEB.md, « Identifiant inconnu : aucun compte laissé »).
// Demandé pour tout compte qui n'a que cet identifiant (le serveur décide, sans dépendre de l'horloge de l'ordinateur) ;
// un compte qui a un autre moyen de connexion n'est jamais concerné. true : la connexion continue (compte gardé par le
// serveur : données ou autre session ; un compte si neuf n'est pas un coach validé, « Réservé aux coachs »).
// Échec de l'appel (réseau, fonction pas déployée, limite) : déconnecté si le compte a moins de 5 minutes (isNew),
// personne ne reste dans un compte vide ; un compte plus ancien continue (jamais un coach bloqué par une panne).
async function deskUnknownIdentity(provider, { user, isNew }) {
  const ids = Array.isArray(user?.identities) ? user.identities : [];
  if (ids.length !== 1 || ids[0]?.provider !== provider) return true;
  const out = await deskDiscardNewAccount();
  if (out === 'kept' || (out === 'failed' && !isNew)) return true;
  await deskSignOut();
  Object.assign(ui.login, { error: DESK_UNLINKED_TEXT[provider], errField: false, info: '' });
  return false;
}
// Clavier : / recherche, J / K élève suivant ou précédent (Entrée ouvre : c'est un lien), Échap vide la recherche
document.addEventListener('keydown', e => {
  deskActivity();
  const t = e.target, typing = t.matches?.('input, textarea, select, [contenteditable]');
  if (e.key === 'Escape' && t.id === 'q' && t.value) { ui.query = ''; deskRender(); return; }
  if (typing || e.metaKey || e.ctrlKey || e.altKey || !desk.user || deskRoute().name !== 'dash') return;
  if (e.key === '/') { e.preventDefault(); document.getElementById('q')?.focus(); return; }
  if (e.key === 'j' || e.key === 'k' || e.key === 'J' || e.key === 'K') {
    const rows = [...document.querySelectorAll('.lst a.row')];
    if (!rows.length) return;
    const i = rows.indexOf(document.activeElement);
    const next = e.key.toLowerCase() === 'j' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
    e.preventDefault(); rows[next].focus(); rows[next].scrollIntoView({ block: 'nearest' });
  }
});
// Dans le bandeau : seulement compté ; « Rester connecté » le ferme au clic (l'enlever ici perdrait le clic et le focus)
document.addEventListener('pointerdown', e => { if (e.target.closest?.('#idle')) deskTouch(); else deskActivity(); }, { passive: true });
// Lire en faisant défiler compte aussi comme activité (molette, doigt), une fois toutes les 5 s au plus. L'événement
// « scroll » n'est pas écouté : les rendus et le fil des messages défilent seuls et garderaient la session ouverte.
let deskScrollAt = 0;
const deskOnScroll = () => { const n = Date.now(); if (n - deskScrollAt < 5000) return; deskScrollAt = n; deskActivity(); };
window.addEventListener('wheel', deskOnScroll, { passive: true });
window.addEventListener('touchmove', deskOnScroll, { passive: true });
// Changement d'écran : avec des changements pas enregistrés, le lien revient en arrière et le coach confirme
let deskHash = location.hash || '#/', deskHashBack = false;
window.addEventListener('hashchange', async () => {
  if (deskHashBack) { deskHashBack = false; return; }
  const from = deskHash, to = location.hash || '#/';
  const leavingEditor = from === '#/bilans' && to !== '#/bilans' && deskCkDirty();
  const sameStudent = (h) => (/^#\/eleve\/([0-9a-f-]+)/i.exec(h) || [])[1];
  const leavingReply = sameStudent(from) && sameStudent(from) !== sameStudent(to) && deskRvDirty();
  const progOf = h => (/^#\/eleve\/([0-9a-f-]+)\/programme/i.exec(h) || [])[1];
  const leavingProg = progOf(from) && progOf(from) !== progOf(to) && deskPgDirty();
  const leavingDiet = deskDtRouteKey(from) && deskDtRouteKey(from) !== deskDtRouteKey(to) && deskDtDirty();
  if (desk.user && (leavingEditor || leavingReply || leavingProg || leavingDiet)) {
    deskHashBack = true;
    history.replaceState(null, '', from);
    deskHashBack = false;
    // Plusieurs changements en cours (réponse ET programme) : chacun demandé, aucun perdu sans le dire
    const ok = (!leavingEditor || await deskCkLeaveOk()) && (!leavingReply || await deskRvLeaveOk()) && (!leavingProg || await deskPgLeaveOk()) && (!leavingDiet || await deskDtLeaveOk());
    if (!ok) return;
    // Brouillons des éditeurs quittés : gardés sur l'ordinateur, à reprendre depuis leur bandeau (js/desk/drafts.js)
    deskDraftRelease([leavingEditor && 'ck', leavingProg && 'prog', leavingDiet && 'diet'].filter(Boolean));
    if (leavingEditor) deskCkSelect(bl.draft?.id || bl.sel);
    if (leavingReply) rv.drafts = {};
    if (leavingProg) deskPgReset();

    history.replaceState(null, '', to);
  }
  // Sortie de l'éditeur des plans diète (changements confirmés ou aucun) : brouillon oublié, raccourcis coupés
  if (deskDtRouteKey(from) && deskDtRouteKey(from) !== deskDtRouteKey(to)) deskDtReset();
  deskHash = location.hash || '#/';
  // Photos de bilan : masquées dès qu'on quitte l'onglet Bilans d'un élève
  if (!(/^#\/eleve\/[0-9a-f-]+\/bilans/i.test(deskHash))) deskPhLock('leave');
  ui.weeks = DESK_WEEKS_SHOWN;
  const route = deskRoute();
  if (route.name === 'student' && route.request) rv.sel = route.request;
  deskRender({ focusMain: true });
  window.scrollTo(0, 0);
  if (route.name === 'student' && desk.user) deskOpenStudent(route.id);
  if (route.name === 'bilans' && desk.user) deskOpenBilans({ keep: true });
  if (desk.user) deskOpenTab(route);
});
// Rendre la main à l'app hôte : chaque changement pas enregistré est confirmé d'abord
async function deskLeaveAllOk() {
  return (!deskCkDirty() || await deskCkLeaveOk()) && (!deskRvDirty() || await deskRvLeaveOk()) && (!deskPgDirty() || await deskPgLeaveOk()) && (!deskDtDirty() || await deskDtLeaveOk());
}
// Onglets de la vague 4 : Messages (relecture régulière), Programme et Nutrition (lectures propres)
function deskOpenTab(route) {
  if (!view.dash) return;
  const chatId = deskChatKey(route);
  if (route.name === 'messages' || chatId) { deskChatStart(); if (chatId) deskChatOpen(chatId); else deskChatTick({ now: true }); }
  else deskChatStop();
  if (route.name === 'student' && route.tab === 'programme') deskPgOpen(route.id);
  if (route.name === 'student' && route.tab === 'nutrition') { if (route.part) deskDtOpenStudent(route.id, route.part); else deskNtOpen(route.id); }
  if (route.name === 'diets') deskDtOpenLib(route);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !desk.user || deskIdleEnding) return;
  if (deskIdleFor() > deskIdleLimit()) deskIdleEnd(); else { deskIdleTick(); deskRefresh(); }
});
setInterval(deskIdleTick, 15_000);
// Tableau de bord et Bilans reçus relus régulièrement, onglet visible seulement
setInterval(() => {
  if (!desk.user || deskIdleEnding || document.visibilityState !== 'visible') return;
  const n = deskRoute().name;
  if (n === 'dash' || n === 'received') deskRefresh({ quiet: true });
}, DESK_POLL_MS);

// ── Démarrage ───────────────────────────────────────────────

// Point d'entrée unique du démarrage (le site, ou l'app iPhone qui embarque la page : window.MDLF_COACH_HOST)
async function deskStart() {
  // Retour de Google (?code=…) : la session vient de l'échange du code, avant tout le reste
  const g = deskHosted() ? null : await deskGoogleReturn();
  if (g && !g.ok && g.kind) ui.login.error = DESK_GOOGLE_TEXT[g.kind] || deskAuthText(g.kind);
  if (g?.ok && !(await deskUnknownIdentity('google', g))) { deskRender(); deskAppleLoad(); return; }
  if (g?.ok) view.appleNew = !!g.isNew;
  const r = await deskResume();
  // Embarquée : session de l'hôte refusée (expirée, autre compte) → l'hôte reprend la main
  if (!r.ok && deskHosted()) { deskHost.exit?.(); return; }
  if (!r.ok) { ui.login.error = deskAuthText(r.kind); }
  let info = '';
  if (r.ok && (r.expired || deskTakeExpired())) info = DESK_EXPIRED_TEXT[deskKeep() ? 'keep' : 'idle'];
  try {
    const mv = window.sessionStorage.getItem(DESK_MOVED_KEY);
    if (mv) { window.sessionStorage.removeItem(DESK_MOVED_KEY); if (r.ok && !desk.user) info = DESK_EXPIRED_TEXT[mv === 'out' ? 'out' : 'moved']; }
  } catch { /* rien */ }
  deskRender();
  // Information écrite APRÈS le premier rendu : une zone role=status n'est annoncée que si son contenu change
  if (info && !desk.user) setTimeout(() => { ui.login.info = info; const el = document.getElementById('login-info'); if (el) el.textContent = info; deskPainted = ''; }, 150);
  if (desk.user) {
    await deskRefresh({ force: true });
    // Action sur les photos demandée avant le rechargement qui a retiré les scripts de connexion tiers
    const resume = deskPhResumeTake();
    if (resume === 'link') deskPhPairOpen();
    else if (resume === 'show') deskPhShow();
  } else deskAppleLoad();
}
deskApple.onChange = () => { if (!desk.user) deskRender(); };
// Google : la page part chez Google (redirection), puis revient avec un code (deskStart)
async function deskGoogleClick() {
  const l = ui.login;
  if (l.busy) return;
  Object.assign(l, { busy: true, error: '', errField: false, info: '' }); deskRender();
  const r = await deskGoogleStart();
  if (r.ok) return;
  Object.assign(l, { busy: false, error: DESK_GOOGLE_TEXT[r.kind] || deskAuthText(r.kind) });
  deskRender(); document.getElementById('google-signin')?.focus();
}
deskStart();
