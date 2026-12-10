// ═══════════════════════════════════════════════════════════
//  Tests par propriétés, sans dépendance (scripts bugs, docs/SCRIPTS_BUGS.md : « propriété »)
//
//  Des cas tirés au hasard avec une graine : un échec donne la graine et le cas, rejoués à l'identique avec
//  PROP_SEED=<graine> (et UNIT_ONLY=<nom du test>). PROP_RUNS=<n> multiplie le nombre de cas (CI de nuit).
//  Pas de fast-check : ces tests n'ont besoin ni de réduction automatique des cas (on garde les suites courtes),
//  ni de fc.scheduler ; un générateur à graine de 30 lignes suffit et n'ajoute rien à la chaîne d'approvisionnement.
// ═══════════════════════════════════════════════════════════

// Générateur pseudo-aléatoire mulberry32 : rapide, reproductible, assez bon pour tirer des cas de test
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),   // entier dans [min, max]
    real: (min, max) => min + next() * (max - min),
    bool: (p = 0.5) => next() < p,
    pick: list => list[Math.floor(next() * list.length)],
    // Choix pondéré : [[poids, valeur], …]
    weighted: pairs => {
      const total = pairs.reduce((s, [w]) => s + w, 0);
      let x = next() * total;
      for (const [w, v] of pairs) { if ((x -= w) < 0) return v; }
      return pairs.at(-1)[1];
    },
    shuffle: list => { const out = list.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; },
    seed: () => Math.floor(next() * 2 ** 31),
  };
  return r;
}

// Nombre de cas : PROP_RUNS le multiplie (1 par défaut ; la CI de nuit peut monter à 10)
export function runs(n) {
  const k = Number(process.env.PROP_RUNS) || 1;
  return Math.max(1, Math.round(n * k));
}

// Graine de départ : PROP_SEED pour rejouer, sinon tirée (affichée en cas d'échec)
function startSeed() {
  const s = Number(process.env.PROP_SEED);
  return Number.isFinite(s) && process.env.PROP_SEED !== '' ? s >>> 0 : Math.floor(Math.random() * 2 ** 31);
}

// Lance prop(r, i) sur n cas ; chaque cas a sa propre graine. En cas d'échec : graine du cas et message, pour rejouer
// ce seul cas (PROP_SEED=<graine> rejoue le premier cas avec elle). prop peut être async.
// n est le nombre de cas de BASE : forAll le multiplie déjà par PROP_RUNS. Ne jamais passer runs(n) (multiplié deux
// fois : 400 fois plus de cas au lieu de 20 la nuit, job « proprietes » annulé à 60 min, nuit du 09/12).
export async function forAll(n, prop) {
  const fixed = process.env.PROP_SEED != null && process.env.PROP_SEED !== '';
  const top = rng(startSeed());
  const total = fixed ? 1 : runs(n);
  for (let i = 0; i < total; i++) {
    const seed = fixed ? startSeed() : top.seed();
    try {
      await prop(rng(seed), i);
    } catch (e) {
      e.message = `cas ${i + 1}/${total}, rejouer avec PROP_SEED=${seed}\n${e.message}`;
      throw e;
    }
  }
}
