// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : ordre des exercices et des séances de l'onglet Programme (docs/COACH_WEB.md,
//  « Ordre des exercices et des séances »)
//
//  Demande de Maxence (04/12/2026) : « sur PC on peut pas changer l'ordre des exercices ? », et que ce soit simple.
//  - Exercices : poignée ⋮⋮ à gauche de chaque ligne (glisser-déposer : js/desk/reorder.js) ; toucher ou cliquer la
//    poignée ouvre Monter et Descendre (réglages de l'exercice) ; au clavier, Alt + flèche haut ou bas depuis la ligne,
//    flèches seules sur la poignée, Début et Fin. Un superset se déplace toujours en entier (deskPgMoveTo).
//  - Séances : « Ordre des séances » ouvre une fenêtre avec la même poignée, et Monter et Descendre sur chaque séance.
//  Chaque déplacement est annoncé (« Squat, position 2 sur 5 ») et le focus reste sur ce que le coach touchait. L'ordre
//  part à l'élève avec « Envoyer la mise à jour », au format de l'app (l'ordre des tableaux : prog-model.js).
// ═══════════════════════════════════════════════════════════
'use strict';

// Déplacement fait (res de deskPgMoveTo) : rendu, annonce, focus rendu à `focus()` (l'élément retrouvé après le rendu)
function deskPgMoved(x, res, focus) {
  if (!res) return false;
  const { blocks, bi } = deskPgBlockOf(x.s, x.e._k);
  deskRender();
  deskAnnounce(`${deskPgBlockName(blocks[bi])}, position ${res.pos} sur ${res.n}. Pas encore envoyé.`);
  focus()?.focus();
  return true;
}
// Monter (−1) ou Descendre (+1) l'exercice x = { s, e } (et tout son superset)
function deskPgStep(x, delta, focus) { return deskPgMoved(x, deskPgMove(x.s, x.e._k, delta), focus); }

// Glisser-déposer des exercices de la séance affichée : on glisse le bloc (superset entier), entre les autres blocs
deskReorderList({
  grip: '[data-pg-grip]', scroll: true,
  ok: () => deskRoute().tab === 'programme' && !!pg.draft,
  unit(grip) {
    const x = deskPgEx(grip.dataset.pgGrip);
    if (!x) return null;
    const { blocks, bi } = deskPgBlockOf(x.s, x.e._k);
    const li = b => b.map(e => document.querySelector(`.pg-list li[data-k="${e._k}"]`)).filter(Boolean);
    return { rows: li(blocks[bi]), others: blocks.filter((_, j) => j !== bi).map(li).filter(r => r.length) };
  },
  drop(grip, to) {
    const k = grip.dataset.pgGrip, x = deskPgEx(k);
    if (!x || !deskPgMoved(x, deskPgMoveTo(x.s, k, to), () => document.getElementById(`pg-grip-${k}`))) deskRender();
  },
});

// Clavier : Alt + flèche haut ou bas depuis n'importe quel champ de la ligne (sauf une liste déroulante, où Alt + flèche
// l'ouvre) ; sur la poignée, les flèches seules suffisent, Début et Fin envoient le bloc en tête ou en dernier
document.addEventListener('keydown', e => {
  if (deskRoute().tab !== 'programme' || !pg.draft || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const li = e.target.closest?.('.pg-list li[data-k]');
  if (!li) return;
  const onGrip = !!e.target.closest('[data-pg-grip]');
  if (!onGrip && (!e.altKey || e.target.tagName === 'SELECT')) return;
  const x = deskPgEx(li.dataset.k);
  if (!x) return;
  const back = e.target.id;
  const focus = () => document.getElementById(back) || document.getElementById(`pg-grip-${x.e._k}`);
  const { blocks } = deskPgBlockOf(x.s, x.e._k);
  let res;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') res = deskPgMove(x.s, x.e._k, e.key === 'ArrowUp' ? -1 : 1);
  else if (onGrip && (e.key === 'Home' || e.key === 'End')) res = deskPgMoveTo(x.s, x.e._k, e.key === 'Home' ? 0 : blocks.length - 1);
  else return;
  e.preventDefault();
  if (back && e.target.dataset?.pgF && e.target.dataset.k) deskPgPatch(x.e, e.target.dataset.pgF, e.target.value);   // saisie en cours gardée
  if (!deskPgMoved(x, res, focus)) deskAnnounce(`${deskPgBlockName(blocks.find(b => b.includes(x.e)))} : déjà ${e.key === 'ArrowUp' || e.key === 'Home' ? 'en tête' : 'en dernier'}`);
});

// ── Ordre des séances ───────────────────────────────────────
// Fenêtre « Ordre des séances » : poignée et Monter / Descendre sur chaque séance, « OK » applique, « Annuler » oublie.
// La séance affichée reste celle que le coach regardait.
let deskPgSo = null;   // { keys, dlg } pendant que la fenêtre est ouverte
function deskPgSoPaint(focusSel) {
  const { keys, dlg } = deskPgSo, n = keys.length;
  const label = k => pg.draft.sessions.find(s => s.key === k)?.label || '';
  dlg.querySelector('.pg-so-list').innerHTML = keys.map((k, i) => `<li class="pg-so" data-key="${esc(k)}">
      <button type="button" class="pg-grip" data-so-grip="${esc(k)}" id="so-grip-${i}" aria-label="${esc(`Déplacer ${label(k)}, position ${i + 1} sur ${n}`)}" aria-describedby="so-help">${deskIcon('grip', 'sm')}</button>
      <span class="grow">${esc(label(k))}</span>
      <button type="button" class="btn ic" data-so="up" data-key="${esc(k)}" ${i === 0 ? 'aria-disabled="true"' : ''} aria-label="${esc(`Monter ${label(k)}`)}">${deskIcon('up', 'sm')}</button>
      <button type="button" class="btn ic" data-so="down" data-key="${esc(k)}" ${i === n - 1 ? 'aria-disabled="true"' : ''} aria-label="${esc(`Descendre ${label(k)}`)}">${deskIcon('down', 'sm')}</button></li>`).join('');
  frTypoNode(dlg);
  if (focusSel) dlg.querySelector(focusSel)?.focus();
}
function deskPgSoMove(k, to, focusSel) {
  const { keys } = deskPgSo, from = keys.indexOf(k);
  if (from < 0 || to < 0 || to >= keys.length || to === from) { deskPgSoPaint(focusSel); return; }
  keys.splice(to, 0, ...keys.splice(from, 1));
  deskPgSoPaint(focusSel);
  const label = pg.draft.sessions.find(s => s.key === k)?.label || '';
  const live = deskPgSo.dlg.querySelector('#so-live');
  live.textContent = `${label}, position ${to + 1} sur ${keys.length}`;
}
function deskPgOrderSessions() {
  if (!pg.draft || pg.draft.sessions.length < 2 || deskPgSo) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm pg-order';
  dlg.setAttribute('aria-labelledby', 'so-title');
  dlg.innerHTML = `<h2 id="so-title" class="dlg-t">Ordre des séances</h2>
    <p class="dlg-p">${esc(`${deskChatRow(pg.id)?.name || 'Ton élève'} les verra dans cet ordre une fois la mise à jour envoyée.`)}</p>
    <ul class="group pg-so-list" aria-labelledby="so-title"></ul>
    <p id="so-help" class="sr">Glisse la poignée, ou utilise les flèches haut et bas.</p><p id="so-live" class="sr" aria-live="polite"></p>
    <div class="dlg-f"><button type="button" class="btn" data-cf="no">Annuler</button><button type="button" class="btn tint" data-cf="yes">OK</button></div>`;
  document.body.appendChild(dlg);
  deskPgSo = { keys: pg.draft.sessions.map(s => s.key), dlg };
  let ok = false;
  dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-so], [data-cf]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    if (b.dataset.cf) { ok = b.dataset.cf === 'yes'; dlg.close(); return; }
    const k = b.dataset.key, i = deskPgSo.keys.indexOf(k), d = b.dataset.so === 'up' ? -1 : 1;
    // Focus gardé sur le même bouton de la séance déplacée, ou sur l'autre s'il est devenu inactif (en tête, en dernier)
    const to = i + d, n = deskPgSo.keys.length, same = (d < 0 ? to > 0 : to < n - 1);
    deskPgSoMove(k, to, `[data-so="${same ? b.dataset.so : d < 0 ? 'down' : 'up'}"][data-key="${CSS.escape(k)}"]`);
  });
  dlg.addEventListener('keydown', e => {
    const g = e.target.closest('[data-so-grip]');
    if (!g) return;
    const k = g.dataset.soGrip, i = deskPgSo.keys.indexOf(k), n = deskPgSo.keys.length;
    const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    deskPgSoMove(k, to, `[data-so-grip="${CSS.escape(k)}"]`);
  });
  dlg.addEventListener('close', () => {
    const keys = deskPgSo.keys;
    deskPgSo = null;
    dlg.remove();
    if (!ok || !pg.draft) return;
    const cur = pg.draft.sessions[pg.sel]?.key, before = pg.draft.sessions.map(s => s.key).join();
    pg.draft.sessions = keys.map(k => pg.draft.sessions.find(s => s.key === k)).filter(Boolean);
    pg.sel = Math.max(0, pg.draft.sessions.findIndex(s => s.key === cur));
    deskRender();
    document.querySelector('[data-pg="order-sessions"]')?.focus();
    if (keys.join() !== before) deskAnnounce(`Ordre des séances : ${pg.draft.sessions.map(s => s.label).join(', ')}. Pas encore envoyé.`);
  });
  deskPgSoPaint();
  dlg.showModal();
  dlg.querySelector('[data-so-grip]')?.focus();
}
// Glisser-déposer des séances, dans la fenêtre
deskReorderList({
  grip: '[data-so-grip]', scroll: false,
  ok: () => !!deskPgSo,
  unit(grip) {
    const li = grip.closest('li'), all = [...deskPgSo.dlg.querySelectorAll('.pg-so')];
    return { rows: [li], others: all.filter(x => x !== li).map(x => [x]) };
  },
  drop(grip, to) { deskPgSoMove(grip.dataset.soGrip, to, `[data-so-grip="${CSS.escape(grip.dataset.soGrip)}"]`); },
});
