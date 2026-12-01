// Sonde de surveillance (docs/SURVEILLANCE.md), appelée par la sonde Cloudflare mdlf-sonde (tools/sonde) toutes les 5 minutes.
//
// 1. Appel ANONYME : verify_jwt = false (config.toml), aucun jeton ni en-tête lu, sauf l'adresse pour la limite.
// 2. GET ou HEAD seulement (405 sinon, OPTIONS compris) ; CORS fermé : aucun Access-Control-Allow-Origin.
// 3. Limites en mémoire (health-policy.js) : 30 appels par minute et par adresse (empreinte salée, jamais gardée),
//    120 par minute pour l'instance (429, sans toucher la base).
// 4. Une seule requête légère à la base : public.ping() (select now(), aucune table lue) avec la clé publique,
//    3 secondes au plus, résultat gardé 10 secondes.
// 5. Réponse : 200 {"ok":true,"db_ms":12,"at":"2026-12-01T10:00:00Z"} ou 503 {"ok":false,"at":"…"}.
//    Ni secret, ni version, ni donnée, ni détail de l'erreur (journalisée seulement par son code HTTP).
import { clientAddress, makeLimiter } from '../_shared/rate-limit.js';
import { env, publishableKey } from '../_shared/keys.ts';
import { DB_TIMEOUT_MS, GLOBAL, HEADERS, healthBody, makeDbCache, PER_CALLER } from './health-policy.js';

let perCaller = makeLimiter(PER_CALLER);
let instance = makeLimiter(GLOBAL);
const dbCache = makeDbCache();
const SALT = crypto.randomUUID();   // propre à cette instance, jamais écrit

async function callerKey(req: Request): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SALT}|${clientAddress(req.headers)}`));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function pingDb(): Promise<{ ok: boolean; ms: number }> {
  const start = performance.now();
  try {
    const key = publishableKey();
    const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/ping`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(DB_TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (!res.ok) console.error('health: ping refusé', res.status);
    return { ok: res.ok, ms: performance.now() - start };
  } catch {
    console.error('health: base injoignable');
    return { ok: false, ms: performance.now() - start };
  }
}

const reply = (body: unknown, status: number, head: boolean) =>
  new Response(head ? null : JSON.stringify(body), { status, headers: HEADERS });

export async function handler(req: Request): Promise<Response> {
  const head = req.method === 'HEAD';
  if (req.method !== 'GET' && !head) return reply({ error: 'method' }, 405, false);
  if (!instance.hit('instance') || !perCaller.hit(await callerKey(req))) return reply({ error: 'rate_limited' }, 429, head);
  let db = dbCache.get();
  if (!db) { db = await pingDb(); dbCache.set(db); }
  return reply(healthBody(db, new Date()), db.ok ? 200 : 503, head);
}

// Remise à zéro entre deux tests Deno (cache et limites propres à l'instance)
export function resetForTests() {
  dbCache.clear();
  perCaller = makeLimiter(PER_CALLER);
  instance = makeLimiter(GLOBAL);
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
