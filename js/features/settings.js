// ═══════════════════════════════════════════════════════════
//  Réglages
// ═══════════════════════════════════════════════════════════
'use strict';

// Pages juridiques publiques (js/data/legal-links.js) : ouvertes dans Safari (_blank)
const SETTINGS_LEGAL_PAGES = [
  ['privacy', t('settings.legalPrivacy'), 'shield'], ['terms', t('settings.legalTerms'), 'doc.text'],
  ['sales', t('settings.legalSales'), 'doc.text'], ['mentions', t('settings.legalNotice'), 'doc.text'],
];

// « aujourd'hui », « hier », « il y a 3 jours » : jours du calendrier (dernier export, Supprimés récemment)
function agoText(ts) {
  const days = daysAgo(ts);
  if (days <= 0) return t('settings.agoToday');
  if (days === 1) return t('settings.agoYesterday');
  return t('settings.agoDays', { n: String(days) });
}

// Efface les données de cet appareil (copie de secours locale gardée, copie iCloud vidée aussi). Avec un
// compte, l'appelant détache d'abord l'appareil (accountForgetDevice) : rien n'est supprimé du compte.
function wipeLocalData() {
  // Copie de secours sans les mensurations : la confirmation promet leur effacement
  try { const { bodyMeasures, ...rest } = data; localStorage.setItem(BACKUP_KEY, JSON.stringify(rest)); } catch {}
  if (activeSession) endSession();
  defiCancelReminders();           // rappels des défis effacés avec eux
  data = freshData();
  resetSelections();
  Native.eraseCloudOnNextSave();   // app iOS : la copie iCloud est vidée elle aussi
  vaultReset();                    // coffre à photos refermé et vidé, clé retirée du trousseau iCloud (js/data/photo-vault.js)
  if (typeof coachPosterForgetDevice === 'function') coachPosterForgetDevice();   // affiche du coach : réglages et photo d'origine
  save();
}

// Ce que « Supprimer toutes les données » efface en plus (photos : seulement là où elles existent)
function wipedExtras() { return photosAllowedHere() ? t('settings.wipedMeasuresPhotos') : t('settings.wipedMeasures'); }

// Écran Réglages, sur le modèle des Réglages d'iOS : Compte, Entraînement, Sons et vibrations, Apparence,
// Social et coach, Connexions (Strava, js/features/strava-ui.js), Données, Aide. Apparence › Design (couleur et icône de l'app) : js/features/design-ui.js. Les groupes propres à l'app iOS (Services Apple) suivent
// la section la plus proche ; absents dans le navigateur. Une icône par ligne dans un carré de couleur (cellIco,
// js/ui/forms.js) : chaque symbole a un seul sens dans tout l'écran ; la Silhouette montre le personnage choisi.
function renderSettings() {
  const nSess = (data.history || []).length;
  const soundOn = data.soundOn !== false;
  return `
    <div class="view settings-view view--grouped">
      ${navBar({ title: t('settings.title') })}
      <div class="scr">
${renderAccountGroup()}
${renderAccessSettingsGroup()}

        <div class="group-title">${t('settings.groupTraining')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="setting-rest">
            ${cellIco('timer', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('settings.defaultRest')}</span></span>
            <span class="cell__value num">${fmtRest(data.defaultRest)}</span>
            ${icon('chevron.right', 16)}
          </button>
          <button class="cell cell--nav" data-action="setting-weekly-goal">
            ${cellIco('target', 'green')}
            <span class="cell__body"><span class="cell__title">${t('settings.goal')}</span>
              <span class="cell__sub">${t('settings.goalSub')}</span></span>
            <span class="cell__value num">${data.weeklyGoal ? t('settings.goalPerWeek', { n: String(data.weeklyGoal) }) : t('settings.goalAutoShort', { n: String(weeklyGoal()) })}</span>
            ${icon('chevron.right', 16)}
          </button>
          <div class="cell cell--ctl">
            ${cellIco('scalemass', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('settings.unit')}</span></span>
            <div class="segmented seg-sm" role="group" aria-label="${t('settings.unitAria')}">
              ${['kg', 'lbs'].map(u => `<button class="segmented__btn ${data.unit === u ? 'segmented__btn--active' : ''}" aria-pressed="${data.unit === u}" data-action="setting-unit" data-val="${u}">${u}</button>`).join('')}
            </div>
          </div>
          ${renderBodyWeightSetting()}
          ${strengthSexSettingHtml()}
          ${profileAgeHeightHtml()}
          <button class="cell" data-action="setting-rir" role="switch" aria-checked="${rirShown()}">
            ${cellIco('gauge', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('settings.rir')}</span>
              <span class="cell__sub">${t('settings.rirSub')}</span></span>
            ${switchHtml(rirShown())}
          </button>
          <button class="cell" data-action="setting-record" role="switch" aria-checked="${headRecordShown()}">
            ${cellIco('medal', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('settings.record')}</span>
              <span class="cell__sub">${t('settings.recordSub')}</span></span>
            ${switchHtml(headRecordShown())}
          </button>
        </div>

        <div class="group-title">${t('settings.groupSound')}</div>
        <div class="group">
          <button class="cell" data-action="setting-sound" role="switch" aria-checked="${soundOn}">
            ${cellIco('speaker.wave.2', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.sounds')}</span></span>
            ${switchHtml(soundOn)}
          </button>
          ${soundOn ? `<div class="cell cell--ctl">
            ${cellIco('slider.horizontal.3', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.volume')}</span></span>
            <div class="segmented seg-sm" role="group" aria-label="${t('settings.volumeAria')}">
              ${[['bas', t('settings.volLow')], ['normal', t('settings.volNormal')], ['fort', t('settings.volHigh')]].map(([v, l]) =>
                `<button class="segmented__btn ${data.soundLevel === v ? 'segmented__btn--active' : ''}" aria-pressed="${data.soundLevel === v}" data-action="setting-sound-level" data-val="${v}">${l}</button>`).join('')}
            </div>
          </div>` : ''}
          ${soundOn && Native.sound.canDuck ? `<button class="cell" data-action="setting-duck" role="switch" aria-checked="${data.duckMusic !== false}">
            ${cellIco('music.down', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.duck')}</span>
              <span class="cell__sub">${t('settings.duckSub')}</span></span>
            ${switchHtml(data.duckMusic !== false)}
          </button>` : ''}
          <button class="cell" data-action="setting-vibrate" role="switch" aria-checked="${data.vibrateOn !== false}">
            ${cellIco('iphone.radiowaves', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.vibrations')}</span></span>
            ${switchHtml(data.vibrateOn !== false)}
          </button>
        </div>
        <div class="group-foot">${t('settings.soundFoot')}</div>
        ${soundOn || Native.sound.canDuck ? `<div class="group-title">${t('settings.testSound')}</div>
        <div class="group">` : ''}
          ${soundOn ? `<button class="cell cell--action" data-action="sound-test-rest">
            ${cellIco('play', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.testRest')}</span></span>
          </button>` : ''}
          ${soundOn ? `<button class="cell cell--action" data-action="sound-test-pitch">
            ${cellIco('music', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.testPitch')}</span>
              <span class="cell__sub">${t('settings.testPitchSub')}</span></span>
            <span class="cell__value pitch-steps" aria-hidden="true">${PITCH_TEST.map((_, i) => `<span class="pitch-steps__n">${i + 1}</span>`).join(' · ')}</span>
          </button>` : ''}
          ${Native.sound.canDuck ? `<button class="cell cell--action" data-action="sound-diagnostics" aria-expanded="false" aria-controls="sound-diag">
            ${cellIco('waveform', 'sable')}
            <span class="cell__body"><span class="cell__title">${t('settings.soundDiag')}</span>
              ${Native.sound.canSelfTest ? `<span class="cell__sub">${t('settings.soundDiagSub')}</span>` : ''}</span>
          </button>
          <div class="sound-diag" id="sound-diag" hidden></div>` : ''}
        ${soundOn || Native.sound.canDuck ? '</div>' : ''}
        ${soundOn ? `<div class="group-foot">${Native.sound.canDuck ? t('settings.soundHelpDiag') : t('settings.soundHelp')}</div>` : ''}
${renderAppleServicesGroup(switchHtml)}

        <div class="group-title">${t('settings.groupAppearance')}</div>
        <div class="group">
          <div class="cell cell--ctl">
            ${cellIco('circle.lefthalf.filled', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('settings.theme')}</span></span>
            <div class="segmented seg-sm" role="group" aria-label="${t('settings.theme')}">
              ${[['auto', t('common.langAuto')], ['light', t('settings.themeLight')], ['dark', t('settings.themeDark')]].map(([v, l]) =>
                `<button class="segmented__btn ${themePref() === v ? 'segmented__btn--active' : ''}" aria-pressed="${themePref() === v}" data-action="set-theme" data-val="${v}">${l}</button>`).join('')}
            </div>
          </div>
          <div class="cell cell--ctl">
            ${cellIco('globe', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('common.language')}</span></span>
            <div class="segmented seg-sm" role="group" aria-label="${t('common.language')}">
              ${[['auto', t('common.langAuto')], ['fr', t('common.langFr')], ['en', t('common.langEn')]].map(([v, l]) =>
                `<button class="segmented__btn ${langPref() === v ? 'segmented__btn--active' : ''}" aria-pressed="${langPref() === v}" data-action="set-lang" data-val="${v}"${v === 'auto' ? '' : ` lang="${v}"`}>${l}</button>`).join('')}
            </div>
          </div>
          <button class="cell cell--nav" data-action="go-design">
            ${cellIco('paintpalette', 'blue')}
            <span class="cell__body"><span class="cell__title">${t('design.title')}</span>
              <span class="cell__sub">${Native.isNative && appIconState.supported ? t('settings.designSubIcon') : t('design.colorTitle')}</span></span>
            <span class="cell__value">${designLabel(designAccent(data))}</span>
            ${icon('chevron.right', 16)}
          </button>
          <div class="cell cell--ctl">
            ${silhouetteIcoHtml()}
            <span class="cell__body"><span class="cell__title">${t('settings.silhouette')}</span>
              <span class="cell__sub">${t('settings.silhouetteSub')}</span></span>
            ${silhouetteSegmentedHtml()}
          </div>
          <button class="cell" data-action="setting-recap-card" role="switch" aria-checked="${data.recapCardOff !== true}">
            ${cellIco('calendar', 'green')}
            <span class="cell__body"><span class="cell__title">${t('settings.recapCard')}</span>
              <span class="cell__sub">${t('settings.recapCardSub')}</span></span>
            ${switchHtml(data.recapCardOff !== true)}
          </button>${defiList(data).length || defiList(data, { ended: true }).length ? `
          <button class="cell" data-action="setting-defis-recap" role="switch" aria-checked="${defisRecapOn(data)}">
            ${cellIco('flag', 'green')}
            <span class="cell__body"><span class="cell__title">${t('settings.defisRecap')}</span>
              <span class="cell__sub">${t('settings.defisRecapSub')}</span></span>
            ${switchHtml(defisRecapOn(data))}
          </button>` : ''}
        </div>
${renderCoachSettingsGroup()}
${renderConnectionsGroup()}
${planAliasesSettingsHtml()}

        <div class="group-title">${t('settings.groupData')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="go-trash">
            ${cellIco('trash', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('trash.title')}</span></span>
            ${trashCount() ? `<span class="cell__value num">${trashCount()}</span>` : ''}
            ${icon('chevron.right', 16)}
          </button>
          <button class="cell cell--nav" data-action="go-backup">
            ${cellIco('archivebox', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('settings.backup')}</span></span>
            ${backupCellValue()}
            ${icon('chevron.right', 16)}
          </button>
          <button class="cell cell--action" data-action="import-other-app">
            ${cellIco('square.and.arrow.down', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('settings.importStrongHevy')}</span></span>
          </button>
        </div>
        <div class="group">
          <button class="cell cell--destructive" data-action="wipe-data"><span class="cell__title">${t('settings.wipeAll')}</span></button>
        </div>
        ${account.user ? `<div class="group-foot">${t('settings.wipeFoot', { phone: thisPhone() })}</div>` : ''}

        <div class="group-title">${t('settings.groupHelp')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="go-guide">${cellIco('questionmark.circle', 'blue')}<span class="cell__body"><span class="cell__title">${t('settings.guide')}</span></span>${icon('chevron.right', 16)}</button>
          <button class="cell cell--action" data-action="tour-replay">${cellIco('hand.tap', 'blue')}<span class="cell__body"><span class="cell__title">${t('settings.tourReplay')}</span><span class="cell__sub">${t('settings.tourReplaySub')}</span></span></button>
          <div class="cell">
            ${cellIco('info.circle', 'gray')}
            <span class="cell__body"><span class="cell__title">MDLF Training<span id="appVersion"></span></span>
              <span class="cell__sub">${t('settings.sessionsSaved', { n: String(nSess) })}</span></span>
          </div>
          ${Native.isNative
            ? `<button class="cell cell--action" data-action="live-update-check">${cellIco('arrow.down.circle', 'gray')}<span class="cell__body"><span class="cell__title">${t('settings.checkUpdate')}</span>
                 <span class="cell__sub">${esc(liveUpdateLabel())}</span></span></button>`
            : `<button class="cell cell--action" data-action="force-update">${cellIco('arrow.down.circle', 'gray')}<span class="cell__body"><span class="cell__title">${t('settings.checkUpdate')}</span></span></button>`}
        </div>
        <div class="group-foot credit-foot">${BODY_PARTS_CREDIT.replace(/https:\/\/\S+/, u => u.replace(/[/.]/g, '$&<wbr>'))}</div>

        <div class="group-title">${t('settings.groupLegal')}</div>
        <div class="group">
          ${SETTINGS_LEGAL_PAGES.map(([page, label, ico]) => `<button class="cell cell--nav" data-action="open-legal" data-page="${page}">
            ${cellIco(ico, 'gray')}<span class="cell__body"><span class="cell__title">${label}</span></span>${icon('chevron.right', 16)}</button>`).join('')}
        </div>
        <div class="group-foot">${PT.legalFoot()}</div>

      </div>
    </div>`;
}

// Apparence › Silhouette : le personnage maison choisi (corps gris, vue de face) à la place du symbole
function silhouetteIcoHtml() {
  return `<span class="set-ico set-ico--body" aria-hidden="true"><img src="${bodyImgUrl(bodySilhouette(), 'front', 'base')}" alt="" decoding="async"></span>`;
}

// Âge et taille, facultatifs, à côté du poids et du sexe : ils servent seulement à proposer des objectifs de nutrition
// (feuille Objectifs du jour, js/data/diet-estimate.js) et restent sur l'iPhone (SYNC_LOCAL_ONLY, pas dans la copie
// iCloud, comme le poids), ce que dit le sous-titre. Demande de Maxence du 16/11 : « un truc qui calcule automatiquement »
function profileAge(d = data) { return Number.isInteger(d.birthYear) ? new Date().getFullYear() - d.birthYear : null; }
function profileAgeHeightHtml() {
  const age = profileAge(), cm = data.heightCm;
  const cell = (action, ico, title, value, spoken) => `<button class="cell cell--nav" data-action="${action}">
            ${cellIco(ico, 'gray')}
            <span class="cell__body"><span class="cell__title">${title}</span>
              <span class="cell__sub">${t('settings.optionalStays', { phone: thisPhone() })}</span></span>
            <span class="cell__value num"${value ? '' : ` aria-label="${t('settings.notSet')}"`}>${value ? esc(value) : '—'}</span>
            ${icon('chevron.right', 16)}
          </button>`;
  return cell('set-profile-age', 'birthday', t('settings.age'), age ? t('settings.ageValue', { age: String(age) }) : '') + cell('set-profile-height', 'ruler', t('settings.height'), cm ? `${fmtNum(cm)} cm` : '');
}
// Saisie d'un nombre du profil ; champ vidé : effacé (facultatif)
// Refus dit sous le champ, fenêtre ouverte avec la valeur tapée (panel du 20/11). round : « 175,5 » accepté et arrondi
// à l'entier (taille), dit sous sa ligne des Réglages (settingsRowNote) ; sinon un nombre entier est demandé (âge)
async function askProfileNumber({ title, message, messageXl, value, unit, min, max, round = false, row = '' }) {
  const read = raw => { const v = num(raw, min - 0.5, max + 0.49, !round); return v === null ? null : Math.round(v); };
  const validate = raw => (String(raw).trim() === '' || read(raw) !== null ? null : fieldNumMsg(title, min, max, !round, unit));   // taille : « 175,5 » accepté (arrondi), donc pas « nombre entier »
  const raw = await dialog({ title, message, messageXl, input: { value, unit, decimal: round, validate },
    actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('common.ok'), style: 'preferred' }] });
  if (raw === null) return undefined;
  if (String(raw).trim() === '') return null;
  const v = read(raw);
  if (round && num(raw, -Infinity, Infinity) !== v) profileRowNote = { row, msg: t('settings.roundedTo', { v: String(v), unit }) };
  return v;
}
// Message posé sous une ligne des Réglages après son enregistrement (« Arrondi à 176 cm ») : la ligne revient à l'écran,
// sa valeur est brièvement surlignée (fond teinté, sans lueur), le message ne cache rien (panel du 20/11, t2)
let profileRowNote = null;
function settingsRowNote() {
  const n = profileRowNote;
  profileRowNote = null;
  const cell = n && document.querySelector(`.settings-view [data-action="${n.row}"]`);
  if (!cell) return;
  // Zone role=status posée vide, puis remplie : VoiceOver lit le texte ajouté ; elle reste jusqu'au toucher suivant
  // (panel controle-champs t5 : « Arrondi à 176 cm » restait sous la fenêtre du poids ouverte ensuite)
  const p = document.createElement('p');
  p.className = 'field-note-ok'; p.setAttribute('role', 'status');
  cell.after(p);
  // (les clics de la fenêtre qui se ferme, juste après, ne comptent pas)
  const shown = Date.now();
  const drop = () => { if (Date.now() - shown < 400) return; p.remove(); document.removeEventListener('click', drop, true); };
  document.addEventListener('click', drop, true);
  setTimeout(() => { p.textContent = n.msg; }, 60);
  cell.classList.add('cell--flash');
  cell.scrollIntoView({ block: 'center' });
  setTimeout(() => cell.classList.remove('cell--flash'), 1600);
}

// Entraînement › Poids du corps : la pesée de Santé quand elle est activée (app iOS, js/features/apple-services.js),
// sinon le poids saisi dans l'app
function renderBodyWeightSetting() {
  if (Native.isNative && data.healthOn === true) return renderBodyWeightCell();
  return `<button class="cell cell--nav" data-action="set-body-weight">
            ${cellIco('bathroom.scale', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('settings.bodyWeight')}</span>
              <span class="cell__sub">${t('settings.bodyWeightSub')}</span></span>
            <span class="cell__value num"${data.bodyWeightKg ? '' : ` aria-label="${t('settings.notSet')}"`}>${data.bodyWeightKg ? `${fmtW(data.bodyWeightKg)} ${unitLbl()}` : '—'}</span>
            ${icon('chevron.right', 16)}
          </button>`;
}

// ── Sauvegarde ──────────────────────────────────────────────

// Sans compte, l'export est la seule copie hors de l'appareil : « jamais » ou plus de 14 jours devient
// un avertissement (orange). Avec un compte, les séances sont déjà dessus : jamais d'alerte.
function exportStale(d = data, hasAccount = !!account.user, now = Date.now()) {
  if (hasAccount) return false;
  return !d.lastExport || now - d.lastExport > 14 * 86400000;
}

// En rouge seulement s'il y a de quoi perdre : sauvegarde en retard ET au moins 3 séances (même seuil que la carte de
// l'accueil, BACKUP_CARD_MIN_SESSIONS). Avant, « Jamais » s'affichait en rouge dès l'installation et faisait croire à une
// erreur alors que la sauvegarde est facultative (panel du 26/11) ; sinon, gris secondaire
function exportAlarm(d = data) { return exportStale(d) && (d.history || []).length >= BACKUP_CARD_MIN_SESSIONS; }
// Valeur de la cellule « Sauvegarde » des Réglages : date du dernier export (rouge si en retard avec des séances, sans compte)
function backupCellValue() {
  const last = data.lastExport;
  if (account.user && !last) return '';
  const txt = last ? agoText(last) : t('settings.never');
  return `<span class="cell__value ${exportAlarm() ? 'txt-warn' : ''}">${txt.charAt(0).toUpperCase()}${txt.slice(1)}</span>`;
}

// Réglages › Données › Sauvegarde : où sont les données, export et import
function renderBackup() {
  const last = data.lastExport;
  const stale = exportAlarm();
  const lead = account.user
    ? t('settings.backupLeadAccount', { phone: thisPhone() })
    : t('settings.backupLeadLocal', { phone: thisPhone() });
  return `
    <div class="view backup-view view--grouped">
      ${navBar({ title: t('settings.backup') })}
      <div class="scr">
        <div class="group-foot group-lead">${lead}</div>
        <div class="group">
          <button class="cell cell--action" data-action="export"><span class="cell__title">${t('settings.exportData')}</span></button>
          <button class="cell cell--action" data-action="import"><span class="cell__title">${account.user ? t('settings.importExportFile') : t('settings.importBackup')}</span></button>
          <div class="cell">
            <span class="cell__body"><span class="cell__title ${stale ? 'txt-warn' : ''}" id="lastExportTxt">${t('settings.lastExportLine', { label: lastExportLabel(), when: last ? agoText(last) : t('settings.neverLower') })}</span></span>
          </div>
        </div>
        <div class="group-foot">${account.user
          ? t('settings.exportFootAccount')
          : t('settings.exportFootLocal')} ${photosAllowedHere() ? t('settings.exportFootPhotos', { phone: thisPhone() }) : t('settings.exportFootMeasures')}</div>
        <div class="group">
          <button class="cell cell--action" data-action="export-csv"><span class="cell__body"><span class="cell__title">${t('settings.exportCsv')}</span><span class="cell__sub">${t('settings.exportCsvSub')}</span></span></button>
        </div>
        <div class="group-foot">${t('settings.exportCsvFoot')}</div>
        <div class="group">
          <button class="cell cell--action" data-action="import-other-app"><span class="cell__body"><span class="cell__title">${t('settings.importOtherApp')}</span><span class="cell__sub">${t('settings.importOtherAppSub')}</span></span></button>
        </div>
        <div class="group-foot">${t('settings.importOtherAppFoot')}</div>
      </div>
    </div>`;
}

// Crédit de l'atlas du personnage (fiche exercice, img/body2/) : texte exact demandé par la licence CC BY 4.0 de
// BodyParts3D (mdlf-perso/sources/bodyparts3d/LICENCE.md), aussi dans mentions-legales.html
const BODY_PARTS_CREDIT = t('settings.bodyPartsCredit');

// Version affichée dans À propos : lue dans le nom du cache du service worker (ppl-vNN)
function fillAppVersion() {
  const el = $('#appVersion');
  if (!el || !window.caches) return;
  caches.keys().then(keys => {
    const v = keys.map(k => (k.match(/v(\d+)$/) || [])[1]).filter(Boolean).map(Number).sort((a, b) => b - a)[0];
    if (v && $('#appVersion')) $('#appVersion').textContent = ` · v${v}`;
  }).catch(() => {});
}

function refreshLastExport() {
  const el = $('#lastExportTxt');
  if (el) { el.textContent = t('settings.lastExportLine', { label: lastExportLabel(), when: t('settings.agoToday') }); el.classList.remove('txt-warn'); }
}

// Carte de l'accueil « Sauvegarde tes séances » (backupCardShown, js/data/backup.js) : après 3 séances sans compte ni
// sauvegarde récente. Même gabarit que la carte du compte (titre, action, croix) ; jamais en même temps qu'elle
// (js/features/dashboard.js). Le bouton propose les deux moyens : un compte (si l'app en a) ou un fichier.
function backupHomeCard() {
  let closedAt = null;
  try { closedAt = Number(localStorage.getItem(BACKUP_CARD_KEY)) || null; } catch { /* stockage indisponible : carte montrée */ }
  if (!backupCardShown({ sessions: (data.history || []).length, ready: !accountAvailable() || account.ready,
    signedIn: !!account.user, hadAccount: !!syncOwner(), stale: exportStale(), closedAt })) return '';
  return `
    <section class="home-card account-card backup-card" aria-labelledby="backupCardTitle">
      <div class="account-card__text">
        <h2 class="account-card__title" id="backupCardTitle">${t('settings.backupCardTitle')}</h2>
        <p class="account-card__sub">${t('settings.backupCardSub', { phone: thisPhone() })}</p>
      </div>
      <button class="account-card__btn" data-action="backup-card-open">${t('settings.backupCardBtn')}</button>
      <button class="account-card__close" data-action="backup-card-close" aria-label="${t('common.close')}">${icon('xmark', 16)}</button>
    </section>`;
}

// Avec un compte, « sauvegarde » désigne le compte : le fichier s'appelle export
function lastExportLabel() { return account.user ? t('settings.lastExport') : t('settings.lastBackup'); }

// Sélections des écrans rattachées à la donnée remplacée : reprises sur le programme actif
function resetSelections() {
  addCat = firstSession();
}

// Fichier choisi dans « Importer une sauvegarde » : résultat affiché, « Annuler » pendant 6 s
function importFile(text) {
  const r = importText(text);
  if (!r.ok) {
    if (r.reason === 'invalid') showToast(t('settings.importInvalid'), { error: true });
    return;
  }
  if (r.theme) applyTheme(r.theme);
  resetSelections();
  render();
  showToast(t('settings.importDone', { sessions: t('common.sessions', { n: String(r.count) }), skipped: r.skipped ? t('settings.importSkipped', { n: String(r.skipped) }) : '' }), {
    action: t('common.cancel'), duration: IMPORT_UNDO_MS,
    onAction: () => {
      undoImport(r.previous);
      resetSelections();
      render(); showToast(t('settings.importUndone'));
    },
  });
}

// Bouton des Réglages en haut à droite, le même sur Entraînement et Programme : toujours la roue.
// Une icône = un sens (docs/ERGONOMIE.md) : l'avatar mène à Mon profil, et seulement sur Social.
function settingsButtonHtml() {
  return `<button class="navbar__icon" data-action="go-settings" aria-label="${t('settings.title')}">${icon('gear', 24)}</button>`;
}

// ── Actions ─────────────────────────────────────────────────
registerActions({
  'set-profile-age': async () => {
    const v = await askProfileNumber({ title: t('settings.age'), message: t('settings.ageMsg', { phone: thisPhone() }),
      messageXl: t('settings.ageMsgXl'), value: profileAge() ? String(profileAge()) : '', unit: t('settings.unitYears'), min: 10, max: 110 });
    if (v === undefined) return;
    if (v === null) delete data.birthYear; else data.birthYear = new Date().getFullYear() - v;
    save(); render();
  },
  'set-profile-height': async () => {
    const v = await askProfileNumber({ title: t('settings.height'), message: t('settings.heightMsg', { phone: thisPhone() }),
      messageXl: t('settings.heightMsgXl'),
      value: data.heightCm ? String(data.heightCm) : '', unit: 'cm', min: 100, max: 250, round: true, row: 'set-profile-height' });
    if (v === undefined) return;
    if (v === null) delete data.heightCm; else data.heightCm = v;
    save(); render(); settingsRowNote();
  },
  'go-settings': () => {
    navigate('settings');
  },
  'go-backup': () => {
    navigate('backup');
  },
  'set-theme': (e, el) => {
    setThemePref(el.dataset.val); render();
  },
  // Langue (js/core/i18n.js) : gardée sur l'appareil, puis l'app recharge pour relire tous ses textes dans la nouvelle langue
  'set-lang': (e, el) => {
    const v = el.dataset.val;
    if (v === langPref() || !['auto', ...LANGS].includes(v)) return;
    setLangPref(v);
    if (pickLang(v) === LANG) { render(); return; }   // même langue au bout du compte (Auto sur un téléphone déjà dans cette langue)
    save();
    location.reload();
  },
  'setting-unit': (e, el) => {
    data.unit = el.dataset.val; save(); render();
  },
  'set-silhouette': (e, el) => {
    if (!SILHOUETTES.some(([v]) => v === el.dataset.val)) return;
    data.silhouette = el.dataset.val; save(); render();
  },
  'setting-sound': () => {
    data.soundOn = !data.soundOn; save(); render();
  },
  'setting-sound-level': (e, el) => {
    if (!(el.dataset.val in SOUND_LEVELS)) return;
    data.soundLevel = el.dataset.val; save(); render();
    playMelody('restGo');   // on entend tout de suite le nouveau volume
  },
  'setting-duck': () => {
    data.duckMusic = data.duckMusic === false; save(); render();
  },
  // Séquence réelle de fin de repos (3-2-1 puis GO) ; coquilles 68 et 69, l'état affiché par le
  // diagnostic (sound-diagnostic.js) est relu après le GO s'il est ouvert
  'sound-test-rest': async () => {
    await testRestEndSound();
    if (!$('#sound-diag')?.hidden && !Native.sound.canSelfTest) showSoundDiagnostics();
  },
  // Quatre bips de 440 à 1320 Hz ; le numéro du bip en cours s'allume (on dit jusqu'où on entend)
  'sound-test-pitch': async (e, el) => {
    const steps = el.querySelectorAll('.pitch-steps__n');
    steps.forEach(n => n.classList.remove('pitch-steps__n--on'));
    await testPitches(i => steps[i]?.classList.add('pitch-steps__n--on'));
  },
  'setting-vibrate': () => {
    data.vibrateOn = !data.vibrateOn; save(); render();
  },
  'setting-rir': () => {
    data.rirOn = !rirShown(); save(); render();
  },
  'setting-record': () => {
    data.recordOn = !headRecordShown(); save(); render();
  },
  'setting-rest': async () => {
    const v = await askNumber({ title: t('settings.defaultRest'), message: t('settings.defaultRestMsg'), value: data.defaultRest, unit: 's', min: 10, max: 600 });
    if (v !== null) { data.defaultRest = v; save(); render(); }
  },
  // Objectif de séances par semaine (carte « Cette semaine » de l'accueil) : « Auto » suit le nombre de séances du programme
  'setting-weekly-goal': async () => {
    const auto = Math.min(7, Math.max(1, sessionKeys().length));
    const choice = await dialog({ type: 'sheet', title: t('settings.goalTitle'), message: t('settings.goalMsg'), actions: [
      { label: t('settings.goalAuto', { n: String(auto) }), value: 'auto', style: data.weeklyGoal ? '' : 'preferred' },
      ...[2, 3, 4, 5, 6].map(n => ({ label: t('common.sessions', { n: String(n) }), value: String(n), style: data.weeklyGoal === n ? 'preferred' : '' })),
      { label: t('common.cancel'), style: 'cancel' },
    ] });
    if (!choice) return;
    if (choice === 'auto') delete data.weeklyGoal; else data.weeklyGoal = parseInt(choice, 10);
    save(); render();
  },
  'wipe-data': async () => {
    if (!(await confirmSheet(t('settings.wipeQ'), account.user ? t('settings.wipeMsgAccount', { extras: wipedExtras(), phone: thisPhone() }) : t('settings.wipeMsgLocal', { extras: wipedExtras(), phone: thisPhone() }), t('trash.deleteAll')))) return;
    const n = (data.history || []).length;
    // Compte : dernière sauvegarde tentée avant d'effacer ; on ne promet que ce qui est vraiment dessus
    if (account.user) await syncNow();
    const pending = account.user ? accountPendingCount(account.user.id) : n;
    const lost = !account.user
      ? t('settings.wipeLostLocal', { n: String(n) })
      : pending
        ? t('settings.wipeLostPending', { n: String(pending), offline: account.error === 'offline' ? t('settings.wipeOffline') : '' })
        : t('settings.wipeLostAccount', { n: String(n), phone: thisPhone() });
    if (!(await dialog({ title: t('settings.wipeConfirmQ'), message: lost,
      actions: [{ label: t('common.cancel'), value: false, style: 'cancel' }, { label: account.user && pending ? t('settings.deleteAnyway') : t('common.delete'), value: true, style: 'destructive' }] }))) return;
    await accountForgetDevice();   // même déconnecté : l'état du dernier compte est oublié, le compte garde tout
    wipeLocalData();
    render(); showToast(t('settings.dataDeleted'));
  },
  'open-legal': (e, el) => { window.open(LEGAL_URLS[el?.dataset.page] || LEGAL_URLS.mentions, '_blank'); },
  'force-update': async () => {
    await checkForUpdate();
  },
  'export': async () => {
    if (await exportData(themePref())) refreshLastExport();
  },
  'export-csv': async () => {
    if (await exportHistoryCsv() === 'empty') showToast(t('settings.nothingToExport'));
  },
  'backup-card-open': async () => {
    const choice = await dialog({ type: 'sheet', title: t('settings.backupSheetTitle'),
      message: accountAvailable() ? t('settings.backupSheetMsgAccount', { phone: newPhone() })
        : t('settings.backupSheetMsg'),
      actions: [
        ...(accountAvailable() ? [{ label: t('settings.createAccount'), value: 'account', style: 'preferred' }] : []),
        { label: t('settings.exportFile'), value: 'file', ...(accountAvailable() ? {} : { style: 'preferred' }) },
        { label: t('common.cancel'), style: 'cancel' },
      ] });
    if (choice === 'account') navigate('account');
    else if (choice === 'file' && await exportData(themePref())) { render(); showToast(t('settings.backupExported')); }
  },
  'backup-card-close': () => {
    try { localStorage.setItem(BACKUP_CARD_KEY, String(Date.now())); } catch { /* revient au prochain affichage */ }
    haptic(); render();
  },
  'import': async () => {
    if (!(await confirmSheet(t('settings.importQ'), account.user ? t('settings.importMsgAccount') : t('settings.importMsgLocal'), t('settings.chooseFile'), false))) return;
    const inp = document.createElement('input');
    inp.type  = 'file'; inp.accept = '.json,application/json';
    inp.onchange = ev => {
      const file = ev.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = re => importFile(String(re.target.result));
      reader.readAsText(file);
    };
    inp.click();
  },
});

