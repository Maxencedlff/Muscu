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
-- 4. app_config.review_login_on : livré ÉTEINT. L'allumer juste avant la soumission, l'éteindre après l'examen :
--    update public.app_config set value = 'false', updated_at = now() where key = 'review_login_on';
-- Révoquer un compte : update private.review_access set revoked_at = now() where email = '…';
-- Droits : tables dans private (aucun rôle de l'API n'y accède) ; la fonction n'est exécutable que par service_role.
-- Retour arrière : supabase/rollback/20261203010000_revue_apple_down.sql.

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
    insert into private.review_access_log (email, outcome) values (e, 'off');
    return null;
  end if;
  if r.revoked_at is not null then
    insert into private.review_access_log (email, outcome) values (e, 'revoked');
    return null;
  end if;
  select count(*) into bad from private.review_access_log l
    where l.email = e and l.outcome = 'bad_code' and l.at > now() - interval '1 hour';
  if bad >= 10 then
    insert into private.review_access_log (email, outcome) values (e, 'rate_limited');
    return null;
  end if;
  if p_hash = r.code_hash then
    insert into private.review_access_log (email, outcome) values (e, 'ok');
    return r.user_id;
  end if;
  insert into private.review_access_log (email, outcome) values (e, 'bad_code');
  if (select count(*) from private.review_access_log l
      where l.email = e and l.outcome = 'bad_code' and l.at > now() - interval '24 hours') >= 30 then
    update private.review_access a set revoked_at = now() where a.email = e;
    insert into private.review_access_log (email, outcome) values (e, 'auto_revoked');
  end if;
  return null;
end
$$;

revoke all on function public.review_signin_check(text, text) from public, anon, authenticated, service_role;
grant execute on function public.review_signin_check(text, text) to service_role;
