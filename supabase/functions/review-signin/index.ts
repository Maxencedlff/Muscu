// Connexion d'un compte de démo de l'examen d'Apple par un code fixe (docs/REVUE_APPLE.md, section 3), appelée par
// js/data/account.js quand le code reçu par e-mail est refusé pour une adresse @mdlf.app.
//
// 1. Appel sans session (verify_jwt = false) : corps { email, code } (review-policy.js), 400 sinon.
// 2. Secret REVIEW_CODE_PEPPER (secret de la fonction, jamais dans le dépôt) : 503 not_configured s'il manque.
// 3. Empreinte HMAC du code, vérifiée par public.review_signin_check (service_role seul) : interrupteur
//    app_config.review_login_on, révocation, 10 codes faux par heure, révocation automatique au 30e en 24 h, journal.
//    Toute erreur → 401 { error: 'invalid' }, la même réponse pour une adresse inconnue et un code faux.
// 4. Lien magique généré par l'API d'administration (aucun e-mail envoyé) pour ce compte, et lui seul : l'app ouvre la
//    session avec verifyOtp({ token_hash, type: 'magiclink' }). Le jeton n'est jamais journalisé.
import { adminClient, CORS, env, json } from '../_shared/http.ts';
import { pepperOk, reviewHash, reviewInput } from './review-policy.js';

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body: unknown = null;
  try { body = await req.json(); } catch { /* corps illisible : refusé ci-dessous */ }
  const input = reviewInput(body);
  if (!input) return json({ error: 'invalid' }, 400);
  const pepper = env('REVIEW_CODE_PEPPER');
  if (!pepperOk(pepper)) { console.error('review-signin: REVIEW_CODE_PEPPER absent'); return json({ error: 'not_configured' }, 503); }

  const admin = adminClient();
  const { data: userId, error } = await admin.rpc('review_signin_check', { p_email: input.email, p_hash: await reviewHash(pepper, input.email, input.code) });
  if (error) { console.error('review-signin: vérification refusée par la base', error.code); return json({ error: 'server' }, 500); }
  if (typeof userId !== 'string' || !userId) return json({ error: 'invalid' }, 401);

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: input.email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash || link?.user?.id !== userId) {
    console.error('review-signin: lien non généré ou autre compte', linkError?.status ?? '');
    return json({ error: 'server' }, 500);
  }
  return new Response(JSON.stringify({ token_hash: tokenHash }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
