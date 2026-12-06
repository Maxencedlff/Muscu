// ═══════════════════════════════════════════════════════════
//  Coach : rouvrir un programme envoyé (retour du coach Elkoue du 06/12/2026 : dans la fiche de l'élève, la ligne
//  « Programmes envoyés » ne s'ouvrait pas). Logique pure, chargée après js/data/coach.js (sentIntoLocal,
//  cleanSentProgramme) ; écran : action coach-sent-open de js/features/coach-ui.js.
// ═══════════════════════════════════════════════════════════
'use strict';

// Un programme créé sur le site du coach (w_…) n'existe pas dans mes programmes de l'app. Le toucher en fait une copie
// modifiable (programme perso u_…), qui retient l'identifiant d'envoi (sentId) : la renvoyer met à jour le programme
// de l'élève au lieu de lui en envoyer un second. sentSyncAt : date de l'envoi que la copie reproduit.

// Identifiant d'envoi de mon programme local (sa copie : celui du site ; sinon le sien)
function coachSendIdOf(localId, d = data) { return d.userProgrammes?.[localId]?.sentId || localId; }

// Mon programme local pour un identifiant d'envoi : le mien (créé dans l'app, ou intégré), sinon sa copie, sinon null
function coachLocalOfSent(sentId, d = data) {
  const up = d.userProgrammes?.[sentId];
  if (up && !up.archived && !up.fromCoach) return sentId;
  if (!up && PROGRAMMES[sentId] && sentId !== 'custom') return sentId;
  return Object.keys(d.userProgrammes || {}).find(k => { const x = d.userProgrammes[k]; return x?.sentId === sentId && !x.archived && !x.fromCoach; }) || null;
}

// Copie modifiable (créée, ou remise à la version envoyée) du programme envoyé sent sous sentId, à la date sentAt.
// Exercices repris par nom (sentIntoLocal) : charges, reps, techniques, supersets et consignes envoyés gardés.
// → identifiant local, null si l'envoi est illisible
function coachCopySent(d, sentId, raw, sentAt = 0) {
  const sent = cleanSentProgramme(raw);
  if (!sent || !COACH_PROG_ID_RE.test(sentId)) return null;
  const id = coachLocalOfSent(sentId, d) || 'u_' + uid();
  if (!d.userProgrammes[id]) d.userProgrammes[id] = { name: sent.name, sessions: {}, archived: false };
  const sessions = sentIntoLocal(d, id, sent);
  const up = { ...d.userProgrammes[id], name: sent.name, sessions, order: Object.keys(sessions), archived: false, sentId, sentSyncAt: sentAt || 0 };
  if (sent.consigne) up.consigne = sent.consigne; else delete up.consigne;
  d.userProgrammes[id] = up;
  if (!(d.myProgrammes || []).includes(id)) (d.myProgrammes ||= []).push(id);
  return id;
}
