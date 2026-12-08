// ═══════════════════════════════════════════════════════════
//  Coach, dans l'app : demander un bilan à un élève (retours de Sophie, coach, 26/11/2026 : « pas d'action Envoyer un
//  bilan », elle l'avait écrit en commentaire de séance). Même fonction que l'appli web du coach : un modèle de bilan
//  (coach_checkin_setup), envoyé tout de suite (coach_checkin_send_now) ; l'élève le remplit dans son app
//  (js/features/checkin-ui.js). Contrat : docs/BILANS.md. Sans données d'écran ; écran : js/features/coach-checkin-send-ui.js.
//
//  - Mes modèles : ceux créés sur coach.mdlf.app ; sans modèle, les modèles fournis (CHECKIN_STARTERS, js/data/checkins.js)
//    sont enregistrés à la volée (coach_template_save) au moment de l'envoi, avec les suivis par défaut.
//  - Serveur sans les bilans (PGRST202) : available = false, l'action n'apparaît pas.
//  - Dernière demande de l'élève (coach_student_checkins, 3 au plus) : « Demandé le 24 nov., pas encore rempli ».
// ═══════════════════════════════════════════════════════════
'use strict';

const COACH_CK_MAX_AGE_MS = 60_000;
// available : null tant que rien n'est lu, false sans la migration des bilans ; error : refus de la dernière lecture
const coachCk = { userId: null, available: null, templates: null, loadedAt: 0, loading: false, error: null, students: {} };
let coachCkSeq = 0;
// Lecture des modèles en cours (une seule à la fois : un second appel attend la même) ; modèles fournis enregistrés
// par cet appareil, numérotés, pour qu'une lecture partie avant leur enregistrement ne les fasse pas oublier
let coachCkLoadP = null, coachCkSaveN = 0, coachCkSaved = [];
// Enregistrements des modèles fournis, un à la fois (double toucher, deux fiches d'élève) : jamais deux fois le même
let coachCkStarterQ = Promise.resolve();

function coachCkReset(userId) {
  coachCkSeq++;
  coachCkLoadP = null; coachCkSaved = [];
  Object.assign(coachCk, { userId, available: null, templates: null, loadedAt: 0, loading: false, error: null, students: {} });
}

// Modèles enregistrés, nettoyés : [{ id, name, items }]
function cleanCkTemplates(raw) {
  return (Array.isArray(raw?.templates) ? raw.templates : [])
    .filter(t => t && typeof t.id === 'string' && typeof t.name === 'string' && t.name.trim())
    .map(t => ({ id: t.id, name: t.name.trim().slice(0, CHECKIN_NAME_MAX), items: checkinItemsClean(t.items) }))
    .filter(t => t.items.length);
}
// Demandes d'un élève : [{ id, name, sentAt, answeredAt, cancelled }] du plus récent
function cleanCkRequests(raw) {
  const t = v => { const n = Date.parse(v); return Number.isFinite(n) ? n : null; };
  return (Array.isArray(raw) ? raw : []).filter(r => r && typeof r.id === 'string')
    .map(r => ({ id: r.id, name: String(r.name || 'Bilan').slice(0, CHECKIN_NAME_MAX), sentAt: t(r.sent_at), answeredAt: t(r.answered_at), cancelled: !!r.cancelled_at }))
    .filter(r => r.sentAt !== null).sort((a, b) => b.sentAt - a.sentAt);
}

// Modèles du coach. minAge : liste gardée si elle a moins de minAge ms (0 : relue). Une lecture déjà en cours est
// attendue, jamais ignorée (avant : « Envoyer un bilan » touché pendant la lecture de la fiche montrait les modèles
// fournis à un coach qui en avait, et l'envoi en enregistrait un double : relecture du 08/12). → true si lue
async function coachCkSetupLoad({ minAge = COACH_CK_MAX_AGE_MS } = {}) {
  if (!account.user || coachCk.available === false) return coachCk.available === true;
  if (coachCkLoadP) return coachCkLoadP;
  if (minAge && coachCk.templates && Date.now() - coachCk.loadedAt < minAge) return true;
  coachCk.loading = true;
  const seq = coachCkSeq, n0 = coachCkSaveN;
  const p = coachCkLoadP = (async () => {
    const r = await coachRpc('coach_checkin_setup');
    if (seq !== coachCkSeq) return false;
    coachCk.loading = false;
    if (r.ok) {
      const list = cleanCkTemplates(r.data);
      for (const x of coachCkSaved) if (x.n > n0 && !list.some(t => t.id === x.tpl.id)) list.push(x.tpl);
      Object.assign(coachCk, { available: true, templates: list, loadedAt: Date.now(), error: null });
    } else {
      coachCk.error = r.kind || 'server';
      if (r.kind === 'missing') coachCk.available = false;
    }
    notifyCoach();
    return r.ok;
  })();
  try { return await p; } finally { if (coachCkLoadP === p) coachCkLoadP = null; }
}
async function coachCkStudentLoad(uid) {
  if (!account.user || coachCk.available === false) return false;
  const seq = coachCkSeq;
  const r = await coachRpc('coach_student_checkins', { student: uid, lim: 3 });
  if (seq !== coachCkSeq) return false;
  if (r.ok) coachCk.students[uid] = { list: cleanCkRequests(r.data), loadedAt: Date.now() };
  else if (r.kind === 'missing') coachCk.available = false;
  notifyCoach();
  return r.ok;
}
function coachCkLatest(uid) { return coachCk.students[uid]?.list?.find(r => !r.cancelled) || null; }

// Identifiant du modèle fourni n° i chez le coach : le sien s'il l'a déjà (même nom), sinon enregistré maintenant avec
// les suivis par défaut. Un seul à la fois, la liste relue d'abord : deux envois (deux élèves, double toucher, lecture
// en cours) ne l'enregistrent jamais deux fois (relecture du 08/12 : un modèle de plus à chaque envoi, et le serveur
// ne voyait plus « déjà à remplir », chaque double étant un autre modèle). → { ok, id } ou { ok: false, kind }
function coachCkStarterId(i) {
  const run = coachCkStarterQ.then(() => coachCkStarterIdNow(i));
  coachCkStarterQ = run.catch(() => {});
  return run;
}
async function coachCkStarterIdNow(i) {
  const s = CHECKIN_STARTERS[i];
  if (!s) return { ok: false, kind: 'server' };
  const name = String(s.name).trim().slice(0, CHECKIN_NAME_MAX);
  if (!(await coachCkSetupLoad({ minAge: 0 })) && !coachCk.templates) return { ok: false, kind: coachCk.error || 'server' };
  const have = (coachCk.templates || []).find(t => t.name === name);
  if (have) return { ok: true, id: have.id };
  const saved = await coachRpc('coach_template_save', { id: null, name, items: checkinStarterItems(s) });
  // 50 modèles au plus (serveur) : le message des modèles, pas celui des phases du planning
  if (!saved.ok) return saved.kind === 'too_many' ? { ...saved, kind: 'template_limit' } : saved;
  const tpl = cleanCkTemplates({ templates: [saved.data] })[0];
  if (!tpl) return { ok: false, kind: 'server' };
  coachCkSaved.push({ n: ++coachCkSaveN, tpl });
  (coachCk.templates ||= []).push(tpl);
  return { ok: true, id: tpl.id };
}

// Envoi à un élève. choice = { template: id } (un de mes modèles) ou { starter: i } (modèle fourni : le mien s'il existe,
// enregistré sinon). → { ok, sent } : sent = 0 quand une demande du même modèle est encore ouverte (le serveur ne la
// double pas). Limite du serveur (30 envois sur 24 h) : checkin_rate, avec sa vraie durée
async function coachCkSend(uid, choice) {
  let id = choice?.template || null;
  if (!id) {
    const t = await coachCkStarterId(choice?.starter);
    if (!t.ok) return t;
    id = t.id;
  }
  const r = await coachRpc('coach_checkin_send_now', { template: id, students: [uid] });
  if (!r.ok) {
    if (r.kind === 'rate_limited') return { ...r, kind: 'checkin_rate' };
    // Modèle supprimé sur le site entre-temps : la liste sera relue au prochain choix
    if (r.kind === 'not_found') { coachCk.loadedAt = 0; return { ...r, kind: 'checkin_gone' }; }
    return r;
  }
  await coachCkStudentLoad(uid);
  return { ok: true, sent: Number(r.data?.sent) || 0 };
}

onAccountChange(() => {
  const id = account.user?.id || null;
  if (id !== coachCk.userId) coachCkReset(id);
});
