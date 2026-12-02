// ═══════════════════════════════════════════════════════════
//  Réglages › Aide › Suivre MDLF (écran « follow-mdlf », docs/QUESTIONS_DEV.md) : les comptes de MDLF sur les
//  réseaux, chacun ouvert dans l'app du réseau quand elle est installée (lien universel), sinon dans le navigateur.
//  Liens lus sur le serveur (js/data/social-links.js) : un réseau sans lien n'est pas listé ; aucun lien, ni écran ni
//  ligne dans les Réglages. Pictogrammes maison (une lettre dans un carré neutre), jamais un logo de marque.
// ═══════════════════════════════════════════════════════════
'use strict';

// Ligne des Réglages › Aide, seulement quand au moins un lien est configuré
function followMdlfCellHtml() {
  if (!socialLinksShown()) return '';
  return `<button class="cell cell--nav" data-action="go-follow-mdlf">${cellIco('link', 'blue')}<span class="cell__body"><span class="cell__title">Suivre MDLF</span><span class="cell__sub">${esc(socialLinks.list.map(l => l.name).join(', '))}</span></span>${icon('chevron.right', 16)}</button>`;
}

function renderFollowMdlf() {
  const list = socialLinks.list;
  const rows = list.map(l => `
          <button class="cell cell--nav follow-row" data-action="follow-open" data-key="${esc(l.key)}" aria-label="${esc(`${l.name}${l.handle ? `, ${l.handle}` : ''} : ouvrir`)}">
            <span class="follow-row__tile" aria-hidden="true">${esc(l.letter)}</span>
            <span class="cell__body"><span class="cell__title">${esc(l.name)}</span>${l.handle ? `<span class="cell__sub">${esc(l.handle)}</span>` : ''}</span>
            ${icon('chevron.right', 16)}
          </button>`).join('');
  return `
    <div class="view view--grouped follow-mdlf-view">
      ${navBar({ title: 'Suivre MDLF', large: false })}
      <div class="scr">
        ${list.length ? `<p class="scr-sub">Conseils d'entraînement, nouveautés et coulisses de l'app. Choisis ton réseau.</p><div class="group">${rows}</div>
        <div class="group-foot">S'ouvre dans l'app du réseau si elle est installée, sinon dans le navigateur.</div>`
          : '<div class="empty-note">Aucun réseau pour l\'instant.</div>'}
      </div>
    </div>`;
}

SCREENS.set('follow-mdlf', {
  render: () => renderFollowMdlf(),
  enter: async () => { if (await socialLinksRefresh({ force: true }) && currentView() === 'follow-mdlf') render(); },
});

registerActions({
  'go-follow-mdlf': () => navigate('follow-mdlf'),
  'follow-open': (e, el) => {
    const l = socialLinks.list.find(x => x.key === el.dataset.key);
    if (l) window.open(l.url, '_blank');
  },
});
