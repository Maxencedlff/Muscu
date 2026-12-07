"""double : chaque toucher devient un double toucher rapide sur la même cible (doigt qui rebondit, impatience).

Avant chaque clic ou toucher (pas les cases à cocher : deux touchers les remettent comme avant, c'est voulu), le piège
retient le centre de la cible. 80 ms après le premier, si la même cible est toujours sous le doigt (même élément, ou
bouton redessiné avec le même data-action et data-id), il touche une deuxième fois au même endroit, comme un vrai
doigt (souris au point, pas un clic Playwright qui attendrait). Si la cible a disparu ou est couverte (feuille
ouverte), rien : ce n'est plus le même bouton.

Ce qu'il cherche ensuite, à chaque geste :
  - envoi en double : deux appels identiques de suite au faux serveur (window.__sb.calls) qui écrivent (pas les lectures) ;
  - doublon dans les données : un élément apparu deux fois de plus dans un tableau du stockage (séance, série, message,
    repas…), en ignorant identifiants et horodatages.
"""
import collections
import json
import re

from bugs import PiegeBase, ev, json_ou_rien, repos, stockage

LECTURE = re.compile(r'(state|list|get|feed|search|preview|status|^my_|inbox|threads|overview|seen|mark|badge|refresh|'
                     r'idtoken|getSession|sessions$|messages$|reactions$|activity|weights$|measures$|diet$|check)', re.I)
VOLATIL = re.compile(r'^(id|uid|_id|key|at|ts|t|date|day|time|when|sid|cid|clientId|created.*|updated.*|start.*|end.*|sent.*|seen.*)$', re.I)

CIBLE_JS = r"""el => { window.__bugCible = { el, action: (el.closest('[data-action]') || {}).dataset?.action || '',
  id: (el.closest('[data-id]') || {}).dataset?.id || '' }; }"""
MEME_JS = r"""([x, y]) => { const c = window.__bugCible; const e = document.elementFromPoint(x, y);
  if (!c || !e) return false;
  if (c.el.isConnected && (c.el === e || c.el.contains(e))) return true;
  const a = e.closest('[data-action]');
  return !!c.action && !!a && a.dataset.action === c.action && ((e.closest('[data-id]') || {}).dataset?.id || '') === c.id; }"""


def sans_volatil(v):
    if isinstance(v, dict):
        return {k: sans_volatil(x) for k, x in v.items() if not VOLATIL.match(k)}
    if isinstance(v, list):
        return [sans_volatil(x) for x in v]
    return v


def listes(v, chemin, out):
    if isinstance(v, list):
        out[chemin] = v
        for i, x in enumerate(v):
            listes(x, f'{chemin}/{i}', out)
    elif isinstance(v, dict):
        for k, x in v.items():
            listes(x, f'{chemin}/{k}', out)
    return out


def doublons(st_avant, st_apres):
    av, ap = {}, {}
    for k, v in st_avant.items():
        j = json_ou_rien(v)
        if j is not None:
            listes(j, k, av)
    for k, v in st_apres.items():
        j = json_ou_rien(v)
        if j is not None:
            listes(j, k, ap)
    out = []
    for p, l in ap.items():
        if p not in av or len(l) < len(av[p]) + 2:
            continue
        cpt = lambda xs: collections.Counter(json.dumps(sans_volatil(x), sort_keys=True, ensure_ascii=False) for x in xs)
        a, b = cpt(av[p]), cpt(l)
        for x, n in b.items():
            if n - a.get(x, 0) >= 2:
                out.append((p, x[:200]))
    return out


class Piege(PiegeBase):
    nom = 'double'
    resume = 'Chaque toucher devient un double toucher rapide : rien ne doit partir ni s\'enregistrer deux fois'
    proba = 1.0

    def avant_action(self, action):
        action.infos['ok'] = False
        if action.methode not in ('click', 'tap') or action.locator is None:
            return
        page = action.page
        try:
            loc = action.locator
            box = loc.bounding_box(timeout=5000)
            if not box:
                return
            loc.evaluate(CIBLE_JS, timeout=2000)
        except Exception:
            return
        action.infos.update(ok=True, xy=[box['x'] + box['width'] / 2, box['y'] + box['height'] / 2], st=stockage(page),
                            appels=ev(page, '() => window.__sb && window.__sb.calls ? window.__sb.calls.length : -1'))

    def apres_action(self, action):
        if not action.infos.get('ok') or not self.m.tirage():
            return
        page = action.page
        try:
            page.wait_for_timeout(80)
            if not ev(page, MEME_JS, action.infos['xy']):
                return
            self.m.declenches += 1
            page.mouse.click(*action.infos['xy'])
        except Exception:
            return
        repos(page, 8000)
        n = action.infos['appels']
        if n >= 0:
            nouveaux = ev(page, 'n => (window.__sb && window.__sb.calls || []).slice(n)', n) or []
            vus = set()
            for a, b in zip(nouveaux, nouveaux[1:]):
                t = json.dumps(a, ensure_ascii=False)
                if a == b and t not in vus and not any(LECTURE.search(str(x)) for x in a[:2]):
                    vus.add(t)
                    self.m.signaler(page, 'envoi en double au serveur', t[:300])
        for p, x in doublons(action.infos['st'], stockage(page))[:4]:
            self.m.signaler(page, 'doublon dans les données', f'{p} : {x}')
