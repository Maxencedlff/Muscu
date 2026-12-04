"""Appli web du coach : planning de l'élève modifiable (coach-web/js/desk/phases.js, audit « coach pressé » du 04/12/2026,
n° 15 ; docs/COACH_WEB.md). Chromium et WebKit, 1440 px (souris) et 820 px (tactile), en sombre et en clair, horloge
figée (mardi 24 novembre 2026, 15 h, Europe/Paris : tests/coach_web_fixtures.py).

Chaque combinaison : section « Planning » de l'onglet Semaines (phases en cours, à venir, terminées), ajouter une phase
pour Hugo (aucune phase : début proposé aujourd'hui, fin calculée), coach_plan_save appelé avec les bons arguments,
ligne de l'en-tête et du tableau de bord mises à jour, chevauchement refusé avant l'envoi, modifier la durée, supprimer
(confirmation), cibles de 44 px, pas de défilement en largeur, fond noir pur en sombre, aucune erreur, CSP. Puis : serveur
sans la planification (rien d'affiché).

    flock -w 3600 /tmp/ppl-e2e.lock python3 tests/test_coach_web_phases.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_phases.py

Faux serveur : tests/fake_account.py (coach_plans, coach_plan_save, coach_plan_delete). Un navigateur à la fois, sans
fenêtre. Captures : ~/.local/share/mdlf/coach-b/shots/ (PPL_SHOTS pour un autre dossier).
"""
import json
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401  (textes lus ramenés aux espaces simples : typo_norm)
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SIZES = [(1440, 900, False), (820, 1180, True)]
SHOTS = os.environ.get('PPL_SHOTS', os.path.expanduser('~/.local/share/mdlf/coach-b/shots'))
FAILS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-echecs')


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def common(page, tag, theme, where):
    over = page.evaluate('document.scrollingElement.scrollWidth - innerWidth')
    check(over <= 0, f'{tag} {where} : la page défile en largeur ({over} px)')
    small = page.evaluate("""() => [...document.querySelectorAll('button, a[href], input, select, textarea, [role=tab], [role=radio]')]
      .filter(e => e.offsetParent !== null && !e.closest('dialog:not([open])') && (!document.querySelector('dialog[open]') || e.closest('dialog[open]')))
      .map(e => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.id || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; })
      .filter(x => x.h < 44 || x.w < 44)""")
    check(not small, f'{tag} {where} : cibles de moins de 44 px {small[:5]}')
    bg = page.evaluate('getComputedStyle(document.body).backgroundColor')
    check(bg == ('rgb(0, 0, 0)' if theme == 'dark' else 'rgb(242, 242, 247)'), f'{tag} {where} : fond {bg}')
    check(not page.evaluate('window.__csp || []'), f'{tag} {where} : CSP {page.evaluate("window.__csp")}')
    check(not page.errors, f'{tag} {where} : erreurs {page.errors}')


def tap(page, sel, touch):
    loc = page.locator(sel).first if isinstance(sel, str) else sel
    loc.scroll_into_view_if_needed()
    loc.tap() if touch else loc.click()


def sid(page, name):
    return page.evaluate("n => Object.entries(__sb.profiles).find(([, p]) => p.username === n)[0]", name)


def calls(page, fn):
    return page.evaluate('f => __sb.calls.filter(c => c[1] === f).map(c => JSON.parse(c[2] || "null"))', fn)


def open_student(page, name):
    page.evaluate(f"location.hash = '#/eleve/' + {json.dumps(sid(page, name))}")
    page.wait_for_selector('#panel-weeks table.wk')
    page.wait_for_timeout(150)


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, f'suivi-{name}.png'), full_page=False, caret='initial', animations='allow')


def case(browser, url, engine, w, h, touch, theme):
    tag = f'{engine} {w}px {theme}'
    ctx, page = open_desk(browser, url, width=w, height=h, theme=theme, touch=touch)
    try:
        # Yanis : décharge en cours, force dans 6 jours ; les deux phases listées, la plus proche d'abord
        open_student(page, 'yanis')
        rows = page.locator('#h-plan + ul .ph-row')
        check(rows.count() == 2, f'{tag} yanis : {rows.count()} phases')
        txt = rows.first.inner_text()
        check('Décharge' in txt and 'Semaine 1 sur 1' in txt, f'{tag} yanis : phase en cours {txt!r}')
        check('Force' in rows.nth(1).inner_text() and 'Dans 6 jours' in rows.nth(1).inner_text(), f'{tag} yanis : prochaine {rows.nth(1).inner_text()!r}')
        page.locator('#h-plan').scroll_into_view_if_needed()
        common(page, tag, theme, 'fiche yanis')
        if w == 1440 and engine == 'chromium':   # capture de WebKit : feuille de style posée par Playwright, refusée par la CSP
            shot(page, f'site-planning-{engine}-{theme}')

        # Hugo : aucune phase ; ajouter une sèche de 6 semaines
        open_student(page, 'hugo')
        hugo = sid(page, 'hugo')
        check(page.locator('#h-plan + ul .ph-row').count() == 0, f'{tag} hugo : aucune phase')
        tap(page, '[data-ph="add"]', touch)
        page.wait_for_selector('dialog.ph-dlg[open]')
        check(page.input_value('#ph-start') == '2026-11-24', f'{tag} début proposé : aujourd\'hui ({page.input_value("#ph-start")})')
        page.select_option('#ph-goal', 'cut')
        check(page.get_attribute('#ph-name', 'placeholder') == 'Sèche', f'{tag} nom proposé = objectif')
        page.fill('#ph-weeks', '6')
        end = page.inner_text('#ph-end')
        check('Fin le' in end and '4 janv' in end, f'{tag} fin calculée {end!r}')
        page.fill('#ph-prog', 'Sèche 4 jours')
        page.fill('#ph-note', 'Surveiller le genou')
        common(page, tag, theme, 'dialogue nouvelle phase')
        if w == 1440 and engine == 'chromium':   # capture de WebKit : feuille de style posée par Playwright, refusée par la CSP
            shot(page, f'site-phase-dialogue-{engine}-{theme}')
        tap(page, 'dialog.ph-dlg button[type="submit"]', touch)
        page.wait_for_selector('dialog.ph-dlg', state='detached')
        sent = calls(page, 'coach_plan_save')
        check(len(sent) == 1 and sent[0]['student'] == hugo and sent[0]['goal'] == 'cut' and sent[0]['weeks'] == 6
              and sent[0]['start_date'] == '2026-11-24' and sent[0]['programme'] == 'Sèche 4 jours' and sent[0]['note'] == 'Surveiller le genou',
              f'{tag} coach_plan_save {sent}')
        page.wait_for_selector('#h-plan + ul .ph-row')
        check('Sèche' in page.locator('#h-plan + ul .ph-row').first.inner_text(), f'{tag} phase ajoutée listée')
        check('Sèche · sem. 1 sur 6' in page.inner_text('.st-head .sub'), f'{tag} en-tête : {page.inner_text(".st-head .sub")!r}')
        check(page.evaluate("document.getElementById('toast').textContent") == 'Phase ajoutée', f'{tag} annonce')

        # Chevauchement : une deuxième phase au même début est refusée avant tout appel
        tap(page, '[data-ph="add"]', touch)
        page.wait_for_selector('dialog.ph-dlg[open]')
        check(page.input_value('#ph-start') == '2027-01-05', f'{tag} 2e phase : début au lendemain de la sèche ({page.input_value("#ph-start")})')
        page.fill('#ph-start', '2026-12-01')
        tap(page, 'dialog.ph-dlg button[type="submit"]', touch)
        err = page.inner_text('#ph-err')
        check('Chevauche' in err and 'Sèche' in err, f'{tag} chevauchement {err!r}')
        check(len(calls(page, 'coach_plan_save')) == 1, f'{tag} chevauchement : rien envoyé')
        tap(page, 'dialog.ph-dlg [data-cf="no"]', touch)
        page.wait_for_selector('dialog.ph-dlg', state='detached')

        # Modifier : 8 semaines au lieu de 6
        tap(page, '#h-plan + ul .ph-row', touch)
        page.wait_for_selector('dialog.ph-dlg[open]')
        check(page.input_value('#ph-note') == 'Surveiller le genou' and page.input_value('#ph-weeks') == '6', f'{tag} phase relue dans le dialogue')
        page.fill('#ph-weeks', '8')
        tap(page, 'dialog.ph-dlg button[type="submit"]', touch)
        page.wait_for_selector('dialog.ph-dlg', state='detached')
        last = calls(page, 'coach_plan_save')[-1]
        check(last['weeks'] == 8 and last['phase_id'], f'{tag} modification {last}')
        # wait_for_function passe par eval, refusé par la CSP du site construit (CI) : attentes par sélecteur
        page.locator('.st-head .sub', has_text='sur 8').wait_for()

        # Supprimer : confirmation, puis plus aucune phase
        tap(page, '#h-plan + ul .ph-row', touch)
        page.wait_for_selector('dialog.ph-dlg[open]')
        tap(page, 'dialog.ph-dlg [data-cf="del"]', touch)
        page.wait_for_selector('dialog.confirm:not(.ph-dlg)[open]')
        tap(page, 'dialog.confirm [data-cf="yes"]', touch)
        page.wait_for_selector('#h-plan + ul .ph-row', state='detached')
        check(len(calls(page, 'coach_plan_delete')) == 1, f'{tag} coach_plan_delete')
        # Tableau de bord recalculé : Hugo n'a plus de phase
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector('.lst a.row')
        hrow = page.locator('.lst a.row', has_text='hugo').first.inner_text()
        check('Sèche' not in hrow, f'{tag} tableau de bord : {hrow!r}')
        common(page, tag, theme, 'fin')
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, f'phases-{engine}-{w}-{theme}.png'))
        raise
    finally:
        ctx.close()


def no_planning(browser, url, engine):
    """Serveur sans la planification : la section n'apparaît pas."""
    ctx, page = open_desk(browser, url, width=1440, theme='light', pre="window.__sb.fail = Object.assign(window.__sb.fail || {}, { plan: 'missing' });")
    try:
        open_student(page, 'yanis')
        check(page.locator('#h-plan').count() == 0, f'{engine} serveur sans planification : section absente')
        check(not page.errors, f'{engine} serveur sans planification : erreurs {page.errors}')
    finally:
        ctx.close()


def main():
    failed = 0
    with static_server() as url, sync_playwright() as pw:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for (w, h, touch) in SIZES:
                    for theme in ('dark', 'light'):
                        try:
                            case(browser, url, engine, w, h, touch, theme)
                            print(f'OK  {engine} {w}px {theme}')
                        except Exception:
                            failed += 1
                            traceback.print_exc()
                try:
                    no_planning(browser, url, engine)
                    print(f'OK  {engine} serveur sans planification')
                except Exception:
                    failed += 1
                    traceback.print_exc()
            finally:
                browser.close()
    print('ÉCHEC' if failed else 'Tout est bon', f'({failed} échec(s))' if failed else '')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
