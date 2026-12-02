// Visite de l'accueil (js/data/tour.js) : état gardé sur l'appareil, étapes et leurs textes, place de la bulle face
// à l'élément découpé (dans l'écran, jamais sur le trou), défilement qui amène l'élément dans l'écran.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, app, assert, ROOT }) {
  const J = v => JSON.stringify(v);
  const steps = ctx => run(`tourSteps(${J(ctx)})`);
  const place = (target, view, bubble, pad, stops) => run(`tourPlace(${J(target)}, ${J(view)}, ${J(bubble)}, ${pad ?? 6}, ${J(stops || [])})`);
  const inside = (a, b) => a.top >= b.top - 0.5 && a.left >= b.left - 0.5 && a.top + a.height <= b.top + b.height + 0.5 && a.left + a.width <= b.left + b.width + 0.5;
  const apart = (a, b) => a.top + a.height <= b.top || b.top + b.height <= a.top || a.left + a.width <= b.left || b.left + b.width <= a.left;
  const SE = { width: 320, height: 568, top: 20, bottom: 0 };
  const PRO_MAX = { width: 440, height: 956, top: 62, bottom: 34 };
  const IPAD = { width: 1024, height: 1366, top: 24, bottom: 20 };

  test('visite : à faire après les questions, jamais remontrée une fois vue', () => {
    assert.equal(run('(() => { const d = {}; tourMarkDue(d); return d.tour; })()'), 'due');
    assert.equal(run('(() => { const d = { tour: "seen" }; tourMarkDue(d); return d.tour; })()'), 'seen');
    assert.equal(run('tourIsDue({ tour: "due" })'), true);
    assert.equal(run('tourIsDue({})'), false, 'utilisateur d\'avant la visite : rien');
    assert.equal(run('tourIsDue({ tour: "seen" })'), false);
  });

  test('visite : gardée sur l\'appareil, jamais envoyée au compte ; valeur inconnue retirée', () => {
    assert.ok(run('SYNC_LOCAL_ONLY').includes('tour'));
    const base = run('data');
    assert.equal(app.sanitizeData({ ...base, tour: 'seen' }).tour, 'seen');
    assert.equal(app.sanitizeData({ ...base, tour: 'due' }).tour, 'due');
    assert.equal(app.sanitizeData({ ...base, tour: '<img>' }).tour, undefined);
    assert.equal(app.sanitizeData({ ...base, tour: true }).tour, undefined);
  });

  test('visite : 6 étapes, 7 avec un coach ; titres = libellés de l\'écran', () => {
    assert.equal(J(steps({}).map(s => s.title)), J(['Démarrer', 'Au programme', 'Nutrition', 'Défis', 'Progrès', 'Programme']));
    assert.equal(J(steps({ beat: true }).map(s => s.title)), J(['Démarrer', 'À battre aujourd\'hui', 'Nutrition', 'Défis', 'Progrès', 'Programme']));
    // Coach au féminin (myCoachWord, js/data/coach-form.js) : remplacé le temps du test
    run("globalThis.__mcw = myCoachWord; myCoachWord = k => ({ Mon: 'Ma coach', ton: 'ta coach' })[k]");
    const st = steps({ coach: 'student' });
    run('myCoachWord = globalThis.__mcw');
    assert.equal(st.length, 7);
    assert.equal(st[6].title, 'Social');
    assert.ok(st[6].text.includes('«\u00a0Ma coach\u00a0»') && /appel vidéo et bilans\.$/.test(st[6].text), st[6].text);
    assert.ok(!/\bson coach|\bil\b/.test(st[6].text), 'accordé au coach');
    assert.equal(steps({ coach: 'coach' })[6].title, 'Coach');
    assert.equal(steps({ live: true })[0].title, 'Reprendre', 'séance en cours : le bouton affiché');
    // Libellés vérifiés dans le code de l'écran ou dans son dictionnaire français (un renommage fait échouer ce test)
    const src = ['js/features/dashboard.js', 'js/ui/router.js', 'js/features/nutrition-ui.js', 'js/features/defis-ui.js', 'js/core/lang/fr/ecrans.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n').replace(/\\'/g, '\'');
    for (const t of ['Démarrer', 'Reprendre', 'Au programme', 'À battre aujourd\'hui', 'Programme', 'Progrès', 'Social', 'Nutrition', 'Défis']) assert.ok(src.includes(t), t);
    // Sélecteurs : barre d'onglets (fixe, sans défilement) ou carte de la prochaine séance
    steps({ coach: 'student' }).forEach(s => assert.equal(!!s.fixed, s.sel.startsWith('.tabbar'), s.id));
  });

  // Toutes les étapes, visite de l'accueil et mini-visites, pour les règles de texte
  const tipSteps = () => run('TIP_IDS.flatMap(id => TIPS[id].steps().map(s => ({ ...s, tip: id })))');

  test('mini-visites : 1 à 4 étapes par partie, écrans connus, libellés de l\'écran', () => {
    assert.equal(J(run('TIP_IDS')), J(['seance', 'partage', 'nutrition', 'defis', 'coach', 'coachPro', 'import']));
    // Liste des tests de bout en bout (tests/fixtures.py : mini-visites notées vues par seed) tenue à jour
    const fx = fs.readFileSync(path.join(ROOT, 'tests/fixtures.py'), 'utf8').match(/^TIP_IDS = \(([^)]*)\)/m);
    assert.equal(J(fx && fx[1].split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean)), J(run('TIP_IDS')), 'tests/fixtures.py : TIP_IDS');
    // Écrans déclarés dans le code (routeur hors du contexte des tests) : table de js/ui/router.js et SCREENS.set
    const code = fs.readdirSync(path.join(ROOT, 'js'), { recursive: true }).filter(f => f.endsWith('.js'))
      .map(f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n');
    const screens = new Set([...code.matchAll(/SCREENS\.set\('([^']+)'|^\s*\['([a-z-]+)',\s+\{ render:/gm)].map(m => m[1] || m[2]));
    assert.ok(screens.has('session') && screens.has('nutrition'), 'écrans lus');
    for (const id of run('TIP_IDS')) {
      const n = run(`TIPS.${id}.steps().length`);
      assert.ok(n >= 1 && n <= 4, `${id} : ${n} étapes`);
      for (const sc of run(`TIPS.${id}.screens`)) assert.ok(screens.has(sc), `${id} : écran ${sc}`);
    }
    // Un écran = une mini-visite au plus
    const all = run('TIP_IDS.flatMap(id => TIPS[id].screens)');
    assert.equal(all.length, new Set(all).size);
    assert.equal(run('tipForScreen("nutrition")'), 'nutrition');
    assert.equal(run('tipForScreen("dashboard")'), null, 'l\'accueil a sa propre visite');
    // Titres fixes : écrits tels quels dans le code de leur écran
    const src = ['js/features/session.js', 'js/features/share.js', 'js/features/nutrition-ui.js', 'js/features/shopping-ui.js', 'js/features/diet-editor.js',
      'js/features/water-ui.js', 'js/features/defis-ui.js', 'js/features/coach-ui.js', 'js/features/chat-ui.js', 'js/features/coach-chat-ui.js', 'js/features/visio-ui.js',
      'js/features/checkin-ui.js', 'js/features/plan-import-ui.js',
      // textes des écrans passés dans les dictionnaires français (docs/ANGLAIS.md)
      ...fs.readdirSync(path.join(ROOT, 'js/core/lang/fr')).map(f => `js/core/lang/fr/${f}`)]
      .filter(f => fs.existsSync(path.join(ROOT, f))).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n').replace(/\\'/g, '\'');
    for (const s of tipSteps()) if (s.title && s.title !== 'Valider une série' && s.title !== 'Options') assert.ok(src.includes(s.title), `${s.tip} : « ${s.title} »`);
  });

  // Visite en anglais : contexte à part (l'app des tests est en français), dictionnaires des deux langues
  test('visite en anglais : titres = libellés anglais de l\'écran, textes au même format', () => {
    const c = vm.createContext({ localStorage: { getItem: () => 'en' }, myCoachWord: k => ({ Mon: 'My Coach', ton: 'your coach' })[k] });
    const dir = l => fs.readdirSync(path.join(ROOT, 'js/core/lang', l)).map(f => `js/core/lang/${l}/${f}`);
    for (const f of ['js/core/i18n.js', ...dir('fr'), ...dir('en'), 'js/data/tour.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c);
    vm.runInContext('this.__all = [tourSteps({}), tourSteps({ live: true }), tourSteps({ beat: true }), tourSteps({ coach: "student" }), tourSteps({ coach: "coach" })].flat(); this.__tips = TIP_IDS.flatMap(id => TIPS[id].steps().map(s => ({ ...s, tip: id })))', c);
    const en = vm.runInContext('I18N.en', c);
    // Libellés des écrans en anglais : dictionnaires anglais hors textes propres aux bulles (tip.*)
    const labels = new Set(Object.entries(en).filter(([k, v]) => !k.startsWith('tip.') && typeof v === 'string').map(([, v]) => v));
    const own = new Set(['tip.setTitle', 'tip.moreTitle'].map(k => en[k]));   // « Valider une série », « Options » : pas de libellé à l'écran
    for (const s of [...c.__all, ...c.__tips]) {
      assert.ok(!/[àâéèêîôûç«»]/i.test(s.text + (s.title || '')), `${s.id} : ${s.title} / ${s.text}`);
      assert.ok(s.text.length <= 110 && s.text.endsWith('.') && !s.text.includes('!'), s.text);
      if (!s.title || own.has(s.title)) continue;
      assert.ok(labels.has(s.title), `${s.tip || 'accueil'} : « ${s.title} » absent des libellés anglais`);
    }
    assert.equal(vm.runInContext('tourCountLabel(1, 5)', c), 'Step 2 of 5');
  });

  test('mini-visites : à la première ouverture, vues une fois, revues avec Revoir la visite', () => {
    const due = (d, id) => run(`tipIsDue(${J(d)}, ${J(id)})`);
    // Nouvel utilisateur et ancien utilisateur : les parties s'expliquent à leur première ouverture
    for (const id of ['nutrition', 'defis', 'coach', 'coachPro', 'import']) {
      assert.equal(due({}, id), true, `${id} : nouvel utilisateur`);
      assert.equal(due({ history: [{}, {}, {}] }, id), true, `${id} : ancien utilisateur, partie jamais expliquée`);
    }
    // Séance et partage : connus de qui a déjà des séances
    assert.equal(due({}, 'seance'), true);
    assert.equal(due({ history: [{}] }, 'seance'), false, 'déjà une séance : pas de mini-visite de la séance');
    assert.equal(due({ history: [{}] }, 'partage'), true, 'bilan de la première séance : partage montré');
    assert.equal(due({ history: [{}, {}] }, 'partage'), false);
    // Vue : plus jamais d'elle-même ; Revoir la visite : toutes reviennent, même pour un ancien
    const d = { history: [{}, {}] };
    run(`globalThis.__d = ${J(d)}; tipMarkSeen(__d, 'nutrition')`);
    assert.equal(run('tipIsDue(__d, "nutrition")'), false);
    assert.equal(run('tipIsDue(__d, "defis")'), true, 'les autres restent à faire');
    run('tipsReplay(__d)');
    for (const id of run('TIP_IDS')) assert.equal(run(`tipIsDue(__d, ${J(id)})`), true, `${id} revue`);
    assert.equal(run('__d.tour'), undefined, 'la visite de l\'accueil n\'est pas relancée par les mini-visites');
  });

  test('mini-visites : gardées sur l\'appareil, valeurs inconnues retirées', () => {
    assert.ok(run('SYNC_LOCAL_ONLY').includes('tips'));
    const base = run('data');
    assert.equal(J(app.sanitizeData({ ...base, tips: { nutrition: 'seen', defis: 'due' } }).tips), J({ nutrition: 'seen', defis: 'due' }));
    assert.equal(J(app.sanitizeData({ ...base, tips: { nutrition: 'oui', '<img>': 'seen', coach: 'seen' } }).tips), J({ coach: 'seen' }));
    assert.equal(app.sanitizeData({ ...base, tips: ['seen'] }).tips, undefined);
    assert.equal(app.sanitizeData({ ...base, tips: { x: 1 } }).tips, undefined, 'objet vide retiré');
  });

  test('visite : textes courts et sobres, au tutoiement, sans emoji ni point d\'exclamation', () => {
    const all = [...steps({}), ...steps({ live: true }), ...steps({ beat: true }), ...steps({ coach: 'student' }), ...steps({ coach: 'coach' }), ...tipSteps()];
    for (const s of all) {
      assert.ok(s.text.length <= 110, `${s.id} : ${s.text.length} signes`);
      assert.ok(s.text.endsWith('.') && !/[!]/.test(s.text), s.text);
      assert.ok(!/\b(vous|votre|vos)\b/i.test(s.text), `tutoiement : ${s.text}`);
      assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(s.text + s.title), `emoji : ${s.text}`);
      assert.ok(!/ - | – | — /.test(s.text), `pas de tiret : ${s.text}`);
    }
    assert.equal(run('tourCountLabel(1, 5)'), 'Étape 2 sur 5');
  });

  test('visite : bulle sous un élément du haut, au-dessus d\'un onglet, toujours dans l\'écran', () => {
    for (const view of [SE, PRO_MAX, IPAD]) {
      const V = { top: view.top, left: 0, width: view.width, height: view.height - view.top - view.bottom };
      const bub = { width: Math.min(360, view.width - 24), height: 190 };
      const btn = { top: 200, left: 20, width: view.width - 40, height: 54 };
      const p = place(btn, view, bub);
      assert.equal(p.side, 'below');
      const b = { top: p.top, left: p.left, width: p.width, height: bub.height };
      assert.ok(inside(b, V) && apart(b, p.hole), `${view.width} : bulle dans l'écran, hors du trou`);
      assert.ok(inside({ top: btn.top, left: btn.left, width: btn.width, height: btn.height }, p.hole), 'trou autour du bouton');
      assert.equal(p.maxHeight, null);
      // Onglet en bas (« Programme ») : bulle au-dessus, flèche face à l'onglet, hors des coins
      const tab = { top: view.height - view.bottom - 49, left: view.width * 0.6, width: view.width * 0.2, height: 49 };
      const q = place(tab, view, bub);
      assert.equal(q.side, 'above');
      const qb = { top: q.top, left: q.left, width: q.width, height: bub.height };
      assert.ok(inside(qb, V) && apart(qb, q.hole), `${view.width} : bulle au-dessus de l'onglet`);
      const tip = q.left + q.arrowX, mid = tab.left + tab.width / 2;
      assert.ok(Math.abs(tip - mid) < 1 || q.arrowX === q.width - 22, `flèche face à l'onglet (${tip} / ${mid})`);
      assert.ok(q.arrowX >= 22 && q.arrowX <= q.width - 22);
    }
  });

  test('visite : élément très haut rogné entre deux lignes, bulle entière', () => {
    const list = { top: 80, left: 16, width: 288, height: 460 };
    const rows = [150, 200, 250, 300, 350, 400, 450, 500, 540];
    const p = place(list, SE, { width: 296, height: 220 }, 6, rows);
    assert.equal(p.side, 'below');
    assert.ok(rows.map(y => y + 6).includes(p.hole.bottom), `rogné sous une ligne (${p.hole.bottom})`);
    assert.ok(p.top + 220 <= SE.height && p.top >= p.hole.bottom, 'bulle sous le trou, dans l\'écran');
    assert.equal(p.maxHeight, null);
  });

  test('visite : texte agrandi, bulle trop haute pour un petit élément : elle défile, l\'élément reste entier', () => {
    const btn = { top: 100, left: 20, width: 280, height: 60 };
    const p = place(btn, SE, { width: 296, height: 700 });
    assert.equal(p.side, 'below');
    assert.ok(p.maxHeight > 100 && p.top + p.maxHeight <= SE.height, `hauteur plafonnée (${p.maxHeight})`);
    assert.equal(p.hole.height, 72, 'trou entier');
  });

  test('visite : défilement seulement si l\'élément ou la bulle sort de l\'écran', () => {
    const view = { width: 390, height: 844, top: 100, bottom: 83 };
    assert.equal(run(`tourScrollTarget(${J({ top: 300, height: 54 })}, ${J(view)}, 200, 0, 2000)`), null, 'déjà visible');
    assert.equal(run(`tourScrollTarget(${J({ top: 900, height: 54 })}, ${J(view)}, 200, 50, 2000)`), 50 + 900 - 100 - 8, 'sous l\'écran : remonté sous la barre');
    assert.equal(run(`tourScrollTarget(${J({ top: 900, height: 54 })}, ${J(view)}, 200, 50, 300)`), 300, 'borné à la fin de la page');
    assert.equal(run(`tourScrollTarget(${J({ top: 40, height: 54 })}, ${J(view)}, 200, 0, 2000)`), null, 'déjà en haut : rien à défiler');
  });
}
