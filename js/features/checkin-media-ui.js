// ═══════════════════════════════════════════════════════════
//  Vidéo et message vocal d'un bilan, écrans de l'élève (docs/BILANS_MEDIA.md). Données et chiffrement :
//  js/data/checkin-media.js ; module natif : NativeMedia (ios/App/App/CheckinMediaPlugin.swift).
//
//  - Dans l'écran du bilan (js/features/checkin-ui.js), rubrique « Pour <coach> » : « Ajouter une vidéo » (Filmer ou
//    Choisir dans Photos, 60 s au plus, découpe d'iOS au-delà) et « Ajouter un vocal » (2 min au plus). Avant de joindre :
//    regarder ou réécouter, refaire. « Joindre au bilan » chiffre et envoie ; la ligne du serveur est l'accord de
//    l'élève pour CE fichier (horodaté). Le coach ne le voit qu'une fois le bilan envoyé.
//  - Une fois joint, le fichier n'est lisible que par le coach (chiffré pour lui) : l'élève voit sa durée et peut le
//    retirer, avant ou après l'envoi du bilan, et depuis Mon coach › Vidéos et vocaux (`ckm-mine`).
//  - Vocal : toucher pour enregistrer, toucher pour arrêter (rien au pointerdown : un appui maintenu demanderait d'agir
//    au pointerdown, et un seul toucher suffit sur iOS) ; niveau du micro et durée affichés, dits par VoiceOver.
//  - Mêmes règles que les photos de bilan : 18 ans ou plus (déclaration unique), clé du coach retenue et alerte si elle
//    change, rien si la tranche d'âge d'Apple dit moins de 18 ans.
//  Tout texte venu du serveur passe par esc().
// ═══════════════════════════════════════════════════════════
'use strict';

const ckmWho = () => esc(coachName() || myCoachWord('ton'));
const CKM_LABEL = { video: t('media.video'), voice: t('media.voice') };
// Nom en tête de phrase : majuscule en anglais (« Your coach can open them »), le français ne change pas
const ckmCap = s => (isEn() && s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const ckmItemLabel = m => `${CKM_LABEL[m.kind]}, ${ckmClock(m.durationMs)}`;
let ckmPreparing = false;   // vidéo choisie, en cours de réencodage par le module natif (quelques secondes)

// ── Rubrique du bilan ───────────────────────────────────────

// Une ligne par fichier joint : sorte et durée, « Retirer »
function ckmRowHtml(m) {
  const video = m.kind === 'video', date = m.sentAt ? esc(fmtDate(m.sentAt, 'short')) : '';
  const sub = date ? t(video ? 'media.attachedVideoOn' : 'media.attachedVoiceOn', { date }) : t(video ? 'media.attachedVideo' : 'media.attachedVoice');
  return `
          <div class="cell ckm-row">
            <span class="ckm-ico" aria-hidden="true">${icon(m.kind === 'video' ? 'video' : 'mic', 20)}</span>
            <span class="cell__body"><span class="cell__title">${CKM_LABEL[m.kind]} · <span class="num">${ckmClock(m.durationMs)}</span></span>
              <span class="cell__sub">${sub}</span></span>
            <button class="cph-remove" data-action="ckm-remove" data-id="${esc(m.id)}" aria-label="${esc(t('media.removeAria', { what: t(video ? 'media.videoLower' : 'media.voiceLower'), len: ckmSpoken(m.durationMs) }))}">${t('media.remove')}</button>
          </div>`;
}
// Fichier supprimé par le coach : une ligne dans le bilan, pour que l'élève le sache (rien d'autre n'en reste)
function ckmRemovedHtml(x) {
  return `
          <div class="cell ckm-row ckm-row--gone">
            <span class="ckm-ico" aria-hidden="true">${icon(x.kind === 'video' ? 'video' : 'mic', 20)}</span>
            <span class="cell__body"><span class="cell__title">${CKM_LABEL[x.kind]} · <span class="num">${ckmClock(x.durationMs)}</span></span>
              <span class="cell__sub">${t('media.removedBy', { video: x.kind === 'video', who: ckmWho(), date: x.at ? esc(fmtDate(x.at, 'short')) : '' })}</span></span>
          </div>`;
}
const ckmRemovedOf = reqId => (ckmListed() ? (ckm.state.removed || []).filter(x => x.requestId === reqId) : []);

// Bouton « Ajouter » d'une sorte, ou rien (bilan plein pour elle)
function ckmAddHtml(req, kind) {
  const can = ckmCanAdd(req.id, kind);
  if (!can.ok) return can.why === 'too_many'
    ? `<div class="cell"><span class="cell__body"><span class="cell__sub">${t(kind === 'video' ? 'media.tooManyVideo' : 'media.tooManyVoice', { total: String(CKM_TOTAL), who: ckmWho(), mine: myCoachWord('Mon') })}</span></span></div>` : '';
  const busy = ckm.busy === kind, prep = kind === 'video' && ckmPreparing;
  const label = prep ? t('media.preparing') : busy ? t('checkin.sending') : kind === 'video' ? t('media.addVideo') : t('media.addVoice');
  return `
          <button class="cell cell--action ckm-add" data-action="${kind === 'video' ? 'ckm-video' : 'ckm-voice'}" data-id="${esc(req.id)}" ${ckm.busy || ckmPreparing ? 'disabled' : ''}${busy || prep ? ' aria-busy="true"' : ''}>
            ${icon(kind === 'video' ? 'video' : 'mic', 20)}<span>${label}</span></button>`;
}
// Rubrique « Pour <coach> » de l'écran d'un bilan ouvert (avant le texte « ce que voit le coach »)
function ckmSectionHtml(req) {
  if (!account.user || !myCoach() || !req) return '';
  const who = ckmWho();
  const head = `<h2 class="group-title coach-title">${t('media.forWho', { who })}</h2>`;
  const mine = ckmListed() ? ckmOfRequest(ckm.state.media, req.id) : [];
  const note = txt => `${head}<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${txt}</span></span></div>${mine.map(ckmRowHtml).join('')}</div>`;
  // Rien de déjà joint et rien à proposer : la rubrique n'existe pas (navigateur, Android, serveur d'avant)
  if (!ckmNative() && !mine.length) return '';
  if (ckmAgeBlocked()) return mine.length ? note(t('media.adultAttached')) : '';
  if (!ckm.state) return ckm.missing ? '' : note(ckm.error === 'offline' ? t('media.offline') : t('checkin.loading'));
  if (ckmDisabled()) return mine.length ? note(t('media.pausedAttached')) : '';
  if (!ckm.state.ready) return note(t('media.notReady', { who: ckmCap(who) }));
  const byKind = k => mine.filter(m => m.kind === k).map(ckmRowHtml).join('') + ckmRemovedOf(req.id).filter(x => x.kind === k).map(ckmRemovedHtml).join('');
  return `${head}
        <div class="group ckm-group">
          ${byKind('video')}${ckmAddHtml(req, 'video')}
          ${byKind('voice')}${ckmAddHtml(req, 'voice')}
        </div>
        <p class="group-foot">${t('media.sectionFoot', { phone: thePhone(), who })}</p>`;
}
// Bilan envoyé (ou en attente du réseau) : ce qui est joint, retirable
function ckmDoneHtml(req) {
  const mine = ckmListed() ? ckmOfRequest(ckm.state.media, req.id) : [], gone = ckmRemovedOf(req.id);
  if (!mine.length && !gone.length) return '';
  return `<h2 class="group-title">${t('media.attachedTitle')}</h2><div class="group">${mine.map(ckmRowHtml).join('')}${gone.map(ckmRemovedHtml).join('')}</div>
        <p class="group-foot">${t('media.doneFoot', { who: ckmCap(ckmWho()), whoIn: ckmWho() })}</p>`;
}

// ── Avant de joindre : âge, clé du coach ────────────────────

async function ckmChecks() {
  if (ckmAgeBlocked()) { showToast(ckmErrorText('not_adult'), { error: true }); return false; }
  if (ckm.state && !ckm.state.adult) {
    const ok = await dialog({ title: t('checkin.adultAsk'), message: t('media.adultOnly'),
      actions: [{ label: t('common.no'), style: 'cancel' }, { label: t('checkin.adultYes'), value: true, style: 'preferred' }] });
    if (!ok) return false;
    const r = await cphDeclareAdult();
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return false; }
    await ckmRefresh();
    if (!ckm.state?.adult) { showToast(ckmErrorText('server'), { error: true }); return false; }
  }
  // Même clé que les photos : si elle a changé depuis le dernier envoi, l'élève compare le code avec son coach d'abord
  const pin = typeof cphPinOf === 'function' ? cphPinOf() : null, key = ckm.state?.key;
  if (pin && key && pin !== key.public_key) {
    const code = await coachKeyCode(key.public_key);
    const ok = await dialog({ title: t('media.keyChangedTitle', { coach: myCoachWord('ton') }), message: t('media.keyChangedText', { coach: myCoachWord('Ton'), code }),
      actions: [{ label: t('common.cancel'), style: 'cancel' }, { label: t('media.sameCode'), value: true, style: 'preferred' }] });
    if (!ok) return false;
    cphPinKey(key.public_key);
  }
  return true;
}

const CKM_ERRORS = {
  unavailable: t('media.errUnavailable'),
  not_adult: t('media.adultOnly'),
  disabled: t('media.errDisabled'),
  get not_ready() { return t('media.notReady', { who: myCoachWord('Ton') }); },
  request_full: t('media.errRequestFull'),
  get too_many() { return t('media.errTooMany', { coach: myCoachWord('ton'), mine: myCoachWord('Mon') }); },
  closed: t('media.errClosed'),
  too_long: t('media.errTooLong'),
  too_short: t('media.errTooShort'),
  too_big: t('media.errTooBig'),
  unreadable: t('media.errUnreadable'),
  invalid_media: t('media.errInvalid'),
  not_uploaded: t('media.errNotUploaded'),
  denied_camera: t('media.errCamera'),
  denied_mic: t('media.errMic'),
  failed: t('media.errFailed'),
  busy_video: t('media.errBusyVideo'),
};
function ckmErrorText(kind) { return CKM_ERRORS[kind] || coachErrorText(kind); }

async function ckmAttachFlow(reqId, kind, file) {
  const r = await ckmAttach(reqId, kind, file);
  if (currentView() === 'checkin') { const y = window.scrollY; render(); window.scrollTo(0, y); }
  if (!r.ok) { showToast(ckmErrorText(r.kind), { error: true }); return false; }
  haptic('success');
  announce(t(kind === 'video' ? 'media.videoAttached' : 'media.voiceAttached'));
  showToast(t(kind === 'video' ? 'media.videoAttached' : 'media.voiceAttached'));
  return true;
}

// ── Vidéo ───────────────────────────────────────────────────

// Rubrique redessinée en place (bouton occupé), position de l'écran gardée
function ckmRepaintSection() {
  if (currentView() !== 'checkin') return;
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
async function ckmVideoFlow(reqId) {
  if (ckm.busy || ckmPreparing || !ckmCanAdd(reqId, 'video').ok) return;
  if (!(await ckmChecks())) return;
  let file = null;
  for (;;) {
    const src = await dialog({ type: 'sheet', title: t('media.addVideo'), message: t('media.videoSheetText'),
      actions: [{ label: t('media.film'), value: 'camera' }, { label: t('media.pickPhotos'), value: 'library' }, { label: t('common.cancel'), style: 'cancel' }] });
    if (src !== 'camera' && src !== 'library') return;
    // Le module choisit puis réencode (quelques secondes, sans écran natif) : l'état est dit AVANT l'appel, bouton
    // occupé et annonce VoiceOver, pour que rien ne semble figé au retour du sélecteur
    ckmPreparing = true;
    ckmRepaintSection();
    announce(t('media.preparingAnnounce'));
    let r;
    try { r = await NativeMedia.pickVideo({ source: src, maxSeconds: CKM_KINDS.video.maxMs / 1000 }); }
    finally { ckmPreparing = false; ckmRepaintSection(); }
    if (r?.canceled) continue;
    if (r?.busy) { showToast(ckmErrorText('busy_video'), { error: true }); return; }
    if (!r?.path) {
      showToast(ckmErrorText(r?.denied ? 'denied_camera' : r?.tooBig ? 'too_big' : r?.outdated ? 'unavailable' : 'failed'), { error: true });
      return;
    }
    file = r;
    const next = await ckmPreviewSheet('video', file);
    if (next === 'join') break;
    NativeMedia.discard(file.path);
    file = null;
    if (next !== 'again') return;
  }
  await ckmAttachFlow(reqId, 'video', file);
}

// Avant de joindre : la vidéo (ou le vocal) lu depuis le fichier temporaire de l'iPhone. → 'join' | 'again' | null
async function ckmPreviewSheet(kind, file) {
  const url = NativeMedia.fileUrl(file.path);
  const who = ckmWho();
  const player = kind === 'video'
    ? `<video class="ckm-player" src="${esc(url)}" controls playsinline preload="metadata" aria-label="${esc(t('media.yourVideoAria', { len: ckmSpoken(file.durationMs) }))}"></video>`
    : `<audio class="ckm-audio" src="${esc(url)}" controls preload="metadata" aria-label="${esc(t('media.yourVoiceAria', { len: ckmSpoken(file.durationMs) }))}"></audio>`;
  let choice = null;
  const p = sheet({ title: kind === 'video' ? t('media.yourVideo') : t('media.yourVoice'), cancel: t('common.cancel'), confirm: '', body: `
    ${player}
    <p class="ckm-len num">${ckmClock(file.durationMs)}</p>
    <button class="btn btn--primary btn--full" data-ckmp="join">${t('media.join')}</button>
    <button class="btn btn--secondary btn--full ckm-gap" data-ckmp="again">${kind === 'video' ? t('media.otherVideo') : t('media.redo')}</button>
    <p class="mpick__foot">${t(kind === 'video' ? 'media.previewFootVideo' : 'media.previewFootVoice', { phone: thePhone(), who })}</p>` });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  root?.addEventListener('click', e => {
    const b = e.target.closest('[data-ckmp]');
    if (!b) return;
    choice = b.dataset.ckmp;
    root.querySelectorAll('video, audio').forEach(m => { try { m.pause(); } catch { /* déjà arrêté */ } });
    root._close?.(choice);
  });
  const v = await p;
  return v === 'join' || v === 'again' ? v : choice;
}

// ── Vocal ───────────────────────────────────────────────────

// Feuille d'enregistrement : toucher pour enregistrer, toucher pour arrêter ; puis réécouter, refaire, joindre
async function ckmVoiceFlow(reqId) {
  if (ckm.busy || !ckmCanAdd(reqId, 'voice').ok) return;
  if (!(await ckmChecks())) return;
  const maxS = CKM_KINDS.voice.maxMs / 1000;
  const st = { phase: 'idle', file: null, t0: 0, timer: 0, level: 0 };
  const bars = Array.from({ length: 24 }, () => '<span class="ckmv__bar"></span>').join('');
  const p = sheet({ title: t('media.voice'), cancel: t('common.cancel'), confirm: '', body: `
    <div class="ckmv" data-phase="idle">
      <p class="ckmv__time num" aria-hidden="true">0:00 <span class="ckmv__max">/ ${ckmClock(maxS * 1000)}</span></p>
      <div class="ckmv__meter" aria-hidden="true">${bars}</div>
      <button class="ckmv__rec" data-ckmv="rec" aria-label="${t('media.record')}">${icon('mic', 30)}</button>
      <p class="ckmv__hint" role="status">${t('media.voiceHint', { max: ckmClock(maxS * 1000) })}</p>
      <div class="ckmv__after"></div>
    </div>` });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  const $r = sel => root?.querySelector(sel);
  const paintTime = () => { const el = $r('.ckmv__time'); if (el) el.firstChild.textContent = `${ckmClock(Date.now() - st.t0)} `; };
  const paintLevel = level => {
    const all = root?.querySelectorAll('.ckmv__bar');
    if (!all) return;
    // Barres qui défilent de droite à gauche : la plus récente à droite
    for (let i = 0; i < all.length - 1; i++) all[i].dataset.h = all[i + 1].dataset.h || '0';
    all[all.length - 1].dataset.h = String(Math.max(0, Math.min(10, Math.round(level * 10))));
  };
  const offLevel = NativeMedia.onLevel(level => { if (st.phase === 'rec') paintLevel(Number(level) || 0); });
  const offEnded = NativeMedia.onEnded(() => { if (st.phase === 'rec') stop(); });
  const setPhase = phase => {
    st.phase = phase;
    const v = $r('.ckmv');
    if (v) v.dataset.phase = phase;
    const rec = $r('[data-ckmv="rec"]');
    if (rec) {
      rec.hidden = phase === 'done';
      rec.innerHTML = icon(phase === 'rec' ? 'stop' : 'mic', 30);
      rec.setAttribute('aria-label', phase === 'rec' ? t('media.stopRecording') : t('media.record'));
      rec.disabled = phase === 'wait';
    }
    const hint = $r('.ckmv__hint');
    if (hint) hint.textContent = phase === 'rec' ? t('media.recordingHint') : phase === 'done' ? t('media.voiceLen', { len: ckmSpoken(st.file?.durationMs) }) : phase === 'wait' ? t('media.wait') : t('media.voiceHint', { max: ckmClock(maxS * 1000) });
    const after = $r('.ckmv__after');
    if (after) after.innerHTML = phase === 'done' && st.file ? `
        <audio class="ckm-audio" src="${esc(NativeMedia.fileUrl(st.file.path))}" controls preload="metadata" aria-label="${esc(t('media.replayAria', { len: ckmSpoken(st.file.durationMs) }))}"></audio>
        <button class="btn btn--primary btn--full" data-ckmv="join">${t('media.join')}</button>
        <button class="btn btn--secondary btn--full ckm-gap" data-ckmv="redo">${t('media.redo')}</button>
        <p class="mpick__foot">${t('media.voiceFoot', { phone: thePhone(), who: ckmWho() })}</p>` : '';
  };
  const start = async () => {
    setPhase('wait');
    const r = await NativeMedia.startVoice({ maxSeconds: maxS });
    if (!r?.started) {
      setPhase('idle');
      showToast(ckmErrorText(r?.denied ? 'denied_mic' : r?.outdated ? 'unavailable' : 'failed'), { error: true });
      return;
    }
    st.t0 = Date.now();
    setPhase('rec');
    announce(t('media.recording'));
    haptic();
    st.timer = setInterval(paintTime, 250);
  };
  async function stop() {
    clearInterval(st.timer);
    setPhase('wait');
    const r = await NativeMedia.stopVoice();
    if (!r?.path) { setPhase('idle'); showToast(ckmErrorText('failed'), { error: true }); return; }
    if (r.durationMs < CKM_MIN_MS) { NativeMedia.discard(r.path); setPhase('idle'); showToast(ckmErrorText('too_short'), { error: true }); return; }
    st.file = r;
    setPhase('done');
    haptic();
    $r('.ckm-audio')?.focus?.();
  }
  root?.addEventListener('click', async e => {
    const b = e.target.closest('[data-ckmv]');
    if (!b) return;
    const a = b.dataset.ckmv;
    if (a === 'rec') { if (st.phase === 'idle') await start(); else if (st.phase === 'rec') await stop(); }
    else if (a === 'redo') { if (st.file) NativeMedia.discard(st.file.path); st.file = null; root.querySelectorAll('.ckmv__bar').forEach(x => { x.dataset.h = '0'; }); const el = $r('.ckmv__time'); if (el) el.firstChild.textContent = '0:00 '; setPhase('idle'); $r('[data-ckmv="rec"]')?.focus(); }
    else if (a === 'join' && st.file) { const f = st.file; st.file = null; st.phase = 'joined'; root._close?.('join'); await ckmAttachFlow(reqId, 'voice', f); }
  });
  await p;
  // Feuille fermée (Annuler, glisser) : l'enregistrement s'arrête, rien n'est gardé
  clearInterval(st.timer);
  try { offLevel?.(); offEnded?.(); } catch { /* écouteurs déjà retirés */ }
  if (st.phase === 'rec' || st.phase === 'wait') NativeMedia.cancelVoice();
  if (st.file) NativeMedia.discard(st.file.path);
}

// ── Retrait ─────────────────────────────────────────────────

async function ckmRemoveFlow(id) {
  const m = ckm.state?.media.find(x => x.id === id);
  const voice = m?.kind === 'voice', who = coachName() || myCoachWord('Ton');
  if (!(await confirmSheet(t(voice ? 'media.removeVoiceTitle' : 'media.removeVideoTitle'), t(voice ? 'media.removeVoiceText' : 'media.removeVideoText', { who }), t('media.remove')))) return;
  const r = await ckmRemove(id);
  if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
  announce(t(m?.kind === 'voice' ? 'media.voiceRemoved' : 'media.videoRemoved'));
  if (['checkin', 'ckm-mine'].includes(currentView())) { const y = window.scrollY; render(); window.scrollTo(0, y); }
}

// ── Mon coach › Vidéos et vocaux ────────────────────────────

function ckmMineCellHtml() {
  const n = ckmListed() ? ckm.state.media.length : 0;
  if (!n) return '';
  return `
        <div class="group">
          <button class="cell cell--nav" data-action="ckm-open-mine">
            ${icon('video', 20)}
            <span class="cell__body"><span class="cell__title">${t('media.title')}</span>
              <span class="cell__sub">${t('media.filesSent', { n })}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}
function renderCkmMine() {
  const head = navBar({ title: t('media.title'), large: false });
  const view = body => `<div class="view view--grouped ckm-mine-view">${head}<div class="scr">${body}</div></div>`;
  if (!account.user || !coachRole().hasCoach) return view(`<div class="empty-note">${t('media.noFiles')}</div>`);
  if (!ckm.state) return view(ckm.error && !ckm.missing ? coachOfflineNote(ckm.error, t('media.mineOffline')) : `<div class="empty-note">${t('checkin.loading')}</div>`);
  const rows = ckm.state.media.map(ckmRowHtml).join('');
  return view(`
        ${coachTitle(t('media.withWho', { who: ckmWho() }))}
        <div class="group">${rows || `<div class="cell"><span class="cell__sub">${t('media.noFiles')}</span></div>`}</div>
        <div class="group-foot">${t('media.mineFoot', { who: ckmCap(ckmWho()), coach: myCoachWord('ton') })}</div>`);
}
SCREENS.set('ckm-mine', { render: () => renderCkmMine(), enter: () => { ckmRefresh(); } });

// ── Déclencheurs, actions ───────────────────────────────────

onCkmChange(() => {
  const v = currentView();
  if ((v === 'checkin' || v === 'ckm-mine') && !document.activeElement?.matches?.('.ck-view input, .ck-view textarea') && !document.querySelector('.sheet-root .ckmv, .sheet-root .ckm-player')) {
    const y = window.scrollY; render(); window.scrollTo(0, y);
  }
});
registerActions({
  'ckm-video': (e, el) => ckmVideoFlow(el.dataset.id),
  'ckm-voice': (e, el) => ckmVoiceFlow(el.dataset.id),
  'ckm-remove': (e, el) => ckmRemoveFlow(el.dataset.id),
  'ckm-open-mine': () => navigate('ckm-mine'),
});
