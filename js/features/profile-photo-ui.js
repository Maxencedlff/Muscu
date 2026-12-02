// ═══════════════════════════════════════════════════════════
//  Photo de profil, écrans. Données et appels : js/data/profile-photo.js ; contrat : docs/PHOTO_PROFIL.md.
//
//  - Réglages › Compte : cellule « Photo de profil », avec une petite mention « Pro » (rien pour un coach ni pour
//    l'élève que son coach couvre : elle leur est offerte). Sans droit (verrou allumé, ni abonné, ni coach, ni élève
//    couvert) : l'écran d'abonnement.
//  - Feuille : aperçu, « Choisir une photo » (un seul toucher : la feuille d'iOS Prendre une photo / Photothèque
//    s'ouvre dans le geste), aperçu du carré recadré, « Utiliser cette photo » ; « Retirer la photo » ramène l'emoji.
//  - Profil d'un ami : « Signaler la photo » sous « Signaler » quand il a une photo visible ; la photo disparaît
//    aussitôt sur cet appareil, puis la proposition de bloquer, comme pour un profil.
//  - Serveur pas à jour ou photos éteintes : rien ne s'affiche.
//  Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

// Motifs propres à une photo (même fonction report que pour un profil : kind 'profile', ref 'photo:<id>').
// « Ce n'est pas cette personne » : la photo de quelqu'un d'autre (droit à l'image).
const PPH_REPORT_REASONS = [
// details : envoyé à l'équipe de modération, toujours en français
  { key: 'sexuel', reason: 'sexuel', get label() { return t('social.pphReportSexual'); } },
  { key: 'violence', reason: 'violence', get label() { return t('social.pphReportViolence'); } },
  { key: 'haine', reason: 'haine', get label() { return t('social.pphReportHate'); } },
  { key: 'usurpation', reason: 'autre', get label() { return t('social.pphReportNotThem'); }, details: 'Photo de profil : ce n\'est pas cette personne' },
  { key: 'autre', reason: 'autre', get label() { return t('social.reportOther'); } },
];
// Clé du dictionnaire (js/core/lang/*/social.js) de chaque erreur
const PPH_ERROR_TEXT = {
  offline: 'social.errOffline',
  disabled: 'social.pphErrDisabled',
  not_allowed: 'social.pphErrNotAllowed',
  banned: 'social.pphErrBanned',
  rate_limited: 'social.pphErrRate',
  unreadable: 'social.pphErrUnreadable',
  too_big: 'social.pphErrTooBig',
  busy: 'social.errBusy',
};
const pphErrorText = k => t(Object.hasOwn(PPH_ERROR_TEXT, k) ? PPH_ERROR_TEXT[k] : 'social.pphErrFailed');

// Feuille ouverte : étape ('choose' | 'preview' | 'sending'), image préparée et son URL d'aperçu
let pphView = { stage: 'choose', enc: null, url: null };

// Mention seulement (le droit reste proFeatureAllowed) : photo offerte, sans « Pro », au coach actif ('coach') et à
// l'élève dont le coach couvre l'accès ('team' : statut 'coach_team' du serveur, offre en cours ou en grâce de 7 jours)
function pphFree() {
  if (coachRole().isCoach === true) return 'coach';
  const cover = accessStatus() === 'coach_team' ? accessCoachCover() : null;
  return cover && ['active', 'grace'].includes(cover.state) ? 'team' : null;
}
const PPH_FREE_TEXT = { get coach() { return t('social.pphFreeCoach'); }, get team() { return t('social.pphFreeTeam', { coach: myCoachWord('ton') }); } };
function pphProTag() { return pphFree() ? '' : `<span class="pro-tag" aria-label="${t('social.pphProAria')}">Pro</span>`; }

// ── Réglages › Compte ───────────────────────────────────────
function profilePhotoCellHtml() {
  pphShownKey = pphKey();
  if (!profilePhotoOn()) return '';
  // Une seule ligne pour la photo et l'avatar (6e panel) : la valeur dit ce qui est montré aux autres
  const p = myProfilePhoto(), av = validAvatar(account.profile?.avatar);
  const value = p && !p.hidden && proFeatureAllowed() ? 'photo' : p?.hidden ? 'hidden' : av ? 'avatar' : 'none';
  const shown = t({ photo: 'social.pphPhoto', hidden: 'social.pphHidden', avatar: 'social.pphAvatar', none: 'social.noneF' }[value]);
  return `
          <button class="cell cell--nav" data-action="pph-open">
            <span class="cell__body"><span class="cell__title">${t('social.pphTitle')} ${pphProTag()}</span></span>
            <span class="cell__value pph-cell__value">${value === 'photo' ? `<span class="visually-hidden">${shown}</span>${avatarHtml('m')}`
              : `${shown}${value === 'avatar' ? ` <span class="account-emoji" aria-hidden="true">${esc(av)}</span>` : ''}`}</span>
            ${icon('chevron.right', 16)}
          </button>`;
}

// ── Feuille ─────────────────────────────────────────────────
function pphSheetBody() {
  const v = pphView, p = myProfilePhoto();
  const free = pphFree(), allowed = proFeatureAllowed();
  // Coach : son affiche de coach (qu'il partage lui-même) peut aussi la montrer
  const poster = coachRole().isCoach === true ? t('social.pphPoster') : '';
  // En très grand texte (5e panel), une phrase courte, la règle dans un détail repliable : les boutons restent hauts
  const who = t('social.pphWho', { coach: myCoachWord('ton') }), rule = `${poster.trim()} ${t('social.pphRule')}`.trim();
  const scope = `<span class="pph-scope-full">${who} ${rule}</span><span class="pph-scope-short">${who}</span>`;
  const rules = `<details class="pph-rules"><summary>${t('social.pphAllowed')}</summary><p>${rule}</p></details>`;
  if (v.stage !== 'choose' && v.url) {
    const sending = v.stage === 'sending';
    return `
      <div class="pph-preview"><img class="pph-preview__img" src="${esc(v.url)}" alt="${t('social.pphPreviewAlt')}" draggable="false"></div>
      <p class="pph-lead">${t('social.pphPreviewLead')} ${scope}</p>${rules}
      <div class="pph-actionbar">
        <button class="btn btn--primary btn--full" data-action="pph-use" ${sending ? 'disabled aria-busy="true"' : ''}>${sending ? t('social.pphSending') : t('social.pphUse')}</button>
        <button class="btn btn--secondary btn--full pph-gap" data-action="pph-pick" ${sending ? 'disabled' : ''}>${t('social.pphPickOther')}</button>
      </div>`;
  }
  const notice = p?.hidden ? `<p class="pph-note" role="status">${t('social.pphNoteHidden')}</p>`
    : p && !allowed ? `<p class="pph-note" role="status">${t('social.pphNoteNotAllowed')}</p>` : '';
  return `
      <div class="pph-preview">${avatarHtml('xl')}</div>
      <p class="pph-lead">${scope}</p>${rules}
      ${notice}
      <div class="pph-actionbar pph-actionbar--mid">${allowed ? `<button class="btn btn--primary btn--full" data-action="pph-pick">${p ? t('social.pphChange') : t('social.pphChoose')}</button>`
        : `<button class="btn btn--primary btn--full" data-action="pph-offer">${t('social.pphChoose')} ${pphProTag()}</button>`}</div>
      <button class="btn btn--secondary btn--full pph-gap" data-action="pph-avatar">${validAvatar(account.profile?.avatar) ? t('social.pphChangeAvatar') : t('social.pphChooseAvatar')}</button>
      ${p ? `<button class="btn btn--danger btn--full pph-gap" data-action="pph-remove">${t('social.pphRemove')}</button>` : ''}
      <p class="pph-foot">${PPH_FREE_TEXT[free] || t('social.pphIncluded')}${t('social.pphFoot')}</p>`;
}
function pphSheetPaint() {
  const el = document.querySelector('.pph-sheet');
  if (el) el.innerHTML = pphSheetBody();
}
async function pphOpenSheet() {
  if (!profilePhotoOn()) return;
  if (pph.state?.banned) { showToast(pphErrorText('banned'), { error: true }); return; }
  pphView = { stage: 'choose', enc: null, url: null };
  await sheet({ title: t('social.pphTitle'), cancel: t('common.close'), confirm: '', body: `<div class="pph-sheet">${pphSheetBody()}</div>` });
  pphClearPreview();
}
function pphClearPreview() {
  if (pphView.url) URL.revokeObjectURL(pphView.url);
  pphView = { stage: 'choose', enc: null, url: null };
}

// Champ fichier : dans <body>, hors de #app et de la feuille (un redessin pendant que la photothèque d'iOS est
// ouverte remplacerait le champ, comme pour le coffre)
function pphInput() {
  let inp = document.getElementById('pphFile');
  if (inp) return inp;
  inp = document.createElement('input');
  Object.assign(inp, { type: 'file', id: 'pphFile', accept: 'image/*', tabIndex: -1, className: 'visually-hidden' });
  inp.setAttribute('aria-hidden', 'true');
  inp.addEventListener('change', async () => {
    const file = inp.files?.[0];
    inp.value = '';
    if (!file || !document.querySelector('.pph-sheet')) return;
    let enc;
    try { enc = await profilePhotoEncode(file); }
    catch (e) { showToast(pphErrorText(e?.message === 'too_big' ? 'too_big' : 'unreadable'), { error: true }); return; }
    if (pphView.url) URL.revokeObjectURL(pphView.url);
    pphView = { stage: 'preview', enc, url: URL.createObjectURL(enc.blob), file };
    pphSheetPaint();
    document.querySelector('.pph-sheet [data-action="pph-use"]')?.focus({ preventScroll: true });
  });
  document.body.appendChild(inp);
  return inp;
}

async function pphUse(el) {
  if (pphView.stage !== 'preview' || !pphView.enc) return;
  pphView.stage = 'sending';
  pphSheetPaint();
  const r = await profilePhotoUpload(pphView.enc);
  if (!r.ok) {
    pphView.stage = 'preview';
    pphSheetPaint();
    if (r.kind === 'not_allowed') { el?.closest('.sheet-root')?._close?.(null); openPaywall('offer'); return; }
    showToast(pphErrorText(r.kind), { error: true });
    return;
  }
  haptic('success');
  // Coach : l'image d'origine reste sur l'iPhone pour son affiche (plus nette que les 512 px envoyés)
  if (pphView.file && typeof coachPosterKeepOriginal === 'function') coachPosterKeepOriginal(pphView.file);
  document.querySelector('.pph-sheet')?.closest('.sheet-root')?._close?.(null);
  showToast(t('social.pphSaved'), { screen: true });   // 7e panel : ne suit pas sur l'écran suivant
  if (currentView() === 'account') render();
}

async function pphRemoveFlow() {
  if (!(await confirmSheet(t('social.pphRemoveTitle'), t('social.pphRemoveMsg', { coach: myCoachWord('ton') }), t('social.remove')))) return;
  const r = await profilePhotoRemove();
  if (!r.ok) { showToast(pphErrorText(r.kind), { error: true }); return; }
  if (typeof posterPhotoClear === 'function') posterPhotoClear(account.user?.id);   // et sa copie pour l'affiche
  document.querySelector('.pph-sheet')?.closest('.sheet-root')?._close?.(null);
  showToast(t('social.pphRemoved'));
  if (currentView() === 'account') render();
}

// ── Profil d'un ami : signaler sa photo ─────────────────────
function profilePhotoReportCellHtml(uid) {
  pphShownKey = pphKey(uid);
  return profilePhotoIdOf(uid) ? `<button class="cell cell--destructive" data-action="pph-report" data-uid="${esc(uid)}">${t('social.pphReport')}</button>` : '';
}
async function pphReportFlow(uid) {
  const id = profilePhotoIdOf(uid);
  if (!id) return;
  const name = personName(socialPerson(uid) || {});
  const key = await dialog({ type: 'sheet', title: t('social.pphReport'), message: t('social.reportWhy', { name }),
    actions: [...PPH_REPORT_REASONS.map(r => ({ label: r.label, value: r.key })), { label: t('common.cancel'), style: 'cancel' }] });
  const why = PPH_REPORT_REASONS.find(r => r.key === key);
  if (!why) return;
  const r = await socialReport({ target: uid, kind: 'profile', ref: `photo:${id}`, reason: why.reason, details: why.details || '' });
  if (!socialToast(r)) return;
  profilePhotoHide(uid, id);   // plus montrée ici, sans attendre
  haptic();
  render();
  const block = await dialog({ title: t('social.reportSent'), message: t('social.pphReportedMsg', { name }),
    actions: [{ label: t('social.block'), value: true, style: 'destructive' }, { label: t('common.ok'), style: 'preferred' }] });
  if (block === true) await blockFlow(uid, { confirm: false });
}

// Profil d'un ami ou Compte affiché : redessiné quand ce qu'il montre de la photo change (cellule « Signaler la
// photo » quand sa photo arrive, « Ajoutée »). Clé notée au dessin, comparée à chaque nouvelle.
let pphShownKey = '';
function pphKey(uid = null) {
  return JSON.stringify([currentView(), uid, uid ? profilePhotoIdOf(uid) : null, profilePhotoOn(), myProfilePhoto()?.id || null, myProfilePhoto()?.hidden || false]);
}
onProfilePhotoChange(() => {
  const v = currentView();
  if (v !== 'social-profile' && v !== 'account') return;
  const uid = v === 'social-profile' ? routeParams(currentRoute())[0] : null;
  if (pphKey(uid) !== pphShownKey && !document.activeElement?.matches?.(EDITABLE)) render();
});

registerActions({
  'pph-open': () => pphOpenSheet(),
  // Un seul toucher : le sélecteur s'ouvre dans le geste
  'pph-pick': () => { const inp = pphInput(); inp.value = ''; inp.click(); },
  'pph-use': (e, el) => pphUse(el),
  'pph-remove': () => pphRemoveFlow(),
  // Une ligne = un sens (panel du 20/11) : avec une photo, la ligne Avatar du compte disparaît ; l'avatar (montré si la
  // photo ne charge pas) se change ici
  // Sans accès : la photo est dans MDLF Pro, l'avatar reste au choix dans la même feuille
  'pph-offer': async (e, el) => {
    el?.closest('.sheet-root')?._close?.(null);
    await new Promise(r => setTimeout(r, 300));
    openPaywall('offer');
  },
  'pph-avatar': async (e, el) => {
    el?.closest('.sheet-root')?._close?.(null);
    await new Promise(r => setTimeout(r, 300));
    await openAuthFlow({ step: 'avatar', mode: 'profile' });
  },
  'pph-report': (e, el) => pphReportFlow(el.dataset.uid),
});
