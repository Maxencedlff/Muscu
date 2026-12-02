"""Accès à App Store Connect et au dossier des codes : la seule partie qui touche au réseau et au disque.

- Le client réutilise ~/.config/apple/asc.py (jeton ES256 de la clé Admin) ; rien de secret n'est dans le dépôt.
- Les codes reçus d'Apple vont dans ~/.config/mdlf/codes/<campagne>/ (dossier 700, fichiers 600), JAMAIS dans le dépôt.
"""
import importlib.util
import json
import os
import urllib.error
import urllib.request

ASC_PY = os.environ.get('ASC_PY', os.path.expanduser('~/.config/apple/asc.py'))
HOTE = 'https://api.appstoreconnect.apple.com'


def racine_codes():
    """Lu à chaque appel : les tests le dirigent vers un dossier temporaire (MDLF_CODES_DIR)."""
    return os.environ.get('MDLF_CODES_DIR', os.path.expanduser('~/.config/mdlf/codes'))


class AscReel:
    """get / post en JSON, get_brut pour le CSV des codes et les rapports compressés."""

    def __init__(self, chemin=ASC_PY):
        spec = importlib.util.spec_from_file_location('asc', chemin)
        self.asc = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.asc)

    def get(self, chemin):
        return self.asc.call('GET', chemin.replace(HOTE, ''))

    def post(self, chemin, corps):
        return self.asc.call('POST', chemin, corps)

    def get_brut(self, chemin, accept='*/*'):
        req = urllib.request.Request(HOTE + chemin.replace(HOTE, ''),
                                     headers={'Authorization': 'Bearer ' + self.asc.token(), 'Accept': accept})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()


def tout_lire(client, chemin):
    """Suit la pagination d'Apple (links.next). Rend (data, included)."""
    data, inclus = [], []
    while chemin:
        st, js = client.get(chemin)
        if st != 200:
            raise RuntimeError(f'GET {chemin} : {st} {json.dumps(js, ensure_ascii=False)[:300]}')
        data += js.get('data', [])
        inclus += js.get('included', [])
        chemin = (js.get('links') or {}).get('next')
    return data, inclus


# ── Fichiers privés ──────────────────────────────────────

def dossier_prive(*parts):
    d = os.path.join(racine_codes(), *parts)
    os.makedirs(d, mode=0o700, exist_ok=True)
    os.chmod(d, 0o700)
    os.chmod(racine_codes(), 0o700)
    return d


def ecrire_prive(chemin, contenu):
    """Écrit en 600 dès la création (jamais un instant lisible par d'autres)."""
    if isinstance(contenu, str):
        contenu = contenu.encode()
    fd = os.open(chemin, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, contenu)
    finally:
        os.close(fd)
    os.chmod(chemin, 0o600)
    return chemin
