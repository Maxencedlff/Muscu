"""Importer un programme (docs/IMPORT_PROGRAMME.md) : Programme › Ajouter un programme › « Importer un programme »,
texte collé, écran « Vérifier l'import » (ligne source au-dessus, compris dessous, « À vérifier » et « Pas compris »
sans orange), correction d'un exercice d'un toucher, enregistrement, correction retenue au prochain import, PDF texte,
fiche d'un élève (coach). Captures en clair et en sombre."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_plan_reader import FAKE_PLAN_READER
from fake_account import FAKE_ACCOUNT

LOT = 'import_programme'
R = Results(LOT)

PLAN = """Programme PPL - Coach Sam

LUNDI - PUSH
- DC 4x8-10 2min
- DI haltères 3x10 1'30
- Élév lat 4x15 (dernière série en drop set)
- DC inc smith 3x12
A1) Curl haltères 3x12
A2) Ext triceps corde 3x12

Mercredi : repos

Jeudi - Legs
Squat 5x5 à 100 kg, 3 min de repos
RDL 4x8
Sissy squat 3x15
Mollets 4x15-20"""


def open_paste(page):
    page.evaluate("routeTo('prog-add')")
    page.wait_for_selector('.view.prog-add [data-action="plan-import"]')
    page.click('.view.prog-add [data-action="plan-import"]')
    page.wait_for_selector('#pimpText')
    settle(page)


def read_plan(page, text):
    page.fill('#pimpText', text)
    page.click('[data-action="pimp-read"]')
    page.wait_for_selector('.pimp-row')
    settle(page)


def check_layout(page, t, what):
    small = page.evaluate("""() => [...document.querySelectorAll('.view:not(.view--out) button')].filter(b => {
        const r = b.getBoundingClientRect(); return r.width && r.height && r.height < 43.5 && !b.closest('.navbar'); }).map(b => b.innerText.trim()).slice(0, 5)""")
    R.check(not small, f'{t} {what} : zones de toucher ≥ 44 pt {small}')
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {what} : pas de défilement horizontal')


def check_new_badge(page, t, shown):
    """Pastille « Nouveau » sur « Importer un programme » (Programme › Ajouter un programme) : grise, casse normale,
    jamais l'orange ; partie après le premier import enregistré."""
    page.evaluate("routeTo('prog-add')")
    page.wait_for_selector('.view.prog-add [data-action="plan-import"]')
    settle(page)
    badge = page.locator('.view.prog-add [data-action="plan-import"] .pimp-new')
    if not shown:
        R.check(badge.count() == 0, f'{t} pastille « Nouveau » partie après le premier import')
        return
    R.check(badge.count() == 1 and badge.inner_text() == 'Nouveau', f'{t} pastille « Nouveau » sur Importer un programme')
    st = page.evaluate("""() => { const b = document.querySelector('.view.prog-add .pimp-new'), cs = getComputedStyle(b);
        const tint = getComputedStyle(document.querySelector('.view.prog-add [data-action="plan-import"]')).color;
        const r = b.getBoundingClientRect(), row = b.closest('button').getBoundingClientRect();
        return { color: cs.color, bg: cs.backgroundColor, tint, upper: cs.textTransform, spacing: cs.letterSpacing, inside: r.right <= row.right + 0.5 && r.left >= row.left }; }""")
    R.check(st['color'] != st['tint'] and 'rgb(255, 1' not in st['bg'] and st['upper'] == 'none' and st['spacing'] in ('normal', '0px') and st['inside'],
            f'{t} pastille grise, sans orange ni majuscules espacées : {st}')


def t_import_texte(bench, eng, dev, theme):
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, None)
        skip_questions(page)
        check_new_badge(page, t, True)
        shot(page, LOT, f'pastille-nouveau-{dev.replace(" ", "_")}-{theme}')
        open_paste(page)
        check_layout(page, t, 'texte à coller')
        shot(page, LOT, f'coller-{dev.replace(" ", "_")}-{theme}')
        read_plan(page, PLAN)
        lead = page.locator('.pimp-lead').inner_text()
        R.check('10 exercices compris' in lead, f'{t} résumé « {lead} »')
        labels = page.locator('.pimp-sess > span').all_inner_texts()
        R.check(labels == ['Lundi - Push', 'Jeudi - Legs'], f'{t} séances {labels} (repos ignoré)')
        rows = page.locator('.pimp-row .cell__title').all_inner_texts()
        R.check(rows[0] == 'Développé couché barre' and any('Soulevé de terre roumain' in r for r in rows), f'{t} exercices {rows}')
        R.check(page.locator('.pimp-row--unknown').count() >= 1, f'{t} « Sissy squat » pas compris : surligné')
        # Surlignage sobre : aucune couleur orange sur les lignes (réservée aux boutons)
        bg = page.evaluate("getComputedStyle(document.querySelector('.pimp-row--unknown')).backgroundColor")
        orange = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--orange').trim()")
        R.check(orange.lower() not in bg.lower() and 'rgb(255, 159' not in bg and 'rgb(255, 149' not in bg, f'{t} fond de « Pas compris » : {bg}, pas d\'orange')
        check_layout(page, t, 'vérifier')
        shot(page, LOT, f'verifier-{dev.replace(" ", "_")}-{theme}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_corriger_enregistrer(bench):
    """Une ligne corrigée d'un toucher, le programme enregistré, la correction reconnue au prochain import."""
    with bench.page('webkit', 'iPhone 13', 'light') as page:
        seed(page, 'light', None)
        skip_questions(page)
        open_paste(page)
        read_plan(page, PLAN)
        row = page.locator('.pimp-row', has_text='DC inc smith').first
        R.check(row.count() == 1, 'ligne « DC inc smith » présente')
        row.click()
        page.wait_for_selector('.ios-dialog')
        page.locator('.ios-dialog button', has_text='exercice').first.click()
        page.wait_for_selector('#pimpSearch')
        page.fill('#pimpSearch', 'développé incliné smith')
        page.locator('.imp-pick', has_text='Développé incliné smith').first.click()
        settle(page)
        title = page.locator('.pimp-row', has_text='DC inc smith').locator('.cell__title').inner_text()
        R.check(title == 'Développé incliné smith', f'exercice corrigé : {title}')
        page.click('[data-action="pimp-save"]')
        settle(page)
        d = json.loads(ls(page, 'ppl_v2'))
        pid = d['activeProgramme']
        prog = d['userProgrammes'].get(pid, {})
        R.check(prog.get('name') == 'Programme PPL - Coach Sam', f'programme enregistré et actif : {prog.get("name")}')
        ex = d['programmes'][pid]['exercises'][prog['order'][0]]
        R.check([e['name'] for e in ex][:3] == ['Développé couché barre', 'Développé incliné haltères', 'Élévations latérales'], f'exercices {[e["name"] for e in ex]}')
        R.check(ex[0]['sets'] == 4 and ex[0]['repMin'] == 8 and ex[0]['repMax'] == 10 and ex[0]['rest'] == 120, f'prescription {ex[0]}')
        R.check(ex[2].get('intens') == 'drop-last', f'drop set {ex[2]}')
        R.check(ex[4].get('ss') and ex[4].get('ss') == ex[5].get('ss'), 'superset A1/A2')
        R.check(d.get('planAliases') and 'Développé incliné smith' in d['planAliases'].values(), f'correction retenue {d.get("planAliases")}')
        R.check(page.locator('.view:not(.view--out)').first.count() == 1, 'page du programme ouverte')
        # Retour : plus d'écran d'import dans la pile
        R.check(page.evaluate("nav.stacks[nav.tab].every(r => !r.startsWith('plan-import'))"), 'écrans d\'import retirés de la pile')
        # Prochain import : la correction est reconnue d'office
        open_paste(page)
        read_plan(page, 'Push\nDC inc smith 4x10')
        R.check(page.locator('.pimp-row .cell__title').first.inner_text() == 'Développé incliné smith', 'correction reconnue au prochain import')
        R.check(page.locator('.pimp-row--check, .pimp-row--unknown').count() == 0, 'ligne apprise : sûre')
        R.check(not page.errors, f'aucune erreur JS {page.errors}')


def t_pdf(bench):
    """PDF texte (pdf.js embarqué) : tableau remis en colonnes, puis vérification."""
    pdf = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees', 'programme_tableau.pdf')
    if not os.path.exists(pdf):
        R.check(False, f'PDF de test absent : {pdf}')
        return
    for eng, dev in (('chromium', 'Pixel 7'), ('webkit', 'iPhone 13')):
        with bench.page(eng, dev, 'dark') as page:
            seed(page, 'dark', None)
            skip_questions(page)
            open_paste(page)
            with page.expect_file_chooser() as fc:
                page.click('[data-action="pimp-file"]')
            with open(pdf, 'rb') as fh:
                fc.value.set_files(files=[{'name': 'programme.pdf', 'mimeType': 'application/pdf', 'buffer': fh.read()}])
            page.wait_for_selector('.pimp-row', timeout=20000)
            settle(page)
            rows = page.locator('.pimp-row .cell__title').all_inner_texts()
            subs = page.locator('.pimp-row .cell__sub.num').all_inner_texts()
            R.check(rows[:2] == ['Squat barre', 'Presse à cuisses'], f'{dev} PDF : exercices {rows}')
            R.check(subs and subs[0].startswith('5 × 5') and 'repos 3:00' in subs[0], f'{dev} PDF : prescription {subs[:2]}')
            R.check(not page.errors, f'{dev} PDF : aucune erreur JS {page.errors}')


# Modules natifs simulés (tests/fake_plan_reader.py) : le vrai pont js/platform/plan-reader.js les lit, comme sur l'iPhone
def _w(text, x, y):
    return {'text': text, 'box': {'x': x, 'y': y, 'w': len(text) * 0.012, 'h': 0.02}}


NOISY_PAGE = {'width': 1000, 'height': 1400, 'text': '', 'lines': [
    {'text': 'Lundi - Pecs', 'confidence': 0.9, 'box': {'x': 0.05, 'y': 0.05, 'w': 0.2, 'h': 0.02}, 'words': []},
    {'text': 'Dévelopé couche 4x1O', 'confidence': 0.8, 'box': {'x': 0.05, 'y': 0.1, 'w': 0.4, 'h': 0.02},
     'words': [_w('Dévelopé', 0.05, 0.1), _w('couche', 0.16, 0.1), _w('4x1O', 0.3, 0.1)]},
    {'text': 'Ecarté poulie 3x15 repos 1min', 'confidence': 0.8, 'box': {'x': 0.05, 'y': 0.14, 'w': 0.5, 'h': 0.02}, 'words': []}]}
BLANK_PAGE = {'width': 1000, 'height': 1400, 'text': '', 'lines': []}


def open_native(bench, theme, opts):
    """Page de l'app iOS simulée, modules de lecture et de dictée présents (réglages __pr de fake_plan_reader.py)."""
    ctx = bench.page('webkit', 'iPhone 13', theme)
    page = ctx.__enter__()
    page.add_init_script('window.__pr = %s;' % json.dumps(opts, ensure_ascii=False))
    page.add_init_script(FAKE_PLAN_READER)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, None)
    skip_questions(page)
    open_paste(page)
    return ctx, page


def dictate_steps(page, n_confirm, mode='Pas à pas'):
    """Dicter, choix « Pas à pas » (en tête) ou « Tout d'un coup », puis n_confirm fois « Suivant » (ou « Terminé »)."""
    page.click('[data-action="pimp-dictate"]')
    page.wait_for_selector('.ios-dialog')
    page.locator('.ios-dialog button', has_text=mode).first.click()
    page.wait_for_selector('#pimpDict')
    settle(page)
    for _ in range(n_confirm):
        page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--confirm')
        settle(page)


def t_photo_dictee(bench):
    """Avec les modules de l'iPhone : « Photo », « Scanner » et « Dicter » en haut ; scan de deux pages avec « Page N
    sur M » ; photo bruitée comprise ; « Dicter » propose « Pas à pas » (en tête) ou « Tout d'un coup » ; pas à pas :
    réponse vide redemandée, Annuler abandonne tout.
    Sans module (navigateur) : seulement Coller et Choisir un fichier."""
    with bench.page('webkit', 'iPhone 13', 'dark') as page:
        seed(page, 'dark', None)
        skip_questions(page)
        open_paste(page)
        R.check(page.locator('[data-action="pimp-photo"], [data-action="pimp-dictate"]').count() == 0, 'sans module : ni Photo ni Dicter')
    for theme in ('dark', 'light'):
        opts = {'pages': [NOISY_PAGE, BLANK_PAGE], 'pageDelay': 500,
                'dictation': {'onDevice': True, 'speech': 'authorized', 'microphone': 'authorized', 'partials': ['développé'],
                              'final': '', 'finals': ['développé couché', '4 séries de 8 repos 2 minutes']}}
        ctx, page = open_native(bench, theme, opts)
        try:
            page.wait_for_selector('[data-action="pimp-dictate"]')
            settle(page)
            acts = [page.locator(f'[data-action="{a}"]').count() for a in ('pimp-photo', 'pimp-scan', 'pimp-dictate', 'pimp-file')]
            R.check(acts == [1, 1, 1, 1], f'{theme} module : Photo, Scanner, Dicter, Fichier {acts}')
            # Photo, Scanner et Dicter en haut, au-dessus de la zone de texte, visibles sans défiler (audit m7)
            tops = page.evaluate("""() => ['pimp-photo', 'pimp-scan', 'pimp-dictate'].map(a => document.querySelector(`[data-action="${a}"]`).getBoundingClientRect().bottom)
                .concat([document.querySelector('#pimpText').getBoundingClientRect().top, innerHeight])""")
            R.check(max(tops[:3]) <= tops[3] and max(tops[:3]) <= tops[4], f'{theme} Photo, Scanner, Dicter au-dessus du texte et à l\'écran {tops}')
            foot = page.locator('.view:not(.view--out) .group-foot').last.inner_text()
            R.check('sans être envoyés' in foot and 'corrections' in foot, f'{theme} ce qui part, dit en clair : « {foot} »')
            check_layout(page, theme, 'texte à coller, module')
            shot(page, LOT, f'coller-module-iPhone_13-{theme}')
            page.click('[data-action="pimp-scan"]')
            page.wait_for_function("document.querySelector('#pimpProgress')?.textContent === 'Page 1 sur 2'", timeout=5000)
            if theme == 'dark':
                shot(page, LOT, 'lecture-pages-iPhone_13-dark')
            page.wait_for_selector('.pimp-row')
            settle(page)
            R.check(page.evaluate('__pr.progress') == [[0, 2], [1, 2], [2, 2]], f'{theme} scan : progression {page.evaluate("__pr.progress")}')
            R.check(page.locator('.sheet-root:not(.sheet-root--out)').count() == 0, f'{theme} scan : feuille de lecture fermée')
            rows = page.locator('.pimp-row .cell__title').all_inner_texts()
            subs = page.locator('.pimp-row .cell__sub.num').all_inner_texts()
            R.check(rows == ['Développé couché barre', 'Écarté poulie vis-à-vis'], f'{theme} scan bruité : {rows}')
            R.check(subs[:1] == ['4 × 10'], f'{theme} scan : « 4x1O » lu 4 × 10 {subs}')
            pick = [c for c in page.evaluate('__pr.calls') if c[1] == 'pick'][-1][2]
            R.check(pick['source'] == 'scan' and len(pick['customWords']) > 100, 'scan : vocabulaire de la bibliothèque donné à Vision')
            if theme == 'dark':
                # Annuler pendant la lecture : cancelRead, aucun écran Vérifier
                page.click('[data-action="pimp-edit-text"]')
                page.wait_for_selector('[data-action="pimp-scan"]')
                page.click('[data-action="pimp-scan"]')
                page.wait_for_function("document.querySelector('#pimpProgress')?.textContent === 'Page 1 sur 2'", timeout=5000)
                page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--cancel')
                page.wait_for_timeout(1300)
                R.check(any(c[1] == 'cancelRead' for c in page.evaluate('__pr.calls')) and page.locator('#pimpText').count() == 1,
                        'scan : Annuler arrête la lecture')
                # Dictée pas à pas : exercice puis séries
                dictate_steps(page, 0)
                R.check(page.locator('.sheet-root:not(.sheet-root--out) .sheet__title').inner_text() == 'Quel exercice ?', 'dictée guidée : 1re question')
                shot(page, LOT, 'dictee-guidee-iPhone_13-dark')
                page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--confirm')
                page.locator('.sheet-root:not(.sheet-root--out) .sheet__title', has_text='Combien de séries').wait_for()
                page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--confirm')
                page.locator('.sheet-root:not(.sheet-root--out) [data-action="pimp-dict-end"]').wait_for()
                page.click('.sheet-root:not(.sheet-root--out) [data-action="pimp-dict-end"]')
                page.wait_for_selector('.pimp-row')
                settle(page)
                rows = page.locator('.pimp-row .cell__title').all_inner_texts()
                subs = page.locator('.pimp-row .cell__sub.num').all_inner_texts()
                R.check(rows == ['Développé couché barre'] and subs[:1] == ['4 × 8 · repos 2:00'], f'dictée guidée : {rows} {subs}')
                # Réponse vide : la même question revient, rien ne se décale
                page.evaluate("__pr.dictation.finals = ['', 'tirage vertical', '3 séries de 12']")
                page.click('[data-action="pimp-edit-text"]')
                page.wait_for_selector('[data-action="pimp-dictate"]')
                dictate_steps(page, 1)
                R.check(page.locator('.sheet-root:not(.sheet-root--out) .sheet__title').inner_text() == 'Quel exercice ?', 'dictée : réponse vide, même question')
                page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--confirm')
                page.locator('.sheet-root:not(.sheet-root--out) .sheet__title', has_text='Combien de séries').wait_for()
                page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--confirm')
                page.locator('.sheet-root:not(.sheet-root--out) [data-action="pimp-dict-end"]').wait_for()
                page.click('.sheet-root:not(.sheet-root--out) [data-action="pimp-dict-end"]')
                page.wait_for_selector('.pimp-row')
                settle(page)
                rows = page.locator('.pimp-row .cell__title').all_inner_texts()
                subs = page.locator('.pimp-row .cell__sub.num').all_inner_texts()
                R.check(rows == ['Tirage vertical prise large'] and subs[:1] == ['3 × 12'], f'dictée après réponse vide : {rows} {subs}')
                # Annuler : toute la dictée est abandonnée, l'écran ne change pas
                page.evaluate("__pr.dictation.finals = ['squat', '5 séries de 5']")
                page.click('[data-action="pimp-edit-text"]')
                page.wait_for_selector('[data-action="pimp-dictate"]')
                dictate_steps(page, 1)
                page.locator('.sheet-root:not(.sheet-root--out) .sheet__title', has_text='Combien de séries').wait_for()
                page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--cancel')
                settle(page)
                R.check(page.locator('#pimpText').count() == 1 and page.locator('.pimp-row').count() == 0, 'dictée : Annuler abandonne tout')
            R.check(not page.errors, f'{theme} module : aucune erreur JS {page.errors}')
        finally:
            ctx.__exit__(None, None, None)


def t_photos_dix(bench):
    """Retour des testeurs (« l'import bloque à 5 images ») : « Choisir dans Photos » demande 10 photos au module et le
    dit ; 7 photos sont toutes lues ; 12 photos (coquille qui ne borne pas) : alerte claire, rien n'est lu."""
    for theme in ('light', 'dark'):
        ctx, page = open_native(bench, theme, {'pages': [PHOTO_PAGE] * 7})
        try:
            page.wait_for_selector('[data-action="pimp-photo"]')
            page.click('[data-action="pimp-photo"]')
            page.wait_for_selector('.ios-dialog')
            sheet_text = page.locator('.ios-dialog').inner_text()
            R.check('10 photos au plus' in sheet_text, f'{theme} la feuille dit la limite : « {sheet_text[:120]} »')
            if theme == 'light':
                shot(page, LOT, 'photos-limite-iPhone_13-light')
            page.locator('.ios-dialog button', has_text='Choisir dans Photos').click()
            page.wait_for_selector('.pimp-row')
            settle(page)
            pick = [c for c in page.evaluate('__pr.calls') if c[1] == 'pick'][-1][2]
            R.check(pick['source'] == 'photos' and pick['limit'] == 10, f'{theme} 10 photos demandées au module (avant : 5) {pick.get("limit")}')
            R.check(page.evaluate('__pr.progress')[-1] == [7, 7], f'{theme} 7 photos toutes lues {page.evaluate("__pr.progress")[-1]}')
            R.check(page.locator('.pimp-row').count() >= 7, f'{theme} 7 photos : les exercices de chaque page ({page.locator(".pimp-row").count()})')
            # Second import, 12 photos : refusé avec le message, jamais coupé sans rien dire
            page.evaluate("__pr.pages = Array.from({ length: 12 }, () => __pr.pages[0])")
            page.click('[data-action="pimp-edit-text"]')
            page.wait_for_selector('[data-action="pimp-photo"]')
            settle(page)
            page.click('[data-action="pimp-photo"]')
            page.wait_for_selector('.ios-dialog')
            page.locator('.ios-dialog button', has_text='Choisir dans Photos').click()
            page.wait_for_selector('.ios-dialog--alert', timeout=5000)
            alert = page.locator('.ios-dialog--alert').inner_text()
            R.check('10 photos au plus par import ; fais un second import pour la suite' in alert, f'{theme} 12 photos : message clair « {alert[:160]} »')
            check_layout(page, theme, '12 photos refusées')
            shot(page, LOT, f'photos-trop-iPhone_13-{theme}')
            page.locator('.ios-dialog--alert button', has_text='OK').click()
            settle(page)
            R.check(routeName_is(page, 'texte'), f'{theme} 12 photos : rien n\'est lu, l\'écran reste sur le texte')
            R.check(not page.errors, f'{theme} photos : aucune erreur JS {page.errors}')
        finally:
            ctx.__exit__(None, None, None)


def routeName_is(page, step):
    return page.evaluate("() => { const r = currentRoute(); return routeName(r) === 'plan-import' && (routeParams(r)[0] || 'texte') === %s; }" % json.dumps(step))


def t_limites_reglages(bench):
    """Texte trop long : « Programme incomplet » dit à l'écran ; matériel changé = à vérifier ; Réglages › Corrections
    retenues liste et oublie (pierre tombale) ; dictée sans reconnaissance hors ligne : Dicter n'est pas proposé."""
    with bench.page('webkit', 'iPhone 13', 'light') as page:
        seed(page, 'light', None)
        skip_questions(page)
        open_paste(page)
        long_plan = 'Push\n' + '\n'.join(f'Squat {i % 5 + 1}x5 repos 2 min, note du coach {i}' for i in range(700))
        read_plan(page, long_plan)
        cut = page.locator('.pimp-cut').inner_text() if page.locator('.pimp-cut').count() else ''
        R.check('Programme incomplet' in cut and '20' in cut, f'texte trop long dit : « {cut} »')
        page.click('[data-action="pimp-edit-text"]')
        read_plan(page, 'Pull\nTirage horizontal machine 3x10\nWeighted dips 3x8')
        R.check(page.locator('.pimp-row--check', has_text='Tirage horizontal').count() == 1, 'matériel changé : à vérifier')
        subs = page.locator('.pimp-row', has_text='Weighted dips').locator('.cell__sub.num').inner_text()
        R.check('lesté' in subs, f'lest gardé : {subs}')
        shot(page, LOT, 'verifier-materiel-iPhone_13-light')
        page.evaluate("planLearnAlias('DC inc', 'Développé incliné barre'); planLearnAlias('tirage machine assis', 'Rowing machine'); save()")
        page.evaluate("routeTo('settings')")
        page.wait_for_selector('[data-action="go-plan-aliases"]')
        page.click('[data-action="go-plan-aliases"]')
        page.wait_for_selector('[data-action="pimp-alias"]')
        settle(page)
        R.check(page.locator('[data-action="pimp-alias"]').count() == 2, 'Corrections retenues : 2 lignes')
        check_layout(page, 'réglages', 'corrections retenues')
        shot(page, LOT, 'corrections-retenues-iPhone_13-light')
        page.locator('[data-action="pimp-alias"]').first.click()
        page.locator('.ios-dialog button', has_text='Oublier cette correction').click()
        settle(page)
        d = json.loads(ls(page, 'ppl_v2'))
        R.check(len(d.get('planAliases', {})) == 1 and len(d.get('planAliasesAt', {})) == 2, f'oubliée, pierre tombale datée {d.get("planAliasesAt")}')
        R.check(not page.errors, f'limites et réglages : aucune erreur JS {page.errors}')
    ctx, page = open_native(bench, 'dark', {'dictation': {'onDevice': False, 'speech': 'authorized', 'microphone': 'authorized', 'partials': [], 'final': ''}})
    try:
        page.wait_for_selector('[data-action="pimp-photo"]')
        page.wait_for_timeout(400)
        R.check(page.locator('[data-action="pimp-dictate"]').count() == 0, 'sans dictée hors ligne : Dicter absent')
        R.check(not page.errors, f'hors ligne : aucune erreur JS {page.errors}')
    finally:
        ctx.__exit__(None, None, None)


# ── Aide de l'IA (docs/IMPORT_IA.md) : fausse fonction plan-import-ai, jamais d'appel à Anthropic ──
DOUBT = """Lundi - Push
Développé couché 4x8
Zorglub 3x12
Poids 82 kg, tour de taille 78 cm
Squat 5x5"""
FAKE_AI = """window.__aiCalls = [];
window.__aiMode = 'ok';
window.__aiLimit = 20;
window.__fakePlanAi = async (body, fail) => {
  window.__aiCalls.push(JSON.parse(JSON.stringify(body)));
  await new Promise(r => setTimeout(r, window.__aiMode === 'hang' ? 120000 : window.__aiMode === 'slow' ? 3000 : 400));
  if (window.__aiMode === 'quota') return fail(429, { error: 'quota_user', limit: window.__aiLimit });
  // Quota atteint en cours de lot : les __aiQuotaAfter premières photos passent, la suivante est refusée
  if (body.mode === 'image' && Number.isInteger(window.__aiQuotaAfter) && window.__aiCalls.filter(c => c.mode === 'image').length > window.__aiQuotaAfter)
    return fail(429, { error: 'quota_user', limit: window.__aiLimit });
  if (window.__aiMode === 'budget') return fail(503, { error: 'quota_global' });
  if (body.mode === 'image') return { data: { ok: true, mode: 'image', draft: { title: null, sessions: [{
    label: (window.__aiLabels || [])[window.__aiCalls.filter(c => c.mode === 'image').length - 1] || 'Lundi', items: [
    { id: 'a1', src: 'Curl barre 3x12', raw: 'Curl barre 3x12', name: 'Curl barre', presc: { sets: 3, repMin: 12, repMax: 12 }, level: 'sure', why: [] },
    { id: 'a2', src: 'Squat 5x5', raw: 'Squat 5x5', name: 'Squat barre', presc: { sets: 5, repMin: 5, repMax: 5 }, level: 'sure', why: [] }] }],
    lines: [], notes: [], cut: {} } }, error: null };
  return { data: { ok: true, mode: 'lines', results: body.targets.map((t, i) => /Zorglub/.test(t.text)
    ? { i, name: 'Curl barre', presc: { sets: 3, repMin: 12, repMax: 12 }, confidence: 'sure', level: 'sure', why: [] }
    : { i, name: null, presc: {}, confidence: 'unreadable', level: 'unknown', why: ['illisible'] }) }, error: null };
};"""


def open_signed(bench, theme, signed=True, reader=None):
    """Compte connecté (faux serveur), fausse fonction plan-import-ai ; reader : réglages du faux module de lecture
    de l'iPhone (tests/fake_plan_reader.py), posé APRÈS la coquille du faux compte qu'il enveloppe."""
    ctx = bench.page('webkit', 'iPhone 13', theme)
    page = ctx.__enter__()
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    if reader is not None:
        page.add_init_script('window.__pr = %s;' % json.dumps(reader, ensure_ascii=False))
        page.add_init_script(FAKE_PLAN_READER)
    page.add_init_script(FAKE_AI)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, None, extra={'ppl_welcome_seen': '1'})
    settle(page)
    skip_questions(page)
    if signed:
        page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); }")
        settle(page)
    open_paste(page)
    return ctx, page


def toast_text(page):
    page.wait_for_selector('.toast', timeout=5000)
    return page.locator('.toast').last.inner_text()


def toast_text_after(page, timeout):
    page.wait_for_selector('.toast', timeout=timeout)
    return page.locator('.toast').last.inner_text()


PHOTO_PAGE = {'width': 1000, 'height': 1400, 'text': '', 'lines': [
    {'text': 'Lundi', 'confidence': 0.9, 'box': {'x': 0.05, 'y': 0.05, 'w': 0.2, 'h': 0.02}, 'words': []},
    {'text': 'Zorglub 3x12', 'confidence': 0.8, 'box': {'x': 0.05, 'y': 0.1, 'w': 0.4, 'h': 0.02}, 'words': []},
    {'text': 'Squat 5x5', 'confidence': 0.8, 'box': {'x': 0.05, 'y': 0.14, 'w': 0.4, 'h': 0.02}, 'words': []}]}
KEPT = {'media_type': 'image/jpeg', 'data': 'QkJC' * 150}


def t_aide_ia_photo(bench):
    """Chemin photo (faux module de l'iPhone) : la photo prise est gardée en copie réduite ; « Envoyer la photo pour
    une meilleure lecture » est le choix en tête (preferred), second accord qui dit que rien n'y est masqué ; la copie
    part sans rouvrir de sélecteur ; tout ce qui revient est « à vérifier ». Plusieurs pages : pas de photo proposée."""
    for theme in ('light', 'dark'):
        ctx, page = open_signed(bench, theme, reader={'pages': [PHOTO_PAGE], 'keptImage': KEPT})
        try:
            page.wait_for_selector('[data-action="pimp-photo"]')
            page.click('[data-action="pimp-photo"]')
            page.wait_for_selector('.ios-dialog')
            page.locator('.ios-dialog button', has_text='Prendre une photo').click()
            page.wait_for_selector('.pimp-row')
            settle(page)
            picks = [c for c in page.evaluate('__pr.calls') if c[1] == 'pick']
            R.check(len(picks) == 1 and picks[0][2]['source'] == 'camera' and picks[0][2].get('keepImage') is True, f'{theme} photo : copie demandée au module {picks}')
            page.click('[data-action="pimp-ai"]')
            page.wait_for_selector('.ios-dialog')
            btns = page.locator('.ios-dialog__group').first.locator('.ios-dialog__btn')
            first = btns.first
            R.check('Envoyer la photo' in first.inner_text() and 'ios-dialog__btn--preferred' in (first.get_attribute('class') or ''),
                    f'{theme} photo en tête, style preferred : {btns.all_inner_texts()}')
            R.check('Envoyer le texte lu' in btns.nth(1).inner_text() and 'preferred' not in (btns.nth(1).get_attribute('class') or ''), f'{theme} texte en second')
            R.check('telle quelle' in page.locator('.ios-dialog').inner_text(), f'{theme} la feuille dit que la photo part telle quelle')
            check_layout(page, theme, 'accord, photo en tête')
            shot(page, LOT, f'ia-photo-accord-iPhone_13-{theme}')
            first.click()
            page.wait_for_selector('.ios-dialog--alert')
            consent = page.locator('.ios-dialog--alert').inner_text()
            R.check('rien n\'y est masqué' in consent and 'Anthropic' in consent, f'{theme} second accord vrai : « {consent[:160]} »')
            R.check(page.evaluate('window.__aiCalls.length') == 0, f'{theme} rien d\'envoyé avant le second accord')
            shot(page, LOT, f'ia-photo-second-accord-iPhone_13-{theme}')
            page.locator('.ios-dialog--alert button', has_text='Envoyer la photo').click()
            page.wait_for_selector('.pimp-ai-done', timeout=8000)
            settle(page)
            calls = page.evaluate('window.__aiCalls')
            R.check(len(calls) == 1 and calls[0]['mode'] == 'image' and calls[0]['consent'] is True and calls[0]['image'] == KEPT,
                    f'{theme} la copie gardée part telle quelle, une fois : {[c.get("mode") for c in calls]}')
            R.check(len([c for c in page.evaluate('__pr.calls') if c[1] == 'pick']) == 1, f'{theme} aucun sélecteur rouvert')
            rows = page.locator('.pimp-row')
            R.check(rows.count() == 2 and page.locator('.pimp-row--check').count() == 2, f'{theme} photo lue par l\'IA : tout « à vérifier »')
            R.check('Lu sur la photo' in rows.first.inner_text(), f'{theme} raison dite : {rows.first.inner_text()[:90]}')
            done = page.locator('.pimp-ai-done').inner_text()
            R.check('2 exercices' in done and 'à vérifier' in done and 'corrig' not in done, f'{theme} message de fin juste : « {done} »')
            check_layout(page, theme, 'photo relue')
            shot(page, LOT, f'ia-photo-relue-iPhone_13-{theme}')
            R.check(not page.errors, f'{theme} photo : aucune erreur JS {page.errors}')
        finally:
            ctx.__exit__(None, None, None)
    # Module d'avant la build 185 (copie d'une seule image) : scan de deux pages, pas de photo proposée (texte seul)
    ctx, page = open_signed(bench, 'light', reader={'pages': [PHOTO_PAGE, PHOTO_PAGE], 'keptImage': KEPT, 'oldKeep': True})
    try:
        page.wait_for_selector('[data-action="pimp-scan"]')
        page.click('[data-action="pimp-scan"]')
        page.wait_for_selector('.pimp-row')
        settle(page)
        page.click('[data-action="pimp-ai"]')
        page.wait_for_selector('.ios-dialog')
        labels = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check(not any('photo' in x for x in labels) and 'telle quelle' not in page.locator('.ios-dialog').inner_text(), f'module d\'avant, plusieurs pages : pas de photo proposée {labels}')
        R.check(not page.errors, f'scan : aucune erreur JS {page.errors}')
    finally:
        ctx.__exit__(None, None, None)


PHOTO_PAGES = [{'width': 1000, 'height': 1400, 'text': '', 'lines': [
    {'text': day, 'confidence': 0.9, 'box': {'x': 0.05, 'y': 0.05, 'w': 0.2, 'h': 0.02}, 'words': []},
    {'text': f'Zorglub{k} 3x12', 'confidence': 0.8, 'box': {'x': 0.05, 'y': 0.1, 'w': 0.4, 'h': 0.02}, 'words': []}]}
    for k, day in enumerate(['Lundi', 'Mardi', 'Jeudi', 'Vendredi'])]
KEPTS = [{'media_type': 'image/jpeg', 'data': c * 600} for c in ('QUFB', 'QkJC', 'Q0ND', 'RERE')]


def t_aide_ia_photos(bench):
    """Plusieurs photos (module de la build 185 : une copie par photo) : « Envoyer les 4 photos », un seul second accord
    qui dit combien partent ; une demande par photo, dans l'ordre, chacune avec sa copie ; « photo 2 sur 4 » avec
    Annuler ; résultat fusionné dans l'ordre des pages. Quota atteint à la 3e : les 2 lues restent, les 2 autres gardent
    la lecture du moteur, et c'est dit."""
    for theme in ('light', 'dark'):
        ctx, page = open_signed(bench, theme, reader={'pages': PHOTO_PAGES, 'keptImages': KEPTS})
        try:
            page.evaluate("window.__aiMode = 'slow'; window.__aiQuotaAfter = 2; window.__aiLabels = ['Lundi', 'Mardi']")
            page.wait_for_selector('[data-action="pimp-photo"]')
            page.click('[data-action="pimp-photo"]')
            page.wait_for_selector('.ios-dialog')
            page.locator('.ios-dialog button', has_text='Choisir dans Photos').click()
            page.wait_for_selector('.pimp-row')
            settle(page)
            page.click('[data-action="pimp-ai"]')
            page.wait_for_selector('.ios-dialog')
            first = page.locator('.ios-dialog__group').first.locator('.ios-dialog__btn').first
            R.check('Envoyer les 4 photos' in first.inner_text() and 'par photo' in first.inner_text(), f'{theme} lot : « {first.inner_text()} »')
            first.click()
            page.wait_for_selector('.ios-dialog--alert')
            consent = page.locator('.ios-dialog--alert').inner_text()
            R.check('Les 4 photos partent telles quelles' in consent and 'une par une' in consent and 'Chacune compte' in consent,
                    f'{theme} un seul accord pour le lot, nombre dit : « {consent[:200]} »')
            shot(page, LOT, f'ia-photos-accord-iPhone_13-{theme}')
            page.locator('.ios-dialog--alert button', has_text='Envoyer les 4 photos').click()
            page.wait_for_function("document.querySelector('.pimp-ai .cell__title')?.textContent.includes('photo 2 sur 4')", timeout=8000)
            R.check(page.locator('[data-action="pimp-ai-cancel"]').count() == 1, f'{theme} Annuler pendant le lot')
            check_layout(page, theme, 'lot de photos en cours')
            shot(page, LOT, f'ia-photos-progression-iPhone_13-{theme}')
            page.wait_for_selector('.pimp-ai-done', timeout=15000)
            settle(page)
            calls = page.evaluate('window.__aiCalls')
            R.check([c['image'] for c in calls] == KEPTS[:3] and all(c['mode'] == 'image' and c['consent'] is True for c in calls),
                    f'{theme} une demande par photo, dans l\'ordre, arrêt au refus : {len(calls)} demandes')
            done = page.locator('.pimp-ai-done').inner_text()
            R.check('2 photos sur 4' in done and 'lecture du moteur' in done, f'{theme} arrêt en route dit : « {done} »')
            toast = toast_text(page)
            R.check('2 photos sur 4' in toast and 'lectures avec l\'IA du jour' in toast, f'{theme} quota dit : « {toast} »')
            titles = page.locator('.pimp-sess > span').all_inner_texts()
            order = [d for d in ('Lundi', 'Mardi', 'Jeudi', 'Vendredi') if any(d in t for t in titles)]
            R.check(order == ['Lundi', 'Mardi', 'Jeudi', 'Vendredi'] and len(titles) == 4, f'{theme} pages dans l\'ordre {titles}')
            rows = page.locator('.pimp-row')
            ai_rows = [rows.nth(i).inner_text() for i in range(rows.count()) if 'Lu sur la photo' in rows.nth(i).inner_text()]
            R.check(len(ai_rows) == 4, f'{theme} 2 photos lues par l\'IA (2 exercices chacune) : {len(ai_rows)}')
            R.check(any('Zorglub3' in rows.nth(i).inner_text() for i in range(rows.count())), f'{theme} dernière page : lecture du moteur gardée')
            check_layout(page, theme, 'lot de photos, quota en route')
            shot(page, LOT, f'ia-photos-quota-iPhone_13-{theme}')
            R.check(not page.errors, f'{theme} lot de photos : aucune erreur JS {page.errors}')
        finally:
            ctx.__exit__(None, None, None)


def t_aide_ia(bench):
    """Le moteur hésite : bouton plein « Lire avec l'aide de l'IA » ; accord explicite (Anthropic nommé) ; seules les
    lignes douteuses partent, sans nom ; chargement, puis l'écran Vérifier corrigé ; quota et plafond : message clair,
    le résultat du moteur reste ; plan sûr : simple lien neutre ; sans compte : connexion demandée. Clair et sombre."""
    for theme in ('light', 'dark'):
        ctx, page = open_signed(bench, theme)
        try:
            read_plan(page, DOUBT)
            ai = page.locator('[data-action="pimp-ai"].btn--primary')
            R.check(ai.count() == 1, f'{theme} moteur hésitant : bouton plein proposé')
            R.check(page.locator('[data-action="pimp-save"].btn--secondary').count() == 1, f'{theme} un seul bouton plein : Enregistrer passe en gris')
            check_layout(page, theme, 'aide de l\'IA proposée')
            shot(page, LOT, f'ia-proposee-iPhone_13-{theme}')
            ai.click()
            page.wait_for_selector('.ios-dialog')
            sheet = page.locator('.ios-dialog').inner_text()
            R.check('Anthropic' in sheet and 'pseudo de l\'élève' in sheet and 'santé' in sheet and 'sans ton nom' not in sheet,
                    f'{theme} accord explicite et vrai, destinataire nommé : « {sheet[:200]} »')
            R.check(page.evaluate('window.__aiCalls.length') == 0, f'{theme} rien d\'envoyé avant l\'accord')
            # Lignes envoyées : liste dépliable, exactement ce qui part ; la ligne de santé n'y est pas
            summary = page.locator('.ios-dialog .ios-dialog__summary')
            R.check(summary.count() == 1 and 'lignes envoyées' in summary.inner_text(), f'{theme} « Voir les lignes envoyées » proposé')
            R.check(not page.locator('.ios-dialog__list').is_visible(), f'{theme} liste repliée d\'abord')
            summary.click()
            listed = page.locator('.ios-dialog__list li').all_inner_texts()
            R.check('Zorglub 3x12' in listed and not any('Poids' in x or 'taille' in x for x in listed), f'{theme} lignes montrées : {listed}')
            R.check(summary.bounding_box()['height'] >= 43.5, f'{theme} « Voir les lignes » : 44 pt de toucher')
            shot(page, LOT, f'ia-accord-iPhone_13-{theme}')
            page.locator('.ios-dialog button', has_text='Envoyer').first.click()
            page.wait_for_selector('.pimp-ai [role="status"]')
            R.check('Lecture avec l' in page.locator('.pimp-ai').inner_text(), f'{theme} état de chargement')
            page.wait_for_selector('.pimp-ai-done', timeout=8000)
            settle(page)
            calls = page.evaluate('window.__aiCalls')
            R.check(len(calls) == 1 and calls[0]['mode'] == 'lines', f'{theme} un seul envoi, mode lignes : {[c.get("mode") for c in calls]}')
            texts = [t['text'] for t in calls[0]['targets']] if calls else []
            R.check(texts and all('Développé couché' not in t and 'Squat' not in t for t in texts), f'{theme} seules les lignes douteuses : {texts}')
            R.check('Poids' not in json.dumps(calls, ensure_ascii=False) and 'taille' not in json.dumps(calls, ensure_ascii=False), f'{theme} la ligne de santé ne part pas')
            R.check(sorted({x for t in calls[0]['targets'] for x in (t['session'], t['prev'], t['text'], t['next']) if x}) == sorted(set(listed)),
                    f'{theme} la feuille montrait exactement ce qui est parti')
            R.check(set(calls[0].keys()) == {'mode', 'targets'} and all(set(t.keys()) == {'text', 'prev', 'next', 'session'} for t in calls[0]['targets']), f'{theme} rien d\'autre que le texte du plan')
            row = page.locator('.pimp-row', has_text='Zorglub')
            R.check(row.locator('.cell__title').inner_text() == 'Curl barre' and 'Lu avec l' in row.inner_text(), f'{theme} ligne corrigée : {row.inner_text()[:80]}')
            R.check(page.locator('[data-action="pimp-ai"]').count() == 0, f'{theme} aide déjà utilisée : plus proposée')
            check_layout(page, theme, 'relu par l\'IA')
            shot(page, LOT, f'ia-relu-iPhone_13-{theme}')
            # Correction de l'IA gardée par le coach : apprise par le moteur
            page.click('[data-action="pimp-save"]')
            settle(page)
            d = json.loads(ls(page, 'ppl_v2'))
            R.check(d.get('planAliases', {}).get('zorglub') == 'Curl barre' or 'Curl barre' in d.get('planAliases', {}).values(), f'{theme} correction de l\'IA apprise : {d.get("planAliases")}')
            check_new_badge(page, theme, False)
            R.check(not page.errors, f'{theme} aide de l\'IA : aucune erreur JS {page.errors}')
        finally:
            ctx.__exit__(None, None, None)
    # Quota du jour (nombre lu dans la réponse du serveur), plafond du mois : message clair, le résultat du moteur reste
    ctx, page = open_signed(bench, 'light')
    try:
        for mode, words in (('quota', '7 lectures'), ('budget', 'en pause')):
            page.evaluate(f"window.__aiMode = '{mode}'; window.__aiLimit = 7")
            read_plan(page, DOUBT)
            before = page.locator('.pimp-row .cell__title').all_inner_texts()
            page.click('[data-action="pimp-ai"]')
            page.wait_for_selector('.ios-dialog')
            page.locator('.ios-dialog button', has_text='Envoyer').first.click()
            msg = toast_text(page)
            R.check(words in msg and 'moteur reste' in msg, f'{mode} : message clair « {msg} »')
            settle(page)
            R.check(page.locator('.pimp-row .cell__title').all_inner_texts() == before, f'{mode} : résultat du moteur gardé')
            R.check(page.locator('[data-action="pimp-ai"]').count() == 1, f'{mode} : l\'aide reste proposée')
            shot(page, LOT, f'ia-{mode}-iPhone_13-light')
            wait_toast_gone(page)
            page.click('[data-action="pimp-edit-text"]')
            page.wait_for_selector('#pimpText')
        # Annuler pendant la lecture : rien ne change, aucun message d'erreur ; la réponse tardive est ignorée
        page.evaluate("window.__aiMode = 'slow'")
        read_plan(page, DOUBT)
        before = page.locator('.pimp-row .cell__title').all_inner_texts()
        page.click('[data-action="pimp-ai"]')
        page.wait_for_selector('.ios-dialog')
        page.locator('.ios-dialog button', has_text='Envoyer').first.click()
        page.wait_for_selector('[data-action="pimp-ai-cancel"]')
        R.check('30 au plus' in page.locator('.pimp-ai').inner_text(), 'chargement : délai dit (30 s au plus)')
        check_layout(page, 'light', 'lecture en cours, Annuler')
        shot(page, LOT, 'ia-lecture-annuler-iPhone_13-light')
        page.click('[data-action="pimp-ai-cancel"]')
        settle(page)
        page.wait_for_timeout(3500)
        R.check(page.locator('.pimp-ai-done').count() == 0 and page.locator('.pimp-row .cell__title').all_inner_texts() == before
                and page.locator('.toast').count() == 0, 'Annuler : rien de changé, ni message, ni réponse tardive appliquée')
        R.check(page.locator('[data-action="pimp-ai"]').count() == 1, 'Annuler : l\'aide reste proposée')
        # Pas de réponse en 30 s : message clair, le résultat du moteur reste
        page.evaluate("window.__aiMode = 'hang'")
        page.click('[data-action="pimp-ai"]')
        page.wait_for_selector('.ios-dialog')
        page.locator('.ios-dialog button', has_text='Envoyer').first.click()
        msg = toast_text_after(page, 33000)
        R.check('pas répondu' in msg and 'moteur reste' in msg, f'30 s sans réponse : « {msg} »')
        R.check(page.locator('.pimp-row .cell__title').all_inner_texts() == before, 'délai dépassé : résultat du moteur gardé')
        wait_toast_gone(page)
        page.evaluate("window.__aiMode = 'ok'")
        page.click('[data-action="pimp-edit-text"]')
        page.wait_for_selector('#pimpText')
        # Plan sûr : lien neutre en bas, jamais orange
        read_plan(page, 'Lundi\nDéveloppé couché 4x8\nSquat 5x5\nTractions 4x8\nRowing barre 4x10')
        link = page.locator('.pimp-ai-link')
        R.check(link.count() == 1 and page.locator('[data-action="pimp-ai"].btn--primary').count() == 0, 'plan sûr : simple lien, pas de bouton plein')
        color = page.evaluate("getComputedStyle(document.querySelector('.pimp-ai-link')).color")
        tint = page.evaluate("getComputedStyle(document.querySelector('[data-action=\"pimp-save\"]')).backgroundColor")
        R.check(color != tint, f'lien neutre ({color}), pas la teinte orange ({tint})')
        shot(page, LOT, 'ia-lien-neutre-iPhone_13-light')
        R.check(not page.errors, f'quota et lien : aucune erreur JS {page.errors}')
    finally:
        ctx.__exit__(None, None, None)
    # Sans compte : connexion demandée, rien d'envoyé
    ctx, page = open_signed(bench, 'dark', signed=False)
    try:
        read_plan(page, DOUBT)
        page.click('[data-action="pimp-ai"]')
        page.wait_for_selector('.ios-dialog')
        R.check('Connecte-toi' in page.locator('.ios-dialog').inner_text(), 'sans compte : connexion demandée')
        R.check(page.evaluate('window.__aiCalls.length') == 0, 'sans compte : rien d\'envoyé')
        R.check(not page.errors, f'sans compte : aucune erreur JS {page.errors}')
    finally:
        ctx.__exit__(None, None, None)


DICTEE_LIBRE = ("Alors séance push, développé couché quatre séries de huit repos deux minutes ensuite élévations latérales trois fois "
                "quinze puis zorglub trois fois douze. Séance suivante jambes squat cinq fois cinq exercice suivant leg curl machine "
                "trois séries de douze voilà c'est tout")


def t_dictee_libre(bench):
    """Dictée libre « Tout d'un coup » (docs/IMPORT_PROGRAMME.md) : feuille de choix, « Pas à pas » en tête et mis en
    avant ; un seul bloc dicté (faux module) remis en séances et exercices sur l'écran Vérifier habituel ; « Modifier
    le texte » montre une ligne par exercice ; le moteur hésite sur une ligne : l'aide de l'IA ne reçoit que cette
    ligne (mode lignes, un seul envoi, après l'accord), jamais l'audio. Clair et sombre."""
    for theme in ('dark', 'light'):
        reader = {'dictation': {'onDevice': True, 'speech': 'authorized', 'microphone': 'authorized', 'partials': ['Alors séance push'],
                                'final': '', 'finals': [DICTEE_LIBRE]}}
        ctx, page = open_signed(bench, theme, reader=reader)
        try:
            page.wait_for_selector('[data-action="pimp-dictate"]')
            settle(page)
            page.click('[data-action="pimp-dictate"]')
            page.wait_for_selector('.ios-dialog')
            labels = [t.split('\n')[0].strip() for t in page.locator('.ios-dialog button').all_inner_texts()]
            R.check(labels[:2] == ['Pas à pas', 'Tout d\'un coup'], f'{theme} choix : Pas à pas en tête, puis Tout d\'un coup {labels}')
            first = page.locator('.ios-dialog button').first
            R.check('preferred' in (first.get_attribute('class') or '') or first.evaluate("b => getComputedStyle(b).fontWeight >= 600"),
                    f'{theme} Pas à pas mis en avant : {first.get_attribute("class")}')
            check_layout(page, theme, 'choix de la dictée')
            shot(page, LOT, f'dictee-choix-iPhone_13-{theme}')
            page.locator('.ios-dialog button', has_text='Tout d\'un coup').click()
            page.wait_for_selector('#pimpDict')
            settle(page)
            R.check(page.locator('.sheet-root:not(.sheet-root--out) .sheet__title').inner_text() == 'Dicte ton programme', f'{theme} libre : une seule feuille')
            shot(page, LOT, f'dictee-libre-iPhone_13-{theme}')
            page.click('.sheet-root:not(.sheet-root--out) .sheet__btn--confirm')
            page.wait_for_selector('.pimp-row')
            settle(page)
            start = [c for c in page.evaluate('__pr.calls') if c[0] == 'dictation' and c[1] == 'start']
            R.check(len(start) == 1 and len(start[0][2].get('contextualStrings') or []) > 50, f'{theme} libre : une seule écoute, vocabulaire de la bibliothèque')
            heads = [t.strip() for t in page.locator('.pimp-sess > span').all_inner_texts()]
            rows = page.locator('.pimp-row .cell__title').all_inner_texts()
            subs = page.locator('.pimp-row .cell__sub.num').all_inner_texts()
            R.check([h.lower() for h in heads] == ['séance push', 'séance jambes'], f'{theme} libre : deux séances {heads}')
            R.check(rows[:2] == ['Développé couché barre', 'Élévations latérales'] and rows[-2:] == ['Squat barre', 'Leg curl machine'] and len(rows) == 5,
                    f'{theme} libre : exercices compris {rows}')
            R.check(subs[:2] == ['4 × 8 · repos 2:00', '3 × 15'], f'{theme} libre : nombres en lettres lus {subs}')
            R.check(page.locator('.view:not(.view--out) .navbar', has_text='Vérifier').count() >= 1 or 'Vérifier' in page.locator('.view:not(.view--out)').inner_text(),
                    f'{theme} libre : écran Vérifier habituel')
            ai = page.locator('[data-action="pimp-ai"].btn--primary')
            R.check(ai.count() == 1, f'{theme} libre : une ligne pas comprise, aide de l\'IA proposée')
            check_layout(page, theme, 'vérifier après la dictée libre')
            shot(page, LOT, f'dictee-libre-verifier-iPhone_13-{theme}')
            ai.click()
            page.wait_for_selector('.ios-dialog')
            page.locator('.ios-dialog .ios-dialog__summary').click()
            listed = page.locator('.ios-dialog__list li').all_inner_texts()
            R.check(any('zorglub' in x.lower() for x in listed) and not any('Développé couché' in x for x in listed), f'{theme} libre : seule la ligne douteuse et son contexte {listed}')
            R.check(page.evaluate('window.__aiCalls.length') == 0, f'{theme} libre : rien d\'envoyé avant l\'accord')
            page.locator('.ios-dialog button', has_text='Envoyer').first.click()
            page.wait_for_selector('.pimp-ai-done', timeout=8000)
            settle(page)
            calls = page.evaluate('window.__aiCalls')
            R.check(len(calls) == 1 and calls[0]['mode'] == 'lines' and [t['text'] for t in calls[0]['targets']] == ['Zorglub 3 x 12'],
                    f'{theme} libre : un seul envoi, mode lignes, la ligne douteuse seule {calls}')
            sent = json.dumps(calls, ensure_ascii=False)
            R.check('audio' not in sent and 'Alors' not in sent and 'voilà' not in sent, f'{theme} libre : ni audio ni dictée brute envoyés')
            R.check(page.locator('.pimp-row', has_text='Zorglub').locator('.cell__title').inner_text() == 'Curl barre', f'{theme} libre : ligne relue par l\'IA')
            shot(page, LOT, f'dictee-libre-ia-iPhone_13-{theme}')
            page.click('[data-action="pimp-edit-text"]')
            page.wait_for_selector('#pimpText')
            value = page.input_value('#pimpText')
            R.check(value.split('\n')[0].lower().startswith('séance push') and len(value.split('\n')) == 5, f'{theme} Modifier le texte : une ligne par exercice « {value[:120]} »')
            R.check(not page.errors, f'{theme} dictée libre : aucune erreur JS {page.errors}')
        finally:
            ctx.__exit__(None, None, None)


run_main(R, [t_import_texte], once=[t_corriger_enregistrer, t_pdf, t_photo_dictee, t_dictee_libre, t_photos_dix, t_limites_reglages, t_aide_ia, t_aide_ia_photo, t_aide_ia_photos])
