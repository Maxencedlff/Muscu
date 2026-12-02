// ═══════════════════════════════════════════════════════════
//  Coach › Mes élèves › « Ordinateurs reliés » : voir les photos de bilan sur coach.mdlf.app (docs/PHOTOS_WEB.md).
//  Liste des ordinateurs reliés (nom, date, dernier usage, « Retirer »), et « Relier un ordinateur » : lecteur de QR
//  code natif (MdlfScanner.scanQr, nouvelle build), code de vérification comparé avec l'écran de l'ordinateur, puis
//  Face ID. Logique : js/data/photo-link-phone.js.
// ═══════════════════════════════════════════════════════════
'use strict';

// Cellule sous « Réception des photos : Activée » (js/features/coach-photos-ui.js, cphTeamSetupHtml)
function plinkCellHtml() {
  if (!plinkShown()) return '';
  const n = plink.devices?.length || 0;
  return `
          <button class="cell cell--nav" data-action="plink-open">
            ${icon('desktopcomputer', 20)}
            <span class="cell__body"><span class="cell__title">${t('plink.title')}</span>
              <span class="cell__sub">${n ? t('plink.count', { n }) : t('plink.cellSub')}</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
}

function plinkUsedText(d) {
  if (!d.usedAt || (d.createdAt && Math.abs(d.usedAt - d.createdAt) < 60_000)) return d.createdAt ? t('plink.linkedOn', { date: fmtDate(d.createdAt, 'short') }) : t('plink.linked');
  return t('plink.linkedUsed', { date: fmtDate(d.createdAt, 'short'), used: fmtDate(d.usedAt, 'short') });
}

function renderPlink() {
  const head = navBar({ title: t('plink.title'), large: false });
  const view = body => `<div class="view view--grouped plink-view">${head}<div class="scr">${body}</div></div>`;
  if (!plinkShown()) return view(`<div class="empty-note">${t('plink.setupFirst')}</div>`);
  if (plink.missing) return view(`<div class="empty-note">${esc(plinkErrorText('missing'))}</div>`);
  const list = plink.devices;
  const rows = list ? list.map(d => `
          <div class="cell plink-row">
            <span class="cell__body"><span class="cell__title">${esc(d.label)}</span><span class="cell__sub">${esc(plinkUsedText(d))}</span></span>
            <button class="cph-remove" data-action="plink-revoke" data-id="${esc(d.id)}" aria-label="${t('plink.removeAria', { name: esc(d.label) })}" data-label="${esc(d.label)}">${t('plink.remove')}</button>
          </div>`).join('') : '';
  const full = (list?.length || 0) >= PLINK_DEVICE_MAX;
  return view(`
        <div class="group">
          <button class="cell cell--action" data-action="plink-scan" ${plink.busy || full ? 'disabled' : ''}>${icon('qrcode', 20)}<span>${t('plink.link')}</span></button>
        </div>
        <div class="group-foot">${full ? t('plink.full') : t('plink.howTo')}</div>
        <div class="group-title">${t('plink.linkedGroup')}</div>
        <div class="group">${list ? rows || `<div class="cell"><span class="cell__sub">${t('plink.none')}</span></div>` : `<div class="cell"><span class="cell__sub">${plink.error ? esc(plinkErrorText(plink.error)) : t('photos.loading')}</span></div>`}</div>
        <div class="group-foot">${t('plink.foot')}</div>
        <div class="group">
          <button class="cell cell--destructive" data-action="cph-rekey" ${plink.busy || cphCoach.busy ? 'disabled' : ''}>${t('plink.rekey')}</button>
        </div>
        <div class="group-foot">${t('plink.rekeyFoot')}</div>`);
}
SCREENS.set('coach-devices', { render: () => renderPlink(), enter: () => { plinkDevicesRefresh(); } });

async function plinkScanFlow() {
  if (plink.busy) return;
  const scan = await Native.scanner.scanQr();
  if (scan.canceled) return;
  if (scan.outdated || scan.unavailable) { showToast(PT.plinkScanUnavailable, { error: true }); return; }
  if (scan.denied) { showToast(t('plink.cameraDenied'), { error: true }); return; }
  if (!scan.code) { showToast(t('plink.qrUnreadable'), { error: true }); return; }
  plink.busy = true; render();
  try {
    const r = await plinkPhoneStart(scan.code);
    if (!r.ok) { showToast(plinkErrorText(r.kind), { error: true }); return; }
    const asked = r.link.askedAt ? t('plink.askedAt', { time: fmtTime(r.link.askedAt) }) : '';
    const ok = await dialog({ title: t('plink.sasTitle', { sas: r.link.sas }),
      message: t('plink.sasMsg', { asked, label: r.link.label }),
      actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('plink.confirm'), value: true, style: 'preferred' }] });
    if (ok !== true) { await r.link.cancel(); announce(t('plink.nothingSent')); return; }
    const f = await r.link.finish();
    if (!f.ok) {
      if (!f.canceled) showToast(f.mismatch ? cphMismatchTitle() : f.nopasscode ? t('photos.passcodeFirst', { phone: 'iPhone' }) : f.missing ? t('plink.keyNotHere') : plinkErrorText(f.kind), { error: true });
      return;
    }
    haptic('success');
    showToast(t('plink.linkedToast'));
  } finally { plink.busy = false; render(); }
}

onCoachChange(() => { if (currentView() === 'coach-devices' && !document.activeElement?.matches?.('input, textarea, select')) render(); });

registerActions({
  'plink-open': () => navigate('coach-devices'),
  'plink-scan': () => plinkScanFlow(),
  'plink-revoke': async (e, el) => {
    // Liste relue entre-temps : l'ordinateur est retrouvé par son identifiant, le nom affiché sert de repli
    const id = el.dataset.id;
    const d = plink.devices?.find(x => x.id === id) || (PLINK_UUID_RE.test(id || '') ? { id, label: el.dataset.label || t('plink.thisComputer') } : null);
    if (!d || !(await confirmSheet(t('plink.revokeTitle', { name: d.label }), t('plink.revokeMsg'), t('plink.remove')))) return;
    const r = await plinkRevoke(d.id);
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
    showToast(t('plink.revoked'));
  },
});
