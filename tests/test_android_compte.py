"""Vague A d'Android (docs/ANDROID.md, 30/11/2026) : compte, QR « Relier un ordinateur », champ « J'ai un code » et
verrou payant, dans Chromium avec l'agent utilisateur du Pixel 7 et une coquille Android simulée (tests/fake_account.py,
__fakeOpts.platform = 'android' : MdlfAccount comme AccountPlugin.kt, sans Apple ; aucun lecteur de QR code). Supabase
et le module d'achat sont simulés, aucune requête ne sort. La même coquille en iOS sert de témoin (rien n'y change).
- Compte : Google d'abord, jamais « Continuer avec Apple » ; connexion Google et par code e-mail ; écran Compte sans
  Apple à relier ; un compte relié à Apple (créé sur iPhone) se supprime sur Android par une nouvelle connexion Google,
  sans jamais appeler Apple, puis l'app dit où retirer l'accès Apple (appleid.apple.com).
- QR : « Relier un ordinateur » dit « bientôt sur Android », jamais « Mets à jour l'app » (aucune mise à jour n'existe).
- Code : ni « J'ai un code » ni sa feuille sur Android (règle Paiements de Google Play).
- Verrou : allumé côté serveur, un compte Android sans abonnement enregistre quand même (ANDROID_BILLING_READY faux) ;
  sur iPhone, le même compte est bloqué.
Captures : $PPL_SCRATCH/shots/lotandroid_compte/ (Pixel 7, sombre et clair).
Lancer : PPL_ONCE=1 python3 test_android_compte.py (ou run_all.py android_compte).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from fake_store import FAKE_STORE

LOT = 'android_compte'
R = Results(LOT)
PRICES = [{'id': 'com.mdlf.training.pro.monthly', 'displayName': 'MDLF Training mensuel', 'description': 'Mensuel',
           'displayPrice': '7,77 €', 'price': 7.77, 'currency': 'EUR', 'period': {'unit': 'month', 'value': 1}, 'introEligible': True},
          {'id': 'com.mdlf.training.pro.yearly', 'displayName': 'MDLF Training annuel', 'description': 'Annuel',
           'displayPrice': '77,77 €', 'price': 77.77, 'currency': 'EUR', 'period': {'unit': 'year', 'value': 1}, 'introEligible': True}]


def open_app(page, theme, platform, paywall=True):
    page.add_init_script('window.__fakeOpts = %s; window.__stOpts = %s;' % (
        json.dumps({'oldAccounts': True, 'platform': platform}), json.dumps({'paywallOn': paywall, 'products': PRICES})))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_STORE)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
    settle(page)


def go(page, route):
    page.evaluate('r => navigate(r)', route)
    settle(page)


def toast(page):
    return page.locator('.toast').inner_text() if page.locator('.toast').count() else ''


def sb_calls(page, kind):
    return page.evaluate('k => __sb.calls.filter(c => c[0] === k).length', kind)


def google_signin(page, username='max'):
    page.evaluate("""async u => { await accountSignInWith('google', async () => 'add'); if (u) await accountSaveProfile({ username: u }); }""", username)
    settle(page)
    page.evaluate('access.loadedAt = 0; accessRefresh()')
    settle(page)


def o_compte(bench):
    for theme in THEMES:
        t = f'Pixel_7-{theme}'
        with bench.page('chromium', 'Pixel 7', theme) as page:
            open_app(page, theme, 'android')
            R.check(page.evaluate('Native.platform') == 'android' and page.evaluate('Native.account.available') is True,
                    f'{t} coquille Android avec MdlfAccount : compte proposé')
            R.check(page.evaluate('accountAvailable()') is True, f'{t} rubrique Compte disponible')

            # Bienvenue : Google puis e-mail, jamais Apple
            page.evaluate("() => { openAuthFlow({ step: 'welcome', closable: true }); }")
            settle(page)
            labels = page.locator('.auth-buttons .auth-btn').all_inner_texts()
            R.check(labels and 'Google' in labels[0] and not any('Apple' in x for x in labels), f'{t} Bienvenue : Google d\'abord, pas d\'Apple {labels}')
            R.check(page.locator('[data-provider="apple"]').count() == 0, f'{t} aucun bouton Apple')
            # Un seul bouton principal (Google), l'e-mail en petit sous « Ou continuer avec » (panel efficacité-design du 30/11)
            alt = page.locator('.auth-alt .auth-btn')
            R.check(alt.count() == 1 and page.locator('.auth-alt [data-action="auth-email"]').count() == 1
                    and alt.first.get_attribute('aria-label') == 'Continuer avec un e‑mail', f'{t} Bienvenue : E-mail en petit dans .auth-alt')
            shot(page, LOT, f'1-bienvenue-{t}')
            page.evaluate("document.querySelectorAll('.auth').forEach(e => e.remove())")

            # Connexion Google (jeton d'identité, nonce envoyé au module)
            google_signin(page)
            R.check(page.evaluate('!!account.user') and sb_calls(page, 'google') == 1 and sb_calls(page, 'apple') == 0,
                    f'{t} connexion Google, Apple jamais appelé')
            R.check(page.evaluate("__sb.calls.some(c => c[0] === 'idtoken' && c[1] === 'google' && c[2] === true)"), f'{t} jeton Google envoyé avec son nonce')
            go(page, 'account')
            R.check(page.locator('.method-cell--apple').count() == 0 and page.locator('.method-cell--google').count() == 1,
                    f'{t} Compte : Google relié, rien d\'Apple à relier')
            R.check('Apple' not in page.inner_text('#app'), f'{t} Compte : aucun texte d\'Apple')
            shot(page, LOT, f'2-compte-google-{t}')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

        # Connexion par code e-mail (supabase-js seulement, la session va dans le stockage chiffré du module)
        with bench.page('chromium', 'Pixel 7', theme) as page:
            open_app(page, theme, 'android')
            sent = page.evaluate("accountSendEmailCode('lea@example.test').then(r => r.ok)")
            res = page.evaluate("async () => { const r = await accountVerifyEmailCode('lea@example.test', __sb.code, Date.now(), async () => 'add'); return !!r.ok; }")
            settle(page)
            R.check(sent and res and page.evaluate('account.user?.email') == 'lea@example.test', f'{t} connexion par code e-mail')
            R.check(page.evaluate("Object.keys(__sb.keychain).includes('mdlf-auth')"), f'{t} session rangée par le module (stockage chiffré)')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def o_suppression_compte_apple(bench):
    """Compte créé sur iPhone (Apple + Google), ouvert sur Android : suppression par une nouvelle connexion Google,
    sans appeler Apple (impossible sur Android), puis où retirer l'accès Apple."""
    t = 'Pixel_7-dark'
    with bench.page('chromium', 'Pixel 7', 'dark') as page:
        open_app(page, 'dark', 'android', paywall=False)
        # Compte « créé sur iPhone » : Apple d'abord (préparé par le faux module), Google relié ensuite, il y a 30 jours
        page.evaluate("""async () => {
            __sb.appleOnAndroid = true;
            await accountSignInWith('apple', async () => 'add');
            await accountSaveProfile({ username: 'max' });
            await accountLink('google');
            __sb.appleOnAndroid = false;
            const u = __sb.users[__sb.meId()], old = new Date(Date.now() - 30 * 86400000).toISOString();
            u.identities.forEach(i => { i.created_at = old; });
            await refreshAccountUser();
        }""")
        settle(page)
        R.check(page.evaluate('hasApple(account.user) && !!identityOf(account.user, "google")'), f'{t} compte relié à Apple et à Google')
        go(page, 'account')
        R.check(page.locator('.method-cell--apple').count() == 1, f'{t} Compte : Apple déjà relié reste listé (retirable)')
        apple_before = sb_calls(page, 'apple')
        page.evaluate('() => { window.__del = deleteAccountFlow(); }')
        settle(page)
        if page.locator('.ios-dialog__btn', has_text='Avec Google').count():
            tap_dialog(page, 'Avec Google')
        R.check(page.locator('.ios-dialog__btn', has_text='Avec Apple').count() == 0, f'{t} jamais « Avec Apple » sur Android')
        page.wait_for_selector('.ios-dialog__btn:has-text("Les garder")', timeout=5000)
        tap_dialog(page, 'Les garder')
        page.wait_for_selector('.ios-dialog__btn:has-text("OK")', timeout=5000)
        msg = page.inner_text('.ios-dialog')
        R.check('appleid.apple.com' in msg and 'Réglages de l\'iPhone' not in msg, f'{t} dernière étape : appleid.apple.com, pas les Réglages de l\'iPhone')
        shot(page, LOT, f'3-suppression-apple-{t}')
        tap_dialog(page, 'OK')
        R.check(sb_calls(page, 'apple') == apple_before, f'{t} aucune connexion Apple demandée')
        R.check(page.evaluate('!account.user') and page.evaluate('Object.keys(__sb.users).length') == 0, f'{t} compte supprimé sur le serveur')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def o_qr_code_verrou(bench):
    for theme in THEMES:
        t = f'Pixel_7-{theme}'
        with bench.page('chromium', 'Pixel 7', theme) as page:
            open_app(page, theme, 'android')
            google_signin(page)

            # Guide de l'app : Health Connect, rien sur Face ID, Apple Santé ni iCloud
            R.check(page.evaluate("guideTopic('sante')?.title") == 'Health Connect', f'{t} guide : sujet Health Connect')
            words = page.evaluate("GUIDE_TOPICS.map(x => [x.title, x.lead, ...(x.steps || [])].join(' ')).join(' ').match(/Apple|iPhone|iCloud|Face ID/g) || []")
            R.check(not words, f'{t} guide : rien d\'Apple {sorted(set(words))}')
            # QR « Relier un ordinateur » : pas de lecteur sur Android, message juste
            R.check(page.evaluate('Native.scanner.available') is False, f'{t} lecteur de QR code absent')
            page.evaluate('() => { plinkScanFlow(); }')
            page.wait_for_selector('.toast', timeout=4000)
            msg = toast(page)
            R.check('bientôt sur Android' in msg and 'Mets à jour' not in msg, f'{t} QR : « bientôt sur Android » ({msg!r})')
            shot(page, LOT, f'4-qr-{t}')

            # « J'ai un code » : absent de l'abonnement et des Réglages, l'action ne fait rien
            for route in ('paywall', 'subscription'):
                go(page, route)
                R.check(page.locator('[data-action="pay-code"]').count() == 0, f'{t} {route} : pas de « J\'ai un code »')
                R.check('code MDLF' not in page.inner_text('#app'), f'{t} {route} : pas de note sur le code MDLF')
            shot(page, LOT, f'5-abonnement-sans-code-{t}')
            page.evaluate("actionHandlers.get('pay-code')()")
            settle(page)
            R.check(page.locator('#payCode').count() == 0, f'{t} action « pay-code » sans effet')

            # Verrou allumé, aucun abonnement : sur Android rien ne bloque (rien ne s'y achète)
            R.check(page.evaluate('accessKnown()?.paywall_on') is True and page.evaluate("accessStatus()") == 'none',
                    f'{t} verrou allumé côté serveur, compte sans abonnement')
            R.check(page.evaluate('canWrite()') is True and page.evaluate('accessGate()') is True, f'{t} verrou sans effet : séance permise')
            # Le serveur refuse quand même les séances (paywall_locked) : elles restent ici, l'accueil le dit, et elles ne
            # repartent pas à chaque synchro (règle d'une heure, accessServerWriteRight)
            page.evaluate('syncNow()')
            settle(page)
            locked = page.evaluate('accountLockedCount()')
            R.check(locked > 0, f'{t} séances refusées par le serveur gardées sur le téléphone ({locked})')
            page.evaluate("switchTab('train', { reset: true })")
            settle(page)
            banner = page.inner_text('.pay-banner') if page.locator('.pay-banner').count() else ''
            R.check('gardée' in banner and 'pas encore proposé sur Android' in banner and 'Abonnement nécessaire' not in banner,
                    f'{t} accueil : séances gardées sur le téléphone, Android dit ({banner!r})')
            shot(page, LOT, f'6-accueil-verrou-{t}')
            before = page.evaluate("__st.calls.filter(c => c[0] === 'locked').length")
            page.evaluate('syncNow()')
            settle(page)
            R.check(page.evaluate("__st.calls.filter(c => c[0] === 'locked').length") == before and page.evaluate('accountLockedCount()') == locked,
                    f'{t} séances refusées pas renvoyées à la synchro suivante')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def o_ios_temoin(bench):
    """La même coquille en iOS : Apple d'abord, verrou appliqué, « J'ai un code d'offre Apple », QR « Mets à jour »."""
    t = 'iPhone_13-dark'
    with bench.page('webkit', 'iPhone 13', 'dark') as page:
        open_app(page, 'dark', 'ios')
        page.evaluate("() => { openAuthFlow({ step: 'welcome', closable: true }); }")
        settle(page)
        R.check('Apple' in page.locator('.auth-buttons .auth-btn').first.inner_text(), f'{t} Bienvenue : Apple en premier')
        page.evaluate("document.querySelectorAll('.auth').forEach(e => e.remove())")
        page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'max' }); }")
        settle(page)
        page.evaluate('access.loadedAt = 0; accessRefresh()')
        settle(page)
        R.check(page.evaluate('canWrite()') is False, f'{t} verrou allumé, sans abonnement : écriture refusée')
        go(page, 'subscription')
        R.check(page.locator('[data-action="pay-code"]').count() == 0 and page.locator('[data-action="pay-apple-code"]').count() == 1,
                f'{t} code d\'offre Apple seulement')
        page.evaluate('() => { plinkScanFlow(); }')
        page.wait_for_selector('.toast', timeout=4000)
        R.check('Mets à jour l\'app MDLF Training' in toast(page), f'{t} QR sans lecteur : texte iOS d\'avant ({toast(page)!r})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [], once=[o_compte, o_suppression_compte_apple, o_qr_code_verrou, o_ios_temoin])
