-- ═══════════════════════════════════════════════════════════
--  Langue préférée du compte (02/12/2026, chantier « MDLF Training en anglais », vague 3). Contrat : docs/ANGLAIS.md,
--  section Serveur. PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. Retour arrière :
--  supabase/rollback/20261203060000_langue_down.sql. Indépendante : aucune fonction existante réécrite.
--
--  1. public.account_langs : une ligne par compte (langue de l'app au dernier lancement connecté), 'fr' ou 'en'
--     (CHECK), 'fr' par défaut. Pas de ligne = 'fr' : un compte qui n'a jamais ouvert l'app à jour reste en
--     français. Table à part, pas une colonne de user_profiles : y créer une ligne pour poser la langue ferait
--     croire à l'app qu'un profil (pseudo) existe déjà. Aucun GRANT client sur la table : écrite seulement par
--     account_set_lang, partie avec le compte (on delete cascade).
--  2. account_set_lang(p_lang) : le compte connecté pose SA langue (auth.uid(), jamais un autre identifiant reçu) ;
--     'not_signed_in' sans session, 'invalid_lang' hors liste. Même langue : rien n'est réécrit.
--  3. Notifications push : langs_for_push(ids) rend, pour les lignes de la file prises par push-send (clé serveur
--     seulement), { "<id>": "en" } quand le destinataire a l'app en anglais ; les autres sont absentes (français).
--     push_claim n'est pas touché ; sans cette fonction, push-send écrit en français comme avant.
--  L'e-mail du code de connexion ne lit pas cette table : le modèle de Supabase Auth lit {{ .Data.lang }}
--  (métadonnées du compte, posées par l'app, supabase/templates/).
-- ═══════════════════════════════════════════════════════════

create table public.account_langs (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  lang       text not null default 'fr' constraint account_langs_lang check (lang in ('fr', 'en')),
  updated_at timestamptz not null default now()
);
alter table public.account_langs enable row level security;
revoke all on public.account_langs from public, anon, authenticated, service_role;

create function public.account_set_lang(p_lang text) returns jsonb
  language plpgsql volatile security definer set search_path = '' as
$$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  if p_lang is null or p_lang not in ('fr', 'en') then raise exception 'invalid_lang' using errcode = 'P0001'; end if;
  insert into public.account_langs as a (user_id, lang) values (me, p_lang)
    on conflict (user_id) do update set lang = excluded.lang, updated_at = now()
    where a.lang is distinct from excluded.lang;
  return jsonb_build_object('lang', p_lang);
end
$$;

create function public.langs_for_push(ids bigint[]) returns jsonb
  language sql stable security definer set search_path = '' as
$$
  select coalesce(jsonb_object_agg(o.id::text, l.lang), '{}'::jsonb)
  from private.push_outbox o
  join public.account_langs l on l.user_id = o.recipient
  where o.id = any ((coalesce(langs_for_push.ids, '{}'::bigint[]))[1:500])
    and l.lang = 'en'
$$;

revoke all on function public.account_set_lang(text) from public, anon, authenticated;
revoke all on function public.langs_for_push(bigint[]) from public, anon, authenticated;
grant execute on function public.account_set_lang(text) to authenticated;
grant execute on function public.langs_for_push(bigint[]) to service_role;
