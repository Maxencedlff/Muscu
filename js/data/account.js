// ═══════════════════════════════════════════════════════════
//  Compte MDLF (facultatif) : connexion (Apple, Google, code par e-mail), session persistante,
//  profil (pseudo et avatar), moyens de connexion reliés, synchronisation
//
//  - Serveur : Supabase (projet mdlf-training, région UE). Clé publique « publishable » seulement :
//    la sécurité vient des règles RLS du serveur (supabase/migrations) ; chacun ne lit et n'écrit
//    que ses propres lignes.
//  - Session : gardée dans le Trousseau (Native.account.storage), rafraîchie toute seule. Le jeton de
//    rafraîchissement n'expire pas : on reste connecté jusqu'à « Se déconnecter » ou la suppression du
//    compte. Une erreur réseau ne déconnecte jamais (hors ligne, la session stockée suffit).
//  - Synchronisation (logique pure dans js/data/sync.js) : à la connexion, au retour dans l'app, et
//    quelques secondes après chaque enregistrement. Hors ligne, rien ne se perd : l'envoi attend.
//  - État de synchro (mdlf_sync_<id>) valable seulement pour le dernier compte connecté sur
//    l'appareil (SYNC_OWNER_KEY, posé dès la connexion) : se reconnecter au même compte reprend où on en était ; changer de
//    compte repart de zéro (le compte fait foi, rien n'est supprimé). Effacer les données de l'appareil, importer une sauvegarde ou la
//    réinitialisation de secours détachent l'appareil (accountForgetDevice, accountResetSyncState) :
//    jamais de suppression envoyée au compte pour une action locale.
//  - Connexion : trois moyens, un seul parcours (finishSignIn) : choix de fusion si l'appareil contient
//    les séances d'un autre compte, profil, première synchro. Apple et Google donnent un jeton
//    d'identité (signInWithIdToken, nonce brut ici, haché côté natif) ; l'e-mail un code à 6 chiffres
//    (signInWithOtp puis verifyOtp). Logique pure (erreurs, pseudo, identités) : js/data/account-auth.js.
//  - Profil public (user_profiles : pseudo, avatar emoji) séparé de profiles.doc (privé, synchronisé) ;
//    gardé en cache sur l'appareil (PROFILE_CACHE_KEY) pour l'afficher hors ligne, avec le moyen de la
//    dernière connexion : un iPhone restauré (stockage revenu, session du Trousseau perdue) dit avec
//    quoi se reconnecter (accountReconnectInfo). Déconnexion voulue : SIGNED_OUT_KEY, pas de rappel.
//    Moyen et pseudo aussi gardés dans les données (data.lastAccount, jamais envoyés) : un iPhone
//    restauré seulement depuis la copie iCloud de l'app le sait aussi.
//  - Session finie hors de l'app (compte supprimé, jeton refusé, accès Apple révoqué) : SIGNED_OUT reçu
//    sans déconnexion locale (localSignOut). L'état de synchro est GARDÉ : se reconnecter au même compte
//    reprend où on en était (corrections et suppressions faites ici partent, rien n'est écrasé) ; un
//    compte supprimé ne revient jamais (nouvel identifiant : son état n'est plus relu). Un autre compte
//    qui se connecte voit les séances comptées « nulle part ailleurs » ; la carte le dit (SESSION_ENDED_KEY).
//  - Compte créé par erreur (autre moyen de connexion qu'avant, choix « Annuler ») : supprimé tant
//    qu'il ne contient rien d'autre que ce que l'appareil a déjà (discardNewAccount).
//  - Couche données : aucun affichage ici. L'écran (js/features/account-ui.js) s'abonne par
//    onAccountChange et reçoit les résultats des actions.
//  - Sans compte, l'app marche comme avant ; dans le navigateur ou une coquille iOS sans le module,
//    la rubrique Compte n'apparaît pas.
// ═══════════════════════════════════════════════════════════
'use strict';

const ACCOUNT_CONFIG = {
  url: 'https://yopptmdjtnezmccdvaxf.supabase.co',
  publishableKey: 'sb_publishable_9L0-y5dhw7V8LVm5PuxG5g_Hd7ExHkS',   // clé publique (rien de secret dans l'app) gitleaks:allow
};
const SYNC_META_PREFIX = 'mdlf_sync_';      // + identifiant du compte : curseur et empreintes (localStorage)
const SYNC_OWNER_KEY   = 'mdlf_sync_owner'; // dernier compte connecté sur cet appareil (posé à la connexion)
const AUTH_STORAGE_KEY = 'mdlf-auth';
const PROFILE_CACHE_KEY = 'mdlf_profile';  // { userId, method, email?, username, avatar, changedAt, stored } du dernier compte
const APPLE_CODE_TTL_MS = 5 * 60_000;      // durée de validité d'un code d'autorisation Apple
const SYNC_DEBOUNCE_MS = 4000;
const SYNC_BATCH = 200;

let sb = null;   // client supabase unique (deux clients se voleraient le jeton de rafraîchissement)
// error : null | 'offline' (pas de réseau) | 'unreachable' (réseau présent, serveur muet : Wi-Fi de salle, portail captif) | 'conflict' (profil écrit ailleurs pendant 3 essais) | 'server' (refus du serveur ou stockage plein)
// profile : { username, avatar, changedAt, stored } | null (pas encore de profil) ; google : connexion
// Google proposée (module natif présent et client Google configuré dans Info.plist)
// locked : séances que le compte refuse tant que l'abonnement manque (verrou allumé) ; ce n'est pas
// une erreur de synchro, elles restent sur l'iPhone
// retryAt : heure du prochain essai automatique après un échec (null : aucun prévu) ; netBack : réseau revenu (événement
// online) depuis la dernière synchro réussie, pour dire « Réseau revenu » plutôt que « Serveur injoignable »
const account = { user: null, syncing: false, lastSync: null, error: null, ready: false, profile: null, google: false, locked: 0,
  retryAt: null, netBack: false };
let syncTimer = null;
let applyingRemote = false;   // fusion en cours : son propre enregistrement ne relance pas de synchro
let syncHeld = false;         // connexion en cours (choix du compte pas encore fait) : aucune synchro
let syncHoldUntil = 0;        // import : pas de synchro pendant le délai « Annuler » (accountHoldSync)
let syncGeneration = 0;       // +1 à chaque oubli de l'état : une synchro commencée avant n'écrit plus rien
let signInAppleCode = null;   // { code, at } de la dernière connexion Apple : preuve pour supprimer un compte créé par erreur
let localSignOut = false;     // déconnexion demandée par l'app : le SIGNED_OUT qui suit n'est pas une session finie ailleurs
let syncSent = 0;             // séances réellement envoyées par la dernière synchro (toast de connexion)
let previousLogin = null;     // compte de l'appareil avant la connexion en cours, rendu par « Annuler ce compte »
const accountListeners = [];

// kind : 'state' (connexion, synchro) ou 'merged' (données reçues du compte : l'écran est à redessiner)
function onAccountChange(fn) { accountListeners.push(fn); }
function notifyAccount(kind = 'state') { for (const fn of accountListeners) { try { fn(kind); } catch { /* écran absent */ } } }

// Promesse tenue quand les données de l'appareil sont celles du compte : sans compte (ou compte
// indisponible), dès que l'état est connu ; connecté, après la première synchro réussie de ce lancement
// (hors ligne : à la suivante), ou à la déconnexion. Ne bloque rien (questions du premier lancement).
function accountDataSettled() {
  return !accountAvailable() || (account.ready && (!account.user || account.lastSync != null));
}
function whenAccountSettled() {
  if (accountDataSettled()) return Promise.resolve();
  return new Promise(resolve => {
    let done = false;
    onAccountChange(() => { if (!done && accountDataSettled()) { done = true; resolve(); } });
  });
}

// Connexion avec Apple possible sur cet appareil (iPhone ; jamais sur Android, PT.signInProviders). Un compte relié
// à Apple ouvert sur Android (créé sur iPhone) se confirme alors par un autre moyen relié (Google, code e-mail) :
// le serveur accepte une connexion récente à la place du code Apple (delete-account, deleteDecision).
function appleSignInHere() { return PT.signInProviders.includes('apple'); }

function accountAvailable() {
  return Native.account.available && typeof supabase !== 'undefined' && !!ACCOUNT_CONFIG.publishableKey;
}

function syncOwner() { try { return localStorage.getItem(SYNC_OWNER_KEY); } catch { return null; } }
function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function lsSet(key, value) { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* stockage indisponible */ } }

function loadSyncMeta(userId) {
  if (syncOwner() !== userId) return emptySyncMeta(userId);   // état d'un autre compte : jamais réutilisé
  try {
    const m = JSON.parse(localStorage.getItem(SYNC_META_PREFIX + userId));
    if (m && m.userId === userId && m.pushed && typeof m.pushed === 'object') return m;
  } catch { /* état illisible : synchro complète, le compte fait foi */ }
  return emptySyncMeta(userId);
}
// Écriture de l'état de synchro. Échec (stockage plein, refusé) : jamais avalé. La base commune des programmes
// (meta.progBase, js/data/sync.js) n'est plus sûre : retirée de l'état en mémoire et de celui déjà écrit (la prochaine
// synchro reprend la règle d'avant, programme entier, sans rien ressusciter), et l'erreur remonte (js/data/error-report.js).
// true si l'état (au moins sans sa base) est écrit ; false sinon : la synchro s'arrête (syncNow, keepMeta)
function saveSyncMeta(m) {
  const key = SYNC_META_PREFIX + m.userId;
  try { localStorage.setItem(key, JSON.stringify(m)); return true; } catch (e) {
    m.progBase = null;
    if (typeof errReportCapture === 'function') errReportCapture(new Error(`saveSyncMeta: ${e?.name || 'Error'}`), 'error');
    try { localStorage.setItem(key, JSON.stringify(m)); return true; } catch { /* encore trop lourd : base retirée de l'état écrit */ }
    try {
      const old = JSON.parse(localStorage.getItem(key));
      if (old && typeof old === 'object' && old.progBase != null) { old.progBase = null; localStorage.setItem(key, JSON.stringify(old)); }
    } catch { /* illisible (loadSyncMeta repart du compte) ou stockage inaccessible : l'état écrit reste cohérent avec lui-même */ }
    return false;
  }
}
// Copie des états de synchro (import d'une sauvegarde puis « Annuler ») : { clé: valeur brute }, puis remise
function syncMetaSnapshot() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(SYNC_META_PREFIX) && k !== SYNC_OWNER_KEY) out[k] = localStorage.getItem(k);
    }
  } catch { /* rien */ }
  return out;
}
function syncMetaRestore(snap) {
  syncGeneration++;   // une synchro commencée sur l'état oublié n'écrit plus rien
  try { for (const [k, v] of Object.entries(snap || {})) if (k.startsWith(SYNC_META_PREFIX) && typeof v === 'string') localStorage.setItem(k, v); } catch { /* rien */ }
}
// Oublie les états de synchro de cet appareil (la prochaine synchro repart du compte) ; le
// dernier compte connu (SYNC_OWNER_KEY) n'est pas un état de synchro et reste
function clearSyncMetas() {
  syncGeneration++;
  clearPaywallLock();
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    for (const k of keys) if (k?.startsWith(SYNC_META_PREFIX) && k !== SYNC_OWNER_KEY) localStorage.removeItem(k);
  } catch { /* rien */ }
}

// Identifiant Apple du compte (claim sub), pour vérifier au lancement qu'il n'a pas été révoqué
function appleUserOf(user) {
  const id = identityOf(user, 'apple');
  return id?.identity_data?.sub || id?.id || null;
}

// Nonce aléatoire (32 octets en hexadécimal) : lie le jeton d'Apple ou de Google à cette demande de connexion
function randomNonce() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

// Séances de cet appareil pas encore sur le compte userId (selon le dernier état de synchro connu ;
// sans état, toutes) : sert à ne jamais promettre « elles restent sur ton compte » à tort. Session de
// ce compte finie hors de l'app (SESSION_ENDED_KEY) : il a peut-être été supprimé, toutes comptent
// (son état est gardé pour une reconnexion, mais ne prouve plus rien pour un autre compte).
function accountPendingCount(userId) {
  const all = (data.history || []).length;
  if (!userId || (userId === syncOwner() && lsGet(SESSION_ENDED_KEY) === '1')) return all;
  return planSessionPush(data.history || [], loadSyncMeta(userId)).upserts.length;
}

// Session stockée, même expirée (lancement hors ligne : on reste « connecté », la synchro attend)
async function storedSessionUser() {
  try { return JSON.parse(await Native.account.storage.getItem(AUTH_STORAGE_KEY))?.user || null; }
  catch { return null; }
}

// Démarrage : session reprise du Trousseau, identifiant Apple vérifié, première synchro
async function accountInit() {
  if (!accountAvailable() || sb) return;
  try {
    sb = supabase.createClient(ACCOUNT_CONFIG.url, ACCOUNT_CONFIG.publishableKey, {
      auth: { storage: Native.account.storage, storageKey: AUTH_STORAGE_KEY, persistSession: true,
              autoRefreshToken: true, detectSessionInUrl: false },
    });
    sb.auth.onAuthStateChange(onAuthEvent);
    document.addEventListener('visibilitychange', onAccountVisibility);
    // Réseau revenu sans retour dans l'app (Wi-Fi retrouvé en salle) : ce qui attendait part
    window.addEventListener('online', () => { account.netBack = true; syncRetryStep = 0; scheduleSync(0); });
    const [{ data: { session } }, google] = await Promise.all([sb.auth.getSession(), Native.account.googleAvailable()]);
    account.google = google;
    account.user = session?.user || await storedSessionUser();
    account.profile = cachedProfile(account.user?.id);
  } finally {
    account.ready = true;
    notifyAccount();
  }
  if (!account.user) return;
  // Connexion avec Apple retirée par l'utilisateur (Réglages › Apple ID) : déconnexion locale.
  // Seulement pour un compte relié à Apple (e-mail ou Google seuls : rien à demander à Apple)
  const appleUser = appleUserOf(account.user);
  if (appleUser && (await Native.account.credentialState(appleUser)) === 'revoked') {
    markSessionEnded();
    await accountSignOut({ voluntary: false });
    return;
  }
  accountLoadProfile();
  syncNow();
}

// Événements de session de supabase-js
function onAuthEvent(event, session) {
  if (event === 'SIGNED_OUT') {
    account.user = null; account.lastSync = null; account.error = null;
    clearSyncRetry();
    // Pas demandé par l'app : compte supprimé ou session révoquée ailleurs
    if (!localSignOut) markSessionEnded();
  }
  // Choix de fusion en cours (syncHeld) : l'écran derrière ne montre pas encore le nouveau compte,
  // finishSignIn le pose une fois le choix fait
  else if (session?.user && !syncHeld) account.user = session.user;
  // Réseau revenu (jeton rafraîchi) : ce qui attendait part
  if (event === 'TOKEN_REFRESHED') scheduleSync(0);
  notifyAccount();
}

// Rafraîchissement automatique seulement au premier plan (recommandation supabase-js pour une app) ;
// retour dans l'app : synchro
function onAccountVisibility() {
  if (document.visibilityState === 'visible') { sb.auth.startAutoRefresh(); syncRetryStep = 0; if (account.user) syncNow(); }
  else { sb.auth.stopAutoRefresh(); clearSyncRetry(); notifyAccount(); }   // en arrière-plan : plus aucun essai
}

// Session finie hors de l'app : une synchro en cours s'arrête (génération), mais l'état de synchro
// reste. Effacé, il ferait perdre des données à la reconnexion au même compte (jeton refusé, accès
// Apple révoqué : le compte existe encore) : sans empreinte, la version du compte écraserait une
// séance corrigée ici et une séance supprimée ici reviendrait (applyRemoteSessions). Compte supprimé :
// la reconnexion crée un autre identifiant, l'ancien état n'est jamais relu (loadSyncMeta) et
// clearSyncMetas l'efface au changement de compte. Les séances de l'iPhone sont comptées « nulle part
// ailleurs » pour un autre compte (accountPendingCount) ; la carte de reconnexion le dit. L'appareil
// reste rattaché au compte (SYNC_OWNER_KEY) : un autre compte qui se connecte voit le choix de fusion.
function markSessionEnded() {
  syncGeneration++;
  lsSet(SESSION_ENDED_KEY, '1');
}

// Dernier compte connecté, gardé aussi dans les données (copie iCloud de l'app) ; enregistré
// seulement s'il change
function rememberLastAccount(next) {
  const clean = next ? cleanLastAccount(next) : null;
  if (JSON.stringify(clean) === JSON.stringify(data.lastAccount ?? null)) return;
  if (clean) data.lastAccount = clean; else delete data.lastAccount;
  save(true);
}

// Compte d'avant retenu dans les données (data.lastAccount) s'il n'est pas celui qui se connecte :
// { method, username }, sinon null. Même compte : même moyen, et même pseudo (relu sur le serveur) ;
// sans pseudo connu, un compte tout juste créé n'est jamais l'ancien (sameLastAccount).
async function otherLastAccount(user, method) {
  const last = cleanLastAccount(data.lastAccount);
  if (!last) return null;
  let username;   // undefined : illisible (hors ligne), null : pas de pseudo
  if (last.method === method) {
    try {
      const { data: row, error } = await sb.from('user_profiles').select('username').maybeSingle();
      if (!error) username = row?.username || null;
    } catch { /* hors ligne : le moyen et l'âge du compte décident */ }
  }
  return sameLastAccount(last, { method, username, justCreated: accountJustCreated(user) }) ? null : { method: last.method, username: last.username };
}

// ── Connexion : un parcours commun aux trois moyens ─────────

// authenticate() : demande au moyen choisi puis à Supabase. Renvoie { cancel: true } (fenêtre fermée),
// { provider: true } (échec du module natif), { kind } (refus déjà traduit) ou le résultat de
// supabase-js ({ data: { user }, error }).
// askMerge(n, pending, previous) : appelé si cet appareil contient n séances d'un AUTRE compte (dont
// pending jamais sauvegardées sur cet autre compte) ; renvoie 'add' (les ajouter à ce compte), 'replace'
// (l'écran a déjà vidé l'appareil : ne garder que celles du compte) ou null (annuler : déconnexion).
// previous : { method, username } du compte d'avant connu seulement par les données (copie iCloud de
// l'app, sans état de synchro) : pending est alors inconnu (null), la feuille reste neutre.
// method : moyen utilisé ('apple', 'google', 'email'), retenu pour une reconnexion plus tard.
// Renvoie { ok, reason?: 'cancel' | 'provider' | 'auth' | 'server' | 'sync', kind?, sent, received,
// isNew, hadAccount (indice d'un compte d'avant sur cet iPhone), error (account.error si la synchro a
// échoué), newDevice (aucune séance ici avant), discarded }.
async function finishSignIn(authenticate, askMerge, method) {
  if (!sb) return { ok: false, reason: 'server' };
  // Compte de l'appareil avant cette connexion : rendu tel quel si le compte créé est annulé
  // (avec son état de synchro, effacé si un autre compte prend l'appareil : choice dit lequel)
  const owner = syncOwner();
  previousLogin = { owner, cache: lsGet(PROFILE_CACHE_KEY), signedOut: lsGet(SIGNED_OUT_KEY),
    ended: lsGet(SESSION_ENDED_KEY), lastAccount: data.lastAccount ? { ...data.lastAccount } : null,
    syncMeta: owner ? lsGet(SYNC_META_PREFIX + owner) : null, choice: null };
  // Aucune synchro tant que l'utilisateur n'a pas choisi (sinon les séances d'un autre compte partiraient)
  syncHeld = true;
  let user;
  try {
    let res;
    try { res = await authenticate(); }
    catch (e) { return { ok: false, reason: 'auth', kind: authErrorKind(e) || 'server' }; }
    if (res?.cancel) return { ok: false, reason: 'cancel' };
    if (res?.provider) return { ok: false, reason: 'provider' };
    if (res?.kind || res?.error || !res?.data?.user) return { ok: false, reason: 'auth', kind: res?.kind || authErrorKind(res?.error) || 'server' };
    user = res.data.user;
    // Compte d'avant connu seulement par la copie iCloud de l'app (ni rattachement, ni état de
    // synchro) : ses séances ne passent pas en silence à un autre compte
    const previous = !owner ? await otherLastAccount(user, method) : null;
    if ((owner && owner !== user.id) || previous) {
      const n = (data.history || []).length;
      const choice = n ? await askMerge(n, previous ? null : accountPendingCount(owner), previous) : 'add';
      previousLogin.choice = choice;
      if (!choice) {
        // Annuler : un compte qui vient d'être créé par cette connexion ne doit pas rester vide sur le
        // serveur ; l'appareil reste rattaché à l'ancien compte (sa carte de reconnexion aussi)
        const discarded = (await discardNewAccount(user)) === 'deleted';
        await accountSignOut({ voluntary: false });
        return { ok: false, reason: 'cancel', discarded };
      }
      clearSyncMetas();   // l'ancien compte ne laisse rien derrière lui (rendu par « Annuler ce compte » après « add »)
    }
    // Appareil rattaché à ce compte dès la connexion, avant la première synchro : si elle échoue (hors
    // ligne), un autre compte qui se connecte ensuite verra quand même le choix de fusion. Sans changement
    // de compte, l'état de synchro déjà enregistré pour ce compte est repris (planSessionPush compare
    // les empreintes : rien n'est renvoyé à tort).
    try { localStorage.setItem(SYNC_OWNER_KEY, user.id); localStorage.removeItem(SIGNED_OUT_KEY); localStorage.removeItem(SESSION_ENDED_KEY); } catch { /* reposé à la fin de la synchro */ }
    account.user = user;
    account.profile = cachedProfile(user.id);
    writeLoginCache(user.id, method);
  } finally { syncHeld = false; }
  const profile = await accountLoadProfile();
  const isNew = isNewAccount(user, profile);
  const before = (data.history || []).length;
  const ok = await syncNow();
  // Un compte d'avant sur cet iPhone : rattaché, mémorisé (stockage web ou copie iCloud), ou un moyen
  // de connexion déjà vu ici. Sinon, un compte tout neuf n'a rien de suspect.
  const prev = previousLogin;
  const hadAccount = !!(prev && ((prev.owner && prev.owner !== user.id) || prev.cache || prev.lastAccount));
  // Séances réellement envoyées (pas celles que le compte avait déjà, reconnues à la réception)
  return { ok, reason: ok ? undefined : 'sync', sent: ok ? syncSent : 0, received: Math.max(0, (data.history || []).length - before),
    isNew, hadAccount, error: ok ? null : account.error, newDevice: before === 0 };
}

// Jeton d'identité Apple ou Google : { token, nonce, extra } ; { cancel } ou { provider } sinon
async function providerToken(provider) {
  const nonce = randomNonce();
  // Hors ligne : la fenêtre d'Apple ou de Google échouerait de toute façon, avec un message moins clair
  if (navigator.onLine === false) return { kind: 'offline' };
  try {
    if (provider === 'apple') {
      const apple = await Native.account.signIn(nonce);
      return apple ? { token: apple.identityToken, nonce, code: apple.authorizationCode } : { cancel: true };
    }
    const google = await Native.account.signInGoogle(nonce);
    return google ? { token: google.idToken, nonce } : { cancel: true };
  } catch (e) { return e?.code === 'NO_ACCOUNT' ? { kind: 'no_google_account' } : { provider: true }; }
}

// Connexion avec Apple (sans nom ni e-mail demandés) ou avec Google
function accountSignInWith(provider, askMerge) {
  return finishSignIn(async () => {
    const t = await providerToken(provider);
    if (!t.token) return t;
    if (t.code) signInAppleCode = { code: t.code, at: Date.now() };
    return sb.auth.signInWithIdToken({ provider, token: t.token, nonce: t.nonce });
  }, askMerge, provider);
}

// Code de connexion envoyé par e-mail (valable 10 min). create : false pour ne jamais créer de
// compte (nouvelle connexion avant la suppression). Renvoie { ok, sentAt } ou { ok: false, kind }.
async function accountSendEmailCode(email, { create = true } = {}) {
  if (!sb) return { ok: false, kind: 'server' };
  try {
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: create } });
    return error ? { ok: false, kind: authErrorKind(error) } : { ok: true, sentAt: Date.now() };
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}

// Code reçu par e-mail, puis le parcours commun. sentAt : heure d'envoi (code faux ou expiré)
function accountVerifyEmailCode(email, code, sentAt, askMerge) {
  return finishSignIn(async () => {
    const res = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
    if (!res.error) return res;
    const kind = otpErrorKind(res.error, sentAt);
    return (await reviewSignIn(email, code, kind)) || { kind };
  }, askMerge, 'email');
}

// Compte de démo de l'examen d'Apple (docs/REVUE_APPLE.md, section 3) : code fixe, valable pour cette seule adresse,
// vérifié par la fonction review-signin (limite, révocation, journal, interrupteur du serveur). Seulement pour une adresse
// @mdlf.app dont le code vient d'être refusé : l'adresse d'un vrai utilisateur n'est jamais envoyée. null sinon.
async function reviewSignIn(email, code, kind) {
  if ((kind !== 'invalid' && kind !== 'expired') || !/@mdlf\.app$/i.test(email || '')) return null;
  try {
    const { data, error } = await sb.functions.invoke('review-signin', { body: { email, code } });
    if (error || typeof data?.token_hash !== 'string') return null;
    const res = await sb.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
    return res.error ? null : res;
  } catch { return null; }
}

// Utilisateur relu sur le serveur (identités à jour après un ajout ou un retrait)
async function refreshAccountUser() {
  try {
    const { data: res, error } = await sb.auth.getUser();
    if (!error && res?.user && res.user.id === account.user?.id) account.user = res.user;
  } catch { /* hors ligne : on garde l'utilisateur connu */ }
  notifyAccount();
}

// ── Moyens de connexion reliés (écran Compte) ───────────────
// Supabase : « Manual linking » activé (security_manual_linking_enabled). Renvoient { ok } ou
// { ok: false, reason?: 'cancel' | 'provider', kind? }.

// Liaison d'Apple ou de Google : Supabase renvoie une nouvelle session (link_identity), gardée par
// supabase-js. L'écran demande d'abord une nouvelle connexion (reauthenticate) si la session est ancienne.
async function accountLink(provider) {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  const t = await providerToken(provider);
  if (!t.token) return t.kind ? { ok: false, kind: t.kind } : { ok: false, reason: t.cancel ? 'cancel' : 'provider' };
  try {
    const { data: res, error } = await sb.auth.linkIdentity({ provider, token: t.token, nonce: t.nonce });
    if (error) return { ok: false, kind: authErrorKind(error) };
    if (res?.user?.id === account.user.id) account.user = res.user;
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
  await refreshAccountUser();
  return { ok: true };
}

// Ajout d'une adresse e-mail à un compte qui n'en a pas (compte Apple, canAddEmail) : code envoyé à
// cette adresse (changement d'e-mail de Supabase, une seule confirmation puisqu'il n'y a pas d'ancienne
// adresse), puis accountLinkEmailVerify. Un compte qui a déjà une adresse (Google) est refusé ici :
// updateUser la remplacerait, après deux confirmations. Une adresse déjà utilisée par un autre compte
// est refusée par le serveur.
async function accountLinkEmailStart(email) {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  if (signInEmailOf(account.user) && normalizeEmail(account.user.email) === email) return { ok: false, kind: 'same_email' };
  if (!canAddEmail(account.user)) return { ok: false, kind: 'has_email' };
  try {
    const { error } = await sb.auth.updateUser({ email });
    return error ? { ok: false, kind: authErrorKind(error) } : { ok: true, sentAt: Date.now() };
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}
async function accountLinkEmailVerify(email, code, sentAt) {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  try {
    const { data: res, error } = await sb.auth.verifyOtp({ email, token: code, type: 'email_change' });
    if (error) return { ok: false, kind: otpErrorKind(error, sentAt) };
    if (res?.user?.id === account.user.id) account.user = res.user;
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
  await refreshAccountUser();
  // Ajoutée seulement si le serveur porte bien cette adresse (sinon une confirmation manque encore)
  if (normalizeEmail(account.user?.email) !== email) return { ok: false, kind: 'email_unconfirmed' };
  return { ok: true };
}

// Retrait d'un moyen de connexion : seulement s'il en reste un autre (le serveur le vérifie aussi).
// Apple : nouvelle connexion avec Apple d'abord (code tout frais), retrait, puis révocation de l'accès
// Apple par la fonction serveur revoke-apple, au mieux. Connexion avec Apple impossible : retrait quand
// même, sans révocation. Renvoie { ok, revoked? } (revoked : Apple seulement).
async function accountUnlink(provider) {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  if (!canUnlink(account.user, provider)) return { ok: false, kind: 'last_identity' };
  let code = '';
  // Android : retrait sans nouvelle connexion Apple (impossible ici), donc sans révocation (l'app dit où la faire)
  if (provider === 'apple' && appleSignInHere()) {
    const r = await accountReauthApple({ session: false });
    if (r.reason === 'cancel') return { ok: false, reason: 'cancel' };
    if (r.kind === 'other_account') return { ok: false, kind: 'other_account' };
    code = r.code || '';
  }
  try {
    const { error } = await sb.auth.unlinkIdentity(identityOf(account.user, provider));
    if (error) return { ok: false, kind: authErrorKind(error) };
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
  await refreshAccountUser();
  if (provider !== 'apple') return { ok: true };
  let revoked = false;
  if (code) {
    try { revoked = (await sb.functions.invoke('revoke-apple', { body: { code } })).data?.revoked === true; } catch { /* au mieux */ }
  }
  return { ok: true, revoked };
}

// ── Profil public : pseudo et avatar ────────────────────────

// Cache du profil et de la connexion : { userId, method, email?, username, avatar, changedAt, stored }.
// stored : la ligne user_profiles existe (sinon seul le moyen de connexion est connu). Les caches d'avant
// (sans stored) n'étaient écrits qu'avec une ligne.
function readLoginCache() {
  try { const p = JSON.parse(localStorage.getItem(PROFILE_CACHE_KEY)); return p && typeof p === 'object' ? p : null; }
  catch { return null; }
}
function cachedProfile(userId) {
  const p = readLoginCache();
  if (!userId || p?.userId !== userId || p.stored === false) return null;
  return { username: p.username || null, avatar: validAvatar(p.avatar), changedAt: p.changedAt || null, stored: true };
}
// method : moyen de la connexion en cours (sinon celui déjà retenu pour ce compte, sinon le plus ancien)
function writeLoginCache(userId, method) {
  if (!userId) return;
  const old = readLoginCache(), user = account.user?.id === userId ? account.user : null;
  const m = method || (old?.userId === userId && old.method) || primaryProvider(user) || null;
  const p = account.profile;
  const entry = { userId, method: m, username: p?.username || null, avatar: p?.avatar || null, changedAt: p?.changedAt || null, stored: !!p?.stored };
  // Adresse gardée pour préremplir le champ à la reconnexion (connexion par code seulement)
  if (m === 'email') entry.email = signInEmailOf(user) || (old?.userId === userId ? old.email : null) || null;
  try { localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(entry)); } catch { /* cache facultatif */ }
  rememberLastAccount({ method: m, username: entry.username });
}
function setProfile(userId, row) {
  account.profile = row ? { username: row.username || null, avatar: validAvatar(row.avatar_emoji), changedAt: row.username_changed_at || null, stored: true } : null;
  writeLoginCache(userId);
  notifyAccount();
}

// Compte de cet appareil sans session et sans déconnexion voulue : { method, username, email, ended }
// (champs null s'ils sont inconnus ; ended : session finie hors de l'app), sinon null. Compte connu
// par le stockage web (SYNC_OWNER_KEY, PROFILE_CACHE_KEY : iPhone restauré, session du Trousseau
// perdue) ou seulement par les données (data.lastAccount : restauration depuis la copie iCloud de l'app).
function accountReconnectInfo() {
  const hint = cleanLastAccount(data.lastAccount);
  const signedOut = lsGet(SIGNED_OUT_KEY) === '1' || !!hint?.signedOut;
  const owner = syncOwner() || (hint ? 'données' : null);
  if (!reconnectCardShown({ accountAvailable: accountAvailable(), ready: account.ready, signedIn: !!account.user, owner, signedOut })) return null;
  const p = readLoginCache();
  const known = !!p && p.userId === syncOwner();
  return { method: (known && p.method) || hint?.method || null, username: (known && p.username) || hint?.username || null,
    email: known ? p.email || null : null, ended: lsGet(SESSION_ENDED_KEY) === '1' };
}
// Déconnexion voulue (ou carte de reconnexion fermée) : retenue aussi dans les données, pour qu'une
// copie iCloud restaurée ne repropose pas la reconnexion
function markSignedOut() {
  lsSet(SIGNED_OUT_KEY, '1');
  if (data.lastAccount) rememberLastAccount({ ...data.lastAccount, signedOut: true });
}
function accountDismissReconnect() {
  markSignedOut();
  forgetCheckinsHere();
  notifyAccount();
}
// Bilans du coach gardés sur cet appareil (liste lue, brouillons, envois en attente, récapitulatif, réponses lues :
// toutes les clés mdlf_checkin*) : effacés quand le compte quitte l'appareil pour de bon (déconnexion voulue, carte de
// reconnexion fermée, effacement). Une session finie ailleurs les garde jusqu'à la reconnexion ou la carte fermée
function forgetCheckinsHere() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('mdlf_checkin')) keys.push(k); }
    keys.forEach(k => localStorage.removeItem(k));
  } catch { /* rien */ }
}

const PROFILE_COLUMNS = 'username,avatar_emoji,username_changed_at';

// Profil du compte relu sur le serveur. Renvoie le profil, null (pas encore de profil) ou undefined
// (illisible : hors ligne, serveur indisponible)
async function accountLoadProfile() {
  if (!sb || !account.user) return undefined;
  const userId = account.user.id;
  try {
    const { data: row, error } = await sb.from('user_profiles').select(PROFILE_COLUMNS).maybeSingle();
    if (error || account.user?.id !== userId) return undefined;
    setProfile(userId, row);
    return account.profile;
  } catch { return undefined; }
}

// Enregistre { username?, avatar? } (déjà normalisés). Renvoie { ok } ou { ok: false, kind } (clé de
// USERNAME_TEXT : taken, forbidden, too_soon, offline…)
async function accountSaveProfile(changes) {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  const userId = account.user.id, patch = {};
  if ('username' in changes) {
    const bad = usernameProblem(changes.username);
    if (bad) return { ok: false, kind: bad };
    patch.username = changes.username;
  }
  if ('avatar' in changes) patch.avatar_emoji = validAvatar(changes.avatar);   // null : aucun avatar (initiale)
  if (!Object.keys(patch).length) return { ok: true };
  try {
    // Pas encore de ligne connue : insertion (user_id vient de auth.uid() côté serveur). Ligne déjà
    // créée ailleurs entre-temps (clé primaire en double) : mise à jour.
    // Insertion sans avatar : la colonne garde son défaut (null ; 🔥 sur un serveur pas encore migré,
    // affiché comme l'initiale puisque retiré de la liste).
    const insert = { ...patch };
    if (insert.avatar_emoji === null) delete insert.avatar_emoji;
    let res = account.profile?.stored ? null : await sb.from('user_profiles').insert(insert).select(PROFILE_COLUMNS).single();
    if (!res || (res.error?.code === '23505' && /pkey/.test(res.error.message || ''))) {
      res = await sb.from('user_profiles').update(patch).eq('user_id', userId).select(PROFILE_COLUMNS).single();
    }
    if (res.error) return { ok: false, kind: profileErrorKind(res.error) };
    if (account.user?.id === userId) setProfile(userId, res.data);
    return { ok: true };
  } catch (e) { return { ok: false, kind: profileErrorKind(e) || 'server' }; }
}

// Pseudo libre ? true / false, ou null si la question n'a pas pu être posée (hors ligne)
async function accountUsernameAvailable(name) {
  if (!sb || !account.user || usernameProblem(name)) return false;
  try {
    const { data: free, error } = await sb.rpc('username_available', { name });
    return error ? null : free === true;
  } catch { return null; }
}

// Déconnexion de cet appareil : les données restent sur l'iPhone et sur le compte. L'état de synchro
// est gardé : une reconnexion au même compte reprend où elle en était. voluntary : « Se déconnecter »
// (pas de carte de reconnexion ensuite) ; false quand la connexion d'un autre compte est annulée.
// Caches qui contiennent des données d'autrui (social, coach), le profil ou le droit d'accès
// (js/data/access.js) : effacés à la déconnexion
// comme à l'effacement, pour qu'ils ne restent pas en clair sur un appareil partagé. Les séances de
// la personne (ppl_v2) restent ; ces caches se retéléchargent à la reconnexion.
const CROSS_USER_CACHE_KEYS = [PROFILE_CACHE_KEY, 'mdlf_social', 'mdlf_coach', 'mdlf_coach_inbox',
  'mdlf_coach_sent', 'mdlf_coach_seen', 'mdlf_coach_lost', 'mdlf_coach_send_draft', 'mdlf_access', 'mdlf_strava',
  'mdlf_chat_drafts', 'mdlf_comment_drafts',   // messages au coach et commentaires en cours d'écriture (deviceDrafts)
  // Planification (notes du coach sur ses élèves) et dernier envoi des mensurations (docs/COACH_SUIVI.md)
  'mdlf_coach_plan', 'mdlf_coach_share_m',
  // Empreinte du dernier envoi des pas, du sommeil et du cardio (docs/SANTE_COACH.md)
  'mdlf_coach_share_h',
  // Photos de bilan : photos du coffre envoyées à mon coach (docs/PHOTOS_BILAN.md). Pas les clés retenues
  // (mdlf_coach_photo_pin, mdlf_coach_photo_mykey) : des clés publiques rangées par compte, lues pour ce compte
  // seulement, qui doivent survivre à une déconnexion pour qu'un changement de clé se voie encore
  'mdlf_coach_photos', 'mdlf_coach_form', 'mdlf_visio_missed'];   // mdlf_visio_missed : appels manqués (js/data/visio.js)
function clearCrossUserCaches() {
  try { CROSS_USER_CACHE_KEYS.forEach(k => localStorage.removeItem(k)); } catch { /* rien */ }
  if (typeof coachForms === 'object') coachForms.memo = null;   // accord du coach (js/data/coach-form.js) : copie en mémoire
}

async function accountSignOut({ voluntary = true } = {}) {
  if (!sb) return;
  if (voluntary) { markSignedOut(); forgetCheckinsHere(); clockSeenForget(); }   // heures de découverte (horloge en avance) : du compte
  clearTimeout(syncTimer);
  if (typeof coachPosterForgetDevice === 'function') await coachPosterForgetDevice();   // affiche du coach : rien ne reste après la déconnexion
  account.user = null;
  account.profile = null;
  clearCrossUserCaches();
  await pushForgetDevice();   // notifications : le jeton de cet iPhone quitte le compte (session encore valide)
  if (typeof voipForgetDevice === 'function') await voipForgetDevice();   // visio app fermée : le jeton VoIP aussi (docs/VISIO.md, 5 ter)
  await localAuthSignOut();
  notifyAccount();
}
// Fin de session demandée par l'app : le SIGNED_OUT émis pendant l'appel ne la prend pas pour une
// session finie ailleurs
async function localAuthSignOut() {
  localSignOut = true;
  try { await sb.auth.signOut({ scope: 'local' }); } finally { localSignOut = false; }
}

// Effacement des données de cet appareil (Réglages, suppression du compte) : l'appareil quitte le
// compte AVANT l'écriture, pour que l'effacement ne parte jamais en suppressions sur le compte.
async function accountForgetDevice() {
  clearTimeout(syncTimer);
  account.user = null;   // synchrone : le save() qui suit ne programme plus rien
  account.profile = null;
  clearSyncMetas();
  // Caches du social et du coach compris, et clés des photos de bilan retenues (privacy.html : tout est effacé de l'appareil)
  try { [SYNC_OWNER_KEY, SESSION_ENDED_KEY, PENDING_CODE_KEY, ...CROSS_USER_CACHE_KEYS, 'mdlf_coach_photo_pin', 'mdlf_coach_photo_mykey', 'mdlf_coach_poster'].forEach(k => localStorage.removeItem(k)); } catch { /* rien */ }
  forgetCheckinsHere();
  clockSeenForget();
  if (typeof coachForms === 'object') coachForms.memo = null;   // mdlf_coach_form (dans CROSS_USER_CACHE_KEYS) : copie en mémoire aussi
  if (typeof coachPosterForgetDevice === 'function') await coachPosterForgetDevice();   // affiche du coach : réglages et photo d'origine
  rememberLastAccount(null);
  await pushForgetDevice();   // notifications : le jeton de cet iPhone quitte le compte (session encore valide)
  if (typeof voipForgetDevice === 'function') await voipForgetDevice();   // visio app fermée : le jeton VoIP aussi (docs/VISIO.md, 5 ter)
  if (sb) await localAuthSignOut();
  notifyAccount();
}

// Import d'une sauvegarde : les séances absentes du fichier ne doivent pas être supprimées du compte.
// L'état de synchro est oublié ; la prochaine synchro repart du compte et y ajoute ce qui manque.
function accountResetSyncState() {
  clearTimeout(syncTimer);
  clearSyncMetas();
}

// Import : la synchro attend la fin du délai où l'import peut être annulé. Annulé dans ce délai,
// rien n'est parti et rien de ce qui est arrivé d'un autre appareil n'est supprimé.
function accountHoldSync(ms) {
  syncHoldUntil = Date.now() + ms;
  scheduleSync(ms + 100);
}

// ── Suppression du compte (règle Apple 5.1.1(v)) ────────────
// Compte relié à Apple : nouvelle connexion avec Apple, toujours, pour un code tout frais que la
// fonction serveur delete-account échange auprès d'Apple (preuve d'identité, puis révocation de l'accès
// Apple) ; la même connexion rend aussi la session récente, au cas où l'échange échouerait. Sinon : la
// fonction exige une connexion de moins de 10 min (claim amr) ; l'écran la demande d'abord
// (accountReauthGoogle, accountReauthEmail…). Dans tous les cas, refus si un moyen de connexion a été
// ajouté depuis moins de 24 h (linkedIdentityHoldUntil, même règle que le serveur).

// Moyens possibles pour se reconnecter (avant la suppression, avant l'ajout d'un moyen de connexion)
function reauthMethods(user = account.user) {
  const out = [];
  if (hasApple(user) && appleSignInHere()) out.push('apple');
  if (account.google && identityOf(user, 'google')) out.push('google');
  if (signInEmailOf(user)) out.push('email');
  return out;
}

// Nouvelle session du même compte (jamais d'un autre : sinon on s'y retrouverait connecté)
async function sameAccountSession(res, userId) {
  if (res.error || !res.data?.user) return { ok: false, kind: res.kind || authErrorKind(res.error) || 'server' };
  if (res.data.user.id !== userId) { await accountSignOut({ voluntary: false }); return { ok: false, kind: 'other_account' }; }
  account.user = res.data.user;
  return { ok: true };
}

async function accountReauthGoogle() {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  const userId = account.user.id, t = await providerToken('google');
  if (!t.token) return t.kind ? { ok: false, kind: t.kind } : { ok: false, reason: t.cancel ? 'cancel' : 'provider' };
  // Autre compte Google choisi : refusé avant de parler à Supabase (qui créerait un autre compte)
  if (jwtPayload(t.token)?.sub !== googleSubOf(account.user)) return { ok: false, kind: 'other_account' };
  try { return await sameAccountSession(await sb.auth.signInWithIdToken({ provider: 'google', token: t.token, nonce: t.nonce }), userId); }
  catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}

// Nouvelle connexion avec Apple, du même identifiant Apple que le compte (sinon refusée avant de parler
// à Supabase, qui créerait un autre compte). Renvoie { ok, code } : code d'autorisation tout frais pour
// le serveur (delete-account, revoke-apple). session : aussi une session Supabase récente (claim amr).
async function accountReauthApple({ session = true } = {}) {
  if (!sb || !account.user) return { ok: false, kind: 'server' };
  const userId = account.user.id, t = await providerToken('apple');
  if (!t.token) return t.kind ? { ok: false, kind: t.kind } : { ok: false, reason: t.cancel ? 'cancel' : 'provider' };
  if (jwtPayload(t.token)?.sub !== appleUserOf(account.user)) return { ok: false, kind: 'other_account' };
  if (!t.code) return { ok: false, reason: 'provider' };
  if (!session) return { ok: true, code: t.code };
  try {
    const r = await sameAccountSession(await sb.auth.signInWithIdToken({ provider: 'apple', token: t.token, nonce: t.nonce }), userId);
    return r.ok ? { ok: true, code: t.code } : r;
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}

// Code envoyé à l'adresse du compte (jamais de création de compte)
function accountReauthEmailStart() {
  const email = signInEmailOf(account.user);
  return email ? accountSendEmailCode(email, { create: false }) : Promise.resolve({ ok: false, kind: 'server' });
}
async function accountReauthEmailVerify(code, sentAt) {
  const email = signInEmailOf(account.user);
  if (!sb || !email) return { ok: false, kind: 'server' };
  try {
    const res = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
    return await sameAccountSession(res.error ? { kind: otpErrorKind(res.error, sentAt) } : res, account.user.id);
  } catch (e) { return { ok: false, kind: authErrorKind(e) || 'server' }; }
}

// Connexion de moins de 10 min dans la session en cours (sinon la fonction serveur refuserait)
async function accountRecentlyAuthenticated() {
  try { return isRecentAuth((await sb.auth.getSession()).data.session?.access_token); } catch { return false; }
}

// Renvoie { ok, reason?: 'cancel' | 'apple' | 'other_account' | 'reauth' | 'identity_recent' | 'server',
// retryAt (identity_recent : date en ms), apple (compte relié à Apple), revoked }.
async function accountDelete() {
  if (!sb || !account.user) return { ok: false, reason: 'server' };
  const hold = linkedIdentityHoldUntil(account.user);
  if (hold) return { ok: false, reason: 'identity_recent', retryAt: hold };
  let body = {};
  const apple = hasApple(account.user);
  if (apple && appleSignInHere()) {
    const r = await accountReauthApple();
    if (r.reason === 'cancel') return { ok: false, reason: 'cancel' };
    if (!r.ok) return { ok: false, reason: r.kind === 'other_account' ? 'other_account' : 'apple' };
    body = { code: r.code };
  } else if (!(await accountRecentlyAuthenticated())) return { ok: false, reason: 'reauth' };
  const { data: res, error } = await sb.functions.invoke('delete-account', { body });
  if (error) {
    // Réponse d'erreur de la fonction : error.context est la réponse HTTP (FunctionsHttpError)
    const status = error.context?.status;
    let info = {};
    try { info = await error.context.json(); } catch { /* corps illisible */ }
    if (status === 403 && info?.error === 'identity_recent') return { ok: false, reason: 'identity_recent', retryAt: Date.parse(info.retry_at) || 0 };
    if (status === 401) return { ok: false, reason: apple && appleSignInHere() ? 'apple' : 'reauth' };
    return { ok: false, reason: 'server' };
  }
  if (!res?.deleted) return { ok: false, reason: 'server' };
  if (typeof posterPhotoClear === 'function') await posterPhotoClear(account.user?.id);   // photo de l'affiche du coach (appareil)
  await accountForgetDevice();
  return { ok: true, apple, revoked: !!res.revoked };
}

// ── Compte créé par erreur ──────────────────────────────────
// Nouvel iPhone, autre moyen de connexion qu'à l'origine (Google au lieu d'Apple…) : Supabase crée un
// second compte, vide. Annulé tout de suite (feuille de fusion, ou bouton de l'écran du pseudo), il est
// supprimé par la fonction delete-account, sans nouvelle connexion : la session a moins de 10 min
// (connexion récente) et, pour Apple, le code de cette connexion sert de preuve et révoque l'accès.
// Seulement s'il a été créé il y a moins de 10 min, sans pseudo, et sans séance absente de cet appareil
// (rien ne peut s'y perdre). Renvoie 'deleted', 'kept' (il contient autre chose), 'expired' (créé il y
// a plus de 10 min : la suppression passe par Réglages › Compte) ou 'error'.
async function discardNewAccount(user) {
  if (!sb || !user) return 'error';
  if (!accountJustCreated(user)) return 'expired';
  try {
    const { data: prof, error: profErr } = await sb.from('user_profiles').select('username').maybeSingle();
    if (profErr) return 'error';
    if (prof?.username) return 'kept';
    const { data: rows, error: rowsErr } = await sb.from('sessions').select('id,deleted_at');
    if (rowsErr) return 'error';
    const here = new Set((data.history || []).map(h => h.id));
    if ((rows || []).some(r => !r.deleted_at && !here.has(r.id))) return 'kept';
    const apple = signInAppleCode && Date.now() - signInAppleCode.at < APPLE_CODE_TTL_MS ? signInAppleCode.code : '';
    signInAppleCode = null;   // code à usage unique
    const { data: res, error } = await sb.functions.invoke('delete-account', { body: apple ? { code: apple } : {} });
    return !error && res?.deleted ? 'deleted' : 'error';
  } catch { return 'error'; }
}

// Bouton « Annuler ce compte » (écran du pseudo d'un compte tout neuf) : compte supprimé, puis
// l'appareil retrouve le compte d'avant la connexion (rattachement, cache, carte de reconnexion) ; ses
// séances restent ici. Son état de synchro aussi, après « Les ajouter à ce compte » seulement : les
// séances de l'iPhone sont les mêmes qu'avant, la reconnexion reprend où elle en était (corrections et
// suppressions faites ici partent, rien n'est écrasé). Après « Les retirer de cet iPhone », l'appareil a
// été vidé : l'état rendu enverrait la suppression de toutes ses séances à l'ancien compte, il reste
// oublié (le compte fait foi à la reconnexion). Renvoie { ok } ou { ok: false, reason: 'kept' | 'expired' | 'error' }.
async function accountCancelNewAccount() {
  if (!account.user) return { ok: false, reason: 'error' };
  const r = await discardNewAccount(account.user);
  if (r !== 'deleted') return { ok: false, reason: r };
  const prev = previousLogin;
  previousLogin = null;
  await accountForgetDevice();
  if (prev) {
    lsSet(SYNC_OWNER_KEY, prev.owner);
    lsSet(PROFILE_CACHE_KEY, prev.cache);
    lsSet(SIGNED_OUT_KEY, prev.signedOut);
    lsSet(SESSION_ENDED_KEY, prev.ended);
    if (prev.owner && prev.syncMeta && prev.choice === 'add') lsSet(SYNC_META_PREFIX + prev.owner, prev.syncMeta);
    rememberLastAccount(prev.lastAccount);
    notifyAccount();
  }
  return { ok: true };
}

// Après chaque enregistrement local : envoi groupé quelques secondes plus tard
function scheduleSync(delay = SYNC_DEBOUNCE_MS) {
  if (!sb || !account.user || applyingRemote || syncHeld) return;
  clearSyncRetry();   // une synchro est prévue : l'essai automatique en attente n'a plus lieu d'être (jamais deux)
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, Math.max(delay, syncHoldUntil - Date.now() + 100));
}

// Lignes de séances modifiées sur le serveur depuis le curseur (marge de 5 min : la fusion est
// idempotente). Tri par date puis identifiant : des lignes envoyées ensemble ont la même date.
// Pages lues à la suite de la dernière ligne lue (date, identifiant), jamais par décalage : une séance modifiée entre deux
// pages passe en fin de liste sans faire glisser les autres (une ligne sautée ne revenait jamais, le curseur l'ayant dépassée)
async function pullSessions(cursor) {
  const rows = [];
  let last = null;
  for (;;) {
    let q = sb.from('sessions').select('id,data,deleted_at,updated_at').order('updated_at').order('id').limit(1000);
    if (cursor) q = q.gt('updated_at', new Date(Date.parse(cursor) - 5 * 60_000).toISOString());
    if (last) q = q.or(`updated_at.gt."${last.updated_at}",and(updated_at.eq."${last.updated_at}",id.gt."${last.id}")`);
    const { data: page, error } = await q;
    if (error) throw error;
    rows.push(...page);
    if (page.length < 1000) return rows;
    last = page[page.length - 1];
  }
}

// ── Verrou de l'abonnement (docs/PAYANT_V1.md) ──────────────
// Le serveur refuse l'INSERT d'une séance NOUVELLE quand le verrou est allumé et `can_write` faux
// (déclencheur `before insert on sessions`, erreur P0001 `paywall_locked`). Les corrections de
// séances déjà sur le compte et les suppressions, elles, passent.
// Ce refus n'est ni une panne ni un problème de réseau : les séances restent sur l'iPhone, rien
// n'est perdu, rien n'est marqué « envoyé », le reste de la synchro (profil, programmes) continue,
// et on ne rejoue pas l'envoi à chaque enregistrement : les identifiants refusés sont retenus et
// plus renvoyés tant que le droit d'écrire n'est pas revenu (ou pendant une heure).
const SYNC_LOCKED_RETRY_MS = 60 * 60_000;
let syncLockedIds = new Set();   // séances refusées par le verrou, jamais marquées envoyées
let syncLockedAt = 0;
function isPaywallLocked(e) { return /paywall_locked/.test(String(e?.message || e?.error || '')); }
// Nombre de séances que le compte refuse tant que l'abonnement manque (l'écran le dit)
function accountLockedCount() { return syncLockedIds.size; }
function clearPaywallLock() { syncLockedIds = new Set(); syncLockedAt = 0; }

// Envoie un lot de lignes de séances. Le verrou ne refuse qu'une partie du lot : on le coupe en deux
// pour isoler les refusées, tout le reste passe. Renvoie les lignes acceptées.
async function pushSessionRows(rows, rowOf) {
  if (!rows.length) return [];
  const { error } = await sb.from('sessions').upsert(rows.map(rowOf), { onConflict: 'user_id,id' });
  if (!error) return rows;
  if (!isPaywallLocked(error)) throw error;
  if (rows.length === 1) { syncLockedAt = Date.now(); return []; }
  const half = Math.ceil(rows.length / 2);
  const left = await pushSessionRows(rows.slice(0, half), rowOf);
  return [...left, ...await pushSessionRows(rows.slice(half), rowOf)];
}

// Erreur de réseau (hors ligne), serveur injoignable alors que le réseau est là, ou refus du serveur : l'écran ne dit
// pas la même chose (« Pas d'Internet » seulement quand l'appareil n'a vraiment pas de réseau)
function syncErrorKind(e) {
  if (e?.message === 'profile_conflict') return 'conflict';   // 3 écritures d'un autre appareil de suite : rien d'écrasé
  if (!navigator.onLine) return 'offline';
  if (e instanceof TypeError || /fetch|network|load failed/i.test(e?.message || '')) return 'unreachable';
  return 'server';
}

// ── Nouveaux essais après un échec ──────────────────────────
// Réseau revenu mais serveur encore muet (Wi-Fi de la salle, portail captif), serveur en panne : la synchro est
// retentée toute seule, de plus en plus espacée (5 s, 15 s, 1 min, puis toutes les 5 min), tant qu'il reste quelque
// chose à envoyer et que l'app est au premier plan. Arrêtée en arrière-plan (onAccountVisibility), repartie au retour.
// Un seul essai prévu à la fois (retryTimer), jamais pendant une synchro en cours ; toute synchro demandée entre-temps
// (enregistrement, retour du réseau) le remplace. Sans réseau du tout, rien n'est prévu : l'événement online relance.
const SYNC_RETRY_MS = [5_000, 15_000, 60_000, 300_000];
let syncRetryTimer = null;
let syncRetryStep = 0;   // rang du prochain délai ; remis à zéro après une synchro réussie, au retour du réseau ou dans l'app
function clearSyncRetry() {
  clearTimeout(syncRetryTimer);
  syncRetryTimer = null;
  account.retryAt = null;
}
// Reste-t-il quelque chose à faire avec le serveur ? Séances nouvelles, corrigées ou supprimées ici (hors celles que le
// verrou refuse : réessayées à l'heure, pushSessionRows), profil changé ici, ou aucune synchro réussie depuis le lancement
// (les données de l'appareil ne sont pas encore celles du compte)
function syncHasPending() {
  if (!account.user) return false;
  if (account.lastSync == null) return true;
  try {
    const meta = loadSyncMeta(account.user.id);
    const plan = planSessionPush(data.history || [], meta);
    if (plan.deletes.length || plan.upserts.some(u => !syncLockedIds.has(u.id))) return true;
    return syncHash(profilePayloadForServer(data).doc) !== meta.profileHash;
  } catch { return true; }   // état illisible : un essai de plus ne coûte rien
}
function scheduleSyncRetry() {
  clearSyncRetry();
  if (!sb || !account.user || syncHeld || navigator.onLine === false || document.visibilityState === 'hidden') return;
  if (!syncHasPending()) return;
  const delay = SYNC_RETRY_MS[Math.min(syncRetryStep, SYNC_RETRY_MS.length - 1)];
  syncRetryStep++;
  account.retryAt = Date.now() + delay;
  syncRetryTimer = setTimeout(() => {
    syncRetryTimer = null; account.retryAt = null;
    // Synchro déjà en cours (lancée à la main, retour dans l'app) : elle prévoira elle-même l'essai suivant si elle échoue
    if (account.syncing || document.visibilityState === 'hidden') { notifyAccount(); return; }
    syncNow();
  }, Math.max(delay, syncHoldUntil - Date.now() + 100));
}

// Synchronisation complète : réception, fusion, puis envoi. true si tout est passé.
let syncAgain = false;   // demandée pendant une synchro en cours : relancée à la fin (séance finie pendant l'envoi)
async function syncNow() {
  if (account.syncing && sb && account.user) { syncAgain = true; return false; }
  if (!sb || !account.user || account.syncing || syncHeld) return false;
  if (Date.now() < syncHoldUntil) { scheduleSync(0); return false; }
  clearSyncRetry();   // cet essai remplace celui qui était prévu
  account.syncing = true; account.error = null; syncSent = 0;
  let retry = false;   // échec qui vaut un nouvel essai automatique (scheduleSyncRetry)
  notifyAccount();
  const userId = account.user.id, meta = loadSyncMeta(userId), gen = syncGeneration;
  // État oublié pendant la synchro (effacement, import, changement de compte) : tout s'arrête, rien
  // n'est fusionné ni écrit avec l'ancien état
  const alive = () => { if (gen !== syncGeneration || account.user?.id !== userId) throw new Error('reset'); };
  // État de synchro non écrit (stockage plein) : la synchro s'arrête, comme pour les données (save)
  const keepMeta = () => { alive(); if (!saveSyncMeta(meta)) throw new Error('storage'); };
  try {
    // 1. Réception et fusion
    const rows = await pullSessions(meta.cursor);
    const { data: prof, error: profErr } = await sb.from('profiles').select('doc,updated_at').maybeSingle();
    if (profErr) throw profErr;
    alive();
    const merged = applyRemoteSessions(data.history || [], rows, meta);
    // Historique après réception : une séance faite ici dans une séance type supprimée ailleurs la garde (retirée)
    const profChanged = applyRemoteProfile(data, prof, meta, merged.history);
    if (merged.changed || profChanged) {
      data.history = merged.history;
      // Suppressions venues d'un autre appareil : récupérables ici aussi (Supprimés récemment)
      const now = Date.now();
      for (const entry of merged.removed) (data.trash ||= []).unshift({ entry, deletedAt: now });
      let saved;
      applyingRemote = true;
      try {
        sanitizeData(data);
        // Séance faite sur un appareil resté sur une version d'avant les blocs (js/data/blocks.js) : suivi commun
        relinkBlockHistory(data);
        // Records notés des séances reçues ou supprimées ailleurs, et de celles d'après : recalculés avec
        // l'historique de cet appareil, sauf ceux reçus d'une séance dont seuls les records ont changé (renoteMerged)
        renoteMerged(merged, data.history);
        recomputePRFromHistory(data);
        syncTimersFromHistory();
        saved = save(true);
      } finally { applyingRemote = false; }
      // Stockage plein : l'état de synchro ne doit pas croire la fusion enregistrée
      if (!saved) throw new Error('storage');
      notifyAccount('merged');
    }
    for (const r of rows) if (r.updated_at && (!meta.cursor || r.updated_at > meta.cursor)) meta.cursor = r.updated_at;
    keepMeta();

    // 2. Envoi des séances (par lots) puis du profil
    const plan = planSessionPush(data.history || [], meta, syncLockedIds);
    const now = new Date().toISOString();
    // Droit d'écrire retrouvé (abonnement pris, code utilisé), ou une heure passée : on retente. Le droit qui ne vient
    // que du garde-fou Android (accessLockApplies) ne compte pas : le serveur refuserait encore, règle d'une heure
    const rightBack = typeof accessServerWriteRight !== 'function' || accessServerWriteRight();
    if (rightBack || Date.now() - syncLockedAt > SYNC_LOCKED_RETRY_MS) clearPaywallLock();
    // Séances déjà refusées par le verrou : pas même renvoyées, elles restent en attente ici
    const toPush = plan.upserts.filter(u => !syncLockedIds.has(u.id));
    for (let i = 0; i < toPush.length; i += SYNC_BATCH) {
      const batch = toPush.slice(i, i + SYNC_BATCH);
      noteInflight(meta, batch); keepMeta();   // avant la requête : réponse perdue après l'écriture (js/data/sync.js)
      const sent = await pushSessionRows(batch,
        u => ({ user_id: userId, id: u.id, data: u.data, client_mod: now, deleted_at: null }));
      alive();
      // Seules les séances VRAIMENT acceptées sont marquées envoyées : une refusée reste à envoyer
      sent.forEach(u => notePushed(meta, u.id, u.hash, u.core));
      const kept = new Set(sent.map(u => u.id));
      batch.forEach(u => { if (!kept.has(u.id)) { syncLockedIds.add(u.id); delete meta.inflight?.[u.id]; } });   // refusée : jamais sur le serveur
      syncSent += sent.length;
      keepMeta();
    }
    for (let i = 0; i < plan.deletes.length; i += SYNC_BATCH) {
      const batch = plan.deletes.slice(i, i + SYNC_BATCH);
      noteInflightDeletes(meta, batch); keepMeta();   // avant la requête : réponse perdue puis séance restaurée (SB-461)
      // Une suppression refusée (séance jamais arrivée sur le compte) n'a rien à supprimer : sans
      // objet, elle est oubliée au lieu de bloquer les autres
      const sent = await pushSessionRows(batch,
        id => ({ user_id: userId, id, data: {}, client_mod: now, deleted_at: now }));
      alive();
      sent.forEach(id => notePushed(meta, id, 'deleted'));
      const gone = new Set(sent);
      batch.forEach(id => { if (!gone.has(id)) delete meta.inflightDel?.[id]; });   // refusée : rien d'écrit sur le compte
      keepMeta();
    }
    // Envoi du profil CONDITIONNÉ par updated_at (posé par le serveur) : si un autre appareil (autre iPhone, appli web du
    // coach qui modifie un plan diète, docs/COACH_WEB.md) a écrit depuis la lecture du point 1, rien n'est écrasé : le
    // profil est relu, refusionné (applyRemoteProfile) et renvoyé, 3 essais au plus. Sans profil sur le compte : créé.
    let serverAt = prof?.updated_at || null;
    for (let attempt = 0; ; attempt++) {
      // Garde de taille (js/data/sync.js) : des plans diète trop lourds ne bloquent jamais le reste du profil
      let sized = profilePayloadForServer(data);
      account.dietTooBig = sized.dietDropped; account.defisTooBig = sized.defisDropped;   // restés ici (garde de taille, js/data/sync.js)
      if (syncHash(sized.doc) === meta.profileHash) break;
      const write = stampProfileWrite(data, meta), doc = (sized = profilePayloadForServer(data)).doc, docHash = syncHash(doc);   // accusé (SB-439)
      noteProfileInflight(meta, doc, docHash, write); keepMeta();   // même raison (js/data/sync-programmes.js)
      applyingRemote = true; try { save(true); } finally { applyingRemote = false; }   // accusé enregistré : pas de renvoi au lancement
      let up;
      if (serverAt) {
        const { data: rowsUp, error } = await sb.from('profiles').update({ doc }).eq('user_id', userId).eq('updated_at', serverAt).select('updated_at');
        if (error) throw error;
        up = Array.isArray(rowsUp) ? rowsUp[0] : rowsUp;
      } else {
        // Création conditionnelle : un autre appareil qui a créé le profil entre-temps n'est pas écrasé (23505 : relu,
        // refusionné, renvoyé comme un conflit de mise à jour)
        const { data: row, error } = await sb.from('profiles').insert({ user_id: userId, doc }).select('updated_at').single();
        if (error && error.code !== '23505') throw error;
        up = error ? null : row;
      }
      alive();
      if (up?.updated_at) {
        noteServerProfile(meta, doc, docHash); meta.profileAt = up.updated_at;   // base commune des programmes comprise
        keepMeta();
        break;
      }
      if (attempt >= 2) throw new Error('profile_conflict');
      const { data: again, error: againErr } = await sb.from('profiles').select('doc,updated_at').maybeSingle();
      if (againErr) throw againErr;
      alive();
      serverAt = again?.updated_at || null;
      if (applyRemoteProfile(data, again, meta)) {
        let saved;
        applyingRemote = true;
        try { sanitizeData(data); saved = save(true); } finally { applyingRemote = false; }
        if (!saved) throw new Error('storage');
        notifyAccount('merged');
      }
      keepMeta();
    }
    alive();
    // Déjà posé à la connexion ; reposé ici pour une session reprise du Trousseau (installation d'avant)
    try { localStorage.setItem(SYNC_OWNER_KEY, userId); } catch { /* redemandé au prochain changement de compte */ }
    account.lastSync = Date.now();
    account.locked = syncLockedIds.size;   // séances refusées par le verrou : ni erreur, ni perte
    account.netBack = false;
    syncRetryStep = 0;
    return true;
  } catch (e) {
    if (e?.message === 'reset') return false;   // état oublié entre-temps : rien à signaler
    // Hors ligne ou serveur indisponible : on réessaiera ; jamais de déconnexion ici. Stockage plein : réessayer ne
    // changerait rien (l'écran le dit, le prochain enregistrement relance)
    account.error = syncErrorKind(e);
    retry = e?.message !== 'storage';
    return false;
  } finally {
    account.syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(0); }
    else if (retry) scheduleSyncRetry();
    notifyAccount();
  }
}

// ── Brouillons de texte gardés sur l'appareil ───────────────
// Objet { [clé]: texte } écrit dans localStorage à chaque changement, au nom du compte connecté (un autre compte
// ne le relit pas) : un message en cours d'écriture survit à la fermeture de l'app par iOS en arrière-plan.
// S'utilise comme un objet ordinaire (drafts[k] = v, delete drafts[k]). 30 brouillons au plus, les plus récents.
function deviceDrafts(storageKey, max = 30) {
  const who = () => account.user?.id || '';
  const read = () => {
    try { const c = JSON.parse(localStorage.getItem(storageKey)); return c && c.userId === who() && c.drafts && typeof c.drafts === 'object' ? c.drafts : {}; }
    catch { return {}; }
  };
  const write = drafts => {
    try {
      const keys = Object.keys(drafts);
      if (!keys.length) { localStorage.removeItem(storageKey); return; }
      const kept = Object.fromEntries(keys.slice(-max).map(k => [k, drafts[k]]));
      localStorage.setItem(storageKey, JSON.stringify({ userId: who(), drafts: kept }));
    } catch { /* stockage plein ou bloqué : le brouillon reste à l'écran */ }
  };
  return new Proxy({}, {
    get: (_, k) => (typeof k === 'string' && Object.hasOwn(read(), k) ? read()[k] : undefined),
    set: (_, k, v) => { const d = read(); delete d[k]; if (String(v ?? '') !== '') d[k] = String(v); write(d); return true; },
    deleteProperty: (_, k) => { const d = read(); delete d[k]; write(d); return true; },
    has: (_, k) => Object.hasOwn(read(), k),
    ownKeys: () => Object.keys(read()),
    getOwnPropertyDescriptor: (_, k) => (Object.hasOwn(read(), k) ? { value: read()[k], enumerable: true, configurable: true, writable: true } : undefined),
  });
}
