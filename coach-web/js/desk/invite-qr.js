// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : QR code de l'invitation (docs/PARRAINAGE.md, « Liens d'invitation et QR codes »).
//  Bouton « QR code » sous le code d'invitation (dashboard.js) : dialogue avec le QR du lien https://mdlf.app/c/<code>
//  (js/data/invite-links.js), calculé dans le navigateur (js/core/qr.js, correction H, logo de l'app au centre), noir sur
//  blanc en sombre comme en clair ; « Imprimer » (feuille d'impression : le QR seul, en grand, avec le code) et
//  « Enregistrer l'image » (PNG, la même image que dans l'app). Rien n'est envoyé.
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_QR_LOGO = 'icons/icon-192.png';

function deskQrDialogHtml(code) {
  const link = coachInviteLink(code), shown = formatCoachCode(code);
  const svg = link ? qrSvg(link, `QR code de ton invitation : code ${shown}`, { ecl: 'H', logo: DESK_QR_LOGO }) : '';
  return `<dialog class="dqr" id="qr-dialog" aria-labelledby="dqr-title">
    <h2 class="dlg-t" id="dqr-title">QR code de ton invitation</h2>
    <div class="dqr-sheet">
      <p class="dqr-line">Rejoins-moi sur MDLF Training</p>
      <div class="dqr-qr">${svg}</div>
      <p class="dqr-code tnum">${esc(shown)}</p>
      <p class="dqr-foot">Scanne avec l'appareil photo : l'app s'ouvre sur l'invitation, ou l'App Store si elle n'est pas installée.</p>
    </div>
    <form method="dialog" class="dlg-f">
      <button type="button" class="btn" data-action="qr-save" data-code="${esc(code)}">${deskIcon('download', 'sm')}Enregistrer l'image</button>
      <button type="button" class="btn fill" data-action="qr-print">Imprimer</button>
      <button class="btn">Fermer</button>
    </form>
  </dialog>`;
}

// Ouvre le dialogue (remplacé à chaque ouverture : le code peut avoir changé)
function deskQrOpen(code) {
  if (!normalizeCoachCode(code)) return;
  document.getElementById('qr-dialog')?.remove();
  document.body.insertAdjacentHTML('beforeend', deskQrDialogHtml(code));
  const dlg = document.getElementById('qr-dialog');
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}

// Impression : la feuille ne montre que le QR (desk-qr.css, @media print), puis tout redevient normal
function deskQrPrint() {
  document.documentElement.classList.add('dqr-printing');
  const done = () => { document.documentElement.classList.remove('dqr-printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1000);   // navigateurs sans afterprint après un print() bloquant
}

// PNG de l'invitation, la même image que le partage de l'app (qrShareImage)
async function deskQrSave(code) {
  const link = coachInviteLink(code), m = link && qrMatrix(link, 'H');
  if (!m) return;
  const logo = await new Promise(resolve => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => resolve(null); i.src = DESK_QR_LOGO; });
  const canvas = qrShareImage(document.createElement('canvas'), m, { line: 'Rejoins-moi sur MDLF Training', caption: formatCoachCode(code) }, logo);
  canvas.toBlob(blob => {
    if (!blob) { deskToast('Image impossible à créer'); return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'mdlf-qr-coach.png';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, 'image/png');
}
