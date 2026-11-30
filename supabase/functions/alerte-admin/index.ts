// Alerte par e-mail à Maxence quand une alerte serveur importante est écrite dans error_reports
// (docs/ALERTE_MAIL.md, migration 20261202010000_alerte_mail.sql).
//
// 1. Appelée par le déclencheur error_reports_admin_alert (pg_net), jamais par l'app : l'en-tête x-alerte-secret
//    doit valoir le secret ADMIN_ALERT_SECRET (comparaison en temps constant), sinon 401. Pas de jeton de session
//    (verify_jwt = false dans config.toml).
// 2. Corps { name } : seulement les noms de alert-policy.js (ALERT_NAMES), sinon 400.
// 3. Destinataire dans le secret ADMIN_ALERT_EMAIL (jamais dans le dépôt), envoi par Resend (RESEND_API_KEY, le même
//    que report et coach-request-alert). L'un des deux absent : 503, avant de prendre le jeton du jour.
// 4. Au plus un e-mail par nom et par jour : public.srv_admin_alert_claim (jeton du jour + chiffres du moment).
//    Déjà pris : 200 { sent: false }. Resend refuse ou ne répond pas : jeton rendu (srv_admin_alert_release), 502.
import { adminClient, env, json } from '../_shared/http.ts';
import { sameSecret } from '../_shared/same-secret.js';
import { alertEmail, isAlertName } from './alert-policy.js';

const ALERT_FROM = 'MDLF Training <noreply@mdlf.app>';

async function send(to: string, subject: string, text: string): Promise<boolean> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: ALERT_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error('alerte-admin: Resend a refusé l\'e-mail', res.status);
    return res.ok;
  } catch (e) {
    console.error('alerte-admin: Resend injoignable', e instanceof Error ? e.name : 'erreur');
    return false;
  }
}

export async function handler(req: Request): Promise<Response> {
  const secret = env('ADMIN_ALERT_SECRET');
  if (!secret || !sameSecret(req.headers.get('x-alerte-secret'), secret)) return json({ error: 'auth' }, 401);
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let name: unknown;
  try { name = (await req.json())?.name; } catch { name = null; }
  if (!isAlertName(name)) return json({ error: 'name' }, 400);
  const to = env('ADMIN_ALERT_EMAIL').trim();
  if (!to || !env('RESEND_API_KEY')) { console.error('alerte-admin: ADMIN_ALERT_EMAIL ou RESEND_API_KEY absente'); return json({ error: 'not_configured' }, 503); }

  const admin = adminClient();
  const { data: claim, error } = await admin.rpc('srv_admin_alert_claim', { p_name: name });
  if (error) { console.error('alerte-admin: jeton du jour refusé', error.code); return json({ error: 'claim' }, 500); }
  if (!claim?.claimed) return json({ ok: true, sent: false });

  const mail = alertEmail(name as string, claim)!;
  if (await send(to, mail.subject, mail.text)) return json({ ok: true, sent: true });
  const { error: relErr } = await admin.rpc('srv_admin_alert_release', { p_name: name });
  if (relErr) console.error('alerte-admin: jeton du jour non rendu', relErr.code);
  return json({ error: 'send' }, 502);
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
