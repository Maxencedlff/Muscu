"""Programmes : touchers rapides, doubles touchers, retour arrière et deux actions en même temps (chasse du 10/12/2026).

Bug trouvé (SB-463) : une question ouverte (Renommer, Supprimer le programme, Supprimer l'exercice) gardait l'objet lu
AVANT la question. Une synchro qui arrive pendant qu'elle est ouverte (changement fait sur l'iPad, retour au premier plan)
remplace ces objets par ceux du compte : la réponse s'appliquait à une copie morte.
- Renommer : le nouveau nom disparaissait (écrit sur l'ancien objet) ;
- Supprimer le programme : retiré de la liste mais pas marqué supprimé, il revenait au prochain démarrage ;
- Supprimer l'exercice : « supprimé » annoncé, rien de supprimé ; ou, si l'iPad avait ajouté un exercice au-dessus,
  l'index visait le mauvais.
Le correctif relit la donnée après la question (js/features/programme.js, js/features/programme-editor.js).

Autres gestes couverts : double toucher sur « Créer » (un seul programme), retour arrière au milieu de la création
(rien de créé, pas de brouillon resté), double toucher sur « Supprimer le programme » (une seule suppression, l'écran
d'arrivée reste juste), « Renommer » puis retour arrière (nom gardé).

Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_programmes_touchers.py (ou run_all.py programmes_touchers).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'programmes_touchers'
R = Results(LOT)

SYNC = """async () => { while (account.syncing) await new Promise(r => setTimeout(r, 30)); return await syncNow(); }"""
# Autre appareil : il change un réglage (et, au besoin, ajoute un exercice en tête de la séance) ; nouvelle estampille
REMOTE_EDIT = """([pid, cat]) => { const me = __sb.meId(), doc = __sb.docs[me];
  doc.unit = doc.unit === 'lbs' ? 'kg' : 'lbs';
  if (cat) doc.programmes[pid].exercises[cat].unshift({ id: 'ipad_ex1', name: 'Pompes', sets: 3, lastWeight: '', lastReps: '', pr: null, est1RM: null, target: null, rest: null });
  __sb.docAt[me] = '2026-11-25T10:00:00.000000+00:00'; }"""


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme):
    page.add_init_script('window.__fakeOpts = {};')
    page.add_init_script(FAKE_ACCOUNT)
    seed(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
    settle(page)


def make_prog(page, name='Force'):
    pid = page.evaluate("n => { const id = createProgramme(n, 'ppl'); activateProgramme(id); save(true); return id; }", name)
    settle(page)
    return pid


def sign_in(page):
    page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); }")
    settle(page)
    return page.evaluate(SYNC)


def open_prog_page(page):
    page.evaluate("() => { const n = navClone(nav); n.tab = 'program'; n.stacks.program = [TABS.program.root, 'programmes']; navCommit(n, 'fade', 'push'); }")
    page.wait_for_selector('[data-action="rename-programme"]')
    settle(page)


def server_prog(page, pid):
    return page.evaluate("id => __sb.docs[__sb.meId()]?.userProgrammes?.[id] || null", pid)


def t_renommer_pendant_synchro(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        pid = make_prog(page)
        R.check(sign_in(page), f'{t} renommer : première synchro')
        open_prog_page(page)
        page.click('[data-action="rename-programme"]')
        page.wait_for_selector('.ios-dialog__input')
        page.evaluate(REMOTE_EDIT, [pid, None])
        R.check(page.evaluate(SYNC), f'{t} renommer : synchro pendant la question')
        page.fill('.ios-dialog__input', 'Force 5x5')
        tap_dialog(page, 'OK')
        R.check(page.evaluate("id => data.userProgrammes[id].name", pid) == 'Force 5x5', f'{t} renommer : nouveau nom gardé après une synchro pendant la question')
        R.check(page.evaluate("document.querySelector('.navbar__title')?.textContent || ''").strip() == 'Force 5x5', f'{t} renommer : titre à jour')
        page.evaluate(SYNC)
        R.check((server_prog(page, pid) or {}).get('name') == 'Force 5x5', f'{t} renommer : nom envoyé au compte {server_prog(page, pid)}')
        R.check(page.evaluate("data.unit") == 'lbs', f'{t} renommer : changement de l\'iPad gardé')
        # Retour arrière au milieu : nom inchangé, rien d'ouvert
        page.click('[data-action="rename-programme"]')
        page.wait_for_selector('.ios-dialog__input')
        page.fill('.ios-dialog__input', 'Autre nom')
        page.evaluate("document.querySelector('.ios-dialog')._close()")
        settle(page)
        R.check(page.evaluate("id => data.userProgrammes[id].name", pid) == 'Force 5x5' and page.locator('.ios-dialog').count() == 0,
                f'{t} renommer : retour arrière, nom inchangé et question fermée')
        R.check(not page.errors, f'{t} renommer : erreurs JS {page.errors[:2]}')


def t_supprimer_pendant_synchro(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        pid = make_prog(page)
        R.check(sign_in(page), f'{t} supprimer : première synchro')
        open_prog_page(page)
        page.click('.cell--destructive[data-action="delete-programme"]')
        page.wait_for_selector('.ios-dialog__btn--destructive')
        page.evaluate(REMOTE_EDIT, [pid, None])
        R.check(page.evaluate(SYNC), f'{t} supprimer : synchro pendant la question')
        tap_dialog(page, 'Supprimer le programme')
        st = page.evaluate("id => ({ archived: data.userProgrammes[id]?.archived, inList: data.myProgrammes.includes(id), active: data.activeProgramme })", pid)
        R.check(st['archived'] is True and not st['inList'] and st['active'] != pid, f'{t} supprimer : supprimé pour de bon après une synchro pendant la question {st}')
        page.evaluate(SYNC)
        R.check((server_prog(page, pid) or {}).get('archived') is True, f'{t} supprimer : supprimé sur le compte {server_prog(page, pid)}')
        # Au prochain démarrage (cleanMyProgrammes remet dans la liste un programme créé non supprimé)
        page.reload()
        settle(page)
        st = page.evaluate("id => ({ archived: data.userProgrammes[id]?.archived, inList: data.myProgrammes.includes(id) })", pid)
        R.check(st['archived'] is True and not st['inList'], f'{t} supprimer : ne revient pas au redémarrage {st}')
        R.check(not page.errors, f'{t} supprimer : erreurs JS {page.errors[:2]}')


def t_supprimer_exercice_pendant_synchro(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        pid = make_prog(page)
        R.check(sign_in(page), f'{t} exercice : première synchro')
        first = page.evaluate("id => data.programmes[id].exercises.push[0].name", pid)
        n0 = page.evaluate("id => data.programmes[id].exercises.push.length", pid)
        page.evaluate("navigate(makeRoute('editor', 'push'))")
        page.wait_for_selector('[data-action="toggle-edit-mode"]')
        settle(page)
        page.click('[data-action="toggle-edit-mode"]')
        settle(page)
        page.click('[data-action="ed-reveal"][data-i="0"]')
        settle(page)
        page.click('.ed-del[data-action="del-ex"][data-i="0"]')
        page.wait_for_selector('.ios-dialog__btn--destructive')
        # L'iPad ajoute « Pompes » en tête de la même séance pendant la question
        page.evaluate(REMOTE_EDIT, [pid, 'push'])
        R.check(page.evaluate(SYNC), f'{t} exercice : synchro pendant la question')
        tap_dialog(page, 'Supprimer l\'exercice')
        names = page.evaluate("id => data.programmes[id].exercises.push.map(e => e.name)", pid)
        R.check(first not in names, f'{t} exercice : « {first} » supprimé ({names})')
        R.check('Pompes' in names and len(names) == n0, f'{t} exercice : l\'exercice ajouté sur l\'iPad reste ({names})')
        stored = json.loads(ls(page, 'ppl_v2'))['programmes'][pid]['exercises']['push']
        R.check([e['name'] for e in stored] == names, f'{t} exercice : enregistré tel quel')
        R.check(not page.errors, f'{t} exercice : erreurs JS {page.errors[:2]}')


def t_modifier_exercice_pendant_synchro(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        pid = make_prog(page)
        # Une séance faite avec le premier exercice : la question « Renommer aussi dans l'historique ? » est posée
        exid = page.evaluate("""id => { const ex = data.programmes[id].exercises.push[0];
            data.history.unshift({ id: 'h_dc', date: Date.now() - 86400000, programme: id, category: 'push', duration: 3600,
              exercises: [{ exId: ex.id, name: ex.name, sets: [{ weight: '50', reps: '8', done: true }] }] });
            save(true); return ex.id; }""", pid)
        R.check(sign_in(page), f'{t} fiche : première synchro')
        page.evaluate("navigate(makeRoute('ex-edit', 'push', 0))")
        page.wait_for_selector('#exName')
        settle(page)
        page.fill('#exName', 'DC lourd')
        page.click('[data-action="save-ex"]')
        page.wait_for_selector('.ios-dialog__btn--preferred')
        page.evaluate(REMOTE_EDIT, [pid, 'push'])
        R.check(page.evaluate(SYNC), f'{t} fiche : synchro pendant la question')
        tap_dialog(page, 'Renommer partout')
        st = page.evaluate("""([id, exid]) => ({ names: data.programmes[id].exercises.push.map(e => e.name),
            hist: data.history.find(h => h.id === 'h_dc')?.exercises[0].name,
            mine: data.programmes[id].exercises.push.find(e => e.id === exid)?.name })""", [pid, exid])
        R.check(st['mine'] == 'DC lourd', f'{t} fiche : nouveau nom enregistré sur le bon exercice après une synchro pendant la question {st}')
        R.check(st['hist'] == 'DC lourd', f'{t} fiche : renommé dans l\'historique {st}')
        R.check(st['names'][0] == 'Pompes' and st['names'].count('DC lourd') == 1, f'{t} fiche : exercice de l\'iPad intact, aucun doublon {st}')
        R.check(not page.errors, f'{t} fiche : erreurs JS {page.errors[:2]}')


def t_creer_double_et_retour(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        page.evaluate("switchTab('program', { reset: true })")
        settle(page)
        page.evaluate("navigate('prog-add')")
        page.wait_for_selector('[data-action="new-programme"]')
        settle(page)
        before = page.evaluate("Object.keys(data.userProgrammes).length")
        # Retour arrière sur « Partir de quoi ? » : rien de créé, brouillon du nom effacé
        page.click('[data-action="new-programme"]')
        page.wait_for_selector('.ios-dialog__input')
        page.fill('.ios-dialog__input', 'Jambes')
        tap_dialog(page, 'Suivant')
        page.wait_for_selector('.ios-dialog--sheet')
        page.evaluate("document.querySelector('.ios-dialog')._close()")
        settle(page)
        R.check(page.evaluate("Object.keys(data.userProgrammes).length") == before and ls(page, 'ppl_draft_new_prog') is None,
                f'{t} créer : retour arrière, rien de créé ni de brouillon')
        # Double toucher sur « Créer » puis sur le point de départ : un seul programme
        page.click('[data-action="new-programme"]')
        page.wait_for_selector('.ios-dialog__input')
        page.fill('.ios-dialog__input', 'Dos')
        btn = page.locator('.ios-dialog__btn', has_text='Suivant').first
        btn.click()
        try:
            btn.click(timeout=300)
        except Exception:
            pass
        page.wait_for_selector('.ios-dialog--sheet')
        start = page.locator('.ios-dialog__btn', has_text='Programme vide').first
        start.click()
        try:
            start.click(timeout=300)
        except Exception:
            pass
        settle(page)
        names = page.evaluate("Object.values(data.userProgrammes).filter(u => !u.archived).map(u => u.name)")
        R.check(names.count('Dos') == 1, f'{t} créer : un seul programme après des doubles touchers ({names})')
        R.check(not page.errors, f'{t} créer : erreurs JS {page.errors[:2]}')


def t_supprimer_double(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        pid = make_prog(page, 'A')
        other = page.evaluate("() => { const id = createProgramme('B', 'ppl'); save(true); return id; }")
        settle(page)
        open_prog_page(page)
        page.click('.cell--destructive[data-action="delete-programme"]')
        page.wait_for_selector('.ios-dialog__btn--destructive')
        b = page.locator('.ios-dialog__btn--destructive').first
        b.click()
        try:
            b.click(timeout=300)
        except Exception:
            pass
        settle(page)
        st = page.evaluate("([a, b]) => ({ a: data.userProgrammes[a].archived, b: data.userProgrammes[b].archived, active: data.activeProgramme, list: data.myProgrammes, view: currentView(), dlg: document.querySelectorAll('.ios-dialog').length })", [pid, other])
        R.check(st['a'] is True and st['b'] is False and st['active'] != pid and pid not in st['list'] and other in st['list'] and st['dlg'] == 0,
                f'{t} double suppression : seul A supprimé, B intact, rien d\'ouvert {st}')
        R.check(not page.errors, f'{t} double suppression : erreurs JS {page.errors[:2]}')


if __name__ == '__main__':
    run_main(R, [t_renommer_pendant_synchro, t_supprimer_pendant_synchro, t_supprimer_exercice_pendant_synchro, t_modifier_exercice_pendant_synchro,
                 t_creer_double_et_retour, t_supprimer_double])
