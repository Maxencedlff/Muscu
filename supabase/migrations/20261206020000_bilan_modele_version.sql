-- Modèle de bilan modifié à deux endroits (site du coach ouvert sur l'ordinateur et sur l'iPad, ou deux onglets) :
-- coach_template_save(id, name, items) remplaçait le nom et les suivis en bloc, sans savoir de quelle version
-- l'écran partait. Le second « Enregistrer », parti d'une version périmée, effaçait en silence les questions
-- ajoutées par le premier (chasse de nuit du 06/12, b09_modele_bilan_ecrase.sql).
--
-- coach_template_save(id, name, items, expect_at) : expect_at = updated_at du modèle à l'ouverture de l'écran
-- (rendu par coach_checkin_setup, à la milliseconde : c'est la précision des dates en JavaScript). Si le modèle a
-- été enregistré ailleurs depuis : exception « stale », rien n'est écrit ; l'écran demande alors Recharger ou
-- Garder ma version (comme les plans diète, expectAt). expect_at null : sans contrôle (« Garder ma version »,
-- création). La version à trois arguments reste pour l'app iPhone et les sites déjà ouverts : elle appelle la
-- nouvelle sans contrôle, comme avant. Aucune table ni donnée touchée.
-- Retour arrière : supabase/rollback/20261206020000_bilan_modele_version_down.sql.

create function public.coach_template_save(id uuid, name text, items jsonb, expect_at timestamptz) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := private.checkin_coach();
  nm text := private.checkin_line(coach_template_save.name, 60);
  t public.coach_checkin_templates%rowtype;
  cur timestamptz;
begin
  if nm = '' or not private.checkin_items_ok(coach_template_save.items) then
    raise exception 'invalid_template' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('checkin_template:' || me::text, 0));
  if coach_template_save.id is null then
    if (select count(*) from public.coach_checkin_templates x where x.coach_id = me) >= 50 then
      raise exception 'too_many' using errcode = 'P0001';
    end if;
    insert into public.coach_checkin_templates (coach_id, name, items) values (me, nm, coach_template_save.items)
      returning * into t;
  else
    select x.updated_at into cur from public.coach_checkin_templates x
      where x.id = coach_template_save.id and x.coach_id = me for update;
    if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
    if coach_template_save.expect_at is not null
       and date_trunc('milliseconds', cur) <> date_trunc('milliseconds', coach_template_save.expect_at) then
      raise exception 'stale' using errcode = 'P0001';
    end if;
    update public.coach_checkin_templates x
      set name = nm, items = coach_template_save.items, updated_at = now(),
          version = x.version + case when x.items = coach_template_save.items then 0 else 1 end
      where x.id = coach_template_save.id and x.coach_id = me
      returning * into t;
  end if;
  return private.checkin_template_json(t);
end
$$;

-- L'ancienne signature : même effet qu'avant (sans contrôle de version)
create or replace function public.coach_template_save(id uuid, name text, items jsonb) returns jsonb
  language sql security definer set search_path = '' as
$$
  select public.coach_template_save(coach_template_save.id, coach_template_save.name, coach_template_save.items, null::timestamptz)
$$;

revoke all on function public.coach_template_save(uuid, text, jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.coach_template_save(uuid, text, jsonb, timestamptz) to authenticated;
