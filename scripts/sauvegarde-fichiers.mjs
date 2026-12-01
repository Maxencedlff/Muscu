#!/usr/bin/env node
// Sauvegarde et restauration des FICHIERS du Storage Supabase (docs/SAUVEGARDES.md, « Fichiers du Storage »).
// Supabase ne sauvegarde jamais les fichiers, sur aucun plan : seulement leurs métadonnées (storage.objects).
//
//   node scripts/sauvegarde-fichiers.mjs sauvegarde | gpg … --symmetric -o mdlf-fichiers-….tar.gpg
//   gpg … -d mdlf-fichiers-….tar.gpg | node scripts/sauvegarde-fichiers.mjs verifie
//   gpg … -d mdlf-fichiers-….tar.gpg | node scripts/sauvegarde-fichiers.mjs restaure [--bucket ID] [--vers ID] [--remplace] [--production]
//
// Variables : SUPABASE_URL (https://<ref>.supabase.co) et SUPABASE_STORAGE_KEY (clé serveur : sb_secret_… ou
// service_role), jamais affichées. RIEN N'EST JAMAIS ÉCRIT EN CLAIR : l'archive (tar) sort sur la sortie standard,
// faite pour un tube vers gpg, et la restauration la lit sur l'entrée standard, depuis gpg -d. Les fichiers ne passent
// que par la mémoire (le plan gratuit plafonne à 1 Go ; au-delà de MAX_OCTETS, arrêt). Le journal (sortie d'erreur)
// ne donne que des nombres par bucket, jamais un nom de fichier (les chemins portent des identifiants de comptes).
// Les fichiers des bilans, déjà chiffrés de bout en bout par l'app, sont copiés tels quels, octet pour octet.
//
// Archive : tar ustar de noms fixes (aucun chemin venu du Storage dans le tar) :
//   sauvegarde-fichiers/manifeste.json  buckets (réglages), et pour chaque fichier : bucket, nom, type, taille, sha256
//   sauvegarde-fichiers/objets/000001…  le contenu, dans l'ordre du manifeste
// La restauration relit tout, vérifie chaque taille et chaque empreinte AVANT le premier envoi, puis recrée les
// buckets absents et envoie les fichiers (sans écraser ceux qui existent, sauf --remplace).
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const PROD_REF = 'yopptmdjtnezmccdvaxf';
export const MAX_OCTETS = 1_500_000_000;
const LIST_PAGE = 1000;
const DIR = 'sauvegarde-fichiers';

// ── Tar ustar minimal (fichiers ordinaires seulement) ──────────────────────
function octal(n, len) { return n.toString(8).padStart(len - 1, '0') + '\0'; }

export function tarHeader(name, size, mtime = 0) {
  if (Buffer.byteLength(name) > 100) throw new Error('nom trop long pour le tar');
  const h = Buffer.alloc(512);
  h.write(name, 0, 'utf8');
  h.write(octal(0o600, 8), 100); h.write(octal(0, 8), 108); h.write(octal(0, 8), 116);
  h.write(octal(size, 12), 124); h.write(octal(Math.floor(mtime / 1000), 12), 136);
  h.fill(' ', 148, 156); h.write('0', 156); h.write('ustar\u000000', 257);
  let sum = 0; for (const b of h) sum += b;
  h.write(octal(sum, 7) + ' ', 148);
  return h;
}

export function tarEntry(name, data, mtime) {
  const pad = (512 - (data.length % 512)) % 512;
  return [tarHeader(name, data.length, mtime), data, Buffer.alloc(pad)];
}

export const TAR_END = Buffer.alloc(1024);

// Lit un tar complet (Buffer) → Map nom → contenu. Refuse un en-tête abîmé ou un type autre que fichier.
export function readTar(buf) {
  const out = new Map();
  let off = 0;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) return out;
    let sum = 0; for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (parseInt(h.subarray(148, 156).toString().replace(/\0.*$/s, '').trim(), 8) !== sum) throw new Error('archive abîmée (en-tête)');
    const type = String.fromCharCode(h[156] || 48);
    const name = h.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(h.subarray(124, 136).toString().replace(/\0.*$/s, '').trim() || '0', 8);
    if (type !== '0' || !Number.isSafeInteger(size)) throw new Error('archive abîmée (type)');
    off += 512;
    if (off + size > buf.length) throw new Error('archive tronquée');
    out.set(name, buf.subarray(off, off + size));
    off += size + ((512 - (size % 512)) % 512);
  }
  throw new Error('archive tronquée (fin absente)');
}

// ── API Storage ─────────────────────────────────────────────────────────────
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

export function storageClient({ url, key, fetchImpl = fetch }) {
  if (!/^https?:\/\/[^/]+$/.test(url || '')) throw new Error('SUPABASE_URL illisible (https://<ref>.supabase.co attendu)');
  if (!key) throw new Error('SUPABASE_STORAGE_KEY absente');
  const base = `${url}/storage/v1`;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  async function call(method, path, { body, type, extra = {}, tries = 3 } = {}) {
    for (let i = 1; ; i++) {
      try {
        const res = await fetchImpl(base + path, {
          method, body, headers: { ...headers, ...(type ? { 'Content-Type': type } : {}), ...extra }, signal: AbortSignal.timeout(60_000),
        });
        if (res.status >= 500 && i < tries) { await res.arrayBuffer(); continue; }
        return res;
      } catch (e) {
        if (i >= tries) throw new Error(`Storage injoignable (${e.name})`);
      }
    }
  }
  const fail = async (what, res) => { const t = (await res.text()).slice(0, 120).replace(/[^\x20-\x7e]/g, '?'); return new Error(`${what} : HTTP ${res.status} ${t}`); };
  return {
    async buckets() {
      const res = await call('GET', '/bucket');
      if (!res.ok) throw await fail('liste des buckets', res);
      return (await res.json()).map((b) => ({ id: b.id, name: b.name, public: !!b.public, file_size_limit: b.file_size_limit ?? null, allowed_mime_types: b.allowed_mime_types ?? null }));
    },
    async createBucket(b) {
      const res = await call('POST', '/bucket', { type: 'application/json', body: JSON.stringify(b) });
      if (!res.ok) throw await fail('création du bucket', res);
      await res.arrayBuffer();
    },
    // Tous les fichiers d'un bucket, dossiers parcourus (un élément sans id est un dossier)
    async list(bucket) {
      const found = [];
      const walk = async (prefix) => {
        for (let offset = 0; ; offset += LIST_PAGE) {
          const res = await call('POST', `/object/list/${encodeURIComponent(bucket)}`, {
            type: 'application/json', body: JSON.stringify({ prefix, limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
          });
          if (!res.ok) throw await fail('liste des fichiers', res);
          const items = await res.json();
          for (const it of items) {
            const name = prefix ? `${prefix}${it.name}` : it.name;
            if (it.id == null) await walk(`${name}/`);
            else found.push({ name, type: it.metadata?.mimetype || 'application/octet-stream' });
          }
          if (items.length < LIST_PAGE) return;
        }
      };
      await walk('');
      return found;
    },
    async download(bucket, name) {
      const res = await call('GET', `/object/authenticated/${encodeURIComponent(bucket)}/${enc(name)}`);
      if (!res.ok) throw await fail('téléchargement', res);
      return Buffer.from(await res.arrayBuffer());
    },
    // true : envoyé ; false : déjà là (sans --remplace)
    async upload(bucket, name, data, type, replace) {
      const res = await call('POST', `/object/${encodeURIComponent(bucket)}/${enc(name)}`, {
        body: data, type, extra: { 'x-upsert': replace ? 'true' : 'false', 'cache-control': 'no-store' },
      });
      if (res.ok) { await res.arrayBuffer(); return true; }
      const t = await res.text();
      if (!replace && (res.status === 409 || /Duplicate|already exists/i.test(t))) return false;
      throw new Error(`envoi : HTTP ${res.status} ${t.slice(0, 120).replace(/[^\x20-\x7e]/g, '?')}`);
    },
  };
}

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const mo = (n) => `${(n / 1_000_000).toFixed(1).replace('.', ',')} Mo`;

// ── Sauvegarde : rend les morceaux du tar (Buffers), à écrire dans l'ordre ──
export async function backup(client, { log = () => {}, maxBytes = MAX_OCTETS, now = new Date() } = {}) {
  const buckets = await client.buckets();
  const objets = [];
  const contents = [];
  let total = 0;
  for (const b of buckets) {
    let n = 0, size = 0;
    for (const o of await client.list(b.id)) {
      const data = await client.download(b.id, o.name);
      total += data.length;
      if (total > maxBytes) throw new Error(`plus de ${mo(maxBytes)} de fichiers : sauvegarde arrêtée (voir docs/SAUVEGARDES.md)`);
      objets.push({ bucket: b.id, nom: o.name, type: o.type, taille: data.length, sha256: sha256(data) });
      contents.push(data);
      n++; size += data.length;
    }
    log(`${b.id} : ${n} fichier(s), ${mo(size)}`);
  }
  const manifeste = { format: 1, date: now.toISOString(), buckets, objets, total_octets: total };
  const t = now.getTime();
  const parts = [...tarEntry(`${DIR}/manifeste.json`, Buffer.from(JSON.stringify(manifeste, null, 1)), t)];
  contents.forEach((data, i) => parts.push(...tarEntry(`${DIR}/objets/${String(i + 1).padStart(6, '0')}`, data, t)));
  parts.push(TAR_END);
  log(`total : ${objets.length} fichier(s), ${mo(total)}, ${buckets.length} bucket(s)`);
  return { parts, manifeste };
}

// ── Lecture et contrôle complet d'une archive (rien n'est envoyé) ──
const SAFE_NAME = (n) => typeof n === 'string' && n.length > 0 && n.length <= 1024 && !n.startsWith('/')
  && !n.split('/').some((s) => s === '' || s === '.' || s === '..') && ![...n].some((c) => c.charCodeAt(0) < 32);
const SAFE_BUCKET = (b) => typeof b === 'string' && /^[a-z0-9][a-z0-9._-]{0,62}$/.test(b);

export function openArchive(tarBuf) {
  const files = readTar(tarBuf);
  const raw = files.get(`${DIR}/manifeste.json`);
  if (!raw) throw new Error('manifeste absent : ce n\'est pas une sauvegarde des fichiers');
  const m = JSON.parse(raw.toString('utf8'));
  if (m.format !== 1 || !Array.isArray(m.buckets) || !Array.isArray(m.objets)) throw new Error('manifeste illisible');
  for (const b of m.buckets) if (!SAFE_BUCKET(b.id)) throw new Error('nom de bucket refusé');
  const data = m.objets.map((o, i) => {
    if (!SAFE_BUCKET(o.bucket) || !SAFE_NAME(o.nom)) throw new Error(`fichier ${i + 1} : nom refusé`);
    const d = files.get(`${DIR}/objets/${String(i + 1).padStart(6, '0')}`);
    if (!d || d.length !== o.taille || sha256(d) !== o.sha256) throw new Error(`fichier ${i + 1} : contenu absent ou abîmé, rien n'est restauré`);
    return d;
  });
  return { manifeste: m, data };
}

// ── Restauration ──
export async function restore(client, archive, { bucket = null, vers = null, replace = false, log = () => {} } = {}) {
  const { manifeste: m, data } = archive;
  if (vers && !SAFE_BUCKET(vers)) throw new Error('--vers : nom de bucket refusé');
  if (vers && !bucket) throw new Error('--vers demande --bucket');
  const wanted = m.buckets.filter((b) => !bucket || b.id === bucket);
  if (bucket && !wanted.length) throw new Error('bucket absent de la sauvegarde');
  const existing = new Set((await client.buckets()).map((b) => b.id));
  const target = (id) => (vers && id === bucket ? vers : id);
  for (const b of wanted) {
    const id = target(b.id);
    if (!existing.has(id)) {
      await client.createBucket({ ...b, id, name: id });
      log(`${id} : bucket recréé (${b.public ? 'public' : 'privé'})`);
    }
  }
  const counts = {};
  for (let i = 0; i < m.objets.length; i++) {
    const o = m.objets[i];
    if (bucket && o.bucket !== bucket) continue;
    const id = target(o.bucket);
    const c = (counts[id] ??= { sent: 0, kept: 0 });
    if (await client.upload(id, o.nom, data[i], o.type, replace)) c.sent++; else c.kept++;
  }
  for (const [id, c] of Object.entries(counts)) log(`${id} : ${c.sent} fichier(s) envoyé(s), ${c.kept} déjà là (gardé(s))`);
  return counts;
}

// ── Ligne de commande ──
async function readStdin() {
  const chunks = [];
  let n = 0;
  for await (const c of process.stdin) { n += c.length; if (n > MAX_OCTETS * 1.1) throw new Error('archive trop grosse'); chunks.push(c); }
  return Buffer.concat(chunks);
}

async function writeStdout(parts) {
  for (const p of parts) if (!process.stdout.write(p)) await new Promise((r) => process.stdout.once('drain', r));
  await new Promise((r) => process.stdout.end(r));
}

async function main(argv) {
  const [mode, ...rest] = argv;
  const flag = (k) => rest.includes(k);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  const log = (s) => process.stderr.write(`sauvegarde-fichiers : ${s}\n`);
  const client = () => storageClient({ url: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''), key: process.env.SUPABASE_STORAGE_KEY || '' });
  if (mode === 'sauvegarde') {
    if (process.stdout.isTTY) throw new Error('la sortie doit aller dans gpg (… | gpg --symmetric …), jamais à l\'écran ni dans un fichier en clair');
    const { parts } = await backup(client(), { log });
    await writeStdout(parts);
  } else if (mode === 'verifie' || mode === 'restaure') {
    if (process.stdin.isTTY) throw new Error('l\'archive arrive par l\'entrée standard (gpg -d … | node …)');
    const archive = openArchive(await readStdin());
    const m = archive.manifeste;
    log(`archive du ${m.date} intacte : ${m.objets.length} fichier(s), ${mo(m.total_octets)}, buckets ${m.buckets.map((b) => b.id).join(', ') || 'aucun'}`);
    if (mode === 'verifie') return;
    const url = process.env.SUPABASE_URL || '';
    if (url.includes(PROD_REF) && !flag('--production')) throw new Error('cible = la production : ajouter --production pour confirmer');
    await restore(client(), archive, { bucket: opt('--bucket'), vers: opt('--vers'), replace: flag('--remplace'), log });
  } else {
    throw new Error('usage : sauvegarde | verifie | restaure [--bucket ID] [--vers ID] [--remplace] [--production]');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`sauvegarde-fichiers : ÉCHEC ${e.message}\n`); process.exit(1); });
}
