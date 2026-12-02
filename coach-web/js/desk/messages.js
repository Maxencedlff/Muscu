// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : Messages (docs/COACH_WEB.md, vague 4 ; maquette 6-messages)
//
//  - Écran #/messages[/<élève>] : conversations (non lues en tête, recherche par pseudo, aussi les élèves sans message),
//    le fil de la conversation choisie, et « <élève> en bref » (dernière séance, séances, bilan, diète, liens) à partir
//    de 1240 px. Onglet Messages de la fiche (#/eleve/<id>/messages) : le même fil et le même panneau.
//  - Mêmes RPC et mêmes règles que l'app iPhone : les fonctions de js/data/coach-chat.js sont appelées telles quelles
//    avec l'appel du site ({ rpc: deskRpc }) : chat_messages (curseur des messages reçus), chat_send (2000 caractères,
//    texte nettoyé, 60 par heure et 500 par 24 h côté serveur), chat_mark_read (jusqu'au dernier reçu : écrire ne vaut
//    pas lecture), report_chat (Signaler). Aucun blocage dans la messagerie du coach : le serveur ne le regarde pas
//    (l'élève quitte son coach, ou le coach retire l'élève) ; coach_push_off dit quand l'élève ne reçoit pas les
//    notifications.
//  - Rafraîchissement, comme l'app : pas de temps réel ; la conversation ouverte est relue toutes les CHAT_POLL_MS
//    (15 s, seulement les messages après le dernier reçu), les résumés (chat_threads) toutes les 60 s, seulement
//    onglet visible ; au retour sur l'onglet, tout de suite.
//  - Dans le fil : les séances de l'élève (commentaire du coach : coach_set_note, 1000 caractères) et ses bilans
//    répondus (lien vers le bilan, où la réponse du coach part aussi dans la conversation).
//  Tout texte reçu passe par esc() ; retours à la ligne gardés par le CSS (pre-wrap).
// ═══════════════════════════════════════════════════════════
'use strict';

const ms = { q: '', drafts: {}, extra: {}, note: null, noteBusy: false, pushOff: null, timer: 0, ticks: 0, stick: false, failed: null };
const deskChatOpts = { rpc: (fn, args) => deskRpc(fn, args) };

// Élève dont la conversation est à l'écran (écran Messages ou onglet de la fiche), sinon null
function deskChatKey(route = deskRoute()) {
  if (route.name === 'messages') return route.id || null;
  if (route.name === 'student' && route.tab === 'messages') return route.id;
  return null;
}
const deskChatRow = id => view.dash?.rows.find(r => r.id === id) || null;

// ── Données ─────────────────────────────────────────────────

// Résumés relus (non-lus de la barre latérale et de la liste) : l'objet partagé avec js/data/coach-chat.js
function deskChatSetThreads(threads) {
  if (!view.dash) return;
  view.dash.threads = threads;
  chat.threads = threads;
  chat.available = threads ? true : chat.available;
  view.dash.rows = deskStudentRows(view.dash);
}
async function deskChatThreadsRefresh() {
  const r = await deskRpc('chat_threads');
  if (r.ok) deskChatSetThreads(cleanChatThreads(r.data));
  else if (r.kind === 'missing') chat.available = false;
}

// Conversation ouverte : messages, lecture, séances et bilans du fil, notifications coupées
async function deskChatOpen(id) {
  if (!id || !deskChatRow(id)) return;
  deskChatStart();
  ms.stick = true;
  const c = chatConv(id);
  const first = !c.loadedAt;
  const r = first ? await chatLoad(id, deskChatOpts) : await chatPoll(id, deskChatOpts);
  // Lu jusqu'au dernier reçu, seulement s'il y a du nouveau (non-lus du résumé, ou messages de l'élève arrivés)
  if (r.ok && deskChatKey() === id && (first || r.theirs || chatUnreadOf(id))) { await chatMarkRead(id, { force: true, ...deskChatOpts }); deskChatSetThreads(chat.threads); }
  if (r.kind === 'signed_out') return deskEndSession();
  deskRender();
  deskChatExtra(id);
  if (ms.pushOff === null) {
    const p = await deskRpc('coach_push_off');
    ms.pushOff = p.ok ? cleanPushOff(p.data) : new Set();
    deskRender();
  }
}
// Séances (avec mon commentaire) et bilans de l'élève, relus au plus toutes les 60 s
async function deskChatExtra(id, { force = false } = {}) {
  const x = ms.extra[id];
  if (x?.loading || (!force && x && Date.now() - x.at < DESK_REFRESH_MS)) return;
  ms.extra[id] = { ...(x || { sessions: [], checkins: [] }), loading: true, at: Date.now() };
  const [s, ck] = await Promise.all([deskLoadSessionsPage(id), deskLoadStudentCheckins(id)]);
  ms.extra[id] = { sessions: s.ok ? s.data : x?.sessions || [], checkins: ck.ok ? ck.data : x?.checkins || [], loading: false, at: Date.now() };
  if (deskChatKey() === id) deskRender();
}

// Relecture régulière : la conversation à l'écran toutes les CHAT_POLL_MS, les résumés toutes les 60 s ; onglet caché :
// rien ne part (relu au retour)
function deskChatStart() {
  if (ms.timer) return;
  ms.ticks = 0;
  ms.timer = setInterval(deskChatTick, CHAT_POLL_MS);
}
function deskChatStop() { clearInterval(ms.timer); ms.timer = 0; }
async function deskChatTick({ now = false } = {}) {
  const route = deskRoute(), id = deskChatKey(route);
  if (!desk.user || (route.name !== 'messages' && !id)) { deskChatStop(); return; }
  if (document.visibilityState !== 'visible') return;
  ms.ticks++;
  // Redessiné seulement si quelque chose a changé : un lecteur d'écran ne relit pas le fil, une saisie n'est pas coupée
  const before = deskChatSig();
  if (now || ms.ticks % Math.round(DESK_CHAT_THREADS_MS / CHAT_POLL_MS) === 0) await deskChatThreadsRefresh();
  if (id) {
    const r = await chatPoll(id, deskChatOpts);
    if (r.ok && r.theirs && deskChatKey() === id) { await chatMarkRead(id, { force: true, ...deskChatOpts }); deskChatSetThreads(chat.threads); }
    if (now) deskChatExtra(id);
  }
  if (now || deskChatSig() !== before) deskRender();
}
// Empreinte de ce qu'affiche l'écran Messages : non-lus et dernier message de chaque conversation, messages chargés
function deskChatSig() {
  const t = view.dash?.threads?.students || {}, id = deskChatKey();
  return JSON.stringify([Object.entries(t).map(([k, v]) => [k, v.unread, v.last?.id]), id ? chatConv(id).rows.map(m => m.id).join() : '']);
}

// ── Gabarits ────────────────────────────────────────────────

function deskChatListHtml(activeId) {
  const rows = deskChatRows(view.dash, ms.q, Date.now());
  const items = rows.map(x => `<li><a class="row msg-row${x.id === activeId ? ' on' : ''}" href="#/messages/${encodeURIComponent(x.id)}"${x.id === activeId ? ' aria-current="true"' : ''}>
      ${deskAvatar(x.name)}<span class="grow"><span class="mr-top"><b${x.unread ? ' class="unr"' : ''}>${esc(x.name)}</b><span class="t2">${esc(x.time)}</span></span>
      <span class="t2 prev${x.unread ? ' strong' : ''}">${esc(x.preview)}</span></span>
      ${x.unread ? `<span class="badge" aria-label="${esc(t('site.chat.unread', { n: x.unread }))}">${x.unread}</span>` : ''}</a></li>`).join('');
  return `<h1 class="title" id="h-msg">${t('site.chat.title')}</h1>
    <label class="search msg-search">${deskIcon('search', 'sm')}<span class="sr">${t('site.chat.search')}</span><input id="mq" type="search" placeholder="${t('site.chat.search')}" value="${esc(ms.q)}" autocomplete="off" maxlength="${SEARCH_MAX}"></label>
    ${chat.available === false ? `<div class="empty">${t('site.chat.closed')}</div>`
    : rows.length ? `<ul class="group msg-lst" aria-labelledby="h-msg">${items}</ul>`
      : `<div class="empty">${ms.q ? t('site.chat.noMatch') : t('site.chat.noConv')}</div>`}`;
}

function deskBubbleHtml(m) {
  const time = fmtTime(m.at);
  return `<div class="bub ${m.mine ? 'tx' : 'rx'}" data-mid="${m.id}"><p><span class="sr">${esc(t(m.mine ? 'site.chat.srMine' : 'site.chat.srTheirs', { time }))}</span>${esc(m.body)}</p><small aria-hidden="true">${esc(time)}</small></div>`;
}
function deskEventHtml(e, id, name) {
  if (e.type === 'checkin') {
    return `<div class="ref">${deskIcon('checkins', 'sm')}<span class="grow">${esc(t('site.chat.ckEvent', { name, title: e.title, form: e.name }))}</span>
      <a class="btn link" href="#/eleve/${encodeURIComponent(id)}/bilans/${encodeURIComponent(e.id)}">${t(e.replied ? 'site.chat.ckOpen' : 'site.chat.ckAnswer')}</a></div>`;
  }
  const open = ms.note?.sid === e.id;
  const head = `<div class="ref">${deskIcon('programmes', 'sm')}<span class="grow">${esc(t('site.chat.sessionDone', { label: e.label, time: fmtTime(e.at) }))}${e.note && !open ? `<span class="ref-note">${esc(t('site.chat.yourComment', { note: e.note }))}</span>` : ''}</span>
    ${open ? '' : `<button type="button" class="btn link" data-ms="note-open" data-sid="${esc(e.id)}">${t(e.note ? 'site.chat.commentEdit' : 'site.chat.commentAdd')}</button>`}</div>`;
  if (!open) return head;
  const len = Array.from(ms.note.text).length;
  return `${head}<div class="note-ed group pad"><label class="fld sm" for="note-in"><span>${esc(t('site.chat.commentOn', { label: e.label }))}</span></label>
    <textarea id="note-in" rows="3" maxlength="${COACH_NOTE_MAX}" placeholder="${t('site.chat.commentPh')}" aria-describedby="note-count">${esc(ms.note.text)}</textarea>
    <p class="gfoot flat" id="note-count">${esc(deskNoteCountText(len))} ${t('site.chat.commentSees', { name: esc(name) })}</p>
    <div class="ck-acts"><button type="button" class="btn" data-ms="note-cancel">${t('common.cancel')}</button>
      ${e.note ? `<button type="button" class="btn danger" data-ms="note-del" ${ms.noteBusy ? 'disabled' : ''}>${t('common.delete')}</button>` : ''}
      <button type="button" class="btn tint" data-ms="note-save" ${ms.noteBusy ? 'disabled aria-busy="true"' : ''}>${t('common.save')}</button></div></div>`;
}

function deskThreadHtml(id, { inFiche = false } = {}) {
  const row = deskChatRow(id);
  if (!row) return `<div class="chat"><div class="empty">${t('site.chat.gone')}</div></div>`;
  const name = row.name, c = chatConv(id), x = ms.extra[id];
  const events = deskThreadEvents({ sessions: x?.sessions, checkins: x?.checkins });
  let body;
  if (chat.available === false) body = `<div class="empty">${t('site.chat.closed')}</div>`;
  else if (!c.rows.length && (c.loading || !c.loadedAt) && !c.error) body = `<p class="chat-empty" role="status">${t('site.chat.loading')}</p>`;
  else if (!c.rows.length && c.error) body = `<div class="empty" role="alert">${esc(deskErrorText(c.error))}<br><button type="button" class="btn tint" data-ms="retry">${t('common.retry')}</button></div>`;
  else {
    const items = deskThreadItems(c.rows, events, { end: c.end });
    const more = c.end ? '' : `<button type="button" class="btn link chat-more" data-ms="more" ${c.loading ? 'disabled' : ''}>${t(c.loading ? 'site.chat.loading' : 'site.chat.earlier')}</button>`;
    body = `${more}${items.map(it => it.type === 'day' ? `<h3 class="day">${esc(it.label)}</h3>` : it.type === 'msg' ? deskBubbleHtml(it.m) : deskEventHtml(it, id, name)).join('')}
      ${c.rows.length ? '' : `<p class="chat-empty">${t('site.chat.emptyThread', { name: esc(name) })}</p>`}`;
  }
  const draft = ms.drafts[id] || '', cnt = deskChatCount(draft);
  const off = ms.pushOff?.has(id);
  return `<section class="chat${inFiche ? ' in-fiche' : ''}" aria-label="${esc(t('site.chat.convWith', { name }))}">
    <div class="chat-h">${deskAvatar(name)}<div class="grow"><b>${esc(name)}</b><div class="t2">${esc(row.phase?.text || t('site.chat.student'))}</div></div>
      ${inFiche ? '' : `<a class="btn link" href="#/eleve/${encodeURIComponent(id)}">${t('site.chat.profile')}</a>`}
      <button type="button" class="btn link" data-ms="report">${t('social.report')}</button></div>
    <div class="chat-b" id="chat-b" data-keep-scroll="${esc(id)}" role="log" aria-live="polite" aria-relevant="additions" tabindex="0" aria-label="${esc(t('site.chat.messagesWith', { name }))}">
      <p class="chat-intro">${t('site.chat.intro', { name: esc(name) })}</p>${body}</div>
    ${off ? `<p class="chat-off"><span class="grow">${esc(t('site.chat.pushOff', { name }))}</span>
      <button type="button" class="btn link" data-ms="nudge">${esc(t('site.chat.nudge', { name }))}</button></p>` : ''}
    <div class="chat-in"><label class="sr" for="chat-in">${esc(t('site.chat.messageTo', { name }))}</label>
      <textarea id="chat-in" data-key="${esc(id)}" rows="1" placeholder="${esc(t('site.chat.writeTo', { name }))}" autocomplete="off" aria-describedby="chat-count chat-help"${cnt.over ? ' aria-invalid="true"' : ''}>${esc(draft)}</textarea>
      <button type="button" class="send" data-ms="send" aria-label="${t('site.chat.send')}" ${c.sending || chatProblem(draft) ? 'disabled' : ''}>${deskIcon('send')}</button></div>
    ${ms.failed?.id === id ? `<p class="chat-fail" role="alert"><span class="grow">${esc(deskChatFailText(ms.failed.kind))}</span><button type="button" class="btn link" data-ms="send" ${c.sending ? 'disabled' : ''}>${t('common.retry')}</button></p>` : ''}
    <p class="chat-cnt${cnt.over ? ' over' : ''}" id="chat-count" aria-live="polite">${esc(cnt.text)}</p>
    <p class="sr" id="chat-help">${t('site.chat.help')}</p>
  </section>`;
}

function deskBriefHtml(id) {
  const row = deskChatRow(id);
  if (!row) return '';
  const now = Date.now(), base = `#/eleve/${encodeURIComponent(id)}`;
  const last = row.st.last_session;
  const ck = deskCkHistory(ms.extra[id]?.checkins || []).answered[0] || null;
  const link = (href, icon, text) => `<li><a class="row" href="${href}">${deskIcon(icon, 'sm')}<span class="grow">${esc(text)}</span><span class="chev">${deskIcon('chevron', 'sm')}</span></a></li>`;
  return `<section class="gblock" aria-labelledby="h-brief"><h2 class="gh" id="h-brief">${esc(t('site.chat.brief', { name: row.name }))}</h2><ul class="group" aria-labelledby="h-brief">
      <li><div class="row"><span class="grow">${t('site.chat.lastSession')}<span class="t2 blk">${last ? esc(`${sessionLabelShown(last.category, last.label)} · ${deskAgo(last.done_at, now)}`) : t('site.chat.noSession')}</span></span></div></li>
      <li><div class="row"><span class="grow">${t('site.chat.sessions')}<span class="t2 blk">${esc(t('site.chat.sessions7', { n: row.n7 || 0 }))}</span></span></div></li>
      <li><div class="row"><span class="grow">${t('site.chat.checkin')}<span class="t2 blk">${ck ? esc(`${deskCkTitle(ck, now).title} · ${t(ck.review?.sent ? 'site.chat.ckAnswered' : 'site.chat.ckToAnswer')}`) : t('site.chat.noCheckin')}</span></span>${ck?.review?.sent ? `<span class="green">${deskIcon('check', 'sm')}</span>` : ''}</div></li>
      <li><div class="row"><span class="grow">${t('site.chat.diet')}<span class="t2 blk">${row.dietShared ? esc(t('site.chat.dietDays', { n: row.dietOk7 ?? 0 })) : t('site.chat.dietOff')}</span></span></div></li>
    </ul></section>
    <section class="gblock" aria-labelledby="h-open"><h2 class="gh" id="h-open">${t('site.chat.open')}</h2><ul class="group" aria-labelledby="h-open">
      ${ck ? link(`${base}/bilans/${encodeURIComponent(ck.id)}`, 'checkins', t('site.chat.ckLink', { title: deskCkTitle(ck, now).title })) : link(`${base}/bilans`, 'checkins', t('site.chat.checkins'))}
      ${link(`${base}/programme`, 'programmes', t('site.chat.programme'))}${link(`${base}/nutrition`, 'diet', t('site.chat.nutrition'))}${link(base, 'calendar', t('site.chat.weeks'))}
    </ul><div class="gfoot">${t('site.chat.textOnly')}</div></section>`;
}

// Écran #/messages[/<élève>]
function deskMessagesHtml(route) {
  const id = route.id && deskChatRow(route.id) ? route.id : null;
  const thread = id ? deskThreadHtml(id) : `<section class="chat"><div class="empty">${t(route.id ? 'site.chat.gone' : 'site.chat.pick')}</div></section>`;
  return `<div class="crumb msg-back${id ? ' on' : ''}"><a href="#/messages">${deskIcon('back', 'xs')}${t('site.chat.title')}</a></div>
    <div class="msg-page${id ? ' has-sel' : ''}"><div class="msg-list">${deskChatListHtml(id)}</div>${thread}${id ? `<aside class="msg-side" aria-label="${t('site.chat.briefAria')}">${deskBriefHtml(id)}</aside>` : ''}</div>`;
}
// Onglet Messages de la fiche
function deskStudentMessagesHtml(id) {
  return `<div class="cols msgc">${deskThreadHtml(id, { inFiche: true })}<aside class="side-panel msg-brief" aria-label="${t('site.chat.briefAria')}">${deskBriefHtml(id)}</aside></div>`;
}

// ── Gestes ──────────────────────────────────────────────────

// Envoi refusé (limite de 60 messages par heure, réseau) : le message reste dans le champ, « Réessayer » sous le champ
const deskChatFailText = kind => kind === 'rate_limited' ? t('site.chat.failRate') : t('site.chat.fail', { error: coachErrorText(kind) });
// « 12 sur 1000 caractères. » sous le commentaire d'une séance (nombres en texte : « 1000 », comme avant)
const deskNoteCountText = len => `${t('site.chat.count', { n: String(len), max: String(COACH_NOTE_MAX) })}.`;
async function deskChatSend(id) {
  const el = document.getElementById('chat-in');
  const text = el ? el.value : ms.drafts[id] || '';
  if (chatProblem(text)) { if (chatProblem(text) === 'too_long') deskToast(coachErrorText('too_long')); return; }
  ms.drafts[id] = text;
  const r = await chatSend(id, text, deskChatOpts);
  if (!r.ok) {
    if (r.kind === 'signed_out') return deskEndSession();
    if (r.kind !== 'busy') ms.failed = { id, kind: r.kind };
    deskRender();
    return;
  }
  ms.failed = null;
  const now = document.getElementById('chat-in')?.value ?? text;
  ms.drafts[id] = now.startsWith(text) ? now.slice(text.length) : now === text ? '' : now;
  ms.stick = true;
  deskAnnounce(t('site.chat.sent'));
  deskRender();
  document.getElementById('chat-in')?.focus();
  // Relu tout de suite : un message de l'élève arrivé juste avant le mien s'affiche sans attendre
  const p = await chatPoll(id, deskChatOpts);
  if (p.ok && p.theirs) await chatMarkRead(id, { force: true, ...deskChatOpts });
  deskChatSetThreads(chat.threads);
  deskRender();
}

async function deskNoteSave(id, del = false) {
  const n = ms.note;
  if (!n || ms.noteBusy) return;
  const text = del ? '' : String(n.text).trim();
  if (text.length > COACH_NOTE_MAX) { deskToast(coachErrorText('too_long')); return; }
  ms.noteBusy = true; deskRender();
  const r = await deskRpc('coach_set_note', { student: id, session_id: n.sid, text });
  ms.noteBusy = false;
  if (!r.ok) { if (r.kind === 'signed_out') return deskEndSession(); deskToast(coachErrorText(r.kind)); deskRender(); return; }
  const row = ms.extra[id]?.sessions.find(s => s.id === n.sid);
  if (row) row.note = text;
  ms.note = null;
  deskRender();
  deskToast(t(text ? 'site.chat.commentSent' : 'site.chat.commentDeleted'));
  document.querySelector(`[data-sid="${CSS.escape(n.sid)}"]`)?.focus();
}

async function deskChatReport(id) {
  const row = deskChatRow(id);
  if (!row) return;
  const reason = await deskChoose({ title: t('social.reportName', { name: row.name }),
    text: t('site.chat.reportWhy', { name: row.name }),
    options: REPORT_REASONS.map(x => [x.reason, x.label]), ok: t('social.report'), danger: true });
  if (!reason) return;
  const r = await chatReport(id, reason, { ...deskChatOpts, reportAlert: deskReportAlert });
  if (!r.ok) { deskToast(r.kind === 'report_rate' ? t('site.chat.reportRate') : coachErrorText(r.kind)); return; }
  await deskConfirm({ title: t('social.reportSent'), text: t('site.chat.reportSentText'), ok: t('common.ok'), cancel: false });
}
// Alerte par e-mail d'un signalement enregistré (fonction Edge report, comme socialReportAlert de l'app)
async function deskReportAlert(reportId) {
  try { const { data, error } = await deskClient().functions.invoke('report', { body: { report_id: reportId } }); return !error && data?.ok === true; }
  catch { return false; }
}

// Notifications coupées chez l'élève : un mot à coller dans un SMS ou une autre messagerie, pour qu'il ouvre l'app
// (2e tour des juges du 27/11 : « un coach à distance ne peut toujours pas prévenir son élève »)
function deskChatNudgeText() { return t('site.chat.nudgeText'); }
async function deskChatNudge(id) {
  const name = deskChatRow(id)?.name || t('site.chat.yourStudent');
  try { await navigator.clipboard.writeText(deskChatNudgeText()); deskToast(t('site.chat.nudgeCopied', { name })); }
  catch { deskToast(t('site.chat.nudgeFail', { name, text: deskChatNudgeText() })); }
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-ms]');
  if (!el) return;
  const id = deskChatKey();
  if (!id) return;
  const a = el.dataset.ms;
  if (a === 'send') deskChatSend(id);
  else if (a === 'more') { chatLoad(id, { more: true, ...deskChatOpts }).then(() => deskRender()); deskRender(); }
  else if (a === 'retry') { chatLoad(id, deskChatOpts).then(() => deskRender()); }
  else if (a === 'report') deskChatReport(id);
  else if (a === 'nudge') deskChatNudge(id);
  else if (a === 'note-open') {
    const row = ms.extra[id]?.sessions.find(s => s.id === el.dataset.sid);
    ms.note = { sid: el.dataset.sid, text: row?.note || '' };
    deskRender();
    document.getElementById('note-in')?.focus();
  } else if (a === 'note-cancel') { const sid = ms.note?.sid; ms.note = null; deskRender(); if (sid) document.querySelector(`[data-sid="${CSS.escape(sid)}"]`)?.focus(); }
  else if (a === 'note-save') deskNoteSave(id);
  else if (a === 'note-del') deskNoteSave(id, true);
});
document.addEventListener('input', e => {
  const tg = e.target;
  if (tg.id === 'mq') { ms.q = tg.value.slice(0, SEARCH_MAX); deskRender(); return; }
  if (tg.id === 'note-in' && ms.note) {
    ms.note.text = tg.value.slice(0, COACH_NOTE_MAX);
    const c = document.getElementById('note-count');
    if (c) c.textContent = deskNoteCountText(Array.from(ms.note.text).length);
    return;
  }
  if (tg.id !== 'chat-in') return;
  ms.drafts[tg.dataset.key] = tg.value;
  const cnt = deskChatCount(tg.value), el = document.getElementById('chat-count'), send = document.querySelector('[data-ms="send"]');
  if (el) { el.textContent = cnt.text; el.classList.toggle('over', cnt.over); }
  if (cnt.over) tg.setAttribute('aria-invalid', 'true'); else tg.removeAttribute('aria-invalid');
  if (send) send.disabled = chatConv(tg.dataset.key).sending || !!chatProblem(tg.value);
});
// Entrée envoie ; Maj + Entrée passe à la ligne (et jamais pendant une composition : accents, saisie asiatique)
document.addEventListener('keydown', e => {
  if (e.target.id !== 'chat-in' || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.altKey) return;
  e.preventDefault();
  deskChatSend(e.target.dataset.key);
});
// Un changement de js/data/coach-chat.js (envoi, page reçue) : l'écran se redessine une fois par image
let deskChatFrame = 0;
onCoachChange(() => {
  if (!deskChatKey() || deskChatFrame) return;
  deskChatFrame = requestAnimationFrame(() => { deskChatFrame = 0; deskRender(); });
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && desk.user && (deskRoute().name === 'messages' || deskChatKey())) deskChatTick({ now: true }); });
