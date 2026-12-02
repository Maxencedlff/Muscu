// ═══════════════════════════════════════════════════════════
//  Tempo d'un exercice : notation, lecture, sens de départ
// ═══════════════════════════════════════════════════════════
'use strict';

// Notation de Poliquin, toujours dans cet ordre : excentrique (le muscle s'allonge : on descend la
// barre), pause en bas, concentrique (on pousse ou on tire), pause en haut. « X » = aussi vite que
// possible (guidé comme 1 s). « 3-1-1 » se lit « 3-1-1-0 ». Chaque phase de 0 à 10 s.
const TEMPO_PRESETS = [
  { tempo: '2-0-1-0', label: t('tempo.controlled') },
  { tempo: '3-1-1-0', label: t('tempo.slow') },
  { tempo: '4-0-1-0', label: t('tempo.verySlow') },
  { tempo: '2-0-X-0', label: t('tempo.explosive') },
];

// [ecc, pause bas, con, pause haut] en secondes (X → 'X'), ou null si illisible.
// Accepte « 3-1-1 », « 3 1 1 0 », « 31X0 », « 3/1/x/0 ».
function parseTempo(str) {
  const s = String(str ?? '').trim().toUpperCase();
  if (!s) return null;
  const parts = /^[0-9X]{3,4}$/.test(s) ? s.split('') : s.split(/[\s\-/.,]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const vals = parts.map(p => p === 'X' ? 'X' : (/^\d{1,2}$/.test(p) && +p <= 10 ? +p : NaN));
  if (vals.some(v => v !== 'X' && !Number.isFinite(v))) return null;
  if (vals.length === 3) vals.push(0);
  if (vals.every(v => v === 0)) return null;
  return vals;
}
function formatTempo(t) { return t ? t.join('-') : ''; }
// Série guidée : temps pour s'installer (sur le banc, la barre décrochée) avant la première rep
const TEMPO_PREP_CHOICES = [5, 10, 20, 30], TEMPO_PREP_DEFAULT = 10;
function tempoPrepOf(ex) { const v = Number(ex?.tempoPrep); return TEMPO_PREP_CHOICES.includes(v) ? v : TEMPO_PREP_DEFAULT; }
// Pose le tempo choisi sur un exercice (programme ou séance), ou le retire (tempo vide). Guidé au son :
// tempoGuide et la préparation, lue sur prepSource (le brouillon de l'éditeur, sinon l'exercice lui-même).
function applyTempo(o, tempo, guide, prepSource = o) {
  if (tempo) o.tempo = tempo; else delete o.tempo;
  if (tempo && guide) { o.tempoGuide = true; o.tempoPrep = tempoPrepOf(prepSource); } else { delete o.tempoGuide; delete o.tempoPrep; }
}
// Affichage : « 3-1-1 » quand il n'y a pas de pause en haut (écriture usuelle), sinon les 4 phases
function shortTempo(str) { const t = parseTempo(str); return !t ? '' : (t[3] === 0 ? t.slice(0, 3) : t).join('-'); }

// Les tirages, curls, soulevés et extensions commencent par la phase concentrique (on part bras ou
// jambes tendus et on tire) ; les développés, squats, pompes et dips commencent par la descente.
const ECCENTRIC_FIRST_RE = /developpe|press|bench|pompe|push ?up|\bdips?\b|squat|fente|lunge|bulgare|roumain|rdl|jambes tendues|good morning|ecarte|pec deck|butterfly|vis a vis|crossover|pull ?over|barre au front|skull|extension (triceps )?(nuque|couche)|pistol/;
// Exception : au-dessus de la tête (militaire, épaules, Arnold), la barre part des épaules, on pousse d'abord
const OVERHEAD_RE = /militaire|epaule|overhead|shoulder|arnold|\bdm\b/;
function concentricFirst(name) { const k = ruleKey(name || ''); return OVERHEAD_RE.test(k) || !ECCENTRIC_FIRST_RE.test(k); }

// Pause en position étirée d'un exercice qui commence par tirer : le membre de l'exercice, plus « bras ou jambes tendus »
// (16 juges du 26/11 : texte générique sous un rowing à un bras). Jambes (leg curl, extensions, mollets), un bras
// (« un bras », bûcheron, unilatéral), sinon les deux bras
const TEMPO_LEGS_RE = /jambe|leg|ischio|mollet|calf|quadri|adducteur|abducteur|hip thrust|fessier/;
const TEMPO_ONE_ARM_RE = /un bras|1 bras|bucheron|unilat|concentration/;
function tempoStretchWord(name = '') {
  const k = ruleKey(name);
  return t(TEMPO_LEGS_RE.test(k) ? 'tempo.legsStraight' : TEMPO_ONE_ARM_RE.test(k) ? 'tempo.armStraight' : 'tempo.armsStraight');
}
// Phrase d'aide : « 3 s pour descendre, 1 s en bas, 1 s pour remonter »
function tempoSentence(tp, name = '') {
  if (!tp) return '';
  const pull = concentricFirst(name);
  const sec = v => v === 'X' ? t('tempo.fastest') : `${v} s`;
  const parts = [
    t(pull ? 'tempo.toReturn' : 'tempo.toLower', { sec: sec(tp[0]) }),
    tp[1] ? `${tp[1]} s ${pull ? tempoStretchWord(name) : t('tempo.atBottom')}` : '',
    t(pull ? 'tempo.toPull' : 'tempo.toLift', { sec: sec(tp[2]) }),
    tp[3] ? `${tp[3]} s ${pull ? t('tempo.squeezed') : t('tempo.atTop')}` : '',
  ].filter(Boolean);
  return parts.join(', ').replace(/^./, c => c.toUpperCase());
}
