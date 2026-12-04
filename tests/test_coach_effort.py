"""Effort visé prescrit par le coach (vague B du 04/12/2026, n° 7 de l'audit « coach pressé », js/data/coach-presc.js) :
RPE ou RIR et % du 1RM, champs facultatifs d'un exercice.

App (lot app, par appareil et thème, horloge figée) : le coach règle RPE 8,5 et 75 % du 1RM sur l'écran « Charge et reps »
(valeur hors bornes refusée sous le champ), l'écran Envoyer le dit, l'envoi les porte ; l'élève reçoit et voit
« RPE 8,5 · 75 % 1RM ≈ 87,5 kg » sous le nom en séance (charge tirée de son 1RM estimé, jamais écrite dans les cases).
Site du coach (once : Chromium et WebKit, sombre et clair) : Réglages de l'exercice › Effort visé (Aucun, RPE, RIR) et
% 1RM, étiquette sur la ligne, envoi.

Faux Supabase (tests/fake_account.py, tests/coach_web_fixtures.py) : aucune requête ne sort.
Captures : $PPL_SCRATCH/shots/coach_effort/ (et ~/.local/share/mdlf/coach-b/shots/ avec PPL_SHOTS_COPY).
Lancer : flock -w 3600 /tmp/ppl-e2e.lock env PPL_DEV="iPhone 13" python3 tests/test_coach_effort.py
"""
import json
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'coach_effort'
R = Results(LOT)
NOW = local_ms(2026, 12, 4, 18, 0, tz=PARIS)
COPY = os.environ.get('PPL_SHOTS_COPY')


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def snap(page, name):
    src = shot(page, LOT, name)
    if COPY:
        os.makedirs(COPY, exist_ok=True)
        shutil.copy(src, os.path.join(COPY, f'rpe-app-{os.path.basename(src)}'))


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", username)
    settle(page)


def txt(page, sel):
    return page.inner_text(sel).replace(' ', ' ').replace(' ', ' ')


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def t_effort(bench, eng, dev, theme):
    t = tag(dev, theme)
    # ── 1. Le coach prescrit RPE 8,5 et 75 % du 1RM ──────────
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'max')
        lea = page.evaluate("""() => {
            const me = __sb.meId(); __sb.makeCoach(me);
            const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', social: false });
            __sb.link(me, lea, Date.now() - 20 * 86400000);
            data.userProgrammes.u_force = { name: 'Force', archived: false, sessions: { sA: { label: 'Jambes', icon: '', desc: '', color: '#34C759' } } };
            data.programmes.u_force = { timers: {}, cooldowns: {}, exercises: { sA: [
              { id: 'e1', name: 'Squat barre', sets: 3, repMin: 5, repMax: 8 },
              { id: 'e2', name: 'Presse à cuisses', sets: 3, repMax: 12, rpe: 7 }] } };
            data.myProgrammes.push('u_force'); save(); return lea; }""")
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate(f"routeTo('friends'); navigate(makeRoute('coach-send', '{lea}', 'u_force'))")
        page.wait_for_selector('.coach-send-view')
        R.check('RPE 7' in txt(page, '.coach-send-view'), f'{t} envoi : l\'effort du programme se lit (« RPE 7 »)')
        page.click('.coach-presc-btn[data-ex="e1"]')
        page.wait_for_selector('.coach-presc-view')
        R.check(page.locator('[data-action="coach-presc-effort"][data-effort="none"]').get_attribute('aria-pressed') == 'true'
                and page.locator('#cpEffort').count() == 0, f'{t} effort : « Aucun » par défaut, pas de champ')
        page.click('[data-action="coach-presc-effort"][data-effort="rpe"]')
        settle(page)
        R.check(page.locator('#cpEffort').count() == 1 and page.get_attribute('#cpEffort', 'inputmode') == 'decimal', f'{t} RPE : champ décimal')
        page.fill('#cpEffort', '11')
        page.click('[data-action="coach-presc-ok"]')
        settle(page)
        R.check(page.locator('.coach-presc-view').count() == 1 and page.get_attribute('#cpEffort', 'aria-invalid') == 'true', f'{t} RPE 11 refusé')
        page.fill('#cpEffort', '8,5')
        page.fill('#cpPct', '120')
        page.click('[data-action="coach-presc-ok"]')
        settle(page)
        R.check(page.get_attribute('#cpPct', 'aria-invalid') == 'true', f'{t} 120 % refusé')
        page.fill('#cpPct', '75')
        R.check(not small_targets(page, '.coach-presc-view button'), f'{t} boutons de 44 pt {small_targets(page, ".coach-presc-view button")}')
        R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} sans débordement')
        page.locator('#cpPct').scroll_into_view_if_needed()
        snap(page, f'1-effort-prescrire-{t}')
        page.click('[data-action="coach-presc-ok"]')
        page.wait_for_selector('.coach-send-view')
        line = txt(page, '.coach-send-ex:has([data-ex="e1"]) .cell__sub')
        R.check('RPE 8,5' in line and '75 % 1RM' in line, f'{t} envoi : « RPE 8,5 · 75 % 1RM » ({line!r})')
        R.check(txt(page, '.coach-presc-btn[data-ex="e1"]') == 'Modifier la prescription', f'{t} bouton : « Modifier la prescription »')
        R.check('effort 8,5 sur 10' in page.get_attribute('.coach-presc-btn[data-ex="e1"]', 'aria-label'), f'{t} VoiceOver : effort lu')
        # Presse : « Aucun » pour Léa retire le RPE 7 du programme
        page.click('.coach-presc-btn[data-ex="e2"]')
        page.wait_for_selector('.coach-presc-view')
        R.check(page.input_value('#cpEffort') == '7', f'{t} presse : RPE 7 du programme repris')
        page.click('[data-action="coach-presc-effort"][data-effort="none"]')
        settle(page)
        page.click('[data-action="coach-presc-ok"]')
        page.wait_for_selector('.coach-send-view')
        snap(page, f'2-effort-envoi-{t}')
        page.click('[data-action="coach-send-go"]')
        settle(page)
        prog = page.evaluate("__sb.co.progs.find(p => p.id === 'u_force').data")
        xs = prog['sessions'][0]['exercises']
        R.check(xs[0].get('rpe') == 8.5 and xs[0].get('pct') == 75 and 'rir' not in xs[0], f'{t} envoyé : RPE 8,5 et 75 % {xs[0]}')
        R.check('rpe' not in xs[1], f'{t} presse : RPE retiré pour Léa {xs[1]}')
        R.check(page.evaluate("data.programmes.u_force.exercises.sA[1].rpe") == 7, f'{t} mon programme garde son RPE')
        R.check(not page.errors, f'{t} coach : aucune erreur JS {page.errors}')

    # ── 2. L'élève le voit en séance ─────────────────────────
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'lea')
        page.evaluate("""p => { const max = __sb.addPerson({ username: 'max', avatar: '🦁', social: false }); __sb.makeCoach(max);
            __sb.link(max, __sb.meId(), Date.now() - 20 * 86400000);
            __sb.co.progs.push({ coach: max, student: __sb.meId(), id: 'u_force', data: p, sent_at: new Date().toISOString(), seen: false }); }""", prog)
        page.evaluate("coachRefresh()")
        settle(page)
        page.evaluate("routeTo('friends'); navigate('coach-mine')")
        page.wait_for_selector('.coach-prog [data-action="coach-add-prog"]')
        page.click('.coach-prog [data-action="coach-prog-toggle"]')
        page.wait_for_selector('.coach-prog__preview')
        R.check('RPE 8,5' in txt(page, '.coach-prog__preview'), f'{t} aperçu du programme reçu : « RPE 8,5 »')
        page.click('.coach-prog [data-action="coach-add-prog"]')
        settle(page)
        tap_dialog(page, 'Passer à ce programme')
        settle(page)
        pid = page.evaluate('data.activeProgramme')
        # Sa dernière fois : 100 × 5 au squat (1RM estimé 116,7 kg : 75 % ≈ 87,5 kg)
        page.evaluate(f"""() => {{ const ex = data.programmes['{pid}'].exercises.sA;
            data.history.unshift({{ id: 'h-sq', programme: '{pid}', category: 'sA', date: Date.now() - 3 * 86400000, duration: 3000000,
              exercises: [{{ exId: ex[0].id, name: 'Squat barre', sets: [{{ weight: '100', reps: '5' }}, {{ weight: '100', reps: '5' }}, {{ weight: '100', reps: '5' }}] }}] }});
            recomputePRFromHistory(); save(); }}""")
        page.evaluate("startSession('sA')")
        page.wait_for_selector('.view.session')
        settle(page)
        card = '.ex-card[data-ei="0"]'
        eff = txt(page, f'{card} .ex-effort [aria-hidden="true"]')
        R.check(eff == 'RPE 8,5 · 75 % 1RM ≈ 87,5 kg', f'{t} séance : effort et charge du 1RM ({eff!r})')
        R.check('environ 87,5 kilos' in page.locator(f'{card} .ex-effort .visually-hidden').text_content(), f'{t} VoiceOver : charge lue')
        w = [page.input_value(f'{card} [data-action="set-weight"][data-si="{i}"]') for i in range(3)]
        R.check(w == ['100', '100', '100'], f'{t} cases : la dernière fois, jamais la charge du % ({w})')
        R.check(page.locator('.ex-card[data-ei="1"] .ex-effort').count() == 0, f'{t} presse : rien (effort retiré par le coach)')
        R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} séance : pas de défilement horizontal')
        color = page.evaluate(f"getComputedStyle(document.querySelector('{card} .ex-effort')).color")
        R.check(color != page.evaluate("getComputedStyle(document.querySelector('.view.session')).getPropertyValue('--orange')"), f'{t} effort jamais en orange')
        snap(page, f'3-effort-seance-{t}')
        R.check(not page.errors, f'{t} élève : aucune erreur JS {page.errors}')


def t_site(bench):
    """Site du coach : Réglages › Effort visé, Chromium et WebKit, sombre et clair."""
    from coach_web_fixtures import static_server, launch, open_desk
    with static_server() as url:
        for engine in ('chromium', 'webkit'):
            browser = launch(bench.p, engine)
            try:
                for theme in ('dark', 'light'):
                    t = f'site {engine} {theme}'
                    ctx, page = open_desk(browser, url, width=1440, height=900, theme=theme, v4=True)
                    try:
                        page.evaluate("location.hash = '#/eleve/' + window.__lea + '/programme'")
                        page.wait_for_selector('.pg-row[data-k]')
                        k = page.locator('.pg-row[data-k]').first.get_attribute('data-k')
                        page.click(f'#pg-open-{k}')
                        page.wait_for_selector(f'#pg-set-{k} .pg-eff')
                        R.check(page.locator(f'[data-pg="effort-mode"][data-k="{k}"][data-v=""]').get_attribute('aria-checked') == 'true'
                                and page.locator(f'#pg-ev-{k}').count() == 0, f'{t} : « Aucun » par défaut')
                        page.click(f'[data-pg="effort-mode"][data-k="{k}"][data-v="rir"]')
                        page.wait_for_selector(f'#pg-ev-{k}')
                        R.check(page.input_value(f'#pg-ev-{k}') == '2', f'{t} : RIR 2 proposé')
                        page.fill(f'#pg-ev-{k}', '1')
                        page.fill(f'#pg-pct-{k}', '80')
                        page.locator(f'#pg-pct-{k}').press('Tab')
                        for _ in range(100):   # page.evaluate : la CSP du site refuse wait_for_function (eval)
                            if '80 % 1RM' in page.locator(f'.pg-row[data-k="{k}"] .pg-ex').inner_text():
                                break
                            page.wait_for_timeout(100)
                        head = page.locator(f'.pg-row[data-k="{k}"] .pg-ex').inner_text()
                        R.check('1 RIR' in head and '80 % 1RM' in head, f'{t} : étiquettes sur la ligne ({head!r})')
                        over = page.evaluate('document.scrollingElement.scrollWidth - innerWidth')
                        R.check(over <= 0, f'{t} : pas de défilement en largeur ({over})')
                        R.check(not page.errors, f'{t} : erreurs {page.errors}')
                        page.locator(f'#pg-set-{k}').scroll_into_view_if_needed()
                        os.makedirs(os.path.join(SHOTS, f'lot{LOT}'), exist_ok=True)
                        page.screenshot(path=os.path.join(SHOTS, f'lot{LOT}', f'site-{engine}-{theme}.png'))
                        if COPY:
                            os.makedirs(COPY, exist_ok=True)
                            page.screenshot(path=os.path.join(COPY, f'rpe-site-{engine}-{theme}.png'))
                        page.click('[data-pg=send]')
                        for _ in range(100):
                            if not page.evaluate("!!document.querySelector('.savebar.stick')"):
                                break
                            page.wait_for_timeout(100)
                        ex = page.evaluate("window.__sb.co.progs.find(p => p.student === window.__lea && p.id === 'seche4').data.sessions[0].exercises[0]")
                        R.check(ex.get('rir') == 1 and ex.get('pct') == 80 and 'rpe' not in ex, f'{t} : envoyé {ex}')
                        # La capture de WebKit injecte une feuille de style que la CSP du site refuse : seul ce message est écarté
                        errs = [e for e in page.errors if not e.startswith('Refused to apply a stylesheet')]
                        R.check(not errs, f'{t} : erreurs après l\'envoi {errs}')
                    finally:
                        ctx.close()
            finally:
                browser.close()


run_main(R, [t_effort], once=[t_site])
