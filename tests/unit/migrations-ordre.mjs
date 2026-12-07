// Numéros des migrations, retours arrière et ORDRE.md (scripts bugs SB-294).
//
// Pourquoi : trois fois (25/11, 01/12, 06/12) une fusion a laissé deux migrations au même numéro, ou un numéro
// changé alors que tests et documents citaient l'ancien. Sans navigateur ni base, on exige ici :
//   1. un nom AAAAMMJJhhmmss_nom.sql, et des numéros uniques (Supabase les applique dans l'ordre des numéros) ;
//   2. depuis le payant (20261029000000), un retour arrière supabase/rollback/<migration>_down.sql par migration,
//      et sa ligne dans supabase/rollback/ORDRE.md ; aucun retour arrière orphelin ;
//   3. ORDRE.md numéroté sans trou, du plus récent au plus ancien (inversions seulement si documentées) ;
//   4. chaque fichier de migration cité dans tests/, .github/, docs/, tools/, scripts/ existe encore ;
//   5. contre origin/main (si présent) : pas de numéro pris par une autre migration, et une migration nouvelle
//      de la branche porte un numéro plus grand que toutes celles de main (sinon elle passerait « avant » en prod).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Migrations d'avant la règle « un retour arrière par fichier » (défaites par les scripts rollback_*_check.sh).
// Liste figée : elle ne doit jamais grandir.
const SANS_DOWN = [
  '20261025000000_comptes', '20261026000000_profils', '20261026010000_pseudos_renforces', '20261026020000_journal_identites',
  '20261026030000_avatars', '20261026040000_avatars2', '20261026050000_social', '20261027000000_supersets',
  '20261027100000_coach', '20261027110000_coach_removed', '20261028000000_payant',
];
// Lignes d'ORDRE.md dont l'ordre n'est pas celui des numéros : indépendantes, la note de la ligne le dit.
const ORDRE_LIBRE = [
  ['20261206020000_bilan_modele_version', '20261206051500_bilan_reponse_envoyee'],
  ['20261120010000_seance_publique_par_bras', '20261120020000_nom_affiche_coach'],
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/^(node_modules|\.git|shots|dist)$/.test(e.name)) walk(p, out); }
    else if (/\.(md|sql|sh|py|mjs|js|ts|ya?ml|json)$/.test(e.name)) out.push(p);
  }
  return out;
}

export default function ({ test, assert, ROOT }) {
  const MIG = path.join(ROOT, 'supabase/migrations');
  const RB = path.join(ROOT, 'supabase/rollback');
  const migrations = fs.readdirSync(MIG).filter(f => f.endsWith('.sql')).sort().map(f => f.slice(0, -4));
  const downs = fs.readdirSync(RB).filter(f => f.endsWith('_down.sql')).map(f => f.slice(0, -9));
  const ordre = fs.readFileSync(path.join(RB, 'ORDRE.md'), 'utf8');
  // Rang « 0a », « −17a » : ligne insérée juste au-dessus du rang 0 ou −17 (sans renuméroter le tableau)
  const rows = [...ordre.matchAll(/^\| (−?\d+)([a-z]?) \| `(\d{14}_[a-z0-9_]+)_down\.sql`/gm)]
    .map(m => ({ rank: Number(m[1].replace('−', '-')), inserted: !!m[2], name: m[3] }));

  test('migrations : noms AAAAMMJJhhmmss_nom.sql et numéros uniques', () => {
    const bad = migrations.filter(m => !/^\d{14}_[a-z0-9_]+$/.test(m));
    assert.deepEqual(bad, [], 'nom de migration hors convention');
    const seen = {};
    const dup = [];
    for (const m of migrations) { const n = m.slice(0, 14); if (seen[n]) dup.push(`${seen[n]} / ${m}`); seen[n] = m; }
    assert.deepEqual(dup, [], 'deux migrations au même numéro');
  });

  test('migrations : un retour arrière et une ligne d\'ORDRE.md par migration depuis le 29/10, aucun orphelin', () => {
    const errs = [];
    for (const m of migrations) {
      if (SANS_DOWN.includes(m)) continue;
      if (m < '20261029000000') errs.push(`${m} : antérieure au 29/10 et absente de SANS_DOWN`);
      if (!downs.includes(m)) errs.push(`${m} : pas de supabase/rollback/${m}_down.sql`);
      if (!rows.some(r => r.name === m)) errs.push(`${m} : pas de ligne dans supabase/rollback/ORDRE.md`);
    }
    for (const d of downs) if (!migrations.includes(d)) errs.push(`${d}_down.sql : aucune migration de ce nom`);
    for (const r of rows) if (!downs.includes(r.name)) errs.push(`ORDRE.md cite ${r.name}_down.sql, absent`);
    for (const m of SANS_DOWN) if (!migrations.includes(m)) errs.push(`SANS_DOWN : ${m} n'existe plus, retirer de la liste`);
    assert.deepEqual(errs, []);
  });

  test('migrations : ORDRE.md numéroté sans trou ni doublon, du plus récent au plus ancien', () => {
    const errs = [];
    const numbered = rows.filter(r => !r.inserted);
    numbered.forEach((r, i) => { if (i && r.rank !== numbered[i - 1].rank + 1) errs.push(`rang ${r.rank} après ${numbered[i - 1].rank}`); });
    rows.forEach((r, i) => { if (r.inserted && rows[i + 1]?.rank !== r.rank) errs.push(`rang ${r.rank}a : doit précéder la ligne ${r.rank}`); });
    const names = rows.map(r => r.name);
    if (new Set(names).size !== names.length) errs.push('une migration a deux lignes de rang');
    const libre = (a, b) => ORDRE_LIBRE.some(p => p.includes(a) && p.includes(b));
    rows.forEach((r, i) => { if (i && r.name > rows[i - 1].name && !libre(r.name, rows[i - 1].name)) errs.push(`${r.name} rangée après ${rows[i - 1].name}, plus récente`); });
    assert.deepEqual(errs, []);
  });

  test('migrations : chaque fichier de migration cité dans les tests, la CI et les documents existe (numéro changé)', () => {
    const errs = [];
    for (const dir of ['tests', '.github', 'docs', 'tools', 'scripts', 'supabase/rollback']) {
      for (const f of walk(path.join(ROOT, dir))) {
        const src = fs.readFileSync(f, 'utf8');
        for (const m of src.matchAll(/\b(\d{14}_[a-z0-9_]+?)(_down)?\.sql\b/g)) {
          const ok = m[2] ? downs.includes(m[1]) : migrations.includes(m[1]);
          if (!ok) errs.push(`${path.relative(ROOT, f)} cite ${m[0]}, absent`);
        }
      }
    }
    assert.deepEqual([...new Set(errs)], []);
  });

  test('migrations : aucune collision avec origin/main, les nouvelles passent après celles de main', () => {
    let main;
    try {
      main = execFileSync('git', ['ls-tree', '--name-only', 'origin/main', 'supabase/migrations/'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split('\n').filter(f => f.endsWith('.sql')).map(f => path.basename(f, '.sql'));
    } catch { return; } // clone sans origin/main (copie de travail réduite) : rien à comparer
    if (!main.length) return;
    const errs = [];
    const last = main.slice().sort().at(-1);
    for (const m of migrations) {
      if (main.includes(m)) continue;
      const same = main.find(x => x.slice(0, 14) === m.slice(0, 14));
      if (same) errs.push(`${m} : numéro déjà pris sur main par ${same}`);
      else if (m < last) errs.push(`${m} : nouvelle migration plus ancienne que ${last} (main) ; la renuméroter après`);
    }
    assert.deepEqual(errs, []);
  });
}
