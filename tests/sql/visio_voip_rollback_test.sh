#!/usr/bin/env bash
# Retour arrière de la visio qui sonne app fermée (push VoIP et CallKit) (supabase/rollback/20261203010000_visio_voip_down.sql) :
# après toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration
# n'a jamais été appliquée, puis la migration repasse et ses vérifications aussi. Postgres local jetable, rien n'est envoyé
# au projet Supabase.
# Lancer : bash tests/sql/visio_voip_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261203010000_visio_voip.sql"
down="$root/supabase/rollback/20261203010000_visio_voip_down.sql"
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
# Seulement les migrations d'avant : celles d'après (20261203020000, comptes de démo, qui étend la même liste d'alertes) se
# démontent avant celle-ci (supabase/rollback/ORDRE.md, du plus récent au plus ancien)
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || [[ "$m" > "$mine" ]] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Un iPhone inscrit, un appel qui sonne (ring en file), un compte de débit : le retour arrière retire tout, le schéma
# revient à l'identique
psql apres -c "insert into auth.users (id) values ('00000000-0000-0000-0000-00000000b601'), ('00000000-0000-0000-0000-00000000b602');
  insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values ('00000000-0000-0000-0000-00000000b602', 'rb.coach', '🦁', now());
  insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-00000000b601', '00000000-0000-0000-0000-00000000b602');
  insert into public.push_voip_devices (token, user_id, env, secret_hash) values (repeat('a', 64), '00000000-0000-0000-0000-00000000b601', 'production', sha256('x'));
  insert into public.visio_calls (student_id, coach_id, kind, state, by_coach) values ('00000000-0000-0000-0000-00000000b601', '00000000-0000-0000-0000-00000000b602', 'instant', 'ringing', true);
  insert into private.social_rate (user_id, action) values ('00000000-0000-0000-0000-00000000b601', 'voip_register');
  do \$\$ begin if (select count(*) from private.voip_outbox) <> 1 then raise 'ring absent'; end if; end \$\$;
  delete from public.coach_links; delete from public.user_profiles where username = 'rb.coach'; delete from auth.users where id::text like '00000000-0000-0000-0000-00000000b6%';"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/visio_voip_test.sql" >/dev/null
echo "OK : retour arrière du push VoIP de la visio"
