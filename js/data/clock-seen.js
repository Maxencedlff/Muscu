// ═══════════════════════════════════════════════════════════
//  Horloge en avance : dates du futur lues à l'heure de leur découverte (tour « programmes et dates » du 07/12,
//  audit M1 du 08/12). Logique pure plus une clé locale (localStorage), chargée après store.js.
// ═══════════════════════════════════════════════════════════
'use strict';

// Date plus loin que CLOCK_MARGIN_MS dans le futur (horloge avancée puis remise à l'heure, autre appareil du compte en
// avance) : lue comme l'heure où CET appareil l'a vue pour la première fois. La séance attend alors sa récupération
// normale au lieu de rester bloquée des mois. Rien n'est réécrit dans la donnée synchronisée : deux appareils aux
// horloges différentes ne se renvoient jamais le délai (avant l'audit, chacun réécrivait programmes à chaque synchro).
// Clé locale, jamais synchronisée : { u: compte, seen: { clé: { t: date lue, at: découverte } } }, effacée à la
// déconnexion voulue et à l'effacement de l'appareil (js/data/account.js).
const CLOCK_SEEN_KEY = 'mdlf_clock_seen';
function clockSeenUser() {
  try { return (typeof account === 'object' && account?.user?.id) || null; } catch { return null; }
}
function clockSeenAt(key, t, now = Date.now()) {
  if (!isFutureDate(t, now)) return t;
  const u = clockSeenUser();
  let st = null;
  try { st = JSON.parse(localStorage.getItem(CLOCK_SEEN_KEY) || 'null'); } catch { st = null; }
  if (!st || typeof st !== 'object' || !st.seen || typeof st.seen !== 'object' || (st.u && u && st.u !== u)) st = { u, seen: {} };
  const cur = st.seen[key];
  if (cur && cur.t === t && Number.isFinite(cur.at) && cur.at <= now) return cur.at;
  // Nouvelle date du futur (ou horloge reculée encore plus) : vue maintenant ; les dates redevenues passées sont oubliées
  Object.keys(st.seen).forEach(k => { if (!isFutureDate(st.seen[k]?.t, now)) delete st.seen[k]; });
  st.seen[key] = { t, at: now };
  st.u ||= u;
  try { localStorage.setItem(CLOCK_SEEN_KEY, JSON.stringify(st)); } catch { /* stockage plein : relu « maintenant » */ }
  return now;
}
function clockSeenForget() { try { localStorage.removeItem(CLOCK_SEEN_KEY); } catch { /* rien */ } }
// Délai et délai passé d'une séance, tels qu'ils comptent ici (null s'il n'y en a pas)
function timerSeen(progId, cat, now = Date.now()) {
  const t = data.programmes?.[progId]?.timers?.[cat];
  return Number.isFinite(t) ? clockSeenAt(`t:${progId}:${cat}`, t, now) : null;
}
function skippedSeen(progId, cat, now = Date.now()) {
  const t = data.programmes?.[progId]?.skipped?.[cat];
  return Number.isFinite(t) ? clockSeenAt(`s:${progId}:${cat}`, t, now) : null;
}
// Fin d'une séance telle qu'elle compte ici pour la récupération
function entryEndSeen(h, now = Date.now()) { return clockSeenAt(`h:${h.id}`, entryEnd(h), now); }
