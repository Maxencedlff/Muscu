"""Catalogue des écrans de l'app pour chrono.py et responsive.py : comment ouvrir chacun.

Un écran = une entrée de SCREENS (js/ui/router.js et chaque SCREENS.set des fichiers de js/features/).
chrono.py lit la liste réelle dans la page (SCREENS.keys()) : un écran ajouté à l'app sans entrée ici est
signalé « non mesuré », jamais oublié en silence.

Champs d'un écran :
  onglet : onglet où il s'ouvre (train, history, progress, program, friends) ;
  route  : expression JS rendant la route passée à navigate() (paramètres compris), None pour la racine d'un
           onglet (alors ouverte par switchTab depuis un autre onglet, comme un toucher sur la barre) ;
  pile   : expression JS de la pile de départ (défaut : la racine de l'onglet) ;
  avant / apres : JS de préparation et de nettoyage, non mesurés.
Les identifiants des élèves viennent de window.__chronoIds (tools/chrono/appli.py, PREPARER).
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Ecran:
    nom: str
    onglet: str
    route: str | None = None
    pile: str | None = None
    avant: str = ''
    apres: str = ''


LEA = '__chronoIds.lea'
SEANCE = "if (!activeSession) startSession('push')"
FIN_SEANCE = 'if (activeSession) endSession()'

ECRANS = [
    # Racines des onglets
    Ecran('dashboard', 'train'),
    Ecran('history', 'history'),
    Ecran('stats', 'progress'),
    Ecran('my-programmes', 'program'),
    Ecran('friends', 'friends'),
    # Entraînement
    Ecran('session', 'train', "'session'", avant=SEANCE, apres=FIN_SEANCE),
    Ecran('summary', 'train', "(lastSummary = buildSummary(data.history[0]), 'summary')"),
    Ecran('settings', 'train', "'settings'"),
    Ecran('settings-design', 'train', "'settings-design'", pile="['dashboard', 'settings']"),
    Ecran('trash', 'train', "'trash'", pile="['dashboard', 'settings']"),
    Ecran('backup', 'train', "'backup'", pile="['dashboard', 'settings']"),
    Ecran('account', 'train', "'account'", pile="['dashboard', 'settings']"),
    Ecran('subscription', 'train', "'subscription'", pile="['dashboard', 'settings']"),
    Ecran('paywall', 'train', "makeRoute('paywall', 'offer')", pile="['dashboard', 'settings']"),
    Ecran('notifications', 'train', "'notifications'", pile="['dashboard', 'settings']"),
    Ecran('strava', 'train', "'strava'", pile="['dashboard', 'settings']"),
    Ecran('coach-devices', 'train', "'coach-devices'", pile="['dashboard', 'settings']"),
    Ecran('guide', 'train', "'guide'", pile="['dashboard', 'settings']"),
    Ecran('guide-topic', 'train', "makeRoute('guide-topic', 'abonnement-gerer')", pile="['dashboard', 'settings', 'guide']"),
    Ecran('nutrition', 'train', "'nutrition'"),
    Ecran('diet-settings', 'train', "'diet-settings'", pile="['dashboard', 'nutrition']"),
    Ecran('diet-foods', 'train', "'diet-foods'", pile="['dashboard', 'nutrition']"),
    Ecran('diet-plans', 'train', "'diet-plans'", pile="['dashboard', 'nutrition']"),
    Ecran('diet-plan', 'train', "makeRoute('diet-plan', 'd_masse01')", pile="['dashboard', 'nutrition', 'diet-plans']"),
    Ecran('diet-shop', 'train', "'diet-shop'", pile="['dashboard', 'nutrition']"),
    Ecran('diet-send', 'train', f"makeRoute('diet-send', 'd_masse01', {LEA})", pile="['dashboard', 'nutrition', 'diet-plans']"),
    Ecran('water-cups', 'train', "'water-cups'"),
    Ecran('defis-ended', 'train', "'defis-ended'"),
    Ecran('defi', 'train', "makeRoute('defi', Object.keys(data.defis || {})[0] || 'aucun')"),
    # Historique
    Ecran('history-detail', 'history', "makeRoute('history-detail', data.history[0].id)"),
    Ecran('add-session', 'history', "'add-session'"),
    # Progrès
    Ecran('stats-ex', 'progress', "makeRoute('stats-ex', data.programmes.ppl.exercises.push[0].id)"),
    Ecran('stats-group', 'progress', "makeRoute('stats-group', MUSCLE_GROUPS[0].id)"),
    Ecran('stats-overview', 'progress', "'stats-overview'"),
    Ecran('stats-muscles', 'progress', "'stats-muscles'"),
    Ecran('muscles-unknown', 'progress', "'muscles-unknown'"),
    Ecran('body-measures', 'progress', "'body-measures'"),
    Ecran('body-measure', 'progress', "makeRoute('body-measure', 'waist')", pile="['stats', 'body-measures']"),
    Ecran('photo-vault', 'progress', "'photo-vault'", pile="['stats', 'body-measures']"),
    Ecran('recaps', 'progress', "'recaps'"),
    Ecran('recap', 'progress', "makeRoute('recap', (document.querySelector('[data-action=\"open-recap\"]') || { dataset: { key: '' } }).dataset.key)",
          pile="['stats', 'recaps']"),
    # Programme
    Ecran('programmes', 'program', "'programmes'"),
    Ecran('editor', 'program', "makeRoute('editor', 'push')", pile="['my-programmes', 'programmes']"),
    Ecran('ex-edit', 'program', "(exDraft = null, makeRoute('ex-edit', 'push', 0))", pile="['my-programmes', 'programmes', 'editor:push']"),
    Ecran('cs-edit', 'program', "(csProg = 'custom', csEditId = null, 'cs-edit')", pile="['my-programmes', 'programmes']"),
    Ecran('prog-add', 'program', "'prog-add'"),
    Ecran('prog-info', 'program', "makeRoute('prog-info', (document.querySelector('[data-action=\"open-prog-info\"]') || { dataset: { id: 'ppl' } }).dataset.id)",
          pile="['my-programmes', 'prog-add']"),
    Ecran('prog-gen', 'program', "makeRoute('prog-gen', 'toi')", pile="['my-programmes', 'prog-add']"),
    Ecran('plan-import', 'program', "(pimpState(null), makeRoute('plan-import', 'texte'))", pile="['my-programmes', 'prog-add']"),
    Ecran('plan-aliases', 'program', "'plan-aliases'", pile="['my-programmes', 'prog-add']"),
    Ecran('library', 'program', "'library'"),
    Ecran('lib-pick', 'program', "makeRoute('lib-pick', 'push')", pile="['my-programmes', 'programmes', 'editor:push']"),
    Ecran('library-ex', 'program', "makeRoute('library-ex', 'Squat barre')", pile="['my-programmes', 'library']"),
    # Social et coach (compte coach, deux élèves)
    Ecran('social-me', 'friends', "'social-me'"),
    Ecran('social-manage', 'friends', "'social-manage'"),
    Ecran('social-rules', 'friends', "'social-rules'"),
    Ecran('social-people', 'friends', "makeRoute('social-people', 'followers')", pile="['friends', 'social-me']"),
    Ecran('social-profile', 'friends', f"makeRoute('social-profile', {LEA})"),
    Ecran('social-session', 'friends', f"makeRoute('social-session', {LEA}, 'lea0')", pile=f"['friends', makeRoute('social-profile', {LEA})]"),
    Ecran('coach', 'friends', "'coach'"),
    Ecran('coach-students', 'friends', "'coach-students'"),
    Ecran('coach-student', 'friends', f"makeRoute('coach-student', {LEA})"),
    Ecran('coach-session', 'friends', f"makeRoute('coach-session', {LEA}, 'lea0')", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-send', 'friends', f"makeRoute('coach-send', {LEA}, 'ppl')", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-send-many', 'friends', f"(coachMany = null, makeRoute('coach-send-many', {LEA}, 'ppl'))", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-presc', 'friends', f"makeRoute('coach-presc', {LEA})", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-plan', 'friends', f"makeRoute('coach-plan', {LEA})", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-planning', 'friends', "'coach-planning'"),
    Ecran('coach-ex-progress', 'friends', f"makeRoute('coach-ex-progress', {LEA})", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-measures', 'friends', f"makeRoute('coach-measures', {LEA})", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-measure', 'friends', f"makeRoute('coach-measure', {LEA}, 'waist')", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-photos', 'friends', f"makeRoute('coach-photos', {LEA})", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-media', 'friends', f"makeRoute('coach-media', {LEA})", pile=f"['friends', makeRoute('coach-student', {LEA})]"),
    Ecran('coach-chat', 'friends', f"makeRoute('coach-chat', {LEA})"),
    Ecran('coach-share', 'friends', "'coach-share'"),
    Ecran('coach-request', 'friends', "'coach-request'", pile="['friends', 'coach']"),
    Ecran('coach-join', 'friends', "makeRoute('coach-join', 'ABCD1234')"),
    Ecran('coach-mine', 'friends', "'coach-mine'"),
    Ecran('coach-photos-mine', 'friends', "'coach-photos-mine'", pile="['friends', 'coach-mine']"),
    Ecran('ckm-mine', 'friends', "'ckm-mine'", pile="['friends', 'coach-mine']"),
    Ecran('checkin', 'friends', "makeRoute('checkin', 'aucun')", pile="['friends', 'coach-mine']"),
]

ECRAN = {e.nom: e for e in ECRANS}
RACINES = {'train': 'dashboard', 'history': 'history', 'progress': 'stats', 'program': 'my-programmes', 'friends': 'friends'}
