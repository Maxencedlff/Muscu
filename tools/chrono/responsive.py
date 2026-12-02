"""Responsive : chaque écran de MDLF Training en largeur 320, 375, 430, iPad portrait et iPad paysage.

Signale, écran par écran et largeur par largeur :
- le défilement horizontal de la page (contenu plus large que l'écran) ;
- les éléments hors de l'écran : la partie visible d'un élément (coupée par ses parents qui masquent ou font
  défiler leur contenu, comme un carrousel) qui dépasse à gauche ou à droite ; seul le plus haut élément fautif
  d'une branche est cité ;
- les textes coupés : analyse de verif_ui (/mnt/c/Users/maxde/verif-ui/ux.js, la même que `verif_ui --ux`, non
  recopiée ici) : points de suspension ou texte limité à N lignes qui dépasse réellement.
verif_ui ne visite qu'une adresse ; ce contrôle ouvre les écrans de l'app un par un (catalogue
tools/chrono/ecrans.py), avec la même session préparée et le faux serveur que tools/chrono/chrono.py, jamais la prod.

Usage (dans le dépôt) :
  python3 tools/chrono/responsive.py                         # 5 largeurs, tous les écrans
  python3 tools/chrono/responsive.py --largeurs 320,iPad\\ paysage --seulement nutrition,stats
Sortie : /tmp/ppl-responsive/<date>/responsive.md (+ .json et une capture par écran fautif). Code 1 si un
problème est trouvé.
"""
import argparse
import datetime
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import appli
from chrono import VIDER_FEUILLES
from ecrans import ECRANS, RACINES

VERIF_UI = Path(os.environ.get('VERIF_UI', '/mnt/c/Users/maxde/verif-ui'))

HORS_ECRAN_JS = r"""() => {
  const W = document.documentElement.clientWidth;
  const hscroll = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const vis = el => { const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05
    && !el.closest('[aria-hidden=true],[inert],.visually-hidden'); };
  const nom = el => { const t = (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const c = el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : ''; return `${el.tagName.toLowerCase()}${c}${t ? ` « ${t} »` : ''}`; };
  // Partie visible : la boîte coupée par chaque parent qui ne laisse pas déborder (overflow ≠ visible) ; un parent
  // fixe ou collant arrête la remontée vers la page (il est placé par rapport à l'écran)
  const visible = el => {
    let r = el.getBoundingClientRect(), l = r.left, rt = r.right;
    if (r.width < 1 || r.height < 1) return null;
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.overflowX !== 'visible' || s.overflow === 'hidden' || s.contain.includes('paint')) {
        const c = n.getBoundingClientRect(); l = Math.max(l, c.left); rt = Math.min(rt, c.right);
        if (rt - l < 1) return null;
      }
      if (s.position === 'fixed') break;
    }
    return { l, rt };
  };
  const fautifs = [];
  const parcourir = el => {
    if (!vis(el) || el.matches('svg *')) return;
    const v = visible(el);
    if (v && (v.l < -1 || v.rt > W + 1)) { fautifs.push(`${nom(el)} (${Math.round(v.l)} → ${Math.round(v.rt)} px, écran ${W})`); return; }
    for (const c of el.children) parcourir(c);
  };
  for (const root of [document.querySelector('#app'), document.querySelector('.tabbar'),
                      ...document.querySelectorAll('.ios-dialog, .sheet-root, .sess-sheet')].filter(Boolean)) parcourir(root);
  return { hscroll: hscroll > W + 1 ? hscroll : 0, horsEcran: [...new Set(fautifs)].slice(0, 8) };
}"""


def ouvrir(page, e):
    if e.route is None:
        page.evaluate(f"() => {{ {VIDER_FEUILLES} {e.avant}; __chrono.aller('{e.onglet}', ['{RACINES[e.onglet]}']);"
                      f" switchTab('{e.onglet}'); }}")
    else:
        pile = e.pile or f"['{RACINES[e.onglet]}']"
        page.evaluate(f"() => {{ {VIDER_FEUILLES} {e.avant}; __chrono.aller('{e.onglet}', {pile}); navigate({e.route}); }}")
    appli.fx.settle(page)
    page.evaluate('() => { scrollTo(0, 0); }')
    appli.fx.settle(page)


def controler(page, ux_js):
    o = page.evaluate(HORS_ECRAN_JS)
    ux = page.evaluate(ux_js, {'cibleMini': 44, 'exemples': 6, 'locale': None})
    o['coupes'] = [c for c in ux['constats'] if c.startswith('textes coupés')]
    return o


def problemes(o):
    out = []
    if o['hscroll']:
        out.append(f"défilement horizontal (page de {o['hscroll']} px)")
    out += [f'hors de l\'écran : {x}' for x in o['horsEcran']]
    out += o['coupes']
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--largeurs', default=','.join(appli.LARGEURS), help=f"parmi {', '.join(appli.LARGEURS)}")
    ap.add_argument('--seulement', help="noms d'écrans séparés par des virgules")
    ap.add_argument('--sortie', help='dossier du rapport (défaut /tmp/ppl-responsive/<date>)')
    a = ap.parse_args()
    largeurs = [x.strip() for x in a.largeurs.split(',') if x.strip()]
    inconnues = [x for x in largeurs if x not in appli.LARGEURS]
    if inconnues:
        sys.exit(f"Largeur inconnue : {', '.join(inconnues)} ; connues : {', '.join(appli.LARGEURS)}")
    if not (VERIF_UI / 'ux.js').exists():
        sys.exit(f'{VERIF_UI}/ux.js introuvable (dépôt Maxencedlff/verif-ui ; VERIF_UI=<dossier> pour un autre endroit)')
    ux_js = (VERIF_UI / 'ux.js').read_text(encoding='utf-8')
    seul = {x.strip() for x in (a.seulement or '').split(',') if x.strip()}
    sortie = Path(a.sortie or f"/tmp/ppl-responsive/{datetime.datetime.now():%Y%m%d-%H%M%S}")
    sortie.mkdir(parents=True, exist_ok=True)

    appli.sans_fenetre()
    from playwright.sync_api import sync_playwright
    resultats, bloquees = [], set()
    with appli.verrou(), appli.serveur() as url, sync_playwright() as p:
        browser = p.webkit.launch()
        try:
            for larg in largeurs:   # un contexte à la fois : un navigateur, une page ouverte
                with appli.session_app(browser, url, larg, p) as (page, bl):
                    for e in ECRANS:
                        if seul and e.nom not in seul:
                            continue
                        err0 = len(page.errors)
                        try:
                            ouvrir(page, e)
                            pb = problemes(controler(page, ux_js))
                            vue = page.evaluate('() => window.view')
                        except Exception as ex:  # noqa: BLE001 -- écran inaccessible : noté, le tour continue
                            pb, vue = [f'écran inaccessible : {str(ex).splitlines()[0][:140]}'], None
                        if page.errors[err0:]:
                            pb.append(f'erreur JS : {page.errors[err0][:140]}')
                        cap = None
                        if pb:
                            cap = sortie / f"{larg.replace(' ', '_')}-{e.nom}.png"
                            try:
                                page.screenshot(path=str(cap))
                            except Exception:  # noqa: BLE001 -- capture manquée : le rapport reste
                                cap = None
                        resultats.append({'ecran': e.nom, 'largeur': larg, 'vue': vue, 'problemes': pb,
                                          'capture': str(cap) if cap else None})
                        if pb:
                            print(f'  {larg:13} {e.nom:20} ' + ' | '.join(pb), flush=True)
                    bloquees |= set(bl)
        finally:
            browser.close()

    fautifs = [r for r in resultats if r['problemes']]
    md = [f"# Responsive MDLF Training ({datetime.datetime.now():%Y-%m-%d %H:%M}, {len(resultats)} écrans × largeurs contrôlés)", '',
          f"Largeurs : {', '.join(largeurs)}. Textes coupés : analyse de verif_ui (ux.js). Requêtes hors local coupées : {len(bloquees)}.", '']
    if not fautifs:
        md.append('Aucun problème trouvé.')
    else:
        md += ['| Écran | Largeur | Problèmes |', '|---|---|---|']
        for r in sorted(fautifs, key=lambda r: (r['ecran'], largeurs.index(r['largeur']))):
            md.append(f"| {r['ecran']} | {r['largeur']} | {'<br>'.join(x.replace('|', '/') for x in r['problemes'])} |")
    (sortie / 'responsive.md').write_text('\n'.join(md) + '\n', encoding='utf-8')
    (sortie / 'responsive.json').write_text(json.dumps({'resultats': resultats, 'bloquees': sorted(bloquees)}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('\n'.join(md))
    print(f'\nRapport : {sortie}/responsive.md')
    return 1 if fautifs else 0


if __name__ == '__main__':
    sys.exit(main())
