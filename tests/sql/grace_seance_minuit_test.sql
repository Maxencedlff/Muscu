-- Vérifications de 20261208040000_grace_seance_minuit.sql (grâce de fin d'abonnement, séance passée minuit datée de son
-- début), lancées par tests/sql/run.sh. Postgres local jetable, rien n'est envoyé au projet Supabase. Comptes simulés
-- …00000000f8b1 à …f8b4, abonnement fini il y a 1 h, verrou allumé le temps du test puis remis comme avant.
-- Aucune date en dur : tout est relatif à now(). Tout dans une transaction annulée : rien ne reste pour les autres tests.

begin;

create function pg_temp.gu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-00000000f8b' || c)::uuid $$;
-- Séance envoyée par le compte c : début (minutes avant la fin de l'accès), durée (minutes), endedAt (ou null) ; 'ok' ou l'erreur
create function pg_temp.gsend(c text, id text, start_min int, dur_min int, with_end boolean) returns text language plpgsql as
$$
declare ended timestamptz; d jsonb; s bigint;
begin
  ended := (private.access_json(pg_temp.gu(c)) ->> 'until')::timestamptz;
  s := (extract(epoch from ended - make_interval(mins => start_min)) * 1000)::bigint;
  d := case when with_end then jsonb_build_object('date', s, 'endedAt', s + dur_min * 60000, 'duration', dur_min * 60000)
            else jsonb_build_object('date', s + dur_min * 60000, 'duration', dur_min * 60000) end;
  perform set_config('request.jwt.claim.sub', pg_temp.gu(c)::text, true);
  set local role authenticated;
  insert into public.sessions (id, data) values (id, d);
  reset role;
  return 'ok';
exception when others then reset role; return sqlerrm;
end
$$;
grant execute on function pg_temp.gu(text), pg_temp.gsend(text, text, int, int, boolean) to authenticated;

create temp table g_paywall as select value from public.app_config where key = 'paywall_on';
insert into auth.users (id) select pg_temp.gu(c) from unnest(array['1', '2', '3', '4']) c;
select public.srv_access_purchase(pg_temp.gu(c), 'com.mdlf.training.pro.monthly', now() + interval '20 days', 'G-8B' || c)
  from unnest(array['1', '2', '3', '4']) c;
update public.entitlement_claims set expires_at = now() - interval '1 hour' where original_transaction_id like 'G-8B%';
select private.access_refresh(pg_temp.gu(c)) from unnest(array['1', '2', '3', '4']) c;
update public.app_config set value = 'true'::jsonb where key = 'paywall_on';

do $$
declare r text;
begin
  -- 1. Séance passée minuit commencée 11 h 50 avant la fin de l'accès, 30 min : début = date, dans les 12 h → acceptée
  --    (avant : date − durée = 12 h 20 avant → refusée)
  r := pg_temp.gsend('1', 'g1', 710, 30, true);
  if r <> 'ok' then raise exception 'séance passée minuit dans les 12 h refusée : %', r; end if;
  -- 2. Même séance sans endedAt (ancienne app, date = fin) : même début, acceptée comme avant
  r := pg_temp.gsend('2', 'g2', 710, 30, false);
  if r <> 'ok' then raise exception 'séance ordinaire dans les 12 h refusée : %', r; end if;
  -- 3. Séance passée minuit commencée 12 h 10 avant : hors des 12 h, refusée
  r := pg_temp.gsend('3', 'g3', 730, 30, true);
  if r not like '%paywall_locked%' then raise exception 'séance hors des 12 h acceptée : %', r; end if;
  -- 4. endedAt impossible (plus de 12 h après date) : ignoré, le début reste date − durée (12 h 20 avant) → refusée
  r := pg_temp.gsend('4', 'g4', 710, 30, false);   -- témoin : accepté (ordinaire)
  if r <> 'ok' then raise exception 'témoin refusé : %', r; end if;
end
$$;

do $$
declare r text; ended timestamptz; s bigint;
begin
  ended := (private.access_json(pg_temp.gu('4')) ->> 'until')::timestamptz;
  s := (extract(epoch from ended - interval '11 hours 50 minutes') * 1000)::bigint;
  perform set_config('request.jwt.claim.sub', pg_temp.gu('4')::text, true);
  begin
    set local role authenticated;
    insert into public.sessions (id, data) values ('g5', jsonb_build_object('date', s, 'endedAt', s + 13 * 3600000, 'duration', 1800000));
    reset role;
    raise exception 'endedAt impossible : pris comme début';
  exception when others then
    reset role;
    if sqlerrm not like '%paywall_locked%' then raise; end if;
  end;
end
$$;

-- Séance publique (amis, coach) : endedAt transmis seulement s'il est un nombre après date, au plus 12 h après
do $$
begin
  if private.session_public('{"date": 1000, "endedAt": 2000, "exercises": []}'::jsonb) ->> 'endedAt' <> '2000' then
    raise exception 'endedAt valide non transmis';
  end if;
  if private.session_public('{"date": 1000, "endedAt": 500, "exercises": []}'::jsonb) ? 'endedAt' then raise exception 'endedAt avant date transmis'; end if;
  if private.session_public('{"date": 1000, "endedAt": "x", "exercises": []}'::jsonb) ? 'endedAt' then raise exception 'endedAt texte transmis'; end if;
  if private.session_public('{"date": 1000, "endedAt": 50000000, "exercises": []}'::jsonb) ? 'endedAt' then raise exception 'endedAt à plus de 12 h transmis'; end if;
  if private.session_public('{"date": 1000, "exercises": []}'::jsonb) ? 'endedAt' then raise exception 'endedAt inventé'; end if;
end
$$;

update public.app_config set value = (select value from g_paywall) where key = 'paywall_on';
rollback;
