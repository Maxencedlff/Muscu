#!/usr/bin/env bash
# Retour arrière du signalement en double (supabase/rollback/20261207030000_signalement_doublon_down.sql) : après toutes
# les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration n'a jamais été
# appliquée, avec des signalements en base (gardés), et l'ancien comportement revient (doublon accepté) ; puis la
# migration repasse et signalement_doublon_test.sql aussi. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/signalement_doublon_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261207030000_signalement_doublon.sql"
down="$root/supabase/rollback/20261207030000_signalement_doublon_down.sql"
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
insert into auth.users (id) values ('00000000-0000-0000-0000-0000005d0101'), ('00000000-0000-0000-0000-0000005d0102');
insert into public.reports (reporter_id, target_user, kind, reason) values ('00000000-0000-0000-0000-0000005d0101', '00000000-0000-0000-0000-0000005d0102', 'profile', 'spam');
SQL
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
dup="insert into public.reports (reporter_id, target_user, kind, reason) values ('00000000-0000-0000-0000-0000005d0101', '00000000-0000-0000-0000-0000005d0102', 'profile', 'spam')"
if psql apres -c "$dup" >/dev/null 2>&1; then echo "migration : doublon accepté"; exit 1; fi
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
[ "$(psql apres -At -c 'select count(*) from public.reports')" = 1 ] || { echo "signalements changés par le retour arrière"; exit 1; }
# Sans la migration : l'ancien comportement revient (doublon enregistré)
psql apres -c "$dup" >/dev/null
[ "$(psql apres -At -c 'select count(*) from public.reports')" = 2 ] || { echo "retour arrière : ancien comportement absent"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien, puis la migration repasse avec ses vérifications
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/signalement_doublon_test.sql" >/dev/null
echo "OK : retour arrière du signalement en double"
