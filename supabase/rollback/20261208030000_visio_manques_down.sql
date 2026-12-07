-- Retour arrière de 20261208030000_visio_manques.sql : public.visio_list reprend le corps de 20261201010000_visio.sql à
-- l'identique (plus d'appels manqués dans la liste). Aucune donnée touchée. Rejouable. À passer avant
-- 20261201010000_visio_down.sql.
do $do$
begin
  if to_regprocedure('public.visio_list()') is null then return; end if;
  execute $ex$
create or replace function public.visio_list() returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.rate_limit_window(me, 'visio_list', 1200, interval '1 hour');
  return jsonb_build_object('calls', coalesce((
    select jsonb_agg(private.visio_json(c, me) order by c.starts_at, c.created_at)
    from public.visio_calls c
    where me in (c.student_id, c.coach_id) and private.visio_pair_ok(c.student_id, c.coach_id)
      and (private.visio_state(c) in ('ringing', 'live', 'proposed', 'accepted')
           or (c.kind = 'scheduled' and private.visio_state(c) in ('declined', 'cancelled') and c.starts_at > now()))
  ), '[]'::jsonb));
end
$$;
  $ex$;
end
$do$;
