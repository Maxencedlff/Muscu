"""Saisies perdues sous le piège « tue » (scripts bugs du 08/12/2026), vérifiées dans le vrai navigateur :
- nom d'un nouvel exercice (Programme › Exercice) : brouillon gardé à chaque frappe, rendu à la réouverture du même écran
  (js/features/programme-editor.js, exDraftKeep) ; « Annuler » le jette ;
- nom d'un nouveau programme (alerte « Nouveau programme ») : rendu dans l'alerte rouverte (js/core/dialogs.js, askText
  avec draft), jeté par « Annuler » ;
- mensurations tapées : rendues dans la feuille rouverte (js/ui/sheet.js, option draft, dans la même unité seulement).
« App tuée » : copie du stockage à cet instant dans un nouvel onglet, sans pagehide ni minuterie (comme iOS qui tue l'app).
Coach (code, commentaire, phase du planning) : joués par le piège tue sur le faux serveur (tools/scripts-bugs).

Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_brouillons_1208.py (ou run_all.py brouillons_1208).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'brouillons_1208'
R = Results(LOT)


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def snap(page):
    return page.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))")


def reopen_killed(bench, eng, dev, theme, store):
    """Nouvel onglet avec le stockage tel qu'il était à l'instant du « kill » (aucun pagehide n'a pu écrire)."""
    cm = bench.page(eng, dev, theme)
    page = cm.__enter__()
    page.goto(BASE_URL + 'manifest.json')
    page.evaluate("s => { localStorage.clear(); for (const [k, v] of Object.entries(JSON.parse(s))) localStorage.setItem(k, v); }", store)
    page.goto(BASE_URL)
    page.wait_for_selector('#app > *')
    settle(page)
    return cm, page


def open_new_ex(page):
    page.evaluate("openExEditNew('push')")
    page.wait_for_selector('#exName')
    settle(page)


def t_nom_exercice(bench, eng, dev, theme):
    """Nom d'un nouvel exercice tapé, app tuée : rendu à la réouverture de « Nouvel exercice », jeté par Annuler."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        open_new_ex(page)
        page.locator('#exName').press_sequentially('Dead lift')
        page.click('[data-action="ex-sets"][data-d="1"]')
        settle(page)
        store = snap(page)
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    cm, page = reopen_killed(bench, eng, dev, theme, store)
    try:
        open_new_ex(page)
        v = page.input_value('#exName')
        R.check(v == 'Dead lift', f'{t} : nom du nouvel exercice rendu ({v!r})')
        R.check(page.inner_text('#exSetsVal').strip() == '4', f'{t} : séries réglées rendues ({page.inner_text("#exSetsVal")!r})')
        page.click('[data-action="cancel-ex"]')
        tap_dialog(page, 'Abandonner'); settle(page)
        R.check(page.evaluate("localStorage.getItem('ppl_ex_draft')") is None, f'{t} : « Annuler » jette le brouillon')
        open_new_ex(page)
        R.check(page.input_value('#exName') == '', f'{t} : après Annuler, champ vide')
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    finally:
        cm.__exit__(None, None, None)


def t_nom_programme(bench, eng, dev, theme):
    """Nom d'un nouveau programme tapé dans l'alerte, app tuée : rendu dans l'alerte rouverte, jeté par Annuler."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        page.evaluate("void newProgrammeFlow()")
        page.wait_for_selector('.ios-dialog__input')
        page.locator('.ios-dialog__input').press_sequentially('Force 5×5')
        store = snap(page)
    cm, page = reopen_killed(bench, eng, dev, theme, store)
    try:
        page.evaluate("void newProgrammeFlow()")
        page.wait_for_selector('.ios-dialog__input')
        v = page.input_value('.ios-dialog__input')
        R.check(v == 'Force 5×5', f'{t} : nom du programme rendu ({v!r})')
        tap_dialog(page, 'Annuler'); settle(page)
        R.check(page.evaluate("localStorage.getItem('ppl_draft_new_prog')") is None, f'{t} : « Annuler » jette le brouillon')
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    finally:
        cm.__exit__(None, None, None)


def t_mensurations(bench, eng, dev, theme):
    """Mensurations tapées, app tuée : rendues dans la feuille rouverte ; OK les efface."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        page.evaluate("void addMeasuresSheet()")
        page.wait_for_selector('#bmIn-chest')
        page.locator('#bmIn-chest').fill('96,2')
        page.locator('#bmIn-hips').fill('95')
        store = snap(page)
    cm, page = reopen_killed(bench, eng, dev, theme, store)
    try:
        page.evaluate("void addMeasuresSheet()")
        page.wait_for_selector('#bmIn-chest')
        got = [page.input_value('#bmIn-chest'), page.input_value('#bmIn-hips')]
        R.check(got == ['96,2', '95'], f'{t} : mensurations rendues ({got})')
        page.click('.sheet__btn--confirm'); settle(page)
        R.check(page.evaluate("localStorage.getItem('ppl_draft_measures')") is None, f'{t} : OK : brouillon effacé')
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    finally:
        cm.__exit__(None, None, None)


if __name__ == '__main__':
    run_main(R, [t_nom_exercice, t_nom_programme, t_mensurations])
