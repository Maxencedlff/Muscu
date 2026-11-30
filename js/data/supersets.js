// ═══════════════════════════════════════════════════════════
//  Supersets : exercices enchaînés sans repos, faits tour par tour
// ═══════════════════════════════════════════════════════════
//
// Un groupe = des exercices CONSÉCUTIFS qui portent le même identifiant `ss` (programme, séance en
// cours et historique). Deux exercices font un superset, trois un tri-set, quatre ou cinq un circuit.
// Un `ss` isolé (exercice déplacé ou retiré) ne forme pas de groupe : ssNormalize l'efface.
// Affichage : tour t = la série t de chaque exercice du groupe. Enchaînement : après un exercice, on
// passe au suivant du groupe qui a encore une série à faire ; après le dernier, repos (celui du dernier
// exercice du groupe). On le décide par l'ordre du groupe, pas par le numéro de série : un exercice
// sauté (machine prise) ou remplacé en cours de route ne décale rien.
'use strict';

const SS_MAX    = 5;
const SS_ID_RE  = /^[a-z0-9]{1,12}$/;

const ssId = ex => (typeof ex?.ss === 'string' && SS_ID_RE.test(ex.ss) ? ex.ss : null);

// Blocs de la liste : [[0], [1, 2], [3]] — un groupe de plusieurs indices, ou un exercice seul
function ssBlocks(xs) {
  const blocks = [];
  xs.forEach((ex, i) => {
    const prev = blocks.at(-1);
    if (prev && ssId(ex) && ssId(ex) === ssId(xs[prev.at(-1)])) prev.push(i); else blocks.push([i]);
  });
  return blocks;
}

// Indices du groupe de l'exercice i, ou null s'il est seul
function ssGroupOf(xs, i) {
  const b = ssBlocks(xs).find(bl => bl.includes(i));
  return b && b.length > 1 ? b : null;
}

// Lettre de chaque groupe dans l'ordre de la liste (A, B…) et place dans le groupe : { 2: 'A1', 3: 'A2' }
function ssTags(xs) {
  const tags = {};
  let n = 0;
  ssBlocks(xs).forEach(b => {
    if (b.length < 2) return;
    const letter = String.fromCharCode(65 + (n++ % 26));
    b.forEach((ei, k) => { tags[ei] = `${letter}${k + 1}`; });
  });
  return tags;
}

// « Superset », « Tri-set », « Circuit »
function ssKind(n) { return n >= 4 ? 'Circuit' : n === 3 ? 'Tri-set' : 'Superset'; }

// Tour de chaque série d'un membre (0 = 1er tour). Par défaut la série i est au tour i ; une série ajoutée par « + Tour »
// porte son tour (`ssRound`, 1 = 1er tour) : un exercice qui avait une série de moins y saute le tour qui lui manquait
// au lieu de remonter d'un cran (retour de Maxence du 30/11 : sa série ajoutée passait seule après le superset).
const SS_ROUND_MAX = 99;
const ssRoundOf = s => (Number.isInteger(s?.ssRound) && s.ssRound >= 1 && s.ssRound <= SS_ROUND_MAX ? s.ssRound - 1 : -1);
function ssPositions(ex) {
  let p = -1;
  return ex.sets.map(s => (p = Math.max(p + 1, ssRoundOf(s))));
}

// Tours d'un groupe : [[{ei, si}, …], …] ; un exercice qui a moins de séries manque aux tours où il n'a rien
function ssRounds(xs, members) {
  const pos = new Map(members.map(ei => [ei, ssPositions(xs[ei])]));
  const n = Math.max(0, ...members.map(ei => (pos.get(ei).at(-1) ?? -1) + 1));
  return Array.from({ length: n }, (_, t) => members.flatMap(ei => {
    const si = pos.get(ei).indexOf(t);
    return si >= 0 ? [{ ei, si }] : [];
  })).filter(r => r.length);
}
// Nombre de tours du groupe (le prochain « + Tour » sera le suivant)
function ssRoundCount(xs, members) {
  return Math.max(0, ...members.map(ei => (ssPositions(xs[ei]).at(-1) ?? -1) + 1));
}

const ssTodo = (xs, ei) => { const si = xs[ei].sets.findIndex(s => !s.done); return si >= 0 ? { ei, si } : null; };
const ssDone = (xs, ei) => xs[ei].sets.filter(s => s.done).length;
// Tours sautés avant la prochaine série de ei (0 sans « + Tour » sur un exercice qui avait une série de moins)
const ssGapBefore = (xs, c) => ssPositions(xs[c.ei])[c.si] - c.si;

// Exercice qui suit ei dans le groupe et a encore une série à faire dans ce tour (null : fin du tour, repos).
// si : la série de ei qui vient d'être faite (par défaut sa dernière validée). Un exercice qui n'a rien à ce tour et
// dont la prochaine série est à un tour plus loin attend son tour (sinon, comme avant : il enchaîne, même en retard).
function ssChainAfter(xs, members, ei, si = null) {
  const done = Number.isInteger(si) && si >= 0 ? si : xs[ei].sets.findLastIndex(s => s.done);
  const r = done >= 0 ? ssPositions(xs[ei])[done] : -1;
  for (const k of members.slice(members.indexOf(ei) + 1)) {
    const c = ssTodo(xs, k);
    if (!c) continue;
    const pos = ssPositions(xs[k]);
    if (pos[c.si] <= r || pos.includes(r)) return c;
  }
  return null;
}

// La série si de ei est-elle seule à son tour (aucun autre exercice du groupe n'a de série à ce tour) ?
function ssAloneInRound(xs, members, ei, si) {
  const r = ssPositions(xs[ei])[si];
  return r !== undefined && members.every(k => k === ei || !ssPositions(xs[k]).includes(r));
}

// Prochaine série à faire du groupe (null si tout est fait). Après l'exercice last : le suivant du
// groupe, sinon on repart au début (nouveau tour). Sans last : le moins avancé, le premier à égalité.
// Un exercice dont la prochaine série est un tour plus loin (tour sauté, ssRound) passe après ceux du tour d'avant.
function ssNextSet(xs, members, last = null) {
  const todos = members.map(k => ssTodo(xs, k)).filter(Boolean);
  const at = c => ssPositions(xs[c.ei])[c.si];
  const waits = c => ssGapBefore(xs, c) > 0 && todos.some(o => at(o) < at(c));
  if (members.includes(last)) {
    const c = ssChainAfter(xs, members, last);
    if (c) return c;
    return todos.find(t => !waits(t)) ?? null;
  }
  let best = null;
  todos.forEach(t => {
    const key = ssDone(xs, t.ei) + ssGapBefore(xs, t);
    if (best === null || key < best.key) best = { t, key };
  });
  return best?.t ?? null;
}

// Réunit les exercices de chaque groupe à la place du premier d'entre eux (un exercice glissé au milieu
// d'un superset passe juste après lui). Modifie la liste.
function ssGather(xs) {
  const out = [], seen = new Set();
  xs.forEach(ex => {
    const id = ssId(ex);
    if (!id) { out.push(ex); return; }
    if (seen.has(id)) return;
    seen.add(id);
    out.push(...xs.filter(e => ssId(e) === id));
  });
  xs.splice(0, xs.length, ...out);
  return xs;
}

// Efface les `ss` qui ne forment plus de groupe (exercice seul, déplacé, retiré). Modifie la liste.
function ssNormalize(xs) {
  ssBlocks(xs).forEach(b => { if (b.length < 2) delete xs[b[0]].ss; });
  xs.forEach(ex => { if (ex.ss !== undefined && !ssId(ex)) delete ex.ss; });
  return xs;
}

function ssNewId(xs) {
  const used = new Set(xs.map(ssId).filter(Boolean));
  let id;
  do id = Math.random().toString(36).slice(2, 8); while (!SS_ID_RE.test(id) || used.has(id));
  return id;
}

// Groupe de l'exercice i avec les exercices `others` (indices). Les membres sont réunis à la place
// du premier d'entre eux, dans leur ordre d'avant ; ceux du groupe d'avant non choisis en sortent.
// Renvoie la nouvelle liste (mêmes objets) ; `others` vide = plus de groupe autour de i.
function ssRegroup(xs, i, others) {
  const old    = ssGroupOf(xs, i) || [i];
  const chosen = [...new Set([i, ...others])].filter(k => k >= 0 && k < xs.length).sort((a, b) => a - b).slice(0, SS_MAX);
  const id     = ssId(xs[i]) && old.length > 1 ? ssId(xs[i]) : ssNewId(xs);
  old.forEach(k => { if (!chosen.includes(k)) delete xs[k].ss; });
  if (chosen.length < 2) { delete xs[i].ss; return ssNormalize([...xs]); }
  // Un membre d'un autre groupe le quitte (il ne peut être que dans un seul)
  chosen.forEach(k => { xs[k].ss = id; });
  const members = chosen.map(k => xs[k]);
  const out = [];
  xs.forEach((ex, k) => {
    if (k === chosen[0]) out.push(...members);
    else if (!chosen.includes(k)) out.push(ex);
  });
  // Un exercice décoché au milieu de l'ancien groupe ne le coupe pas : il passe juste après
  return ssNormalize(out);
}

// L'exercice i quitte son groupe et passe juste après lui ; les autres restent ensemble s'ils sont
// encore au moins deux. Renvoie la nouvelle liste (mêmes objets).
function ssLeave(xs, i) {
  const g = ssGroupOf(xs, i);
  if (!g) return xs;
  const ex = xs[i], rest = g.filter(k => k !== i);
  const out = ssRegroup(xs, rest[0], rest.slice(1)).filter(e => e !== ex);
  const after = out.indexOf(xs[g.at(-1) === i ? g.at(-2) : g.at(-1)]);
  out.splice(after + 1, 0, ex);
  return out;
}

// Monter (-1) ou descendre (+1) l'exercice i. Dans un groupe : seulement à l'intérieur du groupe.
// Seul : il passe par-dessus le bloc voisin entier (un groupe n'est jamais coupé).
// Renvoie la nouvelle liste, ou null si le déplacement est impossible.
function ssMove(xs, i, dir) {
  const blocks = ssBlocks(xs);
  const bi = blocks.findIndex(b => b.includes(i));
  const b  = blocks[bi];
  if (b.length > 1) {
    const k = b.indexOf(i) + dir;
    if (k < 0 || k >= b.length) return null;
    const out = [...xs];
    [out[i], out[b[k]]] = [out[b[k]], out[i]];
    return out;
  }
  const nb = blocks[bi + dir];
  if (!nb) return null;
  const order = [...blocks];
  [order[bi], order[bi + dir]] = [order[bi + dir], order[bi]];
  return order.flat().map(k => xs[k]);
}

// Peut-on monter / descendre l'exercice i ? (pour le menu ⋯)
function ssCanMove(xs, i, dir) { return ssMove(xs, i, dir) !== null; }
