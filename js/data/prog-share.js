// ═══════════════════════════════════════════════════════════
//  Partage d'un programme par message : texte lisible (séances, exercices, séries, tempo, repos).
//  Jamais les charges, records ni l'historique, propres à chacun. L'import dans l'appli d'un ami
//  viendra avec les comptes et des liens à envoyer (pas de code dans le message : illisible).
// ═══════════════════════════════════════════════════════════
'use strict';

// Plan partageable du programme progId : { name, sessions: [{ label, ex: [{ n nom, s séries, r repos (s),
// m mesure, t tempo, f reps fixes }] }] }
function programmeSharePayload(progId) {
  const sessions = sessionKeys(progId).map(cat => ({
    label: sessionTitle(cat, progId),   // « Pousser », comme partout dans l'app (test des 209 fonctions, 01/12)
    ex: (data.programmes[progId]?.exercises?.[cat] || []).map(e => {
      const o = { n: e.name, s: e.sets };
      if (e.rest) o.r = e.rest;
      if (e.measure) o.m = e.measure;
      if (e.tempo) o.t = e.tempo;
      const f = measureOf(e) === 'reps' ? fixedReps(e) : null;   // « 4 × 12 » (js/data/goals.js)
      if (f) o.f = f;
      return o;
    }),
  }));
  return { name: progNameShown(progId), sessions };   // nom affiché (langue de l'app pour un programme intégré)
}

// Message : le nom du programme, puis chaque séance et ses exercices
function programmeShareText(payload) {
  const exLine = e => {
    const bits = [e.f ? `${e.s}\u00a0×\u00a0${e.f}` : t('data.shareSets', { n: e.s > 1 ? 2 : 1, count: String(e.s) })];
    if (e.m === 'time') bits.push(t('data.shareTimed'));
    else if (e.m === 'cardio') bits.push('cardio');
    if (e.t) bits.push(`tempo ${shortTempo(e.t)}`);
    if (e.r) bits.push(t('data.shareRest', { rest: fmtRest(e.r) }));
    return t('data.shareExLine', { name: exName(e.n), bits: bits.join(', ') });
  };
  const body = payload.sessions.map(s => `${s.label}\n${s.ex.length ? s.ex.map(exLine).join('\n') : t('data.shareNoEx')}`).join('\n\n');
  return `${t('data.shareHead', { name: payload.name })}\n\n${body}`;
}
