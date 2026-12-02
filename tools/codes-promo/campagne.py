"""Codes promo du lancement (1.1) : la grille de Maxence et sa traduction en codes d'offre Apple.

Logique pure, sans réseau ni fichier : `creer_offres.py` et `suivi_codes.py` s'en servent, les tests aussi.
Contrat complet : docs/CODES_PROMO.md.

Mécanique Apple retenue (https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-offer-codes) :
- une offre de code (« subscriptionOfferCodes ») par palier de remise ET par abonnement : un code d'offre
  appartient à un seul abonnement, et Apple fixe un prix par pays, jamais un pourcentage ;
- codes à usage unique (« oneTimeUseCodes ») : lot de 500 au moins (25 000 au plus), valables 6 mois au plus ;
- éligibilité « NEW » (jamais abonné à aucun produit du groupe) et « STACK_WITH_INTRO_OFFERS » : l'essai
  gratuit de l'abonnement d'abord, puis la remise du code (réponse « Yes » de la page d'Apple) ;
- remise < 100 % : PAY_AS_YOU_GO, ONE_MONTH × N mois, au prix d'Apple le plus proche SOUS le prix visé
  (la personne ne paie jamais plus que la remise promise) ;
- remise de 100 % : FREE_TRIAL. Apple n'accepte que 1, 2, 3, 6 ou 12 mois gratuits (une seule période).
  Si la durée du code est permise, on l'empile après l'essai ; sinon, si essai + code donne une durée permise
  (coach : 2 + 4 = 6 mois), un seul FREE_TRIAL de cette durée REMPLACE l'essai (même résultat pour la personne).
"""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_DOWN
import calendar
import re

CAMPAGNE = '1.1'
TERRITOIRES = ('FRA', 'BEL', 'CHE', 'CAN', 'USA')
LOT_MIN = 500            # codes à usage unique : 500 à 25 000 par lot (production)
LOT_MAX = 25_000
LOT_SANDBOX_MIN = 10     # bac à sable : 10 à 10 000
QUOTA_TRIMESTRE = 1_000_000
OFFRES_ACTIVES_MAX = 10  # par abonnement
NOM_MAX = 64             # nom de référence d'une offre (marge prudente)
DUREES_GRATUITES = {1: 'ONE_MONTH', 2: 'TWO_MONTHS', 3: 'THREE_MONTHS', 6: 'SIX_MONTHS', 12: 'ONE_YEAR'}
DUREE_MOIS = {v: k for k, v in DUREES_GRATUITES.items()}


@dataclass(frozen=True)
class Abonnement:
    product_id: str
    asc_id: str
    court: str           # dans le nom de l'offre : « pratiquant », « coach10 »…


@dataclass(frozen=True)
class Public:
    nom: str                         # 'pratiquant' | 'coach'
    abonnements: tuple
    essai_mois: int                  # essai gratuit de lancement déjà réglé sur chaque abonnement
    remise_mois: int                 # durée de la remise du code, APRÈS l'essai
    paliers: dict                    # pourcentage -> nombre de personnes
    a_confirmer: str = ''            # choix pas encore validé par Maxence


PRATIQUANT = Public(
    nom='pratiquant',
    abonnements=(Abonnement('com.mdlf.training.pro.monthly', '6827767578', 'pratiquant'),),
    essai_mois=3, remise_mois=6,
    paliers={100: 20, 75: 30, 50: 50, 25: 70, 10: 85, 5: 100},
)
# Coach : un code vaut pour UN palier d'élèves (un abonnement). Une offre par palier coach et par remise.
COACH = Public(
    nom='coach',
    abonnements=(
        Abonnement('com.mdlf.training.coach10.monthly', '6829035180', 'coach10'),
        Abonnement('com.mdlf.training.coach20.monthly', '6829035210', 'coach25'),
        Abonnement('com.mdlf.training.coach30.monthly', '6829035217', 'coach50'),
        Abonnement('com.mdlf.training.coachmax.monthly', '6829035229', 'coach100'),
    ),
    essai_mois=2, remise_mois=4,
    paliers={100: 10, 75: 15, 50: 20, 25: 30, 10: 40, 5: 50},
    a_confirmer='2 mois d\'essai puis 4 mois à la remise : choix par analogie avec « 4 mois + 2 mois », à confirmer par Maxence',
)
PUBLICS = (PRATIQUANT, COACH)


@dataclass
class Offre:
    public: str
    abonnement: Abonnement
    pct: int
    personnes: int                   # codes à distribuer (la grille)
    nom: str
    mode: str                        # FREE_TRIAL | PAY_AS_YOU_GO
    duree: str                       # SubscriptionOfferDuration
    periodes: int
    eligibilite: str                 # STACK_WITH_INTRO_OFFERS | REPLACE_INTRO_OFFERS
    lot: int                         # codes demandés à Apple (>= LOT_MIN)
    resume: str                      # ce que vit la personne, en clair
    prix: dict = field(default_factory=dict)   # territoire -> {cible, prix, point}

    @property
    def slug(self):
        return f'{self.public}-{self.abonnement.court}-{self.pct}pct'


class GrilleInvalide(ValueError):
    pass


def nom_offre(campagne, ab, pct, mois):
    nom = f'Lancement {campagne} {ab.court} -{pct} pct {mois} mois'
    if len(nom) > NOM_MAX:
        raise GrilleInvalide(f'nom trop long ({len(nom)}) : {nom}')
    return nom


def offre_pour(public, ab, pct, personnes, campagne=CAMPAGNE):
    if not 0 < pct <= 100:
        raise GrilleInvalide(f'remise impossible : {pct} %')
    if personnes < 1 or personnes > LOT_MAX:
        raise GrilleInvalide(f'{personnes} personnes pour {pct} % : hors des lots d\'Apple')
    lot = max(LOT_MIN, personnes)
    e, r = public.essai_mois, public.remise_mois
    if pct < 100:
        if not 1 <= r <= 12:
            raise GrilleInvalide(f'{r} mois de remise : Apple accepte 1 à 12 mois sur un mensuel')
        return Offre(public.nom, ab, pct, personnes, nom_offre(campagne, ab, pct, r), 'PAY_AS_YOU_GO', 'ONE_MONTH', r,
                     'STACK_WITH_INTRO_OFFERS', lot,
                     f'{e} mois d\'essai gratuit, puis {r} mois à -{pct} %, puis prix normal')
    if r in DUREES_GRATUITES:
        return Offre(public.nom, ab, pct, personnes, nom_offre(campagne, ab, pct, r), 'FREE_TRIAL', DUREES_GRATUITES[r], 1,
                     'STACK_WITH_INTRO_OFFERS', lot,
                     f'{e} mois d\'essai gratuit, puis {r} mois gratuits (code), puis prix normal')
    if e + r in DUREES_GRATUITES:
        return Offre(public.nom, ab, pct, personnes, nom_offre(campagne, ab, pct, r), 'FREE_TRIAL', DUREES_GRATUITES[e + r], 1,
                     'REPLACE_INTRO_OFFERS', lot,
                     f'{e + r} mois gratuits d\'un bloc (remplace l\'essai de {e} mois : même résultat), puis prix normal')
    raise GrilleInvalide(f'{r} mois gratuits : Apple ne permet que {sorted(DUREES_GRATUITES)} mois')


def plan(publics=PUBLICS, campagne=CAMPAGNE):
    """Toutes les offres à créer, dans l'ordre (public, abonnement, remise décroissante)."""
    offres = []
    for p in publics:
        for ab in p.abonnements:
            for pct, n in sorted(p.paliers.items(), reverse=True):
                offres.append(offre_pour(p, ab, pct, n, campagne))
    verifier(offres)
    return offres


def verifier(offres):
    noms = [o.nom for o in offres]
    if len(set(noms)) != len(noms):
        raise GrilleInvalide('deux offres ont le même nom')
    par_ab = {}
    for o in offres:
        par_ab[o.abonnement.asc_id] = par_ab.get(o.abonnement.asc_id, 0) + 1
    for ab, n in par_ab.items():
        if n > OFFRES_ACTIVES_MAX:
            raise GrilleInvalide(f'{n} offres sur l\'abonnement {ab} : Apple en permet {OFFRES_ACTIVES_MAX} actives')
    total = sum(o.lot for o in offres)
    if total > QUOTA_TRIMESTRE:
        raise GrilleInvalide(f'{total} codes : au-delà du quota d\'Apple ({QUOTA_TRIMESTRE} par trimestre)')
    return total


# ── Prix ──────────────────────────────────────────────────

def prix_cible(base, pct):
    """Prix visé après remise, tronqué au centime (jamais arrondi vers le haut : la remise est tenue)."""
    return (Decimal(str(base)) * (100 - pct) / 100).quantize(Decimal('0.01'), rounding=ROUND_DOWN)


def choisir_point(points, base, pct):
    """points : [(prix: str, id)] d'Apple pour un pays. Rend (prix, id) : le plus haut <= prix visé, et < base.
    La personne ne paie donc jamais plus que la remise promise. None si aucun point ne convient."""
    cible = prix_cible(base, pct)
    b = Decimal(str(base))
    ok = [(Decimal(p), i) for p, i in points if Decimal(p) <= cible and Decimal(p) < b and Decimal(p) > 0]
    if not ok:
        return None
    p, i = max(ok, key=lambda t: t[0])
    return str(p), i


def remise_reelle(base, prix):
    b = Decimal(str(base))
    return float(((b - Decimal(str(prix))) / b * 100).quantize(Decimal('0.1'), rounding=ROUND_DOWN))


# ── Dates et corps des requêtes ──────────────────────────

def expiration(aujourdhui=None, mois=6):
    """Veille de « aujourd'hui + 6 mois » : Apple refuse au-delà de six mois après la création."""
    d = aujourdhui or date.today()
    m = d.month - 1 + mois
    y, m = d.year + m // 12, m % 12 + 1
    j = min(d.day, calendar.monthrange(y, m)[1])
    return date(y, m, j) - timedelta(days=1)


def corps_offre(o):
    """POST /v1/subscriptionOfferCodes (prix par pays en objets inclus)."""
    prix, inclus = [], []
    for t in TERRITOIRES:
        lid = f'${{prix-{t}}}'
        rel = {'territory': {'data': {'type': 'territories', 'id': t}}}
        if o.mode != 'FREE_TRIAL':
            point = (o.prix.get(t) or {}).get('point')
            if not point:
                raise GrilleInvalide(f'{o.nom} : pas de prix Apple pour {t}')
            rel['subscriptionPricePoint'] = {'data': {'type': 'subscriptionPricePoints', 'id': point}}
        prix.append({'type': 'subscriptionOfferCodePrices', 'id': lid})
        inclus.append({'type': 'subscriptionOfferCodePrices', 'id': lid, 'relationships': rel})
    return {
        'data': {
            'type': 'subscriptionOfferCodes',
            'attributes': {
                'name': o.nom, 'customerEligibilities': ['NEW'], 'offerEligibility': o.eligibilite,
                'duration': o.duree, 'offerMode': o.mode, 'numberOfPeriods': o.periodes, 'autoRenewEnabled': True,
            },
            'relationships': {
                'subscription': {'data': {'type': 'subscriptions', 'id': o.abonnement.asc_id}},
                'prices': {'data': prix},
            },
        },
        'included': inclus,
    }


def corps_lot(offre_id, nombre, fin, sandbox=False):
    """POST /v1/subscriptionOfferCodeOneTimeUseCodes."""
    mini = LOT_SANDBOX_MIN if sandbox else LOT_MIN
    if not mini <= nombre <= (10_000 if sandbox else LOT_MAX):
        raise GrilleInvalide(f'lot de {nombre} codes refusé par Apple')
    attrs = {'numberOfCodes': nombre, 'expirationDate': fin.isoformat()}
    if sandbox:
        attrs['environment'] = 'SANDBOX'
    return {'data': {'type': 'subscriptionOfferCodeOneTimeUseCodes', 'attributes': attrs,
                     'relationships': {'offerCode': {'data': {'type': 'subscriptionOfferCodes', 'id': offre_id}}}}}


# ── Codes reçus d'Apple ──────────────────────────────────

CODE_RE = re.compile(r'^[A-Z0-9]{6,32}$')


def lire_codes_csv(texte):
    """Le CSV d'Apple (/values) : une colonne de codes, avec ou sans en-tête. Rend la liste, sans doublon."""
    vus, codes = set(), []
    for ligne in texte.splitlines():
        c = ligne.split(',')[0].strip().strip('"')
        if CODE_RE.match(c) and c not in vus:
            vus.add(c)
            codes.append(c)
    return codes


def tableau(offres):
    """Lignes lisibles de ce qui serait créé."""
    out = []
    for o in offres:
        if o.mode == 'FREE_TRIAL':
            prix = 'gratuit'
        else:
            prix = ', '.join(f"{t} {v['prix']} (-{v['reel']} %)" for t, v in o.prix.items() if v.get('prix')) or 'prix à lire chez Apple'
        out.append(f'- {o.nom} | {o.abonnement.product_id} | {o.mode} {o.duree} x{o.periodes} | {o.eligibilite} | '
                   f'{o.personnes} à distribuer, lot de {o.lot} | {o.resume} | {prix}')
    return out
