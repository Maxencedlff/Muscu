"""Appli web du coach : onglet « Profil » de la fiche et bilan Accueil (docs/COACH_WEB.md, « Vague B »).

Chromium et WebKit × 1440 px et 820 px (tactile) × sombre, clair, horloge figée (open_desk) : fiche de Léa remplie,
une puce enregistrée tout de suite, un texte tapé puis l'onglet changé aussitôt (rien de perdu), notes privées jamais
rendues à l'élève, « Annuler mes changements », bilan Accueil en attente ; Hugo (arrivé avant) : « Envoyer le bilan
Accueil », réponses qui remplissent les champs vides ; Mes bilans : « Envoyé à chaque nouvel élève » ; serveur sans la
fiche. CSP, aucune erreur, cibles de 44 px. Captures : ~/.local/share/mdlf/coach-b/shots/profil-*.png.
Lancer : flock -w 3600 /tmp/ppl-e2e.lock python3 tests/test_coach_web_profil.py   (`PPL_ENGINES=chromium` pour un seul moteur)
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from test_coach_web import check  # noqa: E402
from test_coach_web_v4 import wait_js, go, tap, common  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SHOTS = os.path.expanduser('~/.local/share/mdlf/coach-b/shots')

# Fiche de Léa et bilan Accueil qu'elle n'a pas encore rempli ; Hugo n'a ni fiche ni Accueil (élève d'avant)
PRE = r"""
// Après le chargement des scripts de la page (cleanCoachProfile, checkinItemsClean)
document.addEventListener('DOMContentLoaded', () => {
  const sb = window.__sb, coach = window.__coachId, lea = window.__lea, hugo = window.__students[5];
  window.__hugo = hugo;
  sb.prSet(lea, { goals: 'Sèche avant l\'été, garder la force', injuries: 'Genou gauche sensible en squat profond', gear: ['gym', 'dumbbells'],
    days: [1, 4], minutes: 60, level: 'intermediate' }, 'Préfère les messages le soir');
  const tpl = sb.prWelcome(coach);
  sb.ckRequest(coach, lea, { name: 'Accueil', items: sb.ck.templates.find(t => t.id === tpl).items, template: tpl, sentAt: Date.now() - 2 * 86400e3 });
});
"""


def errs(page):
    """Erreurs de la page, sans la feuille de style que WebKit pose pour une capture (refusée par la CSP de la page)."""
    return [e for e in page.errors if 'Refused to apply a stylesheet' not in e]


def case(browser, url, engine, w, h, touch, theme):
    tag = f'{engine} {w}px {theme}'
    ctx, page = open_desk(browser, url, width=w, height=h, theme=theme, touch=touch, v4=True, checkins=True, pre=PRE)
    try:
        go(page, '#/eleve/LEA/profil', '.pf')
        txt = page.locator('.pf').inner_text()
        check('Sèche avant l\'été' in page.locator('#pf-goals').input_value(), f'{tag} : objectifs lus')
        check('Bilan Accueil envoyé le' in txt and 'en attente' in txt, f'{tag} : Accueil en attente {txt[:200]!r}')
        check(page.locator('#pf-notes').input_value() == 'Préfère les messages le soir', f'{tag} : notes privées lues')
        check('Jamais vues par l\'élève' in txt, f'{tag} : cadenas des notes')
        check(page.locator('#pf-level-intermediate').get_attribute('aria-checked') == 'true', f'{tag} : niveau coché')
        check(page.locator('#pf-undo').is_hidden(), f'{tag} : rien à annuler à l\'ouverture')
        # Une puce : enregistrée tout de suite, un seul geste
        tap(page, '#pf-day-3', touch)
        wait_js(page, "JSON.stringify(window.__sb.pr.profiles[window.__lea].data.days) === '[1,3,4]'")
        wait_js(page, "document.getElementById('pf-status').textContent === 'Enregistré'")
        check(page.locator('#pf-day-3').get_attribute('aria-checked') == 'true', f'{tag} : puce cochée')
        check(page.locator('#pf-undo').is_visible(), f'{tag} : Annuler mes changements proposé')
        # Texte tapé puis onglet changé aussitôt : enregistré quand même
        page.fill('#pf-food', 'Lactose')
        page.fill('#pf-notes', 'Rappel : visio le 15')
        go(page, '#/eleve/LEA', '#panel-weeks')
        wait_js(page, "window.__sb.pr.profiles[window.__lea].data.food === 'Lactose' && window.__sb.pr.profiles[window.__lea].notes === 'Rappel : visio le 15'")
        # L'élève voit sa fiche, jamais les notes privées
        mine = page.evaluate("window.__sb.extraRpc.student_profile(window.__lea)")
        check(mine['data']['food'] == 'Lactose' and 'notes' not in mine and 'Rappel' not in str(mine), f'{tag} : vue de l\'élève {mine}')
        go(page, '#/eleve/LEA/profil', '.pf')
        check(page.locator('#pf-food').input_value() == 'Lactose', f'{tag} : texte gardé au retour')
        common(page, tag, theme)
        check(not page.evaluate('window.__csp || []'), f'{tag} : CSP {page.evaluate("window.__csp")}')
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f'profil-site-{engine}-{w}-{theme}.png'), full_page=True)
        # Annuler : la fiche de l'ouverture revient, enregistrée
        tap(page, '#pf-undo', touch)
        wait_js(page, "JSON.stringify(window.__sb.pr.profiles[window.__lea].data.days) === '[1,4]' && !window.__sb.pr.profiles[window.__lea].data.food")
        check(page.locator('#pf-notes').input_value() == 'Préfère les messages le soir', f'{tag} : notes rendues')
        # Hugo : pas de fiche ni d'Accueil → « Envoyer le bilan Accueil », puis ses réponses remplissent la fiche
        go(page, '#/eleve/' + page.evaluate('window.__hugo') + '/profil', '.pf')
        tap(page, '#pf-welcome', touch)
        page.wait_for_selector('.pf-wel')
        check('en attente' in page.locator('.pf-wel').inner_text(), f'{tag} : Accueil envoyé à Hugo')
        rid = page.evaluate("window.__sb.ck.requests.find(r => r.student === window.__hugo && r.template === window.__sb.pr.welcome[window.__coachId]).id")
        page.evaluate("""rid => window.__sb.ckAnswer(rid, { qprofgoal: 'Prendre 5 kg', qprofhurt: 'non', qprofgear: 'Salle et barre de traction à la maison',
          qprofdays: 'mardi, jeudi et samedi', qproftime: 75, qproflevl: 2 })""", rid)
        page.evaluate("deskPfOpen(window.__hugo, { force: true })")
        page.wait_for_selector('.pf-wel')
        check('rempli le' in page.locator('.pf-wel').inner_text(), f'{tag} : Accueil rempli')
        check(page.locator('#pf-goals').input_value() == 'Prendre 5 kg', f'{tag} : objectif repris de l\'Accueil')
        for sel in ('#pf-day-2', '#pf-day-4', '#pf-day-6', '#pf-minutes-75', '#pf-level-beginner', '#pf-gear-gym', '#pf-gear-home', '#pf-gear-pullup'):
            check(page.locator(sel).get_attribute('aria-checked') == 'true', f'{tag} : {sel} repris de l\'Accueil')
        check(page.locator('#pf-injuries').input_value() == '', f'{tag} : « non » ignoré')
        check(not errs(page), f'{tag} : erreurs {errs(page)}')
    finally:
        ctx.close()


def bilans(browser, url, engine, theme):
    tag = f'{engine} Mes bilans {theme}'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True, checkins=True, pre=PRE)
    try:
        go(page, '#/bilans', '.bl-list')
        wid = page.evaluate('window.__sb.pr.welcome[window.__coachId]')
        page.click(f'[data-ck="pick"][data-id="{wid}"]')
        page.wait_for_selector('#ck-welcome')
        check(page.locator('#ck-welcome').get_attribute('aria-checked') == 'true', f'{tag} : Accueil envoyé à chaque nouvel élève')
        check('Envoyé à chaque nouvel élève' in page.locator(f'[data-ck="pick"][data-id="{wid}"]').inner_text(), f'{tag} : ligne du modèle')
        page.screenshot(path=os.path.join(SHOTS, f'profil-bilans-{engine}-{theme}.png'))
        page.click('#ck-welcome')
        wait_js(page, 'window.__sb.pr.welcome[window.__coachId] === null')
        check(page.locator('#ck-welcome').get_attribute('aria-checked') == 'false', f'{tag} : arrêté')
        page.click('#ck-welcome')
        wait_js(page, f'window.__sb.pr.welcome[window.__coachId] === {wid!r}')
        check(not errs(page), f'{tag} : erreurs {errs(page)}')
    finally:
        ctx.close()


def missing(browser, url, engine):
    tag = f'{engine} serveur sans la fiche'
    ctx, page = open_desk(browser, url, width=1440, height=900, theme='light', v4=True, pre="window.__sb.fail.profile = 'missing';")
    try:
        go(page, '#/eleve/LEA/profil', '#panel-profile .empty')
        check('arrive bientôt' in page.locator('#panel-profile').inner_text(), f'{tag} : repli')
        go(page, '#/bilans', '.bl-list')
        check(page.locator('#ck-welcome').count() == 0, f'{tag} : pas d\'interrupteur')
        check(not errs(page), f'{tag} : erreurs {errs(page)}')
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for theme in ('dark', 'light'):
                    for w, h, touch in [(1440, 900, False), (820, 1180, True)]:
                        case(browser, url, engine, w, h, touch, theme)
                        print(f'ok  {engine} {w}px {theme}')
                    bilans(browser, url, engine, theme)
                    print(f'ok  {engine} Mes bilans {theme}')
                missing(browser, url, engine)
                print(f'ok  {engine} serveur sans la fiche')
            except Exception:
                traceback.print_exc()
                sys.exit(1)
            finally:
                browser.close()
    print('Fiche profil de l\'appli web du coach : OK')


if __name__ == '__main__':
    main()
