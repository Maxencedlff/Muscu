"""Fiche d'un élève dans l'app du coach : « qu'a fait mon élève cette semaine ? » en un toucher (retour du coach Thibault,
09/12/2026 ; docs/COACH_FICHE_ELEVE.md). En haut de la fiche, sans autre toucher :
- À traiter : message non lu, fin de phase sans suite (seulement s'il y a quelque chose) ;
- Cette semaine (depuis lundi) : séances faites et habitude, volume, records, dernière séance, jours en pastilles ;
- la dernière séance en carte, puis chaque exercice en clair (charge × reps) avec la flèche contre la dernière fois ;
- un toucher sur un exercice ouvre la séance entière (double toucher : une seule page), rien au pointerdown.
Pièges : appli rechargée, réseau coupé, réseau lent, deux appareils (l'élève enregistre une séance pendant que le coach
regarde), horloge (dimanche 23 h 59 puis lundi 0 h 01, fuseau de New York), iPhone SE en texte agrandi, iPad.
Données extrêmes : élève sans séance, 500 séances, une séance de 60 exercices. Temps et touchers mesurés (PPL_MESURE=1).

App iOS et Supabase simulés (tests/fake_account.py) : aucune requête ne sort. Horloge figée au jeudi 10 décembre 2026,
18 h (Paris). Captures : $PPL_SCRATCH/shots/lotfiche_eleve/.
Lancer : PPL_URL=http://127.0.0.1:8773/ PPL_DEVICES="iPhone 13" python3 tests/test_fiche_eleve.py
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
import coach_week_lundi as LUNDI

LOT = 'fiche_eleve'
R = Results(LOT)
NOW = local_ms(2026, 12, 10, 18, tz=PARIS)   # jeudi


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, now=NOW):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=now), extra={'ppl_welcome_seen': '1'})
    settle(page)
    page.evaluate("""async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'thibault' }); }""")
    settle(page)


def ex(name, sets, measure=None):
    out = {'name': name, 'sets': [{'weight': str(w), 'reps': str(r), **({'warmup': True} if wu else {})} for w, r, wu in sets]}
    if measure:
        out['measure'] = measure
    return out


def push(dc, dips):
    return [ex('Développé couché', [(60, 10, True), (dc, 8, False), (dc, 7, False)]), ex('Dips', [('', dips, False), ('', dips - 2, False)]),
            ex('Gainage', [('', 60, False)], 'time')]


def legs(squat, presse):
    return [ex('Squat barre', [(squat, 5, False), (squat, 5, False)]), ex('Presse à cuisses', [(presse, 10, False)]), ex('Leg curl', [(40, 12, False)])]


def session(now, k, label, cat, exercises, prefix, i, records=None, h=18, tz=PARIS):
    return {'id': f'{prefix}{i:03d}', 'date': days_back_ms(now, k, h, tz=tz), 'duration': 3_300_000, 'programme': 'ppl', 'category': cat,
            'label': label, 'exercises': exercises, 'records': records or []}


def camille_sessions(now=NOW):
    """Cette semaine (jeudi 10) : lundi 7 Push et mercredi 9 Legs (un record) ; avant : 3 séances par semaine."""
    s = [{**session(now, 1, 'Legs', 'legs', legs(100, 200), 'c', 0, [{'ex': 'Presse à cuisses', 'kind': 'charge', 'before': 190, 'after': 200}]),
          'notes': 'Genou un peu sensible en bas du squat, j\'ai baissé la charge.'},
         session(now, 3, 'Push', 'push', push(80, 12), 'c', 1)]
    i = 2
    for w in range(1, 6):
        for d, kind in ((1, 'legs'), (3, 'push'), (5, 'legs')):
            k = 7 * w + d - 3 + 3   # même jour de la semaine que les séances de celle-ci, plus tôt
            s.append(session(now, k, 'Legs' if kind == 'legs' else 'Push', kind, legs(102.5, 190) if kind == 'legs' else push(77.5, 10), 'c', i))
            i += 1
    return s


def big_sessions(now=NOW, n=500):
    """500 séances (une par jour), la dernière avec 60 exercices."""
    out = [session(now, 0, 'Marathon', 'push', [ex(f'Exercice {j + 1:02d}', [(20 + j, 10, False)]) for j in range(60)], 'g', 0, h=8)]
    for i in range(1, n):
        out.append(session(now, i, 'Legs', 'legs', legs(100, 200), 'g', i))
    return out


def setup(page, now=NOW, big=False):
    people = {'camille': camille_sessions(now), 'vide': []}
    if big:
        people['gros'] = big_sessions(now)
    return page.evaluate("""([people]) => {
        const me = __sb.meId();
        __sb.makeCoach(me);
        const ids = {};
        for (const [name, s] of Object.entries(people)) {
          ids[name] = __sb.addPerson({ username: name, avatar: '🦊', social: false, sessions: s });
          __sb.link(me, ids[name], Date.now() - 120 * 86400000);
          __sb.co.links.find(l => l.student === ids[name]).seen = Date.now();
        }
        __sb.msg(ids.camille, false, 'Coach, je peux remplacer le leg curl ?');
        __sb.addPhase(ids.camille, { goal: 'mini_cut', name: 'Mini cut', start: '2026-11-16', weeks: 4 });
        return ids;
    }""", [people])


def layout(page, t, name):
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {name} : pas de défilement horizontal')
    small = page.evaluate("""() => [...document.querySelectorAll('#app button, .tabbar button')].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""")
    R.check(not small, f'{t} {name} : cibles de 44 pt {small}')
    cut = page.evaluate("""() => [...document.querySelectorAll('#app *')].filter(e => e.offsetParent && e.children.length === 0
        && e.textContent.trim() && !e.matches('input, textarea, select, option, svg, use, .icon *, .visually-hidden, .sr-text') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""")
    R.check(not cut, f'{t} {name} : aucun texte coupé {cut}')


def coach_ready(page):
    page.evaluate('coachRefresh()')
    settle(page)
    page.evaluate("navigate('coach-students')")
    page.wait_for_selector('.coach-students-view .coach-student-row')
    settle(page)


def open_fiche(page, name):
    """Un toucher sur la ligne de l'élève ; rend le temps (ms, mesuré dans la page) jusqu'à « Cette semaine » rempli."""
    page.evaluate("""() => { window.__t0 = 0; document.addEventListener('click', () => { if (!window.__t0) window.__t0 = performance.now(); }, { capture: true, once: true }); }""")
    page.locator('.coach-student-row', has_text=name).click()
    page.wait_for_function("() => document.querySelector('.coach-student-view .cw-tiles, .coach-student-view .cstu-hero')")
    ms = page.evaluate("performance.now() - window.__t0")
    settle(page)
    return ms


def norm(s):
    return (s or '').replace(' ', ' ').replace(' ', ' ')


def t_fiche(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        ids = setup(page)
        coach_ready(page)
        ms = open_fiche(page, 'camille')
        R.check(ms < 2000, f'{t} un toucher, fiche lisible en {ms:.0f} ms (< 2 s)')
        if os.environ.get('PPL_MESURE'):
            print(f'MESURE {t} fiche : 1 toucher, {ms:.0f} ms', flush=True)
        titles = page.evaluate("[...document.querySelectorAll('.coach-student-view .scr .group-title')].map(e => e.textContent.trim())")
        R.check(titles[:2] == ['À traiter', 'Cette semaine depuis lundi'], f'{t} À traiter puis Cette semaine en tête ({titles[:3]})')
        todo = norm(page.inner_text('.cw-todos'))
        R.check('1 message non lu' in todo and 'Fin de phase dans 3 jours : prévoir la suite' in todo, f'{t} à traiter : message et fin de phase ({todo!r})')
        R.check(page.locator('.cw-todo[data-todo="unread"][data-action="chat-open"]').count() == 1, f'{t} à traiter : le message s\'ouvre')
        R.check(page.locator('.cw-todo').first.get_attribute('data-todo') == 'pain' and 'Genou un peu sensible' in todo, f'{t} à traiter : la douleur notée en premier, avec ses mots')
        tiles = norm(page.inner_text('.cw-tiles'))
        R.check(tiles.startswith('2') and "3 d'habitude" in tiles and 'Hier' in tiles and 'Records' not in tiles and 'Record' in tiles, f'{t} cases de la semaine ({tiles!r})')
        R.check('kg' in tiles, f'{t} volume de la semaine en kg ({tiles!r})')
        R.check(page.evaluate("[...document.querySelectorAll('.cw-days .week__dot--done')].length") == 2, f'{t} lundi et mercredi cochés')
        aria = norm(page.get_attribute('.cw-week', 'aria-label'))
        R.check(aria.startswith('Cette semaine : 2 séances (lundi, mercredi)') and '1 record' in aria and 'dernière séance hier' in aria, f'{t} VoiceOver : une phrase ({aria!r})')
        # Dernière séance en clair : charge × reps et flèche contre la dernière fois
        rows = [norm(x) for x in page.locator('.cw-exs .cw-ex').all_inner_texts()]
        R.check(len(rows) == 3, f'{t} 3 exercices de la dernière séance ({rows})')
        R.check(rows and 'Squat barre' in rows[0] and '100 kg × 5' in rows[0] and '↓ −2,5 kg' in rows[0], f'{t} squat en baisse ({rows[:1]})')
        R.check(len(rows) > 1 and '200 kg × 10' in rows[1] and '↑ +10 kg' in rows[1], f'{t} presse en hausse ({rows[1:2]})')
        R.check(len(rows) > 2 and '40 kg × 12' in rows[2] and '↑' not in rows[2] and '↓' not in rows[2], f'{t} leg curl identique : pas de flèche ({rows[2:3]})')
        notes = norm(page.inner_text('.cw-notes'))
        R.check('Genou un peu sensible' in notes and 'Legs' in notes, f'{t} notes de l\'élève lues sans ouvrir la séance ({notes!r})')
        R.check("de moins que la semaine d'avant à jeudi" in tiles or "autant que la semaine d'avant à jeudi" in tiles or "de plus que la semaine d'avant à jeudi" in tiles, f'{t} comparaison avec la semaine d\'avant ({tiles!r})')
        recs = norm(page.inner_text('.cw-records'))
        R.check('Presse à cuisses' in recs and 'avant 190 kg' in recs, f'{t} record de la semaine avec l\'ancienne valeur ({recs!r})')
        layout(page, t, 'Fiche')
        shot(page, LOT, f'1-fiche-{t}')
        page.evaluate("document.querySelector('.cstu-hero').scrollIntoView({ block: 'start' })")
        shot(page, LOT, f'2-fiche-exercices-{t}')
        # Rien au pointerdown ; double toucher : une seule page de séance
        page.evaluate("document.querySelector('.cw-ex').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
        settle(page)
        R.check(page.locator('.coach-student-view').count() == 1 and page.locator('.coach-session-view').count() == 0, f'{t} pointerdown seul : rien ne s\'ouvre')
        depth = page.evaluate('history.length')
        # Exercice avec charge : sa courbe en un toucher (panel du 09/12), le bon exercice choisi
        page.locator('.cw-ex').first.dblclick()
        page.wait_for_selector('.coach-exp-view .scr-title')
        settle(page)
        R.check('Squat barre' in page.inner_text('.coach-exp-view .scr-title'), f'{t} l\'exercice ouvre sa courbe ({page.inner_text(".coach-exp-view .scr-title")!r})')
        R.check(page.evaluate('history.length') - depth <= 1, f'{t} double toucher : une seule page ({page.evaluate("history.length") - depth})')
        page.evaluate('goBack()')
        page.wait_for_selector('.coach-student-view .cw-week')
        settle(page)
        R.check(page.locator('.coach-student-view').count() == 1, f'{t} retour à la fiche')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_extremes(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        setup(page, big=True)
        coach_ready(page)
        # Élève sans séance : pas de semaine vide, la carte le dit
        open_fiche(page, 'vide')
        R.check(page.locator('.cw-week').count() == 0 and 'Pas encore de séance' in page.inner_text('.cstu-hero'), f'{t} sans séance : « Pas encore de séance », pas de cases à zéro')
        R.check(page.locator('.cw-exs, .cw-records').count() == 0, f'{t} sans séance : ni exercices ni records')
        layout(page, t, 'Fiche sans séance')
        shot(page, LOT, f'3-sans-seance-{t}')
        page.evaluate('goBack()')
        page.wait_for_selector('.coach-students-view')
        settle(page)
        # 500 séances, la dernière de 60 exercices : 8 lignes puis « Et 52 autres exercices »
        ms = open_fiche(page, 'gros')
        R.check(ms < 2000, f'{t} 500 séances : fiche en {ms:.0f} ms')
        if os.environ.get('PPL_MESURE'):
            print(f'MESURE {t} 500 séances / 60 exercices : {ms:.0f} ms', flush=True)
        R.check(page.locator('.cw-exs .cw-ex').count() == 8, f'{t} 60 exercices : 8 montrés')
        R.check('Et 52 autres exercices' in page.inner_text('.cw-exs'), f'{t} 60 exercices : les autres comptés')
        tiles = norm(page.inner_text('.cw-tiles'))
        R.check(tiles.startswith('4') and "7 d'habitude" in tiles and "Aujourd'hui" in tiles, f'{t} 500 séances : 4 depuis lundi, aujourd\'hui ({tiles!r})')
        layout(page, t, 'Fiche 500 séances')
        shot(page, LOT, f'4-cinq-cents-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_liste_lundi(bench, eng, dev, theme):
    """Mes élèves compte depuis lundi, comme le site (décision du 10/12, SB-475) : même jeu de données et mêmes comptes
    que tests/test_coach_web_fiche.py (tests/coach_week_lundi.py), lundi 0 h 30 puis dimanche 23 h 30 heure de Paris."""
    t = tag(dev, theme)
    for label, at in LUNDI.MOMENTS:
        with bench.frozen_page(at, eng, dev, theme) as page:
            open_app(page, theme, now=at)
            page.evaluate("""([people]) => {
                const me = __sb.meId();
                __sb.makeCoach(me);
                for (const [name, s] of Object.entries(people)) {
                  const id = __sb.addPerson({ username: name, avatar: '🦊', social: false, sessions: s });
                  __sb.link(me, id, Date.now() - 120 * 86400000);
                  __sb.co.links.find(l => l.student === id).seen = Date.now();
                }
            }""", [LUNDI.sessions(at)])
            coach_ready(page)
            page.wait_for_selector('.coach-students-view .team-week')
            title = norm(page.inner_text('.coach-students-view .group-title >> nth=0'))
            R.check(title == 'Depuis lundi', f'{t} {label} : résumé « Depuis lundi » ({title!r})')
            for name in LUNDI.NAMES:
                want = LUNDI.EXPECTED[at][name]
                row = page.evaluate("""(name) => { const r = document.querySelector(`.coach-student-row[data-name="${name}"]`);
                    return { days: [...r.querySelectorAll('.cstu__day')].map(e => e.classList.contains('cstu__day--on') ? 1 : 0),
                      signal: r.querySelector('.progress-sig').textContent.trim(), warn: r.classList.contains('cstu--warn'),
                      spoken: r.querySelector('.cstu__days + .visually-hidden').textContent }; }""", name)
                R.check(row['days'] == want['days'], f"{t} {label} {name} : 7 jours depuis lundi {row['days']} (attendu {want['days']})")
                R.check(norm(row['signal']) == want['signal'], f"{t} {label} {name} : signal {row['signal']!r}")
                R.check(row['warn'] == want['warn'], f"{t} {label} {name} : à relancer {row['warn']}")
                n = want['done']
                said = f"{n} séance{'s' if n > 1 else ''} depuis lundi" if n else 'aucune séance depuis lundi'
                R.check(said in row['spoken'], f"{t} {label} {name} : VoiceOver {row['spoken']!r}")
            layout(page, t, f'Mes élèves {label}')
            shot(page, LOT, f'7-liste-{label.replace(" ", "_")}-{t}')
            R.check(not page.errors, f'{t} {label} : aucune erreur JS {page.errors}')


# ── Pièges, une fois chacun (iPhone 13 ; SE et iPad en clair et en sombre) ──

def o_recharge_reseau(bench):
    t = 'iPhone_13'
    with bench.frozen_page(NOW, 'webkit', 'iPhone 13', 'dark') as page:
        open_app(page, 'dark')
        ids = setup(page)
        coach_ready(page)
        open_fiche(page, 'camille')
        before = page.inner_text('.cw-week')
        # Appli rechargée (mémoire de l'app vidée, serveur simulé gardé : un vrai rechargement recréerait le faux serveur)
        page.evaluate("goBack()")
        settle(page)
        page.evaluate("coach.sessions = {}; progressReset(account.user.id); render()")
        page.evaluate(f"navigate(makeRoute('coach-student', '{ids['camille']}'))")
        page.wait_for_selector('.coach-student-view .cw-week', timeout=8000)
        settle(page)
        R.check(page.inner_text('.cw-week') == before, f'{t} rechargée : la même semaine')
        # Réseau coupé avant la première lecture d'un élève : message clair, rien d'inventé
        page.evaluate("__sb.fail.coach = 'offline'; delete coach.sessions[%s]" % json.dumps(ids['camille']))
        page.evaluate("goBack()")
        settle(page)
        page.evaluate(f"navigate(makeRoute('coach-student', '{ids['camille']}'))")
        page.wait_for_selector('.coach-student-view')
        settle(page)
        txt = norm(page.inner_text('.coach-student-view'))
        R.check("Pas d'Internet. Sa semaine s'affichera quand le réseau reviendra." in txt and page.locator('.cw-tiles').count() == 0, f'{t} hors ligne : message, pas de cases à zéro')
        shot(page, LOT, f'5-hors-ligne-{t}')
        # Réseau lent (3 s) : « Chargement… », puis la semaine
        page.evaluate("""() => { __sb.fail.coach = null; delete coach.sessions[%s];
            const o = coachRpc; window.__slow = true; coachRpc = async (...a) => { if (window.__slow && a[0] === 'coach_student_sessions') await new Promise(r => setTimeout(r, 3000)); return o(...a); }; }""" % json.dumps(ids['camille']))
        page.evaluate("goBack()")
        settle(page)
        page.evaluate(f"navigate(makeRoute('coach-student', '{ids['camille']}'))")
        page.wait_for_selector('.coach-student-view')
        R.check('Chargement' in page.inner_text('.coach-student-view'), f'{t} réseau lent : « Chargement… »')
        page.wait_for_selector('.cw-tiles', timeout=8000)
        settle(page)
        R.check(page.inner_text('.cw-week') == before, f'{t} réseau lent : la même semaine à l\'arrivée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def o_deux_appareils(bench):
    """L'élève enregistre une séance sur son téléphone pendant que le coach a la fiche ouverte : à la relecture de la fiche
    (retour sur la fiche), la séance compte, les cases et les exercices suivent."""
    t = 'iPhone_13'
    with bench.frozen_page(NOW, 'webkit', 'iPhone 13', 'light') as page:
        open_app(page, 'light')
        ids = setup(page)
        coach_ready(page)
        open_fiche(page, 'camille')
        R.check(norm(page.inner_text('.cw-tiles')).startswith('2'), f'{t} avant : 2 séances')
        new = session(NOW, 0, 'Pull', 'pull', [ex('Tractions', [('', 9, False)])], 'n', 0, h=17)
        ok = page.evaluate("""([id, s]) => { if (!__sb.so.posts[id]) return false; __sb.so.posts[id].unshift({ id: s.id, data: s, deleted_at: null }); return true; }""", [ids['camille'], new])
        R.check(ok, f'{t} séance ajoutée par l\'élève')
        page.evaluate("goBack()")
        settle(page)
        page.evaluate("coachRefresh()")
        settle(page)
        page.locator('.coach-student-row', has_text='camille').click()
        page.wait_for_function("() => (document.querySelector('.cw-tiles')?.innerText || '').trim().startsWith('3')", timeout=8000)
        settle(page)
        R.check('Tractions' in page.inner_text('.cw-exs') and "Aujourd'hui" in page.inner_text('.cw-tiles'), f'{t} après : 3 séances, la nouvelle en clair')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def o_horloge(bench):
    """Dimanche 13 décembre 23 h 59 : la semaine compte la séance de dimanche 20 h ; lundi 14 à 0 h 01 : semaine neuve à 0,
    la séance de dimanche n'y est plus. Fuseau de New York : la semaine suit l'heure de l'appareil."""
    sun = local_ms(2026, 12, 13, 23, 59, tz=PARIS)
    for label, at, want in (('dimanche 23 h 59', sun, '3'), ('lundi 0 h 01', sun + 2 * 60_000, '0')):
        with bench.frozen_page(at, 'webkit', 'iPhone 13', 'light') as page:
            open_app(page, 'light', now=at)
            ids = setup(page, now=NOW)
            page.evaluate("""([id, s]) => { __sb.so.posts[id].unshift({ id: s.id, data: s, deleted_at: null }); }""",
                          [ids['camille'], session(sun, 0, 'Pull', 'pull', [ex('Tractions', [('', 9, False)])], 'd', 0, h=20)])
            coach_ready(page)
            open_fiche(page, 'camille')
            tiles = norm(page.inner_text('.cw-tiles'))
            R.check(tiles.startswith(want), f'horloge {label} : {want} séance(s) depuis lundi ({tiles!r})')
            done = page.evaluate("[...document.querySelectorAll('.cw-days .week__dot--done')].length")
            R.check(done == (0 if want == '0' else 3), f'horloge {label} : jours cochés ({done})')
            R.check(not page.errors, f'horloge {label} : aucune erreur JS {page.errors}')
    ny = 'America/New_York'
    at = local_ms(2026, 12, 10, 18, tz=ny)
    with bench.page('webkit', 'iPhone 13', 'light', clock=at, timezone_id=ny) as page:
        open_app(page, 'light', now=at)
        ids = setup(page, now=at)
        coach_ready(page)
        open_fiche(page, 'camille')
        R.check(norm(page.inner_text('.cw-tiles')).startswith('2'), f'fuseau New York : 2 séances depuis lundi')
        R.check(not page.errors, f'fuseau : aucune erreur JS {page.errors}')


def o_se_ipad(bench):
    """iPhone SE en texte agrandi (23 px), iPad 13 paysage et iPad mini, en clair et en sombre."""
    for dev, big in (('iPhone SE', True), ('iPad 13 paysage', False), ('iPad mini', False)):
        for theme in THEMES:
            t = tag(dev, theme) + ('-texte-xl' if big else '')
            with bench.frozen_page(NOW, 'webkit', dev, theme) as page:
                open_app(page, theme)
                setup(page)
                if big:
                    page.add_style_tag(content='html { font-size: 23px !important; }')
                    page.evaluate('checkTypeSize()')
                coach_ready(page)
                open_fiche(page, 'camille')
                if big:
                    R.check(page.evaluate("document.documentElement.classList.contains('type-xl')"), f'{t} texte agrandi')
                rows = [norm(x) for x in page.locator('.cw-exs .cw-ex').all_inner_texts()]
                R.check(len(rows) == 3 and '100 kg × 5' in rows[0], f'{t} exercices en clair ({rows[:1]})')
                layout(page, t, 'Fiche')
                shot(page, LOT, f'6-{t}')
                R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_fiche, t_extremes, t_liste_lundi], once=[o_recharge_reseau, o_deux_appareils, o_horloge, o_se_ipad])
