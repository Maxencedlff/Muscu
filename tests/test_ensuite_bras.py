"""Deux défauts de séance (retours du 07/12, Pixel 7) :
1. Barre de repos, ligne « Ensuite » : passée à la ligne, la série perdait son « · » de tête, devenait plus courte et
   remontait à côté du nom, collée (« Développé couché haltèresSérie 2 »). Vérifié avec 32,5 kg et des noms courts à
   très longs : jamais de série collée au nom, jamais une ligne qui commence par « · ».
2. Exercice noté par bras : sous le titre « Série 1 », les lignes disaient « 1 Gauche », « 1 Droit » ; le côté seul
   maintenant (le numéro reste lu par VoiceOver). Superset : la lettre (A1) reste, il n'y a pas de titre."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'ensuite_bras'
R = Results(LOT)
NAMES = ['Curl', 'Développé couché haltères', 'Rowing haltère unilatéral', 'Écarté à la poulie vis-à-vis haute',
         'Développé incliné haltères prise neutre serrée', 'Extension triceps poulie haute corde unilatérale']


def ensuite_state(page):
    """Ligne « Ensuite » : (« · » de tête visible, série sous la ligne du nom, série à droite du nom sur sa ligne)"""
    return page.evaluate("""(() => { const n = document.querySelector('.rest-mini__next'); if (!n) return null;
        const name = n.querySelector('.rest-mini__name'), t = n.querySelector('.rest-mini__tail'), lead = n.querySelector('.rest-mini__lead');
        const a = name.getBoundingClientRect(), b = t.getBoundingClientRect();
        return { lead: !!lead && getComputedStyle(lead).display !== 'none', below: b.top >= a.bottom - 1,
                 text: n.innerText.replace(/\\s+/g, ' ').trim(), inside: b.right <= n.getBoundingClientRect().right + 1 }; })()""")


def t_ensuite(bench, eng, dev, theme):
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        page.evaluate("startSession('push')")
        page.wait_for_selector('.view.session')
        page.evaluate("""() => { const ex = activeSession.exercises[0]; ex.sets.forEach(s => { s.weight = '32.5'; s.reps = '10'; });
            persistSession(); render(); }""")
        settle(page)
        page.click('[data-action="validate-set"][data-ei="0"][data-si="0"]')
        settle(page)
        for name in NAMES:
            page.evaluate("n => { activeSession.exercises[0].name = n; render(); }", name)
            settle(page)
            st = ensuite_state(page)
            if st is None:
                R.check(False, f'{t} « {name} » : pas de ligne « Ensuite »')
                continue
            # Sans « · » : la série est sur sa propre ligne ; avec : sur la ligne du nom (jamais « · » en début de ligne)
            R.check(st['lead'] != st['below'], f'{t} « {name} » : séparateur ou passage à la ligne {st}')
            R.check('32,5' in st['text'] and st['inside'], f'{t} « {name} » : 32,5 kg entier dans la barre ({st["text"]})')
        page.evaluate("n => { activeSession.exercises[0].name = n; render(); }", NAMES[1])
        settle(page)
        shot(page, LOT, f'{t}-ensuite')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def first_cols(page):
    return page.evaluate("""[...document.querySelectorAll('.ex-card[data-ei="0"] .session-set')]
        .map(r => r.querySelector('.set-n')?.innerText.replace(/\\s+/g, ' ').trim())""")


def t_bras_sans_numero(bench, eng, dev, theme):
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        d = ppl_v2_today()
        d['programmes']['ppl']['exercises']['pull'].insert(0, make_ex('cc1curlc', 'Curl concentration', 3))
        seed(page, theme, json.dumps(d, ensure_ascii=False))
        page.evaluate("startSession('pull')")
        page.wait_for_selector('.view.session')
        page.locator('[data-action="side-toggle"][data-ei="0"]').click()
        settle(page)
        cols = first_cols(page)
        R.check(cols[:6] == ['Gauche', 'Droit'] * 3, f'{t} côté seul sous « Série N » {cols}')
        caps = page.evaluate("""[...document.querySelectorAll('.ex-card[data-ei="0"] .sets__caption--pair')].map(c => c.innerText.trim())""")
        R.check(caps == ['Série 1', 'Série 2', 'Série 3'], f'{t} titres {caps}')
        lbl = page.locator('[data-action="validate-set"][data-ei="0"][data-si="0"]').get_attribute('aria-label')
        R.check('série 1' in lbl.lower() and 'bras gauche' in lbl, f'{t} VoiceOver garde la série et le bras « {lbl} »')
        page.click('[data-action="validate-set"][data-ei="0"][data-si="0"]'); settle(page)
        cols = first_cols(page)
        R.check(cols[:2] == ['Gauche', 'Droit'], f'{t} série validée : côté seul {cols[:2]}')
        shot(page, LOT, f'{t}-bras')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_ensuite, t_bras_sans_numero])
