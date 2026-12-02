// Règles de l'envoi des notifications push (logique pure, sans réseau), appliquées par index.ts (Deno) et
// testées par tests/unit/push.mjs (Node). Contrat : docs/NOTIFICATIONS.md.
//
// 1. Contenu : un titre et une phrase en français, avec le seul pseudo de l'auteur (jamais le texte d'un
//    commentaire, d'un message ni le nom d'un programme : l'écran verrouillé est visible par d'autres ; la
//    file n'en a d'ailleurs pas copie). Exceptions, relues par push_claim : la séance d'un élève (au coach),
//    son nom (label, 40 caractères) et sa durée (minutes), jamais une charge ; une réaction, son emoji
//    (reaction, liste fermée) et le nom de MA séance (label, 40 caractères). Résumé des séances
//    (student_digest) : un nombre d'élèves seulement (count), sans pseudo ni écran (ref vide). Pseudo absent : « Quelqu'un ». Clé « mdlf » : { kind, ref } pour
//    ouvrir le bon écran au toucher (PushPlugin.swift) ; ref : séance, programme, conversation ('@coach' ou id de l'élève),
//    ou demande de bilan (checkin, checkin_reminder).
//    Accord du coach (actor_form, 'il' | 'elle' | 'neutre', relue par push_actor_forms pour les commentaires) :
//    « Commentaire de la coach » pour 'elle', sinon le texte d'avant.
//    Langue du destinataire (lang, 'en' posé par withLangs depuis langs_for_push, docs/ANGLAIS.md section Serveur) : les
//    mêmes notifications en anglais (PUSH_KINDS_EN) ; toute autre valeur ou absente : le français, inchangé.
// 2. Requête APNs (documentation Apple « Sending notification requests to APNs ») : HTTP/2, POST
//    /3/device/<jeton>, en-têtes authorization (jeton du fournisseur), apns-push-type alert, apns-topic
//    (identifiant de l'app), apns-priority 10, apns-expiration (24 h : après, la notification n'a plus de
//    sens). Hôte de production ou de sandbox selon l'environnement du jeton.
// 3. Jeton du fournisseur : JWT ES256 signé par la clé .p8 (en-tête kid, revendications iss = Team ID et
//    iat) ; Apple le refuse au-delà d'une heure et demande de ne pas le renouveler plus d'une fois toutes
//    les 20 minutes : il est gardé 40 minutes, dans la base, et signé une seule fois pour tous les envois
//    (providerTokenCache).
// 4. Réponse d'APNs → suite : 200 envoyée ; 410 Unregistered, 400 BadDeviceToken ou
//    DeviceTokenNotForTopic : jeton mort, retiré ; 403 sur le jeton du fournisseur, 429, 5xx, réseau :
//    nouvel essai plus tard (la ligne reste en file, 5 essais au plus) ; autre 4xx : abandon (journalisé).
// 5. Push VoIP de la visio (appel qui sonne, app fermée) : voipMessage, apnsVoipRequest, voipDoneArgs plus bas.

export const APNS_HOSTS = Object.freeze({
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com',
});
export const PUSH_EXPIRATION_S = 24 * 3600;
export const PROVIDER_TOKEN_TTL_S = 40 * 60;
export const NAME_MAX = 40;

const TOKEN_RE = /^[0-9a-f]{64,200}$/;
export const validDeviceToken = (t) => typeof t === 'string' && TOKEN_RE.test(t);

// Texte brut, une ligne, borné ('' si vide)
function plainLine(v, max) {
  const s = typeof v === 'string' ? [...v].filter(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join('').trim() : '';
  return [...s].slice(0, max).join('').trim();
}
// Pseudo affiché ; sinon « Quelqu'un » (« Someone » en anglais)
function actorName(name, lang = 'fr') { return plainLine(name, NAME_MAX) || (lang === 'en' ? 'Someone' : 'Quelqu’un'); }

// Réactions (liste fermée, la même que la contrainte bravos_kind et REACTIONS de js/data/social.js)
export const REACTION_EMOJI = Object.freeze({ like: '❤️', clap: '👏', fire: '🔥', strong: '💪', trophy: '🏆', wow: '😮' });

export const PUSH_KINDS = Object.freeze({
  // Réaction : sa sorte (relue par push_claim, liste fermée ci-dessous : jamais un texte reçu tel quel) et le nom
  // de MA séance (40 caractères) ; sorte absente (retirée avant l'envoi, ou push_claim d'avant le 17/11) : générique
  reaction: (who, row = {}) => {
    const emoji = Object.hasOwn(REACTION_EMOJI, row.reaction) ? REACTION_EMOJI[row.reaction] : '';
    const label = plainLine(row.label, NAME_MAX);
    return { title: 'Nouvelle réaction',
      body: emoji ? `${who} a réagi ${emoji} à ta séance${label ? ` ${label}` : ''}` : `${who} a aimé ta séance` };
  },
  follow_request:  (who) => ({ title: 'Nouvelle demande', body: `${who} veut suivre tes séances` }),
  // Commentaire du coach : accordé à la forme choisie par le coach (actor_form, lue par push_actor_forms ; 'elle' :
  // « Commentaire de la coach »), sinon le texte d'avant (docs/COACH_FORME.md)
  coach_note:      (who, row = {}) => ({ title: row.actor_form === 'elle' ? 'Commentaire de la coach' : 'Commentaire du coach',
    body: `${who} a commenté ta séance` }),
  coach_programme: (who) => ({ title: 'Nouveau programme', body: `${who} t’a envoyé un programme` }),
  comment:         (who) => ({ title: 'Nouveau commentaire', body: `${who} a commenté ta séance` }),
  chat_message:    (who) => ({ title: 'Nouveau message', body: `${who} t’a envoyé un message` }),
  // Séance d'un de mes élèves (coach) : nom de la séance et durée seulement, jamais une charge ni un exercice
  student_session: (who, row = {}) => {
    const label = plainLine(row.label, NAME_MAX);
    const min = Number.isInteger(row.minutes) && row.minutes >= 1 && row.minutes <= 1440 ? ` · ${row.minutes} min` : '';
    return { title: 'Séance terminée', body: `${who} a terminé ${label || 'une séance'}${min}` };
  },
  // Résumé (coach, au-delà de 3 séances notifiées dans l'heure) : un nombre d'élèves, jamais un pseudo
  student_digest: (who, row = {}) => ({
    title: 'Séances terminées',
    body: row.count === 1 ? '1 élève a terminé sa séance' : `${row.count} élèves ont terminé leur séance`,
  }),
  // Bilan demandé par mon coach, et son rappel (docs/BILANS.md ; ref : id de la demande) : jamais le nom du bilan
  // ni ses questions. Aucun mot accordé au coach : pas de forme à demander (FORM_KINDS)
  checkin:          (who) => ({ title: 'Bilan à remplir', body: `${who} t’a demandé ton bilan` }),
  checkin_reminder: (who) => ({ title: 'Rappel : ton bilan', body: `${who} attend ton bilan` }),
});

// Les mêmes en anglais (destinataire qui a l'app en anglais) : mêmes clés, mêmes règles de contenu (test
// tests/unit/push.mjs). En anglais, « coach » ne s'accorde pas : actor_form ne change rien.
export const PUSH_KINDS_EN = Object.freeze({
  reaction: (who, row = {}) => {
    const emoji = Object.hasOwn(REACTION_EMOJI, row.reaction) ? REACTION_EMOJI[row.reaction] : '';
    const label = plainLine(row.label, NAME_MAX);
    return { title: 'New Reaction',
      body: emoji ? `${who} reacted ${emoji} to your workout${label ? ` ${label}` : ''}` : `${who} liked your workout` };
  },
  follow_request:  (who) => ({ title: 'New Follow Request', body: `${who} wants to follow your workouts` }),
  coach_note:      (who) => ({ title: 'Comment from Your Coach', body: `${who} commented on your workout` }),
  coach_programme: (who) => ({ title: 'New Program', body: `${who} sent you a program` }),
  comment:         (who) => ({ title: 'New Comment', body: `${who} commented on your workout` }),
  chat_message:    (who) => ({ title: 'New Message', body: `${who} sent you a message` }),
  student_session: (who, row = {}) => {
    const label = plainLine(row.label, NAME_MAX);
    const min = Number.isInteger(row.minutes) && row.minutes >= 1 && row.minutes <= 1440 ? ` · ${row.minutes} min` : '';
    return { title: 'Workout Finished', body: `${who} finished ${label || 'a workout'}${min}` };
  },
  student_digest: (who, row = {}) => ({
    title: 'Workouts Finished',
    body: row.count === 1 ? '1 client finished their workout' : `${row.count} clients finished their workouts`,
  }),
  checkin:          (who) => ({ title: 'Check-In Due', body: `${who} asked for your check-in` }),
  checkin_reminder: (who) => ({ title: 'Reminder: Your Check-In', body: `${who} is waiting for your check-in` }),
});

// Réponse de langs_for_push ({ "<id>": "en" }) posée sur les lignes (lang) ; valeur inconnue ou absente : rien (français)
export function withLangs(rows, langs) {
  const l = langs && typeof langs === 'object' && !Array.isArray(langs) ? langs : {};
  return rows.map((r) => (Object.hasOwn(l, String(r.id)) && l[String(r.id)] === 'en' ? { ...r, lang: 'en' } : r));
}

// Résumé : nombre d'élèves entier de 1 à 10 000, sinon rien à envoyer
const validDigestCount = (n) => Number.isInteger(n) && n >= 1 && n <= 10000;

// Sortes dont le titre s'accorde à la forme du coach (push_actor_forms n'est demandé que pour elles)
export const FORM_KINDS = Object.freeze(['coach_note']);
// Réponse de push_actor_forms ({ "<id>": forme }) posée sur les lignes ; valeur inconnue ou absente : rien
export function withActorForms(rows, forms) {
  const f = forms && typeof forms === 'object' && !Array.isArray(forms) ? forms : {};
  return rows.map((r) => {
    const v = Object.hasOwn(f, String(r.id)) ? f[String(r.id)] : null;
    return ['il', 'elle', 'neutre'].includes(v) ? { ...r, actor_form: v } : r;
  });
}

// Ligne de push_claim → { skip } ou { title, body, kind, ref }
export function pushMessage(row) {
  if (!row || row.wanted !== true) return { skip: 'unwanted' };
  if (!validDeviceToken(row.token)) return { skip: 'no_device' };
  const en = row.lang === 'en';
  const make = Object.hasOwn(PUSH_KINDS, row.kind) ? (en ? PUSH_KINDS_EN : PUSH_KINDS)[row.kind] : null;
  if (!make) return { skip: 'unknown_kind' };
  if (row.kind === 'student_digest') {
    if (!validDigestCount(row.count)) return { skip: 'invalid_count' };
    return { ...make('', row), kind: row.kind, ref: '' };
  }
  const ref = typeof row.ref === 'string' ? row.ref.slice(0, 64) : '';
  // Plan diète envoyé par le canal des programmes (id diet_<…>, docs/NUTRITION_V1.md) : dit comme tel
  if (row.kind === 'coach_programme' && ref.startsWith('diet_')) {
    return en ? { title: 'Meal Plan', body: `${actorName(row.actor_name, 'en')} sent you a meal plan`, kind: row.kind, ref }
      : { title: 'Plan de nutrition', body: `${actorName(row.actor_name)} t’a envoyé un plan de nutrition`, kind: row.kind, ref };
  }
  return { ...make(actorName(row.actor_name, en ? 'en' : 'fr'), row), kind: row.kind, ref };
}

// Requête HTTP vers APNs pour une ligne (message déjà construit par pushMessage)
export function apnsRequest(row, msg, { topic, providerToken, nowS }) {
  const host = APNS_HOSTS[row.env] || APNS_HOSTS.production;
  const payload = {
    aps: { alert: { title: msg.title, body: msg.body }, sound: 'default', 'thread-id': msg.kind },
    mdlf: { kind: msg.kind, ref: msg.ref },
  };
  return {
    url: `${host}/3/device/${row.token}`,
    init: {
      method: 'POST',
      headers: {
        authorization: `bearer ${providerToken}`,
        'apns-push-type': 'alert',
        'apns-topic': topic,
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(nowS) + PUSH_EXPIRATION_S),
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
  };
}

// ── Push VoIP de la visio (docs/VISIO.md, 5 ter ; file : 20261203010000_visio_voip.sql) ──
//
// PushKit réveille l'app même fermée, et iOS EXIGE qu'elle montre aussitôt l'écran d'appel de CallKit (sinon il la
// tue, puis cesse de lui donner ses push VoIP) : seul un vrai appel qui sonne en envoie un. Contenu, et rien d'autre :
//   ring : { kind: 'ring', call, name }  (name : pseudo de l'appelant, une ligne, 40 caractères, « Quelqu'un » sinon)
//   end  : { kind: 'end', call, reason } (answered, declined, ended : l'écran d'iOS se ferme)
// Requête : apns-push-type voip, apns-topic <identifiant de l'app>.voip (même clé .p8 en mode jeton), priorité 10,
// expiration courte (30 s pour un ring : après, l'appel ne sonne plus ; 60 s pour un end).
export const VOIP_RING_TTL_S = 30;
export const VOIP_END_TTL_S = 60;
const VOIP_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const VOIP_END_REASONS = Object.freeze(['answered', 'declined', 'ended']);

// Ligne de push_voip_claim → { skip } ou le contenu du push
export function voipMessage(row) {
  if (!row || row.wanted !== true) return { skip: 'unwanted' };
  if (!validDeviceToken(row.token)) return { skip: 'no_device' };
  if (typeof row.call !== 'string' || !VOIP_UUID.test(row.call)) return { skip: 'invalid_call' };
  if (row.kind === 'ring') return { kind: 'ring', call: row.call, name: actorName(row.name) };
  if (row.kind === 'end') return { kind: 'end', call: row.call, reason: VOIP_END_REASONS.includes(row.reason) ? row.reason : 'ended' };
  return { skip: 'unknown_kind' };
}

// Topic VoIP construit de façon sûre depuis APNS_TOPIC (identifiant de l'app ; secret absent au 01/12/2026) : espaces
// retirés, « .voip » déjà présent pas doublé, forme d'identifiant d'app exigée (lettres, chiffres, tirets, points), sinon
// l'identifiant de l'app. Un topic faux ferait refuser tous les push (DeviceTokenNotForTopic).
export const APP_TOPIC = 'com.mdlf.training';
const BUNDLE_RE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export function voipTopic(raw) {
  const base = String(raw ?? '').trim().replace(/\.voip$/, '');
  return `${BUNDLE_RE.test(base) && base.length <= 155 ? base : APP_TOPIC}.voip`;
}

// Requête HTTP vers APNs pour un push VoIP (message déjà construit par voipMessage)
export function apnsVoipRequest(row, msg, { topic, providerToken, nowS }) {
  const host = APNS_HOSTS[row.env] || APNS_HOSTS.production;
  const ttl = msg.kind === 'ring' ? VOIP_RING_TTL_S : VOIP_END_TTL_S;
  return {
    url: `${host}/3/device/${row.token}`,
    init: {
      method: 'POST',
      headers: {
        authorization: `bearer ${providerToken}`,
        'apns-push-type': 'voip',
        'apns-topic': voipTopic(topic),
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(nowS) + ttl),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ mdlf_voip: msg }),
    },
  };
}

// Réponse d'APNs à un push VoIP → 'sent' | 'dead_token' | 'not_for_topic' | 'failed' (pas de nouvel essai)
export function voipOutcome(status, reason = '') {
  if (status === 400 && reason === 'DeviceTokenNotForTopic') return 'not_for_topic';
  const o = apnsOutcome(status, reason);
  return o === 'sent' || o === 'dead_token' ? o : 'failed';
}

// DeviceTokenNotForTopic : un jeton d'une autre app (rare) est retiré ; en nombre dans une passe, c'est le topic qui est
// faux : aucun jeton retiré, alerte (audit RSSI du 01/12 : jamais de suppression en masse)
export const VOIP_TOPIC_DEAD_MAX = 2;

// Résultats d'une passe VoIP → arguments de push_voip_done { ids, sent: { "<id>": [jetons partis] }, dead_tokens } et
// topicRefused (nombre de DeviceTokenNotForTopic au-delà du plafond : alerte, jetons gardés ; 0 sinon)
export function voipDoneArgs(results, { topicDeadMax = VOIP_TOPIC_DEAD_MAX } = {}) {
  const sent = {};
  for (const r of results) if (r.outcome === 'sent' && r.token) (sent[String(r.id)] ||= []).push(r.token);
  const dead = new Set(results.filter((r) => r.outcome === 'dead_token' && r.token).map((r) => r.token));
  const wrongTopic = [...new Set(results.filter((r) => r.outcome === 'not_for_topic' && r.token).map((r) => r.token))];
  const mass = wrongTopic.length > topicDeadMax;
  if (!mass) for (const t of wrongTopic) dead.add(t);
  const ids = [...new Set(results.map((r) => r.id))];
  return { args: { ids, sent, dead_tokens: [...dead] }, topicRefused: mass ? wrongTopic.length : 0 };
}

// Réponse d'APNs → 'sent' | 'dead_token' | 'retry' | 'drop'
export function apnsOutcome(status, reason = '') {
  if (status === 200) return 'sent';
  if (status === 410) return 'dead_token';
  if (status === 400 && (reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic')) return 'dead_token';
  if (status === 403 || status === 429 || status >= 500 || !status) return 'retry';
  return 'drop';
}

// Une notification (id) est soldée quand tous ses appareils sont traités sans « retry »
export function settledIds(results) {
  const byId = new Map();
  for (const r of results) byId.set(r.id, (byId.get(r.id) ?? true) && r.outcome !== 'retry');
  return [...byId].filter(([, done]) => done).map(([id]) => id);
}

// ── Jeton du fournisseur (JWT ES256) ─────────────────────

const b64url = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlText = (text) => b64url(new TextEncoder().encode(text));

// Clé .p8 (PEM PKCS#8) → octets DER
export function pemToDer(pem) {
  const body = String(pem || '').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  if (!body) throw new Error('clé APNs vide');
  const bin = atob(body);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// subtle : crypto.subtle (Deno, Node 22). La signature WebCrypto ECDSA est déjà au format JWS (r || s).
export async function providerToken({ keyP8, keyId, teamId, nowS, subtle = globalThis.crypto.subtle }) {
  if (!keyId || !teamId) throw new Error('APNS_KEY_ID ou APNS_TEAM_ID absent');
  const key = await subtle.importKey('pkcs8', pemToDer(keyP8), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64urlText(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const claims = b64urlText(JSON.stringify({ iss: teamId, iat: Math.floor(nowS) }));
  const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64url(new Uint8Array(sig))}`;
}

// Jeton du fournisseur partagé par tous les envois. Apple : pas plus d'un nouveau jeton toutes les 20 min
// (sinon 429 TooManyProviderTokenUpdates), jamais plus d'une heure. Les instances de la fonction Edge vivent
// peu : le jeton est gardé dans la base (private.push_apns_auth, une ligne, lue et écrite par service_role
// seulement) et repris par chaque nouvelle instance. Dans une instance, la promesse en cours est partagée :
// 10 envois simultanés attendent la même signature. Renouvelé après 40 min par un échange conditionnel
// (swap : remplacé seulement si la ligne est encore celle lue) : deux instances qui renouvellent en même
// temps gardent toutes deux celui de la première. 403 InvalidProviderToken ou ExpiredProviderToken : ce
// jeton-là est écarté, une fois (une réponse tardive pour un jeton déjà remplacé ne change rien). Base
// injoignable : signé et gardé en mémoire, l'envoi continue.
//   load() → { token, iat, key_id } | null ; swap(attendu, nouveau) → la ligne gagnante ; sign(iat) → JWT
export const PROVIDER_TOKEN_REFUSED = Object.freeze(['InvalidProviderToken', 'ExpiredProviderToken']);
export function providerTokenCache({ keyId, now, sign, load, swap, ttlS = PROVIDER_TOKEN_TTL_S }) {
  let current = null, pending = null, refusedToken = null;
  const usable = (r) => !!r && typeof r.token === 'string' && r.token !== refusedToken && r.key_id === keyId
    && Number.isFinite(r.iat) && now() - r.iat < ttlS && now() - r.iat > -60;
  async function refresh() {
    let row = null;
    try { row = await load(); } catch { /* base injoignable : signé ici */ }
    if (usable(row)) return row;
    const iat = Math.floor(now());
    const next = { token: await sign(iat), iat, key_id: keyId };
    try { const won = await swap(row?.token ?? null, next); if (usable(won)) return won; } catch { /* gardé en mémoire */ }
    return next;
  }
  return {
    get() {
      if (usable(current)) return Promise.resolve(current.token);
      pending ||= refresh().then((r) => { current = r; return r.token; }).finally(() => { pending = null; });
      return pending;
    },
    refused(token, reason) {
      if (!PROVIDER_TOKEN_REFUSED.includes(reason) || !current || token !== current.token) return;
      refusedToken = token;
      current = null;
    },
  };
}

// Comparaison en temps constant du secret de la planification (_shared/same-secret.js, commune à coach-photos-purge)
export { sameSecret } from '../_shared/same-secret.js';
