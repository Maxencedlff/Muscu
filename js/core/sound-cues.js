// ═══════════════════════════════════════════════════════════
//  Sons programmés des minuteurs : décompte 3-2-1 et GO du repos, secondes de préparation et fin d'un effort,
//  tempo guidé. Les sons à venir sont confiés d'un bloc à la lecture (iOS ou Web Audio), chacun à son instant.
// ═══════════════════════════════════════════════════════════
'use strict';

// Pourquoi (bip 3-2-1 irrégulier, iPhone de Maxence, 07/12/2026) : chaque bip partait d'un tic JS (toutes les 250 ms
// pour le repos, 100 à 200 ms pour l'effort) et d'un appel natif à lui seul. Trois retards s'additionnaient :
//  - le tic : un rendu ou un script qui occupe la page 400 ms décale d'autant le bip, le suivant tombe à l'heure
//    (écart 1,4 s puis 0,6 s) ; au mieux, la seconde est déjà quantifiée au quart de seconde ;
//  - le premier bip du décompte : il baisse la musique (« duck »), le module natif rend la session, change de catégorie,
//    la réactive et relance le moteur AVANT de programmer le son (SoundPlugin.swift, prepare : appels bloquants) ;
//    les bips 2 et 1 partent sans ce coût. « 3 » en retard, « 2 » tout de suite après : vite, puis lent ;
//  - l'état du module relu après chaque bip : une panne relue force la remise en état au bip suivant (moteur arrêté
//    puis relancé), qui part en retard à son tour.
// Ici les sons à venir (fenêtre de CUE_WINDOW) partent dans UN appel, leurs écarts inscrits dans le tampon : la lecture
// les tient à l'échantillon près, quoi qu'il arrive au JS, et le démarrage de la session ne décale que le bloc entier.
// Un son en retard de plus de CUE_LATE_SKIP est sauté, jamais rattrapé en rafale.
const CUE_WINDOW    = 4500;   // ms couverts par un envoi : le module natif ignore une note à 5 s ou plus du début (parseNotes)
const CUE_LEAD      = 1500;   // premier envoi quand le premier son est à moins de 1,5 s (la musique ne baisse pas plus tôt)
const CUE_EXTEND    = 3500;   // ensuite, prolongé dès qu'un son non couvert entre à moins de 3,5 s : un JS gelé jusqu'à ~3 s ne perd rien
const CUE_LATE_SKIP = 300;    // ms : au-delà, un son manqué (JS gelé, retour au premier plan) est sauté
const CUE_GUARD     = 120;    // ms : un nouvel envoi attend qu'aucun son déjà envoyé ne soit en cours ou imminent
const CUE_SCAN      = 50;     // ms : pas de lecture d'une horloge de minuteur (cuesFromClock), affiné à la milliseconde

// Minuteur sonore en cours (un seul à la fois : repos ou effort) :
// { id, plan(from, to) → [{ at, melody }], since, played: Set des sons déjà partis (« at:melody »),
//   sent: { beats: [{ at, melody, end }], until, promise, handles } | null }
let cueTimer = null;

// Durée d'une mélodie (ms), de son début à la fin de sa dernière note
function melodyMs(name) { return 1000 * Math.max(0, ...(MELODIES[name] || []).map(([, s, d]) => s + d)); }

// Sons d'une horloge de minuteur à la seconde : stateAt(t) → { key, melody } (melody : le son du passage à cette clé,
// null s'il n'y en a pas ; prevKey sert aux sons qui dépendent de l'état quitté). Un son à chaque changement de clé
// dans ]from, to], à la milliseconde où il a lieu (le premier instant de la nouvelle clé).
function cuesFromClock(stateAt, from, to) {
  const out = [];
  let prevKey = stateAt(from - 1, null).key;   // un changement à from même compte (premier son d'une préparation)
  for (let lo = from - 1; lo < to;) {
    const hi = Math.min(to, lo + CUE_SCAN);
    const s = stateAt(hi, prevKey);
    if (s.key === prevKey) { lo = hi; continue; }
    // Premier instant de la nouvelle clé : recherche dichotomique entre lo (ancienne clé) et hi
    let a = lo, b = hi;
    while (b - a > 1) { const m = Math.floor((a + b) / 2); if (stateAt(m, prevKey).key === prevKey) a = m; else b = m; }
    const at = stateAt(b, prevKey);
    if (at.melody) out.push({ at: b, melody: at.melody });
    prevKey = at.key;
    lo = b;
  }
  return out;
}

// Démarre (ou garde) le minuteur sonore id ; plan(from, to) rend les sons prévus entre deux instants (ms depuis
// l'époque). since : début du minuteur, aucun son d'avant n'est joué (par défaut maintenant).
function startCueTimer(id, plan, since = Date.now()) {
  if (cueTimer?.id === id) { cueTimer.plan = plan; refreshCues(); return; }
  if (cueTimer) stopCueTimer(cueTimer.id);
  cueTimer = { id, plan, since, played: new Set(), sent: null };
  refreshCues();
}

// Arrête le minuteur sonore id : les sons envoyés et pas encore joués sont annulés
function stopCueTimer(id) {
  if (!cueTimer || cueTimer.id !== id) return;
  cancelCues(Date.now());
  cueTimer = null;
}

// Résultat de la lecture du bloc qui contient ce son (playNotes : { ok } une fois l'état du module relu), null s'il
// n'a pas été envoyé. Le repos s'en sert pour le GO : la notification de secours n'est annulée que s'il a joué.
function cuePlayed(at, melody) {
  return cueTimer?.sent?.beats.some(b => b.at === at && b.melody === melody) ? cueTimer.sent.promise : null;
}

// À chaque tic des minuteurs, et à chaque changement (+15 s, « Commencer », pause) : envoie ce qui manque, annule ce
// qui n'est plus prévu. Ne fait rien tant que les sons déjà envoyés suffisent.
function refreshCues() {
  if (!cueTimer) return;
  const now = Date.now();
  if (document.visibilityState === 'hidden') { cancelCues(now); return; }   // app cachée : rien ne doit sonner
  const sent = cueTimer.sent;
  notePlayed(now);
  const from = Math.max(now - CUE_LATE_SKIP, cueTimer.since);
  const want = cueTimer.plan(from, now + CUE_WINDOW).filter(b => b.at >= from && !cueTimer.played.has(cueKey(b)));
  if (sent) {
    const pending = sent.beats.filter(b => b.at > now);
    const covered = want.filter(b => b.at > now && b.at <= sent.until);
    if (pending.map(cueKey).join() === covered.map(cueKey).join()) {
      // Prévision inchangée : nouvel envoi seulement pour le son suivant non couvert, et entre deux sons
      const next = want.find(b => b.at > sent.until);
      if (!next || next.at - now > CUE_EXTEND) return;
      if (sent.beats.some(b => now >= b.at - CUE_GUARD && now <= b.end + 30)) return;
    } else cancelCues(now);   // prévision changée (+15 s, « Commencer », pause) : ce qui était envoyé est retiré
  }
  if (!want.length || (!cueTimer.sent && want[0].at - now > CUE_LEAD)) return;
  sendCues(want, now);
}

const cueKey = b => `${b.at}:${b.melody}`;

// Sons envoyés dont l'instant est passé : partis, jamais renvoyés (le même son, encore dans la fenêtre de retard, ne
// repart pas d'un nouveau bloc) ; les plus anciens sont oubliés
function notePlayed(now) {
  for (const b of cueTimer.sent?.beats || []) if (b.at <= now) cueTimer.played.add(cueKey(b));
  for (const k of cueTimer.played) if (Number(k.split(':')[0]) < now - 2 * CUE_LATE_SKIP) cueTimer.played.delete(k);
}

// Un bloc : les sons voulus, décalés de leur avance sur maintenant (un son en retard de moins de CUE_LATE_SKIP part
// tout de suite). Remplace le bloc précédent (le module natif coupe le son en cours : .interrupts).
function sendCues(want, now, extra = null) {
  notePlayed(now);
  cancelWebCues();
  const notes = want.flatMap(b => MELODIES[b.melody].map(([f, s, d, g = 1]) => [f, Math.max(0, b.at - now) / 1000 + s, d, g]));
  const duck = want.some(b => DUCKED_MELODIES.includes(b.melody));
  const handles = [];
  const name = want.some(b => b.melody === 'restGo') ? 'restEnd' : 'cues';
  const promise = playNotes([...(extra || []), ...notes], name, { duck, handles, fromCues: true });
  cueTimer.sent = { beats: want.map(b => ({ ...b, end: Math.max(now, b.at) + melodyMs(b.melody) })), until: now + CUE_WINDOW, promise, handles };
  return promise;
}

// Sons envoyés et pas encore joués : annulés (lecture iOS arrêtée, oscillateurs Web Audio retirés)
function cancelCues(now) {
  const sent = cueTimer?.sent;
  if (!sent) return;
  notePlayed(now);
  cueTimer.sent = null;
  if (!sent.beats.some(b => b.at > now)) return;   // tout est joué ou en cours : rien à couper
  cancelWebCues(sent);
  if (Native.sound.available) Native.sound.stop();
}

function cancelWebCues(sent = cueTimer?.sent) {
  for (const h of sent?.handles || []) { try { h.stop(0); h.disconnect(); } catch { /* déjà arrêté */ } }
  if (sent) sent.handles = [];
}

// Lecture iOS : un son joué hors minuteur (série validée, record…) remplacerait le bloc en cours (.interrupts) et les
// sons à venir seraient perdus. Il part donc avec eux, dans le même bloc (playNotes l'appelle).
function mergeWithCues(notes) {
  if (!cueTimer?.sent || !Native.sound.available) return false;
  const now = Date.now();
  const pending = cueTimer.sent.beats.filter(b => b.at > now);
  if (!pending.length) return false;
  sendCues(pending, now, notes);
  return true;
}

// App cachée : les sons envoyés sont coupés (iOS ne joue pas l'audio d'une app en arrière-plan, et un bloc relancé au
// retour sonnerait en rafale) ; au retour, le minuteur renvoie ce qui reste à venir
document.addEventListener('visibilitychange', () => refreshCues());
