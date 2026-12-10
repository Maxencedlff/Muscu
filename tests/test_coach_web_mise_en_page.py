"""Site du coach, éditeur de Programme : mise en page des zones corrigées après le piège mise_en_page du 09/12/2026,
mesurées avec la règle du piège (tools/scripts-bugs/mesures.py), de 412 à 1 440 px, sombre et clair.

    python3 tests/test_coach_web_mise_en_page.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_mise_en_page.py

  - barre d'envoi d'un programme modifié (« Changements pas encore envoyés », « Brouillon enregistré », « Annuler les
    changements ») : l'état n'était plus qu'une colonne étroite et passait sous les boutons, de 412 à 820 px ;
  - réglages d'un exercice : « Normal / Pré-fatigue / Échauffement » débordait sur « Fourchette » à 1 280 et 1 440 px ;
  - connexion, écran du code reçu par e-mail : la carte sortait de l'écran à 320 px ;
  - plan diète, lignes d'aliment : nom sur une lettre par ligne et « g » sous « Équivalents » à 390 et 412 px ;
  - 320 px : « Nouveau programme pour hugo » hors de l'écran, nom du plan diète plus large que l'écran, en-tête et
    « Notifications coupées » d'une conversation écrasés sur une colonne, « Calories −1 % » sous « 1 788 kcal ».
Faux Supabase des tests (aucun réseau). Un navigateur à la fois, sans fenêtre.
"""
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools', 'scripts-bugs'))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk, COACH_EMAIL  # noqa: E402
from test_coach_web import check  # noqa: E402
from mesures import MESURE_JS  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
LARGEURS = (412, 820, 1280, 1440)
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-mise-en-page')


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, f'{name}.png'))


def case(browser, url, engine, width, theme):
    tag = f'{engine} {width} px {theme}'
    ctx, page = open_desk(browser, url, width=width, height=900, theme=theme, v4=True, touch=width < 900)
    try:
        lea = page.evaluate('window.__lea')
        page.evaluate(f"location.hash = '#/eleve/{lea}/programme'")
        page.wait_for_selector('.pg-row[data-k]')
        k = page.locator('.pg-row[data-k]').first.get_attribute('data-k')
        page.click(f'#pg-open-{k}')
        page.fill(f'#pg-cons-{k}', 'Pause de 2 secondes en bas')
        page.keyboard.press('Tab')
        page.wait_for_selector('.savebar.stick [data-pg="reset"]')
        page.wait_for_timeout(300)
        for zone in ('.savebar', f'.pg-row[data-k="{k}"] .pg-set'):
            page.locator(zone).first.scroll_into_view_if_needed()
            page.wait_for_timeout(150)
            constats = page.evaluate(MESURE_JS, {'dans': zone})
            shot(page, f'programme-{engine}-{width}-{theme}-{zone[:8].strip(".")}')
            check(not constats, f'{tag} : {zone} bien placé ({[c["cle"] + " " + c["detail"] for c in constats][:4]})')
    finally:
        ctx.close()


def case_login(browser, url, engine, width, theme):
    tag = f'{engine} connexion {width} px {theme}'
    ctx, page = open_desk(browser, url, width=width, height=640, theme=theme, login=False, touch=True)
    try:
        page.wait_for_selector('#login-email', timeout=20000)
        page.fill('#login-email', COACH_EMAIL)
        page.click('form[data-form="email"] button')
        page.wait_for_selector('#login-code')
        page.wait_for_timeout(300)
        sw = page.evaluate('document.scrollingElement.scrollWidth')
        constats = page.evaluate(MESURE_JS, {'dans': '.login'})
        shot(page, f'connexion-{engine}-{width}-{theme}')
        check(sw <= width and not constats, f'{tag} : carte dans l\'écran ({sw} px ; {[c["cle"] + " " + c["detail"] for c in constats][:4]})')
    finally:
        ctx.close()


def case_diete(browser, url, engine, width, theme):
    tag = f'{engine} plan diète {width} px {theme}'
    ctx, page = open_desk(browser, url, width=width, height=900, theme=theme, touch=True, v4=True, diete=True)
    try:
        page.evaluate("location.hash = '#/plans-diete'")
        page.wait_for_selector('.dt-pl-a')
        page.locator('.dt-pl-a').first.click()
        page.wait_for_selector('.dt-it')
        page.wait_for_timeout(300)
        constats = []
        for i in range(min(page.locator('.dt-it').count(), 4)):
            page.locator('.dt-it').nth(i).scroll_into_view_if_needed()
            constats += [c['cle'] + ' ' + c['detail'] for c in page.evaluate(MESURE_JS, {'dans': '.dt-it'})]
        shot(page, f'diete-{engine}-{width}-{theme}')
        check(not constats, f'{tag} : lignes d\'aliment bien placées ({sorted(set(constats))[:4]})')
    finally:
        ctx.close()


def zone_ok(page, tag, zone):
    """Chaque élément de la zone au milieu de l'écran, mesuré avec la règle du piège ; la page ne défile pas de côté."""
    page.wait_for_selector(zone)
    page.wait_for_timeout(300)
    constats = []
    for i in range(min(page.locator(zone).count(), 6)):
        page.locator(zone).nth(i).evaluate("e => e.scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(100)
        constats += [c['cle'] + ' ' + c['detail'] for c in page.evaluate(MESURE_JS, {'dans': zone})]
    sw = page.evaluate('document.scrollingElement.scrollWidth - innerWidth')
    check(not constats and sw <= 0, f'{tag} : {zone} bien placé (page {sw:+} px ; {sorted(set(constats))[:4]})')


def case_320(browser, url, engine, theme):
    tag = f'{engine} 320 px {theme}'
    ctx, page = open_desk(browser, url, width=320, height=700, theme=theme, touch=True, v4=True, diete=True)
    try:
        hugo = page.evaluate("window.__sb.co.links.find(l => window.__sb.profiles[l.student]?.username === 'hugo').student")
        tom, lea = page.evaluate('[window.__students[1], window.__lea]')
        for route, zone in ((f'#/eleve/{hugo}/programme', '.empty'), (f'#/messages/{tom}', '.chat-h, .chat-off'),
                            (f'#/eleve/{lea}/nutrition', 'section[aria-labelledby="h-nt-av"] .row')):
            page.evaluate(f'location.hash = {route!r}')
            zone_ok(page, f'{tag} {route.split("/")[-1]}', zone)
            shot(page, f'320-{engine}-{theme}-{route.split("/")[-1]}')
        page.evaluate("location.hash = '#/plans-diete'")
        page.wait_for_selector('.dt-pl-a')
        page.locator('.dt-pl-a').first.click()
        zone_ok(page, f'{tag} plan diète', '.dt-head')
        shot(page, f'320-{engine}-{theme}-plan')
    finally:
        ctx.close()


def main():
    with static_server() as url, sync_playwright() as pw:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    for width in (320, 375):
                        case_login(browser, url, engine, width, theme)
                    for width in LARGEURS:
                        case(browser, url, engine, width, theme)
                    for width in (390, 412):
                        case_diete(browser, url, engine, width, theme)
                    case_320(browser, url, engine, theme)
                print(f'  ok    {engine}', flush=True)
            except Exception:
                traceback.print_exc()
                raise
            finally:
                browser.close()
    print(f'Site coach, mise en page du Programme : OK ({", ".join(ENGINES)})')


if __name__ == '__main__':
    main()
