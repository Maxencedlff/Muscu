"""Compte (app iOS simulée) : Bienvenue, code par e-mail, pseudo, avatar, écran Compte, moyens de
connexion, suppression, carte de l'accueil.

L'app iOS et Supabase sont simulés (tests/fake_account.py) : aucune requête ne sort, aucun iPhone.
Captures : $PPL_SCRATCH/shots/lotcompte/ (chaque nouvel écran, clair et sombre).
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_compte.py (ou run_all.py compte).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'compte'
R = Results(LOT)


def edit_avatar(page):
    """Choisir l'avatar : ligne « Avatar » (serveur sans photo de profil) ou feuille « Photo de profil »."""
    if page.locator('[data-action="account-edit-avatar"]').count():
        page.click('[data-action="account-edit-avatar"]')
    else:
        page.click('[data-action="pph-open"]')
        page.click('.sheet [data-action="pph-avatar"]')


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, ppl_v2=None, extra=None, opts=None):
    """App iOS simulée : coquille et Supabase factices, stockage vidé puis rempli."""
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps(opts or {}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra=extra)
    settle(page)


def welcome_open(page):
    return page.locator('.auth .auth__page--welcome').count() == 1


def no_hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def overflowing(page):
    """Textes coupés dans le calque : éléments dont le contenu dépasse."""
    return page.evaluate("""() => [...document.querySelectorAll('.auth button, .auth p, .auth h1, .auth-btn span')]
        .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim().slice(0, 30))""")


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent)
        .map(e => e.getBoundingClientRect()).filter(r => r.width < 44 || r.height < 44).length""", sel)


def calls(page, kind):
    return page.evaluate('k => __sb.calls.filter(c => c[0] === k)', kind)


def age_session(page, seconds=3600):
    """Session ancienne : la dernière vraie connexion (claim amr) recule d'autant."""
    page.evaluate("""s => { const p = JSON.parse(atob(__sb.session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        p.amr.forEach(a => { a.timestamp -= s; }); __sb.session.access_token = 'h.' + btoa(JSON.stringify(p)).replace(/=+$/, '') + '.s'; }""", seconds)


NEW_ACCOUNT_NOTICE = 'Nouveau compte créé. Déjà un compte ?'
LAST_CODE_ONLY = 'Seul le code du dernier e-mail est valable. Regarde l\'heure d\'envoi.'
# « cet iPhone » sur un iPhone, « ce téléphone » ailleurs (phoneName, js/platform/native.js ; Pixel 7, Galaxy)
SESSION_ENDED = 'Tu as été déconnecté : compte supprimé ou connexion expirée. Les séances restent sur '
CANCEL_EXPIRED = 'Ce nouveau compte vide a plus de 10 minutes. Supprime-le dans Réglages › Compte › Supprimer mon compte. L\'ancien compte reste intact.'
OWNER_1 = '00000000-0000-0000-0000-000000000002'   # premier compte créé par le faux serveur (1 : son identité)


def in_view(page, sel):
    """Élément entièrement visible sans défiler."""
    return page.evaluate("""s => { const e = document.querySelector(s); if (!e) return false;
        const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }""", sel)


def small_screen(page):
    return page.viewport_size['width'] <= 360


def above_tabbar(page, sel):
    """Élément entièrement visible, au-dessus de la barre d'onglets."""
    return page.evaluate("""s => { const e = document.querySelector(s), bar = document.querySelector('.tabbar'); if (!e) return false;
        const r = e.getBoundingClientRect(), top = bar && !bar.hidden ? bar.getBoundingClientRect().top : innerHeight;
        return r.top >= 0 && r.bottom <= top; }""", sel)


def lines(page, sel):
    """Nombre de lignes d'un texte (hauteur / interligne)."""
    return page.evaluate("""s => { const e = document.querySelector(s); const cs = getComputedStyle(e);
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; return Math.round(e.getBoundingClientRect().height / lh); }""", sel)


def toast_text(page):
    return page.locator('.toast').inner_text() if page.locator('.toast').count() else ''


def one_line(page, sel):
    """Libellés (span) des boutons qui passent sur deux lignes."""
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent)
        .filter(e => e.offsetHeight > parseFloat(getComputedStyle(e).lineHeight || 0) * 1.5 || e.scrollWidth > e.clientWidth + 1)
        .map(e => e.textContent)""", sel)


def t_welcome(bench, eng, dev, theme):
    """Premier lancement : Bienvenue une seule fois, « Commencer sans compte » mène à l'app."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(welcome_open(page), f'{t} Bienvenue au premier lancement')
        # Un seul bouton principal (Apple sur iPhone), Google et e-mail en petit dessous (panel efficacité-design du 30/11) ;
        # VoiceOver entend la phrase entière
        labels = page.locator('.auth .auth-btn').all_inner_texts()
        names = page.evaluate("[...document.querySelectorAll('.auth .auth-btn')].map(b => b.getAttribute('aria-label') || b.textContent.trim())")
        R.check([l.strip() for l in labels] == ['Continuer avec Apple', '', 'E-mail'], f'{t} un bouton principal, deux petits (le « G » seul, charte Google) {labels}')
        R.check(names == ['Continuer avec Apple', 'Continuer avec Google', 'Continuer avec un e-mail'], f'{t} noms VoiceOver {names}')
        hs = page.evaluate("[...document.querySelectorAll('.auth .auth-btn')].map(b => b.getBoundingClientRect().height)")
        R.check(hs[0] > hs[1] and hs[1] >= 44 and page.locator('.auth .auth-alt .auth-btn').count() == 2, f'{t} principal plus grand, petits de 44 pt au moins {hs}')
        skip = page.locator('[data-action="auth-skip"]')
        R.check(skip.inner_text().strip() == 'Commencer sans compte', f'{t} « Commencer sans compte »')
        size = page.evaluate("getComputedStyle(document.querySelector('.auth__skip')).fontSize")
        weight = page.evaluate("getComputedStyle(document.querySelector('.auth__skip')).fontWeight")
        R.check(float(size[:-2]) >= 17 and weight == '400', f'{t} « Commencer sans compte » en taille normale, pas en gras ({size}, {weight})')
        R.check(page.evaluate("document.querySelector('.auth__skip').getBoundingClientRect().height") >= 44, f'{t} « Commencer sans compte » : 44 pt de haut')
        R.check(page.evaluate("document.getElementById('app').inert") is True, f'{t} app inerte sous le calque')
        R.check(small_targets(page, '.auth button') == 0, f'{t} cibles de 44 pt au moins')
        R.check(not overflowing(page), f'{t} aucun texte coupé {overflowing(page)}')
        R.check(no_hscroll(page), f'{t} pas de défilement horizontal')
        wrapped = page.evaluate("""[...document.querySelectorAll('.auth .auth-btn span')]
            .filter(s => s.offsetHeight > parseFloat(getComputedStyle(s).fontSize) * 1.7).map(s => s.textContent)""")
        R.check(not wrapped, f'{t} libellés des boutons sur une ligne {wrapped}')
        R.check(page.evaluate("getComputedStyle(document.querySelector('.auth-btn')).whiteSpace") == 'nowrap', f'{t} boutons : white-space nowrap')
        R.check('Déjà un compte ? Utilise le même moyen qu\'avant.' in page.inner_text('.auth'), f'{t} « Déjà un compte ? »')
        R.check(in_view(page, '.auth__skip') and in_view(page, '.auth__foot'), f'{t} « Commencer sans compte » et les mentions visibles sans défiler')
        R.check(ls(page, 'ppl_welcome_seen') is None, f'{t} drapeau pas posé à l\'affichage')
        shot(page, LOT, f'1-bienvenue-{t}')
        # App fermée sans choix : Bienvenue revient
        page.reload()
        page.wait_for_selector('.auth__page--welcome')
        R.check(welcome_open(page), f'{t} sans choix : Bienvenue au lancement suivant')
        skip = page.locator('[data-action="auth-skip"]')
        skip.click()
        settle(page)
        R.check(ls(page, 'ppl_welcome_seen') == '1', f'{t} « Commencer sans compte » : drapeau posé')
        R.check(page.locator('.auth').count() == 0, f'{t} sans compte : calque fermé')
        R.check(page.locator('.onb .onb__page--place').count() == 1, f'{t} puis les questions du premier lancement')
        skip_questions(page)
        R.check(page.evaluate('view') == 'dashboard' and page.locator('.onb').count() == 0, f'{t} « Plus tard » : accueil')
        R.check(page.locator('.account-card').count() == 0, f'{t} pas de carte compte après Bienvenue')
        page.reload()
        page.wait_for_selector('#app > *')
        settle(page)
        R.check(not welcome_open(page), f'{t} Bienvenue jamais deux fois')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Client Google pas encore configuré : bouton masqué
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, opts={'google': False})
        R.check(page.locator('.auth-btn--google').count() == 0 and page.locator('.auth-btn--apple').count() == 1, f'{t} Google masqué sans client ID')


def t_code(bench, eng, dev, theme):
    """Connexion par code : adresse, code faux, expiré, renvoi, bon code, pseudo et avatar du nouveau compte."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        page.click('.auth [data-action="auth-email"]')
        page.wait_for_selector('#authEmail')
        email = page.locator('#authEmail')
        R.check(email.get_attribute('type') == 'email' and email.get_attribute('autocomplete') == 'email', f'{t} champ e-mail (type, autocomplete)')
        send = page.locator('[data-role="send"]')
        page.fill('#authEmail', 'max@exemple')
        R.check(send.is_disabled(), f'{t} adresse incomplète : bouton grisé')
        page.fill('#authEmail', ' Max@Exemple.fr ')
        R.check(send.is_enabled(), f'{t} adresse valable : bouton actif')
        shot(page, LOT, f'2-email-{t}')
        send.click()
        page.wait_for_selector('#authCode')
        R.check(calls(page, 'otp') == [['otp', 'max@exemple.fr', True]], f'{t} code demandé, adresse normalisée {calls(page, "otp")}')
        code = page.locator('#authCode')
        R.check(code.get_attribute('inputmode') == 'numeric' and code.get_attribute('autocomplete') == 'one-time-code', f'{t} champ code (clavier numérique, remplissage auto)')
        resend = page.locator('#authResend')
        R.check(resend.is_disabled() and '(' in resend.inner_text(), f'{t} « Renvoyer » grisé avec décompte : {resend.inner_text()}')

        # Mauvais code : envoyé tout seul au 6e chiffre, message clair, champ vidé
        code.type('00000')
        settle(page)
        R.check(len(calls(page, 'verify')) == 0, f'{t} rien d\'envoyé avant le 6e chiffre')
        code.type('0')
        settle(page)
        R.check(len(calls(page, 'verify')) == 1, f'{t} envoi automatique au 6e chiffre')
        err = page.locator('#authError').inner_text()
        R.check('Code incorrect' in err and err.endswith('.'), f'{t} code faux : {err}')
        R.check(code.input_value() == '000000' and code.get_attribute('aria-invalid') == 'true', f'{t} chiffres gardés et signalés')
        sel = page.evaluate("[document.activeElement.id, authCode.selectionStart, authCode.selectionEnd]")
        R.check(sel == ['authCode', 6, 6], f'{t} code faux : pas de sélection automatique, curseur à la fin {sel}')
        col = page.evaluate("[getComputedStyle(authCode).color, getComputedStyle(document.querySelector('.auth')).color, getComputedStyle(authCode).outlineColor, getComputedStyle(document.getElementById('authError')).color]")
        R.check(col[0] == col[1] and col[0] != col[3], f'{t} code faux : chiffres en couleur de texte normale, message en rouge {col}')
        R.check(code.get_attribute('placeholder') == '······', f'{t} placeholder en points')
        R.check(ls(page, 'mdlf_pending_code') and 'max@exemple.fr' in ls(page, 'mdlf_pending_code'), f'{t} adresse et heure d\'envoi gardées')
        shot(page, LOT, f'3-code-{t}')
        # Taper après l'erreur (curseur à la fin) remplace le code
        code.type('11')
        R.check(code.input_value() == '11', f'{t} saisie après erreur : remplace le code ({code.input_value()})')

        # Code expiré (envoyé il y a 11 min)
        page.evaluate('flow.sentAt -= 11 * 60_000')
        page.fill('#authCode', '654321')
        settle(page)
        R.check('expiré' in page.locator('#authError').inner_text(), f'{t} code expiré : {page.locator("#authError").inner_text()}')

        # Renvoi : actif après 60 s, nouveau code demandé, message effacé
        until(page, '() => !document.querySelector("#authResend").disabled', 3000)   # renvoi permis 60 s après (minuterie à la seconde)
        R.check(resend.is_enabled() and resend.inner_text().strip() == 'Renvoyer le code', f'{t} « Renvoyer » actif après 60 s')
        resend.click()
        settle(page)
        R.check(len(calls(page, 'otp')) == 2 and resend.is_disabled(), f'{t} code renvoyé, bouton de nouveau grisé')
        R.check(page.locator('#authError').inner_text() == '', f'{t} message effacé')
        R.check(page.locator('.auth__last-code').is_visible() and LAST_CODE_ONLY in page.inner_text('.auth__last-code'), f'{t} code renvoyé : « Seul le code du dernier e-mail » à l\'écran')
        page.fill('#authCode', '999999')
        settle(page)
        R.check(page.inner_text('.auth').count('dernier e-mail') == 1 and 'dernier' not in page.locator('#authError').inner_text(), f'{t} code renvoyé : rappel à un seul endroit (pas dans l\'erreur)')
        shot(page, LOT, f'3b-code-renvoye-{t}')

        # iOS ferme l'app pendant la lecture du mail : réouverture sur l'écran du code
        page.reload()
        page.wait_for_selector('#authCode')
        settle(page)
        R.check('max@exemple.fr' in page.inner_text('.auth') and page.locator('[data-action="auth-back"]').count() == 1, f'{t} app rouverte sur l\'écran du code, Bienvenue dessous')
        R.check(ls(page, 'ppl_welcome_seen') is None, f'{t} pas encore de choix : drapeau absent')

        # Changer d'adresse : retour au champ, adresse gardée
        page.click('[data-action="auth-change-email"]')
        page.wait_for_selector('#authEmail')
        R.check(page.input_value('#authEmail') == 'max@exemple.fr', f'{t} changer d\'adresse : champ prérempli')
        page.click('[data-role="send"]')
        page.wait_for_selector('#authCode')

        # Bon code collé avec une espace : compte tout neuf → pseudo
        page.fill('#authCode', '123 456')
        page.wait_for_selector('#authUsername')
        settle(page)
        R.check(page.locator('[data-action="auth-later"]').count() == 1 and page.locator('[data-action="auth-close"]').count() == 0, f'{t} pseudo : « Plus tard », pas d\'Annuler')
        # iPhone sans aucun compte d'avant : pas d'avertissement, une ligne discrète sous « Plus tard »
        R.check(page.locator('.auth__notice').count() == 0, f'{t} aucun indice d\'un ancien compte : pas d\'avertissement')
        again = page.locator('.auth__again--link')
        R.check(again.count() == 1 and 'Tu avais déjà un compte ? Reconnecte-toi' in again.inner_text(), f'{t} ligne « Tu avais déjà un compte ? Reconnecte-toi »')
        R.check(page.evaluate("document.querySelector('.auth__again--link').getBoundingClientRect().top >= document.querySelector('.auth__skip').getBoundingClientRect().bottom - 1"), f'{t} ligne sous « Plus tard »')
        R.check(small_targets(page, '.auth__again-btn') == 0, f'{t} « Reconnecte-toi » : 44 pt de haut')
        R.check(in_view(page, '[data-role="save"]'), f'{t} « Continuer » visible sans défiler')
        R.check(lines(page, '#authTitle') == 1, f'{t} titre du pseudo sur une ligne')
        if small_screen(page):
            R.check(not page.locator('.auth__avatar-edit').is_visible() and 'Modifier' in page.get_attribute('.auth__avatar', 'aria-label'), f'{t} SE : avatar sans libellé « Modifier » (aria-label)')
            R.check(page.evaluate("document.querySelector('.auth__avatar .avatar').getBoundingClientRect().width") <= 64, f'{t} SE : avatar de 64 pt')
        R.check(page.evaluate('account.user?.email') == 'max@exemple.fr', f'{t} connecté')
        R.check(ls(page, 'ppl_welcome_seen') == '1' and ls(page, 'mdlf_pending_code') is None, f'{t} connexion : drapeau posé, code oublié')
        R.check(page.locator('[data-role="save"]').is_disabled(), f'{t} « Continuer » grisé sans pseudo')
        bg = page.evaluate("getComputedStyle(document.querySelector('[data-role=save]')).opacity")
        R.check(bg == '1', f'{t} bouton désactivé opaque (lisible) {bg}')
        shot(page, LOT, f'4-pseudo-{t}')
        page.fill('#authUsername', 'Pris')
        settle(page)
        st = page.locator('#authUsernameStatus').inner_text()
        R.check(st.startswith('Ce pseudo est déjà pris. Si c\'est le tien, reconnecte-toi') and 'même moyen' in st, f'{t} premier pseudo pris : sans doute déjà un compte ({st})')
        R.check(page.locator('[data-role="save"]').is_disabled(), f'{t} pseudo pris : « Continuer » grisé')
        shot(page, LOT, f'4b-pseudo-pris-{t}')
        page.fill('#authUsername', 'a!')
        settle(page)
        R.check('caractères' in page.locator('#authUsernameStatus').inner_text(), f'{t} pseudo trop court')
        page.fill('#authUsername', 'Hélène Dupont')
        settle(page)
        st = page.locator('#authUsernameStatus').inner_text()
        R.check('Disponible' in st and '@helene_dupont' in st, f'{t} pseudo normalisé annoncé : {st}')
        R.check(page.locator('.auth__avatar .avatar--initial').inner_text() == 'H', f'{t} sans emoji : l\'avatar suit l\'initiale du pseudo tapé')
        R.check(page.locator('[data-role="save"]').is_enabled(), f'{t} pseudo valable : « Continuer » actif')

        # Avatar : grille d'emojis, choix coché, retour au pseudo
        page.click('[data-action="auth-open-avatar"]')
        page.wait_for_selector('.avatar-grid')
        R.check(page.locator('.avatar-pick').count() == 25, f'{t} initiale et 24 emojis')
        R.check(page.locator('.avatar-pick[aria-pressed="true"]').get_attribute('aria-label') == 'Initiale du pseudo', f'{t} sans avatar par défaut : initiale cochée')
        R.check(page.locator('.avatar-pick--initial').inner_text().strip() == 'H', f'{t} initiale du pseudo tapé ({page.locator(".avatar-pick--initial").inner_text()!r})')
        R.check(small_targets(page, '.avatar-pick') == 0, f'{t} emojis : 44 pt au moins')
        page.click('.avatar-pick[aria-label="Renard"]')
        R.check(page.locator('.avatar-pick[aria-pressed="true"]').get_attribute('aria-label') == 'Renard', f'{t} Renard coché')
        R.check(no_hscroll(page), f'{t} grille sans défilement horizontal')
        cols = page.evaluate("getComputedStyle(document.querySelector('.avatar-grid')).gridTemplateColumns.split(' ').length")
        R.check(cols == 5, f'{t} grille de 5 colonnes ({cols})')
        R.check(page.locator('.auth__bar [data-action="auth-avatar-done"]').count() == 1 and page.locator('.auth__page [data-action="auth-avatar-done"]').count() == 0, f'{t} « OK » dans la barre du haut')
        R.check(in_view(page, '[data-action="auth-avatar-done"]'), f'{t} « OK » visible')
        shot(page, LOT, f'5-avatar-{t}')
        page.click('[data-action="auth-avatar-done"]')
        page.wait_for_selector('#authUsername')
        R.check('🦊' in page.locator('.auth__avatar').inner_text(), f'{t} avatar repris sur l\'écran du pseudo')
        R.check(page.input_value('#authUsername') == 'Hélène Dupont', f'{t} saisie gardée')
        page.click('[data-role="save"]')
        settle(page)
        R.check(page.locator('.auth').count() == 0, f'{t} pseudo enregistré : calque fermé')
        prof = page.evaluate('Object.values(__sb.profiles)[0]')
        R.check(prof and prof['username'] == 'helene_dupont' and prof['avatar_emoji'] == '🦊', f'{t} profil envoyé {prof}')
        # Pseudo gardé sur l'appareil seulement (data.lastAccount, reconnexion après une restauration iCloud) :
        # jamais dans le profil synchronisé
        R.check('helene' not in json.dumps(page.evaluate('profilePayload(data)')), f'{t} pseudo absent du profil synchronisé')
        R.check(page.evaluate('data.lastAccount') == {'method': 'email', 'username': 'helene_dupont'}, f'{t} dernier compte gardé dans les données {page.evaluate("data.lastAccount")}')
        # Compte tout neuf : les questions du premier lancement suivent le pseudo
        R.check(page.locator('.onb .onb__page--place').count() == 1, f'{t} nouveau compte : questions du premier lancement')
        skip_questions(page)
        R.check(page.evaluate("document.getElementById('app').inert") is False, f'{t} app de nouveau utilisable')
        # Accueil : connecté aussi, la roue des Réglages (une icône = un sens : l'avatar mène à Mon profil, sur Social)
        nav = page.locator('.dashboard .navbar [data-action="go-settings"]')
        R.check(nav.count() == 1 and nav.locator('.icon--gear').count() == 1 and nav.get_attribute('aria-label') == 'Réglages', f'{t} accueil : la roue, même connecté')
        R.check(page.locator('.dashboard .navbar__avatar').count() == 0, f'{t} accueil : pas d\'avatar')
        R.check(small_targets(page, '.dashboard .navbar [data-action="go-settings"]') == 0, f'{t} roue : cible de 44 pt')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_code_revue(bench, eng, dev, theme):
    """Compte de démo de l'examen d'Apple : code fixe accepté par review-signin pour une adresse @mdlf.app ; jamais
    d'appel pour l'adresse d'un vrai utilisateur ; code faux refusé comme d'habitude. Codes FACTICES."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        page.evaluate("window.__sb.review = { email: 'revue.test@mdlf.app', code: '246810' }")
        # Vrai utilisateur, code faux : review-signin jamais appelé
        page.click('.auth [data-action="auth-email"]')
        page.wait_for_selector('#authEmail')
        page.fill('#authEmail', 'max@exemple.fr')
        page.click('[data-role="send"]')
        page.wait_for_selector('#authCode')
        page.fill('#authCode', '246810')
        settle(page)
        R.check('Code incorrect' in page.locator('#authError').inner_text(), f'{t} vrai utilisateur : code faux refusé')
        R.check(not [c for c in calls(page, 'invoke') if c[1] == 'review-signin'], f'{t} adresse d\'un vrai utilisateur jamais envoyée à review-signin')
        # Compte de démo : code faux refusé, puis code fixe accepté
        page.click('[data-action="auth-change-email"]')
        page.wait_for_selector('#authEmail')
        page.fill('#authEmail', 'Revue.Test@mdlf.app')
        page.click('[data-role="send"]')
        page.wait_for_selector('#authCode')
        page.fill('#authCode', '111111')
        settle(page)
        R.check('Code incorrect' in page.locator('#authError').inner_text(), f'{t} démo : code faux refusé')
        page.fill('#authCode', '246810')
        page.wait_for_selector('#authUsername')
        R.check(page.evaluate("Object.values(window.__sb.users).some(u => u.email === 'revue.test@mdlf.app')") and page.evaluate("window.__sb.review.tokenHash") is None,
                f'{t} démo : session ouverte par le lien magique, jeton usé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_restore(bench, eng, dev, theme):
    """Données restaurées (copie des Documents) ou utilisateur existant : jamais l'écran Bienvenue."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, opts={'backup': ppl_v2_today_json()})
        settle(page)
        R.check(page.evaluate('(data.history || []).length') > 10, f'{t} copie restaurée')
        R.check(not welcome_open(page), f'{t} pas de Bienvenue après restauration')
        R.check(ls(page, 'ppl_welcome_seen') is None, f'{t} drapeau non posé')
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        R.check(not welcome_open(page), f'{t} utilisateur existant : pas de Bienvenue')
        card = page.locator('.account-card')
        R.check(card.count() == 1 and 'Sauvegarde tes séances' in card.inner_text() and 'Créer un compte' in card.inner_text(), f'{t} carte de l\'accueil')
        R.check(small_targets(page, '.account-card button') == 0, f'{t} carte : cibles de 44 pt')
        h = page.evaluate("document.querySelector('.account-card').getBoundingClientRect().height")
        # Une ligne (≈ 64 px) ; sur iPhone SE l'action passe sous le titre
        R.check(h <= (110 if page.viewport_size['width'] < 375 else 72), f'{t} carte compacte ({h:.0f} px)')
        R.check(page.evaluate("document.querySelector('.hero__btn').getBoundingClientRect().bottom < document.querySelector('.account-card').getBoundingClientRect().top"), f'{t} carte sous « Démarrer »')
        R.check(in_view(page, '.hero__btn'), f'{t} « Démarrer » visible')
        shot(page, LOT, f'6-carte-accueil-{t}')
        page.click('[data-action="account-card-close"]')
        settle(page)
        R.check(page.locator('.account-card').count() == 0, f'{t} carte fermée')
        page.reload()
        page.wait_for_selector('#app > *')
        settle(page)
        R.check(page.locator('.account-card').count() == 0 and not welcome_open(page), f'{t} carte fermée pour de bon')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def method_value(page, provider):
    return page.locator(f'.method-cell--{provider} .cell__value').inner_text().strip()


def t_compte(bench, eng, dev, theme):
    """Écran Compte : connexion Apple, pseudo, avatar, moyens de connexion (ajout, retrait), déconnexion."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), opts={'oldAccounts': True})
        page.click('[data-action="go-settings"]')
        page.wait_for_selector('.settings-view')
        cell = page.locator('.account-cell')
        R.check(cell.count() == 1 and 'Se connecter' in cell.inner_text(), f'{t} Réglages : cellule « Se connecter » en tête')
        R.check(page.evaluate("document.querySelector('.scr').firstElementChild.classList.contains('account-head')"), f'{t} cellule tout en haut')
        cell.click()
        page.wait_for_selector('.account-view')
        R.check(page.locator('.account-view .auth-btn').count() == 3, f'{t} Compte (déconnecté) : trois moyens')
        R.check(not one_line(page, '.account-view .auth-btn span'), f'{t} Compte : boutons sur une ligne {one_line(page, ".account-view .auth-btn span")}')
        R.check('tu peux masquer ton e' in page.inner_text('.account-foot') and page.evaluate("getComputedStyle(document.querySelector('.account-foot')).textAlign") == 'center', f'{t} mention centrée')
        hero = page.inner_text('.account-hero')
        phone = 'nouvel iPhone' if page.evaluate("phoneName()") == 'iPhone' else 'nouveau téléphone'
        R.check(f'Retrouve tes séances sur un {phone}. Facultatif.' in hero and 'Déjà un compte ? Utilise le même moyen qu\'avant.' in hero, f'{t} Compte déconnecté : intro courte {hero!r}')
        R.check(lines(page, '.account-hero__name') == 1, f'{t} titre sur une ligne')
        R.check(above_tabbar(page, '.account-view .auth-btn--mail'), f'{t} « Continuer avec un e-mail » au-dessus de la barre d\'onglets')
        shot(page, LOT, f'7-compte-deconnecte-{t}')

        # Apple (compte existant : pas de pseudo demandé)
        page.click('.account-view .auth-btn--apple')
        settle(page)
        R.check(page.locator('.auth').count() == 0, f'{t} compte existant : pas d\'écran pseudo')
        R.check(page.locator('.account-hero__name').inner_text() == 'Mon compte', f'{t} sans pseudo : « Mon compte »')
        R.check('Apple' in page.locator('.account-hero__sub').inner_text(), f'{t} « Connecté avec Apple »')
        R.check(method_value(page, 'apple') == 'Relié' and method_value(page, 'google') == 'Ajouter' and method_value(page, 'email') == 'Ajouter', f'{t} moyens : Apple relié')

        # Apple seul : impossible à retirer
        page.click('.method-cell--apple')
        settle(page)
        R.check('seul moyen de connexion' in page.inner_text('.ios-dialog'), f'{t} dernier moyen : retrait refusé')
        tap_dialog(page, 'OK')
        R.check(calls(page, 'unlink') == [], f'{t} aucun retrait envoyé')

        # Google : ajout, puis déjà relié à un autre compte, puis retrait
        page.click('.method-cell--google')
        settle(page)
        R.check(method_value(page, 'google') == 'Relié', f'{t} Google ajouté')
        R.check(calls(page, 'link') == [['link', 'google']], f'{t} linkIdentity Google')
        page.click('.method-cell--google')
        settle(page)
        tap_dialog(page, 'Retirer Google')
        settle(page)
        R.check(method_value(page, 'google') == 'Ajouter', f'{t} Google retiré')
        page.evaluate('__sb.fail.link = true')
        page.click('.method-cell--google')
        settle(page)
        dlg = page.inner_text('.ios-dialog')
        R.check('Compte Google déjà utilisé' in dlg and 'peut-être avec des séances' in dlg and 'déconnecte-toi puis connecte-toi avec Google. Les séances restent sur cet iPhone' in dlg and 'supprime' not in dlg, f'{t} identity_already_exists → marche à suivre sûre {dlg!r}')
        R.check(toast_text(page) == '', f'{t} pas de toast « Google retiré » sous l\'alerte ({toast_text(page)!r})')
        shot(page, LOT, f'9b-deja-relie-{t}')
        tap_dialog(page, 'OK')
        page.evaluate('__sb.fail.link = false')

        # E-mail : ajout par code
        page.click('.method-cell--email')
        page.wait_for_selector('#authEmail')
        R.check('Ajouter une adresse e-mail' in page.inner_text('.auth'), f'{t} ajout d\'e-mail : titre')
        page.fill('#authEmail', 'max@exemple.fr')
        page.click('[data-role="send"]')
        page.wait_for_selector('#authCode')
        R.check(calls(page, 'updateUser') == [['updateUser', 'max@exemple.fr']], f'{t} code de confirmation demandé')
        page.fill('#authCode', '123456')
        settle(page)
        R.check(calls(page, 'verify')[-1][3] == 'email_change', f'{t} vérification email_change')
        R.check(method_value(page, 'email') == 'Relié' and 'max@exemple.fr' in page.inner_text('.method-cell--email'), f'{t} e-mail relié avec son adresse')

        # Pseudo et avatar depuis l'écran Compte
        page.click('[data-action="account-edit-username"]')
        page.wait_for_selector('#authUsername')
        R.check(page.locator('[data-action="auth-close"]').count() == 1 and page.locator('[data-action="auth-later"]').count() == 0, f'{t} pseudo (modification) : Annuler, pas « Plus tard »')
        page.fill('#authUsername', 'max.dlf')
        settle(page)
        page.click('[data-role="save"]')
        settle(page)
        R.check(page.locator('.account-hero__name').inner_text() == 'max.dlf', f'{t} pseudo affiché')
        R.check(page.locator('.account-hero button').count() == 0, f'{t} en-tête sans lien « Modifier »')
        edit_avatar(page)
        page.wait_for_selector('.avatar-grid')
        page.click('.avatar-pick[aria-label="Pieuvre"]')
        page.click('[data-action="auth-avatar-done"]')
        settle(page)
        R.check('🐙' in page.locator('.account-hero .avatar').inner_text(), f'{t} avatar affiché')
        R.check('Avatar' not in (page.locator('.toast').inner_text() if page.locator('.toast').count() else ''), f'{t} pas de toast « Avatar enregistré »')
        R.check(page.locator('.method-cell--google .icon').count() == 0 and method_value(page, 'google') == 'Ajouter', f'{t} « Ajouter » sans chevron')
        colors = page.evaluate("""() => { const c = s => getComputedStyle(document.querySelector(s)).color, w = s => +getComputedStyle(document.querySelector(s)).fontWeight;
            return [c('.method-cell--google .cell__title'), c('.account-hero__name'), c('.method-cell--google .cell__value'), c('.method-cell--apple .cell__value'),
                    w('.method-cell--google .cell__value'), w('.method-cell--apple .cell__value')]; }""")
        # 27/11 (option 2) : « Ajouter » dans la couleur du texte mais en demi-gras (ou dans l'accent avec « Liens en couleur »)
        R.check(colors[0] == colors[1] and (colors[2] != colors[0] or colors[4] > colors[5]), f'{t} nom du moyen en couleur de texte, seul « Ajouter » se distingue {colors}')
        R.check('Il en faut au moins un.' in page.inner_text('.account-view'), f'{t} « Il en faut au moins un »')
        R.check(small_targets(page, '.account-view .cell') == 0, f'{t} cellules de 44 pt')
        R.check(no_hscroll(page), f'{t} pas de défilement horizontal')
        shot(page, LOT, f'8-compte-{t}')
        page.evaluate("document.querySelector('.method-cell').scrollIntoView({ block: 'center' })")
        shot(page, LOT, f'9-compte-moyens-{t}')

        # Réglages : cellule façon identifiant Apple
        page.click('[data-action="back"]')
        page.wait_for_selector('.settings-view')
        txt = page.locator('.account-cell').inner_text()
        R.check('max.dlf' in txt and '🐙' in txt and 'Compte et sauvegarde' in txt, f'{t} Réglages : avatar et pseudo {txt!r}')
        gap = page.evaluate("""() => { const b = document.querySelector('.navbar__back'), l = document.querySelector('.navbar__back-label'), ti = document.querySelector('.navbar__title');
            const right = l && l.offsetParent ? l.getBoundingClientRect().right : b.querySelector('.icon').getBoundingClientRect().right;
            const r = ti.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(ti); const tr = range.getBoundingClientRect();
            return { gap: tr.left - right, cut: !!(l && l.offsetParent && l.scrollWidth > l.clientWidth + 1) }; }""")
        R.check(gap['gap'] >= 8 and not gap['cut'], f'{t} Réglages : retour séparé du titre (8 pt au moins, sinon chevron seul) {gap}')
        shot(page, LOT, f'10-reglages-{t}')

        # Déconnexion
        page.click('.account-cell')
        page.wait_for_selector('.account-view')
        # Une séance pas encore partie : dite dans la feuille, avec le moyen pour revenir
        page.evaluate("data.history.unshift({ ...data.history[0], id: 'pas-encore-partie', date: Date.now() }); clearTimeout(syncTimer)")
        page.click('[data-action="account-sign-out"]')
        settle(page)
        txt = page.inner_text('.ios-dialog')
        R.check('1 séance pas encore enregistrée' in txt and 'le sera quand tu te reconnecteras' in txt and 'utilise Apple' in txt, f'{t} déconnexion : séance en attente et moyen rappelés {txt!r}')
        shot(page, LOT, f'11-deconnexion-{t}')
        tap_dialog(page, 'Se déconnecter')
        settle(page)
        R.check(page.locator('.account-view .auth-btn').count() == 3, f'{t} déconnecté : boutons de connexion')
        R.check(ls(page, 'mdlf_signed_out') == '1', f'{t} déconnexion voulue retenue')
        page.click('[data-action="back"]')
        page.click('[data-action="back"]')
        settle(page)
        R.check(page.locator('.account-card').count() == 0, f'{t} déconnexion voulue : pas de carte de reconnexion')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_delete(bench, eng, dev, theme):
    """Compte e-mail : suppression après un nouveau code (connexion récente exigée)."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json())
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.click('.account-view [data-action="auth-email"]')
        page.fill('#authEmail', 'max@exemple.fr')
        page.click('[data-role="send"]')
        page.wait_for_selector('#authCode')
        page.fill('#authCode', '123456')
        settle(page)
        R.check(page.locator('.auth__notice').count() == 0, f'{t} séances sans compte d\'avant : pas d\'avertissement « Nouveau compte »')
        if page.locator('[data-action="auth-later"]').count():
            page.click('[data-action="auth-later"]')
            settle(page)
        # Session vieillie : la suppression doit redemander un code
        age_session(page)
        page.click('[data-action="account-delete"]')
        settle(page)
        R.check('confirmeras ton identité' in page.inner_text('.ios-dialog'), f'{t} suppression : confirmation d\'identité annoncée')
        R.check('Tes autres appareils seront déconnectés et garderont leurs séances.' in page.inner_text('.ios-dialog'), f'{t} suppression : autres appareils')
        tap_dialog(page, 'Supprimer mon compte')
        page.wait_for_selector('#authCode')
        R.check(calls(page, 'otp')[-1] == ['otp', 'max@exemple.fr', False], f'{t} nouveau code, sans création de compte {calls(page, "otp")[-1]}')
        R.check(page.locator('[data-action="auth-change-email"]').count() == 0, f'{t} pas de « Changer d\'adresse »')
        page.fill('#authCode', '123456')
        settle(page)
        R.check(len(calls(page, 'invoke')) == 1, f'{t} fonction delete-account appelée une fois')
        R.check('Compte supprimé' in page.inner_text('.ios-dialog'), f'{t} compte supprimé')
        tap_dialog(page, 'Les garder sur cet iPhone')
        settle(page)
        R.check(page.evaluate('account.user') is None and page.evaluate('(data.history || []).length') > 10, f'{t} déconnecté, séances gardées')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_securite_compte(bench, eng, dev, theme):
    """Compte Google : ligne E-mail « Relié » sans ajout, reconnexion avant d'ajouter un moyen, suppression
    refusée 24 h après une liaison, retrait d'Apple révoqué ; compte Apple : suppression avec un code frais."""
    t = tag(dev, theme)
    # Compte Google ancien (créé il y a 30 jours : une liaison d'aujourd'hui n'est pas « avec le compte »)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, opts={'oldAccounts': True})
        page.click('.auth .auth-btn--google')
        settle(page)
        R.check(page.locator('.auth').count() == 0 and page.evaluate('!!account.user'), f'{t} Google : compte existant, connecté')
        # Compte existant mais sans aucune donnée (synchro faite) : nouvel utilisateur, questions posées
        R.check(page.locator('.onb .onb__page--place').count() == 1, f'{t} compte existant vide : questions après la synchro')
        skip_questions(page)
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')

        # E-mail : l'adresse Google reçoit déjà les codes, rien à « ajouter »
        R.check(method_value(page, 'email') == 'Relié' and 'max@gmail.com' in page.inner_text('.method-cell--email'), f'{t} Google : e-mail « Relié » avec l\'adresse')
        page.click('.method-cell--email')
        settle(page)
        R.check('max@gmail.com' in page.inner_text('.ios-dialog') and page.locator('.auth').count() == 0, f'{t} e-mail : explication, pas d\'écran d\'ajout')
        tap_dialog(page, 'OK')
        R.check(calls(page, 'updateUser') == [], f'{t} aucun changement d\'e-mail demandé')

        # Session ancienne : nouvelle connexion avant d'ajouter Apple
        age_session(page)
        page.click('.method-cell--apple')
        settle(page)
        R.check('ajouter un moyen de connexion' in page.inner_text('.ios-dialog'), f'{t} ajout : reconnexion demandée')
        R.check(page.locator('.ios-dialog__btn', has_text='Code par e\u2011mail').count() == 1, f'{t} « Code par e-mail »')
        R.check(not one_line(page, '.ios-dialog__btn'), f'{t} boutons de la feuille sur une ligne {one_line(page, ".ios-dialog__btn")}')
        shot(page, LOT, f'12-reconnexion-ajout-{t}')
        tap_dialog(page, 'Avec Google')
        settle(page)
        R.check(calls(page, 'link') == [['link', 'apple']] and method_value(page, 'apple') == 'Relié', f'{t} Apple relié après la reconnexion')

        # Suppression refusée : moyen relié il y a moins de 24 h (rien n'est demandé à Apple ni au serveur)
        n_apple = len(calls(page, 'apple'))
        page.click('[data-action="account-delete"]')
        settle(page)
        tap_dialog(page, 'Supprimer mon compte')
        settle(page)
        dlg = page.inner_text('.ios-dialog')
        R.check('Suppression possible plus tard' in dlg and 'Un moyen de connexion vient de changer. Par sécurité, la suppression du compte sera possible à partir du ' in dlg, f'{t} suppression : date réelle donnée {dlg!r}')
        shot(page, LOT, f'13-suppression-24h-{t}')
        tap_dialog(page, 'OK')
        R.check(calls(page, 'invoke') == [] and len(calls(page, 'apple')) == n_apple, f'{t} ni connexion Apple ni appel serveur')
        # Le serveur refuse aussi (appel direct, sans passer par l'écran)
        st = page.evaluate("sb.functions.invoke('delete-account', { body: {} }).then(r => r.error?.context?.status)")
        R.check(st == 403 and page.evaluate('!!account.user'), f'{t} serveur : 403, compte intact')

        # Retrait d'Apple : connexion Apple (code frais), retrait, puis révocation
        page.click('.method-cell--apple')
        settle(page)
        tap_dialog(page, 'Retirer Apple')
        settle(page)
        inv = calls(page, 'invoke')
        R.check(method_value(page, 'apple') == 'Ajouter' and inv and inv[-1][1] == 'revoke-apple' and 'code-apple-' in inv[-1][2], f'{t} Apple retiré puis révoqué avec un code frais {inv}')
        R.check(page.locator('.ios-dialog').count() == 0, f'{t} révoqué : pas de marche à suivre à la main')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Compte Apple ancien : la suppression passe par une connexion Apple et son code tout frais
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), opts={'oldAccounts': True})
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.click('.account-view .auth-btn--apple')
        settle(page)
        age_session(page, 30 * 86400)
        st = page.evaluate("sb.functions.invoke('delete-account', { body: {} }).then(r => r.error?.context?.status)")
        R.check(st == 401 and page.evaluate('!!account.user'), f'{t} compte Apple sans code : refusé (401)')
        page.click('[data-action="account-delete"]')
        settle(page)
        R.check('Apple te demandera' in page.inner_text('.ios-dialog'), f'{t} Apple : confirmation annoncée')
        tap_dialog(page, 'Supprimer mon compte')
        settle(page)
        inv = calls(page, 'invoke')
        R.check(inv[-1][1] == 'delete-account' and 'code-apple-' in inv[-1][2], f'{t} code Apple frais envoyé {inv[-1]}')
        R.check('Compte supprimé' in page.inner_text('.ios-dialog'), f'{t} compte Apple supprimé')
        tap_dialog(page, 'Les garder sur cet iPhone')
        settle(page)
        R.check(page.evaluate('account.user') is None, f'{t} déconnecté')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_reconnect(bench, eng, dev, theme):
    """iPhone restauré : stockage revenu, session du Trousseau perdue → carte qui nomme le moyen d'avant."""
    t = tag(dev, theme)
    cache = json.dumps({'userId': OWNER_1, 'method': 'apple', 'username': 'max.dlf', 'avatar': '🦊', 'changedAt': None, 'stored': True})
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'mdlf_sync_owner': OWNER_1, 'mdlf_profile': cache, 'ppl_welcome_seen': '1'}, opts={'oldAccounts': True})
        settle(page)
        card = page.locator('.account-card')
        txt = card.inner_text() if card.count() else ''
        R.check('Reprends ta sauvegarde' in txt and 'Tu étais connecté avec Apple · max.dlf' in txt, f'{t} carte de reconnexion {txt!r}')
        R.check(lines(page, '.account-card__title') == 1, f'{t} titre de la carte sur une ligne')
        R.check(small_targets(page, '.account-card button') == 0, f'{t} reconnexion : cibles de 44 pt')
        R.check(in_view(page, '.hero__btn'), f'{t} reconnexion : « Démarrer » visible')
        shot(page, LOT, f'6b-carte-reconnexion-{t}')
        page.click('[data-action="go-settings"]')
        page.wait_for_selector('.settings-view')
        R.check('Reconnecte-toi' in page.inner_text('.account-cell'), f'{t} Réglages : cellule « Reconnecte-toi »')
        page.click('.account-cell')
        page.wait_for_selector('.account-view')
        R.check('Tu étais connecté avec Apple · max.dlf' in page.inner_text('.account-hero'), f'{t} Compte : moyen d\'avant rappelé')
        shot(page, LOT, f'7b-compte-reconnexion-{t}')
        page.click('[data-action="back"]')
        page.click('[data-action="back"]')
        page.wait_for_selector('.account-card')
        # Le compte a déjà toutes les séances sauf la plus récente : le toast compte ce qui part vraiment
        page.evaluate("""__sb.remoteRows = data.history.slice(1).map(h => ({ id: h.id, data: sessionPayload(h), deleted_at: null, updated_at: new Date().toISOString() }))""")
        page.click('[data-action="account-reconnect"]')
        settle(page)
        R.check(page.evaluate('account.user?.id') == OWNER_1 and calls(page, 'apple'), f'{t} « Me reconnecter avec Apple » : même compte')
        R.check(page.locator('.ios-dialog').count() == 0, f'{t} même compte : pas de feuille de fusion')
        toast = toast_text(page)
        sent = sum(c[1] for c in calls(page, 'upsert'))
        R.check(toast == '1 séance enregistrée' and sent == 1, f'{t} toast : séances réellement envoyées ({toast!r}, {sent} envoyée)')
        R.check(page.locator('.account-card').count() == 0, f'{t} connecté : carte retirée')
        shot(page, LOT, f'6c-toast-connexion-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Carte fermée : plus proposée
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'mdlf_sync_owner': OWNER_1, 'mdlf_profile': cache, 'ppl_welcome_seen': '1'})
        page.click('[data-action="account-reconnect-close"]')
        settle(page)
        page.reload()
        page.wait_for_selector('#app > *')
        settle(page)
        R.check(page.locator('.account-card').count() == 0, f'{t} carte de reconnexion fermée pour de bon')


def t_second_account(bench, eng, dev, theme):
    """Nouvel iPhone, autre moyen qu'avant : le compte vide créé par erreur est supprimé à l'annulation."""
    t = tag(dev, theme)
    # Écran du pseudo : « Annuler ce compte et me reconnecter autrement »
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        page.click('.auth .auth-btn--google')
        page.wait_for_selector('#authUsername')
        uid = page.evaluate('account.user.id')
        page.click('[data-action="auth-cancel-account"]')
        settle(page)
        inv = calls(page, 'invoke')
        R.check(inv and inv[-1][1] == 'delete-account' and page.evaluate('id => !__sb.users[id]', uid), f'{t} compte vide supprimé sur le serveur {inv}')
        R.check(page.evaluate('account.user') is None and ls(page, 'mdlf_sync_owner') is None, f'{t} déconnecté, appareil détaché')
        R.check(welcome_open(page), f'{t} retour aux moyens de connexion')
        R.check(ls(page, 'ppl_welcome_seen') is None, f'{t} aucun choix fait : Bienvenue reviendra au prochain lancement')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Compte d'avant connu sur l'iPhone (rattachement, cache) : avertissement court, puis « Me reconnecter
    # autrement » rend l'iPhone à l'ancien compte (rattachement et cache restaurés)
    cache = json.dumps({'userId': 'ancien-compte', 'method': 'apple', 'username': 'max.dlf', 'avatar': '🦊', 'changedAt': None, 'stored': True})
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, extra={'mdlf_sync_owner': 'ancien-compte', 'mdlf_profile': cache})
        page.wait_for_selector('.auth .auth-btn--google')
        page.click('.auth .auth-btn--google')
        page.wait_for_selector('#authUsername')
        settle(page)
        notice = page.locator('.auth__notice')
        R.check(notice.count() == 1 and notice.locator('p').inner_text() == NEW_ACCOUNT_NOTICE and notice.locator('button').inner_text() == 'Me reconnecter autrement', f'{t} indice d\'un ancien compte : avertissement court')
        R.check(page.locator('.auth__again--link').count() == 0, f'{t} avertissement : pas de ligne en plus')
        R.check(in_view(page, '[data-role="save"]'), f'{t} avertissement : « Continuer » visible sans défiler')
        R.check(not overflowing(page), f'{t} aucun texte coupé {overflowing(page)}')
        shot(page, LOT, f'4c-pseudo-avertissement-{t}')
        page.click('[data-action="auth-cancel-account"]')
        settle(page)
        R.check(ls(page, 'mdlf_sync_owner') == 'ancien-compte' and ls(page, 'mdlf_profile') == cache, f'{t} annulé : ancien compte et son cache rendus')
        R.check(page.evaluate('account.user') is None and welcome_open(page), f'{t} annulé : déconnecté, moyens de connexion')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Compte créé il y a plus de 10 min : « Annuler » le dit (et renvoie vers la suppression)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, extra={'mdlf_sync_owner': 'ancien-compte', 'mdlf_profile': cache})
        page.wait_for_selector('.auth .auth-btn--google')
        page.click('.auth .auth-btn--google')
        page.wait_for_selector('#authUsername')
        page.evaluate("account.user.created_at = new Date(Date.now() - 11 * 60_000).toISOString()")
        page.click('[data-action="auth-cancel-account"]')
        settle(page)
        notice = page.locator('.auth__notice')
        txt = notice.inner_text().strip() if notice.count() == 1 else ''
        R.check(txt == CANCEL_EXPIRED, f'{t} annulation après 10 min : {txt!r}')
        R.check(page.locator('.auth__notice button, .auth__again--link, [data-action="auth-cancel-account"]').count() == 0 and NEW_ACCOUNT_NOTICE not in page.inner_text('.auth'),
                f'{t} annulation après 10 min : plus de « Nouveau compte créé » ni de « Me reconnecter autrement »')
        R.check(not overflowing(page), f'{t} aucun texte coupé {overflowing(page)}')
        R.check(calls(page, 'invoke') == [] and page.evaluate('!!account.user'), f'{t} rien de supprimé, toujours connecté')
        shot(page, LOT, f'4d-annuler-expire-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Feuille de fusion, « Annuler » : le compte qui vient d'être créé est supprimé, l'iPhone reste à l'ancien
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'mdlf_sync_owner': 'ancien-compte', 'ppl_welcome_seen': '1'})
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.click('.account-view .auth-btn--apple')
        settle(page)
        txt = page.inner_text('.ios-dialog')
        R.check('les retirer les supprimerait' in txt and 'exporte' not in txt, f'{t} feuille de fusion simplifiée {txt!r}')
        R.check(page.evaluate('account.user') is None and page.locator('.account-view .auth-btn').count() == 3, f'{t} pendant le choix : l\'écran derrière ne montre pas encore le nouveau compte')
        shot(page, LOT, f'12b-fusion-{t}')
        tap_dialog(page, 'Annuler')
        settle(page)
        inv = calls(page, 'invoke')
        R.check(inv and inv[-1][1] == 'delete-account' and 'code-apple-' in inv[-1][2], f'{t} compte neuf supprimé (preuve Apple) {inv}')
        R.check(page.evaluate('Object.keys(__sb.users).length') == 0, f'{t} aucun compte vide laissé')
        R.check(ls(page, 'mdlf_sync_owner') == 'ancien-compte' and ls(page, 'mdlf_signed_out') is None, f'{t} iPhone toujours rattaché à l\'ancien compte')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_session_ended(bench, eng, dev, theme):
    """Compte supprimé sur un autre appareil : carte « Ta session a pris fin » qui nomme le moyen d'avant, puis
    la reconnexion crée un autre compte et la feuille de fusion dit que les séances ne sont nulle part ailleurs."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}, opts={'oldAccounts': True})
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.click('.account-view .auth-btn--apple')
        settle(page)
        uid = page.evaluate('account.user.id')
        R.check(page.evaluate('accountPendingCount(account.user.id)') == 0, f'{t} tout est sauvegardé')
        page.evaluate("document.querySelector('.toast')?.remove(); delete __sb.users[account.user.id]; __sb.endSession()")
        settle(page)
        R.check(page.evaluate('account.user') is None and ls(page, 'mdlf_session_ended') == '1' and ls(page, 'mdlf_sync_owner') == uid, f'{t} session finie hors de l\'app : retenue, iPhone toujours rattaché')
        R.check(ls(page, f'mdlf_sync_{uid}') is not None, f'{t} état de synchro gardé (reconnexion au même compte possible)')
        R.check(ls(page, 'mdlf_signed_out') is None, f'{t} pas une déconnexion voulue')
        page.click('[data-action="back"]')
        page.wait_for_selector('.account-card')
        card = page.locator('.account-card').inner_text()
        R.check('Déconnecté' in card and SESSION_ENDED in card and 'Tu étais connecté avec Apple' in card, f'{t} carte « Connexion expirée » {card!r}')
        R.check(page.locator('.account-card [data-action="account-reconnect"]').inner_text().strip() == 'Me reconnecter avec Apple', f'{t} carte : « Me reconnecter avec Apple »')
        R.check('autre appareil' not in card, f'{t} carte : pas de « déconnecté sur un autre appareil »')
        R.check(small_targets(page, '.account-card button') == 0, f'{t} carte : cibles de 44 pt')
        R.check(in_view(page, '.hero__btn'), f'{t} carte : « Démarrer » visible')
        shot(page, LOT, f'6d-carte-session-finie-{t}')
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        hero = page.inner_text('.account-hero')
        R.check('Déconnecté' in hero and SESSION_ENDED in hero and 'Tu étais connecté avec Apple' in hero, f'{t} écran Compte : session finie, moyen d\'avant {hero!r}')
        R.check(above_tabbar(page, '.account-view .auth-btn--mail'), f'{t} moyens visibles au-dessus de la barre d\'onglets')
        shot(page, LOT, f'7c-compte-session-finie-{t}')
        page.click('[data-action="back"]')
        page.wait_for_selector('.account-card')
        # Compte supprimé : Apple crée un autre compte, les séances ne sont plus comptées comme sauvegardées
        page.click('.account-card [data-action="account-reconnect"]')
        page.wait_for_selector('.ios-dialog')
        txt = page.inner_text('.ios-dialog')
        R.check('enregistrées nulle part ailleurs' in txt and 'restent sur l\'autre compte' not in txt, f'{t} fusion : « nulle part ailleurs » {txt!r}')
        shot(page, LOT, f'12c-fusion-session-finie-{t}')
        page.evaluate('__sb.upserted = []')
        tap_dialog(page, 'Les ajouter à ce compte')
        settle(page)
        R.check(page.evaluate('account.user?.id') not in (None, uid) and ls(page, 'mdlf_session_ended') is None, f'{t} nouveau compte : carte retirée')
        up = page.evaluate('__sb.upserted.filter(r => r.data && r.data.exercises)')
        n = page.evaluate('data.history.length')
        R.check(len(up) == n and not any(r['deleted_at'] for r in up), f'{t} toutes les séances ajoutées au nouveau compte, aucune suppression ({len(up)}/{n})')
        R.check(ls(page, f'mdlf_sync_{uid}') is None, f'{t} état du compte supprimé effacé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_session_ended_same_account(bench, eng, dev, theme):
    """Connexion expirée (le compte existe encore) puis « Me reconnecter avec Apple » : même compte, rien
    d'écrasé ; la séance corrigée sur l'iPhone et celle supprimée ici partent au compte."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}, opts={'oldAccounts': True})
        page.evaluate("""__sb.remoteRows = data.history.map(h => ({ id: h.id, data: JSON.parse(JSON.stringify(sessionPayload(h))), deleted_at: null, updated_at: new Date().toISOString() }))""")
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.click('.account-view .auth-btn--apple')
        settle(page)
        uid = page.evaluate('account.user.id')
        R.check(not page.evaluate('__sb.upserted || []'), f'{t} tout était déjà sur le compte')
        page.evaluate("document.querySelector('.toast')?.remove(); __sb.endSession()")
        settle(page)
        # Pendant ce temps, sur l'iPhone : une séance corrigée, une autre supprimée
        fixed, gone = page.evaluate("""() => { const h = data.history[0]; h.exercises[0].sets[0].reps = '99';
            const gone = data.history[1].id; data.history.splice(1, 1); save(true); return [h.id, gone]; }""")
        page.click('[data-action="back"]')
        page.wait_for_selector('.account-card [data-action="account-reconnect"]')
        page.click('.account-card [data-action="account-reconnect"]')
        settle(page)
        R.check(page.evaluate('account.user?.id') == uid and page.locator('.ios-dialog').count() == 0, f'{t} même compte, pas de feuille de fusion')
        local = page.evaluate("""([f, g]) => ({ reps: data.history.find(h => h.id === f)?.exercises[0].sets[0].reps, back: data.history.some(h => h.id === g) })""", [fixed, gone])
        R.check(local['reps'] == '99', f'{t} correction gardée sur l\'iPhone (pas écrasée par le compte) {local}')
        R.check(not local['back'], f'{t} séance supprimée ici : pas revenue')
        up = page.evaluate('__sb.upserted')
        sent_fix = [r for r in up if r['id'] == fixed and not r['deleted_at']]
        sent_del = [r for r in up if r['id'] == gone and r['deleted_at']]
        R.check(sent_fix and sent_fix[-1]['data']['exercises'][0]['sets'][0]['reps'] == '99', f'{t} correction envoyée au compte')
        R.check(sent_del and len(up) == 2, f'{t} suppression envoyée au compte, rien d\'autre ({len(up)} lignes)')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_cancel_restores_state(bench, eng, dev, theme):
    """« Les ajouter à ce compte » puis « Me reconnecter autrement » : l'iPhone retrouve l'ancien compte avec son
    état de synchro ; après « Les retirer de cet iPhone » (appareil vidé), l'état n'est pas rendu."""
    t = tag(dev, theme)
    cache = json.dumps({'userId': 'ancien-compte', 'method': 'apple', 'username': 'max.dlf', 'avatar': '🦊', 'changedAt': None, 'stored': True})
    for choice, kept in (('Les ajouter à ce compte', True), ('Les retirer de cet iPhone', False)):
        with bench.page(eng, dev, theme) as page:
            open_app(page, theme, ppl_v2_today_json(), extra={'mdlf_sync_owner': 'ancien-compte', 'mdlf_profile': cache, 'ppl_welcome_seen': '1'})
            meta = page.evaluate("""() => { const m = JSON.stringify({ userId: 'ancien-compte', cursor: '2026-10-20T10:00:00Z', profileHash: null, profileAt: null,
                pushed: Object.fromEntries(data.history.map(h => [h.id, syncHash(sessionPayload(h))])) });
                localStorage.setItem('mdlf_sync_ancien-compte', m); return m; }""")
            page.evaluate("navigate('account')")
            page.wait_for_selector('.account-view')
            page.click('.account-view .auth-btn--google')
            page.wait_for_selector('.ios-dialog')
            tap_dialog(page, choice)
            page.wait_for_selector('#authUsername')
            settle(page)
            R.check(ls(page, 'mdlf_sync_ancien-compte') is None, f'{t} {choice} : état de l\'ancien compte effacé pendant le nouveau')
            page.click('[data-action="auth-cancel-account"]')
            settle(page)
            R.check(page.evaluate('account.user') is None and ls(page, 'mdlf_sync_owner') == 'ancien-compte', f'{t} {choice} puis annuler : ancien compte rendu')
            got = ls(page, 'mdlf_sync_ancien-compte')
            R.check((got == meta) if kept else (got is None), f'{t} {choice} puis annuler : état de synchro {"rendu" if kept else "pas rendu"}')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def back_info(page):
    """Bouton retour de la barre : texte affiché, chevron seul, nom de l'écran, écart avec le titre."""
    return page.evaluate("""() => { const b = document.querySelector('.navbar .navbar__back'); const l = b.querySelector('.navbar__back-label');
        const t = b.closest('.navbar__bar').querySelector('.navbar__title'); const r = document.createRange(); r.selectNodeContents(t);
        const lr = l.getBoundingClientRect();
        return { text: l.textContent, icon: b.classList.contains('navbar__back--icon'), shown: lr.width > 0, cut: l.scrollWidth > l.clientWidth + 1,
                 aria: b.getAttribute('aria-label'), gap: r.getBoundingClientRect().left - lr.right }; }""")


def t_back_label(bench, eng, dev, theme):
    """Écran Compte : bouton retour avec un libellé quel que soit le chemin (Réglages ou carte de l'accueil),
    titre de l'écran précédent s'il tient (8 pt d'écart avec le titre), sinon « Retour » comme iOS."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), opts={'oldAccounts': True})
        page.click('[data-action="go-settings"]')
        page.wait_for_selector('.settings-view')
        page.click('.account-cell')
        page.wait_for_selector('.account-view')
        settle(page)
        b = back_info(page)
        R.check(b['shown'] and not b['icon'] and not b['cut'] and b['gap'] >= 8 and b['text'] in ('Réglages', 'Retour'), f'{t} Réglages › Compte : libellé visible {b}')
        if dev == 'iPhone 13':
            R.check(b['text'] == 'Réglages', f'{t} iPhone 13 : « ‹ Réglages » {b}')
        R.check(b['aria'] == 'Retour : Réglages', f'{t} nom de l\'écran précédent pour VoiceOver {b}')
        shot(page, LOT, f'8-compte-depuis-reglages-{t}')
        page.click('[data-action="back"]')
        page.click('[data-action="back"]')
        page.wait_for_selector('.account-card [data-action="go-account"]')
        page.click('.account-card [data-action="go-account"]')
        page.wait_for_selector('.account-view')
        settle(page)
        b = back_info(page)
        R.check(b['shown'] and not b['icon'] and not b['cut'] and b['gap'] >= 8 and b['text'] in ('Entraînement', 'Retour'), f'{t} carte › Compte : libellé visible {b}')
        R.check(b['aria'] == 'Retour : Entraînement', f'{t} carte › Compte : nom de l\'écran précédent pour VoiceOver {b}')
        shot(page, LOT, f'8-compte-depuis-carte-{t}')
        # Redessiné après la connexion (alerte et calque fermés) : toujours un libellé
        page.click('.account-view .auth-btn--apple')
        settle(page)
        b = back_info(page)
        R.check(b['shown'] and not b['icon'] and b['gap'] >= 8, f'{t} après la connexion : libellé visible {b}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_icloud_only(bench, eng, dev, theme):
    """Nouvel iPhone restauré seulement depuis la copie iCloud de l'app (ppl_v2, sans stockage web) : la carte
    de reconnexion vient des données."""
    t = tag(dev, theme)
    d = json.loads(ppl_v2_today_json())
    d['lastAccount'] = {'method': 'google', 'username': 'max.dlf'}
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d), extra={'ppl_welcome_seen': '1'})
        page.wait_for_selector('.account-card')
        txt = page.locator('.account-card').inner_text()
        R.check('Reprends ta sauvegarde' in txt and 'Tu étais connecté avec Google · max.dlf' in txt and 'Me reconnecter avec Google' in txt, f'{t} copie iCloud seule : carte de reconnexion {txt!r}')
        R.check(lines(page, '.account-card__title') == 1, f'{t} titre de la carte sur une ligne')
        shot(page, LOT, f'6e-carte-copie-icloud-{t}')
        # Rien de cette clé ne part au serveur
        R.check(page.evaluate("!('lastAccount' in profilePayload(data)) && SYNC_LOCAL_ONLY.includes('lastAccount')"), f'{t} lastAccount jamais envoyé')
        page.click('[data-action="account-reconnect-close"]')
        settle(page)
        R.check('"signedOut":true' in ls(page, 'ppl_v2'), f'{t} carte fermée : retenu dans les données (copie iCloud)')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Un AUTRE compte se connecte (Apple, la copie vient d'un compte Google) : feuille neutre, rien de promis
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d), extra={'ppl_welcome_seen': '1'}, opts={'oldAccounts': True})
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.click('.account-view .auth-btn--apple')
        page.wait_for_selector('.ios-dialog')
        txt = page.inner_text('.ios-dialog')
        R.check('viennent de ton compte précédent (Google · max.dlf). Les ajouter à ce compte ?' in txt, f'{t} copie iCloud, autre compte : feuille neutre {txt!r}')
        R.check('nulle part ailleurs' not in txt and 'restent sur l\'autre compte' not in txt, f'{t} copie iCloud : rien de promis')
        shot(page, LOT, f'12d-fusion-copie-icloud-{t}')
        tap_dialog(page, 'Les ajouter à ce compte')
        settle(page)
        R.check(page.evaluate('!!account.user') and page.evaluate('data.history.length') > 10, f'{t} séances gardées et ajoutées')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')

    # Le MÊME compte (Google, même pseudo) : pas de feuille
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, json.dumps(d), extra={'ppl_welcome_seen': '1'}, opts={'oldAccounts': True})
        page.evaluate("__sb.profiles['%s'] = { username: 'max.dlf', avatar_emoji: '🦊', username_changed_at: null }" % OWNER_1)
        page.click('.account-card [data-action="account-reconnect"]')
        settle(page)
        R.check(page.evaluate('account.user?.id') == OWNER_1 and page.locator('.ios-dialog').count() == 0, f'{t} copie iCloud, même compte : pas de feuille')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_offline(bench, eng, dev, theme):
    """Hors ligne : « Pas d'Internet » pour Apple, synchro relancée au retour du réseau."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, opts={'oldAccounts': True})
        page.context.set_offline(True)
        page.click('.auth .auth-btn--apple')
        settle(page)
        err = page.locator('#authError').inner_text()
        R.check('Pas d\'Internet' in err and not calls(page, 'apple'), f'{t} Apple hors ligne : {err!r}')
        page.context.set_offline(False)
        page.click('.auth .auth-btn--apple')
        settle(page)
        R.check(page.evaluate('!!account.user'), f'{t} connecté une fois en ligne')
        settle(page)
        page.context.set_offline(True)
        n = len(calls(page, 'db'))
        page.context.set_offline(False)
        settle(page)
        R.check(len(calls(page, 'db')) > n, f'{t} réseau revenu : synchro relancée')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_avatar_refuse(bench, eng, dev, theme):
    """Emoji pas encore dans la liste blanche du serveur : erreur propre, rien de cassé."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, opts={'oldAccounts': True, 'refuseAvatars': ['🦬']})
        # Compte retrouvé avec ses séances : elles arrivent par la première synchro, pas de questions
        page.evaluate("""__sb.remoteRows = [{ id: 'r1', updated_at: new Date().toISOString(), deleted_at: null,
            data: { date: Date.now() - 86400000, category: 'push', programme: 'ppl', exercises: [{ name: 'Squat', sets: [{ weight: '60', reps: '8' }] }] } }]""")
        page.click('.auth .auth-btn--apple')
        settle(page)
        R.check(page.evaluate('data.history.length') == 1 and page.locator('.onb').count() == 0, f'{t} compte retrouvé avec ses séances : pas de questions')
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        edit_avatar(page)
        page.wait_for_selector('.avatar-grid')
        page.click('.avatar-pick[aria-label="Bison"]')
        page.click('[data-action="auth-avatar-done"]')
        settle(page)
        err = page.locator('#authError').inner_text()
        R.check('pas encore disponible' in err and page.locator('.avatar-grid').count() == 1, f'{t} avatar refusé par le serveur : {err!r}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_pwa(bench, eng, dev, theme):
    """Navigateur (PWA) : rien du compte n'apparaît."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
        seed(page, theme, None)
        settle(page)
        R.check(page.locator('.auth').count() == 0 and page.locator('.account-card').count() == 0, f'{t} PWA : ni Bienvenue ni carte')
        R.check(page.locator('.onb .onb__page--place').count() == 1, f'{t} PWA : questions du premier lancement directement')
        skip_questions(page)
        page.click('[data-action="go-settings"]')
        page.wait_for_selector('.settings-view')
        R.check(page.locator('.account-cell').count() == 0, f'{t} PWA : pas de cellule compte')



# Synchro de l'appareil : fin de celle lancée par la connexion, puis une complète
SYNC = """async () => { while (account.syncing) await new Promise(r => setTimeout(r, 30)); return await syncNow(); }"""
# Faux serveur d'un appareil recopié sur l'autre (deux pages, deux faux serveurs : même compte, même document de profil,
# mêmes séances), comme le vrai serveur partagé entre l'iPad et l'iPhone
SERVER_OUT = """() => ({ me: __sb.meId?.() || null, docs: __sb.docs || {}, docAt: __sb.docAt || {},
    rows: [...(__sb.remoteRows || []), ...(__sb.upserted || []).map(u => ({ id: u.id, data: u.data, deleted_at: u.deleted_at, updated_at: new Date().toISOString() }))] })"""
SERVER_IN = """s => { __sb.docs = JSON.parse(JSON.stringify(s.docs)); __sb.docAt = { ...s.docAt };
    const byId = new Map(s.rows.map(r => [r.id, r])); __sb.remoteRows = [...byId.values()]; __sb.upserted = []; }"""


def t_deux_appareils(bench, eng, dev, theme):
    """Erreur 50 : même compte sur un iPad et un iPhone. Exercice ajouté au programme sur l'iPad, séance faite hors ligne
    sur l'iPhone : à la synchro, l'exercice reste (fusion à trois voies, js/data/sync.js), la séance aussi, sans doublon."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as ipad, bench.page(eng, dev, theme) as iphone:
        # iPad : données existantes, connexion (le compte vide prend son profil)
        open_app(ipad, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
        ipad.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); }"); settle(ipad)
        R.check(ipad.evaluate(SYNC), f'{t} iPad : première synchro')
        # iPhone neuf, même compte : il reprend le programme du compte (mêmes identifiants d'exercices)
        open_app(iphone, theme, None, extra={'ppl_welcome_seen': '1'})
        iphone.evaluate(SERVER_IN, ipad.evaluate(SERVER_OUT))
        iphone.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); }"); settle(iphone)
        R.check(iphone.evaluate(SYNC), f'{t} iPhone : première synchro')
        same = ipad.evaluate('__sb.meId()') == iphone.evaluate('__sb.meId()')
        prog, cat = ipad.evaluate("[data.activeProgramme, Object.keys(prog().exercises)[0]]")
        ids = "p => p.exercises[%s].map(e => e.id)" % json.dumps(cat)
        before = ipad.evaluate("(%s)(data.programmes[%s])" % (ids, json.dumps(prog)))
        R.check(same and iphone.evaluate("(%s)(data.programmes[%s])" % (ids, json.dumps(prog))) == before,
                f'{t} même compte, même programme sur les deux appareils')

        # iPad : exercice ajouté au programme, envoyé
        ipad.evaluate("""([p, c]) => { data.programmes[p].exercises[c].push({ ...makeExercise('Pec deck', 3), id: 'pecdeck1' }); save(); }""", [prog, cat])
        R.check(ipad.evaluate(SYNC), f'{t} iPad : exercice ajouté envoyé')
        # iPhone hors ligne : séance de cette séance type faite (historique, délai, dernière charge), sans synchro
        iphone.evaluate("""([p, c]) => {
            const ex = data.programmes[p].exercises[c][0], date = Date.now() - 60000;
            data.history.unshift({ id: 'iph-seance-1', programme: p, category: c, date, duration: 2400000,
              exercises: [{ exId: ex.id, name: ex.name, sets: [{ weight: '82.5', reps: '6' }] }] });
            data.programmes[p].timers[c] = date; recomputePRFromHistory(data); save(); }""", [prog, cat])
        # Retour du réseau : l'iPhone reçoit le profil de l'iPad, fusionne, renvoie
        iphone.evaluate(SERVER_IN, ipad.evaluate(SERVER_OUT))
        R.check(iphone.evaluate(SYNC), f'{t} iPhone : synchro au retour du réseau')
        after = iphone.evaluate("(%s)(data.programmes[%s])" % (ids, json.dumps(prog)))
        R.check(after == before + ['pecdeck1'], f'{t} iPhone : exercice de l\'iPad gardé, rien en double {len(before)} → {len(after)}')
        R.check(iphone.evaluate("([p, c]) => data.programmes[p].exercises[c][0].lastWeight", [prog, cat]) == '82.5',
                f'{t} iPhone : dernière charge de sa séance gardée')
        sent = iphone.evaluate("([p, c, me]) => __sb.docs[me].programmes[p].exercises[c].map(e => e.id)", [prog, cat, iphone.evaluate('__sb.meId()')])
        R.check(sent == after, f'{t} iPhone : profil fusionné renvoyé au compte')
        # L'iPad reçoit à son tour : exercice gardé, séance de l'iPhone reçue
        ipad.evaluate(SERVER_IN, iphone.evaluate(SERVER_OUT))
        R.check(ipad.evaluate(SYNC), f'{t} iPad : synchro')
        R.check(ipad.evaluate("(%s)(data.programmes[%s])" % (ids, json.dumps(prog))) == after
                and ipad.evaluate("data.history.some(h => h.id === 'iph-seance-1')"), f'{t} iPad : même programme, séance de l\'iPhone reçue')
        # À l'écran de l'iPhone : la séance type liste le nouvel exercice
        iphone.evaluate("c => navigate(makeRoute('editor', c))", cat); settle(iphone)
        R.check('Pec deck' in iphone.inner_text('#app'), f'{t} iPhone : « Pec deck » à l\'écran de la séance type')
        shot(iphone, LOT, f'8-deux-appareils-{t}')
        R.check(not ipad.errors and not iphone.errors, f'{t} aucune erreur JS {(ipad.errors + iphone.errors)[:2]}')

run_main(R, [t_welcome, t_code, t_code_revue, t_restore, t_reconnect, t_second_account, t_session_ended, t_session_ended_same_account,
          t_cancel_restores_state, t_back_label, t_icloud_only, t_offline, t_avatar_refuse, t_compte, t_delete, t_securite_compte, t_pwa,
          t_deux_appareils])
