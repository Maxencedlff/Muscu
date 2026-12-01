// Tests de la fonction alerte-admin (docs/ALERTE_MAIL.md) : faux réseau, faux secrets (tests/deno/fake.ts).
// Les refus communs (méthode, secret absent ou faux) sont dans edge.test.ts.
import assert from 'node:assert/strict';
import { call, jsonResponse, request } from './fake.ts';
import { handler } from '../../supabase/functions/alerte-admin/index.ts';
import { alertEmail, ALERT_NAMES } from '../../supabase/functions/alerte-admin/alert-policy.js';

const SECRET = 'faux-secret-alerte-de-test-0123456789';   // faux, pour les tests gitleaks:allow
const ENV = { ADMIN_ALERT_SECRET: SECRET, ADMIN_ALERT_EMAIL: 'admin@exemple.invalid', RESEND_API_KEY: 'faux-resend-de-test' };
const RESEND = 'POST https://api.resend.com/emails';
const post = (body: unknown) => request('POST', { headers: { 'x-alerte-secret': SECRET }, body });

Deno.test('alerte-admin : StorageQuotaNear → jeton pris, un e-mail en français avec les chiffres, à ADMIN_ALERT_EMAIL', async () => {
  let claimBody: unknown = null;
  const { res, body, calls } = await call(handler, post({ name: 'StorageQuotaNear' }), {
    env: ENV,
    routes: {
      'POST /rest/v1/rpc/srv_admin_alert_claim': (c) => { claimBody = JSON.parse(c.body); return jsonResponse({ claimed: true, used_bytes: 720000000 }); },
      [RESEND]: () => jsonResponse({ id: 'faux' }),
    },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, sent: true });
  assert.deepEqual(claimBody, { p_name: 'StorageQuotaNear' });
  const mails = calls.filter((c) => c.url === 'https://api.resend.com/emails');
  assert.equal(mails.length, 1);
  assert.equal(mails[0].auth, 'Bearer faux-resend-de-test');
  const m = JSON.parse(mails[0].body);
  assert.deepEqual(m.to, ['admin@exemple.invalid']);
  assert.equal(m.from, 'MDLF Training <noreply@mdlf.app>');
  assert.equal(m.subject, 'MDLF : stockage Supabase bientôt plein');
  assert.equal(m.text, 'Stockage Supabase à 72 % (720 Mo sur 1 Go). Passe au plan Pro : supabase.com/dashboard › Billing.');
});

Deno.test('alerte-admin : déjà envoyé aujourd\'hui → 200 sans e-mail', async () => {
  const { res, body, calls } = await call(handler, post({ name: 'VisioQuotaTurnNear' }), {
    env: ENV, routes: { 'POST /rest/v1/rpc/srv_admin_alert_claim': () => jsonResponse({ claimed: false }) },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, sent: false });
  assert.equal(calls.filter((c) => c.url.startsWith('https://api.resend.com')).length, 0);
});

Deno.test('alerte-admin : Resend refuse → jeton du jour rendu, 502', async () => {
  let released: unknown = null;
  const { res, body } = await call(handler, post({ name: 'StorageQuotaFull' }), {
    env: ENV,
    routes: {
      'POST /rest/v1/rpc/srv_admin_alert_claim': () => jsonResponse({ claimed: true, used_bytes: 960000000 }),
      'POST /rest/v1/rpc/srv_admin_alert_release': (c) => { released = JSON.parse(c.body); return jsonResponse(null); },
      [RESEND]: () => jsonResponse({ message: 'refusé' }, 422),
    },
  });
  assert.equal(res.status, 502);
  assert.deepEqual(body, { error: 'send' });
  assert.deepEqual(released, { p_name: 'StorageQuotaFull' });
});

Deno.test('alerte-admin : nom inconnu ou corps illisible → 400, sans rien appeler', async () => {
  for (const b of [{ name: 'TypeError' }, { name: 'storagequotanear' }, {}, { name: 42 }, 'pas du json']) {
    const { res, body, calls } = await call(handler, post(b), { env: ENV });
    assert.equal(res.status, 400, JSON.stringify(b));
    assert.deepEqual(body, { error: 'name' });
    assert.equal(calls.length, 0);
  }
});

Deno.test('alerte-admin : destinataire ou clé Resend absents → 503 avant de prendre le jeton', async () => {
  for (const drop of ['ADMIN_ALERT_EMAIL', 'RESEND_API_KEY']) {
    const env = { ...ENV } as Record<string, string>; delete env[drop];
    const { res, body, calls } = await call(handler, post({ name: 'StorageQuotaNear' }), { env });
    assert.equal(res.status, 503, drop);
    assert.deepEqual(body, { error: 'not_configured' });
    assert.equal(calls.length, 0, `${drop} : jeton pris sans pouvoir envoyer`);
  }
});

Deno.test('alerte-admin : jeton refusé par la base → 500, sans e-mail', async () => {
  const { res, calls } = await call(handler, post({ name: 'VisioQuotaTurn' }), {
    env: ENV, routes: { 'POST /rest/v1/rpc/srv_admin_alert_claim': () => jsonResponse({ code: 'P0001', message: 'name' }, 400) },
  });
  assert.equal(res.status, 500);
  assert.equal(calls.filter((c) => c.url.startsWith('https://api.resend.com')).length, 0);
});

Deno.test('textes : français, sobres, chiffres arrondis, rien d\'autre que les sommes', () => {
  assert.equal(alertEmail('StorageQuotaFull', { used_bytes: 955400000 })!.text,
    'Stockage Supabase à 96 % (955 Mo sur 1 Go). Les vidéos et vocaux des bilans sont coupés (checkin_media_on), les photos restent possibles.\n'
    + 'Passe au plan Pro : supabase.com/dashboard › Billing, puis rallume checkin_media_on.');
  assert.match(alertEmail('VisioQuotaTurnNear', { used_gb: '574.26', cap_gb: '700.00' })!.text,
    /^Relais de la visio à 82 % du plafond du mois \(574,3 Go sur 700 Go\)\. /);
  assert.match(alertEmail('VisioQuotaTurn', { used_gb: 700, cap_gb: 700 })!.text, /^Relais de la visio à 100 % /);
  assert.equal(alertEmail('AlerteEssai', { used_bytes: 0 })!.subject, "MDLF : essai de l'alerte automatique");
  // Chiffres absents ou illisibles : pas de « NaN », une phrase sans chiffre
  for (const f of [{}, { used_bytes: 'abc' }, { used_bytes: -1 }, { used_bytes: null }]) {
    assert.equal(alertEmail('StorageQuotaNear', f)!.text.startsWith('Stockage Supabase : taille actuelle illisible.'), true, JSON.stringify(f));
  }
  assert.match(alertEmail('VisioQuotaTurn', { used_gb: 3, cap_gb: 0 })!.text, /illisible/);
  for (const n of ALERT_NAMES) {
    const m = alertEmail(n, { used_bytes: 1, used_gb: 1, cap_gb: 700 })!;
    assert.ok(m.subject.startsWith('MDLF : ') && !/NaN|undefined|null/.test(m.subject + m.text), n);
  }
  assert.equal(alertEmail('ErreursEnHausse', { hits_15m: 180, new_15m: 34, top_build: '2026.12.02-abc1234' })!.text,
    "180 erreurs de l'app en 15 minutes, dont 34 erreurs nouvelles, surtout sur la version 2026.12.02-abc1234.\n"
    + 'Lire : node scripts/erreurs-prod.mjs --jours 1. Au plus un e-mail par heure.');
  assert.match(alertEmail('ErreursEnHausse', { hits_15m: 51, new_15m: 1, top_build: null })!.text, /^51 erreurs de l'app en 15 minutes, dont 1 erreur nouvelle, toutes versions\./);
  // Version hors format (texte libre) : jamais recopiée dans l'e-mail
  assert.ok(!alertEmail('ErreursEnHausse', { hits_15m: 60, top_build: '<a href=x>clic</a>' })!.text.includes('href'));
  assert.match(alertEmail('ErreursEnHausse', {})!.text, /illisible/);
  // Purge RGPD (supabase/migrations/20261203050000_rgpd_durees.sql) : texte fixe, sans chiffre ni donnée
  assert.match(alertEmail('PurgeRgpd', {})!.text, /private\.rgpd_purge/);
  assert.equal(alertEmail('TypeError', {}), null);
});

Deno.test('alerte-admin : ErreursEnHausse → jeton de l\'heure pris, un e-mail avec les chiffres du passage', async () => {
  const sent: string[] = [];
  const { res, body } = await call(handler, request('POST', { body: { name: 'ErreursEnHausse' }, headers: { 'x-alerte-secret': ENV.ADMIN_ALERT_SECRET } }), {
    env: ENV, routes: {
      'POST /rest/v1/rpc/srv_admin_alert_claim': () => jsonResponse({ claimed: true, hits_15m: 75, new_15m: 3, top_build: '2026.12.03-abc1234' }),
      'POST https://api.resend.com/emails': (c) => { sent.push(c.body); return jsonResponse({ id: 'faux' }); },
    },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, sent: true });
  assert.equal(sent.length, 1);
  assert.match(JSON.parse(sent[0]).text, /^75 erreurs de l'app en 15 minutes, dont 3 erreurs nouvelles, surtout sur la version 2026\.12\.03-abc1234\./);
});
