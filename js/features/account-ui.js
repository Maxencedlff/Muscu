// ═══════════════════════════════════════════════════════════
//  Compte : cellule en tête des Réglages (façon identifiant Apple), écran Réglages › Compte (pseudo,
//  avatar, moyens de connexion, sauvegarde, déconnexion, suppression), carte de l'accueil, écran
//  Bienvenue au premier lancement. Les écrans plein écran (Bienvenue, e-mail, code, pseudo, avatar)
//  sont dans js/features/auth-flow.js ; la logique dans js/data/account.js et js/data/account-auth.js.
//  Jamais de mur de connexion : tout reste utilisable sans compte.
// ═══════════════════════════════════════════════════════════
'use strict';

// Logo Apple des boutons « Continuer avec Apple » (charte Apple : logo, texte, fond noir ou blanc)
const APPLE_LOGO = '<svg class="auth-btn__logo" viewBox="0 0 170 170" aria-hidden="true" focusable="false"><path fill="currentColor" d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.2-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.27 2.13-9.51 3.24-12.75 3.35-4.93.21-9.84-1.96-14.75-6.52-3.13-2.73-7.05-7.41-11.74-14.04-5.03-7.08-9.17-15.29-12.41-24.65-3.47-10.11-5.21-19.9-5.21-29.38 0-10.86 2.35-20.22 7.04-28.07 3.69-6.3 8.6-11.27 14.75-14.92s12.79-5.51 19.95-5.63c3.91 0 9.05 1.21 15.43 3.59 6.36 2.39 10.45 3.6 12.24 3.6 1.34 0 5.88-1.42 13.57-4.24 7.27-2.62 13.41-3.7 18.44-3.28 13.63 1.1 23.87 6.47 30.68 16.15-12.19 7.39-18.22 17.73-18.1 31 .11 10.34 3.86 18.94 11.23 25.77 3.34 3.17 7.07 5.62 11.22 7.36-.9 2.61-1.85 5.11-2.86 7.51zM119.11 7.24c0 8.1-2.96 15.67-8.86 22.67-7.12 8.32-15.73 13.13-25.07 12.37a25.2 25.2 0 0 1-.19-3.07c0-7.78 3.39-16.1 9.4-22.9 3-3.44 6.82-6.31 11.45-8.6 4.62-2.25 8.99-3.5 13.1-3.71.12 1.08.17 2.17.17 3.24z"/></svg>';
// « G » de Google (charte Google Identity : logo multicolore, couleurs de la marque dans l'image)
const GOOGLE_LOGO = '<svg class="auth-btn__logo" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const MAIL_ICON = '<svg class="auth-btn__logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg>';

// Page publique (aussi déclarée dans App Store Connect) ; _blank l'ouvre dans Safari, hors de l'app
const PRIVACY_URL = 'https://mdlf.app/privacy.html#compte';
const PROVIDER_NAMES = { apple: 'Apple', google: 'Google', email: t('account.providerEmail') };
// « Tu étais connecté avec … », « utilise … » : moyen de la dernière connexion
const METHOD_PHRASE = { apple: 'Apple', google: 'Google', email: t('account.methodEmail') };

// « e‑mail » : trait d'union insécable (U+2011), jamais coupé en fin de ligne sur un petit écran
// Boutons de connexion, du plus au moins recommandé (Bienvenue et Compte), dans l'ordre du système
// (PT.signInProviders : Apple d'abord sur iPhone, pas d'Apple sur Android). Google masqué tant que
// son client n'est pas configuré dans l'app (account.google).
const SIGN_IN_BUTTONS = {
  apple: () => `
    <button class="auth-btn auth-btn--apple" data-action="auth-provider" data-provider="apple">${APPLE_LOGO}<span>${t('account.continueApple')}</span></button>`,
  google: () => (account.google ? `
    <button class="auth-btn auth-btn--google" data-action="auth-provider" data-provider="google">${GOOGLE_LOGO}<span>${t('account.continueGoogle')}</span></button>` : ''),
  email: () => `
    <button class="auth-btn auth-btn--mail" data-action="auth-email">${MAIL_ICON}<span>${t('account.continueEmail')}</span></button>`,
};
function signInButtonsHtml() {
  return PT.signInProviders.map(p => SIGN_IN_BUTTONS[p]()).join('');
}

// Bienvenue (premier lancement, invitation du verrou) : un seul bouton principal, le premier moyen du système (Apple sur
// iPhone, Google sur Android), puis les autres en petit, côte à côte, sous « Ou continuer avec » (panel efficacité-design
// du 30/11 : trois gros boutons empilés faisaient un « mur de comptes »). Charte Apple : « Continuer avec Apple » jamais
// plus petit qu'un autre moyen. Le nom lu par VoiceOver reprend la phrase entière (WCAG 2.5.3 : il contient le texte vu)
// Google en petit : le « G » seul (charte Google Identity : jamais « Google » seul sur un bouton ; « Continuer avec Google »
// ne tient pas dans une demi-largeur d'iPhone), nommé en entier pour VoiceOver. Apple n'est jamais un moyen secondaire :
// sur iPhone il est le bouton principal, et il n'existe pas sur Android
const SIGN_IN_ALT = {
  google: () => `<button class="auth-btn auth-btn--alt auth-btn--google auth-btn--icon" data-action="auth-provider" data-provider="google" aria-label="${t('account.continueGoogle')}">${GOOGLE_LOGO}</button>`,
  email: () => `<button class="auth-btn auth-btn--alt auth-btn--mail" data-action="auth-email" aria-label="${t('account.continueEmail')}">${MAIL_ICON}<span>${t('account.emailShort')}</span></button>`,
};
function welcomeSignInHtml() {
  const [main, ...alt] = PT.signInProviders.filter(p => p !== 'google' || account.google);
  if (!main) return '';
  const others = alt.length ? `
      <p class="auth-alt__title" id="authAltTitle">${t('account.orContinue')}</p>
      <div class="auth-alt" role="group" aria-labelledby="authAltTitle">${alt.map(p => SIGN_IN_ALT[p]()).join('')}</div>` : '';
  return `<div class="auth-buttons">${SIGN_IN_BUTTONS[main]()}</div>${others}`;
}

// Pastille d'avatar : l'emoji choisi, sinon l'initiale du pseudo sur un disque gris (comme Contacts),
// sinon (déconnecté ou sans pseudo) une silhouette dans un cercle, comme Réglages d'iOS (l'haltère est l'onglet Entraînement).
// uid (compte montré, le mien par défaut) : sa photo de profil, si je peux la voir, est posée PAR-DESSUS
// (js/data/profile-photo.js) ; pas encore lue, ou image qui ne charge pas : l'emoji ou l'initiale reste visible.
function avatarHtml(size = 'm', emoji = account.profile?.avatar, username = account.profile?.username, uid = account.user?.id) {
  const e = account.user ? validAvatar(emoji) : null, initial = account.user ? avatarInitial(username) : '';
  const id = account.user && typeof uid === 'string' && PPH_ID_RE.test(uid) ? uid : null;
  const url = id ? profilePhotoUrl(id) : null;
  const tag = id ? ` data-pph="${id}"` : '', photo = url ? pphImgHtml(url) : '', on = url ? ' avatar--photo' : '';
  if (e) return `<span class="avatar avatar--${size}${on}" aria-hidden="true"${tag}>${esc(e)}${photo}</span>`;
  if (initial) return `<span class="avatar avatar--${size} avatar--initial${on}" aria-hidden="true"${tag}>${esc(initial)}${photo}</span>`;
  return `<span class="avatar avatar--${size} avatar--empty${on}" aria-hidden="true"${tag}>${icon('person.crop.circle', size === 'xl' ? 40 : 28)}${photo}</span>`;
}
function accountName() { return account.profile?.username || t('account.myAccount'); }
function providerLine(user = account.user) {
  const p = primaryProvider(user);
  return p ? t('account.signedInWith', { how: p === 'email' ? t('account.emailCodePlain') : PROVIDER_NAMES[p] }) : t('account.signedIn');
}

// ── Réglages : cellule du compte en tête ────────────────────

// Absente dans le navigateur ou une coquille iOS sans le module
function renderAccountGroup() {
  if (!accountAvailable()) return '';
  return `
        <div class="group account-head" id="accountGroup">${renderAccountGroupInner()}</div>`;
}

function renderAccountGroupInner() {
  if (!account.ready) {
    return `<div class="cell account-cell"><span class="cell__body"><span class="cell__sub">${t('account.loading')}</span></span></div>`;
  }
  const signedIn = !!account.user;
  const name = signedIn ? accountName() : t('account.signIn');
  const info = signedIn ? null : accountReconnectInfo();
  const sub = signedIn ? t('account.cellSub') : info?.ended ? t('account.signedOut') : info ? t('account.cellSubReconnect') : t('account.cellSubOut');
  return `
          <button class="cell cell--nav account-cell${signedIn ? '' : ' account-cell--out'}" data-action="go-account" aria-label="${esc(signedIn ? `${name}, ${sub}` : `${name}. ${sub}`)}">
            ${avatarHtml('l')}
            <span class="cell__body"><span class="account-cell__name">${esc(name)}</span><span class="cell__sub">${esc(sub)}</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
}

// ── Écran Compte ────────────────────────────────────────────

// « Sauvegardé aujourd'hui à 10:02 », « hier à … », « le 21 oct. à … »
function savedAtText(ts) {
  const d = new Date(ts), time = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  const days = daysAgo(ts);
  if (days <= 0) return t('account.savedToday', { time });
  if (days === 1) return t('account.savedYesterday', { time });
  return t('account.savedOn', { date: d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }), time });
}

function syncStatusText() {
  if (account.syncing) return t('account.syncing');
  if (account.error === 'offline') return t('account.syncOffline');
  if (account.error === 'conflict') return t('account.syncConflict');
  if (account.error) return t('account.syncError', { phone: thisPhone() });
  // Heure fixe plutôt que « il y a N min » : la ligne n'est redessinée qu'à la sauvegarde suivante
  if (account.lastSync) return t('account.syncSaved', { when: savedAtText(account.lastSync), count: t('common.sessions', { n: String((data.history || []).length) }) });
  return t('account.syncPending');
}

// Ligne d'un moyen de connexion : relié (avec « Retirer » dans sa feuille), « Ajouter », ou pour
// l'e-mail d'un compte qui a déjà une adresse (Google) : relié aussi pour l'utilisateur, la connexion
// par code à cette adresse marche déjà (signInEmailOf), sans identité à retirer
function methodState(provider, user = account.user) {
  if (identityOf(user, provider)) return 'linked';
  return provider === 'email' && signInEmailOf(user) ? 'active' : 'add';
}
const METHOD_VALUE = { linked: t('account.methodLinked'), active: t('account.methodLinked'), add: t('account.methodAdd') };
function methodCellHtml({ provider, label }) {
  const state = methodState(provider);
  const logo = { apple: APPLE_LOGO, google: GOOGLE_LOGO, email: MAIL_ICON }[provider];
  // Adresse affichée pour l'e-mail seulement : celle qui reçoit les codes (le nom donné par Google
  // n'est jamais repris)
  const addr = provider === 'email' && state !== 'add' ? signInEmailOf(account.user) || identityOf(account.user, 'email')?.identity_data?.email || '' : '';
  const sub = esc(addr);
  return `
          <button class="cell ${state === 'add' ? 'cell--action' : 'cell--nav'} method-cell method-cell--${provider}" data-action="account-method" data-provider="${provider}"
            aria-label="${esc(`${label}, ${METHOD_VALUE[state].toLowerCase()}`)}">
            <span class="method-cell__logo" aria-hidden="true">${logo}</span>
            <span class="cell__body"><span class="cell__title">${label}</span>${sub ? `<span class="cell__sub cell__sub--1">${sub}</span>` : ''}</span>
            <span class="cell__value ${state === 'add' ? 'method-cell__add' : ''}">${METHOD_VALUE[state]}</span>
            ${state === 'add' ? '' : icon('chevron.right', 16)}
          </button>`;
}

function renderAccount() {
  const back = { title: t('account.title') };
  if (!accountAvailable()) return `<div class="view view--grouped account-view">${navBar(back)}<div class="scr"></div></div>`;
  if (!account.user) {
    // iPhone restauré (compte de l'appareil sans session) : on dit avec quoi se reconnecter ; session
    // finie hors de l'app (compte supprimé, connexion expirée) : on le dit, avec le moyen d'avant
    const info = accountReconnectInfo();
    const title = info?.ended ? t('account.signedOutTitle') : info ? t('account.reconnectTitle') : t('account.backupTitle');
    const lead = info?.ended ? `${sessionEndedText()} ${reconnectLine(info)}.`
      : info ? t('account.reconnectLead', { line: reconnectLine(info) })
      : t('account.outLead', { phone: newPhone() });
    return `
    <div class="view view--grouped account-view account-view--out">
      ${navBar(back)}
      <div class="scr">
        <div class="account-hero">
          ${avatarHtml('xl')}
          <h2 class="account-hero__name">${title}</h2>
          <p class="account-hero__sub">${esc(lead)}</p>
          ${info ? '' : `<p class="account-hero__sub">${t('account.alreadyAccount')}</p>`}
        </div>
        <div class="auth-buttons">${signInButtonsHtml()}</div>
        <p class="account-foot">${PT.accountFoot()} <button class="link-inline" data-action="account-privacy">${t('account.privacy')}</button></p>
      </div>
    </div>`;
  }
  const p = account.profile;
  // Apple : seulement là où il se relie (iPhone), ou déjà relié au compte (créé sur iPhone : on peut le retirer)
  const methods = LOGIN_PROVIDERS.filter(m => (m.provider !== 'google' || account.google || identityOf(account.user, 'google'))
    && (m.provider !== 'apple' || appleSignInHere() || identityOf(account.user, 'apple')));
  return `
    <div class="view view--grouped account-view">
      ${navBar(back)}
      <div class="scr">
        <div class="account-hero">
          ${avatarHtml('xl')}
          <h2 class="account-hero__name">${esc(accountName())}</h2>
          <p class="account-hero__sub">${esc(providerLine())}</p>
        </div>

        <div class="group">
          <button class="cell cell--nav" data-action="account-edit-username">
            <span class="cell__body"><span class="cell__title">${t('auth.usernameTitle')}</span></span>
            <span class="cell__value">${p?.username ? esc(p.username) : t('account.choose')}</span>
            ${icon('chevron.right', 16)}
          </button>
          ${profilePhotoOn() && !pph.state?.banned ? '' : `<button class="cell cell--nav" data-action="account-edit-avatar">
            <span class="cell__body"><span class="cell__title">${t('account.avatar')}</span></span>
            ${validAvatar(p?.avatar) ? `<span class="cell__value account-emoji" aria-label="${esc(avatarName(p.avatar))}">${esc(p.avatar)}</span>`
              : `<span class="cell__value">${t('account.none')}</span>`}
            ${icon('chevron.right', 16)}
          </button>`}${profilePhotoCellHtml()}
        </div>
        <div class="group-foot">${profilePhotoOn() ? t('account.profileFootPhoto', { coach: myCoachWord('ton') })
          : t('account.profileFoot')}</div>
${referralGroupHtml()}

        <div class="group-title">${t('account.methodsTitle')}</div>
        <div class="group">${methods.map(methodCellHtml).join('')}</div>
        <div class="group-foot">${t('account.methodsFoot')}</div>

        <div class="group-title">${t('account.backupGroup')}</div>
        <div class="group">
          <div class="cell">
            <span class="cell__body">
              <span class="cell__title">${t('account.autoBackup')}</span>
              <span class="cell__sub" id="syncStatus">${esc(syncStatusText())}</span>
            </span>
          </div>
          <button class="cell cell--action" data-action="account-sync" ${account.syncing ? 'disabled' : ''}><span class="cell__title">${t('account.backupNow')}</span></button>
        </div>
        <div class="group-foot">${t('account.backupFoot', { phone: thePhone() })} <button class="link-inline" data-action="account-privacy">${t('account.privacy')}</button></div>
${renderNewsletterGroup()}

        <div class="group group--gap">
          <button class="cell cell--action" data-action="account-sign-out"><span class="cell__title">${t('account.signOut')}</span></button>
        </div>
        <div class="group-foot">${t('account.signOutFoot', { phone: thisPhone() })}</div>
        <div class="group">
          <button class="cell cell--destructive" data-action="account-delete"><span class="cell__title">${t('account.deleteAccount')}</span></button>
        </div>
      </div>
    </div>`;
}
SCREENS.set('account', { render: () => renderAccount(), enter: () => { if (account.user) { newsletterRefresh({ minAge: 30_000 }); profilePhotoRefresh(); } } });

// Parrainage (js/data/referral.js) : « Parrainé par … », ou la saisie du code pendant les 30 jours qui
// suivent la création du compte ; rien ensuite. L'état est relu une fois, puis l'écran redessiné.
function referralGroupHtml() {
  const v = referralView();
  if (!v.known) referralLoad().then(changed => { if (changed && currentView() === 'account' && !document.activeElement?.matches?.(EDITABLE)) render(); });
  if (v.referrer) return `
        <div class="group">
          <div class="cell referral-cell">
            <span class="cell__body"><span class="cell__title">${esc(t('auth.referredBy', { name: v.referrer }))}</span></span>
          </div>
          ${referralSuggestJoin(v) ? `<button class="cell cell--action" data-action="coach-join">
            <span class="cell__body"><span class="cell__title">${t('account.referralJoin', { coach: coachWord('ce') })}</span><span class="cell__sub">${esc(t('account.referralJoinSub', { name: v.referrer }))}</span></span>
          </button>` : ''}
        </div>
        <div class="group-foot">${t('account.referralFoot')}</div>
`;
  if (!v.canEnter) return '';
  const until = v.until ? t('account.referralUntil', { date: fmtDate(v.until, 'day') }) : '';
  return `
        <div class="group">
          <button class="cell cell--nav" data-action="account-referral">
            <span class="cell__body"><span class="cell__title">${t('auth.referralCodeTitle', { coach: coachWord('un') })}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>
        <div class="group-foot">${esc(t('account.referralOptional', { until }))}</div>
`;
}

// ── Accueil : carte unique pour qui n'a pas vu l'écran Bienvenue ─────

function lsFlag(key) { try { return localStorage.getItem(key) === '1'; } catch { return false; } }
function setLsFlag(key) { try { localStorage.setItem(key, '1'); } catch { /* redemandé au prochain lancement */ } }

// « Tu étais connecté avec Apple · max.dlf »
function reconnectLine(info) {
  const how = info.method ? t('account.wasSignedInWith', { how: METHOD_PHRASE[info.method] || info.method }) : t('account.wasSignedIn');
  return info.username ? `${how} · ${info.username}` : how;
}

// La déconnexion est toujours locale (aucun appareil n'en déconnecte un autre) : compte supprimé, ou
// jeton refusé par le serveur, ou accès Apple retiré
const sessionEndedText = () => t('account.sessionEnded', { phone: thisPhone() });

// Bouton de la carte : le moyen d'avant nommé (Apple, Google : sa fenêtre directement ; e-mail :
// l'adresse préremplie, account-reconnect)
function reconnectButtonLabel(info) {
  if ((info.method === 'apple' && appleSignInHere()) || info.method === 'google') return t('account.reconnectWith', { name: PROVIDER_NAMES[info.method] });
  return info.method === 'email' ? t('account.reconnectEmail') : t('account.reconnect');
}

// Carte compacte sous « Démarrer » (titre, action, croix) : jamais devant la séance du jour.
// Session finie hors de l'app, reconnexion (iPhone restauré), sinon proposition de compte pour qui n'a
// pas vu Bienvenue.
function accountHomeCard() {
  const info = accountReconnectInfo();
  if (info?.ended) {
    // Moyen d'avant connu : reconnexion directe (même compte, s'il existe encore) ; sinon l'écran Compte
    return `
    <section class="home-card account-card account-card--reconnect" aria-labelledby="accountCardTitle">
      <div class="account-card__text">
        <h2 class="account-card__title" id="accountCardTitle">${t('account.signedOutTitle')}</h2>
        <p class="account-card__sub">${sessionEndedText()}</p>
        ${info.method || info.username ? `<p class="account-card__sub">${esc(reconnectLine(info))}</p>` : ''}
      </div>
      ${info.method ? `<button class="account-card__btn" data-action="account-reconnect">${esc(reconnectButtonLabel(info))}</button>`
        : `<button class="account-card__btn" data-action="go-account">${t('account.signIn')}</button>`}
      <button class="account-card__close" data-action="account-reconnect-close" aria-label="${t('common.close')}">${icon('xmark', 16)}</button>
    </section>`;
  }
  if (info) {
    // Titre court : une ligne à côté de la croix, même sur un iPhone SE
    return `
    <section class="home-card account-card account-card--reconnect" aria-labelledby="accountCardTitle">
      <div class="account-card__text">
        <h2 class="account-card__title" id="accountCardTitle">${t('account.resumeBackup')}</h2>
        <p class="account-card__sub">${esc(reconnectLine(info))}</p>
      </div>
      <button class="account-card__btn" data-action="account-reconnect">${esc(reconnectButtonLabel(info))}</button>
      <button class="account-card__close" data-action="account-reconnect-close" aria-label="${t('common.close')}">${icon('xmark', 16)}</button>
    </section>`;
  }
  if (!accountCardShown({ accountAvailable: accountAvailable(), ready: account.ready, signedIn: !!account.user,
    welcomeSeen: lsFlag(WELCOME_SEEN_KEY), cardClosed: lsFlag(ACCOUNT_CARD_KEY) })) return '';
  return `
    <section class="home-card account-card" aria-labelledby="accountCardTitle">
      <div class="account-card__text"><h2 class="account-card__title" id="accountCardTitle">${t('account.cardTitle')}</h2></div>
      <button class="account-card__btn" data-action="go-account">${t('account.createAccount')}</button>
      <button class="account-card__close" data-action="account-card-close" aria-label="${t('common.close')}">${icon('xmark', 16)}</button>
    </section>`;
}

// ── Premier lancement : écran Bienvenue ─────────────────────

// Code demandé avant que iOS ne ferme l'app (moins de 10 min) : { email, sentAt } ou null
function pendingCode() {
  try { const p = JSON.parse(localStorage.getItem(PENDING_CODE_KEY)); return pendingCodeValid(p) ? p : null; }
  catch { return null; }
}

// Appelé au démarrage (init.js), avant que l'écran de lancement ne disparaisse. Ouvert au tout premier
// lancement seulement (firstScreen) ; le drapeau n'est posé que sur un vrai choix (« Commencer sans
// compte », connexion réussie : auth-flow.js), l'écran revient donc si l'app est fermée avant. Un code
// demandé il y a moins de 10 min rouvre l'écran du code (iOS a pu fermer l'app pendant la lecture du mail).
// Écran ouvert : { closed } (promesse du résultat de openAuthFlow, sans l'attendre ici), sinon undefined.
async function maybeShowWelcome() {
  if (!accountAvailable()) return;
  const pending = pendingCode();
  const state = {
    accountAvailable: true, hasHistory: (data.history || []).length > 0, onboarded: !!data.onboarded,
    restored: Native.restoredAtBoot, welcomeSeen: lsFlag(WELCOME_SEEN_KEY),
    // Session gardée dans le Trousseau (elle survit à une réinstallation) : déjà connecté
    signedIn: false,
  };
  if (firstScreen(state) !== 'welcome' && !pending) return;
  state.signedIn = !!(await storedSessionUser());
  const welcome = firstScreen(state) === 'welcome';
  if (!welcome && (!pending || state.signedIn)) return;
  account.google = await Native.account.googleAvailable();
  const closed = openAuthFlow(welcome
    ? { step: 'welcome', closable: false, resume: pending }
    : { step: 'code', email: pending.email, sentAt: pending.sentAt });
  return { closed };
}

// ── Mises à jour de l'écran ─────────────────────────────────

// Données reçues du compte : écran redessiné, sauf pendant une saisie (clavier et saisie seraient
// perdus) : à la sortie du champ
const EDITABLE = 'input, textarea, [contenteditable="true"]';
function renderAfterMerge() {
  const el = document.activeElement;
  if (!el?.matches?.(EDITABLE)) { render(); return; }
  el.addEventListener('focusout', () => setTimeout(() => {
    if (!document.activeElement?.matches?.(EDITABLE)) render();
  }, 0), { once: true });
}

// Ce qui change la forme des écrans du compte (connexion, profil, moyens reliés) ; la synchro ne
// change que la ligne d'état, mise à jour sans redessiner (un tap en cours ne serait pas perdu)
function accountShapeKey() {
  const u = account.user;
  return JSON.stringify([account.ready, !!u, u?.id, account.profile?.username, account.profile?.avatar, account.google,
    (u?.identities || []).map(i => i.provider).sort(), u?.email]);
}
let accountShape = null;
onAccountChange(kind => {
  if (kind === 'merged') { renderAfterMerge(); return; }
  const shape = accountShapeKey(), changed = shape !== accountShape;
  accountShape = shape;
  const v = currentView();
  // Saisie en cours dans l'écran (pas dans le calque du compte, qui n'est pas redessiné) : on attend
  const typing = document.activeElement?.matches?.(EDITABLE) && document.getElementById('app')?.contains(document.activeElement);
  if (changed && ['settings', 'account', 'dashboard'].includes(v) && !typing) { render(); return; }
  const status = document.getElementById('syncStatus');
  if (status) status.textContent = syncStatusText();
  const btn = document.querySelector('[data-action="account-sync"]');
  if (btn) btn.disabled = account.syncing;
});

// ── Choix quand un autre compte se connecte ─────────────────

// Appareil vidé avant de recevoir les données du compte (copie de secours locale gardée) ; les
// réglages propres à l'appareil restent
function keepOnlyDeviceSettings() {
  const keep = {};
  for (const k of SYNC_LOCAL_ONLY) if (k !== 'history' && k !== 'trash' && data[k] !== undefined) keep[k] = data[k];
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(data)); } catch { /* copie de secours impossible */ }
  if (activeSession) endSession();
  defiCancelReminders();   // rappels des défis de l'autre compte (ceux du compte arrivent avec la fusion)
  data = Object.assign(freshData(), keep);
  resetSelections();
  save(true);
}

// Connexion sur un iPhone qui contient les séances d'un autre compte
async function askMergeOtherAccount(n, pending, previous = null) {
  // pending : compté sur l'état de synchro de l'autre compte (toutes les séances si sa session a pris
  // fin hors de l'app). previous : compte d'avant connu seulement par la copie iCloud de l'app, sans
  // état de synchro : rien n'est promis (ni « elles restent », ni « nulle part ailleurs »)
  const from = previous ? [LOGIN_PROVIDERS.find(p => p.provider === previous.method)?.label, previous.username].filter(Boolean).join(' · ') : '';
  const where = previous ? t('account.mergePrevious', { n, from: from ? ` (${from})` : '' })
    : !pending ? t('account.mergeStays', { n })
    : pending === n ? t('account.mergePendingAll', { n })
    : t('account.mergePendingSome', { n: String(pending) });
  const count = t('common.sessions', { n: String(n) });
  const choice = await dialog({ type: 'sheet', title: t('account.mergeTitle', { phone: thisPhone() }),
    message: t(previous ? 'account.mergeMsgPrevious' : 'account.mergeMsgOther', { phone: ThisPhone(), count, where }),
    actions: [
      { label: t('account.mergeAdd'), value: 'add', style: 'preferred' },
      { label: t('account.mergeRemove', { phone: thisPhone() }), value: 'replace', style: 'destructive' },
      { label: t('common.cancel'), value: null, style: 'cancel' },
    ] });
  if (choice === 'replace') keepOnlyDeviceSettings();
  return choice || null;
}

// Compte tout neuf alors qu'un compte d'avant a laissé une trace sur cet iPhone (res.hadAccount) :
// sans doute un autre moyen de connexion qu'à l'origine (Google au lieu d'Apple…), ce qui crée un
// second compte. Affiché sur l'écran du pseudo qui suit, avec « Me reconnecter autrement »
// (auth-flow.js). Sans indice, rien d'inquiétant : une ligne discrète sous « Plus tard » suffit.
function newAccountNotice(res) {
  return res?.isNew && res.hadAccount ? t('account.newAccountNotice') : '';
}

// Connexion réussie (Apple, Google ou code) : ce qui est arrivé (récupéré) et parti (sauvegardé) ;
// synchro ratée : réseau ou serveur, « récupération » sur un iPhone qui n'avait encore rien
function signedInToast(res) {
  if (res.reason === 'sync') {
    if (res.error === 'offline') return t(res.newDevice ? 'account.toastOfflineLoad' : 'account.toastOfflineBackup');
    return t(res.newDevice ? 'account.toastFailLoad' : 'account.toastFailBackup');
  }
  // Court (une ligne de toast sur un iPhone SE) : « 120 séances récupérées, 3 sauvegardées »
  const parts = [];
  if (res.received) parts.push(t('account.toastReceived', { n: String(res.received) }));
  if (res.sent) parts.push(t(res.received ? 'account.toastSentShort' : 'account.toastSent', { n: String(res.sent) }));
  return parts.length ? parts.join(', ') : t('account.toastUpToDate');
}
const SIGNED_IN_TOAST_MS = 3500;

// Moyen de connexion ajouté ou retiré depuis moins de 24 h : suppression refusée (par le serveur aussi), date dite
async function identityRecentDialog(retryAt) {
  const when = retryAt ? t('account.deleteFrom', { date: fmtDate(retryAt, 'day'), time: fmtTime(retryAt) }) : t('account.deleteIn24h');
  await dialog({ title: t('account.deleteLaterTitle'),
    message: t('account.deleteLaterMsg', { when }),
    actions: [{ label: t('common.ok'), style: 'preferred' }] });
}

const APPLE_MANUAL_REVOKE = PT.appleManualRevoke;

// Supprime le compte après la confirmation d'identité, puis propose de garder les données locales
async function deleteAccountFlow() {
  // Refus connu d'avance : pas de nouvelle connexion demandée pour rien
  const hold = linkedIdentityHoldUntil(account.user);
  if (hold) { await identityRecentDialog(hold); return; }
  if (!(hasApple(account.user) && appleSignInHere()) && !(await accountRecentlyAuthenticated())) {
    const ok = await reauthenticate('delete');
    if (!ok) return;
  }
  const res = await accountDelete();
  if (res.reason === 'cancel') return;
  if (res.reason === 'identity_recent') { await identityRecentDialog(res.retryAt); return; }
  if (res.reason === 'reauth') { showToast(t('account.reauthFirst'), { error: true }); return; }
  if (!res.ok) {
    const msg = { apple: navigator.onLine === false ? authErrorText('offline') : t('account.appleFailed'), other_account: authErrorText('other_account') }[res.reason] || t('account.deleteFailed');
    showToast(msg, { error: true });
    return;
  }
  const wipe = await dialog({ type: 'sheet', title: t('account.deletedTitle'),
    message: t('account.deletedMsg', { phone: thisPhone() }),
    actions: [
      { label: t('account.deletedKeep', { phone: thisPhone() }), value: 'keep', style: 'preferred' },
      { label: t('account.deletedWipe'), value: 'wipe', style: 'destructive' },
    ] });
  if (wipe === 'wipe') wipeLocalData();
  if (currentView() === 'account') goBack(); else render();
  if (res.apple && !res.revoked) {
    await dialog({ title: t('account.lastStep'), message: APPLE_MANUAL_REVOKE, actions: [{ label: t('common.ok'), style: 'preferred' }] });
  } else showToast(t('account.deletedToast'));
}

// Nouvelle connexion avec un moyen déjà relié (Apple, Google ou un code par e-mail) : avant la
// suppression d'un compte sans Apple (exigée par le serveur), et avant l'ajout d'un moyen de connexion
// (confort : le serveur ne l'exige pas, mais relier un moyen sur une session restée ouverte n'a pas à
// être aussi simple qu'un tap). true si la session est maintenant récente.
const REAUTH_LABELS = { apple: t('account.reauthApple'), google: t('account.reauthGoogle'), email: t('account.reauthEmail') };
const REAUTH_PURPOSE = { delete: t('account.reauthDelete'), link: t('account.reauthLink') };
async function reauthenticate(purpose = 'delete') {
  const methods = reauthMethods();
  if (!methods.length) { showToast(t('account.reauthNone'), { error: true }); return false; }
  const choice = methods.length === 1 && purpose === 'delete' ? methods[0] : await dialog({ type: 'sheet', title: t('account.reauthTitle'),
    message: REAUTH_PURPOSE[purpose],
    actions: [
      ...methods.map((m, i) => ({ label: REAUTH_LABELS[m], value: m, style: i ? 'default' : 'preferred' })),
      { label: t('common.cancel'), value: null, style: 'cancel' },
    ] });
  if (choice === 'google' || choice === 'apple') {
    const r = choice === 'google' ? await accountReauthGoogle() : await accountReauthApple();
    if (r.ok) return true;
    if (r.reason !== 'cancel') showToast(authErrorText(r.kind || 'provider'), { error: true });
    return false;
  }
  if (choice !== 'email') return false;
  const sent = await accountReauthEmailStart();
  if (!sent.ok) { showToast(authErrorText(sent.kind), { error: true }); return false; }
  return (await openAuthFlow({ step: 'code', mode: 'reauth', email: signInEmailOf(account.user), sentAt: sent.sentAt })) === 'reauth';
}

// Feuille d'un moyen de connexion : retirer (s'il en reste un autre) ou ajouter
async function methodAction(provider) {
  const label = LOGIN_PROVIDERS.find(p => p.provider === provider)?.label || provider;
  if (identityOf(account.user, provider)) {
    if (!canUnlink(account.user, provider)) {
      await dialog({ title: t('account.onlyMethodTitle', { name: label }), message: t('account.onlyMethodMsg'), actions: [{ label: t('common.ok'), style: 'preferred' }] });
      return;
    }
    const apple = provider === 'apple' && appleSignInHere();
    if (!(await confirmSheet(t('account.unlinkTitle', { name: label }), t('account.unlinkMsg', { name: PROVIDER_NAMES[provider], extra: apple ? ` ${t('account.appleWillConfirm')}` : '' }), t('account.unlinkBtn', { name: label })))) return;
    const r = await accountUnlink(provider);
    if (r.reason === 'cancel') return;
    // Retrait d'Apple non révoqué : l'alerte (qui remplace tout toast) le dit elle-même
    if (r.ok && provider === 'apple' && !r.revoked) { await dialog({ title: t('account.appleRemovedTitle'), message: APPLE_MANUAL_REVOKE, actions: [{ label: t('common.ok'), style: 'preferred' }] }); return; }
    showToast(r.ok ? t('account.unlinked', { name: label }) : authErrorText(r.kind), { error: !r.ok });
    return;
  }
  // E-mail d'un compte qui a déjà une adresse (Google) : rien à ajouter, les codes y arrivent déjà
  if (provider === 'email' && !canAddEmail(account.user)) {
    const addr = signInEmailOf(account.user);
    await dialog({ title: t('account.codeSignInTitle'),
      message: addr ? t('account.codeSignInMsg', { email: addr }) : authErrorText('email_unconfirmed'),
      actions: [{ label: t('common.ok'), style: 'preferred' }] });
    return;
  }
  // Session ancienne : nouvelle connexion avec un moyen déjà relié avant d'en ajouter un
  if (!(await accountRecentlyAuthenticated()) && !(await reauthenticate('link'))) return;
  if (provider === 'email') { await openAuthFlow({ step: 'email', mode: 'link' }); return; }
  const r = await accountLink(provider);
  if (r.reason === 'cancel') return;
  // Déjà relié à un autre compte : la marche à suivre, pas une impasse
  if (r.kind === 'identity_exists') { await identityExistsDialog(provider); return; }
  showToast(r.ok ? t('account.linked', { name: label }) : authErrorText(r.kind || 'provider'), { error: !r.ok });
}

async function identityExistsDialog(provider) {
  await dialog({ title: identityExistsTitle(provider), message: identityExistsText(provider), actions: [{ label: t('common.ok'), style: 'preferred' }] });
}

// Moyen à utiliser pour se reconnecter à ce compte (« Se déconnecter »)
function reconnectHint() {
  const c = readLoginCache();
  const m = (c?.userId === account.user?.id && c.method) || primaryProvider(account.user);
  if (m === 'email' && signInEmailOf(account.user)) return t('account.hintEmail', { email: signInEmailOf(account.user) });
  return m ? t('account.hintMethod', { how: METHOD_PHRASE[m] }) : t('account.hintAny');
}
// « Se déconnecter ? » : ce qui n'est pas encore sauvegardé et avec quoi revenir
function signOutMessage() {
  const n = account.user ? accountPendingCount(account.user.id) : 0;
  const pending = n ? t('account.signOutPending', { n: String(n), phone: thisPhone() })
    : t('account.signOutKept', { phone: thisPhone() });
  return `${pending} ${reconnectHint()}`;
}

registerActions({
  'go-account': () => navigate('account'),
  'account-referral': () => { openAuthFlow({ step: 'referral', mode: 'referral' }); },
  'account-privacy': () => { window.open(PRIVACY_URL, '_blank'); },
  // Fermer la carte du compte ferme aussi la carte « Sauvegarde tes séances » (même titre) pour 30 jours (js/data/backup.js)
  'account-card-close': () => { setLsFlag(ACCOUNT_CARD_KEY); try { localStorage.setItem(BACKUP_CARD_KEY, String(Date.now())); } catch { /* rien */ } haptic(); render(); },
  'account-reconnect-close': () => { accountDismissReconnect(); haptic(); render(); },
  // Carte de reconnexion : le moyen d'avant directement (Apple, Google), l'adresse préremplie (code)
  'account-reconnect': async () => {
    const info = accountReconnectInfo();
    if ((info?.method === 'apple' && appleSignInHere()) || (info?.method === 'google' && account.google)) { await signInWithProvider(info.method); return; }
    if (info?.method === 'email') { await openAuthFlow({ step: 'email', mode: 'signin', email: info.email || '' }); return; }
    navigate('account');
  },
  'account-sync': async () => {
    if (account.syncing) return;
    const ok = await syncNow();
    showToast(ok ? t('account.savedToast') : syncStatusText(), { error: !ok });
  },
  'account-sign-out': async () => {
    if (!(await confirmSheet(t('account.signOutTitle'), signOutMessage(), t('account.signOut')))) return;
    await accountSignOut();
    showToast(t('account.signedOut'));
  },
  'account-method': async (e, el) => { await methodAction(el.dataset.provider); },
  'account-edit-username': async () => {
    await openAuthFlow({ step: 'username', mode: 'profile' });
  },
  'account-edit-avatar': async () => {
    await openAuthFlow({ step: 'avatar', mode: 'profile' });
  },
  'account-delete': async () => {
    const apple = hasApple(account.user) && appleSignInHere();
    const message = t('account.deleteMsg', { phone: thisPhone(), confirm: t(apple ? 'account.appleWillConfirm' : 'account.confirmBySignIn') });
    // Abonnement en cours : supprimer le compte ne l'arrête pas, c'est Apple qui facture. On le dit et
    // on mène à la gestion chez Apple (exigence d'Apple pour la suppression de compte :
    // https://developer.apple.com/support/offering-account-deletion-in-your-app/)
    if (typeof accessStatus === 'function' && accessStatus() === 'active') {
      // Android avant Google Play (Native.store.available faux) : pas de bouton vers une boutique qui ne vend rien ici
      const choice = await dialog({ type: 'sheet', title: t('account.deleteTitle'),
        message: `${PT.payDeleteActive} ${message}`,
        actions: [
          ...(!Native.store.soon ? [{ label: PT.payManage, value: 'manage', style: 'preferred' }] : []),
          { label: t('account.deleteAccount'), value: 'delete', style: 'destructive' },
          { label: t('common.cancel'), style: 'cancel' },
        ] });
      if (choice === 'manage') { window.open(payManageUrl(), '_blank'); return; }
      if (choice !== 'delete') return;
    } else if (!(await confirmSheet(t('account.deleteTitle'), message, t('account.deleteAccount')))) return;
    await deleteAccountFlow();
  },
});
