"""Appli web du coach en anglais (coach-web/, docs/ANGLAIS.md, vague 3) : navigateur réglé en anglais (en-US) puis en
français (fr-FR), en sombre et en clair, à 1440 px (ordinateur) et 820 px (tablette en portrait, tactile).

Écrans : connexion (e-mail, puis code), tableau de bord, invitation, fiche Semaines, onglets Bilans, Programme,
Nutrition et Messages de la fiche, Messages, Bilans reçus, Mes bilans, Plans de nutrition, éditeur d'un plan et
choix d'un aliment, Réglages.
Vérifié sur chacun :
- en anglais, aucun texte français ne reste : mêmes témoins que tests/test_anglais.py (lettres accentuées, « »,
  petits mots et mots témoins, relus dans ce fichier-là), textes à l'écran et noms lus par les lecteurs d'écran
  (aria-label, placeholder, title). Les données factices (prénoms, notes, messages, aliments Ciqual : textes tapés
  par des personnes, qui restent dans leur langue) sont retirées avant le contrôle ; un nom d'exercice de la
  bibliothèque, lui, doit être traduit (exName), il n'est jamais retiré ;
- en français, les textes d'avant (« Réglages », « Élèves ») et <html lang="fr"> ;
- dans les deux langues : pas de défilement horizontal, aucun texte coupé, aucune erreur ni blocage de la CSP ;
- Réglages › Langue : English sur un navigateur français passe le site en anglais (page rechargée, choix gardé
  dans mdlf_lang), Auto revient au français.
Faux Supabase de tests/fake_account.py, données de tests/coach_web_fixtures.py (aucun réseau, code factice).

    python3 tests/test_coach_web_anglais.py
    PPL_ENGINES=chromium,webkit python3 tests/test_coach_web_anglais.py

Captures : $PPL_SCRATCH/shots/coach-web-anglais/<langue>-<thème>-<largeur>-NN-<écran>.png.
"""
import json
import os
import re
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401  (textes lus ramenés aux espaces simples, comme les autres tests : typo_norm)
import coach_web_fixtures as cwf  # noqa: E402
from coach_web_fixtures import static_server, launch, open_desk, COACH_EMAIL  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium').split(',') if e]
SIZES = [(1440, 900, False), (820, 1180, True)]
LOCALES = {'en': 'en-US', 'fr': 'fr-FR'}
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-anglais')
FAILS = []


def check(cond, msg):
    if not cond:
        FAILS.append(msg)
        print('  ÉCHEC', msg, flush=True)


def read(rel):
    with open(os.path.join(ROOT, rel), encoding='utf8') as f:
        return f.read()


# Mots témoins : la liste de tests/test_anglais.py, lue dans ce fichier (une seule liste pour l'app et le site)
FRS = re.search(r'const FRS = (\[.*?\]);\n', read('tests/test_anglais.py'), re.S).group(1)

# Noms de la bibliothèque (clés « ex:<nom français> » de js/core/lang/en/exercices.js) : jamais retirés du contrôle
EXERCISES = set(m.group(1).replace("\\'", "'") for m in re.finditer(r"'ex:((?:[^'\\]|\\.)+)'", read('js/core/lang/en/exercices.js')))


def data_strings():
    """Textes des données factices (chaînes des graines de tests/coach_web_fixtures.py, noms des aliments Ciqual),
    sauf les noms d'exercices de la bibliothèque. Les plus longs d'abord (retirés avant leurs morceaux)."""
    seeds = ''.join(getattr(cwf, n) for n in dir(cwf) if n.startswith('COACH_WEB_') and n.endswith('_SEED'))
    out = set()
    for m in re.finditer(r"'((?:[^'\\\n]|\\.)*)'|\"((?:[^\"\\\n]|\\.)*)\"", seeds):
        s = (m.group(1) or m.group(2) or '').replace("\\'", "'").strip()
        if len(s) >= 2 and re.search(r'[^\W\d_]', s) and s not in EXERCISES:
            out.add(s)
    foods = json.loads(read('data/foods.json'))
    col = foods['cols'].index('nom')
    out.update(row[col] for row in foods['foods'] if isinstance(row, list) and isinstance(row[col], str))
    return sorted(out, key=len, reverse=True)


DATA = data_strings()

# Textes français restés à l'écran : texte visible et noms lus (aria-label, placeholder, title) de la zone active
# (dialogue ouvert, sinon la page). Un élément lang="fr" (« Français » du réglage Langue) est en français exprès.
FRENCH_LEFT_JS = r"""(data) => {
  const FRS = %s;
  const strip = s => { for (const d of data) if (s.includes(d)) s = s.split(d).join(' '); return s; };
  const FR = { test: s => { const r = strip(s); return FRS.some(re => re.test(r)); } };
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05
      && !el.closest('[aria-hidden=true],[lang="fr"],[hidden]'); };
  const dlg = [...document.querySelectorAll('dialog[open]')].filter(vis).pop();
  const zones = dlg ? [dlg] : [document.body];
  const out = new Set();
  for (const z of zones) {
    const walk = document.createTreeWalker(z, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.data.replace(/\s+/g, ' ').trim();
      const p = n.parentElement;
      if (s && p && !p.closest('script,style,svg,noscript,template,dialog:not([open])') && vis(p) && FR.test(s)) out.add(s.slice(0, 70));
    }
    for (const el of z.querySelectorAll('[aria-label],[placeholder],[title]')) {
      if (!vis(el)) continue;
      for (const a of ['aria-label', 'placeholder', 'title']) { const v = el.getAttribute(a); if (v && FR.test(v)) out.add(`[${a}] ${v.slice(0, 70)}`); }
    }
  }
  return [...out].slice(0, 12);
}""" % FRS

# Mise en page : défilement horizontal, textes coupés (une ligne qui déborde de sa boîte rognée, ou des lignes
# limitées par -webkit-line-clamp qui ne tiennent pas)
LAYOUT_JS = r"""() => {
  const W = document.documentElement.clientWidth;
  const hscroll = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > W + 1 ? document.documentElement.scrollWidth : 0;
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden=true],[hidden],.sr'); };
  const coupes = [];   // { el : balise.classe (même élément d'une langue à l'autre), txt }
  for (const el of document.querySelectorAll('body *')) {
    if (el.matches('input, textarea, select, svg, svg *, script, style, img, video, canvas, [data-keep-scroll]') || !vis(el)) continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue;
    const s = getComputedStyle(el);
    const clipX = s.textOverflow === 'ellipsis' || ['hidden', 'clip'].includes(s.overflowX);
    const clamp = s.webkitLineClamp && s.webkitLineClamp !== 'none';
    if ((clipX && el.scrollWidth > el.clientWidth + 1) || ((clamp || ['hidden', 'clip'].includes(s.overflowY)) && el.scrollHeight > el.clientHeight + 2)) {
      coupes.push({ el: `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}`, txt: el.innerText.replace(/\s+/g, ' ').trim().slice(0, 40) });
    }
  }
  return { hscroll, coupes: coupes.slice(0, 40) };
}"""


# Textes coupés par écran et par langue : le site coupe exprès sur une ligne certains textes longs (listes, « … ») ;
# ce qui compte ici, c'est un texte coupé en anglais là où le français tient (même élément). Comparé à la fin (main).
CUTS = {}


def control(page, tag, name, lang, n):
    """Contrôles d'un écran ouvert, puis sa capture."""
    page.wait_for_timeout(250)
    page.mouse.move(0, 0)
    o = page.evaluate(LAYOUT_JS)
    check(not o['hscroll'], f"{tag} {name} : défilement horizontal ({o['hscroll']} px)")
    CUTS.setdefault((tag.split(' ', 1)[1], name), {})[lang] = o['coupes']
    check(page.evaluate('document.documentElement.lang') == lang, f'{tag} {name} : <html lang> {page.evaluate("document.documentElement.lang")}')
    if lang == 'en':
        reste = page.evaluate(FRENCH_LEFT_JS, DATA)
        check(not reste, f'{tag} {name} : textes français {reste}')
    os.makedirs(SHOTS, exist_ok=True)
    # La capture de Playwright pose une feuille de style en ligne que la CSP du site refuse : WebKit le journalise en
    # erreur. Ces messages-là, nés de la capture elle-même, sont retirés ; toute autre erreur reste comptée
    before, csp = len(page.errors), page.evaluate('(window.__csp || []).length')
    page.screenshot(path=os.path.join(SHOTS, f'{tag.replace(" ", "-")}-{n:02d}-{name}.png'))
    page.errors[before:] = [e for e in page.errors[before:] if not e.startswith('Refused to apply a stylesheet')]
    page.evaluate("n => { const c = window.__csp || []; window.__csp = [...c.slice(0, n), ...c.slice(n).filter(v => v !== 'style-src-elem inline')]; }", csp)


def go(page, hash_, wait):
    page.evaluate(f"location.hash = {hash_!r}.replace('LEA', window.__lea)")
    page.wait_for_selector(wait, timeout=15_000)


def run_case(browser, url, engine, w, h, touch, theme, lang):
    locale = LOCALES[lang]
    tag = f'{lang} {theme} {w}'
    opts = dict(width=w, height=h, theme=theme, touch=touch, ctx_opts={'locale': locale})
    n = [0]

    def screen(page, name, prep):
        n[0] += 1
        try:
            prep()
        except Exception as e:
            check(False, f'{tag} {name} : écran inaccessible ({str(e).splitlines()[0][:140]})')
            return
        control(page, tag, name, lang, n[0])

    # Connexion : e-mail, puis code
    ctx, page = open_desk(browser, url, login=False, **opts)
    try:
        screen(page, 'connexion', lambda: page.wait_for_selector('#login-email'))
        def code_step():
            page.fill('#login-email', COACH_EMAIL)
            page.click('form[data-form="email"] button')
            page.wait_for_selector('#login-code')
        screen(page, 'code', code_step)
        check(not page.errors and not page.evaluate('window.__csp || []'), f'{tag} connexion : erreurs {page.errors} {page.evaluate("window.__csp")}')
    finally:
        ctx.close()

    # Écrans du coach connecté (données des vagues 1, 2 et 4)
    ctx, page = open_desk(browser, url, checkins=True, v4=True, **opts)
    try:
        if lang == 'fr':
            nav = page.locator('.nav-i[href="#/reglages"]:visible .lbl, .tabbar .nav-i[href="#/reglages"] .lbl').first.inner_text()
            check(nav == 'Réglages', f'{tag} : barre de navigation {nav!r}')
            check(page.locator('.nav-i[href="#/"]:visible .lbl').first.inner_text() == 'Élèves', f'{tag} : rubrique Élèves')
        screen(page, 'tableau-de-bord', lambda: page.wait_for_selector('.lst a.row'))
        def invite():
            page.locator('[data-action=invite]:visible').first.click()
            page.wait_for_selector('#invite-dialog[open]')
        screen(page, 'invitation', invite)
        page.keyboard.press('Escape')
        for name, hash_, wait in [
            ('fiche-semaines', '#/eleve/LEA', 'table.wk tbody tr'),
            ('fiche-bilans', '#/eleve/LEA/bilans', '.rv-cur'),
            ('fiche-programme', '#/eleve/LEA/programme', '.pg-row[data-k]'),
            ('fiche-nutrition', '#/eleve/LEA/nutrition', '.nt-day'),
            ('fiche-messages', '#/eleve/LEA/messages', '.bub'),
            ('messages', '#/messages', '.msg-lst'),
            ('conversation', '#/messages/LEA', '.bub'),
            ('bilans-recus', '#/bilans-recus', '#h-todo'),
            ('mes-bilans', '#/bilans', '#ck-name'),
            ('reglages', '#/reglages', '#h-acc'),
        ]:
            screen(page, name, lambda hash_=hash_, wait=wait: go(page, hash_, wait))
        check(page.locator('[data-action=set-lang]').count() == 3, f'{tag} : réglage Langue (Auto, Français, English)')
        on = page.locator('[data-action=set-lang][aria-pressed=true]').get_attribute('data-val')
        check(on == 'auto', f'{tag} : Langue sur Auto par défaut ({on})')
        check(not page.errors and not page.evaluate('window.__csp || []'), f'{tag} : erreurs {page.errors} {page.evaluate("window.__csp")}')
    finally:
        ctx.close()

    # Plans de nutrition (données diète)
    ctx, page = open_desk(browser, url, v4=True, diete=True, **opts)
    try:
        screen(page, 'plans-nutrition', lambda: go(page, '#/plans-diete', '.dt-pl'))
        # Éditeur d'un plan (vague 4) et choix d'un aliment ; noms d'aliments Ciqual retirés du contrôle (DATA)
        screen(page, 'editeur-plan', lambda: go(page, '#/plans-diete/d_seche', '.dt-it'))
        def food_pick():
            page.locator('[data-dt="add"]').first.click()
            page.wait_for_selector('#dtp-q')
        screen(page, 'choix-aliment', food_pick)
        page.keyboard.press('Escape')
        check(not page.errors, f'{tag} plans : erreurs {page.errors}')
    finally:
        ctx.close()


def lang_setting(browser, url):
    """Réglages › Langue sur un navigateur français : English recharge la page en anglais, Auto revient au français."""
    ctx, page = open_desk(browser, url, width=1440, ctx_opts={'locale': 'fr-FR'})
    try:
        go(page, '#/reglages', '#h-acc')
        with page.expect_navigation():
            page.click('[data-action=set-lang][data-val=en]')
        page.wait_for_selector('#app > *')
        check(page.evaluate('document.documentElement.lang') == 'en', 'Langue › English : page en anglais')
        check(page.evaluate("localStorage.getItem('mdlf_lang')") == 'en', 'Langue › English : choix gardé (mdlf_lang)')
        if page.locator('#h-acc').count():
            with page.expect_navigation():
                page.click('[data-action=set-lang][data-val=auto]')
            page.wait_for_selector('#app > *')
        else:
            page.evaluate("localStorage.removeItem('mdlf_lang')")
            page.reload()
            page.wait_for_selector('#app > *')
        check(page.evaluate('document.documentElement.lang') == 'fr', 'Langue › Auto : navigateur français, page en français')
        check(page.evaluate("localStorage.getItem('mdlf_lang')") is None, 'Langue › Auto : rien de gardé')
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for w, h, touch in SIZES:
                    for theme in ('dark', 'light'):
                        for lang in LOCALES:
                            before = len(FAILS)
                            run_case(browser, url, engine, w, h, touch, theme, lang)
                            print(f"  {'ok   ' if len(FAILS) == before else 'ÉCHEC'} {engine} {lang} {theme} {w}px", flush=True)
                lang_setting(browser, url)
                print(f'  ok    {engine} : réglage Langue' if not FAILS else f'  {engine} : réglage Langue contrôlé', flush=True)
            finally:
                browser.close()
    # Texte coupé en anglais sur un élément qui tient en français (le même écran, la même taille, le même thème)
    for (where, name), by in CUTS.items():
        fr = {c['el'] for c in by.get('fr', [])}
        en = [f"{c['el']} « {c['txt']} »" for c in by.get('en', []) if c['el'] not in fr]
        check(not en, f'{where} {name} : textes coupés en anglais seulement {en[:6]}')
    print(f'\nSite du coach en anglais : {len(FAILS)} échec(s), captures dans {SHOTS}')
    if FAILS:
        sys.exit(1)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
