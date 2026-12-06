"""Appli web du coach, brouillons automatiques (docs/COACH_WEB.md, « Brouillons automatiques »), en Chromium et WebKit,
en sombre et en clair.

    python3 tests/test_coach_web_brouillons.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_brouillons.py

Le cas réel du 05/12 : un programme de 3 séances préparé pour un élève, onglet fermé avant « Envoyer ». Ici : 3 séances
remplies (la dernière frappe à peine faite, champ pas quitté), onglet rechargé (comme rouvert), bandeau sur la fiche,
Reprendre, tout est là ; Envoyer : le brouillon disparaît ; plan diète et modèle de bilan repris de même ; « Se
déconnecter de cet ordinateur » : plus rien ; un autre compte coach sur le même ordinateur ne voit jamais le brouillon
du premier. Faux Supabase de tests/fake_account.py (aucun réseau, code factice). Un navigateur à la fois, sans fenêtre.
Captures du bandeau (sombre et clair) dans $PPL_SCRATCH/shots/coach-web-brouillons/.
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401  (textes lus ramenés aux espaces simples : typo_norm)
from coach_web_fixtures import static_server, launch, open_desk, FAKE_CODE  # noqa: E402
from test_coach_web import check, no_hscroll, small_targets  # noqa: E402
from test_coach_web_v4 import wait_js  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-brouillons')
# Second coach du même faux serveur (posé après les données, mêmes identifiants à chaque chargement)
COACH_B = 'coach-b@exemple.test'
PRE_B = "(() => { const sb = window.__sb, b = sb.addPerson({ username: 'coach.b' }); sb.users[b].email = %r; sb.makeCoach(b); window.__coachB = b; })();" % COACH_B
DRAFTS = "Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter(k => k.startsWith('mdlf_coach_web_draft:'))"


def login(page, email):
    page.wait_for_selector('#login-email')
    page.fill('#login-email', email)
    page.click('form[data-form="email"] button')
    page.wait_for_selector('#login-code')
    page.fill('#login-code', FAKE_CODE)
    page.click('form[data-form="code"] button')
    page.wait_for_selector('.lst, .empty:not([role="status"])')


def reopen(page):
    """Onglet rechargé (session gardée : « Rester connecté », coché par défaut)."""
    page.reload()
    page.wait_for_selector('.nav-i', timeout=30000)
    wait_js(page, "typeof view !== 'undefined' && !!view.dash && !!desk.user")


def go(page, hash_, wait, leave=None):
    """Autre écran ; leave : texte attendu dans la confirmation de sortie d'un éditeur (acceptée)."""
    page.evaluate(f"location.hash = {hash_!r}")
    if leave:
        page.wait_for_selector('dialog[open] [data-cf=yes]')
        txt = page.inner_text('dialog[open]')
        check(leave in txt, f'confirmation de sortie {txt!r}')
        page.click('dialog[open] [data-cf=yes]')
    page.wait_for_selector(wait)


def bilan_editor(page, leave=None):
    """Mes bilans, éditeur ouvert (aucun modèle : « Nouveau bilan » à partir du premier modèle proposé)."""
    go(page, '#/bilans', '[data-ck=start], #ck-name', leave)
    if not page.locator('#ck-name').count():
        page.click('[data-ck=start][data-i="0"]')
        page.wait_for_selector('#ck-name')


def look(page, tag, theme, name):
    bg = page.evaluate('getComputedStyle(document.body).backgroundColor')
    check(bg == ('rgb(0, 0, 0)' if theme == 'dark' else 'rgb(242, 242, 247)'), f'{tag} : fond {bg}')
    no_hscroll(page, tag)
    small = small_targets(page)
    check(not small, f'{tag} : cibles de moins de 44 px {small[:5]}')
    bar = page.locator('.draft-bar').first
    if bar.count():
        fg, bbg = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('.draft-bar')); return [s.color, s.backgroundColor]; })()")
        check(fg != bbg, f'{tag} : bandeau illisible {fg} sur {bbg}')
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, f'{name}-{theme}.png'))


def run_case(browser, url, engine, theme):
    tag = f'{engine} {theme}'
    ctx, page = open_desk(browser, url, width=1280, theme=theme, v4=True, checkins=True, fake_opts={'restore': True}, pre=PRE_B)
    try:
        hugo = page.evaluate("window.__sb.co.links.find(l => window.__sb.profiles[l.student]?.username === 'hugo').student")
        lea = page.evaluate('window.__lea')
        coach = page.evaluate('window.__coachId')

        # ── Programme de 3 séances pour Hugo, pas envoyé ──
        go(page, f'#/eleve/{hugo}/programme', '.empty [data-pg=new]')
        page.click('.empty [data-pg=new]')
        page.wait_for_selector('#pg-name')
        for i, ex in enumerate(['Squat barre', 'Développé couché', 'Rowing barre']):
            if i:
                page.click('[data-pg=add-session]')
                page.wait_for_selector(f'[data-pg=session][aria-checked=true]:has-text("Séance {"ABC"[i]}")')
            page.fill('#pg-add', ex)
            page.click('.pg-add button')
            page.wait_for_selector(f'.pg-row:has-text("{ex}")')
        wait_js(page, "document.querySelector('[data-draft-st=prog]')?.textContent.startsWith('Brouillon enregistré')")
        check(page.locator('.draft-bar').count() == 0, f'{tag} : bandeau pendant l\'écriture du brouillon')
        # Dernière frappe, champ pas quitté, puis l'onglet part aussitôt (avant les 300 ms) : pagehide l'écrit
        k = page.locator('.pg-row[data-k]').first.get_attribute('data-k')
        page.fill(f'#pg-sets-{k}', '5')
        reopen(page)
        keys = page.evaluate(DRAFTS)
        check(keys == [f'mdlf_coach_web_draft:{coach}:prog:{hugo}'], f'{tag} : brouillon gardé {keys}')

        # ── Retour : bandeau sur la fiche, Reprendre, tout est là ──
        go(page, f'#/eleve/{hugo}', '.draft-bar')
        txt = page.inner_text('.draft-bar')
        check('Tu as un brouillon non envoyé' in txt and '« Programme de hugo »' in txt and '3 séances' in txt and 'aujourd\'hui à' in txt, f'{tag} : bandeau {txt!r}')
        look(page, f'{tag} fiche', theme, f'{engine}-fiche')
        page.click('.draft-bar [data-draft=resume]')
        page.wait_for_selector('#pg-name')
        wait_js(page, "!document.querySelector('.draft-bar')")
        labels = page.locator('[data-pg=session]').all_inner_texts()
        check(labels == ['Séance A', 'Séance B', 'Séance C'], f'{tag} : séances reprises {labels}')
        names = page.evaluate("pg.draft.sessions.map(s => s.exercises.map(e => e.name).join())")
        check(names == ['Squat barre', 'Développé couché', 'Rowing barre'], f'{tag} : exercices repris {names}')
        check(page.evaluate("pg.draft.sessions[2].exercises[0].sets") == 5, f'{tag} : dernière frappe (Séance C) perdue')
        look(page, f'{tag} programme repris', theme, f'{engine}-programme')

        # ── Envoi : le brouillon disparaît ──
        page.click('[data-pg=send]')
        wait_js(page, f"window.__sb.co.progs.some(p => p.student === '{hugo}' && p.id.startsWith('w_'))")
        wait_js(page, f"{DRAFTS}.length === 0")
        sent = page.evaluate(f"window.__sb.co.progs.find(p => p.student === '{hugo}' && p.id.startsWith('w_')).data")
        check(len(sent['sessions']) == 3 and sent['sessions'][2]['exercises'][0]['sets'] == 5, f'{tag} : programme envoyé {sent}')

        # ── Plan diète reçu par Léa, modifié : repris après rechargement ──
        go(page, f'#/eleve/{lea}/nutrition/edit', '#dt-consigne')
        page.fill('#dt-consigne', 'Un grand verre d\'eau à chaque repas')
        page.locator('#dt-consigne').blur()
        wait_js(page, "document.querySelector('[data-draft-st=diet]')?.textContent.startsWith('Brouillon enregistré')")
        reopen(page)
        go(page, f'#/eleve/{lea}', '.draft-bar')
        check('Sèche' in page.inner_text('.draft-bar'), f'{tag} : bandeau du plan {page.inner_text(".draft-bar")!r}')
        page.click('.draft-bar [data-draft=resume]')
        page.wait_for_selector('#dt-consigne')
        wait_js(page, "document.getElementById('dt-consigne').value === 'Un grand verre d\\'eau à chaque repas'")
        look(page, f'{tag} plan repris', theme, f'{engine}-diete')

        # ── Modèle de bilan : nom changé, repris depuis Mes bilans ──
        # Sortie du plan repris : la confirmation dit la vérité (brouillon gardé)
        bilan_editor(page, leave='Ton brouillon reste gardé sur cet ordinateur')
        page.fill('#ck-name', 'Bilan du dimanche')
        wait_js(page, "document.querySelector('[data-draft-st=ck]')?.textContent.startsWith('Brouillon enregistré')")
        reopen(page)
        go(page, '#/bilans', '.draft-bar')
        check('non enregistré' in page.inner_text('.draft-bar') and 'Bilan du dimanche' in page.inner_text('.draft-bar'), f'{tag} : bandeau du bilan {page.inner_text(".draft-bar")!r}')
        look(page, f'{tag} mes bilans', theme, f'{engine}-bilans')
        page.click('.draft-bar [data-draft=resume]')
        wait_js(page, "document.getElementById('ck-name')?.value === 'Bilan du dimanche'")
        check(page.locator('.draft-bar').count() == 0, f'{tag} : bandeau après Reprendre')

        # ── Supprimer un brouillon (le plan de Léa, quitté plus haut sans l'envoyer) ──
        go(page, f'#/eleve/{lea}', '.draft-bar', leave='Ton brouillon de « Bilan du dimanche » reste gardé')
        page.click('.draft-bar [data-draft=drop]')
        page.click('dialog[open] [data-cf=yes]')
        wait_js(page, f"!{DRAFTS}.some(k => k.includes(':diet:'))")
        check(page.locator('.draft-bar').count() == 0, f'{tag} : bandeau après Supprimer')

        # ── Un autre compte sur le même ordinateur (session du premier fermée sans « Se déconnecter ») ──
        check(any(':ck:' in k for k in page.evaluate(DRAFTS)), f'{tag} : brouillon du bilan attendu {page.evaluate(DRAFTS)}')
        page.evaluate("for (const k of Object.keys(localStorage)) if (k.startsWith('mdlf-coach-web-auth')) localStorage.removeItem(k)")
        page.reload()
        login(page, COACH_B)
        check(page.evaluate('desk.user.id') == page.evaluate('window.__coachB'), f'{tag} : connecté comme le second coach')
        go(page, '#/bilans', '.head')
        page.wait_for_timeout(400)
        check(page.locator('.draft-bar').count() == 0, f'{tag} : brouillon d\'un autre coach montré')
        check(page.evaluate(DRAFTS) == [], f'{tag} : brouillon d\'un autre coach gardé {page.evaluate(DRAFTS)}')

        # ── « Se déconnecter de cet ordinateur » : brouillon effacé ──
        bilan_editor(page)
        page.fill('#ck-name', 'Brouillon du second coach')
        wait_js(page, f"{DRAFTS}.length === 1")
        go(page, '#/reglages', '[data-action=signout]', leave='reste gardé sur cet ordinateur')
        page.click('[data-action=signout]')
        page.wait_for_selector('#login-email', timeout=20000)
        check(page.evaluate(DRAFTS) == [], f'{tag} : brouillon après « Se déconnecter » {page.evaluate(DRAFTS)}')
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        # Captures de WebKit : Playwright y injecte une feuille de style que la CSP refuse (message de la console, pas une
        # violation de la page : window.__csp, vérifié juste avant, reste vide)
        errs = [e for e in page.errors if not (engine == 'webkit' and e.startswith('Refused to apply a stylesheet'))]
        check(not errs, f'{tag} : erreurs {errs}')
    except Exception:
        os.makedirs(SHOTS, exist_ok=True)
        try:
            page.screenshot(path=os.path.join(SHOTS, f'echec-{engine}-{theme}.png'), full_page=True)
        except Exception:
            pass
        raise
    finally:
        ctx.close()


def main():
    fails = 0
    with static_server() as url, sync_playwright() as pw:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    try:
                        run_case(browser, url, engine, theme)
                        print(f'  ok    brouillons {engine} {theme}')
                    except Exception:
                        fails += 1
                        print(f'  ÉCHEC brouillons {engine} {theme}')
                        traceback.print_exc()
            finally:
                browser.close()
    print(f'Brouillons : {"tout est bon" if not fails else f"{fails} échec(s)"} (captures : {SHOTS})')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
