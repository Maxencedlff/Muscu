// Signalement d'un profil ou d'une séance (Social V1, docs/SOCIAL_V1.md), appelé par l'app depuis le
// profil d'un autre ou une carte du fil.
//
// 1. L'appelant est identifié par son jeton de session (JWT vérifié par Supabase et relu ici,
//    _shared/http.ts) : un signalement anonyme est impossible.
// 2. Entrée validée par report-policy.js (logique pure, testée par tests/unit/report.mjs) : 400
//    { error: 'invalid', field } si elle est fausse. On ne se signale pas soi-même.
// 3. Insertion avec la clé serveur (seul rôle qui peut écrire dans public.reports). Le déclencheur
//    private.report_before_insert impose 10 signalements par 24 h et par compte (429 { error:
//    'rate_limited' }), pose la date et le pseudo signalé, et purge les signalements de plus de 12 mois.
//    Compte visé inconnu (clé étrangère) : 404 { error: 'not_found' }.
// 4. Alerte par e-mail à contact@mdlf.app (API Resend, secret RESEND_API_KEY, jamais dans le dépôt).
//    Au mieux : si Resend est injoignable ou la clé absente, le signalement reste enregistré
//    (notified_at nul, requête de rattrapage en bas de la migration 20261026050000_social.sql) et
//    l'app reçoit quand même { ok: true } ; sinon notified_at est posé. Un seul e-mail par signalement, même
//    si deux appels se croisent : la ligne est d'abord prise (alertOnce), l'e-mail part ensuite.
// 5. Réponse : { ok: true }. Même signalement moins de 10 min après (erreur 'duplicate' du déclencheur de
//    20261207030000_signalement_doublon.sql) : { ok: true, duplicate: true }, et si la ligne d'origine de
//    l'appelant n'a pas encore d'alerte (Resend en échec au premier envoi), l'alerte est retentée ici.
//
// Autre entrée : { report_id } (validateAlert), alerte d'un signalement déjà enregistré par une RPC
// (report_comment, report_chat : la copie du commentaire ou des messages est gardée côté serveur).
// La ligne doit être à l'appelant et sans alerte partie (notified_at nul) ; sinon { ok: true } sans
// rien envoyer (rien n'est révélé, redemander ne double pas l'e-mail). Puis étapes 4 et 5.
import { adminClient, caller, CORS, env, json } from '../_shared/http.ts';
import { reportEmail, validateAlert, validateReport } from './report-policy.js';

const ALERT_TO = 'contact@mdlf.app';
const ALERT_FROM = 'MDLF Training <noreply@mdlf.app>';

type ReportRow = {
  id: number; reporter_id: string; target_user: string; target_username: string | null;
  kind: string; target_ref: string | null; reason: string; details: string | null; created_at: string;
};

// Envoi par l'API Resend : true si accepté
async function sendAlert(report: ReportRow): Promise<boolean> {
  const key = env('RESEND_API_KEY');
  if (!key) { console.error('report: RESEND_API_KEY absente, alerte non envoyée', report.id); return false; }
  const { subject, text } = reportEmail(report);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: ALERT_FROM, to: [ALERT_TO], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error('report: Resend a refusé l\'alerte', report.id, res.status);
    return res.ok;
  } catch (e) {
    console.error('report: Resend injoignable', report.id, e instanceof Error ? e.name : 'erreur');
    return false;
  }
}

type Admin = ReturnType<typeof adminClient>;

// Alerte au plus une fois par signalement. La ligne est prise d'abord (notified_at posé seulement s'il est encore
// nul : un seul appel gagne, même en parallèle), puis l'e-mail part. Si Resend échoue, la prise est rendue
// (notified_at remis à nul) : un réessai de l'app ou la requête de rattrapage reprendra la ligne. Prise impossible
// (erreur de lecture) : rien n'est envoyé, la ligne reste à rattraper.
async function alertOnce(admin: Admin, report: ReportRow): Promise<void> {
  const at = new Date().toISOString();
  const { data, error } = await admin.from('reports').update({ notified_at: at })
    .eq('id', report.id).is('notified_at', null).select('id');
  if (error) { console.error('report: prise de l\'alerte refusée', report.id, error.code); return; }
  if (!data?.length) return;   // déjà prise (ou déjà envoyée) par un autre appel
  if (await sendAlert(report)) return;
  const { error: backErr } = await admin.from('reports').update({ notified_at: null })
    .eq('id', report.id).eq('notified_at', at);
  if (backErr) console.error('report: prise de l\'alerte non rendue', report.id, backErr.code);
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const who = await caller(req);
  if (!who) return json({ error: 'auth' }, 401);

  let body: unknown = null;
  try { body = await req.json(); } catch { /* corps illisible : refusé par la validation */ }
  const admin = adminClient();
  const cols = 'id, reporter_id, target_user, target_username, kind, target_ref, reason, details, created_at';

  const alert = validateAlert(body);
  if (alert) {
    if (!alert.ok) return json({ error: alert.error, field: alert.field }, 400);
    const { data: row, error: readErr } = await admin.from('reports').select(cols)
      .eq('id', alert.value.report_id).eq('reporter_id', who.user.id).is('notified_at', null).maybeSingle();
    if (readErr) { console.error('report: lecture refusée', readErr.code); return json({ error: 'report' }, 500); }
    if (row) await alertOnce(admin, row as ReportRow);
    return json({ ok: true });
  }

  const input = validateReport(body, who.user.id);
  if (!input.ok) return json({ error: input.error, field: input.field }, 400);

  const { data, error } = await admin.from('reports')
    .insert({ reporter_id: who.user.id, ...input.value })
    .select(cols)
    .single();
  if (error) {
    if (error.message === 'rate_limited') return json({ error: 'rate_limited' }, 429);
    // Même signalement moins de 10 min après (réessai, double toucher) : déjà enregistré (déclencheur de
    // supabase/migrations/20261207030000_signalement_doublon.sql, même clé). Si l'alerte de la ligne d'origine n'est
    // pas partie (Resend en échec au premier envoi), elle est retentée ici ; alertOnce garde un seul e-mail.
    if (error.message === 'duplicate') {
      const v = input.value;
      let q = admin.from('reports').select(cols)
        .eq('reporter_id', who.user.id).eq('target_user', v.target_user).eq('kind', v.kind).eq('reason', v.reason)
        .is('notified_at', null).gt('created_at', new Date(Date.now() - 10 * 60_000).toISOString());
      q = v.target_ref === null ? q.is('target_ref', null) : q.eq('target_ref', v.target_ref);
      q = v.details === null ? q.is('details', null) : q.eq('details', v.details);
      const { data: prev, error: prevErr } = await q.order('id', { ascending: false }).limit(1).maybeSingle();
      if (prevErr) console.error('report: lecture du doublon refusée', prevErr.code);
      else if (prev) await alertOnce(admin, prev as ReportRow);
      return json({ ok: true, duplicate: true });
    }
    if (error.code === '23503') return json({ error: 'not_found' }, 404);
    if (error.code === '23514') return json({ error: 'invalid' }, 400);
    console.error('report: insertion refusée', error.code);
    return json({ error: 'report' }, 500);
  }

  await alertOnce(admin, data as ReportRow);
  return json({ ok: true });
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
