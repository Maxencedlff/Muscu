-- Retour arrière de 20261207030000_visio_notifications.sql (notifications push des visios planifiées). Retire le
-- déclencheur et sa fonction, EFFACE les notifications de visio encore en file, remet la contrainte de
-- push_outbox.kind, private.push_wanted et private.push_valid de 20261125010000_bilans_coach.sql et
-- private.push_open_ref de 20261031910000_notifications_messages.sql, à l'identique. Rejouable. À passer avant
-- 20261201010000_visio_down.sql et 20261125010000_bilans_coach_down.sql.
drop trigger if exists visio_calls_push on public.visio_calls;
drop function if exists private.push_on_visio();
delete from private.push_outbox where kind in ('visio_proposed', 'visio_accepted', 'visio_declined', 'visio_cancelled');
alter table private.push_outbox drop constraint push_outbox_kind_check;
alter table private.push_outbox add constraint push_outbox_kind_check
  check (kind in ('reaction', 'follow_request', 'coach_note', 'coach_programme', 'comment', 'chat_message', 'student_session',
                  'student_digest', 'checkin', 'checkin_reminder'));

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
                            else false end
                   from public.push_prefs p where p.user_id = recipient), false)
$$;

create or replace function private.push_valid(kind text, recipient uuid, actor uuid, ref text) returns boolean
  language plpgsql stable security definer set search_path = '' as
$$
declare
  rid bigint;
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

create or replace function private.push_open_ref(kind text, ref text, recipient uuid) returns text
  language plpgsql stable security definer set search_path = '' as
$$
declare r text;
begin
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
