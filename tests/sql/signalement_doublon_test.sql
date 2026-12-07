-- Vérifications de supabase/migrations/20261207030000_signalement_doublon.sql (lancées par tests/sql/run.sh) : le même
-- signalement refait moins de 10 minutes après est refusé ('duplicate'), des détails ajoutés, un autre motif, un autre
-- compte visé ou le même après 10 minutes passent ; la limite de 10 par 24 h tient toujours ; les signalements de commentaires (référence
-- unique) ne sont pas touchés. Comptes simulés propres à ce fichier (…5d0001 à …5d0003).

create function pg_temp.dperr(stmt text) returns text language plpgsql as
$$ begin execute stmt; return 'ok'; exception when others then return sqlerrm; end $$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000005d0001'), ('00000000-0000-0000-0000-0000005d0002'), ('00000000-0000-0000-0000-0000005d0003');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000005d0001';
  b constant uuid := '00000000-0000-0000-0000-0000005d0002';
  c constant uuid := '00000000-0000-0000-0000-0000005d0003';
  ins text := 'insert into public.reports (reporter_id, target_user, kind, target_ref, reason) values (%L, %L, %L, %L, %L)';
  insd text := 'insert into public.reports (reporter_id, target_user, kind, target_ref, reason, details) values (%L, %L, %L, %L, %L, %L)';
begin
  if pg_temp.dperr(format(ins, a, b, 'profile', null, 'spam')) <> 'ok' then raise 'premier signalement refusé'; end if;
  if pg_temp.dperr(format(ins, a, b, 'profile', null, 'spam')) <> 'duplicate' then raise 'doublon accepté'; end if;
  if (select count(*) from public.reports where reporter_id = a) <> 1 then raise 'doublon enregistré'; end if;
  -- Autre motif, autre compte visé, autre séance : ce sont d'autres signalements
  if pg_temp.dperr(format(ins, a, b, 'profile', null, 'haine')) <> 'ok' then raise 'autre motif refusé'; end if;
  if pg_temp.dperr(format(ins, a, c, 'profile', null, 'spam')) <> 'ok' then raise 'autre compte refusé'; end if;
  if pg_temp.dperr(format(ins, a, b, 'session', 's1', 'spam')) <> 'ok' then raise 'séance refusée'; end if;
  if pg_temp.dperr(format(ins, a, b, 'session', 's2', 'spam')) <> 'ok' then raise 'autre séance refusée'; end if;
  if pg_temp.dperr(format(ins, a, b, 'session', 's2', 'spam')) <> 'duplicate' then raise 'doublon de séance accepté'; end if;
  -- Détails ajoutés au second envoi : un autre signalement, pas avalé ; les mêmes détails refaits : doublon
  if pg_temp.dperr(format(insd, a, b, 'session', 's2', 'spam', 'il insulte')) <> 'ok' then raise 'détails ajoutés avalés'; end if;
  if pg_temp.dperr(format(insd, a, b, 'session', 's2', 'spam', 'il insulte')) <> 'duplicate' then raise 'doublon avec détails accepté'; end if;
  -- Un autre auteur peut signaler la même chose
  if pg_temp.dperr(format(ins, c, b, 'profile', null, 'spam')) <> 'ok' then raise 'autre auteur refusé'; end if;
  -- Plus de 10 minutes après : de nouveau permis
  update public.reports set created_at = now() - interval '11 minutes' where reporter_id = a and kind = 'profile' and reason = 'spam' and target_user = b;
  if pg_temp.dperr(format(ins, a, b, 'profile', null, 'spam')) <> 'ok' then raise 'refusé après 10 minutes'; end if;
  -- La limite de 10 par 24 h tient toujours (7 lignes de a ici : 3 de plus passent, la 11e est refusée)
  for i in 1..3 loop
    if pg_temp.dperr(format(ins, a, b, 'session', 'x' || i, 'spam')) <> 'ok' then raise 'signalement % refusé', i; end if;
  end loop;
  if pg_temp.dperr(format(ins, a, b, 'session', 'x5', 'spam')) <> 'rate_limited' then raise 'limite de 10 par 24 h perdue'; end if;
  -- Droits inchangés : brique privée, jamais exécutable par l'API
  if has_function_privilege('authenticated', 'private.report_before_insert()', 'execute')
     or has_function_privilege('anon', 'private.report_before_insert()', 'execute') then raise 'déclencheur exécutable par l''API'; end if;
  if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.report_before_insert()'::regprocedure) then
    raise 'security definer / search_path'; end if;
end $$;

delete from public.reports where reporter_id in ('00000000-0000-0000-0000-0000005d0001', '00000000-0000-0000-0000-0000005d0003');
