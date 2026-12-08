"""reseau : le réseau se coupe par moments (métro, ascenseur, salle de sport en sous-sol).

Après un geste, avec la probabilité du piège (défaut 15 %), le réseau se coupe pour les 1 à 3 gestes suivants, puis
revient (événements offline puis online, navigator.onLine). Pendant la coupure, le faux serveur et les autres
origines répondent comme supabase-js et fetch hors ligne (bugs.RESEAU_JS) ; le site de l'app reste joignable (ses
fichiers sont déjà chargés, comme dans l'app iOS).

Ce que le piège surveille : les erreurs JS (le moteur les note à chaque geste) et les vérifications des tests qui
échouent seulement avec la coupure. Attendu de l'app : un message clair, rien de perdu, l'envoi refait au retour du
réseau. Un test qui vérifie un envoi juste après le geste échoue aussi quand l'app fait bien son travail (elle
réessaie plus tard) : à trier dans le rapport (rejoué sans piège, l'échec disparaît ; la question est « l'envoi
a-t-il fini par partir ? »).
"""
from bugs import RESEAU_JS, PiegeBase, reseau


class Piege(PiegeBase):
    nom = 'reseau'
    resume = 'Réseau coupé pendant 1 à 3 gestes, puis rétabli'
    proba = 0.15

    def __init__(self, *a):
        super().__init__(*a)
        self.fini_a = -1
        self.reste = 0

    def preparer_contexte(self, ctx):
        ctx.add_init_script(RESEAU_JS)

    def apres_action(self, action):
        page = action.page
        if self.reste:
            self.reste -= 1
            if not self.reste:
                self.fini_a = self.m.etape
                reseau(page, False)
            else:
                reseau(page, True)   # page rechargée entre-temps : la coupure est reposée
            return
        if self.m.tirage():
            self.m.declenches += 1
            self.reste = self.m.rng.randint(1, 3)
            reseau(page, True)

    def pendant(self):
        # Coupure (ou lenteur) en cours, ou finie à ce geste : l'app n'a pas encore eu le temps de renvoyer
        return self.reste > 0 or self.fini_a == self.m.etape

    def fin_contexte(self, ctx):
        self.reste = 0
