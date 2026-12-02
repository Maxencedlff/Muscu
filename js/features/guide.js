// ═══════════════════════════════════════════════════════════
//  Réglages › Guide de l'app : liste des sujets, recherche, page d'un sujet
// ═══════════════════════════════════════════════════════════
'use strict';

// Contenus : js/data/guide.js. Deux écrans inscrits dans SCREENS : « guide » (liste) et
// « guide-topic:ID » (un sujet). « Voir aussi » remplace le sujet affiché : le retour mène
// toujours à la liste, jamais à une pile de sujets.

let guideQuery = '';   // recherche en cours (gardée en revenant d'un sujet)

// Typographie française : espace insécable avant « : ; ! ? » et « % », dans les guillemets, entre un
// nombre et son unité (« 3 s » ne se coupe jamais en fin de ligne). En anglais (rien avant « : ! ? »), seuls
// « › » et les unités comptent : seconds, days, workouts en plus
function guideTypo(str) {
  return str.replace(/ ([:;!?»%›])/g, '\u00a0$1').replace(/« /g, '«\u00a0')
    .replace(/(\d) (s|h|kg|lbs|km|min|jours|minutes|secondes|séances|seconds|days|workouts)(?![\p{L}])/gu, '$1\u00a0$2');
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

function guideRowHtml(topic) {
  return `
    <button class="cell cell--nav guide-row" data-action="open-guide-topic" data-id="${esc(topic.id)}">
      ${guideIconHtml(topic)}
      <span class="cell__body">
        <span class="cell__title">${esc(topic.title)}</span>
        ${topic.iphone ? `<span class="cell__sub">${esc(t('guide.iphoneSub'))}</span>` : ''}
      </span>
      ${icon('chevron.right', 16)}
    </button>`;
}

function guideListHtml() {
  if (guideQuery.trim()) {
    const found = guideSearch(guideQuery).filter(guideShown);
    return found.length
      ? `<h2 class="group-title">${esc(t('guide.topicsCount', { n: found.length }))}</h2><div class="group">${found.map(guideRowHtml).join('')}</div>`
      : `<div class="empty-note">${esc(t('guide.noMatch'))}</div>`;
  }
  return GUIDE_SECTIONS.map(s => ({ s, topics: s.topics.filter(guideShown) })).filter(x => x.topics.length).map(({ s, topics }) => `
        <h2 class="group-title">${esc(s.title)}</h2>
        <div class="group">${topics.map(guideRowHtml).join('')}</div>`).join('');
}

function renderGuide() {
  return `
    <div class="view guide-view view--grouped">
      ${navBar({ title: esc(t('guide.title')) })}
      <div class="scr">
        <div class="hist-tools">
          <input type="search" id="guideSearch" maxlength="${SEARCH_MAX}" class="search" placeholder="${esc(t('guide.searchPlaceholder'))}" value="${esc(guideQuery)}"
                 autocomplete="off" enterkeyhint="search" aria-label="${esc(t('guide.searchAria'))}">
        </div>
        <div id="guideList">${guideListHtml()}</div>
      </div>
    </div>`;
}

function renderGuideTopic(id) {
  const topic = guideTopic(id);
  if (!guideShown(topic)) {
    return `<div class="view guide-topic view--grouped">${navBar({ title: esc(t('guide.title')) })}
      <div class="scr"><div class="empty-note">${esc(t('guide.notFound'))}</div></div></div>`;
  }
  const tag = topic.ordered ? 'ol' : 'ul';
  const related = (topic.related || []).map(guideTopic).filter(guideShown);
  return `
    <div class="view guide-topic view--grouped">
      ${navBar({ title: esc(topic.title), large: true })}
      <div class="scr">
        ${topic.iphone ? `<p class="guide-badge">${esc(t('guide.iphoneBadge'))}</p>` : ''}
        <div class="group guide-card">
          <p class="guide-lead">${guideRich(topic.lead)}</p>
          ${topic.steps?.length ? `<${tag} class="guide-steps guide-steps--${tag}">${topic.steps.map(s => `<li>${guideRich(s)}</li>`).join('')}</${tag}>` : ''}
        </div>
        ${related.length ? `
        <h2 class="group-title">${esc(t('guide.seeAlso'))}</h2>
        <div class="group">${related.map(guideRowHtml).join('')}</div>` : ''}
      </div>
    </div>`;
}

SCREENS.set('guide', { render: () => renderGuide() });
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
  'open-guide-topic': (e, el) => {
    if (!guideShown(guideTopic(el.dataset.id))) return;
    document.activeElement?.blur?.();   // clavier de la recherche refermé
    // Depuis un sujet (« Voir aussi ») : le nouveau sujet prend sa place
    navigate(makeRoute('guide-topic', el.dataset.id), { replace: currentView() === 'guide-topic' });
  },
});
