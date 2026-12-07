#!/usr/bin/env bash
# Retour arrière de la visio (supabase/rollback/20261201010000_visio_down.sql) : après toutes les migrations, le retour
# arrière rend un schéma identique (pg_dump --schema-only, politiques de realtime.messages comprises) à celui où la
# migration n'a jamais été appliquée, puis la migration repasse et ses vérifications aussi. Postgres local jetable,
# rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/visio_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261201010000_visio.sql"
down="$root/supabase/rollback/20261201010000_visio_down.sql"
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
# Le push VoIP (20261203010000) s'appuie sur la visio : il a son propre test de retour arrière (visio_voip_rollback_test.sh)
# et se démonte avant elle (supabase/rollback/ORDRE.md) ; il reste hors des deux bases ici
voip="$root/supabase/migrations/20261203010000_visio_voip.sql"
# 20261203050000_rgpd_durees.sql réécrit private.visio_purge : elle se défait avant la visio (supabase/rollback/ORDRE.md),
# elle n'est donc pas dans la base de comparaison ; de même les trois du 07/12 (occupé, notifications, appels manqués),
# qui s'appuient sur la visio et se démontent avant elle
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || [ "$m" = "$voip" ] || [ "$(basename "$m")" = 20261203050000_rgpd_durees.sql ] || [[ "$(basename "$m")" = 202612070[234]0000_visio_* ]] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Un appel et une visio planifiée : le retour arrière passe avec des lignes dans la table
psql apres -c "insert into auth.users (id) values ('00000000-0000-0000-0000-00000000a501'), ('00000000-0000-0000-0000-00000000a502');
  insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000a502');
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach) values ('00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000a502', 'instant', 'live', true);
  insert into private.social_rate (user_id, action) values ('00000000-0000-0000-0000-00000000a501', 'visio_call');
  delete from public.coach_links; delete from auth.users;"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/visio_test.sql" >/dev/null
echo "OK : retour arrière de la visio"
