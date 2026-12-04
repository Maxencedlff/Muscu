"""Fiche profil de l'élève dans l'app (vague B du 04/12/2026, js/features/coach-profile-ui.js) :
- coach : Mes élèves ouvert → modèle Accueil créé une fois (coach_welcome) ; fiche d'un élève → cellule « Profil » avec le
  résumé ; feuille d'édition (puces d'un toucher, textes, notes privées avec cadenas) ; « Enregistrer » → fiche au serveur ;
  bilan Accueil pas encore rempli dit sous la cellule ;
- élève : Mon coach → « Ma fiche » en lecture seule, jamais les notes privées ; fiche vide → rien ;
- serveur sans la fiche (PGRST202) : rien ne s'affiche, aucune erreur.

App iOS et Supabase simulés (tests/fake_account.py, tests/fake_checkins.py, tests/fake_profile.py), horloge figée : aucune
requête ne sort. Identifiants factices. Captures : $PPL_SCRATCH/shots/lotcoach_profil/ (clair et sombre).
Lancer : flock -w 3600 /tmp/ppl-e2e.lock env PPL_URL=http://127.0.0.1:8797/ PPL_DEVICES="iPhone 13,Pixel 7" python3 tests/test_coach_profil.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from fake_checkins import FAKE_CHECKINS
from fake_profile import FAKE_PROFILE

LOT = 'coach_profil'
R = Results(LOT)
NOW = local_ms(2026, 12, 4, 21, 30, tz=PARIS)   # vendredi soir


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, pre=''):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_CHECKINS)
    page.add_init_script(FAKE_PROFILE)
    if pre:
        page.add_init_script(pre)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", username)
    settle(page)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def setup_coach(page):
    ids = page.evaluate("""() => {
        const me = __sb.meId();
        __sb.makeCoach(me);
        const camille = __sb.addPerson({ username: 'camille', avatar: '🦊', social: false, sessions: [] });
        __sb.link(me, camille, Date.now() - 20 * 86400000);
        const leo = __sb.addPerson({ username: 'leo', avatar: '🐻', social: false, sessions: [] });
        __sb.link(me, leo, Date.now() - 2 * 86400000);
        __sb.prSet(camille, { goals: 'Sèche de 8 semaines', level: 'intermediate', days: [1, 4], minutes: 60, gear: ['gym'], injuries: 'Épaule droite' }, 'Motivée le matin');
        return { me, camille, leo };
    }""")
    page.evaluate('coachRefresh()')
    settle(page)
    return ids


def fiche(page, uid):
    page.evaluate(f"routeTo('friends'); navigate(makeRoute('coach-student', '{uid}'))")
    page.wait_for_selector('.coach-student-view [data-action="coach-profile-edit"]:not([disabled])')
    settle(page)


# ── Coach : cellule Profil, feuille d'édition, enregistrement ──────
def t_coach(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'sophie')
        ids = setup_coach(page)
        page.evaluate('__sb.pr.autoSeed = true')   # le vrai serveur crée l'Accueil de chaque coach
        # Mes élèves : modèle Accueil créé une fois par session (sans lui, rien ne part aux nouveaux élèves)
        page.evaluate("routeTo('friends'); navigate('coach-students')")
        settle(page)
        page.wait_for_function('() => !!window.__sb.pr.welcome[window.__sb.meId()]')
        R.check(page.evaluate("__sb.calls.filter(c => c[1] === 'coach_welcome').length") == 1, f'{t} coach_welcome appelé une fois')
        # Léo : Accueil envoyé, pas encore rempli
        page.evaluate("""leo => { const tpl = __sb.pr.welcome[__sb.meId()]; __sb.ckRequest(__sb.meId(), leo, { name: 'Accueil', template: tpl,
            items: __sb.ck.templates.find(x => x.id === tpl).items, sentAt: Date.now() - 86400000 }); }""", ids['leo'])
        fiche(page, ids['leo'])
        txt = page.inner_text('.coach-student-view')
        R.check('Objectifs, blessures, matériel' in txt and 'Bilan Accueil envoyé le' in txt, f'{t} Léo : fiche vide, Accueil en attente')
        fiche(page, ids['camille'])
        sub = page.inner_text('[data-action="coach-profile-edit"] .cell__sub').replace(' ', ' ')
        R.check(sub == 'Intermédiaire · 2 j/sem · 60 min · Salle', f'{t} résumé ({sub!r})')
        R.check(no_hscroll(page), f'{t} fiche : pas de défilement en largeur')
        shot(page, LOT, f'01-fiche-{t}')
        page.click('[data-action="coach-profile-edit"]')
        page.wait_for_selector('.sheet-root .cprof-form')
        settle(page)
        R.check(page.input_value('#cprofNotes') == 'Motivée le matin', f'{t} notes privées lues')
        R.check('Jamais vues par l\'élève' in page.inner_text('.cprof-form'), f'{t} cadenas des notes')
        R.check(not small_targets(page, '.cprof-chip'), f'{t} puces de 44 px {small_targets(page, ".cprof-chip")}')
        shot(page, LOT, f'02-feuille-{t}')
        page.click('.cprof-chip[data-g="days"][data-v="3"]')
        page.click('.cprof-chip[data-g="minutes"][data-v="90"]')
        R.check(page.get_attribute('.cprof-chip[data-g="minutes"][data-v="60"]', 'aria-pressed') == 'false', f'{t} une seule durée')
        page.click('.cprof-chip[data-g="gear"][data-v="dumbbells"]')
        page.fill('#cprofFood', 'Arachide')
        page.fill('#cprofNotes', 'Visio le 15')
        page.click('.sheet__btn--confirm')
        page.wait_for_selector('.sheet-root .cprof-form', state='detached')
        settle(page)
        saved = page.evaluate('id => __sb.pr.profiles[id]', ids['camille'])
        R.check(saved['data'].get('days') == [1, 3, 4] and saved['data'].get('minutes') == 90 and saved['data'].get('gear') == ['gym', 'dumbbells']
                and saved['data'].get('food') == 'Arachide' and saved['notes'] == 'Visio le 15' and saved['data'].get('goals') == 'Sèche de 8 semaines',
                f'{t} fiche enregistrée ({saved})')
        sub = page.inner_text('[data-action="coach-profile-edit"] .cell__sub').replace(' ', ' ')
        R.check(sub == 'Intermédiaire · 3 j/sem · 90 min · Salle, Haltères', f'{t} résumé mis à jour ({sub!r})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ── Élève : Ma fiche, sans les notes ───────────────────────────────
def t_eleve(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'nina')
        page.evaluate("""() => {
            const me = __sb.meId(), coach = __sb.addPerson({ username: 'max.coach', social: false, sessions: [] });
            __sb.makeCoach(coach); __sb.link(coach, me, Date.now() - 5 * 86400000);
            __sb.prSet(me, { goals: 'Courir un 10 km et garder du muscle', days: [2, 4, 6], minutes: 45, gear: ['home', 'bands'], gearNote: 'Élastiques légers' }, 'NOTE SECRÈTE');
        }""")
        page.evaluate("coachRefresh().then(() => { routeTo('friends'); navigate('coach-mine'); })")
        page.wait_for_selector('.coach-mine-view .cprof-row')
        settle(page)
        txt = page.inner_text('.coach-mine-view').replace(' ', ' ')
        R.check('Ma fiche' in txt and 'Courir un 10 km' in txt and 'mardi, jeudi et samedi · 45 min par séance' in txt and 'Maison, Élastiques · Élastiques légers' in txt,
                f'{t} Ma fiche lue')
        R.check('SECRÈTE' not in txt and 'NOTE' not in page.content(), f'{t} notes privées jamais montrées')
        R.check(page.locator('.coach-mine-view .cprof-row button, .coach-mine-view .cprof-row textarea').count() == 0, f'{t} lecture seule')
        R.check(no_hscroll(page), f'{t} pas de défilement en largeur')
        page.locator('.coach-mine-view .cprof-row').first.scroll_into_view_if_needed()
        shot(page, LOT, f'03-ma-fiche-{t}')
        # Fiche vidée par le coach : plus rien
        page.evaluate("() => { __sb.pr.profiles[__sb.meId()].data = {}; cprof.mineAt = 0; studentProfileLoad().then(render); }")
        page.wait_for_selector('.coach-mine-view .cprof-row', state='detached')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ── Serveur sans la fiche ──────────────────────────────────────────
def t_serveur_ancien(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme, pre="window.__sb && (window.__sb.fail.profile = 'missing');")
        signin(page, 'sophie')
        page.evaluate("__sb.fail.profile = 'missing'")
        ids = setup_coach(page)
        page.evaluate("routeTo('friends'); navigate('coach-students')")
        settle(page)
        page.evaluate(f"navigate(makeRoute('coach-student', '{ids['camille']}'))")
        page.wait_for_selector('.coach-student-view')
        page.wait_for_function('() => cprof.available === false')
        render_ok = page.evaluate("render(); !document.querySelector('[data-action=\"coach-profile-edit\"]')")
        R.check(render_ok, f'{t} pas de cellule Profil')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_coach, t_eleve, t_serveur_ancien])
