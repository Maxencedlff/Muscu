"""Relevé de TOUS les écrans de l'app en anglais (docs/ANGLAIS.md, vague 4) : chaque route connue du routeur
(js/ui/router.js et les SCREENS.set des écrans), ouverte téléphone en anglais (en-US), iPhone 13 WebKit, sombre, avec
six mois de séances, un compte coach factice et deux élèves. Sur chacune : aucun texte français à l'écran ni dans les
noms lus par VoiceOver (mêmes mots témoins que tests/test_anglais.py), pas de défilement horizontal, aucune erreur JS.

Les écrans qui demandent un paramètre reçoivent une valeur réelle (fiche d'un exercice de la bibliothèque, élève,
sujet du guide…) ; une route qui ne s'ouvre pas dans ce contexte (feuille, écran du coach sans donnée) est signalée,
pas comptée en échec. Données de la personne (pseudos, noms d'aliments tapés) : aucune en français dans le jeu.
Captures : $PPL_SCRATCH/shots/lotanglais_tout/NN-<route>.png. Sortie : liste des textes français restants par écran.
Lancer : PPL_URL=http://localhost:8746/ PPL_DEV="iPhone 13" PPL_THEME=dark python3 tests/test_anglais_tout.py
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from test_anglais import donnees, FRENCH_LEFT_JS, NOW
from test_ecrans_recents import LAYOUT_JS

LOT = 'anglais_tout'
R = Results(LOT)
DEVICE = 'iPhone 13'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def routes():
    """Routes du routeur et des écrans, lues dans le code (une route ajoutée entre d'elle-même dans le relevé)."""
    names = set()
    for dp, _, fs in os.walk(os.path.join(ROOT, 'js')):
        for f in fs:
            if f.endswith('.js'):
                src = open(os.path.join(dp, f), encoding='utf-8').read()
                names |= set(re.findall(r"SCREENS\.set\('([a-z0-9-]+)'", src))
    router = open(os.path.join(ROOT, 'js/ui/router.js'), encoding='utf-8').read()
    m = re.search(r'const SCREENS = new Map\(\[(.*?)\]\);', router, re.S)
    if m:
        names |= set(re.findall(r"\['([a-z0-9-]+)'", m.group(1)))
    return sorted(names - {'session', 'summary'})   # séance et bilan : parcours de tests/test_anglais.py


# Paramètres réels des routes qui en demandent un (évalués dans la page)
PARAMS_JS = r"""() => {
  const lea = (typeof coach !== 'undefined' && coach.students && coach.students[0]) || null;
  const h = (data.history || [])[0] || null;
  return {
    'library-ex': 'Squat barre', 'stats-ex': h && h.exercises[0] ? (h.exercises[0].exId || h.exercises[0].name) : '',
    'stats-group': 'jambes', 'history-detail': h ? h.id : '', 'guide-topic': 'accueil', 'body-measure': 'waist',
    'coach-student': lea ? lea.student_id || lea.id || '' : '', 'editor': 'push', 'ex-edit': 'push:0', 'recap': '',
  };
}"""

PREPARE = """async () => {
    await accountSignInWith('apple', async () => 'add');
    await accountSaveProfile({ username: 'max' });
    await socialEnable(true);
    const me = __sb.meId();
    __sb.makeCoach(me);
    const day = 86400000, ss = [];
    for (let i = 0; i < 4; i++) ss.push({ id: 'z' + i, date: Date.now() - (i + 1) * 2 * day, duration: 50 * 60000, programme: 'ppl',
      category: 'push', label: 'Push', exercises: [{ name: 'Développé couché barre', sets: [{ weight: '60', reps: '8' }] }] });
    const zoe = __sb.addPerson({ username: 'zoe', avatar: '🐼', social: false, sessions: ss });
    const sam = __sb.addPerson({ username: 'sam', avatar: '🦊', sessions: ss });
    __sb.link(me, zoe, Date.now() - 20 * day);
    __sb.follow(me, sam, 'accepted');
    await socialRefresh(); await socialLoadFeed(''); await coachRefresh(); render();
}"""


def t_tout(bench, eng, dev, theme):
    if dev != DEVICE or eng != 'webkit' or theme != 'dark':
        R.skip(f'{dev} {theme} : relevé complet sur {DEVICE} WebKit sombre')
        return
    reste_total = {}
    with bench.frozen_page(NOW, 'webkit', DEVICE, theme, locale='en-US') as page:
        page.add_init_script('window.__fakeOpts = %s;' % json.dumps({}))
        page.add_init_script(FAKE_ACCOUNT)
        page.route(re.compile(r'^https?://(?!127\.0\.0\.1|localhost).*'), lambda route: route.abort())
        seed(page, theme, donnees(), extra={'ppl_welcome_seen': '1'})
        settle(page)
        page.evaluate(PREPARE)
        settle(page)
        params = page.evaluate(PARAMS_JS)
        n = 0
        for name in routes():
            n += 1
            route = f'{name}:{params[name]}' if params.get(name) else name
            try:
                page.evaluate("r => { document.querySelectorAll('.sheet-root, .sess-sheet, .ios-dialog').forEach(e => e.remove()); navigate(r); render(); }", route)
                settle(page)
            except Exception as e:
                R.skip(f'{route} : ne s\'ouvre pas ici ({str(e).splitlines()[0][:100]})')
                continue
            reste = page.evaluate(FRENCH_LEFT_JS)
            o = page.evaluate(LAYOUT_JS, {'sat': 0, 'sab': 0, 'maxw': 10_000, 'cible': 0})
            R.check(not reste, f'{route} : aucun texte français {reste}')
            R.check(not o['hscroll'], f'{route} : pas de défilement horizontal ({o["hscroll"]} px)')
            if reste:
                reste_total[route] = reste
            shot(page, LOT, f'{n:02d}-{name}')
        errs = [e for e in page.errors if 'mdlf-ota' not in e and 'ota.mdlf.app' not in e]
        R.check(not errs, f'aucune erreur JS {errs[:3]}')
    out = os.path.join(SHOTS, f'lot{LOT}', 'restes.json')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(reste_total, fh, ensure_ascii=False, indent=1)
    print(f'  {len(reste_total)} écran(s) avec du français : {out}', flush=True)


TESTS = [t_tout]

if __name__ == '__main__':
    run_main(R, TESTS, once=[])
