// ═══════════════════════════════════════════════════════════
//  Coach de l'app : erreurs de la relecture ligne à ligne du 08/12/2026. Chaque test rejoue le cas trouvé (preuves de
//  la relecture : renvoi dans la minute, bilans en double, plan diète à plusieurs) et vérifie la correction.
//  Serveur simulé par sb.rpc (comme coach-plan.mjs) : les erreurs passent par coachRpc et coachErrorKind, comme en vrai.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, run, reset, assert, ROOT }) {
  const j = JSON.stringify;
  const val = expr => JSON.parse(JSON.stringify(run(expr)));   // objets du contexte vm ramenés à ce royaume
  const aval = async expr => JSON.parse(JSON.stringify(await run(expr)));
  // Serveur simulé : __answers[fn] = valeur, { error }, ou fonction (args) → valeur ; __delay[fn] = ms de réponse
  const setup = () => run(`(() => {
    globalThis.__calls = []; globalThis.__answers = {}; globalThis.__delay = {};
    account.user = { id: 'coach1' };
    coachReset('coach1');
    coachCkReset('coach1');
    planReset('coach1');
    coach.state = cleanCoachState({ is_coach: true, coach: null, students: [{ user_id: 'stu1', username: 'leo' }, { user_id: 'stu2', username: 'max' }], invites: [] });
    sb = { rpc: async (fn, args) => {
      __calls.push([fn, args === undefined ? null : JSON.parse(JSON.stringify(args))]);
      if (__delay[fn]) await new Promise(r => setTimeout(r, __delay[fn]));
      const a = __answers[fn];
      const v = typeof a === 'function' ? a(args) : a;
      return v && v.error ? { data: null, error: v.error } : { data: v ?? null, error: null };
    } };
  })()`);
  const teardown = () => run(`sb = null; account.user = null; coach.state = null; coachReset(null); coachCkReset(null); planReset(null);
    coachSentProgsMemo.clear(); delete globalThis.__calls; delete globalThis.__answers; delete globalThis.__delay;`);
  const calls = fn => run('__calls').filter(c => c[0] === fn).length;
  const withServer = async fn => { reset(); setup(); try { await fn(); } finally { teardown(); } };

  // ── 1. Renvoi dans la minute ──────────────────────────────

  // Programme « Force », un exercice ; le serveur garde ce que l'élève a reçu (SRV) et le rend à la lecture
  const seedForce = () => run(`(() => {
    data.userProgrammes.u_force = { name: 'Force', sessions: { a: { label: 'A', icon: '', desc: '', color: '#34C759' } }, archived: false };
    data.programmes.u_force = { exercises: { a: [makeExercise('Squat barre', 3)] }, timers: { a: null }, cooldowns: { a: 72 } };
    (data.myProgrammes ||= []).push('u_force');
    globalThis.EX = data.programmes.u_force.exercises.a[0].id;
    __answers.coach_student_programmes = () => [{ id: 'u_force', data: JSON.parse(JSON.stringify(globalThis.SRV)), sent_at: new Date().toISOString(), seen: false }];
    __answers.coach_send_programme = args => { globalThis.SRV = JSON.parse(JSON.stringify(args.data)); return null; };
    globalThis.SRV = coachSentPayload(programmeToSent(data, 'u_force', { prog: '', ex: { a: {} }, presc: { a: { [EX]: { load: 80 } } } }), 'u_force').data;
  })()`);
  const prescRead = `(async () => { const r = await coachLoadSentProgs('stu1'); return coachPrescFromSent(r.data.u_force, data, 'u_force').a[EX].load; })()`;

  test('coach relecture : Envoyer rouvert dans la minute propose la charge qui vient de partir, pas l\'ancienne', () => withServer(async () => {
    seedForce();
    assert.equal(await run(prescRead), 80, 'lecture avant l\'envoi : 80 kg reçus hier');
    await run(`coachSendProgramme('stu1', 'u_force', { prog: '', ex: { a: {} }, presc: { a: { [EX]: { load: 90 } } } })`);
    assert.equal(run('SRV.sessions[0].exercises[0].load'), 90);
    assert.equal(await run(prescRead), 90, 'rouvert dans la minute : 90 kg (avant : 80 kg, la mémoire d\'une minute)');
    assert.equal(calls('coach_student_programmes'), 1, 'pas de lecture en plus : la mémoire est mise à jour par l\'envoi');
  }));

  test('coach relecture : lecture partie avant un envoi, finie après, jamais gardée en mémoire', () => withServer(async () => {
    seedForce();
    run('__delay.coach_student_programmes = 30');
    const before = run(`coachLoadSentProgs('stu1')`);   // lecture en cours (80 kg)
    await run(`coachSendProgramme('stu1', 'u_force', { prog: '', ex: { a: {} }, presc: { a: { [EX]: { load: 90 } } } })`);
    await before;
    run('__delay.coach_student_programmes = 0');
    assert.equal(await run(prescRead), 90, 'la réponse périmée (80 kg) n\'a pas été gardée');
  }));

  // ── 2. Programme du site rouvert dans l'app : une copie par élève ──

  const SENT = (load, name = 'Programme du site') => ({ name, sessions: [{ key: 'a', label: 'Séance A', color: '#34C759',
    exercises: [{ name: 'Squat barre', sets: 4, repMax: 8, load }] }] });

  test('coach relecture : même programme du site rouvert depuis deux élèves, deux copies, aucune écrasée', () => {
    reset();
    const r = val(`(() => {
      const a = coachCopySent(data, 'w_site1', ${j(SENT(80))}, 1000, 'stu1');
      data.programmes[a].exercises.a[0].load = 85;   // modifié pour Léo, pas renvoyé
      const b = coachCopySent(data, 'w_site1', ${j(SENT(60))}, 1000, 'stu2');
      return { a, b, la: data.programmes[a].exercises.a[0].load, lb: data.programmes[b].exercises.a[0].load,
        backA: coachLocalOfSent('w_site1', data, 'stu1'), backB: coachLocalOfSent('w_site1', data, 'stu2'),
        to: [data.userProgrammes[a].sentTo, data.userProgrammes[b].sentTo] };
    })()`);
    assert.notEqual(r.a, r.b, 'une copie par élève');
    assert.equal(r.la, 85, 'les modifications faites pour Léo restent');
    assert.equal(r.lb, 60, 'la copie de Max a sa version à lui');
    assert.equal(r.backA, r.a, 'retour par Léo : sa copie, pas celle de Max');
    assert.equal(r.backB, r.b);
    assert.deepEqual(r.to, ['stu1', 'stu2']);
  });

  test('coach relecture : copie modifiée sans renvoi reconnue (question avant d\'écraser), pas après un renvoi', () => withServer(async () => {
    const r = await run(`(async () => {
      const id = coachCopySent(data, 'w_site1', ${j(SENT(80))}, 1000, 'stu1');
      const fresh = coachCopyModified(data, id);
      data.programmes[id].exercises.a[0].load = 85;
      const edited = coachCopyModified(data, id);
      data.programmes[id].exercises.a[0].consigne = 'Descends lentement';   // consigne gardée par l'écran Envoyer : pas une modification
      data.programmes[id].exercises.a[0].load = 85;
      __answers.coach_send_programme = null;
      await coachSendProgramme('stu1', id, { prog: '', ex: { a: {} }, presc: {} });
      const afterSend = coachCopyModified(data, id);
      data.userProgrammes[id].consigne = 'Trois séances par semaine';
      const consigneOnly = coachCopyModified(data, id);
      return { fresh, edited, afterSend, consigneOnly, sentId: __calls.find(c => c[0] === 'coach_send_programme')[1].prog_id };
    })()`);
    assert.equal(r.fresh, false, 'copie tout juste faite : rien à protéger');
    assert.equal(r.edited, true, 'charge changée sans renvoi : modifiée');
    assert.equal(r.sentId, 'w_site1', 'renvoyée sous l\'identifiant du site');
    assert.equal(r.afterSend, false, 'renvoyée à son élève : plus rien de non envoyé');
    assert.equal(r.consigneOnly, false, 'les consignes ne comptent pas');
  }));

  test('coach relecture : copie d\'avant la règle (sans élève) reprise par le premier élève, gardée par sanitizeData', () => {
    reset();
    const r = val(`(() => {
      const old = coachCopySent(data, 'w_site1', ${j(SENT(80))}, 1000);
      delete data.userProgrammes[old].sentTo; delete data.userProgrammes[old].sentHash;
      const legacyModified = coachCopyModified(data, old);
      const first = coachLocalOfSent('w_site1', data, 'stu1');
      const again = coachCopySent(data, 'w_site1', ${j(SENT(80))}, 2000, 'stu1');
      const other = coachLocalOfSent('w_site1', data, 'stu2');
      const up = data.userProgrammes[old];
      const clean = sanitizeData({ ...data, userProgrammes: { ...data.userProgrammes,
        u_bad: { name: 'X', sessions: {}, sentId: 'w_x', sentTo: '<img>', sentHash: 'h'.repeat(40) } } }).userProgrammes;
      return { old, legacyModified, first, again, other, sentTo: up.sentTo, kept: [clean[old].sentTo, typeof clean[old].sentHash],
        bad: ['sentTo' in clean.u_bad, 'sentHash' in clean.u_bad] };
    })()`);
    assert.equal(r.legacyModified, true, 'sans empreinte : on ne sait pas, la question sera posée');
    assert.equal(r.first, r.old, 'reprise par le premier élève');
    assert.equal(r.again, r.old, 'remise à jour en place, pas de doublon');
    assert.equal(r.sentTo, 'stu1');
    assert.equal(r.other, null, 'un autre élève aura sa propre copie');
    assert.deepEqual(r.kept, ['stu1', 'string']);
    assert.deepEqual(r.bad, [false, false], 'élève ou empreinte illisibles retirés');
  });

  // ── 3. Modèles de bilan : jamais en double ──────────────

  // Serveur des bilans : modèles enregistrés (TPLS), lecture lente comme sur un vrai réseau
  const seedCk = () => run(`(() => {
    globalThis.TPLS = [];
    __delay.coach_checkin_setup = 20;
    __answers.coach_checkin_setup = () => ({ templates: TPLS.slice() });
    __answers.coach_template_save = a => { const t = { id: 't' + (TPLS.length + 1), name: a.name, items: a.items }; TPLS.push(t); return t; };
    __answers.coach_checkin_send_now = () => ({ sent: 1 });
    __answers.coach_student_checkins = [];
  })()`);

  test('coach relecture : bilan fourni envoyé à deux élèves pendant une lecture, un seul modèle enregistré', () => withServer(async () => {
    seedCk();
    // Preuve de la relecture : envoi à A, arrivée sur la fiche de B (lecture en cours), « Envoyer un bilan » tout de suite
    const r = await aval(`(async () => {
      await coachCkSetupLoad();
      await coachCkSend('stu1', { starter: 0 });
      const p = coachCkSetupLoad({ minAge: 0 });
      await coachCkSetupLoad();   // l'action attend la lecture en cours
      const shown = (coachCk.templates || []).length ? 'mes modèles' : 'modèles fournis';
      const s2 = await coachCkSend('stu2', { starter: 0 });
      await p;
      return { shown, names: TPLS.map(t => t.name), s2 };
    })()`);
    assert.equal(r.shown, 'mes modèles', 'le coach voit son modèle, pas les modèles fournis');
    assert.deepEqual(r.names, ['Hebdo'], 'un seul modèle « Hebdo » sur le serveur');
    assert.equal(r.s2.ok, true);
  }));

  test('coach relecture : double toucher sur un bilan fourni, un seul enregistrement', () => withServer(async () => {
    seedCk();
    run('__delay.coach_template_save = 15');
    const r = await aval(`(async () => {
      const [a, b] = await Promise.all([coachCkSend('stu1', { starter: 1 }), coachCkSend('stu2', { starter: 1 })]);
      const ids = __calls.filter(c => c[0] === 'coach_checkin_send_now').map(c => c[1].template);
      return { a: a.ok, b: b.ok, saved: TPLS.length, same: ids[0] === ids[1] };
    })()`);
    assert.deepEqual(r, { a: true, b: true, saved: 1, same: true });
  }));

  test('coach relecture : 50 modèles, limite des 24 h, modèle supprimé : chacun son message', () => withServer(async () => {
    seedCk();
    run(`__answers.coach_template_save = { error: { message: 'too_many' } }`);
    const full = await run(`coachCkSend('stu1', { starter: 0 })`);
    assert.equal(full.kind, 'template_limit');
    assert.match(run(`coachErrorText('template_limit')`), /50 modèles de bilan/);
    assert.doesNotMatch(run(`coachErrorText('template_limit')`), /phase/);
    run(`TPLS.push({ id: 't9', name: 'Hebdo', items: checkinStarterItems(CHECKIN_STARTERS[0]) }); __answers.coach_checkin_send_now = { error: { message: 'rate_limited' } }`);
    const rate = await run(`coachCkSend('stu1', { template: 't9' })`);
    assert.equal(rate.kind, 'checkin_rate');
    assert.match(run(`coachErrorText('checkin_rate')`), /30 bilans envoyés sur 24 heures/);
    run(`__answers.coach_checkin_send_now = { error: { message: 'not_found' } }`);
    const gone = await run(`coachCkSend('stu1', { template: 't9' })`);
    assert.equal(gone.kind, 'checkin_gone');
    assert.doesNotMatch(run(`coachErrorText('checkin_gone')`), /code/);
  }));

  test('coach relecture : la limite des bilans ne compte que les envois qui partent (migration préparée)', () => {
    const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261208050000_bilan_limite_envoi.sql'), 'utf8');
    assert.match(sql, /if sent > 0 then\s+insert into private\.social_rate/);
    assert.match(sql, /ÉCRITE, PAS APPLIQUÉE/);
  });

  // ── 4. Invitation de 7 jours ────────────────────────────

  test('coach relecture : code repartagé seulement s\'il lui reste 6 jours, sa vraie fin dans le message', () => withServer(async () => {
    const DAY = 86_400_000, now = Date.now();
    run(`coach.state.invites = [{ code: 'HXFZMB3V', expires_at: ${now + 1.5 * DAY} }]`);
    assert.equal(run(`coachReusableInvite(${now})`), null, 'expire dans 36 h : un nouveau code est créé');
    run(`coach.state.invites = [{ code: 'HXFZMB3V', expires_at: ${now + 6.5 * DAY} }, { code: 'K7M2QX9P', expires_at: ${now + 2 * DAY} }]`);
    assert.equal(run(`coachReusableInvite(${now})`), 'HXFZMB3V');
    const txt = run(`coachInviteText('K7M2QX9P', ${now + 2 * DAY})`);
    assert.doesNotMatch(txt, /7 jours/, 'jamais « 7 jours » pour un code qui expire après-demain');
    assert.match(txt, /valable jusqu'au .+ à \d\d:\d\d\./);
    assert.match(run(`coachInviteText('K7M2QX9P')`), /valable 7 jours/, 'code tout juste créé : 7 jours');
    run(`__answers.coach_create_invite = { error: { message: 'rate_limited' } }`);
    const r = await run('coachCreateInvite()');
    assert.equal(r.kind, 'invite_rate');
    assert.match(run(`coachErrorText('invite_rate')`), /20 codes créés sur 24 heures/);
    assert.doesNotMatch(run(`coachErrorText('invite_rate')`), /une heure/);
  }));

  // ── Mineurs ─────────────────────────────────────────────

  test('coach relecture : plan diète à plusieurs, vraie cause d\'arrêt, élèves servis et refus nommés', () => withServer(async () => {
    run(`coach.state = cleanCoachState({ is_coach: true, students: ['a', 'b', 'c', 'd', 'e'].map(u => ({ user_id: u, username: 'el' + u })) })`);
    // Preuve de la relecture : a refuse (plans non acceptés), b arrête tout (limite), d et e passent
    const r = await aval(`(async () => {
      const res = { a: 'diet_not_accepted', b: 'send_rate', c: 'send_rate', d: 'ok', e: 'ok' };
      const q = await coachSendQueue(['a', 'b', 'c', 'd', 'e'], async u => (res[u] === 'ok' ? { ok: true } : { ok: false, kind: res[u] }), { workers: 3 });
      return { q, rep: dietSendReport(q, 5, u => 'el' + u) };
    })()`);
    assert.equal(r.q.rate, true);
    assert.equal(r.q.failed[0].kind, 'diet_not_accepted', 'le 1er refus n\'est pas la cause de l\'arrêt');
    assert.match(r.rep.message, /Limite d'envoi atteinte/, 'cause dite : la limite des 24 h');
    assert.doesNotMatch(r.rep.message, /Ton élève doit d'abord accepter/);
    assert.match(r.rep.message, /ela n'a pas encore accepté les plans de nutrition dans son app : décoché\./);
    assert.ok(r.rep.uncheck.includes('a'), 'élève sans accord décoché');
    assert.ok(!r.rep.uncheck.includes('b'), 'élève stoppé par la limite : reste coché');
    for (const u of r.q.sent) assert.ok(r.rep.uncheck.includes(u) && r.rep.message.includes('el' + u), 'élèves servis nommés et décochés');
    // Refus seuls, sans limite : nommés, rien ne reste coché pour rien
    const only = val(`dietSendReport({ sent: ['d'], failed: [{ uid: 'a', kind: 'diet_not_accepted' }, { uid: 'b', kind: 'diet_not_accepted' }], rate: false, left: 0 }, 3, u => 'el' + u)`);
    assert.equal(only.title, 'Envoyé à 1 sur 3');
    assert.equal(only.message, 'Reçu par eld. ela et elb n\'ont pas encore accepté les plans de nutrition dans leur app : décochés.');
  }));

  test('coach relecture : « introuvable » du planning, message du planning (pas celui des codes)', () => withServer(async () => {
    run(`__answers.coach_plan_save = { error: { message: 'not_found' } }; __answers.coach_plan_delete = { error: { message: 'not_found' } }`);
    const s = await run(`coachPlanSave('stu1', { id: 1, name: '', goal: 'mini_cut', start: '2026-11-09', weeks: 6, progName: null })`);
    const d = await run(`coachPlanDelete('stu1', 1)`);
    assert.equal(s.kind, 'plan_not_found');
    assert.equal(d.kind, 'plan_not_found');
    assert.doesNotMatch(run(`coachErrorText('plan_not_found')`), /code/);
  }));

  test('coach relecture : durée d\'une phase changée seule, comptée comme une saisie (« Ignorer la saisie ? »)', () => {
    // Feuille du planning : la durée est un <output> réglé par ± ; sheetFieldsState (js/ui/sheet.js) doit le lire
    const sheet = fs.readFileSync(path.join(ROOT, 'js/ui/sheet.js'), 'utf8');
    const ui = fs.readFileSync(path.join(ROOT, 'js/features/coach-plan-ui.js'), 'utf8');
    assert.match(sheet, /function sheetFieldsState[\s\S]{0,400}querySelectorAll\('input, textarea, select, output'\)/);
    assert.match(ui, /<output id="planWeeks"/);
    assert.match(ui, /guard: true/);
  });

  test('coach relecture : tuile des séances non vues, libellé sans « 7 jours » qu\'elle ne compte pas', () => {
    const ui = fs.readFileSync(path.join(ROOT, 'js/features/coach-progress-ui.js'), 'utf8');
    assert.doesNotMatch(ui, /séances? à voir/);
    assert.match(ui, /'séances non vues' : 'séance non vue'/);
  });

  test('coach relecture : envoi à plusieurs sans élève restant, jamais « envoyé à 0 élève »', () => {
    const ui = fs.readFileSync(path.join(ROOT, 'js/features/coach-ui.js'), 'utf8');
    const go = ui.slice(ui.indexOf("'coach-many-go'"), ui.indexOf("'coach-open-session'"));
    assert.ok(go.indexOf('if (!ids.length)') > 0 && go.indexOf('if (!ids.length)') < go.indexOf('coachSendMany('), 'rien d\'envoyé avant même d\'essayer');
    const diet = fs.readFileSync(path.join(ROOT, 'js/features/diet-week.js'), 'utf8');
    const dgo = diet.slice(diet.indexOf("'diet-send-go'"));
    assert.ok(dgo.indexOf('if (!ids.length)') > 0 && dgo.indexOf('if (!ids.length)') < dgo.indexOf('dietSendMany('));
  });

  test('coach relecture : migrations appliquées en production, en-tête à jour', () => {
    for (const m of ['20261207020000_declencheurs_push_journal', '20261207030000_signalement_doublon', '20261208010000_visio_occupe',
      '20261208020000_visio_notifications', '20261208030000_visio_manques', '20261208040000_grace_seance_minuit']) {
      const head = fs.readFileSync(path.join(ROOT, `supabase/migrations/${m}.sql`), 'utf8').split('\n').slice(0, 6).join(' ');
      assert.doesNotMatch(head, /PAS APPLIQUÉE/, m);
      assert.match(head.replace(/\s*--\s*/g, ' '), /APPLIQUÉE EN PRODUCTION/, m);
    }
  });
}
