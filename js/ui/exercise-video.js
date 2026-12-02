// ═══════════════════════════════════════════════════════════
//  Lecteur des vidéos d'exercices (données : js/data/exercise-videos.js)
//  Fiche d'un exercice, dans « Comment faire » à la place du mannequin animé. Muette, en boucle, dans la
//  page (playsinline) ; rien n'est téléchargé avant que la vidéo soit à l'écran (preload="none", src posé
//  au montage) ; lecture automatique seulement si videoAutoplayAllowed(), sinon au toucher.
//  Sans vidéo de coach : animation 3D du personnage maison (js/data/exercise-anims.js), même lecteur, fichier de
//  l'app (lecture automatique sauf si l'iPhone demande de réduire les animations : affiche et ▶).
// ═══════════════════════════════════════════════════════════
'use strict';

function exerciseVideoHtml(name) {
  const v = exerciseVideo(name);
  if (!v) return exerciseAnimHtml(name);
  const what = t('lib2.videoOf', { name: exName(name), coach: v.coach });
  return `<figure class="exvideo" style="--ar:${(v.width / v.height).toFixed(4)}" data-coach="${esc(v.coach)}" data-what="${esc(what)}">
      <div class="exvideo__frame">
        <video class="exvideo__media" playsinline muted loop preload="none" disablepictureinpicture disableremoteplayback
               poster="${esc(v.poster)}" data-src="${esc(v.src)}" aria-hidden="true"></video>
        ${exvideoPosterHtml(v.poster)}${exvideoButtonHtml(what)}
      </div>
      <figcaption class="exvideo__credit">${esc(t('lib2.videoCredit', { coach: v.coach }))}</figcaption>
    </figure>`;
}

// Bouton du lecteur : ▶ au centre à l'arrêt ; en lecture, ❚❚ dans un coin, toujours visible (panel v4 t1 : le
// bouton devenait transparent, personne ne voyait qu'on pouvait arrêter l'animation). Toute l'image reste touchable.
// VoiceOver ne lit que ce bouton, nommé avec l'exercice (la vidéo lui est cachée).
function exvideoButtonHtml(what) {
  return `<button class="exvideo__play" data-action="exvideo-toggle" aria-label="${esc(t('lib2.play', { what }))}">
          <span class="exvideo__btn" aria-hidden="true">${icon('play', 26)}${icon('pause', 16)}</span>
        </button>`;
}

// Affiche en vraie image par-dessus la vidéo : jamais de carré noir tant que la vidéo n'a pas d'image (WebKit qui ne
// la lit pas, chargement lent, lecture refusée). Masquée dès que la lecture avance (exvideo--ready), gardée si elle échoue
function exvideoPosterHtml(src) {
  return src ? `<img class="exvideo__poster" src="${esc(src)}" alt="" decoding="async">` : '';
}

// Animation 3D (repli) : même figure, sans crédit ni légende (« Animation 3D » sous l'image n'apprenait rien,
// panel v4 t1) ; la ligne ne sert qu'en cas d'erreur. data-src* : H.264 puis VP9, choisi à la lecture
function exerciseAnimHtml(name) {
  const a = exerciseAnim(name);
  if (!a) return '';
  const what = t('lib2.animOf', { name: exName(name) });
  return `<figure class="exvideo exvideo--3d" style="--ar:${(a.width / a.height).toFixed(4)}" data-local="1" data-what="${esc(what)}">
      <div class="exvideo__frame">
        <video class="exvideo__media" playsinline muted loop preload="none" disablepictureinpicture disableremoteplayback
               poster="${esc(a.poster)}" data-src="${esc(a.sources[0].src)}"
               data-sources="${esc(JSON.stringify(a.sources))}" aria-hidden="true"></video>
        ${exvideoPosterHtml(a.poster)}${exvideoButtonHtml(what)}
      </div>
      <figcaption class="exvideo__credit" hidden></figcaption>
    </figure>`;
}

// Fichier lisible par ce navigateur : premier type reconnu (canPlayType), sinon le premier de la liste
function exvideoSource(video) {
  let list = [];
  try { list = JSON.parse(video.dataset.sources || '[]'); } catch { list = []; }
  const ok = list.find(s => s && typeof s.src === 'string' && video.canPlayType?.(s.type));
  return ok ? ok.src : video.dataset.src;
}

function exvideoPlay(fig) {
  const video = fig.querySelector('video');
  if (!video.getAttribute('src')) { video.src = exvideoSource(video); video.preload = 'auto'; }
  video.muted = true;
  const p = video.play();
  if (p?.catch) p.catch(() => exvideoState(fig));   // lecture refusée : le bouton reste, au toucher
}

// Bouton : ▶ et « Lire … » à l'arrêt ; ❚❚ dans le coin et « Mettre en pause … » pendant la lecture
function exvideoState(fig) {
  const video = fig.querySelector('video'), btn = fig.querySelector('.exvideo__play');
  const playing = !video.paused && !video.ended;
  const what = fig.dataset.what || t(fig.dataset.local ? 'lib2.theAnim' : 'lib2.theVideo');
  fig.classList.toggle('exvideo--playing', playing);
  btn.setAttribute('aria-label', t(playing ? 'lib2.pause' : 'lib2.play', { what }));
}

// Montage : état du bouton, lecture automatique quand la vidéo est à moitié visible, pause quand elle sort
function mountExerciseVideo() {
  const fig = document.querySelector('#app .exvideo:not([data-mounted])');
  if (!fig) return;
  fig.dataset.mounted = '1';
  const video = fig.querySelector('video');
  video.muted = true;
  ['play', 'playing', 'pause', 'ended'].forEach(ev => video.addEventListener(ev, () => exvideoState(fig)));
  // Première image réellement affichée : la lecture a avancé (un « playing » sans image décodée laisserait du noir)
  const ready = () => { if (video.currentTime > 0 && !fig.classList.contains('exvideo--error')) fig.classList.add('exvideo--ready'); };
  ['playing', 'timeupdate'].forEach(ev => video.addEventListener(ev, ready));
  video.addEventListener('error', () => {
    fig.classList.add('exvideo--error');
    fig.querySelector('.exvideo__credit').hidden = false;
    fig.querySelector('.exvideo__credit').textContent = fig.dataset.local ? t('lib2.animUnavailable')
      : t(navigator.onLine === false ? 'lib2.videoOffline' : 'lib2.videoUnavailable', { coach: fig.dataset.coach });
  });
  // Animation 3D : fichier de l'app (aucune donnée cellulaire), seul « réduire les animations » l'arrête
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const auto = fig.dataset.local ? !reduced : videoAutoplayAllowed(navigator, reduced);
  fig.classList.toggle('exvideo--manual', !auto);
  if (!auto) return;
  if (typeof IntersectionObserver !== 'function') { exvideoPlay(fig); return; }
  const io = new IntersectionObserver(entries => {
    if (!fig.isConnected) { io.disconnect(); return; }
    const on = entries[entries.length - 1].isIntersecting;
    if (on && !fig.dataset.userPaused) exvideoPlay(fig);
    else if (!on && !video.paused) video.pause();
  }, { threshold: 0.5 });
  io.observe(fig);
}

registerActions({
  // Toucher : lire ou mettre en pause ; une pause voulue n'est pas relancée par le défilement
  'exvideo-toggle': (e, el) => {
    const fig = el.closest('.exvideo');
    if (!fig || fig.classList.contains('exvideo--error')) return;
    const video = fig.querySelector('video');
    if (video.paused || video.ended) { delete fig.dataset.userPaused; exvideoPlay(fig); }
    else { fig.dataset.userPaused = '1'; video.pause(); }
  },
});
