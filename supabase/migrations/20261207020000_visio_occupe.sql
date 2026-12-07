-- ═══════════════════════════════════════════════════════════
--  Visio : ne pas faire sonner l'écran d'iOS d'un appelé déjà en appel (chasse aux erreurs du 07/12/2026, erreur 3).
--  ÉCRITE, PAS APPLIQUÉE : attend le feu vert de Maxence, après 20261203010000_visio_voip.sql. Retour arrière :
--  supabase/rollback/20261207020000_visio_occupe_down.sql. Tests : tests/sql/visio_occupe_test.sql et
--  tests/sql/visio_occupe_rollback_test.sh.
--
--  Avant : un coach en visio avec l'élève A dans l'app, appelé par l'élève B, voyait l'écran d'appel d'iOS ; « Répondre »
--  prenait la session audio (CallKit) et coupait le son de l'appel avec A, et B attendait dans le vide.
--  Maintenant : private.visio_voip_enqueue ne met aucun ring en file si l'appelé a déjà un AUTRE appel dont l'état
--  (private.visio_state) est 'live'. L'app ouverte reçoit toujours « ça sonne » (Realtime) : c'est elle qui répond
--  « occupé » à l'appelant (js/features/visio-ui.js).
--  Limite connue : un appel 'live' abandonné (l'autre a fermé l'app sans raccrocher) bloque la sonnerie app fermée
--  jusqu'à 90 min au plus (private.visio_state le clôt alors) ; l'app ouverte sonne toujours. Depuis le 07/12, les
--  clients raccrochent eux-mêmes un appel où l'autre n'arrive pas en 30 s, ce qui rend ce cas rare.
--  Seul changement : le bloc « Occupé » ci-dessous ; le reste est le corps de 20261203010000_visio_voip.sql à l'identique.
-- ═══════════════════════════════════════════════════════════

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
    -- Occupé (07/12) : l'appelé est déjà dans un AUTRE appel en cours (immédiat décroché ou visio planifiée rejointe) :
    -- pas d'écran d'iOS, qui prendrait la session audio et couperait le son de l'appel en cours
    if exists (select 1 from public.visio_calls o
               where o.id <> c.id and callee in (o.coach_id, o.student_id) and private.visio_state(o) = 'live') then
      return null;
    end if;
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
