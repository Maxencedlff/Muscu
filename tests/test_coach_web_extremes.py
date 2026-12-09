"""Appli web du coach, données extrêmes (tour « site coach, données extrêmes » du 08/12) : chaque erreur trouvée,
corrigée et gardée ici. Chromium, Firefox et WebKit, sombre et clair.

    python3 tests/test_coach_web_extremes.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_extremes.py

1. Charge hors limites (999, -5, 1e3), commune ou série par série : la charge d'avant reste, message sous le champ
   (« 500 kg au plus ») ; tapée puis « Envoyer » sans quitter le champ : rien ne part, le message le dit.
2. Pseudo de 20 lettres : coupé « … » dans le titre de la fiche, jamais sous Écrire et Appel vidéo ; nom entier en title.
3. Nom d'exercice de 80 lettres sans espace : la fiche (Charges, Programme, « Enchaîner avec ») ne défile pas en largeur.
4. Séries « 12,5 », 0, -3, 99 : arrondies (12,5 → 13) puis ramenées à 1 à 10, avec un message.
5. Reps 999 : ramenées à 100, avec un message.
6. Programme reçu avec 60 exercices dans une séance : le coach est prévenu (« 40 exercices au plus par séance »).
7. Texte libre (bulles, consigne, nom d'exercice, champs de saisie) en dir="auto" : une bulle en arabe se lit de droite
   à gauche.

Faux Supabase de tests/fake_account.py (aucun réseau, aucune donnée réelle). Un navigateur à la fois, sans fenêtre.
"""
import json
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401
from coach_web_fixtures import static_server, launch, open_desk, deadline  # noqa: E402
from test_coach_web import check, no_hscroll  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,firefox,webkit').split(',') if e]
THEMES = ('dark', 'light')
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-extremes')

LONG_NAME = 'mmmmmmmmmmmmmmmmmmmm'                               # pseudo au plus long permis (20)
LONGWORD = 'Superdéveloppécouchéinclinéaveclesh' + 'a' * 45     # nom d'exercice de 80 caractères sans espace
ARABIC = 'تمرين القرفصاء مع البار'

# Élève au pseudo de 20 lettres : séances avec un exercice au nom sans espace (Charges), programme reçu où il précède un
# autre exercice (« Enchaîner avec … »), message en arabe ; Léa reçoit un programme de 60 exercices dans sa 1re séance
SEED = r"""
(() => {
  const LW = %s, AR = %s, NAME = %s;
  const sb = window.__sb, co = sb.co, coach = window.__coachId, now = Date.now();
  const at = (k, h = 18) => { const d = new Date(now); d.setHours(h, 0, 0, 0); d.setDate(d.getDate() - k); return d.getTime(); };
  const sess = k => ({ id: 'xl' + k, date: at(k), duration: 3600000, label: 'Push', programme: 'x', category: 'push',
    exercises: [LW, 'Squat'].map((name, j) => ({ name, measure: 'reps', sets: [{ weight: String(40 + k + j), reps: '8' }, { weight: String(42 + k + j), reps: '6' }] })), records: [] });
  const id = sb.addPerson({ username: NAME, social: false, sessions: [1, 3, 5, 8].map(sess) });
  sb.link(coach, id, at(30)); co.links.find(l => l.student === id).seen = at(9);
  co.progs.push({ coach, student: id, id: 'long1', data: { name: 'Long', sessions: [{ key: 'a', label: 'A', exercises: [
    { name: 'Squat', sets: 3, repMin: 8, repMax: 10 }, { name: LW, sets: 3, repMin: 8, repMax: 10 }] }] }, sent_at: new Date(at(3)).toISOString(), seen: false });
  sb.msg(id, false, AR, at(0, 9));
  window.__long = id;
  const N = ['Squat', 'Développé couché', 'Rowing barre', 'Hip thrust', 'Fentes bulgares'];
  const sessions = [{ key: 's0', label: 'Séance géante', exercises: Array.from({ length: 60 }, (_, i) => ({ name: N[i %% 5] + ' ' + (i + 1), sets: 4, repMin: 8, repMax: 12 })) },
    { key: 's1', label: 'Séance B', exercises: [{ name: 'Squat', sets: 3, repMin: 8, repMax: 12 }] }];
  co.progs.push({ coach, student: window.__lea, id: 'gros60', data: { name: 'Gros programme', sessions }, sent_at: new Date(now - 3600e3).toISOString(), seen: false });
})();
""" % (json.dumps(LONGWORD), json.dumps(ARABIC), json.dumps(LONG_NAME))

EX = "n => { for (const s of pg.draft.sessions) { const e = s.exercises.find(x => x.name === n); if (e) return e; } }"
ERR = "k => document.getElementById('pg-err-' + k)?.innerText || ''"


def shot(page, name, full=False):
    """Capture ; la feuille en ligne que WebKit pose pour la capture (refusée par la CSP du site) n'est pas une erreur."""
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=full)
    page.wait_for_timeout(150)
    page.errors[:] = [e for e in page.errors if 'Refused to apply a stylesheet' not in e]
    page.evaluate("window.__csp = (window.__csp || []).filter(x => x !== 'style-src-elem inline')")   # la même, vue par la CSP


def go(page, h, wait):
    page.evaluate(f"location.hash = {h!r}.replace('LEA', window.__lea).replace('LONG', window.__long)")
    page.wait_for_selector(wait)


def typed(page, sel, value):
    """Saisie puis Tab (le champ quitté : règles de l'app et rendu)."""
    page.fill(sel, value)
    page.press(sel, 'Tab')
    page.wait_for_timeout(200)


def numbers(page, t):
    """1, 4, 5 : charges, séries et reps hors limites dans l'éditeur du programme de Léa."""
    go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
    if page.input_value('#pg-prog') != 'seche4':
        page.select_option('#pg-prog', 'seche4')
        page.wait_for_timeout(400)
    k = page.locator('.pg-row[data-k]:has(.pg-ex b:text-is("Rowing barre"))').get_attribute('data-k')
    typed(page, f'#pg-ld-{k}', '50')
    check(page.evaluate(ERR, k) == '', f'{t} : charge 50, aucun message')
    for bad, word in (('999', '500 kg au plus'), ('-5', '0 à 500 kg'), ('1e3', '0 à 500 kg')):
        typed(page, f'#pg-ld-{k}', bad)
        load = page.evaluate(EX, 'Rowing barre').get('load')
        check(load == 50, f'{t} : charge {bad!r} refusée, la charge d\'avant (50) reste (lu {load!r})')
        check(page.input_value(f'#pg-ld-{k}') == '50', f'{t} : charge {bad!r}, le champ remontre 50')
        msg = page.evaluate(ERR, k)
        check(word in msg, f'{t} : charge {bad!r}, message sous le champ ({msg!r})')
        check(page.get_attribute(f'#pg-ld-{k}', 'aria-invalid') == 'true', f'{t} : charge {bad!r}, champ marqué invalide')
    shot(page, f'charge-refusee-{t.replace(" ", "-")}')
    typed(page, f'#pg-ld-{k}', '12,5')
    check(page.evaluate(EX, 'Rowing barre').get('load') == 12.5, f'{t} : 12,5 kg pris')
    check(page.evaluate(ERR, k) == '', f'{t} : 12,5 kg, plus de message')
    # Tapée puis « Envoyer » sans quitter le champ : rien ne part, le message le dit
    n0 = page.evaluate("JSON.stringify(window.__sb.co.progs.find(p => p.student === window.__lea && p.id === 'seche4').data)")
    page.fill(f'#pg-ld-{k}', '999')
    page.click('[data-pg=send]')
    page.wait_for_timeout(500)
    n1 = page.evaluate("JSON.stringify(window.__sb.co.progs.find(p => p.student === window.__lea && p.id === 'seche4').data)")
    check(n0 == n1, f'{t} : 999 kg puis Envoyer, rien n\'est parti')
    check('500 kg au plus' in page.evaluate(ERR, k), f'{t} : 999 kg puis Envoyer, message sous le champ')
    # Le rendu qui suit un clic attend la fin du clic (deskPgRenderSafe, 1 s) : la saisie suivante est relue après
    page.wait_for_timeout(1100)
    # Séries : arrondies, ramenées de 1 à 10, avec un message
    for val, want, word in (('12,5', 10, '10 séries au plus'), ('3,5', 4, 'Arrondi à 4 séries'), ('0', 1, '1 série au moins'),
                            ('-3', 1, '1 série au moins'), ('99', 10, '10 séries au plus'), ('abc', 10, 'valeur d\'avant gardée'), ('4', 4, '')):
        typed(page, f'#pg-sets-{k}', val)
        sets = page.evaluate(EX, 'Rowing barre').get('sets')
        msg = page.evaluate(ERR, k)
        check(sets == want, f'{t} : séries {val!r} → {want} (lu {sets!r})')
        check((word in msg) if word else msg == '', f'{t} : séries {val!r}, message {msg!r} (attendu {word!r})')
        if val == 'abc':
            # Message sous les champs de la ligne, pas écrasé dans la colonne Séries de 66 px (6 lignes de 66 px au piège
            # mise_en_page du 09/12) : 2 lignes au plus, sous le champ des séries
            box = page.evaluate("""k => { const m = document.getElementById('pg-err-' + k), f = document.getElementById('pg-sets-' + k);
              const r = m.getBoundingClientRect(), q = f.getBoundingClientRect(), lh = parseFloat(getComputedStyle(m).lineHeight);
              return { w: r.width, lignes: Math.round(r.height / lh), sous: r.top >= q.bottom - 1, gauche: Math.abs(r.left - q.left) < 2 }; }""", k)
            check(box['w'] > 200 and box['lignes'] <= 2 and box['sous'] and box['gauche'], f'{t} : message des séries lisible sous la ligne ({box})')
    # Reps : 999 ramenées à 100, avec un message
    typed(page, f'#pg-hi-{k}', '999')
    e = page.evaluate(EX, 'Rowing barre')
    check(e.get('repMax') == 100, f'{t} : reps 999 → 100 ({e.get("repMax")!r})')
    check('100 reps au plus' in page.evaluate(ERR, k), f'{t} : reps 999, message')
    typed(page, f'#pg-hi-{k}', '12')
    # Série par série (Développé couché) : 999 sur la série 3, la charge d'avant reste
    kd = page.locator('.pg-row[data-k]:has(.pg-ex b:text-is("Développé couché"))').get_attribute('data-k')
    before = page.evaluate(EX, 'Développé couché').get('loads')
    if page.locator(f'#pg-ld2-{kd}').count():
        typed(page, f'#pg-ld2-{kd}', '999')
        after = page.evaluate(EX, 'Développé couché').get('loads')
        check(after == before, f'{t} : série 3 à 999 kg refusée, charges d\'avant gardées ({before} → {after})')
        check('500 kg au plus' in page.evaluate(ERR, kd), f'{t} : série 3 à 999 kg, message sous le champ')
        shot(page, f'serie-refusee-{t.replace(" ", "-")}')


def long_texts(page, t):
    """2, 3, 7 : pseudo de 20 lettres, nom sans espace, bulle en arabe."""
    go(page, '#/eleve/LONG', 'main h1')
    page.wait_for_timeout(500)
    h = page.evaluate("""(() => { const h = document.querySelector('main h1'), r = h.getBoundingClientRect();
        const btn = [...document.querySelectorAll('main .head-btns .btn, main .head-btns button')].filter(b => { const q = b.getBoundingClientRect(); return q.width && q.left < r.right - 1 && q.right > r.left && q.top < r.bottom && q.bottom > r.top; });
        return { title: h.getAttribute('title'), cut: h.scrollWidth > h.clientWidth, over: btn.map(b => b.innerText.trim()) }; })()""")
    check(not h['over'], f'{t} : le pseudo passe sous les boutons {h["over"]}')
    check(h['title'] == LONG_NAME, f'{t} : nom entier en title ({h["title"]!r})')
    no_hscroll(page, f'{t} fiche (pseudo et nom d\'exercice longs)')
    shot(page, f'fiche-longue-{t.replace(" ", "-")}')
    # Charges : liste et sous-titre avec le nom sans espace
    wide = page.evaluate("""[...document.querySelectorAll('.ld-row, .ld-sub')].filter(el => el.scrollWidth > el.clientWidth + 2).length""")
    check(wide == 0, f'{t} : liste des charges plus large que son cadre ({wide})')
    # Programme : nom sans espace, « Enchaîner avec <nom sans espace> » (réglages du Squat, juste avant)
    go(page, '#/eleve/LONG/programme', '.pg-row[data-k]')
    k = page.locator('.pg-row[data-k]').first.get_attribute('data-k')
    page.click(f'#pg-open-{k}')
    page.wait_for_selector(f'#pg-cons-{k}')
    check(LONGWORD in page.inner_text(f'#pg-ss-l-{k}'), f'{t} : « Enchaîner avec » le nom sans espace')
    no_hscroll(page, f'{t} programme (nom sans espace)')
    wide = page.evaluate("""[...document.querySelectorAll('.pg-ex b, .pg-link .grow')].filter(el => el.getBoundingClientRect().right > el.parentElement.getBoundingClientRect().right + 2).length""")
    check(wide == 0, f'{t} : nom d\'exercice ou « Enchaîner avec » hors de son cadre ({wide})')
    check(page.get_attribute('.pg-ex b', 'dir') == 'auto', f'{t} : nom d\'exercice en dir=auto')
    check(page.get_attribute(f'#pg-cons-{k}', 'dir') == 'auto', f'{t} : consigne en dir=auto')
    shot(page, f'programme-long-{t.replace(" ", "-")}', True)
    # Bulle en arabe : de droite à gauche
    go(page, '#/messages/LONG', '.bub')
    d = page.evaluate(f"""(() => {{ const p = [...document.querySelectorAll('.bub p')].find(p => p.textContent.includes({json.dumps(ARABIC)}));
        return p ? [p.getAttribute('dir'), getComputedStyle(p).direction] : null; }})()""")
    check(d == ['auto', 'rtl'], f'{t} : bulle en arabe lue de droite à gauche ({d})')
    check(page.get_attribute('#chat-in', 'dir') == 'auto', f'{t} : champ du message en dir=auto')
    shot(page, f'bulle-arabe-{t.replace(" ", "-")}')


def cut60(page, t):
    """6 : programme reçu de 60 exercices, coupé à 40 par l'app : le coach est prévenu."""
    go(page, '#/eleve/LEA/programme', '.pg-row[data-k]')
    if page.input_value('#pg-prog') != 'gros60':
        page.select_option('#pg-prog', 'gros60')
        page.wait_for_timeout(400)
    rows = page.locator('.pg-row[data-k]').count()
    note = page.locator('.pg-note.warn').all_inner_texts()
    check(rows == 40, f'{t} : 40 exercices affichés ({rows})')
    check(any('40 exercices au plus par séance' in x and '60 exercices' in x for x in note), f'{t} : coach prévenu de la coupe ({note})')
    shot(page, f'programme-60-{t.replace(" ", "-")}')


def case(browser, url, eng, theme):
    t = f'{eng} {theme}'
    ctx, page = open_desk(browser, url, width=1440, theme=theme, v4=True, checkins=True, pre=SEED)
    try:
        with deadline(t, 150):
            # Ordre : rien de modifié avant numbers (un brouillon en cours demanderait confirmation pour changer de fiche)
            cut60(page, t)
            long_texts(page, t)
            numbers(page, t)
            check(not page.errors, f'{t} : erreurs de page {page.errors[:3]}')
            csp = page.evaluate('window.__csp || []')
            check(not csp, f'{t} : CSP {csp[:3]}')
        print(f'  ok    {t}', flush=True)
    except Exception:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, f'echec-{eng}-{theme}.png'), full_page=True)
        raise
    finally:
        ctx.close()


def main():
    with sync_playwright() as pw, static_server() as url:
        for eng in ENGINES:
            b = launch(pw, eng)
            try:
                for th in THEMES:
                    case(b, url, eng, th)
            finally:
                b.close()
    print(f'\nSite coach, données extrêmes : OK ({", ".join(ENGINES)})')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
