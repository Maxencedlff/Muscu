// Import d'un programme : dictée libre « Tout d'un coup » (js/data/plan-dictation.js, docs/IMPORT_PROGRAMME.md) :
// découpage d'un bloc dicté sans ponctuation utile, nombres dits en lettres ou collés, corrections, superset dit, et
// seuils sur le corpus tools/plan-corpus/dictees-libres (lots d'apprentissage et de contrôle). Exemples écrits pour ces
// tests, jamais tirés d'un corpus.
import { dictationCases, dictationEngine, measureDictation } from '../../tools/plan-corpus/mesure-dictee.mjs';

export default function ({ test, run, assert, sameJSON }) {
  const lines = text => run(`planDictationText(${JSON.stringify(text)})`).split('\n');
  const items = text => run(`planParse(planDictationText(${JSON.stringify(text)})).sessions.map(s => ({ label: s.label, items: s.items.map(it => ({ name: it.name, presc: it.presc, ss: it.ss || null })) }))`);
  const flat = text => items(text).flatMap(s => s.items);
  const core = p => { const o = {}; for (const k of ['sets', 'repMin', 'repMax', 'rest', 'seconds', 'amrap', 'load', 'rpe']) if (p[k] !== undefined) o[k] = p[k]; return o; };

  test('dictée libre : mots de passage, séances et jours coupent le bloc', () => {
    sameJSON(lines('séance push développé couché quatre fois dix ensuite élévations latérales trois fois quinze puis dips trois séries au max'),
      ['Séance push développé couché 4 x 10', 'Élévations latérales 3 x 15', 'Dips 3 x max']);
    sameJSON(lines('lundi pectoraux développé couché 4 x 8 mardi dos tractions 4 x 6'), ['Lundi pectoraux développé couché 4 x 8', 'Mardi dos tractions 4 x 6']);
    // « du mercredi » ne coupe pas ; « deuxième séance » reste entier ; « exercice suivant », « pour finir » coupent
    sameJSON(lines('full body du mercredi squat 3 x 5 exercice suivant rowing barre 3 x 8 deuxième séance jambes presse à cuisses 3 x 12 et pour finir mollets 4 x 20'),
      ['Full body du mercredi squat 3 x 5', 'Rowing barre 3 x 8', 'Séance jambes presse à cuisses 3 x 12', 'Mollets 4 x 20']);
    const s = items('séance haut du corps développé couché 4 x 10 rowing barre 4 x 10 séance suivante bas du corps squat 4 x 8 leg curl machine 3 x 12');
    sameJSON(s.map(x => [x.label.toLowerCase(), x.items.map(i => i.name)]),
      [['séance haut du corps', ['Développé couché barre', 'Rowing barre']], ['séance bas du corps', ['Squat barre', 'Leg curl machine']]]);
  });

  test('dictée libre : sans aucun séparateur, chaque exercice garde ses séries', () => {
    sameJSON(flat('pompes 4 séries de 15 squat poids du corps 4 fois 20 gainage 3 fois 45 secondes').map(i => [i.name, core(i.presc)]), [
      ['Pompes', { sets: 4, repMin: 15, repMax: 15 }], ['Squat poids du corps', { sets: 4, repMin: 20, repMax: 20 }], ['Gainage (planche)', { sets: 3, seconds: 45 }]]);
  });

  test('dictée libre : nombres en lettres, repos dit, fourchettes, nombres collés par la reconnaissance', () => {
    sameJSON(core(flat('rowing barre trois séries de douze repos deux minutes')[0].presc), { sets: 3, repMin: 12, repMax: 12, rest: 120 });
    sameJSON(core(flat('développé militaire quatre séries de huit à douze repos une minute trente')[0].presc), { sets: 4, repMin: 8, repMax: 12, rest: 90 });
    sameJSON(core(flat('curl marteau quatre-vingt-dix secondes de repos trois fois dix')[0].presc), { sets: 3, repMin: 10, repMax: 10, rest: 90 });
    // « cinq ans » (cinq), « 48 » (quatre huit) et « 310 » (trois dix) juste après un nom, lettre collée (« T4, séries »)
    sameJSON(core(flat('soulevé de terre cinq séries de cinq ans')[0].presc), { sets: 5, repMin: 5, repMax: 5 });
    sameJSON(flat('squat avant 48 presse à cuisses 310').map(i => core(i.presc)), [{ sets: 4, repMin: 8, repMax: 8 }, { sets: 3, repMin: 10, repMax: 10 }]);
    sameJSON(core(flat('rowing barre T4, séries de huit')[0].presc), { sets: 4, repMin: 8, repMax: 8 });
    // « de 10 12 » : une fourchette dite sans « à » ; suivie d'une correction : la dernière valeur
    sameJSON(core(flat('développé incliné trois séries de 10 12')[0].presc), { sets: 3, repMin: 10, repMax: 12 });
    sameJSON(core(flat('développé incliné trois séries de 10 12. Pardon')[0].presc), { sets: 3, repMin: 12, repMax: 12 });
    // Une vraie charge ou un vrai repos n'est jamais lu comme séries × reps
    sameJSON(core(flat('squat barre 5 x 5 à 100 kg RP 8')[0].presc), { sets: 5, repMin: 5, repMax: 5, load: 100, rpe: 8 });
  });

  test('dictée libre : corrections dites (« non », « pardon », « attends ») au plus près', () => {
    sameJSON(core(flat('presse à cuisses quatre séries de douze euh non dix repos deux minutes')[0].presc), { sets: 4, repMin: 10, repMax: 10, rest: 120 });
    sameJSON(core(flat('curl barre quatre fois dix attends non trois fois dix')[0].presc), { sets: 3, repMin: 10, repMax: 10 });
    const fixed = flat('développé Arnold non pardon développé militaire barre cinq fois cinq');
    assert.equal(fixed.length, 1); assert.equal(fixed[0].name, 'Développé militaire barre');
    // La correction ne mange pas l'exercice suivant d'une dictée sans pause
    sameJSON(flat('squat barre 4 séries de 12 non 10 presse à cuisses 3 séries de 15').map(i => [i.name, core(i.presc)]),
      [['Squat barre', { sets: 4, repMin: 10, repMax: 10 }], ['Presse à cuisses', { sets: 3, repMin: 15, repMax: 15 }]]);
  });

  test('dictée libre : phrases de coach, échauffement dit, ponctuation au hasard', () => {
    sameJSON(flat('alors pour lundi tu vas faire du squat barre quatre fois huit et après tu fais du leg curl machine trois fois douze voilà c\'est tout').map(i => i.name),
      ['Squat barre', 'Leg curl machine']);
    sameJSON(flat('deux séries légères au développé couché pour chauffer puis développé couché barre 4 x 8').map(i => i.name), ['Développé couché barre']);
    // Point posé au milieu d'un nom par la reconnaissance vocale
    sameJSON(flat('Presse. À cuisses quatre séries de 12, Soulevé de terre, roumain 3 × 8').map(i => i.name), ['Presse à cuisses', 'Soulevé de terre roumain']);
  });

  test('dictée libre : superset dit (« Super C », « enchaîné avec », « en superset »)', () => {
    const a = flat('Super C, développé couché haltères et écarté poulie vis-à-vis quatre séries de 10 chacun');
    assert.equal(a.length, 2); assert.ok(a[0].ss && a[0].ss === a[1].ss, 'les deux enchaînés');
    const b = flat('curl incliné enchaîné avec extension triceps poulie haute 3 x 12');
    assert.equal(b.length, 2); assert.ok(b[0].ss && b[0].ss === b[1].ss); sameJSON(core(b[0].presc), { sets: 3, repMin: 12, repMax: 12 });
    const c = flat('curl barre 3 x 12 et barre au front 3 x 12 en superset');
    assert.equal(c.length, 2); assert.ok(c[0].ss && c[0].ss === c[1].ss);
  });

  test('dictée libre : un texte vide ou sans exercice ne casse rien', () => {
    sameJSON(lines(''), ['']);
    assert.equal(run('planDictationText(null)'), '');
    assert.equal(flat('voilà c\'est tout').length, 0);
    assert.ok(run(`planDictationText(${JSON.stringify('squat 4 x 8 '.repeat(5000))})`).length <= 20000);
  });

  // Corpus : 48 dictées écrites à l'aveugle (texte tel que SFSpeech le rendrait), partagées en lots avant tout réglage.
  // Seuils sous la mesure du 01/12/2026 (apprentissage 90,7 %, contrôle 91,0 % ; avant : 74,1 et 79,1 %)
  test('dictée libre : corpus, justesse du moteur seul et part des dictées qui appellent l\'IA', () => {
    const r = measureDictation(dictationEngine(), dictationCases().filter(c => c.set === 'corpus'));
    const app = r.by['corpus|apprentissage'], ctl = r.by['corpus|controle'];
    assert.ok(app.cases + ctl.cases >= 40, `au moins 40 dictées (${app.cases + ctl.cases})`);
    assert.ok(app.rateAfter >= 0.88, `apprentissage ${app.rateAfter}`);
    assert.ok(ctl.rateAfter >= 0.88, `contrôle ${ctl.rateAfter}`);
    assert.ok(app.rateAfter > app.rateBefore && ctl.rateAfter >= ctl.rateBefore, 'la remise en lignes ne fait jamais moins bien');
    // L'IA n'est proposée que quand le moteur hésite, et en mode lignes presque toujours (jamais toute la dictée sinon)
    const ai = app.ai + ctl.ai, plan = app.aiPlan + ctl.aiPlan, n = app.cases + ctl.cases;
    assert.ok(ai / n <= 0.45, `part des dictées qui appellent l'IA : ${ai}/${n}`);
    assert.ok(plan / n <= 0.08, `texte entier envoyé : ${plan}/${n}`);
  });
}
