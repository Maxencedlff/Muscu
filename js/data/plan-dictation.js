// ═══════════════════════════════════════════════════════════
//  Import d'un programme : dictée libre « Tout d'un coup » (docs/IMPORT_PROGRAMME.md), logique pure sans écran.
//  La dictée d'iOS (SFSpeechRecognizer, sur l'appareil) rend un seul bloc de texte : ponctuation posée au hasard
//  (« Presse. À cuisses »), nombres en lettres ou collés (« cinq ans », « C4, série de 12 »), mots de passage
//  (« ensuite », « exercice suivant »), séances et jours, phrases de coach (« alors pour lundi tu vas faire »),
//  corrections (« quatre séries de douze non dix », « développé Arnold non développé militaire »).
//  planDictationText(texte) le remet en lignes, une séance ou un exercice par ligne, que planParse lit ensuite comme
//  un texte écrit. Règles générales de la langue parlée, jamais un cas d'un corpus : le moteur reste sur l'appareil,
//  gratuit ; l'IA ne vient qu'en renfort des lignes douteuses (docs/IMPORT_IA.md).
// ═══════════════════════════════════════════════════════════
'use strict';

const PDICT_MAX = 20000;
// Mots de passage d'un exercice à l'autre : coupure, le mot disparaît
const PDICT_NEXT = /(?<![\p{L}\p{N}])(?:et\s+)?(?:ensuite|puis|apr[eè]s\s+(?:[cç]a|quoi)|apr[eè]s(?!\s+(?:chaque|la|les|le|une?|\d))|exercice\s+suivant|(?:l'|le\s+)?exo\s+suivant|(?:et\s+)?pour\s+(?:finir|terminer|conclure)|(?:et\s+)?[àa]\s+la\s+fin|(?:et\s+)?(?:on\s+|tu\s+)?(?:termine|finis?t?)\s+(?:par|avec)|(?:et\s+)?(?:on|tu)\s+(?:termine|finis|finit|terminera|finira)s?\s+(?:par|avec|sur)|(?:on|tu)\s+encha[iî]nes?\s+(?:par|sur)|(?:on|tu)\s+passes?\s+(?:a|à|au|aux)|on\s+commence\s+par|tu\s+commences\s+par|(?:et\s+)?enfin|dernier\s+exercice|(?:et\s+)?(?:pour\s+)?le\s+dernier)(?![\p{L}\p{N}])/giu;
// Début d'une séance : « séance suivante », « deuxième séance », « jour 2 », un jour de la semaine (pas « du mercredi »)
const PDICT_DAYS = 'lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche';
const PDICT_SESSION = new RegExp(`(?<!\\b(?:du|de|ce|le|au|chaque)\\s)\\b(?=(?:(?:premi[eè]re|deuxi[eè]me|seconde|troisi[eè]me|quatri[eè]me|cinqui[eè]me|derni[eè]re|1re|2e|3e|4e|5e)\\s+s[eé]ances?|s[eé]ances?\\b|jour\\s+(?:\\d|un|deux|trois|quatre|cinq|six|sept)\\b|(?:${PDICT_DAYS})\\b))`, 'gi');
// Mots de coach sans contenu (« alors », « voilà c'est tout », « tu vas faire »), retirés partout
const PDICT_FILLER = /(?<![\p{L}\p{N}'])(?:[àa]\s+la\s+maison|chez\s+(?:toi|moi|soi)|euh+|heu+|hum+|bah|ben|bon|alors|donc|voil[aà](?:\s+c'est\s+tout)?|c'est\s+tout|et\s+c'est\s+tout|ok|okay|du\s+coup|bref|maintenant|aujourd'hui|(?:tu|vous)\s+(?:vas|allez|va)\s+faire|(?:on|tu)\s+(?:va|vas)\s+faire|tu\s+fais|on\s+fait|vous\s+faites|(?:le\s+)?programme\s+(?:pour|du|de)|c'est)(?![\p{L}\p{N}])/giu;
// Correction dite : ce qui la suit remplace ce qui la précède (nom ou prescription)
const PDICT_FIX = /(?:\b(?:non|pardon|attends?|en\s+fait|plut[oô]t|je\s+veux\s+dire|enfin\s+non|correction|oups|ah\s+non|mais)\b[\s,]*)+/i;
// Mot d'une prescription (pour savoir si une correction porte sur les nombres ou sur le nom)
const PDICT_PRESC_HEAD = /^(?:\d|x\b|×|fois\b|s[eé]ries?\b|reps?\b|r[eé]p[eé]titions?\b|repos\b|r[eé]cup|minutes?\b|secondes?\b|au\s+max|jusqu|tempo\b|[àa]\s+\d|de\s+\d|kg\b|kilos?\b|rpe\b|rir\b)/i;

// Nombres mal entendus, règles générales : « cinq ans » (cinq), lettre collée au
// nombre avant « séries » (« quadri C4, série de 12 », « bar T4, séries ») ; « dix douze » = de 10 à 12 (fourchette
// dite sans « à »), sauf s'il est suivi d'une correction (« de 10 12. Pardon » : 12)
function planDictNumbers(s) {
  return s
    .replace(/\b(\d{1,2})\s+ans\b/g, '$1')
    .replace(/\bpri[sx]e?\s+s[eé]ries?\b/gi, 'prise serrée')
    // Deux prescriptions collées sans nom entre elles (nom perdu par la reconnaissance) : deux lignes
    .replace(/(\b\d{1,2}\s*(?:x|×)\s*\d{1,3})\s+(?=\d{1,2}\s*(?:x|×)\s*\d)/gi, '$1\n')
    .replace(/\brp\s+(?=\d)/gi, 'rpe ')
    .replace(/\b(\d+)\s+s[eé]ries?\s+(?:jusqu'?\s*[àa]\s+l'?\s*[ée]chec|[àa]\s+l'?\s*[ée]chec|au\s+max(?:imum)?)\b/gi, '$1 x max')
    // « quatre huit » écrit « 48 », « trois huit » écrit « 308 », « trois dix » écrit « 310 » : un nombre seul juste après
    // un nom d'exercice (pas après « de », « à », « fois », ni devant une unité) se lit séries × reps
    .replace(/(?<=[a-zà-ÿ]{3}\s)(?<!\b(?:de|à|a|fois|x|avec|repos|tempo|rpe|rir|jour|séance|seance)\s)([2-6])(0?[5-9]|1[0-5])\b(?!\s*(?:kg|kilos?|%|s\b|sec|secondes?|min|minutes?|x|×|fois|s[eé]ries?|reps?|r[eé]p))/gi, '$1 x $2')
    .replace(/\b[a-zà-ÿ]{1,2}(\d)(?=\s*,?\s+s[eé]ries?\b)/gi, ' $1')
    .replace(/\b(\d{1,2})\s+(\d{1,2})\s+(?=(?:non|pardon|attends?|plut[oô]t)\b)/gi, (m, a, b) => `${b} `)
    .replace(/\b(de|à|a|fois|x|×)\s+(\d{1,2})\s+(\d{1,2})\b(?!\s*(?:kg|kilos?|%|s\b|sec|secondes?|min|minutes?|x|×|fois|s[eé]ries?))/gi,
      (m, w, a, b) => (+a < +b && +b - +a <= 10 ? `${w} ${a} à ${b}` : m));
}

// Correction dans un morceau : ce qui suit « non », « pardon », « attends », « en fait plutôt » remplace ce qui le
// précède, au plus près :
//  - des nombres complets (« 4 x 10 non 3 x 10 », « 4 séries de 12 non 4 séries de 10 ») : la prescription d'avant ;
//  - un nombre seul (« 4 séries de 12 non 10 ») : le dernier nombre d'avant ;
//  - un nom (« développé Arnold non développé militaire 5 x 5 ») : le nom d'avant, depuis la dernière prescription.
// Le reste du morceau (exercices suivants, dictée sans pause) ne bouge pas
const PDICT_NUM_TOKEN = /^(?:\d+(?:[,.]\d+)?|x|×)$/i;
const pdictPrescTok = w => PARSE_PRESC_WORD.test(planPlain(w).replace(/[.,;]+$/, '')) || PDICT_NUM_TOKEN.test(w) || /^(?:l'echec|l'échec|jusqu'?a?|jusqu'à|maximum)$/i.test(planPlain(w));
function planDictFix(seg) {
  for (let guard = 0; guard < 6; guard++) {
    const m = seg.match(PDICT_FIX);
    if (!m) break;
    const L = seg.slice(0, m.index).trim().split(/\s+/).filter(Boolean), R = seg.slice(m.index + m[0].length).trim().split(/\s+/).filter(Boolean);
    if (!L.length || !R.length) { seg = [...L, ...R].join(' '); continue; }
    // Prescription en tête de la droite : mots de prescription jusqu'au premier mot de nom
    let r = 0;
    while (r < R.length && pdictPrescTok(R[r]) && !/^(?:repos|r[eé]cup|pause|tempo|rpe|rir)/i.test(R[r])) r++;
    const head = R.slice(0, r), nums = head.filter(w => /^\d/.test(w));
    if (nums.length) {
      // Fin chiffrée de la gauche
      let l = L.length;
      while (l > 0 && pdictPrescTok(L[l - 1])) l--;
      const tail = L.slice(l);
      if (!tail.some(w => /^\d/.test(w))) { seg = [...L, ...R].join(' '); continue; }
      const full = nums.length >= 2 || head.some(w => /^(?:x|×|fois|s[eé]ries?|sets?)$/i.test(w));
      if (full) seg = [...L.slice(0, l), ...R].join(' ');
      else {
        const k = tail.map(w => /^\d/.test(w)).lastIndexOf(true);
        tail[k] = nums[0];
        seg = [...L.slice(0, l), ...tail, ...head.filter(w => !/^\d/.test(w) && !/^(?:de|à|a)$/i.test(w)), ...R.slice(r)].join(' ');
      }
    } else {
      // Nom redit : la gauche perd son nom (depuis sa dernière prescription), garde ce qui le précède
      let l = L.length;
      while (l > 0 && !pdictPrescTok(L[l - 1])) l--;
      seg = [...L.slice(0, l), ...R].join(' ');
    }
  }
  return seg;
}

// Superset dit : « curl incliné enchaîné avec extension triceps 3 x 12 » (une prescription pour les deux) devient
// « superset curl incliné et extension triceps 3 x 12 » ; « curl 3 x 12 et extension 3 x 12 en superset » devient
// « curl 3 x 12 + extension 3 x 12 » (planSplitLine relie les deux)
function planDictSuperset(seg) {
  const m = seg.match(/^(.+?)\s+(?:encha[iî]n\S*|altern\S*|combin\S*)\s+(?:avec|sur)\s+(.+)$/i);
  if (m && !planHasWork(planReadLine(m[1]).presc)) return `superset ${m[1]} et ${m[2]}`;
  const t = seg.match(/^(.+?)\s+(?:et|puis)\s+(.+?)\s+en\s+(?:superset|biset)$/i);
  if (t && planHasWork(planReadLine(t[1]).presc) && planHasWork(planReadLine(t[2]).presc)) return `${t[1]} + ${t[2]}`;
  return seg;
}

// Texte dicté → lignes (une séance ou un exercice par ligne)
function planDictationText(raw) {
  let s = planTidy(String(raw ?? '').slice(0, PDICT_MAX)).replace(/\r?\n/g, ' ');
  s = s.replace(/[«»"“”]/g, ' ')
    // Ponctuation de la reconnaissance vocale : posée au hasard, retirée (sauf virgule décimale et durées 1'30, 2:00)
    .replace(/(?<=\d)[,.](?=\d)/g, '§').replace(/[.,;!?…]+/g, ' ').replace(/§/g, ',')
    // « Super C », « super, c'est », « super set » : superset
    .replace(/\bsuper\s*-?\s*(?:c'est|c|ce|ces|s[eè]t|sets?|s[eé]rie)\b/gi, 'superset')
    .replace(/\bbi\s*-?\s*set\b/gi, 'biset')
    // « séances suivantes » : un en-tête au singulier ; « puis-je » n'est pas « puis »
    .replace(/\bs[eé]ances?\s+suivantes?\b/gi, 'séance suivante').replace(/\bpuis\s*-\s*je\b/gi, ' ');
  s = planDictNumbers(planDigits(s.replace(PDICT_FILLER, ' ')));
  // Coupures : séances (le mot reste, c'est l'en-tête), puis mots de passage (le mot part)
  s = s.replace(PDICT_SESSION, '\n').replace(PDICT_NEXT, '\n')
    .replace(/\b(premi[eè]re|deuxi[eè]me|seconde|troisi[eè]me|quatri[eè]me|cinqui[eè]me|derni[eè]re|1re|2e|3e|4e|5e)\s*\n\s*(?=s[eé]ance)/gi, '$1 ');
  const out = [];
  for (let seg of s.split('\n')) {
    seg = seg.replace(/\s+/g, ' ').trim();
    if (!seg) continue;
    // En-tête lisible : « séance suivante bas du corps », « deuxième séance jambes » deviennent « séance bas du corps »,
    // « séance jambes » (seul « séance suivante » sans rien : gardé, il dit qu'une séance commence)
    seg = seg.replace(/^(?:(?:premi[eè]re|deuxi[eè]me|seconde|troisi[eè]me|quatri[eè]me|cinqui[eè]me|derni[eè]re|1re|2e|3e|4e|5e)\s+s[eé]ance|s[eé]ance\s+suivante)\s+(?=\S+\s+\S)/i, 'séance ');
    seg = planDictSuperset(planDictFix(seg));
    // Échauffement dit (« deux séries légères au développé couché pour chauffer ») : pas un exercice
    if (/(?<![\p{L}])(?:pour\s+(?:s'|se\s+)?(?:[ée])?chauffer|en\s+[ée]chauffement|d'[ée]chauffement|pour\s+l'[ée]chauffement)(?![\p{L}])/iu.test(seg)) continue;
    seg = seg.replace(/^(?:et|pour|par|avec|de|du|des|la|le|les|l'|d'|un|une)\s+/i, '').trim();
    // Morceau sans contenu (« pour », « et le ») : rien
    if (seg && /[a-zà-ÿ0-9]/i.test(seg) && !/^(?:et|pour|par|avec|de|du|des|la|le|les|un|une|a|à|au|aux|en|sur|on|tu)$/i.test(seg)) out.push(seg[0].toUpperCase() + seg.slice(1));
  }
  return out.join('\n');
}
