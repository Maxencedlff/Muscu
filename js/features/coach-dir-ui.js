// ═══════════════════════════════════════════════════════════
//  Annuaire des coachs, écrans (docs/COACHS_V2.md, « 2. Recherche des coachs »). Données : js/data/coach-dir.js.
//
//  - Élève : « Trouver un coach » (onglet Social et Réglages › Coach, sous « Rejoindre un coach ») → `coach-find` :
//    nom, ville, « En ligne » et une spécialité, résultats en liste ; un coach → `coach-card:UID` : sa fiche, ce qu'il
//    verra et pourra faire (le même consentement que l'aperçu d'un code), « J'ai 15 ans ou plus », « Demander à
//    rejoindre », puis Signaler et Bloquer (règle 1.2 d'Apple). Caché quand la tranche d'âge d'Apple l'impose.
//  - Coach : Réglages › Coach › « Annuaire des coachs » → `coach-dir` (apparaître ou non, ville, en ligne, 4
//    spécialités, limite d'élèves bornée par son palier, Enregistrer) ; « Demandes pour te rejoindre » → `coach-asks` :
//    Accepter, Refuser, et ⋯ pour Signaler ou Bloquer.
//  Une icône = un sens : loupe = chercher, pastille « Carte pro déclarée » = badge, ⋯ = autres actions. Orange : les
//  boutons pleins seulement. Rien au pointerdown : actions au clic seulement. Tout texte reçu passe par esc().
// ═══════════════════════════════════════════════════════════
'use strict';

const CDIR_VIEWS = ['coach-find', 'coach-card', 'coach-dir', 'coach-asks'];
const CDIR_DEBOUNCE_MS = 350;
let cdirTimer = 0;
let cdirDraft = null;     // coach-dir : { listed, city, online, specialties, max_students } pas encore enregistrés
let cdirBusy = false;
let cdirFarewellAsked = false;   // adieu de l'ancien coach : lu une fois par lancement
// « J'ai 15 ans ou plus » confirmé par « Voir les coachs » pendant ce lancement (l'interrupteur seul ne suffit pas)
let cdirAgeOk = false;

// Annuaire montré : connecté, serveur à jour, tranche d'âge d'Apple qui ne l'interdit pas (règle du Social)
function coachDirShown() { return accountAvailable() && !!account.user && !coachDir.missing && !socialHiddenByAge(); }

// ── Entrées : onglet Social et Réglages › Coach ─────────────

// Sous « Rejoindre un coach » (élève sans coach, pas coach)
function coachFindCellHtml() {
  if (!coachDirShown()) return '';
  const p = coachAskPending();
  return `<button class="cell cell--nav coach-cell coach-cell--find" data-action="coach-find-open">
        <span class="coach-cell__icon" aria-hidden="true">${icon('magnifyingglass', 20)}</span>
        <span class="cell__body"><span class="cell__title">Trouver ${coachWord('un')}</span><span class="cell__sub">${p ? `Demande envoyée à ${esc(personName(p))}` : 'Par nom, ville ou spécialité'}</span></span>
        ${icon('chevron.right', 16)}
      </button>`;
}
// Réglages › Coach du coach : sa fiche de l'annuaire et ses demandes
function coachDirSettingsHtml() {
  if (coachDir.missing || !coachRole().isCoach) return '';
  const me = coachDir.me, n = coachInboxCount();
  return `
        <div class="group-title">Annuaire des coachs</div>
        <div class="group">
          <button class="cell cell--nav" data-action="coach-dir-open">
            <span class="cell__body"><span class="cell__title">Ma fiche dans l'annuaire</span></span>
            <span class="cell__value">${me ? (me.listed ? 'Visible' : 'Masquée') : ''}</span>
            ${icon('chevron.right', 16)}
          </button>
          <button class="cell cell--nav" data-action="coach-asks-open">
            <span class="cell__body"><span class="cell__title">Demandes pour te rejoindre</span></span>
            ${n ? `<span class="coach-count num" aria-hidden="true">${n}</span><span class="visually-hidden">, ${esc(plural(n, 'demande', 'demandes'))}</span>` : '<span class="cell__value">Aucune</span>'}
            ${icon('chevron.right', 16)}
          </button>
        </div>
        <div class="group-foot">Les élèves te trouvent par ton pseudo, ta ville ou « en ligne », et tes spécialités. Tu acceptes chaque demande.</div>`;
}
// En tête de Mes élèves (coach), seulement s'il y a des demandes
function coachAsksBannerHtml() {
  const n = coachInboxCount();
  if (!n || coachDir.missing) return '';
  return `<div class="group"><button class="cell cell--nav" data-action="coach-asks-open">
          <span class="cell__body"><span class="cell__title">${esc(plural(n, 'demande pour te rejoindre', 'demandes pour te rejoindre'))}</span></span>
          <span class="coach-count num" aria-hidden="true">${n}</span>${icon('chevron.right', 16)}</button></div>`;
}
// Élève : l'adieu de son ancien coach (coach_step_down), dit une fois, à la place de « Tu ne suis plus … »
function coachFarewellRowHtml() {
  const f = coachStep.farewell;
  if (!f) return '';
  const until = f.cover_until && paywallOn() ? ` Ton accès offert continue jusqu'au ${esc(fmtDate(f.cover_until))}.` : '';
  return `<div class="cell coach-lost" role="status">
        <span class="cell__body"><span class="cell__title">${esc(f.name)} a arrêté le coaching</span><span class="cell__sub">Les programmes ajoutés restent chez toi.${until}${coachDirShown() ? ` Tu peux trouver ${coachWord('un')} autre dans l'annuaire.` : ''}</span></span>
        <button class="social-x" data-action="coach-farewell-ok" aria-label="OK, fermer">${icon('xmark', 14)}</button>
      </div>`;
}

// ── Élève : recherche ───────────────────────────────────────

function cdirAgeGateHtml(next) {
  return `
        <div class="social-hero">
          <span class="social-hero__icon" aria-hidden="true">${icon('magnifyingglass', 40)}</span>
          <h1 class="social-hero__title" data-echo-title>Trouver ${coachWord('un')}</h1>
          <p class="social-hero__sub">Des coachs diplômés qui ont choisi d'apparaître ici. Tu leur demandes de te suivre ; ils acceptent ou non.</p>
        </div>
        <div class="group">
          <button class="cell" data-action="cdir-age" role="switch" aria-checked="${socialAgeOk}">
            <span class="cell__body"><span class="cell__title" id="cdirAgeHint">J'ai 15 ans ou plus</span></span>
            ${switchHtml(socialAgeOk)}
          </button>
        </div>
        <button class="btn ${socialAgeOk ? 'btn--primary' : 'btn--secondary'} btn--full" data-action="${next}" ${socialAgeOk ? '' : 'disabled aria-describedby="cdirAgeHint"'}>${socialAgeOk ? 'Voir les coachs' : 'Confirme ton âge pour continuer'}</button>`;
}
function cdirRowHtml(c) {
  const sp = c.specialties.map(specialtyLabel).filter(Boolean);
  const sub = [dirPlaceText(c), sp.slice(0, 2).join(', ') + (sp.length > 2 ? '…' : '')].filter(Boolean).join(' · ');
  const state = c.asked ? 'Demandé' : !c.open ? 'Complet' : '';
  return `<button class="cell cell--nav social-row cdir-row" data-action="coach-card-open" data-uid="${esc(c.user_id)}">
          <span class="social-row__main">${personAvatar(c)}<span class="social-row__text"><span class="social-row__name">${esc(personName(c))}</span>
            ${c.badge ? `<span class="cdir-row__badge">${icon('doc.text', 12)}<span>${COACH_BADGE_LABEL}</span></span>` : ''}
            ${sub ? `<span class="cell__sub">${esc(sub)}</span>` : ''}</span></span>
          ${state ? `<span class="cell__value">${state}</span>` : ''}${icon('chevron.right', 16)}
        </button>`;
}
function cdirResultsHtml() {
  if (coachDir.searchError && !coachDir.results) return coachOfflineNote(coachDir.searchError, 'Pas d\'Internet. La recherche demande du réseau.');
  if (!coachDir.results) return '<div class="empty-note">Chargement…</div>';
  if (!coachDir.results.length) return '<div class="empty-note">Aucun coach ne correspond. Essaie une autre ville, ou retire un filtre.</div>';
  return `<div class="group">${coachDir.results.map(cdirRowHtml).join('')}</div>
        ${coachDir.more ? `<button class="btn btn--secondary btn--full" data-action="cdir-more" ${coachDir.searching ? 'disabled' : ''}>${coachDir.searching ? 'Chargement…' : 'Afficher plus'}</button>` : ''}`;
}
function cdirPendingHtml() {
  const p = coachAskPending();
  const d = coachDir.ask?.declined?.find(x => Date.now() - Date.parse(x.since) < 7 * 86400e3);
  if (!p && !d) return '';
  return `<div class="group-title">Ta demande</div><div class="group">${p ? `
          <div class="cell social-row">
            <span class="social-row__main">${personAvatar(p)}<span class="social-row__text"><span class="social-row__name">${esc(personName(p))}</span><span class="cell__sub">Demande envoyée, en attente</span></span></span>
            <button class="social-pill" data-action="cdir-ask-cancel">Annuler</button>
          </div>` : ''}${!p && d ? `
          <div class="cell"><span class="cell__body"><span class="cell__title">${esc(personName(d))} n'a pas accepté ta demande</span><span class="cell__sub">Tu peux demander à un autre coach.</span></span></div>` : ''}
        </div>`;
}
function renderCoachFind() {
  const head = navBar({ title: '' });
  const wrap = body => `<div class="view view--grouped cdir-view">${head}<div class="scr">${body}</div></div>`;
  if (!account.user) return wrap(`<div class="empty-note">Connecte-toi pour trouver ${coachWord('un')}.</div>`);
  if (socialHiddenByAge()) return wrap(coachJoinAgeHtml());
  if (coachDir.missing) return wrap(`<div class="empty-note">${esc(coachErrorText('missing'))}</div>`);
  if (!coachDirAgeOk(cdirAgeOk)) return wrap(cdirAgeGateHtml('cdir-start'));
  const q = coachDir.query;
  const chips = [['', 'Toutes'], ...COACH_SPECIALTIES].map(([k, label]) =>
    `<button class="ax__chip" aria-pressed="${q.specialty === k}" data-action="cdir-specialty" data-k="${k}">${esc(label)}</button>`).join('');
  return wrap(`
        <h1 class="cdir-title" data-echo-title>Trouver ${coachWord('un')}</h1>
        ${cdirPendingHtml()}
        <div class="cdir-tools">
          <div class="social-search"><span class="social-search__icon" aria-hidden="true">${icon('magnifyingglass', 17)}</span>
            <input type="search" id="cdirQ" maxlength="40" class="search social-search__input" placeholder="Pseudo" value="${esc(q.q)}"
                   autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Rechercher par pseudo"></div>
          <div class="group cdir-place">
            <label class="cell cdir-field">
              <span class="cell__title">Ville</span>
              <input class="cdir-field__input" id="cdirCity" type="text" maxlength="${COACH_CITY_MAX}" autocomplete="address-level2" enterkeyhint="search" placeholder="Toutes" value="${esc(q.city)}">
            </label>
            <button class="cell" data-action="cdir-online" role="switch" aria-checked="${q.online}">
              <span class="cell__body"><span class="cell__title">En ligne seulement</span></span>${switchHtml(q.online)}
            </button>
          </div>
          <div class="cdir-chips" role="group" aria-label="Spécialité">${chips}</div>
        </div>
        <div id="cdirResults" aria-live="polite">${cdirResultsHtml()}</div>
        <div class="group-foot">Tu vois le pseudo, la ville ou « en ligne », les spécialités et le badge de chaque coach. Rien de toi n'est montré tant que tu ne demandes pas.</div>`);
}
SCREENS.set('coach-find', {
  render: () => renderCoachFind(),
  enter: () => { coachAskLoad(); if (coachDirAgeOk(cdirAgeOk) && !coachDir.results) coachDirSearch({ ageOk: cdirAgeOk }); },
});
// Recherche relancée après la frappe (le champ garde le clavier : seule la liste est redessinée)
function cdirSearchSoon() {
  clearTimeout(cdirTimer);
  cdirTimer = setTimeout(() => { coachDirSearch({ ageOk: cdirAgeOk }); }, CDIR_DEBOUNCE_MS);
}
function refreshCdirResults() {
  const el = $('#cdirResults');
  if (el) el.innerHTML = cdirResultsHtml();
}

// ── Élève : fiche d'un coach ────────────────────────────────

function renderCoachCard(uid) {
  const head = navBar({ title: '', large: false });
  const wrap = body => `<div class="view view--grouped cdir-card-view">${head}<div class="scr">${body}</div></div>`;
  if (socialHiddenByAge()) return wrap(coachJoinAgeHtml());
  if (!coachDirAgeOk(cdirAgeOk)) return wrap(cdirAgeGateHtml('cdir-card-start'));
  const c = coachDirCard(uid);
  if (!c) return wrap(`<div class="empty-note">${esc(coachDirErrorText('not_found'))}</div>`);
  const name = esc(personName(c)), pf = coachFormOf(c.user_id);
  const { hasCoach } = coachRole();
  const sp = c.specialties.map(specialtyLabel).filter(Boolean);
  const pending = coachAskPending();
  let action;
  if (hasCoach) action = `<div class="group-foot">Tu as déjà ${myCoachWord('un')}. Quitte-${myCoachWord('pron')} d'abord dans Réglages › Coach.</div>`;
  else if (c.asked) action = `<button class="btn btn--secondary btn--full" data-action="cdir-ask-cancel">Annuler ma demande</button>
        <div class="group-foot">${name} te répondra dans l'app. Tu le verras dans Social.</div>`;
  else if (!c.open) action = `<button class="btn btn--secondary btn--full" disabled>Complet pour l'instant</button>`;
  else action = `<button class="btn btn--primary btn--full" data-action="cdir-ask" data-uid="${esc(c.user_id)}" ${cdirBusy ? 'disabled' : ''}>${cdirBusy ? 'Envoi…' : 'Demander à rejoindre'}</button>
        <div class="group-foot">${pending ? `Ta demande à ${esc(personName(pending))} sera annulée. ` : ''}Si ${name} accepte, tu deviens son élève, comme avec un code.</div>`;
  return wrap(`
        <div class="coach-join__who">
          ${personAvatar(c, 'l')}
          <span><span class="coach-join__name" data-echo-title>${name}</span><span class="coach-join__sub">${esc(dirPlaceText(c))}</span>${c.badge ? `<span class="card-badge card-badge--who">${icon('doc.text', 13)}<span>${COACH_BADGE_LABEL}</span></span>` : ''}</span>
        </div>
        ${sp.length ? `<div class="group-title">Spécialités</div><div class="group">${sp.map(s => `<div class="cell"><span class="cell__body"><span class="cell__title">${esc(s)}</span></span></div>`).join('')}</div>` : ''}
        ${action}
        ${coachConsentHtml(name, pf)}
        <div class="group">
          <button class="cell cell--destructive" data-action="cdir-report" data-uid="${esc(c.user_id)}">Signaler ${name}</button>
          <button class="cell cell--destructive" data-action="cdir-block" data-uid="${esc(c.user_id)}">Bloquer ${name}</button>
        </div>
        <div class="group-foot">Bloquer : ${name} ne te verra plus et disparaît de ta recherche. Personne n'est averti.</div>`);
}
SCREENS.set('coach-card', {
  render: uid => renderCoachCard(uid),
  enter: uid => { if (coachDirAgeOk(cdirAgeOk)) coachDirCardLoad(uid, { ageOk: cdirAgeOk }); coachBadgeLoad(uid); },
});

// ── Coach : ma fiche de l'annuaire ──────────────────────────

function cdirDraftOf() {
  if (!cdirDraft) {
    const me = coachDir.me || cleanDirMe({});
    cdirDraft = { listed: me.listed, city: me.city || '', online: me.online, specialties: [...me.specialties], max_students: me.max_students };
  }
  return cdirDraft;
}
function renderCoachDir() {
  const head = navBar({ title: 'Annuaire', large: false });
  const wrap = body => `<div class="view view--grouped cdir-me-view">${head}<div class="scr">${body}</div></div>`;
  if (!coachRole().isCoach) return wrap(`<div class="empty-note">${esc(coachErrorText('not_coach'))}</div>`);
  if (!coachDir.me) return wrap(coachDir.meError ? coachOfflineNote(coachDir.meError, 'Pas d\'Internet. Ta fiche s\'affichera avec du réseau.') : '<div class="empty-note">Chargement…</div>');
  const d = cdirDraftOf(), me = coachDir.me;
  const full = d.specialties.length >= COACH_SPECIALTY_MAX;
  const tier = me.tier_limit;
  const limits = COACH_DIR_LIMITS.filter(v => v === null || tier === null || v <= tier);
  const limitLabel = v => (v === null ? (tier === null ? 'Selon mon palier' : `Selon mon palier (${tier})`) : plural(v, 'élève', 'élèves'));
  const preview = cleanDirCard({ user_id: account.user.id, username: account.profile?.username || null, avatar: account.profile?.avatar || null,
    city: cleanCity(d.city), online: d.online, specialties: d.specialties, badge: coachBadgeShown(account.user.id), open: true });
  return wrap(`
        <div class="group">
          <button class="cell" data-action="cdir-listed" role="switch" aria-checked="${d.listed}">
            <span class="cell__body"><span class="cell__title">Apparaître dans l'annuaire</span><span class="cell__sub">Les élèves peuvent te trouver et te demander de les suivre</span></span>${switchHtml(d.listed)}
          </button>
        </div>
        <div class="group-title">Où tu coaches</div>
        <div class="group">
          <label class="cell cdir-field">
            <span class="cell__title">Ville</span>
            <input class="cdir-field__input" id="cdirMeCity" type="text" maxlength="${COACH_CITY_MAX}" autocomplete="address-level2" placeholder="Ex : Lyon" value="${esc(d.city)}">
          </label>
          <button class="cell" data-action="cdir-me-online" role="switch" aria-checked="${d.online}">
            <span class="cell__body"><span class="cell__title">En ligne</span><span class="cell__sub">Tu suis aussi des élèves à distance</span></span>${switchHtml(d.online)}
          </button>
        </div>
        <p class="coach-req-error" id="cdirMeError" role="alert" aria-live="polite"></p>
        <div class="group-title" id="cdirSpTitle">Spécialités (${d.specialties.length} sur ${COACH_SPECIALTY_MAX})</div>
        <div class="group" role="group" aria-labelledby="cdirSpTitle">
          ${COACH_SPECIALTIES.map(([k, label]) => { const on = d.specialties.includes(k); return `
          <button class="cell cell--pick" data-action="cdir-me-sp" data-k="${k}" role="checkbox" aria-checked="${on}" ${!on && full ? 'aria-disabled="true"' : ''}>
            <span class="cell__body"><span class="cell__title">${esc(label)}</span></span><span class="cell__check">${on ? icon('checkmark', 20) : ''}</span>
          </button>`; }).join('')}
        </div>
        <div class="group-title" id="cdirLimTitle">Élèves au plus</div>
        <div class="group" role="radiogroup" aria-labelledby="cdirLimTitle">
          ${limits.map(v => { const on = (d.max_students ?? null) === v; return `
          <button class="cell cell--pick" data-action="cdir-me-limit" data-v="${v ?? ''}" role="radio" aria-checked="${on}">
            <span class="cell__body"><span class="cell__title">${esc(limitLabel(v))}</span></span><span class="cell__check">${on ? icon('checkmark', 20) : ''}</span>
          </button>`; }).join('')}
        </div>
        <div class="group-foot">Au-delà, ta fiche dit « Complet » et les demandes s'arrêtent. Tu suis ${esc(plural(me.students, 'élève', 'élèves'))}.</div>
        <button class="btn btn--primary btn--full" data-action="cdir-me-save" ${cdirBusy ? 'disabled' : ''}>${cdirBusy ? 'Enregistrement…' : 'Enregistrer'}</button>
        ${preview && d.listed ? `<div class="group-title">Ce que voient les élèves</div><div class="group cdir-preview">${cdirRowHtml(preview).replace('data-action="coach-card-open"', 'disabled')}</div>` : ''}
        <div class="group-foot">Ton pseudo, ta ville ou « en ligne », tes spécialités et ton badge. Ni ton nombre d'élèves, ni ta formule, ni ta carte.</div>`);
}
SCREENS.set('coach-dir', { render: () => renderCoachDir(), enter: () => { cdirDraft = null; coachDirLoadMe(); } });

// ── Coach : demandes reçues ─────────────────────────────────

function renderCoachAsks() {
  const head = navBar({ title: 'Demandes', large: false });
  const wrap = body => `<div class="view view--grouped cdir-asks-view">${head}<div class="scr">${body}</div></div>`;
  const ib = coachDir.inbox;
  if (!ib) return wrap('<div class="empty-note">Chargement…</div>');
  const full = !ib.open ? `<button class="pay-banner pay-banner--off" data-action="coach-dir-open"><span class="pay-banner__text">Plus de place : relève ta limite d'élèves, ou passe au palier supérieur.</span><span class="pay-banner__more">Voir ${icon('chevron.right', 12)}</span></button>` : '';
  if (!ib.requests.length) return wrap(`${full}<div class="empty-note">Aucune demande pour l'instant. Les élèves te trouvent dans l'annuaire si ta fiche est visible.</div>
        <button class="btn btn--secondary btn--full" data-action="coach-dir-open">Ma fiche dans l'annuaire</button>`);
  return wrap(`${full}
        <div class="group-title">${esc(plural(ib.requests.length, 'demande', 'demandes'))}</div>
        <div class="group">${ib.requests.map(p => `
          <div class="cell cdir-ask">
            <span class="social-row__main">${personAvatar(p)}<span class="social-row__text"><span class="social-row__name">${esc(personName(p))}</span><span class="cell__sub">Demande du ${esc(fmtDate(Date.parse(p.since), 'short'))}</span></span></span>
            <span class="cdir-ask__acts">
              <button class="social-pill" data-action="cdir-decline" data-uid="${esc(p.user_id)}" aria-label="${esc(`Refuser ${personName(p)}`)}">Refuser</button>
              <button class="social-pill social-pill--fill" data-action="cdir-accept" data-uid="${esc(p.user_id)}" aria-label="${esc(`Accepter ${personName(p)}`)}" ${ib.open ? '' : 'disabled'}>Accepter</button>
              <button class="coach-icon-btn" data-action="cdir-ask-more" data-uid="${esc(p.user_id)}" aria-label="${esc(`Autres actions pour ${personName(p)}`)}">${icon('ellipsis', 20)}</button>
            </span>
          </div>`).join('')}
        </div>
        <div class="group-foot">Accepter : l'élève te suit comme avec ton code, et voit ce que tu verras avant de demander. Refuser : il ne pourra pas redemander avant 30 jours.</div>`);
}
SCREENS.set('coach-asks', { render: () => renderCoachAsks(), enter: () => { coachInboxLoad(); } });

// ── Signaler, bloquer (règle 1.2) ───────────────────────────

function cdirPerson(uid) {
  return coachDirCard(uid) || coachDir.inbox?.requests.find(p => p.user_id === uid) || coachAskPending() || { user_id: uid, username: null };
}
async function cdirReportFlow(uid) {
  const name = personName(cdirPerson(uid));
  const reason = await dialog({ type: 'sheet', title: `Signaler ${name}`, message: `Pourquoi ? ${name} ne saura pas que c'est toi.`,
    actions: [...REPORT_REASONS.map(r => ({ label: r.label, value: r.reason })), { label: 'Annuler', style: 'cancel' }] });
  if (!reason) return;
  const r = await socialReport({ target: uid, kind: 'profile', ref: 'coach_directory', reason });
  if (!r.ok) { showToast(socialErrorText(r.kind), { error: true }); return; }
  haptic();
  const block = await dialog({ title: 'Signalement envoyé', message: `Merci. Il sera traité sous 24 heures. Tu peux aussi bloquer ${name}.`,
    actions: [{ label: 'Bloquer', value: true, style: 'destructive' }, { label: 'OK', style: 'preferred' }] });
  if (block === true) await cdirBlockFlow(uid, { confirm: false });
}
async function cdirBlockFlow(uid, { confirm = true } = {}) {
  const name = personName(cdirPerson(uid));
  if (confirm && !(await confirmSheet(`Bloquer ${name} ?`, `${name} ne pourra plus te trouver ni te demander quoi que ce soit, et disparaît de ta recherche. Personne n'en est averti.`, 'Bloquer'))) return;
  const r = await socialBlock(uid);
  if (!r.ok) { showToast(socialErrorText(r.kind), { error: true }); return; }
  coachDir.cards.delete(uid);
  if (coachDir.results) coachDir.results = coachDir.results.filter(c => c.user_id !== uid);
  if (coachDir.inbox) coachDir.inbox.requests = coachDir.inbox.requests.filter(p => p.user_id !== uid);
  showToast(`${name} bloqué`);
  if (currentView() === 'coach-card') goBack();
  render();
}

// ── Actions ─────────────────────────────────────────────────

registerActions({
  'coach-find-open': () => { if (!account.user) { navigate('coach'); return; } navigate('coach-find'); },
  'coach-card-open': (e, el) => { navigate(makeRoute('coach-card', el.dataset.uid)); },
  'coach-dir-open': () => { navigate('coach-dir'); },
  'coach-asks-open': () => { navigate('coach-asks'); },
  'coach-farewell-ok': () => { coachFarewellSeen(); coachSetLost(null); if (typeof refreshCoachCell === 'function') refreshCoachCell(); render(); },
  'cdir-age': () => { socialAgeOk = !socialAgeOk; haptic(); render(); },
  'cdir-start': () => { if (!socialAgeOk) return; cdirAgeOk = true; render(); coachDirSearch({ ageOk: true }); },
  'cdir-card-start': () => { if (!socialAgeOk) return; cdirAgeOk = true; const uid = routeParams(currentRoute())[0]; render(); coachDirCardLoad(uid, { ageOk: true }); },
  'cdir-specialty': (e, el) => {
    const k = el.dataset.k || '';
    coachDir.query.specialty = coachDir.query.specialty === k ? '' : k;
    haptic(); render(); coachDirSearch({ ageOk: cdirAgeOk });
  },
  'cdir-online': () => { coachDir.query.online = !coachDir.query.online; haptic(); render(); coachDirSearch({ ageOk: cdirAgeOk }); },
  'cdir-more': () => { coachDirSearch({ ageOk: cdirAgeOk, more: true }); },
  'cdir-ask': async (e, el) => {
    if (cdirBusy) return;
    const uid = el.dataset.uid;
    cdirBusy = true; render();
    let r;
    try { r = await coachAsk(uid, { ageOk: cdirAgeOk }); } finally { cdirBusy = false; }
    if (!r.ok) { render(); showToast(coachDirErrorText(r.kind), { error: true }); if (r.kind === 'username_required') coachEnsureUsername(true); return; }
    haptic('success'); render();
    showToast('Demande envoyée');
  },
  'cdir-ask-cancel': async () => {
    const p = coachAskPending();
    if (p && !(await confirmSheet('Annuler ta demande ?', `${personName(p)} ne la verra plus.`, 'Annuler la demande'))) return;
    const r = await coachAskCancel();
    if (!r.ok) { showToast(coachDirErrorText(r.kind), { error: true }); return; }
    render(); announce('Demande annulée');
  },
  'cdir-report': async (e, el) => { await cdirReportFlow(el.dataset.uid); },
  'cdir-block': async (e, el) => { await cdirBlockFlow(el.dataset.uid); },
  'cdir-listed': () => { const d = cdirDraftOf(); d.listed = !d.listed; haptic(); render(); },
  'cdir-me-online': () => { const d = cdirDraftOf(); d.online = !d.online; haptic(); render(); },
  'cdir-me-sp': (e, el) => {
    const d = cdirDraftOf(), k = el.dataset.k;
    if (d.specialties.includes(k)) d.specialties = d.specialties.filter(x => x !== k);
    else if (d.specialties.length >= COACH_SPECIALTY_MAX) { showToast(coachDirErrorText('invalid_specialty')); return; }
    else d.specialties = [...d.specialties, k];
    haptic(); render();
  },
  'cdir-me-limit': (e, el) => { const d = cdirDraftOf(); d.max_students = el.dataset.v ? Number(el.dataset.v) : null; haptic(); render(); },
  'cdir-me-save': async () => {
    if (cdirBusy) return;
    const d = cdirDraftOf();
    d.city = document.getElementById('cdirMeCity')?.value ?? d.city;
    cdirBusy = true; render();
    let r;
    try { r = await coachDirSave(d); } finally { cdirBusy = false; }
    if (!r.ok) {
      render();
      const city = document.getElementById('cdirMeCity'), err = document.getElementById('cdirMeError');
      if (['invalid_city', 'place_required'].includes(r.kind) && city) flagInvalid(city, coachDirErrorText(r.kind));
      else if (err) err.textContent = coachDirErrorText(r.kind);
      if (r.kind === 'username_required') coachEnsureUsername(true);
      haptic('medium');
      return;
    }
    cdirDraft = null; haptic('success'); render();
    showToast(r.data.listed ? 'Fiche enregistrée, visible dans l\'annuaire' : 'Fiche enregistrée, masquée');
  },
  'cdir-accept': async (e, el) => {
    const uid = el.dataset.uid, name = personName(cdirPerson(uid));
    el.disabled = true;
    const r = await coachAnswer(uid, true);
    if (!r.ok) { el.disabled = false; showToast(coachAskErrorText(r.kind), { error: true }); render(); return; }
    haptic('success'); render();
    showToast(`${name} te suit maintenant`);
  },
  'cdir-decline': async (e, el) => {
    const uid = el.dataset.uid, name = personName(cdirPerson(uid));
    if (!(await confirmSheet(`Refuser ${name} ?`, `${name} le verra, et ne pourra pas redemander avant 30 jours.`, 'Refuser'))) return;
    const r = await coachAnswer(uid, false);
    if (!r.ok) { showToast(coachAskErrorText(r.kind), { error: true }); return; }
    render(); announce(`Demande de ${name} refusée`);
  },
  'cdir-ask-more': async (e, el) => {
    const uid = el.dataset.uid, name = personName(cdirPerson(uid));
    const v = await dialog({ type: 'sheet', title: name, actions: [{ label: 'Signaler', value: 'report', style: 'destructive' },
      { label: 'Bloquer', value: 'block', style: 'destructive' }, { label: 'Annuler', style: 'cancel' }] });
    if (v === 'report') await cdirReportFlow(uid);
    if (v === 'block') await cdirBlockFlow(uid);
  },
});

// Frappe : nom (recherche après 350 ms), ville (à la validation ou à la sortie du champ). Le champ garde le clavier.
document.addEventListener('input', e => {
  if (e.target?.id === 'cdirQ') { coachDir.query.q = e.target.value.slice(0, 40); cdirSearchSoon(); }
  if (e.target?.id === 'cdirCity') { coachDir.query.city = e.target.value.slice(0, COACH_CITY_MAX); cdirSearchSoon(); }
  if (e.target?.id === 'cdirMeCity' && cdirDraft) cdirDraft.city = e.target.value.slice(0, COACH_CITY_MAX);
});

onCoachChange(() => {
  const v = currentView();
  // Pendant la frappe d'une recherche, seule la liste est redessinée (le champ garde le clavier et le curseur)
  if (v === 'coach-find' && ['cdirQ', 'cdirCity'].includes(document.activeElement?.id)) { refreshCdirResults(); return; }
  if (v === 'coach-dir' && document.activeElement?.id === 'cdirMeCity') return;
  if (CDIR_VIEWS.includes(v)) render();
  // Élève sans coach : l'adieu d'un coach qui a arrêté, lu une fois par lancement
  if (!cdirFarewellAsked && account.user && coach.state && !coach.state.coach && !coach.state.is_coach && !coachStep.missing) {
    cdirFarewellAsked = true;
    coachFarewellLoad();
  }
  // Coach : nombre de demandes reçues (Réglages › Coach, Mes élèves), relu avec l'état du coach
  if (account.user && coach.state?.is_coach && !coachDir.missing && !coachDir.me && !coachDir.meError && !coachDir.meLoading) coachDirLoadMe();
});
// Autre compte (pas un simple profil relu) : rien de ce lancement ne reste
let cdirUser = null;
onAccountChange(() => {
  const id = account.user?.id || null;
  if (id === cdirUser) return;
  cdirUser = id; cdirFarewellAsked = false; cdirDraft = null; cdirAgeOk = false;
});
