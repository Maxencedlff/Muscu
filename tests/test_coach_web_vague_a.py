"""Appli web du coach, vague A « tout remplir vite » (docs/COACH_WEB.md ; audit coach pressé du 04/12/2026) :
- n° 12 : Monter / Descendre visibles sur chaque ligne (plus cachés dans Réglages), poignée ⋮⋮ ;
- n° 3 : superset créé et défait sur le site (« Enchaîner avec … »), au format de l'app (`ss` consécutifs) ;
- n° 14 : tempo (préréglages de l'app ou tapé, illisible refusé) et consigne du programme ;
- n° 11 : lien vidéo de démonstration (https seulement ; « youtu.be/… » complété), ouvert dans un nouvel onglet ;
- n° 4 : séances renommées, ajoutées et supprimées même après le premier envoi ;
- n° 5 : Dupliquer la séance, Dupliquer le programme ;
- valeurs par défaut du coach (Réglages › Nouvel exercice), « Même repos pour toute la séance » ;
- n° 8 : « Coller une liste » (Excel ou texte, moteur d'import de l'app), superset A1 / A2 lu ;
- envoi : tout arrive au format de l'app, puis dans l'app de l'élève (tempo, superset, lien, consigne) ;
- parcours chronométré en gestes (clics, saisies, touches) : une séance de 5 exercices 4 × 6 à 10, repos 2:00, un
  superset, puis la même séance copiée et renommée.

    python3 tests/test_coach_web_vague_a.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_vague_a.py

Faux Supabase (tests/fake_account.py), aucune donnée réelle. Un navigateur à la fois, sans fenêtre. Captures dans
$PPL_SCRATCH/shots/coach-web-vague-a/ (échecs : coach-web-vague-a-echecs/).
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
OUT = os.path.join(SCRATCH, 'shots', 'coach-web-vague-a')
FAILS = os.path.join(SCRATCH, 'shots', 'coach-web-vague-a-echecs')

NAMES = "[...document.querySelectorAll('.pg-list li[data-k] .pg-ex b')].map(b => b.textContent)"
TABS = "[...document.querySelectorAll('[data-pg=session]')].map(b => b.textContent)"
SENT = "window.__sb.co.progs.find(p => p.student === window.__lea && p.id === 'seche4').data"
HUGO = "window.__sb.co.links.find(l => window.__sb.profiles[l.student]?.username === 'hugo').student"
PASTE = 'Développé couché\t4\t6-8\t2 min\nRowing barre\t4\t8-10\t90 s\nA1 Curl haltères\t3\t12\t\nA2 Extension triceps poulie\t3\t12\t60 s\nPompes lestées élastique\t3\t10\t'


def ex_of(page, name):
    return page.evaluate("n => { for (const s of pg.draft.sessions) { const e = s.exercises.find(x => x.name === n); if (e) return e; } return null; }", name)


def row(name):
    return f'.pg-row[data-k]:has(.pg-ex b:text-is("{name}"))'


def blur(page, sel):
    page.press(sel, 'Tab')
    page.wait_for_timeout(700)   # rendu différé après un champ quitté (deskPgRenderSafe)


def case(browser, url, engine, theme):
    tag = f'{engine} {theme}'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True, checkins=True)
    try:
        go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
        # n° 12 : Monter et Descendre visibles sur chaque ligne, sans ouvrir Réglages
        check(page.locator('.pg-row[data-k] [data-pg=up]').count() == 5 and page.locator('.pg-set').count() == 0, f'{tag} : Monter visible sur chaque ligne')
        check(page.get_attribute(f'{row("Développé couché")} [data-pg=up]', 'aria-disabled') == 'true', f'{tag} : premier, Monter grisé')
        page.click(f'{row("Rowing barre")} [data-pg=up]')
        check(page.evaluate(NAMES)[0] == 'Rowing barre', f'{tag} : Monter en un clic {page.evaluate(NAMES)}')
        page.click(f'{row("Rowing barre")} [data-pg=down]')
        check(page.evaluate(NAMES)[1] == 'Rowing barre', f'{tag} : Descendre en un clic')
        no_hscroll(page, f'{tag} programme')
        small = small_targets(page)
        check(not small, f'{tag} : cibles de moins de 44 px {small[:5]}')

        # n° 3 : superset créé puis défait (Développé militaire + Élévations latérales), au format de l'app
        page.click(f'{row("Développé militaire haltères")} [data-pg=open]')
        sw = f'{row("Développé militaire haltères")} [data-pg=link]'
        check(page.get_attribute(sw, 'aria-checked') == 'false', f'{tag} : pas encore enchaîné')
        page.click(sw)
        check(page.get_attribute(sw, 'aria-checked') == 'true' and page.locator('.pg-row.ss').count() == 2, f'{tag} : superset créé')
        a, b = ex_of(page, 'Développé militaire haltères'), ex_of(page, 'Élévations latérales')
        check(a.get('ss') and a.get('ss') == b.get('ss'), f'{tag} : même ss {a.get("ss")} {b.get("ss")}')
        check('Superset' in page.inner_text(row('Élévations latérales')), f'{tag} : étiquette Superset')
        page.click(sw)
        check(page.locator('.pg-row.ss').count() == 0 and 'ss' not in ex_of(page, 'Élévations latérales'), f'{tag} : superset défait')
        page.click(sw)

        # n° 14 : tempo (préréglage, puis tapé ; illisible refusé)
        page.click(f'{row("Développé militaire haltères")} [data-pg=tempo][data-v="3-1-1-0"]')
        check(ex_of(page, 'Développé militaire haltères').get('tempo') == '3-1-1-0', f'{tag} : tempo préréglé')
        tin = f'{row("Développé militaire haltères")} [data-pg-f=tempo]'
        page.fill(tin, 'abc'); blur(page, tin)
        check(page.get_attribute(tin, 'aria-invalid') == 'true' and ex_of(page, 'Développé militaire haltères').get('tempo') == '3-1-1-0', f'{tag} : tempo illisible refusé')
        page.fill(tin, '4 0 2 0'); blur(page, tin)
        check(ex_of(page, 'Développé militaire haltères').get('tempo') == '4-0-2-0', f'{tag} : tempo tapé {ex_of(page, "Développé militaire haltères").get("tempo")}')
        check('Tempo 4-0-2-0' in page.inner_text(row('Développé militaire haltères')), f'{tag} : tempo lu sur la ligne')

        # n° 11 : lien vidéo, https seulement
        din = f'{row("Développé militaire haltères")} [data-pg-f=demo]'
        page.fill(din, 'http://exemple.com/video'); blur(page, din)
        check(page.get_attribute(din, 'aria-invalid') == 'true' and 'demo' not in ex_of(page, 'Développé militaire haltères'), f'{tag} : http refusé')
        page.fill(din, 'javascript:alert(1)'); blur(page, din)
        check('demo' not in ex_of(page, 'Développé militaire haltères'), f'{tag} : javascript: refusé')
        # Lien refusé encore dans le champ au moment d'« Envoyer » : rien ne part, le champ est remontré
        before = page.evaluate(SENT)
        page.fill(din, 'http://exemple.com/v')
        page.click('[data-pg=send]')
        page.wait_for_timeout(300)
        check(page.evaluate(SENT) == before and page.evaluate('document.activeElement.id').startswith('pg-demo-'), f'{tag} : envoi refusé tant que le lien est refusé')
        page.fill(din, 'youtu.be/dQw4w9WgXcQ'); blur(page, din)
        check(ex_of(page, 'Développé militaire haltères').get('demo') == 'https://youtu.be/dQw4w9WgXcQ', f'{tag} : lien complété en https')
        link = page.locator(f'{row("Développé militaire haltères")} a.pg-demo')
        check(link.get_attribute('href') == 'https://youtu.be/dQw4w9WgXcQ' and link.get_attribute('target') == '_blank' and 'noopener' in link.get_attribute('rel'), f'{tag} : lien externe')
        snap(page, os.path.join(OUT, f'reglages_{engine}_{theme}.png'))
        page.click(f'{row("Développé militaire haltères")} [data-pg=open]')

        # Consigne du programme, n° 4 : séance renommée
        page.fill('#pg-pcons', 'Échauffe-toi 10 minutes avant chaque séance'); blur(page, '#pg-pcons')
        page.fill('#pg-sname', 'Push'); blur(page, '#pg-sname')
        check(page.evaluate(TABS)[0] == 'Push', f'{tag} : séance renommée {page.evaluate(TABS)}')

        # n° 5 : Dupliquer la séance, renommée « Pull » ; même repos pour toute la séance
        page.click('[data-pg=copy-session]')
        check(page.evaluate(TABS)[:2] == ['Push', 'Push (copie)'] and page.get_attribute('[data-pg=session][aria-checked=true]', 'data-v') == '1', f'{tag} : copie juste après {page.evaluate(TABS)}')
        page.fill('#pg-sname', 'Pull'); blur(page, '#pg-sname')
        check(len(page.evaluate(NAMES)) == 5, f'{tag} : mêmes exercices dans la copie')
        page.select_option('#pg-restall', '90')
        page.wait_for_timeout(200)
        rests = page.evaluate("pg.draft.sessions[1].exercises.map(e => e.rest)")
        check(rests == [90] * 5, f'{tag} : même repos {rests}')
        check(page.evaluate("pg.draft.sessions[0].exercises.map(e => e.rest)") != [90] * 5, f'{tag} : Push garde ses repos')
        # n° 4 : séance ajoutée après l'envoi, puis supprimée (vide : sans confirmation)
        page.click('[data-pg=add-session]')
        check(len(page.evaluate(TABS)) == 6, f'{tag} : séance ajoutée {page.evaluate(TABS)}')
        page.click('[data-pg=remove-session]')
        check(len(page.evaluate(TABS)) == 5, f'{tag} : séance vide supprimée')
        # Supprimer une séance pleine demande confirmation (Annuler ne change rien)
        page.click('[data-pg=session][data-v="2"]')
        page.click('[data-pg=remove-session]')
        page.wait_for_selector('dialog [data-cf=no]')
        page.click('dialog [data-cf=no]')
        page.wait_for_selector('dialog', state='detached')
        check(len(page.evaluate(TABS)) == 5, f'{tag} : Annuler garde la séance')
        snap(page, os.path.join(OUT, f'programme_{engine}_{theme}.png'))

        # Envoi : format de l'app
        page.click('[data-pg=send]')
        wait_js(page, "!document.querySelector('.savebar.stick')")
        data = page.evaluate(SENT)
        labels = [s['label'] for s in data['sessions']]
        check(labels == ['Push', 'Pull', 'Bas A', 'Haut B', 'Bas B'], f'{tag} : séances envoyées {labels}')
        check(data.get('consigne') == 'Échauffe-toi 10 minutes avant chaque séance', f'{tag} : consigne du programme {data.get("consigne")}')
        push = {e['name']: e for e in data['sessions'][0]['exercises']}
        dm = push['Développé militaire haltères']
        check(dm.get('tempo') == '4-0-2-0' and dm.get('demo') == 'https://youtu.be/dQw4w9WgXcQ' and dm.get('ss') and dm['ss'] == push['Élévations latérales'].get('ss'), f'{tag} : exercice envoyé {dm}')
        check(all(e.get('rest') == 90 for e in data['sessions'][1]['exercises']), f'{tag} : repos de Pull envoyés')
        check(len({s['key'] for s in data['sessions']}) == 5, f'{tag} : clés de séance uniques')

        # n° 5 : Dupliquer le programme (nouvel identifiant, « (copie) », pas encore envoyé)
        page.click('[data-pg=copy-prog]')
        page.wait_for_selector('#pg-name')
        check(page.input_value('#pg-name') == 'Sèche 4 jours (copie)', f'{tag} : copie du programme {page.input_value("#pg-name")!r}')
        check(page.evaluate("pg.fresh && pg.progId.startsWith('w_')") and page.evaluate(TABS)[:2] == ['Push', 'Pull'], f'{tag} : copie neuve, mêmes séances')
        check('Envoyer à lea' in page.inner_text('[data-pg=send]'), f'{tag} : copie pas encore envoyée')
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
        return data
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


class Gestes:
    """Compte les gestes du coach : clic, saisie dans un champ, touche, choix dans une liste."""

    def __init__(self, page):
        self.page, self.n = page, 0

    def click(self, sel):
        self.n += 1
        self.page.click(sel)

    def fill(self, sel, text):
        self.n += 1
        self.page.fill(sel, text)

    def press(self, sel, key):
        self.n += 1
        self.page.press(sel, key)

    def select(self, sel, v):
        self.n += 1
        self.page.select_option(sel, v)


FIVE = ['Développé couché', 'Rowing barre', 'Curl incliné haltères', 'Extension triceps poulie haute', 'Élévations latérales']


def parcours(browser, url, engine, theme):
    """Parcours chronométré : programme neuf pour hugo, séance « Push » de 5 exercices en 4 × 6 à 10, repos 2:00, le curl
    et l'extension en superset, puis la même séance copiée et renommée « Pull ». Deux façons : à la main (valeurs par
    défaut réglées une fois) et en collant la liste. Rend {'main': (gestes, s), 'colle': (gestes, s), 'reglages': gestes}."""
    tag = f'{engine} {theme} parcours'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True, checkins=True)
    try:
        hugo = page.evaluate(HUGO)
        out = {}
        # Réglages › Nouvel exercice, une fois pour toutes
        g = Gestes(page)
        page.evaluate("location.hash = '#/reglages'")
        page.wait_for_selector('#def-sets')
        page.wait_for_timeout(800)   # fin des lectures du démarrage (un rendu ne remplace pas un champ en cours)
        g.fill('#def-sets', '4'); page.press('#def-sets', 'Tab')
        g.fill('#def-lo', '6'); page.press('#def-lo', 'Tab')
        g.fill('#def-hi', '10'); page.press('#def-hi', 'Tab')
        g.select('#def-rest', '120')
        saved = page.evaluate("JSON.parse(localStorage.getItem('mdlf_coach_web_ex_def'))")
        check(saved == {'sets': 4, 'repMin': 6, 'repMax': 10, 'rest': 120}, f'{tag} : défauts gardés {saved}')
        check(page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('mdlf_coach_web_ex'))") == ['mdlf_coach_web_ex_def'], f'{tag} : une seule clé')
        snap(page, os.path.join(OUT, f'reglages-defauts_{engine}_{theme}.png'))
        out['reglages'] = g.n

        for mode in ('main', 'colle'):
            page.evaluate("location.hash = '#/'")
            page.wait_for_selector('.lst')
            page.evaluate(f"location.hash = '#/eleve/{hugo}/programme'")
            page.wait_for_selector('.empty [data-pg=new]')
            g, t0 = Gestes(page), time.monotonic()
            g.click('.empty [data-pg=new]')
            page.wait_for_selector('#pg-sname')
            g.fill('#pg-sname', 'Push'); page.press('#pg-sname', 'Tab')
            if mode == 'main':
                for name in FIVE:
                    g.fill('#pg-add', name)
                    g.press('#pg-add', 'Enter')
                    page.wait_for_selector(row(name))
                g.click(f'{row("Curl incliné haltères")} [data-pg=open]')
                g.click(f'{row("Curl incliné haltères")} [data-pg=link]')
            else:
                g.click('[data-pg=paste]')
                g.fill('#pp-text', PASTE.replace('Pompes lestées élastique\t3\t10\t', 'Élévations latérales\t4\t6-10\t'))
                page.wait_for_timeout(300)
                g.click('dialog [data-cf=yes]')
                page.wait_for_selector('dialog', state='detached')
            g.click('[data-pg=copy-session]')
            g.fill('#pg-sname', 'Pull'); page.press('#pg-sname', 'Tab')
            page.wait_for_timeout(700)
            secs = round(time.monotonic() - t0, 1)
            d = page.evaluate('pg.draft')
            check([s['label'] for s in d['sessions']] == ['Push', 'Pull'], f'{tag} {mode} : séances {[s["label"] for s in d["sessions"]]}')
            for s in d['sessions']:
                xs = s['exercises']
                check(len(xs) == 5 and sum(1 for e in xs if e.get('ss')) == 2, f'{tag} {mode} : 5 exercices dont un superset {[(e["name"], e.get("ss")) for e in xs]}')
                if mode == 'main':
                    check(all(e['sets'] == 4 and e.get('repMin') == 6 and e['repMax'] == 10 and e.get('rest') == 120 for e in xs), f'{tag} : valeurs par défaut prises {xs}')
            out[mode] = (g.n, secs)
            if mode == 'main':
                snap(page, os.path.join(OUT, f'parcours_{engine}_{theme}.png'))
                page.click('[data-pg=send]')
                wait_js(page, f"window.__sb.co.progs.some(p => p.student === '{hugo}')")
                page.evaluate(f"window.__sb.co.progs = window.__sb.co.progs.filter(p => p.student !== '{hugo}')")
                page.evaluate('pg.at = 0; pg.id = null')
            else:
                snap(page, os.path.join(OUT, f'parcours-colle_{engine}_{theme}.png'))
        check(not page.errors, f'{tag} : erreurs {page.errors}')
        return out
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def paste_dialog(browser, url, engine, theme):
    """« Coller une liste » sur une séance existante : aperçu, superset A1 / A2, nom inconnu gardé, ajout en fin de séance."""
    tag = f'{engine} {theme} coller'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True, checkins=True)
    try:
        go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
        page.click('[data-pg=paste]')
        page.wait_for_selector('dialog.pg-paste')
        check(page.is_disabled('dialog [data-cf=yes]'), f'{tag} : rien de collé, Ajouter grisé')
        page.fill('#pp-text', PASTE + '\nTruc inventé maison\t2\t15\t')
        wait_js(page, "!document.querySelector('dialog [data-cf=yes]').disabled")
        check(page.inner_text('dialog [data-cf=yes]') == 'Ajouter 6 exercices', f'{tag} : bouton {page.inner_text("dialog [data-cf=yes]")!r}')
        check(page.locator('dialog .pg-pv .tag:text-is("Superset")').count() == 2, f'{tag} : superset lu')
        check(page.locator('dialog .tag:text-is("Nom gardé tel quel")').count() == 1, f'{tag} : nom inconnu signalé')
        snap(page, os.path.join(OUT, f'coller_{engine}_{theme}.png'))
        page.click('dialog [data-cf=yes]')
        page.wait_for_selector('dialog', state='detached')
        names = page.evaluate(NAMES)
        check(len(names) == 11 and names[5] == 'Développé couché barre' and names[-1] == 'Truc inventé maison', f'{tag} : ajoutés en fin de séance {names}')
        xs = page.evaluate('pg.draft.sessions[0].exercises')
        dc = xs[5]
        check(dc['sets'] == 4 and dc.get('repMin') == 6 and dc['repMax'] == 8 and dc.get('rest') == 120, f'{tag} : prescription lue {dc}')
        check(xs[7].get('ss') and xs[7]['ss'] == xs[8].get('ss') and xs[7]['ss'] not in {e.get('ss') for e in xs[:5]}, f'{tag} : superset au format de l\'app')
        check(page.evaluate("document.activeElement.id") == 'pg-add', f'{tag} : focus sur Ajouter un exercice')
        check(not page.errors, f'{tag} : erreurs {page.errors}')
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def student(browser, app_url, engine, theme, sent):
    """Côté élève, dans l'app : séances renommées, superset, tempo, lien de démonstration et consigne arrivent."""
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
        up = page.evaluate('id => data.userProgrammes[id]', pid)
        labels = [up['sessions'][k]['label'] for k in page.evaluate('id => userSessionOrder(data.userProgrammes[id])', pid)]
        check(labels == ['Push', 'Pull', 'Bas A', 'Haut B', 'Bas B'], f'{tag} : séances {labels}')
        check(up.get('consigne') == 'Échauffe-toi 10 minutes avant chaque séance', f'{tag} : consigne du programme')
        key = sent['sessions'][0]['key']
        xs = page.evaluate('([id, k]) => data.programmes[id].exercises[k]', [pid, key])
        dm = next(e for e in xs if e['name'] == 'Développé militaire haltères')
        el = next(e for e in xs if e['name'] == 'Élévations latérales')
        check(dm.get('tempo') == '4-0-2-0' and dm.get('ss') and dm['ss'] == el.get('ss'), f'{tag} : tempo et superset {dm}')
        check(dm.get('demo') == 'https://youtu.be/dQw4w9WgXcQ', f'{tag} : lien de démonstration gardé {dm.get("demo")}')
        page.screenshot(path=os.path.join(OUT, f'eleve-programme_{engine}_{theme}.png'))
    except Exception:
        os.makedirs(FAILS, exist_ok=True)
        page.screenshot(path=os.path.join(FAILS, tag.replace(' ', '_') + '.png'), full_page=True)
        raise
    finally:
        ctx.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    failed, counts = [], {}
    with sync_playwright() as pw, static_server() as url:
        app_url = url.rsplit('coach-web/', 1)[0]
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    steps = ((f'{engine} {theme}', lambda: student(browser, app_url, engine, theme, case(browser, url, engine, theme))),
                             (f'{engine} {theme} coller', lambda: paste_dialog(browser, url, engine, theme)),
                             (f'{engine} {theme} parcours', lambda: counts.__setitem__((engine, theme), parcours(browser, url, engine, theme))))
                    for name, fn in steps:
                        try:
                            with deadline(name, 150):
                                fn()
                            print(f'ok    {name}')
                        except Exception:
                            failed.append(name)
                            print(f'ÉCHEC {name}')
                            traceback.print_exc()
            finally:
                browser.close()
    for (engine, theme), c in counts.items():
        print(f'gestes {engine} {theme} : réglages une fois {c["reglages"]} ; à la main {c["main"][0]} ({c["main"][1]} s) ; liste collée {c["colle"][0]} ({c["colle"][1]} s)')
        if c['main'][0] > 16 or c['colle'][0] > 7:
            failed.append(f'{engine} {theme} gestes')
            print('ÉCHEC : plus de gestes que prévu (16 à la main, 7 en collant)')
    print('Captures dans', OUT)
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
