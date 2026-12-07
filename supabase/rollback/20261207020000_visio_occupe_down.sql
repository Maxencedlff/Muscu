-- Retour arrière de 20261207020000_visio_occupe.sql : private.visio_voip_enqueue reprend le corps de
-- 20261203010000_visio_voip.sql à l'identique (l'écran d'iOS sonne de nouveau même si l'appelé est déjà en appel).
-- Aucune donnée touchée. Rejouable. À passer avant 20261203010000_visio_voip_down.sql. Sans la fonction (visio VoIP
-- jamais appliquée ou déjà démontée) : rien.
do $do$
begin
  if to_regprocedure('private.visio_voip_enqueue()') is null then return; end if;
  execute $ex$
create or replace function private.visio_voip_enqueue() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare c public.visio_calls; callee uuid; v_caller uuid; why text;
begin
  if tg_op = 'INSERT' then
    c := new;
    if c.kind <> 'instant' or c.state <> 'ringing' then return null; end if;
    callee := case when c.by_coach then c.student_id else c.coach_id end;
    v_caller := case when c.by_coach then c.coach_id else c.student_id end;
    if not exists (select 1 from public.push_voip_devices d where d.user_id = callee) then return null; end if;
    -- Harcèlement : 5 sonneries par 10 minutes et 10 par heure pour un même couple appelant → appelé ; au-delà, l'appel
    -- sonne seulement app ouverte
    if (select count(*) from private.voip_outbox o where o.kind = 'ring' and o.caller = v_caller and o.recipient = callee
          and o.created_at > now() - interval '10 minutes') >= 5
       or (select count(*) from private.voip_outbox o where o.kind = 'ring' and o.caller = v_caller and o.recipient = callee
          and o.created_at > now() - interval '1 hour') >= 10 then
      return null;
    end if;
    insert into private.voip_outbox (call_id, recipient, kind, caller) values (c.id, callee, 'ring', v_caller);
  else
    c := old;
    -- Seulement un appel qui sonnait vraiment (un ancien « ringing » manqué, à plus de 45 s, ne compte pas)
    if c.kind <> 'instant' or private.visio_state(c) <> 'ringing' then return null; end if;
    if tg_op = 'UPDATE' and new.state = 'ringing' then return null; end if;
    callee := case when c.by_coach then c.student_id else c.coach_id end;
    if not exists (select 1 from private.voip_outbox o where o.call_id = c.id and o.recipient = callee and o.kind = 'ring') then
      return null;
    end if;
    why := case when tg_op = 'UPDATE' and new.state = 'live' then 'answered'
                when tg_op = 'UPDATE' and new.state = 'declined' then 'declined' else 'ended' end;
    insert into private.voip_outbox (call_id, recipient, kind, reason, skip_token)
      values (c.id, callee, 'end', why, nullif(current_setting('mdlf.voip_responder', true), ''));
  end if;
  perform private.voip_wake();
  return null;
exception when others then
  return null;   -- la sonnerie de l'app ne dépend jamais de la file
end
$$;
  $ex$;
end
$do$;
