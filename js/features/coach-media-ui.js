// ═══════════════════════════════════════════════════════════
//  Vidéos et vocaux de bilan, côté coach dans l'app (iPhone et iPad hors mode grand écran ; docs/BILANS_MEDIA.md).
//  Données : js/data/checkin-media.js ; clé et session : celles des photos de bilan (js/data/coach-photos.js).
//
//  - Fiche de l'élève, groupe Bilan : « Vidéos et vocaux » (`coach-media:UID`), sous les photos de bilan, dès que la
//    réception des photos est activée (même clé).
//  - Ouverture avec Face ID (la session des photos : déjà ouverte, rien à refaire), refermée comme elles : écran quitté,
//    arrière-plan, une minute sans geste (sauf pendant la lecture). Rien n'est déchiffré d'avance : un fichier ne l'est
//    qu'au toucher de « Lire », en mémoire (blob:), libéré à la fermeture.
//  - Lecteur sobre : celui d'iOS, sans téléchargement ni image dans l'image, appui long sans menu. « Supprimer » efface
//    le fichier de chez le coach et du serveur ; l'élève en est prévenu dans son bilan.
//  Tout texte venu du serveur passe par esc(). Rien au pointerdown : actions au clic seulement.
// ═══════════════════════════════════════════════════════════
'use strict';

const ckmUrls = new Map();   // id → URL d'objet du fichier déchiffré, révoquée à la fermeture
let ckmView = { uid: null, phase: 'loading', msg: '', opening: null };

// ── Fiche de l'élève ────────────────────────────────────────

function ckmCoachCellHtml(uid) {
  if (!ckmCoachShown()) return '';
  const f = ckmCoachOf(uid);
  if (!f.loadedAt && !f.loading && !f.error) queueMicrotask(() => ckmCoachLoad(uid));
  const n = f.media.length;
  if (f.loadedAt && !n) return '';   // rien reçu : pas de ligne vide de plus dans la fiche
  const v = f.media.filter(m => m.kind === 'video').length, a = n - v;
  const what = [v ? plural(v, 'vidéo', 'vidéos') : '', a ? plural(a, 'vocal', 'vocaux') : ''].filter(Boolean).join(', ');
  return `
        <div class="group">
          <button class="cell cell--nav" data-action="ckm-coach-open" data-uid="${esc(uid)}">
            ${icon('video', 20)}
            <span class="cell__body"><span class="cell__title">Vidéos et vocaux</span>
              <span class="cell__sub">${n ? esc(what) : 'Ouverture avec Face ID'}</span></span>
            ${icon('chevron.right', 16)}
          </button>
        </div>`;
}

// ── Écran ───────────────────────────────────────────────────

// Nom du bilan s'il est connu de l'app (3 derniers, js/data/coach-checkin-send.js), sinon « Bilan du 28 nov. »
function ckmRequestTitle(uid, requestId, at) {
  const r = (typeof coachCk !== 'undefined' ? coachCk.students[uid]?.list : null)?.find(x => x.id === requestId);
  const day = r?.answeredAt || at;
  return `${r?.name || 'Bilan'}${day ? ` du ${fmtDate(day, 'short')}` : ''}`;
}
function renderCkmCoach(uid) {
  const p = coachStudent(uid);
  const right = ckmView.phase === 'open' ? '<button class="navbar__text" data-action="cph-lock" aria-label="Verrouiller les vidéos et vocaux">Verrouiller</button>' : '';
  const head = navBar({ title: '', right });
  const view = (body, cls = '') => `<div class="view view--grouped coach-media-view ${cls}">${head}<div class="scr">${body}</div></div>`;
  if (!p) return view(`<div class="empty-note">${coach.state ? 'Cette personne ne fait plus partie de tes élèves.' : 'Chargement…'}</div>`);
  const who = esc(personName(p));
  if (!ckmCoachShown()) return view('<div class="empty-note">Les vidéos et vocaux de bilan ne sont pas disponibles ici.</div>');
  if (ckmView.phase !== 'open') {
    const txt = ckmView.phase === 'loading' ? 'Ouverture…' : ckmView.msg || `Ouvre-les avec Face ID ou le code de ton ${phoneName()}.`;
    return view(`
        <div class="pv-center">
          <div class="pv-glyph pv-glyph--sm" aria-hidden="true">${icon('lock', 26)}</div>
          <h1 class="pv-title" id="ckmTitle" tabindex="-1">Vidéos et vocaux ${elide('de', who)}</h1>
          <p class="pv-sub" role="status">${esc(txt)}</p>
          ${ckmView.phase === 'locked' ? `<button class="btn btn--primary pv-cta pv-open" data-action="ckm-coach-unlock">${icon('faceid', 20)}<span>Ouvrir</span></button>` : ''}
        </div>`, 'pv-locked');
  }
  const f = ckmCoachOf(uid);
  const groups = new Map();
  f.media.forEach(m => { if (!groups.has(m.requestId)) groups.set(m.requestId, []); groups.get(m.requestId).push(m); });
  const list = [...groups.entries()].map(([rid, items]) => {
    const sorted = ckmOfRequest(items, rid);
    return `
        <h2 class="group-title coach-title">${esc(ckmRequestTitle(uid, rid, sorted[0]?.sentAt))}</h2>
        <div class="group">${sorted.map(m => {
          const opening = ckmView.opening === m.id;
          return `
          <div class="cell ckm-row">
            <span class="ckm-ico" aria-hidden="true">${icon(m.kind === 'video' ? 'video' : 'mic', 20)}</span>
            <span class="cell__body"><span class="cell__title">${CKM_LABEL[m.kind]} · <span class="num">${ckmClock(m.durationMs)}</span></span>
              ${m.sentAt ? `<span class="cell__sub">Reçu${m.kind === 'video' ? 'e' : ''} le ${esc(fmtDate(m.sentAt, 'short'))}</span>` : ''}</span>
            <button class="ckm-play" data-action="ckm-coach-play" data-id="${esc(m.id)}" ${opening ? 'disabled aria-busy="true"' : ''} aria-label="${m.kind === 'video' ? 'Regarder la vidéo' : 'Écouter le message'} de ${esc(ckmSpoken(m.durationMs))}">${opening ? 'Ouverture…' : m.kind === 'video' ? 'Regarder' : 'Écouter'}</button>
          </div>`; }).join('')}
        </div>`;
  }).join('');
  const foot = `<div class="group-foot">Envoyés par ${who} dans ses bilans, chiffrés pour toi uniquement. ${who} peut les retirer, et ils disparaissent si le suivi s'arrête. Sans son accord écrit, ne les enregistre pas et ne les partage pas.</div>`;
  return view(`
        <h1 class="scr-title" id="ckmTitle" tabindex="-1">Vidéos et vocaux</h1>
        <p class="scr-sub">${who} · verrouillés après 1 min sans action</p>
        ${list || `<div class="empty-note">${f.loading ? 'Chargement…' : `${who} ne t'a pas encore envoyé de vidéo ni de vocal.`}</div>`}
        ${foot}`);
}
function ckmCoachPaint() { if (currentView() === 'coach-media') render(); }

async function ckmCoachEnter() {
  const uid = routeParams(currentRoute())[0];
  ckmView = { uid, phase: cphIsOpen() ? 'open' : 'loading', msg: '', opening: null };
  if (cphCoach.key === undefined) await cphCoachRefresh();
  await ckmCoachLoad(uid);
  if (typeof coachCkStudentLoad === 'function') coachCkStudentLoad(uid);   // noms des derniers bilans (titres)
  if (cphIsOpen()) { ckmView.phase = 'open'; Native.vault.shield(true); ckmCoachPaint(); return; }
  ckmView.phase = 'locked';
  ckmCoachPaint();
  ckmCoachUnlockFlow();
}
// Face ID : la même ouverture que les photos (clé vérifiée, alertes de clé dans l'écran des photos)
async function ckmCoachUnlockFlow() {
  const uid = ckmView.uid;
  if (cphCoach.busy || !uid) return;
  cphCoach.busy = true;
  let r;
  try { r = await cphCoachUnlock(); } catch { r = { ok: false, failed: true }; }
  cphCoach.busy = false;
  if (currentView() !== 'coach-media' || ckmView.uid !== uid) return;
  if (!r.ok) {
    ckmView.phase = 'locked';
    ckmView.msg = r.mismatch || r.missing ? 'La clé de tes photos demande ton attention : ouvre Photos de bilan dans la fiche de ton élève.'
      : r.nopasscode ? `Active un code dans Réglages › Face ID et code.` : r.canceled || r.stale ? '' : 'Ouverture impossible. Réessaie.';
    ckmCoachPaint();
    return;
  }
  haptic('success');
  ckmView.phase = 'open';
  Native.vault.shield(true);
  ckmCoachPaint();
}
function ckmRevoke() { ckmUrls.forEach(u => URL.revokeObjectURL(u)); ckmUrls.clear(); }

// Lecture : déchiffré au toucher, montré dans une feuille, libéré à sa fermeture
async function ckmCoachPlay(id) {
  const uid = ckmView.uid, m = ckmCoachOf(uid).media.find(x => x.id === id);
  if (!m || !cphIsOpen() || ckmView.opening) return;
  let url = ckmUrls.get(id);
  if (!url) {
    ckmView.opening = id;
    ckmCoachPaint();
    const blob = await ckmCoachFetch(uid, m);
    ckmView.opening = null;
    if (!cphIsOpen() || currentView() !== 'coach-media') return;
    if (!blob) { ckmCoachPaint(); showToast('Ce fichier ne s\'ouvre pas sur cet appareil.', { error: true }); return; }
    url = URL.createObjectURL(blob);
    ckmUrls.set(id, url);
    ckmCoachPaint();
  }
  const label = `${CKM_LABEL[m.kind]}, ${ckmSpoken(m.durationMs)}`;
  const player = m.kind === 'video'
    ? `<video class="ckm-player" src="${esc(url)}" controls playsinline preload="metadata" controlslist="nodownload noplaybackrate" disablepictureinpicture disableremoteplayback aria-label="${esc(label)}"></video>`
    : `<audio class="ckm-audio" src="${esc(url)}" controls preload="metadata" controlslist="nodownload" aria-label="${esc(label)}"></audio>`;
  const p = sheet({ title: ckmItemLabel(m), cancel: 'Fermer', confirm: '', body: `
    <div class="ckm-big">${player}</div>
    <button class="btn btn--danger btn--full" data-action="ckm-coach-hide" data-id="${esc(m.id)}">${m.kind === 'video' ? 'Supprimer cette vidéo' : 'Supprimer ce vocal'}</button>
    <p class="mpick__foot">${m.kind === 'video' ? 'Elle est supprimée' : 'Il est supprimé'} de chez toi et du serveur ; ton élève le voit dans son bilan. Contenu inapproprié ? Ouvre vos messages, touche ⋯ puis Signaler.</p>` });
  // Lecture en cours : la session ne se referme pas pour inactivité (une vidéo de 60 s se regarde sans toucher)
  const root = [...document.querySelectorAll('.sheet-root')].pop();
  root?.querySelector('video, audio')?.addEventListener('timeupdate', () => cphTouch());
  await p;
  root?.querySelectorAll('video, audio').forEach(x => { try { x.pause(); x.removeAttribute('src'); x.load(); } catch { /* déjà libéré */ } });
}

function ckmCoachLeave() {
  cphLock('leave');
  ckmRevoke();
  ckmView = { uid: null, phase: 'loading', msg: '', opening: null };
}
SCREENS.set('coach-media', { render: uid => renderCkmCoach(uid), enter: () => { ckmCoachEnter(); }, leave: () => ckmCoachLeave() });

// Session refermée (inactivité, arrière-plan, compte, clé changée) : fichiers libérés, feuilles retirées
onCphLock(reason => {
  document.querySelectorAll('.sheet-root').forEach(el => { if (el.querySelector('.ckm-big')) { el.querySelectorAll('video, audio').forEach(x => { try { x.pause(); } catch { /* rien */ } }); el._close?.('locked'); el.remove(); } });
  ckmRevoke();
  if (reason === 'leave' || currentView() !== 'coach-media') return;
  ckmView = { ...ckmView, phase: 'locked', opening: null, msg: reason === 'idle' ? 'Verrouillés après 1 min sans action.' : '' };
  ckmCoachPaint();
});
document.addEventListener('contextmenu', e => { if (e.target.closest?.('.coach-media-view, .ckm-big')) e.preventDefault(); });
onCkmChange(() => { if (currentView() === 'coach-media' && !document.querySelector('.sheet-root .ckm-big')) render(); });

registerActions({
  'ckm-coach-open': (e, el) => navigate(makeRoute('coach-media', el.dataset.uid)),
  'ckm-coach-unlock': () => { if (ckmView.phase !== 'open') ckmCoachUnlockFlow(); },
  'ckm-coach-play': (e, el) => ckmCoachPlay(el.dataset.id),
  'ckm-coach-hide': async (e, el) => {
    const id = el.dataset.id, uid = ckmView.uid;
    if (!(await confirmSheet('Supprimer ce fichier ?', `Il sera supprimé de ton ${phoneName()} et du serveur. Ton élève le verra dans son bilan et pourra t'en envoyer un autre au prochain.`, 'Supprimer'))) return;
    const r = await ckmCoachHide(uid, id);
    if (!r.ok) { showToast(coachErrorText(r.kind), { error: true }); return; }
    document.querySelectorAll('.sheet-root').forEach(x => { if (x.querySelector('.ckm-big')) x._close?.(null); });
    if (ckmUrls.has(id)) { URL.revokeObjectURL(ckmUrls.get(id)); ckmUrls.delete(id); }
    showToast('Fichier supprimé');
    ckmCoachPaint();
  },
});
