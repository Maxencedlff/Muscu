-- Matrice des droits par rôle (scripts bugs, vague 1 : SB-259, SB-260, SB-261 ; docs/SCRIPTS_BUGS.md), lancée par
-- tests/sql/run.sh après TOUTES les migrations. Chaque bloc échoue (raise) si la règle n'est pas tenue.
--
--  1. Référence figée : pour chaque table et vue de public, les droits de anon, authenticated et service_role (l'admin :
--     il n'y a pas de rôle « admin » dans la base, Maxence passe par service_role ou l'éditeur SQL) ; pour chaque
--     fonction de public, qui peut l'exécuter. Une nouvelle table, une nouvelle fonction ou un nouveau droit fait
--     échouer ce test tant qu'il n'est pas ajouté ici : c'est voulu (relire la migration avant d'ajouter la ligne).
--     Codes : S select, I insert, U update, D delete, T truncate, R references, G trigger ; « S(a,b) » = droit sur ces
--     colonnes seulement. Fonctions : a anon, u authenticated, s service_role, « - » = non.
--  2. Accès direct aux trois tables lisibles par l'API (profiles, sessions, user_profiles) : avec le jeton de X, les
--     lignes de V ne se lisent, ne se modifient ni ne s'effacent (IDOR, SB-260), et rien ne s'écrit au nom de V.
--  3. Toutes les RPC de public qui prennent un uuid, appelées par l'autre coach D, l'autre élève O et l'inconnu X
--     avec l'id de V, de son coach C, d'un bilan, d'un appel et d'un modèle de bilan de C : aucune donnée de V ou de
--     C dans la réponse (marqueurs CANARIV, CANARIC, CANARIM, poids 123.4, 54321 pas) et aucune ligne qui les cite modifiée,
--     sauf les actions qu'on fait pour soi envers un autre compte (suivre, bloquer). Témoin : C, lui, lit bien ces
--     données (sinon le test ne prouverait rien).
--  4. Fin du lien (SB-261) : le lien V–C coupé, V relié à D : C ne lit plus rien de V, D ne voit rien de ce que V
--     avait avec C, ni ce que V avait accepté de partager avec C.
-- Chaque appel tourne dans une sous-transaction annulée : aucun effet sur les autres tests.
--
-- Comptes simulés (pg_temp.mu('v') → …0d0a10, c → 20, o → 30, d → 40, x → 50) : V victime.dm élève de C coachv.dm ;
-- O autre.dm élève de D coacho.dm ; X inconnu.dm sans lien. Social activé pour tous (sinon suivre et bloquer ne
-- seraient pas essayés).

-- Droits d'un rôle sur une table, en codes (voir l'en-tête)
create function pg_temp.droits(r text, t regclass) returns text language sql stable as $$
  select coalesce(string_agg(x, ' ' order by o), '') from (
    select o, case when has_table_privilege(r, t, k) then c
                   when k in ('select', 'insert', 'update') and has_any_column_privilege(r, t, k) then
                     c || '(' || (select string_agg(a.attname, ',' order by a.attname) from pg_attribute a
                                           where a.attrelid = t and a.attnum > 0 and not a.attisdropped
                                             and has_column_privilege(r, t, a.attname, k)) || ')'
              end x
    from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'], array['S', 'I', 'U', 'D', 'T', 'R', 'G']) with ordinality u(k, c, o)) s
  where x is not null $$;
create function pg_temp.mu(c text) returns uuid language sql immutable as
$$ select ('00000000-0000-0000-0000-0000000d0a' || translate(c, 'vcodx', '12345') || '0')::uuid $$;
create function pg_temp.merr(stmt text) returns text language plpgsql as
$$ declare n bigint; begin execute stmt; get diagnostics n = row_count; return n::text; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.mu(text), pg_temp.merr(text) to authenticated, anon, service_role;

-- ── 1. Référence figée ───────────────────────────────────
do $$
declare ecarts text;
begin
  with attendu(t, anon, auth, srv) as (values
  ('app_config', 'S(key,value)', 'S', ''),
  ('appstore_notifications', '', '', ''),
  ('blocks', '', '', ''),
  ('bravos', '', '', ''),
  ('chat_reports', '', '', ''),
  ('checkin_cycle_consents', '', '', ''),
  ('checkin_health_consents', '', '', ''),
  ('checkin_media', '', '', ''),
  ('checkin_media_removed', '', '', ''),
  ('coach_cards', '', '', ''),
  ('coach_checkin_answers', '', '', ''),
  ('coach_checkin_requests', '', '', ''),
  ('coach_checkin_reviews', '', '', ''),
  ('coach_checkin_schedules', '', '', ''),
  ('coach_checkin_templates', '', '', ''),
  ('coach_forms', '', '', ''),
  ('coach_group_members', '', '', ''),
  ('coach_groups', '', '', ''),
  ('coach_invites', '', '', ''),
  ('coach_links', '', '', ''),
  ('coach_messages', '', '', ''),
  ('coach_notes', '', '', ''),
  ('coach_offer_codes', '', '', ''),
  ('coach_phases', '', '', ''),
  ('coach_photo_adults', '', '', ''),
  ('coach_photo_devices', '', '', ''),
  ('coach_photo_keys', '', '', ''),
  ('coach_photo_pairings', '', '', ''),
  ('coach_photos', '', '', ''),
  ('coach_poster_names', '', '', ''),
  ('coach_programmes', '', '', ''),
  ('coach_promo_offers', '', '', ''),
  ('coach_removed', '', '', ''),
  ('coach_requests', '', '', 'S(card_name,card_number,created_at,diploma,notified_at,status,user_id) U(notified_at)'),
  ('coach_shared_diet_days', '', '', ''),
  ('coach_shared_health_days', '', '', ''),
  ('coach_shared_measures', '', '', ''),
  ('coach_shared_weights', '', '', ''),
  ('coach_shares', '', '', ''),
  ('comment_reports', '', '', ''),
  ('entitlement_claims', '', '', ''),
  ('entitlements', '', '', ''),
  ('error_reports', '', '', 'S I'),
  ('follows', '', '', ''),
  ('gift_codes', '', '', ''),
  ('gift_redemptions', '', '', ''),
  ('newsletter_subscriptions', '', '', ''),
  ('profile_photos', '', '', ''),
  ('profiles', '', 'S I U', 'S I U D T R G'),
  ('push_devices', '', '', ''),
  ('push_prefs', '', '', ''),
  ('push_voip_devices', '', '', ''),
  ('referral_attributions', '', '', ''),
  ('referral_coach_terms', '', '', ''),
  ('referral_partners', '', '', ''),
  ('referral_payouts', '', '', ''),
  ('reports', '', '', 'S I U(notified_at)'),
  ('session_comments', '', '', ''),
  ('sessions', '', 'S I U', 'S I U D T R G'),
  ('subscription_payments', '', '', ''),
  ('user_profiles', '', 'S I(avatar_emoji,username) U(avatar_emoji,username)', 'S I U D T R G'),
  ('visio_calls', '', '', '')
  ), reel as (
    select c.relname::text t, pg_temp.droits('anon', c.oid) anon, pg_temp.droits('authenticated', c.oid) auth,
           pg_temp.droits('service_role', c.oid) srv
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
  )
  select string_agg(format('%s : attendu [%s | %s | %s], réel [%s | %s | %s]', coalesce(a.t, r.t), a.anon, a.auth, a.srv,
                           r.anon, r.auth, r.srv), E'\n' order by coalesce(a.t, r.t)) into ecarts
  from attendu a full join reel r on r.t = a.t
  where (a.anon, a.auth, a.srv) is distinct from (r.anon, r.auth, r.srv);
  if ecarts is not null then
    raise 'droits des tables de public différents de la référence (anon | authenticated | service_role) :%', E'\n' || ecarts;
  end if;
end $$;

do $$
declare ecarts text;
begin
  with attendu(f, qui) as (values
  ('access_state()', '-us'),
  ('add_comment(uuid,text,text)', '-us'),
  ('block_user(uuid)', '-us'),
  ('cancel_follow(uuid)', '-us'),
  ('chat_mark_read(uuid,bigint)', '-us'),
  ('chat_messages(uuid,bigint,bigint)', '-us'),
  ('chat_send(text,uuid)', '-us'),
  ('chat_threads()', '-us'),
  ('coach_allow_student(uuid)', '-us'),
  ('coach_card_badge(uuid)', '-us'),
  ('coach_card_declare(text)', '-us'),
  ('coach_card_state()', '-us'),
  ('coach_card_withdraw()', '-us'),
  ('coach_checkin_media(uuid)', '-u-'),
  ('coach_checkin_review(uuid,text,integer,boolean)', '-u-'),
  ('coach_checkin_send_now(uuid,uuid[])', '-u-'),
  ('coach_checkin_setup()', '-u-'),
  ('coach_checkins_overview()', '-u-'),
  ('coach_create_invite()', '-us'),
  ('coach_diet_overview()', '-us'),
  ('coach_form(uuid)', '-us'),
  ('coach_group_delete(uuid)', '-u-'),
  ('coach_group_save(uuid,text,uuid[])', '-u-'),
  ('coach_join(text)', '-us'),
  ('coach_leave()', '-us'),
  ('coach_mark_seen(uuid)', '-us'),
  ('coach_media_hide(uuid)', '-u-'),
  ('coach_my_code()', '-us'),
  ('coach_photo_device_key(uuid)', '-us'),
  ('coach_photo_device_revoke(uuid)', '-us'),
  ('coach_photo_devices()', '-us'),
  ('coach_photo_hide(uuid)', '-us'),
  ('coach_photo_key()', '-us'),
  ('coach_photo_key_set(text,text,text,text,boolean)', '-us'),
  ('coach_photo_pair_cancel(uuid)', '-us'),
  ('coach_photo_pair_complete(uuid,text,text,text)', '-us'),
  ('coach_photo_pair_offer(uuid,text,text)', '-us'),
  ('coach_photo_pair_peek(uuid)', '-us'),
  ('coach_photo_pair_start(text,text,text)', '-us'),
  ('coach_photo_pair_status(uuid)', '-us'),
  ('coach_plan_delete(uuid,bigint)', '-us'),
  ('coach_plan_save(uuid,bigint,text,text,date,integer,text,text)', '-us'),
  ('coach_plans()', '-us'),
  ('coach_poster_name(uuid)', '-us'),
  ('coach_preview(text)', '-us'),
  ('coach_progress()', '-us'),
  ('coach_promo_state()', '-u-'),
  ('coach_push_off()', '-u-'),
  ('coach_remove_student(uuid)', '-us'),
  ('coach_request_state()', '-us'),
  ('coach_request_submit(text,text,text)', '-us'),
  ('coach_revoke_invite(text)', '-us'),
  ('coach_schedule_delete(uuid)', '-u-'),
  ('coach_schedule_save(uuid,uuid,uuid,text,integer,integer,integer,text,integer,integer,boolean)', '-u-'),
  ('coach_send_programme(uuid,text,jsonb)', '-us'),
  ('coach_set_form(text)', '-us'),
  ('coach_set_note(uuid,text,text)', '-us'),
  ('coach_set_poster_name(text)', '-us'),
  ('coach_state()', '-us'),
  ('coach_student_checkins(uuid,integer)', '-u-'),
  ('coach_student_diet(uuid)', '-us'),
  ('coach_student_health(uuid)', '-us'),
  ('coach_student_measures(uuid)', '-us'),
  ('coach_student_photos(uuid)', '-us'),
  ('coach_student_programmes(uuid)', '-us'),
  ('coach_student_sessions(uuid,bigint,text)', '-us'),
  ('coach_student_weeks(uuid,integer)', '-us'),
  ('coach_student_weights(uuid)', '-us'),
  ('coach_template_delete(uuid)', '-u-'),
  ('coach_template_duplicate(uuid)', '-u-'),
  ('coach_template_save(uuid,text,jsonb)', '-u-'),
  ('coach_template_save(uuid,text,jsonb,timestamp with time zone)', '-u-'),
  ('coach_tier_state()', '-us'),
  ('coach_web_orphan_claim(uuid,uuid)', '--s'),
  ('coach_web_orphan_release(bigint)', '--s'),
  ('delete_comment(bigint)', '-us'),
  ('feed(bigint,uuid,text,uuid)', '-us'),
  ('list_comments(uuid,text,bigint)', '-us'),
  ('mark_activity_seen()', '-us'),
  ('my_access()', '-us'),
  ('my_activity(timestamp with time zone,text)', '-us'),
  ('my_bravos()', '-us'),
  ('my_reactions()', '-us'),
  ('my_shown_sessions(bigint,text)', '-us'),
  ('newsletter_recipients()', '--s'),
  ('newsletter_state()', '-u-'),
  ('newsletter_subscribe(text)', '-u-'),
  ('newsletter_unsubscribe()', '-u-'),
  ('newsletter_unsubscribe_token(uuid)', '--s'),
  ('ping()', 'aus'),
  ('plan_ai_cache_get(text[])', '--s'),
  ('plan_ai_cache_put(jsonb)', '--s'),
  ('plan_ai_reserve(uuid,uuid,text,numeric)', '--s'),
  ('plan_ai_settle(bigint,boolean,integer,integer,integer,integer)', '--s'),
  ('profile_photo_commit(uuid)', '-us'),
  ('profile_photo_prepare()', '-us'),
  ('profile_photo_remove()', '-us'),
  ('profile_photo_state()', '-us'),
  ('profile_photos(uuid[])', '-us'),
  ('push_actor_forms(bigint[])', '--s'),
  ('push_auth_get()', '--s'),
  ('push_auth_swap(text,text,bigint,text)', '--s'),
  ('push_claim(integer)', '--s'),
  ('push_done(bigint[],text[])', '--s'),
  ('push_prefs()', '-u-'),
  ('push_register(text,text)', '-u-'),
  ('push_release(text)', '-u-'),
  ('push_set_prefs(boolean,boolean,boolean)', '-u-'),
  ('push_set_prefs(boolean,boolean,boolean,boolean,boolean)', '-u-'),
  ('push_set_prefs(boolean,boolean,boolean,boolean,boolean,boolean)', '-u-'),
  ('push_unregister(text)', '-u-'),
  ('push_voip_claim(integer,text)', '--s'),
  ('push_voip_done(bigint[],jsonb,text[])', '--s'),
  ('push_voip_register(text,text,text)', '-u-'),
  ('push_voip_release(text)', '-u-'),
  ('push_voip_unregister(text)', '-u-'),
  ('recent_identity_change(uuid,interval)', '--s'),
  ('redeem_gift_code(text)', '-us'),
  ('referral_apply(text)', '-u-'),
  ('referral_for_user(uuid)', '--s'),
  ('referral_report(date,date)', '--s'),
  ('referral_state()', '-u-'),
  ('remove_follower(uuid)', '-us'),
  ('report_chat(text,uuid)', '-us'),
  ('report_coach_card(uuid,text)', '-us'),
  ('report_comment(bigint,text)', '-us'),
  ('request_follow(uuid)', '-us'),
  ('respond_follow(uuid,boolean)', '-us'),
  ('review_signin_check(text,text)', '--s'),
  ('search_profiles(text)', '-us'),
  ('session_reactions(text)', '-us'),
  ('set_reaction(uuid,text,text)', '-us'),
  ('social_disable()', '-us'),
  ('social_enable(boolean)', '-us'),
  ('social_state()', '-us'),
  ('srv_access_event(text,text,timestamp with time zone,boolean,timestamp with time zone,boolean,text,text,boolean,text)', '--s'),
  ('srv_access_purchase(uuid,text,timestamp with time zone,text,boolean,timestamp with time zone,boolean,text)', '--s'),
  ('srv_admin_alert_claim(text)', '--s'),
  ('srv_admin_alert_release(text)', '--s'),
  ('srv_checkin_media_purge_claim(integer)', '--s'),
  ('srv_checkin_media_purge_done(text[])', '--s'),
  ('srv_coach_photo_purge_claim(integer)', '--s'),
  ('srv_coach_photo_purge_done(text[])', '--s'),
  ('srv_coach_promo_grant(uuid,text,boolean)', '--s'),
  ('srv_profile_photo_purge_claim(integer)', '--s'),
  ('srv_profile_photo_purge_done(text[])', '--s'),
  ('srv_subscription_payment(text,text,text,text,timestamp with time zone,timestamp with time zone,bigint,text,text,boolean,timestamp with time zone,text)', '--s'),
  ('srv_voip_alert(integer)', '--s'),
  ('strava_export_begin(uuid,text)', '--s'),
  ('strava_export_finish(uuid,text,bigint)', '--s'),
  ('strava_link_delete(uuid)', '--s'),
  ('strava_link_get(uuid)', '--s'),
  ('strava_link_holder(bigint)', '--s'),
  ('strava_link_release(uuid,bigint,text)', '--s'),
  ('strava_link_save(uuid,bigint,text,text,text,timestamp with time zone)', '--s'),
  ('strava_link_tokens(uuid,text,timestamp with time zone)', '--s'),
  ('strava_state_consume(text)', '--s'),
  ('strava_state_create(uuid,text)', '--s'),
  ('strava_status()', '-u-'),
  ('student_checkin_answer(uuid,jsonb)', '-u-'),
  ('student_checkin_consent(boolean,integer)', '-u-'),
  ('student_checkin_cycle(boolean,boolean)', '-u-'),
  ('student_checkins()', '-u-'),
  ('student_inbox()', '-us'),
  ('student_mark_seen(text,text)', '-us'),
  ('student_media_commit(uuid)', '-u-'),
  ('student_media_prepare(uuid,uuid,text,text,integer,text,text)', '-u-'),
  ('student_media_remove(uuid)', '-u-'),
  ('student_media_state()', '-u-'),
  ('student_photo_adult()', '-us'),
  ('student_photo_commit(uuid)', '-us'),
  ('student_photo_prepare(uuid,text,date,text,text,text)', '-us'),
  ('student_photo_remove(uuid)', '-us'),
  ('student_photo_state()', '-us'),
  ('student_plan()', '-us'),
  ('student_set_share(text,boolean)', '-us'),
  ('student_share_diet_days(jsonb)', '-us'),
  ('student_share_health_days(jsonb)', '-us'),
  ('student_share_measures(jsonb)', '-us'),
  ('student_share_weights(jsonb)', '-us'),
  ('student_shares()', '-us'),
  ('toggle_bravo(uuid,text)', '-us'),
  ('touch_updated_at()', '--s'),
  ('unblock_user(uuid)', '-us'),
  ('username_available(text)', '-us'),
  ('visio_answer(uuid,boolean)', '-u-'),
  ('visio_call(uuid)', '-u-'),
  ('visio_cancel(uuid)', '-u-'),
  ('visio_hangup(uuid)', '-u-'),
  ('visio_join(uuid)', '-u-'),
  ('visio_list()', '-u-'),
  ('visio_propose(uuid,timestamp with time zone,integer)', '-u-'),
  ('visio_respond(uuid,boolean)', '-u-'),
  ('visio_turn_grant(uuid,uuid,numeric,numeric)', '--s'),
  ('visio_voip_respond(text,text,uuid,boolean)', 'au-')
  ), reel as (
    select regexp_replace(p.oid::regprocedure::text, '^public\.', '') f,
           case when has_function_privilege('anon', p.oid, 'execute') then 'a' else '-' end
           || case when has_function_privilege('authenticated', p.oid, 'execute') then 'u' else '-' end
           || case when has_function_privilege('service_role', p.oid, 'execute') then 's' else '-' end qui
    from pg_proc p where p.pronamespace = 'public'::regnamespace
  )
  select string_agg(format('%s : attendu %s, réel %s', coalesce(a.f, r.f), coalesce(a.qui, 'absente'), coalesce(r.qui, 'absente')),
                    E'\n' order by coalesce(a.f, r.f)) into ecarts
  from attendu a full join reel r on r.f = a.f
  where a.qui is distinct from r.qui;
  if ecarts is not null then raise 'droits d''exécution des fonctions de public différents de la référence :%', E'\n' || ecarts; end if;
end $$;

-- ── Comptes et données (postgres, comme l'administrateur) ─
insert into auth.users (id) select pg_temp.mu(c) from unnest(array['v', 'c', 'o', 'd', 'x']) c;
insert into public.user_profiles (user_id, username, avatar_emoji) values
  (pg_temp.mu('v'), 'victime.dm', '🦁'), (pg_temp.mu('c'), 'coachv.dm', '🦊'), (pg_temp.mu('o'), 'autre.dm', '🦅'),
  (pg_temp.mu('d'), 'coacho.dm', '🐼'), (pg_temp.mu('x'), 'inconnu.dm', '⭐');
update public.user_profiles set social_at = now()
  where user_id in (select pg_temp.mu(c) from unnest(array['v', 'c', 'o', 'd', 'x']) c);
update public.user_profiles set coach_at = now() where user_id in (pg_temp.mu('c'), pg_temp.mu('d'));
insert into public.coach_links (student_id, coach_id) values (pg_temp.mu('v'), pg_temp.mu('c')), (pg_temp.mu('o'), pg_temp.mu('d'));
-- Données de V (marqueur CANARIV, poids 123.4, 54321 pas), de ce que V et C échangent (CANARIC) et de C seul (CANARIM)
insert into public.profiles (user_id, doc) values (pg_temp.mu('v'), '{"note": "CANARIV profil"}');
insert into public.sessions (user_id, id, data) values
  (pg_temp.mu('v'), 's-idor-v', jsonb_build_object('date', 1764000000000, 'note', 'CANARIV seance'));
insert into public.coach_shares (student_id, coach_id, kind)
  select pg_temp.mu('v'), pg_temp.mu('c'), k from unnest(array['weight', 'measures', 'diet', 'diet_log', 'health']) k;
insert into public.coach_shared_weights (student_id, at, kg) values (pg_temp.mu('v'), 1764000000000, 123.4);
insert into public.coach_shared_health_days (student_id, day, steps) values (pg_temp.mu('v'), current_date - 1, 54321);
insert into public.coach_messages (student_id, coach_id, from_coach, body) values (pg_temp.mu('v'), pg_temp.mu('c'), false, 'CANARIC message');
insert into public.coach_notes (student_id, coach_id, session_id, text) values (pg_temp.mu('v'), pg_temp.mu('c'), 's-idor-v', 'CANARIC note');
insert into public.coach_programmes (student_id, coach_id, id, data) values (pg_temp.mu('v'), pg_temp.mu('c'), 'p-idor-v', '{"name": "CANARIC programme"}');
insert into public.coach_checkin_requests (id, coach_id, student_id, name, items, period_start) values
  ('00000000-0000-0000-0000-0000000d0af1', pg_temp.mu('c'), pg_temp.mu('v'), 'CANARIC bilan', '[{"key": "weight"}]', current_date);
insert into public.visio_calls (id, student_id, coach_id, kind, state, by_coach) values
  ('00000000-0000-0000-0000-0000000d0af2', pg_temp.mu('v'), pg_temp.mu('c'), 'instant', 'ringing', true);
insert into public.coach_checkin_templates (id, coach_id, name, items) values
  ('00000000-0000-0000-0000-0000000d0af3', pg_temp.mu('c'), 'CANARIM modele', '[{"key": "weight"}]');

-- Empreinte (lue par postgres) de toutes les lignes de public qui citent V, C ou leurs objets, table par table
create function pg_temp.empreinte() returns text language plpgsql as
$$
declare r record; acc text := ''; part text;
begin
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
    execute format('select md5(string_agg(t::text, ''|'' order by t::text)) from public.%I t where t::text ~ %L', r.relname,
                   '0000000d0a1|0000000d0a2|0000000d0af|CANARI') into part;
    acc := acc || r.relname || '=' || coalesce(part, '') || ';';
  end loop;
  return acc;
end
$$;
-- Tables dont l'empreinte a changé
create function pg_temp.changees(avant text, apres text) returns text language sql immutable as
$$ select string_agg(split_part(x, '=', 1), ',' order by x) from unnest(string_to_array(apres, ';')) x
   where x <> '' and not x = any(string_to_array(avant, ';')) $$;

-- Appelle toutes les RPC de public qui prennent un uuid (ou uuid[]), au nom de chaque acteur, avec chaque id visé ;
-- les autres arguments reçoivent une valeur plausible (texte = id de la séance de V). Résultats dans pg_temp.appels.
create temp table appels (acteur text, fn text, cible text, res text, changees text);
create function pg_temp.balayer(acteurs text[]) returns void language plpgsql as
$$
declare p record; c record; a text; args text; q text; res text; avant text; ch text; act text; i int;
begin
  delete from pg_temp.appels;
  avant := pg_temp.empreinte();
  for p in select f.oid, f.proname, f.proretset, f.proargtypes::oid[] ts from pg_proc f
           where f.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', f.oid, 'execute')
             and f.proargtypes::oid[] && array['uuid'::regtype::oid, 'uuid[]'::regtype::oid]
           order by f.proname, f.oid loop
    foreach act in array acteurs loop
      for c in select * from (values ('V', pg_temp.mu('v')), ('C', pg_temp.mu('c')),
                                     ('bilan', '00000000-0000-0000-0000-0000000d0af1'::uuid),
                                     ('appel', '00000000-0000-0000-0000-0000000d0af2'::uuid),
                                     ('modele', '00000000-0000-0000-0000-0000000d0af3'::uuid)) v(k, id) loop
        args := '';
        -- proargtypes est un oidvector : indices à partir de 0
        for i in array_lower(p.ts, 1) .. array_upper(p.ts, 1) loop
          a := case p.ts[i]
            when 'uuid'::regtype then quote_literal(c.id)
            when 'uuid[]'::regtype then format('array[%L]', c.id)
            when 'text'::regtype then quote_literal('s-idor-v')
            when 'text[]'::regtype then 'array[''s-idor-v'']'
            when 'jsonb'::regtype then '''{}'''
            when 'boolean'::regtype then 'true'
            when 'date'::regtype then 'current_date'
            when 'timestamptz'::regtype then '(now() + interval ''2 days'')'
            else '1' end;
          args := args || case when i > array_lower(p.ts, 1) then ', ' else '' end || a || '::' || format_type(p.ts[i], null);
        end loop;
        q := case when p.proretset then format('select string_agg(r::text, chr(10)) from public.%I(%s) r', p.proname, args)
                  else format('select public.%I(%s)::text', p.proname, args) end;
        res := null; ch := null;
        begin
          perform set_config('request.jwt.claim.sub', pg_temp.mu(act)::text, true);
          execute 'set local role authenticated';
          execute q into res;
          execute 'reset role';
          ch := pg_temp.changees(avant, pg_temp.empreinte());
          raise exception using errcode = 'P0D0A';   -- annule l'appel et ses effets
        exception when others then
          if sqlstate <> 'P0D0A' then res := 'erreur : ' || sqlerrm; end if;
        end;
        insert into pg_temp.appels values (act, p.oid::regprocedure::text, c.k, res, ch);
      end loop;
    end loop;
  end loop;
end
$$;

-- ── 2. Accès direct aux tables (IDOR, SB-260) ─────────────
set role authenticated;
do $$
declare t text; r text;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.mu('x')::text, false);
  foreach t in array array['profiles', 'sessions', 'user_profiles'] loop
    execute format('select count(*) from public.%I where user_id = %L', t, pg_temp.mu('v')) into r;
    if r <> '0' then raise 'X lit public.% de V', t; end if;
    r := pg_temp.merr(format('delete from public.%I where user_id = %L', t, pg_temp.mu('v')));
    if r <> '0' and r not like 'permission denied%' then raise 'X efface public.% de V : %', t, r; end if;
  end loop;
  if pg_temp.merr(format('update public.profiles set doc = ''{}'' where user_id = %L', pg_temp.mu('v'))) <> '0' then raise 'X modifie le profil de V'; end if;
  if pg_temp.merr(format('update public.sessions set data = ''{}'' where user_id = %L', pg_temp.mu('v'))) <> '0' then raise 'X modifie les séances de V'; end if;
  if pg_temp.merr(format('update public.user_profiles set username = ''pirate.dm'' where user_id = %L', pg_temp.mu('v'))) <> '0' then
    raise 'X modifie le pseudo de V'; end if;
  -- Changer l'id dans la requête : une ligne de X ne passe jamais chez V
  insert into public.sessions (id, data) values ('s-idor-x', '{}');
  r := pg_temp.merr(format('update public.sessions set user_id = %L where id = ''s-idor-x''', pg_temp.mu('v')));
  if r not like 'new row violates row-level security%' then raise 'X déplace une séance chez V : %', r; end if;
  r := pg_temp.merr(format('insert into public.sessions (user_id, id, data) values (%L, ''s-pirate'', ''{}'')', pg_temp.mu('v')));
  if r not like 'new row violates row-level security%' then raise 'X écrit une séance au nom de V : %', r; end if;
  r := pg_temp.merr(format('insert into public.profiles (user_id, doc) values (%L, ''{}'') on conflict (user_id) do update set doc = excluded.doc',
                           pg_temp.mu('v')));
  if r not like 'new row violates row-level security%' then raise 'X écrase le profil de V par un upsert : %', r; end if;
  r := pg_temp.merr(format('insert into public.sessions (user_id, id, data) values (%L, ''s-idor-v'', ''{}'') on conflict (user_id, id) do update set data = excluded.data',
                           pg_temp.mu('v')));
  if r not like 'new row violates row-level security%' then raise 'X écrase la séance de V par un upsert : %', r; end if;
  -- Les tables sans droit de l'API restent fermées, même avec un id deviné
  foreach t in array array['coach_links', 'coach_messages', 'coach_notes', 'coach_programmes', 'coach_shared_weights',
                           'coach_shared_health_days', 'coach_checkin_requests', 'visio_calls', 'coach_photos', 'checkin_media'] loop
    r := pg_temp.merr(format('select * from public.%I', t));
    if r not like 'permission denied%' then raise 'authenticated lit public.% directement : %', t, r; end if;
  end loop;
end $$;
reset role;

set role anon;
do $$
declare t text; r text;
begin
  perform set_config('request.jwt.claim.sub', '', false);
  foreach t in array array['profiles', 'sessions', 'user_profiles', 'coach_links', 'coach_messages', 'visio_calls'] loop
    r := pg_temp.merr(format('select * from public.%I', t));
    if r not like 'permission denied%' then raise 'anon lit public.% : %', t, r; end if;
  end loop;
  if exists (select 1 from public.app_config where key not in ('paywall_on', 'min_build')) then raise 'anon lit une clé privée de app_config'; end if;
end $$;
reset role;

-- ── 3. RPC : autre coach, autre élève, inconnu (IDOR, SB-259, SB-260) ─
do $$
declare bad text; n int;
begin
  perform pg_temp.balayer(array['d', 'o', 'x', 'c']);
  -- Aucune fuite vers D, O et X
  select string_agg(format('%s par %s (cible %s) : %s', fn, acteur, cible, left(res, 200)), E'\n') into bad
  from pg_temp.appels where acteur <> 'c' and res ~ 'CANARI|123\.4|54321';
  if bad is not null then raise 'donnée de V ou de C lue par un autre compte :%', E'\n' || bad; end if;
  -- Aucun effet sur V ou C, sauf suivre et bloquer (lignes de l'acteur lui-même)
  select string_agg(format('%s par %s (cible %s) : tables %s', fn, acteur, cible, changees), E'\n') into bad
  from pg_temp.appels where acteur <> 'c' and changees is not null
    and not (fn = 'request_follow(uuid)' and changees = 'follows')
    and not (fn = 'block_user(uuid)' and changees = 'blocks');
  if bad is not null then raise 'un autre compte modifie les données de V ou de C :%', E'\n' || bad; end if;
  -- Le balayage a vraiment appelé les fonctions (pas des erreurs de type ou d'appel)
  select count(*) into n from pg_temp.appels where res ~ '^erreur : (function .* does not exist|cannot cast|invalid input syntax)';
  if n > 0 then raise 'balayage : % appels mal formés', n; end if;
  select count(distinct fn) into n from pg_temp.appels;
  if n < 60 then raise 'balayage : trop peu de fonctions (%)', n; end if;
  -- Témoin : le vrai coach lit ce que V lui partage
  select count(distinct fn) into n from pg_temp.appels where acteur = 'c' and res ~ 'CANARIC';
  if n < 3 then raise 'témoin : C ne lit les données de V que par % fonctions', n; end if;
  if not exists (select 1 from pg_temp.appels where acteur = 'c' and fn = 'coach_student_weights(uuid)' and cible = 'V' and res ~ '123\.4') then
    raise 'témoin : C ne lit pas le poids partagé de V'; end if;
  if not exists (select 1 from pg_temp.appels where acteur = 'c' and fn = 'coach_student_health(uuid)' and cible = 'V' and res ~ '54321') then
    raise 'témoin : C ne lit pas les pas partagés de V'; end if;
end $$;

-- ── 4. Fin du lien, puis nouveau coach (SB-261) ──────────
-- Comme coach_remove_student ou un blocage : la ligne de coach_links disparaît (cascade sur ce qui en dépend)
delete from public.coach_links where student_id = pg_temp.mu('v');
insert into public.coach_links (student_id, coach_id) values (pg_temp.mu('v'), pg_temp.mu('d'));
do $$
declare bad text;
begin
  perform pg_temp.balayer(array['c', 'd']);
  select string_agg(format('%s par %s (cible %s) : %s', fn, acteur, cible, left(res, 200)), E'\n') into bad
  from pg_temp.appels where res ~ 'CANARIC' or (acteur = 'c' and res ~ 'CANARIV|123\.4|54321');
  if bad is not null then raise 'après la fin du lien :%', E'\n' || bad; end if;
  -- Le nouveau coach n'hérite pas des accords donnés à l'ancien : poids et pas fermés tant que V n'a rien accepté
  select string_agg(format('%s (cible %s)', fn, cible), ', ') into bad from pg_temp.appels where acteur = 'd' and res ~ '123\.4|54321';
  if bad is not null then raise 'D lit le poids ou les pas de V sans son accord : %', bad; end if;
  select string_agg(format('%s par %s (cible %s) : tables %s', fn, acteur, cible, changees), E'\n') into bad
  from pg_temp.appels where acteur = 'c' and cible in ('V', 'bilan', 'appel') and changees is not null   -- son modèle reste à lui
    and not (fn = 'request_follow(uuid)' and changees = 'follows')
    and not (fn = 'block_user(uuid)' and changees = 'blocks');
  if bad is not null then raise 'l''ancien coach modifie encore V :%', E'\n' || bad; end if;
end $$;
