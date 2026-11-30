"""Liste de courses (docs/NUTRITION_V1.md, « Liste de courses ») :
- entrée sous les repas de Nutrition, écran diet-shop : période (cette semaine, 7 jours, jours au choix), quantités
  additionnées et lisibles (10 œufs, 5 filets, 1 kg de riz cuit « pesé cuit »), rayons, repas masqué absent ;
- un toucher coche (gardé après relance), Ajouter un article, Retirer des articles… puis Annuler, Tout décocher,
  partage en texte (ce qui reste, sans calories) ;
- plan entraînement / repos : « Séances prévues » change les quantités.
iPhone SE, iPhone 13 et Pixel 7, clair et sombre ; texte agrandi sur iPhone SE. Captures : $PPL_SCRATCH/shots/lotcourses/.
Lancer : python3 test_courses.py (ou run_all.py courses).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'courses'
R = Results(LOT)
# Mercredi 2 décembre 2026, 12 h 30 à Paris : « Cette semaine » = mercredi → dimanche, 5 jours
NOW = local_ms(2026, 12, 2, 12, 30, tz=PARIS)
ENG = dict((d, e) for e, d in ALL_DEVICES)
DEVS = ['iPhone SE', 'iPhone 13', 'Pixel 7']


def ciq(iid, name, code, fam, g, k, p, c, f, **extra):
    return {'id': iid, 'name': name, 'food': code, 'fam': fam, 'g': g, 'per': {'k': k, 'p': p, 'c': c, 'f': f}, 'src': 'ciqual-2025', **extra}


def plan_perso():
    return {'name': 'Prise de masse', 'meals': [
        {'id': 'm1', 'name': 'Petit-déjeuner', 'base': 'b', 'items': [
            ciq('i1', 'Oeuf dur', 22010, 'v', 100, 134, 13.5, 0.5, 8.6, por={'n': 2, 'u': 'œuf', 'pl': 'œufs', 'g': 50}),
            ciq('i2', "Flocons d'avoine", 32140, 'f', 80, 369, 11.4, 57.7, 7.8),
            ciq('i3', 'Banane, chair sans peau, crue', 13005, 'r', 120, 88, 1.1, 19.7, 0),
            ciq('i4', 'Fromage blanc, nature, 0% MG', 19644, 'l', 200, 48, 7.2, 4.2, 0)]},
        {'id': 'm2', 'name': 'Déjeuner', 'base': 'l', 'items': [
            ciq('i5', 'Poulet, filet sans peau cru', 36017, 'v', 150, 110, 23.4, 0, 1.5),
            ciq('i6', 'Riz blanc, cuit, sans sel ajouté', 9104, 'f', 200, 155, 3.3, 33.2, 0.7),
            ciq('i7', "Huile d'olive vierge extra", 17270, 'g', 10, 899, 0.2, 0, 99.9),
            ciq('i8', 'Haricot vert, surgelé, cru', 20070, 'e', 150, 30, 1.9, 3.6, 0.2)]},
        {'id': 'm3', 'name': 'Collation', 'base': 's', 'items': [
            {'id': 'i9', 'name': 'Skyr nature', 'food': None, 'fam': 'l', 'g': 150, 'per': {'k': 63, 'p': 11, 'c': 4, 'f': 0.2}, 'src': 'perso'},
            ciq('i10', 'Pain blanc (par ex. : baguette, boule…)', 7001, 'f', 80, 287, 9.1, 58.3, 1.4)]},
        {'id': 'm4', 'name': 'Dîner', 'base': 'd', 'hidden': True, 'items': [ciq('i11', 'Saumon, cru, élevage', 26037, 'v', 150, 210, 20, 0, 14)]},
    ]}


def nb(v):
    return (v or '').replace(' ', ' ').replace(' ', ' ')


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_')


def open_app(page, theme, d):
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, json.dumps(d, ensure_ascii=False), extra={'ppl_welcome_seen': '1'})
    settle(page)


def base_data(plan):
    d = ppl_v2_today(now_ms=NOW)
    d['dietPlans'] = {'d_masse001': plan}
    d['dietActive'] = 'd_masse001'
    d['dietEmptyDays'] = False
    d['dietConsentAsked'] = True
    d['weeklyGoal'] = 4
    return d


def layout(page, t, name, scope='.shop-view .scr'):
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {name} : pas de défilement horizontal')
    small = page.evaluate("""s => [...document.querySelectorAll(s + ' button')].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", scope)
    R.check(not small, f'{t} {name} : cibles de 44 pt {small}')
    cut = page.evaluate("""s => [...document.querySelectorAll(s + ' *')].filter(e => e.offsetParent && e.children.length === 0
        && e.textContent.trim() && !e.matches('input, textarea, svg, use, .sr-text') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""", scope)
    R.check(not cut, f'{t} {name} : aucun texte coupé {cut}')
    R.check(not page.errors, f'{t} {name} : aucune erreur JS {page.errors[:2]}')


def row(page, key):
    return page.locator(f'.shop-row[data-key="{key}"]')


def qty(page, key):
    return nb(row(page, key).locator('.shop-row__qty').inner_text()) if row(page, key).locator('.shop-row__qty').count() else ''


def open_list(page):
    page.evaluate("switchTab('train', { reset: true }); navigate('nutrition')")
    page.wait_for_selector('[data-action="go-diet-shop"]')
    page.click('[data-action="go-diet-shop"]')
    page.wait_for_selector('.shop-view .shop-row')
    page.wait_for_function("() => !!foodDb")
    settle(page)


def t_liste(bench, eng, dev, theme):
    """Liste de la semaine : quantités, rayons, coches, ajout, retrait et Annuler, période, partage."""
    if dev not in DEVS:
        R.skip(f'{dev} : lot vérifié sur iPhone SE, iPhone 13 et Pixel 7')
        return
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, base_data(plan_perso()))
        page.evaluate("navigate('nutrition')")
        page.wait_for_selector('[data-action="go-diet-shop"]')
        R.check('Liste de courses' in page.inner_text('[data-action="go-diet-shop"]'), f'{t} entrée « Liste de courses » dans Nutrition')
        page.click('[data-action="go-diet-shop"]')
        page.wait_for_selector('.shop-view .shop-row')
        page.wait_for_function("() => !!foodDb")
        settle(page)
        txt = nb(page.inner_text('.shop-view'))
        R.check('Du mer. 2 déc. au dim. 6 déc. · 5 jours' in txt, f'{t} cette semaine : mercredi → dimanche, 5 jours')
        R.check('Prise de masse' in txt, f'{t} nom du plan')
        R.check(qty(page, 'c22010') == '10 œufs', f'{t} 2 œufs × 5 jours = 10 œufs ({qty(page, "c22010")})')
        R.check(qty(page, 'c36017') == '5 filets', f'{t} poulet : 5 filets ({qty(page, "c36017")})')
        R.check(qty(page, 'c9104') == '1 kg' and 'pesé cuit' in nb(row(page, 'c9104').inner_text()), f'{t} riz : 1 kg, pesé cuit')
        R.check(qty(page, 'nskyr nature') == '6 pots', f'{t} skyr perso : 750 g = 6 pots ({qty(page, "nskyr nature")})')
        R.check(qty(page, 'c7001') == '1 ½ baguette', f'{t} pain : 1 ½ baguette ({qty(page, "c7001")})')
        R.check('Saumon' not in txt, f'{t} repas masqué : pas dans la liste')
        aisles = [nb(x) for x in page.locator('.shop-aisle__name').all_inner_texts()]
        R.check(aisles == ['Fruits et légumes', 'Viandes et poissons', 'Crémerie', 'Épicerie', 'Surgelés', 'Autres'], f'{t} rayons dans l\'ordre {aisles}')
        R.check(page.locator('.shop-group').nth(4).locator('[data-key="c20070"]').count() == 1, f'{t} haricots verts surgelés : Surgelés')
        R.check('0 sur 10 dans le panier' in txt, f'{t} panier vide')
        R.check('kcal' not in txt, f'{t} aucune calorie sur la liste')
        shot(page, LOT, f'01-liste-{t}')
        layout(page, t, 'liste')
        # Un toucher coche ; gardé après relance
        row(page, 'c22010').click()
        settle(page)
        R.check(row(page, 'c22010').get_attribute('aria-pressed') == 'true' and row(page, 'c22010').locator('.shop-check--on').count() == 1, f'{t} œufs cochés d\'un toucher')
        R.check('1 sur 10 dans le panier' in nb(page.inner_text('.shop-progress')), f'{t} panier : 1 sur 10')
        page.reload()
        settle(page)
        page.evaluate("navigate('diet-shop')")
        page.wait_for_selector('.shop-view .shop-row')
        R.check(row(page, 'c22010').get_attribute('aria-pressed') == 'true', f'{t} coche gardée après relance')
        R.check(page.evaluate("data.shopList.checked.includes('c22010')"), f'{t} coche dans data.shopList')
        # Ajouter un article
        page.click('[data-action="shop-add"]')
        page.wait_for_selector('.ios-dialog input')
        page.fill('.ios-dialog input', 'Éponges')
        page.click('.ios-dialog__btn:has-text("Ajouter")')
        settle(page)
        R.check(page.locator('.shop-group').last.locator('.shop-row:has-text("Éponges")').count() == 1, f'{t} article ajouté, rangé dans Autres')
        # Retirer des articles… puis Annuler
        page.click('[data-action="shop-remove-pick"]')
        page.wait_for_selector('.shop-rpick')
        page.click('.shop-rpick [data-rpick="c17270"]')
        page.click('.shop-rpick [data-rpick="c32140"]')
        R.check(page.locator('.shop-rpick [aria-checked="true"]').count() == 2, f'{t} feuille : deux articles cochés')
        shot(page, LOT, f'02-retirer-{t}')
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(row(page, 'c17270').count() == 0 and row(page, 'c32140').count() == 0, f'{t} deux articles retirés')
        R.check('Remettre les 2 articles retirés' in nb(page.inner_text('.shop-view')), f'{t} « Remettre les 2 articles retirés »')
        R.check('2 articles retirés' in nb(page.locator('.toast').inner_text()), f'{t} toast avec Annuler')
        page.click('.toast button')
        settle(page)
        R.check(row(page, 'c17270').count() == 1 and row(page, 'c32140').count() == 1, f'{t} Annuler remet les deux')
        # Partage : ce qui reste, par rayon, sans calories
        page.evaluate("() => { navigator.share = async o => { window.__shared = o.text; }; }")
        page.click('[data-action="shop-share"]')
        page.wait_for_function("() => typeof window.__shared === 'string'")
        shared = nb(page.evaluate('window.__shared'))
        R.check(shared.startswith('Liste de courses (du mer. 2 déc. au dim. 6 déc.)') and 'Plan : Prise de masse' in shared, f'{t} partage : titre et plan')
        R.check('- Poulet, filet sans peau cru : 5 filets (750 g)' in shared and 'Œuf dur' not in shared and '- Éponges' in shared,
                f'{t} partage : reste à prendre (œufs déjà pris absents)')
        R.check('kcal' not in shared, f'{t} partage : aucune calorie')
        # Période : 7 jours, puis jours au choix
        page.click('[data-action="shop-period"][data-p="next7"]')
        settle(page)
        R.check('· 7 jours' in nb(page.inner_text('.shop-range')) and qty(page, 'c22010') == '14 œufs', f'{t} 7 jours : 14 œufs')
        R.check(row(page, 'c22010').get_attribute('aria-pressed') == 'true', f'{t} coche gardée au changement de période')
        page.click('[data-action="shop-period"][data-p="pick"]')
        page.wait_for_selector('.shop-dpick')
        page.click('.shop-dpick [data-spick="2026-12-05"]')
        page.click('.shop-dpick [data-spick="2026-12-12"]')
        shot(page, LOT, f'03-jours-{t}')
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(nb(page.inner_text('.shop-range')) == 'sam. 5 déc., sam. 12 déc. · 2 jours' and qty(page, 'c22010') == '4 œufs', f'{t} jours au choix : 2 samedis, 4 œufs ({nb(page.inner_text(".shop-range"))})')
        # Tout décocher, Annuler
        page.click('[data-action="shop-uncheck"]')
        settle(page)
        R.check(page.locator('.shop-check--on').count() == 0, f'{t} tout décoché')
        page.click('.toast button')
        settle(page)
        R.check(page.locator('.shop-check--on').count() == 1, f'{t} Annuler remet la coche')
        layout(page, t, 'liste après gestes')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_seances(bench, eng, dev, theme):
    """Plan entraînement / repos : « Séances prévues » (objectif de 4 par semaine → 3 sur 5 jours) change le riz."""
    if dev not in DEVS:
        R.skip(f'{dev} : lot vérifié sur iPhone SE, iPhone 13 et Pixel 7')
        return
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        p = plan_perso()
        rest = json.loads(json.dumps([m for m in p['meals'] if not m.get('hidden')]))
        for m in rest:
            m.pop('base', None)
            for it in m['items']:
                if it['id'] == 'i6':
                    it['g'] = 100
        p['days'] = {'mode': 'session', 'more': [{'meals': rest}]}
        open_app(page, theme, base_data(p))
        open_list(page)
        R.check(nb(page.inner_text('#shopTrainVal')) == '3 séances prévues sur 5 jours', f'{t} séances prévues : 4 par semaine → 3 sur 5 jours ({nb(page.inner_text("#shopTrainVal"))})')
        R.check(qty(page, 'c9104') == '800 g', f'{t} riz : 3 × 200 + 2 × 100 = 800 g ({qty(page, "c9104")})')
        page.click('[data-action="shop-train"][data-d="1"]')
        settle(page)
        R.check(nb(page.inner_text('#shopTrainVal')) == '4 séances prévues sur 5 jours' and qty(page, 'c9104') == '900 g', f'{t} une séance de plus : 900 g')
        shot(page, LOT, f'04-seances-{t}')
        layout(page, t, 'séances prévues')


def t_texte_agrandi(bench):
    """iPhone SE, texte agrandi : quantité sous le nom, rien de coupé ni de débordant."""
    for theme in THEMES:
        t = f'iPhone_SE-{theme}-xl'
        with bench.frozen_page(NOW, ENG['iPhone SE'], 'iPhone SE', theme) as page:
            open_app(page, theme, base_data(plan_perso()))
            page.evaluate("document.documentElement.classList.add('type-xl')")
            page.add_style_tag(content='html { font-size: 28px !important; }')
            open_list(page)
            shot(page, LOT, f'05-texte-agrandi-{t}')
            layout(page, t, 'texte agrandi')


if __name__ == "__main__":
    run_main(R, [t_liste, t_seances], once=[t_texte_agrandi])
