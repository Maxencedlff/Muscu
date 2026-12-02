// ═══════════════════════════════════════════════════════════
//  Fiche d'un élève : « Envoyer un bilan » (retours de Sophie, coach, 26/11/2026). Un toucher ouvre le choix du bilan
//  (mes modèles, sinon les modèles fournis), un second l'envoie ; l'élève est prévenu et le remplit dans son app. Sous
//  l'action : la dernière demande et son état (« Demandé le 24 nov., pas encore rempli »). Les réponses se lisent sur
//  coach.mdlf.app (Bilans). Données : js/data/coach-checkin-send.js. Rien au pointerdown.
// ═══════════════════════════════════════════════════════════
'use strict';

function coachCkStateText(r) {
  if (!r) return '';
  const name = checkinNameShown(r.name);
  return r.answeredAt
    ? t('checkin.coachFilled', { name, date: fmtDate(r.answeredAt, 'short') })
    : t('checkin.coachAsked', { name, date: fmtDate(r.sentAt, 'short') });
}

// Groupe de la fiche : seulement si le serveur a les bilans (lu à l'arrivée sur la fiche)
function coachCheckinSendHtml(uid) {
  if (coachCk.available !== true) return '';
  const last = coachCkLatest(uid);
  return `
        <div class="group">
          <button class="cell cell--action" data-action="coach-ck-send" data-uid="${esc(uid)}">${icon('doc.text', 20)}<span>${t('checkin.coachSend')}</span></button>
        </div>
        <div class="group-foot">${esc(last ? coachCkStateText(last) : t('checkin.coachSendFoot', { who: personName(coachStudent(uid)) }))}</div>`;
}

// Arrivée sur la fiche : modèles et dernières demandes
function coachCheckinSendEnter(uid) {
  coachCkSetupLoad().then(ok => { if (ok) coachCkStudentLoad(uid); });
}

registerActions({
  'coach-ck-send': async (e, el) => {
    const uid = el.dataset.uid, who = personName(coachStudent(uid));
    if (!coachCk.templates) await coachCkSetupLoad({ minAge: 0 });
    const mine = coachCk.templates || [];
    const minutes = items => t('checkin.aboutMinutes', { n: checkinMinutes(items) });
    const actions = mine.length
      ? mine.map(tpl => ({ label: `${checkinNameShown(tpl.name)} (${minutes(tpl.items)})`, value: { template: tpl.id } }))
      : CHECKIN_STARTERS.map((s, i) => ({ label: `${checkinNameShown(s.name)} (${minutes(checkinStarterItems(s, () => 0))})`, value: { starter: i } }));
    const choice = await dialog({ type: 'sheet', title: t('checkin.coachSendTitle', { who }),
      message: mine.length ? t('checkin.coachChooseMine') : t('checkin.coachChooseStarter'),
      actions: [...actions, { label: t('common.cancel'), style: 'cancel' }] });
    if (!choice) return;
    el.disabled = true;
    const r = await coachCkSend(uid, choice);
    el.disabled = false;
    if (!r.ok) { coachToast(r); return; }
    haptic();
    showToast(r.sent ? t('checkin.sentTo', { who }) : t('checkin.coachAlready', { who }));
    render();
  },
});
