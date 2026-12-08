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
// draft : { key, extra, onRestore } brouillon de la saisie (champs à id), gardé à chaque frappe sous key, rendu dans les
// champs à la réouverture (moins d'un jour après) et effacé à la fermeture, OK comme Annuler. extra() : état de plus
// gardé avec (unité choisie…), rendu à onRestore(extra) avant l'affichage. scope : ce que vise la saisie (une séance,
// une phase…) quand la même feuille sert à plusieurs : le brouillon n'est rendu qu'à la même cible, et celui d'une autre
// cible n'est effacé que si cette feuille-ci a écrit le sien. Scripts bugs du 08/12 : iOS qui tue l'app pendant la saisie
// d'un aliment, d'objectifs, de mensurations ou d'un commentaire jetait tout
function sheet({ title = '', cancel = 'Annuler', confirm = 'OK', body = '', onConfirm = null, onCancel = null, focus = null, guard = false, draft = null } = {}) {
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
    let done = false, drafted = false;
    const close = (val) => {
      if (done) return;
      done = true;
      if (draft && (drafted || draft.scope === undefined)) sheetDraftClear(draft.key);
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
    if (guard) snap = sheetFieldsState(panel);   // avant le brouillon : rendu, il compte comme une saisie à ne pas jeter
    if (draft) {
      const d = sheetDraftRead(draft.key);
      if (d && (draft.scope === undefined || d.s === draft.scope)) {
        drafted = true;
        for (const [fid, v] of Object.entries(d.v)) { const el = panel.querySelector(`#${CSS.escape(fid)}`); if (el && typeof v === 'string') el.value = v; }
        draft.onRestore?.(d.extra);
      }
      const keep = () => { drafted = true; sheetDraftWrite(draft.key, panel, draft.extra?.(), draft.scope); };
      panel.addEventListener('input', keep);
      panel.addEventListener('change', keep);
    }
    const field = focus && $(focus, root);
    if (field) field.focus({ preventScroll: true });
    else setTimeout(() => $('.sheet__btn--confirm', root)?.focus({ preventScroll: true }), 50);
  });
}

// Brouillon d'une feuille de saisie (option draft de sheet) : { at, v: { id du champ: valeur }, extra, s: scope }
const SHEET_DRAFT_MS = 24 * 3600e3;
function sheetDraftRead(key) {
  try {
    const d = JSON.parse(localStorage.getItem(key) || 'null');
    if (d && d.v && typeof d.v === 'object' && Date.now() - d.at < SHEET_DRAFT_MS) return d;
    if (d) localStorage.removeItem(key);
  } catch { /* stockage illisible */ }
  return null;
}
function sheetDraftWrite(key, panel, extra, scope) {
  const v = {};
  for (const el of panel.querySelectorAll('input[id], textarea[id], select[id]')) if (el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'file') v[el.id] = el.value;
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), v, ...(extra !== undefined ? { extra } : {}), ...(scope !== undefined ? { s: scope } : {}) })); } catch { /* stockage plein */ }
}
function sheetDraftClear(key) { try { localStorage.removeItem(key); } catch { /* rien */ } }

// Valeurs des champs d'une feuille, pour savoir si la saisie a changé (guard). Les <output> comptent : un compteur à
// boutons (durée d'une phase du planning, ± semaine) est une saisie comme une autre (relecture du 08/12 : changer la
// seule durée puis Annuler fermait sans « Ignorer la saisie ? »)
function sheetFieldsState(panel) {
  return JSON.stringify([...panel.querySelectorAll('input, textarea, select, output')].map(el => (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value));
}

// Clavier ouvert : la feuille suit la zone visible (js/ui/keyboard.js)
