// ═══════════════════════════════════════════════════════════
//  Onglet Social (ou Coach) : tirer pour actualiser. La bande .ptr est dessinée en tête de l'onglet par renderFriends
//  (js/features/social-ui.js) ; ce fichier la fait grandir sous le doigt et relance la lecture au lâcher.
// ═══════════════════════════════════════════════════════════
'use strict';

// Le fil déjà chargé reste affiché ; tiré vers le bas depuis le haut de la page, la bande grandit, puis au lâcher
// au-delà du seuil l'état, le fil (ou les élèves, les messages) sont relus en silence. Rien au toucher seul (un toucher
// sur iOS) ; le rebond d'iOS n'est jamais empêché (écouteurs passifs). Clavier et VoiceOver : le fil se relit déjà à
// chaque ouverture de l'onglet.
const PTR_PULL = 70;   // px tirés (après amortissement) pour déclencher
let ptr = null;        // { y0, dy } geste en cours
let ptrBusy = false;
function ptrEl() { return currentView() === 'friends' ? $('.friends-view .ptr') : null; }
function ptrShow(h, label) {
  const el = ptrEl();
  if (!el) return;
  el.style.height = `${Math.round(h)}px`;
  el.classList.toggle('ptr--ready', label === 'ready');
  el.classList.toggle('ptr--busy', label === 'busy');
  const lbl = el.querySelector('.ptr__lbl');
  if (lbl) lbl.textContent = label === 'busy' ? 'Actualisation…' : label === 'ready' ? 'Relâche pour actualiser' : 'Tire pour actualiser';
}
async function friendsPullRefresh() {
  ptrBusy = true;
  ptrShow(44, 'busy');
  try {
    if (friendsSeg() === 'students') await coachTeamEnter();
    else if (friendsSeg() === 'messages') await chatInboxEnter();
    else { await socialRefresh(); if (socialEnabled()) await socialLoadFeed(''); }
  } catch { /* l'écran dit déjà « hors ligne » */ }
  ptrBusy = false;
  ptrShow(0, '');
}
document.addEventListener('touchstart', e => {
  ptr = null;
  if (ptrBusy || e.touches.length !== 1 || !ptrEl() || window.scrollY > 0 || document.activeElement?.matches?.('input, textarea')) return;
  if (!e.target.closest?.('.friends-view')) return;
  ptr = { y0: e.touches[0].clientY, dy: 0 };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!ptr) return;
  ptr.dy = Math.max(0, (e.touches[0].clientY - ptr.y0) * 0.5);
  if (window.scrollY > 0 && ptr.dy === 0) { ptr = null; return; }
  ptrShow(Math.min(ptr.dy, 90), ptr.dy >= PTR_PULL ? 'ready' : '');
}, { passive: true });
const ptrEnd = () => {
  const g = ptr;
  ptr = null;
  if (!g) return;
  if (g.dy >= PTR_PULL) friendsPullRefresh(); else ptrShow(0, '');
};
document.addEventListener('touchend', ptrEnd, { passive: true });
document.addEventListener('touchcancel', () => { ptr = null; ptrShow(0, ''); }, { passive: true });

