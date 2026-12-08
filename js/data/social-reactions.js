// ═══════════════════════════════════════════════════════════
//  Réactions du social : envoi de ma réaction et lecture des réactions reçues sur mes séances
//
//  - Ma réaction (socialSetReaction) : affichée tout de suite, envoyée une à la fois par séance pour que
//    le serveur traite les touchers dans l'ordre ; chaque toucher prend un numéro d'ordre (reactionSync,
//    déclaré dans js/data/social.js avec reactionClock et reactionTouched) et une réponse plus ancienne
//    que la dernière action n'écrit rien à l'écran. Bug du 08/12 : ❤️ posé puis retiré vite, la réponse
//    du ❤️ arrivée en dernier laissait « 1 » à l'écran alors que le serveur n'avait plus rien.
//  - Réactions reçues sur mes séances (my_reactions, Historique) et qui a réagi (session_reactions).
//  - Contrat serveur : docs/SOCIAL_V1.md ; logique pure des réactions (REACTIONS, comptes) : js/data/social.js.
// ═══════════════════════════════════════════════════════════
'use strict';

function reactionCopies(owner, id) {
  return Object.values(social.feeds).map(f => f.rows.find(r => r.owner === owner && r.id === id)).filter(Boolean);
}
function setReactionCopies(owner, id, reactions, my) {
  for (const c of reactionCopies(owner, id)) { c.reactions = reactions; c.my = my; c.bravos = reactionTotal(reactions); c.mine = !!my; }
}

// Ma réaction posée, changée ou retirée (kind null) : affichée tout de suite sur chaque copie de la
// séance (fil et profil). Envoyée après la précédente encore en vol (touchers rapides : seule la dernière
// voulue part, ordre gardé sur le serveur) ; la réponse de la dernière action aligne l'écran sur le
// serveur, ou le remet comme avant si le serveur refuse.
async function socialSetReaction(owner, id, kind) {
  kind = kind == null ? null : validReaction(kind);
  const copies = reactionCopies(owner, id);
  if (!copies.length) return { ok: false, kind: 'not_found' };
  const key = owner + '/' + id;
  const s = reactionSync[key] ||= { seq: 0, busy: null, confirmed: null };
  if (!s.busy && copies[0].my === kind) return { ok: true };
  if (!s.busy) s.confirmed = { reactions: copies[0].reactions, my: copies[0].my };
  const mySeq = ++s.seq;
  reactionTouched[key] = ++reactionClock;
  setReactionCopies(owner, id, withMyReaction(copies[0].reactions, copies[0].my, kind), kind);
  notifySocial();
  // Envoi précédent en vol : on l'attend ; un toucher plus récent arrivé entre-temps prend la main
  while (s.busy) {
    await s.busy;
    if (mySeq !== s.seq) return { ok: true };
  }
  const latest = () => mySeq === s.seq;
  const done = () => { if (latest() && reactionSync[key] === s) delete reactionSync[key]; };
  // Le serveur a déjà ce que je veux (ex. ❤️ envoyé, retiré puis remis pendant l'envoi) : rien à envoyer
  if (s.confirmed.my === kind) {
    setReactionCopies(owner, id, s.confirmed.reactions, s.confirmed.my);
    notifySocial(); done();
    return { ok: true };
  }
  let release;
  s.busy = new Promise(res => { release = res; });
  const seqAccount = socialSeq;
  const r = await socialRpc('set_reaction', { owner, session_id: id, kind });
  if (r.ok) {
    const d = r.data && typeof r.data === 'object' && r.data.reactions ? r.data : null;
    s.confirmed = d ? { reactions: cleanReactionCounts(d.reactions), my: validReaction(d.my_reaction) }
      : { reactions: withMyReaction(s.confirmed.reactions, s.confirmed.my, kind), my: kind };
  }
  s.busy = null;
  // Les touchers en attente repartent après ce bloc (microtâche) : confirmed est déjà à jour
  release();
  if (seqAccount !== socialSeq) return { ok: false, kind: 'signed_out' };
  // Réponse plus ancienne que la dernière action locale : ignorée à l'écran
  if (!latest()) return { ok: true };
  setReactionCopies(owner, id, s.confirmed.reactions, s.confirmed.my);
  notifySocial(); done();
  return r.ok ? { ok: true } : r;
}

// Réactions reçues sur mes séances (Historique) : { total, top, counts } par séance ; minAge comme socialRefresh
async function socialLoadMyReactions({ minAge = 0 } = {}) {
  if (minAge && Date.now() - social.reactionsAt < minAge) return;
  social.reactionsAt = Date.now();
  const r = await socialRpc('my_reactions');
  if (!r.ok) return;
  const next = {};
  for (const x of Array.isArray(r.data) ? r.data : []) {
    if (typeof x?.session_id !== 'string') continue;
    const counts = cleanReactionCounts(x.reactions);
    if (reactionTotal(counts)) next[x.session_id] = { total: reactionTotal(counts), top: reactionsTop(counts, 1)[0], counts };
  }
  if (JSON.stringify(next) === JSON.stringify(social.reactions)) return;
  social.reactions = next;
  notifySocial();
}
function myReactions(sessionId) { return social.reactions[sessionId] || null; }

// Qui a réagi à ma séance : { rows, loading, error, loadedAt } ; relu à chaque ouverture (minAge)
function sessionWho(sessionId) { return social.who[sessionId] || null; }
async function socialLoadWho(sessionId, { minAge = 0 } = {}) {
  const w = social.who[sessionId] ||= { rows: [], loading: false, error: null, loadedAt: 0 };
  if (w.loading || (minAge && Date.now() - w.loadedAt < minAge)) return;
  w.loading = true;
  const seq = socialSeq;
  const r = await socialRpc('session_reactions', { session_id: sessionId });
  if (seq !== socialSeq) return;
  w.loading = false;
  if (!r.ok) { w.error = r.kind; notifySocial(); return; }
  w.rows = (Array.isArray(r.data) ? r.data : []).map(cleanWhoRow).filter(Boolean);
  w.error = null;
  w.loadedAt = Date.now();
  rememberPeople(w.rows);
  notifySocial();
}
