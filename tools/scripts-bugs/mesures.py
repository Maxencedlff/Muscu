"""Mesure de la mise en page d'un écran, commune aux pièges « mise_en_page » (tailles d'écran) et « texte » (texte
agrandi) : une seule règle de ce qui déborde, une seule liste de fausses alertes écartées.

mesurer(page, ...) relève l'écran affiché (une fois l'app au repos et les animations finies), en haut puis en bas après
défilement si on le demande, et rend des constats (titre fixe, détail, rectangles à entourer) :
  - la page défile de côté, un élément sort de l'écran à gauche ou à droite (sauf bande qui défile de côté exprès) ;
  - texte coupé net (overflow hidden sans « … » ni limite de lignes), ou coupé de côté par le cadre d'un parent ;
  - texte qui dépasse de sa boîte (bouton, pastille, carte : un fond ou une bordure visibles) ;
  - texte caché sous un autre élément (elementFromPoint au centre de sa partie visible), hors barre fixe ou sticky posée
    au-dessus du contenu, feuille ouverte, élément transparent (liste déroulante posée sur sa ligne, bouton qui couvre
    toute une ligne) ;
  - deux textes de blocs différents qui se chevauchent, ou qui se collent sans espace ;
  - texte écrasé en colonne (moins de 70 px de large, plus de 4 lignes).
Fausses alertes écartées : libellés réservés aux lecteurs d'écran (.sr, clip, clip-path, 1 px), contenu d'un <details>
fermé, lignes masquées par une limite de lignes ou un parent qui coupe (seule la partie visible est mesurée).
signaler(...) entoure en rouge les éléments en faute (calque posé au-dessus de la page le temps de la capture, rien de
l'app n'est modifié) et note un signal par titre.
"""
import re

from bugs import ev, repos

# Vérifications des tests qui doivent tenir à toute taille d'écran et de texte : rien de coupé, rien qui déborde, rien
# qui se chevauche. Les autres (« sur une ligne », hauteur en px, « visible sans défiler »…) sont écrites pour l'écran et
# la taille de texte du test : sous un piège qui les change, elles sont « hors sujet » (Piege.hors_sujet).
TOUTE_TAILLE = re.compile(r'texte coup|aucun texte|déborde|débordement|chevauch|plus large', re.I)

# Titres fixes (le rapport regroupe par titre)
TITRES = {
    'large': 'la page défile de côté',
    'hors': "élément hors de l'écran",
    'net': 'texte coupé net',
    'cadre': 'texte coupé par son cadre',
    'ellipse': 'texte coupé',
    'boite': 'texte qui dépasse de sa boîte',
    'cache': 'texte caché sous un autre élément',
    'chevauche': 'textes qui se chevauchent',
    'colles': 'textes collés sans espace',
    'ecrase': 'texte écrasé en colonne',
}

MESURE_JS = r"""(opt) => {
  opt = opt || {};
  const D = document.documentElement, B = document.body;
  if (!B) return [];
  const W = D.clientWidth || innerWidth, H = innerHeight;
  const out = [], vusJs = new Set();
  const S = new Map();
  const st = e => { let s = S.get(e); if (!s) { s = getComputedStyle(e); S.set(e, s); } return s; };
  const txt = e => (e.getAttribute && e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const nom = e => { const c = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const t = txt(e); return e.tagName.toLowerCase() + c + (t ? ' « ' + t + ' »' : ''); };
  const rect = r => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.right - r.left), h: Math.round(r.bottom - r.top) });
  const ajoute = (cle, e, detail, rects) => {
    const k = cle + '|' + nom(e); if (vusJs.has(k)) return; vusJs.add(k);
    out.push({ cle, nom: nom(e), detail: detail || nom(e), rects: rects.map(rect) });
  };
  // Libellés réservés aux lecteurs d'écran, éléments sans rendu, contenu d'un <details> fermé : rien n'est vu à l'écran
  const SR = '.sr, .sr-text, .sr-only, .visually-hidden';
  // Calques posés exprès au-dessus du contenu : feuilles, dialogues, bulles (muscle touché sur le dessin, infobulle)
  const OVERLAY = '.sheet-root, .sheet, .sheet__backdrop, dialog, [role=dialog], [aria-modal=true], [role=tooltip], .btip';
  const memo = new Map();
  const invisible = e => {
    if (!e || e === B || e === D) return false;
    if (memo.has(e)) return memo.get(e);
    const s = st(e), r = e.getBoundingClientRect(), p = e.parentElement;
    const v = s.display === 'none' || s.visibility !== 'visible' || +s.opacity < 0.05 || e.hidden || e.matches(SR)
      || (s.clip && s.clip !== 'auto') || (s.clipPath && s.clipPath !== 'none')
      || (r.width <= 1 && r.height <= 1 && s.overflow !== 'visible')
      || (p && p.tagName === 'DETAILS' && !p.open && e.tagName !== 'SUMMARY')
      || invisible(p);
    memo.set(e, v); return v;
  };
  // Part visible d'un rectangle : coupée par chaque parent qui ne laisse pas dépasser (lignes cachées d'une limite de lignes,
  // texte défilé hors de sa liste : invisibles, pas un débordement). racine : compter aussi body (overflow-x de l'app)
  const visiblePart = (t, e, racine = true) => { let l = t.left, h = t.top, r = t.right, b = t.bottom;
    for (let x = e; x && x !== D; x = x.parentElement) { if (x === B && !racine) break;
      const s = st(x); if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = x.getBoundingClientRect(); l = Math.max(l, c.left); h = Math.max(h, c.top); r = Math.min(r, c.right); b = Math.min(b, c.bottom); }
    return r - l > 1 && b - h > 1 ? { left: l, top: h, right: r, bottom: b } : null; };
  const fixe = e => { for (let x = e; x && x !== D; x = x.parentElement) if (st(x).position === 'fixed' || st(x).position === 'sticky') return x; return null; };
  const defileCote = e => { for (let x = e && e.parentElement; x && x !== D; x = x.parentElement) {
    const o = st(x).overflowX; if ((o === 'auto' || o === 'scroll') && x.scrollWidth > x.clientWidth + 1) return true; } return false; };
  // Bloc d'un texte : lui-même ou le plus proche parent qui n'est pas « en ligne » (un bouton, une pastille en inline-block sont des boîtes)
  const bloc = e => { let x = e; while (x && x !== B && (st(x).display === 'inline' || st(x).display === 'contents')) x = x.parentElement; return x; };
  const alpha = c => { const m = String(c).match(/[\d.]+/g); return !m ? 0 : m.length < 4 ? 1 : +m[3]; };
  const coupesVoulues = opt.coupesVoulues || '';
  const dans = opt.dans || '';   // tests ciblés : seulement les éléments de cette zone (sélecteur)
  // Le texte n est-il dessiné au point (x, y) ? (un bouton transparent dont le libellé est ailleurs ne cache rien)
  const sous = (n, x, y) => { const q = document.createRange(); q.selectNodeContents(n);
    return [...q.getClientRects()].some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom); };
  // Placé exprès hors du flux (chiffre posé au-dessus de sa barre, pastille sur un coin) : sa boîte ne le contient pas
  const place = (e, jusqua) => { for (let x = e; x && x !== jusqua; x = x.parentElement) if (st(x).position === 'absolute') return true; return false; };
  // Glissé exprès : un parent déplacé de côté par une transformation (ligne balayée pour « Supprimer », tiroir, page en
  // train de changer) ; son contenu sort de son cadre ou de l'écran sans que la mise en page soit fausse
  const glisse = e => { for (let x = e; x && x !== B; x = x.parentElement) { const t = st(x).transform;
    if (t && t !== 'none') { const m = t.match(/matrix(3d)?\(([^)]+)\)/); const v = m ? m[2].split(',').map(Number) : [];
      if (Math.abs(m && m[1] ? v[12] : v[4]) > 1) return true; } } return false; };
  // « … » posés par l'élément ou un parent qui coupe (texte dans un <span> d'une ligne à points de suspension) : voulu
  const points = e => { for (let x = e; x && x !== B; x = x.parentElement) { const sx = st(x);
    if (sx.textOverflow === 'ellipsis' && sx.overflowX !== 'visible') return true; } return false; };
  // Limite de lignes voulue (-webkit-line-clamp) sur l'élément ou un parent proche : les lignes cachées le sont exprès
  const limite = e => { for (let x = e, i = 0; x && x !== B && i < 4; x = x.parentElement, i++) { const sx = st(x);
    if ((sx.webkitLineClamp && sx.webkitLineClamp !== 'none') || sx.display.includes('-webkit-box')) return true; } return false; };
  const emoji = t => /^[\s\p{Extended_Pictographic}\u200d\ufe0f]+$/u.test(t);

  // 1. Page qui défile de côté, élément qui sort de l'écran (le plus haut seulement : son parent tient dans l'écran)
  const hors = [];
  const tous = [...B.querySelectorAll('*')].filter(e => !['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'OPTION', 'BR'].includes(e.tagName)
    && !(e.ownerSVGElement));
  for (const e of tous) {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= H || !(r.right > W + 1 || r.left < -1)) continue;
    if ((dans && !e.closest(dans)) || invisible(e) || st(e).position === 'fixed' || defileCote(e) || glisse(e)) continue;
    const vp = visiblePart(r, e.parentElement, false);   // coupé par une boîte qui tient dans l'écran (bande qui glisse) : pas hors de l'écran
    if (!vp || (vp.right <= W + 1 && vp.left >= -1)) continue;
    const p = e.parentElement, pr = p && p !== B ? p.getBoundingClientRect() : null;
    if (pr && (pr.right > W + 1 || pr.left < -1) && !invisible(p) && st(p).position !== 'fixed') continue;
    hors.push(e);
    ajoute('hors', e, `${nom(e)} (${Math.round(r.left)} → ${Math.round(r.right)} px pour ${W})`, [r]);
  }
  const se = document.scrollingElement || D;
  if (se.scrollWidth > W + 1)
    out.push({ cle: 'large', nom: 'page', detail: `${se.scrollWidth} px pour ${W}` + (hors.length ? ' : ' + hors.slice(0, 3).map(nom).join(', ') : ''),
      rects: hors.slice(0, 6).map(e => rect(e.getBoundingClientRect())) });

  // 2 à 5. Chaque élément qui porte du texte
  const lignes = [];
  const rg = document.createRange();
  for (const e of tous) {
    const noeuds = [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
    if (!noeuds.length) continue;
    const r = e.getBoundingClientRect();
    // Partie affichée seulement (le bas de la page est mesuré après défilement) : chaque constat se voit sur sa capture
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= H || (dans && !e.closest(dans)) || invisible(e)) continue;
    if (coupesVoulues && e.closest(coupesVoulues)) continue;
    const s = st(e);
    // 2. coupé net : le texte dépasse d'une boîte qui le cache, sans « … » ni limite de lignes voulue
    const fs = parseFloat(s.fontSize) || 16, lh = parseFloat(s.lineHeight) || fs * 1.25;
    const coupeX = e.scrollWidth > e.clientWidth + 1 && ['hidden', 'clip'].includes(s.overflowX);
    const coupeY = e.scrollHeight > e.clientHeight + Math.max(2, fs * 0.25) && ['hidden', 'clip'].includes(s.overflowY)
      && !limite(e);
    if (coupeX && s.textOverflow === 'ellipsis') { if (opt.ellipse) ajoute('ellipse', e, nom(e), [r]); }
    else if (coupeX) ajoute('net', e, `${nom(e)} (${e.scrollWidth} px pour ${e.clientWidth}, à droite)`, [r]);
    if (coupeY) ajoute('net', e, `${nom(e)} (${e.scrollHeight} px pour ${e.clientHeight}, en bas)`, [r]);
    // Lignes du texte : rectangle entier et partie visible
    const ls = [];
    for (const n of noeuds) { rg.selectNodeContents(n);
      for (const t0 of rg.getClientRects()) if (t0.width > 1 && t0.height > 1) ls.push({ t0, t: visiblePart(t0, e) }); }
    const vis = ls.filter(l => l.t);
    if (!vis.length) continue;
    const enBande = defileCote(e);
    // 3 bis. coupé de côté par un parent qui cache le dépassement (sans « … » sur l'élément lui-même)
    if (!enBande && !points(e) && !coupeX && !glisse(e)) {
      const c = vis.find(l => l.t0.right > l.t.right + 1 || l.t0.left < l.t.left - 1);
      if (c) ajoute('cadre', e, `${nom(e)} (${Math.round(c.t0.right - c.t0.left)} px, ${Math.round(c.t.right - c.t.left)} visibles)`, [c.t]);
    }
    // 3. dépasse de sa boîte : le plus proche parent (ou lui-même, s'il n'est pas en ligne) qui a un fond ou une bordure
    if (!enBande) for (let x = bloc(e); x && x !== B && x !== D; x = x.parentElement) {
      const sx = st(x);
      if (!(alpha(sx.backgroundColor) > 0.05 || sx.backgroundImage !== 'none' || parseFloat(sx.borderTopWidth) > 0 && parseFloat(sx.borderBottomWidth) > 0)) continue;
      if (place(e, x) || emoji(e.textContent)) break;   // chiffre au-dessus de sa barre, émoji plus grand que son rond : voulu
      const rb = x.getBoundingClientRect();
      // En hauteur, la ligne (line-height) peut dépasser d'une pastille sans que les lettres en sortent : marge d'un quart de corps
      const tv = Math.max(2, (lh - fs) / 2 + fs * 0.15);
      const d = vis.find(l => l.t.right > rb.right + 2 || l.t.left < rb.left - 2 || l.t.bottom > rb.bottom + tv || l.t.top < rb.top - tv);
      if (d) ajoute('boite', e, `${nom(e)} hors de ${nom(x).slice(0, 60)}`, [d.t, rb]);
      break;
    }
    // 4. écrasé en colonne
    const tops = new Set(vis.map(l => Math.round(l.t0.top)));
    if (r.width < 70 && tops.size > 4) ajoute('ecrase', e, `${nom(e)} (${Math.round(r.width)} px de large, ${tops.size} lignes)`, [r]);
    // 5. caché sous un autre élément (centre de la partie visible de ses premières lignes, dans l'écran). Un texte qui
    // laisse passer le toucher (pointer-events: none : toast, bulle d'un graphique) n'est jamais rendu par elementFromPoint,
    // qui voit ce qu'il y a dessous : pas vérifiable ainsi, laissé de côté (faux positifs du premier essai)
    if (s.pointerEvents !== 'none') for (const l of vis.slice(0, 3)) {
      const t = l.t, x = (t.left + t.right) / 2, y = (t.top + t.bottom) / 2;
      if (t.right - t.left < 4 || x < 0 || x > W || y < 0 || y > H) continue;
      const dessus = document.elementFromPoint(x, y);
      if (!dessus || dessus === e || e.contains(dessus) || dessus.contains(e)) continue;
      const f = fixe(dessus); if (f && !f.contains(e)) continue;          // barre fixe ou sticky au-dessus du contenu qui défile : normal
      const od = dessus.closest(OVERLAY); if (od && !od.contains(e)) continue;   // une feuille ouverte couvre l'écran : normal
      // L'élément du dessus peint-il vraiment sur le texte ? (bouton transparent sur toute une ligne, liste déroulante
      // transparente posée sur son libellé : le texte reste lisible)
      let peint = false;
      for (let c = dessus; c && !c.contains(e); c = c.parentElement) {
        const sc = st(c);
        if (+sc.opacity < 0.05) { peint = false; break; }
        if (alpha(sc.backgroundColor) > 0.3 || sc.backgroundImage !== 'none' || ['IMG', 'VIDEO', 'CANVAS', 'svg', 'INPUT', 'TEXTAREA'].includes(c.tagName)
            || [...c.childNodes].some(n => n.nodeType === 3 && n.textContent.trim() && sous(n, x, y))) peint = true;
      }
      if (!peint) continue;
      ajoute('cache', e, `${nom(e)} sous ${nom(dessus).slice(0, 60)}`, [t, dessus.getBoundingClientRect()]);
      break;
    }
    if (lignes.length < 4000) for (const l of vis) if (l.t.bottom > 0 && l.t.top < H) lignes.push({ e, b: bloc(e), c: fixe(e), t: l.t, court: e.textContent.trim().length <= 1 || /^[\s\p{P}\p{S}]*$/u.test(e.textContent) });
  }

  // Collés sans espace : une lettre ou un chiffre de chaque côté (« publicationsUtile ») ; un code coupé en morceaux
  // (« BM5T- » « PRZF- »), un séparateur « · » ou une ponctuation collés : voulu
  const colles = (a, b) => { const [g, d] = a.t.left < b.t.left ? [a, b] : [b, a];
    return /[\p{L}\p{N}]$/u.test(g.e.textContent.trim()) && /^[\p{L}\p{N}]/u.test(d.e.textContent.trim()); };
  // 6. Deux textes de blocs différents qui se chevauchent ou se collent (lignes triées par hauteur : voisines seulement)
  lignes.sort((a, b) => a.t.top - b.t.top);
  for (let i = 0; i < lignes.length; i++) for (let j = i + 1; j < lignes.length && lignes[j].t.top < lignes[i].t.bottom; j++) {
    const a = lignes[i], b = lignes[j];
    if (a.e === b.e || a.b === b.b || a.c !== b.c || a.b.contains(b.b) || b.b.contains(a.b)) continue;
    { const oa = a.e.closest(OVERLAY), ob = b.e.closest(OVERLAY); if (oa !== ob) continue; }   // bulle ou feuille sur le contenu : voulu
    const dx = Math.min(a.t.right, b.t.right) - Math.max(a.t.left, b.t.left), dy = Math.min(a.t.bottom, b.t.bottom) - Math.max(a.t.top, b.t.top);
    const hmin = Math.min(a.t.bottom - a.t.top, b.t.bottom - b.t.top);
    if (dx > 4 && dy > hmin * 0.4) {
      // Le texte du dessous est-il vraiment vu ? (au point de contact, l'élément du dessus est l'un des deux)
      const x = (Math.max(a.t.left, b.t.left) + Math.min(a.t.right, b.t.right)) / 2, y = (Math.max(a.t.top, b.t.top) + Math.min(a.t.bottom, b.t.bottom)) / 2;
      if (x >= 0 && x <= W && y >= 0 && y <= H) { const top = document.elementFromPoint(x, y);
        if (!top || !(a.e.contains(top) || b.e.contains(top) || top.contains(a.e) || top.contains(b.e))) continue; }
      ajoute('chevauche', a.e, `« ${txt(a.e)} » (${nom(a.e).split(' ')[0]}) et « ${txt(b.e)} » (${nom(b.e).split(' ')[0]})`, [a.t, b.t]);
    } else if (dy > hmin * 0.5 && dx > -2 && dx <= 0.5 && !a.court && !b.court && colles(a, b)) {
      ajoute('colles', a.e, `« ${txt(a.e)} » et « ${txt(b.e)} »`, [a.t, b.t]);
    }
  }
  return out.slice(0, 60);
}"""

# Signature de l'écran affiché : le même écran (même adresse, même texte, même taille, même défilement possible) n'est
# mesuré qu'une fois par processus
SIGNATURE_JS = r"""() => {
  const t = (document.body && document.body.innerText || '') + '|' + location.pathname + location.hash + '|' + innerWidth + 'x' + innerHeight
    + '|' + document.documentElement.className + '|' + document.querySelectorAll('.sheet-root, dialog[open]').length;
  let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return String(h);
}"""

# Animations finies (feuille qui glisse, fondu) : une mesure en plein mouvement voit des chevauchements qui n'existent pas
CALME_JS = r"""() => !document.getAnimations || document.getAnimations().every(a => a.playState !== 'running'
  || (a.effect && a.effect.getTiming && a.effect.getTiming().iterations === Infinity))"""

# Défilement jusqu'en bas de la page et de chaque liste qui défile (feuille, colonne), positions gardées pour les rendre
DEFILE_JS = r"""() => {
  const els = [document.scrollingElement || document.documentElement, ...[...document.querySelectorAll('body *')].filter(e => {
    if (e.clientHeight < 100 || e.scrollHeight <= e.clientHeight + 50) return false;
    const o = getComputedStyle(e).overflowY; return o === 'auto' || o === 'scroll'; })];
  window.__mepDefile = els.map(e => [e, e.scrollTop]);
  let bouge = false;
  for (const e of els) { const avant = e.scrollTop; e.scrollTop = e.scrollHeight; if (e.scrollTop !== avant) bouge = true; }
  return bouge;
}"""
RENDS_DEFILE_JS = r"""() => { for (const [e, t] of window.__mepDefile || []) e.scrollTop = t; window.__mepDefile = null; }"""

# Calque rouge au-dessus de la page, le temps de la capture (rien de l'app n'est modifié)
DESSINE_JS = r"""(rects) => {
  const c = document.createElement('div'); c.id = '__mep';
  c.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  for (const r of rects) { const b = document.createElement('div');
    b.style.cssText = `position:absolute;left:${r.x - 2}px;top:${r.y - 2}px;width:${r.w + 4}px;height:${r.h + 4}px;border:2px solid red;box-sizing:border-box`;
    c.appendChild(b); }
  document.documentElement.appendChild(c);
}"""
EFFACE_JS = r"""() => { const c = document.getElementById('__mep'); if (c) c.remove(); }"""


def calme(page, ms=1500):
    """App au repos (IDLE_TRACKER des tests), puis animations finies ; sans jamais échouer."""
    repos(page, 5000)
    try:
        page.wait_for_function(CALME_JS, polling=50, timeout=ms)
    except Exception:
        pass


def signature(page):
    try:
        return ev(page, SIGNATURE_JS)
    except Exception:
        return None


def mesurer(page, ellipse=False, coupes_voulues='', defiler=False):
    """Constats de l'écran affiché : [(cle, nom, detail, rects, en_bas)]. defiler : aussi en bas de la page et de chaque
    liste qui défile (puis défilement rendu tel quel). Rend [] si la page ne répond pas."""
    opts = {'ellipse': ellipse, 'coupesVoulues': coupes_voulues}
    out = []
    try:
        out += [(c['cle'], c['nom'], c['detail'], c['rects'], False) for c in ev(page, MESURE_JS, opts)]
        if defiler and ev(page, DEFILE_JS):
            try:
                calme(page, 800)
                out += [(c['cle'], c['nom'], c['detail'], c['rects'], True) for c in ev(page, MESURE_JS, opts)]
            finally:
                ev(page, RENDS_DEFILE_JS)
    except Exception:
        pass
    return out


def signaler(moteur, page, constats, vus, gravite='moyen'):
    """Un signal par titre et par écran : éléments en faute entourés en rouge sur la capture, nouveaux constats seulement
    (vus : ensemble gardé par le piège). Rend le nombre de constats nouveaux."""
    nouveaux = []
    for c in constats:   # vu en haut puis encore en bas : noté une fois, en haut
        if (c[0], c[1]) not in vus:
            vus.add((c[0], c[1]))
            nouveaux.append(c)
    if not nouveaux:
        return 0
    for bas in (False, True):
        lot = [c for c in nouveaux if c[4] == bas]
        if not lot:
            continue
        try:
            if bas:
                ev(page, DEFILE_JS)
                page.wait_for_timeout(300)
            for cle in dict.fromkeys(c[0] for c in lot):
                du_titre = [c for c in lot if c[0] == cle]
                try:
                    ev(page, DESSINE_JS, [r for c in du_titre for r in c[3]][:40])
                    detail = ' ; '.join(c[2] for c in du_titre[:8]) + (f' ; et {len(du_titre) - 8} autres' if len(du_titre) > 8 else '')
                    moteur.signaler(page, TITRES[cle], ('en bas : ' if bas else '') + detail, gravite=gravite)
                finally:
                    ev(page, EFFACE_JS)
        except Exception:
            pass
        finally:
            if bas:
                try:
                    ev(page, RENDS_DEFILE_JS)
                except Exception:
                    pass
    return len(nouveaux)
