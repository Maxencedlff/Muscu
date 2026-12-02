-- Vérifications de 20261204010000_questions_dev.sql (questions aux développeurs, liens des réseaux de MDLF), lancées
-- par tests/sql/run.sh. Postgres local jetable, rien n'est envoyé au projet Supabase.
-- Comptes simulés …00000000d701 et …dq02.

create function pg_temp.dq(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000d70' || c)::uuid $$;

-- ── Droits : la table n'est lisible ni écrivable que par la clé serveur ──
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'public.dev_questions', 'select') or has_table_privilege(r, 'public.dev_questions', 'insert') then
      raise '% lit ou écrit dev_questions', r; end if;
  end loop;
  if not has_table_privilege('service_role', 'public.dev_questions', 'insert') then raise 'service_role n''écrit pas'; end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(r, 'private.dev_question_before_insert()', 'execute') or has_function_privilege(r, 'private.dev_questions_purge()', 'execute') then
      raise '% exécute une fonction privée', r; end if;
  end loop;
end $$;

-- ── Limite : 3 par 24 h et par compte ──
insert into auth.users (id) values (pg_temp.dq('01')), (pg_temp.dq('02'));
insert into public.dev_questions (user_id, subject, message) select pg_temp.dq('01'), 'question', 'Question numéro ' || g from generate_series(1, 3) g;
do $$ begin
  insert into public.dev_questions (user_id, subject, message) values (pg_temp.dq('01'), 'bug', 'Une quatrième question');
  raise 'quatrième question acceptée';
exception when others then if sqlerrm <> 'rate_limited' then raise; end if;
end $$;
insert into public.dev_questions (user_id, subject, message, reply_email) values (pg_temp.dq('02'), 'idee', 'Une idée de l''autre compte', 'a@b.fr');

-- ── Contraintes : sujet, longueur, adresse ──
do $$ begin
  begin insert into public.dev_questions (user_id, subject, message) values (pg_temp.dq('02'), 'pub', 'Sujet inconnu ici'); raise 'sujet accepté';
  exception when check_violation then null; end;
  begin insert into public.dev_questions (user_id, subject, message) values (pg_temp.dq('02'), 'bug', 'court'); raise 'message court accepté';
  exception when check_violation then null; end;
  begin insert into public.dev_questions (user_id, subject, message, reply_email) values (pg_temp.dq('02'), 'bug', 'Adresse fausse ici', 'pas-une-adresse'); raise 'adresse acceptée';
  exception when check_violation then null; end;
end $$;

-- ── Conservation : plus de 12 mois, effacée ; cascade avec le compte ──
update public.dev_questions set created_at = now() - interval '13 months' where user_id = pg_temp.dq('02');
select private.dev_questions_purge();
do $$ begin
  if exists (select 1 from public.dev_questions where user_id = pg_temp.dq('02')) then raise 'question de 13 mois gardée'; end if;
  if (select count(*) from public.dev_questions where user_id = pg_temp.dq('01')) <> 3 then raise 'questions récentes perdues'; end if;
end $$;
delete from auth.users where id = pg_temp.dq('01');
do $$ begin if exists (select 1 from public.dev_questions) then raise 'questions gardées après la suppression du compte'; end if; end $$;

-- ── Liens des réseaux : livrés vides, lisibles sans compte (cette ligne en plus de paywall_on et min_build) ──
do $$ begin
  if (select value from public.app_config where key = 'social_links') <> '{}'::jsonb then raise 'social_links pas vide'; end if;
  if not exists (select 1 from pg_policies where tablename = 'app_config' and policyname = 'app_config_anon_social_links' and 'anon' = any(roles)) then
    raise 'politique anon de social_links absente'; end if;
end $$;
