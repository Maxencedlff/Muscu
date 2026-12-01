"""Captures de la fiche App Store, tous formats (thème clair) : écrans réels de l'app dans la coquille iOS simulée.

Formats (Apple, « Screenshot specifications », relu le 01/12/2026) : iPhone 6,9 pouces (440 × 956 points @3x =
1320 × 2868), iPhone 6,3 pouces (402 × 874 @3x = 1206 × 2622, le format qu'Apple dit « required ») et iPad 13 pouces
(1032 × 1376 @2x = 2064 × 2752). PNG RGB sans couche alpha.

Coquille : faux Capacitor et faux Supabase de tests/fake_account.py (Native.isNative vrai, aucune requête ne sort),
visio planifiée par tests/fake_visio.py, marges de sécurité de l'appareil simulées (fixtures.simulate_safe_area) et
laissées vides : aucune fausse barre d'état. Horloge figée (jeudi 19 novembre 2026, 18 h 30 à Paris), données de
tests/donnees_realistes.py (6 mois d'entraînement). Côté coach, la seule élève visible est « nina.fit ».
Aucun écran d'achat : le verrou payant est éteint (PAYWALL_LAUNCHED faux) ; chaque capture est refusée si son texte
parle d'abonnement, d'essai ou d'« Accès complet ».

Lancer depuis la racine du dépôt (un serveur local sur un port libre, WebKit sans fenêtre) :
    python3 -m http.server 8853 --bind 127.0.0.1 &
    PPL_URL=http://127.0.0.1:8853/ env -u WAYLAND_DISPLAY -u DISPLAY flock /tmp/ppl-e2e.lock \
        python3 store/captures_store.py [dossier de sortie] [--formats iphone69,iphone63,ipad13] [--only 01,05]
Sortie par défaut : store/screenshots/app-store/<format>/NN-nom.png.
"""
import argparse
import datetime
import json
import os
import re
import sys
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'tests'))
from fixtures import (PARIS, days_back_ms, freeze_clock, local_ms, seed, settle, simulate_safe_area,  # noqa: E402
                      track_idle, IOS_UA, IPAD_UA)
from donnees_realistes import six_mois  # noqa: E402
from fake_account import FAKE_ACCOUNT  # noqa: E402
from fake_visio import FAKE_VISIO  # noqa: E402
from PIL import Image  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

URL = os.environ.get('PPL_URL', 'http://127.0.0.1:8853/')
NOW = local_ms(2026, 11, 19, 18, 30, tz=PARIS)
STUDENT = 'nina.fit'          # seul pseudo d'élève visible côté coach
COACH = 'coach.alex'
INVITE = 'K7MD4PQX9TRW'        # code coach affiché « K7MD 4PQX 9TRW »

FORMATS = {
    'iphone69': ('iPhone 6,9 pouces (1320x2868)', (440, 956), 3, (62, 0, 34, 0), IOS_UA),
    'iphone63': ('iPhone 6,3 pouces (1206x2622)', (402, 874), 3, (62, 0, 34, 0), IOS_UA),
    'ipad13': ('iPad 13 pouces (2064x2752)', (1032, 1376), 2, (24, 0, 20, 0), IPAD_UA),
}
# Mots interdits dans une capture (la 1.0 sort sans abonnement)
FORBIDDEN = re.compile(r'Accès complet|abonnement|Abonné|essai gratuit|S\'abonner|Premium', re.I)


# ── Données ─────────────────────────────────────────────────

def iso(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, ZoneInfo(PARIS)).date().isoformat()


def defis():
    """100 pompes par jour depuis 18 jours (2 jours manqués, 63 aujourd'hui), 20 tractions depuis 8 jours."""
    def jour(n):
        return iso(days_back_ms(NOW, n, 12, tz=PARIS))

    def ajout(k, n, h, nb):
        return {'id': f'e{k}{n}x{h}', 'n': nb, 'at': days_back_ms(NOW, n, h, tz=PARIS)}
    pompes = {jour(n): ([ajout('p', n, 8, 40)] if n in (11, 6) else [ajout('p', n, 8, 30), ajout('p', n, 12, 40), ajout('p', n, 19, 30)])
              for n in range(18, 0, -1)}
    pompes[jour(0)] = [ajout('p', 0, 8, 30), ajout('p', 0, 13, 33)]
    tractions = {jour(n): [ajout('t', n, 9, 10), ajout('t', n, 18, 10)] for n in range(8, 0, -1)}
    tractions[jour(0)] = [ajout('t', 0, 9, 12)]
    return {
        'dpompes1': {'id': 'dpompes1', 'name': 'Pompes', 'measure': 'reps', 'goals': [{'from': jour(18), 'n': 100}], 'start': jour(18),
                     'length': 30, 'remind': None, 'pauses': [], 'at': days_back_ms(NOW, 18, 8, tz=PARIS), 'log': pompes, 'gone': []},
        'dtract01': {'id': 'dtract01', 'name': 'Tractions pronation', 'measure': 'reps', 'goals': [{'from': jour(8), 'n': 20}], 'start': jour(8),
                     'length': 0, 'remind': None, 'pauses': [], 'at': days_back_ms(NOW, 8, 9, tz=PARIS), 'log': tractions, 'gone': []},
    }


with open(os.path.join(HERE, '..', 'data', 'foods.json'), encoding='utf-8') as fh:
    FOODS = {r[0]: r for r in json.load(fh)['foods']}


def food(code, g, iid):
    r = FOODS[code]
    return {'id': iid, 'name': r[1], 'food': code, 'fam': r[2], 'g': g, 'per': {'k': r[3], 'p': r[4], 'c': r[5], 'f': r[6]}}


RIZ, POULET, OEUF, BANANE, HUILE = 9104, 36018, 22010, 13005, 17270
DIET = {'name': 'Prise de masse', 'targets': {'kcal': 2600, 'p': 160}, 'meals': [
    {'id': 'm1', 'name': 'Petit-déjeuner', 'items': [food(OEUF, 150, 'i1'), food(BANANE, 120, 'i2')]},
    {'id': 'm2', 'name': 'Déjeuner', 'note': 'Pèse le riz cuit.', 'items': [food(RIZ, 200, 'i3'), food(POULET, 150, 'i4'), food(HUILE, 10, 'i5')]},
    {'id': 'm3', 'name': 'Collation', 'items': [food(BANANE, 120, 'i6')]},
    {'id': 'm4', 'name': 'Dîner', 'items': [food(RIZ, 150, 'i7'), food(POULET, 120, 'i8')]},
]}


def app_data():
    d = six_mois(now_ms=NOW)
    d['defis'] = defis()
    d['dietPlans'] = {'d_masse01': DIET}
    d['dietEmptyDays'] = False
    d['dietActive'] = 'd_masse01'
    d['dietLog'] = {iso(NOW): {'plan': 'd_masse01', 'done': ['m1', 'm2', 'm3'], 'swaps': {}}}
    d['tour'] = 'seen'
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


LABELS = {'push': 'Pousser', 'pull': 'Tirer', 'legs': 'Jambes'}


def student_sessions():
    """Séances de nina.fit vues par son coach : les 6 dernières semaines du jeu réaliste."""
    out = []
    for h in six_mois(now_ms=NOW)['history']:
        if h['date'] < NOW - 42 * 86400_000:
            break
        if h['programme'] != 'ppl':
            continue
        out.append({'id': 'n' + h['id'], 'date': h['date'], 'duration': h['duration'], 'programme': 'ppl', 'category': h['category'],
                    'label': LABELS[h['category']], 'notes': h['notes'], 'bodyKg': 61,
                    'exercises': [{'name': e['name'], 'sets': e['sets']} for e in h['exercises']]})
    return out


PLAN_TEXT = """Programme haut / bas - 4 jours

LUNDI - HAUT
- DC 4x6-8 2min30
- Rowing barre 4x8 2min
- DM haltères 3x10 1'30
- Tractions 3x max
A1) Curl haltères 3x12
A2) Ext triceps corde 3x12

MARDI - BAS
Squat 5x5 à 100 kg, 3 min de repos
RDL 4x8
Presse 3x12
Leg curl 3x12
Mollets 4x15-20"""


# ── Outils ──────────────────────────────────────────────────

def new_page(browser, fmt):
    _, (w, h), dpr, safe, ua = FORMATS[fmt]
    ctx = browser.new_context(viewport={'width': w, 'height': h}, screen={'width': w, 'height': h}, device_scale_factor=dpr,
                              is_mobile=True, has_touch=True, user_agent=ua, color_scheme='light', service_workers='block',
                              locale='fr-FR', timezone_id=PARIS)
    track_idle(ctx)
    simulate_safe_area(ctx, safe)
    page = ctx.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    freeze_clock(page, NOW)
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_VISIO)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda r: r.abort())
    seed(page, 'light', app_data(), extra={'ppl_welcome_seen': '1'}, url=URL)
    settle(page)
    return page


def clean(page):
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
    settle(page)


def snap(page, out, name):
    clean(page)
    txt = page.evaluate("() => document.body.innerText")
    bad = FORBIDDEN.findall(txt)
    if bad:
        raise SystemExit(f'{name} : texte interdit à l\'écran {bad}')
    if page.errors:
        raise SystemExit(f'{name} : erreur JS {page.errors[:2]}')
    path = os.path.join(out, name + '.png')
    page.screenshot(path=path)
    Image.open(path).convert('RGB').save(path, optimize=True)   # sans couche alpha
    print(path, flush=True)


def tab(page, name):
    page.evaluate(f"switchTab('{name}', {{ reset: true }})")
    settle(page)


def scroll_to(page, sel, block='start', offset=0):
    page.locator(sel).first.evaluate(f"(e, o) => {{ e.scrollIntoView({{ block: '{block}' }}); if (o) (document.scrollingElement).scrollBy(0, o); }}", offset)
    settle(page)


# ── Écrans ──────────────────────────────────────────────────

def s_seance(page):
    tab(page, 'train')
    page.locator('[data-action="start-session"]').first.click()
    page.wait_for_selector('.view.session')
    # Séance commencée il y a 24 min (sinon le chrono dit 0:01)
    page.evaluate("activeSession.startedAt = Date.now() - 24 * 60_000; render()")
    settle(page)
    for si in range(2):
        page.click(f'[data-action="validate-set"][data-ei="0"][data-si="{si}"]')
        settle(page)
        page.clock.run_for(400)    # délai de garde des reps en réserve
        page.click(f'[data-action="set-rir"][data-ei="0"][data-si="{si}"][data-rir="{2 - si}"]')
        settle(page)
    page.clock.run_for(9000)       # « Série validée · Annuler » parti, repos entamé
    settle(page)


def s_accueil(page):
    tab(page, 'train')


def s_progres(page):
    tab(page, 'progress')


def s_import(page):
    tab(page, 'program')
    page.evaluate("routeTo('prog-add')")
    page.wait_for_selector('.view.prog-add [data-action="plan-import"]')
    page.click('.view.prog-add [data-action="plan-import"]')
    page.wait_for_selector('#pimpText')
    page.fill('#pimpText', PLAN_TEXT)
    page.click('[data-action="pimp-read"]')
    page.wait_for_selector('.pimp-row')
    settle(page)


def coach_setup(page):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", COACH)
    settle(page)
    uid = page.evaluate("""([s, name, code]) => {
        const me = __sb.meId(); __sb.makeCoach(me);
        const nina = __sb.addPerson({ username: name, avatar: '🌿', social: false, sessions: s });
        __sb.link(me, nina, Date.now() - 45 * 86400000);
        return nina; }""", [student_sessions(), STUDENT, INVITE])
    page.evaluate("uid => { __sb.msg(uid, false, 'Super séance hier, le squat passe mieux !'); }", uid)
    page.evaluate('coachRefresh()')
    settle(page)
    page.wait_for_function('() => typeof visio === "undefined" || visio.available !== undefined', timeout=5000)
    return uid


def s_coach(page):
    uid = coach_setup(page)
    page.evaluate(f"switchTab('friends'); navigate(makeRoute('coach-student', '{uid}'))")
    page.wait_for_selector('.coach-student-view')
    settle(page)
    page.wait_for_timeout(400)


def s_nutrition(page):
    tab(page, 'train')
    page.evaluate("navigate('nutrition')")
    page.wait_for_selector('.nutrition-view .diet-sum')
    settle(page)


def s_visio(page):
    uid = coach_setup(page)
    # Deux visios planifiées avec nina.fit : demain 18 h acceptée, mardi prochain 19 h en attente
    page.evaluate("""async ([uid, a, b]) => { await visioPropose(uid, a, 30); await visioPropose(uid, b, 45);
        const c = __sb.vi.calls.find(x => x.startsAt === a); if (c) c.state = 'accepted';
        await visioRefresh(); }""", [uid, local_ms(2026, 11, 20, 18, 0, tz=PARIS), local_ms(2026, 11, 24, 19, 0, tz=PARIS)])
    page.evaluate(f"switchTab('friends'); navigate(makeRoute('coach-student', '{uid}'))")
    page.wait_for_selector('.coach-student-view .visio-call-cell')
    settle(page)
    scroll_to(page, '.coach-student-view .visio-group', 'center')


def s_defis(page):
    tab(page, 'train')
    page.evaluate("navigate(makeRoute('defi', 'dpompes1'))")
    page.wait_for_selector('.defi-view')
    settle(page)


SCREENS = [('01', 'seance', s_seance), ('02', 'accueil', s_accueil), ('03', 'progres', s_progres),
           ('04', 'import-programme', s_import), ('05', 'coach', s_coach), ('06', 'nutrition', s_nutrition),
           ('07', 'visio', s_visio), ('08', 'defis', s_defis)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out', nargs='?', default=os.path.join(HERE, 'screenshots', 'app-store'))
    ap.add_argument('--formats', default=','.join(FORMATS))
    ap.add_argument('--only', default='')
    a = ap.parse_args()
    only = {x for x in a.only.split(',') if x}
    with sync_playwright() as p:
        browser = p.webkit.launch(headless=True)
        try:
            for fmt in a.formats.split(','):
                out = os.path.join(a.out, FORMATS[fmt][0])
                os.makedirs(out, exist_ok=True)
                for num, name, fn in SCREENS:
                    if only and num not in only:
                        continue
                    page = new_page(browser, fmt)
                    try:
                        fn(page)
                        snap(page, out, f'{num}-{name}')
                    finally:
                        page.context.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
