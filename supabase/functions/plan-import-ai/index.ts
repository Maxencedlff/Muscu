// Import d'un programme aidé par l'IA (docs/IMPORT_IA.md), appelé par l'app (js/features/plan-import-ui.js) quand le
// moteur gratuit hésite ou que le coach touche « Lire avec l'aide de l'IA ».
//
// Ce fichier ne fait que brancher les vraies dépendances sur core.ts :
// - appelant : jeton de session relu sur le serveur d'authentification (_shared/http.ts, caller ; verify_jwt = false
//   dans config.toml, comme les autres fonctions) ;
// - magasin : les fonctions SQL de 20261130010000_import_ia.sql, avec la clé serveur (quotas, dépense, cache) ;
// - modèle : SDK officiel d'Anthropic, clé lue dans le secret ANTHROPIC_API_KEY (Deno.env), jamais écrite ailleurs ;
//   sans clé, l'aide est coupée (503 ai_off) et l'app garde le moteur gratuit ;
// - réglages : PROD_OPTIONS, Haiku 5.5 seul (texte et photo), AUCUNE montée vers Sonnet (cascade: false, mesure du
//   28/11/2026, docs/IMPORT_IA.md « Recommandation ») ; vérifiés par tests/deno/plan_import_ai.test.ts.
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0';
import { adminClient, caller, env } from '../_shared/http.ts';
import { makeHandler, type Deps, type ModelClient, type Store } from './core.ts';
import { MODEL_FIRST } from './plan-ai-policy.js';

const store: Store = {
  async reserve({ user, importId, model, worstUsd }) {
    const { data, error } = await adminClient().rpc('plan_ai_reserve', { p_user: user, p_import: importId, p_model: model, p_worst_usd: worstUsd });
    if (error) {
      // Quota du jour : la base le redit dans le détail de l'erreur (plan_ai_reserve), l'app l'affiche tel quel
      if (error.message === 'quota_user') return { ok: false, reason: 'quota_user', limit: Number.parseInt(String(error.details ?? ''), 10) || undefined };
      if (error.message === 'quota_global') return { ok: false, reason: 'quota_global' };
      console.error('plan-import-ai: réservation refusée', error.code);
      return { ok: false, reason: 'store' };
    }
    return { ok: true, id: Number(data) };
  },
  async settle(id, { ok, usage }) {
    const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null);
    const { data, error } = await adminClient().rpc('plan_ai_settle', {
      p_id: id, p_ok: ok, p_input: n(usage?.input_tokens), p_output: n(usage?.output_tokens),
      p_cache_write: n(usage?.cache_creation_input_tokens), p_cache_read: n(usage?.cache_read_input_tokens),
    });
    if (error) { console.error('plan-import-ai: règlement refusé', error.code); return null; }
    return data === null ? null : Number(data);
  },
  async cacheGet(keys) {
    const { data, error } = await adminClient().rpc('plan_ai_cache_get', { p_keys: keys });
    if (error) { console.error('plan-import-ai: cache illisible', error.code); return new Map(); }
    return new Map((data as Array<{ key: string; value: unknown }> ?? []).map((r) => [r.key, r.value]));
  },
  async cachePut(entries) {
    const { error } = await adminClient().rpc('plan_ai_cache_put', { p_entries: entries });
    if (error) console.error('plan-import-ai: cache non écrit', error.code);
  },
};

// Réglages de production : la montée vers Sonnet triple le coût pour 0 point au lot de contrôle, et Sonnet sur la photo
// coûte 20 à 40 fois plus sans être plus juste (docs/IMPORT_IA.md). Ni l'usage détaillé ni le cache ne sont dits à l'app
export const PROD_OPTIONS: NonNullable<Deps['options']> = Object.freeze({ cascade: false, modelImage: MODEL_FIRST, exposeUsage: false });

export const handler = makeHandler({
  caller: async (req) => { const who = await caller(req); return who ? { id: who.user.id } : null; },
  store,
  client: () => {
    const apiKey = env('ANTHROPIC_API_KEY');
    if (!apiKey) { console.error('plan-import-ai: ANTHROPIC_API_KEY absente, aide coupée'); return null; }
    // Adresse et journal fixés ici, pas par l'environnement : une variable ANTHROPIC_BASE_URL ou ANTHROPIC_LOG posée par
    // erreur n'envoie pas la clé ailleurs et ne journalise rien de la requête
    return new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com', logLevel: 'off', maxRetries: 0, timeout: 55_000 }) as unknown as ModelClient;
  },
  options: PROD_OPTIONS,
});

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
