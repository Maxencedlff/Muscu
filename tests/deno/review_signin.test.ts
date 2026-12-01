// Fonction review-signin (comptes de démo de l'examen d'Apple, docs/REVUE_APPLE.md section 3) appelée pour de vrai avec
// un faux réseau (tests/deno/fake.ts) : corps validé avant toute requête, empreinte HMAC (jamais le code) envoyée à la
// base, lien magique demandé seulement si la base accepte, et pour ce compte seulement. Secret et codes FACTICES.
import assert from 'node:assert/strict';
import { call, jsonResponse, request } from './fake.ts';
import { handler } from '../../supabase/functions/review-signin/index.ts';
import { reviewCors, reviewHash, reviewInput } from '../../supabase/functions/review-signin/review-policy.js';

const PEPPER = 'f'.repeat(64);                       // faux secret
const env = { REVIEW_CODE_PEPPER: PEPPER };
const UID = '0b0b0b0b-0000-4000-8000-000000000001';
const EMAIL = 'revue.test@mdlf.app';
const CODE = '123456';                               // faux code
const CHECK = 'POST /rest/v1/rpc/review_signin_check';
const LINK = 'POST /auth/v1/admin/generate_link';
const GET_USER = `GET /auth/v1/admin/users/${UID}`;
const userOk = () => jsonResponse({ id: UID, email: EMAIL, aud: 'authenticated' });
const linkOk = () => jsonResponse({ id: UID, email: EMAIL, action_link: 'https://faux.invalid', hashed_token: 'faux-jeton-hache', email_otp: '000000', verification_type: 'magiclink' });
const post = (body: unknown, origin = 'capacitor://localhost') => request('POST', { body, headers: { Origin: origin } });

Deno.test('review-signin : bon code → empreinte vérifiée par la base, adresse relue sur le compte, lien magique du même compte', async () => {
  const { res, body, calls } = await call(handler, post({ email: ' Revue.Test@MDLF.app ', code: CODE }), { env, routes: { [CHECK]: () => jsonResponse(UID), [GET_USER]: userOk, [LINK]: linkOk } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(body, { token_hash: 'faux-jeton-hache' });
  const check = calls.find((c) => `${c.method} ${c.path}` === CHECK)!;
  assert.deepEqual(JSON.parse(check.body), { p_email: EMAIL, p_hash: await reviewHash(PEPPER, EMAIL, CODE) });
  assert.ok(!check.body.includes(CODE), 'code en clair envoyé à la base');
  const link = calls.find((c) => `${c.method} ${c.path}` === LINK)!;
  assert.deepEqual(JSON.parse(link.body).email, EMAIL);
  const getUser = calls.find((c) => `${c.method} ${c.path}` === GET_USER)!;
  assert.ok(calls.indexOf(check) < calls.indexOf(getUser) && calls.indexOf(getUser) < calls.indexOf(link));
});

Deno.test('review-signin : lien généré sur l\'adresse RELUE du compte, jamais sur celle du corps ; compte introuvable → 500', async () => {
  // La base rend le compte ; son adresse (relue) diffère de la casse tapée : c'est elle qui sert
  const relue = () => jsonResponse({ id: UID, email: 'revue.test@mdlf.app' });
  const { calls } = await call(handler, post({ email: 'REVUE.TEST@mdlf.app', code: CODE }), { env, routes: { [CHECK]: () => jsonResponse(UID), [GET_USER]: relue, [LINK]: linkOk } });
  assert.equal(JSON.parse(calls.find((c) => c.path === '/auth/v1/admin/generate_link')!.body).email, 'revue.test@mdlf.app');
  for (const u of [() => jsonResponse({ message: 'User not found' }, 404), () => jsonResponse({ id: 'autre', email: EMAIL }), () => jsonResponse({ id: UID })]) {
    const r = await call(handler, post({ email: EMAIL, code: CODE }), { env, routes: { [CHECK]: () => jsonResponse(UID), [GET_USER]: u, [LINK]: linkOk } });
    assert.equal(r.res.status, 500);
    assert.ok(!r.calls.some((c) => c.path === '/auth/v1/admin/generate_link'), 'lien généré sans compte relu');
  }
});

Deno.test('review-signin : CORS limité aux origines de l\'app', async () => {
  for (const o of ['capacitor://localhost', 'https://localhost', 'https://muscu-eta.vercel.app']) assert.equal((reviewCors(o) as Record<string, string>)['Access-Control-Allow-Origin'], o);
  for (const o of ['https://evil.example', 'null', '', 'capacitor://localhost.evil']) assert.equal((reviewCors(o) as Record<string, string>)['Access-Control-Allow-Origin'], undefined);
  const { res } = await call(handler, request('OPTIONS', { headers: { Origin: 'https://evil.example' } }), { env });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  const r = await call(handler, request('OPTIONS', { headers: { Origin: 'capacitor://localhost' } }), { env });
  assert.equal(r.res.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');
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
  const { res, body } = await call(handler, post({ email: EMAIL, code: CODE }), { env, routes: { [CHECK]: () => jsonResponse(UID), [GET_USER]: userOk, [LINK]: other } });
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
