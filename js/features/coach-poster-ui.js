// ═══════════════════════════════════════════════════════════
//  « Mon affiche de coach » : entrée, aperçu, partage. Contenu et photo gardée : js/data/coach-poster.js ; dessin :
//  js/features/coach-poster-art.js ; choix et vote : docs/AFFICHE_COACH.md.
//
//  - Seulement pour un coach au rôle validé (coachRole().isCoach) : cellule dans Mes élèves › Invitations et dans
//    Réglages › Coach, sous son code. Un élève ne la voit jamais.
//  - Aperçu commun aux images partagées (openStoryPreview, js/features/share.js) : format story ou carré, nom écrit sur
//    l'affiche, silhouette femme ou homme (préremplie avec le réglage de
//    silhouette du compte, jamais déduite du prénom) qui accorde le titre, titre « Coach » seul au choix, photo de
//    l'affiche (choisie ici, gardée sur l'iPhone, jamais envoyée), puis « Partager » (feuille de partage d'iOS).
//    Rien n'est publié ni envoyé sans ce toucher.
//  - Photo : celle choisie pour l'affiche, sinon l'image d'origine de la photo de profil (gardée à son envoi), sinon la
//    photo de profil du serveur (512 px), sinon aucune (initiales dans le rond) : jamais le personnage à sa place.
//  Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

const CPOSTER_PHOTO_WAIT_MS = 4000;
const CPOSTER_SILHOUETTES = [{ key: 'female', label: t('poster.female') }, { key: 'male', label: t('poster.male') }];
// Aperçu ouvert : nom, silhouette, titre neutre, images chargées (un personnage par silhouette)
let cposter = null;

// Cellule « Mon affiche de coach » (coach validé seulement)
function coachPosterCellHtml() {
  if (!account.user || coachRole().isCoach !== true) return '';
  return `<button class="cell cell--nav" data-action="coach-poster-open">
            <span class="cell__body"><span class="cell__title">${t('poster.cellTitle')}</span><span class="cell__sub">${t('poster.cellSub')}</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
}

// Image d'origine réduite à 2048 px (JPEG), pour la garder sur l'appareil
async function coachPosterEncode(file) {
  const img = await loadImageFrom(file);
  const { w, h } = posterPhotoSize(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  // Comme profilePhotoEncode : fond blanc sous une image transparente (le JPEG la rendrait noire), réduction soignée
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvasToBlob(c, 'image/jpeg', 0.9);
}
// Photo de profil envoyée par un coach : son image d'origine gardée pour l'affiche (appelée par profile-photo-ui.js)
async function coachPosterKeepOriginal(file) {
  const me = account.user?.id;
  if (!me || coachRole().isCoach !== true || !file) return;
  try { await posterPhotoSave(me, await coachPosterEncode(file)); } catch { /* l'affiche prendra la photo du serveur */ }
}

// Image décodée d'un Blob ; l'URL d'objet est libérée dès le chargement (l'image reste dessinable)
const blobImage = blob => new Promise(resolve => {
  const url = URL.createObjectURL(blob), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); }; img.onerror = () => { URL.revokeObjectURL(url); resolve(null); }; img.src = url;
});

// Photo de l'affiche : celle de l'appareil, sinon ma photo de profil lisible (pas masquée, droit gardé)
async function coachPosterPhoto() {
  const me = account.user?.id;
  if (!me) return null;
  const local = await posterPhotoLoad(me);
  if (local) { const img = await blobImage(local); if (img) return img; }
  const p = myProfilePhoto();
  if (!p || p.hidden || !proFeatureAllowed()) return null;
  let url = profilePhotoUrl(me);
  for (let i = 0; !url && i < CPOSTER_PHOTO_WAIT_MS / 150; i++) {
    await new Promise(r => setTimeout(r, 150));
    url = profilePhotoUrlKnown(me);
  }
  return url ? loadImage(url) : null;
}

function coachPosterModelNow() {
  return coachPosterModel({
    name: cposter.name, specialty: cposter.specialty, username: account.profile?.username || '', code: coachPro.code,
    badge: coachPro.card?.status === 'declared', hasPhoto: !!cposter.photo, silhouette: cposter.silhouette, neutral: cposter.neutral,
    form: myOwnCoachForm(),
  });
}

// Bouton d'un segment : actif, aria-pressed, action et valeur
const cposterSeg = (action, key, on, label, aria = '') => `<button type="button" class="segmented__btn${on ? ' segmented__btn--active' : ''}" aria-pressed="${on}"${aria ? ` aria-label="${esc(aria)}"` : ''} data-action="${action}" data-v="${key}">${esc(label)}</button>`;
// Titre accordé : à la forme choisie dans Réglages › Coach si elle est connue, sinon à la silhouette (comme avant)
function cposterTitleLabel() {
  const f = myOwnCoachForm();
  return coachWord('Nouveau', f === 'il' || f === 'elle' ? f : cposter.silhouette === 'female' ? 'elle' : 'il');
}

// Réglages de l'aperçu, dans un bloc groupé sous le format : nom, silhouette, titre et photo
// VoiceOver, ligne Photo (10e panel) : l'état puis l'action
function cposterPhotoLabel(has) { return t('poster.photoLabel', { state: has ? t('poster.photoChosen') : t('poster.photoNone') }); }
function coachPosterToolsHtml() {
  // Ordre (5e panel) : le nom d'abord (obligatoire pour partager ; la note « Ajoute ton nom » y mène), puis Silhouette,
  // le titre, la spécialité (facultative) et la photo. Plus d'aide « sticker lien » : l'app
  // n'est pas encore sur l'App Store (docs/AFFICHE_COACH.md)
  return {
    note: t('poster.noteName'),
    noteShort: t('poster.noteNameShort'),
    noteFocus: '#cposterName',
    rows: `
      <div class="cposter-form">
        <label class="cposter-row" for="cposterName">
          <span class="cposter-row__title">${t('poster.name')}</span>
          <input class="cposter-row__input" id="cposterName" type="text" autocomplete="name" autocapitalize="words" autocorrect="off"
                 spellcheck="false" enterkeyhint="done" maxlength="${CPOSTER_NAME_MAX}" placeholder="${esc(t('poster.namePlaceholder'))}" value="${esc(cposter.name)}"
                 aria-label="${esc(t('poster.nameAria'))}">
        </label>
        <div class="cposter-row">
          <span class="cposter-row__title" id="cposterStyleLabel">${t('poster.style')}</span>
          <div class="segmented cposter-row__seg" role="group" aria-labelledby="cposterStyleLabel">
            ${CPOSTER_STYLES.map(x => cposterSeg('coach-poster-style', x.key, x.key === cposter.style, x.label)).join('')}
          </div>
        </div>
        <div class="cposter-row">
          <span class="cposter-row__title" id="cposterSilLabel">${t('poster.silhouette')}</span>
          <div class="segmented cposter-row__seg cposter-row__seg--pair" role="group" aria-labelledby="cposterSilLabel">
            ${CPOSTER_SILHOUETTES.map(x => cposterSeg('coach-poster-silhouette', x.key, x.key === cposter.silhouette, x.label)).join('')}
          </div>
        </div>
        ${myOwnCoachForm() === 'neutre' ? '' : `<div class="cposter-row">
          <span class="cposter-row__title" id="cposterTitleLabel">${t('poster.title')}</span>
          <div class="segmented cposter-row__seg" role="group" aria-labelledby="cposterTitleLabel">
            ${cposterSeg('coach-poster-title', 'gendered', !cposter.neutral, cposterTitleLabel())}${cposterSeg('coach-poster-title', 'neutral', cposter.neutral, 'Coach', t('poster.neutralAria'))}
          </div>
        </div>`}
        <label class="cposter-row cposter-row--stack" for="cposterSpecialty">
          <span class="cposter-row__title">${t('poster.specialty')}</span>
          <textarea class="cposter-row__input cposter-row__area" id="cposterSpecialty" rows="1" autocomplete="off" autocapitalize="sentences" autocorrect="on"
                 enterkeyhint="done" maxlength="${CPOSTER_SPECIALTY_MAX}" placeholder="${esc(t('poster.specialtyPlaceholder'))}"
                 aria-label="${esc(t('poster.specialtyAria'))}">${esc(cposter.specialty)}</textarea>
        </label>
        <button type="button" class="cposter-row cposter-row--nav" data-action="coach-poster-photo" aria-label="${cposterPhotoLabel(!!cposter.photo)}">
          <span class="cposter-row__title">${t('poster.photo')}</span><span class="cposter-row__end"><span class="cposter-row__value">${cposter.photo ? t('poster.change') : t('poster.choose')}</span>${icon('chevron.right', 14)}</span>
        </button>
      </div>
      <p class="cposter-foot">${t('poster.foot', { max: CPOSTER_SPECIALTY_MAX, coach: coachWord('Mon', myOwnCoachForm()) })}${myOwnCoachForm() ? t('poster.titleFollowsForm') : ''}</p>`,
  };
}

// Personnage de la silhouette choisie (chargé une fois par silhouette)
async function cposterBody(mine) {
  const k = mine.silhouette;
  if (!mine.bodies[k]) mine.bodies[k] = cpaHeroBody(k).catch(() => null);
  return mine.bodies[k];
}

// Ouvre l'aperçu. Code coach pas encore lu : relu d'abord ; sans code, un message (rien ne s'ouvre)
async function openCoachPoster() {
  if (!account.user || coachRole().isCoach !== true || cposter || shareState) return;
  if (!coachPro.code) await coachProRefresh();
  if (!coachPro.code) { showToast(coachPro.error ? coachProErrorText(coachPro.error) : t('poster.codeNotReady'), { error: true }); return; }
  const me = account.user.id;
  const prefs = coachPosterPrefs(me);
  // Nom vide au départ : jamais le nom d'état civil de la carte pro (audit du 21/11), le coach écrit celui qu'il veut
  const mine = cposter = { name: prefs ? prefs.name : '', specialty: prefs?.specialty || '',
    silhouette: prefs ? prefs.silhouette : (bodySilhouette() === 'female' ? 'female' : 'male'), neutral: prefs?.neutral === true,
    style: posterStyle(prefs?.style),
    photo: null, icon: null, body: null, bodies: {}, timer: null };
  // Attente de la photo, du personnage et des polices : la cellule le dit ; une ouverture qui échoue libère l'affiche
  // (sinon cposter restait pris et plus rien ne s'ouvrait)
  const cell = document.querySelector('[data-action="coach-poster-open"]');
  const sub = cell?.querySelector('.cell__sub'), subText = sub?.textContent;
  cell?.setAttribute('aria-busy', 'true'); cell?.classList.add('is-loading');
  if (sub) sub.textContent = t('poster.preparing');
  let opened;
  try {
    const [photo, iconImg, body] = await Promise.all([coachPosterPhoto(), loadImage('icon-192.png'), cposterBody(mine), cpaFontsReady()]);
    Object.assign(mine, { photo, icon: iconImg, body });
    opened = coachPosterShow(me, mine);
  } catch {
    showToast(t('poster.prepareFailed'), { error: true });
  } finally {
    cell?.removeAttribute('aria-busy'); cell?.classList.remove('is-loading');
    if (sub && sub.isConnected) sub.textContent = subText;
    if (!opened && cposter === mine) cposter = null;
  }
  // Refusé (un autre aperçu s'est ouvert entre-temps : false) ou en échec : l'affiche est libérée
  let ok = false;
  try { ok = (await opened) !== false; } catch { ok = false; }
  if (!ok && cposter === mine) cposter = null;
}
// Mise en page de l'affiche : le style choisi (« Avec le bonhomme », 'hero', au vote du 22/11, reste le défaut ; « Photo
// seule », 'photo', le 24/11), voir coach-poster-art.js
function coachPosterShow(me, mine) {
  const state = { name: coachPosterFileName('story'), alt: coachPosterAlt(coachPosterModelNow(), mine.style), formats: true,
    tools: coachPosterToolsHtml(), stats: { title: t('poster.myPoster') },
    canSend: () => !!mine.name,
    // Sans photo (8e panel) : une question, jamais un blocage ; posée une fois par ouverture
    beforeSend: async () => {
      if (mine.photo || mine.askedPhoto) return true;
      mine.askedPhoto = true;
      const v = await dialog({ title: t('poster.photoAsk'),
        actions: [{ label: t('poster.addPhoto'), value: 'photo', style: 'preferred' }, { label: t('poster.shareNoPhoto'), value: 'share' }] });
      if (v === 'photo') { const inp = coachPosterPhotoInput(); inp.value = ''; inp.click(); return false; }
      return v === 'share';
    },
    // Partagée : le nom part au serveur pour Mon coach de ses élèves (dit sous les réglages)
    onShared: () => { if (mine.name) coachPosterPublishName(mine.name); },
    onClose: () => { clearTimeout(mine.timer); if (cposter === mine) cposter = null; } };
  const opened = openStoryPreview(state, (canvas, format) => {
    const m = coachPosterModelNow();
    canvas.setAttribute('aria-label', coachPosterAlt(m, mine.style));
    drawCoachPosterArt(canvas, m, { photo: mine.photo, icon: mine.icon, body: mine.body }, { format, layout: posterStyle(mine.style) });
  });
  // Nom et spécialité : l'aperçu se redessine après la frappe ; sans nom, « Partager » reste grisé (canSend)
  // Spécialité (6e panel : coupée en « Force · Perte de poi… ») : sous son libellé, sur autant de lignes qu'il faut ;
  // Entrée ferme le clavier (jamais de retour à la ligne)
  const area = state.root?.querySelector('#cposterSpecialty');
  const grow = () => { if (area) { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; } };
  area?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); area.blur(); } });
  area?.addEventListener('input', grow);
  requestAnimationFrame(grow);
  for (const [id, field] of [['#cposterName', 'name'], ['#cposterSpecialty', 'specialty']]) {
    const input = state.root?.querySelector(id);
    input?.addEventListener('input', () => {
      clearTimeout(mine.timer);
      mine.timer = setTimeout(() => {
        if (cposter !== mine || shareState !== state) return;
        mine[field] = posterName(input.value);
        coachPosterSavePrefs(me, mine);
        sharePreviewDraw(state);
      }, 250);
    });
  }
  return opened;
}

// Photo de l'affiche choisie ici : gardée sur l'appareil seulement (jamais envoyée), l'aperçu se redessine
function coachPosterPhotoInput() {
  let inp = document.getElementById('cposterFile');
  if (inp) return inp;
  inp = document.createElement('input');
  Object.assign(inp, { type: 'file', id: 'cposterFile', accept: 'image/*', tabIndex: -1, className: 'visually-hidden' });
  inp.setAttribute('aria-hidden', 'true');
  inp.addEventListener('change', async () => {
    const file = inp.files?.[0], st = shareState, mine = cposter, me = account.user?.id;
    inp.value = '';
    if (!file || !st || !mine || !me) return;
    let blob, img;
    try { blob = await coachPosterEncode(file); img = await blobImage(blob); }
    catch { showToast(t('poster.badImage'), { error: true }); return; }
    if (!img || cposter !== mine) return;
    await posterPhotoSave(me, blob);
    mine.photo = img;
    const v = st.root?.querySelector('[data-action="coach-poster-photo"] .cposter-row__value');
    if (v) v.textContent = t('poster.change2');
    st.root?.querySelector('[data-action="coach-poster-photo"]')?.setAttribute('aria-label', cposterPhotoLabel(true));
    sharePreviewDraw(st);
  });
  document.body.appendChild(inp);
  return inp;
}

registerActions({
  'coach-poster-open': () => { openCoachPoster(); },
  // Un seul toucher : le sélecteur d'iOS (Photothèque, Prendre une photo) s'ouvre dans le geste
  'coach-poster-photo': () => { const inp = coachPosterPhotoInput(); inp.value = ''; inp.click(); },
  'coach-poster-silhouette': (e, el) => { cposterPick(el, 'silhouette', CPOSTER_SILHOUETTES.map(x => x.key)); },
  'coach-poster-title': (e, el) => { cposterPick(el, 'neutral', ['gendered', 'neutral']); },
  'coach-poster-style': (e, el) => { cposterPick(el, 'style', CPOSTER_STYLES.map(x => x.key)); },
});

// Un choix des segments de l'aperçu : réglage gardé, boutons mis à jour, personnage rechargé si la silhouette change,
// libellé du titre accordé, image redessinée
async function cposterPick(el, field, keys) {
  const st = shareState, mine = cposter, v = el.dataset.v;
  if (!st || !mine || st.busy || !keys.includes(v)) return;
  const val = field === 'neutral' ? v === 'neutral' : v;
  if (mine[field] === val) return;
  mine[field] = val;
  coachPosterSavePrefs(account.user?.id, mine);
  el.closest('.segmented')?.querySelectorAll('.segmented__btn').forEach(b => {
    const on = b === el;
    b.setAttribute('aria-pressed', String(on)); b.classList.toggle('segmented__btn--active', on);
  });
  if (field === 'silhouette') {
    const t = st.root?.querySelector('[data-action="coach-poster-title"][data-v="gendered"]');
    if (t) t.textContent = cposterTitleLabel();
    const send = st.root?.querySelector('.share-preview__send');
    if (send) send.disabled = true;   // personnage en chargement : pas de partage de l'ancienne image
    st.blob = null;
    mine.body = await cposterBody(mine);
    if (cposter !== mine || shareState !== st) return;
  }
  haptic();
  sharePreviewDraw(st);
}
