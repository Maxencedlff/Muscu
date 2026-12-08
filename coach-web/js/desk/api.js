// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : connexion et appels au serveur (docs/COACH_WEB.md)
//
//  - Même projet Supabase et même compte que l'app iPhone (clé publique « publishable » : la sécurité vient des RPC
//    security definer et de la RLS, chacune vérifie auth.uid() et le lien coach ↔ élève). Adresse et clé identiques à
//    ACCOUNT_CONFIG de js/data/account.js (vérifié par tests/unit/coach-web.mjs).
//  - Connexion par code à 6 chiffres reçu par e-mail (signInWithOtp sans création de compte, puis verifyOtp).
//  - « Rester connecté sur cet ordinateur » (case de l'écran de connexion et des Réglages, cochée par défaut depuis le
//    26/11/2026 ; seule une décoche est écrite, '0' dans localStorage sous DESK_KEEP_KEY) : session, vérificateur PKCE
//    et heure du dernier geste dans localStorage ; fermée seulement après 90 jours sans aucune ouverture du site
//    (fenêtre glissante, sans durée maximale, comme l'app iPhone) ou à « Se déconnecter », qui efface tout, choix
//    compris (il revient donc au défaut coché). Pas de bandeau « Toujours là ? ». docs/COACH_WEB.md.
//  - Case décochée (ordinateur partagé) : session fermée après 30 min sans geste (aussi au rechargement) et à la
//    fermeture de l'onglet (sessionStorage, propre à l'onglet), « Se déconnecter de cet ordinateur ».
//  - Seuls la session de Supabase, l'heure du dernier geste, ce choix et les brouillons des éditeurs pas encore envoyés
//    (js/desk/drafts.js : programme, plan diète, modèle de bilan ; dans le même stockage que la session, effacés avec
//    elle sur un ordinateur partagé) sont gardés ; plus, le temps d'une reconnexion, les textes pas envoyés quand le
//    serveur refuse la session (mdlf_coach_web_stash dans le sessionStorage de l'onglet, js/desk/main.js deskStashTexts) ;
//    les autres données des élèves restent en mémoire, jamais dans sessionStorage, localStorage ni IndexedDB.
//  - Chaque appel rend { ok: true, data } ou { ok: false, kind } (kinds de coachErrorKind ; 'missing' : fonction
//    absente du serveur, migration pas encore appliquée).
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_CONFIG = Object.freeze({
  url: 'https://yopptmdjtnezmccdvaxf.supabase.co',
  publishableKey: 'sb_publishable_9L0-y5dhw7V8LVm5PuxG5g_Hd7ExHkS',   // clé publique (rien de secret) gitleaks:allow
});
const DESK_AUTH_KEY = 'mdlf-coach-web-auth';     // session de supabase-js
const DESK_ACTIVE_KEY = 'mdlf_coach_web_active'; // heure du dernier geste (ms), rien d'autre
const DESK_EXPIRED_KEY = 'mdlf_coach_web_expired'; // « fermée pour inactivité », lu une fois après le rechargement
const DESK_KEEP_KEY = 'mdlf_coach_web_keep';     // localStorage : '0' = décochée ; absente ou '1' = « Rester connecté » (défaut)
const DESK_IDLE_MS = 30 * 60_000;
const DESK_KEEP_IDLE_MS = 90 * 86_400_000;        // avec « Rester connecté » : 90 jours sans aucune ouverture
const DESK_MOVED_KEY = 'mdlf_coach_web_moved';  // sessionStorage : choix changé ('1') ou déconnexion ('out') dans un autre onglet, dit après le rechargement
// Clés qui suivent le choix : toutes celles de supabase-js, qui commencent par DESK_AUTH_KEY (session, utilisateur,
// vérificateurs PKCE : « -code-verifier », « -flows-code-verifier », « -flow-<id>-code-verifier » en 2.118, et ce
// qu'une version suivante ajouterait), plus l'heure du dernier geste et la marque « fermée pour inactivité ». Par
// préfixe, jamais par liste : une clé oubliée resterait dans l'autre stockage. Les brouillons des éditeurs
// (DESK_DRAFT_PREFIX, js/desk/drafts-model.js) suivent aussi le choix ; drafts: false les laisse en place, keepProg
// laisse en place ceux du programme d'un élève (éditeur 'prog').
function deskOwnKeys(st, { expired = true, drafts = true, keepProg = false } = {}) {
  const out = [];
  for (let i = 0; i < st.length; i++) {
    const k = st.key(i);
    if (k && (k.startsWith(DESK_AUTH_KEY) || k === DESK_ACTIVE_KEY || (expired && k === DESK_EXPIRED_KEY) || (drafts && k.startsWith(DESK_DRAFT_PREFIX) && !(keepProg && deskDraftParseKey(k)?.editor === 'prog')))) out.push(k);
  }
  return out;
}
const DESK_SESSIONS_PAGES = 6;                   // repli sans coach_student_weeks : 6 pages de 30 séances au plus

const desk = { user: null, email: null, sentAt: 0 };

// Hôte qui embarque l'appli (docs/COACH_WEB.md, « Embarquer dans l'app ») : l'app iPhone sur iPad ou tablette pourra
// ouvrir cette même interface dans sa vue web et lui donner, AVANT le chargement des scripts, window.MDLF_COACH_HOST =
// { session: { access_token, refresh_token }, exit() }. Session fournie : ni écran de connexion, ni copie de la session
// dans le navigateur (la vue web la reçoit à chaque ouverture), ni fermeture après 30 min (l'app garde sa propre règle),
// ni renouvellement d'ici (un jeton de rafraîchissement ne sert qu'une fois chez Supabase : le renouveler dans la vue
// web révoquerait la session de l'app ; l'app renouvelle et rouvre la page avec la nouvelle session) ;
// exit : bouton « Revenir à l'appli ». Sans hôte (le site), rien ne change. Jamais window.top ni window.parent.
const deskHost = (() => {
  try {
    const h = window.MDLF_COACH_HOST;
    if (!h || typeof h !== 'object') return null;
    const s = h.session && typeof h.session === 'object' && typeof h.session.access_token === 'string' && typeof h.session.refresh_token === 'string'
      ? { access_token: h.session.access_token, refresh_token: h.session.refresh_token } : null;
    return { session: s, exit: typeof h.exit === 'function' ? () => h.exit() : null };
  } catch { return null; }
})();
const deskHosted = () => !!deskHost?.session;

// « Rester connecté sur cet ordinateur » : jamais embarquée dans l'app (la session appartient à l'hôte)
function deskKeep() {
  if (deskHosted()) return false;
  // Cochée par défaut (choix de Maxence du 26/11/2026) : seule une décoche explicite ('0') revient à la session d'onglet
  try { return window.localStorage.getItem(DESK_KEEP_KEY) !== '0'; } catch { return false; }
}
// Par défaut sessionStorage : fermer l'onglet ferme la session (un autre onglet se connecte de son côté) ;
// avec « Rester connecté », localStorage
function deskStore() { try { return deskKeep() ? window.localStorage : window.sessionStorage; } catch { return null; } }
function deskIdleLimit() { return deskKeep() ? DESK_KEEP_IDLE_MS : DESK_IDLE_MS; }
// Stockage donné à supabase-js : relit le choix à chaque lecture et écriture (session et vérificateur PKCE suivent)
const deskAuthStorage = Object.freeze({
  getItem: k => { try { return deskStore()?.getItem(k) ?? null; } catch { return null; } },
  setItem: (k, v) => { try { deskStore()?.setItem(k, v); } catch { /* stockage bloqué */ } },
  removeItem: k => { try { deskStore()?.removeItem(k); } catch { /* stockage bloqué */ } },
});
// Change le choix, et déplace aussitôt la session en cours (et les vérificateurs PKCE) vers le bon stockage : rien ne
// reste dans l'autre. Coché : le choix est écrit AVANT la copie (un onglet qui se charge entre les deux ne prend pas
// la session copiée pour un reste à effacer). Les autres onglets le voient (événement storage, main.js) et se
// rechargent. false si le navigateur bloque le stockage (le choix ne change pas).
function deskSetKeep(on) {
  if (deskHosted()) return false;
  try {
    const from = on ? window.sessionStorage : window.localStorage, to = on ? window.localStorage : window.sessionStorage;
    window.localStorage.setItem(DESK_KEEP_KEY, on ? '1' : '0');
    for (const k of deskOwnKeys(from)) { const v = from.getItem(k); if (v !== null) to.setItem(k, v); from.removeItem(k); }
    return true;
  } catch { return false; }
}
// Au chargement, l'autre stockage est vidé : sans « Rester connecté », une session laissée dans localStorage par une
// version d'avant (ou un choix retiré dans un autre onglet) ; avec, la session propre à cet onglet d'avant le choix
// (cochée dans un autre onglet : c'est la session gardée sur l'ordinateur qui sert). Sans session gardée sur
// l'ordinateur, celle de l'onglet y passe : onglet ouvert avant que la case soit cochée par défaut (26/11/2026), qui
// reste connecté au rechargement.
if (!deskHosted()) {
  try {
    const keep = deskKeep(), other = keep ? window.sessionStorage : window.localStorage;
    const adopt = keep && window.localStorage.getItem(DESK_AUTH_KEY) === null;
    for (const k of deskOwnKeys(other, { expired: false })) {
      const v = other.getItem(k);
      if (adopt && v !== null) window.localStorage.setItem(k, v);
      other.removeItem(k);
    }
  } catch { /* stockage bloqué */ }
}
function deskMarkExpired() { try { deskStore()?.setItem(DESK_EXPIRED_KEY, '1'); } catch { /* stockage bloqué */ } }
function deskTakeExpired() {
  try { const v = deskStore()?.getItem(DESK_EXPIRED_KEY); deskStore()?.removeItem(DESK_EXPIRED_KEY); return v === '1'; } catch { return false; }
}
function deskTouch(now = Date.now()) { try { deskStore()?.setItem(DESK_ACTIVE_KEY, String(now)); } catch { /* stockage bloqué */ } }
function deskIdleFor(now = Date.now()) {
  if (deskHosted()) return 0;   // embarquée : l'app hôte décide de la fin de session
  let t = NaN;
  try { t = Number(deskStore()?.getItem(DESK_ACTIVE_KEY)); } catch { /* stockage bloqué */ }
  return Number.isFinite(t) && t > 0 ? now - t : Infinity;
}

function deskClient() {
  if (sb) return sb;
  if (typeof supabase === 'undefined') return null;
  sb = supabase.createClient(DESK_CONFIG.url, DESK_CONFIG.publishableKey, {
    // flowType pkce : connexion avec Google par redirection (js/desk/google.js) ; le code de retour est échangé à la main
    auth: { storage: deskHosted() ? undefined : deskAuthStorage, storageKey: DESK_AUTH_KEY, persistSession: !deskHosted(), autoRefreshToken: !deskHosted(), detectSessionInUrl: false, flowType: 'pkce' },
  });
  return sb;
}

// Session reprise au chargement, sauf après 30 min sans geste, ou 90 jours sans ouverture avec « Rester connecté »
// (fermée ici, sur le serveur aussi)
async function deskResume(now = Date.now()) {
  const c = deskClient();
  if (!c) return { ok: false, kind: 'server' };
  try {
    // Session donnée par l'hôte (app iPhone) : ouverte telle quelle, sans écran de connexion
    if (deskHosted()) {
      const { data, error } = await c.auth.setSession(deskHost.session);
      if (error || !data?.session?.user) return { ok: false, kind: authErrorKind(error) || 'signed_out' };
      desk.user = data.session.user;
      return { ok: true, user: desk.user };
    }
    const { data } = await c.auth.getSession();
    const user = data?.session?.user || null;
    if (!user) return { ok: true, user: null };
    if (deskIdleFor(now) > deskIdleLimit()) { await deskSignOut(); return { ok: true, user: null, expired: true }; }
    desk.user = user;
    deskTouch(now);
    return { ok: true, user };
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}

// Code par e-mail : seulement pour un compte qui existe déjà (shouldCreateUser: false)
async function deskSendCode(email) {
  const c = deskClient();
  if (!c) return { ok: false, kind: 'server' };
  try {
    const { error } = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) return { ok: false, kind: authErrorKind(error) || 'server' };
    desk.email = email; desk.sentAt = Date.now();
    return { ok: true };
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}
async function deskVerifyCode(code) {
  const c = deskClient();
  if (!c || !desk.email) return { ok: false, kind: 'server' };
  try {
    const { data, error } = await c.auth.verifyOtp({ email: desk.email, token: code, type: 'email' });
    if (error) return { ok: false, kind: otpErrorKind(error, desk.sentAt) || 'server' };
    desk.user = data?.user || data?.session?.user || null;
    deskTouch();
    return desk.user ? { ok: true, user: desk.user } : { ok: false, kind: 'server' };
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}
// Déconnexion de cet ordinateur : session effacée ici (scope local : l'iPhone reste connecté)
// forgetKeep : « Se déconnecter » efface aussi le choix « Rester connecté » (une fin pour inactivité ou un compte
// inconnu le gardent : c'est le même ordinateur qui revient). Les deux stockages sont vidés, quel que soit le choix.
// Brouillons des éditeurs effacés avec « Se déconnecter de cet ordinateur » (forgetKeep) et sans « Rester connecté »
// (ordinateur partagé) ; avec « Rester connecté », une session simplement fermée (jeton refusé, 90 jours) les garde pour
// le même coach (un autre compte qui se connecte les efface : deskDraftMetas, js/desk/drafts.js).
// keepTab : jeton refusé sans « Rester connecté » (deskEndSession) : le brouillon du programme reste dans l'onglet
// (sessionStorage, comme les textes de deskStashTexts), repris après la reconnexion par le même coach seulement
async function deskSignOut({ forgetKeep = false, keepTab = false } = {}) {
  const wipe = forgetKeep || !deskKeep();
  try { await deskClient()?.auth.signOut({ scope: 'local' }); } catch { /* hors ligne : la session locale part quand même */ }
  for (const st of ['sessionStorage', 'localStorage']) {
    const keepProg = keepTab && !forgetKeep && st === 'sessionStorage';
    try { for (const k of deskOwnKeys(window[st], { expired: false, drafts: wipe, keepProg })) window[st].removeItem(k); } catch { /* rien */ }
  }
  if (forgetKeep) try { window.localStorage.removeItem(DESK_KEEP_KEY); } catch { /* rien */ }
  desk.user = null;
}
// Compte tout neuf après « Se connecter avec Google » ou Apple (identifiant inconnu de MDLF) : la fonction serveur
// coach-web-orphan l'efface s'il est vide et né de cette connexion (rien n'est envoyé : le serveur lit le jeton).
// 'deleted', 'kept' (compte gardé : il a des données ou une autre session) ou 'failed' (réseau, fonction absente, limite)
async function deskDiscardNewAccount() {
  const c = deskClient();
  if (!c) return 'failed';
  try {
    const { data, error } = await c.functions.invoke('coach-web-orphan', { body: {} });
    if (error) return 'failed';
    return data?.deleted === true ? 'deleted' : data?.deleted === false ? 'kept' : 'failed';
  } catch { return 'failed'; }
}

async function deskRpc(fn, args) {
  const c = deskClient();
  if (!c || !desk.user) return { ok: false, kind: 'signed_out' };
  try {
    const { data, error } = await c.rpc(fn, args);
    if (!error) return { ok: true, data };
    if (error.code === 'PGRST301' || /jwt/i.test(String(error.message || ''))) return { ok: false, kind: 'signed_out' };
    return { ok: false, kind: coachErrorKind(error) };
  } catch (e) { return { ok: false, kind: coachErrorKind(e) || 'server' }; }
}
const deskOpt = r => (r.ok ? r.data : null);   // donnée facultative : absente (serveur d'avant, erreur) = null

// Tableau de bord en un passage (8 lectures en parallèle) ; seul coach_state est obligatoire
async function deskLoadDashboard(now = Date.now()) {
  const me = desk.user?.id;
  const [state, progress, threads, plans, diet, code, tier, form, ckOv] = await Promise.all([
    deskRpc('coach_state'), deskRpc('coach_progress'), deskRpc('chat_threads'), deskRpc('coach_plans'), deskRpc('coach_diet_overview'),
    deskRpc('coach_my_code'), deskRpc('coach_tier_state'), deskRpc('coach_form', { coach: me }), deskRpc('coach_checkins_overview')]);
  if (!state.ok) return state;
  const st = cleanCoachState(state.data);
  const permanent = deskOpt(code);
  const invites = st.invites.filter(i => Number.isFinite(i.expires_at) && i.expires_at - now < 400 * 86_400_000);
  return { ok: true, data: {
    state: st, now,
    facts: progress.ok ? cleanCoachProgress(progress.data, now) : null,
    threads: threads.ok ? cleanChatThreads(threads.data) : null,
    plans: plans.ok ? cleanCoachPlans(plans.data) : null,
    dietOv: diet.ok ? cleanDietOverview(diet.data) : null,
    code: typeof permanent?.code === 'string' && COACH_CODE_RE.test(permanent.code) ? permanent.code : invites[0]?.code || null,
    codeExpires: typeof permanent?.code === 'string' ? null : invites[0]?.expires_at || null,
    tier: deskTier(deskOpt(tier)),
    form: cleanCoachForm(deskOpt(form)?.form),
    // Bilans configurables (migration 20261125010000_bilans_coach.sql) : null sur un serveur d'avant
    ckOv: ckOv.ok ? deskCkOverview(ckOv.data) : null, ckKind: ckOv.ok ? null : ckOv.kind,
  } };
}
// coach_tier_state() : { limit (null = illimité), students } ; null si illisible
function deskTier(raw) {
  // Verrou de l'abonnement éteint : pas d'« élèves offerts » à annoncer (la limite n'est qu'un plafond technique)
  if (!raw || raw.is_coach !== true || raw.paywall_on !== true) return null;
  const limit = Number.isInteger(raw.limit) && raw.limit >= 0 ? raw.limit : null;
  const students = Number.isInteger(raw.students) && raw.students >= 0 ? raw.students : 0;
  return { limit, students, free: limit === null ? null : Math.max(0, limit - students) };
}
async function deskNewInvite() {
  const r = await deskRpc('coach_create_invite');
  return r.ok && typeof r.data === 'string' && COACH_CODE_RE.test(r.data) ? { ok: true, code: r.data } : r.ok ? { ok: false, kind: 'server' } : r;
}

// Fiche « Semaines » d'un élève : un appel (coach_student_weeks, migration 20261124010000_semaines_coach.sql) ;
// serveur d'avant : les lectures existantes en parallèle, séances page par page jusqu'au début de la fenêtre.
// health (pas, sommeil, cardio, vague 3) : cleanCoachHealth, ou null si le serveur n'a pas coach_student_health.
async function deskLoadWeeks(student, weeks = DESK_WEEKS_MAX, now = Date.now()) {
  const from = deskDayStart(deskWeekStart(now), -7 * (weeks - 1));
  const one = await deskRpc('coach_student_weeks', { student, weeks });
  if (one.ok && one.data && typeof one.data === 'object' && Array.isArray(one.data.sessions)) {
    const d = one.data;
    return { ok: true, data: { via: 'weeks', from,
      sessions: d.sessions.map(cleanCoachSessionRow).filter(Boolean).filter(r => r.doneAt >= from),
      weights: cleanCoachWeights(d.weights), measures: cleanCoachMeasures(d.measures),
      diet: d.diet && typeof d.diet === 'object' ? cleanCoachDiet(d.diet) : null,
      // Pas, sommeil, cardio (migration 20261127050000_sante_coach.sql) : null sur un serveur d'avant
      health: d.health && typeof d.health === 'object' ? cleanCoachHealth(d.health) : null } };
  }
  if (!one.ok && one.kind !== 'missing') return one;
  const [w, m, dt, hl, rows] = await Promise.all([deskRpc('coach_student_weights', { student }), deskRpc('coach_student_measures', { student }),
    deskRpc('coach_student_diet', { student }), deskRpc('coach_student_health', { student }), deskLoadSessionsSince(student, from)]);
  if (!w.ok && w.kind !== 'missing') return w;
  if (!rows.ok) return rows;
  return { ok: true, data: { via: 'pages', from, sessions: rows.data,
    weights: cleanCoachWeights(deskOpt(w)), measures: cleanCoachMeasures(deskOpt(m)), diet: dt.ok ? cleanCoachDiet(dt.data) : null,
    health: hl.ok && hl.data && typeof hl.data === 'object' ? cleanCoachHealth(hl.data) : null } };
}
async function deskLoadSessionsSince(student, from) {
  const out = [];
  let cursor = {};
  for (let page = 0; page < DESK_SESSIONS_PAGES; page++) {
    const r = await deskRpc('coach_student_sessions', { student, ...cursor });
    if (!r.ok) return r;
    const list = (Array.isArray(r.data) ? r.data : []).map(cleanCoachSessionRow).filter(Boolean);
    out.push(...list.filter(x => x.doneAt >= from));
    const last = list[list.length - 1];
    if (list.length < COACH_PAGE || !last || last.doneAt < from) break;
    cursor = { before_at: last.doneAt, before_id: last.id };
  }
  return { ok: true, data: out };
}

// ── Bilans configurables (docs/BILANS.md) ───────────────────
// Chaque lecture rend { ok, data } ou { ok: false, kind } ; kind 'missing' : serveur sans la migration des bilans.

// Modèles, plannings et groupes du coach (coach_checkin_setup), nettoyés par les fonctions de js/data/checkins.js
async function deskLoadSetup() {
  const r = await deskRpc('coach_checkin_setup');
  if (!r.ok) return r;
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const arr = v => (Array.isArray(v) ? v : []);
  return { ok: true, data: { templates: arr(d.templates).map(cleanCheckinTemplate).filter(Boolean),
    schedules: arr(d.schedules).map(cleanCheckinSchedule).filter(Boolean), groups: arr(d.groups).map(cleanCheckinGroup).filter(Boolean) } };
}
// Bilans d'un élève, du plus récent (26 au plus)
async function deskLoadStudentCheckins(student) {
  const r = await deskRpc('coach_student_checkins', { student, lim: 26 });
  if (!r.ok) return r;
  return { ok: true, data: (Array.isArray(r.data) ? r.data : []).map(cleanCheckinRequest).filter(Boolean) };
}
// Enregistre un modèle et ses plannings (plan de deskCkSavePlan) ; rend le modèle enregistré.
// S'arrête au premier refus : ce qui est déjà passé reste enregistré, l'écran relit le serveur.
// Modèle changé ailleurs depuis son ouverture (plan.template.expectAt) : { ok: false, kind: 'stale' }, rien n'est écrit.
async function deskSaveTemplate(plan, timezone) {
  const base = { id: plan.template.id, name: plan.template.name, items: plan.template.items };
  const expect = Number.isFinite(plan.template.expectAt) ? new Date(plan.template.expectAt).toISOString() : null;
  let t = await deskRpc('coach_template_save', expect ? { ...base, expect_at: expect } : base);
  // Serveur sans 20261206020000_bilan_modele_version.sql : enregistrement sans contrôle, comme avant
  if (!t.ok && t.kind === 'missing' && expect) t = await deskRpc('coach_template_save', base);
  if (!t.ok) return t;
  const tpl = cleanCheckinTemplate(t.data);
  if (!tpl) return { ok: false, kind: 'server' };
  for (const s of plan.schedules) {
    const r = await deskRpc('coach_schedule_save', { template: tpl.id, student: s.student, grp: s.grp, freq: s.freq, weekday: s.weekday, monthday: s.monthday,
      send_hour: s.send_hour, timezone, remind_after_h: s.remind_after_h, due_after_h: s.due_after_h, paused: false });
    if (!r.ok) return { ...r, template: tpl };
  }
  for (const id of plan.deletes) {
    const r = await deskRpc('coach_schedule_delete', { id });
    if (!r.ok) return { ...r, template: tpl };
  }
  return { ok: true, data: tpl };
}
// Fuseau de l'ordinateur (heure d'envoi locale du coach), Europe/Paris s'il est illisible
function deskTimezone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'; } catch { return 'Europe/Paris'; } }

// ── Vague 4 : Messages, Programme, Nutrition (docs/COACH_WEB.md) ──

// Séances d'un élève avec le commentaire du coach (coach_student_sessions, première page de 30) : commentaires de
// séance dans le fil des messages (coach_student_weeks ne rend pas le commentaire)
async function deskLoadSessionsPage(student) {
  const r = await deskRpc('coach_student_sessions', { student });
  if (!r.ok) return r;
  return { ok: true, data: (Array.isArray(r.data) ? r.data : []).map(cleanCoachSessionRow).filter(Boolean) };
}
// Ce que j'ai envoyé à cet élève (coach_student_programmes, migration 20261126010000_programmes_envoyes_coach.sql) :
// { programmes: [{ id, data, sentAt, seen }], diets: [{ id, data, sentAt, seen }] }, du plus récent. Chaque envoi passe
// par le nettoyage de l'app de l'élève (cleanSentProgramme, cleanSentDiet) : l'éditeur part de ce qu'il a reçu.
// kind 'missing' : serveur sans la migration (l'écran lit alors la version gardée sur mon compte, deskLoadDoc).
async function deskLoadSentProgs(student) {
  const r = await deskRpc('coach_student_programmes', { student });
  if (!r.ok) return r;
  const rows = (Array.isArray(r.data) ? r.data : []).filter(x => x && typeof x.id === 'string' && COACH_PROG_ID_RE.test(x.id));
  const meta = x => ({ id: x.id, sentAt: coachTime(x.sent_at) ?? 0, seen: x.seen === true });
  const programmes = rows.filter(x => !isDietSentId(x.id)).map(x => ({ ...meta(x), data: cleanSentProgramme(x.data), cut: deskPgCutOf(x.data) })).filter(x => x.data);
  const diets = rows.filter(x => isDietSentId(x.id)).map(x => ({ ...meta(x), data: cleanSentDiet(x.data) })).filter(x => x.data);
  const by = (a, b) => b.sentAt - a.sentAt;
  return { ok: true, data: { programmes: programmes.sort(by), diets: diets.sort(by) } };
}
// Mon compte (profiles.doc, lecture de mon propre profil seulement, comme la synchro de l'app) : mes programmes et
// mes plans diète, pour en envoyer un. Les programmes n'y sont jamais écrits d'ici (l'iPhone reste le seul à les
// modifier) ; les plans diète et Mes aliments, seulement par deskWriteDiet (éditeur des plans diète).
// → { ok: true, data: doc | null } ; doc nettoyé au strict nécessaire (deskDocClean, js/desk/prog-model.js)
async function deskLoadDoc() {
  const c = deskClient();
  if (!c || !desk.user) return { ok: false, kind: 'signed_out' };
  try {
    const { data, error } = await c.from('profiles').select('doc').eq('user_id', desk.user.id).maybeSingle();
    if (error) return { ok: false, kind: coachErrorKind(error) };
    return { ok: true, data: deskDocClean(data?.doc) };
  } catch (e) { return { ok: false, kind: coachErrorKind(e) || 'server' }; }
}
// Envoi d'un programme ou d'un plan diète (coach_send_programme, comme l'app) : refus de la limite des 24 h → send_rate
async function deskSendProg(student, progId, payload) {
  return coachSendRate(await deskRpc('coach_send_programme', { student, prog_id: progId, data: payload }));
}

// ── Plans diète (docs/COACH_WEB.md, « Plans diète ») ──

// Partie diète de mon compte (accord, plans, aliments perso) : → { ok, data: deskDtAcc(doc) } ; sans profil : tout vide
async function deskLoadDietAcc() {
  const c = deskClient();
  if (!c || !desk.user) return { ok: false, kind: 'signed_out' };
  try {
    const { data, error } = await c.from('profiles').select('doc').eq('user_id', desk.user.id).maybeSingle();
    if (error) return { ok: false, kind: coachErrorKind(error) };
    return { ok: true, data: { ...deskDtAcc(data?.doc), synced: !!data } };
  } catch (e) { return { ok: false, kind: coachErrorKind(e) || 'server' }; }
}
// Écrit une opération de l'éditeur (deskDtOpSave, deskDtOpKeepFood… de js/desk/diet-edit-model.js) sur mon compte :
// document relu, opération rejouée dessus (seules les clés de la diète changent), puis mise à jour CONDITIONNÉE par
// updated_at (posé par le serveur à chaque écriture) : si l'iPhone a écrit entre-temps, rien n'est écrasé, on relit et
// on rejoue (3 essais). Aucune fonction serveur nouvelle : la RLS de profiles laisse chacun écrire sa propre ligne.
// → { ok, result, acc } ou { ok: false, kind } (no_consent, no_doc, conflict, plans_full, foods_full, doc_too_big…)
async function deskWriteDiet(op) {
  const c = deskClient();
  if (!c || !desk.user) return { ok: false, kind: 'signed_out' };
  try {
    for (let i = 0; i < 3; i++) {
      const { data: row, error } = await c.from('profiles').select('doc,updated_at').eq('user_id', desk.user.id).maybeSingle();
      if (error) return { ok: false, kind: coachErrorKind(error) };
      if (!row) return { ok: false, kind: 'no_doc' };
      const r = deskDtApply(row.doc, op);
      if (!r.ok) return r;
      const { data: up, error: e2 } = await c.from('profiles').update({ doc: r.doc }).eq('user_id', desk.user.id).eq('updated_at', row.updated_at).select('updated_at');
      if (e2) return { ok: false, kind: coachErrorKind(e2) };
      if (Array.isArray(up) && up.length === 1) return { ok: true, result: r.result, acc: { ...deskDtAcc(r.doc), synced: true } };
    }
    return { ok: false, kind: 'conflict' };
  } catch (e) { return { ok: false, kind: coachErrorKind(e) || 'server' }; }
}
