"""Coachs du 04/12 dans l'app (docs/COACHS_V2.md) : statut de la vérification côté coach, annuaire des coachs et demande
pour rejoindre (élève : recherche, fiche, demander, annuler, signaler, bloquer ; coach : sa fiche, Accepter, Refuser),
passage d'élève à coach (« Ce qui change ») et de coach à pratiquant (« Arrêter d'être coach », adieu chez l'élève).
Horloge figée (mercredi 2 décembre 2026, 10 h, Paris), sombre et clair, texte agrandi sur un écran.

L'app iOS et Supabase sont simulés (tests/fake_account.py, tests/fake_coachs_v2.py, règles des trois migrations) : aucune
requête ne sort. Captures : $PPL_SCRATCH/shots/lotcoachs_v2/ (chaque écran, clair et sombre).
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_coachs_v2.py (ou run_all.py coachs_v2).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from fake_coachs_v2 import FAKE_COACHS_V2

LOT = 'coachs_v2'
R = Results(LOT)
AT = local_ms(2026, 12, 2, 10, 0, PARIS)


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_COACHS_V2)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", username)
    settle(page)


def layout(page, t, name):
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {name} : pas de défilement horizontal')
    small = page.evaluate("""() => [...document.querySelectorAll('#app button:not(.cell), #app .cell button, .tabbar button')].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""")
    R.check(not small, f'{t} {name} : cibles de 44 pt {small}')
    cut = page.evaluate("""() => [...document.querySelectorAll('#app .cell__title, #app .cell__value, #app .social-row__name, #app .ax__chip')]
        .filter(e => e.offsetParent && e.children.length === 0 && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 1) && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""")
    R.check(not cut, f'{t} {name} : aucun texte coupé {cut}')
    # Orange réservé aux boutons pleins : aucun texte orange hors d'un bouton plein
    orange = page.evaluate("""() => { const st = getComputedStyle(document.documentElement);
        const rgb = v => { const p = document.createElement('span'); p.style.color = v; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
        const oranges = new Set(['--tint-fill', '--accent-link', '--accent-on-fill'].map(k => st.getPropertyValue(k).trim()).filter(Boolean).map(rgb));
        return [...document.querySelectorAll('#app *')].filter(e => e.offsetParent && e.children.length === 0 && e.textContent.trim()
          && oranges.has(getComputedStyle(e).color) && !e.closest('.btn--primary, .social-pill--fill, .ax__chip[aria-pressed="true"]')).map(e => e.textContent.trim().slice(0, 30)); }""")
    R.check(not orange, f'{t} {name} : orange seulement sur les boutons pleins {orange}')


def coaches(page):
    """Deux coachs de l'annuaire (Lucie à Lyon avec le badge, Paul en ligne) et un coach caché."""
    return page.evaluate("""() => {
        const mk = (u, av) => { const id = __sb.addPerson({ username: u, avatar: av }); __sb.makeCoach(id); return id; };
        const lucie = mk('lucie.coach', '🦁'), paul = mk('paul.fit', '🦊'), cache = mk('cache.coach', '🐼');
        __sb.setCard(lucie, '06912ED0123');
        __sb.dirList(lucie, { city: 'Lyon 7e', specialties: ['force', 'muscu', 'feminin'] });
        __sb.dirList(paul, { online: true, specialties: ['perte', 'debutant'] });
        __sb.dirList(cache, { city: 'Lyon', listed: false });
        return { lucie, paul, cache };
    }""")


def t_trouver(bench, eng, dev, theme):
    """Élève : Social › Trouver un coach, âge, recherche et filtres, fiche, demander, annuler, signaler, bloquer."""
    t = tag(dev, theme)
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'leo.eleve')
        ids = coaches(page)
        page.evaluate("routeTo('friends')")
        page.wait_for_selector('[data-action="coach-find-open"]')
        R.check('Trouver un coach' in page.inner_text('[data-action="coach-find-open"]'), f'{t} Social : « Trouver un coach » sous « Rejoindre »')
        page.click('[data-action="coach-find-open"]')
        page.wait_for_selector('[data-action="cdir-age"]')
        R.check(page.locator('[data-action="cdir-start"][disabled]').count() == 1, f'{t} âge : bouton bloqué tant que 15 ans pas confirmé')
        R.check(not [c for c in page.evaluate("__sb.calls") if c[1] == 'coach_directory_search'], f'{t} âge : aucune recherche avant')
        layout(page, t, 'âge')
        shot(page, LOT, f'1-age-{t}')
        page.click('[data-action="cdir-age"]')
        page.click('[data-action="cdir-start"]')
        page.wait_for_selector('.cdir-row')
        names = page.locator('.cdir-row .social-row__name').all_inner_texts()
        R.check(names == ['lucie.coach', 'paul.fit'], f'{t} résultats : badge d\'abord, coach caché absent ({names})')
        txt = page.inner_text('#cdirResults')
        R.check('Carte pro déclarée' in txt and 'Lyon 7e' in txt and 'En ligne' in txt, f'{t} résultats : badge, ville, en ligne')
        R.check('06912ED' not in page.inner_text('#app'), f'{t} jamais le numéro de carte')
        layout(page, t, 'recherche')
        shot(page, LOT, f'2-recherche-{t}')
        page.click('[data-action="cdir-specialty"][data-k="force"]')
        settle(page)
        R.check(page.locator('.cdir-row').count() == 1 and page.get_attribute('[data-k="force"]', 'aria-pressed') == 'true', f'{t} filtre Force : Lucie seule')
        page.click('[data-action="cdir-specialty"][data-k="force"]')
        page.click('[data-action="cdir-online"]')
        settle(page)
        R.check(page.locator('.cdir-row .social-row__name').all_inner_texts() == ['paul.fit'], f'{t} en ligne seulement : Paul')
        page.click('[data-action="cdir-online"]')
        page.fill('#cdirCity', 'lyon')
        page.wait_for_function("document.querySelectorAll('.cdir-row').length === 1")
        R.check(page.evaluate("document.activeElement.id") == 'cdirCity', f'{t} ville : le champ garde le clavier pendant la recherche')
        page.fill('#cdirCity', '')
        page.wait_for_function("document.querySelectorAll('.cdir-row').length === 2")
        # Fiche de Lucie : spécialités, consentement, demander
        page.click(f'[data-action="coach-card-open"][data-uid="{ids["lucie"]}"]')
        page.wait_for_selector('[data-action="cdir-ask"]')
        txt = page.inner_text('#app')
        R.check('Force' in txt and 'Coaching féminin' in txt and 'Toutes tes séances' in txt and 'Jamais visible' in txt,
                f'{t} fiche : spécialités et ce que le coach verra')
        R.check(page.locator('[data-action="cdir-report"]').count() == 1 and page.locator('[data-action="cdir-block"]').count() == 1, f'{t} fiche : Signaler et Bloquer')
        layout(page, t, 'fiche')
        shot(page, LOT, f'3-fiche-{t}')
        page.click('[data-action="cdir-ask"]')
        settle(page)
        asks = page.evaluate("__sb.cv.asks.map(a => [a.coach, a.status])")
        R.check(asks == [[ids['lucie'], 'pending']], f'{t} demande envoyée ({asks})')
        R.check(page.locator('[data-action="cdir-ask-cancel"]').count() == 1, f'{t} fiche : « Annuler ma demande »')
        wait_toast_gone(page)
        page.evaluate("goBack()")
        page.wait_for_selector('.cdir-view')
        R.check('Demande envoyée, en attente' in page.inner_text('#app') and 'Demandé' in page.inner_text('#cdirResults'), f'{t} recherche : ma demande en tête')
        shot(page, LOT, f'4-demande-{t}')
        # Signaler Paul, puis le bloquer : il disparaît
        page.click(f'[data-action="coach-card-open"][data-uid="{ids["paul"]}"]')
        page.wait_for_selector('[data-action="cdir-report"]')
        page.locator('[data-action="cdir-report"]').scroll_into_view_if_needed()
        page.click('[data-action="cdir-report"]')
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Spam')
        page.wait_for_selector('.ios-dialog')
        rep = page.evaluate("__sb.so.reports.map(r => [r.target_user, r.kind, r.target_ref])")
        R.check(rep == [[ids['paul'], 'profile', 'coach_directory']], f'{t} signalement dans la file commune ({rep})')
        tap_dialog(page, 'Bloquer')
        settle(page)
        R.check(page.evaluate(f"__sb.blockedBetween(__sb.meId(), '{ids['paul']}')"), f'{t} Paul bloqué')
        page.wait_for_selector('.cdir-view')
        R.check(page.locator('.cdir-row .social-row__name').all_inner_texts() == ['lucie.coach'], f'{t} bloqué : absent de la recherche')
        # Annuler sa demande
        page.click('.cdir-view [data-action="cdir-ask-cancel"]')
        tap_dialog(page, 'Annuler la demande')
        R.check(page.evaluate("__sb.cv.asks.length") == 0 and 'en attente' not in page.inner_text('#app'), f'{t} demande annulée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_coach_fiche_demandes(bench, eng, dev, theme):
    """Coach : Réglages › Coach › Ma fiche dans l'annuaire, Enregistrer ; demandes reçues : Accepter, Refuser."""
    t = tag(dev, theme)
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'max.coach')
        page.evaluate("async () => { __sb.makeCoach(__sb.meId()); await coachRefresh(); await coachProRefresh(); }")
        page.evaluate("navigate('coach')")
        page.wait_for_selector('[data-action="coach-dir-open"]')
        txt = page.inner_text('.coach-view')
        R.check('Annuaire des coachs' in txt and 'Masquée' in txt and 'Arrêter d\'être coach' in txt, f'{t} Réglages › Coach : annuaire et sortie')
        page.click('[data-action="coach-dir-open"]')
        page.wait_for_selector('[data-action="cdir-me-save"]')
        layout(page, t, 'ma fiche vide')
        page.click('[data-action="cdir-listed"]')
        page.click('[data-action="cdir-me-save"]')
        settle(page)
        R.check('Indique ta ville' in page.inner_text('#app') and page.evaluate("!__sb.cv.dir[__sb.meId()]"), f'{t} sans lieu : refus dit sur le champ, rien d\'enregistré')
        page.fill('#cdirMeCity', 'Nantes')
        for k in ['muscu', 'force', 'masse', 'perte']:
            page.click(f'[data-action="cdir-me-sp"][data-k="{k}"]')
        page.click('[data-action="cdir-me-sp"][data-k="forme"]', force=True)   # choix grisé (aria-disabled) : le toucher dit pourquoi
        R.check(page.get_attribute('[data-action="cdir-me-sp"][data-k="forme"]', 'aria-checked') == 'false', f'{t} 4 spécialités au plus')
        wait_toast_gone(page)
        page.click('[data-action="cdir-me-limit"][data-v="10"]')
        page.locator('[data-action="cdir-me-save"]').scroll_into_view_if_needed()
        shot(page, LOT, f'5-ma-fiche-{t}')
        page.click('[data-action="cdir-me-save"]')
        settle(page)
        d = page.evaluate("__sb.cv.dir[__sb.meId()]")
        R.check(d and d['listed'] and d['city'] == 'Nantes' and d['specialties'] == ['force', 'masse', 'muscu', 'perte'] and d['max_students'] == 10,
                f'{t} fiche enregistrée ({d})')
        R.check(page.locator('.cdir-preview .cdir-row').count() == 1, f'{t} aperçu : ce que voient les élèves')
        layout(page, t, 'ma fiche')
        wait_toast_gone(page)
        # Deux demandes
        page.evaluate("""async () => { const a = __sb.addPerson({ username: 'ines.b', avatar: '🌊' }), b = __sb.addPerson({ username: 'hugo.r', avatar: '⚡' });
            __sb.ask(a, __sb.meId(), Date.now() - 3600000); __sb.ask(b, __sb.meId()); window.__ab = [a, b]; await coachDirLoadMe(); }""")
        page.evaluate("navigate('coach')")
        page.wait_for_selector('[data-action="coach-asks-open"] .coach-count')
        R.check(page.inner_text('[data-action="coach-asks-open"] .coach-count') == '2', f'{t} Réglages : 2 demandes')
        page.click('[data-action="coach-asks-open"]')
        page.wait_for_selector('.cdir-ask')
        R.check(page.locator('.cdir-ask .social-row__name').all_inner_texts() == ['ines.b', 'hugo.r'], f'{t} demandes : la plus ancienne d\'abord')
        layout(page, t, 'demandes')
        shot(page, LOT, f'6-demandes-{t}')
        a, b = page.evaluate("window.__ab")
        page.click(f'[data-action="cdir-accept"][data-uid="{a}"]')
        settle(page)
        R.check(page.evaluate(f"__sb.linkOf('{a}')?.coach === __sb.meId()"), f'{t} Accepter : Inès suit le coach')
        page.click(f'[data-action="cdir-decline"][data-uid="{b}"]')
        tap_dialog(page, 'Refuser')
        R.check(page.evaluate(f"__sb.cv.asks.find(x => x.student === '{b}')?.status") == 'declined', f'{t} Refuser : demande refusée')
        R.check('Aucune demande' in page.inner_text('#app'), f'{t} plus de demande')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_devenir_coach(bench, eng, dev, theme):
    """Élève suivi qui devient coach : « Ce qui change », statut En cours de vérification, Refusé (pourquoi), Vérifié ;
    son coach reste."""
    t = tag(dev, theme)
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'nina.eleve')
        page.evaluate("""async () => { const c = __sb.addPerson({ username: 'sophie.coach', avatar: '🦉' }); __sb.makeCoach(c); __sb.link(c, __sb.meId()); window.__c = c;
            await coachRefresh(); await coachProRefresh(); }""")
        page.evaluate("navigate('coach-request')")
        page.wait_for_selector('#coachReqName')
        txt = page.inner_text('#app')
        R.check('Ce qui change' in txt and 'sophie.coach reste ton coach' in txt and 'séances, programmes et progrès restent' in txt,
                f'{t} « Ce qui change » : données et coach gardés')
        layout(page, t, 'devenir coach')
        shot(page, LOT, f'7-devenir-coach-{t}')
        page.fill('#coachReqName', 'Nina Leroy')
        page.fill('#coachReqCard', '06912ED0456')
        page.select_option('#coachReqDiploma', 'BPJEPS')
        page.click('[data-action="coach-request-send"]')
        settle(page)
        txt = page.inner_text('.coach-req-view')
        R.check('En cours de vérification' in txt and 'par e-mail' in txt, f'{t} statut : en cours de vérification')
        R.check(page.get_attribute('.coach-req-status', 'role') == 'status', f'{t} statut annoncé (role=status)')
        shot(page, LOT, f'8-statut-en-cours-{t}')
        page.evaluate("async () => { __sb.rejectCoach(__sb.meId(), 'Carte introuvable sur le site du ministère des Sports.'); coachPro.loadedAt = 0; await coachProRefresh(); }")
        settle(page)
        txt = page.inner_text('.coach-req-view')
        R.check('Refusé' in txt and 'Pourquoi' in txt and 'Carte introuvable' in txt and 'Faire une nouvelle demande' in txt, f'{t} statut : refusé, voici pourquoi')
        layout(page, t, 'refusé')
        shot(page, LOT, f'9-statut-refuse-{t}')
        page.evaluate("async () => { __sb.makeCoach(__sb.meId()); await coachRefresh(); coachPro.loadedAt = 0; await coachProRefresh(); }")
        settle(page)
        R.check('Vérifié' in page.inner_text('.coach-req-view'), f'{t} statut : vérifié')
        R.check(page.evaluate("myCoach()?.user_id === window.__c && coachRole().isCoach"), f'{t} coach validé, son propre coach gardé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_arreter(bench, eng, dev, theme):
    """Coach qui arrête : ce qui se passe, confirmation, élèves détachés ; côté élève, l'adieu dit une fois."""
    t = tag(dev, theme)
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'remi.coach')
        page.evaluate("""async () => { const me = __sb.meId(); __sb.makeCoach(me);
            for (const u of ['eva.s', 'tom.k']) __sb.link(me, __sb.addPerson({ username: u }));
            __sb.dirList(me, { city: 'Lille' }); await coachRefresh(); await coachProRefresh(); }""")
        page.evaluate("navigate('coach')")
        page.wait_for_selector('[data-action="coach-stop-open"]')
        page.locator('[data-action="coach-stop-open"]').scroll_into_view_if_needed()
        page.click('[data-action="coach-stop-open"]')
        page.wait_for_selector('[data-action="coach-stop"]')
        txt = page.inner_text('#app')
        R.check('Tes 2 élèves sont prévenus' in txt and 'programmes qu\'ils ont ajoutés restent' in txt and 'Rien de ton entraînement' in txt,
                f'{t} arrêter : ce qui se passe, ce qui reste')
        R.check(page.locator('.btn--primary').count() == 0, f'{t} arrêter : pas de bouton orange pour un geste destructeur')
        layout(page, t, 'arrêter')
        shot(page, LOT, f'10-arreter-{t}')
        page.click('[data-action="coach-stop"]')
        tap_dialog(page, 'Arrêter')
        page.wait_for_selector('.ios-dialog')
        R.check('2 élèves prévenus' in page.inner_text('.ios-dialog'), f'{t} arrêté : 2 élèves prévenus')
        tap_dialog(page, 'OK')
        R.check(page.evaluate("!coachRole().isCoach && __sb.co.links.length === 0 && !__sb.cv.dir[__sb.meId()]"), f'{t} rôle retiré, élèves détachés, fiche retirée')
        R.check(page.evaluate("Object.values(__sb.cv.farewells).map(f => f.name)") == ['remi.coach', 'remi.coach'], f'{t} deux adieux')
        page.evaluate("navigate('coach')")
        page.wait_for_selector('.coach-view')
        R.check('Devenir coach' in page.inner_text('.coach-view'), f'{t} Réglages › Coach : redevenir coach par une demande')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')
    # Côté élève : l'adieu dans Social, une fois
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'eva.s2')
        page.evaluate("""async () => { const c = __sb.addPerson({ username: 'remi.coach' }); __sb.makeCoach(c); __sb.link(c, __sb.meId()); await coachRefresh();
            __sb.cv.farewells[__sb.meId()] = { coach: c, name: 'remi.coach', at: Date.now(), cover_until: null, seen: false }; __sb.cutLink(__sb.meId()); delete __sb.co.coachAt[c]; }""")
        page.evaluate("routeTo('friends')")
        page.evaluate("coachRefresh()")
        page.wait_for_selector('[data-action="coach-farewell-ok"]')
        txt = page.inner_text('#coachCell')
        R.check('remi.coach a arrêté le coaching' in txt and 'programmes ajoutés restent' in txt and 'Tu ne suis plus' not in txt, f'{t} élève : adieu, à la place de « Tu ne suis plus »')
        R.check(page.locator('[data-action="coach-find-open"]').count() == 1, f'{t} élève : « Trouver un coach » juste dessous')
        layout(page, t, 'adieu')
        shot(page, LOT, f'11-adieu-eleve-{t}')
        page.click('[data-action="coach-farewell-ok"]')
        settle(page)
        R.check(page.locator('[data-action="coach-farewell-ok"]').count() == 0 and page.evaluate("Object.values(__sb.cv.farewells)[0].seen"), f'{t} adieu fermé, noté vu')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_serveur_d_avant(bench, eng, dev, theme):
    """Serveur sans les migrations : aucune entrée nouvelle, aucune erreur."""
    if theme != 'dark':
        return
    t = tag(dev, theme)
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        page.evaluate("__sb.fail.dir = 'missing'; __sb.fail.step = 'missing';")
        signin(page, 'zoe.coach')
        page.evaluate("async () => { __sb.makeCoach(__sb.meId()); await coachRefresh(); await coachProRefresh(); await coachDirLoadMe(); }")
        page.evaluate("navigate('coach')")
        page.wait_for_selector('.coach-view')
        settle(page)
        txt = page.inner_text('.coach-view')
        R.check('Annuaire des coachs' not in txt and 'Ton code coach' in txt, f'{t} serveur d\'avant : pas d\'annuaire, le reste affiché')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_texte_agrandi(bench, eng, dev, theme):
    """Texte agrandi (iPhone SE) : recherche et demandes lisibles, rien de coupé."""
    if dev != 'iPhone SE':
        return
    t = tag(dev, theme)
    with bench.frozen_page(AT, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'leo.eleve')
        coaches(page)
        page.evaluate("socialAgeOk = true; cdirAgeOk = true; document.documentElement.classList.add('type-xl'); navigate('coach-find')")
        page.add_style_tag(content='html { font-size: 28px !important; }')
        page.wait_for_selector('.cdir-row')
        layout(page, t, 'recherche, texte agrandi')
        shot(page, LOT, f'12-recherche-xl-{t}')


run_main(R, [t_trouver, t_coach_fiche_demandes, t_devenir_coach, t_arreter, t_serveur_d_avant, t_texte_agrandi])
