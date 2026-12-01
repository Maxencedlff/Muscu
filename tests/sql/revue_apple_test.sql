-- Vérifications de 20261203020000_revue_apple.sql (comptes de démo de l'examen d'Apple), lancées par tests/sql/run.sh.
-- Rien n'est appliqué en production : Postgres local jetable. Empreintes FACTICES (répétitions de chiffres), jamais
-- celle d'un vrai code.

create function pg_temp.rerr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.rerr(text) to authenticated, anon, service_role;

insert into auth.users (id, email) values
  ('b0000000-0000-4000-8000-000000000001', 'revue.test@exemple.invalid'),
  ('b0000000-0000-4000-8000-000000000002', 'autre.test@exemple.invalid');
insert into private.review_access (email, user_id, code_hash, note) values
  ('revue.test@exemple.invalid', 'b0000000-0000-4000-8000-000000000001', repeat('a', 64), 'test');

-- ── Droits : ni anon ni un compte connecté n'appellent la fonction ni ne lisent les tables ──
do $$
begin
  if has_function_privilege('anon', 'public.review_signin_check(text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.review_signin_check(text,text)', 'execute') then raise 'fonction appelable par l''API'; end if;
  if not has_function_privilege('service_role', 'public.review_signin_check(text,text)', 'execute') then raise 'service_role ne peut pas l''appeler'; end if;
  if has_table_privilege('service_role', 'private.review_access', 'select') or has_table_privilege('authenticated', 'private.review_access', 'select')
     or has_table_privilege('anon', 'private.review_access', 'select') or has_table_privilege('service_role', 'private.review_access_log', 'select')
     then raise 'table lisible'; end if;
end $$;
set role authenticated;
do $$ begin
  if pg_temp.rerr($q$ select public.review_signin_check('revue.test@exemple.invalid', repeat('a', 64)) $q$) not like 'permission denied%' then
    raise 'un compte connecté vérifie un code'; end if;
end $$;
reset role;

-- ── Interrupteur livré éteint : même le bon code est refusé, et c'est noté ──
do $$ begin
  if (select value from public.app_config where key = 'review_login_on') <> 'false'::jsonb then raise 'interrupteur livré allumé'; end if;
end $$;
set role service_role;
do $$ begin
  if public.review_signin_check('revue.test@exemple.invalid', repeat('a', 64)) is not null then raise 'accès avec l''interrupteur éteint'; end if;
end $$;
reset role;
do $$ begin
  if (select outcome from private.review_access_log order by id desc limit 1) <> 'off' then raise 'refus « off » non noté'; end if;
end $$;
update public.app_config set value = 'true'::jsonb where key = 'review_login_on';

-- ── Bon code : le compte de démo, et lui seul ; adresse en majuscules acceptée ──
set role service_role;
do $$ begin
  if public.review_signin_check(' Revue.Test@Exemple.invalid ', repeat('a', 64)) is distinct from 'b0000000-0000-4000-8000-000000000001'::uuid then
    raise 'bon code refusé'; end if;
  -- Adresse inconnue (même avec une empreinte quelconque), empreinte mal formée, valeurs nulles : null
  if public.review_signin_check('autre.test@exemple.invalid', repeat('a', 64)) is not null then raise 'autre adresse acceptée'; end if;
  if public.review_signin_check('revue.test@exemple.invalid', 'AAAA') is not null then raise 'empreinte mal formée acceptée'; end if;
  if public.review_signin_check(null, null) is not null then raise 'valeurs nulles acceptées'; end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from private.review_access_log where email <> 'revue.test@exemple.invalid') then raise 'une autre adresse a été notée'; end if;
  if (select outcome from private.review_access_log order by id desc limit 1) <> 'ok' then raise 'connexion non notée'; end if;
end $$;

-- ── 10 codes faux dans l'heure : même le bon code est refusé ensuite ──
set role service_role;
do $$ begin
  for i in 1..10 loop
    if public.review_signin_check('revue.test@exemple.invalid', repeat('b', 64)) is not null then raise 'code faux accepté'; end if;
  end loop;
  if public.review_signin_check('revue.test@exemple.invalid', repeat('a', 64)) is not null then raise 'pas de limite après 10 codes faux'; end if;
end $$;
reset role;
do $$ begin
  if (select outcome from private.review_access_log order by id desc limit 1) <> 'rate_limited' then raise 'limite non notée'; end if;
end $$;
-- Une heure plus tard : de nouveau accepté
update private.review_access_log set at = at - interval '61 minutes';
set role service_role;
do $$ begin
  if public.review_signin_check('revue.test@exemple.invalid', repeat('a', 64)) is null then raise 'bon code refusé une heure après'; end if;
end $$;
reset role;

-- ── 30 codes faux en 24 h : accès révoqué tout seul, même avec le bon code ──
insert into private.review_access_log (email, outcome, at)
  select 'revue.test@exemple.invalid', 'bad_code', now() - interval '2 hours' from generate_series(1, 19);
set role service_role;
do $$ begin
  -- 10 faux déjà vieux d'une heure + 19 il y a 2 h + 1 maintenant = 30
  if public.review_signin_check('revue.test@exemple.invalid', repeat('c', 64)) is not null then raise 'code faux accepté'; end if;
  if public.review_signin_check('revue.test@exemple.invalid', repeat('a', 64)) is not null then raise 'accès non révoqué après 30 codes faux'; end if;
end $$;
reset role;
do $$ begin
  if (select revoked_at from private.review_access where email = 'revue.test@exemple.invalid') is null then raise 'révocation absente'; end if;
  if not exists (select 1 from private.review_access_log where outcome = 'auto_revoked') then raise 'révocation non notée'; end if;
  if (select outcome from private.review_access_log order by id desc limit 1) <> 'revoked' then raise 'refus « revoked » non noté'; end if;
end $$;

-- ── Refus notés une fois par 5 minutes et par issue ; révocation : sessions et identités autres que l'e-mail parties ──
do $$ declare n integer; begin
  n := (select count(*) from private.review_access_log where outcome = 'revoked');
  perform private.review_log('revue.test@exemple.invalid', 'revoked');
  perform private.review_log('revue.test@exemple.invalid', 'revoked');
  if (select count(*) from private.review_access_log where outcome = 'revoked') <> n then raise 'refus « revoked » noté deux fois en 5 min'; end if;
  perform private.review_log('revue.test@exemple.invalid', 'off');
  perform private.review_log('revue.test@exemple.invalid', 'off');
  if (select count(*) from private.review_access_log where outcome = 'off' and at > now() - interval '5 minutes') <> 1 then raise 'refus « off » noté deux fois en 5 min'; end if;
  n := (select count(*) from private.review_access_log where outcome = 'off');
  update private.review_access_log set at = at - interval '6 minutes' where outcome = 'off';
  perform private.review_log('revue.test@exemple.invalid', 'off');
  if (select count(*) from private.review_access_log where outcome = 'off') <> n + 1 then raise 'refus « off » pas noté après 5 min'; end if;
  n := (select count(*) from private.review_access_log where outcome = 'bad_code');
  perform private.review_log('revue.test@exemple.invalid', 'bad_code');
  perform private.review_log('revue.test@exemple.invalid', 'bad_code');
  if (select count(*) from private.review_access_log where outcome = 'bad_code') <> n + 2 then raise 'codes faux regroupés'; end if;
end $$;
-- Alerte de la révocation automatique (error_reports absente quand 20261129010000 est démontée : rien à vérifier)
do $$ declare found_alert boolean; begin
  if to_regclass('public.error_reports') is not null then
    execute $q$ select exists (select 1 from public.error_reports where name = 'ReviewAccessRevoked' and build = 'serveur') $q$ into found_alert;
    if not found_alert then raise 'alerte ReviewAccessRevoked absente'; end if;
  end if;
end $$;
-- Révocation à la main : sessions et identité Google supprimées, identité e-mail gardée. Les gardes ne s'appliquent
-- qu'aux comptes de review_access : on pose les identités avant de rattacher le second compte
insert into auth.users (id, email) values ('b0000000-0000-4000-8000-000000000003', 'revue.deux@exemple.invalid');
insert into auth.identities (provider_id, user_id, provider) values
  ('revue.deux@exemple.invalid', 'b0000000-0000-4000-8000-000000000003', 'email'),
  ('google-faux-1', 'b0000000-0000-4000-8000-000000000003', 'google');
insert into auth.sessions (user_id) values ('b0000000-0000-4000-8000-000000000003'), ('b0000000-0000-4000-8000-000000000003');
insert into private.review_access (email, user_id, code_hash) values ('revue.deux@exemple.invalid', 'b0000000-0000-4000-8000-000000000003', repeat('d', 64));
do $$ begin
  if private.review_revoke('revue.deux@exemple.invalid') <> 1 then raise 'révocation : un accès attendu'; end if;
  if exists (select 1 from auth.sessions where user_id = 'b0000000-0000-4000-8000-000000000003') then raise 'sessions gardées après révocation'; end if;
  if exists (select 1 from auth.identities where user_id = 'b0000000-0000-4000-8000-000000000003' and provider <> 'email') then raise 'identité Google gardée'; end if;
  if not exists (select 1 from auth.identities where user_id = 'b0000000-0000-4000-8000-000000000003' and provider = 'email') then raise 'identité e-mail retirée'; end if;
  if (select revoked_at from private.review_access where email = 'revue.deux@exemple.invalid') is null then raise 'accès non marqué révoqué'; end if;
  if exists (select 1 from auth.sessions where user_id = 'b0000000-0000-4000-8000-000000000002') is distinct from false then raise 'sessions d''un autre compte touchées'; end if;
end $$;

-- ── Gardes du compte de démo : ni identité Apple ou Google, ni changement d'adresse ──
alter table auth.users add column if not exists email_change text default '';
do $$ begin
  if pg_temp.rerr($q$ insert into auth.identities (provider_id, user_id, provider) values ('apple-faux-1', 'b0000000-0000-4000-8000-000000000003', 'apple') $q$) not like '%review_account_locked%' then
    raise 'identité Apple reliée à un compte de démo'; end if;
  if pg_temp.rerr($q$ update auth.identities set provider = 'google' where user_id = 'b0000000-0000-4000-8000-000000000003' $q$) not like '%review_account_locked%' then
    raise 'identité changée en Google'; end if;
  if pg_temp.rerr($q$ update auth.users set email = 'pirate@exemple.invalid' where id = 'b0000000-0000-4000-8000-000000000003' $q$) not like '%review_account_locked%' then
    raise 'adresse d''un compte de démo changée'; end if;
  if pg_temp.rerr($q$ update auth.users set email_change = 'pirate@exemple.invalid' where id = 'b0000000-0000-4000-8000-000000000003' $q$) not like '%review_account_locked%' then
    raise 'changement d''adresse demandé (updateUser)'; end if;
  -- Le reste d'une mise à jour du compte passe (connexion : jetons, dates) ; un autre compte change d'adresse librement
  if pg_temp.rerr($q$ update auth.users set email_change = '' where id = 'b0000000-0000-4000-8000-000000000003' $q$) <> 'ok' then raise 'mise à jour sans changement d''adresse refusée'; end if;
  if pg_temp.rerr($q$ update auth.users set email = 'autre.nouveau@exemple.invalid' where id = 'b0000000-0000-4000-8000-000000000002' $q$) <> 'ok' then raise 'autre compte bloqué'; end if;
  if pg_temp.rerr($q$ insert into auth.identities (provider_id, user_id, provider) values ('google-faux-2', 'b0000000-0000-4000-8000-000000000002', 'google') $q$) <> 'ok' then raise 'Google refusé à un autre compte'; end if;
end $$;
update auth.users set email = 'autre.test@exemple.invalid' where id = 'b0000000-0000-4000-8000-000000000002';
delete from auth.identities where user_id = 'b0000000-0000-4000-8000-000000000002';

-- ── Coach de démo : aucune invitation, 3 élèves au plus ──
insert into auth.users (id, email) select ('b0000000-0000-4000-8000-00000000001' || i)::uuid, 'eleve' || i || '@exemple.invalid' from generate_series(0, 4) i;
do $$ begin
  if pg_temp.rerr($q$ insert into public.coach_invites (code, coach_id, expires_at) values ('ABCDEFGH', 'b0000000-0000-4000-8000-000000000003', now() + interval '1 day') $q$) not like '%review_account_locked%' then
    raise 'invitation créée par un coach de démo'; end if;
  for i in 0..2 loop
    insert into public.coach_links (student_id, coach_id) values (('b0000000-0000-4000-8000-00000000001' || i)::uuid, 'b0000000-0000-4000-8000-000000000003');
  end loop;
  if pg_temp.rerr($q$ insert into public.coach_links (student_id, coach_id) values ('b0000000-0000-4000-8000-000000000013', 'b0000000-0000-4000-8000-000000000003') $q$) not like '%review_account_locked%' then
    raise '4e élève accepté par un coach de démo'; end if;
  -- Un élève de démo réinscrit (même élève) passe ; un autre coach n'est pas limité
  if pg_temp.rerr($q$ update public.coach_links set coach_id = 'b0000000-0000-4000-8000-000000000003' where student_id = 'b0000000-0000-4000-8000-000000000010' $q$) <> 'ok' then raise 'élève de démo réinscrit refusé'; end if;
  if pg_temp.rerr($q$ insert into public.coach_invites (code, coach_id, expires_at) values ('ABCDEFGJ', 'b0000000-0000-4000-8000-000000000002', now() + interval '1 day') $q$) <> 'ok' then raise 'invitation d''un autre coach refusée'; end if;
end $$;
delete from public.coach_invites where coach_id = 'b0000000-0000-4000-8000-000000000002';
delete from auth.users where id::text like 'b0000000-0000-4000-8000-00000000001_' or id = 'b0000000-0000-4000-8000-000000000003';
alter table auth.users drop column email_change;
do $$ begin if to_regclass('public.error_reports') is not null then delete from public.error_reports where name = 'ReviewAccessRevoked'; end if; end $$;

-- ── Journal purgé après 180 jours ; compte supprimé : accès et journal partent avec lui ──
insert into private.review_access_log (email, outcome, at) values ('revue.test@exemple.invalid', 'ok', now() - interval '181 days');
set role service_role;
select public.review_signin_check('revue.test@exemple.invalid', repeat('a', 64));
reset role;
do $$ begin
  if exists (select 1 from private.review_access_log where at < now() - interval '180 days') then raise 'journal non purgé'; end if;
end $$;
delete from auth.users where id = 'b0000000-0000-4000-8000-000000000001';
do $$ begin
  if exists (select 1 from private.review_access) or exists (select 1 from private.review_access_log) then raise 'accès gardé après suppression du compte'; end if;
end $$;

-- ── Contraintes : adresse en minuscules, empreinte de 64 hex ──
do $$ begin
  if pg_temp.rerr($q$ insert into private.review_access (email, user_id, code_hash) values ('Maj@exemple.invalid', 'b0000000-0000-4000-8000-000000000002', repeat('a', 64)) $q$) = 'ok' then
    raise 'adresse en majuscules acceptée'; end if;
  if pg_temp.rerr($q$ insert into private.review_access (email, user_id, code_hash) values ('autre.test@exemple.invalid', 'b0000000-0000-4000-8000-000000000002', '123456') $q$) = 'ok' then
    raise 'code en clair accepté'; end if;
end $$;

update public.app_config set value = 'false'::jsonb where key = 'review_login_on';
delete from auth.users where id = 'b0000000-0000-4000-8000-000000000002';
