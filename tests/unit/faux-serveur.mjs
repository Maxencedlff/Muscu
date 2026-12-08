// ═══════════════════════════════════════════════════════════
//  Faux serveur Supabase en mémoire pour les tests de synchro à plusieurs appareils (deux-appareils.mjs,
//  version-avant.mjs). Il imite ce que syncNow (js/data/account.js) attend de PostgREST et des migrations
//  (supabase/migrations/20261025000000_comptes.sql) :
//  - sessions (user_id, id, data, deleted_at, updated_at) et profiles (user_id, doc, updated_at), une ligne par compte ;
//  - updated_at posé par le serveur (déclencheur touch_updated_at) : heure du serveur, la même pour toute la requête
//    (now() d'une transaction), jamais celle de l'appareil ;
//  - RLS : chaque appareil ne lit et n'écrit que les lignes du compte connecté ;
//  - jsonb : clés des objets réordonnées (les plus courtes d'abord, puis par octets) à chaque écriture ;
//  - mise à jour conditionnelle du profil (.eq('updated_at', …)) et création refusée en 23505 si la ligne existe.
//  Pannes : appareil hors ligne (TypeError comme fetch), ou « réponse perdue » (le serveur a écrit, l'appareil
//  reçoit une erreur réseau) pour vérifier que tout est rejouable sans doublon.
// ═══════════════════════════════════════════════════════════

// Ordre des clés de jsonb : longueur puis octets (UTF-8)
function jsonbKeyOrder(a, b) {
  const x = Buffer.from(a, 'utf8'), y = Buffer.from(b, 'utf8');
  return x.length - y.length || Buffer.compare(x, y);
}
export function jsonb(v) {
  if (Array.isArray(v)) return v.map(jsonb);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort(jsonbKeyOrder)) if (v[k] !== undefined) out[k] = jsonb(v[k]);
    return out;
  }
  return v;
}

// Date de Postgres ou ISO de l'appareil → microsecondes (comparaison de timestamptz)
function micros(s) {
  const m = /^(.{19})(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/.exec(s);
  if (!m) throw new Error(`date illisible pour Postgres : ${s}`);
  const frac = (m[2] || '').padEnd(6, '0').slice(0, 6);
  return Date.parse(`${m[1]}${m[3]}`) * 1000 + Number(frac);
}

export class FakeServer {
  constructor(start = Date.UTC(2026, 11, 1, 8)) {
    this.now = start;          // heure du serveur (ms), avancée par le test
    this.us = 0;               // dernière date donnée, en microsecondes : toujours croissante d'une requête à l'autre
    this.sessions = new Map(); // `${user}/${id}` → { user_id, id, data (JSON), deleted_at, updated_at }
    this.profiles = new Map(); // user → { doc (JSON), updated_at }
    this.paywall = new Set();  // comptes au verrou de l'abonnement : INSERT d'une séance refusé (P0001 paywall_locked)
    this.writes = [];          // journal des écritures : [table, op, compte, id ou null, appareil]
  }
  // Date d'une requête : heure du serveur, microsecondes croissantes (format de Postgres)
  stamp() {
    this.us = Math.max(this.us + 1, this.now * 1000);
    const ms = Math.floor(this.us / 1000), d = new Date(ms).toISOString();   // 2026-12-01T08:00:00.000Z
    return `${d.slice(0, 19)}.${String(this.us % 1_000_000).padStart(6, '0')}+00:00`;
  }
  rowsOf(user) { return [...this.sessions.values()].filter(r => r.user_id === user); }
  liveSessions(user) {
    return Object.fromEntries(this.rowsOf(user).filter(r => !r.deleted_at).map(r => [r.id, JSON.parse(r.data)]));
  }
  profile(user) { const p = this.profiles.get(user); return p ? JSON.parse(p.doc) : null; }

  // Client Supabase vu par un appareil. dev : { name : nom de l'appareil (journal des écritures), user: () => id du compte connecté ou null, offline: () => bool,
  // lose: table => bool (réponse perdue après écriture), parse: JSON.parse du realm de l'appareil }
  client(dev) {
    const srv = this;
    const fail = () => Promise.reject(new TypeError('Failed to fetch'));
    return {
      from(table) {
        const q = { table, op: 'select', eq: {}, gt: null, or: null, single: false };
        const exec = () => {
          if (dev.offline()) return fail();
          const user = dev.user();
          if (!user) return Promise.resolve({ data: null, error: { message: 'JWT expired', code: 'PGRST301' } });
          const out = srv.exec(q, user, dev.name || '?');
          if (q.op !== 'select' && dev.lose(q.table)) return fail();   // écrit, mais l'appareil ne le sait pas
          // Réponse copiée dans le realm de l'appareil (objets de sa page, comme ceux d'un vrai fetch)
          return Promise.resolve(dev.parse(JSON.stringify(out)));
        };
        const chain = new Proxy({}, { get: (_, m) => {
          if (m === 'then') return (ok, ko) => exec().then(ok, ko);
          return (...a) => {
            if (['insert', 'upsert', 'update'].includes(m)) { q.op = m; q.patch = a[0]; }
            else if (m === 'eq') q.eq[a[0]] = a[1];
            else if (m === 'gt') q.gt = a[1];
            else if (m === 'or') q.or = a[0];
            else if (m === 'single' || m === 'maybeSingle') q.single = m;
            return chain;
          };
        } });
        return chain;
      },
    };
  }

  exec(q, user, by) {
    const now = this.stamp();
    if (q.table === 'sessions') {
      if (q.op === 'select') {
        let list = this.rowsOf(user).sort((a, b) => a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        if (q.gt) { const t = micros(q.gt); list = list.filter(r => micros(r.updated_at) > t); }
        if (q.or) {
          const m = /^updated_at\.gt\."([^"]*)",and\(updated_at\.eq\."([^"]*)",id\.gt\."([^"]*)"\)$/.exec(q.or);
          if (!m) return { data: null, error: { code: 'PGRST100', message: 'failed to parse logic tree' } };
          list = list.filter(r => r.updated_at > m[1] || (r.updated_at === m[2] && r.id > m[3]));
        }
        return { data: list.slice(0, 1000).map(r => ({ id: r.id, data: JSON.parse(r.data), deleted_at: r.deleted_at, updated_at: r.updated_at })), error: null };
      }
      if (q.op === 'upsert') {
        // Déclencheur sessions_paywall : une ligne nouvelle (tombstone comprise) fait échouer toute la requête
        if (this.paywall.has(user) && q.patch.some(row => !this.sessions.has(`${user}/${row.id}`))) return { data: null, error: { code: 'P0001', message: 'paywall_locked' } };
        for (const row of q.patch) {
          if (row.user_id !== user) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
          this.sessions.set(`${user}/${row.id}`, { user_id: user, id: row.id, data: JSON.stringify(jsonb(row.data)), deleted_at: row.deleted_at || null, updated_at: now });
          this.writes.push(['sessions', row.deleted_at ? 'delete' : 'upsert', user, row.id, by]);
        }
        return { data: null, error: null };
      }
    }
    if (q.table === 'profiles') {
      const cur = this.profiles.get(user);
      if (process.env.DBG_PROF) { const has = x => x ? JSON.stringify(x).includes(process.env.DBG_PROF) : '?'; console.log(`  profil ${by} ${q.op} eq=${q.eq.updated_at || ''} serveur=${cur?.updated_at} a=${has(cur?.doc)} envoi=${q.patch ? has(q.patch.doc) : ''}`); }
      if (q.op === 'select') return { data: cur ? { doc: JSON.parse(cur.doc), updated_at: cur.updated_at } : null, error: null };
      if (q.op === 'insert') {
        if (q.patch.user_id !== user) return { data: null, error: { code: '42501', message: 'row-level security' } };
        if (cur) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "profiles_pkey"' } };
        this.profiles.set(user, { doc: JSON.stringify(jsonb(q.patch.doc)), updated_at: now });
        this.writes.push(['profiles', 'insert', user, null, by]);
        return { data: { updated_at: now }, error: null };
      }
      if (q.op === 'update') {
        if (q.eq.user_id !== user || !cur || (q.eq.updated_at && q.eq.updated_at !== cur.updated_at)) return { data: [], error: null };
        this.profiles.set(user, { doc: JSON.stringify(jsonb(q.patch.doc)), updated_at: now });
        this.writes.push(['profiles', 'update', user, null, by]);
        return { data: [{ updated_at: now }], error: null };
      }
    }
    // Profil public (pseudo), lu à la connexion : aucun ici
    if (q.table === 'user_profiles') return { data: null, error: null };
    return { data: null, error: { message: `table ${q.table} absente du faux serveur` } };
  }
}
