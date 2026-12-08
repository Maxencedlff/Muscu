"""Pertes de données de l'élève trouvées par la campagne du 07/12/2026, vérifiées dans le vrai navigateur :
- notes du bilan de fin tapées puis l'app mise en arrière-plan aussitôt (avant les 300 ms de l'enregistrement) : gardées
  (js/features/summary.js, flushSummaryNotes, appelé par js/app/init.js à visibilitychange et pagehide) ;
- note d'exercice et note de série en cours de frappe dans l'alerte, app tuée : brouillon gardé à chaque lettre, montré
  au retour (« Note pas enregistrée : … » à sa place, scripts bugs du 07/12), rendu quand la même note est rouverte
  (js/features/session-notes.js, noteDraftRead), effacé dès qu'un choix est fait.
« App tuée » : copie du stockage à cet instant dans un nouvel onglet, sans pagehide ni minuterie (comme iOS qui tue l'app).

Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_pertes_0712.py (ou run_all.py pertes_0712).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'pertes_0712'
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


def hide_app(page):
    """L'app passe en arrière-plan : visibilitychange (hidden) puis pagehide, sans laisser tourner les minuteries."""
    page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); }""")


def start(page, cat='push'):
    page.click(f'[data-action="start-session"][data-cat="{cat}"]')
    page.wait_for_selector('.view.session')
    settle(page)


def t_notes_bilan(bench, eng, dev, theme):
    """Notes du bilan tapées, app aussitôt en arrière-plan : la séance de l'historique les a déjà dans le stockage."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start(page)
        page.click('[data-action="validate-set"][data-ei="0"][data-si="0"]'); settle(page)
        page.click('[data-action="finish-session"] >> nth=0'); settle(page)
        tap_dialog(page, 'Enregistrer la séance'); settle(page)
        page.wait_for_selector('#summaryNotes')
        # Minuteries arrêtées dès la frappe : seul le gestionnaire de mise en arrière-plan peut enregistrer
        page.evaluate("() => { window.__st = window.setTimeout; window.setTimeout = () => 987654; }")
        page.locator('#summaryNotes').fill('Bonne énergie, épaule OK')
        hide_app(page)
        store = snap(page)
        page.evaluate("() => { window.setTimeout = window.__st; }")
    notes = [h.get('notes') for h in json.loads(json.loads(store)['ppl_v2'])['history'] if h.get('notes')]
    R.check('Bonne énergie, épaule OK' in notes, f'{t} : notes du bilan gardées à la mise en arrière-plan ({notes[-1:]})')


def t_note_alerte(bench, eng, dev, theme):
    """Note d'exercice puis note de série en cours de frappe, app tuée : rendues dans le champ à la réouverture."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start(page)
        btn = page.locator('[data-action="ex-note"][data-ei="0"]').first
        btn.scroll_into_view_if_needed(); btn.click()
        page.wait_for_selector('.ios-dialog__input')
        page.locator('.ios-dialog__input').press_sequentially('Coudes serrés, 2 s en bas')
        store = snap(page)
    cm, page = reopen_killed(bench, eng, dev, theme, store)
    try:
        R.check(page.locator('.view.session').count() == 1, f'{t} : séance rouverte après le kill')
        # Scripts bugs du 07/12 : la note interrompue se voit au retour, sans avoir à rouvrir l'alerte pour la retrouver
        line = page.locator('.ex-card[data-ei="0"] .ex-note--draft')
        txt = line.inner_text() if line.count() else ''
        R.check('Note pas enregistrée' in txt and 'Coudes serrés, 2 s en bas' in txt, f'{t} : note interrompue montrée sous le nom ({txt!r})')
        R.check('Reprendre la note' in (line.get_attribute('aria-label') or '') if line.count() else False, f'{t} : VoiceOver dit « Reprendre la note »')
        btn = line if line.count() else page.locator('[data-action="ex-note"][data-ei="0"]').first
        btn.scroll_into_view_if_needed(); btn.click()
        page.wait_for_selector('.ios-dialog__input')
        v = page.input_value('.ios-dialog__input')
        R.check(v == 'Coudes serrés, 2 s en bas', f'{t} : note d\'exercice en cours de frappe rendue ({v!r})')
        tap_dialog(page, 'Enregistrer'); settle(page)
        R.check(page.evaluate("activeSession.exercises[0].note") == 'Coudes serrés, 2 s en bas', f'{t} : note enregistrée')
        R.check(page.evaluate("localStorage.getItem('ppl_note_draft')") is None, f'{t} : brouillon effacé après le choix')
        R.check(page.locator('.ex-note--draft').count() == 0, f'{t} : plus de « Note pas enregistrée » après le choix')
        # Note de série : même chose ; une autre note (exercice suivant) ne reçoit jamais ce brouillon et ne l'efface pas
        page.locator('[data-action="set-note"][data-ei="0"][data-si="1"]').first.click()
        page.wait_for_selector('.ios-dialog__input')
        page.locator('.ios-dialog__input').press_sequentially('Dernière rep difficile')
        store = snap(page)
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    finally:
        cm.__exit__(None, None, None)
    cm, page = reopen_killed(bench, eng, dev, theme, store)
    try:
        page.locator('[data-action="ex-note"][data-ei="1"]').first.scroll_into_view_if_needed()
        page.locator('[data-action="ex-note"][data-ei="1"]').first.click()
        page.wait_for_selector('.ios-dialog__input')
        R.check(page.input_value('.ios-dialog__input') == '', f'{t} : autre note, champ vide')
        tap_dialog(page, 'Annuler'); settle(page)
        R.check('Dernière rep' in (page.evaluate("localStorage.getItem('ppl_note_draft')") or ''), f'{t} : « Annuler » sur une autre note : brouillon de la série gardé')
        prev = page.locator('.session-set[data-ei="0"][data-si="1"] .set-note-prev--draft')
        R.check(prev.count() == 1 and 'Dernière rep difficile' in prev.inner_text(), f'{t} : note de série interrompue montrée sous la ligne')
        lbl = page.locator('.set-note-btn[data-ei="0"][data-si="1"]').first.get_attribute('aria-label') or ''
        R.check('pas enregistrée : Dernière rep difficile' in lbl, f'{t} : VoiceOver dit la note de série pas enregistrée ({lbl})')
        page.locator('[data-action="set-note"][data-ei="0"][data-si="1"]').first.click()
        page.wait_for_selector('.ios-dialog__input')
        v = page.input_value('.ios-dialog__input')
        R.check(v == 'Dernière rep difficile', f'{t} : note de série en cours de frappe rendue ({v!r})')
        tap_dialog(page, 'Annuler'); settle(page)
        R.check(page.evaluate("localStorage.getItem('ppl_note_draft')") is None, f'{t} : « Annuler » sur cette note : brouillon jeté')
        R.check(page.locator('.set-note-prev--draft').count() == 0, f'{t} : plus rien sous la ligne après « Annuler »')
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    finally:
        cm.__exit__(None, None, None)


if __name__ == '__main__':
    run_main(R, [t_notes_bilan, t_note_alerte])
