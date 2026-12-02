// ═══════════════════════════════════════════════════════════
//  Pages juridiques publiques (site mdlf.app, dossier web-public/ publié par la CI) : une seule liste
//  d'adresses pour toute l'app. Les pages elles-mêmes sont à la racine du dépôt (privacy.html,
//  mentions-legales.html, cgu.html, cgv.html, avec legal.css) ; contenu et emplacements à compléter :
//  docs/JURIDIQUE.md. Ouvertes dans Safari (window.open, _blank), jamais dans l'app.
//  Chaque page a sa traduction anglaise dans la même page, après le français (ancre #en ; chaque ancre X du
//  français a son pendant X-en, vérifié par tests/unit/juridique.mjs). App en anglais (LANG, js/core/i18n.js) :
//  LEGAL_URLS donne les adresses anglaises.
// ═══════════════════════════════════════════════════════════
'use strict';

const LEGAL_SITE = 'https://mdlf.app';
const LEGAL_URLS_FR = Object.freeze({
  privacy:    `${LEGAL_SITE}/privacy.html`,
  newsletter: `${LEGAL_SITE}/privacy.html#newsletter`,
  nutrition:  `${LEGAL_SITE}/privacy.html#nutrition`,
  coachShare: `${LEGAL_SITE}/privacy.html#partage-coach`,
  mentions:   `${LEGAL_SITE}/mentions-legales.html`,
  terms:      `${LEGAL_SITE}/cgu.html`,
  sales:      `${LEGAL_SITE}/cgv.html`,
  refund:     `${LEGAL_SITE}/cgv.html#remboursement`,
});

// Adresse de la traduction anglaise : page.html → page.html#en, page.html#X → page.html#X-en
function legalUrlEn(url) {
  const [page, anchor] = url.split('#');
  return `${page}#${anchor ? `${anchor}-en` : 'en'}`;
}
const LEGAL_URLS_EN = Object.freeze(Object.fromEntries(Object.entries(LEGAL_URLS_FR).map(([k, u]) => [k, legalUrlEn(u)])));
// LANG absent (script lu seul, scripts/check-legal-online.mjs) : français
const LEGAL_URLS = typeof LANG !== 'undefined' && LANG === 'en' ? LEGAL_URLS_EN : LEGAL_URLS_FR;
