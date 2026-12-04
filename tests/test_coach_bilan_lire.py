"""Mode coach de l'app : lire un bilan rempli et y répondre sans passer par coach.mdlf.app (audit « coach pressé » du
04/12/2026, n° 15 ; js/features/coach-review-ui.js, docs/BILANS.md).

- Fiche de l'élève : « Bilans reçus » (les 3 derniers remplis, « À répondre » ou « Répondu »), plus de renvoi vers
  coach.mdlf.app sous « Envoyer un bilan » ;
- écran d'un bilan : réponses lisibles (poids, échelle, oui/non avec précision, texte, question passée), photos
  renvoyées vers leur écran Face ID ;
- réponse : vide refusée, puis « Envoyer à camille » : coach_checkin_review (send, note du site gardée) puis chat_send,
  réponse affichée comme envoyée, fiche à « Répondu » ; un bilan déjà répondu ne montre que la réponse ;
- serveur sans les bilans : rien.

App iOS et Supabase simulés (tests/fake_account.py, tests/fake_checkins.py) : aucune requête ne sort. Horloge figée.
Captures : $PPL_SCRATCH/shots/lotbilan_lire/ (clair et sombre).
Lancer : flock -w 3600 /tmp/ppl-e2e.lock env PPL_URL=http://127.0.0.1:8795/ PPL_DEVICES="iPhone 13,Pixel 7" python3 tests/test_coach_bilan_lire.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from fake_checkins import FAKE_CHECKINS

LOT = 'bilan_lire'
R = Results(LOT)
NOW = local_ms(2026, 11, 24, 23, 40, tz=PARIS)   # mardi soir, tard
DAY = 86_400_000

ITEMS = [
    {'kind': 'weight', 'type': 'number'},
    {'kind': 'energy', 'type': 'scale'},
    {'kind': 'pain', 'type': 'yesno'},
    {'kind': 'custom', 'key': 'qsemaine1', 'type': 'text', 'label': 'Ta semaine en une phrase'},
    {'kind': 'custom', 'key': 'qcardio01', 'type': 'number', 'label': 'Minutes de marche', 'unit': 'min'},
    {'kind': 'photos', 'type': 'photo', 'options': {'poses': ['face', 'side', 'back']}},
]


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, fail=None):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_CHECKINS)
    if fail:
        page.add_init_script("window.__sb.fail = Object.assign(window.__sb.fail || {}, %s);" % json.dumps(fail))
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)
    page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'sophie' }); }")
    settle(page)


def setup(page):
    ids = page.evaluate("""([items, now]) => {
        const me = __sb.meId();
        __sb.makeCoach(me);
        const camille = __sb.addPerson({ username: 'camille', avatar: '🦊', social: false, sessions: [] });
        __sb.link(me, camille, now - 40 * 86400000);
        // Ancien bilan, déjà répondu ; le dernier, rempli hier soir, attend la réponse (une note posée sur le site)
        const old = __sb.ckRequest(me, camille, { name: 'Hebdo', items, sentAt: now - 8 * 86400000 });
        __sb.ckAnswer(old, { weight: 71.4, energy: 3, pain: { yes: false } }, now - 7 * 86400000);
        __sb.ckReview(old, { reply: 'Bonne semaine, on garde le cap.', score: 7, sent: true });
        const cur = __sb.ckRequest(me, camille, { name: 'Hebdo', items, sentAt: now - 2 * 86400000 });
        __sb.ckAnswer(cur, { weight: 70.9, energy: 4, pain: { yes: true, note: 'Genou droit, en descente' }, qsemaine1: 'Dure mais tenue.\\nSommeil moyen.' }, now - 86400000 - 3600000);
        __sb.ckReview(cur, { reply: '', score: 8, sent: false });
        return { me, camille, old, cur };
    }""", [ITEMS, NOW])
    page.evaluate('coachRefresh()')
    settle(page)
    return ids


def fiche(page, uid):
    page.evaluate(f"routeTo('friends'); navigate(makeRoute('coach-student', '{uid}'))")
    page.wait_for_selector('.coach-student-view')
    settle(page)


def ccalls(page, fn):
    return page.evaluate('f => __sb.calls.filter(c => c[1] === f).map(c => JSON.parse(c[2] || "null"))', fn)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def t_lire_repondre(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        ids = setup(page)
        fiche(page, ids['camille'])
        page.wait_for_selector('[data-action="coach-ck-open"]')
        cells = page.locator('[data-action="coach-ck-open"]')
        R.check(cells.count() == 2, f'{t} fiche : 2 bilans reçus ({cells.count()})')
        first, second = cells.nth(0).inner_text(), cells.nth(1).inner_text()
        R.check('À répondre' in first and 'Rempli le 23 nov.' in first and 'Répondu' in second, f'{t} fiche : états ({first!r}, {second!r})')
        R.check('coach.mdlf.app' not in page.inner_text('.coach-student-view .scr'), f'{t} fiche : plus de renvoi vers le site')
        cells.first.scroll_into_view_if_needed()
        settle(page)
        R.check(no_hscroll(page) and not small_targets(page, '[data-action="coach-ck-open"]'), f'{t} fiche : 44 pt, pas de défilement')
        shot(page, LOT, f'01-fiche-bilans-recus-{t}')

        cells.first.click()
        page.wait_for_selector('.coach-ck-view #coachCkReply')
        settle(page)
        body = page.inner_text('.coach-ck-view .scr')
        for want in ('70,9 kg', '4 sur 5', 'Oui : Genou droit, en descente', 'Dure mais tenue.', 'Pas de réponse'):
            R.check(want in body, f'{t} bilan : « {want} » lisible')
        R.check(page.locator('.coach-ck-view [data-action="cph-open"]').count() == 0, f'{t} bilan : photos passées, pas de lien vers elles')
        R.check(no_hscroll(page) and not small_targets(page, '.coach-ck-view button'), f'{t} bilan : 44 pt, pas de défilement {small_targets(page, ".coach-ck-view button")}')
        shot(page, LOT, f'02-bilan-{t}')

        # Vide : refusé, rien n'est envoyé
        page.click('[data-action="coach-ck-reply"]')
        settle(page)
        R.check(not ccalls(page, 'coach_checkin_review'), f'{t} réponse vide : rien envoyé')
        page.fill('#coachCkReply', 'Bravo pour la régularité. Pour le genou : on remplace la fente par la presse cette semaine.')
        page.locator('[data-action="coach-ck-reply"]').scroll_into_view_if_needed()
        shot(page, LOT, f'03-bilan-reponse-{t}')
        page.click('[data-action="coach-ck-reply"]')
        page.wait_for_selector('.coach-ck-sent')
        rv = ccalls(page, 'coach_checkin_review')
        R.check(len(rv) == 1 and rv[0]['request'] == ids['cur'] and rv[0]['send'] is True and rv[0]['score'] == 8 and 'presse' in rv[0]['reply'],
                f'{t} coach_checkin_review envoyé, note du site gardée ({rv})')
        ch = ccalls(page, 'chat_send')
        R.check(len(ch) == 1 and ch[0]['student'] == ids['camille'] and 'presse' in ch[0]['body'], f'{t} réponse aussi dans les messages ({ch})')
        R.check(page.evaluate("__sb.ck.reviews[%s].sent_at > 0" % json.dumps(ids['cur'])), f'{t} serveur : réponse envoyée')
        R.check(page.locator('#coachCkReply').count() == 0 and 'Envoyée le' in page.inner_text('.coach-ck-view .scr'), f'{t} réponse affichée comme envoyée')
        shot(page, LOT, f'04-bilan-envoye-{t}')
        page.evaluate('goBack()')
        settle(page)
        R.check('Répondu' in page.locator('[data-action="coach-ck-open"]').first.inner_text(), f'{t} fiche : Répondu')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_serveur_ancien(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, fail={'checkins': 'missing'})
        ids = page.evaluate("""() => { const me = __sb.meId(); __sb.makeCoach(me);
            const c = __sb.addPerson({ username: 'camille', social: false, sessions: [] }); __sb.link(me, c, Date.now() - 86400000); return { camille: c }; }""")
        page.evaluate('coachRefresh()')
        settle(page)
        fiche(page, ids['camille'])
        R.check(page.locator('[data-action="coach-ck-open"]').count() == 0, f'{t} serveur sans les bilans : rien')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_lire_repondre, t_serveur_ancien])
