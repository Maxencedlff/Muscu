// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : bilans reçus (docs/COACH_WEB.md, vague 2 ; maquette 3-bilan)
//
//  - Onglet « Bilans » de la fiche élève (#/eleve/<id>/bilans[/<bilan>]) : bilan reçu, navigation d'un bilan à
//    l'autre, comparaison « face à » un bilan précédent (écarts du poids, des mensurations, des nombres, des
//    échelles), réponses lisibles (checkinValueText), photos face, profil, dos des deux bilans côte à côte (vague 5,
//    js/desk/photos.js), réponse du coach (2000 caractères au plus) et note de la semaine, « Brouillon » ou « Envoyer » (la
//    réponse part aussi dans la conversation, chat_send). Bilans en attente et pas remplis listés aussi.
//  - Liste « Bilans reçus » (#/bilans-recus) : bilans à répondre, puis ceux qu'on attend des élèves.
//  Une réponse en cours d'écriture reste en mémoire d'un bilan à l'autre ; quitter la fiche avec une réponse pas
//  enregistrée demande confirmation. Tout texte reçu passe par esc().
// ═══════════════════════════════════════════════════════════
'use strict';

// chatFail : réponse envoyée dans le bilan mais pas dans les messages (limite de chat_send, réseau) : { request, student, body }
const rv = { sel: null, cmp: {}, drafts: {}, busy: false, chatFail: null };

const deskRvSaved = r => ({ reply: r.review?.reply || '', score: r.review?.score ?? null });
const deskRvDraft = r => rv.drafts[r.id] || deskRvSaved(r);
// Une réponse écrite et pas encore enregistrée (brouillon ou envoi), sur n'importe quel bilan ouvert
function deskRvDirty() {
  const list = view.student?.checkins || [];
  return Object.entries(rv.drafts).some(([id, d]) => { const r = list.find(x => x.id === id); return r && JSON.stringify(d) !== JSON.stringify(deskRvSaved(r)); });
}
async function deskRvLeaveOk() {
  if (!deskRvDirty()) return true;
  const ok = await deskConfirm({ title: t('site.review.leaveTitle'), text: t('site.review.leaveText'), ok: t('site.review.leaveOk'), danger: true });
  if (ok) rv.drafts = {};
  return ok;
}

const deskRvMissingHtml = () => `<div class="empty" role="alert"><b>${t('site.review.missingTitle')}</b><br>${t('site.review.missingText')}<br><a class="btn" href="#/">${t('site.review.missingBtn')}</a></div>`;

function deskRvFigureHtml(f, cmpWeek) {
  const dec = f.unit === 'kg' || f.unit === 'cm';
  const v = dec ? deskKg(f.value) : fmtNum(f.value, 2);
  const dt = f.delta === null ? '' : dec ? deskSigned(f.delta, ` ${f.unit}`) : `${f.delta > 0 ? '+' : f.delta < 0 ? '−' : '±'}${fmtNum(Math.abs(f.delta), 2)}${f.unit ? ` ${f.unit}` : ''}`;
  return `<div class="stat"><span class="l">${esc(f.label)}</span><b>${esc(v)}${f.unit ? `<small>${esc(f.unit)}</small>` : ''}</b><span class="d muted">${dt ? esc(t('site.review.sinceWeek', { delta: dt, week: String(cmpWeek) })) : '&nbsp;'}</span></div>`;
}

function deskRvPanelHtml(d, r) {
  const c = d.checkins, now = d.now || Date.now();
  if (d.ckKind === 'missing') return deskRvMissingHtml();
  if (d.ckKind) return `<div class="empty" role="alert">${esc(deskErrorText(d.ckKind))}<br><button type="button" class="btn tint" data-action="reload">${t('common.retry')}</button></div>`;
  if (!c) return `<div class="empty" role="status">${t('site.student.loadingCk')}</div>`;
  const h = deskCkHistory(c);
  const waitHtml = (h.pending.length || h.missed.length) ? `<section class="gblock" aria-labelledby="h-wait"><h2 class="gh" id="h-wait">${t('site.review.waitingOn', { name: esc(r.name) })}</h2><ul class="group" aria-labelledby="h-wait">
    ${h.pending.map(p => `<li><div class="row"><span class="grow">${esc(deskCkTitle(p, now).title)}<span class="t2 blk">${esc(t('site.review.nameSent', { name: p.name, ago: deskAgo(p.sentAt, now) || '' }))}</span></span><span class="v">${p.dueAt ? esc(t(p.dueAt < now ? 'site.review.dueSince' : 'site.review.dueBefore', { date: fmtDate(p.dueAt, 'short') })) : t('site.review.notFilled')}</span></div></li>`).join('')}
    ${h.missed.map(p => `<li><div class="row"><span class="grow">${esc(deskCkTitle(p, now).title)}<span class="t2 blk">${esc(checkinNameShown(p.name))}</span></span><span class="v muted">${t('site.checkins.missed')}</span></div></li>`).join('')}
  </ul></section>` : '';
  if (!h.answered.length) {
    return `<div class="empty"><b>${t('site.review.noneTitle', { name: esc(r.name) })}</b><br>${t('site.review.noneText')}<br><a class="btn tint" href="#/bilans">${t('site.review.myCheckins')}</a></div>${waitHtml ? `<div class="gap-t">${waitHtml}</div>` : ''}`;
  }
  const idx = Math.max(0, h.answered.findIndex(x => x.id === rv.sel));
  const cur = h.answered[idx];
  const older = h.answered.slice(idx + 1);
  const cmpId = Object.hasOwn(rv.cmp, cur.id) ? rv.cmp[cur.id] : older[0]?.id || '';
  const prev = older.find(x => x.id === cmpId) || null;
  const cmp = deskCkCompare(cur, prev);
  const ti = deskCkTitle(cur, now), pt = prev ? deskCkTitle(prev, now) : null;
  const cmpWeek = prev ? deskIsoWeek(deskCkPeriodTs(prev)) : '';
  const nav = `<div class="rv-bar">
    <div class="rv-nav group">
      <button type="button" class="btn link ic" data-rv="older" ${idx >= h.answered.length - 1 ? 'aria-disabled="true"' : ''} aria-label="${t('site.review.older')}">${deskIcon('back', 'sm')}</button>
      <div class="grow rv-cur" aria-live="polite"><b>${esc(ti.title)}</b> <span class="muted">${esc(ti.sub)}</span></div>
      <button type="button" class="btn link ic" data-rv="newer" ${idx === 0 ? 'aria-disabled="true"' : ''} aria-label="${t('site.review.newer')}">${deskIcon('chevron', 'sm')}</button>
    </div>
    <span class="muted rv-vs" id="l-cmp">${t('site.review.vs')}</span>
    ${deskCkSelectHtml('rv-cmp', t('site.review.compareWith'), [['', t('site.review.noCheckin')], ...older.map(o => [o.id, `${deskCkTitle(o, now).title} · ${o.name}`])], cmpId, 'aria-labelledby="l-cmp" data-rv-sel="cmp"')}
  </div>`;
  // Photos de bilan (vague 5, js/desk/photos.js) : ce bilan et celui « face à », côte à côte
  const photos = deskPhSectionHtml(r.id, { req: cur, title: ti.title }, prev ? { req: prev, title: pt.title } : null);
  // Vidéo et vocal joints à ce bilan (js/desk/media.js), sous les photos
  const media = typeof deskMdSectionHtml === 'function' ? deskMdSectionHtml(r.id, cur) : '';
  const figures = cmp.figures.length ? `<div class="stats rv-figs" aria-label="${t('site.review.figures')}">${cmp.figures.map(f => deskRvFigureHtml(f, cmpWeek)).join('')}</div>` : '';
  const answers = `<section aria-labelledby="h-ans"><h2 class="gh" id="h-ans">${t('site.review.answers')}</h2><ul class="group" aria-labelledby="h-ans">${cmp.answers.map(a => `<li><div class="row rv-a">
    <span class="rv-l">${esc(a.label)}</span><span class="grow${a.none ? ' muted' : ''} rv-t">${esc(a.text)}</span>${a.delta !== null && a.delta !== undefined ? `<span class="v">${esc(a.delta === 0 ? t('site.review.sameWeek', { week: String(cmpWeek) }) : t('site.review.sinceWeek', { delta: `${a.delta > 0 ? '+' : '−'}${Math.abs(a.delta)}`, week: String(cmpWeek) }))}</span>` : ''}
  </div></li>`).join('') || `<li><div class="row"><span class="grow muted">${t('site.review.noOther')}</span></div></li>`}</ul>
    <div class="gfoot">${prev ? esc(t('site.review.gaps', { a: ti.title.toLowerCase(), b: pt.title.toLowerCase() })) : t('site.review.pickPrev')}${cmp.answers.some(a => a.none) ? ` ${t('site.review.skipped', { name: esc(r.name) })}` : ''}</div></section>`;
  const dr = deskRvDraft(cur), sent = !!cur.review?.sent;
  const len = Array.from(dr.reply).length;
  const reply = sent
    ? `<section class="gblock" aria-labelledby="h-rep"><h2 class="gh" id="h-rep">${t('site.review.replyTo', { name: esc(r.name) })}</h2><div class="group pad"><p class="rv-sent">${esc(cur.review.reply)}</p></div>
      ${rv.chatFail?.request === cur.id
    ? `<div class="gfoot rv-fail" role="alert"><span class="grow">${t('site.review.chatFail')}</span><button type="button" class="btn link" data-rv="chat-retry" ${rv.busy ? 'disabled' : ''}>${t('common.retry')}</button></div>`
    : `<div class="gfoot green">${deskIcon('check', 'xs')} ${t('site.review.sentFoot', { when: cur.review.at ? t('site.review.sentWhen', { date: esc(fmtDate(cur.review.at, 'short')) }) : '', score: cur.review.score ? t('site.review.sentScore', { n: String(cur.review.score) }) : '' })}</div>`}</section>`
    : `<section class="gblock" aria-labelledby="h-rep"><h2 class="gh" id="h-rep"><label for="rv-reply">${t('site.review.replyTo', { name: esc(r.name) })}</label></h2>
      <div class="group pad"><textarea id="rv-reply" rows="6" maxlength="${CHECKIN_REPLY_MAX}" placeholder="${t('site.review.placeholder')}" aria-describedby="rv-count">${esc(dr.reply)}</textarea></div>
      <div class="gfoot" id="rv-count">${t('site.review.count', { n: String(len), max: String(CHECKIN_REPLY_MAX) })}${cur.review && !sent ? t('site.review.draftSaved') : ''}</div>
      <h2 class="gh gap" id="h-score">${t('site.review.scoreTitle')}</h2>
      <div class="scores" role="radiogroup" aria-labelledby="h-score">${Array.from({ length: 10 }, (_, i) => `<button type="button" role="radio" id="score-${i + 1}" aria-checked="${dr.score === i + 1}" class="${dr.score === i + 1 ? 'on' : ''}" data-rv="score" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="gfoot">${t('site.review.scoreFoot', { name: esc(r.name) })}</div>
      <div class="ck-acts gap-t"><button type="button" class="btn" id="rv-draft" data-rv="draft" ${rv.busy ? 'disabled' : ''}>${t('site.review.draft')}</button>
        <button type="button" class="btn tint grow" id="rv-send" data-rv="send" ${rv.busy ? 'disabled aria-busy="true"' : ''}>${deskIcon('send', 'sm')}${esc(t('site.review.sendTo', { name: r.name }))}</button></div></section>`;
  return `${nav}<div class="cols rvc"><div class="tbl-col">${photos}${media}${figures}${answers}</div><div class="side-panel rv-side">${reply}${waitHtml}</div></div>`;
}

// Liste « Bilans reçus » : à répondre, puis en attente des élèves
function deskReceivedHtml(dash) {
  const head = `<div class="head"><div class="grow"><h1 class="title">${t('site.review.receivedTitle')}</h1><div class="sub">${t('site.review.receivedSub')}</div></div><a class="btn" href="#/bilans">${t('site.review.myCheckins')}</a></div>`;
  if (!dash.ckOv) return `${head}${dash.ckKind === 'missing' || !dash.ckKind ? deskRvMissingHtml() : `<div class="empty" role="alert">${esc(deskErrorText(dash.ckKind))}<br><button type="button" class="btn tint" data-action="reload">${t('common.retry')}</button></div>`}`;
  const ids = dash.rows.map(x => x.id), now = dash.now;
  const name = id => dash.rows.find(x => x.id === id)?.name || t('site.review.studentFallback');
  const todo = deskCkToAnswer(dash.ckOv, ids), wait = deskCkWaiting(dash.ckOv, now, ids);
  const row = (x, sub, v) => `<li><a class="row" href="#/eleve/${encodeURIComponent(x.student)}/bilans/${encodeURIComponent(x.id)}">${deskAvatar(name(x.student))}<span class="grow"><b>${esc(name(x.student))}</b><span class="t2 blk">${esc(sub)}</span></span><span class="v">${esc(v)}</span><span class="chev">${deskIcon('chevron', 'sm')}</span></a></li>`;
  return `${head}<section aria-labelledby="h-todo"><h2 class="gh" id="h-todo">${t('site.review.toAnswer')}</h2>
    ${todo.length ? `<ul class="group" aria-labelledby="h-todo">${todo.map(x => row(x, x.name, t('site.checkins.received', { ago: deskAgo(x.answeredAt, now) }))).join('')}</ul>` : `<div class="empty">${t('site.review.allAnswered')}</div>`}</section>
    ${wait.length ? `<section class="gap-t" aria-labelledby="h-w"><h2 class="gh gap" id="h-w">${t('site.review.notFilledHead')}</h2><ul class="group" aria-labelledby="h-w">${wait.map(x => row(x, x.name, x.dueAt ? t('site.review.dueBefore', { date: fmtDate(x.dueAt, 'short') }) : t('site.review.sent'))).join('')}</ul></section>` : ''}`;
}

// ── Gestes ──────────────────────────────────────────────────

const deskRvCurrent = () => { const h = deskCkHistory(view.student?.checkins || []); return h.answered.find(x => x.id === rv.sel) || h.answered[0] || null; };
function deskRvSync() {
  const el = document.getElementById('rv-count'), cur = deskRvCurrent();
  if (el && cur) el.textContent = t('site.review.count', { n: String(Array.from(deskRvDraft(cur).reply).length), max: String(CHECKIN_REPLY_MAX) });
}

async function deskRvSave(send) {
  const cur = deskRvCurrent(), route = deskRoute();
  if (!cur || rv.busy) return;
  const dr = deskRvDraft(cur), reply = checkinText(dr.reply, CHECKIN_REPLY_MAX + 1);
  if (Array.from(reply).length > CHECKIN_REPLY_MAX) { deskToast(t('site.review.tooLong', { max: String(CHECKIN_REPLY_MAX) })); return; }
  if (send && !reply) { deskToast(t('site.review.writeFirst')); document.getElementById('rv-reply')?.focus(); return; }
  rv.busy = true; deskRender();
  const r = await deskRpc('coach_checkin_review', { request: cur.id, reply, score: dr.score, send });
  if (!r.ok) {
    rv.busy = false; deskRender();
    if (r.kind === 'signed_out') return deskEndSession();
    deskToast(r.kind === 'missing' ? DESK_CK_ERRORS.missing : deskErrorText(r.kind));
    return;
  }
  cur.review = { reply, score: dr.score, at: Date.now(), sent: send || !!cur.review?.sent };
  delete rv.drafts[cur.id];
  let chatOk = true;
  const name = view.dash?.rows.find(x => x.id === route.id)?.name || t('site.review.yourStudent');
  if (send) chatOk = (await deskRpc('chat_send', { body: reply, student: route.id })).ok;
  rv.chatFail = send && !chatOk ? { request: cur.id, student: route.id, body: reply } : null;
  rv.busy = false;
  deskRender();
  deskToast(!send ? t('site.review.draftToast') : chatOk ? t('site.review.sentToast', { name }) : t('site.review.sentNoChat', { name }));
  if (send) deskRefresh({ force: true });
}

// Réponse partie dans le bilan, pas dans les messages : renvoyée dans la conversation seulement
async function deskRvChatRetry() {
  const f = rv.chatFail;
  if (!f || rv.busy) return;
  rv.busy = true; deskRender();
  const r = await deskRpc('chat_send', { body: f.body, student: f.student });
  rv.busy = false;
  if (r.ok) rv.chatFail = null;
  deskRender();
  if (!r.ok && r.kind === 'signed_out') return deskEndSession();
  deskToast(r.ok ? t('site.review.chatOk') : r.kind === 'rate_limited' ? t('site.review.tooMany') : deskErrorText(r.kind));
}

// Fin de session pour inactivité (main.js) : chaque réponse écrite et pas enregistrée part en brouillon sur le serveur
async function deskRvSaveDrafts() {
  const list = view.student?.checkins || [];
  const jobs = Object.entries(rv.drafts).flatMap(([id, d]) => {
    const r = list.find(x => x.id === id);
    if (!r || r.review?.sent || JSON.stringify(d) === JSON.stringify(deskRvSaved(r))) return [];
    return [deskRpc('coach_checkin_review', { request: id, reply: checkinText(d.reply, CHECKIN_REPLY_MAX), score: d.score, send: false })];
  });
  rv.drafts = {};
  await Promise.allSettled(jobs);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-rv]');
  if (!el || deskRoute().tab !== 'checkins') return;
  if (el.getAttribute('aria-disabled') === 'true') return;
  const a = el.dataset.rv, h = deskCkHistory(view.student?.checkins || []);
  const cur = deskRvCurrent();
  if (a === 'older' || a === 'newer') {
    const i = h.answered.indexOf(cur), next = h.answered[i + (a === 'older' ? 1 : -1)];
    if (next) { rv.sel = next.id; history.replaceState(null, '', `#/eleve/${encodeURIComponent(deskRoute().id)}/bilans/${encodeURIComponent(next.id)}`); deskRender(); document.querySelector(`[data-rv="${a}"]`)?.focus(); }
    return;
  }
  if (a === 'score' && cur) { const v = Number(el.dataset.v), dr = deskRvDraft(cur); rv.drafts[cur.id] = { ...dr, score: dr.score === v ? null : v }; deskRender(); return; }
  if (a === 'chat-retry') { deskRvChatRetry(); return; }
  if (a === 'draft') deskRvSave(false);
  if (a === 'send') deskRvSave(true);
});
document.addEventListener('input', e => {
  if (e.target.id !== 'rv-reply') return;
  const cur = deskRvCurrent();
  if (!cur) return;
  rv.drafts[cur.id] = { ...deskRvDraft(cur), reply: e.target.value.slice(0, CHECKIN_REPLY_MAX) };
  deskRvSync();
});
document.addEventListener('change', e => {
  if (e.target.dataset?.rvSel !== 'cmp') return;
  const cur = deskRvCurrent();
  if (cur) { rv.cmp[cur.id] = e.target.value; deskRender(); }
});
