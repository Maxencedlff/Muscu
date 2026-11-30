-- Vérifications de supabase/migrations/20261130020000_bilans_media.sql (lancées par tests/sql/run.sh) : droits,
-- compartiment privé et ses politiques (storage.objects imité par supabase_stub.sql, l'API Storage par des INSERT /
-- SELECT / DELETE sous le rôle authenticated), préparation, envoi et validation d'une vidéo et d'un vocal joints à un
-- bilan, lecture par le seul coach destinataire et seulement une fois le bilan envoyé, bornes, retrait, interrupteur,
-- rôle retiré, lien rompu, clé changée, bilan fermé ou purgé, purge. Chaque bloc échoue (raise) si la règle n'est pas
-- tenue. Valeurs chiffrées factices (le serveur ne lit que leur forme) : aucune vraie clé.
--
-- Comptes simulés (pg_temp.mu('k') → …0000000007c1, l → c2, s → c3, t → c4, a → c5, u → c6) : K kim.m1 et L lea.m1
-- sont coachs ; S sol.m1 et T tom.m1 élèves de K, U uma.m1 élève de L ; A ami.m1 (ni coach ni élève).

create function pg_temp.merr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.mu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000007c' || translate(c, 'klstau', '123456'))::uuid $$;
create function pg_temp.mlogin(c text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.mu(c)::text, ''), false) $$;
-- Fichier n de l'élève c, bilan n de l'élève c
create function pg_temp.mid(c text, n int) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-0000007c' || translate(c, 'klstau', '123456') || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.rid(c text, n int) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-9000-0000007c' || translate(c, 'klstau', '123456') || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.mk(v text default 'A') returns text language sql immutable as
$$ select 'B' || v || repeat('A', 84) || 'A=' $$;
create function pg_temp.mprep(c text, n int, req int, kind text default 'video', ms int default 30000, kid text default repeat('a', 32))
  returns text language plpgsql as
$$
begin
  return public.student_media_prepare(pg_temp.mid(c, n), pg_temp.rid(c, req), kind, kid, ms, pg_temp.mk(), repeat('A', 16)) ->> 'path';
exception when others then return sqlerrm;
end
$$;
create function pg_temp.mpath(c text, n int) returns text language sql immutable as
$$ select pg_temp.mu(c)::text || '/' || pg_temp.mid(c, n)::text $$;
create function pg_temp.mupload(path text, size int default 6000000) returns text language plpgsql as
$$
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
    values ('checkin-media', path, (select auth.uid())::text, jsonb_build_object('size', size, 'mimetype', 'application/octet-stream'));
  return 'ok';
exception when others then return sqlerrm;
end
$$;
create function pg_temp.mvisible(path text) returns boolean language sql as
$$ select exists (select 1 from storage.objects o where o.bucket_id = 'checkin-media' and o.name = path) $$;
create function pg_temp.mcount(c text) returns int language sql as
$$ select jsonb_array_length(public.coach_checkin_media(pg_temp.mu(c)) -> 'media') $$;
grant execute on function pg_temp.merr(text), pg_temp.mu(text), pg_temp.mlogin(text), pg_temp.mid(text, int), pg_temp.rid(text, int),
  pg_temp.mk(text), pg_temp.mprep(text, int, int, text, int, text), pg_temp.mpath(text, int), pg_temp.mupload(text, int),
  pg_temp.mvisible(text), pg_temp.mcount(text) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.mu(c) from unnest(array['k', 'l', 's', 't', 'a', 'u']) c;
insert into public.user_profiles (user_id, username, avatar_emoji) values
  (pg_temp.mu('k'), 'kim.m1', '🦁'), (pg_temp.mu('l'), 'lea.m1', '🦊'), (pg_temp.mu('s'), 'sol.m1', '🦅'),
  (pg_temp.mu('t'), 'tom.m1', '🐼'), (pg_temp.mu('a'), 'ami.m1', '⭐'), (pg_temp.mu('u'), 'uma.m1', '🐻');
update public.user_profiles set coach_at = now() where user_id in (pg_temp.mu('k'), pg_temp.mu('l'));
insert into public.coach_links (student_id, coach_id) values
  (pg_temp.mu('s'), pg_temp.mu('k')), (pg_temp.mu('t'), pg_temp.mu('k')), (pg_temp.mu('u'), pg_temp.mu('l'));
-- Bilans demandés : S 1 à 3, T 1, U 1 (envoyés directement par la table : les RPC des bilans ont leurs propres tests)
insert into public.coach_checkin_requests (id, coach_id, student_id, name, items, period_start)
  select pg_temp.rid(s, n), pg_temp.mu(c), pg_temp.mu(s), 'Hebdo', '[{"key": "weight"}]'::jsonb, date '2026-11-23'
  from (values ('s', 1, 'k'), ('s', 2, 'k'), ('s', 3, 'k'), ('t', 1, 'k'), ('u', 1, 'l')) v(s, n, c);
-- Clés des coachs (publiées par leur RPC), « 18 ans ou plus » de S, U (pas T, pas encore)
do $$ begin
  perform pg_temp.mlogin('k'); perform public.coach_photo_key_set(repeat('a', 32), pg_temp.mk(), repeat('A', 200), repeat('A', 16), false);
  perform pg_temp.mlogin('l'); perform public.coach_photo_key_set(repeat('c', 32), pg_temp.mk('C'), repeat('A', 200), repeat('A', 16), false);
end $$;
insert into public.coach_photo_adults (user_id) values (pg_temp.mu('s')), (pg_temp.mu('u'));

-- ── Droits, compartiment, politiques ─────────────────────
do $$
declare f text; r text;
begin
  foreach f in array array['public.checkin_media', 'public.checkin_media_removed', 'private.checkin_media_trash'] loop
    if not (select c.relrowsecurity from pg_class c where c.oid = f::regclass) then raise 'RLS désactivée : %', f; end if;
    if exists (select 1 from pg_policies p where p.schemaname || '.' || p.tablename = f) then raise 'politique inattendue : %', f; end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, f, 'select') or has_table_privilege(r, f, 'insert') or has_table_privilege(r, f, 'update')
         or has_table_privilege(r, f, 'delete') then raise 'droit direct sur % pour %', f, r; end if;
    end loop;
  end loop;
  foreach f in array array['public.student_media_state()', 'public.student_media_prepare(uuid,uuid,text,text,int,text,text)',
      'public.student_media_commit(uuid)', 'public.student_media_remove(uuid)', 'public.coach_checkin_media(uuid)', 'public.coach_media_hide(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then raise 'anon exécute %', f; end if;
    if not has_function_privilege('authenticated', f, 'execute') then raise 'authenticated n''exécute pas %', f; end if;
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f::regprocedure) then raise 'security definer / search_path : %', f; end if;
  end loop;
  foreach f in array array['public.srv_checkin_media_purge_claim(int)', 'public.srv_checkin_media_purge_done(text[])'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then raise 'purge exécutable par l''app : %', f; end if;
    if not has_function_privilege('service_role', f, 'execute') then raise 'service_role n''exécute pas %', f; end if;
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f::regprocedure) then raise 'security definer / search_path : %', f; end if;
  end loop;
  foreach f in array array['private.checkin_media_on()', 'private.checkin_media_limits()', 'private.checkin_media_path(uuid,uuid)', 'private.checkin_media_trashed()'] loop
    if has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then raise 'brique privée exécutable : %', f; end if;
  end loop;
  if not has_schema_privilege('authenticated', 'checkin_media_rls', 'usage') or has_schema_privilege('anon', 'checkin_media_rls', 'usage') then raise 'droits du schéma des politiques'; end if;
  if (select array_agg(p.proname::text order by p.proname) from pg_proc p where p.pronamespace = 'checkin_media_rls'::regnamespace) <> array['can_read', 'can_upload']
    then raise 'fonctions du schéma des politiques'; end if;
  foreach f in array array['checkin_media_rls.can_upload(text)', 'checkin_media_rls.can_read(text)'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then raise 'droits de %', f; end if;
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f::regprocedure) then raise 'security definer / search_path : %', f; end if;
  end loop;
  if (select row(b.public, b.file_size_limit, b.allowed_mime_types)::text from storage.buckets b where b.id = 'checkin-media')
     is distinct from row(false, 20971520::bigint, array['application/octet-stream'])::text then raise 'compartiment : %', (select row(b.*) from storage.buckets b where b.id = 'checkin-media'); end if;
  if (select array_agg(p.cmd || ':' || p.roles::text order by p.cmd) from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname like 'checkin_media_%')
     <> array['DELETE:{authenticated}', 'INSERT:{authenticated}', 'SELECT:{authenticated}'] then raise 'politiques du compartiment'; end if;
  -- Production sur le plan gratuit de Supabase : éteint à l'installation, allumé à la main après le passage au plan Pro
  if (select c.value from public.app_config c where c.key = 'checkin_media_on') is distinct from 'false'::jsonb then raise 'interrupteur : pas éteint à l''installation'; end if;
end $$;
-- Le reste des tests : fonction allumée, comme après « Allumer la fonction » (docs/BILANS_MEDIA.md)
update public.app_config set value = 'true'::jsonb where key = 'checkin_media_on';

set role anon;
do $$ begin
  if pg_temp.merr($q$ select public.student_media_state() $q$) not like 'permission denied%' then raise 'anon : état'; end if;
  if pg_temp.merr($q$ select * from public.checkin_media $q$) not like 'permission denied%' then raise 'anon : table'; end if;
  if pg_temp.merr($q$ select checkin_media_rls.can_read('x') $q$) not like 'permission denied%' then raise 'anon : schéma des politiques'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 1)) not like '%row-level security%' then raise 'anon envoie un fichier'; end if;
end $$;
reset role;

set role authenticated;

-- ── Élève : état, préparation ────────────────────────────
do $$
declare st jsonb;
begin
  perform pg_temp.mlogin('a');
  st := public.student_media_state();
  if st ->> 'coach' <> 'false' or st ->> 'ready' <> 'false' or st -> 'key' <> 'null'::jsonb then raise 'sans coach : état %', st; end if;
  if pg_temp.mprep('a', 1, 1) <> 'not_found' then raise 'sans coach : préparation'; end if;
  perform pg_temp.mlogin('s');
  st := public.student_media_state();
  if st ->> 'enabled' <> 'true' or st ->> 'ready' <> 'true' or st ->> 'adult' <> 'true' or st #>> '{key,key_id}' <> repeat('a', 32)
     or st -> 'key' ? 'wrapped_key' or st -> 'media' <> '[]'::jsonb or st #>> '{limits,video,per_request}' <> '2'
     or st #>> '{limits,voice,max_ms}' <> '120000' or st #>> '{limits,total}' <> '24' then raise 'état de l''élève : %', st; end if;
  -- Bilan d'un autre élève, inconnu : not_found
  if pg_temp.merr(format('select public.student_media_prepare(%L, %L, %L, %L, 30000, %L, %L)', pg_temp.mid('s', 1), pg_temp.rid('t', 1), 'video', repeat('a', 32), pg_temp.mk(), repeat('A', 16))) <> 'not_found' then raise 'bilan d''un autre élève'; end if;
  if pg_temp.mprep('s', 1, 9) <> 'not_found' then raise 'bilan inconnu'; end if;
  if pg_temp.mprep('s', 1, 1, kid => repeat('c', 32)) <> 'key_changed' then raise 'clé d''un autre coach acceptée'; end if;
  -- Formes refusées
  if pg_temp.mprep('s', 1, 1, kind => 'photo') <> 'invalid_media' then raise 'sorte inconnue'; end if;
  if pg_temp.mprep('s', 1, 1, ms => 999) <> 'invalid_media' then raise 'durée trop courte'; end if;
  if pg_temp.mprep('s', 1, 1, ms => 60001) <> 'invalid_media' then raise 'vidéo de plus de 60 s'; end if;
  if pg_temp.mprep('s', 1, 1, kind => 'voice', ms => 120001) <> 'invalid_media' then raise 'vocal de plus de 120 s'; end if;
  if pg_temp.merr(format('select public.student_media_prepare(%L, %L, %L, %L, 30000, %L, %L)', pg_temp.mid('s', 1), pg_temp.rid('s', 1), 'video', repeat('a', 32), 'Bxyz', repeat('A', 16))) <> 'invalid_media' then raise 'clé éphémère mal formée'; end if;
  if pg_temp.merr(format('select public.student_media_prepare(%L, %L, %L, %L, 30000, %L, %L)', pg_temp.mid('s', 1), pg_temp.rid('s', 1), 'video', repeat('a', 32), pg_temp.mk(), 'AAA')) <> 'invalid_media' then raise 'IV mal formé'; end if;
  if pg_temp.mprep('s', 1, 1) <> pg_temp.mpath('s', 1) then raise 'chemin : %', pg_temp.mprep('s', 1, 1); end if;
  if pg_temp.mprep('s', 1, 1) <> 'invalid_media' then raise 'même identifiant deux fois'; end if;
  if pg_temp.mprep('s', 2, 1, kind => 'voice', ms => 120000) <> pg_temp.mpath('s', 2) then raise 'vocal de 120 s refusé'; end if;
  if jsonb_array_length(public.student_media_state() -> 'media') <> 0 then raise 'envoi en cours listé'; end if;
  -- Sans « 18 ans ou plus » : rien ne part
  perform pg_temp.mlogin('t');
  if pg_temp.mprep('t', 1, 1) <> 'not_adult' then raise 'envoi sans déclaration d''âge'; end if;
  if public.student_media_state() ->> 'adult' <> 'false' then raise 'T majeur par défaut'; end if;
  perform public.student_photo_adult();
  if pg_temp.mprep('t', 1, 1) <> pg_temp.mpath('t', 1) then raise 'T après la déclaration'; end if;
end $$;

-- ── Fichier : envoi, validation ; lecture seulement une fois le bilan envoyé ──
do $$
declare r jsonb;
begin
  perform pg_temp.mlogin('t');
  if pg_temp.mupload(pg_temp.mpath('s', 1)) not like '%row-level security%' then raise 'T envoie dans le dossier de S'; end if;
  perform pg_temp.mlogin('s');
  if pg_temp.mupload(pg_temp.mpath('s', 9)) not like '%row-level security%' then raise 'fichier sans préparation'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 1)) <> 'ok' then raise 'envoi refusé'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 1)) = 'ok' then raise 'second fichier au même chemin'; end if;
  if not pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'l''élève ne voit pas son fichier'; end if;
  update storage.objects o set metadata = '{"size": 5}' where o.name = pg_temp.mpath('s', 1);
  if (select (o.metadata ->> 'size')::int from storage.objects o where o.bucket_id = 'checkin-media' and o.name = pg_temp.mpath('s', 1)) <> 6000000 then raise 'fichier remplacé'; end if;
  if pg_temp.merr(format('select public.student_media_commit(%L)', pg_temp.mid('s', 2))) <> 'not_uploaded' then raise 'validation sans fichier'; end if;
  -- Vocal plus gros que sa borne (2 000 016 octets chiffrés)
  if pg_temp.mupload(pg_temp.mpath('s', 2), 2000017) <> 'ok' then raise 'envoi du vocal'; end if;
  if pg_temp.merr(format('select public.student_media_commit(%L)', pg_temp.mid('s', 2))) <> 'not_uploaded' then raise 'vocal trop gros validé'; end if;
  r := public.student_media_commit(pg_temp.mid('s', 1));
  if r ->> 'kind' <> 'video' or (r ->> 'bytes')::int <> 6000000 or (r ->> 'duration_ms')::int <> 30000 or r ->> 'request_id' <> pg_temp.rid('s', 1)::text
     or r ->> 'sent_at' is null then raise 'validation : %', r; end if;
  if public.student_media_commit(pg_temp.mid('s', 1)) -> 'sent_at' <> r -> 'sent_at' then raise 'nouvel essai de validation'; end if;
  r := public.student_media_state();
  if jsonb_array_length(r -> 'media') <> 1 or r #>> '{media,0,id}' <> pg_temp.mid('s', 1)::text or r #>> '{media,0,request_id}' <> pg_temp.rid('s', 1)::text then raise 'état après envoi : %', r; end if;
  -- Bilan pas encore envoyé : le coach ne voit ni la ligne ni le fichier
  perform pg_temp.mlogin('k');
  if pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'coach : fichier lisible avant l''envoi du bilan'; end if;
  if pg_temp.mcount('s') <> 0 then raise 'coach : fichier listé avant l''envoi du bilan'; end if;
  if pg_temp.merr(format('select public.student_media_commit(%L)', pg_temp.mid('s', 1))) <> 'not_found' then raise 'validation par le coach'; end if;
end $$;
reset role;
update public.coach_checkin_requests set answered_at = now() where id = pg_temp.rid('s', 1);
set role authenticated;
do $$
declare r jsonb;
begin
  perform pg_temp.mlogin('k');
  if not pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'coach : fichier illisible après l''envoi'; end if;
  r := public.coach_checkin_media(pg_temp.mu('s'));
  if jsonb_array_length(r -> 'media') <> 1 or r #>> '{media,0,path}' <> pg_temp.mpath('s', 1) or r #>> '{media,0,epk}' <> pg_temp.mk()
     or r #>> '{media,0,key_id}' <> repeat('a', 32) or r #>> '{media,0,iv}' <> repeat('A', 16) or r #>> '{media,0,kind}' <> 'video'
     or r #>> '{media,0,duration_ms}' <> '30000' or r #>> '{media,0,request_id}' <> pg_temp.rid('s', 1)::text then raise 'coach : liste %', r; end if;
  if pg_temp.mcount('t') <> 0 then raise 'coach : fichiers de T'; end if;
  perform pg_temp.mlogin('l');
  if pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'autre coach : fichier visible'; end if;
  if pg_temp.merr(format('select public.coach_checkin_media(%L)', pg_temp.mu('s'))) <> 'not_found' then raise 'autre coach : liste'; end if;
  perform pg_temp.mlogin('t');
  if pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'autre élève : fichier visible'; end if;
  if pg_temp.merr(format('select public.coach_checkin_media(%L)', pg_temp.mu('s'))) <> 'not_found' then raise 'élève : liste du coach'; end if;
  perform pg_temp.mlogin('a');
  if pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'ami : fichier visible'; end if;
  -- Le coach n'efface aucun fichier (politique DELETE : dossier de l'élève seulement)
  perform pg_temp.mlogin('k');
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects o where o.bucket_id = 'checkin-media' and o.name = pg_temp.mpath('s', 1);
  perform set_config('storage.allow_delete_query', 'false', true);
  perform pg_temp.mlogin('s');
  if not pg_temp.mvisible(pg_temp.mpath('s', 1)) then raise 'fichier effacé par le coach'; end if;
  -- Bilan envoyé : plus rien à joindre
  if pg_temp.mprep('s', 3, 1, kind => 'voice') <> 'closed' then raise 'bilan envoyé : nouvel envoi'; end if;
end $$;

-- ── Bornes : par bilan, au total, débit ──────────────────
do $$
begin
  perform pg_temp.mlogin('s');
  -- Bilan 2 : 2 vidéos, pas une troisième ; 1 vocal, pas un deuxième
  if pg_temp.mprep('s', 10, 2) <> pg_temp.mpath('s', 10) then raise 'vidéo 1 du bilan 2'; end if;
  if pg_temp.mprep('s', 11, 2) <> pg_temp.mpath('s', 11) then raise 'vidéo 2 du bilan 2'; end if;
  if pg_temp.mprep('s', 12, 2) <> 'too_many' then raise 'troisième vidéo'; end if;
  if pg_temp.mprep('s', 12, 2, kind => 'voice') <> pg_temp.mpath('s', 12) then raise 'vocal du bilan 2'; end if;
  if pg_temp.mprep('s', 13, 2, kind => 'voice') <> 'too_many' then raise 'deuxième vocal'; end if;
end $$;
reset role;
-- Au total : 24 vidéos de S chez K (3 déjà ; 21 de plus insérées sur le bilan 3, hors limite par bilan)
insert into public.checkin_media (id, student_id, coach_id, request_id, key_id, kind, duration_ms, epk, iv, state)
  select pg_temp.mid('s', 100 + g), pg_temp.mu('s'), pg_temp.mu('k'), pg_temp.rid('s', 3), repeat('a', 32), 'video', 20000, pg_temp.mk(), repeat('A', 16), 'ready'
  from generate_series(1, 21) g;
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 14, 3) <> 'too_many' then raise 'vingt-cinquième vidéo'; end if;
  if pg_temp.mprep('s', 14, 3, kind => 'voice') <> pg_temp.mpath('s', 14) then raise 'vocal après 24 vidéos'; end if;
end $$;
reset role;
delete from public.checkin_media m where m.id in (select pg_temp.mid('s', 100 + g) from generate_series(1, 21) g);
-- Débit : 20 par 24 h (S en a préparé 6)
insert into private.social_rate (user_id, action) select pg_temp.mu('s'), 'checkin_media' from generate_series(1, 14);
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 15, 3) <> 'rate_limited' then raise 'débit'; end if;
end $$;
reset role;
delete from private.social_rate r where r.user_id = pg_temp.mu('s') and r.action = 'checkin_media';
set role authenticated;

-- ── Coach : faire disparaître un fichier reçu ────────────
do $$
begin
  perform pg_temp.mlogin('l');
  perform public.coach_media_hide(pg_temp.mid('s', 1));   -- pas son élève : sans effet
  perform pg_temp.mlogin('s');
  if pg_temp.merr(format('select public.coach_media_hide(%L)', pg_temp.mid('s', 1))) <> 'not_found' then raise 'élève : masquer'; end if;
  if jsonb_array_length(public.student_media_state() -> 'media') <> 1 then raise 'fichier masqué par un autre'; end if;
  perform pg_temp.mlogin('k');
  perform public.coach_media_hide(pg_temp.mid('s', 1));
  if pg_temp.mvisible(pg_temp.mpath('s', 1)) or pg_temp.mcount('s') <> 0 then raise 'masqué : encore lisible'; end if;
  perform pg_temp.mlogin('s');
  if jsonb_array_length(public.student_media_state() -> 'media') <> 0 then raise 'masqué : encore listé'; end if;
  -- L'élève est prévenu : sorte et durée du fichier supprimé, rien d'autre
  if (select count(*) from jsonb_array_elements(public.student_media_state() -> 'removed') x
      where x ->> 'id' = pg_temp.mid('s', 1)::text and x ? 'kind' and x ? 'duration_ms' and x ? 'removed_at' and not x ? 'epk') <> 1 then
    raise 'masqué : élève pas prévenu (%)', public.student_media_state() -> 'removed'; end if;
  if pg_temp.merr($q$ select * from public.checkin_media_removed $q$) not like 'permission denied%' then raise 'avis de suppression lisible en direct'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('s', 1)) then raise 'masqué : pas en file'; end if;
end $$;
set role authenticated;

-- ── Retrait par l'élève ──────────────────────────────────
do $$
begin
  perform pg_temp.mlogin('s');
  if pg_temp.mupload(pg_temp.mpath('s', 10)) <> 'ok' then raise 'envoi 10'; end if;
  perform public.student_media_commit(pg_temp.mid('s', 10));
  perform pg_temp.mlogin('k');
  perform public.student_media_remove(pg_temp.mid('s', 10));   -- le coach ne retire rien
  perform pg_temp.mlogin('s');
  if jsonb_array_length(public.student_media_state() -> 'media') <> 1 then raise 'retrait par le coach'; end if;
  perform public.student_media_remove(pg_temp.mid('s', 10));
  perform public.student_media_remove(pg_temp.mid('s', 10));   -- silencieux la seconde fois
  if jsonb_array_length(public.student_media_state() -> 'media') <> 0 then raise 'retrait : état'; end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects o where o.bucket_id = 'checkin-media' and o.name = pg_temp.mpath('s', 10);
  perform set_config('storage.allow_delete_query', 'false', true);
  if pg_temp.mvisible(pg_temp.mpath('s', 10)) then raise 'retrait : fichier resté'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('s', 10)) then raise 'retrait : pas en file'; end if;
  if pg_temp.merr($q$ delete from storage.objects $q$) not like 'Direct deletion from storage tables is not allowed%' then raise 'verrou du stockage'; end if;
end $$;

-- ── Rôle de coach retiré : plus rien à lire ──────────────
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mupload(pg_temp.mpath('s', 11)) <> 'ok' then raise 'envoi 11'; end if;
  perform public.student_media_commit(pg_temp.mid('s', 11));
end $$;
reset role;
update public.coach_checkin_requests set answered_at = now() where id = pg_temp.rid('s', 2);
update public.user_profiles set coach_at = null where user_id = pg_temp.mu('k');
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('k');
  if pg_temp.mvisible(pg_temp.mpath('s', 11)) then raise 'ancien coach : fichier lisible'; end if;
  if pg_temp.merr(format('select public.coach_checkin_media(%L)', pg_temp.mu('s'))) <> 'not_found' then raise 'ancien coach : liste'; end if;
  if pg_temp.merr(format('select public.coach_media_hide(%L)', pg_temp.mid('s', 11))) <> 'not_found' then raise 'ancien coach : masquer'; end if;
  perform pg_temp.mlogin('s');
  if public.student_media_state() ->> 'ready' <> 'false' then raise 'élève d''un ancien coach : prêt'; end if;
  if jsonb_array_length(public.student_media_state() -> 'media') <> 1 then raise 'rôle retiré : fichiers de l''élève effacés'; end if;
end $$;
reset role;
update public.user_profiles set coach_at = now() where user_id = pg_temp.mu('k');

-- ── Interrupteur app_config.checkin_media_on ─────────────
update public.app_config set value = 'false'::jsonb where key = 'checkin_media_on';
set role authenticated;
do $$
declare r text;
begin
  perform pg_temp.mlogin('s');
  if (public.student_media_state() ->> 'enabled')::boolean is not false then raise 'interrupteur : enabled vrai éteint'; end if;
  if jsonb_array_length(public.student_media_state() -> 'media') <> 1 then raise 'interrupteur : S ne voit plus ses fichiers'; end if;
  if pg_temp.mprep('s', 16, 3) <> 'disabled' then raise 'interrupteur : préparation'; end if;
  if pg_temp.merr(format('select public.student_media_commit(%L)', pg_temp.mid('s', 14))) <> 'disabled' then raise 'interrupteur : validation'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 14)) not like '%row-level security%' then raise 'interrupteur : dépôt accepté'; end if;
  if not pg_temp.mvisible(pg_temp.mpath('s', 11)) then raise 'interrupteur : S ne lit plus son dossier'; end if;
  perform pg_temp.mlogin('k');
  if pg_temp.mvisible(pg_temp.mpath('s', 11)) then raise 'interrupteur : K lit encore'; end if;
  r := pg_temp.merr(format('select public.coach_checkin_media(%L)', pg_temp.mu('s')));
  if r <> 'disabled' then raise 'interrupteur : liste du coach (%)', r; end if;
end $$;
reset role;
delete from public.app_config where key = 'checkin_media_on';
do $$ begin if private.checkin_media_on() then raise 'interrupteur : absent mais allumé'; end if; end $$;
insert into public.app_config (key, value) values ('checkin_media_on', 'true'::jsonb);

-- ── Clé du coach changée : fichiers de l'ancienne clé effacés ──
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('k');
  if pg_temp.mcount('s') <> 1 then raise 'avant la nouvelle clé'; end if;
  perform public.coach_photo_key_set(repeat('d', 32), pg_temp.mk('D'), repeat('B', 200), repeat('B', 16), true);
  if pg_temp.mcount('s') <> 0 then raise 'fichiers de l''ancienne clé restés'; end if;
  perform pg_temp.mlogin('s');
  if jsonb_array_length(public.student_media_state() -> 'media') <> 0 then raise 'élève : fichiers de l''ancienne clé'; end if;
  if pg_temp.mprep('s', 17, 3) <> 'key_changed' then raise 'ancienne clé acceptée'; end if;
  if pg_temp.mprep('s', 17, 3, kid => repeat('d', 32)) <> pg_temp.mpath('s', 17) then raise 'nouvelle clé refusée'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('s', 11)) then raise 'clé changée : pas en file'; end if;
end $$;

-- ── Bilan fermé sans être envoyé, bilan purgé : fichiers effacés ──
update public.coach_checkin_requests set cancelled_at = now() where id = pg_temp.rid('s', 3);
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 18, 3, kind => 'voice', kid => repeat('d', 32)) <> 'closed' then raise 'bilan fermé : envoi'; end if;
end $$;
reset role;
do $$
declare paths text[]; orphan text := pg_temp.mu('u')::text || '/' || pg_temp.mid('u', 7)::text;
begin
  -- Préparation de T vieille de 2 h ; fichier sans ligne envoyé il y a 2 h
  update public.checkin_media m set created_at = now() - interval '2 hours' where m.id = pg_temp.mid('t', 1);
  insert into storage.objects (bucket_id, name, owner_id, metadata, created_at)
    values ('checkin-media', orphan, pg_temp.mu('u')::text, '{"size": 100}', now() - interval '2 hours');
  set local role service_role;
  select array_agg(x) into paths from public.srv_checkin_media_purge_claim(1000) x;
  if not (pg_temp.mpath('t', 1) = any (paths)) then raise 'purge : envoi pas abouti absent %', paths; end if;
  if not (orphan = any (paths)) then raise 'purge : fichier orphelin absent %', paths; end if;
  if not (pg_temp.mpath('s', 17) = any (paths)) then raise 'purge : bilan fermé absent %', paths; end if;
  if (select count(*) from public.srv_checkin_media_purge_claim(2)) <> 2 then raise 'purge : borne'; end if;
  if public.srv_checkin_media_purge_done(paths) <> cardinality(paths) then raise 'purge : file soldée'; end if;
  reset role;
  if exists (select 1 from public.checkin_media m where m.id in (pg_temp.mid('t', 1), pg_temp.mid('s', 17))) then raise 'purge : lignes restées'; end if;
end $$;
-- Purge des bilans (24 mois) : le bilan part, ses fichiers aussi
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('u');
  if pg_temp.mprep('u', 1, 1, kid => repeat('c', 32)) <> pg_temp.mpath('u', 1) then raise 'U prépare'; end if;
  if pg_temp.mupload(pg_temp.mpath('u', 1)) <> 'ok' then raise 'U envoie'; end if;
  perform public.student_media_commit(pg_temp.mid('u', 1));
end $$;
reset role;
update public.coach_checkin_requests set sent_at = now() - interval '25 months' where id = pg_temp.rid('u', 1);
select private.checkin_purge();
do $$ begin
  if exists (select 1 from public.checkin_media m where m.id = pg_temp.mid('u', 1)) then raise 'bilan purgé : fichier resté'; end if;
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('u', 1)) then raise 'bilan purgé : pas en file'; end if;
end $$;

-- ── Sondes de l'audit RSSI du 30/11/2026, reprises en tests ──
insert into public.coach_checkin_requests (id, coach_id, student_id, name, items, period_start)
  values (pg_temp.rid('s', 5), pg_temp.mu('k'), pg_temp.mu('s'), 'Hebdo', '[{"key": "weight"}]'::jsonb, date '2026-11-30'),
         (pg_temp.rid('s', 6), pg_temp.mu('k'), pg_temp.mu('s'), 'Hebdo', '[{"key": "weight"}]'::jsonb, date '2026-11-30');
-- P1 : préparé sur un bilan ouvert, bilan envoyé avant la validation : closed, rien de visible
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 21, 5, kid => repeat('d', 32)) <> pg_temp.mpath('s', 21) then raise 'P1 : préparation'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 21)) <> 'ok' then raise 'P1 : dépôt'; end if;
end $$;
reset role;
update public.coach_checkin_requests set answered_at = now() where id = pg_temp.rid('s', 5);
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.merr(format('select public.student_media_commit(%L)', pg_temp.mid('s', 21))) not like '%closed%' then raise 'P1 : validation après l''envoi du bilan acceptée'; end if;
  perform pg_temp.mlogin('k');
  if exists (select 1 from jsonb_array_elements(public.coach_checkin_media(pg_temp.mu('s')) -> 'media') x where x ->> 'id' = pg_temp.mid('s', 21)::text) then raise 'P1 : le coach le voit'; end if;
end $$;
-- P2 : fichier prêt d'un bilan envoyé, l'élève l'efface du stockage (sa politique DELETE) : plus listé ni chez lui ni chez
-- le coach, pas de nouveau dépôt possible, la purge efface la ligne
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 22, 6, kid => repeat('d', 32)) <> pg_temp.mpath('s', 22) then raise 'P2 : préparation'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 22)) <> 'ok' then raise 'P2 : dépôt'; end if;
  perform public.student_media_commit(pg_temp.mid('s', 22));
end $$;
reset role;
update public.coach_checkin_requests set answered_at = now() where id = pg_temp.rid('s', 6);
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('k');
  if not exists (select 1 from jsonb_array_elements(public.coach_checkin_media(pg_temp.mu('s')) -> 'media') x where x ->> 'id' = pg_temp.mid('s', 22)::text) then raise 'P2 : le coach ne voit pas le fichier prêt'; end if;
  perform pg_temp.mlogin('s');
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects o where o.bucket_id = 'checkin-media' and o.name = pg_temp.mpath('s', 22);
  perform set_config('storage.allow_delete_query', 'false', true);
  if pg_temp.mvisible(pg_temp.mpath('s', 22)) then raise 'P2 : fichier pas effacé'; end if;
  if (public.student_media_state() -> 'media')::text like '%' || pg_temp.mid('s', 22)::text || '%' then raise 'P2 : encore listé chez l''élève'; end if;
  if pg_temp.mupload(pg_temp.mpath('s', 22)) not like '%row-level security%' then raise 'P2 : nouveau dépôt accepté sur une ligne prête'; end if;
  perform pg_temp.mlogin('k');
  if exists (select 1 from jsonb_array_elements(public.coach_checkin_media(pg_temp.mu('s')) -> 'media') x where x ->> 'id' = pg_temp.mid('s', 22)::text) then raise 'P2 : encore listé chez le coach'; end if;
end $$;
reset role;
update public.checkin_media set sent_at = now() - interval '2 hours' where id = pg_temp.mid('s', 22);
select count(*) from public.srv_checkin_media_purge_claim(100);
do $$ begin
  if exists (select 1 from public.checkin_media m where m.id = pg_temp.mid('s', 22)) then raise 'P2 : la purge garde une ligne sans fichier'; end if;
end $$;
-- P3 : clé du coach changée sur place (key_id modifié par UPDATE) : ce qui était chiffré pour l'ancienne part, en file
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 23, 6, kid => repeat('d', 32)) <> 'closed' then raise 'P3 : bilan envoyé'; end if;
end $$;
reset role;
insert into public.coach_checkin_requests (id, coach_id, student_id, name, items, period_start)
  values (pg_temp.rid('s', 7), pg_temp.mu('k'), pg_temp.mu('s'), 'Hebdo', '[{"key": "weight"}]'::jsonb, date '2026-11-30');
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 24, 7, kid => repeat('d', 32)) <> pg_temp.mpath('s', 24) then raise 'P3 : préparation'; end if;
end $$;
reset role;
update public.coach_photo_keys set wrap_iv = repeat('B', 16) where coach_id = pg_temp.mu('k');
do $$ begin if not exists (select 1 from public.checkin_media m where m.id = pg_temp.mid('s', 24)) then raise 'P3 : autre colonne changée, fichier effacé'; end if; end $$;
update public.coach_photo_keys set key_id = repeat('e', 32) where coach_id = pg_temp.mu('k');
do $$ begin
  if exists (select 1 from public.checkin_media m where m.coach_id = pg_temp.mu('k') and m.key_id = repeat('d', 32)) then raise 'P3 : fichiers de l''ancienne clé restés'; end if;
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('s', 24)) then raise 'P3 : pas en file'; end if;
end $$;
update public.coach_photo_keys set key_id = repeat('d', 32) where coach_id = pg_temp.mu('k');

-- ── Lien rompu, compte supprimé ──────────────────────────
insert into public.coach_checkin_requests (id, coach_id, student_id, name, items, period_start)
  values (pg_temp.rid('t', 2), pg_temp.mu('k'), pg_temp.mu('t'), 'Hebdo', '[{"key": "weight"}]'::jsonb, date '2026-11-30');
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('t');
  if pg_temp.mprep('t', 2, 2, kind => 'voice', ms => 5000, kid => repeat('d', 32)) <> pg_temp.mpath('t', 2) then raise 'T prépare'; end if;
  perform public.coach_leave();
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.checkin_media m where m.student_id = pg_temp.mu('t')) then raise 'lien rompu : lignes restées'; end if;
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('t', 2)) then raise 'lien rompu : pas en file'; end if;
end $$;
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 19, 2, kind => 'voice', kid => repeat('d', 32)) <> 'closed' then raise 'bilan envoyé (2)'; end if;
end $$;
reset role;
insert into public.coach_checkin_requests (id, coach_id, student_id, name, items, period_start)
  values (pg_temp.rid('s', 4), pg_temp.mu('k'), pg_temp.mu('s'), 'Hebdo', '[{"key": "weight"}]'::jsonb, date '2026-11-30');
set role authenticated;
do $$ begin
  perform pg_temp.mlogin('s');
  if pg_temp.mprep('s', 20, 4, kind => 'voice', kid => repeat('d', 32)) <> pg_temp.mpath('s', 20) then raise 'S prépare (4)'; end if;
end $$;
reset role;
delete from auth.users where id = pg_temp.mu('s');
do $$ begin
  if exists (select 1 from public.checkin_media m where m.student_id = pg_temp.mu('s')) then raise 'compte supprimé : lignes restées'; end if;
  if not exists (select 1 from private.checkin_media_trash t where t.path = pg_temp.mpath('s', 20)) then raise 'compte supprimé : pas en file'; end if;
end $$;

-- ── Nettoyage (les autres tests partent d'une base sans ces comptes) ──
set storage.allow_delete_query = 'true';
delete from storage.objects o where o.bucket_id = 'checkin-media';
reset storage.allow_delete_query;
delete from private.checkin_media_trash;
delete from private.social_rate r where r.user_id in (select pg_temp.mu(c) from unnest(array['k', 'l', 's', 't', 'a', 'u']) c);
delete from auth.users where id in (select pg_temp.mu(c) from unnest(array['k', 'l', 't', 'a', 'u']) c);
delete from public.coach_photo_adults where user_id in (select pg_temp.mu(c) from unnest(array['k', 'l', 's', 't', 'a', 'u']) c);
