#!/usr/bin/env bash
# Retour arrière de la grâce d'une séance passée minuit (supabase/rollback/20261208040000_grace_seance_minuit_down.sql) :
# après toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration
# n'a jamais été appliquée, séances gardées ; il est rejouable, puis la migration repasse et grace_seance_minuit_test.sql
# aussi. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/grace_seance_minuit_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261208040000_grace_seance_minuit.sql"
down="$root/supabase/rollback/20261208040000_grace_seance_minuit_down.sql"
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
psql avant >/dev/null <<'SQL'
insert into auth.users (id) values ('00000000-0000-0000-0000-0000005e0101');
insert into public.sessions (user_id, id, data) values ('00000000-0000-0000-0000-0000005e0101', 's1', '{"date": 1796000000000, "endedAt": 1796001200000, "duration": 1200000, "exercises": []}');
SQL
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
[ "$(psql apres -At -c 'select count(*) from public.sessions')" = 1 ] || { echo "séances changées par le retour arrière"; exit 1; }
# Sans la migration, l'ancien calcul revient : la séance passée minuit dans les 12 h est refusée (le test échoue)
if psql apres -f "$here/grace_seance_minuit_test.sql" >/dev/null 2>&1; then echo "retour arrière : ancien calcul absent"; exit 1; fi
# Rejouable : le retour arrière une seconde fois ne casse rien, puis la migration repasse avec ses vérifications
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/grace_seance_minuit_test.sql" >/dev/null
echo "OK : retour arrière de la grâce d'une séance passée minuit"
