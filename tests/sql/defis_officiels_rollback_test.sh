#!/usr/bin/env bash
# Retours arrière du défi du mois (supabase/rollback/20261205020000_defis_officiels_2027_down.sql puis
# 20261205010000_defis_officiels_down.sql) : après toutes les migrations et des participations, les deux retours arrière
# rendent un schéma ET des données identiques (pg_dump complet) à la base où les migrations n'ont jamais été appliquées ;
# rejouables ; puis les migrations repassent et leurs vérifications aussi. Postgres local jetable, rien n'est envoyé au
# projet Supabase.
# Lancer : bash tests/sql/defis_officiels_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
schema="$root/supabase/migrations/20261205010000_defis_officiels.sql"
content="$root/supabase/migrations/20261205020000_defis_officiels_2027.sql"
down_schema="$root/supabase/rollback/20261205010000_defis_officiels_down.sql"
down_content="$root/supabase/rollback/20261205020000_defis_officiels_2027_down.sql"
bin=$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")
tmp=$(mktemp -d)
port=$(( 20000 + RANDOM % 20000 ))
cleanup() { "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"$bin/initdb" -D "$tmp/data" -U postgres -A trust --locale=C.UTF-8 -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$tmp/data" -o "-p $port -k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
psql() { db=$1; shift; command psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" -p "$port" -U postgres -d "$db" "$@"; }
# Le compteur de private.social_rate avance avec les limites comptées : seule différence admise (pas une donnée)
dump() { "$bin/pg_dump" -h "$tmp" -p "$port" -U postgres --no-owner "$1" | grep -v -e '^--' -e '^$' -e '^\\' -e "setval('private.social_rate_id_seq'"; }
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database avant"
psql avant -f "$here/supabase_stub.sql"
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$schema" ] || [ "$m" = "$content" ] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$schema"
psql apres -f "$content"
# Des participations (une au classement) et une limite comptée : effacées par le retour arrière
psql apres >/dev/null <<'SQL'
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000df001');
insert into public.user_profiles (user_id, username, avatar_emoji, social_at) values ('00000000-0000-0000-0000-0000000df001', 'rb.df', '🦁', now());
select private.defi_mois_join_on('00000000-0000-0000-0000-0000000df001', '2027-01', true, '2027-01-05');
select private.defi_mois_progress_on('00000000-0000-0000-0000-0000000df001', '2027-01', 420, '2027-01-05');
delete from auth.users where id = '00000000-0000-0000-0000-0000000df001';
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000df002');
select private.defi_mois_join_on('00000000-0000-0000-0000-0000000df002', '2027-02', false, '2027-02-01');
SQL
psql apres -f "$down_content"
if [ "$(psql apres -tA -c "select count(*) from public.defis_officiels_participants")" != 0 ]; then echo "participations gardées sans leur défi"; exit 1; fi
psql apres -f "$down_schema"
psql apres -c "delete from auth.users where id = '00000000-0000-0000-0000-0000000df002'"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : base différente"; cat "$tmp/diff"; exit 1; }
# Rejouables, puis les migrations repassent
psql apres -f "$down_content" 2>/dev/null || true
psql apres -f "$down_schema"
psql apres -f "$schema"
psql apres -f "$content"
psql apres -f "$here/defis_officiels_test.sql" >/dev/null
echo "OK : retours arrière du défi du mois"
