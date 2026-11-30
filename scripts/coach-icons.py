#!/usr/bin/env python3
"""Icônes du site du coach installé (coach.mdlf.app, docs/COACH_WEB.md, « Installer sur cet appareil »).

Source unique, jamais redessinée : coach-web/icons/source-1024.png, le logo « chronomètre noir avec un M sur fond
crème » du raccourci MDLF Coach (piste 3 « Amorce » des logos MDLF, identique pixel pour pixel au fichier
MDLF Coach.ico du raccourci) ; coach-web/icons/source-petit-1024.png, sa variante simplifiée pour 16 et 32 px.
Ce script ne fait que réduire ces deux images, et remplir de crème leurs coins transparents quand le système
découpe lui-même l'icône (Android « maskable », Apple) :

  icon-192.png, icon-512.png     icônes « any » du manifeste, coins arrondis transparents (comme le raccourci)
  icon-maskable-512.png          « maskable » : coins remplis de crème ; le chronomètre tient déjà dans la zone
                                 sûre (cercle de 40 % du côté), vérifié ci-dessous
  apple-touch-icon.png (180)     coins remplis de crème (Safari et iOS découpent eux-mêmes)
  favicon-32.png                 onglet du navigateur, depuis la variante « petit »

Déterministe (mêmes entrées, mêmes octets). Dépendance : Pillow.   python3 scripts/coach-icons.py
"""
import math
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'coach-web', 'icons')
CREAM = (242, 233, 216)   # #F2E9D8, le fond du logo


def load(name):
    im = Image.open(os.path.join(DIR, name)).convert('RGBA')
    if im.size != (1024, 1024):
        raise SystemExit(f'{name} : 1024 × 1024 attendu, {im.size}')
    return im


def flat(im):
    out = Image.new('RGBA', im.size, CREAM + (255,))
    out.alpha_composite(im)
    return out.convert('RGB')


def save(im, size, name):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(DIR, name), optimize=True)


def check_safe_zone(im):
    """Tout ce qui n'est pas crème doit tenir dans le cercle de rayon 40 % (zone sûre des icônes maskable)."""
    px, n, r = flat(im).load(), im.size[0], 0.4 * im.size[0]
    for y in range(0, n, 2):
        for x in range(0, n, 2):
            if sum(abs(a - b) for a, b in zip(px[x, y], CREAM)) > 60 and math.hypot(x - n / 2, y - n / 2) > r:
                raise SystemExit(f'Dessin hors de la zone sûre en ({x}, {y}) : icône maskable à revoir')


def main():
    src, small = load('source-1024.png'), load('source-petit-1024.png')
    check_safe_zone(src)
    save(src, 192, 'icon-192.png')
    save(src, 512, 'icon-512.png')
    save(flat(src), 512, 'icon-maskable-512.png')
    save(flat(src), 180, 'apple-touch-icon.png')
    save(small, 32, 'favicon-32.png')
    print('coach-web/icons/ : 192, 512, maskable 512, apple-touch-icon 180, favicon 32')


if __name__ == '__main__':
    main()
