// ═══════════════════════════════════════════════════════════
//  Langue de l'app : français (langue de référence) ou anglais (docs/ANGLAIS.md)
//
//  - Langue choisie par l'appareil : anglais si la première langue du téléphone est l'anglais, français sinon.
//    Dans l'app iOS, la coquille pose window.MDLF_LOCALE (Locale.preferredLanguages, MainViewController.swift)
//    avant tout script : la vue web d'une app déclarée en français seul peut répondre « fr » à navigator.language.
//    Ailleurs (navigateur, ancienne coquille) : navigator.languages, puis navigator.language.
//  - Réglages › Apparence › Langue : Automatique, Français ou English (langPref, gardé sur l'appareil seulement,
//    comme le thème). Changer de langue recharge l'app : les textes calculés au chargement (noms des muscles,
//    listes) sont relus dans la nouvelle langue.
//  - Une page peut fixer sa langue (<html data-lang-lock>) : le mode grand écran de l'iPad y pose celle de l'app
//    (message de session, coach-embed/bridge-start.js).
//  - Dictionnaires : js/core/lang/fr/*.js et js/core/lang/en/*.js, un fichier par domaine, mêmes clés (test
//    tests/unit/i18n.mjs). Le français fait foi : une clé absente en anglais affiche le français.
//  - t('clé', { variables }) rend un TEXTE BRUT, jamais échappé : l'appelant échappe (esc) comme avant.
//    Pluriel : valeur { one, other } (et zero, many si la langue en a besoin), choisie par Intl.PluralRules sur
//    la variable n. Variables : {nom} dans le texte ; un nombre est écrit à la façon de la langue (« 1 032,5 »,
//    « 1,032.5 »). Une valeur peut être une fonction (vars → texte) pour une grammaire que {…} ne sait pas dire.
//  Nombres, dates et unités : LOCALE (Intl), lu par js/core/util.js (fmtNum, fmtDate, fmtTime…).
// ═══════════════════════════════════════════════════════════
'use strict';

const LANGS = ['fr', 'en'];
const LANG_PREF_KEY = 'mdlf_lang';
const I18N = { fr: Object.create(null), en: Object.create(null) };

// Ajoute les textes d'un domaine à une langue (fichiers de js/core/lang/). Une clé ajoutée deux fois est une erreur
// de rangement : elle est signalée (le test des dictionnaires échoue), la première reste.
const I18N_DUPLICATES = [];
function i18nAdd(lang, entries) {
  const dict = I18N[lang];
  if (!dict) throw new Error(`i18nAdd : langue inconnue ${lang}`);
  for (const [k, v] of Object.entries(entries)) {
    if (k in dict) { I18N_DUPLICATES.push(`${lang}:${k}`); continue; }
    dict[k] = v;
  }
}

// Choix de la personne : 'auto' (langue du téléphone), 'fr' ou 'en'
function langPref() {
  try { const v = localStorage.getItem(LANG_PREF_KEY); return LANGS.includes(v) ? v : 'auto'; } catch { return 'auto'; }
}
// Première langue de l'appareil (« en-US », « fr-FR »…) ; « fr-FR » si rien n'est lisible
function deviceLocale(w = typeof window === 'undefined' ? {} : window) {
  const nav = w.navigator || (typeof navigator === 'undefined' ? {} : navigator);
  const v = typeof w.MDLF_LOCALE === 'string' && w.MDLF_LOCALE ? w.MDLF_LOCALE : (nav.languages && nav.languages[0]) || nav.language;
  return typeof v === 'string' && /^[a-z]{2,3}(?:[-_][\w-]+)?$/i.test(v) ? v.replace(/_/g, '-') : 'fr-FR';
}
// Langue d'un code de langue : anglais pour toute variante d'anglais, français pour tout le reste
function langOfLocale(locale) { return /^en(?:-|$)/i.test(String(locale || '')) ? 'en' : 'fr'; }
function pickLang(pref = langPref(), locale = deviceLocale(), lock = typeof document === 'undefined' ? null : document.documentElement?.dataset?.langLock) {
  if (LANGS.includes(lock)) return lock;
  return pref === 'auto' ? langOfLocale(locale) : pref;
}
// Code Intl : la variante d'anglais du téléphone (en-GB écrit 09/10, en-US 10/9), en-US quand l'anglais est choisi à la main
// sur un téléphone dans une autre langue ; fr-FR pour le français
function pickLocale(lang = LANG, locale = deviceLocale()) {
  if (lang === 'fr') return 'fr-FR';
  return langOfLocale(locale) === 'en' && /^en-[A-Z]{2}$/i.test(locale) ? locale : 'en-US';
}

const LANG = pickLang();
const LOCALE = pickLocale(LANG);
if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = LANG;

// Nouveau choix : gardé, puis l'app recharge (voir plus haut)
function setLangPref(v) {
  try { if (v === 'auto') localStorage.removeItem(LANG_PREF_KEY); else if (LANGS.includes(v)) localStorage.setItem(LANG_PREF_KEY, v); } catch { /* navigation privée : choix pour cette ouverture seulement */ }
}

// ── Pluriel et variables ────────────────────────────────────
const I18N_PLURAL = new Map();
function pluralCategory(n, locale = LOCALE) {
  let r = I18N_PLURAL.get(locale);
  if (!r) { r = new Intl.PluralRules(locale); I18N_PLURAL.set(locale, r); }
  return r.select(Number(n) || 0);
}
const I18N_NUM = new Map();
function i18nNum(v, locale = LOCALE) {
  let f = I18N_NUM.get(locale);
  if (!f) { f = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }); I18N_NUM.set(locale, f); }
  return f.format(v);
}
function i18nValue(v, vars, locale) {
  if (typeof v === 'function') return String(v(vars || {}));
  if (v && typeof v === 'object') {
    const n = vars?.n;
    v = (n === 0 && v.zero !== undefined) ? v.zero : (v[pluralCategory(n, locale)] ?? v.other);
  }
  if (!vars || typeof v !== 'string') return String(v ?? '');
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (typeof vars[k] === 'number' ? i18nNum(vars[k], locale) : String(vars[k] ?? '')) : m));
}

// Texte d'une clé dans la langue de l'app (le français si la clé manque en anglais, la clé elle-même si elle manque partout)
function t(key, vars) {
  const v = I18N[LANG][key] !== undefined ? I18N[LANG][key] : I18N.fr[key];
  return v === undefined ? key : i18nValue(v, vars, LOCALE);
}
// Même texte dans une langue donnée (tests, aperçu du réglage)
function tIn(lang, key, vars) {
  const v = I18N[lang]?.[key] !== undefined ? I18N[lang][key] : I18N.fr[key];
  return v === undefined ? key : i18nValue(v, vars, pickLocale(lang));
}
// Anglais ?
function isEn() { return LANG === 'en'; }
