-- Vérifications de 20261203060000_langue.sql (langue préférée du compte), lancées par tests/sql/run.sh. Comptes simulés
-- …00000000a10X : 1 en anglais, 2 en français, 3 sans langue. Rien n'est appliqué en production : Postgres local jetable.

create function pg_temp.lerr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.lu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000000a10' || c)::uuid $$;
create function pg_temp.llogin(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false) $$;
grant execute on function pg_temp.lerr(text), pg_temp.lu(text), pg_temp.llogin(uuid) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.lu(c) from unnest(array['1', '2', '3']) c;

-- ── Droits : aucune lecture ni écriture directe ; anon rien ; langs_for_push à la clé serveur seulement ──
do $$
begin
  if has_function_privilege('anon', 'public.account_set_lang(text)', 'execute') then raise 'anon pose une langue'; end if;
  if has_function_privilege('public', 'public.account_set_lang(text)', 'execute') then raise 'public pose une langue'; end if;
  if not has_function_privilege('authenticated', 'public.account_set_lang(text)', 'execute') then raise 'compte sans accès'; end if;
  if has_function_privilege('anon', 'public.langs_for_push(bigint[])', 'execute') then raise 'anon lit la file'; end if;
  if has_function_privilege('authenticated', 'public.langs_for_push(bigint[])', 'execute') then raise 'compte lit la file'; end if;
  if not has_function_privilege('service_role', 'public.langs_for_push(bigint[])', 'execute') then raise 'push-send sans accès'; end if;
  if has_table_privilege('authenticated', 'public.account_langs', 'select') or has_table_privilege('anon', 'public.account_langs', 'select')
     or has_table_privilege('authenticated', 'public.account_langs', 'insert') or has_table_privilege('authenticated', 'public.account_langs', 'update')
  then raise 'table ouverte aux clients'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.account_langs'::regclass) then raise 'RLS éteinte'; end if;
  if (select prosecdef from pg_proc where oid = 'public.account_set_lang(text)'::regprocedure) is not true then raise 'pas security definer'; end if;
  if not exists (select 1 from pg_proc where oid = 'public.account_set_lang(text)'::regprocedure and proconfig @> array['search_path=""'])
  then raise 'search_path non fixé'; end if;
end $$;
-- Contrainte : seulement fr ou en, fr par défaut
do $$
begin
  if pg_temp.lerr($q$ insert into public.account_langs (user_id, lang) values (pg_temp.lu('3'), 'de') $q$) not like '%account_langs_lang%' then raise 'langue hors liste acceptée'; end if;
  insert into public.account_langs (user_id) values (pg_temp.lu('3'));
  if (select lang from public.account_langs where user_id = pg_temp.lu('3')) <> 'fr' then raise 'défaut'; end if;
  delete from public.account_langs where user_id = pg_temp.lu('3');
end $$;

set role authenticated;
do $$
begin
  perform pg_temp.llogin(pg_temp.lu('1'));
  if pg_temp.lerr($q$ select * from public.account_langs $q$) not like 'permission denied%' then raise 'lecture directe'; end if;
  if pg_temp.lerr($q$ insert into public.account_langs (user_id, lang) values (auth.uid(), 'en') $q$) not like 'permission denied%' then raise 'écriture directe'; end if;
  if pg_temp.lerr($q$ select public.langs_for_push(array[1::bigint]) $q$) not like 'permission denied%' then raise 'langs_for_push ouvert aux comptes'; end if;
  if pg_temp.lerr($q$ select public.account_set_lang('de') $q$) is distinct from 'invalid_lang' then raise 'langue inconnue acceptée'; end if;
  if pg_temp.lerr($q$ select public.account_set_lang(null) $q$) is distinct from 'invalid_lang' then raise 'langue nulle acceptée'; end if;
  if pg_temp.lerr($q$ select public.account_set_lang('EN') $q$) is distinct from 'invalid_lang' then raise 'casse acceptée'; end if;
  if public.account_set_lang('en') ->> 'lang' <> 'en' then raise 'en'; end if;
  if public.account_set_lang('en') ->> 'lang' <> 'en' then raise 'même langue refusée'; end if;
  perform pg_temp.llogin(pg_temp.lu('2'));
  if public.account_set_lang('en') ->> 'lang' <> 'en' then raise 'en (2)'; end if;
  if public.account_set_lang('fr') ->> 'lang' <> 'fr' then raise 'fr remplace en'; end if;
  perform pg_temp.llogin(null);
  if pg_temp.lerr($q$ select public.account_set_lang('en') $q$) is distinct from 'not_signed_in' then raise 'sans session acceptée'; end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from public.account_langs where user_id = pg_temp.lu('1')) <> 1 then raise 'une ligne par compte'; end if;
  if (select lang from public.account_langs where user_id = pg_temp.lu('1')) <> 'en' then raise 'langue de 1'; end if;
  if (select lang from public.account_langs where user_id = pg_temp.lu('2')) <> 'fr' then raise 'langue de 2 (sa langue, pas celle de 1)'; end if;
  if exists (select 1 from public.account_langs where user_id = pg_temp.lu('3')) then raise 'ligne pour un compte qui n''a rien posé'; end if;
end $$;

-- ── langs_for_push : 'en' seulement pour les destinataires en anglais ──
insert into private.push_outbox (recipient, kind, actor, ref) values
  (pg_temp.lu('1'), 'follow_request', pg_temp.lu('2'), ''),   -- destinataire en anglais
  (pg_temp.lu('2'), 'follow_request', pg_temp.lu('1'), ''),   -- destinataire en français
  (pg_temp.lu('3'), 'follow_request', pg_temp.lu('1'), '');   -- destinataire sans langue
create temp table langue_ids as select array_agg(id order by id) ids from private.push_outbox where recipient in (select pg_temp.lu(c) from unnest(array['1', '2', '3']) c);
grant select on langue_ids to service_role;
set role service_role;
do $$
declare r jsonb; ids bigint[] := (select l.ids from langue_ids l);
begin
  r := public.langs_for_push(ids);
  if r <> jsonb_build_object(ids[1]::text, 'en') then raise 'langs_for_push : %', r; end if;
  if public.langs_for_push(null) <> '{}'::jsonb then raise 'liste nulle'; end if;
  if public.langs_for_push('{}') <> '{}'::jsonb then raise 'liste vide'; end if;
end $$;
reset role;

-- ── Suppression des comptes : langues effacées ; rien ne reste pour les autres tests ──
drop table langue_ids;
delete from auth.users where id in (select pg_temp.lu(c) from unnest(array['1', '2', '3']) c);
do $$ begin if exists (select 1 from public.account_langs where user_id in (pg_temp.lu('1'), pg_temp.lu('2'))) then raise 'langue restée'; end if; end $$;
