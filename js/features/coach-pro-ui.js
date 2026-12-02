// ═══════════════════════════════════════════════════════════
//  Rôle coach (tarifs du 30/10/2026), écrans. Données et appels : js/data/coach-pro.js.
//
//  - « Devenir coach » (`coach-request`) : une DEMANDE, pas un achat. Nom tel qu'il figure sur la carte
//    professionnelle, numéro de la carte, diplôme ; statut « En vérification », « Refusée »
//    (avec le motif) ou « Validée ». L'administrateur vérifie la carte sur le site du ministère des
//    Sports. Les abonnements coach n'apparaissent qu'une fois le rôle validé.
//  - Réglages › Coach (renderCoachProGroup, appelée par js/features/coach-ui.js) : pas encore coach,
//    l'entrée de la demande ; coach validé, son code permanent (à partager) et son palier.
//  - Palier plein (coachTierBannerHtml) : « 10 élèves sur 10 : passe au palier supérieur », mène à
//    (au plus haut palier, 100 élèves : « Plus de 100 élèves : écris-nous à contact@mdlf.app », sans achat)
//    l'onglet Coach de l'abonnement avec le palier suivant mis en avant. Élèves au-delà de la formule
//    (descente de palier, abonnement coach arrêté) : leur accès n'est plus offert, le bandeau le dit.
//  - Badge « Carte pro déclarée » (docs/COACH_V1.md, « Badge carte pro ») : section « Carte professionnelle »
//    de Réglages › Coach (déclarer, changer de numéro, retirer ; état suspendu ou retiré), pastille
//    (cardBadgeHtml) sur le profil du coach, Mon coach, l'aperçu « Rejoindre » et Mon profil, et
//    « Signaler ce badge » (cardBadgeReportCell). Le libellé ne dit jamais « vérifiée » ni « certifié ».
//  Tout texte venu du serveur passe par esc(). Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

const COACH_REQUEST_INTRO = t('pro.requestIntro');
const COACH_REQUEST_STATUS_TEXT = {
  pending: t('pro.statusPending'), approved: t('pro.statusApproved'), rejected: t('pro.statusRejected'), revoked: t('pro.statusRevoked'),
};
// Diplômes affichés (la valeur envoyée au serveur reste celle de COACH_DIPLOMAS)
const COACH_DIPLOMA_SHOWN = { 'Licence STAPS': t('pro.dipLicence'), 'Master STAPS': t('pro.dipMaster'), Autre: t('pro.dipOther') };
let coachRequestEditing = false;   // demande en attente ou refusée : formulaire rouvert pour la corriger
let coachRequestBusy = false;

// ── Bandeau du palier plein ─────────────────────────────────

function coachTierBannerHtml() {
  const txt = coachTierFullText(coachPro.tier);
  if (!txt || !paywallOn()) return '';
  // Élèves au-delà de la formule : le palier qui les contient tous ; palier plein : le suivant
  const tier = coachPro.tier;
  const tierFor = n => planTierFor(n) && planId(planTierFor(n).key, 'month');
  const next = tier.uncovered > 0 ? tierFor(tier.students) : tier.next_product || tierFor(tier.students + 1);
  // Plus de 100 élèves : pas de formule au-dessus, on écrit (bandeau sans achat, ouvre le courriel)
  if (!next || tier.contact) {
    return `
        <a class="pay-banner pay-banner--off coach-tier-banner coach-tier-banner--contact" href="mailto:contact@mdlf.app?subject=${encodeURIComponent(t('pro.mailSubject'))}">
          <span class="pay-banner__text">${esc(txt)}</span>
          <span class="pay-banner__more">${t('pro.write')} ${icon('chevron.right', 12)}</span>
        </a>`;
  }
  return `
        <button class="pay-banner pay-banner--off coach-tier-banner" data-action="pay-open" data-reason="offer" data-tab="coach" data-id="${esc(next)}">
          <span class="pay-banner__text">${esc(txt)}</span>
          <span class="pay-banner__more">${t('pro.see')} ${icon('chevron.right', 12)}</span>
        </button>`;
}

// ── Réglages › Coach : demande, code permanent, palier ──────

function renderCoachProGroup() {
  if (!account.user) return '';
  if (!coachRole().isCoach) {
    const st = coachPro.request?.status;
    const value = COACH_REQUEST_STATUS_TEXT[st] && st !== 'approved' ? COACH_REQUEST_STATUS_TEXT[st] : '';
    return `
        <div class="group-title">${t('pro.areYouCoach')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="coach-request-open">
            <span class="cell__body"><span class="cell__title">${t('pro.becomeCoach')}</span><span class="cell__sub">${t('pro.becomeCoachSub')}</span></span>
            ${value ? `<span class="cell__value">${esc(value)}</span>` : ''}
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
  }
  const code = coachPro.code;
  const tier = coachPro.tier;
  const plan = planOf(tier?.product_id);
  const tierValue = !paywallOn() ? t('pro.allOpen')
    : plan ? plan.tier.label : t('pro.noPlan');
  const count = !tier ? '' : !tier.students ? t('pro.noStudents') : tier.limit !== null && paywallOn() ? t('pro.studentsOf', { n: tier.students, limit: tier.limit }) : t('pro.students', { n: tier.students });
  return `${coachTierBannerHtml()}
        <div class="group-title">${t('pro.codeTitle')}</div>
        <div class="group">
          ${code ? `${coachCodeCellHtml(code)}
          ${coachPosterCellHtml()}` : `<div class="cell"><span class="cell__sub">${coachPro.error ? esc(coachProErrorText(coachPro.error)) : t('pro.loading')}</span></div>`}
        </div>
        <div class="group-foot">${t('pro.codeFoot', { coach: coachWord('un') })}${paywallOn() ? t('pro.codeFootFree') : ''}</div>
        ${coachFormGroupHtml()}
        ${coachCardGroupHtml()}${payUiHidden() ? '' : `
        <div class="group-title">${t('pro.planTitle')}</div>
        <div class="group">
          <button class="cell cell--nav" data-action="pay-open" data-reason="offer" data-tab="coach">
            <span class="cell__body"><span class="cell__title">${t('pro.planCell')}</span>${count ? `<span class="cell__sub">${esc(count)}</span>` : ''}</span>
            <span class="cell__value">${esc(tierValue)}</span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`}`;
}

// ── Accord du mot « coach » (docs/COACH_FORME.md) ───────────
// Le seul endroit où le coach choisit sa forme : « Mon coach » (il), « Ma coach » (elle) ou « Ne pas préciser »
// (neutre). Elle accorde l'app de ses élèves (« Ta coach t'a envoyé un programme ») et le titre de son affiche.
function coachFormChoices() {
  return [
    ['il', t('pro.formIl', { w: coachWord('Mon', 'il') }), t('pro.formExample', { w: coachWord('Ton', 'il') })],
    ['elle', t('pro.formElle', { w: coachWord('Mon', 'elle') }), t('pro.formExample', { w: coachWord('Ton', 'elle') })],
    ['neutre', t('pro.formNeutral'), t('pro.formNeutralSub', { w: coachWord('ton') })],
  ];
}
function coachFormGroupHtml() {
  const mine = myOwnCoachForm();
  return `
        <div class="group-title" id="coachFormTitle">${t('pro.formTitle')}</div>
        <div class="group" role="radiogroup" aria-labelledby="coachFormTitle">
          ${coachFormChoices().map(([k, title, sub]) => `
          <button class="cell cell--pick" data-action="coach-form-set" data-v="${k}" role="radio" aria-checked="${mine === k}">
            <span class="cell__body"><span class="cell__title">${esc(title)}</span><span class="cell__sub">${esc(sub)}</span></span>
            <span class="cell__check">${mine === k ? icon('checkmark', 20) : ''}</span>
          </button>`).join('')}
        </div>
        <div class="group-foot">${t('pro.formFoot', { coach: coachWord('ton') })}</div>`;
}

// ── Badge « Carte pro déclarée » ────────────────────────────

const CARD_BADGE_VIEWS = ['coach', 'coach-join', 'coach-mine', 'social-profile', 'social-me'];
const CARD_BADGE_PRIVATE = t('pro.cardPrivate');

// Pastille montrée à tous (lue par coach_card_badge) : « déclarée », jamais « vérifiée »
function cardBadgeHtml(uid, cls = '') {
  if (!coachBadgeShown(uid)) return '';
  return `<span class="card-badge${cls ? ` ${cls}` : ''}">${icon('doc.text', 13)}<span>${COACH_BADGE_LABEL}</span></span>`;
}
// « Signaler ce badge » : sur le badge d'un autre, seulement quand il est montré
function cardBadgeReportCell(uid) {
  if (!uid || uid === account.user?.id || !coachBadgeShown(uid)) return '';
  return `<button class="cell cell--destructive" data-action="coach-card-report" data-uid="${esc(uid)}">${t('pro.reportBadge')}</button>`;
}

// Réglages › Coach (coach validé) : ma carte, son état et ce que je peux faire
function coachCardGroupHtml() {
  const c = coachPro.card;
  if (!c) return '';   // pas encore lu, hors ligne, ou serveur sans le badge
  const title = `<div class="group-title">${t('pro.cardTitle')}</div>`;
  if (c.status === 'none') {
    return `${title}
        <div class="group">
          <button class="cell cell--action" data-action="coach-card-declare"><span class="cell__title">${t('pro.declareCard')}</span></button>
        </div>
        <div class="group-foot">${t('pro.declareFoot', { badge: COACH_BADGE_LABEL, private: CARD_BADGE_PRIVATE })}</div>`;
  }
  const state = { declared: t('pro.badgeShown'), suspended: t('pro.badgeSuspended'), removed: t('pro.badgeRemoved') }[c.status];
  const rows = `
          <div class="cell"><span class="cell__body"><span class="cell__title">${t('pro.number')}</span></span><span class="cell__value num">${esc(c.card_number || '')}</span></div>
          ${c.declared_at ? `<div class="cell"><span class="cell__body"><span class="cell__title">${t('pro.declaredOn')}</span></span><span class="cell__value">${esc(fmtDate(c.declared_at))}</span></div>` : ''}
          <div class="cell"><span class="cell__body"><span class="cell__title">${t('pro.badge')}</span></span><span class="cell__value">${state}</span></div>`;
  if (c.status === 'suspended') {
    return `${title}<div class="group">${rows}</div>
        <div class="group-foot">${t('pro.suspendedFoot')}</div>`;
  }
  if (c.status === 'removed') {
    return `${title}<div class="group">${rows}</div>
        <div class="group-foot">${c.removed_reason ? `${t('pro.reasonSp', { reason: esc(c.removed_reason) })}` : ''}${t('pro.contest')}</div>`;
  }
  return `${title}
        <div class="group">${rows}
          <button class="cell cell--action" data-action="coach-card-declare"><span class="cell__title">${t('pro.changeNumber')}</span></button>
        </div>
        <div class="group">
          <button class="cell cell--destructive" data-action="coach-card-withdraw">${t('pro.removeBadge')}</button>
        </div>
        <div class="group-foot">${t('pro.badgeFoot', { private: CARD_BADGE_PRIVATE })}</div>`;
}

// Saisie du numéro : erreur dans la feuille (saisie gardée), « Envoi… » pendant l'appel
function coachCardSheet() {
  const c = coachPro.card;
  // Prérempli : numéro déjà déclaré, sinon celui de la demande du rôle coach s'il a la bonne forme
  const pre = c?.card_number || normalizeBadgeCard(coachPro.request?.card_number) || '';
  return sheet({
    title: t('pro.cardSheetTitle'), confirm: t('pro.declare'), focus: '#coachCardNum',
    body: `<div class="coach-sheet">
        <label class="coach-sheet__label" for="coachCardNum">${t('pro.cardNumLabel')}</label>
        <input class="coach-code-input" id="coachCardNum" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off"
               spellcheck="false" enterkeyhint="done" maxlength="20" placeholder="${esc(t('pro.cardPlaceholder'))}" value="${esc(pre)}" aria-describedby="coachCardHelp">
        <p class="coach-sheet__hint" id="coachCardHelp" aria-live="polite">${t('pro.cardNumHelp', { private: CARD_BADGE_PRIVATE })}</p>
      </div>`,
    onConfirm: async panel => {
      const input = panel.querySelector('#coachCardNum'), help = panel.querySelector('#coachCardHelp');
      const btn = panel.querySelector('.sheet__btn--confirm');
      btn.disabled = true; btn.textContent = t('pro.sending');
      const r = await coachCardDeclare(input.value);
      btn.disabled = false; btn.textContent = t('pro.declare');
      if (r.ok) return true;
      help.textContent = coachProErrorText(r.kind);
      help.classList.add('coach-sheet__hint--bad');
      input.setAttribute('aria-invalid', 'true');
      haptic('medium');
      return false;
    },
  });
}

async function coachCardReportFlow(uid) {
  const p = (myCoach()?.user_id === uid ? myCoach() : null) || (coach.preview?.person?.user_id === uid ? coach.preview.person : null)
    || (typeof socialPerson === 'function' ? socialPerson(uid) : null);
  const name = personName(p || {});
  const ok = await confirmSheet(t('pro.reportTitle'),
    t('pro.reportBody', { name }),
    t('pro.report'));
  if (!ok) return;
  const r = await coachCardReport(uid);
  if (!r.ok) { showToast(coachProErrorText(r.kind), { error: true }); return; }
  haptic('success');
  showToast(r.already ? t('pro.alreadyReported') : t('pro.reportSent'));
}

onCoachBadgeChange(() => { if (CARD_BADGE_VIEWS.includes(currentView()) && !coachTyping()) render(); });

// ── Écran « Devenir coach » ─────────────────────────────────

function coachRequestFormHtml(req) {
  const keep = req && req.status !== 'none' ? req : null;
  const dip = keep?.diploma || '';
  const options = [`<option value="">${esc(t('pro.choose'))}</option>`, ...COACH_DIPLOMAS.map(d => `<option value="${esc(d)}" ${d === dip ? 'selected' : ''}>${esc(COACH_DIPLOMA_SHOWN[d] || d)}</option>`)].join('');
  return `
        <div class="group coach-req-form">
          <label class="cell coach-req-field">
            <span class="coach-req-field__label">${t('pro.nameOnCard')}</span>
            <input class="coach-req-field__input" id="coachReqName" type="text" autocomplete="name" autocapitalize="words" maxlength="80"
                   placeholder="${esc(t('pro.namePlaceholder'))}" value="${esc(keep?.card_name || '')}">
          </label>
          <label class="cell coach-req-field">
            <span class="coach-req-field__label">${t('pro.cardNumber')}</span>
            <input class="coach-req-field__input num" id="coachReqCard" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="30"
                   placeholder="${esc(t('pro.cardPlaceholder'))}" value="${esc(keep?.card_number || '')}">
          </label>
          <label class="cell coach-req-field">
            <span class="coach-req-field__label">${t('pro.diploma')}</span>
            <span class="coach-req-field__pick"><select class="coach-req-field__input" id="coachReqDiploma" required>${options}</select>${icon('chevron.up.chevron.down', 14)}</span>
          </label>
        </div>
        <p class="coach-req-error" id="coachReqError" role="alert" aria-live="polite"></p>
        <button class="btn btn--primary btn--full" data-action="coach-request-send" ${coachRequestBusy ? 'disabled' : ''}>${coachRequestBusy ? t('pro.sending') : keep ? t('pro.resend') : t('pro.send')}</button>
        <div class="group-foot coach-req-foot">${t('pro.formPrivacy')}</div>`;
}

function renderCoachRequest() {
  const head = navBar({ title: '' });   // un seul titre : celui du contenu, repris par la barre au défilement (panel t5)
  if (!account.user) {
    return `<div class="view view--grouped coach-req-view">${head}<div class="scr">
        <div class="empty-note">${t('pro.signInToApply')}</div></div></div>`;
  }
  const req = coachPro.request;
  const hero = `
        <div class="social-hero">
          <span class="social-hero__icon" aria-hidden="true">${icon('coach', 40)}</span>
          <h1 class="social-hero__title" data-echo-title>${t('pro.becomeCoachH1')}</h1>
          <p class="social-hero__sub">${COACH_REQUEST_INTRO}</p>
        </div>`;
  if (!req && coachPro.loading) return `<div class="view view--grouped coach-req-view">${head}<div class="scr">${hero}<div class="empty-note">${t('pro.loading2')}</div></div></div>`;
  if (!req && coachPro.error) {
    return `<div class="view view--grouped coach-req-view">${head}<div class="scr">${hero}${coachOfflineNote(coachPro.error, t('pro.offline'))}</div></div>`;
  }
  if (coachRole().isCoach || req?.is_coach || req?.status === 'approved') {
    return `<div class="view view--grouped coach-req-view">${head}<div class="scr">${hero}
        <div class="group"><div class="cell"><span class="cell__body"><span class="cell__title">${t('pro.request')}</span></span><span class="cell__value">${t('pro.statusApproved')}</span></div></div>
        <div class="group-foot">${t('pro.approvedFoot')}</div>
        <button class="btn btn--primary btn--full" data-action="coach-open-settings">${t('pro.openCoachSpace')}</button>
      </div></div>`;
  }
  const st = req?.status || 'none';
  const status = st !== 'none' ? `
        <div class="group">
          <div class="cell"><span class="cell__body"><span class="cell__title">${t('pro.request')}</span></span><span class="cell__value">${esc(COACH_REQUEST_STATUS_TEXT[st] || '')}</span></div>
          ${req.created_at ? `<div class="cell"><span class="cell__body"><span class="cell__title">${t('pro.sentOn')}</span></span><span class="cell__value">${esc(fmtDate(req.created_at))}</span></div>` : ''}
        </div>
        ${(st === 'rejected' || st === 'revoked') && req.reason ? `<div class="group-foot coach-req-reason">${t('pro.reason', { reason: esc(req.reason) })}</div>` : ''}
        ${st === 'pending' ? `<div class="group-foot">${t('pro.answerHere')}</div>` : ''}` : '';
  const form = st === 'none' || coachRequestEditing ? coachRequestFormHtml(req)
    : `<div class="group"><button class="cell cell--action" data-action="coach-request-edit"><span class="cell__title">${st === 'pending' ? t('pro.fixRequest') : t('pro.newRequest')}</span></button></div>`;
  return `
    <div class="view view--grouped coach-req-view">
      ${head}
      <div class="scr">${hero}${status}${form}</div>
    </div>`;
}
SCREENS.set('coach-request', {
  render: () => renderCoachRequest(),
  enter: () => { coachRequestEditing = false; coachProRefresh(); },
});

// ── Actions ─────────────────────────────────────────────────

registerActions({
  'coach-form-set': async (e, el) => {
    const v = el?.dataset?.v;
    if (!cleanCoachForm(v) || v === myOwnCoachForm()) return;
    haptic();
    const r = coachFormSet(v);   // gardée tout de suite sur l'appareil ; l'envoi suit
    render();
    announce(t('pro.formAnnounce', { v: coachFormChoices().find(c => c[0] === v)[1] }));
    const res = await r;
    if (!res.ok && !res.missing) showToast(t('pro.formSavedOffline'));
  },
  'coach-card-declare': async () => {
    if (!(await coachCardSheet())) return;
    haptic('success');
    render();
    showToast(t('pro.cardDeclared'));
  },
  'coach-card-withdraw': async () => {
    if (!(await confirmSheet(t('pro.removeTitle'), t('pro.removeBody', { badge: COACH_BADGE_LABEL }), t('pro.remove')))) return;
    const r = await coachCardWithdraw();
    if (!r.ok) { showToast(coachProErrorText(r.kind), { error: true }); return; }
    render();
    showToast(t('pro.badgeRemovedToast'));
  },
  'coach-card-report': async (e, el) => { await coachCardReportFlow(el.dataset.uid); },
  'coach-request-edit': () => { coachRequestEditing = true; render(); },
  'coach-request-send': async (e, el) => {
    if (coachRequestBusy) return;
    const val = id => document.getElementById(id)?.value ?? '';
    const fields = { cardName: val('coachReqName'), cardNumber: val('coachReqCard'), diploma: val('coachReqDiploma') };
    const err = document.getElementById('coachReqError');
    coachRequestBusy = true;
    if (el) { el.disabled = true; el.textContent = t('pro.sending'); }
    let r;
    try { r = await coachRequestSubmit(fields); } finally { coachRequestBusy = false; }
    if (!r.ok) {
      if (el) { el.disabled = false; el.textContent = coachPro.request?.status && coachPro.request.status !== 'none' ? t('pro.resend') : t('pro.send'); }
      // Champ fautif : même traitement d'erreur que partout (contour, message juste sous lui, ramené à l'écran avec son
      // libellé) ; erreur sans champ (serveur, limite de demandes) : sous le formulaire
      const bad = { invalid_name: 'coachReqName', invalid_card: 'coachReqCard', invalid_diploma: 'coachReqDiploma' }[r.kind];
      document.querySelectorAll('.coach-req-field__input').forEach(i => { i.removeAttribute('aria-invalid'); i.classList.remove('set-input--error'); clearFieldNote(i); });
      const badEl = bad && document.getElementById(bad);
      if (err) err.textContent = badEl ? '' : coachProErrorText(r.kind);
      if (badEl) flagInvalid(badEl, coachProErrorText(r.kind));
      haptic('medium');
      return;
    }
    coachRequestEditing = false;
    haptic('success');
    render();
    showToast(t('pro.requestSent'));
  },
});
