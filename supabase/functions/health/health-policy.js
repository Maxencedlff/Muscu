// Règles pures de la fonction health (sonde de surveillance, docs/SURVEILLANCE.md), testées par tests/deno/health.test.ts.
// Aucune donnée, aucun secret, aucune version dans la réponse : seulement « la base répond », le temps de réponse et l'heure.

// Par adresse (empreinte salée, jamais gardée) : 30 appels par minute. Une sonde passe toutes les 5 minutes.
export const PER_CALLER = { max: 30, windowMs: 60_000, maxKeys: 2000 };
// Pour toute l'instance : 120 appels par minute, au-delà 429 sans toucher la base
export const GLOBAL = { max: 120, windowMs: 60_000, maxKeys: 1 };
// Un résultat de la base sert 10 secondes : une rafale ne fait pas plus de 6 requêtes par minute à la base
export const DB_CACHE_MS = 10_000;
// Au-delà, la base est déclarée injoignable (503)
export const DB_TIMEOUT_MS = 3_000;

// En-têtes de toutes les réponses. Pas d'Access-Control-Allow-Origin : CORS fermé, aucun site ne peut lire la
// réponse depuis un navigateur (la sonde n'est pas un navigateur et n'en a pas besoin).
export const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

// Corps de la réponse. db : { ok, ms } ; now : Date
export function healthBody(db, now) {
  const at = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return db.ok ? { ok: true, db_ms: Math.max(0, Math.round(db.ms)), at } : { ok: false, at };
}

// Petit cache du dernier essai de la base (horloge injectable pour les tests)
export function makeDbCache(ttlMs = DB_CACHE_MS) {
  let last = null;
  return {
    get(now = Date.now()) { return last && now - last.t < ttlMs ? last.v : null; },
    set(v, now = Date.now()) { last = { t: now, v }; },
    clear() { last = null; },
  };
}
