"""Site du coach : identifiant Google ou Apple inconnu de MDLF, et erreurs rendues par Supabase au retour de Google
(docs/COACH_WEB.md, « Identifiant inconnu : aucun compte laissé »), dans les trois moteurs.

    python3 tests/test_coach_web_google.py
    PPL_ENGINES=webkit python3 tests/test_coach_web_google.py

1. Google inconnu : compte neuf effacé par coach-web-orphan (faux serveur de tests/fake_account.py), session fermée,
   message « Ce compte Google n'est relié à aucun compte MDLF… », rien dans l'onglet, adresse propre.
2. Fonction serveur absente (pas encore déployée) ou réseau coupé : déconnecté quand même, même message.
3. Compte gardé par le serveur (données, autre session) : la connexion continue (« Réservé aux coachs »).
4. Apple inconnu : même chose, message Apple.
5. Coach dont Google est relié : entre comme avant, rien n'est effacé.
6. Retour de Google en erreur (bad_oauth_state…, dans la requête et l'ancre) : message clair, adresse nettoyée,
   error_description jamais affiché.
7. mdlf.app (web-public/, servi sous son vrai nom par une route) : ?error=… renvoyé vers coach.mdlf.app avec error et
   error_code seuls ; sans erreur, la page reste.
8. « Rester connecté sur cet ordinateur » : coché par défaut (session dans localStorage, rien d'écrit pour le choix),
   reprise au rechargement, ni bandeau ni fin après 30 min ; décoché ('0'), session dans l'onglet, dans Réglages aussi ;
   choix changé ou « Se déconnecter » dans un autre onglet : celui-ci se ferme et le dit ; « Se déconnecter » efface
   tout, choix compris (retour au défaut coché) ; 90 jours sans visite : fermée, information neutre (pas une erreur).
Faux réseau, aucun appel à Supabase ni à Google ; un navigateur à la fois, sans fenêtre.
"""
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk, deadline, ROOT, COACH_EMAIL, FAKE_CODE  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,firefox,webkit').split(',') if e]
UNLINKED_G = "Ce compte Google n'est relié à aucun compte MDLF. Dans l'app : Réglages › Compte › Google › Ajouter, puis réessaie."
UNLINKED_A = "Cet identifiant Apple n'est relié à aucun compte MDLF. Dans l'app : Réglages › Compte › Apple › Ajouter, puis réessaie."
GOOGLE_USERS = "Object.values(__sb.users).filter(u => u.identities.some(i => i.provider === 'google')).length"


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def until(page, expr, timeout=20000):
    """Attend qu'une expression soit vraie, par page.evaluate (wait_for_function passe par eval, refusé par la CSP)."""
    end = time.time() + timeout / 1000
    while time.time() < end:
        try:
            if page.evaluate(expr):
                return
        except Exception:
            pass   # page en cours de rechargement
        time.sleep(0.1)
    raise AssertionError(f'toujours faux après {timeout} ms : {expr}')


def google_click(page):
    """« Se connecter avec Google » : le faux supabase-js « revient » sur la page avec ?code=… (redirection). On attend la
    fin de ce chargement avant tout page.evaluate."""
    if os.environ.get('PPL_DIAG'):
        t0 = time.time()
        page.on('request', lambda r: print(f'  [diag {time.time()-t0:.2f}] req {r.method} {r.url[:90]} nav={r.is_navigation_request()}', flush=True))
        page.on('response', lambda r: print(f'  [diag {time.time()-t0:.2f}] resp {r.status} {r.url[:90]}', flush=True))
        page.on('requestfailed', lambda r: print(f'  [diag {time.time()-t0:.2f}] failed {r.url[:90]} {r.failure}', flush=True))
        page.on('framenavigated', lambda f: print(f'  [diag {time.time()-t0:.2f}] framenavigated {f.url[:90]}', flush=True))
        page.on('console', lambda m: print(f'  [diag {time.time()-t0:.2f}] console {m.type} {m.text[:200]}', flush=True))
        try:
            with page.expect_navigation(wait_until='commit', timeout=15000):
                page.locator('#google-signin').click()
        except Exception as e:
            print('  [diag] pas de navigation :', type(e).__name__, page.url, flush=True)
            try:
                page.screenshot(path=os.path.join(os.environ.get('PPL_SCRATCH', '/tmp'), 'diag-google.png'), timeout=5000)
                print('  [diag] capture OK', flush=True)
            except Exception as e2:
                print('  [diag] capture KO', e2, flush=True)
            with deadline('diag evaluate', 20):
                print('  [diag] page :', page.evaluate("JSON.stringify({ href: location.href, ready: document.readyState, fg: sessionStorage.getItem('__fakeGoogle'), busy: document.getElementById('google-signin')?.disabled, now: Date.now(), perf: performance.now() })"), flush=True)
            raise
        page.wait_for_load_state('load', timeout=20000)
        return
    with page.expect_navigation(wait_until='load', timeout=20000):
        page.locator('#google-signin').click()


def err_text(page):
    return page.evaluate("document.getElementById('login-err')?.innerText || ''")


def signed_out_clean(page, tag):
    check(page.locator('#login-email').count() == 1, f'{tag} : écran de connexion')
    check(page.evaluate('__sb.session') is None, f'{tag} : session encore ouverte')
    check(page.evaluate("sessionStorage.getItem('mdlf-coach-web-auth') ?? localStorage.getItem('mdlf-coach-web-auth')") is None, f'{tag} : session gardée dans le navigateur')
    check(page.evaluate('location.search + location.hash') == '', f'{tag} : adresse {page.evaluate("location.href")!r}')
    check(not page.evaluate('window.__csp'), f'{tag} : CSP {page.evaluate("window.__csp")}')
    check(not page.errors, f'{tag} : erreurs {page.errors}')


def google_unknown(browser, url, engine):
    tag = f'{engine} Google inconnu'
    ctx, page = open_desk(browser, url, width=1440, login=False, pre="window.__googleSub = 'google-sub-inconnu';")
    try:
        google_click(page)
        until(page, "document.getElementById('login-err')?.innerText.includes('relié à aucun compte MDLF')")
        check(err_text(page) == UNLINKED_G, f'{tag} : message {err_text(page)!r}')
        check(page.evaluate('__sb.orphans') == 1, f'{tag} : compte vide pas effacé')
        check(page.evaluate(GOOGLE_USERS) == 0, f'{tag} : un compte garde l\'identité Google')
        signed_out_clean(page, tag)
        # Le message est lu par les lecteurs d'écran (role=alert) et le bouton Google reste là pour réessayer
        check(page.locator('#login-err[role="alert"]').count() == 1 and page.locator('#google-signin:not([disabled])').count() == 1, f'{tag} : réessai')
    finally:
        ctx.close()
    for fail in ('missing', 'offline'):
        tag = f'{engine} Google inconnu, fonction serveur {fail}'
        ctx, page = open_desk(browser, url, width=1440, login=False, pre=f"window.__googleSub = 'google-sub-inconnu'; __sb.fail.orphan = '{fail}';")
        try:
            google_click(page)
            until(page, "document.getElementById('login-err')?.innerText.includes('relié à aucun compte MDLF')")
            check(err_text(page) == UNLINKED_G, f'{tag} : message')
            check(not page.evaluate('__sb.orphans'), f'{tag} : effacé sans la fonction ?')
            page.errors[:] = [e for e in page.errors if 'Failed to fetch' not in e]
            signed_out_clean(page, tag)
        finally:
            ctx.close()
    # Compte Google seul, ancien (créé il y a 30 jours, oldAccounts), fonction serveur absente : jamais déconnecté par une panne
    tag = f'{engine} Google seul ancien, fonction serveur absente'
    ctx, page = open_desk(browser, url, width=1440, login=False, fake_opts={'oldAccounts': True}, pre="window.__googleSub = 'google-sub-inconnu'; __sb.fail.orphan = 'missing';")
    try:
        google_click(page)
        page.wait_for_selector('text=Réservé aux coachs', timeout=20000)
        check('pas un compte coach validé' in page.inner_text('main'), f'{tag} : texte')
        check(any('coach-web-orphan' in c for c in page.evaluate('__sb.calls.map(String)')), f'{tag} : fonction serveur pas demandée')
    finally:
        ctx.close()
    tag = f'{engine} Google neuf gardé par le serveur'
    ctx, page = open_desk(browser, url, width=1440, login=False, pre="window.__googleSub = 'google-sub-inconnu'; __sb.fail.orphan = 'kept';")
    try:
        google_click(page)
        page.wait_for_selector('text=Réservé aux coachs', timeout=20000)
        check('pas encore de compte MDLF' in page.inner_text('main'), f'{tag} : texte du compte neuf')
        check(page.evaluate(GOOGLE_USERS) == 1 and not page.evaluate('__sb.orphans'), f'{tag} : compte effacé')
    finally:
        ctx.close()


def apple_unknown(browser, url, engine):
    tag = f'{engine} Apple inconnu'
    ctx, page = open_desk(browser, url, width=1440, login=False, pre="window.__appleSub = 'apple-sub-inconnu';")
    try:
        page.wait_for_selector('#apple-signin:not([disabled])', timeout=20000)
        page.locator('#apple-signin').click()
        until(page, "document.getElementById('login-err')?.innerText.includes('relié à aucun compte MDLF')")
        check(err_text(page) == UNLINKED_A, f'{tag} : message {err_text(page)!r}')
        check(page.evaluate('__sb.orphans') == 1, f'{tag} : compte vide pas effacé')
        check(page.evaluate("Object.values(__sb.users).some(u => u.identities.some(i => i.id === 'apple-sub-inconnu'))") is False, f'{tag} : identité Apple gardée')
        signed_out_clean(page, tag)
    finally:
        ctx.close()


def google_linked_coach(browser, url, engine):
    tag = f'{engine} coach avec Google relié'
    pre = ("window.__googleSub = 'google-sub-coach'; (() => { const u = __sb.users[window.__coachId]; "
           "u.identities.push({ identity_id: 'idt-google', provider: 'google', id: 'google-sub-coach', identity_data: { sub: 'google-sub-coach' }, created_at: u.created_at }); })();")
    # Compte du coach créé il y a 30 jours (oldAccounts) : gardé par le serveur, le coach entre
    ctx, page = open_desk(browser, url, width=1440, login=False, pre=pre, fake_opts={'oldAccounts': True})
    try:
        google_click(page)
        page.wait_for_selector('.lst a.row', timeout=30000)
        check(page.locator('.lst a.row').count() == 10, f'{tag} : tableau de bord')
        check(not page.evaluate('__sb.orphans'), f'{tag} : effacement demandé')
        check(page.evaluate(GOOGLE_USERS) == 1, f'{tag} : compte du coach touché')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
    finally:
        ctx.close()


def google_errors(browser, url, engine):
    cases = [
        ('?error=invalid_request&error_code=bad_oauth_state&error_description=OAuth+state+not+found+or+expired#error=invalid_request&error_code=bad_oauth_state&sb=',
         'a expiré ou a déjà servi'),
        ('?error=invalid_request&error_code=flow_state_expired&error_description=x', 'a expiré ou a déjà servi'),
        ('?error=access_denied&error_description=refus', 'annulée'),
        ('?error=server_error&error_description=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E%20Texte%20pirate', "n'a pas abouti"),
    ]
    ctx, page = open_desk(browser, url, width=1440, login=False)
    try:
        for query, want in cases:
            tag = f'{engine} retour {query[:50]}'
            page.goto(url + query)
            page.wait_for_selector('#login-email')
            until(page, "!!document.getElementById('login-err')?.innerText")
            text = err_text(page)
            check(want in text, f'{tag} : message {text!r}')
            check('pirate' not in page.inner_text('body') and 'OAuth state' not in page.inner_text('body'), f'{tag} : error_description affiché')
            check(page.evaluate('location.search + location.hash') == '', f'{tag} : adresse {page.evaluate("location.href")!r}')
        check(not page.errors, f'{engine} retours : erreurs {page.errors}')
    finally:
        ctx.close()


def mdlf_app_forward(browser, engine):
    """mdlf.app servi sous son vrai nom (routes) : seul error et error_code partent vers coach.mdlf.app."""
    ctx = browser.new_context(locale='fr-FR')
    seen = []

    def serve_public(route):
        path = route.request.url.split('://', 1)[1].split('/', 1)[1].split('?')[0].split('#')[0] or 'index.html'
        f = os.path.join(ROOT, 'web-public', path)
        if not os.path.isfile(f):
            return route.fulfill(status=404, body='')
        ctype = 'text/javascript' if f.endswith('.js') else 'text/html; charset=utf-8'
        headers = {'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'"}
        with open(f, 'rb') as fh:
            route.fulfill(status=200, body=fh.read(), content_type=ctype, headers=headers)

    def serve_coach(route):
        seen.append(route.request.url)
        route.fulfill(status=200, body='<!doctype html><title>coach</title><p>coach</p>', content_type='text/html')

    ctx.route('https://mdlf.app/**', serve_public)
    ctx.route('https://coach.mdlf.app/**', serve_coach)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    try:
        page.goto('https://mdlf.app/?error=invalid_request&error_code=bad_oauth_state&error_description=OAuth+state+not+found+or+expired#error=invalid_request&error_code=bad_oauth_state&sb=')
        page.wait_for_url('https://coach.mdlf.app/**', timeout=20000)
        check(page.url == 'https://coach.mdlf.app/?error=invalid_request&error_code=bad_oauth_state', f'{engine} mdlf.app : renvoyé vers {page.url!r}')
        # Seul l'aller vers coach.mdlf.app, sans le texte libre ; « Retour » ne revient pas sur l'adresse en erreur (replace)
        check(all('error_description' not in u for u in seen), f'{engine} mdlf.app : error_description transmis {seen}')
        # Code douteux retiré, valeur d'erreur douteuse : rien
        page.goto('https://mdlf.app/?error=server_error&error_code=..%2Fevil')
        page.wait_for_url('https://coach.mdlf.app/**', timeout=20000)
        check(page.url == 'https://coach.mdlf.app/?error=server_error', f'{engine} mdlf.app : code douteux {page.url!r}')
        for q in ('', '?error=%3Cscript%3E', '?error=a%26redirect_to%3Dhttps%3A%2F%2Fevil.example'):
            page.goto('https://mdlf.app/' + q)
            page.wait_for_selector('h1')
            page.wait_for_timeout(300)
            check(page.url.startswith('https://mdlf.app/'), f'{engine} mdlf.app {q!r} : parti vers {page.url!r}')
            check("La version web n'est plus disponible" in page.inner_text('body'), f'{engine} mdlf.app {q!r} : page')
        check(not errors, f'{engine} mdlf.app : erreurs {errors}')
    finally:
        ctx.close()


def email_login(page):
    page.fill('#login-email', COACH_EMAIL)
    page.click('form[data-form="email"] button')
    page.wait_for_selector('#login-code')
    page.fill('#login-code', FAKE_CODE)
    page.click('form[data-form="code"] button')
    page.wait_for_selector('.lst a.row', timeout=30000)


AUTH_KEYS = "k => Object.keys(k).filter(x => x.startsWith('mdlf-coach-web-auth') || x === 'mdlf_coach_web_active')"


def stored(page):
    return page.evaluate(f"({{ local: ({AUTH_KEYS})(localStorage), tab: ({AUTH_KEYS})(sessionStorage), keep: localStorage.getItem('mdlf_coach_web_keep') }})")


def keep_signed_in(browser, url, engine):
    tag = f'{engine} rester connecté'
    ctx, page = open_desk(browser, url, width=1440, login=False, fake_opts={'restore': True})
    try:
        sw = page.locator('#keep-login')
        check(sw.get_attribute('aria-checked') == 'true' and stored(page)['keep'] is None, f'{tag} : pas coché par défaut')
        check('Seulement sur ton ordinateur personnel' in page.inner_text('.login-keep') and '90 jours' in page.inner_text('.login-keep'), f'{tag} : ligne d\'aide')
        box = sw.bounding_box()
        check(box['height'] >= 44 and box['width'] >= 44, f'{tag} : cible {box}')
        # Adresse tapée d'abord, puis l'interrupteur : l'adresse reste (aucun nouveau rendu du formulaire)
        page.fill('#login-email', 'adresse-en-cours@exemple.test')
        sw.click()
        check(sw.get_attribute('aria-checked') == 'false' and stored(page)['keep'] == '0', f'{tag} : décoche pas gardée')
        check('90 jours' not in page.inner_text('.login-keep'), f'{tag} : aide pas mise à jour (décochée)')
        sw.click()
        check(sw.get_attribute('aria-checked') == 'true' and stored(page)['keep'] == '1', f'{tag} : choix pas gardé')
        check(page.input_value('#login-email') == 'adresse-en-cours@exemple.test', f'{tag} : adresse effacée par l\'interrupteur')
        check(page.evaluate("document.activeElement.id") == 'keep-login', f'{tag} : focus perdu')
        check('90 jours' in page.inner_text('.login-keep'), f'{tag} : aide pas mise à jour')
        email_login(page)
        st = stored(page)
        check('mdlf-coach-web-auth' in st['local'] and 'mdlf_coach_web_active' in st['local'] and st['tab'] == [], f'{tag} : stockage {st}')
        # Rechargement (ou navigateur rouvert) : toujours connecté
        page.reload()
        page.wait_for_selector('.lst a.row', timeout=30000)
        # Ni bandeau ni fin après 30 minutes, ni après 2 h
        page.clock.run_for(2 * 3600_000)
        check(page.locator('#idle').count() == 0 and page.evaluate('!!desk.user'), f'{tag} : bandeau ou fin de session')
        # Autre onglet qui décoche (simulé : ce qu'il écrit, puis l'événement storage que le navigateur envoie aux autres
        # onglets ; un second onglet réel n'aurait pas le faux serveur) : celui-ci garde le brouillon, se recharge et le dit,
        # sans « 30 minutes » ni session gardée chez lui
        page.evaluate("""() => { localStorage.setItem('mdlf_coach_web_keep', '0');
          for (const k of Object.keys(localStorage)) if (k.startsWith('mdlf-coach-web-auth') || k === 'mdlf_coach_web_active') localStorage.removeItem(k);
          dispatchEvent(new StorageEvent('storage', { key: 'mdlf_coach_web_keep', oldValue: '1', newValue: '0', storageArea: localStorage })); }""")
        page.wait_for_selector('#login-email', timeout=20000)
        until(page, "document.getElementById('login-info')?.innerText.includes('autre onglet')")
        check(page.inner_text('#login-err') == '' and stored(page) == {'local': [], 'tab': [], 'keep': '0'}, f'{tag} : autre onglet {stored(page)}')
        check(page.get_attribute('#keep-login', 'aria-checked') == 'false', f'{tag} : décoche de l\'autre onglet pas affichée')
        # Retour au premier onglet : on recoche et on se reconnecte
        page.click('#keep-login')
        email_login(page)
        # Réglages : la ligne, décochable ; décochée, la session revient dans l'onglet
        page.evaluate("location.hash = '#/reglages'")
        page.wait_for_selector('#keep-settings')
        check(page.get_attribute('#keep-settings', 'aria-checked') == 'true' and '90 jours' in page.inner_text('main'), f'{tag} : Réglages')
        page.click('#keep-settings')
        until(page, "document.getElementById('keep-settings')?.getAttribute('aria-checked') === 'false'")
        st = stored(page)
        check(st['local'] == [] and st['keep'] == '0' and 'mdlf-coach-web-auth' in st['tab'], f'{tag} : décoché, stockage {st}')
        check('30 minutes' in page.inner_text('main'), f'{tag} : texte des 30 minutes')
        check(page.evaluate("document.activeElement.id") == 'keep-settings', f'{tag} : focus')
        # Décochée, puis « Se déconnecter » : plus rien, choix compris, et la case revient cochée (défaut)
        page.click('[data-action="signout"]')
        page.wait_for_selector('#login-email', timeout=20000)
        st = stored(page)
        check(st == {'local': [], 'tab': [], 'keep': None}, f'{tag} : après « Se déconnecter » {st}')
        check(page.get_attribute('#keep-login', 'aria-checked') == 'true', f'{tag} : case pas recochée après la déconnexion')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
    finally:
        ctx.close()
    # 90 jours sans visite : fermée au chargement, information neutre, choix gardé (le défaut coché, rien d'écrit)
    tag = f'{engine} rester connecté, 90 jours'
    ctx, page = open_desk(browser, url, width=1440, login=False, fake_opts={'restore': True})
    try:
        email_login(page)
        page.evaluate("localStorage.setItem('mdlf_coach_web_active', String(Date.now() - 91 * 86_400_000))")
        page.reload()
        page.wait_for_selector('#login-email', timeout=20000)
        # (texte passé par la typographie française : espace insécable après « 90 », d'où « jours sans visite »)
        until(page, "document.getElementById('login-info')?.innerText.includes('jours sans visite')")
        check('90 jours sans visite' in page.inner_text('#login-info'), f'{tag} : information {page.inner_text("body")[:200]!r}')
        check(page.inner_text('#login-err') == '' and page.get_attribute('#login-email', 'aria-invalid') is None, f'{tag} : affiché comme une erreur')
        st = stored(page)
        check(st['local'] == [] and st['tab'] == [] and st['keep'] is None, f'{tag} : stockage {st}')
        check(page.get_attribute('#keep-login', 'aria-checked') == 'true', f'{tag} : case pas cochée')
        # 89 jours : toujours ouverte (fenêtre glissante, chaque visite la repousse)
        email_login(page)
        page.evaluate("localStorage.setItem('mdlf_coach_web_active', String(Date.now() - 89 * 86_400_000))")
        page.reload()
        page.wait_for_selector('.lst a.row', timeout=30000)
        check(int(page.evaluate("Number(localStorage.getItem('mdlf_coach_web_active'))")) > page.evaluate('Date.now()') - 60_000, f'{tag} : visite pas notée')
        # « Se déconnecter » dans un autre onglet (simulé), choix jamais écrit : la session partagée part, celui-ci se
        # ferme aussi, et le dit
        page.evaluate("""() => { for (const k of Object.keys(localStorage)) if (k.startsWith('mdlf-coach-web-auth') || k === 'mdlf_coach_web_active') localStorage.removeItem(k);
          dispatchEvent(new StorageEvent('storage', { key: 'mdlf-coach-web-auth', oldValue: 'x', newValue: null, storageArea: localStorage })); }""")
        page.wait_for_selector('#login-email', timeout=20000)
        until(page, "document.getElementById('login-info')?.innerText.includes('autre onglet')")
        check('déconnecté' in page.inner_text('#login-info') and page.inner_text('#login-err') == '', f'{tag} : déconnexion d\'un autre onglet {page.inner_text("#login-info")!r}')
        check(stored(page) == {'local': [], 'tab': [], 'keep': None}, f'{tag} : stockage après l\'autre onglet {stored(page)}')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
    finally:
        ctx.close()
    # Par défaut : session gardée sur l'ordinateur ; case décochée : dans l'onglet seulement
    tag = f'{engine} par défaut'
    ctx, page = open_desk(browser, url, width=1440)
    try:
        st = stored(page)
        check(st['tab'] == [] and st['keep'] is None and 'mdlf-coach-web-auth' in st['local'], f'{tag} : stockage {st}')
    finally:
        ctx.close()
    tag = f'{engine} décochée'
    ctx, page = open_desk(browser, url, width=1440, login=False)
    try:
        page.click('#keep-login')
        email_login(page)
        st = stored(page)
        check(st['local'] == [] and st['keep'] == '0' and 'mdlf-coach-web-auth' in st['tab'], f'{tag} : stockage {st}')
    finally:
        ctx.close()


def main():
    with static_server() as url, sync_playwright() as pw:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for fn in (google_unknown, apple_unknown, google_linked_coach, google_errors, keep_signed_in):
                    with deadline(f'{fn.__name__} {engine}'):
                        fn(browser, url, engine)
                    print(f'OK : {fn.__name__} {engine}', flush=True)
                with deadline(f'mdlf_app_forward {engine}'):
                    mdlf_app_forward(browser, engine)
                print(f'OK : mdlf_app_forward {engine}', flush=True)
            except Exception:
                traceback.print_exc()
                sys.exit(1)
            finally:
                browser.close()
    print('OK : identifiant Google ou Apple inconnu, erreurs de retour de Google, renvoi de mdlf.app')


if __name__ == '__main__':
    main()
