"""Visite de l'accueil et mini-visites des parties (js/features/tour.js, logique dans js/data/tour.js ; tests unitaires :
tests/unit/tour.mjs).

Première arrivée sur l'accueil après les questions : voile, trou sur le vrai élément, bulle « Étape 1 sur 6 » ;
« Passer », « Suivant » jusqu'à « C'est parti », ne revient pas au lancement suivant, « Revoir la visite » dans
Réglages › Aide, étape sautée quand son élément manque, rotation, réduire les animations, utilisateur existant
(aucune visite), texte agrandi AX33 sur iPhone SE. Mini-visites à la première ouverture d'une partie : séance, bilan
(partage), nutrition, import, fiche défi, Mon coach (compte et coach factices) ; vues une fois, revues avec Revoir la
visite ; un ancien utilisateur les voit sans revoir la visite de l'accueil ni celle de la séance. Sombre et clair.
Captures : PPL_TUTO_SHOTS (par défaut ~/.local/share/mdlf/panel/tuto/t1/), iPhone 13 et iPhone SE seulement.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'tuto'
R = Results(LOT)
SHOT_DIR = os.environ.get('PPL_TUTO_SHOTS', os.path.expanduser('~/.local/share/mdlf/panel/tuto/t1'))
SHOT_DEVICES = ('iPhone 13', 'iPhone SE')
AX33 = """(() => { const st = document.createElement('style'); st.textContent = 'html { font: 33px -apple-system, system-ui, sans-serif !important; }';
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st)); })()"""
TITLES = ['Démarrer', 'Au programme', 'Nutrition', 'Défis', 'Progrès', 'Programme']


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def tshot(page, dev, name):
    if dev not in SHOT_DEVICES:
        return
    os.makedirs(SHOT_DIR, exist_ok=True)
    settle(page)
    page.wait_for_timeout(300)   # fin du glissement du trou et de la bulle
    page.screenshot(path=os.path.join(SHOT_DIR, name.replace(' ', '_').replace('+', 'plus') + '.png'))


def onboard(page, theme):
    """Nouvel utilisateur : les trois questions puis « Commencer » ; la visite s'ouvre sur l'accueil."""
    seed(page, theme, None, tips=True)
    page.evaluate("checkTypeSize()")   # texte agrandi posé après le chargement (AX33) : relu comme au changement d'iOS
    page.wait_for_selector('.onb__page--place')
    for sel in ('[data-action="onb-place"][data-val="salle"]', '[data-action="onb-freq"][data-val="3"]',
                '[data-action="onb-level"][data-val="confirme"]', '[data-action="onb-start"]'):
        page.click(sel)
        settle(page)
    page.wait_for_selector('.tour .tour__head', timeout=8000)
    settle(page)
    page.wait_for_timeout(300)


STATE = """() => {
  const q = s => document.querySelector(s), r = el => { const b = el.getBoundingClientRect(); return { top: b.top, left: b.left, bottom: b.bottom, right: b.right, width: b.width, height: b.height }; };
  const tour = q('.tour');
  if (!tour) return null;
  const step = tour__steps();
  return {
    count: q('.tour__count')?.textContent, title: q('.tour__title')?.textContent, text: q('.tour__text')?.textContent,
    next: q('.tour__next')?.textContent, focus: document.activeElement?.id,
    hole: r(q('.tour__hole')), bubble: r(q('.tour__bubble')), skip: r(q('.tour__skip')), nextBox: r(q('.tour__next')),
    target: step ? r(step) : null, vw: innerWidth, vh: innerHeight,
    inert: document.getElementById('app').inert, modal: tour.getAttribute('aria-modal'),
    labelled: q('#' + tour.getAttribute('aria-labelledby'))?.textContent,
    overflow: [...tour.querySelectorAll('.tour__title, .tour__text, .tour__count, button')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
    seen: data.tour ?? null,
    hit: hitTarget(step),
  };
  // Le cadre montre bien la cible : au centre de la partie découpée de l'élément, sous le voile, c'est lui (ou un de ses
  // enfants) qu'on toucherait, pas un voisin de la liste
  function hitTarget(el) {
    if (!el) return null;
    const b = el.getBoundingClientRect(), h = q('.tour__hole').getBoundingClientRect();
    const top = Math.max(b.top, h.top), bottom = Math.min(b.bottom, h.bottom), left = Math.max(b.left, h.left), right = Math.min(b.right, h.right);
    if (bottom - top < 4 || right - left < 4) return false;
    // Le reste de la page est inerte sous la visite (hors du test de toucher) : levé le temps de la mesure, synchrone
    const inert = [...document.querySelectorAll('[inert]')];
    inert.forEach(e => { e.inert = false; });
    const under = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).filter(e => !tour.contains(e));
    inert.forEach(e => { e.inert = true; });
    return !!under[0] && (under[0] === el || el.contains(under[0]));
  }
  function tour__steps() { const s = tour_cur(); return s ? document.querySelector(s.sel) : null; }
  function tour_cur() { return window.tourCurrent ? tourCurrent() : null; }
}"""


def state(page):
    page.evaluate("window.tourCurrent = () => tour.root ? tour.steps[tour.i] : null")
    return page.evaluate(STATE)


def inside(a, b, tol=1.5):
    """a contenu dans b (rectangles)"""
    return a['top'] >= b['top'] - tol and a['left'] >= b['left'] - tol and a['bottom'] <= b['bottom'] + tol and a['right'] <= b['right'] + tol


def overlaps(a, b):
    return not (a['bottom'] <= b['top'] or a['top'] >= b['bottom'] or a['right'] <= b['left'] or a['left'] >= b['right'])


def check_step(t, st, i, n, title):
    """title None : libellé lu sur l'élément lui-même (nom d'un exercice, « +10 ») ; une seule étape : pas de compteur."""
    view = {'top': 0, 'left': 0, 'bottom': st['vh'], 'right': st['vw']}
    count = f'Étape {i} sur {n}' if n > 1 else None
    R.check(st['count'] == count and (st['title'] == title if title else bool(st['title'])),
            f'{t} étape {i} : « {st["count"]} », « {st["title"]} » (attendu {title})')
    R.check(st['focus'] == 'tourTitle' and st['modal'] == 'true' and st['inert'] is True
            and st['labelled'].startswith(count or st['title']), f'{t} étape {i} : VoiceOver sur la bulle, app inerte dessous')
    R.check(st['target'] is not None and st['target']['top'] >= -1 and st['target']['top'] < st['vh'], f'{t} étape {i} : élément dans l\'écran')
    # Le trou couvre l'élément (rogné seulement s'il est plus haut que la place laissée par la bulle)
    tgt = st['target']
    vis = {**tgt, 'bottom': min(tgt['bottom'], st['hole']['bottom'])}
    R.check(inside(vis, st['hole'], 2) and st['hole']['height'] >= 40, f'{t} étape {i} : trou sur l\'élément')
    R.check(st['hit'] is True, f'{t} étape {i} : la cible « {st["title"]} » est bien sous le cadre')
    R.check(inside(st['bubble'], view) and not overlaps(st['bubble'], st['hole']), f'{t} étape {i} : bulle dans l\'écran, à côté du trou')
    keys = ('skip', 'nextBox') if n > 1 else ('nextBox',)
    for k in keys:
        R.check(inside(st[k], view) and st[k]['height'] >= 44 and st[k]['width'] >= 44, f'{t} étape {i} : {k} visible, 44 pt')
    R.check(not st['overflow'], f'{t} étape {i} : rien de coupé {st["overflow"]}')
    R.check(len(st['text']) <= 120 and '!' not in st['text'], f'{t} étape {i} : texte court et sobre ({len(st["text"])} signes)')


def walk(page, t, dev, name, titles, last='Compris'):
    """Parcourt une visite ouverte jusqu'au bout : chaque étape vérifiée et capturée, puis fermée et l'app utilisable."""
    page.wait_for_selector('.tour .tour__head', timeout=8000)
    settle(page)
    page.wait_for_timeout(300)
    n = len(titles)
    for i, title in enumerate(titles, 1):
        st = state(page)
        check_step(t, st, i, n, title)
        R.check(st['next'] == (last if i == n else 'Suivant'), f'{t} {name} étape {i} : bouton « {st["next"]} »')
        tshot(page, dev, f'{name}-{i}-{t}')
        page.click('.tour [data-action="tour-next"]')
        settle(page)
        if i < n:
            page.wait_for_function(f"document.querySelector('.tour__count')?.textContent === 'Étape {i + 1} sur {n}'")
    R.check(page.locator('.tour').count() == 0 and page.evaluate("document.getElementById('app').inert") is False,
            f'{t} {name} : fermée, app utilisable')


def no_bubble(page, wait=1200):
    page.wait_for_timeout(wait)
    return page.locator('.tour').count() == 0


def t_parcours(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        onboard(page, theme)
        st = state(page)
        n = len(TITLES)
        R.check(st['seen'] == 'seen', f'{t} visite notée vue dès l\'ouverture')
        for i, title in enumerate(TITLES, 1):
            st = state(page)
            check_step(t, st, i, n, title)
            R.check(st['next'] == ('C\'est parti' if i == n else 'Suivant'), f'{t} étape {i} : bouton « {st["next"]} »')
            tshot(page, dev, f'{i}-{title.lower().replace(" ", "-")}-{t}')
            if i < n:
                page.click('.tour [data-action="tour-next"]')
                settle(page)
                page.wait_for_function(f"document.querySelector('.tour__count')?.textContent === 'Étape {i + 1} sur {n}'")
        page.click('.tour [data-action="tour-next"]')
        settle(page)
        R.check(page.locator('.tour').count() == 0 and page.evaluate("document.getElementById('app').inert") is False,
                f'{t} « C\'est parti » : visite fermée, app utilisable')
        R.check(page.evaluate('data.tour') == 'seen' and ls(page, 'ppl_v2') and '"tour":"seen"' in ls(page, 'ppl_v2'),
                f'{t} mémorisée sur l\'appareil (ppl_v2)')

        # Ne revient pas : relance de l'app
        page.reload()
        page.wait_for_selector('#app > *')
        page.wait_for_timeout(1500)
        R.check(page.locator('.tour').count() == 0, f'{t} relance : pas de visite')

        # Réglages › Aide › Revoir la visite : accueil, étape 1
        page.evaluate("navigate('settings')")
        page.wait_for_selector('.view.settings-view')
        cell = page.locator('.view.settings-view [data-action="tour-replay"]')
        R.check(cell.count() == 1 and cell.locator('.cell__title').inner_text().strip() == 'Revoir la visite' and cell.bounding_box()['height'] >= 44,
                f'{t} Réglages › Aide : « Revoir la visite »')
        R.check(page.locator('.view.settings-view .group-title:text-is("Aide") + .group [data-action="tour-replay"]').count() == 1,
                f'{t} dans le groupe Aide')
        if dev in SHOT_DEVICES:
            cell.scroll_into_view_if_needed()
            tshot(page, dev, f'5-reglages-aide-{t}')
        cell.click()
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        settle(page)
        page.wait_for_timeout(300)
        st = state(page)
        R.check(page.evaluate('currentView()') == 'dashboard', f'{t} Revoir la visite : retour à l\'accueil')
        check_step(t, st, 1, n, 'Démarrer')

        # Rotation (iPhone 13) : le trou suit l'élément
        if dev == 'iPhone 13':
            page.click('.tour [data-action="tour-next"]')
            settle(page)
            page.set_viewport_size({'width': 844, 'height': 390})
            page.wait_for_timeout(500)
            st = state(page)
            R.check(st['vw'] == 844 and st['title'] == 'Au programme', f'{t} paysage : même étape')
            tgt = st['target']
            vis = {**tgt, 'bottom': min(tgt['bottom'], st['hole']['bottom'])}
            R.check(inside(vis, st['hole'], 2) and inside(st['bubble'], {'top': 0, 'left': 0, 'bottom': 390, 'right': 844}),
                    f'{t} paysage : trou sur l\'élément, bulle dans l\'écran')
            tshot(page, dev, f'6-paysage-{t}')
            page.set_viewport_size({'width': 390, 'height': 664})
            page.wait_for_timeout(300)
        page.click('.tour [data-action="tour-skip"]')
        settle(page)
        R.check(page.locator('.tour').count() == 0, f'{t} Passer : fermée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_passer_et_existant(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme, reduced_motion='reduce') as page:
        onboard(page, theme)
        dur = page.evaluate("getComputedStyle(document.querySelector('.tour__hole')).transitionDuration")
        R.check(all(float(x.strip().rstrip('s') or 0) == 0 for x in dur.split(',')), f'{t} réduire les animations : rien ne glisse ({dur})')
        page.click('.tour [data-action="tour-skip"]')
        settle(page)
        R.check(page.locator('.tour').count() == 0 and page.evaluate('data.tour') == 'seen', f'{t} Passer dès l\'étape 1 : fermée, vue')
        page.reload()
        page.wait_for_selector('#app > *')
        page.wait_for_timeout(1500)
        R.check(page.locator('.tour').count() == 0, f'{t} Passer : ne revient pas')

        # Élément manquant : l'étape est sautée, jamais de blocage
        page.evaluate("data.tour = 'due'; save(true); render()")
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        page.evaluate("document.querySelector('.hero .targets')?.remove()")
        page.click('.tour [data-action="tour-next"]')
        settle(page)
        R.check(page.locator('.tour__title').inner_text() == 'Nutrition', f'{t} élément absent : étape sautée')
        page.evaluate("document.querySelectorAll('.tabbar [data-tab], .defis-home').forEach(b => b.remove())")
        page.click('.tour [data-action="tour-next"]')
        settle(page)
        R.check(page.locator('.tour').count() == 0 and page.evaluate("document.getElementById('app').inert") is False,
                f'{t} plus aucun élément : visite fermée, app utilisable')

        # Utilisateur existant (séances, questions passées depuis longtemps) : jamais de visite
        seed(page, theme, ppl_v2_today_json(), tips=True)
        page.wait_for_timeout(1500)
        R.check(page.locator('.tour').count() == 0 and page.evaluate('data.tour ?? null') is None, f'{t} utilisateur existant : pas de visite')
        # « Plus tard » sur les questions : la visite part aussi
        seed(page, theme, None, tips=True)
        page.wait_for_selector('.onb__page--place')
        page.click('.onb [data-action="onb-later"]')
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        R.check(page.locator('.tour__count').inner_text() == 'Étape 1 sur 6', f'{t} Plus tard : visite à l\'accueil')
        page.keyboard.press('Escape')
        settle(page)
        R.check(page.locator('.tour').count() == 0, f'{t} Échap : fermée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_ax33(bench, eng, dev, theme):
    """Très grand texte (AX33, 33 px) sur iPhone SE : bulle entière dans l'écran, Passer et Suivant visibles."""
    if dev != 'iPhone SE':
        return
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        page.add_init_script(AX33)
        onboard(page, theme)
        R.check(page.evaluate("document.documentElement.classList.contains('type-xxl')"), f'{t} AX33 : très grand texte')
        n = len(TITLES)
        for i, title in enumerate(TITLES, 1):
            st = state(page)
            check_step(t, st, i, n, title)
            tshot(page, dev, f'ax33-{i}-{title.lower().replace(" ", "-")}-{t}')
            page.click('.tour [data-action="tour-next"]')
            settle(page)
        R.check(page.locator('.tour').count() == 0, f'{t} AX33 : C\'est parti, fermée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


SEANCE = ['Valider une série', None, 'Options', 'Terminer']
NUTRI_VIDE = ['Créer mon plan', 'Suivre l\'eau']
IMPORT_WEB = ['Lire le programme', 'Choisir un fichier']
DEFI = [None, 'Calendrier', 'Mettre en pause']
DIET_PLAN = {'name': 'Prise de masse', 'targets': {'kcal': 2600, 'p': 160}, 'meals': [
    {'id': 'm1', 'name': 'Déjeuner', 'items': [{'id': 'i1', 'name': 'Poulet, filet sans peau grillé/poêlé', 'food': 36018, 'fam': 'v', 'g': 150,
                                               'per': {'k': 141, 'p': 30, 'c': 0, 'f': 2}}]},
    {'id': 'm2', 'name': 'Dîner', 'items': [{'id': 'i2', 'name': 'Riz blanc, cuit', 'food': 9104, 'fam': 'f', 'g': 200,
                                            'per': {'k': 145, 'p': 3, 'c': 31, 'f': 0.4}}]}]}


def open_defi(page):
    """Défi lancé par la donnée (100 pompes par jour, 30 jours), puis sa fiche ouverte comme depuis l'accueil."""
    did = page.evaluate("(() => { const r = defiCreate(data, { name: 'Pompes', goal: 100, length: 30 }); save(true); render(); return r.id; })()")
    page.evaluate(f"navigate(makeRoute('defi', {json.dumps(did)}))")
    page.wait_for_selector('.defi-view')


def t_mini_visites(bench, eng, dev, theme):
    """Nouvel utilisateur : chaque partie s'explique à sa première ouverture, une seule fois ; Revoir la visite les rend."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        onboard(page, theme)
        page.click('.tour [data-action="tour-skip"]')
        settle(page)
        R.check(page.evaluate('data.tips ?? null') is None, f'{t} questions et visite de l\'accueil : aucune mini-visite notée')

        # Séance : la première, avec le rond de validation, le nom de l'exercice, ses options et Terminer
        page.click('.hero [data-action="start-session"]')
        page.wait_for_selector('.view.session-view, .ex-card', timeout=8000)
        walk(page, t, dev, 'mini-seance', SEANCE)
        R.check(page.evaluate('data.tips.seance') == 'seen', f'{t} séance : notée vue')
        # Bilan de la première séance : Partager la séance (une étape, sans compteur ni Passer)
        page.click('.set-check-zone:not(.set-check-zone--wait)')
        settle(page)
        page.click('#app .navbar [data-action="finish-session"]')
        settle(page)
        tap_dialog(page, 'Enregistrer la séance')
        page.wait_for_function("() => currentView() === 'summary'", timeout=8000)
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        R.check(page.locator('.tour__skip').is_hidden(), f'{t} partage : une étape, pas de Passer')
        walk(page, t, dev, 'mini-partage', ['Partager la séance'])

        # Nutrition sans plan : Créer mon plan, Suivre l'eau
        page.evaluate("navigate('nutrition')")
        walk(page, t, dev, 'mini-nutrition', NUTRI_VIDE)
        page.evaluate("goBack()")
        settle(page)
        page.evaluate("navigate('nutrition')")
        R.check(no_bubble(page), f'{t} nutrition rouverte : plus de mini-visite')

        # Import d'un programme (navigateur : coller et fichier ; photo et dictée dans l'app iOS seulement)
        page.evaluate("navigate('plan-import')")
        walk(page, t, dev, 'mini-import', IMPORT_WEB)

        # Fiche d'un défi : +10, Calendrier, Mettre en pause
        open_defi(page)
        walk(page, t, dev, 'mini-defi', DEFI)
        R.check(page.locator('.defi-view').count() == 1 and page.evaluate('data.tips.defis') == 'seen', f'{t} défi : fiche gardée, vue')

        # Relance de l'app : rien ne revient
        page.reload()
        page.wait_for_selector('#app > *')
        for r in ('plan-import', 'nutrition'):
            page.evaluate(f"navigate('{r}')")
            R.check(no_bubble(page), f'{t} relance, {r} : pas de mini-visite')

        # Réglages › Aide › Revoir la visite : l'accueil d'abord, puis chaque partie à sa prochaine ouverture
        page.evaluate("navigate('settings')")
        page.wait_for_selector('.view.settings-view')
        page.click('.view.settings-view [data-action="tour-replay"]')
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        R.check(page.locator('.tour__count').inner_text() == 'Étape 1 sur 6', f'{t} Revoir la visite : accueil d\'abord')
        page.click('.tour [data-action="tour-skip"]')
        settle(page)
        page.evaluate("navigate('nutrition')")
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        R.check(page.locator('.tour__title').inner_text() == 'Créer mon plan', f'{t} Revoir la visite : nutrition revue')
        page.keyboard.press('Escape')
        settle(page)
        R.check(page.locator('.tour').count() == 0, f'{t} Échap : mini-visite fermée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_ancien(bench, eng, dev, theme):
    """Utilisateur d'avant (séances, aucune visite) : jamais la visite de l'accueil ni celle de la séance ; les parties
    s'expliquent à leur première ouverture (nutrition avec un plan : Repas, Liste de courses, Suivre l'eau)."""
    t = tag(dev, theme)
    d = ppl_v2_today()
    d['dietPlans'] = {'d_plan01': DIET_PLAN}
    d['dietEmptyDays'] = False
    d['dietActive'] = 'd_plan01'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, json.dumps(d, ensure_ascii=False), tips=True)
        R.check(no_bubble(page, 1500), f'{t} ancien : pas de visite de l\'accueil')
        R.check(page.evaluate('data.tour ?? null') is None, f'{t} ancien : visite jamais notée à faire')
        page.click('.hero [data-action="start-session"]')
        page.wait_for_selector('.ex-card', timeout=8000)
        R.check(no_bubble(page), f'{t} ancien : séance sans mini-visite')
        page.evaluate("switchTab('train', { reset: true })")
        settle(page)
        # Plan de nutrition suivi : les repas du jour et la liste de courses
        page.evaluate("navigate('nutrition')")
        walk(page, t, dev, 'mini-nutrition-plan', ['Repas', 'Liste de courses', 'Suivre l\'eau'])
        R.check(page.evaluate('data.tour ?? null') is None, f'{t} ancien : la visite de l\'accueil reste absente')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_coach_eleve(bench, eng, dev, theme):
    """Élève qui a un coach (compte et serveur factices) : Mon coach s'explique à sa première ouverture."""
    if dev not in SHOT_DEVICES:
        return
    from fake_account import FAKE_ACCOUNT
    from fake_visio import FAKE_VISIO
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        page.add_init_script(FAKE_ACCOUNT)
        page.add_init_script(FAKE_VISIO)
        seed(page, theme, ppl_v2_today_json(), tips=True, extra={'ppl_welcome_seen': '1'})
        page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'lea' }); }")
        page.evaluate("""() => { const c = __sb.addPerson({ username: 'max.coach', avatar: '🦁', social: false }); __sb.makeCoach(c); __sb.link(c, __sb.meId()); }""")
        page.evaluate('coachRefresh()')
        page.wait_for_function('() => coachRole().hasCoach', timeout=10_000)
        settle(page)
        page.evaluate("navigate('coach-mine')")
        page.wait_for_selector('.coach-mine-view [data-action="chat-open"]', timeout=10_000)
        visio = page.evaluate('visioAvailable()')
        titles = ['Messages'] + (['Appel vidéo'] if visio else []) + ['Programmes reçus']
        walk(page, t, dev, 'mini-coach', titles)
        R.check(page.evaluate('data.tips.coach') == 'seen', f'{t} Mon coach : notée vue')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def coach_with_students(page, theme, n):
    """Compte coach factice (Apple) et n élèves reliés, avec des séances ; mini-visites à faire."""
    from fake_account import FAKE_ACCOUNT
    page.add_init_script(FAKE_ACCOUNT)
    seed(page, theme, ppl_v2_today_json(), tips=True, extra={'ppl_welcome_seen': '1'})
    page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'max' }); }")
    page.evaluate("""n => { const me = __sb.meId(); __sb.makeCoach(me);
        const names = ['thomas', 'lea', 'karim', 'ines', 'gerard', 'sophie', 'yanis', 'clara', 'hugo', 'nina', 'paul', 'emma'];
        for (let i = 0; i < n; i++) { const day = 86400000, sessions = Array.from({ length: 6 + i }, (_, k) => ({ id: `s${i}-${k}`, date: Date.now() - (k * 2 + 1) * day,
          category: 'push', program: 'ppl', exercises: [{ exId: 'bench_press', name: 'Développé couché', sets: [{ weight: 60, reps: 8, done: true }] }] }));
          __sb.link(me, __sb.addPerson({ username: names[i], social: false, sessions }), Date.now() - (20 + i) * day); } }""", n)
    page.evaluate('async () => { await coachRefresh(); await coachProRefresh({ minAge: 0 }); render(); }')
    page.wait_for_function('() => coachRole().isCoach', timeout=10_000)
    settle(page)


def t_coach_pro(bench, eng, dev, theme):
    """Mes élèves (onglet Coach) : cadre et flèche sur la vraie cible avec 10 élèves comme avec 2, même quand la liste
    grandit sous la bulle ouverte (progression et diète des élèves relues en fond : bug du 02/12, cadre resté sur thomas)."""
    if dev not in SHOT_DEVICES:
        return
    t = tag(dev, theme)
    for n in (10, 2):
        with bench.page(eng, dev, theme) as page:
            coach_with_students(page, theme, n)
            page.evaluate("switchTab('friends', { reset: true })")
            page.wait_for_selector('#coachRows', timeout=10_000)
            page.wait_for_selector('.tour .tour__head', timeout=8000)
            settle(page)
            page.wait_for_timeout(300)
            st = state(page)
            check_step(f'{t} {n} élèves', st, 1, 2, 'Élèves')
            tshot(page, dev, f'mini-coachpro-{n}-1-{t}')
            page.click('.tour [data-action="tour-next"]')
            settle(page)
            page.wait_for_function("document.querySelector('.tour__count')?.textContent === 'Étape 2 sur 2'")
            page.wait_for_timeout(300)
            st = state(page)
            check_step(f'{t} {n} élèves', st, 2, 2, page.evaluate("document.querySelector('[data-action=\"coach-invite\"]').innerText.trim()"))
            tshot(page, dev, f'mini-coachpro-{n}-2-{t}')
            # La liste grandit au-dessus de l'invitation, bulle ouverte (lignes enrichies après coup) : le cadre suit
            page.evaluate("""() => { const rows = document.querySelector('#coachRows');
                for (let k = 0; k < 3; k++) { const d = document.createElement('div'); d.className = 'cell'; d.style.height = '120px'; d.textContent = 'ligne ajoutée'; rows.prepend(d); } }""")
            page.wait_for_timeout(400)
            st = state(page)
            check_step(f'{t} {n} élèves, liste grandie', st, 2, 2, None)
            tshot(page, dev, f'mini-coachpro-{n}-2-grandie-{t}')
            page.click('.tour [data-action="tour-next"]')
            settle(page)
            R.check(page.locator('.tour').count() == 0 and page.evaluate('data.tips.coachPro') == 'seen', f'{t} {n} élèves : fermée, vue')
            R.check(not page.errors, f'{t} {n} élèves : aucune erreur JS {page.errors}')


def t_listes_longues(bench, eng, dev, theme):
    """Pages longues (beaucoup de séances, beaucoup d'aliments) : chaque étape défile jusqu'à sa cible avant d'être
    dessinée, puis la retrouve ; cadre toujours sur la cible."""
    if dev not in SHOT_DEVICES:
        return
    t = tag(dev, theme)
    d = ppl_v2_today(weeks=30)
    meals = [{'id': f'm{k}', 'name': nm, 'items': [{'id': f'i{k}{j}', 'name': 'Riz blanc, cuit', 'food': 9104, 'fam': 'f', 'g': 100 + j * 10,
              'per': {'k': 145, 'p': 3, 'c': 31, 'f': 0.4}} for j in range(6)]}
             for k, nm in enumerate(['Petit-déjeuner', 'Collation', 'Déjeuner', 'Goûter', 'Dîner', 'Avant de dormir'])]
    d['dietPlans'] = {'d_long01': {'name': 'Prise de masse', 'targets': {'kcal': 3200, 'p': 180}, 'meals': meals}}
    d['dietEmptyDays'] = False
    d['dietActive'] = 'd_long01'
    d['tips'] = {'seance': 'due', 'partage': 'due'}
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, json.dumps(d, ensure_ascii=False), tips=True)
        page.evaluate("navigate('nutrition')")
        walk(page, t, dev, 'long-nutrition', ['Repas', 'Liste de courses', 'Suivre l\'eau'])
        page.evaluate("switchTab('train', { reset: true })")
        settle(page)
        page.click('.hero [data-action="start-session"]')
        page.wait_for_selector('.ex-card', timeout=8000)
        page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")   # bas de la séance : la cible est loin au-dessus
        walk(page, t, dev, 'long-seance', SEANCE)
        open_defi(page)
        walk(page, t, dev, 'long-defi', DEFI)
        R.check(not page.errors, f'{t} pages longues : aucune erreur JS {page.errors}')


run_main(R, [t_parcours, t_passer_et_existant, t_ax33, t_mini_visites, t_ancien, t_coach_eleve, t_coach_pro, t_listes_longues])
