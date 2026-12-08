"""deux : deux appareils sur le même compte font la même chose au même moment (iPhone et iPad, téléphone et montre).

Une fois par test, à un geste tiré au hasard, sur une page de l'app (pas le site du coach, qui ne garde pas de séances)
connectée au faux serveur (window.__sb avec une session) et qui synchronise (syncNow) :
  1. juste avant le geste, on relève l'appareil A tel qu'il est : stockage, état du faux serveur, adresse ;
  2. A fait son geste ; à partir de là, les séances du compte (table sessions) vivent dans UN serveur partagé, tenu par
     le piège (DEUX_JS : upsert et select du faux client aiguillés vers lui ; il part de ce que le faux serveur de A
     avait : remoteRows et derniers envois) ;
  3. un second appareil B est monté comme A était avant le geste (même contexte, mêmes scripts des tests, même stockage,
     même état du faux serveur, même heure), puis B rejoue le même geste (même méthode, même cible, mêmes arguments) ;
     si l'écran de B ne s'y prête pas (feuille ouverte sur A seulement), B n'a fait que le geste d'avant : c'est
     encore deux appareils qui divergent, le cas est noté dans les détails ;
  4. synchros A, B, A, B (syncNow), puis on compare l'historique (data.history) des deux appareils :
     - perte : une séance attendue (avant le geste, ou ajoutée par A ou B, et jamais supprimée sur le serveur) manque ;
     - résurrection : une séance supprimée sur le serveur (deleted_at reçu) est encore là, ou y est renvoyée vivante ;
     - doublon : un identifiant deux fois, ou plus d'exemplaires d'un même contenu que n'en avaient A et B ensemble ;
     - appareils différents après synchro : pas les mêmes séances, ou pas le même contenu pour une même séance.
Un appareil déconnecté ou vidé après le geste (« Supprimer toutes les données ») ne synchronise plus : il n'est pas
comparé (le compte garde les séances). Puis le test s'arrête (FinDuTest) : A a reçu les changements de B, la suite du test ne vaut plus.

Le profil synchronisé (programmes, plans diète : table profiles) n'est pas partagé ici : chaque appareil garde son faux
serveur pour lui ; seules les séances sont comparées.
"""
import collections
import datetime
import itertools
import json

from bugs import ETAT_SB_JS, RESTAURE_SB_JS, FinDuTest, PiegeBase, ev, repos, sans_volatil, stockage

# Faux client aiguillé vers le serveur partagé (binding __bugDeux) quand window.__bugDeuxOn est vrai : sinon, rien ne
# change (le test garde son faux serveur et ses remoteRows). Posé sur le contexte, avant le faux serveur des tests.
DEUX_JS = r"""(() => {
  if (window.__bugDeuxPose) return;
  window.__bugDeuxPose = true;
  const ecrit = ['upsert', 'insert', 'update'];
  const enrobe = (chaine, q) => new Proxy(chaine, { get(t, p) {
    if (p === 'then') return (ok, ko) => {
      if (!window.__bugDeuxOn || !window.__sb || !window.__sb.session) return t.then(ok, ko);
      if (q.op === 'select') return Promise.resolve(window.__bugDeux('select', null)).then(rows => ({ data: rows, error: null })).then(ok, ko);
      // Écriture : partagée, et gardée aussi dans le faux serveur de la page (__sb.upserted, lu par les tests)
      return Promise.resolve(window.__bugDeux(q.op, q.patch)).then(() => t).then(ok, ko);
    };
    const v = t[p];
    if (typeof v !== 'function') return v;
    return (...a) => { if (ecrit.includes(p)) { q.op = p; q.patch = a[0]; } return enrobe(v.apply(t, a), q); };
  } });
  const client = c => {
    if (!c || c.__bugDeux || typeof c.from !== 'function') return c;
    const from = c.from.bind(c);
    c.from = (table, ...a) => { const r = from(table, ...a); return table === 'sessions' ? enrobe(r, { op: 'select', patch: null }) : r; };
    c.__bugDeux = true;
    return c;
  };
  let sb;
  const pose = v => { if (v && typeof v.createClient === 'function' && !v.createClient.__bugDeux) { const cc = v.createClient;
    v.createClient = (...a) => client(cc.apply(v, a)); v.createClient.__bugDeux = true; } return v; };
  try { Object.defineProperty(window, 'supabase', { configurable: true, enumerable: true, get: () => sb, set: v => { sb = pose(v); } }); } catch {}
})();"""

PRET_JS = "() => !!document.querySelector('#app > *') && !window.__coachId && !!(window.__sb && window.__sb.session) && typeof syncNow === 'function' && typeof data !== 'undefined'"

# Ce que le faux serveur de A a déjà : séances du compte (remoteRows) puis derniers envois (upserted), par identifiant
SERVEUR_A_JS = r"""() => { const m = new Map();
  for (const r of (window.__sb.remoteRows || [])) m.set(r.id, { id: r.id, data: r.data, deleted_at: r.deleted_at || null, updated_at: r.updated_at || null });
  for (const r of (window.__sb.upserted || [])) m.set(r.id, { id: r.id, data: r.data, deleted_at: r.deleted_at || null, updated_at: null });
  return [...m.values()]; }"""

HISTOIRE_JS = "() => JSON.parse(JSON.stringify((data && data.history) || []))"
# Appareil encore relié au compte (un appareil déconnecté ou vidé, « Supprimer toutes les données », ne synchronise plus :
# le compte garde ses séances, rien à comparer pour lui)
CONNECTE_JS = "() => { try { return !!(window.__sb && window.__sb.session && typeof account !== 'undefined' && account.user); } catch { return false; } }"
SYNC_JS = "async () => { try { await syncNow(); return ''; } catch (e) { return String(e && e.message || e); } }"


def contenu(x):
    return json.dumps(sans_volatil(x), sort_keys=True, ensure_ascii=False)


class Piege(PiegeBase):
    nom = 'deux'
    resume = 'Deux appareils sur le même compte font le même geste : ni perte, ni doublon, ni résurrection après synchro'
    proba = 0.15

    def __init__(self, *a):
        super().__init__(*a)
        self.serveur, self.fait = {}, False
        self.supprimes, self.ressuscites = set(), set()
        self.horodatage = itertools.count()

    def debut_test(self):
        self.serveur, self.fait = {}, False
        self.supprimes, self.ressuscites = set(), set()

    # ── serveur partagé (binding appelé par les deux pages) ──
    def _maintenant(self):
        t = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(microseconds=next(self.horodatage))
        return t.isoformat().replace('+00:00', 'Z')

    def _serveur(self, source, op, patch):
        if op == 'select':
            return sorted(self.serveur.values(), key=lambda r: (r['updated_at'] or '', r['id']))
        for r in (patch if isinstance(patch, list) else [patch] if patch else []):
            if isinstance(r, dict) and r.get('id') is not None:
                i = r['id']
                if r.get('deleted_at'):
                    self.supprimes.add(i)
                elif i in self.supprimes:
                    self.ressuscites.add(i)   # supprimée sur le serveur, renvoyée vivante par un appareil
                self.serveur[i] = {'id': i, 'data': r.get('data'), 'deleted_at': r.get('deleted_at'), 'updated_at': self._maintenant()}
        return None

    def preparer_contexte(self, ctx):
        try:
            ctx.expose_binding('__bugDeux', self._serveur)
        except Exception:
            pass
        ctx.add_init_script(DEUX_JS)

    # ── le geste ──
    def avant_action(self, action):
        page = action.page
        if self.fait or not self.m.test['run_main'] or action.locator is None and not action.sur_page:
            return
        try:
            if not ev(page, PRET_JS) or not self.m.tirage():
                return
            action.infos['deux'] = {'st': stockage(page), 'sb': ev(page, ETAT_SB_JS), 'url': page.url,
                                    'heure': ev(page, 'Date.now()'), 'avant': ev(page, HISTOIRE_JS)}
        except Exception:
            return

    def apres_action(self, action):
        av = action.infos.get('deux')
        if not av or not av['sb']:
            return
        self.fait = True
        self.m.declenches += 1
        a = action.page
        repos(a, 8000)
        for r in ev(a, SERVEUR_A_JS) or []:
            self.serveur[r['id']] = {**r, 'updated_at': r['updated_at'] or self._maintenant()}
            if r.get('deleted_at'):
                self.supprimes.add(r['id'])
        ev(a, '() => { window.__bugDeuxOn = true; }')
        ctx_a = a.context
        ctx_b = ctx_a._bug_browser.new_context(**ctx_a._bug_opts)
        try:
            for script, path in ctx_a.__dict__.get('_bug_scripts', []):
                ctx_b.add_init_script(script=script, path=path)
            b = ctx_b.new_page()
            for script, path in a.__dict__.get('_bug_scripts', []):
                b.add_init_script(script=script, path=path)
            if getattr(a.clock, '_bug_t', None) is not None:
                b.clock.install(time=av['heure'] / 1000)
            b.add_init_script("""(st => { try { if (sessionStorage.getItem('__bugDeuxSt')) return;
                for (const k of Object.keys(localStorage)) localStorage.removeItem(k);
                for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v);
                sessionStorage.setItem('__bugDeuxSt', '1'); } catch {} })(%s); window.__bugDeuxOn = true;""" % json.dumps(av['st']))
            b.add_init_script(f'{RESTAURE_SB_JS}({json.dumps({"id": "deux", "json": av["sb"]})});')
            b.goto(av['url'], wait_until='load')
            b.wait_for_selector('#app > *', timeout=15000)
            repos(b, 10000)
            rejoue = self._rejouer(action, b)
            repos(b, 8000)
            post_a, post_b = ev(a, HISTOIRE_JS), ev(b, HISTOIRE_JS)
            connecte = {'A': bool(ev(a, CONNECTE_JS)), 'B': bool(ev(b, CONNECTE_JS))}
            erreurs = []
            for p in (a, b, a, b):
                e = ev(p, SYNC_JS)
                if e:
                    erreurs.append(e[:120])
                repos(p, 8000)
            fin_a, fin_b = ev(a, HISTOIRE_JS), ev(b, HISTOIRE_JS)
            self._comparer(a, av['avant'], post_a, post_b, fin_a, fin_b, connecte,
                           f"geste rejoué sur B : {'oui' if rejoue else 'non (' + str(action) + ')'}" + (f" ; synchro : {erreurs[:2]}" if erreurs else ''))
        finally:
            try:
                ctx_b.close()
            except Exception:
                pass
        raise FinDuTest()

    def _rejouer(self, action, b):
        k = dict(action.kwargs)
        if action.methode in ('click', 'dblclick', 'tap', 'fill', 'type', 'press', 'check', 'uncheck', 'set_checked', 'select_option', 'press_sequentially', 'clear'):
            k['timeout'] = 5000
        try:
            if action.sur_page:
                getattr(b, action.methode)(*action.args, **k)
            else:
                getattr(b.locator(action.cible), action.methode)(*action.args, **k)
            return True
        except Exception:
            return False

    def _comparer(self, page, avant, post_a, post_b, fin_a, fin_b, connecte, contexte):
        """Séances attendues : celles d'avant le geste et celles ajoutées par A ou B, moins celles SUPPRIMÉES SUR LE SERVEUR
        (deleted_at reçu). Une séance qui manque seulement sur un appareil vidé ou déconnecté n'est pas supprimée : le
        compte la garde (« Supprimer toutes les données » efface l'appareil, pas le compte : faux positif du 08/12)."""
        ids = lambda h: [x.get('id') for x in h if isinstance(x, dict)]
        pre, ia, ib = set(ids(avant)), set(ids(post_a)), set(ids(post_b))
        suppr = set(self.supprimes)
        attendu = (pre | (ia if connecte['A'] else set()) | (ib if connecte['B'] else set())) - suppr
        m = self.m
        if self.ressuscites:
            m.signaler(page, 'résurrection après synchro entre deux appareils', f'serveur : séance supprimée renvoyée vivante {sorted(map(str, self.ressuscites))[:6]} ; {contexte}')
        finales = {}
        for nom, post, fin in (('A', post_a, fin_a), ('B', post_b, fin_b)):
            if not connecte[nom]:
                continue
            f = ids(fin)
            finales[nom] = fin
            if attendu - set(f):
                m.signaler(page, 'perte après synchro entre deux appareils', f'appareil {nom} : {sorted(map(str, attendu - set(f)))[:6]} ; {contexte}')
            if suppr & set(f):
                m.signaler(page, 'résurrection après synchro entre deux appareils', f'appareil {nom}, supprimée sur le serveur et encore là : {sorted(map(str, suppr & set(f)))[:6]} ; {contexte}')
            deux_fois = [i for i, n in collections.Counter(f).items() if n > 1]
            if deux_fois:
                m.signaler(page, 'doublon après synchro entre deux appareils', f'appareil {nom}, même identifiant : {deux_fois[:6]} ; {contexte}')
                continue
            # Contenus : pas plus d'exemplaires qu'avant la synchro (chaque séance comptée une fois, A puis B)
            par_id = {}
            for x in (post_a if connecte['A'] else []) + (post_b if connecte['B'] else []) + list(avant):
                par_id.setdefault(x.get('id'), x)
            attendus = [par_id[i] for i in attendu if i in par_id]
            trop = collections.Counter(contenu(x) for x in fin) - collections.Counter(contenu(x) for x in attendus)
            if trop:
                m.signaler(page, 'doublon après synchro entre deux appareils', f'appareil {nom}, même séance sous deux identifiants : {list(trop)[0][:200]} ; {contexte}')
        if len(finales) == 2:
            fa, fb = set(ids(finales['A'])), set(ids(finales['B']))
            if fa != fb:
                m.signaler(page, 'appareils différents après synchro', f'A seul : {sorted(map(str, fa - fb))[:4]}, B seul : {sorted(map(str, fb - fa))[:4]} ; {contexte}', gravite='moyen')
            else:
                ca = {x.get('id'): contenu(x) for x in finales['A']}
                diff = [i for i, x in ((x.get('id'), contenu(x)) for x in finales['B']) if ca.get(i) != x]
                if diff:
                    m.signaler(page, 'appareils différents après synchro', f'même séance, contenu différent : {diff[:4]} ; {contexte}', gravite='moyen')
