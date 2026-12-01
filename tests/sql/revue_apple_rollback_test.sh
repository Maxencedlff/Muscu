#!/usr/bin/env bash
# Retour arrière des comptes de démo de l examen d Apple (supabase/rollback/20261203020000_revue_apple_down.sql) :
# après toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration
# n'a jamais été appliquée, puis la migration repasse et ses vérifications aussi. Postgres local jetable, rien n'est envoyé
# au projet Supabase.
# Lancer : bash tests/sql/revue_apple_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261203020000_revue_apple.sql"
down="$root/supabase/rollback/20261203020000_revue_apple_down.sql"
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
# Seulement les migrations d'avant : celles d'après (20261203030000, erreurs en hausse, et la suite) réécrivent la même
# liste d'alertes et se démontent avant celle-ci (supabase/rollback/ORDRE.md, du plus récent au plus ancien)
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || [[ "$m" > "$mine" ]] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Un accès et une ligne de journal : le retour arrière passe avec des lignes dans les tables
psql apres -c "insert into auth.users (id, email) values ('b0000000-0000-4000-8000-000000000009', 'r@exemple.invalid'); insert into private.review_access (email, user_id, code_hash) values ('r@exemple.invalid', 'b0000000-0000-4000-8000-000000000009', repeat('a', 64)); insert into private.review_access_log (email, outcome) values ('r@exemple.invalid', 'ok')"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien
psql apres -f "$down"
psql apres -f "$mine"
psql apres -c "delete from auth.users where id = 'b0000000-0000-4000-8000-000000000009'"
psql apres -f "$here/revue_apple_test.sql" >/dev/null
echo "OK : retour arrière des comptes de démo de l examen d Apple"
