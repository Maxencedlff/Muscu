// Sauvegarde des fichiers du Storage (scripts/sauvegarde-fichiers.mjs, docs/SAUVEGARDES.md) contre un FAUX Storage
// local (node:http sur 127.0.0.1, buckets fictifs) : sauvegarde, chiffrement par le vrai gpg avec une fausse phrase,
// restauration dans un autre faux Storage, fichiers identiques octet pour octet. Rien ne sort de la machine.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const FAKE_KEY = 'faux-cle-storage-de-test';   // faux, pour les tests gitleaks:allow
const FAKE_PASS = 'fausse-phrase-sauvegarde-de-test';   // faux, pour les tests gitleaks:allow

// Faux Storage : même forme de réponses que l'API Storage de Supabase pour ce que le script utilise
function fakeStorage() {
  const buckets = new Map();   // id → { config, objects: Map(nom → { data, type }) }
  const uploads = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = (status, obj, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(Buffer.isBuffer(obj) ? obj : JSON.stringify(obj));
    };
    if (req.headers.apikey !== FAKE_KEY || req.headers.authorization !== `Bearer ${FAKE_KEY}`) return send(401, { error: 'auth' });
    const u = new URL(req.url, 'http://x');
    const p = u.pathname.replace(/^\/storage\/v1/, '');
    const parts = p.split('/').slice(1).map(decodeURIComponent);
    if (req.method === 'GET' && p === '/bucket') return send(200, [...buckets.values()].map((b) => b.config));
    if (req.method === 'POST' && p === '/bucket') {
      const b = JSON.parse(body);
      buckets.set(b.id, { config: { ...b, owner: '' }, objects: new Map() });
      return send(200, { name: b.id });
    }
    if (req.method === 'POST' && parts[0] === 'object' && parts[1] === 'list') {
      const b = buckets.get(parts[2]);
      if (!b) return send(400, { statusCode: '404', error: 'Bucket not found' });
      const { prefix = '', limit, offset } = JSON.parse(body);
      const seen = new Map();
      for (const [name, o] of b.objects) {
        if (!name.startsWith(prefix)) continue;
        const rest = name.slice(prefix.length), i = rest.indexOf('/');
        if (i >= 0) seen.set(rest.slice(0, i), { name: rest.slice(0, i), id: null, metadata: null });
        else seen.set(rest, { name: rest, id: `id-${name}`, metadata: { mimetype: o.type, size: o.data.length } });
      }
      return send(200, [...seen.values()].sort((a, c) => a.name.localeCompare(c.name)).slice(offset, offset + limit));
    }
    if (req.method === 'GET' && parts[0] === 'object' && parts[1] === 'authenticated') {
      const o = buckets.get(parts[2])?.objects.get(parts.slice(3).join('/'));
      return o ? send(200, o.data, o.type) : send(400, { statusCode: '404', error: 'not_found' });
    }
    if (req.method === 'POST' && parts[0] === 'object') {
      const b = buckets.get(parts[1]);
      if (!b) return send(400, { statusCode: '404', error: 'Bucket not found' });
      const name = parts.slice(2).join('/');
      if (b.objects.has(name) && req.headers['x-upsert'] !== 'true') return send(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      b.objects.set(name, { data: body, type: req.headers['content-type'] });
      uploads.push(`${parts[1]}/${name}`);
      return send(200, { Key: `${parts[1]}/${name}` });
    }
    send(404, { error: 'route' });
  });
  return {
    buckets, uploads,
    add(id, config = {}) { buckets.set(id, { config: { id, name: id, public: false, file_size_limit: null, allowed_mime_types: null, ...config }, objects: new Map() }); },
    put(id, name, data, type = 'application/octet-stream') { buckets.get(id).objects.set(name, { data: Buffer.from(data), type }); },
    start: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`))),
    stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }),
  };
}

// Un faux projet : trois buckets comme la production, dossiers imbriqués, binaire, blob « chiffré » d'un bilan
function seed(s) {
  s.add('coach-photos', { file_size_limit: 1048576, allowed_mime_types: ['application/octet-stream'] });
  s.add('profile-photos', { file_size_limit: 262144, allowed_mime_types: ['image/jpeg'] });
  s.add('checkin-media', { file_size_limit: 20971520 });
  s.put('coach-photos', '00000000-0000-4000-8000-00000000c0a1/eleve-1/bilan-1.bin', randomBytes(70_000));
  s.put('profile-photos', '00000000-0000-4000-8000-0000000000e1/avatar.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(5000)]), 'image/jpeg');
  s.put('profile-photos', 'nom avec espace & accent é.jpg', 'MARQUEUR-EN-CLAIR-PHOTO', 'image/jpeg');
  s.put('checkin-media', 'a/b/c/vocal.bin', Buffer.alloc(0));
  for (let i = 0; i < 1001; i++) s.put('checkin-media', `beaucoup/f-${String(i).padStart(4, '0')}`, `petit ${i}`);   // plus d'une page de liste
}

function sameContent(a, b, bucketMap = (x) => x) {
  for (const [id, bk] of a.buckets) {
    const other = b.buckets.get(bucketMap(id));
    if (!other) throw new Error(`bucket absent : ${id}`);
    for (const [name, o] of bk.objects) {
      const t = other.objects.get(name);
      if (!t || !t.data.equals(o.data) || t.type !== o.type) throw new Error(`fichier différent : ${id}/${name}`);
    }
    if (other.objects.size !== bk.objects.size) throw new Error(`nombre de fichiers : ${id}`);
  }
}

const run = (cmd, args, { input, env } = {}) => new Promise((resolve) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const out = [], err = [];
  p.stdout.on('data', (c) => out.push(c)); p.stderr.on('data', (c) => err.push(c));
  p.on('close', (code) => resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString() }));
  p.stdin.end(input ?? Buffer.alloc(0));
});

export default function ({ test, assert, ROOT }) {
  const SCRIPT = path.join(ROOT, 'scripts/sauvegarde-fichiers.mjs');
  const lib = () => import(SCRIPT);

  test('sauvegarde des fichiers : tar lu et relu à l\'identique, en-tête abîmé ou archive tronquée refusés', async () => {
    const { tarEntry, TAR_END, readTar } = await lib();
    const a = randomBytes(1500), b = Buffer.from('x');
    const tar = Buffer.concat([...tarEntry('d/a', a, 0), ...tarEntry('d/b', b, 0), ...tarEntry('d/vide', Buffer.alloc(0), 0), TAR_END]);
    const m = readTar(tar);
    assert.ok(m.get('d/a').equals(a) && m.get('d/b').equals(b) && m.get('d/vide').length === 0);
    // Le vrai tar du système relit la même archive
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tar-'));
    try {
      fs.writeFileSync(path.join(dir, 'x.tar'), tar);
      assert.equal(execFileSync('tar', ['-tf', path.join(dir, 'x.tar')]).toString().trim(), 'd/a\nd/b\nd/vide');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    const bad = Buffer.from(tar); bad[10] ^= 1;
    assert.throws(() => readTar(bad), /abîmée/);
    assert.throws(() => readTar(tar.subarray(0, 1024)), /tronquée/);
  });

  test('sauvegarde des fichiers : tous les buckets, dossiers et pages de liste, restaurés octet pour octet ailleurs', async () => {
    const { storageClient, backup, openArchive, restore, readTar } = await lib();
    const src = fakeStorage(), dst = fakeStorage();
    seed(src);
    const [u1, u2] = [await src.start(), await dst.start()];
    try {
      const logs = [];
      const { parts, manifeste } = await backup(storageClient({ url: u1, key: FAKE_KEY }), { log: (s) => logs.push(s) });
      assert.equal(manifeste.objets.length, 1005);
      assert.deepEqual(manifeste.buckets.map((b) => b.id), ['coach-photos', 'profile-photos', 'checkin-media']);
      const tar = Buffer.concat(parts);
      // Aucun chemin du Storage dans les noms du tar, aucun nom de fichier dans le journal
      for (const n of readTar(tar).keys()) assert.match(n, /^sauvegarde-fichiers\/(manifeste\.json|objets\/\d{6})$/);
      assert.ok(!logs.join('\n').match(/00000000|avatar|bilan-1|vocal|espace/), logs.join('\n'));
      const counts = await restore(storageClient({ url: u2, key: FAKE_KEY }), openArchive(tar));
      sameContent(src, dst);
      assert.deepEqual(dst.buckets.get('profile-photos').config.allowed_mime_types, ['image/jpeg'], 'réglages du bucket recréés');
      assert.equal(counts['checkin-media'].sent, 1002);
      // Deuxième passage : rien d'écrasé sans --remplace ; avec, tout est renvoyé
      dst.put('profile-photos', 'nom avec espace & accent é.jpg', 'version plus récente', 'image/jpeg');
      const again = await restore(storageClient({ url: u2, key: FAKE_KEY }), openArchive(tar));
      assert.equal(again['coach-photos'].kept, 1);
      assert.equal(dst.buckets.get('profile-photos').objects.get('nom avec espace & accent é.jpg').data.toString(), 'version plus récente');
      await restore(storageClient({ url: u2, key: FAKE_KEY }), openArchive(tar), { replace: true });
      sameContent(src, dst);
    } finally { await src.stop(); await dst.stop(); }
  });

  test('sauvegarde des fichiers : un seul bucket vers un bucket fictif, archive abîmée refusée avant tout envoi', async () => {
    const { storageClient, backup, openArchive, restore } = await lib();
    const src = fakeStorage(), dst = fakeStorage();
    seed(src);
    const [u1, u2] = [await src.start(), await dst.start()];
    try {
      const tar = Buffer.concat((await backup(storageClient({ url: u1, key: FAKE_KEY }))).parts);
      await restore(storageClient({ url: u2, key: FAKE_KEY }), openArchive(tar), { bucket: 'coach-photos', vers: 'essai-restauration' });
      assert.deepEqual([...dst.buckets.keys()], ['essai-restauration']);
      assert.ok(dst.buckets.get('essai-restauration').objects.get('00000000-0000-4000-8000-00000000c0a1/eleve-1/bilan-1.bin')
        .data.equals(src.buckets.get('coach-photos').objects.get('00000000-0000-4000-8000-00000000c0a1/eleve-1/bilan-1.bin').data));
      // Un octet changé dans un fichier : empreinte fausse, rien n'est envoyé
      const i = tar.indexOf('MARQUEUR-EN-CLAIR-PHOTO');
      const bad = Buffer.from(tar); bad[i] ^= 1;
      assert.throws(() => openArchive(bad), /abîmé/);
      // Taille plafonnée : au-delà, la sauvegarde s'arrête
      await assert.rejects(backup(storageClient({ url: u1, key: FAKE_KEY }), { maxBytes: 50_000 }), /sauvegarde arrêtée/);
    } finally { await src.stop(); await dst.stop(); }
  });

  const hasGpg = (() => { try { execFileSync('gpg', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

  test('sauvegarde des fichiers : chaîne réelle script → gpg → fichier chiffré → gpg -d → restauration (aucun clair)', async () => {
    if (!hasGpg) throw new Error('gpg absent : installer gnupg');
    const src = fakeStorage(), dst = fakeStorage();
    seed(src);
    const [u1, u2] = [await src.start(), await dst.start()];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sauve-fichiers-'));
    const gnupg = fs.mkdtempSync(path.join(os.tmpdir(), 'gnupg-'));
    const env = { GNUPGHOME: gnupg, PASS: FAKE_PASS, SCRIPT, OUT: path.join(dir, 'mdlf-fichiers-essai.tar.gpg') };
    const GPG = 'gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3';
    try {
      const b = await run('bash', ['-c', `set -o pipefail; node "$SCRIPT" sauvegarde | ${GPG} --symmetric --cipher-algo AES256 -o "$OUT" 3<<< "$PASS"`],
        { env: { ...env, SUPABASE_URL: u1, SUPABASE_STORAGE_KEY: FAKE_KEY } });
      assert.equal(b.code, 0, b.stderr);
      assert.deepEqual(fs.readdirSync(dir), ['mdlf-fichiers-essai.tar.gpg'], 'un seul fichier écrit, chiffré');
      const enc = fs.readFileSync(env.OUT);
      assert.ok(!enc.includes('MARQUEUR-EN-CLAIR-PHOTO') && !enc.includes('manifeste') && !enc.includes('00000000-0000'), 'du clair dans l\'archive');
      assert.ok(!b.stderr.match(/00000000|avatar|bilan-1|espace/) && !b.stderr.includes(FAKE_KEY), b.stderr);
      // Restauration : d'abord verifie (rien d'envoyé), puis restaure
      const v = await run('bash', ['-c', `set -o pipefail; ${GPG} -d "$OUT" 3<<< "$PASS" | node "$SCRIPT" verifie`], { env: { ...env, SUPABASE_URL: u2, SUPABASE_STORAGE_KEY: FAKE_KEY } });
      assert.equal(v.code, 0, v.stderr);
      assert.match(v.stderr, /intacte : 1005 fichier\(s\)/);
      assert.equal(dst.uploads.length, 0);
      const r = await run('bash', ['-c', `set -o pipefail; ${GPG} -d "$OUT" 3<<< "$PASS" | node "$SCRIPT" restaure`], { env: { ...env, SUPABASE_URL: u2, SUPABASE_STORAGE_KEY: FAKE_KEY } });
      assert.equal(r.code, 0, r.stderr);
      sameContent(src, dst);
      // Mauvaise phrase : échec, rien d'envoyé
      dst.buckets.clear(); dst.uploads.length = 0;
      const w = await run('bash', ['-c', `set -o pipefail; ${GPG} -d "$OUT" 3<<< "mauvaise" | node "$SCRIPT" restaure`], { env: { ...env, SUPABASE_URL: u2, SUPABASE_STORAGE_KEY: FAKE_KEY } });
      assert.notEqual(w.code, 0);
      assert.equal(dst.uploads.length, 0);
      // La production n'est jamais une cible par défaut
      const p = await run('bash', ['-c', `set -o pipefail; ${GPG} -d "$OUT" 3<<< "$PASS" | node "$SCRIPT" restaure`],
        { env: { ...env, SUPABASE_URL: 'https://yopptmdjtnezmccdvaxf.supabase.co', SUPABASE_STORAGE_KEY: FAKE_KEY } });
      assert.equal(p.code, 1);
      assert.match(p.stderr, /--production/);
    } finally {
      await src.stop(); await dst.stop();
      fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(gnupg, { recursive: true, force: true });
    }
  });

  test('sauvegarde des fichiers : le script n\'écrit aucun fichier, mauvaise clé → échec net', async () => {
    const src = fs.readFileSync(SCRIPT, 'utf8');
    assert.ok(!/node:fs|writeFile|createWriteStream|appendFile/.test(src), 'le script ne doit rien écrire sur le disque');
    const { storageClient, backup } = await lib();
    const s = fakeStorage(); seed(s);
    const u = await s.start();
    try {
      await assert.rejects(backup(storageClient({ url: u, key: 'fausse-cle-refusee' })), /HTTP 401/);
      assert.throws(() => storageClient({ url: 'pas une adresse', key: FAKE_KEY }), /SUPABASE_URL/);
      assert.throws(() => storageClient({ url: u, key: '' }), /SUPABASE_STORAGE_KEY/);
    } finally { await s.stop(); }
  });

  test('sauvegarde des fichiers : workflow de nuit chiffré, gardé 30 jours, jamais de clair dans un fichier', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/sauvegarde-fichiers.yml'), 'utf8');
    assert.match(wf, /cron: '\d+ \d+ \* \* \*'/);
    assert.match(wf, /retention-days: 30/);
    assert.match(wf, /node scripts\/sauvegarde-fichiers\.mjs sauvegarde \| gpg [^\n]*--symmetric --cipher-algo AES256/);
    assert.match(wf, /SAUVEGARDE_CLE: \$\{\{ secrets\.SAUVEGARDE_CLE \}\}/);
    assert.match(wf, /SUPABASE_STORAGE_KEY: \$\{\{ secrets\.SUPABASE_STORAGE_KEY \}\}/);
    assert.ok(!/tar -x|> *[^ ]*\.tar\b/.test(wf), 'archive en clair écrite par le workflow');
  });
}
