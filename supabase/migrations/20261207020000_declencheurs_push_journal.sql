-- ═══════════════════════════════════════════════════════════
--  Déclencheurs des notifications : plus aucune erreur avalée sans trace (scripts bugs, SB-271, 07/12/2026).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Retour arrière :
--  supabase/rollback/20261207020000_declencheurs_push_journal_down.sql
--
--  Le 01/11 (8b32be57), push_on_comment et push_on_chat_message ont reçu « raise warning » au lieu de
--  « exception when others then null » : une notification ratée laisse une ligne dans le journal de Postgres. Les
--  quatre déclencheurs plus anciens de 20261031900000_notifications_push.sql (réaction, demande d'abonnement, note
--  du coach, programme du coach) avalaient encore l'erreur sans rien écrire : une panne de push_enqueue (contrainte,
--  colonne renommée) passait inaperçue. Trouvé par tests/sql/conseillers_test.sql.
--
--  Même texte qu'avant, seule la ligne de l'exception change : l'action d'origine n'échoue toujours jamais à cause
--  d'une notification. create or replace garde les droits (aucun) et les déclencheurs branchés dessus.
-- ═══════════════════════════════════════════════════════════

create or replace function private.push_on_bravo() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  begin
    perform private.push_enqueue(new.session_owner, 'reaction', new.user_id, new.session_id);
  exception when others then raise warning 'push_on_bravo: % %', sqlstate, sqlerrm;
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
    exception when others then raise warning 'push_on_follow: % %', sqlstate, sqlerrm;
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
  exception when others then raise warning 'push_on_coach_note: % %', sqlstate, sqlerrm;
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
  exception when others then raise warning 'push_on_coach_programme: % %', sqlstate, sqlerrm;
  end;
  return null;
end
$$;
