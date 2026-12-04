"""Faux serveur de la fiche profil et du bilan Accueil (supabase/migrations/20261206010000_fiche_eleve.sql).

FAKE_PROFILE est injecté APRÈS FAKE_ACCOUNT et FAKE_CHECKINS (tests/fake_checkins.py) : il ajoute ses RPC à
__sb.extraRpc avec les règles de la migration : coach lié seulement (not_found), fiche et notes canoniques
(cleanCoachProfile et cleanCoachProfileNotes de js/data/coach-profile.js, résolues à l'appel : invalid_profile sinon),
120 écritures par heure (rate_limited), l'élève sans les notes, fiche effacée quand le lien se rompt (__sb.onUnlink).
Bilan Accueil : coach_welcome() crée le modèle « Accueil » au premier appel (mêmes suivis que private.welcome_items) ;
coach_welcome_set(template | null) ; à la réponse de l'élève, les champs vides de la fiche sont remplis
(coachProfileFromWelcome, mêmes règles que private.profile_fill).
État dans __sb.pr : { profiles: { élève: { coach, data, notes, updated } }, welcome: { coach: modèle | null }, writes }.
Le vrai serveur crée l'Accueil de chaque coach ; ici, seulement si le test le demande (__sb.pr.autoSeed = true, ou
__sb.prWelcome) : les autres tests comptent les modèles du coach et n'en attendent pas un de plus.
Aides : __sb.prSet(élève, data, notes) pose une fiche ; __sb.prWelcome(coach) crée l'Accueil et rend son id ;
__sb.fail.profile = 'missing' : serveur sans la migration (PGRST202) ; 'offline' : hors ligne.
"""

FAKE_PROFILE = r"""
(() => {
  const sb = window.__sb;
  if (!sb) return;
  const err = message => ({ data: null, error: { code: 'P0001', message, details: null, hint: null } });
  const iso = t => (t ? new Date(t).toISOString() : null);
  const pr = sb.pr = { profiles: {}, welcome: {}, writes: [], autoSeed: false };
  const WELCOME_ITEMS = [
    { key: 'weight', kind: 'weight', label: 'Poids', type: 'number', required: false, unit: 'kg' },
    { key: 'qprofgoal', kind: 'custom', label: 'Ton objectif principal ?', type: 'text', required: true },
    { key: 'qprofhurt', kind: 'custom', label: 'Blessures, douleurs ou gênes à connaître ?', type: 'text', required: false },
    { key: 'qprofgear', kind: 'custom', label: 'Où t\'entraînes-tu, avec quel matériel ?', type: 'text', required: false },
    { key: 'qprofdays', kind: 'custom', label: 'Quels jours peux-tu t\'entraîner ?', type: 'text', required: false },
    { key: 'qproftime', kind: 'custom', label: 'Combien de minutes par séance ?', type: 'number', required: false, unit: 'min' },
    { key: 'qproflevl', kind: 'custom', label: 'Ton niveau en musculation ?', type: 'scale', required: false, scale: 5, lo: 'Débutant', hi: 'Confirmé' },
    { key: 'qproffood', kind: 'custom', label: 'Allergies ou aliments à éviter ?', type: 'text', required: false },
  ];
  const isCoach = id => !!sb.co.coachAt[id];
  const myStudent = (me, s) => { const l = sb.linkOf(s); return !!(l && l.coach === me) && !sb.blockedBetween(me, s); };
  const seed = (me, force = true) => {
    if (!(me in pr.welcome) && (force || pr.autoSeed)) pr.welcome[me] = sb.ckTemplate(me, { name: 'Accueil', items: WELCOME_ITEMS });
    return pr.welcome[me] ?? null;
  };
  sb.prWelcome = seed;
  sb.prSet = (student, data, notes = '') => { pr.profiles[student] = { coach: sb.linkOf(student)?.coach, data: cleanCoachProfile(data), notes, updated: Date.now() }; };
  const json = (me, student) => {
    const p = pr.profiles[student]?.coach === me ? pr.profiles[student] : null;
    const w = pr.welcome[me];
    const r = w ? sb.ck.requests.filter(x => x.coach === me && x.student === student && x.template === w && !x.cancelled_at).sort((a, b) => b.sent_at - a.sent_at)[0] : null;
    return { data: p?.data || {}, notes: p?.notes || '', updated_at: iso(p?.updated),
      welcome: r ? { request_id: r.id, sent_at: iso(r.sent_at), answered_at: iso(r.answered_at) } : null };
  };
  const canon = v => JSON.stringify(Object.keys(v).sort().reduce((o, k) => ((o[k] = v[k]), o), {}));
  const rpc = {
    coach_student_profile: (me, { student }) => (isCoach(me) && myStudent(me, student) ? json(me, student) : err('not_found')),
    coach_student_profile_save: (me, { student, data, notes }) => {
      if (!isCoach(me) || !myStudent(me, student)) return err('not_found');
      if (!data || typeof data !== 'object' || Array.isArray(data) || canon(cleanCoachProfile(data)) !== canon(data)
        || typeof notes !== 'string' || cleanCoachProfileNotes(notes) !== notes) return err('invalid_profile');
      pr.writes = pr.writes.filter(t => t > Date.now() - 3600e3);
      if (pr.writes.length >= 120) return err('rate_limited');
      pr.writes.push(Date.now());
      pr.profiles[student] = { coach: me, data, notes, updated: Date.now() };
      return json(me, student);
    },
    student_profile: me => {
      const l = sb.linkOf(me);
      if (!l || sb.blockedBetween(me, l.coach)) return { coach: !!l, data: null, updated_at: null };
      const p = pr.profiles[me]?.coach === l.coach ? pr.profiles[me] : null;
      return { coach: true, data: p && Object.keys(p.data).length ? p.data : null, updated_at: iso(p?.updated) };
    },
    coach_welcome: me => (isCoach(me) ? { template: seed(me, false) } : err('not_coach')),
    coach_welcome_set: (me, { template = null }) => {
      if (!isCoach(me)) return err('not_coach');
      seed(me, false);
      if (template !== null && !sb.ck.templates.some(t => t.id === template && t.coach === me)) return err('not_found');
      pr.welcome[me] = template;
      return { template };
    },
  };
  const gate = fn => (me, args) => {
    if (sb.fail.profile === 'missing') return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}`, details: null, hint: null } };
    if (sb.fail.profile === 'offline') return { data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } };
    return rpc[fn](me, args || {});
  };
  sb.extraRpc = sb.extraRpc || {};
  for (const fn of Object.keys(rpc)) sb.extraRpc[fn] = gate(fn);
  // Réponse à une demande qui porte les questions de l'Accueil : champs vides de la fiche remplis (déclencheur du serveur)
  const fill = id => {
    const r = sb.ck.requests.find(x => x.id === id);
    if (!r || !r.answered_at || !r.items.some(i => i.key.startsWith('qprof'))) return;
    const add = coachProfileFromWelcome(sb.ck.answers[id]);
    if (!Object.keys(add).length) return;
    const cur = pr.profiles[r.student]?.coach === r.coach ? pr.profiles[r.student] : null;
    pr.profiles[r.student] = { coach: r.coach, data: coachProfileFillEmpty(cur?.data || {}, add), notes: cur?.notes || '', updated: Date.now() };
  };
  const answer = sb.extraRpc.student_checkin_answer;
  if (answer) sb.extraRpc.student_checkin_answer = (me, args) => { const out = answer(me, args); if (!out?.error) fill(args.request); return out; };
  const ckAnswer = sb.ckAnswer;
  if (ckAnswer) sb.ckAnswer = (id, answers, at) => { ckAnswer(id, answers, at); fill(id); };
  (sb.onUnlink = sb.onUnlink || []).push(student => { delete pr.profiles[student]; });
})();
"""
