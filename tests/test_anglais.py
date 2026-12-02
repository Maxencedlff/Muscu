"""L'app en anglais (docs/ANGLAIS.md, vague 1) : les écrans traduits, téléphone réglé en anglais (en-US) puis en
français (fr-FR), en sombre et en clair, sur iPhone 13 (WebKit).

Écrans : Bienvenue (connexion), e-mail, questions du premier lancement, accueil, séance (série validée), repos,
feuille d'ajout d'un exercice, bilan de fin, aperçu du partage, Historique, Progrès, Programmes, programme, fiche
d'un exercice du programme, Bibliothèque, Réglages.
Vague 3 : coach (élèves, fiche d'un élève, planning, réglages coach).
Vague 2 : Nutrition, plans de nutrition, liste de courses, eau, nouveau défi, Récaps et un récap, Guide et un sujet,
fiche d'un exercice de la Bibliothèque (Comment faire), générateur de programme, abonnement, Social (compte factice).
Vérifié sur chacun :
- en anglais, aucun texte français ne reste (lettres accentuées, guillemets « », mots témoins : séance, série,
  repos, semaine…), textes à l'écran et noms lus par VoiceOver (aria-label, placeholder) ; les données de la
  personne sont des fiches de la bibliothèque (noms traduits à l'affichage), sans note ni programme tapé à la main ;
- en français, les textes d'avant (« Démarrer », « Réglages ») ;
- dans les deux langues : pas de défilement horizontal, aucun texte coupé, feuilles dans l'écran
  (contrôles de tests/test_ecrans_recents.py) ;
- <html lang> suit la langue ; Réglages › Langue › Français repasse l'app en français, Auto revient à l'anglais.
Captures : $PPL_SCRATCH/shots/lotanglais/<langue>-<thème>-NN-<écran>.png.
Lancer : PPL_URL=http://localhost:8746/ PPL_DEV="iPhone 13" python3 tests/test_anglais.py
"""
import contextlib
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from donnees_realistes import six_mois
from test_ecrans_recents import LAYOUT_JS, FIN_ANIMATIONS_JS

LOT = 'anglais'
R = Results(LOT)
NOW = local_ms(2026, 11, 5, 18, 30, tz=PARIS)
DEVICE = 'iPhone 13'
LOCALES = {'en': 'en-US', 'fr': 'fr-FR'}

# Anciens noms (alias) de donnees_realistes.py remis au nom de leur fiche : en anglais, seul un nom de fiche se traduit
CANON = {'Extension triceps poulie': 'Extension triceps poulie haute', 'Crunch câble': 'Crunch poulie'}


def donnees():
    """Six mois réalistes, réduits à ce que l'app traduit : fiches de la bibliothèque, programme intégré, sans notes ni
    programme perso (texte tapé par la personne, qui reste dans sa langue)."""
    d = six_mois(now_ms=NOW)
    d.pop('userProgrammes', None)
    d['programmes'] = {'ppl': d['programmes']['ppl']}
    d['history'] = [h for h in d['history'] if h['programme'] == 'ppl']
    for h in d['history']:
        h['notes'] = ''
        for e in h['exercises']:
            e['name'] = CANON.get(e['name'], e['name'])
    for lst in d['programmes']['ppl']['exercises'].values():
        for e in lst:
            e['name'] = CANON.get(e['name'], e['name'])
    return json.dumps(d, ensure_ascii=False, separators=(',', ':'))


# Textes français restés sur un écran en anglais : texte visible et noms VoiceOver des éléments visibles de la zone
# active (feuille ou calque ouvert, sinon l'app et la barre d'onglets). Un élément lang="fr" (« Français » du réglage
# Langue) est en français exprès.
FRENCH_LEFT_JS = r"""() => {
  // Lettres accentuées et « », petits mots français en minuscules (« Mon » d'une date anglaise n'en est pas un), mots témoins
  const FRS = [/[àâçéèêëîïôûùüÿœæÀÂÇÉÈÊËÎÏÔÛÙÜŸŒÆ«»]/, /\b(?:de|des|du|le|la|les|et|ou|pour|avec|dans|sur|une|ton|ta|tes|mon|ma|mes|vos|votre|plus|moins|tout|toutes)\b/,
    /\b(?:séances?|séries?|repos|semaines?|jours?|aujourd|hier|démarrer|terminer|programmes?|exercices?|réglages|ajouter|modifier|supprimer|annuler|enregistrer|charges?|poids|fois|encore|depuis|reprendre|suivant|passer|bibliothèque|progrès|historique|accueil|compte|aucun|aucune|pousser|tirer|jambes|haut|bas|corps|entier|pectoraux|dos|bras)\b/i];
  const FR = { test: s => FRS.some(re => re.test(s)) };
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05
      && !el.closest('[aria-hidden=true],[lang="fr"]'); };
  const modal = [...document.querySelectorAll('.ios-dialog, .sess-sheet:not(.sess-sheet--out), .sheet-root:not(.sheet-root--out), .auth, .onb, .share-preview, .share-sheet')].filter(vis).pop();
  const zones = modal ? [modal] : [document.querySelector('#app'), document.querySelector('.tabbar')].filter(Boolean);
  const out = new Set();
  for (const z of zones) {
    const walk = document.createTreeWalker(z, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.data.replace(/\s+/g, ' ').trim();
      if (s && n.parentElement && vis(n.parentElement) && !n.parentElement.closest('script,style,svg') && FR.test(s)) out.add(s.slice(0, 60));
    }
    for (const el of z.querySelectorAll('[aria-label],[placeholder],[title]')) {
      if (!vis(el)) continue;
      for (const a of ['aria-label', 'placeholder', 'title']) { const v = el.getAttribute(a); if (v && FR.test(v)) out.add(`[${a}] ${v.slice(0, 60)}`); }
    }
  }
  return [...out].slice(0, 12);
}"""


def t_anglais(bench, eng, dev, theme):
    if dev != DEVICE or eng != 'webkit':
        R.skip(f'{dev} : écrans traduits vérifiés sur {DEVICE} (WebKit)')
        return
    for lang, locale in LOCALES.items():
        parcours(bench, theme, lang, locale)


def parcours(bench, theme, lang, locale):
    t = f'{lang}-{theme}'
    n = [0]
    with bench.frozen_page(NOW, 'webkit', DEVICE, theme, locale=locale) as page:
        page.add_init_script('window.__fakeOpts = %s;' % json.dumps({}))
        page.add_init_script(FAKE_ACCOUNT)
        page.route(re.compile(r'^https?://(?!127\.0\.0\.1|localhost).*'), lambda route: route.abort())

        def ecran(nom, prep, attendre=None):
            """Ouvre un écran (prep), le contrôle (langue, mise en page) et le capture."""
            n[0] += 1
            try:
                prep()
                if attendre:
                    page.wait_for_selector(attendre, state='visible', timeout=5000)
                settle(page)
                with contextlib.suppress(Exception):
                    page.wait_for_function(FIN_ANIMATIONS_JS, timeout=3000)
            except Exception as e:
                R.check(False, f'{t} {nom} : écran inaccessible ({str(e).splitlines()[0][:120]})')
                shot(page, LOT, f'{t}-{n[0]:02d}-{nom}-ECHEC')
                return False
            page.evaluate('() => { scrollTo(0, 0); document.querySelectorAll("#app .scr").forEach(e => { e.scrollTop = 0; }); }')
            o = page.evaluate(LAYOUT_JS, {'sat': 0, 'sab': 0, 'maxw': 10_000, 'cible': 0})
            R.check(not o['hscroll'], f"{t} {nom} : pas de défilement horizontal ({o['hscroll']} px)")
            R.check(not o['coupes'], f"{t} {nom} : aucun texte coupé {o['coupes']}")
            R.check(not o['feuille'], f"{t} {nom} : feuille ou dialogue dans l'écran {o['feuille']}")
            if lang == 'en':
                reste = page.evaluate(FRENCH_LEFT_JS)
                R.check(not reste, f'{t} {nom} : aucun texte français {reste}')
            shot(page, LOT, f'{t}-{n[0]:02d}-{nom}')
            return True

        def tap(sel):
            loc = page.locator(sel).filter(visible=True).first
            try:
                loc.click(timeout=8000, no_wait_after=True)
            except Exception:
                if not loc.count():
                    raise
                loc.dispatch_event('click', timeout=3000)
            settle(page)
        onglet = lambda tab: tap(f'.tabbar [data-tab="{tab}"]')

        # ── Premier lancement : Bienvenue, e-mail, questions ──
        seed(page, theme, None)
        settle(page)
        R.check(page.evaluate('document.documentElement.lang') == lang, f'{t} <html lang="{lang}">')
        R.check(page.evaluate('LANG') == lang, f'{t} langue de l\'app : {lang}')
        ecran('bienvenue', lambda: None, '.auth__page--welcome')
        if lang == 'fr':
            R.check('Commencer sans compte' in page.inner_text('.auth'), f'{t} Bienvenue : textes d\'avant')

        def email():
            tap('.auth [data-action="auth-email"]')
        if ecran('e-mail', email, '.auth input[type="email"]'):
            page.keyboard.press('Escape')
            for sel in ('.auth [data-action="auth-back"]', '.auth [data-action="auth-close"]'):
                if page.locator(sel).filter(visible=True).count():
                    tap(sel)
                    break
        with contextlib.suppress(Exception):
            page.wait_for_selector('.auth__page--welcome', timeout=3000)
        ecran('questions', lambda: tap('[data-action="auth-skip"]'), '.onb')

        # ── L'app avec six mois de séances ──
        seed(page, theme, donnees(), extra={'ppl_welcome_seen': '1'})
        settle(page)
        ecran('accueil', lambda: None, '.view.dashboard')
        if lang == 'fr':
            R.check('Démarrer' in page.inner_text('.view.dashboard'), f'{t} accueil : « Démarrer »')

        def valider():
            tap('.view.dashboard [data-action="start-session"]')
            page.wait_for_selector('.view.session')
            page.fill('.view.session [data-action="set-reps"][data-ei="0"][data-si="0"]', '8')
            tap('.view.session [data-action="validate-set"][data-ei="0"][data-si="0"]')
        ecran('repos', valider, '.rest-mini, .sess-sheet--rest, .rest-overlay')

        def passer():
            for sel in ('.sess-sheet--rest [data-action="skip-rest"]', '.rest-mini [data-action="skip-rest"]'):
                if page.locator(sel).filter(visible=True).count():
                    tap(sel)
                    return
        passer()
        ecran('seance', lambda: None, '.view.session')
        ecran('feuille-ajout', lambda: tap('.view.session [data-action="add-session-ex"]'), '.sess-sheet--addex')
        for sel in ('.sess-sheet [data-action="sheet-done"]', '.sheet__btn--cancel'):
            if page.locator(sel).filter(visible=True).count():
                tap(sel)
                break
        page.keyboard.press('Escape')
        settle(page)

        def bilan():
            page.evaluate("""() => { activeSession.startedAt = Date.now() - 52 * 60000;
                activeSession.exercises.forEach(ex => ex.sets.forEach(s => {
                  if (s.done || s.warmup) return;
                  if (String(s.reps ?? '').trim() === '') s.reps = String(setGoal(ex, s));
                  if (String(s.weight ?? '').trim() !== '') s.done = true; }));
                persistSession(); render(); }""")
            settle(page)
            passer()
            tap('.view.session [data-action="finish-session"]')
            page.locator('.ios-dialog__btn').filter(visible=True).first.click()
        ecran('bilan', bilan, '.view.summary')
        if page.locator('.view.summary [data-action="share-story"]').count():
            if ecran('partage', lambda: tap('.view.summary [data-action="share-story"]'), '.share-preview'):
                page.keyboard.press('Escape')
                settle(page)
                for sel in ('.sheet__btn--cancel', '.sheet-root [data-action="sheet-cancel"]'):
                    if page.locator(sel).filter(visible=True).count():
                        tap(sel)
                        break
        if page.locator('[data-action="summary-done"]').count():
            page.locator('[data-action="summary-done"]').first.click()
            settle(page)

        ecran('historique', lambda: onglet('history'), '.view.history')
        ecran('progres', lambda: onglet('progress'), '.view.stats')
        ecran('programmes', lambda: onglet('program'), '.view.my-programmes')
        ecran('programme', lambda: tap('.view.my-programmes [data-action="open-my-prog"]'), '.view.programmes')

        def fiche():
            tap('.view.programmes [data-action="open-prog-session"]')
            tap('.view.editor [data-action="edit-ex"]')
        ecran('fiche-exercice', fiche, '.view.ex-edit')
        if page.locator('[data-action="cancel-ex"]').filter(visible=True).count():
            tap('[data-action="cancel-ex"]')
        onglet('program')
        if not page.locator('.view.my-programmes').count():
            onglet('program')
        ecran('bibliotheque', lambda: tap('[data-action="go-library"]'), '.view.library')

        def reglages():
            onglet('train')
            if not page.locator('.view.dashboard').count():
                onglet('train')
            tap('.view.dashboard [data-action="go-settings"]')
        ecran('reglages', reglages, '.settings-view')

        # ── Vague 2 ──
        def aller(route):
            def f():
                page.evaluate("r => { navigate(r); render(); }", route)
            return f

        def fermer():
            """Feuille ou dialogue encore ouvert : fermé, puis retour à l'accueil"""
            page.keyboard.press('Escape')
            for sel in ('.sheet__btn--cancel', '.sess-sheet [data-action="sheet-done"]', '.ios-dialog__btn'):
                if page.locator(sel).filter(visible=True).count():
                    with contextlib.suppress(Exception):
                        tap(sel)
            settle(page)
        onglet('train')
        if not page.locator('.view.dashboard').count():
            onglet('train')
        ecran('nutrition', aller('nutrition'), '.nutrition-view')
        ecran('plans-nutrition', aller('diet-plans'))
        ecran('courses', aller('diet-shop'))
        ecran('eau', aller('water-cups'))
        onglet('train')
        if not page.locator('.view.dashboard').count():
            onglet('train')
        if page.locator('.view.dashboard [data-action="defi-new"]').count():
            ecran('nouveau-defi', lambda: tap('.view.dashboard [data-action="defi-new"]'))
            fermer()
        ecran('recaps', aller('recaps'))
        if page.locator('[data-action="open-recap"]').count():
            ecran('recap', lambda: tap('[data-action="open-recap"]'))
            fermer()
        ecran('guide', aller('guide'))
        topic = page.locator('.view [data-action^="guide-"]').filter(visible=True)
        if topic.count():
            ecran('guide-sujet', lambda: topic.first.click())
        onglet('program')
        if not page.locator('.view.my-programmes').count():
            onglet('program')

        def fiche_biblio():
            tap('[data-action="go-library"]')
            page.fill('.view.library input[type="search"], .view.library input', 'Squat')
            settle(page)
            tap('.view.library [data-action="open-library-ex"]')
        ecran('comment-faire', fiche_biblio)
        ecran('generateur', aller('prog-gen'))
        ecran('abonnement', aller('paywall'))
        fermer()
        page.evaluate("""async () => {
            await accountSignInWith('apple', async () => 'add');
            await accountSaveProfile({ username: 'max' });
            await socialEnable(true);
            const me = __sb.meId();
            const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', sessions: [] });
            __sb.follow(me, lea, 'accepted');
            await socialRefresh(); await socialLoadFeed(''); render();
        }""")
        settle(page)
        ecran('social', lambda: onglet('friends'))
        ecran('profil-social', aller('social-me'))

        # ── Vague 3 : coach (élèves, fiche d'un élève, bilans, planning) ──
        page.evaluate("""async () => {
            const me = __sb.meId();
            __sb.makeCoach(me);
            const day = 86400000, ss = [];
            for (let i = 0; i < 4; i++) ss.push({ id: 'z' + i, date: Date.now() - (i + 1) * 2 * day, duration: 50 * 60000, programme: 'ppl',
              category: 'push', label: 'Push', exercises: [{ name: 'Développé couché barre', sets: [{ weight: '60', reps: '8' }] }] });
            const zoe = __sb.addPerson({ username: 'zoe', avatar: '🐼', social: false, sessions: ss });
            __sb.link(me, zoe, Date.now() - 20 * day);
            await coachRefresh(); render();
        }""")
        settle(page)
        onglet('friends')
        if page.locator('.social-seg [data-seg="students"]').count():
            tap('.social-seg [data-seg="students"]')
        ecran('coach-eleves', lambda: None, '.coach-student-row')
        if page.locator('.coach-student-row').count():
            ecran('fiche-eleve', lambda: tap('.coach-student-row'))
        ecran('coach-planning', aller('coach-planning'))
        ecran('coach-codes', aller('coach'))

        # ── Réglages › Langue : Français, puis Auto (langue du téléphone) ──
        if lang == 'en':
            reglages()
            with page.expect_navigation(timeout=8000):
                tap('.settings-view [data-action="set-lang"][data-val="fr"]')
            page.wait_for_selector('#app > *')
            settle(page)
            R.check(page.evaluate('LANG') == 'fr' and page.evaluate('document.documentElement.lang') == 'fr', f'{t} Langue › Français : app en français')
            R.check(page.evaluate("localStorage.getItem('mdlf_lang')") == 'fr', f'{t} choix gardé sur l\'appareil')
            if not page.locator('.settings-view').count():
                reglages()
            with page.expect_navigation(timeout=8000):
                tap('.settings-view [data-action="set-lang"][data-val="auto"]')
            page.wait_for_selector('#app > *')
            settle(page)
            R.check(page.evaluate('LANG') == 'en' and page.evaluate("localStorage.getItem('mdlf_lang')") is None, f'{t} Langue › Auto : langue du téléphone (anglais)')
        # Manifeste des mises à jour à chaud refusé par la route (rien ne sort) : WebKit le signale parfois en erreur
        errs = [e for e in page.errors if 'mdlf-ota' not in e and 'ota.mdlf.app' not in e]
        R.check(not errs, f'{t} aucune erreur JS {errs[:2]}')


TESTS = [t_anglais]

if __name__ == '__main__':
    run_main(R, TESTS, once=[])
