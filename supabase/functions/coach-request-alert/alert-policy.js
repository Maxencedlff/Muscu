// Règles de l'alerte « nouvelle demande du rôle coach » (logique pure, sans réseau), appliquées par
// index.ts (Deno) et testées par tests/unit/coach-request.mjs (Node). Contrat : docs/PAYANT_V1.md,
// « Rôle coach : demande vérifiée à la main ».
//
// 1. On n'alerte que pour une demande EN ATTENTE et pas encore signalée (notified_at nul) : l'appel est
//    fait par l'app juste après coach_request_submit, et le rejouer n'envoie pas deux e-mails.
// 2. E-mail en texte brut, en français : pseudo, nom sur la carte, numéro de carte, diplôme, lien de
//    vérification du ministère des Sports et les deux commandes SQL à lancer. Aucune ligne ne
//    commence par un tiret. Les champs écrits par l'utilisateur sont aplatis sur une ligne et ne vont
//    jamais dans l'objet (seulement le pseudo, déjà borné par la base). L'e-mail donne le lien de l'écran de
//    vérification du site du coach (docs/COACHS_V2.md, « 1. Vérification ») ; les commandes SQL restent en secours.
// 3. E-mail de la DÉCISION au coach (mode { decision: <uuid> }, appelé par l'écran de vérification juste après
//    admin_coach_decide) : validée ou refusée avec le motif, en texte brut, sans lien cliquable vers un formulaire
//    (rien à saisir hors de l'app). Le motif est aplati sur une ligne et ne va jamais dans l'objet.

export const VERIFY_URL = 'https://recherche-educateur.sports.gouv.fr';
export const ANSWER_DELAY_H = 48;
export const ADMIN_SCREEN_URL = 'https://coach.mdlf.app/#/verification';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// eslint-disable-next-line no-control-regex -- les caractères de contrôle sont justement ceux à retirer
const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();

// Ligne de demande (colonnes lues par la fonction) → faut-il alerter ?
export function shouldAlert(row) {
  return !!row && typeof row === 'object' && row.status === 'pending' && !row.notified_at;
}

// { subject, text } de l'e-mail à l'administrateur
export function requestEmail(row, username) {
  const who = oneLine(username) || 'sans pseudo';
  const uid = oneLine(row.user_id);
  const lines = [
    'Nouvelle demande du rôle coach dans MDLF Training.',
    '',
    `Compte : ${who} (${uid})`,
    `Nom sur la carte : ${oneLine(row.card_name)}`,
    `Numéro de carte professionnelle : ${oneLine(row.card_number)}`,
    `Diplôme : ${oneLine(row.diploma)}`,
    `Demande du : ${oneLine(row.created_at)}`,
    '',
    `À vérifier sur ${VERIFY_URL} (nom et numéro de carte, validité, diplôme), réponse promise sous ${ANSWER_DELAY_H} h.`,
    '',
    `Valider ou refuser en un geste : ${ADMIN_SCREEN_URL}`,
    '',
    'En secours, dans l\'éditeur SQL de Supabase :',
    `select private.approve_coach('${uid}', 'carte vérifiée le …');`,
    `select private.reject_coach('${uid}', 'Motif montré à la personne.');`,
  ];
  return { subject: `Demande coach : ${who}`, text: lines.join('\n') };
}

// Corps { decision: <uuid> } → l'identifiant du compte dont la décision part par e-mail ; null sinon
export function decisionTarget(body) {
  const d = body && typeof body === 'object' ? body.decision : null;
  return typeof d === 'string' && UUID_RE.test(d) ? d.toLowerCase() : null;
}

// { subject, text } de l'e-mail au coach. claim : réponse de srv_coach_decision_claim ({ status, reason, username })
export function decisionEmail(claim) {
  const who = oneLine(claim?.username);
  const hello = who ? `Bonjour ${who},` : 'Bonjour,';
  if (claim?.status === 'approved') {
    return {
      subject: 'MDLF Training : ton compte coach est vérifié',
      text: [hello, '',
        'Ta carte professionnelle a été vérifiée : ton compte coach est validé.',
        'Dans l\'app : onglet Coach pour inviter tes élèves, et Réglages › Coach pour ton code, ton badge et ta fiche dans l\'annuaire.',
        '', 'L\'équipe MDLF Training', 'contact@mdlf.app'].join('\n'),
    };
  }
  const why = oneLine(claim?.reason) || 'Carte introuvable sur le site du ministère des Sports.';
  return {
    subject: 'MDLF Training : ta demande de compte coach',
    text: [hello, '',
      'Nous n\'avons pas pu valider ta demande de compte coach.',
      `Motif : ${why}`,
      '',
      'Tu peux corriger ta demande dans l\'app : Réglages › Coach › Devenir coach. Une question : réponds à cet e-mail.',
      '', 'L\'équipe MDLF Training', 'contact@mdlf.app'].join('\n'),
  };
}
