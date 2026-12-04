// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : gestes des gains de saisie de l'onglet Programme (docs/COACH_WEB.md, « Vague A : tout
//  remplir vite ») ; logique pure dans js/desk/prog-edit-model.js.
//  - Séances : afficher, dupliquer, supprimer ; dupliquer le programme.
//  - Réglages d'un exercice : superset (« Enchaîner avec … »), tempo, lien vidéo de démonstration (https seulement).
//  - Même repos pour toute la séance ; « Coller une liste » (Excel, Google Sheets, texte : moteur d'import de l'app).
//  - Réglages › Nouvel exercice : séries, fourchette et repos par défaut, gardés sur cet ordinateur (localStorage,
//    mdlf_coach_web_ex_def : une préférence du coach, aucune donnée d'élève).
// ═══════════════════════════════════════════════════════════
'use strict';

// ── Valeurs par défaut du coach (Réglages › Nouvel exercice) ──
const DESK_PG_DEF_KEY = 'mdlf_coach_web_ex_def';
function deskPgDefs() {
  try { const raw = localStorage.getItem(DESK_PG_DEF_KEY); return raw ? deskPgCleanDefaults(JSON.parse(raw)) : { ...DESK_PG_DEF }; } catch { return { ...DESK_PG_DEF }; }
}
function deskPgSaveDefs(def) {
  try { localStorage.setItem(DESK_PG_DEF_KEY, JSON.stringify(deskPgCleanDefaults(def))); return true; } catch { return false; }
}
function deskPgDefaultsSettingsHtml() {
  const d = deskPgDefs();
  const rests = [['', 'Celui de l\'élève'], ...DESK_PG_RESTS.map(x => [String(x), fmtRest(x)])];
  return `<section class="narrow" aria-labelledby="h-def"><h2 class="gh" id="h-def">Nouvel exercice</h2><div class="group">
      <div class="row"><label class="grow" for="def-sets">Séries</label><input id="def-sets" class="in pg-n" data-def-f="sets" inputmode="numeric" autocomplete="off" value="${d.sets}"></div>
      <div class="row"><span class="grow" id="def-reps-l">Reps</span><input id="def-lo" class="in pg-n" data-def-f="repMin" inputmode="numeric" autocomplete="off" value="${d.repMin ?? ''}" aria-label="Reps, bas de la fourchette (vide : reps fixes)">
        <span class="muted">à</span><input id="def-hi" class="in pg-n" data-def-f="repMax" inputmode="numeric" autocomplete="off" value="${d.repMax}" aria-label="Reps, haut de la fourchette"></div>
      <div class="row"><span class="grow" aria-hidden="true">Repos</span>${deskCkSelectHtml('def-rest', 'Repos', rests, d.rest ? String(d.rest) : '', 'data-def-f="rest"')}</div>
    </div><div class="gfoot">${esc(`Pris par chaque exercice ajouté à un programme, à la main ou dans une liste collée (la liste garde ce qu'elle précise). Bas de la fourchette vide : reps fixes. Gardé sur cet ordinateur.`)}</div></section>`;
}
document.addEventListener('change', e => {
  const f = e.target.dataset?.defF;
  if (!f) return;
  const d = deskPgDefs();
  const v = e.target.value.trim();
  if (f === 'repMin') d.repMin = v === '' ? null : v;
  else d[f] = v;
  deskPgSaveDefs(d);
  const id = e.target.id;
  deskRender();
  document.getElementById(id)?.focus();
  deskAnnounce(`Nouvel exercice : ${deskPgDefaultsText(deskPgDefs())}`);
});

// ── Séance affichée ──
function deskPgShow(id, i) {
  pg.sel = Math.max(0, Math.min(i, pg.draft.sessions.length - 1)); pg.open = null; pg.bad = null;
  history.replaceState(null, '', `#/eleve/${encodeURIComponent(id)}/programme/${encodeURIComponent(pg.draft.sessions[pg.sel].key)}`);
  deskRender();
}

// ── Champs vérifiés avant d'être pris (lien de démonstration, tempo tapé) ──
// Rend la valeur à prendre, ou null si elle est refusée (l'aide sous le champ le dit, le texte tapé reste)
function deskPgCheckField(e, f, value) {
  const t = String(value ?? '').trim();
  // Lien : même règle que l'app (demoUrlInput, js/data/coach.js : « youtu.be/… » complété en https://, http:// refusé)
  const demo = f === 'demo' ? demoUrlInput(t) : null;
  const msg = demo ? (demo.ok ? '' : demo.msg) : f === 'tempo' && t && !parseTempo(t) ? 'Tempo illisible : 4 chiffres de 0 à 10 ou X, comme 3-1-1-0.' : '';
  if (pg.bad === `${f}-${e._k}`) pg.bad = null;
  if (!msg) return demo ? demo.url ?? '' : t;
  Object.assign(pg, { bad: `${f}-${e._k}`, badVal: t, badMsg: msg });
  deskAnnounce(msg);
  return null;
}

// ── Même repos pour toute la séance ──
function deskPgRestAllPick(v) {
  const s = pg.draft?.sessions[pg.sel];
  if (!s || v === '-') return;
  const n = deskPgRestAll(s, v);
  deskRender();
  document.getElementById('pg-restall')?.focus();
  deskToast(n ? `Repos ${v ? fmtRest(Number(v)) : 'de l\'élève'} pour toute la séance « ${s.label} »` : 'Toute la séance avait déjà ce repos');
}

// ── Gestes de la séance, du programme et des réglages d'un exercice. Rend true si le geste est pris ici. ──
function deskPgToolClick(a, el, x, route) {
  const d = pg.draft, name = deskChatRow(route.id)?.name || 'ton élève';
  if (a === 'tempo' && x) {
    deskPgPatch(x.e, 'tempo', el.dataset.v); pg.bad = null;
    deskRender(); document.querySelector(`[data-pg="tempo"][data-k="${x.e._k}"][data-v="${el.dataset.v}"]`)?.focus();
    deskAnnounce(x.e.tempo ? `Tempo ${x.e.tempo}` : 'Sans tempo');
    return true;
  }
  if (a === 'link' && x) {
    const i = x.s.exercises.indexOf(x.e), next = x.s.exercises[i + 1];
    const res = deskPgToggleLink(x.s, x.e._k);
    if (!res) return true;
    deskRender(); document.getElementById(`pg-link-${x.e._k}`)?.focus();
    const b = deskPgBlockOf(x.s, x.e._k);
    deskAnnounce(res === 'join' ? `${deskPgBlockName(b.blocks[b.bi])} : enchaînés, sans repos entre eux` : `${x.e.name} et ${next.name} ne sont plus enchaînés`);
    return true;
  }
  if (a === 'copy-session') {
    const s = d.sessions[pg.sel], r = deskPgCopySession(d, pg.sel, pg.fresh);
    if (!r) return true;
    deskPgShow(route.id, r.at);
    document.getElementById('pg-sname')?.focus();
    deskAnnounce(`« ${s.label} » dupliquée en « ${r.s.label} » : renomme-la si besoin`);
    return true;
  }
  if (a === 'remove-session') {
    const s = d.sessions[pg.sel];
    (async () => {
      const n = s.exercises.length;
      if (n && !(await deskConfirm({ title: `Supprimer « ${s.label} » ?`, text: `${n > 1 ? `Ses ${n} exercices partent` : 'Son exercice part'} avec elle${pg.fresh ? '' : `, chez ${name} au prochain envoi`}.`, ok: 'Supprimer la séance', danger: true }))) return;
      if (pg.draft !== d || !deskPgRemoveSession(d, d.sessions.indexOf(s))) return;
      deskPgShow(route.id, Math.min(pg.sel, d.sessions.length - 1));
      deskAnnounce(`« ${s.label} » supprimée`);
      document.querySelector('[data-pg="session"][aria-checked="true"]')?.focus();
    })();
    return true;
  }
  if (a === 'copy-prog') {
    (async () => {
      deskPgCommitFocused();
      if (deskPgDirty() && !pg.fresh && !(await deskConfirm({ title: `Dupliquer « ${d.name} » ?`, text: `Tes changements pas encore envoyés passent dans la copie ; « ${d.name} » reste tel que ${name} l'a reçu.`, ok: 'Dupliquer' }))) return;
      if (pg.draft !== d) return;
      const c = deskPgCopyProgramme(d);
      deskPgUse(c, { fresh: true, blank: true });
      deskRender();
      document.getElementById('pg-name')?.focus();
      deskAnnounce(`« ${c.data.name} » créé, pas encore envoyé : renomme-le si besoin`);
    })();
    return true;
  }
  if (a === 'paste') { deskPgPaste(route.id); return true; }
  return false;
}

// ── Coller une liste ──
// Une ligne de l'aperçu : « 4 × 6 à 8 · repos 2:00 · tempo 3-1-1-0 »
function deskPgExLine(e) {
  const m = measureOf(e);
  const reps = m !== 'reps' ? (m === 'time' ? 'maintien' : 'cardio') : fixedReps(e) ? `${e.repMax}` : `${e.repMin ?? ''} à ${e.repMax}`;
  return [`${e.sets} × ${reps}`, e.rest ? `repos ${fmtRest(e.rest)}` : '', e.tempo ? `tempo ${e.tempo}` : '', e.load ? `${fmtNum(e.load, 2)} kg` : ''].filter(Boolean).join(' · ');
}
// Séances que la liste peut encore ajouter (la séance affichée, vide, prend la première)
function deskPgPasteRoom(d, s) { return DESK_PG_SESS_MAX - d.sessions.length + (s.exercises.length ? 0 : 1); }
function deskPgPasteHtml(r, s, room) {
  if (!r.n) return '<p class="t2">Rien de lu pour l\'instant : une ligne par exercice.</p>';
  const many = r.sessions.length > 1;
  if (many && room <= 0) return `<p class="t2 warn">${esc(`Cette liste a ${r.sessions.length} séances, mais le programme en a déjà ${DESK_PG_SESS_MAX}, le maximum : supprime une séance, ou colle une seule séance à la fois.`)}</p>`;
  const blocks = r.sessions.map(ps => `${many ? `<h3 class="gh">${esc(ps.label)}</h3>` : ''}<ul class="group pg-pv">${ps.exercises.map(e => `<li class="row"><span class="grow"><b>${esc(e.name)}</b>${e._ss ? ' <span class="tag">Superset</span>' : ''}${ps.unknown.includes(e.name) ? ' <span class="tag">Nom gardé tel quel</span>' : ''}<span class="t2 blk">${esc(deskPgExLine(e))}</span></span></li>`).join('')}</ul>`).join('');
  const where = many ? `${plural(Math.min(room, r.sessions.length), 'séance ajoutée', 'séances ajoutées')} au programme${room < r.sessions.length ? ` (${DESK_PG_SESS_MAX} séances au plus : les dernières restent dehors)` : ''}` : `ajoutés à « ${s.label} »`;
  return `<p class="t2">${esc(`${plural(r.n, 'exercice lu', 'exercices lus')}, ${where}.${r.cut ? ' Le texte est trop long : la fin n\'est pas lue.' : ''}`)}</p>${blocks}`;
}
function deskPgPaste(id) {
  const d = pg.draft, s = d?.sessions[pg.sel];
  if (!s) return;
  const def = deskPgDefs();
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm pg-paste';
  dlg.setAttribute('aria-labelledby', 'pp-title');
  dlg.innerHTML = `<h2 id="pp-title" class="dlg-t">Coller une liste d'exercices</h2>
    <p class="dlg-p" id="pp-help">${esc(`Depuis Excel, Google Sheets, un PDF ou un texte : une ligne par exercice. Séries, reps, repos et tempo sont lus quand ils y sont ; sinon, tes valeurs : ${deskPgDefaultsText(def)}.`)}</p>
    <label class="sr" for="pp-text">Liste d'exercices</label>
    <textarea id="pp-text" rows="7" maxlength="${DESK_PG_PASTE_MAX}" aria-describedby="pp-help" placeholder="Développé couché 4x6-8 2 min\nRowing barre 4x8-10\nA1 Curl haltères 3x12\nA2 Extension triceps poulie 3x12"></textarea>
    <div class="pp-prev" role="status" aria-live="polite"></div>
    <div class="dlg-f"><button type="button" class="btn" data-cf="no">Annuler</button><button type="button" class="btn tint" data-cf="yes" disabled>Ajouter</button></div>`;
  document.body.appendChild(dlg);
  let r = { n: 0, sessions: [] }, timer = 0;
  const ta = dlg.querySelector('#pp-text'), prev = dlg.querySelector('.pp-prev'), go = dlg.querySelector('[data-cf="yes"]');
  const paint = () => {
    r = deskPgFromText(ta.value, def);
    const room = deskPgPasteRoom(d, s);
    prev.innerHTML = deskPgPasteHtml(r, s, room);
    go.disabled = !r.n || (r.sessions.length > 1 && room <= 0);
    go.textContent = !r.n ? 'Ajouter' : r.sessions.length > 1 ? `Ajouter ${plural(r.sessions.length, 'séance', 'séances')}` : `Ajouter ${plural(r.n, 'exercice', 'exercices')}`;
    frTypoNode(prev);
  };
  ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(paint, 150); });
  let ok = false;
  dlg.addEventListener('click', e => { const b = e.target.closest('[data-cf]'); if (b) { if (b.dataset.cf === 'yes') { clearTimeout(timer); paint(); ok = r.n > 0 && !go.disabled; } dlg.close(); } });
  dlg.addEventListener('close', () => {
    clearTimeout(timer);
    dlg.remove();
    if (!ok || pg.draft !== d) { document.querySelector('[data-pg="paste"]')?.focus(); return; }
    let msg;
    if (r.sessions.length > 1) {
      // Plusieurs séances lues : la séance affichée, encore vide, prend la première (et son nom)
      const first = !s.exercises.length ? r.sessions.shift() : null;
      if (first) { deskPgRenameSession(s, first.label); deskPgInsert(s, first.exercises); }
      const n = deskPgInsertSessions(d, r.sessions, pg.fresh) + (first ? 1 : 0);
      msg = `${plural(n, 'séance ajoutée', 'séances ajoutées')}${n < r.sessions.length + (first ? 1 : 0) ? ` (${DESK_PG_SESS_MAX} séances au plus)` : ''}`;
    } else {
      const n = deskPgInsert(s, r.sessions[0].exercises);
      msg = `${plural(n, 'exercice ajouté', 'exercices ajoutés')} à « ${s.label} »${n < r.n ? ` (${DESK_PG_EX_MAX} au plus par séance)` : ''}`;
    }
    pg.open = null;
    deskRender();
    deskToast(msg);
    document.getElementById('pg-add')?.focus();
  });
  frTypoNode(dlg);
  dlg.showModal();
  ta.focus();
}
