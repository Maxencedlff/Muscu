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
