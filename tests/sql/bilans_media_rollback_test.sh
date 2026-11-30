#!/usr/bin/env bash
# Retour arrière de la vidéo et du vocal des bilans (supabase/rollback/20261130020000_bilans_media_down.sql) : après
# toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration n'a
# jamais été appliquée, puis la migration repasse ; il refuse tant qu'il reste un fichier dans le compartiment ; il passe
# aussi après les retours arrière des bilans et des photos de bilan (ses déclencheurs sont partis avec leurs tables), et
# ceux-ci passent avec la migration en place (pas de clé étrangère vers eux). Postgres local jetable, rien n'est envoyé
# au projet Supabase.
# Lancer : bash tests/sql/bilans_media_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261130020000_bilans_media.sql"
down="$root/supabase/rollback/20261130020000_bilans_media_down.sql"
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
for db in apres seul garde; do command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database $db template avant"; done
psql apres -f "$mine"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
psql apres -f "$mine"
psql apres -At -c "select 'public.student_media_prepare(uuid,uuid,text,text,int,text,text)'::regprocedure, 'public.checkin_media'::regclass" > /dev/null
# Un fichier reste dans le compartiment : refusé, rien ne change
psql garde -f "$mine"
psql garde -c "insert into storage.objects (bucket_id, name, metadata) values ('checkin-media', '00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002', '{\"size\": 100}')"
if psql garde -f "$down" >/dev/null 2>&1; then echo "retour arrière passé avec un fichier dans le compartiment"; exit 1; fi
psql garde -At -c "select 'public.checkin_media'::regclass" > /dev/null
# Bilans puis photos de bilan défaits avec la migration en place, puis celle-ci
psql seul -f "$mine"
psql seul -f "$root/supabase/rollback/20261127030000_bilans_accord_majeur_down.sql"
psql seul -f "$root/supabase/rollback/20261125010000_bilans_coach_down.sql"
psql seul -f "$root/supabase/rollback/20261107000000_photos_bilan_down.sql"
psql seul -f "$down"
echo "OK : retour arrière de la vidéo et du vocal des bilans (fichiers joints, compartiment, politiques)"
