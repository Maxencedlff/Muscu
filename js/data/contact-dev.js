// ═══════════════════════════════════════════════════════════
//  Poser une question aux développeurs (Réglages › Aide, docs/QUESTIONS_DEV.md) : données et envoi à la fonction
//  serveur contact-dev (supabase/functions/contact-dev), qui l'enregistre et l'envoie par e-mail à l'équipe.
//  - Ne part QUE ce que la personne écrit (sujet, message, adresse où répondre), la version de l'app et sa plateforme,
//    et une capture si elle en choisit une. Jamais une séance, un poids ni une donnée Santé ajoutés par l'app.
//  - Compte obligatoire (le serveur refuse une question anonyme) ; 3 questions par 24 h (serveur), et une pause de
//    60 s entre deux envois sur l'appareil (double toucher, réseau lent).
//  - Résultats : { ok: true } ou { ok: false, kind } ; kind traduit par contactErrorText.
// ═══════════════════════════════════════════════════════════
'use strict';

// Sujets : les mêmes clés que la fonction serveur (contact-policy.js, CONTACT_SUBJECTS ; tests/unit/contact-dev.mjs)
const CONTACT_SUBJECTS = [
  { key: 'question', label: 'Question sur l\'app' },
  { key: 'bug', label: 'Un problème' },
  { key: 'idee', label: 'Une idée' },
  { key: 'donnees', label: 'Mes données' },
  { key: 'autre', label: 'Autre chose' },
];
const CONTACT_MESSAGE_MIN = 10;
const CONTACT_MESSAGE_MAX = 2000;
const CONTACT_EMAIL_MAX = 254;
const CONTACT_SHOT_MAX = 700_000;        // octets de la capture réduite, comme le serveur
const CONTACT_SHOT_SIDE = 1280;          // plus grand côté de la capture envoyée (px)
const CONTACT_PAUSE_MS = 60_000;         // entre deux envois réussis, sur cet appareil
const CONTACT_RESPONSE_DAYS = 7;         // jours ouvrés (conditions de vente)
let contactLastSentAt = 0;

function contactSubjectOk(key) { return CONTACT_SUBJECTS.some(s => s.key === key); }
// Même motif que public.dev_questions.reply_email et la fonction serveur (contact-policy.js)
const CONTACT_EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,120}\.[^@\s]{1,68}$/;
function contactEmailOk(v) { const t = String(v || '').trim(); return !t || (t.length <= CONTACT_EMAIL_MAX && CONTACT_EMAIL_RE.test(t)); }
function contactMessageLength(v) { return [...String(v || '').trim()].length; }
// Ce qui manque avant l'envoi, en une phrase ('' : prêt)
function contactMissing({ subject, message, email }) {
  if (!contactSubjectOk(subject)) return 'Choisis un sujet.';
  const n = contactMessageLength(message);
  if (n < CONTACT_MESSAGE_MIN) return `Écris au moins ${CONTACT_MESSAGE_MIN} caractères.`;
  if (n > CONTACT_MESSAGE_MAX) return `${CONTACT_MESSAGE_MAX} caractères au plus.`;
  if (!contactEmailOk(email)) return 'Cette adresse e-mail ne semble pas complète.';
  return '';
}

// Version jointe d'office : app iPhone ou Android (version, numéro de build, contenu), sinon la version du site
async function contactAppVersion() {
  try {
    if (Native.isNative) {
      const [v, b] = await Promise.all([Native.appVersion(), Native.appBuild()]);
      const content = window.MDLF_BUILD?.version || null;   // version du contenu (mise à jour à chaud)
      return [v, b ? `(${b})` : '', content ? `contenu ${content}` : ''].filter(Boolean).join(' ').slice(0, 40) || null;
    }
    const keys = window.caches ? await caches.keys() : [];
    const n = keys.map(k => (k.match(/v(\d+)$/) || [])[1]).filter(Boolean).map(Number).sort((a, b) => b - a)[0];
    return n ? `web v${n}` : 'web';
  } catch { return null; }
}
function contactPlatform() { return Native.isNative ? (Native.platform === 'android' ? 'android' : 'ios') : 'web'; }

// Capture choisie (fichier image) → JPEG réduit en base64, sans aucune métadonnée (redessinée sur un canevas) ;
// null si l'image est illisible ou reste trop lourde
async function contactShotFromFile(file) {
  if (!file || !/^image\//.test(file.type || '')) return null;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, CONTACT_SHOT_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    for (const q of [0.8, 0.6, 0.45]) {
      const b64 = c.toDataURL('image/jpeg', q).split(',')[1] || '';
      if (b64 && Math.floor(b64.length * 3 / 4) <= CONTACT_SHOT_MAX) return { b64, url: `data:image/jpeg;base64,${b64}` };
    }
    return null;
  } catch { return null; }
}

// Envoi : { subject, message, email, shot (base64 ou null) } → { ok } ou { ok: false, kind }
async function contactSend({ subject, message, email, shot = null }) {
  if (!sb || !account.user) return { ok: false, kind: 'signed_out' };
  if (contactMissing({ subject, message, email })) return { ok: false, kind: 'invalid' };
  if (Date.now() - contactLastSentAt < CONTACT_PAUSE_MS) return { ok: false, kind: 'too_soon' };
  const body = { subject, message: String(message).trim(), platform: contactPlatform() };
  const e = String(email || '').trim();
  if (e) body.reply_email = e;
  const v = await contactAppVersion();
  if (v) body.app_version = v;
  if (shot) body.screenshot = shot;
  try {
    const { data: res, error } = await sb.functions.invoke('contact-dev', { body });
    if (error) {
      // Réponse d'erreur de la fonction : error.context est la réponse HTTP (FunctionsHttpError)
      let info = {};
      try { info = await error.context.json(); } catch { /* corps illisible */ }
      const status = error.context?.status;
      if (status === 429 || info?.error === 'rate_limited') return { ok: false, kind: 'rate_limited' };
      if (status === 413) return { ok: false, kind: 'too_large' };
      if (status === 401) return { ok: false, kind: 'signed_out' };
      if (status === 400) return { ok: false, kind: 'invalid' };
      if (status === 404) return { ok: false, kind: 'unavailable' };
      return { ok: false, kind: 'server' };
    }
    if (res?.ok !== true) return { ok: false, kind: 'server' };
    contactLastSentAt = Date.now();
    return { ok: true };
  } catch (err) {
    return { ok: false, kind: /fetch|network|load failed/i.test(String(err?.message || err)) ? 'offline' : 'server' };
  }
}

function contactErrorText(kind) {
  return {
    signed_out: 'Connecte-toi pour poser une question.',
    rate_limited: 'Tu as déjà envoyé 3 questions aujourd\'hui. Réessaie demain.',
    too_soon: 'Question déjà envoyée. Attends une minute avant la suivante.',
    too_large: 'Capture trop lourde. Retire-la ou choisis-en une autre.',
    invalid: 'Vérifie le sujet et le message.',
    offline: 'Pas d\'Internet. Ta question est gardée ici : réessaie avec du réseau.',
    unavailable: 'Envoi indisponible pour l\'instant. Écris à contact@mdlf.app.',
  }[kind] || 'L\'envoi n\'a pas marché. Réessaie dans un moment.';
}
