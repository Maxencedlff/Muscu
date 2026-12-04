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
from fixtures import ppl_v2_today_json, with_tips_seen  # noqa: E402

SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'lotvisio')
ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio',
        '--disable-features=WebRtcHideLocalIpsWithMdns']
FAILS = []
NOW_MS = int(NOW.timestamp() * 1000)
# Minuteries strictes comme dans un vrai navigateur : l'horloge simulée de Playwright (page.clock) remplace setTimeout par
# une fonction ordinaire, qui acceptait d'être appelée comme méthode d'un autre objet ; Chrome et Safari, eux, lèvent
# « Illegal invocation ». C'est ce qui bloquait Raccrocher sur l'iPhone (30/11) sans qu'aucun test ne le voie.
STRICT_TIMERS = """() => { for (const k of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']) { const f = window[k];
    window[k] = function (...a) { if (this !== undefined && this !== window && this !== globalThis) throw new TypeError('Illegal invocation'); return f.apply(window, a); }; } }"""
# Serveur lent pour visio_hangup (10 s) : rien de l'écran ne doit l'attendre
SLOW_HANGUP = """client => { const r = client.rpc.bind(client); window.__hangups = 0;
    client.rpc = (fn, a) => fn === 'visio_hangup' ? (window.__hangups++, new Promise(res => setTimeout(() => res(r(fn, a)), 10_000))) : r(fn, a); }"""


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
                  [theme, with_tips_seen(ppl_v2_today_json(now_ms=NOW_MS))])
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


# Son et image qui passent pour de vrai (getStats) : octets audio envoyés ET reçus, dans chaque page. Sans ce contrôle,
# un appel « relié, image des deux côtés » passait même sans aucun son (bug du 04/12/2026 : personne ne s'entend).
AUDIO_STATS = """async call => { const r = call && await call.stats(); if (!r) return null; const o = { in: 0, out: 0, inPk: 0, level: null };
    r.forEach(x => { if (x.kind !== 'audio' && x.mediaType !== 'audio') return;
      if (x.type === 'inbound-rtp') { o.in += x.bytesReceived || 0; o.inPk += x.packetsReceived || 0; }
      if (x.type === 'outbound-rtp') o.out += x.bytesSent || 0; });
    const tr = call.remoteStream()?.getAudioTracks?.() || [];
    o.remoteTracks = tr.length; o.remoteLive = tr.filter(t => t.readyState === 'live' && t.enabled).length;
    o.localTracks = (call.localStream()?.getAudioTracks?.() || []).filter(t => t.readyState === 'live' && t.enabled).length;
    const v = document.querySelector('.vcall__remote'); o.muted = v ? v.muted : null; o.volume = v ? v.volume : null; o.paused = v ? v.paused : null;
    return o; }"""


def audio_flow(page, call_expr):
    """Octets audio reçus et envoyés, pistes de son, état de la vidéo distante (muted, volume, en pause)."""
    return page.evaluate(f'() => ({AUDIO_STATS})({call_expr})')


def audio_ok(page, call_expr, before=None):
    a = audio_flow(page, call_expr)
    if not a:
        return False
    grew = before is None or (a['in'] > before['in'] and a['out'] > before['out'])
    return a['in'] > 0 and a['out'] > 0 and grew and a['remoteLive'] >= 1 and a['localTracks'] >= 1 and a['muted'] is False and a['volume'] > 0 and a['paused'] is False


def phase(page):
    return page.evaluate("() => document.querySelector('.vcall')?.dataset.phase || null")


def video_args(env_key):
    """Vraie vidéo factice pour les captures présentables (fichier .mjpeg ou .y4m hors du dépôt, PPL_VISIO_VIDEO_APP pour la
    caméra de l'app, PPL_VISIO_VIDEO_DESK pour celle du site) ; sans elle, la mire de Chromium."""
    path = os.environ.get(env_key)
    return [f'--use-file-for-fake-video-capture={path}'] if path and os.path.exists(path) else []


def run(theme, base, desk_url, pw):
    # Deux paires de navigateurs l'une après l'autre (2 au plus à la fois) : raccrocher, puis le parcours complet.
    # Chromium sans tête finit parfois par bloquer getUserMedia après une dizaine de captures dans le même navigateur.
    run_pair(theme, base, desk_url, pw, hangups=True)
    run_pair(theme, base, desk_url, pw, hangups=False)


def run_pair(theme, base, desk_url, pw, hangups):
    t = theme
    app_browser = pw.chromium.launch(headless=True, args=ARGS + video_args('PPL_VISIO_VIDEO_APP'))
    desk_browser = pw.chromium.launch(headless=True, args=ARGS + video_args('PPL_VISIO_VIDEO_DESK'))
    try:
        actx, app, app_coach = open_app(app_browser, base, theme)
        dctx, desk = open_desk(desk_browser, desk_url, width=1440, height=900, theme=theme, pre=FAKE_VISIO, sounds=True)
        lea = desk.evaluate('window.__lea')
        relay = VisioRelay(app, desk, {app.evaluate('__sb.meId()'): lea, app_coach: desk.evaluate('window.__coachId')})
        for pg in (app, desk):
            pg.evaluate(STRICT_TIMERS)
            # Sons : lecture simulée pendant les appels (un vrai <audio> lu dans Chromium sans tête, avec les faux
            # périphériques, bloque ensuite getUserMedia : artefact du banc de test) ; vrai son lu à la fin (sound_check)
            pg.evaluate("() => { window.__realSoundEl = visioSoundEl; window.__plays = []; const el = k => ({ play: () => { __plays.push(k); return Promise.resolve(); }, pause() {}, currentTime: 0 });"
                        " const els = { ring: el('ring'), ringback: el('ringback') }; window.visioSoundEl = k => els[k]; }")
        if hangups:
            hangup_cases(t, app, desk, desk_url, lea, relay)
            sound_check(t, app, desk)
            check(not app.errors and not desk.errors, f'{t} raccrocher : aucune erreur JS ({app.errors[:2]} {desk.errors[:2]})')
            for c in (actx, dctx):
                c.close()
            return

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
        a0, d0 = audio_flow(app, 'visioLive.call'), audio_flow(desk, 'deskVs.live.call')
        check(relay.wait(lambda: audio_ok(app, 'visioLive.call', a0) and audio_ok(desk, 'deskVs.live.call', d0), 10),
              f'{t} son dans les deux sens (getStats : octets audio envoyés et reçus qui augmentent, vidéo distante ni muette ni en pause) '
              f'app {audio_flow(app, "visioLive.call")} site {audio_flow(desk, "deskVs.live.call")}')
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
        # Réduire l'appel (04/12) : l'app redevient utilisable, barre « Appel en cours · m:ss  Revenir » en haut, l'appel
        # continue avec le son (octets audio qui augmentent toujours) et la caméra ; un toucher rouvre l'appel. Pareil sur le site.
        for pg, where, expr in ((app, 'app', 'visioLive.call'), (desk, 'site', 'deskVs.live.call')):
            pg.click('.vcall [data-v="min"]')
            ok = pg.locator('.vcall-return').count() == 1 and pg.locator('.vcall--mini').count() == 1 and pg.evaluate("document.getElementById('app').inert") is False
            check(ok, f'{t} {where} : appel réduit, barre « Revenir », écran utilisable')
            txt = pg.locator('.vcall-return').inner_text()
            check('Appel en cours · ' in txt and 'Revenir' in txt, f'{t} {where} : barre « {txt} »')
            if where == 'app':
                pg.click('.tabbar [data-tab="train"]')
                check(pg.locator('.vcall-return').count() == 1, f'{t} app : barre toujours là sur un autre onglet')
                navbar_top = pg.evaluate("() => { const n = document.querySelector('.view:not([hidden]) .navbar, .navbar'); const b = document.querySelector('.vcall-return'); return n && b ? n.getBoundingClientRect().top - b.getBoundingClientRect().bottom : null; }")
                check(navbar_top is None or navbar_top >= -1, f'{t} app : la barre ne recouvre pas la barre de navigation ({navbar_top})')
            b0 = audio_flow(pg, expr)
            check(relay.wait(lambda: audio_ok(pg, expr, b0), 8), f'{t} {where} : appel réduit, le son passe toujours dans les deux sens {audio_flow(pg, expr)}')
            check(pg.evaluate(f'() => {expr}.localStream().getVideoTracks().every(x => x.readyState === "live" && x.enabled)'), f'{t} {where} : caméra pas coupée pendant l\'appel réduit')
            shot(pg, f'5b-appel-reduit-{where}-{t}')
            if where == 'app':
                pg.click('.tabbar [data-tab="friends"]')
                pg.wait_for_selector('.visio-call-cell')
            pg.click('.vcall-return button')
            check(pg.locator('.vcall-return').count() == 0 and pg.locator('.vcall--mini').count() == 0 and pg.evaluate("document.getElementById('app').inert") is True,
                  f'{t} {where} : un toucher sur « Revenir » rouvre l\'appel')
            check(phase(pg) == 'live', f'{t} {where} : toujours en appel ({phase(pg)})')
        # Menu Plus : Signaler, Bloquer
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
        check(relay.wait(lambda: phase(app) == 'live' and phase(desk) == 'live' and remote_playing(app) and remote_playing(desk), 40), f'{t} visio planifiée : les deux se retrouvent, image des deux côtés (app {phase(app)}, site {phase(desk)}, {remote_playing(app)}, {remote_playing(desk)})')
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


def sound_check(t, app, desk):
    """Vrai son, une fois tous les appels finis : les WAV fabriqués se lisent (durée de la boucle, lecture qui avance)."""
    for pg, where in ((app, 'app'), (desk, 'site')):
        r = pg.evaluate("""async () => { const out = {};
            for (const [k, loop] of [['ring', 3], ['ringback', 5]]) { const el = __realSoundEl(k);
              if (!(el.duration > 0)) await new Promise(res => { el.onloadedmetadata = res; el.onerror = res; setTimeout(res, 3000); });
              let played = 'non';
              try { el.muted = true; await el.play(); await new Promise(res => setTimeout(res, 400)); played = el.currentTime > 0 && !el.paused; el.pause(); } catch (e) { played = String(e); }
              out[k] = [Math.round(el.duration * 10) / 10, played, loop]; }
            return out; }""")
        check(all(v[0] == v[2] and v[1] is True for v in r.values()), f'{t} {where} : sonnerie et retour d\'appel se lisent {r}')
    check('ring' in app.evaluate('__plays') and 'ringback' in app.evaluate('__plays') and 'ring' in desk.evaluate('__plays') and 'ringback' in desk.evaluate('__plays'),
          f'{t} sons demandés pendant les appels (app {app.evaluate("__plays.length")}, site {desk.evaluate("__plays.length")})')


def call_state(page, call_id):
    return page.evaluate('id => __sb.vi.calls.find(c => c.id === id)?.state || null', call_id)


def hangup_cases(t, app, desk, desk_url, lea, relay):
    """Raccrocher dans chaque phase, des deux côtés, serveur lent ou en panne (bug du 30/11 : Raccrocher sans effet
    sur l'iPhone pendant que ça sonnait). Règle : l'écran se ferme tout de suite, le serveur et l'autre suivent."""
    open_my_coach(app)
    desk.goto(desk_url + f'#/eleve/{lea}')
    desk.wait_for_selector('[data-vs="call"]')
    desk.click('body')   # un premier clic dans la page : le site peut sonner (règle d'autolecture)
    # Le site écoute « ça sonne » et a lu la liste (sinon le premier appel ne sonnerait qu'à la relecture des 30 s)
    ready = relay.wait(lambda: desk.evaluate('() => !!deskVs.ringUser && visio.available === true'), 15)
    check(ready, f'{t} site prêt à sonner ' + ('' if ready else desk.evaluate('() => JSON.stringify([deskVs.ringUser, visio.available, visio.error, visio.loading, document.visibilityState])')))

    # ── a. Léa appelle, ça sonne sur le site, Léa annule avant toute réponse ──
    app.click('.visio-call-cell')
    check(relay.wait(lambda: desk.locator('.vring').count() == 1 and phase(app) == 'waiting', 15), f'{t} [sonne] ça sonne sur le site, l\'app attend ({phase(app)})')
    check(relay.wait(lambda: app.evaluate('visioSoundNow()') == 'ringback', 3), f'{t} [sonne] retour d\'appel dans l\'app ({app.evaluate("visioSoundNow()")})')
    check(desk.evaluate('visioSoundNow()') == 'ring', f'{t} [sonne] sonnerie sur le site ({desk.evaluate("[visioSoundNow(), typeof visioSoundPlay, (() => { try { visioSoundEl(`ring`); return `ok`; } catch (e) { return String(e); } })()]")})')
    shot(desk, f'0-ca-sonne-site-{t}')
    call_id = app.evaluate('visioLive.id')
    app.tap('.vcall [data-v="end"]')
    check(app.locator('.vcall').count() == 0, f'{t} [sonne] app : un seul toucher, écran fermé tout de suite')
    check(app.evaluate("document.getElementById('app').inert") is False and app.evaluate('visioSoundNow()') is None, f'{t} [sonne] app utilisable, retour d\'appel arrêté')
    check(relay.wait(lambda: desk.locator('.vring').count() == 0, 4), f'{t} [sonne] la sonnerie s\'arrête sur le site')
    check(desk.evaluate('visioSoundNow()') is None, f'{t} [sonne] son du site arrêté')
    check(relay.wait(lambda: call_state(app, call_id) == 'ended' and call_state(desk, call_id) == 'ended', 6), f'{t} [sonne] appel terminé au serveur ({call_state(app, call_id)})')
    relay.wait(lambda: desk.locator('.vring').count() == 1, 4)   # liste relue : rien ne doit rouvrir
    check(desk.locator('.vring').count() == 0 and app.locator('.vcall').count() == 0, f'{t} [sonne] rien ne rouvre l\'appel annulé')

    # ── b. Le coach appelle, ça sonne dans l'app, le coach annule ──
    desk.click('[data-vs="call"]')
    check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), f'{t} [sonne] ça sonne dans l\'app')
    check(app.evaluate('visioSoundNow()') == 'ring' and relay.wait(lambda: desk.evaluate('visioSoundNow()') == 'ringback', 3), f'{t} [sonne] sonnerie dans l\'app, retour d\'appel sur le site')
    call_id = desk.evaluate('deskVs.live.id')
    desk.click('.vcall [data-v="end"]')
    check(desk.locator('.vcall').count() == 0 and desk.evaluate('visioSoundNow()') is None, f'{t} [sonne] site : écran fermé tout de suite')
    check(relay.wait(lambda: app.locator('.vring').count() == 0, 4) and app.evaluate('visioSoundNow()') is None, f'{t} [sonne] la sonnerie s\'arrête dans l\'app')
    check(relay.wait(lambda: call_state(desk, call_id) == 'ended', 6), f'{t} [sonne] appel terminé au serveur')
    relay.wait(lambda: app.locator('.vring').count() == 1, 4)
    check(app.locator('.vring').count() == 0, f'{t} [sonne] rien ne refait sonner l\'app')

    # ── c. Serveur en panne pendant que Léa annule : l'écran se ferme, le serveur est prévenu à son retour ──
    app.click('.visio-call-cell')
    check(relay.wait(lambda: desk.locator('.vring').count() == 1 and phase(app) == 'waiting', 15), f'{t} [panne] ça sonne')
    call_id = app.evaluate('visioLive.id')
    app.evaluate("__sb.fail.coach = 'offline'")
    app.tap('.vcall [data-v="end"]')
    check(app.locator('.vcall').count() == 0, f'{t} [panne] écran fermé tout de suite, serveur injoignable')
    check(relay.wait(lambda: desk.locator('.vring').count() == 0, 4), f'{t} [panne] la sonnerie s\'arrête sur le site (« ça sonne » cancel)')
    relay.wait(lambda: False, 2.5)
    check(call_state(app, call_id) == 'ringing', f'{t} [panne] serveur pas encore prévenu ({call_state(app, call_id)})')
    app.evaluate("__sb.fail.coach = null")
    check(relay.wait(lambda: call_state(app, call_id) == 'ended', 12), f'{t} [panne] serveur revenu : appel terminé par un nouvel essai ({call_state(app, call_id)})')

    # ── d. Serveur lent (10 s) : le coach décroche puis Léa raccroche en cours d'appel ──
    desk.click('[data-vs="call"]')
    check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), f'{t} [lent] ça sonne dans l\'app')
    app.tap('.vring [data-r="yes"]')
    check(app.evaluate('visioSoundNow()') is None, f'{t} [lent] sonnerie arrêtée au toucher, avant la caméra et le micro')
    ok = relay.wait(lambda: phase(app) == 'live' and phase(desk) == 'live', 25)
    gum = '() => Promise.race([navigator.mediaDevices.getUserMedia({ audio: true, video: true }).then(s => { s.getTracks().forEach(x => x.stop()); return "ok"; }, e => String(e)), new Promise(r => setTimeout(() => r("pend"), 3000))])'
    check(ok, f'{t} [en cours] relié (app {phase(app)}, site {phase(desk)})' + ('' if ok else f' gum app {app.evaluate(gum)} site {desk.evaluate(gum)}'))
    app.evaluate(f'() => ({SLOW_HANGUP})(sb)')
    app.tap('.vcall [data-v="end"]')
    check(app.locator('.vcall').count() == 0, f'{t} [lent] app : écran fermé tout de suite, serveur lent')
    check(app.evaluate('visioLive') is None and app.evaluate('window.__hangups') == 1, f'{t} [lent] serveur appelé en tâche de fond')
    check(relay.wait(lambda: desk.locator('.vcall').count() == 0, 6), f'{t} [en cours] site : fin reçue, écran fermé')

    # ── e. Léa appelle, le coach répond, le coach raccroche (serveur lent sur le site) ──
    app.click('.visio-call-cell')
    check(relay.wait(lambda: desk.locator('.vring').count() == 1, 15), f'{t} [en cours] ça sonne sur le site')
    desk.click('.vring [data-r="yes"]')
    check(desk.evaluate('visioSoundNow()') is None, f'{t} [en cours] sonnerie du site arrêtée au clic')
    ok = relay.wait(lambda: phase(app) == 'live' and phase(desk) == 'live', 25)
    check(ok, f'{t} [en cours] relié' + ('' if ok else f" (app {phase(app)}, site {phase(desk)}, {app.evaluate('JSON.stringify(__sb.vi.calls.map(c => [c.id.slice(0, 4), c.state]))')}, {desk.evaluate('JSON.stringify([deskVs.live?.id?.slice(0, 4), deskVs.live?.call?.state()])')})"))
    check(app.evaluate('visioSoundNow()') is None, f'{t} [en cours] plus de retour d\'appel une fois relié')
    desk.evaluate(f'() => ({SLOW_HANGUP})(deskClient())')
    desk.click('.vcall [data-v="end"]')
    check(desk.locator('.vcall').count() == 0, f'{t} [lent] site : écran fermé tout de suite')
    check(relay.wait(lambda: app.locator('.vcall').count() == 0, 6), f'{t} [en cours] app : fin reçue, écran fermé')
    check(app.evaluate("document.getElementById('app').inert") is False, f'{t} app de nouveau utilisable')
    relay.wait(lambda: False, 1)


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
