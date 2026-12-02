-- Retour arrière de supabase/migrations/20261203070000_accord_sante_anglais.sql (à lancer à la main, rôle postgres).
-- private.checkin_health_ok, student_checkins et student_checkin_consent reprennent le texte de
-- 20261127030000_bilans_accord_majeur.sql (une seule version acceptée : 1) ; private.checkin_health_versions() est
-- retirée. Les accords déjà donnés au texte anglais (version 2) sont RAMENÉS à 1, date gardée : même accord (le
-- texte anglais est la traduction du 1), et c'est ainsi qu'un accord donné en anglais était enregistré avant la
-- migration. Les effacer ferait réaccepter ces élèves, et l'app en anglais (version 2) serait refusée tant que
-- l'OTA d'avant n'est pas publiée. Défaire d'abord l'OTA qui envoie la version 2 : sinon l'app en anglais reçoit
-- invalid_version (message « le texte de l'accord a changé »), sans jamais se rabattre sur la version 1.
-- Droits inchangés (create or replace garde les GRANT).
begin;
update public.checkin_health_consents set version = 1 where version = 2;
create or replace function private.checkin_health_ok(student uuid, coach uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from public.checkin_health_consents h
                 where h.student_id = student and h.coach_id = coach and h.version >= private.checkin_health_version())
$$;

create or replace function public.student_checkins() returns jsonb
  language plpgsql stable security definer set search_path = '' as
$$
declare
  me uuid := (select auth.uid());
  coach uuid;
  consented boolean;
  adult boolean;
  h public.checkin_health_consents%rowtype;
  health jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  select l.coach_id into coach from public.coach_links l where l.student_id = me;
  consented := exists (select 1 from public.checkin_cycle_consents c where c.student_id = me and c.coach_id = coach);
  adult := private.checkin_is_adult(me);
  select * into h from public.checkin_health_consents x where x.student_id = me and x.coach_id = coach;
  health := jsonb_build_object('consented', coalesce(h.version >= private.checkin_health_version(), false), 'version', h.version,
                               'current', private.checkin_health_version(), 'at', h.consented_at);
  if coach is null or private.blocked_between(me, coach) then
    return jsonb_build_object('requests', '[]'::jsonb, 'cycle', jsonb_build_object('consented', consented, 'asked', false),
                              'adult', adult, 'adult_asked', false, 'health', health);
  end if;
  return jsonb_build_object(
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'coach_id', r.coach_id, 'name', r.name,
               'items', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(r.items) with ordinality z(e, o)
                                  where private.checkin_item_shown(e, adult, consented)), '[]'::jsonb),
               'period_start', r.period_start, 'sent_at', r.sent_at, 'due_at', r.due_at, 'answered_at', r.answered_at,
               'review', (select jsonb_build_object('reply', v.reply, 'reviewed_at', v.sent_at)
                          from public.coach_checkin_reviews v where v.request_id = r.id and v.sent_at is not null))
             order by r.grp, r.sent_at desc, r.id)
      from ((select x.*, 0 as grp from public.coach_checkin_requests x
             where x.student_id = me and x.coach_id = coach and x.answered_at is null and x.cancelled_at is null)
            union all
            (select x.*, 1 as grp from public.coach_checkin_requests x
             where x.student_id = me and x.coach_id = coach and x.answered_at is not null
             order by x.sent_at desc, x.id limit 5)) r
    ), '[]'::jsonb),
    'cycle', jsonb_build_object('consented', consented, 'asked', adult and not consented and exists (
      select 1 from public.coach_checkin_requests x, jsonb_array_elements(x.items) e
      where x.student_id = me and x.coach_id = coach and x.answered_at is null and x.cancelled_at is null and e ->> 'kind' = 'cycle')),
    'adult', adult,
    'adult_asked', not adult and exists (
      select 1 from public.coach_checkin_requests x, jsonb_array_elements(x.items) e
      where x.student_id = me and x.coach_id = coach and x.answered_at is null and x.cancelled_at is null
        and e ->> 'kind' = any (private.checkin_adult_kinds())),
    'health', health);
end
$$;

create or replace function public.student_checkin_consent(accept boolean, version int default null) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := (select auth.uid());
  coach uuid;
  h public.checkin_health_consents%rowtype;
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  select l.coach_id into coach from public.coach_links l where l.student_id = me;
  if coach is null or private.blocked_between(me, coach) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if coalesce(student_checkin_consent.accept, false) then
    if student_checkin_consent.version is distinct from private.checkin_health_version() then
      raise exception 'invalid_version' using errcode = 'P0001';
    end if;
    insert into public.checkin_health_consents as c (student_id, coach_id, version, consented_at)
      values (me, coach, student_checkin_consent.version, now())
      on conflict (student_id) do update set coach_id = excluded.coach_id, version = excluded.version, consented_at = excluded.consented_at
      returning * into h;
  else
    delete from public.checkin_health_consents c where c.student_id = me;
  end if;
  return jsonb_build_object('consented', h.student_id is not null, 'version', h.version,
                            'current', private.checkin_health_version(), 'at', h.consented_at);
end
$$;

drop function private.checkin_health_versions();
commit;
