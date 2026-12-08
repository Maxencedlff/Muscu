"""texte : texte agrandi au maximum courant d'iOS (28 px, type-xl et type-xxl de l'app) sur le plus petit écran (iPhone SE).

Chaque contexte de téléphone (is_mobile) prend l'écran de l'iPhone SE récent (375 × 667) et la racine à 28 px (comme
Réglages › Accessibilité › Taille du texte, que l'app lit par la taille de police de html) ; les autres (site du coach
sur ordinateur) ne sont ni changés ni relevés.
Juste AVANT chaque geste (l'écran que l'utilisateur a sous les yeux quand il agit), et sur le dernier écran du test, le
piège cherche (une fois l'app au repos) :
  - textes coupés : points de suspension CSS ou ligne sans retour qui déborde (même règle que verif_ui --ux) ;
  - textes qui se chevauchent : deux textes visibles dont les lignes se recouvrent, dans le même calque (pas un
    contenu qui défile sous la barre d'onglets) ;
  - page plus large que l'écran (défilement horizontal).
PPL_BUG_CAPTURES=1 : capture de chaque écran relevé, pour les regarder (clair et sombre). Chaque constat n'est noté
qu'une fois par test. Avant le geste et pas après : les vérifications du test qui suivent un
geste (animation du cœur, fondu) ne doivent pas attendre le relevé du piège (faux positifs de l'essai du 07/12,
t_double_toucher). Un contexte en paysage garde l'écran choisi par le test (t_landscape vérifie la mise en page de
l'iPhone 13 en paysage, pas celle de l'iPhone SE).
"""
import os
import re

from bugs import PiegeBase, ev, repos

# Vérifications des tests écrites pour le texte de taille normale (« sur une ligne », « visible sans défiler », hauteur en
# px, « 3 lignes au plus »…) : à 28 px elles échouent sans que l'app ait tort (iOS passe à la ligne, la page défile). Essai
# du 08/12 : 123 « à trier », toutes de ce genre. Classées « hors sujet » (Piege.hors_sujet) ; seules restent à trier
# celles qui vérifient ce qui doit tenir à toute taille de texte : rien de coupé, rien qui déborde de l'écran, rien qui
# se chevauche (les mêmes règles que le piège lui-même).
TOUTE_TAILLE = re.compile(r'texte coup|aucun texte|déborde|débordement|chevauch|plus large', re.I)
# … sauf ces vérifications-là, écrites pour la mise en page normale malgré leurs mots (essai du 08/12) : « Demande » et son
# statut « côte à côte » (iOS passe la valeur sous le libellé), chrono de la mini-barre de repos « à gauche de » Passer
# (Passer passe dessous), test_panel_apple qui attend 320 px (1er iPhone SE) quand le piège pose 375
NORMAL_MALGRE_TOUT = re.compile(r'côte à côte|chrono de la barre sans chevauchement|rien ne déborde.{0,30}\(375', re.I)
# Textes coupés voulus à toute taille : barre de la séance en cours (une ligne, comme le mini-lecteur d'iOS ; le titre
# entier est dans la séance, qu'elle ouvre)
COUPES_VOULUES = '.livebar__title'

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

CONSTATS_JS = r"""() => {
  const out = [];
  // Test qui a changé la taille ou les classes du texte à la main (type-xl retiré pour mesurer la mise en page normale,
  // racine remise à 17 px) : état impossible sur un iPhone (l'app pose type-xl d'après la taille), rien à relever.
  // Faux positifs de l'essai du 08/12 : filtres de l'Historique, « Nouvelle séance » sous « Annuler », cartes des muscles
  // sans type-xl (test_lot5, test_muscles, test_mots_yn2 le retirent)
  const h = document.documentElement, fs = parseFloat(getComputedStyle(h).fontSize);
  if (typeof checkTypeSize === 'function' && (h.classList.contains('type-xl') !== fs > 17 * 1.3 || h.classList.contains('type-xxl') !== fs > 17 * 1.6)) return out;
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el); if (r.width <= 1 && r.height <= 1 && s.overflow === 'hidden') return false;
    return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 && !el.closest('[aria-hidden=true],[inert]'); };
  const nom = el => (el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''));
  const txt = el => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50);
  const dansEcran = r => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  // 1. Textes coupés
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.childNodes.length || !vis(el)) continue;
    { const d = el.closest('details:not([open])'); if (d && !el.closest('summary')) continue; }
    if (el.matches('__COUPES__')) continue;
    const s = getComputedStyle(el);
    if ((s.textOverflow === 'ellipsis' || (s.overflowX !== 'visible' && s.whiteSpace === 'nowrap')) && el.scrollWidth > el.clientWidth + 1 && txt(el)
        && dansEcran(el.getBoundingClientRect()))
      out.push(['texte coupé', nom(el) + ' « ' + txt(el) + ' »']);
  }
  // 2. Chevauchements : lignes de texte (nœuds texte directs) de deux éléments différents qui se recouvrent
  const calque = el => { for (let n = el; n && n !== document.body; n = n.parentElement) { const p = getComputedStyle(n).position;
    if (p === 'fixed' || p === 'sticky') return n; } return null; };
  const lignes = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    // Texte réservé à VoiceOver (.sr-text, rogné par clip ou clip-path) : jamais vu à l'écran (faux positifs de l'essai)
    const pe = n.parentElement;
    if (!n.textContent.trim() || !pe || !vis(pe) || pe.closest('.sr-text, .sr-only, .visually-hidden')) continue;
    // Contenu d'un <details> fermé : Chromium lui garde des rectangles alors que rien n'est dessiné (faux positifs du
    // 08/12 : lignes envoyées à l'IA sous « Envoyer », « D'où viennent ces chiffres ? », « Ce qui est permis »)
    const fermé = pe.closest('details:not([open])');
    if (fermé && !pe.closest('summary')) continue;
    const ps = getComputedStyle(pe);
    if ((ps.clip && ps.clip !== 'auto') || (ps.clipPath && ps.clipPath !== 'none')) continue;
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (b.width > 2 && b.height > 2 && dansEcran(b)) lignes.push({ el: n.parentElement, b, c: calque(n.parentElement) });
    if (lignes.length > 1500) break;
  }
  // Un texte rogné par lui-même ou un parent qui défile ou coupe (feuille qui défile, ligne à points de suspension) n'est pas vu au
  // point de contact : pas de chevauchement (faux positifs de l'essai : « Autre chose » défilé sous « Annuler »)
  // L'élément lui-même compte : les lignes cachées d'un -webkit-line-clamp gardent leurs rectangles sous la ligne suivante
  // (faux positif du 08/12 : dernier message d'un élève « sur » le nom de l'élève d'en dessous, Coach › Messages)
  const visibleEn = (el, x, y) => { for (let n = el; n && n !== document.body; n = n.parentElement) {
    const s = getComputedStyle(n); if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const q = n.getBoundingClientRect(); if (x < q.left || x > q.right || y < q.top || y > q.bottom) return false; } return true; };
  // Ligne entièrement cachée par un fond opaque posé au-dessus d'elle (pas un de ses parents) : la carte d'une bulle sur la
  // légende du dessin (faux positif du 08/12, Progrès › Muscles travaillés). Un bouton qui ne la couvre qu'en partie compte.
  const opaque = n => { const m = getComputedStyle(n).backgroundColor.match(/[\d.]+/g); return !!m && (m.length < 4 || +m[3] > 0.5); };
  const cache = (l, x, y) => { for (const n of document.elementsFromPoint(x, y)) {
    if (n === l.el || n.contains(l.el)) return false;
    const q = n.getBoundingClientRect();
    if (!l.el.contains(n) && opaque(n) && q.left <= l.b.left && q.right >= l.b.right && q.top <= l.b.top && q.bottom >= l.b.bottom) return true; }
    return false; };
  const vus = new Set();
  for (let i = 0; i < lignes.length; i++) for (let j = i + 1; j < lignes.length; j++) {
    const a = lignes[i], b = lignes[j];
    if (a.el === b.el || a.c !== b.c || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const dx = Math.min(a.b.right, b.b.right) - Math.max(a.b.left, b.b.left), dy = Math.min(a.b.bottom, b.b.bottom) - Math.max(a.b.top, b.b.top);
    if (dx > 4 && dy > Math.min(a.b.height, b.b.height) * 0.4) {
      // Le texte du dessous est-il vraiment visible ? (pas couvert par un fond opaque : élément du dessus au point)
      const x = (Math.max(a.b.left, b.b.left) + Math.min(a.b.right, b.b.right)) / 2, y = (Math.max(a.b.top, b.b.top) + Math.min(a.b.bottom, b.b.bottom)) / 2;
      const top = document.elementFromPoint(x, y);
      if (!top || !(a.el.contains(top) || b.el.contains(top) || top.contains(a.el) || top.contains(b.el))) continue;
      if (!visibleEn(a.el, x, y) || !visibleEn(b.el, x, y)) continue;
      if (cache(a, x, y) || cache(b, x, y)) continue;
      const k = txt(a.el) + '|' + txt(b.el);
      if (vus.has(k)) continue; vus.add(k);
      out.push(['textes qui se chevauchent', '« ' + txt(a.el) + ' » (' + nom(a.el) + ') et « ' + txt(b.el) + ' » (' + nom(b.el) + ')']);
    }
  }
  // 3. Page plus large que l'écran
  const se = document.scrollingElement;
  if (se && se.scrollWidth > innerWidth + 1) {
    // Le coupable nommé dans les détails : le plus haut élément qui dépasse à droite (son parent tient dans l'écran)
    const loin = [...document.body.querySelectorAll('*')].filter(el => { const q = el.getBoundingClientRect(), p = el.parentElement;
      return q.width > 0 && q.right > innerWidth + 1 && !(p && p !== document.body && p.getBoundingClientRect().right > innerWidth + 1); })
      .slice(0, 3).map(el => nom(el) + ' (' + Math.round(el.getBoundingClientRect().right) + ' px) « ' + txt(el).slice(0, 30) + ' »');
    out.push(['page plus large que l\'écran', se.scrollWidth + ' px pour ' + innerWidth + (loin.length ? ' : ' + loin.join(', ') : '')]);
  }
  return out.slice(0, 30);
}"""
CONSTATS_JS = CONSTATS_JS.replace('__COUPES__', COUPES_VOULUES)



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
            constats = ev(page, CONSTATS_JS)
        except Exception:
            return
        for titre, detail in constats:
            if (titre, detail) in self.vus:
                continue
            self.vus.add((titre, detail))
            self.m.declenches += 1
            self.m.signaler(page, titre, detail, gravite='moyen')
