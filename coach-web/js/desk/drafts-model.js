// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : brouillons automatiques, logique pure (docs/COACH_WEB.md, « Brouillons automatiques »)
//
//  Un brouillon par coach, par élève (ou par plan, par bilan) et par éditeur : programme ('prog'), plan diète ('diet'),
//  modèle de bilan ('ck'), message ('chat') et commentaire de séance ('note') d'un élève. Clé : mdlf_coach_web_draft:<coach>:<éditeur>:<portée>. Valeur : JSON
//  { v, coach, editor, scope, sid, name, what, word, at, data } ; data est propre à l'éditeur (js/desk/programme.js,
//  diet-editor.js, templates.js le lisent et le vérifient à la reprise).
//  Bornes : un brouillon de 300 000 caractères au plus, 1 500 000 en tout, 30 brouillons, 30 jours. Au-delà, les plus
//  anciens partent d'abord (jamais celui qu'on écrit).
//  Branchement (stockage, rendu, bandeaux) : js/desk/drafts.js.
// ═══════════════════════════════════════════════════════════
'use strict';

const DESK_DRAFT_PREFIX = 'mdlf_coach_web_draft:';
// 'chat' et 'note' : message à un élève et commentaire de séance tapés pas envoyés (js/desk/messages.js), rendus dans
// leur champ sans bandeau (sid null : jamais listés par deskDraftBannerHtml). Mêmes clés, mêmes bornes, même effacement
const DESK_DRAFT_EDITORS = ['prog', 'diet', 'ck', 'chat', 'note'];
const DESK_DRAFT_MAX_ONE = 300_000;
const DESK_DRAFT_MAX_ALL = 1_500_000;
const DESK_DRAFT_MAX_COUNT = 30;
const DESK_DRAFT_TTL_MS = 30 * 86_400_000;
const DESK_DRAFT_SCOPE_RE = /^[A-Za-z0-9_:-]{1,140}$/;
const DESK_DRAFT_COACH_RE = /^[0-9a-f-]{8,64}$/i;

function deskDraftKey(coach, editor, scope) {
  if (!DESK_DRAFT_COACH_RE.test(String(coach || '')) || !DESK_DRAFT_EDITORS.includes(editor) || !DESK_DRAFT_SCOPE_RE.test(String(scope || ''))) return null;
  return `${DESK_DRAFT_PREFIX}${coach}:${editor}:${scope}`;
}
// { coach, editor, scope } d'une clé, null si ce n'est pas une clé de brouillon valable
function deskDraftParseKey(key) {
  if (typeof key !== 'string' || !key.startsWith(DESK_DRAFT_PREFIX)) return null;
  const rest = key.slice(DESK_DRAFT_PREFIX.length), a = rest.indexOf(':'), b = rest.indexOf(':', a + 1);
  if (a < 0 || b < 0) return null;
  const coach = rest.slice(0, a), editor = rest.slice(a + 1, b), scope = rest.slice(b + 1);
  return deskDraftKey(coach, editor, scope) === key ? { coach, editor, scope } : null;
}

// Texte à écrire, ou { kind: 'too_big' } au-delà de DESK_DRAFT_MAX_ONE
function deskDraftSerialize({ coach, editor, scope, sid = null, name = '', what = '', word = 'envoyé', data, at }) {
  const raw = JSON.stringify({ v: 1, coach, editor, scope, sid, name: String(name).slice(0, 80), what: String(what).slice(0, 40), word: word === 'enregistré' ? 'enregistré' : 'envoyé', at, data });
  return raw.length > DESK_DRAFT_MAX_ONE ? { kind: 'too_big' } : { raw };
}
// Brouillon relu : vérifié contre sa clé (jamais celui d'un autre coach rangé sous une clé trafiquée) ; null sinon
function deskDraftParse(key, raw, now = Date.now()) {
  const k = deskDraftParseKey(key);
  if (!k || typeof raw !== 'string' || raw.length > DESK_DRAFT_MAX_ONE) return null;
  let e;
  try { e = JSON.parse(raw); } catch { return null; }
  if (!e || typeof e !== 'object' || e.v !== 1 || e.coach !== k.coach || e.editor !== k.editor || e.scope !== k.scope) return null;
  if (!Number.isFinite(e.at) || e.at > now + 86_400_000 || now - e.at > DESK_DRAFT_TTL_MS || !e.data || typeof e.data !== 'object') return null;
  return { key, coach: e.coach, editor: e.editor, scope: e.scope, sid: typeof e.sid === 'string' ? e.sid : null, name: typeof e.name === 'string' ? e.name : '',
    what: typeof e.what === 'string' ? e.what : '', word: e.word === 'enregistré' ? 'enregistré' : 'envoyé', at: e.at, data: e.data, size: raw.length };
}

// Clés à retirer : illisibles ou d'un autre coach (list : [{ key, raw }]), plus vieilles que 30 jours, puis les plus
// anciennes tant que le nombre ou la taille dépassent les bornes. keep : la clé qu'on écrit (jamais retirée) et sa
// taille à venir (extra)
function deskDraftPrune(list, coach, now = Date.now(), { keep = null, extra = 0 } = {}) {
  const drop = [], live = [];
  for (const { key, raw } of list) {
    const e = deskDraftParse(key, raw, now);
    if (!e || e.coach !== coach) drop.push(key);
    else if (key !== keep) live.push(e);
  }
  live.sort((a, b) => a.at - b.at);
  let size = live.reduce((s, e) => s + e.size, 0) + extra, count = live.length + (keep ? 1 : 0);
  while (live.length && (count > DESK_DRAFT_MAX_COUNT || size > DESK_DRAFT_MAX_ALL)) {
    const e = live.shift();
    drop.push(e.key); size -= e.size; count -= 1;
  }
  return drop;
}

// « il y a 2 s », « il y a 4 min », puis l'heure (« à 21 h 40 »)
function deskDraftAgo(at, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 1) return 'à l\'instant';
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  return `à ${deskDraftClock(at)}`;
}
function deskDraftClock(at) { const d = new Date(at); return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`; }
// « aujourd'hui à 9 h 05 », « hier à 21 h 40 », « le 3 décembre à 21 h 40 »
function deskDraftWhen(at, now = Date.now()) {
  const d = new Date(at), n = new Date(now);
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86_400_000);
  const date = diff === 0 ? 'aujourd\'hui' : diff === 1 ? 'hier' : `le ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(d)}`;
  return `${date} à ${deskDraftClock(at)}`;
}
// Bandeau : « Tu as un brouillon non envoyé : « Programme de Léa » (3 séances, modifié hier à 21 h 40) »
function deskDraftBannerText(e, now = Date.now()) {
  const what = [e.what, `modifié ${deskDraftWhen(e.at, now)}`].filter(Boolean).join(', ');
  return `Tu as un brouillon non ${e.word}${e.name ? ` : « ${e.name} »` : ''} (${what})`;
}

// ── Vérifications à la reprise (données venues du stockage : forme attendue, sinon rien n'est repris) ──

const deskDraftStr = (v, max) => typeof v === 'string' && v.length <= max;
// Programme de l'éditeur (js/desk/programme.js, sans les clés d'écran _k) : 20 séances de 60 exercices au plus (bornes larges : programmes de l'iPhone compris)
function deskDraftProgOk(d) {
  return !!d && typeof d === 'object' && deskDraftStr(d.name, 80) && Array.isArray(d.sessions) && d.sessions.length >= 1 && d.sessions.length <= 20
    && d.sessions.every(s => s && deskDraftStr(s.key, 40) && deskDraftStr(s.label, 80) && Array.isArray(s.exercises) && s.exercises.length <= 60
      && s.exercises.every(e => e && typeof e === 'object' && deskDraftStr(e.name, 120)));
}
// Modèle de bilan de l'éditeur (js/desk/templates.js) : { id, name, rows, base, targets }
function deskDraftCkOk(d) {
  return !!d && typeof d === 'object' && (d.id === null || deskDraftStr(d.id, 64)) && deskDraftStr(d.name, 200) && Array.isArray(d.rows) && d.rows.length <= 200
    && d.rows.every(r => r && deskDraftStr(r.key, 80) && deskDraftStr(r.group, 20) && typeof r.on === 'boolean' && r.item && typeof r.item === 'object')
    && !!d.base && typeof d.base === 'object' && Array.isArray(d.targets) && d.targets.every(t => t && (t.type === 'group' || t.type === 'student') && deskDraftStr(t.id, 64));
}
