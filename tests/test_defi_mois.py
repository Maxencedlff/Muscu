"""Défi du mois (docs/DEFIS_MOIS.md) : ligne discrète de l'accueil et carte « Défi du mois » dans Défis (Rejoindre, Pas
ce mois-ci), bilan du mois d'avant avec son badge, Rejoindre d'un toucher (un double toucher ne rejoint qu'une fois)
qui crée le défi local relié, cumul envoyé au serveur après un ajout, écran du défi (participants, part dans les temps,
classement facultatif avec le Social, badges), sans Social (le nombre seul), « Pas ce mois-ci » et Annuler, serveur
sans la migration (rien à l'écran), texte agrandi sur iPhone SE.

Horloge figée au dimanche 5 décembre 2027, 18 h 30 à Paris : le défi de décembre (« 3 000 pompes en décembre ») est
ouvert, celui de novembre est fini ; rien ne dépend du jour où le test tourne. Compte et serveur simulés
(tests/fake_account.py, tests/fake_defi_mois.py : mêmes règles que la migration). Captures :
$PPL_SCRATCH/shots/lotdefimois/ (sombre et clair).
Lancer : PPL_ONCE=1 python3 test_defi_mois.py (ou run_all.py defi_mois).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from fake_defi_mois import FAKE_DEFI_MOIS

LOT = 'defimois'
R = Results(LOT)
NOW = local_ms(2027, 12, 5, 18, 30, tz=PARIS)
# Les autres participants de décembre (comptés sans comptes réels) ; ceux du classement ont choisi d'y apparaître
CROWD = {'2027-12': {'n': 1244, 'onTime': 0.62, 'ahead': 20, 'board': [
    {'username': 'lea.fit', 'avatar': '🦊', 'total': 1180}, {'username': 'tom_run', 'avatar': '🐻', 'total': 960},
    {'username': 'sam', 'avatar': None, 'total': 610}]},
    '2027-11': {'n': 980, 'success': 0.61}}


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, opts=None):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True, **(opts or {})}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_DEFI_MOIS)
    page.add_init_script('window.__sb && (window.__sb.dm.crowd = %s);' % json.dumps(CROWD, ensure_ascii=False))
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, json.dumps(ppl_v2_today(now_ms=NOW), ensure_ascii=False), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, social=True, november=1800, fail=None):
    """Connexion Apple, pseudo, Social activé ou non ; participation de novembre (1 800 s : réussi) ; état relu."""
    page.evaluate("""async ([social, nov, fail]) => {
        await accountSignInWith('apple', async () => 'add');
        await accountSaveProfile({ username: 'max' });
        if (social) await socialEnable(true);
        if (nov !== null) __sb.dm.parts['2027-11'] = { [__sb.meId()]: { total: nov, in_board: false, at: Date.now() } };
        if (fail) __sb.fail.defiMois = fail;
        await defiMoisRefresh({ force: true });
        render();
    }""", [social, november, fail])
    settle(page)


def calls(page, fn):
    return page.evaluate('f => __sb.calls.filter(c => c[0] === "coach" && c[1] === f).map(c => JSON.parse(c[2]))', fn)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def cut_texts(page, scope):
    return page.evaluate("""s => [...document.querySelectorAll(s)].flatMap(r => [...r.querySelectorAll('*')]).filter(e => e.offsetParent && e.children.length === 0
        && e.textContent.trim() && !e.matches('input, svg, use, .sr-text') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""", scope)


def layout(page, t, name, scope):
    R.check(no_hscroll(page), f'{t} {name} : pas de défilement horizontal')
    st = small_targets(page, ', '.join(f'{s} button' for s in scope.split(', ')))
    R.check(not st, f'{t} {name} : cibles de 44 pt {st}')
    ct = cut_texts(page, scope)
    R.check(not ct, f'{t} {name} : aucun texte coupé {ct}')
    R.check(not page.errors, f'{t} {name} : aucune erreur JS {page.errors[:2]}')


def orange_fills(page, scope):
    """Éléments au fond orange (teinte de l'app) : seulement des boutons pleins."""
    return page.evaluate("""s => { const ref = document.querySelector(s + ' .btn--primary');
        if (!ref) return ['pas de bouton plein'];
        const rgb = getComputedStyle(ref).backgroundColor;
        return [...document.querySelectorAll(s + ' *')].filter(e => e.offsetParent && getComputedStyle(e).backgroundColor === rgb)
          .map(e => e.matches('.btn--primary') ? 'plein' : e.className); }""", scope)


def figure_ok(page, sel):
    return page.evaluate("""s => { const i = document.querySelector(s); return !!i && i.complete && i.naturalWidth > 0
        && i.getBoundingClientRect().width > 20 && /img\\/muscles\\//.test(i.src); }""", sel)


def t_parcours(bench):
    """Pour chaque thème, sur iPhone 13 (WebKit) puis Pixel 7 (Chromium) : de la découverte au classement."""
    for eng, dev in (('webkit', 'iPhone 13'), ('chromium', 'Pixel 7')):
        for theme in THEMES:
            parcours(bench, eng, dev, theme)


def parcours(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page)
        # Accueil : la ligne discrète, plus haut que la section Défis
        row = page.locator('.dm-row .home-cell')
        R.check(row.count() == 1, f'{t} accueil : ligne « Défi du mois »')
        R.check('3 000 pompes en décembre' in nb(row.inner_text()), f'{t} ligne : le titre ({nb(row.inner_text())!r})')
        R.check(figure_ok(page, '.dm-row img'), f'{t} ligne : le personnage aux muscles en rouge')
        above = page.evaluate("document.querySelector('.dm-row').getBoundingClientRect().top < document.querySelector('#homeDefis').getBoundingClientRect().top")
        R.check(above, f'{t} ligne au-dessus de la section Défis')
        page.locator('.dm-row').scroll_into_view_if_needed()
        shot(page, LOT, f'1-accueil-ligne-{t}')
        # Section Défis : bilan de novembre (réussi : badge), puis la carte de décembre
        page.locator('#homeDefis').scroll_into_view_if_needed()
        bilan = page.locator('.dm-card--bilan')
        R.check(bilan.count() == 1, f'{t} bilan de novembre')
        txt = nb(bilan.inner_text())
        R.check('Tu as fait 30 min sur 30 min, 61 % des participants ont réussi.' in txt, f'{t} bilan : texte ({txt!r})')
        R.check('Badge novembre' in txt and bilan.locator('.medal').count() == 1, f'{t} bilan : badge')
        card = page.locator('.defis-home .dm-card:not(.dm-card--bilan)')
        R.check(card.count() == 1, f'{t} carte du défi du mois')
        R.check('1 244 participants' in nb(card.inner_text()), f'{t} carte : participants ({nb(card.inner_text())!r})')
        R.check(figure_ok(page, '.defis-home .dm-card:not(.dm-card--bilan) img'), f'{t} carte : personnage')
        R.check(set(orange_fills(page, '.defis-home')) <= {'plein'}, f'{t} orange seulement sur les boutons pleins {orange_fills(page, ".defis-home")}')
        layout(page, t, 'section Défis', '.defis-home, .dm-row')
        shot(page, LOT, f'2-defis-carte-{t}')
        page.click('.dm-card--bilan [data-action="defi-mois-seen"]')
        settle(page)
        R.check(page.locator('.dm-card--bilan').count() == 0, f'{t} bilan vu : retiré')
        # Rejoindre : un double toucher ne rejoint qu'une fois
        page.evaluate("""() => { const b = document.querySelector('.defis-home [data-action="defi-mois-join"]'); b.click(); b.click(); }""")
        settle(page)
        page.wait_for_function("() => Object.values(data.defis || {}).some(c => c.official === '2027-12')", timeout=5000)
        R.check(len(calls(page, 'defi_mois_join')) == 1, f'{t} Rejoindre : un seul appel ({len(calls(page, "defi_mois_join"))})')
        c = page.evaluate("Object.values(data.defis).find(c => c.official === '2027-12')")
        R.check(c['name'] == 'Pompes' and c['days'] == 27 and c['goals'][0]['n'] == 112,
                f"{t} défi relié : Pompes, 27 jours, 112 par jour ({c['name']}, {c['days']}, {c['goals'][0]['n']})")
        R.check(page.locator('.dm-row').count() == 0, f'{t} rejoint : plus de ligne discrète')
        joined = page.locator('.dm-card--joined')
        R.check(joined.count() == 1 and '0 / 3 000 reps' in nb(joined.inner_text()).replace('\n', ' '), f'{t} carte rejointe : 0 / 3 000')
        R.check(page.locator(f'.defi-card[data-id="{c["id"]}"]').count() == 1, f'{t} carte du défi local, sous le défi du mois')
        # Un ajout sur le défi relié : le cumul part au serveur quelques secondes après
        page.click(f'[data-action="defi-add"][data-id="{c["id"]}"][data-n="20"]')
        page.wait_for_function("() => __sb.calls.some(c => c[1] === 'defi_mois_progress')", timeout=8000)
        sent = calls(page, 'defi_mois_progress')
        R.check(sent == [{'month': '2027-12', 'total': 20}], f'{t} cumul envoyé : 20 ({sent})')
        settle(page)
        jt = nb(page.locator('.dm-card--joined').inner_text())
        R.check('20 / 3 000' in jt, f'{t} carte : 20 / 3 000')
        R.check('Dans les temps' in jt, f'{t} rejoint le 5 : dans les temps le jour même ({jt!r})')
        layout(page, t, 'défi rejoint', '.defis-home')
        shot(page, LOT, f'3-rejoint-{t}')
        # Écran du défi du mois : participants, part dans les temps, classement, badge
        page.click('.dm-card--joined')
        page.wait_for_selector('.dm-view')
        settle(page)
        v = nb(page.inner_text('.dm-view'))
        R.check('1 245' in v and 'Dans les temps' in v, f'{t} écran : participants et part dans les temps')
        R.check(figure_ok(page, '.dm-hero img'), f'{t} écran : personnage en tête')
        R.check(page.locator('.dm-rank').count() == 3, f'{t} classement : les 3 qui l\'ont choisi ({page.locator(".dm-rank").count()})')
        R.check('Novembre 2027' in v, f'{t} badges : novembre')
        layout(page, t, 'écran', '.dm-view')
        shot(page, LOT, f'4-ecran-{t}')
        page.click('[data-action="defi-mois-board"]')
        page.wait_for_function("() => document.querySelector('[data-action=\"defi-mois-board\"]')?.getAttribute('aria-checked') === 'true'", timeout=5000)
        R.check(page.locator('.dm-rank--me').count() == 1, f'{t} classement : moi, une fois choisi')
        R.check(calls(page, 'defi_mois_board') == [{'month': '2027-12', 'on_board': True}], f'{t} classement : un appel')
        page.locator('.dm-rank').first.scroll_into_view_if_needed()
        shot(page, LOT, f'5-classement-{t}')
        # Une ligne d'un autre : Signaler (motif) ou Bloquer (règle 1.2 d'Apple)
        page.click('[data-action="defi-mois-rank"][data-user="tom_run"]')
        settle(page)
        tap_dialog(page, 'Signaler')
        tap_dialog(page, 'Spam ou publicité')
        page.wait_for_function("() => (__sb.dm.reports || []).length === 1", timeout=5000)
        R.check(page.evaluate('__sb.dm.reports[0].username') == 'tom_run', f'{t} signalement : tom_run')
        page.click('[data-action="defi-mois-rank"][data-user="sam"]')
        settle(page)
        tap_dialog(page, 'Bloquer')
        tap_dialog(page, 'Bloquer')
        page.wait_for_function("() => !document.querySelector('[data-action=\"defi-mois-rank\"][data-user=\"sam\"]')", timeout=5000)
        R.check(page.locator('.dm-rank').count() == 3, f'{t} bloqué : retiré du classement')
        R.check(not page.errors, f'{t} signaler et bloquer : aucune erreur JS {page.errors[:2]}')


def nb(v):
    return (v or '').replace(' ', ' ').replace(' ', ' ')


def t_sans_social_et_refus(bench):
    """Sans Social : le nombre et la part, jamais le classement. « Pas ce mois-ci » : la carte se replie, Annuler la
    remet. Serveur sans la migration : rien à l'écran, aucune erreur."""
    eng, dev = 'webkit', 'iPhone 13'
    for theme in THEMES:
        t = tag(dev, theme)
        with bench.frozen_page(NOW, eng, dev, theme) as page:
            open_app(page, theme)
            signin(page, social=False, november=None)
            R.check(page.locator('.dm-card--bilan').count() == 0, f'{t} sans participation en novembre : pas de bilan')
            page.locator('#homeDefis').scroll_into_view_if_needed()
            page.click('.defis-home [data-action="defi-mois-skip"]')
            settle(page)
            R.check(page.locator('.dm-row').count() == 0, f'{t} Pas ce mois-ci : plus de ligne discrète')
            R.check(page.locator('.defis-home .dm-cell').count() == 1, f'{t} Pas ce mois-ci : une ligne dans Défis')
            shot(page, LOT, f'6-pas-ce-mois-{t}')
            page.locator('.toast [data-action], .toast button').first.click()
            settle(page)
            R.check(page.locator('.defis-home [data-action="defi-mois-join"]').count() == 1, f'{t} Annuler : la carte revient')
            page.click('.defis-home [data-action="defi-mois-join"]')
            page.wait_for_function("() => Object.values(data.defis || {}).some(c => c.official === '2027-12')", timeout=5000)
            page.click('.dm-card--joined')
            page.wait_for_selector('.dm-view')
            settle(page)
            R.check(page.locator('.dm-rank').count() == 0 and page.locator('[data-action="defi-mois-board"]').count() == 0,
                    f'{t} sans Social : pas de classement')
            R.check('activé le Social' in nb(page.inner_text('.dm-view')), f'{t} sans Social : la raison')
            layout(page, t, 'écran sans Social', '.dm-view')
            page.locator('.dm-view .group-foot').first.scroll_into_view_if_needed()
            shot(page, LOT, f'7-sans-social-{t}')
        with bench.frozen_page(NOW, eng, dev, theme) as page:
            open_app(page, theme)
            signin(page, fail='missing')
            R.check(page.locator('.dm-row, .dm-card').count() == 0, f'{t} serveur sans la migration : rien')
            R.check(not page.errors, f'{t} serveur sans la migration : aucune erreur JS {page.errors[:2]}')


def t_texte_agrandi(bench):
    """iPhone SE, texte agrandi : la carte et ses boutons tiennent, rien n'est coupé."""
    for theme in THEMES:
        t = tag('iPhone SE', theme) + '-xl'
        with bench.frozen_page(NOW, 'webkit', 'iPhone SE', theme) as page:
            open_app(page, theme)
            signin(page, november=None)
            page.add_style_tag(content='html { font-size: 33px !important; }')
            page.evaluate("window.dispatchEvent(new Event('resize'))")
            settle(page)
            page.locator('#homeDefis').scroll_into_view_if_needed()
            layout(page, t, 'section Défis', '.defis-home, .dm-row')
            page.locator('.defis-home [data-action="defi-mois-skip"]').scroll_into_view_if_needed()
            shot(page, LOT, f'8-texte-agrandi-{t}')


if __name__ == '__main__':
    run_main(R, [], once=[t_parcours, t_sans_social_et_refus, t_texte_agrandi])
