#!/usr/bin/env python3
"""Combien de codes de chaque palier ont été utilisés : lit le rapport d'Apple « Subscription Offer Code
Redemption » (Sales and Trends, quotidien, version 1_0) par l'API App Store Connect. Lecture seule.

    python3 tools/codes-promo/suivi_codes.py --vendeur <numéro de fournisseur>
    python3 tools/codes-promo/suivi_codes.py --depuis 2027-01-10 --jusqu-a 2027-02-10

Le numéro de fournisseur (« Vendor number ») est en haut de App Store Connect › Paiements et rapports
financiers ; on peut aussi l'écrire une fois dans ~/.config/apple/ids.env (APPLE_VENDOR_NUMBER=…).
Apple publie le rapport d'un jour le lendemain ; un jour sans utilisation n'a pas de rapport (404).
Les rapports téléchargés sont gardés dans ~/.config/mdlf/codes/<campagne>/rapports/ (600).

Le rapport ne nomme pas le code utilisé (colonne vide pour les codes à usage unique) : il compte les
utilisations par offre, donc par palier. Procédure et limites : docs/CODES_PROMO.md.
"""
import argparse
import gzip
import json
import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import campagne as C            # noqa: E402
import asc_client as A          # noqa: E402


def chemin_rapport(vendeur, jour):
    return ('/v1/salesReports?filter[frequency]=DAILY&filter[reportType]=SUBSCRIPTION_OFFER_CODE_REDEMPTION'
            f'&filter[reportSubType]=SUMMARY&filter[version]=1_0&filter[vendorNumber]={vendeur}&filter[reportDate]={jour.isoformat()}')


def lire_rapport(texte):
    """TSV d'Apple -> {nom de l'offre: utilisations}. Colonnes lues par leur nom, pas par leur place."""
    lignes = [l for l in texte.splitlines() if l.strip()]
    if not lignes:
        return {}
    tete = [c.strip() for c in lignes[0].split('\t')]
    try:
        i_nom, i_n = tete.index('Offer Reference Name'), tete.index('Redemptions')
    except ValueError:
        raise ValueError(f'rapport inattendu, colonnes : {tete}')
    out = {}
    for l in lignes[1:]:
        c = l.split('\t')
        if len(c) <= max(i_nom, i_n):
            continue
        try:
            n = int(c[i_n].strip() or 0)
        except ValueError:
            continue
        out[c[i_nom].strip()] = out.get(c[i_nom].strip(), 0) + n
    return out


def telecharger(client, vendeur, jour, dossier):
    """Rapport d'un jour, en cache. Rend le TSV ('' si Apple n'en a pas)."""
    f = os.path.join(dossier, f'{jour.isoformat()}.tsv')
    if os.path.exists(f):
        return open(f, encoding='utf-8').read()
    st, brut = client.get_brut(chemin_rapport(vendeur, jour), 'application/a-gzip')
    if st == 404:
        if jour < date.today() - timedelta(days=7):
            A.ecrire_prive(f, '')          # définitif : plus rien n'arrivera pour ce jour
        return ''
    if st != 200:
        raise RuntimeError(f'rapport du {jour} : {st} {brut[:300]!r}')
    texte = gzip.decompress(brut).decode('utf-8') if brut[:2] == b'\x1f\x8b' else brut.decode('utf-8')
    A.ecrire_prive(f, texte)
    return texte


def bilan(utilisations, offres):
    """Par palier (public, remise) : distribuables, utilisés, détail par abonnement. Les noms inconnus à part."""
    connus = {o.nom: o for o in offres}
    paliers = {}
    for o in offres:
        p = paliers.setdefault((o.public, o.pct), {'public': o.public, 'pct': o.pct, 'personnes': o.personnes,
                                                   'utilises': 0, 'detail': {}})
        n = utilisations.get(o.nom, 0)
        p['utilises'] += n
        p['detail'][o.abonnement.court] = n
    autres = {k: v for k, v in utilisations.items() if k not in connus}
    return sorted(paliers.values(), key=lambda p: (p['public'], -p['pct'])), autres


def afficher(paliers, autres, sortie=print):
    sortie('Public | Remise | Utilisés / à distribuer | Détail')
    for p in paliers:
        alerte = '  TROP : plus d\'utilisations que de codes prévus' if p['utilises'] > p['personnes'] else ''
        detail = ', '.join(f'{k} {v}' for k, v in p['detail'].items()) if len(p['detail']) > 1 else ''
        sortie(f"{p['public']} | -{p['pct']} % | {p['utilises']} / {p['personnes']} | {detail}{alerte}")
    for k, v in autres.items():
        sortie(f'(autre offre) {k} : {v}')


def vendeur_par_defaut():
    v = os.environ.get('ASC_VENDOR_NUMBER')
    if v:
        return v
    ids = os.path.expanduser('~/.config/apple/ids.env')
    if os.path.exists(ids):
        for l in open(ids):
            if l.startswith('APPLE_VENDOR_NUMBER='):
                return l.split('=', 1)[1].strip()
    return None


def main(argv=None, client=None, sortie=print, aujourdhui=None):
    ap = argparse.ArgumentParser(description='Utilisation des codes promo par palier (rapport Apple).')
    ap.add_argument('--campagne', default=C.CAMPAGNE)
    ap.add_argument('--vendeur', default=None)
    ap.add_argument('--depuis', type=date.fromisoformat, default=None)
    ap.add_argument('--jusqu-a', dest='jusqua', type=date.fromisoformat, default=None)
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args(argv)
    aujourdhui = aujourdhui or date.today()
    vendeur = a.vendeur or vendeur_par_defaut()
    if not vendeur:
        sortie('Numéro de fournisseur manquant : --vendeur, ou APPLE_VENDOR_NUMBER dans ~/.config/apple/ids.env.')
        return 2
    dossier = A.dossier_prive(a.campagne, 'rapports')
    depuis = a.depuis
    manifeste = os.path.join(A.racine_codes(), a.campagne, 'offres.json')
    if not depuis and os.path.exists(manifeste):
        dates = [v.get('cree_le') for v in json.load(open(manifeste)).values() if v.get('cree_le')]
        depuis = date.fromisoformat(min(dates)) if dates else None
    if not depuis:
        sortie('Date de début inconnue (aucune offre créée par creer_offres.py) : --depuis AAAA-MM-JJ.')
        return 2
    jusqua = a.jusqua or aujourdhui - timedelta(days=1)
    client = client or A.AscReel()
    total, jour = {}, depuis
    while jour <= jusqua:
        for k, v in lire_rapport(telecharger(client, vendeur, jour, dossier)).items():
            total[k] = total.get(k, 0) + v
        jour += timedelta(days=1)
    paliers, autres = bilan(total, C.plan(C.PUBLICS, a.campagne))
    if a.json:
        sortie(json.dumps({'depuis': depuis.isoformat(), 'jusqu_a': jusqua.isoformat(), 'paliers': paliers, 'autres': autres},
                          ensure_ascii=False, indent=1))
    else:
        sortie(f'Codes utilisés du {depuis} au {jusqua} (rapport Apple, un jour de retard) :')
        afficher(paliers, autres, sortie)
    return 0


if __name__ == '__main__':
    sys.exit(main())
