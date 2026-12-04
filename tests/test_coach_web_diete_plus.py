"""Appli web du coach, plans diète : ajouts de l'audit coach du 04/12/2026 (docs/COACH_WEB.md, « Plans diète »).

Chromium et WebKit (2 navigateurs au plus, l'un après l'autre), 1440 px, sombre puis clair, horloge figée (open_desk) :
plan neuf quitté sans confirmation, « banane » → la banane (Entrée), « 60 avoine » + Entrée ajouté en 2 gestes,
aliments « au choix » à kcal égales, heure du repas, compléments, objectifs en g/kg, « Coller une liste » (titres de
repas, ligne introuvable ignorée), plan enregistré et envoyé au format de l'app avec ces champs.
Captures : $PPL_SCRATCH/shots/coach-web-diete-plus/ (et ~/.local/share/mdlf/coach-b/shots/ si PPL_SHOTS est posé).
`PPL_ENGINES=chromium` pour un seul moteur.
"""
import os
import re
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401  (textes lus ramenés aux espaces simples : typo_norm)
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from test_coach_web import check  # noqa: E402
from test_coach_web_v4 import wait_js, go, common  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SCRATCH = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-diete-plus')
SHOTS = os.environ.get('PPL_SHOTS') or SCRATCH


def shot(page, name, full=True):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=full)


def run_case(browser, url, engine, theme):
    tag = f'{engine} {theme}'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True, diete=True)
    try:
        # ── Plan neuf jamais touché : on le quitte sans « Quitter sans enregistrer ? » ──
        go(page, '#/plans-diete', '.dt-pl')
        page.click('[data-dt="new"]')
        page.wait_for_selector('#dt-name')
        page.evaluate("location.hash = '#/'")
        page.wait_for_timeout(400)
        check(page.locator('dialog[open]').count() == 0 and page.evaluate('location.hash') == '#/', f'{tag} : plan neuf quitté sans confirmation')

        go(page, '#/plans-diete', '.dt-pl')
        page.click('.dt-pl-a:has-text("Sèche")')
        page.wait_for_selector('.dt-it')
        wait_js(page, "dt.foods === 'ready'")
        pid = page.evaluate('dt.id')

        # ── « banane » : la banane, et Entrée la prend ──
        page.click('[data-dt="add"] >> nth=0')
        page.fill('#dtp-q', 'banane')
        page.wait_for_selector('#dtp-o-0')
        check(page.locator('#dtp-o-0 b').inner_text().startswith('Banane, chair'), f'{tag} : banane en tête {page.locator("#dtp-o-0 b").inner_text()!r}')
        page.keyboard.press('Enter')
        page.wait_for_selector('#dtp-qty')
        page.keyboard.press('Enter')
        wait_js(page, "!document.querySelector('dialog[open]')")
        check(page.evaluate("dt.draft.meals[0].items.some(i => i.food === 13005)"), f'{tag} : banane ajoutée (2 × Entrée)')

        # ── « 60 avoine » puis Entrée : ajouté tout de suite, la recherche reste ouverte ──
        page.click('[data-dt="add"] >> nth=0')
        page.fill('#dtp-q', '60 avoine')
        page.wait_for_selector('#dtp-tip')
        check('60 g' in page.locator('#dtp-tip').inner_text(), f'{tag} : quantité dite avant Entrée')
        shot(page, f'site-recherche-quantite-{theme}', full=False) if engine == 'chromium' else None
        page.keyboard.press('Enter')
        wait_js(page, "dt.draft.meals[0].items.some(i => i.food === 32140 && i.g === 60)")
        check(page.locator('dialog[open] #dtp-q').input_value() == '', f'{tag} : recherche vidée, prête pour le suivant')
        page.keyboard.press('Escape')
        wait_js(page, "!document.querySelector('dialog[open]')")

        # ── Au choix : riz OU pâtes, quantité à kcal égales ──
        first = page.evaluate("dt.draft.meals[1].items[0].id")
        page.click(f'[data-dt="alts"][data-item="{first}"]')
        page.wait_for_selector('#dtp-q')
        page.fill('#dtp-q', 'pâtes')
        page.wait_for_selector('#dtp-o-0')
        page.keyboard.press('Enter')
        wait_js(page, f"(dt.draft.meals[1].items[0].alts || []).length === 1")
        page.keyboard.press('Escape')
        wait_js(page, "!document.querySelector('dialog[open]')")
        alt_kcal = page.evaluate("[dietItemMacros(dt.draft.meals[1].items[0]).kcal, dietItemMacros(dt.draft.meals[1].items[0].alts[0]).kcal]")
        check(abs(alt_kcal[0] - alt_kcal[1]) <= 12, f'{tag} : mêmes calories {alt_kcal}')
        check('Au choix' in page.locator('.dt-meal >> nth=1').locator('.dt-alts').inner_text(), f'{tag} : choix affiché sous l\'aliment')

        # ── Heure du repas ──
        m0 = page.evaluate('dt.draft.meals[0].id')
        page.click(f'[data-dt="opts"][data-meal="{m0}"]')
        page.fill(f'[data-dt-f="mealtime"][data-meal="{m0}"]', '07:30')
        page.locator(f'[data-dt-f="mealtime"][data-meal="{m0}"]').dispatch_event('change')
        wait_js(page, "dt.draft.meals[0].time === '07:30'")
        page.click(f'[data-dt="opts"][data-meal="{m0}"]')
        check(re.sub(r'\s', ' ', page.locator('.dt-mt >> nth=0').inner_text()).startswith('7 h 30'), f'{tag} : heure devant le nom')

        # ── Compléments ──
        page.fill('#dt-newsupp', 'Créatine')
        page.press('#dt-newsupp', 'Enter')
        wait_js(page, "(dt.draft.supps || []).length === 1")
        dose = page.locator('[data-dt-f="supp"][data-k="dose"]').first
        dose.fill('5 g')
        dose.press('Enter')
        wait_js(page, "dt.draft.supps[0].dose === '5 g'")

        # ── Objectifs en g/kg ──
        page.click('[data-dt="pkg"]')
        page.fill('#dt-pk-kg', '80')
        page.fill('#dt-pk-p', '2')
        page.fill('#dt-pk-c', '4')
        page.fill('#dt-pk-f', '1')
        page.press('#dt-pk-f', 'Enter')
        wait_js(page, "dt.draft.targets && dt.draft.targets.p === 160 && dt.draft.targets.c === 320 && dt.draft.targets.f === 80 && dt.draft.targets.kcal === 2640")
        wait_js(page, "!document.querySelector('.dt-pkg') && document.querySelector('.dt-side').innerText.replace(/\\s/g, '').includes('2640')")
        common(page, f'{tag} éditeur', theme)
        if engine == 'chromium':
            shot(page, f'site-editeur-{theme}')

        # ── Coller une liste (titres de repas, ligne introuvable) ──
        page.click('[data-dt="paste"] >> nth=0')
        page.wait_for_selector('#dtl-text')
        page.fill('#dtl-text', "Collation :\n150 g fromage blanc\n2 oeufs\nzzzqqq 40 g")
        wait_js(page, "document.querySelectorAll('dialog[open] .dt-pr').length === 3")
        check('Introuvable' in page.locator('dialog[open] .dt-pr.bad').inner_text(), f'{tag} : ligne introuvable dite')
        check('Ajouter 2 aliments' in page.locator('dialog[open] [data-pc="yes"]').inner_text(), f'{tag} : 2 aliments à ajouter')
        if engine == 'chromium':
            shot(page, f'site-coller-liste-{theme}', full=False)
        page.click('dialog[open] [data-pc="yes"]')
        wait_js(page, "!document.querySelector('dialog[open]')")
        coll = page.evaluate("dt.draft.meals.find(m => m.name === 'Collation').items.map(i => [i.food, i.g, i.por ? i.por.n : null])")
        check(coll[-2][0] == 19646 and coll[-2][1] == 150 and coll[-1][0] == 22010 and coll[-1][2] == 2, f'{tag} : collation {coll}')

        # ── Enregistré sur le compte, envoyé au format de l'app avec ces champs ──
        page.click('[data-dt="save"]')
        wait_js(page, f"(window.__sb.docWrites || []).length === 1")
        saved = page.evaluate(f"window.__sb.docs[window.__coachId].dietPlans[{pid!r}]")
        check(saved['meals'][0]['time'] == '07:30' and saved['supps'][0]['name'] == 'Créatine' and saved['meals'][1]['items'][0]['alts'], f'{tag} : enregistré')
        payload = page.evaluate(f"deskDtPayload({pid!r}, dt.draft).data.diet")
        check(payload['meals'][0]['time'] == '07:30' and payload['supps'][0]['dose'] == '5 g' and len(payload['meals'][1]['items'][0]['alts']) == 1, f'{tag} : envoyé avec heure, compléments et choix')
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
    except Exception:
        os.makedirs(SCRATCH, exist_ok=True)
        page.screenshot(path=os.path.join(SCRATCH, f'echec-{engine}-{theme}.png'), full_page=True)
        raise
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    run_case(browser, url, engine, theme)
                    print(f'ok  {engine} {theme}')
            except Exception:
                traceback.print_exc()
                sys.exit(1)
            finally:
                browser.close()
    print('Plans diète, ajouts du 04/12 : OK')


if __name__ == '__main__':
    main()
