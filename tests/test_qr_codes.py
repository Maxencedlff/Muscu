"""QR codes partageables (docs/PARRAINAGE.md, « Liens d'invitation et QR codes »), en sombre et en clair :
- coach : cellule « QR code » dans Réglages › Coach et Mes élèves › Invitations ; écran plein, carte blanche en sombre
  comme en clair, Partager (bouton plein, seul orange) et Enregistrer l'image ; le QR affiché, l'image partagée et le
  QR de l'affiche (story et carré) relus par le décodeur jsQR (tests/vendor/jsqr) : https://mdlf.app/c/<code> ;
- élève : « Mon QR code » dans Social › Mon profil et sous « Inviter un ami » du fil vide ; QR relu : /p/<pseudo> ;
- liens reçus (lien universel simulé : openInviteLink) : code coach → aperçu « Rejoindre » sans adhérer ; code
  révoqué → refusé par le serveur, aucun aperçu ; ami → Social, pseudo cherché ; sans compte → « Se connecter » ;
- site du coach (une fois, Chromium) : bouton « QR code », QR relu, Imprimer (feuille d'impression : le QR seul),
  Enregistrer l'image (PNG relu).
Faux serveur (tests/fake_account.py), aucun réseau. Captures : $PPL_SCRATCH/shots/lotqr_codes/.
Lancer : PPL_URL=http://127.0.0.1:8779/ PPL_DEVICES="iPhone 13,Pixel 7" python3 tests/test_qr_codes.py
"""
import base64
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'qr_codes'
R = Results(LOT)
NOW = local_ms(2026, 12, 2, 10, tz=PARIS)
HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, 'vendor', 'jsqr', 'jsQR.js'), encoding='utf-8') as fh:
    JSQR = fh.read()
WHITE = 'rgb(255, 255, 255)'

FAKE_SHARE = """() => { window.__shared = [];
  Native.shareImage = async (dataUrl, name) => { window.__shared.push({ name, dataUrl }); return 'shared'; }; }"""
# Décodeur posé dans la page par le protocole de test (jamais servi par l'app) ; decode(source) : texte du QR, ou null
INSTALL_DECODER = "() => { if (window.__jsQR) return; " + JSQR + "\n; window.__jsQR = window.jsQR || (typeof module === 'object' && module.exports); }"
DECODE = """async src => {
  let img = src;
  if (typeof src === 'string') { img = new Image(); img.src = src; await img.decode(); }
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const r = window.__jsQR(d.data, c.width, c.height);
  return r ? r.data : null; }"""


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)
    page.evaluate(INSTALL_DECODER)
    page.evaluate(FAKE_SHARE)


def signin(page, username):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add');
        await accountSaveProfile({ username: u, avatar: '🦁' }); await socialEnable(true); }""", username)
    settle(page)


def decode_selector(page, sel):
    return page.evaluate(f"async () => ({DECODE})(document.querySelector({json.dumps(sel)}))")


def decode_url(page, url):
    return page.evaluate(f"async u => ({DECODE})(u)", url)


def small_targets(page, sel):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled)
        .filter(e => getComputedStyle(e).visibility !== 'hidden')
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
        .map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", sel)


def open_qr(page, action, t):
    page.locator(f'[data-action="{action}"]').first.scroll_into_view_if_needed()
    page.click(f'[data-action="{action}"]')
    page.wait_for_selector('.sheet-root--qr .qr-full__img', timeout=8000)
    page.wait_for_function("() => !document.querySelector('.sheet-root--qr [data-action=qr-share]').disabled", timeout=8000)
    settle(page)
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} écran du QR : pas de défilement horizontal')
    st = small_targets(page, '.sheet-root--qr button')
    R.check(not st, f'{t} écran du QR : cibles de 44 pt {st}')
    bg = page.evaluate("getComputedStyle(document.querySelector('.qr-full__card')).backgroundColor")
    R.check(bg == WHITE, f'{t} carte du QR blanche quel que soit le thème ({bg})')
    vis = page.evaluate("""() => { const b = document.querySelector('.sheet-root--qr [data-action=qr-save]').getBoundingClientRect();
        return b.bottom <= innerHeight + 0.5 && b.top >= 0; }""")
    R.check(vis, f'{t} Partager et Enregistrer l\'image visibles sans défiler')
    # Orange réservé aux boutons pleins : Partager plein, Enregistrer l'image sans orange
    prim = page.evaluate("getComputedStyle(document.querySelector('.sheet-root--qr [data-action=qr-share]')).backgroundColor")
    sec = page.evaluate("[getComputedStyle(document.querySelector('.sheet-root--qr [data-action=qr-save]')).backgroundColor, getComputedStyle(document.querySelector('.sheet-root--qr [data-action=qr-save]')).color]")
    R.check(prim not in sec, f'{t} couleur du bouton plein absente du bouton secondaire ({prim} / {sec})')


def close_qr(page):
    page.click('.sheet-root--qr .sheet__btn--cancel')
    page.wait_for_selector('.sheet-root--qr', state='detached', timeout=5000)


def t_coach_qr(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'camille_coach')
        page.evaluate("async () => { __sb.makeCoach(__sb.meId()); await coachRefresh(); await coachProRefresh({ minAge: 0 }); }")
        code = page.evaluate('coachPro.code')
        link = f'https://mdlf.app/c/{code}'
        # Réglages › Coach : « QR code » sous le code
        page.evaluate("navigate('coach')")
        page.wait_for_selector('[data-action="qr-open-coach"]', timeout=8000)
        order = page.evaluate("""() => [...document.querySelectorAll('.coach-code-cell, [data-action=qr-open-coach], [data-action=coach-poster-open]')]
            .map(e => e.dataset.action || 'code')""")
        R.check(order[:3] == ['code', 'qr-open-coach', 'coach-poster-open'], f'{t} Réglages › Coach : code, QR code, affiche ({order})')
        page.locator('[data-action="qr-open-coach"]').scroll_into_view_if_needed()
        shot(page, LOT, f'{t}-1-reglages-coach')
        open_qr(page, 'qr-open-coach', t)
        R.check(decode_selector(page, '.qr-full__img') == link, f'{t} QR affiché relu : {link}')
        cap = page.inner_text('.qr-full__caption')
        R.check(cap == f'{code[:4]}-{code[4:8]}-{code[8:]}', f'{t} code sous le QR ({cap})')
        shot(page, LOT, f'{t}-2-qr-coach')
        page.click('.sheet-root--qr [data-action="qr-share"]')
        page.wait_for_function('window.__shared.length === 1', timeout=5000)
        sh = page.evaluate('window.__shared[0]')
        R.check(sh['name'] == 'mdlf-qr-coach.png', f'{t} image partagée : {sh["name"]}')
        R.check(decode_url(page, sh['dataUrl']) == link, f'{t} image partagée relue : le même lien')
        page.click('.sheet-root--qr [data-action="qr-save"]')
        page.wait_for_function('window.__shared.length === 2', timeout=5000)
        close_qr(page)
        # Mes élèves › Invitations : la même cellule
        page.evaluate("navigate('coach-students')")
        page.wait_for_selector('[data-action="qr-open-coach"]', timeout=8000)
        R.check(page.locator('[data-action="qr-open-coach"]').count() == 1, f'{t} Mes élèves › Invitations : « QR code »')
        # Affiche (story et carré) : le QR de la carte du code relu, même lien
        for fmt in ('story', 'square'):
            got = page.evaluate(f"""async () => {{ const c = document.createElement('canvas'), icon = await loadImage('icon-192.png');
                const m = coachPosterModel({{ name: 'Camille Martin', specialty: '', username: 'camille_coach', code: coachPro.code, badge: false, hasPhoto: false,
                  silhouette: 'female', neutral: false, form: null }});
                drawCoachPosterArt(c, m, {{ icon, qr: qrMatrix(coachInviteLink(coachPro.code), 'H') }}, {{ format: '{fmt}', layout: 'hero' }});
                return ({DECODE})(c); }}""")
            R.check(got == link, f'{t} affiche {fmt} : QR relu ({got})')


def t_eleve_qr(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'lea_92')
        # Fil vide : « Montrer mon QR code » sous « Inviter un ami »
        page.evaluate("routeTo('friends')")
        page.wait_for_selector('.social-qr-btn', timeout=8000)
        R.check(page.evaluate("""() => { const a = document.querySelector('[data-action=social-invite]').getBoundingClientRect(),
            b = document.querySelector('.social-qr-btn').getBoundingClientRect(); return b.top >= a.bottom; }"""), f'{t} fil vide : QR sous « Inviter un ami »')
        shot(page, LOT, f'{t}-3-social-fil-vide')
        page.evaluate("navigate('social-me')")
        page.wait_for_selector('[data-action="qr-open-friend"]', timeout=8000)
        open_qr(page, 'qr-open-friend', t)
        R.check(decode_selector(page, '.qr-full__img') == 'https://mdlf.app/p/lea_92', f'{t} QR de l\'élève relu : /p/lea_92')
        R.check(page.inner_text('.qr-full__caption') == 'lea_92', f'{t} pseudo sous le QR')
        shot(page, LOT, f'{t}-4-qr-eleve')
        close_qr(page)


def t_liens_recus(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        # Sans compte : « Se connecter » proposé, rien d'autre
        page.evaluate("openInviteLink('https://mdlf.app/c/K7M2QX9PR4TD')")
        page.wait_for_selector('.ios-dialog', timeout=5000)
        R.check('Invitation reçue' in page.inner_text('.ios-dialog') and 'Se connecter' in page.inner_text('.ios-dialog'), f'{t} sans compte : « Se connecter »')
        shot(page, LOT, f'{t}-5-lien-sans-compte')
        tap_dialog(page, 'Plus tard')
        signin(page, 'lea_92')
        page.wait_for_timeout(300)
        # Lien gardé : repris à la connexion ; code inconnu → refusé par le serveur, pas d'aperçu
        R.check(page.evaluate('currentView()') != 'coach-join', f'{t} code inconnu : pas d\'aperçu')
        coach = page.evaluate("""() => { const max = __sb.addPerson({ username: 'max', avatar: '🦁', social: false }); __sb.makeCoach(max);
            return __sb.co.permCode[max]; }""")
        page.evaluate(f"openInviteLink('https://mdlf.app/c/{coach.lower()}')")
        page.wait_for_function("currentView() === 'coach-join'", timeout=8000)
        R.check('max' in page.inner_text('.coach-join-view'), f'{t} lien du coach : aperçu « Rejoindre » de max')
        R.check(page.evaluate('__sb.co.links ? Object.keys(__sb.co.links).length : 0') == 0 or page.evaluate('!myCoach()'), f'{t} lien du coach : aucune adhésion sans « Accepter »')
        shot(page, LOT, f'{t}-6-lien-coach')
        # Code révoqué par le coach : refusé (aucun aperçu)
        page.evaluate("goBack()")
        page.evaluate(f"__sb.co.invites = __sb.co.invites.filter(i => i.code !== '{coach}')")
        page.evaluate(f"openInviteLink('https://mdlf.app/c/{coach}')")
        page.wait_for_selector('.toast', timeout=5000)
        page.wait_for_timeout(300)
        R.check(page.evaluate('currentView()') != 'coach-join', f'{t} code révoqué : refusé, pas d\'aperçu')
        # Lien d'un ami : Social, pseudo cherché
        page.evaluate("openInviteLink('https://mdlf.app/p/max')")
        page.wait_for_function("currentView() === 'friends' && document.querySelector('#socialSearch')?.value === 'max'", timeout=8000)
        R.check(True, f'{t} lien d\'ami : Social, pseudo cherché')
        # Lien étranger : ignoré
        R.check(page.evaluate("openInviteLink('https://evil.example/c/K7M2QX9PR4TD')") is False, f'{t} lien d\'un autre site ignoré')


def t_site_coach(bench):
    """Site du coach : bouton « QR code », QR relu, Imprimer, Enregistrer l'image ; sombre et clair."""
    from coach_web_fixtures import static_server, open_desk
    browser = bench.browser('chromium')
    with static_server() as url:
        for theme in THEMES:
            # window.print remplacé avant le chargement (une évaluation après coup pouvait être rejouée par Playwright)
            ctx, page = open_desk(browser, url, width=1280, theme=theme, pre='window.__printed = 0; window.print = () => { window.__printed++; };')
            try:
                page.evaluate(INSTALL_DECODER)
                page.wait_for_selector('[data-action="invite-qr"]', timeout=8000)
                code = page.get_attribute('[data-action="invite-qr"]', 'data-code')
                page.click('[data-action="invite-qr"]')
                page.wait_for_selector('dialog.dqr[open] svg.qr')
                page.wait_for_timeout(300)
                os.makedirs(os.path.join(SHOTS, 'lot' + LOT), exist_ok=True)
                page.screenshot(path=os.path.join(SHOTS, 'lot' + LOT, f'site-coach-{theme}-7-qr.png'))
                b64 = base64.b64encode(page.locator('dialog.dqr svg.qr').screenshot()).decode()
                R.check(decode_url(page, 'data:image/png;base64,' + b64) == f'https://mdlf.app/c/{code}', f'site {theme} : QR relu')
                R.check(page.evaluate("getComputedStyle(document.querySelector('dialog.dqr .qr-bg')).fill") in ('rgb(255, 255, 255)', '#ffffff', '#FFFFFF'), f'site {theme} : fond du QR blanc')
                # Imprimer : la feuille d'impression ne garde que le QR
                page.click('dialog.dqr [data-action="qr-print"]')
                page.wait_for_timeout(200)
                R.check(page.evaluate('window.__printed') == 1, f'site {theme} : Imprimer lance l\'impression une fois')
                page.evaluate("document.documentElement.classList.add('dqr-printing')")
                page.emulate_media(media='print')
                hidden = page.evaluate("[...document.body.children].filter(e => !e.matches('dialog.dqr') && getComputedStyle(e).display !== 'none' && e.tagName !== 'SCRIPT').length")
                R.check(hidden == 0, f'site {theme} : à l\'impression, le QR seul ({hidden} autre(s) bloc(s))')
                page.screenshot(path=os.path.join(SHOTS, 'lot' + LOT, f'site-coach-{theme}-8-impression.png'))
                page.emulate_media(media='screen')
                page.evaluate("document.documentElement.classList.remove('dqr-printing')")
                with page.expect_download() as dl:
                    page.click('dialog.dqr [data-action="qr-save"]')
                path = dl.value.path()
                b64 = base64.b64encode(open(path, 'rb').read()).decode()
                R.check(dl.value.suggested_filename == 'mdlf-qr-coach.png' and decode_url(page, 'data:image/png;base64,' + b64) == f'https://mdlf.app/c/{code}',
                        f'site {theme} : image enregistrée relue')
                R.check(not [e for e in page.errors if 'favicon' not in e], f'site {theme} : aucune erreur ({page.errors[:2]})')
                R.check(not page.evaluate('window.__csp'), f'site {theme} : aucune violation de CSP')
            finally:
                ctx.close()


run_main(R, [t_coach_qr, t_eleve_qr, t_liens_recus], once=[t_site_coach])
