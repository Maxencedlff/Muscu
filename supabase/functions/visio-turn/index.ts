// Identifiants TURN temporaires pour une visio coach ↔ élève (docs/VISIO.md), appelée par js/data/visio-rtc.js.
//
// 1. L'appelant est identifié par son jeton de session (caller, _shared/http.ts : jeton relu par auth.getUser,
//    verify_jwt = false dans config.toml) : 401 sinon.
// 2. Corps { call_id } (visio-policy.js) : 400 sinon.
// 3. public.visio_turn_grant(p_user, p_call) avec la clé serveur (service_role seul) : l'appelant est un des deux
//    participants d'un appel joignable (coach encore coach, élève lié, aucun blocage), 30 demandes par heure. 404
//    { error: 'not_found' } ou 429 { error: 'rate_limited' } sinon. Rien n'est demandé à Cloudflare avant.
// 4. Cloudflare Realtime TURN : POST …/turn/keys/<CLOUDFLARE_TURN_KEY_ID>/credentials/generate-ice-servers avec le
//    jeton CLOUDFLARE_TURN_API_TOKEN (secrets de la fonction, jamais dans le dépôt ni chez le client), ttl de 20 min (renouvelés par l'app pendant l'appel).
//    Clé absente : 503 { error: 'not_configured' } ; Cloudflare en panne ou réponse inutilisable : 502.
// 5. Réponse : { iceServers, policy, ttl } ; serveurs nettoyés (Cloudflare seulement, sans le port 53), policy
//    'relay' si VISIO_RELAY_ONLY vaut 1. Aucun journal du contenu (ni identifiant, ni appelant).
import { adminClient, caller, CORS, env, json } from '../_shared/http.ts';
import { callIdOf, CF_TURN_API, cleanIceServers, icePolicy, TURN_TTL_S, turnConfig } from './visio-policy.js';

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const who = await caller(req);
  if (!who) return json({ error: 'auth' }, 401);
  let body: unknown = null;
  try { body = await req.json(); } catch { /* corps illisible : refusé ci-dessous */ }
  const callId = callIdOf(body);
  if (!callId) return json({ error: 'invalid' }, 400);

  const { error } = await adminClient().rpc('visio_turn_grant', { p_user: who.user.id, p_call: callId });
  if (error) {
    const m = String(error.message || '');
    if (m.includes('rate_limited')) return json({ error: 'rate_limited' }, 429);
    if (m.includes('not_found')) return json({ error: 'not_found' }, 404);
    console.error('visio-turn: droit refusé par la base', error.code);
    return json({ error: 'server' }, 500);
  }

  const cfg = turnConfig(env);
  if (!cfg) { console.error('visio-turn: clé TURN absente (CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN)'); return json({ error: 'not_configured' }, 503); }
  let raw: unknown = null;
  try {
    const res = await fetch(`${CF_TURN_API}/${cfg.keyId}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TURN_TTL_S }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) { console.error('visio-turn: Cloudflare a refusé', res.status); return json({ error: 'upstream' }, 502); }
    raw = await res.json();
  } catch (e) {
    console.error('visio-turn: Cloudflare injoignable', e instanceof Error ? e.name : 'erreur');
    return json({ error: 'upstream' }, 502);
  }
  const iceServers = cleanIceServers(raw);
  if (!iceServers) { console.error('visio-turn: réponse de Cloudflare inutilisable'); return json({ error: 'upstream' }, 502); }
  return new Response(JSON.stringify({ iceServers, policy: icePolicy(env), ttl: TURN_TTL_S }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
