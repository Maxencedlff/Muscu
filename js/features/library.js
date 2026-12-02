// ═══════════════════════════════════════════════════════════
//  Bibliothèque d'exercices : recherche, filtres par matériel et par muscle, progressions
//  Programme › Bibliothèque (« library ») puis la fiche d'un exercice (« library-ex:NOM »)
// ═══════════════════════════════════════════════════════════
'use strict';

let libQuery = '';       // recherche en cours (gardée en revenant d'une fiche)
let libEquip = 'all';    // filtre de matériel de l'écran (indépendant de la feuille d'ajout)

let libMuscle = NO_MUSCLE_FILTER;   // filtre par muscle de l'écran (groupe, muscle précis)

// Même écran pour choisir les exercices d'une séance du programme (« lib-pick:CAT », retour de Maxence du 16/11 :
// « quand on crée un programme, on ne retrouve plus l'interface de la bibliothèque »). Mêmes groupes illustrés, même
// liste, même recherche, mêmes filtres ; seuls changent la barre (Annuler, Sélectionner), le toucher d'une ligne
// (ajouter au lieu d'ouvrir la fiche), la ligne « Créer un exercice » et les exercices de la personne, ajoutés à la
// liste. Le réglage de l'exercice suit tout de suite (js/features/programme-editor.js, progPickExercises).
let libPickOn = false;   // écran dessiné en mode choix (posé par le rendu de chaque route)
let libPick = { cat: null, multi: false, sel: [] };   // séance visée, sélection multiple et noms cochés

// Exercices proposés : la bibliothèque, plus, en mode choix, ceux que la personne a créés (sans fiche ; matériel
// choisi à la création, sinon visibles avec tous les filtres). Gardés tant que la donnée ne change pas.
let libEntriesMemo = null;
function libEntries() {
  if (!libPickOn) return EXERCISE_CATALOGUE;
  if (libEntriesMemo?.v !== dataVersion) {
    const mine = exerciseLibrary().filter(n => !catalogueEntry(n)).map(n => ({ name: n, equip: equipmentOf(n), aliases: [], mine: true }));
    libEntriesMemo = { v: dataVersion, list: [...EXERCISE_CATALOGUE, ...mine] };
  }
  return libEntriesMemo.list;
}
// Déjà dans la séance visée : la ligne le dit ; le toucher l'ajoute quand même, en bloc de plus (le même exercice deux
// fois, pré-fatigue au début et vraies séries à la fin : js/data/blocks.js)
function libPickHas(name) {
  return (prog().exercises[libPick.cat] || []).some(e => sameExerciseName(e.name, name));
}

// Sections de la liste, dans l'ordre du corps : rangement par le premier muscle principal (MUSCLE_GROUPS)
function libSection(e) {
  if (e.equip === 'cardio') return t('library.sectionCardio');
  // Exercice créé (prog-ajout) : ses muscles ; muscle profond seul (vacuum) : avec son groupe (abdominaux)
  const m = e.primary ? e : exerciseMuscles({ name: e.name });
  const deepGroup = !m.primary?.length && DEEP_MUSCLES[m.deep?.[0]]?.group;
  return MUSCLE_GROUPS.find(g => (deepGroup ? g.id === deepGroup : g.muscles.includes(m.primary?.[0])))?.label || t('library.sectionOther');
}

// Une ligne par exercice, même mise en page que les groupes : nom et détails à gauche, personnage 3D à
// droite avec le muscle principal en rouge (retour de Maxence, 13/11 : « une liste, ce n'est ni pratique ni
// joli »). Cardio ou muscle sans image : la ligne garde son texte seul.
// Sous-titre sur une seule ligne, pour un rythme régulier (panel du 13/11) : deux muscles au plus et le
// matériel en court, un seul muscle si c'est encore trop long, points de suspension en dernier recours (CSS).
// Le muscle filtré passe devant. VoiceOver lit tout : nom, tous les muscles principaux, matériel entier.
// Le matériel n'est jamais coupé (« Mollets · Quadriceps · Car… » sur iPhone SE, panel du 13/11) : il a sa propre
// boîte qui ne rétrécit pas, seuls les muscles peuvent finir en « … ». Le choix deux muscles / un muscle se fait
// sur la largeur réelle, après le rendu (fitLibSubs).
function libSubHtml(m, equip) {
  // Un seul muscle qui ne tient toujours pas (iPhone SE) : nom court plutôt que « Ischio-jam… »
  const two = musclesLine(m, 2), one = musclesLine(m, 1).replace('Ischio-jambiers', 'Ischios');
  const mus = `<span class="mgc__mus"${one !== two ? ` data-short="${esc(one)}"` : ''}>${esc(two)}</span>`;
  if (!equip) return mus;
  return `${two ? mus : ''}<span class="mgc__eq">${two ? '\u00a0· ' : ''}${esc(equip)}</span>`;
}
// Deux muscles qui ne tiennent pas en entier : un seul (texte agrandi : rien à faire). Mesure tout de suite, puis
// à l'image suivante et une fois les polices chargées : la police de secours, plus étroite, faisait tout tenir à tort
// Largeur voulue mesurée sans rétrécir la boîte : WebKit donne scrollWidth = clientWidth sous des « … »
function libSubOverflows(mus) {
  const sub = mus.parentElement;
  mus.style.flexShrink = '0';
  const need = mus.getBoundingClientRect().width + (sub.querySelector('.mgc__eq')?.getBoundingClientRect().width || 0);
  mus.style.flexShrink = '';
  return need > sub.clientWidth - 2;   // 2 px de marge : à la limite, WebKit pose déjà les « … » (arrondis)
}
function fitLibSubsNow(scope) {
  scope.querySelectorAll('.library .mgc__mus[data-short]').forEach(el => {
    if (libSubOverflows(el)) { el.textContent = el.dataset.short; el.removeAttribute('data-short'); }
  });
}
function fitLibSubs(scope = document) {
  fitLibSubsNow(scope);
  requestAnimationFrame(() => fitLibSubsNow(scope));
  document.fonts?.ready.then(() => fitLibSubsNow(scope));
}
window.addEventListener('resize', () => fitLibSubsNow(document));
// Noms voisins qui ne diffèrent que d'une lettre : le geste en sous-titre, à la place des muscles (les noms, données
// partagées, ne changent pas ; panel finitions : « Abducteurs » et « Adducteurs » se suivent dans la liste)
const LIB_HINTS = {
  'Abducteurs machine': t('library.hintAbductors'),
  'Adducteurs machine': t('library.hintAdductors'),
};
function libRowHtml(e) {
  const q = EQUIPMENT.find(x => x.id === e.equip);
  const m = exerciseMuscles({ name: e.name }), id = m.primary?.[0];
  const f = libMuscle.muscle, shown = f && m.primary.includes(f) ? { ...m, primary: [f, ...m.primary.filter(x => x !== f)] } : m;
  const hint = LIB_HINTS[e.name] || (!m.primary.length && m.deep?.length ? deepMusclesNames(m) : null);
  const sub = hint ? `<span class="mgc__mus">${esc(hint)}</span>` : libSubHtml(shown, q?.short || q?.label || '');
  if (libPickOn) return libPickRowHtml(e, sub, id);
  // Intitulé VoiceOver = le texte affiché (WCAG 2.5.3, panel du 19/11) : nom, puis muscles et matériel
  return `<button class="cell mgc mgc--ex" data-action="open-library-ex" data-name="${esc(e.name)}">
      <span class="mgc__text"><span class="mgc__title">${esc(exName(e.name))}</span>
        <span class="mgc__sub">${sub}</span></span>
      ${isMuscleId(id) ? muscleImgHtml(id, true) : ''}
    </button>`;
}
// Ligne du mode choix : même ligne illustrée ; en sélection multiple, une case ronde à gauche (comme Photos d'iOS),
// lue « case à cocher » par VoiceOver. Déjà dans la séance : dit en sous-titre, et ajouté en bloc de plus si on le choisit.
function libPickRowHtml(e, sub, id) {
  const has = libPickHas(e.name), on = libPick.sel.includes(e.name), multi = libPick.multi;
  const state = multi ? ` role="checkbox" aria-checked="${on}"` : '';
  // Intitulé VoiceOver = le texte affiché (WCAG 2.5.3, panel du 19/11) : nom, puis muscles et matériel ou « Déjà dans la séance »
  return `<button class="cell mgc mgc--ex${libPick.multi ? ' mgc--pick' : ''}" data-action="lib-pick" data-name="${esc(e.name)}"${state}>
      ${libPick.multi ? `<span class="mgc__check" aria-hidden="true">${icon('checkmark', 14)}</span>` : ''}
      <span class="mgc__text"><span class="mgc__title">${esc(exName(e.name))}</span>
        <span class="mgc__sub">${has ? `<span class="mgc__mus">${t('library.alreadyInSession')}</span>` : sub}</span></span>
      ${isMuscleId(id) ? muscleImgHtml(id, true) : ''}
    </button>`;
}
// « Créer un exercice » (liste) ou « Créer « nom tapé » » (recherche sans le nom exact) : nom, muscles, matériel
// et réglage sur un seul écran (Programme › Exercice)
function libCreateHtml(name = '') {
  const label = name ? t('library.createNamed', { name: esc(name) }) : t('library.createExercise');
  return `<div class="group lib-create"><button class="cell cell--action" data-action="lib-pick-create" data-name="${esc(name)}">${icon('plus', 20)}<span>${label}</span></button></div>`;
}

// ── Groupes de muscles en liste illustrée (filtre sans groupe choisi) ─
// Sans groupe choisi, les pastilles des groupes deviennent une liste iOS : nom et nombre d'exercices à
// gauche, personnage 3D maison à droite, muscles du groupe en rouge (img/muscles/<id>.webp, dépôt
// mdlf-perso, src/cartes.py). Toucher une ligne = toucher la pastille du groupe (même action, même
// ordre). Un groupe choisi : retour aux pastilles, pour garder la liste des exercices en haut.
function libMatches(f) {
  return libEntries().filter(e => (libEquip === 'all' || e.equip === libEquip || (e.mine && !e.equip))
    && muscleFilterMatch(exerciseMuscles({ name: e.name }), f));
}
// Exercice dont le muscle principal (le premier) est dans le filtre : c'est lui qui compte pour un groupe
function libMainMatch(e, f) {
  const m = exerciseMuscles({ name: e.name }), t = muscleFilterTargets(f), first = m.primary?.[0];
  return !t || t.includes(first) || (!first && deepInGroup(m, f));
}
function exercisesCountLabel(n) { return n ? t('common.exercises', { n }) : t('library.noExercise'); }

// Image décorative (alt vide) : VoiceOver lit le libellé de la ligne ; sans fichier, la ligne garde son texte
function muscleImgHtml(id, lazy = false) {
  return `<img class="mgc__img" src="img/muscles/${id}.webp" alt="" width="300" height="200" decoding="async"${lazy ? ' loading="lazy"' : ''}>`;
}

function muscleGroupsHtml(action) {
  const rows = MUSCLE_GROUPS.map(g => {
    const count = exercisesCountLabel(libMatches({ group: g.id, muscle: null }).filter(e => libMainMatch(e, { group: g.id, muscle: null })).length);
    return `<button class="cell mgc" data-action="${action}" data-group="${g.id}">
        <span class="mgc__text"><span class="mgc__title">${esc(g.label)}</span><span class="mgc__sub">${count}</span></span>
        ${muscleImgHtml(g.id)}
      </button>`;
  }).join('');
  return `<div class="mf mgcs group" data-mf="${action}" role="group" aria-label="${t('library.muscleGroups')}"${libQuery.trim() ? ' hidden' : ''}>${rows}</div>`;
}
// Groupe choisi : la rangée du matériel se replie en une pastille « Matériel : Tout » en tête des groupes
// (trois rangées de pastilles mangeaient un tiers de l'écran, panel du 13/11) ; elle ouvre une feuille d'actions
function libEquipLabel() { return libEquip === 'all' ? t('library.all') : EQUIPMENT.find(q => q.id === libEquip)?.label || t('library.all'); }
function libEquipMenuChip() {
  return `<button class="ax__chip lib__equip-menu${libEquip === 'all' ? '' : ' is-on'}" data-action="lib-equip-menu" aria-haspopup="dialog">${t('library.equipChip', { equip: esc(libEquipLabel()) })}${icon('chevron.down', 12)}</button>`;
}
function libMuscleBoxHtml() {
  return libMuscle.group ? muscleFilterHtml('lib-muscle', libMuscle, libEquipMenuChip()) : muscleGroupsHtml('lib-muscle');
}
// focus : après un toucher, VoiceOver reste sur le choix (pastille du groupe, ou première ligne)
function refreshLibMuscleBox(focus = false) {
  const box = $('.library .mf');
  if (!box) return;
  box.outerHTML = libMuscleBoxHtml();
  const equip = $('.library .lib__equip');
  if (equip) equip.hidden = !!libMuscle.group;
  if (!focus) return;
  const g = libMuscle.group;
  const target = g ? $(`.library .mf__row--sub [data-muscle="${libMuscle.muscle || ''}"]`)
    : $('.library .mgc');
  target?.focus({ preventScroll: true });
}

function libListHtml() {
  const q = libQuery.trim();
  const items = libMatches(libMuscle)
    .map(e => ({ e, score: q ? exerciseMatchScore(e.name, q) : 2 })).filter(x => x.score > 0);
  // Mode choix : « Créer » en tête de la liste, ou après les résultats tant que le nom exact n'existe pas
  const create = !libPickOn ? '' : !q ? libCreateHtml()
    : libEntries().some(e => normName(e.name) === normName(q)) ? '' : libCreateHtml(q);
  if (!items.length) {
    const why = q ? t('library.forQuery', { q: esc(q) }) : muscleFilterTargets(libMuscle) ? t('library.forMuscleEquip') : '';
    return `<div class="empty-note">${t('library.noneFound', { why })}${libPickOn ? '' : t('library.createFromSession')}</div>${create}`;
  }
  // Recherche : liste à plat, les meilleurs d'abord ; sinon par grande zone du corps, dans l'ordre alphabétique
  if (q) {
    items.sort((a, b) => b.score - a.score || exName(a.e.name).localeCompare(exName(b.e.name), LOCALE));
    return `<div class="group">${items.map(x => libRowHtml(x.e)).join('')}</div>${create}`;
  }
  return create + libGroupedHtml(items);
}
function libGroupedHtml(items) {
  // Filtre par muscle : une seule section, nommée comme la pastille (un soulevé de terre rangé en Jambes
  // reste visible sous « Dos » sans ouvrir de section Jambes)
  // Deux sections (retour de Maxence, 15/11 : « dans pec on tombe sur burpees ? ») : d'abord les exercices dont c'est
  // le muscle PRINCIPAL (le premier, celui de la vignette), puis « Pectoraux en second » pour les autres
  if (muscleFilterTargets(libMuscle)) {
    const g = MUSCLE_GROUP_BY_ID.get(libMuscle.group);
    const name = libMuscle.muscle ? muscleLabel(libMuscle.muscle) : g.label;
    const all = items.map(x => x.e).sort((a, b) => exName(a.name).localeCompare(exName(b.name), LOCALE));
    const main = all.filter(e => libMainMatch(e, libMuscle)), also = all.filter(e => !libMainMatch(e, libMuscle));
    const sec = (title, list) => list.length ? `<div class="group-title">${title} · ${list.length}</div><div class="group">${list.map(libRowHtml).join('')}</div>` : '';
    return sec(esc(name), main) + sec(t('library.secondary', { name: esc(name) }), also);
  }
  const order = [...MUSCLE_GROUPS.map(g => g.label), t('library.sectionCardio'), t('library.sectionOther')];
  return order.map(title => {
    const list = items.filter(x => libSection(x.e) === title).map(x => x.e).sort((a, b) => exName(a.name).localeCompare(exName(b.name), LOCALE));
    return list.length ? `<div class="group-title">${title} · ${list.length}</div><div class="group">${list.map(libRowHtml).join('')}</div>` : '';
  }).join('');
}

// Groupe choisi = un niveau de navigation iOS, sans nouvelle route (panel du 13/11 : le retour disait « Programme »
// et sortait de la Bibliothèque) : titre du groupe, retour « ‹ Bibliothèque » qui remet le filtre à zéro
function libNavBar() {
  const g = MUSCLE_GROUP_BY_ID.get(libMuscle.group);
  const root = libPickOn ? t('library.groups') : t('library.title');
  const right = libPickOn ? libPickRightHtml(!!g) : '';
  // Choix : titre court « Exercices » (« Ajouter un exercice » était coupé sur iPhone SE entre Annuler et Sélectionner)
  if (!g) return navBar({ title: libPickOn ? t('library.exercises') : t('library.title'), right, ...(libPickOn ? { left: libPickLeftHtml() } : {}) });
  const back = `<button class="navbar__back" data-action="lib-muscle" data-group="" aria-label="${t('library.backTo', { root })}">
      ${icon('chevron.left', 22)}<span class="navbar__back-label" data-full="${root}">${root}</span>
    </button>`;
  return navBar({ title: esc(g.label), large: false, left: back, right });
}
// Barre du mode choix : « Annuler » ramène à la séance (ou quitte la sélection multiple) ; à droite, « Sélectionner »
// puis « Ajouter (n) », grisé tant que rien n'est coché. Dans un groupe, la gauche garde le retour vers les groupes :
// « Annuler » de la sélection passe alors à droite, avant « Ajouter (n) » (sinon on ne pouvait plus en sortir)
function libPickLeftHtml() {
  return libPick.multi
    ? `<button class="navbar__text" data-action="lib-pick-multi" aria-label="${t('library.cancelSelection')}">${t('common.cancel')}</button>`
    : `<button class="navbar__text" data-action="back">${t('common.cancel')}</button>`;
}
function libPickRightHtml(inGroup = !!libMuscle.group) {
  if (!libPick.multi) return `<button class="navbar__text" data-action="lib-pick-multi">${t('library.select')}</button>`;
  const n = libPick.sel.length;
  const cancel = inGroup ? `<button class="navbar__text lib-pick-cancel" data-action="lib-pick-multi" aria-label="${t('library.cancelSelection')}">${t('common.cancel')}</button>` : '';
  return `${cancel}<button class="navbar__text navbar__text--bold lib-pick-add" data-action="lib-pick-add"${n ? '' : ' disabled'}
      aria-label="${n ? t('library.addCount', { count: t('common.exercises', { n }) }) : t('library.addNone')}">${t('library.add')}${n ? ` (${n})` : ''}</button>`;
}

function renderLibrary(pickCat = null) {
  libPickOn = pickCat !== null;
  if (libPickOn && !sessionKeys().includes(pickCat)) {
    return `<div class="view library view--grouped">${navBar({ title: t('library.exercises') })}<div class="scr"><div class="empty-note">${t('library.sessionGone')}</div></div></div>`;
  }
  if (libPickOn && libPick.cat !== pickCat) libPick = { cat: pickCat, multi: false, sel: [] };
  return `
    <div class="view library${libPickOn ? ' library--pick' : ''} view--grouped">
      ${libNavBar()}
      <div class="scr">
        <div class="hist-tools">
          <input type="search" id="libSearch" maxlength="${SEARCH_MAX}" class="search" placeholder="${document.documentElement.classList.contains('type-xl') ? t('library.searchShort') : t('library.searchPlaceholder')}" value="${esc(libQuery)}"
                 autocomplete="off" enterkeyhint="search" aria-label="${t('library.searchLabel')}">
          <div class="ax__equip lib__equip" role="group" aria-label="${t('library.equipment')}"${libMuscle.group ? ' hidden' : ''}>
            ${[{ id: 'all', label: t('library.all') }, ...EQUIPMENT].map(({ id, label }) =>
              `<button class="ax__chip" aria-pressed="${libEquip === id}" data-action="lib-equip" data-equip="${id}">${label}</button>`).join('')}
          </div>
          ${libMuscleBoxHtml()}
        </div>
        <div id="libList">${libListHtml()}</div>
      </div>
    </div>`;
}

// ── Fiche d'un exercice ─────────────────────────────────────
// Grande illustration en tête (vidéo du coach, sinon animation 3D, sinon le muscle principal sur le personnage ; rien
// pour le cardio sans image), nom en grand titre et « muscles · matériel », puis des onglets : À propos (conseil, consignes,
// muscles, matériel, progression, force), Historique, Courbe et Records (écran de Progrès d'un exercice, js/features/
// progress-chart.js : mêmes calculs). Onglet gardé pendant la session, À propos pour un autre exercice.
// name : nom de la bibliothèque ou nom tapé par la personne (« Comment faire » d'un alias) : les muscles
// sont ceux qu'elle a choisis pour ce nom, sinon les muscles vérifiés
const LIB_EX_TABS = [['about', t('library.tabAbout')], ['history', t('library.tabHistory')], ['chart', t('library.tabChart')], ['records', t('library.tabRecords')]];
let libExTab = 'about';
let libExTabOf = null;   // exercice de l'onglet gardé

// Image décorative : le titre et la ligne « muscles · matériel » disent déjà tout (VoiceOver ne la lit pas)
function libExHeroHtml(name) {
  const media = exerciseVideoHtml(name);
  if (media) return `<div class="exhero exhero--media">${media}</div>`;
  const m = exerciseMuscles({ name }), id = m.primary?.[0];
  // Muscle profond seul (vacuum) : le personnage sans rouge et la raison, jamais un faux rouge sur les abdominaux
  if (!id && m.deep?.length) {
    return `<figure class="exhero exhero--deep">${bodyMapHtml({}, { view: 'front', className: 'exhero__body' })}
      <figcaption class="exhero__cap">${esc(t('library.deepCaption', { name: deepMuscleLabel(m.deep[0]) }))}</figcaption></figure>`;
  }
  if (!isMuscleId(id)) return '';
  // L'image d'un muscle le montre entier en rouge plein : seulement si aucun de ses sous-muscles n'est en rouge atténué
  // sur le personnage détaillé (panel atlas t2 : Abducteurs, moyen fessier plein et grand fessier atténué). Sinon un
  // autre muscle principal qui le permet, sinon le personnage détaillé lui-même, sans toucher (la carte plus bas l'a)
  const hero = libExHeroMuscle(name, m);
  if (hero) return `<div class="exhero"><img class="exhero__img" src="img/muscles/${hero}.webp" alt="" width="600" height="400" decoding="async"></div>`;
  // Personnage détaillé : mêmes couleurs que la carte « Muscles » plus bas, et la même légende (panel affichage-e t7)
  const lv = exercisePartLevels(name, m).levels, roles = new Set(Object.values(lv));
  const key = [[2, 'main', t('library.keyTarget')], [1, 'help', t('library.keyHelp')]].filter(([l]) => roles.has(l))
    .map(([, k, w]) => `<span class="exhero__key"><span class="mline2__dot mline2__dot--${k}" aria-hidden="true"></span>${w}</span>`).join('');
  return `<figure class="exhero exhero--deep exhero--atlas">${bodyAtlasHtml(lv, { className: 'exhero__body' })}
    ${key ? `<figcaption class="exhero__cap exhero__legend" aria-hidden="true">${key}</figcaption>` : ''}</figure>`;
}

// Muscle de l'image de tête : le premier muscle principal dont aucun sous-muscle n'est atténué ; null s'il n'y en a pas
function libExHeroMuscle(name, m) {
  const lv = exercisePartLevels(name, m).levels;
  return m.primary.find(id => isMuscleId(id) && !atlasPartsOf(id).some(p => lv[p] === 1)) || null;
}

// Historique, Courbe ou Records d'un exercice jamais fait : un état vide qui dit quoi faire
function libExEmptyHtml(what) {
  return `<div class="exempty">${icon(what === 'chart' ? 'chart' : 'clock.history', 28)}
      <p class="exempty__title">${t('library.notDoneYet')}</p>
      <p class="exempty__sub">${what === 'records' ? t('library.emptyRecords') : what === 'chart' ? t('library.emptyChart') : t('library.emptyHistory')}</p>
    </div>`;
}

function libExAboutHtml(e, name) {
  const { easier, harder } = progressionOf(e.name);
  const link = (n, lbl) => n ? `<button class="cell cell--nav" data-action="open-library-ex" data-name="${esc(n)}">
      <span class="cell__body"><span class="cell__sub">${lbl}</span><span class="cell__title">${esc(exName(n))}</span></span>${icon('chevron.right', 16)}</button>` : '';
  const share = bodyShare(e);
  // Autres noms de la fiche, sans celui déjà affiché en titre (le nom anglais est souvent un alias)
  const aliases = isEn() ? e.aliases.filter(a => normName(a) !== normName(exName(e.name))) : e.aliases;
  // « Comment faire » en tête, juste sous l'illustration et les onglets, puis l'erreur fréquente et la dernière note
  // (panel « yeux neufs » du 16/11 : sous « Erreur fréquente », les consignes tombaient sous le pli)
  return `${howToHtml(e.name)}
        ${howToTipHtml(e.name)}
        ${libExNotesHtml(e.name, 1)}
        ${exMusclesGroupHtml({ name }, 'Muscles', { textOnly: !exerciseVideoHtml(name), atlas: true })}
        <div class="group">
          <div class="cell"><span class="cell__body"><span class="cell__title">${t('library.equipment')}</span></span>
            <span class="cell__value">${esc(EQUIPMENT.find(q => q.id === e.equip)?.label || '—')}</span></div>
          <div class="cell"><span class="cell__body"><span class="cell__title">${t('library.measure')}</span></span>
            <span class="cell__value">${MEASURES[measureOf(e)].label}</span></div>
          ${share ? `<div class="cell"><span class="cell__body"><span class="cell__title">${t('library.bodyweightLifted')}</span></span>
            <span class="cell__value num">≈ ${Math.round(share * 100)} %</span></div>` : ''}
        </div>
        ${easier || harder ? `<div class="group-title">${t('library.progression')}</div><div class="group">${link(easier, t('library.easier'))}${link(harder, t('library.harder'))}</div>` : ''}
        ${strengthGroupHtml(e.name)}
        ${aliases.length ? `<div class="group-foot">${t('library.alsoCalled', { names: esc(aliases.join(', ')) })}</div>` : ''}`;
}

function renderLibraryEx(name) {
  const e = catalogueEntry(name);
  if (!e) return `<div class="view library-ex view--grouped">${navBar({ title: t('library.exercise') })}<div class="scr"><div class="empty-note">${t('library.notFound')}</div></div></div>`;
  if (libExTabOf !== e.name) { libExTab = 'about'; libExTabOf = e.name; statsMode = 'charge'; }
  const done = [...exerciseIndex().values()].find(it => catalogueEntry(it.name)?.name === e.name);
  const st = done ? exStatsParts(done, { fiche: true }) : null;
  const more = done ? `<div class="group"><button class="cell cell--nav" data-action="open-stats-ex" data-ex="${esc(done.exId)}">
            <span class="cell__body"><span class="cell__title">${t('library.seeProgress')}</span></span>${icon('chevron.right', 16)}</button></div>` : '';
  const panels = {
    about: libExAboutHtml(e, name),
    history: st ? `${libExNotesHtml(e.name, 5)}<div class="group">${st.sessions}</div>${more}` : libExEmptyHtml('history'),
    chart: st ? st.chart : libExEmptyHtml('chart'),
    records: st ? `${st.records}${st.target}` : libExEmptyHtml('records'),
  };
  const q = EQUIPMENT.find(x => x.id === e.equip);
  const mSub = exerciseMuscles({ name });
  // Muscles sous le titre : les pastilles en rouge plein du personnage détaillé (mêmes rangs, mêmes noms que les lignes de
  // la fiche : « Haut des pectoraux » au développé incliné, « Quadriceps (vastes latéral et médial) » au soulevé de terre sumo), sinon les muscles
  // principaux ; dans l'ordre des muscles principaux de la bibliothèque
  const lv = exercisePartLevels(name, mSub).levels, pills = atlasPills(lv);
  const rank = it => Math.min(...it.ids.map(id => { const i = mSub.primary.indexOf(atlasPart(id).parent); return i < 0 ? 99 : i; }));
  const mMain = pills.filter(p => p.level >= 2).sort((a, b) => rank(a) - rank(b)).map(p => p.label);
  const sub = [[...new Set([...(mMain.length ? mMain : mSub.primary.map(muscleLabel)), ...(mSub.deep || []).map(id => deepMuscleLabel(id, true))])].join('\u00a0· '), q?.label].filter(Boolean).join('\u00a0· ');   // « · » collé au mot d'avant : le matériel ne se lit pas comme un muscle
  // « Aide : Grand fessier » sous le sous-titre (panel t12 : sans défiler, on ne voyait que le ciblé) ; 3 noms au plus
  const help = pills.filter(p => p.level === 1).map(p => p.label);
  const helpTxt = help.length ? `${t('library.helpLine', { names: help.slice(0, 3).join(', ') })}${help.length > 3 ? t('library.andMore', { n: help.length - 3 }) : ''}` : '';
  const title = exName(catalogueAliasOf(name) ? name : e.name);
  return `
    <div class="view library-ex view--grouped">
      ${navBar({ title: '' })}
      <div class="scr">
        ${libExHeroHtml(name)}
        <h1 class="scr-title exhead__title">${esc(title)}</h1>
        ${sub ? `<p class="exhead__sub">${esc(sub)}</p>` : ''}
        ${sub && helpTxt ? `<p class="exhead__help">${esc(helpTxt)}</p>` : ''}
        ${aliasNoteHtml(name, 'scr-sub ex-alias library-ex__alias')}
        <div class="segmented seg-full extabs" role="tablist" aria-label="${t('library.exSheet')}">
          ${LIB_EX_TABS.map(([k, l]) => `<button class="segmented__btn${libExTab === k ? ' segmented__btn--active' : ''}" role="tab" id="extab-${k}"
            aria-selected="${libExTab === k}" aria-controls="expanel-${k}" data-action="lib-ex-tab" data-tab="${k}">${l}</button>`).join('')}
        </div>
        ${LIB_EX_TABS.map(([k]) => `<div class="expanel" role="tabpanel" id="expanel-${k}" aria-labelledby="extab-${k}"${libExTab === k ? '' : ' hidden'}>${panels[k]}</div>`).join('')}
      </div>
    </div>`;
}

// Onglet choisi : les panneaux sont déjà là, seul l'affichage change (l'animation de l'en-tête continue) ;
// la courbe se dessine quand son panneau devient visible (largeur nulle tant qu'il est caché)
function setLibExTab(k) {
  libExTab = k;
  document.querySelectorAll('.library-ex .extabs [role="tab"]').forEach(b => {
    const on = b.dataset.tab === k;
    b.classList.toggle('segmented__btn--active', on);
    b.setAttribute('aria-selected', String(on));
  });
  document.querySelectorAll('.library-ex .expanel').forEach(p => { p.hidden = p.id !== `expanel-${k}`; });
  if (k === 'chart') drawCharts();
}

SCREENS.set('library', { render: () => renderLibrary(), mount: () => fitLibSubs() });
SCREENS.set('lib-pick', { render: cat => renderLibrary(cat), mount: () => fitLibSubs() });

// Ouvre le choix pour une séance du programme : groupes illustrés, rien de coché, aucun filtre
function openLibPick(cat) {
  libQuery = ''; libEquip = 'all'; libMuscle = NO_MUSCLE_FILTER;
  libPick = { cat, multi: false, sel: [] };
  navigate(makeRoute('lib-pick', cat));
}

// Sélection multiple : la case de la ligne et la barre changent en place (défilement et focus gardés)
function refreshLibPickBar() {
  const right = $('.library--pick .navbar__side--right');
  if (right) right.innerHTML = libPickRightHtml();
  fitBackLabel();   // « Ajouter (2) » plus large : le retour se raccourcit (« Retour » ou chevron), jamais « Gro… »
}
SCREENS.set('library-ex', { render: name => renderLibraryEx(name), mount: () => { mountHowTo(); if (libExTab === 'chart') drawCharts(); } });

// Recherche : seule la liste est redessinée (le champ garde le focus et le clavier)
document.addEventListener('input', e => {
  if (e.target.id !== 'libSearch') return;
  libQuery = e.target.value;
  const groups = $('.library .mgcs');
  if (groups) groups.hidden = !!libQuery.trim();   // en recherche, les résultats viennent tout de suite
  const list = $('#libList');
  if (list) { list.innerHTML = libListHtml(); fitLibSubs(list); }
});

// Nouveau matériel : pastilles de la rangée, pastille repliée, nombres des groupes et liste à jour
function setLibEquip(id) {
  libEquip = id;
  document.querySelectorAll('[data-action="lib-equip"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.equip === id)));
  refreshLibMuscleBox();
  $('.library .mf__row--sub [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const list = $('#libList');
  if (list) { list.innerHTML = libListHtml(); fitLibSubs(list); }
}

registerActions({
  // Ouverture depuis Programme : on repart des groupes musculaires (les filtres ne restent qu'en revenant d'une fiche)
  'go-library': () => { libQuery = ''; libEquip = 'all'; libMuscle = NO_MUSCLE_FILTER; navigate('library'); },
  'open-library-ex': (e, el) => navigate(makeRoute('library-ex', el.dataset.name)),
  'lib-ex-tab': (e, el) => { if (el.dataset.tab !== libExTab) { setLibExTab(el.dataset.tab); haptic(); } },
  'lib-muscle': (e, el) => {
    const before = libMuscle.group;
    libMuscle = muscleFilterTap(el, libMuscle);
    // Groupe changé : toute la vue est redessinée (barre : titre et retour), en haut de page pour voir le titre,
    // les filtres et le 1er exercice. VoiceOver : sur le retour en entrant dans un groupe, sur la ligne du groupe
    // quitté en revenant à la liste des groupes.
    if (libMuscle.group !== before) {
      paint(0);
      const target = libMuscle.group ? $('.library .navbar__back') : $(`.library .mgcs [data-group="${before}"]`);
      target?.focus({ preventScroll: true });
      return;
    }
    refreshLibMuscleBox(true);
    const list = $('#libList');
    if (list) { list.innerHTML = libListHtml(); fitLibSubs(list); }
    $('.library .mf__row--sub [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },
  'lib-equip': (e, el) => { setLibEquip(el.dataset.equip); haptic(); },
  'lib-pick': (e, el) => {
    const name = el.dataset.name;
    if (!libPick.multi) { progPickExercises(libPick.cat, [name]); return; }
    const i = libPick.sel.indexOf(name);
    if (i >= 0) libPick.sel.splice(i, 1); else libPick.sel.push(name);
    el.setAttribute('aria-checked', String(i < 0));
    refreshLibPickBar();
    haptic();
  },
  'lib-pick-multi': () => {
    libPick.multi = !libPick.multi;
    libPick.sel = [];
    render();
    $('.library--pick .navbar__side--right .navbar__text:last-child')?.focus({ preventScroll: true });
  },
  'lib-pick-add': () => { if (libPick.sel.length) progPickExercises(libPick.cat, libPick.sel.slice()); },
  'lib-pick-create': (e, el) => openExEditNew(libPick.cat, el.dataset.name || ''),
  // Feuille d'actions iOS (comme les autres choix de l'app) : le choix en cours en gras
  'lib-equip-menu': async () => {
    const choice = await dialog({ type: 'sheet', title: t('library.equipment'), actions: [
      ...[{ id: 'all', label: t('library.all') }, ...EQUIPMENT].map(({ id, label }) => ({ label, value: id, style: libEquip === id ? 'preferred' : '' })),
      { label: t('common.cancel'), style: 'cancel' },
    ] });
    if (!choice || !$('.library')) return;
    setLibEquip(choice);
    $('.library .lib__equip-menu')?.focus({ preventScroll: true });
  },
});
