"""Site du coach : haut de la fiche d'un élève, « Cette semaine » en un clic (retour du coach Thibault, 09/12/2026 ;
docs/COACH_FICHE_ELEVE.md), à 768, 1024 et 1440 px, en sombre et en clair, dans les trois moteurs.

    python3 tests/test_coach_web_fiche.py
    PPL_ENGINES=webkit PPL_MESURE=1 python3 tests/test_coach_web_fiche.py

1. Léa (mardi 24 novembre, 15 h) : un clic depuis la liste, quatre chiffres depuis lundi (1 séance, habitude, volume,
   dernière séance hier), À traiter (messages non lus : lien vers Messages), dernière séance exercice par exercice
   (charge × reps, flèche contre la dernière fois) ; pas de défilement en largeur, cibles de 44 px ;
2. élève sans séance : « Pas encore de séance », rien d'inventé ; 500 séances et une séance de 60 exercices :
   12 montrés, « Et 48 autres exercices », fiche en moins de 2 s ;
3. pièges : double clic sur une ligne « À traiter » (un seul onglet ouvert), réseau coupé à l'ouverture (message et
   Réessayer), onglet rechargé (même semaine après reconnexion).
4. liste Élèves « depuis lundi », lundi 0 h 30 et dimanche 23 h 30 heure de Paris : mêmes données et mêmes comptes que
   Mes élèves de l'app (tests/coach_week_lundi.py, tests/test_fiche_eleve.py ; décision du 10/12, SB-475).

Faux Supabase (tests/fake_account.py) et élèves de tests/coach_web_fixtures.py : aucun réseau, code factice.
Captures : $PPL_SCRATCH/shots/coach-web-fiche/.
"""
import json
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401  (textes lus ramenés aux espaces simples : typo_norm)
from coach_web_fixtures import static_server, launch, open_desk, deadline  # noqa: E402
from test_coach_web import check, no_hscroll  # noqa: E402
from test_coach_web_v4 import wait_js  # noqa: E402
import coach_week_lundi as LUNDI  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,firefox,webkit').split(',') if e]
SIZES = [(1440, 900, False), (1024, 768, True), (768, 1024, True)]
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-fiche')

# Deux élèves de plus : « vide » (aucune séance) et « gros » (500 séances, la dernière de 60 exercices, ce matin)
EXTRA = r"""
(() => {
  const sb = window.__sb, co = sb.co, coach = window.__coachId, now = Date.now();
  const at = (k, h = 18) => { const d = new Date(now); d.setHours(h, 0, 0, 0); d.setDate(d.getDate() - k); return d.getTime(); };
  const legs = [{ name: 'Squat barre', measure: 'reps', sets: [{ weight: '100', reps: '5' }] }];
  const big = [{ id: 'g0', date: at(0, 8), duration: 3600000, label: 'Marathon', category: 'push', records: [],
    exercises: Array.from({ length: 60 }, (_, j) => ({ name: `Exercice ${String(j + 1).padStart(2, '0')}`, measure: 'reps', sets: [{ weight: String(20 + j), reps: '10' }] })) }];
  for (let i = 1; i < 500; i++) big.push({ id: 'g' + i, date: at(i), duration: 3600000, label: 'Legs', category: 'legs', records: [], exercises: legs });
  const add = (username, sessions) => {
    const id = sb.addPerson({ username, social: false, sessions });
    sb.link(coach, id, now - 600 * 86400e3);
    co.links.find(x => x.student === id).seen = now;
    return id;
  };
  // Une note de Léa sur sa dernière séance (lue sur la fiche sans ouvrir la séance)
  const lp = sb.so.posts[window.__lea].slice().sort((a, b) => b.data.date - a.data.date)[0];
  if (lp) lp.data.notes = 'Hip thrust plus facile, genou droit qui tire un peu en fin de séance.';
  window.__vide = add('vide', []);
  window.__gros = add('gros', big);
})();
"""


def sp(t):
    return (t or '').replace(' ', ' ').replace(' ', ' ')


def snap(page, w, theme, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, f'{name}-{w}-{theme}.png'))


def open_from_list(page, name):
    """Un clic sur la ligne de l'élève ; rend le temps (ms, dans la page) jusqu'à « Cette semaine » affiché."""
    page.evaluate("""() => { window.__t0 = 0; document.addEventListener('click', () => { if (!window.__t0) window.__t0 = performance.now(); }, { capture: true, once: true }); }""")
    page.locator('.lst .row', has_text=name).first.click()
    wait_js(page, "!!document.querySelector('.cw-desk .cw-stats')")
    return page.evaluate('performance.now() - window.__t0')


def case(browser, url, engine, w, h, touch, theme):
    tag = f'{engine} {w}px {theme}'
    ctx, page = open_desk(browser, url, width=w, height=h, theme=theme, touch=touch, pre=EXTRA)
    try:
        ms = open_from_list(page, 'lea')
        check(ms < 2000, f'{tag} : un clic, fiche lisible en {ms:.0f} ms')
        if os.environ.get('PPL_MESURE'):
            print(f'MESURE {tag} fiche : 1 clic, {ms:.0f} ms', flush=True)
        st = sp(page.inner_text('.cw-stats'))
        check(st.startswith('Séances\n1') and "d'habitude" in st and 'kg' in st and 'Hier' in st, f'{tag} : quatre chiffres depuis lundi ({st!r})')
        todo = sp(page.inner_text('.cw-desk #h-cw-todo + .group'))
        check('messages non lus' in todo and 'genou droit qui tire' in todo, f'{tag} : À traiter, douleur notée et messages ({todo!r})')
        href = page.get_attribute('.cw-todo[data-todo="unread"]', 'href') or ''
        check(href.endswith('/messages'), f'{tag} : le message mène à Messages ({href})')
        note = sp(page.inner_text('.cw-sess'))
        check('genou droit qui tire' in note, f'{tag} : notes de l\'élève sur la séance ({note!r})')
        rows = [sp(x) for x in page.locator('.cw-exs .cw-ex').all_inner_texts()]
        check(len(rows) == 4 and all(' kg × 8' in r for r in rows), f'{tag} : 4 exercices en clair ({rows})')
        check(any('↑' in r for r in rows), f'{tag} : flèche en hausse contre la dernière fois ({rows})')
        no_hscroll(page, tag)
        small = page.evaluate("[...document.querySelectorAll('.cw-desk a, .cw-desk button')].map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length")
        check(small == 0, f'{tag} : cibles de 44 px ({small} trop petites)')
        snap(page, w, theme, '1-lea')
        # Double clic sur À traiter : un seul onglet ouvert, celui des messages
        n0 = page.evaluate('history.length')
        page.locator('.cw-todo[data-todo="unread"]').dblclick()
        wait_js(page, "location.hash.endsWith('/messages')")
        check(page.evaluate('history.length') - n0 <= 1, f'{tag} : double clic, une seule page')
        page.evaluate("history.back()")
        wait_js(page, "!!document.querySelector('.cw-desk')")
        # Sans séance, puis 500 séances et 60 exercices
        page.evaluate("location.hash = '#/eleve/' + window.__vide")
        wait_js(page, "!!document.querySelector('.cw-desk')")
        t = sp(page.inner_text('.cw-desk'))
        check('Pas encore de séance' in t and page.locator('.cw-ex').count() == 0, f'{tag} : sans séance ({t[:120]!r})')
        snap(page, w, theme, '2-vide')
        t0 = time.time()
        page.evaluate("location.hash = '#/eleve/' + window.__gros")
        wait_js(page, "document.querySelectorAll('.cw-ex').length === 12")
        check(time.time() - t0 < 4, f'{tag} : 500 séances en {time.time() - t0:.1f} s')
        check('Et 48 autres exercices' in page.inner_text('.cw-exs'), f'{tag} : 60 exercices, 12 montrés')
        no_hscroll(page, f'{tag} 500 séances')
        snap(page, w, theme, '3-gros')
        # Capture de WebKit : Playwright pose une feuille de style (curseur caché) que la CSP refuse ; seule exception tolérée
        errs = [e for e in page.errors if not e.startswith('Refused to apply a stylesheet')]
        check(not errs, f'{tag} : aucune erreur {errs[:3]}')
        print(f'OK {tag}', flush=True)
    except Exception:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f'echec-{engine}-{w}-{theme}.png'), full_page=True)
        raise
    finally:
        ctx.close()


def traps(browser, url, engine):
    tag = f'{engine} pièges'
    ctx, page = open_desk(browser, url, width=1440, theme='dark', pre=EXTRA)
    try:
        open_from_list(page, 'lea')
        before = sp(page.inner_text('.cw-stats'))
        # Réseau coupé à l'ouverture d'une fiche : message et Réessayer, rien d'inventé
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector('.lst')
        page.evaluate("__sb.fail.weeks = 'offline'; __sb.fail.coach = 'offline'; view.student = null")
        page.locator('.lst .row', has_text='tom').first.click()
        wait_js(page, "!!document.querySelector('[data-action=reload]') || !!document.querySelector('.cw-desk')")
        check(page.locator('.cw-desk').count() == 0 and page.locator('[data-action="reload"]').count() >= 1, f'{tag} : hors ligne, Réessayer')
        page.evaluate("__sb.fail.weeks = null; __sb.fail.coach = null")
        page.locator('[data-action="reload"]').first.click()
        wait_js(page, "!!document.querySelector('.cw-desk .cw-stats')")
        check('Séances' in page.inner_text('.cw-stats'), f'{tag} : réseau revenu, la semaine')
        # Onglet rechargé sur la fiche de Léa : même semaine (après reconnexion si la session ne survit pas)
        page.evaluate("location.hash = '#/eleve/' + window.__lea")
        wait_js(page, "!!document.querySelector('.cw-desk .cw-stats')")
        page.reload()
        page.wait_for_selector('#app > *')
        if page.locator('#login-email').count():
            page.fill('#login-email', 'coach@exemple.test')
            page.click('form[data-form="email"] button')
            page.wait_for_selector('#login-code')
            page.fill('#login-code', '123456')
            page.click('form[data-form="code"] button')
        page.evaluate("location.hash = '#/eleve/' + window.__lea")
        wait_js(page, "!!document.querySelector('.cw-desk .cw-stats')")
        check(sp(page.inner_text('.cw-stats')) == before, f'{tag} : rechargé, même semaine')
        print(f'OK {tag}', flush=True)
    finally:
        ctx.close()


def phone(browser, url, engine):
    """Site à 360 et 375 px (Galaxy S8, iPhone SE) : les quatre chiffres ne se chevauchent pas, « 1 sur 4 d'habitude »
    reste dans sa case, les 7 jours tiennent sur une ligne (scripts code du 09/12 : « d'habitude » débordait sur le volume)."""
    for w in (360, 375):
        tag = f'{engine} {w}px'
        ctx, page = open_desk(browser, url, width=w, height=740, theme='light', touch=True, pre=EXTRA)
        try:
            open_from_list(page, 'lea')
            bad = page.evaluate("""() => {
              const out = [], boxes = [...document.querySelectorAll('.cw-stats .stat')].map(e => e.getBoundingClientRect());
              document.querySelectorAll('.cw-stats .stat b, .cw-stats .cw-days').forEach(e => {
                const box = e.closest('.stat').getBoundingClientRect(), r = e.getBoundingClientRect();
                if (e.scrollWidth > e.clientWidth + 1 || r.right > box.right + 1) out.push('déborde : ' + e.textContent.trim().slice(0, 30));
              });
              boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('cases superposées'); }));
              const tops = new Set([...document.querySelectorAll('.cw-stats .cw-day')].map(e => Math.round(e.getBoundingClientRect().top)));
              if (tops.size > 1) out.push('7 jours sur ' + tops.size + ' lignes');
              return out;
            }""")
            check(not bad, f'{tag} : chiffres de la semaine lisibles ({bad})')
            no_hscroll(page, tag)
            snap(page, w, 'light', '4-telephone')
            print(f'OK {tag}', flush=True)
        finally:
            ctx.close()


def week_list(browser, url, engine):
    """Liste Élèves comptée depuis lundi, comme Mes élèves de l'app : lundi 0 h 30 puis dimanche 23 h 30 (Paris)."""
    for label, at in LUNDI.MOMENTS:
        tag = f'{engine} liste {label}'
        pre = """(() => { const sb = window.__sb, coach = window.__coachId, people = %s;
          for (const [name, s] of Object.entries(people)) {
            const id = sb.addPerson({ username: name, social: false, sessions: s });
            sb.link(coach, id, Date.now() - 120 * 86400e3);
            sb.co.links.find(x => x.student === id).seen = Date.now();
          } })();""" % json.dumps(LUNDI.sessions(at))
        ctx, page = open_desk(browser, url, width=1440, theme='light', pre=pre, now=at)
        try:
            page.locator('.seg [data-filter="all"]').click()
            for name in LUNDI.NAMES:
                want = LUNDI.EXPECTED[at][name]
                row = page.evaluate("""(name) => { const r = [...document.querySelectorAll('.lst .row')].find(e => e.querySelector('.who-t b')?.textContent === name);
                    return { days: [...r.querySelectorAll('.ses i')].map(e => (e.classList.contains('d') ? 1 : 0)), done: r.querySelector('.ses b').firstChild.textContent,
                      label: r.querySelector('.ses').getAttribute('aria-label'), todo: r.querySelector('.todo').textContent }; }""", name)
                check(row['days'] == want['days'], f"{tag} {name} : 7 jours depuis lundi {row['days']} (attendu {want['days']})")
                check(row['done'] == str(want['done']), f"{tag} {name} : {row['done']} séance(s) depuis lundi (attendu {want['done']})")
                check(row['label'].startswith('Depuis lundi'), f"{tag} {name} : libellé {row['label']!r}")
                check(('En retard' in row['todo']) == want['warn'], f"{tag} {name} : à relancer ({sp(row['todo'])!r})")
                if want['warn']:
                    check(want['signal'] in sp(row['todo']), f"{tag} {name} : même texte que l'app ({sp(row['todo'])!r})")
            snap(page, 1440, 'light', f"5-liste-{label.replace(' ', '_')}")
            errs = [e for e in page.errors if not e.startswith('Refused to apply a stylesheet')]
            check(not errs, f'{tag} : aucune erreur {errs[:3]}')
            print(f'OK {tag}', flush=True)
        finally:
            ctx.close()


def main():
    fails = 0
    with sync_playwright() as pw, static_server() as url:
        for engine in ENGINES:
            browser = launch(pw, engine)
            try:
                for w, h, touch in SIZES:
                    for theme in ('dark', 'light'):
                        try:
                            with deadline(f'{engine} {w} {theme}'):
                                case(browser, url, engine, w, h, touch, theme)
                        except Exception:
                            fails += 1
                            traceback.print_exc()
                try:
                    with deadline(f'{engine} téléphone'):
                        phone(browser, url, engine)
                except Exception:
                    fails += 1
                    traceback.print_exc()
                try:
                    with deadline(f'{engine} liste depuis lundi'):
                        week_list(browser, url, engine)
                except Exception:
                    fails += 1
                    traceback.print_exc()
                try:
                    with deadline(f'{engine} pièges'):
                        traps(browser, url, engine)
                except Exception:
                    fails += 1
                    traceback.print_exc()
            finally:
                browser.close()
    print('ÉCHECS :', fails if fails else 'aucun', flush=True)
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
