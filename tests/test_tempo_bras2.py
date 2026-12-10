"""Second bras guidé au tempo quand le premier a été validé sans le guidage (séance du 07/12 : rowing bûcheron un bras,
tempo guidé, bras gauche validé d'un ✓, plus aucun ▶ pour le bras droit). Le ▶ du second côté se lit dans la série
(tempoSide2Due, js/features/effort-tempo.js) : il revient quelle que soit la façon dont le premier côté a été validé.
Cas de Maxence, puis les cousins (2e série, guidage arrêté au second bras sans rep, retour en arrière, « Annuler »,
drop set, superset, échauffement) et les pièges (appli rechargée entre les deux bras, double toucher sur ✓ et sur ▶,
iPhone SE en texte agrandi). Horloge avancée en déplaçant les horodatages de l'effort (comme test_tempo_bras.py)."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'tempo_bras2'
R = Results(LOT)
P2 = '.ex-card[data-ei="0"] .session-set--side [data-action="start-effort"]'   # ▶ des lignes du second bras


def tempo_data(ss=False, warm=False):
    """Données réalistes + « Rowing bûcheron un bras » guidé au son (tempo 1-0-1-0, préparation 5 s) en tête du Pull ;
    ss : en superset avec l'exercice suivant ; warm : une série d'échauffement avant les séries de travail."""
    d = ppl_v2_today()
    ex = make_ex('rb1rowb', 'Rowing bûcheron un bras', 3)
    ex.update({'tempo': '1-0-1-0', 'tempoGuide': True, 'tempoPrep': 5})
    pull = d['programmes']['ppl']['exercises']['pull']
    pull.insert(0, ex)
    if ss:
        ex['ss'] = pull[1]['ss'] = 'b2'
    d['rirOn'] = True
    return json.dumps(d, ensure_ascii=False, separators=(',', ':')), warm


def start(page, data, reps='8'):
    """Séance Pull, rowing à 20 kg × reps, chaque bras noté à part (l'interrupteur au-dessus des séries)."""
    d, warm = data
    page.evaluate("startSession('pull')")
    page.wait_for_selector('.view.session')
    page.evaluate("""([reps, warm]) => { const ex = activeSession.exercises[0];
        ex.sets.forEach(s => { s.reps = reps; s.weight = '20'; });
        if (warm) ex.sets.unshift({ weight: '10', reps: '8', warmup: true });
        persistSession(); render(); }""", [reps, warm])
    settle(page)
    tog = page.locator('[data-action="side-toggle"][data-ei="0"]')
    if tog.count():
        tog.click()
    else:   # superset : l'interrupteur est dans ⋯ › Plus d'options
        page.evaluate("toggleSides(0)")
    settle(page)
    R.check(page.evaluate("activeSession.exercises[0].sets.filter(s => !s.warmup).every(s => !!s.side2)"), 'chaque bras noté à part')


def sub(page):
    return ' '.join(page.inner_text('#effortSub').split())


def freeze(page):
    page.evaluate("clearInterval(effortInterval); effortInterval = null")


def tick(page, field, at_ms):
    page.evaluate("""([f, at]) => { clearInterval(effortInterval); effortInterval = null;
        activeSession.effort[f] = Date.now() - at; updateEffortUI(); }""", [field, at_ms])
    settle(page)


def check1(page, si):
    """✓ du premier bras de la série si, touché directement (sans ▶)"""
    b = page.locator(f'[data-action="validate-set"][data-ei="0"][data-si="{si}"]')
    b.scroll_into_view_if_needed()
    b.click()
    settle(page)


def play2(page, si):
    b = page.locator(f'{P2}[data-si="{si}"]')
    b.scroll_into_view_if_needed()
    b.click()
    page.wait_for_selector('.rs--effort')
    freeze(page)
    settle(page)


def has_play2(page, si):
    return page.locator(f'{P2}[data-si="{si}"]').count() == 1


def side(page, si, ei=0):
    return page.evaluate(f"activeSession.exercises[{ei}].sets[{si}]")


def big_text(page):
    page.add_style_tag(content='html { font-size: 28px !important; }')
    page.evaluate("window.dispatchEvent(new Event('resize'))")
    settle(page)


def finish2(page, t, si, reps=8):
    """Guidage du second bras seul jusqu'au bout : préparation « Bras droit », reps, puis seulement ce bras validé."""
    e = page.evaluate("activeSession.effort")
    R.check(e.get('only2') and e.get('si') == si and e.get('reps2') == reps, f'{t} effort du second bras seul {e}')
    R.check(sub(page) == 'Bras droit · Mets-toi en place', f'{t} préparation du bras droit « {sub(page)} »')
    tick(page, 'side2Start', 500)
    R.check(sub(page) == f'Bras droit · Rep 1 sur {reps}', f'{t} bras droit guidé « {sub(page)} »')
    R.check(page.inner_text('#effortStop').strip() == 'Arrêter', f'{t} « Arrêter » au second bras')
    tick(page, 'side2Start', reps * 2000 + 100)
    s = side(page, si)
    R.check(s['done'] and s['side2'].get('done') is True and s['side2'].get('reps') == str(reps),
            f'{t} bras droit validé avec ses {reps} reps {s.get("side2")}')
    R.check(page.evaluate("!activeSession.effort") and page.locator('.rs--effort').count() == 0, f'{t} chrono refermé')


def t_cas_maxence(bench, eng, dev, theme):
    """Son cas exact : bras gauche validé d'un ✓, le ▶ attendu au bras droit, guidé jusqu'au bout, repos ensuite ; la
    série suivante garde son ▶. iPhone SE : aussi en texte agrandi."""
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, tempo_data()[0])
        start(page, tempo_data())
        check1(page, 0)
        s = side(page, 0)
        R.check(s['done'] and s['side2'].get('done') is False, f'{t} bras gauche validé, bras droit à faire')
        R.check(has_play2(page, 0), f'{t} ▶ proposé au bras droit après un ✓ direct au bras gauche')
        lbl = page.locator(f'{P2}[data-si="0"]').get_attribute('aria-label')
        R.check('bras droit' in lbl and 'tempo' in lbl and '8 répétitions' in lbl, f'{t} nom du ▶ « {lbl} »')
        R.check(page.evaluate("restActive") is False, f'{t} aucun repos entre les deux bras')
        shot(page, LOT, f'{t}-propose')
        if dev == 'iPhone SE':
            big_text(page)
            b = page.locator(f'{P2}[data-si="0"]').bounding_box()
            w = page.evaluate("innerWidth")
            inp = page.locator('[data-action="side-weight"][data-ei="0"][data-si="0"]').bounding_box()
            R.check(b and b['x'] >= 0 and b['x'] + b['width'] <= w and b['width'] >= 24 and b['height'] >= 24,
                    f'{t} texte agrandi : ▶ entier et touchable {b}')
            apart = inp and (b['x'] + b['width'] <= inp['x'] + 1 or b['y'] + b['height'] <= inp['y'] + 1)   # à côté ou au-dessus
            R.check(apart, f'{t} texte agrandi : ▶ ne chevauche pas la charge {b} {inp}')
            R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} texte agrandi : pas de défilement horizontal')
            shot(page, LOT, f'{t}-propose-ax')
        play2(page, 0)
        shot(page, LOT, f'{t}-prep-bras2')
        finish2(page, t, 0)
        R.check(page.evaluate("restActive") is True, f'{t} repos lancé après le bras droit')
        R.check(not has_play2(page, 0), f'{t} plus de ▶ sur le bras droit fait')
        R.check(page.locator('.ex-card[data-ei="0"] [data-action="start-effort"][data-si="1"]').count() == 1, f'{t} série 2 : ▶ proposé')
        shot(page, LOT, f'{t}-fait')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_cousins(bench, eng, dev, theme):
    """2e série validée d'un ✓ ; guidage des deux bras arrêté au second sans rep complète ; retour en arrière (bras droit
    rouvert) ; « Annuler » du premier bras ; double toucher sur ▶."""
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, tempo_data()[0])
        start(page, tempo_data(), reps='2')
        # Série 1 au guidage des deux bras, arrêté au bras droit sans rep complète : le bras gauche est validé, le
        # droit reste à faire et le ▶ le propose
        b = page.locator('.ex-card[data-ei="0"] .set-play[data-si="0"]').first
        b.click(); page.wait_for_selector('.rs--effort'); freeze(page); settle(page)
        tick(page, 'start', 4050)                          # bras gauche fini : changement de bras
        page.click('#effortStop'); freeze(page); settle(page)   # « Commencer » : bras droit tout de suite
        page.click('#effortStop'); settle(page)            # « Arrêter » sans rep complète
        s = side(page, 0)
        R.check(s['done'] and s['side2'].get('done') is False, f'{t} arrêt sans rep au bras droit : bras gauche seul validé {s.get("side2")}')
        R.check(has_play2(page, 0), f'{t} arrêt sans rep : ▶ proposé au bras droit')
        play2(page, 0)
        finish2(page, t, 0, reps=2)
        # Série 2 : bras gauche d'un ✓, ▶ au bras droit
        check1(page, 1)
        R.check(has_play2(page, 1), f'{t} 2e série : ▶ proposé au bras droit')
        # Double toucher sur ▶ : un seul chrono, toujours en préparation
        loc = page.locator(f'{P2}[data-si="1"]')
        loc.scroll_into_view_if_needed()
        loc.dblclick()
        settle(page)
        e1 = page.evaluate("activeSession.effort")
        R.check(e1 and e1.get('only2') and e1.get('si') == 1 and page.locator('.rs--effort').count() <= 1
                and side(page, 1)['side2'].get('done') is False,
                f'{t} double toucher sur ▶ : un seul chrono du bras droit, rien de validé {e1}')
        if not page.locator('.rs--effort').count():   # le second toucher a refermé la feuille : ▶ la rouvre, sans relancer
            loc.click(); page.wait_for_selector('.rs--effort'); settle(page)
        e2 = page.evaluate("activeSession.effort")
        R.check(e2 and e2.get('side2Start') == e1.get('side2Start'), f'{t} double toucher sur ▶ : le même chrono, pas relancé')
        freeze(page)
        R.check(sub(page) == 'Bras droit · Mets-toi en place', f'{t} double toucher sur ▶ : en préparation ({sub(page)})')
        page.click('[data-action="cancel-effort"]'); settle(page)
        R.check(has_play2(page, 1) and side(page, 1)['side2'].get('done') is False, f'{t} chrono annulé : bras droit à faire, ▶ toujours là')
        # Retour en arrière : bras droit de la série 1 rouvert d'un toucher, le ▶ revient
        r = page.locator('[data-action="side-reopen"][data-ei="0"][data-si="0"]')
        r.scroll_into_view_if_needed(); r.click(); settle(page)
        R.check(side(page, 0)['side2'].get('done') is False and has_play2(page, 0), f'{t} bras droit rouvert : ▶ proposé')
        # Série 3 : ✓ au bras gauche puis « Annuler » : la série est à refaire, ▶ sur sa ligne, aucun sur le bras droit
        check1(page, 2)
        R.check(has_play2(page, 2), f'{t} 3e série : ▶ au bras droit')
        sess_undo(page)
        R.check(not side(page, 2)['done'] and not has_play2(page, 2), f'{t} « Annuler » : série 3 à refaire, pas de ▶ au bras droit')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_drop_superset_echauffement(bench, eng, dev, theme):
    """Drop set (le ▶ du bras droit après le drop du bras gauche), superset (le bras droit guidé puis l'exercice
    enchaîné, sans repos), échauffement suivi d'une série de travail."""
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        # Drop set sur la série 1
        seed(page, theme, tempo_data()[0])
        start(page, tempo_data(), reps='2')
        page.evaluate("setTechOn(0, 0, 'drop')"); settle(page)
        check1(page, 0)
        R.check(not has_play2(page, 0), f'{t} drop : pas de ▶ au bras droit avant le drop du bras gauche')
        page.fill('[data-action="sub-reps"][data-ei="0"][data-si="0"][data-k="0"]:not([data-side])', '4')
        page.click('[data-action="sub-validate"][data-ei="0"][data-si="0"][data-k="0"]:not([data-side])'); settle(page)
        R.check(has_play2(page, 0), f'{t} drop du bras gauche fait : ▶ au bras droit')
        play2(page, 0)
        finish2(page, t, 0, reps=2)
        R.check(page.evaluate("restActive") is False, f'{t} drop : pas de repos, le drop du bras droit suit')
        R.check(not page.errors, f'{t} drop : aucune erreur JS {page.errors}')
        # Superset avec l'exercice suivant
        seed(page, theme, tempo_data(ss=True)[0])
        start(page, tempo_data(ss=True), reps='2')
        # « ▶ Gauche » passait sur « 1re fois » à 320 px (piège mise_en_page du 09/12)
        mep = mise_en_page(page, '.session-set:has(.set-play)')
        R.check(not mep, f'{t} superset : ▶ et son côté dans leur colonne {mep}')
        shot(page, LOT, f'{t}-superset-cote')
        check1(page, 0)
        R.check(has_play2(page, 0), f'{t} superset : ▶ au bras droit')
        play2(page, 0)
        finish2(page, t, 0, reps=2)
        R.check(page.evaluate("restActive") is False and 'enchaîne' in sess_undo_text(page),
                f'{t} superset : l\'exercice suivant enchaîne sans repos ({sess_undo_text(page)!r})')
        R.check(not page.errors, f'{t} superset : aucune erreur JS {page.errors}')
        # Échauffement puis série de travail
        seed(page, theme, tempo_data()[0])
        start(page, tempo_data(warm=True), reps='2')
        check1(page, 0)
        R.check(side(page, 0)['done'] and not has_play2(page, 0), f'{t} échauffement validé : pas de second bras')
        R.check(page.locator('.ex-card[data-ei="0"] .set-play[data-si="1"]').count() == 1, f'{t} série de travail : ▶ sur sa ligne')
        check1(page, 1)
        R.check(has_play2(page, 1), f'{t} après l\'échauffement, ✓ au bras gauche : ▶ au bras droit')
        play2(page, 1)
        finish2(page, t, 1, reps=2)
        R.check(not page.errors, f'{t} échauffement : aucune erreur JS {page.errors}')


def t_pieges(bench, eng, dev, theme):
    """Appli rechargée entre les deux bras (et pendant la préparation du bras droit) ; double toucher sur ✓."""
    t = f'{dev}-{theme}'
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, tempo_data()[0])
        start(page, tempo_data(), reps='2')
        # Double toucher sur le ✓ du bras gauche : la série 2 n'est pas validée par le second toucher
        loc = page.locator('[data-action="validate-set"][data-ei="0"][data-si="0"]')
        loc.scroll_into_view_if_needed()
        loc.dblclick(); settle(page)
        sets = page.evaluate("activeSession.exercises[0].sets")
        R.check(sets[0]['done'] and not sets[1]['done'] and sets[0]['side2'].get('done') is False,
                f'{t} double toucher sur ✓ : seul le bras gauche de la série 1 validé')
        R.check(has_play2(page, 0), f'{t} double toucher sur ✓ : ▶ au bras droit')
        # Appli rechargée entre les deux bras
        page.reload(); page.wait_for_selector('.view.session'); settle(page)
        R.check(has_play2(page, 0), f'{t} rechargée entre les deux bras : ▶ au bras droit')
        play2(page, 0)
        # Rechargée pendant la préparation du bras droit : reprise au bras droit, le gauche n'est pas refait
        page.reload(); page.wait_for_selector('.rs--effort'); freeze(page); settle(page)
        e = page.evaluate("activeSession.effort")
        R.check(e and e.get('only2') and sub(page) == 'Bras droit · Mets-toi en place', f'{t} rechargée en préparation : bras droit repris ({sub(page)})')
        finish2(page, t, 0, reps=2)
        R.check(page.evaluate("restActive") is True, f'{t} repos après le bras droit')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_cas_maxence, t_cousins, t_drop_superset_echauffement, t_pieges])
