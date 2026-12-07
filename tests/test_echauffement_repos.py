"""Repos après un échauffement (choix de Maxence du 07/12) : 45 s quand un autre échauffement suit, le repos de
l'exercice après le dernier (avant la première série de travail) ; un repos réglé sous 45 s est gardé ; superset
inchangé (repos du tour ou enchaînement). Le minuteur de la barre et la Live Activity disent la même durée."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'echauffement_repos'
R = Results(LOT)


def start(page, cat, warm, rest=None, ei=0):
    page.evaluate(f"startSession('{cat}')")
    page.wait_for_selector('.view.session')
    page.evaluate("""([n, rest, ei]) => { const ex = activeSession.exercises[ei];
        for (let k = 0; k < n; k++) ex.sets.unshift({ weight: '10', reps: '8', warmup: true });
        if (rest != null) ex.rest = rest;
        persistSession(); render(); }""", [warm, rest, ei])
    settle(page)


def validate(page, si, ei=0):
    b = page.locator(f'[data-action="validate-set"][data-ei="{ei}"][data-si="{si}"]')
    b.scroll_into_view_if_needed()
    b.click()
    settle(page)


def rest_now(page):
    """(repos en cours, durée, texte du minuteur, durée de la Live Activity, secondes jusqu'à sa fin)"""
    return page.evaluate("""(() => { if (!restActive) return [false];
        const p = restActivityPayload(activeSession, techNextSub() || currentSet(), { endTime: restEndTime, total: restTotal });
        return [true, restTotal, document.querySelector('.rest-mini__timer')?.textContent.trim(), p.total,
                Math.round((p.endTime - Date.now()) / 1000)]; })()""")


def skip(page):
    page.evaluate("stopRest(); removeRestUI(); render()")
    settle(page)


def check_rest(page, t, what, secs):
    r = rest_now(page)
    ok = r[0] and r[1] == secs and r[3] == secs and abs(r[4] - secs) <= 2 and r[2] in (f'{secs // 60}:{secs % 60:02d}', f'{secs // 60}:{secs % 60 - 1:02d}')
    R.check(ok, f'{t} {what} : repos {secs} s (minuteur et Live Activity) {r}')


def t_echauffement(bench, eng, dev, theme):
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        # Trois échauffements : 45, 45, puis le repos de l'exercice
        start(page, 'push', 3, rest=120)
        validate(page, 0); check_rest(page, t, '1er échauffement', 45)
        shot(page, LOT, f'{t}-45s')
        skip(page)
        validate(page, 1); check_rest(page, t, '2e échauffement', 45)
        skip(page)
        validate(page, 2); check_rest(page, t, 'dernier échauffement', 120)
        skip(page)
        validate(page, 3); check_rest(page, t, '1re série de travail', 120)
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')
        # Un seul échauffement : repos normal
        seed(page, theme, ppl_v2_today_json())
        start(page, 'push', 1, rest=90)
        validate(page, 0); check_rest(page, t, 'échauffement unique', 90)
        # Repos réglé à 30 s : gardé entre deux échauffements
        seed(page, theme, ppl_v2_today_json())
        start(page, 'push', 2, rest=30)
        validate(page, 0); check_rest(page, t, 'repos de 30 s', 30)
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_superset(bench, eng, dev, theme):
    """Superset avec échauffement : comme avant, l'exercice suivant du tour enchaîne sans repos, et le repos du tour
    (repos du dernier exercice du groupe) après le tour, jamais 45 s."""
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        d = ppl_v2_today()
        pull = d['programmes']['ppl']['exercises']['pull']
        pull[0]['ss'] = pull[1]['ss'] = 'w3'
        pull[1]['rest'] = 100
        seed(page, theme, json.dumps(d, ensure_ascii=False))
        start(page, 'pull', 2)
        validate(page, 0)
        R.check(page.evaluate("restActive") is False, f'{t} superset : l\'exercice suivant enchaîne après l\'échauffement')
        validate(page, 0, ei=1)
        r = rest_now(page)
        R.check(r[0] and r[1] == 100 and r[3] == 100, f'{t} superset : repos du tour après le tour {r}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_echauffement, t_superset])
