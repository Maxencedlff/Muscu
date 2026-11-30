// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : installer le site comme une appli, logique pure (docs/COACH_WEB.md,
//  « Installer sur cet appareil »). L'écran est dans js/desk/install.js.
//
//  Ce que le site propose, selon l'appareil :
//   - Chrome, Edge, Android (événement beforeinstallprompt reçu) : 'prompt', l'installation en un clic ;
//   - Safari sur Mac (17 et plus) : 'dock', une feuille « Fichier › Ajouter au Dock » (aucune installation par le code) ;
//   - iPhone et iPad : rien à installer, le coach y a déjà l'appli native ; une ligne l'y renvoie ('app-iphone',
//     'app-ipad'). Safari sur iPad se présente comme un Mac : il se reconnaît à son écran tactile (maxTouchPoints > 1) ;
//   - déjà installé (display-mode standalone), copie embarquée dans l'app, autre navigateur : rien (null).
// ═══════════════════════════════════════════════════════════
'use strict';

// Rappel montré une seule fois sur cet appareil, après la connexion (préférence d'affichage, aucune donnée d'élève)
const DESK_INSTALL_SEEN_KEY = 'mdlf_coach_install_seen';

const DESK_INSTALL_APP_TEXT = {
  'app-iphone': 'Sur iPhone, utilise l\'onglet Coach de l\'appli MDLF Training.',
  'app-ipad': 'Sur iPad, ouvre l\'appli MDLF Training › Coach › Mode grand écran : c\'est ce même site, dans l\'appli.',
};

/** Appareil d'après le navigateur : 'iphone', 'ipad', 'mac-safari' ou 'other'. */
function deskInstallDevice({ ua = '', maxTouchPoints = 0 } = {}) {
  if (/\b(iPhone|iPod)\b/.test(ua)) return 'iphone';
  if (/\biPad\b/.test(ua)) return 'ipad';
  if (!/\bMacintosh\b/.test(ua)) return 'other';
  if (maxTouchPoints > 1) return 'ipad';
  // « Ajouter au Dock » : Safari 17 (macOS Sonoma) et plus ; Chrome, Edge, Firefox, Opera sur Mac ne sont pas Safari
  if (/\b(Chrome|Chromium|CriOS|Edg|EdgiOS|Firefox|FxiOS|OPR)\//.test(ua)) return 'other';
  const v = ua.match(/\bVersion\/(\d+)[\d.]*.*\bSafari\//);
  return v && Number(v[1]) >= 17 ? 'mac-safari' : 'other';
}

/** Offre : 'prompt', 'dock', 'app-iphone', 'app-ipad' ou null (voir l'en-tête). */
function deskInstallOffer({ device = 'other', standalone = false, hosted = false, prompt = false } = {}) {
  if (hosted || standalone) return null;
  if (device === 'iphone') return 'app-iphone';
  if (device === 'ipad') return 'app-ipad';
  if (prompt) return 'prompt';
  if (device === 'mac-safari') return 'dock';
  return null;
}
