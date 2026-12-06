// Erreurs de l'app trouvées par la chasse de la nuit du 06/12/2026 (hors séance passée : seance-passee.mjs).
// Chaque test échouait avant la correction.
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, reset, assert, sameJSON, ROOT }) {
  const j = v => JSON.stringify(v);
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

  test('dates : premier du mois écrit « 1er » dans les dates longues (app et site coach)', () => {
    const jan1 = new Date(2027, 0, 1, 0, 30).getTime(), dec1 = new Date(2026, 11, 1, 9).getTime();
    assert.equal(run(`fmtDate(${jan1}, 'day')`), 'vendredi 1er janvier');
    assert.equal(run(`fmtDate(${dec1}, 'long')`), 'mardi 1er décembre 2026');
    assert.equal(run(`fmtDate(${new Date(2026, 11, 11).getTime()}, 'day')`), 'vendredi 11 décembre', '11 : inchangé');
    assert.equal(run(`fmtDate(${new Date(2026, 11, 21).getTime()}, 'day')`), 'lundi 21 décembre', '21 : inchangé');
  });
}
