#!/usr/bin/env bash
# Retour arrière du contrôle de version des modèles de bilan (supabase/rollback/20261206020000_bilan_modele_version_down.sql) :
# après toutes les migrations, avec un modèle enregistré, le retour arrière rend un pg_dump COMPLET (schéma, droits,
# données) identique à la base où la migration n'a jamais été appliquée, puis la migration repasse et ses
# vérifications aussi. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/bilan_modele_version_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261206020000_bilan_modele_version.sql"
down="$root/supabase/rollback/20261206020000_bilan_modele_version_down.sql"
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
# Un coach et son modèle (identifiants factices), enregistré avant la migration
psql avant >/dev/null <<'SQL'
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000b9d01');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values ('00000000-0000-0000-0000-0000000b9d01', 'rb9.coach', '🦊', now());
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b9d01', false);
select public.coach_template_save(null, 'Hebdo', '[{"key": "weight", "kind": "weight", "label": "Poids", "type": "number", "required": true, "unit": "kg"}]');
SQL
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : base différente"; head -60 "$tmp/diff"; exit 1; }
# Rejouable, puis la migration repasse et ses vérifications aussi
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/bilan_modele_version_test.sql" >/dev/null
echo "OK : retour arrière du contrôle de version des modèles de bilan"
