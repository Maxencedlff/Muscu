// ═══════════════════════════════════════════════════════════
//  Scripts bugs T05 (docs/SCRIPTS_BUGS.md, SB-231, SB-050) : la version publiée avant (N-1) contre celle-ci (N).
//
//  N-1 : le dernier commit publié en mise à jour à chaud (workflow ota.yml réussi) qui n'est pas ce commit ; relu avec
//  `git show <sha>:<fichier>` (scripts de la liste SCRIPTS de SON tests/unit/run.mjs) dans un dossier temporaire.
//  Ordre de recherche : PPL_N1_SHA, l'API GitHub (gh, jeton GH_TOKEN dans la CI), le manifeste public de l'OTA.
//  Introuvable : en local le test le dit et s'arrête ; dans la CI (CI=true), c'est un échec.
//
//  Ce qui doit tenir :
//  - données écrites par N-1, relues par N (mise à jour), puis rendues à N-1 (retour arrière de l'OTA) : aucune séance,
//    aucun exercice, aucun champ perdu ;
//  - un appareil N-1 et un appareil N sur le même compte (opérations et synchros au hasard, deux-appareils.mjs) :
//    convergence, rien d'ajouté de perdu, aucun doublon, aucune écriture en boucle ;
//  - des champs que N-1 ne connaît pas (ajoutés par une version future dans une séance, un exercice, une série, un
//    programme) ne sont jamais effacés par N-1, ni sur le serveur ni sur l'appareil N.
// ═══════════════════════════════════════════════════════════
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { deuxAppareils } from './deux-appareils.mjs';
import { forAll, runs } from './proprietes.mjs';

const REPO = 'Maxencedlff/Muscu';
const MANIFEST = 'https://mdlf-ota.vercel.app/manifest.json';

function git(ROOT, ...args) { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }); }
function isAncestor(ROOT, a, b) { try { git(ROOT, 'merge-base', '--is-ancestor', a, b); return true; } catch { return false; } }

// Dernier commit publié (OTA réussie) autre que HEAD et ancêtre de HEAD ; { sha, from } ou { why }
async function publishedBefore(ROOT) {
  let head;
  try { head = git(ROOT, 'rev-parse', 'HEAD').trim(); } catch { return { why: 'pas de dépôt git' }; }
  const ok = sha => sha && sha !== head && isAncestor(ROOT, sha, head);
  const env = process.env.PPL_N1_SHA;
  if (env) {
    try { const sha = git(ROOT, 'rev-parse', `${env}^{commit}`).trim(); return { sha, from: 'PPL_N1_SHA' }; } catch { return { why: `PPL_N1_SHA=${env} introuvable dans le dépôt` }; }
  }
  try {
    const out = execFileSync('gh', ['api', `repos/${REPO}/actions/workflows/ota.yml/runs?status=success&per_page=20`, '-q', '.workflow_runs[].head_sha'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 });
    const sha = out.split('\n').map(x => x.trim()).find(ok);
    if (sha) return { sha, from: 'API GitHub (ota.yml)' };
  } catch { /* gh absent ou sans jeton : le manifeste public */ }
  try {
    const res = await fetch(MANIFEST, { signal: AbortSignal.timeout(10_000) });
    const short = /-([0-9a-f]{7,40})$/.exec((await res.json()).version || '')?.[1];
    const sha = short && git(ROOT, 'rev-parse', `${short}^{commit}`).trim();
    if (ok(sha)) return { sha, from: 'manifeste de l\'OTA' };
    if (sha === head) return { why: 'le commit testé est celui publié, et l\'API GitHub n\'a pas répondu pour trouver le précédent' };
  } catch { /* hors ligne */ }
  return { why: 'aucune version publiée trouvée (ni PPL_N1_SHA, ni API GitHub, ni manifeste)' };
}

// Scripts de N-1 (liste SCRIPTS de son tests/unit/run.mjs) extraits dans un dossier temporaire ; { root, scripts }
function extractVersion(ROOT, sha) {
  const runSrc = git(ROOT, 'show', `${sha}:tests/unit/run.mjs`);
  const block = /const SCRIPTS = \[([\s\S]*?)\];/.exec(runSrc)?.[1];
  if (!block) throw new Error(`liste SCRIPTS introuvable dans tests/unit/run.mjs de ${sha}`);
  const scripts = [...block.matchAll(/'([^']+\.js)'/g)].map(m => m[1]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ppl-n1-${sha.slice(0, 8)}-`));
  for (const f of scripts) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), git(ROOT, 'show', `${sha}:${f}`));
  }
  return { root, scripts };
}

// Chemins (a.b[2].c) et valeurs de tout ce qu'il y a dans o ; ce qui manque ou diffère dans p
function missingIn(o, p, at = '') {
  if (o && typeof o === 'object') {
    if (!p || typeof p !== 'object') return [at || '(racine)'];
    return Object.keys(o).flatMap(k => missingIn(o[k], p[k], Array.isArray(o) ? `${at}[${k}]` : `${at}.${k}`));
  }
  return o === p || (o == null && p == null) ? [] : [`${at} : ${JSON.stringify(o)} → ${JSON.stringify(p)}`];
}

export default function ({ test, assert, appContext, ROOT }) {
  const { device, scenario, check } = deuxAppareils({ assert, appContext });
  let n1 = null;   // { sha, from, root, scripts } ou { why }
  const prepare = async () => {
    if (n1) return n1;
    const found = await publishedBefore(ROOT);
    n1 = found.sha ? { ...found, ...extractVersion(ROOT, found.sha) } : found;
    if (n1.sha) console.log(`  (T05 : version publiée avant = ${n1.sha.slice(0, 8)}, trouvée par ${n1.from})`);
    return n1;
  };
  // Pas de version d'avant : dit en local, échec dans la CI
  const skip = v => {
    if (v.sha) return false;
    if (process.env.CI) throw new Error(`T05 non lancé dans la CI : ${v.why}`);
    console.log(`  (T05 non lancé : ${v.why})`);
    return true;
  };

  test('scripts bugs T05 : données de la version publiée avant, relues par celle-ci puis rendues à l\'ancienne (aucune perte)', async () => {
    const v = await prepare();
    if (skip(v)) return;
    await forAll(runs(8), async r => {
      const world = { now: Date.UTC(2026, 11, 1, 8) };
      const { FakeServer } = await import('./faux-serveur.mjs');
      const server = new FakeServer(world.now);
      const old = device('N-1', world, server, r, v), cur = device('N', world, server, r);
      // N-1 remplit l'appareil : séances, exercices, programmes, réglages, séance supprimée
      for (let i = 0; i < r.int(3, 12); i++) {
        world.now += r.int(1, 48) * 3600_000;
        const cat = r.pick(['push', 'pull', 'legs']);
        const op = r.pick(['session', 'session', 'ex', 'prog', 'goal', 'del']);
        if (op === 'session') old.kit('addSession', cat, r.int(20, 120));
        else if (op === 'ex') old.kit('addExercise', cat, `Exo ${i}`);
        else if (op === 'prog') old.kit('createProgramme', `Prog ${i}`);
        else if (op === 'goal') old.kit('setGoal', r.int(1, 7));
        else { const h = old.state().history; if (h.length) old.kit('deleteSession', r.pick(h)); }
      }
      const read = (dev, json) => { dev.c.__json = json; return vm.runInContext(`localStorage.setItem(KEY, __json); data = loadData(); save(true); localStorage.getItem(KEY)`, dev.c); };
      const json1 = vm.runInContext('localStorage.getItem(KEY)', old.c);
      // Mise à jour : N relit la donnée de N-1
      const json2 = read(cur, json1);
      const lost = missingIn(JSON.parse(json1), JSON.parse(json2)).filter(p => !/^\.schema /.test(p));
      assert.equal(JSON.stringify(lost.slice(0, 8)), '[]', 'N relit tout ce qu\'a écrit N-1');
      // Retour arrière : N-1 relit la donnée écrite par N, sans rien en perdre
      const json3 = read(old, json2);
      const back = missingIn(JSON.parse(json2), JSON.parse(json3)).filter(p => !/^\.schema /.test(p));
      assert.equal(JSON.stringify(back.slice(0, 8)), '[]', 'N-1 relit tout ce qu\'a écrit N');
    });
  });

  test('scripts bugs T05 : un appareil sur la version publiée avant et un sur celle-ci, même compte (convergence, rien de perdu, pas de boucle)', async () => {
    const v = await prepare();
    if (skip(v)) return;
    // Règles que les deux versions tiennent ; la résurrection, les corrections et les réglages relèvent du code de synchro
    // de chaque version (T03 sur celle-ci). Un programme créé sur chaque appareil : jamais « vierge » (appareil sans séance
    // ni programme, dont la version publiée le 08/12 écrase les changements du programme : T03, bug n°2)
    const rules = ['session-add', 'ex-add', 'prog-add'];
    const before = async devs => { for (const d of Object.values(devs)) { d.kit('createProgramme', `Base ${d.name}`); await d.sync(0); } };
    for (const versions of [{ A: v }, { B: v }]) {
      await forAll(runs(8), async r => check(await scenario(r, { steps: r.int(20, 50), lose: 0, versions, before }), { rules, commonProfile: true }));
    }
  });

  test('scripts bugs T05 : champs inconnus de la version publiée avant jamais effacés par elle (séance, exercice, série, programme) (SB-231)', async () => {
    const v = await prepare();
    if (skip(v)) return;
    await forAll(runs(6), async r => {
      let ids = null;
      // B (cette version) écrit des champs d'une version future ; A (N-1) les reçoit, travaille, resynchronise
      const before = async devs => {
        const B = devs.B;
        const sid = B.kit('addSession', 'push', 60);
        ids = vm.runInContext(`(() => {
          const h = data.history.find(x => x.id === ${JSON.stringify(sid)});
          h._futur = { v: 1 }; h.exercises[0]._futur = 'ex'; h.exercises[0].sets[0]._futur = 's';
          const ex = data.programmes.ppl.exercises.push[0]; ex._futur = 'prog-ex';
          const pid = __kit.createProgramme('Futur'); data.userProgrammes[pid]._futur = 'up';
          save(true);
          return { sid: ${JSON.stringify(sid)}, ex: ex.id, pid };
        })()`, B.c);
        assert.equal(await B.sync(0), true);
      };
      const sc = await scenario(r, { steps: r.int(10, 30), lose: 0, versions: { A: v }, before });
      for (const [who, snap] of [['A (N-1)', sc.devs.A.snapshot()], ['B (N)', sc.devs.B.snapshot()]]) {
        const h = snap.history.find(x => x.id === ids.sid);
        if (!h) continue;   // supprimée pendant le scénario
        assert.deepEqual([h._futur?.v, h.exercises[0]?._futur, h.exercises[0]?.sets?.[0]?._futur], [1, 'ex', 's'], `champs futurs de la séance gardés sur ${who}`);
        const ex = Object.values(snap.doc.programmes.ppl.exercises).flat().find(e => e.id === ids.ex);
        // Exercice aussi changé par l'appareil N-1 sans connaître le champ : sa version entière gagne (règle de la version
        // publiée avant SB-440, corrigée depuis : champ par champ) ; vérifié seulement sinon
        const n1Touched = sc.log.some(e => e.dev === 'A' && ['ex-edit', 'ex-move'].includes(e.kind) && e.id === ids.ex);
        if (ex && !n1Touched) assert.equal(ex._futur, 'prog-ex', `champ futur de l'exercice du programme gardé sur ${who}`);
        assert.equal(snap.doc.userProgrammes?.[ids.pid]?._futur, 'up', `champ futur du programme gardé sur ${who}`);
      }
      const row = sc.server.liveSessions('U1')[ids.sid];
      if (row) assert.equal(row._futur?.v, 1, 'champ futur de la séance gardé sur le serveur');
    });
  });
}
