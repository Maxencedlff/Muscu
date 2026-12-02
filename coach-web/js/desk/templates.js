// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : écran « Mes bilans » (#/bilans ; docs/COACH_WEB.md, vague 2 ; maquette 7-mes-bilans)
//
//  Liste des modèles, éditeur (suivis cochés par rubrique, ordre, type, échelle, intitulés, mensurations, poses,
//  questions perso), envoi (fréquence, jour et heure, rappel, date limite), destinataires (élèves, groupes, fréquence
//  propre d'un élève), « Envoyer maintenant », « Aperçu élève ».
//  - Enregistrement explicite (« Enregistrer ») : rien ne part au serveur tant que le coach n'a pas validé ; quitter
//    l'écran ou changer de modèle avec des changements demande confirmation (rien n'est perdu sans prévenir).
//    Exception voulue : un groupe s'enregistre seul (« Enregistrer le groupe ») car il sert à plusieurs bilans.
//  - Ordre : glisser la poignée (Pointer Events : souris, doigt, stylet ; touch-action: none sur la poignée), flèches
//    haut et bas sur la poignée, boutons Monter et Descendre dans les réglages du suivi ; chaque déplacement est
//    annoncé (« Sommeil déplacé en position 3 »). Rien ne dépend du survol.
//  - Tout texte reçu (noms des modèles, des groupes, des élèves, questions) passe par esc().
//  Logique pure : js/desk/checkins-model.js.
// ═══════════════════════════════════════════════════════════
'use strict';

const bl = { setup: null, kind: null, loading: false, at: 0, sel: null, mode: 'edit', draft: null, saved: '', open: null,
  recip: false, group: null, own: null, list: false, busy: false, tried: false, addQ: false, focus: null };

const DESK_CK_GROUP_LABEL = Object.fromEntries(CHECKIN_GROUPS);
const DESK_CK_ERRORS = {
  get invalid_template() { return t('sited.ckErrInvalid'); },
  get too_many() { return t('sited.ckErrTooMany'); },
  get rate_limited() { return t('sited.ckErrRate'); },
  get not_found() { return t('sited.ckErrNotFound'); },
  get missing() { return t('sited.ckErrMissing'); },
};
const deskCkErrText = kind => DESK_CK_ERRORS[kind] || deskErrorText(kind);

// ── Données ─────────────────────────────────────────────────

const deskCkDirty = () => !!bl.draft && deskCkSnapshot(bl.draft) !== bl.saved;
const deskCkLinked = () => (view.dash?.rows || []).map(r => r.id);
const deskCkName = id => view.dash?.rows.find(r => r.id === id)?.name || t('sited.clientCap');

function deskCkSelect(id) {
  const t = bl.setup?.templates.find(x => x.id === id) || bl.setup?.templates[0] || null;
  bl.sel = t ? t.id : null;
  bl.mode = t ? 'edit' : 'new';
  bl.draft = t ? deskCkDraft(t, bl.setup) : null;
  bl.saved = bl.draft ? deskCkSnapshot(bl.draft) : '';
  Object.assign(bl, { open: null, recip: false, group: null, own: null, tried: false, addQ: false, list: false });
}
async function deskOpenBilans({ force = false, keep = false, quiet = false } = {}) {
  if (!desk.user) return;
  if (!force && bl.setup && Date.now() - bl.at < DESK_REFRESH_MS) return;
  bl.loading = !bl.setup;
  if (bl.loading) deskRender();
  const r = await deskLoadSetup();
  bl.loading = false;
  bl.at = Date.now();
  if (!r.ok) {
    if (r.kind === 'signed_out') return deskEndSession();
    bl.kind = r.kind;
    if (deskRoute().name === 'bilans') deskRender();
    return;
  }
  bl.kind = null;
  bl.setup = r.data;
  if (!keep || !bl.draft) deskCkSelect(bl.sel);
  deskRender({ quiet });   // aussi ailleurs : compteur « Mes bilans » de la barre latérale
}

// ── Rendu ───────────────────────────────────────────────────

const deskCkSwitch = (id, on, label, action, extra = '') => `<button type="button" class="switch" role="switch" id="${id}" aria-checked="${on}" aria-label="${esc(label)}" data-ck="${action}"${extra}><span></span></button>`;
const deskCkRadio = (action, value, on, label, extra = '') => `<button type="button" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}" data-ck="${action}" data-v="${esc(value)}"${extra}>${esc(label)}</button>`;

// Intitulé d'une ligne : « question perso » entre guillemets, le suivi sous son intitulé
const deskCkLineLabel = it => (it.kind === 'custom' ? (it.label ? t('sited.quoted', { text: checkinLabelShown(it) }) : t('sited.newQuestion')) : checkinLabelShown(it));
function deskCkRowHtml(r, pos, count) {
  const it = r.item, open = bl.open === r.key;
  const def = checkinKind(it.kind);
  const label = deskCkLineLabel(it);
  const sub = deskCkItemSub(it);
  const err = bl.tried && deskCkErrors(bl.draft).find(e => e.key === r.key);
  const types = def ? def.types : CHECKIN_CUSTOM_TYPES;
  return `<li class="ck-row${r.on ? '' : ' off'}${open ? ' open' : ''}" data-key="${esc(r.key)}">
    <div class="ck-line">
      <button type="button" class="ck-box" role="checkbox" id="box-${esc(r.key)}" aria-checked="${r.on}" data-ck="toggle" data-key="${esc(r.key)}" aria-label="${esc(t('sited.include', { name: checkinLabelShown(it) || t('sited.thisQuestion') }))}"><span class="circ">${deskIcon('check', 'xs')}</span></button>
      <button type="button" class="ck-grip" id="grip-${esc(r.key)}" data-ck-grip="${esc(r.key)}" aria-label="${esc(t('sited.dragPos', { name: checkinLabelShown(it) || t('sited.thisQuestion'), pos, n: count }))}" aria-describedby="grip-help">${deskIcon('grip', 'sm')}</button>
      <button type="button" class="ck-main" id="main-${esc(r.key)}" data-ck="open" data-key="${esc(r.key)}" aria-expanded="${open}">
        <span class="ck-ic">${deskIcon(def?.icon || 'pen', 'sm')}</span><span class="grow"><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>
      <button type="button" class="pill" id="pill-${esc(r.key)}" data-ck="open" data-key="${esc(r.key)}" data-focus="type" aria-label="${esc(`${t('sited.typeAria', { type: checkinTypeText(it) })}${types.length > 1 ? t('sited.typeChange') : ''}`)}"><span>${esc(checkinTypeText(it))}</span></button>
    </div>
    ${err ? `<p class="ck-err" role="alert">${esc(err.text)}</p>` : ''}
    ${open ? deskCkSettingsHtml(r, types, pos, count) : ''}
  </li>`;
}

function deskCkSettingsHtml(r, types, pos, count) {
  const it = r.item, def = checkinKind(it.kind), k = esc(r.key);
  const parts = [];
  parts.push(`<label class="fld sm"><span>${t(it.kind === 'custom' ? 'sited.yourQuestion' : 'sited.labelSeen')}</span><input id="lbl-${k}" data-ck-field="label" data-key="${k}" maxlength="${CHECKIN_LABEL_MAX}" value="${esc(it.label)}" placeholder="${esc(it.kind === 'custom' ? t('sited.questionPh') : def?.label || '')}"></label>`);
  if (types.length > 1) parts.push(`<div class="fld sm"><span id="tl-${k}">${esc(t('sited.type'))}</span><div class="seg" role="radiogroup" aria-labelledby="tl-${k}">${types.map(ty => deskCkRadio('type', ty, it.type === ty, CHECKIN_TYPE_LABELS[ty], ` data-key="${k}" id="type-${k}-${ty}"`)).join('')}</div></div>`);
  if (it.type === 'scale') {
    parts.push(`<div class="fld sm"><span id="sl-${k}">${esc(t('sited.scale'))}</span><div class="seg" role="radiogroup" aria-labelledby="sl-${k}">${[5, 10].map(n => deskCkRadio('scale', n, it.scale === n, t('sited.scaleRange', { n }), ` data-key="${k}" id="scale-${k}-${n}"`)).join('')}</div></div>`);
    parts.push(`<div class="two"><label class="fld sm"><span>${esc(t('sited.boundLabel', { n: 1 }))}</span><input id="lo-${k}" data-ck-field="lo" data-key="${k}" maxlength="${CHECKIN_BOUND_MAX}" value="${esc(it.lo || '')}" placeholder="${esc(t('sited.boundLoPh'))}"></label>
      <label class="fld sm"><span>${esc(t('sited.boundLabel', { n: it.scale }))}</span><input id="hi-${k}" data-ck-field="hi" data-key="${k}" maxlength="${CHECKIN_BOUND_MAX}" value="${esc(it.hi || '')}" placeholder="${esc(t('sited.boundHiPh'))}"></label></div>`);
  }
  if (it.kind === 'custom' && it.type === 'number') parts.push(`<label class="fld sm"><span>${esc(t('sited.unitOpt'))}</span><input id="unit-${k}" data-ck-field="unit" data-key="${k}" maxlength="${CHECKIN_UNIT_MAX}" value="${esc(it.unit || '')}" placeholder="${esc(t('sited.unitPh'))}"></label>`);
  if (it.kind === 'measures') parts.push(`<div class="fld sm"><span id="ml-${k}">${esc(t('sited.measuresAsked'))}</span><div class="chips" role="group" aria-labelledby="ml-${k}">${CHECKIN_MEASURE_KEYS.map(m => `<button type="button" class="chip" role="checkbox" id="m-${m}" aria-checked="${it.options.keys.includes(m)}" data-ck="mkey" data-key="${k}" data-v="${m}">${esc(CHECKIN_MEASURE_LABELS[m])}</button>`).join('')}</div></div>`);
  if (it.kind === 'photos') parts.push(`<div class="fld sm"><span id="pl-${k}">${esc(t('sited.posesAsked'))}</span><div class="chips" role="group" aria-labelledby="pl-${k}">${CHECKIN_POSES.map(p => `<button type="button" class="chip" role="checkbox" id="p-${p}" aria-checked="${it.options.poses.includes(p)}" data-ck="pose" data-key="${k}" data-v="${p}">${esc(CHECKIN_POSE_LABELS[p])}</button>`).join('')}</div></div>`);
  if (def?.sensitive) parts.push(`<p class="gfoot flat">${t('sited.sensitiveFoot')}</p>`);
  else parts.push(`<div class="row flat"><span class="grow" id="rq-${k}">${esc(t('sited.required'))}</span>${deskCkSwitch(`req-${k}`, it.required, t('sited.required'), 'required', ` data-key="${k}"`)}</div>`);
  parts.push(`<div class="ck-acts">
    <button type="button" class="btn" id="up-${k}" data-ck="up" data-key="${k}" ${pos <= 1 ? 'aria-disabled="true"' : ''}>${deskIcon('up', 'sm')}${esc(t('sited.moveUp'))}</button>
    <button type="button" class="btn" id="down-${k}" data-ck="down" data-key="${k}" ${pos >= count ? 'aria-disabled="true"' : ''}>${deskIcon('down', 'sm')}${esc(t('sited.moveDown'))}</button>
    ${it.kind === 'custom' ? `<button type="button" class="btn danger-t" id="delq-${k}" data-ck="del-q" data-key="${k}">${deskIcon('trash', 'sm')}${esc(t('sited.delete'))}</button>` : ''}
    <button type="button" class="btn link" data-ck="open" data-key="${k}">${esc(t('common.close'))}</button></div>`);
  return `<div class="ck-set">${parts.join('')}</div>`;
}

function deskCkGroupHtml(g) {
  const rows = deskCkGroupRows(bl.draft.rows, g);
  const lbl = DESK_CK_GROUP_LABEL[g];
  const add = g === 'custom' ? `<div class="addq">${bl.addQ
    ? `<div class="fld sm"><span id="aq-l">${esc(t('sited.questionType'))}</span><div class="seg" role="group" aria-labelledby="aq-l">${CHECKIN_CUSTOM_TYPES.map(ty => `<button type="button" data-ck="add-q" data-v="${ty}" id="addq-${ty}">${esc(ty === 'number' ? t('sited.numberWithUnit') : CHECKIN_TYPE_LABELS[ty])}</button>`).join('')}</div></div>`
    : `<button type="button" class="btn link" id="addq" data-ck="add-q-open">${deskIcon('plus', 'sm')}${esc(t('sited.addQuestion'))}</button>`}</div>` : '';
  if (!rows.length && g === 'custom') return `<section class="ck-g" aria-labelledby="h-g-${g}"><h2 class="gh" id="h-g-${g}">${esc(lbl)}</h2>${add}</section>`;
  return `<section class="ck-g" aria-labelledby="h-g-${g}"><h2 class="gh" id="h-g-${g}">${esc(lbl)}</h2>
    <ul class="group ck-list" aria-label="${esc(t('sited.itemsAria', { name: lbl }))}" data-group="${g}">${rows.map((r, i) => deskCkRowHtml(r, i + 1, rows.length)).join('')}</ul>${add}</section>`;
}

function deskCkSaveBarHtml() {
  const dirty = deskCkDirty(), isNew = !bl.draft?.id;
  return `<div class="savebar${dirty || isNew ? ' stick' : ''}" id="savebar">${dirty || isNew
    ? `<span class="grow warn">${esc(t(isNew ? 'sited.notSavedYet' : 'sited.changesNotSaved'))}</span>
      ${isNew ? '' : `<button type="button" class="btn" data-ck="revert">${esc(t('sited.discardChanges'))}</button>`}
      <button type="button" class="btn tint" id="ck-save" data-ck="save" ${bl.busy ? 'disabled aria-busy="true"' : ''}>${esc(t('common.save'))}</button>`
    : `<span class="grow muted">${deskIcon('check', 'sm')} ${esc(t('sited.allSaved'))}</span>`}</div>`;
}

function deskCkEditorHtml() {
  const d = bl.draft, items = deskCkItems(d.rows);
  const errs = bl.tried ? deskCkErrors(d).filter(e => !e.key) : [];
  return `<label class="ed-name"><span class="sr">${esc(t('sited.ckName'))}</span><input id="ck-name" maxlength="${CHECKIN_NAME_MAX}" value="${esc(d.name)}" placeholder="${esc(t('sited.ckName'))}" autocomplete="off"></label>
    <p class="sub">${esc(t('sited.itemsOf', { n: items.length, total: d.rows.length }))} · ${esc(t('sited.aboutMinFill', { n: checkinMinutes(items) }))}</p>
    <p class="ed-help">${t('sited.edHelp')}</p>
    <p id="grip-help" class="sr">${t('sited.gripHelp')}</p>
    ${errs.length ? `<div class="ck-errs" role="alert">${errs.map(e => `<p>${esc(e.text)}</p>`).join('')}</div>` : ''}
    <div class="ed-cols"><div class="ed-col">${deskCkGroupHtml('body')}${deskCkGroupHtml('activity')}</div><div class="ed-col">${deskCkGroupHtml('feel')}${deskCkGroupHtml('custom')}</div></div>
    ${deskCkSaveBarHtml()}
    ${d.id ? `<div class="group gap-t"><button type="button" class="row act danger-t" id="ck-delete" data-ck="delete">${deskIcon('trash', 'sm')}<span class="grow">${esc(t('sited.deleteCk'))}</span></button></div>` : ''}`;
}

function deskCkNewHtml() {
  return `<h2 class="ed-t">${esc(t('sited.newCk'))}</h2><p class="sub">${t('sited.newCkSub')}</p>
    <ul class="group gap-t" aria-label="${esc(t('sited.startAria'))}">
      <li><button type="button" class="row" data-ck="start" data-i="-1"><span class="grow"><b>${esc(t('sited.fromScratch'))}</b><div class="t2">${esc(t('sited.fromScratchSub'))}</div></span>${deskIcon('chevron', 'sm')}</button></li>
      ${CHECKIN_STARTERS.map((s, i) => { const n = s.kinds.length + s.questions.length; return `<li><button type="button" class="row" data-ck="start" data-i="${i}"><span class="grow"><b>${esc(checkinNameShown(s.name))}</b><div class="t2">${esc(`${t('sited.nItems', { n })} · ${DESK_CK_FREQ_SHORT[s.freq]} · ${t('sited.aboutMin', { n: checkinMinutes(checkinStarterItems(s, () => 0)) })}`)}</div></span>${deskIcon('chevron', 'sm')}</button></li>`; }).join('')}
    </ul>${bl.setup.templates.length ? `<button type="button" class="btn link" data-ck="cancel-new">${esc(t('common.cancel'))}</button>` : ''}`;
}

// Suivis réservés aux 18 ans et plus (private.checkin_adult_kinds du serveur, CK_ADULT_KINDS de l'app)
const DESK_CK_ADULT = ['libido', 'cycle'];
// Aperçu de ce que verra l'élève dans l'app iPhone : lecture seule, aucun champ actif
function deskCkPreviewHtml() {
  const d = bl.draft, items = deskCkItems(d.rows), form = view.dash?.form || null;
  const field = it => {
    if (it.type === 'scale') return `<div class="pv-scale" aria-hidden="true">${Array.from({ length: it.scale }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>${it.lo || it.hi ? `<div class="pv-bounds"><span>${esc(checkinBoundShown(it, 'lo'))}</span><span>${esc(checkinBoundShown(it, 'hi'))}</span></div>` : ''}`;
    if (it.type === 'yesno') return `<div class="pv-yn" aria-hidden="true"><span>${esc(t('common.yes'))}</span><span>${esc(t('common.no'))}</span></div>`;
    if (it.kind === 'measures') return `<div class="pv-ms">${it.options.keys.map(m => `<span>${esc(CHECKIN_MEASURE_LABELS[m])}<i>— cm</i></span>`).join('')}</div>`;
    if (it.type === 'number') return `<div class="pv-box">${it.kind === 'weight' ? esc(t('sited.lastWeighIn')) : '—'}${checkinUnitText(it) ? ` ${esc(checkinUnitText(it))}` : ''}</div>`;
    if (it.type === 'text') return `<div class="pv-box tall">${esc(t('sited.theirAnswer'))}</div>`;
    if (it.type === 'photo') return `<div class="pv-ms">${it.options.poses.map(p => `<span>${esc(CHECKIN_POSE_LABELS[p])}<i>${deskIcon('photo', 'xs')}</i></span>`).join('')}</div>`;
    if (it.type === 'auto') return `<div class="pv-box">${t('sited.autoFilled')}</div>`;
    if (it.type === 'choice') return `<div class="pv-yn wrap">${CHECKIN_CYCLE_PHASES.map(([, l]) => `<span>${esc(l)}</span>`).join('')}</div>`;
    return '';
  };
  const groups = CHECKIN_GROUPS.map(([g, l]) => {
    const its = items.filter(it => (it.kind === 'custom' ? 'custom' : checkinKind(it.kind)?.group) === g);
    if (!its.length) return '';
    return `<h3 class="gh">${esc(g === 'custom' ? t('sited.questions') : l)}</h3><div class="group pv-g">${its.map(it => `<div class="pv-i"><b>${esc(checkinLabelShown(it))}</b>${DESK_CK_ADULT.includes(it.kind) ? ` <span class="tag">${esc(t('sited.adultTag'))}</span>` : checkinKind(it.kind)?.sensitive ? ` <span class="tag">${esc(t('sited.optional'))}</span>` : ''}${field(it)}</div>`).join('')}</div>`;
  }).join('');
  // Libido et cycle : posés seulement aux élèves qui ont déclaré avoir 18 ans ou plus (le serveur les saute pour les
  // autres ; le coach ne sait pas qui est mineur)
  const adult = items.filter(it => DESK_CK_ADULT.includes(it.kind));
  const adultNote = adult.length ? `<p class="gfoot pv-adult">${esc(t(adult.length > 1 ? 'sited.adultMany' : 'sited.adultOne', { list: adult.map(it => checkinLabelShown(it)).join(t('sited.and')) }))}</p>` : '';
  return `<div class="pv-head"><div class="grow"><h2 class="ed-t">${esc(t('sited.preview'))}</h2><p class="sub">${t('sited.previewSub')}</p></div>
    <button type="button" class="btn" id="pv-close" data-ck="preview">${t('sited.closePreview')}</button></div>
    <section class="pv" aria-label="${esc(t('sited.previewAria'))}">
      <h3 class="pv-t">${esc(checkinLine(d.name, CHECKIN_NAME_MAX) || t('sited.ckDefault'))}</h3>
      <p class="sub">${esc(t('sited.pvAsks', { coach: coachWord('Ton', form) }))} · ${esc(t('sited.aboutMin', { n: checkinMinutes(items) }))}</p>
      ${items.length ? groups : `<div class="empty">${t('sited.pvEmpty')}</div>`}
      ${adultNote}
      <p class="gfoot">${esc(t('sited.pvFoot', { coach: coachWord('ton', form) }))}</p>
    </section>`;
}

function deskCkSelectHtml(id, label, options, value, extra = '') {
  return `<label class="sel"><span class="sr">${esc(label)}</span><select id="${id}" ${extra}>${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${deskIcon('down', 'xs')}</label>`;
}
const DESK_CK_HOURS = Array.from({ length: 24 }, (_, h) => [h, isEn() ? new Intl.DateTimeFormat(LOCALE, { hour: 'numeric' }).format(new Date(2000, 0, 1, h)) : t('sited.hourH', { h: String(h) })]);
const DESK_CK_DAYS = [1, 2, 3, 4, 5, 6, 0].map(d => [d, CHECKIN_WEEKDAYS[d].charAt(0).toUpperCase() + CHECKIN_WEEKDAYS[d].slice(1)]);
const DESK_CK_MONTHDAYS = Array.from({ length: 28 }, (_, i) => [i + 1, i ? t('sited.monthDay', { n: String(i + 1) }) : t('sited.monthDayFirst')]);

function deskCkSendHtml() {
  const d = bl.draft, b = d.base, groups = bl.setup.groups;
  const students = deskCkStudentsOf(d.targets, groups, deskCkLinked());
  const freqs = CHECKIN_FREQS.map(([k]) => deskCkRadio('freq', k, b.freq === k, DESK_CK_FREQ_SHORT[k], ` id="freq-${k}"`)).join('');
  const day = b.freq === 'manual' ? ''
    : `<div class="row"><span class="grow" id="l-day">${t('sited.sendDay')}</span><span class="sels">${b.freq === 'month'
      ? deskCkSelectHtml('ck-monthday', t('sited.monthDayAria'), DESK_CK_MONTHDAYS, b.monthday, 'data-ck-sel="monthday"')
      : deskCkSelectHtml('ck-weekday', t('sited.weekDayAria'), DESK_CK_DAYS, b.weekday, 'data-ck-sel="weekday"')}${deskCkSelectHtml('ck-hour', t('sited.sendHour'), DESK_CK_HOURS, b.send_hour, 'data-ck-sel="send_hour"')}</span></div>`;
  const remindOn = b.remind_after_h !== null;
  // Options : « Mardi, 18 h » pour un envoi chaque semaine, sinon « 2 jours après l'envoi » ; le délai écrit dessous
  const opt = h => [h, deskCkWhenText(b, h) || deskCkDelayText(h).replace(/^./, c => c.toUpperCase())];
  const delay = h => (deskCkWhenText(b, h) ? `<span class="t2 blk">${esc(deskCkDelayText(h))}</span>` : '');
  const remind = `<div class="row"><span class="grow">${t('sited.remind')}<span class="t2 blk">${t(remindOn ? 'sited.remindIf' : 'sited.noRemind')}</span></span>${deskCkSwitch('ck-remind', remindOn, t('sited.remind'), 'remind')}</div>
    ${remindOn ? `<div class="row"><span class="grow">${esc(t('sited.remindSent'))}${delay(b.remind_after_h)}</span>${deskCkSelectHtml('ck-remind-h', t('sited.remindWhen'), DESK_CK_REMIND.map(opt), b.remind_after_h, 'data-ck-sel="remind_after_h"')}</div>` : ''}`;
  const due = `<div class="row"><span class="grow">${esc(t('sited.dueBefore'))}${delay(b.due_after_h)}</span>${deskCkSelectHtml('ck-due', t('sited.dueBefore'), DESK_CK_DUE.map(opt), b.due_after_h, 'data-ck-sel="due_after_h"')}</div>`;
  const canSend = d.id && !deskCkDirty() && students.length;
  const sendNow = b.freq === 'manual' ? `<div class="group gap-t"><div class="row"><span class="grow">${esc(t('sited.sendNow'))}<span class="t2 blk">${esc(!d.id || deskCkDirty() ? t('sited.saveFirst') : students.length ? t('sited.toClients', { n: students.length }) : t('sited.pickFirst'))}</span></span>
    <button type="button" class="btn tint" id="ck-send-now" data-ck="send-now" ${canSend ? '' : 'aria-disabled="true"'}>${deskIcon('send', 'sm')}${esc(t('sited.send'))}</button></div></div>` : '';
  return `<section class="gblock" aria-labelledby="h-freq"><h2 class="gh" id="h-freq">${esc(t('sited.frequency'))}</h2>
    <div class="seg grid2" role="radiogroup" aria-labelledby="h-freq">${freqs}</div>
    <div class="group gap-t">${day}${remind}${due}</div>${sendNow}</section>
    <section class="gblock" aria-labelledby="h-to">${bl.group ? deskCkGroupEditHtml() : bl.recip ? deskCkRecipHtml() : deskCkTargetsHtml()}</section>`;
}

function deskCkTargetsHtml() {
  const d = bl.draft, groups = bl.setup.groups, linked = deskCkLinked();
  const rows = d.targets.map(tg => {
    if (tg.type === 'group') {
      const g = groups.find(x => x.id === tg.id);
      if (!g) return '';
      const n = g.members.filter(m => linked.includes(m)).length;
      return `<li><div class="row nowrap"><span class="av sm-av" aria-hidden="true">${deskIcon('group', 'sm')}</span><span class="grow">${esc(g.name)}<span class="t2 blk">${esc(t('sited.clients', { n }))}</span></span></div></li>`;
    }
    if (!linked.includes(tg.id)) return '';
    const open = bl.own === tg.id, name = deskCkName(tg.id);
    const cur = tg.own ? tg.own.freq : 'base';
    return `<li><div class="row nowrap"><span class="av sm-av" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span><span class="grow">${esc(name)}</span>
      <button type="button" class="btn link" id="own-${esc(tg.id)}" data-ck="own" data-id="${esc(tg.id)}" aria-expanded="${open}">${esc(tg.own ? deskCkOverrideText(tg.own) : t('sited.likeCk'))}</button></div>
      ${open ? `<div class="row sub-row"><div class="seg grid2 wide" role="radiogroup" aria-label="${esc(t('sited.freqFor', { name }))}">${deskCkRadio('own-freq', 'base', cur === 'base', t('sited.likeCkCap'), ` data-id="${esc(tg.id)}"`)}${CHECKIN_FREQS.map(([k]) => deskCkRadio('own-freq', k, cur === k, DESK_CK_FREQ_SHORT[k], ` data-id="${esc(tg.id)}"`)).join('')}</div></div>` : ''}</li>`;
  }).join('');
  return `<h2 class="gh" id="h-to">${esc(t('sited.sentToHead'))}<button type="button" class="btn link r" id="ck-recip" data-ck="recip">${esc(t('sited.edit'))}</button></h2>
    ${rows ? `<ul class="group" aria-label="${esc(t('sited.recipients'))}">${rows}</ul>` : `<div class="group"><div class="row"><span class="grow muted">${t('sited.nobody')}</span></div></div>`}
    <div class="gfoot">${esc(t('sited.freqFoot'))}</div>`;
}

function deskCkRecipHtml() {
  const d = bl.draft, groups = bl.setup.groups, students = view.dash?.rows || [];
  const has = (type, id) => d.targets.some(t => t.type === type && t.id === id);
  const inGroups = id => groups.filter(g => g.members.includes(id) && has('group', g.id)).map(g => g.name);
  return `<h2 class="gh" id="h-to">${esc(t('sited.sentToHead'))}<button type="button" class="btn link r" id="ck-recip-done" data-ck="recip">${esc(t('sited.done'))}</button></h2>
    <h3 class="gh sm-h" id="h-grp">${esc(t('sited.groups'))}</h3>
    <ul class="group" aria-labelledby="h-grp">${groups.map(g => `<li><div class="row">
      <button type="button" class="ck-box" role="checkbox" id="tg-${esc(g.id)}" aria-checked="${has('group', g.id)}" data-ck="target" data-type="group" data-id="${esc(g.id)}" aria-label="${esc(t('sited.sendToGroup', { name: g.name }))}"><span class="circ">${deskIcon('check', 'xs')}</span></button>
      <span class="grow">${esc(g.name)}<span class="t2 blk">${esc(t('sited.clients', { n: g.members.length }))}</span></span>
      <button type="button" class="btn link" data-ck="group-edit" data-id="${esc(g.id)}" aria-label="${esc(t('sited.editGroupAria', { name: g.name }))}">${esc(t('sited.edit'))}</button></div></li>`).join('')}
      <li><button type="button" class="row act" id="ck-new-group" data-ck="group-edit" data-id="">${deskIcon('plus', 'sm')}<span class="grow">${esc(t('sited.newGroup'))}</span></button></li></ul>
    <h3 class="gh sm-h gap" id="h-stu">${esc(t('sited.clientsHead'))}</h3>
    ${students.length ? `<ul class="group" aria-labelledby="h-stu">${students.map(s => { const gs = inGroups(s.id); return `<li><div class="row">
      <button type="button" class="ck-box" role="checkbox" id="ts-${esc(s.id)}" aria-checked="${has('student', s.id)}" data-ck="target" data-type="student" data-id="${esc(s.id)}" aria-label="${esc(t('sited.sendTo', { name: s.name }))}"><span class="circ">${deskIcon('check', 'xs')}</span></button>
      <span class="grow">${esc(s.name)}${gs.length ? `<span class="t2 blk">${esc(t('sited.alreadyIn', { list: gs.join(', ') }))}</span>` : ''}</span></div></li>`; }).join('')}</ul>`
    : `<div class="group"><div class="row"><span class="grow muted">${t('sited.noClients')}</span></div></div>`}
    <div class="gfoot">${esc(t('sited.ownFreqFoot'))}</div>`;
}

function deskCkGroupEditHtml() {
  const g = bl.group, students = view.dash?.rows || [];
  return `<h2 class="gh" id="h-to">${esc(t(g.id ? 'sited.editGroup' : 'sited.newGroup'))}</h2>
    <div class="group pad"><label class="fld sm"><span>${esc(t('sited.groupName'))}</span><input id="ck-gname" maxlength="${CHECKIN_GROUP_NAME_MAX}" value="${esc(g.name)}" placeholder="${esc(t('sited.groupPh'))}" autocomplete="off"></label></div>
    <h3 class="gh sm-h gap" id="h-gm">${esc(t('sited.members'))}</h3>
    <ul class="group" aria-labelledby="h-gm">${students.map(s => `<li><div class="row">
      <button type="button" class="ck-box" role="checkbox" id="gm-${esc(s.id)}" aria-checked="${g.members.includes(s.id)}" data-ck="gmember" data-id="${esc(s.id)}" aria-label="${esc(t('sited.inGroup', { name: s.name }))}"><span class="circ">${deskIcon('check', 'xs')}</span></button>
      <span class="grow">${esc(s.name)}</span></div></li>`).join('')}</ul>
    <div class="ck-acts gap-t"><button type="button" class="btn tint" id="ck-gsave" data-ck="group-save">${esc(t('sited.saveGroup'))}</button>
      ${g.id ? `<button type="button" class="btn danger-t" data-ck="group-delete">${esc(t('sited.deleteGroup'))}</button>` : ''}
      <button type="button" class="btn link" data-ck="group-cancel">${esc(t('common.cancel'))}</button></div>
    <div class="gfoot">${t('sited.groupFoot')}</div>`;
}

function deskBilansHtml() {
  const head = (btns = '') => `<div class="head"><div class="grow"><h1 class="title">${esc(t('sited.myCks'))}</h1><div class="sub">${esc(t('sited.myCksSub'))}</div></div>${btns}</div>`;
  if (bl.kind === 'missing') {
    return `${head()}<div class="empty" role="alert"><b>${esc(t('sited.ckMissingTitle'))}</b><br>${t('sited.ckMissingText')}<br>
      <button type="button" class="btn tint" data-ck="reload">${esc(t('common.retry'))}</button> <a class="btn" href="#/">${esc(t('sited.seeClients'))}</a></div>`;
  }
  if (bl.kind) return `${head()}<div class="empty" role="alert">${esc(deskCkErrText(bl.kind))}<br><button type="button" class="btn tint" data-ck="reload">${esc(t('common.retry'))}</button></div>`;
  if (!bl.setup) return `${head()}<div class="empty" role="status">${esc(t('sited.ckLoading'))}</div>`;
  const saved = bl.draft?.id && bl.mode !== 'new';
  const btns = `<div class="head-btns">
    ${saved ? `<button type="button" class="btn" id="ck-dup" data-ck="duplicate">${deskIcon('copy', 'sm')}${esc(t('sited.duplicate'))}</button>` : ''}
    ${bl.draft && bl.mode !== 'new' ? `<button type="button" class="btn" id="ck-preview" data-ck="preview" aria-pressed="${bl.mode === 'preview'}">${deskIcon('phone', 'sm')}${esc(t('sited.preview'))}</button>` : ''}
    <button type="button" class="btn tint" id="ck-new" data-ck="new">${deskIcon('plus', 'sm')}${esc(t('sited.newCk'))}</button></div>`;
  const list = bl.setup.templates.map(tpl => {
    const l = deskCkTemplateLine(tpl, bl.setup), on = tpl.id === bl.draft?.id && bl.mode !== 'new';
    return `<li><button type="button" class="row tpl${on ? ' on' : ''}" data-ck="pick" data-id="${esc(tpl.id)}"${on ? ' aria-current="true"' : ''}><span class="grow"><b>${esc(checkinNameShown(tpl.name))}</b><span class="t2 blk">${esc(l.when)}</span><span class="t2 blk">${esc(l.text)}</span></span>${deskIcon('chevron', 'sm')}</button></li>`;
  }).join('');
  const draftNew = bl.draft && !bl.draft.id && bl.mode !== 'new' ? `<li><button type="button" class="row tpl on" aria-current="true" data-ck="noop"><span class="grow"><b>${esc(checkinLine(bl.draft.name, CHECKIN_NAME_MAX) || t('sited.newCk'))}</b><span class="t2 blk">${esc(t('sited.notSavedYet'))}</span></span></button></li>` : '';
  const listHtml = `<nav class="bl-list${bl.list ? ' show' : ''}" id="bl-list" aria-labelledby="h-tpl"><h2 class="gh" id="h-tpl">${esc(t('sited.templates'))}</h2>
    ${list || draftNew ? `<ul class="group" aria-labelledby="h-tpl">${draftNew}${list}</ul>` : `<div class="group"><div class="row"><span class="grow muted">${t('sited.noCk')}</span></div></div>`}
    <div class="gfoot">${t('sited.tplFoot')}</div></nav>`;
  const toggle = `<button type="button" class="btn bl-toggle" id="bl-toggle" data-ck="list" aria-expanded="${bl.list}" aria-controls="bl-list">${deskIcon('templates', 'sm')}${esc(t('sited.templates'))}${deskIcon(bl.list ? 'up' : 'down', 'xs')}</button>`;
  let center;
  if (bl.mode === 'new' || !bl.draft) center = deskCkNewHtml();
  else if (bl.mode === 'preview') center = deskCkPreviewHtml();
  else center = deskCkEditorHtml();
  const side = bl.draft && bl.mode !== 'new' ? `<div class="bl-side">${deskCkSendHtml()}</div>` : '';
  return `${head(btns)}<div class="cols bl${side ? '' : ' noside'}">${listHtml}<section class="bl-ed" aria-label="${esc(t('sited.ckAria'))}">${toggle}${center}</section>${side}</div>`;
}

// ── Gestes ──────────────────────────────────────────────────

const deskCkRow = key => bl.draft?.rows.find(r => r.key === key) || null;
function deskCkPatch(key, patch) {
  const r = deskCkRow(key);
  if (!r) return;
  const c = deskCkItemPatch({ ...r.item, label: r.item.label || 'x' }, patch);
  r.item = c ? { ...c, label: Object.hasOwn(patch, 'label') ? patch.label : r.item.label } : { ...r.item, ...patch };
}
function deskCkSyncBar() {
  const el = document.getElementById('savebar');
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = deskCkSaveBarHtml();
  frTypoNode(tmp);
  el.replaceWith(tmp.firstElementChild);
}
function deskCkMoveAndSay(res, focusId) {
  if (!bl.draft) return;
  bl.draft.rows = res.rows;
  deskRender();
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: false });
  deskAnnounce(deskCkMoveText(res));
}
async function deskCkLeaveOk() {
  if (!deskCkDirty()) return true;
  return deskConfirm({ title: t('sited.ckLeaveTitle'), text: t('sited.ckLeaveText', { name: checkinLine(bl.draft.name, CHECKIN_NAME_MAX) || t('sited.thisCk') }), ok: t('sited.leaveSaveOk'), danger: true });
}

async function deskCkSave() {
  const d = bl.draft;
  if (deskCkErrors(d).length) {
    bl.tried = true; deskRender();
    document.querySelector('.ck-errs, .ck-err')?.scrollIntoView({ block: 'center' });
    deskAnnounce(deskCkErrors(d)[0].text);
    return;
  }
  bl.busy = true; deskCkSyncBar();
  const plan = deskCkSavePlan(d, bl.setup);
  plan.template.items = checkinItemsClean(plan.template.items);
  const r = await deskSaveTemplate(plan, deskTimezone());
  bl.busy = false;
  if (r.template) d.id = r.template.id;
  if (!r.ok) {
    if (r.kind === 'signed_out') return deskEndSession();
    deskToast(deskCkErrText(r.kind));
    if (r.template) await deskOpenBilans({ force: true, keep: true });
    deskRender();
    return;
  }
  d.id = r.data.id;
  bl.sel = r.data.id;
  bl.tried = false;
  await deskOpenBilans({ force: true, keep: true });
  bl.saved = deskCkSnapshot(d);
  deskRender();
  deskToast(t('sited.ckSaved'));
}

async function deskCkSendNow() {
  const d = bl.draft;
  const students = deskCkStudentsOf(d.targets, bl.setup.groups, deskCkLinked());
  if (!d.id || deskCkDirty()) { deskToast(t('sited.saveThenSend')); return; }
  if (!students.length) { deskToast(t('sited.pickThenSend')); return; }
  const ok = await deskConfirm({ title: t('sited.sendNowTitle', { name: d.name }), text: t('sited.sendNowText', { n: students.length }), ok: t('sited.send') });
  if (!ok) return;
  const r = await deskRpc('coach_checkin_send_now', { template: d.id, students });
  if (!r.ok) { deskToast(deskCkErrText(r.kind)); return; }
  const sent = Number.isInteger(r.data?.sent) ? r.data.sent : 0;
  deskToast(sent ? t('sited.cksSent', { n: sent }) : t('sited.noneSentAlready'));
  deskRefresh({ force: true });
}

async function deskCkGroupSave() {
  const g = bl.group;
  const name = checkinLine(document.getElementById('ck-gname')?.value ?? g.name, CHECKIN_GROUP_NAME_MAX);
  if (!name) { deskToast(t('sited.nameGroup')); document.getElementById('ck-gname')?.focus(); return; }
  const r = await deskRpc('coach_group_save', { id: g.id, name, members: g.members });
  if (!r.ok) { deskToast(deskCkErrText(r.kind)); return; }
  const saved = cleanCheckinGroup(r.data);
  bl.group = null;
  // Un nouveau groupe devient destinataire de ce bilan (c'est depuis ce bilan qu'il a été créé)
  if (saved && !g.id && !bl.draft.targets.some(t => t.type === 'group' && t.id === saved.id)) bl.draft.targets.push({ type: 'group', id: saved.id, own: null });
  await deskOpenBilans({ force: true, keep: true });
  bl.recip = true;
  deskRender();
  deskToast(t('sited.groupSaved', { name: saved?.name || name }));
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-ck]');
  if (!el || deskRoute().name !== 'bilans') return;
  const a = el.dataset.ck, key = el.dataset.key, d = bl.draft;
  if (el.getAttribute('aria-disabled') === 'true' && a !== 'send-now') return;
  if (a === 'reload') { bl.kind = null; deskOpenBilans({ force: true }); return; }
  if (a === 'list') { bl.list = !bl.list; deskRender(); return; }
  if (a === 'pick') {
    if (el.dataset.id === d?.id && bl.mode !== 'new') { bl.list = false; deskRender(); return; }
    if (!(await deskCkLeaveOk())) return;
    deskCkSelect(el.dataset.id); deskRender(); document.getElementById('ck-name')?.focus(); return;
  }
  if (a === 'new') { if (!(await deskCkLeaveOk())) return; bl.mode = 'new'; bl.list = false; deskRender(); return; }
  if (a === 'cancel-new') { deskCkSelect(bl.sel); deskRender(); return; }
  if (a === 'start') {
    const i = Number(el.dataset.i), s = CHECKIN_STARTERS[i] || null;
    bl.draft = deskCkDraft({ id: null, name: s ? s.name : '', items: s ? checkinStarterItems(s) : [] }, bl.setup, s?.freq || null);
    bl.saved = '';
    Object.assign(bl, { mode: 'edit', open: null, recip: false, group: null, own: null, tried: false, addQ: false });
    deskRender(); document.getElementById('ck-name')?.focus();
    return;
  }
  if (!d) return;
  if (a === 'preview') { bl.mode = bl.mode === 'preview' ? 'edit' : 'preview'; deskRender(); document.getElementById(bl.mode === 'preview' ? 'pv-close' : 'ck-preview')?.focus(); return; }
  if (a === 'toggle') { const r = deskCkRow(key); r.on = !r.on; deskRender(); return; }
  if (a === 'open') {
    bl.open = bl.open === key ? null : key; deskRender();
    if (bl.open && el.dataset.focus === 'type') (document.querySelector(`[data-ck="type"][data-key="${CSS.escape(key)}"].on`) || document.querySelector(`[data-ck="scale"][data-key="${CSS.escape(key)}"].on`))?.focus();
    return;
  }
  if (a === 'type') { deskCkPatch(key, { type: el.dataset.v }); deskRender(); return; }
  if (a === 'scale') { deskCkPatch(key, { scale: Number(el.dataset.v) }); deskRender(); return; }
  if (a === 'required') { deskCkPatch(key, { required: !deskCkRow(key).item.required }); deskRender(); return; }
  if (a === 'mkey' || a === 'pose') {
    const r = deskCkRow(key), field = a === 'mkey' ? 'keys' : 'poses', list = r.item.options[field], v = el.dataset.v;
    const next = list.includes(v) ? list.filter(x => x !== v) : [...list, v];
    if (!next.length) { deskToast(t(a === 'mkey' ? 'sited.keepMeasure' : 'sited.keepPose')); return; }
    deskCkPatch(key, { options: { [field]: next } }); deskRender(); return;
  }
  if (a === 'up' || a === 'down') { deskCkMoveAndSay(deskCkMoveBy(d.rows, key, a === 'up' ? -1 : 1), `${a}-${key}`); return; }
  if (a === 'add-q-open') { bl.addQ = true; deskRender(); document.getElementById('addq-text')?.focus(); return; }
  if (a === 'add-q') {
    if (d.rows.filter(r => r.group === 'custom').length >= 20) { deskToast(t('sited.maxQuestions')); return; }
    const it = deskCkNewQuestion(el.dataset.v);
    d.rows.push({ key: it.key, group: 'custom', on: true, item: it });
    Object.assign(bl, { addQ: false, open: it.key });
    deskRender(); document.getElementById(`lbl-${it.key}`)?.focus();
    return;
  }
  if (a === 'del-q') { d.rows = d.rows.filter(r => r.key !== key); bl.open = null; deskRender(); deskAnnounce(t('sited.questionDeleted')); document.getElementById('addq')?.focus(); return; }
  if (a === 'freq') { d.base = { ...d.base, freq: el.dataset.v }; deskRender(); return; }
  if (a === 'remind') { d.base = { ...d.base, remind_after_h: d.base.remind_after_h === null ? 24 : null }; deskRender(); return; }
  if (a === 'recip') { bl.recip = !bl.recip; bl.own = null; deskRender(); document.getElementById(bl.recip ? 'ck-recip-done' : 'ck-recip')?.focus(); return; }
  if (a === 'target') {
    const { type, id } = el.dataset, i = d.targets.findIndex(t => t.type === type && t.id === id);
    if (i >= 0) d.targets.splice(i, 1); else d.targets.push({ type, id, own: null });
    deskRender(); return;
  }
  if (a === 'own') { bl.own = bl.own === el.dataset.id ? null : el.dataset.id; deskRender(); return; }
  if (a === 'own-freq') {
    const tg = d.targets.find(x => x.type === 'student' && x.id === el.dataset.id);
    if (tg) tg.own = el.dataset.v === 'base' || el.dataset.v === d.base.freq ? null : { ...d.base, freq: el.dataset.v };
    bl.own = null; deskRender(); document.getElementById(`own-${el.dataset.id}`)?.focus(); return;
  }
  if (a === 'group-edit') {
    const g = bl.setup.groups.find(x => x.id === el.dataset.id);
    bl.group = g ? { id: g.id, name: g.name, members: [...g.members] } : { id: null, name: '', members: [] };
    deskRender(); document.getElementById('ck-gname')?.focus(); return;
  }
  if (a === 'gmember') {
    const g = bl.group, id = el.dataset.id;
    g.name = document.getElementById('ck-gname')?.value ?? g.name;
    g.members = g.members.includes(id) ? g.members.filter(x => x !== id) : [...g.members, id];
    deskRender(); return;
  }
  if (a === 'group-cancel') { bl.group = null; deskRender(); return; }
  if (a === 'group-save') { deskCkGroupSave(); return; }
  if (a === 'group-delete') {
    const g = bl.group;
    if (!(await deskConfirm({ title: t('sited.delGroupTitle', { name: g.name }), text: t('sited.delGroupText'), ok: t('sited.delete'), danger: true }))) return;
    const r = await deskRpc('coach_group_delete', { id: g.id });
    if (!r.ok) { deskToast(deskCkErrText(r.kind)); return; }
    d.targets = d.targets.filter(t => !(t.type === 'group' && t.id === g.id));
    bl.group = null;
    // Le serveur a retiré les plannings du groupe : ce bilan enregistré ne les a plus
    await deskOpenBilans({ force: true, keep: true });
    if (!deskCkDirty()) bl.saved = deskCkSnapshot(d);
    bl.recip = true; deskRender(); deskToast(t('sited.groupDeleted'));
    return;
  }
  if (a === 'revert') { deskCkSelect(d.id); deskRender(); deskToast(t('sited.changesDiscarded')); return; }
  if (a === 'save') { deskCkSave(); return; }
  if (a === 'send-now') { deskCkSendNow(); return; }
  if (a === 'duplicate') {
    if (deskCkDirty() && !(await deskConfirm({ title: t('sited.dupTitle'), text: t('sited.dupText'), ok: t('sited.duplicate') }))) return;
    const r = await deskRpc('coach_template_duplicate', { id: d.id });
    if (!r.ok) { deskToast(deskCkErrText(r.kind)); return; }
    const copy = cleanCheckinTemplate(r.data);
    bl.sel = copy?.id || d.id;
    await deskOpenBilans({ force: true });
    deskRender(); deskToast(t('sited.copyCreated', { name: copy?.name || '' })); document.getElementById('ck-name')?.focus();
    return;
  }
  if (a === 'delete') {
    if (!(await deskConfirm({ title: t('sited.delNamedTitle', { name: d.name }), text: t('sited.delCkText'), ok: t('sited.delete'), danger: true }))) return;
    const r = await deskRpc('coach_template_delete', { id: d.id });
    if (!r.ok) { deskToast(deskCkErrText(r.kind)); return; }
    bl.sel = null; bl.draft = null;
    await deskOpenBilans({ force: true });
    deskRender(); deskToast(t('sited.ckDeleted'));
  }
});

document.addEventListener('input', e => {
  const el = e.target;
  if (deskRoute().name !== 'bilans' || !bl.draft) return;
  if (el.id === 'ck-name') { bl.draft.name = el.value; deskCkSyncBar(); return; }
  if (el.id === 'ck-gname' && bl.group) { bl.group.name = el.value; return; }
  if (el.dataset.ckField) {
    deskCkPatch(el.dataset.key, { [el.dataset.ckField]: el.value });
    deskCkSyncBar();
    // Libellé et sous-titre de la ligne mis à jour sur place : un rendu complet au moment où le champ perd le focus
    // remplacerait le bouton que le coach est en train de toucher (le clic serait perdu)
    const it = deskCkRow(el.dataset.key)?.item, main = document.getElementById(`main-${el.dataset.key}`);
    if (it && main) {
      const b = main.querySelector('b'), sm = main.querySelector('small');
      if (b) b.textContent = deskCkLineLabel(it);
      if (sm) sm.textContent = deskCkItemSub(it);
    }
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (deskRoute().name !== 'bilans' || !bl.draft) return;
  if (t.dataset.ckSel) { bl.draft.base = { ...bl.draft.base, [t.dataset.ckSel]: Number(t.value) }; deskRender(); }
});

// Glisser-déposer à la poignée (souris, doigt, stylet) : la ligne suit le pointeur (translation), un trait montre où
// elle va tomber dans sa rubrique ; l'ordre est validé au relâchement et annoncé ; Échap ou une annulation remet
// l'ordre d'avant. Le DOM ne bouge pas pendant le geste (le pointeur capturé n'est jamais perdu).
let deskCkDrag = null;
document.addEventListener('pointerdown', e => {
  const g = e.target.closest?.('[data-ck-grip]');
  if (!g || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const li = g.closest('li.ck-row');
  e.preventDefault();
  deskCkDrag = { key: g.dataset.ckGrip, li, ul: li.parentElement, id: e.pointerId, y: e.clientY, moved: false, to: [...li.parentElement.children].indexOf(li) };
  try { g.setPointerCapture(e.pointerId); } catch { /* pointeur synthétique */ }
  li.classList.add('drag');
});
// Place visée : nombre de lignes (hors celle qu'on glisse) dont le milieu est au-dessus du pointeur
function deskCkDropIndex(dr, y) {
  const sibs = [...dr.ul.children].filter(x => x !== dr.li);
  const i = sibs.findIndex(x => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
  return { to: i < 0 ? sibs.length : i, mark: i < 0 ? null : sibs[i] };
}
window.addEventListener('pointermove', e => {
  const dr = deskCkDrag;
  if (!dr || e.pointerId !== dr.id) return;
  e.preventDefault();
  const dy = e.clientY - dr.y;
  if (Math.abs(dy) > 3) dr.moved = true;
  dr.li.style.transform = `translateY(${dy}px)`;
  const { to, mark } = deskCkDropIndex(dr, e.clientY);
  dr.to = to;
  dr.ul.querySelectorAll('.drop-before, .drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  if (mark) mark.classList.add('drop-before'); else [...dr.ul.children].filter(x => x !== dr.li).at(-1)?.classList.add('drop-after');
}, { passive: false });
function deskCkDragEnd(e, cancel) {
  const dr = deskCkDrag;
  if (!dr || (e && e.pointerId !== dr.id)) return;
  deskCkDrag = null;
  if (cancel || !dr.moved) { deskRender(); return; }
  if (e) dr.to = deskCkDropIndex(dr, e.clientY).to;
  deskCkMoveAndSay(deskCkMove(bl.draft.rows, dr.key, dr.to), `grip-${dr.key}`);
}
window.addEventListener('pointerup', e => deskCkDragEnd(e, false));
// Firefox lance sinon son propre glisser-déposer (qui annule les pointeurs) quand la souris bouge sur la poignée
document.addEventListener('dragstart', e => { if (e.target.closest?.('[data-ck-grip]') || deskCkDrag) e.preventDefault(); });
document.addEventListener('lostpointercapture', e => { if (deskCkDrag && e.pointerId === deskCkDrag.id && e.target.isConnected === false) deskCkDragEnd(e, true); });
document.addEventListener('mousedown', e => { if (e.target.closest?.('[data-ck-grip]')) e.preventDefault(); });
window.addEventListener('pointercancel', e => deskCkDragEnd(e, true));
// Clavier sur la poignée : flèches haut et bas, Début et Fin
document.addEventListener('keydown', e => {
  const g = e.target.closest?.('[data-ck-grip]');
  if (e.key === 'Escape' && deskCkDrag) { deskCkDragEnd(null, true); return; }
  if (!g || !bl.draft) return;
  const key = g.dataset.ckGrip;
  const n = deskCkGroupRows(bl.draft.rows, deskCkRow(key).group).length;
  const res = e.key === 'ArrowUp' ? deskCkMoveBy(bl.draft.rows, key, -1) : e.key === 'ArrowDown' ? deskCkMoveBy(bl.draft.rows, key, 1)
    : e.key === 'Home' ? deskCkMove(bl.draft.rows, key, 0) : e.key === 'End' ? deskCkMove(bl.draft.rows, key, n - 1) : null;
  if (!res) return;
  e.preventDefault();
  deskCkMoveAndSay(res, `grip-${key}`);
});
// Fermer l'onglet avec des changements : le navigateur demande confirmation
window.addEventListener('beforeunload', e => { if (deskCkDirty() || (typeof deskRvDirty === 'function' && deskRvDirty())) { e.preventDefault(); e.returnValue = ''; } });
