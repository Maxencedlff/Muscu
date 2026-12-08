// Commentaires (js/data/comments.js) et leur ligne d'activité (js/data/social.js) : logique pure,
// sans réseau. Mêmes règles que supabase/migrations/20261031500000_commentaires.sql.
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, assert, sameJSON, ROOT }) {
  test('commentaires : texte nettoyé et compté comme le serveur', () => {
    assert.equal(run(`commentClean('  Bravo\\r\\n\\n\\n\\nla perf  ')`), 'Bravo\n\nla perf');
    assert.equal(run(`commentClean(null)`), '');
    assert.equal(run(`commentProblem(' \\n\\t ')`), 'empty');
    // Caractères, pas unités UTF-16 : 500 emojis passent, 501 non
    assert.equal(run(`commentProblem('💪'.repeat(500))`), null);
    assert.equal(run(`commentProblem('a'.repeat(501))`), 'too_long');
    assert.equal(run(`commentLength('  é  ')`), 1);
  });

  test('commentaires et messages : le texte tapé pendant un envoi est gardé', () => {
    assert.equal(run(`draftAfterSend('Salut', 'Salut')`), '', 'rien tapé pendant l\'envoi : champ vidé');
    assert.equal(run(`draftAfterSend("Salut t'as fait ta séance ?", 'Salut')`), "t'as fait ta séance ?");
    assert.equal(run(`draftAfterSend('Salut\\nça va ?', 'Salut')`), 'ça va ?');
    assert.equal(run(`draftAfterSend('Bonjour', 'Salut')`), 'Bonjour', 'texte envoyé remplacé : rien de perdu');
    assert.equal(run(`draftAfterSend('', 'Salut')`), '', 'champ vidé à la main');
    assert.equal(run(`draftAfterSend(null, 'Salut')`), '');
  });

  test('commentaires : ligne du serveur nettoyée, inutilisable écartée', () => {
    const c = run(`cleanComment({ id: 12, user_id: 'u1', username: 'lea', avatar: '🦁', body: 'Top', at: '2026-10-31T10:00:00Z', mine: false, can_delete: true, masked: false, extra: 1 })`);
    sameJSON(Object.keys(c).sort(), ['at', 'avatar', 'body', 'canDelete', 'id', 'masked', 'mine', 'user_id', 'username']);
    assert.equal(c.canDelete, true);
    assert.equal(c.at, Date.parse('2026-10-31T10:00:00Z'));
    // Pseudo hors forme, avatar hors liste : initiale ; texte jamais réinterprété (échappé à l'affichage)
    const odd = run(`cleanComment({ id: '3', user_id: 'u2', username: '<b>x</b>', avatar: '💩', body: '<img src=x>', at: '2026-10-31T10:00:00Z', mine: 'true' })`);
    assert.equal(odd.username, null);
    assert.equal(odd.avatar, null);
    assert.equal(odd.mine, false, 'mine : true seulement');
    assert.equal(odd.body, '<img src=x>');
    for (const bad of ['null', `{ id: 0, user_id: 'u', body: 'x', at: '2026-10-31T10:00:00Z' }`, `{ id: 1, body: 'x', at: '2026-10-31T10:00:00Z' }`,
      `{ id: 1, user_id: 'u', body: '', at: '2026-10-31T10:00:00Z' }`, `{ id: 1, user_id: 'u', body: 'x', at: 'hier' }`]) {
      assert.equal(run(`cleanComment(${bad})`), null, bad);
    }
    // Texte trop long venu du serveur : coupé à 500 caractères
    assert.equal(run(`[...cleanComment({ id: 1, user_id: 'u', body: '🔥'.repeat(600), at: '2026-10-31T10:00:00Z' }).body].length`), 500);
  });

  test('commentaires : erreurs du serveur traduites', () => {
    const kinds = run(`['empty_comment', 'too_long', 'comment_forbidden', 'invalid_reason'].map(m => socialErrorKind({ code: 'P0001', message: m }))`);
    sameJSON(kinds, ['empty_comment', 'too_long', 'comment_forbidden', 'invalid_reason']);
    for (const k of kinds) assert.match(run(`socialErrorText(${JSON.stringify(k)})`), /^[A-ZÉ].+\.$/, k);
  });

  test('activité : ligne « comment » (texte, clé de départage par commentaire)', () => {
    const a = run(`cleanActivityRow({ kind: 'comment', user_id: 'u1', username: 'lea', at: '2026-10-31T10:00:00.123456+00:00', session_id: 's1',
      session_label: 'Legs', comment_id: 42, comment_text: 'Belle   séance\\n!', is_new: true })`);
    assert.equal(a.kind, 'comment');
    assert.equal(a.sessionId, 's1');
    assert.equal(a.commentId, 42);
    assert.equal(a.cursor.key, 'comment:u1:s1:42');
    assert.equal(a.cursor.at, '2026-10-31T10:00:00.123456+00:00', 'date gardée telle quelle (microsecondes)');
    assert.equal(run(`activityText(${JSON.stringify(a)})`), 'a commenté ta séance Legs : « Belle séance ! »');
    assert.equal(run(`activityText(${JSON.stringify(a)}, 'Jambes')`), 'a commenté ta séance Jambes : « Belle séance ! »');
    // Sans identifiant de commentaire ou de séance : écartée ; les autres sortes gardent leur clé
    assert.equal(run(`cleanActivityRow({ kind: 'comment', user_id: 'u1', at: '2026-10-31T10:00:00Z', session_id: 's1' })`), null);
    assert.equal(run(`cleanActivityRow({ kind: 'comment', user_id: 'u1', at: '2026-10-31T10:00:00Z', comment_id: 3 })`), null);
    assert.equal(run(`cleanActivityRow({ kind: 'reaction', user_id: 'u1', at: '2026-10-31T10:00:00Z', session_id: 's1', reaction: 'fire' }).cursor.key`), 'reaction:u1:s1');
    assert.equal(run(`cleanActivityRow({ kind: 'follower', user_id: 'u1', at: '2026-10-31T10:00:00Z' }).cursor.key`), 'follower:u1:');
    assert.equal(run(`cleanActivityRow({ kind: 'poke', user_id: 'u1', at: '2026-10-31T10:00:00Z' })`), null, 'sorte inconnue : écartée');
  });
  test('commentaires : réponses rapides (record seulement s\'il y en a un, déjà laissée retirée, acceptées par le serveur)', () => {
    sameJSON(run('quickComments([])'), ['Belle séance', 'Régulier', 'Respect', 'Solide']);
    assert.equal(run('quickComments([], { record: true })[0]'), 'Beau record');
    const rows = [{ mine: true, body: 'Respect' }, { mine: false, body: 'Belle séance 💪' }, null];
    sameJSON(run(`quickComments(${JSON.stringify(rows)})`), ['Belle séance', 'Régulier', 'Solide'], 'celle d\'un autre reste proposée');
    // Chaque phrase : un commentaire valable, et dans la liste vérifiée contre le filtre du serveur
    const sql = fs.readFileSync(path.join(ROOT, 'tests/sql/commentaires_test.sql'), 'utf8');
    for (const t of run('quickComments([], { record: true })')) {
      assert.equal(run(`commentProblem(${JSON.stringify(t)})`), null, t);
      assert.equal(run(`commentClean(${JSON.stringify(t)})`), t, `${t} : déjà propre`);
      assert.ok(sql.includes(`'${t.replace(/'/g, "''")}'`), `${t} absente de tests/sql/commentaires_test.sql`);
    }
  });

  test('commentaires : deux suppressions rapprochées, la 1re refusée ne fait pas revenir la 2e ; un fil lu avant ne la remet pas', async () => {
    const r = await run(`(async () => {
      const u = account.user, realSb = sb, threads = comments.threads;
      const tick = () => new Promise(res => setTimeout(res, 0));
      const calls = [];
      try {
        account.user = { id: 'me' };
        comments.threads = {};
        sb = { rpc: (fn, args) => new Promise(res => calls.push({ fn, args, res })) };
        const c = (id, body) => ({ id, user_id: 'lea', username: 'lea', body, at: new Date(id * 1000).toISOString(), mine: false, can_delete: true });
        const t = commentsOf('me', 's1');
        t.rows = [c(1, 'a'), c(2, 'b'), c(3, 'c')].map(cleanComment);
        const load = commentsLoad('me', 's1');                 // relecture partie avant les suppressions
        const d1 = commentsDelete('me', 's1', 1), d2 = commentsDelete('me', 's1', 2);
        calls[1].res({ data: null, error: { message: 'boom' } });   // 1re refusée
        calls[2].res({ data: true, error: null });                  // 2e faite
        await Promise.all([d1, d2]);
        const afterDel = t.rows.map(x => x.id);
        calls[0].res({ data: [c(1, 'a'), c(2, 'b'), c(3, 'c')], error: null });   // page lue avant : contient encore le 2
        await load; await tick();
        return { afterDel, afterLoad: t.rows.map(x => x.id) };
      } finally { account.user = u; sb = realSb; comments.threads = threads; }
    })()`);
    sameJSON(r.afterDel, [1, 3], 'le 1 revient (refusé), le 2 reste supprimé');
    sameJSON(r.afterLoad, [1, 3], 'la page lue avant la suppression ne remet pas le 2');
  });
}
