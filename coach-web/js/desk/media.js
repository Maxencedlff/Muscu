// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : vidéo et message vocal d'un bilan, dans l'onglet Bilans (docs/BILANS_MEDIA.md ; logique
//  et déchiffrement : ../js/data/checkin-media.js, partagé avec l'app).
//
//  - Même clé et même ouverture que les photos de bilan (js/desk/photo-device.js) : un ordinateur relié ouvre aussi les
//    vidéos et vocaux, « Afficher » ouvre les deux, « Masquer » referme les deux (onglet caché, 5 minutes sans geste,
//    15 minutes au plus, déconnexion).
//  - Rien n'est déchiffré d'avance : « Lire » déchiffre CE fichier, en mémoire (blob:), lecteur du navigateur sans
//    téléchargement ni image dans l'image ; libéré à la fermeture. La liste (sorte, durée) se lit sans la clé.
//  - Page embarquée dans l'app iPad (cadre isolé, aucun accès à la clé) : la section renvoie à l'app.
// ═══════════════════════════════════════════════════════════
'use strict';

// students : { [uid]: { list, error, loading } } ; urls : Map id → blob: ; opening : id en cours de déchiffrement
const md = { students: {}, urls: new Map(), opening: null };

function deskMdRelease() {
  md.urls.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* déjà libérée */ } });
  md.urls.clear();
  md.opening = null;
}
// Liste relue à chaque ouverture d'un bilan (for : le bilan pour lequel elle a été lue) : un fichier retiré par l'élève
// entre-temps ne reste pas affiché
async function deskMdLoad(uid, reqId) {
  const st = md.students[uid] ||= { list: [], error: null, loading: false, for: null };
  if (st.loading) return;
  st.loading = true;
  st.for = reqId;
  const r = await deskRpc('coach_checkin_media', { student: uid });
  st.loading = false;
  if (!r.ok) { st.error = r.kind; st.list = []; }
  else { st.error = null; st.list = cleanCoachMedia(r.data, uid); }
  if (desk.user) deskRender();
}
const deskMdLabel = m => `${m.kind === 'video' ? 'Vidéo' : 'Message vocal'}, ${ckmSpoken(m.durationMs)}`;

function deskMdRowHtml(m) {
  const url = md.urls.get(m.id);
  const head = `<div class="row md-row">${deskIcon(m.kind === 'video' ? 'video' : 'mic', 'sm')}<span class="grow">${m.kind === 'video' ? 'Vidéo' : 'Message vocal'} · <span class="num">${esc(ckmClock(m.durationMs))}</span></span>
      ${url ? '' : `<button type="button" class="btn tint" data-md="play" data-id="${esc(m.id)}" ${md.opening === m.id ? 'disabled aria-busy="true"' : md.opening ? 'disabled' : ''} aria-label="${esc(`${m.kind === 'video' ? 'Regarder' : 'Écouter'} : ${deskMdLabel(m)}`)}">${md.opening === m.id ? 'Déchiffrement…' : m.kind === 'video' ? 'Regarder' : 'Écouter'}</button>`}</div>`;
  if (!url) return head;
  const player = m.kind === 'video'
    ? `<video class="md-video" id="md-p-${esc(m.id)}" data-keep-node="${esc(url)}" src="${esc(url)}" controls playsinline preload="metadata" controlslist="nodownload noplaybackrate" disablepictureinpicture disableremoteplayback aria-label="${esc(deskMdLabel(m))}"></video>`
    : `<audio class="md-audio" id="md-p-${esc(m.id)}" data-keep-node="${esc(url)}" src="${esc(url)}" controls preload="metadata" controlslist="nodownload" aria-label="${esc(deskMdLabel(m))}"></audio>`;
  return `${head}<div class="md-play">${player}</div>`;
}

// Section de l'onglet Bilans, pour le bilan affiché (cur) ; rien si le bilan n'a ni vidéo ni vocal
function deskMdSectionHtml(uid, cur) {
  if (!cur?.id || !CKM_ID_RE.test(uid || '')) return '';
  const st = md.students[uid];
  if (!st || (st.for !== cur.id && !st.loading)) queueMicrotask(() => deskMdLoad(uid, cur.id));
  if (!st) return '';
  // Serveur sans la fonction ou médias éteints : la section n'existe pas ; autre erreur (réseau) : dite, réessayable
  if (st.error === 'missing' || st.error === 'disabled' || st.error === 'not_found') return '';
  if (st.error) return `<section class="gblock md-sec" aria-labelledby="h-md"><h2 class="gh" id="h-md">Vidéo et vocal</h2><ul class="group pad-s" aria-labelledby="h-md"><li><div class="row" role="alert"><span class="grow">${esc(deskErrorText(st.error))}</span>
      <button type="button" class="btn" data-md="retry">Réessayer</button></div></li></ul></section>`;
  const keyId = ph.session?.keyId || ph.entry?.keyId || null;
  const list = ckmOfRequest(st.list.filter(m => !keyId || m.keyId === keyId), cur.id);
  if (!list.length) return '';
  const n = list.length, what = plural(n, 'fichier joint', 'fichiers joints');
  let body;
  if (deskPhEmbeddedOff() || deskPhHost()) {
    body = `<div class="row ph-intro">${deskIcon('video', 'sm')}<span class="grow">${esc(what)}
      <span class="t2 blk">Vidéo et vocal : ouvre-les dans l'app (Revenir à l'appli › fiche de l'élève), ou sur coach.mdlf.app depuis un ordinateur.</span></span></div>`;
  } else if (ph.entry === undefined) {
    body = '<div class="row"><span class="grow muted">Chargement…</span></div>';
  } else if (!ph.entry) {
    body = `<div class="row ph-intro">${deskIcon('video', 'sm')}<span class="grow">${esc(what)}
      <span class="t2 blk">Chiffrés de bout en bout, comme les photos : relie une fois cet ordinateur à ton iPhone (QR code, 30 secondes).</span></span>
      <button type="button" class="btn tint" data-ph="link">Relier cet ordinateur</button></div>`;
  } else if (!ph.session) {
    body = `<div class="row ph-intro">${deskIcon('video', 'sm')}<span class="grow">${esc(what)}
      <span class="t2 blk">${ph.lockReason === 'idle' ? 'Masqués après 5 minutes sans activité.' : 'Ils ne s\'ouvrent pas d\'eux-mêmes, comme les photos.'}</span></span>
      <button type="button" class="btn tint" data-ph="show" ${ph.opening ? 'disabled aria-busy="true"' : ''}>Afficher</button></div>`;
  } else {
    body = list.map(deskMdRowHtml).join('');
  }
  const foot = ph.session ? '<div class="gfoot">Déchiffrés sur cet ordinateur au moment de les lire, jamais enregistrés. Sans l\'accord écrit de ton élève, ne les enregistre pas et ne les partage pas.</div>' : '';
  return `<section class="gblock md-sec" aria-labelledby="h-md"><h2 class="gh" id="h-md">Vidéo et vocal</h2><ul class="group pad-s" aria-labelledby="h-md">${body.startsWith('<div') ? `<li>${body}</li>` : body}</ul>${foot}</section>`;
}

async function deskMdPlay(id) {
  const uid = deskRoute().id, st = md.students[uid];
  const m = st?.list.find(x => x.id === id);
  if (!m || !ph.session || md.opening) return;
  const session = ph.session;
  md.opening = id;
  deskRender();
  const blob = await ckmFetchWith({ client: deskClient(), session, me: desk.user?.id, uid, m, alive: () => ph.session === session });
  md.opening = null;
  if (!blob || ph.session !== session) { deskRender(); if (!blob) deskToast('Ce fichier ne s\'ouvre pas sur cet ordinateur.'); return; }
  md.urls.set(id, URL.createObjectURL(blob));
  deskRender();
  const p = document.getElementById(`md-p-${id}`);
  p?.focus();
  deskAnnounce(`${deskMdLabel(m)} : prêt à lire`);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-md]');
  if (b?.dataset.md === 'play') deskMdPlay(b.dataset.id);
  else if (b?.dataset.md === 'retry') { const uid = deskRoute().id; delete md.students[uid]; deskRender(); }
});
document.addEventListener('contextmenu', e => { if (e.target.closest?.('.md-play')) e.preventDefault(); });
// Lecture en cours : un geste pour la session des photos (une vidéo se regarde sans toucher la souris)
document.addEventListener('timeupdate', e => { if (e.target.closest?.('.md-play')) deskPhTouch(); }, true);
// Session des photos refermée (masquer, inactivité, onglet caché, déconnexion) : fichiers déchiffrés libérés aussi
{
  const prev = ph.onChange;
  // Déconnexion : la liste des fichiers de chaque élève est oubliée aussi
  ph.onChange = () => { if (!ph.session) { deskMdRelease(); if (ph.lockReason === 'signout') md.students = {}; } prev(); };
}
window.addEventListener('pagehide', () => { deskMdRelease(); md.students = {}; });
// Autre écran ou autre élève : la liste sera relue à la prochaine ouverture du bilan, les fichiers déchiffrés libérés
window.addEventListener('hashchange', () => { deskMdRelease(); md.students = {}; });
