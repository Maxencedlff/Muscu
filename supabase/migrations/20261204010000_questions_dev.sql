-- ═══════════════════════════════════════════════════════════
--  Questions aux développeurs et réseaux sociaux de MDLF (02/12/2026, branche social-clair).
--  PAS APPLIQUÉE EN PRODUCTION sans le feu vert de Maxence. À appliquer APRÈS toutes les migrations précédentes du
--  dépôt. Retour arrière : supabase/rollback/20261204010000_questions_dev_down.sql. Déploiement : docs/QUESTIONS_DEV.md.
--
--  1. public.dev_questions : une question posée depuis Réglages › Aide › « Poser une question aux développeurs »,
--     écrite SEULEMENT par la fonction Edge contact-dev (clé serveur) : ni lecture ni écriture pour anon et
--     authenticated. Elle garde le sujet (liste fermée), le message tapé par la personne (2 000 caractères au plus),
--     l'adresse où lui répondre si elle en donne une, la version et la plateforme de l'app, et si une capture était
--     jointe (la capture elle-même n'est jamais gardée : elle part seulement en pièce jointe de l'e-mail).
--  2. Limite de fréquence (déclencheur private.dev_question_before_insert) : 3 questions par 24 h et par compte,
--     200 par 24 h pour tous les comptes (une boîte qui ne déborde pas) ; erreur « rate_limited ».
--  3. Conservation : 12 mois après la question (purge au passage d'une nouvelle question, et chaque heure par
--     private.dev_questions_purge si pg_cron est là). Supprimée avec le compte (cascade).
--  4. app_config.social_links : liens des comptes de MDLF sur les réseaux (Instagram, TikTok, YouTube, Facebook,
--     X, Reddit), un objet { réseau: "https://…" }. Livré VIDE : la page « Suivre MDLF » de l'app ne s'affiche pas
--     tant qu'aucun lien n'y est. Lisible sans compte (réglage public, comme paywall_on). Pour ajouter un lien :
--       update public.app_config set value = value || '{"instagram": "https://www.instagram.com/mdlf.training"}'::jsonb,
--         updated_at = now() where key = 'social_links';
--     L'app n'affiche qu'une adresse https du bon domaine pour chaque réseau (js/data/social-links.js).
-- ═══════════════════════════════════════════════════════════

create table public.dev_questions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  subject text not null check (subject in ('question', 'bug', 'idee', 'donnees', 'autre')),
  message text not null check (char_length(message) between 10 and 2000),
  reply_email text check (char_length(reply_email) <= 254) check (reply_email ~ '^[^@\s]{1,64}@[^@\s]{1,120}\.[^@\s]{1,68}$'),
  app_version text check (app_version is null or char_length(app_version) <= 40),
  platform text check (platform is null or platform in ('ios', 'android', 'web')),
  has_screenshot boolean not null default false,
  created_at timestamptz not null default now(),
  notified_at timestamptz
);
create index dev_questions_user_at on public.dev_questions (user_id, created_at desc);
create index dev_questions_at on public.dev_questions (created_at);

alter table public.dev_questions enable row level security;
-- Aucune politique : seule la clé serveur (service_role, qui passe outre la RLS) lit et écrit
revoke all on public.dev_questions from public, anon, authenticated;
grant select, insert, update on public.dev_questions to service_role;

create function private.dev_question_before_insert() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  perform pg_advisory_xact_lock(hashtextextended('dev_question:' || new.user_id::text, 0));
  if (select count(*) from public.dev_questions q
      where q.user_id = new.user_id and q.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.dev_questions q where q.created_at > now() - interval '24 hours') >= 200 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  new.created_at := now();
  new.notified_at := null;
  delete from public.dev_questions q where q.created_at < now() - interval '12 months';
  return new;
end
$$;
create trigger dev_questions_before_insert before insert on public.dev_questions
  for each row execute function private.dev_question_before_insert();
revoke all on function private.dev_question_before_insert() from public, anon, authenticated, service_role;

-- Purge des 12 mois même sans nouvelle question
create function private.dev_questions_purge() returns void
  language sql security definer set search_path = '' as
$$ delete from public.dev_questions q where q.created_at < now() - interval '12 months' $$;
revoke all on function private.dev_questions_purge() from public, anon, authenticated, service_role;
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-questions-dev', '17 * * * *', 'select private.dev_questions_purge()');
  end if;
end
$cron$;

-- Liens des réseaux de MDLF : vides à l'installation, lisibles sans compte (seulement cette ligne en plus)
insert into public.app_config (key, value) values ('social_links', '{}'::jsonb) on conflict (key) do nothing;
create policy app_config_anon_social_links on public.app_config for select to anon using (key = 'social_links');
