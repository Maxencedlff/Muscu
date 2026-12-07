// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : brouillons automatiques des éditeurs (docs/COACH_WEB.md, « Brouillons automatiques »)
//
//  Programme d'un élève (js/desk/programme.js), plan diète (js/desk/diet-editor.js) et modèle de bilan
//  (js/desk/templates.js) : chacun s'inscrit ici (deskDraftRegister) avec capture() et resume(). Ce qui n'est pas
//  encore envoyé ou enregistré est copié sur l'ordinateur 300 ms après chaque geste (rendu ou frappe), et aussitôt quand
//  la page part ou passe en arrière-plan (pagehide, visibilitychange) : fenêtre fermée, ordinateur éteint, onglet
//  rechargé, rien n'est perdu. Effacé quand l'éditeur n'a plus de changement (envoi ou enregistrement réussi, « Annuler
//  les changements »), jamais avant.
//  - Stockage : celui de la session (deskStore, js/desk/api.js) : localStorage avec « Rester connecté », sinon
//    sessionStorage (l'onglet fermé, tout part avec la session). Embarquée dans l'app (iPad) : aucun brouillon.
//    « Se déconnecter de cet ordinateur », une session fermée sans « Rester connecté », ou un autre compte qui se
//    connecte : effacés (deskSignOut, deskDraftMetas). Exception : jeton refusé sans « Rester connecté », le brouillon
//    du programme reste dans l'onglet pour le même coach (deskEndSession, comme les textes de deskStashTexts).
//  - Au retour : bandeau « Tu as un brouillon non envoyé… » (Reprendre, Supprimer) sur la fiche de l'élève, dans
//    l'éditeur, sur Plans diète et Mes bilans. Un brouillon pas encore repris n'est jamais écrasé : tant que le coach
//    n'a pas choisi, l'éditeur ouvert sur la même portée n'écrit rien (état « blocked », la fermeture reste confirmée).
//  - Mention discrète dans la barre d'envoi : « Brouillon enregistré · il y a 2 s ».
//  Logique pure (clés, bornes, textes) : js/desk/drafts-model.js.
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_DRAFT_DELAY_MS = 300;
// eds : éditeurs inscrits ; live : éditeur → clé qu'il écrit ou qu'il a reprise (dans cette page) ; state : éditeur →
// { key, kind: saved | blocked | too_big | failed, at } ; sig : clé → empreinte du dernier contenu écrit ; metas : cache
// des brouillons du stockage (sans leurs données), null à relire
const drafts = { eds: {}, live: new Map(), state: {}, sig: {}, metas: null, timer: 0, tick: 0 };

function deskDraftRegister(editor, adapter) { drafts.eds[editor] = adapter; }

// Embarquée dans l'app (iPad) : pas de brouillon (stockage de la vue web perdu à sa fermeture) ; les confirmations de
// sortie gardent alors « Tes changements seront perdus »
function deskDraftStorage() { try { return desk.user && !deskHosted() ? deskStore() : null; } catch { return null; } }
function deskDraftRaw(st) {
  const out = [];
  try { for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(DESK_DRAFT_PREFIX)) out.push({ key: k, raw: st.getItem(k) }); } } catch { /* stockage bloqué */ }
  return out;
}
function deskDraftRemove(st, key) {
  try { st.removeItem(key); } catch { /* stockage bloqué */ }
  drafts.metas?.delete(key);
  delete drafts.sig[key];
}
// Brouillons du coach connecté (sans leurs données) ; ceux d'un autre compte, illisibles ou de plus de 30 jours partent
function deskDraftMetas() {
  if (drafts.metas) return drafts.metas;
  const st = deskDraftStorage(), coach = desk.user?.id;
  const m = new Map();
  if (!st || !coach) return m;
  const list = deskDraftRaw(st), drop = new Set(deskDraftPrune(list, coach));
  for (const k of drop) { try { st.removeItem(k); } catch { /* rien */ } }
  for (const x of list) {
    if (drop.has(x.key)) continue;
    const e = deskDraftParse(x.key, x.raw);
    if (e) { delete e.data; m.set(x.key, e); }
  }
  drafts.metas = m;
  return m;
}
function deskDraftFull(key) {
  const st = deskDraftStorage();
  if (!st || !deskDraftMetas().has(key)) return null;
  try { return deskDraftParse(key, st.getItem(key)); } catch { return null; }
}
const deskDraftSig = c => JSON.stringify([c.name, c.what, c.data]);

// Un passage : chaque éditeur écrit son brouillon, l'efface s'il n'a plus de changement, ou laisse en place celui pas
// encore repris. Rien sans coach connecté, ni pendant la fermeture de la session.
function deskDraftPass() {
  clearTimeout(drafts.timer); drafts.timer = 0;
  if (!desk.user || deskIdleEnding) return;
  const st = deskDraftStorage(), coach = desk.user.id;
  if (!st) return;
  for (const [ed, ad] of Object.entries(drafts.eds)) {
    let c = null;
    try { c = ad.capture(); } catch { c = null; }
    const key = c ? deskDraftKey(coach, ed, c.scope) : null;
    if (drafts.live.get(ed) && drafts.live.get(ed) !== key) drafts.live.delete(ed);   // éditeur quitté : le brouillon reste, à reprendre
    if (!key) { drafts.state[ed] = null; continue; }
    const mine = drafts.live.get(ed) === key;
    if (!c.dirty) {
      if (mine) { deskDraftRemove(st, key); drafts.live.delete(ed); }
      drafts.state[ed] = null; continue;
    }
    if (!mine && deskDraftMetas().has(key)) { drafts.state[ed] = { key, kind: 'blocked' }; continue; }
    const sig = deskDraftSig(c);
    if (mine && drafts.sig[key] === sig) continue;
    const at = Date.now();
    const s = deskDraftSerialize({ coach, editor: ed, scope: c.scope, sid: c.sid, name: c.name, what: c.what, word: c.word, data: c.data, at });
    if (s.kind) { drafts.state[ed] = { key, kind: s.kind }; continue; }
    for (const k of deskDraftPrune(deskDraftRaw(st), coach, at, { keep: key, extra: s.raw.length })) deskDraftRemove(st, k);
    try { st.setItem(key, s.raw); } catch { drafts.state[ed] = { key, kind: 'failed' }; continue; }
    drafts.live.set(ed, key); drafts.sig[key] = sig;
    deskDraftMetas().set(key, { key, coach, editor: ed, scope: c.scope, sid: c.sid, name: c.name, what: c.what, word: c.word, at, size: s.raw.length });
    drafts.state[ed] = { key, kind: 'saved', at };
  }
  deskDraftPaintStatus();
}
function deskDraftSchedule() {
  if (!desk.user) return;
  clearTimeout(drafts.timer);
  drafts.timer = setTimeout(deskDraftPass, DESK_DRAFT_DELAY_MS);
}
const deskDraftFlush = () => deskDraftPass();
// L'éditeur ed a-t-il ses changements gardés sur l'ordinateur ? (textes des confirmations de sortie)
function deskDraftKept(ed) { deskDraftFlush(); return drafts.state[ed]?.kind === 'saved'; }
// Fermeture de l'onglet : à confirmer seulement si des changements ne sont PAS gardés en brouillon
function deskDraftUnsafe(ed) {
  deskDraftFlush();
  let c = null;
  try { c = drafts.eds[ed]?.capture(); } catch { c = null; }
  return !!c?.dirty && drafts.state[ed]?.kind !== 'saved';
}
// Éditeurs quittés (confirmé) : leur brouillon reste dans le stockage, à reprendre depuis le bandeau
function deskDraftRelease(eds) {
  deskDraftFlush();
  for (const ed of eds) { drafts.live.delete(ed); drafts.state[ed] = null; }
}

// ── Écran ───────────────────────────────────────────────────

function deskDraftStatusText(ed, now = Date.now()) {
  const s = drafts.state[ed];
  if (!s) return '';
  if (s.kind === 'saved') return `Brouillon enregistré · ${deskDraftAgo(s.at, now)}`;
  if (s.kind === 'blocked') return 'Un brouillon précédent attend : Reprendre ou Supprimer, en haut';
  return 'Brouillon pas gardé : stockage de ce navigateur plein ou bloqué';
}
// Mention de la barre d'envoi (mise à jour sur place, sans rendu complet)
const deskDraftStatusHtml = ed => `<span class="draft-st" data-draft-st="${ed}">${esc(deskDraftStatusText(ed))}</span>`;
// « il y a 2 s » avance seul : relu toutes les 5 s dès qu'un brouillon est écrit
function deskDraftPaintStatus() {
  document.querySelectorAll?.('[data-draft-st]').forEach(el => { const t = deskDraftStatusText(el.dataset.draftSt); if (el.textContent !== t) el.textContent = t; });
  if (!drafts.tick && Object.values(drafts.state).some(s => s?.kind === 'saved')) drafts.tick = setInterval(deskDraftPaintStatus, 5000);
}

// Bandeaux des brouillons pas encore repris. where : { sid } (fiche d'un élève : programme et plans diète),
// { lib: true } (Plans diète), { ck: true } (Mes bilans)
function deskDraftBannerHtml(where, now = Date.now()) {
  const live = new Set(drafts.live.values());
  const list = [...deskDraftMetas().values()].filter(e => !live.has(e.key) && (where.sid ? e.sid === where.sid && e.editor !== 'ck'
    : where.lib ? e.editor === 'diet' && e.scope.startsWith('lib:') : where.ck ? e.editor === 'ck' : false)).sort((a, b) => b.at - a.at);
  return list.map(e => `<section class="draft-bar" aria-label="Brouillon">${deskIcon('pen', 'sm')}<span class="grow">${esc(deskDraftBannerText(e, now))}</span>
    <span class="draft-acts"><button type="button" class="btn tint" data-draft="resume" data-key="${esc(e.key)}">Reprendre</button>
    <button type="button" class="btn link" data-draft="drop" data-key="${esc(e.key)}">Supprimer<span class="sr"> le brouillon</span></button></span></section>`).join('');
}

async function deskDraftResume(key) {
  const e = deskDraftFull(key), ad = e && drafts.eds[e.editor];
  if (!e || !ad) { drafts.metas = null; deskRender(); deskToast('Ce brouillon n\'existe plus.'); return; }
  // Changements en cours dans le même éditeur qui ne sont PAS gardés (bloqués par un brouillon, trop gros, stockage
  // refusé) : remplacés seulement si le coach le veut. Gardés, ils deviennent un brouillon à reprendre comme les autres
  deskDraftFlush();
  let cur = null;
  try { cur = ad.capture(); } catch { cur = null; }
  if (cur?.dirty && drafts.state[e.editor]?.kind !== 'saved'
    && !(await deskConfirm({ title: 'Reprendre le brouillon ?', text: 'Il remplace les changements que tu viens de faire ici, qui ne sont pas gardés.', ok: 'Reprendre', danger: true }))) return;
  let ok = false;
  try { ok = await ad.resume(e); } catch { ok = false; }
  if (ok === null) { deskRender(); return; }   // le coach est resté sur l'écran d'avant (sortie annulée)
  if (!ok) { deskRender(); deskToast('Impossible de reprendre ce brouillon ici : il reste gardé.'); return; }
  // Portée changée à la reprise (bilan supprimé entre-temps : il devient un bilan neuf) : une seule copie, sous la nouvelle clé
  let c = null;
  try { c = ad.capture(); } catch { c = null; }
  const now = c ? deskDraftKey(desk.user.id, e.editor, c.scope) : key;
  if (now !== key) { const st = deskDraftStorage(); if (st) deskDraftRemove(st, key); }
  drafts.live.set(e.editor, now);
  if (now === key && c) { drafts.sig[key] = deskDraftSig(c); drafts.state[e.editor] = { key, kind: 'saved', at: e.at }; }
  deskRender();
  deskAnnounce('Brouillon repris');
}
async function deskDraftDrop(key) {
  if (!(await deskConfirm({ title: 'Supprimer ce brouillon ?', text: 'Il ne pourra pas être récupéré.', ok: 'Supprimer', danger: true }))) return;
  const st = deskDraftStorage();
  if (st) deskDraftRemove(st, key);
  for (const [ed, k] of drafts.live) if (k === key) drafts.live.delete(ed);
  for (const ed of Object.keys(drafts.state)) if (drafts.state[ed]?.key === key) drafts.state[ed] = null;
  deskRender();
  deskAnnounce('Brouillon supprimé');
  deskDraftSchedule();   // changements en cours qui attendaient ce brouillon : écrits maintenant
}

document.addEventListener('click', e => {
  const el = e.target.closest?.('[data-draft]');
  if (!el || !desk.user) return;
  if (el.dataset.draft === 'resume') deskDraftResume(el.dataset.key);
  else if (el.dataset.draft === 'drop') deskDraftDrop(el.dataset.key);
});
// Frappe dans un champ (avant même qu'il soit quitté) : brouillon 300 ms après
document.addEventListener('input', () => deskDraftSchedule(), true);
// Fenêtre fermée, ordinateur éteint, onglet en arrière-plan : écrit tout de suite
window.addEventListener('pagehide', () => deskDraftFlush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') deskDraftFlush(); });
// Brouillon écrit ou effacé dans un autre onglet : bandeaux relus
// Brouillon écrit ou effacé dans un autre onglet : bandeaux relus ; celui que cet onglet écrit est réécrit au prochain
// passage (effacé ailleurs, il n'est plus « enregistré »)
window.addEventListener('storage', e => {
  if (e.key !== null && !String(e.key).startsWith(DESK_DRAFT_PREFIX)) return;
  drafts.metas = null;
  if (e.key === null) drafts.sig = {}; else delete drafts.sig[e.key];
  for (const ed of Object.keys(drafts.state)) if (drafts.state[ed]?.key === e.key || e.key === null) drafts.state[ed] = null;
  if (desk.user) { deskRender(); deskDraftSchedule(); }
});
