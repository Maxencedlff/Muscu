-- Retour arrière de 20261207020000_declencheurs_push_journal.sql (erreurs des déclencheurs de notification écrites au
-- journal). Les quatre déclencheurs reprennent le texte de 20261031900000_notifications_push.sql : une notification
-- ratée est de nouveau avalée sans trace. Aucune donnée touchée. Rejouable.
create or replace function private.push_on_bravo() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  begin
    perform private.push_enqueue(new.session_owner, 'reaction', new.user_id, new.session_id);
  exception when others then null;
  end;
  return null;
end
$$;

create or replace function private.push_on_follow() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  -- Seulement une vraie demande : une demande fantôme (bloqué, social éteint) ne doit rien révéler
  if new.status = 'pending' then
    begin
      perform private.push_enqueue(new.followee_id, 'follow_request', new.follower_id, '');
    exception when others then null;
    end;
  end if;
  return null;
end
$$;

create or replace function private.push_on_coach_note() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if tg_op = 'UPDATE' and new.text is not distinct from old.text then return null; end if;
  begin
    perform private.push_enqueue(new.student_id, 'coach_note', new.coach_id, new.session_id);
  exception when others then null;
  end;
  return null;
end
$$;

create or replace function private.push_on_coach_programme() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then return null; end if;
  begin
    perform private.push_enqueue(new.student_id, 'coach_programme', new.coach_id, new.id);
  exception when others then null;
  end;
  return null;
end
$$;
