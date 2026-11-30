"""Appli web du coach : aperçu de la liste de courses d'un plan (docs/COACH_WEB.md, « Plans diète », Liste de courses).

Chromium, Firefox, WebKit × 1440 et 820 px (tactile) × sombre, clair : bouton « Liste de courses » de l'éditeur, une
semaine du lundi au dimanche avec les règles de l'app (js/data/shopping.js : 9 pots de skyr, patate douce en Fruits et
légumes), plan entraînement / repos avec séances par semaine (− et +), « Copier la liste » (texte de l'app), rien
d'écrit sur le compte, CSP, aucune erreur, cibles de 44 px. Captures : $PPL_SCRATCH/shots/coach-web-courses/.
`PPL_ENGINES=chromium` pour un seul moteur.
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from test_coach_web import check  # noqa: E402
from test_coach_web_v4 import wait_js, go, tap, common  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,firefox,webkit').split(',') if e]
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-courses')


def nb(v):
    return (v or '').replace(' ', ' ').replace(' ', ' ')


def case(browser, url, engine, w, h, touch, theme):
    tag = f'{engine} {w}px {theme}'
    ctx, page = open_desk(browser, url, width=w, height=h, theme=theme, touch=touch, v4=True, diete=True)
    try:
        go(page, '#/plans-diete/d_seche', '.dt-it')
        tap(page, '[data-dt="shop"]', touch)
        page.wait_for_selector('dialog.shop-dlg[open] .shop-list .row')
        txt = nb(page.locator('dialog.shop-dlg').inner_text())
        check('Liste de courses · Sèche' in txt, f'{tag} : titre')
        check('Skyr' in txt and '9 pots' in txt, f'{tag} : skyr 150 g × 7 = 9 pots')
        heads = [nb(x) for x in page.locator('dialog.shop-dlg .gh span:first-child').all_inner_texts()]
        check(heads[0] == 'Fruits et légumes' and 'Crémerie' in heads, f'{tag} : rayons {heads}')
        check('Patate douce' in nb(page.locator('dialog.shop-dlg ul').first.inner_text()), f'{tag} : patate douce en Fruits et légumes')
        check('kcal' not in txt, f'{tag} : aucune calorie')
        common(page, tag, theme)
        page.evaluate("() => { navigator.clipboard.writeText = async t => { window.__copied = t; }; }")
        tap(page, 'dialog.shop-dlg [data-shop="copy"]', touch)
        wait_js(page, "typeof window.__copied === 'string'")
        copied = nb(page.evaluate('window.__copied'))
        check(copied.startswith('Liste de courses (du lun. 23 nov. au dim. 29 nov.)') and 'Plan : Sèche' in copied and '- Skyr : 9 pots' in copied, f'{tag} : texte copié {copied[:120]!r}')
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
        # Capture après les vérifications : WebKit pose une feuille de style en ligne pour la prise de vue (refusée par la CSP)
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f'{engine}-{w}-{theme}.png'))
        tap(page, 'dialog.shop-dlg [data-shop="close"]', touch)
        wait_js(page, "!document.querySelector('dialog.shop-dlg')")
        check(not (page.evaluate('window.__sb.docWrites') or []), f'{tag} : rien écrit sur le compte')
    finally:
        ctx.close()


def seances(browser, url, engine):
    tag = f'{engine} séances'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme='light', v4=True, diete=True)
    try:
        go(page, '#/plans-diete/d_seche', '.dt-it')
        page.click('[data-dt="mode"][data-v="session"]')
        wait_js(page, "dt.draft.days && dt.draft.days.mode === 'session'")
        page.click('[data-dt="shop"]')
        page.wait_for_selector('dialog.shop-dlg[open] .shop-train')
        check(page.locator('dialog.shop-dlg .shop-train b').inner_text() == '4', f'{tag} : 4 séances d\'office')
        page.click('dialog.shop-dlg [data-shop="plus"]')
        check(page.locator('dialog.shop-dlg .shop-train b').inner_text() == '5', f'{tag} : une de plus')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
        page.screenshot(path=os.path.join(SHOTS, f'{engine}-seances.png'))
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    for w, h, touch in [(1440, 900, False), (820, 1180, True)]:
                        case(browser, url, engine, w, h, touch, theme)
                        print(f'ok  {engine} {w}px {theme}')
                seances(browser, url, engine)
                print(f'ok  {engine} séances')
            except Exception:
                traceback.print_exc()
                sys.exit(1)
            finally:
                browser.close()
    print('Liste de courses de l\'appli web du coach : OK')


if __name__ == '__main__':
    main()
