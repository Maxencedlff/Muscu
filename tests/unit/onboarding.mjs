// Premier lancement : programme conseillé selon le lieu, la fréquence et le niveau, phrase d'explication
// et séances en clair (js/data/onboarding.js).
export default function ({ test, run, assert }) {
  const pick = (place, perWeek, level) => run(`recommendProgramme(${JSON.stringify({ place, perWeek, level })})`);

  test('premier lancement : règle de choix du programme (tableau complet)', () => {
    const expected = {
      salle:    { debutant: Array(4).fill('fullbody'), reprise: Array(4).fill('fullbody'), confirme: ['fullbody', 'ppl', 'upper_lower', 'ppl'] },
      halteres: { debutant: Array(4).fill('maison_halteres'), reprise: Array(4).fill('maison_halteres'), confirme: Array(4).fill('maison_halteres') },
      rien:     { debutant: Array(4).fill('maison'), reprise: Array(4).fill('maison'), confirme: Array(4).fill('maison') },
    };
    for (const [place, levels] of Object.entries(expected)) {
      for (const [level, ids] of Object.entries(levels)) {
        [2, 3, 4, 5].forEach((n, i) => assert.equal(pick(place, n, level), ids[i], `${place}, ${n} fois, ${level}`));
      }
    }
  });

  test('premier lancement : seulement des programmes intégrés, réponses manquantes tolérées', () => {
    const ids = run('Object.keys(PROGRAMMES)');
    for (const place of ['salle', 'halteres', 'rien', undefined, 'autre']) {
      for (const n of [2, 3, 4, 5, 7, 0, undefined, '4']) {
        for (const level of ['debutant', 'reprise', 'confirme', undefined]) {
          const id = pick(place, n, level);
          assert.ok(ids.includes(id) && id !== 'custom', `${place}/${n}/${level} → ${id}`);
        }
      }
    }
    assert.equal(run('recommendProgramme()'), 'ppl', 'aucune réponse : salle, 3 fois, déjà entraîné');
    assert.equal(pick('salle', 7, 'confirme'), 'ppl', '7 fois compte comme 5 ou plus');
    assert.equal(pick('salle', '4', 'confirme'), 'upper_lower', 'nombre en texte (data-val)');
  });

  test('premier lancement : chaque programme proposé a son explication', () => {
    for (const id of ['fullbody', 'upper_lower', 'ppl', 'maison', 'maison_halteres']) {
      for (const n of [2, 3, 4, 5]) {
        const why = run(`recommendReason(${JSON.stringify(id)}, { perWeek: ${n}, level: 'debutant' })`);
        assert.ok(why.length > 20 && why.endsWith('.'), `${id} ${n} : ${why}`);
        assert.ok(why.startsWith(n >= 5 ? '5 séances ou plus' : `${n} séances`), `${id} ${n} : fréquence reprise (${why})`);
      }
    }
    assert.equal(run("recommendReason('fullbody', { perWeek: 3, level: 'debutant' })"),
      '3 séances par semaine, tout le corps à chaque fois. Pour débuter : machines et haltères, environ 45 min.');
    assert.equal(run("recommendReason('fullbody', { perWeek: 3, level: 'reprise' })"), run("recommendReason('fullbody', { perWeek: 3, level: 'debutant' })"));
    assert.equal(run("recommendReason('custom', {})"), '');
    for (const id of ['bro', 'arnold']) assert.ok(run(`recommendReason('${id}', { perWeek: 5 })`).startsWith('5 séances ou plus'), `${id} : catalogue`);
  });

  test('premier lancement : séances en clair, données intactes', () => {
    const ppl = run("programmePreview('ppl')");
    assert.equal(ppl.length, 3);
    assert.equal(JSON.stringify(ppl[0]), JSON.stringify({ cat: 'push', label: 'Push', color: 'var(--orange)', plain: 'Pousser',
      muscles: 'pectoraux · épaules · triceps' }));
    assert.deepEqual([...ppl.map(s => s.plain)], ['Pousser', 'Tirer', 'Jambes']);
    assert.deepEqual([...run("programmePreview('upper_lower')").map(s => s.plain)], ['Haut du corps', 'Bas du corps']);
    // Déjà en français : pas de traduction en double (« Jambes · jambes »)
    assert.deepEqual([...run("programmePreview('bro')").map(s => s.plain)], ['', '', '', '', '']);
    assert.deepEqual([...run("programmePreview('maison')").map(s => s.plain)], ['', '']);
    assert.equal(run("programmePreview('inconnu')").length, 0);
    assert.equal(run("PROGRAMMES.ppl.sessions.push.label"), 'Push', 'libellé des données inchangé');
  });

  // Regard neuf du 16/11 : débutant ou reprise tombaient sur un squat barre en premier, 55 à 70 min
  test('premier lancement : Full Body guidé (machines, haltères), environ 45 min', () => {
    const list = run('PROGRAMMES.fullbody.defaults.fullbody');
    const names = list.map(([n]) => n);
    assert.ok(names.every(n => !/barre/i.test(n)), `pas de barre libre : ${names}`);
    names.forEach(n => assert.ok(run(`EXERCISE_CATALOGUE.some(e => e.name === ${JSON.stringify(n)})`), `${n} dans le catalogue`));
    // Durée selon le calcul du Sur mesure, repos par défaut de l'app (90 s, data.defaultRest), échauffement compris
    const secs = run(`genSessionSeconds(${JSON.stringify(list.map(([name, sets]) => ({ name, sets, rest: 90 })))}, 45)`);
    assert.ok(secs <= 47 * 60, `séance d'environ 45 min : ${Math.round(secs / 60)} min`);
  });

  test('premier lancement : la reprise ouvre le Sur mesure, comptée comme un débutant', () => {
    assert.ok(run("Object.keys(ONB_LEVELS)").includes('reprise'));
    assert.ok(run("Object.hasOwn(GEN_LEVELS, 'reprise')"), 'même niveau dans le générateur');
    assert.ok(run('GEN_MINUTES').includes(40), 'Sur mesure : 40 min possible');
  });

  test('premier lancement : filtres de matériel connus', () => {
    const equip = run('Object.values(ONB_PLACES).map(p => p.equip)');
    const known = run('EQUIP_IDS');
    equip.forEach(e => assert.ok(known.includes(e), `filtre ${e}`));
    assert.deepEqual([...run('ONB_FREQS.map(f => f.n)')], [2, 3, 4, 5]);
  });

  // SB-442 : l'app tuée pendant les questions reprend à la même étape (brouillon ppl_onb_draft)
  test('premier lancement : brouillon des questions nettoyé à la lecture (SB-442)', () => {
    const NOW = 1_800_000_000_000;
    const read = d => {
      const r = run(`onboardingDraft(${JSON.stringify(typeof d === 'string' ? d : JSON.stringify(d))}, ${NOW})`);
      return r && JSON.parse(JSON.stringify(r));
    };
    const full = { at: NOW - 60_000, steps: ['place', 'freq', 'level', 'result'], place: 'salle', perWeek: 4, level: 'confirme' };
    assert.deepEqual(read(full), { steps: full.steps, place: 'salle', perWeek: 4, level: 'confirme' }, 'résultat rendu tel quel');
    assert.deepEqual(read({ ...full, steps: ['place', 'freq'], perWeek: null, level: null }),
      { steps: ['place', 'freq'], place: 'salle', perWeek: null, level: null }, '2e question');
    assert.equal(read({ ...full, steps: ['place'] }), null, '1re question seule : rien à rendre');
    assert.equal(read({ ...full, at: NOW - 25 * 3600e3 }), null, 'plus d\'un jour : périmé');
    assert.equal(read({ ...full, at: NOW + 25 * 3600e3 }), null, 'horloge reculée de plus d\'un jour : périmé');
    assert.equal(read({ ...full, at: 'x' }), null, 'date illisible');
    for (const raw of [null, '', '{', 'null', '[]', '42', '"x"']) assert.equal(read(raw ?? 'null'), null, `illisible ${raw}`);
    // Étape atteinte sans la réponse d'avant, ou dans le désordre : le chemin s'arrête là
    assert.deepEqual(read({ ...full, perWeek: 7 }).steps, ['place', 'freq'], 'fréquence inconnue : arrêt à la 2e question');
    assert.deepEqual(read({ ...full, level: 'reprise' }).steps, ['place', 'freq', 'level'], 'reprise jamais rendue au résultat');
    assert.equal(read({ ...full, place: 'toString' }), null, 'propriété héritée refusée');
    assert.equal(read({ ...full, place: '__proto__' }), null, '__proto__ refusé');
    assert.equal(read({ ...full, steps: ['freq', 'place'] }), null, 'désordre refusé');
    assert.deepEqual(read({ ...full, steps: ['place', 'freq', '<img src=x onerror=alert(1)>', 'result'] }).steps, ['place', 'freq'], 'étape inconnue : arrêt');
    assert.deepEqual(read({ ...full, steps: [...full.steps, 'result', 'result'] }).steps, full.steps, 'au plus quatre étapes');
  });
}
