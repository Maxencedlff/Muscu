"""Appli web du coach : message à un élève et commentaire de séance tapés pas envoyés, gardés quand l'onglet est rechargé
(campagne du 07/12 : perdus, ms.drafts n'allait dans le stockage qu'à l'expiration de la session). Chromium et WebKit,
sombre et clair.

    python3 tests/test_coach_web_textes.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_textes.py

Message tapé, onglet rechargé (sortie acceptée) : rendu dans le champ ; envoyé : plus rien de gardé. Commentaire de
séance tapé, onglet rechargé : rouvert avec son texte ; enregistré : plus rien. Message tapé puis « Se déconnecter de cet
ordinateur » : effacé. Faux Supabase de tests/fake_account.py (aucun réseau). Un navigateur à la fois, sans fenêtre.
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from test_coach_web import check  # noqa: E402
from test_coach_web_v4 import wait_js  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
THEMES = ('dark', 'light')
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-textes')
KEPT = "Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter(k => /^mdlf_coach_web_draft:[^:]+:(chat|note):/.test(k))"


def accept(d):
    try:
        d.accept()
    except Exception:
        pass   # déjà traitée par Playwright (beforeunload sans fenêtre)


def shot(page, name):
    """Capture ; la feuille en ligne que WebKit pose pour la capture (refusée par la CSP du site) n'est pas une erreur."""
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))
    page.wait_for_timeout(150)
    page.errors[:] = [e for e in page.errors if 'Refused to apply a stylesheet' not in e]


def stable_eval(page, expr):
    """page.evaluate qui recommence si la page change sous lui (rechargement en cours)."""
    for _ in range(50):
        try:
            return page.evaluate(expr)
        except Exception as e:
            if 'context was destroyed' not in str(e):
                raise
            page.wait_for_timeout(100)
    return page.evaluate(expr)


def reopen(page):
    """Onglet rechargé ; la fenêtre « Quitter le site ? » acceptée, comme un coach qui ferme l'onglet."""
    page.reload()
    page.wait_for_selector('.nav-i', timeout=30000)
    wait_js(page, "typeof view !== 'undefined' && !!view.dash && !!desk.user")


def go(page, h, wait):
    page.evaluate(f"location.hash = {h!r}.replace('LEA', window.__lea)")
    page.wait_for_selector(wait)


def case(browser, url, eng, theme):
    t = f'{eng} {theme}'
    ctx, page = open_desk(browser, url, width=1280, theme=theme, v4=True, checkins=True, fake_opts={'restore': True})
    page.on('dialog', accept)
    try:
        # Message tapé, jamais envoyé, onglet rechargé
        go(page, '#/messages/LEA', '#chat-in')
        page.fill('#chat-in', 'Pense à ta pesée demain matin')
        reopen(page)
        go(page, '#/messages/LEA', '#chat-in')
        v = page.input_value('#chat-in')
        check(v == 'Pense à ta pesée demain matin', f'{t} : message gardé au rechargement ({v!r})')
        shot(page, f'message-repris-{eng}-{theme}')
        page.click('[data-ms=send]')
        wait_js(page, "window.__sb.co.msgs.some(m => (m.body || m.text) === 'Pense à ta pesée demain matin')")
        wait_js(page, f"{KEPT}.length === 0")
        reopen(page)
        go(page, '#/messages/LEA', '#chat-in')
        check(page.input_value('#chat-in') == '', f'{t} : message envoyé, champ vide au rechargement')

        # Commentaire de séance tapé, onglet rechargé
        page.wait_for_selector('[data-ms=note-open]')
        page.locator('[data-ms=note-open]').last.click()
        page.fill('#note-in', 'Belle progression sur le squat')
        reopen(page)
        go(page, '#/messages/LEA', '#chat-in')
        page.wait_for_selector('#note-in')
        v = page.input_value('#note-in')
        check(v == 'Belle progression sur le squat', f'{t} : commentaire de séance gardé au rechargement ({v!r})')
        shot(page, f'commentaire-repris-{eng}-{theme}')
        page.click('[data-ms=note-save]')
        page.wait_for_selector('#note-in', state='detached')
        wait_js(page, f"{KEPT}.length === 0")

        # « Se déconnecter de cet ordinateur » : rien ne reste
        page.fill('#chat-in', 'Brouillon à oublier')
        wait_js(page, f"{KEPT}.length === 1")
        page.evaluate("deskEndSession({ forget: true })")
        # La déconnexion recharge la page : relu une fois l'écran de connexion en place, après le rechargement
        for _ in range(300):
            if stable_eval(page, "typeof desk !== 'undefined' && !desk.user && !!document.getElementById('login-email') && document.readyState === 'complete'"):
                break
            page.wait_for_timeout(100)
        check(stable_eval(page, KEPT) == [], f'{t} : textes effacés à la déconnexion voulue')
        check(not page.errors, f'{t} : erreurs de page {page.errors[:3]}')
        print(f'  ok    {t}', flush=True)
    except Exception:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f'echec-{eng}-{theme}.png'), full_page=True)
        raise
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for eng in ENGINES:
            b = launch(pw, eng)
            try:
                for th in THEMES:
                    case(b, url, eng, th)
            finally:
                b.close()
    print(f'\nTextes du coach gardés au rechargement : OK ({", ".join(ENGINES)})')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
