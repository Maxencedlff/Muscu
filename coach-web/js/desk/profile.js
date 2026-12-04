// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : onglet « Profil » de la fiche (#/eleve/<id>/profil ; vague B du 04/12/2026, audit
//  « coach pressé », n° 1 et 13 ; docs/COACH_WEB.md)
//
//  Tout sur une page : objectifs, niveau, jours et durée, matériel, blessures, allergies, notes privées (cadenas,
//  jamais rendues à l'élève). Enregistrement automatique : une puce s'enregistre tout de suite, un texte une seconde
//  après la dernière touche (et dès qu'on quitte le champ ou l'onglet) ; « Annuler mes changements » rend la fiche
//  telle qu'elle était à l'ouverture. Rien n'est perdu en changeant d'onglet : l'enregistrement en attente part
//  aussitôt, un échec garde le brouillon à l'écran et le dit.
//  Bilan « Accueil » : état de la demande (en attente, rempli), ou « Envoyer le bilan Accueil » pour un élève arrivé
//  avant. Logique pure et règles : js/data/coach-profile.js (cleanCoachProfile). Tout texte reçu passe par esc().
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_PF_TEXT_MS = 1000;
const pf = { id: null, loading: false, kind: null, saved: null, draft: null, orig: null, welcome: null, status: '', timer: 0, at: 0, busy: false, sending: false };

const deskPfSnap = v => JSON.stringify({ d: cleanCoachProfile(v?.data), n: cleanCoachProfileNotes(v?.notes) });
const deskPfDirty = () => !!pf.draft && deskPfSnap(pf.draft) !== deskPfSnap(pf.saved);
const deskPfCopy = v => ({ data: { ...cleanCoachProfile(v.data) }, notes: v.notes || '' });

async function deskPfOpen(id, { force = false } = {}) {
  if (!force && pf.id === id && (pf.loading || pf.draft)) return;
  if (pf.id && pf.id !== id) await deskPfFlush();
  Object.assign(pf, { id, loading: true, kind: null, saved: null, draft: null, orig: null, welcome: null, status: '', at: Date.now() });
  deskRender();
  const r = await deskRpc('coach_student_profile', { student: id });
  if (pf.id !== id) return;
  pf.loading = false;
  if (!r.ok) { if (r.kind === 'signed_out') return deskEndSession(); pf.kind = r.kind; deskRender(); return; }
  const c = cleanCoachProfileReply(r.data);
  Object.assign(pf, { saved: deskPfCopy(c), draft: deskPfCopy(c), orig: deskPfCopy(c), welcome: c.welcome });
  deskRender();
}

function deskPfSay(status) {
  pf.status = status;
  const el = document.getElementById('pf-status');
  if (el) { el.textContent = deskPfStatusText(); el.classList.toggle('warn', status === 'error'); }
  const u = document.getElementById('pf-undo');
  if (u) u.hidden = !pf.orig || deskPfSnap(pf.draft) === deskPfSnap(pf.orig);
}
function deskPfStatusText() {
  return { saving: 'Enregistrement…', saved: 'Enregistré', error: 'Pas enregistré : vérifie ta connexion, réessai à la prochaine modification.' }[pf.status]
    || 'Tout s\'enregistre tout seul.';
}
function deskPfQueue(ms) {
  clearTimeout(pf.timer);
  pf.timer = setTimeout(deskPfFlush, ms);
  deskPfSay(deskPfDirty() ? 'saving' : pf.status);
}
async function deskPfFlush() {
  clearTimeout(pf.timer); pf.timer = 0;
  if (!deskPfDirty() || pf.busy) return;
  const id = pf.id, sent = deskPfCopy(pf.draft);
  pf.busy = true;
  deskPfSay('saving');
  const r = await deskRpc('coach_student_profile_save', { student: id, data: sent.data, notes: sent.notes });
  pf.busy = false;
  if (pf.id !== id) return;
  if (!r.ok) {
    if (r.kind === 'signed_out') return deskEndSession();
    deskPfSay('error');
    deskToast(DESK_ERRORS[r.kind] ? deskErrorText(r.kind) : coachErrorText(r.kind));
    return;
  }
  const c = cleanCoachProfileReply(r.data);
  pf.saved = deskPfCopy(c);
  pf.welcome = c.welcome || pf.welcome;
  // Modifié pendant l'envoi : on renvoie la suite
  if (deskPfDirty()) deskPfQueue(200); else deskPfSay('saved');
}

// ── Rendu ───────────────────────────────────────────────────

const deskPfChip = (act, v, on, label, role = 'checkbox', aria = '') => `<button type="button" class="chip" role="${role}" aria-checked="${on}" data-pf="${act}" data-v="${esc(String(v))}" id="pf-${act}-${esc(String(v))}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${esc(label)}</button>`;
const deskPfArea = (key, label, max, ph, rows = 3) => `<label class="fld pf-fld"><span>${esc(label)}</span><textarea id="pf-${key}" data-pf-text="${key}" rows="${rows}" maxlength="${max}" placeholder="${esc(ph)}">${esc(key === 'notes' ? pf.draft.notes : pf.draft.data[key] || '')}</textarea></label>`;

function deskPfWelcomeHtml(r) {
  const w = pf.welcome;
  if (w?.answeredAt) return `<p class="gfoot pf-wel">${deskIcon('checkins', 'xs')}${esc(`Bilan Accueil rempli le ${fmtDate(w.answeredAt, 'short')} : ses réponses ont rempli les champs vides de cette fiche.`)}</p>`;
  if (w) return `<p class="gfoot pf-wel">${deskIcon('checkins', 'xs')}${esc(`Bilan Accueil envoyé le ${fmtDate(w.sentAt, 'short')}, en attente de réponse.`)}</p>`;
  return `<div class="group pf-wel-g"><div class="row"><span class="grow">Bilan Accueil<span class="t2 blk">${esc(`${r.name} le remplit dans son app : ses réponses remplissent cette fiche.`)}</span></span>
    <button type="button" class="btn" id="pf-welcome" data-pf="welcome" ${pf.sending ? 'disabled aria-busy="true"' : ''}>${deskIcon('send', 'sm')}Envoyer le bilan Accueil</button></div></div>`;
}

function deskPfHtml(r) {
  if (pf.id !== r.id || pf.loading) return '<div class="empty" role="status">Chargement du profil…</div>';
  if (pf.kind === 'missing') return '<div class="empty">La fiche profil arrive bientôt : le serveur n\'a pas encore reçu sa mise à jour.</div>';
  if (pf.kind) return `<div class="empty" role="alert">${esc(deskErrorText(pf.kind))}<br><button type="button" class="btn tint" data-pf="retry">Réessayer</button></div>`;
  const d = pf.draft.data;
  const levels = PROFILE_LEVELS.map(([k, l]) => deskPfChip('level', k, d.level === k, l, 'radio')).join('');
  const days = PROFILE_DAY_SHORT.map((l, i) => deskPfChip('day', i + 1, !!d.days?.includes(i + 1), l, 'checkbox', PROFILE_DAY_NAMES[i])).join('');
  const durs = [...new Set([...PROFILE_DURATIONS, ...(d.minutes ? [d.minutes] : [])])].sort((a, b) => a - b)
    .map(m => deskPfChip('minutes', m, d.minutes === m, `${m} min`, 'radio')).join('');
  const gear = PROFILE_GEAR.map(([k, l]) => deskPfChip('gear', k, !!d.gear?.includes(k), l)).join('');
  const changed = deskPfSnap(pf.draft) !== deskPfSnap(pf.orig);
  return `<div class="pf">
    <div class="pf-bar"><span id="pf-status" class="muted grow${pf.status === 'error' ? ' warn' : ''}" role="status">${esc(deskPfStatusText())}</span>
      <button type="button" class="btn link" id="pf-undo" data-pf="undo"${changed ? '' : ' hidden'}>Annuler mes changements</button></div>
    ${deskPfWelcomeHtml(r)}
    <div class="cols pf-cols">
      <section class="gblock" aria-labelledby="h-pf-train"><h2 class="gh" id="h-pf-train">Entraînement</h2><div class="group pad pf-g">
        ${deskPfArea('goals', 'Objectifs', PROFILE_TEXT_MAX, 'Par exemple : prendre 4 kg de muscle d\'ici l\'été')}
        <div class="fld pf-fld"><span id="pf-l-level">Niveau</span><div class="chips" role="radiogroup" aria-labelledby="pf-l-level">${levels}</div></div>
        <div class="fld pf-fld"><span id="pf-l-days">Jours disponibles</span><div class="chips" role="group" aria-labelledby="pf-l-days">${days}</div></div>
        <div class="fld pf-fld"><span id="pf-l-min">Durée d'une séance</span><div class="chips" role="radiogroup" aria-labelledby="pf-l-min">${durs}</div></div>
        <div class="fld pf-fld"><span id="pf-l-gear">Matériel</span><div class="chips" role="group" aria-labelledby="pf-l-gear">${gear}</div></div>
        ${deskPfArea('gearNote', 'Précision sur le matériel', PROFILE_TEXT_MAX, 'Par exemple : haltères jusqu\'à 20 kg', 2)}
      </div></section>
      <section class="gblock" aria-labelledby="h-pf-health"><h2 class="gh" id="h-pf-health">Santé</h2><div class="group pad pf-g">
        ${deskPfArea('injuries', 'Blessures et douleurs', PROFILE_TEXT_MAX, 'Où, depuis quand, ce qu\'il faut éviter')}
        ${deskPfArea('food', 'Allergies et aliments à éviter', PROFILE_TEXT_MAX, 'Par exemple : lactose, arachide')}
      </div>
      <h2 class="gh gap" id="h-pf-notes">${deskIcon('lock', 'xs')}Notes privées</h2><div class="group pad pf-g">
        <label class="fld pf-fld"><span class="sr">Notes privées</span><textarea id="pf-notes" data-pf-text="notes" rows="5" maxlength="${PROFILE_NOTES_MAX}" placeholder="Ce que tu veux retenir sur cet élève" aria-describedby="pf-notes-h">${esc(pf.draft.notes)}</textarea></label>
      </div><div class="gfoot" id="pf-notes-h">${deskIcon('lock', 'xs')}Jamais vues par l'élève.</div></section>
    </div>
    <p class="gfoot">${esc(`${r.name} voit cette fiche dans son app, sans tes notes privées.`)}</p>
  </div>`;
}

// ── Gestes ──────────────────────────────────────────────────

async function deskPfWelcome(id) {
  if (pf.sending) return;
  pf.sending = true; deskRender();
  const w = await deskRpc('coach_welcome');
  const tpl = w.ok && typeof w.data?.template === 'string' ? w.data.template : null;
  const r = tpl ? await deskRpc('coach_checkin_send_now', { template: tpl, students: [id] }) : w;
  pf.sending = false;
  if (!r.ok) { if (r.kind === 'signed_out') return deskEndSession(); deskToast(deskErrorText(r.kind)); deskRender(); return; }
  if (!tpl) { deskToast('Aucun bilan Accueil : choisis-en un dans Mes bilans (« Envoyé à chaque nouvel élève »).'); deskRender(); return; }
  deskToast(Number(r.data?.sent) ? `Bilan Accueil envoyé à ${deskChatRow(id)?.name || 'ton élève'}` : 'Ce bilan attend déjà sa réponse.');
  await deskPfFlush();
  await deskPfOpen(id, { force: true });
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-pf]');
  if (!el || deskRoute().tab !== 'profile' || !pf.draft && el.dataset.pf !== 'retry') return;
  const a = el.dataset.pf, v = el.dataset.v, d = pf.draft?.data;
  if (a === 'retry') { deskPfOpen(deskRoute().id, { force: true }); return; }
  if (a === 'welcome') { deskPfWelcome(pf.id); return; }
  if (a === 'undo') { pf.draft = deskPfCopy(pf.orig); deskRender(); deskPfQueue(0); document.getElementById('pf-status')?.focus?.(); return; }
  if (a === 'level') d.level = d.level === v ? undefined : v;
  else if (a === 'minutes') d.minutes = d.minutes === Number(v) ? undefined : Number(v);
  else if (a === 'day' || a === 'gear') {
    const key = a === 'day' ? 'days' : 'gear', x = a === 'day' ? Number(v) : v;
    const list = d[key] || [];
    d[key] = list.includes(x) ? list.filter(y => y !== x) : [...list, x];
  } else return;
  pf.draft.data = cleanCoachProfile(d);
  const focus = el.id;
  deskRender();
  document.getElementById(focus)?.focus();
  deskPfQueue(0);
});
document.addEventListener('input', e => {
  const k = e.target.dataset?.pfText;
  if (!k || !pf.draft) return;
  if (k === 'notes') pf.draft.notes = e.target.value; else pf.draft.data = { ...pf.draft.data, [k]: e.target.value };
  deskPfQueue(DESK_PF_TEXT_MS);
});
// Quitter un champ : enregistré tout de suite ; texte remis en forme (espaces aux bords) seulement s'il a changé
document.addEventListener('focusout', e => { if (e.target.dataset?.pfText && pf.timer) deskPfFlush(); });
// Changer d'onglet ou d'écran : l'enregistrement en attente part aussitôt (rien n'est perdu)
window.addEventListener('hashchange', () => { if (pf.timer || deskPfDirty()) deskPfFlush(); });
window.addEventListener('beforeunload', e => { if (deskPfDirty()) { deskPfFlush(); e.preventDefault(); e.returnValue = ''; } });
