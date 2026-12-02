// Tests du mode { decision } de coach-request-alert (docs/COACHS_V2.md, « 1. Vérification ») : faux réseau, faux
// secrets (tests/deno/fake.ts). Les refus communs (méthode, jeton) sont dans edge.test.ts.
import assert from 'node:assert/strict';
import { call, fakeJwt, fakeUser, jsonResponse, nowS, request, USER_ID } from './fake.ts';
import { handler } from '../../supabase/functions/coach-request-alert/index.ts';

const GOOD = fakeJwt({ sub: USER_ID, role: 'authenticated', exp: nowS() + 3600 });
const COACH = '00000000-0000-4000-8000-00000000c0ac';
const ENV = { RESEND_API_KEY: 'faux-resend-de-test' };
const RESEND = 'POST https://api.resend.com/emails';
const post = (body: unknown) => request('POST', { headers: { Authorization: `Bearer ${GOOD}` }, body });

Deno.test('décision validée : la base vérifie l\'administrateur, un e-mail au coach, réponse à contact@', async () => {
  let claimBody: unknown = null;
  const { res, body, calls } = await call(handler, post({ decision: COACH.toUpperCase() }), {
    users: { [GOOD]: fakeUser() }, env: ENV,
    routes: {
      'POST /rest/v1/rpc/srv_coach_decision_claim': (c) => {
        claimBody = JSON.parse(c.body);
        return jsonResponse({ claimed: true, email: 'coach@exemple.invalid', status: 'approved', reason: null, username: 'lucie' });
      },
      [RESEND]: () => jsonResponse({ id: 'faux' }),
    },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, mailed: true });
  assert.deepEqual(claimBody, { p_admin: USER_ID, p_user: COACH }, 'appelant passé comme administrateur, cible en minuscules');
  const mails = calls.filter((c) => c.url === 'https://api.resend.com/emails');
  assert.equal(mails.length, 1);
  const m = JSON.parse(mails[0].body);
  assert.deepEqual(m.to, ['coach@exemple.invalid']);
  assert.equal(m.reply_to, 'contact@mdlf.app');
  assert.equal(m.subject, 'MDLF Training : ton compte coach est vérifié');
  assert.ok(m.text.startsWith('Bonjour lucie,'));
  assert.equal(calls.some((c) => c.path === '/rest/v1/coach_requests'), false, 'la demande n\'est pas relue en direct');
});

Deno.test('décision refusée : le motif aplati, jamais dans l\'objet', async () => {
  const { body, calls } = await call(handler, post({ decision: COACH }), {
    users: { [GOOD]: fakeUser() }, env: ENV,
    routes: {
      'POST /rest/v1/rpc/srv_coach_decision_claim': () => jsonResponse({ claimed: true, email: 'c@exemple.invalid', status: 'rejected', reason: 'Carte\nexpirée', username: 'paul' }),
      [RESEND]: () => jsonResponse({ id: 'faux' }),
    },
  });
  assert.deepEqual(body, { ok: true, mailed: true });
  const m = JSON.parse(calls.find((c) => c.url === 'https://api.resend.com/emails')!.body);
  assert.equal(m.subject, 'MDLF Training : ta demande de compte coach');
  assert.ok(m.text.includes('Motif : Carte expirée'));
});

Deno.test('décision : pas administrateur → aucun e-mail, not_found', async () => {
  const { res, body, calls } = await call(handler, post({ decision: COACH }), {
    users: { [GOOD]: fakeUser() }, env: ENV,
    routes: { 'POST /rest/v1/rpc/srv_coach_decision_claim': () => jsonResponse({ claimed: false, why: 'not_admin' }) },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, mailed: false, why: 'not_found' });
  assert.equal(calls.filter((c) => c.url.startsWith('https://api.resend.com')).length, 0);
});

Deno.test('décision : Resend refuse → jeton rendu, l\'écran proposera de renvoyer', async () => {
  let released: unknown = null;
  const { body } = await call(handler, post({ decision: COACH }), {
    users: { [GOOD]: fakeUser() }, env: ENV,
    routes: {
      'POST /rest/v1/rpc/srv_coach_decision_claim': () => jsonResponse({ claimed: true, email: 'c@exemple.invalid', status: 'approved', username: 'x' }),
      'POST /rest/v1/rpc/srv_coach_decision_release': (c) => { released = JSON.parse(c.body); return jsonResponse(null); },
      [RESEND]: () => jsonResponse({ message: 'refusé' }, 422),
    },
  });
  assert.deepEqual(body, { ok: true, mailed: false, why: 'send' });
  assert.deepEqual(released, { p_user: COACH });
});

Deno.test('décision : identifiant illisible → mode « nouvelle demande » (aucune décision lue)', async () => {
  const { calls } = await call(handler, post({ decision: 'pas-un-uuid' }), {
    users: { [GOOD]: fakeUser() }, env: ENV, routes: { 'GET /rest/v1/coach_requests': () => jsonResponse([]) },
  });
  assert.equal(calls.some((c) => c.path.includes('srv_coach_decision')), false);
});
