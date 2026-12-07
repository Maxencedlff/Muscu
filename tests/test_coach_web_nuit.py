"""Appli web du coach : erreurs de la chasse de la nuit du 05/12/2026 (pertes de données, coach, écrans), rejouées.

    python3 tests/test_coach_web_nuit.py
    PPL_ENGINES=chromium python3 tests/test_coach_web_nuit.py

Chacun de ces cas perdait ou mélangeait ce que le coach venait d'écrire, sans le dire :
  - réponse au bilan et message tapés quand la session a expiré (jeton refusé) : gardés, repris après reconnexion ;
  - programme en cours, « Rester connecté » décoché, session expirée : son brouillon reste dans l'onglet, même coach ;
  - message ou commentaire de séance tapé, onglet rechargé ou fermé : le navigateur demande d'abord ;
  - « Brouillon » sur une réponse au bilan envoyée entre-temps depuis un autre appareil : la réponse envoyée reste ;
  - autre élève ouvert pendant l'envoi d'un programme : rien de Léa n'arrive dans l'éditeur de Tom ;
  - autre conversation ouverte pendant l'envoi d'un message : le texte pour Tom reste chez Tom ;
  - séance vide ajoutée en trop : retirée, l'envoi passe ;
  - consigne en cours de frappe quand l'écran se redessine (WebKit) : gardée, et comptée comme un changement ;
  - « Envoyer à plusieurs » d'un « Programme de hugo » : les autres reçoivent leur propre nom ;
  - fenêtre « Inviter un élève » : reste ouverte à la relecture du tableau de bord ;
  - téléphone (412 px) et Split View d'iPad (507 px) : rien ne déborde, libellés lisibles (sombre et clair).
Faux Supabase des tests (aucun réseau, code factice). Un navigateur à la fois, sans fenêtre. Captures dans
$PPL_SCRATCH/shots/coach-web-nuit/.
"""
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright  # noqa: E402
import fixtures  # noqa: E402,F401  (textes lus ramenés aux espaces simples : typo_norm)
from coach_web_fixtures import static_server, launch, open_desk, COACH_EMAIL, FAKE_CODE  # noqa: E402
from test_coach_web import check, no_hscroll  # noqa: E402
from test_coach_web_v4 import wait_js  # noqa: E402

ENGINES = [e for e in os.environ.get('PPL_ENGINES', 'chromium,webkit').split(',') if e]
SHOTS = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'shots', 'coach-web-nuit')
# Jeton refusé par le serveur à partir de maintenant (PGRST301 « JWT expired ») : deskRpc rend 'signed_out'
EXPIRE = "(() => { const c = deskClient(), o = c.rpc.bind(c); c.rpc = async (fn, a) => ({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }); })()"
# RPC ralenties à la demande (window.__slow = { fn: ms }), posé avant le chargement
SLOW = r"""(() => { const cc = window.supabase.createClient; window.supabase.createClient = (u, k, o) => { const c = cc(u, k, o), rpc = c.rpc.bind(c);
  c.rpc = async (fn, args) => { const ms = (window.__slow || {})[fn]; if (ms) await new Promise(r => setTimeout(r, ms)); return rpc(fn, args); }; return c; }; })();"""
# Le faux serveur repart de zéro à chaque chargement, avec des bilans tirés au hasard : ceux du premier chargement
# gardent leur identifiant aux suivants (comme le vrai serveur), pour la reprise après reconnexion
SAME_IDS = r"""document.addEventListener('DOMContentLoaded', () => { const ck = window.__sb.ck; let old = null; try { old = JSON.parse(sessionStorage.getItem('__ckids') || 'null'); } catch { old = null; }
  if (!old) { sessionStorage.setItem('__ckids', JSON.stringify(ck.requests.map(r => r.id))); return; }
  ck.requests.forEach((r, i) => { const n = old[i], o = r.id; if (!n || n === o) return;
    for (const m of [ck.answers, ck.reviews]) if (m[o]) { m[n] = m[o]; delete m[o]; }
    if (window.__leaLast === o) window.__leaLast = n; r.id = n; }); });"""
UNLOAD = "(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()"


def login(page):
    page.wait_for_selector('#login-email', timeout=20000)
    page.fill('#login-email', COACH_EMAIL)
    page.click('form[data-form="email"] button')
    page.wait_for_selector('#login-code')
    page.fill('#login-code', FAKE_CODE)
    page.click('form[data-form="code"] button')


def go(page, hash_):
    page.evaluate(f"location.hash = {hash_!r}")


def shot(page, name):
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, f'{name}.png'))


def tick(page, ms):
    """Laisse passer ms de l'horloge de la page (installée par open_desk) : les RPC ralenties répondent."""
    page.clock.run_for(ms)
    page.wait_for_timeout(100)


def case_expired(browser, url, tag):
    # ── Réponse au bilan tapée, session expirée au moment d'« Envoyer » : gardée, revient après reconnexion ──
    ctx, page = open_desk(browser, url, width=1300, v4=True, checkins=True, pre=SAME_IDS)
    try:
        lea, req = page.evaluate('[window.__lea, window.__leaLast]')
        go(page, f'#/eleve/{lea}/bilans/{req}')
        page.wait_for_selector('#rv-reply')
        rep = 'Super semaine Léa. On garde 1800 kcal et on ajoute 2000 pas par jour.'
        page.fill('#rv-reply', rep)
        page.click('#score-8')
        page.evaluate(EXPIRE)
        page.click('#rv-send')
        login(page)
        page.wait_for_selector('#rv-reply', timeout=20000)
        wait_js(page, f"document.getElementById('rv-reply').value === {rep!r}")
        check(page.locator('#score-8[aria-checked=true]').count() == 1, f'{tag} : note de la réponse gardée')
        check('gardé' in page.inner_text('#toast'), f'{tag} : le coach est prévenu {page.inner_text("#toast")!r}')
        check(page.evaluate("sessionStorage.getItem('mdlf_coach_web_stash')") is None, f'{tag} : textes gardés repris une seule fois')
        check(page.evaluate(UNLOAD), f'{tag} : réponse reprise, pas encore envoyée : sortie confirmée')
        shot(page, f'{tag}-bilan-repris')
        page.click('#rv-send')
        wait_js(page, f"window.__sb.ck.reviews[{req!r}]?.reply === {rep!r} && !!window.__sb.ck.reviews[{req!r}].sent_at")
    finally:
        ctx.close()

    # ── Message tapé, session expirée au moment d'Envoyer : gardé dans le champ après reconnexion ──
    ctx, page = open_desk(browser, url, width=1300, v4=True)
    try:
        lea = page.evaluate('window.__lea')
        go(page, f'#/messages/{lea}')
        page.wait_for_selector('#chat-in')
        msg = 'Pour demain : 4 x 8 au squat à 82,5 kg, repos 3 min.'
        page.fill('#chat-in', msg)
        page.evaluate(EXPIRE)
        page.click('[data-ms="send"]')
        login(page)
        page.wait_for_selector('#chat-in', timeout=20000)
        wait_js(page, f"document.getElementById('chat-in').value === {msg!r}")
        check(page.evaluate("deskChatKey()") == lea, f'{tag} : conversation de Léa rouverte')
        # Un autre compte sur le même onglet ne reprend jamais les textes du premier
        page.evaluate("sessionStorage.setItem('mdlf_coach_web_stash', JSON.stringify({ v: 1, coach: '00000000-0000-0000-0000-00000000ffff', at: Date.now(), route: '', items: [{ k: 'chat', sid: window.__lea, text: 'pas à moi' }] }))")
        page.evaluate("ms.drafts = {}; deskStashRestore()")
        check(page.evaluate("ms.drafts[window.__lea]") is None, f'{tag} : textes d\'un autre coach repris')
        check(page.evaluate("sessionStorage.getItem('mdlf_coach_web_stash')") is None, f'{tag} : textes d\'un autre coach gardés')
    finally:
        ctx.close()


def case_prog_expired(browser, url, tag):
    # ── « Rester connecté » décoché, programme en cours d'écriture, session expirée à l'envoi : le brouillon reste dans
    #    l'onglet et revient au même coach après reconnexion (jamais à un autre compte) ──
    keep_off = "try { localStorage.setItem('mdlf_coach_web_keep', '0'); } catch {}"
    ctx, page = open_desk(browser, url, width=1440, v4=True, pre=keep_off)
    try:
        hugo = page.evaluate("window.__sb.co.links.find(l => window.__sb.profiles[l.student]?.username === 'hugo').student")
        go(page, f'#/eleve/{hugo}/programme')
        page.wait_for_selector('[data-pg="new"]')
        page.click('[data-pg="new"]')
        page.wait_for_selector('#pg-name')
        for ex in ['Squat', 'Développé couché']:
            page.fill('#pg-add', ex)
            page.keyboard.press('Enter')
            page.wait_for_selector(f'.pg-row:has-text("{ex}")')
        check(page.evaluate("deskKeep()") is False, f'{tag} : « Rester connecté » décoché')
        page.evaluate(EXPIRE)
        page.click('[data-pg="send"]')
        login(page)
        page.wait_for_selector('#main', timeout=20000)
        keys = page.evaluate("Object.keys(sessionStorage).filter(k => k.startsWith('mdlf_coach_web_draft:') && k.includes(':prog:'))")
        check(len(keys) == 1, f'{tag} : brouillon du programme gardé dans l\'onglet {keys}')
        go(page, f'#/eleve/{hugo}/programme')
        page.wait_for_selector('.draft-bar [data-draft=resume]', timeout=20000)
        shot(page, f'{tag}-programme-expire')
        page.click('.draft-bar [data-draft=resume]')
        wait_js(page, "!!pg.draft && pg.draft.sessions[0].exercises.map(e => e.name).join() === 'Squat,Développé couché'")
        check(True, f'{tag} : programme repris après la session expirée')
        # Un autre coach dans le même onglet : le brouillon du premier n'est jamais montré, il est effacé
        other = "00000000-0000-0000-0000-00000000ffff"
        page.evaluate(f"(() => {{ const k = Object.keys(sessionStorage).find(k => k.includes(':prog:')); const v = sessionStorage.getItem(k); "
                      f"sessionStorage.setItem(k.replace(desk.user.id, '{other}'), v.split(desk.user.id).join('{other}')); drafts.metas = null; }})()")
        n = page.evaluate(f"[...deskDraftMetas().values()].filter(e => e.coach === '{other}').length + Object.keys(sessionStorage).filter(k => k.includes('{other}')).length")
        check(n == 0, f'{tag} : brouillon d\'un autre coach jamais rendu, effacé de l\'onglet ({n})')
    finally:
        ctx.close()


def case_unload(browser, url, tag):
    # ── Message tapé ou commentaire de séance pas enregistré : fermer l'onglet est confirmé ──
    ctx, page = open_desk(browser, url, width=1300, v4=True)
    try:
        lea = page.evaluate('window.__lea')
        go(page, f'#/messages/{lea}')
        page.wait_for_selector('#chat-in')
        check(not page.evaluate(UNLOAD), f'{tag} : sortie confirmée sans rien de tapé')
        page.fill('#chat-in', 'Pense à ta pesée demain matin.')
        check(page.evaluate(UNLOAD), f'{tag} : message tapé, sortie pas confirmée')
        page.fill('#chat-in', '')
        page.dispatch_event('#chat-in', 'input')
        page.wait_for_selector('[data-ms="note-open"]')
        page.locator('[data-ms="note-open"]').first.click()
        page.wait_for_selector('#note-in')
        check(not page.evaluate(UNLOAD), f'{tag} : commentaire ouvert sans changement, sortie confirmée')
        page.fill('#note-in', 'Très bonne séance, remonte la barre plus lentement.')
        check(page.evaluate(UNLOAD), f'{tag} : commentaire tapé, sortie pas confirmée')
    finally:
        ctx.close()


def case_review_sent(browser, url, tag):
    # ── « Brouillon » sur une réponse envoyée entre-temps depuis un autre appareil : l'élève garde ce qu'il a lu ──
    ctx, page = open_desk(browser, url, width=1300, v4=True, checkins=True)
    try:
        lea, req = page.evaluate('[window.__lea, window.__leaLast]')
        go(page, f'#/eleve/{lea}/bilans/{req}')
        page.wait_for_selector('#rv-reply')
        sent = 'Bravo Léa, on garde tout pareil.'
        page.evaluate("([id, t]) => window.__sb.ckReview(id, { reply: t, score: 8, sent: true })", [req, sent])
        page.fill('#rv-reply', 'idée : baisser à 1700 ?')
        page.click('#rv-draft')
        page.wait_for_selector('dialog[open] [data-cf]')
        txt = page.inner_text('dialog[open]')
        check('déjà envoyé' in txt and 'idée : baisser à 1700 ?' in txt, f'{tag} : le coach est prévenu {txt!r}')
        shot(page, f'{tag}-bilan-deja-envoye')
        page.click('dialog[open] [data-cf]')
        v = page.evaluate("id => window.__sb.ck.reviews[id]", req)
        check(v['reply'] == sent and v['sent_at'], f'{tag} : réponse envoyée remplacée {v}')
        page.wait_for_selector('.rv-sent')
        check(sent in page.inner_text('.rv-sent'), f'{tag} : réponse affichée {page.inner_text(".rv-sent")!r}')
        check(not page.evaluate(UNLOAD), f'{tag} : plus rien à confirmer')
    finally:
        ctx.close()


def case_prog_switch(browser, url, tag):
    # ── Envoi du programme de Léa, Tom ouvert pendant l'envoi : l'éditeur de Tom ne reçoit rien de Léa ──
    ctx, page = open_desk(browser, url, width=1440, v4=True, checkins=True, pre=SLOW)
    try:
        tom = page.evaluate('window.__students[1]')
        lea = page.evaluate('window.__lea')
        page.evaluate("""(() => { const p = __sb.co.progs.find(x => x.student === window.__students[1] && x.id === 'seche4');
          p.data = { name: 'Sèche 4 jours', sessions: [{ key: 'haut-a', label: 'Haut A', color: '#FF9F0A', exercises: [{ name: 'Développé couché', sets: 4, repMin: 6, repMax: 8, load: 90 }] }] }; })()""")
        go(page, f'#/eleve/{lea}/programme')
        page.wait_for_selector('.pg-row[data-k]')
        k = page.locator('.pg-row[data-k]').first.get_attribute('data-k')
        page.fill(f'#pg-ld0-{k}', '47,5')
        page.keyboard.press('Tab')
        page.wait_for_timeout(200)
        page.evaluate("window.__slow = { coach_send_programme: 4000 }")
        page.click('[data-pg="send"]')
        page.wait_for_timeout(100)
        go(page, f'#/eleve/{tom}/programme')
        page.wait_for_selector('dialog[open] [data-cf=yes]')
        page.click('dialog[open] [data-cf=yes]')
        # Programme de Tom chargé dans l'éditeur (sa ligne, « vu par tom »), avant le retour de l'envoi de Léa
        wait_js(page, f"pg.id === {tom!r} && !pg.loading && !!pg.draft && document.querySelector('.pg-info')?.textContent.includes('tom')")
        before = page.inner_text('.pg-info')
        tick(page, 4500)
        wait_js(page, "!pg.busy")
        check(page.evaluate('pg.id') == tom, f'{tag} : éditeur de Tom')
        check(page.inner_text('.pg-info') == before, f'{tag} : ligne de Tom changée par l\'envoi de Léa {before!r} → {page.inner_text(".pg-info")!r}')
        loads = page.evaluate("pg.list.find(p => p.id === 'seche4').data.sessions[0].exercises[0].load")
        check(loads == 90, f'{tag} : charges de Léa dans la liste de Tom {loads}')
        check(not page.evaluate('deskPgDirty()'), f'{tag} : éditeur de Tom modifié')
        page.evaluate("window.__slow = {}")
        sent = page.evaluate(f"__sb.co.progs.find(x => x.student === {lea!r} && x.id === 'seche4').data.sessions[0].exercises[0]")
        check('47.5' in str(sent), f'{tag} : programme de Léa bien parti {sent}')
    finally:
        ctx.close()


def case_chat_switch(browser, url, tag):
    # ── Message à Léa en cours d'envoi, conversation de Tom ouverte et texte tapé : rien ne part chez Léa ──
    ctx, page = open_desk(browser, url, width=1440, v4=True, pre=SLOW)
    try:
        lea, tom = page.evaluate('[window.__lea, window.__students[1]]')
        go(page, f'#/messages/{lea}')
        page.wait_for_selector(f'#chat-in[data-key="{lea}"]')
        page.evaluate("window.__slow = { chat_send: 3000 }")
        page.fill('#chat-in', 'Oui pour les pâtes, 80 g crues.')
        page.keyboard.press('Enter')
        go(page, f'#/messages/{tom}')
        page.wait_for_selector(f'#chat-in[data-key="{tom}"]')
        page.click('#chat-in')
        page.keyboard.type('Tom, ton genou va mieux ?')
        tick(page, 3500)
        wait_js(page, f"window.__sb.co.msgs.some(m => m.student === {lea!r} && m.body === 'Oui pour les pâtes, 80 g crues.')")
        check(page.input_value('#chat-in') == 'Tom, ton genou va mieux ?', f'{tag} : champ de Tom {page.input_value("#chat-in")!r}')
        page.evaluate("window.__slow = {}")
        go(page, f'#/messages/{lea}')
        page.wait_for_selector(f'#chat-in[data-key="{lea}"]')
        check(page.input_value('#chat-in') == '', f'{tag} : texte de Tom chez Léa {page.input_value("#chat-in")!r}')
        check(page.evaluate(f"ms.drafts[{tom!r}]") == 'Tom, ton genou va mieux ?', f'{tag} : brouillon de Tom perdu')
    finally:
        ctx.close()


def case_prog_blank(browser, url, tag):
    # ── Séance vide ajoutée en trop : retirée, l'envoi passe ; « Envoyer à plusieurs » : chacun son nom ──
    ctx, page = open_desk(browser, url, width=1440, v4=True)
    try:
        hugo = page.evaluate("window.__sb.co.links.find(l => window.__sb.profiles[l.student]?.username === 'hugo').student")
        go(page, f'#/eleve/{hugo}/programme')
        page.wait_for_selector('[data-pg="new"]')
        page.click('[data-pg="new"]')
        page.wait_for_selector('#pg-name')
        for ex in ['Squat', 'Développé couché']:
            page.fill('#pg-add', ex)
            page.keyboard.press('Enter')
            page.wait_for_selector(f'.pg-row:has-text("{ex}")')
        page.click('[data-pg="add-session"]')
        page.wait_for_selector('[data-pg="remove-session"]')
        page.click('[data-pg="send"]')
        page.wait_for_selector('#toast:not([hidden])')
        check('ou retire-la' in page.inner_text('#toast'), f'{tag} : toast {page.inner_text("#toast")!r}')
        shot(page, f'{tag}-seance-vide')
        page.click('[data-pg="remove-session"]')
        wait_js(page, "pg.draft.sessions.length === 1")
        check(page.locator('[data-pg="remove-session"]').count() == 0, f'{tag} : « Retirer » sur une séance remplie')
        page.click('[data-pg="send-many"]')
        page.wait_for_selector('dialog[open] .ch-o')
        page.locator('dialog[open] .ch-o', has_text='nathan').click()
        page.locator('dialog[open] .ch-o', has_text='camille').click()
        page.click('dialog[open] [data-cf="yes"]')
        wait_js(page, "window.__sb.co.progs.filter(p => p.id.startsWith('w_')).length === 3")
        got = sorted(page.evaluate("window.__sb.co.progs.filter(p => p.id.startsWith('w_')).map(p => [window.__sb.profiles[p.student].username, p.data.name, p.data.sessions.length])"))
        check(got == [['camille', 'Programme de camille', 1], ['hugo', 'Programme de hugo', 1], ['nathan', 'Programme de nathan', 1]], f'{tag} : reçu {got}')
        # Toast : le nom réellement envoyé (adapté à chacun ici), jamais « Programme de hugo » relu dans l'éditeur
        page.wait_for_selector('#toast:not([hidden])')
        toast = page.inner_text('#toast')
        check(toast == 'Programme envoyé à 3 élèves, au nom de chacun', f'{tag} : toast de l\'envoi à plusieurs {toast!r}')
    finally:
        ctx.close()


def case_invite(browser, url, tag):
    # ── Fenêtre « Inviter un élève » : la relecture du tableau de bord (nouveau message) ne la ferme pas ──
    ctx, page = open_desk(browser, url, width=1440, v4=True)
    try:
        page.click('.head [data-action="invite"]')
        page.wait_for_selector('#invite-dialog[open]')
        page.evaluate("__sb.msg(window.__students[3], false, 'Coach, je peux décaler ma séance ?')")
        page.evaluate("deskRefresh({ force: true, quiet: true })")
        wait_js(page, "(view.dash.rows.reduce((a, r) => a + (r.unread || 0), 0)) === 4")
        page.wait_for_timeout(200)
        check(page.locator('#invite-dialog[open]').count() == 1, f'{tag} : fenêtre fermée par la relecture')
        check(page.evaluate("document.activeElement?.closest?.('#invite-dialog') !== null"), f'{tag} : focus sorti de la fenêtre')
        page.click('#invite-dialog form[method=dialog] button')
        page.wait_for_timeout(100)
        check(page.locator('#invite-dialog[open]').count() == 0, f'{tag} : « Fermer » ferme toujours')
    finally:
        ctx.close()


def case_typing(browser, url, tag):
    # ── Consigne en cours de frappe, écran redessiné en arrière-plan (relecture des visios) : texte gardé ──
    ctx, page = open_desk(browser, url, width=1440, v4=True)
    try:
        lea = page.evaluate('window.__lea')
        go(page, f'#/eleve/{lea}/programme')
        page.wait_for_selector('.pg-row[data-k]')
        k = page.locator('.pg-row[data-k]').nth(1).get_attribute('data-k')
        page.click(f'#pg-open-{k}')
        page.click(f'#pg-cons-{k}')
        page.keyboard.press('ControlOrMeta+A')
        text = 'Pause de 2 secondes en bas, coudes serrés'
        page.keyboard.type(text)
        page.evaluate('deskRender()')
        page.wait_for_timeout(200)
        check(page.input_value(f'#pg-cons-{k}') == text, f'{tag} : consigne après le rendu {page.input_value(f"#pg-cons-{k}")!r}')
        check(page.evaluate('document.activeElement.id') == f'pg-cons-{k}', f'{tag} : focus perdu')
        page.keyboard.press('Tab')
        page.wait_for_timeout(200)
        check(page.evaluate('deskPgDirty()'), f'{tag} : consigne pas comptée comme un changement')
        check(page.evaluate(f"deskPgEx('{k}').e.consigne") == text, f'{tag} : consigne du brouillon {page.evaluate(f"deskPgEx({k!r}).e.consigne")!r}')
    finally:
        ctx.close()


def case_layouts(browser, url, tag, engine, pw):
    # ── Téléphone (Pixel 7, 412 px) et Split View d'iPad (507 px, Nutrition) : rien ne déborde, sombre et clair ──
    for theme in ('dark', 'light'):
        if engine == 'chromium':
            ctx, page = open_desk(browser, url, width=412, height=915, theme=theme, touch=True,
                                  ctx_opts={'is_mobile': True, 'user_agent': pw.devices['Pixel 7']['user_agent']})
            try:
                no_hscroll(page, f'{tag} téléphone {theme}')
                r = page.evaluate("""(() => ({ W: innerWidth,
                  tabs: [...document.querySelectorAll('.tabbar .nav-i')].map(e => e.getBoundingClientRect().right),
                  stats: [...document.querySelectorAll('.stats .stat')].map(e => { const l = e.querySelector('.l'); return l.scrollWidth - l.clientWidth; }),
                  names: [...document.querySelectorAll('.lst a.row .who-t b')].map(b => b.getBoundingClientRect().width),
                  todo: [...document.querySelectorAll('.lst a.row .todo > span')].filter(s => s.scrollWidth > s.clientWidth + 1).length }))()""")
                check(max(r['tabs']) <= r['W'], f'{tag} {theme} : onglet hors de l\'écran {r["tabs"]}')
                check(max(r['stats']) <= 1, f'{tag} {theme} : libellé du résumé coupé {r["stats"]}')
                check(r['names'] and min(r['names']) > 20, f'{tag} {theme} : pseudos masqués {r["names"]}')
                check(r['todo'] == 0, f'{tag} {theme} : « À faire » coupé ({r["todo"]})')
                shot(page, f'{tag}-telephone-{theme}')
            finally:
                ctx.close()
        ctx, page = open_desk(browser, url, width=507, height=1024, theme=theme, touch=True, diete=True)
        try:
            lea = page.evaluate('window.__lea')
            go(page, f'#/eleve/{lea}/nutrition')
            page.wait_for_selector('.side-panel .gblock')
            page.wait_for_timeout(300)
            sw = page.evaluate('document.documentElement.scrollWidth')
            check(sw <= 507, f'{tag} {theme} : Nutrition à 507 px fait {sw} px')
            shot(page, f'{tag}-nutrition-507-{theme}')
        finally:
            ctx.close()


def main():
    fails = 0
    with static_server() as url, sync_playwright() as pw:
        for engine in ENGINES:
            browser = launch(pw, engine)
            cases = [('expiration', case_expired), ('programme et session expirée', case_prog_expired), ('fermeture', case_unload), ('bilan envoyé', case_review_sent),
                     ('programme et autre élève', case_prog_switch), ('message et autre conversation', case_chat_switch),
                     ('séance vide et envoi à plusieurs', case_prog_blank), ('invitation', case_invite), ('frappe et rendu', case_typing)]
            if engine == 'webkit':   # moteur propre : la frappe (Safari), la mise en page ; le reste est commun
                cases = [c for c in cases if c[0] in ('frappe et rendu', 'fermeture')]
            try:
                for name, fn in cases + [('mises en page', lambda b, u, t: case_layouts(b, u, t, engine, pw))]:
                    tag = f'{engine}'
                    try:
                        fn(browser, url, tag)
                        print(f'  ok    {name} ({engine})')
                    except Exception:
                        fails += 1
                        print(f'  ÉCHEC {name} ({engine})')
                        traceback.print_exc()
            finally:
                browser.close()
    print(f'Chasse de la nuit : {"tout est bon" if not fails else f"{fails} échec(s)"} (captures : {SHOTS})')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
