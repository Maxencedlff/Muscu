// ═══════════════════════════════════════════════════════════
//  Défi du mois (docs/DEFIS_MOIS.md, logique et serveur dans js/data/defi-mois.js) : carte « Défi du mois » en tête de
//  la section Défis de l'accueil (Rejoindre, Pas ce mois-ci ; rejoint : le cumul du mois), une ligne discrète plus haut
//  sur l'accueil tant qu'on n'a pas choisi, le bilan du mois fini (badge si réussi), et l'écran du défi (defi-mois).
//
//  - Toujours du visuel : le personnage, muscle principal de l'exercice en rouge (img/muscles, la vignette de la
//    Bibliothèque), sur la carte et en tête de l'écran.
//  - Couleurs : l'orange reste aux boutons pleins (Rejoindre, OK) ; la barre du mois en vert (--check-on, comme
//    l'anneau d'un défi), piste grise ; médaille du badge (--medal). Ni flamme, ni confettis.
//  - Un toucher sur iOS : rien au pointerdown ; Rejoindre se désactive le temps de la réponse (un double toucher ne
//    rejoint pas deux fois).
//  - Classement seulement avec le Social activé et utilisable ici (socialEnabled : tranche d'âge comprise).
// ═══════════════════════════════════════════════════════════
'use strict';

let defiMoisBusy = false;        // Rejoindre en cours : un double toucher ne rejoint qu'une fois
let defiMoisBoardBusy = false;   // choix du classement en cours : un second toucher attend la réponse

// Personnage, muscle principal en rouge ; rien pour un exercice sans muscle connu
function defiMoisFigureHtml(exercise, cls) {
  const id = exerciseMuscles({ name: exercise }).primary?.[0];
  return isMuscleId(id) ? `<img class="mgc__img ${cls}" src="img/muscles/${id}.webp" alt="" aria-hidden="true" width="600" height="400" decoding="async">` : '';
}
// Barre du mois : piste grise, part faite en vert
function defiMoisBarHtml(total, goal) {
  const p = Math.max(0, Math.min(1, goal ? total / goal : 0));
  return `<span class="dm-bar" aria-hidden="true"><span class="dm-bar__fill${p >= 1 ? ' dm-bar__fill--done' : ''}" style="width:${(p * 100).toFixed(1)}%"></span></span>`;
}
// Cumul du défi relié (plus frais que celui du serveur), sinon celui du serveur
function defiMoisMine(off) {
  const c = defiMoisLinked(data, off.month);
  return c ? Math.max(defiMoisTotal(c, off.month), 0) : off.myTotal;
}
function defiMoisPaceText(off, total) {
  if (total >= off.goal) return 'Objectif atteint';
  const late = defiMoisBehind(off, total, localISO(), defiMoisLinked(data, off.month)?.start || off.since || undefined);
  return late ? `${defiMoisAmount(late, off.measure)} de retard sur le rythme` : 'Dans les temps';
}
function defiMoisUnit(off) { return off.measure === 'time' ? '' : ' reps'; }

// ── Accueil ─────────────────────────────────────────────────

// Bilan du mois fini (une fois, jusqu'à « OK »)
function defiMoisBilanHtml() {
  const l = defiMoisBilan();
  if (!l || defiMoisSeen(l.month)) return '';
  const badge = l.succeeded ? `<span class="dm-badge">${medalSvg(22)}<span>Badge ${esc(defiMoisName(l.month))}</span></span>` : '';
  return `<div class="dm-card dm-card--bilan" role="group" aria-label="${esc(`Défi de ${defiMoisName(l.month)} terminé`)}">
      <div class="dm-card__top">
        <span class="dm-card__text"><span class="dm-card__kicker">Défi de ${esc(defiMoisName(l.month))} terminé</span>
          <span class="dm-card__title">${esc(l.title)}</span>
          <span class="dm-card__sub num">${esc(defiMoisBilanText(l))}</span>${badge}</span>
        ${defiMoisFigureHtml(l.exercise, 'dm-card__img')}
      </div>
      <div class="dm-card__acts"><button class="btn btn--primary dm-ok" data-action="defi-mois-seen" data-month="${esc(l.month)}">OK</button></div>
    </div>`;
}
// Carte du défi du mois, en tête de la section Défis
function defiMoisCardHtml() {
  const off = defiMoisCurrent(), bilan = defiMoisBilanHtml();
  if (!off || !defiMoisOpen(off)) return bilan;
  const fig = defiMoisFigureHtml(off.exercise, 'dm-card__img');
  if (off.joined) {
    const mine = defiMoisMine(off);
    const who = [defiMoisParticipantsText(off.participants), off.onTimePct !== null ? `${off.onTimePct} % dans les temps` : ''].filter(Boolean).join(' · ');
    return `${bilan}<button class="dm-card dm-card--joined" data-action="defi-mois-open" aria-label="${esc(`Défi du mois, ${off.title} : ${defiMoisAmount(mine, off.measure)} sur ${defiMoisAmount(off.goal, off.measure)}, ${defiMoisPaceText(off, mine)}. ${who}. Ouvrir`)}">
        <span class="dm-card__top" aria-hidden="true">
          <span class="dm-card__text"><span class="dm-card__kicker">Défi du mois</span><span class="dm-card__title">${esc(off.title)}</span>
            <span class="dm-card__val num"><b>${defiMoisAmount(mine, off.measure)}</b> / ${defiMoisAmount(off.goal, off.measure)}${defiMoisUnit(off)}</span>
            ${defiMoisBarHtml(mine, off.goal)}
            <span class="dm-card__sub">${esc(defiMoisPaceText(off, mine))}</span>
            <span class="dm-card__sub num">${esc(who)}</span></span>
          ${fig}${icon('chevron.right', 14)}
        </span></button>`;
  }
  if (defiMoisSkipped(off.month)) {
    return `${bilan}<button class="home-cell dm-cell" data-action="defi-mois-open">
        <span class="home-cell__text"><span class="home-cell__name">Défi du mois</span><span class="home-cell__sub">${esc(off.title)}</span></span>${icon('chevron.right', 14)}</button>`;
  }
  return `${bilan}<div class="dm-card" role="group" aria-labelledby="dmTitle">
      <button class="dm-card__top dm-card__open" data-action="defi-mois-open" aria-label="${esc(`Défi du mois : ${off.title}. ${defiMoisParticipantsText(off.participants)}. Ouvrir`)}">
        <span class="dm-card__text" aria-hidden="true"><span class="dm-card__kicker">Défi du mois</span><span class="dm-card__title" id="dmTitle">${esc(off.title)}</span>
          <span class="dm-card__sub num">${esc(defiMoisParticipantsText(off.participants))}</span></span>
        ${fig}${icon('chevron.right', 14)}</button>
      <div class="dm-card__acts">
        <button class="btn btn--primary dm-join" data-action="defi-mois-join"${defiMoisBusy ? ' disabled' : ''}>Rejoindre</button>
        <button class="btn btn--secondary dm-skip" data-action="defi-mois-skip" data-month="${esc(off.month)}">Pas ce mois-ci</button>
      </div>
    </div>`;
}
// Ligne discrète plus haut sur l'accueil, tant que le défi du mois n'est ni rejoint ni écarté
function defiMoisHomeRowHtml() {
  const off = defiMoisCurrent();
  if (!off || !defiMoisOpen(off) || off.joined || defiMoisSkipped(off.month)) return '';
  return `<div class="home-card dm-row"><button class="home-cell mgc" data-action="defi-mois-open">
      <span class="home-cell__text mgc__text"><span class="home-cell__name">Défi du mois</span><span class="home-cell__sub">${esc(off.title)}</span></span>
      ${defiMoisFigureHtml(off.exercise, 'home-cell__img')}${icon('chevron.right', 14)}</button></div>`;
}

// ── Écran du défi du mois ───────────────────────────────────

function defiMoisBoardHtml(off) {
  if (!socialEnabled()) {
    return `<div class="group-foot">Le classement montre le pseudo de ceux qui l'ont choisi et ont activé le Social.</div>`;
  }
  // Une ligne d'un autre se touche : Signaler ou Bloquer (règle 1.2 d'Apple) ; la mienne non
  const rows = (off.board || []).map(r => {
    const inner = `<span class="dm-rank__n num" aria-hidden="true">${r.rank}</span><span class="dm-rank__av" aria-hidden="true">${esc(r.avatar || r.username.charAt(0).toUpperCase())}</span>
      <span class="cell__body" aria-hidden="true"><span class="cell__title">${esc(r.me ? `${r.username} (toi)` : r.username)}</span></span>
      <span class="cell__value num" aria-hidden="true">${defiMoisAmount(r.total, off.measure)}</span>`;
    const lbl = `${r.rank}${r.rank === 1 ? 'er' : 'e'}, ${r.me ? 'toi' : r.username}, ${defiMoisAmount(r.total, off.measure)}`;
    return r.me ? `<div class="cell dm-rank dm-rank--me" role="listitem" aria-label="${esc(lbl)}">${inner}</div>`
      : `<div role="listitem"><button class="cell dm-rank" data-action="defi-mois-rank" data-user="${esc(r.username)}" aria-label="${esc(`${lbl}. Signaler ou bloquer`)}">${inner}</button></div>`;
  }).join('');
  return `<div class="group-title">Classement</div>
      <div class="group">
        ${rows ? `<div role="list">${rows}</div>` : '<div class="cell"><span class="cell__body"><span class="cell__sub">Personne n\'a encore choisi d\'y apparaître.</span></span></div>'}
        <button class="cell" data-action="defi-mois-board" role="switch" aria-checked="${off.inBoard}"${defiMoisBoardBusy ? ' aria-busy="true"' : ''}>
          <span class="cell__body"><span class="cell__title">Apparaître dans le classement</span><span class="cell__sub">Avec ton pseudo et ton total du mois</span></span>
          ${switchHtml(off.inBoard)}</button>
      </div>`;
}
function renderDefiMois() {
  const off = defiMoisCurrent(), st = defiMois.state;
  if (!off || !defiMoisOpen(off)) {
    return `<div class="view view--grouped">${navBar({ title: 'Défi du mois' })}<div class="scr"><div class="empty-state"><div>Pas de défi en ce moment</div><div class="empty-state__sub">Le prochain s'ouvre le 1er du mois.</div></div></div></div>`;
  }
  const mine = defiMoisMine(off), today = localISO(), link = defiMoisLinked(data, off.month);
  const left = defiDaysBetween(today, defiMoisLast(off.month)) + 1;
  const stat = (lbl, val) => `<div class="cell" role="listitem" aria-label="${esc(`${lbl} : ${val}`)}"><span class="cell__body" aria-hidden="true"><span class="cell__title">${lbl}</span></span><span class="cell__value num" aria-hidden="true">${esc(val)}</span></div>`;
  const rest = Math.max(0, off.goal - mine);
  const mineHtml = off.joined ? `
        <div class="group-title">Toi</div>
        <div class="group dm-me">
          <div class="dm-me__head" role="group" aria-label="${esc(`${defiMoisAmount(mine, off.measure)} sur ${defiMoisAmount(off.goal, off.measure)}, ${defiMoisPaceText(off, mine)}`)}">
            <p class="dm-me__val num" aria-hidden="true"><b>${defiMoisAmount(mine, off.measure)}</b> / ${defiMoisAmount(off.goal, off.measure)}${defiMoisUnit(off)}</p>
            ${defiMoisBarHtml(mine, off.goal)}
            <p class="dm-me__sub" aria-hidden="true">${esc(defiMoisPaceText(off, mine))}</p>
          </div>
          <div role="list">
            ${rest ? stat('Pour finir', `${defiMoisAmount(Math.ceil(rest / left), off.measure)} par jour`) : ''}
            ${stat('Jours restants', String(left))}
            ${off.myRank ? stat('Ton rang', `${off.myRank}${off.myRank === 1 ? 'er' : 'e'} sur ${fmtNum(off.participants)}`) : ''}
          </div>
          ${link ? `<button class="cell cell--nav" data-action="defi-open" data-id="${esc(link.id)}"><span class="cell__body"><span class="cell__title dm-act">Noter dans mon défi</span><span class="cell__sub">${esc(link.name)}, chaque jour</span></span>${icon('chevron.right', 16)}</button>`
            // Déjà un cumul sur le compte : le défi relié arrive avec la synchro (en recréer un ici repartirait de zéro)
            : off.myTotal > 0 ? '<div class="cell"><span class="cell__body"><span class="cell__sub">Ton défi arrive avec la synchro de ton compte.</span></span></div>'
            : '<button class="cell cell--nav" data-action="defi-mois-join"><span class="cell__body"><span class="cell__title dm-act">Noter sur cet appareil</span><span class="cell__sub">Le défi n\'est pas encore ici</span></span>' + icon('chevron.right', 16) + '</button>'}
        </div>` : '';
  const badges = (st?.badges || []).length ? `
        <div class="group-title">Badges</div>
        <div class="group"><div class="dm-badges">${st.badges.slice().reverse().map(m => `<span class="dm-badge">${medalSvg(22)}<span>${esc(`${defiMoisName(m).replace(/^./, x => x.toUpperCase())} ${m.slice(0, 4)}`)}</span></span>`).join('')}</div></div>` : '';
  return `
    <div class="view view--grouped dm-view">
      ${navBar({ title: 'Défi du mois', large: true })}
      <div class="scr">
        <div class="dm-hero">${defiMoisFigureHtml(off.exercise, 'dm-hero__img')}</div>
        <h2 class="dm-view__title">${esc(off.title)}</h2>
        ${off.blurb ? `<p class="dm-view__blurb">${esc(off.blurb)}</p>` : ''}
        <p class="dm-view__dates">${esc(`Du 1er au ${Number(defiMoisLast(off.month).slice(8))} ${defiMoisName(off.month)} · ${off.exercise}`)}</p>
        ${off.joined ? '' : `<div class="dm-view__acts">
          <button class="btn btn--primary btn--full dm-join" data-action="defi-mois-join"${defiMoisBusy ? ' disabled' : ''}>Rejoindre</button>
          ${defiMoisSkipped(off.month) ? '' : `<button class="btn btn--secondary btn--full dm-skip" data-action="defi-mois-skip" data-month="${esc(off.month)}">Pas ce mois-ci</button>`}</div>`}
        ${mineHtml}
        <div class="group-title">Participants</div>
        <div class="group" role="list">
          ${stat('Participants', fmtNum(off.participants))}
          ${off.onTimePct !== null ? stat('Dans les temps', `${off.onTimePct} %`) : ''}
        </div>
        ${off.joined ? defiMoisBoardHtml(off) : ''}
        ${badges}
        <div class="group-foot">Seul ton total du mois part sur ton compte : ni tes jours, ni tes séances, ni Santé. Compté à part : n'entre pas dans Progrès.</div>
      </div>
    </div>`;
}
SCREENS.set('defi-mois', { render: () => renderDefiMois(), mount: () => { defiMoisRefresh(); } });

// ── Actions ─────────────────────────────────────────────────

const DEFI_MOIS_ERROR_TEXT = {
  full: `${DEFI_MAX} défis au plus : arrête-en un pour rejoindre.`,
  closed: 'Ce défi est fermé.',
  offline: 'Pas d\'Internet : réessaie avec du réseau.',
  rate_limited: 'Trop d\'essais : réessaie dans un moment.',
  signed_out: 'Connecte-toi à ton compte pour rejoindre.',
  social_not_enabled: 'Active d\'abord le Social dans l\'onglet Social.',
};
function defiMoisError(kind) { showToast(DEFI_MOIS_ERROR_TEXT[kind] || 'Le serveur ne répond pas : réessaie plus tard.', { error: true }); }

registerActions({
  'defi-mois-open': () => navigate('defi-mois'),
  'defi-mois-join': async () => {
    if (defiMoisBusy) return;
    defiMoisBusy = true; render();
    const r = await defiMoisJoin();
    defiMoisBusy = false;
    if (!r.ok) { render(); defiMoisError(r.kind); return; }
    save(); haptic('success'); render(); defiPlanReminders();
    const off = defiMoisCurrent();
    announce(`Défi du mois rejoint : ${off?.title || ''}`);
  },
  'defi-mois-skip': (e, el) => {
    defiMoisSkip(el.dataset.month);
    haptic(); render();
    showToast('Pas ce mois-ci : il reste dans Défis', { action: 'Annuler', onAction: () => { defiMoisUnskip(el.dataset.month); render(); } });
  },
  'defi-mois-seen': (e, el) => { defiMoisMarkSeen(el.dataset.month); haptic(); render(); },
  // L'interrupteur bascule tout de suite ; il revient si le serveur refuse
  'defi-mois-board': async () => {
    const off = defiMoisCurrent();
    if (!off || defiMoisBoardBusy) return;
    const on = !off.inBoard;
    defiMoisBoardBusy = true; off.inBoard = on; haptic(); render();
    const r = await defiMoisSetBoard(on);
    defiMoisBoardBusy = false;
    if (!r.ok) { off.inBoard = !on; defiMoisError(r.kind); }
    render();
  },
  'defi-mois-rank': async (e, el) => {
    const name = el.dataset.user;
    const v = await dialog({ type: 'sheet', title: name, actions: [{ label: 'Signaler', value: 'report' }, { label: 'Bloquer', value: 'block', style: 'destructive' }, { label: 'Annuler', style: 'cancel' }] });
    if (v === 'report') {
      const reason = await dialog({ type: 'sheet', title: `Signaler ${name}`, message: `Pourquoi ? ${name} ne saura pas que c'est toi.`,
        actions: [...REPORT_REASONS.map(x => ({ label: x.label, value: x.reason })), { label: 'Annuler', style: 'cancel' }] });
      if (!reason) return;
      const r = await defiMoisReport(name, reason);
      if (!r.ok) { defiMoisError(r.kind); return; }
      haptic(); showToast('Signalement envoyé');
    } else if (v === 'block') {
      const ok = await dialog({ title: `Bloquer ${name} ?`, message: 'Vous ne vous verrez plus, ni ici ni dans le Social. Il n\'en est pas prévenu.',
        actions: [{ label: 'Bloquer', value: true, style: 'destructive' }, { label: 'Annuler', style: 'cancel' }] });
      if (ok !== true) return;
      const r = await defiMoisBlock(name);
      if (!r.ok) { defiMoisError(r.kind); return; }
      haptic(); render(); showToast(`${name} bloqué`);
    }
  },
});
onDefiMoisChange(() => { if (['dashboard', 'defi-mois'].includes(currentView())) render(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') defiMoisRefresh(); });
