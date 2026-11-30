"""Faux serveur de la visio (docs/VISIO.md), injecté APRÈS FAKE_ACCOUNT (tests/fake_account.py) et le faux serveur des
bilans : RPC visio_* posées sur __sb.extraRpc avec les règles de supabase/migrations/20261201010000_visio.sql (coach
encore coach, élève lié, aucun blocage, sonnerie de 45 s, fenêtre pour rejoindre, créneau, chevauchement, 10 à venir),
fonction Edge visio-turn (__sb.extraInvoke : identifiants FACTICES vers un relais injoignable en 127.0.0.1, aucune
requête ne sort ; les deux pages se relient par leurs adresses locales), et canaux Realtime (__sb.channelImpl) avec les
mêmes droits que les politiques de realtime.messages.

Deux pages (l'app et le site, chacune son faux serveur) : le test les relie lui-même (VisioRelay) en recopiant les
appels d'un faux serveur à l'autre (__sb.vi.calls, champ rev) et les messages des canaux (__visioOutbox → __visioDeliver),
__sb.vi.quota = true : plafond du relais atteint (visio_call et visio-turn refusent, quota),
avec la correspondance des identifiants de comptes d'une page à l'autre. __sb.fail.visio = 'missing' : serveur sans la
visio (PGRST202).
"""
import time

FAKE_VISIO = r"""
(() => {
  const sb = window.__sb, co = sb.co, so = sb.so, now = () => Date.now();
  const vi = sb.vi = { calls: [], turn: 0, sent: [] };
  const err = m => ({ data: null, error: { code: 'P0001', message: m, details: null, hint: null } });
  const missing = fn => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}`, details: null, hint: null } });
  const uuid = () => crypto.randomUUID();
  const blocked = (a, b) => so.blocks.some(k => (k.blocker === a && k.blocked === b) || (k.blocker === b && k.blocked === a));
  const pairOk = (s, c) => co.links.some(l => l.student === s && l.coach === c) && !!co.coachAt[c] && !blocked(s, c);
  const state = c => {
    const t = now();
    if (c.state === 'ringing' && c.createdAt < t - 45_000) return 'missed';
    if (c.state === 'live' && (c.answeredAt || c.createdAt) < t - 3 * 3600_000) return 'ended';
    if (c.state === 'proposed' && c.startsAt < t) return 'expired';
    if (c.state === 'accepted' && c.startsAt + (c.durationMin + 30) * 60_000 < t) return 'past';
    return c.state;
  };
  const joinable = c => pairOk(c.student, c.coach) && (['ringing', 'live'].includes(state(c))
    || (state(c) === 'accepted' && now() >= c.startsAt - 600_000 && now() <= c.startsAt + (c.durationMin + 30) * 60_000));
  const json = (c, me) => ({ id: c.id, kind: c.kind, state: state(c), with: me === c.coach ? c.student : c.coach, as_coach: me === c.coach,
    mine: (me === c.coach) === c.byCoach, starts_at: new Date(c.startsAt).toISOString(), duration_min: c.durationMin,
    created_at: new Date(c.createdAt).toISOString(), answered_at: c.answeredAt ? new Date(c.answeredAt).toISOString() : null });
  const pair = (me, student) => {
    const l = student == null ? co.links.find(x => x.student === me) : co.links.find(x => x.student === student && x.coach === me);
    return l && pairOk(l.student, l.coach) ? { s: l.student, c: l.coach, asCoach: student != null } : null;
  };
  const mineCall = (me, id) => { const c = vi.calls.find(x => x.id === id && (x.student === me || x.coach === me)); return c && pairOk(c.student, c.coach) ? c : null; };
  const touch = c => { c.rev = (c.rev || 0) + 1; return c; };
  const rpc = {
    visio_list: me => ({ calls: vi.calls.filter(c => (c.student === me || c.coach === me) && pairOk(c.student, c.coach)
      && (['ringing', 'live', 'proposed', 'accepted'].includes(state(c)) || (c.kind === 'scheduled' && ['declined', 'cancelled'].includes(state(c)) && c.startsAt > now())))
      .sort((a, b) => a.startsAt - b.startsAt).map(c => json(c, me)) }),
    visio_call: (me, { student = null } = {}) => {
      const p = pair(me, student); if (!p) return err('not_found');
      if (vi.quota) return err('quota');   // plafond du relais du mois (__sb.vi.quota = true)
      for (const c of vi.calls) if (c.student === p.s && c.coach === p.c && c.kind === 'instant' && ['ringing', 'live'].includes(c.state)) touch(Object.assign(c, { state: 'ended', endedAt: now() }));
      const c = touch({ id: uuid(), student: p.s, coach: p.c, kind: 'instant', state: 'ringing', byCoach: p.asCoach, startsAt: now(), durationMin: 30, createdAt: now(), answeredAt: null });
      vi.calls.push(c); return json(c, me);
    },
    visio_answer: (me, { call, accept }) => {
      const c = mineCall(me, call);
      if (!c || c.kind !== 'instant' || state(c) !== 'ringing' || (me === c.coach) === c.byCoach) return err('not_found');
      touch(Object.assign(c, accept ? { state: 'live', answeredAt: now() } : { state: 'declined', endedAt: now() }));
      return json(c, me);
    },
    visio_join: (me, { call }) => {
      const c = mineCall(me, call);
      if (!c || !joinable(c) || state(c) === 'ringing') return err('not_found');
      if (c.state === 'accepted') touch(Object.assign(c, { state: 'live', answeredAt: now() }));
      return json(c, me);
    },
    visio_hangup: (me, { call }) => {
      const c = mineCall(me, call); if (!c) return err('not_found');
      if (!['ringing', 'live'].includes(state(c))) return null;
      touch(Object.assign(c, c.kind === 'scheduled' ? { state: 'accepted' } : { state: 'ended', endedAt: now() }));
      return null;
    },
    visio_propose: (me, { student, starts_at, duration_min }) => {
      const p = student ? pair(me, student) : null; if (!p) return err('not_found');
      const at = Date.parse(starts_at);
      if (!Number.isInteger(duration_min) || duration_min < 15 || duration_min > 120 || !(at >= now() + 300_000) || at > now() + 60 * 86400_000) return err('invalid_slot');
      if (vi.calls.some(c => c.coach === p.c && c.kind === 'scheduled' && ['proposed', 'accepted', 'live'].includes(c.state)
        && c.startsAt < at + duration_min * 60_000 && at < c.startsAt + c.durationMin * 60_000)) return err('overlap');
      if (vi.calls.filter(c => c.student === p.s && c.coach === p.c && c.kind === 'scheduled' && ['proposed', 'accepted'].includes(c.state) && c.startsAt > now()).length >= 10) return err('too_many');
      const c = touch({ id: uuid(), student: p.s, coach: p.c, kind: 'scheduled', state: 'proposed', byCoach: true, startsAt: at, durationMin: duration_min, createdAt: now(), answeredAt: null });
      vi.calls.push(c); return json(c, me);
    },
    visio_respond: (me, { call, accept }) => {
      const c = mineCall(me, call);
      if (!c || me !== c.student || state(c) !== 'proposed') return err('not_found');
      touch(Object.assign(c, { state: accept ? 'accepted' : 'declined', answeredAt: now() }));
      return json(c, me);
    },
    visio_cancel: (me, { call }) => {
      const c = mineCall(me, call); if (!c || c.kind !== 'scheduled') return err('not_found');
      if (['proposed', 'accepted', 'live'].includes(state(c))) touch(Object.assign(c, { state: 'cancelled', endedAt: now() }));
      return null;
    },
  };
  const wrapped = Object.fromEntries(Object.entries(rpc).map(([fn, f]) => [fn, (me, a) => (sb.fail.visio === 'missing' ? missing(fn) : f(me, a || {}))]));
  sb.extraRpc = { ...(sb.extraRpc || {}), ...wrapped };
  // visio-turn : participant d'un appel joignable, identifiants FACTICES vers un relais local injoignable
  sb.extraInvoke = { ...(sb.extraInvoke || {}), 'visio-turn': async (body, fail) => {
    if (!sb.session) return fail(401, { error: 'auth' });
    const c = vi.calls.find(x => x.id === body.call_id && (x.student === sb.meId() || x.coach === sb.meId()));
    if (!c || !joinable(c)) return fail(404, { error: 'not_found' });
    if (vi.quota) return fail(503, { error: 'quota' });
    vi.turn++;
    return { data: { iceServers: [{ urls: ['turn:127.0.0.1:9?transport=udp'], username: 'faux-utilisateur', credential: 'faux-mot-de-passe' }], policy: 'all', ttl: 1200 }, error: null };
  } };
  // Canaux Realtime : mêmes droits que visio_rls.can_listen / can_send ; messages relayés par le test
  window.__visioOutbox = [];
  const subs = [];
  const canListen = topic => { const me = sb.meId(); const m = /^(visio|visio-u):(.+)$/.exec(topic); if (!me || !m) return false;
    if (m[1] === 'visio-u') return m[2] === me; const c = vi.calls.find(x => x.id === m[2]); return !!c && (c.student === me || c.coach === me) && joinable(c); };
  const canSend = topic => { const me = sb.meId(); const m = /^(visio|visio-u):(.+)$/.exec(topic); if (!me || !m) return false;
    if (m[1] === 'visio') return canListen(topic);
    return co.links.some(l => ((l.student === me && l.coach === m[2]) || (l.coach === me && l.student === m[2])) && pairOk(l.student, l.coach)); };
  window.__visioDeliver = msg => { for (const h of subs) if (h.topic === msg.topic && h.ok && h.event === msg.event) h.cb({ type: 'broadcast', event: msg.event, payload: msg.payload }); };
  sb.channelImpl = (topic, opts) => {
    const ch = { topic, ok: false, handlers: [],
      on(type, filter, cb) { const h = { topic, event: filter.event, cb, ok: false }; this.handlers.push(h); subs.push(h); return this; },
      subscribe(cb) { setTimeout(() => { const ok = opts?.config?.private === true && canListen(topic); this.ok = ok; for (const h of this.handlers) h.ok = ok; cb?.(ok ? 'SUBSCRIBED' : 'CHANNEL_ERROR'); }, 20); return this; },
      async send({ event, payload }) { if (!this.ok || !canSend(topic)) return 'error'; window.__visioOutbox.push({ topic, event, payload }); vi.sent.push(payload?.t || event); return 'ok'; },
      async httpSend(event, payload) { if (opts?.config?.private !== true || !canSend(topic)) throw new Error('403'); window.__visioOutbox.push({ topic, event, payload }); vi.sent.push(payload?.t || event); return { success: true }; },
      _close() { for (const h of this.handlers) { const i = subs.indexOf(h); if (i >= 0) subs.splice(i, 1); } this.ok = false; },
    };
    return ch;
  };
})();
"""


class VisioRelay:
    """Relie deux pages qui ont chacune leur faux serveur : appels recopiés (rev la plus haute gagne) et messages des canaux
    livrés à l'autre page. ids : correspondance des comptes { id dans la page A : id dans la page B }."""

    def __init__(self, a, b, ids):
        self.pages = [a, b]
        self.maps = [dict(ids), {v: k for k, v in ids.items()}]   # A → B, B → A

    def _map(self, i, uid):
        return self.maps[i].get(uid, uid)

    def pump(self):
        for i, page in enumerate(self.pages):
            other, j = self.pages[1 - i], i
            calls = page.evaluate('__sb.vi.calls')
            mine = {c['id']: c for c in other.evaluate('__sb.vi.calls')}
            push = []
            for c in calls:
                c2 = dict(c, student=self._map(j, c['student']), coach=self._map(j, c['coach']))
                if c['id'] not in mine or (mine[c['id']].get('rev') or 0) < (c.get('rev') or 0):
                    push.append(c2)
            if push:
                other.evaluate("""cs => { for (const c of cs) { const i = __sb.vi.calls.findIndex(x => x.id === c.id);
                    if (i >= 0) __sb.vi.calls[i] = c; else __sb.vi.calls.push(c); } }""", push)
            out = page.evaluate('__visioOutbox.splice(0)')
            for m in out:
                kind, _, rest = m['topic'].partition(':')
                topic = f'{kind}:{self._map(j, rest)}' if kind == 'visio-u' else m['topic']
                other.evaluate('m => __visioDeliver(m)', dict(m, topic=topic))

    def wait(self, cond, timeout=20.0, what=''):
        """Fait tourner le relais jusqu'à ce que cond() soit vrai ; False au bout de timeout secondes."""
        end = time.time() + timeout
        while time.time() < end:
            self.pump()
            if cond():
                return True
            for p in self.pages:
                p.wait_for_timeout(60)
        return False
