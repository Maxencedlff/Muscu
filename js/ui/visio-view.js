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
  min: '<path d="m6 9 6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
};
function visioIcon(name) {
  return `<svg class="vcall__ico" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">${VISIO_ICONS[name]}</svg>`;
}

// Message au centre de l'écran selon l'instantané ; '' quand l'image de l'autre suffit
function visioVeilText(st, name, asCoach = false) {
  if (st.phase === 'media') return 'Accès à la caméra et au micro…';
  if (st.phase === 'joining') return 'Connexion…';
  if (st.phase === 'waiting') return `En attente de ${name}…`;
  if (st.phase === 'connecting') return 'Connexion…';
  if (st.phase === 'reconnecting') return 'Connexion perdue, reconnexion…';
  if (st.phase === 'ended') return visioEndText(st.reason, asCoach);
  if (st.remoteAway) return `${name} a quitté l'app un instant. L'image reviendra à son retour.`;
  if (!st.remoteCam) return `${name} a coupé sa caméra`;
  return '';
}

// Monte l'écran dans root. opts : { name, asCoach, canFlip, onHangup, onReport, onBlock, canBlock, onMinimize }.
// Renvoie { attach(call), update(st), note(text), minimize(on), minimized(), destroy() }.
//
// Réduire (04/12/2026, « compliqué de revenir sur l'appel si on quitte l'écran d'appel ») : l'écran d'appel se cache
// sans rien couper (caméra, micro, liaison et son de l'autre continuent : l'élément vidéo reste dans la page, seulement
// invisible), l'app ou le site redevient utilisable, et une barre verte « Appel en cours · 2:14  Revenir » reste en haut
// de tous les écrans. Un toucher (au clic, jamais au pointerdown) rouvre l'appel.
function visioViewMount(root, opts) {
  const name = opts.name || 'l\'autre';
  root.classList.add('vcall');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', `Appel vidéo avec ${name}`);
  root.innerHTML = `
    <video class="vcall__remote" autoplay playsinline aria-label="Vidéo de ${esc(name)}"></video>
    <div class="vcall__veil" role="status" aria-live="polite"></div>
    <button class="vcall__min" data-v="min" aria-label="Réduire l'appel (il continue)">${visioIcon('min')}</button>
    <div class="vcall__top">
      <span class="vcall__dot" aria-hidden="true"></span>
      <span class="vcall__who"><span class="vcall__name">${esc(name)}</span><span class="vcall__status"><span class="vcall__live-txt">En appel</span><span class="vcall__clock num" aria-hidden="true"></span></span></span>
    </div>
    <video class="vcall__self" autoplay playsinline muted aria-label="Ta vidéo"></video>
    <div class="vcall__note" role="status" aria-live="polite" hidden></div>
    <div class="vcall__bar">
      <button class="vcall__btn" data-v="mic" aria-pressed="false" aria-label="Couper le micro">${visioIcon('mic')}<span class="vcall__lbl" aria-hidden="true">Micro</span></button>
      <button class="vcall__btn" data-v="cam" aria-pressed="false" aria-label="Couper la caméra">${visioIcon('cam')}<span class="vcall__lbl" aria-hidden="true">Caméra</span></button>
      <button class="vcall__btn" data-v="flip" aria-label="Changer de caméra">${visioIcon('flip')}<span class="vcall__lbl" aria-hidden="true">Retourner</span></button>
      <button class="vcall__btn" data-v="more" aria-haspopup="menu" aria-expanded="false" aria-label="Plus d'options">${visioIcon('more')}<span class="vcall__lbl" aria-hidden="true">Plus</span></button>
      <button class="vcall__btn vcall__btn--end" data-v="end" aria-label="Raccrocher">${visioIcon('end')}<span class="vcall__lbl" aria-hidden="true">Raccrocher</span></button>
    </div>
    <div class="vcall__menu" role="menu" hidden>
      <button class="vcall__item" role="menuitem" data-v="report">Signaler ${esc(name)}</button>
      ${opts.canBlock === false ? '' : `<button class="vcall__item vcall__item--danger" role="menuitem" data-v="block">Bloquer ${esc(name)}</button>`}
      <button class="vcall__item" role="menuitem" data-v="menu-close">Annuler</button>
    </div>`;
  const q = s => root.querySelector(s);
  const remoteV = q('.vcall__remote'), selfV = q('.vcall__self'), veil = q('.vcall__veil'), menu = q('.vcall__menu');
  let last = null, call = null, clockTimer = null, noteTimer = null, back = null;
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
    else if (v === 'min') { setMenu(false); api.minimize(true); }
    else if (v === 'report') { setMenu(false); opts.onReport?.(); }
    else if (v === 'block') { setMenu(false); opts.onBlock?.(); }
  });
  root.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    ev.stopPropagation();
    if (!menu.hidden) setMenu(false); else if (last?.phase !== 'ended') api.minimize(true);
  });

  // Son de l'autre : lecture demandée explicitement (autoplay seul ne suffit pas toujours dans la vue web d'iOS) ; refusée
  // faute de geste (règle d'autolecture), elle est relancée au toucher suivant dans l'écran d'appel, jamais au pointerdown
  function playRemote() {
    remoteV.muted = false;
    const p = remoteV.play?.();
    if (p?.catch) p.catch(() => { root.addEventListener('click', () => { if (remoteV.paused) remoteV.play?.().catch(() => {}); }, { once: true }); });
  }
  const tick = () => {
    if (!last) return;
    q('.vcall__clock').textContent = visioClock(last);
    if (back) back.querySelector('.vcall-return__txt').textContent = visioReturnText(last);
  };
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
        if (rs && remoteV.srcObject !== rs) { remoteV.srcObject = rs; playRemote(); }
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
      if (st.limitSoon && !warned.limit) { warned.limit = true; api.note('Plus que 10 minutes : un appel dure 90 minutes au plus.', 15000); }
      if (st.turnLast && !warned.turn) { warned.turn = true; api.note('Limite mensuelle des appels vidéo atteinte : l\'appel peut se couper d\'ici 20 minutes.', 15000); }
      veil.textContent = text;
      veil.hidden = !text;
      root.classList.toggle('vcall--veiled', !!text && st.phase !== 'live');
      q('.vcall__live-txt').textContent = st.phase === 'ended' ? 'Appel terminé' : st.phase === 'live' ? 'En appel' : 'Appel vidéo';
      const mic = q('[data-v="mic"]'), cam = q('[data-v="cam"]');
      mic.setAttribute('aria-pressed', String(!st.mic));
      mic.innerHTML = `${visioIcon(st.mic ? 'mic' : 'micOff')}<span class="vcall__lbl" aria-hidden="true">${st.mic ? 'Micro' : 'Micro coupé'}</span>`;
      cam.setAttribute('aria-pressed', String(!st.cam));
      cam.disabled = !st.hasCam;
      cam.innerHTML = `${visioIcon(st.cam ? 'cam' : 'camOff')}<span class="vcall__lbl" aria-hidden="true">${st.cam ? 'Caméra' : 'Caméra coupée'}</span>`;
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
    // Réduire (true) ou rouvrir (false) l'écran d'appel ; rien de l'appel n'est touché
    minimize(on) {
      if (!!on === !!back) return;
      if (on) {
        back = document.createElement('div');
        back.className = 'vcall-return';
        back.innerHTML = `<button class="vcall-return__btn" type="button" aria-label="Revenir à l'appel avec ${esc(name)}">
          <span class="vcall__dot" aria-hidden="true"></span><span class="vcall-return__txt num"></span><span class="vcall-return__go">Revenir</span></button>`;
        back.querySelector('button').addEventListener('click', () => api.minimize(false));
        document.body.appendChild(back);
        document.documentElement.classList.add('vcall-away');
        root.classList.add('vcall--mini');
        root.setAttribute('aria-hidden', 'true');
        tick();
      } else {
        back.remove();
        back = null;
        document.documentElement.classList.remove('vcall-away');
        root.classList.remove('vcall--mini');
        root.removeAttribute('aria-hidden');
        if (last) api.update(last);
        q('[data-v="end"]')?.focus();
      }
      opts.onMinimize?.(!!on);
    },
    minimized() { return !!back; },
    destroy() {
      clearInterval(clockTimer); clearTimeout(noteTimer);
      if (back) { back.remove(); back = null; document.documentElement.classList.remove('vcall-away'); }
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
      <span class="vring__sub">t'appelle en vidéo</span>
      <span class="vring__note" role="status" aria-live="polite" hidden></span>
    </div>
    <div class="vring__bar">
      <button class="vring__btn vring__btn--no" data-r="no">${visioIcon('end')}<span>Refuser</span></button>
      <button class="vring__btn vring__btn--yes" data-r="yes">${visioIcon('cam')}<span>Répondre</span></button>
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
