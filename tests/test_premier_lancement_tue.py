"""Premier lancement, app tuée à chaque étape (SB-442 à SB-446).

Chaîne complète de l'app iOS simulée : Bienvenue, « Commencer sans compte », trois questions, résultat, silhouette,
« Commencer », visite de l'accueil, mini-visite de la séance. À chaque étape l'app est tuée net (tuer : le stockage
tel qu'il est à cet instant, sans pagehide ni écriture de sortie, puis un lancement à froid), et on exige :
- rien de perdu (réponses, silhouette, choix appliqué) ;
- jamais bloqué (un calque ou l'accueil utilisable) ;
- jamais une étape déjà faite remontrée (Bienvenue, questions déjà répondues, visite déjà ouverte).

L'app iOS et Supabase sont simulés (tests/fake_account.py) : aucune requête ne sort.
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark PPL_URL=http://127.0.0.1:<port>/ python3 test_premier_lancement_tue.py
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'premier_lancement_tue'
R = Results(LOT)


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, ppl_v2=None, extra=None):
    """App iOS simulée : coquille et Supabase factices, stockage vidé puis rempli."""
    page.add_init_script('window.__fakeOpts = {};')
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra=extra)
    settle(page)


def tuer(page):
    """iOS tue l'app : le stockage reste tel qu'il est à cet instant (aucun pagehide, aucune écriture de sortie),
    puis lancement à froid."""
    snap = page.evaluate('() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))')
    page.goto(BASE_URL + 'manifest.json')
    page.evaluate('s => { localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }', snap)
    page.goto(BASE_URL)
    page.wait_for_selector('#app > *')
    settle(page)


def step(page):
    return page.evaluate("document.querySelector('.onb .onb__page')?.className.match(/onb__page--(\\w+)/)?.[1] || null")


def pressed(page, action):
    return page.evaluate("a => [...document.querySelectorAll(`.onb [data-action='${a}'][aria-pressed='true']`)].map(b => b.dataset.val)", action)


def tap(page, sel):
    page.click(sel)
    settle(page)


def welcome_open(page):
    return page.locator('.auth .auth__page--welcome').count() == 1


def usable(page):
    """L'app répond : un calque du premier lancement ouvert, ou l'accueil actif (app non inerte)."""
    return page.evaluate("""() => !!document.querySelector('.auth, .onb, .tour')
        || (document.getElementById('app').inert === false && !!document.querySelector('#app .view'))""")


def t_questions(bench, eng, dev, theme):
    """Bienvenue puis les trois questions : tuée à chaque étape, elle reprend là où elle était."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(welcome_open(page), f'{t} Bienvenue au premier lancement')
        tuer(page)
        R.check(welcome_open(page), f'{t} tuée sur Bienvenue : Bienvenue revient (aucun choix fait)')

        page.click('[data-action="auth-skip"]')
        page.wait_for_selector('.onb__page--place')
        tuer(page)
        page.wait_for_selector('.onb__page--place', timeout=8000)
        R.check(not welcome_open(page), f'{t} tuée sur la 1re question : Bienvenue jamais deux fois')

        tap(page, '[data-action="onb-place"][data-val="salle"]')
        tuer(page)
        page.wait_for_selector('.onb', timeout=8000)
        R.check(step(page) == 'freq', f'{t} tuée sur la 2e question : elle revient, pas la 1re ({step(page)})')

        tap(page, '[data-action="onb-freq"][data-val="4"]')
        tuer(page)
        page.wait_for_selector('.onb', timeout=8000)
        R.check(step(page) == 'level', f'{t} tuée sur le niveau : il revient ({step(page)})')
        # Retour : les réponses données avant la fermeture sont cochées
        tap(page, '[data-action="onb-back"]')
        R.check(step(page) == 'freq' and pressed(page, 'onb-freq') == ['4'], f'{t} Retour après relance : « 4 fois » coché {pressed(page, "onb-freq")}')
        tap(page, '[data-action="onb-back"]')
        R.check(step(page) == 'place' and pressed(page, 'onb-place') == ['salle'], f'{t} Retour après relance : « En salle » coché')
        R.check(page.locator('.onb [data-action="onb-back"]').count() == 0, f'{t} 1re question : pas de Retour')
        tap(page, '[data-action="onb-place"][data-val="salle"]')
        tap(page, '[data-action="onb-freq"][data-val="4"]')
        tap(page, '[data-action="onb-level"][data-val="confirme"]')
        R.check(step(page) == 'result' and page.locator('#onbTitle').inner_text().strip() == 'Haut et bas du corps', f'{t} résultat : Upper / Lower')

        tuer(page)
        page.wait_for_selector('.onb', timeout=8000)
        R.check(step(page) == 'result' and page.locator('#onbTitle').inner_text().strip() == 'Haut et bas du corps',
                f'{t} tuée sur le résultat : le même conseil revient, sans reposer les questions ({step(page)})')
        R.check(page.evaluate('data.onboarded') is False, f'{t} aucun choix appliqué avant « Commencer »')
        tap(page, '.onb [data-action="onb-silhouette"][data-val="female"]')
        tuer(page)
        page.wait_for_selector('.onb', timeout=8000)
        R.check(step(page) == 'result' and pressed(page, 'onb-silhouette') == ['female'], f'{t} tuée après la silhouette : « Femme » cochée')
        R.check(usable(page), f'{t} jamais bloquée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_commencer_et_visite(bench, eng, dev, theme):
    """« Commencer » puis la visite : tuée juste après, avant puis pendant la visite."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, extra={'ppl_welcome_seen': '1'})
        page.wait_for_selector('.onb__page--place')
        tap(page, '[data-action="onb-place"][data-val="halteres"]')
        tap(page, '[data-action="onb-freq"][data-val="3"]')
        tap(page, '[data-action="onb-level"][data-val="debutant"]')
        # Tuée dans le même instant que « Commencer » : avant que la visite ne s'ouvre (450 ms)
        page.click('[data-action="onb-start"]')
        tuer(page)
        R.check(page.locator('.onb').count() == 0, f'{t} tuée après Commencer : questions jamais deux fois')
        got = page.evaluate('[data.activeProgramme, data.exEquip, data.weeklyGoal, data.onboarded]')
        R.check(got == ['maison_halteres', 'halteres', 3, True], f'{t} choix gardé {got}')
        R.check(ls(page, 'ppl_onb_draft') is None, f'{t} brouillon des questions jeté après Commencer')
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        R.check(page.locator('.tour__count').inner_text() == 'Étape 1 sur 6', f'{t} visite pas encore vue : elle s\'ouvre au lancement suivant')
        tap(page, '.tour [data-action="tour-next"]')
        R.check(page.locator('.tour__count').inner_text() == 'Étape 2 sur 6', f'{t} visite : étape 2')
        # Tuée pendant la visite : elle ne revient pas d'elle-même (Réglages › Revoir la visite)
        tuer(page)
        page.wait_for_timeout(900)
        R.check(page.locator('.tour').count() == 0 and page.locator('.onb').count() == 0, f'{t} tuée pendant la visite : ni visite ni questions')
        R.check(usable(page) and page.evaluate('view') == 'dashboard', f'{t} accueil utilisable')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_sorties(bench, eng, dev, theme):
    """Chaque sortie des questions jette le brouillon ; un brouillon ne revient jamais à qui a déjà des séances."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        for action, wait in (('onb-later', None), ('onb-have', '.view.prog-add')):
            open_app(page, theme, extra={'ppl_welcome_seen': '1'})
            page.wait_for_selector('.onb__page--place')
            tap(page, '[data-action="onb-place"][data-val="rien"]')
            if action == 'onb-have':
                tap(page, '[data-action="onb-back"]')
            tap(page, f'.onb [data-action="{action}"]')
            if wait:
                page.wait_for_selector(wait)
            R.check(ls(page, 'ppl_onb_draft') is None, f'{t} {action} : brouillon jeté')
            tuer(page)
            page.wait_for_timeout(600)
            R.check(page.locator('.onb').count() == 0, f'{t} {action} puis tuée : questions jamais deux fois')

        # Reprise ou douleur : le Sur mesure s'ouvre, le conseil est appliqué ; tuée dedans, pas de questions
        open_app(page, theme, extra={'ppl_welcome_seen': '1'})
        page.wait_for_selector('.onb__page--place')
        tap(page, '[data-action="onb-place"][data-val="salle"]')
        tap(page, '[data-action="onb-freq"][data-val="3"]')
        tap(page, '[data-action="onb-level"][data-val="reprise"]')
        R.check(ls(page, 'ppl_onb_draft') is None, f'{t} reprise : brouillon jeté')
        tuer(page)
        page.wait_for_timeout(600)
        R.check(page.locator('.onb').count() == 0 and page.evaluate('[data.activeProgramme, data.onboarded]') == ['fullbody', True],
                f'{t} reprise puis tuée : conseil gardé, pas de questions')

        # Brouillon resté d'avant, mais des séances arrivées depuis (import, compte) : pas de questions
        draft = json.dumps({'at': int(time.time() * 1000), 'steps': ['place', 'freq'], 'place': 'salle', 'perWeek': None, 'level': None})
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1', 'ppl_onb_draft': draft})
        page.wait_for_timeout(600)
        R.check(page.locator('.onb').count() == 0, f'{t} utilisateur avec séances : brouillon ignoré')

        # Brouillon illisible ou piégé : questions depuis le début, sans erreur
        for bad in ('{', json.dumps({'at': 0, 'steps': ['result']}), json.dumps({'at': 9e15, 'steps': ['x', '<img>'], 'place': 'lune'})):
            open_app(page, theme, extra={'ppl_welcome_seen': '1', 'ppl_onb_draft': bad})
            page.wait_for_selector('.onb', timeout=8000)
            R.check(step(page) == 'place', f'{t} brouillon invalide {bad[:30]} : 1re question ({step(page)})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_mini_visite(bench, eng, dev, theme):
    """Mini-visite de la première séance : tuée pendant, la séance revient, la bulle ne revient pas."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        d = json.loads(ppl_v2_today_json())
        d.update({'history': [], 'onboarded': True, 'tour': 'seen'})
        open_app(page, theme, json.dumps(d), extra={'ppl_welcome_seen': '1'})
        page.evaluate("data.tips = {}; save(true)")
        page.evaluate("startSession(sessionKeys(data.activeProgramme)[0])")
        page.wait_for_selector('.view.session .ex-card')
        page.wait_for_selector('.tour .tour__head', timeout=8000)
        tuer(page)
        page.wait_for_selector('.view.session .ex-card', timeout=8000)
        page.wait_for_timeout(900)
        R.check(page.locator('.tour').count() == 0, f'{t} tuée pendant la mini-visite : elle ne revient pas')
        R.check(page.evaluate('!!activeSession') and usable(page), f'{t} séance restaurée, utilisable')
        page.evaluate("activeSession = null; persistSession()")
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_questions, t_commencer_et_visite, t_sorties, t_mini_visite])
