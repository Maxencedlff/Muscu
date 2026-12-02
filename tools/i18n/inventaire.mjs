// ═══════════════════════════════════════════════════════════
//  Inventaire des textes à traduire (docs/ANGLAIS.md) : compte, fichier par fichier, les textes français que
//  l'app montre. Lecture seule, sans réseau : acorn (déjà installé avec ESLint).
//
//  Un « texte » = un morceau de chaîne ou de gabarit (`…${x}…`) qui, balises HTML retirées, contient des mots
//  français lisibles ; plus les valeurs des attributs lus par VoiceOver (aria-label, title, alt, placeholder).
//  Un texte déjà passé par t('clé') n'est plus une chaîne française : il sort du compte, c'est ce qui mesure
//  l'avancée de la traduction. Heuristique (un relevé, pas une preuve) : identifiants, classes CSS, sélecteurs,
//  adresses et clés de stockage sont écartés ; les commentaires ne comptent jamais.
//
//  node tools/i18n/inventaire.mjs            tableau par dossier et par fichier (JS de l'app, natif iOS, serveur)
//  node tools/i18n/inventaire.mjs --json     même relevé en JSON
//  node tools/i18n/inventaire.mjs --textes js/features/settings.js   les textes trouvés dans un fichier
//  INVENTAIRE_RACINE=/chemin/copie node tools/i18n/inventaire.mjs --json   relevé d'une autre copie (avant / après)
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// INVENTAIRE_RACINE : relevé d'une autre copie du dépôt (ex. git archive d'un commit d'avant, pour mesurer l'avancée)
const ROOT = process.env.INVENTAIRE_RACINE ? path.resolve(process.env.INVENTAIRE_RACINE) : REPO;
const acorn = createRequire(path.join(REPO, 'node_modules', '_i18n.cjs'))('acorn');

// Mot français ou phrase : une lettre accentuée, deux mots, ou un mot qui commence par une majuscule
const LETTRES = /\p{L}{2,}/u;
const ACCENT = /[àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆ]/;
const DEUX_MOTS = /\p{L}{2,}[\s  '’-]+\p{L}+/u;
const MAJUSCULE = /^\p{Lu}\p{Ll}+/u;
// Ce qui n'est pas un texte lu : identifiants, classes (« cell cell--nav »), sélecteurs, adresses, clés
const PAS_UN_TEXTE = [
  /^[a-z0-9_$.:/#?&=%+-]+$/i,                      // un seul jeton technique (« set-theme », « ppl_v2 », « #i-gear »)
  /^https?:|^mailto:|^capacitor:|^data:/,
  /^[\s\d.,:;!?%()×·/+*=<>{}[\]|'"’«»…–—-]*$/,        // ponctuation et chiffres
  /^(?:use strict|GET|POST|PATCH|DELETE|Content-Type|application\/json)$/,
  /\b(?:select|insert|update|from|where)\b.*\b(?:from|into|set|where)\b/i,
  /^(?:[\w-]+\s*:\s*[^;]+;\s*)+$/,                  // style en ligne
  /^\[?data-[\w-]+/, /^[.#][\w-]/,                   // sélecteurs
];
const ATTR_LUS = /\b(?:aria-label|title|alt|placeholder|aria-description|aria-roledescription|data-tip)\s*=\s*"([^"$]*)"/g;

function estTexte(s) {
  const t = s.replace(/&[a-z]+;|&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();
  if (!LETTRES.test(t)) return false;
  if (PAS_UN_TEXTE.some(re => re.test(t))) return false;
  // Liste de classes ou de jetons techniques (« cell cell--nav », « btn btn--primary ») : chaque mot a - ou _
  if (t.split(' ').every(w => /^[a-z0-9]+(?:[-_]{1,2}[a-z0-9]+)+$/.test(w) || /^[a-z0-9]+$/.test(w) && t.includes('--'))) return false;
  return ACCENT.test(t) || DEUX_MOTS.test(t) || MAJUSCULE.test(t);
}

// Morceaux de texte d'une chaîne qui peut porter du HTML : attributs lus, puis texte entre les balises
function morceaux(brut) {
  const sortie = [];
  for (const m of brut.matchAll(ATTR_LUS)) sortie.push(m[1]);
  const sansAttr = brut.replace(/<[^>]*>?/g, '\n').replace(/^[^<]*>/, '\n');
  for (const p of sansAttr.split('\n')) if (p.trim()) sortie.push(p.trim());
  return sortie.filter(estTexte);
}

// Appels dont l'argument n'est jamais un texte montré
const APPELS_TECHNIQUES = new Set(['querySelector', 'querySelectorAll', 'getElementById', 'closest', 'matches', 'getItem', 'setItem',
  'removeItem', 'addEventListener', 'removeEventListener', 'getAttribute', 'setAttribute', 'removeAttribute', 'toggleAttribute', 'add', 'remove',
  'toggle', 'contains', 'registerPlugin', 'createElement', 'rpc', 'from', 'select', 'eq', 'error', 'warn', 'log', 'info', 'debug', 'icon', 'cellIco',
  'require', 'postMessage', 'dispatchEvent', 'CustomEvent', 'Event', 'RegExp', 'importScripts', 't', 'i18nAdd']);

export function textesDuJs(src) {
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, allowReturnOutsideFunction: true, locations: true });
  const sortie = [];
  const voir = (n, parent, cle) => {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'CallExpression') {
      const f = n.callee.type === 'MemberExpression' ? n.callee.property?.name : n.callee.name;
      if (APPELS_TECHNIQUES.has(f) && f !== 'add' && f !== 'remove' ? true : (f === 'add' || f === 'remove') && n.callee.type === 'MemberExpression' && n.callee.object?.property?.name === 'classList') {
        voir(n.callee, n, 'callee');
        // icon('x') et t('clé') : arguments écartés ; les gabarits dans les autres arguments restent lus
        n.arguments.forEach(a => { if (a.type !== 'Literal') voir(a, n, 'arguments'); });
        return;
      }
    }
    if (n.type === 'Property' && !n.computed && cle !== 'value') { voir(n.value, n, 'value'); return; }
    if (n.type === 'Literal' && typeof n.value === 'string') {
      if (parent?.type === 'Property' && parent.key === n) return;
      if (parent?.type === 'MemberExpression' && parent.property === n) return;
      if (parent?.type === 'BinaryExpression' && /^[!=]==?$/.test(parent.operator)) return;   // x === 'repos' : valeur comparée
      if (parent?.type === 'SwitchCase') return;
      for (const t of morceaux(n.value)) sortie.push({ ligne: n.loc.start.line, texte: t });
      return;
    }
    if (n.type === 'TemplateLiteral') {
      if (parent?.type === 'TaggedTemplateExpression') return;
      for (const q of n.quasis) for (const t of morceaux(q.value.cooked ?? q.value.raw)) sortie.push({ ligne: q.loc.start.line, texte: t });
      n.expressions.forEach(e => voir(e, n, 'expressions'));
      return;
    }
    for (const k in n) {
      if (k === 'loc' || k === 'range') continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach(x => voir(x, n, k));
      else if (v && typeof v.type === 'string') voir(v, n, k);
    }
  };
  voir(ast, null, null);
  return sortie;
}

// Swift : littéraux "…" (hors print, Logger, clés de dictionnaire évidentes)
export function textesDuSwift(src) {
  const sortie = [];
  src.split('\n').forEach((l, i) => {
    if (/^\s*\/\//.test(l) || /\b(print|log|Logger|os_log|NSLog|debugPrint)\s*\(/.test(l)) return;
    // Texte déjà traduit : L("français", "English") (ios/App/Shared/CompanionShared.swift)
    l = l.replace(/\bL\(\s*"(?:[^"\\]|\\.)*"\s*,\s*"(?:[^"\\]|\\.)*"\s*\)/g, '');
    for (const m of l.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
      const s = m[1].replace(/\\\([^)]*\)/g, ' ');
      if (estTexte(s) && (ACCENT.test(s) || /\s/.test(s.trim()))) sortie.push({ ligne: i + 1, texte: m[1] });
    }
  });
  return sortie;
}

// Info.plist : descriptions d'autorisation (NS…UsageDescription) et nom affiché
export function textesDuPlist(src) {
  const sortie = [];
  for (const m of src.matchAll(/<key>(NS\w+UsageDescription|CFBundleDisplayName|NSUserActivityTypes)<\/key>\s*<string>([^<]*)<\/string>/g)) {
    if (estTexte(m[2])) sortie.push({ ligne: src.slice(0, m.index).split('\n').length, texte: `${m[1]} : ${m[2].slice(0, 60)}…` });
  }
  return sortie;
}

// Serveur : messages en français des fonctions (notifications push, courriels) et RAISE … des migrations
export function textesDuServeur(src, ext) {
  const sortie = [];
  src.split('\n').forEach((l, i) => {
    if (/^\s*(--|\/\/|\*)/.test(l)) return;
    const re = ext === '.sql' ? /'((?:[^']|'')*)'/g : /(["'`])((?:\\.|(?!\1).)*)\1/g;
    for (const m of l.matchAll(re)) {
      const s = ext === '.sql' ? m[1] : m[2];
      if (estTexte(s) && ACCENT.test(s) && /\s/.test(s)) sortie.push({ ligne: i + 1, texte: s.slice(0, 80) });
    }
  });
  return sortie;
}

const lister = (dir, ext) => fs.existsSync(path.join(ROOT, dir)) ? fs.readdirSync(path.join(ROOT, dir), { recursive: true })
  .filter(f => ext.some(e => f.endsWith(e))).map(f => path.posix.join(dir, f.split(path.sep).join('/'))).sort() : [];

export function inventaire() {
  const lire = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const fichiers = [];
  // Dictionnaires (js/core/lang/) : la traduction elle-même, pas des textes à traduire
  for (const f of lister('js', ['.js']).filter(f => !f.startsWith('js/core/lang/'))) fichiers.push({ fichier: f, partie: 'app', textes: textesDuJs(lire(f)) });
  for (const f of lister('coach-web/js', ['.js'])) fichiers.push({ fichier: f, partie: 'site', textes: textesDuJs(lire(f)) });
  for (const f of lister('ios/App', ['.swift']).filter(f => !f.includes('/Pods/') && !f.includes('UITests/'))) fichiers.push({ fichier: f, partie: 'ios', textes: textesDuSwift(lire(f)) });
  for (const f of ['ios/App/App/Info.plist']) fichiers.push({ fichier: f, partie: 'ios', textes: textesDuPlist(lire(f)) });
  for (const f of lister('supabase/functions', ['.ts', '.js']).filter(f => !f.includes('.test.'))) fichiers.push({ fichier: f, partie: 'serveur', textes: textesDuServeur(lire(f), '.ts') });
  for (const f of lister('supabase/migrations', ['.sql'])) fichiers.push({ fichier: f, partie: 'serveur', textes: textesDuServeur(lire(f), '.sql') });
  return fichiers.filter(f => f.textes.length);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const inv = inventaire();
  if (args[0] === '--textes') {
    const f = inv.find(x => x.fichier === args[1]);
    for (const t of f?.textes || []) console.log(`${t.ligne}\t${t.texte}`);
  } else if (args[0] === '--json') {
    console.log(JSON.stringify(inv.map(f => ({ fichier: f.fichier, partie: f.partie, n: f.textes.length })), null, 1));
  } else {
    const total = p => inv.filter(f => !p || f.partie === p).reduce((s, f) => s + f.textes.length, 0);
    const parDossier = new Map();
    for (const f of inv) { const d = f.fichier.split('/').slice(0, f.partie === 'app' ? 2 : 3).join('/'); parDossier.set(d, (parDossier.get(d) || 0) + f.textes.length); }
    console.log(`Total : ${total()} textes (app ${total('app')}, site du coach ${total('site')}, iOS natif ${total('ios')}, serveur ${total('serveur')})\n`);
    for (const [d, n] of [...parDossier].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(6)}  ${d}`);
    console.log('');
    for (const f of inv.sort((a, b) => b.textes.length - a.textes.length)) console.log(`${String(f.textes.length).padStart(6)}  ${f.fichier}`);
  }
}
