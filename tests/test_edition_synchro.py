"""Historique sous réseau coupé, lent ou perdu, avec un compte connecté (faux serveur, tests/fake_account.py) : tour de test
« historique, réseau coupé » du 07/12/2026 transformé en tests, avec les deux bugs qu'il a trouvés et la grille de pièges.

1. Correction d'une séance passée pendant que la synchro la supprime (supprimée sur un autre appareil) : jamais perdue.
   Bandeau dans le formulaire dès que la synchro la retire ; OK demande « La remettre avec tes modifications ? »
   (Remettre / Abandonner) ; ni le toast ni le délai de récupération ne mentent (js/features/add-session.js).
2. Synchro en échec alors que le réseau est revenu (serveur muet) : nouveaux essais tout seuls, de plus en plus espacés,
   arrêtés en arrière-plan, jamais deux à la fois ; l'écran dit « Réseau revenu, nouvel essai dans X s » et non
   « Pas d'Internet » (js/data/account.js, scheduleSyncRetry ; js/features/account-ui.js, syncStatusText).
Pièges : appli rechargée pendant l'édition, double toucher sur OK, iPhone SE avec texte agrandi.
Prouvé partout : aucune perte, aucun doublon (local et serveur), aucun mélange de comptes.

Pannes réseau (NET) : autour du faux serveur, 'ok', 'offline' (rien n'arrive), 'lost' (écrit côté serveur, réponse perdue)
et un délai avant chaque requête ; __net.inflight / maxInflight comptent les requêtes simultanées.

Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_edition_synchro.py (ou run_all.py edition_synchro).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'edition_synchro'
R = Results(LOT)

NET = r"""(() => {
  const N = window.__net = { mode: 'ok', delay: 0, reqs: 0, inflight: 0, maxInflight: 0, commit: true };
  const fetchErr = () => ({ data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } });
  const gate = async (exec, op) => {
    N.reqs++; N.inflight++; N.maxInflight = Math.max(N.maxInflight, N.inflight);
    try {
      if (N.delay) await new Promise(r => setTimeout(r, N.delay));
      if (N.mode === 'offline') return fetchErr();
      const res = await exec();
      if (N.mode === 'lost' && op !== 'select') return fetchErr();
      return res;
    } finally { N.inflight--; }
  };
  const cc = window.supabase.createClient;
  window.supabase.createClient = (...a) => {
    const c = cc(...a);
    const from = c.from;
    c.from = t => {
      const inner = from(t); let op = 'select', patch = null;
      // Serveur réaliste : une séance envoyée est relue telle quelle ensuite (le faux serveur ne relit que remoteRows)
      const run = async () => { const r = await Promise.resolve(inner);
        if (t === 'sessions' && op === 'upsert' && !r.error && N.commit) { const m = new Map((__sb.remoteRows || []).map(x => [x.id, x]));
          for (const p of patch) m.set(p.id, { id: p.id, data: p.data, deleted_at: p.deleted_at, updated_at: new Date().toISOString() });
          __sb.remoteRows = [...m.values()]; }
        return r; };
      const w = new Proxy({}, { get(_, m) {
        if (m === 'then') return (res, rej) => gate(run, op).then(res, rej);
        return (...args) => { if (['insert', 'update', 'upsert', 'delete'].includes(m)) { op = m; patch = args[0]; } inner[m](...args); return w; };
      } });
      return w;
    };
    return c;
  };
})();"""

# Délais des nouveaux essais (5 s, 15 s, 1 min, 5 min) notés puis raccourcis 100 fois : la suite d'essais se vérifie en
# quelques secondes. Seulement quand __fastRetry est posé (les autres minuteries de l'app ne changent pas)
FAST_RETRY = r"""(() => {
  const st = window.setTimeout, RETRY = new Set([5000, 15000, 60000, 300000]);
  window.__delays = [];
  window.setTimeout = (fn, d, ...a) => {
    if (window.__fastRetry && RETRY.has(d)) { window.__delays.push(d); d = d / 100; }
    return st(fn, d, ...a);
  };
})();"""

SYNC = """async () => { while (account.syncing) await new Promise(r => setTimeout(r, 30)); return await syncNow(); }"""
SERVER_ROWS = """() => { const m = new Map(); for (const r of [...(__sb.remoteRows || []), ...(__sb.upserted || [])]) m.set(r.id, r); return [...m.values()]; }"""
SERVER_COMMIT = """() => { const m = new Map(); for (const r of [...(__sb.remoteRows || []), ...(__sb.upserted || [])])
  m.set(r.id, { id: r.id, data: r.data, deleted_at: r.deleted_at, updated_at: r.updated_at || new Date().toISOString() });
  __sb.remoteRows = [...m.values()]; __sb.upserted = []; }"""
# Autre appareil : la séance est supprimée sur le compte
REMOTE_DELETE = """id => { const r = __sb.remoteRows.find(x => x.id === id); r.deleted_at = new Date().toISOString(); r.data = {};
    r.updated_at = new Date(Date.now() + 1000).toISOString(); }"""
REPS = "id => data.history.find(h => h.id === id)?.exercises[0].sets[0].reps ?? null"
TRASH_REPS = "id => (data.trash || []).find(x => x.entry.id === id)?.entry.exercises[0].sets[0].reps ?? null"
# Délai de récupération de la séance type de la séance (programme, catégorie) et date la plus récente de l'historique
TIMER = """([prog, cat]) => ({ timer: data.programmes[prog]?.timers?.[cat] || 0,
    newest: Math.max(0, ...data.history.filter(h => entryProg(h) === prog && h.category === cat).map(h => h.date)) })"""


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, ppl_v2=None, fast_retry=False):
    page.add_init_script('window.__fakeOpts = {};')
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(NET)
    if fast_retry:
        page.add_init_script(FAST_RETRY)
    seed(page, theme, ppl_v2 if ppl_v2 is not None else ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
    settle(page)


def sign_in(page):
    page.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); }")
    settle(page)
    ok = page.evaluate(SYNC)
    page.evaluate(SERVER_COMMIT)
    return ok


def net(page, mode='ok', delay=0):
    """Réseau du navigateur ET du faux serveur."""
    page.evaluate('([m, d]) => { __net.mode = m; __net.delay = d; }', [mode, delay])
    page.context.set_offline(mode == 'offline')


def dup_ids(page):
    return page.evaluate("() => { const ids = data.history.map(h => h.id); return ids.filter((x, i) => ids.indexOf(x) !== i); }")


def toast(page):
    return page.evaluate("document.querySelector('.toast')?.innerText || ''")


def sync_status(page):
    if page.evaluate("currentView()") != 'account':
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        settle(page)
    return page.evaluate("document.getElementById('syncStatus')?.innerText || ''")


def open_history(page, idx=0):
    page.evaluate("navigate('history')")
    page.wait_for_selector('.hrow')
    settle(page)
    hid = page.locator('.hrow').nth(idx).get_attribute('data-id')
    page.locator('.hrow .hcell').nth(idx).click()
    page.wait_for_selector('.history-detail')
    settle(page)
    return hid


def edit_first_reps(page, value):
    page.click('[data-action="edit-session"]')
    page.wait_for_selector('.add-session')
    settle(page)
    inp = page.locator('[data-action="add-reps"]').first
    inp.fill(str(value))
    inp.dispatch_event('input')
    page.locator('.session-notes-input').click()  # quitte le champ (blur)
    settle(page)


def prog_cat(page, hid):
    return page.evaluate("id => { const h = data.history.find(x => x.id === id); return [entryProg(h), h.category]; }", hid)


def upserts_of(page, hid):
    return [r for r in page.evaluate('__sb.upserted || []') if r['id'] == hid]


def hide_app(page):
    page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); }""")


def show_app(page):
    page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); }""")


def deleted_while_editing(page, value):
    """Séance ouverte en correction (reps = value), puis supprimée sur un autre appareil et synchro reçue.
    Renvoie (identifiant, [programme, catégorie])."""
    hid = open_history(page)
    pc = prog_cat(page, hid)
    edit_first_reps(page, value)
    page.evaluate(REMOTE_DELETE, hid)
    page.evaluate(SYNC)
    settle(page)
    return hid, pc


# ───────────────────────── Bug 1 : correction d'une séance supprimée ailleurs ─────────────────────────

def t_suppr_pendant_edition_remettre(bench, eng, dev, theme):
    """Supprimée ailleurs pendant la correction : bandeau, puis OK → « Remettre » → séance revenue avec 19, une seule fois,
    ici et sur le serveur ; un deuxième appareil la reçoit sans doublon (corbeille comprise)."""
    t = tag(dev, theme)
    OUT = """() => ({ docs: __sb.docs || {}, docAt: __sb.docAt || {}, rows: (() => { const m = new Map();
        for (const r of [...(__sb.remoteRows || []), ...(__sb.upserted || [])]) m.set(r.id, { id: r.id, data: r.data, deleted_at: r.deleted_at, updated_at: r.updated_at || new Date().toISOString() });
        return [...m.values()]; })() })"""
    IN = """s => { __sb.docs = JSON.parse(JSON.stringify(s.docs)); __sb.docAt = { ...s.docAt }; __sb.remoteRows = s.rows; __sb.upserted = []; }"""
    with bench.page(eng, dev, theme) as page, bench.page(eng, dev, theme) as other:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} remettre : première synchro')
        n0 = page.evaluate('data.history.length')
        hid, pc = deleted_while_editing(page, 19)
        R.check(page.locator('.add-session').count() == 1, f'{t} remettre : formulaire toujours ouvert après la synchro')
        R.check(page.locator('[data-action="add-reps"]').first.input_value() == '19', f'{t} remettre : saisie gardée à l\'écran')
        banner = page.locator('.add-gone')
        R.check(banner.count() == 1 and 'supprimée sur un autre appareil' in banner.inner_text(),
                f'{t} remettre : bandeau « supprimée sur un autre appareil » dans le formulaire')
        R.check(page.evaluate(TRASH_REPS, hid) == '10' and page.evaluate(REPS, hid) is None, f'{t} remettre : séance passée dans Supprimés récemment')
        shot(page, LOT, f'1-bandeau-{t}')
        page.click('[data-action="save-past-session"]')
        page.wait_for_selector('.ios-dialog')
        settle(page)
        txt = page.inner_text('.ios-dialog')
        R.check('Cette séance a été supprimée sur un autre appareil. La remettre avec tes modifications ?' in txt
                and 'Remettre' in txt and 'Abandonner' in txt, f'{t} remettre : question posée ({txt[:120]!r})')
        R.check(page.evaluate(REPS, hid) is None, f'{t} remettre : rien d\'enregistré avant le choix')
        shot(page, LOT, f'2-question-{t}')
        tap_dialog(page, 'Remettre')
        tx = toast(page)
        R.check('remise avec tes modifications' in tx and 'modifiée' not in tx, f'{t} remettre : toast qui dit vrai ({tx!r})')
        R.check(page.evaluate(REPS, hid) == '19', f'{t} remettre : séance revenue avec la correction ({page.evaluate(REPS, hid)})')
        R.check(page.evaluate(TRASH_REPS, hid) is None, f'{t} remettre : plus dans Supprimés récemment')
        R.check(page.evaluate('data.history.length') == n0 and not dup_ids(page), f'{t} remettre : aucun doublon local')
        tm = page.evaluate(TIMER, pc)
        R.check(tm['timer'] == tm['newest'], f'{t} remettre : délai de récupération = séance la plus récente ({tm})')
        shot(page, LOT, f'3-historique-{t}')
        page.evaluate('__sb.upserted = []')
        R.check(page.evaluate(SYNC), f'{t} remettre : synchro')
        mine = upserts_of(page, hid)
        R.check(len(mine) == 1 and not mine[0]['deleted_at'] and mine[0]['data']['exercises'][0]['sets'][0]['reps'] == '19',
                f'{t} remettre : envoyée une fois, vivante, avec 19 ({[(r["deleted_at"], r["data"].get("exercises", [{}])[0].get("sets", [{}])[0].get("reps")) for r in mine]})')
        page.evaluate(SERVER_COMMIT)
        page.evaluate(SYNC)
        R.check(page.evaluate(REPS, hid) == '19' and page.evaluate('data.history.length') == n0, f'{t} remettre : stable après une autre synchro')
        # Deuxième appareil du même compte, qui avait reçu la suppression : la séance lui revient, une seule fois
        open_app(other, theme, None)
        skip_questions(other)
        other.evaluate(IN, page.evaluate(OUT))
        other.evaluate("async () => { await accountSignInWith('apple', async () => 'add'); }")
        settle(other)
        R.check(other.evaluate(SYNC), f'{t} remettre : synchro du deuxième appareil')
        R.check(other.evaluate(REPS, hid) == '19' and not dup_ids(other) and other.evaluate(TRASH_REPS, hid) is None,
                f'{t} remettre : deuxième appareil à jour, sans doublon ({other.evaluate(REPS, hid)})')
        R.check(other.evaluate('account.user.id') == page.evaluate('account.user.id'), f'{t} remettre : même compte des deux côtés')
        R.check(not page.errors and not other.errors, f'{t} remettre : erreurs JS {(page.errors + other.errors)[:2]}')


def t_suppr_pendant_edition_abandonner(bench, eng, dev, theme):
    """Même cas, « Abandonner » : rien enregistré, la séance reste dans Supprimés récemment (10), le délai ne bouge pas,
    rien n'est renvoyé au serveur, et le toast le dit."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} abandonner : première synchro')
        n0 = page.evaluate('data.history.length')
        hid, pc = deleted_while_editing(page, 19)
        before = page.evaluate(TIMER, pc)
        page.evaluate('__sb.upserted = []')
        page.click('[data-action="save-past-session"]')
        page.wait_for_selector('.ios-dialog')
        settle(page)
        tap_dialog(page, 'Abandonner')
        tx = toast(page)
        R.check('abandonnées' in tx and 'modifiée' not in tx, f'{t} abandonner : toast qui dit vrai ({tx!r})')
        R.check(page.locator('.add-session').count() == 0 and page.locator('.ios-dialog').count() == 0, f'{t} abandonner : formulaire fermé sans autre question')
        R.check(page.evaluate(REPS, hid) is None and page.evaluate(TRASH_REPS, hid) == '10', f'{t} abandonner : séance toujours dans Supprimés récemment')
        R.check(page.evaluate('data.history.length') == n0 - 1, f'{t} abandonner : historique inchangé')
        R.check(page.evaluate(TIMER, pc) == before, f'{t} abandonner : délai de récupération inchangé ({before} → {page.evaluate(TIMER, pc)})')
        R.check(page.evaluate("localStorage.getItem('ppl_add_draft')") is None, f'{t} abandonner : brouillon effacé')
        page.evaluate(SYNC)
        R.check(not upserts_of(page, hid), f'{t} abandonner : rien renvoyé au serveur')
        R.check(not page.errors, f'{t} abandonner : erreurs JS {page.errors[:2]}')


def t_suppr_question_fermee(bench, eng, dev, theme):
    """Question fermée sans choix : la saisie reste à l'écran, rien d'enregistré, rien de perdu."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} question fermée : première synchro')
        hid, _ = deleted_while_editing(page, 19)
        # Alerte fermée sans choix : dialog() répond null
        page.evaluate("() => { window.dialog = async () => null; }")
        page.click('[data-action="save-past-session"]')
        settle(page)
        R.check(page.locator('.add-session').count() == 1 and page.locator('[data-action="add-reps"]').first.input_value() == '19',
                f'{t} question fermée : formulaire et saisie toujours là')
        R.check(page.evaluate(REPS, hid) is None and page.evaluate(TRASH_REPS, hid) == '10' and 'modifiée' not in toast(page),
                f'{t} question fermée : rien d\'enregistré, aucun faux toast')
        R.check(not page.errors, f'{t} question fermée : erreurs JS {page.errors[:2]}')


def t_remettre_masquee_corbeille_videe(bench, eng, dev, theme):
    """Séance masquée aux abonnés (hidden), supprimée ailleurs pendant la correction, corbeille vidée, « Remettre » :
    recréée depuis la copie prise à l'ouverture, toujours masquée (ici et sur le serveur), avec la correction."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} masquée : première synchro')
        n0 = page.evaluate('data.history.length')
        hid = page.evaluate("() => { const h = data.history[0]; h.hidden = true; h.notes = 'note d\\'origine'; save(true); return h.id; }")
        page.evaluate(SYNC)
        page.evaluate(SERVER_COMMIT)
        hid2, _ = deleted_while_editing(page, 19)
        R.check(hid2 == hid, f'{t} masquée : la séance masquée est celle corrigée')
        page.evaluate('() => { emptyTrash(); save(true); }')
        R.check(page.evaluate(TRASH_REPS, hid) is None and page.evaluate(REPS, hid) is None, f'{t} masquée : corbeille vidée')
        page.click('[data-action="save-past-session"]')
        page.wait_for_selector('.ios-dialog')
        settle(page)
        tap_dialog(page, 'Remettre')
        got = page.evaluate("id => { const h = data.history.find(x => x.id === id); return h && { hidden: h.hidden, notes: h.notes, reps: h.exercises[0].sets[0].reps }; }", hid)
        R.check(got and got['hidden'] is True and got['reps'] == '19' and got['notes'] == "note d'origine",
                f'{t} masquée : remise masquée, avec la correction et ses champs ({got})')
        R.check(page.evaluate('data.history.length') == n0 and not dup_ids(page), f'{t} masquée : aucun doublon')
        page.evaluate('__sb.upserted = []')
        page.evaluate(SYNC)
        mine = upserts_of(page, hid)
        R.check(len(mine) == 1 and not mine[0]['deleted_at'] and mine[0]['data'].get('hidden') is True,
                f'{t} masquée : envoyée une fois, toujours masquée sur le serveur ({[r["data"].get("hidden") for r in mine]})')
        R.check(not page.errors, f'{t} masquée : erreurs JS {page.errors[:2]}')


def t_edition_rechargee(bench, eng, dev, theme):
    """Piège : appli tuée et rechargée pendant la correction, la suppression arrivée entre-temps : le brouillon revient,
    avec le bandeau, et « Remettre » enregistre la saisie (aucune perte, aucun doublon)."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} rechargée : première synchro')
        n0 = page.evaluate('data.history.length')
        hid, _ = deleted_while_editing(page, 23)
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")   # brouillon écrit au passage en arrière-plan
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_selector('#app > *')
        settle(page)
        form = page.locator('.add-session').count() == 1
        val = page.locator('[data-action="add-reps"]').first.input_value() if form else None
        R.check(form and val == '23', f'{t} rechargée : formulaire et saisie revenus ({form}, {val})')
        R.check(page.locator('.add-gone').count() == 1, f'{t} rechargée : bandeau toujours là')
        shot(page, LOT, f'4-recharge-{t}')
        if form:
            page.click('[data-action="save-past-session"]')
            page.wait_for_selector('.ios-dialog')
            settle(page)
            tap_dialog(page, 'Remettre')
            R.check(page.evaluate(REPS, hid) == '23' and page.evaluate("id => data.history.filter(h => h.id === id).length", hid) == 1
                    and page.evaluate('data.history.length') == n0 and not dup_ids(page), f'{t} rechargée : remise une fois avec 23')
        R.check(not page.errors, f'{t} rechargée : erreurs JS {page.errors[:2]}')


def t_double_ok(bench, eng, dev, theme):
    """Piège : double toucher sur OK pendant une vérification de l'accès lente : une seule séance, ajoutée ou modifiée."""
    t = tag(dev, theme)
    SLOW_GATE = "() => { window.accessGate = async () => { await new Promise(r => setTimeout(r, 400)); return true; }; }"
    DOUBLE = "() => { const b = document.querySelector('[data-action=\"save-past-session\"]'); b.click(); b.click(); }"
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} double OK : première synchro')
        n0 = page.evaluate('data.history.length')
        page.evaluate(SLOW_GATE)
        hid = open_history(page)
        edit_first_reps(page, 15)
        page.evaluate(DOUBLE)
        page.wait_for_timeout(900)
        settle(page)
        R.check(page.evaluate(REPS, hid) == '15' and page.evaluate('data.history.length') == n0 and not dup_ids(page),
                f'{t} double OK (correction) : modifiée une fois, rien d\'ajouté ({page.evaluate("data.history.length")} / {n0})')
        page.evaluate("navigate('history')")
        page.wait_for_selector('.view.history')
        settle(page)
        page.click('[data-action="go-add-session"]')
        page.wait_for_selector('.add-session')
        settle(page)
        page.click('[data-action="add-copy-prev"]')
        settle(page)
        page.evaluate(DOUBLE)
        page.wait_for_timeout(900)
        settle(page)
        R.check(page.evaluate('data.history.length') == n0 + 1 and not dup_ids(page), f'{t} double OK (ajout) : une seule séance ajoutée')
        page.evaluate(SYNC)
        page.evaluate(SERVER_COMMIT)
        alive = [r for r in page.evaluate(SERVER_ROWS) if not r.get('deleted_at')]
        R.check(len(alive) == n0 + 1 and len({r['id'] for r in alive}) == n0 + 1, f'{t} double OK : serveur = local, sans doublon ({len(alive)} / {n0 + 1})')
        R.check(page.evaluate("id => (__sb.remoteRows || []).find(r => r.id === id)?.data.exercises[0].sets[0].reps", hid) == '15',
                f'{t} double OK : correction arrivée sur le serveur')
        R.check(not page.errors, f'{t} double OK : erreurs JS {page.errors[:2]}')


# ───────────────────────── Scénarios du tour (réseau coupé, lent, perdu) ─────────────────────────

def t_correction_hors_ligne(bench, eng, dev, theme):
    """Correction hors ligne, puis retour du réseau : envoyée une fois, rien en double, statut juste aux deux moments."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} hors ligne : première synchro')
        n0 = page.evaluate('data.history.length')
        net(page, 'offline')
        hid = open_history(page)
        edit_first_reps(page, 17)
        page.click('[data-action="save-past-session"]')
        settle(page)
        R.check('Séance modifiée' in toast(page), f'{t} hors ligne : toast « Séance modifiée » ({toast(page)!r})')
        R.check(page.evaluate(REPS, hid) == '17', f'{t} hors ligne : correction gardée localement')
        page.wait_for_timeout(5500)   # débounce de 4 s : la synchro est tentée
        st = sync_status(page)
        R.check("Pas d'Internet" in st and page.evaluate('account.retryAt') is None,
                f'{t} hors ligne : « Pas d\'Internet », aucun essai inutile prévu ({st!r})')
        page.evaluate('__sb.upserted = []')
        net(page, 'ok')
        page.wait_for_timeout(1500)
        page.wait_for_function('() => !account.syncing')
        up = page.evaluate('__sb.upserted')
        mine = [r for r in up if r['id'] == hid]
        R.check(len(mine) == 1 and mine[0]['data']['exercises'][0]['sets'][0]['reps'] == '17' and len(up) == 1,
                f'{t} hors ligne : correction envoyée une fois au retour du réseau ({len(mine)} / {len(up)})')
        R.check(not dup_ids(page) and page.evaluate('data.history.length') == n0, f'{t} hors ligne : pas de doublon local')
        st = sync_status(page)
        R.check(st.startswith('Sauvegardé'), f'{t} hors ligne : « Sauvegardé » après le retour ({st!r})')
        R.check(not page.errors, f'{t} hors ligne : erreurs JS {page.errors[:2]}')


def t_reponse_perdue(bench, eng, dev, theme):
    """Séance ajoutée ; l'envoi arrive au serveur mais la réponse se perd ; nouvel essai : pas de doublon."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} réponse perdue : première synchro')
        n0 = page.evaluate('data.history.length')
        net(page, 'lost')
        page.evaluate("navigate('history')")
        page.wait_for_selector('.view.history')
        settle(page)
        page.click('[data-action="go-add-session"]')
        page.wait_for_selector('.add-session')
        settle(page)
        page.click('[data-action="add-copy-prev"]')
        settle(page)
        page.click('[data-action="save-past-session"]')
        settle(page)
        R.check('Séance ajoutée' in toast(page), f'{t} réponse perdue : toast « Séance ajoutée »')
        ok = page.evaluate(SYNC)
        err = page.evaluate('account.error')
        R.check(not ok and err == 'unreachable' and page.evaluate('account.retryAt') is not None,
                f'{t} réponse perdue : échec signalé « serveur injoignable », nouvel essai prévu ({err})')
        page.evaluate(SERVER_COMMIT)   # le serveur a bien enregistré
        net(page, 'ok')
        R.check(page.evaluate(SYNC), f'{t} réponse perdue : deuxième synchro OK')
        page.evaluate(SERVER_COMMIT)
        n1 = page.evaluate('data.history.length')
        alive = [r for r in page.evaluate(SERVER_ROWS) if not r.get('deleted_at')]
        R.check(n1 == n0 + 1 and not dup_ids(page), f'{t} réponse perdue : une seule séance ajoutée ({n0} → {n1})')
        R.check(len(alive) == n1, f'{t} réponse perdue : serveur = local ({len(alive)} / {n1})')
        page.evaluate(SYNC); page.evaluate(SERVER_COMMIT); page.evaluate(SYNC)
        R.check(page.evaluate('data.history.length') == n1 and page.evaluate('account.retryAt') is None,
                f'{t} réponse perdue : stable, plus aucun essai prévu')
        R.check(not page.errors, f'{t} réponse perdue : erreurs JS {page.errors[:2]}')


def t_suppression_reseau_lent(bench, eng, dev, theme):
    """Réseau lent : séance supprimée pendant qu'une synchro lit le serveur : elle ne revient pas."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} lent : première synchro')
        net(page, 'ok', delay=2500)
        hid = open_history(page, 1)
        page.evaluate("() => { window.__p = syncNow(); }")
        page.wait_for_timeout(300)
        page.click('.history-detail [data-action="delete-session"]')
        tap_dialog(page, "Supprimer de l'historique")
        page.wait_for_function('() => window.__p && !account.syncing', timeout=30000)
        page.wait_for_timeout(5500)
        page.wait_for_function('() => !account.syncing', timeout=30000)
        net(page, 'ok', 0)
        page.evaluate(SYNC); page.evaluate(SERVER_COMMIT); page.evaluate(SYNC)
        R.check(not page.evaluate("id => data.history.some(h => h.id === id)", hid), f'{t} lent : séance supprimée pas revenue')
        srv = {r['id']: r for r in page.evaluate(SERVER_ROWS)}
        R.check(srv.get(hid, {}).get('deleted_at'), f'{t} lent : suppression envoyée au serveur')
        R.check(not dup_ids(page) and page.evaluate('__net.maxInflight') <= 2, f'{t} lent : pas de doublon, pas d\'envois en rafale')
        R.check(not page.errors, f'{t} lent : erreurs JS {page.errors[:2]}')


# ───────────────────────── Bug 2 : nouveaux essais après un échec ─────────────────────────

def t_reseau_revenu_serveur_muet(bench, eng, dev, theme):
    """Réseau revenu mais serveur muet 1,5 s : le seul essai échoue ; l'écran dit « Réseau revenu, nouvel essai dans X s »
    (pas « Pas d'Internet ») et la correction part toute seule, une fois, quelques secondes après."""
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme)
        R.check(sign_in(page), f'{t} serveur muet : première synchro')
        net(page, 'offline')
        hid = open_history(page)
        edit_first_reps(page, 27)
        page.click('[data-action="save-past-session"]')
        settle(page)
        page.wait_for_timeout(5000)
        sync_status(page)   # écran Compte ouvert : la ligne d'état doit suivre toute seule
        page.evaluate('__sb.upserted = []')
        page.context.set_offline(False)   # Wi-Fi retrouvé, serveur encore injoignable (DNS, portail)
        page.wait_for_function('() => account.error === "unreachable" && account.retryAt', timeout=5000)
        st = page.evaluate("document.getElementById('syncStatus')?.innerText || ''")
        R.check("Pas d'Internet" not in st and st.startswith('Réseau revenu, nouvel essai dans') and st.endswith(' s'),
                f'{t} serveur muet : statut qui dit vrai ({st!r})')
        shot(page, LOT, f'5-reseau-revenu-{t}')
        page.wait_for_timeout(1200)
        st2 = page.evaluate("document.getElementById('syncStatus')?.innerText || ''")
        R.check(st2 != st and 'nouvel essai dans' in st2, f'{t} serveur muet : compte à rebours ({st!r} → {st2!r})')
        R.check(page.evaluate('retryTick !== null'), f'{t} serveur muet : compte à rebours actif sur l\'écran Compte')
        page.evaluate("navigate('history')")
        page.wait_for_selector('.view.history')
        page.wait_for_timeout(1300)
        R.check(page.evaluate('retryTick === null'), f'{t} serveur muet : compte à rebours arrêté hors de l\'écran Compte')
        page.evaluate("navigate('account')")
        page.wait_for_selector('.account-view')
        page.wait_for_timeout(300)
        # Essai en cours entre-temps (aucun prévu) : rien à décompter
        R.check(page.evaluate('retryTick !== null || account.retryAt === null'), f'{t} serveur muet : compte à rebours repris au retour sur Compte')
        page.evaluate('__net.mode = "ok"')
        page.wait_for_function('id => (__sb.upserted || []).some(r => r.id === id)', arg=hid, timeout=20000)
        page.wait_for_function('() => !account.syncing')
        mine = upserts_of(page, hid)
        R.check(len(mine) == 1 and mine[0]['data']['exercises'][0]['sets'][0]['reps'] == '27',
                f'{t} serveur muet : correction envoyée toute seule, une fois ({len(mine)})')
        page.wait_for_timeout(300)
        st = page.evaluate("document.getElementById('syncStatus')?.innerText || ''")
        R.check(st.startswith('Sauvegardé') and page.evaluate('account.retryAt') is None, f'{t} serveur muet : « Sauvegardé » ensuite ({st!r})')
        R.check(page.evaluate('__net.maxInflight') <= 2, f'{t} serveur muet : jamais d\'essais en double ({page.evaluate("__net.maxInflight")})')
        # Toast de connexion quand la première synchro trouve le serveur muet : il le dit, sans « Pas d'Internet »
        tx = page.evaluate("signedInToast({ reason: 'sync', error: 'unreachable' })")
        R.check('Serveur injoignable' in tx and "Pas d'Internet" not in tx, f'{t} serveur muet : toast de connexion précis ({tx!r})')
        R.check(not page.errors, f'{t} serveur muet : erreurs JS {page.errors[:2]}')


def t_essais_espaces(bench):
    """Serveur muet longtemps (délais raccourcis 100 fois) : essais à 5 s, 15 s, 1 min puis toutes les 5 min, jamais deux à
    la fois ; arrêtés en arrière-plan, repartis au retour (5 s de nouveau) ; aucun essai quand rien n'est à envoyer ;
    arrêtés à la déconnexion (aucune requête d'un autre compte)."""
    for eng, dev in (('webkit', 'iPhone 13'), ('chromium', 'Pixel 7')):
        t = tag(dev, 'dark')
        with bench.page(eng, dev, 'dark') as page:
            open_app(page, 'dark', fast_retry=True)
            R.check(sign_in(page), f'{t} essais : première synchro')
            # Rien à envoyer : un échec ne prévoit aucun essai
            page.evaluate('__net.mode = "offline"')
            page.evaluate(SYNC)
            R.check(page.evaluate('account.error') == 'unreachable' and page.evaluate('account.retryAt') is None,
                    f'{t} essais : rien à envoyer, aucun essai prévu')
            # Une correction en attente : essais de plus en plus espacés
            hid = open_history(page)
            edit_first_reps(page, 31)
            page.click('[data-action="save-past-session"]')
            settle(page)
            page.evaluate('window.__fastRetry = true; window.__delays = []; __net.reqs = 0; __net.maxInflight = 0')
            page.evaluate(SYNC)
            page.wait_for_function('() => __delays.length >= 6', timeout=20000)
            delays = page.evaluate('__delays.slice(0, 6)')
            R.check(delays == [5000, 15000, 60000, 300000, 300000, 300000], f'{t} essais : délais 5 s, 15 s, 1 min, 5 min… ({delays})')
            R.check(page.evaluate('__net.maxInflight') == 1, f'{t} essais : jamais deux à la fois ({page.evaluate("__net.maxInflight")})')
            # Arrière-plan : plus aucun essai
            hide_app(page)
            R.check(page.evaluate('account.retryAt') is None, f'{t} essais : arrière-plan, essai prévu annulé')
            page.wait_for_function('() => !account.syncing')
            n = page.evaluate('__net.reqs')
            page.wait_for_timeout(4000)
            R.check(page.evaluate('__net.reqs') == n, f'{t} essais : aucune requête en arrière-plan ({n} → {page.evaluate("__net.reqs")})')
            # Retour : synchro aussitôt, puis 5 s de nouveau
            page.evaluate('window.__delays = []')
            show_app(page)
            page.wait_for_function('() => __delays.length >= 1', timeout=5000)
            R.check(page.evaluate('__delays[0]') == 5000 and page.evaluate('__net.reqs') > n, f'{t} essais : au retour, essai aussitôt puis 5 s')
            # Enregistrement pendant qu'un essai est prévu : remplacé, jamais doublé
            page.evaluate('() => { __net.maxInflight = 0; scheduleSync(0); }')
            page.wait_for_timeout(1500)
            R.check(page.evaluate('__net.maxInflight') == 1, f'{t} essais : synchro demandée + essai prévu, jamais deux à la fois')
            # Serveur revenu : la correction part une fois, plus d'essai
            page.evaluate('__net.mode = "ok"; __sb.upserted = []')
            page.wait_for_function('id => (__sb.upserted || []).some(r => r.id === id)', arg=hid, timeout=10000)
            page.wait_for_function('() => !account.syncing && account.retryAt === null && account.error === null', timeout=5000)
            R.check(len(upserts_of(page, hid)) == 1, f'{t} essais : correction envoyée une fois')
            # Déconnexion (session finie ailleurs) pendant les essais : tout s'arrête, aucun mélange de comptes
            page.evaluate('__net.mode = "offline"')
            page.evaluate("() => { const h = data.history[0]; h.notes = 'à envoyer'; save(true); }")
            page.evaluate(SYNC)
            R.check(page.evaluate('account.retryAt') is not None, f'{t} essais : essai prévu avant la déconnexion')
            page.evaluate('__sb.endSession()')
            n = page.evaluate('__net.reqs')
            page.wait_for_timeout(3000)
            R.check(page.evaluate('account.retryAt') is None and page.evaluate('__net.reqs') == n and page.evaluate('account.user') is None,
                    f'{t} essais : déconnecté, plus aucun essai ni requête')
            R.check(not page.errors, f'{t} essais : erreurs JS {page.errors[:2]}')


# ───────────────────────── Piège : iPhone SE, texte agrandi ─────────────────────────

def t_se_texte_agrandi(bench):
    """iPhone SE, texte agrandi : bandeau entier et lisible, OK atteignable, question et ses deux boutons à l'écran,
    statut « Réseau revenu » sans débordement ; clair et sombre."""
    for theme in THEMES:
        t = tag('iPhone SE', theme)
        with bench.page('webkit', 'iPhone SE', theme) as page:
            open_app(page, theme)
            R.check(sign_in(page), f'{t} SE : première synchro')
            page.add_style_tag(content='html { font-size: 28px !important; }')
            page.evaluate("() => { document.documentElement.classList.add('type-xl'); window.dispatchEvent(new Event('resize')); }")
            hid, _ = deleted_while_editing(page, 19)
            geo = page.evaluate("""() => { const b = document.querySelector('.add-gone'); if (!b) return null; const r = b.getBoundingClientRect();
                const ok = document.querySelector('[data-action="save-past-session"]').getBoundingClientRect();
                return { left: r.left, right: r.right, w: innerWidth, cut: b.scrollWidth > b.clientWidth + 1,
                  ok: ok.top >= 0 && ok.bottom <= innerHeight && ok.width >= 44 && ok.height >= 44,
                  hscroll: document.documentElement.scrollWidth > innerWidth + 1 }; }""")
            R.check(geo and geo['left'] >= 0 and geo['right'] <= geo['w'] and not geo['cut'] and not geo['hscroll'],
                    f'{t} SE : bandeau dans l\'écran, rien de coupé ni de défilement horizontal ({geo})')
            R.check(geo and geo['ok'], f'{t} SE : OK visible et touchable ({geo})')
            shot(page, LOT, f'6-se-bandeau-{t}')
            page.click('[data-action="save-past-session"]')
            page.wait_for_selector('.ios-dialog')
            settle(page)
            btns = page.evaluate("""() => [...document.querySelectorAll('.ios-dialog__btn')].map(b => { const r = b.getBoundingClientRect();
                return { t: b.innerText.trim(), in: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, h: r.height }; })""")
            R.check(len(btns) == 2 and all(b['in'] and b['h'] >= 44 for b in btns), f'{t} SE : deux boutons de la question à l\'écran ({btns})')
            shot(page, LOT, f'7-se-question-{t}')
            tap_dialog(page, 'Remettre')
            R.check(page.evaluate(REPS, hid) == '19', f'{t} SE : remise avec 19')
            # Statut « Réseau revenu, nouvel essai dans X s » : tient sur l'écran
            page.evaluate("() => { const h = data.history[0]; h.notes = 'à envoyer'; save(true); }")
            net(page, 'offline')
            page.wait_for_timeout(200)
            page.context.set_offline(False)
            page.wait_for_function('() => account.error === "unreachable" && account.retryAt', timeout=8000)
            st = sync_status(page)
            hs = page.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
            R.check(st.startswith('Réseau revenu, nouvel essai dans') and not hs, f'{t} SE : statut lisible ({st!r}, défilement {hs})')
            shot(page, LOT, f'8-se-statut-{t}')
            net(page, 'ok')
            R.check(not page.errors, f'{t} SE : erreurs JS {page.errors[:2]}')


if __name__ == '__main__':
    run_main(R, [t_suppr_pendant_edition_remettre, t_suppr_pendant_edition_abandonner, t_suppr_question_fermee, t_remettre_masquee_corbeille_videe, t_edition_rechargee,
                 t_double_ok, t_correction_hors_ligne, t_reponse_perdue, t_suppression_reseau_lent, t_reseau_revenu_serveur_muet],
             once=[t_essais_espaces, t_se_texte_agrandi])
