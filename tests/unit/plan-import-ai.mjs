// Import aidé par l'IA (docs/IMPORT_IA.md) : règles de la fonction serveur plan-import-ai (plan-ai-policy.js : entrée,
// schéma, nombres contrôlés sur la ligne, montée au second modèle, brouillon, coût) et logique de l'app
// (js/data/plan-ai.js : quand proposer, quoi envoyer, fusion du résultat, apprentissage).
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, assert, sameJSON, ROOT }) {
  const load = () => import(path.join(ROOT, 'supabase/functions/plan-import-ai/plan-ai-policy.js'));
  const item = (o = {}) => ({ exercise_id: null, sets: null, rep_min: null, rep_max: null, seconds: null, rest_s: null, load_kg: null, pct: null, rpe: null,
    rir: null, tempo: null, amrap: false, per_side: false, weighted: false, technique: null, technique_where: null, confidence: 'sure', ...o });

  test('import IA : bibliothèque du serveur à jour (mêmes noms que l\'app)', async () => {
    const { librarySource, LIBRARY_FILE } = await import(path.join(ROOT, 'tools/plan-import-ia/bibliotheque.mjs'));
    assert.equal(fs.readFileSync(LIBRARY_FILE, 'utf8'), librarySource(), 'node tools/plan-import-ia/bibliotheque.mjs');
    const { LIBRARY_NAMES } = await load();
    sameJSON(LIBRARY_NAMES, JSON.parse(JSON.stringify(run('catalogueNames()'))));
  });

  test('import IA : entrée validée, rien d\'autre que le texte du plan (clé inconnue refusée)', async () => {
    const { validateInput } = await load();
    assert.equal(validateInput({ mode: 'lines', targets: [{ text: 'DC 4x8', prev: '', next: '', session: 'Push' }] }).ok, true);
    assert.equal(validateInput({ mode: 'lines', targets: [{ text: 'DC 4x8' }] }).ok, true, 'contexte facultatif');
    for (const [b, field] of [[null, 'body'], [{ mode: 'x' }, 'mode'], [{ mode: 'lines', targets: [] }, 'targets'],
      [{ mode: 'lines', targets: [{ text: 'DC 4x8', eleve: 'Julie' }] }, 'targets'], [{ mode: 'lines', targets: [{ text: 'a' }], user: 'x' }, 'keys'],
      [{ mode: 'lines', targets: Array.from({ length: 41 }, () => ({ text: 'DC 4x8' })) }, 'targets'],
      [{ mode: 'lines', targets: [{ text: 'x'.repeat(301) }] }, 'targets'], [{ mode: 'plan', lines: ['x'.repeat(20001)] }, 'lines'],
      [{ mode: 'plan', lines: ['  '] }, 'lines'], [{ mode: 'image', image: { media_type: 'image/jpeg', data: 'A'.repeat(400) } }, 'consent'],
      [{ mode: 'image', consent: true, image: { media_type: 'image/gif', data: 'A'.repeat(400) } }, 'image'],
      [{ mode: 'image', consent: true, image: { media_type: 'image/jpeg', data: 'A'.repeat(2_700_000) } }, 'image']]) {
      const r = validateInput(b);
      assert.equal(r.ok, false, JSON.stringify(b).slice(0, 80));
      assert.equal(r.field, field, JSON.stringify(b).slice(0, 80));
    }
    assert.equal(validateInput({ mode: 'image', consent: true, image: { media_type: 'image/jpeg', data: 'A'.repeat(400) } }).ok, true);
  });

  test('import IA : nombres lus dans la ligne, en chiffres, en lettres et en durées', async () => {
    const { numbersIn } = await load();
    const n = s => { const r = numbersIn(s); return { nums: [...r.nums].sort((a, b) => a - b), times: [...r.times].sort((a, b) => a - b) }; };
    sameJSON(n('Fais trois séries de douze avec une minute trente de récup'), { nums: [1, 3, 12, 30], times: [60, 90] });
    sameJSON(n("DI haltères 3x10 1'30"), { nums: [1, 3, 10, 30], times: [90] });
    sameJSON(n('Squat 5x5 à 62,5 kg repos 2 min'), { nums: [2, 5, 62.5], times: [120] });
    sameJSON(n('dix-huit reps, soixante-dix %, quatre-vingt-dix secondes'), { nums: [18, 70, 90], times: [90] });
    sameJSON(n('Leg curl 4 x 12/10/8/6 repos 1:30'), { nums: [1, 4, 6, 8, 10, 12, 30], times: [90] });
  });

  test('import IA : réponse contrôlée (fiche de la bibliothèque, nombre absent refusé, bornes, illisible)', async () => {
    const { checkItem, LIBRARY_NAMES, needsEscalation, grade } = await load();
    const dc = LIBRARY_NAMES.indexOf('Développé couché barre');
    const ok = checkItem(item({ exercise_id: dc, sets: 4, rep_min: 8, rep_max: 10, rest_s: 120 }), 'DC 4x8-10 2min');
    sameJSON(ok, { name: 'Développé couché barre', presc: { sets: 4, repMin: 8, repMax: 10, rest: 120 }, confidence: 'sure', flags: [] });
    assert.equal(needsEscalation(ok), false);
    assert.equal(grade(ok).level, 'sure');
    // 5 séries : écrit nulle part dans la ligne → refusé, la ligne monte au second modèle et reste à vérifier
    const bad = checkItem(item({ exercise_id: dc, sets: 5, rep_min: 8, rep_max: 10 }), 'DC 4x8-10');
    assert.equal(bad.presc.sets, undefined);
    assert.ok(bad.flags.includes('nombre'));
    assert.equal(needsEscalation(bad), true);
    assert.equal(grade(bad).level, 'check');
    // Numéro de fiche inexistant : inconnu
    const out = checkItem(item({ exercise_id: 9999, sets: 4, rep_min: 8, rep_max: 8 }), 'Truc 4x8');
    assert.equal(out.name, null); assert.ok(out.flags.includes('hors-bibliotheque'));
    // Bornes : 40 séries ou 2 000 s de repos refusés même s'ils sont écrits
    const big = checkItem(item({ exercise_id: dc, sets: 40, rep_min: 8, rep_max: 8, rest_s: 2000 }), 'DC 40x8 repos 2000 s');
    assert.equal(big.presc.sets, undefined); assert.equal(big.presc.rest, undefined); assert.ok(big.flags.includes('borne'));
    // Repos à 0 seulement s'il est écrit (« sans repos »)
    assert.equal(checkItem(item({ exercise_id: dc, rest_s: 0 }), 'DC 4x8 sans repos').presc.rest, 0);
    assert.ok(checkItem(item({ exercise_id: dc, rest_s: 0 }), 'DC 4x8').flags.includes('nombre'));
    // Illisible : rien n'est gardé, pas compris
    const unread = checkItem(item({ exercise_id: dc, sets: 4, confidence: 'unreadable' }), 'Xqzt 4x');
    sameJSON([unread.name, unread.presc, grade(unread).level, grade(unread).why], [null, {}, 'unknown', ['illisible']]);
    // Hors bibliothèque lu sûrement : ne monte pas (sauf réglage de mesure)
    const burpees = checkItem(item({ sets: 3, rep_min: 20, rep_max: 20 }), 'Burpees 3x20');
    assert.equal(needsEscalation(burpees), false);
    assert.equal(needsEscalation(burpees, { unknownSure: true }), true);
    // Incertain : à vérifier pour le coach ; ne monte qu'avec le réglage « doute » (mesuré plus cher et moins juste)
    const unsure = checkItem(item({ exercise_id: dc, sets: 4, rep_min: 8, rep_max: 8, confidence: 'uncertain' }), 'DC 4x8');
    sameJSON([grade(unsure).level, needsEscalation(unsure), needsEscalation(unsure, { doubt: true })], ['check', false, true]);
    // Tempo seulement s'il est écrit
    assert.equal(checkItem(item({ exercise_id: dc, tempo: '3-1-1' }), 'DC 4x8 tempo 3-1-1').presc.tempo, '3-1-1');
    assert.equal(checkItem(item({ exercise_id: dc, tempo: '4-0-1' }), 'DC 4x8').presc.tempo, undefined);
  });

  test('import IA : schéma strict (tous les champs requis, aucun champ libre), consigne stable', async () => {
    const { schemaFor, systemBlocks, SYSTEM_RULES } = await load();
    const walk = (s, where) => {
      if (s?.type === 'object') {
        assert.equal(s.additionalProperties, false, where);
        sameJSON([...s.required].sort(), Object.keys(s.properties).sort(), where);
        for (const [k, v] of Object.entries(s.properties)) walk(v, `${where}.${k}`);
      }
      if (s?.type === 'array') walk(s.items, `${where}[]`);
      for (const a of s?.anyOf || []) walk(a, where);
    };
    for (const m of ['lines', 'plan', 'image']) walk(schemaFor(m), m);
    assert.ok(JSON.stringify(schemaFor('plan')).length < 3000, 'schéma court : la fiche est un numéro, pas une énumération des noms');
    const b = systemBlocks();
    assert.equal(b.length, 2); assert.equal(b[0].text, SYSTEM_RULES);
    sameJSON(b[1].cache_control, { type: 'ephemeral' });
    assert.equal(systemBlocks({ cache: false })[1].cache_control, undefined);
    assert.ok(!/\d{4}-\d\d-\d\d|Date|uuid/i.test(SYSTEM_RULES), 'rien de variable dans la consigne mise en cache');
    assert.match(SYSTEM_RULES, /N'invente rien/);
    assert.match(SYSTEM_RULES, /Ne devine jamais/);
  });

  test('import IA : brouillon du serveur à la forme de planParse, coût identique à la base', async () => {
    const { checkPlan, buildDraft, LIBRARY_NAMES, costUsd, PRICES } = await load();
    const input = { mode: 'plan', lines: ['Programme de force', 'Lundi', 'DC 4x8 2 min', 'Squat 5x5', '', 'Échauffement 10 min'] };
    const ans = { title_line: 0, sessions: [{ header_line: 1, items: [
      { ...item({ exercise_id: LIBRARY_NAMES.indexOf('Développé couché barre'), sets: 4, rep_min: 8, rep_max: 8, rest_s: 120 }), line: 2, superset: null },
      { ...item({ exercise_id: LIBRARY_NAMES.indexOf('Squat barre'), sets: 5, rep_min: 5, rep_max: 5 }), line: 3, superset: null },
      { ...item({ exercise_id: 0, sets: 9 }), line: 99, superset: null }] }] };
    const d = buildDraft(checkPlan(ans, input), input);
    const ref = JSON.parse(JSON.stringify(run('planParse("Lundi\\nDC 4x8")')));
    for (const k of Object.keys(ref)) assert.ok(k in d, `clé ${k}`);
    for (const k of ['id', 'src', 'raw', 'name', 'score', 'how', 'presc', 'level', 'why']) assert.ok(k in d.sessions[0].items[0], `élément : ${k}`);
    sameJSON(d.sessions.map(s => [s.label, s.items.map(i => i.name)]), [['Lundi', ['Développé couché barre', 'Squat barre']]]);
    assert.equal(d.title, 'Programme de force');
    assert.equal(d.stats.items, 2, 'ligne inexistante (99) écartée');
    // Nom et reps sur deux lignes (capture d'appli) : les nombres de la ligne suivante comptent, la ligne est reprise
    const two = { mode: 'plan', lines: ['Chin-up', '→ 8 reps', 'Pull-Up'] };
    const d2 = buildDraft(checkPlan({ title_line: null, sessions: [{ header_line: null, items: [
      { ...item({ exercise_id: LIBRARY_NAMES.indexOf('Tractions supination'), rep_min: 8, rep_max: 8 }), line: 0, line_end: 1, superset: null }] }] }, two), two);
    sameJSON([d2.sessions[0].items[0].presc, d2.sessions[0].items[0].src, d2.lines.map(l => l.role)], [{ repMin: 8, repMax: 8 }, 'Chin-up · → 8 reps', ['exercise', 'exercise', 'note']]);
    sameJSON(d.notes, ['Échauffement 10 min']);
    // Prix de la migration = prix du code
    const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261130010000_import_ia.sql'), 'utf8');
    for (const [model, p] of Object.entries(PRICES)) {
      const m = new RegExp(`\\('${model}', ([\\d.]+), ([\\d.]+), ([\\d.]+), ([\\d.]+)\\)`).exec(sql);
      assert.ok(m, `prix de ${model} dans la migration`);
      sameJSON(m.slice(1).map(Number), [p.in, p.out, p.cacheWrite, p.cacheRead], model);
    }
    assert.equal(+costUsd('claude-haiku-5-5', { input_tokens: 1e6, output_tokens: 1e4, cache_creation_input_tokens: 1e5, cache_read_input_tokens: 1e6 }).toFixed(6), 0.1275);
  });

  // ── App : js/data/plan-ai.js ──
  const parse = t => `planParse(${JSON.stringify(t)}, { learned: {} })`;
  test('import IA (app) : proposé seulement quand le moteur hésite ; lignes douteuses seules, ou tout le texte', () => {
    const sure = run(`planAiAdvice(${parse('Lundi\nDéveloppé couché 4x8\nSquat 5x5\nTractions 4x8\nRowing barre 4x10')})`);
    assert.equal(sure.propose, false, 'tout est sûr : rien n\'est proposé');
    const some = run(`(() => { const d = ${parse('Lundi\nDéveloppé couché 4x8\nSquat 5x5\nTractions 4x8\nRowing barre 4x10\nZorglub 3x12\nTirage horizontal machine 3x10')}; const a = planAiAdvice(d); return { propose: a.propose, mode: a.mode, n: a.targets.length }; })()`);
    sameJSON(some, { propose: true, mode: 'lines', n: 2 });
    const none = run(`(() => { const a = planAiAdvice(${parse('blabla 4x\nzzz 3x\nqqq')}, { text: 'x' }); return [a.propose, a.mode]; })()`);
    sameJSON(none, [true, 'plan']);
    // Lignes non reprises qui portent un nombre : peut-être des exercices manqués, envoyées avec les douteuses
    const missed = run(`(() => { const a = planAiAdvice(${parse('Lundi\nDéveloppé couché 4x8\n10 jumping muscle ups\n20 kettlebell swings\nSquat 5x5\nTractions 4x8')}); return [a.propose, a.targets.filter(t => t.note).length]; })()`);
    assert.equal(missed[0], true);
  });

  test('import IA (app) : corps envoyé sans nom d\'élève, contexte limité à la ligne d\'avant et d\'après', () => {
    const body = run(`(() => { const d = ${parse('Programme de Julie\nLundi\nDéveloppé couché 4x8\nZorglub 3x12 comme Julie aime\nSquat 5x5')};
      const a = planAiAdvice(d); return planAiLinesBody(d, a.targets, { names: ['Julie'] }); })()`);
    assert.equal(body.mode, 'lines');
    sameJSON(Object.keys(body).sort(), ['mode', 'targets']);
    const t = body.targets.find(x => /Zorglub/.test(x.text));
    sameJSON(Object.keys(t).sort(), ['next', 'prev', 'session', 'text']);
    assert.ok(!JSON.stringify(body).includes('Julie'), 'nom de l\'élève masqué');
    assert.equal(t.prev, 'Développé couché 4x8'); assert.equal(t.next, 'Squat 5x5'); assert.equal(t.session, 'Lundi');
    const plan = run('planAiPlanBody("Programme de Julie\\nLundi\\nDC 4x8", { names: ["Julie"] })');
    sameJSON(plan, { mode: 'plan', lines: ['Programme de …', 'Lundi', 'DC 4x8'] });
    assert.equal(run('planAiRedact("@julie_92 et Julien", ["julie_92"])'), '… et Julien', 'pseudo masqué, un autre mot gardé');
  });

  // Audit B2 : rien de la santé ni d'un nom ne part ; seules les lignes non reprises qui ressemblent à un exercice
  test('import IA (app) : « Poids 82 kg » ne part pas ; santé écartée, noms connus masqués, lignes envoyées listées', () => {
    const TXT = 'Programme de Julie Martin\nLundi\nDéveloppé couché 4x8\nSquat 5x5\nZorglub 3x12\nPoids 82 kg\nPoids 82 kg, tour de taille 78 cm\n'
      + 'Douleur épaule gauche depuis 3 semaines\nRègles depuis 2 jours\nBurpees x 20\nPompes au poids du corps 3x15\nNote 2 du coach : bien dormir\nTractions 4x8';
    const r = run(`(() => { const d = ${parse(TXT)}; const a = planAiAdvice(d, { text: ${JSON.stringify(TXT)} });
      const names = planAiNames(['julie_fit', 'Julie Martin', 'Compte masqué']);
      const lines = planAiLinesBody(d, a.targets, { names }), plan = planAiPlanBody(${JSON.stringify(TXT)}, { names });
      return { mode: a.mode, names, lines, plan, sentL: planAiSentLines(lines), sentP: planAiSentLines(plan) }; })()`);
    assert.equal(r.mode, 'lines');
    const all = JSON.stringify([r.lines, r.plan]);
    for (const bad of ['Poids 82', 'taille', 'Douleur', 'Règles', 'Julie', 'Martin', 'julie_fit']) assert.ok(!all.includes(bad), `« ${bad} » ne part pas`);
    assert.ok(!JSON.stringify(r.lines).includes('bien dormir'), 'mode lines : une note sans exercice ne part pas');
    const texts = r.lines.targets.map(t => t.text);
    assert.ok(texts.includes('Burpees x 20'), `exercice manqué envoyé : ${texts}`);
    assert.ok(texts.includes('Zorglub 3x12'));
    assert.ok(r.plan.lines.includes('Pompes au poids du corps 3x15'), '« poids du corps » reste un mot de salle');
    assert.equal(r.plan.lines.length, TXT.split('\n').length, 'mode plan : lignes de santé vidées, numéros gardés');
    sameJSON(r.sentP, r.plan.lines.filter(l => l.trim()));
    assert.ok(r.sentL.includes('Burpees x 20') && r.sentL.includes('Lundi'), 'la feuille montre le texte, ses voisines et la séance');
    sameJSON(r.names.slice(0, 2), ['Julie Martin', 'julie_fit'], 'le nom entier d\'abord');
    // Lexique : santé reconnue, mots de salle gardés
    for (const t of ['Poids 82 kg', 'Taille 1m78', 'Tour de bras 38 cm', 'IMC 24', 'Tension 13/8', 'Blessure au genou', 'Malade la semaine dernière', 'mal au dos', 'Body fat 15%'])
      assert.equal(run(`planAiHealth(${JSON.stringify(t)})`), true, t);
    for (const t of ['Pompes poids du corps 3x15', 'Weighted dips 3x8', 'Medicine ball slam 3x10', 'Squat 5x5 sous tension', 'Développé couché 4x8'])
      assert.equal(run(`planAiHealth(${JSON.stringify(t)})`), false, t);
    // Ligne non reprise sans mot d'exercice : ne part pas ; avec un mot à une faute près (photo) : part
    assert.equal(run('planAiExerciseWord("Note 2 : bien dormir")'), false);
    assert.equal(run('planAiExerciseWord("Burpes x 20")'), true);
    assert.equal(run('planAiExerciseWord("Barre 20 kg")'), false, 'le matériel seul n\'est pas un exercice');
    // Ligne d'exercice douteuse qui parle de santé : laissée au moteur
    const hurt = run(`(() => { const d = ${parse('Lundi\nZorglub 3x12 douleur au genou\nSquat 5x5')}; const a = planAiAdvice(d); return planAiLinesBody(d, a.targets, {}).targets.length; })()`);
    assert.equal(hurt, 0);
  });

  // Audit B2 : des textes vrais partout (feuille, privacy.html FR et EN, note d'examen)
  test('import IA (textes) : rien ne promet « sans nom » ni « aucune donnée de santé » ; l\'accord de la photo est cité tel quel', () => {
    // Textes de la feuille : dans les dictionnaires (docs/ANGLAIS.md), le français fait foi ; l'anglais est cité par la partie EN de privacy.html
    const uiFr = fs.readFileSync(path.join(ROOT, 'js/core/lang/fr/import.js'), 'utf8'), ui = uiFr.replace(/\\'/g, "'");
    const uiEn = fs.readFileSync(path.join(ROOT, 'js/core/lang/en/import.js'), 'utf8');
    const dictText = (src, key) => new RegExp(`'${key.replace('.', '\\.')}': '((?:[^'\\\\]|\\\\.)*)'`).exec(src)[1].replace(/\\'/g, "'");
    const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    const revue = fs.readFileSync(path.join(ROOT, 'docs/REVUE_APPLE.md'), 'utf8');
    assert.doesNotMatch(ui, /sans ton nom ni celui d'un élève/);
    assert.match(ui, /Le pseudo de l'élève et le tien sont retirés, et les lignes qui parlent de santé ne partent pas ; évite d'y laisser un nom ou une information de santé/);
    for (const [txt, what] of [[privacy, 'privacy.html'], [revue, 'REVUE_APPLE.md']]) {
      assert.doesNotMatch(txt, /ni aucune donnée de santé|nor any health data|or any health data|without your name or a student's name/, what);
    }
    const consent = dictText(uiFr, 'planimp.aiPhotoConsent');
    assert.ok(privacy.includes(`« ${consent} »`), 'privacy.html cite le second accord mot pour mot');
    assert.ok(privacy.includes(`“${dictText(uiEn, 'planimp.aiPhotoConsent')}”`), 'privacy.html (EN) cite le second accord anglais mot pour mot');
    // Lot de photos : l'accord du lot (nombre N) cité mot pour mot lui aussi
    const lot = dictText(uiFr, 'planimp.aiPhotosConsent').replace('{n}', 'N');
    assert.ok(privacy.includes(`« ${lot} »`), 'privacy.html cite l\'accord du lot de photos mot pour mot');
    assert.ok(privacy.includes(`“${dictText(uiEn, 'planimp.aiPhotosConsent').replace('{n}', 'N')}”`), 'privacy.html (EN) cite l\'accord anglais du lot mot pour mot');
    assert.match(privacy, /Elle part telle quelle, à Anthropic, seulement si tu demandes l'aide de l'IA/);
    assert.match(privacy, /tu es responsable de ce que tu envoies pour lui/);
    assert.match(privacy, /you are responsible for what you send for them/);
    assert.match(privacy, /pour ton compte seulement/);
  });

  test('import IA (app) : photo lue par l\'IA au plus « à vérifier » ; lignes vraiment changées comptées', () => {
    const ad = run(`(() => { const d = planAiAdopt({ title: null, sessions: [{ label: 'Lundi', items: [
        { id: 'a1', src: 'DC 4x8', raw: 'DC 4x8', name: 'Développé couché barre', presc: { sets: 4, repMin: 8, repMax: 8 }, why: [] }] }],
        lines: [], notes: [], cut: {} }, null, { image: true });
      const it = d.sessions[0].items[0]; return [it.level, it.why, d.stats.sure]; })()`);
    sameJSON(ad, ['check', ['photo'], 0]);
    const changed = run(`(() => { const before = ${parse('Lundi\nDéveloppé couché 4x8\nZorglub 3x12')};
      const after = planAiAdopt({ title: null, sessions: [{ label: 'Lundi', items: [
        { id: 'a1', src: 'Développé couché 4x8', name: 'Développé couché barre', presc: { sets: 4, repMin: 8, repMax: 8 }, why: [] },
        { id: 'a2', src: 'Zorglub 3x12', name: 'Curl barre', presc: { sets: 3, repMin: 12, repMax: 12 }, why: [] }] }], lines: [], notes: [], cut: {} }, null);
      return [planAiChanged(before, after), planAiChanged(before, after, { image: true })]; })()`);
    sameJSON(changed, [1, null]);
  });

  test('import IA (app) : résultat remis dans le brouillon, mêmes niveaux, correction apprise', () => {
    const r = run(`(() => { const d = ${parse('Lundi\nDéveloppé couché 4x8\nZorglub 3x12')};
      const a = planAiAdvice(d);
      const i = a.targets.findIndex(t => t.item && /Zorglub/.test(t.item.src));
      const n = planAiApplyLines(d, a.targets, [{ i, name: 'Curl barre', presc: { sets: 3, repMin: 12, repMax: 12 }, confidence: 'sure', level: 'sure', why: [] }]);
      const it = d.sessions[0].items.find(x => /Zorglub/.test(x.src));
      return { n, name: it.name, how: it.how, level: it.level, ai: it.ai, learn: planAiLearnable(d), stats: d.stats.unknown }; })()`);
    sameJSON(r, { n: 1, name: 'Curl barre', how: 'ai', level: 'sure', ai: true, learn: { Zorglub: 'Curl barre' }, stats: 0 });
    // Ligne illisible pour l'IA : le résultat du moteur reste
    const keep = run(`(() => { const d = ${parse('Lundi\nZorglub 3x12')}; const a = planAiAdvice(d);
      planAiApplyLines(d, a.targets, [{ i: 0, name: null, presc: {}, confidence: 'unreadable', level: 'unknown', why: ['illisible'] }]);
      const it = d.sessions[0].items[0]; return [it.how, it.level, !!it.ai]; })()`);
    sameJSON(keep, ['none', 'unknown', false]);
    // Brouillon du serveur (mode plan) : nom inconnu de l'app refusé, niveaux recalculés, nom lu tiré de la ligne
    const ad = run(`(() => { const d = planAiAdopt({ title: null, sessions: [{ label: 'Lundi', items: [
        { id: 'a1', src: 'DC 4x8', raw: 'DC 4x8', name: 'Développé couché barre', presc: { sets: 4, repMin: 8, repMax: 8 }, why: [] },
        { id: 'a2', src: 'Nom pirate 3x10', raw: '', name: 'Nom pirate', presc: { sets: 3, repMin: 10, repMax: 10 }, why: ['nombre'] }] }],
        lines: [], notes: [], cut: {} }, null);
      return d.sessions[0].items.map(i => [i.name, i.raw, i.level]); })()`);
    sameJSON(ad, [['Développé couché barre', 'DC', 'sure'], [null, 'Nom pirate', 'unknown']]);
  });

  // ── Plusieurs photos : une demande par photo, fusion dans l'ordre des pages ──
  const aiPage = (label, rows) => ({ title: null, sessions: [{ label, items: rows.map(([src, name, sets, reps], k) => ({ id: `a${k + 1}`, src, raw: src, name,
    presc: { sets, repMin: reps, repMax: reps }, level: 'sure', why: [] })) }], lines: [], notes: [], cut: {} });
  test('import IA (app) : plusieurs photos fusionnées dans l\'ordre des pages, identifiants uniques, séance continuée', () => {
    const m = run(`(() => { const a = planAiAdopt(${JSON.stringify(aiPage('Lundi', [['Squat 5x5', 'Squat barre', 5, 5], ['Curl barre 3x12', 'Curl barre', 3, 12]]))}, null, { image: true });
      const b = planAiAdopt(${JSON.stringify(aiPage('', [['Rowing barre 4x10', 'Rowing barre', 4, 10]]))}, null, { image: true });
      const c = planAiAdopt(${JSON.stringify(aiPage('Jeudi', [['Tractions 4x8', 'Tractions', 4, 8]]))}, null, { image: true });
      c.title = 'Programme de Sam'; c.cut.items = true;
      const d = planAiMergePages([a, b, null, c]);
      return { sessions: d.sessions.map(s => [s.label, s.items.map(i => i.name)]), ids: d.sessions.flatMap(s => s.items.map(i => i.id)),
        title: d.title, cut: d.cut, stats: d.stats, levels: [...new Set(d.sessions.flatMap(s => s.items.map(i => i.level)))] }; })()`);
    sameJSON(m.sessions, [['Lundi', ['Squat barre', 'Curl biceps barre', 'Rowing barre']], ['Jeudi', ['Tractions pronation']]], 'page 2 sans titre : suite de Lundi ; page 4 : Jeudi');
    assert.equal(new Set(m.ids).size, m.ids.length, `identifiants uniques ${m.ids}`);
    assert.equal(m.title, 'Programme de Sam');
    sameJSON(m.cut, { text: false, items: true, sessions: false });
    assert.equal(m.stats.items, 4); assert.equal(m.stats.sessions, 2);
    sameJSON(m.levels, ['check'], 'tout ce qui vient d\'une photo reste « à vérifier »');
    assert.equal(run('planAiMergePages([null, undefined])'), null);
  });

  test('import IA (app) : lot de photos, une demande par photo ; quota en route : ce qui est lu reste, le moteur garde le reste', async () => {
    const pages = [aiPage('Lundi', [['Squat 5x5', 'Squat barre', 5, 5]]), aiPage('Mardi', [['Curl barre 3x12', 'Curl barre', 3, 12]])];
    const photos = [{ image: 'p1', text: 'Lundi\nSquat 5x5' }, { image: null, text: 'Mercredi\nDéveloppé couché 4x8' }, { image: 'p2', text: 'Mardi\nCurl barre 3x12' },
      { image: 'p3', text: 'Vendredi\nTractions 4x8' }, { image: 'p4', text: 'Samedi\nRowing barre 4x10' }];
    run(`globalThis.__lot = ${JSON.stringify({ photos, pages })}`);
    // Quota du jour atteint à la 3e photo envoyée : 2 lues, arrêt, la 4e ne part pas
    const r = await run(`(async () => { const sent = [], progress = [];
      const b = await planAiPhotoBatch(__lot.photos, async (p, i) => { sent.push([p.image, i]);
        return sent.length <= 2 ? { ok: true, data: { draft: JSON.parse(JSON.stringify(__lot.pages[sent.length - 1])) } } : { ok: false, kind: 'quota_user', limit: 20 }; },
        { onRead: k => progress.push(k) });
      const d = planAiPhotosDraft(__lot.photos, b.drafts, {});
      return { sent, progress, read: b.read, total: b.total, stop: b.stop, limit: b.limit, items: b.items, ai: b.drafts.map(Boolean),
        sessions: d.sessions.map(s => [s.label, s.items.map(i => i.name), s.items.every(i => i.ai === true)]) }; })()`);
    sameJSON(r.sent, [['p1', 0], ['p2', 2], ['p3', 3]], 'une demande par photo, dans l\'ordre, page sans copie sautée, rien après le refus');
    sameJSON(r.progress, [1, 2]);
    assert.equal(r.read, 2); assert.equal(r.total, 4); assert.equal(r.stop, 'quota_user'); assert.equal(r.limit, 20); assert.equal(r.items, 2);
    sameJSON(r.ai, [true, false, true, false, false]);
    sameJSON(r.sessions.map(s => s[0]), ['Lundi', 'Mercredi', 'Mardi', 'Vendredi', 'Samedi'], 'ordre des pages gardé');
    sameJSON(r.sessions.map(s => s[2]), [true, false, true, false, false], 'IA pour les pages lues, moteur pour les autres');
    sameJSON(r.sessions[3][1], ['Tractions pronation'], 'page non lue par l\'IA : la lecture du moteur');
    // Tout passe : aucun arrêt ; premier refus : rien de lu
    const all = await run(`planAiPhotoBatch([{ image: 'a' }, { image: 'b' }], async () => ({ ok: true, data: { draft: JSON.parse(JSON.stringify(__lot.pages[0])) } })).then(b => [b.read, b.total, b.stop])`);
    sameJSON(all, [2, 2, null]);
    const none = await run(`planAiPhotoBatch([{ image: 'a' }, { image: 'b' }], async () => ({ ok: false, kind: 'cancel' })).then(b => [b.read, b.stop, b.drafts.some(Boolean)])`);
    sameJSON(none, [0, 'cancel', false]);
  });
}
