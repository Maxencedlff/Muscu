"""Site du coach : « Vérification des coachs » (#/verification, docs/COACHS_V2.md, « 1. Vérification »), dans Chromium et
WebKit, à 1440 px et 820 px (tablette, tactile), en sombre et en clair, horloge figée (mardi 24 novembre 2026, 15 h).

    python3 tests/test_coach_web_verification.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_verification.py

Parcours : un coach qui n'est pas administrateur ne voit ni l'entrée ni l'écran ; l'administrateur voit les demandes
(pièces, lien de la fiche officielle sur le site du ministère, sans aucune lecture automatique), valide en un geste (e-mail
au coach), refuse avec un motif tout fait ou écrit (e-mail avec le motif), voit les décisions récentes et renvoie un
e-mail qui n'était pas parti. Faux Supabase (tests/fake_account.py, tests/fake_coachs_v2.py) : aucun réseau, adresses en
exemple.test. Captures : $PPL_SCRATCH/shots/coach-web-verification/.
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from test_coach_web import check, no_hscroll, small_targets  # noqa: E402
from fake_coachs_v2 import FAKE_COACHS_V2  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-verification')
SIZES = [(1440, 900, False), (820, 1180, True)]   # le site vise 768 à 1920 px (docs/COACH_WEB.md)

# Deux demandes en attente (Lucie : numéro du portail EAPS ; Paul : autre forme), le coach du site administrateur
SETUP = FAKE_COACHS_V2 + r"""
(() => {
  const sb = window.__sb, co = sb.co;
  const mk = (u, av, mail, card, name, dip, minutes) => { const id = sb.addPerson({ username: u, avatar: av }); sb.users[id].email = mail;
    co.requests[id] = { status: 'pending', card_name: name, card_number: card, diploma: dip, reason: null, created_at: new Date(Date.now() - minutes * 60000).toISOString(), decided_at: null };
    return id; };
  window.__lucie = mk('lucie.coach', '🦁', 'lucie@exemple.test', '06912ED0123', 'Lucie Martin', 'BPJEPS', 90);
  window.__paul = mk('paul.fit', '🦊', 'paul@exemple.test', 'AB123456', 'Paul Durand', 'Licence STAPS', 30);
  if (!window.__notAdmin) sb.makeAdmin(window.__coachId);
})();
"""


def shot(page, name):
    """Capture pleine page. WebKit y applique une feuille de style de Playwright que la CSP refuse (« Refused to apply a
    stylesheet », style-src-elem inline) : ces lignes nées de la capture seule sont retirées des erreurs de la page."""
    n = len(page.errors)
    page.screenshot(path=os.path.join(SHOTS, name), full_page=True)
    page.errors[n:] = [e for e in page.errors[n:] if not e.startswith('Refused to apply a stylesheet')]
    page.evaluate("window.__csp = window.__csp.filter(v => v !== 'style-src-elem inline')")


def journey(browser, url, engine, w, h, touch, theme):
    tag = f'{engine} {w}px {theme}'
    os.makedirs(SHOTS, exist_ok=True)
    # Coach ordinaire : ni entrée, ni écran
    ctx, page = open_desk(browser, url, width=w, height=h, theme=theme, touch=touch, pre='window.__notAdmin = true;' + SETUP)
    try:
        check(page.locator('a[href="#/verification"]').count() == 0, f'{tag} : entrée cachée à un coach ordinaire')
        page.evaluate("location.hash = '#/verification'")
        page.wait_for_selector('text=réservé à l\'équipe')
        check('Lucie' not in page.inner_text('#app'), f'{tag} : aucune pièce montrée à un coach ordinaire')
    finally:
        ctx.close()
    ctx, page = open_desk(browser, url, width=w, height=h, theme=theme, touch=touch, pre=SETUP)
    try:
        page.wait_for_selector('a[href="#/verification"]', state='attached')
        page.evaluate("location.hash = '#/verification'")
        page.wait_for_selector('.vf-card')
        txt = page.inner_text('#app')
        check('2 demandes en attente' in txt, f'{tag} : compte des demandes')
        names = page.locator('.vf-card b').all_inner_texts()
        check(names == ['lucie.coach', 'paul.fit'], f'{tag} : la plus ancienne d\'abord ({names})')
        check('Lucie Martin' in txt and '06912ED0123' in txt and 'BPJEPS' in txt, f'{tag} : pièces de la demande')
        links = page.eval_on_selector_all('.vf-card a.row', 'l => l.map(a => [a.href, a.target, a.rel])')
        check(links[0] == ['https://recherche-educateur.sports.gouv.fr/CartePro/06912ED0123', '_blank', 'noopener noreferrer']
              and links[1][0] == 'https://recherche-educateur.sports.gouv.fr/', f'{tag} : liens de la fiche officielle {links}')
        no_hscroll(page, f'{tag} file')
        small = small_targets(page)
        check(not small, f'{tag} : cibles trop petites {small}')
        shot(page, f'1-file-{engine}-{w}-{theme}.png')
        # Valider Lucie : confirmation, e-mail parti
        page.click('[data-action="vf-approve"]')
        page.click('dialog.confirm [data-cf="yes"]')
        page.wait_for_function("() => document.querySelectorAll('.vf-card').length === 1")
        check(page.evaluate("!!__sb.co.coachAt[window.__lucie] && __sb.cv.mails.length === 1 && __sb.cv.mails[0].to === 'lucie@exemple.test'"),
              f'{tag} : Lucie validée, e-mail envoyé')
        check('Validé, e-mail envoyé au coach' in page.inner_text('#toast'), f'{tag} : annonce de la validation')
        # Refuser Paul : motif obligatoire, motif tout fait, e-mail avec le motif (Resend refuse d'abord)
        page.evaluate("__sb.fail.mail = 'send'")
        page.click('[data-action="vf-reject-open"]')
        page.wait_for_selector('.vf-reject textarea')
        page.click('[data-action="vf-reject"]')
        check('Écris un motif' in page.inner_text('#toast') and page.evaluate("__sb.co.requests[window.__paul].status") == 'pending', f'{tag} : refus sans motif bloqué')
        page.click('[data-action="vf-reason"][data-i="0"]')
        check(page.input_value('.vf-reject textarea') == 'Carte introuvable sur le site du ministère des Sports.', f'{tag} : motif tout fait recopié')
        shot(page, f'2-refus-{engine}-{w}-{theme}.png')
        page.click('[data-action="vf-reject"]')
        page.wait_for_selector('[data-action="vf-mail"]')
        check(page.evaluate("__sb.co.requests[window.__paul].status === 'rejected' && __sb.co.requests[window.__paul].reason.startsWith('Carte introuvable')"),
              f'{tag} : Paul refusé avec le motif')
        check('e-mail pas parti' in page.inner_text('#toast'), f'{tag} : e-mail raté annoncé')
        txt = page.inner_text('#app')
        check('Aucune demande en attente' in txt and 'Validé le' in txt and 'Refusé le' in txt and 'E-mail envoyé' in txt, f'{tag} : décisions récentes')
        shot(page, f'3-decisions-{engine}-{w}-{theme}.png')
        # Renvoyer l'e-mail
        page.evaluate("__sb.fail.mail = null")
        page.click('[data-action="vf-mail"]')
        page.wait_for_function("() => document.querySelectorAll('[data-action=\"vf-mail\"]').length === 0")
        check(page.evaluate("__sb.cv.mails.length === 2 && __sb.cv.mails[1].status === 'rejected'"), f'{tag} : e-mail du refus renvoyé')
        no_hscroll(page, f'{tag} décisions')
        check(not [e for e in page.errors if 'favicon' not in e], f'{tag} : erreurs {page.errors}')
        check(not page.evaluate('window.__csp'), f'{tag} : CSP {page.evaluate("window.__csp")}')
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    for w, h, touch in SIZES:
                        journey(browser, url, engine, w, h, touch, theme)
                        print(f'ok  {engine} {w}px {theme}', flush=True)
            except Exception:
                traceback.print_exc()
                sys.exit(1)
            finally:
                browser.close()
    print('Vérification des coachs (site du coach) : OK')


if __name__ == '__main__':
    main()
