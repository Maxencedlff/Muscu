"""Tour « élève ↔ coach, tous les écrans » du 08/12 : contrastes, zones de toucher et textes coupés corrigés, gardés ici.
Site du coach à 768 et 1440 px, app à iPhone SE en texte 28 px et iPad portrait ; sombre et clair.

    python3 tests/test_coach_web_ecrans.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_ecrans.py

Site du coach (coach-web) :
 1. contraste de 4,5:1 au moins : date sous la dernière séance (Programme de l'élève), « Supprimer ce bilan », boutons
    destructifs (fenêtre de confirmation, cadre du commentaire, bouton gris, lien), messages d'erreur ; un seul rouge ;
 2. liste des élèves : phase et colonne « À faire » en entier (retour à la ligne, jamais « … »), même à 1440 px ;
 3. Mes bilans : textes d'aide des suivis en entier ;
 4. visios prévues : « Rejoindre » et « Annuler » de 44 px au moins ;
 5. bilan reçu : bandeau de la semaine en entier à 768 px.
App :
 6. coach, « Proposer une visio » : champs Jour et Heure de 44 pt au moins ;
 7. iPhone SE, texte 28 px : exemple du champ de code entier ; champ de message plafonné à un nombre entier de lignes, la
    fin du texte visible ;
 8. pastille « Nouveau » (Importer un programme) à 4,5:1 au moins, iPad en sombre et en clair ;
 9. « J'ai 15 ans ou plus » (Rejoindre un coach) : interrupteur de 44 pt touché au doigt, coché, « Accepter » actif.

Lancé dans le job coach-web de tests.yml (nom en test_coach_web* : hors de run_all.py, qui n'attend que des run_main).
Faux Supabase (tests/fake_account.py, fake_visio.py, fake_checkins.py) : aucune requête ne sort. Captures :
$PPL_SCRATCH/shots/ecrans-eleve-coach/. Un navigateur à la fois, sans fenêtre.
"""
import json
import os
import sys
import traceback
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from playwright.sync_api import sync_playwright  # noqa: E402
from fixtures import _ios, _ipad, block_ota, freeze_clock, local_ms, PARIS, ppl_v2_today_json, seed, settle, simulate_safe_area, track_idle  # noqa: E402
from coach_web_fixtures import static_server, launch, open_desk  # noqa: E402
from fake_account import FAKE_ACCOUNT  # noqa: E402
from fake_checkins import FAKE_CHECKINS  # noqa: E402
from fake_visio import FAKE_VISIO  # noqa: E402

# Texte agrandi à 28 px : même feuille que le piège texte des scripts bugs (tools/scripts-bugs/pieges/texte.py)
sys.modules.setdefault('bugs', types.SimpleNamespace(PiegeBase=object, ev=None, repos=None))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools', 'scripts-bugs'))   # mesures.py, importé par texte
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools', 'scripts-bugs', 'pieges'))
import texte as _texte  # noqa: E402
TEXTE28_JS = _texte.CSS_JS

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
THEMES = ('dark', 'light')
FAILS, COUNT = [], [0]


def check(cond, msg):
    """Vérification notée sans arrêter le cas : tous les défauts d'un écran remontent d'un coup."""
    COUNT[0] += 1
    if not cond:
        FAILS.append(msg)
        print('  ÉCHEC :', msg, flush=True)


SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'ecrans-eleve-coach')
NOW = local_ms(2026, 12, 8, 10, tz=PARIS)

# Mesures dans la page : contraste (fond réel, calques semi-transparents composés), texte coupé, taille
MESURES_JS = r"""(() => {
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (t, b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  window.__contraste = el => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches || document.documentElement.classList.contains('dark')
      || getComputedStyle(document.documentElement).colorScheme === 'dark';
    const layers = [];
    for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.99) break; } }
    let bg = dark ? [0, 0, 0, 1] : [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    const fg = over(parse(getComputedStyle(el).color), bg);
    return Math.round(ratio(fg, bg) * 100) / 100;
  };
  // Coupé : déborde de sa boîte en largeur, ou « … » possible (nowrap + ellipsis) alors que le texte ne tient pas
  window.__coupe = el => { const s = getComputedStyle(el);
    return el.scrollWidth > el.clientWidth + 1 || (s.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1)
      || (s.textOverflow === 'ellipsis' && s.whiteSpace === 'nowrap' && el.scrollWidth > el.clientWidth); };
  window.__taille = el => { const r = el.getBoundingClientRect(); return [Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10]; };
})();"""


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))
    page.wait_for_timeout(100)
    if hasattr(page, 'errors'):
        page.errors[:] = [e for e in page.errors if 'Refused to apply a stylesheet' not in e]


def contrastes(page, sel):
    """[(texte, ratio)] des éléments visibles de sel."""
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length && e.textContent.trim())
        .map(e => [e.textContent.trim().slice(0, 40), __contraste(e)])""", sel)


def coupes(page, sel):
    return page.evaluate("s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length && __coupe(e)).map(e => e.textContent.trim().slice(0, 50))", sel)


def nombre(page, sel):
    return page.evaluate("s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length).length", sel)


def go(page, h, wait):
    page.evaluate(f"location.hash = {h!r}.replace('LEA', window.__lea || window.__students[0])")
    page.wait_for_timeout(300)
    q = page.locator('dialog[open] button[data-cf="yes"]')
    if q.count():
        q.first.click()
    page.wait_for_selector(wait, timeout=10000)
    page.wait_for_timeout(200)


# Visio acceptée avec Léa dans 4 minutes : « Rejoindre » et « Annuler » sous l'en-tête de sa fiche
VISIO_SITE = FAKE_VISIO + """
;document.addEventListener('DOMContentLoaded', () => { const sb = window.__sb, lea = window.__students[0], c = window.__coachId, t = Date.now();
  sb.vi.calls.push({ id: crypto.randomUUID(), student: lea, coach: c, kind: 'scheduled', state: 'accepted', byCoach: true, startsAt: t + 4 * 60000,
    durationMin: 30, createdAt: t - 86400000, answeredAt: t - 3600000, rev: 1 }); });"""

# Toutes les surfaces où le site met du texte rouge (vraies classes, vraie feuille de style)
PLANCHE_ROUGE = """() => { const m = document.querySelector('main') || document.body; const d = document.createElement('div'); d.id = 'planche-rouge';
  d.innerHTML = `<div class="note-ed group pad"><div class="ck-acts"><button type="button" class="btn danger">Supprimer</button></div></div>
    <div class="ck-acts"><button type="button" class="btn danger">Retirer l'exercice</button><button type="button" class="btn danger-t">Supprimer le groupe</button></div>
    <ul class="group"><li><button type="button" class="row act danger-t"><span class="grow">Supprimer ce bilan</span></button></li>
      <li><div class="row"><span class="grow">Riz</span><button type="button" class="btn link danger">Retirer</button></div></li>
      <li><div class="row"><span class="ck-acts"><button type="button" class="btn danger-t">Supprimer</button></span></div></li></ul>
    <p class="err">Code incorrect</p><p class="ck-errs">Deux questions identiques</p>`;
  m.prepend(d); }"""


def site_case(browser, url, eng, width, theme):
    t = f'site {eng} {width}px {theme}'
    ctx, page = open_desk(browser, url, width=width, height=1024 if width < 900 else 900, theme=theme, checkins=True, v4=True, pre=VISIO_SITE)
    page.on('dialog', lambda d: d.accept())
    page.evaluate(MESURES_JS)
    try:
        page.add_init_script(MESURES_JS)
        tag = f'{eng}-{width}-{theme}'
        # 2. Liste des élèves : phase et « À faire » en entier
        go(page, '#/', '.lst .row')
        n = nombre(page, '.lst .who-t small, .lst .todo > span')
        check(n >= 6, f'{t} : phases et « À faire » affichés ({n})')
        c = coupes(page, '.lst .who-t small, .lst .todo > span')
        check(not c, f'{t} : phase et « À faire » jamais coupés {c}')
        shot(page, f'eleves-{tag}')
        # 1. Date sous la dernière séance (Programme de l'élève)
        go(page, '#/eleve/LEA/programme', '.pg-ex')
        r = contrastes(page, 'small.blk')
        check(r and all(x[1] >= 4.5 for x in r), f'{t} : date de la dernière séance à 4,5:1 {r[:3]}')
        # 3. Mes bilans : aides en entier ; « Supprimer ce bilan » à 4,5:1
        go(page, '#/bilans', '.ck-main')
        n, c = nombre(page, '.ck-main small'), coupes(page, '.ck-main small')
        check(n >= 3 and not c, f'{t} : aides des suivis en entier ({n} aides, coupées : {c})')
        r = contrastes(page, '#ck-delete .grow')
        check(r and r[0][1] >= 4.5, f'{t} : « Supprimer ce bilan » à 4,5:1 {r}')
        page.locator('#ck-delete').scroll_into_view_if_needed()
        shot(page, f'bilans-{tag}')
        # 1. Toutes les surfaces du rouge, et la fenêtre de confirmation destructive
        page.evaluate(PLANCHE_ROUGE)
        r = contrastes(page, '#planche-rouge .danger, #planche-rouge .danger-t, #planche-rouge .err, #planche-rouge .ck-errs')
        bad = [x for x in r if x[1] < 4.5]
        check(len(r) >= 8 and not bad, f'{t} : texte rouge à 4,5:1 sur toutes ses surfaces ({len(r)} mesurés, trop pâles : {bad})')
        shot(page, f'rouge-{tag}')
        page.evaluate("() => { document.getElementById('planche-rouge').remove(); deskConfirm({ title: 'Supprimer « Hebdo » ?', text: 'Essai', ok: 'Supprimer', danger: true }); }")   # promesse non attendue : la fenêtre reste ouverte
        page.wait_for_selector('dialog[open] .btn.danger')
        r = contrastes(page, 'dialog[open] .btn.danger')
        check(r and r[0][1] >= 4.5, f'{t} : bouton destructif de la fenêtre à 4,5:1 {r}')
        shot(page, f'confirmer-{tag}')
        page.locator('dialog[open] [data-cf="no"]').click()
        # 4. Visios prévues : 44 px
        go(page, '#/eleve/LEA', '.vs-plan')
        tailles = page.evaluate("[...document.querySelectorAll('.vs-plan .btn')].map(e => [e.textContent.trim(), ...__taille(e)])")
        check(len(tailles) >= 2 and all(x[2] >= 44 for x in tailles), f'{t} : « Rejoindre » et « Annuler » de 44 px {tailles}')
        shot(page, f'visio-{tag}')
        # 5. Bilan reçu : bandeau de la semaine en entier
        page.evaluate("location.hash = '#/eleve/' + window.__students[0] + '/bilans/' + window.__leaLast")
        page.wait_for_selector('.rv-cur', timeout=10000)
        c = coupes(page, '.rv-cur')
        check(not c, f'{t} : bandeau de la semaine en entier {c}')
        shot(page, f'bilan-recu-{tag}')
        errs = [e for e in page.errors if 'Refused to apply a stylesheet' not in e]
        check(not errs, f'{t} : aucune erreur JS {errs[:2]}')
    except Exception as e:
        check(False, f'{t} : exception {str(e).splitlines()[0]}')
        traceback.print_exc()
    finally:
        ctx.close()


# ───────── App ─────────
APPAREILS = {   # nom : (profil, marges, texte 28 px)
    'iPhone SE texte 28': (_ios(375, 667, (20, 0, 0, 0), dpr=2)[0], (20, 0, 0, 0), True),
    'iPad portrait': (_ipad(820, 1180)[0], (24, 0, 20, 0), False),
}


def app_page(browser, base, dev, theme):
    prof, insets, t28 = APPAREILS[dev]
    ctx = browser.new_context(**{k: v for k, v in prof.items() if k != 'default_browser_type'}, color_scheme=theme,
                              service_workers='block', locale='fr-FR', timezone_id=PARIS)
    block_ota(ctx)
    track_idle(ctx)
    simulate_safe_area(ctx, insets)
    if t28:
        ctx.add_init_script(TEXTE28_JS)
    ctx.add_init_script(MESURES_JS)
    page = ctx.new_page()
    page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e)))
    freeze_clock(page, NOW)
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True, 'uidStart': 1}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_CHECKINS)
    page.add_init_script(FAKE_VISIO)
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'}, url=base)
    settle(page)
    return ctx, page


def tap(page, sel):
    page.wait_for_selector(sel, timeout=8000)
    page.locator(sel).first.scroll_into_view_if_needed()
    page.locator(sel).first.tap() if page.context.browser.browser_type.name != 'firefox' else page.locator(sel).first.click()
    settle(page)


def fermer(page):
    for _ in range(3):
        b = page.locator('.sheet-root:not(.sheet-root--out) .sheet__btn--cancel')
        if not b.count():
            return
        b.first.click()
        settle(page)


def app_eleve(browser, base, eng, dev, theme):
    """iPhone SE en texte 28 px : champ de code, interrupteur de l'âge, champ de message."""
    t = f'app élève {eng} {dev} {theme}'
    ctx, page = app_page(browser, base, dev, theme)
    tag = f'{eng}-{dev}-{theme}'.replace(' ', '_')
    try:
        ax = page.evaluate("() => __sb.addPerson({ username: 'alex.coach', avatar: '🦁', social: false })")
        page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'lea' }); }")
        settle(page)
        page.evaluate("ax => { __sb.makeCoach(ax); }", ax)
        code = page.evaluate("ax => __sb.co.permCode[ax]", ax)
        page.evaluate("routeTo('friends')")
        settle(page)
        tap(page, '[data-action="coach-join-start"]')
        page.wait_for_selector('#coachCode')
        page.wait_for_timeout(300)
        # 7a. Exemple du champ de code entier : sa largeur au rendu (police et espacement du ::placeholder) tient dans le champ
        fit = page.evaluate("""() => { const el = document.querySelector('#coachCode'), s = getComputedStyle(el), p = getComputedStyle(el, '::placeholder');
            const span = document.createElement('span'); span.textContent = el.placeholder;
            Object.assign(span.style, { font: p.font || s.font, fontSize: p.fontSize || s.fontSize, letterSpacing: p.letterSpacing || s.letterSpacing, whiteSpace: 'pre', position: 'absolute', visibility: 'hidden' });
            document.body.appendChild(span); const w = span.getBoundingClientRect().width; span.remove();
            const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
            return [el.placeholder, Math.round(w), Math.round(room), parseFloat(p.fontSize || s.fontSize)]; }""")
        check(fit[1] <= fit[2], f'{t} : exemple du code entier dans le champ {fit}')
        shot(page, f'code-{tag}')
        page.fill('#coachCode', code)
        page.click('.sheet__btn--confirm')
        settle(page)
        page.wait_for_selector('[data-action="coach-age"]', timeout=8000)
        # 9. « J'ai 15 ans ou plus » : nom accessible, 44 pt, touché au doigt au centre
        sw = page.locator('[data-action="coach-age"]')
        sw.scroll_into_view_if_needed()
        info = page.evaluate("""() => { const el = document.querySelector('[data-action="coach-age"]'), r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width - 30, r.top + r.height / 2);
            return { role: el.getAttribute('role'), name: el.textContent.trim(), w: r.width, h: r.height, hit: !!hit && el.contains(hit), checked: el.getAttribute('aria-checked') }; }""")
        check(info['role'] == 'switch' and "15 ans" in info['name'] and info['h'] >= 44 and info['hit'] and info['checked'] == 'false',
              f'{t} : interrupteur de l\'âge nommé, 44 pt, rien par-dessus {info}')
        sw.tap()
        settle(page)
        on = page.evaluate("document.querySelector('[data-action=\"coach-age\"]').getAttribute('aria-checked')")
        acc = page.locator('[data-action="coach-accept"]')
        check(on == 'true' and acc.count() and acc.first.is_enabled(), f'{t} : « J\'ai 15 ans ou plus » coché au doigt, « Accepter » actif ({on})')
        shot(page, f'age-{tag}')
        acc.first.tap()
        settle(page)
        for _ in range(3):
            if page.locator('.ios-dialog').count():
                page.locator('.ios-dialog__btn').last.click()
                settle(page)
        linked = page.evaluate("() => __sb.co.links.some(l => l.student === __sb.meId())")
        check(linked, f'{t} : coach rejoint après l\'interrupteur et « Accepter »')
        # 7b. Champ de message : plafond en lignes entières, fin du texte visible
        page.evaluate("routeTo('friends'); navigate('coach-mine')")
        settle(page)
        tap(page, '.coach-mine-view [data-action="chat-open"]')
        if page.locator('[data-action="chat-intro-ok"]').count():
            tap(page, '[data-action="chat-intro-ok"]')
        page.wait_for_selector('#chatInput')
        page.locator('#chatInput').fill('Ok pour la marche, je commence ce soir. Et pour le militaire, je reste à 12 kg ? Je te dis demain comment ça s\'est passé.')
        page.wait_for_timeout(200)
        m = page.evaluate("""() => { const el = document.querySelector('#chatInput'), s = getComputedStyle(el), lh = parseFloat(s.lineHeight);
            const inner = el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom);
            return { lh, inner, lignes: Math.round(inner / lh * 100) / 100, fin: el.scrollTop + el.clientHeight >= el.scrollHeight - 1, deborde: el.scrollHeight > el.clientHeight }; }""")
        check(m['deborde'] and abs(m['lignes'] - round(m['lignes'])) < 0.05 and m['fin'],
              f'{t} : champ de message en lignes entières, fin du texte visible {m}')
        shot(page, f'message-{tag}')
        check(not page.errs, f'{t} : aucune erreur JS {page.errs[:2]}')
    except Exception as e:
        check(False, f'{t} : exception {str(e).splitlines()[0]}')
        traceback.print_exc()
    finally:
        ctx.close()


def app_coach(browser, base, eng, dev, theme):
    """Coach dans l'app : pastille « Nouveau » de la fiche, champs Jour et Heure de « Proposer une visio »."""
    t = f'app coach {eng} {dev} {theme}'
    ctx, page = app_page(browser, base, dev, theme)
    tag = f'{eng}-{dev}-{theme}'.replace(' ', '_')
    try:
        page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'alex.coach' }); }")
        settle(page)
        lea = page.evaluate("""() => { const me = __sb.meId(); __sb.makeCoach(me);
            const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', social: false });
            __sb.link(me, lea, Date.now() - 40 * 86400000); __sb.co.adults[lea] = new Date().toISOString(); return lea; }""")
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("id => navigate(makeRoute('coach-student', id))", lea)
        page.wait_for_selector('.coach-student-view', timeout=8000)
        settle(page)
        # 8. Pastille « Nouveau »
        r = contrastes(page, '.pimp-new')
        check(r and r[0][1] >= 4.5, f'{t} : pastille « Nouveau » à 4,5:1 {r}')
        if r:
            page.locator('.pimp-new').first.scroll_into_view_if_needed()
        shot(page, f'nouveau-{tag}')
        # 6. Proposer une visio : Jour et Heure de 44 pt
        tap(page, '[data-action="visio-propose"]')
        page.wait_for_selector('#visioDay')
        tailles = page.evaluate("['#visioDay', '#visioTime', '#visioDur'].map(s => [s, ...__taille(document.querySelector(s))])")
        check(all(x[2] >= 44 for x in tailles), f'{t} : Jour, Heure et Durée de 44 pt {tailles}')
        shot(page, f'visio-{tag}')
        fermer(page)
        check(not page.errs, f'{t} : aucune erreur JS {page.errs[:2]}')
    except Exception as e:
        check(False, f'{t} : exception {str(e).splitlines()[0]}')
        traceback.print_exc()
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        base = url.rsplit('coach-web/', 1)[0]
        for eng in ENGINES:
            browser = launch(pw, eng)
            try:
                for theme in THEMES:
                    for width in (768, 1440):
                        site_case(browser, url, eng, width, theme)
                    if eng != 'firefox':
                        app_eleve(browser, base, eng, 'iPhone SE texte 28', theme)
                        app_coach(browser, base, eng, 'iPad portrait', theme)
            finally:
                browser.close()
    print(f'Écrans élève ↔ coach : {COUNT[0] - len(FAILS)}/{COUNT[0]} vérifications OK', flush=True)
    sys.exit(1 if FAILS or not COUNT[0] else 0)


if __name__ == '__main__':
    main()
