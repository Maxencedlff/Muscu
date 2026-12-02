// ═══════════════════════════════════════════════════════════
//  Partage avec le coach : ce que l'élève choisit de montrer à son coach en plus de ses séances.
//  Contrat : docs/COACH_V1.md, « Partage avec le coach » ; serveur :
//  supabase/migrations/20261031300000_partage_coach.sql. Écrans : js/features/coach-share-ui.js.
//
//  - Tout est décoché par défaut ; le consentement vit sur le serveur (par élève et par coach,
//    horodaté), jamais seulement sur l'appareil. Décocher (ou quitter le coach) efface côté serveur
//    tout ce qui a été envoyé, historique compris.
//  - Aujourd'hui : le poids du corps = les pesées SAISIES dans l'app (data.bodyWeightLog), jamais une
//    pesée lue dans Santé (elles n'entrent jamais dans bodyWeightLog, règle Apple 5.1.3 : voir
//    js/data/store.js). Sommeil, pas et fréquence cardiaque au repos sont prévus (COACH_SHARE_KINDS,
//    open: false) et ne s'affichent pas avant la build HealthKit.
//  - Double barrière : l'app n'envoie que si le serveur vient de dire « coché », et le serveur refuse
//    (not_shared) sans consentement actif.
//  - Les pesées partent dans un stockage dédié (student_share_weights), jamais dans sessions.data
//    (SYNC_LOCAL_ONLY, js/data/sync.js, inchangé). L'envoi remplace la liste : miroir de l'appareil,
//    envoyé au cochage, à une pesée saisie, et à la relecture si l'appareil a déjà envoyé et que ses
//    pesées ont changé (voir coachShareUpload : un autre appareil sans pesées n'écrase rien).
//  - Mensurations (05/11/2026, docs/COACH_SUIVI.md « Bilan ») : même modèle, une case de plus
//    (student_share_measures, data.bodyMeasures), montrée seulement si le serveur l'accepte
//    (student_shares().kinds, migration 20261105010000_partage_mensurations.sql). Jamais les photos.
//  - Suivi de la diète (18/11/2026, js/data/diet-share.js) : même modèle, un résumé par jour (student_share_diet_days),
//    montré seulement si le serveur l'accepte (migration 20261118010000_suivi_diete_coach.sql).
//  - Pas, sommeil et cardio lus dans Santé (25/11/2026, docs/SANTE_COACH.md, js/data/health-days.js) : même modèle,
//    un résumé par jour (student_share_health_days), seulement dans la coquille iOS qui sait les lire (native : la
//    case est cachée ailleurs) et sur un serveur qui l'accepte (migration 20261127050000_sante_coach.sql). C'est la
//    seule donnée de Santé qui quitte l'iPhone, et seulement vers ce coach, avec cet accord ; jamais dans data
//    (copie iCloud, règle Apple 5.1.3(ii)).
// ═══════════════════════════════════════════════════════════
'use strict';

const COACH_SHARE_KEY = 'mdlf_coach_share';   // { userId, coachId, hash } : dernier envoi des pesées de cet appareil (hash null : en attente)
const COACH_SHARE_M_KEY = 'mdlf_coach_share_m';   // même chose pour les mensurations
const COACH_SHARE_D_KEY = 'mdlf_coach_share_d';   // même chose pour le suivi de la diète
const COACH_SHARE_H_KEY = 'mdlf_coach_share_h';   // même chose pour les pas, le sommeil et le cardio de Santé
const COACH_SHARE_MAX = 400;                  // pesées envoyées au plus (comme le serveur et BODY_LOG_MAX)
// Données que l'élève peut partager ; open : affichée et acceptée par le serveur (private.share_kind_open)
const COACH_SHARE_KINDS = [
  { kind: 'weight',     get label() { return t('share2.bodyweight'); }, open: true },
  { kind: 'sleep',      get label() { return t('share2.kindSleep'); }, open: false },
  { kind: 'steps',      get label() { return t('share2.kindSteps'); }, open: false },
  { kind: 'resting_hr', get label() { return t('share2.kindRestingHr'); }, open: false },
  { kind: 'measures',   get label() { return t('share2.measures'); }, open: true },
  // Plans diète du coach (migration 20261106200000) : accord à part, dans Nutrition (js/data/coach-diet.js),
  // jamais dans l'écran « Partager avec mon coach » (own : pas listé ici)
  { kind: 'diet', get label() { return t('share2.kindDiet'); }, open: false, own: true },
  // Suivi de la diète (migration 20261118010000) : repas cochés, eau, sel, écart avec l'objectif, un résumé par jour
  { kind: 'diet_log', get label() { return t('share2.kindDietLog'); }, open: true },
  // Pas, sommeil et cardio de Santé (migration 20261127050000) : un résumé par jour ; native : seulement si la coquille
  // sait les lire (healthDaysSupported, js/data/health-days.js). Remplace sleep et steps, jamais ouverts.
  { kind: 'health', get label() { return t('share2.kindHealth'); }, open: true, native: true },
];
const COACH_SHARE_KIND_IDS = COACH_SHARE_KINDS.map(k => k.kind);
// Bornes de date du serveur (student_share_weights, student_share_measures) : après le 1er janvier 2000,
// au plus 24 h dans le futur. Une valeur hors bornes ferait refuser TOUT l'envoi : elle ne part pas.
const SHARE_DATE_MIN = 946684800000;
const shareDateOk = (d, now = Date.now()) => Number.isFinite(d) && d > SHARE_DATE_MIN && d <= now + 86_400_000;

// Élève : { state: { shares, kinds } | null, loading, error, busy: kind en cours de changement, uploads: envois en
// cours par donnée, again: envoi demandé pendant un autre (par donnée : 'force' pour un geste, 'auto' sinon) }
const coachShare = { userId: null, state: null, loading: false, error: null, busy: null, uploads: {}, again: {} };
let coachShareSeq = 0;   // +1 au changement de compte : une réponse arrivée après n'écrit plus rien
// Coach : pesées partagées par élève { [uid]: { shared, since, weights, loading, error, loadedAt } }
const coachWeights = {};
// Coach : mensurations partagées par élève { [uid]: { shared, since, measures, loading, error, loadedAt, missing } }
const coachMeasures = {};

// ── Logique pure ────────────────────────────────────────────

// Données affichées : ouvertes dans l'app ET acceptées par le serveur (kinds de student_shares ; un
// serveur d'avant les mensurations ne l'envoie pas : le poids seul)
function coachShareKindsShown() {
  const server = coachShare.state?.kinds || ['weight'];
  const native = typeof healthDaysSupported === 'function' && healthDaysSupported();
  return COACH_SHARE_KINDS.filter(k => k.open && server.includes(k.kind) && (!k.native || native));
}

// student_shares() nettoyé : { coach, shares: { [kind]: { grantedAt, n, lastAt } } }, kinds connus seulement
function cleanShareState(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const src = r.shares && typeof r.shares === 'object' && !Array.isArray(r.shares) ? r.shares : {};
  const shares = {};
  COACH_SHARE_KIND_IDS.forEach(k => {
    const v = src[k];
    if (!v || typeof v !== 'object') return;
    const n = Number.isInteger(v.n) && v.n >= 0 ? v.n : 0;
    shares[k] = { grantedAt: coachTime(v.granted_at), n, lastAt: Number.isFinite(Number(v.last_at)) && v.last_at !== null ? Number(v.last_at) : null };
  });
  const kinds = Array.isArray(r.kinds) ? COACH_SHARE_KIND_IDS.filter(k => r.kinds.includes(k)) : ['weight'];
  return { coach: r.coach === true, shares, kinds };
}

// Pesées envoyées : celles saisies dans l'app seulement (bodyWeightLog), nettoyées comme sur l'appareil,
// du plus récent au plus ancien, kg à 2 décimales. Date ramenée au début du jour (heure locale) : le coach
// n'a pas besoin de l'heure de la pesée (minimisation) ; une par jour, comme bodyWeightLog. Rien d'autre de data.
function sharedWeightsPayload(d = data) {
  return cleanBodyWeightLog(d?.bodyWeightLog)
    .map(p => ({ date: new Date(p.date).setHours(0, 0, 0, 0), kg: Math.round(p.kg * 100) / 100 }))
    .filter(p => shareDateOk(p.date)).slice(0, COACH_SHARE_MAX);
}

// Mensurations envoyées : data.bodyMeasures nettoyé (js/data/body-measures.js), date ramenée au début du
// jour, { clé: [{ date, cm }] } du plus récent au plus ancien ; mesures sans valeur absentes. Rien d'autre.
function sharedMeasuresPayload(d = data) {
  const clean = cleanBodyMeasures(d?.bodyMeasures);
  const out = {};
  for (const key of BODY_MEASURE_KEYS) {
    const l = (clean[key] || []).map(p => ({ date: new Date(p.date).setHours(0, 0, 0, 0), cm: p.cm }))
      .filter(p => shareDateOk(p.date)).slice(0, BODY_MEASURE_MAX);
    if (l.length) out[key] = l;
  }
  return out;
}
const measuresCount = m => Object.values(m).reduce((a, l) => a + l.length, 0);
const measuresLast = m => Math.max(0, ...Object.values(m).map(l => l[0]?.date || 0)) || null;

// coach_student_measures() nettoyé : { shared, since, measures: { clé: [{ date, cm }] } } du plus récent
function cleanCoachMeasures(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const shared = r.shared === true;
  const src = shared && r.measures && typeof r.measures === 'object' && !Array.isArray(r.measures) ? r.measures : {};
  const measures = {};
  for (const key of BODY_MEASURE_KEYS) {
    if (!Array.isArray(src[key])) continue;
    const l = src[key].slice(0, BODY_MEASURE_MAX).map(w => ({ date: Number(w?.date), cm: Number(w?.cm) }))
      .filter(w => Number.isFinite(w.date) && w.date > 0 && Number.isFinite(w.cm) && w.cm >= BODY_CM_MIN && w.cm <= BODY_CM_MAX)
      .sort((a, b) => b.date - a.date);
    if (l.length) measures[key] = l;
  }
  return { shared, since: shared ? coachTime(r.since) : null, measures };
}

// coach_student_weights() nettoyé : { shared, since, weights: [{ date, kg }] } du plus récent au plus ancien
function cleanCoachWeights(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const shared = r.shared === true;
  const weights = shared && Array.isArray(r.weights) ? r.weights.slice(0, COACH_SHARE_MAX)
    .map(w => ({ date: Number(w?.date), kg: Number(w?.kg) }))
    .filter(w => Number.isFinite(w.date) && w.date > 0 && Number.isFinite(w.kg) && w.kg >= 25 && w.kg <= 300)
    .sort((a, b) => b.date - a.date) : [];
  return { shared, since: shared ? coachTime(r.since) : null, weights };
}

// coach_student_health() nettoyé : { shared, since, days: [{ day, steps, sleep, cardio }] } du plus récent ; chaque
// valeur entière dans ses bornes (pas 0 à 100 000, minutes 0 à 1 440) ou null ; un jour sans aucune valeur est écarté
const HEALTH_SHARE_DAYS_MAX = 92;
function cleanCoachHealth(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const shared = r.shared === true;
  const int = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : null);
  const seen = new Set();
  const days = shared && Array.isArray(r.days) ? r.days.slice(0, HEALTH_SHARE_DAYS_MAX)
    .map(d => ({ day: typeof d?.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(d.day) ? d.day : null,
      steps: int(d?.steps, 100000), sleep: int(d?.sleep, 1440), cardio: int(d?.cardio, 1440) }))
    .filter(d => d.day && (d.steps !== null || d.sleep !== null || d.cardio !== null) && !seen.has(d.day) && seen.add(d.day))
    .sort((a, b) => (a.day < b.day ? 1 : -1)) : [];
  return { shared, since: shared ? coachTime(r.since) : null, days };
}

// Poids du corps d'une séance d'un élève, reçu du serveur (dernière pesée partagée à sa date), ou null
function cleanSessionBodyKg(v) {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 25 && n <= 300 ? n : null;
}

// ── Élève : état et changements ─────────────────────────────

function coachShareOn(kind) { return !!coachShare.state?.shares?.[kind]; }
// Résumé pour la cellule des Réglages : « Poids du corps », « Poids du corps, Mensurations », « Rien » ;
// null tant que l'état n'est pas lu
function coachShareSummary() {
  if (!coachShare.state) return null;
  const on = coachShareKindsShown().filter(k => coachShareOn(k.kind)).map(k => k.label);
  return on.length ? on.join(', ') : t('share2.nothing');
}

function coachShareReset(userId) {
  coachShareSeq++;
  Object.assign(coachShare, { userId, state: null, loading: false, error: null, busy: null, uploads: {}, again: {} });
  Object.keys(coachWeights).forEach(k => delete coachWeights[k]);
  Object.keys(coachMeasures).forEach(k => delete coachMeasures[k]);
  if (typeof healthDaysReset === 'function') healthDaysReset();
}

// Ce qui part pour chaque donnée envoyée depuis l'appareil : clé de l'empreinte locale, fonction du
// serveur, nom de l'argument, liste de l'appareil
const SHARE_UPLOADS = {
  weight:   { key: COACH_SHARE_KEY, rpc: 'student_share_weights', arg: 'weights', payload: () => sharedWeightsPayload(),
    count: p => p.length, lastAt: p => p[0]?.date ?? null },
  measures: { key: COACH_SHARE_M_KEY, rpc: 'student_share_measures', arg: 'measures', payload: () => sharedMeasuresPayload(),
    count: measuresCount, lastAt: measuresLast },
  diet_log: { key: COACH_SHARE_D_KEY, rpc: 'student_share_diet_days', arg: 'days', payload: () => dietSharePayload(),
    count: p => p.length, lastAt: p => (p[0] ? new Date(`${p[0].day}T00:00:00`).getTime() : null) },
  // Pas, sommeil, cardio : la dernière lecture de Santé (js/data/health-days.js), null tant que rien n'est lu
  health: { key: COACH_SHARE_H_KEY, rpc: 'student_share_health_days', arg: 'days', payload: () => (typeof healthDays === 'object' ? healthDays.list : null),
    count: p => p.length, lastAt: p => (p[0] ? new Date(`${p[0].day}T00:00:00`).getTime() : null) },
};

function readShareSent(key = COACH_SHARE_KEY) {
  try { const c = JSON.parse(localStorage.getItem(key)); return c && c.userId === coachShare.userId ? c : null; }
  catch { return null; }
}
function writeShareSent(v, key = COACH_SHARE_KEY) {
  try { if (v) localStorage.setItem(key, JSON.stringify({ userId: coachShare.userId, ...v })); else localStorage.removeItem(key); }
  catch { /* facultatif : au pire, un envoi de plus */ }
}

// Relit ce que je partage (élève seulement), puis renvoie les pesées si elles ont changé
async function coachShareRefresh() {
  if (!account.user || !coachRole().hasCoach) {
    if (coachShare.state) { coachShare.state = null; writeShareSent(null); writeShareSent(null, COACH_SHARE_M_KEY); writeShareSent(null, COACH_SHARE_D_KEY); writeShareSent(null, COACH_SHARE_H_KEY); notifyCoach(); }
    return false;
  }
  if (coachShare.loading) return false;
  coachShare.loading = true;
  const seq = coachShareSeq;
  const r = await coachRpc('student_shares');
  if (seq !== coachShareSeq) return false;
  coachShare.loading = false;
  if (!r.ok) { coachShare.error = r.kind; notifyCoach(); return false; }
  coachShare.state = cleanShareState(r.data);
  coachShare.error = null;
  notifyCoach();
  await Promise.all([coachShareUpload(), coachShareUploadKind('measures'), coachShareUploadKind('diet_log'), coachShareHealthSync(), dietCoachCarryOver()]);
  return true;
}

// Pas, sommeil, cardio : relus dans Santé (au plus toutes les 10 minutes), puis envoyés s'ils ont changé. force :
// geste ici (case cochée sur cet appareil). Sans la coquille qui sait les lire : rien.
async function coachShareHealthSync({ force = false } = {}) {
  if (!coachShareOn('health') || typeof healthDaysRead !== 'function') return { ok: true, skipped: true };
  const list = await healthDaysRead({ force });
  if (!list) return { ok: true, skipped: true };
  return coachShareUploadKind('health', { force });
}

// Cocher ou décocher une donnée. Cocher le poids (ou les mensurations) envoie aussitôt la liste de l'appareil
async function coachShareSet(kind, on) {
  // Données de l'écran (ouvertes ET annoncées par le serveur), ou plans diète (accord à part, js/data/coach-diet.js)
  if (!coachShareKindsShown().some(k => k.kind === kind) && !COACH_SHARE_KINDS.some(k => k.kind === kind && k.own)) return { ok: false, kind: 'invalid_kind' };
  if (coachShare.busy) return { ok: false, kind: 'busy' };
  coachShare.busy = kind;
  notifyCoach();
  const seq = coachShareSeq;
  // Santé : la fenêtre d'iOS (lecture des pas, du sommeil et des entraînements) s'ouvre à ce geste seulement,
  // avant l'accord côté serveur. iOS ne dit pas si la lecture est accordée : rien n'est bloqué ici.
  if (kind === 'health' && on) await Native.health.authorizeDays();
  if (seq !== coachShareSeq) return { ok: false, kind: 'signed_out' };
  const r = await coachRpc('student_set_share', { kind, enabled: !!on });
  if (seq !== coachShareSeq) return { ok: false, kind: 'signed_out' };
  coachShare.busy = null;
  if (r.ok) {
    coachShare.state = cleanShareState(r.data);
    if (!on && SHARE_UPLOADS[kind]) writeShareSent(null, SHARE_UPLOADS[kind].key);   // tout est effacé côté serveur
  }
  notifyCoach();
  if (r.ok && on && SHARE_UPLOADS[kind]) {
    const u = kind === 'health' ? await coachShareHealthSync({ force: true }) : await coachShareUploadKind(kind, { force: true });
    if (!u.ok) return { ok: true, uploadFailed: u.kind };
  }
  return r;
}

// Envoie les pesées si le poids est partagé et qu'elles ont changé depuis le dernier envoi de cet
// appareil. Hors ligne : retenté à la prochaine relecture.
// force : geste sur cet appareil (case cochée ici, pesée saisie ici) : la liste de l'appareil part.
// Sans geste (relecture) : seulement si cet appareil a déjà envoyé pour ce coach. Les pesées ne se
// synchronisent pas : un second appareil sans pesées n'écrase jamais, à la connexion, celles du premier.
// Même règle pour les mensurations (coachShareUploadKind('measures')) et le suivi de la diète ('diet_log').
// ifChanged : geste ici, mais rien ne part si cet appareil a déjà envoyé exactement ça (save() sans rien de diète).
function coachShareUpload(opts) { return coachShareUploadKind('weight', opts); }
async function coachShareUploadKind(kind, { force = false, ifChanged = false } = {}) {
  const u = SHARE_UPLOADS[kind];
  if (!u || !coachShareOn(kind)) return { ok: true, skipped: true };
  // Envoi déjà en cours : la liste a pu changer depuis son départ (pesée saisie pendant l'envoi) ; il est
  // refait à la fin, avec la liste du moment
  if (coachShare.uploads[kind]) {
    coachShare.again[kind] = force || coachShare.again[kind] === 'force' ? 'force' : 'auto';
    return coachShare.uploads[kind];
  }
  const coachId = myCoach()?.user_id || null;
  const list = u.payload();
  if (list === null) return { ok: true, skipped: true };   // Santé pas encore lue : rien à envoyer
  const hash = syncHash(list);
  const last = readShareSent(u.key);
  const mine = last && last.coachId === coachId;
  if (!force && (!mine || last.hash === hash)) return { ok: true, skipped: true };
  if (ifChanged && mine && last.hash === hash) return { ok: true, skipped: true };
  // Geste ici, premier envoi pour ce coach : marque « en attente » (hash null) posée avant l'envoi, pour
  // qu'un échec (hors ligne) soit retenté à la relecture (mine, et hash différent)
  if (!mine) writeShareSent({ coachId, hash: null }, u.key);
  const seq = coachShareSeq;
  coachShare.uploads[kind] = (async () => {
    const r = await coachRpc(u.rpc, { [u.arg]: list });
    if (seq !== coachShareSeq) return { ok: false, kind: 'signed_out' };
    if (r.ok) {
      writeShareSent({ coachId, hash }, u.key);
      const st = coachShare.state?.shares?.[kind];
      if (st) { st.n = Number.isInteger(r.data) ? r.data : u.count(list); st.lastAt = u.lastAt(list); }
    } else if (r.kind === 'not_shared') {
      // Décoché ailleurs (autre appareil) : l'état se relit
      if (coachShare.state) delete coachShare.state.shares[kind];
    } else if (r.kind === 'rate_limited' || r.kind === 'invalid_data') {
      // Refusé (limite d'envois, donnée hors bornes) : noté, rien de visible ; l'empreinte n'est pas posée, le geste
      // suivant renvoie (audit du 19/11)
      console.warn(`partage ${kind} : envoi refusé (${r.kind}), nouvel essai au prochain geste`);
    }
    notifyCoach();
    return r;
  })();
  let r;
  try { r = await coachShare.uploads[kind]; } finally { coachShare.uploads[kind] = null; }
  const again = coachShare.again[kind];
  if (again && seq === coachShareSeq) {
    delete coachShare.again[kind];
    coachShareUploadKind(kind, { force: again === 'force' });
  }
  return r;
}

// Une pesée vient d'être saisie ou effacée sur cet appareil (geste ici : la liste de l'appareil part)
function coachShareWeightsChanged() {
  if (account.user && coachShareOn('weight')) coachShareUpload({ force: true });
}
// Une mensuration vient d'être saisie, effacée ou importée sur cet appareil
function coachShareMeasuresChanged() {
  if (account.user && coachShareOn('measures')) coachShareUploadKind('measures', { force: true });
}

// ── Coach : pesées d'un élève ───────────────────────────────

function coachWeightsOf(student) {
  return coachWeights[student] ||= { shared: false, since: null, weights: [], loading: false, error: null, loadedAt: 0 };
}
async function coachLoadWeights(student) {
  const f = coachWeightsOf(student);
  if (f.loading) return { ok: true };
  f.loading = true;
  const seq = coachShareSeq;
  const r = await coachRpc('coach_student_weights', { student });
  if (seq !== coachShareSeq) return { ok: false, kind: 'signed_out' };
  f.loading = false;
  if (!r.ok) { f.error = r.kind; notifyCoach(); return r; }
  Object.assign(f, cleanCoachWeights(r.data), { error: null, loadedAt: Date.now() });
  notifyCoach();
  return { ok: true };
}

// ── Coach : mensurations d'un élève ─────────────────────────

function coachMeasuresOf(student) {
  return coachMeasures[student] ||= { shared: false, since: null, measures: {}, loading: false, error: null, loadedAt: 0, missing: false, triedAt: 0 };
}
const COACH_MEASURES_RETRY_MS = 10 * 60_000;   // serveur sans les mensurations : nouvel essai après 10 min (migration appliquée entre-temps)
// Serveur sans les mensurations (PGRST202) : missing, rien ne s'affiche
async function coachLoadMeasures(student, now = Date.now()) {
  const f = coachMeasuresOf(student);
  if (f.loading || (f.missing && now - f.triedAt < COACH_MEASURES_RETRY_MS)) return { ok: true };
  f.triedAt = now;
  f.loading = true;
  const seq = coachShareSeq;
  const r = await coachRpc('coach_student_measures', { student });
  if (seq !== coachShareSeq) return { ok: false, kind: 'signed_out' };
  f.loading = false;
  if (!r.ok) { f.error = r.kind; f.missing = r.kind === 'missing'; notifyCoach(); return r; }
  Object.assign(f, cleanCoachMeasures(r.data), { error: null, loadedAt: Date.now(), missing: false });
  notifyCoach();
  return { ok: true };
}

// ── Déclencheurs ────────────────────────────────────────────

onAccountChange(() => {
  const id = account.user?.id || null;
  if (id !== coachShare.userId) coachShareReset(id);
});
