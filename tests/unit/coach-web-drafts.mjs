// ═══════════════════════════════════════════════════════════
//  Appli web du coach, brouillons automatiques (docs/COACH_WEB.md, « Brouillons automatiques ») : clés par coach, par
//  éditeur et par portée ; brouillon d'un autre coach jamais lu ; bornes (taille, nombre, 30 jours) ; textes du bandeau
//  et de la mention ; un passage écrit le programme en cours, l'efface après l'envoi, n'écrase jamais un brouillon pas
//  encore repris ; effacés à « Se déconnecter » et sans « Rester connecté », gardés sinon ; formes vérifiées à la reprise.
//  Contexte vm des scripts de coach-web/index.html (main.js excepté), comme coach-web.mjs.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}

export default function ({ test, assert, ROOT }) {
  const html = fs.readFileSync(path.join(ROOT, 'coach-web/index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => path.normalize(path.join('coach-web', m[1])));
  const local = new MemoryStorage(), tab = new MemoryStorage();
  const sandbox = { console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Intl, atob, btoa, TextEncoder, TextDecoder, crypto: globalThis.crypto,
    localStorage: local, sessionStorage: tab, navigator: {}, addEventListener() {},
    document: { querySelector: () => null, getElementById: () => null, addEventListener() {}, activeElement: null } };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of files.filter(f => !f.endsWith('main.js'))) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const run = code => vm.runInContext(code, ctx);
  run('var deskIdleEnding = false; var deskRoute = () => ({ name: \'student\', tab: \'programme\', part: null });');   // main.js (pas chargé ici)
  const J = o => JSON.stringify(o);
  const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', LEA = '33333333-3333-3333-3333-333333333333';
  const NOW = run('new Date(2026, 11, 6, 15, 0).getTime()');
  const draftKeys = st => [...st.map.keys()].filter(k => k.startsWith('mdlf_coach_web_draft:')).sort();
  const clear = () => { local.map.clear(); tab.map.clear(); run('drafts.live.clear(); drafts.state = {}; drafts.sig = {}; drafts.metas = null'); };

  test('coach web brouillons : scripts chargés avant leurs appels (modèle avant api.js, inscription avant les éditeurs)', () => {
    const at = f => files.indexOf(path.normalize(`coach-web/js/desk/${f}`));
    assert.ok(at('drafts-model.js') >= 0 && at('drafts-model.js') < at('api.js'), 'DESK_DRAFT_PREFIX lu par api.js au chargement');
    for (const f of ['programme.js', 'diet-editor.js', 'templates.js']) assert.ok(at('drafts.js') < at(f), `drafts.js avant ${f}`);
    assert.equal(J(run('Object.keys(drafts.eds).sort()')), J(['ck', 'diet', 'prog']), 'trois éditeurs inscrits');
    assert.ok(html.includes('<link rel="stylesheet" href="css/desk-brouillon.css">'));
  });

  test('coach web brouillons : clé par coach, éditeur et portée ; clés trafiquées et brouillon d\'un autre coach refusés', () => {
    const k = run(`deskDraftKey(${J(A)}, 'prog', ${J(LEA)})`);
    assert.equal(k, `mdlf_coach_web_draft:${A}:prog:${LEA}`);
    assert.equal(J(run(`deskDraftParseKey(${J(k)})`)), J({ coach: A, editor: 'prog', scope: LEA }));
    assert.equal(run(`deskDraftKey(${J(A)}, 'diet', 'st:${LEA}')`), `mdlf_coach_web_draft:${A}:diet:st:${LEA}`, 'portée avec deux-points');
    for (const bad of [`deskDraftKey('x', 'prog', 'a')`, `deskDraftKey(${J(A)}, 'autre', 'a')`, `deskDraftKey(${J(A)}, 'prog', '<b>')`, `deskDraftKey(${J(A)}, 'prog', '')`]) assert.equal(run(bad), null, bad);
    assert.equal(run(`deskDraftParseKey('mdlf_coach_web_draft:${A}:prog')`), null);
    const raw = run(`deskDraftSerialize({ coach: ${J(A)}, editor: 'prog', scope: ${J(LEA)}, sid: ${J(LEA)}, name: 'P', what: '3 séances', data: { x: 1 }, at: ${NOW} }).raw`);
    assert.equal(run(`deskDraftParse(${J(k)}, ${J(raw)}, ${NOW}).what`), '3 séances');
    // Le même contenu sous la clé d'un autre coach (copié à la main) : jamais lu
    assert.equal(run(`deskDraftParse(${J(k.replace(A, B))}, ${J(raw)}, ${NOW})`), null);
    assert.equal(run(`deskDraftParse(${J(k)}, ${J(raw)}, ${NOW} + 31 * 86400000)`), null, 'plus de 30 jours');
    assert.equal(run(`deskDraftParse(${J(k)}, '{pas du json', ${NOW})`), null);
    assert.equal(run(`deskDraftSerialize({ coach: ${J(A)}, editor: 'prog', scope: 'x', data: { s: 'x'.repeat(300001) }, at: 1 }).kind`), 'too_big');
  });

  test('coach web brouillons : nettoyage (autre coach, 30 jours, 30 brouillons, 1 500 000 caractères ; jamais celui qu\'on écrit)', () => {
    const one = (coach, scope, at, size = 10) => ({ key: run(`deskDraftKey(${J(coach)}, 'ck', ${J(scope)})`),
      raw: run(`deskDraftSerialize({ coach: ${J(coach)}, editor: 'ck', scope: ${J(scope)}, data: { s: ${J('x'.repeat(size))} }, at: ${at} }).raw`) });
    const list = [one(A, 'a', NOW - 1000), one(B, 'b', NOW - 1000), one(A, 'old', NOW - 31 * 86400000), { key: 'mdlf_coach_web_draft:x', raw: '{}' }];
    ctx.__l = list;
    const drop = run(`deskDraftPrune(__l, ${J(A)}, ${NOW})`);
    assert.equal(J([...drop].sort()), J([list[1].key, list[2].key, list[3].key].sort()), 'autre coach, trop vieux, illisible');
    ctx.__l = Array.from({ length: 32 }, (_, i) => one(A, `t${i}`, NOW - (40 - i) * 1000));
    const d2 = run(`deskDraftPrune(__l, ${J(A)}, ${NOW}, { keep: __l[0].key })`);
    assert.equal(d2.length, 2, `30 au plus, celui qu'on écrit compté : ${d2.length}`);
    assert.ok(!d2.includes(ctx.__l[0].key), 'la clé écrite reste, même la plus ancienne');
    assert.equal(J(d2), J([ctx.__l[1].key, ctx.__l[2].key]), 'les plus anciens d\'abord');
    ctx.__l = Array.from({ length: 6 }, (_, i) => one(A, `g${i}`, NOW - (10 - i) * 1000, 290000));
    assert.equal(run(`deskDraftPrune(__l, ${J(A)}, ${NOW}, { keep: 'k', extra: 200000 })`).length, 2, '1 500 000 caractères en tout');
  });

  test('coach web brouillons : textes (il y a 2 s, hier à 21 h 40, bandeau)', () => {
    assert.equal(run(`deskDraftAgo(${NOW - 2000}, ${NOW})`), 'il y a 2 s');
    assert.equal(run(`deskDraftAgo(${NOW}, ${NOW})`), 'à l\'instant');
    assert.equal(run(`deskDraftAgo(${NOW - 5 * 60000}, ${NOW})`), 'il y a 5 min');
    const yest = run('new Date(2026, 11, 5, 21, 40).getTime()'), today = run('new Date(2026, 11, 6, 9, 5).getTime()'), old = run('new Date(2026, 11, 3, 8, 0).getTime()');
    assert.equal(run(`deskDraftWhen(${yest}, ${NOW})`), 'hier à 21 h 40');
    assert.equal(run(`deskDraftWhen(${today}, ${NOW})`), 'aujourd\'hui à 9 h 05');
    assert.equal(run(`deskDraftWhen(${old}, ${NOW})`), 'le 3 décembre à 8 h 00');
    assert.equal(run(`deskDraftBannerText({ word: 'envoyé', name: 'Programme de Léa', what: '3 séances', at: ${yest} }, ${NOW})`),
      'Tu as un brouillon non envoyé : « Programme de Léa » (3 séances, modifié hier à 21 h 40)');
    assert.equal(run(`deskDraftBannerText({ word: 'enregistré', name: '', what: '', at: ${today} }, ${NOW})`), 'Tu as un brouillon non enregistré (modifié aujourd\'hui à 9 h 05)');
  });

  // Programme de 3 séances créé ici, pour Léa
  const blank3 = () => run(`(() => {
    const b = deskPgBlank('Léa'); deskPgUse({ id: b.id, data: b.data }, { fresh: true, blank: true }); pg.id = ${J(LEA)};
    deskPgAddSession(pg.draft); deskPgAddSession(pg.draft);
    pg.draft.sessions.forEach((s, i) => s.exercises.push(deskPgNewExercise(['Squat', 'Développé couché', 'Rowing barre'][i])));
    return b.id; })()`);

  test('coach web brouillons : passage — programme écrit (localStorage avec « Rester connecté »), effacé après l\'envoi', () => {
    clear();
    run(`desk.user = { id: ${J(A)} }`);
    const id = blank3();
    run('deskDraftPass()');
    const key = `mdlf_coach_web_draft:${A}:prog:${LEA}`;
    assert.equal(J(draftKeys(local)), J([key]), 'écrit dans localStorage (case cochée par défaut)');
    assert.equal(draftKeys(tab).length, 0);
    const e = run(`deskDraftParse(${J(key)}, localStorage.getItem(${J(key)}))`);
    assert.equal(J([e.sid, e.name, e.what, e.word, e.data.progId, e.data.fresh, e.data.blank]), J([LEA, 'Programme de Léa', '3 séances', 'envoyé', id, true, true]));
    assert.equal(J(e.data.draft.sessions.map(s => s.exercises.map(x => x.name))), J([['Squat'], ['Développé couché'], ['Rowing barre']]));
    assert.ok(!JSON.stringify(e.data).includes('"_k"'), 'sans clés d\'écran');
    assert.equal(run('drafts.state.prog.kind'), 'saved');
    assert.match(run('deskDraftStatusText("prog")'), /^Brouillon enregistré · /);
    // Champ en cours de saisie (pas encore quitté) : pris dans le brouillon
    const k0 = run('pg.draft.sessions[0].exercises[0]._k');
    sandbox.document.activeElement = { dataset: { pgF: 'sets', k: k0 }, value: '5' };
    run('deskDraftPass()');
    assert.equal(run(`deskDraftParse(${J(key)}, localStorage.getItem(${J(key)})).data.draft.sessions[0].exercises[0].sets`), 5);
    assert.equal(run('pg.draft.sessions[0].exercises[0].sets'), 3, 'l\'éditeur, lui, ne change pas');
    sandbox.document.activeElement = null;
    // Envoi réussi (deskPgSent) : plus de changement, brouillon effacé
    run('deskPgSent(pg.id, pg.progId, deskPgPayload(pg.draft, pg.progId).data, deskPgSnapshot(pg.draft, pg.progId)); deskDraftPass()');
    assert.equal(draftKeys(local).length, 0, 'effacé après l\'envoi');
    assert.equal(run('drafts.state.prog'), null);
  });

  test('coach web brouillons : un brouillon pas encore repris n\'est jamais écrasé ; le quitter le garde', () => {
    clear();
    run(`desk.user = { id: ${J(A)} }`);
    blank3();
    run('deskDraftPass()');
    const key = `mdlf_coach_web_draft:${A}:prog:${LEA}`, before = local.getItem(key);
    // Page rouverte : l'éditeur repart vide (mémoire), le brouillon est « à reprendre »
    run('drafts.live.clear(); drafts.metas = null; deskPgReset(); deskDraftPass()');
    assert.equal(local.getItem(key), before, 'gardé en quittant');
    assert.ok(run(`deskDraftBannerHtml({ sid: ${J(LEA)} })`).includes('data-draft="resume"'), 'bandeau sur la fiche de Léa');
    assert.equal(run(`deskDraftBannerHtml({ sid: '44444444-4444-4444-4444-444444444444' })`), '', 'pas sur la fiche d\'un autre élève');
    // Nouveau programme ouvert pour Léa sans reprendre : rien n'écrase le brouillon
    blank3();
    run('pg.draft.sessions[0].exercises.push(deskPgNewExercise("Hip thrust")); deskDraftPass()');
    assert.equal(local.getItem(key), before, 'pas écrasé');
    assert.equal(run('drafts.state.prog.kind'), 'blocked');
    assert.equal(run('deskDraftUnsafe("prog")'), true, 'fermer l\'onglet reste confirmé : ces changements-là ne sont pas gardés');
    // Un autre coach sur le même ordinateur : ne voit rien, et le brouillon du premier part
    run(`desk.user = { id: ${J(B)} }; drafts.metas = null; drafts.live.clear()`);
    assert.equal(run(`deskDraftBannerHtml({ sid: ${J(LEA)} })`), '');
    assert.equal(draftKeys(local).length, 0, 'brouillon de l\'autre compte effacé');
  });

  test('coach web brouillons : effacés à « Se déconnecter » et sans « Rester connecté » ; gardés sinon', async () => {
    const seed = () => { clear(); run(`desk.user = { id: ${J(A)} }`); blank3(); run('deskDraftPass()'); };
    seed();
    await run('deskSignOut({ forgetKeep: false })');
    assert.equal(draftKeys(local).length, 1, '« Rester connecté », session fermée (jeton refusé, 90 jours) : gardé pour ce coach');
    seed();
    await run('deskSignOut({ forgetKeep: true })');
    assert.equal(draftKeys(local).length, 0, '« Se déconnecter de cet ordinateur » : effacé');
    // Case décochée : dans l'onglet (sessionStorage), effacé à la fin de la session
    clear();
    run('deskSetKeep(false)');
    run(`desk.user = { id: ${J(A)} }`); blank3(); run('deskDraftPass()');
    assert.equal(J([draftKeys(local).length, draftKeys(tab).length]), J([0, 1]), 'sans « Rester connecté » : sessionStorage');
    run('deskSetKeep(true)');
    assert.equal(J([draftKeys(local).length, draftKeys(tab).length]), J([1, 0]), 'recochée : suit la session');
    run('deskSetKeep(false)');
    await run('deskSignOut({ forgetKeep: false })');
    assert.equal(draftKeys(local).length + draftKeys(tab).length, 0, 'session fermée sans « Rester connecté » : effacé');
    run('localStorage.removeItem(DESK_KEEP_KEY)');
  });

  test('coach web brouillons : jeton refusé sans « Rester connecté », le programme reste dans l\'onglet pour le même coach', async () => {
    clear();
    run('deskSetKeep(false)');
    run(`desk.user = { id: ${J(A)} }`); blank3(); run('deskDraftPass()');
    const key = draftKeys(tab)[0];
    assert.ok(/:prog:/.test(key), key);
    // Un autre brouillon (plan diète) dans l'onglet : lui part, comme avant
    tab.setItem(key.replace(':prog:', ':diet:'), tab.getItem(key));
    await run('deskSignOut({ keepTab: true })');
    assert.equal(J(draftKeys(tab)), J([key]), 'programme gardé, le reste effacé');
    assert.equal(draftKeys(local).length, 0);
    // Reconnexion du même coach : bandeau « brouillon non envoyé » proposé
    run(`desk.user = { id: ${J(A)} }; drafts.metas = null; drafts.live.clear()`);
    assert.match(run(`deskDraftBannerHtml({ sid: ${J(LEA)} })`), /brouillon/i, 'rendu au même coach');
    // Un autre coach dans le même onglet : rien affiché, et le brouillon part
    await run('deskSignOut({ keepTab: true })');
    run(`desk.user = { id: ${J(B)} }; drafts.metas = null; drafts.live.clear()`);
    assert.equal(run(`deskDraftBannerHtml({ sid: ${J(LEA)} })`), '');
    assert.equal(draftKeys(tab).length, 0, 'brouillon de l\'autre coach effacé');
    // « Se déconnecter de cet ordinateur » ne garde jamais rien, même avec keepTab
    clear(); run(`desk.user = { id: ${J(A)} }`); blank3(); run('deskDraftPass()');
    await run('deskSignOut({ forgetKeep: true, keepTab: true })');
    assert.equal(draftKeys(tab).length + draftKeys(local).length, 0);
    // La fin de session par le serveur demande keepTab ; la fin pour inactivité et « Se déconnecter », non
    const main = fs.readFileSync(path.join(ROOT, 'coach-web/js/desk/main.js'), 'utf8');
    const end = main.slice(main.indexOf('async function deskEndSession'), main.indexOf('// ── Textes pas envoyés'));
    assert.match(end, /const tokenLost = !forget && !expired;/);
    assert.match(end, /deskDraftFlush\(\)/, 'brouillon écrit avant la fermeture');
    assert.match(end, /deskSignOut\(\{ forgetKeep: forget, keepTab: tokenLost \}\)/);
    run('localStorage.removeItem(DESK_KEEP_KEY)');
  });

  test('coach web brouillons : formes vérifiées à la reprise', () => {
    const ok = run(`deskDraftProgOk({ name: 'P', sessions: [{ key: 'sA', label: 'Séance A', exercises: [{ name: 'Squat' }] }] })`);
    assert.equal(ok, true);
    for (const bad of ['null', '{ name: 1, sessions: [] }', `{ name: 'P', sessions: [] }`, `{ name: 'P', sessions: [{ key: 'sA', label: 'A', exercises: [{}] }] }`])
      assert.equal(run(`deskDraftProgOk(${bad})`), false, bad);
    assert.equal(run(`deskDraftCkOk({ id: null, name: 'Hebdo', rows: [{ key: 'weight', group: 'body', on: true, item: {} }], base: {}, targets: [{ type: 'student', id: ${J(LEA)} }] })`), true);
    assert.equal(run(`deskDraftCkOk({ id: null, name: 'Hebdo', rows: [], base: {}, targets: [{ type: 'admin', id: 'x' }] })`), false);
  });
}
