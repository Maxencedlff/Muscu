// « Poser une question aux développeurs » (Réglages › Aide, docs/QUESTIONS_DEV.md), appelée par l'app.
//
// 1. L'appelant est identifié par son jeton de session (_shared/http.ts) : une question anonyme est impossible.
// 2. Entrée validée par contact-policy.js (logique pure, testée par tests/unit/contact-dev.mjs) : 400 { error, field }.
// 3. Insertion avec la clé serveur (seul rôle qui écrit dans public.dev_questions). Le déclencheur
//    private.dev_question_before_insert impose 3 questions par 24 h et par compte, 200 pour tous (429
//    { error: 'rate_limited' }), pose la date et purge les questions de plus de 12 mois.
// 4. E-mail à l'équipe (Resend, secret RESEND_API_KEY ; destinataire CONTACT_DEV_TO, contact@mdlf.app par défaut),
//    avec la capture en pièce jointe si la personne en a choisi une. La capture n'est jamais gardée sur le serveur.
//    Au mieux : Resend injoignable ou clé absente, la question reste enregistrée (notified_at nul) et l'app reçoit
//    quand même { ok: true } ; sinon notified_at est posé.
// 5. Réponse : { ok: true, id }.
import { adminClient, caller, CORS, env, json } from '../_shared/http.ts';
import { contactEmail, validateContact } from './contact-policy.js';

const FROM = 'MDLF Training <noreply@mdlf.app>';

type QuestionRow = {
  id: number; user_id: string; subject: string; message: string; reply_email: string | null;
  app_version: string | null; platform: string | null; has_screenshot: boolean; created_at: string;
};

async function sendMail(q: QuestionRow, screenshot: string | null): Promise<boolean> {
  const key = env('RESEND_API_KEY');
  if (!key) { console.error('contact-dev: RESEND_API_KEY absente, question non envoyée', q.id); return false; }
  const to = (env('CONTACT_DEV_TO') || 'contact@mdlf.app').trim();
  const { subject, text, reply_to } = contactEmail(q);
  const payload: Record<string, unknown> = { from: FROM, to: [to], subject, text };
  if (reply_to) payload.reply_to = reply_to;
  if (screenshot) payload.attachments = [{ filename: `capture-question-${q.id}.jpg`, content: screenshot }];
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error('contact-dev: Resend a refusé l\'e-mail', q.id, res.status);
    return res.ok;
  } catch (e) {
    console.error('contact-dev: Resend injoignable', q.id, e instanceof Error ? e.name : 'erreur');
    return false;
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const who = await caller(req);
  if (!who) return json({ error: 'auth' }, 401);

  let body: unknown = null;
  try { body = await req.json(); } catch { /* corps illisible ou trop gros : refusé par la validation */ }
  const input = validateContact(body);
  if (!input.ok) return json({ error: input.error, field: input.field }, input.error === 'too_large' ? 413 : 400);

  const admin = adminClient();
  const { data, error } = await admin.from('dev_questions')
    .insert({ user_id: who.user.id, ...input.value, has_screenshot: !!input.screenshot })
    .select('id, user_id, subject, message, reply_email, app_version, platform, has_screenshot, created_at')
    .single();
  if (error) {
    if (error.message === 'rate_limited') return json({ error: 'rate_limited' }, 429);
    if (error.code === '23514') return json({ error: 'invalid' }, 400);
    console.error('contact-dev: insertion refusée', error.code);
    return json({ error: 'contact' }, 500);
  }
  const q = data as QuestionRow;
  if (await sendMail(q, input.screenshot)) {
    const { error: upErr } = await admin.from('dev_questions').update({ notified_at: new Date().toISOString() }).eq('id', q.id);
    if (upErr) console.error('contact-dev: notified_at non posé', q.id, upErr.code);
  }
  return json({ ok: true, id: q.id });
}

// Toujours servi en production ; les tests Deno (tests/deno, MDLF_EDGE_TESTS=1) importent le handler sans serveur
if (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);
