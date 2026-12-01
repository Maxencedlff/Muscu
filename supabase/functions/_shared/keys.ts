// Clés du projet lues dans l'environnement des fonctions Edge, sans aucune dépendance : partagées par http.ts
// et par les fonctions qui doivent rester légères (health).
export const env = (k: string) => Deno.env.get(k) ?? '';
// Clé serveur : nouveau format (SUPABASE_SECRET_KEYS, JSON { nom: clé }) ou ancienne service_role
export function secretKey(): string {
  try { const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'); const k = keys.default ?? Object.values(keys)[0]; if (k) return String(k); } catch { /* format ancien */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}
export function publishableKey(): string {
  try { const keys = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}'); const k = keys.default ?? Object.values(keys)[0]; if (k) return String(k); } catch { /* format ancien */ }
  return env('SUPABASE_ANON_KEY');
}
