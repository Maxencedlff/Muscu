// ═══════════════════════════════════════════════════════════
//  Annuaire des coachs, demandes pour rejoindre, coach qui redevient pratiquant : appels au serveur et logique pure,
//  sans affichage. Contrat : docs/COACHS_V2.md ; migrations 20261204020000_annuaire_coachs.sql et
//  20261204030000_passage_coach.sql. Écrans : js/features/coach-dir-ui.js et js/features/coach-step-ui.js.
//
//  - Annuaire FACULTATIF : le coach choisit d'y figurer (pseudo, ville ou « en ligne », 0 à 4 spécialités, limite
//    d'élèves bornée par son palier). Rien d'autre n'est visible : ni son nombre d'élèves, ni sa formule, ni sa carte.
//  - Élève : recherche par nom, spécialité, ville, « en ligne » ; « Demander à rejoindre » (une demande en attente au
//    plus, sans texte libre). Règle des mineurs du Social : 15 ans déclarés (age_ok), et l'annuaire est caché quand la
//    tranche d'âge d'Apple ne l'exclut pas ou impose les Limites de communication (socialHiddenByAge).
//  - Coach : demandes reçues, Accepter (le serveur crée le lien, palier relu) ou Refuser.
//  - Coach qui arrête (coach_step_down) : ses élèves sont prévenus (student_farewell, lu une fois) et détachés.
//  - Serveur sans ces migrations (PGRST202) : coachDir.missing / coachStep.missing, les entrées se cachent.
//  - Résultats : { ok: true, data } ou { ok: false, kind }. Les écrans s'abonnent par onCoachChange (un seul redessin).
// ═══════════════════════════════════════════════════════════
'use strict';

// Liste fermée, même ordre et mêmes clés que private.coach_specialties()
const COACH_SPECIALTIES = [
  ['muscu', 'Musculation'], ['force', 'Force'], ['masse', 'Prise de muscle'], ['perte', 'Perte de poids'],
  ['forme', 'Remise en forme'], ['prepa', 'Préparation physique'], ['debutant', 'Débutants'], ['feminin', 'Coaching féminin'],
  ['senior', 'Seniors'], ['nutrition', 'Nutrition'],
];
const COACH_SPECIALTY_MAX = 4;
const COACH_CITY_MAX = 60;
const COACH_DIR_PAGE = 30;
const COACH_DIR_LIMITS = [null, 5, 10, 15, 20, 30, 50, 100];   // limite d'élèves proposée (null : celle du palier)
const COACH_FAREWELL_KEY = 'mdlf_coach_farewell';   // { userId, name, at } : adieu déjà montré sur cet appareil

const coachDir = { userId: null, missing: false, me: null, meError: null, meLoading: false, inbox: null, ask: null, results: null,
  query: { q: '', specialty: '', city: '', online: false }, page: 0, more: false, searching: false, again: null, searchError: null, cards: new Map() };
const coachStep = { userId: null, missing: false, farewell: null };
let coachDirSeq = 0;

// ── Logique pure ────────────────────────────────────────────

const dirStr = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
function specialtyLabel(k) { return COACH_SPECIALTIES.find(s => s[0] === k)?.[1] || null; }
function cleanSpecialties(list) {
  const keys = COACH_SPECIALTIES.map(s => s[0]);
  return Array.isArray(list) ? [...new Set(list.filter(k => keys.includes(k)))].slice(0, COACH_SPECIALTY_MAX) : [];
}
// Ville saisie : invisibles retirés, espaces resserrées ; null si vide
function cleanCity(raw) {
  // eslint-disable-next-line no-control-regex -- les caractères de contrôle sont justement ceux à retirer
  const c = String(raw ?? '').replace(/[​-‏‪-‮⁦-⁩﻿]/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return c || null;
}
// Fiche d'un coach de l'annuaire, telle que l'app l'accepte ; null si inutilisable
function cleanDirCard(raw) {
  const p = cleanPerson(raw);
  if (!p || !p.username) return null;
  return { ...p, city: dirStr(raw.city, COACH_CITY_MAX) || null, online: raw.online === true, specialties: cleanSpecialties(raw.specialties),
    badge: raw.badge === true, open: raw.open !== false, asked: raw.asked === true };
}
// « Lyon · En ligne » (ville, puis en ligne)
function dirPlaceText(c) { return [c?.city, c?.online ? 'En ligne' : ''].filter(Boolean).join(' · '); }
// Ma fiche (coach)
function cleanDirMe(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const n = v => (Number.isInteger(v) && v >= 0 ? v : null);
  return { listed: r.listed === true, city: dirStr(r.city, COACH_CITY_MAX) || null, online: r.online === true,
    specialties: cleanSpecialties(r.specialties), max_students: n(r.max_students) || null, tier_limit: n(r.tier_limit),
    students: n(r.students) ?? 0, open: r.open !== false, pending: n(r.pending) ?? 0 };
}
// Places affichées au coach : la plus petite de sa limite et de son palier (null : sans limite connue)
function dirPlaces(me) {
  if (!me) return null;
  const lims = [me.max_students, me.tier_limit].filter(v => Number.isInteger(v));
  return lims.length ? Math.min(...lims) : null;
}
// Ma demande en attente et les refus récents (élève)
function cleanAskState(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { pending: cleanPerson(r.pending), declined: cleanPeople(r.declined) };
}
function cleanFarewell(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string') return null;
  const at = Date.parse(raw.at), until = Date.parse(raw.cover_until);
  return { name: raw.name.slice(0, 40), at: Number.isFinite(at) ? at : null, cover_until: Number.isFinite(until) ? until : null };
}

const COACH_DIR_ERRORS = ['age_required', 'declined', 'coach_full', 'place_required', 'invalid_city', 'invalid_specialty', 'invalid_limit'];
const COACH_DIR_TEXT = {
  age_required: 'L\'annuaire des coachs est réservé aux 15 ans et plus.',
  get declined() { return `${coachWord('Ce')} a déjà répondu à ta demande. Tu pourras redemander dans 30 jours.`; },
  get coach_full() { return `${coachWord('Ce')} n'a plus de place pour l'instant.`; },
  place_required: 'Indique ta ville, ou coche « En ligne ».',
  invalid_city: 'Écris ta ville en 2 à 60 caractères.',
  invalid_specialty: 'Choisis au plus 4 spécialités dans la liste.',
  invalid_limit: 'Choisis une limite de 1 à 1 000 élèves.',
  get not_found() { return `${coachWord('Ce')} n'est plus dans l'annuaire.`; },
  get tier_full() { return 'Tu as atteint ta limite d\'élèves : relève-la, ou passe au palier supérieur.'; },
};
function coachDirErrorKind(error) {
  const msg = String(error?.message || error?.error || '');
  for (const k of COACH_DIR_ERRORS) if (msg.includes(k)) return k;
  return coachErrorKind(error);
}
function coachDirErrorText(kind) { return COACH_DIR_TEXT[kind] || coachErrorText(kind); }
// Réponse du coach à une demande : textes vus par le coach (pas ceux de l'élève)
const COACH_ASK_TEXT = { not_found: 'Cette demande n\'existe plus.', get already_coached() { return `Cet élève suit déjà ${coachWord('un')}.`; } };
function coachAskErrorText(kind) { return COACH_ASK_TEXT[kind] || coachDirErrorText(kind); }

// ── Appels au serveur ───────────────────────────────────────

async function coachDirRpc(fn, args) {
  if (!sb || !account.user) return { ok: false, kind: 'signed_out' };
  const seq = coachDirSeq;
  try {
    const { data: res, error } = await sb.rpc(fn, args);
    if (seq !== coachDirSeq) return { ok: false, kind: 'signed_out' };
    if (error) {
      const kind = coachDirErrorKind(error);
      if (kind === 'missing') { if (fn === 'coach_step_down' || fn.startsWith('student_farewell')) coachStep.missing = true; else coachDir.missing = true; }
      return { ok: false, kind };
    }
    return { ok: true, data: res };
  } catch (e) {
    return { ok: false, kind: coachDirErrorKind(e) || 'server' };
  }
}
function coachDirReset(userId) {
  coachDirSeq++;
  Object.assign(coachDir, { userId, missing: false, me: null, meError: null, meLoading: false, inbox: null, ask: null, results: null, page: 0, more: false,
    searching: false, again: null, searchError: null, cards: new Map() });
  coachDir.query = { q: '', specialty: '', city: '', online: false };
  Object.assign(coachStep, { userId, missing: false, farewell: null });
}

// Coach : ma fiche
async function coachDirLoadMe() {
  coachDir.meLoading = true;
  const r = await coachDirRpc('coach_directory_me');
  coachDir.meLoading = false;
  if (r.ok) { coachDir.me = cleanDirMe(r.data); coachDir.meError = null; } else coachDir.meError = r.kind;
  notifyCoach();
  return r;
}
// Coach : enregistrer ma fiche (vérifiée ici d'abord, aux bornes du serveur)
async function coachDirSave({ listed, city, online, specialties, max_students: max }) {
  const c = cleanCity(city);
  if (c && ([...c].length < 2 || [...c].length > COACH_CITY_MAX)) return { ok: false, kind: 'invalid_city' };
  const sp = cleanSpecialties(specialties);
  if (Array.isArray(specialties) && new Set(specialties).size > COACH_SPECIALTY_MAX) return { ok: false, kind: 'invalid_specialty' };
  if (listed && !c && !online) return { ok: false, kind: 'place_required' };
  const r = await coachDirRpc('coach_directory_set', { listed: listed === true, city: c, online: online === true, specialties: sp,
    max_students: Number.isInteger(max) && max >= 1 ? max : null });
  if (r.ok) { coachDir.me = cleanDirMe(r.data); notifyCoach(); }
  return r.ok ? { ok: true, data: coachDir.me } : r;
}
// Âge déclaré : la case « J'ai 15 ans ou plus » de cette session, ou le social déjà activé (il l'a demandé)
function coachDirAgeOk(ageOk) { return ageOk === true || (typeof socialEnabled === 'function' && socialEnabled()); }

// Élève : recherche (page 0 : nouvelle liste ; page suivante : ajoutée)
async function coachDirSearch({ ageOk = false, more = false } = {}) {
  // Déjà en cours : relancée à la fin avec la saisie du moment (la dernière frappe ou le dernier filtre n'est jamais perdu)
  if (coachDir.searching) { coachDir.again = { ageOk, more: more && coachDir.again?.more !== false }; return { ok: false, kind: 'busy' }; }
  const q = coachDir.query, page = more ? coachDir.page + 1 : 0;
  coachDir.searching = true;
  notifyCoach();
  const r = await coachDirRpc('coach_directory_search', { q: q.q.trim() || null, specialty: q.specialty || null, city: cleanCity(q.city),
    online_only: q.online === true, age_ok: coachDirAgeOk(ageOk), page });
  coachDir.searching = false;
  if (r.ok) {
    const list = (Array.isArray(r.data?.coaches) ? r.data.coaches : []).map(cleanDirCard).filter(Boolean);
    for (const c of list) coachDir.cards.set(c.user_id, c);
    coachDir.results = more && coachDir.results ? [...coachDir.results, ...list.filter(c => !coachDir.results.some(x => x.user_id === c.user_id))] : list;
    coachDir.page = page;
    coachDir.more = r.data?.more === true;
    coachDir.searchError = null;
  } else coachDir.searchError = r.kind;
  notifyCoach();
  const again = coachDir.again;
  coachDir.again = null;
  if (again) return coachDirSearch(again);
  return r;
}
// Fiche d'un coach (lien direct ou retour sur la fiche) : relue au serveur, gardée avec les résultats
async function coachDirCardLoad(uid, { ageOk = false } = {}) {
  const r = await coachDirRpc('coach_directory_card', { coach: uid, age_ok: coachDirAgeOk(ageOk) });
  if (r.ok) { const c = cleanDirCard(r.data); if (c) coachDir.cards.set(uid, c); } else if (r.kind === 'not_found') coachDir.cards.delete(uid);
  notifyCoach();
  return r;
}
function coachDirCard(uid) { return coachDir.cards.get(uid) || null; }

// Élève : ma demande en attente, demander, annuler
async function coachAskLoad() {
  const r = await coachDirRpc('student_join_state');
  if (r.ok) coachDir.ask = cleanAskState(r.data);
  notifyCoach();
  return r;
}
async function coachAsk(uid, { ageOk = false } = {}) {
  const r = await coachDirRpc('coach_join_ask', { coach: uid, age_ok: coachDirAgeOk(ageOk) });
  if (r.ok) {
    coachDir.ask = cleanAskState(r.data);
    for (const c of coachDir.cards.values()) c.asked = c.user_id === uid;
    if (coachDir.results) for (const c of coachDir.results) c.asked = c.user_id === uid;
    notifyCoach();
  }
  return r;
}
async function coachAskCancel() {
  const r = await coachDirRpc('coach_join_cancel');
  if (r.ok) {
    coachDir.ask = cleanAskState(r.data);
    for (const c of coachDir.cards.values()) c.asked = false;
    notifyCoach();
  }
  return r;
}
function coachAskPending() { return coachDir.ask?.pending || null; }

// Coach : demandes reçues, répondre
async function coachInboxLoad() {
  const r = await coachDirRpc('coach_join_inbox');
  if (r.ok) coachDir.inbox = { requests: cleanPeople(r.data?.requests), open: r.data?.open !== false };
  notifyCoach();
  return r;
}
function coachInboxCount() { return coachDir.inbox ? coachDir.inbox.requests.length : coachDir.me?.pending || 0; }
async function coachAnswer(uid, accept) {
  const r = await coachDirRpc('coach_join_answer', { student: uid, accept: accept === true });
  // Réponse donnée, ou demande disparue entre-temps : la ligne part de la liste
  if (r.ok || r.kind === 'not_found' || r.kind === 'already_coached') {
    if (coachDir.inbox) coachDir.inbox.requests = coachDir.inbox.requests.filter(p => p.user_id !== uid);
    if (coachDir.me) coachDir.me.pending = Math.max(0, coachDir.me.pending - 1);
    notifyCoach();
  }
  if (r.ok && accept && typeof coachRefresh === 'function') coachRefresh();
  return r;
}

// ── Coach qui redevient pratiquant ──────────────────────────

// { students, coach_product } ; ensuite le rôle et la fiche sont relus
async function coachStepDown() {
  const r = await coachDirRpc('coach_step_down');
  if (!r.ok) return r;
  const n = Number.isInteger(r.data?.students) ? r.data.students : 0;
  const product = typeof r.data?.coach_product === 'string' && planIsCoach(r.data.coach_product) ? r.data.coach_product : null;
  coachDir.me = null; coachDir.inbox = null;
  if (typeof coachRefresh === 'function') await coachRefresh();
  if (typeof coachProRefresh === 'function') await coachProRefresh();
  return { ok: true, data: { students: n, coach_product: product } };
}

// Élève : adieu de mon ancien coach, lu une fois (montré, puis noté vu au serveur et sur l'appareil)
function farewellShownHere(f) {
  try { const c = JSON.parse(localStorage.getItem(COACH_FAREWELL_KEY)); return !!c && c.userId === coachStep.userId && c.name === f.name && c.at === f.at; }
  catch { return false; }
}
async function coachFarewellLoad() {
  if (coachStep.missing) return null;
  const r = await coachDirRpc('student_farewell');
  const f = r.ok ? cleanFarewell(r.data) : null;
  coachStep.farewell = f && !farewellShownHere(f) ? f : null;
  notifyCoach();
  return coachStep.farewell;
}
async function coachFarewellSeen() {
  const f = coachStep.farewell;
  coachStep.farewell = null;
  if (f) { try { localStorage.setItem(COACH_FAREWELL_KEY, JSON.stringify({ userId: coachStep.userId, name: f.name, at: f.at })); } catch { /* facultatif */ } }
  notifyCoach();
  return coachDirRpc('student_farewell_seen');
}

onAccountChange(() => {
  const id = account.user?.id || null;
  if (id !== coachDir.userId) coachDirReset(id);
});
