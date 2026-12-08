"""Scripts bugs : lance la suite E2E (tests/run_all.py) sous chaque piège, trie les échecs et écrit le rapport.

    python3 tools/scripts-bugs/lancer.py --pieges tue,double,horloge:minuit [--part 1/4] [--graine 7] [lot ...]

Pour chaque piège :
  1. la suite (ou les lots donnés, ou la part k/N de PPL_SHARD) tourne avec PPL_BUG=<piège>, sans nouvel essai ;
  2. chaque processus où quelque chose cloche (vérification en échec, erreur JS, signal du piège, processus planté) est
     rejoué deux fois, seul : SANS piège (PPL_BUG=aucun : témoin) et AVEC le même piège et la même graine (rejeu) ;
  3. tri de chaque constat :
       - « normal » : l'échec existe aussi sans piège (la suite échoue déjà, ce n'est pas le piège) ;
       - « piège » : absent du témoin et revenu au rejeu (dû au piège, reproductible) ;
       - « instable » : absent du témoin et du rejeu (hasard de la machine, ou piège sensible au minutage) ;
       - « attendu » : vérification faite pendant que le piège agit (réseau coupé ou lent, ou au geste qui le rétablit) :
         le test vérifie un envoi que l'app fera au retour du réseau ; seules celles d'après comptent « à trier » ;
       - « hors sujet » : vérification que le piège déclare écrite pour un autre réglage (Piege.hors_sujet : sous texte,
         les tests écrits pour le texte de taille normale) : ni bug de l'app ni à trier ;
     un signal du piège (saisie perdue, doublon, texte coupé…) est toujours « piège », reproduit ou non ;
  4. resultat.json dans --sortie/<piège>/, captures comprises, puis rapport.md et rapport.html (rapport.py).
Environnement repris tel quel : PPL_URL, PPL_DEVICES, PPL_THEMES, PPL_JOBS, PPL_OLD_URL…

Site du coach (tests/test_coach_web*.py, hors de run_all.py) : lot « coach » (seul ou avec d'autres lots), et toujours
quand aucun lot n'est donné (toute la suite). Chaque fichier
tourne seul, dans un seul moteur (PPL_ENGINES, défaut chromium), PPL_JOBS à la fois ; la part k/N en prend un sur N.
"""
import argparse
import concurrent.futures
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import time

ICI = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.normpath(os.path.join(ICI, '..', '..', 'tests'))
sys.path.insert(0, ICI)
import rapport  # noqa: E402


def norm(texte):
    """Libellé sans ses valeurs (nombres, listes, dicts) : le même échec, rejoué, a la même clé."""
    t = re.sub(r'\[[^\]]*\]?|\{[^}]*\}?|\([^)]*\)?|\d+([.,]\d+)?', '', str(texte))
    return re.sub(r'\s+', ' ', t).strip()[:120]


def evenements(scratch):
    out = []
    for f in sorted(glob.glob(os.path.join(scratch, 'scripts-bugs', 'evenements', '*.jsonl'))):
        with open(f, encoding='utf-8') as fh:
            for ligne in fh:
                try:
                    out.append(json.loads(ligne))
                except ValueError:
                    pass
    return out


def processus(e):
    """Processus de run_all.py d'un événement : (fichier, appareil, thème), ou (fichier, 'unique', '')."""
    return (e['fichier'], e['appareil'] or 'unique', e['theme'] if e['appareil'] else '')


def cle(e):
    texte = e.get('label') or e.get('message') or e.get('titre') or ''
    return (e['fichier'], e['test'], e['appareil'], e['theme'], e['type'], norm(texte))


def lancer_processus(proc, env_bug, scratch, timeout):
    fichier, appareil, theme = proc
    env = {**os.environ, **env_bug, 'PPL_SCRATCH': scratch}
    env.pop('PPL_SHARD', None)
    if fichier.startswith('test_coach_web'):
        env.setdefault('PPL_ENGINES', 'chromium')
    if appareil == 'unique':
        env['PPL_ONCE'] = '1'
        env.pop('PPL_DEV', None), env.pop('PPL_THEME', None)
    else:
        env.update(PPL_DEV=appareil, PPL_THEME=theme)
        env.pop('PPL_ONCE', None)
    try:
        r = subprocess.run([sys.executable, '-u', fichier], cwd=TESTS, env=env, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, text=True, timeout=timeout)
        return r.returncode, r.stdout
    except subprocess.TimeoutExpired as e:
        return 124, (e.stdout or b'').decode() if isinstance(e.stdout, bytes) else (e.stdout or '')


def fichiers_coach(part):
    """test_coach_web*.py ; la part k/N en prend un sur N (test_coach_web.py construit lui-même dist-coach/, le seul à le lire)."""
    fs = sorted(os.path.basename(f) for f in glob.glob(os.path.join(TESTS, 'test_coach_web*.py')))
    if part:
        k, n = (int(x) for x in part.split('/'))
        fs = [f for i, f in enumerate(fs) if i % n == k - 1]
    return fs


def lancer_coach(env, part, log):
    """Fichiers du site du coach, chacun dans son processus. Rend les lignes de sortie (même forme que run_all.py)."""
    fs = fichiers_coach(part)
    env = {**env, 'PPL_ENGINES': os.environ.get('PPL_ENGINES', 'chromium')}
    env.pop('PPL_SHARD', None)
    sortie = []

    def un(f):
        r = subprocess.run([sys.executable, '-u', f], cwd=TESTS, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        return f, r.returncode, r.stdout
    with concurrent.futures.ThreadPoolExecutor(int(os.environ.get('PPL_JOBS', '3'))) as ex:
        resultats = list(ex.map(un, fs))
    for f, code, out in resultats:
        log.write(f'─── {f}\n{out}')
        sortie += [x + '\n' for x in out.splitlines() if x.startswith('  BUG')]
        ligne = f'═══ {f} [unique] : {"processus OK" if code == 0 else "ÉCHEC"}\n'
        sortie.append(ligne)
        print(ligne.rstrip(), flush=True)
    return sortie


def un_piege(spec, args, sortie):
    nom = spec.replace(':', '-')
    dossier = os.path.join(sortie, nom)
    shutil.rmtree(dossier, ignore_errors=True)
    os.makedirs(dossier)
    # Fichiers de travail des tests (PPL_SCRATCH) hors du dossier de sortie : sur GitHub, la sortie est dans le dépôt, et
    # t_service_worker, qui recopie le dépôt dans PPL_SCRATCH, s'y recopiait lui-même sans fin (« normal » à l'essai du 07/12)
    travail = os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'scripts-bugs-travail', nom)
    shutil.rmtree(travail, ignore_errors=True)
    principal = os.path.join(travail, 'principal')
    env = {**os.environ, 'PPL_BUG': spec, 'PPL_BUG_GRAINE': str(args.graine), 'PPL_RETRY': '0', 'PPL_SCRATCH': principal}
    if args.part:
        env['PPL_SHARD'] = args.part
    t0 = time.time()
    print(f'\n━━━ Piège {spec} (graine {args.graine}) ━━━', flush=True)
    coach = 'coach' in args.lots or not args.lots   # toute la suite : site du coach compris
    lots = [x for x in args.lots if x != 'coach']
    sortie_run = []
    with open(os.path.join(dossier, 'run_all.log'), 'w', encoding='utf-8') as log:
        if lots or not args.lots:   # lots de l'app demandés, ou toute la suite
            p = subprocess.Popen([sys.executable, '-u', 'run_all.py', *lots], cwd=TESTS, env=env,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            for ligne in p.stdout:
                log.write(ligne)
                sortie_run.append(ligne)
                if ligne.startswith('═══') or ligne.startswith('  BUG') or 'processus OK' in ligne:
                    print(ligne.rstrip(), flush=True)
            p.wait()
        if coach:
            sortie_run += lancer_coach(env, args.part, log)
    evts = evenements(principal)
    # PPL_BUG_CAPTURES=1 (piège texte) : chaque écran relevé, gardé pour être regardé (artefact, dossier ecrans/)
    if os.environ.get('PPL_BUG_CAPTURES'):
        for f in glob.glob(os.path.join(principal, 'scripts-bugs', 'captures', '*-ecran-*.png')):
            os.makedirs(os.path.join(dossier, 'ecrans'), exist_ok=True)
            shutil.copy(f, os.path.join(dossier, 'ecrans', os.path.basename(f)))
    # Processus plantés sans un mot du moteur (délai dépassé, import) : notés tels quels
    plantes = []
    for ligne in sortie_run:
        mm = re.match(r'═══ (test_\w+\.py) \[([^\]]+)\] : ÉCHEC', ligne)
        if mm:
            f, lab = mm.group(1), mm.group(2).split(' INSTABLE')[0]
            if lab == 'unique':
                plantes.append((f, 'unique', ''))
            else:
                dev, _, th = lab.rpartition('-')
                plantes.append((f, dev, th))
    a_rejouer = sorted({processus(e) for e in evts if e['type'] in ('echec', 'erreur_js', 'signal')} | set(plantes))
    print(f'{len(a_rejouer)} processus à rejouer (témoin sans piège, puis rejeu)', flush=True)

    temoin, rejeu = set(), set()
    def rejouer(proc):
        tag = re.sub(r'\W+', '_', '-'.join(proc))
        s1 = os.path.join(travail, 'temoin', tag)
        s2 = os.path.join(travail, 'rejeu', tag)
        c1, _ = lancer_processus(proc, {'PPL_BUG': 'aucun', 'PPL_BUG_GRAINE': str(args.graine)}, s1, args.timeout)
        c2, _ = lancer_processus(proc, {'PPL_BUG': spec, 'PPL_BUG_GRAINE': str(args.graine)}, s2, args.timeout)
        return proc, c1, evenements(s1), evenements(s2)
    codes_temoin = {}
    with concurrent.futures.ThreadPoolExecutor(int(os.environ.get('PPL_JOBS', '3'))) as ex:
        for proc, c1, e1, e2 in ex.map(rejouer, a_rejouer):
            codes_temoin[proc] = c1
            temoin |= {cle(e) for e in e1 if e['type'] in ('echec', 'erreur_js')}
            rejeu |= {cle(e) for e in e2}

    constats = []
    for e in evts:
        if e['type'] not in ('echec', 'erreur_js', 'signal'):
            continue
        k = cle(e)
        if e['type'] == 'signal':
            e['classe'] = 'piège'
        elif k in temoin:
            e['classe'] = 'normal'
        elif e.get('hors_sujet'):
            e['classe'] = 'hors_sujet'   # test écrit pour un autre réglage (Piege.hors_sujet), raison dans l'événement
        elif e.get('pendant'):
            e['classe'] = 'attendu'   # vérifié pendant la coupure (ou au geste qui la finit) : l'app renverra plus tard
        else:
            e['classe'] = 'piège' if k in rejeu else 'instable'
        e['reproduit'] = k in rejeu
        if e.get('capture'):
            src = os.path.join(principal, 'scripts-bugs', e['capture'])
            if os.path.exists(src):
                dst = os.path.join(dossier, 'captures', os.path.basename(src))
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copy(src, dst)
                e['capture'] = os.path.relpath(dst, sortie)
        e['rejouer'] = commande(e, spec, args.graine)
        constats.append(e)
    vus = {processus(e) for e in evts}
    for proc in plantes:
        if proc not in vus or not any(processus(e) == proc and e['type'] in ('echec', 'erreur_js', 'signal') for e in evts):
            constats.append({'type': 'echec', 'piege': spec.partition(':')[0], 'variante': spec.partition(':')[2], 'graine': str(args.graine),
                             'fichier': proc[0], 'test': '(processus)', 'appareil': proc[1], 'theme': proc[2], 'etape': 0, 'action': '',
                             'label': 'processus en échec sans vérification notée (délai, plantage)',
                             'classe': 'normal' if codes_temoin.get(proc, 0) != 0 else 'piège', 'reproduit': False, 'rejouer': ''})
    bilans = [e for e in evts if e['type'] == 'bilan']
    res = {'piege': spec, 'graine': args.graine, 'part': args.part or '', 'lots': args.lots, 'duree': round(time.time() - t0),
           'tests': len(bilans), 'etapes': sum(b['etapes'] for b in bilans), 'declenches': sum(b['declenches'] for b in bilans),
           'erreurs_piege': [e for e in evts if e['type'] == 'erreur_piege'][:50],
           'processus_rejoues': len(a_rejouer), 'constats': constats}
    with open(os.path.join(dossier, 'resultat.json'), 'w', encoding='utf-8') as fh:
        json.dump(res, fh, ensure_ascii=False, indent=1)
    shutil.rmtree(travail, ignore_errors=True)
    n = {c: sum(1 for x in constats if x['classe'] == c) for c in ('piège', 'normal', 'instable')}
    print(f'Piège {spec} : {res["tests"]} tests, {res["declenches"]} déclenchements ; constats : {n["piège"]} dus au piège, '
          f'{n["normal"]} normaux, {n["instable"]} instables ({res["duree"]} s)', flush=True)
    return res


def commande(e, spec, graine):
    env = f"PPL_BUG={spec} PPL_BUG_GRAINE={graine} "
    env += f"PPL_DEV='{e['appareil']}' PPL_THEME={e['theme']} " if e['appareil'] else 'PPL_ONCE=1 '
    return f"{env}python3 tests/{e['fichier']} {e['test']}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--pieges', default='tue,double,horloge:minuit', help='pièges séparés par des virgules (nom[:variante])')
    ap.add_argument('--part', default='', help='part k/N de la suite (PPL_SHARD)')
    ap.add_argument('--graine', type=int, default=int(os.environ.get('PPL_BUG_GRAINE') or 1))
    ap.add_argument('--sortie', default=os.path.join(os.environ.get('PPL_SCRATCH', '/tmp/ppl-tests'), 'scripts-bugs-rapport'))
    ap.add_argument('--timeout', type=int, default=600, help='délai par processus rejoué (s)')
    ap.add_argument('lots', nargs='*')
    args = ap.parse_args()
    os.makedirs(args.sortie, exist_ok=True)
    for spec in [s.strip() for s in args.pieges.split(',') if s.strip()]:
        un_piege(spec, args, args.sortie)
    rapport.ecrire(args.sortie)
    print(f'\nRapport : {os.path.join(args.sortie, "rapport.html")}')


if __name__ == '__main__':
    main()
