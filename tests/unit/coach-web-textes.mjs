// ═══════════════════════════════════════════════════════════
//  Appli web du coach : message à un élève et commentaire de séance tapés pas envoyés, gardés sur l'ordinateur
//  (js/desk/messages.js, « Textes tapés pas envoyés » ; campagne du 07/12 : perdus au rechargement de l'onglet).
//  Gardés par coach et par élève, rendus à la réouverture de la conversation (jamais par-dessus un texte déjà tapé),
//  effacés à l'envoi, à l'annulation et à « Se déconnecter de cet ordinateur », jamais lus par un autre coach, jamais
//  dans un bandeau de brouillon. Contexte vm des scripts de coach-web/index.html (main.js excepté).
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
  run('var deskIdleEnding = false; var deskRoute = () => ({ name: \'messages\', id: null });');   // main.js (pas chargé ici)
  const J = o => JSON.stringify(o);
  const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
  const LEA = '33333333-3333-3333-3333-333333333333', TOM = '44444444-4444-4444-4444-444444444444', SEANCE = '55555555-5555-5555-5555-555555555555';
  const keys = st => [...st.map.keys()].filter(k => k.startsWith('mdlf_coach_web_draft:')).sort();
  // Onglet rechargé : ce qui était en mémoire part, le stockage reste
  const reload = () => run('ms.drafts = {}; ms.note = null; deskTexts.seen.clear(); deskTexts.notes.clear(); drafts.metas = null');
  const fresh = (user = A) => { local.map.clear(); tab.map.clear(); reload(); run(`desk.user = { id: ${J(user)} }`); };

  test('coach web textes : message tapé gardé par coach et par élève, rendu au retour, effacé à l\'envoi', () => {
    fresh();
    run(`ms.drafts[${J(LEA)}] = 'Pense à ta pesée demain matin'; ms.drafts[${J(TOM)}] = '   '`);
    assert.equal(run('deskTextsSave()'), true);
    assert.deepEqual(keys(local), [`mdlf_coach_web_draft:${A}:chat:${LEA}`], 'un texte vide n\'est pas gardé');
    reload();
    run(`deskTextsRestore(${J(LEA)}); deskTextsRestore(${J(TOM)})`);
    assert.equal(run(`ms.drafts[${J(LEA)}]`), 'Pense à ta pesée demain matin');
    assert.equal(run(`ms.drafts[${J(TOM)}]`), undefined);
    // Rendu une seule fois : ce que le coach efface ensuite à la main n'est pas remis
    run(`ms.drafts[${J(LEA)}] = ''; deskTextsRestore(${J(LEA)})`);
    assert.equal(run(`ms.drafts[${J(LEA)}]`), '');
    run('deskTextsSave()');   // comme après chat_send : ms.drafts[id] = '' puis deskTextsSave()
    assert.deepEqual(keys(local), [], 'effacé à l\'envoi');
  });

  test('coach web textes : jamais par-dessus un texte déjà tapé, jamais pour un autre coach, jamais en bandeau', () => {
    fresh();
    run(`ms.drafts[${J(LEA)}] = 'ancien'; deskTextsSave()`);
    reload();
    run(`ms.drafts[${J(LEA)}] = 'nouveau'; deskTextsRestore(${J(LEA)})`);
    assert.equal(run(`ms.drafts[${J(LEA)}]`), 'nouveau');
    reload();
    run(`desk.user = { id: ${J(B)} }; deskTextsRestore(${J(LEA)})`);
    assert.equal(run(`ms.drafts[${J(LEA)}]`), undefined, 'un autre coach ne lit pas le texte');
    run(`desk.user = { id: ${J(A)} }; drafts.metas = null`);
    assert.equal(run(`deskDraftBannerHtml({ sid: ${J(LEA)} })`), '', 'aucun bandeau « brouillon » pour un message');
  });

  test('coach web textes : commentaire de séance gardé puis rendu ouvert ; effacé à l\'annulation', () => {
    fresh();
    run(`ms.note = { sid: ${J(SEANCE)}, student: ${J(LEA)}, text: 'Belle progression sur le squat', orig: '' }; deskTextsSave()`);
    assert.deepEqual(keys(local), [`mdlf_coach_web_draft:${A}:note:${LEA}`]);
    reload();
    run(`deskTextsRestore(${J(LEA)})`);
    assert.equal(J(run('ms.note')), J({ sid: SEANCE, student: LEA, text: 'Belle progression sur le squat', orig: '' }));
    assert.equal(run('deskNoteDirty()'), true, 'repris, il reste à envoyer');
    run('ms.note = null; deskTextsSave()');   // « Annuler » ou commentaire enregistré
    assert.deepEqual(keys(local), []);
    // Commentaire ouvert sans changement : rien de gardé
    run(`ms.note = { sid: ${J(SEANCE)}, student: ${J(LEA)}, text: 'déjà là', orig: 'déjà là' }; deskTextsSave()`);
    assert.deepEqual(keys(local), []);
  });

  test('coach web textes : sans « Rester connecté », dans l\'onglet ; effacés à « Se déconnecter de cet ordinateur »', async () => {
    fresh();
    local.setItem('mdlf_coach_web_keep', '0');
    run(`ms.drafts[${J(LEA)}] = 'Bonne séance'; deskTextsSave()`);
    assert.deepEqual(keys(local), []);
    assert.deepEqual(keys(tab), [`mdlf_coach_web_draft:${A}:chat:${LEA}`]);
    local.removeItem('mdlf_coach_web_keep');
    fresh();
    run(`ms.drafts[${J(LEA)}] = 'Bonne séance'; deskTextsSave()`);
    await run('deskSignOut({ forgetKeep: true })');
    assert.deepEqual(keys(local), [], 'effacé à la déconnexion voulue');
    run(`desk.user = { id: ${J(A)} }`);
    run(`ms.drafts[${J(LEA)}] = 'Bonne séance'; deskTextsSave()`);
    run('deskIdleEnding = true; deskTexts.timer = 0');
    run(`ms.drafts[${J(TOM)}] = 'x'; deskTextsSave()`);
    assert.deepEqual(keys(local), [`mdlf_coach_web_draft:${A}:chat:${LEA}`], 'rien d\'écrit pendant la fermeture pour inactivité');
    run('deskIdleEnding = false');
  });
}
