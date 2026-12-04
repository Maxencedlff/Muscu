"""Vague A du coach (audit « coach pressé » du 04/12), côté app iOS simulée :

- coach : « Dupliquer la séance » (Programme › Séance) et « Dupliquer le programme » (page du programme), en un toucher
  chacun ; champ « Lien vidéo de démonstration » de Programme › Exercice, qui refuse http:// et garde https ;
- élève : dans sa séance, « Voir la démo de max » sous l'exercice, ouvert hors de l'app (Native.openOutside), jamais
  un lecteur intégré ; rien pour un exercice sans lien.

Parcours chronométrés en touchers (avant : séance retapée exercice par exercice ; après : un toucher).
Captures : $PPL_SCRATCH/shots/lotcoach_vague_a/ (clair et sombre).
Lancer : PPL_URL=http://localhost:<port>/ PPL_DEV="iPhone 13" PPL_THEME=dark python3 tests/test_coach_vague_a.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'coach_vague_a'
R = Results(LOT)
NOW = local_ms(2026, 12, 2, 18, 0, tz=PARIS)


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, ppl_v2=None):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra={'ppl_welcome_seen': '1'})
    settle(page)


def tap(page, sel, counter=None):
    page.click(sel)
    settle(page)
    if counter is not None:
        counter[0] += 1


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


SEED_FORCE = """(fromCoach) => {
  data.userProgrammes.u_force = { name: 'Force', archived: false, order: ['sA', 'sB'], sessions: {
    sA: { label: 'Haut', icon: '', desc: '', color: '#FF9500' }, sB: { label: 'Bas', icon: '', desc: '', color: '#34C759' } } };
  if (fromCoach) data.userProgrammes.u_force.fromCoach = { coachId: 'c1', name: 'max', sentAt: Date.now() - 86400000 };
  data.programmes.u_force = { timers: {}, cooldowns: {}, exercises: {
    sA: [{ id: 'e1', name: 'Développé couché', sets: 4, rest: 120, repMin: 8, repMax: 12, consigne: 'Coudes serrés.', demo: 'https://youtu.be/abc' },
         { id: 'e2', name: 'Rowing', sets: 4, ss: 'g1', repMax: 12 }, { id: 'e3', name: 'Pompes', sets: 3, ss: 'g1', demo: 'https://www.instagram.com/reel/xyz/' },
         { id: 'e5', name: 'Curl biceps', sets: 3 }],
    sB: [{ id: 'e4', name: 'Squat barre', sets: 5, repMax: 5 }] } };
  data.myProgrammes.push('u_force'); data.activeProgramme = 'u_force'; save();
}"""


def t_coach(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(now_ms=NOW))
        page.evaluate("""async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'max' });
            __sb.makeCoach(__sb.meId()); await coachRefresh(); }""")
        page.evaluate(SEED_FORCE, False)
        R.check(page.evaluate('coachRole().isCoach'), f'{t} compte coach')
        page.evaluate("routeTo('programmes'); navigate(makeRoute('editor', 'sA'))")
        settle(page)

        # ── Dupliquer la séance : 1 toucher (avant : nouvelle séance, nom, puis 4 exercices un par un, ≈ 6 touchers chacun)
        clicks = [0]
        dup = page.locator('[data-action="dup-session"]')
        R.check(dup.count() == 1 and dup.locator('.icon').count() == 1 and 'Dupliquer la séance' in dup.inner_text(), f'{t} « Dupliquer la séance » avec son icône')
        dup.scroll_into_view_if_needed()
        shot(page, LOT, f'app-1-seance-dupliquer-{t}')
        tap(page, '[data-action="dup-session"]', clicks)
        keys = page.evaluate("sessionKeys('u_force')")
        R.check(len(keys) == 3 and keys[0] == 'sA' and keys[2] == 'sB', f'{t} copie juste après l\'original {keys}')
        k = keys[1]
        R.check(page.evaluate("currentRoute()") == f'editor:{k}', f'{t} on arrive sur la copie ({page.evaluate("currentRoute()")})')
        R.check(page.evaluate(f"sessionMeta('{k}', 'u_force').label") == 'Haut (copie)', f'{t} nom « Haut (copie) »')
        xs = page.evaluate(f"data.programmes.u_force.exercises['{k}'].map(e => [e.name, e.sets, e.ss || null, e.demo || null, e.id])")
        R.check([x[:4] for x in xs] == [['Développé couché', 4, None, 'https://youtu.be/abc'], ['Rowing', 4, 'g1', None], ['Pompes', 3, 'g1', 'https://www.instagram.com/reel/xyz/'], ['Curl biceps', 3, None, None]]
                and not {x[4] for x in xs} & {'e1', 'e2', 'e3', 'e5'}, f'{t} exercices, superset et liens copiés, identifiants neufs {xs}')
        R.check('Haut (copie)' in page.inner_text('.navbar'), f'{t} titre de la copie')
        R.check(clicks[0] == 1, f'{t} séance dupliquée en {clicks[0]} toucher')
        shot(page, LOT, f'app-2-seance-copiee-{t}')

        # ── Lien de démonstration : Programme › Exercice
        page.evaluate("navigate(makeRoute('ex-edit', 'sA', 3))")
        settle(page)
        demo = page.locator('#exDemoIn')
        R.check(demo.count() == 1 and demo.get_attribute('type') == 'url' and 'https' in (demo.get_attribute('placeholder') or ''), f'{t} champ « Lien vidéo de démonstration »')
        demo.scroll_into_view_if_needed()
        demo.fill('http://youtu.be/curl')
        tap(page, '[data-action="save-ex"]')
        R.check(page.evaluate('view') == 'ex-edit' and demo.get_attribute('aria-invalid') == 'true', f'{t} http:// refusé, on reste sur la fiche')
        R.check('https' in page.inner_text('.ex-edit'), f'{t} message qui dit pourquoi')
        shot(page, LOT, f'app-3-demo-http-refuse-{t}')
        demo.fill('youtu.be/curl')
        tap(page, '[data-action="save-ex"]')
        R.check(page.evaluate("data.programmes.u_force.exercises.sA[3].demo") == 'https://youtu.be/curl', f'{t} lien gardé en https ({page.evaluate("data.programmes.u_force.exercises.sA[3].demo")})')
        p = page.evaluate("cleanSentProgramme(programmeToSent(data, 'u_force'))")
        R.check(p['sessions'][0]['exercises'][3].get('demo') == 'https://youtu.be/curl', f'{t} lien dans le programme envoyé')
        # Effacé : retiré
        page.evaluate("navigate(makeRoute('ex-edit', 'sA', 3))")
        settle(page)
        page.fill('#exDemoIn', '')
        tap(page, '[data-action="save-ex"]')
        R.check(page.evaluate("data.programmes.u_force.exercises.sA[3].demo") is None, f'{t} lien effacé')

        # ── Dupliquer le programme : 1 toucher depuis sa page
        page.evaluate("routeTo('programmes')")
        settle(page)
        btn = page.locator('[data-action="dup-programme"]')
        R.check(btn.count() == 1, f'{t} « Dupliquer le programme »')
        btn.scroll_into_view_if_needed()
        shot(page, LOT, f'app-4-programme-dupliquer-{t}')
        n0 = len(page.evaluate('data.myProgrammes'))
        tap(page, '[data-action="dup-programme"]')
        mine = page.evaluate('data.myProgrammes')
        nid = mine[-1]
        R.check(len(mine) == n0 + 1 and nid.startswith('u_') and nid != 'u_force', f'{t} copie ajoutée à Mes programmes')
        R.check(page.evaluate(f"data.userProgrammes['{nid}'].name") == 'Force (copie)' and page.evaluate('data.activeProgramme') == 'u_force',
                f'{t} « Force (copie) », le programme actif ne change pas')
        R.check(page.evaluate(f"sessionKeys('{nid}').length") == 3, f'{t} séances copiées (dont la copie de Haut)')
        R.check('Force (copie)' in page.inner_text('.navbar') or 'Force (copie)' in page.inner_text('#app'), f'{t} on arrive sur la copie')
        R.check(small_targets(page, '.view.programmes .cell') == [] and no_hscroll(page), f'{t} 44 pt, pas de défilement horizontal')
        shot(page, LOT, f'app-5-programme-copie-{t}')
        page.reload()
        page.wait_for_selector('#app > *')
        R.check(page.evaluate(f"!!data.userProgrammes['{nid}'] && sessionKeys('u_force').length === 3"), f'{t} gardé après rechargement')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_eleve(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(now_ms=NOW))
        page.evaluate(SEED_FORCE, True)
        page.evaluate("() => { window.__opened = []; Native.openOutside = u => { __opened.push(u); return true; }; }")
        page.evaluate("startSession('sA')")
        page.wait_for_selector('.coach-demo')
        links = page.locator('.coach-demo')
        R.check(links.count() == 2, f'{t} séance : un lien pour chaque exercice qui en a un ({links.count()})')
        first = links.first
        R.check('Voir la démo de max' in first.inner_text() and "hors de l'app" in (first.get_attribute('aria-label') or ''), f'{t} « Voir la démo de max », annoncé hors de l\'app')
        R.check(page.locator('#app iframe, #app video[src*="youtu"]').count() == 0, f'{t} aucun lecteur intégré')
        R.check(small_targets(page, '.coach-demo') == [], f'{t} lien : 44 pt')
        first.scroll_into_view_if_needed()
        shot(page, LOT, f'app-6-seance-lien-demo-{t}')
        first.click()
        settle(page)
        R.check(page.evaluate('__opened') == ['https://youtu.be/abc'], f'{t} un toucher ouvre le lien hors de l\'app ({page.evaluate("__opened")})')
        # Adresse piégée dans la donnée : jamais ouverte
        page.evaluate("document.querySelector('.coach-demo').dataset.url = 'javascript:alert(1)'")
        page.locator('.coach-demo').first.click()
        settle(page)
        R.check(page.evaluate('__opened.length') == 1, f'{t} adresse non https jamais ouverte')
        R.check(no_hscroll(page) and not page.errors, f'{t} pas de défilement horizontal, aucune erreur {page.errors}')


run_main(R, [t_coach, t_eleve])
