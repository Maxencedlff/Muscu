"""Bips des minuteurs réguliers à l'horloge réelle (bug du 07/12/2026 : 3-2-1 « vite puis lent » sur l'iPhone de Maxence).

Coquille Capacitor factice : un faux MdlfSound (coquille publiée : play + diagnostics, SANS stop) qui note chaque appel
à l'heure réelle (Date.now, aucune horloge simulée) avec ses notes. Un son sort à l'heure de son appel + son départ
(start), sauf si un appel suivant le coupe : c'est le comportement du vrai module (.interrupts, SoundPlugin.swift).
On mesure donc les instants où la lecture jouerait chaque bip, pas le son entendu (navigateur sans fenêtre).

Le fil principal est chargé exprès (boucle occupée de 400 ms juste avant le 3, rendus complets en rafale) :
- repos : 3-2-1 puis GO, une seconde à ±80 ms entre chaque, rien de joué en rafale ;
- +15 s pendant le décompte : le reste est coupé, puis un nouveau décompte calé sur la nouvelle fin ;
- app en arrière-plan puis retour : rien ne sonne caché, un bip manqué de plus de 300 ms est sauté ;
- préparation et fin d'un effort chronométré (gainage), tempo guidé avec pause (arrière-plan) et reprise.
Lancer : python3 test_bips_321.py (tests uniques ; Chromium et WebKit).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'bips_321'
R = Results(LOT)
ENGINES = [('chromium', 'Pixel 7'), ('webkit', 'iPhone 13')]
THEME = 'dark'
TOL = 80        # ms : écart toléré sur chaque bip
COUNT, GO, TICK = 587, 494, 440

FAKE_SHELL = """
window.__snd = { calls: [], vis: [], diag: { category: 'AVAudioSessionCategoryPlayback', sessionActive: true, engineRunning: true, journal: [] } };
window.Capacitor = {
  isNativePlatform: () => true,
  getPlatform: () => 'ios',
  isPluginAvailable: name => ['MdlfSound', 'LocalNotifications'].includes(name),
  PluginHeaders: [{ name: 'MdlfSound', methods: [{ name: 'play', rtype: 'promise' }, { name: 'diagnostics', rtype: 'promise' }] }],
  registerPlugin: (pluginName) => {
    if (pluginName === 'MdlfSound') return {
      play: async (o) => { __snd.calls.push({ at: Date.now(), notes: o.notes.map(n => [n.freq, n.start, n.vol]) }); },
      diagnostics: async () => JSON.parse(JSON.stringify(__snd.diag)),
    };
    if (pluginName === 'LocalNotifications') return {
      checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }),
      schedule: async () => {}, cancel: async () => {},
    };
    return new Proxy({}, { get: (_, m) => (m === 'then' ? undefined : async () => ({})) });
  },
};
// Changements de visibilité vus par la page (diagnostic d'un échec : un son annulé app cachée est sauté, c'est voulu)
document.addEventListener('visibilitychange', () => __snd.vis.push([Date.now(), document.visibilityState]));
// Charge du fil principal : boucle occupée de ms millisecondes, puis rendus complets en rafale
window.__busy = (ms) => { const t = Date.now(); while (Date.now() - t < ms) { /* occupé */ } for (let i = 0; i < 8; i++) render(); };
"""


def heard(page):
    """Sons sortis : (instant en ms, fréquence), un par mélodie (sa première note), notes coupées par l'appel suivant
    retirées, notes encore à venir aussi ; une note muette (volume 0, annulation par la coquille publiée) ne compte pas"""
    calls, now = page.evaluate('[__snd.calls, Date.now()]')
    out = []
    for i, c in enumerate(calls):
        cut = calls[i + 1]['at'] if i + 1 < len(calls) else float('inf')
        for freq, start, vol in c['notes']:
            t = c['at'] + start * 1000
            if vol > 0 and t < cut and t <= now:   # programmé mais pas encore joué : pas compté
                out.append((round(t), freq))
    out.sort()
    firsts, last = [], None
    for t, f in out:   # première note de chaque mélodie (dans une mélodie, chaque note suit la précédente de moins de 150 ms)
        if last is None or t - last > 150:
            firsts.append((t, f))
        last = t
    return firsts


def near(got, want):
    return len(got) == len(want) and all(abs(g - w) <= TOL for g, w in zip(got, want))


def open_app(page, data=None):
    page.add_init_script(FAKE_SHELL)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, THEME, data or ppl_v2_today_json())
    settle(page)


def rest_ending_in(page, ms):
    page.evaluate("startSession('push')")
    settle(page)
    page.evaluate(f"openRest(90); clearRest(); restEndTime = Date.now() + {ms}; resumeRestCountdown();")
    page.evaluate("__snd.calls = []")
    return page.evaluate('restEndTime')


def wait_until(page, epoch_ms):
    page.wait_for_function(f'Date.now() >= {epoch_ms}', timeout=30_000, polling=50)


def hide(page, hidden):
    page.evaluate("""h => { Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); }""", hidden)


def t_repos_charge(bench):
    for eng, dev in ENGINES:
        with bench.page(eng, dev, THEME) as page:
            open_app(page)
            end = rest_ending_in(page, 6000)
            # Boucle occupée de 400 ms qui finit juste avant le 3, puis rendus en rafale avant le 2
            page.evaluate(f"setTimeout(() => __busy(400), {end} - 3450 - Date.now()); setTimeout(() => __busy(300), {end} - 2300 - Date.now())")
            wait_until(page, end + 1500)
            h = heard(page)
            got = [t for t, f in h if f in (COUNT, GO)]
            want = [end - 3000, end - 2000, end - 1000, end]
            R.check(near(got, want), f'{dev} : 3-2-1-GO à ±{TOL} ms malgré le JS occupé {[t - end for t in got]}')
            R.check([f for t, f in h] == [COUNT, COUNT, COUNT, GO], f'{dev} : 3 bips puis GO {[f for t, f in h]}')
            gaps = [b - a for a, b in zip(got, got[1:])]
            R.check(all(abs(g - 1000) <= TOL for g in gaps), f'{dev} : une seconde entre deux bips {gaps}')
            R.check(not page.errors, f'{dev} : repos chargé, aucune erreur JS {page.errors[:2]}')


def t_repos_plus_15(bench):
    eng, dev = ENGINES[0]
    with bench.page(eng, dev, THEME) as page:
        open_app(page)
        end = rest_ending_in(page, 5000)
        wait_until(page, end - 2600)               # « 3 » joué
        page.evaluate('adjustRest(15)')
        wait_until(page, end + 1200)               # là où « 2 », « 1 » et GO auraient sonné
        mid = heard(page)
        R.check([t for t, f in mid] and abs(mid[0][0] - (end - 3000)) <= TOL and len(mid) == 1,
                f'+15 s : seul le 3 a sonné, la suite est coupée {[(t - end, f) for t, f in mid]}')
        page.evaluate('adjustRest(-10)')           # nouvelle fin : ancienne + 5 s (3,8 s après maintenant)
        end2 = page.evaluate('restEndTime')
        wait_until(page, end2 + 1500)
        h = [t for t, f in heard(page)][1:]
        R.check(near(h, [end2 - 3000, end2 - 2000, end2 - 1000, end2]), f'+15 s puis -10 s : décompte calé sur la nouvelle fin {[t - end2 for t in h]}')
        R.check(not page.errors, f'+15 s : aucune erreur JS {page.errors[:2]}')


def t_repos_arriere_plan(bench):
    for eng, dev in ENGINES:
        with bench.page(eng, dev, THEME) as page:
            open_app(page)
            end = rest_ending_in(page, 5000)
            wait_until(page, end - 2800)            # « 3 » joué
            hide(page, True)
            wait_until(page, end - 1500)            # « 2 » manqué de 500 ms
            hide(page, False)
            wait_until(page, end + 1500)
            h = heard(page)
            got = [t for t, f in h]
            R.check(near(got, [end - 3000, end - 1000, end]), f'{dev} : caché pendant le 2 : sauté, 1 et GO à l\'heure {[t - end for t in got]}')
            R.check(not any(end - 2800 < t < end - 1500 for t in got), f'{dev} : rien n\'a sonné app cachée')
            R.check(not page.errors, f'{dev} : arrière-plan, aucune erreur JS {page.errors[:2]}')


def t_effort_preparation(bench):
    for eng, dev in ENGINES:
        with bench.page(eng, dev, THEME) as page:
            open_app(page)
            page.evaluate("startSession('push')")
            page.wait_for_selector('.view.session')
            page.evaluate("pickExercise('Gainage')")
            settle(page)
            ei = page.evaluate("activeSession.exercises.findIndex(e => e.name === 'Gainage')")
            page.evaluate(f"activeSession.exercises[{ei}].sets[0].reps = '4'; __snd.calls = []; startEffort({ei}, 0)")
            t0 = page.evaluate('activeSession.effort.start') - 5000
            page.evaluate(f"setTimeout(() => __busy(400), {t0} + 2550 - Date.now())")
            wait_until(page, t0 + 9300)
            got = [t for t, f in heard(page) if f == TICK]
            want = [t0 + k * 1000 for k in (0, 1, 2, 3, 4, 6, 7, 8)]   # 5-4-3-2-1 de préparation, puis 3-2-1 de l'effort de 4 s
            R.check(near(got, want), f'{dev} : effort, préparation et 3 dernières secondes à ±{TOL} ms {[t - t0 for t in got]}'
                    f' appels {[(c["at"] - t0, len(c["notes"])) for c in page.evaluate("__snd.calls")]} visibilité {page.evaluate("__snd.vis")}')
            R.check(not page.errors, f'{dev} : effort, aucune erreur JS {page.errors[:2]}')


def tempo_data():
    d = ppl_v2_today()
    ex = make_ex('tbips1', 'Développé couché', 3)
    ex.update({'tempo': '1-0-1-0', 'tempoGuide': True, 'tempoPrep': 3})
    d['programmes']['ppl']['exercises']['push'].insert(0, ex)
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


def t_tempo_pause_reprise(bench):
    for eng, dev in ENGINES:
        with bench.page(eng, dev, THEME) as page:
            open_app(page, tempo_data())
            page.evaluate("startSession('push')")
            page.wait_for_selector('.view.session')
            page.evaluate("activeSession.exercises[0].sets.forEach(s => { s.reps = '6'; s.weight = '40'; }); persistSession(); render()")
            settle(page)
            page.evaluate("__snd.calls = []; startEffort(0, 0)")
            R.check(page.evaluate("activeSession.effort.kind") == 'tempo', f'{dev} : série guidée au tempo')
            prep = page.evaluate('activeSession.effort.prep')
            t0 = page.evaluate('activeSession.effort.start') - prep * 1000
            page.evaluate(f"setTimeout(() => __busy(400), {t0} + {prep * 1000 + 1550} - Date.now())")
            wait_until(page, t0 + prep * 1000 + 4300)
            got = [t for t, f in heard(page)]
            R.check(near(got, [t0 + k * 1000 for k in range(prep + 5)]), f'{dev} : tempo (préparation {prep} s), un son par seconde à ±{TOL} ms {[t - t0 for t in got]}')
            # Arrière-plan : série en pause, aucun son ; retour : nouvelle préparation de 3 s calée sur le retour
            hide(page, True)
            n = len(got)
            wait_until(page, t0 + prep * 1000 + 6500)
            R.check(len(heard(page)) <= n + 1, f'{dev} : rien pendant la pause {[t - t0 for t, f in heard(page)][n:]}')
            hide(page, False)
            t1 = page.evaluate('activeSession.effort.start') - prep * 1000
            wait_until(page, t1 + prep * 1000 + 2300)
            after = [t for t, f in heard(page) if t >= t1 - 20]
            R.check(near(after, [t1 + k * 1000 for k in range(prep + 3)]), f'{dev} : reprise, préparation puis tempo calés sur le retour {[t - t1 for t in after]}')
            page.evaluate("cancelEffort()")
            R.check(not page.errors, f'{dev} : tempo, aucune erreur JS {page.errors[:2]}')


run_main(R, [], once=[t_repos_charge, t_repos_plus_15, t_repos_arriere_plan, t_effort_preparation, t_tempo_pause_reprise])
