"""Appli web du coach : superset créé et défait sur le site (« Enchaîner avec le suivant », Réglages d'un exercice) et
séance renommée (« Nom de la séance »), demandés par un coach le 06/12/2026 (docs/COACH_WEB.md). Chromium et WebKit,
sombre et clair :
- superset créé, défait, recréé : même `ss` sur les deux exercices consécutifs, étiquette « Superset » sur la ligne ;
- séance renommée après l'envoi (la clé ne change pas) ;
- envoi : le programme arrive au format de l'app dans coach_student_programmes ;
- côté élève, dans l'app : programme ajouté, séance renommée, puis la séance lancée : une carte de superset (A1, A2),
  pas de repos après A1, repos à la fin du tour.

    python3 tests/test_coach_web_superset.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_superset.py

Faux Supabase (tests/fake_account.py), aucune donnée réelle. Un navigateur à la fois, sans fenêtre. Captures dans
$PPL_SCRATCH/shots/coach-web-superset/ (échecs : coach-web-superset-echecs/).
"""
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402
from fixtures import track_idle, settle, seed, tap_dialog  # noqa: E402
from fake_account import FAKE_ACCOUNT  # noqa: E402
from coach_web_fixtures import static_server, launch, open_desk, deadline  # noqa: E402
from test_coach_web import check, no_hscroll, small_targets  # noqa: E402
from test_coach_web_v4 import wait_js, go  # noqa: E402
from test_coach_web_ordre import snap  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SCRATCH = os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests')
OUT = os.path.join(SCRATCH, 'shots', 'coach-web-superset')
FAILS = os.path.join(SCRATCH, 'shots', 'coach-web-superset-echecs')

TABS = "[...document.querySelectorAll('[data-pg=session]')].map(b => b.textContent)"
SENT = "window.__sb.co.progs.find(p => p.student === window.__lea && p.id === 'seche4').data"
DM, EL = 'Développé militaire haltères', 'Élévations latérales'


def ex_of(page, name):
    return page.evaluate("n => { for (const s of pg.draft.sessions) { const e = s.exercises.find(x => x.name === n); if (e) return e; } return null; }", name)


def row(name):
    return f'.pg-row[data-k]:has(.pg-ex b:text-is("{name}"))'


def coach(browser, url, engine, theme):
    tag = f'{engine} {theme}'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True, checkins=True)
    try:
        go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
        # Parcours « coach pressé » : programme existant ouvert, superset Développé militaire + Élévations latérales.
        # Le bouton « Superset » est sur la ligne (pas dans Réglages) : un seul clic.
        btn = f'{row(DM)} .pg-act [data-pg=link]'
        check(page.inner_text(btn).strip() == 'Superset', f'{tag} : bouton {page.inner_text(btn)!r}')
        check(page.get_attribute(btn, 'aria-label') == f'Superset : enchaîner {DM} avec {EL}', f'{tag} : nom lu {page.get_attribute(btn, "aria-label")!r}')
        check(page.locator(f'{row("Curl incliné haltères")} .pg-act [data-pg=link]').count() == 0, f'{tag} : dernier exercice sans bouton')
        clicks, t0 = 0, time.monotonic()
        page.click(btn); clicks += 1
        wait_js(page, "document.querySelectorAll('.pg-row.ss').length === 2")
        secs = round(time.monotonic() - t0, 2)
        print(f'parcours {tag} : superset de 2 exercices en {clicks} clic ({secs} s)')
        check(clicks <= 2, f'{tag} : {clicks} clics')
        a, b = ex_of(page, DM), ex_of(page, EL)
        check(a.get('ss') and a.get('ss') == b.get('ss'), f'{tag} : même ss {a.get("ss")} {b.get("ss")}')
        check(page.evaluate("[...document.querySelectorAll('.pg-row.ss .pg-sst')].map(x => x.textContent)") == ['A1', 'A2'], f'{tag} : lettres A1, A2')
        check('Superset' in page.inner_text(f'{row(DM)} .pg-ex') and 'Superset' not in page.inner_text(f'{row(EL)} .pg-ex'), f'{tag} : étiquette Superset sur la 1re ligne du groupe')
        check(page.inner_text(btn).strip() == 'Défaire' and page.get_attribute(btn, 'aria-pressed') == 'true', f'{tag} : « Défaire » à la place')
        check(page.evaluate('document.activeElement.id') == page.get_attribute(btn, 'id'), f'{tag} : focus gardé sur le bouton')
        no_hscroll(page, f'{tag} programme')
        small = small_targets(page)
        check(not small, f'{tag} : cibles de moins de 44 px {small[:5]}')
        snap(page, os.path.join(OUT, f'superset_{engine}_{theme}.png'))
        # Défait d'un clic sur la ligne
        page.click(btn)
        check(page.locator('.pg-row.ss').count() == 0 and 'ss' not in ex_of(page, DM) and 'ss' not in ex_of(page, EL), f'{tag} : superset défait')
        check(page.inner_text(btn).strip() == 'Superset', f'{tag} : « Superset » revient')
        # Aussi dans Réglages (« Enchaîner avec … »)
        page.click(f'{row(DM)} [data-pg=open]')
        sw = f'{row(DM)} .pg-link [data-pg=link]'
        check(page.inner_text(f'{row(DM)} .pg-link').strip().startswith(f'Enchaîner avec {EL}'), f'{tag} : libellé {page.inner_text(f"{row(DM)} .pg-link")!r}')
        page.click(sw)
        check(page.get_attribute(sw, 'aria-checked') == 'true' and page.locator('.pg-row.ss').count() == 2, f'{tag} : recréé depuis Réglages')
        page.click(f'{row(DM)} [data-pg=open]')
        # Écran plus étroit (1240 px, lignes sans tableau) : rien ne dépasse
        page.set_viewport_size({'width': 1240, 'height': 900})
        page.wait_for_timeout(200)
        no_hscroll(page, f'{tag} programme 1240 px')
        over = page.evaluate("Math.max(...[...document.querySelectorAll('.pg-row[data-k] > *')].map(c => c.getBoundingClientRect().right)) - document.querySelector('.pg-list').getBoundingClientRect().right")
        check(over <= 0, f'{tag} : colonnes qui sortent de la liste à 1240 px ({over} px)')
        page.set_viewport_size({'width': 1440, 'height': 900})

        # Séance renommée (programme déjà envoyé : la clé reste)
        page.fill('#pg-sname', 'Push')
        page.press('#pg-sname', 'Tab')
        page.wait_for_timeout(700)   # rendu différé après un champ quitté (deskPgRenderSafe)
        check(page.evaluate(TABS)[0] == 'Push', f'{tag} : séance renommée {page.evaluate(TABS)}')
        page.fill('#pg-sname', '   ')
        page.press('#pg-sname', 'Tab')
        page.wait_for_timeout(700)
        check(page.evaluate(TABS)[0] == 'Push' and page.input_value('#pg-sname') == 'Push', f'{tag} : nom vide refusé')

        # Envoi : format de l'app
        page.click('[data-pg=send]')
        wait_js(page, "!document.querySelector('.savebar.stick')")
        data = page.evaluate(SENT)
        s0 = data['sessions'][0]
        check(s0['key'] == 'haut-a' and s0['label'] == 'Push', f'{tag} : séance envoyée {s0["key"]} {s0["label"]}')
        xs = {e['name']: e for e in s0['exercises']}
        check(xs[DM].get('ss') and xs[DM]['ss'] == xs[EL].get('ss'), f'{tag} : superset envoyé {xs[DM].get("ss")} {xs[EL].get("ss")}')
        check([e['name'] for e in s0['exercises']].index(EL) == [e['name'] for e in s0['exercises']].index(DM) + 1, f'{tag} : consécutifs')
        check(not any('_k' in e for s in data['sessions'] for e in s['exercises']), f'{tag} : pas de clé d\'écran envoyée')
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
        return data
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def resting(page):
    return page.evaluate("document.querySelector('.view.session')?.classList.contains('session--resting')")


def current(page):
    return page.evaluate("(e => e ? [+e.dataset.ei, +e.dataset.si] : null)(document.querySelector('.session-set--current'))")


def student(browser, app_url, engine, theme, sent):
    """Côté élève, dans l'app : programme ajouté, séance renommée, séance lancée en superset."""
    tag = f'{engine} {theme} élève'
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, color_scheme=theme, locale='fr-FR', timezone_id='Europe/Paris')
    track_idle(ctx)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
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
        up = page.evaluate('id => data.userProgrammes[id]', pid)
        check(up['sessions']['haut-a']['label'] == 'Push', f'{tag} : séance renommée {up["sessions"]["haut-a"]["label"]}')
        xs = page.evaluate("id => data.programmes[id].exercises['haut-a']", pid)
        names = [e['name'] for e in xs]
        i = names.index(DM)
        check(names[i + 1] == EL and xs[i].get('ss') and xs[i]['ss'] == xs[i + 1].get('ss'), f'{tag} : superset gardé {[(e["name"], e.get("ss")) for e in xs]}')

        # Séance lancée : une carte de superset, A1 puis A2 sans repos, repos à la fin du tour
        page.evaluate("startSession('haut-a')")
        page.wait_for_selector('.view.session')
        settle(page)
        check(page.locator('.ss-card').count() == 1, f'{tag} : une carte de superset ({page.locator(".ss-card").count()})')
        members = [n.strip() for n in page.locator('.ss-member__name').all_inner_texts()]
        check(members == [DM, EL], f'{tag} : membres {members}')
        check([x.strip() for x in page.locator('.ss-member .ss-tag').all_inner_texts()] == ['A1', 'A2'], f'{tag} : lettres A1, A2')
        page.locator('.ss-card').scroll_into_view_if_needed()
        page.screenshot(path=os.path.join(OUT, f'eleve-seance_{engine}_{theme}.png'))
        page.click(f'[data-action="validate-set"][data-ei="{i}"][data-si="0"]')
        settle(page)
        check(not resting(page) and current(page) == [i + 1, 0], f'{tag} : A1 fait, on enchaîne sur A2 ({current(page)})')
        page.click(f'[data-action="validate-set"][data-ei="{i + 1}"][data-si="0"]')
        settle(page)
        check(resting(page), f'{tag} : repos à la fin du tour')
        check(not errors, f'{tag} : erreurs JS {errors}')
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    failed = []
    with sync_playwright() as pw, static_server() as url:
        app_url = url.rsplit('coach-web/', 1)[0]
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    name = f'{engine} {theme}'
                    try:
                        with deadline(name, 150):
                            student(browser, app_url, engine, theme, coach(browser, url, engine, theme))
                        print(f'ok    {name}')
                    except Exception:
                        failed.append(name)
                        print(f'ÉCHEC {name}')
                        traceback.print_exc()
            finally:
                browser.close()
    print('Captures dans', OUT)
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
