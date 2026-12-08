"""lent : réseau très lent par moments (4G faible) : 2 à 3 s de plus sur chaque appel au serveur.

Après un geste, avec la probabilité du piège (défaut 25 %), chaque appel au faux serveur et aux autres origines
attend 2 à 3 s (tiré au hasard, graine fixe) pendant les 1 à 3 gestes suivants (bugs.RESEAU_JS) ; un appel qui suit le
précédent de moins de 1,5 s attend 3 fois moins à chaque maillon (200 ms au moins) : la connexion est déjà établie, et
trois délais pleins dépassaient le settle() de 10 s des tests (vérifications « à trier » de l'essai du 07/12). L'app reste
« occupée » pour settle() : le test attend la réponse comme un utilisateur patient. Ce qui casse : délais trop courts
dans l'app (« Connexion impossible » alors que la réponse arrive), réponses dans le désordre (la plus ancienne
écrase la plus récente), écran qui change avant la réponse.
"""
from bugs import RESEAU_JS, PiegeBase, ev, reseau


class Piege(PiegeBase):
    nom = 'lent'
    resume = '2 à 3 s de latence sur les appels au serveur, par moments'
    proba = 0.25

    def __init__(self, *a):
        super().__init__(*a)
        self.reste, self.delai = 0, 0

    def preparer_contexte(self, ctx):
        ctx.add_init_script(RESEAU_JS)

    def apres_action(self, action):
        page = action.page
        if self.reste:
            self.reste -= 1
            reseau(page, False, self.delai if self.reste else 0)
            return
        # Seulement où le test sait attendre l'app (window.__idle de settle()) : le site du coach n'a pas ce suivi, ses
        # vérifications juste après un envoi tombaient pendant le délai (faux positifs du 08/12, coach_web_bilans, v4)
        if self.m.tirage() and ev(page, '() => !!window.__idle'):
            self.m.declenches += 1
            self.reste = self.m.rng.randint(1, 3)
            self.delai = self.m.rng.randint(2000, 3000)
            reseau(page, False, self.delai)

    def fin_contexte(self, ctx):
        self.reste = 0
