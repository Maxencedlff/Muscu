"""Scanner un aliment (docs/NUTRITION_V1.md, « Scanner un produit ») : feuille « Ajouter un aliment » avec
recherche en tête puis « Produit de marque ? Scanner » (18/11), produit trouvé sur Open Food Facts (fiche, grammes, kcal et macros, source),
déjà scanné (retrouvé sans réseau), introuvable (« Créer l'aliment », code gardé), hors ligne (« Réessayer »),
caméra refusée, et sans module natif (« Produit de marque ? Saisir le code-barres »).

Le module natif MdlfScanner est simulé (window.Capacitor, comme tests/test_coffre.py) et Open Food Facts est
intercepté (route Playwright) : aucune requête ne sort. Captures : $PPL_SCRATCH/shots/lotscan/.
Lancer : python3 test_scan_aliment.py (sans PPL_DEVICES : iPhone 13, SE, 17, 17 Pro Max et Air, clair et sombre)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'scan'
R = Results(LOT)
NOW = local_ms(2026, 11, 9, 12, 30, tz=PARIS)

FOUND, UNKNOWN, OFFLINE, POT = '3017620422003', '96385074', '4006381333931', '3760000000123'
PRODUCT = {'status': 1, 'code': FOUND, 'product': {'product_name': 'Pâte à tartiner noisettes', 'brands': 'Marque Test, Groupe',
           'quantity': '400 g', 'nutriments': {'energy-kcal_100g': 539, 'energy-kj_100g': 2252, 'proteins_100g': 6.3,
                                               'carbohydrates_100g': 57.5, 'fat_100g': 30.9, 'salt_100g': 0.107}}}
SKYR = {'status': 1, 'code': OFFLINE, 'product': {'product_name_fr': 'Skyr nature', 'brands': 'Laiterie',
        'nutriments': {'energy-kj_100g': 264, 'proteins_100g': 11, 'carbohydrates_100g': 4, 'fat_100g': 0.2}}}

# Yaourts en paquet de 4 : l'unité du paquet (« 1 pot », 125 g) est proposée (js/data/food-portions.js, offPortion)
YAOURT = {'status': 1, 'code': POT, 'product': {'product_name_fr': 'Yaourt nature', 'brands': 'Ferme', 'quantity': '4 x 125 g',
          'serving_size': '125 g', 'nutriments': {'energy-kcal_100g': 60, 'proteins_100g': 4.2, 'carbohydrates_100g': 5, 'fat_100g': 2.5}}}

# Coquille iOS factice : seul MdlfScanner répond ; window.__scan règle la prochaine lecture
FAKE_SHELL = __import__('no_prod').NO_PROD_JS + """
window.__scan = { code: null, type: 'ean13', mode: 'ok' };
window.__scanCalls = 0;
const err = code => { const e = new Error(code); e.code = code; return e; };
const scanner = { scan: async () => { window.__scanCalls++;
  const s = window.__scan;
  if (s.mode === 'cancel') throw err('CANCELED');
  if (s.mode === 'denied') throw err('DENIED');
  return { code: s.code, type: s.type }; } };
window.Capacitor = {
  isNativePlatform: () => true,
  getPlatform: () => 'ios',
  isPluginAvailable: n => n === 'MdlfScanner',
  registerPlugin: name => name === 'MdlfScanner' ? scanner
    : name === 'App' ? { addListener: async () => ({ remove() {} }), getInfo: async () => ({ build: '41', version: '1.2' }) }
    : new Proxy({}, { get: (_, m) => (m === 'then' ? undefined : async () => ({})) }),
};
"""


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def plan_json():
    d = ppl_v2_today(now_ms=NOW)
    d['dietPlans'] = {'d_scan01': {'name': 'Mon plan', 'meals': [
        {'id': 'm1', 'name': 'Petit-déjeuner', 'items': []}, {'id': 'm2', 'name': 'Collation', 'items': []}]}}
    d['dietEmptyDays'] = False   # mode pré-rempli (son propre plan commence vide par défaut depuis le 13/11)
    d['dietActive'] = 'd_scan01'
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


class Off:
    """Open Food Facts simulé : réponses par code, requêtes notées (aucune ne sort)."""
    def __init__(self, page):
        self.calls, self.mode = [], {}
        page.route('https://world.openfoodfacts.org/**', self.handle)

    def handle(self, route):
        req = route.request
        code = req.url.split('/product/')[1].split('.json')[0]
        self.calls.append({'url': req.url, 'headers': req.headers, 'code': code})
        mode = self.mode.get(code, 'unknown')
        if mode == 'offline':
            return route.abort('internetdisconnected')
        if mode == 'unknown':
            return route.fulfill(status=404, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'},
                                 body=json.dumps({'status': 0, 'status_verbose': 'product not found', 'code': code}))
        body = {FOUND: PRODUCT, POT: YAOURT}.get(code, SKYR)
        route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(body))


def open_plan(page, theme, shell=True):
    if shell:
        page.add_init_script(FAKE_SHELL)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    off = Off(page)
    seed(page, theme, plan_json(), extra={'ppl_welcome_seen': '1'})
    settle(page)
    page.evaluate("navigate(makeRoute('diet-plan', 'd_scan01'))")
    page.wait_for_selector('.diet-plan-view')
    page.locator('[data-action="diet-compose"]').click() if page.locator('[data-action="diet-compose"]').count() else None   # plan perso vide : repas types facultatifs, cachés
    page.wait_for_selector('.diet-plan-view [data-action="diet-add-food"]')
    return off


def add_food_sheet(page, meal=0):
    page.locator('[data-action="diet-add-food"]').nth(meal).click()
    page.wait_for_selector('.diet-cand--scan')
    settle(page)


def scan(page, code, mode='ok', type_='ean13'):
    page.evaluate('([c, m, t]) => { window.__scan = { code: c, mode: m, type: t }; }', [code, mode, type_])
    page.click('.diet-cand--scan')


def sheet_layout(page, t, name):
    settle(page)   # fin des animations de la feuille (mesures stables)
    small = page.evaluate("""[...document.querySelectorAll('.sheet-root button, .ios-dialog button')].filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden')
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map(e => e.textContent.trim().slice(0, 30))""")
    R.check(not small, f'{t} {name} : cibles de 44 pt {small}')
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {name} : pas de défilement horizontal')
    over = page.evaluate("""[...document.querySelectorAll('.sheet-root .fscan *, .sheet-root .diet-cand__name')].filter(e => e.offsetParent && e.children.length === 0 && !e.closest('.sr-text')
        && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => e.textContent.trim().slice(0, 30))""")
    R.check(not over, f'{t} {name} : aucun texte coupé {over}')
    R.check(not page.errors, f'{t} {name} : aucune erreur JS {page.errors[:2]}')


def t_scan(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        off = open_plan(page, theme)
        add_food_sheet(page)
        # Recherche en tête, le scan juste dessous (18/11 : la base Ciqual suffit, le scan sert aux produits de marque)
        order = page.evaluate("[...document.querySelector('.diet-pick').children].map(e => e.className.split(' ').pop() || e.id)")
        R.check(order[:2] == ['diet-pick__search', 'diet-cand--scan'], f'{t} feuille : la recherche, puis « Produit de marque ? Scanner » {order[:3]}')
        R.check(page.inner_text('.diet-cand--scan').strip().replace('\u00a0', ' ') == 'Produit de marque ? Scanner' and page.locator('.diet-cand--scan svg use[href="#i-barcode"]').count() == 1,
                f'{t} feuille : « Produit de marque ? Scanner » et son icône')
        sheet_layout(page, t, 'feuille Ajouter un aliment')
        page.evaluate('document.activeElement.blur()')   # capture sans clavier
        shot(page, LOT, f'1-feuille-scanner-{t}')

        # 1. Trouvé : fiche, source, 30 g → kcal et macros
        off.mode[FOUND] = 'found'
        scan(page, FOUND)
        page.wait_for_selector('.fscan__name')
        R.check(page.inner_text('.fscan__name') == 'Marque Test · Pâte à tartiner noisettes', f'{t} trouvé : « Marque · Nom »')
        txt = page.inner_text('.sheet-root .fscan').replace(' ', ' ').replace(' ', ' ')
        R.check('539 kcal' in txt and '6,3 g' in txt and '57,5 g' in txt and '30,9 g' in txt and '0,11 g' in txt, f'{t} trouvé : valeurs pour 100 g et sel')
        R.check('Open Food Facts' in txt and 'ODbL' in txt and 'contributeurs' in txt, f'{t} trouvé : source et licence sur la fiche')
        R.check(len(off.calls) == 1, f'{t} trouvé : une requête ({len(off.calls)})')
        h = off.calls[0]['headers']
        R.check(h.get('x-user-agent') == 'MDLF Training/1.2 (iOS)' and '@' not in json.dumps(h) and 'cookie' not in h, f'{t} requête : User-Agent de l\'app, sans contact ni cookie ({h.get("x-user-agent")})')
        R.check('fields=product_name,product_name_fr,brands,nutriments,quantity,serving_size,serving_quantity' in off.calls[0]['url'], f'{t} requête : champs demandés (portion comprise)')
        R.check(page.locator('.sheet-root .qty__mode').count() == 0, f'{t} sans unité connue : grammes seuls, comme avant')
        R.check(page.evaluate(f"dietFoodByCode(data.dietFoods, '{FOUND}')?.src") == 'off', f'{t} trouvé : gardé dans Mes aliments')
        page.fill('#fscanG', '30')
        tot = page.inner_text('#fscanTotal').replace(' ', ' ')
        R.check('30 g : 162 kcal' in tot, f'{t} 30 g : kcal recalculées ({tot!r})')
        R.check('grammes de protéines' in page.text_content('#fscanTotal .sr-text'), f'{t} VoiceOver : total en toutes lettres')
        page.focus('.fscan__name')   # capture sans clavier (focus rendu au titre de la fiche, comme à l'ouverture)
        sheet_layout(page, t, 'produit trouvé')
        shot(page, LOT, f'2-produit-trouve-{t}')
        page.click('.sheet__btn--confirm')
        settle(page)
        it = page.evaluate("data.dietPlans.d_scan01.meals[0].items[0]")
        R.check(it and it['g'] == 30 and it['src'] == 'off' and it['per']['k'] == 539, f'{t} ajouté au repas : 30 g, source off ({it})')
        R.check('162 kcal' in page.inner_text('.diet-plan-view').replace(' ', ' '), f'{t} plan : 162 kcal affichées')
        R.check('Open Food Facts' in page.inner_text('.diet-plan-view'), f'{t} plan : attribution au pied')

        # 2. Déjà scanné : retrouvé sans réseau
        off.mode[FOUND] = 'offline'
        add_food_sheet(page, 1)
        scan(page, FOUND)
        page.wait_for_selector('.fscan__name')
        R.check(len(off.calls) == 1, f'{t} déjà scanné : aucune requête ({len(off.calls)})')
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(page.evaluate("data.dietPlans.d_scan01.meals[1].items[0]?.g") == 100, f'{t} déjà scanné : 100 g d\'office')

        # 3. Introuvable : « Créer l'aliment », code gardé, retrouvé au scan suivant
        add_food_sheet(page, 1)
        scan(page, UNKNOWN, type_='ean8')
        page.wait_for_selector('.fscan__state [data-fscan="create"]')
        R.check(page.inner_text('.fscan__title') == 'Produit introuvable', f'{t} introuvable : titre')
        R.check(page.evaluate("getComputedStyle(document.querySelector('.sheet-root .sheet__btn--confirm')).visibility") == 'hidden', f'{t} introuvable : pas de « Ajouter »')
        sheet_layout(page, t, 'introuvable')
        shot(page, LOT, f'3-introuvable-{t}')
        page.click('[data-fscan="create"]')
        page.wait_for_selector('#dietFoodName')
        R.check(page.input_value('#dietFoodName') == '' and '9638 5074' in page.inner_text('.diet-form').replace(' ', ' '), f'{t} création : nom vide, code rappelé')
        page.fill('#dietFoodName', 'Barre protéinée')
        for k, v in (('P', '30'), ('C', '40'), ('F', '12')):
            page.fill(f'#dietFood{k}', v)
        page.click('.sheet-root .sheet__btn--confirm')
        page.wait_for_selector('.ios-dialog__input')
        page.fill('.ios-dialog__input', '45')
        tap_dialog(page, 'OK')
        settle(page)
        R.check(page.evaluate(f"dietFoodByCode(data.dietFoods, '{UNKNOWN}')?.name") == 'Barre protéinée', f'{t} créé : gardé avec son code')
        R.check(page.evaluate("data.dietPlans.d_scan01.meals[1].items[1]?.g") == 45, f'{t} créé : ajouté au repas')
        n = len(off.calls)
        add_food_sheet(page, 1)
        scan(page, UNKNOWN, type_='ean8')
        page.wait_for_selector('.fscan__name')
        R.check(page.inner_text('.fscan__name') == 'Barre protéinée' and len(off.calls) == n and 'Ton aliment' in page.inner_text('.fscan'),
                f'{t} créé puis rescanné : retrouvé sur l\'appareil')
        page.click('.sheet-root .sheet__btn--cancel')
        settle(page)

        # 4. Hors ligne : « Réessayer » puis trouvé
        off.mode[OFFLINE] = 'offline'
        add_food_sheet(page, 1)
        scan(page, OFFLINE)
        page.wait_for_selector('[data-fscan="retry"]')
        R.check(page.inner_text('.fscan__title') == 'Pas de réseau', f'{t} hors ligne : dit tel quel')
        sheet_layout(page, t, 'hors ligne')
        shot(page, LOT, f'4-hors-ligne-{t}')
        off.mode[OFFLINE] = 'found'
        page.click('[data-fscan="retry"]')
        page.wait_for_selector('.fscan__name')
        txt = page.inner_text('.fscan').replace(' ', ' ')
        R.check(page.inner_text('.fscan__name') == 'Laiterie · Skyr nature' and '63 kcal' in txt, f'{t} réessayé : trouvé, kcal depuis les kJ ({txt[:80]!r})')
        page.click('.sheet-root .sheet__btn--cancel')
        settle(page)
        R.check(page.evaluate(f"!!dietFoodByCode(data.dietFoods, '{OFFLINE}')"), f'{t} annulé après la fiche : produit gardé quand même')

        # 5. Annulé dans le lecteur : rien
        add_food_sheet(page, 1)
        scan(page, None, mode='cancel')
        settle(page)
        R.check(page.locator('.fscan').count() == 0 and page.locator('.ios-dialog').count() == 0, f'{t} lecteur fermé : rien ne s\'ouvre')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_pot(bench, eng, dev, theme):
    """Yaourt scanné (« 4 x 125 g ») : « 1 pot » d'office, équivalence en grammes, unité gardée avec le produit."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        off = open_plan(page, theme)
        off.mode[POT] = 'found'
        add_food_sheet(page)
        scan(page, POT)
        page.wait_for_selector('.fscan__name')
        seg = page.locator('.sheet-root .qty__mode .segmented__btn').all_inner_texts()
        R.check(seg == ['Grammes', 'Pot'] and page.get_attribute('.sheet-root [data-qmode="0"]', 'aria-pressed') == 'true', f'{t} pot : « Grammes | Pot », pot choisi ({seg})')
        eq = page.text_content('.sheet-root #qtyEq [aria-hidden="true"]').replace('\u00a0', ' ').replace('\u202f', ' ')
        R.check(page.input_value('.sheet-root #qtyVal') == '1' and eq == '1 pot · 125 g · 75 kcal', f'{t} pot : 1 pot · 125 g ({eq!r})')
        R.check(page.text_content('.sheet-root #qtyEq .sr-text') == '1 pot, 125 grammes, 75 kilocalories', f'{t} pot : VoiceOver')
        mac = page.text_content('.sheet-root #qtyMacros [aria-hidden="true"]').replace('\u00a0', ' ')
        R.check(mac.startswith('Protéines ') and ' · Glucides ' in mac and page.text_content('#fscanTotal') == '' and page.text_content('.sheet-root #qtyHint') == '',
                f'{t} pot : résumé et macros une seule fois, pas de note de portion (paquet) ({mac!r})')
        page.focus('.fscan__name')
        sheet_layout(page, t, 'yaourt à l\'unité')
        shot(page, LOT, f'6-yaourt-pot-{t}')
        page.click('.sheet-root [data-qstep="1"]')
        R.check(page.input_value('.sheet-root #qtyVal') == '2' and '250 g' in page.text_content('.sheet-root #qtyEq').replace('\u00a0', ' '), f'{t} pot : + → 2 pots, 250 g')
        page.click('.sheet-root [data-qstep="-1"]')
        page.click('.sheet__btn--confirm')
        settle(page)
        it = page.evaluate("data.dietPlans.d_scan01.meals[0].items[0]")
        R.check(it and it['g'] == 125 and it.get('por') == {'n': 1, 'u': 'pot', 'pl': 'pots', 'g': 125}, f'{t} pot : stocké en grammes, unité à côté ({it})')
        R.check(page.evaluate(f"dietFoodByCode(data.dietFoods, '{POT}')?.portion") == {'u': 'pot', 'pl': 'pots', 'g': 125}, f'{t} pot : unité gardée dans Mes aliments')
        R.check('1 pot · 125 g' in page.inner_text('.diet-plan-view').replace('\u00a0', ' ').replace('\u202f', ' '), f'{t} plan : « 1 pot · 125 g »')
        R.check(not page.errors, f'{t} pot : aucune erreur JS {page.errors[:2]}')


def t_sans_module(bench):
    """Navigateur (aucun module natif) : « Saisir le code-barres », chiffres vérifiés, même fiche ; caméra refusée."""
    for theme in THEMES:
        t = tag('iPhone 13', theme)
        with bench.frozen_page(NOW, 'webkit', 'iPhone 13', theme) as page:
            off = open_plan(page, theme, shell=False)
            off.mode[FOUND] = 'found'
            add_food_sheet(page)
            R.check(page.inner_text('.diet-cand--scan').strip().replace('\u00a0', ' ') == 'Produit de marque ? Saisir le code-barres', f'{t} sans caméra : « Saisir le code-barres »')
            page.click('.diet-cand--scan')
            page.wait_for_selector('.ios-dialog__input')
            R.check(page.get_attribute('.ios-dialog__input', 'inputmode') == 'numeric', f'{t} saisie : clavier numérique')
            page.fill('.ios-dialog__input', '3017620422004')
            tap_dialog(page, 'Rechercher')
            page.wait_for_selector('.ios-dialog__input')
            R.check('ne tient pas' in page.inner_text('.ios-dialog__msg') and page.input_value('.ios-dialog__input') == '3017620422004' and not off.calls,
                    f'{t} saisie fausse : redemandée, chiffres gardés, rien envoyé')
            page.fill('.ios-dialog__input', '3 017620 422003')
            tap_dialog(page, 'Rechercher')
            page.wait_for_selector('.fscan__name')
            R.check(len(off.calls) == 1 and off.calls[0]['code'] == FOUND, f'{t} saisie : même recherche')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')
    with bench.frozen_page(NOW, 'webkit', 'iPhone SE', 'dark') as page:
        open_plan(page, 'dark')
        add_food_sheet(page)
        scan(page, None, mode='denied')
        page.wait_for_selector('.ios-dialog')
        R.check('Réglages › MDLF Training' in page.inner_text('.ios-dialog'), 'caméra refusée : où l\'autoriser')
        tap_dialog(page, 'Taper le code')
        page.wait_for_selector('.ios-dialog__input')
        R.check(page.inner_text('.ios-dialog__title') == 'Code-barres', 'caméra refusée : saisie proposée')
        R.check(not page.errors, f'caméra refusée : aucune erreur JS {page.errors[:2]}')


def t_brouillon_code(bench):
    """Chiffres tapés puis app tuée (scripts bugs du 07/12) : rendus dans le champ à la réouverture, effacés au choix."""
    with bench.frozen_page(NOW, 'webkit', 'iPhone 13', 'dark') as page:
        off = open_plan(page, 'dark', shell=False)
        add_food_sheet(page)
        page.click('.diet-cand--scan')
        page.wait_for_selector('.ios-dialog__input')
        page.locator('.ios-dialog__input').press_sequentially('30176204')
        R.check('30176204' in (page.evaluate("localStorage.getItem('ppl_scan_draft')") or ''), 'code-barres : chiffres gardés à la frappe')
        page.reload()
        page.wait_for_selector('#app > *')
        settle(page)
        page.evaluate("navigate(makeRoute('diet-plan', 'd_scan01'))")
        page.wait_for_selector('.diet-plan-view')
        if page.locator('[data-action="diet-compose"]').count():   # plan vide : repas types cachés, comme open_plan()
            page.locator('[data-action="diet-compose"]').click()
        page.wait_for_selector('.diet-plan-view [data-action="diet-add-food"]')
        add_food_sheet(page)
        page.click('.diet-cand--scan')
        page.wait_for_selector('.ios-dialog__input')
        R.check(page.input_value('.ios-dialog__input') == '30176204', f'code-barres : chiffres rendus après la relance ({page.input_value(".ios-dialog__input")!r})')
        tap_dialog(page, 'Annuler')
        settle(page)
        R.check(page.evaluate("localStorage.getItem('ppl_scan_draft')") is None and not off.calls, 'code-barres : « Annuler » jette le brouillon, rien envoyé')
        R.check(not page.errors, f'code-barres : aucune erreur JS {page.errors[:2]}')


LIVE = '.sheet-root:not(.sheet-root--out)'


def attendre(page, sel, attache=False):
    """wait_for_selector qui dit lequel manque (le message de Playwright n'en garde que la première ligne)."""
    try:
        page.wait_for_selector(sel, state='attached' if attache else 'visible', timeout=15000)
    except Exception:
        raise AssertionError(f'{sel} absent (vue {page.evaluate("typeof currentRoute === \'function\' ? JSON.stringify(currentRoute()) : location.hash")})') from None


def relancer_plan(page):
    """App tuée puis rouverte sur le plan (le stockage est déjà écrit à chaque frappe) ; « Ajouter des repas types »
    déjà choisi : il ne doit pas revenir (dietComposing gardé)."""
    page.reload()
    attendre(page, '#app > *')
    settle(page)
    page.evaluate("navigate(makeRoute('diet-plan', 'd_scan01'))")
    attendre(page, '.diet-plan-view')
    settle(page)


def t_brouillons_nutrition(bench):
    """Tour « nutrition, appli tuée » du 08/12 : aliment perso tapé (depuis « Produit introuvable »), objectifs du jour
    tapés, aliment validé avant la quantité, plan aux repas types vides : rien de perdu à la relance."""
    with bench.frozen_page(NOW, 'webkit', 'iPhone 13', 'dark') as page:
        open_plan(page, 'dark')
        # 1. Formulaire « Nouvel aliment » depuis un code introuvable : six champs et code-barres rendus à la réouverture
        add_food_sheet(page)
        scan(page, UNKNOWN, type_='ean8')
        attendre(page, '.fscan__state [data-fscan="create"]')
        page.click('[data-fscan="create"]')
        attendre(page, '#dietFoodName')
        page.fill('#dietFoodName', 'Barre maison')
        for k, v in (('K', '380'), ('P', '30'), ('C', '40'), ('F', '12'), ('Portion', '45')):
            page.fill(f'#dietFood{k}', v)
        relancer_plan(page)
        R.check(page.locator('[data-action="diet-compose"]').count() == 0 and page.locator('.diet-plan-view [data-action="diet-add-food"]').count() > 0,
                'plan aux repas types vides : « Ajouter des repas types » ne revient pas après la relance')
        # Rouvert par « Créer un aliment » (sans scan) : le code-barres revient avec le brouillon
        add_food_sheet(page)
        page.click('.sheet-root [data-pick="new"]')
        attendre(page, '#dietFoodName')
        vals = {k: page.input_value(f'#dietFood{k}') for k in ('Name', 'K', 'P', 'C', 'F', 'Portion')}
        R.check(vals == {'Name': 'Barre maison', 'K': '380', 'P': '30', 'C': '40', 'F': '12', 'Portion': '45'}, f'nouvel aliment : six champs rendus après la relance ({vals})')
        R.check('9638 5074' in page.inner_text('.diet-form').replace('\u202f', ' ').replace('\u00a0', ' '), 'nouvel aliment : code-barres rendu après la relance')
        # 2. OK : gardé dans Mes aliments tout de suite, avant la quantité ; brouillon effacé
        page.click(f'{LIVE} .sheet__btn--confirm')
        attendre(page, '.ios-dialog__input, .qty__mode')   # une portion : la feuille de quantité en portions
        stored = page.evaluate("JSON.parse(localStorage.getItem('ppl_v2')).dietFoods || []")
        R.check(any(f.get('name') == 'Barre maison' and f.get('code') == UNKNOWN for f in stored), 'aliment perso validé : enregistré avant la quantité')
        R.check(page.evaluate("localStorage.getItem('ppl_draft_food')") is None, 'aliment perso validé : brouillon effacé')
        relancer_plan(page)
        R.check(page.evaluate(f"!!dietFoodByCode(data.dietFoods, '{UNKNOWN}')"), 'aliment perso validé, app tuée pendant la quantité : toujours dans Mes aliments')
        # 3. Objectifs du jour tapés, pas validés : rendus à la réouverture, effacés à l'annulation
        page.click('[data-action="diet-targets"]')
        attendre(page, f'{LIVE} #dietT_kcal', attache=True)
        page.evaluate("""() => { const s = document.querySelector('.sheet-root:not(.sheet-root--out)');
            for (const [id, v] of [['dietT_kcal', '2100'], ['dietT_c', '250']]) { const el = s.querySelector('#' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } }""")
        relancer_plan(page)
        page.click('[data-action="diet-targets"]')
        attendre(page, f'{LIVE} #dietT_kcal', attache=True)
        got = page.evaluate("() => ['dietT_kcal', 'dietT_c'].map(id => document.querySelector('.sheet-root:not(.sheet-root--out) #' + id).value)")
        R.check(got == ['2100', '250'], f'objectifs du jour : saisie rendue après la relance ({got})')
        page.evaluate("document.querySelector('.sheet-root:not(.sheet-root--out) .sheet__btn--cancel').click()")
        page.wait_for_timeout(300)
        if page.locator('.ios-dialog__btn', has_text='Ignorer la saisie').count():
            tap_dialog(page, 'Ignorer la saisie')
        settle(page)
        R.check(page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('ppl_draft_targets'))") == [], 'objectifs du jour : brouillon effacé à l\'annulation')
        R.check(not page.errors, f'brouillons nutrition : aucune erreur JS {page.errors[:2]}')


def t_grand_texte(bench):
    """Texte agrandi (33 px) sur iPhone SE : feuille et fiche sans débordement."""
    css = "(() => { const st = document.createElement('style'); st.textContent = 'html { font: 33px -apple-system, system-ui, sans-serif !important; }'; const put = () => { if (!document.documentElement) return false; document.documentElement.appendChild(st); return true; }; if (!put()) new MutationObserver((m, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true }); })()"
    for theme in THEMES:
        t = tag('iPhone SE', theme) + '-texte-agrandi'
        with bench.frozen_page(NOW, 'webkit', 'iPhone SE', theme) as page:
            page.add_init_script(css)
            off = open_plan(page, theme)
            off.mode[FOUND] = 'found'
            add_food_sheet(page)
            R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} feuille : pas de débordement')
            scan(page, FOUND)
            page.wait_for_selector('.fscan__name')
            page.focus('.fscan__name')
            sheet_layout(page, t, 'fiche')
            shot(page, LOT, f'5-fiche-{t}')
            page.click('.sheet-root .sheet__btn--cancel')
            settle(page)
            off.mode[POT] = 'found'
            add_food_sheet(page)
            scan(page, POT)
            page.wait_for_selector('.sheet-root .qty__mode')
            page.focus('.fscan__name')
            sheet_layout(page, t, 'fiche à l\'unité')
            shot(page, LOT, f'5b-fiche-pot-{t}')


# Appareils du lot : les deux de référence (ERGONOMIE.md) et les iPhone récents (tests/test_ecrans_recents.py)
SCAN_DEVICES = 'iPhone 13,iPhone SE,iPhone 17,iPhone 17 Pro Max,iPhone Air'

if __name__ == '__main__':
    if not os.environ.get('PPL_DEVICES') and not os.environ.get('PPL_DEV'):
        os.environ['PPL_DEVICES'] = SCAN_DEVICES
    run_main(R, [t_scan, t_pot], once=[t_sans_module, t_brouillon_code, t_brouillons_nutrition, t_grand_texte])
