// ═══════════════════════════════════════════════════════════
//  Réglages › Sons › « Diagnostic du son » (app iOS seulement)
// ═══════════════════════════════════════════════════════════
'use strict';

// Coquille du 21/11/2026 et suivantes (Native.sound.canSelfTest) : le module natif joue un fichier son
// embarqué puis la vraie fin de repos, en mesurant le niveau qui sort de l'app (SoundPlugin.swift,
// selfTest). Le résultat s'affiche en clair (sortie, volume, niveau de chaque son) avec un verdict, et
// « Copier le diagnostic » met le détail technique dans le presse-papier, à coller dans un message.
// Coquilles 68 et 69 (diagnostics sans selfTest) : l'état du module en texte, comme avant.
// Navigateur et Android : la ligne n'existe pas (settings.js, Native.sound.canDuck).

// Sous ce pic (dBFS), rien d'audible n'est sorti : un bip au volume « Bas » culmine vers −10 dB
const SOUND_HEARD_DB = -50;

let soundDiagText = '';      // dernier diagnostic, pour « Copier le diagnostic »
let soundDiagRunning = false;

// Nom d'une sortie audio d'iOS (AVAudioSession.Port) en clair ; name : nom de l'appareil (AirPods…)
const SOUND_PORTS = {
  Speaker: t('snd.portSpeaker'), Receiver: t('snd.portReceiver'), Headphones: t('snd.portHeadphones'),
  BluetoothA2DPOutput: 'Bluetooth', BluetoothLE: 'Bluetooth', BluetoothHFP: t('snd.portBtCall'),
  AirPlay: 'AirPlay', CarAudio: 'CarPlay', HDMI: 'HDMI', USBAudio: 'USB', LineOut: t('snd.portLineOut'),
};
function soundOutputLabel(outputs) {
  if (!Array.isArray(outputs) || !outputs.length) return t('snd.noneOutput');
  return outputs.map(o => {
    const kind = SOUND_PORTS[o?.type];
    if (!kind) return String(o?.name || o?.type || '?');
    return o.type === 'Speaker' || o.type === 'Receiver' || !o?.name ? kind : `${kind} (${o.name})`;
  }).join(', ');
}

// « −12 dB » (vrai signe moins, arrondi au décibel)
function fmtDb(db) { return `${Math.round(db) < 0 ? '−' : ''}${Math.abs(Math.round(db))}\u00a0dB`; }

// Un son mesuré : joué si son pic dépasse SOUND_HEARD_DB ; buffers === 0 : le moteur n'a rien rendu du tout
function soundHeard(peakDb, buffers) {
  return buffers !== 0 && typeof peakDb === 'number' && peakDb > SOUND_HEARD_DB;
}

// Un son du test : la confirmation d'iOS l'emporte (played faux : rien n'est sorti, même si le mélangeur a rendu
// du son) ; joué par le repli ou le son système : seulement si iOS l'a accepté ; sinon le niveau mesuré
function soundStepHeard(s) {
  if (s.played === false) return false;
  if (s.via && s.via !== 'moteur') return s.played === true;
  return soundHeard(s.peakDb, s.buffers);
}

function soundIncidentTime(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) : '';
}

// Nom d'un son à l'écran : « GO » (nom interne du dernier bip de la fin de repos) devient « Bip de départ » (panel du
// 26/11 : « L'app n'a pas joué le GO », un mot anglais interne). Le texte copié pour le support garde le nom interne
// « Décompte 3 » (nom interne, js/core/haptics-audio.js) : dit dans la langue de l'app
const soundStepName = n => (n === 'GO' ? t('snd.startBeep') : /^Décompte \d$/.test(n) ? t('snd.countdown', { n: n.slice(-1) }) : n);
// « le décompte 1 et le bip de départ » : sons nommés dans une phrase
function soundNames(steps) {
  const names = steps.map(s => { const n = soundStepName(s.name); return t('snd.theName', { name: n.charAt(0).toLowerCase() + n.slice(1) }); });
  return names.length > 1 ? `${names.slice(0, -1).join(', ')}${t('snd.and')}${names.at(-1)}` : names[0] || '';
}

// Adresse du support (pages juridiques, Réglages) : écrite en tête du texte envoyé ou copié, la feuille de partage
// d'iOS ne sachant pas préremplir un destinataire
const SOUND_SUPPORT = 'contact@mdlf.app';
const SOUND_SEND = t('snd.send');
const SOUND_LOW_VOLUME = 0.5;   // sous 50 % : le premier conseil est de monter le volume
const SOUND_FOCUS = t('snd.focus');

// Conseil quand l'app joue bien, dans l'ordre du plus probable : volume s'il est bas (sous 50 %), mode
// Concentration, puis la sortie mesurée (haut-parleur, ou appareil qui prend le son). { action, help }
function soundPlayedAdvice(outputs, volume) {
  const o = Array.isArray(outputs) ? outputs[0] : null;
  const low = typeof volume === 'number' && volume < SOUND_LOW_VOLUME;
  let output;
  if (!o || o.type === 'Speaker') output = t('snd.outSpeaker');
  else if (o.type === 'Receiver') output = t('snd.outReceiver');
  else output = t('snd.outOther', { device: o.name || SOUND_PORTS[o.type] || t('snd.otherDevice') });
  return low
    ? { action: t('snd.raiseVolume'), help: `${SOUND_FOCUS} ${output} ${SOUND_SEND}` }
    : { action: SOUND_FOCUS, help: `${output} ${SOUND_SEND}` };
}

// Résultat de selfTest → { ok, title, detail, action, help, rows: [[libellé, valeur, joué ?]], text }.
// title : verdict ; action : la chose à faire, courte ; detail : d'où vient le problème (vide si le titre le dit
// déjà) ; help : comment faire et la suite. Vue simple : un son est « Joué » ou « Pas joué » ; les niveaux en dB,
// l'état du moteur et le mode silencieux estimé ne vont que dans le texte envoyé ou copié. ctx : réglages et
// autorisation des notifications, pour ce texte. Fonction pure (tests unitaires).
function soundDiagReport(res, ctx = {}) {
  const st = res?.before || {};
  const after = res?.after || {};
  const file = res?.file || {};
  const fileHeard = !!file.played && soundHeard(file.peakDb);
  const steps = (res?.steps || []).map(s => ({ ...s, heard: soundStepHeard(s) }));
  const missing = steps.filter(s => !s.heard);
  let ok = false, title, detail = t('snd.detailApp');
  let action = t('snd.actionRestart');
  let help = t('snd.helpClose', { send: SOUND_SEND });
  if (steps.length && !missing.length && fileHeard) {
    ok = true;
    title = t('snd.titleOk');
    detail = '';
    ({ action, help } = soundPlayedAdvice(st.outputs, st.outputVolume));
  } else if (!fileHeard && !steps.some(s => s.heard)) {
    title = t('snd.titleNone');
    detail = t('snd.detailNone');
  } else if (missing.length) {
    title = missing.length === steps.length ? t('snd.titleRest') : t('snd.titleMissing', { names: soundNames(missing) });
  } else {
    title = t('snd.titleFile');
    detail = t('snd.detailFile');
  }
  const lost = [...(fileHeard ? [] : [{ name: t('snd.recordedSound') }]), ...missing];
  const during = lost.length
    ? t(lost.length > 1 ? 'snd.notPlayedMany' : 'snd.notPlayedOne', { names: soundNames(lost) }).replace(/^./, c => c.toUpperCase())   // « Le bip de départ n'a pas été joué » (2e tour du 27/11)
    : t('snd.allPlayed');

  const vol = typeof st.outputVolume === 'number' ? t('snd.percent', { n: String(Math.round(st.outputVolume * 100)) }) : '?';
  const inc = st.lastIncident || after.lastIncident;
  const incident = inc ? (soundIncidentTime(inc.at) ? t('snd.incidentAt', { detail: inc.detail, time: soundIncidentTime(inc.at) }) : inc.detail) : t('snd.noIncident');
  const rows = [
    [t('snd.rowOutput'), soundOutputLabel(st.outputs)],
    [t('snd.rowVolume'), vol],
    // L'app joue en lecture (SoundPlugin.swift, .playback) : le bouton silencieux ne la coupe pas, quel que soit
    // l'état estimé (gardé dans la copie)
    [t('snd.rowSilent'), t('snd.silentNoEffect')],
    [t('snd.recordedSound'), t(fileHeard ? 'snd.played' : 'snd.notPlayed'), fileHeard],
    ...steps.map(s => [soundStepName(s.name), t(s.heard ? 'snd.played' : 'snd.notPlayed'), s.heard]),
    [t('snd.rowOtherApp'), t(st.otherAudioPlaying ? 'common.yes' : 'common.no')],
    // Ce test (sons perdus) d'un côté, ce qu'iOS a signalé avant lui de l'autre : « Aucun » à côté d'un GO raté
    // se lisait comme « rien ne cloche »
    [t('snd.rowDuring'), during, lost.length ? false : undefined],
    [t('snd.rowBefore'), incident],
  ];

  const yes = v => t(v === true ? 'snd.yesLow' : v === false ? 'snd.noLow' : 'snd.unknown');
  const cat = x => String(x || '?').replace('AVAudioSessionCategory', '').replace('AVAudioSessionMode', '');
  const session = x => t('snd.textSession', { cat: cat(x.category), mode: cat(x.mode), opts: (x.categoryOptions || []).join(', ') || t('snd.noOption'),
    active: yes(x.sessionActive), engine: yes(x.engineRunning) });
  const outputs = (st.outputs || []).map(o => t('snd.textPort', { type: o.type, name: o.name })).join(', ') || t('snd.noneOutputLow');
  const n = v => String(Math.round(v));   // nombres du texte technique écrits tels quels (« 1234 ms »)
  const lines = [
    t('snd.textHead', { date: new Date().toLocaleString(LOCALE), email: SOUND_SUPPORT }),
    t('snd.textVerdict', { title, detail: detail ? ` ${detail}` : '' }),
    t('snd.textTodo', { action, help }),
    t('snd.textDuring', { v: during }),
    t('snd.textOutput', { label: soundOutputLabel(st.outputs), raw: outputs }),
    t('snd.textVolume', { v: vol }),
    t('snd.textSilent', { mode: res?.silentMode || 'unknown', ms: n(res?.silentMs ?? -1) }),
    file.played ? t('snd.textFilePlayed', { peak: fmtDb(file.peakDb), avg: fmtDb(file.avgDb), ms: n(file.ms || 0) }) : t('snd.textFileNot', { err: file.error || '?' }),
    ...steps.map(s => t('snd.textStep', { name: s.name === 'GO' ? s.name : soundStepName(s.name), state: t(s.heard ? 'snd.playedLow' : 'snd.notPlayedLow'), peak: fmtDb(s.peakDb), rms: fmtDb(s.rmsDb),
      buffers: String(s.buffers), duck: yes(s.ducking), engine: yes(s.engineRunning), via: s.via || '?', played: yes(s.played) })),
    t('snd.textOther', { a: yes(st.otherAudioPlaying), b: yes(st.secondaryAudioShouldBeSilencedHint) }),
    t('snd.textSessionBefore', { s: session(st) }),
    t('snd.textSessionAfter', { s: session(after) }),
    t('snd.textRate', { v: String(st.sampleRate || '?') }),
    t('snd.textSettings', { on: yes(ctx.soundOn), level: ctx.soundLevel || '?', duck: yes(ctx.duckMusic) }),
    t('snd.textNotif', { v: ctx.notifications ?? '?' }),
    t('snd.textLastIncident', { v: inc ? `${inc.detail} (${inc.at})` : t('snd.noneLow') }),
  ];
  const journal = after.journal?.length ? after.journal : (st.journal || []);
  lines.push(t(journal.length ? 'snd.journal' : 'snd.journalEmpty'), ...journal.slice(-12));
  return { ok, title, detail, action, help, rows, text: lines.join('\n') };
}

// Coquilles 68 et 69 : état du module (diagnostics), dernier contrôle fait après un son, réglages
async function soundStateText() {
  const diag = await Native.sound.diagnostics();
  const perm = await Native.notificationPermission();
  const yes = v => t(v === true ? 'snd.yesLow' : v === false ? 'snd.noLow' : 'snd.unknown');
  const lines = [
    `${new Date().toLocaleString(LOCALE)}`,
    t('snd.stateSounds', { on: yes(data.soundOn !== false), level: data.soundLevel || 'fort', duck: yes(data.duckMusic !== false) }),
    t('snd.textNotif', { v: perm ?? t('snd.outsideApp') }),
  ];
  if (diag) {
    lines.push(t('snd.stateCategory', { v: `${String(diag.category || '?').replace('AVAudioSessionCategory', '')}${diag.duckOthers ? ' + duck' : ''}` }),
      t('snd.stateSession', { a: yes(diag.sessionActive), b: yes(diag.engineRunning), c: yes(diag.otherAudioPlaying) }));
  } else lines.push(t('snd.stateUnreadable'));
  if (lastSoundCheck) {
    // « joué » seulement si iOS l'a confirmé : la build 91 disait « joué » 3 s après l'arrêt du moteur, sans rien de sorti
    const c = lastSoundCheck;
    const state = !c.ok ? t('snd.stateBroken', { reasons: c.reasons.join(', ') })
      : c.played === true ? t(c.via === 'repli' ? 'snd.stateFallback' : 'snd.stateConfirmed')
        : t('snd.stateUnconfirmed');
    lines.push(t('snd.stateLast', { time: new Date(c.at).toLocaleTimeString(LOCALE), state }));
  }
  const journal = diag?.journal || [];
  lines.push(t(journal.length ? 'snd.journal' : 'snd.journalEmpty'), ...journal.slice(-12));
  return lines.join('\n');
}

function soundDiagCopyBtn() {
  return `<button class="btn btn--secondary btn--full sound-diag__copy" data-action="sound-diag-copy">${t('snd.copy')}</button>`;
}

// Bas du résultat : envoyer (feuille de partage d'iOS, texte rempli), copier, refaire le test
function soundDiagActions() {
  return `<div class="sound-diag__actions">
      <button class="btn btn--primary btn--full" data-action="sound-diag-send">${t('snd.sendBtn')}</button>
      ${soundDiagCopyBtn()}
      <button class="btn btn--secondary btn--full" data-action="sound-diagnostics">${t('snd.retry')}</button>
    </div>`;
}

// Pastille d'une ligne : coche verte (joué) ou croix rouge (pas joué) ; le mot à côté dit la même chose
function soundMark(ok) {
  return `<span class="sound-diag__mark sound-diag__mark--${ok ? 'ok' : 'bad'}" aria-hidden="true">${icon(ok ? 'checkmark' : 'xmark', 12)}</span>`;
}
// Pastille du verdict : haut-parleur orange quand l'app joue (rien n'est « réussi » pour qui n'entend rien), croix
// rouge sinon
function soundVerdictMark(ok) {
  return ok ? `<span class="sound-diag__mark sound-diag__mark--info" aria-hidden="true">${icon('speaker.wave.2', 12)}</span>` : soundMark(false);
}

// Ouvre la zone sous la ligne et lance le test (coquille récente) ou affiche l'état (68 et 69). Résultat :
// verdict en tête (amené à l'écran et lu par VoiceOver), consigne, une ligne par son, verdict rappelé
// au-dessus de « Copier le diagnostic ».
async function showSoundDiagnostics() {
  const box = $('#sound-diag');
  if (!box || soundDiagRunning) return;
  box.hidden = false;
  $('[data-action="sound-diagnostics"]')?.setAttribute('aria-expanded', 'true');
  if (!Native.sound.canSelfTest) {
    soundDiagText = await soundStateText();
    box.innerHTML = `<pre class="sound-diag__text" aria-live="polite">${esc(soundDiagText)}</pre>${soundDiagCopyBtn()}`;
    return;
  }
  soundDiagRunning = true;
  box.innerHTML = `<p class="sound-diag__status" role="status">${t('snd.running')}</p>`;
  try {
    const res = await runSoundSelfTest();
    if (!res) {
      soundDiagText = '';
      box.innerHTML = `<p class="sound-diag__status" role="status">${t('snd.failed')}</p>`;
      return;
    }
    const r = soundDiagReport(res, { soundOn: data.soundOn !== false, soundLevel: data.soundLevel || 'fort',
      duckMusic: data.duckMusic !== false, notifications: await Native.notificationPermission() });
    soundDiagText = r.text;
    // Pastille dans la ligne du titre seulement : explication et consigne prennent toute la largeur (texte agrandi)
    box.innerHTML = `<div class="sound-diag__verdict" tabindex="-1">
        <p class="sound-diag__title">${soundVerdictMark(r.ok)}<span>${esc(r.title)}</span></p>
        ${r.detail ? `<p class="sound-diag__detail">${esc(r.detail)}</p>` : ''}
        <p class="sound-diag__action">${esc(r.action)}</p>
        <p class="sound-diag__help">${esc(r.help)}</p>
      </div>
      <dl class="sound-diag__list">${r.rows.map(([k, v, ok]) =>
        `<div class="sound-diag__row"><dt>${esc(k)}</dt><dd${ok === false ? ' class="sound-diag__bad"' : ''}>${typeof ok === 'boolean' ? soundMark(ok) : ''}${esc(v)}</dd></div>`).join('')}</dl>
      <p class="sound-diag__recap">${soundVerdictMark(r.ok)}<span>${esc(r.title)}</span></p>
      ${soundDiagActions()}`;
    // Le verdict d'abord, sous la ligne « Diagnostic du son » qui le titre : la ligne est amenée juste sous la
    // barre de navigation (collante : sa hauteur, encoche et texte agrandi compris, sert de marge), et VoiceOver
    // lit le verdict
    const verdict = box.querySelector('.sound-diag__verdict');
    const head = $('.settings-view [data-action="sound-diagnostics"]') || verdict;
    head.style.scrollMarginTop = `${($('.navbar')?.offsetHeight || 0) + 8}px`;
    head.scrollIntoView({ block: 'start' });
    verdict.focus({ preventScroll: true });
  } finally {
    soundDiagRunning = false;
  }
}

// Texte agrandi : message court, sur une ligne, pour ne pas couvrir « Refaire le test » au-dessus de la barre d'onglets
function soundCopiedToast() {
  return t(document.documentElement.classList.contains('type-xl') ? 'snd.copiedShort' : 'snd.copiedLong');
}

registerActions({
  'sound-diagnostics': () => showSoundDiagnostics(),
  // Feuille de partage d'iOS (Messages, Mail…) avec le texte déjà rempli ; navigateur qui sait partager en repli,
  // sinon copie
  'sound-diag-send': async () => {
    if (!soundDiagText) return;
    const title = t('snd.shareTitle');
    if (Native.isNative) { if (await Native.shareText(soundDiagText, title) === 'failed') showToast(t('snd.sendFailed')); return; }
    if (navigator.share) { try { await navigator.share({ title, text: soundDiagText }); } catch { /* feuille fermée */ } return; }
    try { await navigator.clipboard.writeText(soundDiagText); showToast(soundCopiedToast()); } catch { /* rien */ }
  },
  'sound-diag-copy': async () => {
    if (!soundDiagText) return;
    try { await navigator.clipboard.writeText(soundDiagText); showToast(soundCopiedToast()); }
    catch { showToast(t('snd.copyFailed')); }
  },
});
