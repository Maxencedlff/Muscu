// ═══════════════════════════════════════════════════════════
//  Défi du mois (docs/DEFIS_MOIS.md) : un défi officiel de l'app chaque mois (« 3 000 pompes en décembre »), commun à
//  tout le monde, qu'on rejoint d'un toucher ou non. Appels au serveur et logique pure, sans écran
//  (js/features/defi-mois-ui.js).
//
//  - Serveur : supabase/migrations/20261205010000_defis_officiels.sql (RPC defi_mois_state, defi_mois_join,
//    defi_mois_progress, defi_mois_board, defi_mois_leave). Le contenu (12 défis de 2027) vient de
//    supabase/contenu/defis_officiels_2027.json, inséré par 20261205020000_defis_officiels_2027.sql. Compte requis :
//    sans compte, ou serveur sans la migration (PGRST202), rien ne s'affiche.
//  - Rejoindre crée un défi local ordinaire (js/data/defis.js), relié à l'officiel par official: 'AAAA-MM' : même
//    carte, mêmes boutons, même fiche. Il commence le jour où on rejoint et finit le dernier jour du mois ; son
//    objectif du jour est le rythme qui atteint l'objectif du mois (defiMoisDailyGoal : 100 squats par jour en janvier,
//    plus si on rejoint en retard).
//  - Seul le cumul du mois part au serveur (defiMoisTotal : les jours du mois du défi relié), à la synchro : relecture
//    au plus toutes les 10 minutes (lancement, retour au premier plan, synchro du compte, ouverture de l'écran), et
//    quelques secondes après chaque ajout. Ni jour par jour, ni heure, ni donnée de Santé. Le défi relié supprimé :
//    la participation est retirée (defi_mois_leave) ; arrêté : elle reste, avec son cumul.
//  - Classement facultatif (choisi, éteint par défaut) : pseudo du Social, seulement si le Social est activé et
//    utilisable ici (socialEnabled : tranche d'âge d'Apple comprise) ; sinon « 1 245 participants » seul.
//  - Sur l'appareil (DEFI_MOIS_KEY, par compte) : dernier état lu, mois passés (« Pas ce mois-ci »), bilans vus, dernier
//    cumul envoyé par mois, défi relié par mois, choix du classement.
//  - Résultats : { ok: true, data } ou { ok: false, kind } ; l'écran s'abonne par onDefiMoisChange.
// ═══════════════════════════════════════════════════════════
'use strict';

const DEFI_MOIS_KEY = 'mdlf_defi_mois';
const DEFI_MOIS_REFRESH_MS = 10 * 60_000;     // relecture de l'état : 10 minutes au plus souvent
const DEFI_MOIS_MISSING_MS = 6 * 3600_000;    // serveur sans la migration : on ne redemande pas avant 6 h
const DEFI_MOIS_PUSH_MS = 4000;               // cumul envoyé 4 s après le dernier ajout
const DEFI_MOIS_GRACE_DAYS = 3;               // cumul encore accepté 3 jours après la fin (comme le serveur)
const DEFI_MOIS_BOARD_MAX = 10;
const DEFI_MOIS_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DEFI_MOIS_ERRORS = ['not_found', 'closed', 'invalid_total', 'invalid_reason', 'social_not_enabled', 'rate_limited'];

const defiMois = { userId: null, state: null, at: 0, skip: [], seen: [], pushed: {}, linked: {}, board: false,
  missingAt: 0, loading: false, pushTimer: null };
const defiMoisListeners = [];
function onDefiMoisChange(fn) { defiMoisListeners.push(fn); }
function notifyDefiMois() { for (const fn of defiMoisListeners) { try { fn(); } catch { /* écran absent */ } } }

// ── Logique pure ────────────────────────────────────────────

function defiMoisFirst(month) { return `${month}-01`; }
function defiMoisDaysIn(month) { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); }
function defiMoisLast(month) { return `${month}-${String(defiMoisDaysIn(month)).padStart(2, '0')}`; }
function defiMoisName(month) { return DEFI_MOIS_NAMES[Number(month.slice(5, 7)) - 1] || ''; }
function defiMoisOpen(off, today = localISO()) { return !!off && today >= defiMoisFirst(off.month) && today <= defiMoisLast(off.month); }
// Plafond du cumul (comme le serveur) : ce que l'app laisse noter par jour, par jour écoulé depuis qu'on a rejoint, plus
// un jour (écart de fuseau), jamais plus que le mois
function defiMoisCap(off, today = localISO(), since = defiMoisFirst(off.month)) {
  const first = defiMoisFirst(off.month), last = defiMoisLast(off.month);
  const from = since < first ? first : since, to = today < last ? today : last;
  return (off.measure === 'time' ? 3600 : 2000) * Math.max(1, Math.min(defiMoisDaysIn(off.month), defiDaysBetween(from, to) + 2));
}

const defiMoisInt = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
const defiMoisText = (v, max) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null);
function defiMoisCleanOff(o, extra) {
  if (!o || typeof o !== 'object' || typeof o.month !== 'string' || !DEFI_MONTH_RE.test(o.month)) return null;
  const title = defiMoisText(o.title, 80), exercise = defiMoisText(o.exercise, 60);
  const goal = defiMoisInt(o.goal, 1, 200000), perDay = defiMoisInt(o.per_day, 1, 3600);
  if (!title || !exercise || !goal || !perDay || !['reps', 'time'].includes(o.measure)) return null;
  const out = { month: o.month, title, exercise, measure: o.measure, goal, perDay, blurb: defiMoisText(o.blurb, 200) || '',
    participants: defiMoisInt(o.participants, 0, 1e9) ?? 0 };
  return extra(out, o);
}
// État reçu du serveur, nettoyé : { current, last, badges } (l'écran échappe aussi tout texte)
function defiMoisClean(raw) {
  if (!raw || typeof raw !== 'object') return { current: null, last: null, badges: [] };
  const current = defiMoisCleanOff(raw.current, (out, o) => {
    out.joined = o.joined === true;
    out.myTotal = defiMoisInt(o.my_total, 0, 200000) ?? 0;
    out.inBoard = o.in_board === true;
    out.onTimePct = defiMoisInt(o.on_time_pct, 0, 100);
    out.myRank = defiMoisInt(o.my_rank, 1, 1e9);
    out.since = typeof o.since === 'string' && DEFI_DAY_RE.test(o.since) ? o.since : null;
    out.board = Array.isArray(o.board) ? o.board.slice(0, DEFI_MOIS_BOARD_MAX).map(r => ({
      rank: defiMoisInt(r?.rank, 1, 1e9), username: defiMoisText(r?.username, 30), avatar: defiMoisText(r?.avatar, 8),
      total: defiMoisInt(r?.total, 0, 200000), me: r?.me === true })).filter(r => r.rank && r.username && r.total !== null) : null;
    return out;
  });
  const last = defiMoisCleanOff(raw.last, (out, o) => {
    out.myTotal = defiMoisInt(o.my_total, 0, 200000) ?? 0;
    out.successPct = defiMoisInt(o.success_pct, 0, 100) ?? 0;
    out.succeeded = o.succeeded === true;
    return out;
  });
  const badges = Array.isArray(raw.badges) ? raw.badges.filter(m => typeof m === 'string' && DEFI_MONTH_RE.test(m)).slice(-120) : [];
  return { current, last, badges };
}
// Défi local relié à ce mois (en cours d'abord, sinon terminé), ou null
function defiMoisLinked(d, month) {
  const list = Object.values(d.defis || {}).filter(c => !c.deleted && c.official === month);
  return list.find(c => !c.endedAt) || list[0] || null;
}
// Cumul du mois d'un défi relié : ses jours de ce mois seulement
function defiMoisTotal(c, month) {
  let t = 0;
  for (const day of Object.keys(c?.log || {})) if (day.startsWith(`${month}-`) && day >= c.start) t += defiDayTotal(c, day);
  return t;
}
// Retard sur le rythme (0 : dans les temps), comme le serveur : depuis le jour où on a rejoint (since, borné au mois),
// jours écoulés jusqu'à la veille sur les jours qui restaient ce jour-là. Rejoindre le 5 : pas en retard le 5
function defiMoisBehind(off, total, today = localISO(), since = defiMoisFirst(off.month)) {
  const first = defiMoisFirst(off.month), last = defiMoisLast(off.month);
  const from = since < first ? first : since > today ? today : since;
  const span = defiDaysBetween(from, last) + 1, elapsed = Math.min(span, Math.max(0, defiDaysBetween(from, today)));
  return Math.max(0, Math.ceil(off.goal * elapsed / span) - total);
}
// Objectif du jour pour finir le mois : le reste à faire réparti sur les jours qui restent (le 1er : le rythme proposé)
function defiMoisDailyGoal(off, today = localISO(), done = 0) {
  const left = Math.max(1, defiDaysBetween(today, defiMoisLast(off.month)) + 1);
  const n = Math.ceil(Math.max(0, off.goal - done) / left);
  return Math.min(DEFI_GOAL_MAX[off.measure], Math.max(1, n));
}
// Rejoindre : le défi local (ordinaire, relié), du jour jusqu'au dernier jour du mois ; { ok, id?, error? }
function defiMoisJoinLocal(d, off, now = Date.now()) {
  const today = localISO(now);
  if (!defiMoisOpen(off, today)) return { ok: false, error: 'closed' };
  const had = defiMoisLinked(d, off.month);
  if (had && !had.endedAt) return { ok: true, id: had.id };
  // Arrêté puis rejoint de nouveau : le même défi reprend (ses reps du mois restent comptées)
  if (had) return defiResume(d, had.id, now) ? { ok: true, id: had.id } : { ok: false, error: 'full' };
  return defiCreate(d, { name: off.exercise, measure: off.measure, goal: defiMoisDailyGoal(off, today),
    length: defiDaysBetween(today, defiMoisLast(off.month)) + 1, official: off.month }, now);
}
// « 2 850 » ou « 15 h 30 », « 56 min », « 45 s »
function defiMoisAmount(n, measure) {
  if (measure !== 'time') return fmtNum(n);
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
  if (h) return `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`;
  return m ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}
// Bilan : « Tu as fait 2 850 sur 3 000, 62 % des participants ont réussi. »
function defiMoisBilanText(last) {
  const who = last.participants <= 1 ? '' : `, ${last.successPct} % des participants ont réussi`;
  return `Tu as fait ${defiMoisAmount(last.myTotal, last.measure)} sur ${defiMoisAmount(last.goal, last.measure)}${who}.`;
}
function defiMoisParticipantsText(n) { return n ? `${fmtNum(n)} participant${n > 1 ? 's' : ''}` : 'Sois le premier à rejoindre'; }

// ── Sur l'appareil ──────────────────────────────────────────

function defiMoisLoad(userId) {
  Object.assign(defiMois, { userId, state: null, at: 0, skip: [], seen: [], pushed: {}, linked: {}, board: false, missingAt: 0 });
  try {
    const v = JSON.parse(localStorage.getItem(DEFI_MOIS_KEY) || 'null');
    if (!v || v.userId !== userId) return;
    const months = a => (Array.isArray(a) ? a.filter(m => typeof m === 'string' && DEFI_MONTH_RE.test(m)).slice(-24) : []);
    defiMois.state = v.state ? defiMoisClean(v.state) : null;
    defiMois.skip = months(v.skip); defiMois.seen = months(v.seen);
    for (const [m, n] of Object.entries(v.pushed || {})) if (DEFI_MONTH_RE.test(m) && Number.isInteger(n)) defiMois.pushed[m] = n;
    for (const [m, id] of Object.entries(v.linked || {})) if (DEFI_MONTH_RE.test(m) && typeof id === 'string') defiMois.linked[m] = id;
    defiMois.board = v.board === true;
    if (Number.isFinite(v.missingAt)) defiMois.missingAt = v.missingAt;
  } catch { /* illisible : on repart de zéro */ }
}
// L'état gardé reprend la forme du serveur (relue par defiMoisClean)
function defiMoisRaw(st) {
  const off = o => o && { month: o.month, title: o.title, exercise: o.exercise, measure: o.measure, goal: o.goal, per_day: o.perDay,
    blurb: o.blurb, participants: o.participants };
  const c = st?.current, l = st?.last;
  return st && { current: c && { ...off(c), joined: c.joined, my_total: c.myTotal, in_board: c.inBoard, on_time_pct: c.onTimePct,
      my_rank: c.myRank, since: c.since, board: c.board }, last: l && { ...off(l), my_total: l.myTotal, success_pct: l.successPct, succeeded: l.succeeded },
    badges: st.badges };
}
function defiMoisKeep() {
  try {
    localStorage.setItem(DEFI_MOIS_KEY, JSON.stringify({ userId: defiMois.userId, state: defiMoisRaw(defiMois.state), skip: defiMois.skip,
      seen: defiMois.seen, pushed: defiMois.pushed, linked: defiMois.linked, board: defiMois.board, missingAt: defiMois.missingAt }));
  } catch { /* stockage plein : rien de grave, l'état se relit */ }
}
// Compte de l'appareil : l'état suit le compte connecté
function defiMoisUser() {
  const id = account.user?.id || null;
  if (id !== defiMois.userId) defiMoisLoad(id);
  return id;
}
function defiMoisCurrent() { defiMoisUser(); return defiMois.state?.current || null; }
function defiMoisBilan() { defiMoisUser(); return defiMois.state?.last || null; }
function defiMoisSkipped(month) { return defiMois.skip.includes(month); }
function defiMoisSeen(month) { return defiMois.seen.includes(month); }
function defiMoisSkip(month) { if (!defiMois.skip.includes(month)) { defiMois.skip = [...defiMois.skip, month].slice(-24); defiMoisKeep(); notifyDefiMois(); } }
function defiMoisUnskip(month) { defiMois.skip = defiMois.skip.filter(m => m !== month); defiMoisKeep(); }
function defiMoisMarkSeen(month) { if (!defiMois.seen.includes(month)) { defiMois.seen = [...defiMois.seen, month].slice(-24); defiMoisKeep(); notifyDefiMois(); } }

// ── Serveur ─────────────────────────────────────────────────

function defiMoisErrorKind(error) {
  if (!error) return null;
  if (error.code === 'PGRST202' || /could not find the function/i.test(String(error.message || ''))) return 'missing';
  const msg = String(error.message || '');
  const k = DEFI_MOIS_ERRORS.find(x => msg.includes(x));
  return k || socialErrorKind(error);
}
async function defiMoisRpc(fn, args) {
  if (!sb || !defiMoisUser()) return { ok: false, kind: 'signed_out' };
  const who = defiMois.userId;
  try {
    const { data: res, error } = await sb.rpc(fn, args);
    if (who !== account.user?.id) return { ok: false, kind: 'signed_out' };
    if (error) {
      const kind = defiMoisErrorKind(error);
      if (kind === 'missing') { defiMois.missingAt = Date.now(); defiMoisKeep(); }
      return { ok: false, kind };
    }
    return { ok: true, data: res };
  } catch (e) {
    return { ok: false, kind: defiMoisErrorKind(e) || 'server' };
  }
}
// Relit l'état (au plus toutes les 10 minutes, sauf force), puis envoie le cumul s'il a changé
async function defiMoisRefresh({ force = false } = {}) {
  if (!defiMoisUser() || defiMois.loading) return;
  const now = Date.now();
  if (defiMois.missingAt && now - defiMois.missingAt < DEFI_MOIS_MISSING_MS) return;
  if (!force && now - defiMois.at < DEFI_MOIS_REFRESH_MS) return;
  defiMois.loading = true;
  try {
    const r = await defiMoisRpc('defi_mois_state', {});
    // Fonction absente (serveur d'avant, ou retour arrière) : plus rien à l'écran, même l'état gardé
    if (!r.ok && r.kind === 'missing') { defiMois.state = null; defiMoisKeep(); }
    if (!r.ok) return;
    defiMois.state = defiMoisClean(r.data);
    defiMois.at = Date.now();
    defiMoisKeep();
    await defiMoisPush();
  } finally { defiMois.loading = false; notifyDefiMois(); }
}
// Cumul du mois en cours (et du mois d'avant, dans le délai) envoyé s'il a changé ; défi relié supprimé : on quitte
async function defiMoisPush(now = Date.now()) {
  const st = defiMois.state, today = localISO(now);
  if (!st) return;
  for (const off of [st.current, st.last]) {
    if (!off || (off === st.current && !off.joined) || today > defiAddDays(defiMoisLast(off.month), DEFI_MOIS_GRACE_DAYS)) continue;
    const id = defiMois.linked[off.month], gone = id && data.defis?.[id]?.deleted;
    if (gone && off === st.current) {
      const r = await defiMoisRpc('defi_mois_leave', { month: off.month });
      if (r.ok || r.kind === 'closed') { delete defiMois.linked[off.month]; off.joined = false; off.participants = Math.max(0, off.participants - 1); defiMoisKeep(); }
      continue;
    }
    const c = defiMoisLinked(data, off.month);
    if (!c) continue;
    if (defiMois.linked[off.month] !== c.id) { defiMois.linked[off.month] = c.id; defiMoisKeep(); }
    const total = Math.min(defiMoisCap(off, today, c.start), defiMoisTotal(c, off.month));
    if (defiMois.pushed[off.month] === total) continue;
    // Jamais un total plus bas que celui du compte s'il ne vient pas d'ici : un défi relié recréé sur cet appareil (synchro
    // pas encore arrivée) ne remet pas le cumul à zéro ; une annulation faite ici, elle, part
    if (defiMois.pushed[off.month] === undefined && total < (off.myTotal || 0)) continue;
    const r = await defiMoisRpc('defi_mois_progress', { month: off.month, total });
    if (r.ok || r.kind === 'closed') { defiMois.pushed[off.month] = total; off.myTotal = total; defiMoisKeep(); }
  }
}
// Après un ajout, une annulation ou une correction sur un défi relié : envoi groupé quelques secondes plus tard
function defiMoisTouched(id) {
  const c = defiGet(data, id);
  if (!c?.official || !defiMois.userId) return;
  clearTimeout(defiMois.pushTimer);
  defiMois.pushTimer = setTimeout(async () => { await defiMoisPush(); notifyDefiMois(); }, DEFI_MOIS_PUSH_MS);
}
// Rejoindre d'un toucher : le serveur d'abord (participation), puis le défi local relié
async function defiMoisJoin(now = Date.now()) {
  const off = defiMoisCurrent();
  if (!off || !defiMoisOpen(off, localISO(now))) return { ok: false, kind: 'closed' };
  const had = defiMoisLinked(data, off.month);
  if (!(had && !had.endedAt) && defiList(data).length >= DEFI_MAX) return { ok: false, kind: 'full' };
  if (!off.joined) {
    const r = await defiMoisRpc('defi_mois_join', { month: off.month, board: defiMois.board && socialEnabled() });
    if (!r.ok) return r;
    defiMois.state = defiMoisClean(r.data);
    defiMois.at = Date.now();
  }
  const cur = defiMois.state?.current || off;
  const local = defiMoisJoinLocal(data, cur, now);
  if (!local.ok) return { ok: false, kind: local.error === 'full' ? 'full' : 'closed' };
  defiMois.linked[cur.month] = local.id;
  defiMoisUnskip(cur.month);
  defiMoisKeep();
  notifyDefiMois();
  return { ok: true, id: local.id };
}
// Signaler ou bloquer quelqu'un du classement, par son pseudo affiché (règle 1.2 d'Apple) ; l'alerte du signalement part
// par la fonction Edge report, comme pour un commentaire
async function defiMoisReport(username, reason) {
  const off = defiMoisCurrent();
  if (!off) return { ok: false, kind: 'not_found' };
  const r = await defiMoisRpc('defi_mois_report', { month: off.month, username, reason });
  if (r.ok && Number.isSafeInteger(r.data)) socialReportAlert(r.data);
  return r;
}
async function defiMoisBlock(username) {
  const off = defiMoisCurrent();
  if (!off) return { ok: false, kind: 'not_found' };
  const r = await defiMoisRpc('defi_mois_block', { month: off.month, username });
  if (r.ok) { await defiMoisRefresh({ force: true }); socialRefresh(); }
  return r;
}
// Apparaître ou non dans le classement (pseudo du Social)
async function defiMoisSetBoard(on) {
  const off = defiMoisCurrent();
  if (!off?.joined) return { ok: false, kind: 'not_found' };
  const r = await defiMoisRpc('defi_mois_board', { month: off.month, on_board: on });
  if (!r.ok) return r;
  off.inBoard = on; defiMois.board = on;
  defiMoisKeep();
  await defiMoisRefresh({ force: true });
  return { ok: true };
}
// Synchro du compte : ajouts d'un autre appareil reçus (merged) → cumul renvoyé tout de suite ; sinon relecture bornée
onAccountChange(kind => {
  if (kind === 'merged' && defiMoisUser()) defiMoisPush().then(notifyDefiMois);
  defiMoisRefresh();
});
