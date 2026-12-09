"""Unités et effacement (tour « compte et réglages » du 09/12/2026).

1. kg → lb → kg : une charge que l'utilisateur n'a pas changée garde EXACTEMENT sa valeur en kg (keepW,
   js/data/accessors.js) : poids du corps validé tel quel en lb, série validée puis rouverte et ✓ sans changement,
   champ vidé au toucher puis rendu tel quel, objectif d'un exercice dans l'éditeur. Le tour avait trouvé
   32,5 kg → 32,523 kg (affiché « 32,52 », faux badge « Record charge ») et 80 kg → 80,01 kg.
2. Effacement demandé (« Supprimer toutes les données », « Compte supprimé › Les supprimer aussi ») : aucune copie
   de secours (ppl_v2_backup) ni aucune donnée personnelle ne reste, ni dans localStorage ni dans IndexedDB.
3. Réglages : « Tester les aigus » et « Apple Music » n'ont plus le même symbole (note de musique).

App iOS et Supabase simulés (tests/fake_account.py) : aucune requête ne sort.
Lancer : PPL_DEV="iPhone 13" PPL_THEME=dark python3 test_unites_effacement.py (ou run_all.py unites_effacement).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT

LOT = 'unites_effacement'
R = Results(LOT)


def tag(dev, theme):
    return f'{dev}-{theme}'.replace(' ', '_').replace('+', 'plus')


def open_app(page, theme, ppl_v2=None, extra=None, opts=None):
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps(opts or {}))
    page.add_init_script(FAKE_ACCOUNT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    seed(page, theme, ppl_v2, extra=extra)
    settle(page)


def weights_of(page):
    """Toutes les charges stockées (kg) : historique, programmes (dernière charge, objectif), poids du corps."""
    return page.evaluate("""() => {
      const out = {};
      (data.history || []).forEach(h => (h.exercises || []).forEach((e, i) => (e.sets || []).forEach((s, j) => { out[`h:${h.id}:${i}:${j}`] = s.weight; })));
      Object.entries(data.programmes || {}).forEach(([p, pr]) => Object.entries(pr.exercises || {}).forEach(([c, xs]) => (xs || []).forEach(x => {
        out[`p:${p}:${c}:${x.id}:last`] = x.lastWeight; if (x.target != null) out[`p:${p}:${c}:${x.id}:target`] = x.target; })));
      out.body = data.bodyWeightKg ?? null;
      return out; }""")


def unit(page, u):
    page.click(f'[data-action="setting-unit"][data-val="{u}"]')
    settle(page)


# ─── 1. Parcours exact du tour : kg → lb → kg ────────────────────────────
def t_unites(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
        page.evaluate("data.bodyWeightKg = 80; data.programmes.ppl.exercises.push[0].target = 32.5; save(true); render()")
        before = weights_of(page)
        page.evaluate("navigate('settings')"); page.wait_for_selector('.settings-view'); settle(page)
        unit(page, 'lbs')
        body_txt = page.locator('[data-action="set-body-weight"] .cell__value').inner_text()
        R.check('176,4' in body_txt, f'{t} poids du corps affiché en lb : {body_txt!r}')
        unit(page, 'kg')
        R.check(weights_of(page) == before, f'{t} aller-retour kg/lb sans saisie : aucune charge changée')

        # Poids du corps : fenêtre ouverte en lb, OK sans rien changer
        unit(page, 'lbs')
        page.click('[data-action="set-body-weight"]'); settle(page)
        shown = page.locator('.ios-dialog__input').input_value()
        page.locator('.ios-dialog__btn--preferred').first.click(); settle(page)
        unit(page, 'kg')
        body_after = page.evaluate('data.bodyWeightKg')
        body_cell = page.locator('[data-action="set-body-weight"] .cell__value').inner_text()
        R.check(body_after == 80 and '80' in body_cell and '80,01' not in body_cell,
                f'{t} poids du corps validé tel quel en lb ({shown}) : {body_after} kg, affiché {body_cell!r}')
        # Changé en lb : stocké en kg, réaffiché pareil en lb
        unit(page, 'lbs')
        page.click('[data-action="set-body-weight"]'); settle(page)
        page.locator('.ios-dialog__input').fill('170')
        page.locator('.ios-dialog__btn--preferred').first.click(); settle(page)
        R.check(page.evaluate("fmtW(data.bodyWeightKg, { plain: true })") == '170', f'{t} 170 lb saisis : réaffichés 170 ({page.evaluate("data.bodyWeightKg")} kg)')
        page.evaluate("data.bodyWeightKg = 80; save(true)")

        # Séance en lb : séries validées telles que proposées, une série rouverte puis ✓ sans changement
        page.evaluate("data.unit = 'lbs'; save(true); navigate('dashboard')"); settle(page)
        page.evaluate("startSession('push')"); settle(page)
        page.wait_for_selector('[data-action="validate-set"]')
        ex0 = page.evaluate("activeSession.exercises[0].sets.map(s => s.weight)")
        # Champ vidé au toucher (CLEAR_ON_FOCUS) puis quitté sans rien taper : la valeur revient, la charge aussi
        w0 = page.locator('[data-action="set-weight"][data-ei="0"][data-si="0"]')
        w0.click(); settle(page)
        page.locator('[data-action="set-reps"][data-ei="0"][data-si="0"]').click(); settle(page)
        R.check(page.evaluate("activeSession.exercises[0].sets[0].weight") == ex0[0], f'{t} champ touché puis quitté en lb : {ex0[0]} kg gardé')
        page.locator('[data-action="validate-set"]').first.click(); settle(page)
        page.locator('[data-action="validate-set"]').first.click(); settle(page)
        after_val = page.evaluate("activeSession.exercises[0].sets.map(s => s.weight)")
        R.check(after_val[:2] == ex0[:2], f'{t} séries validées en lb sans saisie : {ex0[:2]} → {after_val[:2]}')
        page.locator('.session-set--done[data-action="edit-set"]').first.click(); settle(page)
        shot(page, LOT, f'1-serie-rouverte-lb-{t}')
        page.locator('[data-action="save-edit-set"]').first.click(); settle(page)
        edited = page.evaluate("activeSession.exercises[0].sets[0].weight")
        R.check(edited == ex0[0], f'{t} série rouverte puis ✓ sans changement en lb : {ex0[0]} kg → {edited} kg')
        page.evaluate("data.unit = 'kg'; save(true); render()"); settle(page)
        shot(page, LOT, f'2-seance-retour-kg-{t}')
        shown_kg = page.evaluate("fmtW(activeSession.exercises[0].sets[0].weight)")
        R.check(shown_kg == page.evaluate(f"fmtW({json.dumps(ex0[0])})"), f'{t} retour en kg : série affichée {shown_kg}')
        badges = page.locator('.session-set--done .pr-badge').all_inner_texts()
        R.check(not any('harge' in b for b in badges), f'{t} aucun faux badge « Record charge » : {badges}')
        page.evaluate("leaveSession && leaveSession('test')"); settle(page)

        # Objectif d'un exercice (éditeur du programme) enregistré tel quel en lb
        page.evaluate("data.unit = 'lbs'; save(true); navigate(makeRoute('editor', 'push'))")
        page.wait_for_selector('.view.editor'); settle(page)
        page.locator('.ed-row').first.click(); page.wait_for_selector('.view.ex-edit'); settle(page)
        tgt = page.locator('#exTarget').input_value()
        page.click('[data-action="save-ex"]'); page.wait_for_selector('.view.editor'); settle(page)
        target = page.evaluate("data.programmes.ppl.exercises.push[0].target")
        R.check(target == 32.5, f'{t} objectif « {tgt} » lb enregistré tel quel : {target} kg (attendu 32,5)')
        page.evaluate("data.unit = 'kg'; save(true)")
        after = weights_of(page)
        changed = {k: (before.get(k), after.get(k)) for k in before if k.startswith('h:') and before.get(k) != after.get(k)}
        R.check(not changed, f'{t} historique intact après tout le parcours {list(changed.items())[:3]}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


# ─── 2. Effacement : rien de personnel ne reste ─────────────────────────
STORAGE_DUMP = """async () => {
  const ls = Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]));
  const idb = {};
  let names = [];
  try { names = (await indexedDB.databases()).map(d => d.name); } catch {}
  for (const name of names) {
    idb[name] = await new Promise(res => {
      const req = indexedDB.open(name);
      req.onerror = () => res({ error: true });
      req.onsuccess = () => {
        const db = req.result, stores = [...db.objectStoreNames], out = {};
        if (!stores.length) { db.close(); res(out); return; }
        const tx = db.transaction(stores, 'readonly');
        stores.forEach(s => { const c = tx.objectStore(s).count(); c.onsuccess = () => { out[s] = c.result; }; });
        tx.oncomplete = () => { db.close(); res(out); };
        tx.onerror = () => { db.close(); res({ error: true }); };
      };
    });
  }
  return { ls, idb };
}"""
# Seules clés permises après un effacement : la donnée neuve et les réglages de l'appareil (WIPE_KEEP_KEYS, settings.js)
ALLOWED = {'ppl_v2', 'ppl_theme', 'ppl_statusbar_hint', 'ppl_welcome_seen', 'ppl_native_update_dismissed',
           'ppl_cloud_ready', 'ppl_cloud_sent', 'ppl_restored', 'mdlf_shell_runtime', 'mdlf_first_seen',
           'mdlf_paywall_anon', 'mdlf_voip_ring', 'mdlf_hist_cal'}


def personal_left(page, markers):
    """Clés de localStorage hors liste permise, ou qui contiennent une donnée de l'utilisateur ; bases IndexedDB non vides."""
    dump = page.evaluate(STORAGE_DUMP)
    bad = {k: v[:80] for k, v in dump['ls'].items()
           if (k.startswith(('ppl_', 'mdlf_')) and k not in ALLOWED) or any(m in v for m in markers)}
    fresh = json.loads(dump['ls'].get('ppl_v2') or '{}')
    if fresh.get('history') or fresh.get('bodyWeightKg') or fresh.get('bodyMeasures'):
        bad['ppl_v2'] = 'séances, poids ou mensurations encore là'
    full = {db: stores for db, stores in dump['idb'].items() if any(n for n in stores.values() if isinstance(n, int))}
    return bad, full, sorted(dump['ls'])


def fill_personal(page):
    page.evaluate("""() => { data.bodyWeightKg = 81; data.bodyMeasures = { waist: [{ date: Date.now(), cm: 84 }] }; save(true);
        localStorage.setItem('ppl_note_draft', 'note perso'); localStorage.setItem('mdlf_age_range', '"18-24"');
        localStorage.setItem('ppl_v1', '{"vieux":"perso"}'); localStorage.setItem('ppl_add_draft', '{"notes":"perso"}'); }""")


def t_effacement(bench, eng, dev, theme):
    t = tag(dev, theme)
    # Sans compte : Réglages › Supprimer toutes les données
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
        fill_personal(page)
        sid = page.evaluate('data.history[0].id')
        page.evaluate("navigate('settings')"); page.wait_for_selector('[data-action="wipe-data"]')
        page.click('[data-action="wipe-data"]'); settle(page)
        tap_dialog(page, 'Tout supprimer')
        tap_dialog(page, 'Supprimer')
        bad, full, keys = personal_left(page, [sid, '"bodyWeightKg":81', 'note perso'])
        R.check(page.evaluate('data.history.length') == 0, f'{t} supprimer toutes les données : historique vide')
        R.check(ls(page, 'ppl_v2_backup') is None, f'{t} aucune copie de secours ppl_v2_backup')
        R.check(not bad and not full, f'{t} rien de personnel ne reste : clés {bad}, IndexedDB {full} (clés : {keys})')
        page.reload(); page.wait_for_selector('#app > *'); settle(page)
        R.check(page.evaluate('data.history.length') == 0 and ls(page, 'ppl_v2_backup') is None, f'{t} après relance : toujours vide, sans copie')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')

    # Compte supprimé › Les supprimer aussi
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'}, opts={'oldAccounts': True})
        page.evaluate("navigate('account')"); page.wait_for_selector('.account-view')
        page.click('.account-view .auth-btn--apple'); settle(page)
        while page.locator('.ios-dialog').count():
            page.locator('.ios-dialog__btn--preferred, .ios-dialog__btn--default').first.click(); settle(page)
        if page.locator('[data-action="auth-later"]').count():
            page.click('[data-action="auth-later"]'); settle(page)
        R.check(page.evaluate('!!account.user'), f'{t} connecté avec Apple')
        fill_personal(page)
        sid = page.evaluate('data.history[0].id')
        uid = page.evaluate('account.user.id')
        page.evaluate("navigate('account')"); page.wait_for_selector('.account-view')
        page.evaluate("document.querySelector('[data-action=\"account-delete\"]').scrollIntoView()")
        page.click('[data-action="account-delete"]'); settle(page)
        tap_dialog(page, 'Supprimer mon compte')
        page.wait_for_selector('.ios-dialog', timeout=8000)
        R.check('Compte supprimé' in page.inner_text('.ios-dialog'), f'{t} « Compte supprimé »')
        tap_dialog(page, 'Les supprimer aussi')
        while page.locator('.ios-dialog').count():
            page.locator('.ios-dialog__btn--preferred, .ios-dialog__btn').first.click(); settle(page)
        shot(page, LOT, f'3-apres-suppression-{t}')
        bad, full, keys = personal_left(page, [sid, uid, '"bodyWeightKg":81', 'note perso'])
        R.check(page.evaluate('account.user') is None and page.evaluate('data.history.length') == 0, f'{t} déconnecté, historique vide')
        R.check(ls(page, 'ppl_v2_backup') is None, f'{t} compte supprimé : aucune copie de secours ppl_v2_backup')
        R.check(not bad and not full, f'{t} compte supprimé : rien de personnel ne reste : clés {bad}, IndexedDB {full} (clés : {keys})')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


# ─── 3. Réglages : une icône, un sens ───────────────────────────────────
def t_icones(bench, eng, dev, theme):
    t = tag(dev, theme)
    with bench.page(eng, dev, theme) as page:
        open_app(page, theme, ppl_v2_today_json(), extra={'ppl_welcome_seen': '1'})
        page.evaluate("data.soundOn = true; save(true); navigate('settings')"); page.wait_for_selector('.settings-view'); settle(page)
        sym = page.evaluate("""() => { const c = document.querySelector('[data-action="sound-test-pitch"]');
            return c?.querySelector('.set-ico use')?.getAttribute('href') || null; }""")
        R.check(sym == '#i-ear', f'{t} « Tester les aigus » : symbole oreille ({sym})')
        R.check(page.evaluate("!!document.querySelector('#i-ear path')"), f'{t} symbole i-ear dans le sprite')
        # Apple Music (app iPhone seulement) garde la note : les deux lignes ne partagent plus de symbole
        src = page.evaluate("renderAppleServicesGroup.toString()")
        R.check("cellIco('music'" in src, f'{t} Apple Music garde la note de musique')
        page.locator('[data-action="sound-test-pitch"]').scroll_into_view_if_needed()
        shot(page, LOT, f'4-tester-les-aigus-{t}')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors[:2]}')


run_main(R, [t_unites, t_effacement, t_icones])
