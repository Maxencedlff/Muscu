// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : cadre commun des écrans (barre latérale, barre d'onglets, icônes, annonces)
//
//  Tout texte reçu du serveur passe par esc() (js/core/util.js) ; la typographie française (espaces insécables)
//  est posée après chaque rendu par frTypoNode. Rien ne dépend du survol : chaque action est un bouton ou un lien
//  visible, d'au moins 44 px de côté.
// ═══════════════════════════════════════════════════════════
'use strict';

// Icônes au trait (celles de la maquette), décoratives : le libellé vient du texte voisin
const DESK_ICONS = {
  students: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9" r="2.6"/><path d="M15.5 14.2c2.6-.3 4.5 1.4 5 4.3"/>',
  video: '<rect x="3" y="6.5" width="12.5" height="11" rx="2"/><path d="m15.5 10.5 5.5-3v9l-5.5-3"/>',
  messages: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5z"/>',
  // Bilans : une fiche cochée (la photo garde son cadre et sa montagne : une icône = un sens)
  checkins: '<rect x="5" y="4.5" width="14" height="16.5" rx="2.5"/><path d="M9.5 3h5v3h-5zM8.5 11.5l2 2 4-4M8.5 17h7"/>',
  templates: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="m3.5 6.5 1.2 1.2 2-2.2M3.5 12l1.2 1.2 2-2.2M3.5 17.5l1.2 1.2 2-2.2"/>',
  programmes: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  diet: '<path d="M7 3v7a2 2 0 0 0 4 0V3M9 12v9M16.5 21V3c-2 1.5-3 4-3 7v3h3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  // Lien qui sort du site (nouvel onglet) : flèche en diagonale, jamais le chevron (qui reste dans le site)
  ext: '<path d="M14 5h5v5"/><path d="M19 5l-8 8"/><path d="M18 14v4a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 18V8a1.5 1.5 0 0 1 1.5-1.5H10"/>',
  chevron: '<path d="m9.5 5 7 7-7 7"/>',
  back: '<path d="m14.5 5-7 7 7 7"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3M12 13v4M8.5 20h7M9.5 17h5"/>',
  weight: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9.5a4 4 0 0 1 6 0l-2 2"/>',
  water: '<path d="M12 3.5c3 3.6 5.5 6.8 5.5 10a5.5 5.5 0 0 1-11 0c0-3.2 2.5-6.4 5.5-10z"/>',
  tape: '<path d="m4 15 11-11 5 5L9 20z"/><path d="m8 11 2 2M11 8l2 2M14 5l2 2"/>',
  cart: '<path d="M2.5 4h2.6l2.3 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.2L20.5 8H6.2"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
  signout: '<path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14M10 8l-4 4 4 4M6 12h10"/>',
  check: '<path d="m7 12.5 3.2 3.2L17 9"/>',
  grip: '<circle cx="9" cy="6.5" r="1.1"/><circle cx="15" cy="6.5" r="1.1"/><circle cx="9" cy="12" r="1.1"/><circle cx="15" cy="12" r="1.1"/><circle cx="9" cy="17.5" r="1.1"/><circle cx="15" cy="17.5" r="1.1"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pen: '<path d="m5 19 1-4L16 5l3 3L9 18z"/>',
  group: '<circle cx="9" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.4"/><path d="M3.5 19c.6-3 2.7-4.6 5.5-4.6s4.9 1.6 5.5 4.6M15 14.6c2.5-.2 4.3 1.3 4.8 4"/>',
  moon: '<path d="M18.5 14.5A7 7 0 0 1 9.5 5.5a7 7 0 1 0 9 9z"/>',
  bolt: '<path d="M13 3 5.5 13H12l-1 8 7.5-10H12z"/>',
  brain: '<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.5A3 3 0 0 0 9 18.5V4.5zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.5 3 3 0 0 1-4.5 5.5V4.5z"/>',
  leaf: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7"/>',
  battery: '<rect x="3.5" y="8" width="15" height="8" rx="2"/><path d="M20.5 11v2M6.5 11h4v2h-4z"/>',
  smile: '<circle cx="12" cy="12" r="8"/><path d="M9 14.5c1.6 1.6 4.4 1.6 6 0M9.5 10h.01M14.5 10h.01"/>',
  heart: '<path d="M12 19s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 7 2.2C19 14.7 12 19 12 19z"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  photo: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 4.5-4 3.5 3 3-2.5 5 4"/>',
  // Vidéo et vocal d'un bilan (js/desk/media.js) : micro ; la caméra est « video », plus haut (visio)
  mic: '<rect x="9" y="3" width="6" height="11.5" rx="3"/><path d="M5.75 11.25a6.25 6.25 0 0 0 12.5 0M12 17.5v3.25"/>',
  steps: '<path d="M8 4c1.8 0 2.5 2.5 2.2 5S8.5 12.5 7 12 5 9.5 5.3 7.5 6.5 4 8 4zM16 9c1.5 0 2.7 2.5 2.4 4.6s-1.6 3.4-3 3-2-2.6-1.7-4.6S14.5 9 16 9zM6.5 14.5l3.2.6-.4 2.6a1.6 1.6 0 0 1-3.2-.6zM14.3 19l3.1.5-.3 1.4a1.6 1.6 0 0 1-3.1-.5z"/>',
  flag: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  // Installer sur cet appareil (js/desk/install.js) : flèche qui descend dans un plateau ; fermer : croix
  install: '<path d="M12 4v10M7.5 9.5 12 14l4.5-4.5M5 15.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.5"/>',
  close: '<path d="m7 7 10 10M17 7 7 17"/>',
  bandage: '<rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-45 12 12)"/><path d="M11 11h.01M13 13h.01M13 11h.01M11 13h.01"/>',
};
function deskIcon(name, cls = '') { return `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${DESK_ICONS[name] || ''}</svg>`; }

// Navigation : seulement ce qui est ouvert (vagues 1, 2 et 4, Plans de nutrition le 25/11). Planning et Mes programmes n'y
// sont pas annoncés « bientôt » : un lien qui ne mène nulle part est du bruit ; ils y entreront le jour où ils ouvrent.
const DESK_NAV = [
  { id: 'students', label: 'Élèves', icon: 'students', href: '#/' },
  { id: 'messages', label: 'Messages', icon: 'messages', href: '#/messages' },
  { id: 'checkins', label: 'Bilans reçus', icon: 'checkins', href: '#/bilans-recus' },
  { id: 'templates', label: 'Mes bilans', icon: 'templates', href: '#/bilans' },
  { id: 'diet', label: 'Plans de nutrition', icon: 'diet', href: '#/plans-diete' },
];

function deskNavItem(n, on, { badge = 0, count = null } = {}) {
  const label = n.label;
  const extra = badge ? `<span class="badge" aria-label="${badge} non lus">${badge}</span>` : count !== null && count !== undefined ? `<span class="count">${count}</span>` : '';
  return `<a class="nav-i${on ? ' on' : ''}" href="${n.href}"${on ? ' aria-current="page"' : ''}>${deskIcon(n.icon)}<span class="lbl">${esc(label)}</span>${extra}</a>`;
}

// Cadre : barre latérale (900 px et plus) ou barre d'onglets en bas (tablette en portrait), puis le contenu
// counts : { checkins (bilans à répondre), templates (modèles), unread (messages non lus) }, null quand le serveur ne les donne pas
function deskFrame({ active, main, students = null, counts = null }) {
  const cnt = { students, checkins: counts?.checkins ?? null, templates: counts?.templates ?? null, diet: counts?.diets ?? null };
  const badges = { messages: counts?.unread || 0 };
  // Vérification des coachs : administrateurs seulement (js/desk/verify.js, deskVerifyNav vide sinon) ; dans la barre
  // latérale seulement : la barre d'onglets du téléphone n'a pas la place d'un 7e onglet, l'entrée y est dans Réglages
  const items = DESK_NAV.map(n => deskNavItem(n, n.id === active, { count: cnt[n.id] ?? null, badge: badges[n.id] || 0 })).join('') + deskVerifyNav(active);
  const barItems = (deskHost?.exit ? `<button type="button" class="nav-i" data-action="host-exit">${deskIcon('back')}<span class="lbl">L'appli</span></button>` : '')
    + DESK_NAV.map(n => deskNavItem(n, n.id === active, { badge: badges[n.id] || 0 })).join('')
    + `<a class="nav-i${active === 'settings' ? ' on' : ''}" href="#/reglages"${active === 'settings' ? ' aria-current="page"' : ''}>${deskIcon('settings')}<span class="lbl">Réglages</span></a>`;
  return `<div class="app">
  <aside class="side" aria-label="Navigation">
    <div class="brand">MDLF <span>Coach</span></div>
    <nav class="nav" aria-label="Rubriques">${items}</nav>
    <nav class="nav foot" aria-label="Compte">
      ${deskHost?.exit ? `<button type="button" class="nav-i" data-action="host-exit">${deskIcon('back')}<span class="lbl">Revenir à l'appli</span></button>` : ''}
      <a class="nav-i${active === 'settings' ? ' on' : ''}" href="#/reglages"${active === 'settings' ? ' aria-current="page"' : ''}>${deskIcon('settings')}<span class="lbl">Réglages</span></a>
    </nav>
  </aside>
  <main class="main" id="main" tabindex="-1">${main}</main>
  <nav class="tabbar" aria-label="Rubriques">${barItems}</nav>
</div>`;
}

// Annonce pour les lecteurs d'écran (zone aria-live d'index.html) et bandeau bref à l'écran
let deskToastTimer = 0;
function deskToast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  clearTimeout(deskToastTimer);
  deskToastTimer = setTimeout(() => { el.hidden = true; el.textContent = ''; }, 3200);
}

// Confirmation (supprimer, quitter avec des changements) : dialogue modal hors de #app (jamais effacé par un rendu),
// focus sur « Annuler », Échap annule. Rend une promesse : true si confirmé.
function deskConfirm({ title, text = '', ok = 'Confirmer', danger = false, cancel = true }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm';
    dlg.setAttribute('aria-labelledby', 'cf-title');
    dlg.innerHTML = `<h2 id="cf-title" class="dlg-t">${esc(title)}</h2>${text ? `<p class="dlg-p">${esc(text)}</p>` : ''}
      <div class="dlg-f">${cancel ? '<button type="button" class="btn" data-cf="no">Annuler</button>' : ''}<button type="button" class="btn ${danger ? 'danger' : 'tint'}" data-cf="yes">${esc(ok)}</button></div>`;
    frTypoNode(dlg);
    document.body.appendChild(dlg);
    let answer = false;
    dlg.addEventListener('click', e => { const b = e.target.closest('[data-cf]'); if (b) { answer = b.dataset.cf === 'yes'; dlg.close(); } });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    dlg.showModal();
    (dlg.querySelector('[data-cf="no"]') || dlg.querySelector('[data-cf="yes"]')).focus();
  });
}
// Choix dans une liste (Signaler : la raison ; Envoyer un programme : lequel) : dialogue modal, boutons radio, « Annuler »
// et Échap rendent null. options : [[valeur, libellé, détail?]]. Rend une promesse : la valeur choisie, ou null.
function deskChoose({ title, text = '', options, ok = 'Choisir', danger = false }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm choose';
    dlg.setAttribute('aria-labelledby', 'ch-title');
    let sel = null;
    const opts = () => options.map(([v, l, d], i) => `<button type="button" role="radio" class="row ch-o" id="ch-${i}" data-v="${esc(v)}" aria-checked="${sel === v}">
        <span class="circ" aria-hidden="true">${deskIcon('check', 'xs')}</span><span class="grow">${esc(l)}${d ? `<span class="t2 blk">${esc(d)}</span>` : ''}</span></button>`).join('');
    dlg.innerHTML = `<h2 id="ch-title" class="dlg-t">${esc(title)}</h2>${text ? `<p class="dlg-p">${esc(text)}</p>` : ''}
      <div class="group ch-list" role="radiogroup" aria-labelledby="ch-title">${opts()}</div>
      <div class="dlg-f"><button type="button" class="btn" data-cf="no">Annuler</button><button type="button" class="btn ${danger ? 'danger' : 'tint'}" data-cf="yes" disabled>${esc(ok)}</button></div>`;
    frTypoNode(dlg);
    document.body.appendChild(dlg);
    let answer = null;
    dlg.addEventListener('click', e => {
      const o = e.target.closest('.ch-o');
      if (o) {
        sel = o.dataset.v;
        dlg.querySelectorAll('.ch-o').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === sel)));
        deskRoving(dlg);
        dlg.querySelector('[data-cf="yes"]').disabled = false;
        return;
      }
      const b = e.target.closest('[data-cf]');
      if (b) { answer = b.dataset.cf === 'yes' ? sel : null; dlg.close(); }
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    deskRoving(dlg);
    dlg.showModal();
    dlg.querySelector('.ch-o')?.focus();
  });
}
// Groupes de choix et onglets (ARIA APG, « roving tabindex ») : un seul arrêt de tabulation par groupe (le choix fait,
// sinon le premier), les flèches passent d'un choix à l'autre, Début et Fin vont aux extrémités. Choix (radio) : la
// flèche choisit aussi ; onglets : la flèche déplace seulement le focus, Entrée ouvre (ce sont des liens).
const DESK_ROVE = '[role=radiogroup], [role=tablist]';
const deskRoveAll = g => [...g.querySelectorAll('[role=radio], [role=tab]')].filter(el => el.closest(DESK_ROVE) === g);
const deskRoveOk = el => !el.disabled && el.getAttribute('aria-disabled') !== 'true';
function deskRoving(root = document) {
  root.querySelectorAll(DESK_ROVE).forEach(g => {
    const items = deskRoveAll(g);
    const on = items.find(el => el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true') || items.find(deskRoveOk);
    items.forEach(el => { el.tabIndex = el === on ? 0 : -1; });
  });
}
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const it = e.target.closest?.('[role=radio], [role=tab]'), g = it?.closest(DESK_ROVE);
  if (!g) return;
  const items = deskRoveAll(g).filter(deskRoveOk), i = items.indexOf(it);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const next = step ? items[(i + step + items.length) % items.length] : e.key === 'Home' ? items[0] : e.key === 'End' ? items.at(-1) : null;
  if (!next) return;
  e.preventDefault();
  if (next === it) return;
  if (it.getAttribute('role') === 'tab') { it.tabIndex = -1; next.tabIndex = 0; next.focus(); return; }
  // Le choix redessine souvent l'écran : le focus va au même rang du même groupe une fois le rendu fait
  const scope = g.closest('dialog') || document;
  const gi = [...scope.querySelectorAll(DESK_ROVE)].indexOf(g), ni = items.indexOf(next);
  next.click();
  const g2 = next.isConnected ? null : scope.querySelectorAll(DESK_ROVE)[gi];
  const target = g2 ? deskRoveAll(g2).filter(deskRoveOk)[ni] : next;
  deskRoving(scope);
  target?.focus();
});

// Annonce aux lecteurs d'écran seulement (zone aria-live d'index.html), sans bandeau
function deskAnnounce(text) {
  const el = document.getElementById('live');
  if (!el) return;
  // Même phrase deux fois de suite : une espace insécable en plus, pour qu'elle soit relue
  el.textContent = el.textContent === text ? `${text}\u00a0` : text;
}
