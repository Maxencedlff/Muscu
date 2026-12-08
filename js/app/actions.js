// ═══════════════════════════════════════════════════════════
//  Registre des actions (data-action)
// ═══════════════════════════════════════════════════════════
'use strict';

// Chaque écran déclare ses actions avec registerActions({ 'nom-action': (e, el) => { … } }).
// Un clic sur un élément [data-action] passe par handleAction, qui ne fait qu'aiguiller :
// e est l'événement (null lors d'un appel direct), el l'élément qui porte data-action.
const actionHandlers = new Map();

function registerActions(handlers) {
  for (const [name, run] of Object.entries(handlers)) {
    if (actionHandlers.has(name)) console.warn(`Action déclarée deux fois : ${name}`);
    actionHandlers.set(name, run);
  }
}

// Ligne qui disparaît ou bouge sous le doigt (Retirer, Plus tard, Maintenant, le « − » qui montre Supprimer) : la ligne
// suivante vient à sa place, et un second toucher (double toucher, doigt qui rebondit) la traitait aussi. Les boutons
// de cette action restent inactifs le temps de l'animation (un bouton inactif ne reçoit aucun toucher, et l'écran ne
// change pas d'aspect pour si peu). À appeler après le redessin (scripts bugs du 08/12)
const ACTION_HOLD_MS = 400;
function holdAction(name, ms = ACTION_HOLD_MS) {
  const btns = [...document.querySelectorAll(`button[data-action="${CSS.escape(name)}"]`)].filter(b => !b.disabled);
  for (const b of btns) b.disabled = true;
  setTimeout(() => { for (const b of btns) b.disabled = false; }, ms);
}

async function handleAction(e, el, action) {
  const run = actionHandlers.get(action);
  if (run) await run(e, el, action);
}
