#!/usr/bin/env bash
# Retour arrière de « réponse au bilan déjà envoyée » (supabase/rollback/20261206051500_bilan_reponse_envoyee_down.sql) :
# après toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration
# n'a jamais été appliquée, avec une réponse envoyée en base (gardée telle quelle), puis la migration repasse et
# bilans_coach_test.sql aussi. Le comportement est vérifié des deux côtés : sans la migration, un brouillon remplace la
# réponse envoyée (l'ancien défaut) ; avec, il ne la touche pas.
# Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/bilan_reponse_envoyee_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261206051500_bilan_reponse_envoyee.sql"
down="$root/supabase/rollback/20261206051500_bilan_reponse_envoyee_down.sql"
bin=$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")
tmp=$(mktemp -d)
port=$(( 20000 + RANDOM % 20000 ))
cleanup() { "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"$bin/initdb" -D "$tmp/data" -U postgres -A trust --locale=C.UTF-8 -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$tmp/data" -o "-p $port -k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
psql() { db=$1; shift; command psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" -p "$port" -U postgres -d "$db" "$@"; }
dump() { "$bin/pg_dump" -h "$tmp" -p "$port" -U postgres --schema-only --no-owner "$1" | grep -v -e '^--' -e '^$' -e '^\\'; }
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database avant"
psql avant -f "$here/supabase_stub.sql"
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || psql avant -f "$m"; done
# Un coach, un élève, un bilan répondu et sa réponse envoyée
psql avant >/dev/null <<'SQL'
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000be001'), ('00000000-0000-0000-0000-0000000be002');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-0000000be001', 'rv.coach', '🦊', now()), ('00000000-0000-0000-0000-0000000be002', 'rv.eleve', '🦊', null);
insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-0000000be002', '00000000-0000-0000-0000-0000000be001');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000be001', false);
select public.coach_template_save(null, 'Hebdo', '[{"key": "qabc12345", "kind": "custom", "label": "Ta difficulté ?", "type": "text", "required": false}]');
select public.coach_checkin_send_now((select id from public.coach_checkin_templates), array['00000000-0000-0000-0000-0000000be002'::uuid]);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000be002', false);
select public.student_checkin_consent(true, private.checkin_health_version());
select public.student_checkin_answer((select id from public.coach_checkin_requests), '{"qabc12345": "Le sommeil"}');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000be001', false);
select public.coach_checkin_review((select id from public.coach_checkin_requests), 'Bravo, on garde tout pareil', 8, true);
SQL
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Avec la migration : un brouillon ne change pas la réponse envoyée
draft="select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000be001', false);
  select public.coach_checkin_review((select id from public.coach_checkin_requests), 'idée : baisser à 1700 ?', 3, false);"
psql apres -c "$draft" >/dev/null
[ "$(psql apres -At -c 'select reply from public.coach_checkin_reviews')" = 'Bravo, on garde tout pareil' ] || { echo "réponse envoyée remplacée par un brouillon"; exit 1; }
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
[ "$(psql apres -At -c 'select reply from public.coach_checkin_reviews')" = 'Bravo, on garde tout pareil' ] || { echo "réponse changée par le retour arrière"; exit 1; }
# Sans la migration : l'ancien comportement revient (le brouillon remplace le texte)
psql apres -c "$draft" >/dev/null
[ "$(psql apres -At -c 'select reply from public.coach_checkin_reviews')" = 'idée : baisser à 1700 ?' ] || { echo "retour arrière : ancien comportement absent"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien, puis la migration repasse avec ses vérifications
psql apres -f "$down"
psql apres -f "$mine"
sed "s/dbname=postgres/dbname=apres/" "$here/bilans_coach_test.sql" | psql apres >/dev/null
echo "OK : retour arrière de la réponse au bilan déjà envoyée"
