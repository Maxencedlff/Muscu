"""Supersets : création depuis la séance, enchaînement sans repos, repos à la fin du tour, exercice
fait seul, reprise après fermeture de l'app, retrait ; création dans Programme › Séance.

Captures : $PPL_SCRATCH/shots/lotsuperset/.
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_superset.py (ou sans variable : tous les appareils).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'superset'
R = Results(LOT)


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def resting(page):
    return page.evaluate("document.querySelector('.view.session')?.classList.contains('session--resting')")


def current(page):
    return page.evaluate("(e => e ? [+e.dataset.ei, +e.dataset.si] : null)(document.querySelector('.session-set--current'))")


def skip_rest(page):
    for sel in ('.rest-overlay [data-action="skip-rest"]', '.rest-mini__skip'):
        loc = page.locator(sel)
        if loc.count() and loc.first.is_visible():
            loc.first.click()
            break
    settle(page)


def validate(page, ei, si):
    page.click(f'[data-action="validate-set"][data-ei="{ei}"][data-si="{si}"]')
    settle(page)


def push_prog(page):
    return json.loads(ls(page, 'ppl_v2'))['programmes']['ppl']['exercises']['push']


def t_seance(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        page.click('[data-action="start-session"][data-cat="push"]')
        page.wait_for_selector('.view.session')
        names = [n.strip() for n in page.locator('.ex-card__name').all_inner_texts()]

        # ⋯ du 1er exercice › Superset avec… › le 3e
        page.click('.ex-card__more[data-ei="0"]')
        settle(page)
        tap_dialog(page, 'Superset avec')
        page.wait_for_selector('.ssp')
        page.locator('.ssp .mpick__row').nth(1).click()
        page.click('.sheet__btn--confirm')
        settle(page)
        R.check(page.locator('.ss-card').count() == 1, f'{t} une carte de superset')
        members = [n.strip() for n in page.locator('.ss-member__name').all_inner_texts()]
        R.check(members == [names[0], names[2]], f'{t} le 3e exercice rejoint le 1er {members}')
        R.check([x.strip() for x in page.locator('.ss-member .ss-tag').all_inner_texts()] == ['A1', 'A2'], f'{t} lettres A1, A2')
        prog = push_prog(page)
        R.check(prog[0].get('ss') and prog[0].get('ss') == prog[1].get('ss') and prog[1]['name'] == names[2], f'{t} enregistré dans le programme')
        shot(page, LOT, f'{t}-1-carte')

        # A1 : pas de repos, A2 devient la série courante ; A2 : repos
        validate(page, 0, 0)
        R.check(not resting(page), f'{t} pas de repos après A1')
        R.check(current(page) == [1, 0], f'{t} série courante A2 S1 ({current(page)})')
        R.check('validée · enchaîne' in sess_undo_text(page), f'{t} « Série 1 validée · enchaîne … » ({sess_undo_text(page)!r})')
        # « Annuler » (en ligne) puis revalider A1 : on enchaîne toujours
        sess_undo(page)
        validate(page, 0, 0)
        R.check(not resting(page) and current(page) == [1, 0], f'{t} Annuler puis revalider : enchaîne ({current(page)})')
        validate(page, 1, 0)
        R.check(resting(page), f'{t} repos à la fin du tour')
        R.check(current(page) == [0, 1], f'{t} tour 2 : A1 S2 ({current(page)})')
        shot(page, LOT, f'{t}-2-repos')
        skip_rest(page)

        # A1 refait seul deux fois de suite (A2 pris) : la 2e fois, repos
        validate(page, 0, 1)
        R.check(not resting(page), f'{t} A1 S2 : on enchaîne')
        validate(page, 0, 2)
        R.check(resting(page), f'{t} A1 deux fois de suite : repos')
        skip_rest(page)

        # Fermeture puis reprise de l'app au milieu : le groupe et la série courante reviennent
        page.reload()
        page.wait_for_selector('#app > *')
        if not page.locator('.view.session').count():
            page.click('[data-action="resume-session"]')
            page.wait_for_selector('.view.session')
        R.check(page.locator('.ss-card').count() == 1, f'{t} reprise : superset gardé')
        R.check(current(page) == [1, 1], f'{t} reprise : A2 S2 à faire ({current(page)})')

        # Retirer du superset : séance et programme
        page.click('.ss-member .ex-card__more[data-ei="0"]')
        settle(page)
        tap_dialog(page, "Plus d'options")
        settle(page)
        tap_dialog(page, 'Retirer du superset')
        settle(page)
        R.check(page.locator('.ss-card').count() == 0, f'{t} superset défait')
        R.check(not any(e.get('ss') for e in push_prog(page)), f'{t} programme défait')
        R.check(not page.errors, f'{t} erreurs JS {page.errors}')


def rounds_dom(page):
    """Tours affichés dans la carte du superset : ['A1 A2', 'A1 A2', …] (lettre de chaque série, dans l'ordre)."""
    return page.evaluate("""[...document.querySelectorAll('.ss-card .ss-round')].map(r =>
        [...r.querySelectorAll('.session-set:not(.session-set--sub)')].map(x => x.querySelector('.ss-tag')?.textContent.trim()).join(' '))""")


def t_tour_ajoute(bench, eng, dev, theme):
    """Retour de Maxence du 30/11 : « + Tour » dans un superset dont un exercice a une série de moins (Presse à cuisses 4,
    Fentes 3) mettait la série ajoutée de la presse seule sous le superset, à faire après lui. Le tour ajouté est un vrai
    tour, à la fin : A1 puis A2, repos après lui seulement ; la Fentes saute le 4e tour qu'elle n'avait pas."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        page.evaluate("startSession('legs')")
        page.wait_for_selector('.view.session')
        settle(page)
        # Squat fait, puis superset Presse à cuisses (4 séries) + Fentes (3 séries)
        page.evaluate("activeSession.exercises[0].sets.forEach(s => s.done = true); activeSession.exercises[1].ss = 'g';"
                      " activeSession.exercises[2].ss = 'g'; activeSession.lastEi = null; persistSession(); render()")
        settle(page)
        n1, n2 = page.evaluate('[1, 2].map(i => activeSession.exercises[i].sets.length)')
        R.check((n1, n2) == (4, 3), f'{t} données : 4 et 3 séries ({n1}, {n2})')
        validate(page, 1, 0)
        validate(page, 2, 0)
        skip_rest(page)
        R.check(rounds_dom(page) == ['A1 A2', 'A1 A2', 'A1 A2', 'A1'], f'{t} avant : 4e tour sans A2 {rounds_dom(page)}')
        page.locator('.ss-card [data-action="add-round"]').scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-4-tour-avant')
        page.click('.ss-card [data-action="add-round"]')
        settle(page)
        R.check(rounds_dom(page) == ['A1 A2', 'A1 A2', 'A1 A2', 'A1', 'A1 A2'], f'{t} + Tour : un 5e tour A1 puis A2 {rounds_dom(page)}')
        last = page.locator('.ss-card .ss-round').last
        R.check(last.locator('.ss-round__title').inner_text().strip() == 'Tour 5', f'{t} + Tour : titre « Tour 5 »')
        # Cases : la dernière série de l'exercice (pas d'objectif augmenté), « Avant » vide (pas de 5e série la dernière fois)
        new = page.evaluate("[1, 2].map(i => { const e = activeSession.exercises[i], s = e.sets.at(-1), p = e.sets.at(-2); return [s.weight === p.weight && s.reps === p.reps, s.prev, s.ssRound]; })")
        R.check(new == [[True, None, 5], [True, None, 5]], f'{t} + Tour : cases reprises de la série d\'avant, tour 5 noté {new}')
        last.scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-5-tour-apres')
        # Rechargement : le tour reste à sa place
        page.reload()
        page.wait_for_selector('#app > *')
        if not page.locator('.view.session').count():
            page.evaluate("navigate('session')")
            page.wait_for_selector('.view.session')
        settle(page)
        R.check(rounds_dom(page) == ['A1 A2', 'A1 A2', 'A1 A2', 'A1', 'A1 A2'], f'{t} rechargement : tours gardés {rounds_dom(page)}')
        # Ordre réel : série courante, repos (fin de tour) ou enchaînement, et « Ensuite » de la barre de repos
        seen = []
        for _ in range(12):
            c = current(page)
            if not c or c[0] not in (1, 2):
                break
            validate(page, *c)
            seen.append(f'{c[0]}:{c[1]}{"|" if resting(page) else ">"}')
            if resting(page) and current(page) and current(page)[0] in (1, 2) and current(page)[1] == 4:
                nxt = page.evaluate('nextSetText()')
                R.check(nxt.startswith('Presse à cuisses · Série 5'), f'{t} repos avant le 5e tour : ensuite la presse ({nxt!r})')
            skip_rest(page)
        R.check(seen == ['1:1>', '2:1|', '1:2>', '2:2|', '1:3|', '1:4>', '2:3|'], f'{t} ordre : tour 4 presse seule, puis presse et fentes {seen}')
        # Séance enregistrée : le tour ne laisse rien dans l'historique (champ propre à la séance en cours)
        entry = page.evaluate("JSON.stringify(sessionHistoryEntry(activeSession.programme, activeSession.category))")
        R.check('ssRound' not in entry and '"ss":"g"' in entry, f'{t} historique : superset gardé, ssRound non enregistré')
        R.check(not page.errors, f'{t} tour ajouté : erreurs JS {page.errors}')


def t_editeur(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        page.evaluate("navigate('editor:pull')")
        page.wait_for_selector('[data-action="ed-superset"]')
        page.click('[data-action="ed-superset"]')
        page.wait_for_selector('.ssp')
        page.locator('.ssp .mpick__row').nth(3).click()
        page.locator('.ssp .mpick__row').nth(4).click()
        page.click('.sheet__btn--confirm')
        settle(page)
        tags = [x.strip() for x in page.locator('.ed-row .ss-tag').all_inner_texts()]
        R.check(tags == ['A1', 'A2'], f'{t} éditeur : pastilles {tags}')
        pull = json.loads(ls(page, 'ppl_v2'))['programmes']['ppl']['exercises']['pull']
        R.check(pull[3].get('ss') and pull[3]['ss'] == pull[4].get('ss'), f'{t} éditeur : groupe enregistré')
        shot(page, LOT, f'{t}-3-editeur')
        # Programme › Exercice › Retirer, appliqué par OK
        page.click('[data-action="edit-ex"][data-i="4"]')
        page.wait_for_selector('[data-action="ex-ss-leave"]')
        page.click('[data-action="ex-ss-leave"]')
        page.click('[data-action="save-ex"]')
        settle(page)
        pull = json.loads(ls(page, 'ppl_v2'))['programmes']['ppl']['exercises']['pull']
        R.check(not any(e.get('ss') for e in pull), f'{t} éditeur : retiré du superset')
        R.check(not page.errors, f'{t} éditeur : erreurs JS {page.errors}')


if __name__ == '__main__':
    run_main(R, [t_seance, t_tour_ajoute, t_editeur])
