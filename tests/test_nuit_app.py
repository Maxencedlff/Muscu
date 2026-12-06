"""Erreurs de l'app trouvées par la chasse de la nuit du 06/12/2026, vérifiées dans le vrai navigateur (le reste est dans
tests/unit/nuit-app.mjs et tests/unit/seance-passee.mjs) :
- feuille de saisie (mensurations) : un toucher sur le fond demande avant de jeter la saisie ;
- programme collé dans « Importer un programme » : gardé quand l'app est relancée ;
- séance passée : reprise après une relance (sessionStorage vide), séries gardées quand la séance type change ;
- pseudos et libellés entiers sur iPhone SE (320 pt), texte normal et agrandi, clair et sombre : demandes d'ami,
  planning du coach, Abonnement, Compte, Mon profil, pastille « Nouveau ».

Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_nuit_app.py (ou run_all.py nuit_app).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from test_ecrans_recents import donnees, seances_lea

LOT = 'nuit_app'
R = Results(LOT)
NOW = local_ms(2026, 11, 5, 18, 30, tz=PARIS)

IMPORT_TEXT = """Lundi - Push
Développé couché 4x8 à 80 kg
Dips 3x12

Jeudi - Legs
Squat 5x5 à 100 kg, 3 min de repos
Soulevé de terre roumain 4x8"""

BIG = 'html { font-size: 28px !important; }'
LONG = 'alexandra.martinezlo'
PREP = """async ([sessions, long]) => {
    await accountSignInWith('apple', async () => 'add');
    await accountSaveProfile({ username: 'maximilien.delafont' });
    await socialEnable(true);
    const me = __sb.meId(); __sb.makeCoach(me);
    const lea = __sb.addPerson({ username: long, avatar: null, sessions });
    __sb.link(me, lea, Date.now() - 20 * 86400000);
    for (const u of ['thomas.durand', 'thomas.dubois', 'camille.lefebvre', 'camille.lefevre']) { const p = __sb.addPerson({ username: u, avatar: null }); __sb.link(me, p, Date.now() - 86400000); }
    for (const u of ['camille.lefebvre.x', 'camille.lefevre.x']) { const p = __sb.addPerson({ username: u, avatar: null }); __sb.follow(p, me, 'pending'); }
    window.__lea = lea;
    await socialRefresh(); await coachRefresh(); render();
}"""

# Éléments dont le texte dépasse de leur boîte ou de l'écran, parmi ceux visés
OVER = """sel => [...document.querySelectorAll(sel)].filter(e => e.offsetParent).map(e => {
    const r = e.getBoundingClientRect(), p = e.closest('.cell, .group, .last, .plan-gantt__row') || document.body, pr = p.getBoundingClientRect();
    return { t: e.textContent.trim().slice(0, 40), cut: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible',
      out: r.right > Math.min(innerWidth, pr.right) + 1 || r.left < Math.max(0, pr.left) - 1 };
  }).filter(x => x.cut || x.out)"""


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def hide_app(page):
    page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); }""")


def t_feuille_saisie(bench, eng, dev, theme):
    """Mensurations tapées puis toucher sur le fond : la feuille reste, une confirmation est demandée."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        page.evaluate("addMeasuresSheet(); null")
        page.wait_for_selector('.sheet .bm-in')
        page.locator('.sheet .bm-in').first.fill('81')
        # Toucher sur le voile de la feuille (coin haut, au-dessus du panneau), puis attente de la confirmation : un clic
        # aux coordonnées de la page pouvait tomber pendant l'animation d'entrée ou sur la barre d'état
        page.locator('.sheet-root .sheet__backdrop').last.click(position={'x': 20, 'y': 20})
        page.wait_for_selector('.ios-dialog__btn', timeout=5000)
        settle(page)
        acts = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check(page.locator('.sheet .bm-in').count() > 0 and 'Ignorer la saisie' in acts, f'{t} toucher à côté : confirmation demandée {acts}')
        shot(page, LOT, f'feuille-confirmation-{t}')
        tap_dialog(page, 'Continuer la saisie'); settle(page)
        R.check(page.locator('.sheet .bm-in').first.input_value() == '81', f'{t} « Continuer » : saisie gardée')
        page.click('.sheet__btn--cancel'); settle(page)
        tap_dialog(page, 'Ignorer la saisie'); settle(page)
        R.check(page.locator('.sheet .bm-in').count() == 0, f'{t} « Ignorer » : feuille fermée')
        R.check(not page.errors, f'{t} feuille : aucune erreur JS {page.errors[:2]}')


def t_import_relance(bench, eng, dev, theme):
    """Programme collé et lu, l'app part en arrière-plan puis est relancée : l'import en cours revient."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        page.evaluate("routeTo('prog-add')")
        page.click('.view.prog-add [data-action="plan-import"]'); page.wait_for_selector('#pimpText'); settle(page)
        page.fill('#pimpText', IMPORT_TEXT)
        page.click('[data-action="pimp-read"]'); page.wait_for_selector('.pimp-row'); settle(page)
        hide_app(page)
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        page.evaluate("routeTo('prog-add')")
        page.click('.view.prog-add [data-action="plan-import"]'); page.wait_for_selector('#pimpText'); settle(page)
        R.check('Soulevé de terre roumain' in page.input_value('#pimpText'), f'{t} import repris après la relance')
        R.check(not page.errors, f'{t} import : aucune erreur JS {page.errors[:2]}')


def t_seance_passee_relance(bench, eng, dev, theme):
    """Séance passée tapée, app relancée par iOS (nouvelle session web : sessionStorage vide) : la saisie revient ;
    changer de séance type garde les séries tapées."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        page.evaluate("handleAction(null, document.createElement('div'), 'go-add-session'); null")
        page.wait_for_selector('.view.add-session'); settle(page)
        cat = page.evaluate('addCat')
        first = page.locator('[data-action="add-reps"]').first
        first.fill('8')
        other = page.evaluate("sessionKeys(addProg).find(c => c !== addCat)")
        page.click(f'[data-action="add-cat"][data-cat="{other}"]'); settle(page)
        page.click(f'[data-action="add-cat"][data-cat="{cat}"]'); settle(page)
        R.check(page.locator('[data-action="add-reps"]').first.input_value() == '8', f'{t} séance type changée puis remise : série gardée')
        hide_app(page)
        page.evaluate('sessionStorage.clear()')
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        R.check(page.locator('.view.add-session').count() == 1, f'{t} relance : écran Séance passée repris')
        R.check(page.locator('[data-action="add-reps"]').first.input_value() == '8', f'{t} relance : saisie reprise')
        R.check(not page.errors, f'{t} séance passée : aucune erreur JS {page.errors[:2]}')


def t_textes_longs(bench):
    """iPhone SE (320 pt), clair et sombre, texte normal puis agrandi : rien de coupé ni hors de sa carte."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone SE']
    for theme in ('light', 'dark'):
        for big in (False, True):
            t = f'SE-{theme}{"-xl" if big else ""}'
            with bench.frozen_page(NOW, eng, 'iPhone SE', theme, locale='fr-FR') as page:
                page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
                page.add_init_script(FAKE_ACCOUNT)
                page.route(re.compile(r'^https?://(?!127\.0\.0\.1|localhost).*'), lambda route: route.abort())
                seed(page, theme, donnees(), extra={'ppl_welcome_seen': '1'}); settle(page)
                if big:
                    page.add_style_tag(content=BIG)
                    page.evaluate("window.dispatchEvent(new Event('resize'))"); settle(page)   # texte agrandi repéré (html.type-xl)
                page.evaluate(PREP, [seances_lea(), LONG]); settle(page)
                lea = page.evaluate('window.__lea')
                checks = [
                    ("navigate('coach-planning')", '.plan-gantt__name', 'planning du coach'),
                    ("navigate('subscription')", '.pay-launch-cell .cell__title', 'abonnement'),
                    ("navigate('account')", '.account-hero__name', 'compte'),
                    ("navigate('social-me')", '.last__fact', 'mon profil'),
                    ("navigate('prog-add')", '.pimp-new', 'pastille Nouveau'),
                    (f"navigate(makeRoute('coach-student', {json.dumps(lea)}))", '.cdiet__write .cell__body > span', 'écrire à l\'élève'),
                ]
                for go, sel, what in checks:
                    page.evaluate("switchTab('train', { reset: true })"); settle(page)
                    page.evaluate(go); settle(page)
                    bad = page.evaluate(OVER, sel)
                    wide = page.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                    R.check(not bad and not wide, f'{t} {what} : rien de coupé ni de débordant {bad[:3]} défilement={wide}')
                shot(page, LOT, f'textes-longs-{t}')
                R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_demandes_ami(bench):
    """Demandes d'ami de camille.lefebvre et camille.lefevre sur iPhone SE, texte normal : les deux pseudos entiers."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone SE']
    for theme in ('light', 'dark'):
        t = f'SE-{theme}'
        with bench.frozen_page(NOW, eng, 'iPhone SE', theme, locale='fr-FR') as page:
            page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
            page.add_init_script(FAKE_ACCOUNT)
            page.route(re.compile(r'^https?://(?!127\.0\.0\.1|localhost).*'), lambda route: route.abort())
            seed(page, theme, donnees(), extra={'ppl_welcome_seen': '1'}); settle(page)
            page.evaluate("""async () => {
                await accountSignInWith('apple', async () => 'add');
                await accountSaveProfile({ username: 'maximilien.delafont' });
                await socialEnable(true);
                const me = __sb.meId();
                for (const u of ['camille.lefebvre', 'camille.lefevre', 'thomas.durand', 'thomas.dumont']) { const p = __sb.addPerson({ username: u, avatar: null }); __sb.follow(p, me, 'pending'); }
                await socialRefresh(); render();
            }"""); settle(page)
            page.evaluate("switchTab('friends', { reset: true })"); settle(page)
            names = page.evaluate("""() => [...document.querySelectorAll('.social-row:has(> [data-action="social-accept"]) .social-row__name')]
                .map(e => [e.textContent.trim(), e.scrollWidth > e.clientWidth + 1])""")
            R.check(len(names) == 4 and not any(c for _, c in names), f'{t} demandes d\'ami : pseudos entiers {names}')
            R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} demandes d\'ami : pas de défilement en largeur')
            shot(page, LOT, f'demandes-ami-{t}')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


run_main(R, [t_feuille_saisie, t_import_relance, t_seance_passee_relance], once=[t_textes_longs, t_demandes_ami])
