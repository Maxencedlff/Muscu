#!/usr/bin/env bash
# Retour arrière de la limite des bilans à la demande (supabase/rollback/20261208050000_bilan_limite_envoi_down.sql) :
# après toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration
# n'a jamais été appliquée, et l'ancien comportement revient (un envoi qui n'ouvre rien compte de nouveau) ; puis la
# migration repasse et bilan_limite_envoi_test.sql aussi. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/bilan_limite_envoi_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261208050000_bilan_limite_envoi.sql"
down="$root/supabase/rollback/20261208050000_bilan_limite_envoi_down.sql"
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
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
# Comptes et modèle du test retirés : chaque passage du test repart de zéro
clean() { psql apres -c "delete from private.social_rate; delete from public.coach_checkin_requests; delete from public.coach_checkin_templates where coach_id = '00000000-0000-0000-0000-0000005e0101'; delete from public.coach_links where coach_id = '00000000-0000-0000-0000-0000005e0101'; delete from public.user_profiles where user_id in ('00000000-0000-0000-0000-0000005e0101', '00000000-0000-0000-0000-0000005e0102'); delete from auth.users where id in ('00000000-0000-0000-0000-0000005e0101', '00000000-0000-0000-0000-0000005e0102')" >/dev/null; }
psql apres -f "$mine"
psql apres -f "$here/bilan_limite_envoi_test.sql" >/dev/null
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Sans la migration : l'ancien comportement revient (les envois qui n'ouvrent rien comptent : refus « rate_limited » au 30e)
clean
if out=$(psql apres -f "$here/bilan_limite_envoi_test.sql" 2>&1); then echo "retour arrière : ancien comportement absent"; exit 1; fi
grep -q "ERROR:  rate_limited" <<<"$out" || { echo "retour arrière : échec inattendu"; echo "$out"; exit 1; }
clean
# Rejouable : le retour arrière une seconde fois ne casse rien, puis la migration repasse avec ses vérifications
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/bilan_limite_envoi_test.sql" >/dev/null
echo "OK : retour arrière de la limite des bilans à la demande"
