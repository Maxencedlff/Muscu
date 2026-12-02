#!/usr/bin/env bash
# Retours arrière des trois migrations des coachs du 04/12 (docs/COACHS_V2.md) : vérification des coachs
# (20261204010000), annuaire (20261204020000), passage coach / pratiquant (20261204030000). Après toutes les migrations
# et leurs tests (des lignes dans chaque table), les retours arrière dans l'ordre inverse rendent un schéma identique
# (pg_dump --schema-only) à celui où elles n'ont jamais été appliquées ; puis chacun seul (le dernier appliqué) ; enfin
# tout repasse, tests compris. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/coachs_v2_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
names=(20261204010000_verification_coachs 20261204020000_annuaire_coachs 20261204030000_passage_coach)
tests=(verification_coachs_test.sql annuaire_coachs_test.sql passage_coach_test.sql)
bin=$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")
tmp=$(mktemp -d)
port=$(( 20000 + RANDOM % 20000 ))
cleanup() { "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"$bin/initdb" -D "$tmp/data" -U postgres -A trust --locale=C.UTF-8 -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$tmp/data" -o "-p $port -k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
psql() { db=$1; shift; command psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" -p "$port" -U postgres -d "$db" "$@"; }
dump() { "$bin/pg_dump" -h "$tmp" -p "$port" -U postgres --schema-only --no-owner "$1" | grep -v -e '^--' -e '^$' -e '^\\'; }
mine() { for n in "${names[@]}"; do [ "$1" = "$root/supabase/migrations/$n.sql" ] && return 0; done; return 1; }
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database avant"
psql avant -f "$here/supabase_stub.sql" >/dev/null
for m in "$root"/supabase/migrations/*.sql; do mine "$m" || psql avant -f "$m" >/dev/null; done

# 1. Les trois, avec des lignes (leurs tests laissent des lignes d'adieu, de journal et d'annuaire avant le ménage),
#    puis les trois retours arrière dans l'ordre inverse
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
for n in "${names[@]}"; do psql apres -f "$root/supabase/migrations/$n.sql" >/dev/null; done
psql apres -c "insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c2a01');
  insert into private.admins (user_id) values ('00000000-0000-0000-0000-0000000c2a01');
  insert into public.coach_farewells (student_id, coach_name, cover_until) values ('00000000-0000-0000-0000-0000000c2a01', 'x', now());
  insert into private.social_rate (user_id, action) values ('00000000-0000-0000-0000-0000000c2a01', 'coach_join_ask');" >/dev/null
for t in "${tests[@]}"; do psql apres -f "$here/$t" >/dev/null; done
for (( i=${#names[@]}-1; i>=0; i-- )); do psql apres -f "$root/supabase/rollback/${names[$i]}_down.sql" >/dev/null; done
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retours arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
[ "$(psql apres -tAc "select count(*) from private.social_rate where action in ('admin_decide', 'coach_directory', 'coach_dir_search', 'coach_join_ask')")" = 0 ] \
  || { echo "retours arrière : lignes du journal des limites restées"; exit 1; }

# 2. Chacun seul, quand il est le dernier appliqué : schéma de la base d'avant lui
for (( k=0; k<${#names[@]}; k++ )); do
  command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "drop database if exists seul" -c "create database seul template avant"
  for (( j=0; j<k; j++ )); do psql seul -f "$root/supabase/migrations/${names[$j]}.sql" >/dev/null; done
  dump seul > "$tmp/ref"
  psql seul -f "$root/supabase/migrations/${names[$k]}.sql" >/dev/null
  psql seul -f "$root/supabase/rollback/${names[$k]}_down.sql" >/dev/null
  diff "$tmp/ref" <(dump seul) > "$tmp/diff" || { echo "retour arrière de ${names[$k]} : schéma différent"; cat "$tmp/diff"; exit 1; }
done

# 3. Rejouable : tout repasse, tests compris
for n in "${names[@]}"; do psql apres -f "$root/supabase/migrations/$n.sql" >/dev/null; done
for t in "${tests[@]}"; do psql apres -f "$here/$t" >/dev/null; done
echo "OK : retours arrière des coachs (vérification, annuaire, passage)"
