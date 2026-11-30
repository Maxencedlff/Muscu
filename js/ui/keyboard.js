// ═══════════════════════════════════════════════════════════
//  Clavier d'iOS : zone vraiment visible recopiée pour les feuilles, dialogues et le mode grand écran
// ═══════════════════════════════════════════════════════════
'use strict';

// Le clavier d'iOS recouvre le bas de l'écran sans redimensionner la page, et iOS fait défiler la zone visible pour
// montrer le champ (visualViewport.offsetTop > 0). Les feuilles fixes restaient calées sur toute la fenêtre : bouton
// Scanner caché (10/11/2026), puis en-tête (OK, Enregistrer, Annuler) passé au-dessus du haut de l'écran, impossible à
// toucher (relevé chez un testeur d'une autre appli, reproduit ici le 30/11 : tests/test_clavier_feuilles.py).
// La zone visible est recopiée dans --vv-top et --vv-h, avec la classe html.kb-open : chaque voile (.sheet-root,
// .sess-sheet, .ios-dialog, .coach-desk ; <dialog> de l'appli web du coach) s'y cale, sa feuille raccourcit (hauteur en
// % du voile) et son contenu défile. Chargé aussi par coach-web/index.html (mêmes règles sur grand écran).
(function followKeyboard() {
  const vv = typeof window !== 'undefined' && window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  let frame = 0, last = '';
  // Champ actif encore visible dans la feuille raccourcie : son conteneur qui défile est ramené dessus (sans faire
  // défiler la page, ce que scrollIntoView ferait aussi sur iOS)
  const keepFieldInView = a => {
    const box = a.closest?.('.sheet__body, .sess-sheet__body, .ios-dialog__panel, dialog');
    if (!box || box.scrollHeight <= box.clientHeight) return;
    const r = a.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.bottom > b.bottom - 8) box.scrollTop += r.bottom - b.bottom + 8;
    else if (r.top < b.top + 8) box.scrollTop -= b.top + 8 - r.top;
  };
  const apply = () => {
    frame = 0;
    // Hauteur perdue par la zone visible, défilement d'iOS compris : la hauteur de la fenêtre de mise en page
    // (clientHeight, qui ne change pas avec le clavier) moins celle de la zone visible. L'ancien calcul retranchait
    // aussi offsetTop : iOS faisait défiler de plus de 110 px, et le clavier passait pour fermé
    const layoutH = root.clientHeight || window.innerHeight;
    const kb = Math.max(0, layoutH - vv.height);
    // Clavier seulement : un champ de saisie a le focus (ou le cadre du mode grand écran, dont le champ est dedans),
    // la zone visible a perdu au moins 150 px, sans loupe (un zoom à deux doigts réduit aussi la zone visible)
    const a = document.activeElement;
    const typing = a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(a.tagName));
    if (typing && kb > 150 && vv.scale < 1.05) {
      const top = Math.max(0, Math.round(vv.offsetTop)), h = Math.round(vv.height), key = top + ':' + h;
      root.style.setProperty('--vv-top', `${top}px`);
      root.style.setProperty('--vv-h', `${h}px`);
      root.classList.add('kb-open');
      if (key !== last) { last = key; if (a.tagName !== 'IFRAME') requestAnimationFrame(() => keepFieldInView(a)); }
    } else {
      last = '';
      root.style.removeProperty('--vv-top'); root.style.removeProperty('--vv-h');
      root.classList.remove('kb-open');
    }
  };
  const queue = () => { if (!frame) frame = requestAnimationFrame(apply); };
  vv.addEventListener('resize', queue);
  vv.addEventListener('scroll', queue);
  document.addEventListener('focusin', queue);
  document.addEventListener('focusout', queue);
})();
