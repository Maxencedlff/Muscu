// ═══════════════════════════════════════════════════════════
//  Progrès › Muscles : personnage détaillé, travail de la période par sous-muscle
// ═══════════════════════════════════════════════════════════
'use strict';

// Même lecture que la carte des 18 muscles : plus le rouge est soutenu, plus le sous-muscle a travaillé ; même échelle de
// paliers (séries par semaine : MUSCLE_LEVEL_FROM, légende muscleLegendHtml) et mêmes périodes (muscleSpan). Un
// sous-muscle non travaillé reste gris : c'est lui qu'il faut regarder pour équilibrer. Volume : séances de la période ×
// correspondance exercice → sous-muscles (partLoad, js/data/atlas.js : principal 1 série, secondaire ½), jambes
// comprises. Zoom et nom au toucher : js/ui/body-zoom.js.

// toWork : la liste « À travailler » ; ses muscles à 0 série sont cernés sur le dessin (sinon couleur du corps, invisibles)
function progressAtlasHtml(span = muscleSpan, toWork = []) {
  const { levels } = partLoad(span);
  const on = Object.fromEntries(Object.entries(levels).filter(([, l]) => l > 0));
  const outline = toWork.filter(it => !it.sets).flatMap(it => it.ids);
  return atlasBoxHtml(bodyAtlasHtml(on, { className: 'mcard__map', title: t('progress.musclesWorked'), tap: true, tiers: true, tip: 'load', crop: false, captions: true, outline }), 'mcard__box');
}

// Cellule « À travailler » : 3 noms au plus, puis « + N autres » qui déplie la liste entière (« Moins » la replie, panel
// t6). Chaque nom est une pastille à
// toucher (atlasToWorkShow), précédée de la couleur de son état : gris, aucune série sur la période ; rose pâle, sous
// l'objectif (panel affichage-e t5 : voir d'un coup d'œil lequel n'est pas du tout travaillé ; ils viennent en premier)
const ATLAS_TO_WORK_SHOWN = 3;
function atlasToWorkNameHtml(it) {
  const state = it.sets > 0 ? 1 : 0;
  return `<button class="mlow__name" data-action="atlas-to-work" data-muscle="${it.key}" aria-pressed="false" aria-label="${t('progress.toWorkSr', { muscle: esc(it.label), state: MUSCLE_LEVEL_WORDS[state].toLowerCase() })}">${muscleLevelDot(state)}${esc(it.label)}</button>`;
}
function atlasToWorkHtml(items) {
  if (!items.length) return `<span class="cell__title cell__title--reg">${t('progress.allAtGoal')}</span>`;
  // 3 noms, texte très grand compris (panel t13 : une seule liste, 3 pastilles ; avant, 2 et une phrase en double)
  const shown = items.slice(0, ATLAS_TO_WORK_SHOWN), more = items.length - shown.length;
  return `<span class="cell__title cell__title--reg">${t('progress.toWork')}</span>
    <span class="cell__sub mlow">${shown.map(atlasToWorkNameHtml).join('')}${more ? `<button class="mlow__more" data-action="atlas-to-work-all" aria-expanded="false" aria-label="${t('progress.moreSr', { n: more })}">${t('progress.moreBtn', { n: more })}</button>` : ''}</span>
    <template class="mlow__all">${items.map(atlasToWorkNameHtml).join('')}<button class="mlow__more" data-action="atlas-to-work-all" aria-expanded="true">${t('progress.less')}</button></template>
    <template class="mlow__few">${shown.map(atlasToWorkNameHtml).join('')}${more ? `<button class="mlow__more" data-action="atlas-to-work-all" aria-expanded="false" aria-label="${t('progress.moreSr', { n: more })}">${t('progress.moreBtn', { n: more })}</button>` : ''}</template>`;
}

// Toucher un nom d'« À travailler » : sur le personnage de Progrès, seuls ses sous-muscles gris ou pâles restent mis en
// valeur, cernés (les autres calques s'effacent, comme les lignes de la fiche), la carte d'info sous le dessin donne leurs
// séries une à une, le nom reste surligné et « Tout afficher » rend le dessin entier (panels t5, t8). L'isolement dure jusqu'à
// « Tout afficher », un second toucher sur le même nom ou un autre nom ; la carte se ferme par sa croix
function atlasToWorkShow(btn) {
  const card = btn.closest('.mcard'), map = card?.querySelector('.mcard__map');
  const it = map && atlasToWork(partLoad(muscleSpan)).find(x => x.key === btn.dataset.muscle);
  if (!it) return;
  const again = map.dataset.iso === 'load' && map.dataset.isoMuscle === it.key;
  closeBodyTip();
  atlasToWorkReset(card);
  if (again) return;
  const kind = bodyKind(map.dataset.body), pl = partLoad(muscleSpan);
  // Une ligne par sous-muscle : son état (pastille), son nom (l'état en mots s'il porte le nom du muscle), ses séries
  const row = (lv, name, weekly) => `<p class="btip__level">${muscleLevelDot(lv)}<span>${esc(t('progress.tipRow', { name, sets: weekly ? weeklyTxt(weekly) : t('progress.noSets') }))}</span></p>`;
  // Tout le groupe à 0 (panel atlas-bas t4 : « Mollets, gastrocnémien médial : aucune série » trois fois) : une seule ligne
  const rows = !it.sets ? row(0, it.label, 0)
    : it.ids.map(id => { const lv = pl.levels[id] || 0; return row(lv, atlasPartTitle(id) === it.label ? MUSCLE_LEVEL_WORDS[lv] : atlasPartTitle(id), pl.weekly[id]); }).join('');
  const html = `<p class="btip__title">${esc(it.label)}</p>${rows}
    <button class="btip__link" data-action="go-stats-muscles" data-muscle="${it.key}">${t('progress.setsPerMuscle')}${icon('chevron.right', 14)}</button>`;
  // Marques : le contour des sous-muscles (gris compris : sans calque, ils se verraient mal), qui restent jusqu'à « Tout afficher »
  for (const fig of map.querySelectorAll('.body-map__fig')) {
    const view = fig.classList.contains('body-map__back') ? 'back' : 'front';
    fig.querySelector('.body-map__body').insertAdjacentHTML('beforeend', bodyOutlineHtml(kind, view, it.ids, 1, 'body-map__isomark'));
  }
  map.querySelectorAll('.body-map__p').forEach(l => l.classList.toggle('is-on', it.ids.includes(l.dataset.part)));
  map.dataset.iso = 'load'; map.dataset.isoMuscle = it.key;
  atlasIsoChip(map, it.label);
  const named = card.querySelector(`.mlow__name[data-muscle="${it.key}"]`) || btn;
  named.setAttribute('aria-pressed', 'true');
  named.insertAdjacentHTML('afterend', `<button class="mlow__reset" data-action="atlas-to-work-reset">${t('progress.showAll')}</button>`);
  atlasInfoShow(map, html, null, named);
  const r0 = map.getBoundingClientRect();
  if (r0.top < 0 || r0.bottom > innerHeight) map.scrollIntoView({ block: 'center', behavior: 'instant' });
}

// « Tout afficher » : le dessin entier, plus de nom surligné
function atlasToWorkReset(card) {
  const map = card?.querySelector('.mcard__map');
  if (!map) return;
  map.querySelectorAll('.body-map__isomark').forEach(m => m.remove());
  map.querySelectorAll('.body-map__p.is-on').forEach(l => l.classList.remove('is-on'));
  delete map.dataset.iso; delete map.dataset.isoMuscle;
  card.querySelectorAll('.mlow__name[aria-pressed="true"]').forEach(b => b.setAttribute('aria-pressed', 'false'));
  card.querySelectorAll('.mlow__reset').forEach(b => b.remove());
  atlasIsoChip(map, null);
}

// Texte très grand : le muscle isolé et « Tout afficher » sur la carte du dessin, juste sous le personnage (panel t6 : la
// liste, plus bas, n'est plus à l'écran quand on regarde le personnage) ; label null : retiré
function atlasIsoChip(map, label) {
  const box = map?.closest('.atlas-box');
  box?.parentElement?.querySelector(':scope > .atlas-box__iso')?.remove();
  if (!box || label == null) return;
  box.insertAdjacentHTML('afterend', `<div class="atlas-box__iso"><span class="atlas-box__iso-name">${esc(t('progress.onlyMuscle', { muscle: label }))}</span><button class="atlas-box__iso-all" data-action="atlas-iso-all"><span class="atlas-box__iso-txt">${t('progress.showAll')}</span>${icon('xmark', 18)}</button></div>`);
}

// Dessin et son bouton Agrandir, dans un coin du dessin (panel affichage-e t3 : un grand vide le séparait du
// personnage) : en haut à droite, où ne passent ni la tête ni les bras ; carte cadrée sur les jambes : en bas à droite
// (les mains sont en haut). Le bouton dit qu'on peut zoomer (panel t1) ; fiche et Progrès
function atlasBoxHtml(mapHtml, className, corner = 'top') {
  return `<div class="atlas-box atlas-box--${corner} ${className}">${mapHtml}<button class="mpanel__zoom" data-action="atlas-open" aria-label="${t('progress.enlargeSr')}">${icon('arrow.up.left.and.arrow.down.right', 20)}<span class="mpanel__zoom-txt" aria-hidden="true">${t('progress.enlarge')}</span></button></div>`;
}

// Légende des 3 états (carte de Progrès, Séries par muscle, vue agrandie) : mêmes mots partout ; ranges : avec les bornes
// en séries par semaine
function muscleLegendItemsHtml(ranges = true) {
  // Le dernier mot et les bornes ensemble (.mlegend__w) : à la ligne, « (1–9) » reste collé à « l'objectif » (panel t11)
  return MUSCLE_LEVEL_WORDS.map((w, lvl) => {
    const cut = w.lastIndexOf(' '), last = ranges && lvl ? `<span class="mlegend__w">${w.slice(cut + 1)} <span class="mlegend__n num">${muscleLevelRange(lvl)}</span></span>` : w.slice(cut + 1);
    return `<span class="mlegend__item">${muscleLevelDot(lvl)}${w.slice(0, cut + 1)}${last}</span>`;
  }).join('');
}

// Bulle d'un sous-muscle touché : nom de salle, séries de la période (comme la carte des 18 muscles), palier en mots,
// les 3 exercices qui l'ont le plus travaillé, le repère et le lien vers « Séries par muscle » (le muscle de l'app, mis
// en avant).
function atlasLoadTipHtml(part) {
  const pl = partLoad(muscleSpan), title = atlasPartTitle(part.id), sets = pl.sets[part.id] || 0;
  const lvl = pl.levels[part.id] || 0, weekly = pl.weekly[part.id] || 0;
  const weeks = String(MUSCLE_SPANS.month.weeks);
  const count = !roundSets(sets) ? (muscleSpan === 'month' ? t('progress.tipNoneMonth', { weeks }) : t('progress.tipNoneWeek'))
    : muscleSpan === 'month' ? t('progress.tipMonth', { sets: setsTxt(sets), weeks, weekly: String(weekly) })
    : t('progress.tipWeek', { sets: setsTxt(sets) });
  // Exercices : le plus de séries d'abord
  const top = partTopExercises(pl.byEx, part.id);
  return `<p class="btip__title" id="btipTitle">${esc(title)}</p>
    <p class="btip__sub">${count}</p>
    <p class="btip__level">${muscleLevelDot(lvl)}<span>${MUSCLE_LEVEL_WORDS[lvl]}</span></p>
    ${top.length ? `<p class="btip__sub btip__top">${esc(t('progress.tipTop', { names: top.map(([ex]) => exName(ex)).join(', ') }))}</p>` : ''}
    <p class="btip__sub btip__target">${t('progress.tipTarget', { n: String(MUSCLE_LEVEL_FROM.at(-1)) })}</p>
    ${part.parent ? `<button class="btip__link" data-action="go-stats-muscles" data-muscle="${part.parent}">${t('progress.setsPerMuscle')}${icon('chevron.right', 14)}</button>` : ''}`;
}
