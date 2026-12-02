// ═══════════════════════════════════════════════════════════
//  Passage de coach à pratiquant, et d'élève à coach (docs/COACHS_V2.md, « 3. Passage »). Données : js/data/coach-dir.js
//  (coachStepDown, adieu de l'élève) ; la demande du rôle reste dans js/features/coach-pro-ui.js.
//
//  - Réglages › Coach (coach) : « Arrêter d'être coach » en bas → `coach-stop` : ce qui se passe pour ses élèves
//    (prévenus, détachés, programmes ajoutés gardés, 7 jours d'accès offert s'il les couvrait et que le verrou est
//    allumé), ce qui reste pour lui (séances, programmes, son propre coach), son abonnement coach (Apple, à changer
//    lui-même), puis confirmation. Bouton au texte rouge (jamais l'orange des actions positives), confirmé par une feuille.
//  - Élève → coach : coachTransitionHtml, sous la demande « Devenir coach » : rien n'est perdu, son coach reste s'il
//    le veut, et ce que la validation change selon le verrou payant (avec ou sans abonnement coach).
//  Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

let coachStopBusy = false;

// Réglages › Coach du coach : la sortie, toujours en dernier
function coachStopCellHtml() {
  if (!coachRole().isCoach || coachStep.missing) return '';
  return `
        <div class="group">
          <button class="cell cell--destructive" data-action="coach-stop-open">Arrêter d'être coach</button>
        </div>
        <div class="group-foot">Tu redeviens un pratiquant. Tes élèves sont prévenus.</div>`;
}

// « Devenir coach » : ce qui change et ce qui ne change pas (élève, ou pratiquant qui a déjà des séances)
function coachTransitionHtml() {
  const { hasCoach } = coachRole();
  const me = myCoach();
  const rows = [
    ['Tout ce que tu as', 'Tes séances, programmes et progrès restent. Le rôle coach s\'ajoute à ton compte.'],
    ...(hasCoach && me ? [[`${personName(me)} reste ${myCoachWord('ton')}`, `Tu gardes ton suivi. Si tu veux ${myCoachWord('pron')} quitter : Réglages › Coach.`]] : []),
    paywallOn()
      ? ['Accueillir des élèves', 'Après la validation, un abonnement coach : il couvre aussi l\'accès de tes élèves, selon ton palier.']
      : ['Accueillir des élèves', 'Après la validation, tu invites tes élèves avec ton code, sans abonnement pour l\'instant.'],
  ];
  return `
        <div class="group-title">Ce qui change</div>
        <div class="group">${rows.map(([t, d]) => `
          <div class="cell"><span class="cell__body"><span class="cell__title">${esc(t)}</span><span class="cell__sub">${esc(d)}</span></span></div>`).join('')}
        </div>`;
}

function renderCoachStop() {
  const head = navBar({ title: '', large: false });
  const wrap = body => `<div class="view view--grouped coach-stop-view">${head}<div class="scr">${body}</div></div>`;
  if (!coachRole().isCoach) {
    return wrap(`<div class="empty-note">Tu n'es plus coach. Pour le redevenir : Réglages › Coach › Devenir coach.</div>`);
  }
  const n = coach.state?.students.length ?? 0;
  const tier = coachPro.tier;
  const covered = paywallOn() && !!tier?.product_id && n > 0;
  const { hasCoach } = coachRole();
  const item = (t, d) => `<div class="cell"><span class="cell__body"><span class="cell__title">${esc(t)}</span><span class="cell__sub">${esc(d)}</span></span></div>`;
  const students = n ? [
    item(`Tes ${plural(n, 'élève est prévenu', 'élèves sont prévenus')}`, 'Un message dans leur app leur dit que tu as arrêté le coaching.'),
    item(n > 1 ? 'Ils ne te suivent plus' : 'Il ne te suit plus', 'Vos messages, commentaires, partages et photos de bilan sont supprimés. Les programmes qu\'ils ont ajoutés restent chez eux.'),
    ...(covered ? [item('Leur accès offert continue 7 jours', 'Ensuite, chacun choisit sa formule ou un autre coach.')] : []),
  ] : [item('Aucun élève', 'Personne n\'est à prévenir.')];
  return wrap(`
        <div class="social-hero">
          <span class="social-hero__icon" aria-hidden="true">${icon('coach', 40)}</span>
          <h1 class="social-hero__title" data-echo-title>Arrêter d'être coach</h1>
          <p class="social-hero__sub">Tu redeviens un pratiquant. Pour redevenir coach, une nouvelle demande, vérifiée comme la première.</p>
        </div>
        <div class="group-title">Pour tes élèves</div>
        <div class="group">${students.join('')}</div>
        <div class="group-title">Pour toi</div>
        <div class="group">
          ${item('Tes séances, programmes et progrès restent', 'Rien de ton entraînement n\'est effacé.')}
          ${hasCoach ? item(`${personName(myCoach())} reste ${myCoachWord('ton')}`, 'Ton propre suivi ne change pas.') : ''}
          ${item('Ta fiche de l\'annuaire, tes codes de 7 jours et ton badge sont retirés', 'Ton code permanent reviendra si tu redeviens coach.')}
        </div>
        ${tier?.product_id ? `<div class="group-foot">Ton abonnement coach continue chez Apple : change-le pour la formule Particulier, ou arrête-le, dans les abonnements de ton identifiant Apple.</div>
        <div class="group"><button class="cell cell--nav" data-action="pay-manage"><span class="cell__body"><span class="cell__title">Gérer mon abonnement</span></span>${icon('chevron.right', 16)}</button></div>` : ''}
        <button class="btn btn--danger btn--full" data-action="coach-stop" ${coachStopBusy ? 'disabled' : ''}>${coachStopBusy ? 'Un instant…' : 'Arrêter d\'être coach'}</button>`);
}
SCREENS.set('coach-stop', { render: () => renderCoachStop(), enter: () => { coachRefresh(); coachProRefresh(); } });

registerActions({
  'coach-stop-open': () => { navigate('coach-stop'); },
  'coach-stop': async () => {
    if (coachStopBusy) return;
    const n = coach.state?.students.length ?? 0;
    const ok = await confirmSheet('Arrêter d\'être coach ?', n
      ? `${plural(n, 'élève sera prévenu et détaché', 'élèves seront prévenus et détachés')}. Cela ne se défait pas.`
      : 'Ton rôle coach est retiré. Cela ne se défait pas.', 'Arrêter');
    if (!ok) return;
    coachStopBusy = true; render();
    let r;
    try { r = await coachStepDown(); } finally { coachStopBusy = false; }
    if (!r.ok) { render(); showToast(coachErrorText(r.kind), { error: true }); return; }
    haptic('success');
    goBack();
    await dialog({ title: 'Tu n\'es plus coach', message: r.data.students
      ? `${plural(r.data.students, 'élève prévenu', 'élèves prévenus')}. Ton entraînement continue comme avant.`
      : 'Ton entraînement continue comme avant.', actions: [{ label: 'OK', style: 'preferred' }] });
    render();
  },
});
