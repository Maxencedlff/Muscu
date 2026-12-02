"""Clarté du social et Réglages › Aide (02/12/2026, docs/QUESTIONS_DEV.md, app iOS simulée, Supabase simulé).
- Fil : une carte par séance (16 px d'air), en-tête « Séance Legs · 2 h », exercices principaux, barre d'actions
  J'aime | Réagir | Commenter (libellés entiers à 390 pt, icônes seules sous 380 pt), « Toi » après un J'aime ;
  « Veulent te suivre », « En attente » après une demande ; tirer pour actualiser relit l'état et le fil.
- Feuille ouverte (Signaler) : la page du dessous est figée (body fixe), puis rendue au même défilement.
- Guide : section Social ; « Questions sur l'app et tes données » depuis Réglages, chaque réponse ouvre son réglage.
- Poser une question : sujet, message, version jointe d'office, rien d'autre ; envoyé ; pause d'une minute ; sans compte.
- Suivre MDLF : absent sans lien ; seuls les liens valables, dans l'ordre, ouverts au toucher.
Captures : $PPL_SCRATCH/shots/lotsocialclair/ (clair et sombre).
Lancer : PPL_URL=http://127.0.0.1:8794/ PPL_DEV="iPhone 13" PPL_THEME=dark python3 tests/test_social_clair.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'socialclair'
R = Results(LOT)
NOW = local_ms(2026, 11, 25, 10, tz=PARIS)
H = 3600_000
LEGS = [{'name': 'Squat', 'sets': [{'weight': '120', 'reps': '5'}, {'weight': '125', 'reps': '3'}]},
        {'name': 'Presse à cuisses', 'sets': [{'weight': '200', 'reps': '10'}]},
        {'name': 'Leg curl', 'sets': [{'weight': '45', 'reps': '12'}]}]


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, opts=None):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True, **(opts or {})}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script('window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; };')
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, enable=True):
    page.evaluate("""async (en) => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'max', avatar: '😎' });
        if (en) await socialEnable(true); }""", enable)
    settle(page)


def people(page):
    lea = [{'id': 'l0', 'date': NOW - 2 * H, 'duration': 58 * 60_000, 'programme': 'ppl', 'category': 'legs', 'label': 'Legs', 'exercises': LEGS,
            'records': [{'ex': 'Squat', 'kind': 'charge', 'before': 120, 'after': 125}]},
           {'id': 'l1', 'date': NOW - 50 * H, 'duration': 40 * 60_000, 'programme': 'ppl', 'category': 'legs', 'label': 'Legs', 'exercises': LEGS[:1], 'records': []}]
    return page.evaluate("""(lea) => { const me = __sb.meId();
        const L = __sb.addPerson({ username: 'lea', avatar: '🦊', sessions: lea }); __sb.follow(me, L); __sb.follow(L, me);
        const T = __sb.addPerson({ username: 'tom', avatar: '🐻' }); __sb.follow(T, me, 'pending');
        const N = __sb.addPerson({ username: 'tony', avatar: '🐯' });
        __sb.so.seenAt[me] = Date.now() + 1; return { lea: L, tom: T, tony: N }; }""", lea)


def layout(page, t, name):
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {name} : pas de défilement horizontal')
    small = page.evaluate("""() => [...document.querySelectorAll('#app button, #app input, #app textarea')].filter(e => e.offsetParent && !e.disabled && !e.classList.contains('link-inline'))
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""")
    R.check(not small, f'{t} {name} : cibles de 44 pt {small}')
    cut = page.evaluate("""() => [...document.querySelectorAll('#app *')].filter(e => e.offsetParent && e.children.length === 0 && e.textContent.trim()
        && !e.matches('input, textarea, svg, use, .sr-text, .visually-hidden, .feed-card__ex') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""")
    R.check(not cut, f'{t} {name} : aucun texte coupé {cut}')


def t_fil(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page)
        ids = people(page)
        page.click('.tabbar [data-tab="friends"]')
        page.wait_for_selector('.feed-card[data-id="l0"]')
        settle(page)
        card = page.locator('.feed-card[data-id="l0"]')
        head = card.locator('.feed-card__who').inner_text().replace(' ', ' ')
        R.check('lea' in head and 'Séance Legs · 2 h' in head, f'{t} en-tête : pseudo et « Séance Legs · 2 h » ({head!r})')
        R.check(card.locator('.feed-card__who .avatar').bounding_box()['width'] == 40, f'{t} avatar de 40 pt')
        R.check('Squat, Presse à cuisses et 1 autres' in card.locator('.feed-card__ex').inner_text() or 'Squat, Presse' in card.locator('.feed-card__ex').inner_text(),
                f'{t} exercices principaux ({card.locator(".feed-card__ex").inner_text()!r})')
        R.check(card.locator('.feed-card__chip').count() == 0 and 'Quadriceps' in card.locator('.feed-card__muscles').inner_text(), f'{t} muscles : la vignette, et une phrase pour VoiceOver')
        gap = page.evaluate("(() => { const c = [...document.querySelectorAll('.feed .feed-card')]; return c[1].getBoundingClientRect().top - c[0].getBoundingClientRect().bottom; })()")
        R.check(abs(gap - 16) < 1, f'{t} 16 pt entre deux cartes ({gap})')
        lbls = [x.strip() for x in card.locator('.feed-actions__lbl').all_inner_texts()]
        width = page.evaluate('innerWidth')
        if width >= 380:
            R.check(lbls == ["J'aime", 'Réagir', 'Commenter'], f'{t} barre d\'actions : J\'aime, Réagir, Commenter ({lbls})')
        else:
            R.check(page.locator('.feed-card[data-id="l0"] .feed-actions__lbl').first.is_hidden(), f'{t} sous 380 pt : icônes seules')
        R.check('Veulent te suivre' in page.inner_text('#friendsBody') and "Demandes d'ami" not in page.inner_text('#friendsBody'), f'{t} « Veulent te suivre »')
        layout(page, t, 'fil')
        shot(page, LOT, f'1-fil-{t}')
        # J'aime : un toucher, la ligne dit « Toi »
        card.locator('[data-action="social-react"]').click()
        page.wait_for_function("() => document.querySelector('.feed-card[data-id=\"l0\"] .feed-card__reactors')")
        R.check('Toi' in card.locator('.feed-card__reactors').inner_text() and card.locator('.feed-actions__btn--on').count() == 1,
                f'{t} J\'aime : « Toi » et le bouton allumé ({card.locator(".feed-card__reactors").inner_text()!r})')
        shot(page, LOT, f'2-jaime-{t}')
        # Tirer pour actualiser : état et fil relus
        before = page.evaluate("__sb.calls.filter(c => c[1] === 'feed').length")
        R.check(page.locator('.friends-view .ptr').count() == 1, f'{t} bande « Tire pour actualiser » en tête')
        page.evaluate('friendsPullRefresh()')
        settle(page)
        after = page.evaluate("__sb.calls.filter(c => c[1] === 'feed').length")
        R.check(after > before and page.evaluate("document.querySelector('.ptr').style.height") in ('0px', ''), f'{t} tirer pour actualiser : fil relu ({before} → {after}), bande refermée')
        # Recherche : « En attente » après une demande
        page.fill('#socialSearch', 'tony')
        page.wait_for_selector('.social-results [data-action="social-follow"]')
        page.click('.social-results [data-action="social-follow"]')
        page.wait_for_function("() => /En attente/.test(document.querySelector('.social-results')?.textContent || '')")
        R.check(True, f'{t} demande envoyée : « En attente »')
        page.fill('#socialSearch', '')
        settle(page)
        # Feuille ouverte : la page est figée, puis rendue au même défilement
        page.evaluate("id => navigate(makeRoute('social-session', id, 'l0'))", ids['lea'])
        page.wait_for_selector('[data-action="social-report"]')
        page.locator('[data-action="social-report"]').scroll_into_view_if_needed()
        settle(page)
        y = page.evaluate('scrollY')
        page.locator('[data-action="social-report"]').click()
        page.wait_for_selector('.ios-dialog--sheet')
        fixed = page.evaluate("[getComputedStyle(document.body).position, document.body.style.top, getComputedStyle(document.body).overflowY]")
        R.check(y > 0 and fixed[0] == 'fixed' and fixed[1] == f'-{y}px' and fixed[2] != 'hidden', f'{t} feuille ouverte : body figé à {y}, sans overflow hidden ({fixed})')
        shot(page, LOT, f'3-feuille-{t}')
        tap_dialog(page, 'Annuler')
        R.check(page.evaluate("getComputedStyle(document.body).position") != 'fixed' and abs(page.evaluate('scrollY') - y) <= 1, f'{t} feuille fermée : même défilement ({y} → {page.evaluate("scrollY")})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_aide(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page)
        page.evaluate("navigate('settings')"); settle(page)
        R.check(page.locator('[data-action="go-follow-mdlf"]').count() == 0, f'{t} sans lien configuré : pas de « Suivre MDLF »')
        # Questions sur l'app et tes données
        page.click('[data-action="go-guide-data"]')
        page.wait_for_selector('.guide-view .guide-row')
        ids = page.evaluate("[...document.querySelectorAll('.guide-row')].map(b => b.dataset.id)")
        R.check(ids[:6] == ['donnees-stockees', 'donnees-duree', 'donnees-export', 'donnees-supprimer', 'donnees-coach', 'donnees-amis'] and 'donnees-visio' in ids,
                f'{t} questions sur les données : gardé (durée, export, suppression), qui voit quoi, santé et visio ({ids})')
        R.check(page.locator('.guide-view .group-title').all_inner_texts()[:2] == ['Tes données', 'Qui voit quoi'], f'{t} réponses regroupées')
        layout(page, t, 'questions données')
        shot(page, LOT, f'4-questions-{t}')
        page.click('.guide-row[data-id="donnees-export"]')
        page.wait_for_selector('.guide-go')
        shot(page, LOT, f'5-reponse-{t}')
        page.click('.guide-go')
        settle(page)
        R.check(page.evaluate('view') == 'backup', f'{t} « Ouvrir la sauvegarde » : la sauvegarde d\'un toucher ({page.evaluate("view")})')
        # Section Social du guide
        page.evaluate("navigate('guide')"); settle(page)
        R.check(page.locator('.guide-row[data-id="social-suivre"]').count() == 1, f'{t} guide : section Social')
        # Poser une question
        page.evaluate("navigate('settings')"); settle(page)
        page.click('[data-action="go-dev-contact"]')
        page.wait_for_selector('.dev-contact-view .contact-send')
        R.check(page.is_disabled('.contact-send') and 'Choisis un sujet' in page.inner_text('#contactMissing'), f'{t} Envoyer grisé, ce qui manque dit')
        page.click('[data-action="contact-subject"][data-key="bug"]')
        page.fill('#contactMessage', 'Le chrono ne sonne pas en fin de repos.')
        page.fill('#contactEmail', 'testeur@exemple.fr')
        settle(page)
        R.check(not page.is_disabled('.contact-send'), f'{t} prêt : Envoyer actif')
        R.check('version de l\'app' in page.inner_text('.dev-contact-view'), f'{t} la version jointe est dite')
        layout(page, t, 'question')
        shot(page, LOT, f'6-question-{t}')
        page.click('.contact-send')
        page.wait_for_selector('.dev-contact-view .social-hero[role="status"]')
        q = page.evaluate('__sb.questions')
        R.check(len(q) == 1 and q[0]['subject'] == 'bug' and q[0]['reply_email'] == 'testeur@exemple.fr' and q[0]['platform'] in ('ios', 'web')
                and set(q[0]) <= {'subject', 'message', 'reply_email', 'platform', 'app_version', 'by', 'id'}, f'{t} envoyée : sujet, message, adresse, version, rien d\'autre ({q})')
        R.check('7 jours ouvrés' in page.inner_text('.dev-contact-view'), f'{t} réponse sous 7 jours ouvrés')
        shot(page, LOT, f'7-envoyee-{t}')
        page.click('[data-action="contact-new"]')
        page.click('[data-action="contact-subject"][data-key="idee"]')
        page.fill('#contactMessage', 'Une autre idée tout de suite après.')
        settle(page)
        page.click('.contact-send')
        page.wait_for_selector('.dev-contact-view [role="alert"]')
        R.check('une minute' in page.inner_text('.dev-contact-view [role="alert"]') and len(page.evaluate('__sb.questions')) == 1, f'{t} deuxième envoi aussitôt : pause d\'une minute')
        # Suivre MDLF : seuls les liens valables, dans l'ordre
        page.evaluate("""async () => { __sb.appConfig = { social_links: { x: 'https://x.com/mdlf_training', tiktok: 'http://tiktok.com/@mdlf', instagram: 'https://www.instagram.com/mdlf.training',
            reddit: 'https://evil.example/reddit.com', youtube: 'https://www.youtube.com/@mdlf' } }; await socialLinksRefresh({ force: true }); navigate('settings'); }""")
        settle(page)
        R.check(page.locator('[data-action="go-follow-mdlf"]').count() == 1, f'{t} un lien configuré : « Suivre MDLF » dans l\'Aide')
        page.click('[data-action="go-follow-mdlf"]')
        page.wait_for_selector('.follow-row')
        names = [x.split('\n')[0].strip() for x in page.locator('.follow-row .cell__title').all_inner_texts()]
        R.check(names == ['Instagram', 'YouTube', 'X'], f'{t} réseaux valables seulement, dans l\'ordre ({names})')
        R.check(page.locator('.follow-row svg, .follow-row img').count() == len(names), f'{t} pas de logo : une lettre et le chevron')
        layout(page, t, 'Suivre MDLF')
        shot(page, LOT, f'8-suivre-{t}')
        page.click('.follow-row[data-key="instagram"]')
        R.check(page.evaluate('window.__opened') == ['https://www.instagram.com/mdlf.training'], f'{t} Instagram ouvert ({page.evaluate("window.__opened")})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def o_sans_compte(bench):
    with bench.frozen_page(NOW, 'webkit', 'iPhone 13', 'light') as page:
        open_app(page, 'light')
        page.evaluate("navigate('dev-contact')"); settle(page)
        R.check(page.locator('.dev-contact-view [data-action="social-sign-in"]').count() == 1 and 'contact@mdlf.app' in page.inner_text('.dev-contact-view'),
                'sans compte : se connecter, ou contact@mdlf.app')
        R.check(not page.errors, f'aucune erreur JS {page.errors}')


run_main(R, [t_fil, t_aide], once=[o_sans_compte])
