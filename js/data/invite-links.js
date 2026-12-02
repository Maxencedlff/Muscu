// ═══════════════════════════════════════════════════════════
//  Liens d'invitation sur mdlf.app (QR codes partageables, docs/PARRAINAGE.md « Liens d'invitation et QR codes »).
//  Logique pure, sans DOM ni réseau : partagée par l'app et le site du coach.
//
//  - https://mdlf.app/c/<code>   : rejoindre CE coach (code d'invitation de coach_invites : le permanent, ou un code
//                                 de 7 jours). Le code est tiré au hasard par le serveur : il ne dit rien du coach.
//                                 Révoqué ou expiré, coach_preview le refuse (private.coach_check_code) : le lien seul
//                                 ne donne jamais accès à rien.
//  - https://mdlf.app/p/<pseudo> : ajouter un ami (le pseudo, déjà donné par « Inviter un ami » et cherchable dans
//                                 Social ; jamais l'identifiant du compte).
//  - https://mdlf.app/r/<CODE>   : code de parrainage d'un partenaire (« Code d'un coach ou d'un ami »), prérempli.
//  Dans l'app, ces liens arrivent par le lien universel (applinks:mdlf.app, build) ; sans l'app, mdlf.app sert une page
//  qui mène à l'App Store et redonne le code (web-public/lien.html).
// ═══════════════════════════════════════════════════════════
'use strict';

const INVITE_LINK_ORIGIN = 'https://mdlf.app';
const INVITE_LINK_HOSTS = ['mdlf.app', 'www.mdlf.app'];
// Lettre du chemin → sorte d'invitation
const INVITE_LINK_KINDS = { c: 'coach', p: 'friend', r: 'referral' };

// Valeur nettoyée d'une sorte, ou null : mêmes règles que la saisie à la main (code coach, pseudo, code partenaire)
function inviteLinkValue(kind, raw) {
  const v = String(raw ?? '');
  if (v.length > 40) return null;
  if (kind === 'coach') return normalizeCoachCode(v);
  if (kind === 'friend') { const u = v.toLowerCase(); return USERNAME_RE.test(u) ? u : null; }
  if (kind === 'referral') return normalizeReferralCode(v) || null;
  return null;
}

// Lien d'une invitation, ou '' si la valeur n'a pas la bonne forme
function inviteLink(kind, raw) {
  const letter = Object.keys(INVITE_LINK_KINDS).find(k => INVITE_LINK_KINDS[k] === kind);
  const v = letter ? inviteLinkValue(kind, raw) : null;
  return v ? `${INVITE_LINK_ORIGIN}/${letter}/${encodeURIComponent(v)}` : '';
}
const coachInviteLink = code => inviteLink('coach', code);
const friendInviteLink = username => inviteLink('friend', username);

// Lien reçu (lien universel, QR lu) → { kind, value } ; null pour tout autre lien (autre hôte, http, chemin en plus,
// valeur mal formée). Rien n'est deviné : le lien doit avoir exactement la forme écrite par inviteLink
function parseInviteLink(url) {
  let u;
  try { u = new URL(String(url ?? '')); } catch { return null; }
  if (u.protocol !== 'https:' || !INVITE_LINK_HOSTS.includes(u.hostname.toLowerCase()) || u.port || u.username || u.password) return null;
  const m = u.pathname.match(/^\/([cpr])\/([^/]+)\/?$/);
  if (!m) return null;
  let raw;
  try { raw = decodeURIComponent(m[2]); } catch { return null; }
  const kind = INVITE_LINK_KINDS[m[1]], value = inviteLinkValue(kind, raw);
  return value ? { kind, value } : null;
}
