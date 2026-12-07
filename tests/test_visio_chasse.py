"""Visio : les erreurs de la chasse du 07/12/2026, rejouées de bout en bout (app élève + site du coach, deux Chromium
sans fenêtre, faux serveur tests/fake_visio.py relié par VisioRelay, comme tests/test_visio.py). Chaque parcours
échouait avant le correctif.

  S1. Onglet du site caché (autre onglet, fenêtre réduite ou recouverte) : l'élève appelle, ça sonne quand même sur le
      site et le titre de l'onglet clignote (avant : écoute coupée, rien en 40 s).
  S2. Le coach appelle puis ferme son onglet pendant que ça sonne :
      a. pagehide : visio_hangup et le « ça sonne » cancel partent en keepalive (requêtes vues ici) ;
      b. onglet tué sans rien envoyer : Léa répond quand même, l'appel finit en 30 s (« L'autre a quitté l'appel ») au
         lieu de rester « En attente » sans fin.
  S3. « Ça sonne » arrivé pendant une relecture lente de la liste : la relecture est rejouée, ça sonne dans l'app.
  S4. Déjà en appel, un 2e appel arrive (liste, puis écran d'iOS simulé) : refusé « occupé », l'appel en cours continue.
  S5. Appel manqué : la sonnerie s'arrête sans réponse → « Appel manqué » et « Rappeler » dans Mon coach.

Lancer : flock /tmp/ppl-e2e.lock python3 tests/test_visio_chasse.py  (PPL_URL : serveur déjà lancé, jamais 8731)
ONLY=S1,S3 : seulement ces parcours.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402

import test_visio as T  # noqa: E402
from coach_web_fixtures import open_desk, static_server  # noqa: E402
from fake_visio import FAKE_VISIO, VisioRelay  # noqa: E402

ONLY = [x for x in os.environ.get('ONLY', 'S1,S2,S3,S4,S5').split(',') if x]
FAILS = []
HIDE = "() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }"
SHOW = "() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }"


def check(ok, what):
    print(('  ok    ' if ok else '  ÉCHEC ') + what, flush=True)
    if not ok:
        FAILS.append(what)


def intercept_supabase(ctx):
    """Requêtes directes vers Supabase (visioBeacon : fetch keepalive) : notées, jamais envoyées au vrai projet."""
    seen = []

    def handle(route):
        req = route.request
        seen.append({'url': req.url, 'body': req.post_data or '', 'auth': req.headers.get('authorization', '')})
        route.fulfill(status=200, content_type='application/json', body='null')
    ctx.route('https://*.supabase.co/**', handle)
    return seen


def setup(pw, base, desk_url, open_coach_page=True):
    ab = pw.chromium.launch(headless=True, args=T.ARGS)
    db = pw.chromium.launch(headless=True, args=T.ARGS)
    actx, app, app_coach = T.open_app(ab, base, 'dark')
    dctx, desk = open_desk(db, desk_url, width=1440, height=900, theme='dark', pre=FAKE_VISIO, sounds=True)
    seen = {'app': intercept_supabase(actx), 'desk': intercept_supabase(dctx)}
    lea = desk.evaluate('window.__lea')
    relay = VisioRelay(app, desk, {app.evaluate('__sb.meId()'): lea, app_coach: desk.evaluate('window.__coachId')})
    for pg in (app, desk):
        pg.evaluate(T.STRICT_TIMERS)
        pg.evaluate("() => { window.__plays = []; const el = k => ({ play: () => { __plays.push(k); return Promise.resolve(); }, pause() {}, currentTime: 0 });"
                    " const els = { ring: el('ring'), ringback: el('ringback') }; window.visioSoundEl = k => els[k]; }")
    T.open_my_coach(app)
    if open_coach_page:
        desk.goto(desk_url + f'#/eleve/{lea}')
        desk.wait_for_selector('[data-vs="call"]')
        desk.click('body')
        relay.wait(lambda: desk.evaluate('() => !!deskVs.ringUser && visio.available === true'), 15)
    return ab, db, app, desk, relay, seen


def s1(pw, base, desk_url):
    ab, db, app, desk, relay, _ = setup(pw, base, desk_url)
    try:
        title = desk.title()
        desk.evaluate(HIDE)
        check(desk.evaluate('deskVs.ringUser') is not None, 'S1 onglet caché : le site écoute toujours « ça sonne »')
        app.click('.visio-call-cell')
        check(relay.wait(lambda: desk.locator('.vring').count() == 1, 15), 'S1 onglet caché : ça sonne sur le site')
        check(relay.wait(lambda: desk.title() != title, 4), f'S1 titre de l\'onglet qui clignote ({desk.title()!r})')
        desk.evaluate(SHOW)
        desk.click('.vring [data-r="no"]')
        check(relay.wait(lambda: T.phase(app) == 'ended', 10), 'S1 refusé : fin dans l\'app')
        check(not app.errors and not desk.errors, f'S1 aucune erreur JS ({app.errors[:2]} {desk.errors[:2]})')
    finally:
        ab.close()
        db.close()


def s2(pw, base, desk_url):
    ab, db, app, desk, relay, seen = setup(pw, base, desk_url)
    try:
        # a. Fermeture propre de l'onglet (pagehide) : serveur et élève prévenus en keepalive
        desk.click('[data-vs="call"]')
        check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), 'S2a ça sonne dans l\'app')
        cid = desk.evaluate('deskVs.live.id')
        relay.wait(lambda: desk.evaluate('!!deskVs.live?.token'), 3)
        relay.pump()
        # pagehide de la fermeture (envoyé à la main : Playwright n'intercepte pas les requêtes parties pendant le
        # déchargement réel de la page), puis l'onglet part vraiment
        desk.evaluate("() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))")
        relay.wait(lambda: any('/rpc/visio_hangup' in r['url'] for r in seen['desk']), 5)
        desk.goto('about:blank')
        relay.pages = [app, app]   # le site n'existe plus
        relay.maps = [{}, {}]
        hang = lambda: [r for r in seen['desk'] if r['url'].endswith('/rest/v1/rpc/visio_hangup')]   # noqa: E731
        cancel = lambda: [r for r in seen['desk'] if '/realtime/v1/api/broadcast/' in r['url'] and '/events/ring' in r['url']]   # noqa: E731
        relay.wait(lambda: hang() and cancel(), 5)
        hang, cancel = hang(), cancel()
        check(len(hang) == 1 and cid in hang[0]['body'] and hang[0]['auth'].startswith('Bearer '), f'S2a pagehide : visio_hangup envoyé en keepalive ({[r["url"] for r in seen["desk"]]})')
        check(len(cancel) == 1 and '"cancel"' in cancel[0]['body'] and cid in cancel[0]['body'], 'S2a pagehide : « ça sonne » cancel envoyé à l\'élève')
        # Ce que le vrai serveur ferait de ces deux requêtes : appel terminé, message livré à l'app
        app.evaluate("id => { const c = __sb.vi.calls.find(x => x.id === id); c.state = 'ended'; c.rev = (c.rev || 0) + 9; }", cid)
        app.evaluate("([to, id]) => __visioDeliver({ topic: 'visio-u:' + to, event: 'ring', payload: { t: 'cancel', call: id } })", [app.evaluate('__sb.meId()'), cid])
        check(relay.wait(lambda: app.locator('.vring').count() == 0, 4), 'S2a la sonnerie s\'arrête dans l\'app')
        app.evaluate('render()')
        check(relay.wait(lambda: app.locator('.visio-missed').count() == 1, 4), 'S2a appel manqué noté dans Mon coach')
    finally:
        ab.close()
        db.close()
    ab, db, app, desk, relay, seen = setup(pw, base, desk_url)
    try:
        # b. Onglet tué sans rien envoyer (plantage, iOS qui suspend l'app) : Léa répond quand même
        desk.click('[data-vs="call"]')
        check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), 'S2b ça sonne dans l\'app')
        cid = desk.evaluate('deskVs.live.id')
        relay.pump()
        # Rien ne part plus du site (ni requête keepalive, ni relais) : comme un onglet tué ou une app suspendue par iOS
        desk.evaluate("() => { window.visioBeacon = () => false; }")
        relay.pages = [app, app]
        relay.maps = [{}, {}]
        desk.close()
        app.click('.vring [data-r="yes"]')
        check(relay.wait(lambda: T.phase(app) == 'waiting', 10), f'S2b Léa a répondu : en attente de l\'appelant ({T.phase(app)})')
        check(app.evaluate("id => __sb.vi.calls.find(c => c.id === id).state", cid) == 'live', 'S2b serveur : appel en cours')
        app.clock.fast_forward('00:31')
        check(relay.wait(lambda: T.phase(app) == 'ended', 5), f'S2b 30 s sans l\'appelant : appel fini ({T.phase(app)})')
        veil = app.locator('.vcall__veil').inner_text() if app.locator('.vcall').count() else ''
        check('quitté l\'appel' in veil, f'S2b « L\'autre a quitté l\'appel » ({veil!r})')
        check(relay.wait(lambda: app.evaluate("id => __sb.vi.calls.find(c => c.id === id).state", cid) == 'ended', 8), 'S2b serveur prévenu : appel terminé (plus 90 min ouvert)')
        check(relay.wait(lambda: app.locator('.vcall').count() == 0, 5) and app.evaluate("document.getElementById('app').inert") is False, 'S2b app de nouveau utilisable')
        check(not app.errors, f'S2 aucune erreur JS ({app.errors[:2]})')
    finally:
        ab.close()
        db.close()


def s3(pw, base, desk_url):
    ab, db, app, desk, relay, _ = setup(pw, base, desk_url)
    try:
        # Relecture de visio_list en cours (retour au premier plan, réseau mobile lent : 2,5 s)
        app.evaluate("""() => { const r = sb.rpc.bind(sb); sb.rpc = (fn, a) => { if (fn !== 'visio_list') return r(fn, a);
            const p = r(fn, a); return new Promise(res => setTimeout(() => res(p), 2500)); }; }""")
        app.evaluate('() => { visioRefresh(); }')
        desk.click('[data-vs="call"]')
        check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), 'S3 « ça sonne » pendant une relecture lente : ça sonne quand même dans l\'app')
        app.click('.vring [data-r="no"]')
        check(relay.wait(lambda: T.phase(desk) == 'ended', 10), 'S3 refusé : fin sur le site')
        check(not app.errors and not desk.errors, f'S3 aucune erreur JS ({app.errors[:2]} {desk.errors[:2]})')
    finally:
        ab.close()
        db.close()


def s4(pw, base, desk_url):
    ab, db, app, desk, relay, _ = setup(pw, base, desk_url)
    try:
        desk.click('[data-vs="call"]')
        check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), 'S4 ça sonne dans l\'app')
        app.click('.vring [data-r="yes"]')
        check(relay.wait(lambda: T.phase(app) == 'live' and T.phase(desk) == 'live', 25), f'S4 appel en cours (app {T.phase(app)}, site {T.phase(desk)})')
        first = app.evaluate('visioLive.id')
        # Un 2e appel arrive pendant l'appel (même coach, autre appareil) : liste relue
        second = app.evaluate("""() => { const me = __sb.meId(), c0 = __sb.vi.calls[0]; const id = crypto.randomUUID();
            __sb.vi.calls.push({ id, student: me, coach: c0.coach, kind: 'instant', state: 'ringing', byCoach: true, startsAt: Date.now(),
              durationMin: 30, createdAt: Date.now(), answeredAt: null, rev: 1 }); visioRefresh(); return id; }""")
        check(relay.wait(lambda: app.evaluate("id => __sb.vi.calls.find(c => c.id === id).state", second) == 'declined', 8), 'S4 2e appel refusé au serveur')
        check('busy' in app.evaluate('__sb.vi.sent'), f'S4 l\'appelant reçoit « occupé » ({app.evaluate("__sb.vi.sent")})')
        check(app.locator('.vring').count() == 0 and app.evaluate('visioLive.id') == first and T.phase(app) == 'live', 'S4 aucune sonnerie, l\'appel en cours continue')
        # Écran d'iOS (CallKit) simulé : un 3e appel arrive par le push VoIP, puis « Répondre »
        app.evaluate("() => { window.__ended = []; Native.visioCall = { available: false, ended: (id, r) => __ended.push([id, r]), onEvent() {} }; }")
        third = app.evaluate("""() => { const me = __sb.meId(), c0 = __sb.vi.calls[0]; const id = crypto.randomUUID();
            __sb.vi.calls.push({ id, student: me, coach: c0.coach, kind: 'instant', state: 'ringing', byCoach: true, startsAt: Date.now(),
              durationMin: 30, createdAt: Date.now(), answeredAt: null, rev: 1 });
            visioNativeEvent({ type: 'incoming', call: id }); visioNativeEvent({ type: 'answer', call: id }); return id; }""")
        check(relay.wait(lambda: app.evaluate("id => __sb.vi.calls.find(c => c.id === id).state", third) == 'declined', 8), 'S4 écran d\'iOS : 3e appel refusé au serveur')
        check(app.evaluate("id => __ended.some(e => e[0] === id && e[1] === 'declinedElsewhere')", third), f'S4 écran d\'iOS fermé ({app.evaluate("__ended")})')
        check(app.evaluate('visioLive.id') == first and T.phase(app) == 'live' and T.phase(desk) == 'live', 'S4 l\'appel en cours tient toujours des deux côtés')
        # Vu du site : un appel de l'élève quand le coach est déjà en appel → « Occupé »
        desk.click('.vcall [data-v="end"]')
        relay.wait(lambda: app.locator('.vcall').count() == 0 and desk.locator('.vcall').count() == 0, 8)
        check(not app.errors and not desk.errors, f'S4 aucune erreur JS ({app.errors[:2]} {desk.errors[:2]})')
    finally:
        ab.close()
        db.close()


def s5(pw, base, desk_url):
    ab, db, app, desk, relay, _ = setup(pw, base, desk_url)
    try:
        desk.click('[data-vs="call"]')
        check(relay.wait(lambda: app.locator('.vring').count() == 1, 15), 'S5 ça sonne dans l\'app')
        app.clock.fast_forward('00:46')
        desk.click('.vcall [data-v="end"]')   # le coach abandonne aussi (sinon le site, encore en appel, répondrait « occupé »)
        relay.wait(lambda: desk.locator('.vcall').count() == 0, 5)
        check(relay.wait(lambda: app.locator('.vring').count() == 0, 5), 'S5 personne ne répond : la sonnerie s\'arrête')
        app.evaluate('render()')
        check(relay.wait(lambda: app.locator('.visio-missed').count() == 1, 5), 'S5 « Appel manqué » dans Mon coach')
        txt = app.locator('.visio-missed').inner_text() if app.locator('.visio-missed').count() else ''
        check('Appel manqué' in txt and 'max.coach' in txt, f'S5 texte : {txt!r}')
        check('Rappeler' in app.locator('.visio-call-cell').inner_text(), 'S5 bouton « Rappeler »')
        T.shot(app, 'chasse-appel-manque-dark')
        app.click('.visio-call-cell')
        check(relay.wait(lambda: T.phase(app) == 'waiting', 10), f'S5 « Rappeler » appelle ({T.phase(app)})')
        if app.locator('.vcall [data-v="end"]').count():
            app.click('.vcall [data-v="end"]')
        relay.wait(lambda: app.locator('.vcall').count() == 0, 5)
        check(app.locator('.visio-missed').count() == 0, 'S5 rappelé : « Appel manqué » effacé')
        check(not app.errors and not desk.errors, f'S5 aucune erreur JS ({app.errors[:2]} {desk.errors[:2]})')
    finally:
        ab.close()
        db.close()


def main():
    with static_server() as desk_url, sync_playwright() as pw:
        base = desk_url.rsplit('coach-web/', 1)[0]
        for name, fn in (('S1', s1), ('S2', s2), ('S3', s3), ('S4', s4), ('S5', s5)):
            if name in ONLY:
                try:
                    fn(pw, base, desk_url)
                except Exception as e:   # un parcours qui plante compte comme un échec, les suivants tournent
                    check(False, f'{name} exception : {e!r}'[:500])
    print(f'\n{len(FAILS)} échec(s)')
    sys.exit(1 if FAILS else 0)


if __name__ == '__main__':
    main()
