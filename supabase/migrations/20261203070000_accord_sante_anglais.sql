-- ═══════════════════════════════════════════════════════════
--  Accord daté des bilans (données de santé) : version ANGLAISE distincte (02/12/2026, chantier « MDLF Training en
--  anglais », vague 4, décision de Maxence). Comme la lettre d'information (docs/NEWSLETTER.md, v2 = texte anglais) :
--  le serveur ne garde que le numéro du texte accepté, chaque texte montré a donc son propre numéro. Un accord donné
--  en anglais est enregistré comme accord au texte anglais. PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence ;
--  à appliquer AVANT l'OTA qui envoie la version 2 (sinon invalid_version pour l'app en anglais, docs/ANGLAIS.md).
--  Retour arrière : supabase/rollback/20261203070000_accord_sante_anglais_down.sql.
--  Tests : tests/sql/accord_sante_anglais_test.sql, tests/sql/accord_sante_anglais_rollback_test.sh.
--
--  Versions du texte (une seule suite de numéros pour les deux langues) :
--    1 = texte français (20261127030000), 2 = même accord, texte anglais (js/core/lang/en/bilans.js,
--    « checkin.healthText »). La prochaine version, française ou anglaise, prend 3 ; si le français change
--    (3), sa traduction change aussi et prend 4.
--  Règle « consenti » : la version acceptée est EXACTEMENT l'une des versions en vigueur
--    (private.checkin_health_versions(), {1, 2} aujourd'hui). Changer un texte = remplacer son numéro dans cette liste.
--    Pourquoi pas « version >= version en vigueur » : avec deux langues dans une seule suite, aucun seuil ne marche.
--    Exemple : seul l'anglais passe à 3 ({1, 3}) ; un seuil à 1 compterait encore l'ancien anglais (2), un seuil à 3
--    refuserait le français en vigueur (1). Pas non plus « ou plus récente » : aucun accord plus récent que la liste
--    ne peut exister en base (le retour arrière ramène 2 à 1), et une version inconnue n'est jamais un accord valable.
--  private.checkin_health_version() reste (1, texte français en vigueur) : rendu tel quel dans « current ».
--  student_checkin_consent accepte une version de la liste et refuse le reste (invalid_version, comme avant).
--  Mêmes droits qu'avant (create or replace garde les GRANT ; ceux de student_checkin_consent sont répétés).
-- ═══════════════════════════════════════════════════════════

-- Versions en vigueur du texte de l'accord : { français, anglais } (js/data/checkin-student.js,
-- CK_HEALTH_VERSION_FR et CK_HEALTH_VERSION_EN)
create function private.checkin_health_versions() returns int[]
  language sql immutable set search_path = '' as $$ select array[1, 2] $$;
revoke all on function private.checkin_health_versions() from public, anon, authenticated, service_role;

-- Accord valable : à l'une des versions en vigueur, pour ce coach
create or replace function private.checkin_health_ok(student uuid, coach uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from public.checkin_health_consents h
                 where h.student_id = student and h.coach_id = coach and h.version = any (private.checkin_health_versions()))
$$;

-- Demandes de l'élève (comme 20261127030000), « consenti » selon private.checkin_health_versions()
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
  health := jsonb_build_object('consented', coalesce(h.version = any (private.checkin_health_versions()), false), 'version', h.version,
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

-- Accord daté (comme 20261127030000) : la version française OU anglaise en vigueur, sinon invalid_version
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
    if student_checkin_consent.version is null or not (student_checkin_consent.version = any (private.checkin_health_versions())) then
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

revoke all on function public.student_checkin_consent(boolean, int) from public, anon, authenticated, service_role;
grant execute on function public.student_checkin_consent(boolean, int) to authenticated;
