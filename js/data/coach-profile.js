// ═══════════════════════════════════════════════════════════
//  Fiche profil d'un élève, tenue par son coach (vague B du 04/12/2026, audit « coach pressé », n° 1 et 13) :
//  objectifs, blessures et douleurs, matériel, disponibilités (jours et durée), niveau, allergies, et notes privées
//  du coach (jamais rendues à l'élève). Logique pure partagée par l'app et l'appli web du coach
//  (coach-web/index.html charge ce fichier tel quel), plus les appels de l'app (coachRpc de js/data/coach.js).
//  Écrans : js/features/coach-profile-ui.js (app), coach-web/js/desk/profile.js (site). Contrat : docs/COACH_V1.md,
//  « Fiche profil ».
//
//  - cleanCoachProfile : forme canonique, la seule que le serveur accepte (coach_student_profile_save refuse le reste :
//    invalid_profile). Toutes les clés sont facultatives, une clé vide est absente.
//  - coachProfileFromWelcome : ce que les réponses au bilan « Accueil » (questions aux clés réservées qprof…)
//    mettent dans la fiche ; le serveur applique la même règle et ne remplit que les champs vides.
//  - Serveur sans la fiche (PGRST202 → 'missing') : cprof.available = false, l'app n'affiche rien.
// ═══════════════════════════════════════════════════════════
'use strict';

const PROFILE_TEXT_MAX = 1000;     // objectifs, blessures, allergies, précision du matériel (comme une réponse de bilan)
const PROFILE_NOTES_MAX = 4000;    // notes privées du coach
const PROFILE_MINUTES = [15, 240]; // durée d'une séance
const PROFILE_TEXT_KEYS = ['goals', 'injuries', 'food', 'gearNote'];
const PROFILE_GEAR = [['gym', 'Salle'], ['home', 'Maison'], ['dumbbells', 'Haltères'], ['barbell', 'Barre'], ['machines', 'Machines'],
  ['bands', 'Élastiques'], ['pullup', 'Barre de traction'], ['kettlebell', 'Kettlebell']];
const PROFILE_LEVELS = [['beginner', 'Débutant'], ['intermediate', 'Intermédiaire'], ['advanced', 'Confirmé']];
const PROFILE_DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];   // jour ISO 1 = lundi
const PROFILE_DAY_SHORT = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const PROFILE_DURATIONS = [30, 45, 60, 75, 90, 120];   // choix rapides de la durée (une autre valeur reste affichée)
// Questions du bilan « Accueil » (créé par le serveur) et champ de la fiche qu'elles remplissent
const PROFILE_WELCOME_KEYS = { qprofgoal: 'goals', qprofhurt: 'injuries', qprofgear: 'gearNote', qprofdays: 'days', qproftime: 'minutes', qproflevl: 'level', qproffood: 'food' };

// Fiche canonique : { goals?, injuries?, food?, gearNote?, gear?, days?, minutes?, level? }
function cleanCoachProfile(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const k of PROFILE_TEXT_KEYS) { const t = checkinText(r[k], PROFILE_TEXT_MAX); if (t) out[k] = t; }
  const gear = Array.isArray(r.gear) ? PROFILE_GEAR.map(([k]) => k).filter(k => r.gear.includes(k)) : [];
  if (gear.length) out.gear = gear;
  const days = Array.isArray(r.days) ? [1, 2, 3, 4, 5, 6, 7].filter(d => r.days.includes(d)) : [];
  if (days.length) out.days = days;
  if (typeof r.minutes === 'number' && Number.isFinite(r.minutes)) {
    const m = Math.round(r.minutes);
    if (m >= PROFILE_MINUTES[0] && m <= PROFILE_MINUTES[1]) out.minutes = m;
  }
  if (PROFILE_LEVELS.some(([k]) => k === r.level)) out.level = r.level;
  return out;
}
const cleanCoachProfileNotes = v => checkinText(v, PROFILE_NOTES_MAX);
const coachProfileEmpty = d => !d || !Object.keys(d).length;
const profileSame = (a, b) => JSON.stringify(cleanCoachProfile(a)) === JSON.stringify(cleanCoachProfile(b));

const profileTime = v => { const n = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; };
// Réponse de coach_student_profile / coach_student_profile_save
function cleanCoachProfileReply(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const w = r.welcome && typeof r.welcome === 'object' && typeof r.welcome.request_id === 'string' ? r.welcome : null;
  return { data: cleanCoachProfile(r.data), notes: cleanCoachProfileNotes(r.notes), updatedAt: profileTime(r.updated_at),
    welcome: w ? { requestId: w.request_id, sentAt: profileTime(w.sent_at), answeredAt: profileTime(w.answered_at) } : null };
}
// Réponse de student_profile (jamais de notes)
function cleanStudentProfileReply(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { coach: r.coach === true, data: r.data && typeof r.data === 'object' ? cleanCoachProfile(r.data) : null, updatedAt: profileTime(r.updated_at) };
}

// ── Textes ──────────────────────────────────────────────────
const profileLevelLabel = k => (PROFILE_LEVELS.find(([x]) => x === k) || [])[1] || '';
const profileGearLabels = gear => (gear || []).map(k => (PROFILE_GEAR.find(([x]) => x === k) || [])[1]).filter(Boolean);
// « Du lundi au vendredi », « Tous les jours », « lundi, mercredi et vendredi »
function profileDaysText(days) {
  const d = (days || []).filter(x => x >= 1 && x <= 7);
  if (!d.length) return '';
  if (d.length === 7) return 'Tous les jours';
  if (d.join() === '1,2,3,4,5') return 'Du lundi au vendredi';
  if (d.join() === '6,7') return 'Le week-end';
  const n = d.map(x => PROFILE_DAY_NAMES[x - 1]);
  return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} et ${n.at(-1)}`;
}
// Résumé d'une ligne : « Intermédiaire · 3 j/sem · 60 min · Salle, Haltères » ; '' si rien de tout ça
function profileSummary(d) {
  if (!d) return '';
  return [profileLevelLabel(d.level), d.days?.length ? `${d.days.length} j/sem` : '', d.minutes ? `${d.minutes} min` : '', profileGearLabels(d.gear).join(', ')]
    .filter(Boolean).join(' · ');
}
// Lignes lisibles de la fiche (élève, coach) : [[intitulé, texte]] dans l'ordre de l'écran, sans les vides
function profileRows(d) {
  if (!d) return [];
  const gear = [profileGearLabels(d.gear).join(', '), d.gearNote || ''].filter(Boolean).join(' · ');
  const when = [profileDaysText(d.days), d.minutes ? `${d.minutes} min par séance` : ''].filter(Boolean).join(' · ');
  return [['Objectifs', d.goals], ['Niveau', profileLevelLabel(d.level)], ['Disponibilités', when], ['Matériel', gear],
    ['Blessures et douleurs', d.injuries], ['Allergies et aliments à éviter', d.food]].filter(([, v]) => v);
}

// ── Bilan « Accueil » → fiche ───────────────────────────────
// Mêmes règles que private.profile_fill (supabase/migrations/20261206010000_fiche_eleve.sql), appliquées par le
// serveur à la réponse ; ici pour le faux serveur des tests et pour les vérifier sans base.
const profileFold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const PROFILE_NONE_RE = /^\s*(non|nope|aucune?s?|rien|ras|r\.a\.s\.?|neant|pas de [^,.;]*|-|0)\s*[.!]*\s*$/;
const PROFILE_DAY_RES = [/\blun(di)?\b/, /\bmar(di)?\b/, /\bmer(credi)?\b/, /\bjeu(di)?\b/, /\bven(dredi)?\b/, /\bsam(edi)?\b/, /\bdim(anche)?\b/];
// Jours cités dans un texte libre : « lundi, mercredi », « le week-end », « tous les jours »
function profileDaysFromText(text) {
  const s = profileFold(text);
  if (/(tous les jours|7 ?j(ours)? ?(\/|sur) ?7|chaque jour)/.test(s)) return [1, 2, 3, 4, 5, 6, 7];
  const we = /(week-?end|\bwe\b)/.test(s), wk = /\ben semaine\b/.test(s);
  // « du lundi au vendredi », « sam-lun » (l'intervalle peut passer par le dimanche)
  const keys = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
  const ranges = [...s.matchAll(/\b(lun|mar|mer|jeu|ven|sam|dim)[a-z]*\s*(?:au|a|-|–)\s*(lun|mar|mer|jeu|ven|sam|dim)/g)]
    .map(m => [keys.indexOf(m[1]) + 1, keys.indexOf(m[2]) + 1]);
  const inRange = n => ranges.some(([a, b]) => (a <= b ? n >= a && n <= b : n >= a || n <= b));
  return [1, 2, 3, 4, 5, 6, 7].filter(n => (we && n >= 6) || (wk && n <= 5) || inRange(n) || PROFILE_DAY_RES[n - 1].test(s));
}
const PROFILE_GEAR_RES = { gym: /(salle|club|\bgym|fitness)/, home: /(maison|domicile|chez moi|appart|garage)/, dumbbells: /haltere/,
  barbell: /\bbarres?\b(?! (de|a) traction)/, machines: /(machine|poulie)/, bands: /(elastique|\bbandes?\b)/, pullup: /(traction|pull ?-?up)/, kettlebell: /kettle/ };
function profileGearFromText(text) {
  const s = profileFold(text);
  return PROFILE_GEAR.map(([k]) => k).filter(k => PROFILE_GEAR_RES[k].test(s));
}
// answers : { clé: valeur } d'une demande répondue (formes de checkinValueClean) → morceau de fiche canonique
function coachProfileFromWelcome(answers) {
  const a = answers && typeof answers === 'object' ? answers : {};
  const raw = k => (typeof a[k] === 'string' ? checkinText(a[k], PROFILE_TEXT_MAX) : '');
  const some = k => { const t = raw(k); return t && !PROFILE_NONE_RE.test(profileFold(t)) ? t : ''; };
  const out = { goals: some('qprofgoal'), injuries: some('qprofhurt'), food: some('qproffood'), gearNote: some('qprofgear') };
  if (out.gearNote) out.gear = profileGearFromText(out.gearNote);
  if (raw('qprofdays')) out.days = profileDaysFromText(raw('qprofdays'));
  if (typeof a.qproftime === 'number' && Math.round(a.qproftime) >= 1) out.minutes = Math.min(PROFILE_MINUTES[1], Math.max(PROFILE_MINUTES[0], Math.round(a.qproftime)));
  if (typeof a.qproflevl === 'number') out.level = a.qproflevl <= 2 ? 'beginner' : a.qproflevl === 3 ? 'intermediate' : 'advanced';
  return cleanCoachProfile(out);
}
// Champs vides de la fiche remplis par fill, jamais d'écrasement
function coachProfileFillEmpty(profile, fill) {
  const p = cleanCoachProfile(profile), f = cleanCoachProfile(fill);
  for (const k of Object.keys(f)) if (p[k] === undefined) p[k] = f[k];
  return cleanCoachProfile(p);
}

// ── App : appels au serveur ─────────────────────────────────
// coach : { [élève]: { data, notes, updatedAt, welcome, at } } ; mine : ma fiche d'élève ({ data, updatedAt }) ;
// available : null tant que rien n'est lu, false sans la migration
const cprof = { userId: null, available: null, coach: {}, mine: null, mineAt: 0, busy: false };
let cprofSeq = 0;
function cprofNote(r) { if (!r.ok && r.kind === 'missing') cprof.available = false; else if (r.ok) cprof.available = true; }

async function coachProfileLoad(uid) {
  if (!account.user || cprof.available === false) return false;
  const seq = cprofSeq;
  const r = await coachRpc('coach_student_profile', { student: uid });
  if (seq !== cprofSeq) return false;
  cprofNote(r);
  if (r.ok) cprof.coach[uid] = { ...cleanCoachProfileReply(r.data), at: Date.now() };
  notifyCoach();
  return r.ok;
}
// → { ok } ou { ok: false, kind }
async function coachProfileSave(uid, data, notes) {
  if (cprof.busy) return { ok: false, kind: 'busy' };
  cprof.busy = true;
  const seq = cprofSeq;
  const r = await coachRpc('coach_student_profile_save', { student: uid, data: cleanCoachProfile(data), notes: cleanCoachProfileNotes(notes) });
  if (seq !== cprofSeq) return { ok: false, kind: 'signed_out' };
  cprof.busy = false;
  cprofNote(r);
  if (r.ok) cprof.coach[uid] = { ...cleanCoachProfileReply(r.data), at: Date.now() };
  notifyCoach();
  return r.ok ? { ok: true } : r;
}
async function studentProfileLoad({ minAge = 60_000 } = {}) {
  if (!account.user || cprof.available === false) return false;
  if (minAge && cprof.mine && Date.now() - cprof.mineAt < minAge) return true;
  const seq = cprofSeq;
  const r = await coachRpc('student_profile');
  if (seq !== cprofSeq) return false;
  cprofNote(r);
  if (r.ok) { cprof.mine = cleanStudentProfileReply(r.data); cprof.mineAt = Date.now(); }
  notifyCoach();
  return r.ok;
}

onAccountChange(() => {
  const id = account.user?.id || null;
  if (id === cprof.userId) return;
  cprofSeq++;
  Object.assign(cprof, { userId: id, available: null, coach: {}, mine: null, mineAt: 0, busy: false });
});
