"""Installer le site du coach sur cet appareil (docs/COACH_WEB.md, « Installer sur cet appareil »), en sombre et en clair.

    python3 tests/test_coach_web_installer.py              # Chromium, puis WebKit (et Firefox si demandé)
    PPL_ENGINES=webkit python3 tests/test_coach_web_installer.py

- Chromium (Chrome, Edge, Android) : rien avant beforeinstallprompt ; l'événement (simulé : un vrai ne vient qu'au gré
  de Chrome) fait paraître le rappel, une seule fois sur l'appareil, et le bouton des Réglages ; un clic ouvre la
  fenêtre du navigateur (prompt appelé), « installé » cache tout ; refusée, le bouton part avec l'événement ; en
  standalone, rien. Puis l'installabilité relevée par Chrome lui-même (Page.getInstallabilityErrors : manifeste,
  icônes, service worker qui répond aux pages) et le manifeste lu par Chrome, sans erreur.
- WebKit : iPhone et iPad (agent de Mac, écran tactile) : la ligne vers l'appli MDLF Training, jamais de bouton
  d'installation ; Safari sur Mac : « Comment faire », la feuille « Fichier › Ajouter au Dock… ».
- Firefox : rien (aucune installation possible).
Captures dans $PPL_SCRATCH/shots/coach-web-installer/ (sombre et clair). Faux serveur, aucun réseau, un navigateur à la fois.
"""
import contextlib
import functools
import http.server
import os
import socket
import sys
import threading
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import ROOT, static_server, launch, open_desk, bug_echec  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-installer')
THEMES = ('dark', 'light')
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'
TEXT_IPHONE = 'Sur iPhone, utilise l\'onglet Coach de l\'appli MDLF Training.'
TEXT_IPAD = 'Sur iPad, ouvre l\'appli MDLF Training › Coach › Mode grand écran : c\'est ce même site, dans l\'appli.'
WHITE = 'rgb(255, 255, 255)'
ORANGE = {'dark': 'rgb(202, 77, 16)', 'light': 'rgb(184, 70, 15)'}   # --accent-fill, seul orange : boutons pleins à texte blanc

# Faux beforeinstallprompt : prompt() compté, userChoice selon window.__choice ('accepted' par défaut)
FAKE_PROMPT = """() => {
  window.__prompts = 0;
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = () => { window.__prompts++; return Promise.resolve(); };
  Object.defineProperty(e, 'userChoice', { get: () => Promise.resolve({ outcome: window.__choice || 'accepted', platform: 'web' }) });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}"""
STANDALONE = """(() => { const mm = window.matchMedia.bind(window);
  window.matchMedia = q => /display-mode:\\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q); })();"""
IPAD_TOUCH = "Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });"


def check(cond, msg):
    if not cond:
        bug_echec(msg)   # scripts bugs : noté par le moteur (rien sans PPL_BUG)
        raise AssertionError(msg)


def shot(page, name):
    # La capture de WebKit pose elle-même une feuille en ligne, refusée par la CSP du site (sans lien avec lui) : tout est
    # vérifié propre juste avant, puis le relevé (violations et erreurs) repart à zéro après la capture
    clean(page, f'avant la capture {name}')
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))
    page.wait_for_timeout(150)
    page.evaluate('window.__csp = []')
    page.errors.clear()


def clean(page, tag):
    check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
    check(not page.errors, f'{tag} : erreurs {page.errors}')


def hint(page):
    el = page.locator('#install-hint')
    return el.inner_text().strip() if el.count() and el.is_visible() else None


def settings(page):
    page.evaluate("location.hash = '#/reglages'")
    page.wait_for_selector('#h-acc')
    sec = page.locator('section[aria-labelledby="h-inst"]')
    return sec.inner_text() if sec.count() else None


def big_enough(page, sel, tag):
    for b in page.locator(sel).all():
        r = b.bounding_box()
        check(r and r['width'] >= 44 and r['height'] >= 44, f'{tag} : cible {b.inner_text()!r} de {r}')


def chromium_case(browser, url, theme):
    tag = f'chromium {theme}'
    # Aucun événement : rien
    ctx, page = open_desk(browser, url, width=1440, theme=theme, install=True, ctx_opts={'service_workers': 'block'})
    try:
        check(hint(page) is None, f'{tag} : rappel sans beforeinstallprompt')
        check(page.evaluate(FAKE_PROMPT), f'{tag} : bandeau du navigateur pas remplacé (preventDefault)')
        page.wait_for_selector('#install-hint')
        t = hint(page)
        check(t and 'Installe MDLF Coach sur cet appareil' in t, f'{tag} : rappel {t!r}')
        btn = page.locator('#install-hint [data-action=install]')
        check(btn.inner_text() == 'Installer', f'{tag} : bouton {btn.inner_text()!r}')
        bg, fg = btn.evaluate('b => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]')
        check(bg == ORANGE[theme] and fg == WHITE, f'{tag} : bouton plein {bg} {fg}')
        big_enough(page, '#install-hint button', tag)
        check(page.locator('.lst a.row').count() == 10, f'{tag} : tableau de bord intact')
        check(page.evaluate("localStorage.getItem('mdlf_coach_install_seen')") == '1', f'{tag} : rappel pas noté comme vu')
        shot(page, f'chromium-rappel-{theme}')
        # Fermé : il part, et ne revient plus sur cet appareil (clé notée), même avec un nouvel événement ou une
        # nouvelle entrée du coach (le faux serveur ne survit pas à un rechargement : la page reste ouverte)
        page.click('#install-hint [data-action=install-close]')
        check(hint(page) is None, f'{tag} : rappel fermé')
        page.evaluate(FAKE_PROMPT)
        page.evaluate('deskInstallMaybeHint()')
        check(hint(page) is None, f'{tag} : rappel revenu')
        # Réglages › Cet appareil › Installer : un clic, fenêtre du navigateur, puis plus rien
        s = settings(page)
        check(s and 'Installer sur cet appareil' in s, f'{tag} : Réglages {s!r}')
        shot(page, f'chromium-reglages-{theme}')
        page.click('section[aria-labelledby="h-inst"] [data-action=install]')
        page.wait_for_function('window.__prompts === 1')
        page.wait_for_selector('section[aria-labelledby="h-inst"]', state='detached')
        check(page.locator('#toast').inner_text() == 'MDLF Coach est installé sur cet appareil', f'{tag} : annonce')
        clean(page, tag)
    except Exception:
        page.screenshot(path=os.path.join(SHOTS, f'echec-{tag.replace(" ", "-")}.png'))
        raise
    finally:
        ctx.close()
    # Fenêtre refusée : le bouton part avec l'événement (Chrome en renverra un s'il le peut)
    ctx, page = open_desk(browser, url, width=820, height=1180, touch=True, theme=theme, install=True, ctx_opts={'service_workers': 'block'})
    try:
        page.evaluate("window.__choice = 'dismissed'")
        page.evaluate(FAKE_PROMPT)
        page.wait_for_selector('#install-hint')
        shot(page, f'chromium-tablette-rappel-{theme}')
        page.tap('#install-hint [data-action=install]')
        page.wait_for_function('window.__prompts === 1')
        page.wait_for_selector('#install-hint', state='detached')
        check(settings(page) is None, f'{tag} : refusée, bouton encore là')
        clean(page, tag + ' refus')
    finally:
        ctx.close()
    # Déjà installé (fenêtre de l'appli) : ni rappel ni bouton
    ctx, page = open_desk(browser, url, width=1440, theme=theme, install=True, pre=STANDALONE, ctx_opts={'service_workers': 'block'})
    try:
        page.evaluate(FAKE_PROMPT)
        check(hint(page) is None, f'{tag} : rappel en standalone')
        check(settings(page) is None, f'{tag} : bouton en standalone')
        clean(page, tag + ' standalone')
    finally:
        ctx.close()


def chromium_installable(browser, url):
    """Installabilité relevée par Chrome (même contrôle que l'ancien audit PWA de Lighthouse)."""
    ctx, page = open_desk(browser, url, width=1440, install=True, login=False)
    try:
        page.evaluate('navigator.serviceWorker.ready.then(() => true)')
        page.reload()
        page.wait_for_selector('#app > *')
        check(page.evaluate('!!navigator.serviceWorker.controller'), 'service worker absent de la page')
        cdp = ctx.new_cdp_session(page)
        m = cdp.send('Page.getAppManifest')
        check(not m.get('errors'), f'manifeste : {m.get("errors")}')
        check('"name": "MDLF Coach"' in m.get('data', ''), 'manifeste lu par Chrome')
        errs = cdp.send('Page.getInstallabilityErrors').get('installabilityErrors', [])
        check(errs == [], f'installabilité : {errs}')
        # Hors ligne : la page fixe, sans rien des élèves ; en ligne, le site, jamais une copie
        ctx.set_offline(True)
        page.reload()
        check(page.locator('h1').inner_text() == 'Pas de connexion', 'page hors ligne')
        ctx.set_offline(False)
        page.reload()
        page.wait_for_selector('#login-email')
        caches = page.evaluate("caches.keys().then(async ks => Promise.all(ks.map(async k => [k, (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname.split('/').pop())])))")
        check(caches == [['mdlf-coach-offline-2', ['offline.html', 'offline.css']]], f'cache : {caches}')
        clean(page, 'chromium installable')
    finally:
        ctx.close()


class _CleanUrls(http.server.SimpleHTTPRequestHandler):
    """Comme Cloudflare Pages et Vercel (cleanUrls) : /page.html redirigé en 308 vers /page, qui sert page.html."""
    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0]
        if path.endswith('.html') and not path.endswith('/index.html'):
            self.send_response(308)
            self.send_header('Location', path[:-5])
            self.end_headers()
            return
        if not path.endswith('/') and '.' not in path.rsplit('/', 1)[-1]:
            self.path = path + '.html'
        super().do_GET()


@contextlib.contextmanager
def clean_urls_server():
    """Serveur du dépôt à la manière du site publié ; rend (adresse de coach-web/, arrêt). Arrêté, il ne répond plus :
    hors ligne pour le navigateur (WebKit de Playwright ne sait pas naviguer avec set_offline et un service worker)."""
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(_CleanUrls, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    down = []

    def stop():
        if not down:
            down.append(1)
            srv.shutdown()
            srv.server_close()
    try:
        yield f'http://127.0.0.1:{port}/coach-web/', stop
    finally:
        stop()


def offline_redirected(browser, engine):
    """Page hors ligne servie derrière la redirection 308 de offline.html (cleanUrls du site publié, campagne du 07/12) :
    la copie gardée par le service worker est une réponse redirigée, que le navigateur refusait pour une navigation."""
    with clean_urls_server() as (url, stop):
        ctx, page = open_desk(browser, url, width=1440, install=True, login=False)
        try:
            page.evaluate('navigator.serviceWorker.ready.then(() => true)')
            page.reload()
            page.wait_for_selector('#app > *')
            page.wait_for_function('!!navigator.serviceWorker.controller')
            red = page.evaluate("caches.open('mdlf-coach-offline-2').then(c => c.match('offline.html')).then(r => !!r && r.redirected)")
            check(red, f'{engine} : copie gardée attendue redirigée (le serveur de test imite cleanUrls)')
            stop()
            page.reload()
            check(page.locator('h1').inner_text() == 'Pas de connexion', f'{engine} : page hors ligne derrière la redirection')
        finally:
            ctx.close()


def webkit_cases(browser, url, theme):
    # iPhone : la ligne vers l'appli, jamais d'installation
    for name, kw, text in (
        ('iphone', dict(width=390, height=844, touch=True, ctx_opts={'user_agent': IPHONE_UA}), TEXT_IPHONE),
        ('ipad', dict(width=1180, height=820, touch=True, pre=IPAD_TOUCH), TEXT_IPAD),
    ):
        tag = f'webkit {name} {theme}'
        ctx, page = open_desk(browser, url, theme=theme, install=True, **kw)
        try:
            page.wait_for_selector('#install-hint')
            t = hint(page)
            check(t == text, f'{tag} : rappel {t!r}')
            check(page.locator('#install-hint [data-action=install]').count() == 0, f'{tag} : bouton d\'installation')
            big_enough(page, '#install-hint button', tag)
            over = page.evaluate('document.scrollingElement.scrollWidth - innerWidth')
            check(over <= 0, f'{tag} : défilement en largeur {over}')
            shot(page, f'{name}-rappel-{theme}')
            page.click('#install-hint [data-action=install-close]')
            check(hint(page) is None, f'{tag} : rappel fermé')
            s = settings(page)
            check(s and text in s and 'Installer' not in s, f'{tag} : Réglages {s!r}')
            shot(page, f'{name}-reglages-{theme}')
            clean(page, tag)
        except Exception:
            page.screenshot(path=os.path.join(SHOTS, f'echec-{tag.replace(" ", "-")}.png'))
            raise
        finally:
            ctx.close()
    # Safari sur Mac : « Comment faire », la feuille Fichier › Ajouter au Dock…
    tag = f'webkit mac {theme}'
    ctx, page = open_desk(browser, url, width=1440, theme=theme, install=True)
    try:
        page.wait_for_selector('#install-hint')
        t = hint(page)
        check(t and 'Ajoute MDLF Coach au Dock' in t, f'{tag} : rappel {t!r}')
        btn = page.locator('#install-hint [data-action=install]')
        check(btn.inner_text() == 'Comment faire', f'{tag} : bouton {btn.inner_text()!r}')
        bg, fg = btn.evaluate('b => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]')
        check(bg == ORANGE[theme] and fg == WHITE, f'{tag} : bouton plein {bg} {fg}')
        shot(page, f'mac-rappel-{theme}')
        btn.click()
        page.wait_for_selector('dialog.inst[open]')
        steps = page.locator('dialog.inst .inst-steps li')
        check(steps.count() == 2, f'{tag} : {steps.count()} étapes')
        check('Fichier' in steps.nth(0).inner_text() and 'Ajouter au Dock…' in steps.nth(1).inner_text(), f'{tag} : étapes')
        check(page.locator('#install-hint').count() == 0, f'{tag} : rappel resté sous la feuille')
        shot(page, f'mac-feuille-{theme}')
        page.keyboard.press('Escape')
        page.wait_for_selector('dialog.inst', state='detached')
        s = settings(page)
        check(s and 'Installer sur cet appareil' in s and 'Dock' in s, f'{tag} : Réglages {s!r}')
        page.click('section[aria-labelledby="h-inst"] [data-action=install]')
        page.wait_for_selector('dialog.inst[open]')
        page.click('dialog.inst [data-inst]')
        page.wait_for_selector('dialog.inst', state='detached')
        clean(page, tag)
    except Exception:
        page.screenshot(path=os.path.join(SHOTS, f'echec-{tag.replace(" ", "-")}.png'))
        raise
    finally:
        ctx.close()


def firefox_case(browser, url, theme):
    ctx, page = open_desk(browser, url, width=1440, theme=theme, install=True)
    try:
        check(hint(page) is None and settings(page) is None, f'firefox {theme} : rien à installer')
        clean(page, f'firefox {theme}')
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in THEMES:
                    if engine == 'chromium':
                        chromium_case(browser, url, theme)
                    elif engine == 'webkit':
                        webkit_cases(browser, url, theme)
                    else:
                        firefox_case(browser, url, theme)
                    print(f'  ok    {engine} {theme}', flush=True)
                if engine == 'chromium':
                    chromium_installable(browser, url)
                    print('  ok    chromium : installable selon Chrome, hors ligne, cache sans donnée', flush=True)
                if engine in ('chromium', 'webkit'):
                    offline_redirected(browser, engine)
                    print(f'  ok    {engine} : page hors ligne derrière la redirection de offline.html', flush=True)
            finally:
                browser.close()
    print(f'\nInstaller sur cet appareil : OK ({", ".join(ENGINES)}), captures dans {SHOTS}')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
