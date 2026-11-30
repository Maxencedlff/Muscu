// ═══════════════════════════════════════════════════════════
//  Photos de bilan, écrans. Données, chiffrement et appels : js/data/coach-photos.js ; contrat :
//  docs/PHOTOS_BILAN.md.
//
//  - Élève : dans le coffre ouvert (Face ID déjà passé), « Envoyer à mon coach » sur un jour → feuille avec les
//    photos de ce jour ; chacune se coche à part (« Ton coach verra cette photo. Tu peux la retirer quand tu
//    veux. ») ; une seule photo ce jour-là : elle est montrée seule et le bouton dit « Envoyer cette photo ».
//    Mon coach › Bilan › Photos de bilan (`coach-photos-mine`) : ce qui est parti, « Retirer » sur chaque photo.
//  - Coach : fiche de l'élève, groupe « Photos de bilan » ; `coach-photos:UID` s'ouvre avec Face ID : photos par
//    date, deux dates côte à côte pour comparer. Aucun bouton pour enregistrer, appui long sans menu, contenu
//    masqué dans le sélecteur d'apps, refermé en quittant l'écran, en arrière-plan, après une minute sans toucher.
//  - Serveur pas à jour ou module du coffre absent : rien ne s'affiche.
//  Tout texte venu du serveur passe par esc(). Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

const cphUrls = new Map();   // coach : id → URL d'objet des photos déchiffrées, révoquées à la fermeture
let cphView = { uid: null, phase: 'loading', msg: '', a: null, b: null, done: 0, broken: 0 };
let cphPicked = new Set();   // feuille d'envoi : photos du coffre cochées

const cphCoachName = () => esc(coachName() || myCoachWord('ton'));
const cphPoseDay = p => `${photoPoseLabel(p.pose)} · ${fmtDate(cphDayTs(p.takenOn), 'short')}`;
// Code de la clé du coach (élève) : replié sous « Vérifier le code avec ton coach » (panel du 08/11 : au milieu du texte,
// ce code inquiétait plus qu'il n'aidait). Ouvert : le chiffrement en une phrase et le code à comparer.
let cphVerifyOpen = false;
function cphVerifyHtml(code) {
  if (!code) return '';
  return `
        <div class="group">
          <button class="cell cell--nav cph-verify" data-action="cph-verify" aria-expanded="${cphVerifyOpen}">
            <span class="cell__body"><span class="cell__title">Vérifier le code avec ${myCoachWord('ton')}</span></span>
            ${icon(cphVerifyOpen ? 'chevron.up' : 'chevron.down', 16)}
          </button>${cphVerifyOpen ? `
          <div class="cell"><span class="cell__body"><span class="cell__sub">Seul ${myCoachWord('ton')} peut ouvrir les photos envoyées. Ni l'équipe de MDLF Training ni personne d'autre ne le peut. Ce code doit être le même que celui en bas de sa page Photos de bilan : <span class="num cph-code">${esc(code)}</span>. S'il est différent, n'envoie plus de photo et écris à ${myCoachWord('ton')}.</span></span></div>` : ''}
        </div>`;
}

// ── Élève : coffre ──────────────────────────────────────────

// Bouton d'un jour du coffre ouvert (coach prêt à recevoir, place libre ce jour-là)
function cphDaySendHtml(g) {
  if (!cphStudentShown() || !cph.state.ready) return '';
  const day = g.day, sentDay = cph.state.photos.filter(p => p.takenOn === day).length;
  const unsent = g.photos.filter(p => !cphSentOf(p.id));
  if (!unsent.length || sentDay >= CPH_PER_DAY) return '';
  return `<button class="cph-daybtn" data-action="cph-send-day" data-day="${esc(day)}">${icon('paperplane', 16)}<span>Envoyer à ${myCoachWord('mon')}</span></button>`;
}
// « Envoyer depuis mon coffre » (Mon coach › Photos de bilan) : une fois le coffre ouvert, la feuille d'envoi du jour le plus
// récent qui a encore une photo à envoyer (panel Apple du 08/11 : le bouton ouvrait le coffre et un paragraphe expliquait
// la suite). Aucun jour à envoyer : le coffre reste ouvert, avec un mot.
function cphSendLatestDay() {
  if (!cphStudentShown() || !cph.state?.ready) return;
  const day = photoDayGroups(photoCache || []).find(g => g.photos.some(p => !cphSentOf(p.id))
    && cph.state.photos.filter(p => p.takenOn === g.day).length < CPH_PER_DAY)?.day;
  if (day) cphSendSheet(day);
  else showToast((photoCache || []).length ? 'Tes photos sont déjà envoyées' : 'Ajoute d\'abord une photo à ton coffre');
}
// Feuille d'une photo du coffre : déjà envoyée ? (date, et la retirer)
function cphVaultPhotoHtml(p) {
  const s = cphStudentListed() ? cphSentOf(p.id) : null;   // retirer reste possible quand l'envoi ne l'est plus
  if (!s) return '';
  return `<p class="pview__meta">Envoyée à ${cphCoachName()} le ${esc(fmtDate(s.sentAt || Date.now(), 'short'))}</p>
    <button class="btn btn--danger btn--full cph-gap" data-action="cph-remove" data-id="${esc(s.id)}">Retirer de chez ${cphCoachName()}</button>`;
}
function cphVaultFoot() {
  return account.user && coachRole().hasCoach && !cphAgeBlocked() && !cphDisabled() ? `Tes amis ne les voient pas. ${myCoachWord('Ton')} voit seulement celles que tu lui envoies.`
    : cphNobodyTxt();
}
// Personne ne voit rien : « ni à ton coach » seulement à qui en a un (sans coach, la phrase en supposait un)
function cphNobodyTxt() {
  return account.user && coachRole().hasCoach ? `Ni tes amis ni ${myCoachWord('ton')} ne les voient.` : 'Personne d\'autre ne les voit.';
}

async function cphSendSheet(day) {
  if (!vaultIsOpen() || cph.busy || !cphStudentShown()) return;
  const sentDay = cph.state?.photos.filter(p => p.takenOn === day).length || 0;
  const list = (photoCache || []).filter(p => localISO(p.date) === day);
  const free = CPH_PER_DAY - sentDay;
  if (!list.length || free <= 0) return;
  cphPicked = new Set();
  const unsent = list.filter(p => !cphSentOf(p.id));
  const single = unsent.length === 1;
  const item = p => {
    const done = !!cphSentOf(p.id);
    const pose = photoPoseLabel(p.pose);
    if (single && !done) {
      return `<div class="cphs__one"><img class="cphs__img pview__img" src="${photoUrl(p)}" alt="${pose}, ${esc(fmtDate(p.date))}" draggable="false"></div>`;
    }
    return `<button type="button" class="cphs__item" role="checkbox" aria-checked="false" data-action="cph-pick" data-id="${esc(p.id)}" ${done ? 'disabled' : ''}
      aria-label="${pose}, ${done ? 'déjà envoyée' : 'envoyer cette photo'}" ${done ? '' : `aria-describedby="cphs-ok-${esc(p.id)}"`}>
      <span class="cphs__thumb"><img class="cphs__img" src="${photoUrl(p)}" alt="" draggable="false"><span class="cphs__check" aria-hidden="true">${icon('checkmark', 14)}</span></span>
      <span class="cphs__body"><span class="cphs__pose">${pose}</span>
        <span class="cphs__sub">${done ? 'Déjà envoyée' : 'Touche pour la choisir'}</span>
        <span class="cphs__ok" id="cphs-ok-${esc(p.id)}">${myCoachWord('Ton')} la verra. Tu pourras la retirer.</span></span>
    </button>`;
  };
  // Où va la photo, en tête de la feuille (panel v4 t1 : « Chiffrées sur ton iPhone », en bas, faisait croire qu'elle
  // restait sur le téléphone, et sortait de l'écran en texte agrandi)
  const lead = single ? `<p class="cphs__lead">Chiffrée avant l'envoi : seul ${myCoachWord('ton')}, ${cphCoachName()}, pourra l'ouvrir. Tu pourras la retirer.</p>`
    : `<p class="cphs__lead">Chiffrées avant l'envoi : seul ${myCoachWord('ton')}, ${cphCoachName()}, pourra les ouvrir. Choisis les photos à envoyer${free < unsent.length ? ` (${free} au plus)` : ''}.</p>`;
  // Titre : ce qui est montré, pas le verbe du bouton (panel t5)
  await sheet({ title: 'Photos à envoyer', cancel: 'Annuler', confirm: '', body: `
    <p class="cphs__day">${esc(fmtDate(cphDayTs(day)))}</p>
    ${lead}
    <div class="cphs__list">${list.map(item).join('')}</div>
    <button class="btn btn--primary btn--full cphs__go" data-action="cph-send-go" data-day="${esc(day)}" ${single ? `data-one="${esc(unsent[0].id)}"` : 'disabled'}>${single ? 'Envoyer cette photo' : 'Envoyer'}</button>
    <p class="mpick__foot">Envoyée${single ? '' : 's'} sans la localisation ni aucune autre donnée de la photo. Si tu quittes ${myCoachWord('ton')} ou supprimes ton compte, toutes les photos envoyées lui sont retirées.</p>` });
  cphPicked = new Set();
}
function cphPickToggle(el) {
  const id = el.dataset.id, root = el.closest('.sheet');
  const free = CPH_PER_DAY - (cph.state?.photos.filter(p => p.takenOn === $('.cphs__go', root)?.dataset.day).length || 0);
  if (cphPicked.has(id)) cphPicked.delete(id);
  else if (cphPicked.size >= free) { showToast(`${plural(CPH_PER_DAY, 'photo', 'photos')} par jour au plus`, { error: true }); return; }
  else cphPicked.add(id);
  const on = cphPicked.has(id);
  el.setAttribute('aria-checked', String(on));
  el.classList.toggle('cphs__item--on', on);
  if (on) announce(`${myCoachWord('Ton')} la verra. Tu pourras la retirer.`);   // la phrase qui apparaît, dite aussi
  const go = $('.cphs__go', root);
  if (go) { go.disabled = !cphPicked.size; go.textContent = cphPicked.size ? `Envoyer ${plural(cphPicked.size, 'photo', 'photos')}` : 'Envoyer'; }
}
// Avant l'envoi : 18 ans ou plus (déclaré une fois), et clé du coach inchangée depuis le dernier envoi (sinon l'élève
// est prévenu et peut vérifier le code avec son coach). false : rien ne part.
async function cphSendChecks() {
  // Tranche d'âge d'Apple autre que « 18 ans ou plus » : rien ne part, et la déclaration n'est jamais proposée
  if (cphAgeBlocked()) { showToast(cphErrorText('not_adult'), { error: true }); return false; }
  if (cph.state && !cph.state.adult) {
    const ok = await dialog({ title: 'As-tu 18 ans ou plus ?', message: 'Les photos de bilan sont réservées aux 18 ans et plus.',
      actions: [{ label: 'Non', style: 'cancel' }, { label: 'J\'ai 18 ans ou plus', value: true, style: 'preferred' }] });
    if (!ok) return false;
    const r = await cphDeclareAdult();
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return false; }
  }
  if (cphKeyChanged()) {
    const shown = cph.state.key.public_key;   // la clé dont le code est montré : seule elle est acceptée
    const ok = await dialog({ title: `La clé de ${myCoachWord('ton')} a changé`, message: `${myCoachWord('Ton')} a peut-être changé d'iPhone. Avant d'envoyer, vérifiez ensemble que son app montre ce code : ${cph.code}.`,
      actions: [{ label: 'Annuler', style: 'cancel' }, { label: 'C\'est le même code', value: true, style: 'preferred' }] });
    if (!ok) return false;
    cphPinKey(shown);
  }
  return true;
}
async function cphSendGo(el) {
  const ids = el.dataset.one ? [el.dataset.one] : [...cphPicked];
  const photos = ids.map(id => (photoCache || []).find(p => p.id === id)).filter(Boolean);
  if (!photos.length || cph.busy) return;
  if (!(await cphSendChecks())) return;
  el.disabled = true;
  el.setAttribute('aria-busy', 'true');
  el.textContent = 'Envoi…';
  const r = await cphSend(photos);
  el.closest('.sheet-root')?._close?.(null);
  if (currentView() === 'photo-vault') pvPaint();
  if (r.ok) {
    haptic('success');
    // « Retirer » tout de suite (un seul verbe pour ce geste, panels de la vague 3), sans repasser par Mon coach › Photos de bilan (panel Apple du 08/11), comme « Annuler »
    // après une série : le geste vient d'être fait, pas de confirmation de plus
    const sentIds = photos.map(p => cphSentOf(p.id)?.id).filter(Boolean);
    showToast(r.sent > 1 ? `${plural(r.sent, 'photo envoyée', 'photos envoyées')} à ${coachName()}` : `Photo envoyée à ${coachName()}`,
      sentIds.length ? { action: 'Retirer', duration: 6000, onAction: () => cphUndoSend(sentIds) } : {});
    return;
  }
  const done = r.sent ? `${plural(r.sent, 'photo envoyée', 'photos envoyées')}, la suite n'est pas partie. ` : '';
  showToast(done + cphErrorText(r.kind), { error: true });
}
const CPH_ERRORS = {
  locked: 'Le coffre s\'est refermé. Les autres photos ne sont pas parties : rouvre-le pour les envoyer.',
  get not_ready() { return `${myCoachWord('Ton')} n'a pas encore activé la réception des photos.`; },
  get key_changed() { return `${myCoachWord('Ton')} a changé de clé : réessaie.`; },
  get too_many() { return `Limite de photos atteinte chez ${myCoachWord('ton')}. Retires-en pour en envoyer d'autres.`; },
  invalid_photo: 'Cette photo ne peut pas être envoyée.',
  not_uploaded: 'Envoi interrompu, rien n\'est resté sur le serveur. Réessaie.',
};
function cphErrorText(kind) { return CPH_ERRORS[kind] || coachErrorText(kind); }

// ── Élève : Mon coach › Photos de bilan ─────────────────────

// Cellule de Mon coach (groupe Bilan), et de « Partager avec mon coach »
function cphMineCellHtml() {
  const n = cphStudentListed() ? cph.state.photos.length : 0;
  // Envoi interdit par la tranche d'âge : la cellule ne reste que pour retirer ce qui serait déjà parti
  if (!cphStudentShown() && !n) return '';
  return `
        <div class="group-title">Bilan</div>
        <div class="group">
          <button class="cell cell--nav" data-action="cph-open-mine">
            ${icon('lock', 20)}
            <span class="cell__body"><span class="cell__title">Photos de bilan</span>
              <span class="cell__sub">${n ? plural(n, 'photo envoyée', 'photos envoyées') : cph.state.ready ? 'Envoie-les depuis ton coffre' : `${myCoachWord('Ton')} ne les reçoit pas encore`}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}
function renderCphMine() {
  const head = navBar({ title: 'Photos de bilan', large: false });
  const view = body => `<div class="view view--grouped coach-photos-mine-view">${head}<div class="scr">${body}</div></div>`;
  if (!account.user || !coachRole().hasCoach) return view(`<div class="empty-note">Rejoins d'abord ${coachWord('un')} : « Rejoindre ${coachWord('un')} », en haut de l'onglet Social.</div>`);
  const st = cph.state, name = cphCoachName();
  if (!st) return view(cph.error && !cph.missing ? coachOfflineNote(cph.error, 'Pas d\'Internet. Tes photos envoyées s\'afficheront avec du réseau.') : '<div class="empty-note">Chargement…</div>');
  // Le coffre se referme dès qu'on le quitte : pas de miniature ici. Toucher la ligne ouvre la photo d'origine dans le coffre
  // (Face ID), là où elle se retire aussi ; une photo envoyée d'un autre appareil ou supprimée du coffre n'a que sa
  // pose et son jour, numérotés quand deux se ressemblent (panel du 08/11 : deux « Face » indiscernables)
  const twins = {};
  st.photos.forEach(p => { const k = `${p.pose}|${p.takenOn}`; twins[k] = (twins[k] || 0) + 1; });
  const seen = {};
  const label = p => { const k = `${p.pose}|${p.takenOn}`; seen[k] = (seen[k] || 0) + 1; return twins[k] > 1 ? `${cphPoseDay(p)} (${seen[k]})` : cphPoseDay(p); };
  const rows = cphDays(st.photos).map(g => g.photos.map(p => { const name = label(p), vid = vaultAvailable() ? cphVaultIdOf(p.id) : null; return `
          <div class="cell cph-row">
            ${vid ? '<button class="cell__body cph-row__see"' + ` data-action="cph-see" data-id="${esc(vid)}" aria-label="${esc(`${name}, voir dans le coffre`)}">` : '<span class="cell__body">'}<span class="cell__title">${esc(name)}</span>
              <span class="cell__sub">${p.sentAt ? `Envoyée le ${esc(fmtDate(p.sentAt, 'short'))}` : 'Envoyée'}</span>${vid ? `
              <span class="cph-row__link">Voir dans le coffre</span></button>` : '</span>'}
            <button class="cph-remove" data-action="cph-remove" data-id="${esc(p.id)}" aria-label="Retirer la photo ${esc(name)}">Retirer</button>
          </div>`; }).join('')).join('');
  const send = cphDisabled() ? `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">L'envoi de photos de bilan est suspendu. Tu peux retirer celles déjà envoyées.</span></span></div></div>`
    : cphAgeBlocked() ? `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">Les photos de bilan sont réservées aux 18 ans et plus. Tu peux retirer celles déjà envoyées.</span></span></div></div>`
    : st.ready ? `
        <div class="group">
          <button class="cell cell--action" data-action="cph-send-from-vault">${icon('paperplane', 20)}<span>Envoyer depuis mon coffre</span></button>
        </div>`
    : `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${name} n'a pas encore activé la réception des photos. Tu pourras ensuite lui en envoyer depuis ton coffre.</span></span></div></div>`;
  return view(`
        ${coachTitle(`Avec ${name}`)}
        ${send}
        <div class="group-title">Envoyées</div>
        <div class="group">${rows || '<div class="cell"><span class="cell__sub">Aucune photo envoyée.</span></div>'}</div>
        <div class="group-foot">${name} voit seulement les photos envoyées, avec leur jour et leur pose. Une photo retirée reste dans ton coffre.</div>
        <div class="group-foot">Si tu quittes ${myCoachWord('ton')} ou supprimes ton compte, toutes les photos envoyées lui sont retirées. ${myCoachWord('Ton')} a pu voir une photo avant que tu la retires : envoie seulement ce que tu acceptes de montrer.</div>
        ${st.ready && cphStudentShown() ? cphVerifyHtml(cph.code) : ''}`);
}
SCREENS.set('coach-photos-mine', { render: () => renderCphMine(), enter: () => { cphRefresh(); } });

// « Retirer » du toast d'envoi : les photos qui viennent de partir sont effacées de chez le coach
async function cphUndoSend(ids) {
  let done = 0, fail = null;
  for (const id of ids) { const r = await cphRemove(id); if (r.ok) done++; else fail = fail || r.kind; }
  if (fail) showToast(coachErrorText(fail), { error: true });
  else showToast(done > 1 ? `${plural(done, 'photo retirée', 'photos retirées')} de chez ${myCoachWord('ton')}` : `Photo retirée de chez ${myCoachWord('ton')}`);
  if (['photo-vault', 'coach-photos-mine'].includes(currentView())) render();
}
async function cphRemoveFlow(id) {
  if (!(await confirmSheet('Retirer cette photo ?', `${coachName() || myCoachWord('Ton')} ne la verra plus. Elle reste dans ton coffre.`, 'Retirer'))) return;
  const r = await cphRemove(id);
  if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
  document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('[data-action="cph-remove"]')) el._close?.(null); });
  // Déjà confirmé, et la ligne disparaît de la liste : pas de toast par-dessus le texte qui rassure (code de la clé), dit à
  // VoiceOver seulement (panel t5)
  announce(`Photo retirée de chez ${myCoachWord('ton')}`);
  if (['photo-vault', 'coach-photos-mine'].includes(currentView())) render();
}

// ── Coach : fiche de l'élève ────────────────────────────────

// « Recevoir les photos de bilan » (une fois pour tous les élèves) : dans la fiche de chaque élève, et sous la liste
// de Coach › Élèves tant que ce n'est pas fait (panel du 08/11 : caché élève par élève, on ne le trouvait pas)
function cphSetupGroupHtml() {
  return `
        <div class="group-title">Photos de bilan</div>
        <div class="group">
          <button class="cell cell--action" data-action="cph-setup" ${cphCoach.busy ? 'disabled' : ''}><span>Recevoir les photos de bilan</span></button>
        </div>
        <div class="group-foot">Tes élèves pourront t'envoyer des photos, et dans leurs bilans une courte vidéo et un message vocal, chiffrés pour toi uniquement. Tu les ouvres avec Face ID. Une seule activation pour tous tes élèves.</div>`;
}
// Mes élèves : l'entrée tant que la réception n'est pas activée, puis son état, durable (panel v4 t1 : la ligne
// disparaissait, et seul un toast disait que c'était fait)
function cphTeamSetupHtml(students) {
  if (!students.length || !cphCoachShown()) return '';
  if (!cphCoach.key) return cphSetupGroupHtml();
  return `
        <div class="group-title">Photos de bilan</div>
        <div class="group">
          <div class="cell">${icon('lock', 20)}<span class="cell__body"><span class="cell__title">Réception des photos</span></span><span class="cell__value">Activée</span></div>${plinkCellHtml()}
        </div>
        <div class="group-foot">Chaque élève choisit les photos, vidéos et vocaux qu'il t'envoie. Tu les ouvres avec Face ID depuis sa fiche.</div>`;
}
function cphCoachGroupHtml(uid) {
  if (!cphCoachShown()) return '';
  if (!cphCoach.key) return cphSetupGroupHtml();
  const f = cphStudentOf(uid), n = f.photos.length;
  const last = n ? f.photos[0] : null;
  return `
        <div class="group-title">Photos de bilan</div>
        <div class="group">
          <button class="cell cell--nav" data-action="cph-open" data-uid="${esc(uid)}">
            ${icon('lock', 20)}
            <span class="cell__body"><span class="cell__title">${n ? plural(n, 'photo', 'photos') : 'Photos de bilan'}</span>
              <span class="cell__sub${cphCoach.mismatch ? ' cph-alert' : ''}">${cphCoach.mismatch ? CPH_MISMATCH_TITLE : last ? `Dernière du ${esc(fmtDate(cphDayTs(last.takenOn), 'short'))}` : f.loadedAt ? 'Aucune photo pour l\'instant' : 'Ouverture avec Face ID'}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}

// ── Coach : photos d'un élève ───────────────────────────────

const CPH_MISMATCH_TITLE = 'La clé enregistrée sur le serveur n\'est plus la tienne';
function cphPhotoUrl(p) { return cphUrls.get(p.id) || ''; }
function cphRevoke() { cphUrls.forEach(u => URL.revokeObjectURL(u)); cphUrls.clear(); }
function renderCphCoach(uid) {
  const p = coachStudent(uid);
  // « Verrouiller » dans la barre, comme le coffre de l'élève (experts Apple, vague 3-t4), en toutes lettres (une icône = un
  // sens, docs/ERGONOMIE.md). La barre reprend le grand titre tel quel (panel t5 : « Photos » seul faisait deux noms pour
  // un écran) ; sur 320 pt, il se termine par « … » plutôt que d'ôter « ‹ lea » (fitBackLabel)
  const right = cphView.phase === 'open' ? `<button class="navbar__text" data-action="cph-lock" aria-label="Verrouiller les photos">Verrouiller</button>` : '';
  const head = navBar({ title: '', right });
  const view = (body, cls = '') => `<div class="view view--grouped coach-photos-view ${cls}">${head}<div class="scr">${body}</div></div>`;
  if (!p) return view(`<div class="empty-note">${coach.state ? 'Cette personne ne fait plus partie de tes élèves.' : 'Chargement…'}</div>`);
  const who = esc(personName(p));
  if (!cphCoachShown() || !cphCoach.key) return view(`<div class="empty-note">${cphCoach.error && !cphCoach.missing ? esc(coachErrorText(cphCoach.error)) : 'Les photos de bilan ne sont pas disponibles ici.'}</div>`);
  const ph = cphView.phase;
  if (ph !== 'open') {
    const txt = {
      loading: 'Ouverture…',
      locked: cphView.msg || `Ouvre-les avec Face ID ou le code de ton ${phoneName()}.`,
      missing: `La clé de tes photos n'est pas encore sur ${thisPhone()}. Elle arrive par le trousseau iCloud, parfois avec du retard. Réessaie plus tard.`,
      nopasscode: `Les photos s'ouvrent avec Face ID ou le code de ton ${phoneName()}. Active un code dans Réglages › Face ID et code.`,
      mismatch: cphCoach.own
        ? 'Tes élèves reçoivent une autre clé que la tienne : leurs photos ne seraient plus visibles par toi uniquement. Touche Republier ma clé, puis compare avec eux le code de ta clé affiché ici. Les photos reçues avec l\'autre clé seront supprimées.'
        : `Le serveur donne à tes élèves une autre clé que la tienne, et la tienne n'est pas sur ${thisPhone()}. Crée une nouvelle clé, puis vérifiez le code ensemble.`,
    }[ph] || '';
    const myCode = ph === 'mismatch' && cphCoach.myCode ? `<p class="pv-sub">Code de ta clé : <span class="num cph-code">${esc(cphCoach.myCode)}</span></p>` : '';
    return view(`
        <div class="pv-center">
          <div class="pv-glyph pv-glyph--sm" aria-hidden="true">${icon('lock', 26)}</div>
          <h1 class="pv-title" id="cphTitle" tabindex="-1">${ph === 'missing' ? `Clé absente de ${thisPhone()}` : ph === 'mismatch' ? esc(CPH_MISMATCH_TITLE) : `Photos ${elide('de', who)}`}</h1>
          <p class="pv-sub" role="status">${esc(txt)}</p>
          ${myCode}
          ${ph === 'locked' ? `<button class="btn btn--primary pv-cta pv-open" data-action="cph-unlock">${icon('faceid', 20)}<span>Ouvrir</span></button>` : ''}
          ${ph === 'missing' || ph === 'nopasscode' ? '<button class="btn btn--primary pv-cta" data-action="cph-unlock">Réessayer</button>' : ''}
          ${ph === 'mismatch' && cphCoach.own ? '<button class="btn btn--primary pv-cta" data-action="cph-republish">Republier ma clé</button>' : ''}
          ${ph === 'missing' || ph === 'mismatch' ? '<button class="pv-link pv-link--danger" data-action="cph-rekey">Créer une nouvelle clé…</button>' : ''}
        </div>`, 'pv-locked');
  }
  const f = cphStudentOf(uid), list = f.photos.filter(x => cphUrls.has(x.id));
  const days = cphDays(list);
  const foot = `<div class="group-foot">Envoyées par ${who}, chiffrées pour toi uniquement. ${who} peut les retirer, et elles disparaissent si le suivi s'arrête. Sans son accord écrit, ne les enregistre pas et ne les partage pas.${cphCoach.session?.code ? ` Code de ta clé : <span class="num cph-code">${esc(cphCoach.session.code)}</span>. ${who} voit le même dans son app.` : ''}</div>`;
  if (!days.length) {
    const msg = f.loading || cphView.done < f.photos.length ? 'Ouverture des photos…' : f.photos.length ? 'Ces photos ne s\'ouvrent pas sur cet iPhone.' : `${who} ne t'a pas encore envoyé de photo.`;
    return view(`<h1 class="scr-title" id="cphTitle" tabindex="-1">Photos de bilan</h1><p class="scr-sub">${who}</p><div class="empty-note">${msg}</div>${foot}`);
  }
  const dayKeys = days.map(d => d.day);
  // Par défaut (tant que le coach n'a rien choisi) : la date la plus ancienne contre la plus récente, recalculées pendant
  // que les photos s'ouvrent une à une
  const sel = { a: dayKeys.includes(cphView.a) ? cphView.a : dayKeys[dayKeys.length - 1], b: dayKeys.includes(cphView.b) ? cphView.b : dayKeys[0] };
  const opts = sel => dayKeys.slice().reverse().map(d => `<option value="${d}" ${d === sel ? 'selected' : ''}>${esc(fmtDate(cphDayTs(d), 'short'))}</option>`).join('');
  const byDay = d => days.find(x => x.day === d)?.photos || [];
  const poses = PHOTO_POSE_KEYS.filter(k => byDay(sel.a).some(x => x.pose === k) || byDay(sel.b).some(x => x.pose === k));
  const cellImg = (d, k) => { const x = byDay(d).find(y => y.pose === k);
    return x ? `<button class="cph-shot" data-action="cph-view" data-id="${x.id}" aria-label="${photoPoseLabel(k)}, ${esc(fmtDate(cphDayTs(d)))}"><img src="${cphPhotoUrl(x)}" alt="" draggable="false"></button>`
      : '<span class="cph-shot cph-shot--none">Pas de photo</span>'; };
  const compare = days.length > 1 ? `
        <div class="group-title">Comparer</div>
        <div class="group group--pad">
          <div class="pcmp__cols">${[['a', 'Avant'], ['b', 'Après']].map(([s, l]) => `
            <label class="pcmp__col"><span class="pcmp__lbl">${l}</span><span class="pcmp__pick"><select class="pcmp__sel cph-sel" data-side="${s}" id="cph-${s}">${opts(sel[s])}</select>${icon('chevron.up.chevron.down', 14)}</span></label>`).join('')}
          </div>
          ${poses.map(k => `
          <div class="cph-pair"><span class="cph-pair__pose">${photoPoseLabel(k)}</span>
            <div class="cph-pair__row">${cellImg(sel.a, k)}${cellImg(sel.b, k)}</div></div>`).join('')}
          <div class="pcmp__gap">${(() => { const g = Math.abs(daysAgo(cphDayTs(sel.a), cphDayTs(sel.b))); return g ? `${plural(g, 'jour', 'jours')} d'écart` : 'Même jour'; })()}</div>
        </div>` : '';
  const grid = days.map(d => `
            <div class="pgal__day"><span class="pgal__date">${esc(fmtDate(cphDayTs(d.day)))}</span>
              <div class="pgal__row">${d.photos.map(x => `
                <button class="pgal__item cph-item" data-action="cph-view" data-id="${x.id}" aria-label="${photoPoseLabel(x.pose)}, ${esc(fmtDate(cphDayTs(d.day)))}">
                  <img src="${cphPhotoUrl(x)}" alt="" draggable="false"><span class="pgal__pose">${photoPoseLabel(x.pose)}</span></button>`).join('')}</div>
            </div>`).join('');
  const broken = cphView.broken ? `<p class="pv-summary">${plural(cphView.broken, 'photo ne s\'ouvre pas', 'photos ne s\'ouvrent pas')} sur cet iPhone.</p>` : '';
  return view(`
        <h1 class="scr-title" id="cphTitle" tabindex="-1">Photos de bilan</h1>
        <p class="scr-sub">${who} · ${plural(list.length, 'photo', 'photos')} · verrouillées après 1 min sans action</p>
        ${broken}
        ${compare}
        <div class="group-title">Par date</div>
        <div class="group"><div class="cell"><div class="pgal">${grid}</div></div></div>
        ${foot}`);
}

function cphPaint() {
  if (currentView() !== 'coach-photos') return;
  render();
}
// Entrée : liste relue, Face ID demandé d'emblée
async function cphCoachEnter() {
  const uid = routeParams(currentRoute())[0];
  cphView = { uid, phase: cphIsOpen() ? 'open' : 'loading', msg: '', a: null, b: null, done: 0, broken: 0 };
  if (cphCoach.key === undefined) await cphCoachRefresh();
  if (!cphCoach.key) { cphPaint(); return; }
  await cphCoachLoad(uid);
  if (cphIsOpen()) { cphLoadImages(uid); return; }
  cphView.phase = 'locked';
  // Clé du serveur autre que celle retenue ici : dit avant Face ID (qui la vérifie : levé si elle est bien la mienne)
  if (cphCoach.mismatch) cphView.msg = `La clé du serveur diffère de celle de ${thisPhone()}. Face ID vérifie si elle est bien la tienne.`;
  cphPaint();
  cphUnlockFlow();
}
async function cphUnlockFlow() {
  const uid = cphView.uid;
  if (cphCoach.busy || !uid) return;
  cphCoach.busy = true;
  let r;
  try { r = await cphCoachUnlock(); } catch { r = { ok: false, failed: true }; }
  cphCoach.busy = false;
  if (currentView() !== 'coach-photos' || cphView.uid !== uid) return;
  if (r.stale) { cphView.phase = 'locked'; cphPaint(); return; }
  if (!r.ok) {
    cphView.phase = r.mismatch ? 'mismatch' : r.missing ? 'missing' : r.nopasscode ? 'nopasscode' : 'locked';
    cphView.msg = r.canceled ? '' : r.mismatch || r.missing || r.nopasscode ? '' : 'Ouverture impossible. Réessaie.';
    cphPaint();
    return;
  }
  haptic('success');
  cphLoadImages(uid);
}
// Photos déchiffrées une à une (60 au plus) ; l'écran se redessine au fil de l'eau
async function cphLoadImages(uid) {
  const session = cphCoach.session;
  if (!session) return;
  cphView.phase = 'open';
  Native.vault.shield(true);
  cphPaint();
  const f = cphStudentOf(uid);
  cphView.done = 0; cphView.broken = 0;
  for (const p of f.photos) {
    if (cphCoach.session !== session || cphView.uid !== uid) return;
    if (!cphUrls.has(p.id)) {
      const blob = await cphCoachFetch(uid, p);
      if (cphCoach.session !== session) return;
      if (blob) cphUrls.set(p.id, URL.createObjectURL(blob)); else cphView.broken++;
    }
    cphView.done++;
    cphPaint();
  }
}
function cphCoachLeave() {
  cphLock('leave');
  cphView = { uid: null, phase: 'loading', msg: '', a: null, b: null, done: 0, broken: 0 };
}
SCREENS.set('coach-photos', { render: uid => renderCphCoach(uid), enter: () => { cphCoachEnter(); }, leave: () => cphCoachLeave() });

// Photo en grand : une feuille, sans bouton d'enregistrement
async function cphViewSheet(id) {
  const p = cphStudentOf(cphView.uid).photos.find(x => x.id === id);
  if (!p || !cphUrls.has(id)) return;
  await sheet({ title: cphPoseDay(p), cancel: 'Fermer', confirm: '', body: `
    <div class="cph-big"><img class="cphs__img pview__img" src="${cphPhotoUrl(p)}" alt="${esc(cphPoseDay(p))}" draggable="false"></div>
    <button class="btn btn--danger btn--full" data-action="cph-hide" data-id="${esc(p.id)}">Ne plus voir cette photo</button>
    <p class="mpick__foot">Elle est supprimée. Photo inappropriée ? Ouvre vos messages, touche ⋯ puis Signaler.</p>` });
}

// Fermeture (écran quitté, arrière-plan, inactivité, compte) : images libérées, feuilles retirées
onCphLock(reason => {
  Native.vault.shield(vaultIsOpen());   // le coffre de l'élève, s'il est ouvert, garde son flou
  document.body.classList.remove('cph-shield');
  document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('.cph-big')) { el._close?.('locked'); el.remove(); } });
  cphRevoke();
  if (reason === 'leave' || currentView() !== 'coach-photos') return;
  cphView = { ...cphView, phase: 'locked', msg: reason === 'idle' ? 'Verrouillées après 1 min sans action.' : '' };
  cphPaint();
});
// Coffre de l'élève refermé : la feuille d'envoi (qui montre ses photos) se ferme avec lui
onVaultLock(() => { document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('.cphs__list, .cphs__one')) { el._close?.('locked'); el.remove(); } }); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') cphLock('background'); });
window.addEventListener('pagehide', () => cphLock('background'));
Native.onActiveChange(active => { document.body.classList.toggle('cph-shield', !active && cphIsOpen()); });
['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => cphTouch(), { passive: true, capture: true }));
window.addEventListener('scroll', () => cphTouch(), { passive: true });
// Appui long sur une photo du coach : aucun menu (pas d'« Enregistrer l'image »)
document.addEventListener('contextmenu', e => { if (e.target.closest?.('.coach-photos-view, .cph-big')) e.preventDefault(); });
document.addEventListener('change', e => {
  if (!e.target.classList?.contains('cph-sel')) return;
  cphView[e.target.dataset.side] = e.target.value;
  cphPaint();
  announce(document.querySelector('.pcmp__gap')?.textContent || '');   // l'écart dit après le choix d'une date
});
// Coach : l'état relu (clé, liste) redessine la fiche et l'écran des photos ; élève : Mon coach et le coffre
onCoachChange(() => {
  const v = currentView();
  if (v === 'coach-photos-mine' && !document.activeElement?.matches?.('input, textarea, select')) render();
});

// ── Actions ─────────────────────────────────────────────────

registerActions({
  'cph-send-day': (e, el) => cphSendSheet(el.dataset.day),
  'cph-send-from-vault': () => pvSendToCoach(),
  'cph-pick': (e, el) => cphPickToggle(el),
  'cph-send-go': (e, el) => cphSendGo(el),
  'cph-remove': (e, el) => cphRemoveFlow(el.dataset.id),
  'cph-see': (e, el) => pvShowPhoto(el.dataset.id),
  'cph-verify': () => { cphVerifyOpen = !cphVerifyOpen; render(); },
  'cph-open-mine': () => navigate('coach-photos-mine'),
  'cph-open': (e, el) => navigate(makeRoute('coach-photos', el.dataset.uid)),
  'cph-unlock': () => { if (cphView.phase !== 'open') { cphView.phase = 'locked'; cphUnlockFlow(); } },
  'cph-lock': () => { cphLock('manual'); },
  'cph-view': (e, el) => cphViewSheet(el.dataset.id),
  'cph-hide': async (e, el) => {
    const id = el.dataset.id, uid = cphView.uid;
    if (!(await confirmSheet('Ne plus voir cette photo ?', `Elle sera supprimée de ton ${phoneName()} et du serveur. Ton élève pourra te la renvoyer.`, 'Supprimer'))) return;
    const r = await cphCoachHide(uid, id);
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
    document.querySelectorAll('.sheet-root').forEach(x => { if (x.querySelector('.cph-big')) x._close?.(null); });
    if (cphUrls.has(id)) { URL.revokeObjectURL(cphUrls.get(id)); cphUrls.delete(id); }
    showToast('Photo supprimée');
    cphPaint();
  },
  'cph-setup': async () => {
    const r = await cphCoachSetup();
    if (r.ok) { haptic('success'); announce('Réception des photos activée'); render(); return; }   // l'état reste écrit dans la liste
    if (!r.canceled) showToast(r.nopasscode ? `Active d'abord le code de verrouillage de ton ${phoneName()}` : coachErrorText(r.kind), { error: true });
    render();
  },
  'cph-republish': async () => {
    const ok = await dialog({ title: 'Republier ta clé ?', message: 'Ta clé remplace celle du serveur. Les photos reçues avec l\'autre clé seront supprimées. Tes élèves pourront les renvoyer. Vérifiez ensuite le code ensemble.',
      actions: [{ label: 'Annuler', style: 'cancel' }, { label: 'Republier', value: true, style: 'preferred' }] });
    if (!ok) return;
    const r = await cphCoachRepublish();
    if (!r.ok) {
      if (r.mismatch) showToast('Le serveur donne encore une autre clé. Réessaie.', { error: true });
      else if (r.missing) showToast(`Ta clé n'est pas sur ${thisPhone()} : crée une nouvelle clé.`, { error: true });
      else if (!r.canceled) showToast(r.nopasscode ? `Active d'abord le code de verrouillage de ton ${phoneName()}` : coachErrorText(r.kind), { error: true });
      cphPaint();
      return;
    }
    haptic('success');
    showToast('Clé republiée');
    if (cphView.uid) { await cphCoachLoad(cphView.uid); cphLoadImages(cphView.uid); }
  },
  'cph-rekey': async () => {
    const ok = await dialog({ title: 'Créer une nouvelle clé ?', message: 'Les photos déjà reçues de tous tes élèves seront supprimées, car elles s\'ouvrent seulement avec l\'ancienne clé. Tes élèves pourront les renvoyer. Si l\'ancienne clé arrive ensuite par le trousseau iCloud, elle ne servira plus.',
      actions: [{ label: 'Annuler', style: 'cancel' }, { label: 'Créer', value: true, style: 'destructive' }] });
    if (!ok) return;
    const r = await cphCoachSetup({ replace: true });
    if (!r.ok) { if (!r.canceled) showToast(coachErrorText(r.kind), { error: true }); return; }
    showToast('Nouvelle clé créée');
    plinkDevicesRefresh();   // les ordinateurs reliés sont retirés avec l'ancienne clé
    if (cphView.uid) { await cphCoachLoad(cphView.uid); cphLoadImages(cphView.uid); }
  },
});
