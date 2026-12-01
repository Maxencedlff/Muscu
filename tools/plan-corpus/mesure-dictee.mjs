// ═══════════════════════════════════════════════════════════
//  Dictée libre « Tout d'un coup » (docs/IMPORT_PROGRAMME.md, « Dictée libre ») : justesse du moteur seul et part
//  des dictées qui appelleraient l'IA, avant et après la remise en lignes (planDictationText, js/data/plan-dictation.js).
//  Corpus : tools/plan-corpus/dictees-libres/ (48 dictées écrites à l'aveugle, texte tel que SFSpeech le rendrait),
//  partagé en lots (dictees-libres/lots.json) ; et les vraies sorties SFSpeechRecognizer des 15 scripts réels
//  (tests/fixtures/plans/reels/sorties/*.stt.json, lots de tools/plan-corpus/lots.json).
//  node tools/plan-corpus/mesure-dictee.mjs              tableau : lot, avant, après, part des dictées qui appellent l'IA
//  node tools/plan-corpus/mesure-dictee.mjs --erreurs    détail des lignes fausses, lot d'apprentissage seulement
//  node tools/plan-corpus/mesure-dictee.mjs --json       résultat complet
//  Une ligne est juste si exercice, prescription, séance et superset sont justes (scorePlan) ; une ligne inventée compte
//  fausse. « Appelle l'IA » : planAiAdvice propose l'aide (le moteur hésite) ; « lignes envoyées » : celles du mode lines.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PLAN_ENGINE_SCRIPTS } from './mesure.mjs';
import { scorePlan } from '../../tests/unit/plan-corpus-lib.mjs';
import { LIBRARY_PROMPT, SYSTEM_RULES, userPrompt } from '../../supabase/functions/plan-import-ai/plan-ai-policy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'tools', 'plan-corpus', 'dictees-libres');
const REELS = path.join(ROOT, 'tests', 'fixtures', 'plans', 'reels');
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));

export function dictationEngine() {
  const ctx = vm.createContext({ console, window: {}, document: { querySelector: () => null, getElementById: () => null }, navigator: {}, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of [...PLAN_ENGINE_SCRIPTS, 'js/data/plan-dictation.js', 'js/data/plan-ai.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx;
}

// Cas mesurés : { set, lot, id, plan, text }
export function dictationCases() {
  const cases = [];
  const lots = readJson(path.join(DIR, 'lots.json'));
  for (const f of fs.readdirSync(DIR).filter(x => /^\d{2}-.*\.json$/.test(x)).sort()) {
    const p = readJson(path.join(DIR, f));
    cases.push({ set: 'corpus', lot: lots.controle.includes(p.id) ? 'controle' : 'apprentissage', id: p.id, plan: p, text: p.text });
  }
  const real = readJson(path.join(ROOT, 'tools', 'plan-corpus', 'lots.json'));
  const outs = fs.existsSync(path.join(REELS, 'sorties')) ? fs.readdirSync(path.join(REELS, 'sorties')) : [];
  for (const f of fs.readdirSync(path.join(REELS, 'dictees-scripts')).filter(x => x.endsWith('.json')).sort()) {
    const p = readJson(path.join(REELS, 'dictees-scripts', f));
    for (const o of outs.filter(x => x.startsWith(`${p.id}__`) && x.endsWith('.stt.json'))) {
      const voice = o.slice(p.id.length + 2).replace('.stt.json', '');
      // Voix de synthèse robotiques (Eddy, Flo) : à part, presque illisibles même pour un humain (docs/IMPORT_PROGRAMME.md)
      cases.push({ set: /eddy|flo/.test(voice) ? 'sfspeech-robot' : 'sfspeech', lot: real.controle.includes(p.id) ? 'controle' : 'apprentissage', id: `${p.id} ${voice}`, plan: p, text: readJson(path.join(REELS, 'sorties', o)).text });
    }
  }
  return cases;
}

export function measureDictation(ctx, cases) {
  const by = {}, details = [];
  for (const c of cases) {
    const before = ctx.planParse(c.text), afterText = ctx.planDictationText(c.text), after = ctx.planParse(afterText);
    const a = scorePlan(c.plan, before), b = scorePlan(c.plan, after);
    const adv = ctx.planAiAdvice(after, { text: afterText });
    const k = `${c.set}|${c.lot}`;
    const g = (by[k] ||= { set: c.set, lot: c.lot, cases: 0, lines: 0, okBefore: 0, extraBefore: 0, okAfter: 0, extraAfter: 0, ai: 0, aiPlan: 0, sentLines: 0, perfect: 0, askChars: 0 });
    g.cases++; g.lines += b.lines; g.okBefore += a.ok; g.extraBefore += a.extra; g.okAfter += b.ok; g.extraAfter += b.extra;
    if (!b.errors.length) g.perfect++;
    // Question envoyée au modèle (la partie qui change ; la consigne et la bibliothèque sont en cache) : en caractères
    let ask = 0;
    if (adv.propose) {
      g.ai++;
      const body = adv.mode === 'plan' ? ctx.planAiPlanBody(afterText) : ctx.planAiLinesBody(after, adv.targets);
      ask = userPrompt(JSON.parse(JSON.stringify(body))).length;
      g.askChars += ask;
      if (adv.mode === 'plan') g.aiPlan++; else g.sentLines += adv.targets.length;
    }
    details.push({ id: c.id, set: c.set, lot: c.lot, text: afterText, before: a, after: b, ai: adv.propose ? adv.mode : null, targets: adv.targets.length });
  }
  for (const g of Object.values(by)) {
    g.rateBefore = g.okBefore / Math.max(1, g.lines + g.extraBefore);
    g.rateAfter = g.okAfter / Math.max(1, g.lines + g.extraAfter);
  }
  return { by, details };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = measureDictation(dictationEngine(), dictationCases());
  if (process.argv.includes('--json')) { console.log(JSON.stringify(r, null, 1)); process.exit(0); }
  const pct = v => `${(v * 100).toFixed(1).replace('.', ',')} %`;
  console.log('Corpus           Lot            Dictées  Lignes  Avant    Après    Parfaites  Appellent l\'IA  (texte entier)  Lignes envoyées');
  for (const g of Object.values(r.by).sort((x, y) => (x.set + x.lot).localeCompare(y.set + y.lot))) {
    console.log(`${g.set.padEnd(16)} ${g.lot.padEnd(14)} ${String(g.cases).padStart(7)}  ${String(g.lines).padStart(6)}  ${pct(g.rateBefore).padStart(7)}  ${pct(g.rateAfter).padStart(7)}  ${String(g.perfect).padStart(9)}  ${`${g.ai} (${pct(g.ai / g.cases)})`.padStart(14)}  ${String(g.aiPlan).padStart(14)}  ${(g.ai - g.aiPlan ? (g.sentLines / (g.ai - g.aiPlan)).toFixed(1).replace('.', ',') : '-').padStart(15)}`);
  }
  console.log('\nLignes envoyées : moyenne par dictée qui appelle l\'IA en mode lignes. Le lot de contrôle ne montre que ses chiffres.');
  const all = Object.values(r.by).filter(g => g.set === 'corpus'), nAi = all.reduce((n, g) => n + g.ai, 0);
  console.log(`Corpus : question envoyée ${nAi ? Math.round(all.reduce((n, g) => n + g.askChars, 0) / nAi) : 0} caractères en moyenne par dictée aidée ; consigne et bibliothèque (en cache) ${SYSTEM_RULES.length + LIBRARY_PROMPT.length} caractères.`);
  if (process.argv.includes('--erreurs')) {
    for (const d of r.details.filter(x => x.lot === 'apprentissage' && x.after.errors.length)) {
      console.log(`\n${d.id} [${d.set}] ${d.after.ok}/${d.after.lines}${d.ai ? `, IA ${d.ai}` : ''}\n  ${d.text.replace(/\n/g, ' ⏎ ')}`);
      d.after.errors.forEach(e => console.log(`   - ${String(e.line).slice(0, 50).padEnd(50)} ${e.why.join(' ; ')}`));
    }
  }
}
