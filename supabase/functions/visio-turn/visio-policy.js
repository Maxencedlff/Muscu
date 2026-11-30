// Règles pures de la fonction visio-turn (docs/VISIO.md), sans réseau ni Deno : testées par tests/unit/visio.mjs
// (Node) et, à travers la fonction, par tests/deno/visio_turn.test.ts.

// Durée de vie des identifiants TURN : 20 min, renouvelés toutes les 15 min pendant l'appel (js/data/visio-rtc.js) ;
// un identifiant obtenu pour un appel qui sonne 45 s ne sert donc pas des heures de relais facturé
export const TURN_TTL_S = 20 * 60;
export const CF_TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Seuls serveurs acceptés dans la réponse de Cloudflare (défense en profondeur : rien d'autre n'arrive au client)
const ICE_URL = /^(stun|turn|turns):(stun|turn)\.cloudflare\.com(:(\d{2,5}))?(\?transport=(udp|tcp))?$/;

// Corps { call_id } : l'identifiant de l'appel, ou null
export function callIdOf(body) {
  const id = body && typeof body === 'object' ? body.call_id : null;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

// Clé TURN configurée (secrets de la fonction) : { keyId, token } ou null. keyId : 32 caractères hexadécimaux
// (identifiant de clé Cloudflare), token : jeton d'API de cette clé, jamais renvoyé au client
export function turnConfig(get) {
  const keyId = String(get('CLOUDFLARE_TURN_KEY_ID') || '').trim();
  const token = String(get('CLOUDFLARE_TURN_API_TOKEN') || '').trim();
  return /^[0-9a-f]{32}$/i.test(keyId) && token.length >= 20 ? { keyId, token } : null;
}

// Réponse de Cloudflare ({ iceServers: [...] }) → serveurs donnés au client, ou null si elle est inutilisable.
// Retire le port 53 (bloqué par les navigateurs : une attente pour rien, doc de Cloudflare), tout serveur hors de
// Cloudflare et tout champ inconnu ; un serveur TURN sans identifiant est écarté.
export function cleanIceServers(raw) {
  const list = Array.isArray(raw?.iceServers) ? raw.iceServers : Array.isArray(raw?.iceServers?.urls) ? [raw.iceServers] : null;
  if (!list) return null;
  const out = [];
  for (const s of list.slice(0, 8)) {
    const urls = (Array.isArray(s?.urls) ? s.urls : typeof s?.urls === 'string' ? [s.urls] : [])
      .filter(u => typeof u === 'string' && ICE_URL.test(u) && ICE_URL.exec(u)[4] !== '53');
    if (!urls.length) continue;
    const turn = urls.some(u => !u.startsWith('stun:'));
    if (turn) {
      if (typeof s.username !== 'string' || typeof s.credential !== 'string' || !s.username || !s.credential
          || s.username.length > 512 || s.credential.length > 512) continue;
      out.push({ urls, username: s.username, credential: s.credential });
    } else out.push({ urls });
  }
  return out.some(s => s.username) ? out : null;
}

// Politique ICE : 'relay' (tout par le relais : les deux participants ne voient jamais l'adresse IP de l'autre) si
// le secret VISIO_RELAY_ONLY vaut 1, sinon 'all' (pair à pair direct quand le réseau le permet, relais sinon)
export function icePolicy(get) {
  return String(get('VISIO_RELAY_ONLY') || '').trim() === '1' ? 'relay' : 'all';
}

// ── Plafond du relais : zéro frais chez Cloudflare ───────────
// Cloudflare n'offre aucun plafond de dépense sur TURN (seulement des alertes de budget, qui ne bloquent rien) : le
// plafond est tenu par public.visio_turn_grant. Seuil en Go par mois, réglable par le secret VISIO_TURN_CAP_GB (700 par
// défaut, 1 à 1000 : jamais au-delà des 1000 Go gratuits).
export const TURN_CAP_DEFAULT_GB = 700;
export function capGb(get) {
  const v = Number(String(get('VISIO_TURN_CAP_GB') || '').trim().replace(',', '.'));
  return Number.isFinite(v) && v >= 1 && v <= 1000 ? v : TURN_CAP_DEFAULT_GB;
}

// Usage réel chez Cloudflare (analytique GraphQL, jeu callsTurnUsageAdaptiveGroups, somme d'egressBytes du mois UTC pour
// notre clé). Le jeton de la clé TURN ne sert qu'à rtc.live.cloudflare.com : l'analytique demande un jeton d'API au
// droit « Account Analytics : Read » (secrets CLOUDFLARE_ANALYTICS_TOKEN et CLOUDFLARE_ACCOUNT_ID). Absent : null.
export const CF_GRAPHQL = 'https://api.cloudflare.com/client/v4/graphql';
export const USAGE_CACHE_MS = 5 * 60_000;
export function analyticsConfig(get) {
  const token = String(get('CLOUDFLARE_ANALYTICS_TOKEN') || '').trim();
  const account = String(get('CLOUDFLARE_ACCOUNT_ID') || '').trim();
  return token.length >= 20 && /^[0-9a-f]{32}$/i.test(account) ? { token, account } : null;
}
export function monthStartIso(now = Date.now()) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}
export function usageQuery(account, keyId, now = Date.now()) {
  return {
    query: 'query($a: String!, $k: String!, $s: Time!, $e: Time!) { viewer { accounts(filter: { accountTag: $a }) { callsTurnUsageAdaptiveGroups(limit: 1, filter: { keyId: $k, datetime_geq: $s, datetime_leq: $e }) { sum { egressBytes } } } } }',
    variables: { a: account, k: keyId, s: monthStartIso(now), e: new Date(now).toISOString() },
  };
}
// Réponse GraphQL → Go envoyés par le relais ce mois-ci (10^9 octets), ou null si elle est inutilisable (erreur, droit
// manquant, forme inattendue : on garde alors l'estimation du serveur, toujours prudente)
export function parseTurnUsage(raw) {
  if (!raw || typeof raw !== 'object' || (Array.isArray(raw.errors) && raw.errors.length)) return null;
  const groups = raw.data?.viewer?.accounts?.[0]?.callsTurnUsageAdaptiveGroups;
  if (!Array.isArray(groups)) return null;
  const bytes = groups.reduce((a, g) => a + (Number(g?.sum?.egressBytes) || 0), 0);
  return Number.isFinite(bytes) && bytes >= 0 ? Math.round(bytes / 1e6) / 1000 : null;
}
// Cache en mémoire de l'instance : un relevé au plus toutes les 5 minutes par configuration (la mesure de Cloudflare
// arrive en ~30 s), oublié au changement de mois
export function makeUsageCache(ttl = USAGE_CACHE_MS) {
  const m = new Map();
  return {
    get(key, now = Date.now()) { const e = m.get(key); return e && now - e.at < ttl && e.month === monthStartIso(now) ? e.value : undefined; },
    set(key, value, now = Date.now()) { m.set(key, { value, at: now, month: monthStartIso(now) }); },
  };
}
