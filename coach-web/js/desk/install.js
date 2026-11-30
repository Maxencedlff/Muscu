// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : installer le site comme une appli (docs/COACH_WEB.md, « Installer sur cet appareil »)
//
//  Logique pure (quel appareil, quelle offre) : js/desk/install-model.js. Ici :
//   - le service worker (sw.js, réseau d'abord, rien des élèves en cache), enregistré sur le site seulement ;
//   - beforeinstallprompt gardé pour l'installation en un clic (Chrome, Edge, Android), appinstalled ;
//   - Réglages › Cet appareil : « Installer sur cet appareil » (un clic, ou la feuille « Ajouter au Dock » de Safari
//     sur Mac), ou la ligne qui renvoie à l'appli MDLF Training sur iPhone et iPad ;
//   - un rappel discret, une seule fois sur cet appareil, après la connexion (DESK_INSTALL_SEEN_KEY), qu'on ferme.
//  Rien de tout cela dans la copie embarquée de l'app (deskHosted) ni une fois le site installé (display-mode standalone).
// ═══════════════════════════════════════════════════════════
'use strict';

// prompt : l'événement beforeinstallprompt gardé (il ne sert qu'une fois) ; installed : installé pendant cette visite ;
// hint : rappel affiché pendant cette visite (montré une seule fois sur l'appareil, mais gardé jusqu'à sa fermeture)
const deskInstall = { prompt: null, installed: false, hint: false };

function deskInstallStandalone() {
  try {
    return ['standalone', 'window-controls-overlay', 'minimal-ui', 'fullscreen'].some(m => window.matchMedia(`(display-mode: ${m})`).matches)
      || window.navigator.standalone === true;
  } catch { return false; }
}
function deskInstallNow() {
  return deskInstallOffer({
    device: deskInstallDevice({ ua: navigator.userAgent || '', maxTouchPoints: navigator.maxTouchPoints || 0 }),
    standalone: deskInstall.installed || deskInstallStandalone(),
    hosted: deskHosted(),
    prompt: !!deskInstall.prompt,
  });
}

// ── Réglages › Cet appareil ─────────────────────────────────

function deskInstallSettingsHtml() {
  const o = deskInstallNow();
  if (!o) return '';
  const body = DESK_INSTALL_APP_TEXT[o]
    ? `<div class="group"><div class="row"><div class="grow">${esc(DESK_INSTALL_APP_TEXT[o])}</div></div></div>`
    : `<div class="group"><button type="button" class="row act" data-action="install">${deskIcon('install', 'sm')}<span class="grow">Installer sur cet appareil</span></button></div>
      <div class="gfoot">${o === 'dock' ? 'Safari l\'ajoute au Dock : ' : ''}MDLF Coach s'ouvre alors dans sa propre fenêtre, avec son icône, comme une appli.</div>`;
  return `<section class="narrow gap-t" aria-labelledby="h-inst"><h2 class="gh" id="h-inst">Cet appareil</h2>${body}</section>`;
}

// ── Rappel après la connexion ───────────────────────────────

function deskInstallSeen() { try { return window.localStorage.getItem(DESK_INSTALL_SEEN_KEY) === '1'; } catch { return true; } }
// Appelé une fois le tableau de bord chargé (main.js, deskRefresh), et à l'arrivée de beforeinstallprompt
function deskInstallMaybeHint() {
  if (deskInstall.hint || !desk.user || !view.dash || deskInstallSeen() || !deskInstallNow()) return;
  try { window.localStorage.setItem(DESK_INSTALL_SEEN_KEY, '1'); } catch { return; }   // sans stockage : jamais, plutôt qu'à chaque visite
  deskInstall.hint = true;
  deskInstallHintPaint();
}
function deskInstallHintPaint() {
  const o = deskInstallNow();
  let el = document.getElementById('install-hint');
  if (!o) deskInstall.hint = false;
  if (!deskInstall.hint) { el?.remove(); return; }
  const text = DESK_INSTALL_APP_TEXT[o]
    || (o === 'dock' ? 'Ajoute MDLF Coach au Dock : il s\'ouvrira dans sa propre fenêtre, avec son icône.'
      : 'Installe MDLF Coach sur cet appareil : il s\'ouvrira dans sa propre fenêtre, avec son icône.');
  const act = DESK_INSTALL_APP_TEXT[o] ? '' : `<button type="button" class="btn fill" data-action="install">${o === 'dock' ? 'Comment faire' : 'Installer'}</button>`;
  const html = `<p class="grow" id="install-hint-t">${esc(text)}</p>${act}<button type="button" class="btn ic" data-action="install-close" aria-label="Fermer">${deskIcon('close')}</button>`;
  if (!el) {
    el = document.createElement('section');
    el.id = 'install-hint'; el.className = 'ihint';
    el.setAttribute('aria-labelledby', 'install-hint-t');
    document.body.appendChild(el);
  }
  if (el.dataset.offer !== o) { el.dataset.offer = o; el.innerHTML = html; frTypoNode(el); }
}
function deskInstallHintClose() {
  const el = document.getElementById('install-hint');
  const had = el?.contains(document.activeElement);
  deskInstall.hint = false;
  el?.remove();
  if (had) document.getElementById('main')?.focus({ preventScroll: true });
}

// ── Installer ───────────────────────────────────────────────

async function deskInstallClick() {
  const o = deskInstallNow();
  if (o === 'dock') { deskInstallHintClose(); deskInstallDockOpen(); return; }
  if (o !== 'prompt') return;
  const p = deskInstall.prompt;
  deskInstall.prompt = null;   // un événement ne sert qu'une fois ; Chrome en renvoie un autre plus tard s'il le peut
  deskInstallHintClose();
  let accepted = false;
  try { await p.prompt(); accepted = (await p.userChoice)?.outcome === 'accepted'; } catch { /* fenêtre refusée par le navigateur */ }
  if (accepted) deskInstallDone();
  else deskInstallChanged();
}
function deskInstallDone() {
  deskInstall.installed = true;
  deskInstallHintClose();
  deskToast('MDLF Coach est installé sur cet appareil');
  deskInstallChanged();
}
function deskInstallChanged() {
  deskInstallHintPaint();
  if (desk.user && deskRoute().name === 'settings') deskRender();
}

// Safari sur Mac : aucune installation par le code ; deux étapes illustrées (menu Fichier, puis « Ajouter au Dock… »)
function deskInstallDockOpen() {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm inst';
  dlg.setAttribute('aria-labelledby', 'inst-t');
  const menu = items => `<span class="inst-menu" aria-hidden="true">${items.map(([t, on]) => `<span class="${on ? 'on' : ''}">${t}</span>`).join('')}</span>`;
  dlg.innerHTML = `<h2 id="inst-t" class="dlg-t">Ajouter MDLF Coach au Dock</h2>
    <ol class="inst-steps">
      <li><span class="inst-n" aria-hidden="true">1</span><div class="grow"><p>Dans la barre des menus, en haut de l'écran, ouvre <b>Fichier</b>.</p>
        <span class="inst-bar" aria-hidden="true"><span>Safari</span><span class="on">Fichier</span><span>Édition</span><span>Présentation</span></span></div></li>
      <li><span class="inst-n" aria-hidden="true">2</span><div class="grow"><p>Choisis <b>Ajouter au Dock…</b>, puis <b>Ajouter</b>.</p>
        ${menu([['Nouvelle fenêtre'], ['Nouvel onglet'], ['Ajouter au Dock…', true], ['Partager']])}</div></li>
    </ol>
    <p class="dlg-p">MDLF Coach s'ouvre ensuite depuis le Dock, dans sa propre fenêtre.</p>
    <div class="dlg-f"><button type="button" class="btn fill" data-inst="ok">J'ai compris</button></div>`;
  frTypoNode(dlg);
  document.body.appendChild(dlg);
  dlg.addEventListener('click', e => { if (e.target.closest('[data-inst]')) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  dlg.querySelector('[data-inst]').focus();
}

// ── Événements ──────────────────────────────────────────────

document.addEventListener('click', e => {
  const a = e.target.closest('[data-action]')?.dataset.action;
  if (a === 'install') deskInstallClick();
  else if (a === 'install-close') deskInstallHintClose();
});
window.addEventListener('beforeinstallprompt', e => {
  if (deskHosted()) return;
  e.preventDefault();   // pas de bandeau du navigateur : le bouton du site le remplace
  deskInstall.prompt = e;
  deskInstallChanged();
  deskInstallMaybeHint();
});
window.addEventListener('appinstalled', () => { deskInstall.prompt = null; deskInstallDone(); });

// Service worker : le site seulement (la copie embarquée dans l'app a une origine opaque, où l'accès même lève une erreur)
window.addEventListener('load', () => {
  if (deskHosted()) return;
  try {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => { /* navigateur qui refuse : le site marche sans */ });
  } catch { /* rien */ }
});
