// Règles de « Poser une question aux développeurs » (logique pure, sans réseau), appliquées par index.ts (Deno) et
// testées par tests/unit/contact-dev.mjs (Node). Contrat : docs/QUESTIONS_DEV.md.
//
// 1. Entrée : { subject: un sujet de CONTACT_SUBJECTS, message: texte de 10 à 2 000 caractères, reply_email?: adresse
//    où répondre (254 au plus), app_version?: texte (40 au plus), platform?: 'ios' | 'android' | 'web',
//    screenshot?: image JPEG en base64 (CONTACT_SHOT_MAX octets au plus une fois décodée) }. Les mêmes bornes sont
//    tenues par public.dev_questions (contraintes check) : ici une erreur claire (400) avant d'écrire.
// 2. Rien d'autre n'est lu ni recopié : seulement ce que la personne a écrit, la version et la plateforme de l'app
//    (jamais une séance, un poids, une donnée Santé). Clés inconnues ignorées.
// 3. E-mail à l'équipe : texte brut en français, sujet, message, adresse de réponse, version, plateforme, identifiant
//    du compte et rappel du délai de réponse (7 jours ouvrés, conditions de vente). Le message tapé reste dans le corps,
//    jamais dans l'objet. Aucune ligne ne commence par un tiret.

export const CONTACT_SUBJECTS = Object.freeze({
  question: 'Question sur l\'app',
  bug: 'Un problème',
  idee: 'Une idée',
  donnees: 'Mes données',
  autre: 'Autre chose',
});
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 2000;
export const EMAIL_MAX = 254;
export const VERSION_MAX = 40;
export const PLATFORMS = Object.freeze(['ios', 'android', 'web']);
export const CONTACT_SHOT_MAX = 700_000;   // octets d'une capture JPEG réduite (1 280 px de haut au plus côté app)
export const QUESTIONS_PER_DAY = 3;
export const RESPONSE_DAYS = 7;

// Même motif que public.dev_questions.reply_email (et l'app, js/data/contact-dev.js)
export const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,120}\.[^@\s]{1,68}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const length = (s) => [...s].length;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function optionalText(v, max) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (!t) return null;
  return length(t) <= max ? t : undefined;
}
// Taille décodée d'une chaîne base64 (sans la décoder)
export function b64Bytes(s) { return Math.floor(s.length * 3 / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0); }
// JPEG : la chaîne base64 commence par « /9j/ » (octets FF D8 FF)
const isJpegB64 = (s) => s.startsWith('/9j/');

/**
 * Types lus par `deno check` (fonctions Edge) ; aucun effet à l'exécution.
 * @param {any} body
 * @returns {{ ok: false, error: 'invalid' | 'too_large', field: string } | { ok: true, value: { subject: string,
 *   message: string, reply_email: string | null, app_version: string | null, platform: string | null }, screenshot: string | null }}
 */
export function validateContact(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'invalid', field: 'body' };
  if (typeof body.subject !== 'string' || !own(CONTACT_SUBJECTS, body.subject)) return { ok: false, error: 'invalid', field: 'subject' };
  if (typeof body.message !== 'string') return { ok: false, error: 'invalid', field: 'message' };
  const message = body.message.trim();
  if (length(message) < MESSAGE_MIN || length(message) > MESSAGE_MAX) return { ok: false, error: 'invalid', field: 'message' };
  const reply = optionalText(body.reply_email, EMAIL_MAX);
  if (reply === undefined || (reply && !EMAIL_RE.test(reply))) return { ok: false, error: 'invalid', field: 'reply_email' };
  const version = optionalText(body.app_version, VERSION_MAX);
  if (version === undefined) return { ok: false, error: 'invalid', field: 'app_version' };
  const platform = body.platform == null ? null : body.platform;
  if (platform !== null && !PLATFORMS.includes(platform)) return { ok: false, error: 'invalid', field: 'platform' };
  let shot = null;
  if (body.screenshot != null && body.screenshot !== '') {
    if (typeof body.screenshot !== 'string' || !B64_RE.test(body.screenshot) || !isJpegB64(body.screenshot)) return { ok: false, error: 'invalid', field: 'screenshot' };
    if (b64Bytes(body.screenshot) > CONTACT_SHOT_MAX) return { ok: false, error: 'too_large', field: 'screenshot' };
    shot = body.screenshot;
  }
  return { ok: true, value: { subject: body.subject, message, reply_email: reply ? reply.toLowerCase() : null, app_version: version, platform }, screenshot: shot };
}

// eslint-disable-next-line no-control-regex -- les caractères de contrôle sont justement ceux à retirer
const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
// Message sur plusieurs lignes : contrôles retirés, retours à la ligne gardés, jamais une ligne qui commence par un tiret
// eslint-disable-next-line no-control-regex
const block = (s) => String(s).replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]+/g, ' ').split('\n').map(l => l.trim().replace(/^[-–—]+\s*/, '')).join('\n').trim();

// E-mail à l'équipe : { subject, text, reply_to }. q : ligne insérée (id, user_id, subject, message, reply_email,
// app_version, platform, has_screenshot, created_at)
export function contactEmail(q) {
  const subject = CONTACT_SUBJECTS[q.subject] ?? oneLine(q.subject);
  const lines = [
    `Nouvelle question n° ${q.id} posée depuis MDLF Training.`,
    '',
    `Sujet : ${subject}`,
    `Répondre à : ${q.reply_email ? oneLine(q.reply_email) : 'aucune adresse donnée (impossible de répondre par e-mail)'}`,
    `Version de l'app : ${q.app_version ? oneLine(q.app_version) : 'inconnue'} (${q.platform || 'plateforme inconnue'})`,
    `Capture jointe : ${q.has_screenshot ? 'oui' : 'non'}`,
    `Compte : identifiant ${q.user_id}`,
    `Reçue le : ${q.created_at}`,
    '',
    'Message :',
    block(q.message),
    '',
    `Rappel : réponse sous ${RESPONSE_DAYS} jours ouvrés (conditions de vente). Gardée 12 mois dans public.dev_questions.`,
  ];
  return { subject: `Question : ${subject.toLowerCase()} (n° ${q.id})`, text: lines.join('\n'), reply_to: q.reply_email || null };
}
