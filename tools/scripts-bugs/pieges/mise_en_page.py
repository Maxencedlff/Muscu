"""mise_en_page : rien ne déborde et chaque texte est à sa place, du petit téléphone à l'ordinateur (app et site du coach).

Chaque contexte (app et site du coach) prend l'écran de la variante : se (320 × 568), iphone (390 × 844), android
(412 × 915), ipad (820 × 1180), ordi (1440 × 900) ; un téléphone en paysage garde l'écran choisi par le test
(t_landscape). Le thème vient de PPL_THEMES (le workflow joue clair et sombre). Juste AVANT chaque geste, et sur le
dernier écran du contexte, le piège mesure l'écran affiché, en haut puis en bas après défilement (page et listes qui
défilent), avec la règle commune de mesures.py : page qui défile de côté, élément hors de l'écran, texte coupé net ou
par son cadre, texte qui dépasse de sa boîte, texte caché sous un autre élément, textes qui se chevauchent ou se collent,
texte écrasé en colonne. Les tests passent déjà par chaque écran, sous-onglet et feuille : le piège n'a pas à les ouvrir.
Un même écran (même texte, même adresse, même taille) n'est mesuré qu'une fois par processus, et un même constat n'est
noté qu'une fois ; chaque signal a sa capture, éléments en faute entourés en rouge.
Les points de suspension (text-overflow: ellipsis) et les limites de lignes sont voulus ici ; le piège texte, lui, compte
les « … » comme un texte coupé (texte agrandi).
Polices : le conteneur de la CI n'a ni SF Pro ni Roboto, seulement DejaVu et Lato (tests/ci_conteneur.sh), plus larges
de 10 à 15 % ; un constat à quelques pixels près (minuteur « 13:10 » de la barre de repos à l'essai du 09/12) peut ne
venir que de là. Avant de corriger, rejouer le test en local avec les polices d'Apple (commande « rejouer » du rapport).
"""
from bugs import PiegeBase
from mesures import TOUTE_TAILLE, calme, mesurer, signaler, signature

ECRANS = {
    'se': {'width': 320, 'height': 568},
    'iphone': {'width': 390, 'height': 844},
    'android': {'width': 412, 'height': 915},
    'ipad': {'width': 820, 'height': 1180},
    'ordi': {'width': 1440, 'height': 900},
}
# Textes coupés voulus : barre de la séance en cours (une ligne, comme le mini-lecteur d'iOS ; le titre entier est dans
# la séance, qu'elle ouvre)
COUPES_VOULUES = '.livebar__title, .swipe-del'   # « Supprimer » à demi dévoilé pendant le balayage d'une ligne : voulu


class Piege(PiegeBase):
    nom = 'mise_en_page'
    resume = 'Écran de 320 à 1 440 px : rien ne déborde, aucun texte coupé, caché ou chevauché'
    proba = 1.0
    variantes = tuple(ECRANS)

    def __init__(self, *a):
        super().__init__(*a)
        self.ecrans, self.vus = set(), set()   # pour tout le processus : un écran revu par un autre test n'est pas remesuré

    def hors_sujet(self, label):
        if TOUTE_TAILLE.search(label):
            return ''
        return "test écrit pour son propre écran"

    def options_contexte(self, opts):
        v = opts.get('viewport') or {}
        if opts.get('is_mobile') and v.get('width', 0) > v.get('height', 1):   # paysage : l'écran choisi par le test est gardé
            return opts
        taille = ECRANS[self.variante]
        opts['viewport'], opts['screen'] = dict(taille), dict(taille)
        return opts

    def avant_action(self, action):
        self.relever(action.page)

    def fin_contexte(self, ctx):
        for page in ctx.pages:
            self.relever(page)

    def relever(self, page):
        if page.is_closed():
            return
        calme(page)
        sig = signature(page)
        if sig is None or sig in self.ecrans:
            return
        self.ecrans.add(sig)
        constats = mesurer(page, coupes_voulues=COUPES_VOULUES, defiler=True)
        self.m.declenches += signaler(self.m, page, constats, self.vus)
