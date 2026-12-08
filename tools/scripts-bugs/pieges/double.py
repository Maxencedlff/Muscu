"""double : chaque toucher devient un double toucher rapide sur la même cible (doigt qui rebondit, impatience).

Avant chaque clic ou toucher (pas les cases à cocher : deux touchers les remettent comme avant, c'est voulu), le piège
retient le centre de la cible. 80 ms après le premier, si la même cible est toujours sous le doigt (même élément, ou
bouton redessiné avec les mêmes data-* : action, exercice, série, identifiant), il touche une deuxième fois au même endroit, comme un vrai
doigt (souris au point, pas un clic Playwright qui attendrait). Si la cible a disparu ou est couverte (feuille
ouverte), rien : ce n'est plus le même bouton.

Le faux serveur des tests répond en 0 ms : un vrai double toucher arrive pendant l'appel réseau du premier, et les gardes
de l'app (« busy ») le bloquent. Sans latence, le 2e toucher tombait APRÈS la réponse et refaisait un envoi légitime
(faux positifs de l'essai du 07/12 : coach_request_submit, add_comment, coach_plan_save). Le piège donne donc 400 ms à
chaque appel (bugs.RESEAU_JS), comme une bonne 4G.

Cibles exclues, parce que deux touchers y font deux choses voulues : les bascules (aria-pressed, aria-checked,
aria-expanded, rôles switch, checkbox, radio, tab), les zones où le double toucher est un geste (data-like-zone : ❤️ sur
la séance d'un ami, comme Instagram), les boutons qui s'ajoutent ou se répètent par nature (data-action
en *add*, *plus*, *minus*, *inc*, *dec*, *step*, attributs data-step, data-wstep, data-qstep, data-d, id en Inc/Dec,
texte « + » ou « − ») : deux « +10 pompes » font 20, c'est voulu ; « Retour » (deux touchers remontent deux écrans) ;
les flèches et « Suivant » (data-dir, actions en *next*, *prev*, *week*, *month* : deux touchers avancent de deux, comme
une page de bienvenue d'iOS).
Réglages, annulations et suppressions refaits à l'identique (set_*, cancel_*, remove_*…) et lectures ne comptent pas
comme envois en double : sans effet de plus côté serveur.

Ce qu'il cherche ensuite, à chaque geste :
  - envoi en double : deux appels identiques de suite au faux serveur (window.__sb.calls) qui écrivent (pas les lectures) ;
  - doublon dans les données : un élément apparu deux fois de plus dans un tableau du stockage (séance, série, message,
    repas…), en ignorant identifiants et horodatages. Seulement les tableaux à un chemin sans indice (history,
    messages…) : un nouvel élément en tête décale les indices, et comparer history/13 avant et après comparait deux
    séances différentes (faux positif de l'essai).
"""
import collections
import json
import re

from bugs import RESEAU_JS, PiegeBase, ev, json_ou_rien, repos, reseau, sans_volatil, stockage

LATENCE_MS = 400

# Lectures et réglages idempotents (refaits à l'identique, sans effet de plus) : jamais des doublons
LECTURE = re.compile(r'(^set_|_set_|cancel|remove|delete|unblock|leave|^profile_|photos$|state|list|get|feed|search|preview|status|^my_|inbox|threads|overview|seen|mark|badge|refresh|'
                     r'idtoken|getSession|sessions$|messages$|reactions$|activity|weights$|measures$|diet$|check)', re.I)

CIBLE_JS = r"""el => {
  // Rien de touchable sous le doigt (fond de page, « click body » pour fermer le clavier) : pas d'action à doubler, et un
  // double clic y sélectionne un mot (faux positif du 08/12 : « / » du site du coach tapé dans la sélection)
  const b = el.closest('button, a, [role], [data-action], input, label');
  if (!b) { window.__bugCible = null; return false; }
  const act = (el.closest('[data-action]') || {}).dataset?.action || '';
  const txt = (b.textContent || '').trim();
  const attrs = [...b.attributes].map(a => a.name + '=' + a.value).join(' ');
  if (/\b(data-(w|q)?step|data-d=|data-dir=|id=\S*(inc|dec|plus|minus)\b)/i.test(attrs) || /^(back|close|cancel|sheet-close)$/.test(act)
      || /(next|prev|week|month)/i.test(act)
      || b.closest('[aria-pressed], [aria-checked], [aria-expanded], [role=switch], [role=checkbox], [role=radio], [role=tab], [role=option], [data-like-zone]')
      || /^(input|select)$/i.test(b.tagName) || /(add|plus|minus|inc|dec|step|more|less|stepper|toggle|fav|like|react)/i.test(act)
      || /^[+\-−–]/.test(txt)) { window.__bugCible = null; return false; }
  window.__bugCible = { el, act: window.__bugSig(el.closest('[data-action]')) }; return true; }"""
# Même cible au 2e toucher : le même élément, ou le bouton redessiné avec EXACTEMENT les mêmes data-* (action, exercice,
# série, identifiant…). Comparer data-action et data-id seuls prenait le ✓ de la série 1 pour celui de la série 2
# (aucun data-id, le défilement vers la série 1 l'amenait sous le doigt) : faux positif de l'essai du 07/12 (t_views).
MEME_JS = r"""([x, y]) => { const c = window.__bugCible; const e = document.elementFromPoint(x, y);
  if (!c || !e) return false;
  if (c.el.isConnected && (c.el === e || c.el.contains(e))) return true;
  const a = e.closest('[data-action]');
  return !!c.act && !!a && window.__bugSig(a) === c.act; }"""
# Signature d'une cible : ses data-* et ceux de ses ancêtres (5 au plus qui en portent) : « Supprimer » de la ligne 5 et
# celui de la ligne 6 venue à sa place ont le même data-action, pas la même ligne (data-i, data-id sur la ligne :
# faux positifs du 08/12, éditeur de programme et Mes programmes)
SIG_JS = r"""(() => { window.__bugSig = n => { const out = [];
  for (let k = 0; n && n !== document.body && k < 5; n = n.parentElement) {
    const d = Object.entries(n.dataset || {}); if (d.length) { out.push(d.sort()); k++; } }
  return JSON.stringify(out); }; })();"""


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
        if re.search(r'/\d+(/|$)', p) or p not in av or len(l) < len(av[p]) + 2:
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

    def preparer_contexte(self, ctx):
        ctx.add_init_script(RESEAU_JS)
        ctx.add_init_script(SIG_JS)

    def avant_action(self, action):
        action.infos['ok'] = False
        if action.methode not in ('click', 'tap') or action.locator is None:
            return
        page = action.page
        try:
            reseau(page, False, LATENCE_MS)
            loc = action.locator
            box = loc.bounding_box(timeout=5000)
            if not box:
                return
            if not loc.evaluate(CIBLE_JS, timeout=2000):
                return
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
