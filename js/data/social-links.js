// ═══════════════════════════════════════════════════════════
//  Réseaux sociaux de MDLF (page « Suivre MDLF », Réglages › Aide) : les liens viennent du serveur
//  (app_config.social_links, lisible sans compte, migration 20261204010000_questions_dev.sql), pour en ajouter sans
//  mise à jour de l'app.
//  - Six réseaux, dans cet ordre ; un réseau sans lien valable n'apparaît pas ; aucun lien : ni page ni ligne.
//  - Un lien n'est gardé que s'il est en https, sur le domaine de son réseau, sans identifiants ni port
//    (socialLinkOk) : une valeur fausse dans app_config ne peut pas envoyer ailleurs.
//  - Dernière liste lue gardée sur l'appareil (réglage public, pas une donnée) : la ligne s'affiche tout de suite,
//    puis la liste est relue au plus une fois par heure.
// ═══════════════════════════════════════════════════════════
'use strict';

// letter : pictogramme maison (une lettre dans un carré neutre), jamais un logo de marque (chartes des réseaux :
// docs/QUESTIONS_DEV.md, « Icônes »)
const SOCIAL_NETWORKS = [
  { key: 'instagram', name: 'Instagram', letter: 'I', hosts: ['instagram.com'] },
  { key: 'tiktok', name: 'TikTok', letter: 'T', hosts: ['tiktok.com'] },
  { key: 'youtube', name: 'YouTube', letter: 'Y', hosts: ['youtube.com', 'youtu.be'] },
  { key: 'facebook', name: 'Facebook', letter: 'F', hosts: ['facebook.com', 'fb.com'] },
  { key: 'x', name: 'X', letter: 'X', hosts: ['x.com', 'twitter.com'] },
  { key: 'reddit', name: 'Reddit', letter: 'R', hosts: ['reddit.com'] },
];
const SOCIAL_LINKS_KEY = 'mdlf_social_links';   // { at, links } : dernière liste lue (réglage public)
const SOCIAL_LINKS_MS = 3600_000;
const SOCIAL_LINK_MAX = 300;
const socialLinks = { list: readSocialLinks(), at: 0, loading: false };

// Adresse acceptée pour ce réseau : https, domaine du réseau (ou un sous-domaine), ni identifiants, ni port
function socialLinkOk(net, url) {
  if (typeof url !== 'string' || !url || url.length > SOCIAL_LINK_MAX) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const h = u.hostname.toLowerCase();
  return net.hosts.some(d => h === d || h.endsWith(`.${d}`));
}
// Valeur de app_config → [{ key, name, letter, url, handle }] dans l'ordre des réseaux ; handle : « @mdlf » lisible
function cleanSocialLinks(raw) {
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return SOCIAL_NETWORKS.filter(n => socialLinkOk(n, v[n.key])).map(n => {
    const path = new URL(v[n.key]).pathname.split('/').filter(Boolean);
    const last = path[path.length - 1] || '';
    const handle = /^@?[\w.-]{1,40}$/.test(last) ? (last.startsWith('@') ? last : `@${last}`) : '';
    return { key: n.key, name: n.name, letter: n.letter, url: v[n.key], handle };
  });
}
function readSocialLinks() {
  try { const c = JSON.parse(localStorage.getItem(SOCIAL_LINKS_KEY)); return Array.isArray(c?.links) ? cleanSocialLinks(Object.fromEntries(c.links.map(l => [l.key, l.url]))) : []; }
  catch { return []; }
}
function socialLinksShown() { return socialLinks.list.length > 0; }

// Relecture (au plus une fois par heure, sauf force) ; une erreur garde la dernière liste. Renvoie true si elle a changé.
async function socialLinksRefresh({ force = false } = {}) {
  if (!sb || socialLinks.loading || (!force && Date.now() - socialLinks.at < SOCIAL_LINKS_MS)) return false;
  socialLinks.loading = true;
  socialLinks.at = Date.now();   // une erreur (hors ligne) n'est pas relancée à chaque rendu
  try {
    const { data: row, error } = await sb.from('app_config').select('value').eq('key', 'social_links').maybeSingle();
    if (error) return false;
    const list = cleanSocialLinks(row?.value);
    if (JSON.stringify(list) === JSON.stringify(socialLinks.list)) return false;
    socialLinks.list = list;
    try { localStorage.setItem(SOCIAL_LINKS_KEY, JSON.stringify({ at: Date.now(), links: list.map(l => ({ key: l.key, url: l.url })) })); } catch { /* facultatif */ }
    return true;
  } catch { return false; }
  finally { socialLinks.loading = false; }
}
