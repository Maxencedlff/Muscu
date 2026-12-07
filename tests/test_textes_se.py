"""Textes coupés ou cachés sur iPhone SE en texte agrandi (restes du 07/12/2026), en clair et en sombre :

1. Onglet Coach : les pastilles de « Messages » (12 non lus) et de « Mes amis » ne couvrent plus le libellé du segment
   (« 12 » posé sur le « es » de « Messages »).
2. Mon profil › Dernière séance : « Aucune réaction pour l'instant » en entier, sur deux lignes, jamais « … po… ».
3. Programme envoyé rouvert depuis la fiche de l'élève (une séance : droit dans l'éditeur) : « Renvoyer à <élève> »
   au-dessus de la barre d'onglets, jamais dessous (10 pt dessous à l'ouverture en texte normal, tout entier en texte
   agrandi), avant et après avoir défilé jusqu'en bas.

Texte agrandi : html à 23 px (type-xl, au-delà de 1,3 × 17) et 28 px (type-xxl). App et Supabase simulés
(tests/fake_account.py) : aucune requête ne sort. Captures : $PPL_SCRATCH/shots/lottextes_se/.
Lancer : PPL_ONCE=1 python3 tests/test_textes_se.py (ou sans variable).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'textes_se'
R = Results(LOT)
NOW = local_ms(2026, 12, 6, 18, 0, tz=PARIS)
SIZES = ('normal', '23px', '28px')
SENT = {'id': 'w_abc123def4', 'data': {'name': 'Programme de maximilien', 'sessions': [{'key': 'sA', 'label': 'Séance A', 'color': '#8E8E93', 'exercises': [
    {'name': 'Squat barre', 'sets': 3, 'repMin': 8, 'repMax': 12, 'load': 80},
    {'name': 'Développé couché', 'sets': 3, 'repMin': 8, 'repMax': 12},
    {'name': 'Tractions', 'sets': 3, 'repMin': 8, 'repMax': 12}]}]}}

# Pastille et libellé de chaque segment : rectangles du texte (premier nœud) et de la pastille
SEGS = """() => [...document.querySelectorAll('.social-seg .segmented__btn')].map(b => {
  const r = document.createRange(); r.selectNodeContents(b.firstChild);
  const t = r.getBoundingClientRect(), c = b.querySelector('.seg-count')?.getBoundingClientRect();
  const over = !!c && c.left < t.right && c.right > t.left && c.top < t.bottom && c.bottom > t.top;
  return { label: b.firstChild.textContent.trim(), over, cut: b.scrollWidth > b.clientWidth + 1 || t.right > b.getBoundingClientRect().right + 1 };
})"""
# Textes coupés (même règle que verif_ui --ux) : points de suspension, ou ligne qui ne passe pas à la ligne et déborde
CUT = """sel => [...document.querySelectorAll(sel)].filter(el => {
  const s = getComputedStyle(el), r = el.getBoundingClientRect();
  return r.width > 1 && (s.textOverflow === 'ellipsis' || (s.overflowX !== 'visible' && s.whiteSpace === 'nowrap')) && el.scrollWidth > el.clientWidth + 1;
}).map(el => el.textContent.trim().slice(0, 40))"""


def open_coach(page, theme, size):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)
    page.evaluate("""async () => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: 'elkoue' });
        await socialEnable(true); }""")
    settle(page)
    page.evaluate('syncNow()')   # mes séances sur le serveur : « Dernière séance » de Mon profil
    settle(page)
    ids = page.evaluate("""p => { const me = __sb.meId(); __sb.makeCoach(me);
        const ids = ['maximilien', 'nathan', 'camille'].map(u => { const id = __sb.addPerson({ username: u, avatar: '🐻', social: true });
          __sb.link(me, id, Date.now() - 20 * 86400000); return id; });
        for (let i = 0; i < 12; i++) __sb.msg(ids[0], false, 'Salut coach ' + i);   // 12 non lus : pastille à deux chiffres
        __sb.follow(ids[1], me, 'pending'); __sb.follow(ids[2], me, 'pending');      // 2 demandes : pastille de « Mes amis »
        __sb.co.progs.push({ coach: me, student: ids[0], id: p.id, data: p.data, sent_at: new Date(Date.now() - 2 * 86400000).toISOString(), seen: true });
        return ids; }""", SENT)
    if size != 'normal':
        page.add_style_tag(content='html { font-size: %s !important; }' % size)
    page.evaluate('checkTypeSize(); coachRefresh(); socialRefresh()')
    settle(page)
    return ids


def o_iphone_se(bench):
    for theme in THEMES:
        for size in SIZES:
            t = f'iPhone_SE-{theme}-{size}'
            with bench.frozen_page(NOW, 'webkit', 'iPhone SE', theme) as page:
                ids = open_coach(page, theme, size)
                R.check(page.evaluate("document.documentElement.classList.contains('type-xl')") == (size != 'normal'), f'{t} classe type-xl')
                # 1. Onglet Coach : pastilles des segments
                page.evaluate("routeTo('friends')")
                settle(page)
                segs = page.evaluate(SEGS)
                R.check([s['label'] for s in segs] == ['Élèves', 'Messages', 'Mes amis'], f'{t} segments {segs}')
                R.check(not any(s['over'] or s['cut'] for s in segs), f'{t} pastilles : aucun libellé couvert ni coupé {segs}')
                R.check(page.locator('.social-seg .seg-count').all_inner_texts() == ['12', '2'], f'{t} pastilles 12 et 2')
                shot(page, LOT, f'1-coach-{t}')
                # 2. Mon profil : « Aucune réaction pour l'instant » en entier
                page.evaluate("navigate('social-me')")
                page.wait_for_selector('.last .last__who-text')
                page.evaluate("document.querySelector('.last').scrollIntoView({ block: 'center' })")
                settle(page)
                who = page.inner_text('.last .last__who-text').strip()
                R.check(who == "Aucune réaction pour l'instant", f'{t} Mon profil : {who!r}')
                cut = page.evaluate(CUT, '.last *')
                R.check(not cut, f'{t} Mon profil : aucun texte coupé {cut}')
                shot(page, LOT, f'2-moi-{t}')
                # 3. Programme envoyé rouvert : « Renvoyer à maximilien » au-dessus de la barre d'onglets
                page.evaluate(f"routeTo('friends'); navigate(makeRoute('coach-student', '{ids[0]}'))")
                page.locator(f'.coach-sent[data-prog="{SENT["id"]}"]').click()
                page.wait_for_selector('.view.editor .prog-send-btn')
                settle(page)
                btn = page.locator('.view.editor .prog-send-btn')
                R.check(' '.join(btn.inner_text().split()) == 'Renvoyer à maximilien', f'{t} bouton {btn.inner_text()!r}')
                bar = page.locator('.tabbar').bounding_box()
                # À l'ouverture et pendant le défilement (jusqu'à sa place, sous « Créer un superset ») : au-dessus de la
                # barre, jamais dessous ; plus bas, il défile avec la page (réglages de la séance en dessous)
                for when in ('ouverture', 'défilé'):
                    if when == 'défilé':
                        page.evaluate("scrollBy(0, Math.max(0, document.querySelector('.view.editor [data-action=\"ed-superset\"]').getBoundingClientRect().bottom - 300))")
                        settle(page)
                    b = btn.bounding_box()
                    R.check(b['y'] >= 44 and b['y'] + b['height'] <= bar['y'] - 4, f'{t} {when} : bouton au-dessus de la barre d\'onglets {b} (barre à {bar["y"]})')
                    R.check(page.evaluate("(() => { const r = document.querySelector('.view.editor .prog-send-btn').getBoundingClientRect(); "
                                          "const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e?.closest('.prog-send-btn'); })()"),
                            f'{t} {when} : bouton touchable en son milieu')
                    shot(page, LOT, f'3-renvoyer-{when}-{t}')
                R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


run_main(R, [], once=[o_iphone_se])
