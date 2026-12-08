#!/usr/bin/env bash
# Retour arrière des testeurs du verrou payant (supabase/rollback/20261203040000_testeurs_verrou_down.sql) : après toutes les migrations, le retour arrière rend un schéma
# identique (pg_dump --schema-only) à celui où la migration n'a jamais été appliquée, puis la migration repasse et ses
# vérifications aussi. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/testeurs_verrou_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261203040000_testeurs_verrou.sql"
down="$root/supabase/rollback/20261203040000_testeurs_verrou_down.sql"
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
# 20261208040000_grace_seance_minuit.sql réécrit après lui private.sessions_paywall et se défait avant lui (ORDRE.md) :
# hors de la base de comparaison, il a son propre test de retour arrière
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || [ "$(basename "$m")" = 20261208040000_grace_seance_minuit.sql ] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Un testeur dans la liste : le retour arrière passe avec une ligne (et l efface)
psql apres -c "insert into auth.users (id) values ('00000000-0000-0000-0000-00000000f7b1');
  insert into private.paywall_testers (user_id) values ('00000000-0000-0000-0000-00000000f7b1');"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/testeurs_verrou_test.sql" >/dev/null
echo "OK : retour arrière des testeurs du verrou"
