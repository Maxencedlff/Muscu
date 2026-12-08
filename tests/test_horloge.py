"""Tour « programmes et dates » du 07/12/2026, vérifié dans le vrai navigateur (logique pure : tests/unit/horloge.mjs) :
- horloge avancée de trois mois, séance faite, puis remise à l'heure et app relancée : la séance n'est plus « Prête dans
  94 j », la séance du futur reste dans l'Historique et le calendrier y mène ;
- séance commencée l'horloge en avance et finie après la remise à l'heure : durée jamais négative, totaux non plus ;
- copie de PPL dans Programmes : « Pousser · Tirer · Jambes » ; programme vide : vignette de la taille des autres ;
- programme importé : « Dimanche 00:10 », « Mercredi 7:05 », « Jeudi 18 h 30 » ouvrent une séance ;
- premier du mois : « 1er mars » (historique, bilan, calendrier) ;
- séance passée minuit (décision de Maxence du 07/12) : datée de son début (dimanche), récupération depuis sa fin.
Horloge simulée (page.clock) partout ; horloge réelle décalée (libfaketime sur tout Chromium, sans page.clock) dans
t_horloge_reelle, ignoré si la bibliothèque manque. Grille de pièges : app relancée, iPhone SE en texte agrandi.

Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_horloge.py (ou run_all.py horloge).
"""
import datetime
import json
import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa

LOT = 'horloge'
R = Results(LOT)
REAL = local_ms(2026, 12, 7, 18, 0, tz=PARIS)
AHEAD = REAL + 91 * DAY
BIG = 'html { font-size: 28px !important; }'
FAKETIME_LIB = '/usr/lib/x86_64-linux-gnu/faketime/libfaketimeMT.so.1'
PLAN_HEURES = """Lundi 23h50 : Push
DC 4x8 2min
Dimanche 00:10
Tractions 4xmax
Mercredi 7:05
Curl 3x12 1:30
Jeudi 18 h 30 - Jambes
Presse 4x12"""


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def data_for(now_ms):
    return json.dumps(ppl_v2_today(now_ms=now_ms), ensure_ascii=False)


def start_and_validate(page, cat):
    page.evaluate("routeTo('dashboard')"); settle(page)
    page.evaluate(f"startSessionFlow('{cat}')"); settle(page)
    page.wait_for_selector('[data-action="validate-set"]', timeout=8000)
    page.locator('[data-action="validate-set"]').first.click(); settle(page)


def finish_session(page):
    for sel in ('.rest-overlay [data-action="skip-rest"]', '.rest-mini__skip'):
        if page.locator(sel).count() and page.locator(sel).first.is_visible():
            page.locator(sel).first.click(); settle(page)
    page.locator('[data-action="finish-session"]').first.click(); settle(page)
    if page.locator('.ios-dialog__btn').count():
        page.locator('.ios-dialog__btn', has_text='Enregistrer').first.click(); settle(page)
    page.wait_for_selector('.view.summary', timeout=8000)


def legs_status(page):
    return page.evaluate("""(() => { const s = catStatus('legs'), cd = getCooldown('legs') * 3600000;
        return { rem: s.remaining, cd, txt: document.querySelector('[data-status-cat="legs"]')?.innerText || '' }; })()""")


def check_after_return(page, t):
    """Après la remise à l'heure : jambes retenues au plus leur récupération, séance du futur affichée et trouvable."""
    st = legs_status(page)
    R.check(0 < st['rem'] <= st['cd'], f'{t} jambes : au plus la récupération normale ({st["rem"] / DAY:.1f} j, « {st["txt"]} »)')
    R.check(' j' not in st['txt'] or int(st['txt'].split('dans ')[-1].split(' j')[0] or 0) <= st['cd'] // DAY,
            f'{t} accueil : « {st["txt"]} »')
    page.evaluate("switchTab('history', { reset: true })"); settle(page)
    first = page.locator('.hcell, [data-action="open-history"]').first.inner_text() if page.locator('.hcell, [data-action="open-history"]').count() else ''
    R.check('2027' in page.locator('#app').inner_text() and 'Jambes' in first, f'{t} historique : séance du futur affichée en tête « {first[:60]} »')
    # Calendrier : on avance jusqu'au mois de la séance (mars 2027)
    if page.locator('[data-action="hcal-toggle"][aria-expanded="false"]').count():
        page.click('[data-action="hcal-toggle"]'); settle(page)
    for _ in range(4):
        nxt = page.locator('[data-action="hcal-month"][data-d="1"]:not([disabled])')
        if not nxt.count():
            break
        nxt.click(); settle(page)
    title = page.locator('.cal__title').inner_text().replace('\n', ' ')
    R.check(title.lower().startswith('mars 2027') and page.locator('.cal__d--has').count() >= 1,
            f'{t} calendrier : mois de la séance atteint « {title} »')
    R.check(page.locator('[data-action="hcal-month"][data-d="1"][disabled]').count() == 1, f'{t} calendrier : pas au-delà de la dernière séance')


def t_retour_heure(bench, eng, dev, theme):
    """Horloge avancée de 91 jours, séance de jambes, puis vraie date et app relancée (deux fois)."""
    t = tag(dev, theme)
    with bench.frozen_page(AHEAD, eng, dev, theme) as page:
        seed(page, theme, data_for(REAL), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start_and_validate(page, 'legs')
        page.clock.run_for(30 * 60000); settle(page)
        finish_session(page)
        page.clock.set_system_time((REAL + 60000) / 1000)
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        check_after_return(page, t)
        shot(page, LOT, f'retour-calendrier-{t}')
        # Relancée une heure plus tard : le délai ne repart pas de zéro
        before = legs_status(page)['rem']
        page.clock.set_system_time((REAL + 3600000) / 1000)
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        after = legs_status(page)['rem']
        R.check(after < before, f'{t} relance une heure après : le temps restant diminue ({before} → {after})')
        R.check(page.evaluate('data.history[0].date') > REAL + 80 * DAY, f'{t} date de la séance gardée')
        shot(page, LOT, f'retour-accueil-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_duree_negative(bench, eng, dev, theme):
    """Séance commencée l'horloge en avance, finie après la remise à l'heure ; ancienne séance de durée négative."""
    t = tag(dev, theme)
    with bench.frozen_page(AHEAD, eng, dev, theme) as page:
        d = ppl_v2_today(now_ms=REAL)
        d['history'][1]['duration'] = -7861201564   # ancienne donnée abîmée
        seed(page, theme, json.dumps(d, ensure_ascii=False), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start_and_validate(page, 'pull')
        page.clock.set_system_time((REAL + 20 * 60000) / 1000); settle(page)
        finish_session(page)
        h = page.evaluate('data.history[0]')
        R.check(0 <= h['duration'] <= page.evaluate('SESSION_MAX_MS'), f'{t} durée enregistrée bornée ({h["duration"]})')
        summ = page.locator('.view.summary').inner_text()
        R.check('-' not in summ.split('Durée')[1][:20] if 'Durée' in summ else True, f'{t} bilan : durée sans signe moins')
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        page.evaluate("switchTab('history', { reset: true })"); settle(page)
        txt = page.locator('#app').inner_text()
        R.check('−' not in txt and ' -' not in txt.replace(' - ', ''), f'{t} historique : aucune durée négative')
        avg = page.evaluate("(() => { const ds = data.history.map(h => boundDuration(h.duration)).filter(x => x > 0); return ds.reduce((a, b) => a + b, 0); })()")
        R.check(avg >= 0, f'{t} total des durées jamais négatif ({avg})')
        page.evaluate("navigate('stats-overview')"); settle(page)
        tile = page.locator('.tile').first.inner_text()
        R.check('-' not in tile and '0 min' not in tile, f'{t} durée moyenne « {tile} »')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def make_copy_and_empty(page):
    page.evaluate("switchTab('program', { reset: true })"); settle(page)
    page.click('[data-action="go-prog-add"]'); settle(page)
    page.click('[data-action="new-programme"]'); settle(page)
    page.fill('.ios-dialog__input', 'Prise de masse'); settle(page)
    page.locator('.ios-dialog__btn', has_text='Suivant').first.click(); settle(page)
    page.locator('.ios-dialog__btn', has_text='Copie').first.click(); settle(page)
    page.evaluate("routeTo('my-programmes')"); settle(page)
    page.click('[data-action="go-prog-add"]'); settle(page)
    page.click('[data-action="new-programme"]'); settle(page)
    page.fill('.ios-dialog__input', '<b>Sèche</b>'); settle(page)
    page.locator('.ios-dialog__btn', has_text='Suivant').first.click(); settle(page)
    page.locator('.ios-dialog__btn', has_text='Programme vide').first.click(); settle(page)
    page.evaluate("routeTo('my-programmes')"); settle(page)


def check_prog_list(page, t):
    rows = page.locator('[data-action="open-my-prog"]').all_inner_texts()
    copy = next((r for r in rows if r.startswith('Prise de masse')), '')
    R.check('Pousser · Tirer · Jambes' in copy and 'Push' not in copy, f'{t} copie de PPL : noms en français « {copy!r} »')
    sizes = page.evaluate("""[...document.querySelectorAll('.mp-list [data-action="open-my-prog"] .psq')].filter(e => e.offsetParent)
        .map(e => [e.className, Math.round(e.getBoundingClientRect().width), e.textContent.trim()])""")
    empty = [s for s in sizes if 'psq--empty' in s[0]]
    # « <b>Sèche</b> » : première lettre du nom (« B »), jamais le « < » d'avant
    R.check(len(empty) == 1 and all(s[1] == sizes[0][1] for s in sizes) and empty[0][2] == 'B',
            f'{t} vignette du programme vide : même taille que les autres, lettre « B » {sizes}')


def t_noms_programmes(bench, eng, dev, theme):
    """Copie de PPL et programme vide, horloge simulée puis horloge réelle du navigateur ; relance."""
    t = tag(dev, theme)
    for mode in ('simulee', 'reelle'):
        ctx = bench.frozen_page(REAL, eng, dev, theme) if mode == 'simulee' else bench.page(eng, dev, theme)
        with ctx as page:
            seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
            make_copy_and_empty(page)
            check_prog_list(page, f'{t} {mode}')
            page.reload(); page.wait_for_selector('#app > *'); settle(page)
            page.evaluate("switchTab('program', { reset: true })"); settle(page)
            page.evaluate("routeTo('my-programmes')"); settle(page)
            check_prog_list(page, f'{t} {mode} relancée')
            if mode == 'simulee':
                shot(page, LOT, f'programmes-{t}')
            R.check(not page.errors, f'{t} {mode} aucune erreur JS {page.errors[:2]}')


def read_plan(page):
    page.evaluate("routeTo('prog-add')")
    page.wait_for_selector('.view.prog-add [data-action="plan-import"]')
    page.click('.view.prog-add [data-action="plan-import"]'); page.wait_for_selector('#pimpText'); settle(page)
    page.fill('#pimpText', PLAN_HEURES); settle(page)
    page.click('[data-action="pimp-read"]'); page.wait_for_selector('.pimp-row'); settle(page)
    return page.evaluate("""[...document.querySelectorAll('.pimp-sess')].map(h => {
        const out = [h.querySelector('span').textContent.trim()];
        for (let n = h.nextElementSibling; n && !n.classList.contains('pimp-sess'); n = n.nextElementSibling)
          n.querySelectorAll('.pimp-row .cell__title').forEach(x => out.push(x.textContent.trim()));
        return out; })""")


def t_import_heures(bench, eng, dev, theme):
    """Programme collé avec des heures après les jours : une séance par jour, chaque exercice sous la sienne ; relance."""
    t = tag(dev, theme)
    for mode in ('simulee', 'reelle'):
        ctx = bench.frozen_page(REAL, eng, dev, theme) if mode == 'simulee' else bench.page(eng, dev, theme)
        with ctx as page:
            seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
            sess = read_plan(page)
            labels = [s[0] for s in sess]
            R.check(labels == ['Lundi 23h50 : Push', 'Dimanche 00:10', 'Mercredi 7:05', 'Jeudi 18 h 30 - Jambes'],
                    f'{t} {mode} séances lues {labels}')
            R.check(all(len(s) == 2 for s in sess) and any('Traction' in s[1] for s in sess if s[0] == 'Dimanche 00:10'),
                    f'{t} {mode} un exercice sous chaque séance {sess}')
            if mode == 'simulee':
                shot(page, LOT, f'import-heures-{t}')
                page.reload(); page.wait_for_selector('#app > *'); settle(page)
                page.evaluate("routeTo('prog-add')")
                page.click('.view.prog-add [data-action="plan-import"]'); page.wait_for_selector('#pimpText'); settle(page)
                R.check('Dimanche 00:10' in page.input_value('#pimpText'), f'{t} relance : texte collé gardé')
            R.check(not page.errors, f'{t} {mode} aucune erreur JS {page.errors[:2]}')


def t_premier_du_mois(bench, eng, dev, theme):
    """Séance du lundi 1er mars 2027 vue le 10 mars : « 1er mars » dans l'historique, le calendrier et le bilan."""
    t = tag(dev, theme)
    now = local_ms(2027, 3, 10, 18, 0, tz=PARIS)
    with bench.frozen_page(now, eng, dev, theme) as page:
        d = ppl_v2_today(now_ms=now)
        d['history'][0]['date'] = local_ms(2027, 3, 1, 19, 0, tz=PARIS)
        d['history'].sort(key=lambda h: -h['date'])
        seed(page, theme, json.dumps(d, ensure_ascii=False), extra={'ppl_welcome_seen': '1', 'mdlf_hist_cal': '1'}); settle(page); no_tour(page)
        page.evaluate("switchTab('history', { reset: true })"); settle(page)
        txt = page.locator('#app').inner_text().replace(' ', ' ').replace(' ', ' ')
        R.check('1er mars' in txt and ' 1 mars' not in txt, f'{t} historique : « 1er mars »')
        aria = page.locator('.cal__d--has[data-day="2027-03-01"]').get_attribute('aria-label') or ''
        R.check(aria.startswith('1er mars'), f'{t} calendrier : « {aria[:30]} »')
        per = page.evaluate("""(() => { const T = (y, m, d) => new Date(y, m - 1, d, 9).getTime();
            const a = { id: 'a', name: 'H', sentAt: T(2027, 3, 1) }, b = { id: 'b', name: 'H', sentAt: T(2027, 2, 21) };
            return checkinPeriodText(a, [a, b]); })()""").replace(' ', ' ')
        R.check(per == 'Du 22 févr. au 1er mars', f'{t} bilan : « {per} »')
        shot(page, LOT, f'premier-mars-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


SUNDAY_2350 = local_ms(2027, 2, 28, 23, 50, tz=PARIS)


def check_overnight(page, t, start):
    h = page.evaluate('data.history[0]')
    R.check(h['date'] == start and h.get('endedAt', 0) > start, f'{t} passée minuit : datée du début, fin gardée ({h["date"]}, {h.get("endedAt")})')
    st = page.evaluate("(() => { const s = catStatus('push'); return { readyAt: s.readyAt, end: entryEnd(data.history[0]), cd: getCooldown('push') * 3600000 }; })()")
    R.check(st['readyAt'] == st['end'] + st['cd'], f'{t} passée minuit : récupération depuis la fin {st}')
    R.check(page.evaluate('weekStats().count') == 0 and page.evaluate(f'weekStats({start}).count') == 1,
            f'{t} passée minuit : comptée dans la semaine du dimanche')
    page.evaluate("switchTab('history', { reset: true })"); settle(page)
    first = page.locator('.hcell').first.inner_text().replace('\u00a0', ' ')
    # Vue le lundi : la séance du dimanche s'affiche « Hier » (date du lundi : « Aujourd'hui »)
    R.check('Hier' in first and 'Aujourd' not in first, f'{t} historique : au dimanche (« Hier ») « {first[:60]} »')


def t_passe_minuit(bench, eng, dev, theme):
    """Séance de 23 h 50 le dimanche 28 février 2027 à 0 h 10 le lundi 1er mars : reste au dimanche ; relance."""
    t = tag(dev, theme)
    with bench.frozen_page(SUNDAY_2350, eng, dev, theme) as page:
        seed(page, theme, data_for(SUNDAY_2350 - 3 * DAY), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start_and_validate(page, 'push')
        start = page.evaluate('activeSession.startedAt')
        page.clock.run_for(20 * 60000); settle(page)
        finish_session(page)
        R.check('dimanche' in page.locator('.view.summary').inner_text().lower(), f'{t} bilan : daté du dimanche')
        shot(page, LOT, f'minuit-bilan-{t}')
        check_overnight(page, t, start)
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        check_overnight(page, f'{t} relancée', start)
        shot(page, LOT, f'minuit-historique-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


OVER = """sel => [...document.querySelectorAll(sel)].filter(e => e.offsetParent).map(e => {
    const r = e.getBoundingClientRect();
    return { t: e.textContent.trim().slice(0, 40), cut: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible', out: r.right > innerWidth + 1 };
  }).filter(x => x.cut || x.out)"""


def t_se_texte_agrandi(bench):
    """iPhone SE, clair et sombre, texte agrandi : accueil après la remise à l'heure, historique avec la séance du futur,
    Programmes (copie et programme vide), import avec heures : rien de coupé ni de défilement en largeur."""
    eng = dict((d, e) for e, d in ALL_DEVICES)['iPhone SE']
    for theme in ('light', 'dark'):
        t = f'SE-{theme}-xl'
        with bench.frozen_page(AHEAD, eng, 'iPhone SE', theme) as page:
            seed(page, theme, data_for(REAL), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
            start_and_validate(page, 'legs')
            page.clock.run_for(30 * 60000); settle(page)
            finish_session(page)
            page.clock.set_system_time((REAL + 60000) / 1000)
            page.reload(); page.wait_for_selector('#app > *'); settle(page)
            page.add_style_tag(content=BIG)
            page.evaluate("window.dispatchEvent(new Event('resize'))"); settle(page)
            R.check(page.evaluate("document.documentElement.classList.contains('type-xl')"), f'{t} texte agrandi repéré')
            screens = [("switchTab('train', { reset: true })", '.home-cell__status, .cell__title', 'accueil'),
                       ("switchTab('history', { reset: true })", '.hcell .cell__title, .hcell .cell__sub', 'historique'),
                       ("switchTab('program', { reset: true }); routeTo('my-programmes')", '.mp-names, .cell__title', 'programmes')]
            make_copy_and_empty(page)
            for go, sel, what in screens:
                page.evaluate(go); settle(page)
                bad = page.evaluate(OVER, sel)
                wide = page.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                R.check(not bad and not wide, f'{t} {what} : rien de coupé {bad[:3]} défilement={wide}')
                shot(page, LOT, f'se-xl-{what}-{theme}')
            sess = read_plan(page)
            R.check(len(sess) == 4, f'{t} import : 4 séances lues')
            R.check(not page.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), f'{t} import : pas de défilement en largeur')
            shot(page, LOT, f'se-xl-import-{theme}')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_horloge_reelle(bench):
    """Horloge RÉELLE du navigateur décalée par libfaketime (Chromium, Pixel 7, sans page.clock) : séance faite trois mois
    en avance puis vraie date au relancement ; séance commencée en avance et finie après ; premier du mois."""
    if not os.path.exists(FAKETIME_LIB):
        R.skip(f'libfaketime absente ({FAKETIME_LIB}) : horloge réelle non vérifiée ici')
        return
    p = bench.p
    udd = tempfile.mkdtemp(prefix='ppl-horloge-')

    def launch(at_ms):
        utc = datetime.datetime.fromtimestamp(at_ms / 1000, datetime.timezone.utc)
        env = {**os.environ, 'LD_PRELOAD': FAKETIME_LIB, 'FAKETIME': '@' + utc.strftime('%Y-%m-%d %H:%M:%S'), 'TZ': 'UTC'}
        prof = dict(device_profile(p, 'Pixel 7')); prof.pop('default_browser_type', None)
        ctx = p.chromium.launch_persistent_context(udd, **prof, color_scheme='dark', service_workers='block', timezone_id=PARIS,
                                                   env=env, args=['--mute-audio'])
        block_ota(ctx); track_idle(ctx)
        page = ctx.new_page(); page.errors = []
        page.on('pageerror', lambda e: page.errors.append(str(e)))
        return ctx, page
    try:
        # 1. Séance de jambes faite trois mois en avance, puis navigateur relancé à la vraie date
        ctx, page = launch(AHEAD)
        R.check(abs(page.evaluate('Date.now()') - AHEAD) < 120000, 'horloge réelle : navigateur trois mois en avance')
        seed(page, 'dark', data_for(REAL), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start_and_validate(page, 'legs')
        # 2. Séance de tirage commencée aussi en avance, laissée en cours
        finish_session(page)
        start_and_validate(page, 'pull')
        ctx.close()
        ctx, page = launch(REAL)
        page.goto(BASE_URL); page.wait_for_selector('#app > *'); settle(page)
        R.check(abs(page.evaluate('Date.now()') - REAL) < 120000, 'horloge réelle : vraie date au relancement')
        page.evaluate("navigate('session')"); settle(page)
        finish_session(page)
        dur = page.evaluate('data.history[0].duration')
        R.check(0 <= dur <= page.evaluate('SESSION_MAX_MS'), f'horloge réelle : séance finie après la remise à l\'heure, durée {dur}')
        page.evaluate("routeTo('dashboard')"); settle(page)
        check_after_return(page, 'horloge réelle')
        shot(page, LOT, 'reelle-calendrier')
        R.check(not page.errors, f'horloge réelle : aucune erreur JS {page.errors[:2]}')
        ctx.close()
        # 3. Séance commencée le dimanche à 23 h 59 min 40 s, le vrai temps passe minuit, finie lundi : reste au dimanche
        shutil.rmtree(udd, ignore_errors=True)
        ctx, page = launch(local_ms(2027, 2, 28, 23, 59, tz=PARIS) + 40000)
        seed(page, 'dark', data_for(SUNDAY_2350 - 3 * DAY), extra={'ppl_welcome_seen': '1'}); settle(page); no_tour(page)
        start_and_validate(page, 'push')
        start = page.evaluate('activeSession.startedAt')
        page.wait_for_function("() => new Date().getHours() === 0", timeout=120000, polling=1000)
        finish_session(page)
        check_overnight(page, 'horloge réelle', start)
        R.check(not page.errors, f'horloge réelle minuit : aucune erreur JS {page.errors[:2]}')
        ctx.close()
        # 4. Premier du mois, vrai Intl du navigateur : « 1er mars »
        shutil.rmtree(udd, ignore_errors=True)
        ctx, page = launch(local_ms(2027, 3, 10, 18, 0, tz=PARIS))
        seed(page, 'dark', data_for(REAL), extra={'ppl_welcome_seen': '1'}); settle(page)
        got = page.evaluate("[fmtDate(new Date(2027, 2, 1, 12).getTime()), fmtDate(new Date(2027, 2, 1, 12).getTime(), 'short')]")
        R.check([g.replace(' ', ' ') for g in got] == ['lun. 1er mars', '1er mars'], f'horloge réelle : premier du mois {got}')
        ctx.close()
    finally:
        shutil.rmtree(udd, ignore_errors=True)


run_main(R, [t_retour_heure, t_duree_negative, t_noms_programmes, t_import_heures, t_premier_du_mois, t_passe_minuit],
         once=[t_se_texte_agrandi, t_horloge_reelle])
