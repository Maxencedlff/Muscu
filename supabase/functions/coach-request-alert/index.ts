// Alerte e-mail d'une nouvelle demande du rôle coach (docs/PAYANT_V1.md, « Rôle coach »), appelée
// par l'app juste après public.coach_request_submit.
//
// 1. Appelant identifié par son jeton de session (_shared/http.ts, caller) : 401 sinon.
// 2. On lit SA demande avec la clé serveur (colonnes de l'alerte seulement, voir la migration
//    20261030000000_payant_tarifs.sql) : un compte ne peut déclencher d'e-mail que pour sa propre
//    demande, et une seule fois tant qu'elle n'est pas modifiée (notified_at, alert-policy.js).
// 3. E-mail à contact@mdlf.app par l'API Resend (secret RESEND_API_KEY, le même que report). Au mieux :
//    Resend injoignable ou clé absente, la demande reste en attente, visible dans
//    private.coach_requests_pending ; l'app reçoit { ok: true, notified: false }.
// 4. Mode { decision: <uuid> } (écran de vérification du site du coach, docs/COACHS_V2.md) : l'appelant doit être
//    administrateur, vérifié par la base (srv_coach_decision_claim, clé serveur), qui rend l'adresse du coach et
//    marque l'e-mail parti ; e-mail de la décision au coach (réponse à contact@mdlf.app) ; envoi raté : jeton rendu
//    (srv_coach_decision_release), l'écran propose « Renvoyer l'e-mail ». { ok, mailed }.
import { adminClient, caller, CORS, env, json } from '../_shared/http.ts';
import { decisionEmail, decisionTarget, requestEmail, shouldAlert } from './alert-policy.js';

const ALERT_TO = 'contact@mdlf.app';
const ALERT_FROM = 'MDLF Training <noreply@mdlf.app>';

async function send(subject: string, text: string, to = ALERT_TO): Promise<boolean> {
  const key = env('RESEND_API_KEY');
  if (!key) { console.error('coach-request-alert: RESEND_API_KEY absente'); return false; }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: ALERT_FROM, to: [to], subject, text, ...(to === ALERT_TO ? {} : { reply_to: ALERT_TO }) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error('coach-request-alert: Resend a refusé l\'alerte', res.status);
    return res.ok;
  } catch (e) {
    console.error('coach-request-alert: Resend injoignable', e instanceof Error ? e.name : 'erreur');
    return false;
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const who = await caller(req);
  if (!who) return json({ error: 'auth' }, 401);

  let body: unknown = null;
  try { body = await req.json(); } catch { /* corps vide : alerte d'une nouvelle demande */ }
  const target = decisionTarget(body);
  if (target) return decision(who.user.id, target);

  const admin = adminClient();
  const { data: row, error } = await admin.from('coach_requests')
    .select('user_id, card_name, card_number, diploma, status, created_at, notified_at')
    .eq('user_id', who.user.id).maybeSingle();
  if (error) { console.error('coach-request-alert: lecture refusée', error.code); return json({ error: 'read' }, 500); }
  if (!shouldAlert(row)) return json({ ok: true, notified: false });

  const { data: prof } = await admin.from('user_profiles').select('username').eq('user_id', who.user.id).maybeSingle();
  const { subject, text } = requestEmail(row, prof?.username ?? null);
  if (!(await send(subject, text))) return json({ ok: true, notified: false });
  const { error: upErr } = await admin.from('coach_requests').update({ notified_at: new Date().toISOString() })
    .eq('user_id', who.user.id).is('notified_at', null);
  if (upErr) console.error('coach-request-alert: notified_at non posé', upErr.code);
  return json({ ok: true, notified: true });
}

// E-mail de la décision au coach (point 4 de l'en-tête)
async function decision(adminId: string, target: string): Promise<Response> {
  const admin = adminClient();
  const { data: claim, error } = await admin.rpc('srv_coach_decision_claim', { p_admin: adminId, p_user: target });
  if (error) { console.error('coach-request-alert: décision illisible', error.code); return json({ error: 'read' }, 500); }
  if (!claim?.claimed) return json({ ok: true, mailed: false, why: claim?.why === 'not_admin' ? 'not_found' : claim?.why ?? 'nothing' });
  const { subject, text } = decisionEmail(claim);
  if (await send(subject, text, String(claim.email))) return json({ ok: true, mailed: true });
  const { error: relErr } = await admin.rpc('srv_coach_decision_release', { p_user: target });
  if (relErr) console.error('coach-request-alert: jeton de la décision non rendu', relErr.code);
  return json({ ok: true, mailed: false, why: 'send' });
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
