"""aucun : le moteur tourne (étapes, erreurs JS, échecs notés) mais rien n'est piégé.

Sert de référence au lanceur : un échec qui existe aussi ici n'est pas dû au piège. C'est aussi le plus petit piège
possible, à copier pour en écrire un nouveau (voir README.md).
"""
from bugs import PiegeBase


class Piege(PiegeBase):
    nom = 'aucun'
    resume = 'Aucun piège : les échecs normaux de la suite, pour comparer'
