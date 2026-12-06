-- Vérifications de 20261206020000_bilan_modele_version.sql (lancées par tests/sql/run.sh) : un modèle de bilan
-- enregistré à deux endroits (ordinateur et iPad, ou deux onglets) ne perd plus en silence les questions ajoutées
-- par l'autre écran. Le second « Enregistrer », parti d'une version périmée (expect_at), est refusé (stale) et rien
-- n'est écrit ; « Garder ma version » (expect_at null) et l'ancienne signature à trois arguments passent comme avant.
-- Comptes à part (…0000000b9cX), identifiants factices. Chaque bloc échoue (raise) si la règle n'est pas tenue.
\set ON_ERROR_STOP 1
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000b9c01'), ('00000000-0000-0000-0000-0000000b9c02');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-0000000b9c01', 'b9c.coach', '🦊', now()), ('00000000-0000-0000-0000-0000000b9c02', 'b9c.autre', '🦊', now());

create function pg_temp.b9err(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.b9err(text) to authenticated;

-- ── Droits ───────────────────────────────────────────────
do $$
declare f text := 'public.coach_template_save(uuid,text,jsonb,timestamptz)';
begin
  if has_function_privilege('anon', f, 'execute') or has_function_privilege('service_role', f, 'execute') then raise 'anon ou service_role exécute %', f; end if;
  if not has_function_privilege('authenticated', f, 'execute') then raise 'authenticated n''exécute pas %', f; end if;
  if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f::regprocedure) then
    raise 'security definer / search_path : %', f; end if;
  if not has_function_privilege('authenticated', 'public.coach_template_save(uuid,text,jsonb)', 'execute') then raise 'ancienne signature fermée'; end if;
end $$;

-- ── Le modèle « Bilan du dimanche » (Poids), ouvert sur deux écrans ──
create temp table b9 (k text primary key, id uuid, at timestamptz);
grant all on pg_temp.b9 to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b9c01', false);
insert into pg_temp.b9 select 'tpl', (r ->> 'id')::uuid, (r ->> 'updated_at')::timestamptz
  from (select public.coach_template_save(null, 'Bilan du dimanche',
    '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]'::jsonb) r) z;
reset role;
-- Ouverture « un peu avant » : updated_at reculé d'une minute, lu par les deux écrans (coach_checkin_setup)
update public.coach_checkin_templates set updated_at = updated_at - interval '1 minute' where id = (select id from pg_temp.b9 where k = 'tpl');
set role authenticated;
update pg_temp.b9 set at = (select (x ->> 'updated_at')::timestamptz from jsonb_array_elements(public.coach_checkin_setup() -> 'templates') x
  where x ->> 'id' = (select id::text from pg_temp.b9 where k = 'tpl')) where k = 'tpl';

-- Écran 1 : ajoute Sommeil et « Ton genou ? », à partir de la version ouverte : accepté
do $$
declare b record; r jsonb;
begin
  select * into b from pg_temp.b9 where k = 'tpl';
  if b.at is null then raise 'updated_at absent de coach_checkin_setup'; end if;
  r := public.coach_template_save(b.id, 'Bilan du dimanche',
    '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"},
      {"key": "sleep", "kind": "sleep", "label": "Sommeil", "type": "scale", "required": false, "scale": 5, "lo": "Mal", "hi": "Très bien"},
      {"key": "qgenou001", "kind": "custom", "label": "Ton genou ?", "type": "text", "required": false}]', b.at);
  if jsonb_array_length(r -> 'items') <> 3 or (r ->> 'version')::int <> 2 then raise 'écran 1 : %', r; end if;
end $$;

-- Écran 2 (ouvert avant) : renomme à partir de SA version (Poids seul) : refusé, rien d'écrit
do $$
declare b record; e text;
begin
  select * into b from pg_temp.b9 where k = 'tpl';
  e := pg_temp.b9err(format('select public.coach_template_save(%L, %L, %L, %L)', b.id, 'Bilan hebdo',
    '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]', b.at));
  if e <> 'stale' then raise 'version périmée acceptée (%), questions de l''écran 1 effacées', e; end if;
end $$;
reset role;
do $$
begin
  if (select name <> 'Bilan du dimanche' or jsonb_array_length(items) <> 3 or version <> 2 from public.coach_checkin_templates
      where id = (select id from pg_temp.b9 where k = 'tpl')) then raise 'le refus a quand même écrit'; end if;
end $$;
set role authenticated;

-- Écran 2 recharge (nouvelle date) puis renomme : accepté, les 3 questions gardées
do $$
declare b record; r jsonb; t jsonb;
begin
  select * into b from pg_temp.b9 where k = 'tpl';
  select x into t from jsonb_array_elements(public.coach_checkin_setup() -> 'templates') x where x ->> 'id' = b.id::text;
  -- Date relue à la milliseconde (précision de JavaScript) : acceptée
  r := public.coach_template_save(b.id, 'Bilan hebdo', t -> 'items', date_trunc('milliseconds', (t ->> 'updated_at')::timestamptz));
  if r ->> 'name' <> 'Bilan hebdo' or jsonb_array_length(r -> 'items') <> 3 or (r ->> 'version')::int <> 2 then raise 'après rechargement : %', r; end if;
end $$;

-- « Garder ma version » (expect_at null) et ancienne signature : remplacent sans contrôle, comme avant
do $$
declare b record; r jsonb;
begin
  select * into b from pg_temp.b9 where k = 'tpl';
  r := public.coach_template_save(b.id, 'Bilan forcé', '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]', null);
  if r ->> 'name' <> 'Bilan forcé' or jsonb_array_length(r -> 'items') <> 1 then raise 'garder ma version : %', r; end if;
  r := public.coach_template_save(b.id, 'Bilan ancien site', '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]');
  if r ->> 'name' <> 'Bilan ancien site' then raise 'ancienne signature : %', r; end if;
  r := public.coach_template_save(null, 'Neuf', '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]', null);
  if (r ->> 'version')::int <> 1 then raise 'création : %', r; end if;
  -- Modèle inconnu, avec ou sans date : not_found (pas stale)
  if pg_temp.b9err(format('select public.coach_template_save(%L, %L, %L, now())', gen_random_uuid(), 'X',
      '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]')) <> 'not_found' then raise 'inconnu'; end if;
  -- Un autre coach, avec la bonne date : not_found, rien d'écrit
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b9c02', false);
  if pg_temp.b9err(format('select public.coach_template_save(%L, %L, %L, %L)', b.id, 'Volé',
      '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]',
      now())) <> 'not_found' then raise 'autre coach'; end if;
  -- Invalide avant tout : invalid_template
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b9c01', false);
  if pg_temp.b9err(format('select public.coach_template_save(%L, %L, %L, %L)', b.id, '  ', '[]', b.at)) <> 'invalid_template' then raise 'invalide'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
