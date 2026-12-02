// ═══════════════════════════════════════════════════════════
//  Langue de l'app (js/core/i18n.js, docs/ANGLAIS.md) :
//  - dictionnaires complets : chaque clé existe en français ET en anglais, même type, mêmes variables {…}, mêmes
//    formes de pluriel (one + other) ; aucune clé déclarée deux fois ; les noms d'exercices « ex: » en anglais seul ;
//  - langue choisie par l'appareil (window.MDLF_LOCALE de la coquille iOS, puis navigator), réglage Langue, page fixée ;
//  - pluriels, nombres et dates de la langue ;
//  - chaque dictionnaire est chargé par index.html (avant util.js) et mis en cache par sw.js ; le site du coach suit
//    la langue du navigateur (sans data-lang-lock) et charge les mêmes dictionnaires (sauf les fiches « Comment faire »,
//    que le site n'affiche pas) ; embarqué dans l'app, il prend la langue de l'app (coach-embed/bridge-start.js).
//  Contextes vm à part, un par appareil simulé.
// ═══════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, assert, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const langFiles = l => fs.readdirSync(path.join(ROOT, 'js/core/lang', l)).filter(f => f.endsWith('.js')).sort().map(f => `js/core/lang/${l}/${f}`);
  const FILES = ['js/core/i18n.js', ...langFiles('fr'), ...langFiles('en')];

  // Appareil simulé : langues du navigateur, langue posée par la coquille iOS, réglage gardé, langue fixée par la page
  const load = ({ languages = ['fr-FR'], mdlfLocale, pref = null, lock } = {}) => {
    const store = new Map(pref ? [['mdlf_lang', pref]] : []);
    const box = {
      console, Intl,
      navigator: { languages, language: languages[0] },
      localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
      document: { documentElement: { dataset: lock ? { langLock: lock } : {}, lang: 'fr' } },
    };
    if (mdlfLocale) box.MDLF_LOCALE = mdlfLocale;
    box.window = box;
    const c = vm.createContext(box);
    for (const f of FILES) vm.runInContext(read(f), c, { filename: f });
    vm.runInContext('this.X = { LANG, LOCALE, I18N, I18N_DUPLICATES, t, tIn, pickLang, langOfLocale, deviceLocale, setLangPref, langPref, pluralCategory };', c);
    return { ...c.X, html: box.document.documentElement, store };
  };

  const vars = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
  const forms = v => (typeof v === 'string' ? [v] : typeof v === 'object' ? Object.values(v) : []);

  test('langue : dictionnaires complets, mêmes clés, types, variables et pluriels en français et en anglais', () => {
    const { I18N, I18N_DUPLICATES } = load();
    assert.deepEqual([...I18N_DUPLICATES], [], 'clé déclarée deux fois');
    const fr = Object.keys(I18N.fr), en = Object.keys(I18N.en).filter(k => !k.startsWith('ex:') && !k.startsWith('howto:'));
    assert.deepEqual(fr.filter(k => !(k in I18N.en)), [], 'clés sans anglais');
    assert.deepEqual(en.filter(k => !(k in I18N.fr)), [], 'clés anglaises sans français (le français fait foi)');
    assert.ok(fr.length > 30, `${fr.length} clés`);
    const pb = [];
    for (const k of fr) {
      const a = I18N.fr[k], b = I18N.en[k];
      const type = v => (typeof v === 'object' && v ? 'pluriel' : typeof v);
      if (type(a) !== type(b)) { pb.push(`${k} : ${type(a)} / ${type(b)}`); continue; }
      if (type(a) === 'pluriel') {
        for (const [l, v] of [['fr', a], ['en', b]]) if (typeof v.one !== 'string' || typeof v.other !== 'string') pb.push(`${k} (${l}) : one et other obligatoires`);
        for (const [l, v] of [['fr', a], ['en', b]]) for (const f of Object.keys(v)) if (!['zero', 'one', 'two', 'few', 'many', 'other'].includes(f)) pb.push(`${k} (${l}) : forme ${f}`);
      }
      if (type(a) === 'string' || type(a) === 'pluriel') {
        const va = new Set(forms(a).map(vars)), vb = new Set(forms(b).map(vars));
        const all = x => [...x].join('|').split(/[|,]/).filter(Boolean).sort().filter((v, i, s) => s.indexOf(v) === i).join(',');
        if (all(va) !== all(vb)) pb.push(`${k} : variables {${all(va)}} / {${all(vb)}}`);
        for (const s of [...forms(a), ...forms(b)]) if (!s.trim()) pb.push(`${k} : texte vide`);
      }
    }
    assert.deepEqual(pb, []);
    // Noms d'exercices : anglais seul, clé « ex: » + nom de fiche, texte non vide
    for (const [k, v] of Object.entries(I18N.en)) if (k.startsWith('ex:')) assert.ok(typeof v === 'string' && v.trim(), k);
    assert.deepEqual(Object.keys(I18N.fr).filter(k => k.startsWith('ex:') || k.startsWith('howto:')), []);
    // Comment faire : [[3 à 5 consignes], erreur fréquente], anglais seul
    for (const [k, v] of Object.entries(I18N.en)) if (k.startsWith('howto:')) assert.ok(Array.isArray(v) && Array.isArray(v[0]) && v[0].length >= 1 && v[0].every(c => typeof c === 'string' && c.trim()) && typeof v[1] === 'string' && v[1].trim(), k);
  });

  test('langue : anglais si la première langue du téléphone est l\'anglais, français pour toute autre langue', () => {
    assert.equal(load({ languages: ['en-US', 'fr-FR'] }).LANG, 'en');
    assert.equal(load({ languages: ['en-GB'] }).LOCALE, 'en-GB');
    assert.equal(load({ languages: ['fr-FR', 'en-US'] }).LANG, 'fr', 'seule la première langue compte');
    for (const l of ['de-DE', 'es-ES', 'it', 'zh-Hans-CN', 'ar']) assert.equal(load({ languages: [l] }).LANG, 'fr', l);
    assert.equal(load({ languages: [] }).LANG, 'fr', 'rien de lisible : français');
    assert.equal(load({ languages: ['<script>'] }).LANG, 'fr', 'valeur étrange : français');
    // Coquille iOS : la langue d'iOS passe avant navigator (vue web d'une app déclarée en français)
    const ios = load({ languages: ['fr-FR'], mdlfLocale: 'en-US' });
    assert.equal(ios.LANG, 'en'); assert.equal(ios.LOCALE, 'en-US');
    assert.equal(load({ languages: ['en-US'], mdlfLocale: 'fr-FR' }).LANG, 'fr');
    assert.equal(load({ languages: ['fr-FR'], mdlfLocale: 'en_AU' }).LOCALE, 'en-AU', 'code d\'iOS au tiret bas');
    // <html lang> suit la langue (VoiceOver prononce en anglais)
    assert.equal(load({ languages: ['en-US'] }).html.lang, 'en');
    assert.equal(load({ languages: ['fr-FR'] }).html.lang, 'fr');
  });

  test('langue : réglage Automatique / Français / English, page fixée en français', () => {
    assert.equal(load({ languages: ['en-US'], pref: 'fr' }).LANG, 'fr');
    const forced = load({ languages: ['fr-FR'], pref: 'en' });
    assert.equal(forced.LANG, 'en'); assert.equal(forced.LOCALE, 'en-US', 'anglais choisi sur un téléphone français : en-US');
    assert.equal(load({ languages: ['en-US'], pref: 'n\'importe quoi' }).LANG, 'en', 'réglage inconnu = automatique');
    assert.equal(load({ languages: ['en-US'], pref: 'en', lock: 'fr' }).LANG, 'fr', 'page fixée (data-lang-lock) : sa langue l\'emporte');
    const x = load({ languages: ['en-US'] });
    x.setLangPref('fr'); assert.equal(x.store.get('mdlf_lang'), 'fr'); assert.equal(x.langPref(), 'fr');
    x.setLangPref('auto'); assert.equal(x.store.has('mdlf_lang'), false); assert.equal(x.langPref(), 'auto');
    x.setLangPref('de'); assert.equal(x.langPref(), 'auto', 'langue inconnue jamais gardée');
    assert.equal(x.pickLang('auto', 'en-US', undefined), 'en');
    assert.equal(x.pickLang('fr', 'en-US', undefined), 'fr');
  });

  test('langue : pluriels, nombres et repli sur le français', () => {
    const fr = load(), en = load({ languages: ['en-US'] });
    assert.equal(fr.t('common.sets', { n: 0 }), '0 série', 'français : 0 au singulier, comme avant');
    assert.equal(fr.t('common.sets', { n: 1 }), '1 série');
    assert.equal(fr.t('common.sets', { n: 2 }), '2 séries');
    assert.equal(en.t('common.sets', { n: 0 }), '0 sets');
    assert.equal(en.t('common.sets', { n: 1 }), '1 set');
    assert.equal(en.t('common.sets', { n: 12 }), '12 sets');
    assert.equal(fr.t('common.sessions', { n: 1000000 }), '1 000 000 séances', 'forme many du français : repli sur other');
    assert.equal(en.t('common.sessions', { n: 1032 }), '1,032 workouts');
    assert.equal(fr.t('common.fieldNumBetween', { label: 'Charge', min: 0.25, max: 500, unit: ' kg' }), 'Charge : entre 0,25 et 500 kg');
    assert.equal(en.t('common.fieldNumBetween', { label: 'Weight', min: 0.25, max: 500, unit: ' lbs' }), 'Weight: between 0.25 and 500 lbs');
    assert.equal(en.t('common.today'), 'Today');
    assert.equal(en.t('clé.absente'), 'clé.absente', 'clé absente partout : la clé, visible en test');
    // Clé absente en anglais : le français (jamais un trou à l'écran)
    en.I18N.fr['test.seulFr'] = 'Seulement en français';
    assert.equal(en.t('test.seulFr'), 'Seulement en français');
    assert.equal(fr.tIn('en', 'common.cancel'), 'Cancel');
    assert.equal(en.t('common.spokenMinSec', { n: 1, s: 30 }), '1 minute 30');
    assert.equal(en.t('common.spokenSeconds', { n: 45 }), '45 seconds');
    // Variable sans valeur : laissée telle quelle (se voit), jamais « undefined »
    assert.equal(en.t('common.sets', {}), '{n} sets');
  });

  test('langue : chaque dictionnaire chargé par index.html avant util.js, mis en cache par sw.js ; site du coach dans les deux langues', () => {
    const html = read('index.html'), sw = read('sw.js'), coach = read('coach-web/index.html');
    const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
    const util = srcs.indexOf('js/core/util.js');
    for (const f of FILES) {
      assert.ok(srcs.includes(f), `${f} absent d'index.html`);
      assert.ok(srcs.indexOf(f) < util, `${f} chargé après util.js`);
      assert.ok(sw.includes(`'/${f}'`), `${f} absent du cache de sw.js`);
    }
    assert.ok(srcs.indexOf('js/core/i18n.js') < Math.min(...FILES.slice(1).map(f => srcs.indexOf(f))), 'i18n.js avant les dictionnaires');
    assert.match(coach, /<html lang="fr">/);
    assert.doesNotMatch(coach, /data-lang-lock/, 'site du coach : langue du navigateur, jamais fixée');
    const csrcs = [...coach.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
    // Fiches « Comment faire » (howto-*) : lues par js/data/exercise-howto.js seul, que le site ne charge pas
    assert.ok(!csrcs.includes('../js/data/exercise-howto.js'));
    const siteFiles = FILES.filter(f => !/\/howto-\d+\.js$/.test(f));
    for (const f of siteFiles) assert.ok(csrcs.indexOf(`../${f}`) >= 0 && csrcs.indexOf(`../${f}`) < csrcs.indexOf('../js/core/util.js'), `site du coach : ${f}`);
    assert.ok(csrcs.indexOf('../js/core/i18n.js') < Math.min(...siteFiles.slice(1).map(f => csrcs.indexOf(`../${f}`))), 'site du coach : i18n.js avant les dictionnaires');
    for (const f of FILES.filter(f => !siteFiles.includes(f))) assert.ok(!csrcs.includes(`../${f}`), `site du coach : ${f} inutile`);
  });

  // Site du coach embarqué dans l'app (mode grand écran iPad, cadre isolé) : la langue de l'app arrive avec la session
  // (message mdlf-coach-session, champ lang) et devient la langue fixe de la page avant le chargement d'i18n.js
  test('langue : site du coach embarqué, langue de l\'app reçue avec la session (bridge-start.js)', () => {
    const frame = (lang, languages = ['fr-FR']) => {
      const listeners = [], loaded = [], appWin = { postMessage() {} };
      const html = { dataset: {}, lang: 'fr', classList: { add() {} } };
      const box = { console, Intl, navigator: { languages, language: languages[0] },
        addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
        location: { ancestorOrigins: ['capacitor://localhost'] },
        get localStorage() { throw new Error('origine opaque'); },
        document: { documentElement: html, body: { appendChild: el => loaded.push(el.src) }, createElement: () => ({}),
          getElementById: () => ({ content: { querySelectorAll: () => FILES.map(f => ({ getAttribute: () => f })) } }) } };
      box.window = box; box.parent = appWin;
      const c = vm.createContext(box);
      vm.runInContext(read('coach-embed/bridge-start.js'), c);
      const msg = { type: 'mdlf-coach-session', session: { access_token: 'faux-a', refresh_token: 'faux-r' } };
      if (lang !== undefined) msg.lang = lang;
      listeners.forEach(fn => fn({ data: msg, source: appWin }));
      for (const f of loaded) vm.runInContext(read(f), c, { filename: f });
      return vm.runInContext('({ LANG, LOCALE })', c);
    };
    assert.equal(frame('en').LANG, 'en', 'app en anglais, appareil en français : la page en anglais');
    assert.equal(frame('fr', ['en-US']).LANG, 'fr', 'app en français, appareil en anglais : la page en français');
    assert.equal(frame(undefined, ['en-US']).LANG, 'en', 'sans langue reçue (app d\'avant) : langue de l\'appareil');
    assert.equal(frame('de', ['en-US']).LANG, 'en', 'langue inconnue ignorée : celle de l\'appareil');
  });
}
