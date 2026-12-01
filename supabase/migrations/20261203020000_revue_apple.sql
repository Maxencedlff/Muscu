-- Comptes de démo pour l'examen d'Apple (docs/REVUE_APPLE.md, section 3). PAS APPLIQUÉE EN PRODUCTION sans le feu vert
-- de Maxence.
--
-- Pourquoi : l'app se connecte par Apple, Google ou un code reçu par e-mail ; l'examinateur ne lit pas notre boîte.
-- Un compte de démo reçoit donc un code FIXE, valable pour son adresse seulement, échangé par la fonction Edge
-- review-signin contre une vraie session Supabase (lien magique généré côté serveur, jamais envoyé par e-mail).
--
-- 1. private.review_access : une ligne par compte de démo (adresse, compte, empreinte du code). L'empreinte est un
--    HMAC-SHA-256 calculé avec un secret de la fonction Edge (REVIEW_CODE_PEPPER) : la base seule ne permet pas de
--    retrouver le code, même en essayant le million de codes à 6 chiffres. Le code n'est jamais en base ni dans le dépôt
--    (~/.config/mdlf/revue_apple, sur le poste de Maxence).
-- 2. public.review_signin_check(p_email, p_hash) : appelée par la fonction Edge seulement (service_role). Renvoie le
--    compte quand tout est bon, null sinon, sans dire pourquoi (même réponse pour une adresse inconnue). Refuse :
--    interrupteur app_config.review_login_on éteint, accès révoqué, 10 codes faux dans l'heure pour cette adresse.
--    Au 30e code faux en 24 h, l'accès se révoque tout seul (à recréer par Maxence).
-- 3. private.review_access_log : chaque tentative sur une adresse de démo (jamais une autre adresse), avec son issue ;
--    gardé 180 jours. Aucune adresse IP, aucun code.
--    Les refus « off », « revoked » et « rate_limited » ne sont notés qu'une fois par 5 minutes, par adresse et par
--    issue (un robot qui insiste ne remplit pas le journal).
-- 4. app_config.review_login_on : livré ÉTEINT. L'allumer juste avant la soumission, l'éteindre après l'examen :
--    update public.app_config set value = 'false', updated_at = now() where key = 'review_login_on';
-- 5. Révoquer : private.review_revoke(adresse, ou null pour tous) marque l'accès révoqué, supprime les sessions du compte
--    (auth.sessions : les jetons de rafraîchissement partent avec) et toute identité autre que l'e-mail. La révocation
--    automatique fait de même et écrit l'alerte ReviewAccessRevoked dans error_reports (e-mail par alerte-admin si
--    l'alerte par e-mail, 20261202010000, est en place).
-- 6. Un compte de démo reste un compte de démo (audit RSSI du 01/12/2026) : déclencheurs qui refusent d'y relier une
--    identité Apple ou Google, et de changer son adresse e-mail (updateUser) ; un coach de démo ne crée aucune
--    invitation (coach_create_invite, coach_my_code) et ne dépasse jamais 3 élèves.
-- Droits : tables dans private (aucun rôle de l'API n'y accède) ; la fonction n'est exécutable que par service_role.
-- Retour arrière : supabase/rollback/20261203020000_revue_apple_down.sql.

insert into public.app_config (key, value) values ('review_login_on', 'false'::jsonb) on conflict (key) do nothing;

create table private.review_access (
  email      text primary key check (email = lower(email) and length(email) <= 254 and email ~ '^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$'),
  user_id    uuid not null unique references auth.users (id) on delete cascade,
  code_hash  text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  note       text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table private.review_access_log (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  email   text not null references private.review_access (email) on delete cascade,
  outcome text not null check (outcome in ('ok', 'bad_code', 'rate_limited', 'revoked', 'off', 'auto_revoked'))
);
create index review_access_log_email_at on private.review_access_log (email, at);

-- Note une issue ; off, revoked et rate_limited une seule fois par 5 minutes, par adresse et par issue
create function private.review_log(p_email text, p_outcome text) returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  if p_outcome in ('off', 'revoked', 'rate_limited') and exists (select 1 from private.review_access_log l
      where l.email = p_email and l.outcome = p_outcome and l.at > now() - interval '5 minutes') then
    return;
  end if;
  insert into private.review_access_log (email, outcome) values (p_email, p_outcome);
end
$$;

-- Révoque l'accès (p_email, ou tous si null) : accès marqué, sessions supprimées (jetons de rafraîchissement compris),
-- identités autres que l'e-mail retirées. Rend le nombre d'accès touchés.
create function private.review_revoke(p_email text default null) returns integer
  language plpgsql security definer set search_path = '' as
$$
declare n integer;
begin
  update private.review_access a set revoked_at = coalesce(a.revoked_at, now())
    where p_email is null or a.email = lower(p_email);
  get diagnostics n = row_count;
  delete from auth.sessions s where s.user_id in (select a.user_id from private.review_access a where p_email is null or a.email = lower(p_email));
  delete from auth.identities i where i.provider <> 'email'
    and i.user_id in (select a.user_id from private.review_access a where p_email is null or a.email = lower(p_email));
  return n;
end
$$;

-- Alerte de la révocation automatique (message sans chiffre ni @ : contrainte d'error_reports)
create function private.review_alert() returns void
  language plpgsql security definer set search_path = '' as
$$
begin
  insert into public.error_reports (kind, name, message, frames, build, platform)
    values ('error', 'ReviewAccessRevoked', 'review-signin: acces de revue revoque automatiquement apres trop de codes faux', '[]'::jsonb, 'serveur', 'web');
exception when others then null;   -- error_reports absente ou limite atteinte : la révocation n'en dépend pas
end
$$;

revoke all on table private.review_access, private.review_access_log from public, anon, authenticated, service_role;

create function public.review_signin_check(p_email text, p_hash text) returns uuid
  language plpgsql security definer set search_path = '' as
$$
declare
  e   text := lower(btrim(coalesce(p_email, '')));
  r   private.review_access%rowtype;
  bad integer;
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  -- Ligne verrouillée : deux essais simultanés comptent l'un après l'autre
  select * into r from private.review_access a where a.email = e for update;
  if not found then return null; end if;          -- adresse inconnue : rien n'est noté
  delete from private.review_access_log l where l.at < now() - interval '180 days';
  if coalesce((select c.value = 'true'::jsonb from public.app_config c where c.key = 'review_login_on'), false) is not true then
    perform private.review_log(e, 'off');
    return null;
  end if;
  if r.revoked_at is not null then
    perform private.review_log(e, 'revoked');
    return null;
  end if;
  select count(*) into bad from private.review_access_log l
    where l.email = e and l.outcome = 'bad_code' and l.at > now() - interval '1 hour';
  if bad >= 10 then
    perform private.review_log(e, 'rate_limited');
    return null;
  end if;
  if p_hash = r.code_hash then
    perform private.review_log(e, 'ok');
    return r.user_id;
  end if;
  perform private.review_log(e, 'bad_code');
  if (select count(*) from private.review_access_log l
      where l.email = e and l.outcome = 'bad_code' and l.at > now() - interval '24 hours') >= 30 then
    perform private.review_revoke(e);
    perform private.review_log(e, 'auto_revoked');
    perform private.review_alert();
  end if;
  return null;
end
$$;

-- ── Un compte de démo reste un compte de démo ──

-- Aucune identité Apple ou Google reliée (linkIdentity, connexion par un autre moyen avec la même adresse)
create function private.review_identity_guard() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if new.provider <> 'email' and exists (select 1 from private.review_access a where a.user_id = new.user_id) then
    raise exception 'review_account_locked' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger identities_review_guard before insert or update on auth.identities
  for each row execute function private.review_identity_guard();

-- Adresse e-mail figée (updateUser({ email }) : email_change, puis email après confirmation). Lu par to_jsonb pour ne
-- dépendre d'aucune colonne propre à une version du serveur d'authentification
create function private.review_email_guard() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if exists (select 1 from private.review_access a where a.user_id = new.id)
     and (new.email is distinct from old.email
          or coalesce(to_jsonb(new) ->> 'email_change', '') is distinct from coalesce(to_jsonb(old) ->> 'email_change', '')
             and coalesce(to_jsonb(new) ->> 'email_change', '') <> '') then
    raise exception 'review_account_locked' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger users_review_guard before update on auth.users
  for each row execute function private.review_email_guard();

-- Coach de démo : aucune invitation (coach_create_invite, coach_my_code écrivent dans coach_invites)
create function private.review_invite_guard() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if exists (select 1 from private.review_access a where a.user_id = new.coach_id) then
    raise exception 'review_account_locked' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger coach_invites_review_guard before insert on public.coach_invites
  for each row execute function private.review_invite_guard();

-- Coach de démo : 3 élèves au plus (ses élèves de démo, posés par creer_compte_revue.py)
create function private.review_students_guard() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if exists (select 1 from private.review_access a where a.user_id = new.coach_id)
     and (select count(*) from public.coach_links l where l.coach_id = new.coach_id and l.student_id <> new.student_id) >= 3 then
    raise exception 'review_account_locked' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger coach_links_review_guard before insert or update of coach_id on public.coach_links
  for each row execute function private.review_students_guard();

-- ── Alerte par e-mail de la révocation automatique (si 20261202010000 est en place, comme 20261203010000) ──
do $do$
begin
  if to_regclass('private.admin_alert_sent') is null or to_regclass('public.error_reports') is null then return; end if;
  execute $ex$
alter table private.admin_alert_sent drop constraint admin_alert_sent_name_check
  $ex$;
  execute $ex$
alter table private.admin_alert_sent add constraint admin_alert_sent_name_check
  check (name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked'))
  $ex$;
  execute $ex$
create or replace function public.srv_admin_alert_claim(p_name text) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare out jsonb;
begin
  if p_name is null or p_name not in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked') then
    raise exception 'name' using errcode = 'P0001';
  end if;
  insert into private.admin_alert_sent (name, day) values (p_name, private.admin_alert_day()) on conflict do nothing;
  if not found then return jsonb_build_object('claimed', false); end if;
  out := jsonb_build_object('claimed', true);
  if p_name like 'Storage%' or p_name = 'AlerteEssai' then
    out := out || jsonb_build_object('used_bytes', (select coalesce(sum((o.metadata->>'size')::bigint), 0)
      from storage.objects o where o.metadata->>'size' ~ '^[0-9]{1,15}$'));
  end if;
  if p_name like 'Visio%' then
    begin
      out := out || jsonb_build_object('used_gb', private.visio_relay_used_gb(),
                                       'cap_gb', (select u.cap_gb from private.visio_turn_usage u limit 1));
    exception when others then null;   -- visio démontée : l'e-mail part sans chiffres
    end;
  end if;
  return out;
end
$$
  $ex$;
  execute $ex$
drop trigger error_reports_admin_alert on public.error_reports
  $ex$;
  execute $ex$
create trigger error_reports_admin_alert after insert on public.error_reports
  for each row
  when (new.build = 'serveur' and new.name in ('StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked'))
  execute function private.admin_alert_notify()
  $ex$;
end
$do$;

revoke all on function public.review_signin_check(text, text) from public, anon, authenticated, service_role;
grant execute on function public.review_signin_check(text, text) to service_role;
revoke all on function private.review_log(text, text), private.review_revoke(text), private.review_alert(), private.review_identity_guard(),
  private.review_email_guard(), private.review_invite_guard(), private.review_students_guard() from public, anon, authenticated, service_role;
