"""Social : réponses du serveur dans le désordre (réseau lent, touchers rapides), app iOS simulée.
- Réagir puis retirer très vite, la 1re réponse arrivant après la 2e : l'écran finit comme le serveur (plus de
  ❤️ « 1 » fantôme). Même chose quand le serveur traite la 1re requête après la 2e.
- Le fil relu ensuite ne change rien (écran déjà juste).
- Deux demandes acceptées à la suite, vite : la relecture de l'état partie avant la 2e acceptation ne la
  remet pas à l'écran (socialRefresh relit une fois de plus).

Réseau simulé (LATENCY) : window.__lat = { pre: {fn: [ms…]}, post: {fn: [ms…]} } ; pre retarde le traitement
par le serveur (ordre de traitement), post le retour de la réponse (ordre d'arrivée). Tiré du tour 4 des
scripts bugs, scénario E. Captures : $PPL_SCRATCH/shots/lotsocialdesordre/.
Lancer : PPL_ONCE=1 python3 tests/test_social_desordre.py
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'socialdesordre'
R = Results(LOT)
DAY = 86400_000

LATENCY = r"""
(() => {
  const orig = window.supabase.createClient;
  window.__lat = { pre: {}, post: {} };
  const wait = ms => ms > 0 ? new Promise(r => setTimeout(r, ms)) : null;
  const pick = (m, fn) => { const v = m[fn]; return Array.isArray(v) ? (v.length ? v.shift() : 0) : (v || 0); };
  window.supabase.createClient = (...a) => {
    const c = orig(...a), rpc = c.rpc;
    c.rpc = async (fn, args) => {
      const w1 = wait(pick(window.__lat.pre, fn)); if (w1) await w1;
      const r = await rpc(fn, args);
      const w2 = wait(pick(window.__lat.post, fn)); if (w2) await w2;
      return r;
    };
    return c;
  };
})();
"""


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(LATENCY)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
    settle(page)
    page.evaluate("""async () => { await accountSignInWith('apple', async () => 'add');
        await accountSaveProfile({ username: 'max' }); await socialEnable(true); }""")
    settle(page)
    page.evaluate('syncNow()')
    settle(page)


def sessions(prefix, n):
    now = int(time.time() * 1000)
    return [{'id': f'{prefix}{i:02d}', 'date': now - (1 + i) * DAY, 'duration': 50 * 60_000,
             'programme': 'ppl', 'category': 'push', 'label': 'Push',
             'exercises': [{'name': 'Développé couché', 'sets': [{'weight': '80', 'reps': '8'}]}]} for i in range(n)]


def setup(page):
    """Léa (suivie, 3 séances), Zoé et Hugo (demandes reçues)."""
    return page.evaluate("""(s) => {
        const lea = __sb.addPerson({ username: 'lea', avatar: '🦊', sessions: s });
        const zoe = __sb.addPerson({ username: 'zoe', avatar: '🐱' });
        const hugo = __sb.addPerson({ username: 'hugo', avatar: '🐶' });
        const me = __sb.meId();
        __sb.follow(me, lea); __sb.follow(lea, me);
        __sb.follow(zoe, me, 'pending'); __sb.follow(hugo, me, 'pending');
        return { lea, me, leaSid: s[0].id };
    }""", sessions('l', 3))


def open_social(page):
    page.click('.tabbar [data-tab="friends"]')
    until(page, "() => !document.querySelector('#app').innerText.includes('Chargement')", 8000)
    settle(page)


def react_state(page, owner, sid):
    """(réaction affichée, réaction sur le serveur, bouton ❤️ appuyé, total affiché)."""
    return page.evaluate("""([o, s]) => {
        const r = socialSessionOf(o, s);
        const b = __sb.so.bravos.find(x => x.owner === o && x.sid === s && x.user === __sb.meId());
        const btn = document.querySelector(`[data-action="social-react"][data-owner="${o}"][data-id="${s}"]`);
        return [r && r.my, b ? b.kind : null, btn && btn.getAttribute('aria-pressed'), r && r.bravos,
                __sb.so.bravos.filter(x => x.owner === o && x.sid === s).length];
    }""", [owner, sid])


def tap_twice(page, heart):
    heart.click()
    page.wait_for_timeout(80)
    heart.click()
    page.wait_for_timeout(2000)
    settle(page)


def o_reactions_desordre(bench):
    for eng, dev in (('webkit', 'iPhone 13'), ('chromium', 'Pixel 7')):
        t = f'{dev}'.replace(' ', '_')
        with bench.page(eng, dev, 'dark') as page:
            open_app(page, 'dark')
            ids = setup(page)
            open_social(page)
            page.wait_for_selector('.feed-card [data-action="social-react"]')
            heart = page.locator(f'[data-action="social-react"][data-id="{ids["leaSid"]}"]')

            # 1. Réponses dans le désordre : celle du ❤️ revient après celle du retrait
            page.evaluate('window.__lat.post.set_reaction = [900, 50]')
            tap_twice(page, heart)
            ui, srv, btn, shown, n = react_state(page, ids['lea'], ids['leaSid'])
            shot(page, LOT, f'1-reponses-desordre-{t}')
            R.check(ui == srv == None and btn != 'true' and shown == n == 0,
                    f'{t} réponses dans le désordre : écran {ui}/{btn} ({shown}), serveur {srv} ({n})')

            # 2. Traitement dans le désordre : le serveur traite le ❤️ après le retrait (il garde le ❤️)
            page.evaluate('window.__lat.post.set_reaction = []; window.__lat.pre.set_reaction = [900, 50]')
            tap_twice(page, heart)
            ui, srv, btn, shown, n = react_state(page, ids['lea'], ids['leaSid'])
            shot(page, LOT, f'2-traitement-desordre-{t}')
            R.check(ui == srv and (btn == 'true') == (srv == 'like') and shown == n,
                    f'{t} traitement dans le désordre : écran {ui}/{btn} ({shown}), serveur {srv} ({n})')

            # 3. Trois touchers rapides, réponses lentes et mélangées
            page.evaluate('window.__lat.pre.set_reaction = []; window.__lat.post.set_reaction = [700, 30, 400]')
            heart.click(); page.wait_for_timeout(50); heart.click(); page.wait_for_timeout(50); heart.click()
            page.wait_for_timeout(2500)
            settle(page)
            ui, srv, btn, shown, n = react_state(page, ids['lea'], ids['leaSid'])
            R.check(ui == srv and (btn == 'true') == (srv == 'like') and shown == n,
                    f'{t} trois touchers : écran {ui}/{btn} ({shown}), serveur {srv} ({n})')

            # 4. Fil relu : rien ne bouge (l'écran était déjà comme le serveur)
            page.evaluate("socialLoadFeed('')")
            page.wait_for_timeout(500)
            settle(page)
            ui2, srv2, _, shown2, n2 = react_state(page, ids['lea'], ids['leaSid'])
            R.check((ui2, shown2) == (ui, shown) and ui2 == srv2 and shown2 == n2, f'{t} fil relu : écran {ui2} ({shown2}), serveur {srv2} ({n2})')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:3]}')


def o_accepter_deux_vite(bench):
    with bench.page('webkit', 'iPhone 13', 'dark') as page:
        open_app(page, 'dark')
        setup(page)
        open_social(page)
        page.wait_for_selector('[data-action="social-accept"]')
        # Lecture de l'état lente : celle qui suit la 1re acceptation part avant la 2e et revient après
        page.evaluate('window.__lat.post.social_state = [600]')
        btns = page.locator('[data-action="social-accept"]')
        second = btns.nth(1).get_attribute('data-uid')
        btns.nth(0).click()
        page.wait_for_timeout(150)
        page.locator(f'[data-action="social-accept"][data-uid="{second}"]').click()
        page.wait_for_timeout(2500)
        settle(page)
        srv = page.evaluate("__sb.so.follows.filter(f => f.followee === __sb.meId() && f.status === 'pending').length")
        ui = page.evaluate("[...document.querySelectorAll('[data-action=\"social-accept\"]')].length")
        shot(page, LOT, '3-deux-acceptees')
        R.check(srv == 0 and ui == 0 and page.evaluate('socialPending()') == 0,
                f'deux demandes acceptées vite : serveur {srv}, écran {ui}, pastille {page.evaluate("socialPending()")}')
        R.check(not page.errors, f'aucune erreur JS {page.errors[:3]}')


run_main(R, [], once=[o_reactions_desordre, o_accepter_deux_vite])
