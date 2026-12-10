"""Muscles : silhouette de Progrès, séries par muscle, muscles des exercices (listes, fiche, choix)."""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
import fixtures
fixtures.REAL_ANIMATIONS = True   # vérifie des animations elles-mêmes : pas d'accélération (fixtures.FAST_ANIMATIONS)

LOT = 'muscles'
R = Results(LOT)
APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MUSCLE_IDS = ['chest', 'front_delts', 'side_delts', 'rear_delts', 'traps', 'lats', 'lower_back', 'biceps', 'brachialis',
              'triceps', 'forearms', 'abs', 'obliques', 'glutes', 'quads', 'hamstrings', 'adductors', 'calves']


def tag(device, theme):
    return f'{device}-{theme}'


# Onglets dans l'ordre de TABS (js/ui/router.js), désignés par leur nom et non par leur rang
TAB_NAMES = ['train', 'history', 'progress', 'program', 'friends']


def tab(page, i):
    t = page.locator(f'.tabbar [data-tab="{TAB_NAMES[i]}"]')
    t.click()
    settle(page)
    t.click()
    settle(page)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def heat(page, muscle):
    """Opacité de chaleur d'un muscle dans la carte de Progrès (0 : neutre, aucun calque coloré)."""
    # Personnage détaillé de Progrès (affichage-e) : le palier le plus haut des sous-muscles du muscle (0 : neutre)
    return page.evaluate("""m => {
        const zs = [...document.querySelectorAll(`.mcard__map [data-muscle="${m}"]`)];
        return Math.max(0, ...zs.map(z => z.dataset.heat ? parseFloat(z.dataset.heat) : (parseInt(z.dataset.level) || 0) / MUSCLE_LEVEL_MAX));
    }""", muscle)


def next_sunday_evening_ms():
    """Dimanche prochain à 20 h (heure locale), en millisecondes"""
    import datetime
    d = datetime.datetime.now().replace(hour=20, minute=0, second=0, microsecond=0)
    d += datetime.timedelta(days=(6 - d.weekday()) % 7 or 7)
    return int(d.timestamp() * 1000)


def t_progress(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        # Historique : push il y a 8 jours, pull il y a 6, legs il y a 4. Horloge figée un dimanche soir :
        # « Cette semaine » part du lundi, pull et legs y sont, push (vendredi d'avant) non
        sunday = next_sunday_evening_ms()
        page.clock.install(time=sunday / 1000)
        seed(page, theme, ppl_v2_today_json(now_ms=sunday))
        tab(page, 2)
        card = page.locator('.mcard')
        R.check(card.count() == 1, f'{t} carte « Muscles » dans Progrès')
        # Cartes des groupes en tête : force en 3 mois (ou « Stable », « Pas assez de séances »), séries par semaine,
        # libellé VoiceOver complet (le texte visible et la vignette sont masqués à VoiceOver)
        grp = page.locator('.view.stats .pgrp')
        R.check(grp.count() == 6, f'{t} six cartes de groupes ({grp.count()})')
        labels = [grp.nth(i).get_attribute('aria-label') for i in range(grp.count())]
        pat = re.compile(r"^(Pectoraux|Dos|Épaules|Bras|Abdominaux|Jambes) : ([+−]\d+\u00a0% de force sur \d+ exercices?|Stable sur \d+ exercices?|Pas assez de séances) en 3 mois, (\d+) séries? par semaine$")
        R.check(all(pat.match(l or '') for l in labels), f'{t} libellés VoiceOver complets {labels[:2]}')
        vis = [' '.join(grp.nth(i).inner_text().split()) for i in range(grp.count())]
        R.check(all(pat.match(l).group(3) in v and pat.match(l).group(1) in v for l, v in zip(labels, vis) if pat.match(l)),
                f'{t} séries par semaine écrites comme lues {vis[:2]}')
        R.check(all('% de force' in v or 'Stable' in v or 'Pas assez' in v for v in vis), f'{t} force en % ou état écrit {vis}')
        R.check(page.evaluate("[...document.querySelectorAll('.pgrp img')].every(i => i.alt === '' && i.getAttribute('aria-hidden') === 'true')"),
                f'{t} vignettes des groupes décoratives')
        R.check(page.evaluate("[...document.querySelectorAll('.pgrp .mgc__text')].every(e => e.getAttribute('aria-hidden') === 'true')"),
                f'{t} texte des cartes lu une fois (intitulé du bouton)')
        # Toucher « Dos » : détail du groupe (grande vignette, force et les exercices qui la font, séries de ses muscles
        # dans l'unité de la carte), retour « Progrès », lien « Tous les muscles » ouvert en haut
        dos = next(l for l in labels if l.startswith('Dos : '))
        dos_sets = int(pat.match(dos).group(3))
        dos_trend = ' '.join(page.locator('.view.stats .pgrp[data-group="dos"] .pgrp__trend').inner_text().split())
        page.locator('.view.stats .pgrp[data-group="dos"]').click()
        page.wait_for_selector('.view.stats-group')
        g = page.evaluate("""() => { const v = document.querySelector('.view.stats-group'), img = v.querySelector('.exhero__img');
            const rows = [...v.querySelectorAll('.mrow')].map(r => +r.querySelector('.cell__value').textContent);
            const atlas = v.querySelector('.exhero .body-map--atlas[data-tiers="1"]');
            const parts = atlas ? [...atlas.querySelectorAll('.body-map__p, .body-map__ol')].map(e => atlasPart(e.dataset.part || e.dataset.ol)?.parent) : [];
            return { img: !img && !!atlas && atlas.getAttribute('aria-hidden') === 'true' && parts.length > 0 && parts.every(m => ['lats', 'traps', 'lower_back'].includes(m)),
                     title: v.querySelector('h1').textContent.trim(), back: document.querySelector('.navbar__back-label')?.textContent.trim(),
                     pct: v.querySelector('.sgrp__pct').textContent.replace(/\\s+/g, ' ').trim(), how: /12\\s+semaines/.test(v.querySelector('.sgrp__how')?.textContent || ''),
                     ex: v.querySelectorAll('[data-action="open-stats-ex"]').length, rows, muscles: [...v.querySelectorAll('.mrow')].map(r => r.dataset.muscle),
                     total: +v.querySelector('.sgrp__total .cell__value').textContent.trim(), unit: [...v.querySelectorAll('.group-title')].map(e => e.textContent.trim()),
                     sr: [...v.querySelectorAll('.mrow .visually-hidden')].map(e => e.textContent) }; }""")
        R.check(g['img'] and g['title'] == 'Dos' and g['back'] == 'Progrès', f'{t} détail du groupe : personnage détaillé, seulement les sous-muscles du groupe (panel t9), titre, retour « Progrès » {g}')
        R.check(g['pct'] == dos_trend and g['how'], f'{t} détail : même force que la carte ({dos_trend!r}) et son calcul {g["pct"]!r}')
        R.check(g['muscles'] == ['lats', 'traps', 'lower_back'] and sum(g['rows']) == dos_sets and g['total'] == dos_sets,
                f'{t} détail : séries par semaine des muscles = carte ({dos_sets}) {g["rows"]} {g["total"]!r}')
        R.check('Séries par semaine, moyenne sur 4 semaines' in g['unit'] and all('par semaine' in x for x in g['sr']), f'{t} détail : unité dite (écran et VoiceOver) {g["unit"]}')
        if g['ex']:
            page.locator('.view.stats-group [data-action="open-stats-ex"]').first.click()
            page.wait_for_selector('.view.stats-ex')
            R.check(page.locator('#exChart').count() == 1, f'{t} détail : un exercice ouvre sa courbe')
            page.click('[data-action="back"]')
            page.wait_for_selector('.view.stats-group')
        settle(page)   # fin du glissement d'entrée (l'écran arrive de la droite)
        R.check(no_hscroll(page), f'{t} détail du groupe : pas de défilement horizontal')
        # Légende des 3 états sous le personnage (grille t11 : « Objectif atteint 10+ » coupé à droite de la boîte)
        leg = page.evaluate("""() => { const box = document.querySelector('.view.stats-group .exhero--atlas').getBoundingClientRect();
            return [...document.querySelectorAll('.view.stats-group .exhero__legend .mlegend__item')].filter(e => { const r = document.createRange();
              r.selectNodeContents(e); return [...r.getClientRects()].some(c => c.right > box.right + 1 || c.left < box.left - 1); }).map(e => e.textContent.trim()); }""")
        R.check(not leg, f'{t} détail du groupe : légende entière dans la boîte {leg}')
        shot(page, LOT, f'detail-groupe-{t}')
        page.locator('.view.stats-group [data-action="go-stats-muscles"]').click()
        page.wait_for_selector('.view.stats-muscles')
        settle(page)
        top = page.evaluate("""() => { const seg = document.querySelector('.mdetail__seg').getBoundingClientRect(), bar = document.querySelector('#app .navbar').getBoundingClientRect();
            const v = id => +document.querySelector(`.mrow[data-muscle="${id}"] .cell__value`).textContent;
            return { y: scrollY, visible: seg.top >= bar.bottom - 1, dos: v('lats') + v('traps') + v('lower_back'),
                     title: [...document.querySelectorAll('.stats-muscles .group-title')].map(e => e.textContent.trim()), legend: !!document.querySelector('.stats-muscles .mlegend') }; }""")
        R.check(top['y'] < 2 and top['visible'], f'{t} « Tous les muscles » s\'ouvre en haut, sélecteur visible {top}')
        # Venu du groupe Dos (panel atlas-bas t4 : « ‹ Pectoraux » au-dessus des jambes) : ses lignes mises en avant, rien d'autre
        foc = page.evaluate("[...document.querySelectorAll('.stats-muscles .mrow--focus')].map(r => r.dataset.muscle).sort()")
        R.check(foc == ['lats', 'lower_back', 'traps'] and page.evaluate("document.querySelector('#app .navbar__back-label')?.dataset.full") == 'Dos',
                f'{t} « Tous les muscles » depuis Dos : ses muscles mis en avant, retour « Dos » {foc}')
        R.check(top['dos'] == dos_sets and 'Séries par semaine, moyenne sur 4 semaines' in top['title'] and top['legend'],
                f'{t} Séries par muscle : même unité et mêmes nombres que la carte, paliers légendés {top}')
        # Zones du dessin sous chaque muscle (panel t12) : « Haut 5 · Milieu 9 · Bas 0 », les chiffres du personnage, repliables
        zl = page.evaluate("""() => { const r = document.querySelector('.view.stats-muscles .mrow[data-muscle="chest"] .mrow__zline'), pl = partLoad(muscleSpan);
            return r && { text: r.textContent.replace(/\\u00a0/g, ' '), want: ['chest_clavicular', 'chest_sternal', 'chest_abdominal'].map(id => pl.weekly[id] || 0),
                          glutes: !!document.querySelector('.view.stats-muscles .mrow[data-muscle="glutes"] .mrow__zones') }; }""")
        R.check(zl and zl['text'].startswith(f"Haut {zl['want'][0]} · Milieu {zl['want'][1]} · Bas {zl['want'][2]}") and zl['glutes'], f'{t} Séries par muscle : zones des pectoraux, celles du dessin ; fessiers aussi, depuis le détail des jambes {zl}')
        page.click('.view.stats-muscles .mrow[data-muscle="chest"] .mrow__zsum')
        R.check(not page.locator('.view.stats-muscles .mrow[data-muscle="chest"] .mrow__zline').is_visible()
                and page.get_attribute('.view.stats-muscles .mrow[data-muscle="chest"] .mrow__zsum', 'aria-expanded') == 'false', f'{t} « Par zone » se replie')
        page.click('.view.stats-muscles .mrow[data-muscle="chest"] .mrow__zsum')
        page.click('[data-action="back"]'); page.wait_for_selector('.view.stats-group')
        R.check(page.locator('.view.stats-group .mrow--focus').count() == 0, f'{t} retour au groupe : aucune ligne mise en avant')
        page.click('[data-action="back"]'); page.wait_for_selector('.view.stats')
        # Détail « Pectoraux » : chaque nom d'exercice se lit en entier, sur 2 lignes au plus, jamais coupé dans un mot
        # (panel Progrès t2 : « Déve co… » sur iPhone SE), avec la période de son évolution
        page.locator('.view.stats .pgrp[data-group="pectoraux"]').click()
        page.wait_for_selector('.view.stats-group'); settle(page)
        names = page.evaluate("""() => [...document.querySelectorAll('.stats-group .prow__name')].map(e => {
            const lh = parseFloat(getComputedStyle(e).lineHeight) || 21, words = [];
            const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
            for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.nodeValue.matchAll(/\\S+/g)) {
              const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); words.push(r.getClientRects().length); }
            return { t: e.textContent.trim(), full: e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
                     lines: Math.round(e.getBoundingClientRect().height / lh), whole: words.every(k => k === 1) }; })""")
        R.check(names and all(n['full'] and n['lines'] <= 2 and n['whole'] for n in names), f'{t} détail Pectoraux : noms entiers, 2 lignes au plus {names}')
        subs = page.locator('.stats-group .prow .cell__sub').all_inner_texts()
        R.check(all('en 3 mois' in x for x in subs if '%' in x or 'stable' in x) and page.locator('.stats-group .spark').count() == 0,
                f'{t} détail : évolution avec sa période, sans mini-courbe {subs}')
        page.click('[data-action="back"]'); page.wait_for_selector('.view.stats')
        # Période ouverte par défaut : 4 semaines (cette semaine, la silhouette est grise le lundi)
        R.check(page.locator('[data-action="muscle-span"][data-span="month"]').get_attribute('aria-pressed') == 'true', f'{t} 4 semaines par défaut')
        page.click('[data-action="muscle-span"][data-span="week"]')
        settle(page)
        R.check(bases_loaded(page, '.mcard__map') == 2, f'{t} personnage : face et dos affichés (images chargées)')
        R.check(heat(page, 'lats') > 0 and heat(page, 'quads') > 0, f'{t} semaine : dos et jambes colorés')
        R.check(heat(page, 'chest') == 0, f'{t} semaine : pectoraux neutres (push il y a 8 jours)')
        low = page.evaluate("atlasToWork(partLoad(muscleSpan)).flatMap(it => it.ids)")
        R.check('chest_sternal' in low and 'lats' not in low and page.locator('.mcard .cell__title', has_text='À travailler').count() == 1,
                f'{t} à travailler : pectoraux (gris cette semaine), pas le grand dorsal {low[:6]}')
        sr = page.locator('.mcard .visually-hidden li').all_inner_texts()
        R.check(len(sr) == 18 and any(x.startswith('Grand dorsal : ') and 'série' in x for x in sr), f'{t} liste VoiceOver {sr[:2]}')
        R.check(page.locator('.mcard__map[aria-hidden="true"]').count() == 1, f'{t} dessin masqué à VoiceOver')
        R.check(no_hscroll(page), f'{t} Progrès : pas de défilement horizontal')
        card.scroll_into_view_if_needed()
        shot(page, LOT, f'progres-semaine-{t}')

        page.click('[data-action="muscle-span"][data-span="month"]')
        settle(page)
        R.check(page.locator('[data-action="muscle-span"][data-span="month"]').get_attribute('aria-pressed') == 'true', f'{t} 4 semaines sélectionné')
        R.check(heat(page, 'chest') > 0, f'{t} 4 semaines : pectoraux colorés')
        page.locator('.mcard').scroll_into_view_if_needed()
        shot(page, LOT, f'progres-4semaines-{t}')

        page.click('[data-action="go-stats-muscles"]')
        page.wait_for_selector('.view.stats-muscles')
        rows = page.locator('.mrow').count()
        R.check(rows == 18, f'{t} séries par muscle : 18 lignes ({rows})')
        vals = [int(v) for v in page.locator('.mrow .cell__value').all_inner_texts()]
        R.check(vals == sorted(vals, reverse=True) and vals[0] > 0, f'{t} lignes triées par séries {vals[:4]}')
        R.check(page.locator('[data-action="muscle-span"][data-span="month"]').get_attribute('aria-pressed') == 'true', f'{t} période gardée')
        R.check(no_hscroll(page), f'{t} détail : pas de défilement horizontal')
        shot(page, LOT, f'detail-{t}')
        page.click('[data-action="back"]')
        page.wait_for_selector('.view.stats')

        # Progrès › Exercice : muscles ciblés
        page.locator('[data-action="open-stats-ex"][data-ex="p1dcouch"]').click()
        page.wait_for_selector('.view.stats-ex')
        pills = page.locator('.mpanel .mpill').all_inner_texts()
        R.check(pills[:1] == ['Pectoraux'] and 'Triceps' in pills, f'{t} fiche exercice : pastilles {pills}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


AX33 = "(() => { const st = document.createElement('style'); st.textContent = 'html { font: 33px -apple-system, system-ui, sans-serif !important; }'; const put = () => { if (!document.documentElement) return false; document.documentElement.appendChild(st); return true; }; if (!put()) new MutationObserver((m, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true }); })()"


def t_progres_grand_texte(bench, eng, dev, theme):
    """Progrès en texte très agrandi (AX33) : cartes des groupes sans vignette ni nom coupé, détail du groupe, sélecteur
    « Charge max / Volume / 1RM est. » sur deux rangées sans mot coupé, chevron des séances gardé à droite."""
    if eng != 'webkit':
        return
    t = tag(dev, theme) + '-ax33'
    with bench.page(eng, dev, theme) as page:
        page.add_init_script(AX33)
        seed(page, theme, ppl_v2_today_json())
        tab(page, 2)
        R.check(page.evaluate("document.documentElement.classList.contains('type-xl')"), f'{t} texte agrandi détecté')
        cut = page.evaluate("""() => [...document.querySelectorAll('.pgrp .mgc__title, .pgrp .pgrp__trend, .prow__name')]
            .filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map(e => e.textContent.trim())""")
        imgs = page.evaluate("[...document.querySelectorAll('.pgrp img, .prow img')].filter(i => i.offsetWidth > 0).length")
        R.check(not cut and imgs == 0, f'{t} Progrès : rien de coupé, vignettes masquées {cut} {imgs}')
        page.locator('.view.stats .pgrp[data-group="pectoraux"]').click()
        page.wait_for_selector('.view.stats-group')
        settle(page)   # fin du glissement d'entrée (l'écran arrive de la droite)
        R.check(no_hscroll(page), f'{t} détail du groupe : pas de défilement horizontal')
        # Légende des 3 états sous le personnage (grille t11 : « Objectif atteint 10+ » coupé à droite de la boîte)
        leg = page.evaluate("""() => { const box = document.querySelector('.view.stats-group .exhero--atlas').getBoundingClientRect();
            return [...document.querySelectorAll('.view.stats-group .exhero__legend .mlegend__item')].filter(e => { const r = document.createRange();
              r.selectNodeContents(e); return [...r.getClientRects()].some(c => c.right > box.right + 1 || c.left < box.left - 1); }).map(e => e.textContent.trim()); }""")
        R.check(not leg, f'{t} détail du groupe : légende entière dans la boîte {leg}')
        shot(page, LOT, f'detail-groupe-{t}')
        page.locator('.view.stats-group [data-action="go-stats-muscles"]').click()
        page.wait_for_selector('.view.stats-muscles')
        per = page.evaluate("[...document.querySelectorAll('.mdetail__seg .segmented__btn')].filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)")
        R.check(not per, f'{t} période « Cette semaine / 4 semaines » : aucun mot coupé {per}')
        page.click('[data-action="back"]'); page.wait_for_selector('.view.stats-group')
        page.click('[data-action="back"]'); page.wait_for_selector('.view.stats')
        page.locator('[data-action="open-stats-ex"][data-ex="p1dcouch"]').click()
        page.wait_for_selector('.view.stats-ex')
        seg = page.evaluate("""() => { const b = [...document.querySelectorAll('.stats-ex .seg-full .segmented__btn')];
            const tops = new Set(b.map(x => Math.round(x.getBoundingClientRect().top)));
            return { n: b.length, rows: tops.size, cut: b.filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.trim()),
                     words: b.every(x => { const r = document.createRange(); r.selectNodeContents(x); return r.getClientRects().length <= x.textContent.trim().split(/\\s+/).length; }) }; }""")
        R.check(seg['n'] >= 3 and seg['rows'] >= 2 and not seg['cut'] and seg['words'], f'{t} sélecteur de mesure : deux rangées, aucun mot coupé {seg}')
        page.evaluate("scrollTo(0, document.documentElement.scrollHeight)"); settle(page)
        chev = page.evaluate("""() => [...document.querySelectorAll('.stats-ex [data-action="open-history"]')].map(c => {
            const r = c.getBoundingClientRect(), i = c.querySelector(':scope > .icon:last-child').getBoundingClientRect();
            return i.left > r.left + r.width / 2 && Math.abs((i.top + i.bottom) / 2 - (r.top + r.bottom) / 2) < r.height / 2; })""")
        R.check(chev and all(chev), f'{t} séances : chevron à droite de chaque ligne {chev}')
        # La date ne doit pas écraser la valeur (« 22,5 kg × 10 » en colonne de 26 px à 320 px, piège mise_en_page du 10/12)
        mep = mise_en_page(page, '.stats-ex [data-action="open-history"]')
        R.check(not mep, f'{t} séances : date et valeur lisibles {mep}')
        shot(page, LOT, f'courbe-seances-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_empty(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, None)
        skip_questions(page)
        tab(page, 2)
        R.check(page.locator('.mcard').count() == 1, f'{t} carte présente sans historique')
        R.check('Aucune séance' in page.locator('.mcard').inner_text(), f'{t} état vide')
        R.check(page.locator('.stats-empty').inner_text().strip() == 'Tes muscles travaillés s\'affichent après ta première séance.', f'{t} invitation en tête de Progrès')
        R.check(page.locator('.stats .empty-note').count() == 0, f'{t} une seule invitation')
        R.check(all(heat(page, m) == 0 for m in ('chest', 'quads', 'lats')), f'{t} silhouette neutre')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_sans_muscles(bench, eng, dev, theme):
    """Progrès › « exercices sans muscles » (écran muscles-unknown) : exercice au nom inconnu listé avec ses séances,
    muscles choisis depuis la liste, puis l'exercice quitte la liste et la ligne de Progrès disparaît."""
    t = tag(dev, theme)
    d = ppl_v2_today()
    d['history'][0]['exercises'].append({'name': 'Zorglub rotatif', 'sets': [{'weight': '20', 'reps': '12'}]})
    d['history'][1]['exercises'].append({'name': 'Zorglub rotatif', 'sets': [{'weight': '20', 'reps': '10'}]})
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, json.dumps(d))
        before = page.evaluate("unknownMuscleExercises().map(x => x.name)")
        R.check('Zorglub rotatif' in before, f'{t} exercice inconnu détecté {before}')
        tab(page, 2)
        cell = page.locator('[data-action="go-muscles-unknown"]')
        R.check(cell.count() == 1, f'{t} Progrès : ligne « sans muscles »')
        txt = cell.inner_text()
        R.check(f'{len(before)} exercice' in txt and 'sans muscles' in txt, f'{t} Progrès : nombre d\'exercices sans muscles ({txt!r})')
        cell.scroll_into_view_if_needed()
        cell.click()
        page.wait_for_selector('.view.muscles-unknown [data-action="declare-muscles"]')
        settle(page)
        R.check(page.evaluate('currentView()') == 'muscles-unknown', f'{t} écran muscles-unknown ouvert')
        row = page.locator('.view.muscles-unknown [data-action="declare-muscles"][data-name="Zorglub rotatif"]')
        R.check(row.count() == 1 and '2 séances' in row.inner_text(), f'{t} Sans muscles : exercice et ses séances ({row.inner_text() if row.count() else ""!r})')
        R.check(no_hscroll(page), f'{t} Sans muscles : pas de défilement horizontal')
        shot(page, LOT, f'sans-muscles-{t}')
        row.click()
        page.wait_for_selector('.mpick')
        page.click('.mpick__row[data-muscle="biceps"]')
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(page.evaluate("exerciseMuscles({ name: 'Zorglub rotatif' }).primary") == ['biceps'], f'{t} muscles enregistrés pour l\'exercice')
        R.check(page.locator('.view.muscles-unknown [data-name="Zorglub rotatif"]').count() == 0, f'{t} exercice retiré de la liste')
        if len(before) == 1:
            R.check('Tous tes exercices ont leurs muscles.' in page.inner_text('.view.muscles-unknown'), f'{t} liste vide : phrase de fin')
            page.click('.navbar [data-action="back"]')
            settle(page)
            R.check(page.locator('[data-action="go-muscles-unknown"]').count() == 0, f'{t} Progrès : ligne « sans muscles » partie')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_editor(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        # Exercice créé par la personne en tête de séance ; ancien choix (version précédente) sur un exercice intégré
        page.evaluate("""() => { const xs = data.programmes.ppl.exercises.push;
            xs[0].muscles = ['calves']; xs[0].musclesSecondary = ['abs'];
            xs.unshift(makeExercise('Développé maison', 3)); save(); }""")
        tab(page, 3)
        open_active_programme(page)
        page.click('[data-action="open-prog-session"][data-cat="push"]')
        page.wait_for_selector('.view.editor')
        lines = page.locator('.ed-row .ex-muscles').all_inner_texts()
        R.check(lines[:2] == ['Pectoraux', 'Mollets'] and 'Épaules' in lines, f'{t} Programme › Séance : muscles sous les noms {lines}')
        shot(page, LOT, f'editeur-{t}')

        # Exercice de la bibliothèque à l'ancien choix : respecté, affiché comme modifié
        page.click('.ed-row[data-i="1"]')
        page.wait_for_selector('.view.ex-edit')
        R.check('Modifiés' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} ancien choix : « Modifiés »')
        R.check(page.locator('#exMuscles .mpill--main').all_inner_texts() == ['Mollets'], f'{t} ancien choix respecté')
        R.check(page.locator('[data-action="reset-ex-muscles"]').count() == 1, f'{t} « Rétablir » proposé')
        # Le nom saisi met les muscles à jour en direct ; un nom inventé rend le choix automatique
        page.fill('#exName', 'Curl marteau corde')
        settle(page)
        R.check('Personnalisés' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} choix gardé au renommage')
        page.click('[data-action="cancel-ex"]')
        settle(page)
        page.locator('.ios-dialog__btn--destructive').click()
        page.wait_for_selector('.view.editor')
        R.check(page.evaluate("data.programmes.ppl.exercises.push[1].muscles") == ['calves'], f'{t} ancien choix gardé tel quel')
        page.evaluate("delete data.programmes.ppl.exercises.push[1].muscles; delete data.programmes.ppl.exercises.push[1].musclesSecondary; save(); render()")
        page.click('.ed-row[data-i="1"]')
        page.wait_for_selector('.view.ex-edit')
        page.fill('#exName', 'Curl marteau corde')
        settle(page)
        pills = page.locator('#exMuscles .mpill').all_inner_texts()
        R.check(pills == ['Brachial', 'Biceps', 'Avant-bras'], f'{t} reconnaissance en direct {pills}')
        R.check('Automatique' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} nom inventé : automatique')
        page.fill('#exName', 'Développé couché haltères')
        settle(page)
        R.check('Vérifiés' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} nom de la bibliothèque : « Vérifiés »')
        page.click('[data-action="cancel-ex"]')
        settle(page)
        if page.locator('.ios-dialog__btn--destructive').count():
            page.locator('.ios-dialog__btn--destructive').click()
        page.wait_for_selector('.view.editor')

        # Exercice de la personne : choix manuel, Biceps seul
        page.click('.ed-row[data-i="0"]')
        page.wait_for_selector('.view.ex-edit')
        R.check('Automatique' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} muscles automatiques')
        page.fill('#exName', 'Développé couché haltères')
        settle(page)
        R.check('Vérifiés' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} nom de la bibliothèque saisi : muscles vérifiés')
        page.fill('#exName', 'Développé maison')
        settle(page)
        page.click('[data-action="pick-ex-muscles"]')
        page.wait_for_selector('.mpick')
        shot(page, LOT, f'choix-{t}')
        R.check(page.locator('.mpick__row[data-muscle="chest"]').get_attribute('aria-checked') == 'true', f'{t} pectoraux cochés')
        # Trois états : principal → secondaire → retiré ; les secondaires devinés arrivent pré-cochés
        R.check(page.locator('.mpick__row[data-muscle="triceps"]').get_attribute('aria-checked') == 'mixed', f'{t} secondaire pré-coché')
        page.click('.mpick__row[data-muscle="chest"]')
        R.check(page.locator('.mpick__row[data-muscle="chest"]').get_attribute('aria-checked') == 'mixed', f'{t} principal → secondaire')
        page.click('.mpick__row[data-muscle="chest"]')
        page.click('.mpick__row[data-muscle="biceps"]')
        R.check(page.locator('.mpick__row[data-muscle="biceps"]').get_attribute('aria-checked') == 'true', f'{t} case cochée au toucher')
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(page.locator('#exMuscles .mpill--main').all_inner_texts() == ['Biceps'], f'{t} choix affiché')
        R.check('Pectoraux' not in page.locator('#exMuscles .mpill').all_inner_texts(), f'{t} muscle retiré')
        R.check('Personnalisés' in page.locator('[data-action="pick-ex-muscles"]').inner_text(), f'{t} « Personnalisés »')
        page.click('[data-action="save-ex"]')
        page.wait_for_selector('.view.editor')
        ex0 = page.evaluate("data.programmes.ppl.exercises.push[0]")
        R.check(ex0.get('muscles') == ['biceps'], f'{t} choix enregistré {ex0.get("muscles")}')
        stored = json.loads(ls(page, 'ppl_v2'))['programmes']['ppl']['exercises']['push'][0]
        R.check(stored.get('muscles') == ['biceps'], f'{t} choix écrit dans ppl_v2')
        R.check(page.locator('.ed-row[data-i="0"] .ex-muscles').inner_text() == 'Biceps', f'{t} liste à jour')

        # Retour à l'automatique
        page.click('.ed-row[data-i="0"]')
        page.wait_for_selector('.view.ex-edit')
        page.click('[data-action="pick-ex-muscles"]')
        page.wait_for_selector('.mpick__auto')
        page.click('.mpick__auto')
        settle(page)
        page.click('[data-action="save-ex"]')
        page.wait_for_selector('.view.editor')
        R.check('muscles' not in page.evaluate("data.programmes.ppl.exercises.push[0]"), f'{t} champ retiré (automatique)')
        R.check(no_hscroll(page), f'{t} pas de défilement horizontal')

        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def pick_state(page, muscle):
    return page.locator(f'.mpick__row[data-muscle="{muscle}"]').get_attribute('aria-checked')


def t_library_muscles(bench, eng, dev, theme):
    """Muscles vérifiés d'un exercice de la bibliothèque : modifier (confirmation, Annuler, Modifier), puis rétablir."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        tab(page, 3)
        open_active_programme(page)
        page.click('[data-action="open-prog-session"][data-cat="push"]')
        page.wait_for_selector('.view.editor')
        page.click('.ed-row[data-i="0"]')
        page.wait_for_selector('.view.ex-edit')
        pick = page.locator('[data-action="pick-ex-muscles"]')
        # Par défaut : muscles vérifiés, sans « Rétablir »
        R.check('Modifier les muscles' in pick.inner_text() and 'Vérifiés' in pick.inner_text(), f'{t} défaut : « Modifier les muscles · Vérifiés »')
        R.check(page.locator('#exMuscles .mpill').all_inner_texts() == ['Pectoraux', 'Épaules antérieures', 'Triceps'], f'{t} muscles du catalogue')
        R.check(page.locator('[data-action="reset-ex-muscles"]').count() == 0, f'{t} défaut : pas de « Rétablir »')
        R.check('vérifiés' in page.locator('#exMuscles .group-foot').inner_text(), f'{t} pied : muscles vérifiés')
        R.check(pick.bounding_box()['height'] >= 44, f'{t} rangée de 44 pt au moins')
        page.locator('#exMuscles').evaluate("el => el.scrollIntoView({ block: 'center' })")
        shot(page, LOT, f'biblio-defaut-{t}')

        # Modifier : la feuille n'a pas de bouton de retour (rien à rétablir), la validation demande confirmation
        pick.click()
        page.wait_for_selector('.mpick')
        R.check(page.locator('.mpick__auto').count() == 0, f'{t} feuille : pas de « Rétablir » sans choix')
        page.click('.mpick__row[data-muscle="biceps"]')
        page.click('.sheet__btn--confirm')
        page.wait_for_selector('.ios-dialog--alert')
        title = page.locator('.ios-dialog__title').inner_text()
        btns = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check(title == 'Modifier les muscles vérifiés ?', f'{t} confirmation : titre « {title} »')
        R.check(btns == ['Annuler', 'Modifier'], f'{t} confirmation : boutons {btns}')
        settle(page)   # fin de l'animation d'ouverture
        R.check(all(b['height'] >= 44 for b in [x.bounding_box() for x in page.locator('.ios-dialog__btn').all()]), f'{t} boutons de 44 pt')
        shot(page, LOT, f'biblio-confirmation-{t}')
        page.locator('.ios-dialog__btn', has_text='Annuler').click()
        settle(page)
        R.check(page.locator('#exMuscles .mpill').all_inner_texts() == ['Pectoraux', 'Épaules antérieures', 'Triceps'], f'{t} Annuler : rien ne change')
        R.check('Vérifiés' in pick.inner_text(), f'{t} Annuler : toujours vérifiés')

        # Valider : Biceps en principal en plus
        pick.click()
        page.wait_for_selector('.mpick')
        page.click('.mpick__row[data-muscle="biceps"]')
        R.check(pick_state(page, 'biceps') == 'true', f'{t} biceps coché')
        page.click('.sheet__btn--confirm')
        page.wait_for_selector('.ios-dialog--alert')
        page.locator('.ios-dialog__btn', has_text='Modifier').click()
        settle(page)
        R.check(page.locator('#exMuscles .mpill--main').all_inner_texts() == ['Pectoraux', 'Biceps'], f'{t} choix affiché')
        R.check('Modifiés' in pick.inner_text(), f'{t} état : « Modifiés »')
        R.check('modifiés par toi' in page.locator('#exMuscles .group-foot').inner_text(), f'{t} pied : modifiés par toi')
        reset = page.locator('[data-action="reset-ex-muscles"]')
        R.check(reset.inner_text() == 'Rétablir les muscles par défaut' and reset.bounding_box()['height'] >= 44, f'{t} « Rétablir les muscles par défaut »')
        page.locator('#exMuscles').evaluate("el => el.scrollIntoView({ block: 'center' })")
        shot(page, LOT, f'biblio-modifie-{t}')
        # Nouveau changement d'un choix déjà modifié : pas de nouvelle question
        pick.click()
        page.wait_for_selector('.mpick')
        R.check(page.locator('.mpick__auto').inner_text() == 'Rétablir les muscles par défaut', f'{t} feuille : « Rétablir » proposé')
        page.click('.mpick__row[data-muscle="triceps"]')   # secondaire → retiré
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(page.locator('.ios-dialog--alert').count() == 0, f'{t} déjà modifiés : pas de confirmation')
        page.click('[data-action="save-ex"]')
        page.wait_for_selector('.view.editor')
        ex0 = page.evaluate("data.programmes.ppl.exercises.push[0]")
        R.check(ex0.get('muscles') == ['chest', 'biceps'] and ex0.get('musclesSecondary') == ['front_delts'], f'{t} choix enregistré {ex0.get("muscles")} {ex0.get("musclesSecondary")}')
        R.check(page.locator('.ed-row[data-i="0"] .ex-muscles').inner_text() == 'Pectoraux · Biceps', f'{t} liste à jour')

        # Progrès › Exercice : même état, « Rétablir » annulable par le toast
        page.evaluate("navigate(makeRoute('stats-ex', 'p1dcouch'))")
        page.wait_for_selector('.view.stats-ex .mpanel')
        R.check('Modifiés' in page.locator('.view.stats-ex [data-action="declare-muscles"]').inner_text(), f'{t} Progrès › Exercice : « Modifiés »')
        page.locator('.view.stats-ex [data-action="reset-muscles"]').scroll_into_view_if_needed()
        page.locator('.view.stats-ex [data-action="reset-muscles"]').click()
        settle(page)
        R.check(page.locator('.view.stats-ex .mpill').all_inner_texts() == ['Pectoraux', 'Épaules antérieures', 'Triceps'], f'{t} rétabli : muscles vérifiés')
        R.check(page.locator('.view.stats-ex [data-action="reset-muscles"]').count() == 0, f'{t} rétabli : bouton retiré')
        R.check('muscles' not in page.evaluate("data.programmes.ppl.exercises.push[0]"), f'{t} rétabli : choix effacé')
        page.locator('.toast__action').click()
        settle(page)
        R.check(page.evaluate("data.programmes.ppl.exercises.push[0].muscles") == ['chest', 'biceps'], f'{t} toast Annuler : choix remis')
        page.locator('.view.stats-ex [data-action="reset-muscles"]').click()
        settle(page)
        stored = json.loads(ls(page, 'ppl_v2'))['programmes']['ppl']['exercises']['push'][0]
        R.check('muscles' not in stored, f'{t} rétabli écrit dans ppl_v2')

        # Fiche de la bibliothèque : choix par le nom, confirmation, puis rétablir
        page.evaluate("navigate(makeRoute('library-ex', 'Curl marteau'))")
        page.wait_for_selector('.view.library-ex')
        page.locator('.view.library-ex [data-action="declare-muscles"]').scroll_into_view_if_needed()
        page.locator('.view.library-ex [data-action="declare-muscles"]').click()
        page.wait_for_selector('.mpick')
        page.click('.mpick__row[data-muscle="forearms"]')   # principal → secondaire
        page.click('.sheet__btn--confirm')
        page.wait_for_selector('.ios-dialog--alert')
        page.locator('.ios-dialog__btn', has_text='Modifier').click()
        settle(page)
        R.check(page.evaluate("data.exerciseMusclesSecondary['curl marteau']") == ['forearms'], f'{t} fiche : choix par le nom')
        R.check(page.locator('.view.library-ex [data-action="reset-muscles"]').count() == 1, f'{t} fiche : « Rétablir »')
        page.locator('.view.library-ex [data-action="reset-muscles"]').click()
        settle(page)
        R.check(page.evaluate("data.exerciseMuscles === undefined"), f'{t} fiche : rétabli')
        R.check(no_hscroll(page), f'{t} pas de défilement horizontal')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_add_sheet(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        tab(page, 3)
        open_active_programme(page)
        page.click('[data-action="open-prog-session"][data-cat="push"]')
        page.wait_for_selector('.view.editor')
        # Programme › Séance : la Bibliothèque en mode choix (même liste illustrée), puis le réglage de l'exercice
        page.click('[data-action="add-ex"]')
        page.wait_for_selector('.library--pick #libSearch')
        page.fill('#libSearch', 'souleve')
        settle(page)
        items = page.locator('#libList .mgc--ex').all_inner_texts()
        R.check(any(x.startswith('Soulevé de terre') and 'Fessiers' in x for x in items), f'{t} bibliothèque et muscles dans la recherche {items[:2]}')
        shot(page, LOT, f'ajout-{t}')
        page.locator('[data-action="lib-pick"][data-name="Soulevé de terre"]').click()
        page.wait_for_selector('.view.ex-edit')
        page.click('[data-action="save-ex"]')
        settle(page)
        names = [e['name'] for e in page.evaluate('data.programmes.ppl.exercises.push')]
        R.check(names[-1] == 'Soulevé de terre', f'{t} exercice de la bibliothèque ajouté {names[-1]}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def bases_loaded(page, sel):
    """Nombre d'images de base (face, dos) chargées et décodées dans la carte sel."""
    page.wait_for_function("""s => [...document.querySelectorAll(s + ' .body-map__base')].every(i => i.complete)""", arg=sel, timeout=5000)
    return page.evaluate("""s => [...document.querySelectorAll(s + ' .body-map__base')].filter(i => i.naturalWidth > 0).length""", sel)


def body_of(page, sel):
    return page.evaluate('s => document.querySelector(s)?.dataset.body || null', sel)


def t_silhouette(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        # Premier lancement : choix sur l'écran de résultat des questions, sans le quitter
        seed(page, theme, None)
        page.wait_for_selector('.onb__page--place')
        for sel in ('[data-action="onb-place"][data-val="salle"]', '[data-action="onb-freq"][data-val="3"]', '[data-action="onb-level"][data-val="debutant"]'):
            page.click(sel)
            settle(page)
        seg = page.locator('.onb [data-action="onb-silhouette"]')
        R.check(seg.count() == 2, f'{t} premier lancement : les deux silhouettes sur le résultat')
        R.check(page.locator('.onb [aria-pressed="true"][data-action="onb-silhouette"]').count() == 0, f'{t} aucune silhouette cochée d\'office')
        page.click('.onb [data-action="onb-silhouette"][data-val="female"]')
        settle(page)
        R.check(page.evaluate('data.silhouette') == 'female' and page.evaluate('data.onboarded') is False, f'{t} femme choisie, résultat toujours là')
        R.check(page.locator('.onb [data-val="female"]').get_attribute('aria-pressed') == 'true', f'{t} état annoncé (aria-pressed)')
        R.check(no_hscroll(page), f'{t} premier lancement : pas de défilement horizontal')
        shot(page, LOT, f'silhouette-accueil-{t}')

        # Données existantes : homme ; Réglages › Apparence › Silhouette, puis Progrès, fiche et story suivent.
        # Horloge figée un dimanche soir : la semaine contient pull et legs, quel que soit le jour du test
        sunday = next_sunday_evening_ms()
        page.clock.install(time=sunday / 1000)
        seed(page, theme, ppl_v2_today_json(now_ms=sunday))
        tab(page, 2)
        R.check(body_of(page, '.mcard__map') == 'male', f'{t} données existantes : silhouette homme')
        tab(page, 0)
        page.click('[data-action="go-settings"]')
        page.wait_for_selector('.view.settings-view')
        page.locator('[data-action="set-silhouette"][data-val="female"]').scroll_into_view_if_needed()
        page.click('[data-action="set-silhouette"][data-val="female"]')
        settle(page)
        R.check(page.locator('[data-action="set-silhouette"][data-val="female"]').get_attribute('aria-pressed') == 'true', f'{t} réglage : Femme sélectionné')
        R.check(no_hscroll(page), f'{t} réglages : pas de défilement horizontal')
        shot(page, LOT, f'silhouette-reglages-{t}')
        tab(page, 2)
        R.check(body_of(page, '.mcard__map') == 'female', f'{t} Progrès : silhouette femme')
        R.check(bases_loaded(page, '.mcard__map') == 2, f'{t} personnage femme : face et dos affichés')
        R.check('img/body2/female/' in page.evaluate("document.querySelector('.mcard__map .body-map__base').src"), f'{t} images du personnage femme')
        R.check(heat(page, 'lats') > 0, f'{t} silhouette femme : coloration identique')
        page.locator('.mcard').scroll_into_view_if_needed()
        shot(page, LOT, f'silhouette-progres-{t}')
        page.locator('[data-action="open-stats-ex"][data-ex="p1dcouch"]').click()
        page.wait_for_selector('.view.stats-ex')
        R.check(body_of(page, '.mpanel__map') == 'female', f'{t} fiche exercice : silhouette femme')
        R.check(page.evaluate("bodySilhouette()") == 'female', f'{t} story partagée : personnage femme (bodyMapImage suit le réglage)')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# Point d'un muscle à l'écran, tiré directement de son calque (pixel opaque le plus proche du centre
# de sa forme) : indépendant de la détection de l'app (js/ui/body-tip.js), qui est ce qu'on vérifie
MUSCLE_POINT_JS = """async ([sel, m, view]) => {
  const map = document.querySelector(sel), fig = map.querySelector('.body-map__' + view);
  if (map.classList.contains('body-map--atlas')) {
    // Personnage détaillé : le sous-muscle de ce muscle le plus étendu sur la carte de toucher (moitié gauche)
    const hit = await atlasHitMap(map.dataset.body, view), cnt = {};
    for (let j = 0; j < hit.h; j++) for (let i = 0; i < hit.w / 2; i++) { const k = hit.map[j * hit.w + i]; if (k && BODY_PARTS.parts[k - 1].parent === m) cnt[k] = (cnt[k] || 0) + 1; }
    const k = +Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
    let sx = 0, sy = 0, n = 0;
    for (let j = 0; j < hit.h; j++) for (let i = 0; i < hit.w / 2; i++) if (hit.map[j * hit.w + i] === k) { sx += i; sy += j; n++; }
    let best = null, bd = Infinity;
    for (let j = 0; j < hit.h; j++) for (let i = 0; i < hit.w / 2; i++) if (hit.map[j * hit.w + i] === k) { const d = (i - sx / n) ** 2 + (j - sy / n) ** 2; if (d < bd) { bd = d; best = [i, j]; } }
    const r = (fig.querySelector('.body-map__body') || fig).getBoundingClientRect();
    return [r.left + (best[0] + 0.5) / hit.w * r.width, r.top + (best[1] + 0.5) / hit.h * r.height];
  }
  const img = await bodyLoadImage(bodyImgUrl(map.dataset.body, view, m));
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data, W = c.width, N = W * c.height;
  let sx = 0, sy = 0, n = 0;
  // Moitié gauche seulement : un muscle pair (bras, jambes) a son centre entre les deux côtés
  const half = i => i % W < W / 2;
  for (let i = 0; i < N; i++) if (half(i) && d[i * 4 + 3] > 200) { sx += i % W; sy += (i / W) | 0; n++; }
  let best = null, bd = Infinity;
  for (let i = 0; i < N; i++) if (half(i) && d[i * 4 + 3] > 250) {
    const dd = (i % W - sx / n) ** 2 + (((i / W) | 0) - sy / n) ** 2;
    if (dd < bd) { bd = dd; best = [i % W, (i / W) | 0]; }
  }
  const r = fig.getBoundingClientRect();
  return [r.left + best[0] / W * r.width, r.top + best[1] / c.height * r.height];
}"""


def tap_muscle(page, sel, muscle, view):
    # Carte centrée d'abord : un toucher hors de l'écran (iPhone SE, après un défilement) ne fait rien
    page.evaluate("s => { const m = document.querySelector(s), r = m.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) m.scrollIntoView({ block: 'center' }); }", sel)
    page.wait_for_timeout(100)
    x, y = page.evaluate(MUSCLE_POINT_JS, [sel, muscle, view])
    page.mouse.click(x, y)
    # Premier toucher d'une vue : cartes d'étiquettes calculées avant l'ouverture (plus long sous charge)
    try:
        page.wait_for_selector('.atlas-info, .btip', timeout=3000)
    except Exception:
        pass
    settle(page)


# Personnage détaillé (fiche, Progrès) : carte d'info sous le dessin (panel affichage-e t8) ; carte des 18 muscles : bulle
TIP = '.atlas-info, .btip'


def tip_text(page):
    tip = page.locator(TIP)
    return ' '.join(tip.first.inner_text().split()) if tip.count() else ''


def tip_inside(page):
    """La carte (ou la bulle) tient dans l'écran, au-dessus de la barre d'onglets."""
    return page.evaluate("""() => { const r = document.querySelector('.atlas-info, .btip').getBoundingClientRect();
        const bar = document.querySelector('.tabbar').getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= bar.top; }""")


def tip_rect(page):
    return page.evaluate("""() => { const r = document.querySelector('.atlas-info, .btip').getBoundingClientRect();
        return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom), innerWidth,
                Math.round(document.querySelector('.tabbar').getBoundingClientRect().top)]; }""")


def tip_covers_selector(page):
    return page.evaluate("""() => { const a = document.querySelector('.atlas-info, .btip').getBoundingClientRect();
        const b = document.querySelector('.mcard .segmented').getBoundingClientRect();
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }""")


def t_tip(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        tab(page, 2)
        page.click('[data-action="muscle-span"][data-span="month"]')
        settle(page)
        # Centrée : « si besoin » s'arrête dès qu'un bout dépasse sous la barre d'onglets fixe (Galaxy S9+)
        page.evaluate("document.querySelector('.mcard__map').scrollIntoView({ block: 'center' })")
        settle(page)
        R.check(bases_loaded(page, '.mcard__map') == 2, f'{t} bulle : personnage chargé')
        tap_muscle(page, '.mcard__map', 'chest', 'front')
        txt = tip_text(page)
        R.check('pectoraux' in txt.split(' séries')[0].lower() and re.search(r'\d+ séries en 4 semaines, soit [\d,]+ par semaine', txt)
                and 'Objectif : 10 séries par semaine' in txt, f'{t} bulle pectoraux : « {txt} »')
        # Palier : celui du sous-muscle touché (personnage détaillé de Progrès)
        hl_part = lambda: page.evaluate("document.querySelector('.body-map__mark')?.dataset.ol")
        lvl = page.evaluate(f"partLoad('month').levels[{json.dumps(hl_part())}]")
        R.check(page.evaluate("MUSCLE_LEVEL_WORDS")[lvl] in txt, f'{t} bulle : palier en mots (légende) {lvl}')
        R.check(not tip_covers_selector(page), f'{t} bulle : sélecteur de période jamais couvert')
        leg = ' '.join(page.locator('.mcard .mlegend').inner_text().split())
        R.check(all(w in leg for w in ('Pas travaillé', 'Sous l\'objectif 1–9', 'Objectif atteint 10+')) and 'Gros volume' not in leg and 'Peu 1' not in leg
                and leg.startswith('Séries en moyenne par semaine'), f'{t} légende 4 semaines : « {leg} »')
        you = page.locator('.mcard .mlegend__you')
        R.check(you.count() == 1 and you.inner_text().startswith('Toi : ') and 'muscle' in you.inner_text(), f'{t} légende : tes muscles par palier ({you.all_inner_texts()})')
        lines = page.evaluate("new Set([...document.querySelectorAll('.mcard .mlegend__item')].map(e => Math.round(e.getBoundingClientRect().top))).size")
        R.check(lines <= (3 if page.viewport_size['width'] < 360 else 2), f'{t} légende compacte : {lines} ligne(s) de paliers')
        R.check(page.locator('.mcard .atlas-info[aria-label="Muscle touché"]').count() == 1, f'{t} carte d\'info : nommée pour VoiceOver')
        # Carte d'info dans la page (panel t8) : sous le dessin, elle ne recouvre ni le personnage ni la légende
        cover = page.evaluate("""() => { const c = document.querySelector('.mcard .atlas-info').getBoundingClientRect();
            return ['.mcard__map .body-map__row', '.mcard .mlegend', '.mcard .segmented'].filter(s => { const r = document.querySelector(s).getBoundingClientRect();
              return c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top; }); }""")
        R.check(cover == [], f'{t} carte d\'info : ne recouvre rien {cover}')
        R.check(tip_inside(page), f'{t} bulle dans l\'écran, au-dessus des onglets {tip_rect(page)}')
        mark = lambda v: page.evaluate(f"[...document.querySelectorAll('.mcard__map .body-map__{v} .body-map__mark')].map(e => atlasPart(e.dataset.ol).parent)")
        R.check(mark('front') == ['chest'] and page.locator('.body-map__mark').count() == 1, f'{t} pectoraux cernés sur la face {mark("front")}')
        R.check(page.evaluate("getComputedStyle(document.querySelector('.body-map__mark')).animationName") == 'none', f'{t} marque fixe, sans pulsation ni halo')
        shot(page, LOT, f'bulle-face-{t}')
        per_week = lambda x: int((re.search(r'soit (\d+) par semaine', x) or re.search(r'(\d+) séries?', x)).group(1))   # Séries par muscle : par semaine
        n_chest = per_week(txt)
        part_chest = hl_part()
        # Un autre muscle, de dos : la bulle suit
        tap_muscle(page, '.mcard__map', 'lats', 'back')
        txt = tip_text(page)
        R.check(txt.startswith('Grand dorsal') and page.locator('.atlas-info').count() == 1, f'{t} carte grand dorsal : « {txt} »')
        R.check(not tip_covers_selector(page), f'{t} bulle dos : sélecteur non couvert')
        n_lats = per_week(txt)
        part_lats = hl_part()
        shot(page, LOT, f'bulle-dos-{t}')
        # Toucher hors d'un muscle : entre les deux vues (fond), puis sur la tête (zone grise) : fermée
        f, b = (page.locator(f'.mcard__map .body-map__{v}').bounding_box() for v in ('front', 'back'))
        tr = page.locator('.atlas-info').bounding_box()
        gx = (f['x'] + f['width'] + b['x']) / 2
        # Écran étroit (Galaxy S9+) : la bulle couvre tout l'entre-deux sous les épaules, le fond entre les têtes reste libre
        # (personnage détaillé : la bulle se pose contre le muscle, souvent sur l'entre-deux ; on cherche un point libre)
        free = lambda x, y: not (tr['x'] <= x <= tr['x'] + tr['width'] and tr['y'] <= y <= tr['y'] + tr['height'])
        pts = [(gx, f['y'] + f['height'] * k) for k in (.55, .7, .85, .95, .3, .2, .12, .06, *[i / 40 for i in range(1, 40)])]
        pts += [(f['x'] + 2, f['y'] + f['height'] * k) for k in (.5, .2, .8)] + [(b['x'] + b['width'] - 2, b['y'] + b['height'] * k) for k in (.5, .2, .8)]
        gx, gy = next(p for p in pts if free(*p))   # entre les vues, sinon les marges extérieures (fond transparent)
        page.mouse.click(gx, gy)
        settle(page)
        R.check(page.locator('.atlas-info').count() == 0, f'{t} toucher le fond : carte fermée')
        R.check(page.locator('.body-map__mark').count() == 0, f'{t} carte fermée : marque retirée')
        tap_muscle(page, '.mcard__map', 'calves', 'front')
        R.check(tip_text(page).startswith('Mollets'), f'{t} bulle mollets : « {tip_text(page)} »')
        # Obliques (30/10) : calque à part du grand droit, sur le flanc ; la bulle les nomme
        tap_muscle(page, '.mcard__map', 'obliques', 'front')
        R.check(tip_text(page).startswith('Obliques'), f'{t} bulle obliques : « {tip_text(page)} »')
        R.check(mark('front') == ['obliques'], f'{t} obliques cernés {mark("front")}')
        shot(page, LOT, f'bulle-obliques-{t}')
        tap_muscle(page, '.mcard__map', 'abs', 'front')
        R.check(tip_text(page).startswith('Abdominaux'), f'{t} bulle abdominaux (grand droit) : « {tip_text(page)} »')
        page.wait_for_timeout(700)   # fin du défilement qui amène la carte d'info au-dessus des onglets
        # La carte amenée au-dessus des onglets peut pousser la tête sous la barre du titre (iPhone SE) : tête ramenée à l'écran
        page.evaluate("""() => { const f = document.querySelector('.mcard__map .body-map__front').getBoundingClientRect(), nav = document.querySelector('.view.stats .navbar').getBoundingClientRect().bottom;
            const y = f.top + f.height * .04; if (y < nav + 8) scrollBy(0, y - nav - 24); }""")
        settle(page)
        f = page.locator('.mcard__map .body-map__front').bounding_box()   # remesurée
        hx, hy = f['x'] + f['width'] / 2, f['y'] + f['height'] * .04
        at = page.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.className + ' / ' + (e.closest('[class]')?.parentElement?.className || '') : null; }", [hx, hy])
        page.mouse.click(hx, hy)
        settle(page)
        R.check(page.locator('.atlas-info').count() == 0, f'{t} toucher la tête (zone grise) : carte fermée (point {round(hx)},{round(hy)} sur {at} ; carte : « {tip_text(page)[:60]} »)')
        tap_muscle(page, '.mcard__map', 'lats', 'back')
        page.click('.mcard .atlas-info__close')
        settle(page)
        R.check(page.locator('.atlas-info').count() == 0 and page.locator('.body-map__mark').count() == 0, f'{t} croix : carte fermée, marque retirée')
        R.check(page.evaluate("document.activeElement === document.querySelector('.mcard .mpanel__zoom')"), f'{t} croix : le focus va au bouton Agrandir (VoiceOver, le dessin est masqué)')
        R.check(page.evaluate("!!document.getElementById('atlasLive') && document.getElementById('atlasLive').getAttribute('aria-live') === 'polite'"), f'{t} région d\'annonce permanente')
        tap_muscle(page, '.mcard__map', 'lats', 'back')
        page.click('[data-action="muscle-span"][data-span="week"]')
        settle(page)
        R.check(page.locator('.atlas-info').count() == 0, f'{t} changement de période : carte fermée')
        leg = ' '.join(page.locator('.mcard .mlegend').inner_text().split())
        R.check(leg.startswith('Séries par semaine') and 'moyenne' not in leg, f'{t} légende semaine : « {leg} »')
        tap_muscle(page, '.mcard__map', 'lats', 'back')
        txt = tip_text(page)
        R.check(re.search(r'(\d+ séries?|Aucune série) depuis lundi', txt), f'{t} bulle semaine : « {txt} »')
        page.click('.mcard .atlas-info__close')
        settle(page)
        # Débutant ou non : l'objectif de la légende, 10 séries par semaine (panel t13 : « 10 à 20 » contredisait « 10+ »)
        page.evaluate("data.level = 'debutant'")
        tap_muscle(page, '.mcard__map', 'lats', 'back')
        R.check('Objectif : 10 séries par semaine' in tip_text(page), f'{t} débutant : « {tip_text(page)} »')
        page.evaluate("delete data.level")
        page.click('.mcard .atlas-info__close')
        settle(page)
        page.click('[data-action="muscle-span"][data-span="month"]')
        settle(page)
        # Lien : « Séries par muscle », mêmes chiffres, ligne du muscle mise en avant
        tap_muscle(page, '.mcard__map', 'chest', 'front')
        page.locator('.atlas-info [data-action="go-stats-muscles"]').click()
        page.wait_for_selector('.view.stats-muscles')
        settle(page)
        val = lambda m: int(page.locator(f'.mrow[data-muscle="{m}"] .cell__value').inner_text())
        # Bulle : séries du sous-muscle touché ; Séries par muscle : celles du muscle entier (les deux de la même période)
        wk = page.evaluate(f"[partLoad('month').weekly[{json.dumps(part_chest)}], partLoad('month').weekly[{json.dumps(part_lats)}]]")
        R.check(wk == [n_chest, n_lats] and val('chest') >= n_chest and val('lats') >= n_lats, f'{t} bulle = séries du sous-muscle ({n_chest}, {n_lats}) ; muscle entier {val("chest")}, {val("lats")}')
        R.check(page.locator('.mrow--focus[data-muscle="chest"]').count() == 1, f'{t} ligne Pectoraux mise en avant')
        R.check(page.locator('.atlas-info, .btip').count() == 0, f'{t} carte fermée après le lien')
        page.click('[data-action="back"]')
        page.wait_for_selector('.view.stats')
        # Fiche exercice : principal / secondaire
        page.locator('[data-action="open-stats-ex"][data-ex="p1dcouch"]').click()
        page.wait_for_selector('.view.stats-ex .mpanel')
        page.locator('.mpanel').scroll_into_view_if_needed()
        bases_loaded(page, '.mpanel__map')
        w = page.locator('.mpanel__map').bounding_box()['width']
        R.check(w >= 200, f'{t} fiche : personnage agrandi ({w:.0f} px)')
        R.check(page.locator('.mpanel__map .body-map__m--sec[data-muscle="triceps"]').count() >= 1, f'{t} fiche : triceps en secondaire')
        tap_muscle(page, '.mpanel__map', 'chest', 'front')
        R.check(tip_text(page) == 'Pectoraux Muscle ciblé', f'{t} fiche : « {tip_text(page)} »')
        tap_muscle(page, '.mpanel__map', 'triceps', 'back')
        R.check(tip_text(page) == 'Triceps Muscle qui aide', f'{t} fiche : « {tip_text(page)} »')
        R.check(page.locator('.mpanel__map .body-map__back .body-map__hl[data-muscle="triceps"]').count() == 1
                and page.locator('.body-map__hl').count() == 1, f'{t} fiche : triceps mis en valeur, seul')
        R.check(tip_inside(page), f'{t} fiche : bulle dans l\'écran')
        shot(page, LOT, f'bulle-fiche-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_muscle_filter(bench, eng, dev, theme):
    """Filtre par muscle : feuille d'ajout (groupe puis muscle précis) et Bibliothèque (sections du groupe)."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        tab(page, 3)
        open_active_programme(page)
        page.click('[data-action="open-prog-session"][data-cat="push"]')
        page.wait_for_selector('.view.editor')
        # Feuille d'ajout de la séance (séance passée : même feuille, sans démarrer de séance)
        page.evaluate("openAddExSheet({ target: 'past', exclude: [], onPick: () => {} })")
        page.wait_for_selector('#axSearch')
        page.click('.mf__row:not(.mf__row--sub) [data-action="ax-muscle"][data-group="bras"]')
        settle(page)
        R.check(page.locator('.mf__row--sub [data-muscle="biceps"]').count() == 1, f'{t} feuille : muscles du groupe Bras proposés')
        page.click('[data-action="ax-muscle"][data-muscle="biceps"]')
        settle(page)
        subs = page.locator('#axList .ax__item .ax__sub').all_inner_texts()
        R.check(len(subs) >= 3 and all('Biceps' in x for x in subs), f'{t} feuille : uniquement des exercices biceps ({len(subs)}) {subs[:3]}')
        R.check(page.locator('[data-action="ax-muscle"][data-muscle="biceps"]').get_attribute('aria-pressed') == 'true', f'{t} pastille Biceps marquée')
        box = page.locator('.mf__row').first.bounding_box()
        R.check(box and box['height'] < 50, f'{t} une seule ligne de groupes (défile de côté) {box}')
        shot(page, LOT, f'filtre-feuille-{t}')
        # Re-toucher le groupe : d'abord tout le groupe, puis plus de filtre
        page.click('.mf__row:not(.mf__row--sub) [data-action="ax-muscle"][data-group="bras"]')
        settle(page)
        R.check(page.locator('.mf__row--sub [data-muscle=""]').get_attribute('aria-pressed') == 'true', f'{t} feuille : retour à tout le groupe')
        page.click('.mf__row:not(.mf__row--sub) [data-action="ax-muscle"][data-group="bras"]')
        settle(page)
        R.check(page.locator('.mf__row--sub').count() == 0, f'{t} feuille : groupe désélectionné')
        page.click('[data-action="sheet-done"]')
        settle(page)

        page.evaluate("navigate('library')")
        page.wait_for_selector('#libList')
        # Sans groupe choisi : une ligne illustrée par groupe (même ordre que les pastilles), nom et nombre
        # lus ensemble par VoiceOver, image décorative chargée, zone de toucher d'au moins 44 px
        rows = page.locator('.library .mgcs .mgc')
        ids = [rows.nth(i).get_attribute('data-group') for i in range(rows.count())]
        R.check(ids == ['pectoraux', 'dos', 'epaules', 'bras', 'abdominaux', 'jambes'], f'{t} Bibliothèque : groupes illustrés {ids}')
        # Intitulé VoiceOver = le texte affiché (WCAG 2.5.3) : pas d'aria-label, le nom et le nombre lus à la suite
        lab = ' '.join(rows.first.inner_text().split())
        R.check(rows.first.get_attribute('aria-label') is None and re.fullmatch(r'Pectoraux \d+ exercices', lab) is not None, f'{t} groupe : libellé VoiceOver « {lab} »')
        R.check(page.locator('.library .mgcs .mgc img[alt=""]').count() == 6, f'{t} groupes : images décoratives (alt vide)')
        page.wait_for_function("[...document.querySelectorAll('.library .mgcs .mgc img')].every(i => i.complete && i.naturalWidth > 0)", timeout=5000)
        R.check(min(rows.nth(i).bounding_box()['height'] for i in range(6)) >= 44, f'{t} groupes : 44 px au moins')
        shot(page, LOT, f'groupes-biblio-{t}')
        page.click('.library .mgcs .mgc[data-group="dos"]')
        settle(page)
        titles = page.locator('#libList .group-title').all_inner_texts()
        R.check(titles and titles[0].lower().startswith('dos ·') and all(x.lower().startswith('dos') for x in titles) and len(titles) <= 2, f'{t} Bibliothèque : section Dos, puis « Dos en second » {titles}')
        # Chaque exercice : personnage 3D au muscle principal à droite, comme les groupes (retour de Maxence, 13/11)
        srcs = page.eval_on_selector_all('#libList .mgc--ex', "rs => rs.map(r => r.querySelector('img')?.getAttribute('src') || '')")
        settle(page)
        R.check(srcs and all(x.startswith('img/muscles/') for x in srcs), f'{t} exercices : image du muscle principal ({len(srcs)}) {srcs[:2]}')
        R.check(min(b['height'] for b in [page.locator('#libList .mgc--ex').nth(i).bounding_box() for i in range(min(5, len(srcs)))]) >= 44, f'{t} exercices : 44 px au moins')
        # Groupe choisi : deux rangées de pastilles au plus, le matériel replié en tête des groupes (panel du 13/11)
        R.check(page.locator('.library .lib__equip').is_hidden(), f'{t} groupe choisi : rangée du matériel repliée')
        menu = page.locator('.library .mf__row:not(.mf__row--sub) > .lib__equip-menu:first-child')
        R.check(menu.count() == 1 and menu.inner_text().strip() == 'Matériel : Tout', f'{t} pastille « Matériel : Tout » en tête des groupes')
        R.check(menu.bounding_box()['height'] >= 44, f'{t} pastille Matériel de 44 pt')
        mb = menu.bounding_box()
        R.check(mb['x'] >= 0 and mb['x'] + mb['width'] <= page.viewport_size['width'], f'{t} pastille Matériel visible')
        # Groupe = niveau de navigation : titre « Dos », retour « ‹ Bibliothèque », ni « Tous les muscles » ni « Dos » en pastille
        R.check(page.locator('.library .navbar__title').inner_text().strip() == 'Dos', f'{t} groupe : titre de la barre « Dos »')
        back = page.locator('.library .navbar__back')
        R.check(back.count() == 1 and back.get_attribute('aria-label') == 'Retour : Bibliothèque' and back.inner_text().strip() == 'Bibliothèque'
                and back.get_attribute('data-action') == 'lib-muscle', f'{t} groupe : retour « Bibliothèque » ({back.inner_text().strip()})')
        R.check(page.evaluate("document.activeElement?.classList.contains('navbar__back')"), f'{t} groupe : focus VoiceOver sur le retour')
        R.check(page.locator('.library .mf__row:not(.mf__row--sub) [data-group=""], .library .mf__row:not(.mf__row--sub) [data-group="dos"]').count() == 0,
                f'{t} groupe : ni « Tous les muscles » ni le groupe en cours dans la rangée')
        # Sous-titres : une seule ligne, rien de coupé sans « … » ; VoiceOver lit nom, muscles et matériel entier
        lines = page.eval_on_selector_all('#libList .mgc--ex .mgc__sub', """els => els.map(el => ({ t: el.textContent,
            h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight),
            cut: (m => !!m && libSubOverflows(m))(el.querySelector('.mgc__mus')),
            eqCut: (q => !!q && (q.scrollWidth > q.clientWidth + 1 || q.getBoundingClientRect().right > el.getBoundingClientRect().right + 1))(el.querySelector('.mgc__eq')) }))""")
        R.check(lines and all(x['h'] <= x['lh'] * 1.2 for x in lines), f'{t} sous-titres sur une ligne {[x["t"] for x in lines if x["h"] > x["lh"] * 1.2][:3]}')
        R.check(not [x for x in lines if x['eqCut']], f'{t} matériel jamais coupé {[x["t"] for x in lines if x["eqCut"]][:3]}')
        cut = [x['t'] for x in lines if x['cut']]
        R.check(len(cut) <= len(lines) // 10, f'{t} sous-titres entiers (points de suspension en dernier recours : {len(cut)}/{len(lines)}) {cut[:3]}')
        # Texte agrandi : sous-titre entier, il peut passer à la ligne
        xl_cut = page.evaluate("""() => { document.documentElement.classList.add('type-xl');
            const n = [...document.querySelectorAll('#libList .mgc--ex .mgc__sub')].filter(el => el.scrollWidth > el.clientWidth + 1).length;
            document.documentElement.classList.remove('type-xl'); return n; }""")
        R.check(xl_cut == 0, f'{t} texte agrandi : sous-titres entiers ({xl_cut} coupés)')
        # Intitulé VoiceOver = le texte affiché (WCAG 2.5.3, 19/11) : nom, muscles, matériel, sans aria-label
        row = page.locator('#libList .mgc--ex[data-name="Soulevé de terre"]')
        lab = ' '.join(row.inner_text().split())
        R.check(row.get_attribute('aria-label') is None and lab.startswith('Soulevé de terre ') and lab.endswith('Salle'), f'{t} ligne : libellé VoiceOver = texte affiché « {lab} »')
        shot(page, LOT, f'exos-biblio-{t}')
        # Le toucher ouvre la feuille d'actions du matériel ; le choix filtre et s'affiche sur la pastille
        n_all = page.locator('#libList .mgc--ex').count()
        menu.click()
        page.wait_for_selector('.ios-dialog--sheet')
        settle(page)
        opts = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check(opts[:2] == ['Tout', 'Sans matériel'] and opts[-1] == 'Annuler', f'{t} feuille Matériel : {opts}')
        R.check('preferred' in (page.locator('.ios-dialog__btn', has_text='Tout').first.get_attribute('class') or ''), f'{t} feuille : choix en cours en gras')
        shot(page, LOT, f'materiel-feuille-{t}')
        page.locator('.ios-dialog__btn', has_text='Haltères et banc').click()
        settle(page)
        menu = page.locator('.library .lib__equip-menu')
        names = page.eval_on_selector_all('#libList .mgc--ex', 'rs => rs.map(r => r.dataset.name)')
        equips = page.evaluate("ns => ns.map(n => catalogueEntry(n).equip)", names)
        R.check(menu.inner_text().strip() == 'Matériel : Haltères et banc' and 'is-on' in menu.get_attribute('class'), f'{t} pastille : « {menu.inner_text().strip()} »')
        R.check(0 < len(names) < n_all and set(equips) == {'halteres'}, f'{t} choix du matériel : liste filtrée ({len(names)}/{n_all}) {set(equips)}')
        R.check(page.locator('.library .navbar__title').inner_text().strip() == 'Dos', f'{t} groupe gardé après le choix du matériel')
        shot(page, LOT, f'materiel-choisi-{t}')
        menu.click()
        page.wait_for_selector('.ios-dialog--sheet')
        settle(page)
        page.locator('.ios-dialog__btn', has_text='Tout').first.click()
        settle(page)
        R.check(page.locator('#libList .mgc--ex').count() == n_all, f'{t} retour à « Tout »')
        page.click('[data-action="lib-muscle"][data-muscle="lats"]')
        settle(page)
        subs = page.locator('#libList .mgc__sub').all_inner_texts()
        R.check(subs and all(x.startswith('Grand dorsal') for x in subs), f'{t} Bibliothèque : grand dorsal seulement, en tête ({len(subs)})')
        page.evaluate('scrollTo(0, 200)')
        page.click('.library .navbar__back')
        settle(page)
        R.check(page.locator('.library .mgcs .mgc').count() == 6 and page.locator('.library .mf__row').count() == 0, f'{t} retour « Bibliothèque » : groupes illustrés')
        R.check(page.evaluate('scrollY') == 0 and page.locator('.library .navbar__title').inner_text().strip() == 'Bibliothèque', f'{t} retour : en haut, titre « Bibliothèque »')
        R.check(page.evaluate("document.activeElement?.dataset.group") == 'dos', f'{t} retour : focus sur la ligne du groupe quitté')
        back = page.locator('.library .navbar__back')
        R.check(back.get_attribute('data-action') == 'back', f'{t} sans groupe : retour natif vers Programme')
        R.check(page.locator('.library .lib__equip').is_visible() and page.locator('.lib__equip-menu').count() == 0, f'{t} sans groupe : rangée du matériel comme avant')
        # Rouverte depuis Programme avec un groupe choisi : on repart des groupes illustrés (retour de Maxence, 13/11)
        page.locator('.library .mgcs .mgc[data-group="jambes"]').scroll_into_view_if_needed()
        page.click('.library .mgcs .mgc[data-group="jambes"]')
        settle(page)
        R.check(page.evaluate('scrollY') == 0 and page.locator('#libList .group-title').first.is_visible(), f'{t} groupe choisi : retour en haut, titre du groupe visible')
        # Cardio des jambes : le matériel reste entier (« Mollets · Quadriceps · Car… » sur iPhone SE, panel du 13/11)
        for n in ['Corde à sauter', 'Course à pied']:
            row = page.locator(f'#libList .mgc--ex[data-name="{n}"]')
            R.check(row.count() == 1, f'{t} {n} rangé dans Jambes')
            if row.count():
                row.scroll_into_view_if_needed()
                sub = row.locator('.mgc__sub').inner_text().replace('\u00a0', ' ')
                eq = row.locator('.mgc__eq').evaluate("q => q.scrollWidth <= q.clientWidth + 1 && q.getBoundingClientRect().right <= q.parentElement.getBoundingClientRect().right + 1")
                R.check(sub.endswith('· Cardio') and '…' not in sub and eq, f'{t} {n} : « {sub} »')
        # Deux muscles coupés : on aurait dû n'en garder qu'un (« Fessiers · Ischio-jambie… · Kettlebell »)
        two_cut = page.eval_on_selector_all('#libList .mgc__mus', "els => els.filter(m => m.textContent.includes('·') && libSubOverflows(m)).map(m => m.textContent)")
        R.check(not two_cut, f'{t} jamais deux muscles coupés {two_cut[:3]}')
        shot(page, LOT, f'jambes-biblio-{t}')
        page.evaluate('scrollTo(0, 0)')
        page.evaluate("switchTab('program')")
        page.wait_for_selector('[data-action="go-library"]')
        page.click('[data-action="go-library"]')
        page.wait_for_selector('#libList')
        R.check(page.locator('.library .mgcs .mgc').count() == 6, f'{t} Bibliothèque rouverte : groupes illustrés, pas le dernier filtre')
        page.fill('#libSearch', 'curl')
        R.check(page.locator('.library .mgcs').is_hidden(), f'{t} recherche : groupes masqués')
        # Abducteurs et Adducteurs (une lettre d'écart, l'un sous l'autre) : le geste en sous-titre, lu aussi par VoiceOver
        page.fill('#libSearch', 'ducteurs machine'); settle(page)
        subs = page.evaluate("""() => Object.fromEntries([...document.querySelectorAll('#libList .mgc--ex')].map(b =>
            [b.dataset.name, [b.querySelector('.mgc__sub').textContent, b.textContent.replace(/\\s+/g, ' ')]]))""")   # intitulé = texte affiché
        R.check(subs.get('Abducteurs machine', [''])[0] == 'Écarter les cuisses (fessiers)' and subs.get('Adducteurs machine', [''])[0] == 'Serrer les cuisses'
                and 'Écarter les cuisses' in subs['Abducteurs machine'][1] and 'Serrer les cuisses' in subs['Adducteurs machine'][1],
                f'{t} Abducteurs / Adducteurs : geste en sous-titre {subs}')
        page.fill('#libSearch', '')
        # Fiche sans vidéo ni animation 3D : le muscle principal en grande image ; avec l'animation 3D : l'animation (t_fiche).
        # Muscle aux sous-muscles plein et atténué (Pec deck : haut des pectoraux atténué) : le personnage détaillé en tête,
        # jamais l'image du muscle entier en rouge plein (panel atlas t2)
        page.evaluate("navigate(makeRoute('library-ex', 'Curl marteau'))")
        page.wait_for_selector('.view.library-ex .exhero__img')
        R.check(page.get_attribute('.library-ex .exhero__img', 'src') == 'img/muscles/brachialis.webp', f'{t} fiche : image du muscle principal en tête')
        page.evaluate("navigate(makeRoute('library-ex', 'Pec deck'))")
        page.wait_for_selector('.view.library-ex .exhero--atlas')
        R.check(page.locator('.library-ex .exhero__img').count() == 0, f'{t} Pec deck : personnage détaillé en tête, pas l\'image des pectoraux en rouge plein')
        page.evaluate("navigate('library')")
        page.wait_for_selector('.view.library')
        R.check(no_hscroll(page), f'{t} pas de défilement horizontal de la page')
        shot(page, LOT, f'filtre-biblio-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def tab_ok(page):
    """Onglets de la fiche : aucun nom coupé, aucun débordement"""
    return page.evaluate("""() => [...document.querySelectorAll('.library-ex .extabs [role="tab"]')]
        .every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= innerWidth)""")


def fiche_tab(page, k):
    page.click(f'.library-ex .extabs [data-tab="{k}"]')
    settle(page)
    return page.locator(f'#expanel-{k}')


def t_fiche(bench, eng, dev, theme):
    """Fiche d'un exercice : grande illustration en tête, titre, onglets À propos · Historique · Courbe · Records"""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        # Animation 3D en tête (sortie de « Comment faire »), bouton pause compris ; titre et « muscles · matériel » dessous
        page.evaluate("navigate(makeRoute('library-ex', 'Squat barre'))")
        page.wait_for_selector('.library-ex .exhero .exvideo--3d')
        order = page.evaluate("""() => { const h = document.querySelector('.exhero'), t = document.querySelector('.exhead__title');
            return !!(h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) && h.getBoundingClientRect().width >= document.querySelector('.extabs').getBoundingClientRect().width - 1; }""")
        R.check(order and page.locator('.howto .exvideo').count() == 0 and page.locator('.exhero .exvideo__play').count() == 1,
                f'{t} animation 3D en tête, pleine largeur, avant le titre, avec son bouton')
        R.check(page.inner_text('.exhead__title').strip() == 'Squat barre' and page.inner_text('.exhead__sub').strip() .replace('\xa0', ' ') == 'Quadriceps · Grand fessier · Salle',
                f'{t} titre et ligne « muscles · matériel » ({page.inner_text(".exhead__sub")!r})')
        # Onglets : tablist, À propos à l'ouverture, un seul panneau visible
        tabs = page.locator('.library-ex .extabs[role="tablist"] [role="tab"]')
        R.check([x.strip() for x in tabs.all_inner_texts()] == ['À propos', 'Historique', 'Courbe', 'Records'], f'{t} onglets {tabs.all_inner_texts()}')
        R.check(page.get_attribute('#extab-about', 'aria-selected') == 'true' and page.locator('.expanel:not([hidden])').count() == 1, f'{t} À propos ouvert')
        R.check(tab_ok(page), f'{t} onglets : aucun nom coupé')
        # Conseil mis en avant, puis 2 consignes et « Plus » qui déplie le reste
        R.check('Erreur fréquente' in page.inner_text('#expanel-about .extip') and page.locator('.extip .icon--exclamationmark-triangle').count() == 1,
                f'{t} conseil dans À propos, triangle d\'avertissement (pas le « i » d\'info)')
        # Panel « yeux neufs » du 16/11 : « Comment faire » en tête d'À propos, avant l'erreur fréquente, visible sans défiler
        first = page.evaluate("document.querySelector('#expanel-about > .group-title')?.textContent.trim()")
        howto_top = page.evaluate("document.querySelector('#expanel-about .howto').getBoundingClientRect().top < document.querySelector('#expanel-about .extip').getBoundingClientRect().top")
        R.check(first == 'Comment faire' and howto_top, f'{t} « Comment faire » en tête d\'À propos ({first!r})')
        # Affiche en vraie image sur l'animation : jamais de carré noir avant la première image
        R.check(page.locator('.exhero .exvideo__poster').count() == 1 and page.get_attribute('.exhero .exvideo__poster', 'src') == 'img/anim/squat-barre.webp',
                f'{t} affiche de l\'animation en image')
        more = page.evaluate("""() => { const b = document.querySelector('.howto__more').getBoundingClientRect(), c = document.querySelector('.howto').getBoundingClientRect();
            return { h: b.height, w: b.width, cw: c.width }; }""")
        R.check(more['h'] >= 44 and abs(more['w'] - more['cw']) < 1, f'{t} « Plus » : 44 pt de haut, toute la largeur {more}')
        shown = lambda: page.locator('.howto__cues li:visible').count()
        total = page.locator('.howto__cues li').count()
        R.check(shown() == 2 and total > 2, f'{t} 2 consignes visibles sur {total}')
        page.click('.howto__more')
        R.check(shown() == total and page.locator('.howto__more').count() == 0, f'{t} « Plus » : toutes les consignes, bouton retiré')
        # Exercice fait (fixtures) : séances avec leurs séries, records, courbe dessinée
        hist = fiche_tab(page, 'history')
        rows = hist.locator('[data-action="open-history"]')
        R.check(rows.count() >= 1 and ' × ' in rows.first.inner_text() and hist.locator('[data-action="open-stats-ex"]').count() == 1,
                f'{t} Historique : séances (date, séries kg × reps) et « Voir les progrès »')
        rec = fiche_tab(page, 'records').inner_text()
        R.check(all(k in rec for k in ['Record', 'Record 1RM est.', 'Meilleures reps', 'Meilleur volume']), f'{t} Records : charge, 1RM, reps, volume')
        fiche_tab(page, 'chart')
        R.check(page.evaluate("document.querySelector('#exChart canvas').width > 0"), f'{t} Courbe dessinée')
        # Onglet gardé quand la fiche est redessinée (choix de la courbe), À propos pour un autre exercice
        page.click('#expanel-chart [data-mode="volume"]')
        settle(page)
        R.check(page.get_attribute('#extab-chart', 'aria-selected') == 'true', f'{t} onglet gardé après « Volume »')
        page.evaluate("navigate(makeRoute('library-ex', 'Pec deck'))")
        page.wait_for_selector('.library-ex .exhero--atlas')
        R.check(page.get_attribute('#extab-about', 'aria-selected') == 'true', f'{t} autre exercice : retour à À propos')
        R.check(page.get_attribute('.exhero--atlas .body-map', 'aria-hidden') == 'true', f'{t} image décorative (le titre dit tout)')
        R.check(page.locator('#expanel-about .mpanel').count() == 1, f'{t} Pec deck (secondaires) : silhouette gardée')
        # Jamais fait : état vide utile dans Historique, Courbe et Records
        for k in ['history', 'chart', 'records']:
            R.check('Pas encore fait' in fiche_tab(page, k).inner_text(), f'{t} {k} vide : « Pas encore fait »')
        R.check(no_hscroll(page), f'{t} fiche : pas de défilement horizontal')
        # Image du muscle en tête et aucun secondaire : le personnage détaillé quand même (panel atlas t1 : toute fiche a un
        # personnage ; avant, une ligne de texte « Brachial, Biceps, Avant-bras »)
        page.evaluate("navigate(makeRoute('library-ex', 'Curl marteau'))")
        page.wait_for_selector('.library-ex .exhero__img')
        R.check(page.locator('.library-ex .mpanel--atlas').count() == 1 and page.locator('.library-ex .mline').count() == 0
                and 'Brachial' in page.inner_text('.library-ex .mline2[data-level="2"]'),
                f'{t} sans secondaire : personnage détaillé et ligne des muscles ciblés ({page.locator(".library-ex .mline2").all_inner_texts()})')
        R.check('\u00a0· ' in typo_raw(page, "() => document.querySelector('.exhead__sub').textContent"), f'{t} « · » collé au muscle d\'avant')
        # Texte agrandi : illustration plus petite, onglets sur deux rangées, rien de coupé
        page.add_style_tag(content='html { font-size: 28px !important; }')
        page.evaluate("window.dispatchEvent(new Event('resize'))")
        settle(page)
        if page.evaluate("document.documentElement.classList.contains('type-xl')"):
            g = page.evaluate("""() => ({ hero: document.querySelector('.exhero').getBoundingClientRect().width,
                tabs: document.querySelector('.extabs').getBoundingClientRect().width })""")
            R.check(0 < g['hero'] < g['tabs'] and tab_ok(page) and no_hscroll(page), f'{t} type-xl : image réduite, onglets entiers {g}')
            tr = page.evaluate("""() => { const t = document.querySelector('.library-ex .cell__trail'), v = t.querySelector('.cell__value').getBoundingClientRect(),
                i = t.querySelector('.icon').getBoundingClientRect(); return Math.abs((v.top + v.bottom) / 2 - (i.top + i.bottom) / 2) < v.height / 2; }""")
            R.check(tr, f'{t} type-xl : « Vérifiés » et chevron sur la même ligne')
            # Recherche de la Bibliothèque : « Nom, muscle ou maté… » coupé en AX33, texte court ; aria-label complet
            page.evaluate("navigate('library')"); page.wait_for_selector('#libSearch')
            ph = page.locator('#libSearch').evaluate("e => [e.placeholder, e.getAttribute('aria-label')]")
            R.check(ph == ['Rechercher', 'Rechercher un exercice par nom, muscle ou matériel'], f'{t} type-xl : texte d\'aide court de la recherche {ph}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def once_static(bench):
    files = ['js/data/muscles.js', 'js/data/exercise-catalogue.js', 'js/data/muscle-load.js', 'js/ui/body-map.js', 'js/ui/body-tip.js', 'js/features/muscles.js', 'js/features/muscle-tip.js', 'css/muscles.css', 'css/atlas-zoom.css', 'css/progress-atlas.css']
    for f in files:
        n = sum(1 for _ in open(os.path.join(APP_DIR, f), encoding='utf-8'))
        R.check(n <= 400, f'{f} : {n} lignes (400 au plus)')
    for f in ('css/muscles.css', 'css/atlas-zoom.css', 'css/progress-atlas.css', 'css/atlas-info.css'):
        css = open(os.path.join(APP_DIR, f), encoding='utf-8').read()
        R.check(not re.findall(r'#[0-9a-fA-F]{3,8}\b|rgba?\(', css), f'{f} : couleurs en tokens seulement')
    # Carte dessinée dans un canvas (story de partage) : images chargées, muscle teinté de la couleur voulue
    with bench.page('chromium', 'Pixel 7', 'dark') as page:
        seed(page, 'dark', ppl_v2_today_json())
        px = page.evaluate("""async () => {
            const c = await bodyMapImage({ chest: 1 }, { view: 'front', body: 'male', colors: { heat: '#FF0000', bright: .5 } });
            if (!c) return null;
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            let red = 0, gray = 0;
            for (let i = 0; i < d.length; i += 4) {
              if (d[i + 3] < 200) continue;
              if (d[i] > 80 && d[i + 1] < 40 && d[i + 2] < 40) red++; else if (Math.abs(d[i] - d[i + 2]) < 12) gray++;
            }
            return { w: c.width, red, gray };
        }""")
        R.check(px and px['red'] > 2000 and px['gray'] > 20000, f'bodyMapImage : base grise et pectoraux teintés en rouge {px}')


run_main(R, [t_progress, t_progres_grand_texte, t_empty, t_sans_muscles, t_editor, t_library_muscles, t_add_sheet, t_muscle_filter, t_fiche, t_silhouette, t_tip], once=[once_static])
