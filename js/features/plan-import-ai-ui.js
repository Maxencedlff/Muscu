// ═══════════════════════════════════════════════════════════
//  Importer un programme : « Lire avec l'aide de l'IA » (docs/IMPORT_IA.md), sur l'écran « Vérifier l'import ».
//  Le moteur gratuit a déjà lu le texte sur le téléphone. Quand il hésite (planAiAdvice, js/data/plan-ai.js), un
//  bouton plein est proposé en haut ; sinon un simple lien neutre en bas. Un toucher ouvre la feuille d'accord, qui
//  montre les lignes qui partent (liste dépliable) : seulement les lignes douteuses (ou tout le texte quand presque
//  rien n'est sûr), pseudos et noms connus retirés, lignes de santé écartées. La photo (quand l'import en vient) est
//  le choix en tête : elle part telle quelle, avec un second accord, réduite à 1600 px, sans rouvrir de sélecteur
//  (copie gardée en mémoire le temps de l'import). Plusieurs photos (10 au plus) : un seul accord pour le lot, qui dit
//  combien partent ; elles partent une par une (le serveur ne lit qu'une image par demande, chacune compte pour une
//  lecture du jour), « Photo 2 sur 4 » avec Annuler, résultats remis dans l'ordre des pages (planAiMergePages). Le
//  résultat revient dans le même écran « Vérifier » ; hors ligne, sans compte, au-delà du quota, après 30 s, sur
//  Annuler ou en panne : un message clair, le résultat du moteur reste (en cours de lot : les photos déjà lues restent,
//  les autres pages gardent la lecture du moteur, et c'est dit).
// ═══════════════════════════════════════════════════════════
'use strict';

// Second accord de la photo (privacy.html la cite mot pour mot) : rien n'y est masqué, Anthropic l'efface sous 30 jours
const PAI_PHOTO_CONSENT = 'La photo part telle quelle à Anthropic pour être lue : rien n\'y est masqué, ni nom ni information de santé. MDLF Training ne la garde pas ; Anthropic l\'efface sous 30 jours.';
// Lot de photos (privacy.html la cite aussi) : combien partent, une par une, chacune comptée dans les lectures du jour
const paiPhotosConsent = n => `Les ${n} photos partent telles quelles à Anthropic pour être lues, une par une : rien n'y est masqué, ni nom ni information de santé. Chacune compte pour une lecture avec l'IA du jour. MDLF Training ne les garde pas ; Anthropic les efface sous 30 jours.`;
const PAI_IMAGE_EDGE = 1600, PAI_IMAGE_MAX = 2_000_000;
const PAI_TIMEOUT_MS = 30_000;   // au-delà : « L'aide de l'IA n'a pas répondu », le résultat du moteur reste
const PAI_KEEP = 'Le résultat du moteur reste.';
const PAI_ERRORS = {
  auth: `Connecte-toi pour utiliser l'aide de l'IA. ${PAI_KEEP}`,
  offline: `Hors ligne : l'aide de l'IA demande Internet. ${PAI_KEEP}`,
  quota_user: `Tu as utilisé tes lectures avec l'IA d'aujourd'hui. ${PAI_KEEP} Réessaie demain.`,
  quota_global: `L'aide de l'IA est en pause pour le moment. ${PAI_KEEP}`,
  ai_off: `L'aide de l'IA est indisponible pour le moment. ${PAI_KEEP}`,
  too_large: `Ce texte est trop long pour l'aide de l'IA. ${PAI_KEEP}`,
  timeout: `L'aide de l'IA n'a pas répondu à temps. ${PAI_KEEP}`,
  failed: `L'aide de l'IA n'a pas pu lire ce programme. ${PAI_KEEP}`,
};
// Quota du jour lu dans la réponse du serveur (limit), jamais écrit en dur
const paiErrorText = r => (r.kind === 'quota_user' && Number.isInteger(r.limit) && r.limit > 0
  ? `Tu as utilisé tes ${r.limit} lectures avec l'IA d'aujourd'hui. ${PAI_KEEP} Réessaie demain.` : PAI_ERRORS[r.kind] || PAI_ERRORS.failed);
// Lot de photos arrêté en route (quota, pause, délai, Annuler…) : ce qui est gardé, dit en clair
const PAI_STOP = { quota_user: 'tes lectures avec l\'IA du jour sont utilisées', quota_global: 'l\'aide de l\'IA s\'est mise en pause',
  cancel: 'lecture annulée', timeout: 'l\'aide de l\'IA n\'a pas répondu à temps', offline: 'connexion perdue', auth: 'session expirée' };
function paiPartialText(kind, read, total) {
  const why = PAI_STOP[kind] || 'l\'aide de l\'IA n\'a pas pu lire la suite';
  return `${read} photo${read > 1 ? 's' : ''} sur ${total} lue${read > 1 ? 's' : ''} avec l'aide de l'IA (${why}). Les autres pages gardent la lecture du moteur.`;
}

// Conseil du moteur pour le brouillon affiché (recalculé à chaque rendu : une correction du coach le change)
const pimpAiAdvice = st => (st?.draft ? planAiAdvice(st.draft, { text: st.text }) : { propose: false, mode: null, targets: [], doubtful: 0 });
const pimpAiProposed = st => !st?.ai && pimpAiAdvice(st).propose;
// Photos envoyables : les copies réduites gardées à l'import (PlanReader.pick, une par page) ou le fichier choisi
const pimpPhotoCount = st => (st?.photos || []).filter(p => p.image).length;
const pimpHasPhoto = st => pimpPhotoCount(st) > 0;

function pimpAiHtml(st, where) {
  if (!st?.draft) return '';
  if (st.ai?.busy) {
    const batch = st.ai.total > 1;
    return where === 'top' ? `<div class="group pimp-ai"><div class="cell"><span class="cell__body"><span class="cell__title" role="status" aria-live="polite">Lecture avec l'aide de l'IA…${batch ? ` photo ${Math.min(st.ai.done + 1, st.ai.total)} sur ${st.ai.total}` : ''}</span>
      <span class="cell__sub">Quelques secondes${batch ? ' par photo' : ''}, ${PAI_TIMEOUT_MS / 1000} au plus.</span></span></div>
      <button class="cell cell--action" data-action="pimp-ai-cancel"><span>Annuler</span></button></div>` : '';
  }
  if (st.ai?.done) return where === 'top' ? `<p class="pimp-lead pimp-ai-done" role="status">${esc(pimpAiDoneText(st.ai))}</p>` : '';
  const adv = pimpAiAdvice(st);
  const foot = `${pimpAiWhat(adv)}, après ton accord. Les pseudos sont retirés, les lignes qui parlent de santé ne partent pas.`;
  if (where === 'top' && adv.propose) {
    return `<div class="prog-info__actions pimp-ai">
          <button class="btn btn--primary btn--full" data-action="pimp-ai">Lire avec l'aide de l'IA</button>
        </div>
        <div class="group-foot">Le moteur hésite sur ${plural(adv.doubtful || 1, 'ligne', 'lignes')}. ${esc(foot)}</div>`;
  }
  if (where === 'bottom' && !adv.propose) {
    return `<div class="pimp-ai-more"><button class="pimp-ai-link" data-action="pimp-ai">Lire avec l'aide de l'IA</button></div>`;
  }
  return '';
}

// Fin de la lecture : lignes vraiment changées (mode lines et plan), exercices lus pour une photo (tout est relu)
function pimpAiDoneText(ai) {
  const check = `${plural(ai.items || 0, 'exercice', 'exercices')}, ${(ai.items || 0) > 1 ? 'tous à vérifier' : 'à vérifier'}`;
  if (ai.photo && ai.stop) return `${paiPartialText(ai.stop, ai.read, ai.total)} ${check[0].toUpperCase()}${check.slice(1)}.`;
  if (ai.photo && ai.total > 1) return `${ai.total} photos lues avec l'aide de l'IA : ${check}.`;
  if (ai.photo) return `Photo lue avec l'aide de l'IA : ${check}.`;
  return `Relu avec l'aide de l'IA${ai.changed ? ` : ${plural(ai.changed, 'ligne corrigée', 'lignes corrigées')}` : ', rien à changer'}. Vérifie comme d'habitude.`;
}

// Ce qui part, en clair : « Les 3 lignes douteuses sont envoyées à Anthropic (Claude) pour être lues »
function pimpAiWhat(adv) {
  const n = adv.targets.length;
  if (adv.mode !== 'lines') return 'Le texte lu est envoyé à Anthropic (Claude) pour être lu';
  return n > 1 ? `Les ${n} lignes douteuses sont envoyées à Anthropic (Claude) pour être lues` : 'La ligne douteuse est envoyée à Anthropic (Claude) pour être lue';
}

// Photo réduite (1600 px sur le grand côté, JPEG) en base64 ; null si l'image ne se lit pas. Copie déjà réduite par
// le module natif ({ media_type, data }, PlanReader.pick) : reprise telle quelle
async function pimpAiShrink(file) {
  if (file && typeof file === 'object' && typeof file.data === 'string' && file.media_type === 'image/jpeg') return file.data.length * 3 / 4 <= PAI_IMAGE_MAX ? file.data : null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, PAI_IMAGE_EDGE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    for (const q of [0.85, 0.7, 0.55]) {
      const url = c.toDataURL('image/jpeg', q);
      const data = url.slice(url.indexOf(',') + 1);
      if (data.length * 3 / 4 <= PAI_IMAGE_MAX) return data;
    }
  } catch { /* image illisible */ }
  return null;
}
// Appel de la fonction serveur : { ok, data } ou { ok: false, kind, limit? } (clé de PAI_ERRORS). signal : Annuler ou le
// délai de 30 s ; la réponse qui arrive après est ignorée
async function pimpAiInvoke(body, signal) {
  // Hors ligne d'abord : le compte n'a pas pu se charger pendant la coupure, ce n'est pas une connexion qui manque
  if (navigator.onLine === false) return { ok: false, kind: 'offline' };
  if (typeof sb === 'undefined' || !sb || !account?.user) return { ok: false, kind: 'auth' };
  const stopped = new Promise(resolve => signal?.addEventListener('abort', () => resolve({ stop: true }), { once: true }));
  try {
    const res = await Promise.race([sb.functions.invoke('plan-import-ai', { body, signal }), stopped]);
    if (res?.stop || signal?.aborted) return { ok: false, kind: signal?.reason === 'cancel' ? 'cancel' : 'timeout' };
    const { data, error } = res;
    if (!error) return data?.ok ? { ok: true, data } : { ok: false, kind: 'failed' };
    const status = error.context?.status;
    let info = {};
    try { info = await error.context.json(); } catch { /* corps illisible */ }
    if (!status) return { ok: false, kind: isNetworkError(error) ? 'offline' : 'failed' };
    if (status === 401) return { ok: false, kind: 'auth' };
    if (status === 404) return { ok: false, kind: 'ai_off' };   // fonction pas encore déployée
    if (status === 413) return { ok: false, kind: 'too_large' };
    if (status === 504) return { ok: false, kind: 'timeout' };
    const code = String(info?.error || '');
    return { ok: false, kind: Object.hasOwn(PAI_ERRORS, code) ? code : 'failed', ...(Number.isInteger(info?.limit) ? { limit: info.limit } : {}) };
  } catch (e) {
    if (signal?.aborted) return { ok: false, kind: signal.reason === 'cancel' ? 'cancel' : 'timeout' };
    return { ok: false, kind: isNetworkError(e) ? 'offline' : 'failed' };
  }
}

// Noms à retirer du texte : pseudo de l'élève, pseudo du compte et nom d'affiche du coach (planAiNames)
function pimpAiNames(st) {
  const uid = typeof account !== 'undefined' ? account.user?.id : null;
  return planAiNames([
    st.student ? personName(coachStudent(st.student)) : '',
    typeof account !== 'undefined' ? account.profile?.username : '',
    uid && typeof coachPosterPrefs === 'function' ? coachPosterPrefs(uid)?.name : '',
  ]);
}

async function pimpAskAi() {
  const st = pimp;
  if (!st?.draft || st.ai?.busy) return;
  // Hors ligne avant « Connecte-toi » : pendant une coupure, le compte peut ne pas s'être chargé (scripts bugs du 08/12)
  if (navigator.onLine === false) { showToast(PAI_ERRORS.offline, { error: true }); return; }
  if (typeof account === 'undefined' || !account.user) { await dialog({ title: 'Aide de l\'IA', message: PAI_ERRORS.auth, actions: [{ label: 'OK', style: 'preferred' }] }); return; }
  // Le corps est prêt AVANT l'accord : la feuille montre exactement les lignes qui partent
  const adv = pimpAiAdvice(st);
  const textBody = adv.mode === 'lines' ? planAiLinesBody(st.draft, adv.targets, { names: pimpAiNames(st) }) : planAiPlanBody(st.text, { names: pimpAiNames(st) });
  const sent = planAiSentLines(textBody);
  const n = pimpPhotoCount(st);
  // Accord explicite à CHAQUE envoi (règle 5.1.2(i) d'Apple : données envoyées à une IA tierce) : qui reçoit, quoi.
  // Photos (seulement si l'import en vient) : en tête, là où l'IA aide le plus (docs/IMPORT_IA.md), second accord
  // unique pour le lot, qui dit combien de photos partent
  const textWhat = `${pimpAiWhat(adv)}. Le pseudo de l'élève et le tien sont retirés, et les lignes qui parlent de santé ne partent pas ; évite d'y laisser un nom ou une information de santé.`;
  const photoWhat = n > 1 ? `Photos : les ${n} partent telles quelles, une par une, à Anthropic (Claude).` : 'Photo : elle part telle quelle, à Anthropic (Claude).';
  const v = await dialog({ type: 'sheet', title: 'Lire avec l\'aide de l\'IA',
    message: `${n ? `${photoWhat} Texte : ${textWhat[0].toLowerCase()}${textWhat.slice(1)}` : textWhat} MDLF Training n'en garde rien ; Anthropic l'efface sous 30 jours.`,
    details: sent.length ? { summary: `Voir ${sent.length > 1 ? `les ${sent.length} lignes envoyées` : 'la ligne envoyée'}${n ? ' avec le texte' : ''}`, items: sent } : null,
    actions: [
      ...(n ? [{ label: n > 1 ? `Envoyer les ${n} photos pour une meilleure lecture` : 'Envoyer la photo pour une meilleure lecture', value: 'photo', style: 'preferred',
        sub: n > 1 ? `Une lecture avec l'IA par photo ; un second accord est demandé` : 'Un second accord est demandé' }] : []),
      { label: n ? 'Envoyer le texte lu' : 'Envoyer', value: 'text', style: n ? 'default' : 'preferred' },
      { label: 'Annuler', style: 'cancel' }] });
  if (!v || pimp !== st) return;
  if (v === 'photo') { await pimpAskAiPhotos(st, n); return; }
  if (!sent.length) { showToast(PAI_ERRORS.failed, { error: true }); return; }
  const run = { busy: true, ctl: null, done: 0, total: 1 };
  st.ai = run;
  haptic(); render();
  const r = await pimpAiCall(run, textBody);
  if (pimp !== st || st.ai !== run) return;
  if (!r.ok) {
    st.ai = null; render();
    if (r.kind !== 'cancel') showToast(paiErrorText(r), { error: true });
    return;
  }
  let changed = 0, items = 0;
  if (textBody.mode === 'lines') changed = planAiApplyLines(st.draft, adv.targets, r.data.results);
  else {
    const d = planAiAdopt(r.data.draft, planLearnedAliases());
    if (!d || !d.sessions.length) { st.ai = null; render(); showToast(PAI_ERRORS.failed, { error: true }); return; }
    d.cut.text = !!st.draft.cut?.text;
    changed = planAiChanged(st.draft, d) || 0;
    items = d.stats.items;
    st.draft = d;
  }
  st.ai = { done: true, changed, items, photo: false };
  haptic(); render();
}

// Une demande à la fonction serveur, Annuler (run.canceled, bouton de l'état de chargement) ou 30 s sans réponse :
// chaque demande a son propre délai
async function pimpAiCall(run, body) {
  if (run.canceled) return { ok: false, kind: 'cancel' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort('timeout'), PAI_TIMEOUT_MS);
  run.ctl = ctl;
  try { return await pimpAiInvoke(body, ctl.signal); } finally { clearTimeout(timer); run.ctl = null; }
}

// Photos : second accord (un seul pour le lot), puis une demande par photo, dans l'ordre des pages. Une photo pas
// lue par l'IA (pas de copie, arrêt en route) garde la lecture du moteur de sa page ; rien de lu : rien ne change
async function pimpAskAiPhotos(st, n) {
  const ok = await dialog({ title: n > 1 ? `Envoyer les ${n} photos ?` : 'Envoyer la photo ?', message: n > 1 ? paiPhotosConsent(n) : PAI_PHOTO_CONSENT,
    actions: [{ label: 'Annuler', style: 'cancel' }, { label: n > 1 ? `Envoyer les ${n} photos` : 'Envoyer la photo', value: 'yes', style: 'preferred' }] });
  if (ok !== 'yes' || pimp !== st || pimpPhotoCount(st) !== n) return;
  const photos = st.photos;
  const run = { busy: true, ctl: null, done: 0, total: n };
  st.ai = run;
  haptic(); render();
  const learned = planLearnedAliases();
  const send = async photo => {
    const data = await pimpAiShrink(photo.image);
    if (pimp !== st || st.ai !== run) return { ok: false, kind: 'gone' };
    if (!data) return { ok: false, kind: 'illisible' };
    return pimpAiCall(run, { mode: 'image', consent: true, image: { media_type: 'image/jpeg', data } });
  };
  const b = await planAiPhotoBatch(photos, send, { learned, onRead: k => { run.done = k; if (k < n && pimp === st && st.ai === run) render(); } });
  if (pimp !== st || st.ai !== run) return;
  // Rien de lu (première photo en échec) : comme avant, message et lecture du moteur intacte
  if (!b.drafts.some(Boolean)) {
    st.ai = null; render();
    if (b.stop !== 'cancel') showToast(b.stop === 'illisible' ? 'Photo illisible' : b.stop ? paiErrorText({ kind: b.stop, limit: b.limit }) : PAI_ERRORS.failed, { error: true });
    return;
  }
  // Fusion dans l'ordre des pages : la lecture de l'IA quand elle a lu la page, sinon celle du moteur pour cette page
  const merged = planAiPhotosDraft(photos, b.drafts, learned);
  merged.cut.text = !!st.draft.cut?.text;
  st.draft = merged;
  const stop = b.stop === 'illisible' ? 'failed' : b.stop;
  st.ai = { done: true, changed: null, items: b.items, photo: true, read: b.read, total: n, stop };
  haptic(); render();
  if (stop && stop !== 'cancel') showToast(paiPartialText(stop, b.read, n), { error: true });
}

registerActions({
  'pimp-ai-cancel': () => {
    const st = pimp;
    if (!st?.ai?.busy) return;
    // Lot de photos commencé : la demande en cours s'arrête, les photos déjà lues restent (pimpAskAiPhotos)
    st.ai.canceled = true;
    st.ai.ctl?.abort('cancel');
    if (!(st.ai.total > 1 && st.ai.done > 0)) st.ai = null;
    haptic(); render();
  },
});
