"""Défis (docs/DEFIS.md) : section de l'accueil, ajout d'un toucher avec Annuler (délai de garde), fiche (chiffres,
calendrier, jour corrigé), vidéo de chaque défi qui a une animation ou une vidéo, création depuis la bibliothèque, 4 défis au plus, pause et arrêt, passage de minuit, ligne
« Lancer un défi » sans défi, texte agrandi sur iPhone SE, récap du mois avec et sans le bloc Défis (réglage).

Captures : $PPL_SCRATCH/shots/lotdefis/ (clair et sombre).
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_defis.py (ou run_all.py defis).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'defis'
R = Results(LOT)
# Mercredi 4 novembre 2026, 18 h 30 à Paris (comme les captures du panel)
NOW = local_ms(2026, 11, 4, 18, 30, tz=PARIS)


def jour(now, n):
    return datetime.datetime.fromtimestamp(days_back_ms(now, n, 12, tz=PARIS) / 1000, ZoneInfo(PARIS)).date().isoformat()


def defis(now=NOW):
    """100 pompes par jour depuis 18 jours (2 jours manqués, 63 aujourd'hui) ; 20 tractions par jour depuis 8 jours (12)."""
    def ajout(k, n, h, nb):
        return {'id': f'e{k}{n}x{h}', 'n': nb, 'at': days_back_ms(now, n, h, tz=PARIS)}
    pompes = {}
    for n in range(18, 0, -1):
        pompes[jour(now, n)] = [ajout('p', n, 8, 40)] if n in (11, 6) else [ajout('p', n, 8, 30), ajout('p', n, 12, 40), ajout('p', n, 19, 30)]
    pompes[jour(now, 0)] = [ajout('p', 0, 8, 30), ajout('p', 0, 13, 33)]
    tractions = {jour(now, n): [ajout('t', n, 9, 10), ajout('t', n, 18, 10)] for n in range(8, 0, -1)}
    tractions[jour(now, 0)] = [ajout('t', 0, 9, 12)]
    return {
        'dpompes1': {'id': 'dpompes1', 'name': 'Pompes', 'measure': 'reps', 'goals': [{'from': jour(now, 18), 'n': 100}], 'start': jour(now, 18),
                     'length': 30, 'remind': None, 'pauses': [], 'at': days_back_ms(now, 18, 8, tz=PARIS), 'log': pompes, 'gone': []},
        'dtract01': {'id': 'dtract01', 'name': 'Tractions pronation', 'measure': 'reps', 'goals': [{'from': jour(now, 8), 'n': 20}], 'start': jour(now, 8),
                     'length': 0, 'remind': None, 'pauses': [], 'at': days_back_ms(now, 8, 9, tz=PARIS), 'log': tractions, 'gone': []},
    }


def data_json(now=NOW, with_defis=True, **extra):
    d = ppl_v2_today(now_ms=now)
    if with_defis:
        d['defis'] = defis(now)
    d.update(extra)
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def nb(v):
    return (v or '').replace(' ', ' ').replace(' ', ' ')


def open_app(page, theme, ppl_v2):
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra={'ppl_welcome_seen': '1'})
    settle(page)


def total(page, did='dpompes1', day=None):
    return page.evaluate('([i, d]) => defiDayTotal(data.defis[i], d || localISO())', [did, day])


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect();
            // Jour du calendrier : 1/7 de la largeur (sept colonnes toujours), 44 pt de haut
            return e.matches('.defi-cal__btn') ? r.height < 44 : r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def cut_texts(page, scope):
    return page.evaluate("""s => [...document.querySelectorAll(s + ' *')].filter(e => e.offsetParent && e.children.length === 0
        && e.textContent.trim() && !e.matches('input, textarea, svg, use, .sr-text') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""", scope)


def layout(page, t, name, scope):
    R.check(no_hscroll(page), f'{t} {name} : pas de défilement horizontal')
    st = small_targets(page, f'{scope} button')
    R.check(not st, f'{t} {name} : cibles de 44 pt {st}')
    ct = cut_texts(page, scope)
    R.check(not ct, f'{t} {name} : aucun texte coupé {ct}')
    R.check(not page.errors, f'{t} {name} : aucune erreur JS {page.errors[:2]}')


def unlabeled(page, scope):
    """Boutons sans nom parlé (VoiceOver) : ni texte ni aria-label."""
    return page.evaluate("""s => [...document.querySelectorAll(s + ' button')].filter(e => e.offsetParent)
        .filter(e => !(e.getAttribute('aria-label') || e.textContent).trim()).length""", scope)


def big_text(page):
    page.add_style_tag(content='html { font-size: 33px !important; }')
    page.evaluate("window.dispatchEvent(new Event('resize'))")
    settle(page)


def t_parcours(bench, eng, dev, theme):
    """Accueil : deux cartes ; « +10 » ajoute tout de suite, Annuler ignoré pendant le délai de garde puis retire ;
    fiche : chiffres, calendrier, mention Progrès, jour passé corrigé."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, data_json())
        page.locator('#homeDefis').scroll_into_view_if_needed()
        cards = page.locator('.defis-home .defi-card')
        R.check(cards.count() == 2, f'{t} accueil : deux défis ({cards.count()})')
        val = nb(page.inner_text('.defi-card:first-child .defi-card__val'))
        R.check(val.replace('\n', ' ') == '63 / 100 reps', f'{t} accueil : « 63 / 100 reps » ({val!r})')
        steps = [nb(x) for x in page.locator('.defi-card:first-child .defi-add').all_inner_texts()]
        R.check(steps == ['+5', '+10', '+20', 'Autre'], f'{t} pas de 100 pompes {steps}')
        steps = [nb(x) for x in page.locator('.defi-card:nth-child(2) .defi-add').all_inner_texts()]
        R.check(steps == ['+1', '+5', 'Autre'], f'{t} pas de 20 tractions {steps}')
        R.check('5 jours de suite' in page.inner_text('.defi-card:first-child .defi-foot'), f'{t} série : 5 jours de suite')
        layout(page, t, 'accueil', '.defis-home')
        R.check(unlabeled(page, '.defis-home') == 0, f'{t} VoiceOver : chaque bouton a un nom')
        shot(page, LOT, f'1-accueil-{t}')
        page.click('[data-action="defi-add"][data-id="dpompes1"][data-n="10"]')
        R.check(total(page) == 73, f'{t} « +10 » : 73 ({total(page)})')
        R.check(page.locator('.defi-card:first-child .defi-foot__undo').count() == 1, f'{t} Annuler à la place de la série')
        page.click('.defi-card:first-child .defi-foot__undo')
        R.check(total(page) == 73, f'{t} Annuler touché trop vite (double toucher) : ignoré')
        page.wait_for_timeout(800)
        shot(page, LOT, f'2-ajout-{t}')
        page.click('.defi-card:first-child .defi-foot__undo')
        settle(page)
        R.check(total(page) == 63, f'{t} Annuler : retiré ({total(page)})')
        R.check('5 jours de suite' in page.inner_text('.defi-card:first-child .defi-foot'), f'{t} la série revient')
        # Fiche
        page.click('[data-action="defi-open"][data-id="dpompes1"]')
        page.wait_for_selector('.defi-view')
        txt = nb(page.inner_text('.defi-view'))
        for want in ('Jours tenus', '16 sur 18', "Record d'un jour", 'Total', "n'entre pas dans Progrès", 'Tenu', 'Manqué', 'Jour 19 sur 30'):
            R.check(want in txt, f'{t} fiche : « {want} »')
        R.check(page.locator('.defi-cal__dot--done').count() >= 3, f'{t} calendrier : jours tenus en vert')
        layout(page, t, 'fiche', '.defi-view')
        R.check(unlabeled(page, '.defi-view') == 0, f'{t} fiche VoiceOver : chaque bouton a un nom')
        shot(page, LOT, f'3-fiche-{t}')
        # Mois précédent : les jours manqués d'octobre
        page.click('.defi-cal__nav[aria-label="Mois précédent"]')
        settle(page)
        R.check(page.locator('.defi-cal__dot--missed').count() == 2, f'{t} octobre : 2 jours manqués ({page.locator(".defi-cal__dot--missed").count()})')
        page.locator('.defi-cal').scroll_into_view_if_needed()
        shot(page, LOT, f'4-calendrier-{t}')
        # Corriger le jour manqué le plus récent (6 jours avant)
        d6 = jour(NOW, 6)
        page.click(f'.defi-cal__btn[data-day="{d6}"]')
        page.wait_for_selector('.ios-dialog__input')
        page.fill('.ios-dialog__input', '100')
        tap_dialog(page, 'OK')
        R.check(total(page, day=d6) == 100, f'{t} jour corrigé : 100 ({total(page, day=d6)})')
        R.check(page.evaluate("defiStats(data.defis.dpompes1).held") == 17, f'{t} 17 jours tenus après correction')
        page.locator('.toast__action').click()
        settle(page)
        R.check(total(page, day=d6) == 40, f'{t} correction annulée : 40')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


# Vidéo (ou animation 3D) en tête de la fiche : elle doit vraiment jouer, l'affiche partie. Signalé sur iPhone le 30/11 :
# l'écran du défi n'appelait pas mountExerciseVideo, la vidéo ne partait pas seule et jouait cachée sous l'affiche
VIDEO_PLAYING = """() => { const f = document.querySelector('.defi-view .exvideo'), v = f?.querySelector('video');
    return !!v && v.readyState >= 2 && v.currentTime > 0.3 && !v.paused && f.classList.contains('exvideo--ready'); }"""
VIDEO_STATE = """() => { const f = document.querySelector('.defi-view .exvideo'), v = f?.querySelector('video');
    return v ? { rs: v.readyState, t: Math.round(v.currentTime * 100) / 100, paused: v.paused, ready: f.classList.contains('exvideo--ready'),
                 poster: getComputedStyle(f.querySelector('.exvideo__poster')).display } : null; }"""


def defi_of(name, now=NOW):
    return {'id': 'dvideo01', 'name': name, 'measure': 'reps', 'goals': [{'from': jour(now, 3), 'n': 20}], 'start': jour(now, 3),
            'length': 0, 'remind': None, 'pauses': [], 'at': days_back_ms(now, 3, 9, tz=PARIS), 'log': {}, 'gone': []}


def t_video(bench, eng, dev, theme):
    """Chaque exercice qui peut être un défi et qui a une vidéo ou une animation 3D (suggestions des défis, animations
    de l'app, vidéos de coach du manifeste) : sur la fiche du défi, lecture automatique, readyState et currentTime
    qui avancent, affiche retirée ; ❚❚ met en pause. Sans vidéo : aucun lecteur vide."""
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, data_json())
        page.click('[data-action="defi-open"][data-id="dtract01"]')
        page.wait_for_selector('.defi-view .exvideo')
        page.locator('.defi-view .exvideo').scroll_into_view_if_needed()
        try:
            page.wait_for_function(VIDEO_PLAYING, timeout=8000)
            ok = True
        except Exception:
            ok = False
        R.check(ok, f'{t} défi tractions : la vidéo joue seule, affiche retirée {page.evaluate(VIDEO_STATE)}')
        t1 = page.evaluate("document.querySelector('.defi-view video').currentTime")
        page.wait_for_timeout(400)
        R.check(page.evaluate("document.querySelector('.defi-view video').currentTime") != t1, f'{t} défi tractions : currentTime avance')
        shot(page, LOT, f'7-video-tractions-{t}')
        page.click('.defi-view .exvideo__play')
        # L'événement « pause » arrive après le toucher (tâche suivante) : le bouton change alors de nom
        try:
            page.wait_for_function("""() => document.querySelector('.defi-view video').paused
                && document.querySelector('.defi-view .exvideo__play').getAttribute('aria-label').startsWith('Lire')""", timeout=3000)
            ok = True
        except Exception:
            ok = False
        R.check(ok, f'{t} toucher : pause, bouton « Lire »')
        names = page.evaluate("""() => [...new Set([...DEFI_SUGGESTIONS.map(s => s.name), ...Object.keys(EXERCISE_ANIMS), ...exerciseVideos.keys()])]""")
        with_media = 0
        for name in names:
            page.evaluate("d => { data.defis = { [d.id]: d }; save(); navigate(makeRoute('defi', d.id)); }", defi_of(name))
            page.wait_for_selector('.defi-view')
            settle(page)
            has = page.evaluate("n => !!exerciseVideoHtml(n)", name)
            if not has:
                R.check(page.locator('.defi-view .exvideo').count() == 0, f'{t} défi {name} : sans vidéo, aucun lecteur')
                continue
            with_media += 1
            page.locator('.defi-view .exvideo').scroll_into_view_if_needed()
            try:
                page.wait_for_function(VIDEO_PLAYING, timeout=8000)
                ok = True
            except Exception:
                ok = False
            R.check(ok, f'{t} défi {name} : la vidéo joue {page.evaluate(VIDEO_STATE)}')
        R.check(with_media >= 5, f'{t} au moins 5 défis avec vidéo vérifiés ({with_media})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_creation(bench):
    """« Nouveau défi » : suggestions en tête, Dips, objectif proposé, Lancer ; au 4e défi, plus de « Nouveau défi »."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    with bench.frozen_page(NOW, eng, 'iPhone 13', 'light') as page:
        open_app(page, 'light', data_json())
        page.click('[data-action="defi-new"]')
        page.wait_for_selector('.sess-sheet--addex .ax__hint')
        hints = page.locator('.sess-sheet--addex .ax__hint').all_inner_texts()
        R.check(hints[:1] == ['Suggestions'], f'création : suggestions en tête {hints[:2]}')
        names = page.locator('.sess-sheet--addex .ax__item').all_inner_texts()[:4]
        R.check(any('Dips' in n for n in names) and not any(n.startswith('Pompes\n') for n in names), f'création : pompes déjà en cours, pas proposées {names}')
        R.check(page.locator('#axSets').count() == 0, 'création : pas de réglage « Séries »')
        page.click('.sess-sheet--addex [data-action="ax-pick"][data-name="Dips"]')
        page.wait_for_selector('.defi-form')
        R.check(page.input_value('#defiGoal') == '50', 'objectif proposé : 50')
        page.fill('#defiGoal', '0')
        page.click('.sheet__btn--confirm')
        R.check('de 1 à' in page.inner_text('#defiErr'), 'objectif 0 refusé, dit sous le champ')
        page.fill('#defiGoal', '40')
        page.click('.defi-form [data-len="60"]')
        shot(page, LOT, '5-creation')
        page.click('.sheet__btn--confirm')
        page.wait_for_timeout(500)
        dips = page.evaluate("defiList(data).find(c => c.name === 'Dips')?.id")
        card = page.locator(f'.defi-card[data-id="{dips}"]')
        R.check(card.count() == 1 and 'defi-card--new' in (card.get_attribute('class') or ''), 'Lancer : carte du nouveau défi mise en avant')
        inview = card.evaluate("e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }")
        R.check(inview, 'Lancer : l\'accueil défile jusqu\'à la carte de Dips')
        said = page.evaluate("document.getElementById('sr-polite')?.textContent || ''")
        R.check(said == 'Dips lancé, 40 répétitions par jour', f'Lancer : annonce VoiceOver ({said!r})')
        shot(page, LOT, '5b-lance')
        settle(page)
        R.check(page.evaluate("defiList(data).map(c => [c.name, defiGoal(c), c.length])") == [['Pompes', 100, 30], ['Tractions pronation', 20, 0], ['Dips', 40, 60]],
                f'trois défis {page.evaluate("defiList(data).map(c => c.name)")}')
        page.evaluate("defiCreate(data, { name: 'Burpees', goal: 30 }); save(); render()")
        settle(page)
        R.check(page.locator('[data-action="defi-new"]').count() == 0, '4 défis : plus de « Nouveau défi »')
        R.check(not page.errors, f'création : aucune erreur JS {page.errors[:2]}')
    # Sans défi : Pompes en tête des suggestions
    with bench.frozen_page(NOW, eng, 'iPhone 13', 'dark') as page:
        open_app(page, 'dark', data_json(with_defis=False))
        page.click('[data-action="defi-new"]')
        page.wait_for_selector('.sess-sheet--addex .ax__item')
        first = page.locator('.sess-sheet--addex .ax__item').first.get_attribute('data-name')
        R.check(first == 'Pompes', f'suggestions : Pompes en tête ({first!r})')


def t_pause_arret(bench):
    """Pause : la carte dit « En pause » sans boutons ; Arrêter (confirmation) : dans Défis terminés, Annuler le remet."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    with bench.frozen_page(NOW, eng, 'iPhone 13', 'dark') as page:
        open_app(page, 'dark', data_json())
        page.click('[data-action="defi-open"][data-id="dtract01"]')
        page.wait_for_selector('.defi-view')
        page.click('[data-action="defi-pause"]')
        settle(page)
        R.check(page.evaluate("defiPaused(data.defis.dtract01)") is True, 'en pause')
        page.click('.navbar [data-action="back"]')
        settle(page)
        card = page.locator('.defi-card--paused')
        R.check(card.count() == 1 and 'En pause' in card.inner_text(), 'accueil : « En pause »')
        R.check(card.locator('.defi-add').count() == 0, 'en pause : pas de boutons')
        page.click('[data-action="defi-open"][data-id="dpompes1"]')
        page.wait_for_selector('.defi-view')
        page.locator('[data-action="defi-stop"]').scroll_into_view_if_needed()
        page.click('[data-action="defi-stop"]')
        tap_dialog(page, 'Arrêter le défi')
        page.wait_for_selector('.view.dashboard')
        R.check(page.evaluate("defiList(data).length") == 1 and page.locator('[data-action="defi-ended"]').count() == 1, 'arrêté : ligne Défis terminés')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate("defiList(data).length") == 2, 'Annuler : défi remis')
        R.check(not page.errors, f'pause : aucune erreur JS {page.errors[:2]}')


def t_termines(bench):
    """Écran Défis terminés (defis-ended) : ligne de l'accueil, liste (jours tenus, total), fiche d'un défi terminé
    (« Terminé le … », Relancer), retour à la liste ; sombre et clair."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    for theme in ('dark', 'light'):
        t = tag('iPhone 13', theme)
        d = defis()
        d['dpompes1']['endedAt'] = days_back_ms(NOW, 2, 20, tz=PARIS)
        with bench.frozen_page(NOW, eng, 'iPhone 13', theme) as page:
            open_app(page, theme, data_json(with_defis=False, defis=d))
            row = page.locator('[data-action="defi-ended"]')
            R.check(row.count() == 1 and 'Défis terminés' in row.inner_text(), f'{t} accueil : ligne « Défis terminés »')
            row.scroll_into_view_if_needed()
            row.click()
            page.wait_for_selector('.view [data-action="defi-open"][data-id="dpompes1"]')
            settle(page)
            R.check(page.evaluate('currentView()') == 'defis-ended', f'{t} écran defis-ended ouvert')
            title = page.evaluate("document.querySelector('[data-action=\"defi-open\"][data-id=\"dpompes1\"]').closest('.view').querySelector('.navbar__large')?.textContent || ''")
            R.check(title.strip() == 'Défis terminés', f'{t} grand titre « Défis terminés » ({title!r})')
            cell = nb(page.locator('[data-action="defi-open"][data-id="dpompes1"]').inner_text())
            R.check('Pompes' in cell and 'jours tenus' in cell and 'au total' in cell, f'{t} liste : nom, jours tenus et total ({cell!r})')
            R.check(page.locator('.view [data-action="defi-open"][data-id="dtract01"]').count() == 0, f'{t} liste : le défi en cours n\'y est pas')
            R.check(no_hscroll(page), f'{t} Défis terminés : pas de défilement horizontal')
            st = small_targets(page, '.view [data-action="defi-open"]')
            R.check(not st, f'{t} Défis terminés : cibles de 44 pt {st}')
            shot(page, LOT, f'10-termines-{t}')
            page.click('[data-action="defi-open"][data-id="dpompes1"]')
            page.wait_for_selector('.defi-view .defi-hero--ended')
            settle(page)
            hero = page.inner_text('.defi-hero--ended')
            R.check('Terminé le' in hero, f'{t} fiche du défi terminé : « Terminé le » ({hero!r})')
            R.check(page.locator('[data-action="defi-restart"]').count() == 1 and page.locator('[data-action="defi-add"]').count() == 0,
                    f'{t} fiche du défi terminé : Relancer, aucun ajout')
            page.click('.navbar [data-action="back"]')
            page.wait_for_selector('.view [data-action="defi-open"][data-id="dpompes1"]')
            R.check(not page.errors, f'{t} Défis terminés : aucune erreur JS {page.errors[:2]}')


def t_minuit(bench):
    """Accueil ouvert à 23 h 59 : après minuit, le jour repart de zéro et l'ajout va au nouveau jour."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    eve = local_ms(2026, 11, 4, 23, 59, tz=PARIS)
    with bench.frozen_page(eve, eng, 'iPhone 13', 'dark') as page:
        open_app(page, 'dark', data_json(eve))
        page.click('[data-action="defi-add"][data-id="dpompes1"][data-n="5"]')
        settle(page)
        page.clock.run_for(120_000)
        settle(page)
        val = nb(page.inner_text('.defi-card:first-child .defi-card__val')).replace('\n', ' ')
        R.check(val == '0 / 100 reps', f'minuit : 0 / 100 ({val!r})')
        R.check(page.locator('.defi-card:first-child .defi-ring__arc').count() == 0, 'minuit : anneau vide à 0')
        page.click('[data-action="defi-add"][data-id="dpompes1"][data-n="5"]')
        settle(page)
        R.check([total(page, day='2026-11-04'), total(page, day='2026-11-05')] == [68, 5], 'minuit : chaque ajout sur son jour')
        R.check(not page.errors, f'minuit : aucune erreur JS {page.errors[:2]}')


def t_vide_et_xl(bench):
    """Sans défi : une seule ligne « Lancer un défi », pas de carte vide. iPhone SE, texte AX33 : rien de coupé."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone SE']
    for theme in ('light', 'dark'):
        t = f'SE-{theme}'
        with bench.frozen_page(NOW, eng, 'iPhone SE', theme) as page:
            open_app(page, theme, data_json(with_defis=False))
            sec = page.locator('.defis-home')
            R.check(sec.locator('button').count() == 1 and 'Lancer un défi' in sec.inner_text(), f'{t} vide : une ligne')
            R.check(sec.locator('.defi-card').count() == 0, f'{t} vide : pas de carte')
            sec.scroll_into_view_if_needed()
            shot(page, LOT, f'6-vide-{t}')
            page.evaluate(f"data.defis = {json.dumps(defis())}; save(); render()")
            settle(page)
            big_text(page)
            page.locator('#homeDefis').scroll_into_view_if_needed()
            layout(page, t, 'accueil AX33', '.defis-home')
            shot(page, LOT, f'7-accueil-xl-{t}')
            page.click('[data-action="defi-open"][data-id="dpompes1"]')
            page.wait_for_selector('.defi-view')
            layout(page, t, 'fiche AX33', '.defi-view')
            shot(page, LOT, f'8-fiche-xl-{t}')


def t_progres(bench):
    """Les reps des défis ne comptent pas dans Progrès : historique et séries par muscle inchangés."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    with bench.frozen_page(NOW, eng, 'iPhone 13', 'light') as page:
        open_app(page, 'light', data_json(with_defis=False))
        before = page.evaluate("JSON.stringify([data.history.length, recapStats(recapPeriod('month', Date.now() - 20 * 86400000))?.sets])")
        page.evaluate(f"data.defis = {json.dumps(defis())}; save(); render()")
        page.click('[data-action="defi-add"][data-id="dpompes1"][data-n="20"]')
        after = page.evaluate("JSON.stringify([data.history.length, recapStats(recapPeriod('month', Date.now() - 20 * 86400000))?.sets])")
        R.check(before == after, f'Progrès inchangé ({before} → {after})')


def t_recap(bench):
    """Récap d'octobre : un écran Défis (total et jours tenus) ; réglage coupé : plus d'écran, ni dans le résumé."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    for theme in ('light', 'dark'):
        with bench.frozen_page(NOW, eng, 'iPhone 13', theme) as page:
            open_app(page, theme, data_json())
            ids = page.evaluate("recapPages(recapStats(recapPeriodFromKey('m2026-10'))).map(p => p.id)")
            R.check('defis' in ids, f'{theme} récap d\'octobre : écran Défis ({ids})')
            pg = page.evaluate("recapPages(recapStats(recapPeriodFromKey('m2026-10'))).find(p => p.id === 'defis')")
            R.check(pg and pg['title'] == 'Pompes' and 'jours tenus sur' in pg['caption'], f'{theme} écran Défis : {pg and pg["caption"]}')
            R.check(pg and pg['kicker'] == 'DÉFIS EN OCTOBRE', f'{theme} titre de l\'écran : la période dite (« Défis en octobre »), pas « ce mois-ci » ({pg and pg["kicker"]})')
            # Chiffres d'octobre : 15 jours du défi (17 au 31), 2 manqués (le 24 et le 29 octobre) ; tractions : 5 jours tenus (27 au 31)
            want = page.evaluate("""() => { const c = data.defis.dpompes1; let t = 0, held = 0;
                for (let d = '2026-10-17'; d <= '2026-10-31'; d = defiAddDays(d, 1)) { const x = defiDayTotal(c, d); t += x; if (x >= 100) held++; } return [t, held]; }""")
            R.check(pg and pg['value'].replace('\u202f', ' ') == f"{want[0]:,}".replace(',', ' ') and pg['caption'] == f'{want[1]} jours tenus sur 15',
                    f'{theme} chiffres d\'octobre : {pg and pg["value"]} reps, {pg and pg["caption"]} (attendu {want})')
            page.evaluate("openRecap('m2026-10')")
            page.wait_for_selector('.recap')
            page.evaluate(f"recapIndex = {ids.index('defis')}; render()")
            page.wait_for_timeout(1200)
            R.check(page.locator('.recap-page.is-active[data-id="defis"]').count() == 1, f'{theme} écran Défis affiché')
            shot(page, LOT, f'9-recap-defis-{theme}')
            # Image partagée de cet écran (canvas de la story)
            png = page.evaluate("""async () => { const st = recapStats(recapPeriodFromKey('m2026-10'));
                const pg = recapPages(st).find(p => p.id === 'defis'); const { canvas: c } = await renderRecapStory(pg, st);
                return c.toDataURL('image/png'); }""")
            if theme == 'dark' and png:
                import base64
                d = os.path.join(SHOTS, 'lot' + LOT)
                os.makedirs(d, exist_ok=True)
                with open(os.path.join(d, '9-recap-defis-image.png'), 'wb') as f:
                    f.write(base64.b64decode(png.split(',', 1)[1]))
            R.check(bool(png), f'{theme} image partagée de l\'écran Défis dessinée')
            R.check(not page.errors, f'{theme} récap : aucune erreur JS {page.errors[:2]}')
            # Réglage : Réglages › Apparence › Défis dans les récaps
            page.evaluate("navigate('settings')")
            page.wait_for_selector('[data-action="setting-defis-recap"]')
            R.check(page.get_attribute('[data-action="setting-defis-recap"]', 'aria-checked') == 'true', f'{theme} réglage allumé par défaut')
            page.locator('[data-action="setting-defis-recap"]').scroll_into_view_if_needed()
            page.click('[data-action="setting-defis-recap"]')
            settle(page)
            shot(page, LOT, f'10-reglage-{theme}')
            # À l'écran (récap rouvert après le réglage) et dans l'image partagée : plus d'écran Défis
            page.evaluate("openRecap('m2026-10')")
            page.wait_for_selector('.recap')
            R.check(page.locator('.recap-page[data-id="defis"]').count() == 0, f'{theme} réglage coupé : écran Défis retiré du récap affiché')
            summary_alt = page.locator('.recap-page[data-id="summary"]').get_attribute('aria-label') or ''
            R.check('Défi' not in summary_alt, f'{theme} réglage coupé : image partagée du résumé sans défi')
            shot(page, LOT, f'11-recap-sans-{theme}')
            page.evaluate("navigate('settings')")
            ids = page.evaluate("recapPages(recapStats(recapPeriodFromKey('m2026-10'))).map(p => p.id)")
            lines = page.evaluate("recapPages(recapStats(recapPeriodFromKey('m2026-10'))).at(-1).lines.map(l => l[0]).join('|')")
            R.check('defis' not in ids and 'Défi' not in lines, f'{theme} réglage coupé : pas de bloc ({ids})')
            # Mois sans défi (septembre) : jamais de bloc vide
            page.click('[data-action="setting-defis-recap"]')
            sept = page.evaluate("(recapPages(recapStats(recapPeriodFromKey('m2026-09'))) || []).map(p => p.id)")
            R.check('defis' not in sept, f'{theme} septembre sans défi : pas de bloc')


def t_duree(bench):
    """Durée au choix : « Personnalisée », 6 semaines puis 45 jours, sur iPhone 13 (WebKit), en clair et en sombre.
    Textes dans l'unité choisie (« 6 semaines », jamais « 42 jours »), bornes dites sous le champ, segmenté qui tient
    dans la largeur, cibles de 44 pt ; Modifier rouvre la durée personnalisée."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone 13']
    for theme in ('dark', 'light'):
        t = f'durée {theme}'
        with bench.frozen_page(NOW, eng, 'iPhone 13', theme) as page:
            open_app(page, theme, data_json(with_defis=False))

            def form(name):
                page.click('[data-action="defi-new"]')
                page.wait_for_selector('.sess-sheet--addex .ax__item')
                page.click(f'.sess-sheet--addex [data-action="ax-pick"][data-name="{name}"]')
                page.wait_for_selector('.defi-form')
                settle(page)

            # 6 semaines (Pompes)
            form('Pompes')
            R.check(page.locator('.defi-form__custom').is_hidden(), f'{t} : durée personnalisée cachée tant qu\'on ne la choisit pas')
            page.click('.defi-form [data-len="custom"]')
            R.check(page.locator('.defi-form__custom').is_visible(), f'{t} : « Personnalisée » montre le nombre et l\'unité')
            fits = page.evaluate("[...document.querySelectorAll('.defi-form__len, .defi-form__lencell, .defi-form__unitseg, .defi-form__len .segmented__btn, .defi-form__unitseg .segmented__btn')].every(e => e.scrollWidth <= e.clientWidth + 1)")
            R.check(fits, f'{t} : « Personnalisée » et la ligne de la durée tiennent dans la largeur')
            R.check(page.get_attribute('.defi-form [data-unit="w"]', 'aria-pressed') == 'true' and page.input_value('#defiLenN') == '6',
                    f'{t} : proposé 6 semaines')
            foot = nb(page.inner_text('#defiLenFoot'))
            R.check(foot == 'De 1 à 52 semaines. Dernier jour : mardi 15 décembre.', f'{t} : bornes et dernier jour ({foot!r})')
            R.check(not small_targets(page, '.defi-form button, .defi-form input'), f'{t} : cibles de 44 pt {small_targets(page, ".defi-form button, .defi-form input")}')
            page.fill('#defiLenN', '53')
            page.click('.sheet__btn--confirm')
            R.check(nb(page.inner_text('#defiErr')) == 'Durée : de 1 à 52 semaines.', f'{t} : 53 semaines refusé, dit sous le champ')
            page.fill('#defiLenN', '6')
            R.check(page.inner_text('#defiErr') == '', f'{t} : message retiré à la correction')
            shot(page, LOT, f'12-duree-6-semaines-{theme}')
            page.click('.sheet__btn--confirm')
            page.wait_for_function("!document.querySelector('.sheet-root')")
            settle(page)
            c = page.evaluate("(() => { const c = defiList(data).find(x => x.name === 'Pompes'); return c && [c.days, c.unit || null, c.length]; })()")
            R.check(c == [42, 'w', 0], f'{t} : 6 semaines enregistrées en 42 jours, unité gardée ({c})')
            pid = page.evaluate("defiList(data).find(x => x.name === 'Pompes').id")
            page.click(f'[data-action="defi-open"][data-id="{pid}"]')
            page.wait_for_selector('.defi-view')
            goal, hero = nb(page.inner_text('.defi-view__goal')), nb(page.inner_text('.defi-hero__len'))
            R.check('6 semaines' in goal and '42' not in goal, f'{t} : fiche « 6 semaines » ({goal!r})')
            R.check(hero == 'Semaine 1 sur 6', f'{t} : « Semaine 1 sur 6 » ({hero!r})')
            shot(page, LOT, f'13-fiche-6-semaines-{theme}')
            # Modifier : la durée personnalisée est rouverte telle quelle
            page.click('[data-action="defi-edit"]')
            page.wait_for_selector('.defi-form')
            settle(page)
            R.check(page.get_attribute('.defi-form [data-len="custom"]', 'aria-pressed') == 'true' and page.input_value('#defiLenN') == '6'
                    and page.get_attribute('.defi-form [data-unit="w"]', 'aria-pressed') == 'true', f'{t} : Modifier rouvre 6 semaines')
            page.click('.sheet__btn--cancel')
            page.wait_for_function("!document.querySelector('.sheet-root')")
            settle(page)
            page.click('.navbar [data-action="back"]')
            settle(page)

            # 45 jours (Dips)
            form('Dips')
            page.click('.defi-form [data-len="custom"]')
            page.click('.defi-form [data-unit="d"]')
            page.fill('#defiLenN', '45')
            foot = nb(page.inner_text('#defiLenFoot'))
            R.check(foot == 'De 1 à 365 jours. Dernier jour : vendredi 18 décembre.', f'{t} : 45 jours, dernier jour ({foot!r})')
            R.check(page.get_attribute('#defiLenN', 'aria-label') == 'Durée, en jours', f'{t} : VoiceOver dit l\'unité')
            shot(page, LOT, f'14-duree-45-jours-{theme}')
            page.click('.sheet__btn--confirm')
            page.wait_for_function("!document.querySelector('.sheet-root')")
            settle(page)
            c = page.evaluate("(() => { const c = defiList(data).find(x => x.name === 'Dips'); return c && [c.days, c.unit || null, c.length, defiLastDay(c)]; })()")
            R.check(c == [45, None, 0, '2026-12-18'], f'{t} : 45 jours enregistrés ({c})')
            did = page.evaluate("defiList(data).find(x => x.name === 'Dips').id")
            page.click(f'[data-action="defi-open"][data-id="{did}"]')
            page.wait_for_selector('.defi-view')
            goal, hero = nb(page.inner_text('.defi-view__goal')), nb(page.inner_text('.defi-hero__len'))
            R.check('45 jours' in goal and hero == 'Jour 1 sur 45', f'{t} : fiche « 45 jours », « Jour 1 sur 45 » ({goal!r}, {hero!r})')
            shot(page, LOT, f'15-fiche-45-jours-{theme}')
            R.check(no_hscroll(page), f'{t} : pas de défilement horizontal')
            R.check(not page.errors, f'{t} : aucune erreur JS {page.errors[:2]}')
    # iPhone SE, texte AX33 : la durée personnalisée passe en colonne, rien de coupé
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone SE']
    with bench.frozen_page(NOW, eng, 'iPhone SE', 'light') as page:
        open_app(page, 'light', data_json(with_defis=False))
        big_text(page)
        page.click('[data-action="defi-new"]')
        page.wait_for_selector('.sess-sheet--addex .ax__item')
        page.click('.sess-sheet--addex [data-action="ax-pick"][data-name="Pompes"]')
        page.wait_for_selector('.defi-form')
        page.click('.defi-form [data-len="custom"]')
        page.locator('.defi-form__custom').scroll_into_view_if_needed()
        layout(page, 'SE-light', 'durée personnalisée AX33', '.defi-form')
        shot(page, LOT, '16-duree-xl-SE-light')


if __name__ == '__main__':
    run_main(R, [t_parcours, t_video], once=[t_creation, t_duree, t_pause_arret, t_termines, t_minuit, t_vide_et_xl, t_progres, t_recap])
