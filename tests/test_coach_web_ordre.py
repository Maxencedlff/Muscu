"""Appli web du coach : ordre des exercices et des séances de l'onglet Programme (docs/COACH_WEB.md, « Ordre des
exercices et des séances » ; demande de Maxence du 04/12/2026). Chromium et WebKit, sombre et clair :
- glisser-déposer à la poignée ⋮⋮ (souris), avec le trait qui montre où le bloc tombe, Échap qui annule ;
- poignée cliquée : Monter et Descendre ; clavier : Alt + flèches depuis la ligne, flèches sur la poignée ;
- superset déplacé en entier (jamais coupé) ;
- « Ordre des séances » (fenêtre, Monter / Descendre, glisser) ;
- envoi : l'ordre arrive tel quel dans coach_student_programmes, puis dans l'app de l'élève (programme ajouté, séances et
  exercices dans cet ordre) ;
- iPad (Chromium, doigt simulé par CDP, page embarquée par le faux hôte) : appui long court puis glisser ; un glisser
  rapide sur la poignée fait défiler la page sans rien déplacer.

    python3 tests/test_coach_web_ordre.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_ordre.py

Faux Supabase (tests/fake_account.py), aucune donnée réelle. Un navigateur à la fois, sans fenêtre. Captures des
échecs dans $PPL_SCRATCH/shots/coach-web-ordre-echecs/.
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402
from fixtures import track_idle, settle, seed, tap_dialog  # noqa: E402
from fake_account import FAKE_ACCOUNT  # noqa: E402
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from test_coach_web import check, no_hscroll, small_targets  # noqa: E402
from test_coach_web_v4 import wait_js, go  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
FAILS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-ordre-echecs')

# Haut A de Léa : Développé militaire et Élévations latérales en superset (après COACH_WEB_V4_SEED)
SUPERSET = """(() => { const p = window.__sb.co.progs.find(x => x.student === window.__lea && x.id === 'seche4');
  p.data.sessions[0].exercises[2].ss = 'a'; p.data.sessions[0].exercises[3].ss = 'a'; })()"""
NAMES = "[...document.querySelectorAll('.pg-list li[data-k] .pg-ex b')].map(b => b.textContent)"
SENT = "window.__sb.co.progs.find(p => p.student === window.__lea && p.id === 'seche4').data"


def snap(page, path):
    """Capture sans fausse alerte CSP : la CSP est vérifiée juste avant, puis l'alerte de la feuille de style que
    Playwright pose pour capturer sous WebKit est oubliée."""
    check(not page.evaluate('window.__csp || []'), f'CSP avant la capture : {page.evaluate("window.__csp")}')
    n = len(page.errors)
    page.screenshot(path=path)
    page.evaluate('window.__csp && (window.__csp.length = 0)')
    del page.errors[n:]


def names(page):
    return page.evaluate(NAMES)


def drag(page, grip_sel, target_sel, *, above=True, escape=False):
    """Glisse la poignée jusqu'au-dessus (ou au-dessous) de la cible, à la souris, en plusieurs pas."""
    g = page.locator(grip_sel).bounding_box()
    t = page.locator(target_sel).bounding_box()
    y = t['y'] + (8 if above else t['height'] - 8)
    page.mouse.move(g['x'] + 22, g['y'] + 22)
    page.mouse.down()
    page.mouse.move(g['x'] + 22, g['y'] + 30, steps=3)
    page.mouse.move(g['x'] + 22, y, steps=10)
    marked = page.evaluate("document.querySelectorAll('.drop-before, .drop-after').length")
    if escape:
        page.keyboard.press('Escape')
    page.mouse.up()
    return marked


def case(browser, url, engine, theme):
    tag = f'{engine} {theme}'
    ctx, page = open_desk(browser, url, width=1440, height=1300, theme=theme, v4=True, checkins=True)   # la liste entière à l'écran (glisser)
    try:
        page.evaluate(SUPERSET)
        go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
        start = ['Développé couché', 'Rowing barre', 'Développé militaire haltères', 'Élévations latérales', 'Curl incliné haltères']
        check(names(page) == start, f'{tag} : ordre reçu {names(page)}')
        check(page.locator('[data-pg-grip]').count() == 5, f'{tag} : une poignée par exercice')
        check(page.locator('.pg-row.ss').count() == 2, f'{tag} : superset tenu par un filet')
        lbl = page.get_attribute('.pg-row:has-text("Élévations") [data-pg-grip]', 'aria-label')
        check(lbl == 'Déplacer Superset Développé militaire haltères + Élévations latérales, position 3 sur 4', f'{tag} : poignée nommée {lbl!r}')
        no_hscroll(page, f'{tag} programme')
        small = small_targets(page)
        check(not small, f'{tag} : cibles de moins de 44 px {small[:5]}')

        # 1. Glisser : Curl tout en haut (trait affiché pendant le geste), puis un glisser annulé par Échap
        marked = drag(page, '.pg-row:has-text("Curl incliné") [data-pg-grip]', '.pg-row:has-text("Développé couché")')
        check(marked == 1, f'{tag} : un trait montre où le bloc tombe ({marked})')
        check(names(page)[0] == 'Curl incliné haltères', f'{tag} : glisser en tête {names(page)}')
        check(page.locator('.savebar.stick').count() == 1, f'{tag} : changement pas encore envoyé')
        before = names(page)
        drag(page, '.pg-row:has-text("Rowing") [data-pg-grip]', '.pg-row:has-text("Curl incliné")', escape=True)
        check(names(page) == before, f'{tag} : Échap annule le glisser {names(page)}')
        # Superset glissé par son 2e exercice : le bloc entier part en dernier
        drag(page, '.pg-row:has-text("Élévations") [data-pg-grip]', '.pg-row:has-text("Rowing")', above=False)
        check(names(page) == ['Curl incliné haltères', 'Développé couché', 'Rowing barre', 'Développé militaire haltères', 'Élévations latérales'],
              f'{tag} : superset déplacé en entier {names(page)}')
        # Rowing déposé au milieu du superset : il tombe avant ou après le bloc, jamais dedans
        drag(page, '.pg-row:has-text("Développé couché") [data-pg-grip]', '.pg-row:has-text("Élévations")')
        n = names(page)
        check(abs(n.index('Développé militaire haltères') - n.index('Élévations latérales')) == 1, f'{tag} : superset jamais coupé {n}')

        # 2. Poignée cliquée : focus sur Monter, toujours visible sur la ligne (vague A, n° 12 : plus caché dans Réglages)
        page.click('.pg-row:has-text("Rowing") [data-pg-grip]')
        check(page.evaluate("document.activeElement.dataset.pg") in ('up', 'down') and page.locator('.pg-set').count() == 0, f'{tag} : clic sur la poignée, focus sur Monter')
        i0 = names(page).index('Rowing barre')
        page.keyboard.press('Enter')
        check(names(page).index('Rowing barre') == i0 - 1, f'{tag} : Monter {names(page)}')
        live = page.inner_text('#live')
        check('Rowing barre, position' in live and 'Pas encore envoyé' in live, f'{tag} : annonce {live!r}')
        k = page.locator('.pg-row:has-text("Rowing")').get_attribute('data-k')
        page.click(f'[data-pg=down][data-k="{k}"]')
        check(names(page).index('Rowing barre') == i0, f'{tag} : Descendre {names(page)}')

        # 3. Clavier : Alt + flèche depuis un champ de la ligne (la saisie en cours est gardée), flèches sur la poignée
        page.fill(f'#pg-sets-{k}', '5')
        page.keyboard.press('Alt+ArrowUp')
        check(names(page).index('Rowing barre') == i0 - 1, f'{tag} : Alt + flèche haut {names(page)}')
        check(page.evaluate('document.activeElement.id') == f'pg-sets-{k}' and page.input_value(f'#pg-sets-{k}') == '5', f'{tag} : focus et saisie gardés')
        page.focus(f'#pg-grip-{k}')
        page.keyboard.press('Home')
        check(names(page)[0] == 'Rowing barre' and page.evaluate('document.activeElement.id') == f'pg-grip-{k}', f'{tag} : Début sur la poignée {names(page)}')
        page.keyboard.press('ArrowDown')
        check(names(page)[1] == 'Rowing barre', f'{tag} : flèche bas sur la poignée {names(page)}')
        final = names(page)

        # 4. Ordre des séances : Haut A descend d'un cran (bouton), Bas B monte en tête (clavier sur la poignée), Annuler puis OK
        page.click('[data-pg=order-sessions]')
        page.wait_for_selector('dialog.pg-order')
        check(page.locator('dialog .pg-so').count() == 4, f'{tag} : 4 séances dans la fenêtre')
        page.click('dialog [data-so=down][data-key="haut-a"]')
        page.focus('dialog [data-so-grip="bas-b"]')
        page.keyboard.press('Home')
        order = page.evaluate("[...document.querySelectorAll('dialog .pg-so')].map(li => li.dataset.key)")
        check(order == ['bas-b', 'bas-a', 'haut-a', 'haut-b'], f'{tag} : fenêtre {order}')
        drag(page, 'dialog [data-so-grip="haut-b"]', 'dialog .pg-so[data-key="bas-a"]')
        order = page.evaluate("[...document.querySelectorAll('dialog .pg-so')].map(li => li.dataset.key)")
        check(order == ['bas-b', 'haut-b', 'bas-a', 'haut-a'], f'{tag} : glisser dans la fenêtre {order}')
        snap(page, os.path.join(OUT, f'ordre-seances_{engine}_{theme}.png'))
        page.click('dialog [data-cf=no]')
        page.wait_for_selector('dialog.pg-order', state='detached')   # « close » arrive après le clic (tâche suivante)
        tabs = page.evaluate("[...document.querySelectorAll('[data-pg=session]')].map(b => b.textContent)")
        check(tabs == ['Haut A', 'Bas A', 'Haut B', 'Bas B'], f'{tag} : Annuler ne change rien {tabs}')
        page.click('[data-pg=order-sessions]')
        page.click('dialog [data-so=down][data-key="haut-a"]')
        page.click('dialog [data-cf=yes]')
        page.wait_for_selector('dialog.pg-order', state='detached')
        wait_js(page, "document.querySelector('[data-pg=session]').textContent === 'Bas A'")
        tabs = page.evaluate("[...document.querySelectorAll('[data-pg=session]')].map(b => b.textContent)")
        check(tabs == ['Bas A', 'Haut A', 'Haut B', 'Bas B'], f'{tag} : OK applique {tabs}')
        check(page.get_attribute('[data-pg=session][aria-checked=true]', 'data-v') == '1' and names(page) == final, f'{tag} : la séance regardée reste affichée')
        snap(page, os.path.join(OUT, f'programme_{engine}_{theme}.png'))

        # 5. Envoi : l'ordre part tel quel, superset compris
        page.click('[data-pg=send]')
        wait_js(page, "!document.querySelector('.savebar.stick')")
        data = page.evaluate(SENT)
        check([s['key'] for s in data['sessions']] == ['bas-a', 'haut-a', 'haut-b', 'bas-b'], f'{tag} : séances envoyées {[s["key"] for s in data["sessions"]]}')
        ha = data['sessions'][1]['exercises']
        check([e['name'] for e in ha] == final, f'{tag} : exercices envoyés {[e["name"] for e in ha]}')
        ss = [e['name'] for e in ha if e.get('ss')]
        check(ss == ['Développé militaire haltères', 'Élévations latérales'], f'{tag} : superset envoyé intact {ss}')
        check(next(e for e in ha if e['name'] == 'Rowing barre')['sets'] == 5 and all('_k' not in e for e in ha), f'{tag} : saisie envoyée, sans clé d\'écran')
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
        return data
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def student(browser, app_url, engine, theme, sent):
    """Côté élève, dans l'app : le programme envoyé par le site arrive avec ses séances et ses exercices dans l'ordre."""
    tag = f'{engine} {theme} élève'
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, color_scheme=theme, locale='fr-FR', timezone_id='Europe/Paris')
    track_idle(ctx)
    page = ctx.new_page()
    try:
        page.add_init_script('window.__fakeOpts = {"oldAccounts": true};')
        page.add_init_script(FAKE_ACCOUNT)
        page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
        seed(page, theme, None, extra={'ppl_welcome_seen': '1'}, url=app_url)
        settle(page)
        fixtures.skip_questions(page)
        fixtures.no_tour(page)
        page.evaluate("""async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'lea' }); }""")
        settle(page)
        page.evaluate("""(prog) => { const max = __sb.addPerson({ username: 'max', social: false }); __sb.makeCoach(max);
            __sb.co.links.push({ coach: max, student: __sb.meId(), created_at: new Date().toISOString() });
            __sb.co.progs.push({ coach: max, student: __sb.meId(), id: 'seche4', data: prog, sent_at: new Date().toISOString(), seen: false }); }""", sent)
        page.evaluate('coachRefresh()')
        settle(page)
        page.click('.tabbar [data-tab="friends"]')
        settle(page)
        page.click('[data-action="coach-open-mine"]')
        settle(page)
        page.click('.coach-prog [data-action="coach-add-prog"]')
        settle(page)
        tap_dialog(page, 'Passer à ce programme')
        pid = page.evaluate('data.activeProgramme')
        order = page.evaluate('id => userSessionOrder(data.userProgrammes[id])', pid)
        check(order == ['bas-a', 'haut-a', 'haut-b', 'bas-b'], f'{tag} : séances dans l\'ordre du coach {order}')
        ex = page.evaluate("id => data.programmes[id].exercises['haut-a'].map(e => [e.name, e.ss || null])", pid)
        want = [[e['name'], e.get('ss')] for e in sent['sessions'][1]['exercises']]
        check(ex == want, f'{tag} : exercices de Haut A dans l\'ordre du coach {ex}')
        page.evaluate("routeTo('programmes')")
        settle(page)
        fixtures.open_active_programme(page)
        settle(page)
        text = page.inner_text('.view.programmes')
        pos = [text.find(x) for x in ('Bas A', 'Haut A', 'Haut B', 'Bas B')]
        check(all(p >= 0 for p in pos) and pos == sorted(pos), f'{tag} : page du programme dans l\'ordre du coach {pos}')
        page.screenshot(path=os.path.join(OUT, f'eleve-programme_{engine}_{theme}.png'))
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def ipad_touch(browser, url):
    """iPad (page embarquée par le faux hôte, 1180 px, doigt) : appui long court puis glisser ; glisser rapide = défiler."""
    tag = 'chromium iPad'
    ctx, page = open_desk(browser, url, width=1180, height=820, touch=True, login=False, host=True, v4=True, checkins=True)
    try:
        page.wait_for_selector('.lst')
        page.evaluate(SUPERSET)
        go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
        cdp = ctx.new_cdp_session(page)

        def touch(kind, x, y):
            cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': x, 'y': y}]})

        before = names(page)
        # Glisser rapide depuis la poignée de Curl (sans appui long) : la page défile, l'ordre ne change pas
        page.evaluate("document.querySelector('.pg-row:last-of-type').scrollIntoView({ block: 'end' })")
        y0 = page.evaluate('scrollY')
        g = page.locator('.pg-row:has-text("Curl incliné") [data-pg-grip]').bounding_box()
        x, y = g['x'] + 22, g['y'] + 22
        touch('touchStart', x, y)
        for i in range(1, 9):
            touch('touchMove', x, y - 25 * i)
            page.wait_for_timeout(8)
        touch('touchEnd', 0, 0)
        page.wait_for_timeout(300)
        check(names(page) == before, f'{tag} : glisser rapide, rien ne bouge {names(page)}')
        check(page.evaluate('scrollY') > y0 + 50, f'{tag} : glisser rapide sur la poignée, la page défile ({y0} → {page.evaluate("scrollY")})')
        # Appui long court (260 ms) puis glisser vers le haut, au-dessus du superset : Curl passe devant lui (bloc entier)
        page.evaluate("document.querySelector('.pg-row:last-of-type').scrollIntoView({ block: 'end' })")
        g = page.locator('.pg-row:has-text("Curl incliné") [data-pg-grip]').bounding_box()
        t = page.locator('.pg-row:has-text("Développé militaire")').bounding_box()
        x, y = g['x'] + 22, g['y'] + 22
        touch('touchStart', x, y)
        page.wait_for_timeout(260)
        steps = 12
        for i in range(1, steps + 1):
            touch('touchMove', x, y + (t['y'] + 8 - y) * i / steps)
            page.wait_for_timeout(16)
        touch('touchEnd', 0, 0)
        page.wait_for_timeout(200)
        check(names(page) == ['Développé couché', 'Rowing barre', 'Curl incliné haltères', 'Développé militaire haltères', 'Élévations latérales'],
              f'{tag} : appui long puis glisser {names(page)}')
        # Toucher court sur la poignée : le focus va sur Monter, visible sur la ligne
        g = page.locator('.pg-row:has-text("Rowing") [data-pg-grip]')
        g.tap()
        wait_js(page, "['up', 'down'].includes(document.activeElement.dataset.pg)")
        check(page.locator('.pg-row:has-text("Rowing") [data-pg=up]').is_visible(), f'{tag} : toucher la poignée, Monter / Descendre sur la ligne')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, 'ipad.png'), full_page=True)
        raise
    finally:
        ctx.close()


OUT = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-ordre')


def main():
    os.makedirs(OUT, exist_ok=True)
    failed = []
    with sync_playwright() as pw, static_server() as url:
        app_url = url.rsplit('coach-web/', 1)[0]
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    for name, fn in ((f'{engine} {theme}', lambda: student(browser, app_url, engine, theme, case(browser, url, engine, theme))),):
                        try:
                            fn()
                            print(f'ok    {name}')
                        except Exception:
                            failed.append(name)
                            print(f'ÉCHEC {name}')
                            traceback.print_exc()
                if engine == 'chromium':
                    try:
                        ipad_touch(browser, url)
                        print('ok    chromium iPad (doigt)')
                    except Exception:
                        failed.append('iPad')
                        print('ÉCHEC chromium iPad (doigt)')
                        traceback.print_exc()
            finally:
                browser.close()
    print('Captures dans', OUT)
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
