// Fiches App Store française et anglaise (store/FICHE_APP_STORE.md, store/FICHE_APP_STORE_EN.md) : longueurs maximales
// d'App Store Connect (nom 30, sous-titre 30, mots-clés 100, texte promotionnel 170, description 4000, nouveautés 4000),
// mots-clés sans espace inutile ni doublon, sans répéter les mots du nom ni du sous-titre (Apple les indexe déjà).
// Longueurs comptées en caractères (points de code), comme le compteur d'App Store Connect.
import fs from 'node:fs';
import path from 'node:path';

const FICHES = ['store/FICHE_APP_STORE.md', 'store/FICHE_APP_STORE_EN.md'];

// Champs d'une fiche : ligne « - **Nom** [30] : valeur » ou bloc sous « ## Titre [limite] » jusqu'au titre suivant
export function parseFiche(md) {
  const line = label => (md.match(new RegExp(`^- \\*\\*${label}\\*\\* \\[\\d+\\] : (.+)$`, 'm')) || [])[1]?.trim();
  const block = title => {
    const m = md.match(new RegExp(`^## ${title}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
    return m ? m[1].trim() : undefined;
  };
  return {
    name: line('Nom'), subtitle: line('Sous-titre'),
    promo: block('Texte promotionnel'), description: block('Description'),
    keywords: block('Mots-clés'), whatsNew: block('Nouveautés'),
  };
}

const LIMITS = { name: 30, subtitle: 30, promo: 170, description: 4000, keywords: 100, whatsNew: 4000 };
const len = s => [...s].length;
const words = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export default function ({ test, assert, ROOT }) {
  for (const f of FICHES) {
    test(`fiche App Store ${f} : longueurs d'App Store Connect et mots-clés propres`, () => {
      const fiche = parseFiche(fs.readFileSync(path.join(ROOT, f), 'utf8'));
      for (const [k, max] of Object.entries(LIMITS)) {
        assert.ok(fiche[k], `${k} absent`);
        assert.ok(len(fiche[k]) <= max, `${k} : ${len(fiche[k])} caractères (${max} au plus)`);
      }
      const kw = fiche.keywords.split(',');
      assert.ok(kw.every(k => k && k === k.trim() && !/\s{2}/.test(k)), 'mots-clés : ni vide, ni espace autour d\'une virgule');
      assert.equal(new Set(kw).size, kw.length, 'mots-clés en double');
      const taken = new Set([...words(fiche.name), ...words(fiche.subtitle)]);
      const repeated = kw.flatMap(words).filter(w => taken.has(w));
      assert.equal(repeated.length, 0, `mots du nom ou du sous-titre répétés dans les mots-clés : ${repeated}`);
      assert.ok(!/[<>]/.test(fiche.description + fiche.promo), 'pas de HTML (App Store Connect ne l\'affiche pas)');
    });
  }

  test('fiche App Store anglaise : même nom que la française, pages juridiques anglaises, rien sur l\'abonnement (1.0)', () => {
    const fr = parseFiche(fs.readFileSync(path.join(ROOT, FICHES[0]), 'utf8'));
    const md = fs.readFileSync(path.join(ROOT, FICHES[1]), 'utf8'), en = parseFiche(md);
    assert.equal(en.name, fr.name, 'nom de l\'app identique dans les deux langues');
    assert.ok(md.includes('https://mdlf.app/privacy.html#en'), 'URL de confidentialité : partie anglaise');
    const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    for (const [, id] of md.matchAll(/https:\/\/mdlf\.app\/privacy\.html#([\w-]+)/g)) assert.ok(privacy.includes(`id="${id}"`), `ancre #${id} absente`);
    assert.ok(!/subscri|free trial|premium|\$|€/i.test(en.description + en.promo + en.whatsNew), 'la 1.0 sort sans abonnement');
    assert.ok(!/\b(best|#1|number one|ultimate|most advanced)\b/i.test(en.description + en.promo), 'aucun superlatif invérifiable');
    // Chiffres annoncés = ceux de l'app
    const names = fs.readFileSync(path.join(ROOT, 'js/core/lang/en/exercices.js'), 'utf8').match(/^ {2}'/gm).length;
    assert.ok(en.description.includes(`${names} exercises`), `nombre d'exercices de la bibliothèque (${names})`);
  });
}
