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
