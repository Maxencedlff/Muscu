// ═══════════════════════════════════════════════════════════
//  QR codes partageables (docs/PARRAINAGE.md, « Liens d'invitation et QR codes ») : écran plein du QR, image à partager.
//
//  - Coach (Réglages › Coach et Mes élèves › Invitations, cellule « QR code ») : lien https://mdlf.app/c/<code permanent>,
//    qui ouvre l'app sur « Rejoindre » avec le code rempli, ou la page de mdlf.app (App Store) sans l'app.
//  - Élève (Social › Mon profil, et le fil vide, à côté d'« Inviter un ami ») : lien https://mdlf.app/p/<pseudo>.
//  - Le QR est calculé sur l'appareil (js/core/qr.js, correction H, logo de l'app au centre), rien n'est envoyé.
//    Toujours noir sur blanc, en thème sombre comme en clair : la carte du QR ne suit pas le thème (tokens --qr-*).
//  - « Partager » : l'image (QR, à qui et quoi, code ou pseudo) dans la feuille de partage d'iOS ; « Enregistrer
//    l'image » : dans l'app, la même feuille (sa ligne « Enregistrer l'image » met l'image dans Photos, sans module natif
//    de plus) ; dans un navigateur, téléchargement du PNG.
//  Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

let qrView = null;   // { kind, link, caption, title, line, name, blob, busy, close } de l'écran ouvert

// Ce que dit chaque QR : titre de l'écran, ligne de l'image, texte sous le QR
function qrTexts(kind, value) {
  if (kind === 'coach') {
    return { title: 'Ton QR code', caption: formatCoachCode(value), name: 'mdlf-qr-coach.png',
      line: 'Rejoins-moi sur MDLF Training',
      sub: 'À scanner avec l\'appareil photo : l\'app s\'ouvre sur ton invitation.',
      alt: `QR code de ton invitation : code ${formatCoachCode(value)}` };
  }
  return { title: 'Mon QR code', caption: value, name: 'mdlf-qr-ami.png',
    line: 'Ajoute-moi sur MDLF Training',
    sub: 'À scanner avec l\'appareil photo : l\'app s\'ouvre sur ton pseudo.',
    alt: `QR code pour t'ajouter en ami : pseudo ${value}` };
}

// Cellules d'entrée
function coachQrCellHtml() {
  if (!account.user || coachRole().isCoach !== true || !coachPro.code) return '';
  return `<button class="cell cell--nav" data-action="qr-open-coach">
            <span class="cell__body"><span class="cell__title">QR code</span><span class="cell__sub">À montrer, partager ou imprimer</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
}
function friendQrCellHtml() {
  if (!account.profile?.username) return '';
  return `<button class="cell cell--nav" data-action="qr-open-friend">
            <span class="cell__body"><span class="cell__title">Mon QR code</span><span class="cell__sub">Un ami le scanne pour t'ajouter</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
}

// Écran plein du QR (feuille à toute hauteur) ; null si le lien est impossible (valeur mal formée)
async function openQrScreen(kind, value) {
  if (qrView) return null;
  const link = kind === 'coach' ? coachInviteLink(value) : friendInviteLink(value);
  const matrix = link && qrMatrix(link, 'H');
  if (!matrix) { showToast('QR code impossible à créer', { error: true }); return null; }
  const t = qrTexts(kind, value), view = qrView = { kind, link, ...t, blob: null, busy: false };
  const body = `
      <div class="qr-full">
        <div class="qr-full__card"><canvas class="qr-full__img" role="img" aria-label="${esc(t.alt)}"></canvas></div>
        <p class="qr-full__caption num">${esc(t.caption)}</p>
        <p class="qr-full__sub">${esc(t.sub)}</p>
        <div class="qr-full__actions">
          <button class="btn btn--primary btn--full" data-action="qr-share" disabled>${icon('square.and.arrow.up', 22)}<span>Partager</span></button>
          <button class="btn btn--secondary btn--full" data-action="qr-save" disabled>Enregistrer l'image</button>
        </div>
      </div>`;
  const done = sheet({ title: t.title, cancel: 'Fermer', confirm: '', body }).then(() => { if (qrView === view) qrView = null; });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  root.classList.add('sheet-root--qr');
  view.close = () => root?._close?.(null);
  const logo = await loadImage('icon-512.png');
  // QR de l'écran : à la taille affichée, en pixels de l'appareil (modules nets)
  const shown = root.querySelector('.qr-full__img');
  const px = Math.round((shown.getBoundingClientRect().width || 300) * Math.min(3, window.devicePixelRatio || 1));
  shown.width = px; shown.height = px;
  qrDraw(shown.getContext('2d'), matrix, 0, 0, px, { quiet: 4, logo });
  // Image à partager, préparée tout de suite : le partage du navigateur doit partir dans le geste (share.js)
  try { view.blob = await canvasBlob(qrShareImage(document.createElement('canvas'), matrix, t, logo)); } catch { view.blob = null; }
  if (view.blob && qrView === view) root.querySelectorAll('[data-action="qr-share"], [data-action="qr-save"]').forEach(b => { b.disabled = false; });
  return done;
}

async function qrShareSend(save) {
  const v = qrView;
  if (!v?.blob || v.busy) return;
  v.busy = true;
  let result = 'failed';
  try {
    if (Native.isNative) result = await Native.shareImage(await blobDataUrl(v.blob), v.name);
    else if (save) { downloadBlob(v.blob, v.name); result = 'downloaded'; }
    else result = await shareOrDownload(new File([v.blob], v.name, { type: 'image/png' }), `${v.title} · MDLF Training`);
  } catch { result = 'failed'; } finally { v.busy = false; }
  if (result === 'failed') showToast('Partage impossible', { error: true });
  else if (result === 'downloaded') showToast('Image enregistrée');
}

registerActions({
  'qr-open-coach': async () => {
    if (!coachPro.code) await coachProRefresh();
    if (!coachPro.code) { showToast(coachPro.error ? coachProErrorText(coachPro.error) : 'Ton code coach n\'est pas prêt. Réessaie plus tard.', { error: true }); return; }
    haptic();
    openQrScreen('coach', coachPro.code);
  },
  'qr-open-friend': () => {
    const u = account.profile?.username;
    if (!u) return;
    haptic();
    openQrScreen('friend', u);
  },
  'qr-share': () => { qrShareSend(false); },
  'qr-save': () => { qrShareSend(true); },
});
