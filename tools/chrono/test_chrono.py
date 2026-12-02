"""Tests de la logique de chrono.py, sans navigateur : python3 -m unittest tools/chrono/test_chrono.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chrono import juger, mediane, tableau_md
from ecrans import ECRANS, RACINES


class TestJuger(unittest.TestCase):
    def test_rien_a_signaler(self):
        self.assertEqual(juger(120, 110), [])

    def test_plafond_absolu(self):
        self.assertEqual(juger(301, None), ['> 300 ms'])
        self.assertEqual(juger(300, None), [])

    def test_plus_lent_que_la_reference(self):
        self.assertEqual(juger(140, 100), ['+40 % vs référence'])
        self.assertEqual(juger(130, 100), [], '30 % pile : toléré')

    def test_bruit_sous_la_marge(self):
        self.assertEqual(juger(50, 30), [], '+67 % mais +20 ms : une image de plus, du bruit')
        self.assertEqual(juger(70, 30), ['+133 % vs référence'])

    def test_les_deux_et_jamais_au_repos(self):
        self.assertEqual(juger(900, 400), ['> 300 ms', '+125 % vs référence'])
        self.assertEqual(juger(None, 100), ['jamais au repos'])

    def test_mediane_ignore_les_echecs(self):
        self.assertEqual(mediane([10, None, 30, 20]), 20)
        self.assertIsNone(mediane([None, None]))


class TestTableau(unittest.TestCase):
    def test_plus_lent_en_premier_et_non_mesures(self):
        meta = {'date': 'd', 'commit': 'c', 'appareil': 'a', 'passages': 5, 'plafond': 300, 'ecart': 0.3, 'marge_min': 30, 'bloquees': 0}
        l = lambda n, m: {'nom': n, 'type': 'écran', 'premier': m, 'mediane': m, 'js': 1, 'reference': None,
                          'signaux': [], 'vue': n, 'vue_autre': False, 'erreurs': 0}
        md = tableau_md([l('rapide', 10), l('lent', 500)], meta, ['nouvel-ecran'])
        self.assertLess(md.index('| lent |'), md.index('| rapide |'))
        self.assertIn('nouvel-ecran', md)


class TestCatalogue(unittest.TestCase):
    def test_noms_uniques_et_onglets_connus(self):
        noms = [e.nom for e in ECRANS]
        self.assertEqual(len(noms), len(set(noms)))
        self.assertTrue(all(e.onglet in RACINES for e in ECRANS))
        self.assertTrue(set(RACINES.values()) <= set(noms), 'chaque racine d\'onglet est mesurée')


if __name__ == '__main__':
    unittest.main()
