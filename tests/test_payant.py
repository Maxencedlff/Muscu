"""Abonnement (Payant V1, MODÈLE B, app iOS simulée) : l'essai gratuit de 3 mois est l'offre de
lancement d'Apple, lue chez StoreKit (« 3 mois gratuits, puis 77,77 € par an », ou le prix normal si
l'essai a déjà servi) ; sans abonnement, plus d'essai maison : mode lecture seule verrou allumé
(Historique, Progrès, profil et export restent ouverts, rien n'est supprimé) ; mentions de la règle
3.1.2 d'Apple ; achat, restauration, codes ; séance commencée avec le droit d'écrire qui s'enregistre
même si l'accès a pris fin ; compte obligatoire verrou allumé ; verrou éteint (rien ne bloque) ;
horloge de l'appareil trafiquée ; hors ligne.

L'app iOS, StoreKit et Supabase sont simulés (tests/fake_account.py + tests/fake_store.py, règles de
docs/PAYANT_V1.md) : aucune requête ne sort, aucun achat réel.
Captures : $PPL_SCRATCH/shots/lotpayant/ (chaque écran, clair et sombre).
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_payant.py (ou run_all.py payant).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from fake_store import FAKE_STORE

LOT = 'payant'
R = Results(LOT)
DAY = 86400_000
MONTHLY = 'com.mdlf.training.pro.monthly'
YEARLY = 'com.mdlf.training.pro.yearly'
# Prix volontairement inhabituels : s'ils s'affichent, ils viennent bien de StoreKit. Les clés sont
# celles du vrai module Swift (displayPrice affichable, price numérique), cf. fake_store.py
PRICES = [{'id': MONTHLY, 'displayName': 'MDLF Training mensuel', 'description': 'Mensuel',
           'displayPrice': '7,77 €', 'price': 7.77, 'currency': 'EUR',
           'period': {'unit': 'month', 'value': 1}, 'introEligible': True},
          {'id': YEARLY, 'displayName': 'MDLF Training annuel', 'description': 'Annuel',
           'displayPrice': '77,77 €', 'price': 77.77, 'currency': 'EUR',
           'period': {'unit': 'year', 'value': 1}, 'introEligible': True}]


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, ppl_v2=None, store=None, opts=None):
    """App lancée avec la coquille iOS, Supabase et StoreKit simulés. store : réglages de __st."""
    st_opts = {'paywallOn': True, 'products': PRICES, **(store or {})}
    if st_opts.get('products') == 'all':
        del st_opts['products']   # les 10 formules du faux StoreKit (tarifs du 30/10)
    page.add_init_script('window.__fakeOpts = %s; window.__stOpts = %s;'
                         % (json.dumps({'oldAccounts': True, **(opts or {})}), json.dumps(st_opts)))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_STORE)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username='max'):
    page.evaluate("""async (u) => {
        await accountSignInWith('apple', async () => 'add');
        if (u) await accountSaveProfile({ username: u });
    }""", username)
    settle(page)


def refresh_access(page):
    page.evaluate('access.loadedAt = 0; accessRefresh()')
    settle(page)


def subscribed(page, days=365, intro=False, product=YEARLY):
    """Abonnement écrit par le serveur (intro : dans l'offre de lancement d'Apple, l'essai gratuit)."""
    page.evaluate('([p, d, i]) => __st.subscribe(p, d, { intro: i })', [product, days, intro])
    refresh_access(page)


def ended(page, hours_ago):
    """L'abonnement a pris fin il y a N heures (Apple l'a fermé), à l'heure du SERVEUR."""
    page.evaluate('h => __st.endAccess(h)', hours_ago)
    refresh_access(page)


def acalls(page, fn):
    return page.evaluate('f => __st.calls.filter(c => c[0] === "access" && c[1] === f)', fn)


def store_calls(page, fn):
    return page.evaluate('f => __st.calls.filter(c => c[0] === f)', fn)


def code_sheet(page, code, ok=True):
    """Feuille du code cadeau MDLF : saisie puis Valider ; texte d'aide si la feuille reste ouverte."""
    page.wait_for_selector('#payCode')
    page.fill('#payCode', code)
    page.click('.sheet__btn--confirm')
    settle(page)
    return '' if ok else (page.inner_text('#payCodeHelp') if page.locator('#payCode').count() else '')


def toast(page):
    return toast_now(page)


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def small_targets(page, sel='#app button, .tabbar button'):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def cut_texts(page):
    """Textes coupés, hors « ... exercices » de la carte d'accueil : ce repli existe avant ce lot
    (visible sur iPhone SE même sans compte et sans bandeau), il ne vient pas de l'abonnement."""
    return page.evaluate("""() => [...document.querySelectorAll('#app *, .tabbar *')].filter(e => e.offsetParent && e.children.length === 0
        && e.textContent.trim() && !e.matches('input, textarea, svg, use, .icon *, .visually-hidden, .sr-text, .home-card__aside-more') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""")


def last_above_tabbar(page):
    page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
    settle(page)
    r = page.evaluate("""() => { const scr = document.querySelector('#app .scr'); const last = scr && [...scr.querySelectorAll('*')].filter(e => e.offsetParent).pop();
        const bar = document.querySelector('.tabbar'); if (!last || !bar || bar.hidden) return true;
        return last.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + .5; }""")
    page.evaluate('window.scrollTo(0, 0)')
    return r


def layout(page, t, name, tabbar=True):
    R.check(no_hscroll(page), f'{t} {name} : pas de défilement horizontal')
    st = small_targets(page)
    R.check(not st, f'{t} {name} : cibles de 44 pt {st}')
    ct = cut_texts(page)
    R.check(not ct, f'{t} {name} : aucun texte coupé {ct}')
    if tabbar:
        R.check(last_above_tabbar(page), f'{t} {name} : dernier élément au-dessus de la barre d\'onglets')


def banner(page):
    b = page.locator('.pay-banner')
    return b.first.inner_text().replace('\n', ' ') if b.count() else ''


def start_session(page):
    """Touche « Démarrer » sur l'accueil (ou la première séance proposée)."""
    page.evaluate("switchTab('train')")
    settle(page)
    btn = page.locator('[data-action="start-session"]').first
    btn.click()
    settle(page)


# ─────────────────────────────────────────────────────────────
#  Essai gratuit : bandeau, Réglages, et rien de bloqué
# ─────────────────────────────────────────────────────────────
def t_essai(bench, eng, dev, theme):
    """Modèle B : pas d'essai maison ; l'essai gratuit est l'offre de lancement d'Apple."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        R.check(len(acalls(page, 'my_access')) == 0, f'{t} sans compte : aucun appel d\'accès')
        R.check(banner(page) == '' and page.evaluate('canWrite()') is False, f'{t} sans compte, verrou allumé : il faut un compte')
        signin(page, username='max')
        settle(page)
        # Compte tout neuf, verrou allumé : aucun droit, aucun essai maison
        R.check(len(acalls(page, 'my_access')) >= 1, f'{t} connexion : my_access appelé')
        R.check(page.evaluate('accessStatus()') == 'none' and page.evaluate('canWrite()') is False,
                f'{t} compte neuf : pas d\'essai maison, pas de droit ({page.evaluate("accessStatus()")})')
        page.evaluate("switchTab('train')")
        settle(page)
        # Le bandeau dit ce qui bloque (abonnement nécessaire, ou séances de l'iPhone refusées par le
        # compte), jamais plus « il te reste N jours »
        R.check(('Abonnement nécessaire' in banner(page) or 'pas enregistrée' in banner(page)) and 'il te reste' not in banner(page),
                f'{t} accueil : plus de bandeau « il te reste N jours » ({banner(page)!r})')
        # Écran d'abonnement : l'offre de lancement lue chez StoreKit, et les mentions de la règle 3.1.2
        page.evaluate("navigate(makeRoute('paywall', 'offer'))")
        page.wait_for_selector('.pay-plan')
        settle(page)
        txt = page.inner_text('.pay-view')
        R.check('77,77 € par an' in txt and '7,77 € par mois' in txt and txt.count('3 mois gratuits') >= 2,
                f'{t} formules : prix et essai lus chez StoreKit ({txt[:220]!r})')
        # Règle 3.1.2(c) : le prix débité domine, l'essai est secondaire ; le texte du haut dit que
        # l'abonnement continue tout seul ; ce que donne l'abonnement est dit
        sizes = page.evaluate("""() => { const b = document.querySelector('.pay-plan');
            const px = s => parseFloat(getComputedStyle(b.querySelector(s)).fontSize);
            return [px('.pay-plan__price'), px('.pay-plan__trial')]; }""")
        R.check(sizes[0] > sizes[1], f'{t} formule : prix en gros, essai en ligne secondaire {sizes}')
        R.check('3 mois gratuits, puis l\'abonnement continue sauf si tu le résilies au moins 24 heures avant la fin de l\'essai' in txt
                and 'choisis de continuer' not in txt and 'tu l\'arrêtes' not in txt, f'{t} texte du haut exact (règle des 24 h)')
        R.check('permet d\'enregistrer des séances' in txt and 'export restent ouverts' in txt, f'{t} ce que donne l\'abonnement')
        R.check('Essai gratuit de 3 mois, puis 7,77 € par mois ou 77,77 € par an' in txt
                and 'renouvelle automatiquement pour la même période' in txt and 'au même prix' not in txt
                and 'sauf si tu le résilies au moins 24 heures avant la fin de l\'essai' in txt and 'résilier à tout moment' in txt
                and 'Conditions d\'utilisation' in txt and 'Confidentialité' in txt,
                f'{t} mentions 3.1.2 : durée, prix après l\'essai, renouvellement, résiliation, liens')
        R.check('Un seul essai gratuit par identifiant Apple' in txt, f'{t} un essai par identifiant Apple : dit')
        layout(page, t, 'écran d\'abonnement avec essai')
        shot(page, LOT, f'2-abonnement-{t}')
        # Achat : Apple donne l'essai (offre de lancement), le serveur écrit un abonnement actif
        page.click(f'[data-action="pay-buy"][data-id="{YEARLY}"]')
        settle(page)
        R.check(page.evaluate('accessStatus()') == 'active' and page.evaluate('canWrite()') is True
                and page.evaluate('access.state.intro_offer') is True, f'{t} essai d\'Apple : abonnement actif, offre en cours')
        page.evaluate("navigate('subscription')")
        page.wait_for_selector('.pay-settings-view')
        settle(page)
        txt = page.inner_text('.pay-settings-view')
        R.check('Essai gratuit jusqu\'au' in txt and 'puis 77,77 € par an' in txt,
                f'{t} Réglages : « Essai gratuit jusqu\'au <date>, puis <prix> » ({txt[:200]!r})')
        R.check('Restaurer mes achats' in txt and 'J\'ai un code' in txt and 'J\'ai un code d\'offre Apple' in txt,
                f'{t} Abonnement : restaurer et les deux sortes de codes')
        layout(page, t, 'Réglages › Abonnement en essai')
        shot(page, LOT, f'1-reglages-essai-{t}')
        page.evaluate("switchTab('train')")
        settle(page)
        R.check(banner(page) == '', f'{t} en essai : aucun bandeau ({banner(page)!r})')
        start_session(page)
        R.check(page.evaluate('!!activeSession'), f'{t} en essai : séance démarrée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Essai déjà utilisé sur cet identifiant Apple : StoreKit ne propose plus l'offre, prix normal
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'introEligible': False})
        signin(page, username='max')
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        page.wait_for_selector('.pay-plan')
        settle(page)
        txt = page.inner_text('.pay-view')
        R.check('gratuit' not in txt.split('Restaurer')[0].lower().replace('essai gratuit', '') and '77,77 €' in txt
                and 'Essai gratuit de' not in txt, f'{t} sans droit à l\'essai : prix normal, aucun essai promis ({txt[:200]!r})')
        R.check('77,77 € par an selon la formule' in txt.replace('7,77 € par mois ou ', ''), f'{t} sans essai : mentions de prix et période')
        shot(page, LOT, f'2b-abonnement-sans-essai-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ─────────────────────────────────────────────────────────────
#  Fin d'essai : mode lecture seule sur tous les points d'écriture
# ─────────────────────────────────────────────────────────────

def t_lecture_seule(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        refresh_access(page)
        R.check(page.evaluate('accessStatus()') == 'none' and page.evaluate('canWrite()') is False,
                f'{t} sans abonnement : pas le droit d\'écrire')
        page.evaluate("switchTab('train')")
        settle(page)
        R.check('Abonnement nécessaire' in banner(page) or 'pas enregistrée' in banner(page), f'{t} accueil : bandeau du mode lecture seule ({banner(page)!r})')
        layout(page, t, 'accueil après l\'essai')
        shot(page, LOT, f'3-fin-essai-accueil-{t}')
        # 1. Démarrer une séance : l'abonnement est proposé, aucune séance démarrée
        start_session(page)
        R.check(page.evaluate("currentView()") == 'paywall' and page.evaluate('!activeSession'),
                f'{t} démarrer : écran de fin d\'essai, aucune séance ({page.evaluate("currentView()")})')
        R.check('Abonnement nécessaire' in page.inner_text('.pay-view'), f'{t} écran d\'abonnement')
        layout(page, t, 'fin d\'essai')
        shot(page, LOT, f'4-fin-essai-{t}')
        page.evaluate("routeTo('dashboard')")
        settle(page)
        # 2. Ajouter une séance passée
        page.evaluate("handleAction(null, document.createElement('div'), 'go-add-session'); null")   # sans await
        settle(page)
        R.check(page.evaluate("currentView()") == 'paywall', f'{t} séance passée : abonnement proposé')
        page.evaluate("routeTo('dashboard')")
        settle(page)
        # 3. Modifier une séance de l'historique
        sid = page.evaluate('data.history[0].id')
        before = page.evaluate('data.history.length')
        page.evaluate("""id => { const el = document.createElement('div'); el.dataset.id = id;
            handleAction(null, el, 'edit-session'); }""", sid)   # l'action ne rend rien : jamais d'attente
        settle(page)
        R.check(page.evaluate("currentView()") == 'paywall', f'{t} modifier : abonnement proposé')
        R.check(page.evaluate('data.history.length') == before, f'{t} rien n\'est supprimé de l\'historique')
        page.evaluate("routeTo('dashboard')")
        settle(page)
        # 4. Enregistrer une séance en cours commencée SANS le droit d'écrire : la séance reste en cours
        page.evaluate("""() => { startSession(firstSession()); validateSet(0, 0); }""")
        R.check(page.evaluate('activeSession.writeOk') is False, f'{t} séance commencée sans droit : notée')
        settle(page)
        done = page.evaluate('activeSession.exercises[0].sets.filter(s => s.done).length')
        # Sans await : « Terminer » ouvre une feuille, la promesse n'est tenue qu'après le choix
        page.evaluate("handleAction(null, document.createElement('div'), 'finish-session'); null")
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Enregistrer')
        settle(page)
        R.check(page.evaluate("currentView()") == 'paywall', f'{t} enregistrer : abonnement proposé')
        R.check(page.evaluate('!!activeSession') and page.evaluate('activeSession.exercises[0].sets.filter(s => s.done).length') == done,
                f'{t} enregistrer refusé : la séance en cours est intacte')
        R.check(page.evaluate('data.history.length') == before, f'{t} enregistrer refusé : rien d\'ajouté ni de perdu')
        # 5. Historique, Progrès, profil et export restent ouverts
        page.evaluate("switchTab('history')")
        settle(page)
        R.check(page.evaluate("currentView()") == 'history' and page.locator('[data-action="open-history"]').count() > 0,
                f'{t} lecture seule : Historique ouvert')
        shot(page, LOT, f'5-historique-ouvert-{t}')
        page.evaluate("switchTab('progress')")
        settle(page)
        R.check(page.evaluate("currentView()") == 'stats', f'{t} lecture seule : Progrès ouvert')
        page.evaluate("navigate('account')")
        settle(page)
        R.check(page.evaluate("currentView()") == 'account', f'{t} lecture seule : profil ouvert')
        exported = page.evaluate("""async () => { const before = location.href;
            const ok = await exportData('dark'); return [ok, currentView()]; }""")
        R.check(exported[0] is not False and exported[1] != 'paywall', f'{t} lecture seule : export possible {exported}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ─────────────────────────────────────────────────────────────
#  Achat, restauration, code d'offre
# ─────────────────────────────────────────────────────────────
def t_achat(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        refresh_access(page)
        # Achat annulé : rien ne change
        page.evaluate("__st.fail.purchase = 'cancel'")
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        page.wait_for_selector('.pay-plan')
        settle(page)
        page.click(f'[data-action="pay-buy"][data-id="{MONTHLY}"]')
        settle(page)
        R.check(page.evaluate('canWrite()') is False and page.evaluate('accessStatus()') == 'none'
                and page.evaluate("__st.ents[__sb.meId()].product_id") is None,
                f'{t} achat annulé : aucun droit donné')
        R.check(len(store_calls(page, 'finish')) == 0, f'{t} achat annulé : aucune transaction terminée')
        # Achat accepté : JWS vérifié par le serveur, droit écrit, transaction terminée APRÈS
        page.evaluate("__st.fail.purchase = null")
        page.click(f'[data-action="pay-buy"][data-id="{YEARLY}"]')
        settle(page)
        R.check(len(page.evaluate('__st.calls.filter(c => c[0] === "verify")')) == 1, f'{t} achat : verify-purchase appelé')
        R.check(page.evaluate("__st.ents[__sb.meId()].status") == 'active'
                and page.evaluate("__st.ents[__sb.meId()].product_id") == YEARLY, f'{t} achat : droit écrit par le serveur')
        R.check(page.evaluate('canWrite()') is True and page.evaluate('accessStatus()') == 'active', f'{t} achat : accès rendu')
        R.check(len(store_calls(page, 'finish')) == 1 and page.evaluate('__st.open.length') == 0,
                f'{t} achat : transaction terminée chez Apple après l\'accord du serveur')
        page.evaluate("switchTab('train')")
        settle(page)
        R.check(banner(page) == '', f'{t} abonné : plus de bandeau ({banner(page)!r})')
        start_session(page)
        R.check(page.evaluate('!!activeSession'), f'{t} abonné : séance démarrée')
        page.evaluate("endSession(); navigate('subscription')")
        page.wait_for_selector('.pay-settings-view')
        txt = page.inner_text('.pay-settings-view')
        R.check('Essai gratuit' in txt and 'Essai gratuit jusqu\'au' in txt and 'Gérer chez Apple' in txt,
                f'{t} Abonnement : état abonné et gestion chez Apple ({txt[:120]!r})')
        layout(page, t, 'Abonnement actif')
        shot(page, LOT, f'6-abonne-{t}')
        # Supprimer son compte avec un abonnement en cours : Apple continue de facturer, on le dit et on
        # mène à « Gérer chez Apple » avant toute suppression
        page.evaluate("navigate('account')")
        page.wait_for_selector('[data-action="account-delete"]')
        page.click('[data-action="account-delete"]')
        page.wait_for_selector('.ios-dialog')
        dlg = page.inner_text('.ios-dialog')
        R.check('Apple continuera de le facturer' in dlg and 'Gérer chez Apple' in dlg and 'Supprimer mon compte' in dlg,
                f'{t} suppression avec abonnement : facturation et gestion chez Apple ({dlg[:160]!r})')
        shot(page, LOT, f'6b-suppression-abonne-{t}')
        page.evaluate("() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; }")
        tap_dialog(page, 'Gérer chez Apple')
        settle(page)
        R.check(page.evaluate('window.__opened') == ['https://apps.apple.com/account/subscriptions'] and page.evaluate('!!account.user'),
                f'{t} « Gérer chez Apple » : réglages d\'abonnement ouverts, compte intact')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Restauration sur un nouvel iPhone : l'achat est chez Apple, pas sur l'appareil
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        refresh_access(page)
        # L'abonnement est chez Apple (nouvel iPhone), pas encore sur le serveur
        page.evaluate("""() => { __st.owned = { productId: 'com.mdlf.training.pro.monthly', originalId: 'apple-99',
            transactionId: 'tx-99', expiresAt: Date.now() + 20 * 86400000 }; }""")
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        page.wait_for_selector('[data-action="pay-restore"]')
        page.click('[data-action="pay-restore"]')
        settle(page)
        R.check(page.evaluate('canWrite()') is True, f'{t} restauration : accès rendu')
        R.check(len(store_calls(page, 'restore')) == 1 and len(store_calls(page, 'finish')) == 1,
                f'{t} restauration : le droit envoyé puis terminé ({store_calls(page, "finish")})')
        R.check(len(page.evaluate('__st.calls.filter(c => c[0] === "verify")')) == 1,
                f'{t} restauration : un appel de vérification')
        # Rien à restaurer : message clair, aucun droit inventé
        page.evaluate("""() => { __st.owned = null; __st.ents[__sb.meId()] = { status: 'none', gift: false, gift_until: null,
            expires_at: null, product_id: null, original_transaction_id: null, intro: false, ended: null }; }""")
        refresh_access(page)
        page.click('[data-action="pay-restore"]')
        settle(page)
        R.check('restaurer' in toast(page).lower() or 'Aucun achat' in toast(page), f'{t} rien à restaurer : message ({toast(page)!r})')
        R.check(page.evaluate('canWrite()') is False, f'{t} rien à restaurer : aucun droit inventé')
        # Transaction déjà rattachée à un autre compte : refusée
        page.evaluate("""() => { __st.taken['apple-77'] = 'un-autre-compte';
            __st.owned = { productId: 'com.mdlf.training.pro.monthly', originalId: 'apple-77', transactionId: 'tx-77', expiresAt: Date.now() + 20 * 86400000 }; }""")
        page.click('[data-action="pay-restore"]')
        settle(page)
        dlg = page.inner_text('.ios-dialog') if page.locator('.ios-dialog').count() else ''
        R.check('autre compte' in dlg and 'Voir le compte' in dlg,
                f'{t} transaction prise : refus expliqué avec une action ({dlg[:120]!r})')
        R.check(page.evaluate('canWrite()') is False, f'{t} transaction prise : aucun accès')
        shot(page, LOT, f'7-restauration-refusee-{t}')
        tap_dialog(page, 'Plus tard')
        # La même transaction n'est pas réenvoyée à Apple : elle reste ouverte mais le quota est épargné
        before = len(page.evaluate('__st.calls.filter(c => c[0] === "verify")'))
        page.click('[data-action="pay-restore"]')
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Plus tard')
        R.check(len(page.evaluate('__st.calls.filter(c => c[0] === "verify")')) == before,
                f'{t} transaction prise : plus jamais réenvoyée sur ce compte')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Code cadeau MDLF : saisi dans le navigateur seulement (règle 3.1.1 d'Apple, règle Paiements de Google Play :
    # giftCodeInApp). Ni l'app iOS ni l'app Android ne montrent le champ ; sa feuille est essayée ici dans la coquille
    # Android avec giftCodeInApp forcé, comme dans le navigateur (le faux serveur des comptes demande une coquille)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), opts={'platform': 'android'})
        page.evaluate("async () => { await accountSignInWith('google', async () => 'add'); await accountSaveProfile({ username: 'max' }); }")   # pas d'Apple sur Android
        settle(page)
        refresh_access(page)
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        settle(page)
        R.check(page.locator('[data-action="pay-code"]').count() == 0, f'{t} Android : pas de « J\'ai un code » (règle Paiements de Google Play)')
        page.evaluate("navigate('subscription')")
        settle(page)
        R.check(page.locator('[data-action="pay-code"]').count() == 0, f'{t} Android : Réglages › Abonnement sans « J\'ai un code »')
        # Comme dans le navigateur : champ permis, et verrou appliqué (Native.store.soon faux hors Android)
        page.evaluate("giftCodeInApp = () => true; Native.store.soon = false; navigate('settings')")
        settle(page)
        page.evaluate("__st.addCode('K7M2QX9PR4TD', { kind: 'days', days: 30 }); "
                      "__st.addCode('VTEK7M2QX9PR', { kind: 'lifetime' }); "
                      "__st.addCode('ZPREK7M2QX94', { kind: 'days', days: 30, expires: Date.now() - 1000 }); null")
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        page.wait_for_selector('[data-action="pay-code"]')
        # Code mal formé : refusé sur l'appareil, aucun essai brûlé côté serveur
        page.click('[data-action="pay-code"]')
        R.check(code_sheet(page, 'abc', ok=False).startswith('Code non valide'), f'{t} code mal formé : erreur dans la feuille')
        R.check(len(acalls(page, 'redeem_gift_code')) == 0, f'{t} code mal formé : rien n\'est envoyé au serveur')
        # Code inconnu, puis expiré : refus du serveur, SANS exception, saisie gardée
        help_ = code_sheet(page, 'ZZZZZZZZZZZZ', ok=False)
        R.check('existe pas' in help_ and page.input_value('#payCode') == 'ZZZZZZZZZZZZ',
                f'{t} code inconnu : refus expliqué, saisie gardée ({help_!r})')
        help_ = code_sheet(page, 'ZPREK7M2QX94', ok=False)
        R.check('expiré' in help_, f'{t} code expiré : refus expliqué ({help_!r})')
        R.check(page.evaluate('canWrite()') is False, f'{t} codes refusés : aucun accès donné')
        shot(page, LOT, f'8-code-refuse-{t}')
        # Bon code, saisi avec des espaces et des minuscules
        code_sheet(page, 'k7m2 qx9p-r4td')
        settle(page)
        R.check(page.evaluate('canWrite()') is True and page.evaluate('accessStatus()') == 'gift',
                f'{t} code cadeau : jours offerts, accès rendu')
        R.check('Code accepté' in toast(page), f'{t} code cadeau : message ({toast(page)!r})')
        # Le même code deux fois : refusé, l'accès reste
        page.click('[data-action="pay-code"]')
        help_ = code_sheet(page, 'K7M2QX9PR4TD', ok=False)
        R.check('déjà utilisé' in help_, f'{t} même code deux fois : refusé ({help_!r})')
        page.click('.sheet__btn--cancel')
        settle(page)
        # Code à vie
        page.click('[data-action="pay-code"]')
        code_sheet(page, 'VTEK7M2QX9PR')
        settle(page)
        R.check(page.evaluate("__st.ents[__sb.meId()].gift") is True and page.evaluate('accessStatus()') == 'gift',
                f'{t} code à vie : accès offert')
        R.check(page.evaluate('accessUntil()') is None, f'{t} code à vie : aucune date de fin')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # SB-447 (chasse du 10/12, piège tue) : l'app ou l'onglet tué pendant la saisie du code (aller le copier dans Mail)
    # jetait la saisie. Brouillon gardé à chaque frappe, rendu à la réouverture de la feuille, jeté à la fermeture.
    gift_on = "giftCodeInApp = () => true; Native.store.soon = false; navigate(makeRoute('paywall', 'end'))"
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), opts={'platform': 'android'})
        page.evaluate(gift_on)
        page.wait_for_selector('[data-action="pay-code"]')
        page.click('[data-action="pay-code"]')
        page.wait_for_selector('#payCode')
        page.fill('#payCode', 'VTEK 7M2Q')
        page.reload()
        page.wait_for_selector('#app > *')
        settle(page)
        page.evaluate(gift_on)
        page.wait_for_selector('[data-action="pay-code"]')
        page.click('[data-action="pay-code"]')
        page.wait_for_selector('#payCode')
        R.check(page.input_value('#payCode') == 'VTEK 7M2Q', f'{t} app tuée pendant la saisie du code : saisie rendue ({page.input_value("#payCode")!r})')
        page.click('.sheet__btn--cancel')
        settle(page)
        R.check(ls(page, 'mdlf_draft_gift_code') is None, f'{t} feuille fermée : brouillon du code jeté')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # App iOS : aucun champ de code maison (règle 3.1.1), seul le code d'offre d'Apple ; un code cadeau
    # utilisé ailleurs (navigateur, Android) donne un accès lié au compte, lu ici comme tout autre droit
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        refresh_access(page)
        page.evaluate("__st.addCode('VTEK7M2QX9PR', { kind: 'lifetime' }); null")
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        page.wait_for_selector('[data-action="pay-apple-code"]')
        R.check(page.locator('[data-action="pay-code"]').count() == 0, f'{t} iOS : pas de « J\'ai un code » sur l\'écran d\'abonnement')
        foot = page.inner_text('.pay-view')
        R.check('code MDLF' not in foot and 'code d\'offre Apple' in foot, f'{t} iOS : la note ne parle que du code d\'offre Apple')
        page.evaluate("navigate('subscription')")
        settle(page)
        R.check(page.locator('[data-action="pay-code"]').count() == 0 and page.locator('[data-action="pay-apple-code"]').count() == 1,
                f'{t} iOS : Réglages › Abonnement sans « J\'ai un code », avec le code d\'offre Apple')
        R.check(page.evaluate("guideTopic('abonnement-gerer').steps.join(' ')").find("[J'ai un code]") < 0,
                f'{t} iOS : le guide ne décrit plus le code MDLF')
        # Code utilisé ailleurs (même compte) : l'app iOS lit l'accès à vie
        R.check(page.evaluate("accessRedeemGiftCode('VTEK7M2QX9PR').then(r => r.ok)") is True, f'{t} code utilisé hors iOS : accepté par le serveur')
        refresh_access(page)
        R.check(page.evaluate("__st.ents[__sb.meId()].gift") is True and page.evaluate('accessStatus()') == 'gift',
                f'{t} code à vie : accès offert')
        R.check(page.evaluate('accessUntil()') is None, f'{t} code à vie : aucune date de fin')
        # Code d'offre Apple : sa propre fenêtre, la transaction arrive par l'écouteur
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        page.wait_for_selector('[data-action="pay-apple-code"]')
        page.click('[data-action="pay-apple-code"]')
        settle(page)
        R.check(len(store_calls(page, 'redeemCode')) == 1, f'{t} code Apple : feuille d\'Apple ouverte')
        R.check('Apple' in toast(page), f'{t} code Apple : message clair ({toast(page)!r})')
        # Feuille d'Apple fermée : ni succès ni erreur
        page.evaluate("document.querySelectorAll('.toast').forEach(e => e.remove()); __st.fail.redeem = 'cancel'")
        page.click('[data-action="pay-apple-code"]')
        settle(page)
        R.check(toast(page) == '', f'{t} feuille de codes fermée : aucun message ({toast(page)!r})')
        page.evaluate("__st.fail.redeem = null")
        # SB-448 (chasse du 10/12, piège double) : deux touchers rapides demandaient deux fois la feuille d'Apple
        before = len(store_calls(page, 'redeemCode'))
        page.evaluate("(() => { const b = document.querySelector('[data-action=\"pay-apple-code\"]'); b.click(); b.click(); })()")
        settle(page)
        R.check(len(store_calls(page, 'redeemCode')) == before + 1, f'{t} code Apple, double toucher : une seule feuille d\'Apple')
        page.evaluate("document.querySelectorAll('.toast').forEach(e => e.remove())")
        # Apple annonce la transaction du code d'offre utilisé (écouteur Transaction.updates) :
        # l'abonnement est écrit par le serveur, mais l'accès à vie du code cadeau passe devant
        # (ordre des statuts : gift > active > coach_team > expired > none)
        page.evaluate("__st.emitTransaction('com.mdlf.training.pro.yearly')")
        settle(page)
        R.check(page.evaluate("__st.ents[__sb.meId()].status") == 'active' and page.evaluate('canWrite()') is True,
                f'{t} code d\'offre : abonnement écrit par le serveur, accès ouvert')
        R.check(page.evaluate('accessStatus()') == 'gift', f'{t} accès à vie prioritaire sur l\'abonnement')
        R.check(len(store_calls(page, 'finish')) == 1, f'{t} code d\'offre : transaction terminée')
        # L'ancien « Accès offert » d'Apple n'existe plus : refusé (produit inconnu) et terminé
        n = len(store_calls(page, 'finish'))
        page.evaluate("__st.emitTransaction('com.mdlf.training.access.gift', { expiresAt: null })")
        settle(page)
        R.check(len(store_calls(page, 'finish')) == n + 1 and page.evaluate("__st.ents[__sb.meId()].product_id") != 'com.mdlf.training.access.gift',
                f'{t} ancien accès offert : refusé, transaction terminée')
        # Une transaction d'une autre app est refusée et terminée pour ne pas revenir
        n = len(store_calls(page, 'finish'))
        page.evaluate("__st.emitTransaction('com.mdlf.training.pro.monthly', { bundleId: 'com.autre.app' })")
        settle(page)
        R.check(len(store_calls(page, 'finish')) == n + 1 and page.evaluate('__st.open.length') == 0,
                f'{t} autre app : transaction refusée et terminée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ─────────────────────────────────────────────────────────────
#  Verrou éteint, horloge de l'appareil, hors ligne, navigateur
# ─────────────────────────────────────────────────────────────
def t_achats_bloques(bench, eng, dev, theme):
    """Temps d'écran : les achats sont bloqués sur l'iPhone, l'écran ne propose rien à acheter."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'canMakePayments': False})
        signin(page, username='max')
        refresh_access(page)
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        settle(page)
        txt = page.inner_text('.pay-view')
        R.check(page.locator('.pay-plan').count() == 0 and 'bloqués sur cet iPhone' in txt,
                f'{t} achats bloqués : aucune formule, message clair ({txt[:140]!r})')
        R.check('Temps d\'écran' in txt, f'{t} achats bloqués : on dit où regarder')
        R.check(page.locator('[data-action="pay-restore"]').count() == 1
                and page.locator('[data-action="pay-apple-code"]').count() == 1
                and page.locator('[data-action="pay-code"]').count() == 0,
                f'{t} achats bloqués : restauration et code d\'offre Apple encore possibles, pas de code maison (3.1.1)')
        layout(page, t, 'achats bloqués')
        shot(page, LOT, f'13-achats-bloques-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_rattrapage(bench, eng, dev, theme):
    """Achat déjà chez Apple mais inconnu du serveur : rattrapé au lancement, sans rien demander."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        refresh_access(page)
        R.check(page.evaluate('canWrite()') is False, f'{t} sans abonnement : bloqué')
        # L'abonnement existe chez Apple (achat perdu par le réseau, nouvel iPhone) mais pas au serveur
        page.evaluate("""() => { __st.owned = { productId: 'com.mdlf.training.pro.yearly', originalId: 'apple-50',
            transactionId: 'tx-50', expiresAt: Date.now() + 300 * 86400000 }; }""")
        before = len(store_calls(page, 'restore'))
        page.evaluate('accessBoot()')
        settle(page)
        R.check(page.evaluate('canWrite()') is True and page.evaluate('accessStatus()') == 'active',
                f'{t} rattrapage : accès rendu au lancement')
        R.check(len(store_calls(page, 'current')) >= 1 and len(store_calls(page, 'restore')) == before,
                f'{t} rattrapage : current() lu, sans demander le mot de passe Apple')
        R.check(len(store_calls(page, 'finish')) == 1, f'{t} rattrapage : transaction terminée')
        # Déjà rattrapé : on ne relit plus rien
        n = len(store_calls(page, 'current'))
        page.evaluate('accessBoot()')
        settle(page)
        R.check(len(store_calls(page, 'current')) == n, f'{t} rien à rattraper : aucun appel de plus')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_verrou_serveur(bench, eng, dev, theme):
    """Le serveur refuse l'enregistrement d'une séance nouvelle (paywall_locked) : rien n'est perdu,
    ce n'est pas une erreur de synchro, et le reste de la synchro continue."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        # D'abord abonné : tout passe, les séances arrivent sur le compte
        subscribed(page, 30)
        page.evaluate('syncNow()')
        settle(page)
        on_server = page.evaluate('(__sb.upserted || []).length')
        R.check(on_server > 0 and page.evaluate('account.error') is None, f'{t} abonné : séances sauvegardées')
        R.check(page.evaluate('accountLockedCount()') == 0, f'{t} abonné : rien de refusé')
        # Abonnement fini depuis 2 jours (au-delà de la grâce) : une séance nouvelle est refusée
        ended(page, 48)
        before = page.evaluate('data.history.length')
        page.evaluate("""() => { data.history.unshift({ id: 'apres-essai', programme: 'ppl', category: 'push',
            date: Date.now(), duration: 3000000, notes: '', exercises: [{ name: 'Dips', sets: [{ weight: '', reps: '12' }] }] });
            data.unit = 'kg'; data.defaultRest = 95; save(); }""")
        page.evaluate('syncNow()')
        settle(page)
        R.check(len(page.evaluate('__st.calls.filter(c => c[0] === "locked")')) >= 1, f'{t} verrou : le serveur a refusé la séance')
        # Rien n'est perdu, rien n'est marqué envoyé, et ce n'est PAS une erreur de synchro
        R.check(page.evaluate('data.history.length') == before + 1
                and page.evaluate("!!data.history.find(h => h.id === 'apres-essai')"),
                f'{t} verrou : la séance reste sur l\'iPhone')
        R.check(page.evaluate('account.error') is None, f'{t} verrou : aucune erreur de synchro ({page.evaluate("account.error")!r})')
        R.check(page.evaluate("JSON.parse(localStorage.getItem('mdlf_sync_' + account.user.id)).pushed['apres-essai']") is None,
                f'{t} verrou : la séance refusée n\'est pas marquée sauvegardée')
        R.check(page.evaluate('accountLockedCount()') == 1, f'{t} verrou : une séance en attente')
        # Le reste de la synchro passe quand même : le profil (unité, repos, programmes) est parti
        R.check(page.evaluate("__sb.calls.filter(c => c[0] === 'db' && c[1] === 'profiles' && ['insert', 'upsert'].includes(c[2])).length") >= 1,
                f'{t} verrou : le profil est sauvegardé malgré la séance refusée')
        # Les séances d'avant restent sur le compte, une correction de l'une d'elles passe encore
        page.evaluate("data.history.find(h => h.id !== 'apres-essai').notes = 'corrigée'; save()")
        n_locked = len(page.evaluate('__st.calls.filter(c => c[0] === "locked")'))
        page.evaluate('syncNow()')
        settle(page)
        R.check(page.evaluate("(__sb.upserted || []).some(r => r.data && r.data.notes === 'corrigée')"),
                f'{t} verrou : une correction d\'une séance déjà sur le compte passe')
        R.check(len(page.evaluate('__st.calls.filter(c => c[0] === "locked")')) == n_locked,
                f'{t} verrou : la séance refusée n\'est pas renvoyée en boucle')
        # L'accueil propose l'abonnement et dit ce qui n'est pas sauvegardé
        page.evaluate("switchTab('train')")
        settle(page)
        R.check('pas enregistrée' in banner(page), f'{t} verrou : l\'accueil le dit ({banner(page)!r})')
        layout(page, t, 'séance refusée par le compte')
        shot(page, LOT, f'14-verrou-serveur-{t}')
        page.click('.pay-banner')
        settle(page)
        R.check(page.evaluate("currentView()") == 'paywall', f'{t} verrou : le bandeau mène à l\'abonnement')
        # Accès rendu par un code cadeau (saisi hors de l'app iOS, règle 3.1.1 : même appel au serveur) :
        # la séance refusée repart toute seule
        page.evaluate("__st.addCode('K7M2QX9PR4TD', { kind: 'days', days: 30 }); null")
        R.check(page.evaluate("accessRedeemGiftCode('K7M2QX9PR4TD').then(r => r.ok)") is True, f'{t} code cadeau accepté par le serveur')
        settle(page)
        R.check(page.evaluate('canWrite()') is True, f'{t} code accepté : droit rendu')
        R.check(page.evaluate("(__sb.upserted || []).some(r => r.id === 'apres-essai')"),
                f'{t} droit rendu : la séance gardée part toute seule')
        R.check(page.evaluate('accountLockedCount()') == 0, f'{t} droit rendu : plus rien en attente')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_verrou_eteint(bench, eng, dev, theme):
    t = tag(dev, theme)
    # Sans compte, verrou éteint : RIEN ne change (règle 2), la séance démarre et s'enregistre
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'paywallOn': False})
        settle(page)
        R.check(page.evaluate('access.anon') is False and page.evaluate('canWrite()') is True,
                f'{t} sans compte, verrou éteint : rien ne bloque')
        page.evaluate("switchTab('train')")
        settle(page)
        start_session(page)
        R.check(page.evaluate('!!activeSession') and page.locator('.auth').count() == 0,
                f'{t} sans compte, verrou éteint : séance démarrée sans invitation')
        before = page.evaluate('data.history.length')
        page.evaluate('validateSet(0, 0)')
        settle(page)
        page.evaluate("handleAction(null, document.createElement('div'), 'finish-session'); null")
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Enregistrer')
        settle(page)
        R.check(page.evaluate('data.history.length') == before + 1 and page.locator('.auth').count() == 0,
                f'{t} sans compte, verrou éteint : séance enregistrée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'paywallOn': False})
        signin(page, username='max')
        R.check(page.evaluate('accessStatus()') == 'none', f'{t} verrou éteint : aucun abonnement')
        R.check(page.evaluate('canWrite()') is True and page.evaluate('paywallOn()') is False,
                f'{t} verrou éteint : rien ne bloque')
        page.evaluate("switchTab('train')")
        settle(page)
        R.check(banner(page) == '', f'{t} verrou éteint : aucun bandeau ({banner(page)!r})')
        start_session(page)
        R.check(page.evaluate('!!activeSession') and page.evaluate("currentView()") == 'session',
                f'{t} verrou éteint : séance démarrée')
        # Enregistrer la séance : elle part dans l'historique comme avant
        before = page.evaluate('data.history.length')
        page.evaluate('validateSet(0, 0)')
        settle(page)
        page.evaluate("handleAction(null, document.createElement('div'), 'finish-session'); null")   # sans await
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Enregistrer')
        settle(page)
        R.check(page.evaluate('data.history.length') == before + 1, f'{t} verrou éteint : séance enregistrée')
        # Séance passée et modification : rien ne demande d'abonnement
        page.evaluate("routeTo('dashboard'); handleAction(null, document.createElement('div'), 'go-add-session'); null")
        settle(page)
        R.check(page.evaluate("currentView()") == 'add-session', f'{t} verrou éteint : séance passée ouverte')
        # L'horloge de l'appareil avancée ne change rien non plus
        page.evaluate('__st.deviceShift = 400 * 86400000')
        refresh_access(page)
        R.check(page.evaluate('canWrite()') is True, f'{t} verrou éteint, horloge avancée : rien ne bloque')
        # App iOS, verrou éteint (1.0 sans abonnement, 01/12/2026) : ni Réglages › Abonnement, ni « Formules », rien
        # qui parle d'achat ; une ligne neutre seulement (t_ios_sans_achat : coach, guide, retour quand le verrou s'allume)
        page.evaluate("routeTo('settings')")
        page.wait_for_selector('.pay-launch-cell')
        R.check(page.locator('[data-action="access-open-settings"]').count() == 0
                and page.inner_text('.pay-launch-cell').strip() == 'Accès complet pendant le lancement',
                f'{t} verrou éteint : Réglages sans ligne Abonnement, ligne neutre « Accès complet pendant le lancement »')
        R.check(not page.locator('.pay-launch-cell button, .pay-launch-cell a').count(), f'{t} ligne neutre : aucun lien')
        layout(page, t, 'Réglages verrou éteint')
        for route in ("makeRoute('paywall', 'offer')", "'subscription'"):
            page.evaluate(f"navigate({route})")
            settle(page)
            txt = page.inner_text('#app')
            R.check(page.locator('[data-action="pay-restore"], [data-action="pay-apple-code"], [data-action="pay-manage"], .pay-plan').count() == 0
                    and 'deviendra' not in txt and '€' not in txt and len(store_calls(page, 'purchase')) == 0,
                    f'{t} verrou éteint, lien direct {route} : rien à acheter ni à restaurer ({txt[:120]!r})')
        shot(page, LOT, f'12-verrou-eteint-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


PURCHASE_SEL = ('[data-action="access-open-settings"], [data-action="pay-open"], [data-action="pay-restore"], '
                '[data-action="pay-apple-code"], [data-action="pay-manage"], .pay-plan')
PURCHASE_WORDS = ('Restaurer mes achats', "code d'offre", 'deviendra ensuite payante', 'Abonnement coach', 'Voir les formules')


def purchase_traces(page):
    """Ce qui, à l'écran, mène à un achat ou en parle."""
    txt = page.inner_text('#app')
    return [w for w in PURCHASE_WORDS if w in txt] + ([f'{page.locator(PURCHASE_SEL).count()} lien(s)'] if page.locator(PURCHASE_SEL).count() else [])


def t_ios_sans_achat(bench, eng, dev, theme):
    """App iOS, coach validé : verrou éteint, rien d'achat dans Réglages, Réglages › Coach ni le guide ; verrou allumé
    (paywall_on vrai), tout revient tel quel."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'paywallOn': False})
        signin(page, username='max')
        make_me_coach(page)
        screens = {'Réglages': "routeTo('settings')", 'Réglages › Coach': "navigate('coach')", 'Guide': "navigate('guide')"}
        for name, go in screens.items():
            page.evaluate(go)
            settle(page)
            R.check(purchase_traces(page) == [], f'{t} verrou éteint, {name} : rien d\'achat {purchase_traces(page)}')
            shot(page, LOT, f'13-sans-achat-{name.replace(" › ", "-")}-{t}')
        page.evaluate("navigate('guide')")
        settle(page)
        R.check('Essai et formules' not in page.inner_text('#app') and 'Gérer son abonnement' not in page.inner_text('#app'),
                f'{t} verrou éteint : guide sans la section Abonnement')
        page.fill('#guideSearch', 'abonnement')
        settle(page)
        R.check('Gérer son abonnement' not in page.inner_text('#guideList'), f'{t} verrou éteint : recherche du guide sans sujet d\'abonnement')
        page.evaluate("navigate(makeRoute('guide-topic', 'abonnement-gerer'))")
        settle(page)
        R.check('Sujet introuvable' in page.inner_text('#app'), f'{t} verrou éteint : sujet d\'abonnement introuvable par lien direct')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

        # Le serveur allume le verrou : tout revient
        page.evaluate('__st.paywallOn = true')
        refresh_access(page)
        R.check(page.evaluate('paywallOn()') is True, f'{t} verrou allumé lu')
        page.evaluate("routeTo('settings')")
        settle(page)
        R.check(page.locator('[data-action="access-open-settings"]').count() == 1 and page.locator('.pay-launch-cell').count() == 0,
                f'{t} verrou allumé : Réglages › Abonnement revient')
        page.evaluate("navigate('coach')")
        settle(page)
        R.check('Abonnement coach' in page.inner_text('#app') and page.locator('[data-action="pay-open"]').count() >= 1,
                f'{t} verrou allumé : « Abonnement coach » revient')
        page.evaluate("navigate('subscription')")
        page.wait_for_selector('[data-action="pay-restore"]')
        R.check(page.locator('[data-action="pay-manage"]').count() == 1, f'{t} verrou allumé : restaurer et gérer chez Apple reviennent')
        page.evaluate("navigate('guide')")
        settle(page)
        R.check('Gérer son abonnement' in page.inner_text('#app'), f'{t} verrou allumé : section Abonnement du guide revenue')
        txt = paywall(page)
        R.check(page.locator('.pay-plan').count() >= 1 and '€' in txt, f'{t} verrou allumé : « Formules » avec les prix de StoreKit')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ─────────────────────────────────────────────────────────────
#  Règle 2 (28/10) : compte obligatoire quand le verrou est allumé
# ─────────────────────────────────────────────────────────────
def t_compte_obligatoire(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        settle(page)
        # Le verrou est lu sans compte, et rien d'autre
        R.check(len(page.evaluate("__st.calls.filter(c => c[0] === 'app_config' && c[1] === 'anon')")) >= 1,
                f'{t} sans compte : verrou lu dans app_config')
        R.check(len(acalls(page, 'my_access')) == 0, f'{t} sans compte : aucun droit d\'accès demandé')
        R.check(page.evaluate('canWrite()') is False and page.evaluate('accessSignInRequired()') is True,
                f'{t} sans compte, verrou allumé : il faut un compte')
        # Démarrer une séance : invitation à se connecter (Apple, Google, e-mail), aucune séance démarrée
        page.evaluate("switchTab('train')")
        settle(page)
        start_session(page)
        page.wait_for_selector('.auth')
        txt = page.inner_text('.auth')
        R.check('Un compte pour enregistrer' in txt and 'Continuer avec Apple' in txt and 'e-mail' in txt.lower(),   # « E-mail » en petit (30/11)
                f'{t} démarrer sans compte : invitation à se connecter ({txt[:120]!r})')
        R.check('Commencer sans compte' not in txt and page.locator('.auth [data-action="auth-close"]').count() == 1,
                f'{t} invitation : on peut fermer, sans « Commencer sans compte »')
        R.check('auth-btn--apple' in (page.locator('.auth .auth-buttons button').first.get_attribute('class') or ''),
                f'{t} invitation : « Continuer avec Apple » en premier')
        R.check(page.evaluate('!activeSession'), f'{t} démarrer sans compte : aucune séance démarrée')
        shot(page, LOT, f'18-compte-obligatoire-{t}')
        page.click('.auth [data-action="auth-close"]')
        settle(page)
        # Verrou jamais lu (serveur injoignable) depuis plus de 7 jours, mais pas encore mis en service
        # (PAYWALL_LAUNCHED faux, livré ainsi) : rien ne bloque
        page.evaluate("__st.fail.config = 'offline'; access.anon = null; access.firstSeen = Date.now() - 8 * 86400000")
        R.check(page.evaluate('PAYWALL_LAUNCHED') is False and page.evaluate('canWrite()') is True,
                f'{t} verrou jamais lu, pas mis en service : rien ne bloque')
        # Mis en service (mise à jour à chaud de l'allumage) : une lecture est demandée, pas un compte
        page.evaluate("accessLaunch.on = true")
        start_session(page)
        settle(page)
        dlg = page.inner_text('.ios-dialog') if page.locator('.ios-dialog').count() else ''
        R.check('Internet' in dlg and page.locator('.auth').count() == 0 and page.evaluate('!activeSession'),
                f'{t} verrou jamais lu depuis 8 jours : lecture demandée ({dlg[:80]!r})')
        shot(page, LOT, f'20-verrou-jamais-lu-{t}')
        tap_dialog(page, 'OK')
        page.evaluate("__st.fail.config = null; access.firstSeen = Date.now(); accessLaunch.on = PAYWALL_LAUNCHED")
        refreshed = page.evaluate('accessAnonRefresh()')
        R.check(refreshed is True, f'{t} réseau revenu : verrou relu')
        # Séance passée : même invitation, rien n'est enregistré
        before = page.evaluate('data.history.length')
        page.evaluate("handleAction(null, document.createElement('div'), 'go-add-session'); null")
        settle(page)
        R.check(page.locator('.auth').count() == 1 and page.evaluate("currentView()") != 'add-session',
                f'{t} séance passée sans compte : invitation à se connecter')
        page.click('.auth [data-action="auth-close"]')
        settle(page)
        # Une séance commencée SANS le droit d'écrire (verrou allumé, sans compte) : la terminer garde la
        # séance en cours et invite à se connecter
        page.evaluate("""() => { startSession(firstSession()); validateSet(0, 0); }""")
        settle(page)
        page.evaluate("handleAction(null, document.createElement('div'), 'finish-session'); null")
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Enregistrer')
        settle(page)
        R.check(page.locator('.auth').count() == 1 and page.evaluate('!!activeSession') and page.evaluate('data.history.length') == before,
                f'{t} enregistrer sans compte : invitation, séance en cours intacte, rien de perdu')
        page.click('.auth [data-action="auth-close"]')
        settle(page)
        page.evaluate('endSession()')
        # Historique, Progrès et export restent ouverts sans compte
        page.evaluate("switchTab('history')")
        settle(page)
        R.check(page.evaluate("currentView()") == 'history' and page.locator('.auth').count() == 0, f'{t} sans compte : Historique ouvert')
        page.evaluate("switchTab('progress')")
        settle(page)
        R.check(page.evaluate("currentView()") == 'stats', f'{t} sans compte : Progrès ouvert')
        exported = page.evaluate("async () => { const ok = await exportData('dark'); return [ok, currentView(), !!document.querySelector('.auth')]; }")
        R.check(exported[0] is not False and exported[2] is False, f'{t} sans compte : export possible {exported}')
        # Connexion : pas d'essai maison ; avec l'essai d'Apple pris, la séance peut être démarrée
        signin(page, username='max')
        settle(page)
        R.check(page.evaluate('accessStatus()') == 'none' and page.evaluate('canWrite()') is False, f'{t} connecté : pas d\'essai maison')
        subscribed(page, 90, intro=True)
        R.check(page.evaluate('canWrite()') is True, f'{t} essai d\'Apple pris : droit d\'écrire')
        page.evaluate("switchTab('train')")
        settle(page)
        start_session(page)
        R.check(page.evaluate('!!activeSession') and page.locator('.auth').count() == 0, f'{t} connecté : séance démarrée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_horloge(bench, eng, dev, theme):
    """Avancer ou reculer l'horloge de l'APPAREIL ne débloque ni ne bloque rien."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        subscribed(page, 89, intro=True)
        until = page.evaluate('accessIntroUntil()')
        R.check(until is not None and page.evaluate('canWrite()') is True, f'{t} essai d\'Apple : fin donnée par le serveur')
        # 1. Horloge avancée de 400 jours : la fin d'essai est celle du serveur, rien n'est bloqué
        page.evaluate('__st.deviceShift = 400 * 86400000')
        refresh_access(page)
        R.check(page.evaluate('accessIntroUntil()') == until and page.evaluate('canWrite()') is True,
                f'{t} horloge avancée de 400 jours : rien ne change')
        page.evaluate("switchTab('train')")
        settle(page)
        start_session(page)
        R.check(page.evaluate('!!activeSession'), f'{t} horloge avancée : séance démarrée quand même')
        page.evaluate('endSession()')
        # 2. Horloge reculée : pas de rallonge, rien de bloqué non plus
        page.evaluate('__st.deviceShift = -400 * 86400000')
        refresh_access(page)
        R.check(page.evaluate('accessIntroUntil()') == until and page.evaluate('canWrite()') is True, f'{t} horloge reculée : inchangé')
        # 3. Abonnement fini côté serveur : décaler l'horloge ne DÉBLOQUE rien
        page.evaluate('__st.deviceShift = 0')
        ended(page, 48)
        R.check(page.evaluate('canWrite()') is False, f'{t} abonnement fini : refusé')
        for shift in (400, -400, 8):
            page.evaluate('n => { __st.deviceShift = n * 86400000; }', shift)
            refresh_access(page)
            R.check(page.evaluate('canWrite()') is False, f'{t} horloge décalée de {shift} jours : toujours refusé')
        # 4. Hors ligne, horloge avancée : le dernier état connu ne donne jamais de droit en plus
        page.evaluate("__st.deviceShift = 0; __st.fail.access = 'offline'")
        page.evaluate('accessReset(account.user.id)')
        settle(page)
        R.check(page.evaluate('canWrite()') is False, f'{t} hors ligne : refus gardé')
        page.evaluate('__st.deviceShift = 30 * 86400000')
        R.check(page.evaluate('canWrite()') is False, f'{t} hors ligne et horloge avancée : toujours refusé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_grace(bench, eng, dev, theme):
    """Séance COMMENCÉE avec le droit d'écrire : « Terminer » l'enregistre même si l'accès a pris fin
    pendant la séance, et le serveur l'accepte (grâce bornée)."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        subscribed(page, 30)
        # Les séances de l'iPhone refusées avant l'abonnement repartent d'abord : on attend qu'elles
        # soient sur le compte, sinon elles seraient refusées à nouveau à la fin de l'accès
        page.evaluate('syncNow()')
        page.wait_for_function('accountLockedCount() === 0', timeout=10000)
        settle(page)
        page.evaluate("switchTab('train')")
        settle(page)
        start_session(page)
        R.check(page.evaluate('!!activeSession && activeSession.writeOk') is True, f'{t} séance commencée avec le droit')
        page.evaluate('validateSet(0, 0)')
        # L'abonnement prend fin pendant la séance (maintenant, après son début)
        settle(page)
        ended(page, 0)
        R.check(page.evaluate('canWrite()') is False, f'{t} accès fini pendant la séance')
        before = page.evaluate('data.history.length')
        page.evaluate("handleAction(null, document.createElement('div'), 'finish-session'); null")
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Enregistrer')
        settle(page)
        R.check(page.evaluate('data.history.length') == before + 1 and page.evaluate("currentView()") != 'paywall',
                f'{t} « Terminer » : séance enregistrée, pas d\'écran d\'abonnement')
        page.evaluate('syncNow()')
        settle(page)
        sid = page.evaluate('data.history[0].id')
        R.check(page.evaluate('id => (__sb.upserted || []).some(r => r.id === id)', sid) and page.evaluate('accountLockedCount()') == 0,
                f'{t} le serveur l\'accepte dans sa grâce')
        # La séance suivante, commencée après la fin : porte fermée
        page.evaluate("routeTo('dashboard')")
        settle(page)
        start_session(page)
        R.check(page.evaluate('!activeSession') and page.evaluate("currentView()") == 'paywall', f'{t} séance suivante : abonnement proposé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

def t_hors_ligne(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        signin(page, username='max')
        page.evaluate('__st.giveGift()')
        refresh_access(page)
        R.check(page.evaluate('accessStatus()') == 'gift', f'{t} accès à vie (code maison) lu')
        # Relance hors ligne : le dernier état connu suffit, la salle sans réseau ne bloque personne
        page.evaluate("__st.fail.access = 'offline'; accessReset(account.user.id)")
        settle(page)
        R.check(page.evaluate('access.state') is None and page.evaluate('accessStatus()') == 'gift'
                and page.evaluate('canWrite()') is True, f'{t} hors ligne : état gardé sur l\'appareil')
        page.evaluate("switchTab('train')")
        settle(page)
        start_session(page)
        R.check(page.evaluate('!!activeSession'), f'{t} hors ligne : séance démarrée')
        page.evaluate('endSession()')
        # Plus de 7 jours sans réseau : l'app ne se prolonge pas elle-même, l'état est redemandé
        page.evaluate('__st.deviceShift = 8 * 86400000; accessReset(account.user.id)')
        settle(page)
        R.check(page.evaluate('accessStale()') is True and page.evaluate('canWrite()') is False,
                f'{t} 8 jours hors ligne : droit périmé, état à redemander')
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        settle(page)
        txt = page.inner_text('.pay-view')
        R.check('Pas d\'Internet' in txt, f'{t} hors ligne : écran d\'abonnement le dit ({txt[:120]!r})')
        R.check('n\'ont pas pu' in txt or 'pas encore proposées' in txt or 'Chargement' in txt or '7,77' in txt,
                f'{t} hors ligne : les formules ne plantent pas ({txt[:200]!r})')
        layout(page, t, 'abonnement hors ligne')
        shot(page, LOT, f'9-hors-ligne-{t}')
        # Réseau revenu : le serveur fait foi et l'essai reprend
        page.evaluate("__st.fail.access = null; __st.deviceShift = 0")
        page.evaluate('accessRefresh()')
        settle(page)
        R.check(page.evaluate('canWrite()') is True and page.evaluate('accessStatus()') == 'gift',
                f'{t} réseau revenu : accès retrouvé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Hors app iOS (navigateur) : aucun achat, l'écran invite à utiliser l'app
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'store': False})
        signin(page, username='max')
        refresh_access(page)
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        settle(page)
        txt = page.inner_text('.pay-view')
        R.check(page.locator('.pay-plan').count() == 0 and 'sur iPhone' in txt,
                f'{t} navigateur : aucune formule, message clair ({txt[:140]!r})')
        R.check(len(store_calls(page, 'products')) == 0, f'{t} navigateur : StoreKit jamais appelé')
        layout(page, t, 'abonnement hors app')
        shot(page, LOT, f'10-hors-app-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Produits inconnus d'Apple (contrat Paid Apps pas signé) : rien ne plante, aucun prix
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'missing': [MONTHLY, YEARLY]})
        signin(page, username='max')
        refresh_access(page)
        page.evaluate("navigate(makeRoute('paywall', 'end'))")
        settle(page)
        txt = page.inner_text('.pay-view')
        R.check(page.locator('.pay-plan').count() == 0 and 'pas encore proposées' in txt,
                f'{t} formules absentes chez Apple : message clair ({txt[:140]!r})')
        R.check('€' not in txt, f'{t} formules absentes : aucun prix affiché')
        R.check(page.locator('[data-action="pay-restore"]').count() == 1, f'{t} formules absentes : restauration encore possible')
        layout(page, t, 'formules absentes')
        shot(page, LOT, f'11-formules-absentes-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ─────────────────────────────────────────────────────────────
#  Tarifs du 30/10 : particulier, coach validé (paliers), élève avec le code de son coach
# ─────────────────────────────────────────────────────────────

C10 = 'com.mdlf.training.coach10.monthly'


def paywall(page, tab=None, pre=None):
    route = "makeRoute('paywall', 'offer'%s)" % (f", 'coach'{', ' + json.dumps(pre) if pre else ''}" if tab == 'coach' else '')
    page.evaluate(f"navigate({route})")
    page.wait_for_selector('.pay-view')
    settle(page)
    return page.inner_text('.pay-view')


def make_me_coach(page):
    page.evaluate("async () => { __sb.makeCoach(__sb.meId()); await coachRefresh(); await coachProRefresh(); }")
    settle(page)


def plans_text(page):
    return [x.replace('\n', ' ') for x in page.locator('.pay-plan').all_inner_texts()]


def t_tarifs(bench, eng, dev, theme):
    t = tag(dev, theme)
    # 1. Particulier : prix lus chez StoreKit, « soit 4,58 € par mois » calculé, aucune formule coach
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='max')
        refresh_access(page)
        txt = paywall(page)
        pl = plans_text(page)
        pln = [x.replace('\u202f', ' ').replace('\u00a0', ' ') for x in pl]
        R.check(len(pl) == 2 and '6,49 € par mois' in pl[0] and '55,00 € par an' in pl[1] and 'soit 4,58 € par mois' in pln[1]
                and '29 % moins cher' in pln[1] and 'soit' not in pl[0], f'{t} particulier : mensuel, annuel « soit 4,58 € par mois » {pl}')
        R.check(page.locator('.pay-tabs').count() == 0 and '11,11' not in txt and 'élèves' not in ' '.join(pl),
                f'{t} pas coach : aucun palier coach visible')
        R.check('Tu es coach ?' in txt and 'Tu es coach\u202f?' in typo_raw(page, "document.querySelector('.pay-view').innerText"),
                f'{t} pas coach : lien vers la demande (espace fine insécable avant « ? »)')
        R.check('Essai gratuit de 3 mois, puis 6,49 € par mois ou 55,00 € par an' in txt and 'au moins 24 heures avant la fin de l\'essai' in txt
                and 'Conditions d\'utilisation' in txt and 'Conditions de vente' in txt and 'Confidentialité' in txt, f'{t} particulier : mentions 3.1.2')
        layout(page, t, 'abonnement particulier')
        shot(page, LOT, f'20-tarifs-particulier-{t}')
        # Le lien mène à la demande, pas à un achat
        page.click('[data-action="coach-request-open"]')
        settle(page)
        R.check(page.evaluate('currentView()') == 'coach-request', f'{t} « Tu es coach ? » : écran de demande')
        # 2. Coach validé : onglet Coach, 4 paliers, mensuel puis annuel
        make_me_coach(page)
        txt = paywall(page, 'coach')
        pl = plans_text(page)
        R.check(page.locator('.pay-tabs .segmented__btn').count() == 2 and len(pl) == 4
                and '11,11 € par mois' in pl[0] and '10 élèves' in pl[0] and 'Conseillé' in pl[0]
                and '44,44 € par mois' in pl[3] and '100 élèves' in pl[3] and 'illimit' not in ' '.join(pl), f'{t} coach : 4 paliers mensuels {pl}')
        R.check('Tu suis 0 élève' in txt and 'ton accès et le leur' in txt, f'{t} coach : élèves suivis, accès compris')
        R.check('2 mois gratuits' in pl[0] and 'Essai gratuit de 2 mois, puis 11,11 € par mois' in txt and '3 mois' not in ' '.join(pl),
                f'{t} coach : essai de 2 mois lu chez StoreKit, mentions')
        layout(page, t, 'abonnement coach')
        shot(page, LOT, f'21-tarifs-coach-{t}')
        page.click('[data-action="pay-period"][data-period="year"]')
        settle(page)
        pl = plans_text(page)
        pln = [x.replace('\u202f', ' ').replace('\u00a0', ' ') for x in pl]
        R.check(len(pl) == 4 and '94,40 € par an' in pl[0] and 'soit 7,87 € par mois' in pln[0] and all('soit' in x and 'mois' in x for x in pl),
                f'{t} coach annuel : prix par mois {pl}')
        page.click('[data-action="pay-period"][data-period="month"]')
        settle(page)
        # Onglet Particulier toujours là pour un coach
        page.click('[data-action="pay-tab"][data-tab="pro"]')
        settle(page)
        R.check(len(plans_text(page)) == 2 and 'Tu es coach' not in page.inner_text('.pay-view'), f'{t} coach : onglet Particulier')
        # 3. Palier plein : 10 élèves sur 10 → bandeau, palier suivant mis en avant, formule en cours marquée
        page.evaluate("""async (p) => { const me = __sb.meId(); __sb.setTier(me, p);
            for (let i = 0; i < 10; i++) __sb.link(me, __sb.addPerson({ username: 'eleve' + i, social: false }));
            await coachRefresh(); coachPro.loadedAt = 0; await coachProRefresh(); }""", C10)
        page.evaluate("navigate('coach-students')")
        settle(page)
        b = page.locator('.coach-tier-banner')
        R.check(b.count() == 1 and '10 élèves sur 10 : passe au palier supérieur' in b.inner_text(), f'{t} palier plein : bandeau ({b.count()})')
        shot(page, LOT, f'22-palier-plein-{t}')
        b.click()
        settle(page)
        pl = plans_text(page)
        # Juges du 26/11 : venu du bandeau, le palier conseillé passe en tête, mis en avant, sans défiler
        R.check(page.evaluate('currentView()') == 'paywall' and 'Conseillé' in pl[0] and '25 élèves' in pl[0] and 'Ta formule' in pl[1]
                and page.locator('.pay-plan--wanted').count() == 1,
                f'{t} montée de palier : 25 élèves conseillé en tête, puis 10 élèves « Ta formule » {pl}')
        R.check(page.locator(f'[data-action="pay-buy"][data-id="{C10}"]').is_disabled(), f'{t} formule en cours : pas rachetable')
        # Achat du palier suivant : même groupe Apple, accès complet
        page.click('[data-action="pay-buy"][data-id="com.mdlf.training.coach20.monthly"]')
        settle(page)
        R.check(page.evaluate('accessStatus()') == 'active' and page.evaluate('canWrite()') is True, f'{t} palier coach acheté : accès complet')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # 4. Élève d'un coach abonné (décision du 16/11/2026) : rien à payer, « Offert par ton coach lucas »
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='lea')
        page.evaluate("""async () => { const c = __sb.addPerson({ username: 'lucas', social: false }); __sb.makeCoach(c);
            __sb.link(c, __sb.meId()); __st.setCover('active'); await coachRefresh(); }""")
        refresh_access(page)
        R.check(page.evaluate('accessStatus()') == 'coach_team' and page.evaluate('canWrite()') is True,
                f'{t} élève offert : accès complet sans payer')
        txt = paywall(page)
        R.check('Offert par ton coach lucas' in page.inner_text('.pay-hero') and 'rien à payer' in txt.lower()
                and page.locator('.pay-plan, [data-action="pay-buy"]').count() == 0 and '4,89' not in txt and '25 %' not in txt
                and 'seul essai gratuit' not in txt, f'{t} élève offert : écran d\'abonnement sans formule ({txt[:160]!r})')
        R.check(page.locator('.pay-view [data-action="pay-restore"], .pay-view [data-action="pay-apple-code"]').count() == 0,
                f'{t} élève offert : ni « Restaurer » ni code d\'offre (rien à payer)')
        layout(page, t, 'abonnement élève offert')
        shot(page, LOT, f'23-eleve-offert-{t}')
        txt = sub_text(page)
        R.check('Offert par ton coach lucas' in txt and 'Rien à payer' in txt and 'Voir les formules' not in txt,
                f'{t} élève offert : Réglages › Abonnement ({txt[:160]!r})')
        shot(page, LOT, f'24-eleve-offert-reglages-{t}')
        # 2. Coach résilié ou descendu de palier : 7 jours de grâce, date dite, bandeau sur l'accueil
        page.evaluate("__st.setCover('grace', { days: 5 })")
        refresh_access(page)
        txt = sub_text(page)
        R.check(page.evaluate('canWrite()') is True and 'Offert jusqu\'au' in txt and 'reste offert jusqu\'au' in txt,
                f'{t} élève en grâce : date de fin dite ({txt[:200]!r})')
        page.evaluate("switchTab('train')")
        settle(page)
        R.check('Offert par ton coach jusqu\'au' in banner(page), f'{t} élève en grâce : bandeau de l\'accueil ({banner(page)!r})')
        # 3. Coach au-delà de sa limite : message clair, formules habituelles (jamais d'achat silencieux)
        page.evaluate("__st.setCover('over_limit')")
        refresh_access(page)
        txt = paywall(page)
        R.check(page.evaluate('canWrite()') is False and 'suit plus d\'élèves que sa formule' in txt
                and len(plans_text(page)) == 2 and '3 mois gratuits' in txt, f'{t} élève au-delà du palier : message puis formules ({txt[:200]!r})')
        R.check(not acalls(page, 'student_offer_code') and not store_calls(page, 'purchase'), f'{t} élève au-delà du palier : rien acheté')
        shot(page, LOT, f'25-eleve-hors-palier-{t}')
        page.evaluate("switchTab('train')")
        settle(page)
        R.check('n\'offre plus l\'accès' in banner(page), f'{t} élève au-delà du palier : bandeau ({banner(page)!r})')
        # 4. Coach sans abonnement coach (grâce passée) : message, règle normale
        page.evaluate("__st.setCover('ended')")
        refresh_access(page)
        txt = paywall(page)
        R.check('n\'a pas d\'abonnement coach en cours' in txt and len(plans_text(page)) == 2, f'{t} coach sans abonnement : message ({txt[:160]!r})')
        # 5. Élève qui paie lui-même et que son coach couvre (17/11/2026) : carte sobre, « Gérer mon abonnement »,
        # jamais de remboursement ; elle disparaît quand Apple dit que l'abonnement ne se renouvelle plus
        page.evaluate("__st.setCover('active')")
        subscribed(page, days=30, product=MONTHLY)
        page.evaluate("p => { __st.owned = { productId: p, originalId: 'apple-own', transactionId: 'tx-own', expiresAt: Date.now() + 30 * 86400000 }; }", MONTHLY)
        txt = sub_text(page)
        card = page.locator('.pay-settings-view .pay-double')
        R.check(card.count() == 1 and 'Ton coach t\'offre l\'accès. Tu peux résilier ton abonnement.' in card.inner_text()
                and card.locator('[data-action="pay-manage"]').inner_text().strip() == 'Gérer mon abonnement'
                and not any(w in txt.lower() for w in ('rembours', 'prorata', '!')), f'{t} élève abonné et couvert : carte ({txt[:200]!r})')
        layout(page, t, 'élève abonné et couvert')
        shot(page, LOT, f'27-eleve-abonne-couvert-{t}')
        # Essai d'Apple en cours : la date où il devient payant
        subscribed(page, days=40, intro=True, product=MONTHLY)
        txt = sub_text(page)
        R.check('Ton propre essai devient payant le' in txt and 'pour ne pas être prélevé' in txt, f'{t} élève en essai et couvert : date ({txt[:220]!r})')
        shot(page, LOT, f'28-eleve-essai-couvert-{t}')
        # Résilié chez Apple : la carte disparaît
        page.evaluate("__st.owned.willAutoRenew = false")
        sub_text(page)
        R.check(page.locator('.pay-settings-view .pay-double').count() == 0, f'{t} abonnement résilié : plus de carte')
        # Juste après l'acceptation du lien : même message, une fois, dans un dialogue
        page.evaluate("__st.owned.willAutoRenew = true")
        page.evaluate("() => { payDoubleAfterJoin(); }")   # sans attendre : la promesse attend la fermeture du dialogue
        page.wait_for_selector('.ios-dialog', timeout=5000)
        dlg = page.inner_text('.ios-dialog')
        R.check('Ton coach t\'offre l\'accès' in dlg and 'Gérer mon abonnement' in dlg and 'Plus tard' in dlg, f'{t} après le lien : dialogue ({dlg[:160]!r})')
        page.locator('.ios-dialog__btn', has_text='Plus tard').click()
        settle(page)
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # 4 bis. Coach : « Tes élèves n'ont rien à payer », élèves au-delà de sa formule signalés
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='cyril')
        make_me_coach(page)
        txt = paywall(page, 'coach')
        R.check('Tes élèves ne paient rien' in txt, f'{t} coach : élèves sans rien à payer ({txt[:160]!r})')
        page.evaluate("""async (p) => { const me = __sb.meId(); __sb.setTier(me, p);
            for (let i = 0; i < 12; i++) __sb.link(me, __sb.addPerson({ username: 'eleve' + i, social: false }));
            await coachRefresh(); coachPro.loadedAt = 0; await coachProRefresh(); }""", C10)
        page.evaluate("navigate('coach-students')")
        settle(page)
        b = page.locator('.coach-tier-banner')
        R.check(b.count() == 1 and '2 élèves au-delà de ton palier' in b.inner_text(), f'{t} coach au-delà du palier : bandeau')
        b.click()
        settle(page)
        pl = plans_text(page)
        R.check(any('Conseillé' in x and '25 élèves' in x for x in pl), f'{t} coach au-delà du palier : 25 élèves conseillé {pl}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')
        # Grille du 17/11 : 100 élèves au plus haut palier → « Plus de 100 élèves : écris-nous », sans achat
        page.evaluate("""async (p) => { const me = __sb.meId(); __sb.setTier(me, p);
            for (let i = 12; i < 100; i++) __sb.link(me, __sb.addPerson({ username: 'eleve' + i, social: false }));
            await coachRefresh(); coachPro.loadedAt = 0; await coachProRefresh(); }""", 'com.mdlf.training.coachmax.yearly')
        page.evaluate("navigate('coach-students')")
        settle(page)
        b = page.locator('.coach-tier-banner')
        R.check(b.count() == 1 and 'Plus de 100 élèves : écris-nous à contact@mdlf.app' in b.inner_text()
                and (b.get_attribute('href') or '').startswith('mailto:contact@mdlf.app'), f'{t} 100 élèves : écrire, pas d\'achat')
        txt = paywall(page, 'coach')
        R.check('Plus de 100 élèves : écris-nous à contact@mdlf.app' in txt, f'{t} 100 élèves : phrase sur l\'écran coach')
        shot(page, LOT, f'26-coach-100-eleves-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS (100 élèves) {page.errors}')

    # 5. Verrou éteint (TestFlight) : rien d'achetable, ni paliers coach, ni rien d'offert affiché
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all', 'paywallOn': False})
        signin(page, username='max')
        make_me_coach(page)
        page.evaluate("""async () => { const c = __sb.addPerson({ username: 'lucas', social: false }); __sb.makeCoach(c);
            __sb.link(c, __sb.meId()); await coachRefresh(); }""")
        refresh_access(page)
        for tab in (None, 'coach'):
            txt = paywall(page, tab)
            R.check(page.locator('.pay-plan, .pay-cover, .pay-tabs').count() == 0 and '€' not in txt,
                    f'{t} verrou éteint ({tab or "particulier"}) : rien à acheter')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


# ─────────────────────────────────────────────────────────────
#  Payant plus : TestFlight, accès offert à vie (aucun achat à vie : refusé le 31/10/2026)
# ─────────────────────────────────────────────────────────────

def sub_text(page):
    page.evaluate("navigate('subscription')")
    page.wait_for_selector('.pay-settings-view')
    settle(page)
    return page.inner_text('.pay-settings-view')


def t_vie(bench, eng, dev, theme):
    t = tag(dev, theme)
    # 1. Aucun achat à vie proposé : les deux formules du particulier seulement
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='max')
        refresh_access(page)
        txt = paywall(page)
        pl = plans_text(page)
        R.check(len(pl) == 2 and all('en une fois' not in p for p in pl) and 'À vie' not in txt,
                f'{t} aucun achat à vie proposé {pl}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # 3. Accès offert à vie (administrateur ou code) : rien à acheter
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='max')
        page.evaluate('__st.giveGift()')
        refresh_access(page)
        txt = sub_text(page)
        R.check('Accès offert à vie' in txt and 'Renouvellement' not in txt, f'{t} accès offert à vie : Réglages ({txt[:120]!r})')
        shot(page, LOT, f'41-offert-a-vie-reglages-{t}')
        txt = paywall(page)
        R.check(page.locator('.pay-plan').count() == 0 and 'Accès offert à vie : rien d' in txt
                and 'Accès offert à vie' in page.inner_text('.pay-hero') and 'seul essai gratuit' not in txt,
                f'{t} accès offert à vie : rien à acheter, le haut de l\'écran le dit')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # 3 bis. Abonné particulier qui reçoit un accès offert à vie : Apple continue de facturer, c'est dit
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='max')
        refresh_access(page)
        paywall(page)
        page.click(f'[data-action="pay-buy"][data-id="{MONTHLY}"]')
        settle(page)
        page.evaluate('__st.giveGift()')
        refresh_access(page)
        txt = sub_text(page)
        R.check('Accès offert à vie' in txt and 'se renouvelle encore' in txt, f'{t} abonné puis accès offert : abonnement à résilier dit ({txt[:160]!r})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # 4. Coach avec un palier puis accès à vie offert (coach partenaire) : le palier reste proposé,
    #    aucune invitation à le résilier (il donne le nombre d'élèves)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), store={'products': 'all'})
        signin(page, username='cyril')
        refresh_access(page)
        make_me_coach(page)
        paywall(page, 'coach')
        page.click(f'[data-action="pay-buy"][data-id="{C10}"]')
        settle(page)
        page.evaluate('__st.giveGift()')
        refresh_access(page)
        txt = sub_text(page)
        R.check(page.evaluate('accessGiftForever()') is True and 'Accès offert à vie' in txt
                and 'Changer de palier coach' in txt and 'résilier' not in txt,
                f'{t} coach à vie avec palier : palier gardé, aucune invitation à résilier ({txt[:160]!r})')
        layout(page, t, 'coach à vie avec palier')
        shot(page, LOT, f'45-coach-a-vie-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [t_vie, t_tarifs, t_essai, t_lecture_seule, t_achat, t_achats_bloques, t_rattrapage, t_verrou_serveur, t_ios_sans_achat,
             t_verrou_eteint, t_compte_obligatoire, t_horloge, t_grace, t_hors_ligne])
