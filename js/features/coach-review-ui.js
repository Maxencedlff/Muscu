// ═══════════════════════════════════════════════════════════
//  Coach, dans l'app : lire un bilan rempli par un élève et y répondre, sans passer par coach.mdlf.app (audit « coach
//  pressé » du 04/12/2026, n° 15). Données : js/data/coach-checkin-send.js (coachCkAnswered, coachCkReply) ; règles d'une
//  réponse : js/data/checkins.js (checkinValueText). Contrat : docs/BILANS.md.
//
//  - Fiche de l'élève : groupe « Bilans reçus » (3 derniers remplis, « À répondre » ou « Répondu »), au-dessus de
//    « Envoyer un bilan ».
//  - Écran d'un bilan (`coach-checkin:UID:REQUEST`) : réponses lisibles, photos et vidéos par leurs écrans chiffrés
//    (Face ID), puis « Ta réponse » et « Envoyer à <élève> » (part aussi dans vos messages). La note sur 10 reste sur
//    le site (jamais effacée d'ici).
//  Tout texte venu du serveur passe par esc(). Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

const coachCkDrafts = new Map();   // réponse en cours d'écriture, par bilan (mémoire de l'app seulement)
let coachCkBusy = false;

// « Rempli le 24 nov. » ; « Semaine 48 » n'a pas de sens dans l'app (pas de fiche Semaines) : le nom du bilan suffit
const coachCkWhen = r => `Rempli le ${fmtDate(r.answeredAt, 'short')}`;

// ── Fiche de l'élève ────────────────────────────────────────

function coachCkReceivedHtml(uid) {
  if (coachCk.available !== true) return '';
  const list = coachCkAnswered(uid).slice(0, 3);
  if (!list.length) return '';
  return `
        <div class="group-title">Bilans reçus</div>
        <div class="group">${list.map(r => {
          const todo = coachCkToAnswer(r);
          return `
          <button class="cell cell--nav" data-action="coach-ck-open" data-uid="${esc(uid)}" data-id="${esc(r.id)}">
            ${icon('doc.text', 20)}
            <span class="cell__body"><span class="cell__title">${esc(r.name)}</span><span class="cell__sub">${esc(coachCkWhen(r))}</span></span>
            <span class="cell__value${todo ? ' coach-ck-todo' : ''}">${todo ? 'À répondre' : 'Répondu'}</span>
            ${icon('chevron.right', 16)}
          </button>`; }).join('')}
        </div>`;
}

// ── Écran d'un bilan ────────────────────────────────────────

function coachCkAnswerRowsHtml(uid, r) {
  const media = typeof ckmCoachOf === 'function' && typeof ckmCoachShown === 'function' && ckmCoachShown()
    ? ckmCoachOf(uid).media.filter(m => m.requestId === r.id) : [];
  const rows = r.items.map(it => {
    const has = Object.hasOwn(r.answers, it.key);
    const text = has ? checkinValueText(it, r.answers[it.key]) : 'Pas de réponse';
    if (it.type === 'photo' && has) {
      return `
          <button class="cell cell--nav" data-action="cph-open" data-uid="${esc(uid)}">
            <span class="cell__body"><span class="cell__title">${esc(it.label)}</span><span class="cell__sub">${esc(text)}, ouverture avec Face ID</span></span>
            ${icon('chevron.right', 16)}
          </button>`;
    }
    return `
          <div class="cell coach-ck-row"><span class="cell__body"><span class="cell__sub">${esc(it.label)}</span>
            <span class="cell__title coach-ck-val${has ? '' : ' coach-ck-none'}">${esc(text)}</span></span></div>`;
  }).join('');
  const mediaRow = media.length ? `
          <button class="cell cell--nav" data-action="ckm-coach-open" data-uid="${esc(uid)}">
            <span class="cell__body"><span class="cell__title">Vidéos et vocaux</span><span class="cell__sub">${esc(plural(media.length, 'fichier joint', 'fichiers joints'))}, ouverture avec Face ID</span></span>
            ${icon('chevron.right', 16)}
          </button>` : '';
  return rows + mediaRow;
}

function renderCoachCheckin(uid, rid) {
  const p = coachStudent(uid);
  const head = navBar({ title: '' });
  const view = body => `<div class="view view--grouped coach-ck-view">${head}<div class="scr">${body}</div></div>`;
  if (!p) return view(`<div class="empty-note">${coach.state ? 'Cette personne ne fait plus partie de tes élèves.' : 'Chargement…'}</div>`);
  const r = coachCkRequest(uid, rid);
  if (!r) return view(`<div class="empty-note">${coachCk.students[uid] ? 'Ce bilan n\'est plus disponible.' : 'Chargement…'}</div>`);
  const who = personName(p);
  const sent = !!r.review?.sent;
  const draft = coachCkDrafts.has(rid) ? coachCkDrafts.get(rid) : (r.review && !sent ? r.review.reply : '');
  const reply = sent ? `
        <div class="group-title">Ta réponse</div>
        <div class="group group--pad"><p class="coach-ck-sent">${esc(r.review.reply)}</p></div>
        <div class="group-foot">Envoyée${r.review.at ? ` le ${esc(fmtDate(r.review.at, 'short'))}` : ''}, aussi dans vos messages.</div>` : `
        <div class="group-title"><label for="coachCkReply">Ta réponse à ${esc(who)}</label></div>
        <div class="group group--pad"><textarea id="coachCkReply" class="coach-textarea" rows="5" maxlength="${CHECKIN_REPLY_MAX}"
          placeholder="Ce qui va bien, ce qu'on ajuste cette semaine…" data-id="${esc(rid)}">${esc(draft)}</textarea></div>
        <div class="group-foot">Elle part aussi dans vos messages.</div>
        <button class="btn btn--primary btn--full coach-ck-send-btn" data-action="coach-ck-reply" data-uid="${esc(uid)}" data-id="${esc(rid)}" ${coachCkBusy ? 'disabled aria-busy="true"' : ''}>Envoyer à ${esc(who)}</button>`;
  return view(`
        <h1 class="scr-title" tabindex="-1">${esc(r.name)}</h1>
        <p class="scr-sub">${esc(who)} · ${esc(coachCkWhen(r).toLowerCase())}</p>
        <div class="group-title">Réponses</div>
        <div class="group">${coachCkAnswerRowsHtml(uid, r)}</div>
        ${reply}`);
}

SCREENS.set('coach-checkin', {
  render: (uid, rid) => renderCoachCheckin(uid, rid),
  enter: () => {
    const [uid] = routeParams(currentRoute());
    if (!uid) return;
    coachCkStudentLoad(uid);
    if (typeof ckmCoachShown === 'function' && ckmCoachShown()) ckmCoachLoad(uid);   // vidéos et vocaux joints (liste seulement)
  },
});

// Brouillon gardé à la frappe (rien n'est envoyé avant « Envoyer »)
document.addEventListener('input', e => {
  if (e.target?.id === 'coachCkReply') coachCkDrafts.set(e.target.dataset.id, e.target.value.slice(0, CHECKIN_REPLY_MAX));
});

registerActions({
  'coach-ck-open': (e, el) => navigate(makeRoute('coach-checkin', el.dataset.uid, el.dataset.id)),
  'coach-ck-reply': async (e, el) => {
    const uid = el.dataset.uid, rid = el.dataset.id;
    const text = $('#coachCkReply')?.value ?? coachCkDrafts.get(rid) ?? '';
    if (coachCkBusy) return;
    if (!checkinText(text, CHECKIN_REPLY_MAX)) { showToast('Écris ta réponse avant de l\'envoyer.', { error: true }); $('#coachCkReply')?.focus(); return; }
    coachCkBusy = true;
    render();
    const r = await coachCkReply(uid, rid, text);
    coachCkBusy = false;
    if (!r.ok) { render(); showToast(r.kind === 'too_long' ? `Ta réponse dépasse ${CHECKIN_REPLY_MAX} caractères.` : coachErrorText(r.kind), { error: true }); return; }
    coachCkDrafts.delete(rid);
    haptic('success');
    render();
    const who = personName(coachStudent(uid));
    showToast(r.chatOk ? `Réponse envoyée à ${who}` : 'Envoyée dans le bilan, pas dans vos messages');
  },
});
