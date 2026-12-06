-- Retour arrière de 20261206020000_bilan_modele_version.sql (contrôle de version à l'enregistrement d'un modèle de
-- bilan). Retire coach_template_save(uuid, text, jsonb, timestamptz) ; la version à trois arguments reprend son texte
-- de 20261125010000_bilans_coach.sql (remplacement en bloc, sans contrôle). Aucune donnée touchée. Avant : remettre
-- le site du coach d'avant (une version à jour voit la fonction absente, PGRST202, et enregistre alors sans
-- contrôle). Rejouable.
drop function if exists public.coach_template_save(uuid, text, jsonb, timestamptz);

create or replace function public.coach_template_save(id uuid, name text, items jsonb) returns jsonb
  language plpgsql security definer set search_path = '' as
$$
declare
  me uuid := private.checkin_coach();
  nm text := private.checkin_line(coach_template_save.name, 60);
  t public.coach_checkin_templates%rowtype;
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
    update public.coach_checkin_templates x
      set name = nm, items = coach_template_save.items, updated_at = now(),
          version = x.version + case when x.items = coach_template_save.items then 0 else 1 end
      where x.id = coach_template_save.id and x.coach_id = me
      returning * into t;
    if t.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  end if;
  return private.checkin_template_json(t);
end
$$;
