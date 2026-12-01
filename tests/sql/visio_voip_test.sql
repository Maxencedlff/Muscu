-- Vérifications de supabase/migrations/20261203010000_visio_voip.sql (lancées par tests/sql/run.sh) : droits (aucun
-- accès direct aux tables, inscription pour authenticated, réponse de l'écran d'iOS pour anon avec le secret, file pour
-- service_role), inscription (forme du jeton et du secret, jeton qui change de compte, 5 appareils), file écrite par
-- le déclencheur (ring à l'appel, end au décroché, au refus, au raccrochage, au lien rompu ; rien sans appareil, rien
-- pour un vieil appel manqué), relecture à l'envoi (appel qui sonne encore, lien valable, ring de moins de 40 s, end vers
-- les seuls iPhones qui ont reçu le ring), contenu (id de l'appel et pseudo seulement), réponse avec le secret
-- (Refuser, Répondre, mauvais secret, tiers, appel fini) et « ça sonne » envoyé à l'appelant, jetons morts retirés.
-- Chaque bloc échoue (raise) si la règle n'est pas tenue.
-- Comptes simulés : C coach de E et F ; G ni coach ni élève.

create function pg_temp.pu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000006' || translate(c, 'cefg', '1234') || '0')::uuid $$;
create function pg_temp.plogin(c text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.pu(c)::text, ''), false) $$;
create function pg_temp.perr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.pu(text), pg_temp.plogin(text), pg_temp.perr(text) to authenticated, anon, service_role;

-- Jetons et secrets FAUX, évidents (jamais un vrai jeton d'Apple)
create function pg_temp.tok(n int) returns text language sql immutable as $$ select repeat(to_hex(n), 64 / length(to_hex(n))) $$;
create function pg_temp.sec(n int) returns text language sql immutable as $$ select repeat(to_hex(n + 10), 64 / length(to_hex(n + 10))) $$;
grant execute on function pg_temp.tok(int), pg_temp.sec(int) to authenticated, anon, service_role;

insert into auth.users (id) select pg_temp.pu(c) from unnest(array['c', 'e', 'f', 'g']) c;
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  (pg_temp.pu('c'), 'cam.vo', '🦁', now()), (pg_temp.pu('e'), 'eva.vo', '🦅', null),
  (pg_temp.pu('f'), 'fab.vo', '🐼', null), (pg_temp.pu('g'), 'gus.vo', '⭐', null);
insert into public.coach_links (student_id, coach_id) values (pg_temp.pu('e'), pg_temp.pu('c')), (pg_temp.pu('f'), pg_temp.pu('c'));
-- Plafond du relais des tests de la visio laissé de côté (visio_call refuserait « quota »)
delete from private.visio_turn_grants;
delete from private.social_rate where action in ('visio_call', 'visio_turn');

-- ── Droits ───────────────────────────────────────────────
do $$ begin
  if has_table_privilege('authenticated', 'public.push_voip_devices', 'select') or has_table_privilege('anon', 'public.push_voip_devices', 'select')
     or has_table_privilege('service_role', 'public.push_voip_devices', 'select') or has_table_privilege('service_role', 'private.voip_outbox', 'select') then
    raise 'accès direct aux tables VoIP'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.push_voip_devices'::regclass) then raise 'RLS de push_voip_devices'; end if;
  if has_function_privilege('anon', 'public.push_voip_register(text, text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.push_voip_register(text, text, text)', 'execute') then raise 'inscription : authenticated seulement'; end if;
  if not has_function_privilege('anon', 'public.visio_voip_respond(text, text, uuid, boolean)', 'execute') then raise 'réponse de l''écran d''iOS sans session'; end if;
  if has_function_privilege('authenticated', 'public.push_voip_claim(integer, text)', 'execute')
     or has_function_privilege('anon', 'public.push_voip_done(bigint[], jsonb, text[])', 'execute')
     or not has_function_privilege('service_role', 'public.push_voip_claim(integer, text)', 'execute') then raise 'file : service_role seulement'; end if;
  if has_function_privilege('authenticated', 'private.voip_wake()', 'execute') or has_function_privilege('service_role', 'private.visio_voip_enqueue()', 'execute') then
    raise 'fonctions privées exécutables par l''API'; end if;
  if not (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and (p.proname like 'push_voip%' or p.proname = 'visio_voip_respond')) then
    raise 'RPC VoIP : security definer et search_path vide'; end if;
end $$;

-- ── Inscription ──────────────────────────────────────────
set role authenticated;
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', '', false);
  if pg_temp.perr(format('select public.push_voip_register(%L, ''production'', %L)', pg_temp.tok(1), pg_temp.sec(1))) <> 'not_signed_in' then raise 'inscription sans compte'; end if;
  perform pg_temp.plogin('e');
  if pg_temp.perr(format('select public.push_voip_register(''xyz'', ''production'', %L)', pg_temp.sec(1))) <> 'invalid_token' then raise 'jeton mal formé'; end if;
  if pg_temp.perr(format('select public.push_voip_register(%L, ''prod'', %L)', pg_temp.tok(1), pg_temp.sec(1))) <> 'invalid_token' then raise 'environnement inconnu'; end if;
  if pg_temp.perr(format('select public.push_voip_register(%L, ''production'', ''court'')', pg_temp.tok(1))) <> 'invalid_token' then raise 'secret trop court'; end if;
  if pg_temp.perr(format('select public.push_voip_register(%L, ''production'', null)', pg_temp.tok(1))) <> 'invalid_token' then raise 'secret absent'; end if;
  perform public.push_voip_register(pg_temp.tok(1), 'production', pg_temp.sec(1));
  -- Le coach aussi (pour être appelé par son élève)
  perform pg_temp.plogin('c');
  perform public.push_voip_register(pg_temp.tok(3), 'sandbox', pg_temp.sec(3));
  -- Un jeton d'un autre compte passe au mien (même iPhone, autre compte connecté)
  perform pg_temp.plogin('g');
  perform public.push_voip_register(pg_temp.tok(2), 'production', pg_temp.sec(2));
  perform pg_temp.plogin('f');
  perform public.push_voip_register(pg_temp.tok(2), 'production', pg_temp.sec(4));
  -- unregister d'un jeton qui n'est pas à moi : rien
  perform public.push_voip_unregister(pg_temp.tok(1));
end $$;
reset role;
do $$ begin
  if (select user_id from public.push_voip_devices where token = pg_temp.tok(2)) <> pg_temp.pu('f') then raise 'jeton non repris par F'; end if;
  if (select secret_hash from public.push_voip_devices where token = pg_temp.tok(2)) <> sha256(convert_to(pg_temp.sec(4), 'UTF8')) then raise 'secret de F non gardé'; end if;
  if (select user_id from public.push_voip_devices where token = pg_temp.tok(1)) <> pg_temp.pu('e') then raise 'unregister a retiré le jeton d''un autre'; end if;
  if exists (select 1 from public.push_voip_devices where secret_hash = convert_to(pg_temp.sec(1), 'UTF8')) then raise 'secret gardé en clair'; end if;
end $$;
-- release : retire le jeton d'un AUTRE compte, jamais le mien
set role authenticated;
do $$ begin
  perform pg_temp.plogin('f');
  perform public.push_voip_release(pg_temp.tok(2));
  perform pg_temp.plogin('g');
  perform public.push_voip_release(pg_temp.tok(2));
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.push_voip_devices where token = pg_temp.tok(2)) then raise 'release n''a pas retiré le jeton de F'; end if;
end $$;
-- 5 appareils au plus : le plus ancien part
set role authenticated;
do $$ begin
  perform pg_temp.plogin('g');
  for i in 20..25 loop perform public.push_voip_register(pg_temp.tok(i), 'production', pg_temp.sec(i)); end loop;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.push_voip_devices where user_id = pg_temp.pu('g')) <> 5 then raise '5 appareils au plus'; end if;
  if exists (select 1 from public.push_voip_devices where token = pg_temp.tok(20)) then raise 'le plus ancien reste'; end if;
end $$;

-- ── File : ring à l'appel, end au décroché ───────────────
set role authenticated;
do $$
declare cid uuid;
begin
  perform pg_temp.plogin('c');
  cid := (public.visio_call(pg_temp.pu('e')) ->> 'id')::uuid;   -- C appelle E (qui a un iPhone inscrit)
  perform set_config('test.call1', cid::text, false);
  cid := (public.visio_call(pg_temp.pu('f')) ->> 'id')::uuid;   -- C appelle F (aucun iPhone inscrit) : rien en file
  perform set_config('test.call_f', cid::text, false);
end $$;
reset role;
do $$
declare cid uuid := current_setting('test.call1')::uuid;
begin
  if (select count(*) from private.voip_outbox o where o.call_id = cid and o.kind = 'ring' and o.recipient = pg_temp.pu('e')) <> 1 then raise 'ring absent'; end if;
  if exists (select 1 from private.voip_outbox o where o.call_id = current_setting('test.call_f')::uuid) then raise 'ring sans appareil'; end if;
end $$;
set role service_role;
do $$
declare j jsonb; cid uuid := current_setting('test.call1')::uuid;
begin
  if pg_temp.perr('select public.push_voip_claim(10, ''autre'')') <> 'kind' then raise 'sorte inconnue'; end if;
  j := public.push_voip_claim(10, 'ring');
  if jsonb_array_length(j) <> 1 then raise 'ring pris : %', j; end if;
  if j -> 0 ->> 'token' <> pg_temp.tok(1) or (j -> 0 ->> 'call')::uuid <> cid or j -> 0 ->> 'name' <> 'cam.vo'
     or (j -> 0 ->> 'wanted')::boolean is not true or j -> 0 ->> 'env' <> 'production' then raise 'ligne du ring : %', j; end if;
  -- Contenu : rien d'autre que l'id, le pseudo et de quoi l'envoyer
  if (select array_agg(k order by k) from jsonb_object_keys(j -> 0) k) <> array['call', 'env', 'id', 'kind', 'name', 'reason', 'token', 'wanted'] then
    raise 'clés de la ligne : %', j -> 0; end if;
  -- Déjà pris : plus rendu
  if jsonb_array_length(public.push_voip_claim(10, 'ring')) <> 0 then raise 'ring pris deux fois'; end if;
  perform public.push_voip_done(array[(j -> 0 ->> 'id')::bigint], jsonb_build_object((j -> 0 ->> 'id'), jsonb_build_array(pg_temp.tok(1), 'pas-un-jeton')), '{}');
end $$;
reset role;
do $$ begin
  if (select sent_tokens from private.voip_outbox o where o.call_id = current_setting('test.call1')::uuid and o.kind = 'ring') <> array[pg_temp.tok(1)] then
    raise 'jetons partis mal notés'; end if;
end $$;
-- E décroche dans l'app : end « answered » vers l'iPhone qui a sonné
set role authenticated;
do $$ begin
  perform pg_temp.plogin('e');
  perform public.visio_answer(current_setting('test.call1')::uuid, true);
end $$;
set role service_role;
do $$
declare j jsonb;
begin
  j := public.push_voip_claim(10, 'end');
  if jsonb_array_length(j) <> 1 or j -> 0 ->> 'reason' <> 'answered' or j -> 0 ->> 'token' <> pg_temp.tok(1)
     or (j -> 0 ->> 'wanted')::boolean is not true or j -> 0 ->> 'name' is not null then raise 'end après le décroché : %', j; end if;
end $$;
reset role;

-- Raccrocher ensuite (appel en cours) : plus rien, l'écran d'iOS est déjà parti
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform public.visio_hangup(current_setting('test.call1')::uuid);
end $$;
reset role;
do $$ begin
  if (select count(*) from private.voip_outbox o where o.call_id = current_setting('test.call1')::uuid) <> 2 then raise 'end de trop après le raccrochage d''un appel en cours'; end if;
end $$;

-- ── Annulé par l'appelant pendant qu'il sonne : end « ended » ; nouvel appel qui remplace : end aussi ──
set role authenticated;
do $$
declare a uuid; b uuid;
begin
  perform pg_temp.plogin('c');
  a := (public.visio_call(pg_temp.pu('e')) ->> 'id')::uuid;
  perform set_config('test.call2', a::text, false);
end $$;
set role service_role;
do $$
declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  perform public.push_voip_done(array[(j -> 0 ->> 'id')::bigint], jsonb_build_object((j -> 0 ->> 'id'), jsonb_build_array(pg_temp.tok(1))), '{}');
end $$;
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform public.visio_hangup(current_setting('test.call2')::uuid);
end $$;
set role service_role;
do $$
declare j jsonb := public.push_voip_claim(10, 'end');
begin
  if jsonb_array_length(j) <> 1 or j -> 0 ->> 'reason' <> 'ended' or (j -> 0 ->> 'call')::uuid <> current_setting('test.call2')::uuid then raise 'end à l''annulation : %', j; end if;
end $$;
reset role;

-- ── Relecture à l'envoi : appel manqué ou fini avant l'envoi, ring trop vieux → plus voulu ──
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform set_config('test.call3', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
reset role;
update private.voip_outbox set created_at = now() - interval '41 seconds' where call_id = current_setting('test.call3')::uuid;
set role service_role;
do $$
declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'wanted')::boolean is not false then raise 'ring de plus de 40 s encore voulu : %', j; end if;
end $$;
reset role;
-- Appel manqué (plus de 45 s) : un nouvel appel le termine sans end (rien ne sonnait plus)
update public.visio_calls set created_at = now() - interval '46 seconds' where id = current_setting('test.call3')::uuid;
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform set_config('test.call4', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
reset role;
do $$ begin
  if exists (select 1 from private.voip_outbox o where o.call_id = current_setting('test.call3')::uuid and o.kind = 'end') then raise 'end pour un appel déjà manqué'; end if;
end $$;

-- ── Réponse depuis l'écran d'iOS (anon, jeton + secret) ──
set role service_role;
do $$
declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'call')::uuid <> current_setting('test.call4')::uuid then raise 'ring de l''appel 4 : %', j; end if;
  perform public.push_voip_done(array[(j -> 0 ->> 'id')::bigint], jsonb_build_object((j -> 0 ->> 'id'), jsonb_build_array(pg_temp.tok(1))), '{}');
end $$;
reset role;
delete from realtime.messages where topic = 'visio-u:' || pg_temp.pu('c');
set role anon;
do $$
declare cid uuid := current_setting('test.call4')::uuid;
begin
  perform set_config('request.jwt.claim.sub', '', false);
  if pg_temp.perr(format('select public.visio_voip_respond(%L, %L, %L, false)', pg_temp.tok(1), pg_temp.sec(9), cid)) <> 'not_found' then raise 'mauvais secret accepté'; end if;
  if pg_temp.perr(format('select public.visio_voip_respond(%L, %L, %L, false)', pg_temp.tok(3), pg_temp.sec(3), cid)) <> 'not_found' then raise 'l''appelant refuse son propre appel'; end if;
  if pg_temp.perr(format('select public.visio_voip_respond(%L, %L, %L, false)', pg_temp.tok(21), pg_temp.sec(21), cid)) <> 'not_found' then raise 'un tiers refuse l''appel'; end if;
  if pg_temp.perr(format('select public.visio_voip_respond(%L, %L, %L, null)', pg_temp.tok(1), pg_temp.sec(1), cid)) <> 'not_found' then raise 'réponse vide'; end if;
  if (public.visio_voip_respond(pg_temp.tok(1), pg_temp.sec(1), cid, false) ->> 'state') <> 'declined' then raise 'refus depuis l''écran d''iOS'; end if;
  -- Déjà refusé : plus rien
  if pg_temp.perr(format('select public.visio_voip_respond(%L, %L, %L, true)', pg_temp.tok(1), pg_temp.sec(1), cid)) <> 'not_found' then raise 'réponse après le refus'; end if;
end $$;
reset role;
do $$ begin
  if (select state from public.visio_calls where id = current_setting('test.call4')::uuid) <> 'declined' then raise 'refus non écrit'; end if;
  if not exists (select 1 from realtime.messages m where m.topic = 'visio-u:' || pg_temp.pu('c') and m.event = 'ring' and m.private
                 and m.payload = jsonb_build_object('t', 'declined', 'call', current_setting('test.call4')::uuid)) then raise 'appelant pas prévenu du refus'; end if;
  if (select reason from private.voip_outbox o where o.call_id = current_setting('test.call4')::uuid and o.kind = 'end') <> 'declined' then raise 'end « declined » absent'; end if;
end $$;
-- Répondre depuis l'écran d'iOS : l'appel passe en cours, l'appelant est prévenu ; l'élève appelle son coach
set role authenticated;
do $$ begin
  perform pg_temp.plogin('e');
  perform set_config('test.call5', public.visio_call(null) ->> 'id', false);
end $$;
set role anon;
do $$ begin
  if (public.visio_voip_respond(pg_temp.tok(3), pg_temp.sec(3), current_setting('test.call5')::uuid, true) ->> 'state') <> 'live' then raise 'décroché depuis l''écran d''iOS'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from realtime.messages m where m.topic = 'visio-u:' || pg_temp.pu('e') and m.payload ->> 't' = 'answered') then raise 'appelant pas prévenu du décroché'; end if;
  if (select answered_at from public.visio_calls where id = current_setting('test.call5')::uuid) is null then raise 'heure du décroché'; end if;
end $$;

-- ── Lien rompu pendant que ça sonne (blocage) : appel effacé, end « ended » ; plus voulu ensuite ──
-- (sonneries déjà envoyées vieillies : la limite par couple, testée plus bas, ne joue pas ici)
reset role;
update private.voip_outbox set created_at = created_at - interval '2 hours' where claimed_at is not null;
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform set_config('test.call6', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
set role service_role;
do $$
declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  perform public.push_voip_done(array[(j -> 0 ->> 'id')::bigint], jsonb_build_object((j -> 0 ->> 'id'), jsonb_build_array(pg_temp.tok(1))), '{}');
end $$;
reset role;
delete from public.coach_links where student_id = pg_temp.pu('e') and coach_id = pg_temp.pu('c');
do $$ begin
  if (select reason from private.voip_outbox o where o.call_id = current_setting('test.call6')::uuid and o.kind = 'end') <> 'ended' then raise 'end au lien rompu'; end if;
  -- Plus aucun lien pour E : son jeton VoIP est retiré (privacy.html) ; C garde le sien (il suit encore F)
  if exists (select 1 from public.push_voip_devices where user_id = pg_temp.pu('e')) then raise 'jeton VoIP gardé sans aucun lien'; end if;
  if not exists (select 1 from public.push_voip_devices where user_id = pg_temp.pu('c')) then raise 'jeton du coach retiré alors qu''il suit encore un élève'; end if;
end $$;
-- Ring encore en file au moment du blocage : plus voulu
insert into public.coach_links (student_id, coach_id) values (pg_temp.pu('e'), pg_temp.pu('c'));
set role authenticated;
do $$ begin
  perform pg_temp.plogin('e');
  perform public.push_voip_register(pg_temp.tok(1), 'production', pg_temp.sec(1));
  perform pg_temp.plogin('c');
  perform set_config('test.call7', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
reset role;
insert into public.blocks (blocker_id, blocked_id) values (pg_temp.pu('e'), pg_temp.pu('c'));
-- Avec 20261127010000 le lien et l'appel disparaissent ; sans elle, private.visio_pair_ok refuse le couple bloqué
set role service_role;
do $$
declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  if exists (select 1 from jsonb_array_elements(j) x where (x ->> 'wanted')::boolean) then raise 'ring voulu malgré le blocage : %', j; end if;
end $$;
reset role;
delete from public.blocks where blocker_id = pg_temp.pu('e');

-- Couple de nouveau lié, E avec deux iPhones (tok 1 et 5) ; file vidée
insert into public.coach_links (student_id, coach_id) select pg_temp.pu('e'), pg_temp.pu('c')
  where not exists (select 1 from public.coach_links where student_id = pg_temp.pu('e') and coach_id = pg_temp.pu('c'));
delete from private.voip_outbox;
set role authenticated;
do $$ begin
  perform pg_temp.plogin('e');
  perform public.push_voip_register(pg_temp.tok(1), 'production', pg_temp.sec(1));
  perform public.push_voip_register(pg_temp.tok(5), 'production', pg_temp.sec(5));
end $$;

-- ── M1 : un end attend que le ring du même appel soit soldé ──
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform set_config('test.call8', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
set role service_role;
do $$ declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  if jsonb_array_length(j) <> 2 then raise 'ring vers les deux iPhones : %', j; end if;
  perform set_config('test.ring8', j -> 0 ->> 'id', false);   -- pris, envoi en cours (pas encore soldé)
end $$;
set role authenticated;
do $$ begin perform pg_temp.plogin('c'); perform public.visio_hangup(current_setting('test.call8')::uuid); end $$;
set role service_role;
do $$ begin
  if jsonb_array_length(public.push_voip_claim(10, 'end')) <> 0 then raise 'end pris pendant l''envoi du ring'; end if;
end $$;
reset role;
do $$ begin
  if (select claimed_at from private.voip_outbox where call_id = current_setting('test.call8')::uuid and kind = 'end') is not null then
    raise 'end retiré de la file au lieu d''attendre'; end if;
end $$;
set role service_role;
do $$
declare j jsonb;
begin
  perform public.push_voip_done(array[current_setting('test.ring8')::bigint],
    jsonb_build_object(current_setting('test.ring8'), jsonb_build_array(pg_temp.tok(1), pg_temp.tok(5))), '{}');
  j := public.push_voip_claim(10, 'end');
  if jsonb_array_length(j) <> 2 or j -> 0 ->> 'reason' <> 'ended' then raise 'end après le ring soldé : %', j; end if;
end $$;
reset role;
-- Ring pris mais jamais soldé (passe tombée en panne) : le end part quand même au bout de 30 s
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform set_config('test.call8b', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
set role service_role;
do $$ begin perform public.push_voip_claim(10, 'ring'); end $$;
set role authenticated;
do $$ begin perform pg_temp.plogin('c'); perform public.visio_hangup(current_setting('test.call8b')::uuid); end $$;
reset role;
update private.voip_outbox set claimed_at = now() - interval '31 seconds' where call_id = current_setting('test.call8b')::uuid and kind = 'ring';
set role service_role;
do $$ begin
  -- Aucun jeton noté pour ce ring : rien à fermer, mais la ligne est prise (plus jamais bloquée)
  perform public.push_voip_claim(10, 'end');
end $$;
reset role;
do $$ begin
  if (select claimed_at from private.voip_outbox where call_id = current_setting('test.call8b')::uuid and kind = 'end') is null then
    raise 'end bloqué par un ring jamais soldé'; end if;
end $$;

-- ── M2 : le end « declined » ne part pas à l'iPhone qui a refusé ──
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  perform set_config('test.call9', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
set role service_role;
do $$ declare j jsonb := public.push_voip_claim(10, 'ring');
begin
  perform public.push_voip_done(array[(j -> 0 ->> 'id')::bigint],
    jsonb_build_object(j -> 0 ->> 'id', jsonb_build_array(pg_temp.tok(1), pg_temp.tok(5))), '{}');
end $$;
set role anon;
do $$ begin perform public.visio_voip_respond(pg_temp.tok(1), pg_temp.sec(1), current_setting('test.call9')::uuid, false); end $$;
set role service_role;
do $$ declare j jsonb := public.push_voip_claim(10, 'end');
begin
  if jsonb_array_length(j) <> 1 or j -> 0 ->> 'token' <> pg_temp.tok(5) or j -> 0 ->> 'reason' <> 'declined' then
    raise 'end « declined » : seulement l''autre iPhone : %', j; end if;
end $$;
reset role;

-- ── M3 : 5 sonneries par 10 minutes et 10 par heure pour un même couple ; au-delà, aucun push VoIP ──
delete from private.voip_outbox;
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  for i in 1..6 loop perform public.visio_call(pg_temp.pu('e')); end loop;
  -- L'autre sens (E appelle C) est un autre couple
  perform pg_temp.plogin('e');
  perform public.visio_call(null);
end $$;
reset role;
do $$ begin
  if (select count(*) from private.voip_outbox where kind = 'ring' and recipient = pg_temp.pu('e')) <> 5 then raise '10 minutes : plus de 5 sonneries'; end if;
  if (select count(*) from private.voip_outbox where kind = 'ring' and recipient = pg_temp.pu('c')) <> 1 then raise 'autre couple bloqué'; end if;
end $$;
update private.voip_outbox set created_at = created_at - interval '11 minutes';
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  for i in 1..6 loop perform public.visio_call(pg_temp.pu('e')); end loop;
end $$;
reset role;
do $$ begin
  if (select count(*) from private.voip_outbox where kind = 'ring' and recipient = pg_temp.pu('e')) <> 10 then raise 'heure : plus de 10 sonneries'; end if;
end $$;
update private.voip_outbox set created_at = created_at - interval '11 minutes';
set role authenticated;
do $$ begin
  perform pg_temp.plogin('c');
  -- L'appel lui-même reste possible (il sonne app ouverte) ; seul le push VoIP ne part pas
  perform set_config('test.call10', public.visio_call(pg_temp.pu('e')) ->> 'id', false);
end $$;
reset role;
do $$ begin
  if nullif(current_setting('test.call10'), '') is null then raise 'appel refusé au-delà de la limite'; end if;
  if exists (select 1 from private.voip_outbox where call_id = current_setting('test.call10')::uuid) then raise 'push VoIP au-delà de 10 par heure'; end if;
end $$;
delete from private.social_rate where action = 'visio_call';

-- ── Alerte « mauvais topic » : error_reports, puis e-mail ──
set role service_role;
do $$ begin
  perform public.srv_voip_alert(3);
  if (public.srv_admin_alert_claim('VoipTopicRefused') ->> 'claimed') is null then raise 'jeton du jour de VoipTopicRefused'; end if;
end $$;
reset role;
-- Sans error_reports (retour arrière de 20261129010000 seul, rollback_nuit_check.sh) : l'alerte se perd sans erreur
do $$
declare ok boolean;
begin
  if to_regclass('public.error_reports') is not null then
    execute 'select exists (select 1 from public.error_reports where name = ''VoipTopicRefused'' and build = ''serveur'')' into ok;
    if not ok then raise 'alerte VoipTopicRefused non écrite'; end if;
    if pg_get_triggerdef((select oid from pg_trigger where tgname = 'error_reports_admin_alert')) not like '%VoipTopicRefused%' then
      raise 'VoipTopicRefused ne part pas par e-mail'; end if;
  end if;
  if has_function_privilege('authenticated', 'public.srv_voip_alert(integer)', 'execute') then raise 'srv_voip_alert ouverte à l''API'; end if;
end $$;
delete from private.admin_alert_sent where name = 'VoipTopicRefused';

-- ── Jetons morts retirés, suppression du compte ─────────
set role service_role;
do $$ begin perform public.push_voip_done('{}', '{}'::jsonb, array[pg_temp.tok(21)]); end $$;
reset role;
do $$ begin
  if exists (select 1 from public.push_voip_devices where token = pg_temp.tok(21)) then raise 'jeton mort gardé'; end if;
end $$;
delete from auth.users where id = pg_temp.pu('g');
do $$ begin
  if exists (select 1 from public.push_voip_devices where user_id = pg_temp.pu('g')) then raise 'jetons gardés après la suppression du compte'; end if;
end $$;

-- Ménage pour les tests suivants
delete from public.coach_links where coach_id = pg_temp.pu('c');
delete from private.voip_outbox;
delete from private.social_rate where action in ('visio_call', 'voip_register', 'visio_voip_respond');
