"""Faux serveur du défi du mois (docs/DEFIS_MOIS.md, supabase/migrations/20261205010000_defis_officiels.sql).

FAKE_DEFI_MOIS est injecté APRÈS FAKE_ACCOUNT (tests/fake_account.py) : il ajoute ses RPC à __sb.extraRpc (aiguillées
par callCoach) sans retirer celles d'un autre faux serveur. Mêmes règles que la migration, vérifiées par
tests/sql/defis_officiels_test.sql : mois de Paris (ici l'horloge figée de la page), rejoindre seulement le mois en
cours, cumul jusqu'à 3 jours après la fin, plafond, classement seulement avec le social activé des deux côtés,
bilan du mois d'avant pour qui y a participé, badges des mois finis réussis.

État dans __sb.dm : defis ({ 'AAAA-MM': { title, exercise, measure, goal, per_day, blurb } }), parts ({ mois: { compte:
{ total, in_board, at } } }), crowd ({ mois: { n, onTime, board: [{ username, avatar, total }] } } : les autres
participants, comptés sans comptes réels ; ceux de board ont choisi le classement et activé le Social).
__sb.fail.defiMois = 'missing' (PGRST202 : serveur sans la migration) ou 'offline'.
Contenu par défaut : les 12 défis de supabase/contenu/defis_officiels_2027.json (DEFIS_2027).
"""
import json
import os

_HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_HERE, '..', 'supabase', 'contenu', 'defis_officiels_2027.json'), encoding='utf-8') as f:
    DEFIS_2027 = {d['month']: {k: v for k, v in d.items() if k != 'month'} for d in json.load(f)['defis']}

FAKE_DEFI_MOIS = r"""
(() => {
  const sb = window.__sb;
  if (!sb) return;
  const err = message => ({ data: null, error: { code: 'P0001', message, details: null, hint: null } });
  const dm = sb.dm = { defis: __DEFIS__, parts: {}, crowd: {} };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const daysIn = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
  const lastOf = m => `${m}-${String(daysIn(m)).padStart(2, '0')}`;
  const plusDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); const t = new Date(y, m - 1, d + n, 12); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const prevMonth = m => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };
  const socialOn = id => !!sb.so?.at?.[id];
  const json = m => ({ month: m, ...dm.defis[m], days: daysIn(m) });
  const parts = m => (dm.parts[m] ||= {});
  const crowd = m => dm.crowd[m] || { n: 0, onTime: 0, board: [] };
  const open = (m, grace) => {
    const t = today();
    if (!dm.defis[m] || `${m}-01` > t) return 'not_found';
    if (t > plusDays(lastOf(m), grace)) return 'closed';
    return null;
  };
  const state = me => {
    const t = today(), m = t.slice(0, 7);
    let current = null, last = null;
    if (dm.defis[m]) {
      const mine = parts(m)[me], cw = crowd(m), real = Object.entries(parts(m));
      const n = cw.n + real.length;
      current = { ...json(m), participants: n, joined: !!mine, my_total: mine?.total || 0, in_board: !!mine?.in_board,
        on_time_pct: null, my_rank: null, board: null };
      if (mine) {
        const D = daysIn(m), goal = dm.defis[m].goal;
        // Depuis le jour où chacun a rejoint (comme le serveur) : jours écoulés jusqu'à la veille, sur les jours qui restaient
        const sinceOf = p => { const d = new Date(p.at), s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return s < `${m}-01` ? `${m}-01` : s; };
        const span = s => D - Number(s.slice(8)) + 1, past = s => Number(t.slice(8)) - Number(s.slice(8));
        const ok = Math.round(cw.n * cw.onTime) + real.filter(([, p]) => p.total * span(sinceOf(p)) >= goal * past(sinceOf(p))).length;
        current.on_time_pct = Math.round(100 * ok / Math.max(n, 1));
        const all = [...cw.board.map(b => ({ ...b, id: null, in_board: true })), ...real.map(([id, p]) => ({ id, total: p.total, in_board: p.in_board,
          username: sb.profiles[id]?.username, avatar: sb.profiles[id]?.avatar_emoji || null, social: socialOn(id) }))];
        const rankOf = tot => 1 + all.filter(x => x.total > tot).length + (cw.ahead || 0);
        current.my_rank = rankOf(mine.total);
        if (socialOn(me)) {
          current.board = all.filter(x => x.in_board && x.username && (x.id === null || x.social))
            .map(x => ({ rank: rankOf(x.total), username: x.username, avatar: x.avatar || null, total: x.total, me: x.id === me }))
            .sort((a, b) => a.rank - b.rank).slice(0, 10);
        }
      }
    }
    const pm = prevMonth(m);
    if (dm.defis[pm] && parts(pm)[me]) {
      const cw = crowd(pm), real = Object.values(parts(pm)), n = cw.n + real.length, goal = dm.defis[pm].goal;
      const ok = Math.round(cw.n * (cw.success ?? 0)) + real.filter(p => p.total >= goal).length;
      last = { ...json(pm), my_total: parts(pm)[me].total, participants: n, success_pct: Math.round(100 * ok / Math.max(n, 1)), succeeded: parts(pm)[me].total >= goal };
    }
    const badges = Object.keys(dm.defis).filter(x => x < m && parts(x)[me] && parts(x)[me].total >= dm.defis[x].goal).sort();
    return { current, last, badges };
  };
  const fail = () => (sb.fail.defiMois === 'missing' ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.defi_mois_state', details: null, hint: null } }
    : sb.fail.defiMois === 'offline' ? { data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } } : null);
  const wrap = fn => (me, args) => fail() || fn(me, args || {});
  sb.extraRpc = { ...(sb.extraRpc || {}),
    defi_mois_state: wrap(me => state(me)),
    defi_mois_join: wrap((me, { month, board }) => {
      const e = open(month, 0); if (e) return err(e);
      parts(month)[me] ||= { total: 0, in_board: !!board && socialOn(me), at: Date.now() };
      return state(me);
    }),
    defi_mois_progress: wrap((me, { month, total }) => {
      const e = open(month, 3); if (e) return err(e);
      if (!parts(month)[me]) return err('not_found');
      // Plafond du serveur : par jour écoulé depuis qu'on a rejoint, plus un jour
      const j = new Date(parts(month)[me].at), t = today();
      const since = Math.max(1, j.getFullYear() * 100 + j.getMonth() + 1 === Number(month.replace('-', '')) ? j.getDate() : 1);
      const to = t > lastOf(month) ? daysIn(month) : Number(t.slice(8));
      const cap = (dm.defis[month].measure === 'time' ? 3600 : 2000) * Math.min(daysIn(month), to - since + 2);
      if (!Number.isInteger(total) || total < 0 || total > cap) return err('invalid_total');
      parts(month)[me].total = total; return null;
    }),
    defi_mois_board: wrap((me, { month, on_board }) => {
      const e = open(month, 0); if (e) return err(e);
      if (on_board && !socialOn(me)) return err('social_not_enabled');
      if (!parts(month)[me]) return err('not_found');
      parts(month)[me].in_board = !!on_board; return null;
    }),
    // Signaler ou bloquer depuis le classement, par le pseudo affiché : seulement quelqu'un que le classement montre
    defi_mois_report: wrap((me, { month, username, reason }) => {
      if (!['spam', 'harcelement', 'sexuel', 'violence', 'haine', 'autre'].includes(reason)) return err('invalid_reason');
      const e = open(month, 3); if (e) return err(e);
      if (!socialOn(me) || !crowd(month).board.some(b => b.username === username)) return err('not_found');
      (dm.reports ||= []).push({ me, month, username, reason }); return dm.reports.length;
    }),
    defi_mois_block: wrap((me, { month, username }) => {
      const e = open(month, 3); if (e) return err(e);
      const cw = crowd(month);
      if (!socialOn(me) || !cw.board.some(b => b.username === username)) return err('not_found');
      cw.board = cw.board.filter(b => b.username !== username); (dm.blocks ||= []).push({ me, username }); return null;
    }),
    defi_mois_leave: wrap((me, { month }) => { const e = open(month, 0); if (e) return err(e); delete parts(month)[me]; return null; }),
  };
})();
""".replace('__DEFIS__', json.dumps(DEFIS_2027, ensure_ascii=False))
