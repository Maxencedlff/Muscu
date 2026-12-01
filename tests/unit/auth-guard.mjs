// Garde de l'appelant des fonctions Edge déployées sans vérification par la passerelle
// (verify_jwt = false dans supabase/config.toml). Preuve en deux temps :
//  1. la garde pure (_shared/auth-guard.js) refuse tout appel sans jeton valable, avec un faux
//     serveur d'authentification ;
//  2. chaque fonction listée en verify_jwt = false passe par caller() et répond 401 AVANT tout
//     travail (lecture du corps, signature d'Apple, base), et caller() délègue bien à la garde avec
//     auth.getUser (vérification du jeton par le serveur d'authentification, pas un simple décodage).
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, assert, sameJSON, ROOT }) {
  const guard = () => import(path.join(ROOT, 'supabase/functions/_shared/auth-guard.js'));
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const req = auth => ({ headers: { get: k => (k === 'Authorization' && auth !== undefined ? auth : null) } });

  test('garde de l\'appelant : sans jeton valable, aucun appelant (donc 401)', async () => {
    const { requireCaller, bearerToken } = await guard();
    const asked = [];
    // Faux serveur d'authentification : seul « bon » est un jeton valable
    const getUser = async jwt => { asked.push(jwt);
      return jwt === 'bon' ? { data: { user: { id: 'u-1' } }, error: null } : { data: { user: null }, error: { status: 401, message: 'invalid JWT' } }; };
    for (const auth of [undefined, '', 'bon', 'Basic bon', 'Bearer', 'Bearer ', 'Bearer   ', 'bearer bon']) {
      assert.equal(await requireCaller(req(auth), getUser), null, `en-tête ${JSON.stringify(auth)} accepté`);
    }
    assert.equal(asked.length, 0, 'le serveur d\'authentification ne doit même pas être appelé sans jeton');
    assert.equal(await requireCaller(req('Bearer faux'), getUser), null, 'jeton refusé par le serveur accepté');
    assert.equal(await requireCaller(req('Bearer x'), async () => { throw new Error('réseau'); }), null, 'panne : accepté');
    assert.equal(await requireCaller(req('Bearer x'), async () => ({ data: { user: {} }, error: null })), null, 'utilisateur sans id accepté');
    assert.equal(await requireCaller(req('Bearer x'), async () => null), null);
    // Erreur du serveur d'authentification, même accompagnée d'un utilisateur : refus
    assert.equal(await requireCaller(req('Bearer x'), async () => ({ data: { user: { id: 'u-1' } }, error: { status: 401 } })), null, 'erreur ignorée');
    sameJSON(await requireCaller(req('Bearer bon'), getUser), { user: { id: 'u-1' }, jwt: 'bon' });
    assert.equal(bearerToken(req('Bearer  bon ')), 'bon');
    assert.equal(bearerToken(null), null);
  });

  test('garde de l\'appelant : chaque fonction sans vérification de la passerelle répond 401 avant tout travail', () => {
    const config = read('supabase/config.toml');
    const open = [...config.matchAll(/\[functions\.([a-z-]+)\]\s*\n(?:#[^\n]*\n)*verify_jwt = false/g)].map(m => m[1]);
    for (const f of ['delete-account', 'revoke-apple', 'report', 'verify-purchase', 'push-send', 'coach-photos-purge', 'alerte-admin']) {
      assert.ok(open.includes(f), `${f} : verify_jwt = false absent de config.toml`);
    }
    const GUARD = /const who = await caller\(req\);\s*\n\s*if \(!who\) return json\(\{ error: 'auth' \}, 401\);/;
    const WORK = /req\.json|bodyJws|bodyCode|verifyAppleJws|adminClient|rpc\(|fetch\(/;
    // Seule exception : strava-connect (docs/STRAVA.md). Son POST (start) passe par la garde ; son GET (finish)
    // est le retour de Strava dans Safari, sans jeton de session : c'est l'état OAuth à usage unique qui désigne
    // le compte, vérifié avant tout travail.
    const OAUTH_RETURN = { 'strava-connect': { post: 'start', get: 'finish', check: 'stateLooksValid(state)' } };
    // Autre exception : push-send (docs/NOTIFICATIONS.md). Jamais appelée par l'app, seulement par la
    // planification de la base (pg_cron + pg_net), qui n'a pas de jeton de session : c'est un secret partagé
    // (PUSH_CRON_SECRET, en-tête x-push-secret, comparé en temps constant par sameSecret) qui ouvre la porte,
    // vérifié en premier ; secret absent du projet = 401 aussi (jamais une porte ouverte par oubli).
    const SHARED_SECRET = {
      'push-send': {
        read: "const secret = env('PUSH_CRON_SECRET');",
        check: "if (!secret || !sameSecret(req.headers.get('x-push-secret'), secret)) return json({ error: 'auth' }, 401);",
        policy: 'push-policy.js',
      },
      // Purge des photos de bilan (docs/PHOTOS_BILAN.md) : même modèle, secret PHOTOS_PURGE_SECRET
      'coach-photos-purge': {
        read: "const secret = env('PHOTOS_PURGE_SECRET');",
        check: "if (!secret || !sameSecret(req.headers.get('x-purge-secret'), secret)) return json({ error: 'auth' }, 401);",
        policy: 'purge-policy.js',
      },
      // Alerte par e-mail à Maxence (docs/ALERTE_MAIL.md) : même modèle, appelée par le déclencheur d'error_reports
      'alerte-admin': {
        read: "const secret = env('ADMIN_ALERT_SECRET');",
        check: "if (!secret || !sameSecret(req.headers.get('x-alerte-secret'), secret)) return json({ error: 'auth' }, 401);",
        policy: 'alert-policy.js',
      },
    };
    // Dernière exception : error-report (docs/ERREURS_PROD.md), anonyme PAR CONCEPTION (un rapport d'erreur ne
    // doit jamais être rattaché à un compte) : elle ne lit aucun jeton, et ne touche la base qu'après la
    // validation du corps (liste blanche) et la limite de fréquence par appareil.
    const ANONYMOUS = ['error-report'];
    // Comptes de démo de l'examen d'Apple (review-signin, docs/REVUE_APPLE.md section 3) : l'examinateur n'a pas encore
    // de session ; aucun jeton lu, corps validé et secret présent avant toute requête à la base
    const REVIEW = ['review-signin'];
    // Sonde de surveillance health (docs/SURVEILLANCE.md), anonyme PAR CONCEPTION (la sonde mdlf-sonde n'envoie aucun en-tête) :
    // aucun jeton lu, GET/HEAD seulement, et la base (pingDb) n'est touchée qu'après la méthode et les limites de débit.
    const PROBE = ['health'];
    // Cœur séparé (plan-import-ai, docs/IMPORT_IA.md) : le handler est construit par core.ts (makeHandler), testé sans
    // réseau avec de faux appelants ; index.ts lui donne le VRAI caller de _shared/http.ts. Les deux moitiés sont
    // vérifiées : la garde 401 en premier dans core.ts, et le branchement du vrai caller dans index.ts.
    const INJECTED = {
      'plan-import-ai': {
        wire: 'caller: async (req) => { const who = await caller(req); return who ? { id: who.user.id } : null; },',
        guard: /const who = await deps\.caller\(req\);\s*\n\s*if \(!who\) return json\(\{ error: 'auth' \}, 401\);/,
      },
    };
    for (const f of open) {
      const inj = INJECTED[f];
      if (inj) {
        const src = read(`supabase/functions/${f}/index.ts`);
        assert.ok(src.includes(inj.wire) && /^import \{[^}]*\bcaller\b[^}]*\} from '\.\.\/_shared\/http\.ts';$/m.test(src), `${f} : le vrai caller n'est pas branché`);
        assert.ok(src.trimEnd().endsWith("\nif (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);"), `${f} : Deno.serve(handler) absent ou pas en dernier`);
        const core = read(`supabase/functions/${f}/core.ts`);
        const h = core.slice(core.indexOf('const handler = async (req: Request): Promise<Response> => {'));
        const at = h.search(inj.guard);
        assert.ok(h.length > 20 && at > 0, `${f} : pas de refus 401 par caller() dans core.ts`);
        assert.ok(!WORK.test(h.slice(0, at)) && !/req\.text\(|validateInput\(/.test(h.slice(0, at)), `${f} : du travail avant la garde`);
        continue;
      }
      if (REVIEW.includes(f)) {
        const src = read(`supabase/functions/${f}/index.ts`);
        const handler = src.slice(src.indexOf('export async function handler(req: Request): Promise<Response> {'));
        // getUserById relit le compte rendu par la base (adresse du lien) : ce n'est pas lire le jeton de l'appelant
        assert.ok(!/caller\(|[Aa]uthorization|\bgetUser\(/.test(handler), `${f} : lit un jeton`);
        const db = handler.indexOf('adminClient()');
        assert.ok(db > 0 && handler.indexOf('reviewInput(') < db && handler.indexOf('pepperOk(') < db && handler.indexOf('reviewInput(') > 0, `${f} : base touchée avant la validation`);
        continue;
      }
      if (PROBE.includes(f)) {
        const src = read(`supabase/functions/${f}/index.ts`);
        const handler = src.slice(src.indexOf('export async function handler(req: Request): Promise<Response> {'));
        assert.ok(!/caller\(|[Aa]uthorization|getUser|adminClient|secretKey/.test(handler), `${f} : lit un jeton ou prend la clé serveur`);
        const db = handler.indexOf('pingDb()');
        assert.ok(db > 0 && handler.indexOf("req.method !== 'GET'") > 0 && handler.indexOf("req.method !== 'GET'") < db, `${f} : base touchée avant le refus de méthode`);
        assert.ok(handler.indexOf('perCaller.hit(') > 0 && handler.indexOf('perCaller.hit(') < db, `${f} : base touchée avant la limite de débit`);
        assert.ok(!/Access-Control-Allow-Origin/.test(read(`supabase/functions/${f}/health-policy.js`).replace(/^\/\/.*$/gm, '')), `${f} : CORS ouvert`);
        continue;
      }
      if (ANONYMOUS.includes(f)) {
        const src = read(`supabase/functions/${f}/index.ts`);
        const handler = src.slice(src.indexOf('export async function handler(req: Request): Promise<Response> {'));
        assert.ok(!/caller\(|[Aa]uthorization|getUser/.test(handler), `${f} : lit un jeton alors qu'elle doit rester anonyme`);
        const db = handler.indexOf('adminClient()');
        assert.ok(db > 0 && handler.indexOf('validateErrorReport(') > 0 && handler.indexOf('validateErrorReport(') < db, `${f} : base touchée avant la validation`);
        assert.ok(handler.indexOf('limiter.hit(') > 0 && handler.indexOf('limiter.hit(') < db, `${f} : base touchée avant la limite de fréquence`);
        continue;
      }
      const src = read(`supabase/functions/${f}/index.ts`);
      const handler = src.slice(src.indexOf('export async function handler(req: Request): Promise<Response> {'));
      assert.ok(handler.length > 20, `${f} : handler exporté introuvable`);
      assert.ok(src.trimEnd().endsWith("\nif (!Deno.env.get('MDLF_EDGE_TESTS')) Deno.serve(handler);"), `${f} : Deno.serve(handler) absent ou pas en dernier`);
      const shared = SHARED_SECRET[f];
      if (shared) {
        const at = handler.indexOf(shared.check);
        assert.ok(handler.includes(shared.read) && at > 0, `${f} : pas de refus 401 par le secret partagé`);
        assert.ok(!WORK.test(handler.slice(0, at)), `${f} : du travail avant la vérification du secret`);
        assert.ok(new RegExp(`^import \\{[^}]*\\bsameSecret\\b[^}]*\\} from '\\./${shared.policy.replace('.', '\\.')}';$`, 'm').test(src), `${f} : sameSecret ne vient pas de ${shared.policy}`);
        continue;
      }
      const ex = OAUTH_RETURN[f];
      if (ex) {
        const serve = handler.slice(0, handler.indexOf('\n}\n') + 2);
        assert.ok(serve.includes(`if (req.method === 'POST') return ${ex.post}(req);`)
          && serve.includes(`if (req.method === 'GET') return ${ex.get}(new URL(req.url));`), `${f} : aiguillage POST / GET inattendu`);
        assert.ok(!WORK.test(serve), `${f} : du travail dans le handler`);
        const post = src.slice(src.indexOf(`async function ${ex.post}(req: Request)`));
        const at = post.search(GUARD);
        assert.ok(at > 0 && !WORK.test(post.slice(0, at)), `${f} : ${ex.post} sans refus 401 par caller() en premier`);
        const get = src.slice(src.indexOf(`async function ${ex.get}(url: URL)`));
        const checkAt = get.indexOf(ex.check);
        assert.ok(checkAt > 0 && !WORK.test(get.slice(0, checkAt)), `${f} : ${ex.get} travaille avant de vérifier l'état OAuth`);
        continue;
      }
      const guardAt = handler.search(GUARD);
      assert.ok(guardAt > 0, `${f} : pas de refus 401 par caller()`);
      // Rien avant la garde, sauf OPTIONS (CORS) et la méthode
      assert.ok(!WORK.test(handler.slice(0, guardAt)), `${f} : du travail avant la garde`);
    }
    // caller() délègue à la garde, avec auth.getUser (vérification par le serveur d'authentification)
    const http = read('supabase/functions/_shared/http.ts');
    assert.ok(/import \{ requireCaller \} from '\.\/auth-guard\.js'/.test(http));
    assert.ok(/const found = await requireCaller\(req, \(jwt: string\) => \{[\s\S]{0,400}asUser\.auth\.getUser\(jwt\)/.test(http), 'caller ne vérifie pas le jeton par auth.getUser');
    assert.ok(/if \(!found\) return null;/.test(http));
  });
}
