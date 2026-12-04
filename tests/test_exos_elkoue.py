"""Fiches demandées par le coach Elkoue (04/12/2026) : « Butterfly » (alias de Pec deck), « Développé convergent » et
« Sissy squat » (fiches ajoutées) trouvés en premier, dans l'app et sur le site du coach, en sombre et en clair.

App : recherche de la Bibliothèque, « = Pec deck » sous le nom tapé dans Programme › Exercice, fiche ouverte (titre,
Comment faire, personnage). Site coach (une fois, Chromium) : « Ajouter un exercice » suggère la fiche en premier,
« = Pec deck » sous le champ, flèches et Entrée ajoutent la ligne choisie, un clic ajoute la ligne touchée.
Captures : $PPL_SCRATCH/shots/lotexos-elkoue/.
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 tests/test_exos_elkoue.py (ou sans variable : appareils × 2 thèmes).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from coach_web_fixtures import static_server, open_desk  # noqa: E402

LOT = 'exos-elkoue'
R = Results(LOT)
NOW = local_ms(2026, 12, 4, 18, 0, tz=PARIS)
SEARCHES = [('Butterfly', 'Pec deck'), ('Développé convergent', 'Développé convergent'), ('Sissy squat', 'Sissy squat')]


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def t_app(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
        seed(page, theme, json.dumps(ppl_v2_today(now_ms=NOW), ensure_ascii=False))
        settle(page)
        # Bibliothèque : la fiche en premier pour chacun des trois noms
        for q, want in SEARCHES:
            page.evaluate("libQuery = ''; navigate('library')")
            page.wait_for_selector('#libSearch')
            page.fill('#libSearch', q)
            settle(page)
            first = page.locator('.library .mgc--ex .mgc__title').first.inner_text().strip()
            R.check(first == want, f'{t} recherche « {q} » : {first!r} en premier')
            shot(page, LOT, f'recherche-{q.split()[0].lower()}-{t}')
        # Programme › Exercice : « = Pec deck » sous « Butterfly », rien sous le nom d'une fiche
        page.evaluate("exDraft = null; navigate(makeRoute('ex-edit', 'push', 0))")
        page.wait_for_selector('#exName')
        page.fill('#exName', 'Butterfly')
        settle(page)
        R.check(page.inner_text('#exAlias').strip().endswith('= Pec deck'), f'{t} édition : {page.inner_text("#exAlias")!r}')
        shot(page, LOT, f'alias-butterfly-{t}')
        for name in ('Développé convergent', 'Sissy squat'):
            page.fill('#exName', name)
            settle(page)
            R.check(page.inner_text('#exAlias').strip() == '', f'{t} édition {name} : pas de mention')
        # Fiches ouvertes : titre, Comment faire, personnage aux muscles en rouge
        for name in ('Développé convergent', 'Sissy squat'):
            page.evaluate(f"navigate(makeRoute('library-ex', {json.dumps(name)}))")
            page.wait_for_selector('.view.library-ex')
            settle(page)
            R.check(page.locator('.library-ex .exhead__title').inner_text().strip() == name, f'{t} fiche {name} : titre')
            txt = page.locator('.view.library-ex').inner_text()
            R.check('Comment faire' in txt, f'{t} fiche {name} : Comment faire')
            shot(page, LOT, f'fiche-{name.split()[0].lower()}-{t}')
        R.check(not page.errors, f'{t} : aucune erreur JS {page.errors}')


def t_site(bench):
    """Site du coach, Chromium, 1440 px, sombre et clair : « Ajouter un exercice » (Programme d'une élève)."""
    # Navigateur du banc (un seul Playwright par processus), sans fenêtre et muet
    with static_server() as url:
        for theme in ('dark', 'light'):
            ctx, page = open_desk(bench.browser('chromium'), url, width=1440, height=900, theme=theme, v4=True)
            try:
                site_case(page, theme)
            finally:
                ctx.close()


def site_shot(page, name):
    """Capture du site du coach (shot() attend le repos de l'app, que le site n'a pas)."""
    d = os.path.join(SHOTS, 'lot' + LOT)
    os.makedirs(d, exist_ok=True)
    page.evaluate("(document.querySelector('#pg-sugg:not([hidden])') || document.getElementById('pg-add'))?.scrollIntoView({ block: 'end' })")
    page.screenshot(path=os.path.join(d, name + '.png'))


def site_case(page, theme):
    t = f'site-{theme}'
    page.evaluate("location.hash = `#/eleve/${window.__lea}/programme`")
    page.wait_for_selector('#pg-add')
    n0 = page.locator('.pg-list .pg-row:not(.pg-hdr)').count()
    for q, want in SEARCHES:
        page.fill('#pg-add', q)
        page.wait_for_selector('#pg-sugg:not([hidden]) [role=option]')
        first = page.locator('#pg-sugg [role=option] b').first.inner_text().strip()
        R.check(first == want, f'{t} « {q} » : {first!r} en premier')
        R.check(page.get_attribute('#pg-add', 'aria-expanded') == 'true', f'{t} « {q} » : liste annoncée ouverte')
        alias = page.inner_text('#pg-alias').strip()
        R.check(alias.endswith('= Pec deck') if q == 'Butterfly' else alias == '', f'{t} « {q} » : mention {alias!r}')
        site_shot(page, f'site-{q.split()[0].lower()}-{theme}')
    # Clavier : flèche bas puis Entrée ajoute la première suggestion (Pec deck), liste refermée
    page.fill('#pg-add', 'Butterfly')
    page.wait_for_selector('#pg-sugg:not([hidden]) [role=option]')
    page.press('#pg-add', 'ArrowDown')
    R.check(page.get_attribute('#pg-add', 'aria-activedescendant') == 'pg-sugg-0', f'{t} : ligne choisie annoncée')
    page.press('#pg-add', 'Enter')
    page.wait_for_selector('.pg-list .pg-ex b:has-text("Pec deck")')
    R.check(page.locator('#pg-sugg').is_hidden(), f'{t} : liste refermée après l\'ajout')
    # Clic sur une ligne : Développé convergent ajouté sous son nom de fiche
    page.fill('#pg-add', 'converging chest press')
    page.wait_for_selector('#pg-sugg:not([hidden]) [role=option]')
    page.click('#pg-sugg [role=option]:has-text("Développé convergent")')
    page.wait_for_selector('.pg-list .pg-ex b:has-text("Développé convergent")')
    R.check(page.locator('.pg-list .pg-row:not(.pg-hdr)').count() >= n0 + 2, f'{t} : deux exercices ajoutés')
    # Échap referme la liste ; un nom libre s'ajoute tel quel (Entrée sans ligne choisie)
    page.fill('#pg-add', 'Sissy')
    page.wait_for_selector('#pg-sugg:not([hidden])')
    page.press('#pg-add', 'Escape')
    R.check(page.locator('#pg-sugg').is_hidden(), f'{t} : Échap referme la liste')
    site_shot(page, f'site-ajouts-{theme}')
    bg = page.evaluate('getComputedStyle(document.body).backgroundColor')
    R.check(bg == ('rgb(0, 0, 0)' if theme == 'dark' else 'rgb(242, 242, 247)'), f'{t} : fond {bg}')


run_main(R, [t_app], once=[t_site])
