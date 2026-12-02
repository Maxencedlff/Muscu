// ═══════════════════════════════════════════════════════════
//  Réglages › Guide de l'app : liste des sujets, recherche, page d'un sujet
// ═══════════════════════════════════════════════════════════
'use strict';

// Contenus : js/data/guide.js. Deux écrans inscrits dans SCREENS : « guide » (liste) et
// « guide-topic:ID » (un sujet). « Voir aussi » remplace le sujet affiché : le retour mène
// toujours à la liste, jamais à une pile de sujets.

let guideQuery = '';   // recherche en cours (gardée en revenant d'un sujet)

// Typographie française : espace insécable avant « : ; ! ? » et « % », dans les guillemets, entre un
// nombre et son unité (« 3 s » ne se coupe jamais en fin de ligne)
function guideTypo(str) {
  return str.replace(/ ([:;!?»%›])/g, '\u00a0$1').replace(/« /g, '«\u00a0')
    .replace(/(\d) (s|h|kg|lbs|km|min|jours|minutes|secondes|séances)(?![\p{L}])/gu, '$1\u00a0$2');
}

// « [Réglages] › [Repos par défaut] » : libellés de l'app mis en valeur, le reste échappé
function guideRich(str) {
  return guideTypo(esc(str)).replace(/\[([^\]]+)\]/g, '<span class="guide-ui">$1</span>');
}

function guideIconHtml(t) {
  return `<span class="guide-ic guide-ic--${t.color}" aria-hidden="true">${icon(t.icon, 18)}</span>`;
}

// App iOS, verrou éteint : la section Abonnement du guide n'existe pas (payUiHidden, js/features/paywall-ui.js)
function guideShown(t) { return !!t && !(t.section === 'abonnement' && payUiHidden()); }

function guideRowHtml(t) {
  return `
    <button class="cell cell--nav guide-row" data-action="open-guide-topic" data-id="${esc(t.id)}">
      ${guideIconHtml(t)}
      <span class="cell__body">
        <span class="cell__title">${esc(t.title)}</span>
        ${t.iphone ? '<span class="cell__sub">App iPhone</span>' : ''}
      </span>
      ${icon('chevron.right', 16)}
    </button>`;
}

function guideListHtml() {
  if (guideQuery.trim()) {
    const found = guideSearch(guideQuery).filter(guideShown);
    return found.length
      ? `<h2 class="group-title">${plural(found.length, 'sujet', 'sujets')}</h2><div class="group">${found.map(guideRowHtml).join('')}</div>`
      : '<div class="empty-note">Aucun sujet ne correspond.</div>';
  }
  return GUIDE_SECTIONS.map(s => ({ s, topics: s.topics.filter(guideShown) })).filter(x => x.topics.length).map(({ s, topics }) => `
        <h2 class="group-title">${esc(s.title)}</h2>
        <div class="group">${topics.map(guideRowHtml).join('')}</div>`).join('');
}

// sectionId : une seule section, ouverte depuis Réglages (« Questions sur l'app et tes données ») ; sinon tout le guide
function guideSectionHtml(sectionId) {
  const s = GUIDE_SECTIONS.find(x => x.id === sectionId);
  const topics = s ? s.topics.filter(guideShown) : [];
  if (!topics.length) return '<div class="empty-note">Sujet introuvable.</div>';
  // Sujets regroupés par leur champ group (Questions sur l'app et tes données : gardé, qui voit quoi, santé…)
  const groups = [];
  topics.forEach(t => { const g = groups[groups.length - 1]; if (g && g.title === (t.group || '')) g.topics.push(t); else groups.push({ title: t.group || '', topics: [t] }); });
  return groups.map(g => `${g.title ? `<h2 class="group-title">${esc(g.title)}</h2>` : ''}<div class="group">${g.topics.map(guideRowHtml).join('')}</div>`).join('');
}
function renderGuide(sectionId) {
  const s = sectionId && GUIDE_SECTIONS.find(x => x.id === sectionId);
  if (s) {
    return `
    <div class="view guide-view view--grouped">
      ${navBar({ title: esc(s.short || s.title), large: false })}
      <div class="scr">${guideSectionHtml(s.id)}</div>
    </div>`;
  }
  return `
    <div class="view guide-view view--grouped">
      ${navBar({ title: 'Guide' })}
      <div class="scr">
        <div class="hist-tools">
          <input type="search" id="guideSearch" maxlength="${SEARCH_MAX}" class="search" placeholder="Rechercher un sujet" value="${esc(guideQuery)}"
                 autocomplete="off" enterkeyhint="search" aria-label="Rechercher dans le guide">
        </div>
        <div id="guideList">${guideListHtml()}</div>
      </div>
    </div>`;
}

// Bouton « Ouvrir … » d'un sujet : le réglage dont il parle, d'un toucher (Questions sur l'app et tes données).
// go = { action, label, data? } ; l'action est une de celles de l'app (tests/unit/guide.mjs)
function guideGoHtml(t) {
  const g = t.go;
  if (!g?.action) return '';
  const data = Object.entries(g.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button class="btn btn--primary btn--full guide-go" data-action="${esc(g.action)}"${data}>${esc(g.label)}</button>`;
}

function renderGuideTopic(id) {
  const t = guideTopic(id);
  if (!guideShown(t)) {
    return `<div class="view guide-topic view--grouped">${navBar({ title: 'Guide' })}
      <div class="scr"><div class="empty-note">Sujet introuvable.</div></div></div>`;
  }
  const tag = t.ordered ? 'ol' : 'ul';
  const related = (t.related || []).map(guideTopic).filter(guideShown);
  return `
    <div class="view guide-topic view--grouped">
      ${navBar({ title: esc(t.title), large: true })}
      <div class="scr">
        ${t.iphone ? '<p class="guide-badge">Réservé à l\'app iPhone</p>' : ''}
        <div class="group guide-card">
          <p class="guide-lead">${guideRich(t.lead)}</p>
          ${t.steps?.length ? `<${tag} class="guide-steps guide-steps--${tag}">${t.steps.map(s => `<li>${guideRich(s)}</li>`).join('')}</${tag}>` : ''}
        </div>
        ${guideGoHtml(t)}
        ${related.length ? `
        <h2 class="group-title">Voir aussi</h2>
        <div class="group">${related.map(guideRowHtml).join('')}</div>` : ''}
      </div>
    </div>`;
}

SCREENS.set('guide', { render: sectionId => renderGuide(sectionId) });
SCREENS.set('guide-topic', { render: id => renderGuideTopic(id) });

// Recherche : seule la liste est redessinée (le champ garde le focus et le clavier)
document.addEventListener('input', e => {
  if (e.target.id !== 'guideSearch') return;
  guideQuery = e.target.value;
  const list = $('#guideList');
  if (list) list.innerHTML = guideListHtml();
});

registerActions({
  'go-guide': () => { guideQuery = ''; navigate('guide'); },
  // Réglages › Aide › Questions sur l'app et tes données : la section « donnees » du guide
  'go-guide-data': () => { navigate(makeRoute('guide', 'donnees')); },
  'open-guide-topic': (e, el) => {
    if (!guideShown(guideTopic(el.dataset.id))) return;
    document.activeElement?.blur?.();   // clavier de la recherche refermé
    // Depuis un sujet (« Voir aussi ») : le nouveau sujet prend sa place
    navigate(makeRoute('guide-topic', el.dataset.id), { replace: currentView() === 'guide-topic' });
  },
});
