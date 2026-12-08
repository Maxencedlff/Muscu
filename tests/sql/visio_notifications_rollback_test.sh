#!/usr/bin/env bash
# Retour arrière des notifications des visios planifiées (supabase/rollback/20261208020000_visio_notifications_down.sql) :
# après toutes les migrations, le retour arrière rend un pg_dump COMPLET (schéma, droits, données) identique à la base
# où la migration n'a jamais été appliquée, puis la migration repasse et ses vérifications aussi.
# Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/visio_notifications_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261208020000_visio_notifications.sql"
down="$root/supabase/rollback/20261208020000_visio_notifications_down.sql"
bin=$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")
tmp=$(mktemp -d)
port=$(( 20000 + RANDOM % 20000 ))
cleanup() { "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"$bin/initdb" -D "$tmp/data" -U postgres -A trust --locale=C.UTF-8 -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$tmp/data" -o "-p $port -k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
psql() { db=$1; shift; command psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" -p "$port" -U postgres -d "$db" "$@"; }
dump() { "$bin/pg_dump" -h "$tmp" -p "$port" -U postgres --no-owner "$1" | grep -v -e '^--' -e '^$' -e '^\\' -e '^SELECT pg_catalog.setval'; }
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database avant"
psql avant -f "$here/supabase_stub.sql"
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Une notification de visio en file : le retour arrière l'efface (la contrainte d'avant ne la permettrait pas)
psql apres -c "insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e731');
  insert into private.push_outbox (recipient, kind, actor, ref) values ('00000000-0000-0000-0000-00000000e731', 'visio_cancelled', '00000000-0000-0000-0000-00000000e731', '');
  delete from auth.users where id = '00000000-0000-0000-0000-00000000e731';
  insert into private.push_outbox (recipient, kind, actor, ref) select id, 'visio_proposed', id, '' from auth.users limit 1;"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : base différente"; head -60 "$tmp/diff"; exit 1; }
# Rejouable, puis la migration repasse et ses vérifications aussi
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/visio_notifications_test.sql" >/dev/null
echo "OK : retour arrière des notifications des visios planifiées"
