#!/usr/bin/env python3
"""Crée les offres de codes du lancement dans App Store Connect et génère leurs codes à usage unique.

À BLANC PAR DÉFAUT : lit App Store Connect (GET seulement) pour calculer les prix exacts, et liste ce qui
serait créé. Rien n'est écrit chez Apple ni sur le disque sans --pour-de-vrai (et une confirmation tapée).

    python3 tools/codes-promo/creer_offres.py                 # à blanc, prix lus chez Apple
    python3 tools/codes-promo/creer_offres.py --hors-ligne    # à blanc, sans réseau (prix visés seulement)
    python3 tools/codes-promo/creer_offres.py --public coach  # un seul public
    python3 tools/codes-promo/creer_offres.py --pour-de-vrai  # LE JOUR DU LANCEMENT, avec Maxence
    python3 tools/codes-promo/creer_offres.py --pour-de-vrai --sandbox   # 10 codes bac à sable par offre

Re-lançable sans risque : une offre déjà créée (même nom, active) est reprise, un lot déjà généré n'est
pas refait. Les codes vont dans ~/.config/mdlf/codes/<campagne>/ en 600. Procédure : docs/CODES_PROMO.md.
"""
import argparse
import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import campagne as C            # noqa: E402
import asc_client as A          # noqa: E402


# ── Lecture (GET seulement, à blanc comme pour de vrai) ──

def lire_essai(client, ab):
    """Durée de l'essai gratuit de lancement, pays par pays : {territoire: mois}."""
    data, _ = A.tout_lire(client, f'/v1/subscriptions/{ab.asc_id}/introductoryOffers?include=territory&limit=50')
    out = {}
    for d in data:
        a = d['attributes']
        t = (d.get('relationships', {}).get('territory', {}).get('data') or {}).get('id')
        if a.get('offerMode') == 'FREE_TRIAL' and not a.get('endDate') and t:
            out[t] = C.DUREE_MOIS.get(a.get('duration'))
    return out


def lire_prix_base(client, ab, aujourdhui):
    """Prix en cours par pays : {territoire: '6.49'} (le plus récent déjà commencé)."""
    data, inclus = A.tout_lire(client, f'/v1/subscriptions/{ab.asc_id}/prices?include=subscriptionPricePoint,territory&limit=200')
    points = {i['id']: i['attributes']['customerPrice'] for i in inclus if i['type'] == 'subscriptionPricePoints'}
    choisi = {}
    for d in data:
        a, r = d['attributes'], d['relationships']
        debut = a.get('startDate') or '0000-00-00'
        if debut > aujourdhui.isoformat():
            continue
        t = r['territory']['data']['id']
        pp = r['subscriptionPricePoint']['data']['id']
        if t in C.TERRITOIRES and pp in points and (t not in choisi or debut > choisi[t][0]):
            choisi[t] = (debut, points[pp])
    return {t: v[1] for t, v in choisi.items()}


def lire_points(client, ab, territoire):
    data, _ = A.tout_lire(client, f'/v1/subscriptions/{ab.asc_id}/pricePoints?filter[territory]={territoire}&limit=200')
    return [(d['attributes']['customerPrice'], d['id']) for d in data]


def lire_offres(client, ab):
    """Offres de codes déjà là : {nom: attributs + id}."""
    data, _ = A.tout_lire(client, f'/v1/subscriptions/{ab.asc_id}/offerCodes?limit=200')
    return {d['attributes']['name']: {**d['attributes'], 'id': d['id']} for d in data}


def preparer(client, offres, aujourdhui, publics):
    """Complète les prix et rend (alertes bloquantes, offres déjà là par nom)."""
    alertes, deja, bases, points = [], {}, {}, {}
    essai_attendu = {ab.asc_id: p.essai_mois for p in publics for ab in p.abonnements}
    for o in offres:
        ab = o.abonnement
        if ab.asc_id not in bases:
            essai = lire_essai(client, ab)
            for t in C.TERRITOIRES:
                if essai.get(t) != essai_attendu[ab.asc_id]:
                    alertes.append(f'{ab.product_id} {t} : essai de {essai.get(t)} mois chez Apple, la grille en suppose {essai_attendu[ab.asc_id]}')
            deja.update(lire_offres(client, ab))
            bases[ab.asc_id] = lire_prix_base(client, ab, aujourdhui)
        for t in C.TERRITOIRES:
            if o.mode == 'FREE_TRIAL':
                o.prix[t] = {'prix': '0'}
                continue
            b = bases[ab.asc_id].get(t)
            if not b:
                alertes.append(f'{ab.product_id} {t} : pas de prix en cours')
                continue
            if (ab.asc_id, t) not in points:
                points[(ab.asc_id, t)] = lire_points(client, ab, t)
            choix = C.choisir_point(points[(ab.asc_id, t)], b, o.pct)
            if not choix:
                alertes.append(f'{o.nom} {t} : aucun prix Apple sous {C.prix_cible(b, o.pct)}')
                continue
            o.prix[t] = {'base': b, 'cible': str(C.prix_cible(b, o.pct)), 'prix': choix[0], 'point': choix[1],
                         'reel': C.remise_reelle(b, choix[0])}
    return alertes, deja


# ── Écriture (seulement --pour-de-vrai) ──────────────────

def executer(client, offres, deja, fin, campagne, sandbox=False, journal=print):
    dossier = A.dossier_prive(campagne)
    manifeste_chemin = os.path.join(dossier, 'offres.json')
    manifeste = json.load(open(manifeste_chemin)) if os.path.exists(manifeste_chemin) else {}
    for o in offres:
        ex = deja.get(o.nom)
        if ex and ex.get('active'):
            oid = ex['id']
            journal(f'= {o.nom} : déjà créée ({oid})')
        else:
            st, js = client.post('/v1/subscriptionOfferCodes', C.corps_offre(o))
            if st != 201:
                raise RuntimeError(f'{o.nom} : création refusée {st} {json.dumps(js, ensure_ascii=False)[:400]}')
            oid = js['data']['id']
            ex = js['data']['attributes']
            journal(f'+ {o.nom} : créée ({oid})')
        deja_codes = (ex or {}).get('sandboxCodeCount' if sandbox else 'productionCodeCount') or 0
        nombre = C.LOT_SANDBOX_MIN if sandbox else o.lot
        if deja_codes >= nombre:
            journal(f'  = codes déjà générés ({deja_codes})')
        else:
            st, js = client.post('/v1/subscriptionOfferCodeOneTimeUseCodes', C.corps_lot(oid, nombre, fin, sandbox))
            if st != 201:
                raise RuntimeError(f'{o.nom} : lot refusé {st} {json.dumps(js, ensure_ascii=False)[:400]}')
            journal(f'  + lot de {nombre} codes demandé (fin {fin})')
        codes = telecharger_codes(client, oid, sandbox)
        env = 'sandbox' if sandbox else 'production'
        A.ecrire_prive(os.path.join(dossier, f'{o.slug}.{env}.csv'), '\n'.join(codes) + '\n')
        if not sandbox:
            A.ecrire_prive(os.path.join(dossier, f'{o.slug}.a_distribuer.txt'), '\n'.join(codes[:o.personnes]) + '\n')
        journal(f'  {len(codes)} codes {env} rangés (600), {min(len(codes), o.personnes)} à distribuer')
        manifeste[o.nom] = {'id': oid, 'slug': o.slug, 'public': o.public, 'pct': o.pct, 'product_id': o.abonnement.product_id,
                            'personnes': o.personnes, 'lot': o.lot, 'fin': fin.isoformat(), 'resume': o.resume,
                            'cree_le': date.today().isoformat()}
        A.ecrire_prive(manifeste_chemin, json.dumps(manifeste, ensure_ascii=False, indent=1))
    return manifeste


def telecharger_codes(client, offre_id, sandbox=False):
    data, _ = A.tout_lire(client, f'/v1/subscriptionOfferCodes/{offre_id}/oneTimeUseCodes?limit=200')
    voulu = 'SANDBOX' if sandbox else 'PRODUCTION'
    codes = []
    for lot in data:
        a = lot['attributes']
        if (a.get('environment') or 'PRODUCTION') != voulu or a.get('active') is False:
            continue
        st, brut = client.get_brut(f'/v1/subscriptionOfferCodeOneTimeUseCodes/{lot["id"]}/values', 'text/csv')
        if st != 200:
            raise RuntimeError(f'codes du lot {lot["id"]} : {st}')
        codes += [c for c in C.lire_codes_csv(brut.decode('utf-8', 'replace')) if c not in codes]
    return codes


# ── Ligne de commande ────────────────────────────────────

def main(argv=None, client=None, entree=input, sortie=print, aujourdhui=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[1])
    ap.add_argument('--public', choices=['pratiquant', 'coach', 'tous'], default='tous')
    ap.add_argument('--campagne', default=C.CAMPAGNE)
    ap.add_argument('--hors-ligne', action='store_true', help='à blanc sans aucun appel réseau')
    ap.add_argument('--pour-de-vrai', action='store_true', help='crée les offres et les codes chez Apple')
    ap.add_argument('--sandbox', action='store_true', help='avec --pour-de-vrai : 10 codes bac à sable par offre')
    ap.add_argument('--oui', action='store_true', help='pas de confirmation tapée (déconseillé)')
    a = ap.parse_args(argv)
    if a.pour_de_vrai and a.hors_ligne:
        ap.error('--pour-de-vrai et --hors-ligne s\'excluent')
    aujourdhui = aujourdhui or date.today()
    publics = [p for p in C.PUBLICS if a.public in ('tous', p.nom)]
    offres = C.plan(publics, a.campagne)
    fin = C.expiration(aujourdhui)
    total = sum(o.lot for o in offres)
    gens = ', '.join(f'{sum(p.paliers.values())} {p.nom}s' for p in publics)
    sortie(f'Campagne {a.campagne} : {len(offres)} offres, {gens} (un code chacun ; coach : code du palier d\'élèves choisi), '
           f'{total} codes générés (lots de {C.LOT_MIN} au moins), valables jusqu\'au {fin.isoformat()}.')
    for p in publics:
        if p.a_confirmer:
            sortie(f'À CONFIRMER : {p.a_confirmer}.')
    alertes, deja = [], {}
    if not a.hors_ligne:
        client = client or A.AscReel()
        alertes, deja = preparer(client, offres, aujourdhui, publics)
    for ligne in C.tableau(offres):
        marque = ' [déjà là]' if ligne.split(' | ')[0][2:] in deja else ''
        sortie(ligne + marque)
    for x in alertes:
        sortie(f'ALERTE : {x}')
    if not a.pour_de_vrai:
        sortie('À BLANC : rien n\'a été créé. Ajoute --pour-de-vrai le jour du lancement (docs/CODES_PROMO.md).')
        return 0
    if alertes:
        sortie('Arrêt : corriger les alertes avant de créer quoi que ce soit.')
        return 2
    if not a.oui and entree('Taper CREER pour créer ces offres et leurs codes chez Apple : ').strip() != 'CREER':
        sortie('Annulé.')
        return 1
    executer(client, offres, deja, fin, a.campagne, a.sandbox, sortie)
    sortie(f'Fini. Codes dans {os.path.join(A.racine_codes(), a.campagne)} (600). Ne jamais les mettre dans le dépôt.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
