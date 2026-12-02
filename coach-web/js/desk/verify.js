// ═══════════════════════════════════════════════════════════
//  Vérification des coachs (#/verification), réservée aux administrateurs (docs/COACHS_V2.md, « 1. Vérification » ;
//  migration 20261204010000_verification_coachs.sql). Un compte qui n'est pas administrateur ne voit ni l'écran ni
//  l'entrée de la barre : admin_coach_queue lui répond not_found, et chaque décision est revérifiée par le serveur.
//
//  - Demandes en attente, les plus anciennes d'abord : pseudo, nom sur la carte, numéro, diplôme, date, et le lien de
//    la fiche officielle sur le site du ministère (recherche-educateur.sports.gouv.fr) : on y vérifie soi-même ; aucune
//    lecture automatique de ce site.
//  - Valider (un geste) ; Refuser : motifs tout faits ou texte libre (5 à 500 caractères, montré au coach), puis
//    « Refuser et prévenir ». Dans les deux cas l'e-mail au coach part tout de suite (fonction coach-request-alert,
//    mode { decision }) ; s'il n'est pas parti, « Envoyer l'e-mail » dans les décisions récentes (30 jours).
//  Logique pure en tête (testée par tests/unit/coachs-v2.mjs), puis l'écran et ses gestes.
// ═══════════════════════════════════════════════════════════
'use strict';

const VF_REASONS = [
  'Carte introuvable sur le site du ministère des Sports.',
  'Le nom ne correspond pas à celui de la carte.',
  'Carte professionnelle expirée.',
  'Ce diplôme ne permet pas d\'encadrer la musculation contre rémunération.',
];
const VF_REASON_MIN = 5, VF_REASON_MAX = 500;
const vf = { admin: null, queue: null, error: null, busy: new Set(), rejecting: null, reasons: {}, mailing: new Set(), probed: false };

// ── Logique pure ────────────────────────────────────────────

const VF_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VF_EAPS_RE = /^https:\/\/recherche-educateur\.sports\.gouv\.fr(\/CartePro\/[0-9]{2}[0-9AB][0-9]{2}ED[0-9]{4,5})?$/;
// Réponse de admin_coach_queue nettoyée : lien EAPS gardé seulement s'il pointe bien sur le site du ministère
function vfCleanQueue(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const pend = (Array.isArray(r.pending) ? r.pending : []).filter(x => x && VF_UUID_RE.test(x.user_id)).map(x => ({
    user_id: x.user_id, username: str(x.username, 20) || null, avatar: str(x.avatar, 8), card_name: str(x.card_name, 80),
    card_number: str(x.card_number, 20), diploma: str(x.diploma, 80), created_at: Date.parse(x.created_at) || null,
    eaps_url: VF_EAPS_RE.test(x.eaps_url) ? x.eaps_url : 'https://recherche-educateur.sports.gouv.fr',
  }));
  const dec = (Array.isArray(r.decided) ? r.decided : []).filter(x => x && VF_UUID_RE.test(x.user_id) && ['approved', 'rejected'].includes(x.status)).map(x => ({
    user_id: x.user_id, username: str(x.username, 20) || null, card_name: str(x.card_name, 80), status: x.status,
    reason: str(x.reason, 500), decided_at: Date.parse(x.decided_at) || null, mailed: x.mailed === true,
  }));
  return { pending: pend, decided: dec };
}
// Motif saisi : espaces resserrées ; null s'il est trop court ou trop long
function vfReasonOk(t) {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return [...s].length >= VF_REASON_MIN && [...s].length <= VF_REASON_MAX ? s : null;
}
function vfWhen(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
}

// ── Serveur ─────────────────────────────────────────────────

// Comme deskRpc (js/desk/api.js), avec les refus propres à cet écran (not_pending : déjà décidée, autre onglet)
async function vfRpc(fn, args) {
  const c = deskClient();
  if (!c || !desk.user) return { ok: false, kind: 'signed_out' };
  try {
    const { data, error } = await c.rpc(fn, args);
    if (!error) return { ok: true, data };
    const m = String(error.message || '');
    for (const k of ['not_pending', 'reason_required']) if (m.includes(k)) return { ok: false, kind: k };
    return { ok: false, kind: coachErrorKind(error) };
  } catch (e) { return { ok: false, kind: coachErrorKind(e) || 'server' }; }
}

async function deskVerifyLoad() {
  const r = await vfRpc('admin_coach_queue');
  if (r.ok) { vf.admin = true; vf.queue = vfCleanQueue(r.data); vf.error = null; } else if (r.kind === 'not_found' || r.kind === 'missing') { vf.admin = false; vf.queue = null; } else vf.error = r.kind;
  return r;
}
// Une fois par session : l'entrée « Vérification » n'apparaît que pour un administrateur
async function deskVerifyProbe() {
  if (vf.probed || !desk.user) return;
  vf.probed = true;
  await deskVerifyLoad();
  if (vf.admin || deskRoute().name === 'verify') deskRender();
}
async function deskVerifyMail(uid) {
  try {
    const { data, error } = await deskClient().functions.invoke('coach-request-alert', { body: { decision: uid } });
    return !error && data?.mailed === true;
  } catch { return false; }
}

// Déconnexion, autre compte : rien de l'écran ne reste
function deskVerifyReset() { Object.assign(vf, { admin: null, queue: null, error: null, rejecting: null, reasons: {}, probed: false }); vf.busy.clear(); vf.mailing.clear(); }

// ── Écran ───────────────────────────────────────────────────

function deskVerifyNav(active) {
  if (!vf.admin) return '';
  return `<a class="nav-i${active === 'verify' ? ' on' : ''}" href="#/verification"${active === 'verify' ? ' aria-current="page"' : ''}>${deskIcon('check')}<span class="lbl">Vérification</span>${vf.queue?.pending.length ? `<span class="count">${vf.queue.pending.length}</span>` : ''}</a>`;
}
// Réglages (administrateur) : l'entrée sur téléphone, où la barre d'onglets n'a pas la place
function deskVerifySettingsHtml() {
  if (!vf.admin) return '';
  const n = vf.queue?.pending.length || 0;
  return `<section class="narrow" aria-labelledby="h-vf"><h2 class="gh gap" id="h-vf">Équipe MDLF Training</h2><div class="group">
      <a class="row act" href="#/verification"><span class="grow">Vérification des coachs</span>${n ? `<span class="v">${n} en attente</span>` : ''}${deskIcon('chevron')}</a></div></section>`;
}
function vfCardHtml(x) {
  const busy = vf.busy.has(x.user_id), rej = vf.rejecting === x.user_id;
  const reason = vf.reasons[x.user_id] ?? '';
  const who = x.username ? esc(x.username) : 'sans pseudo';
  return `<li class="group vf-card" aria-labelledby="vf-${esc(x.user_id)}">
      <div class="row"><span class="vf-av" aria-hidden="true">${esc(x.avatar || '?')}</span><div class="grow"><b id="vf-${esc(x.user_id)}">${who}</b><span class="t2 blk">Demande du ${esc(vfWhen(x.created_at))}</span></div></div>
      <div class="row"><span class="grow t2">Nom sur la carte</span><span class="v vf-val">${esc(x.card_name)}</span></div>
      <div class="row"><span class="grow t2">Numéro de carte</span><span class="v vf-val num">${esc(x.card_number)}</span></div>
      <div class="row"><span class="grow t2">Diplôme</span><span class="v vf-val">${esc(x.diploma)}</span></div>
      <a class="row act" href="${esc(x.eaps_url)}" target="_blank" rel="noopener noreferrer" aria-label="Vérifier sur le site du ministère (nouvel onglet)"><span class="grow">Vérifier sur le site du ministère</span>${deskIcon('ext')}</a>
      ${rej ? `<div class="row vf-reject"><div class="grow">
        <span class="t2 blk" id="vf-rl-${esc(x.user_id)}">Motif montré au coach</span>
        <div class="chips vf-chips" role="group" aria-labelledby="vf-rl-${esc(x.user_id)}">${VF_REASONS.map((t, i) => `<button type="button" class="chip" role="radio" aria-checked="${reason === t}" data-action="vf-reason" data-uid="${esc(x.user_id)}" data-i="${i}">${esc(t)}</button>`).join('')}</div>
        <textarea id="vf-r-${esc(x.user_id)}" class="vf-text" maxlength="${VF_REASON_MAX}" rows="2" aria-labelledby="vf-rl-${esc(x.user_id)}" placeholder="Ou écris le motif">${esc(reason)}</textarea>
        <div class="vf-acts"><button type="button" class="btn" data-action="vf-reject-cancel">Annuler</button><button type="button" class="btn danger" data-action="vf-reject" data-uid="${esc(x.user_id)}" ${busy ? 'disabled aria-busy="true"' : ''}>Refuser et prévenir</button></div>
      </div></div>`
    : `<div class="row vf-acts"><button type="button" class="btn" data-action="vf-reject-open" data-uid="${esc(x.user_id)}" ${busy ? 'disabled' : ''}>Refuser</button><button type="button" class="btn fill" data-action="vf-approve" data-uid="${esc(x.user_id)}" ${busy ? 'disabled aria-busy="true"' : ''}>Valider</button></div>`}
    </li>`;
}
function vfDecidedHtml(x) {
  const mailing = vf.mailing.has(x.user_id);
  return `<div class="row"><div class="grow"><b>${x.username ? esc(x.username) : 'sans pseudo'}</b><span class="t2 blk">${x.status === 'approved' ? 'Validé' : 'Refusé'} le ${esc(vfWhen(x.decided_at))}${x.reason ? ` · ${esc(x.reason)}` : ''}</span></div>
      ${x.mailed ? '<span class="v">E-mail envoyé</span>' : `<button type="button" class="btn tint" data-action="vf-mail" data-uid="${esc(x.user_id)}" ${mailing ? 'disabled aria-busy="true"' : ''}>Envoyer l'e-mail</button>`}</div>`;
}
function deskVerifyHtml() {
  const q = vf.queue;
  const head = `<div class="head"><div class="grow"><h1 class="title">Vérification des coachs</h1><p class="t2">${q ? (q.pending.length ? `${q.pending.length} demande${q.pending.length > 1 ? 's' : ''} en attente` : 'Aucune demande en attente') : ''}</p></div>
    <button type="button" class="btn" data-action="vf-reload">Actualiser</button></div>`;
  if (vf.admin === false) return `${head}<div class="empty" role="status">Cet écran est réservé à l'équipe de MDLF Training.</div>`;
  if (!q) return `${head}<div class="empty" role="status">${vf.error ? esc(deskErrorText(vf.error)) : 'Chargement…'}</div>`;
  return `${head}
    <section class="narrow" aria-labelledby="vf-h1"><h2 class="gh" id="vf-h1">En attente</h2>
      ${q.pending.length ? `<ul class="vf-list">${q.pending.map(vfCardHtml).join('')}</ul>` : '<div class="group"><div class="row"><span class="grow t2">Tout est à jour.</span></div></div>'}
      <div class="gfoot">Ouvre la fiche officielle : le nom et le numéro doivent correspondre, la carte être valide. Valider donne le rôle coach et son code permanent ; refuser montre le motif au coach.</div></section>
    <section class="narrow" aria-labelledby="vf-h2"><h2 class="gh gap" id="vf-h2">Décisions récentes</h2>
      <div class="group">${q.decided.length ? q.decided.map(vfDecidedHtml).join('') : '<div class="row"><span class="grow t2">Aucune décision ces 30 derniers jours.</span></div>'}</div></section>`;
}

// ── Gestes ──────────────────────────────────────────────────

async function vfDecide(uid, decision, reason = null) {
  vf.busy.add(uid); deskRender();
  const r = await vfRpc('admin_coach_decide', { target: uid, decision, reason });
  vf.busy.delete(uid);
  if (!r.ok) {
    deskRender();
    deskToast(r.kind === 'not_found' ? 'Cet écran est réservé à l\'équipe.' : r.kind === 'not_pending' ? 'Déjà décidée (autre onglet ?).'
      : r.kind === 'reason_required' ? `Écris un motif de ${VF_REASON_MIN} à ${VF_REASON_MAX} caractères.` : deskErrorText(r.kind));
    await deskVerifyLoad(); deskRender();
    return;
  }
  vf.rejecting = null; delete vf.reasons[uid];
  const mailed = await deskVerifyMail(uid);
  await deskVerifyLoad(); deskRender();
  deskToast(`${decision === 'approve' ? 'Validé' : 'Refusé'}${mailed ? ', e-mail envoyé au coach' : ' : e-mail pas parti, renvoie-le dans les décisions récentes'}`);
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  const a = el?.dataset.action;
  if (!a || !a.startsWith('vf-')) return;
  const uid = el.dataset.uid;
  if (a === 'vf-reload') { await deskVerifyLoad(); deskRender(); deskToast('Liste à jour'); }
  else if (a === 'vf-approve' && uid && !vf.busy.has(uid)) {
    const x = vf.queue?.pending.find(p => p.user_id === uid);
    if (!(await deskConfirm({ title: `Valider ${x?.username || 'ce compte'} ?`, text: 'Tu as vérifié la carte sur le site du ministère. Le compte devient coach et reçoit un e-mail.', ok: 'Valider' }))) return;
    await vfDecide(uid, 'approve');
  } else if (a === 'vf-reject-open') { vf.rejecting = uid; deskRender(); document.getElementById(`vf-r-${uid}`)?.focus(); }
  else if (a === 'vf-reject-cancel') { vf.rejecting = null; deskRender(); }
  else if (a === 'vf-reason') { vf.reasons[uid] = VF_REASONS[Number(el.dataset.i)] || ''; deskRender(); }
  else if (a === 'vf-reject' && uid && !vf.busy.has(uid)) {
    const why = vfReasonOk(document.getElementById(`vf-r-${uid}`)?.value ?? vf.reasons[uid]);
    if (!why) { deskToast(`Écris un motif de ${VF_REASON_MIN} à ${VF_REASON_MAX} caractères.`); document.getElementById(`vf-r-${uid}`)?.focus(); return; }
    await vfDecide(uid, 'reject', why);
  } else if (a === 'vf-mail' && uid && !vf.mailing.has(uid)) {
    vf.mailing.add(uid); deskRender();
    const ok = await deskVerifyMail(uid);
    vf.mailing.delete(uid);
    await deskVerifyLoad(); deskRender();
    deskToast(ok ? 'E-mail envoyé au coach' : 'E-mail pas parti : réessaie dans un moment.');
  }
});
document.addEventListener('input', e => {
  const m = /^vf-r-(.+)$/.exec(e.target?.id || '');
  if (m) vf.reasons[m[1]] = e.target.value.slice(0, VF_REASON_MAX);
});
