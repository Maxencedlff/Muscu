"""Visio coach ↔ élève de bout en bout (docs/VISIO.md) : l'app (élève, iPhone simulé) et le site du coach (coach.mdlf.app,
ordinateur) s'appellent pour de vrai, dans deux navigateurs Chromium séparés, avec de fausses caméras et de faux micros
(--use-fake-device-for-media-stream, --use-fake-ui-for-media-stream, --mute-audio) : WebRTC réel entre les deux, image
reçue des deux côtés.

Serveur simulé : tests/fake_account.py et tests/fake_visio.py (règles de supabase/migrations/20261201010000_visio.sql) ;
les deux faux serveurs sont reliés par VisioRelay (appels recopiés, messages des canaux livrés). Aucune requête ne sort :
visio-turn rend un relais FACTICE en 127.0.0.1, les deux navigateurs se relient par leurs adresses locales.

Parcours :
  1. le coach appelle depuis la fiche de Léa sur le site ; ça sonne dans l'app ; Léa répond ; image des deux côtés ;
     micro et caméra coupés vus de l'autre côté ; arrière-plan de l'app (caméra reprise au retour) ; le coach raccroche ;
  2. Léa appelle son coach depuis Mon coach ; ça sonne sur le site ; le coach refuse : « Appel refusé » dans l'app ;
  3. visio planifiée : le coach propose un créneau sur le site, Léa l'accepte dans l'app, rappels locaux programmés,
     « Rejoindre » dans la fenêtre, les deux se retrouvent ;
  4. blocage : plus d'appel possible (le serveur refuse), cellule cachée une fois le lien coupé.
Captures en sombre et en clair : $PPL_SCRATCH/shots/lotvisio/ (ou /tmp/ppl-tests/shots/lotvisio/).
Lancer (2 navigateurs, jamais de fenêtre) : flock /tmp/ppl-e2e.lock python3 tests/test_visio.py
Captures présentables : PPL_VISIO_VIDEO_APP=eleve.mjpeg PPL_VISIO_VIDEO_DESK=coach.mjpeg (vidéos factices faites d'images
libres de droits, gardées hors du dépôt).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402

from coach_web_fixtures import NOW, open_desk, static_server  # noqa: E402
from fake_account import FAKE_ACCOUNT  # noqa: E402
from fake_visio import FAKE_VISIO, VisioRelay  # noqa: E402
from fixtures import ppl_v2_today_json  # noqa: E402

SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'lotvisio')
ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio',
        '--disable-features=WebRtcHideLocalIpsWithMdns']
FAILS = []
NOW_MS = int(NOW.timestamp() * 1000)


def check(ok, what):
    print(('  ok    ' if ok else '  ÉCHEC ') + what, flush=True)
    if not ok:
        FAILS.append(what)


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.wait_for_timeout(250)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))


def open_app(browser, base, theme):
    """App (élève) dans un iPhone 13 simulé : coquille iOS et Supabase factices, compte Apple, pseudo, coach lié."""
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              color_scheme=theme, locale='fr-FR', timezone_id='Europe/Paris')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.clock.install(time=NOW)
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.effectiveDirective + ' ' + e.blockedURI));")
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_VISIO)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    page.goto(base + 'manifest.json')
    page.evaluate("([t, d]) => { localStorage.clear(); localStorage.setItem('ppl_theme', t); localStorage.setItem('ppl_welcome_seen', '1'); localStorage.setItem('ppl_v2', d); }",
                  [theme, ppl_v2_today_json(now_ms=NOW_MS)])
    page.goto(base)
    page.wait_for_selector('#app > *')
    page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'lea' }); }")
    coach = page.evaluate("""() => { const c = __sb.addPerson({ username: 'max.coach', avatar: '🦁', social: false });
        __sb.makeCoach(c); __sb.link(c, __sb.meId()); return c; }""")
    page.evaluate('coachRefresh()')
    page.wait_for_function('() => coachRole().hasCoach && visio.available === true', timeout=10_000)
    page.errors = errors
    return ctx, page, coach


def open_my_coach(page):
    page.click('.tabbar [data-tab="friends"]')
    page.wait_for_selector('[data-action="coach-open-mine"]')
    page.click('[data-action="coach-open-mine"]')
    page.wait_for_selector('.visio-call-cell')


def remote_playing(page):
    return page.evaluate("() => { const v = document.querySelector('.vcall__remote'); return !!v && v.videoWidth > 0 && v.readyState >= 2; }")


def phase(page):
    return page.evaluate("() => document.querySelector('.vcall')?.dataset.phase || null")


def video_args(env_key):
    """Vraie vidéo factice pour les captures présentables (fichier .mjpeg ou .y4m hors du dépôt, PPL_VISIO_VIDEO_APP pour la
    caméra de l'app, PPL_VISIO_VIDEO_DESK pour celle du site) ; sans elle, la mire de Chromium."""
    path = os.environ.get(env_key)
    return [f'--use-file-for-fake-video-capture={path}'] if path and os.path.exists(path) else []


def run(theme, base, desk_url, pw):
    t = theme
    app_browser = pw.chromium.launch(headless=True, args=ARGS + video_args('PPL_VISIO_VIDEO_APP'))
    desk_browser = pw.chromium.launch(headless=True, args=ARGS + video_args('PPL_VISIO_VIDEO_DESK'))
    try:
        actx, app, app_coach = open_app(app_browser, base, theme)
        dctx, desk = open_desk(desk_browser, desk_url, width=1440, height=900, theme=theme, pre=FAKE_VISIO)
        lea = desk.evaluate('window.__lea')
        relay = VisioRelay(app, desk, {app.evaluate('__sb.meId()'): lea, app_coach: desk.evaluate('window.__coachId')})

        # ── 1. Le coach appelle depuis le site, Léa répond dans l'app ──
        open_my_coach(app)
        shot(app, f'1-mon-coach-app-{t}')
        desk.goto(desk_url + f'#/eleve/{lea}')
        desk.wait_for_selector('[data-vs="call"]')
        shot(desk, f'1-fiche-site-{t}')
        desk.click('[data-vs="call"]')
        check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), f'{t} ça sonne dans l\'app quand le coach appelle')
        check('max.coach' in app.locator('.vring__title').inner_text(), f'{t} nom du coach sur l\'appel qui sonne')
        check(relay.wait(lambda: phase(desk) == 'waiting', 15), f'{t} site : en attente de Léa ({phase(desk)})')
        shot(app, f'2-ca-sonne-app-{t}')
        shot(desk, f'2-attente-site-{t}')
        app.click('.vring [data-r="yes"]')
        check(relay.wait(lambda: phase(app) == 'live' and phase(desk) == 'live', 25), f'{t} appel relié des deux côtés (app {phase(app)}, site {phase(desk)})')
        check(relay.wait(lambda: remote_playing(app) and remote_playing(desk), 15), f'{t} image de l\'autre reçue des deux côtés')
        check(app.locator('.vcall__live-txt').inner_text() == 'En appel' and app.locator('.vcall__top .vcall__dot').count() == 1, f'{t} bandeau « En appel » (règle 2.5.14)')
        check(app.evaluate('visio.calls.length') >= 1 and desk.evaluate('__sb.vi.turn') >= 1 and app.evaluate('__sb.vi.turn') >= 1, f'{t} identifiants TURN demandés à visio-turn par les deux')
        relay.wait(lambda: False, 1.5)   # durée affichée
        shot(app, f'3-appel-app-{t}')
        shot(desk, f'3-appel-site-{t}')
        # Micro coupé dans l'app : le site le sait ; caméra coupée : message sur le site
        app.click('.vcall [data-v="mic"]')
        check(relay.wait(lambda: desk.evaluate('deskVs.live.call.state().remoteMic') is False, 8), f'{t} micro coupé vu par le coach')
        check(app.locator('.vcall [data-v="mic"]').get_attribute('aria-pressed') == 'true', f'{t} bouton Micro pressé')
        app.click('.vcall [data-v="cam"]')
        check(relay.wait(lambda: 'a coupé sa caméra' in desk.locator('.vcall__veil').inner_text(), 8), f'{t} caméra coupée : message sur le site')
        shot(desk, f'4-camera-coupee-site-{t}')
        app.click('.vcall [data-v="cam"]')
        app.click('.vcall [data-v="mic"]')
        # Arrière-plan de l'app : le coach est prévenu, l'image revient au retour
        app.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
            document.dispatchEvent(new Event('visibilitychange')); }""")
        check(relay.wait(lambda: 'quitté l\'app' in desk.locator('.vcall__veil').inner_text(), 8), f'{t} arrière-plan : le coach est prévenu')
        # Comme iOS : la caméra est arrêtée pendant l'arrière-plan (la fausse caméra de Chromium, elle, continuerait)
        app.evaluate("() => visioLive.call.localStream().getVideoTracks()[0].stop()")
        app.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
            document.dispatchEvent(new Event('visibilitychange')); }""")
        check(relay.wait(lambda: desk.locator('.vcall__veil').inner_text() == '' and app.locator('.vcall__note:not([hidden])').count() == 1, 8),
              f'{t} retour au premier plan : image revenue, message « caméra a repris » dans l\'app')
        shot(app, f'5-retour-app-{t}')
        # Menu Plus : Signaler, Bloquer
        desk.click('.vcall [data-v="more"]')
        check(desk.locator('.vcall__menu:not([hidden]) [data-v="report"]').count() == 1 and desk.locator('.vcall__menu [data-v="block"]').count() == 1, f'{t} menu : Signaler et Bloquer')
        shot(desk, f'6-menu-site-{t}')
        desk.click('.vcall [data-v="menu-close"]')
        # Le coach raccroche : fin des deux côtés, caméras arrêtées
        desk.click('.vcall [data-v="end"]')
        check(relay.wait(lambda: phase(app) == 'ended', 8), f'{t} raccroché par le coach : fin dans l\'app')
        check('Appel terminé' in app.locator('.vcall__veil').inner_text(), f'{t} « Appel terminé »')
        check(relay.wait(lambda: app.locator('.vcall').count() == 0 and desk.locator('.vcall').count() == 0, 6), f'{t} écrans d\'appel refermés')
        check(app.evaluate("document.getElementById('app').inert") is False, f'{t} app de nouveau utilisable')

        # ── 2. Léa appelle, le coach refuse sur le site ──
        app.click('.visio-call-cell')
        check(relay.wait(lambda: desk.locator('.vring').count() == 1, 15), f'{t} ça sonne sur le site quand l\'élève appelle')
        shot(desk, f'7-ca-sonne-site-{t}')
        desk.click('.vring [data-r="no"]')
        check(relay.wait(lambda: phase(app) == 'ended', 10), f'{t} refus : fin dans l\'app')
        check('Appel refusé' in (app.locator('.vcall__veil').inner_text() if app.locator('.vcall').count() else ''), f'{t} « Appel refusé »')
        relay.wait(lambda: app.locator('.vcall').count() == 0, 5)

        # ── 3. Visio planifiée : le coach propose sur le site, Léa accepte dans l'app, les deux la rejoignent ──
        app.evaluate("() => { window.__rem = []; const f = Native.scheduleVisioReminders; Native.scheduleVisioReminders = l => { __rem.push(l); return f(l); }; }")
        desk.click('[data-vs="propose"]')
        desk.wait_for_selector('dialog.vs-dlg')
        shot(desk, f'8-proposer-site-{t}')
        # Dans 6 minutes : déjà dans la fenêtre pour rejoindre (10 min avant)
        day, hm = desk.evaluate("() => { const d = new Date(Date.now() + 6 * 60000); return [localISO(d.getTime()), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`]; }")
        desk.fill('#vs-day', day)
        desk.fill('#vs-time', hm)
        desk.select_option('#vs-dur', '15')
        desk.click('dialog.vs-dlg button[type="submit"]')
        ok = relay.wait(lambda: desk.locator('dialog.vs-dlg').count() == 0 and desk.locator('.vs-plan').count() == 1, 8)
        check(ok, f'{t} site : visio proposée, listée sous l\'en-tête' + ('' if ok else f" ({desk.evaluate('() => [document.querySelector(`#vs-err`)?.textContent, document.querySelectorAll(`dialog.vs-dlg`).length, JSON.stringify(visio.calls), location.hash, __sb.calls.filter(c => c[1] && c[1].startsWith(`visio_p`)).map(c => c.join(` `))]')!r}, {day} {hm})"))
        if not ok:
            raise SystemExit(1)
        check('En attente de réponse' in desk.locator('.vs-plan').inner_text(), f'{t} site : « En attente de réponse »')
        check(relay.wait(lambda: app.locator('[data-action="visio-accept"]').count() == 1, 10), f'{t} app : proposition reçue, « Accepter »')
        app.locator('.visio-slot').first.scroll_into_view_if_needed()
        shot(app, f'9-proposition-app-{t}')
        app.click('[data-action="visio-accept"]')
        check(relay.wait(lambda: app.locator('[data-action="visio-join"]').count() == 1, 8), f'{t} app : acceptée, « Rejoindre la visio »')
        rem = app.evaluate('window.__rem.at(-1) || []')
        check(len(rem) == 1 and rem[0]['title'] == 'Visio avec max.coach maintenant', f'{t} rappel local à l\'heure (10 min avant : déjà passé) {[r["title"] for r in rem]}')
        check(relay.wait(lambda: desk.locator('.vs-plan [data-vs="join"]').count() == 1, 8), f'{t} site : « Rejoindre » une fois acceptée')
        shot(desk, f'10-visio-confirmee-site-{t}')
        app.click('[data-action="visio-join"]')
        desk.click('.vs-plan [data-vs="join"]')
        check(relay.wait(lambda: phase(app) == 'live' and phase(desk) == 'live' and remote_playing(app) and remote_playing(desk), 25), f'{t} visio planifiée : les deux se retrouvent, image des deux côtés')
        app.click('.vcall [data-v="end"]')
        check(relay.wait(lambda: app.locator('.vcall').count() == 0, 8), f'{t} Léa raccroche : écran refermé')
        # Une visio planifiée raccrochée se rejoint de nouveau pendant son créneau
        check(relay.wait(lambda: app.locator('[data-action="visio-join"]').count() == 1, 8), f'{t} visio raccrochée : de nouveau « Rejoindre » pendant le créneau')
        desk.click('.vcall [data-v="end"]') if desk.locator('.vcall [data-v="end"]').count() else None
        relay.wait(lambda: desk.locator('.vcall').count() == 0, 8)

        # ── 5. Plafond du relais (zéro frais) : aucun nouvel appel, message clair des deux côtés ──
        desk.evaluate('__sb.vi.quota = true')
        app.evaluate('__sb.vi.quota = true')
        desk.click('[data-vs="call"]')
        desk.wait_for_selector('dialog.confirm')
        check('jusqu\'au 1er du mois' in desk.locator('dialog.confirm').inner_text() and 'ton élève' in desk.locator('dialog.confirm').inner_text(), f'{t} plafond : message clair côté coach')
        shot(desk, f'11-plafond-site-{t}')
        desk.click('dialog.confirm [data-cf="yes"]')
        app.click('.visio-call-cell')
        app.wait_for_selector('.ios-dialog')
        check('Les appels vidéo sont indisponibles jusqu\'au 1er du mois. Écris à ton coach en attendant.' in app.locator('.ios-dialog').inner_text(), f'{t} plafond : « indisponibles jusqu\'au 1er du mois » dans l\'app')
        shot(app, f'12-plafond-app-{t}')
        app.locator('.ios-dialog button').first.click()
        check(app.locator('.vcall').count() == 0 and desk.locator('.vcall').count() == 0, f'{t} plafond : aucun écran d\'appel ouvert')
        desk.evaluate('__sb.vi.quota = false')
        app.evaluate('__sb.vi.quota = false')

        # ── 4. Blocage : le serveur refuse l'appel ──
        app.evaluate("() => __sb.block(__sb.meId(), myCoach().user_id)")
        app.click('.visio-call-cell')
        app.wait_for_timeout(600)
        check(app.locator('.vcall').count() == 0, f'{t} appel refusé après un blocage')
        app.evaluate("() => { __sb.so.blocks = []; }")

        check(not app.errors and not desk.errors, f'{t} aucune erreur JS ({app.errors[:2]} {desk.errors[:2]})')
        check(not app.evaluate('window.__csp') and not desk.evaluate('window.__csp'), f'{t} aucune violation de la CSP')
        for c in (actx, dctx):
            c.close()
    finally:
        app_browser.close()
        desk_browser.close()


def main():
    themes = [x for x in os.environ.get('PPL_THEMES', 'dark,light').split(',') if x]
    with static_server() as desk_url, sync_playwright() as pw:
        base = desk_url.rsplit('coach-web/', 1)[0]
        for theme in themes:
            run(theme, base, desk_url, pw)
    print(f'\n{len(FAILS)} échec(s) ; captures : {SHOTS}')
    sys.exit(1 if FAILS else 0)


if __name__ == '__main__':
    main()
