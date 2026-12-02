// ═══════════════════════════════════════════════════════════
//  Réglages › Notifications (app iOS, compte connecté) et toucher d'une notification
//  Donnée et appels : js/data/push.js. Contrat : docs/NOTIFICATIONS.md
// ═══════════════════════════════════════════════════════════
'use strict';

// Cellule des Réglages, groupe « Social et coach » : seulement dans l'app iOS avec un compte (les
// notifications partent du serveur vers un compte). Valeur : « Activées » / « Désactivées » / « À réactiver »
// (réglages du compte allumés, mais pas encore d'accord d'iOS sur cet iPhone : réinstallation, nouvel iPhone).
function pushSettingsCell() {
  if (!pushPossible()) return '';
  const on = pushAnyOn(push.prefs) && push.permission === 'granted';
  const value = !push.prefs ? '' : on ? t('push.on') : pushNeedsReactivate() ? t('push.reactivate') : t('push.off');
  return `
          <button class="cell cell--nav" data-action="push-open">
            ${cellIco('bell', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('push.title')}</span></span>
            <span class="cell__value">${value}</span>
            ${icon('chevron.right', 16)}
          </button>`;
}

function renderPushSettings() {
  const head = navBar({ title: t('push.title'), large: false });
  if (!pushPossible()) {
    return `<div class="view view--grouped push-view">${head}<div class="scr">
        <div class="empty-note">${PT.pushUnavailable}</div></div></div>`;
  }
  if (!push.prefs) {
    const note = push.error
      ? `<div class="group"><button class="cell cell--action" data-action="push-retry"><span class="cell__body"><span class="cell__title">${push.error === 'offline' ? t('push2.noInternet') : t('push2.serverNoReply')}</span><span class="cell__sub">${push.retriedAt ? t('push2.stillNoReply', { time: new Date(push.retriedAt).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) }) : t('push2.tapRetry')}</span></span></button></div>`
      : `<div class="empty-note">${t('push2.loading')}</div>`;
    return `<div class="view view--grouped push-view">${head}<div class="scr">${note}</div></div>`;
  }
  const denied = push.permission === 'denied';
  const unavailable = push.permission === 'unavailable';
  // Réinstallation ou nouvel iPhone : les réglages du compte sont allumés, mais rien n'arrivera ici avant
  // l'accord d'iOS et le jeton. Interrupteurs montrés éteints (vrai pour cet iPhone), une ligne pour réactiver.
  const reactivate = pushNeedsReactivate();
  const blocked = denied || unavailable || reactivate;
  const warn = reactivate ? `
        <div class="group">
          <button class="cell cell--action" data-action="push-reactivate"${push.busy ? ' aria-disabled="true"' : ''}${push.busy === 'reactivate' ? ' aria-busy="true"' : ''}>
            <span class="cell__body"><span class="cell__title">${t('push2.reactivateTitle')}</span>
              <span class="cell__sub">${t('push2.reactivateSub', { phone: ThePhone() })}</span></span>
          </button>
        </div>` : denied ? `
        <div class="group">
          <button class="cell cell--nav" data-action="push-open-ios-settings">
            <span class="cell__body"><span class="cell__title">${t('push2.deniedTitle', { phone: thePhone() })}</span>
              <span class="cell__sub">${t('push2.deniedSub')}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>` : unavailable ? `
        <div class="group"><div class="cell"><span class="cell__body"><span class="cell__title">${t('push2.updateTitle')}</span>
          <span class="cell__sub">${t('push2.updateSub')}</span></span></div></div>` : '';
  const rows = pushShownTypes().map(type => {
    const on = !blocked && push.prefs[type.id] === true;
    const busy = push.busy === type.id;
    return `
          <button class="cell" data-action="push-toggle" data-kind="${type.id}" role="switch" aria-checked="${on}"${blocked || push.busy ? ' aria-disabled="true"' : ''}${busy ? ' aria-busy="true"' : ''}>
            <span class="cell__body"><span class="cell__title">${esc(type.title)}</span>
              <span class="cell__sub">${esc(type.sub)}</span></span>
            ${switchHtml(on)}
          </button>`;
  }).join('');
  return `<div class="view view--grouped push-view">${head}<div class="scr">${warn}
        <div class="group-title">${t('push2.notifyMe')}</div>
        <div class="group${blocked ? ' group--disabled' : ''}">${rows}
        </div>
        <div class="group-foot">${t('push2.foot')}</div>${typeof visioVoipSettingsHtml === 'function' ? visioVoipSettingsHtml() : ''}
      </div></div>`;
}

SCREENS.set('notifications', { render: () => renderPushSettings(), enter: () => { pushLoad(); } });

// Écran affiché redessiné quand l'état change (lecture, interrupteur)
onPushChange(() => {
  const v = currentView();
  if (v === 'notifications' || v === 'settings') render();
});

const PUSH_SOCIAL_KINDS = new Set(['follow_request', 'reaction', 'comment']);
// Toucher d'une notification (lancement à froid compris : iOS la garde jusqu'à cet abonnement)
function openPushTarget(p) {
  const target = pushTarget(p, data.history || []);
  if (!target) return;
  if (activeSession && currentView() === 'session') return;   // jamais arraché d'une séance en cours
  closeTransientUI();   // feuille ou dialogue ouvert : fermé avant de changer d'écran
  // Compte coach (onglet Coach à deux segments) : ce qui vient du social (demande d'abonnement, bravo, commentaire
  // d'un abonné) prépare le segment Social, le reste (messages, programmes) Élèves. Bravo et commentaire ouvrent la
  // séance dans l'Historique ; l'onglet Coach s'ouvre ensuite sur Social, là où est l'activité.
  const social = PUSH_SOCIAL_KINDS.has(p?.kind);
  if (target.tab === 'friends' || social) setSocialSeg(social ? 'friends' : target.seg || 'students');
  if (target.filter) { coachFilter = target.filter; coachShownN = COACH_ROWS_PAGE; }
  switchTab(target.tab, { reset: true });
  // Social masqué par la tranche d'âge (js/data/age-range.js) : l'onglet seul, jamais un écran du social
  if (target.screen && !(socialHiddenByAge() && String(target.screen).startsWith('social-'))) {
    if (target.via) navigate(makeRoute(...target.via));
    navigate(makeRoute(target.screen, ...target.params));
  }
  if (target.tab === 'friends') { if (!socialHiddenByAge()) socialRefresh(); coachRefresh(); }
}
Native.push.onTap(p => { try { openPushTarget(p); } catch { /* écran indisponible : l'app s'ouvre simplement */ } });
// Reçue app ouverte : badges du social et du coach relus sans attendre
Native.push.onReceive(() => { if (account.user) { socialRefresh({ minAge: 0 }); coachRefresh(); } });

// Échec d'un allumage ou d'une réactivation : refus d'iOS expliqué avec un lien vers Réglages, sinon un message
async function pushExplainFailure(reason) {
  if (reason === 'denied') {
    const v = await dialog({ title: t('push2.deniedDlgTitle'),
      message: t('push2.deniedDlgMsg', { phone: ofThePhone() }),
      actions: [{ label: t('common.later'), style: 'cancel' }, { label: t('push2.openSettings'), value: 'open', style: 'preferred' }] });
    if (v === 'open') Native.push.openSettings();
    return;
  }
  if (reason !== 'busy') showToast(PUSH_FAIL_TEXT[reason] ? t(PUSH_FAIL_TEXT[reason]) : t('push2.notSaved'), { error: true });
}

const PUSH_FAIL_TEXT = {   // clés du dictionnaire (js/core/lang/*/restes.js)
  register: 'push2.failRegister',
  offline: 'push2.failOffline',
};

registerActions({
  'push-open': () => navigate('notifications'),
  // Heure de l'essai affichée si l'échec revient : sinon le message réapparaît identique et on croit
  // que le toucher n'a rien fait
  'push-retry': () => { push.error = null; push.retriedAt = Date.now(); render(); pushLoad(); },
  'push-open-ios-settings': () => { Native.push.openSettings(); },
  'push-reactivate': async (e, el) => {
    if (el.getAttribute('aria-disabled') === 'true') return;
    haptic();
    const r = await pushReactivate();
    if (!r.ok) await pushExplainFailure(r.reason);
  },
  'push-toggle': async (e, el) => {
    if (el.getAttribute('aria-disabled') === 'true') {
      if (push.permission === 'denied') showToast(t('push2.toggleDenied', { phone: ofThePhone() }));
      else if (pushNeedsReactivate()) showToast(t('push2.toggleReactivate', { phone: thisPhone() }));
      return;
    }
    const id = el.dataset.kind;
    const on = !(push.prefs?.[id] === true);
    haptic();
    const r = await pushSetPref(id, on);
    if (!r.ok) await pushExplainFailure(r.reason);
  },
});

// ── Demande en contexte (js/data/push.js, pushAskCheck) ─────
// Feuille d'iOS, une à la fois, seulement si l'écran qui l'a demandée est toujours là et qu'aucune autre
// feuille n'est ouverte. Le serveur ne montre jamais le texte d'un message : c'est dit dans la feuille.
const PUSH_ASK_TEXT = {
  get student() {
    return { title: t('push2.askStudentTitle', { coach: myCoachWord('ton') }),
      message: t('push2.askStudentMsg', { coach: myCoachWord('ton'), he: myCoachWord('il') }) };
  },
  get coach() { return { title: t('push2.askCoachTitle'), message: t('push2.askCoachMsg') }; },
};
let pushAsking = false;
async function pushAskInContext(role, stillHere = () => true) {
  if (pushAsking || !PUSH_ASK_TEXT[role]) return;
  pushAsking = true;
  try {
    const d = await pushAskCheck(role);
    if (d === 'done') { pushAskDone(); return; }
    if (d !== 'ask' || !stillHere() || document.querySelector('.ios-dialog:not(.ios-dialog--out), .sheet-root:not(.sheet-root--out)')) return;
    if (activeSession && currentView() === 'session') return;
    const v = await dialog({ type: 'sheet', ...PUSH_ASK_TEXT[role],
      actions: [{ label: t('push2.enable'), value: 'on', style: 'preferred' }, { label: t('common.later'), style: 'cancel' }] });
    if (v !== 'on') { pushAskLater(); return; }
    haptic();
    const r = await pushEnableFor(role);
    if (r.ok) { pushAskDone(); showToast(t('push2.enabled')); return; }
    // Refus d'iOS (la fenêtre ne reviendra pas : ligne vers Réglages dans la conversation) ou build sans le module
    if (r.reason === 'denied' || r.reason === 'unavailable') { pushAskDone(); return; }
    pushAskLater();
    await pushExplainFailure(r.reason);
  } catch { /* écran parti, réseau : redemandé à la prochaine occasion */ } finally { pushAsking = false; }
}

// Conversation, notifications refusées dans iOS : réglages de l'app dans l'app Réglages (module MdlfPush,
// openSettings) ; build où il ne répond pas : Réglages › Notifications de l'app, qui l'explique
async function pushOpenIosSettingsChat() {
  if (!(await Native.push.openSettings())) navigate('notifications');
}
registerActions({ 'push-open-ios-settings-chat': () => { pushOpenIosSettingsChat(); } });

// ── Rappel à l'ouverture « Notifications désactivées » (js/data/push.js, pushRemindCheck) ─────
// Appelé une fois par lancement (init.js), une fois les données du compte arrivées et Bienvenue / les
// questions de départ ouvertes s'il le fallait : rien s'il y a déjà une feuille, un écran plein, une séance.
// Une phrase sur ce qui n'arrive pas, selon le rôle ; « Activer » : fenêtre d'iOS puis les types utiles
// (pushEnableFor), ou, refusées dans iOS, les réglages de l'app dans l'app Réglages.
const PUSH_REMIND_TEXT = {
  get student() { return t('push2.remindStudent', { coach: myCoachWord('ton') }); },
  get coach() { return t('push2.remindCoach'); },
  get solo() { return t('push2.remindSolo'); },
};
const PUSH_SETTINGS_PATH = t('push2.settingsPath');
const PUSH_REMIND_DELAY_MS = 800;   // l'accueil dessiné d'abord ; Bienvenue ou les questions ouvertes avant
let pushRemindTried = false;

function pushRemindBlocked() {
  return !!activeSession || document.visibilityState === 'hidden'
    || !!document.querySelector('.auth, .onb, .min-build, ' + OPEN_MODAL_SEL);
}

function pushRemindRoleNow() {
  const r = coachRole();
  return pushRemindRole({ isCoach: r.isCoach, hasCoach: r.hasCoach, social: socialEnabled() });
}

async function pushRemindAtLaunch({ delay = PUSH_REMIND_DELAY_MS } = {}) {
  if (pushRemindTried) return;
  pushRemindTried = true;
  if (delay) await new Promise(r => setTimeout(r, delay));
  if (pushAsking || pushRemindBlocked()) return;
  const role = pushRemindRoleNow();
  pushAsking = true;   // la demande en contexte attend (une feuille à la fois)
  try {
    const d = await pushRemindCheck(role, { inSession: !!activeSession });
    if (d === 'done') { pushRemindDone(); return; }
    if (d !== 'show' || pushRemindBlocked()) return;
    const denied = push.permission === 'denied';
    const message = PUSH_REMIND_TEXT[role] + (denied ? t('push2.remindDenied', { path: PUSH_SETTINGS_PATH }) : '');
    pushRemindLater();   // compté dès qu'il est montré (app fermée sans répondre comprise)
    const v = await dialog({ type: 'sheet', title: t('push2.remindTitle'), message,
      actions: [{ label: t('push2.enable'), value: 'on', style: 'preferred' }, { label: t('common.later'), style: 'cancel' }] });
    if (v !== 'on') return;
    haptic();
    if (denied) { await pushRemindOpenSettings(role); return; }
    const r = await pushEnableFor(role);
    if (r.ok) { pushRemindDone(); showToast(t('push2.enabled')); return; }
    // Refusées dans la fenêtre d'iOS à l'instant, ou build sans le module : on ne revient pas à la charge
    if (r.reason === 'denied' || r.reason === 'unavailable') { pushRemindDone(); return; }
    await pushExplainFailure(r.reason);
  } catch { /* réseau, écran parti : redemandé à l'ouverture suivante (dans la limite) */ } finally { pushAsking = false; }
}

// Refusées dans iOS : réglages de l'app dans l'app Réglages (MdlfPush.openSettings, présent dans toute build qui a
// le module). Au retour, autorisées : les types utiles sont allumés (le toucher sur « Activer » le demandait).
// Réglages qui ne s'ouvrent pas : le chemin, en clair.
async function pushRemindOpenSettings(role) {
  if (!(await Native.push.openSettings())) { showToast(PUSH_SETTINGS_PATH, { duration: 5000 }); return; }
  const back = async () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', back);
    await pushRefreshPermission();
    if (push.permission !== 'granted') return;
    if (pushAnyOn(push.prefs)) { pushRemindDone(); return; }
    const r = await pushEnableFor(role);
    if (r.ok) { pushRemindDone(); showToast(t('push2.enabled')); }
  };
  document.addEventListener('visibilitychange', back);
}
