// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : onglet Programme de la fiche (#/eleve/<id>/programme ; docs/COACH_WEB.md, vague 4 ;
//  maquette 4-programme)
//
//  L'éditeur des séances de l'élève en grand écran : exercices, séries, fourchette ou reps fixes, charge prescrite (une
//  pour toutes les séries, ou série par série : série lourde et séries allégées), repos, technique d'intensification et « sur
//  quelle série », consigne ; colonne « La dernière fois » (ce que l'élève a fait, face à la fourchette). Envoi à
//  l'élève, ou à plusieurs élèves (chacun garde SES charges prescrites). Logique et format : js/desk/prog-model.js
//  (format de l'app, sans divergence). Rien n'est modifié sur l'iPhone du coach : ses programmes restent les siens ;
//  l'élève reçoit une mise à jour, comme depuis l'écran Envoyer de l'app.
//  Changements pas envoyés : barre collée en bas, brouillon automatique sur l'ordinateur (js/desk/drafts.js), confirmation
//  avant de quitter la fiche (et l'onglet du navigateur si le brouillon n'a pas pu être gardé).
// ═══════════════════════════════════════════════════════════
'use strict';

const pg = { id: null, loading: false, kind: null, via: null, list: [], progId: null, fresh: false, blank: false, draft: null, saved: '', sel: 0, open: null, busy: false, at: 0, note: null };
const deskDocCache = { data: undefined, kind: null, at: 0 };

const deskPgDirty = () => !!pg.draft && (pg.fresh || deskPgSnapshot(pg.draft, pg.progId) !== pg.saved);
// Serveur sans coach_student_programmes : un programme déjà envoyé se lit seulement (sa version du compte n'a pas les
// charges prescrites depuis l'iPhone : la renvoyer les effacerait chez l'élève) ; un programme pas encore envoyé part
const deskPgReadOnly = () => pg.via === 'doc' && !pg.fresh;
function deskPgReset() { Object.assign(pg, { id: null, draft: null, saved: '', list: [], progId: null, fresh: false, blank: false, open: null, at: 0, note: null }); }
// replace : un autre programme prend la place de celui-ci dans l'éditeur (même brouillon : ces changements-là partent) ;
// sinon le coach quitte l'onglet et son brouillon reste gardé sur l'ordinateur (js/desk/drafts.js), s'il a pu l'être
async function deskPgLeaveOk({ replace = false } = {}) {
  if (!deskPgDirty()) return true;
  const name = deskChatRow(pg.id)?.name || 'ton élève';
  if (!replace && deskDraftKept('prog')) return deskConfirm({ title: 'Quitter sans envoyer le programme ?', text: `Ton brouillon reste gardé sur cet ordinateur : tu le reprendras depuis la fiche de ${name}. Touche « Envoyer » pour que ${name} le reçoive.`, ok: 'Quitter sans envoyer' });
  return deskConfirm({ title: replace ? 'Remplacer le programme en cours ?' : 'Quitter sans envoyer le programme ?', text: 'Tes changements seront perdus. Touche « Envoyer » pour que ton élève les reçoive.', ok: replace ? 'Remplacer' : 'Quitter sans envoyer', danger: true });
}

// Mon compte (programmes, plans diète), relu au plus toutes les 60 s
async function deskDoc({ force = false } = {}) {
  if (!force && deskDocCache.data !== undefined && Date.now() - deskDocCache.at < DESK_REFRESH_MS) return deskDocCache;
  const r = await deskLoadDoc();
  Object.assign(deskDocCache, r.ok ? { data: r.data, kind: null } : { data: deskDocCache.data ?? null, kind: r.kind }, { at: Date.now() });
  return deskDocCache;
}

async function deskPgOpen(id, { force = false } = {}) {
  if (!force && pg.id === id && (pg.loading || pg.draft || Date.now() - pg.at < DESK_REFRESH_MS)) { deskPgSyncSel(); deskRender(); return; }
  Object.assign(pg, { id, loading: true, kind: null, draft: null, list: [], at: Date.now(), open: null, fresh: false, blank: false, note: null });
  deskRender();
  const [sent, doc] = await Promise.all([deskLoadSentProgs(id), deskDoc()]);
  if (pg.id !== id) return;
  pg.loading = false;
  if (!sent.ok && sent.kind === 'signed_out') return deskEndSession();
  if (sent.ok) { pg.via = 'sent'; pg.list = sent.data.programmes.map(p => ({ ...p, src: 'sent' })); }
  else if (sent.kind === 'missing') {
    // Serveur sans coach_student_programmes : la version de mes programmes gardée sur mon compte, pour ce que j'ai envoyé
    pg.via = 'doc';
    const st = deskChatRow(id)?.st;
    pg.list = (st?.sent || []).filter(x => !isDietSentId(x.id)).sort((a, b) => b.sentAt - a.sentAt).map(x => {
      const v = doc.data ? coachSentPayload(programmeToSent(doc.data, x.id), x.id) : { ok: false };
      return v.ok ? { id: x.id, sentAt: x.sentAt, seen: x.seen, data: v.data, src: 'doc' } : null;
    }).filter(Boolean);
  } else { pg.kind = sent.kind; deskRender(); return; }
  deskPgUse(pg.list.find(p => p.id === pg.progId) || pg.list[0] || null);
  deskRender();
}
// Programme mis dans l'éditeur (p : un envoi de la liste, ou un de mes programmes pas encore envoyé, fresh)
function deskPgUse(p, { fresh = false, blank = false } = {}) {
  if ((p?.id || null) !== pg.progId) pg.sel = 0;   // autre programme : sa première séance (pas le rang de la séance d'avant)
  pg.progId = p?.id || null;
  pg.draft = p ? deskPgDraft(p.data) : null;
  pg.saved = p && !fresh ? deskPgSnapshot(pg.draft, p.id) : '';
  pg.fresh = fresh;
  pg.blank = blank;   // créé ici, vide (deskPgBlank) : nom et séances modifiables
  pg.open = null;
  pg.note = null;
  deskPgSyncSel();
}
// Séance choisie : celle de la route (#/eleve/<id>/programme/<clé>), sinon la première
function deskPgSyncSel() {
  const key = deskRoute().part, n = pg.draft?.sessions.findIndex(s => s.key === key) ?? -1;
  pg.sel = n >= 0 ? n : Math.min(pg.sel, Math.max(0, (pg.draft?.sessions.length || 1) - 1));
}
// Place de l'exercice e dans l'ordre des blocs de la séance s : { block, bi, nb }
function deskPgAt(s, e) {
  const { blocks, bi } = deskPgBlockOf(s, e._k);
  return { block: blocks[bi] || [e], bi, nb: blocks.length };
}
const deskPgEx = k => { for (const s of pg.draft?.sessions || []) { const e = s.exercises.find(x => x._k === k); if (e) return { s, e }; } return null; };

// ── Gabarits ────────────────────────────────────────────────

const deskPgKg = v => (v === null || v === undefined ? '' : fmtNum(v, 3));
const deskPgIn = (id, f, k, value, label, { mode = 'numeric', cls = '' } = {}) =>
  `<input class="in ${cls}" id="${id}" data-pg-f="${f}" data-k="${k}" inputmode="${mode}" autocomplete="off" value="${esc(value)}" aria-label="${esc(label)}"${pg.note?.id === id ? ` aria-invalid="true" aria-describedby="pg-err-${k}"` : ''}>`;
// Saisie refusée ou ramenée aux règles (pg.note, posé au changement : « 500 kg au plus ; charge d'avant gardée. ») :
// message court sous le champ, dans la colonne du champ (cell : 'sets', 'reps' ou 'load')
const deskPgNoteCell = f => (f === 'sets' ? 'sets' : f === 'repMin' || f === 'repMax' ? 'reps' : f === 'load' || f.startsWith('loads.') ? 'load' : '');
const deskPgNoteHtml = (k, cell) => (pg.note && pg.note.k === k && deskPgNoteCell(pg.note.f) === cell ? `<span class="pg-err" id="pg-err-${k}">${esc(pg.note.msg)}</span>` : '');
// Champ changé : règles de l'app (deskPgPatch), message gardé pour le rendu et dit au lecteur d'écran. Rend le message
function deskPgApply(t, e, f) {
  const out = {};
  deskPgPatch(e, f, t.value, out);
  pg.note = out.note ? { id: t.id, k: e._k, f, msg: out.note, at: Date.now() } : null;
  if (out.note) deskAnnounce(out.note);
  return out.note || null;
}
function deskPgRestSel(e, id) {
  const opts = [['', 'Par défaut'], ...DESK_PG_RESTS.map(s => [String(s), fmtRest(s)])];
  if (e.rest && !DESK_PG_RESTS.includes(e.rest)) opts.push([String(e.rest), fmtRest(e.rest)]);
  return deskCkSelectHtml(id, `Repos, ${e.name}`, opts, e.rest ? String(e.rest) : '', `data-pg-f="rest" data-k="${e._k}"`);
}

// at : place de l'exercice dans l'ordre des blocs (deskPgAt) ; la poignée ⋮⋮ déplace tout le bloc (superset compris)
function deskPgRowHtml(e, at, rows, name, xs = [e], sess = { exercises: xs }) {
  const k = e._k, reps = measureOf(e) === 'reps', rp = deskPgReps(e), ld = deskPgLoads(e);
  const tag = intensText(e, { short: true });
  const role = blockRole(e) ? ` <span class="tag">${esc(blockRoleLabel(e))}</span>` : '';   // js/data/blocks.js
  const muscles = (catalogueEntry(e.name)?.primary || []).slice(0, 3).map(muscleLabel).filter(Boolean).join(', ');
  const sst = ssTags(xs)[xs.indexOf(e)];   // A1, A2… comme dans la séance de l'app (js/data/supersets.js)
  const exCell = `<div class="pg-ex">${sst ? `<span class="pg-sst" aria-hidden="true">${sst}</span>` : ''}<b dir="auto">${esc(blockName(e, xs))}</b>${role}${tag ? ` <span class="tag">${esc(tag.charAt(0).toUpperCase() + tag.slice(1))}</span>` : ''}${at.block.length > 1 && at.block[0] === e ? ` <span class="tag">${esc(ssKind(at.block.length))}</span>` : ''}
    ${muscles ? `<small>${esc(muscles)}</small>` : ''}${e.consigne ? `<span class="cons" dir="auto">${esc(`« ${e.consigne} »`)}</span>` : ''}</div>`;
  const repsCell = !reps ? `<span class="muted">${esc(measureOf(e) === 'time' ? 'Maintien' : 'Cardio')}</span>`
    : rp.fixed ? `${deskPgIn(`pg-hi-${k}`, 'repMax', k, rp.hi, `Reps fixes, ${e.name}`)}<span class="muted">reps</span>`
      : `${deskPgIn(`pg-lo-${k}`, 'repMin', k, rp.lo ?? '', `Reps, bas de la fourchette, ${e.name}`)}<span class="muted">à</span>${deskPgIn(`pg-hi-${k}`, 'repMax', k, rp.hi, `Reps, haut de la fourchette, ${e.name}`)}`;
  const loadCell = !reps ? '<span class="faint">—</span>' : ld.mode === 'sets'
    ? `<div class="loads">${ld.loads.map((kg, j) => `<span class="ld">${deskPgIn(`pg-ld${j}-${k}`, `loads.${j}`, k, deskPgKg(kg), `Charge de la série ${j + 1}, ${e.name}`, { mode: 'decimal', cls: kg !== null && j === 0 && prescSetTag(e, 0) ? 'on' : '' })}<small>${esc(prescSetTag(e, j) || `série ${j + 1}`)}</small></span>`).join('')}</div>`
    : deskPgIn(`pg-ld-${k}`, 'load', k, deskPgKg(ld.load), `Charge prescrite en kilos, ${e.name}`, { mode: 'decimal', cls: 'w' });
  const last = deskPgLast(rows, e);
  const gap = deskPgLoadGap(e, last);
  const gapHtml = gap ? `<span class="warn blk pg-gap">${esc(`Prescrit ${fmtNum(gap.presc, 2)} kg, fait ${fmtNum(gap.done, 2)} kg`)}</span>${gap.next !== gap.presc
    ? `<button type="button" class="btn link pg-next" data-pg="use-next" data-k="${k}" data-v="${gap.next}">${esc(`Prescrire ${fmtNum(gap.next, 2)} kg`)}<span class="sr">${esc(`, ${e.name}`)}</span></button>` : ''}` : '';
  const lastCell = last ? `<span class="tnum">${esc(last.text)}</span>${last.word ? `<span class="${last.status === 'under' ? 'warn' : 'green'} blk">${esc(last.word)}</span>` : ''}<small class="blk faint">${esc(fmtDate(last.doneAt, 'short'))}</small>${gapHtml}`
    : `<span class="${reps ? 'muted' : 'faint'}">${reps ? 'Pas encore fait' : '—'}</span>`;
  const open = pg.open === k, bn = deskPgBlockName(at.block);
  const grip = at.nb > 1 ? `<button type="button" class="pg-grip" id="pg-grip-${k}" data-pg="grip" data-k="${k}" data-pg-grip="${k}" title="Glisser pour déplacer ; Alt + flèches au clavier"
      aria-label="${esc(`Déplacer ${bn}, position ${at.bi + 1} sur ${at.nb}`)}" aria-describedby="pg-grip-help">${deskIcon('grip', 'sm')}</button>` : '<span class="pg-grip" aria-hidden="true"></span>';
  const ss = at.block.length > 1 ? ` ss${at.block[0] === e ? ' ss-a' : ''}${at.block.at(-1) === e ? ' ss-z' : ''}` : '';
  return `<li class="pg-row${open ? ' open' : ''}${ss}" data-k="${k}">
    ${grip}${exCell}
    <div class="pg-c pg-sets"><span class="pg-l" aria-hidden="true">Séries</span><span class="pg-v">${deskPgIn(`pg-sets-${k}`, 'sets', k, e.sets, `Séries, ${e.name}`)}${deskPgNoteHtml(k, 'sets')}</span></div>
    <div class="pg-c pg-reps"><span class="pg-l" aria-hidden="true">Reps</span><span class="pg-v">${repsCell}${deskPgNoteHtml(k, 'reps')}</span></div>
    <div class="pg-c pg-load"><span class="pg-l" aria-hidden="true">Charge (kg)</span><span class="pg-v">${loadCell}${deskPgNoteHtml(k, 'load')}</span></div>
    <div class="pg-c pg-rest"><span class="pg-l" aria-hidden="true">Repos</span><span class="pg-v">${deskPgRestSel(e, `pg-rest-${k}`)}</span></div>
    <div class="pg-c pg-last"><span class="pg-l" aria-hidden="true">La dernière fois</span><span class="pg-v blk">${lastCell}</span></div>
    <div class="pg-act">${deskPgSsBtn(e, sess)}<button type="button" class="btn link" data-pg="open" data-k="${k}" aria-expanded="${open}" aria-controls="pg-set-${k}" id="pg-open-${k}">Réglages<span class="sr">${esc(`, ${e.name}`)}</span></button></div>
    ${open ? deskPgSettingsHtml(e, at, name, sess) : ''}
  </li>`;
}

// Sur la ligne, sans ouvrir Réglages : « Superset » (enchaîne avec l'exercice suivant) ou « Défaire » (coupe le
// superset après cet exercice). Dernier exercice, ou circuit déjà plein : rien
function deskPgSsBtn(e, s) {
  const k = e._k, next = s.exercises[s.exercises.indexOf(e) + 1];
  if (!next || !deskPgCanLink(s, k)) return '';
  const on = deskPgLinked(s, k);
  const label = on ? `Défaire le superset de ${e.name} et ${next.name}` : `Superset : enchaîner ${e.name} avec ${next.name}`;
  return `<button type="button" class="btn link pg-ssb${on ? ' on' : ''}" data-pg="link" data-k="${k}" id="pg-ssb-${k}" aria-pressed="${on}" title="${esc(label)}" aria-label="${esc(label)}">${deskIcon(on ? 'close' : 'link', 'sm')}${on ? 'Défaire' : 'Superset'}</button>`;
}
// « Enchaîner avec le suivant » : superset (interrupteur, même modèle que l'app) ; dernier exercice : rien à enchaîner
function deskPgLinkHtml(e, s) {
  const k = e._k, next = s.exercises[s.exercises.indexOf(e) + 1];
  if (!next) return '';
  const on = deskPgLinked(s, k), ok = deskPgCanLink(s, k);
  return `<div class="fld sm"><span id="pg-ss-${k}">Superset</span><div class="pg-link">${deskIcon('link', 'sm')}<span class="grow" id="pg-ss-l-${k}" dir="auto">${esc(`Enchaîner avec ${next.name}`)}</span>
      <button type="button" class="switch" role="switch" id="pg-link-${k}" aria-checked="${on}" data-pg="link" data-k="${k}" aria-labelledby="pg-ss-l-${k}" aria-describedby="pg-ss-h-${k}"${ok ? '' : ' aria-disabled="true"'}><span></span></button></div>
    <span class="t2" id="pg-ss-h-${k}">${esc(ok ? 'Sans repos entre les deux, tour par tour ; le repos vient après le dernier.' : `${SS_MAX} exercices au plus dans un circuit.`)}</span></div>`;
}

function deskPgSettingsHtml(e, at, name, s) {
  const k = e._k, reps = measureOf(e) === 'reps', rp = deskPgReps(e), ld = deskPgLoads(e), tc = deskPgTech(e);
  const radio = (act, v, on, label) => `<button type="button" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}" data-pg="${act}" data-k="${k}" data-v="${v}">${esc(label)}</button>`;
  const sub = !!TECHS[tc.tech]?.sub;
  const where = tc.where;
  const chip = (act, v, on, label, role = 'radio') => `<button type="button" class="chip" role="${role}" aria-checked="${on}" data-pg="${act}" data-k="${k}" data-v="${v}">${esc(label)}</button>`;
  const chips = sub ? `<div class="fld sm"><span id="pg-wh-${k}">Sur quelle série</span><div class="chips" role="group" aria-labelledby="pg-wh-${k}">
      ${chip('where', 'last', where === 'last', 'Dernière')}${chip('where', 'all', where === 'all', 'Toutes')}
      ${Array.from({ length: e.sets }, (_, j) => chip('set-n', j + 1, Array.isArray(where) ? where.includes(j + 1) : where === 'all' || j === e.sets - 1, `Série ${j + 1}`, 'checkbox')).join('')}
    </div><span class="t2">${esc(intensText(e) || '')}</span></div>` : '';
  return `<div class="pg-set" id="pg-set-${k}" role="group" aria-label="${esc(`Réglages de ${e.name}`)}">
    <div class="fld sm"><span id="pg-ro-${k}">Rôle</span><div class="seg" role="radiogroup" aria-labelledby="pg-ro-${k}">${radio('role', 'normal', !blockRole(e), 'Normal')}${radio('role', 'prefat', blockRole(e) === 'prefat', BLOCK_ROLES.prefat)}${radio('role', 'warmup', blockRole(e) === 'warmup', BLOCK_ROLES.warmup)}</div>
      <span class="t2">${esc(BLOCK_ROLE_HELP)}</span></div>
    ${reps ? `<div class="fld sm"><span id="pg-rm-${k}">Reps</span><div class="seg" role="radiogroup" aria-labelledby="pg-rm-${k}">${radio('reps-mode', 'range', !rp.fixed, 'Fourchette')}${radio('reps-mode', 'fixed', rp.fixed, 'Fixes')}</div></div>
    <div class="fld sm"><span id="pg-lm-${k}">Charge prescrite</span><div class="seg" role="radiogroup" aria-labelledby="pg-lm-${k}">${radio('load-mode', 'one', ld.mode === 'one', 'Même charge')}${radio('load-mode', 'sets', ld.mode === 'sets', 'Série par série')}</div>
      <span class="t2">${esc(`${name} la voit dans sa séance, avec la fourchette. Vide : pas de charge prescrite.`)}</span></div>
    <div class="fld sm"><span aria-hidden="true">Technique d'intensification</span>${deskCkSelectHtml(`pg-tech-${k}`, `Technique d'intensification, ${e.name}`, DESK_PG_TECHS, tc.tech, `data-pg-f="tech" data-k="${k}"`)}</div>
    ${chips}` : ''}
    ${deskPgLinkHtml(e, s)}
    <div class="fld sm pg-cons"><label for="pg-cons-${k}">Consigne pour ${esc(name)}</label><textarea dir="auto" id="pg-cons-${k}" data-pg-f="consigne" data-k="${k}" rows="2" maxlength="${CONSIGNE_MAX}" placeholder="Ex : 2 reps en réserve sur la série lourde">${esc(e.consigne || '')}</textarea></div>
    <div class="ck-acts"><button type="button" class="btn" data-pg="up" data-k="${k}" ${at.bi === 0 ? 'aria-disabled="true"' : ''}>${deskIcon('up', 'sm')}Monter<span class="sr">${esc(`, ${deskPgBlockName(at.block)}`)}</span></button>
      <button type="button" class="btn" data-pg="down" data-k="${k}" ${at.bi === at.nb - 1 ? 'aria-disabled="true"' : ''}>${deskIcon('down', 'sm')}Descendre<span class="sr">${esc(`, ${deskPgBlockName(at.block)}`)}</span></button>
      <button type="button" class="btn danger" data-pg="remove" data-k="${k}">${deskIcon('trash', 'sm')}Retirer l'exercice</button></div>
  </div>`;
}

function deskPgHtml(r) {
  const name = r.name;
  if (pg.id !== r.id || pg.loading) return '<div class="empty" role="status">Chargement du programme…</div>';
  if (pg.kind) return `<div class="empty" role="alert">${esc(deskErrorText(pg.kind))}<br><button type="button" class="btn tint" data-pg="retry">Réessayer</button></div>`;
  const mine = deskSendableProgs(deskDocCache.data);
  if (!pg.draft) {
    return `<div class="empty"><b>${esc(`Aucun programme envoyé à ${name} pour l'instant.`)}</b><br>${mine.length ? 'Crée-lui un programme, ou choisis un des tiens : tu règles ses séances ici avant de l\'envoyer.' : 'Crée-lui un programme : tu ajoutes ses séances et ses exercices ici, puis tu l\'envoies.'}
      <br><button type="button" class="btn tint" data-pg="new">${deskIcon('plus', 'sm')}${esc(`Nouveau programme pour ${name}`)}</button>
      ${mine.length ? '<button type="button" class="btn" data-pg="send-mine">Choisir un de mes programmes</button>' : ''}</div>`;
  }
  const d = pg.draft, s = d.sessions[pg.sel] || d.sessions[0];
  const cur = pg.list.find(p => p.id === pg.progId);
  const rows = view.student?.id === r.id ? view.student.sessions || [] : [];
  const sessTabs = d.sessions.map((x, i) => `<button type="button" role="radio" aria-checked="${i === pg.sel}" class="${i === pg.sel ? 'on' : ''}" data-pg="session" data-v="${i}">${esc(x.label)}</button>`).join('');
  const progSel = pg.list.length + (pg.fresh ? 1 : 0) > 1
    ? deskCkSelectHtml('pg-prog', 'Programme', [...(pg.fresh ? [[pg.progId, `${d.name} (pas encore envoyé)`]] : []), ...pg.list.map(p => [p.id, p.data.name])], pg.progId, 'data-pg-f="prog"') : '';
  const info = pg.fresh ? `« ${d.name} » · pas encore envoyé à ${name}` : `« ${d.name} » · ${deskPgSentText(cur, name)}`;
  const cutTxt = !pg.fresh && cur?.cut ? deskPgCutText(cur.cut) : '';
  const cutNote = cutTxt ? `<p class="gfoot pg-note warn" role="note">${esc(cutTxt)}</p>` : '';
  const note = deskPgReadOnly() ? `<p class="gfoot pg-note">${esc(`Version de ce programme gardée sur ton compte, en lecture seule : le serveur ne rend pas encore la version reçue par ${name} (mise à jour à venir). Les charges prescrites depuis l'iPhone n'y sont pas ; pour modifier ce programme, passe par l'app en attendant.`)}</p>` : '';
  const list = s && s.exercises.length ? `<ul class="group pg-list" aria-label="${esc(`Exercices de la séance ${s.label}`)}">
      <li class="pg-row pg-hdr" aria-hidden="true"><span></span><span>Exercice</span><span>Séries</span><span>Reps</span><span>Charge (kg)</span><span class="pg-rest">Repos</span><span>La dernière fois</span><span></span></li>
      ${s.exercises.map(e => deskPgRowHtml(e, deskPgAt(s, e), rows, name, s.exercises, s)).join('')}</ul>
    <p id="pg-grip-help" class="sr">Glisse la poignée pour changer l'ordre, ou utilise Alt et les flèches haut et bas. Un superset se déplace en entier.</p>`
    : `<div class="empty">Aucun exercice dans cette séance.</div>`;
  const dirty = deskPgDirty();
  // Programme créé ici : séances ajoutées une à une, nom modifiable
  const addSess = pg.blank && d.sessions.length < DESK_PG_SESS_MAX ? `<button type="button" class="btn link" data-pg="add-session">${deskIcon('plus', 'sm')}Séance</button>` : '';
  // Séance vide d'un programme créé ici (ajoutée en trop) : retirée d'un geste, rien n'est perdu
  const rmSess = pg.blank && d.sessions.length > 1 && s && !s.exercises.length ? `<button type="button" class="btn link" data-pg="remove-session">${deskIcon('trash', 'sm')}${esc(`Retirer ${s.label}`)}</button>` : '';
  const progName = pg.blank ? `<div class="fld sm pg-name"><label for="pg-name">Nom du programme</label><input id="pg-name" class="in wide" data-pg-f="name" maxlength="40" autocomplete="off" value="${esc(d.name)}"></div>` : '';
  // Nom de la séance : modifiable même après l'envoi (la clé reste, l'élève garde son historique et reçoit le nouveau nom)
  const sessName = s && !deskPgReadOnly() ? `<div class="fld sm pg-name"><label for="pg-sname">Nom de la séance</label><input id="pg-sname" class="in wide" data-pg-f="sname" maxlength="40" autocomplete="off" value="${esc(s.label)}" placeholder="Ex : Push, Jambes"></div>` : '';
  const nameFld = progName || sessName ? `<div class="pg-names">${progName}${sessName}</div>` : '';
  const order = d.sessions.length > 1 ? `<button type="button" class="btn link" data-pg="order-sessions">${deskIcon('grip', 'sm')}Ordre des séances</button>` : '';
  return `<div class="head pg-head"><div class="seg" role="radiogroup" aria-label="Séance">${sessTabs}</div>${addSess}${rmSess}${order}${progSel}
      <div class="grow sub pg-info">${esc(info)}</div></div>${cutNote}${note}${nameFld}
    ${list}
    <form class="pg-add" data-pg-form="add"><label class="sr" for="pg-add">Ajouter un exercice à ${esc(s?.label || 'la séance')}</label>
      <input id="pg-add" class="in wide" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pg-sugg" aria-describedby="pg-alias" placeholder="Ajouter un exercice" autocomplete="off" maxlength="80" ${s && s.exercises.length >= DESK_PG_EX_MAX ? 'disabled' : ''}>
      <button class="btn link">${deskIcon('plus', 'sm')}Ajouter</button></form>
    <p id="pg-alias" class="gfoot pg-alias" aria-live="polite"></p>
    <ul id="pg-sugg" class="group pg-sugg" role="listbox" aria-label="Exercices de la bibliothèque" hidden></ul>
    <div class="savebar${dirty ? ' stick' : ''}" role="region" aria-label="Envoi du programme">
      <span class="grow muted">${dirty ? `${deskIcon('pen', 'sm')}${esc(pg.fresh ? `Pas encore envoyé à ${name}.` : `Changements pas encore envoyés à ${name}.`)}` : esc(`Charges prescrites par toi ; ${name} les voit dans sa séance avec la fourchette.`)} ${deskDraftStatusHtml('prog')}</span>
      ${dirty && !pg.fresh ? '<button type="button" class="btn" data-pg="reset">Annuler les changements</button>' : ''}
      <button type="button" class="btn" data-pg="send-many" ${pg.busy || pg.via === 'doc' ? 'disabled' : ''}>Envoyer à plusieurs élèves</button>
      <button type="button" class="btn tint" data-pg="send" ${pg.busy ? 'disabled aria-busy="true"' : deskPgReadOnly() ? 'disabled' : ''}>${deskIcon('send', 'sm')}${esc(pg.fresh ? `Envoyer à ${name}` : 'Envoyer la mise à jour')}</button>
    </div>`;
}

// ── Gestes ──────────────────────────────────────────────────

// Champ encore en cours de saisie (au doigt, le champ ne perd le focus qu'après le toucher sur « Envoyer ») : pris
// en compte avant l'envoi, comme si le coach l'avait quitté. Rend false si la saisie a été refusée ou ramenée aux
// règles : l'envoi attend, le coach voit le message sous le champ (999 kg ne part pas en silence avec l'ancienne charge)
function deskPgCommitFocused() {
  // Champ quitté par ce clic même sur « Envoyer » (999 tapé, puis Envoyer) : son message vient d'être posé, l'envoi attend
  if (pg.note && Date.now() - pg.note.at < 1500) { deskPgFlush(); document.getElementById(pg.note.id)?.focus(); return false; }
  const t = document.activeElement, f = t?.dataset?.pgF;
  if (f === 'name' && pg.blank && pg.draft) { pg.draft.name = t.value.trim().slice(0, 40) || pg.draft.name; return true; }
  if (f === 'sname' && pg.draft) { deskPgRenameSession(pg.draft.sessions[pg.sel], t.value); return true; }
  if (!f || f === 'prog' || !t.dataset.k) return true;
  const x = deskPgEx(t.dataset.k);
  if (!x || !deskPgApply(t, x.e, f)) return true;
  deskRender();
  document.getElementById(t.id)?.focus();
  return false;
}
// Programme créé ici : une séance sans exercice n'est pas envoyée (elle arriverait vide chez l'élève)
function deskPgBlankOk() {
  const empty = pg.blank && deskPgEmptySession(pg.draft);
  if (!empty) return true;
  pg.sel = pg.draft.sessions.indexOf(empty); deskRender();
  deskToast(pg.draft.sessions.length > 1 ? `Ajoute au moins un exercice à « ${empty.label} », ou retire-la, avant d'envoyer.` : `Ajoute au moins un exercice à « ${empty.label} » avant d'envoyer.`);
  document.getElementById('pg-add')?.focus();
  return false;
}
async function deskPgSend() {
  const id = pg.id, progId = pg.progId, name = deskChatRow(id)?.name || 'ton élève';
  if (!pg.draft || pg.busy) return;
  if (!deskPgCommitFocused()) return;
  if (!deskPgBlankOk()) return;
  const v = deskPgPayload(pg.draft, progId);
  if (!v.ok) { deskToast(coachErrorText(v.kind)); return; }
  const snap = deskPgSnapshot(pg.draft, progId);
  pg.busy = true; deskRender();
  const r = await deskSendProg(id, progId, v.data);
  pg.busy = false;
  if (!r.ok) { if (r.kind === 'signed_out') return deskEndSession(); deskToast(coachErrorText(r.kind)); deskRender(); return; }
  deskPgSent(id, progId, v.data, snap);
  deskRender();
  deskToast(`Programme envoyé à ${name}`);
  deskRefresh({ force: true });
}
// Envoi réussi : l'éditeur repart de ce qui est parti (snap : l'éditeur au moment de l'envoi ; une frappe pendant
// l'envoi reste un changement à envoyer). Seulement si l'éditeur montre toujours CE programme de CET élève : le coach a
// pu ouvrir un autre élève pendant l'envoi, dont la liste et l'éditeur ne doivent rien recevoir
function deskPgSent(sid, progId, data, snap) {
  if (pg.id !== sid || pg.progId !== progId) return;
  const entry = { id: progId, data, sentAt: Date.now(), seen: false, src: 'sent' };
  pg.list = [entry, ...pg.list.filter(p => p.id !== progId)];
  pg.fresh = false; pg.blank = false;
  pg.saved = snap;
}

// Plusieurs élèves : cases à cocher (l'élève de la fiche coché d'avance), « Tout cocher », limite des 24 h
function deskPickStudents({ title, text, preset }) {
  return new Promise(resolve => {
    const rows = view.dash?.rows || [];
    const on = new Set(preset);
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm choose';
    dlg.setAttribute('aria-labelledby', 'pk-title');
    const paint = () => {
      dlg.querySelector('.ch-list').innerHTML = rows.map((r, i) => `<button type="button" role="checkbox" class="row ch-o" id="pk-${i}" data-v="${esc(r.id)}" aria-checked="${on.has(r.id)}">
        <span class="circ" aria-hidden="true">${deskIcon('check', 'xs')}</span>${deskAvatar(r.name, 'sm-av')}<span class="grow">${esc(r.name)}<span class="t2 blk">${esc(r.phase?.text || '')}</span></span></button>`).join('');
      const go = dlg.querySelector('[data-cf="yes"]');
      go.disabled = !on.size;
      go.textContent = on.size ? `Envoyer à ${plural(on.size, 'élève', 'élèves')}` : 'Envoyer';
      dlg.querySelector('[data-cf="all"]').textContent = rows.every(r => on.has(r.id)) ? 'Tout décocher' : 'Tout cocher';
      frTypoNode(dlg);
    };
    dlg.innerHTML = `<h2 id="pk-title" class="dlg-t">${esc(title)}</h2><p class="dlg-p">${esc(text)}</p>
      <div class="group ch-list" role="group" aria-labelledby="pk-title"></div>
      <div class="dlg-f"><button type="button" class="btn link" data-cf="all">Tout cocher</button><span class="grow"></span><button type="button" class="btn" data-cf="no">Annuler</button><button type="button" class="btn tint" data-cf="yes">Envoyer</button></div>`;
    document.body.appendChild(dlg);
    paint();
    let answer = null;
    dlg.addEventListener('click', e => {
      const o = e.target.closest('.ch-o');
      if (o) { const v = o.dataset.v; if (on.has(v)) on.delete(v); else on.add(v); const idx = o.id; paint(); dlg.querySelector(`#${idx}`)?.focus(); return; }
      const b = e.target.closest('[data-cf]');
      if (!b) return;
      if (b.dataset.cf === 'all') { const all = rows.every(r => on.has(r.id)); rows.forEach(r => (all ? on.delete(r.id) : on.add(r.id))); paint(); return; }
      answer = b.dataset.cf === 'yes' ? [...on] : null;
      dlg.close();
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    dlg.showModal();
    dlg.querySelector('.ch-o')?.focus();
  });
}

async function deskPgSendMany() {
  const id = pg.id, progId = pg.progId;
  if (!pg.draft || pg.busy) return;
  if (!deskPgCommitFocused()) return;
  if (!deskPgBlankOk()) return;
  const v = deskPgPayload(pg.draft, progId);
  if (!v.ok) { deskToast(coachErrorText(v.kind)); return; }
  const snap = deskPgSnapshot(pg.draft, progId), draft = JSON.parse(JSON.stringify(pg.draft)), srcName = deskChatRow(id)?.name || '';
  const ids = await deskPickStudents({ title: `Envoyer « ${pg.draft.name} »`,
    text: 'Les élèves cochés reçoivent ces séances. Chacun garde les charges que tu lui as prescrites (rien pour un exercice qu\'il n\'avait pas).', preset: [id] });
  if (!ids?.length) return;
  const limit = coachSendLimit(view.dash?.rows.length || 0);
  if (ids.length > limit) { deskToast(`La limite est de ${limit} envois sur 24 heures (30, plus 2 par élève) : décoche ${plural(ids.length - limit, 'élève', 'élèves')}.`); return; }
  pg.busy = true; deskRender();
  const sentName = new Map();   // nom reçu par chaque élève (le toast ne relit pas pg.draft, qui a pu changer)
  const res = await coachSendQueue(ids, async uid => {
    if (uid === id) { sentName.set(uid, v.data.name); return deskSendProg(uid, progId, v.data); }
    // Ses charges : lues de ce qu'il a reçu ; lecture impossible → rien ne part pour lui (jamais ses charges effacées)
    const theirs = await deskLoadSentProgs(uid);
    if (!theirs.ok) return theirs;
    const t = theirs.data.programmes.find(p => p.id === progId)?.data || null;
    // Nom du programme : le pseudo de l'élève de la fiche (« Programme de hugo ») devient celui de l'élève qui le reçoit
    const o = deskPgPayload(deskPgForOther(draft, t, { from: srcName, to: deskChatRow(uid)?.name || '' }), progId);
    if (!o.ok) return o;
    sentName.set(uid, o.data.name);
    return deskSendProg(uid, progId, o.data);
  });
  pg.busy = false;
  if (res.sent.includes(id)) deskPgSent(id, progId, v.data, snap);
  deskRender();
  const nameOf = u => deskChatRow(u)?.name || 'élève';
  if (!res.failed.length && !res.left) deskToast(deskPgSentToast(res.sent.map(u => sentName.get(u))));
  else {
    const why = res.rate ? coachErrorText('send_rate') : coachErrorText(res.failed[0]?.kind);
    await deskConfirm({ title: res.sent.length ? `Envoyé à ${res.sent.length} sur ${ids.length}` : 'Rien n\'a été envoyé',
      text: `${why} Pas reçu : ${[...res.failed.map(f => f.uid), ...ids.filter(u => !res.sent.includes(u) && !res.failed.some(f => f.uid === u))].map(nameOf).join(', ')}.`, ok: 'OK', cancel: false });
  }
  deskRefresh({ force: true });
}

// Onglet Programme de la fiche ouvert et chargé (depuis un autre onglet : il s'ouvre d'abord)
async function deskPgReady(id) {
  if (deskRoute().tab !== 'programme' || deskRoute().id !== id) { location.hash = `#/eleve/${encodeURIComponent(id)}/programme`; await deskPgOpen(id); }
  if (pg.loading) await new Promise(res => { const t = setInterval(() => { if (!pg.loading) { clearInterval(t); res(); } }, 50); });
}
// « + Nouveau programme pour <élève> » : programme vide dans l'éditeur, séance A prête à recevoir ses exercices
async function deskPgNew(id) {
  if (deskPgDirty() && pg.id === id && !(await deskPgLeaveOk({ replace: true }))) return;
  await deskPgReady(id);
  const b = deskPgBlank(deskChatRow(id)?.name);
  deskPgUse({ id: b.id, data: b.data }, { fresh: true, blank: true });
  deskRender();
  deskAnnounce(`« ${b.data.name} » créé, pas encore envoyé : ajoute ses exercices`);
  document.getElementById('pg-add')?.focus();
}
// « Envoyer un programme » (en-tête de la fiche) : un nouveau pour l'élève, ou un de mes programmes, mis dans l'éditeur
// avant l'envoi
async function deskPgPickMine(id) {
  if (deskPgDirty() && pg.id === id && !(await deskPgLeaveOk({ replace: true }))) return;
  const doc = await deskDoc();
  const mine = deskSendableProgs(doc.data), who = deskChatRow(id)?.name || 'ton élève';
  if (!mine.length) { deskPgNew(id); return; }
  const NEW = '+new';   // jamais un identifiant de programme (COACH_PROG_ID_RE)
  const choice = await deskChoose({ title: 'Envoyer un programme', text: `Un nouveau programme pour ${who}, ou un des tiens : tu règles ses séances, puis tu l'envoies.`,
    options: [[NEW, `Nouveau programme pour ${who}`, 'Vide : tu ajoutes ses séances et ses exercices'], ...mine.map(p => [p.id, p.name, plural(p.sessions, 'séance', 'séances')])], ok: 'Ouvrir dans l\'éditeur' });
  if (!choice) return;
  if (choice === NEW) { deskPgNew(id); return; }
  await deskPgReady(id);
  const sent = pg.list.find(p => p.id === choice);
  if (sent) deskPgUse(sent);
  else deskPgUse(mine.find(p => p.id === choice), { fresh: true });
  deskRender();
  document.querySelector('[data-pg="session"]')?.focus();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-pg]');
  if (!el) return;
  const a = el.dataset.pg, route = deskRoute();
  if (a === 'send-mine') { if (route.name === 'student') deskPgPickMine(route.id); return; }
  if (a === 'new') { if (route.name === 'student') deskPgNew(route.id); return; }
  if (route.tab !== 'programme' || el.getAttribute('aria-disabled') === 'true') return;
  const x = el.dataset.k ? deskPgEx(el.dataset.k) : null;
  const say = t => deskAnnounce(t);
  if (a === 'retry') { deskPgOpen(route.id, { force: true }); return; }
  if (a === 'add-session' && pg.blank) {
    const s = deskPgAddSession(pg.draft);
    if (!s) return;
    pg.sel = pg.draft.sessions.length - 1; pg.open = null; deskRender();
    say(`${s.label} ajoutée : ajoute ses exercices`); document.getElementById('pg-add')?.focus(); return;
  }
  if (a === 'remove-session' && pg.blank) {
    const s = deskPgRemoveEmptySession(pg.draft, pg.sel);
    if (!s) return;
    pg.sel = Math.max(0, pg.sel - 1); pg.open = null;
    history.replaceState(null, '', `#/eleve/${encodeURIComponent(route.id)}/programme/${encodeURIComponent(pg.draft.sessions[pg.sel].key)}`);
    deskRender(); say(`${s.label} retirée`); document.querySelector(`[data-pg="session"][data-v="${pg.sel}"]`)?.focus(); return;
  }
  if (a === 'session') { pg.sel = Number(el.dataset.v) || 0; pg.open = null; history.replaceState(null, '', `#/eleve/${encodeURIComponent(route.id)}/programme/${encodeURIComponent(pg.draft.sessions[pg.sel].key)}`); deskRender(); document.querySelector(`[data-pg="session"][data-v="${pg.sel}"]`)?.focus(); return; }
  if (a === 'open' && x) { pg.open = pg.open === x.e._k ? null : x.e._k; deskRender(); document.getElementById(`pg-open-${x.e._k}`)?.focus(); return; }
  if ((a === 'reps-mode' || a === 'load-mode' || a === 'where' || a === 'role') && x) {
    deskPgPatch(x.e, { 'reps-mode': 'repsMode', 'load-mode': 'loadMode', where: 'where', role: 'role' }[a], el.dataset.v);
    deskRender(); document.querySelector(`[data-pg="${a}"][data-k="${x.e._k}"][data-v="${el.dataset.v}"]`)?.focus(); return;
  }
  if (a === 'set-n' && x) {
    const tc = deskPgTech(x.e);
    deskPgPatch(x.e, 'where', deskPgToggleSet(tc.where, Number(el.dataset.v), x.e.sets));
    say(intensText(x.e)); deskRender(); document.querySelector(`[data-pg="set-n"][data-k="${x.e._k}"][data-v="${el.dataset.v}"]`)?.focus(); return;
  }
  if ((a === 'up' || a === 'down') && x) {
    deskPgStep(x, a === 'up' ? -1 : 1, () => document.querySelector(`[data-pg="${a}"][data-k="${x.e._k}"]:not([aria-disabled="true"])`) || document.querySelector(`[data-pg="${a === 'up' ? 'down' : 'up'}"][data-k="${x.e._k}"]`));
    return;
  }
  // Poignée touchée ou cliquée sans glisser : Monter et Descendre, dans les réglages de l'exercice (comme la poignée de l'app)
  if (a === 'grip' && x) {
    pg.open = x.e._k; deskRender();
    (document.querySelector(`[data-pg="up"][data-k="${x.e._k}"]:not([aria-disabled="true"])`) || document.querySelector(`[data-pg="down"][data-k="${x.e._k}"]`))?.focus();
    return;
  }
  if (a === 'link' && x) {
    const next = x.s.exercises[x.s.exercises.indexOf(x.e) + 1], res = deskPgToggleLink(x.s, x.e._k);
    if (!res) return;
    const from = el.id;
    deskRender(); (document.getElementById(from) || document.getElementById(`pg-ssb-${x.e._k}`) || document.getElementById(`pg-open-${x.e._k}`))?.focus();
    const b = deskPgBlockOf(x.s, x.e._k);
    say(res === 'join' ? `${deskPgBlockName(b.blocks[b.bi])} : enchaînés, sans repos entre eux` : `${x.e.name} et ${next.name} ne sont plus enchaînés`);
    return;
  }
  if (a === 'order-sessions') { deskPgOrderSessions(); return; }
  if (a === 'remove' && x) {
    if (!(await deskConfirm({ title: `Retirer ${x.e.name} ?`, text: `Il partira de la séance « ${x.s.label} » au prochain envoi.`, ok: 'Retirer', danger: true }))) return;
    x.s.exercises = x.s.exercises.filter(y => y !== x.e); pg.open = null; say(`${x.e.name} retiré`); deskRender(); document.getElementById('pg-add')?.focus(); return;
  }
  if (a === 'use-next' && x) {
    // Charge proposée d'après la dernière fois : la lourde passe à cette charge, les allégées suivent du même écart
    if (deskPgApplyNext(x.e, Number(el.dataset.v))) say(`${x.e.name} : ${fmtNum(Number(el.dataset.v), 2)} kg prescrits, à envoyer à ton élève.`);
    deskRender(); (document.querySelector(`[data-pg="use-next"][data-k="${x.e._k}"]`) || document.getElementById(`pg-ld0-${x.e._k}`) || document.getElementById(`pg-ld-${x.e._k}`))?.focus(); return;
  }
  if (a === 'reset') { const cur = pg.list.find(p => p.id === pg.progId); if (cur) deskPgUse(cur); deskRender(); say('Changements annulés'); return; }
  if (a === 'send') deskPgSend();
  if (a === 'send-many') deskPgSendMany();
});
document.addEventListener('change', e => {
  const t = e.target, f = t.dataset?.pgF;
  if (!f || deskRoute().tab !== 'programme') return;
  if (f === 'name') {
    if (pg.blank && pg.draft) pg.draft.name = t.value.trim().slice(0, 40) || pg.draft.name;
    deskPgRenderSafe();
    return;
  }
  if (f === 'sname') {
    if (pg.draft) deskPgRenameSession(pg.draft.sessions[pg.sel], t.value);
    deskPgRenderSafe();
    return;
  }
  if (f === 'prog') {
    const p = pg.list.find(x => x.id === t.value);
    (async () => { if (!p || (deskPgDirty() && !(await deskPgLeaveOk({ replace: true })))) { deskRender(); return; } deskPgUse(p); deskRender(); document.getElementById('pg-prog')?.focus(); })();
    return;
  }
  const x = deskPgEx(t.dataset.k);
  if (!x) return;
  deskPgApply(t, x.e, f);
  deskPgRenderSafe();
});
// Un champ quitté par un clic ou un toucher (taper une charge puis toucher « Envoyer ») : le rendu attend la fin du clic,
// sinon le bouton serait remplacé entre l'appui et le clic, et le clic perdu. Au doigt, le navigateur envoie mousedown
// (qui fait quitter le champ) puis click APRÈS pointerup : on attend donc le click (600 ms au plus).
let deskPgPtrAt = 0, deskPgLater = 0;
function deskPgFlush() { clearTimeout(deskPgLater); deskPgLater = 0; deskRender(); }
function deskPgRenderSafe() {
  if (Date.now() - deskPgPtrAt > 1000) { deskRender(); return; }
  clearTimeout(deskPgLater);
  deskPgLater = setTimeout(deskPgFlush, 600);
}
document.addEventListener('pointerdown', () => { deskPgPtrAt = Date.now(); }, true);
document.addEventListener('mousedown', () => { deskPgPtrAt = Date.now(); }, true);
document.addEventListener('click', () => { if (deskPgLater) setTimeout(deskPgFlush, 0); }, true);
// ── « Ajouter un exercice » : suggestions de la bibliothèque sous le champ (deskPgSuggest, prog-model.js) ──
// Liste de choix ARIA (combobox) : flèches pour parcourir, Entrée pour prendre la ligne choisie (sinon le texte tapé),
// Échap pour fermer ; un clic ajoute la ligne. Seules la liste et la mention « = Pec deck » sont redessinées : le
// champ garde le focus et la frappe.
const pgSugg = { names: [], active: -1 };
function deskPgSuggPaint() {
  const input = document.getElementById('pg-add'), list = document.getElementById('pg-sugg'), alias = document.getElementById('pg-alias');
  if (!input || !list) return;
  const own = deskPgAliasOf(input.value);
  if (alias) alias.innerHTML = own ? `<span class="sr">Même exercice que </span><span aria-hidden="true">= </span>${esc(own)}` : '';
  list.innerHTML = pgSugg.names.map((n, i) => {
    const muscles = (catalogueEntry(n)?.primary || []).slice(0, 3).map(muscleLabel).filter(Boolean).join(', ');
    return `<li role="option" id="pg-sugg-${i}" class="row pg-sugg__o${i === pgSugg.active ? ' on' : ''}" data-pg="sugg" data-v="${esc(n)}" aria-selected="${i === pgSugg.active}">
      <span class="grow"><b>${esc(n)}</b>${muscles ? `<span class="t2 blk">${esc(muscles)}</span>` : ''}</span></li>`;
  }).join('');
  list.hidden = !pgSugg.names.length;
  input.setAttribute('aria-expanded', String(!!pgSugg.names.length));
  if (pgSugg.active >= 0) { input.setAttribute('aria-activedescendant', `pg-sugg-${pgSugg.active}`); document.getElementById(`pg-sugg-${pgSugg.active}`)?.scrollIntoView({ block: 'nearest' }); }
  else input.removeAttribute('aria-activedescendant');
}
function deskPgSuggClose() { pgSugg.names = []; pgSugg.active = -1; deskPgSuggPaint(); }
document.addEventListener('input', e => {
  if (e.target.id !== 'pg-add') return;
  pgSugg.names = deskPgSuggest(e.target.value); pgSugg.active = -1;
  deskPgSuggPaint();
});
document.addEventListener('keydown', e => {
  if (e.target.id !== 'pg-add') return;
  const n = pgSugg.names.length;
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
    e.preventDefault();
    pgSugg.active = e.key === 'ArrowDown' ? (pgSugg.active + 1) % n : (pgSugg.active <= 0 ? n - 1 : pgSugg.active - 1);
    deskPgSuggPaint();
  } else if (e.key === 'Enter' && pgSugg.active >= 0 && n) {
    e.target.value = pgSugg.names[pgSugg.active];
  } else if (e.key === 'Escape' && n) { e.preventDefault(); deskPgSuggClose(); }
});
// Un appui sur une ligne ne fait pas quitter le champ (la liste resterait sinon ouverte sans focus)
document.addEventListener('mousedown', e => { if (e.target.closest('#pg-sugg')) e.preventDefault(); });
document.addEventListener('focusout', e => { if (e.target.id === 'pg-add' && pgSugg.names.length) deskPgSuggClose(); });
document.addEventListener('click', e => {
  const o = e.target.closest('[data-pg="sugg"]'), input = document.getElementById('pg-add');
  if (!o || !input) return;
  input.value = o.dataset.v;
  input.form?.requestSubmit();
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-pg-form="add"]');
  if (!f) return;
  e.preventDefault();
  const input = document.getElementById('pg-add'), s = pg.draft?.sessions[pg.sel];
  const ex = deskPgNewExercise(input?.value);
  pgSugg.names = []; pgSugg.active = -1;
  if (!s || !ex) { input?.focus(); return; }
  if (s.exercises.length >= DESK_PG_EX_MAX) { deskToast(`${DESK_PG_EX_MAX} exercices au plus par séance.`); return; }
  s.exercises.push(ex);
  pg.open = ex._k;
  deskRender();
  deskAnnounce(`${ex.name} ajouté à ${s.label} : 3 séries de 8 à 12 reps`);
  document.getElementById(`pg-sets-${ex._k}`)?.focus();
});

// ── Brouillon automatique (js/desk/drafts.js) : un par élève ──
// Capture : le programme de l'éditeur, champ en cours de saisie compris (pas encore quitté), sans les clés d'écran
deskDraftRegister('prog', {
  capture() {
    if (!pg.id || !pg.draft || pg.loading) return null;
    const d = JSON.parse(JSON.stringify(pg.draft)), t = document.activeElement, f = t?.dataset?.pgF;
    if (f === 'name' && pg.blank) d.name = t.value.trim().slice(0, 40) || d.name;
    else if (f && f !== 'prog' && t.dataset.k) { for (const s of d.sessions) { const e = s.exercises.find(x => x._k === t.dataset.k); if (e) deskPgPatch(e, f, t.value); } }
    // Programme créé ici : brouillon dès le premier exercice (un programme vide ouvert puis quitté ne laisse pas de bandeau)
    const dirty = pg.blank ? d.sessions.some(s => s.exercises.length) : pg.fresh || deskPgSnapshot(d, pg.progId) !== pg.saved;
    for (const s of d.sessions) for (const e of s.exercises) delete e._k;
    return { scope: pg.id, sid: pg.id, dirty, name: d.name, what: plural(d.sessions.length, 'séance', 'séances'), word: 'envoyé',
      data: { progId: pg.progId, fresh: pg.fresh, blank: pg.blank, sel: pg.sel, draft: d } };
  },
  // Reprise : onglet Programme de l'élève ouvert, puis le brouillon dans l'éditeur, face au programme envoyé du même
  // identifiant (« Changements pas encore envoyés ») ou comme un programme pas encore envoyé
  async resume(e) {
    const x = e.data, sid = e.sid;
    if (!sid || !deskDraftProgOk(x?.draft) || typeof x.progId !== 'string' || !COACH_PROG_ID_RE.test(x.progId)) return false;
    await deskPgReady(sid);
    if (pg.id !== sid || pg.kind) return false;
    const base = x.fresh ? null : pg.list.find(p => p.id === x.progId);
    if (base) { deskPgUse(base); pg.draft = deskPgDraft(x.draft); }
    else deskPgUse({ id: x.progId, data: x.draft }, { fresh: true, blank: !!x.blank });
    pg.sel = Math.min(Math.max(0, Number(x.sel) || 0), pg.draft.sessions.length - 1);
    return true;
  },
});
window.addEventListener('beforeunload', e => { if (deskDraftUnsafe('prog')) { e.preventDefault(); e.returnValue = ''; } });
