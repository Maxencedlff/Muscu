-- ═══════════════════════════════════════════════════════════
--  Vérification des coachs en un geste (02/12/2026, demande de Maxence). Contrat : docs/COACHS_V2.md, « 1. Vérification ».
--  ÉCRITE, PAS APPLIQUÉE EN PRODUCTION (feu vert de Maxence attendu). À appliquer après toutes les migrations
--  précédentes du dépôt. Retour arrière : supabase/rollback/20261204010000_verification_coachs_down.sql.
--
--  Avant : la demande du rôle coach (public.coach_requests, 20261030000000_payant_tarifs.sql) se validait dans
--  l'éditeur SQL (private.approve_coach / reject_coach), et le coach n'apprenait la réponse qu'en rouvrant l'app.
--
--  1. ADMINISTRATEURS. private.admins (user_id) : les comptes qui peuvent vérifier. Aucun compte n'y est mis par
--     cette migration ; Maxence s'ajoute par une commande lancée à part (voir en bas). Rien n'est lisible par l'API.
--  2. ÉCRAN DE VÉRIFICATION (site du coach, coach.mdlf.app/#/verification) : deux RPC réservées aux
--     administrateurs (un autre compte reçoit not_found, comme si rien n'existait) :
--     - admin_coach_queue() : demandes en attente (pseudo, nom sur la carte, numéro, diplôme, date, lien de la fiche
--       officielle EAPS quand le numéro a la forme d'une carte du portail, sinon la page de recherche) et décisions
--       des 30 derniers jours avec l'état de l'e-mail au coach ;
--     - admin_coach_decide(target, decision, reason) : 'approve' (private.approve_coach, inchangée : rôle et code
--       permanent) ou 'reject' (private.reject_coach, motif de 5 à 500 caractères, montré au coach). Seulement une
--       demande en attente (not_pending sinon : deux onglets ne décident pas deux fois). Chaque décision est
--       notée dans private.admin_log. 300 décisions par heure au plus.
--     Le lien EAPS n'est qu'un lien : aucune lecture automatique du site du ministère.
--  3. E-MAIL AU COACH. coach_requests.decision_mailed_at : posé quand l'e-mail de la décision est parti. La fonction
--     Edge coach-request-alert (mode { decision: <uuid> }) prend la décision par srv_coach_decision_claim (clé
--     serveur seulement : vérifie que l'appelant est administrateur, que la décision existe et n'a pas encore été
--     envoyée, rend l'adresse du compte), envoie par Resend, et rend le jeton en cas d'échec
--     (srv_coach_decision_release) : l'écran propose alors « Renvoyer l'e-mail ». Une décision prise dans l'éditeur
--     SQL apparaît aussi dans les décisions récentes, e-mail à envoyer.
--  4. Côté coach, rien de nouveau au serveur : coach_request_state() donnait déjà le statut et le motif.
-- ═══════════════════════════════════════════════════════════

-- ── 1. Administrateurs ──────────────────────────────────────

create table private.admins (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  note     text check (char_length(note) <= 200)
);
revoke all on private.admins from public, anon, authenticated, service_role;

create table private.admin_log (
  id      bigint generated always as identity primary key,
  admin   uuid references auth.users(id) on delete set null,
  action  text not null check (action in ('coach_approve', 'coach_reject')),
  target  uuid references auth.users(id) on delete set null,
  detail  text check (char_length(detail) <= 500),
  at      timestamptz not null default now()
);
create index admin_log_at on private.admin_log (at);
revoke all on private.admin_log from public, anon, authenticated, service_role;

create function private.is_admin(uid uuid) returns boolean
  language sql stable set search_path = '' as
$$ select uid is not null and exists (select 1 from private.admins a where a.user_id = uid) $$;

-- Appelant administrateur, sinon not_found (l'écran n'existe pas pour les autres)
create function private.require_admin() returns uuid
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if not private.is_admin(me) then raise exception 'not_found' using errcode = 'P0001'; end if;
  return me;
end
$$;

-- ── 2. E-mail de la décision ────────────────────────────────

alter table public.coach_requests add column decision_mailed_at timestamptz;

-- Statut changé (décision dans l'écran ou dans l'éditeur SQL, demande refaite) : l'e-mail de la décision est « à envoyer »
create function private.coach_request_mail_reset() returns trigger
  language plpgsql set search_path = '' as
$$
begin
  if new.status is distinct from old.status then new.decision_mailed_at := null; end if;
  return new;
end
$$;
create trigger coach_requests_mail_reset before update of status on public.coach_requests
  for each row execute function private.coach_request_mail_reset();

-- Lien de vérification : la fiche de la carte quand le numéro a la forme d'une carte du portail EAPS, sinon la
-- page de recherche (le site du ministère, sans aucune lecture automatique)
create function private.eaps_url(card_number text) returns text
  language sql immutable set search_path = '' as
$$
  select case when card_number ~ '^[0-9]{2}[0-9AB][0-9]{2}ED[0-9]{4,5}$'
    then 'https://recherche-educateur.sports.gouv.fr/CartePro/' || card_number
    else 'https://recherche-educateur.sports.gouv.fr' end
$$;

-- ── 3. RPC de l'écran de vérification ───────────────────────

create function public.admin_coach_queue() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare me uuid := private.require_admin();
begin
  return jsonb_build_object(
    'pending', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', r.user_id, 'username', p.username, 'avatar', p.avatar_emoji,
        'card_name', r.card_name, 'card_number', r.card_number, 'diploma', r.diploma,
        'created_at', r.created_at, 'eaps_url', private.eaps_url(r.card_number))
        order by r.created_at)
      from public.coach_requests r left join public.user_profiles p using (user_id)
      where r.status = 'pending'), '[]'::jsonb),
    'decided', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', d.user_id, 'username', d.username, 'avatar', d.avatar, 'card_name', d.card_name,
        'status', d.status, 'reason', d.reason, 'decided_at', d.decided_at, 'mailed', d.decision_mailed_at is not null)
        order by d.decided_at desc)
      from (select r.user_id, p.username, p.avatar_emoji as avatar, r.card_name, r.status, r.reason, r.decided_at, r.decision_mailed_at
              from public.coach_requests r left join public.user_profiles p using (user_id)
             where r.status in ('approved', 'rejected') and r.decided_at > now() - interval '30 days'
             order by r.decided_at desc limit 50) d), '[]'::jsonb),
    'me', me);
end
$$;

create function public.admin_coach_decide(target uuid, decision text, reason text default null) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me  uuid := private.require_admin();
  why text := btrim(regexp_replace(coalesce(admin_coach_decide.reason, ''), '\s+', ' ', 'g'));
  st  text;
begin
  if decision is null or decision not in ('approve', 'reject') then raise exception 'invalid_decision' using errcode = 'P0001'; end if;
  if decision = 'reject' and char_length(why) not between 5 and 500 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'admin_decide', 300, interval '1 hour');
  -- Une seule décision par demande, même depuis deux onglets : la ligne est verrouillée, puis relue
  select r.status into st from public.coach_requests r where r.user_id = target for update;
  if st is distinct from 'pending' then raise exception 'not_pending' using errcode = 'P0001'; end if;
  if decision = 'approve' then
    perform private.approve_coach(target, left('Vérifiée par l''écran de vérification le ' || to_char(now() at time zone 'Europe/Paris', 'DD/MM/YYYY')
                                               || case when why <> '' then ' : ' || why else '' end, 2000));
  else
    perform private.reject_coach(target, why);
  end if;
  update public.coach_requests r set decision_mailed_at = null where r.user_id = target;
  insert into private.admin_log (admin, action, target, detail)
    values (me, case decision when 'approve' then 'coach_approve' else 'coach_reject' end, target, nullif(left(why, 500), ''));
  return private.coach_request_json(target) || jsonb_build_object('user_id', target, 'mailed', false);
end
$$;

-- ── 4. Fonction Edge : prendre et rendre l'e-mail d'une décision (clé serveur seulement) ──

-- Rend { claimed, email, status, reason, username, card_name } et pose decision_mailed_at ; claimed faux si
-- l'appelant n'est pas administrateur, si la demande n'est pas décidée (validée ou refusée) ou si l'e-mail est
-- déjà parti, ou si le compte n'a pas d'adresse
create function public.srv_coach_decision_claim(p_admin uuid, p_user uuid) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  r   public.coach_requests;
  em  text;
  un  text;
begin
  if not private.is_admin(p_admin) then return jsonb_build_object('claimed', false, 'why', 'not_admin'); end if;
  select u.email into em from auth.users u where u.id = p_user;
  if em is null or em = '' then return jsonb_build_object('claimed', false, 'why', 'no_email'); end if;
  update public.coach_requests x set decision_mailed_at = now()
   where x.user_id = p_user and x.status in ('approved', 'rejected') and x.decision_mailed_at is null
  returning * into r;
  if r.user_id is null then return jsonb_build_object('claimed', false, 'why', 'nothing'); end if;
  select p.username into un from public.user_profiles p where p.user_id = p_user;
  return jsonb_build_object('claimed', true, 'email', em, 'status', r.status, 'reason', r.reason,
                            'username', un, 'card_name', r.card_name);
end
$$;

-- Envoi raté : l'e-mail redevient « à envoyer »
create function public.srv_coach_decision_release(p_user uuid) returns void
  language sql security definer set search_path = '' as
$$ update public.coach_requests x set decision_mailed_at = null where x.user_id = p_user $$;

-- ── Droits ──────────────────────────────────────────────────

revoke all on function private.is_admin(uuid) from public, anon, authenticated, service_role;
revoke all on function private.require_admin() from public, anon, authenticated, service_role;
revoke all on function private.eaps_url(text) from public, anon, authenticated, service_role;
revoke all on function private.coach_request_mail_reset() from public, anon, authenticated, service_role;
revoke all on function public.admin_coach_queue() from public, anon, authenticated, service_role;
revoke all on function public.admin_coach_decide(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.srv_coach_decision_claim(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.srv_coach_decision_release(uuid) from public, anon, authenticated, service_role;

grant execute on function public.admin_coach_queue() to authenticated;
grant execute on function public.admin_coach_decide(uuid, text, text) to authenticated;
grant execute on function public.srv_coach_decision_claim(uuid, uuid) to service_role;
grant execute on function public.srv_coach_decision_release(uuid) to service_role;

-- Administration (éditeur SQL) :
--   insert into private.admins (user_id, note) values ('<uuid de Maxence>', 'Maxence');   -- ouvre l'écran à ce compte
--   delete from private.admins where user_id = '<uuid>';                                 -- le referme
--   select * from private.admin_log order by at desc limit 50;                           -- décisions prises par l'écran
