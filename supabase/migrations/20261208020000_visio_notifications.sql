-- ═══════════════════════════════════════════════════════════
--  Visio planifiée : notifications push (chasse aux erreurs du 07/12/2026, erreur 4). ÉCRITE, PAS APPLIQUÉE : attend
--  le feu vert de Maxence, après 20261201010000_visio.sql et 20261125010000_bilans_coach.sql. Retour arrière :
--  supabase/rollback/20261208020000_visio_notifications_down.sql. Tests : tests/sql/visio_notifications_test.sql et
--  tests/sql/visio_notifications_rollback_test.sh. Contrat : docs/NOTIFICATIONS.md.
--
--  Avant : rien ne partait pour une visio planifiée. Une visio annulée app fermée sonnait quand même à l'heure (rappel
--  local), et un coach dont l'élève acceptait app fermée n'avait aucun rappel.
--  Maintenant, par la file existante (private.push_enqueue → push_outbox → push-send), au réglage « Messages »
--  (push_prefs.messages : la visio fait partie de la conversation coach ↔ élève) :
--    visio_proposed  : à l'élève, quand le coach propose ;
--    visio_accepted  : au coach, quand l'élève accepte ;
--    visio_declined  : au coach, quand l'élève refuse ;
--    visio_cancelled : à l'autre, quand l'un annule (auteur : auth.uid() de visio_cancel ; sans compte connu, rien).
--  ref en file = id de la visio (déduplication de push_enqueue : une seule notification par visio et par sorte en
--  24 h, une nouvelle proposition a un nouvel id) ; ref envoyée = clé de la conversation (push_open_ref, comme un
--  message : '@coach' pour l'élève, l'id de l'élève pour le coach). Texte : le pseudo seul, jamais l'heure.
--  Relu à l'envoi (push_valid) : participants de la visio, lien valable, visio toujours dans l'état annoncé.
--  En la recevant (app ouverte) ou au retour de l'app, l'app relit visio_list et reprogramme ses rappels locaux.
-- ═══════════════════════════════════════════════════════════

-- Nouveaux types de la file (tous ceux d'avant, plus les quatre de la visio)
alter table private.push_outbox drop constraint push_outbox_kind_check;
alter table private.push_outbox add constraint push_outbox_kind_check
  check (kind in ('reaction', 'follow_request', 'coach_note', 'coach_programme', 'comment', 'chat_message', 'student_session',
                  'student_digest', 'checkin', 'checkin_reminder', 'visio_proposed', 'visio_accepted', 'visio_declined',
                  'visio_cancelled'));

-- Comme 20261125010000_bilans_coach.sql, plus la visio : réglage « Messages »
create or replace function private.push_wanted(recipient uuid, kind text) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select coalesce((select case kind
                            when 'reaction' then p.reactions
                            when 'follow_request' then p.follows
                            when 'coach_note' then p.coach
                            when 'coach_programme' then p.coach
                            when 'comment' then p.comments
                            when 'chat_message' then p.messages
                            when 'student_session' then p.student_sessions
                            when 'student_digest' then p.student_sessions
                            when 'checkin' then p.coach
                            when 'checkin_reminder' then p.coach
                            when 'visio_proposed' then p.messages
                            when 'visio_accepted' then p.messages
                            when 'visio_declined' then p.messages
                            when 'visio_cancelled' then p.messages
                            else false end
                   from public.push_prefs p where p.user_id = recipient), false)
$$;

-- Comme 20261125010000_bilans_coach.sql, plus la visio planifiée
create or replace function private.push_valid(kind text, recipient uuid, actor uuid, ref text) returns boolean
  language plpgsql stable security definer set search_path = '' as
$$
declare
  rid bigint;
  v public.visio_calls;
  c_author uuid; c_owner uuid; c_sid text; c_masked timestamptz;
  m_student uuid; m_coach uuid; m_from_coach boolean; m_read bigint;
begin
  if kind in ('checkin', 'checkin_reminder') then
    if ref is null or ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    return private.is_coach(actor) and not private.blocked_between(recipient, actor)
      and exists (select 1 from public.coach_checkin_requests r
                  join public.coach_links l on l.student_id = r.student_id and l.coach_id = r.coach_id
                  where r.id = ref::uuid and r.student_id = recipient and r.coach_id = actor
                    and r.answered_at is null and r.cancelled_at is null);
  end if;
  -- Visio planifiée (ref = id de la visio) : destinataire et auteur sont ses deux participants, lien encore valable
  -- (coach encore coach, aucun blocage), et la visio est toujours dans l'état annoncé (une proposition annulée entre-temps
  -- ne part plus ; une proposition ou une acceptation dont l'heure est passée non plus)
  if kind in ('visio_proposed', 'visio_accepted', 'visio_declined', 'visio_cancelled') then
    if ref is null or ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    select * into v from public.visio_calls c where c.id = ref::uuid and c.kind = 'scheduled';
    if not found or not (recipient in (v.student_id, v.coach_id) and actor in (v.student_id, v.coach_id) and recipient <> actor)
       or not private.visio_pair_ok(v.student_id, v.coach_id) then
      return false;
    end if;
    return case kind when 'visio_proposed' then private.visio_state(v) = 'proposed' and recipient = v.student_id
                     when 'visio_accepted' then private.visio_state(v) = 'accepted' and recipient = v.coach_id
                     when 'visio_declined' then v.state = 'declined' and recipient = v.coach_id
                     else v.state = 'cancelled' end;
  end if;
  if kind = 'student_digest' then return private.is_coach(recipient); end if;
  if kind = 'student_session' then
    return ref is not null and ref <> '' and private.is_coach(recipient)
      and exists (select 1 from public.coach_links l where l.student_id = actor and l.coach_id = recipient)
      and exists (select 1 from public.sessions x
                  where x.user_id = actor and x.id = ref and x.deleted_at is null
                    and x.done_at is not null and x.done_at <= private.max_done_at());
  end if;
  if kind not in ('comment', 'chat_message') then return true; end if;
  if ref is null or ref !~ '^[0-9]{1,18}$' then return false; end if;
  rid := ref::bigint;
  if kind = 'comment' then
    select c.author_id, c.session_owner, c.session_id, c.masked_at into c_author, c_owner, c_sid, c_masked
      from public.session_comments c where c.id = rid;
    return found and c_author = actor and c_owner = recipient and c_masked is null
      and private.comments_readable(recipient, recipient, c_sid)
      and private.comments_writable(actor, recipient, c_sid)
      and not exists (select 1 from public.comment_reports r where r.comment_id = rid and r.reporter_id = recipient);
  end if;
  select m.student_id, m.coach_id, m.from_coach,
         case when m.from_coach then l.chat_student_read else l.chat_coach_read end
    into m_student, m_coach, m_from_coach, m_read
    from public.coach_messages m
    join public.coach_links l on l.student_id = m.student_id and l.coach_id = m.coach_id
    where m.id = rid;
  return found
    and case when m_from_coach then actor = m_coach and recipient = m_student
             else actor = m_student and recipient = m_coach end
    and private.is_coach(m_coach)
    and rid > m_read
    and not exists (select 1 from public.chat_reports r
                    where r.reporter_id = recipient and r.student_id = m_student and r.coach_id = m_coach);
end
$$;

-- Comme 20261031910000_notifications_messages.sql, plus la visio planifiée
create or replace function private.push_open_ref(kind text, ref text, recipient uuid) returns text
  language plpgsql stable security definer set search_path = '' as
$$
declare r text;
begin
  -- Visio planifiée : la conversation, comme un message ('@coach' pour l'élève, l'id de l'élève pour le coach)
  if kind in ('visio_proposed', 'visio_accepted', 'visio_declined', 'visio_cancelled') then
    if ref is null or ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return ''; end if;
    select case when v.student_id = recipient then '@coach' else v.student_id::text end into r
      from public.visio_calls v where v.id = ref::uuid;
    return coalesce(r, '');
  end if;
  if kind not in ('comment', 'chat_message') then return ref; end if;
  if ref is null or ref !~ '^[0-9]{1,18}$' then return ''; end if;
  if kind = 'comment' then
    select c.session_id into r from public.session_comments c where c.id = ref::bigint;
  else
    select case when m.student_id = recipient then '@coach' else m.student_id::text end into r
      from public.coach_messages m where m.id = ref::bigint;
  end if;
  return coalesce(r, '');
end
$$;

-- Déclencheur : proposition (insert), acceptation, refus, annulation (update de state)
create function private.push_on_visio() returns trigger
  language plpgsql security definer set search_path = '' as
$$
declare who uuid := (select auth.uid());
begin
  if new.kind <> 'scheduled' then return null; end if;
  if tg_op = 'INSERT' then
    if new.state = 'proposed' then perform private.push_enqueue(new.student_id, 'visio_proposed', new.coach_id, new.id::text); end if;
    return null;
  end if;
  if new.state is not distinct from old.state then return null; end if;
  -- Acceptée ou refusée : seulement la réponse à une proposition. visio_hangup remet une visio planifiée « live » à
  -- « accepted » à chaque raccrochage : ce n'est pas une nouvelle acceptation (audit RSSI du 08/12)
  if new.state = 'accepted' and old.state = 'proposed' then
    perform private.push_enqueue(new.coach_id, 'visio_accepted', new.student_id, new.id::text);
  elsif new.state = 'declined' and old.state = 'proposed' then
    perform private.push_enqueue(new.coach_id, 'visio_declined', new.student_id, new.id::text);
  elsif new.state = 'cancelled' and old.state in ('proposed', 'accepted') and who in (new.student_id, new.coach_id) then
    perform private.push_enqueue(case when who = new.coach_id then new.student_id else new.coach_id end, 'visio_cancelled', who, new.id::text);
  end if;
  return null;
exception when others then
  -- La visio ne dépend jamais des notifications, mais une panne laisse une trace au journal (règle SB-271,
  -- 20261207020000_declencheurs_push_journal.sql)
  raise warning 'push_on_visio: % %', sqlstate, sqlerrm;
  return null;
end
$$;

create trigger visio_calls_push after insert or update of state on public.visio_calls
  for each row execute function private.push_on_visio();

revoke all on function private.push_on_visio() from public, anon, authenticated, service_role;
