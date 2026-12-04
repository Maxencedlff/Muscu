// ═══════════════════════════════════════════════════════════
//  Fiche profil d'un élève (vague B du 04/12/2026, audit « coach pressé », n° 1 et 13), écrans de l'app :
//  - coach, fiche d'un élève : cellule « Profil » avec le résumé (« Intermédiaire · 3 j/sem · 60 min · Salle »), qui
//    ouvre une feuille d'édition : objectifs, niveau, jours, durée, matériel, blessures, allergies, notes privées
//    (cadenas, jamais vues par l'élève). Un toucher par puce, « Enregistrer » une seule fois ;
//  - élève, Mon coach : « Ma fiche » en lecture seule, sans les notes privées, seulement si elle n'est pas vide ;
//  - espace coach ouvert : le modèle « Accueil » est créé une fois (coach_welcome), sans lui le serveur n'envoie rien
//    d'office à un nouvel élève.
//  Données et appels : js/data/coach-profile.js. Serveur sans la fiche : rien ne s'affiche. Rien au pointerdown.
// ═══════════════════════════════════════════════════════════
'use strict';

let cprofWelcomed = null;   // compte pour lequel coach_welcome a été appelé pendant cette session
function coachWelcomeEnsure() {
  const id = account.user?.id;
  if (!id || cprofWelcomed === id || cprof.available === false) return;
  cprofWelcomed = id;
  coachRpc('coach_welcome').then(r => cprofNote(r));
}

// Cellule de la fiche d'un élève (coach)
function coachProfileGroupHtml(uid) {
  if (cprof.available === false) return '';
  const e = cprof.coach[uid];
  const w = e?.welcome;
  const sub = !e ? 'Chargement…' : profileSummary(e.data) || (coachProfileEmpty(e.data) ? 'Objectifs, blessures, matériel, disponibilités' : 'Objectifs et notes');
  const foot = w && !w.answeredAt ? `<div class="group-foot">Bilan Accueil envoyé le ${esc(fmtDate(w.sentAt, 'short'))}, pas encore rempli : ses réponses rempliront la fiche.</div>` : '';
  return `
        <div class="group">
          <button class="cell cell--nav" data-action="coach-profile-edit" data-uid="${esc(uid)}" ${e ? '' : 'disabled'}>
            ${icon('person.crop.circle', 22)}<span class="cell__body"><span class="cell__title">Profil</span><span class="cell__sub">${esc(sub)}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>${foot}`;
}

const cprofChip = (group, v, on, label, aria = '') => `<button type="button" class="cprof-chip" data-g="${group}" data-v="${esc(String(v))}" aria-pressed="${on}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${esc(label)}</button>`;
const cprofArea = (id, label, value, ph) => `<label><span class="cprof-label">${esc(label)}</span><textarea id="${id}" class="coach-textarea" rows="2" maxlength="${PROFILE_TEXT_MAX}" placeholder="${esc(ph)}">${esc(value || '')}</textarea></label>`;

async function coachProfileSheet(uid) {
  const e = cprof.coach[uid];
  if (!e) return;
  const d = e.data;
  const durs = [...new Set([...PROFILE_DURATIONS, ...(d.minutes ? [d.minutes] : [])])].sort((a, b) => a - b);
  const body = `
    <div class="cprof-form">
      ${cprofArea('cprofGoals', 'Objectifs', d.goals, 'Par exemple : prendre 4 kg de muscle')}
      <fieldset><legend class="cprof-label">Niveau</legend><div class="cprof-chips" data-one="1">${PROFILE_LEVELS.map(([k, l]) => cprofChip('level', k, d.level === k, l)).join('')}</div></fieldset>
      <fieldset><legend class="cprof-label">Jours disponibles</legend><div class="cprof-chips">${PROFILE_DAY_SHORT.map((l, i) => cprofChip('days', i + 1, !!d.days?.includes(i + 1), l, PROFILE_DAY_NAMES[i])).join('')}</div></fieldset>
      <fieldset><legend class="cprof-label">Durée d'une séance</legend><div class="cprof-chips" data-one="1">${durs.map(m => cprofChip('minutes', m, d.minutes === m, `${m} min`)).join('')}</div></fieldset>
      <fieldset><legend class="cprof-label">Matériel</legend><div class="cprof-chips">${PROFILE_GEAR.map(([k, l]) => cprofChip('gear', k, !!d.gear?.includes(k), l)).join('')}</div></fieldset>
      ${cprofArea('cprofGearNote', 'Précision sur le matériel', d.gearNote, 'Facultatif')}
      ${cprofArea('cprofInjuries', 'Blessures et douleurs', d.injuries, 'Où, depuis quand, ce qu\'il faut éviter')}
      ${cprofArea('cprofFood', 'Allergies et aliments à éviter', d.food, 'Facultatif')}
      <label><span class="cprof-label">Notes privées</span><textarea id="cprofNotes" class="coach-textarea" rows="3" maxlength="${PROFILE_NOTES_MAX}" placeholder="Ce que tu veux retenir" aria-describedby="cprofNotesHint">${esc(e.notes)}</textarea>
        <span class="cprof-lock" id="cprofNotesHint">${icon('lock', 14)}Jamais vues par l'élève.</span></label>
    </div>`;
  const read = panel => {
    const picked = g => [...panel.querySelectorAll(`.cprof-chip[data-g="${g}"][aria-pressed="true"]`)].map(b => b.dataset.v);
    return {
      data: cleanCoachProfile({ goals: $('#cprofGoals', panel).value, gearNote: $('#cprofGearNote', panel).value, injuries: $('#cprofInjuries', panel).value,
        food: $('#cprofFood', panel).value, level: picked('level')[0], days: picked('days').map(Number), minutes: Number(picked('minutes')[0]) || undefined,
        gear: picked('gear') }),
      notes: cleanCoachProfileNotes($('#cprofNotes', panel).value),
    };
  };
  const res = sheet({ title: 'Profil', confirm: 'Enregistrer', body,
    onConfirm: async panel => {
      const v = read(panel);
      if (profileSame(v.data, e.data) && v.notes === e.notes) return { saved: false };
      const r = await coachProfileSave(uid, v.data, v.notes);
      if (!r.ok) { if (r.kind !== 'busy') showToast(coachErrorText(r.kind), { error: true }); return false; }
      return { saved: true };
    } });
  const panel = [...document.querySelectorAll('.sheet-root .cprof-form')].pop();
  // Une puce : un toucher (click, jamais pointerdown) ; Niveau et Durée : un seul choix, retouché = retiré
  panel?.addEventListener('click', ev => {
    const b = ev.target.closest('.cprof-chip');
    if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true';
    if (b.parentElement.dataset.one) b.parentElement.querySelectorAll('.cprof-chip').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', String(on));
    haptic();
  });
  const r = await res;
  if (r?.saved) showToast('Profil enregistré');
  render();
}

// Mon coach (élève) : ma fiche, sans les notes privées
function studentProfileHtml() {
  const rows = cprof.available !== false && cprof.mine?.data ? profileRows(cprof.mine.data) : [];
  if (!rows.length) return '';
  return `
        <div class="group-title">Ma fiche</div>
        <div class="group">${rows.map(([t, v]) => `
          <div class="cell cprof-row"><span class="cell__body"><span class="cell__title">${esc(t)}</span><span class="cell__sub">${esc(v)}</span></span></div>`).join('')}</div>
        <div class="group-foot">Tenue par ${myCoachWord('ton')}. Une erreur ? Dis-le-lui dans vos messages.</div>`;
}

registerActions({
  'coach-profile-edit': (e, el) => coachProfileSheet(el.dataset.uid),
});
