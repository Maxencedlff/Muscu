-- Contrôles façon conseillers de Supabase (lints splinter : https://github.com/supabase/splinter/tree/main/lints),
-- sur la base obtenue après TOUTES les migrations (lancés par tests/sql/run.sh). Scripts bugs, vague 1 : SB-264, SB-265,
-- SB-266, SB-271, SB-305, SB-306 (partie SQL) ; docs/SCRIPTS_BUGS.md. Chaque bloc échoue (raise) si la règle n'est pas
-- tenue. Les listes blanches sont courtes, datées et justifiées : n'y ajouter qu'après relecture.
--
-- Schémas vus par l'API (PostgREST de Supabase, réglage par défaut) : public seulement. private ne doit être ouvert
-- à personne ; les schémas *_rls ne servent qu'aux politiques de Storage et de Realtime (authenticated y a USAGE).

-- ── Fonctions : search_path fixé (function_search_path_mutable, SB-264) ─
do $$
declare bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private', 'checkin_media_rls', 'coach_photo_rls', 'profile_photo_rls', 'visio_rls')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')   -- fonctions d'extensions
    and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%');
  if bad is not null then raise 'fonctions sans search_path fixé : %', bad; end if;
  -- security definer : search_path vide exigé (noms qualifiés partout), comme toutes les fonctions du 07/12/2026
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prosecdef and n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'realtime', 'extensions')
    and n.nspname not like 'pg_temp%' and n.nspname not like 'pg_toast%'
    and not (p.proconfig @> array['search_path=""']);
  if bad is not null then raise 'security definer avec un search_path non vide : %', bad; end if;
end $$;

-- ── Fonctions exécutables par anon : liste blanche (SB-264) ──
do $$
declare bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private', 'checkin_media_rls', 'coach_photo_rls', 'profile_photo_rls', 'visio_rls')
    and has_function_privilege('anon', p.oid, 'execute')
    and p.oid not in (
      'public.ping()'::regprocedure,                                         -- réveil du serveur avant la connexion (20261025000000)
      'public.visio_voip_respond(text, text, uuid, boolean)'::regprocedure   -- iPhone réveillé par la push VoIP, sans session :
                                                                             -- jeton + secret d'appareil exigés (20261203010000)
    );
  if bad is not null then raise 'fonctions exécutables par anon hors liste blanche : %', bad; end if;
end $$;

-- ── Schémas privés fermés, briques des politiques bornées ───
do $$
declare bad text;
begin
  if has_schema_privilege('anon', 'private', 'usage') or has_schema_privilege('authenticated', 'private', 'usage') then
    raise 'schéma private ouvert à l''API'; end if;
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into bad
  from pg_proc p where p.pronamespace = 'private'::regnamespace
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  if bad is not null then raise 'fonctions de private exécutables par l''API : %', bad; end if;
  -- *_rls : seulement les fonctions appelées par les politiques de Storage et de Realtime, en security definer (ou
  -- immuables, sans lecture de table : visio_rls.topic_id découpe le nom du canal)
  select string_agg(p.oid::regprocedure::text, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('checkin_media_rls', 'coach_photo_rls', 'profile_photo_rls', 'visio_rls')
    and (has_function_privilege('anon', p.oid, 'execute')
         or (has_function_privilege('authenticated', p.oid, 'execute') and not p.prosecdef and p.provolatile <> 'i')
         or (has_function_privilege('authenticated', p.oid, 'execute') and p.proname not in ('can_read', 'can_upload', 'can_listen', 'can_send', 'topic_id')));
  if bad is not null then raise 'fonctions des schémas *_rls ouvertes au-delà des politiques : %', bad; end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname like '%\_rls' and c.relkind in ('r', 'v', 'm', 'p')) then
    raise 'table ou vue dans un schéma *_rls (ouvert à authenticated)'; end if;
end $$;

-- ── Tables de public : RLS (rls_disabled_in_public, SB-265) ─
do $$
declare bad text;
begin
  select string_agg(c.relname, ', ' order by 1) into bad from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if bad is not null then raise 'tables de public sans RLS : %', bad; end if;
  -- Tables étrangères et vues matérialisées : jamais de RLS possible, donc aucune dans public
  select string_agg(c.relname, ', ' order by 1) into bad from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('f', 'm');
  if bad is not null then raise 'table étrangère ou vue matérialisée dans public (lisible sans RLS) : %', bad; end if;
end $$;

-- ── Vues de public : jamais security definer (security_definer_view, SB-265) ─
do $$
declare bad text;
begin
  select string_agg(c.relname, ', ' order by 1) into bad from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
    and not coalesce(c.reloptions @> array['security_invoker=true'] or c.reloptions @> array['security_invoker=on'], false)
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'));
  if bad is not null then raise 'vues de public lisibles par l''API sans security_invoker : %', bad; end if;
end $$;

-- ── Droits et politiques cohérents (SB-265, SB-266) ─────
-- Un droit sans politique = refus silencieux de l'API (ou tout ouvert si la RLS saute) ; une politique sans droit =
-- règle morte, la table répond « permission denied » (nouvelle table sans GRANT, mémoire du 30/10). Les tables sans
-- aucun des deux (RLS sans politique, rls_enabled_no_policy) passent par les RPC : c'est le cas normal ici.
do $$
declare bad text;
begin
  with droits as (
    select c.oid, c.relname, r.rol, k.cmd
    from pg_class c, unnest(array['anon', 'authenticated']) r(rol), unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) k(cmd)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and case when k.cmd = 'DELETE' then has_table_privilege(r.rol, c.oid, k.cmd) else has_any_column_privilege(r.rol, c.oid, k.cmd) end
  ), pol as (
    select p.tablename, r.rol, k.cmd
    from pg_policies p, unnest(p.roles) r(rol),
         unnest(case when p.cmd = 'ALL' then array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] else array[p.cmd] end) k(cmd)
    where p.schemaname = 'public'
  )
  select string_agg(x, ', ' order by x) into bad from (
    select format('%s : %s pour %s sans politique', d.relname, d.cmd, d.rol) x from droits d
    where not exists (select 1 from pol where pol.tablename = d.relname and pol.rol in (d.rol, 'public') and pol.cmd = d.cmd)
    union all
    select format('%s : politique %s pour %s sans GRANT', p.tablename, p.cmd, p.rol) from pol p
    where p.rol in ('anon', 'authenticated')
      and not case when p.cmd = 'DELETE' then has_table_privilege(p.rol, format('public.%I', p.tablename)::regclass, p.cmd)
                   else has_any_column_privilege(p.rol, format('public.%I', p.tablename)::regclass, p.cmd) end
  ) s;
  if bad is not null then raise 'droits et politiques incohérents : %', bad; end if;
end $$;

-- ── Politiques : ni user_metadata, ni using(true) sur une donnée privée, ni doublons permissifs ─
do $$
declare bad text;
begin
  -- rls_references_user_metadata : user_metadata est modifiable par l'utilisateur lui-même
  select string_agg(format('%s.%s.%s', schemaname, tablename, policyname), ', ') into bad from pg_policies
  where coalesce(qual, '') || coalesce(with_check, '') ~* 'user_metadata|raw_user_meta_data|raw_app_meta_data';
  if bad is not null then raise 'politiques qui lisent les métadonnées de l''utilisateur : %', bad; end if;
  -- using(true) / with check(true) (SB-306) : seulement sur une table publique par nature
  select string_agg(format('%s.%s.%s', schemaname, tablename, policyname), ', ') into bad from pg_policies
  where (trim(coalesce(qual, '')) = 'true' or trim(coalesce(with_check, '')) = 'true')
    and (schemaname, tablename, policyname) not in (
      ('public', 'app_config', 'app_config_select')   -- interrupteurs de l'app (verrou payant, build minimale), aucun secret
    );
  if bad is not null then raise 'politiques ouvertes à tous (true) : %', bad; end if;
  -- multiple_permissive_policies : deux politiques permissives pour le même rôle et la même commande s'additionnent
  select string_agg(format('%s.%s (%s, %s)', schemaname, tablename, rol, cmd), ', ') into bad from (
    select schemaname, tablename, r.rol, p.cmd from pg_policies p, unnest(p.roles) r(rol)
    where p.permissive = 'PERMISSIVE' and p.schemaname in ('public', 'storage', 'realtime')
      and not (p.schemaname = 'storage' and p.tablename = 'objects')   -- une politique par compartiment (bucket_id = …),
                                                                       -- jamais deux pour le même compartiment (vu ci-dessous)
    group by 1, 2, 3, 4 having count(*) > 1) s;
  if bad is not null then raise 'politiques permissives multiples : %', bad; end if;
  -- Storage : chaque politique est bornée à un compartiment, un seul par commande et par compartiment
  select string_agg(policyname, ', ') into bad from pg_policies
  where schemaname = 'storage' and tablename = 'objects' and coalesce(qual, with_check) !~ '^\(?\(bucket_id = ''[a-z-]+''::text\)';
  if bad is not null then raise 'politiques de storage.objects sans compartiment : %', bad; end if;
  select string_agg(b || ' ' || cmd, ', ') into bad from (
    select substring(coalesce(qual, with_check) from 'bucket_id = ''([a-z-]+)''') b, cmd from pg_policies
    where schemaname = 'storage' and tablename = 'objects' group by 1, 2 having count(*) > 1) s;
  if bad is not null then raise 'deux politiques pour le même compartiment et la même commande : %', bad; end if;
end $$;

-- ── Compartiments Storage privés (SB-289, partie liste) ──
do $$
begin
  if exists (select 1 from storage.buckets where public) then
    raise 'compartiment public : %', (select string_agg(id, ', ') from storage.buckets where public); end if;
  if exists (select 1 from storage.buckets where file_size_limit is null or allowed_mime_types is null) then
    raise 'compartiment sans limite de taille ou de type : %',
      (select string_agg(id, ', ') from storage.buckets where file_size_limit is null or allowed_mime_types is null); end if;
end $$;

-- ── Realtime (SB-305, SB-306) ───────────────────────────
-- Aucune table de public n'est diffusée par postgres_changes : messages et visio passent par des canaux « broadcast »
-- privés (realtime.messages), filtrés par les politiques visio_listen / visio_send. Une table ajoutée à la publication
-- doit l'être ici, avec une politique SELECT (sans elle, rien n'arrive et aucune erreur ; avec using(true), tout le
-- monde reçoit tout).
do $$
declare bad text;
begin
  select string_agg(format('%s.%s', schemaname, tablename), ', ') into bad from pg_publication_tables
  where pubname = 'supabase_realtime'
    and format('%s.%s', schemaname, tablename) <> all (array[]::text[]);   -- liste attendue (vide au 07/12/2026)
  if bad is not null then raise 'tables diffusées par Realtime hors liste : %', bad; end if;
  if exists (select 1 from pg_publication where puballtables) then raise 'publication de toutes les tables'; end if;
  -- Canaux privés : lecture et écriture filtrées par une fonction, jamais ouvertes
  if not exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'SELECT'
                 and qual ~ 'can_listen') then raise 'realtime.messages sans politique de lecture filtrée'; end if;
  if not exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT'
                 and with_check ~ 'can_send') then raise 'realtime.messages sans politique d''envoi filtrée'; end if;
  select string_agg(policyname, ', ') into bad from pg_policies
  where schemaname = 'realtime' and tablename = 'messages' and 'anon' = any(roles);
  if bad is not null then raise 'politique Realtime ouverte à anon : %', bad; end if;
end $$;

-- ── Erreurs avalées sans trace (SB-271) ─────────────────
-- « exception when others then null » efface l'erreur sans rien écrire au journal. Interdit dans un déclencheur (une
-- notification ratée doit laisser un « raise warning », correction du 01/11, 8b32be57). Ailleurs, seulement là où
-- l'échec est attendu et sans conséquence, liste datée ci-dessous.
do $$
declare bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_temp%'
    and p.prosrc ~* 'when\s+others\s+then\s+null'
    and (p.prorettype = 'trigger'::regtype
         or p.oid not in (
           -- Tous relevés le 07/12/2026 ; chacun porte la raison sur la ligne de l'exception
           'private.visio_alert(text, text)'::regprocedure,       -- limite globale des alertes atteinte : l'appel n'en dépend pas
           'public.srv_admin_alert_claim(text)'::regprocedure,    -- visio démontée : l'e-mail part sans chiffres
           'public.visio_voip_respond(text, text, uuid, boolean)'::regprocedure,   -- Realtime absent : l'appelant relit la liste
           'private.voip_wake()'::regprocedure,                   -- coffre ou pg_net absents : la planification de chaque minute prend la file
           'private.review_alert()'::regprocedure,                -- error_reports absente ou limite atteinte : la révocation n'en dépend pas
           'private.rgpd_alert(text)'::regprocedure               -- idem : la purge continue
         ));
  if bad is not null then raise 'erreurs avalées sans trace (when others then null) : %', bad; end if;
end $$;
