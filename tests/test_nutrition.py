"""Nutrition V1 (docs/NUTRITION_V1.md) : plan de nutrition créé sans coach (Programme › Plans de nutrition, recherche
dans la base Ciqual, quantité, objectifs), journée dans Entraînement › Nutrition (frise, anneau, repas
cochés d'un toucher, repas suivant, remplacement d'un aliment pour la journée), carte de l'accueil
(cocher le prochain repas sans ouvrir l'écran), plan envoyé par le coach (fiche de l'élève, canal des
programmes) et reçu par l'élève (carte de l'accueil, « Utiliser ce plan », Mon coach), base indisponible.

L'app iOS et Supabase sont simulés (tests/fake_account.py) : aucune requête ne sort. Captures :
$PPL_SCRATCH/shots/lotnutrition/ (chaque écran, clair et sombre).
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_nutrition.py (ou run_all.py nutrition).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
import fixtures
fixtures.REAL_ANIMATIONS = True   # vérifie des animations elles-mêmes : pas d'accélération (fixtures.FAST_ANIMATIONS)
from fake_account import FAKE_ACCOUNT

LOT = 'nutrition'
R = Results(LOT)
# Jeudi 5 novembre 2026, 13 h 40 à Paris : « aujourd'hui » et la frise ne dépendent pas du jour du test
NOW = local_ms(2026, 11, 5, 13, 40, tz=PARIS)

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'foods.json'), encoding='utf-8') as fh:
    FOODS = {r[0]: r for r in json.load(fh)['foods']}


def food_item(code, g, iid):
    r = FOODS[code]
    return {'id': iid, 'name': r[1], 'food': code, 'fam': r[2], 'g': g, 'per': {'k': r[3], 'p': r[4], 'c': r[5], 'f': r[6]}}


RIZ, POULET, OEUF, BANANE, HUILE = 9104, 36018, 22010, 13005, 17270
PLAN = {'name': 'Prise de masse', 'targets': {'kcal': 2600, 'p': 160}, 'meals': [
    {'id': 'm1', 'name': 'Petit-déjeuner', 'items': [food_item(OEUF, 150, 'i1'), food_item(BANANE, 120, 'i2')]},
    {'id': 'm2', 'name': 'Déjeuner', 'note': 'Pèse le riz cuit.', 'items': [food_item(RIZ, 200, 'i3'), food_item(POULET, 150, 'i4'), food_item(HUILE, 10, 'i5')]},
    {'id': 'm3', 'name': 'Collation', 'items': [food_item(BANANE, 120, 'i6')]},
    {'id': 'm4', 'name': 'Dîner', 'items': [food_item(RIZ, 150, 'i7'), food_item(POULET, 120, 'i8')]},
]}


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def with_plan(now_ms, log=None):
    d = ppl_v2_today(now_ms=now_ms)
    d['dietPlans'] = {'d_masse01': PLAN}
    d['dietEmptyDays'] = False   # mode pré-rempli (son propre plan commence vide par défaut depuis le 13/11)
    d['dietActive'] = 'd_masse01'
    if log:
        d['dietLog'] = log
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


def open_app(page, theme, ppl_v2=None, account=False):
    if account:
        page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
        page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username):
    page.evaluate("async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }", username)
    settle(page)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def small_targets(page, sel='#app button, .tabbar button'):
    # Rebond du rond coché fini d'abord (.vv-fill : 0,86 → 1,08 → 1 en 0,34 s, direction sobre et vivante) : une cible
    # mesurée en plein rebond paraissait sous 44 pt. Seulement lui : attendre toutes les animations laisserait partir
    # les toasts (et leur « Annuler ») avant la suite du test.
    page.evaluate("""() => Promise.all(document.getAnimations().filter(a => a.effect?.target?.closest?.('.vv-fill'))
        .map(a => a.finished.catch(() => null)))""")
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def cut_texts(page, scope='#app'):
    """Textes coupés. Titre compact d'un écran à grand titre exclu : il se coupe au défilement comme sur iOS, le nom entier est dans le grand titre."""
    return page.evaluate("""s => [...document.querySelectorAll(s + ' *')].filter(e => e.offsetParent && e.children.length === 0
        && e.textContent.trim() && !e.matches('input, textarea, svg, use, .sr-text, .navbar--large .navbar__title') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""", scope)


STILL = """s => [document.querySelector(s), document.querySelector('.tabbar')].every(el => {
    for (let n = el; n; n = n.parentElement) {
        if (n.getAnimations().some(a => a.playState === 'running' || a.pending)) return false;
        if (getComputedStyle(n).transform !== 'none') return false;
    }
    return true; })"""


def layout(page, t, name, scope='#app'):
    # Zone mesurée immobile : ni elle ni ses parents (feuille qui monte, sheetUp) en mouvement. Pendant la montée, WebKit
    # rend un bouton de 44 px à 43,9999 px (translateY non entier) : « cibles de 44 pt ['g : grammes…'] » au hasard.
    # settle reste une heuristique (repos = rien en cours pendant 30 ms) : on attend l'état lui-même
    until(page, f'() => ({STILL})({json.dumps(scope)})', 5000)
    R.check(no_hscroll(page), f'{t} {name} : pas de défilement horizontal')
    st = small_targets(page, f'{scope} button, .tabbar button')
    R.check(not st, f'{t} {name} : cibles de 44 pt {st}')
    ct = cut_texts(page, scope)
    R.check(not ct, f'{t} {name} : aucun texte coupé {ct}')
    R.check(not page.errors, f'{t} {name} : aucune erreur JS {page.errors[:2]}')


LIVE_SHEET = '.sheet-root:not(.sheet-root--out)'


def qty_grams(page, g):
    """Quantité en grammes : feuille à l'unité (« Grammes | œuf », js/features/diet-qty.js) ou alerte à champ (sans unité)."""
    page.wait_for_selector(f'{LIVE_SHEET} #qtyVal, .ios-dialog__input')
    if page.locator(f'{LIVE_SHEET} #qtyVal').count():
        page.click(f'{LIVE_SHEET} [data-qmode="-1"]')
        page.fill(f'{LIVE_SHEET} #qtyVal', g)
        page.click(f'{LIVE_SHEET} .sheet__btn--confirm')
    else:
        page.fill('.ios-dialog__input', g)
        tap_dialog(page, 'OK')


def toast(page):
    return toast_now(page)


def kcal_eaten(page):
    return page.evaluate("Math.round(dietDayProgress(data, data.dietActive).eaten.kcal)")


def t_journee(bench, eng, dev, theme):
    """Plan suivi : accueil, cocher depuis la carte, écran Nutrition, repas suivant, remplacement du jour."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, with_plan(NOW))
        card = page.locator('.diet-home')
        R.check(card.count() == 1 and 'nutrition' in card.inner_text().lower() and 'Petit-déjeuner' in card.inner_text(), f'{t} accueil : carte Nutrition avec le prochain repas')
        R.check(small_targets(page, '.diet-home button') == [], f'{t} carte : 44 pt')
        # Bouton à cocher (panel vague 4) : rond vide gris, le même qu'une série à valider en séance ; la coche n'est
        # dessinée qu'une fois coché (rond orange avec sa coche : lu « déjà fait »). Rond dessiné par ::before (26 pt dans
        # la zone de 44 pt, panel nutrition du 18/11)
        ring = page.evaluate("""() => { const b = document.querySelector('.diet-home .diet-check'), probe = document.createElement('span');
            probe.style.color = 'var(--set-ring)'; document.body.append(probe); const set = getComputedStyle(probe).color; probe.remove();
            return { ring: getComputedStyle(b, '::before').boxShadow, set, op: getComputedStyle(b.querySelector('.icon')).opacity }; }""")
        R.check(page.locator('.diet-home .diet-check').count() >= 1 and float(ring['op']) == 0 and ring['set'] in ring['ring'],
                f'{t} carte : rond vide gris comme en séance, sans coche avant de cocher {ring}')
        shot(page, LOT, f'1-accueil-{t}')
        card.scroll_into_view_if_needed()
        shot(page, LOT, f'1b-accueil-carte-{t}')
        # Cocher depuis l'accueil : un seul toucher, le repas suivant prend la place
        page.click('.diet-home__meal--next [data-action="diet-check"]')
        settle(page)
        R.check(page.evaluate("dietDayProgress(data, data.dietActive).meals[0].done") is True, f'{t} accueil : petit-déjeuner coché d\'un toucher')
        R.check(page.locator('.diet-home__meal--next[data-meal="m2"] [data-action="diet-check"]').count() == 1
                and page.locator('.diet-home__meal--done[data-meal="m1"] .diet-home__done').count() == 1, f'{t} accueil : petit-déjeuner coché, le déjeuner a le bouton')
        R.check(page.evaluate("JSON.parse(localStorage.getItem('ppl_v2')).dietLog['2026-11-05'].done[0]") == 'm1', f'{t} coche enregistrée')
        # Écran Nutrition
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        # Journal : même rond vide que sur l'accueil ; l'appel « Coche ton… » est du texte seul (plus de deuxième rond)
        jc = page.evaluate("""() => { const b = document.querySelector('.nutrition-view .diet-check:not(.diet-check--on)'); if (!b) return null;
            const p = document.createElement('span'); p.style.color = 'var(--set-ring)'; document.body.append(p); const set = getComputedStyle(p).color; p.remove();
            return parseFloat(getComputedStyle(b.querySelector('.icon')).opacity) === 0 && getComputedStyle(b).boxShadow.includes(set); }""")
        R.check(jc is True and page.locator('.diet-sum__call-dot').count() == 0, f'{t} journal : pas coché = rond vide gris, un seul dessin ({jc})')
        txt = page.inner_text('.nutrition-view')
        R.check("Aujourd'hui" in txt and 'Prise de masse' in txt and big_title(page) == "Aujourd'hui" and page.inner_text('.navbar__large').strip() == 'Nutrition'
                and page.inner_text('[data-action="diet-open-plan"]').strip() == 'Mon plan', f'{t} Nutrition : titre Nutrition, jour et plan, bouton Mon plan')
        R.check('sur 2 600 kcal' in txt.replace(' ', ' ').replace('\xa0', ' '), f'{t} Nutrition : objectif de calories du plan')
        # Calories et protéines fixées, pas les glucides ni les lipides : pas de repère tiré du plan (il ne colle pas aux 2 600 kcal)
        R.check(page.locator('.diet-bar--p:not(.diet-bar--free) .diet-bar__track').count() == 1 and page.locator('.diet-bar--free').count() == 2
                and '/' not in page.inner_text('.diet-bar--c') and "Pas d'objectif" in page.inner_text('.diet-bar--f'), f'{t} Nutrition : glucides et lipides sans repère inventé')
        R.check(page.locator('.diet-week__day').count() == 7 and page.get_attribute('.diet-week__day--on', 'data-day') == '2026-11-05', f'{t} frise : 7 jours, aujourd\'hui choisi')
        # Refonte illustrée (nutri-v2) : pastille de la famille devant chaque aliment (icône du sprite, cachée à VoiceOver),
        # barre de composition des repas aux couleurs des macros, pastilles de couleur nommées dans le bilan et la légende
        vis = page.evaluate("""() => { const rows = [...document.querySelectorAll('.nutrition-view .diet-item[data-item]')];
            const ico = rows.filter(r => { const u = r.querySelector(':scope > .diet-ico[aria-hidden="true"] use'); return u && document.getElementById(u.getAttribute('href').slice(1)); });
            const segs = [...document.querySelectorAll('.nutrition-view .diet-meal .diet-mix[aria-hidden="true"] .diet-mix__seg')];
            return { rows: rows.length, ico: ico.length, segs: segs.length, painted: segs.every(x => getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)'),
              dots: document.querySelectorAll('.diet-sum .diet-dot, .nutrition-view .diet-legend .diet-dot').length }; }""")
        R.check(vis['rows'] > 0 and vis['ico'] == vis['rows'] and vis['segs'] >= 2 and vis['painted'] and vis['dots'] == 6,
                f'{t} visuels : famille de chaque aliment, composition des repas, couleurs des macros nommées {vis}')
        R.check(page.locator('.diet-meal--done').count() == 1 and page.locator('.diet-meal--done .diet-item').count() == 0, f'{t} repas coché replié')
        R.check(page.locator('.diet-meal--next[data-meal="m2"]').count() == 1 and 'ensuite' in page.inner_text('.diet-meal--next').lower(), f'{t} déjeuner marqué « Ensuite »')
        # Panel Apple vague 4 : « Ensuite » est un état (la carte porte le contour orange), en gris secondaire, ni orange
        # d'action ni vert de « fait »
        nx = page.evaluate("""() => { const e = document.querySelector('.diet-meal--next .diet-meal__eyebrow'), p = document.createElement('i');
            p.style.color = 'var(--label2)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return getComputedStyle(e).color === c; }""")
        R.check(nx, f'{t} « Ensuite » en gris secondaire (un état, pas une action)')
        R.check('Pèse le riz cuit.' in txt, f'{t} consigne du repas')
        R.check('Ciqual 2025' in txt and 'Licence Ouverte Etalab 2.0' in txt and 'avis médical' in txt, f'{t} source, licence et précaution citées')
        R.check('0810 037 037' in txt, f'{t} ligne d\'écoute en bas de l\'écran')
        layout(page, t, 'Nutrition')
        shot(page, LOT, f'2-nutrition-{t}')
        page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
        shot(page, LOT, f'2b-nutrition-bas-{t}')
        page.evaluate('window.scrollTo(0, 0)')
        # Remplacer le riz du déjeuner : équivalents proposés, quantité recalculée, pour aujourd'hui seulement
        before = kcal_eaten(page)
        page.click('.diet-item[data-item="i3"]')
        page.wait_for_selector('.diet-swap .diet-cand')
        sw = page.inner_text('.diet-swap')
        R.check('Même quantité de glucides' in sw and "aujourd'hui" in sw, f'{t} remplacer : règle (glucides gardés, 18/11) et durée dites')
        n = page.locator('.diet-cands .diet-cand').count()
        R.check(5 <= n <= 10, f'{t} remplacer : {n} équivalents')
        R.check(small_targets(page, '.sheet button.diet-cand') == [], f'{t} remplacer : 44 pt')
        shot(page, LOT, f'3-remplacer-{t}')
        name = page.locator('.diet-cands .diet-cand .diet-cand__name').first.inner_text()
        page.locator('.diet-cands .diet-cand').first.click()
        settle(page)
        R.check(page.evaluate("dietDayProgress(data, data.dietActive).swaps.i3?.name") == name, f'{t} remplacé par {name}')
        R.check('Remplace Riz blanc' in page.inner_text('.diet-item[data-item="i3"]'), f'{t} ligne : « Remplace Riz blanc… »')
        R.check(page.evaluate("data.dietPlans.d_masse01.meals[1].items[0].food") == RIZ, f'{t} le plan ne change pas')
        # Cocher le déjeuner : compté avec le remplaçant
        page.click('.diet-meal[data-meal="m2"] [data-action="diet-check"]')
        settle(page)
        lunch = page.evaluate("Math.round(dietDayProgress(data, data.dietActive).meals[1].macros.kcal)")
        R.check(kcal_eaten(page) == before + lunch, f'{t} déjeuner compté ({before} + {lunch})')
        R.check(page.get_attribute('.diet-meal[data-meal="m2"] [data-action="diet-check"]', 'aria-pressed') == 'true', f'{t} bouton coché (aria-pressed)')
        # Déplier un repas coché, le décocher
        page.click('.diet-meal[data-meal="m1"] .diet-meal__title')
        settle(page)
        R.check(page.locator('.diet-meal[data-meal="m1"] .diet-item[data-action="diet-swap"]').count() == 2, f'{t} repas coché déplié au toucher')
        # Tous les repas cochés d'un plan perso : un compte, jamais « fini » (objectif de calories pas atteint ; panel « regard neuf » du 16/11)
        for m in ('m3', 'm4'):
            page.click(f'.diet-meal[data-meal="{m}"] [data-action="diet-check"]')
            settle(page)
        R.check('4 repas cochés sur 4' in page.inner_text('.diet-sum') and page.locator('.diet-sum--complete, .diet-week__dot--done').count() == 0, f'{t} journée complète')
        shot(page, LOT, f'4-journee-complete-{t}')
        # Bug du 09/11 (Maxence) : dîner et collation déjà cochés, journée complète, on ne pouvait plus rien y ajouter.
        # Déplier le dîner coché, « Ajouter un aliment » : il reste coché, ses totaux et ceux du jour se recalculent
        before, plan_items = kcal_eaten(page), page.evaluate("data.dietPlans.d_masse01.meals[3].items.length")
        page.click('.diet-meal[data-meal="m4"] .diet-meal__title')
        settle(page)
        R.check(page.get_attribute('.diet-meal[data-meal="m4"] .diet-meal__title', 'aria-expanded') == 'true'
                and page.locator('.diet-meal[data-meal="m4"] .diet-meal__more .icon').count() == 1, f'{t} dîner coché : chevron, déplié')
        # Panel nutri-v2 : repas coché, titre pas grisé et chevron sur la ligne du nom ; barre de composition aux teintes
        # exactes des pastilles (pas d'opacité) ; « Remplace … » en gris, pas en gras, sur une ligne
        st = page.evaluate("""() => { const m = document.querySelector('.diet-meal[data-meal="m4"]'), cs = e => getComputedStyle(e);
            const name = m.querySelector('.diet-meal__name'), more = m.querySelector('.diet-meal__more'), probe = document.createElement('span');
            probe.style.color = 'var(--label)'; document.body.append(probe); const label = cs(probe).color; probe.remove();
            const nr = name.getBoundingClientRect(), mr = more.getBoundingClientRect();
            const segs = [...document.querySelectorAll('.nutrition-view .diet-mix__seg')].map(x => [x.className.slice(-1), cs(x).backgroundColor]);
            const dots = Object.fromEntries([...document.querySelectorAll('.diet-sum .diet-dot')].map(x => [x.className.slice(-1), cs(x).backgroundColor]));
            const sw = document.querySelector('.diet-item__swapped');
            return { gray: cs(name).color !== label, inline: Math.abs((nr.top + nr.bottom) / 2 - (mr.top + mr.bottom) / 2) < 6 && mr.left > nr.left,
              mix: segs.length > 0 && segs.every(([k, c]) => c === dots[k]) && [...document.querySelectorAll('.nutrition-view .diet-mix')].every(x => cs(x).opacity === '1'),
              swap: sw ? [cs(sw).fontWeight, cs(sw).whiteSpace, cs(sw).color !== label] : null }; }""")
        R.check(not st['gray'] and st['inline'] and st['mix'] and (st['swap'] is None or (int(st['swap'][0]) < 600 and st['swap'][1] == 'nowrap' and st['swap'][2])),
                f'{t} panel nutri-v2 : titre coché lisible, chevron à droite du nom, teintes identiques, « Remplace » secondaire {st}')
        # Protéines et glucides nettement différentes (écart de teinte), ni orange d'action ni rouge ; les lipides (sable, peu
        # saturé) se distinguent de l'orange par la saturation, pas par la teinte
        hues = page.evaluate("""() => { const h = c => { const [r, g, b] = c.match(/\\d+/g).map(Number).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
              if (!d) return 0; let x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
            const c = k => { const p = document.createElement('span'); p.style.color = `var(--macro-${k})`; document.body.append(p); const v = getComputedStyle(p).color; p.remove(); return h(v); };
            return { p: c('p'), c: c('c'), f: c('f'), tint: c('kcal') && (() => { const p = document.createElement('span'); p.style.color = 'var(--tint)'; document.body.append(p); const v = getComputedStyle(p).color; p.remove(); return h(v); })() }; }""")
        far = lambda a, b: min(abs(a - b), 360 - abs(a - b))
        R.check(far(hues['p'], hues['c']) >= 60 and all(far(hues[k], hues['tint']) >= 12 and far(hues[k], 0) >= 15 for k in 'pc'),
                f'{t} macros : protéines et glucides de teintes nettement différentes, ni orange ni rouge {hues}')
        add = '.diet-meal[data-meal="m4"] [data-action="diet-day-add"]'
        R.check(page.locator(add).count() == 1 and 'Dîner' in (page.get_attribute(add, 'aria-label') or ''), f'{t} dîner coché : « Ajouter un aliment » (nommé)')
        shot(page, LOT, f'4d-coche-deplie-{t}')
        page.click(add)
        page.wait_for_selector('#dietFoodSearch')
        page.fill('#dietFoodSearch', 'huile olive')
        settle(page)
        name = page.locator('#dietFoodList .diet-cand .diet-cand__name').first.inner_text()
        page.locator('#dietFoodList .diet-cand').first.click()
        qty_grams(page, '10')   # l'huile a des cuillères : quantité choisie en grammes
        settle(page)
        extra = page.evaluate("dietDayProgress(data, data.dietActive).meals[3].extras.map(x => [x.name, x.g])")
        R.check(extra == [[name, 10]], f'{t} ajouté au dîner : {extra}')
        row = page.locator('.diet-meal[data-meal="m4"] .diet-item--extra')
        R.check(row.count() == 1 and 'Ajouté aujourd' in row.inner_text(), f'{t} ligne « Ajouté aujourd\'hui »')
        R.check(page.get_attribute('.diet-meal[data-meal="m4"] [data-action="diet-check"]', 'aria-pressed') == 'true', f'{t} dîner toujours coché')
        after = kcal_eaten(page)
        R.check(after > before and '4 repas cochés sur 4' in page.inner_text('.diet-sum'), f'{t} mangé recalculé ({before} → {after}), journée complète gardée')
        R.check(page.evaluate("data.dietPlans.d_masse01.meals[3].items.length") == plan_items, f'{t} le plan ne change pas')
        R.check('Ajouté à Dîner' in toast(page), f'{t} toast « Ajouté à Dîner » ({toast(page)!r})')
        page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        layout(page, t, 'ajout au dîner coché')
        shot(page, LOT, f'4e-ajout-dine-coche-{t}')
        # Modifier la quantité, puis retirer (Annuler le remet)
        row.click()
        tap_dialog(page, 'Changer la quantité')
        qty_grams(page, '20')
        settle(page)
        R.check(page.evaluate("dietDayProgress(data, data.dietActive).meals[3].extras[0].g") == 20, f'{t} quantité changée')
        page.locator('.diet-meal[data-meal="m4"] .diet-item--extra').click()
        tap_dialog(page, 'Retirer')
        settle(page)
        R.check(page.locator('.diet-meal[data-meal="m4"] .diet-item--extra').count() == 0 and kcal_eaten(page) == before, f'{t} retiré, total revenu')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.locator('.diet-meal[data-meal="m4"] .diet-item--extra').count() == 1, f'{t} Annuler : remis')
        # Collation cochée : décocher d'un toucher, Annuler la recoche
        page.click('.diet-meal[data-meal="m3"] [data-action="diet-check"]')
        settle(page)
        R.check('Décoché : Collation' in toast(page) and '4 repas cochés sur 4' not in page.inner_text('.diet-sum'), f'{t} collation décochée ({toast(page)!r})')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.get_attribute('.diet-meal[data-meal="m3"] [data-action="diet-check"]', 'aria-pressed') == 'true'
                and '4 repas cochés sur 4' in page.inner_text('.diet-sum'), f'{t} Annuler : collation recochée')
        page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        # Hier : frise, jour vide
        page.click('.diet-week__day[data-day="2026-11-04"]')
        settle(page)
        R.check(page.inner_text('.diet-plan-from__day').strip() == 'Hier' and page.inner_text('.navbar__large').strip() == 'Nutrition' and page.locator('.diet-meal--done').count() == 0, f'{t} hier : rien de coché')
        page.click('.diet-week__day[data-day="2026-11-05"]')
        settle(page)
        R.check(page.locator('.diet-meal--done').count() == 4, f'{t} retour à aujourd\'hui')
        # Réglages de la nutrition : masquer les calories et les grammes, série
        page.click('[data-action="go-diet-settings"]')
        page.wait_for_selector('.diet-settings-view')
        R.check(page.locator('[data-action="diet-consent"]').count() == 0, f'{t} sans compte : pas d\'accord à donner')
        layout(page, t, 'réglages de la nutrition')
        shot(page, LOT, f'4b-reglages-{t}')
        page.click('[data-action="diet-hide-numbers"]')
        settle(page)
        R.check(page.get_attribute('[data-action="diet-hide-numbers"]', 'aria-checked') == 'true', f'{t} chiffres masqués')
        page.evaluate('goBack()')
        page.wait_for_selector('.nutrition-view')
        txt = page.inner_text('.diet-meals') + page.inner_text('.diet-sum')
        R.check('kcal' not in txt and page.locator('.diet-ring').count() == 0 and '4 repas cochés sur 4' in txt, f'{t} chiffres masqués : cases des repas seulement')
        shot(page, LOT, f'4c-sans-chiffres-{t}')
        page.evaluate("data.dietHideNumbers = undefined; delete data.dietHideNumbers; save(); render()")
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_creer_plan(bench, eng, dev, theme):
    """Sans coach : créer son plan, chercher un aliment, la quantité, les objectifs ; état vide de Nutrition."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(now_ms=NOW))
        R.check(page.locator('.diet-home').count() == 0, f'{t} sans plan : pas de carte à l\'accueil')
        page.evaluate("navigate('nutrition')")
        page.wait_for_selector('.diet-empty')
        R.check('Pas encore de plan de nutrition' in page.inner_text('.diet-empty'), f'{t} Nutrition sans plan : état vide')
        layout(page, t, 'Nutrition vide')
        shot(page, LOT, f'5-nutrition-vide-{t}')
        page.click('.tabbar [data-tab="program"]')
        page.wait_for_selector('[data-action="go-diet-plans"]')
        R.check('Aucun' in page.inner_text('[data-action="go-diet-plans"]'), f'{t} Programme : cellule Plans de nutrition')
        page.click('[data-action="go-diet-plans"]')
        page.wait_for_selector('.diet-plans-view')
        page.click('[data-action="diet-new-plan"]')
        page.wait_for_selector('.ios-dialog__input')
        R.check(page.get_attribute('.ios-dialog__input', 'aria-label') == 'Nouveau plan', f'{t} nom du plan : champ nommé')
        page.fill('.ios-dialog__input', 'Ma prise de masse')   # nom du panel : long, le titre touchait le Retour sur SE
        tap_dialog(page, 'Créer')
        page.wait_for_selector('.diet-plan-view')
        # Plan perso neuf : seulement les objectifs ; les repas types sont facultatifs (retour du 16/11)
        R.check(page.locator('[data-action="diet-add-food"]').count() == 0 and page.locator('[data-action="diet-compose"]').count() == 1
                and 'Total' not in page.inner_text('.diet-plan-view'), f'{t} plan neuf : objectifs seuls, « Ajouter des repas types »')
        page.click('[data-action="diet-compose"]')
        page.wait_for_selector('.diet-types-title')
        R.check(page.locator('[data-action="diet-add-food"]').count() == 4, f'{t} repas types : 4 repas à remplir')
        shot(page, LOT, f'4d-plan-cree-{t}')
        R.check(page.evaluate('data.dietActive') == page.evaluate("Object.keys(data.dietPlans)[0]"), f'{t} premier plan : suivi')
        # Ajouter du riz cuit au petit-déjeuner : recherche, choix, 150 g
        page.locator('[data-action="diet-add-food"]').first.click()
        page.wait_for_selector('#dietFoodSearch')
        R.check(page.evaluate("document.activeElement.id") == 'dietFoodSearch', f'{t} recherche active (clavier)')
        page.fill('#dietFoodSearch', 'riz cuit')
        settle(page)
        R.check(page.locator('#dietFoodList .diet-cand').count() >= 5, f'{t} recherche : résultats')
        shot(page, LOT, f'6-recherche-{t}')
        # Flocons d'avoine : le nom ne dit ni cru ni cuit, pas de rappel ; la quantité se tape dans l'alerte à champ
        page.fill('#dietFoodSearch', 'flocons avoine')
        settle(page)
        first = page.locator('#dietFoodList .diet-cand .diet-cand__name').first.inner_text()
        page.locator('#dietFoodList .diet-cand').first.click()
        page.wait_for_selector('.ios-dialog__input')
        # VoiceOver : le champ de la quantité a un nom (avant : aucun), l'unité dite en toutes lettres
        lbl = page.get_attribute('.ios-dialog__input', 'aria-label') or ''
        R.check(lbl.endswith(', en grammes') and len(lbl) > len(', en grammes') and page.get_attribute('.ios-dialog__unit', 'aria-hidden') == 'true', f'{t} quantité : champ nommé ({lbl!r})')
        # Panel du 07/11 : « P 2,5, G 31 » lu lettre par lettre. Depuis le 09/11 (alerte courte en texte agrandi),
        # le message ne redit plus les macros, déjà dans la liste : l'unité et les kcal pour 100 g, en toutes lettres
        msg = page.inner_text('.ios-dialog__msg')
        R.check(msg.startswith('Quantité en grammes.') and 'Pour 100 g : ' in msg and msg.endswith(' kcal.') and ', P ' not in msg and 'protéines' not in msg,
                f'{t} quantité : message court, sans abréviation ({msg!r})')
        page.fill('.ios-dialog__input', '150')
        tap_dialog(page, 'OK')
        settle(page)
        it = page.evaluate("Object.values(data.dietPlans)[0].meals[0].items[0]")
        R.check(it and it['name'] == first and it['g'] == 150 and it['per']['k'] > 0, f'{t} aliment ajouté avec ses valeurs ({it and it["name"]})')
        R.check('150 g' in page.inner_text('.diet-plan-view'), f'{t} éditeur : quantité affichée')
        # VoiceOver : lignes de macros (« Prot. 4 · Gluc. 47 », Total prévu « Protéines 120 g ») cachées, dites en toutes lettres à côté
        sr = page.evaluate("""[...document.querySelectorAll('.diet-plan-view .cell__sub')].filter(e => /Prot\\.\\s|Protéines\\s\\d/.test(e.textContent))
            .map(e => [!!e.querySelector('[aria-hidden="true"]') && !/Prot\\./.test(e.querySelector('.sr-text')?.textContent || 'Prot.'), e.querySelector('.sr-text')?.textContent || ''])""")
        R.check(len(sr) >= 2 and all(ok and 'grammes de protéines' in txt for ok, txt in sr), f'{t} éditeur : macros dites en toutes lettres ({sr})')
        # Panel du 06/11 (iPhone SE) : le titre passait sur le chevron Retour (à droite, « Renommer » prend sa place)
        ov = page.evaluate("""(() => { const b = document.querySelector('.diet-plan-view .navbar__back').getBoundingClientRect(),
            ti = document.querySelector('.diet-plan-view .navbar__title').getBoundingClientRect();
            return [Math.round(b.width), Math.round(b.right - ti.left)]; })()""")
        R.check(ov[0] >= 44 and ov[1] <= 0, f'{t} éditeur : Retour de 44 pt, jamais sous le titre {ov}')
        # Panel du 07/11 (iPhone SE) : titre réduit coupé des deux côtés sans « … » (« a prise de mas »)
        cut = page.evaluate("""(() => { const ti = document.querySelector('.diet-plan-view .navbar__title'), cs = getComputedStyle(ti),
            r = document.createRange(); r.selectNodeContents(ti);
            const over = ti.scrollWidth > ti.clientWidth + 1;
            return { over, left: r.getBoundingClientRect().left >= ti.getBoundingClientRect().left - 1 || !over,
              ellipsis: !over || (cs.display === 'block' && cs.textOverflow === 'ellipsis' && cs.overflow === 'hidden') }; })()""")
        R.check(cut['left'] and cut['ellipsis'], f'{t} éditeur : titre trop long fini par « … », jamais coupé à gauche {cut}')
        # Aliment perso (absent de Ciqual) : skyr
        page.locator('[data-action="diet-add-food"]').nth(1).click()
        page.wait_for_selector('#dietFoodSearch')
        page.click('.diet-cand--new')
        page.wait_for_selector('#dietFoodName')
        page.fill('#dietFoodName', 'Skyr nature')
        page.fill('#dietFoodP', '11')
        page.fill('#dietFoodC', '4')
        page.fill('#dietFoodF', '0,2')
        shot(page, LOT, f'7-nouvel-aliment-{t}')
        page.click('.sheet__btn--confirm')
        qty_grams(page, '200')   # skyr : un pot de 125 g proposé, quantité choisie en grammes
        settle(page)
        sk = page.evaluate("Object.values(data.dietPlans)[0].meals[1].items[0]")
        R.check(sk and sk['name'] == 'Skyr nature' and sk['per']['k'] == round(4 * 11 + 4 * 4 + 9 * 0.2) and sk['fam'] == 'v', f'{t} aliment perso : énergie calculée, famille protéines ({sk})')
        R.check(page.evaluate("data.dietFoods[0].name") == 'Skyr nature', f'{t} aliment perso gardé dans mes aliments')
        # Objectifs du jour. set_targets : ouvrir, taper, OK. Une seule reprise si la feuille s'est refermée sans rien
        # enregistrer : sur la CI, une fois sur quelques dizaines, le clic de Playwright sur OK pendant la montée de la
        # feuille la refermait (non reproduit à la main ; l'objectif se vérifie après coup, la reprise est comptée)
        def set_targets(field, value, ok_js):
            for attempt in range(2):
                page.click('[data-action="diet-targets"]')
                page.wait_for_selector(f'{LIVE_SHEET} #{field}')
                page.wait_for_function("() => !document.querySelector('.sheet-root:not(.sheet-root--out) .sheet')?.getAnimations().some(a => a.playState === 'running')")
                page.fill(f'{LIVE_SHEET} #{field}', value)
                page.evaluate("document.activeElement?.blur()")
                settle(page)
                page.click(f'{LIVE_SHEET} .sheet__btn--confirm')
                try:
                    page.wait_for_function(ok_js, timeout=3000)
                    return attempt
                except Exception:
                    settle(page)
            return 2
        set_targets('dietT_p', '150', "() => Object.values(data.dietPlans)[0].targets?.p === 150")
        R.check(page.evaluate("Object.values(data.dietPlans)[0].targets") == {'p': 150}, f'{t} objectif de protéines fixé ({page.evaluate("Object.values(data.dietPlans)[0].targets ?? null")})')
        R.check(page.locator('.diet-low').count() == 0, f'{t} plan en cours de remplissage (repas vides) : pas de message « très bas »')
        set_targets('dietT_kcal', '1100', "() => Object.values(data.dietPlans)[0].targets?.kcal === 1100")
        R.check(page.locator('.diet-low').count() == 1 and 'Cet objectif' in page.inner_text('.diet-low') and '1 200 kcal' in page.inner_text('.diet-low'),
                f'{t} objectif sous 1 200 kcal : message de santé, rien de bloqué')
        layout(page, t, 'éditeur du plan')
        shot(page, LOT, f'8-editeur-{t}')
        page.evaluate("goBack()")
        page.wait_for_selector('.diet-plans-view')
        R.check('En cours' in page.inner_text('.diet-plans-view'), f'{t} liste : plan suivi')
        layout(page, t, 'Plans de nutrition')
        shot(page, LOT, f'9-plans-{t}')
        # Accueil : la carte apparaît
        page.evaluate("switchTab('train', { reset: true })")
        settle(page)
        R.check(page.locator('.diet-home').count() == 1, f'{t} accueil : carte du plan créé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_coach_eleve(bench, eng, dev, theme):
    """Coach : refus tant que l'élève n'a pas accepté, puis envoi depuis la fiche et depuis le plan, dupliquer.
    Élève : accepte les plans de son coach (Mon coach), reçoit, suit ; accord « copier sur mon compte » à part."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        d = ppl_v2_today(now_ms=NOW)
        d['dietPlans'] = {'d_lea00001': {**PLAN, 'name': 'Sèche Léa', 'consigne': 'Bois 2 L par jour.'}}
        d['dietEmptyDays'] = False   # mode pré-rempli (son propre plan commence vide par défaut depuis le 13/11)
        open_app(page, theme, json.dumps(d, ensure_ascii=False), account=True)
        signin(page, 'max')
        uid = page.evaluate("""() => { const me = __sb.meId(); __sb.makeCoach(me);
            const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', social: false }); __sb.link(me, lea);
            const tom = __sb.addPerson({ username: 'tom', avatar: '🐼', social: false }); __sb.link(me, tom); return lea; }""")
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate(f"switchTab('friends'); navigate(makeRoute('coach-student', '{uid}'))")
        page.wait_for_selector('[data-action="coach-send-diet"]')
        # Élève qui n'a pas accepté : refus clair, rien d'écrit
        page.click('[data-action="coach-send-diet"]')
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Sèche Léa')
        # Aperçu avant l'envoi (18/11 : résumé par jour, élèves à cocher), l'élève de la fiche coché d'office ; jamais
        # envoyé au premier toucher (panel du 07/11)
        page.wait_for_selector('.diet-send-view')
        prev = page.inner_text('.diet-send-view').replace('\u00a0', ' ').replace('\u202f', ' ')
        R.check('Sèche Léa' in prev and 'Chaque jour' in prev and ' kcal' in prev and 'il manque' in prev and page.locator('.coach-pick--on').count() == 1,
                f'{t} coach : aperçu avant l\'envoi, lea cochée ({prev[:160]!r})')
        shot(page, LOT, f'8b-envoi-plan-relecture-{t}')
        page.evaluate('goBack()')
        settle(page)
        R.check(not page.evaluate("__sb.co.progs.length"), f'{t} coach : revenir n\'envoie rien')
        page.click('[data-action="coach-send-diet"]')
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Sèche Léa')
        page.wait_for_selector('.diet-send-view')
        page.click('#dietSendGo')
        tap_dialog(page, 'Envoyer')
        page.wait_for_selector('.ios-dialog:has-text("Rien n\'a été envoyé")')
        # L'élève qui n'a pas accepté est nommé et décoché (relecture du 08/12) : un nouvel essai serait refusé pareil
        msg = page.inner_text('.ios-dialog:has-text("Rien n\'a été envoyé")')
        R.check("lea n'a pas encore accepté les plans de nutrition dans son app" in msg and not page.evaluate("__sb.co.progs.length"), f'{t} coach : refus clair sans l\'accord de l\'élève ({msg!r})')
        tap_dialog(page, 'OK')
        R.check(page.locator('.diet-send-view .coach-pick--on').count() == 0, f'{t} coach : élève sans accord décochée')
        page.evaluate(f"__sb.co.shares.push({{ student: '{uid}', coach: __sb.meId(), kind: 'diet', granted_at: new Date().toISOString() }})")
        page.evaluate("dietSendSel = null; goBack()")
        settle(page)
        page.click('[data-action="coach-send-diet"]')
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Sèche Léa')
        page.wait_for_selector('.diet-send-view')
        page.click('#dietSendGo')
        tap_dialog(page, 'Envoyer')   # confirmation qui nomme l'élève (18/11)
        settle(page)
        sent = page.evaluate("__sb.co.progs.find(p => p.id === 'diet_lea00001')")
        R.check(sent and sent['data']['kind'] == 'diet' and 'name' not in sent['data'] and sent['data']['diet']['name'] == 'Sèche Léa', f'{t} coach : plan envoyé par le canal des programmes, sans nom au premier niveau')
        settle(page)
        g = page.inner_text('.coach-student-view')
        R.check('Sèche Léa' in g and 'Pas encore ouvert' in g, f'{t} fiche : plan envoyé, pas encore ouvert')
        R.check('diet_' not in g and 'Programme supprimé' not in g, f'{t} fiche : le plan n\'est pas listé comme un programme')
        # Plan retiré de mes plans ensuite : la ligne garde le nom envoyé, « supprimé de tes plans » en complément
        page.evaluate("window.__keep = data.dietPlans.d_lea00001; delete data.dietPlans.d_lea00001; render()")
        settle(page)
        row = page.inner_text('.coach-sent[data-diet="diet_lea00001"]')
        R.check('Sèche Léa' in row and 'supprimé de tes plans' in row and 'Plan supprimé' not in row, f'{t} fiche : plan supprimé de mes plans, nom envoyé gardé ({row!r})')
        page.evaluate("data.dietPlans.d_lea00001 = window.__keep; render()")
        settle(page)
        layout(page, t, 'fiche de l\'élève')
        shot(page, LOT, f'10-coach-fiche-{t}')
        # Préparer le plan d'un 2e élève : dupliquer puis « Envoyer à un élève », depuis le plan
        page.evaluate("switchTab('program', { reset: true }); navigate(makeRoute('diet-plan', 'd_lea00001'))")
        page.wait_for_selector('[data-action="diet-duplicate"]')
        R.check(page.locator('[data-action="diet-send-student"]').count() == 1, f'{t} coach : « Aperçu et envoi » sur le plan')
        R.check(page.locator('[data-action="diet-duplicate"] .icon--doc-on-doc').count() == 1 and page.locator('[data-action="diet-duplicate"] .icon--plus').count() == 0,
                f'{t} « Dupliquer le plan » : icône de copie, pas « + » (réservé à l\'ajout)')
        page.locator('[data-action="diet-duplicate"]').scroll_into_view_if_needed()
        shot(page, LOT, f'10b-dupliquer-icone-{t}')
        page.click('[data-action="diet-duplicate"]')
        settle(page)
        nid = page.evaluate("routeParams(currentRoute())[0]")
        R.check(nid != 'd_lea00001' and 'Sèche Léa (copie)' in page.inner_text('.diet-plan-view'), f'{t} dupliquer : nouvelle copie ouverte')
        layout(page, t, 'plan dupliqué')
        shot(page, LOT, f'10b-dupliquer-{t}')
        page.evaluate(f"__sb.co.shares.push({{ student: __sb.co.links.find(l => l.student !== '{uid}').student, coach: __sb.meId(), kind: 'diet', granted_at: new Date().toISOString() }})")
        page.click('[data-action="diet-send-student"]')
        page.wait_for_selector('.diet-send-view')
        page.locator('[data-action="diet-send-pick"]', has_text='tom').click()
        shot(page, LOT, f'10c-envoyer-{t}')
        page.click('#dietSendGo')
        tap_dialog(page, 'Envoyer')   # confirmation qui nomme l'élève (18/11)
        settle(page)
        R.check(page.evaluate(f"__sb.co.progs.some(p => p.id === dietSentId('{nid}') && p.student !== '{uid}')"), f'{t} plan envoyé au 2e élève depuis le plan')
    # Élève : accepte les plans de son coach, reçoit, suit
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(now_ms=NOW), account=True)
        signin(page, 'lea')
        page.evaluate("""() => { const max = __sb.addPerson({ username: 'max', avatar: '🦁', social: false }); __sb.makeCoach(max); __sb.link(max, __sb.meId()); window.__max = max; }""")
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("switchTab('friends'); navigate('coach-mine')")
        page.wait_for_selector('[data-action="diet-coach-toggle"]')
        R.check(page.get_attribute('[data-action="diet-coach-toggle"]', 'aria-checked') == 'false', f'{t} élève : plans du coach pas acceptés au départ')
        page.click('[data-action="diet-coach-toggle"]')
        page.wait_for_selector('.ios-dialog')
        dlg = page.inner_text('.ios-dialog')
        R.check('Recevoir les plans de nutrition de max' in dlg and 'En savoir plus' in dlg and dlg.count('.') <= 4, f'{t} accord du coach : court, « En savoir plus »')
        shot(page, LOT, f'11a-accord-coach-{t}')
        tap_dialog(page, 'Accepter')
        settle(page)
        R.check(page.evaluate("__sb.co.shares.some(x => x.kind === 'diet' && x.student === __sb.meId())"), f'{t} accord enregistré sur le serveur')
        payload = {'kind': 'diet', 'v': 1, 'diet': {**PLAN, 'name': 'Sèche Léa', 'consigne': 'Bois 2 L par jour.'}}
        page.evaluate("p => { __sb.co.progs.push({ coach: window.__max, student: __sb.meId(), id: 'diet_lea00001', data: p, sent_at: new Date().toISOString(), seen: false }); }", payload)
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("switchTab('train', { reset: true })")
        settle(page)
        home = page.locator('.coach-home', has_text='plan de nutrition')
        R.check(home.count() == 1 and 'Nouveau plan de nutrition de max' in home.inner_text() and 'Sèche Léa' in home.inner_text(), f'{t} élève : carte « Nouveau plan de nutrition de max »')
        R.check(page.locator('.coach-home', has_text='Nouveau programme').count() == 0, f'{t} élève : pas pris pour un programme')
        shot(page, LOT, f'11-eleve-accueil-{t}')
        home.locator('[data-action="diet-take"]').click()
        settle(page)
        R.check(page.evaluate("(data.dietActive || '').startsWith('dc_')"), f'{t} élève : plan suivi ({page.evaluate("data.dietActive")})')
        R.check(page.evaluate("__sb.co.progs[0].seen") is True, f'{t} élève : plan marqué vu')
        R.check(page.locator('.diet-home').count() == 1, f'{t} élève : carte Nutrition')
        # Accord « copier sur mon compte » : à part, demandé une fois à l'ouverture de Nutrition
        page.click('.diet-home__open')
        page.wait_for_selector('.ios-dialog')
        dlg = page.inner_text('.ios-dialog')
        R.check('Copier tes plans sur ton compte' in dlg and 'Garder sur cet iPhone' in dlg and 'En savoir plus' in dlg, f'{t} accord du compte : court, deux choix et « En savoir plus »')
        shot(page, LOT, f'11b-accord-{t}')
        tap_dialog(page, 'Garder sur cet iPhone')
        settle(page)
        R.check(page.evaluate("data.dietConsent.on") is False and page.evaluate("Object.keys(profilePayload(data)).filter(k => k.startsWith('diet'))") == ['dietConsent'], f'{t} refus daté : aucun plan vers le serveur')
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check('envoyé par max' in page.inner_text('.diet-plan-from') and 'Bois 2 L par jour.' in page.inner_text('.nutrition-view'), f'{t} élève : plan du coach et sa consigne')
        shot(page, LOT, f'12-eleve-nutrition-{t}')
        # Plan du coach en lecture seule
        page.click('[data-action="diet-open-plan"]')
        page.wait_for_selector('.diet-plan-view')
        R.check(page.locator('[data-action="diet-add-food"]').count() == 0 and page.locator('[data-action="diet-rename"]').count() == 0, f'{t} plan du coach : lecture seule')
        layout(page, t, 'plan du coach')
        shot(page, LOT, f'13-eleve-plan-{t}')
        # Mon coach : plans reçus
        page.evaluate("switchTab('friends'); navigate('coach-mine')")
        page.wait_for_selector('.diet-inbox')
        R.check("C'est ton plan" in page.inner_text('.diet-inbox'), f'{t} Mon coach : plan reçu, déjà suivi')
        R.check(page.locator('.coach-prog:not(.diet-inbox)').count() == 0, f'{t} Mon coach : aucun programme fantôme')
        shot(page, LOT, f'14-mon-coach-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_sans_base(bench):
    """Base d'aliments absente (réseau, fichier manquant) : le plan reste lisible, le remplacement le dit."""
    with bench.frozen_page(NOW, 'webkit', 'iPhone 13', 'dark') as page:
        page.route('**/data/foods.json', lambda route: route.abort())
        open_app(page, 'dark', with_plan(NOW))
        page.evaluate("navigate('nutrition')")
        page.wait_for_selector('.diet-item')
        page.click('.diet-item[data-item="i3"]')
        page.wait_for_selector('.diet-swap')
        R.check('indisponible' in page.inner_text('.diet-swap'), 'sans base : remplacement indisponible, dit')
        R.check(not page.errors, f'sans base : aucune erreur JS {page.errors[:2]}')


def t_ancienne_coche(bench):
    """Journal d'un plan supprimé ou d'un jour hors des 7 jours : rien ne casse, rien n'est inventé."""
    with bench.frozen_page(NOW, 'chromium', 'Pixel 7', 'light') as page:
        log = {'2026-11-05': {'plan': 'd_autre', 'done': ['m1']}, '2026-01-01': {'plan': 'd_masse01', 'done': ['m1']}}
        open_app(page, 'light', with_plan(NOW, log))
        R.check(page.evaluate("'2026-01-01' in (data.dietLog || {})") is False, 'journal : jour trop ancien retiré')
        page.evaluate("navigate(makeRoute('nutrition', '2025-01-01'))")
        page.wait_for_selector('.diet-sum')
        R.check(page.get_attribute('.diet-week__day--on', 'data-day') == '2026-11-05', 'jour hors frise : aujourd\'hui affiché')
        R.check(page.locator('.diet-meal--done').count() == 0, 'coche d\'un autre plan : pas comptée')
        R.check(not page.errors, f'aucune erreur JS {page.errors[:2]}')


def t_plan_neuf_puis_coach(bench):
    """Panel du 06/11 : plan neuf (un seul repas rempli sur quatre) coché avec un équivalent, puis plan du coach
    suivi le même jour. Accueil : jamais « Déjeuner · 0 kcal » ni « 217 sur 215 kcal » ; frise d'aujourd'hui
    jamais verte pour les coches de l'ancien plan."""
    for dev, theme, eng in (('iPhone 13', 'light', 'webkit'), ('iPhone SE', 'dark', 'webkit')):
        t = tag(dev, theme)
        with bench.frozen_page(NOW, eng, dev, theme) as page:
            d = ppl_v2_today(now_ms=NOW)
            mine = {'name': 'Ma prise de masse', 'meals': [{'id': 'p1', 'name': 'Petit-déjeuner', 'items': [food_item(RIZ, 150, 'r1')]}]
                    + [{'id': f'p{i}', 'name': n, 'items': []} for i, n in ((2, 'Déjeuner'), (3, 'Collation'), (4, 'Dîner'))]}
            d['dietPlans'] = {'d_neuf0001': mine, 'dc_max_lea00001': {**PLAN, 'name': 'Sèche Léa'}}
            d['dietEmptyDays'] = False   # mode pré-rempli (son propre plan commence vide par défaut depuis le 13/11)
            d['dietActive'] = 'd_neuf0001'
            open_app(page, theme, json.dumps(d, ensure_ascii=False))
            page.click('.diet-home__meal--next [data-action="diet-check"]')
            settle(page)
            # Équivalent du riz pour la journée (quelques kcal de plus ou de moins que prévu)
            page.evaluate("""async () => { await loadFoods(); const it = data.dietPlans.d_neuf0001.meals[0].items[0];
                const c = swapCandidates(it).find(x => Math.round(x.macros.kcal) !== Math.round(dietItemMacros(it).kcal));
                dietSetSwap(data, 'd_neuf0001', 'r1', foodToItem(c.food, c.g)); save(); render(); }""")
            settle(page)
            home = page.inner_text('.diet-home').replace('\u202f', ' ').replace('\xa0', ' ')
            pr = page.evaluate("dietDayProgress(data, data.dietActive)")
            # Panel vague 4 : trois repas vides restent à remplir, ce n'est pas « Journée complète »
            # 16/11 : plan perso sans objectif de calories, rien de « fini » (ni coche verte, ni « Repas prévu coché »)
            R.check('Journée complète' not in home and 'Repas prévu coché' not in home and 'Déjeuner' not in home
                    and page.locator('.diet-home--complete').count() == 0, f'{t} accueil : seul repas rempli coché, rien de fini ({home!r})')
            R.check(pr['goal']['kcal'] == round(pr['eaten']['kcal']), f'{t} accueil : repère = prévu du jour ({round(pr["eaten"]["kcal"])} sur {pr["goal"]["kcal"]})')
            page.locator('.diet-home').scroll_into_view_if_needed()
            R.check(page.locator('.toast').count() == 0, f'{t} journée complète : aucun toast posé sur la carte d\'un repas (le haut le dit déjà)')
            settle(page)
            shot(page, LOT, f'16-plan-neuf-accueil-{t}')
            page.click('.diet-home__open')
            page.wait_for_selector('.nutrition-view .diet-sum')
            # 16/11 : plan perso sans objectif de calories, un compte, jamais « fini »
            R.check('1 repas coché sur 1' in page.inner_text('.diet-sum') and page.locator('.diet-meal--next').count() == 0, f'{t} Nutrition : 1 repas coché sur 1, aucun repas vide « Ensuite »')
            R.check('Rien de prévu' in page.inner_text('.diet-meal[data-meal="p2"]') and '0 kcal' not in page.inner_text('.diet-meal[data-meal="p2"]').replace('\xa0', ' '),
                    f'{t} repas vide : « Rien de prévu », pas une ligne de zéros')
            R.check(page.locator('.diet-week__day[data-day="2026-11-05"] .diet-week__dot--done').count() == 0
                    and page.locator('.diet-week__day[data-day="2026-11-05"] .diet-week__dot--some').count() == 1, f'{t} frise : aujourd\'hui en partie, pas vert (objectif non atteint)')
            # Plan du coach suivi le même jour : 0 coché, la frise d'aujourd'hui ne garde pas la coche de l'ancien plan
            page.evaluate("data.dietActive = 'dc_max_lea00001'; save(); render()")
            settle(page)
            txt = page.inner_text('.diet-sum')
            R.check('0 repas coché sur 4' in txt, f'{t} plan du coach : 0 repas coché sur 4 ({txt[-60:]!r})')
            today = page.locator('.diet-week__day[data-day="2026-11-05"]')
            R.check(today.locator('.diet-week__dot--done, .diet-week__dot--some').count() == 0 and 'complète' not in (today.get_attribute('aria-label') or ''),
                    f'{t} frise : aujourd\'hui pas coché pour l\'ancien plan')
            layout(page, t, 'Nutrition plan du coach')
            shot(page, LOT, f'17-plan-coach-frise-{t}')


def t_invitation(bench):
    """Serveur pas encore à jour (le coach a pu envoyer sans accord) : l'élève voit une invitation SANS le
    contenu du plan ; accepter (gardé sur l'appareil) puis le plan s'affiche."""
    for theme in THEMES:
        with bench.frozen_page(NOW, 'webkit', 'iPhone 13', theme) as page:
            page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True, 'dietServerless': True}))
            page.add_init_script(FAKE_ACCOUNT)
            page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
            seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
            settle(page)
            signin(page, 'lea')
            payload = {'kind': 'diet', 'v': 1, 'diet': {**PLAN, 'name': 'Plan secret'}}
            page.evaluate("""p => { const max = __sb.addPerson({ username: 'max', avatar: '🦁', social: false }); __sb.makeCoach(max); __sb.link(max, __sb.meId());
                __sb.co.progs.push({ coach: max, student: __sb.meId(), id: 'diet_sec00001', data: p, sent_at: new Date().toISOString(), seen: false }); }""", payload)
            page.evaluate('coachRefresh()')
            settle(page)
            page.evaluate("routeTo('dashboard')")
            settle(page)
            home = page.locator('.coach-home', has_text='plan de nutrition')
            txt = home.inner_text() if home.count() else ''
            R.check('max veut t\'envoyer un plan de nutrition' in txt and 'Plan secret' not in txt, f'{theme} invitation sans le contenu du plan ({txt!r})')
            page.evaluate("switchTab('friends'); navigate('coach-mine')")
            page.wait_for_selector('.diet-invite')
            R.check('Plan secret' not in page.inner_text('#app'), f'{theme} Mon coach : rien du plan sans accord')
            shot(page, LOT, f'15-invitation-iPhone_13-{theme}')
            # Panel vague 4 : « Recevoir » donne l'accord ET prend le plan, d'un seul geste (plus de « Utiliser » ensuite)
            page.click('.diet-invite [data-action="diet-take"]')
            page.wait_for_selector('.ios-dialog')
            tap_dialog(page, 'Accepter')
            settle(page)
            R.check(page.evaluate("data.dietCoachConsent.on") is True and 'Plan secret' in page.inner_text('#app'), f'{theme} serveur d\'avant : accord gardé sur l\'appareil, plan affiché')
            R.check(page.evaluate("dietActivePlan(data)?.name") == 'Plan secret' and 'Touche Utiliser' not in toast(page), f'{theme} Recevoir : plan suivi d\'un geste ({toast(page)!r})')
            R.check(not page.errors, f'{theme} invitation : aucune erreur JS {page.errors[:2]}')


def nb(v):
    """Espaces insécables ramenées à l'espace (comparaisons de texte)."""
    return (v or '').replace(' ', ' ').replace(' ', ' ')


def open_editor(page):
    page.evaluate("switchTab('program', { reset: true }); navigate(makeRoute('diet-plan', 'd_masse01'))")
    page.wait_for_selector('.diet-plan-view')
    page.locator('[data-action="diet-compose"]').click() if page.locator('[data-action="diet-compose"]').count() else None   # plan perso vide : repas types facultatifs, cachés
    page.wait_for_selector('.diet-plan-view [data-action="diet-add-food"]')


def pick_food(page, query, name):
    page.wait_for_selector('#dietFoodSearch')
    page.fill('#dietFoodSearch', query)
    settle(page)
    i = page.evaluate("n => [...document.querySelectorAll('#dietFoodList .diet-cand__name')].findIndex(e => e.textContent === n)", name)
    page.locator('#dietFoodList .diet-cand').nth(max(i, 0)).click()


def t_unites(bench, eng, dev, theme):
    """Quantités à l'unité (docs/NUTRITION_V1.md) : « 2 œufs » → 100 g et leurs kcal, stockés en grammes, unité à côté."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, with_plan(NOW))
        open_editor(page)
        page.locator('[data-action="diet-add-food"]').nth(2).click()   # Collation
        pick_food(page, 'oeuf dur', 'Œuf dur')   # « Oeuf dur » de Ciqual, écrit avec la ligature à l'écran
        page.wait_for_selector(f'{LIVE_SHEET} #qtyVal')
        R.check(page.text_content(f'{LIVE_SHEET} .sheet__title') == 'Œuf dur', f'{t} œuf : titre « Œuf dur »')
        settle(page)
        seg = page.locator(f'{LIVE_SHEET} .qty__mode .segmented__btn').all_inner_texts()
        R.check(seg == ['Grammes', 'Œuf'] and page.get_attribute(f'{LIVE_SHEET} [data-qmode="0"]', 'aria-pressed') == 'true',
                f'{t} œuf : « Grammes | Œuf », à l\'unité d\'office ({seg})')
        R.check(page.input_value(f'{LIVE_SHEET} #qtyVal') == '1' and page.evaluate("document.activeElement.id") != 'qtyVal', f'{t} œuf : 1 œuf, sans clavier à l\'ouverture')
        page.click(f'{LIVE_SHEET} [data-qstep="1"]')
        eq = nb(page.text_content(f'{LIVE_SHEET} #qtyEq [aria-hidden="true"]'))
        R.check(page.input_value(f'{LIVE_SHEET} #qtyVal') == '2' and eq == '2 œufs · 100 g · 134 kcal', f'{t} œuf : + → « 2 œufs · 100 g · 134 kcal » ({eq!r})')
        R.check(page.text_content(f'{LIVE_SHEET} #qtyEq .sr-text') == '2 œufs, 100 grammes, 134 kilocalories', f'{t} œuf : VoiceOver en toutes lettres')
        R.check(nb(page.text_content(f'{LIVE_SHEET} #qtyUnit')) == 'œufs' and 'environ 50' in nb(page.text_content(f'{LIVE_SHEET} #qtyHint')), f'{t} œuf : unité accordée, poids moyen « environ »')
        mac = nb(page.text_content(f'{LIVE_SHEET} #qtyMacros [aria-hidden="true"]'))
        R.check(re.fullmatch(r'Protéines \d+(,\d)? g · Glucides \d+(,\d)? g · Lipides \d+(,\d)? g', mac) and nb(page.text_content(f'{LIVE_SHEET} #qtyHint')) == '1 œuf : environ 50 g, poids moyen.',
                f'{t} œuf : macros en toutes lettres, note du poids moyen ({mac!r})')
        vis = page.evaluate("s => { const m = document.querySelector(s + ' #qtyMacros').getBoundingClientRect(), b = document.querySelector(s + ' .sheet__body').getBoundingClientRect(); return m.bottom <= b.bottom + 1 && m.top >= b.top; }", LIVE_SHEET)
        R.check(vis, f'{t} œuf : ligne des macros visible sans défiler')
        R.check(page.get_attribute(f'{LIVE_SHEET} [data-qstep="1"]', 'aria-label') == '1 œuf de plus', f'{t} œuf : boutons nommés')
        st = small_targets(page, f'{LIVE_SHEET} button')
        R.check(not st, f'{t} feuille de quantité : cibles de 44 pt {st}')
        ct = cut_texts(page, LIVE_SHEET)
        R.check(not ct and no_hscroll(page), f'{t} feuille de quantité : aucun texte coupé {ct}')
        shot(page, LOT, f'q1-quantite-oeufs-{t}')
        # Grammes ↔ unité : 2 œufs = 100 g ; 120 g → 2 œufs (arrondi à l'œuf)
        page.click(f'{LIVE_SHEET} [data-qmode="-1"]')
        R.check(page.input_value(f'{LIVE_SHEET} #qtyVal') == '100' and nb(page.text_content(f'{LIVE_SHEET} #qtyUnit')) == 'g', f'{t} œuf : en grammes, 100 g')
        page.fill(f'{LIVE_SHEET} #qtyVal', '120')
        page.click(f'{LIVE_SHEET} [data-qmode="0"]')
        R.check(page.input_value(f'{LIVE_SHEET} #qtyVal') == '2', f'{t} œuf : 120 g → 2 œufs')
        page.click(f'{LIVE_SHEET} .sheet__btn--confirm')
        settle(page)
        it = page.evaluate("data.dietPlans.d_masse01.meals[2].items.at(-1)")
        R.check(it and it['name'] == 'Oeuf dur' and it['g'] == 100 and it.get('por') == {'n': 2, 'u': 'œuf', 'pl': 'œufs', 'g': 50}, f'{t} œuf : 100 g stockés, unité à côté ({it})')
        R.check(page.evaluate("Math.round(dietItemMacros(data.dietPlans.d_masse01.meals[2].items.at(-1)).kcal)") == 134, f'{t} œuf : 134 kcal comptées')
        row = page.locator(f'.diet-plan-view [data-action="diet-item-menu"][data-item="{it["id"]}"]')
        R.check('2 œufs · 100 g · 134 kcal' in nb(row.inner_text()) and '2 œufs, 100 grammes' in row.locator('.sr-text').text_content(), f'{t} plan : « 2 œufs · 100 g » affiché et dit')
        # Modifier : la feuille rouvre à l'unité, 3 œufs → 150 g
        row.click()
        tap_dialog(page, 'Changer la quantité')
        page.wait_for_selector(f'{LIVE_SHEET} #qtyVal')
        R.check(page.input_value(f'{LIVE_SHEET} #qtyVal') == '2', f'{t} modifier : rouvert sur 2 œufs')
        page.click(f'{LIVE_SHEET} [data-qstep="1"]')
        page.click(f'{LIVE_SHEET} .sheet__btn--confirm')
        settle(page)
        it = page.evaluate("data.dietPlans.d_masse01.meals[2].items.at(-1)")
        R.check(it['g'] == 150 and it['por']['n'] == 3, f'{t} modifier : 3 œufs, 150 g ({it})')
        # Journée : la ligne du repas dit « 3 œufs · 150 g »
        page.evaluate("switchTab('train', { reset: true }); navigate('nutrition')")
        page.wait_for_selector('.diet-meal[data-meal="m3"]')
        R.check('3 œufs · 150 g' in nb(page.inner_text('.diet-meal[data-meal="m3"]')), f'{t} Nutrition : « 3 œufs · 150 g »')
        R.check(not page.errors, f'{t} unités : aucune erreur JS {page.errors[:2]}')


# Clavier iOS simulé : visualViewport remplacé par un faux (hauteur réduite), 'resize' déclenché à la main
FAKE_VV = """(() => {
  const vv = new EventTarget(); let kb = 0;
  for (const [k, f] of Object.entries({ height: () => innerHeight - kb, width: () => innerWidth, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, scale: () => 1 }))
    Object.defineProperty(vv, k, { get: f });
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
  window.__kb = px => { kb = px; vv.dispatchEvent(new Event('resize')); };
})();"""


def t_clavier(bench):
    """Clavier ouvert (signalé le 10/11) : la feuille « Ajouter un aliment » et son bouton Scanner restent au-dessus,
    le contenu défile ; clavier refermé, tout revient en bas."""
    engines = dict((d, e) for e, d in ALL_DEVICES)
    # iPhone 17 : vraie marge du haut (Dynamic Island, simulée) : la feuille ne doit pas monter dessous (15/11)
    for dev in ('iPhone 13', 'iPhone SE', 'iPhone 17'):
        for theme in THEMES:
            t = tag(dev, theme) + '-clavier'
            with bench.frozen_page(NOW, engines[dev], dev, theme) as page:
                page.add_init_script(FAKE_VV)
                open_app(page, theme, with_plan(NOW))
                open_editor(page)
                page.locator('[data-action="diet-add-food"]').first.click()
                page.wait_for_selector('#dietFoodSearch')
                page.fill('#dietFoodSearch', 'riz')
                settle(page)
                kb = 260 if dev == 'iPhone SE' else 336
                page.evaluate('px => __kb(px)', kb)
                settle(page)
                m = page.evaluate("""([sel, kb]) => { const r = e => document.querySelector(sel + ' ' + e).getBoundingClientRect(), body = document.querySelector(sel + ' .sheet__body');
                    const vis = innerHeight - kb, s = r('.sheet'), sc = r('.diet-cand--scan'), ok = r('.sheet__btn--cancel');
                    return { open: document.documentElement.classList.contains('kb-open'), vis, bottom: s.bottom, top: s.top, scanTop: sc.top, scanBottom: sc.bottom,
                      barTop: ok.top, scrolls: body.scrollHeight > body.clientHeight + 1 }; }""", [LIVE_SHEET, kb])
                safe_top = page.evaluate("() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sim-sai-top')) || 0")
                R.check(m['open'] and m['bottom'] <= m['vis'] + 1 and m['top'] >= safe_top, f'{t} feuille au-dessus du clavier, sous la barre d\'état (marge {safe_top}) {m}')
                R.check(m['scanTop'] >= m['top'] and m['scanBottom'] <= m['vis'], f'{t} bouton Scanner visible au-dessus du clavier {m}')
                R.check(m['barTop'] >= 0, f'{t} Annuler visible {m}')
                R.check(m['scrolls'] and page.evaluate("s => { const b = document.querySelector(s + ' .sheet__body'); b.scrollTop = 200; return b.scrollTop > 0; }", LIVE_SHEET),
                        f'{t} contenu de la feuille qui défile')
                page.evaluate("s => { document.querySelector(s + ' .sheet__body').scrollTop = 0; }", LIVE_SHEET)
                # Clavier simulé dessiné en gris (captures lisibles), transparent aux touches et à elementFromPoint
                page.evaluate('''px => { const k = document.createElement('div'); k.id = 'fakeKb';
                    k.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${px}px;background:#8e8e93;z-index:99999;pointer-events:none`;
                    document.body.appendChild(k); }''', kb)
                # Rien de la page dans la feuille, voile sur toute la zone visible, rien de la feuille sous son bord
                leak = page.evaluate('''([sel, kb]) => { const root = document.querySelector(sel), s = root.querySelector('.sheet'), r = s.getBoundingClientRect(), bad = [];
                    for (let y = 4; y < innerHeight; y += 12) for (let x = 4; x < innerWidth; x += 24) {
                      if (y < r.top + 16 && (x < r.left + 16 || x > r.right - 16)) continue;   // coins arrondis
                      const e = document.elementFromPoint(x, y), inSheet = s.contains(e), inRoot = root.contains(e);
                      const want = y >= innerHeight - kb ? !inSheet : y < r.top ? inRoot && !inSheet : inSheet;
                      if (!want) bad.push([x, y, e && (e.className || e.tagName)]);
                    }
                    return bad.slice(0, 4); }''', [LIVE_SHEET, kb])
                R.check(not leak, f'{t} feuille coupée net, page couverte par le voile {leak}')
                shot(page, LOT, f'k1-clavier-ouvert-{t}')
                page.evaluate("() => document.getElementById('fakeKb').remove()")
                page.evaluate('() => __kb(0)')
                settle(page)
                back = page.evaluate("s => [document.documentElement.classList.contains('kb-open'), Math.round(document.querySelector(s + ' .sheet').getBoundingClientRect().bottom), innerHeight]", LIVE_SHEET)
                R.check(not back[0] and abs(back[1] - back[2]) <= 1, f'{t} clavier refermé : feuille revenue en bas {back}')
                R.check(not page.errors, f'{t} clavier : aucune erreur JS {page.errors[:2]}')


HIDE = """() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }"""
SHOW = """() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }"""


def big_title(page):
    """Jour affiché : en tête de la ligne du plan (le grand titre dit toujours « Nutrition », panel vague 4)."""
    return page.inner_text('.diet-plan-from__day').strip()


def t_jour_et_retirer(bench, eng, dev, theme):
    """Retour de Maxence du 10/11 : l'app rouverte restait sur « Hier » (ses ajouts partaient sur la veille), et un
    aliment du plan ne se retirait pas. Jour passé : « Revenir à aujourd'hui », toast « Ajouté à hier · Dîner », oublié au
    retour dans l'app après quelques minutes et sur une route restaurée ; aliment du plan : retirer, remettre, quantité."""
    t = tag(dev, theme) + '-jour'
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, with_plan(NOW))
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check(big_title(page) == "Aujourd'hui" and page.locator('[data-action="diet-today"]').count() == 0, f'{t} aujourd\'hui par défaut, sans bouton de retour')
        # Hier, choisi dans la frise : titre, bouton « Revenir à aujourd'hui », ajout sur hier dit dans le toast
        page.click('.diet-week__day[data-day="2026-11-04"]')
        settle(page)
        R.check(big_title(page) == 'Hier' and page.locator('[data-action="diet-today"]').is_visible(), f'{t} hier : titre et « Revenir à aujourd\'hui »')
        layout(page, t, 'hier')
        shot(page, LOT, f'j1-hier-{t}')
        page.click('[data-action="diet-day-add"][data-meal="m4"]')
        page.wait_for_selector('#dietFoodSearch')
        page.fill('#dietFoodSearch', 'huile olive')
        settle(page)
        page.locator('#dietFoodList .diet-cand').first.click()
        qty_grams(page, '10')
        settle(page)
        R.check('Ajouté à hier · Dîner' in toast(page), f'{t} toast « Ajouté à hier · Dîner » ({toast(page)!r})')
        R.check(page.evaluate("!!data.dietLog['2026-11-04']?.extras?.m4 && !data.dietLog['2026-11-05']"), f'{t} ajout enregistré sur hier')
        page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        page.click('[data-action="diet-today"]')
        settle(page)
        R.check(big_title(page) == "Aujourd'hui" and page.evaluate('currentRoute()') == 'nutrition', f'{t} « Revenir à aujourd\'hui »')
        # Hier choisi, app quittée 6 minutes : aujourd'hui au retour (1 minute : hier gardé)
        page.click('.diet-week__day[data-day="2026-11-04"]')
        settle(page)
        page.evaluate(HIDE)
        page.clock.run_for(60_000)
        page.evaluate(SHOW)
        settle(page)
        R.check(big_title(page) == 'Hier', f'{t} retour après 1 min : hier gardé')
        page.evaluate(HIDE)
        page.clock.run_for(5 * 60_000)
        page.evaluate(SHOW)
        settle(page)
        R.check(big_title(page) == "Aujourd'hui" and page.evaluate('currentRoute()') == 'nutrition', f'{t} retour après 6 min : aujourd\'hui ({page.evaluate("currentRoute()")})')
        # Route d'hier restaurée (retour système, historique) sans choix dans la frise : aujourd'hui
        page.evaluate("navigate(makeRoute('nutrition', '2026-11-04'), { replace: true })")
        settle(page)
        R.check(big_title(page) == "Aujourd'hui", f'{t} route d\'hier restaurée : aujourd\'hui')
        # Retirer l'œuf pour aujourd'hui : feuille de l'aliment, ligne barrée « Remettre », totaux recalculés, Annuler
        page.click('.diet-meal[data-meal="m1"] .diet-item[data-item="i1"]')
        page.wait_for_selector(f'{LIVE_SHEET} [data-swap="off"]')
        sw = page.inner_text('.diet-swap')
        R.check('Changer la quantité' in sw and "Retirer pour aujourd'hui" in sw, f'{t} feuille : quantité et retirer')
        R.check(small_targets(page, '.sheet button.diet-cand') == [], f'{t} feuille : 44 pt')
        page.locator(f'{LIVE_SHEET} [data-swap="off"]').scroll_into_view_if_needed()
        shot(page, LOT, f'j2-feuille-aliment-{t}')
        meal0 = page.evaluate("Math.round(dietDayProgress(data, data.dietActive).meals[0].macros.kcal)")
        egg = page.evaluate("Math.round(dietItemMacros(data.dietPlans.d_masse01.meals[0].items[0]).kcal)")
        page.click(f'{LIVE_SHEET} [data-swap="off"]')
        settle(page)
        row = page.locator('.diet-item--off[data-item="i1"]')
        R.check(row.count() == 1 and 'Remettre' in row.inner_text() and 'Retiré aujourd' in row.inner_text(), f'{t} ligne barrée « Remettre »')
        after = page.evaluate("Math.round(dietDayProgress(data, data.dietActive).meals[0].macros.kcal)")
        R.check(abs(after - (meal0 - egg)) <= 1, f'{t} repas recalculé ({meal0} - {egg} = {after})')
        R.check(page.evaluate("data.dietPlans.d_masse01.meals[0].items.length") == 2, f'{t} le plan ne change pas')
        R.check("Retiré pour aujourd'hui" in toast(page), f'{t} toast avec Annuler ({toast(page)!r})')
        layout(page, t, 'aliment retiré')
        page.evaluate("document.querySelector('.diet-meal[data-meal=\"m1\"]').scrollIntoView({ block: 'center' })")
        shot(page, LOT, f'j3-aliment-retire-{t}')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.locator('.diet-item--off').count() == 0, f'{t} Annuler : remis')
        page.click('.diet-meal[data-meal="m1"] .diet-item[data-item="i1"]')
        page.click(f'{LIVE_SHEET} [data-swap="off"]')
        settle(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        page.click('.diet-item--off[data-item="i1"]')
        settle(page)
        R.check(page.locator('.diet-item--off').count() == 0 and abs(page.evaluate("Math.round(dietDayProgress(data, data.dietActive).meals[0].macros.kcal)") - meal0) <= 1, f'{t} « Remettre » d\'un toucher')
        # Changer la quantité de la banane : 60 g au lieu de 120, « Prévu : 120 g »
        page.click('.diet-meal[data-meal="m1"] .diet-item[data-item="i2"]')
        page.wait_for_selector(f'{LIVE_SHEET} [data-swap="qty"]')
        page.click(f'{LIVE_SHEET} [data-swap="qty"]')
        qty_grams(page, '60')
        settle(page)
        R.check(page.evaluate("dietDayProgress(data, data.dietActive).swaps.i2?.g") == 60, f'{t} quantité du jour : 60 g')
        R.check('Prévu' in page.inner_text('.diet-item[data-item="i2"]') and page.evaluate("data.dietPlans.d_masse01.meals[0].items[1].g") == 120, f'{t} « Prévu : 120 g », plan inchangé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_minuit(bench):
    """Écran Nutrition, puis carte de l'accueil, ouverts avant minuit : après minuit, la nouvelle journée, et ce qu'on coche y va."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    eve = local_ms(2026, 11, 5, 23, 58, tz=PARIS)
    with bench.frozen_page(eve, eng, 'iPhone 13', 'dark') as page:
        open_app(page, 'dark', with_plan(eve))
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        page.click('.diet-meal[data-meal="m1"] [data-action="diet-check"]')
        settle(page)
        page.clock.run_for(150_000)   # 00 h 00 min 30, écran ouvert
        settle(page)
        day = page.get_attribute('.diet-week__day--on', 'data-day')
        R.check(big_title(page) == "Aujourd'hui" and day == '2026-11-06' and page.locator('.diet-meal--done').count() == 0, f'minuit écran ouvert : nouvelle journée ({day})')
        page.click('.diet-meal[data-meal="m1"] [data-action="diet-check"]')
        settle(page)
        R.check(page.evaluate("[data.dietLog['2026-11-05']?.done, data.dietLog['2026-11-06']?.done]") == [['m1'], ['m1']], 'coché après minuit : sur le nouveau jour, la veille intacte')
        R.check(not page.errors, f'minuit : aucune erreur JS {page.errors[:2]}')
    eve = local_ms(2026, 11, 5, 23, 59, tz=PARIS)
    with bench.frozen_page(eve, eng, 'iPhone 13', 'light') as page:
        open_app(page, 'light', with_plan(eve))
        page.click('.diet-home__meal--next [data-action="diet-check"]')
        settle(page)
        R.check(page.locator('.diet-home__meal--next[data-meal="m2"]').count() == 1, 'accueil 23 h 59 : petit-déjeuner coché')
        page.clock.run_for(90_000)
        settle(page)
        R.check(page.locator('.diet-home__meal--next[data-meal="m1"]').count() == 1 and page.locator('.diet-home__meal--done').count() == 0,
                f'minuit : carte de l\'accueil sur la nouvelle journée ({page.inner_text(".diet-home")!r})')
        R.check(not page.errors, f'minuit accueil : aucune erreur JS {page.errors[:2]}')


# ── Vague 4 (demandes de Maxence) ───────────────────────────

def t_vague4(bench, eng, dev, theme):
    """Vague 4 : carte de l'accueil (nom du plan, tous les repas), légende des macros, « Créer « … » » en tête,
    étiquettes cru / cuit, rappel « Pesé cuit ? » avec la version cuite prise d'un toucher."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, with_plan(NOW))
        card = page.locator('.diet-home')
        card.scroll_into_view_if_needed()
        R.check(nb(page.inner_text('.diet-home__plan')) == 'Prise de masse', f'{t} v4 carte : nom du plan')
        rows = page.locator('.diet-home__meal')
        names = [nb(x) for x in page.locator('.diet-home__mname').all_inner_texts()]
        R.check(names == ['Petit-déjeuner', 'Déjeuner', 'Collation', 'Dîner'], f'{t} v4 carte : les 4 repas ({names})')
        kc = [nb(x) for x in page.locator('.diet-home__mkcal').all_inner_texts()]
        R.check(len(kc) == 4 and all(re.fullmatch(r'\d[\d ]* kcal', k) for k in kc), f'{t} v4 carte : kcal de chaque repas ({kc})')
        # Panel nutri-final t1 : chaque repas pas encore coché se coche d'ici, le prochain reste en gras
        R.check(page.locator('.diet-home [data-action="diet-check"]').count() == 4
                and page.locator('.diet-home__meal--next[data-meal="m1"] [data-action="diet-check"]').count() == 1, f'{t} v4 carte : un rond par repas, le prochain en avant')
        lbl = page.get_attribute('.diet-home__open', 'aria-label') or ''
        R.check('Prise de masse' in lbl and 'Déjeuner' in lbl and 'Dîner' in lbl and lbl.endswith('Ouvrir'), f'{t} v4 carte : VoiceOver dit le plan et les repas ({lbl[:90]!r})')
        R.check(page.evaluate("[...document.querySelectorAll('.diet-home__mtext')].every(e => e.getAttribute('aria-hidden') === 'true')"), f'{t} v4 carte : lignes cachées à VoiceOver (dites par le bouton)')
        h = page.evaluate("document.querySelector('.diet-home').getBoundingClientRect().height")
        R.check(rows.count() == 4 and h < 330, f'{t} v4 carte : compacte ({round(h)} px)')
        layout(page, t, 'v4 carte de l\'accueil')
        shot(page, LOT, f'v4-1-carte-{t}')
        page.click('.diet-home__meal--next [data-action="diet-check"]')
        settle(page)
        R.check(page.locator('.diet-home__meal--done[data-meal="m1"]').count() == 1 and page.locator('.diet-home__meal--next[data-meal="m2"] .diet-check').count() == 1,
                f'{t} v4 carte : coché d\'un toucher, le suivant prend le bouton')
        shot(page, LOT, f'v4-2-carte-cochee-{t}')
        # Toucher une ligne (pas le bouton) : ouvre Nutrition ; légende des lettres une fois sous « Repas » (espaces ignorés : sur 320 pt, la légende avec ses pastilles passe à la ligne et WebKit peut y perdre une espace)
        page.locator('.diet-home__meal[data-meal="m3"] .diet-home__mtext').click()
        page.wait_for_selector('.nutrition-view .diet-sum')
        leg = page.locator('.nutrition-view .diet-legend')
        R.check(leg.count() == 1 and ''.join(nb(leg.inner_text()).split()) == 'Protéines·Glucides·Lipides' and leg.get_attribute('aria-hidden') == 'true',
                f'{t} v4 Nutrition : légende des macros, une fois ({leg.count()}, {leg.inner_text()!r})')
        layout(page, t, 'v4 Nutrition légende')
        # Recherche : « whey » absent de Ciqual → « Créer « whey » » en tête, nom prérempli
        open_editor(page)
        R.check(page.locator('.diet-plan-view .diet-legend').count() == 1 and page.locator('.diet-plan-view .diet-legend .diet-dot').count() == 3,
                f'{t} v4 éditeur : légende des macros, pastilles de couleur')
        page.locator('[data-action="diet-add-food"]').nth(2).click()
        page.wait_for_selector('#dietFoodSearch')
        page.fill('#dietFoodSearch', 'whey')
        settle(page)
        first = page.locator('#dietFoodList > *').first
        R.check('diet-cand--create' in (first.get_attribute('class') or '') and nb(first.locator('.diet-cand__name').inner_text()) == 'Créer « whey »',
                f'{t} v4 recherche : « Créer « whey » » en tête')
        R.check(page.locator('.diet-pick > .diet-cand--new').count() == 1, f'{t} v4 recherche : « Créer un aliment » reste en bas')
        shot(page, LOT, f'v4-3-creer-en-tete-{t}')
        first.click()
        page.wait_for_selector('#dietFoodName')
        R.check(page.input_value('#dietFoodName') == 'Whey', f'{t} v4 créer : nom prérempli ({page.input_value("#dietFoodName")!r})')
        page.click(f'{LIVE_SHEET} .sheet__btn--cancel')
        settle(page)
        # Riz blanc : trouvé pile, pas de « Créer » ; étiquettes cru / cuit
        page.locator('[data-action="diet-add-food"]').nth(2).click()
        page.wait_for_selector('#dietFoodSearch')
        page.fill('#dietFoodSearch', 'riz blanc')
        settle(page)
        R.check(page.locator('#dietFoodList .diet-cand--create').count() == 0, f'{t} v4 recherche : « riz blanc » trouvé pile, pas de « Créer »')
        tags = page.evaluate("""[...document.querySelectorAll('#dietFoodList .diet-cand')].map(b => [b.querySelector('.diet-cand__name')?.textContent, b.querySelector('.diet-tag')?.textContent || ''])""")
        crus = [n for n, tg in tags if tg == 'cru']
        cuits = [n for n, tg in tags if tg == 'cuit']
        # Le mot de l'étiquette n'est plus répété dans le nom (« Riz blanc, cru » + « cru », retour de Gérard du 26/11)
        R.check('Riz blanc' in crus and 'Riz blanc, sans sel ajouté' in cuits, f'{t} v4 recherche : étiquettes cru et cuit ({len(crus)} cru, {len(cuits)} cuit)')
        R.check(page.locator('#dietFoodList .diet-legend').count() == 1 and page.locator('#dietFoodList .diet-legend .diet-dot').count() == 3,
                f'{t} v4 recherche : légende des macros, pastilles de couleur')
        # Barre de la feuille mesurée après son animation d'ouverture (en CI, mesurée pendant : « Annuler » à 40 pt)
        page.wait_for_function("s => [...document.querySelectorAll(s)].every(e => !e.getAnimations().length)", arg=f'{LIVE_SHEET}, {LIVE_SHEET} *')
        st = small_targets(page, f'{LIVE_SHEET} button')
        if st:   # détail pour comprendre un échec en CI (taille de chaque bouton trop petit, taille de la fenêtre)
            st = page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled).map(e => [e.textContent.trim().slice(0, 12), e.getBoundingClientRect()])
                .filter(([, r]) => r.width < 44 || r.height < 44).map(([n, r]) => n + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)).concat(['vue ' + innerWidth + 'x' + innerHeight])""", f'{LIVE_SHEET} button')
        R.check(not st, f'{t} v4 recherche : 44 pt {st}')
        ct = cut_texts(page, LIVE_SHEET)
        R.check(not ct, f'{t} v4 recherche : aucun texte coupé {ct}')
        shot(page, LOT, f'v4-4-cru-cuit-{t}')
        # Riz blanc cru choisi : « Pesé cuit ? Choisis la version cuite. », un toucher prend le riz cuit
        pick_food(page, 'riz blanc', 'Riz blanc')   # « Riz blanc, cru » affiché « Riz blanc » + étiquette « cru »
        page.wait_for_selector(f'{LIVE_SHEET} .qty__twin')
        tw = nb(page.inner_text(f'{LIVE_SHEET} .qty__twin'))
        R.check('Pesé cuit ? Choisis la version cuite.' in tw and 'Prendre la version cuite' in tw
                and 'Riz blanc, cuit, sans sel ajouté' in (page.get_attribute(f'{LIVE_SHEET} [data-qtwin]', 'aria-label') or ''), f'{t} v4 quantité : rappel cru / cuit, en lien sous la quantité ({tw!r})')
        R.check(page.evaluate(f"(() => {{ const q = document.querySelector('{LIVE_SHEET} [data-qty]'), w = document.querySelector('{LIVE_SHEET} .qty__twin'); return !!(q.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING); }})()"),
                f'{t} v4 quantité : rappel après le champ (lu après lui par VoiceOver)')
        R.check(page.input_value(f'{LIVE_SHEET} #qtyVal') == '100', f'{t} v4 quantité : 100 g d\'office')
        # Mesurée après l'animation de la feuille (en CI chargée, mesurée pendant : boutons sous 44 pt, échec au hasard)
        page.wait_for_function("s => [...document.querySelectorAll(s)].every(e => !e.getAnimations().length)", arg=f'{LIVE_SHEET}, {LIVE_SHEET} *')
        st, ct = small_targets(page, f'{LIVE_SHEET} button'), cut_texts(page, LIVE_SHEET)
        R.check(st == [] and not ct, f'{t} v4 quantité : 44 pt, aucun texte coupé {st} {ct}')
        shot(page, LOT, f'v4-5-pese-cuit-{t}')
        page.click(f'{LIVE_SHEET} [data-qtwin]')
        settle(page)
        page.wait_for_selector(f'{LIVE_SHEET} #qtyVal, .ios-dialog__input')
        R.check(page.locator(f'{LIVE_SHEET} .qty__twin').count() == 0, f'{t} v4 version cuite : pas de second rappel')
        qty_grams(page, '180')
        # Panel vague 4 : la recherche disait déjà « cuit », la version cuite est voulue : aucun rappel « Pesé cru ? »
        R.check(page.evaluate("foodQuerySaysCook('riz blanc cuit') && foodQuerySaysCook('Poulet CRU') && !foodQuerySaysCook('riz blanc')"), f'{t} v4 recherche qui dit la cuisson reconnue')
        settle(page)
        it = page.evaluate("data.dietPlans.d_masse01.meals[2].items.at(-1)")
        R.check(it and it['food'] == RIZ and it['g'] == 180, f'{t} v4 version cuite ajoutée ({it and it["name"]}, {it and it["g"]} g)')
        R.check(not page.errors, f'{t} v4 aucune erreur JS {page.errors[:2]}')


def t_vague4_six_repas(bench):
    """Carte de l'accueil avec 6 repas : 3 autour du prochain et « et 3 autres », iPhone SE en texte agrandi."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone SE']
    plan = json.loads(json.dumps(PLAN))
    plan['meals'] += [{'id': 'm5', 'name': 'Collation du soir', 'items': [food_item(BANANE, 120, 'i9')]},
                      {'id': 'm6', 'name': 'Avant de dormir', 'items': [food_item(OEUF, 100, 'i10')]}]
    d = ppl_v2_today(now_ms=NOW)
    d['dietPlans'] = {'d_masse01': plan}
    d['dietEmptyDays'] = False   # mode pré-rempli (son propre plan commence vide par défaut depuis le 13/11)
    d['dietActive'] = 'd_masse01'
    d['dietLog'] = {'2026-11-05': {'plan': 'd_masse01', 'done': ['m1', 'm2', 'm3'], 'swaps': {}}}
    for theme in ('light', 'dark'):
        with bench.frozen_page(NOW, eng, 'iPhone SE', theme) as page:
            open_app(page, theme, json.dumps(d, ensure_ascii=False))
            page.locator('.diet-home').scroll_into_view_if_needed()
            ids = page.evaluate("[...document.querySelectorAll('.diet-home__meal')].map(e => e.dataset.meal)")
            R.check(ids == ['m3', 'm4', 'm5'] and nb(page.inner_text('.diet-home__more')) == 'et 3 autres', f'{theme} 6 repas : 3 autour du prochain, « et 3 autres » ({ids})')
            layout(page, f'SE-{theme}', '6 repas')
            shot(page, LOT, f'v4-6-six-repas-iPhone_SE-{theme}')
            # Texte agrandi : rien de coupé, 44 pt, pas de défilement de côté
            page.add_style_tag(content='html { font-size: 28px !important; }')
            page.evaluate("window.dispatchEvent(new Event('resize'))")
            settle(page)
            R.check(page.evaluate("document.documentElement.classList.contains('type-xl')"), f'{theme} texte agrandi actif')
            page.locator('.diet-home').scroll_into_view_if_needed()
            layout(page, f'SE-{theme}', '6 repas texte agrandi')
            shot(page, LOT, f'v4-7-six-repas-xl-iPhone_SE-{theme}')


def t_vague4_plein(bench):
    """Mes aliments plein (200) : prévenu, jamais le plus ancien retiré ; ajouter sans garder ; Gérer Mes aliments, retirer, Annuler."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    d = ppl_v2_today(now_ms=NOW)
    d['dietPlans'] = {'d_masse01': PLAN}
    d['dietEmptyDays'] = False   # mode pré-rempli (son propre plan commence vide par défaut depuis le 13/11)
    d['dietActive'] = 'd_masse01'
    d['dietFoods'] = [{'id': f'f{i}', 'name': f'Aliment perso {i}', 'fam': 'p', 'per': {'k': 100, 'p': 10, 'c': 10, 'f': 1}} for i in range(200)]
    seed_json = json.dumps(d, ensure_ascii=False)
    for theme in ('dark', 'light'):
        with bench.frozen_page(NOW, eng, 'iPhone 13', theme) as page:
            open_app(page, theme, seed_json)
            open_editor(page)

            def create(name):
                page.locator('[data-action="diet-add-food"]').nth(2).click()
                page.wait_for_selector('#dietFoodSearch')
                page.click('.diet-cand--new')
                page.wait_for_selector('#dietFoodName')
                page.fill('#dietFoodName', name)
                page.fill('#dietFoodP', '20')
                page.click('.sheet__btn--confirm')
                page.wait_for_selector('.ios-dialog')
            create('Barre maison')
            msg = page.inner_text('.ios-dialog')
            R.check('Mes aliments est plein' in msg and '200' in msg, f'{theme} plein : prévenu ({msg[:60]!r})')
            shot(page, LOT, f'v4-8-plein-{theme}')
            tap_dialog(page, 'Ajouter sans le garder')
            qty_grams(page, '50')
            settle(page)
            R.check(page.evaluate("data.dietPlans.d_masse01.meals[2].items.at(-1).name") == 'Barre maison', f'{theme} plein : ajouté au repas')
            R.check(page.evaluate("[data.dietFoods.length, data.dietFoods.at(-1).id, data.dietFoods.some(x => x.name === 'Barre maison')]") == [200, 'f199', False],
                    f'{theme} plein : rien retiré, pas gardé')
            # Gérer Mes aliments : la liste, retirer, Annuler
            create('Barre maison 2')
            tap_dialog(page, 'Gérer Mes aliments')
            page.wait_for_selector('.diet-foods-view')
            R.check('200 aliments perso, 200 au plus' in nb(page.inner_text('.diet-foods-view')) and page.locator('.diet-foods-view .diet-low').count() == 1, f'{theme} Mes aliments : 200 sur 200, plein dit')
            R.check(page.locator('.diet-foods-view [data-action="diet-food-menu"]').count() == 200, f'{theme} Mes aliments : la liste')
            layout(page, theme, 'Mes aliments')
            shot(page, LOT, f'v4-9-mes-aliments-{theme}')
            page.locator('.diet-foods-view [data-action="diet-food-menu"]').first.click()
            tap_dialog(page, 'Retirer de Mes aliments')
            settle(page)
            R.check(page.evaluate("[data.dietFoods.length, data.dietFoods[0].id, data.dietFoodsGone]") == [199, 'f1', ['f0']], f'{theme} retiré, noté pour la synchro')
            R.check('199 aliments perso, 200 au plus' in nb(page.inner_text('.diet-foods-view')) and 'Retiré : Aliment perso 0' in toast(page), f'{theme} retiré : compteur et toast')
            page.locator('.toast__action').click()
            settle(page)
            # Remis sous un nouvel identifiant, l'ancien reste retiré (nuit du 06/12 : un retrait déjà synchronisé ne l'efface plus)
            R.check(page.evaluate("[data.dietFoods.length, data.dietFoods[0].name, data.dietFoods[0].id !== 'f0', data.dietFoodsGone ?? null]") == [200, 'Aliment perso 0', True, ['f0']], f'{theme} Annuler : remis à sa place')
            # Réglages de la nutrition : entrée « Mes aliments »
            page.evaluate("navigate('diet-settings')")
            page.wait_for_selector('[data-action="go-diet-foods"]')
            R.check('200' in page.inner_text('[data-action="go-diet-foods"]'), f'{theme} réglages : Mes aliments et son nombre')
            R.check(not page.errors, f'{theme} plein : aucune erreur JS {page.errors[:2]}')



def t_repas_vides(bench, eng, dev, theme):
    """Retour de Maxence du 13/11 : « c'est relou d'avoir encore les repas d'avant, on peut pas les suppr ». Un repas
    entier se retire pour aujourd'hui (⋯, Annuler, « Remettre le repas prévu »), « Journée complète » sans lui ; réglage
    « Repas du jour : Vides » : rien de pré-rempli, on note ce qu'on mange (compté tout de suite), plan copié d'un toucher."""
    t = tag(dev, theme) + '-vides'
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, with_plan(NOW))
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check(page.locator('.diet-meal [data-action="diet-day-meal-menu"]').count() == 4, f'{t} ⋯ sur chaque repas')
        R.check('Repas du jour : pré-remplis par le plan' in nb(page.inner_text('[data-action="go-diet-settings"]')), f'{t} réglage dit sous « Réglages de la nutrition »')
        page.click('.diet-meal[data-meal="m2"] [data-action="diet-day-meal-menu"]')
        page.wait_for_selector('.ios-dialog')
        R.check("Retirer ce repas pour aujourd'hui" in page.inner_text('.ios-dialog'), f'{t} menu du repas : retirer pour aujourd\'hui')
        shot(page, LOT, f'r1-menu-repas-{t}')
        tap_dialog(page, "Retirer ce repas pour aujourd'hui")
        settle(page)
        m2 = page.locator('.diet-meal[data-meal="m2"]')
        R.check(m2.locator('.diet-check').count() == 0 and m2.locator('.diet-item--plan').count() == 1 and 'Remettre le repas type' in m2.inner_text(),
                f'{t} repas retiré : plus de rond, « Remettre le repas type » (plan perso)')
        R.check("Retiré pour aujourd'hui : Déjeuner" in nb(toast(page)), f'{t} toast avec Annuler ({toast(page)!r})')
        R.check(page.evaluate("dietDayProgress(data, data.dietActive).nMeals") == 3 and page.evaluate("data.dietPlans.d_masse01.meals[1].items.length") == 3,
                f'{t} 3 repas à cocher, plan inchangé')
        layout(page, t, 'repas retiré')
        m2.scroll_into_view_if_needed()
        shot(page, LOT, f'r2-repas-retire-{t}')
        page.locator('.toast__action').click()
        settle(page)
        R.check(m2.locator('.diet-check').count() == 1 and m2.locator('.diet-item[data-item]').count() == 3, f'{t} Annuler : repas remis')
        # Retiré puis « Remettre le repas prévu » d'un toucher
        page.click('.diet-meal[data-meal="m2"] [data-action="diet-day-meal-menu"]')
        tap_dialog(page, "Retirer ce repas pour aujourd'hui")
        page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        page.click('.diet-meal[data-meal="m2"] .diet-item--plan')
        settle(page)
        R.check(m2.locator('.diet-check').count() == 1 and page.evaluate("data.dietLog") is None, f'{t} « Remettre » : rien de gardé')
        # Déjeuner et dîner retirés, petit-déjeuner et collation cochés : journée complète, seuls les repas cochés comptent
        for m in ('m2', 'm4'):
            page.click(f'.diet-meal[data-meal="{m}"] [data-action="diet-day-meal-menu"]')
            tap_dialog(page, "Retirer ce repas pour aujourd'hui")
            page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        R.check(kcal_eaten(page) == 0, f'{t} rien de coché : rien de mangé')
        for m in ('m1', 'm3'):
            page.click(f'.diet-meal[data-meal="{m}"] .diet-check')
            settle(page)
        expect = page.evaluate("Math.round(['m1', 'm3'].reduce((n, id) => n + dietMealMacros(data.dietPlans.d_masse01.meals.find(m => m.id === id)).kcal, 0))")
        R.check('2 repas cochés sur 2' in page.inner_text('.diet-sum__line') and abs(kcal_eaten(page) - expect) <= 1, f'{t} journée complète sans les repas retirés ({kcal_eaten(page)} / {expect})')
        # Réglages : Repas du jour, Vides
        page.click('[data-action="go-diet-settings"]')
        page.wait_for_selector('[data-action="diet-day-mode"]')
        R.check(page.locator('[data-action="diet-day-mode"][aria-checked="true"]').inner_text().startswith('Pré-remplis'), f'{t} réglage : pré-remplis par défaut')
        page.click('[data-action="diet-day-mode"][data-blank="true"]')
        settle(page)
        R.check(page.evaluate("data.dietEmptyDays") is True and page.locator('[data-action="diet-day-mode"][data-blank="true"]').get_attribute('aria-checked') == 'true', f'{t} réglage : vides')
        layout(page, t, 'réglages repas du jour')
        shot(page, LOT, f'r3-reglage-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')

    # Journée vide (réglage gardé) : rien de pré-rempli ni compté, on note, le plan se copie
    d = json.loads(with_plan(NOW))
    d['dietEmptyDays'] = True
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        card = page.locator('.diet-home')
        R.check(card.count() == 1 and card.locator('.diet-check').count() == 0, f'{t} accueil : carte gardée, rien à cocher')
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check(page.locator('.diet-meal .diet-check').count() == 0 and page.locator('.diet-item--plan').count() == 4 and page.locator('.diet-item[data-item]').count() == 0,
                f'{t} jour vide : aucun aliment prévu, « Copier le repas type » sur chaque repas')
        R.check('Copier le repas type' in page.inner_text('.diet-meal[data-meal="m1"]') and "Rien de noté pour l'instant" in nb(page.inner_text('.diet-sum__line')), f'{t} jour vide : textes')
        R.check('sur 2 600 kcal' in nb(page.inner_text('.diet-sum')), f'{t} jour vide : objectif du plan gardé')
        layout(page, t, 'jour vide')
        shot(page, LOT, f'r4-jour-vide-{t}')
        page.click('[data-action="diet-day-add"][data-meal="m1"]')
        page.wait_for_selector('#dietFoodSearch')
        page.fill('#dietFoodSearch', 'huile olive')
        settle(page)
        page.locator('#dietFoodList .diet-cand').first.click()
        qty_grams(page, '10')
        settle(page)
        page.evaluate("document.querySelectorAll('.toast').forEach(x => x.remove())")
        noted = kcal_eaten(page)
        R.check(noted > 50 and '1 repas noté' in nb(page.inner_text('.diet-sum__line')), f'{t} noté : compté tout de suite ({noted} kcal)')
        page.click('.diet-meal[data-meal="m2"] .diet-item--plan')
        settle(page)
        m2 = page.locator('.diet-meal[data-meal="m2"]')
        R.check(m2.locator('.diet-check').count() == 1 and m2.locator('.diet-item[data-item]').count() == 3 and kcal_eaten(page) == noted,
                f'{t} plan du déjeuner copié : à cocher, pas compté avant')
        layout(page, t, 'jour vide, plan copié')
        page.evaluate("window.scrollTo(0, 0); document.querySelector('.scr')?.scrollTo?.(0, 0)")
        page.locator('.diet-meal[data-meal="m1"]').scroll_into_view_if_needed()
        shot(page, LOT, f'r5-jour-vide-note-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')

def t_repas_hier(bench, eng, dev, theme):
    """Retour de Maxence du 13/11 : « une option pour remettre le jour d'avant ». Jour vide : « Reprendre le repas d'hier »
    (ou du dernier jour des 7 d'avant) à côté de « Copier le plan de ce repas », ce qui sera repris nommé dessous ;
    un toucher le note (compté tout de suite), Annuler dans le message."""
    t = tag(dev, theme) + '-hier'
    d = json.loads(with_plan(NOW, {
        '2026-11-04': {'plan': 'd_masse01', 'done': ['m2'], 'swaps': {}},
        '2026-11-02': {'plan': 'd_masse01', 'done': [], 'swaps': {}, 'blank': True, 'extras': {'m1': [food_item(OEUF, 100, 'x1')]}},
    }))
    del d['dietEmptyDays']   # son propre plan : repas vides par défaut
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        reuse = lambda m: page.locator(f'.diet-meal[data-meal="{m}"] [data-action="diet-meal-reuse"]')
        R.check([reuse(m).count() for m in ('m1', 'm2', 'm3', 'm4')] == [1, 1, 0, 0], f'{t} « Reprendre » seulement là où il y a quelque chose')
        R.check(nb(reuse('m2').inner_text()).startswith("Reprendre le repas d'hier") and 'Riz' in reuse('m2').inner_text() and 'kcal' in reuse('m2').inner_text(),
                f'{t} hier : libellé et aliments ({nb(reuse("m2").inner_text())!r})')
        R.check(nb(reuse('m1').inner_text()).startswith('Reprendre le repas du lundi 2'), f'{t} jour plus ancien nommé ({nb(reuse("m1").inner_text())!r})')
        layout(page, t, 'reprendre le repas')
        page.locator('.diet-meal[data-meal="m2"]').scroll_into_view_if_needed()
        shot(page, LOT, f'r6-reprendre-hier-{t}')
        reuse('m2').click()
        settle(page)
        m2 = page.locator('.diet-meal[data-meal="m2"]')
        R.check(m2.locator('[data-action="diet-extra"]').count() == 3 and kcal_eaten(page) > 400 and reuse('m2').count() == 0,
                f'{t} repris : 3 ajouts comptés tout de suite ({kcal_eaten(page)} kcal)')
        R.check('Repris' in toast(page), f'{t} message avec Annuler ({toast(page)!r})')
        page.locator('.toast__action').click()
        settle(page)
        R.check(m2.locator('[data-action="diet-extra"]').count() == 0 and kcal_eaten(page) == 0 and reuse('m2').count() == 1, f'{t} Annuler : rien de gardé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')



def t_objectifs(bench, eng, dev, theme):
    """Retour de Maxence du 16/11 (« je peux pas modifier les kcal ? ») : la feuille Objectifs du jour montre « Aucun »
    dans un champ vide et les repas prévus à part ; calories fixées comme les protéines, protéines en g/kg (poids des
    Réglages) sans arrondi silencieux, « Aucun objectif », « Me proposer des objectifs » puis « Utiliser » ; plan du
    coach : objectifs en lecture seule."""
    t = tag(dev, theme) + '-obj'
    d = json.loads(with_plan(NOW))
    d['bodyWeightKg'] = 74.5
    sh = LIVE_SHEET
    plan_t = "data.dietPlans.d_masse01.targets ?? null"
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        page.evaluate("navigate(makeRoute('diet-plan', 'd_masse01'))")
        page.wait_for_selector('.diet-plan-view [data-action="diet-targets"]')
        foot = page.inner_text('.diet-plan-view')
        R.check('ne calcule pas' not in foot and 'Fixe tes objectifs' not in foot, f'{t} pied : plus de « l\'app ne calcule pas tes besoins », ni d\'invitation une fois les objectifs fixés')
        # 1. Modifier : calories tapées, protéines passées en g/kg (160 g restent 160 g)
        page.click('[data-action="diet-targets"]')
        page.wait_for_selector(f'{sh} #dietT_kcal')
        R.check(page.get_attribute(f'{sh} #dietT_c', 'placeholder') == '—' and page.input_value(f'{sh} #dietT_c') == '',
                f'{t} champ vide : un tiret, jamais le total des repas en gris')
        R.check('Repas types' in page.inner_text(f'{sh} .diet-form__hint'), f'{t} total des repas types écrit à part')
        R.check(nb(page.inner_text(f'{sh} .diet-field__label >> nth=0')) == 'Calories', f'{t} libellé « Calories »')
        settle(page)   # feuille posée (mise en page finale) avant de mesurer les cibles
        layout(page, t, 'feuille des objectifs', scope=f'{sh} .diet-tg')   # barre Annuler / OK : celle de toutes les feuilles
        shot(page, LOT, f'o1-objectifs-{t}')
        page.fill(f'{sh} #dietT_kcal', '2900')
        page.click(f'{sh} [data-tunit]')
        R.check(page.input_value(f'{sh} #dietT_p') == '2,1' and nb(page.inner_text(f'{sh} [data-tunit]')) == 'g/kg', f'{t} 160 g → 2,1 g/kg')
        R.check('= 160 g' in nb(page.inner_text(f'{sh} #dietTPkg')), f'{t} grammes exacts gardés ({nb(page.inner_text(sh + " #dietTPkg"))!r})')
        shot(page, LOT, f'o2-objectifs-gkg-{t}')
        page.click(f'{sh} .sheet__btn--confirm')
        settle(page)
        R.check(page.evaluate(plan_t) == {'kcal': 2900, 'p': 160}, f'{t} calories fixées, protéines inchangées ({page.evaluate(plan_t)})')
        R.check(page.evaluate('data.dietProteinPerKg') is True, f'{t} g/kg retenu sur l\'appareil')
        gap = page.inner_text('.diet-plan-view .diet-gap') if page.locator('.diet-plan-view .diet-gap').count() else ''
        R.check('kcal' in gap and 'de moins' in gap, f'{t} écart des calories montré comme celui des protéines ({gap!r})')
        # 2. En g/kg : 1,9 g/kg × 74,5 kg = 142 g
        page.click('[data-action="diet-targets"]')
        page.wait_for_selector(f'{sh} #dietT_p')
        # Focus de départ posé avant de taper : sheet() le donne au bouton OK 50 ms après l'ouverture (js/ui/sheet.js).
        # page.fill pose le focus sur le champ puis tape dans un second aller-retour : si la minuterie tombait entre
        # les deux, « 1,9 » partait vers OK et le champ gardait « 2,1 » (« = 160 g », échec au hasard)
        until(page, f"() => !!document.activeElement?.matches('{sh} .sheet__btn--confirm')")
        R.check(page.input_value(f'{sh} #dietT_p') == '2,1', f'{t} rouvert en g/kg')
        page.fill(f'{sh} #dietT_p', '1,9')
        R.check('= 142 g' in nb(page.inner_text(f'{sh} #dietTPkg')), f'{t} 1,9 g/kg = 142 g')
        page.fill(f'{sh} #dietT_p', '9')
        page.click(f'{sh} .sheet__btn--confirm')
        R.check('g/kg' in page.inner_text(f'{sh} #dietTErr'), f'{t} 9 g/kg refusé, feuille ouverte')
        page.fill(f'{sh} #dietT_p', '1,9')
        page.click(f'{sh} .sheet__btn--confirm')
        settle(page)
        R.check(page.evaluate(plan_t) == {'kcal': 2900, 'p': 142}, f'{t} protéines 142 g ({page.evaluate(plan_t)})')
        # 3. Remettre à zéro : « Aucun objectif », puis OK
        page.click('[data-action="diet-targets"]')
        page.wait_for_selector(f'{sh} [data-tclear]')
        page.click(f'{sh} [data-tclear]')
        R.check(all(page.input_value(f'{sh} #dietT_{k}') == '' for k in ('kcal', 'p', 'c', 'f')), f'{t} « Aucun objectif » vide les champs')
        page.click(f'{sh} .sheet__btn--confirm')
        settle(page)
        R.check(page.evaluate(plan_t) is None and 'Aucun' in page.inner_text('[data-action="diet-targets"]'), f'{t} plus aucun objectif')
        # 4. Proposition automatique (demande du 16/11 : « un truc qui calcule automatiquement… on choisit ou pas de
        # l'appliquer »). Sans âge, taille ni sexe : la carte dit ce qui manque ; « Compléter » les garde dans Réglages
        page.click('[data-action="diet-targets"]')
        page.wait_for_selector(f'{sh} #dietTCard [data-tcomplete]')
        card = nb(page.inner_text(f'{sh} #dietTCard'))
        R.check('il manque ton sexe, ton âge et ta taille' in card, f'{t} carte : ce qui manque ({card!r})')
        shot(page, LOT, f'o3a-carte-manque-{t}')
        page.click(f'{sh} [data-tcomplete]')
        page.wait_for_selector(f'{sh} [data-tstep="ask"]:not([hidden])')
        R.check(not page.is_visible(f'{sh} .sheet__btn--confirm'), f'{t} questions : OK caché (il enregistre la saisie)')
        R.check(page.input_value(f'{sh} #dietEKg') == '74,5', f'{t} poids des Réglages pré-rempli')
        page.click(f'{sh} [data-tseg="goal"][data-v="gain"]')
        page.click(f'{sh} [data-tseg="sex"][data-v="male"]')
        page.fill(f'{sh} #dietEAge', '16')
        page.fill(f'{sh} #dietECm', '180')
        page.click(f'{sh} [data-tcalc]')
        R.check('adulte' in page.inner_text(f'{sh} #dietEErr') and page.evaluate('data.birthYear') is None, f'{t} 16 ans : rien de proposé ni gardé')
        page.fill(f'{sh} #dietEAge', '25')
        layout(page, t, 'questions', scope=f'{sh} .diet-tg')
        shot(page, LOT, f'o3-completer-{t}')
        page.click(f'{sh} [data-tcalc]')
        page.wait_for_selector(f'{sh} [data-tstep="edit"]:not([hidden]) #dietTCard [data-tapply]')
        year = page.evaluate('new Date().getFullYear()')
        R.check(page.evaluate('[data.birthYear, data.heightCm, data.strengthSex, data.dietEstGoal, data.dietEstActivity]') == [year - 25, 180, 'male', 'gain', 'mid'],
                f'{t} infos gardées dans Réglages, objectif et activité retenus')
        card = nb(page.inner_text(f'{sh} #dietTCard'))
        R.check('2 980 kcal · Prot. 134 · Gluc. 460 · Lip. 67' in card and 'besoins estimés' in card and 'pas un avis médical' in card and 'D\'où viennent ces chiffres' in card
                and 'Mifflin' in page.text_content(f'{sh} #dietTCard .diet-tg__src'),
                f'{t} carte : proposition expliquée ({card[:160]!r})')
        R.check(page.evaluate(plan_t) is None, f'{t} jamais appliquée sans « Appliquer »')
        layout(page, t, 'carte proposition', scope=f'{sh} .diet-tg')
        shot(page, LOT, f'o4-carte-proposition-{t}')
        # Objectif changé dans la carte : recalculée, retenue
        page.click(f'{sh} [data-tcgoal="keep"]')
        R.check('2 710 kcal' in nb(page.inner_text(f'{sh} #dietTCard')) and page.evaluate('data.dietEstGoal') == 'keep', f'{t} maintien : 2 710 kcal, retenu')
        page.click(f'{sh} [data-tcgoal="gain"]')
        page.click(f'{sh} [data-tcadjust]')
        R.check(nb(page.input_value(f'{sh} #dietT_kcal')).replace(' ', '') == '2980' and page.input_value(f'{sh} #dietT_p') == '1,8', f'{t} « Ajuster » remplit la saisie (P en g/kg)')
        page.click(f'{sh} [data-tapply]')
        settle(page)
        R.check(page.evaluate(plan_t) == {'kcal': 2980, 'p': 134, 'c': 460, 'f': 67}, f'{t} « Appliquer » ({page.evaluate(plan_t)})')
        shot(page, LOT, f'o5-objectifs-utilises-{t}')
        # Poids changé dans Réglages : la carte suit, les objectifs restent tant qu'il n'applique pas
        page.evaluate("data.bodyWeightKg = 80; save(); render()")
        page.click('[data-action="diet-targets"]')
        page.wait_for_selector(f'{sh} #dietTCard [data-tapply]')
        R.check('Prot. 144' in nb(page.inner_text(f'{sh} #dietTCard')) and page.evaluate(plan_t)['p'] == 134, f'{t} nouveau poids : carte à jour, objectifs inchangés')
        page.click(f'{sh} .sheet__btn--cancel')
        settle(page)
        # 5. Plan du coach : objectifs lus, jamais modifiables
        page.evaluate("""() => { data.dietPlans.d_masse01.fromCoach = { coachId: 'c1', name: 'max', sentAt: 1 }; data.dietPlans.d_masse01.targets = { kcal: 2600, p: 160 }; save(); render(); }""")
        settle(page)
        R.check(page.locator('[data-action="diet-targets"]').count() == 0 and 'objectifs fixés par max' in page.inner_text('.diet-plan-view'),
                f'{t} plan du coach : objectifs en lecture seule, « fixés par max »')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_repas_types(bench, eng, dev, theme):
    """Retour de Maxence du 16/11 : « repas prévu, je comprends pas… c'est pas parce que j'ai mangé un truc que demain c'est
    ce repas que j'ai prévu ». Plan perso : repas types facultatifs, nommés comme tels, « Vider les repas types » (Annuler) ;
    sans repas types, l'écran ne montre que les objectifs ; un ajout du journal ne touche jamais le plan ; plan du coach
    inchangé (« Total prévu », repas prévus)."""
    t = tag(dev, theme) + '-types'
    alby = {'id': 'a1', 'name': 'Saint Alby · Allumettes fumées', 'food': None, 'fam': 'v', 'g': 200, 'per': {'k': 180, 'p': 18, 'c': 1, 'f': 12}, 'src': 'off'}
    d = ppl_v2_today(now_ms=NOW)
    d['dietPlans'] = {'d_prot01': {'name': 'Protéines', 'targets': {'p': 144}, 'meals': [
        {'id': 'm1', 'name': 'Petit-déjeuner', 'items': []}, {'id': 'm2', 'name': 'Déjeuner', 'items': [alby]},
        {'id': 'm3', 'name': 'Collation', 'items': []}, {'id': 'm4', 'name': 'Dîner', 'items': []}]}}
    d['dietActive'] = 'd_prot01'
    meals_js = "JSON.stringify(data.dietPlans.d_prot01.meals.map(m => m.items.map(i => i.name)))"
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        page.evaluate("navigate(makeRoute('diet-plan', 'd_prot01'))")
        page.wait_for_selector('.diet-plan-view .diet-types-title')
        v = nb(page.inner_text('.diet-plan-view'))
        R.check('Repas types (facultatif)' in v and 'Total des repas types' in v and 'Total prévu' not in v and 'Repas prévus' not in v,
                f'{t} repas ajoutés au plan : nommés « Repas types (facultatif) », jamais « prévus »')
        gap = nb(page.inner_text('.diet-plan-view .diet-gap'))
        R.check(gap.startswith('Tes repas types font') and 'protéines' in gap, f'{t} écart nommé « Tes repas types » ({gap!r})')
        layout(page, t, 'repas types')
        shot(page, LOT, f't1-repas-types-{t}')
        # Journal du jour : pas d'écart des repas types (il sert à composer, dans l'éditeur ; panel du 16/11)
        page.evaluate("navigate('nutrition')")
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check(page.locator('.nutrition-view .diet-gap').count() == 0, f'{t} journal d\'un plan perso : aucun écart des repas types')
        page.evaluate("goBack()")
        page.wait_for_selector('[data-action="diet-clear-meals"]')
        page.locator('[data-action="diet-clear-meals"]').scroll_into_view_if_needed()
        page.click('[data-action="diet-clear-meals"]')
        settle(page)
        R.check(page.evaluate(meals_js) == '[[],[],[],[]]' and page.evaluate("data.dietPlans.d_prot01.meals.length") == 4, f'{t} « Vider les repas types » : aliments retirés, repas gardés')
        v = nb(page.inner_text('.diet-plan-view'))
        R.check(page.locator('.diet-plan-view .diet-gap').count() == 0 and 'Total' not in v and page.locator('[data-action="diet-compose"]').count() == 1
                and page.locator('[data-action="diet-add-food"]').count() == 0, f'{t} vidé : objectifs seuls, ni total ni écart')
        R.check('Annuler' in toast(page), f'{t} toast Annuler ({toast(page)!r})')
        shot(page, LOT, f't2-repas-types-vides-{t}')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate(meals_js) == '[[],["Saint Alby · Allumettes fumées"],[],[]]', f'{t} Annuler : repas types remis')
        page.click('[data-action="diet-clear-meals"]')
        settle(page)
        # Journal du jour : un ajout reste dans la journée, le plan ne change pas, et demain rien n'est prévu
        page.evaluate("switchTab('train', { reset: true }); navigate('nutrition')")
        page.wait_for_selector('.nutrition-view [data-action="diet-day-add"][data-meal="m2"]')
        page.evaluate("""a => { dietAddExtra(data, 'd_prot01', 'm2', a); save(); render(); }""", alby)
        settle(page)
        R.check(page.evaluate(meals_js) == '[[],[],[],[]]', f'{t} ajout du journal : plan inchangé')
        R.check(page.evaluate("Object.keys(dietDay(data, 'd_prot01', dietDayKey(Date.now() + 86400000)).extras).length") == 0, f'{t} lendemain : rien de repris')
        # « Fini » sur un plan perso : seulement l'objectif de calories atteint (95 %), jamais sur un repas noté
        R.check(page.locator('.diet-sum--complete, .diet-week__dot--done').count() == 0 and 'atteint' not in page.inner_text('.diet-sum'),
                f'{t} un repas noté, sans objectif de calories : rien de « fini »')
        page.evaluate("data.dietPlans.d_prot01.targets = { kcal: 370, p: 144 }; save(); render()")
        settle(page)
        R.check('Objectif de calories atteint' in page.inner_text('.diet-sum') and page.locator('.diet-week__dot--done').count() == 1,
                f'{t} 360 kcal sur 370 : objectif atteint, point vert ({nb(page.inner_text(".diet-sum__line"))!r})')
        # Plan du coach : repas prévus gardés
        page.evaluate("""a => { data.dietPlans.d_prot01.fromCoach = { coachId: 'c1', name: 'max', sentAt: 1 }; data.dietPlans.d_prot01.meals[1].items = [a];
            save(); navigate(makeRoute('diet-plan', 'd_prot01')); }""", alby)
        page.wait_for_selector('.diet-plan-view')
        v = nb(page.inner_text('.diet-plan-view'))
        R.check('Total prévu' in v and 'Repas types' not in v and page.locator('[data-action="diet-clear-meals"]').count() == 0
                and nb(page.inner_text('.diet-plan-view .diet-gap')).startswith('Les repas prévus font'), f'{t} plan du coach : repas prévus inchangés')
        page.evaluate("navigate('nutrition')")
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check(page.locator('.nutrition-view .diet-gap').count() == 1 and 'Les repas prévus font' in nb(page.inner_text('.nutrition-view .diet-gap')),
                f'{t} journal du plan du coach : écart toujours affiché')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')



def swipe(page, sel, frac, dy=0):
    """Balayage du doigt simulé par les événements pointer (souris de Playwright) : de 85 % de la largeur vers la gauche,
    d'une fraction frac de la largeur ; dy : dérive verticale (défilement)."""
    page.locator(sel).first.evaluate("e => e.scrollIntoView({ block: 'center' })")   # jamais sous la barre d'onglets
    settle(page)
    box = page.locator(sel).first.bounding_box()
    x0, y0 = box['x'] + box['width'] * 0.85, box['y'] + box['height'] / 2
    page.mouse.move(x0, y0)
    page.mouse.down()
    for i in range(1, 9):
        page.mouse.move(x0 - box['width'] * frac * i / 8, y0 + dy * i / 8)
        page.wait_for_timeout(16)   # attente voulue : rythme du glissé (une image par pas)
    page.mouse.up()
    settle(page)


def t_balayage(bench, eng, dev, theme):
    """Retour de Maxence du 16/11 : « pour retirer des aliments, c'est mieux de slider ». Balayer à gauche révèle
    « Supprimer » (rouge, comme Mail) ; balayé jusqu'au bout, supprimé tout de suite ; Annuler dans le toast ; un
    défilement vertical n'ouvre rien ; journal du jour et repas types."""
    t = tag(dev, theme) + '-balayage'
    d = json.loads(with_plan(NOW, {'2026-11-05': {'plan': 'd_masse01', 'done': [], 'swaps': {}, 'extras': {'m2': [food_item(OEUF, 100, 'x1')]}}}))
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        page.evaluate("dietOpenMeals.add('m2'); render()")
        row = '.nutrition-view [data-swipe-del="diet-item-del"][data-item="i3"]'
        page.wait_for_selector(row)
        page.locator(row).scroll_into_view_if_needed()
        removed = "dietDay(data, 'd_masse01', dietDayKey()).removed"
        # Défilement vertical : rien ne s'ouvre
        swipe(page, row, 0.05, dy=80)
        R.check(page.locator('.swipe-del').count() == 0 and page.evaluate(removed) == [], f'{t} geste vertical : aucune ligne ouverte')
        # Balayage court : « Supprimer » révélé, rien de supprimé
        swipe(page, row, 0.3)
        R.check(page.locator('.swipe-del').count() == 1 and nb(page.inner_text('.swipe-del')) == 'Supprimer' and page.evaluate(removed) == [],
                f'{t} balayage court : « Supprimer » révélé')
        shot(page, LOT, f'b1-balayage-{t}')
        tx = page.evaluate(f"getComputedStyle(document.querySelector('{row}')).transform")
        R.check('matrix' in tx, f'{t} ligne décalée ({tx})')
        page.click('.swipe-del')
        settle(page)
        R.check(page.evaluate(removed) == ['i3'] and 'Annuler' in toast(page), f'{t} « Supprimer » : retiré pour la journée, Annuler ({toast(page)!r})')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate(removed) == [], f'{t} Annuler : remis')
        # Balayé jusqu'au bout : supprimé sans second toucher (ajout du jour)
        extra = '.nutrition-view [data-swipe-del="diet-extra-del"][data-extra="x1"]'
        page.wait_for_selector(extra)
        page.locator(extra).scroll_into_view_if_needed()
        swipe(page, extra, 0.8)
        R.check(page.evaluate("(dietDay(data, 'd_masse01', dietDayKey()).extras.m2 || []).length") == 0 and 'Annuler' in toast(page),
                f'{t} balayé jusqu\'au bout : ajout supprimé, Annuler')
        # Une ligne ouverte se referme d'un toucher, sans ouvrir le menu
        swipe(page, row, 0.3)
        page.locator(row).click()
        settle(page)
        R.check(page.locator('.swipe-del').count() == 0 and page.locator('.diet-swap').count() == 0, f'{t} toucher une ligne ouverte : refermée, rien d\'ouvert')
        # Repas types (éditeur du plan) ; le toast précédent ne doit pas couvrir la ligne
        open_editor(page)
        page.evaluate("dropScreenToast()")
        settle(page)
        cell = '.diet-plan-view [data-swipe-del="diet-plan-item-del"][data-item="i1"]'
        page.locator(cell).scroll_into_view_if_needed()
        swipe(page, cell, 0.8)
        ids = "data.dietPlans.d_masse01.meals[0].items.map(i => i.id)"
        R.check(page.evaluate(ids) == ['i2'], f'{t} repas type : aliment retiré d\'un balayage ({page.evaluate(ids)})')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate(ids) == ['i1', 'i2'], f'{t} Annuler : remis à sa place')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_changer_jour(bench, eng, dev, theme):
    """Retour de Maxence du 16/11 : « quand on veut voir le jour d'avant, ça fait un refresh pas beau ». La vue n'est plus
    recréée : barre et grand titre gardés, défilement gardé, seul le contenu du jour change (fondu de 180 ms)."""
    t = tag(dev, theme) + '-jour'
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, with_plan(NOW, {'2026-11-04': {'plan': 'd_masse01', 'done': ['m1', 'm2'], 'swaps': {}}}))
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-week')
        page.evaluate("document.querySelector('.nutrition-view').__garde = 1; document.querySelector('.nutrition-view .navbar').__garde = 1")
        page.evaluate("window.scrollTo(0, 120)")
        settle(page)
        y0 = page.evaluate('Math.round(window.scrollY)')
        title0 = page.inner_text('.diet-plan-from')
        # Toucher sans défilement automatique de Playwright (la frise est sous la barre une fois l'écran défilé)
        page.evaluate("""document.querySelector('.diet-week__day[data-day="2026-11-04"]').click()""")
        frames = []
        for k in range(3):
            frames.append(page.screenshot(path=shot_path(LOT, f'j{k + 1}-jour-avant-{t}')))   # suite d'images pendant le fondu
            settle(page)
        kept = page.evaluate("[document.querySelector('.nutrition-view')?.__garde, document.querySelector('.nutrition-view .navbar')?.__garde]")
        R.check(kept == [1, 1], f'{t} vue et barre gardées, pas recréées ({kept})')
        y1 = page.evaluate('Math.round(window.scrollY)')
        R.check(abs(y1 - y0) <= 1 and y0 > 0, f'{t} défilement gardé ({y0} → {y1})')
        R.check(page.inner_text('.diet-plan-from') != title0 and page.evaluate("location.hash").endswith('2026-11-04'),
                f'{t} jour choisi affiché, adresse à jour ({page.evaluate("location.hash")})')
        R.check(page.locator('.diet-week__day[data-day="2026-11-04"][aria-pressed="true"]').count() == 1, f'{t} frise : jour choisi coché')
        page.click('[data-action="diet-today"]')
        settle(page)
        R.check(page.evaluate("document.querySelector('.nutrition-view').__garde") == 1 and not page.evaluate("location.hash").endswith('2026-11-04'),
                f'{t} « Revenir à aujourd\'hui » : même vue')
        # Retour arrière puis retour sur Nutrition : l'écran se redessine normalement
        page.evaluate("goBack()")
        settle(page)
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def shot_path(lot, name):
    d = os.path.join(SHOTS, 'lot%s' % lot)
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, name.replace(' ', '_').replace('+', 'plus') + '.png')



def t_repas_gestion(bench, eng, dev, theme):
    """Demandes de Maxence du 16/11 : déplacer un aliment d'un repas à l'autre (repas types et journée), repas de base
    masqués plutôt que supprimés (réaffichés à leur place), repas ajoutés supprimables (confirmation, Annuler), jamais
    deux repas du même nom (sans casse ni accents)."""
    t = tag(dev, theme) + '-repas'
    d = json.loads(with_plan(NOW, {'2026-11-05': {'plan': 'd_masse01', 'done': [], 'swaps': {}, 'extras': {'m2': [food_item(OEUF, 100, 'x1')]}}}))
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        names = "data.dietPlans.d_masse01.meals.map(m => m.name + (m.hidden ? ' (masqué)' : ''))"
        R.check(page.evaluate("data.dietPlans.d_masse01.meals.map(m => m.base)") == ['b', 'l', 's', 'd'], f'{t} migration : repas de base reconnus')
        open_editor(page)
        # Déplacer un aliment de repas type : petit-déjeuner → déjeuner, Annuler
        page.locator('[data-action="diet-item-menu"][data-item="i2"]').click()
        tap_dialog(page, 'Déplacer vers…')
        tap_dialog(page, 'Déjeuner')
        items = "data.dietPlans.d_masse01.meals.map(m => m.items.map(i => i.id).join(','))"
        R.check(page.evaluate(items)[:2] == ['i1', 'i3,i4,i5,i2'] and 'Déplacé vers Déjeuner' in toast(page), f'{t} repas type déplacé ({page.evaluate(items)})')
        shot(page, LOT, f'g1-deplace-{t}')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate(items)[:2] == ['i1,i2', 'i3,i4,i5'], f'{t} Annuler : remis à sa place')
        # Repas de base : « Masquer ce repas », jamais « Supprimer »
        page.locator('[data-action="diet-meal-menu"][data-meal="m4"]').click()
        page.wait_for_selector('.ios-dialog__btn')
        labels = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check('Masquer ce repas' in labels and 'Supprimer le repas' not in labels, f'{t} dîner : masquer, pas supprimer ({labels})')
        tap_dialog(page, 'Masquer ce repas')
        R.check(page.evaluate(names)[3] == 'Dîner (masqué)' and page.locator('[data-action="diet-meal-show"]').count() == 1, f'{t} dîner masqué, « Réafficher » en pied')
        page.evaluate("dropScreenToast()")
        page.locator('[data-action="diet-meal-show"]').scroll_into_view_if_needed()
        shot(page, LOT, f'g2-masque-{t}')
        page.evaluate("switchTab('train', { reset: true }); navigate('nutrition')")
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check(page.locator('.diet-meal[data-meal="m4"]').count() == 0, f'{t} journal : dîner masqué absent')
        open_editor(page)
        page.locator('[data-action="diet-meal-show"]').click()
        settle(page)
        R.check(page.evaluate(names) == ['Petit-déjeuner', 'Déjeuner', 'Collation', 'Dîner'], f'{t} réaffiché à sa place')
        # Nom en double refusé (casse et accents ignorés)
        page.click('[data-action="diet-add-meal"]')
        page.fill('.ios-dialog__input', 'DINER')
        tap_dialog(page, 'Ajouter')
        R.check('Un repas porte déjà ce nom' in toast(page) and len(page.evaluate(names)) == 4, f'{t} « DINER » refusé ({toast(page)!r})')
        page.evaluate("dropScreenToast()")
        # Repas ajouté : supprimable, avec confirmation et Annuler
        page.click('[data-action="diet-add-meal"]')
        page.fill('.ios-dialog__input', 'Goûter')
        tap_dialog(page, 'Ajouter')
        gid = page.evaluate("data.dietPlans.d_masse01.meals.at(-1).id")
        page.locator(f'[data-action="diet-meal-menu"][data-meal="{gid}"]').click()
        tap_dialog(page, 'Supprimer le repas')
        tap_dialog(page, 'Supprimer')
        R.check(len(page.evaluate(names)) == 4 and 'Goûter supprimé' in toast(page), f'{t} repas ajouté supprimé, Annuler proposé')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate(names)[-1] == 'Goûter', f'{t} Annuler : Goûter remis')
        # Journée : déplacer un ajout du jour, puis un aliment prévu (pour ce jour seulement)
        page.evaluate("switchTab('train', { reset: true }); navigate('nutrition'); dietOpenMeals.add('m2'); render()")
        page.wait_for_selector('.nutrition-view [data-action="diet-extra"][data-extra="x1"]')
        page.locator('[data-action="diet-extra"][data-extra="x1"]').evaluate("e => e.scrollIntoView({ block: 'center' })")
        page.locator('[data-action="diet-extra"][data-extra="x1"]').click()
        tap_dialog(page, 'Déplacer vers…')
        tap_dialog(page, 'Dîner')
        day = "(m => (dietDay(data, 'd_masse01', dietDayKey()).extras[m] || []).map(i => i.name))"
        R.check(page.evaluate(day + "('m2')") == [] and len(page.evaluate(day + "('m4')")) == 1 and 'Déplacé vers Dîner' in toast(page), f'{t} ajout du jour déplacé')
        page.evaluate("dropScreenToast(); dietOpenMeals.add('m2'); render()")
        page.locator('[data-action="diet-swap"][data-item="i3"]').evaluate("e => e.scrollIntoView({ block: 'center' })")
        page.locator('[data-action="diet-swap"][data-item="i3"]').click()
        page.wait_for_selector(f'{LIVE_SHEET} [data-swap="move"]')
        page.click(f'{LIVE_SHEET} [data-swap="move"]')
        tap_dialog(page, 'Collation')
        R.check("i3" in page.evaluate("dietDay(data, 'd_masse01', dietDayKey()).removed") and len(page.evaluate(day + "('m3')")) == 1
                and page.evaluate("data.dietPlans.d_masse01.meals[1].items.some(i => i.id === 'i3')"), f'{t} aliment prévu déplacé pour la journée, plan inchangé')
        page.locator('.toast__action').click()
        settle(page)
        R.check("i3" not in page.evaluate("dietDay(data, 'd_masse01', dietDayKey()).removed") and page.evaluate(day + "('m3')") == [], f'{t} Annuler : remis')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_objectif_sans_aliment(bench, eng, dev, theme):
    """Demande de Maxence du 17/11 : plan avec objectifs mais sans aucun aliment prévu (ses repas changent chaque jour).
    La carte Nutrition reste sur l'accueil : « 0 sur 2 800 kcal », l'anneau et l'invite « Rien de noté… · Ajouter »."""
    t = tag(dev, theme) + '-objectif-seul'
    d = ppl_v2_today(now_ms=NOW)
    d['dietPlans'] = {'d_var01': {'name': 'Repas variables', 'targets': {'kcal': 2800, 'p': 150},
                                  'meals': [{'id': 'm1', 'name': 'Petit-déjeuner', 'items': []}, {'id': 'm2', 'name': 'Déjeuner', 'items': []},
                                            {'id': 'm3', 'name': 'Dîner', 'items': []}]}}
    d['dietActive'] = 'd_var01'
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d, ensure_ascii=False))
        card = page.locator('.diet-home')
        R.check(card.count() == 1, f'{t} accueil : carte Nutrition affichée')
        txt = nb(page.inner_text('.diet-home')) if card.count() else ''
        R.check('0 sur 2 800 kcal' in txt and page.locator('.diet-home__ring svg').count() == 1, f'{t} carte : « 0 sur 2 800 kcal » et l\'anneau ({txt!r})')
        R.check(page.locator('.diet-home__empty').count() == 1 and 'Ajouter' in txt and page.locator('.diet-home__mkcal').count() == 0,
                f'{t} carte : l\'invite, aucun repas à « 0 kcal »')
        lbl = page.get_attribute('.diet-home__open', 'aria-label') or ''
        R.check(nb(lbl).startswith('Nutrition, Repas variables : 0 kilocalories sur 2 800') and lbl.endswith('Ajouter'), f'{t} VoiceOver : {lbl!r}')
        R.check(small_targets(page, '.diet-home button') == [] and no_hscroll(page), f'{t} carte : 44 pt, pas de défilement de côté')
        card.scroll_into_view_if_needed()
        shot(page, LOT, f'objectif-seul-accueil-{t}')
        page.click('.diet-home__open')
        page.wait_for_selector('.nutrition-view .diet-sum')
        R.check('sur 2 800 kcal' in nb(page.inner_text('.diet-sum')), f'{t} Nutrition : objectif repris')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


run_main(R, [t_journee, t_creer_plan, t_coach_eleve, t_unites, t_jour_et_retirer, t_vague4, t_repas_vides, t_repas_hier, t_objectifs, t_repas_types, t_balayage, t_changer_jour, t_repas_gestion, t_objectif_sans_aliment],
         once=[t_sans_base, t_ancienne_coche, t_invitation, t_plan_neuf_puis_coach, t_clavier, t_minuit, t_vague4_six_repas, t_vague4_plein])
