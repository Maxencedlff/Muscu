"""horloge : l'heure du téléphone tombe mal.

Variantes (PPL_BUG=horloge:<variante>) :
  - minuit (défaut) : chaque test commence entre 10 et 40 s avant minuit (graine fixe) : le jour change au milieu du
    parcours (séance commencée la veille, « aujourd'hui », série du jour, eau du jour, défi du jour) ;
  - finmois : pareil, le dernier jour du mois (le mois change aussi : récaps, défis du mois, quotas) ;
  - an : pareil, le 31 décembre (l'année change) ;
  - 3mois : trois mois plus tard (horloge du téléphone en avance, ou app rouverte après une longue absence) ;
  - fuseau : fuseau horaire à UTC+14 (Kiritimati) au lieu de celui de la machine, pour l'app ET les données du test.
Les données des tests sont fabriquées avec le même « maintenant » que la page : time.time() de Python est décalé
d'autant, pour que « il y a 2 jours » reste vrai dans la donnée. Un test qui fige sa propre horloge
(page.clock.install, bench.frozen_page) garde son jour ; avec minuit, finmois et an, son heure passe à minuit moins
quelques secondes du même jour, les autres variantes le laissent tel quel (ses données sont calculées depuis cet
instant précis).
"""
import calendar
import datetime
import os
import time

from bugs import PiegeBase

FUSEAU = 'Pacific/Kiritimati'
_vrai = time.time


class Piege(PiegeBase):
    nom = 'horloge'
    resume = 'Minuit, fin de mois, fin d\'année, +3 mois ou fuseau UTC+14'
    variantes = ('minuit', 'finmois', 'an', '3mois', 'fuseau')

    def __init__(self, *a):
        super().__init__(*a)
        self.decalage = 0.0
        if self.variante == 'fuseau':
            os.environ['TZ'] = FUSEAU
            time.tzset()
        time.time = lambda: _vrai() + self.decalage
        self.debut_test()

    def _cible(self, jour):
        """Minuit moins 10 à 40 s (tiré pour ce test), le jour donné, heure locale."""
        avant = self.m.rng.randint(10, 40)
        fin = datetime.datetime(jour.year, jour.month, jour.day) + datetime.timedelta(days=1, seconds=-avant)
        return fin.timestamp()

    def _jour(self, d):
        if self.variante == 'finmois':
            return d.replace(day=calendar.monthrange(d.year, d.month)[1])
        if self.variante == 'an':
            return d.replace(month=12, day=31)
        return d

    def debut_test(self):
        v = self.variante
        if v in ('minuit', 'finmois', 'an'):
            self.decalage = self._cible(self._jour(datetime.date.fromtimestamp(_vrai()))) - _vrai()
        elif v == '3mois':
            self.decalage = 92 * 86400
        self.m.declenches += v != 'fuseau'

    def options_contexte(self, opts):
        if self.variante == 'fuseau' and 'timezone_id' not in opts:
            opts['timezone_id'] = FUSEAU
        return opts

    def preparer_page(self, page):
        if self.variante != 'fuseau':
            page.clock.install(time=time.time())

    def horloge(self, t):
        if self.variante not in ('minuit', 'finmois', 'an'):
            return t
        return self._cible(datetime.date.fromtimestamp(t))
