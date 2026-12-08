"""Scripts bugs : moteur qui rejoue les tests E2E existants (tests/test_*.py) dans des situations piège.

Activé par PPL_BUG=<piège>[:<variante>] (ex. « tue », « horloge:minuit »), sans toucher aux tests : tests/fixtures.py
l'importe et il s'accroche à Playwright lui-même.
  - Chaque nouveau contexte (Browser.new_context, Browser.new_page) passe par le piège : options (fuseau, écran), scripts
    posés avant l'app (faux réseau, texte agrandi…).
  - Chaque nouvelle page aussi (BrowserContext.new_page : horloge, journal des erreurs JS).
  - Chaque geste de l'utilisateur (clic, toucher, saisie, touche : Page, Locator, ElementHandle) est une « étape » :
    le piège agit avant et après (recharger la page comme iOS qui tue l'app, couper le réseau, retoucher…).
Le moteur écrit un journal d'événements (une ligne JSON par événement) dans $PPL_SCRATCH/scripts-bugs/evenements/ :
  - « signal » : ce que le piège a vu lui-même (saisie perdue, doublon, texte coupé…) ;
  - « echec » : une vérification du test qui échoue (Results.check), avec l'étape et une capture ;
  - « erreur_js » : une erreur JS de la page apparue pendant une étape ;
  - « bilan » : nombre d'étapes et de pièges déclenchés par test.
tools/scripts-bugs/lancer.py lit ces journaux, rejoue sans piège ce qui échoue, et écrit le rapport.

Un piège = un fichier tools/scripts-bugs/pieges/<nom>.py avec une classe Piege (voir README.md et pieges/aucun.py).
PPL_BUG=aucun : moteur actif, aucun piège (les échecs « normaux », pour comparer).
PPL_BUG_GRAINE : graine du hasard (défaut 1) ; le tirage d'un test ne dépend que de la graine et du test
(fichier, nom, appareil, thème) : le même test rejoué avec la même graine retombe sur la même étape.
PPL_BUG_PROBA : probabilité par étape (sinon celle du piège).
"""
import contextlib
import importlib.util
import json
import os
import random
import re
import sys
import threading
import time

ICI = os.path.dirname(os.path.abspath(__file__))
SCRATCH = os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests')
SORTIE = os.path.join(SCRATCH, 'scripts-bugs')


class FinDuTest(BaseException):
    """Le piège a fini son travail et le test ne peut plus continuer (page rechargée au milieu d'un parcours) :
    run_main l'arrête sans le compter en échec. BaseException : un « except Exception » d'un test ne l'avale pas."""


# ─────────────────────────────────────────────────────────────
#  Interface d'un piège
# ─────────────────────────────────────────────────────────────
class Action:
    """Un geste de l'utilisateur : genre (« clic », « saisie », « touche »), méthode Playwright, cible lisible, page,
    et le localisateur quand on peut le retrouver (pour lire la cible avant le geste)."""

    def __init__(self, genre, methode, cible, page, locator=None, args=(), kwargs=None, sur_page=False):
        self.genre, self.methode, self.cible, self.page, self.locator = genre, methode, cible, page, locator
        # Arguments du geste, pour le rejouer ailleurs (piège « deux ») : sur_page = appelé sur Page (args[0] = sélecteur)
        self.args, self.kwargs, self.sur_page = tuple(args), dict(kwargs or {}), sur_page
        self.etape = 0
        self.infos = {}   # carnet libre du piège entre avant_action et apres_action

    def __str__(self):
        return f'{self.methode} {self.cible}'


class PiegeBase:
    """À dériver dans pieges/<nom>.py (classe nommée Piege). Toutes les méthodes sont facultatives."""
    nom = 'base'
    resume = ''
    proba = 0.0            # probabilité par étape par défaut (PPL_BUG_PROBA la remplace)
    variantes = ()         # noms acceptés après « : » (la première est le défaut)

    def __init__(self, moteur, variante):
        self.m = moteur
        self.variante = variante or (self.variantes[0] if self.variantes else '')

    def options_contexte(self, opts):
        """Options de Browser.new_context (dict) : les rendre modifiées (fuseau, taille d'écran…)."""
        return opts

    def preparer_contexte(self, ctx):
        """Contexte créé, aucune page encore : scripts d'initialisation, routes."""

    def preparer_page(self, page):
        """Page créée, pas encore chargée : horloge…"""

    def debut_test(self):
        """Un nouveau test commence (run_main) : remettre l'état du piège à zéro ; le hasard du test est déjà prêt."""

    def horloge(self, t):
        """Instant demandé par le test à page.clock.install (secondes) : le rendre, éventuellement déplacé."""
        return t

    def avant_action(self, action):
        """Juste avant un geste."""

    def apres_action(self, action):
        """Juste après un geste (c'est là que la plupart des pièges agissent). Peut lever FinDuTest."""

    def fin_contexte(self, ctx):
        """Contexte sur le point d'être fermé."""

    def pendant(self):
        """Vrai si le piège est en train d'agir (réseau coupé ou lent) : une vérification qui échoue à ce moment est
        « attendue » (le test vérifie un envoi que l'app fera au retour du réseau), triée à part dans le rapport."""
        return False

    def hors_sujet(self, label):
        """Raison (texte court) si l'échec de cette vérification du test ne dit rien de l'app sous ce piège (test écrit
        pour un autre réglage : texte de taille normale…), sinon '' ; classé « hors sujet » dans le rapport, pas à trier."""
        return ''


# ─────────────────────────────────────────────────────────────
#  Outils communs aux pièges
# ─────────────────────────────────────────────────────────────
def ev(page, js, arg=None):
    """page.evaluate sans la normalisation typographique des tests (valeurs brutes)."""
    from playwright.sync_api import Page
    f = getattr(Page.evaluate, '_raw', Page.evaluate)
    return f(page, js, arg) if arg is not None else f(page, js)


def repos(page, timeout=8000):
    """Attend que l'app soit au repos (IDLE_TRACKER des tests), sans jamais échouer."""
    try:
        page.wait_for_function('tok => !window.__idle || window.__idle.quiet(tok)', arg=time.time(), polling=20, timeout=timeout)
    except Exception:
        pass


def stockage(page):
    """localStorage entier (clé → texte), {} si illisible."""
    try:
        return ev(page, '() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))') or {}
    except Exception:
        return {}


def tableaux(valeur, chemin='', out=None):
    """Chemin → longueur de chaque tableau d'une valeur JSON (dict/list imbriqués)."""
    out = {} if out is None else out
    if isinstance(valeur, list):
        out[chemin or '/'] = len(valeur)
        for i, x in enumerate(valeur):
            tableaux(x, f'{chemin}/{i}', out)
    elif isinstance(valeur, dict):
        for k, x in valeur.items():
            tableaux(x, f'{chemin}/{k}', out)
    return out


def json_ou_rien(texte):
    try:
        return json.loads(texte) if isinstance(texte, str) and texte[:1] in '[{' else None
    except ValueError:
        return None


def tableaux_stockage(st):
    """« clé/chemin » → longueur, pour chaque tableau de chaque valeur JSON du stockage."""
    out = {}
    for k, v in st.items():
        j = json_ou_rien(v)
        if j is not None:
            tableaux(j, k, out)
    return out


def retrecis(avant, apres, ignorer=()):
    """Tableaux plus courts après qu'avant (pertes de données) : [(chemin, avant, après)]. Les chemins absents d'un côté
    ne comptent pas (un tableau qui disparaît avec son parent est déjà compté au parent)."""
    out = []
    for p, n in avant.items():
        if p in apres and apres[p] < n and not any(re.search(i, p) for i in ignorer):
            out.append((p, n, apres[p]))
    # Le tableau le plus haut seulement : /history 12→11 suffit, pas chacun de ses éléments décalés
    out.sort(key=lambda x: x[0].count('/'))
    garde = []
    for p, a, b in out:
        if not any(p.startswith(g + '/') for g, _, _ in garde):
            garde.append((p, a, b))
    return garde


# Champs qui changent d'un appareil ou d'un enregistrement à l'autre sans changer la donnée (identifiants, horodatages) :
# ignorés quand on compare deux éléments par leur contenu (doublons)
VOLATIL = re.compile(r'^(id|uid|_id|key|at|ts|t|date|day|time|when|sid|cid|clientId|created.*|updated.*|start.*|end.*|sent.*|seen.*)$', re.I)


def sans_volatil(v):
    if isinstance(v, dict):
        return {k: sans_volatil(x) for k, x in v.items() if not VOLATIL.match(k)}
    if isinstance(v, list):
        return [sans_volatil(x) for x in v]
    return v


# Visibilité pilotée par le piège : document.visibilityState et document.hidden suivent __bugVis.set('hidden' | 'visible'),
# qui envoie visibilitychange comme iOS quand l'app passe en arrière-plan puis revient. À poser sur le contexte.
VISIBILITE_JS = r"""(() => {
  if (window.__bugVis) return;
  let etat = null;
  const vs = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
  const hd = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  try {
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return etat || vs.get.call(this); } });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return etat ? etat === 'hidden' : hd.get.call(this); } });
  } catch { /* moteur qui refuse : visibilité réelle */ }
  window.__bugVis = { set(v) { etat = v; document.dispatchEvent(new Event('visibilitychange')); if (v === 'visible') etat = null; } };
})();"""


def visibilite(page, etat):
    """Passe la page en arrière-plan (« hidden ») ou la ramène (« visible »)."""
    ev(page, 'v => window.__bugVis && window.__bugVis.set(v)', etat)


# Réseau piloté par le piège, posé sur le contexte avant l'app : window.__bug = { coupe, lent } (lent : délai en ms).
#  - le faux serveur des tests (window.supabase de tests/fake_account.py, ou le vrai supabase-js de l'appli web du coach) :
#    createClient est enrobé ; rpc, from(…) (chaîne de la requête jusqu'à son await), functions.invoke et storage.from(…)
#    attendent le délai, ou répondent comme supabase-js hors ligne (« TypeError: Failed to fetch ») ;
#  - fetch vers une autre origine que la page (le site de l'app n'est jamais coupé : ses fichiers sont déjà là) ;
#  - navigator.onLine et les événements online / offline suivent la coupure.
# Le délai garde l'app « occupée » pour settle() des tests (window.__idle.busy) : le test attend la réponse comme un
# utilisateur patient, au lieu de vérifier trop tôt.
RESEAU_JS = r"""(() => {
  if (window.__bug) return;
  const B = window.__bug = { coupe: false, lent: 0 };
  const onl = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
  try { Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get() { return B.coupe ? false : onl.get.call(this); } }); } catch {}
  B.regler = (coupe, lent) => {
    const avant = B.coupe; B.coupe = !!coupe; B.lent = lent || 0;
    if (avant !== B.coupe) dispatchEvent(new Event(B.coupe ? 'offline' : 'online'));
  };
  // Appels qui s'enchaînent (le suivant part moins de 1,5 s après la fin du précédent : lecture puis écriture, pages
  // d'une liste) : délai divisé par 3 à chaque maillon, 200 ms au moins. Trois délais pleins de 3 s dépassaient le
  // settle() de 10 s des tests (faux positifs de « lent » à l'essai du 07/12) ; une 4G faible ralentit surtout le
  // premier appel (connexion à établir), les suivants réutilisent la connexion.
  B.fin = 0; B.serie = 0;
  const attendre = async () => {
    if (B.lent > 0) {
      const t0 = Date.now();
      B.serie = t0 - B.fin < 1500 ? B.serie + 1 : 0;
      const ms = B.serie ? Math.max(200, Math.round(B.lent / 3 ** B.serie)) : B.lent;
      const I = window.__idle; if (I) I.busy++;
      try { await new Promise(r => setTimeout(r, ms)); } finally { if (I) I.busy--; B.fin = Date.now(); }
    }
    return B.coupe;
  };
  const horsLigne = { data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } };
  const fnHorsLigne = { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function', context: {} } };
  const enrobe = (cible, reponse) => new Proxy(cible, { get(t, p) {
    const v = t[p];
    if (p === 'then' && typeof v === 'function') return (ok, ko) => attendre().then(c => (c ? reponse : t)).then(ok, ko);
    if (typeof v !== 'function') return v;
    return (...a) => { const r = v.apply(t, a); return r && typeof r === 'object' && typeof r.then === 'function' && r !== t ? enrobe(r, reponse) : (r === t ? enrobe(t, reponse) : r); };
  } });
  const client = c => {
    if (!c || c.__bug) return c;
    const rpc = c.rpc && c.rpc.bind(c), from = c.from && c.from.bind(c);
    if (rpc) c.rpc = (...a) => attendre().then(x => (x ? horsLigne : rpc(...a)));
    if (from) c.from = (...a) => enrobe(from(...a), horsLigne);
    if (c.functions && c.functions.invoke) { const inv = c.functions.invoke.bind(c.functions);
      c.functions.invoke = (...a) => attendre().then(x => (x ? fnHorsLigne : inv(...a))); }
    if (c.storage && c.storage.from) { const sf = c.storage.from.bind(c.storage);
      c.storage.from = (...a) => { const b = sf(...a); return new Proxy(b, { get(t, p) { const v = t[p];
        return typeof v === 'function' ? (...x) => attendre().then(k => (k ? horsLigne : v.apply(t, x))) : v; } }); }; }
    c.__bug = true;
    return c;
  };
  let sb;
  const pose = v => { if (v && typeof v.createClient === 'function' && !v.createClient.__bug) { const cc = v.createClient;
    v.createClient = (...a) => client(cc.apply(v, a)); v.createClient.__bug = true; } return v; };
  try { Object.defineProperty(window, 'supabase', { configurable: true, enumerable: true, get: () => sb, set: v => { sb = pose(v); } }); } catch {}
  const f = window.fetch && window.fetch.bind(window);
  if (f) window.fetch = async (u, o) => {
    let ext = false;
    try { ext = new URL(String(u && u.url || u), location.href).origin !== location.origin; } catch {}
    if (ext && await attendre()) throw new TypeError('Failed to fetch');
    return f(u, o);
  };
})();"""


# État du faux serveur des tests (window.__sb, tests/fake_account.py) en JSON : données seulement (fonctions, nœuds et
# références circulaires laissés de côté). Il vit dans la page : un rechargement le remettrait à zéro (compte disparu).
ETAT_SB_JS = r"""() => {
  if (!window.__sb) return null;
  const vus = new WeakSet();
  try {
    return JSON.stringify(window.__sb, (k, v) => {
      if (typeof v === 'function' || (typeof Node !== 'undefined' && v instanceof Node)) return undefined;
      if (v && typeof v === 'object') { if (vus.has(v)) return undefined; vus.add(v); }
      return v;
    });
  } catch { return null; }
}"""

# Rend l'état du faux serveur relevé par ETAT_SB_JS au prochain chargement de la page (à poser par page.add_init_script,
# avec l'état en argument). Les scripts des tests (faux serveur, données de départ) tournent d'abord, puis l'état est
# recopié DANS leurs objets (mêmes références : les fermetures du faux serveur voient l'état rendu ; tableaux remplacés,
# objets fusionnés clé par clé, fonctions gardées). Moment : premier ajout du parseur au document (observateur), qui
# vient après tous les scripts d'initialisation et avant le premier script de l'app ; à défaut, DOMContentLoaded.
# sessionStorage « __bugSb » : une seule fois par onglet, les rechargements suivants gardent l'état vivant.
RESTAURE_SB_JS = r"""(etat => {
  const cle = '__bugSb:' + etat.id;
  try { if (sessionStorage.getItem(cle)) return; } catch {}
  const objet = v => v && typeof v === 'object' && !Array.isArray(v);
  const fusion = (dst, src) => {
    for (const k of Object.keys(src)) {
      const a = dst[k], b = src[k];
      if (typeof a === 'function') continue;
      if (Array.isArray(a) && Array.isArray(b)) { a.length = 0; a.push(...b); }
      else if (objet(a) && objet(b)) fusion(a, b);
      else dst[k] = b;
    }
  };
  let fait = false;
  const rendre = () => {
    if (fait || !window.__sb) return;
    fait = true;
    try { fusion(window.__sb, JSON.parse(etat.json)); } catch (e) { console.warn('scripts bugs : état du faux serveur non rendu', e); }
    try { sessionStorage.setItem(cle, '1'); } catch {}
  };
  const mo = new MutationObserver(() => { mo.disconnect(); rendre(); });
  mo.observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', rendre);
})"""


def garder_faux_serveur(page):
    """Relève l'état du faux serveur et le fait rendre au prochain chargement de la page. Vrai si la page en a un."""
    json_ = ev(page, ETAT_SB_JS)
    if not json_:
        return False
    import uuid
    page.add_init_script(f'{RESTAURE_SB_JS}({json.dumps({"id": uuid.uuid4().hex, "json": json_})});')
    return True


def reseau(page, coupe, lent=0):
    """Coupe ou rétablit le réseau de la page, avec un délai (ms) par appel."""
    ev(page, '([c, l]) => window.__bug && window.__bug.regler(c, l)', [bool(coupe), int(lent)])


# Champs saisis par l'utilisateur et encore à l'écran : valeur différente de celle écrite par l'app (defaultValue), hors
# recherche, mot de passe, fichier, cases, connexion ; identité du champ (id, name, data-*, libellé) pour le retrouver après.
CHAMPS_JS = r"""() => {
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden=true],[inert]'); };
  const out = [];
  for (const el of document.querySelectorAll('input, textarea, [contenteditable=true]')) {
    if (!vis(el)) continue;
    const t = (el.type || '').toLowerCase();
    if (el.matches('input') && ['search', 'password', 'file', 'checkbox', 'radio', 'hidden', 'button', 'submit', 'range', 'color'].includes(t)) continue;
    // Connexion (feuille .auth de l'app, formulaires e-mail et code du site du coach) : adresse retapée en quelques
    // secondes, et un code à usage unique ne doit jamais être gardé (faux positifs du 08/12, tue avec le faux serveur)
    if (el.closest('[role=search], .search, [data-bug-ephemere], .auth, form[data-form="email"], form[data-form="code"]')
        || el.autocomplete === 'one-time-code') continue;
    const v = el.isContentEditable ? el.innerText.trim() : el.value;
    const d = el.isContentEditable ? '' : el.defaultValue;
    if (!v || !String(v).trim() || v === d) continue;
    const data = Object.fromEntries([...el.attributes].filter(a => a.name.startsWith('data-') || ['id', 'name', 'aria-label', 'placeholder'].includes(a.name)).map(a => [a.name, a.value]));
    out.push({ valeur: String(v), id: data });
  }
  return out;
}"""


# ─────────────────────────────────────────────────────────────
#  Moteur
# ─────────────────────────────────────────────────────────────
class Moteur:
    def __init__(self, spec):
        nom, _, variante = spec.partition(':')
        self.nom_piege, self.variante = nom.strip(), variante.strip()
        self.graine = os.environ.get('PPL_BUG_GRAINE', '1')
        self.local = threading.local()
        self.test = {'fichier': os.path.basename(sys.argv[0]), 'test': '?', 'appareil': '', 'theme': '', 'run_main': False}
        self.rng = random.Random(self._cle())
        self.etape = 0
        self.journal = []          # 8 dernières étapes du test (texte)
        self.declenches = 0
        self.fins = 0              # tests arrêtés par FinDuTest
        self.page_courante = None
        self.n_evt = 0
        os.makedirs(os.path.join(SORTIE, 'evenements'), exist_ok=True)
        os.makedirs(os.path.join(SORTIE, 'captures'), exist_ok=True)
        self.fichier_evt = os.path.join(SORTIE, 'evenements', f'{self.test["fichier"][:-3]}-{os.getpid()}.jsonl')
        self.piege = charger_piege(self.nom_piege)(self, self.variante)
        if self.piege.variantes and self.piege.variante not in self.piege.variantes:
            raise SystemExit(f'PPL_BUG={spec} : variante inconnue ; connues : {", ".join(self.piege.variantes)}')
        self.proba = float(os.environ.get('PPL_BUG_PROBA') or self.piege.proba)

    # ── test courant (posé par run_main) ──
    def _cle(self):
        t = self.test
        return f'{self.graine}|{t["fichier"]}|{t["test"]}|{t["appareil"]}|{t["theme"]}'

    def debut_test(self, test, appareil='', theme=''):
        self.fin_test()
        self.test.update(test=test, appareil=appareil, theme=theme, run_main=True)
        self.rng = random.Random(self._cle())
        self.etape, self.journal, self.declenches = 0, [], 0
        self.t0 = time.time()
        self.piege.debut_test()

    def fin_test(self):
        if self.test['test'] != '?' and self.etape:
            self.ecrire('bilan', etapes=self.etape, declenches=self.declenches, duree=round(time.time() - self.t0, 1))

    def tirage(self, p=None):
        """Vrai avec la probabilité p (défaut : celle du piège), tiré dans le hasard du test (rejouable)."""
        return self.rng.random() < (self.proba if p is None else p)

    # ── événements ──
    def ecrire(self, type_, **champs):
        self.n_evt += 1
        evt = {'type': type_, 'piege': self.nom_piege, 'variante': self.piege.variante, 'graine': self.graine,
               **{k: v for k, v in self.test.items() if k != 'run_main'}, 'etape': self.etape,
               'action': self.journal[-1] if self.journal else '', **champs}
        with open(self.fichier_evt, 'a', encoding='utf-8') as fh:
            fh.write(json.dumps(evt, ensure_ascii=False) + '\n')
        return evt

    def capture(self, page, nom):
        if page is None:
            return ''
        chemin = os.path.join(SORTIE, 'captures', re.sub(r'[^\w.-]+', '_', f'{self.test["fichier"][:-3]}-{self.test["test"]}-'
                                                         f'{self.test["appareil"]}-{self.test["theme"]}-{self.etape}-{nom}-{os.getpid()}-{self.n_evt}')[:180] + '.png')
        try:
            with self.hors_piege():
                page.screenshot(path=chemin, timeout=5000)
            return os.path.relpath(chemin, SORTIE)
        except Exception:
            return ''

    def signaler(self, page, titre, details='', gravite='fort', capture=True):
        """Ce que le piège a vu lui-même : titre court (sert à regrouper), détails libres."""
        self.ecrire('signal', titre=titre, details=str(details)[:1500], gravite=gravite,
                    journal=self.journal[-8:], capture=self.capture(page, 'signal') if capture else '')
        print(f'  BUG [{self.nom_piege}] étape {self.etape} ({self.journal[-1] if self.journal else "-"}) : {titre} {str(details)[:300]}', flush=True)

    def echec(self, label):
        """Une vérification du test a échoué (Results.check)."""
        try:
            pendant = bool(self.piege.pendant())
        except Exception:
            pendant = False
        try:
            hors = str(self.piege.hors_sujet(str(label)) or '')
        except Exception:
            hors = ''
        self.ecrire('echec', label=str(label)[:600], journal=self.journal[-8:], pendant=pendant, hors_sujet=hors,
                    capture=self.capture(self.page_courante, 'echec'))

    # ── gestes ──
    @contextlib.contextmanager
    def hors_piege(self):
        """Les gestes faits par le piège lui-même ne sont pas des étapes."""
        old = getattr(self.local, 'dedans', False)
        self.local.dedans = True
        try:
            yield
        finally:
            self.local.dedans = old

    def dedans(self):
        return getattr(self.local, 'dedans', False)

    def geste(self, action, faire):
        self.etape += 1
        action.etape = self.etape
        self.page_courante = action.page
        self.journal.append(f'{self.etape}. {action}')
        self.journal = self.journal[-12:]
        with self.hors_piege():
            try:
                self.piege.avant_action(action)
            except FinDuTest:
                raise
            except Exception as e:
                self.ecrire('erreur_piege', message=f'avant_action : {e}'[:500])
        r = faire()
        with self.hors_piege():
            self._erreurs_js(action.page)
            try:
                self.piege.apres_action(action)
            except FinDuTest:
                self.fins += 1
                raise
            except Exception as e:
                self.ecrire('erreur_piege', message=f'apres_action : {e}'[:500])
        return r

    def _erreurs_js(self, page):
        errs = getattr(page, '_bug_erreurs', None)
        if errs is None:
            return
        vues = getattr(page, '_bug_vues', 0)
        for e in errs[vues:]:
            self.ecrire('erreur_js', message=e[:500], journal=self.journal[-8:])
        page._bug_vues = len(errs)


MOTEUR = None


def charger_piege(nom):
    if not re.fullmatch(r'[a-z0-9_]+', nom or ''):
        raise SystemExit(f'PPL_BUG={nom!r} : nom de piège invalide')
    chemin = os.path.join(ICI, 'pieges', f'{nom}.py')
    if not os.path.exists(chemin):
        connus = sorted(f[:-3] for f in os.listdir(os.path.join(ICI, 'pieges')) if f.endswith('.py') and not f.startswith('_'))
        raise SystemExit(f'PPL_BUG={nom} : piège inconnu ; connus : {", ".join(connus)}')
    spec = importlib.util.spec_from_file_location(f'piege_{nom}', chemin)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.Piege


# ─────────────────────────────────────────────────────────────
#  Accroches dans Playwright
# ─────────────────────────────────────────────────────────────
GESTES = {
    'clic': ('click', 'dblclick', 'tap', 'check', 'uncheck', 'set_checked', 'select_option', 'drag_to', 'drag_and_drop', 'set_input_files'),
    'saisie': ('fill', 'type', 'press_sequentially', 'clear'),
    'touche': ('press',),
}


def _selecteur(obj, a, k):
    try:
        from playwright.sync_api import Locator
        if isinstance(obj, Locator):
            return obj._impl_obj._selector
    except Exception:
        pass
    return a[0] if a and isinstance(a[0], str) else k.get('selector', '?')


def _accrocher():
    from playwright.sync_api import Page, Locator, ElementHandle, Browser, BrowserContext
    from playwright.sync_api._generated import Clock
    m = MOTEUR

    for cls in (Page, Locator, ElementHandle):
        for genre, noms in GESTES.items():
            for nom in noms:
                f = getattr(cls, nom, None)
                if f is None or getattr(f, '_bug', False):
                    continue

                def enrobe(f=f, cls=cls, genre=genre, nom=nom):
                    def g(self, *a, **k):
                        if m.dedans():
                            return f(self, *a, **k)
                        try:
                            if cls is Page:
                                page, loc = self, None
                                sel = _selecteur(self, a, k)
                                if sel != '?':
                                    loc = self.locator(sel).first
                            elif cls is Locator:
                                page, loc = self.page, self
                            else:
                                page, loc = self.owner_frame().page, None
                        except Exception:
                            return f(self, *a, **k)
                        act = Action(genre, nom, _selecteur(self, a, k), page, loc, a, k, cls is Page) if cls is not ElementHandle \
                            else Action(genre, nom, _selecteur(self, a, k), page, loc)
                        if genre == 'saisie' and a and cls is not Page:
                            act.infos['texte'] = a[0]
                        elif genre == 'saisie' and len(a) > 1:
                            act.infos['texte'] = a[1]
                        return m.geste(act, lambda: f(self, *a, **k))
                    g._bug = True
                    return g
                setattr(cls, nom, enrobe())

    nc = Browser.new_context

    def new_context(self, **opts):
        opts = m.piege.options_contexte(dict(opts))
        ctx = nc(self, **opts)
        ctx._bug_opts, ctx._bug_browser = opts, self
        with m.hors_piege():
            m.piege.preparer_contexte(ctx)
        return ctx
    Browser.new_context = new_context


    def b_new_page(self, **opts):
        ctx = new_context(self, **opts)
        page = ctx.new_page()
        page._bug_ctx_possede = True
        return page
    Browser.new_page = b_new_page

    np_ = BrowserContext.new_page

    def new_page(self):
        page = np_(self)
        page._bug_erreurs = []
        page.on('pageerror', lambda e: page._bug_erreurs.append(str(e)))
        with m.hors_piege():
            m.piege.preparer_page(page)
        return page
    BrowserContext.new_page = new_page

    # Scripts posés avant l'app par les tests (faux serveur, données, réglages) : retenus sur le contexte ou la page, pour
    # monter un second appareil identique (piège « deux »)
    for cls_ in (BrowserContext, Page):
        ais = cls_.add_init_script
        if getattr(ais, '_bug', False):
            continue

        def add_init_script(self, script=None, path=None, ais=ais):
            if not m.dedans():
                self.__dict__.setdefault('_bug_scripts', []).append((script, path))
            return ais(self, script=script, path=path)
        add_init_script._bug = True
        cls_.add_init_script = add_init_script

    cl = BrowserContext.close

    def close(self, *a, **k):
        with m.hors_piege():
            try:
                m.piege.fin_contexte(self)
            except Exception as e:
                m.ecrire('erreur_piege', message=f'fin_contexte : {e}'[:500])
        return cl(self, *a, **k)
    BrowserContext.close = close

    ci = Clock.install

    def install(self, *a, **k):
        t = k.pop('time', a[0] if a else None)
        if t is not None and not m.dedans():
            import datetime
            if isinstance(t, datetime.datetime):
                t = t.timestamp()
            t = m.piege.horloge(t)
        self._bug_t = t   # horloge posée par le test (piège « deux » : second appareil à la même heure)
        return ci(self, time=t) if t is not None else ci(self)
    Clock.install = install


def activer():
    """Appelé par tests/fixtures.py quand PPL_BUG est posé. Rend le moteur."""
    global MOTEUR
    if MOTEUR is None:
        MOTEUR = Moteur(os.environ['PPL_BUG'])
        _accrocher()
        import atexit
        atexit.register(MOTEUR.fin_test)
    return MOTEUR
