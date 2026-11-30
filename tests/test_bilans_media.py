"""Vidéo et message vocal d'un bilan (docs/BILANS_MEDIA.md), de bout en bout avec de faux modules :

1. App de l'élève (iPhone SE et iPhone 13, WebKit, sombre et clair) : rubrique « Pour alex » du bilan, « Ajouter une
   vidéo » (Filmer → aperçu → Joindre), « Ajouter un vocal » (toucher pour enregistrer, niveau, arrêter, réécouter,
   Refaire, Joindre) ; le serveur ne reçoit que du chiffré, que la clé du coach rouvre en un fichier sans le lieu
   (vraie vidéo H.264 et vrai M4A de ffmpeg, avec un lieu dans les métadonnées) ; fichier temporaire effacé ;
   pointerdown ne change rien ; 2 vidéos et 1 vocal par bilan ; bilan envoyé : « Joint au bilan », retrait ; Mon coach ›
   Vidéos et vocaux ; 18 ans (déclaration demandée, tranche d'Apple 15-17 ans : rien) ; cibles de 44 pt, aucun texte coupé.
2. App du coach (iPhone 13, WebKit) : fiche de l'élève › Vidéos et vocaux, Face ID simulé (clé des photos de bilan),
   lecture déchiffrée au toucher (blob:), fermeture qui libère tout, « Supprimer » (l'élève en est prévenu).
3. coach.mdlf.app (Chromium 1440 px sombre, WebKit 820 px clair) : section « Vidéo et vocal » du bilan, « Relier cet
   ordinateur » sans lien, « Afficher » sans session, lecteur déchiffré avec la session des photos, CSP sans violation.

Faux serveur : tests/fake_account.py, tests/fake_checkins.py, tests/fake_checkin_media.py ; clés et identifiants factices.
Deux navigateurs au plus, l'un après l'autre, sans fenêtre (Chromium muet). Captures : $PPL_SCRATCH/shots/lotmedia/
(et $PPL_CAPTURES s'il est posé).
Lancer : PPL_URL=http://127.0.0.1:8779/ python3 tests/test_bilans_media.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
from fake_account import FAKE_ACCOUNT, FAKE_VAULT
from fake_checkins import FAKE_CHECKINS
from fake_checkin_media import FAKE_CHECKIN_MEDIA

LOT = 'media'
R = Results(LOT)
NOW = local_ms(2026, 11, 24, 10, tz=PARIS)
CAPTURES = os.environ.get('PPL_CAPTURES', '')
LOC = '48.8566'
ITEMS = [{'kind': 'weight', 'type': 'number', 'required': True}, {'kind': 'energy', 'type': 'scale'}]


def make_files():
    """Vraie vidéo (H.264, AAC, 320 × 180, 2 s, mire de test) et vrai vocal (AAC, 3 s, un son pur), avec un lieu factice
    dans leurs métadonnées QuickTime, comme un iPhone. Fabriqués une fois par ffmpeg (tests/donnees/media/LISEZMOI.md) et
    gardés dans le dépôt : la CI n'a pas ffmpeg."""
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees', 'media')
    out = {k: open(os.path.join(d, f), 'rb').read() for k, f in (('mp4', 'bilan-video.mp4'), ('m4a', 'bilan-vocal.m4a'))}
    assert LOC.encode() in out['mp4'] and LOC.encode() in out['m4a'], 'le lieu doit être dans les fichiers d\'origine'
    return out


FILES = make_files()


def serve_files(page):
    """Le dossier tmp/mdlf-media du module natif, servi comme capacitor://localhost/_capacitor_file_ (même origine)."""
    def handle(route):
        u = route.request.url
        body = FILES['m4a'] if u.endswith('.m4a') else FILES['mp4']
        route.fulfill(status=200, body=body, headers={'Content-Type': 'audio/mp4' if u.endswith('.m4a') else 'video/mp4', 'Accept-Ranges': 'bytes'})
    page.route('**/_capacitor_file_/**', handle)


def tag(device, theme):
    return f'{device}-{theme}'.replace(' ', '_')


def capture(page, name):
    path = shot(page, LOT, name)
    if CAPTURES:
        os.makedirs(CAPTURES, exist_ok=True)
        page.screenshot(path=os.path.join(CAPTURES, name.replace(' ', '_') + '.png'))
    return path


def small_targets(page, scope):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && !e.disabled && getComputedStyle(e).visibility !== 'hidden')
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30))""", scope)


def cut_texts(page, scope):
    return page.evaluate("""s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && e.children.length === 0 && e.textContent.trim()
        && !e.matches('input, textarea, svg, use, .visually-hidden') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        .map(e => e.textContent.trim().slice(0, 30))""", scope)


def layout(page, t, name, scope='.ckm-group, .ckm-row, .sheet'):
    R.check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'{t} {name} : pas de défilement horizontal')
    st = small_targets(page, ', '.join(f'{s} button' for s in scope.split(', ')))
    R.check(not st, f'{t} {name} : cibles de 44 pt {st}')
    ct = cut_texts(page, ', '.join(f'{s} *' for s in scope.split(', ')))
    R.check(not ct, f'{t} {name} : aucun texte coupé {ct}')
    unl = page.evaluate("s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && e.getAttribute('aria-hidden') !== 'true' && getComputedStyle(e).visibility !== 'hidden' && !(e.getAttribute('aria-label') || e.textContent).trim()).length", ', '.join(f'{s} button' for s in scope.split(', ')))
    R.check(unl == 0, f'{t} {name} : chaque bouton a un nom parlé')


def toast(page):
    return page.locator('.toast').last.inner_text() if page.locator('.toast').count() else ''


COACH_KEY = r"""async ax => {
  const p = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = bytesToB64(new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey)));
  window.__coachKey = { priv: p.privateKey, pub };
  __sb.co.pkeys[ax] = { key_id: 'ab'.repeat(16), public_key: pub, wrapped_key: 'A'.repeat(64), wrap_iv: 'A'.repeat(16), created_at: new Date().toISOString() };
}"""


def student_page(page, theme, adult=True, band=None):
    """lea, élève d'alex ; alex reçoit les photos de bilan (clé) et lui a demandé « Bilan de la semaine »."""
    page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True, 'uidStart': 1}))
    page.add_init_script(FAKE_ACCOUNT)
    page.add_init_script(FAKE_CHECKINS)
    page.add_init_script(FAKE_CHECKIN_MEDIA)
    page.add_init_script(FAKE_VAULT)
    page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
    serve_files(page)
    seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
    settle(page)
    ax = page.evaluate("() => __sb.addPerson({ username: 'alex', avatar: '🦁', social: false })")
    page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", 'lea')
    settle(page)
    page.evaluate(COACH_KEY, ax)
    ids = page.evaluate("""([ax, items, adult]) => { const me = __sb.meId(); __sb.makeCoach(ax); __sb.link(ax, me, Date.now() - 40 * 86400000);
        if (adult) __sb.co.adults[me] = new Date().toISOString();
        __sb.ckHealth(me);
        const req = __sb.ckRequest(ax, me, { name: 'Bilan de la semaine', items, sentAt: Date.now() - 3600000, dueAt: Date.now() + 86400000 });
        return { alex: ax, lea: me, req: req.id || req }; }""", [ax, ITEMS, adult])
    if band:
        page.evaluate("b => { ageRange.stored = { status: 'sharing', communicationLimits: false, at: Date.now(), ...b }; }", band)
    page.evaluate('coachRefresh()')
    settle(page)
    page.evaluate('checkinRefresh()')
    settle(page)
    page.evaluate("id => navigate(makeRoute('checkin', id))", ids['req'])
    page.wait_for_selector('.ck-view .ck-head')
    page.wait_for_function("() => !!ckm.state")
    settle(page)
    return ids


def decrypted(page, kind):
    """Le fichier déposé, tel que le serveur le garde, puis rouvert avec la clé du coach (rien du clair côté serveur)."""
    return page.evaluate("""async kind => {
      const m = __sb.md.media.find(x => x.kind === kind && x.state === 'ready'); if (!m) return null;
      const o = __sb.md.objs[`${m.student}/${m.id}`];
      const txt = b => new TextDecoder('latin1').decode(b);
      const plain = await ckmOpen(__coachKey, m, o.bytes, { id: m.id, student: m.student, coach: m.coach, keyId: m.key_id, request: m.request, kind: m.kind, durationMs: m.duration_ms });
      return { ok: !!plain, free: !!plain && mp4MetaFree(plain), loc: !!plain && txt(plain).includes('48.8566'), ctClear: txt(o.bytes).includes('ftyp') || txt(o.bytes).includes('48.8566'),
        size: plain ? plain.length : 0, dur: m.duration_ms };
    }""", kind)


def t_eleve(bench, eng, dev, theme):
    if eng != 'webkit' or dev not in ('iPhone SE', 'iPhone 13'):
        R.skip(f'{dev} : vidéo et vocal vérifiés sur iPhone SE et iPhone 13 (WebKit)')
        return
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        ids = student_page(page, theme)
        sec = page.locator('.ckm-group')
        R.check(sec.count() == 1, f'{t} rubrique « Pour alex »')
        R.check('Pour alex' in page.inner_text('.ck-view'), f'{t} titre « Pour alex »')
        add_v, add_a = page.locator('[data-action="ckm-video"]'), page.locator('[data-action="ckm-voice"]')
        R.check(add_v.inner_text().strip() == 'Ajouter une vidéo' and add_a.inner_text().strip() == 'Ajouter un vocal', f'{t} deux boutons')
        sec.scroll_into_view_if_needed()
        layout(page, t, 'Rubrique')
        capture(page, f'1-eleve-rubrique-{t}')
        # Rien au pointerdown : aucune feuille ne s'ouvre avant le toucher complet
        add_v.dispatch_event('pointerdown')
        page.wait_for_timeout(250)
        R.check(page.locator('.ios-dialog, .sheet-root').count() == 0, f'{t} pointerdown : rien ne s\'ouvre')
        # Vidéo : Filmer → aperçu → Joindre
        add_v.click()
        page.wait_for_selector('.ios-dialog')
        R.check('60 secondes' in page.inner_text('.ios-dialog'), f'{t} feuille vidéo : la limite dite')
        # Le module choisit puis réencode : « Préparation de la vidéo… » dit avant l'appel (bouton occupé, annonce)
        page.evaluate('__fakeMedia.hold = true')
        tap_dialog(page, 'Filmer')
        page.wait_for_selector('[data-action="ckm-video"][aria-busy="true"]')
        R.check('Préparation de la vidéo' in page.inner_text('[data-action="ckm-video"]') and page.locator('[data-action="ckm-voice"][disabled]').count() == 1,
                f'{t} préparation : bouton occupé, l\'autre en attente')
        capture(page, f'1b-eleve-preparation-{t}')
        page.evaluate('__fakeMedia.hold = false; __fakeMedia.release()')
        page.wait_for_selector('.sheet .ckm-player')
        settle(page)
        R.check(page.evaluate("() => __fakeMedia.calls[0][1].source") == 'camera' and page.evaluate("() => __fakeMedia.calls[0][1].maxSeconds") == 60, f'{t} module : caméra, 60 s')
        foot = page.inner_text('.sheet')
        R.check('seul alex' in foot and 'localisation' in foot and 'retirer' in foot, f'{t} aperçu : qui verra, sans lieu, retrait ({foot[:80]!r})')
        layout(page, t, 'Aperçu vidéo', '.sheet')
        capture(page, f'2-eleve-apercu-video-{t}')
        page.click('[data-ckmp="join"]')
        page.wait_for_function("() => __sb.md.media.some(m => m.kind === 'video' && m.state === 'ready')", timeout=15000)
        settle(page)
        d = decrypted(page, 'video')
        R.check(d and d['ok'] and d['free'] and not d['loc'], f'{t} vidéo : rouverte par la clé du coach, sans le lieu ({d})')
        R.check(d and not d['ctClear'], f'{t} vidéo : le serveur ne garde que du chiffré')
        R.check(d and d['size'] == len(FILES['mp4']), f'{t} vidéo : même taille (métadonnées neutralisées, rien de décalé)')
        R.check(page.evaluate("() => __fakeMedia.discarded.includes('/tmp/mdlf-media/v1.mp4')"), f'{t} vidéo : fichier temporaire effacé')
        R.check('Vidéo jointe' in toast(page), f'{t} toast « Vidéo jointe au bilan »')
        R.check(page.locator('.ckm-group .ckm-row').count() == 1 and '0:02' in page.inner_text('.ckm-group'), f'{t} ligne « Vidéo · 0:02 »')
        # Vocal : toucher pour enregistrer, niveau, arrêter, réécouter, Refaire, Joindre
        page.locator('[data-action="ckm-voice"]').click()
        page.wait_for_selector('.sheet .ckmv[data-phase="idle"]')
        R.check('Touche pour enregistrer' in page.inner_text('.ckmv'), f'{t} vocal : consigne')
        page.click('[data-ckmv="rec"]')
        page.wait_for_selector('.ckmv[data-phase="rec"]')
        for x in (0.2, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.3, 0.6, 0.8):
            page.evaluate('x => __fakeMedia.level(x)', x)
        page.clock.run_for(2500)
        settle(page)
        R.check(page.get_attribute('[data-ckmv="rec"]', 'aria-label') == "Arrêter l'enregistrement", f'{t} vocal : bouton « Arrêter »')
        R.check(page.locator('.ckmv__bar[data-h="8"]').count() >= 1, f'{t} vocal : niveau du micro affiché')
        layout(page, t, 'Enregistrement', '.sheet')
        capture(page, f'3-eleve-vocal-enregistre-{t}')
        page.click('[data-ckmv="rec"]')
        page.wait_for_selector('.ckmv[data-phase="done"] .ckm-audio')
        settle(page)
        R.check(page.locator('[data-ckmv="join"]').count() == 1 and page.locator('[data-ckmv="redo"]').count() == 1, f'{t} vocal : Joindre, Refaire')
        layout(page, t, 'Vocal fini', '.sheet')
        capture(page, f'4-eleve-vocal-reecouter-{t}')
        page.click('[data-ckmv="redo"]')
        page.wait_for_selector('.ckmv[data-phase="idle"]')
        R.check(page.evaluate("() => __fakeMedia.discarded.includes('/tmp/mdlf-media/a2.m4a')"), f'{t} Refaire : premier vocal effacé')
        page.click('[data-ckmv="rec"]')
        page.wait_for_selector('.ckmv[data-phase="rec"]')
        page.click('[data-ckmv="rec"]')
        page.wait_for_selector('.ckmv[data-phase="done"]')
        page.click('[data-ckmv="join"]')
        page.wait_for_function("() => __sb.md.media.some(m => m.kind === 'voice' && m.state === 'ready')", timeout=15000)
        settle(page)
        a = decrypted(page, 'voice')
        R.check(a and a['ok'] and a['free'] and not a['loc'] and a['dur'] == 3000, f'{t} vocal : rouvert par le coach, sans le lieu, 3 s ({a})')
        R.check(page.locator('[data-action="ckm-voice"]').count() == 0, f'{t} 1 vocal par bilan : plus de bouton')
        R.check(page.locator('[data-action="ckm-video"]').count() == 1, f'{t} 2 vidéos par bilan : encore une')
        page.locator('.ckm-group').scroll_into_view_if_needed()
        layout(page, t, 'Rubrique remplie')
        capture(page, f'5-eleve-rubrique-jointe-{t}')
        # Le coach ne voit rien avant l'envoi du bilan
        R.check(page.evaluate("([ax, me]) => __sb.extraRpc.coach_checkin_media(ax, { student: me }).media.length", [ids['alex'], ids['lea']]) == 0, f'{t} coach : rien avant l\'envoi')
        # Envoi du bilan
        page.fill('.ck-item--number input', '62,4')
        page.click('.ck-view button.ck-send')
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Envoyer à alex')
        page.wait_for_selector('.ck-view--done')
        settle(page)
        R.check(page.evaluate("([ax, me]) => __sb.extraRpc.coach_checkin_media(ax, { student: me }).media.length", [ids['alex'], ids['lea']]) == 2, f'{t} coach : vidéo et vocal visibles après l\'envoi')
        done = page.inner_text('.ck-view--done')
        R.check('Joint au bilan' in done and page.locator('.ck-view--done .ckm-row').count() == 2, f'{t} envoyé : « Joint au bilan », 2 lignes')
        page.locator('.ck-view--done .ckm-row').first.scroll_into_view_if_needed()
        capture(page, f'6-eleve-envoye-{t}')
        # Mon coach › Vidéos et vocaux
        page.evaluate("navigate('ckm-mine')")
        page.wait_for_selector('.ckm-mine-view .ckm-row')
        settle(page)
        R.check(page.locator('.ckm-mine-view .ckm-row').count() == 2, f'{t} Mon coach › Vidéos et vocaux : la vidéo et le vocal')
        layout(page, t, 'Mon coach', '.ckm-mine-view')
        capture(page, f'7-eleve-mon-coach-{t}')
        page.evaluate("id => navigate(makeRoute('checkin', id))", ids['req'])
        page.wait_for_selector('.ck-view--done')
        settle(page)
        # Le coach supprime la vidéo : l'élève le voit dans son bilan (une ligne, sans le fichier)
        page.evaluate("([ax, me]) => { const m = __sb.md.media.find(x => x.kind === 'video'); __sb.extraRpc.coach_media_hide(ax, { media: m.id }); }", [ids['alex'], ids['lea']])
        page.evaluate('ckmRefresh()')
        page.wait_for_selector('.ck-view--done .ckm-row--gone')
        gone = page.inner_text('.ck-view--done .ckm-row--gone')
        R.check('Supprimée par alex' in gone and '0:02' in gone, f'{t} supprimée par le coach : l\'élève est prévenu ({gone!r})')
        page.locator('.ck-view--done .ckm-row--gone').scroll_into_view_if_needed()
        capture(page, f'6b-eleve-supprimee-par-coach-{t}')
        # Retrait du vocal, après l'envoi
        page.locator('.ck-view--done .ckm-row [data-action="ckm-remove"]').last.click()
        page.wait_for_selector('.ios-dialog')
        R.check('Retirer ce message vocal' in page.inner_text('.ios-dialog'), f'{t} retrait : confirmation')
        tap_dialog(page, 'Retirer')
        page.wait_for_function("() => !__sb.md.media.some(m => m.kind === 'voice')")
        R.check(page.evaluate("() => Object.keys(__sb.md.objs).length") == 1, f'{t} retrait : fichier du vocal effacé du compartiment (celui de la vidéo supprimée part à la purge)')
        R.check(page.locator('.ck-view--done .ckm-row [data-action="ckm-remove"]').count() == 0, f'{t} plus rien à retirer')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def t_eleve_age(bench, eng, dev, theme):
    if eng != 'webkit' or dev != 'iPhone 13' or theme != 'light':
        R.skip('âge vérifié une fois (iPhone 13, clair)')
        return
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        student_page(page, theme, adult=False)
        page.locator('[data-action="ckm-video"]').click()
        page.wait_for_selector('.ios-dialog')
        R.check('18 ans ou plus' in page.inner_text('.ios-dialog'), f'{t} sans déclaration : « As-tu 18 ans ou plus ? »')
        tap_dialog(page, 'Non')
        R.check(page.evaluate('__fakeMedia.calls.length') == 0, f'{t} « Non » : le module n\'est pas ouvert')
        # Module occupé (une vidéo déjà en préparation) : dit à part, rien ne part
        page.evaluate("() => { __sb.co.adults[__sb.meId()] = new Date().toISOString(); __fakeMedia.deny = 'busy'; }")
        page.evaluate('ckmRefresh()')
        settle(page)
        page.locator('[data-action="ckm-video"]').click()
        page.wait_for_selector('.ios-dialog')
        tap_dialog(page, 'Filmer')
        page.wait_for_function("() => [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('déjà en préparation'))")
        R.check(page.locator('[data-action="ckm-video"][aria-busy="true"]').count() == 0, f'{t} occupé : dit à part, bouton rendu')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        student_page(page, theme, band={'lowerBound': 15, 'upperBound': 17})
        R.check(page.locator('.ckm-group, [data-action="ckm-video"]').count() == 0, f'{t} tranche d\'Apple 15-17 ans : rien n\'est proposé')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


COACH_SEED = r"""async ({ files }) => {
  const me = __sb.meId(), lea = __sb.addPerson({ username: 'lea', avatar: '🌿', social: false });
  __sb.makeCoach(me); __sb.link(me, lea, Date.now() - 40 * 86400000);
  await coachRefresh();
  const r = await cphCoachSetup();
  if (!r.ok) throw new Error('setup ' + JSON.stringify(r));
  const key = __sb.co.pkeys[me];
  const req = __sb.ckRequest(me, lea, { name: 'Bilan de la semaine', items: [{ kind: 'energy', type: 'scale' }], sentAt: Date.now() - 86400000 });
  const rid = req.id || req;
  __sb.ckAnswer(rid, { energy: 4 }, Date.now() - 80000000);
  const put = async (kind, b64, durationMs) => {
    const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const clean = mp4Scrub(bytes).bytes, id = crypto.randomUUID();
    const s = await ckmSeal(key.public_key, clean, { id, student: lea, coach: me, keyId: key.key_id, request: rid, kind, durationMs });
    __sb.md.objs[`${lea}/${id}`] = { bytes: s.ct, size: s.ct.length, owner: lea };
    __sb.md.media.push({ id, student: lea, coach: me, request: rid, key_id: key.key_id, kind, duration_ms: durationMs, epk: s.epk, iv: s.iv, state: 'ready', bytes: s.ct.length, created_at: Date.now(), sent_at: new Date(Date.now() - 80000000).toISOString() });
    return { id, size: clean.length };
  };
  const v = await put('video', files.mp4, 2000), a = await put('voice', files.m4a, 3000);
  cphLock('test');
  return { lea, rid, v, a };
}"""


def t_coach_app(bench, eng, dev, theme):
    if eng != 'webkit' or dev != 'iPhone 13':
        R.skip('coach dans l\'app vérifié sur iPhone 13 (WebKit)')
        return
    import base64
    t = tag(dev, theme)
    with bench.frozen_page(NOW, eng, dev, theme) as page:
        page.add_init_script('window.__fakeOpts = %s;' % json.dumps({'oldAccounts': True, 'uidStart': 1}))
        page.add_init_script(FAKE_ACCOUNT)
        page.add_init_script(FAKE_CHECKINS)
        page.add_init_script(FAKE_CHECKIN_MEDIA)
        page.add_init_script(FAKE_VAULT)
        page.route('https://{ota.mdlf.app,mdlf-ota.vercel.app}/**', lambda route: route.abort())
        seed(page, theme, ppl_v2_today_json(now_ms=NOW), extra={'ppl_welcome_seen': '1'})
        settle(page)
        page.evaluate("""async u => { await accountSignInWith('apple', async () => 'add'); await accountSaveProfile({ username: u }); }""", 'alex')
        settle(page)
        s = page.evaluate(COACH_SEED, {'files': {'mp4': base64.b64encode(FILES['mp4']).decode(), 'm4a': base64.b64encode(FILES['m4a']).decode()}})
        page.evaluate('coachRefresh()')
        settle(page)
        page.evaluate("uid => navigate(makeRoute('coach-student', uid))", s['lea'])
        page.wait_for_selector('[data-action="ckm-coach-open"]', timeout=8000)
        settle(page)
        cell = page.inner_text('[data-action="ckm-coach-open"]')
        R.check('Vidéos et vocaux' in cell and '1 vidéo' in cell and '1 vocal' in cell, f'{t} fiche : « Vidéos et vocaux », 1 vidéo, 1 vocal ({cell!r})')
        page.click('[data-action="ckm-coach-open"]')
        page.wait_for_selector('.coach-media-view [data-action="ckm-coach-play"]', timeout=8000)
        settle(page)
        R.check(page.evaluate('__vaultCalls').count('unlock') >= 1, f'{t} ouverture avec Face ID (simulé)')
        R.check(page.locator('[data-action="ckm-coach-play"]').count() == 2, f'{t} deux fichiers, rien de déchiffré d\'avance')
        R.check(page.evaluate('ckmUrls.size') == 0, f'{t} rien de déchiffré avant « Regarder »')
        layout(page, t, 'Coach liste', '.coach-media-view')
        capture(page, f'8-coach-app-liste-{t}')
        page.locator('[data-action="ckm-coach-play"]').first.click()
        page.wait_for_selector('.sheet .ckm-big video')
        settle(page)
        size = page.evaluate("() => __blobOf(document.querySelector('.ckm-big video').src)?.size")
        R.check(size == s['v']['size'], f'{t} vidéo déchiffrée en mémoire ({size} octets)')
        R.check(page.get_attribute('.ckm-big video', 'controlslist') and page.get_attribute('.ckm-big video', 'disablepictureinpicture') is not None, f'{t} lecteur sans téléchargement ni image dans l\'image')
        layout(page, t, 'Coach lecteur', '.sheet')
        capture(page, f'9-coach-app-lecteur-{t}')
        page.click('.sheet__btn--cancel')
        settle(page)
        page.locator('[data-action="ckm-coach-play"]').last.click()
        page.wait_for_selector('.sheet .ckm-big audio')
        settle(page)
        R.check(page.evaluate("() => __blobOf(document.querySelector('.ckm-big audio').src)?.type") == 'audio/mp4', f'{t} vocal déchiffré (audio/mp4)')
        # Verrouiller : clé oubliée, fichiers libérés, feuille fermée
        page.evaluate("cphLock('idle')")
        settle(page)
        R.check(page.locator('.sheet .ckm-big').count() == 0 and page.evaluate('ckmUrls.size') == 0 and not page.evaluate('cphIsOpen()'), f'{t} verrouillé : tout libéré')
        R.check('Verrouillés' in page.inner_text('.coach-media-view'), f'{t} verrouillé : dit à l\'écran')
        R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')


def site_shot(page, target, path):
    """Capture du site. Playwright pose un style le temps d'une capture dans WebKit : les violations de CSP et les
    erreurs nées pendant la capture sont retirées (celles de la page restent comptées), comme tests/test_photos_web.py."""
    n = page.evaluate('(window.__csp || []).length')
    errs = len(page.errors)
    target.screenshot(path=path)
    page.wait_for_timeout(100)
    del page.errors[errs:]
    page.evaluate('n => { if (window.__csp) window.__csp.length = Math.min(window.__csp.length, n); }', n)


SITE_MEDIA = r"""async ({ files }) => {
  const sb = window.__sb, coach = window.__coachId, lea = window.__students[0], rid = window.__leaLast;
  const p = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = bytesToB64(new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey)));
  const keyId = 'cd'.repeat(16);
  sb.co.pkeys[coach] = { key_id: keyId, public_key: pub, wrapped_key: 'A'.repeat(64), wrap_iv: 'A'.repeat(16), created_at: new Date().toISOString() };
  const put = async (kind, b64, durationMs) => {
    const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const clean = mp4Scrub(bytes).bytes, id = crypto.randomUUID();
    const s = await ckmSeal(pub, clean, { id, student: lea, coach, keyId, request: rid, kind, durationMs });
    sb.md.objs[`${lea}/${id}`] = { bytes: s.ct, size: s.ct.length, owner: lea };
    sb.md.media.push({ id, student: lea, coach, request: rid, key_id: keyId, kind, duration_ms: durationMs, epk: s.epk, iv: s.iv, state: 'ready', bytes: s.ct.length, created_at: Date.now(), sent_at: new Date().toISOString() });
    return clean.length;
  };
  const v = await put('video', files.mp4, 2000);
  await put('voice', files.m4a, 3000);
  window.__siteKey = { priv: p.privateKey, pub, keyId };
  return { lea, v };
}"""


def t_site(bench):
    import base64
    from coach_web_fixtures import open_desk
    base = BASE_URL.rstrip('/') + '/coach-web/'
    files = {'mp4': base64.b64encode(FILES['mp4']).decode(), 'm4a': base64.b64encode(FILES['m4a']).decode()}
    for eng, width, theme, touch in (('chromium', 1440, 'dark', False), ('webkit', 820, 'light', True)):
        t = f'site-{eng}-{width}-{theme}'
        browser = bench.browser(eng)
        ctx, page = open_desk(browser, base, width=width, theme=theme, touch=touch, checkins=True, pre=FAKE_CHECKIN_MEDIA)
        try:
            s = page.evaluate(SITE_MEDIA, {'files': files})
            page.evaluate(f"location.hash = '#/eleve/{s['lea']}/bilans'")
            page.wait_for_selector('.rvc', timeout=8000)
            page.wait_for_selector('.md-sec', timeout=8000)
            sec = page.inner_text('.md-sec')
            R.check('Vidéo et vocal' in sec and 'Relier cet ordinateur' in sec, f'{t} sans ordinateur relié : « Relier cet ordinateur » ({sec[:90]!r})')
            # Ordinateur relié (protocole vérifié par tests/test_photos_web.py) : entrée et session posées directement
            page.evaluate("""() => { const k = window.__siteKey, me = window.__coachId, device = crypto.randomUUID();
                ph.entry = { coach: me, device, keyId: k.keyId, coachPub: k.pub, label: 'Test', linkedAt: Date.now() }; deskRender(); }""")
            page.wait_for_selector('.md-sec [data-ph="show"]')
            R.check(page.locator('.md-sec [data-md="play"]').count() == 0, f'{t} relié, photos masquées : rien à lire avant « Afficher »')
            page.evaluate("""() => { const k = window.__siteKey; ph.session = { priv: k.priv, pub: k.pub, keyId: k.keyId, device: ph.entry.device, openedAt: Date.now() }; deskRender(); }""")
            page.wait_for_selector('.md-sec [data-md="play"]')
            R.check(page.locator('.md-sec [data-md="play"]').count() == 2, f'{t} session ouverte : « Regarder », « Écouter »')
            page.locator('.md-sec').scroll_into_view_if_needed()
            shot_dir = os.path.join(SHOTS, 'lot' + LOT)
            os.makedirs(shot_dir, exist_ok=True)
            site_shot(page, page.locator('.md-sec'), os.path.join(shot_dir, f'10-{t}-section.png'))
            page.locator('.md-sec [data-md="play"]').first.click()
            page.wait_for_selector('.md-sec video.md-video')
            size = page.evaluate("() => __blobOf(document.querySelector('.md-sec video').src)?.size")
            R.check(size == s['v'], f'{t} vidéo déchiffrée sur l\'ordinateur ({size} octets)')
            # Un nouveau rendu garde le même lecteur (la lecture continue)
            el = page.evaluate_handle("document.querySelector('.md-sec video')")
            page.evaluate('deskRender()')
            R.check(page.evaluate("e => e === document.querySelector('.md-sec video')", el), f'{t} lecteur gardé d\'un rendu à l\'autre')
            page.locator('.md-sec [data-md="play"]').first.click()
            page.wait_for_selector('.md-sec audio.md-audio')
            page.locator('.md-sec').scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            site_shot(page, page.locator('.md-sec'), os.path.join(shot_dir, f'11-{t}-lecteurs.png'))
            site_shot(page, page, os.path.join(shot_dir, f'12-{t}-page.png'))
            if CAPTURES:
                site_shot(page, page, os.path.join(CAPTURES, f'12-{t}-page.png'))
            # Masquer (session des photos refermée) : fichiers libérés
            page.evaluate("deskPhLock('manual')")
            page.wait_for_selector('.md-sec [data-ph="show"]')
            R.check(page.evaluate('md.urls.size') == 0, f'{t} masqué : fichiers libérés')
            # Liste relue à chaque ouverture du bilan ; erreur réseau dite et réessayable
            page.evaluate("""() => { window.__mdOk = __sb.extraRpc.coach_checkin_media;
                __sb.extraRpc.coach_checkin_media = () => ({ data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } }); }""")
            page.evaluate("location.hash = '#/'")
            page.wait_for_timeout(300)
            page.evaluate(f"location.hash = '#/eleve/{s['lea']}/bilans'")
            page.wait_for_selector('.md-sec [data-md="retry"]', timeout=8000)
            R.check('Réessayer' in page.inner_text('.md-sec'), f'{t} erreur réseau : dite, « Réessayer »')
            page.evaluate('() => { __sb.extraRpc.coach_checkin_media = window.__mdOk; }')
            page.click('.md-sec [data-md="retry"]')
            page.wait_for_selector('.md-sec [data-ph="show"]', timeout=8000)
            R.check(page.locator('.md-sec [data-md="retry"]').count() == 0, f'{t} réessayé : la section revient')
            csp = page.evaluate('window.__csp')
            R.check(not csp, f'{t} aucune violation de la CSP {csp}')
            R.check(not page.errors, f'{t} aucune erreur JS {page.errors}')
        finally:
            ctx.close()


run_main(R, [t_eleve, t_eleve_age, t_coach_app], once=[t_site])
