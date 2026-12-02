"""Chrono : temps de changement de chaque écran et des actions clés de MDLF Training, comparé à une référence.

Mesure, en WebKit « iPhone 13 » sans fenêtre, le temps entre le geste et l'affichage stable :
- chaque écran de SCREENS (catalogue tools/chrono/ecrans.py ; un écran de l'app absent du catalogue est
  signalé « non mesuré ») : départ = appel de navigate() (ce que fait le toucher d'un bouton), ou switchTab()
  pour la racine d'un onglet ;
- les actions clés, par un vrai toucher (départ = touchstart) : démarrer une séance, valider une série, ouvrir
  une fiche d'exercice, ouvrir le coach, ouvrir l'import, ouvrir la nutrition.
« dont JS » : durée de l'appel navigate() / switchTab() lui-même (écrans seulement) ; le reste est le dessin.
Fin = premier instant où l'app est au repos (tests/fixtures.py, IDLE_TRACKER : plus de minuterie courte, de
réseau simulé, de promesse lente ni d'animation, et deux images dessinées). WebKit sans fenêtre dessine en logiciel :
une image prend 15 à 250 ms selon ce que l'écran affiche, donc les temps dépendent du PC (et de sa charge) et se
comparent entre versions sur la même machine, pas à un vrai iPhone.
Animations accélérées comme dans les tests (le coût mesuré est celui du code) ; --animations-reelles les garde.

Médiane de 5 passages (--passages). Le 1er passage (cache froid de l'écran) est noté à part, pas comparé.
Une seule session pour tout (données, compte coach du faux serveur, cache HTTP), jamais la prod.

Comparaison à tools/chrono/reference.json : signalé si la médiane dépasse 300 ms (--plafond), ou si elle est
plus lente que la référence de plus de 30 % (--ecart) ET d'au moins 30 ms (--marge-min : une image dessinée de
plus ou de moins n'est que du bruit de mesure). Code de sortie 1 si un écran ou une action est signalé, ou si un écran de l'app
n'est pas mesuré.

Usage (dans le dépôt) :
  python3 tools/chrono/chrono.py                       # mesure + compare ; tableau dans /tmp/ppl-chrono/<date>/
  python3 tools/chrono/chrono.py --enregistrer         # mesure et réécrit la référence (après un changement voulu)
  python3 tools/chrono/chrono.py --seulement nutrition,coach-student --passages 3
Tests de la logique (sans navigateur) : python3 -m unittest tools/chrono/test_chrono.py
"""
import argparse
import datetime
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import appli
from ecrans import ECRANS, RACINES

ICI = Path(__file__).resolve().parent
REFERENCE = ICI / 'reference.json'
APPAREIL = 'iPhone 13'
VIDER_FEUILLES = ("document.querySelectorAll('.ios-dialog, .sheet-root, .sess-sheet').forEach(e => e.remove());"
                  " if (typeof closeBodyTip === 'function') closeBodyTip();")


# ─────────────────────────────────────────────────────────────
#  Logique pure (testée par test_chrono.py)
# ─────────────────────────────────────────────────────────────
def mediane(valeurs):
    v = [x for x in valeurs if x is not None]
    return round(statistics.median(v), 1) if v else None


def juger(med, ref, plafond=300, ecart=0.30, marge_min=30):
    """Signaux d'une mesure : liste vide si tout va bien."""
    if med is None:
        return ['jamais au repos']
    out = []
    if med > plafond:
        out.append(f'> {plafond} ms')
    if ref is not None and med > ref * (1 + ecart) and med - ref >= marge_min:
        out.append(f'+{round(100 * (med / ref - 1)) if ref else "∞"} % vs référence')
    return out


def tableau_md(lignes, meta, non_mesures):
    """Tableau Markdown, le plus lent d'abord."""
    t = [f"# Chrono MDLF Training ({meta['date']}, {meta['commit']}, {meta['appareil']}, médiane de {meta['passages']})", '',
         (f"Signalé : médiane > {meta['plafond']} ms, ou plus lente que la référence de plus de {round(meta['ecart'] * 100)} % "
         f"(et d'au moins {meta['marge_min']} ms). Requêtes hors local coupées : {meta['bloquees']}."), '',
         '| Écran ou action | Type | 1er passage (ms) | Médiane (ms) | dont JS (ms) | Référence (ms) | Signal |', '|---|---|---:|---:|---:|---:|---|']
    for l in sorted(lignes, key=lambda x: -(x['mediane'] if x['mediane'] is not None else 1e9)):
        f = lambda v: '' if v is None else f'{v:.0f}'
        sig = ', '.join(l['signaux'] + ([f"vu : {l['vue']}"] if l.get('vue_autre') else []) + ([f"{l['erreurs']} erreur(s) JS"] if l['erreurs'] else []))
        t.append(f"| {l['nom']} | {l['type']} | {f(l['premier'])} | {f(l['mediane'])} | {f(l.get('js'))} | {f(l['reference'])} | {sig} |")
    if non_mesures:
        t += ['', f"**Écrans de l'app sans entrée dans tools/chrono/ecrans.py (non mesurés)** : {', '.join(non_mesures)}"]
    return '\n'.join(t) + '\n'


# ─────────────────────────────────────────────────────────────
#  Mesures dans la page
# ─────────────────────────────────────────────────────────────
def _js_mesure(action):
    # js : durée de l'appel lui-même (rendu en JavaScript) ; le reste est le dessin et ce que l'écran lance ensuite
    return (f"async () => {{ const t0 = performance.now(); {action}; const js = performance.now() - t0;"
            f" return {{ ...(await __chrono.repos(t0)), js }}; }}")


def mesurer_ecran(page, e):
    """Un passage : départ placé (non mesuré), puis navigation mesurée. Rend {ms, vue}."""
    if e.route is None:   # racine d'onglet : toucher de la barre depuis un autre onglet
        autre = 'history' if e.onglet == 'train' else 'train'
        page.evaluate(f"() => {{ {VIDER_FEUILLES} {e.avant}; __chrono.aller('{e.onglet}', ['{RACINES[e.onglet]}']);"
                      f" __chrono.aller('{autre}', ['{RACINES[autre]}']); }}")
        appli.fx.settle(page)
        r = page.evaluate(_js_mesure(f"switchTab('{e.onglet}')"))
    else:
        pile = e.pile or f"['{RACINES[e.onglet]}']"
        page.evaluate(f"() => {{ {VIDER_FEUILLES} {e.avant}; __chrono.aller('{e.onglet}', {pile}); }}")
        appli.fx.settle(page)
        r = page.evaluate(_js_mesure(f"navigate({e.route})"))
    if e.apres:
        page.evaluate(f'() => {{ {e.apres}; }}')
    appli.fx.settle(page)
    return r


def _toucher(page, sel):
    page.evaluate('() => { __chrono.t0 = 0; }')
    page.locator(sel).filter(visible=True).first.tap(timeout=8000, no_wait_after=True)
    r = page.evaluate('async () => __chrono.t0 ? await __chrono.repos(__chrono.t0) : { ms: null, vue: window.view, pourquoi: "aucun toucher reçu" }')
    appli.fx.settle(page)
    return r


def _placer(page, js):
    page.evaluate(f'() => {{ {VIDER_FEUILLES} {js}; }}')
    appli.fx.settle(page)


def action_demarrer(page, i):
    _placer(page, "if (activeSession) endSession(); __chrono.aller('train', ['dashboard'])")
    r = _toucher(page, '.view.dashboard [data-action="start-session"]')
    _placer(page, "if (activeSession) endSession(); __chrono.aller('train', ['dashboard'])")
    return r


def action_valider(page, i):
    # Une séance pour les 5 passages : à chaque passage, la 1re série de l'exercice suivant (repos coupé avant)
    _placer(page, "if (!activeSession) startSession('push'); stopRest(); restMinimized = false; closeSessSheets();"
                  " __chrono.aller('train', ['dashboard', 'session'])")
    sel = f'.view.session [data-action="set-reps"][data-ei="{i}"][data-si="0"]'
    page.locator(sel).first.fill('8')
    appli.fx.settle(page)
    return _toucher(page, f'.view.session [data-action="validate-set"][data-ei="{i}"][data-si="0"]')


def action_fiche(page, i):
    _placer(page, "__chrono.aller('program', ['my-programmes', 'library'])")
    return _toucher(page, '.view.library [data-action="open-library-ex"]')


def action_coach(page, i):
    _placer(page, "__chrono.aller('friends', ['friends']); __chrono.aller('train', ['dashboard'])")
    return _toucher(page, '.tabbar [data-tab="friends"]')


def action_import(page, i):
    _placer(page, "__chrono.aller('program', ['my-programmes', 'prog-add'])")
    return _toucher(page, '.prog-add__import')


def action_nutrition(page, i):
    _placer(page, "__chrono.aller('train', ['dashboard'])")
    return _toucher(page, '.diet-home__open')


ACTIONS = [('démarrer une séance', action_demarrer), ('valider une série', action_valider),
           ("ouvrir une fiche d'exercice", action_fiche), ('ouvrir le coach', action_coach),
           ("ouvrir l'import", action_import), ('ouvrir la nutrition', action_nutrition)]
FIN_ACTIONS = "if (activeSession) endSession(); __chrono.aller('train', ['dashboard'])"


def serie(page, nom, typ, attendu, un_passage, n):
    """n passages d'une mesure ; erreurs comptées, une exception n'arrête pas le tour."""
    vals, js, vues, err0, why = [], [], [], len(page.errors), ''
    for i in range(n):
        try:
            r = un_passage(i)
        except Exception as ex:  # noqa: BLE001 -- écran ou bouton inaccessible : noté, le tour continue
            r = {'ms': None, 'vue': None, 'pourquoi': str(ex).splitlines()[0][:160]}
        vals.append(None if r['ms'] is None else round(r['ms'], 1))
        js.append(round(r['js'], 1) if r.get('js') is not None else None)
        vues.append(r.get('vue'))
        why = why or r.get('pourquoi', '')
    vue = max(set(vues), key=vues.count) if vues else None
    return {'nom': nom, 'type': typ, 'passages': vals, 'premier': vals[0] if vals else None, 'mediane': mediane(vals[1:] or vals),
            'js': mediane(js[1:] or js),
            'vue': vue, 'vue_autre': bool(attendu and vue != attendu), 'erreurs': len(page.errors) - err0,
            'pourquoi': why}


def commit_courant():
    try:
        return subprocess.run(['git', '-C', str(appli.DEPOT), 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True, check=False).stdout.strip()
    except OSError:
        return '?'


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--passages', type=int, default=5)
    ap.add_argument('--seulement', help='noms d\'écrans ou d\'actions séparés par des virgules')
    ap.add_argument('--sans-actions', action='store_true', help='écrans seulement')
    ap.add_argument('--enregistrer', action='store_true', help='réécrit tools/chrono/reference.json avec cette mesure')
    ap.add_argument('--reference', default=str(REFERENCE))
    ap.add_argument('--plafond', type=float, default=300)
    ap.add_argument('--ecart', type=float, default=0.30)
    ap.add_argument('--marge-min', type=float, default=30)
    ap.add_argument('--animations-reelles', action='store_true')
    ap.add_argument('--sortie', help='dossier du tableau (défaut /tmp/ppl-chrono/<date>)')
    a = ap.parse_args()
    seul = {x.strip() for x in (a.seulement or '').split(',') if x.strip()}
    # Médiane sur les passages 2 à n (le 1er est le cache froid) : il en faut au moins 2
    n = max(1, a.passages) + 1
    sortie = Path(a.sortie or f"/tmp/ppl-chrono/{datetime.datetime.now():%Y%m%d-%H%M%S}")
    sortie.mkdir(parents=True, exist_ok=True)
    try:
        ref = json.loads(Path(a.reference).read_text(encoding='utf-8'))['mesures']
    except (OSError, ValueError, KeyError):
        ref = {}
        print(f'Pas de référence lisible ({a.reference}) : mesure sans comparaison.', flush=True)

    appli.sans_fenetre()
    from playwright.sync_api import sync_playwright
    lignes, non_mesures, bloquees = [], [], []
    t_debut = time.time()
    with appli.verrou(), appli.serveur() as url, sync_playwright() as p:
        browser = p.webkit.launch()
        try:
            with appli.session_app(browser, url, APPAREIL, p, animations_reelles=a.animations_reelles) as (page, bl):
                connus = page.evaluate('() => [...SCREENS.keys()]')
                catalogue = {e.nom for e in ECRANS}
                non_mesures = sorted(set(connus) - catalogue)
                perimes = sorted(catalogue - set(connus))
                if perimes:
                    sys.exit(f'tools/chrono/ecrans.py : écrans qui n\'existent plus dans l\'app : {", ".join(perimes)}')
                for e in ECRANS:
                    if seul and e.nom not in seul:
                        continue
                    l = serie(page, e.nom, 'écran', e.nom, lambda i, e=e: mesurer_ecran(page, e), n)
                    print(f"  {e.nom:22} médiane {l['mediane']} ms {l['passages']}{'  ' + l['pourquoi'] if l['pourquoi'] else ''}", flush=True)
                    lignes.append(l)
                if not a.sans_actions:
                    for nom, fn in ACTIONS:
                        if seul and nom not in seul:
                            continue
                        l = serie(page, nom, 'action', None, lambda i, fn=fn: fn(page, i), n)
                        print(f"  {nom:22} médiane {l['mediane']} ms {l['passages']}{'  ' + l['pourquoi'] if l['pourquoi'] else ''}", flush=True)
                        lignes.append(l)
                    appli.fx.settle(page)
                    page.evaluate(f'() => {{ {FIN_ACTIONS}; }}')
                bloquees = list(bl)
        finally:
            browser.close()

    for l in lignes:
        l['reference'] = ref.get(l['nom'])
        l['signaux'] = juger(l['mediane'], l['reference'], a.plafond, a.ecart, a.marge_min)
    meta = {'date': f'{datetime.datetime.now():%Y-%m-%d %H:%M}', 'commit': commit_courant(), 'appareil': f'WebKit {APPAREIL}',
            'passages': n - 1, 'plafond': a.plafond, 'ecart': a.ecart, 'marge_min': a.marge_min, 'bloquees': len(bloquees),
            'duree_s': round(time.time() - t_debut)}
    (sortie / 'chrono.json').write_text(json.dumps({'meta': meta, 'mesures': lignes, 'non_mesures': non_mesures,
                                                    'bloquees': sorted(set(bloquees))}, ensure_ascii=False, indent=1), encoding='utf-8')
    md = tableau_md(lignes, meta, non_mesures)
    (sortie / 'chrono.md').write_text(md, encoding='utf-8')
    print('\n' + md)
    print(f'Tableau : {sortie}/chrono.md (et chrono.json), {meta["duree_s"]} s.')
    if a.enregistrer:
        anc = {}
        with_ref = Path(a.reference)
        if seul and with_ref.exists():   # mesure partielle : les autres valeurs de la référence sont gardées
            anc = json.loads(with_ref.read_text(encoding='utf-8')).get('mesures', {})
        anc.update({l['nom']: l['mediane'] for l in lignes if l['mediane'] is not None})
        with_ref.write_text(json.dumps({'meta': {k: meta[k] for k in ('date', 'commit', 'appareil', 'passages')},
                                        'mesures': dict(sorted(anc.items()))}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(f'Référence réécrite : {with_ref}')
        return 0
    signales = [l['nom'] for l in lignes if l['signaux']]
    if signales or non_mesures:
        print(f"SIGNALÉ : {', '.join(signales) or 'aucun écran lent'}" + (f" ; non mesurés : {', '.join(non_mesures)}" if non_mesures else ''))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
