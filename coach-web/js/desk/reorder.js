// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : glisser-déposer d'une liste à la poignée ⋮⋮ (ordre des exercices et des séances de
//  l'onglet Programme ; docs/COACH_WEB.md, « Ordre des exercices et des séances »)
//
//  Pointer Events seulement (souris, stylet, doigt), sans bibliothèque :
//  - souris et stylet : le geste part dès que le pointeur bouge ;
//  - doigt (iPad, mode grand écran de l'app) : appui long court (DESK_DRAG_HOLD_MS) sur la poignée ; un doigt qui
//    bouge avant fait défiler la page comme ailleurs (touch-action: pan-y sur la poignée), et une fois le geste parti
//    le défilement est retenu (touchmove annulé) ;
//  - les lignes glissées suivent le pointeur, un trait montre où elles tombent ; Échap ou une annulation remettent
//    l'ordre d'avant ; la page défile seule près du haut et du bas de la fenêtre.
//  Le DOM ne change pas pendant le geste (le pointeur capturé n'est jamais perdu) ; au lâcher, cfg.drop décide et
//  redessine. Un toucher ou un clic sans glisser reste un clic (cfg ouvre alors Monter et Descendre).
//
//  deskReorderList(cfg) : cfg = { grip: sélecteur de la poignée, ok(): geste permis ici,
//    unit(grip) → { rows: [li] glissées ensemble, others: [[li], …] les autres blocs dans l'ordre } | null,
//    drop(grip, to) : rang visé parmi les blocs (0 = en tête), scroll: la page défile pendant le geste }
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_DRAG_HOLD_MS = 180;   // appui long court au doigt
const DESK_DRAG_SLOP_PX = 8;     // au doigt : au-delà, avant l'appui long, c'est un défilement
const DESK_DRAG_EDGE_PX = 72;    // bande du haut et du bas de la fenêtre où la page défile seule
const deskReorders = [];
let deskDrag = null, deskDragEat = false;   // deskDragEat : le clic qui suit un vrai glisser n'ouvre rien

function deskReorderList(cfg) { deskReorders.push(cfg); }

function deskDragClear(d) {
  clearTimeout(d.hold);
  cancelAnimationFrame(d.raf);
  d.rows.forEach(r => { r.classList.remove('drag'); r.style.transform = ''; });
  document.querySelectorAll('.drop-before, .drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  document.documentElement.classList.remove('dragging');
}
// Rang visé : nombre d'autres blocs dont le milieu est au-dessus du pointeur ; trait avant ce bloc (ou après le dernier)
function deskDragTarget(d, y) {
  const mids = d.others.map(b => { const a = b[0].getBoundingClientRect(), z = b.at(-1).getBoundingClientRect(); return (a.top + z.bottom) / 2; });
  const i = mids.findIndex(m => y < m);
  return i < 0 ? d.others.length : i;
}
function deskDragPaint(d) {
  const dy = d.y + scrollY - d.y0;
  d.rows.forEach(r => { r.style.transform = `translateY(${dy}px)`; });
  d.to = deskDragTarget(d, d.y);
  document.querySelectorAll('.drop-before, .drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  if (d.to < d.others.length) d.others[d.to][0].classList.add('drop-before');
  else d.others.at(-1)?.at(-1)?.classList.add('drop-after');
}
// Page qui défile seule quand le pointeur s'approche du bord de la fenêtre
function deskDragScroll(d) {
  const v = d.y < DESK_DRAG_EDGE_PX ? -1 : d.y > innerHeight - DESK_DRAG_EDGE_PX ? 1 : 0;
  if (v && d.cfg.scroll) { scrollBy(0, v * 12); deskDragPaint(d); }
  d.raf = requestAnimationFrame(() => deskDragScroll(d));
}
function deskDragStart(d) {
  d.on = true;
  try { d.grip.setPointerCapture(d.id); } catch { /* pointeur synthétique */ }
  d.rows.forEach(r => r.classList.add('drag'));
  document.documentElement.classList.add('dragging');
  deskDragPaint(d);
  d.raf = requestAnimationFrame(() => deskDragScroll(d));
}
function deskDragEnd(e, cancel) {
  const d = deskDrag;
  if (!d || (e && e.pointerId !== d.id)) return;
  deskDrag = null;
  deskDragClear(d);
  if (!d.on || (!d.moved && !cancel)) return;   // clic, ou toucher sans appui long : un clic ordinaire
  deskDragEat = true;
  if (cancel || !d.moved) { deskRender(); return; }
  d.cfg.drop(d.grip, d.to);
}

document.addEventListener('pointerdown', e => {
  const cfg = deskReorders.find(c => e.target.closest?.(c.grip) && c.ok());
  if (!cfg || deskDrag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const grip = e.target.closest(cfg.grip), u = cfg.unit(grip);
  if (!u?.rows.length || !u.others.length) return;   // rien d'autre à côté : rien à réordonner
  deskDrag = { cfg, grip, ...u, id: e.pointerId, y0: e.clientY + scrollY, y: e.clientY, x0: e.clientX, on: false, moved: false, to: 0, raf: 0, hold: 0 };
  if (e.pointerType === 'touch') deskDrag.hold = setTimeout(() => { if (deskDrag && !deskDrag.on) deskDragStart(deskDrag); }, DESK_DRAG_HOLD_MS);
  else e.preventDefault();   // souris, stylet : ni sélection de texte ni focus ; le geste part au premier mouvement
});
window.addEventListener('pointermove', e => {
  const d = deskDrag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.on) {
    const far = Math.hypot(e.clientX - d.x0, e.clientY + scrollY - d.y0);
    // Doigt qui bouge avant l'appui long : il fait défiler, ce n'est pas un glisser
    if (e.pointerType === 'touch') { if (far > DESK_DRAG_SLOP_PX) { deskDrag = null; deskDragClear(d); } return; }
    if (far <= 3) return;
    deskDragStart(d);
  }
  e.preventDefault();
  d.y = e.clientY;
  if (Math.abs(d.y + scrollY - d.y0) > 3) d.moved = true;
  deskDragPaint(d);
}, { passive: false });
// Geste parti au doigt : la page ne défile plus sous lui (Safari d'iPad, Chrome des tablettes)
window.addEventListener('touchmove', e => { if (deskDrag?.on && e.cancelable) e.preventDefault(); }, { passive: false });
window.addEventListener('pointerup', e => deskDragEnd(e, false));
window.addEventListener('pointercancel', e => deskDragEnd(e, true));
// Ligne redessinée pendant le geste (relecture du serveur) : le geste est annulé, rien n'est perdu
document.addEventListener('lostpointercapture', e => { if (deskDrag?.on && e.pointerId === deskDrag.id && !deskDrag.grip.isConnected) deskDragEnd(e, true); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && deskDrag?.on) { e.preventDefault(); deskDragEnd(null, true); } }, true);
// Le clic qui suit un vrai glisser n'ouvre rien ; Firefox lancerait son propre glisser-déposer ; appui long : pas de menu
document.addEventListener('pointerdown', () => { deskDragEat = false; }, true);
document.addEventListener('click', e => {
  if (!deskDragEat) return;
  deskDragEat = false;
  if (deskReorders.some(c => e.target.closest?.(c.grip))) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
document.addEventListener('dragstart', e => { if (deskDrag || deskReorders.some(c => e.target.closest?.(c.grip))) e.preventDefault(); });
document.addEventListener('contextmenu', e => { if (deskReorders.some(c => e.target.closest?.(c.grip))) e.preventDefault(); });
