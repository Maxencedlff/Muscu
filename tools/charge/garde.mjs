// Garde commune aux outils de charge (docs/TEST_CHARGE.md) : JAMAIS la production.
// Refuse l'adresse du projet de production et tout ce qui n'est ni Supabase local ni un projet *.supabase.co.
// Logique pure, sans réseau ; reprise telle quelle dans mdlf.k6.js (k6 n'importe pas les modules Node).

export const PROD_REF = 'yopptmdjtnezmccdvaxf';   // projet de production (supabase/config.toml)

// { ok: true, url } (sans barre finale) ou { ok: false, error }
export function checkTarget(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return { ok: false, error: 'SUPABASE_URL absente ou illisible' }; }
  const host = u.hostname.toLowerCase();
  if (host.includes(PROD_REF)) return { ok: false, error: 'adresse de PRODUCTION refusée : test de charge seulement sur un projet de test' };
  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'host.docker.internal';
  const cloud = /^[a-z0-9]{20}\.supabase\.co$/.test(host);
  if (!local && !cloud) return { ok: false, error: `hôte inattendu : ${host} (attendu : Supabase local ou <ref>.supabase.co)` };
  if (cloud && u.protocol !== 'https:') return { ok: false, error: 'https obligatoire pour un projet en ligne' };
  return { ok: true, url: `${u.protocol}//${u.host}` };
}
