# tools/chrono : vitesse et responsive de chaque écran

Deux contrôles qui ouvrent l'app en local, écran par écran, avec le faux serveur des tests
(`tests/fake_account.py`). Toute requête vers une autre adresse que `127.0.0.1` est coupée et comptée
(jamais la prod).

| Fichier | Rôle |
|---|---|
| `chrono.py` | Temps entre le geste et l'affichage stable, pour chaque écran de `SCREENS` et 6 actions clés. Médiane de 5 passages en WebKit iPhone 13, comparée à `reference.json` |
| `responsive.py` | Chaque écran en 320, 375, 430, iPad portrait et iPad paysage : défilement horizontal, éléments hors de l'écran, textes coupés (`ux.js` de verif_ui) |
| `ecrans.py` | Catalogue : comment ouvrir chaque écran (onglet, route, pile de départ). Un écran de l'app absent du catalogue fait échouer `chrono.py` |
| `appli.py` | Commun : serveur local (port libre, jamais 8731), verrou `/tmp/ppl-e2e.lock`, sans fenêtre, session préparée une fois (6 mois de données, compte coach avec deux élèves) |
| `reference.json` | Dernière mesure validée (`chrono.py --enregistrer`) |
| `test_chrono.py` | Tests de la logique sans navigateur : `python3 -m unittest tools/chrono/test_chrono.py` |

## Choix

- **Fin de mesure = app au repos** (`IDLE_TRACKER` de `tests/fixtures.py`, le même que `settle()` des tests) :
  plus de minuterie courte, de réseau, de promesse lente ni d'animation, puis deux images dessinées.
- **Écrans : départ à l'appel de `navigate()`** (ce que fait le toucher d'un bouton) : un toucher réel par écran
  demanderait un bouton connu pour chacun des ~85 écrans. **Actions clés : vrai toucher** (départ au `touchstart`).
- **Une seule session** : données et compte préparés une fois, cache HTTP gardé. Le 1er passage (cache froid de
  l'écran) est noté à part ; la médiane porte sur les 5 suivants.
- **Animations accélérées** comme dans les tests : on mesure le coût du code, pas la durée d'une transition.
- WebKit sans fenêtre dessine en logiciel : une image coûte 15 à 250 ms selon l'écran. Les temps dépendent du PC
  et se comparent entre versions sur la même machine. Seuils : > 300 ms, ou +30 % et +30 ms sur la référence.
