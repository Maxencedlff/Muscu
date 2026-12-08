// ═══════════════════════════════════════════════════════════
//  Feuille modale générique
// ═══════════════════════════════════════════════════════════
'use strict';

// sheet({ title, cancel, confirm, body, onConfirm }) → Promise (valeur de onConfirm, ou null si annulée)
// onConfirm(panel) peut renvoyer false pour garder la feuille ouverte.
// focus : sélecteur du champ à activer tout de suite (dans le geste qui ouvre la feuille : sur iOS, le clavier
// ne s'ouvre que si le focus est donné pendant le toucher), à la place du bouton OK
// guard : feuille de saisie. Champs modifiés depuis l'ouverture : Annuler, le fond, Échap ou le glissé demandent avant
// de jeter la saisie (toucher le fond pour fermer le clavier est un geste courant sur iPhone)
function sheet({ title = '', cancel = 'Annuler', confirm = 'OK', body = '', onConfirm = null, onCancel = null, focus = null, guard = false } = {}) {
  return new Promise(resolve => {
    const root = document.createElement('div');
    const id = 'sheet-' + uid();
    root.className = 'sheet-root';
    root.innerHTML = `
      <div class="sheet__backdrop"></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="${id}">
        <div class="sheet__grabber" aria-hidden="true"></div>
        <div class="sheet__bar">
          <button class="sheet__btn sheet__btn--cancel">${cancel ? esc(cancel) : ''}</button>
          <div class="sheet__title" id="${id}">${esc(title)}</div>
          <button class="sheet__btn sheet__btn--confirm">${confirm ? esc(confirm) : ''}</button>
        </div>
        <div class="sheet__body">${body}</div>
      </div>`;
    const panel = $('.sheet', root);
    // Bouton sans libellé : il garde sa place (titre centré) mais n'existe plus pour VoiceOver ni le clavier (un bouton
    // invisible sans nom restait dans l'arbre d'accessibilité, relevé le 26/11)
    for (const [sel, on] of [['.sheet__btn--cancel', cancel], ['.sheet__btn--confirm', confirm]]) {
      if (on) continue;
      const b = $(sel, root);
      b.style.visibility = 'hidden'; b.disabled = true; b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1;
    }
    const prevFocus = document.activeElement;
    let done = false;
    const close = (val) => {
      if (done) return;
      done = true;
      root.classList.add('sheet-root--out');
      setTimeout(() => { root.remove(); prevFocus?.focus?.(); }, reduceMotion.matches ? 0 : 220);
      resolve(val);
    };
    let snap = null, asking = false;
    const tryCancel = async () => {
      if (asking) return;
      if (onCancel && (await onCancel(panel)) === false) return;
      if (guard && sheetFieldsState(panel) !== snap) {
        asking = true;
        const drop = await dialog({ type: 'sheet', actions: [
          { label: 'Ignorer la saisie', value: true, style: 'destructive' },
          { label: 'Continuer la saisie', style: 'cancel' }] }).finally(() => { asking = false; });
        if (drop !== true) return;
      }
      close(null);
    };
    root._close = close;
    $('.sheet__backdrop', root).addEventListener('click', tryCancel);
    $('.sheet__btn--cancel', root).addEventListener('click', tryCancel);
    $('.sheet__btn--confirm', root).addEventListener('click', async () => {
      const v = onConfirm ? await onConfirm(panel) : true;
      if (v !== false) close(v);
    });
    root.addEventListener('keydown', ev => { if (ev.key === 'Escape') tryCancel(); });

    // Glisser vers le bas pour fermer (au-delà de 120 px ou à plus de 0,5 px/ms)
    let y0 = null, t0 = 0, dy = 0;
    const grab = $('.sheet__grabber', root), barEl = $('.sheet__bar', root);
    const startDrag = ev => { if (ev.target.closest('button')) return; y0 = ev.touches[0].clientY; t0 = Date.now(); dy = 0; panel.style.transition = 'none'; };
    [grab, barEl].forEach(h => h.addEventListener('touchstart', startDrag, { passive: true }));
    root.addEventListener('touchmove', ev => {
      if (y0 === null) return;
      dy = Math.max(0, ev.touches[0].clientY - y0);
      panel.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    root.addEventListener('touchend', () => {
      if (y0 === null) return;
      const v = dy / Math.max(1, Date.now() - t0);
      y0 = null;
      panel.style.transition = '';
      panel.style.transform = '';
      if (dy > 120 || v > 0.5) tryCancel();
    });

    document.body.appendChild(root);
    if (guard) snap = sheetFieldsState(panel);
    const field = focus && $(focus, root);
    if (field) field.focus({ preventScroll: true });
    else setTimeout(() => $('.sheet__btn--confirm', root)?.focus({ preventScroll: true }), 50);
  });
}

// Valeurs des champs d'une feuille, pour savoir si la saisie a changé (guard). Les <output> comptent : un compteur à
// boutons (durée d'une phase du planning, ± semaine) est une saisie comme une autre (relecture du 08/12 : changer la
// seule durée puis Annuler fermait sans « Ignorer la saisie ? »)
function sheetFieldsState(panel) {
  return JSON.stringify([...panel.querySelectorAll('input, textarea, select, output')].map(el => (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value));
}

// Clavier ouvert : la feuille suit la zone visible (js/ui/keyboard.js)
