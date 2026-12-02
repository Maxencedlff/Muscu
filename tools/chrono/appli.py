"""Lancement commun de l'app pour les outils de mesure (tools/chrono/chrono.py, tools/chrono/responsive.py).

Comme les tests Playwright (tests/fixtures.py), et jamais la prod :
- l'app est servie en local par un serveur HTTP de ce processus (port libre choisi par le système, jamais 8731,
  celui des tests et de la CI) ;
- le faux serveur Supabase et la fausse coquille iOS de tests/fake_account.py remplacent le vrai compte ;
- TOUTE requête vers une autre adresse que 127.0.0.1 / localhost est coupée et comptée (mémoire
  feedback_tests_prod_egress : des captures en prod ont fait dépasser le quota Supabase de Gre&Co) ;
- une seule session par contexte : données, compte coach et cache HTTP préparés une fois, réutilisés pour
  toutes les mesures d'un même appareil.

Règles du PC : un seul outil de navigateur à la fois (verrou /tmp/ppl-e2e.lock partagé avec les tests),
sans fenêtre (DISPLAY et WAYLAND_DISPLAY retirés avant le lancement), son coupé.
"""
import contextlib
import fcntl
import functools
import http.server
import json
import os
import re
import sys
import threading
from pathlib import Path

DEPOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(DEPOT / 'tests'))
import fixtures as fx
from donnees_realistes import six_mois
from fake_account import FAKE_ACCOUNT

VERROU = '/tmp/ppl-e2e.lock'
PORT_INTERDIT = 8731   # serveur des tests et de la CI : jamais pris par ces outils
HORS_LOCAL = re.compile(r'^https?://(?!127\.0\.0\.1[:/]|localhost[:/]).*')


@contextlib.contextmanager
def verrou():
    """Un seul outil de navigateur à la fois sur le PC (même verrou que les lots E2E lancés à la main)."""
    with open(VERROU, 'a') as fh:
        try:
            fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f'{VERROU} pris par un autre lot de navigateurs : en attente…', flush=True)
            fcntl.flock(fh, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh, fcntl.LOCK_UN)


def sans_fenetre():
    """Aucun navigateur ne s'affiche sur l'écran de Maxence (WSLg) : variables d'affichage retirées."""
    for k in ('DISPLAY', 'WAYLAND_DISPLAY'):
        os.environ.pop(k, None)


class _Discret(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@contextlib.contextmanager
def serveur():
    """Sert le dépôt en local sur un port libre ; rend l'adresse (« http://127.0.0.1:PORT/ »)."""
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(_Discret, directory=str(DEPOT)))
    if srv.server_address[1] == PORT_INTERDIT:   # tiré au sort par le système : on en reprend un autre
        srv.server_close()
        srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(_Discret, directory=str(DEPOT)))
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        yield f'http://127.0.0.1:{srv.server_address[1]}/'
    finally:
        srv.shutdown()
        srv.server_close()


# ── Profils d'appareils (tailles en points ; marges de sécurité simulées comme tests/fixtures.py) ──
def profil(nom, p):
    """(profil Playwright, marges) d'un appareil : ceux de tests/fixtures.py, ou les largeurs du contrôle responsive."""
    if nom in LARGEURS:
        return LARGEURS[nom]
    return fx.device_profile(p, nom), fx.safe_insets(nom)


LARGEURS = {
    # iPhone SE 1re génération / petits Android : la plus petite largeur encore vendue
    '320': fx._ios(320, 568, (20, 0, 0, 0), dpr=2),
    # iPhone SE 2e/3e génération, 12/13 mini
    '375': fx._ios(375, 667, (20, 0, 0, 0), dpr=2),
    # iPhone 14 Plus / 15 Plus / 16 Plus
    '430': fx._ios(430, 932, (59, 0, 34, 0)),
    'iPad portrait': fx._ipad(834, 1194),     # iPad 11 pouces
    'iPad paysage': fx._ipad(1194, 834),
}


# ── Données : 6 mois d'entraînement, mensurations, un plan de nutrition (comme tests/test_ecrans_recents.py) ──
def _aliment(foods, code, g, iid):
    r = foods[code]
    return {'id': iid, 'name': r[1], 'food': code, 'fam': r[2], 'g': g, 'per': {'k': r[3], 'p': r[4], 'c': r[5], 'f': r[6]}}


def donnees(now_ms):
    with open(DEPOT / 'data' / 'foods.json', encoding='utf-8') as fh:
        foods = {r[0]: r for r in json.load(fh)['foods']}
    d = six_mois(now_ms=now_ms)
    d['bodyMeasures'] = {'waist': [{'date': fx.days_back_ms(now_ms, 7 * i + 1, 9), 'cm': round(82 + 0.4 * i, 1)} for i in range(10)],
                         'chest': [{'date': fx.days_back_ms(now_ms, 14 * i + 1, 9), 'cm': round(101 - 0.5 * i, 1)} for i in range(5)]}
    a = functools.partial(_aliment, foods)
    d['dietPlans'] = {'d_masse01': {'name': 'Prise de masse', 'targets': {'kcal': 2600, 'p': 160}, 'meals': [
        {'id': 'm1', 'name': 'Petit-déjeuner', 'items': [a(22010, 150, 'i1'), a(13005, 120, 'i2')]},
        {'id': 'm2', 'name': 'Déjeuner', 'items': [a(9104, 200, 'i3'), a(36018, 150, 'i4'), a(17270, 10, 'i5')]},
        {'id': 'm3', 'name': 'Dîner', 'items': [a(9104, 150, 'i7'), a(36018, 120, 'i8')]}]}}
    d['dietEmptyDays'] = False
    d['dietActive'] = 'd_masse01'
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


def seances_lea(now_ms):
    out = []
    for i, (lab, cat) in enumerate([('Push', 'push'), ('Legs', 'legs'), ('Pull', 'pull')]):
        out.append({'id': f'lea{i}', 'date': fx.days_back_ms(now_ms, i + 1, 10), 'duration': 55 * 60_000, 'programme': 'ppl',
                    'category': cat, 'label': lab,
                    'exercises': [{'name': 'Squat barre', 'sets': [{'weight': '70', 'reps': '6'}] * 3}]})
    return out


# Compte connecté (faux serveur), social activé, rôle coach avec deux élèves : les écrans du coach et du social
# ont quelque chose à montrer. Identifiants rangés dans window.__chronoIds pour les routes des écrans.
PREPARER = """async (sessions) => {
    await accountSignInWith('apple', async () => 'add');
    await accountSaveProfile({ username: 'max' });
    await socialEnable(true);
    const me = __sb.meId();
    __sb.makeCoach(me);
    const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', sessions });
    const tom = __sb.addPerson({ username: 'tom', avatar: '🐻' });
    __sb.follow(me, lea, 'accepted'); __sb.follow(lea, me, 'accepted'); __sb.follow(tom, me, 'pending');
    __sb.link(me, lea, Date.now() - 20 * 86400000);
    __sb.link(me, tom);
    __sb.msg(lea, false, "J'ai senti mon épaule sur le développé, je baisse la charge ?", Date.now() - 3 * 3600e3);
    await socialRefresh(); await socialLoadFeed(''); await coachRefresh(); render();
    window.__chronoIds = { me, lea, tom };
}"""

# Outils de mesure dans la page (posés avant l'app ; les fonctions de l'app sont lues à l'appel) :
#   aller(onglet, pile) : place la navigation sur une pile d'écrans sans transition (point de départ, non mesuré) ;
#   repos(t0)           : attend l'app au repos (window.__idle de tests/fixtures.py) et rend le temps écoulé
#                         depuis t0 jusqu'au premier instant de repos (ms), l'écran affiché et la raison d'un échec ;
#   t0                  : instant du dernier toucher (touchstart / pointerdown, phase de capture).
OUTILS_PAGE = r"""(() => {
  const C = window.__chrono = { t0: 0 };
  const debut = () => { C.t0 = performance.now(); };
  addEventListener('touchstart', debut, { capture: true, passive: true });
  addEventListener('pointerdown', e => { if (performance.now() - C.t0 > 50) debut(); }, { capture: true, passive: true });
  C.aller = (onglet, pile) => {
    const n = navClone(nav); n.tab = onglet; n.stacks[onglet] = pile;
    navCommit(n, 'none', 'replace');
  };
  C.repos = async (t0, max = 15000) => {
    const S = window.__idle, tok = {};
    while (!S.quiet(tok)) {
      if (performance.now() - t0 > max) return { ms: null, vue: window.view, pourquoi: S.why() };
      await new Promise(r => setTimeout(r, 4));
    }
    return { ms: S.since - t0, vue: window.view };
  };
})();"""


@contextlib.contextmanager
def session_app(browser, url, nom_appareil, p, theme='dark', now_ms=None, animations_reelles=False):
    """Un contexte = une session préparée une fois (données, compte coach, cache HTTP) ; rend (page, bloquees).
    bloquees : adresses hors local coupées (preuve que rien n'est parti vers la prod)."""
    import time
    now_ms = now_ms or int(time.time() * 1000)
    prof, marges = profil(nom_appareil, p)
    ctx = browser.new_context(**prof, color_scheme=theme, service_workers='block', locale='fr-FR')
    bloquees = []
    def couper(route):
        bloquees.append(route.request.url)
        route.abort()
    ctx.route(HORS_LOCAL, couper)
    ctx.add_init_script(fx.IDLE_TRACKER)
    if not animations_reelles:
        ctx.add_init_script(fx.FAST_ANIMATIONS)
    if marges:
        fx.simulate_safe_area(ctx, marges)
    ctx.add_init_script(f"window.__fakeOpts = {json.dumps({'oldAccounts': True})};")
    ctx.add_init_script(FAKE_ACCOUNT)
    ctx.add_init_script(OUTILS_PAGE)
    page = ctx.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    try:
        fx.seed(page, theme, donnees(now_ms), extra={'ppl_welcome_seen': '1'}, url=url)
        fx.settle(page)
        page.evaluate("() => { data.tour = 'seen'; save(true); if (typeof tourClose === 'function') tourClose(); }")
        page.evaluate(PREPARER, seances_lea(now_ms))
        fx.settle(page)
        yield page, bloquees
    finally:
        ctx.close()
