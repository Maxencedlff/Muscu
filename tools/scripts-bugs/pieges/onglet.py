"""onglet : l'app passe en arrière-plan puis revient (appel, notification, autre app), au hasard.

Après un geste, avec la probabilité du piège (défaut 15 %) : visibilitychange « hidden », 0,2 à 2 s (graine fixe),
puis « visible », et l'app au repos. Le test continue ensuite comme si de rien n'était : l'écran, les saisies et les
données doivent être restés les mêmes. Le piège compare le stockage avant et après (aucun tableau raccourci, aucune
clé disparue) et les champs saisis encore à l'écran (aucune saisie effacée) ; le moteur note les erreurs JS.
"""
import re

from bugs import CHAMPS_JS, VISIBILITE_JS, PiegeBase, ev, repos, retrecis, stockage, tableaux_stockage, visibilite

CLES_EPHEMERES = (r'^sb-', r'^__')


class Piege(PiegeBase):
    nom = 'onglet'
    resume = 'App en arrière-plan 0,2 à 2 s puis revenue, au hasard'
    proba = 0.15

    def preparer_contexte(self, ctx):
        ctx.add_init_script(VISIBILITE_JS)

    def apres_action(self, action):
        if not self.m.tirage():
            return
        page = action.page
        # L'app d'abord au repos : juste après « OK » ou « Annuler », la feuille qui se ferme a encore ses champs (faux
        # positifs de l'essai du 07/12 : « saisie effacée » d'une feuille fermée par le test lui-même)
        repos(page, 5000)
        try:
            if not ev(page, '() => !!window.__bugVis'):
                return
            st, champs = stockage(page), ev(page, CHAMPS_JS)
        except Exception:
            return
        self.m.declenches += 1
        visibilite(page, 'hidden')
        page.wait_for_timeout(self.m.rng.randint(200, 2000))
        visibilite(page, 'visible')
        repos(page, 8000)
        st2 = stockage(page)
        perdues = [k for k in st if k not in st2 and not any(re.search(e, k) for e in CLES_EPHEMERES)]
        if perdues:
            self.m.signaler(page, 'clé du stockage effacée au retour au premier plan', perdues)
        courts = retrecis(tableaux_stockage(st), tableaux_stockage(st2))
        if courts:
            self.m.signaler(page, 'données raccourcies au retour au premier plan', courts[:6])
        apres = {c['valeur'] for c in ev(page, CHAMPS_JS)}
        valeurs = ev(page, "() => [...document.querySelectorAll('input, textarea')].map(e => e.value)")
        for c in champs:
            if c['valeur'] not in apres and c['valeur'] not in valeurs:
                self.m.signaler(page, 'saisie effacée au retour au premier plan', c)
