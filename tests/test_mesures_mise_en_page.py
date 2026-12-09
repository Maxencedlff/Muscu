"""Mesure de la mise en page (tools/scripts-bugs/mesures.py, pièges mise_en_page et texte) sur une page synthétique :
chaque défaut est vu, chaque fausse alerte connue est écartée. Rapide (une page, Chromium, test unique de run_all.py) :
    python3 tests/test_mesures_mise_en_page.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools', 'scripts-bugs'))
from fixtures import Results, run_main  # noqa: E402
from mesures import MESURE_JS  # noqa: E402

# Un bloc par cas, l'un sous l'autre ; data-cas nomme le cas (les constats rendent le nom de l'élément, pas data-cas :
# chaque texte est unique et sert à le retrouver)
PAGE = r"""<!doctype html><html><head><meta name=viewport content="width=device-width">
<style>
  body { margin: 0; font: 16px/1.3 sans-serif; overflow-x: hidden; }
  section { margin: 0 0 24px; position: relative; }
  .boite { background: #ddd; border-radius: 8px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .fixe { position: fixed; bottom: 0; left: 0; right: 0; height: 40px; background: #fff; z-index: 10; }
</style></head><body>
<!-- défauts -->
<section><div style="width:120px;overflow:hidden;white-space:nowrap">COUPENET texte beaucoup trop long pour sa case</div></section>
<section><div style="width:120px;overflow:hidden"><span style="white-space:nowrap">CADRE texte qui passe sous le bord du parent</span></div></section>
<section><button class="boite" style="width:80px;height:30px;white-space:nowrap">BOITE libellé de bouton trop long</button></section>
<section><div style="width:50px">ECRASE un deux trois quatre cinq six sept</div></section>
<section style="height:40px"><span>CACHE texte sous une carte</span><div class="boite" style="position:absolute;inset:0">carte opaque</div></section>
<section style="height:30px"><span style="position:absolute;left:0">CHEVAUCHE premier</span><span style="position:absolute;left:20px">deuxieme CHEV</span></section>
<section style="display:flex"><span>COLLE</span><span>SANSESPACE</span></section>
<section><div style="width:700px;background:#eee">HORS bloc plus large que l'écran</div></section>
<!-- fausses alertes à écarter -->
<section><div style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">POINTS texte long coupé par des points de suspension</div></section>
<section><div style="width:120px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">LIMITE texte sur deux lignes au plus avec une limite de lignes voulue par la page</div></section>
<section><span class="sr">LECTEUR libellé réservé aux lecteurs d'écran, très long, très long, très long</span>visible</section>
<section><details><summary>Résumé</summary><div style="position:absolute;top:0">FERME contenu d'un details fermé</div></details></section>
<section style="height:30px"><span>SOUSBOUTON texte sous un bouton transparent</span><button style="position:absolute;inset:0;background:transparent;border:0"></button></section>
<section style="height:30px"><span>SOUSLISTE libellé sous sa liste</span><select style="position:absolute;inset:0;opacity:0"><option>a</option></select></section>
<section style="overflow-x:auto"><div style="display:flex;width:900px"><span>BANDE qui défile de côté exprès</span></div></section>
<section style="display:flex"><span>CODEA12-</span><span>CODEB34</span></section>
<section style="height:60px"><span class="boite" style="position:absolute;bottom:0;left:0;width:20px;height:30px"><span style="position:absolute;bottom:100%">BARRECHIFFRE 4</span></span></section>
<section style="height:30px"><span>SOUSLIBELLE texte</span><button style="position:absolute;inset:0;background:transparent;border:0;text-align:right">Libellé à droite</button></section>
<section style="overflow:hidden"><div style="transform:translateX(-120px)">GLISSE ligne balayée pour montrer Supprimer, texte qui sort à gauche</div></section>
<section><div style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"><span>PARENTPOINTS texte long dans un span, « … » posés par le parent</span></div></section>
<section style="height:40px"><span>SOUSBULLE légende du dessin</span><div class="btip" style="position:absolute;inset:0;background:#333;color:#fff">bulle du muscle touché</div></section>
<section><span class="boite" style="display:inline-block;height:14px;line-height:28px;font-size:12px;padding:0 4px">PASTILLEA1</span></section>
<section><div style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;width:120px"><span style="display:block;overflow:hidden;max-height:2.6em">LIMITEPARENT texte long sur plusieurs lignes coupé par la limite de lignes du parent</span></div></section>
<div class="fixe">BARRE fixe</div>
<section style="position:relative;top:0">SOUSBARRE</section>
</body></html>"""

DEFAUTS = {'net': 'COUPENET', 'cadre': 'CADRE', 'boite': 'BOITE', 'ecrase': 'ECRASE', 'cache': 'CACHE',
           'chevauche': 'CHEVAUCHE', 'colles': 'COLLE', 'hors': 'HORS'}
ECARTES = ['POINTS', 'LIMITE', 'LECTEUR', 'FERME', 'SOUSBOUTON', 'SOUSLISTE', 'BANDE', 'BARRE', 'SOUSBARRE', 'CODEA', 'BARRECHIFFRE',
           'SOUSLIBELLE', 'GLISSE', 'PARENTPOINTS', 'SOUSBULLE', 'PASTILLEA1', 'LIMITEPARENT']


R = Results('Mesures de mise en page')


def o_mesures(bench):
    page = bench.browser('chromium').new_page(viewport={'width': 390, 'height': 844})
    page.set_content(PAGE)
    # la barre fixe posée sur « SOUSBARRE » : le contenu défile dessous
    page.evaluate("() => { const s = [...document.querySelectorAll('section')].pop(); s.style.top = (innerHeight - 30 - s.getBoundingClientRect().top) + 'px'; }")
    vus = [(c['cle'], c['nom'] + ' ' + c['detail']) for c in page.evaluate(MESURE_JS, {})]
    for cle, mot in DEFAUTS.items():
        R.check(any(k == cle and mot in t for k, t in vus), f'défaut vu : {cle} « {mot} »')
    for mot in ECARTES:
        faux = [f'{k} ({t[:90]})' for k, t in vus if mot in t]
        R.check(not faux, f'fausse alerte écartée : « {mot} » {faux}')
    # Piège texte : les « … » comptent comme un texte coupé
    avec = page.evaluate(MESURE_JS, {'ellipse': True})
    R.check(any(c['cle'] == 'ellipse' and 'POINTS' in c['nom'] for c in avec), 'ellipse=True : « POINTS » vu comme coupé')
    page.close()


run_main(R, [], once=[o_mesures])
