"""Clavier iOS et en-tête des feuilles (bug relevé chez un testeur d'une autre appli, vérifié ici le 30/11/2026).

À l'ouverture du clavier, iOS fait défiler la zone visible (visualViewport.offsetTop > 0) pour montrer le champ ; la
feuille restait calée sur toute la fenêtre et son en-tête (OK, Enregistrer, Annuler) passait au-dessus du haut de
l'écran, impossible à toucher.

Simulation (Playwright ne simule pas le clavier d'iOS) : window.visualViewport est remplacé par un faux, dont la
hauteur perd celle du clavier et dont offsetTop vaut le défilement qu'iOS ferait pour montrer le champ (bas du champ
+ 12 px au-dessus du clavier, mesuré sur la mise en page AVANT toute réaction de l'appli, comme iOS au focus).
Ce faux ne déplace pas la page à l'écran : la capture recadre donc la zone [offsetTop, offsetTop + hauteur] (ce que
l'utilisateur voit) et dessine le clavier en gris dessous. Limites : ni l'animation du clavier, ni la barre
d'accessoires, ni un second défilement d'iOS après la réaction de l'appli ne sont simulés.

Vérifie, pour chaque feuille à champ texte (composants communs sheet(), dialog() à champ, openSessSheet()) : en-tête
et champ dans la zone visible, en-tête vraiment touchable (elementFromPoint), et retour en bas au clavier fermé.
"""
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
import fixtures

LOT = 'clavier_feuilles'
R = Results(LOT)
NOW = local_ms(2026, 11, 30, 18, 0, tz=PARIS)

# Faux visualViewport : __kb(px, field) réduit la hauteur et fait défiler comme iOS pour montrer `field`
FAKE_VV = """(() => {
  const vv = new EventTarget(); let kb = 0, pan = 0;
  for (const [k, f] of Object.entries({ height: () => innerHeight - kb, width: () => innerWidth, offsetTop: () => pan, offsetLeft: () => 0,
    pageTop: () => scrollY + pan, pageLeft: () => scrollX, scale: () => 1 }))
    Object.defineProperty(vv, k, { get: f });
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
  window.__kb = (px, sel) => {
    const el = sel && document.querySelector(sel);
    const b = el ? el.getBoundingClientRect().bottom : 0;
    kb = px; pan = px ? Math.max(0, Math.min(px, Math.round(b + 12 - (innerHeight - px)))) : 0;
    vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll'));
    return pan;
  };
})();"""

# Feuilles à champ texte : (nom, ouverture, champ à toucher, boutons de l'en-tête, racine de la feuille)
SHEET = '.sheet-root:not(.sheet-root--out)'
CASES = [
    ('mensurations', "addMeasuresSheet()", f'{SHEET} .sheet-list > label:last-child .bm-in', [f'{SHEET} .sheet__btn--cancel', f'{SHEET} .sheet__btn--confirm'], f'{SHEET} .sheet'),
    ('aliment', "dietNewFood('')", f'{SHEET} #dietFoodPortion', [f'{SHEET} .sheet__btn--cancel', f'{SHEET} .sheet__btn--confirm'], f'{SHEET} .sheet'),
    ('coach', "coachTextSheet({ title: 'Message au coach', value: '', placeholder: 'Ton message', max: 1000, existing: false })",
     f'{SHEET} #coachSheetText', [f'{SHEET} .sheet__btn--cancel', f'{SHEET} .sheet__btn--confirm'], f'{SHEET} .sheet'),
    ('nom', "askText({ title: 'Nom du programme', value: 'Push Pull Legs' })", '.ios-dialog__input',
     ['.ios-dialog__btn'], '.ios-dialog__panel'),
    ('recherche', "openAddExSheet({ target: 'defi', onPick: () => {} })", '#axSearch', ['.ax__cancel'], '.sess-sheet__panel'),
]
# Mode coach grand écran (iPad) : écran hôte de js/features/coach-desk-ui.js, même balisage, cadre vide (le champ est
# dans le cadre : document.activeElement est l'iframe)
DESK = ('grand-ecran', """(() => { const d = document.createElement('div'); d.className = 'coach-desk';
  d.innerHTML = '<div class="coach-desk__bar"><button type="button" class="coach-desk__back">Revenir à l\\'appli</button></div><iframe class="coach-desk__frame" title="MDLF Coach"></iframe>';
  document.body.appendChild(d); })()""", '.coach-desk__frame', ['.coach-desk__back'], '.coach-desk')
PHONES = [('iPhone SE (3rd gen)', 260), ('iPhone 15 Pro', 336)]
IPADS = [('iPad mini', 320), ('iPad 11 paysage', 400)]


def measure(page, case, kb, pan):
    _, _, field, heads, panel = case
    return page.evaluate("""([field, heads, panel, kb, pan]) => {
      const vt = pan, vb = innerHeight - kb + pan;   // zone visible, en coordonnées de la page
      const inView = r => r.top >= vt - 1 && r.bottom <= vb + 1;
      const hs = heads.map(s => [...document.querySelectorAll(s)]).flat().filter(e => e.offsetParent !== null);
      const head = hs.map(e => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y); return { top: Math.round(r.top), ok: inView(r) && !!hit && (hit === e || e.contains(hit)) }; });
      const f = document.querySelector(field).getBoundingClientRect(), p = document.querySelector(panel).getBoundingClientRect();
      return { pan, kb, head, field: inView(f), panelTop: Math.round(p.top), panelBottom: Math.round(p.bottom), vt, vb,
        kbOpen: document.documentElement.classList.contains('kb-open') };
    }""", [field, heads, panel, kb, pan])


def seen_shot(page, kb, pan, path):
    """Ce que voit l'utilisateur : la zone visible recadrée, le clavier en gris dessous."""
    from PIL import Image
    w, h = page.viewport_size['width'], page.viewport_size['height']
    vis = Image.open(io.BytesIO(page.screenshot(clip={'x': 0, 'y': pan, 'width': w, 'height': h - kb})))
    dpr = vis.width / w
    out = Image.new('RGB', (vis.width, round(h * dpr)), (142, 142, 147))
    out.paste(vis, (0, 0))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out.save(path)
    return path


def run_case(bench, dev, kb_px, theme, case):
    name, opener, field, _, _ = case
    t = f'{dev}-{theme}-{name}'.replace(' ', '_')
    with bench.frozen_page(NOW, 'webkit', dev, theme) as page:
        page.add_init_script(FAKE_VV)
        seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
        settle(page)
        page.evaluate(f"() => {{ {opener}; }}")
        page.wait_for_selector(field)
        settle(page)
        page.evaluate("s => document.querySelector(s).focus()", field)
        pan = page.evaluate('([px, s]) => __kb(px, s)', [kb_px, field])
        settle(page)
        m = measure(page, case, kb_px, pan)
        R.check(m['head'] and all(h['ok'] for h in m['head']), f'{t} en-tête visible et touchable, clavier ouvert {m}')
        R.check(m['field'], f'{t} champ visible au-dessus du clavier {m}')
        seen_shot(page, kb_px, pan, os.path.join(SHOTS, 'lot' + LOT, f'{t}.png'))
        page.evaluate('() => document.activeElement.blur()')
        page.evaluate('() => __kb(0)')
        settle(page)
        back = page.evaluate("s => [document.documentElement.classList.contains('kb-open'), Math.round(document.querySelector(s).getBoundingClientRect().bottom), innerHeight]", case[4])
        R.check(not back[0], f'{t} clavier fermé : plus de kb-open {back}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


def t_telephones(bench):
    for dev, kb in PHONES:
        for theme in THEMES:
            for case in CASES:
                run_case(bench, dev, kb, theme, case)


def t_ipad(bench):
    # iPad : feuilles au centre (tablet.css) ; le clavier d'iPad couvre aussi le bas
    for dev, kb in IPADS:
        for theme in THEMES:
            for case in (CASES[0], CASES[2], CASES[3], DESK):
                run_case(bench, dev, kb, theme, case)


# Appli web du coach (coach.mdlf.app, Safari d'iPad) : dialogue natif à champ, calé sur la zone visible
COACH_DLG = """() => { const d = document.createElement('dialog'); d.className = 'dt-dlg'; d.setAttribute('aria-labelledby', 'kbT');
  d.innerHTML = '<h2 id="kbT" class="dlg-t">Ajouter un aliment</h2><div class="dlg-f"><button type="button" class="btn" id="kbClose">Fermer</button></div>'
    + '<ul class="dt-list">' + Array.from({ length: 14 }, (_, i) => '<li>Aliment ' + (i + 1) + '</li>').join('') + '</ul>'
    + '<input id="kbIn" class="inp" placeholder="Rechercher">';
  document.body.appendChild(d); d.showModal(); }"""


def t_coach_web(bench):
    from coach_web_fixtures import static_server, open_desk
    with static_server() as url:
        for dev, kb, w, h in (('iPad_mini', 320, 744, 1133), ('iPad_11_paysage', 400, 1194, 834)):
            for theme in THEMES:
                t = f'coach-web-{dev}-{theme}'
                ctx, page = open_desk(bench.browser('webkit'), url, width=w, height=h, theme=theme, touch=True, pre=FAKE_VV)
                try:
                    page.evaluate(COACH_DLG)
                    page.evaluate("() => document.getElementById('kbIn').focus()")
                    pan = page.evaluate('([px, s]) => __kb(px, s)', [kb, '#kbIn'])
                    page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50))))')
                    m = measure(page, ('', '', '#kbIn', ['#kbClose'], 'dialog[open]'), kb, pan)
                    R.check(m['head'] and all(x['ok'] for x in m['head']) and m['panelTop'] >= m['vt'], f'{t} haut du dialogue visible et touchable {m}')
                    seen_shot(page, kb, pan, os.path.join(SHOTS, 'lot' + LOT, f'{t}.png'))
                    R.check(not [e for e in page.errors if 'CSP' in e or 'Error' in e], f'{t} aucune erreur {page.errors[:2]}')
                finally:
                    ctx.close()


if __name__ == '__main__':
    run_main(R, [], once=[t_telephones, t_ipad, t_coach_web])
