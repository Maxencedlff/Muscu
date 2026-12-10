"""« Depuis lundi » partout (décision de Maxence du 10/12, SB-475) : un seul jeu de données et les mêmes comptes attendus
pour la liste Mes élèves de l'app (tests/test_fiche_eleve.py) et la liste Élèves du site (tests/test_coach_web_fiche.py),
aux deux bords de la semaine, heure de Paris :
- lundi 14 décembre 2026, 0 h 30 : la semaine vient de repartir à zéro ;
- dimanche 13 décembre 2026, 23 h 30 : elle est entière.
Aline : séance dimanche 13 à 23 h 15 (record), puis lundi 14 à 0 h 10 (record). Bruno : une seule séance la semaine du 7,
le lundi à 0 h 10 (dimanche 6 à 23 h 15 : semaine d'avant). Les deux : 3 séances par semaine les 3 semaines d'avant.
Même calcul que le test unitaire tests/unit/coach-week-parite.mjs.
"""
import datetime
from zoneinfo import ZoneInfo

PARIS = ZoneInfo('Europe/Paris')


def paris_ms(month, day, h, mi=0):
    return int(datetime.datetime(2026, month, day, h, mi, tzinfo=PARIS).timestamp() * 1000)


LUNDI = paris_ms(12, 14, 0, 30)
DIMANCHE = paris_ms(12, 13, 23, 30)
NAMES = ('aline', 'bruno')

_HABIT = [paris_ms(11, d, 18) for d in (16, 18, 20, 23, 25, 27, 30)] + [paris_ms(12, 2, 18), paris_ms(12, 4, 18)]


def _session(sid, at, records=None):
    return {'id': sid, 'date': at, 'duration': 3_300_000, 'programme': 'ppl', 'category': 'legs', 'label': 'Legs',
            'exercises': [{'name': 'Squat barre', 'measure': 'reps', 'sets': [{'weight': '100', 'reps': '5'}]}],
            'records': [{'ex': records, 'kind': 'charge', 'before': 95, 'after': 100}] if records else []}


def sessions(now):
    """Séances de chaque élève déjà faites à `now` (ms), de la plus récente à la plus ancienne."""
    people = {
        'aline': [(paris_ms(12, 14, 0, 10), 'Squat barre'), (paris_ms(12, 13, 23, 15), 'Développé couché'),
                  (paris_ms(12, 9, 18), None), (paris_ms(12, 7, 18), None)] + [(t, None) for t in _HABIT],
        'bruno': [(paris_ms(12, 7, 0, 10), None), (paris_ms(12, 6, 23, 15), None)] + [(t, None) for t in _HABIT],
    }
    out = {}
    for name, lst in people.items():
        done = sorted([x for x in lst if x[0] <= now], key=lambda x: -x[0])
        out[name] = [_session(f'{name[:2]}{i:03d}', at, rec) for i, (at, rec) in enumerate(done)]
    return out


# Ce que l'app et le site doivent montrer : séances depuis lundi, les 7 jours (lundi → dimanche), à relancer, et le
# signal de la ligne de l'app (le site écrit « En retard… » dans « À faire »)
EXPECTED = {
    LUNDI: {
        'aline': {'done': 1, 'days': [1, 0, 0, 0, 0, 0, 0], 'warn': False, 'signal': '1 record depuis lundi'},
        'bruno': {'done': 0, 'days': [0, 0, 0, 0, 0, 0, 0], 'warn': False, 'signal': 'Aucune séance depuis lundi'},
    },
    DIMANCHE: {
        'aline': {'done': 3, 'days': [1, 0, 1, 0, 0, 0, 1], 'warn': False, 'signal': '1 record depuis lundi'},
        'bruno': {'done': 1, 'days': [1, 0, 0, 0, 0, 0, 0], 'warn': True, 'signal': "En retard : 1 sur 3 d'habitude, plus que 1 jour"},
    },
}
MOMENTS = (('lundi 0 h 30', LUNDI), ('dimanche 23 h 30', DIMANCHE))
