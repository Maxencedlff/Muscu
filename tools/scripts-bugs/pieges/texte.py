"""texte : texte agrandi au maximum courant d'iOS (28 px, type-xl et type-xxl de l'app) sur le plus petit écran (iPhone SE).

Chaque contexte de téléphone (is_mobile) prend l'écran de l'iPhone SE récent (375 × 667) et la racine à 28 px (comme
Réglages › Accessibilité › Taille du texte, que l'app lit par la taille de police de html) ; les autres (site du coach
sur ordinateur) ne sont ni changés ni relevés.
Juste AVANT chaque geste (l'écran que l'utilisateur a sous les yeux quand il agit), et sur le dernier écran du test, le
piège mesure l'écran (une fois l'app au repos) avec la règle commune au piège mise_en_page (mesures.py : texte coupé,
caché, chevauché, collé, écrasé, hors de sa boîte, hors de l'écran, page plus large que l'écran), en comptant aussi
les points de suspension comme un texte coupé.
PPL_BUG_CAPTURES=1 : capture de chaque écran relevé, pour les regarder (clair et sombre). Chaque constat n'est noté
qu'une fois par test. Avant le geste et pas après : les vérifications du test qui suivent un
geste (animation du cœur, fondu) ne doivent pas attendre le relevé du piège (faux positifs de l'essai du 07/12,
t_double_toucher). Un contexte en paysage garde l'écran choisi par le test (t_landscape vérifie la mise en page de
l'iPhone 13 en paysage, pas celle de l'iPhone SE).
"""
import os
import re

from bugs import PiegeBase, ev, repos
from mesures import TOUTE_TAILLE, mesurer, signaler

# Vérifications des tests écrites pour le texte de taille normale (« sur une ligne », « visible sans défiler », hauteur en
# px, « 3 lignes au plus »…) : à 28 px elles échouent sans que l'app ait tort (iOS passe à la ligne, la page défile). Essai
# du 08/12 : 123 « à trier », toutes de ce genre. Classées « hors sujet » (Piege.hors_sujet) ; seules restent à trier
# celles qui vérifient ce qui doit tenir à toute taille de texte : rien de coupé, rien qui déborde de l'écran, rien qui
# se chevauche (les mêmes règles que le piège lui-même).
# … sauf ces vérifications-là, écrites pour la mise en page normale malgré leurs mots (essai du 08/12) : « Demande » et son
# statut « côte à côte » (iOS passe la valeur sous le libellé), chrono de la mini-barre de repos « à gauche de » Passer
# (Passer passe dessous), test_panel_apple qui attend 320 px (1er iPhone SE) quand le piège pose 375
NORMAL_MALGRE_TOUT = re.compile(r'côte à côte|chrono de la barre sans chevauchement|rien ne déborde.{0,30}\(375', re.I)
# Textes coupés voulus à toute taille : barre de la séance en cours (une ligne, comme le mini-lecteur d'iOS ; le titre
# entier est dans la séance, qu'elle ouvre)
COUPES_VOULUES = '.livebar__title, .swipe-del'   # « Supprimer » à demi dévoilé pendant le balayage d'une ligne : voulu

TAILLE = '28px'
# iPhone SE 2e et 3e génération (375 × 667 points), le plus petit iPhone des iOS récents. Le profil « iPhone SE » de
# Playwright est la 1re génération (320 × 568, iOS 15 au plus) : l'essai du 07/12 y trouvait des débordements de
# 8 à 14 px impossibles sur un iPhone que l'app accepte.
SE = {'width': 375, 'height': 667}

# Racine à 28 px dès que le document existe (avant le premier script de l'app, comme iOS qui connaît la taille du texte au
# lancement), puis checkTypeSize() redit à l'app sa taille (classes type-xl, type-xxl). Essai du 07/12 : posée seulement à
# DOMContentLoaded après seed() (page chargée depuis manifest.json), la feuille arrivait après la lecture de la taille par
# l'app : texte à 28 px SANS type-xl, mise en page impossible sur un iPhone (« 32,5 … », « kg par haltère » sur « Reps »).
CSS_JS = r"""(() => {
  let s;
  try { s = new CSSStyleSheet(); s.replaceSync('html { font-size: %s !important; }'); } catch { return; }
  const put = () => { try { if (!document.adoptedStyleSheets.includes(s)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; } catch {} };
  const dire = () => { try { if (typeof checkTypeSize === 'function' && checkTypeSize() && typeof render === 'function') render(); } catch {} };
  put();
  const mo = new MutationObserver(put);
  mo.observe(document, { childList: true, subtree: true });
  addEventListener('DOMContentLoaded', () => { mo.disconnect(); put(); dire(); });
  addEventListener('load', () => { put(); dire(); });
})();""" % TAILLE

# Test qui a changé la taille ou les classes du texte à la main (type-xl retiré pour mesurer la mise en page normale,
# racine remise à 17 px) : état impossible sur un iPhone (l'app pose type-xl d'après la taille), rien à relever.
# Faux positifs de l'essai du 08/12 : filtres de l'Historique, « Nouvelle séance » sous « Annuler », cartes des muscles
# sans type-xl (test_lot5, test_muscles, test_mots_yn2 le retirent)
ETAT_IMPOSSIBLE_JS = r"""() => {
  const h = document.documentElement, fs = parseFloat(getComputedStyle(h).fontSize);
  return typeof checkTypeSize === 'function' && (h.classList.contains('type-xl') !== fs > 17 * 1.3 || h.classList.contains('type-xxl') !== fs > 17 * 1.6);
}"""



class Piege(PiegeBase):
    nom = 'texte'
    resume = 'Texte agrandi (28 px) sur iPhone SE : textes coupés, chevauchements, page trop large'
    proba = 1.0

    def __init__(self, *a):
        super().__init__(*a)
        self.vus = set()

    def debut_test(self):
        self.vus = set()

    def hors_sujet(self, label):
        if TOUTE_TAILLE.search(label) and not NORMAL_MALGRE_TOUT.search(label):
            return ''
        return 'test écrit pour le texte de taille normale'

    def options_contexte(self, opts):
        v = opts.get('viewport') or {}
        if opts.get('is_mobile') and v.get('width', 0) <= v.get('height', 1):   # paysage : l'écran choisi par le test est gardé
            opts['viewport'] = dict(SE)
            opts['screen'] = dict(SE)
        return opts

    def preparer_contexte(self, ctx):
        # Téléphones seulement : la taille du texte d'iOS (Dynamic Type) ; le site du coach sur ordinateur a ses propres
        # tests de grand texte (169 « textes coupés » à 1 440 px et 28 px de racine à l'essai du 08/12, hors sujet)
        if getattr(ctx, '_bug_opts', {}).get('is_mobile'):
            ctx.add_init_script(CSS_JS)

    def avant_action(self, action):
        if self.m.tirage():
            self.relever(action.page)

    def apres_action(self, action):
        # Mode captures (pour regarder, pas pour trier) : aussi l'écran juste après le geste, celui qu'un test quitte
        # sans geste (évaluation, retour) ne serait sinon jamais vu ; le minutage du test n'y compte plus
        if os.environ.get('PPL_BUG_CAPTURES'):
            self.relever(action.page, 'ecran-apres')

    def fin_contexte(self, ctx):
        for page in ctx.pages:
            self.relever(page)

    def relever(self, page, nom='ecran'):
        if not getattr(page.context, '_bug_opts', {}).get('is_mobile'):
            return   # ordinateur (site du coach) : pas de texte agrandi posé, rien à relever
        repos(page, 5000)
        if os.environ.get('PPL_BUG_CAPTURES'):   # voir chaque écran en grand texte (captures/…-ecran-….png), constat ou non
            self.m.capture(page, nom)
        try:
            if ev(page, ETAT_IMPOSSIBLE_JS):
                return
        except Exception:
            return
        # Mesure commune avec le piège mise_en_page (mesures.py), « … » comptés : en texte agrandi, un texte coupé par des
        # points de suspension est un texte qu'on ne lit plus
        constats = mesurer(page, ellipse=True, coupes_voulues=COUPES_VOULUES)
        self.m.declenches += signaler(self.m, page, constats, self.vus)
