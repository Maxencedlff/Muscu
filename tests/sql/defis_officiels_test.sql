-- Vérifications de supabase/migrations/20261205010000_defis_officiels.sql et 20261205020000_defis_officiels_2027.sql
-- (lancées par tests/sql/run.sh) : droits (RLS, GRANT, RPC pour authenticated seulement), défi visible à partir du 1er
-- de son mois, rejoindre seulement le mois en cours, cumul jusqu'à 3 jours après la fin puis figé, bornes du cumul,
-- participants, part dans les temps, rang, classement (choisi, social activé des deux côtés, jamais un compte bloqué),
-- bilan du mois d'avant, badges, limite de débit, quitter, suppression du compte. Chaque bloc échoue (raise) si la
-- règle n'est pas tenue. Les règles datées passent par les fonctions *_on avec une date fixe : rien ne dépend du jour
-- où le test tourne. Mois d'essai : 2030-03 et 2030-04 (30 jours), insérés ici.
-- Comptes : A, B, D social activé ; C sans social ; E sans profil ; A a bloqué D.

create function pg_temp.du(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000d0' || translate(c, 'abcde', '12345') || '00')::uuid $$;
create function pg_temp.derr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.du(text), pg_temp.derr(text) to authenticated, anon;

insert into auth.users (id) select pg_temp.du(c) from unnest(array['a', 'b', 'c', 'd', 'e']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, social_at) values
  (pg_temp.du('a'), 'ana.df', '🦁', now()), (pg_temp.du('b'), 'ben.df', '🦊', now()),
  (pg_temp.du('c'), 'cyd.df', '🐼', null), (pg_temp.du('d'), 'dom.df', '🐻', now());
insert into public.blocks (blocker_id, blocked_id) values (pg_temp.du('a'), pg_temp.du('d'));
insert into public.defis_officiels (month, title, exercise, measure, goal, per_day, blurb) values
  ('2030-03-01', '1 000 squats en mars', 'Squat poids du corps', 'reps', 1000, 33, null),
  ('2030-04-01', '3 000 pompes en avril', 'Pompes', 'reps', 3000, 100, null),
  ('2000-01-01', 'Défi passé', 'Pompes', 'reps', 10, 1, null),
  ('2999-01-01', 'Défi à venir', 'Pompes', 'reps', 10, 1, null);

-- ── Droits ───────────────────────────────────────────────
do $$ begin
  if not (select relrowsecurity from pg_class where oid = 'public.defis_officiels'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.defis_officiels_participants'::regclass) then raise 'RLS'; end if;
  if has_table_privilege('anon', 'public.defis_officiels', 'select') then raise 'anon lit les défis'; end if;
  if not has_table_privilege('authenticated', 'public.defis_officiels', 'select')
     or has_table_privilege('authenticated', 'public.defis_officiels', 'insert')
     or has_table_privilege('authenticated', 'public.defis_officiels', 'update')
     or has_table_privilege('authenticated', 'public.defis_officiels', 'delete') then raise 'authenticated : lecture seule des défis'; end if;
  if has_table_privilege('authenticated', 'public.defis_officiels_participants', 'select')
     or has_table_privilege('anon', 'public.defis_officiels_participants', 'select')
     or has_table_privilege('authenticated', 'public.defis_officiels_participants', 'insert')
     or has_table_privilege('service_role', 'public.defis_officiels_participants', 'select') then raise 'accès direct aux participants'; end if;
  if has_function_privilege('anon', 'public.defi_mois_state()', 'execute')
     or has_function_privilege('anon', 'public.defi_mois_join(text, boolean)', 'execute')
     or has_function_privilege('anon', 'public.defi_mois_progress(text, int)', 'execute') then raise 'anon appelle les RPC'; end if;
  if not has_function_privilege('authenticated', 'public.defi_mois_report(text, text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.defi_mois_block(text, text)', 'execute')
     or has_function_privilege('anon', 'public.defi_mois_report(text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'private.defi_mois_board_user(uuid, date, text)', 'execute') then raise 'droits de signaler et bloquer'; end if;
  if not has_function_privilege('authenticated', 'public.defi_mois_state()', 'execute')
     or not has_function_privilege('authenticated', 'public.defi_mois_join(text, boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.defi_mois_progress(text, int)', 'execute')
     or not has_function_privilege('authenticated', 'public.defi_mois_board(text, boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.defi_mois_leave(text)', 'execute') then raise 'authenticated sans RPC'; end if;
  if has_function_privilege('authenticated', 'private.defi_mois_state_on(uuid, date)', 'execute')
     or has_function_privilege('authenticated', 'private.defi_mois_progress_on(uuid, text, int, date)', 'execute')
     or has_function_privilege('service_role', 'private.defi_mois_join_on(uuid, text, boolean, date)', 'execute') then
    raise 'fonctions privées exécutables par l''API'; end if;
  if not (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace where p.proname like 'defi_mois%' and n.nspname = 'public') then
    raise 'RPC : security definer et search_path vide'; end if;
end $$;

-- Défi visible à partir du 1er de son mois (heure de Paris), jamais d'avance
set role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.sub', pg_temp.du('a')::text, false);
  if not exists (select 1 from public.defis_officiels where month = '2000-01-01') then raise 'défi passé invisible'; end if;
  if exists (select 1 from public.defis_officiels where month = '2999-01-01') then raise 'défi à venir visible'; end if;
  if pg_temp.derr('insert into public.defis_officiels (month, title, exercise, measure, goal, per_day) values (''2001-01-01'', ''abc'', ''x'', ''reps'', 1, 1)') = 'ok' then
    raise 'authenticated écrit un défi'; end if;
  -- RPC : sans compte, refusé ; un mois à venir ne se rejoint pas
  perform set_config('request.jwt.claim.sub', '', false);
  if pg_temp.derr('select public.defi_mois_state()') <> 'not_found' then raise 'état sans compte'; end if;
  perform set_config('request.jwt.claim.sub', pg_temp.du('a')::text, false);
  if (public.defi_mois_state() ->> 'badges') is null then raise 'état : badges'; end if;
  if pg_temp.derr('select public.defi_mois_join(''2999-01'')') <> 'not_found' then raise 'rejoint un mois à venir'; end if;
  if pg_temp.derr('select public.defi_mois_join(''n''''importe'')') <> 'not_found' then raise 'mois illisible'; end if;
  if pg_temp.derr('select public.defi_mois_join(''2000-01'')') <> 'closed' then raise 'rejoint un mois fini'; end if;
end $$;
reset role;

-- ── Rejoindre ────────────────────────────────────────────
do $$
declare j jsonb;
begin
  if pg_temp.derr(format('select private.defi_mois_join_on(%L, ''2030-04'', false, ''2030-03-31'')', pg_temp.du('a'))) <> 'not_found' then
    raise 'rejoint la veille du 1er'; end if;
  if pg_temp.derr(format('select private.defi_mois_join_on(%L, ''2030-04'', false, ''2030-05-01'')', pg_temp.du('a'))) <> 'closed' then
    raise 'rejoint le lendemain de la fin'; end if;
  if pg_temp.derr(format('select private.defi_mois_join_on(null, ''2030-04'', false, ''2030-04-01'')')) <> 'not_found' then raise 'rejoint sans compte'; end if;
  j := private.defi_mois_join_on(pg_temp.du('a'), '2030-04', true, '2030-04-01');
  if (j -> 'current' ->> 'joined')::boolean is not true or (j -> 'current' ->> 'month') <> '2030-04' or (j -> 'current' ->> 'days')::int <> 30
     or (j -> 'current' ->> 'participants')::int <> 1 or (j -> 'current' ->> 'in_board')::boolean is not true then raise 'A rejoint : %', j; end if;
  -- Rejoindre deux fois : sans effet
  j := private.defi_mois_join_on(pg_temp.du('a'), '2030-04', false, '2030-04-30');
  if (j -> 'current' ->> 'participants')::int <> 1 or (j -> 'current' ->> 'in_board')::boolean is not true then raise 'A rejoint deux fois : %', j; end if;
  perform private.defi_mois_join_on(pg_temp.du('b'), '2030-04', true, '2030-04-02');
  -- Sans social, le classement ne se choisit pas
  j := private.defi_mois_join_on(pg_temp.du('c'), '2030-04', true, '2030-04-02');
  if (j -> 'current' ->> 'in_board')::boolean then raise 'C au classement sans social'; end if;
  perform private.defi_mois_join_on(pg_temp.du('d'), '2030-04', true, '2030-04-02');
  perform private.defi_mois_join_on(pg_temp.du('e'), '2030-04', false, '2030-04-03');
end $$;

-- ── Cumul ────────────────────────────────────────────────
do $$ begin
  perform private.defi_mois_progress_on(pg_temp.du('a'), '2030-04', 1000, '2030-04-10');
  perform private.defi_mois_progress_on(pg_temp.du('b'), '2030-04', 200, '2030-04-10');
  perform private.defi_mois_progress_on(pg_temp.du('c'), '2030-04', 900, '2030-04-10');
  perform private.defi_mois_progress_on(pg_temp.du('d'), '2030-04', 2000, '2030-04-10');
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', -1, ''2030-04-10'')', pg_temp.du('a'))) <> 'invalid_total' then raise 'cumul négatif'; end if;
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', null, ''2030-04-10'')', pg_temp.du('a'))) <> 'invalid_total' then raise 'cumul nul'; end if;
  -- Plafond : 2 000 reps par jour écoulé depuis qu'on a rejoint, plus un jour (le 1er : 4 000) ; jamais plus que le mois
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 4001, ''2030-04-01'')', pg_temp.du('a'))) <> 'invalid_total' then raise 'total du mois dès le 1er'; end if;
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 4000, ''2030-04-01'')', pg_temp.du('a'))) <> 'ok' then raise 'plafond du 1er'; end if;
  perform private.defi_mois_progress_on(pg_temp.du('a'), '2030-04', 1000, '2030-04-10');
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 60001, ''2030-04-10'')', pg_temp.du('a'))) <> 'invalid_total' then raise 'cumul au-delà du plafond'; end if;
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-03'', 10, ''2030-04-01'')', pg_temp.du('a'))) <> 'not_found' then raise 'cumul sans participation'; end if;
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 10, ''2030-03-31'')', pg_temp.du('a'))) <> 'not_found' then raise 'cumul avant le 1er'; end if;
  -- 3 jours après la fin : encore accepté (appareil resté hors ligne) ; le 4e : figé
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 0, ''2030-05-03'')', pg_temp.du('e'))) <> 'ok' then raise 'cumul le 3e jour après la fin'; end if;
  if pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 5, ''2030-05-04'')', pg_temp.du('e'))) <> 'closed' then raise 'cumul après le délai'; end if;
end $$;

-- ── Ce que voient les participants ───────────────────────
do $$
declare j jsonb; b jsonb;
begin
  -- 10 avril : 9 jours écoulés, rythme 3 000 × 9 / 30 = 900. Dans les temps : A (1 000), C (900), D (2 000) sur 5
  j := private.defi_mois_state_on(pg_temp.du('a'), '2030-04-10') -> 'current';
  if (j ->> 'participants')::int <> 5 or (j ->> 'on_time_pct')::int <> 60 or (j ->> 'my_total')::int <> 1000 or (j ->> 'my_rank')::int <> 2 then
    raise 'A le 10 : %', j; end if;
  -- Classement de A : D (1er) l'a bloqué, C ne l'a pas choisi (sans social), E non plus ; A 2e, B 4e
  b := j -> 'board';
  if jsonb_array_length(b) <> 2 or b -> 0 ->> 'username' <> 'ana.df' or (b -> 0 ->> 'rank')::int <> 2 or (b -> 0 ->> 'me')::boolean is not true
     or b -> 1 ->> 'username' <> 'ben.df' or (b -> 1 ->> 'rank')::int <> 4 or (b -> 1 ->> 'total')::int <> 200 then raise 'classement de A : %', b; end if;
  if b::text like '%user_id%' or b::text like '%' || pg_temp.du('b')::text || '%' then raise 'classement : identifiant exposé'; end if;
  -- B a rejoint le 10 (heure de Paris) : le rythme part de là, il n'est pas en retard le jour même (4 sur 5)
  update public.defis_officiels_participants set joined_at = '2030-04-10 08:00:00+02' where user_id = pg_temp.du('b');
  if (private.defi_mois_state_on(pg_temp.du('a'), '2030-04-10') -> 'current' ->> 'on_time_pct')::int <> 80 then raise 'rejoint le 10 : dans les temps'; end if;
  -- Le 11 : pour B, 1 jour sur les 21 qui lui restaient (143) : 200 suffit ; pour les autres, 10 jours (1 000) : A et D
  if (private.defi_mois_state_on(pg_temp.du('a'), '2030-04-11') -> 'current' ->> 'on_time_pct')::int <> 60 then raise 'rejoint le 10, le 11'; end if;
  update public.defis_officiels_participants set joined_at = now() where user_id = pg_temp.du('b');
  -- D (bloqué par A) ne voit pas A
  b := private.defi_mois_state_on(pg_temp.du('d'), '2030-04-10') -> 'current' -> 'board';
  if b::text like '%ana.df%' or b -> 0 ->> 'username' <> 'dom.df' then raise 'classement de D : %', b; end if;
  -- C, sans social : le nombre, la part et son rang, pas le classement
  j := private.defi_mois_state_on(pg_temp.du('c'), '2030-04-10') -> 'current';
  if j -> 'board' <> 'null'::jsonb or (j ->> 'my_rank')::int <> 3 or (j ->> 'on_time_pct')::int <> 60 then raise 'C : %', j; end if;
  -- Un compte qui n'a pas rejoint : le nombre de participants seulement
  delete from public.defis_officiels_participants where user_id = pg_temp.du('e');
  j := private.defi_mois_state_on(pg_temp.du('e'), '2030-04-10') -> 'current';
  if (j ->> 'joined')::boolean or (j ->> 'participants')::int <> 4 or j -> 'board' <> 'null'::jsonb or j -> 'on_time_pct' <> 'null'::jsonb then
    raise 'E (pas rejoint) : %', j; end if;
  -- Le 1er du mois : tout le monde est dans les temps
  if (private.defi_mois_state_on(pg_temp.du('a'), '2030-04-01') -> 'current' ->> 'on_time_pct')::int <> 100 then raise 'le 1er : 100 %%'; end if;
  -- Signaler depuis le classement, par le pseudo affiché : seulement quelqu'un que le classement me montre
  if pg_temp.derr(format('select private.defi_mois_report_on(%L, ''2030-04'', ''ben.df'', ''spam'', ''2030-04-10'')', pg_temp.du('a'))) <> 'ok' then raise 'A signale B'; end if;
  if not exists (select 1 from public.reports where reporter_id = pg_temp.du('a') and target_user = pg_temp.du('b') and kind = 'profile' and target_ref = 'defi_mois:2030-04') then
    raise 'signalement dans la file commune'; end if;
  if pg_temp.derr(format('select private.defi_mois_report_on(%L, ''2030-04'', ''dom.df'', ''spam'', ''2030-04-10'')', pg_temp.du('a'))) <> 'not_found' then raise 'A signale D (bloqué)'; end if;
  if pg_temp.derr(format('select private.defi_mois_report_on(%L, ''2030-04'', ''cyd.df'', ''spam'', ''2030-04-10'')', pg_temp.du('a'))) <> 'not_found' then raise 'A signale C (hors classement)'; end if;
  if pg_temp.derr(format('select private.defi_mois_report_on(%L, ''2030-04'', ''ana.df'', ''spam'', ''2030-04-10'')', pg_temp.du('c'))) <> 'not_found' then raise 'C (sans social) signale'; end if;
  if pg_temp.derr(format('select private.defi_mois_report_on(%L, ''2030-04'', ''ben.df'', ''insulte'', ''2030-04-10'')', pg_temp.du('a'))) <> 'invalid_reason' then raise 'motif hors liste'; end if;
  -- Social désactivé : sorti du classement, et le choix est oublié (rallumer le Social ne l'y remet pas)
  update public.user_profiles set social_at = null where user_id = pg_temp.du('b');
  b := private.defi_mois_state_on(pg_temp.du('a'), '2030-04-10') -> 'current' -> 'board';
  if b::text like '%ben.df%' then raise 'B sans social encore au classement'; end if;
  update public.user_profiles set social_at = now() where user_id = pg_temp.du('b');
  if (select in_board from public.defis_officiels_participants where user_id = pg_temp.du('b')) then raise 'choix du classement gardé après le Social coupé'; end if;
  perform private.defi_mois_board_on(pg_temp.du('b'), '2030-04', true, '2030-04-10');
  if not (private.defi_mois_state_on(pg_temp.du('a'), '2030-04-10') -> 'current' -> 'board')::text like '%ben.df%' then raise 'B rechoisit le classement'; end if;
  -- Choix du classement
  if pg_temp.derr(format('select private.defi_mois_board_on(%L, ''2030-04'', true, ''2030-04-10'')', pg_temp.du('c'))) <> 'social_not_enabled' then raise 'C choisit le classement'; end if;
  perform private.defi_mois_board_on(pg_temp.du('b'), '2030-04', false, '2030-04-10');
  b := private.defi_mois_state_on(pg_temp.du('a'), '2030-04-10') -> 'current' -> 'board';
  if b::text like '%ben.df%' then raise 'B retiré du classement'; end if;
  if pg_temp.derr(format('select private.defi_mois_board_on(%L, ''2030-04'', false, ''2030-04-10'')', pg_temp.du('e'))) <> 'not_found' then raise 'classement sans participation'; end if;
  -- Bloquer depuis le classement : le blocage du Social
  perform private.defi_mois_board_on(pg_temp.du('b'), '2030-04', true, '2030-04-10');
  perform private.defi_mois_block_on(pg_temp.du('a'), '2030-04', 'ben.df', '2030-04-10');
  if not exists (select 1 from public.blocks where blocker_id = pg_temp.du('a') and blocked_id = pg_temp.du('b')) then raise 'A a bloqué B'; end if;
  if (private.defi_mois_state_on(pg_temp.du('b'), '2030-04-10') -> 'current' -> 'board')::text like '%ana.df%' then raise 'B voit encore A'; end if;
  if pg_temp.derr(format('select private.defi_mois_block_on(%L, ''2030-04'', ''ben.df'', ''2030-04-10'')', pg_temp.du('a'))) <> 'not_found' then raise 'bloquer deux fois'; end if;
  delete from public.blocks where blocker_id = pg_temp.du('a') and blocked_id = pg_temp.du('b');
  -- Hors du mois : pas de défi courant
  if private.defi_mois_state_on(pg_temp.du('a'), '2030-06-10') -> 'current' <> 'null'::jsonb then raise 'défi courant en juin'; end if;
end $$;

-- ── Bilan et badges ──────────────────────────────────────
do $$
declare s jsonb;
begin
  perform private.defi_mois_progress_on(pg_temp.du('a'), '2030-04', 3000, '2030-04-30');
  perform private.defi_mois_progress_on(pg_temp.du('d'), '2030-04', 3100, '2030-05-02');
  -- En avril, pas encore de badge
  if (private.defi_mois_state_on(pg_temp.du('a'), '2030-04-30') -> 'badges') <> '[]'::jsonb then raise 'badge avant la fin'; end if;
  s := private.defi_mois_state_on(pg_temp.du('a'), '2030-05-02');
  if s -> 'current' <> 'null'::jsonb or s -> 'last' ->> 'month' <> '2030-04' or (s -> 'last' ->> 'my_total')::int <> 3000
     or (s -> 'last' ->> 'participants')::int <> 4 or (s -> 'last' ->> 'success_pct')::int <> 50 or (s -> 'last' ->> 'succeeded')::boolean is not true
     or s -> 'badges' <> '["2030-04"]'::jsonb then raise 'bilan de A : %', s; end if;
  s := private.defi_mois_state_on(pg_temp.du('b'), '2030-05-02');
  if (s -> 'last' ->> 'succeeded')::boolean or s -> 'badges' <> '[]'::jsonb then raise 'bilan de B : %', s; end if;
  -- Pas de bilan pour qui n'a pas participé
  if private.defi_mois_state_on(pg_temp.du('e'), '2030-05-02') -> 'last' <> 'null'::jsonb then raise 'bilan de E'; end if;
end $$;

-- ── Quitter, limite de débit, suppression du compte ──────
do $$
declare i int; e text;
begin
  perform private.defi_mois_leave_on(pg_temp.du('b'), '2030-04', '2030-04-12');
  if exists (select 1 from public.defis_officiels_participants where user_id = pg_temp.du('b')) then raise 'B a quitté'; end if;
  if pg_temp.derr(format('select private.defi_mois_leave_on(%L, ''2030-04'', ''2030-05-02'')', pg_temp.du('a'))) <> 'closed' then raise 'quitter après la fin'; end if;
  -- 60 envois de cumul par heure (C en a déjà fait 1)
  for i in 1..59 loop perform private.defi_mois_progress_on(pg_temp.du('c'), '2030-04', i, '2030-04-12'); end loop;
  e := pg_temp.derr(format('select private.defi_mois_progress_on(%L, ''2030-04'', 70, ''2030-04-12'')', pg_temp.du('c')));
  if e <> 'rate_limited' then raise 'limite du cumul : %', e; end if;
  if (select total from public.defis_officiels_participants where user_id = pg_temp.du('c')) <> 59 then raise 'cumul refusé gardé'; end if;
  delete from auth.users where id = pg_temp.du('c');
  if exists (select 1 from public.defis_officiels_participants where user_id = pg_temp.du('c')) then raise 'participation après suppression du compte'; end if;
end $$;

-- ── Contenu de 2027 (20261205020000_defis_officiels_2027.sql) ──
do $$ begin
  if (select count(*) from public.defis_officiels where month between '2027-01-01' and '2027-12-01') <> 12 then raise '12 défis en 2027'; end if;
  -- Faisable : le rythme proposé atteint l'objectif dans le mois
  if exists (select 1 from public.defis_officiels where month between '2027-01-01' and '2027-12-01'
             and per_day * private.defi_mois_days(month) < goal) then raise 'défi de 2027 hors de portée au rythme proposé'; end if;
end $$;

delete from public.reports where reporter_id = pg_temp.du('a');
delete from public.defis_officiels where month in ('2030-03-01', '2030-04-01', '2000-01-01', '2999-01-01');
delete from public.blocks where blocker_id = pg_temp.du('a');
delete from auth.users where id in (pg_temp.du('a'), pg_temp.du('b'), pg_temp.du('d'), pg_temp.du('e'));
