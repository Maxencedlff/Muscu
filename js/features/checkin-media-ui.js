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
const CKM_LABEL = { video: 'Vidéo', voice: 'Message vocal' };
const ckmItemLabel = m => `${CKM_LABEL[m.kind]}, ${ckmClock(m.durationMs)}`;
let ckmPreparing = false;   // vidéo choisie, en cours de réencodage par le module natif (quelques secondes)

// ── Rubrique du bilan ───────────────────────────────────────

// Une ligne par fichier joint : sorte et durée, « Retirer »
function ckmRowHtml(m) {
  const sub = m.sentAt ? `Jointe le ${esc(fmtDate(m.sentAt, 'short'))}` : 'Jointe';
  return `
          <div class="cell ckm-row">
            <span class="ckm-ico" aria-hidden="true">${icon(m.kind === 'video' ? 'video' : 'mic', 20)}</span>
            <span class="cell__body"><span class="cell__title">${CKM_LABEL[m.kind]} · <span class="num">${ckmClock(m.durationMs)}</span></span>
              <span class="cell__sub">${m.kind === 'video' ? sub : sub.replace('Jointe', 'Joint')}</span></span>
            <button class="cph-remove" data-action="ckm-remove" data-id="${esc(m.id)}" aria-label="Retirer : ${esc(m.kind === 'video' ? 'vidéo' : 'message vocal')} de ${esc(ckmSpoken(m.durationMs))}">Retirer</button>
          </div>`;
}
// Fichier supprimé par le coach : une ligne dans le bilan, pour que l'élève le sache (rien d'autre n'en reste)
function ckmRemovedHtml(x) {
  const what = x.kind === 'video' ? 'Supprimée' : 'Supprimé';
  return `
          <div class="cell ckm-row ckm-row--gone">
            <span class="ckm-ico" aria-hidden="true">${icon(x.kind === 'video' ? 'video' : 'mic', 20)}</span>
            <span class="cell__body"><span class="cell__title">${CKM_LABEL[x.kind]} · <span class="num">${ckmClock(x.durationMs)}</span></span>
              <span class="cell__sub">${what} par ${ckmWho()}${x.at ? ` le ${esc(fmtDate(x.at, 'short'))}` : ''}</span></span>
          </div>`;
}
const ckmRemovedOf = reqId => (ckmListed() ? (ckm.state.removed || []).filter(x => x.requestId === reqId) : []);

// Bouton « Ajouter » d'une sorte, ou rien (bilan plein pour elle)
function ckmAddHtml(req, kind) {
  const can = ckmCanAdd(req.id, kind);
  if (!can.ok) return can.why === 'too_many'
    ? `<div class="cell"><span class="cell__body"><span class="cell__sub">${kind === 'video' ? `${CKM_TOTAL} vidéos envoyées à ${ckmWho()} : retires-en une dans ${myCoachWord('Mon')} pour en joindre une autre.` : `${CKM_TOTAL} vocaux envoyés à ${ckmWho()} : retires-en un dans ${myCoachWord('Mon')} pour en joindre un autre.`}</span></span></div>` : '';
  const busy = ckm.busy === kind, prep = kind === 'video' && ckmPreparing;
  const label = prep ? 'Préparation de la vidéo…' : busy ? 'Envoi…' : kind === 'video' ? 'Ajouter une vidéo' : 'Ajouter un vocal';
  return `
          <button class="cell cell--action ckm-add" data-action="${kind === 'video' ? 'ckm-video' : 'ckm-voice'}" data-id="${esc(req.id)}" ${ckm.busy || ckmPreparing ? 'disabled' : ''}${busy || prep ? ' aria-busy="true"' : ''}>
            ${icon(kind === 'video' ? 'video' : 'mic', 20)}<span>${label}</span></button>`;
}
// Rubrique « Pour <coach> » de l'écran d'un bilan ouvert (avant le texte « ce que voit le coach »)
function ckmSectionHtml(req) {
  if (!account.user || !myCoach() || !req) return '';
  const who = ckmWho();
  const head = `<h2 class="group-title coach-title">Pour ${who}</h2>`;
  const mine = ckmListed() ? ckmOfRequest(ckm.state.media, req.id) : [];
  const note = txt => `${head}<div class="group"><div class="cell"><span class="cell__body"><span class="cell__sub">${txt}</span></span></div>${mine.map(ckmRowHtml).join('')}</div>`;
  // Rien de déjà joint et rien à proposer : la rubrique n'existe pas (navigateur, Android, serveur d'avant)
  if (!ckmNative() && !mine.length) return '';
  if (ckmAgeBlocked()) return mine.length ? note('Les vidéos et vocaux de bilan sont réservés aux 18 ans et plus. Tu peux retirer ce qui est déjà joint.') : '';
  if (!ckm.state) return ckm.missing ? '' : note(ckm.error === 'offline' ? 'Pas d\'Internet : la vidéo et le vocal s\'ajoutent avec du réseau.' : 'Chargement…');
  if (ckmDisabled()) return mine.length ? note('L\'ajout de vidéos et de vocaux est suspendu en ce moment. Tu peux retirer ce qui est déjà joint.') : '';
  if (!ckm.state.ready) return note(`${who} n'a pas encore activé la réception des photos et vidéos de bilan.`);
  const byKind = k => mine.filter(m => m.kind === k).map(ckmRowHtml).join('') + ckmRemovedOf(req.id).filter(x => x.kind === k).map(ckmRemovedHtml).join('');
  return `${head}
        <div class="group ckm-group">
          ${byKind('video')}${ckmAddHtml(req, 'video')}
          ${byKind('voice')}${ckmAddHtml(req, 'voice')}
        </div>
        <p class="group-foot">Une exécution à corriger, une question à l'oral : chiffrés sur ${thePhone()}, seul ${who} pourra les ouvrir, une fois ce bilan envoyé. Tu peux les retirer quand tu veux.</p>`;
}
// Bilan envoyé (ou en attente du réseau) : ce qui est joint, retirable
function ckmDoneHtml(req) {
  const mine = ckmListed() ? ckmOfRequest(ckm.state.media, req.id) : [], gone = ckmRemovedOf(req.id);
  if (!mine.length && !gone.length) return '';
  return `<h2 class="group-title">Joint au bilan</h2><div class="group">${mine.map(ckmRowHtml).join('')}${gone.map(ckmRemovedHtml).join('')}</div>
        <p class="group-foot">${ckmWho()} peut les ouvrir. Retirés, ils sont effacés de chez ${ckmWho()} et du serveur.</p>`;
}

// ── Avant de joindre : âge, clé du coach ────────────────────

async function ckmChecks() {
  if (ckmAgeBlocked()) { showToast(ckmErrorText('not_adult'), { error: true }); return false; }
  if (ckm.state && !ckm.state.adult) {
    const ok = await dialog({ title: 'As-tu 18 ans ou plus ?', message: 'Les photos, vidéos et vocaux de bilan sont réservés aux 18 ans et plus.',
      actions: [{ label: 'Non', style: 'cancel' }, { label: 'J\'ai 18 ans ou plus', value: true, style: 'preferred' }] });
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
    const ok = await dialog({ title: `La clé de ${myCoachWord('ton')} a changé`, message: `${myCoachWord('Ton')} a peut-être changé d'iPhone. Avant d'envoyer, vérifiez ensemble que son app montre ce code : ${code}.`,
      actions: [{ label: 'Annuler', style: 'cancel' }, { label: 'C\'est le même code', value: true, style: 'preferred' }] });
    if (!ok) return false;
    cphPinKey(key.public_key);
  }
  return true;
}

const CKM_ERRORS = {
  unavailable: 'Mets à jour l\'app pour joindre une vidéo ou un vocal.',
  not_adult: 'Les photos, vidéos et vocaux de bilan sont réservés aux 18 ans et plus.',
  disabled: 'L\'ajout de vidéos et de vocaux est suspendu en ce moment.',
  get not_ready() { return `${myCoachWord('Ton')} n'a pas encore activé la réception des photos et vidéos de bilan.`; },
  request_full: 'Ce bilan a déjà tout ce qu\'il peut recevoir : retires-en un pour en joindre un autre.',
  get too_many() { return `Limite atteinte chez ${myCoachWord('ton')} : retire d'anciens fichiers dans ${myCoachWord('Mon')} › Vidéos et vocaux.`; },
  get closed() { return `Ce bilan est envoyé ou fermé : rien ne peut plus y être joint.`; },
  too_long: 'Trop long : 60 secondes au plus pour une vidéo, 2 minutes pour un vocal.',
  too_short: 'Trop court : une seconde au moins.',
  too_big: 'Fichier trop lourd, même compressé. Choisis une vidéo plus courte.',
  unreadable: 'Ce fichier ne peut pas être envoyé. Réessaie, ou choisis-en un autre.',
  invalid_media: 'Ce fichier ne peut pas être envoyé.',
  not_uploaded: 'Envoi interrompu, rien n\'est resté sur le serveur. Réessaie.',
  denied_camera: 'L\'app n\'a pas accès à l\'appareil photo. Autorise-le dans Réglages › MDLF Training.',
  denied_mic: 'L\'app n\'a pas accès au micro. Autorise-le dans Réglages › MDLF Training.',
  failed: 'Enregistrement impossible. Réessaie.',
  busy_video: 'Une vidéo est déjà en préparation : patiente quelques secondes, puis réessaie.',
};
function ckmErrorText(kind) { return CKM_ERRORS[kind] || coachErrorText(kind); }

async function ckmAttachFlow(reqId, kind, file) {
  const r = await ckmAttach(reqId, kind, file);
  if (currentView() === 'checkin') { const y = window.scrollY; render(); window.scrollTo(0, y); }
  if (!r.ok) { showToast(ckmErrorText(r.kind), { error: true }); return false; }
  haptic('success');
  announce(kind === 'video' ? 'Vidéo jointe au bilan' : 'Vocal joint au bilan');
  showToast(kind === 'video' ? 'Vidéo jointe au bilan' : 'Vocal joint au bilan');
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
    const src = await dialog({ type: 'sheet', title: 'Ajouter une vidéo', message: '60 secondes au plus : une série, une exécution à corriger.',
      actions: [{ label: 'Filmer', value: 'camera' }, { label: 'Choisir dans Photos', value: 'library' }, { label: 'Annuler', style: 'cancel' }] });
    if (src !== 'camera' && src !== 'library') return;
    // Le module choisit puis réencode (quelques secondes, sans écran natif) : l'état est dit AVANT l'appel, bouton
    // occupé et annonce VoiceOver, pour que rien ne semble figé au retour du sélecteur
    ckmPreparing = true;
    ckmRepaintSection();
    announce('Préparation de la vidéo');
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
    ? `<video class="ckm-player" src="${esc(url)}" controls playsinline preload="metadata" aria-label="Ta vidéo, ${esc(ckmSpoken(file.durationMs))}"></video>`
    : `<audio class="ckm-audio" src="${esc(url)}" controls preload="metadata" aria-label="Ton message, ${esc(ckmSpoken(file.durationMs))}"></audio>`;
  let choice = null;
  const p = sheet({ title: kind === 'video' ? 'Ta vidéo' : 'Ton message', cancel: 'Annuler', confirm: '', body: `
    ${player}
    <p class="ckm-len num">${ckmClock(file.durationMs)}</p>
    <button class="btn btn--primary btn--full" data-ckmp="join">Joindre au bilan</button>
    <button class="btn btn--secondary btn--full ckm-gap" data-ckmp="again">${kind === 'video' ? 'Choisir une autre vidéo' : 'Refaire'}</button>
    <p class="mpick__foot">Chiffré${kind === 'video' ? 'e' : ''} sur ${thePhone()} avant l'envoi : seul ${who} pourra ${kind === 'video' ? 'la voir' : 'l\'écouter'}, une fois ce bilan envoyé. Sans la localisation ni aucune autre donnée du fichier. Tu pourras ${kind === 'video' ? 'la' : 'le'} retirer.</p>` });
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
  const p = sheet({ title: 'Message vocal', cancel: 'Annuler', confirm: '', body: `
    <div class="ckmv" data-phase="idle">
      <p class="ckmv__time num" aria-hidden="true">0:00 <span class="ckmv__max">/ ${ckmClock(maxS * 1000)}</span></p>
      <div class="ckmv__meter" aria-hidden="true">${bars}</div>
      <button class="ckmv__rec" data-ckmv="rec" aria-label="Enregistrer">${icon('mic', 30)}</button>
      <p class="ckmv__hint" role="status">Touche pour enregistrer, touche de nouveau pour arrêter. ${ckmClock(maxS * 1000)} au plus.</p>
      <div class="ckmv__after"></div>
    </div>` });
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  const $r = sel => root?.querySelector(sel);
  const paintTime = () => { const t = $r('.ckmv__time'); if (t) t.firstChild.textContent = `${ckmClock(Date.now() - st.t0)} `; };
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
      rec.setAttribute('aria-label', phase === 'rec' ? 'Arrêter l\'enregistrement' : 'Enregistrer');
      rec.disabled = phase === 'wait';
    }
    const hint = $r('.ckmv__hint');
    if (hint) hint.textContent = phase === 'rec' ? 'Enregistrement… touche pour arrêter.' : phase === 'done' ? `Message de ${ckmSpoken(st.file?.durationMs)}.` : phase === 'wait' ? 'Un instant…' : `Touche pour enregistrer, touche de nouveau pour arrêter. ${ckmClock(maxS * 1000)} au plus.`;
    const after = $r('.ckmv__after');
    if (after) after.innerHTML = phase === 'done' && st.file ? `
        <audio class="ckm-audio" src="${esc(NativeMedia.fileUrl(st.file.path))}" controls preload="metadata" aria-label="Réécouter ton message, ${esc(ckmSpoken(st.file.durationMs))}"></audio>
        <button class="btn btn--primary btn--full" data-ckmv="join">Joindre au bilan</button>
        <button class="btn btn--secondary btn--full ckm-gap" data-ckmv="redo">Refaire</button>
        <p class="mpick__foot">Chiffré sur ${thePhone()} avant l'envoi : seul ${ckmWho()} pourra l'écouter, une fois ce bilan envoyé. Tu pourras le retirer.</p>` : '';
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
    announce('Enregistrement');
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
    else if (a === 'redo') { if (st.file) NativeMedia.discard(st.file.path); st.file = null; root.querySelectorAll('.ckmv__bar').forEach(x => { x.dataset.h = '0'; }); const t = $r('.ckmv__time'); if (t) t.firstChild.textContent = '0:00 '; setPhase('idle'); $r('[data-ckmv="rec"]')?.focus(); }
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
  const what = m?.kind === 'voice' ? 'ce message vocal' : 'cette vidéo';
  if (!(await confirmSheet(`Retirer ${what} ?`, `${coachName() || myCoachWord('Ton')} ne pourra plus ${m?.kind === 'voice' ? 'l\'écouter' : 'la voir'}. ${m?.kind === 'voice' ? 'Il est effacé' : 'Elle est effacée'} du serveur.`, 'Retirer'))) return;
  const r = await ckmRemove(id);
  if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
  announce(m?.kind === 'voice' ? 'Vocal retiré' : 'Vidéo retirée');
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
            <span class="cell__body"><span class="cell__title">Vidéos et vocaux</span>
              <span class="cell__sub">${plural(n, 'fichier envoyé', 'fichiers envoyés')}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}
function renderCkmMine() {
  const head = navBar({ title: 'Vidéos et vocaux', large: false });
  const view = body => `<div class="view view--grouped ckm-mine-view">${head}<div class="scr">${body}</div></div>`;
  if (!account.user || !coachRole().hasCoach) return view('<div class="empty-note">Aucun fichier envoyé.</div>');
  if (!ckm.state) return view(ckm.error && !ckm.missing ? coachOfflineNote(ckm.error, 'Pas d\'Internet. Tes fichiers envoyés s\'afficheront avec du réseau.') : '<div class="empty-note">Chargement…</div>');
  const rows = ckm.state.media.map(ckmRowHtml).join('');
  return view(`
        ${coachTitle(`Avec ${ckmWho()}`)}
        <div class="group">${rows || '<div class="cell"><span class="cell__sub">Aucun fichier envoyé.</span></div>'}</div>
        <div class="group-foot">${ckmWho()} ne les voit que dans les bilans envoyés. Si tu quittes ${myCoachWord('ton')} ou supprimes ton compte, tout lui est retiré. Sinon, ils sont effacés avec le bilan, au plus tard 24 mois après.</div>`);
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
