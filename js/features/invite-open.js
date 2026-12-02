// ═══════════════════════════════════════════════════════════
//  Liens d'invitation reçus (lien universel https://mdlf.app/c|p|r/…, docs/PARRAINAGE.md « Liens d'invitation et
//  QR codes ») : forme vérifiée par js/data/invite-links.js, puis le parcours habituel, la valeur déjà remplie.
//
//  - coach  : Rejoindre (pseudo, âge, aperçu, « Accepter ») : coachJoinFromLink (js/features/coach-ui.js) ;
//  - friend : onglet Social, pseudo cherché ; « Suivre » reste un toucher : socialFindFromLink (social-ui.js) ;
//  - referral : Réglages › Compte › « Code d'un coach ou d'un ami », code prérempli, « Valider » reste un toucher.
//  Rien ne se fait sans un geste : un lien ouvre un écran, il n'adhère, ne suit ni ne parraine jamais seul.
//  Sans compte : le lien est gardé le temps de la session (en mémoire), « Se connecter » est proposé, et il reprend
//  dès que le compte est là (onAccountChange). Écouteur posé au démarrage par js/app/init.js (Native.onLinkOpen).
// ═══════════════════════════════════════════════════════════
'use strict';

let invitePending = null;   // { kind, value } reçu sans compte, repris à la connexion
let inviteRunning = false;

const INVITE_SIGNIN_TEXT = {
  coach: () => `Connecte-toi pour rejoindre ${coachWord('ce')}. Ton invitation t'attend.`,
  friend: () => 'Connecte-toi pour ajouter cet ami dans Social.',
  referral: () => 'Connecte-toi pour saisir ce code de parrainage.',
};

// Lien reçu : true s'il est une invitation (traitée ou gardée), false sinon (ignoré)
function openInviteLink(url) {
  const inv = parseInviteLink(url);
  if (!inv) return false;
  invitePending = inv;
  inviteRun(true);
  return true;
}

async function inviteRun(fromLink = false) {
  const inv = invitePending;
  if (!inv || inviteRunning) return;
  // Lancement à froid par le lien : la session du Trousseau n'est pas encore relue (account.ready), 5 s au plus
  if (fromLink && !account.ready && accountAvailable()) await inviteAccountReady();
  if (invitePending !== inv) return;
  if (!account.user) {
    // Bienvenue, questions ou connexion déjà à l'écran : le lien attend la fin, sans rien ouvrir par-dessus
    if (!fromLink || document.querySelector('.auth, .onb')) return;
    const go = await dialog({ title: 'Invitation reçue', message: INVITE_SIGNIN_TEXT[inv.kind](),
      actions: [{ label: 'Plus tard', style: 'cancel' }, { label: 'Se connecter', value: true, style: 'preferred' }] });
    if (go === true && !account.user) openAuthFlow();
    return;
  }
  invitePending = null;
  inviteRunning = true;
  try {
    if (inv.kind === 'coach') await coachJoinFromLink(inv.value);
    else if (inv.kind === 'friend') socialFindFromLink(inv.value);
    else if (inv.kind === 'referral') openAuthFlow({ step: 'referral', mode: 'referral', referralCode: inv.value });
  } finally {
    inviteRunning = false;
  }
}

function inviteAccountReady(ms = 5000) {
  return new Promise(resolve => {
    const t = setTimeout(resolve, ms);
    onAccountChange(() => { if (account.ready) { clearTimeout(t); resolve(); } });
  });
}

// Compte arrivé (connexion, ou session relue au démarrage) : le lien gardé reprend
onAccountChange(() => { if (invitePending && account.user) setTimeout(() => inviteRun(), 0); });
