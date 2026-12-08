"""Programme envoyé rouvert par le coach dans l'app (retour du coach Elkoue du 06/12/2026 : dans Coach › fiche de
l'élève › « Programmes envoyés », la ligne ne se touchait pas, impossible d'ouvrir le programme envoyé depuis le site
pour y ajouter un superset et le renvoyer).

1. Site du coach (Chromium, 1440 px, même thème) : « Nouveau programme pour hugo », trois exercices, 80 kg prescrits
   au squat, envoyé (identifiant w_…).
2. App du coach : la ligne « Programmes envoyés » est un bouton avec chevron ; un toucher ouvre le programme dans sa
   page (copie modifiable, coachCopySent) avec ses exercices et sa charge ; superset ajouté dans l'éditeur ;
   « Renvoyer à hugo » : même identifiant w_… (mise à jour, pas un 2e programme), 80 kg gardés, superset envoyé.
3. App de l'élève : « Mettre à jour » du programme déjà importé, le superset et la charge arrivent.

App iOS, site et Supabase simulés (tests/fake_account.py) : aucune requête ne sort. Captures : $PPL_SCRATCH/shots/lotprog_envoye/.
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 tests/test_prog_envoye.py (ou sans variable : appareils × 2 thèmes).
"""
import datetime
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT
from coach_web_fixtures import static_server, open_desk  # noqa: E402
from test_coach_web_v4 import wait_js  # noqa: E402

LOT = 'prog_envoye'
R = Results(LOT)
NOW = local_ms(2026, 12, 6, 18, 0, tz=PARIS)
SITE_PROGS = {}   # thème → programme envoyé par le site (une fois par thème)


def iso(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).isoformat()


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)


def signin(page, username):
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", username)
    settle(page)


def site_programme(bench, theme):
    """Programme créé et envoyé depuis le site du coach, tel que le serveur le garde : { id, data }."""
    if theme in SITE_PROGS:
        return SITE_PROGS[theme]
    with static_server() as url:
        ctx, page = open_desk(bench.browser('chromium'), url, width=1440, height=900, theme=theme, v4=True)
        try:
            hugo = page.evaluate("window.__sb.co.links.find(l => window.__sb.profiles[l.student]?.username === 'hugo').student")
            page.evaluate(f"location.hash = '#/eleve/{hugo}/programme'")
            page.wait_for_selector('.empty [data-pg=new]')
            page.click('.empty [data-pg=new]')
            page.wait_for_selector('#pg-name')
            for i, name in enumerate(('Squat barre', 'Développé couché', 'Tractions')):
                page.fill('#pg-add', name)
                page.press('#pg-add', 'Escape')   # suggestions refermées : elles couvrent « Ajouter »
                page.click('.pg-add button')
                page.locator('.pg-row[data-k]').nth(i).wait_for()
            k = page.locator('.pg-row[data-k]').first.get_attribute('data-k')
            page.fill(f'#pg-ld-{k}', '80')
            page.press(f'#pg-ld-{k}', 'Tab')
            page.click('[data-pg=send]')
            wait_js(page, f"window.__sb.co.progs.some(p => p.student === '{hugo}' && p.id.startsWith('w_'))")
            p = page.evaluate(f"window.__sb.co.progs.find(p => p.student === '{hugo}' && p.id.startsWith('w_'))")
            xs = p['data']['sessions'][0]['exercises']
            R.check(p['data']['name'] == 'Programme de hugo' and [x['name'] for x in xs] == ['Squat barre', 'Développé couché', 'Tractions']
                    and xs[0].get('load') == 80 and not any(x.get('ss') for x in xs), f'site-{theme} : programme envoyé, 80 kg au squat, sans superset {xs}')
            R.check(not page.errors, f'site-{theme} : erreurs {page.errors}')
            SITE_PROGS[theme] = {'id': p['id'], 'data': p['data']}
        finally:
            ctx.close()
    return SITE_PROGS[theme]


def t_rouvrir(bench, eng, dev, theme):
    t = tag(dev, theme)
    site = site_programme(bench, theme)
    pid = site['id']
    # ── 2. Le coach rouvre le programme dans l'app, ajoute un superset, renvoie ──
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'elkoue')
        hugo = page.evaluate("""([p, at]) => {
            const me = __sb.meId(); __sb.makeCoach(me);
            const hugo = __sb.addPerson({ username: 'hugo', avatar: '🐻', social: false });
            __sb.link(me, hugo, Date.now() - 20 * 86400000);
            __sb.co.progs.push({ coach: me, student: hugo, id: p.id, data: p.data, sent_at: at, seen: true });
            return hugo; }""", [site, iso(NOW - 2 * 86400_000)])
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate(f"routeTo('friends'); navigate(makeRoute('coach-student', '{hugo}'))")
        row = page.locator(f'.coach-sent[data-prog="{pid}"]')
        row.wait_for()
        R.check(row.evaluate("e => e.tagName") == 'BUTTON' and row.locator('svg').count() >= 1 and 'Programme de hugo' in row.inner_text(),
                f'{t} ligne envoyée : bouton avec chevron ({row.inner_text()!r})')
        box = row.bounding_box()
        R.check(box['height'] >= 44, f'{t} ligne envoyée : 44 pt ({box["height"]})')
        row.scroll_into_view_if_needed()
        shot(page, LOT, f'1-fiche-eleve-{t}')
        # Parcours « coach pressé » chronométré : chaque toucher compté, son libellé noté
        taps = []

        def tap(sel, nth=0):
            el = page.locator(sel).nth(nth)
            taps.append(' '.join(el.inner_text().replace('\u00a0', ' ').split()) or el.get_attribute('aria-label') or sel)
            el.click()

        t0 = time.monotonic()
        tap(f'.coach-sent[data-prog="{pid}"]')
        # Une seule séance : droit dans ses exercices, « Créer un superset » et « Renvoyer à hugo » visibles sans défiler
        page.wait_for_selector('.view.editor [data-action="ed-superset"]')
        local = page.evaluate(f"coachLocalOfSent('{pid}')")
        R.check(bool(local) and local.startswith('u_') and page.evaluate(f"data.userProgrammes['{local}'].sentId") == pid,
                f'{t} copie modifiable {local} qui retient {pid}')
        R.check(page.evaluate(f"data.myProgrammes.includes('{local}') && data.activeProgramme !== '{local}'"), f'{t} copie dans mes programmes, pas activée')
        btn = page.inner_text('.view.editor .prog-send-btn').replace('\u00a0', ' ').strip()
        R.check(btn == 'Renvoyer à hugo', f'{t} éditeur : « Renvoyer à hugo » ({btn!r})')
        vh = page.evaluate('innerHeight')
        for sel in ('[data-action="ed-superset"]', '.view.editor .prog-send-btn'):
            b = page.locator(sel).bounding_box()
            R.check(b and b['y'] + b['height'] <= vh and b['height'] >= 44, f'{t} éditeur : {sel} visible sans défiler, 44 pt ({b})')
        cat = page.evaluate(f"Object.keys(data.programmes['{local}'].exercises)[0]")
        exs = page.evaluate(f"data.programmes['{local}'].exercises['{cat}']")
        R.check([e['name'] for e in exs] == ['Squat barre', 'Développé couché', 'Tractions'] and exs[0].get('load') == 80,
                f'{t} exercices et charge reçus du site {[(e["name"], e.get("load")) for e in exs]}')
        shot(page, LOT, f'2-editeur-{t}')
        tap('[data-action="ed-superset"]')
        page.wait_for_selector('.ssp')
        shot(page, LOT, f'3-choix-superset-{t}')
        tap('.ssp .mpick__row', 1)
        tap('.ssp .mpick__row', 2)
        tap('.sheet__btn--confirm')
        settle(page)
        tags = [x.strip() for x in page.locator('.ed-row .ss-tag').all_inner_texts()]
        R.check(tags == ['A1', 'A2'], f'{t} éditeur : superset A1, A2 ({tags})')
        shot(page, LOT, f'4-superset-{t}')
        tap('.view.editor .prog-send-btn')
        page.wait_for_selector('.coach-send-view')
        settle(page)
        presc = page.inner_text(f'.coach-presc-btn[data-ex="{exs[0]["id"]}"]').replace('\u00a0', ' ').replace('\u202f', ' ')
        R.check(presc.startswith('Charge : 80 kg'), f'{t} écran Envoyer : 80 kg du site repris ({presc!r})')
        go = page.inner_text('[data-action="coach-send-go"]').replace('\u00a0', ' ').strip()
        R.check(go == 'Renvoyer à hugo', f'{t} écran Envoyer : « Renvoyer à hugo » ({go!r})')
        shot(page, LOT, f'5-renvoyer-{t}')
        tap('[data-action="coach-send-go"]')
        settle(page)
        dt = time.monotonic() - t0
        print(f'PARCOURS {t} : {len(taps)} touchers en {dt:.1f} s (automate) : ' + ' › '.join(taps), flush=True)
        R.check(len(taps) == 7, f'{t} parcours en 7 touchers ({len(taps)})')
        R.check(page.locator('.view.editor').count() == 1, f'{t} après l\'envoi : retour dans les exercices')
        # Retour : la page du programme sous l'éditeur
        page.click('[data-action="back"]')
        page.wait_for_selector('.view.programmes .prog-send-btn')
        shot(page, LOT, f'6-programme-{t}')
        mine = page.evaluate(f"__sb.co.progs.filter(p => p.student === '{hugo}')")
        R.check(len(mine) == 1 and mine[0]['id'] == pid, f'{t} renvoyé sous {pid}, pas de 2e programme ({[p["id"] for p in mine]})')
        xs = mine[0]['data']['sessions'][0]['exercises']
        R.check(xs[0].get('load') == 80 and not xs[0].get('ss') and xs[1].get('ss') and xs[1].get('ss') == xs[2].get('ss'),
                f'{t} envoyé : 80 kg gardés, superset développé + tractions {xs}')
        R.check(mine[0]['data']['name'] == 'Programme de hugo', f'{t} même nom')
        # Retour à la fiche : la ligne se rouvre sur la même copie (pas de doublon)
        page.evaluate(f"navigate(makeRoute('coach-student', '{hugo}'))")
        page.locator(f'.coach-sent[data-prog="{pid}"]').click()
        page.wait_for_selector('.view.editor .prog-send-btn')
        n = page.evaluate(f"Object.values(data.userProgrammes).filter(u => u.sentId === '{pid}').length")
        R.check(n == 1 and page.evaluate(f"coachLocalOfSent('{pid}')") == local, f'{t} une seule copie ({n})')
        R.check(not page.errors, f'{t} coach : aucune erreur JS {page.errors}')
        sent = mine[0]

    # ── 3. L'élève reçoit la mise à jour avec le superset ──
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'hugo')
        page.evaluate("""([p, at]) => { const c = __sb.addPerson({ username: 'elkoue', avatar: '🦁', social: false }); __sb.makeCoach(c);
            __sb.link(c, __sb.meId(), Date.now() - 20 * 86400000);
            __sb.co.progs.push({ coach: c, student: __sb.meId(), id: p.id, data: p.data, sent_at: at, seen: true }); window.__c = c; }""",
                      [site, iso(NOW - 2 * 86400_000)])
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("routeTo('friends'); navigate('coach-mine')")
        page.wait_for_selector('.coach-prog [data-action="coach-add-prog"]')
        page.click('.coach-prog [data-action="coach-add-prog"]')
        settle(page)
        tap_dialog(page, 'Passer à ce programme')
        settle(page)
        lid = page.evaluate('data.activeProgramme')
        # Le coach renvoie depuis son iPhone
        page.evaluate("""([p, at]) => { const x = __sb.co.progs.find(q => q.id === p.id && q.student === __sb.meId()); x.data = p.data; x.sent_at = at; x.seen = false; }""",
                      [sent, iso(NOW - 3600_000)])
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("navigate('coach-mine')")
        upd = page.locator('.coach-prog [data-action="coach-add-prog"]')
        upd.wait_for()
        R.check(upd.inner_text().strip() == 'Mettre à jour', f'{t} élève : « Mettre à jour » ({upd.inner_text()!r})')
        shot(page, LOT, f'5-eleve-maj-{t}')
        upd.click()
        settle(page)
        if page.locator('.ios-dialog').count():
            tap_dialog(page, 'Mettre à jour')
            settle(page)
        exs = page.evaluate(f"Object.values(data.programmes['{lid}'].exercises)[0]")
        R.check(exs[0].get('load') == 80 and exs[1].get('ss') and exs[1]['ss'] == exs[2].get('ss') and not exs[0].get('ss'),
                f'{t} élève : superset et 80 kg reçus {[(e["name"], e.get("ss"), e.get("load")) for e in exs]}')
        page.evaluate("routeTo('dashboard')")
        settle(page)
        page.evaluate(f"startSession(Object.keys(data.programmes['{lid}'].exercises)[0])")
        page.wait_for_selector('.view.session')
        settle(page)
        R.check(page.locator('.ss-card').count() == 1, f'{t} élève : carte de superset en séance')
        shot(page, LOT, f'6-eleve-seance-{t}')
        R.check(not page.errors, f'{t} élève : aucune erreur JS {page.errors}')


def t_deux_eleves(bench, eng, dev, theme):
    """Relecture du 08/12 : le même programme du site envoyé à hugo (80 kg) et à léa (60 kg). Rouvert depuis chacun,
    une copie par élève : la modification faite pour hugo (85 kg, pas renvoyée) n'est jamais écrasée par la version de
    léa ; hugo reçoit ensuite une version plus récente du site : la question est posée (Garder / Remplacer), une seule
    fois même au double toucher, et la copie modifiée survit à la donnée relue du stockage. Question lue avec le texte
    agrandi (28 px) : entière, boutons non coupés (iPhone SE en local, appareils de la CI sinon)."""
    t = tag(dev, theme)
    site = site_programme(bench, theme)
    pid = site['id']
    lea_data = json.loads(json.dumps(site['data']))
    lea_data['sessions'][0]['exercises'][0]['load'] = 60
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        open_app(page, theme)
        signin(page, 'elkoue')
        ids = page.evaluate("""([p, lea, at]) => {
            const me = __sb.meId(); __sb.makeCoach(me);
            const hugo = __sb.addPerson({ username: 'hugo', avatar: '🐻', social: false });
            const leaId = __sb.addPerson({ username: 'lea', avatar: '🦊', social: false });
            __sb.link(me, hugo, Date.now() - 20 * 86400000); __sb.link(me, leaId, Date.now() - 20 * 86400000);
            __sb.co.progs.push({ coach: me, student: hugo, id: p.id, data: p.data, sent_at: at, seen: true });
            __sb.co.progs.push({ coach: me, student: leaId, id: p.id, data: lea, sent_at: at, seen: true });
            return { hugo, lea: leaId }; }""", [site, lea_data, iso(NOW - 2 * 86400_000)])
        page.evaluate('coachRefresh()')
        settle(page)

        def open_from(uid, dbl=False):
            page.evaluate(f"navigate(makeRoute('coach-student', '{uid}'))")
            row = page.locator(f'.coach-student-view .coach-sent[data-prog="{pid}"]').last
            row.wait_for()
            row.scroll_into_view_if_needed()
            if dbl:
                # Double toucher : l'action reçue deux fois de suite, avant que la question ne s'affiche
                page.evaluate(f"(() => {{ const b = [...document.querySelectorAll('.coach-student-view .coach-sent[data-prog=\"{pid}\"]')].pop(); handleAction(null, b, 'coach-sent-open'); handleAction(null, b, 'coach-sent-open'); }})()")
            else:
                row.click()
            settle(page)

        def squat(local):
            return page.evaluate(f"Object.values(data.programmes['{local}'].exercises)[0][0].load")

        page.evaluate("routeTo('friends')")
        open_from(ids['hugo'])
        page.wait_for_selector('.view.editor')
        h = page.evaluate(f"coachLocalOfSent('{pid}', data, '{ids['hugo']}')")
        page.evaluate(f"Object.values(data.programmes['{h}'].exercises)[0][0].load = 85; save()")   # modifié pour hugo, pas renvoyé
        open_from(ids['lea'])
        page.wait_for_selector('.view.editor')
        l = page.evaluate(f"coachLocalOfSent('{pid}', data, '{ids['lea']}')")
        R.check(bool(h) and bool(l) and h != l, f'{t} une copie par élève ({h}, {l})')
        R.check(page.locator('.ios-dialog').count() == 0, f'{t} léa : sa copie s\'ouvre sans question')
        R.check(squat(l) == 60 and squat(h) == 85, f'{t} léa a sa version (60 kg), la modification pour hugo reste (85 kg) ({squat(l)}, {squat(h)})')
        btn = page.inner_text('.view.editor .prog-send-btn').replace('\u00a0', ' ').strip()
        R.check(btn == 'Renvoyer à lea', f'{t} copie de léa : « Renvoyer à lea » ({btn!r})')
        # Retour par hugo : sa copie, pas celle de léa
        open_from(ids['hugo'])
        page.wait_for_selector('.view.editor')
        R.check(page.locator('.ios-dialog').count() == 0 and squat(h) == 85, f'{t} retour par hugo : sa copie, 85 kg')
        # Le site renvoie à hugo une version plus récente (95 kg) ; app rechargée entre-temps
        newer = json.loads(json.dumps(site['data']))
        newer['sessions'][0]['exercises'][0]['load'] = 95
        page.evaluate("""([p, d, at, u]) => { const x = __sb.co.progs.find(q => q.id === p && q.student === u); x.data = d; x.sent_at = at; x.seen = false; }""",
                      [pid, newer, iso(NOW - 3600_000), ids['hugo']])
        # App relancée : la donnée relue du stockage (loadData, sanitizeData) ; le faux serveur, lui, vit dans la page
        page.evaluate('data = loadData()')
        page.evaluate('coachRefresh()')
        settle(page)
        R.check(squat(h) == 85, f'{t} app rechargée : modification non envoyée gardée')
        open_from(ids['hugo'], dbl=True)
        page.wait_for_selector('.ios-dialog')
        R.check(page.locator('.ios-dialog').count() == 1, f'{t} double toucher : une seule question ({page.locator(".ios-dialog").count()})')
        labels = [x.strip() for x in page.locator('.ios-dialog__btn').all_inner_texts()]
        R.check('Remplacer par sa version' in labels and 'Garder mes modifications' in labels, f'{t} question : remplacer ou garder ({labels})')
        big = page.add_style_tag(content='html { font-size: 28px !important; }')
        page.evaluate("window.dispatchEvent(new Event('resize'))")
        settle(page)
        fit = page.evaluate("""() => [...document.querySelectorAll('.ios-dialog__btn, .ios-dialog')].every(e => {
            const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 0.5 && e.scrollWidth <= e.clientWidth + 1; })""")
        R.check(fit, f'{t} texte agrandi : question entière, boutons non coupés')
        shot(page, LOT, f'7b-autre-version-texte-agrandi-{t}')
        big.evaluate('e => e.remove()')
        settle(page)
        shot(page, LOT, f'7-autre-version-{t}')
        tap_dialog(page, 'Garder mes modifications')
        page.wait_for_selector('.view.editor')
        R.check(squat(h) == 85, f'{t} « Garder » : 85 kg gardés')
        open_from(ids['hugo'])
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Remplacer par sa version')
        page.wait_for_selector('.view.editor')
        R.check(squat(h) == 95 and squat(l) == 60, f'{t} « Remplacer » : la version de hugo (95 kg), léa intacte ({squat(h)}, {squat(l)})')
        n = page.evaluate(f"Object.values(data.userProgrammes).filter(u => u.sentId === '{pid}').length")
        R.check(n == 2, f'{t} deux copies en tout ({n})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


if __name__ == '__main__':
    run_main(R, [t_rouvrir, t_deux_eleves])
