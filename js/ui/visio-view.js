// ═══════════════════════════════════════════════════════════
//  Écran d'appel vidéo, commun à l'app et au site du coach (docs/VISIO.md) : vidéo de l'autre en plein écran, petite
//  vignette de soi, couper le micro, couper la caméra, changer de caméra, raccrocher, menu Signaler / Bloquer, et un
//  bandeau « En appel » toujours visible (règle 2.5.14 d'Apple : on sait qu'on est filmé). Écran toujours sombre
//  (vidéo), couleurs des tokens --visio-* (css/base.css dans l'app, coach-web/css/desk.css sur le site).
//  Sans logique d'appel : visioViewMount reçoit l'appel ouvert par js/data/visio-rtc.js et ses instantanés.
// ═══════════════════════════════════════════════════════════
'use strict';

// Icônes de l'écran d'appel (traits de 2 px, style SF Symbols), en ligne : le site n'a pas le sprite de l'app
const VISIO_ICONS = {
  mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  micOff: '<path d="M15 9.3V6a3 3 0 0 0-5.7-1.3M9 9v3a3 3 0 0 0 4.9 2.3M5 11a7 7 0 0 0 11.3 5.5M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18"/>',
  cam: '<rect x="3" y="7" width="12" height="10" rx="2"/><path d="m15 11 6-3v8l-6-3"/>',
  camOff: '<path d="M9 7h4a2 2 0 0 1 2 2v2l6-3v8M15 15v0a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2M3 3l18 18"/>',
  flip: '<path d="M4 9h3l2-3h6l2 3h3v10H4Z"/><path d="M9.5 13.5a2.5 2.5 0 0 1 4.6-1.4M14.5 13.5a2.5 2.5 0 0 1-4.6 1.4M14 10.5v2h-2M10 16.5v-2h2"/>',
  end: '<path d="M3 14.5c5-4.7 13-4.7 18 0l-2.4 2.6-3.6-1.7v-2.6a12 12 0 0 0-6 0v2.6l-3.6 1.7Z"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
};
function visioIcon(name) {
  return `<svg class="vcall__ico" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">${VISIO_ICONS[name]}</svg>`;
}

// Message au centre de l'écran selon l'instantané ; '' quand l'image de l'autre suffit
function visioVeilText(st, name, asCoach = false) {
  if (st.phase === 'media') return t('visio.veilMedia');
  if (st.phase === 'joining') return t('visio.veilConnecting');
  if (st.phase === 'waiting') return t('visio.veilWaiting', { name });
  if (st.phase === 'connecting') return t('visio.veilConnecting');
  if (st.phase === 'reconnecting') return t('visio.veilReconnecting');
  if (st.phase === 'ended') return visioEndText(st.reason, asCoach);
  if (st.remoteAway) return t('visio.veilAway', { name });
  if (!st.remoteCam) return t('visio.veilCamOff', { name });
  return '';
}

// Monte l'écran dans root. opts : { name, asCoach, canFlip, onHangup, onReport, onBlock, canBlock }. Renvoie { update(st, streams), destroy() }.
function visioViewMount(root, opts) {
  const name = opts.name || t('visio.theOther');
  root.classList.add('vcall');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('visio.callWith', { name }));
  root.innerHTML = `
    <video class="vcall__remote" autoplay playsinline aria-label="${esc(t('visio.videoOf', { name }))}"></video>
    <div class="vcall__veil" role="status" aria-live="polite"></div>
    <div class="vcall__top">
      <span class="vcall__dot" aria-hidden="true"></span>
      <span class="vcall__who"><span class="vcall__name">${esc(name)}</span><span class="vcall__status"><span class="vcall__live-txt">${t('visio.inCall')}</span><span class="vcall__clock num" aria-hidden="true"></span></span></span>
    </div>
    <video class="vcall__self" autoplay playsinline muted aria-label="${t('visio.yourVideo')}"></video>
    <div class="vcall__note" role="status" aria-live="polite" hidden></div>
    <div class="vcall__bar">
      <button class="vcall__btn" data-v="mic" aria-pressed="false" aria-label="${t('visio.muteMic')}">${visioIcon('mic')}<span class="vcall__lbl" aria-hidden="true">${t('visio.mic')}</span></button>
      <button class="vcall__btn" data-v="cam" aria-pressed="false" aria-label="${t('visio.camOffBtn')}">${visioIcon('cam')}<span class="vcall__lbl" aria-hidden="true">${t('visio.camera')}</span></button>
      <button class="vcall__btn" data-v="flip" aria-label="${t('visio.flipAria')}">${visioIcon('flip')}<span class="vcall__lbl" aria-hidden="true">${t('visio.flip')}</span></button>
      <button class="vcall__btn" data-v="more" aria-haspopup="menu" aria-expanded="false" aria-label="${t('visio.moreAria')}">${visioIcon('more')}<span class="vcall__lbl" aria-hidden="true">${t('visio.more')}</span></button>
      <button class="vcall__btn vcall__btn--end" data-v="end" aria-label="${t('visio.hangup')}">${visioIcon('end')}<span class="vcall__lbl" aria-hidden="true">${t('visio.hangup')}</span></button>
    </div>
    <div class="vcall__menu" role="menu" hidden>
      <button class="vcall__item" role="menuitem" data-v="report">${esc(t('chat.report', { name }))}</button>
      ${opts.canBlock === false ? '' : `<button class="vcall__item vcall__item--danger" role="menuitem" data-v="block">${esc(t('visio.block', { name }))}</button>`}
      <button class="vcall__item" role="menuitem" data-v="menu-close">${t('common.cancel')}</button>
    </div>`;
  const q = s => root.querySelector(s);
  const remoteV = q('.vcall__remote'), selfV = q('.vcall__self'), veil = q('.vcall__veil'), menu = q('.vcall__menu');
  let last = null, call = null, clockTimer = null, noteTimer = null;
  const warned = {};

  const setMenu = open => { menu.hidden = !open; q('[data-v="more"]').setAttribute('aria-expanded', String(open)); if (open) menu.querySelector('button')?.focus(); };
  root.addEventListener('click', ev => {
    const b = ev.target.closest('[data-v]');
    if (!b || !call) return;
    const v = b.dataset.v, st = call.state();
    if (v === 'mic') call.setMic(!st.mic);
    else if (v === 'cam') call.setCam(!st.cam);
    else if (v === 'flip') call.switchCamera();
    else if (v === 'more') setMenu(menu.hidden);
    else if (v === 'menu-close') setMenu(false);
    else if (v === 'end') opts.onHangup?.();
    else if (v === 'report') { setMenu(false); opts.onReport?.(); }
    else if (v === 'block') { setMenu(false); opts.onBlock?.(); }
  });
  root.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !menu.hidden) { ev.stopPropagation(); setMenu(false); } });

  const tick = () => { if (last) q('.vcall__clock').textContent = visioClock(last); };
  // Taille de la vidéo de l'autre connue (ou changée : caméra retournée) : cadrage revu
  remoteV.addEventListener('resize', () => { if (last) api.update(last); });
  remoteV.addEventListener('loadedmetadata', () => { if (last) api.update(last); });
  clockTimer = setInterval(tick, 1000);

  const api = {
    // Appel ouvert par visioCallOpen (boutons branchés dessus)
    attach(c) { call = c; },
    update(st) {
      last = st;
      if (call) {
        const ls = call.localStream(), rs = call.remoteStream();
        if (ls && selfV.srcObject !== ls) selfV.srcObject = ls;
        if (rs && remoteV.srcObject !== rs) remoteV.srcObject = rs;
      }
      root.dataset.phase = st.phase;
      // Vidéo en portrait (téléphone) sur un écran en paysage (ordinateur) : entière, sur fond noir, comme FaceTime sur
      // Mac ; sur un téléphone, toujours plein écran
      const rv = remoteV.videoWidth && remoteV.videoHeight ? remoteV.videoWidth / remoteV.videoHeight : 0;
      root.classList.toggle('vcall--fit', !!rv && rv < 1 && root.clientWidth > root.clientHeight);
      root.classList.toggle('vcall--front', st.facing !== 'environment');
      root.classList.toggle('vcall--nocam', !st.cam);
      const text = visioVeilText(st, name, opts.asCoach);
      // Avertissements une fois chacun : 80 minutes passées, plafond mensuel du relais atteint pendant l'appel
      if (st.limitSoon && !warned.limit) { warned.limit = true; api.note(t('visio.limitSoon'), 15000); }
      if (st.turnLast && !warned.turn) { warned.turn = true; api.note(t('visio.turnLast'), 15000); }
      veil.textContent = text;
      veil.hidden = !text;
      root.classList.toggle('vcall--veiled', !!text && st.phase !== 'live');
      q('.vcall__live-txt').textContent = st.phase === 'ended' ? t('visio.callOver') : st.phase === 'live' ? t('visio.inCall') : t('visio.call');
      const mic = q('[data-v="mic"]'), cam = q('[data-v="cam"]');
      mic.setAttribute('aria-pressed', String(!st.mic));
      mic.innerHTML = `${visioIcon(st.mic ? 'mic' : 'micOff')}<span class="vcall__lbl" aria-hidden="true">${st.mic ? t('visio.mic') : t('visio.micMuted')}</span>`;
      cam.setAttribute('aria-pressed', String(!st.cam));
      cam.disabled = !st.hasCam;
      cam.innerHTML = `${visioIcon(st.cam ? 'cam' : 'camOff')}<span class="vcall__lbl" aria-hidden="true">${st.cam ? t('visio.camera') : t('visio.cameraOff')}</span>`;
      q('[data-v="flip"]').hidden = !st.hasCam || !opts.canFlip;
      for (const b of root.querySelectorAll('.vcall__bar button:not([data-v="end"])')) if (st.phase === 'ended') b.disabled = true;
      tick();
    },
    // Petit message au-dessus des boutons, effacé au bout de 6 s (« Ta caméra a repris »)
    note(text, ms = 6000) {
      const n = q('.vcall__note');
      n.textContent = text; n.hidden = !text;
      clearTimeout(noteTimer);
      if (text) noteTimer = setTimeout(() => { n.hidden = true; }, ms);
    },
    destroy() {
      clearInterval(clockTimer); clearTimeout(noteTimer);
      for (const v of [remoteV, selfV]) { try { v.srcObject = null; } catch { /* déjà vide */ } }
      root.remove();
    },
  };
  return api;
}

// Appel qui sonne : nom, « t'appelle en vidéo », Refuser / Répondre. Renvoie { note(text), destroy() }.
function visioRingMount(root, { name, onAccept, onDecline }) {
  root.classList.add('vring');
  root.setAttribute('role', 'alertdialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'vring-title');
  root.innerHTML = `
    <div class="vring__who">
      <span class="vring__avatar" aria-hidden="true">${esc([...String(name || '?')][0].toUpperCase())}</span>
      <span class="vring__title" id="vring-title">${esc(name)}</span>
      <span class="vring__sub">${t('visio.ringSub')}</span>
      <span class="vring__note" role="status" aria-live="polite" hidden></span>
    </div>
    <div class="vring__bar">
      <button class="vring__btn vring__btn--no" data-r="no">${visioIcon('end')}<span>${t('visio.decline')}</span></button>
      <button class="vring__btn vring__btn--yes" data-r="yes">${visioIcon('cam')}<span>${t('visio.answer')}</span></button>
    </div>`;
  root.addEventListener('click', ev => {
    const b = ev.target.closest('[data-r]');
    if (!b) return;
    for (const x of root.querySelectorAll('button')) x.disabled = true;
    (b.dataset.r === 'yes' ? onAccept : onDecline)?.();
  });
  setTimeout(() => root.querySelector('[data-r="yes"]')?.focus(), 0);
  return {
    // Petit message sous le nom (site : sonnerie refusée par le navigateur)
    note(text) { const n = root.querySelector('.vring__note'); n.textContent = text || ''; n.hidden = !text; },
    destroy() { root.remove(); },
  };
}
