"""tue : iOS tue l'app juste après un geste de l'utilisateur.

À une étape tirée au hasard (graine fixe, PPL_BUG_PROBA, défaut 12 % par geste) :
  1. on relève ce que l'utilisateur voit et a tapé : champs modifiés (valeur différente de celle écrite par l'app),
     données de l'app en mémoire (`data`) ;
  2. l'app passe en arrière-plan (visibilitychange « hidden », comme iOS), 300 ms, puis le stockage est GELÉ : plus aucune
     écriture ne passe (iOS tue le processus sans prévenir : ni pagehide ni beforeunload ne sauvent quoi que ce soit) ;
  3. la page est rechargée (l'app relancée) et on attend qu'elle soit au repos ;
  4. on compare :
     - chaque saisie relevée doit être revenue (dans un champ, à l'écran, ou gardée dans le stockage pour être reprise) ;
     - aucune clé du stockage ne disparaît au redémarrage et aucun tableau n'y raccourcit ;
     - aucun tableau des données en mémoire juste avant n'est plus court dans ppl_v2 après (changement jamais enregistré).
Variantes : « fond » (défaut) comme ci-dessus ; « brutal » : pas d'arrière-plan, le stockage est gelé tout de suite et la
page rechargée (processus web de WKWebView tué par manque de mémoire pendant que l'app est à l'écran : iOS recharge la
vue sans aucun événement) ; seul ce qui est déjà enregistré au moment du geste survit.
Puis le test s'arrête (FinDuTest) : il ne peut pas continuer, l'écran a changé. Un test ne meurt qu'une fois.

Pages qui ont le faux serveur (window.__sb, tests/fake_account.py : compte connecté, site du coach) : il vit dans la page
et serait remis à zéro par le rechargement (compte disparu, faux positifs garantis). Son état est relevé juste avant la
mort et rendu au chargement suivant (bugs.garder_faux_serveur), comme un vrai serveur qui, lui, n'a pas été tué.
"""
import json
import re

from bugs import (CHAMPS_JS, VISIBILITE_JS, FinDuTest, PiegeBase, ev, garder_faux_serveur, json_ou_rien, repos, retrecis,
                  stockage, tableaux, tableaux_stockage, visibilite)

# Clés et chemins volontairement éphémères (réécrits à chaque démarrage, horodatages…) : complétés par l'essai réel.
CLES_EPHEMERES = (r'^ppl_boot', r'^ppl_last_open', r'^sb-', r'^__')
CHEMINS_EPHEMERES = (r'/(toasts|undo|_tmp)\b',)

APRES_JS = r"""() => {
  const champs = [...document.querySelectorAll('input, textarea, select, [contenteditable=true]')]
    .map(el => el.isContentEditable ? el.innerText : el.value).filter(Boolean);
  return { champs, texte: document.body ? document.body.innerText : '' };
}"""


def norm(v):
    return re.sub(r'\s+', ' ', str(v)).strip().lower()


def formes(v):
    n = norm(v)
    out = {n, n.replace(',', '.'), n.replace('.', ',')}
    try:   # « 80,0 » tapé, 80 gardé
        f = float(n.replace(',', '.'))
        out.add(('%g' % f))
        out.add(('%g' % f).replace('.', ','))
    except ValueError:
        pass
    return out


class Piege(PiegeBase):
    nom = 'tue'
    resume = "iOS tue l'app juste après un geste : saisies et données doivent revenir à la relance"
    proba = 0.12
    variantes = ('fond', 'brutal')

    def preparer_contexte(self, ctx):
        ctx.add_init_script(VISIBILITE_JS)

    def apres_action(self, action):
        m, page = self.m, action.page
        if not m.test['run_main'] or not m.tirage():
            return
        try:
            appli = ev(page, "() => !!document.querySelector('#app > *')")
        except Exception:
            return
        if not appli:
            return
        m.declenches += 1
        # Geste qui jette la saisie exprès (« Ignorer la saisie », « Supprimer le brouillon », « Abandonner ») : rien à
        # retrouver (faux positif du 08/12, t_feuille_saisie)
        jette = re.search(r'Ignorer la saisie|Supprimer le brouillon|Abandonner', str(action.cible or ''), re.I)
        champs = [] if jette else ev(page, CHAMPS_JS)
        memoire = ev(page, "() => { try { return typeof data !== 'undefined' ? JSON.stringify(data) : null; } catch { return null; } }")
        if self.variante == 'fond':
            visibilite(page, 'hidden')
            page.wait_for_timeout(300)
        # Processus tué : plus aucune écriture (les gestionnaires de pagehide du rechargement n'enregistrent rien)
        ev(page, """() => { const non = function () {}; for (const n of ['setItem', 'removeItem', 'clear']) Storage.prototype[n] = non; }""")
        st_mort = stockage(page)
        garder_faux_serveur(page)   # le serveur, lui, n'est pas tué
        page.reload(wait_until='load')
        try:
            page.wait_for_selector('#app > *', timeout=15000)
        except Exception:
            m.signaler(page, "l'app ne redémarre pas après avoir été tuée", page.url)
            raise FinDuTest()
        repos(page, 10000)
        st_apres = stockage(page)
        vu = ev(page, APRES_JS)

        perdues = [k for k in st_mort if k not in st_apres and not any(re.search(e, k) for e in CLES_EPHEMERES)]
        if perdues:
            m.signaler(page, 'clé du stockage effacée au redémarrage', perdues)
        courts = retrecis(tableaux_stockage(st_mort), tableaux_stockage(st_apres), CHEMINS_EPHEMERES)
        if courts:
            m.signaler(page, 'données raccourcies au redémarrage', courts[:6])
        mem = json_ou_rien(memoire)
        if mem is not None and json_ou_rien(st_apres.get('ppl_v2')) is not None:
            jamais = retrecis(tableaux(mem, 'ppl_v2'), tableaux_stockage({'ppl_v2': st_apres['ppl_v2']}), CHEMINS_EPHEMERES)
            if jamais:
                m.signaler(page, 'changement en mémoire jamais enregistré', jamais[:6])

        champs_apres = {norm(x) for x in vu['champs']}
        texte = norm(vu['texte'])
        stock = norm(' '.join(st_apres.values()))
        for c in champs:
            vs = formes(c['valeur'])
            if vs & champs_apres or any(v in texte for v in vs if len(v) > 2):
                continue
            if any(v in stock or json.dumps(v)[1:-1] in stock for v in vs):
                m.signaler(page, 'saisie gardée mais pas remontrée', c, gravite='faible', capture=False)
                continue
            m.signaler(page, 'saisie perdue', c)
        raise FinDuTest()
