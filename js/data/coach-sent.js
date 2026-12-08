// ═══════════════════════════════════════════════════════════
//  Coach : rouvrir un programme envoyé (retour du coach Elkoue du 06/12/2026 : dans la fiche de l'élève, la ligne
//  « Programmes envoyés » ne s'ouvrait pas). Logique pure, chargée après js/data/coach.js (sentIntoLocal,
//  cleanSentProgramme) ; écran : action coach-sent-open de js/features/coach-ui.js.
// ═══════════════════════════════════════════════════════════
'use strict';

// Un programme créé sur le site du coach (w_…) n'existe pas dans mes programmes de l'app. Le toucher en fait une copie
// modifiable (programme perso u_…), qui retient l'identifiant d'envoi (sentId) : la renvoyer met à jour le programme
// de l'élève au lieu de lui en envoyer un second. sentSyncAt : date de l'envoi que la copie reproduit ; sentTo : l'élève
// de cette copie ; sentHash : empreinte du programme à cette date (coachCopyHash), pour savoir s'il a été modifié
// sans être renvoyé.
// Une copie PAR ÉLÈVE (relecture du 08/12) : le même programme du site envoyé à deux élèves n'est pas le même chez
// chacun (charges, renvois) ; une seule copie pour tous faisait que l'ouvrir depuis B écrasait, sans rien demander, ce
// qui avait été modifié pour A sans être renvoyé, et le retour par A montrait la version de B. Copie d'avant cette règle
// (sans sentTo) : reprise par le premier élève depuis lequel elle est rouverte.

// Identifiant d'envoi de mon programme local (sa copie : celui du site ; sinon le sien)
function coachSendIdOf(localId, d = data) { return d.userProgrammes?.[localId]?.sentId || localId; }

// Mon programme local pour un identifiant d'envoi : le mien (créé dans l'app, ou intégré), sinon sa copie (celle de cet
// élève, sinon une copie d'avant sans élève ; student omis : une copie quelconque), sinon null
function coachLocalOfSent(sentId, d = data, student = null) {
  const up = d.userProgrammes?.[sentId];
  if (up && !up.archived && !up.fromCoach) return sentId;
  if (!up && PROGRAMMES[sentId] && sentId !== 'custom') return sentId;
  const copies = Object.keys(d.userProgrammes || {}).filter(k => { const x = d.userProgrammes[k]; return x?.sentId === sentId && !x.archived && !x.fromCoach; });
  if (!student) return copies[0] || null;
  return copies.find(k => d.userProgrammes[k].sentTo === student) || copies.find(k => !d.userProgrammes[k].sentTo) || null;
}

// Empreinte d'une copie : séances et exercices, sans les consignes (gardées dans la copie APRÈS l'envoi par l'écran
// Envoyer, coachKeepConsignes : elles la feraient passer pour modifiée)
function coachCopyHash(d, localId) {
  const p = cleanSentProgramme(programmeToSent(d, localId));
  if (!p) return null;
  delete p.consigne;
  p.sessions.forEach(s => s.exercises.forEach(e => { delete e.consigne; }));
  return syncHash(p);
}

// Copie de l'élève modifiée depuis la version qu'elle reproduit, sans être renvoyée (copie d'avant sans empreinte :
// on ne sait pas, donc oui : mieux vaut une question de trop qu'un travail perdu)
function coachCopyModified(d, localId) {
  const up = d.userProgrammes?.[localId];
  if (!up?.sentId) return false;
  return !up.sentHash || up.sentHash !== coachCopyHash(d, localId);
}

// Copie modifiable (créée, ou remise à la version envoyée) du programme envoyé sent sous sentId à l'élève student, à la
// date sentAt. Exercices repris par nom (sentIntoLocal) : charges, reps, techniques, supersets et consignes envoyés gardés.
// → identifiant local, null si l'envoi est illisible
function coachCopySent(d, sentId, raw, sentAt = 0, student = null) {
  const sent = cleanSentProgramme(raw);
  if (!sent || !COACH_PROG_ID_RE.test(sentId)) return null;
  const id = coachLocalOfSent(sentId, d, student) || 'u_' + uid();
  if (!d.userProgrammes[id]) d.userProgrammes[id] = { name: sent.name, sessions: {}, archived: false };
  const sessions = sentIntoLocal(d, id, sent);
  const up = { ...d.userProgrammes[id], name: sent.name, sessions, order: Object.keys(sessions), archived: false, sentId, sentSyncAt: sentAt || 0 };
  if (student) up.sentTo = student;
  if (sent.consigne) up.consigne = sent.consigne; else delete up.consigne;
  d.userProgrammes[id] = up;
  if (!(d.myProgrammes || []).includes(id)) (d.myProgrammes ||= []).push(id);
  const h = coachCopyHash(d, id);
  if (h) up.sentHash = h;
  return id;
}

// ── Ce que l'élève a reçu (déplacé de js/data/coach.js le 08/12 : plafond de taille) ──

// Ce que j'ai vraiment envoyé à cet élève (coach_student_programmes, migration 20261126010000) : les programmes envoyés
// depuis le site du coach (w_…) n'existent pas sur l'iPhone, ni leurs charges. Leurs noms sont retenus dans mes envois
// (coachRecordSent) ; les programmes nettoyés gardés en mémoire une minute. → { ok, data: { [prog_id]: programme }, changed }
// (changed : un nom de plus ou corrigé dans mes envois).
// Serveur sans la fonction (PGRST202) : { ok: false }, l'écran garde ce qu'il sait.
const coachSentProgsMemo = new Map();   // élève → { at, data, pending }
// Envoi réussi depuis cet appareil : la mémoire le reprend. Lecture en cours (partie avant l'envoi) : oubliée, sa réponse
// ne sera pas gardée ; la suivante relit le serveur
function coachSentProgsSet(student, progId, prog) {
  const m = coachSentProgsMemo.get(student);
  if (!m) return;
  if (m.pending || !m.data) { coachSentProgsMemo.delete(student); return; }
  m.data[progId] = JSON.parse(JSON.stringify(prog));
}
function coachLoadSentProgs(student, { maxAge = 60_000 } = {}) {
  const m = coachSentProgsMemo.get(student);
  if (m?.pending) return m.pending;
  if (m?.at && Date.now() - m.at < maxAge) return Promise.resolve(m.data ? { ok: true, data: m.data } : m.fail);
  const pending = (async () => {
    const r = await coachRpc('coach_student_programmes', { student });
    // Envoi fait pendant la lecture (coachSentProgsSet) : réponse périmée, rendue à qui l'attendait mais pas gardée
    const keep = () => coachSentProgsMemo.get(student)?.pending === pending;
    if (!r.ok) { if (keep()) coachSentProgsMemo.set(student, { at: Date.now(), data: null, fail: r }); return r; }   // pas de nouvel essai avant une minute
    const out = {};
    let changed = false;
    const known = coachSentMap()[student] || {};
    for (const x of Array.isArray(r.data) ? r.data : []) {
      if (!x || typeof x.id !== 'string' || !COACH_PROG_ID_RE.test(x.id) || isDietSentId(x.id)) continue;
      const prog = cleanSentProgramme(x.data);
      if (!prog) continue;
      out[x.id] = prog;
      if (sentEntry(known[x.id]).name !== prog.name) { coachRecordSent(student, x.id, coachTime(x.sent_at) ?? sentEntry(known[x.id]).at, prog.name); changed = true; }
    }
    if (keep()) coachSentProgsMemo.set(student, { at: Date.now(), data: out });
    return { ok: true, data: out, changed };
  })();
  coachSentProgsMemo.set(student, { ...(m || {}), pending });
  return pending;
}

// Nom d'un programme que j'ai envoyé : le mien s'il existe encore, sinon celui gardé à l'envoi
function coachSentName(student, progId) {
  if (data.userProgrammes?.[progId] && !data.userProgrammes[progId].archived) return data.userProgrammes[progId].name;
  if (PROGRAMMES[progId] && progId !== 'custom') return PROGRAMMES[progId].name;
  const copy = coachLocalOfSent(progId, data, student);   // programme du site rouvert dans l'app (copie de cet élève)
  if (copy) return data.userProgrammes[copy].name;
  return sentEntry(coachSentMap()[student]?.[progId]).name || data.userProgrammes?.[progId]?.name || 'Programme supprimé';
}
