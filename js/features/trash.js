// ═══════════════════════════════════════════════════════════
//  Réglages › Supprimés récemment : restaurer ou effacer pour de bon
// ═══════════════════════════════════════════════════════════
'use strict';

// Données et règles : js/data/trash.js. Comme « Supprimés récemment » de Photos :
// une séance y reste TRASH_DAYS jours, un programme jusqu'à ce qu'il soit restauré.

function trashCount() {
  return (data.trash || []).length + archivedProgrammes().length;
}

function trashSessionCell(item) {
  const h    = item.entry;
  const meta = sessionMeta(h.category, entryProg(h));
  const left = trashDaysLeft(item);
  return `
    <div class="hrow">
      <button class="hcell" data-action="trash-session" data-id="${esc(h.id)}">
        <span class="hcell__dot" style="background:${meta.color}"></span>
        <span class="hcell__body">
          <span class="hcell__top"><span class="hcell__title">${meta.label}</span><span class="hcell__date">${fmtDate(h.date)}</span></span>
          <span class="hcell__sub">${t('trash.deletedAgo', { ago: agoText(item.deletedAt), left: t('common.days', { n: String(left) }) })}</span>
        </span>
        ${icon('chevron.right', 16)}
      </button>
    </div>`;
}

function trashProgrammeCell([id, p]) {
  const n = (data.history || []).filter(h => h.programme === id).length;
  return `
    <button class="cell cell--nav" data-action="trash-programme" data-id="${esc(id)}">
      <span class="cell__body">
        <span class="cell__title">${esc(p.name)}</span>
        <span class="cell__sub">${n ? t('trash.inHistory', { n: String(n) }) : t('trash.noSessionDone')}</span>
      </span>
      <span class="cell__value">${t('trash.restore')}</span>
    </button>`;
}

function renderTrash() {
  const sessions = data.trash || [];
  const progs    = archivedProgrammes();
  const body = !sessions.length && !progs.length
    ? `<div class="empty-note">${t('trash.emptyTitle')}<br>${t('trash.emptyText')}</div>`
    : `${progs.length ? `
        <div class="group-title">${t('trash.programmes')}</div>
        <div class="group">${progs.map(trashProgrammeCell).join('')}</div>
        <div class="group-foot">${t('trash.programmesFoot')}</div>` : ''}
      ${sessions.length ? `
        <div class="group-title">${t('trash.sessions')}</div>
        <div class="group">${sessions.map(trashSessionCell).join('')}</div>
        <div class="group-foot">${t('trash.sessionsFoot', { days: String(TRASH_DAYS) })}</div>
        <div class="group group--gap">
          <button class="cell cell--destructive" data-action="trash-empty">${t('trash.deleteSessions', { n: String(sessions.length) })}</button>
        </div>` : ''}`;
  return `
    <div class="view trash-view view--grouped">
      ${navBar({ title: t('trash.title') })}
      <div class="scr">${body}</div>
    </div>`;
}

registerActions({
  'go-trash': () => navigate('trash'),
  'trash-session': async (e, el) => {
    const item = (data.trash || []).find(x => x.entry.id === el.dataset.id);
    if (!item) return;
    const meta = sessionMeta(item.entry.category, entryProg(item.entry));
    const choice = await dialog({ type: 'sheet', title: t('trash.sessionOf', { label: meta.label, date: fmtDate(item.entry.date) }), actions: [
      { label: t('trash.restoreToHistory'), value: 'restore', style: 'preferred' },
      { label: t('trash.deleteForever'), value: 'purge', style: 'destructive' },
      { label: t('common.cancel'), style: 'cancel' },
    ] });
    if (choice === 'restore') {
      restoreFromTrash(item.entry.id);
      historyChanged();
      render(); showToast(t('trash.sessionRestored'));
    } else if (choice === 'purge') {
      if (!(await confirmSheet(t('trash.deleteForeverQ'), t('trash.cannotRestore'), t('common.delete')))) return;
      purgeFromTrash(item.entry.id);
      save(); render(); showToast(t('trash.sessionDeleted'));
    }
  },
  'trash-programme': async (e, el) => {
    const up = data.userProgrammes?.[el.dataset.id];
    if (!up?.archived) return;
    if (!(await confirmSheet(t('trash.restoreProgQ', { name: up.name }), t('trash.restoreProgMsg'), t('trash.restore'), false))) return;
    restoreProgramme(el.dataset.id);
    save(); render(); showToast(t('trash.programmeRestored'));
  },
  'trash-empty': async () => {
    const n = (data.trash || []).length;
    if (!n) return;
    if (!(await confirmSheet(t('trash.emptyQ', { n: String(n) }), t('trash.emptyMsg', { n: String(n) }), t('trash.deleteAll')))) return;
    emptyTrash();
    save(); render(); showToast(t('trash.emptied'));
  },
});
