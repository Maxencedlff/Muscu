// ═══════════════════════════════════════════════════════════
//  Sons de la visio (docs/VISIO.md, « Sonnerie »), communs à l'app et au site du coach :
//  - sonnerie : l'appel qui sonne chez moi (deux carillons toutes les 3 s) ;
//  - retour d'appel : discret, chez celui qui appelle, tant que ça sonne chez l'autre (440 Hz, 1,5 s sur 5 s, la
//    tonalité française).
//  Les deux sont fabriqués ici, note par note, en un court fichier WAV (lien blob:, permis par la CSP de l'app et du
//  site) : aucun fichier tiers, aucune licence. Lus par un élément <audio>, jamais par le module natif des bips
//  (js/core/haptics-audio.js), qui refixe la session audio d'iOS en lecture seule et couperait le micro de l'appel ; ni
//  par Web Audio, qui change la catégorie de la session de toute l'app (webAudioAllowed).
//  Arrêt : visioSoundStop() (décroché, refusé, raccroché, fin), et toujours au bout de 45 s.
// ═══════════════════════════════════════════════════════════
'use strict';

const VISIO_SOUND_RATE = 22_050;
const VISIO_SOUND_MAX_MS = 45_000;   // jamais plus long que la sonnerie d'un appel immédiat (VISIO_RING_MS)
// Notes [fréquence, départ en s, durée en s, volume 0-1] d'une boucle de `loop` secondes
const VISIO_SOUND_SPECS = {
  ring: { loop: 3, notes: [[659, 0, .5, .5], [988, .02, .5, .3], [784, .45, .7, .5], [1175, .47, .7, .3],
    [659, 1.2, .5, .5], [988, 1.22, .5, .3], [784, 1.65, .7, .5], [1175, 1.67, .7, .3]] },
  ringback: { loop: 5, notes: [[440, 0, 1.5, .12]], flat: true },
};

// WAV mono 16 bits d'une boucle (pure : testée sans navigateur)
function visioSoundWav(spec, rate = VISIO_SOUND_RATE) {
  const n = Math.round(spec.loop * rate);
  const pcm = new Float32Array(n);
  for (const [freq, start, dur, vol] of spec.notes) {
    const a = Math.round(start * rate), len = Math.min(n - a, Math.round(dur * rate));
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      // Carillon : attaque de 5 ms, décroissance exponentielle ; tonalité plate : fondu de 10 ms aux deux bouts
      const env = spec.flat ? Math.min(1, t / .01, (dur - t) / .01) : Math.min(1, t / .005) * Math.exp(-4 * t / dur);
      pcm[a + i] += vol * env * Math.sin(2 * Math.PI * freq * t);
    }
  }
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, x) => { for (let i = 0; i < x.length; i++) v.setUint8(o + i, x.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), true);
  return buf;
}

const visioSnd = { els: {}, playing: null, timer: null };
function visioSoundEl(kind) {
  if (visioSnd.els[kind]) return visioSnd.els[kind];
  const el = new Audio(URL.createObjectURL(new Blob([visioSoundWav(VISIO_SOUND_SPECS[kind])], { type: 'audio/wav' })));
  el.loop = true;
  el.preload = 'auto';
  el.setAttribute('playsinline', '');
  visioSnd.els[kind] = el;
  return el;
}

// Joue la sonnerie ('ring') ou le retour d'appel ('ringback') en boucle, l'autre arrêté. onBlocked() : le navigateur
// refuse le son tant que la page n'a pas reçu de geste (Chrome, Safari) ; l'écran le dit.
function visioSoundPlay(kind, { onBlocked } = {}) {
  if (visioSnd.playing === kind) return;
  visioSoundStop();
  let el;
  try { el = visioSoundEl(kind); } catch { return; }
  visioSnd.playing = kind;
  el.currentTime = 0;
  const p = el.play();
  if (p?.catch) p.catch(e => { if (visioSnd.playing === kind && e?.name === 'NotAllowedError') onBlocked?.(); });
  visioSnd.timer = setTimeout(() => visioSoundStop(), VISIO_SOUND_MAX_MS);
}
function visioSoundStop() {
  clearTimeout(visioSnd.timer);
  visioSnd.timer = null;
  visioSnd.playing = null;
  for (const el of Object.values(visioSnd.els)) { try { el.pause(); el.currentTime = 0; } catch { /* rien à arrêter */ } }
}
// Retour d'appel chez celui qui appelle (live : { caller, closing, answered }, app et site) : tant que ça sonne chez
// l'autre, c'est-à-dire en attente et pas encore décroché
function visioRingbackFor(live, st) {
  const on = live.caller && !live.closing && !live.answered && (st.phase === 'joining' || st.phase === 'waiting');
  if (on) visioSoundPlay('ringback'); else if (visioSnd.playing === 'ringback') visioSoundStop();
}
// Son en cours (tests, écran) : 'ring', 'ringback' ou null
function visioSoundNow() { return visioSnd.playing; }

// Site du coach : au premier clic ou à la première touche, les deux sons sont préparés pendant ce geste (lus muets
// puis arrêtés) ; Safari permet ensuite de les jouer sans geste quand un élève appelle. Jamais au pointerdown.
function visioSoundUnlockOnGesture(target = document) {
  const unlock = () => {
    target.removeEventListener('click', unlock, true);
    target.removeEventListener('keydown', unlock, true);
    for (const kind of Object.keys(VISIO_SOUND_SPECS)) {
      let el;
      try { el = visioSoundEl(kind); } catch { return; }
      if (visioSnd.playing === kind) continue;
      el.muted = true;
      const p = el.play();
      const back = () => { if (visioSnd.playing !== kind) { el.pause(); el.currentTime = 0; } el.muted = false; };
      if (p?.then) p.then(back, back); else back();
    }
  };
  target.addEventListener('click', unlock, true);
  target.addEventListener('keydown', unlock, true);
}
