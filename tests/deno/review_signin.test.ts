// Fonction review-signin (comptes de démo de l'examen d'Apple, docs/REVUE_APPLE.md section 3) appelée pour de vrai avec
// un faux réseau (tests/deno/fake.ts) : corps validé avant toute requête, empreinte HMAC (jamais le code) envoyée à la
// base, lien magique demandé seulement si la base accepte, et pour ce compte seulement. Secret et codes FACTICES.
import assert from 'node:assert/strict';
import { call, jsonResponse, request } from './fake.ts';
import { handler } from '../../supabase/functions/review-signin/index.ts';
import { reviewHash, reviewInput } from '../../supabase/functions/review-signin/review-policy.js';

const PEPPER = 'f'.repeat(64);                       // faux secret
const env = { REVIEW_CODE_PEPPER: PEPPER };
const UID = '0b0b0b0b-0000-4000-8000-000000000001';
const EMAIL = 'revue.test@mdlf.app';
const CODE = '123456';                               // faux code
const CHECK = 'POST /rest/v1/rpc/review_signin_check';
const LINK = 'POST /auth/v1/admin/generate_link';
const linkOk = () => jsonResponse({ id: UID, email: EMAIL, action_link: 'https://faux.invalid', hashed_token: 'faux-jeton-hache', email_otp: '000000', verification_type: 'magiclink' });
const post = (body: unknown) => request('POST', { body });

Deno.test('review-signin : bon code → empreinte vérifiée par la base, puis lien magique du même compte', async () => {
  const { res, body, calls } = await call(handler, post({ email: ' Revue.Test@MDLF.app ', code: CODE }), { env, routes: { [CHECK]: () => jsonResponse(UID), [LINK]: linkOk } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(body, { token_hash: 'faux-jeton-hache' });
  const check = calls.find((c) => `${c.method} ${c.path}` === CHECK)!;
  assert.deepEqual(JSON.parse(check.body), { p_email: EMAIL, p_hash: await reviewHash(PEPPER, EMAIL, CODE) });
  assert.ok(!check.body.includes(CODE), 'code en clair envoyé à la base');
  const link = calls.find((c) => `${c.method} ${c.path}` === LINK)!;
  assert.deepEqual(JSON.parse(link.body).email, EMAIL);
  assert.ok(calls.indexOf(check) < calls.indexOf(link));
});

Deno.test('review-signin : refus de la base, mauvais corps, secret absent, autre compte → jamais de lien', async () => {
  const cases: [unknown, Record<string, unknown>, Record<string, () => Response>, number][] = [
    [{ email: EMAIL, code: CODE }, env, { [CHECK]: () => jsonResponse(null) }, 401],
    [{ email: 'vrai.client@gmail.com', code: CODE }, env, {}, 400],
    [{ email: EMAIL, code: '12345' }, env, {}, 400],
    [{ email: EMAIL, code: 'abcdef' }, env, {}, 400],
    ['{pas du json', env, {}, 400],
    [{ email: EMAIL, code: CODE }, {}, {}, 503],
    [{ email: EMAIL, code: CODE }, { REVIEW_CODE_PEPPER: 'court' }, {}, 503],
    [{ email: EMAIL, code: CODE }, env, { [CHECK]: () => jsonResponse({ code: 'XX000', message: 'panne' }, 500) }, 500],
  ];
  for (const [b, e, routes, status] of cases) {
    const { res, calls } = await call(handler, post(b), { env: e as Record<string, string>, routes: { ...routes, [LINK]: linkOk } });
    assert.equal(res.status, status, JSON.stringify(b));
    assert.ok(!calls.some((c) => c.path === '/auth/v1/admin/generate_link'), 'lien généré malgré le refus');
    if (status === 400 || status === 503) assert.equal(calls.length, 0, 'requête avant la validation');
  }
  // La base accepte mais le lien vise un autre compte : refusé, jeton jamais renvoyé
  const other = () => jsonResponse({ id: '0b0b0b0b-0000-4000-8000-000000000002', hashed_token: 'faux-autre' });
  const { res, body } = await call(handler, post({ email: EMAIL, code: CODE }), { env, routes: { [CHECK]: () => jsonResponse(UID), [LINK]: other } });
  assert.equal(res.status, 500);
  assert.ok(!JSON.stringify(body).includes('faux-autre'));
  const get = await call(handler, request('GET'), { env });
  assert.equal(get.res.status, 405);
});

Deno.test('review-signin : règles pures (adresse du domaine seulement, empreinte stable)', async () => {
  assert.equal(reviewInput({ email: 'x@mdlf.app.evil.com', code: CODE }), null);
  assert.equal(reviewInput({ email: 'x@sub.mdlf.app', code: CODE }), null);
  assert.deepEqual(reviewInput({ email: 'X@mdlf.app', code: ' 123456 ' }), { email: 'x@mdlf.app', code: CODE });
  const h = await reviewHash(PEPPER, EMAIL, CODE);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.notEqual(h, await reviewHash(PEPPER, EMAIL, '123457'));
  assert.notEqual(h, await reviewHash('e'.repeat(64), EMAIL, CODE));
});
