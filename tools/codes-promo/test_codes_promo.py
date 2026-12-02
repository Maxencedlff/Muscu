"""Tests des codes promo du lancement : grille, prix, corps des requêtes, mode à blanc, écriture en 600, suivi.

    python3 -m unittest discover -s tools/codes-promo -p 'test_*.py'

Aucun appel réseau : un faux App Store Connect (FauxAsc) répond à tout. Tous les codes sont faux (FAUX…).
"""
import gzip
import io
import json
import os
import re
import stat
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date
from decimal import Decimal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import campagne as C        # noqa: E402
import creer_offres as K    # noqa: E402
import suivi_codes as S     # noqa: E402

AUJ = date(2026, 12, 2)
BASES = {'6827767578': {'FRA': '6.49', 'BEL': '6.49', 'CHE': '5.0', 'CAN': '7.99', 'USA': '5.99'},
         '6829035180': {'FRA': '19.99', 'BEL': '19.99', 'CHE': '16.0', 'CAN': '24.99', 'USA': '19.99'},
         '6829035210': {'FRA': '39.99', 'BEL': '39.99', 'CHE': '32.0', 'CAN': '49.99', 'USA': '39.99'},
         '6829035217': {'FRA': '69.99', 'BEL': '69.99', 'CHE': '56.0', 'CAN': '89.99', 'USA': '69.99'},
         '6829035229': {'FRA': '119.99', 'BEL': '119.99', 'CHE': '96.0', 'CAN': '149.99', 'USA': '119.99'}}


def points_apple():
    """Échelle façon Apple : e,00 puis e,09 … e,99, de 0,29 à 200."""
    out = []
    for e in range(0, 200):
        out += ([f'{e}.00'] if e else []) + [f'{e}.{c:02d}' for c in range(9, 100, 10) if e or c >= 29]
    return out


class FauxAsc:
    def __init__(self, essai=None):
        self.posts, self.gets, self.offres, self.lots, self.n = [], [], {}, {}, 0
        self.essai = essai or {}
        self.rapports = {}

    def get(self, chemin):
        chemin = chemin.replace('https://api.appstoreconnect.apple.com', '')
        self.gets.append(chemin)
        m = re.match(r'/v1/subscriptions/(\d+)/(\w+)', chemin)
        if m:
            sid, quoi = m.groups()
            if quoi == 'introductoryOffers':
                d = self.essai.get(sid, 'THREE_MONTHS' if sid == '6827767578' else 'TWO_MONTHS')
                return 200, {'data': [{'id': f'i{t}', 'attributes': {'offerMode': 'FREE_TRIAL', 'duration': d, 'numberOfPeriods': 1},
                                       'relationships': {'territory': {'data': {'id': t}}}} for t in C.TERRITOIRES]}
            if quoi == 'prices':
                return 200, {'data': [{'id': f'p{t}', 'attributes': {'startDate': None},
                                       'relationships': {'territory': {'data': {'id': t}},
                                                         'subscriptionPricePoint': {'data': {'id': f'base-{sid}-{t}'}}}}
                                      for t in C.TERRITOIRES],
                             'included': [{'type': 'subscriptionPricePoints', 'id': f'base-{sid}-{t}',
                                           'attributes': {'customerPrice': BASES[sid][t]}} for t in C.TERRITOIRES]}
            if quoi == 'pricePoints':
                t = re.search(r'territory\]=(\w+)', chemin).group(1)
                tous = [{'id': f'pp-{sid}-{t}-{p}', 'attributes': {'customerPrice': p}} for p in points_apple()]
                page2 = 'cursor=2' in chemin
                moitie = len(tous) // 2
                if page2:
                    return 200, {'data': tous[moitie:]}
                return 200, {'data': tous[:moitie], 'links': {'next': f'https://api.appstoreconnect.apple.com{chemin}&cursor=2'}}
            if quoi == 'offerCodes':
                return 200, {'data': [{'id': i, 'attributes': o} for i, o in self.offres.items() if o['_sid'] == sid]}
        m = re.match(r'/v1/subscriptionOfferCodes/([\w-]+)/oneTimeUseCodes', chemin)
        if m:
            return 200, {'data': [{'id': lid, 'attributes': l} for lid, l in self.lots.items() if l['_offre'] == m.group(1)]}
        raise AssertionError(f'GET inattendu {chemin}')

    def post(self, chemin, corps):
        self.posts.append((chemin, corps))
        self.n += 1
        if chemin == '/v1/subscriptionOfferCodes':
            a = dict(corps['data']['attributes'])
            a.update(active=True, productionCodeCount=0, sandboxCodeCount=0, _sid=corps['data']['relationships']['subscription']['data']['id'])
            oid = f'offre-{self.n}'
            self.offres[oid] = a
            return 201, {'data': {'id': oid, 'attributes': a}}
        if chemin == '/v1/subscriptionOfferCodeOneTimeUseCodes':
            a = corps['data']['attributes']
            oid = corps['data']['relationships']['offerCode']['data']['id']
            env = a.get('environment', 'PRODUCTION')
            self.lots[f'lot-{self.n}'] = {'numberOfCodes': a['numberOfCodes'], 'environment': env, 'active': True, '_offre': oid,
                                          'expirationDate': a['expirationDate']}
            self.offres[oid]['sandboxCodeCount' if env == 'SANDBOX' else 'productionCodeCount'] += a['numberOfCodes']
            return 201, {'data': {'id': f'lot-{self.n}'}}
        raise AssertionError(f'POST inattendu {chemin}')

    def get_brut(self, chemin, accept='*/*'):
        m = re.match(r'/v1/subscriptionOfferCodeOneTimeUseCodes/([\w-]+)/values', chemin)
        if m:
            l = self.lots[m.group(1)]
            codes = [f'FAUX{m.group(1).upper().replace("-", "")}X{i:05d}' for i in range(l['numberOfCodes'])]
            return 200, ('Code\n' + '\n'.join(codes) + '\n').encode()
        m = re.search(r'reportDate\]=([\d-]+)', chemin)
        if m and m.group(1) in self.rapports:
            return 200, gzip.compress(self.rapports[m.group(1)].encode())
        if m:
            return 404, b'{"errors":[{"code":"NOT_FOUND"}]}'
        raise AssertionError(f'GET brut inattendu {chemin}')


class SansReseau:
    def __getattr__(self, nom):
        raise AssertionError(f'appel réseau interdit : {nom}')


def lancer(fn, argv, **kw):
    buf = io.StringIO()
    with redirect_stdout(buf):
        code = fn(argv, sortie=print, aujourdhui=AUJ, **kw)
    return code, buf.getvalue()


class AvecDossier(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.racine = os.path.join(self.tmp.name, 'codes')
        os.environ['MDLF_CODES_DIR'] = self.racine

    def tearDown(self):
        os.environ.pop('MDLF_CODES_DIR', None)
        self.tmp.cleanup()

    def fichiers(self):
        out = []
        for d, _, fs in os.walk(self.racine):
            out += [os.path.join(d, f) for f in fs]
        return out


class Grille(unittest.TestCase):
    def test_grille_de_maxence(self):
        self.assertEqual(sum(C.PRATIQUANT.paliers.values()), 355)
        self.assertEqual(sum(C.COACH.paliers.values()), 165)
        self.assertEqual(C.PRATIQUANT.paliers, {100: 20, 75: 30, 50: 50, 25: 70, 10: 85, 5: 100})
        self.assertEqual(C.COACH.paliers, {100: 10, 75: 15, 50: 20, 25: 30, 10: 40, 5: 50})
        self.assertEqual((C.PRATIQUANT.essai_mois, C.PRATIQUANT.remise_mois), (3, 6))
        self.assertEqual((C.COACH.essai_mois, C.COACH.remise_mois), (2, 4))
        self.assertIn('à confirmer par Maxence', C.COACH.a_confirmer)

    def test_plan(self):
        offres = C.plan()
        self.assertEqual(len(offres), 6 + 6 * 4)
        self.assertEqual(sum(o.lot for o in offres), 15_000)
        self.assertTrue(all(o.lot >= C.LOT_MIN and o.lot >= o.personnes for o in offres))
        self.assertTrue(all(len(o.nom) <= C.NOM_MAX for o in offres))
        self.assertEqual(len({o.nom for o in offres}), len(offres))
        for o in offres:
            if o.pct < 100:
                self.assertEqual((o.mode, o.duree, o.eligibilite), ('PAY_AS_YOU_GO', 'ONE_MONTH', 'STACK_WITH_INTRO_OFFERS'))
                self.assertEqual(o.periodes, 6 if o.public == 'pratiquant' else 4)
        p100 = next(o for o in offres if o.public == 'pratiquant' and o.pct == 100)
        self.assertEqual((p100.mode, p100.duree, p100.eligibilite), ('FREE_TRIAL', 'SIX_MONTHS', 'STACK_WITH_INTRO_OFFERS'))
        c100 = [o for o in offres if o.public == 'coach' and o.pct == 100]
        self.assertEqual(len(c100), 4)
        # 4 mois gratuits n'existe pas chez Apple : 2 (essai) + 4 = 6 mois d'un bloc, à la place de l'essai
        self.assertTrue(all((o.mode, o.duree, o.eligibilite) == ('FREE_TRIAL', 'SIX_MONTHS', 'REPLACE_INTRO_OFFERS') for o in c100))

    def test_limites_apple(self):
        p = C.Public('x', (C.Abonnement('a', '1', 'x'),), 3, 5, {100: 1})
        with self.assertRaises(C.GrilleInvalide):      # 5 mois gratuits, ni 3+5=8 : impossible
            C.plan([p])
        with self.assertRaises(C.GrilleInvalide):
            C.offre_pour(C.PRATIQUANT, C.PRATIQUANT.abonnements[0], 50, 30_000)
        trop = C.Public('y', (C.Abonnement('b', '2', 'y'),), 3, 6, {k: 1 for k in range(1, 12)})
        with self.assertRaises(C.GrilleInvalide):      # 11 offres sur un abonnement
            C.plan([trop])


class Prix(unittest.TestCase):
    def test_jamais_plus_cher_que_la_remise(self):
        pts = [(p, p) for p in points_apple()]
        for base in ('6.49', '5.0', '7.99', '19.99', '119.99', '55.0'):
            for pct in (75, 50, 25, 10, 5):
                prix, _ = C.choisir_point(pts, base, pct)
                self.assertLessEqual(Decimal(prix), C.prix_cible(base, pct))
                self.assertLess(Decimal(prix), Decimal(base))
                self.assertGreaterEqual(C.remise_reelle(base, prix), pct)

    def test_exemples(self):
        pts = [(p, p) for p in points_apple()]
        self.assertEqual(C.choisir_point(pts, '6.49', 50)[0], '3.19')     # visé 3,25
        self.assertEqual(C.choisir_point(pts, '6.49', 5)[0], '6.09')      # visé 6,17
        self.assertIsNone(C.choisir_point([('0.29', 'x')], '0.29', 50))

    def test_expiration_six_mois_moins_un_jour(self):
        self.assertEqual(C.expiration(date(2026, 12, 2)), date(2027, 6, 1))
        self.assertEqual(C.expiration(date(2026, 8, 31)), date(2027, 2, 27))
        self.assertEqual(C.expiration(date(2027, 1, 1)), date(2027, 6, 30))


class Corps(unittest.TestCase):
    def test_offre_gratuite_sans_prix(self):
        o = next(o for o in C.plan() if o.pct == 100)
        c = C.corps_offre(o)
        a = c['data']['attributes']
        self.assertEqual(a['customerEligibilities'], ['NEW'])
        self.assertEqual(len(c['included']), len(C.TERRITOIRES))
        self.assertTrue(all('subscriptionPricePoint' not in i['relationships'] for i in c['included']))

    def test_offre_payante_exige_un_prix_par_pays(self):
        o = next(o for o in C.plan() if o.pct == 50)
        with self.assertRaises(C.GrilleInvalide):
            C.corps_offre(o)
        o.prix = {t: {'point': f'pp-{t}'} for t in C.TERRITOIRES}
        c = C.corps_offre(o)
        self.assertEqual(c['data']['attributes']['numberOfPeriods'], 6)
        self.assertEqual({i['relationships']['subscriptionPricePoint']['data']['id'] for i in c['included']},
                         {f'pp-{t}' for t in C.TERRITOIRES})

    def test_lot(self):
        c = C.corps_lot('o1', 500, date(2027, 6, 1))
        self.assertEqual(c['data']['attributes'], {'numberOfCodes': 500, 'expirationDate': '2027-06-01'})
        self.assertEqual(C.corps_lot('o1', 10, date(2027, 6, 1), sandbox=True)['data']['attributes']['environment'], 'SANDBOX')
        for n in (499, 25_001):
            with self.assertRaises(C.GrilleInvalide):
                C.corps_lot('o1', n, date(2027, 6, 1))

    def test_csv_des_codes(self):
        self.assertEqual(C.lire_codes_csv('Code\nFAUXAAAA1111\n"FAUXBBBB2222"\nFAUXAAAA1111\n\n'), ['FAUXAAAA1111', 'FAUXBBBB2222'])


class ABlanc(AvecDossier):
    def test_a_blanc_ne_cree_rien(self):
        f = FauxAsc()
        code, out = lancer(K.main, [], client=f)
        self.assertEqual(code, 0)
        self.assertEqual(f.posts, [])
        self.assertIn('À BLANC', out)
        self.assertNotIn('ALERTE', out)
        self.assertEqual(self.fichiers(), [])
        self.assertIn('pratiquant -50 pct 6 mois', out)
        self.assertIn('FRA 3.19 (-50.8 %)', out)
        self.assertIn('à confirmer par Maxence', out)
        self.assertTrue(all(not g.startswith('POST') for g in f.gets))

    def test_hors_ligne_sans_reseau(self):
        code, out = lancer(K.main, ['--hors-ligne'], client=SansReseau())
        self.assertEqual(code, 0)
        self.assertIn('30 offres', out)
        self.assertIn('355 pratiquants', out)
        self.assertIn('165 coachs', out)

    def test_confirmation_refusee(self):
        f = FauxAsc()
        code, out = lancer(K.main, ['--pour-de-vrai'], client=f, entree=lambda _: 'non')
        self.assertEqual(code, 1)
        self.assertEqual(f.posts, [])

    def test_essai_different_bloque(self):
        f = FauxAsc(essai={'6829035180': 'ONE_MONTH'})
        code, out = lancer(K.main, ['--pour-de-vrai', '--oui'], client=f)
        self.assertEqual(code, 2)
        self.assertIn('ALERTE : com.mdlf.training.coach10.monthly FRA', out)
        self.assertEqual(f.posts, [])


class PourDeVrai(AvecDossier):
    def test_cree_puis_reprend(self):
        f = FauxAsc()
        code, out = lancer(K.main, ['--pour-de-vrai', '--public', 'pratiquant'], client=f, entree=lambda _: 'CREER')
        self.assertEqual(code, 0, out)
        offres = [c for p, c in f.posts if p == '/v1/subscriptionOfferCodes']
        lots = [c for p, c in f.posts if p == '/v1/subscriptionOfferCodeOneTimeUseCodes']
        self.assertEqual((len(offres), len(lots)), (6, 6))
        self.assertTrue(all(l['data']['attributes']['expirationDate'] == '2027-06-01' for l in lots))
        d = os.path.join(self.racine, '1.1')
        self.assertEqual(stat.S_IMODE(os.stat(self.racine).st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(os.stat(d).st_mode), 0o700)
        for fi in self.fichiers():
            self.assertEqual(stat.S_IMODE(os.stat(fi).st_mode), 0o600, fi)
        a_dist = open(os.path.join(d, 'pratiquant-pratiquant-5pct.a_distribuer.txt')).read().split()
        tous = open(os.path.join(d, 'pratiquant-pratiquant-5pct.production.csv')).read().split()
        self.assertEqual((len(a_dist), len(tous)), (100, 500))
        man = json.load(open(os.path.join(d, 'offres.json')))
        self.assertEqual(len(man), 6)
        # Relancé : les offres sont reprises, aucun doublon chez Apple
        n = len(f.posts)
        code, out = lancer(K.main, ['--pour-de-vrai', '--public', 'pratiquant', '--oui'], client=f)
        self.assertEqual(code, 0)
        self.assertEqual(len(f.posts), n)
        self.assertIn('déjà créée', out)

    def test_sandbox(self):
        f = FauxAsc()
        code, _ = lancer(K.main, ['--pour-de-vrai', '--sandbox', '--public', 'coach', '--oui'], client=f)
        self.assertEqual(code, 0)
        lots = [c['data']['attributes'] for p, c in f.posts if p == '/v1/subscriptionOfferCodeOneTimeUseCodes']
        self.assertEqual(len(lots), 24)
        self.assertTrue(all(l['numberOfCodes'] == 10 and l['environment'] == 'SANDBOX' for l in lots))
        self.assertFalse(any(x.endswith('a_distribuer.txt') for x in self.fichiers()))


class Suivi(AvecDossier):
    TETE = 'Date\tApp Name\tApp Apple ID\tSubscription Name\tSubscription Apple ID\tOffer Reference Name\tOffer Code\tTerritory\tRedemptions'

    def test_lire_rapport(self):
        t = self.TETE + '\n12/01/2027\tMDLF\t1\tM\t2\tLancement 1.1 pratiquant -50 pct 6 mois\t\tFR\t3\n' \
            '12/01/2027\tMDLF\t1\tM\t2\tLancement 1.1 pratiquant -50 pct 6 mois\t\tBE\t1\n'
        self.assertEqual(S.lire_rapport(t), {'Lancement 1.1 pratiquant -50 pct 6 mois': 4})
        with self.assertRaises(ValueError):
            S.lire_rapport('a\tb\n1\t2')

    def test_bilan_par_palier(self):
        u = {'Lancement 1.1 coach10 -50 pct 4 mois': 2, 'Lancement 1.1 coach100 -50 pct 4 mois': 1,
             'Lancement 1.1 pratiquant -100 pct 6 mois': 21, 'Ancienne offre': 5}
        paliers, autres = S.bilan(u, C.plan())
        c50 = next(p for p in paliers if p['public'] == 'coach' and p['pct'] == 50)
        self.assertEqual((c50['utilises'], c50['personnes']), (3, 20))
        self.assertEqual(c50['detail']['coach10'], 2)
        self.assertEqual(autres, {'Ancienne offre': 5})
        buf = io.StringIO()
        S.afficher(paliers, autres, lambda s: buf.write(s + '\n'))
        self.assertIn('pratiquant | -100 % | 21 / 20 |   TROP', buf.getvalue())

    def test_main(self):
        f = FauxAsc()
        f.rapports['2026-11-20'] = self.TETE + '\n11/20/2026\tMDLF\t1\tM\t2\tLancement 1.1 pratiquant -25 pct 6 mois\t\tFR\t2\n'
        code, out = lancer(S.main, ['--vendeur', '00000000', '--depuis', '2026-11-19', '--jusqu-a', '2026-11-21', '--json'], client=f)
        self.assertEqual(code, 0, out)
        js = json.loads(out)
        p25 = next(p for p in js['paliers'] if p['public'] == 'pratiquant' and p['pct'] == 25)
        self.assertEqual(p25['utilises'], 2)
        self.assertEqual(f.posts, [])
        for fi in self.fichiers():
            self.assertEqual(stat.S_IMODE(os.stat(fi).st_mode), 0o600)

    def test_sans_vendeur_ni_date(self):
        os.environ.pop('ASC_VENDOR_NUMBER', None)
        code, out = lancer(S.main, ['--vendeur', '00000000'], client=SansReseau())
        self.assertEqual(code, 2)
        self.assertIn('--depuis', out)


if __name__ == '__main__':
    unittest.main()
