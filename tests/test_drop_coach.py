"""Technique « sur la dernière série » d'un programme envoyé par le COACH (question de Maxence du 30/11, suite du correctif
techFollowLast, js/data/intensif.js) : l'élève ajoute une série en séance, la technique suit la nouvelle dernière série
comme pour son propre programme ; une technique posée par le coach sur une série précise ne bouge pas.

- Élève : programme reçu du coach (faux serveur, tests/fake_account.py) et ajouté par Social › Mon coach. Développé couché
  3 séries à 60 kg en drop set sur la dernière : « + Série », ordre 1, 2, 3, 4 puis le drop de la 4. Superset Rowing barre
  (drop) + Développé militaire (rest-pause) : « + Tour », les techniques au dernier tour. Curl barre, drop set sur « Série 2 » :
  « + Série » ne la déplace pas. Curl concentration (unilatéral) : le drop glisse des deux côtés. Extension quadriceps deux
  fois (blocs) : seul le bloc qui porte le drop le fait suivre.
- Le programme du coach n'a pas changé (séries, technique, charge, empreinte « modifié par l'élève ») ; l'historique porte
  le drop sur la 4e et la charge prescrite des 3 séries du coach (la 4e : série ajoutée, sans prescription).
- Coach (app) : la séance reçue dit « Drop set série 4 » et « Prescrit 60 kg × 8–10 · fait comme prévu ».

App iOS et Supabase simulés : aucune requête ne sort. Captures : $PPL_SCRATCH/shots/lotdrop_coach/.
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_drop_coach.py (ou run_all.py drop_coach).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from test_superset import order_dom, walk

LOT = 'drop_coach'
R = Results(LOT)
NOW = local_ms(2026, 11, 30, 18, 0, tz=PARIS)
EXT = 'Extension quadriceps'

# Programme envoyé par le coach, tel que son app ou coach.mdlf.app l'envoie (programmeToSent, deskPgSetTech)
COACH_PROG = {
    'name': 'Force coach', 'sessions': [{'key': 'sA', 'label': 'Haut', 'color': '#34C759', 'exercises': [
        {'name': 'Développé couché', 'sets': 3, 'repMin': 8, 'repMax': 10, 'load': 60, 'intens': 'drop-last'},
        {'name': 'Rowing barre', 'sets': 3, 'repMin': 8, 'repMax': 12, 'intens': 'drop-last', 'ss': 'a'},
        {'name': 'Développé militaire', 'sets': 3, 'repMin': 8, 'repMax': 12, 'intens': 'rp-last', 'ss': 'a'},
        {'name': 'Curl barre', 'sets': 3, 'repMin': 8, 'repMax': 12, 'intens': 'drop-last', 'intensOn': {'plan': 'drop-last', 'sets': [2]}},
        {'name': 'Curl concentration', 'sets': 3, 'repMin': 8, 'repMax': 12, 'intens': 'drop-last'},
        {'name': EXT, 'sets': 3, 'repMin': 10, 'repMax': 15},
        {'name': EXT, 'sets': 3, 'repMin': 10, 'repMax': 15, 'intens': 'drop-last'},
    ]}],
}


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", username)
    settle(page)


def coach_fields(page, pid):
    """Ce que le coach décide pour chaque exercice (COACH_FIELDS d'importCoachProgramme, plus nom et séries), en JSON."""
    return page.evaluate("""pid => JSON.stringify(data.programmes[pid].exercises.sA.map(e => Object.fromEntries(
        ['name', 'sets', 'rest', 'measure', 'tempo', 'repMax', 'repMin', 'repFixed', 'load', 'loads', 'intens', 'intensOn', 'ss', 'grip', 'consigne', 'role']
          .filter(k => e[k] !== undefined).map(k => [k, e[k]]))))""", pid)


def techs(page, ei):
    return page.evaluate(f"activeSession.exercises[{ei}].sets.map(s => s.tech || '')")


def add_set(page, ei):
    btn = page.locator(f'.ex-card[data-ei="{ei}"] [data-action="add-set"]')
    btn.scroll_into_view_if_needed()
    btn.click()
    settle(page)


def t_drop_coach(bench, eng, dev, theme):
    t = tag(dev, theme)
    # ── 1. L'élève reçoit le programme du coach et s'entraîne ──
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'lea')
        max_id = page.evaluate("""p => { const max = __sb.addPerson({ username: 'max', avatar: '🦁', social: false }); __sb.makeCoach(max);
            __sb.link(max, __sb.meId(), Date.now() - 20 * 86400000);
            __sb.co.progs.push({ coach: max, student: __sb.meId(), id: 'u_force', data: p, sent_at: new Date().toISOString(), seen: false }); return max; }""", COACH_PROG)
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("routeTo('friends'); navigate('coach-mine')")
        page.wait_for_selector('.coach-prog [data-action="coach-add-prog"]')
        page.click('.coach-prog [data-action="coach-add-prog"]')
        settle(page)
        tap_dialog(page, 'Passer à ce programme')
        settle(page)
        pid = page.evaluate('data.activeProgramme')
        prog_before = coach_fields(page, pid)
        R.check(pid.startswith('u_c') and json.loads(prog_before)[0].get('intens') == 'drop-last', f'{t} programme du coach importé ({pid})')
        page.evaluate("startSession('sA')")
        page.wait_for_selector('.view.session')
        settle(page)

        # Hors superset : drop sur la 3e de 3, charge du coach sur les 3
        c0 = '.ex-card[data-ei="0"]'
        R.check(order_dom(page, c0) == 'S1 S2 S3 S3/Drop 1', f'{t} couché : drop du coach sur la 3e ({order_dom(page, c0)})')
        R.check(page.evaluate("activeSession.exercises[0].sets.map(s => s.pk || '')") == ['60', '60', '60'], f'{t} couché : 60 kg du coach sur les 3 séries')
        add_set(page, 0)
        R.check(order_dom(page, c0) == 'S1 S2 S3 S4 S4/Drop 1', f'{t} couché + Série : le drop suit la 4e ({order_dom(page, c0)})')
        page.locator(f'{c0} .session-set').last.scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-1-couche-4e-serie')
        seen = walk(page, [0])
        R.check([s.rstrip('>|') for s in seen] == ['0:0', '0:1', '0:2', '0:3', '0:3.0'], f'{t} couché : séries 1 à 4 puis le drop {seen}')

        # Superset du coach : + Tour, techniques au dernier tour
        ss = '.ss-card'
        R.check(order_dom(page, ss) == 'A1 A2 | A1 A2 | A1 A1/Drop 1 A2 A2/Mini-série 1', f'{t} superset du coach : techniques au 3e tour ({order_dom(page, ss)})')
        page.locator(f'{ss} [data-action="add-round"]').scroll_into_view_if_needed()
        page.click(f'{ss} [data-action="add-round"]')
        settle(page)
        R.check(order_dom(page, ss) == 'A1 A2 | A1 A2 | A1 A2 | A1 A1/Drop 1 A2 A2/Mini-série 1', f'{t} superset + Tour : techniques au 4e tour ({order_dom(page, ss)})')
        page.locator(f'{ss} .ss-round').last.scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-2-superset-tour')
        seen = walk(page, [1, 2])
        R.check([s.rstrip('>|') for s in seen] == ['1:0', '2:0', '1:1', '2:1', '1:2', '2:2', '1:3', '1:3.0', '2:3', '2:3.0'],
                f'{t} superset : 3 tours, puis A1, son drop, A2, sa mini-série {seen}')

        # « Série 2 » choisie par le coach : elle ne bouge pas
        c3 = '.ex-card[data-ei="3"]'
        R.check(order_dom(page, c3) == 'S1 S2 S2/Drop 1 S3', f'{t} curl : drop du coach sur la 2e ({order_dom(page, c3)})')
        add_set(page, 3)
        R.check(order_dom(page, c3) == 'S1 S2 S2/Drop 1 S3 S4', f'{t} curl + Série : le drop reste sur la 2e ({order_dom(page, c3)})')
        page.locator(f'{c3} .session-set').last.scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-3-curl-serie-2')
        seen = walk(page, [3])
        R.check([s.rstrip('>|') for s in seen] == ['3:0', '3:1', '3:1.0', '3:2', '3:3'], f'{t} curl : 1, 2, son drop, 3, 4 {seen}')

        # Unilatéral : le drop glisse des deux côtés
        uni = page.evaluate("(() => { const ex = activeSession.exercises[4]; return ex.sets.map(s => [s.tech || '', !!s.side2, (s.side2?.sub || []).length]); })()")
        R.check(uni == [['', True, 0], ['', True, 0], ['drop', True, 1]], f'{t} unilatéral : drop des deux côtés sur la 3e {uni}')
        add_set(page, 4)
        uni = page.evaluate("(() => { const ex = activeSession.exercises[4]; return ex.sets.map(s => [s.tech || '', !!s.side2, (s.side2?.sub || []).length, (s.sub || []).length]); })()")
        R.check(uni == [['', True, 0, 0], ['', True, 0, 0], ['', True, 0, 0], ['drop', True, 1, 1]], f'{t} unilatéral + Série : drop des deux côtés sur la 4e {uni}')

        # Blocs en double : le bloc sans technique n'en prend pas, celui du drop le fait suivre
        add_set(page, 5)
        add_set(page, 6)
        R.check(techs(page, 5) == ['', '', '', ''] and techs(page, 6) == ['', '', '', 'drop'], f'{t} blocs : 1er sans technique, drop du 2e sur sa 4e {techs(page, 5)} {techs(page, 6)}')
        o6 = order_dom(page, '.ex-card[data-ei="6"]')
        R.check(o6 == 'S1 S2 S3 S4 S4/Drop 1', f'{t} 2e bloc : ordre {o6}')
        R.check(not page.errors, f'{t} séance : erreurs JS {page.errors}')

        # Le programme du coach est intact (rien n'est écrit dans le programme par « + Série »)
        R.check(coach_fields(page, pid) == prog_before, f'{t} programme du coach inchangé')
        st = page.evaluate(f"coachProgrammeStatus(data, coach.inbox.programmes.find(p => p.id === 'u_force'), {json.dumps(max_id)})")
        R.check(st.get('modified') is False, f'{t} programme non marqué « modifié par l\'élève » {st}')

        # Fin de séance : drop sur la 4e, prescription des 3 séries du coach
        page.evaluate("activeSession.exercises.forEach(ex => ex.sets.forEach(s => { s.done = true; s.reps = s.reps || '10'; s.weight = s.weight || '20';"
                      " (s.sub || []).forEach(x => { x.done = true; x.reps = x.reps || '6'; }); if (s.side2) { s.side2.done = true; s.side2.reps = s.side2.reps || '10'; (s.side2.sub || []).forEach(x => { x.done = true; x.reps = x.reps || '6'; }); } }))")
        page.click('[data-action="finish-session"]')
        settle(page)
        tap_dialog(page, 'Enregistrer la séance')
        page.wait_for_selector('.view.summary')
        entry = page.evaluate('data.history[0]')
        bc = entry['exercises'][0]
        R.check([s.get('tech', '') for s in bc['sets']] == ['', '', '', 'drop'], f'{t} historique : drop sur la 4e {[s.get("tech", "") for s in bc["sets"]]}')
        R.check(bc.get('presc') == {'kg': [60, 60, 60, None], 'lo': 8, 'hi': 10}, f'{t} historique : prescrit 60 sur les 3 du coach, 4e ajoutée {bc.get("presc")}')
        # Ce que le coach a décidé ne bouge pas (la séance n'écrit que les champs propres à l'élève : dernière charge, records)
        R.check(coach_fields(page, pid) == prog_before, f'{t} après la séance : prescription du coach inchangée')
        st = page.evaluate(f"coachProgrammeStatus(data, coach.inbox.programmes.find(p => p.id === 'u_force'), {json.dumps(max_id)})")
        R.check(st.get('modified') is False, f'{t} après la séance : programme non marqué « modifié » {st}')
        R.check(not page.errors, f'{t} élève : erreurs JS {page.errors}')

    # ── 2. Le coach voit la séance ───────────────────────────
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'max')
        lea = page.evaluate("""s => { const me = __sb.meId(); __sb.makeCoach(me);
            const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', social: false, sessions: s }); __sb.link(me, lea, Date.now() - 20 * 86400000); return lea; }""", [entry])
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate(f"routeTo('friends'); navigate(makeRoute('coach-student', '{lea}'))")
        page.wait_for_selector('.coach-sess')
        page.click(f'.coach-sess[data-id="{entry["id"]}"]')
        page.wait_for_selector('.coach-session-view')
        settle(page)
        clean = lambda x: x.replace(' ', ' ').replace(' ', ' ')
        first = page.locator('.coach-session-view .review-ex').filter(has_text='Développé couché').first
        lines = [clean(x) for x in first.locator('.hex__sets--note').all_inner_texts()]
        R.check(any(x.startswith('Drop set série 4 : ') for x in lines) and not any('série 3' in x for x in lines), f'{t} coach : « Drop set série 4 » {lines}')
        R.check(any(x.startswith('Prescrit 60 kg × 8–10 · fait comme prévu') for x in lines), f'{t} coach : prescrit et fait cohérents {lines}')
        curl = [clean(x) for x in page.locator('.coach-session-view .review-ex').filter(has_text='Curl barre').first.locator('.hex__sets--note').all_inner_texts()]
        R.check(any(x.startswith('Drop set série 2 : ') for x in curl), f'{t} coach : curl, drop toujours sur la 2e {curl}')
        first.scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-4-coach-retour')
        R.check(not page.errors, f'{t} coach : erreurs JS {page.errors}')


run_main(R, [t_drop_coach])
