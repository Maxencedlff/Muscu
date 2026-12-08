"""Rapport « Scripts bugs » : rassemble les resultat.json d'un dossier (et de ses sous-dossiers : artefacts des parts de la
CI) en rapport.md et rapport.html, captures liées en chemins relatifs.

    python3 tools/scripts-bugs/rapport.py <dossier>
"""
import glob
import html
import json
import os
import re
import sys

ORDRE = ('signal', 'piège', 'faible', 'attendu', 'hors_sujet', 'instable', 'normal')
NOMS = {'signal': 'Signalé par le piège', 'piège': 'Vérifications en échec seulement sous le piège (à trier)',
        'faible': 'Signaux faibles', 'attendu': 'Pendant la coupure (attendus : l\'app renvoie au retour du réseau)',
        'hors_sujet': 'Hors sujet (vérifications du test écrites pour un autre réglage, ex. texte de taille normale)', 'instable': 'Instables', 'normal': 'Normaux (échouent aussi sans piège)'}


def classe(c):
    if c['type'] == 'signal':
        return 'faible' if c.get('gravite') == 'faible' else 'signal'
    return c['classe']


def charger(dossier):
    # Captures retrouvées par leur nom de fichier (unique : processus et numéro d'événement) : les artefacts de la CI
    # gardent des chemins absolus du conteneur, différents d'un job à l'autre
    images = {os.path.basename(f): os.path.relpath(f, dossier)
              for f in glob.glob(os.path.join(dossier, '**', 'captures', '*.png'), recursive=True)}
    res = []
    for f in sorted(glob.glob(os.path.join(dossier, '**', 'resultat.json'), recursive=True)):
        with open(f, encoding='utf-8') as fh:
            r = json.load(fh)
        for c in r['constats']:
            if c.get('capture'):
                c['capture'] = images.get(os.path.basename(c['capture']), '')
            c['classe'] = classe(c)
        res.append(r)
    return res


def titre(c):
    t = c.get('titre') or c.get('label') or c.get('message') or ''
    if c['type'] == 'erreur_js':
        t = 'erreur JS : ' + t
    return t


def groupe(c):
    return re.sub(r'\s+', ' ', re.sub(r'\d+', '#', titre(c)))[:90] if c['type'] != 'signal' else c['titre']


def ecrire(dossier):
    res = charger(dossier)
    par_piege = {}
    for r in res:
        p = par_piege.setdefault(r['piege'], {'tests': 0, 'etapes': 0, 'declenches': 0, 'duree': 0, 'parts': [], 'constats': [], 'erreurs_piege': []})
        for k in ('tests', 'etapes', 'declenches', 'duree'):
            p[k] += r[k]
        p['parts'].append(r['part'] or 'tout')
        p['constats'] += r['constats']
        p['erreurs_piege'] += r.get('erreurs_piege', [])
    md = ['# Scripts bugs', '', f'Graine : {res[0]["graine"] if res else "?"}. « Signalé » : vu par le piège lui-même (saisie perdue, '
          'doublon, texte coupé…). « À trier » : vérification du test absente sans piège et revenue au rejeu (le piège change '
          'ce que le test attend, ou révèle un bug). « Attendus » : vérifiés pendant la coupure ou la lenteur (l\'app renvoie au retour du '
          'réseau). « Hors sujet » : vérification du test écrite pour un autre réglage (texte de taille normale sous texte). « Instable » : ni sans piège ni au rejeu. « Normal » : échoue aussi sans piège.', '',
          '| Piège | Tests | Gestes | Déclenchés | Signalés | À trier | Faibles | Attendus | Hors sujet | Instables | Normaux |', '|---|---|---|---|---|---|---|---|---|---|---|']
    for nom, p in par_piege.items():
        n = {c: sum(1 for x in p['constats'] if x['classe'] == c) for c in ORDRE}
        md.append(f'| {nom} | {p["tests"]} | {p["etapes"]} | {p["declenches"]} | ' + ' | '.join(str(n[c]) for c in ORDRE) + ' |')
    h = ['<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Scripts bugs</title>',
         '<style>:root{color-scheme:light dark;--fond:#fff;--texte:#111;--doux:#666;--ligne:#ddd;--accent:#e8590c}'
         '@media (prefers-color-scheme:dark){:root{--fond:#000;--texte:#eee;--doux:#999;--ligne:#333}}'
         'body{background:var(--fond);color:var(--texte);font:15px/1.45 -apple-system,system-ui,sans-serif;margin:0 auto;max-width:1100px;padding:16px}'
         'table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--ligne);padding:4px 6px;text-align:left;vertical-align:top}'
         'details{border-bottom:1px solid var(--ligne);padding:6px 0}summary{cursor:pointer}code{font-size:12px;word-break:break-all}'
         'img{max-width:260px;border:1px solid var(--ligne)}.doux{color:var(--doux)}.n{color:var(--accent);font-weight:600}</style>',
         '<h1>Scripts bugs</h1>', f'<p class="doux">{html.escape(md[2])}</p>', '<table><tr><th>Piège<th>Tests<th>Gestes<th>Déclenchés<th>Signalés<th>À trier<th>Faibles<th>Attendus<th>Hors sujet<th>Instables<th>Normaux</tr>']
    for nom, p in par_piege.items():
        n = {c: sum(1 for x in p['constats'] if x['classe'] == c) for c in ORDRE}
        h.append(f'<tr><td>{html.escape(nom)}<td>{p["tests"]}<td>{p["etapes"]}<td>{p["declenches"]}<td class="n">{n["signal"]}<td>' + '<td>'.join(str(n[c]) for c in ORDRE[1:]) + '</tr>')
    h.append('</table>')
    for nom, p in par_piege.items():
        md += ['', f'## {nom} (parts : {", ".join(sorted(set(p["parts"])))}, {p["duree"]} s)']
        h.append(f'<h2>{html.escape(nom)}</h2>')
        if p['erreurs_piege']:
            md.append(f'Erreurs du piège lui-même : {len(p["erreurs_piege"])} (ex. {p["erreurs_piege"][0]["message"][:150]})')
            h.append(f'<p class="doux">Erreurs du piège lui-même : {len(p["erreurs_piege"])} (ex. {html.escape(p["erreurs_piege"][0]["message"][:150])})</p>')
        for classe in ORDRE:
            cs = [c for c in p['constats'] if c['classe'] == classe]
            if not cs:
                continue
            groupes = {}
            for c in cs:
                groupes.setdefault(groupe(c), []).append(c)
            md += ['', f'### {NOMS[classe]} ({len(cs)})']
            h.append(f'<h3>{NOMS[classe]} ({len(cs)})</h3>')
            for g, lst in sorted(groupes.items(), key=lambda x: -len(x[1])):
                md.append(f'- **{g}** ({len(lst)})')
                h.append(f'<details{" open" if classe == "signal" else ""}><summary><b>{html.escape(g)}</b> <span class="doux">({len(lst)})</span></summary>')
                for c in lst[:12 if classe != 'normal' else 3]:
                    lieu = f'{c["fichier"]} › {c["test"]} [{c["appareil"] or "unique"} {c["theme"]}]'
                    det = c.get('details') or ''
                    md.append(f'  - {lieu}, étape {c["etape"]} ({c.get("action", "")}) : {titre(c)[:200]} {det[:200]}'
                              f'{" — reproduit" if c.get("reproduit") else ""}{" — capture " + c["capture"] if c.get("capture") else ""}'
                              f'{chr(10) + "    `" + c["rejouer"] + "`" if c.get("rejouer") else ""}')
                    img = f'<a href="{html.escape(c["capture"])}"><img loading="lazy" src="{html.escape(c["capture"])}"></a>' if c.get('capture') else ''
                    journal = '<br>'.join(html.escape(j) for j in c.get('journal', [])[-5:])
                    h.append(f'<table><tr><td style="width:60%"><b>{html.escape(lieu)}</b>, étape {c["etape"]}'
                             f'{" · <span class=n>reproduit</span>" if c.get("reproduit") else ""}<br>{html.escape(titre(c)[:400])}'
                             f'<br><span class="doux">{html.escape(det[:600])}</span><br><span class="doux">{journal}</span>'
                             f'<br><code>{html.escape(c.get("rejouer", ""))}</code><td>{img}</tr></table>')
                if len(lst) > (12 if classe != 'normal' else 3):
                    md.append(f'  - … et {len(lst) - (12 if classe != "normal" else 3)} autres')
                h.append('</details>')
    with open(os.path.join(dossier, 'rapport.md'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(md) + '\n')
    with open(os.path.join(dossier, 'rapport.html'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(h) + '\n')


if __name__ == '__main__':
    ecrire(sys.argv[1] if len(sys.argv) > 1 else '.')
