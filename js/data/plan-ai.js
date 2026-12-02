// ═══════════════════════════════════════════════════════════
//  Import d'un programme : renfort de l'IA (docs/IMPORT_IA.md), logique pure sans écran ni réseau.
//  Le moteur gratuit (js/data/plan-parser.js) lit toujours d'abord, sur le téléphone. Claude ne vient qu'en renfort,
//  par la fonction serveur plan-import-ai :
//   - planAiAdvice(brouillon) : faut-il le proposer (le moteur hésite), et quoi envoyer : seulement les lignes
//     douteuses avec leur contexte (mode lines), ou tout le texte quand presque rien n'est sûr (mode plan) ;
//   - planAiLinesBody / planAiPlanBody : le corps de la demande, rien d'autre que du texte du plan : les pseudos et
//     noms connus (élève, compte, nom d'affiche : planAiNames) masqués par planAiRedact, les lignes qui parlent de
//     santé (poids, mensurations, douleur, blessure, maladie, règles : planAiHealth) jamais envoyées, et seules les
//     lignes non reprises qui portent un nombre ET un mot d'exercice de la bibliothèque (planAiExerciseWord) ;
//   - planAiSentLines : les lignes envoyées, telles qu'elles partent, pour la feuille d'accord ;
//   - planAiApplyLines / planAiAdopt : le résultat remis dans le brouillon, même forme, même écran « Vérifier » ; tout
//     élément lu sur une photo est au plus « à vérifier » ; planAiChanged : les lignes vraiment changées (mode plan) ;
//   - planAiPhotoBatch / planAiPhotosDraft / planAiMergePages : plusieurs photos envoyées une par une (une demande, donc
//     une lecture du jour, chacune), arrêt au premier refus (quota, délai, Annuler) en gardant ce qui est lu, remises en
//     un seul brouillon dans l'ordre des pages ; une page que l'IA n'a pas lue garde la lecture du moteur ;
//   - planAiLearnable : ce qu'une correction de l'IA validée par le coach apprend au moteur (dictionnaire appris), pour
//     qu'il sache la refaire seul la fois suivante.
// ═══════════════════════════════════════════════════════════
'use strict';

const PAI_TARGETS_MAX = 40, PAI_LINE_MAX = 300, PAI_CTX_MAX = 200, PAI_SESSION_MAX = 40;
const PAI_PLAN_CHARS = 20000, PAI_PLAN_LINES = 600;
// Le moteur hésite : au moins une ligne pas comprise, ou deux douteuses, ou une ligne sur cinq
const PAI_PROPOSE_RATIO = 0.2;
// Au-delà de la moitié des lignes douteuses (ou trop de lignes pour le mode lines), tout le texte part : le
// découpage même du moteur est alors suspect
const PAI_PLAN_RATIO = 0.5;

const paiItems = draft => (draft?.sessions || []).flatMap(s => s.items.filter(it => !it.removed));

// Santé : une ligne qui parle du corps de la personne (poids, taille, mensurations, IMC, tension, douleur, blessure,
// maladie, traitement, grossesse, règles) ne part jamais, même comme contexte. « Poids du corps » (pompes au poids du
// corps), « sous tension », « weighted » et « medicine ball » restent des mots de salle. Large exprès : une ligne écartée à tort reste lue par le moteur
const PAI_HEALTH = new RegExp([
  '\\bpoids\\b(?!\\s+(?:du|de)\\s+corps)', '\\bpes(?:e|ee|er|ais|ait)\\b', '\\btailles?\\b', '\\btours?\\s+(?:de|du|d)\\b',
  '\\bmensurations?\\b', '\\bimc\\b', '\\bbmi\\b', '\\bmasse\\s+grasse\\b', '\\bbody\\s*fat\\b', '\\b(?:hyper|hypo)?tension\\s+(?:arterielle|\\d)',
  '\\b(?:hyper|hypo)tension\\b', '\\bdouleurs?\\b', '\\bdouloureu', '\\bmal\\s+(?:au|aux|a\\s+la|a\\s+l|de|du)\\b', '\\bbless',
  '\\bentorse', '\\btendin', '\\bfractur', '\\blombalg', '\\bsciati', '\\bhernie', '\\bcontractur', '\\boper(?:e|ee|ation)\\b',
  '\\bchirurg', '\\bmalad', '\\bdiabet', '\\basthm', '\\bcardiaque', '\\bcholesterol', '\\bmedicament', '\\bmedication', '\\btraitement',
  '\\benceinte\\b', '\\bgrossesse', '\\bregles\\b', '\\bmenstru', '\\bcycle\\s+(?:menstruel|feminin)', '\\bkine', '\\bmedecin',
  '\\bdocteur\\b', '\\bsante\\b', '\\binjur', '\\bpain\\b', '\\bweight\\b', '\\bweigh(?:s|ing)\\b', '\\bheight\\b', '\\bwaist\\b', '\\bpregnan',
].join('|'));
const paiPlain = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function planAiHealth(text) { return PAI_HEALTH.test(paiPlain(text)); }

// Mot d'exercice : un mot de la bibliothèque (noms et alias, js/data/plan-match.js), ou à une faute près pour un mot
// d'au moins 4 lettres (lecture d'une photo) ; ni le matériel seul (« barre ») ni des mots de liaison des alias
const PAI_NOT_EXERCISE = new Set(['entre', 'bra', 'poid', 'corp', 'corps', 'main', 'prise', 'avec', 'sans', 'pour', 'par', 'tour', 'droit',
  'droite', 'gauche', 'haut', 'bas', 'jour', 'serie', 'repo', 'min', 'semaine']);
function planAiExerciseWord(text) {
  const idx = planMatchIndex();
  return planWords(planMatchKey(text)).some(w => {
    if (w.length < 3 || /\d/.test(w) || PAI_NOT_EXERCISE.has(w) || PARSE_EQUIP_WORDS.has(w)) return false;
    if (idx.byWord.has(w)) return true;
    return w.length >= 4 && planNearWords(idx, w).some(c => !PAI_NOT_EXERCISE.has(c) && !PARSE_EQUIP_WORDS.has(c) && planWordSim(w, c) >= 0.85);
  });
}
// Ligne non reprise qui peut être un exercice manqué par le moteur (« Burpees x 20 ») : un nombre, un mot d'exercice,
// rien sur la santé. Les autres (titres, conseils, « Poids 82 kg », « Douleur épaule ») ne partent pas
const paiMaybeExercise = t => {
  const s = String(t || '').trim();
  return s.length >= 3 && s.length <= 160 && /[a-zà-ÿ]{3}/i.test(s) && /\d/.test(s) && !planAiHealth(s) && planAiExerciseWord(s);
};

// { propose, mode: 'lines' | 'plan' | null, targets: [{ item } | { note }], doubtful, total }
function planAiAdvice(draft, { text = '' } = {}) {
  const items = paiItems(draft);
  // Une ligne d'exercice qui parle de santé (« Squat 5x5, douleur au genou ») reste au moteur : jamais envoyée
  const doubtful = items.filter(it => it.level !== 'sure' && !planAiHealth(it.src));
  const unknown = doubtful.filter(it => it.level === 'unknown').length;
  const notes = (draft?.lines || []).filter(l => l.role === 'note' && paiMaybeExercise(l.text));
  const total = items.length;
  // Lignes douteuses : exercices à vérifier ou pas compris, et lignes non reprises qui ressemblent à un exercice
  const weak = doubtful.length + notes.length, seen = total + notes.length;
  const propose = (!total && !!String(text).trim()) || unknown >= 1 || weak >= 2 || (seen > 0 && weak / seen >= PAI_PROPOSE_RATIO);
  const targets = [...doubtful.map(item => ({ item })), ...notes.map(note => ({ note }))];
  let mode = null;
  if (!total || weak / Math.max(1, seen) > PAI_PLAN_RATIO || targets.length > PAI_TARGETS_MAX) mode = 'plan';
  else if (targets.length) mode = 'lines';
  return { propose, mode, targets: mode === 'lines' ? targets : [], doubtful: weak, total };
}

// Noms à masquer : pseudos et noms connus de l'app (élève, compte, nom d'affiche du coach), entiers et mot à mot pour un
// nom en plusieurs mots (« Julie Martin » : aussi « Julie » et « Martin » seuls), sans « Compte masqué » (« Hidden Account » en anglais)
const PAI_NAME_SKIP = new Set(['compte masqué', 'hidden account', 'coach', 'team', 'fit', 'sport', 'training', 'mdlf']);
function planAiNames(list = []) {
  const out = new Set();
  for (const n of Array.isArray(list) ? list : []) {
    const v = String(n ?? '').replace(/\s+/g, ' ').trim();
    if (v.length < 2 || PAI_NAME_SKIP.has(v.toLowerCase())) continue;
    out.add(v);
    for (const w of v.split(/[\s_.-]+/)) if (w.length >= 3 && !PAI_NAME_SKIP.has(w.toLowerCase())) out.add(w);
  }
  // Le plus long d'abord : « Julie Martin » masqué d'un bloc avant « Julie »
  return [...out].sort((a, b) => b.length - a.length);
}

// Nom de l'élève, pseudo ou nom connu dans le texte : masqué avant tout envoi (docs/IMPORT_IA.md)
function planAiRedact(text, names = []) {
  let s = String(text ?? '');
  for (const n of names) {
    const v = String(n || '').trim();
    if (v.length < 2) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])@?${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');
    s = s.replace(re, '…');
  }
  return s;
}

// Contexte d'une ligne du brouillon : séance, ligne non vide d'avant et d'après (dans draft.lines)
function paiContext(draft, rec, item = null) {
  const lines = draft.lines || [];
  let i = lines.indexOf(rec);
  if (i < 0 && item) i = lines.findIndex(l => l.item === item);
  const near = step => { for (let k = i + step; k >= 0 && k < lines.length; k += step) if (lines[k].text.trim()) return lines[k].text; return ''; };
  let session = '';
  if (item) session = (draft.sessions || []).find(s => s.items.includes(item))?.label || '';
  else for (let k = i - 1; k >= 0 && !session; k--) { const it = lines[k].item; if (it) session = (draft.sessions || []).find(s => s.items.includes(it))?.label || ''; }
  return { prev: i >= 0 ? near(-1) : '', next: i >= 0 ? near(1) : '', session };
}
const paiClip = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

// Texte qui part : noms masqués ; vide s'il parle de santé (une ligne voisine ou un titre de séance aussi). Une ligne
// voisine ne part que si elle porte un mot d'exercice (un nom coupé sur deux lignes) : jamais une note ou un conseil
const paiSafe = (s, names, n) => (planAiHealth(s) ? '' : paiClip(planAiRedact(s, names), n));
const paiNear = (s, names) => (planAiExerciseWord(s) ? paiSafe(s, names, PAI_CTX_MAX) : '');
function planAiLinesBody(draft, targets, { names = [] } = {}) {
  return {
    mode: 'lines',
    targets: targets.filter(t => !planAiHealth(t.note ? t.note.text : t.item.src)).slice(0, PAI_TARGETS_MAX).map(t => {
      const rec = t.note || (draft.lines || []).find(l => l.item === t.item) || null;
      const c = paiContext(draft, rec, t.item || null);
      const text = t.note ? t.note.text : t.item.src;
      return { text: paiSafe(text, names, PAI_LINE_MAX) || '?', prev: paiNear(c.prev, names), next: paiNear(c.next, names),
        session: paiSafe(c.session, names, PAI_SESSION_MAX) };
    }),
  };
}
// Mode plan : les lignes telles que le moteur les a découpées (une dictée recoupée), 20 000 caractères au plus ; une
// ligne qui parle de santé part vide (les numéros de ligne restent ceux du texte)
function planAiPlanBody(text, { names = [] } = {}) {
  const out = [];
  let n = 0;
  for (const l of planSourceLines(planAiRedact(text, names))) {
    if (out.length >= PAI_PLAN_LINES) break;
    const t = planAiHealth(l) ? '' : [...l].slice(0, 2000).join('');
    if (n + [...t].length > PAI_PLAN_CHARS) break;
    n += [...t].length;
    out.push(t);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return { mode: 'plan', lines: out.length ? out : [''] };
}

// Lignes telles qu'elles partent (feuille d'accord, « Voir les lignes envoyées ») : le texte de chaque ligne, ses
// voisines et sa séance en mode lines ; les lignes non vides en mode plan
function planAiSentLines(body) {
  if (body?.mode === 'lines') return [...new Set((body.targets || []).flatMap(t => [t.session, t.prev, t.text, t.next]).filter(x => x && x !== '?'))];
  if (body?.mode === 'plan') return (body.lines || []).filter(l => l.trim());
  return [];
}

// Niveau final d'un élément : la grille du moteur (planGrade : nom, matériel, séries, reps), plus ce que le serveur a
// signalé (nombre refusé, nom incertain, ligne illisible, lu sur une photo : au plus « à vérifier »)
function paiRegrade(it, serverWhy = []) {
  planGrade(it);
  const why = [...new Set([...(it.why || []), ...serverWhy.filter(w => ['nombre', 'nom', 'illisible', 'photo'].includes(w))])];
  if (!it.name) why.includes('exercice') || why.unshift('exercice');
  it.why = why;
  it.level = !it.name ? 'unknown' : why.length ? 'check' : 'sure';
}
// Nom lu (la ligne sans sa prescription), pour le dictionnaire appris et « Garder comme nouvel exercice »
function paiRawOf(src) {
  const pieces = planSplitLine(src);
  return pieces.length === 1 ? planReadLine(pieces[0].text).name.slice(0, 80) : '';
}

// Mode lines : chaque résultat { i, name, presc, confidence, level, why } remis sur sa cible. Une ligne non reprise
// lue comme un exercice de la bibliothèque devient un élément, après l'exercice qui la précède. Rend le nombre de lignes changées
function planAiApplyLines(draft, targets, results) {
  let changed = 0, seq = 0;
  for (const r of Array.isArray(results) ? results : []) {
    const t = targets[r?.i];
    if (!t || r.confidence === 'unreadable') continue;
    const presc = r.presc && typeof r.presc === 'object' ? r.presc : {};
    if (t.item) {
      const it = t.item, before = JSON.stringify([it.name, it.presc]);
      if (r.name) { it.name = r.name; it.score = 1; it.how = 'ai'; }
      else if (r.confidence === 'sure') { if (it.name) it.guess = it.guess || it.name; it.name = null; it.how = 'ai'; }
      it.presc = { ...it.presc, ...presc };
      paiRegrade(it, r.why || []);
      it.ai = true;
      if (JSON.stringify([it.name, it.presc]) !== before) changed++;
      continue;
    }
    if (!r.name || r.level === 'unknown' || !planHasWork(presc)) continue;
    const rec = t.note, lines = draft.lines || [];
    const at = lines.indexOf(rec);
    let prevItem = null;
    for (let k = at - 1; k >= 0 && !prevItem; k--) if (lines[k].item) prevItem = lines[k].item;
    const sess = (prevItem && draft.sessions.find(s => s.items.includes(prevItem))) || draft.sessions[0];
    if (!sess) continue;
    const raw = paiRawOf(rec.text) || rec.text.trim().slice(0, 80);
    const it = { id: `ai${++seq}`, src: rec.text, raw, name: r.name, score: 1, how: 'ai', guess: null, presc: { ...presc }, marks: {}, ai: true };
    paiRegrade(it, r.why || []);
    sess.items.splice(prevItem ? sess.items.indexOf(prevItem) + 1 : sess.items.length, 0, it);
    rec.role = 'exercise'; rec.item = it;
    draft.notes = (draft.notes || []).filter(n => n !== rec.text.trim());
    changed++;
  }
  planAiStats(draft);
  return changed;
}
// Mode plan et image : brouillon du serveur, complété comme planParse le ferait (nom lu, supposition du moteur pour
// un exercice hors bibliothèque, niveaux de l'écran)
// image : brouillon lu sur une photo. Le modèle a lui-même écrit la ligne qui sert au contrôle des nombres
// (line_text) : rien n'y est sûr, chaque élément est au plus « à vérifier » (audit M3)
function planAiAdopt(aiDraft, learned = null, { image = false } = {}) {
  const d = aiDraft && typeof aiDraft === 'object' ? aiDraft : null;
  if (!d || !Array.isArray(d.sessions)) return null;
  for (const s of d.sessions) {
    s.label = String(s.label || '').slice(0, PAI_SESSION_MAX) || t('planimp.session');
    s.items = (Array.isArray(s.items) ? s.items : []).filter(it => it && typeof it.src === 'string');
    for (const it of s.items) {
      it.name = typeof it.name === 'string' && catalogueEntry(it.name) ? catalogueEntry(it.name).name : null;
      it.raw = paiRawOf(it.src) || String(it.raw || it.src).trim().slice(0, 80);
      it.presc = it.presc && typeof it.presc === 'object' ? it.presc : {};
      it.marks = {};
      if (!it.name) { const m = planMatchExercise(it.raw, learned); if (m.name && m.score >= PARSE_MATCH_MIN) it.guess = m.name; }
      it.ai = true;
      paiRegrade(it, [...(Array.isArray(it.why) ? it.why : []), ...(image ? ['photo'] : [])]);
    }
  }
  d.sessions = d.sessions.filter(s => s.items.length);
  d.lines = Array.isArray(d.lines) ? d.lines : [];
  d.notes = Array.isArray(d.notes) ? d.notes : [];
  d.cut = { text: false, items: !!d.cut?.items, sessions: !!d.cut?.sessions };
  planAiStats(d);
  return d;
}
// Mode plan : lignes vraiment changées par l'IA (exercice ou prescription différents du moteur pour une même ligne
// source, ou exercice nouveau) ; pour une photo, tout est relu : le compte n'a pas de sens (null)
function planAiChanged(before, after, { image = false } = {}) {
  if (image) return null;
  const key = s => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const old = new Map(paiItems(before).map(it => [key(it.src), JSON.stringify([it.name, it.presc])]));
  return paiItems(after).filter(it => old.get(key(it.src)) !== JSON.stringify([it.name, it.presc])).length;
}
function planAiStats(d) {
  const items = paiItems(d);
  d.stats = { items: items.length, sure: items.filter(x => x.level === 'sure').length, check: items.filter(x => x.level === 'check').length,
    unknown: items.filter(x => x.level === 'unknown').length, sessions: (d.sessions || []).filter(s => s.items.length).length };
}

// À l'enregistrement : chaque exercice choisi par l'IA (et laissé tel quel par le coach) entre dans le dictionnaire
// appris, sous les mots lus. Rien pour une ligne à plusieurs exercices, un nom de plus de 5 mots, ou un nom inventé
// { raw: nom } prêt pour planLearnAlias
function planAiLearnable(draft) {
  const out = {};
  for (const it of paiItems(draft)) {
    if (it.how !== 'ai' || !it.name || !catalogueEntry(it.name)) continue;
    const raw = paiRawOf(it.src);
    if (!raw || raw.split(/\s+/).length > 5 || /\d{3,}/.test(raw)) continue;
    out[raw] = it.name;
  }
  return out;
}

// Brouillons de plusieurs pages (photos lues une par une, ou lecture du moteur pour une page que l'IA n'a pas lue) → un
// seul brouillon, dans l'ordre des pages. Identifiants et supersets préfixés par la page (jamais deux fois le même) ;
// une page sans titre de séance en tête (« Séance » par défaut, ou rien) continue la dernière séance de la page d'avant
// (une feuille de 2 pages coupée au milieu d'une séance) ; titre : le premier lu ; coupures : celles d'une page au moins.
// null si aucune page n'a de brouillon
const paiUntitled = label => { const l = String(label ?? '').trim(); return !l || /^s[ée]ance$/i.test(l); };
function planAiMergePages(parts) {
  const list = (Array.isArray(parts) ? parts : []).filter(d => d && Array.isArray(d.sessions));
  if (!list.length) return null;
  const out = { title: list.find(d => d.title)?.title || null, sessions: [], lines: [], notes: [], cut: { text: false, items: false, sessions: false } };
  list.forEach((d, p) => {
    const tag = `p${p + 1}-`;
    d.sessions.forEach((s, k) => {
      const items = (s.items || []).map(it => ({ ...it, id: tag + it.id, ...(it.ss ? { ss: tag + it.ss } : {}) }));
      const last = out.sessions[out.sessions.length - 1];
      if (p > 0 && k === 0 && last && paiUntitled(s.label)) last.items.push(...items);
      else out.sessions.push({ ...s, items });
    });
    out.lines.push(...(Array.isArray(d.lines) ? d.lines : []));
    out.notes.push(...(Array.isArray(d.notes) ? d.notes : []));
    for (const c of ['text', 'items', 'sessions']) out.cut[c] = out.cut[c] || !!d.cut?.[c];
  });
  out.sessions = out.sessions.filter(s => s.items.length);
  planAiStats(out);
  return out;
}

// Lot de photos : send(photo, i) → { ok, data } ou { ok: false, kind } pour chaque photo qui a une copie, dans l'ordre ;
// arrêt au premier refus (le reste ne part pas). onRead(n) après chaque photo lue (progression « photo 2 sur 4 »).
// → { drafts (brouillon de l'IA par page, null si elle ne l'a pas lue), read, total, stop (kind du refus ou null), items,
// limit? (quota du jour redit par le serveur) }
async function planAiPhotoBatch(photos, send, { learned = null, onRead } = {}) {
  const list = Array.isArray(photos) ? photos : [];
  const drafts = list.map(() => null);
  const total = list.filter(p => p?.image).length;
  let read = 0, items = 0, stop = null, limit;
  for (let i = 0; i < list.length; i++) {
    if (!list[i]?.image) continue;
    const r = await send(list[i], i);
    if (!r?.ok) { stop = r?.kind || 'failed'; limit = Number.isInteger(r?.limit) ? r.limit : undefined; break; }
    const d = planAiAdopt(r.data?.draft, learned, { image: true });
    if (d?.sessions.length) { drafts[i] = d; items += d.stats.items; }
    read++;
    onRead?.(read);
  }
  return { drafts, read, total, stop: read < total ? stop || 'failed' : null, items, ...(limit ? { limit } : {}) };
}
// Brouillon final d'un lot : la lecture de l'IA pour chaque page lue, celle du moteur (texte de la page) pour les autres
function planAiPhotosDraft(photos, drafts, learned = null) {
  return planAiMergePages((photos || []).map((p, i) => drafts?.[i] || planParse(String(p?.text || ''), { learned })));
}

