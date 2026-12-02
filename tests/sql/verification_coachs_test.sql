-- Vérifications de 20261204010000_verification_coachs.sql (écran de vérification des coachs), lancées par
-- tests/sql/run.sh. Comptes simulés …00000c0eXXXX : M administrateur, D1 et D2 deux demandeurs, X un compte
-- ordinaire. Rien n'est appliqué en production : Postgres local jetable.

create function pg_temp.verr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.vu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000c0e' || c)::uuid $$;
create function pg_temp.vlogin(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', u::text, false) $$;
-- Les autres fichiers de test laissent des demandes : on ne regarde que celles des comptes de ce fichier
create function pg_temp.vmine(a jsonb) returns jsonb language sql immutable as
$$ select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from jsonb_array_elements(a) with ordinality t(x, o) where x ->> 'username' like 'verif.%' $$;
grant execute on function pg_temp.verr(text), pg_temp.vu(text), pg_temp.vlogin(uuid), pg_temp.vmine(jsonb) to authenticated, anon, service_role;

insert into auth.users (id, email) values (pg_temp.vu('0a01'), 'max@exemple.fr'), (pg_temp.vu('0d01'), 'coach1@exemple.fr'),
  (pg_temp.vu('0d02'), 'coach2@exemple.fr'), (pg_temp.vu('0e01'), null);
insert into public.user_profiles (user_id, username, avatar_emoji) values
  (pg_temp.vu('0a01'), 'verif.m', '🦁'), (pg_temp.vu('0d01'), 'verif.d1', '🦊'), (pg_temp.vu('0d02'), 'verif.d2', '🐼'), (pg_temp.vu('0e01'), 'verif.x', '⭐');
insert into private.admins (user_id, note) values (pg_temp.vu('0a01'), 'essai');

-- Deux demandes en attente
set role authenticated;
do $$ begin
  perform pg_temp.vlogin(pg_temp.vu('0d01'));
  perform public.coach_request_submit('Lucie Martin', '04912 ED 0123', 'BPJEPS');
  perform pg_temp.vlogin(pg_temp.vu('0d02'));
  perform public.coach_request_submit('Paul Durand', 'AB123456', 'Licence STAPS');
end $$;
reset role;

-- ── Droits : rien de lisible ni d'écrivable sans passer par les RPC ──
do $$ begin
  if has_table_privilege('authenticated', 'private.admins', 'select') or has_table_privilege('service_role', 'private.admins', 'select') then raise 'admins lisible'; end if;
  if has_table_privilege('authenticated', 'private.admin_log', 'select') then raise 'journal lisible'; end if;
  if has_function_privilege('anon', 'public.admin_coach_queue()', 'execute') then raise 'anon lit la file'; end if;
  if has_function_privilege('anon', 'public.admin_coach_decide(uuid, text, text)', 'execute') then raise 'anon décide'; end if;
  if has_function_privilege('authenticated', 'public.srv_coach_decision_claim(uuid, uuid)', 'execute') then raise 'claim ouvert aux clients'; end if;
  if has_function_privilege('authenticated', 'public.srv_coach_decision_release(uuid)', 'execute') then raise 'release ouvert aux clients'; end if;
  if not has_function_privilege('service_role', 'public.srv_coach_decision_claim(uuid, uuid)', 'execute') then raise 'claim fermé au serveur'; end if;
  if has_function_privilege('authenticated', 'private.is_admin(uuid)', 'execute') then raise 'is_admin ouvert'; end if;
  if has_column_privilege('service_role', 'public.coach_requests', 'decision_mailed_at', 'update') then raise 'service_role écrit decision_mailed_at en direct'; end if;
end $$;

-- ── Un compte ordinaire ne voit rien (not_found), même un demandeur ──
set role authenticated;
do $$ begin
  perform pg_temp.vlogin(pg_temp.vu('0e01'));
  if pg_temp.verr('select public.admin_coach_queue()') is distinct from 'not_found' then raise 'file ouverte à un compte ordinaire'; end if;
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L)', pg_temp.vu('0d01'), 'approve')) is distinct from 'not_found' then raise 'décision par un compte ordinaire'; end if;
  perform pg_temp.vlogin(pg_temp.vu('0d01'));
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L)', pg_temp.vu('0d01'), 'approve')) is distinct from 'not_found' then raise 'se valider soi-même'; end if;
  if pg_temp.verr($q$ insert into private.admins (user_id) values (auth.uid()) $q$) not like 'permission denied%' then raise 's''ajouter administrateur'; end if;
  if (public.coach_request_state() ->> 'is_coach')::boolean then raise 'rôle donné'; end if;
end $$;

-- ── File de l'administrateur : pièces, lien EAPS, ordre ──
do $$
declare q jsonb;
begin
  perform pg_temp.vlogin(pg_temp.vu('0a01'));
  q := public.admin_coach_queue();
  q := jsonb_build_object('pending', pg_temp.vmine(q -> 'pending'), 'decided', pg_temp.vmine(q -> 'decided'), 'all', q);
  if jsonb_array_length(q -> 'pending') <> 2 then raise 'file : %', q; end if;
  if q #>> '{pending,0,username}' <> 'verif.d1' or q #>> '{pending,0,card_number}' <> '04912ED0123'
     or q #>> '{pending,0,card_name}' <> 'Lucie Martin' or q #>> '{pending,0,diploma}' <> 'BPJEPS' then raise 'pièces : %', q -> 'pending'; end if;
  if q #>> '{pending,0,eaps_url}' <> 'https://recherche-educateur.sports.gouv.fr/CartePro/04912ED0123' then raise 'lien de la fiche : %', q #>> '{pending,0,eaps_url}'; end if;
  -- Numéro qui n'a pas la forme du portail : la page de recherche
  if q #>> '{pending,1,eaps_url}' <> 'https://recherche-educateur.sports.gouv.fr' then raise 'lien de recherche'; end if;
  if q::text ~ 'coach1@' then raise 'adresse e-mail dans la file'; end if;
  if jsonb_array_length(q -> 'decided') <> 0 then raise 'décisions vides'; end if;
end $$;

-- ── Décisions : motif obligatoire pour refuser, une seule décision par demande ──
do $$
declare r jsonb;
begin
  perform pg_temp.vlogin(pg_temp.vu('0a01'));
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L)', pg_temp.vu('0d02'), 'maybe')) is distinct from 'invalid_decision' then raise 'décision inconnue'; end if;
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L, %L)', pg_temp.vu('0d02'), 'reject', '  non ')) is distinct from 'reason_required' then raise 'refus sans motif'; end if;
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L)', pg_temp.vu('0e01'), 'approve')) is distinct from 'not_pending' then raise 'compte sans demande'; end if;
  r := public.admin_coach_decide(pg_temp.vu('0d01'), 'approve');
  if r ->> 'status' <> 'approved' or not (r ->> 'is_coach')::boolean or (r ->> 'mailed')::boolean then raise 'validation : %', r; end if;
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L)', pg_temp.vu('0d01'), 'approve')) is distinct from 'not_pending' then raise 'double validation'; end if;
  if pg_temp.verr(format('select public.admin_coach_decide(%L, %L, %L)', pg_temp.vu('0d01'), 'reject', 'Carte introuvable')) is distinct from 'not_pending' then raise 'refus après validation'; end if;
  r := public.admin_coach_decide(pg_temp.vu('0d02'), 'reject', '  Carte   introuvable sur le site du ministère. ');
  if r ->> 'status' <> 'rejected' or r ->> 'reason' <> 'Carte introuvable sur le site du ministère.' then raise 'refus : %', r; end if;
  r := public.admin_coach_queue();
  r := jsonb_build_object('pending', pg_temp.vmine(r -> 'pending'), 'decided', pg_temp.vmine(r -> 'decided'));
  if jsonb_array_length(r -> 'pending') <> 0 or jsonb_array_length(r -> 'decided') <> 2 then raise 'file après décisions : %', r; end if;
  if (r #>> '{decided,0,mailed}')::boolean then raise 'e-mail marqué parti'; end if;
end $$;
reset role;

do $$ begin
  -- Rôle et code permanent posés par approve_coach ; le refusé n'est pas coach
  if not private.is_coach(pg_temp.vu('0d01')) or private.is_coach(pg_temp.vu('0d02')) then raise 'rôles'; end if;
  if not exists (select 1 from public.coach_invites i where i.coach_id = pg_temp.vu('0d01') and i.permanent) then raise 'code permanent'; end if;
  if (select count(*) from private.admin_log l where l.admin = pg_temp.vu('0a01')) <> 2 then raise 'journal'; end if;
  if (select r.admin_note from public.coach_requests r where r.user_id = pg_temp.vu('0d01')) not like 'Vérifiée par l''écran%' then raise 'note interne'; end if;
end $$;

-- ── Côté coach : statut et motif ──
set role authenticated;
do $$ begin
  perform pg_temp.vlogin(pg_temp.vu('0d02'));
  if public.coach_request_state() ->> 'status' <> 'rejected' or public.coach_request_state() ->> 'reason' <> 'Carte introuvable sur le site du ministère.' then raise 'motif côté coach'; end if;
  if public.coach_request_state()::text ~ 'Vérifiée par' then raise 'note interne visible'; end if;
  -- Demande refaite : de nouveau en attente, l'e-mail de la décision suivante repartira
  perform public.coach_request_submit('Paul Durand', '07512ED0042', 'Licence STAPS');
end $$;
reset role;

-- ── E-mail de la décision (clé serveur) : administrateur, une fois, rendu en cas d'échec ──
set role service_role;
do $$
declare c jsonb;
begin
  if (public.srv_coach_decision_claim(pg_temp.vu('0e01'), pg_temp.vu('0d01')) ->> 'claimed')::boolean then raise 'claim sans être administrateur'; end if;
  c := public.srv_coach_decision_claim(pg_temp.vu('0a01'), pg_temp.vu('0d01'));
  if not (c ->> 'claimed')::boolean or c ->> 'email' <> 'coach1@exemple.fr' or c ->> 'status' <> 'approved' or c ->> 'username' <> 'verif.d1' then raise 'claim : %', c; end if;
  if (public.srv_coach_decision_claim(pg_temp.vu('0a01'), pg_temp.vu('0d01')) ->> 'claimed')::boolean then raise 'deux e-mails'; end if;
  perform public.srv_coach_decision_release(pg_temp.vu('0d01'));
  if not (public.srv_coach_decision_claim(pg_temp.vu('0a01'), pg_temp.vu('0d01')) ->> 'claimed')::boolean then raise 'renvoi après échec'; end if;
  -- Demande de nouveau en attente : rien à envoyer
  if (public.srv_coach_decision_claim(pg_temp.vu('0a01'), pg_temp.vu('0d02')) ->> 'claimed')::boolean then raise 'e-mail d''une demande en attente'; end if;
  -- Compte sans adresse
  if public.srv_coach_decision_claim(pg_temp.vu('0a01'), pg_temp.vu('0e01')) ->> 'why' <> 'no_email' then raise 'compte sans adresse'; end if;
end $$;
reset role;

set role authenticated;
do $$ begin
  perform pg_temp.vlogin(pg_temp.vu('0a01'));
  if not ((public.admin_coach_queue() -> 'decided') @> jsonb_build_array(jsonb_build_object('username', 'verif.d1', 'mailed', true))) then raise 'e-mail parti visible'; end if;
  if jsonb_array_length(pg_temp.vmine(public.admin_coach_queue() -> 'pending')) <> 1 then raise 'demande refaite dans la file'; end if;
end $$;
reset role;

-- Décision prise dans l'éditeur SQL après un e-mail parti : de nouveau « à envoyer »
do $$ begin
  update public.coach_requests set decision_mailed_at = now() where user_id = pg_temp.vu('0d02');
  perform private.reject_coach(pg_temp.vu('0d02'), 'Carte expirée.');
  if (select decision_mailed_at from public.coach_requests where user_id = pg_temp.vu('0d02')) is not null then raise 'décision SQL marquée envoyée'; end if;
end $$;

-- Nettoyage des comptes de ce fichier (les autres tests partent d'une base sans eux)
delete from private.admins where user_id = pg_temp.vu('0a01');
delete from auth.users where id::text like '00000000-0000-0000-0000-00000c0e%';
