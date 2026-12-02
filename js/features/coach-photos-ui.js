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
            <span class="cell__body"><span class="cell__title">${t('photos.verifyTitle', { coach: myCoachWord('ton') })}</span></span>
            ${icon(cphVerifyOpen ? 'chevron.up' : 'chevron.down', 16)}
          </button>${cphVerifyOpen ? `
          <div class="cell"><span class="cell__body"><span class="cell__sub">${t('photos.verifyText', { coach: myCoachWord('ton'), code: `<span class="num cph-code">${esc(code)}</span>` })}</span></span></div>` : ''}
        </div>`;
}

// ── Élève : coffre ──────────────────────────────────────────

// Bouton d'un jour du coffre ouvert (coach prêt à recevoir, place libre ce jour-là)
function cphDaySendHtml(g) {
  if (!cphStudentShown() || !cph.state.ready) return '';
  const day = g.day, sentDay = cph.state.photos.filter(p => p.takenOn === day).length;
  const unsent = g.photos.filter(p => !cphSentOf(p.id));
  if (!unsent.length || sentDay >= CPH_PER_DAY) return '';
  return `<button class="cph-daybtn" data-action="cph-send-day" data-day="${esc(day)}">${icon('paperplane', 16)}<span>${t('photos.sendTo', { coach: myCoachWord('mon') })}</span></button>`;
}
// « Envoyer depuis mon coffre » (Mon coach › Photos de bilan) : une fois le coffre ouvert, la feuille d'envoi du jour le plus
// récent qui a encore une photo à envoyer (panel Apple du 08/11 : le bouton ouvrait le coffre et un paragraphe expliquait
// la suite). Aucun jour à envoyer : le coffre reste ouvert, avec un mot.
function cphSendLatestDay() {
  if (!cphStudentShown() || !cph.state?.ready) return;
  const day = photoDayGroups(photoCache || []).find(g => g.photos.some(p => !cphSentOf(p.id))
    && cph.state.photos.filter(p => p.takenOn === g.day).length < CPH_PER_DAY)?.day;
  if (day) cphSendSheet(day);
  else showToast((photoCache || []).length ? t('photos.allSent') : t('photos.addFirst'));
}
// Feuille d'une photo du coffre : déjà envoyée ? (date, et la retirer)
function cphVaultPhotoHtml(p) {
  const s = cphStudentListed() ? cphSentOf(p.id) : null;   // retirer reste possible quand l'envoi ne l'est plus
  if (!s) return '';
  return `<p class="pview__meta">${t('photos.sentToOn', { name: cphCoachName(), date: esc(fmtDate(s.sentAt || Date.now(), 'short')) })}</p>
    <button class="btn btn--danger btn--full cph-gap" data-action="cph-remove" data-id="${esc(s.id)}">${t('photos.removeFrom', { name: cphCoachName() })}</button>`;
}
function cphVaultFoot() {
  return account.user && coachRole().hasCoach && !cphAgeBlocked() && !cphDisabled() ? t('photos.vaultFootCoach', { Coach: myCoachWord('Ton') })
    : cphNobodyTxt();
}
// Personne ne voit rien : « ni à ton coach » seulement à qui en a un (sans coach, la phrase en supposait un)
function cphNobodyTxt() {
  return account.user && coachRole().hasCoach ? t('photos.nobodyCoach', { coach: myCoachWord('ton') }) : t('photos.nobody');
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
      aria-label="${t(done ? 'photos.pickAriaDone' : 'photos.pickAriaSend', { pose })}" ${done ? '' : `aria-describedby="cphs-ok-${esc(p.id)}"`}>
      <span class="cphs__thumb"><img class="cphs__img" src="${photoUrl(p)}" alt="" draggable="false"><span class="cphs__check" aria-hidden="true">${icon('checkmark', 14)}</span></span>
      <span class="cphs__body"><span class="cphs__pose">${pose}</span>
        <span class="cphs__sub">${done ? t('photos.alreadySent') : t('photos.tapToPick')}</span>
        <span class="cphs__ok" id="cphs-ok-${esc(p.id)}">${t('photos.willSee', { Coach: myCoachWord('Ton') })}</span></span>
    </button>`;
  };
  // Où va la photo, en tête de la feuille (panel v4 t1 : « Chiffrées sur ton iPhone », en bas, faisait croire qu'elle
  // restait sur le téléphone, et sortait de l'écran en texte agrandi)
  const lead = single ? `<p class="cphs__lead">${t('photos.leadOne', { coach: myCoachWord('ton'), name: cphCoachName() })}</p>`
    : `<p class="cphs__lead">${t('photos.leadMany', { coach: myCoachWord('ton'), name: cphCoachName(), max: free < unsent.length ? t('photos.leadMax', { n: free }) : '' })}</p>`;
  // Titre : ce qui est montré, pas le verbe du bouton (panel t5)
  await sheet({ title: t('photos.sheetTitle'), cancel: t('common.cancel'), confirm: '', body: `
    <p class="cphs__day">${esc(fmtDate(cphDayTs(day)))}</p>
    ${lead}
    <div class="cphs__list">${list.map(item).join('')}</div>
    <button class="btn btn--primary btn--full cphs__go" data-action="cph-send-go" data-day="${esc(day)}" ${single ? `data-one="${esc(unsent[0].id)}"` : 'disabled'}>${single ? t('photos.sendOne') : t('photos.send')}</button>
    <p class="mpick__foot">${t('photos.sheetFoot', { n: single ? 1 : 2, coach: myCoachWord('ton') })}</p>` });
  cphPicked = new Set();
}
function cphPickToggle(el) {
  const id = el.dataset.id, root = el.closest('.sheet');
  const free = CPH_PER_DAY - (cph.state?.photos.filter(p => p.takenOn === $('.cphs__go', root)?.dataset.day).length || 0);
  if (cphPicked.has(id)) cphPicked.delete(id);
  else if (cphPicked.size >= free) { showToast(t('photos.perDayMax', { n: CPH_PER_DAY }), { error: true }); return; }
  else cphPicked.add(id);
  const on = cphPicked.has(id);
  el.setAttribute('aria-checked', String(on));
  el.classList.toggle('cphs__item--on', on);
  if (on) announce(t('photos.willSee', { Coach: myCoachWord('Ton') }));   // la phrase qui apparaît, dite aussi
  const go = $('.cphs__go', root);
  if (go) { go.disabled = !cphPicked.size; go.textContent = cphPicked.size ? t('photos.sendN', { n: cphPicked.size }) : t('photos.send'); }
}
// Avant l'envoi : 18 ans ou plus (déclaré une fois), et clé du coach inchangée depuis le dernier envoi (sinon l'élève
// est prévenu et peut vérifier le code avec son coach). false : rien ne part.
async function cphSendChecks() {
  // Tranche d'âge d'Apple autre que « 18 ans ou plus » : rien ne part, et la déclaration n'est jamais proposée
  if (cphAgeBlocked()) { showToast(cphErrorText('not_adult'), { error: true }); return false; }
  if (cph.state && !cph.state.adult) {
    const ok = await dialog({ title: t('photos.adultTitle'), message: t('photos.adultMsg'),
      actions: [{ label: t('common.no'), style: 'cancel' }, { label: t('photos.adultYes'), value: true, style: 'preferred' }] });
    if (!ok) return false;
    const r = await cphDeclareAdult();
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return false; }
  }
  if (cphKeyChanged()) {
    const shown = cph.state.key.public_key;   // la clé dont le code est montré : seule elle est acceptée
    const ok = await dialog({ title: t('photos.keyChangedTitle', { coach: myCoachWord('ton') }), message: t('photos.keyChangedMsg', { Coach: myCoachWord('Ton'), code: cph.code }),
      actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('photos.sameCode'), value: true, style: 'preferred' }] });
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
  el.textContent = t('photos.sending');
  const r = await cphSend(photos);
  el.closest('.sheet-root')?._close?.(null);
  if (currentView() === 'photo-vault') pvPaint();
  if (r.ok) {
    haptic('success');
    // « Retirer » tout de suite (un seul verbe pour ce geste, panels de la vague 3), sans repasser par Mon coach › Photos de bilan (panel Apple du 08/11), comme « Annuler »
    // après une série : le geste vient d'être fait, pas de confirmation de plus
    const sentIds = photos.map(p => cphSentOf(p.id)?.id).filter(Boolean);
    showToast(r.sent > 1 ? t('photos.toastSentN', { n: r.sent, name: coachName() }) : t('photos.toastSentOne', { name: coachName() }),
      sentIds.length ? { action: t('photos.remove'), duration: 6000, onAction: () => cphUndoSend(sentIds) } : {});
    return;
  }
  const done = r.sent ? t('photos.partialSent', { n: r.sent }) : '';
  showToast(done + cphErrorText(r.kind), { error: true });
}
const CPH_ERRORS = {
  get locked() { return t('photos.errLocked'); },
  get not_ready() { return t('photos.errNotReady', { Coach: myCoachWord('Ton') }); },
  get key_changed() { return t('photos.errKeyChanged', { Coach: myCoachWord('Ton') }); },
  get too_many() { return t('photos.errTooMany', { coach: myCoachWord('ton') }); },
  get invalid_photo() { return t('photos.errInvalidPhoto'); },
  get not_uploaded() { return t('photos.errNotUploaded'); },
};
function cphErrorText(kind) { return CPH_ERRORS[kind] || coachErrorText(kind); }

// ── Élève : Mon coach › Photos de bilan ─────────────────────

// Cellule de Mon coach (groupe Bilan), et de « Partager avec mon coach »
function cphMineCellHtml() {
  const n = cphStudentListed() ? cph.state.photos.length : 0;
  // Envoi interdit par la tranche d'âge : la cellule ne reste que pour retirer ce qui serait déjà parti
  if (!cphStudentShown() && !n) return '';
  return `
        <div class="group-title">${t('photos.groupCheckin')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="cph-open-mine">
            ${icon('lock', 20)}
            <span class="cell__body"><span class="cell__title">${t('photos.title')}</span>
              <span class="cell__sub">${n ? t('photos.sentCount', { n }) : cph.state.ready ? t('photos.sendFromVaultSub') : t('photos.notReceivingYet', { Coach: myCoachWord('Ton') })}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}
function renderCphMine() {
  const head = navBar({ title: t('photos.title'), large: false });
  const view = body => `<div class="view view--grouped coach-photos-mine-view">${head}<div class="scr">${body}</div></div>`;
  if (!account.user || !coachRole().hasCoach) return view(`<div class="empty-note">${t('photos.joinFirst', { coach: coachWord('un') })}</div>`);
  const st = cph.state, name = cphCoachName();
  if (!st) return view(cph.error && !cph.missing ? coachOfflineNote(cph.error, t('photos.mineOffline')) : `<div class="empty-note">${t('photos.loading')}</div>`);
  // Le coffre se referme dès qu'on le quitte : pas de miniature ici. Toucher la ligne ouvre la photo d'origine dans le coffre
  // (Face ID), là où elle se retire aussi ; une photo envoyée d'un autre appareil ou supprimée du coffre n'a que sa
  // pose et son jour, numérotés quand deux se ressemblent (panel du 08/11 : deux « Face » indiscernables)
  const twins = {};
  st.photos.forEach(p => { const k = `${p.pose}|${p.takenOn}`; twins[k] = (twins[k] || 0) + 1; });
  const seen = {};
  const label = p => { const k = `${p.pose}|${p.takenOn}`; seen[k] = (seen[k] || 0) + 1; return twins[k] > 1 ? `${cphPoseDay(p)} (${seen[k]})` : cphPoseDay(p); };
  const rows = cphDays(st.photos).map(g => g.photos.map(p => { const name = label(p), vid = vaultAvailable() ? cphVaultIdOf(p.id) : null; return `
          <div class="cell cph-row">
            ${vid ? '<button class="cell__body cph-row__see"' + ` data-action="cph-see" data-id="${esc(vid)}" aria-label="${esc(t('photos.seeInVaultAria', { name }))}">` : '<span class="cell__body">'}<span class="cell__title">${esc(name)}</span>
              <span class="cell__sub">${p.sentAt ? t('photos.sentOn', { date: esc(fmtDate(p.sentAt, 'short')) }) : t('photos.sent')}</span>${vid ? `
              <span class="cph-row__link">${t('photos.seeInVault')}</span></button>` : '</span>'}
            <button class="cph-remove" data-action="cph-remove" data-id="${esc(p.id)}" aria-label="${t('photos.removeAria', { name: esc(name) })}">${t('photos.remove')}</button>
          </div>`; }).join('')).join('');
  const send = cphDisabled() ? `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${t('photos.mineDisabled')}</span></span></div></div>`
    : cphAgeBlocked() ? `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${t('photos.mineAge')}</span></span></div></div>`
    : st.ready ? `
        <div class="group">
          <button class="cell cell--action" data-action="cph-send-from-vault">${icon('paperplane', 20)}<span>${t('photos.sendFromVault')}</span></button>
        </div>`
    : `<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${t('photos.mineNotReady', { name })}</span></span></div></div>`;
  return view(`
        ${coachTitle(t('photos.withName', { name }))}
        ${send}
        <div class="group-title">${t('photos.sentGroup')}</div>
        <div class="group">${rows || `<div class="cell"><span class="cell__sub">${t('photos.noneSent')}</span></div>`}</div>
        <div class="group-foot">${t('photos.mineFoot1', { name })}</div>
        <div class="group-foot">${t('photos.mineFoot2', { coach: myCoachWord('ton'), Coach: myCoachWord('Ton') })}</div>
        ${st.ready && cphStudentShown() ? cphVerifyHtml(cph.code) : ''}`);
}
SCREENS.set('coach-photos-mine', { render: () => renderCphMine(), enter: () => { cphRefresh(); } });

// « Retirer » du toast d'envoi : les photos qui viennent de partir sont effacées de chez le coach
async function cphUndoSend(ids) {
  let done = 0, fail = null;
  for (const id of ids) { const r = await cphRemove(id); if (r.ok) done++; else fail = fail || r.kind; }
  if (fail) showToast(coachErrorText(fail), { error: true });
  else showToast(done > 1 ? t('photos.removedN', { n: done, coach: myCoachWord('ton') }) : t('photos.removedOne', { coach: myCoachWord('ton') }));
  if (['photo-vault', 'coach-photos-mine'].includes(currentView())) render();
}
async function cphRemoveFlow(id) {
  if (!(await confirmSheet(t('photos.removeTitle'), t('photos.removeMsg', { who: coachName() || myCoachWord('Ton') }), t('photos.remove')))) return;
  const r = await cphRemove(id);
  if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
  document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('[data-action="cph-remove"]')) el._close?.(null); });
  // Déjà confirmé, et la ligne disparaît de la liste : pas de toast par-dessus le texte qui rassure (code de la clé), dit à
  // VoiceOver seulement (panel t5)
  announce(t('photos.removedOne', { coach: myCoachWord('ton') }));
  if (['photo-vault', 'coach-photos-mine'].includes(currentView())) render();
}

// ── Coach : fiche de l'élève ────────────────────────────────

// « Recevoir les photos de bilan » (une fois pour tous les élèves) : dans la fiche de chaque élève, et sous la liste
// de Coach › Élèves tant que ce n'est pas fait (panel du 08/11 : caché élève par élève, on ne le trouvait pas)
function cphSetupGroupHtml() {
  return `
        <div class="group-title">${t('photos.title')}</div>
        <div class="group">
          <button class="cell cell--action" data-action="cph-setup" ${cphCoach.busy ? 'disabled' : ''}><span>${t('photos.setup')}</span></button>
        </div>
        <div class="group-foot">${t('photos.setupFoot')}</div>`;
}
// Mes élèves : l'entrée tant que la réception n'est pas activée, puis son état, durable (panel v4 t1 : la ligne
// disparaissait, et seul un toast disait que c'était fait)
function cphTeamSetupHtml(students) {
  if (!students.length || !cphCoachShown()) return '';
  if (!cphCoach.key) return cphSetupGroupHtml();
  return `
        <div class="group-title">${t('photos.title')}</div>
        <div class="group">
          <div class="cell">${icon('lock', 20)}<span class="cell__body"><span class="cell__title">${t('photos.receiving')}</span></span><span class="cell__value">${t('photos.receivingOn')}</span></div>${plinkCellHtml()}
        </div>
        <div class="group-foot">${t('photos.teamFoot')}</div>`;
}
function cphCoachGroupHtml(uid) {
  if (!cphCoachShown()) return '';
  if (!cphCoach.key) return cphSetupGroupHtml();
  const f = cphStudentOf(uid), n = f.photos.length;
  const last = n ? f.photos[0] : null;
  return `
        <div class="group-title">${t('photos.title')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="cph-open" data-uid="${esc(uid)}">
            ${icon('lock', 20)}
            <span class="cell__body"><span class="cell__title">${n ? t('photos.count', { n }) : t('photos.title')}</span>
              <span class="cell__sub${cphCoach.mismatch ? ' cph-alert' : ''}">${cphCoach.mismatch ? cphMismatchTitle() : last ? t('photos.latestFrom', { date: esc(fmtDate(cphDayTs(last.takenOn), 'short')) }) : f.loadedAt ? t('photos.noneYet') : t('photos.opensWithFaceId')}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}

// ── Coach : photos d'un élève ───────────────────────────────

const cphMismatchTitle = () => t('photos.mismatchTitle');
function cphPhotoUrl(p) { return cphUrls.get(p.id) || ''; }
function cphRevoke() { cphUrls.forEach(u => URL.revokeObjectURL(u)); cphUrls.clear(); }
function renderCphCoach(uid) {
  const p = coachStudent(uid);
  // « Verrouiller » dans la barre, comme le coffre de l'élève (experts Apple, vague 3-t4), en toutes lettres (une icône = un
  // sens, docs/ERGONOMIE.md). La barre reprend le grand titre tel quel (panel t5 : « Photos » seul faisait deux noms pour
  // un écran) ; sur 320 pt, il se termine par « … » plutôt que d'ôter « ‹ lea » (fitBackLabel)
  const right = cphView.phase === 'open' ? `<button class="navbar__text" data-action="cph-lock" aria-label="${t('photos.lockAria')}">${t('photos.lock')}</button>` : '';
  const head = navBar({ title: '', right });
  const view = (body, cls = '') => `<div class="view view--grouped coach-photos-view ${cls}">${head}<div class="scr">${body}</div></div>`;
  if (!p) return view(`<div class="empty-note">${coach.state ? t('photos.notClient') : t('photos.loading')}</div>`);
  const who = esc(personName(p));
  if (!cphCoachShown() || !cphCoach.key) return view(`<div class="empty-note">${cphCoach.error && !cphCoach.missing ? esc(coachErrorText(cphCoach.error)) : t('photos.unavailableHere')}</div>`);
  const ph = cphView.phase;
  if (ph !== 'open') {
    const txt = {
      loading: t('photos.opening'),
      locked: cphView.msg || t('photos.lockedTxt', { phone: phoneName() }),
      missing: t('photos.missingTxt', { thisPhone: thisPhone() }),
      nopasscode: t('photos.nopasscodeTxt', { phone: phoneName() }),
      mismatch: cphCoach.own ? t('photos.mismatchOwnTxt') : t('photos.mismatchOtherTxt', { thisPhone: thisPhone() }),
    }[ph] || '';
    const myCode = ph === 'mismatch' && cphCoach.myCode ? `<p class="pv-sub">${t('photos.myKeyCode', { code: `<span class="num cph-code">${esc(cphCoach.myCode)}</span>` })}</p>` : '';
    return view(`
        <div class="pv-center">
          <div class="pv-glyph pv-glyph--sm" aria-hidden="true">${icon('lock', 26)}</div>
          <h1 class="pv-title" id="cphTitle" tabindex="-1">${ph === 'missing' ? t('photos.keyMissingTitle', { thisPhone: thisPhone() }) : ph === 'mismatch' ? esc(cphMismatchTitle()) : t('photos.ofWho', { who })}</h1>
          <p class="pv-sub" role="status">${esc(txt)}</p>
          ${myCode}
          ${ph === 'locked' ? `<button class="btn btn--primary pv-cta pv-open" data-action="cph-unlock">${icon('faceid', 20)}<span>${t('photos.open')}</span></button>` : ''}
          ${ph === 'missing' || ph === 'nopasscode' ? `<button class="btn btn--primary pv-cta" data-action="cph-unlock">${t('common.retry')}</button>` : ''}
          ${ph === 'mismatch' && cphCoach.own ? `<button class="btn btn--primary pv-cta" data-action="cph-republish">${t('photos.republishMine')}</button>` : ''}
          ${ph === 'missing' || ph === 'mismatch' ? `<button class="pv-link pv-link--danger" data-action="cph-rekey">${t('photos.rekeyLink')}</button>` : ''}
        </div>`, 'pv-locked');
  }
  const f = cphStudentOf(uid), list = f.photos.filter(x => cphUrls.has(x.id));
  const days = cphDays(list);
  const foot = `<div class="group-foot">${t('photos.coachFoot', { who })}${cphCoach.session?.code ? t('photos.coachFootCode', { who, code: `<span class="num cph-code">${esc(cphCoach.session.code)}</span>` }) : ''}</div>`;
  if (!days.length) {
    const msg = f.loading || cphView.done < f.photos.length ? t('photos.openingPhotos') : f.photos.length ? t('photos.cantOpenHere') : t('photos.noneFromWho', { who });
    return view(`<h1 class="scr-title" id="cphTitle" tabindex="-1">${t('photos.title')}</h1><p class="scr-sub">${who}</p><div class="empty-note">${msg}</div>${foot}`);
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
      : `<span class="cph-shot cph-shot--none">${t('photos.noPhoto')}</span>`; };
  const compare = days.length > 1 ? `
        <div class="group-title">${t('photos.compare')}</div>
        <div class="group group--pad">
          <div class="pcmp__cols">${[['a', t('photos.before')], ['b', t('photos.after')]].map(([s, l]) => `
            <label class="pcmp__col"><span class="pcmp__lbl">${l}</span><span class="pcmp__pick"><select class="pcmp__sel cph-sel" data-side="${s}" id="cph-${s}">${opts(sel[s])}</select>${icon('chevron.up.chevron.down', 14)}</span></label>`).join('')}
          </div>
          ${poses.map(k => `
          <div class="cph-pair"><span class="cph-pair__pose">${photoPoseLabel(k)}</span>
            <div class="cph-pair__row">${cellImg(sel.a, k)}${cellImg(sel.b, k)}</div></div>`).join('')}
          <div class="pcmp__gap">${(() => { const g = Math.abs(daysAgo(cphDayTs(sel.a), cphDayTs(sel.b))); return g ? t('photos.daysApart', { n: g }) : t('photos.sameDay'); })()}</div>
        </div>` : '';
  const grid = days.map(d => `
            <div class="pgal__day"><span class="pgal__date">${esc(fmtDate(cphDayTs(d.day)))}</span>
              <div class="pgal__row">${d.photos.map(x => `
                <button class="pgal__item cph-item" data-action="cph-view" data-id="${x.id}" aria-label="${photoPoseLabel(x.pose)}, ${esc(fmtDate(cphDayTs(d.day)))}">
                  <img src="${cphPhotoUrl(x)}" alt="" draggable="false"><span class="pgal__pose">${photoPoseLabel(x.pose)}</span></button>`).join('')}</div>
            </div>`).join('');
  const broken = cphView.broken ? `<p class="pv-summary">${t('photos.brokenN', { n: cphView.broken })}</p>` : '';
  return view(`
        <h1 class="scr-title" id="cphTitle" tabindex="-1">${t('photos.title')}</h1>
        <p class="scr-sub">${who} · ${t('photos.count', { n: list.length })} · ${t('photos.lockedAfter')}</p>
        ${broken}
        ${compare}
        <div class="group-title">${t('photos.byDate')}</div>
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
  if (cphCoach.mismatch) cphView.msg = t('photos.mismatchCheck', { thisPhone: thisPhone() });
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
    cphView.msg = r.canceled ? '' : r.mismatch || r.missing || r.nopasscode ? '' : t('photos.openFailed');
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
  await sheet({ title: cphPoseDay(p), cancel: t('common.close'), confirm: '', body: `
    <div class="cph-big"><img class="cphs__img pview__img" src="${cphPhotoUrl(p)}" alt="${esc(cphPoseDay(p))}" draggable="false"></div>
    <button class="btn btn--danger btn--full" data-action="cph-hide" data-id="${esc(p.id)}">${t('photos.hide')}</button>
    <p class="mpick__foot">${t('photos.hideFoot')}</p>` });
}

// Fermeture (écran quitté, arrière-plan, inactivité, compte) : images libérées, feuilles retirées
onCphLock(reason => {
  Native.vault.shield(vaultIsOpen());   // le coffre de l'élève, s'il est ouvert, garde son flou
  document.body.classList.remove('cph-shield');
  document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('.cph-big')) { el._close?.('locked'); el.remove(); } });
  cphRevoke();
  if (reason === 'leave' || currentView() !== 'coach-photos') return;
  cphView = { ...cphView, phase: 'locked', msg: reason === 'idle' ? t('photos.lockedIdle') : '' };
  cphPaint();
});
// Coffre de l'élève refermé : la feuille d'envoi (qui montre ses photos) se ferme avec lui
onVaultLock(() => { document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('.cphs__list, .cphs__one')) { el._close?.('locked'); el.remove(); } }); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') cphLock('background'); });
window.addEventListener('pagehide', () => cphLock('background'));
Native.onActiveChange(active => { document.body.classList.toggle('cph-shield', !active && cphIsOpen()); });
['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, () => cphTouch(), { passive: true, capture: true }));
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
    if (!(await confirmSheet(t('photos.hideTitle'), t('photos.hideMsg', { phone: phoneName() }), t('common.delete')))) return;
    const r = await cphCoachHide(uid, id);
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
    document.querySelectorAll('.sheet-root').forEach(x => { if (x.querySelector('.cph-big')) x._close?.(null); });
    if (cphUrls.has(id)) { URL.revokeObjectURL(cphUrls.get(id)); cphUrls.delete(id); }
    showToast(t('photos.deleted'));
    cphPaint();
  },
  'cph-setup': async () => {
    const r = await cphCoachSetup();
    if (r.ok) { haptic('success'); announce(t('photos.setupDone')); render(); return; }   // l'état reste écrit dans la liste
    if (!r.canceled) showToast(r.nopasscode ? t('photos.passcodeFirst', { phone: phoneName() }) : coachErrorText(r.kind), { error: true });
    render();
  },
  'cph-republish': async () => {
    const ok = await dialog({ title: t('photos.republishTitle'), message: t('photos.republishMsg'),
      actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('photos.republish'), value: true, style: 'preferred' }] });
    if (!ok) return;
    const r = await cphCoachRepublish();
    if (!r.ok) {
      if (r.mismatch) showToast(t('photos.stillOtherKey'), { error: true });
      else if (r.missing) showToast(t('photos.keyNotHere', { thisPhone: thisPhone() }), { error: true });
      else if (!r.canceled) showToast(r.nopasscode ? t('photos.passcodeFirst', { phone: phoneName() }) : coachErrorText(r.kind), { error: true });
      cphPaint();
      return;
    }
    haptic('success');
    showToast(t('photos.republished'));
    if (cphView.uid) { await cphCoachLoad(cphView.uid); cphLoadImages(cphView.uid); }
  },
  'cph-rekey': async () => {
    const ok = await dialog({ title: t('photos.rekeyTitle'), message: t('photos.rekeyMsg'),
      actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('photos.create'), value: true, style: 'destructive' }] });
    if (!ok) return;
    const r = await cphCoachSetup({ replace: true });
    if (!r.ok) { if (!r.canceled) showToast(coachErrorText(r.kind), { error: true }); return; }
    showToast(t('photos.rekeyed'));
    plinkDevicesRefresh();   // les ordinateurs reliés sont retirés avec l'ancienne clé
    if (cphView.uid) { await cphCoachLoad(cphView.uid); cphLoadImages(cphView.uid); }
  },
});
