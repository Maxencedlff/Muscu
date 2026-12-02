"""Faux serveur des coachs du 04/12 (docs/COACHS_V2.md) : vérification des coachs, annuaire et demandes pour rejoindre,
coach qui redevient pratiquant. Règles de supabase/migrations/20261204010000_verification_coachs.sql,
20261204020000_annuaire_coachs.sql et 20261204030000_passage_coach.sql (vérifiées pour de vrai par tests/sql/).

FAKE_COACHS_V2 est injecté APRÈS FAKE_ACCOUNT (tests/fake_account.py) : il ajoute ses RPC à __sb.extraRpc (aiguillées
par callCoach) et sa fonction Edge à __sb.extraInvoke (coach-request-alert : alerte d'une demande, ou e-mail d'une
décision avec { decision }). Aucune requête ne sort ; aucun vrai secret ni vraie adresse (exemple.test).

État dans __sb.cv : dir ({ coach: fiche }), asks ([{ student, coach, status, at, decided }]), farewells ({ élève: adieu }),
admins (Set), mails ([{ to, status }]), stepdowns. Aides : __sb.dirList(coach, { city, online, specialties, max }) pose une
fiche ; __sb.ask(élève, coach) une demande ; __sb.makeAdmin(id) ; __sb.fail.dir = 'missing' (serveur sans l'annuaire),
__sb.fail.step = 'missing' (sans le passage), __sb.fail.verify = 'missing', __sb.fail.mail = 'send' (Resend refuse).
"""

FAKE_COACHS_V2 = r"""
(() => {
  const sb = window.__sb;
  if (!sb) return;
  const now = () => Date.now();
  const iso = t => new Date(t).toISOString();
  const err = message => ({ data: null, error: { code: 'P0001', message, details: null, hint: null } });
  const missing = fn => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}`, details: null, hint: null } });
  const co = sb.co, so = sb.so;
  const cv = sb.cv = { dir: {}, asks: [], farewells: {}, admins: new Set(), mails: [], stepdowns: [], tries: {} };
  const SPEC = ['muscu', 'force', 'masse', 'perte', 'forme', 'prepa', 'debutant', 'feminin', 'senior', 'nutrition'];
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const isCoach = id => !!co.coachAt[id];
  const blocked = (a, b) => sb.blockedBetween(a, b);
  const username = id => sb.profiles[id]?.username || null;
  const person = (id, since) => ({ user_id: id, username: username(id), avatar: sb.profiles[id]?.avatar_emoji || null, since: since == null ? null : iso(since) });
  const links = coach => co.links.filter(l => l.coach === coach).length;
  // Limite du palier : comme limitOf de fake_account.py (verrou allumé : la formule, 0 sans ; éteint : 50 au moins)
  const studentLimit = coach => {
    if (!isCoach(coach)) return 0;
    const m = /^com\.mdlf\.training\.(coach\w+)\./.exec(co.tierProduct[coach] || '');
    const lim = m ? { coach10: 10, coach20: 25, coach30: 50, coachmax: 100 }[m[1]] ?? 0 : 0;
    return window.__st && window.__st.paywallOn ? lim : Math.max(50, lim);
  };
  const dirLimit = coach => Math.min(studentLimit(coach), cv.dir[coach]?.max_students || Infinity);
  const open = coach => links(coach) < dirLimit(coach);
  const cardShown = (viewer, coach) => isCoach(coach) && ['declared', 'verified'].includes(co.cards?.[coach]?.status) && !blocked(viewer, coach);
  const visible = (viewer, coach) => viewer !== coach && !!cv.dir[coach]?.listed && !!username(coach) && isCoach(coach) && !blocked(viewer, coach)
    && !co.bans.some(r => r.coach === coach && r.student === viewer);
  const card = (viewer, coach) => { const d = cv.dir[coach]; return { user_id: coach, username: username(coach), avatar: sb.profiles[coach]?.avatar_emoji || null,
    city: d.city, online: d.online, specialties: d.specialties.slice(), badge: cardShown(viewer, coach), open: open(coach),
    asked: cv.asks.some(a => a.student === viewer && a.coach === coach && a.status === 'pending') }; };
  const meJson = me => { const d = cv.dir[me]; const sl = studentLimit(me);
    return { listed: !!d?.listed, city: d?.city ?? null, online: !!d?.online, specialties: d ? d.specialties.slice() : [], max_students: d?.max_students ?? null,
      tier_limit: sl, students: links(me), open: open(me),
      pending: cv.asks.filter(a => a.coach === me && a.status === 'pending' && !blocked(me, a.student)).length }; };
  const askJson = me => {
    const p = cv.asks.find(a => a.student === me && a.status === 'pending' && !blocked(me, a.coach));
    return { pending: p ? person(p.coach, p.at) : null,
      declined: cv.asks.filter(a => a.student === me && a.status === 'declined' && a.decided > now() - 30 * 86400_000 && !blocked(me, a.coach))
        .sort((a, b) => b.decided - a.decided).map(a => person(a.coach, a.decided)) };
  };
  const tries = (me, k, max, win) => { const t = (cv.tries[me + k] || []).filter(x => x > now() - win); if (t.length >= max) return false; cv.tries[me + k] = [...t, now()]; return true; };
  sb.dirList = (coach, { city = null, online = false, specialties = [], max = null, listed = true } = {}) => {
    cv.dir[coach] = { listed, city, online, specialties: specialties.slice(), max_students: max, at: now() };
  };
  sb.ask = (student, coach, at = now()) => { cv.asks = cv.asks.filter(a => !(a.student === student && a.status === 'pending')); cv.asks.push({ student, coach, status: 'pending', at, decided: null }); };
  sb.makeAdmin = id => { cv.admins.add(id); };
  // Lien créé (code, QR, demande acceptée) : plus de demande en attente pour cet élève
  const linkFn = sb.link;
  sb.link = (coachId, student, at) => { linkFn(coachId, student, at); cv.asks = cv.asks.filter(a => !(a.student === student && a.status === 'pending')); };

  const rpc = {
    coach_directory_me: me => (isCoach(me) ? meJson(me) : err('not_coach')),
    coach_directory_set: (me, { listed, city, online, specialties, max_students: max }) => {
      if (!isCoach(me)) return err('not_coach');
      if (listed && !username(me)) return err('username_required');
      const c = String(city || '').replace(/\s+/g, ' ').trim() || null;
      if (c && (c.length < 2 || c.length > 60)) return err('invalid_city');
      const sp = [...new Set(specialties || [])];
      if (sp.length > 4 || sp.some(k => !SPEC.includes(k))) return err('invalid_specialty');
      if (max != null && (max < 1 || max > 1000)) return err('invalid_limit');
      if (listed && !c && !online) return err('place_required');
      if (!tries(me, 'dir', 60, 86400_000)) return err('rate_limited');
      cv.dir[me] = { listed: !!listed, city: c, online: !!online, specialties: sp.sort(), max_students: max ?? null, at: now() };
      return meJson(me);
    },
    coach_directory_search: (me, { q, specialty, city, online_only, age_ok, page = 0 }) => {
      if (age_ok !== true) return err('age_required');
      if (specialty && !SPEC.includes(specialty)) return err('invalid_specialty');
      const qn = norm(String(q || '').replace('@', '')), cn = norm(city);
      const hits = Object.keys(cv.dir).filter(id => visible(me, id)
        && (!qn || username(id).includes(qn)) && (!cn || norm(cv.dir[id].city).includes(cn))
        && (!specialty || cv.dir[id].specialties.includes(specialty)) && (!online_only || cv.dir[id].online))
        .map(id => card(me, id)).sort((a, b) => (b.badge - a.badge) || (b.open - a.open) || (a.username < b.username ? -1 : 1));
      const pg = Math.max(0, Math.min(page || 0, 9));
      return { coaches: hits.slice(pg * 30, pg * 30 + 30), more: hits.length > pg * 30 + 30 && pg < 9 };
    },
    coach_directory_card: (me, { coach, age_ok }) => (age_ok !== true ? err('age_required') : visible(me, coach) ? card(me, coach) : err('not_found')),
    student_join_state: me => askJson(me),
    coach_join_ask: (me, { coach, age_ok }) => {
      if (!username(me)) return err('username_required');
      if (age_ok !== true) return err('age_required');
      if (!visible(me, coach)) return err('not_found');
      const cur = sb.linkOf(me)?.coach;
      if (cur === coach) return askJson(me);
      if (cur) return err('already_coached');
      if (cv.asks.some(a => a.student === me && a.coach === coach && a.status === 'declined' && a.decided > now() - 30 * 86400_000)) return err('declined');
      if (cv.asks.some(a => a.student === me && a.coach === coach && a.status === 'pending')) return askJson(me);
      if (!open(coach)) return err('coach_full');
      if (!tries(me, 'ask', 10, 86400_000)) return err('rate_limited');
      cv.asks = cv.asks.filter(a => !(a.student === me && (a.status === 'pending' || a.coach === coach)));
      cv.asks.push({ student: me, coach, status: 'pending', at: now(), decided: null });
      return askJson(me);
    },
    coach_join_cancel: me => { cv.asks = cv.asks.filter(a => !(a.student === me && a.status === 'pending')); return askJson(me); },
    coach_join_inbox: me => {
      if (!isCoach(me)) return err('not_coach');
      return { requests: cv.asks.filter(a => a.coach === me && a.status === 'pending' && !blocked(me, a.student)).sort((a, b) => a.at - b.at).map(a => person(a.student, a.at)), open: open(me) };
    },
    coach_join_answer: (me, { student, accept }) => {
      if (!isCoach(me)) return err('not_coach');
      const a = cv.asks.find(x => x.student === student && x.coach === me && x.status === 'pending');
      if (!a || blocked(me, student)) return err('not_found');
      if (!accept) { a.status = 'declined'; a.decided = now(); return { accepted: false, student: person(student, null) }; }
      const cur = sb.linkOf(student)?.coach;
      if (cur && cur !== me) { cv.asks = cv.asks.filter(x => x !== a); return err('already_coached'); }
      if (!cur) { if (links(me) >= dirLimit(me)) return err('tier_full'); co.bans = co.bans.filter(r => !(r.coach === me && r.student === student)); sb.link(me, student); }
      cv.asks = cv.asks.filter(x => x.student !== student);
      return { accepted: true, student: person(student, sb.linkOf(student).at) };
    },
    coach_step_down: me => {
      if (!isCoach(me)) return err('not_coach');
      const mine = co.links.filter(l => l.coach === me).map(l => l.student);
      for (const s of mine) {
        cv.farewells[s] = { coach: me, name: username(me), at: now(), cover_until: window.__st?.paywallOn && co.tierProduct[me] ? now() + 7 * 86400_000 : null, seen: false };
        sb.cutLink(s);
      }
      co.bans = co.bans.filter(r => r.coach !== me);
      co.invites = co.invites.filter(i => i.coach !== me || i.permanent);
      if (co.cards?.[me] && ['declared', 'verified'].includes(co.cards[me].status)) delete co.cards[me];
      delete cv.dir[me];
      cv.asks = cv.asks.filter(a => a.coach !== me);
      delete co.requests[me];
      delete co.coachAt[me];
      cv.stepdowns.push({ user: me, students: mine.length, at: now() });
      const m = /^com\.mdlf\.training\.coach\w+\.(monthly|yearly)$/.test(co.tierProduct[me] || '') ? co.tierProduct[me] : null;
      return { students: mine.length, coach_product: m };
    },
    student_farewell: me => {
      const f = cv.farewells[me];
      if (!f || f.seen || f.at < now() - 90 * 86400_000 || sb.linkOf(me)?.coach === f.coach) return null;
      return { name: f.name, at: iso(f.at), cover_until: f.cover_until && f.cover_until > now() ? iso(f.cover_until) : null };
    },
    student_farewell_seen: me => { if (cv.farewells[me]) cv.farewells[me].seen = true; return null; },
    admin_coach_queue: me => {
      if (!cv.admins.has(me)) return err('not_found');
      const reqs = Object.entries(co.requests).map(([id, r]) => ({ id, ...r }));
      const eaps = n => (/^\d{2}[\dAB]\d{2}ED\d{4,5}$/.test(n) ? 'https://recherche-educateur.sports.gouv.fr/CartePro/' + n : 'https://recherche-educateur.sports.gouv.fr');
      return {
        pending: reqs.filter(r => r.status === 'pending').sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).map(r => ({ user_id: r.id, username: username(r.id),
          avatar: sb.profiles[r.id]?.avatar_emoji || null, card_name: r.card_name, card_number: r.card_number, diploma: r.diploma, created_at: r.created_at, eaps_url: eaps(r.card_number) })),
        decided: reqs.filter(r => ['approved', 'rejected'].includes(r.status) && r.decided_at && Date.parse(r.decided_at) > now() - 30 * 86400_000)
          .sort((a, b) => Date.parse(b.decided_at) - Date.parse(a.decided_at)).map(r => ({ user_id: r.id, username: username(r.id), card_name: r.card_name,
            status: r.status, reason: r.reason, decided_at: r.decided_at, mailed: !!r.mailed })),
        me };
    },
    admin_coach_decide: (me, { target, decision, reason }) => {
      if (!cv.admins.has(me)) return err('not_found');
      if (!['approve', 'reject'].includes(decision)) return err('invalid_decision');
      const why = String(reason || '').replace(/\s+/g, ' ').trim();
      if (decision === 'reject' && (why.length < 5 || why.length > 500)) return err('reason_required');
      const r = co.requests[target];
      if (!r || r.status !== 'pending') return err('not_pending');
      if (decision === 'approve') sb.makeCoach(target); else sb.rejectCoach(target, why);
      r.mailed = false;
      return { ...r, is_coach: isCoach(target), user_id: target, mailed: false };
    },
  };
  sb.extraRpc = { ...(sb.extraRpc || {}), ...Object.fromEntries(Object.entries(rpc).map(([fn, f]) => [fn, (me, args) => {
    const m = fn.startsWith('admin_') ? sb.fail.verify : ['coach_step_down', 'student_farewell', 'student_farewell_seen'].includes(fn) ? sb.fail.step : sb.fail.dir;
    if (m === 'missing') return missing(fn);
    return f(me, args || {});
  }])) };

  // coach-request-alert : alerte d'une nouvelle demande (comme fake_account) ou e-mail d'une décision
  sb.extraInvoke = { ...(sb.extraInvoke || {}), 'coach-request-alert': (body, fail) => {
    if (!sb.session) return fail(401, { error: 'auth' });
    const target = typeof body.decision === 'string' && /^[0-9a-f-]{36}$/i.test(body.decision) ? body.decision.toLowerCase() : null;
    if (!target) { co.alerts++; return { data: { ok: true, notified: true }, error: null }; }
    if (!cv.admins.has(sb.meId())) return { data: { ok: true, mailed: false, why: 'not_found' }, error: null };
    const r = co.requests[target];
    if (!r || !['approved', 'rejected'].includes(r.status) || r.mailed) return { data: { ok: true, mailed: false, why: 'nothing' }, error: null };
    if (sb.fail.mail === 'send') return { data: { ok: true, mailed: false, why: 'send' }, error: null };
    r.mailed = true;
    cv.mails.push({ to: sb.users[target]?.email || null, status: r.status, reason: r.reason || null });
    return { data: { ok: true, mailed: true }, error: null };
  } };
})();
"""
