#!/usr/bin/env bash
# Retour arrière de la fiche profil de l'élève et du bilan Accueil (supabase/rollback/20261206010000_fiche_eleve_down.sql) : après toutes les migrations, le retour arrière rend un schéma
# identique (pg_dump --schema-only) à celui où la migration n'a jamais été appliquée, puis la migration repasse et ses
# vérifications aussi. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/fiche_eleve_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261206010000_fiche_eleve.sql"
down="$root/supabase/rollback/20261206010000_fiche_eleve_down.sql"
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
psql apres -f "$mine"
# Avec des lignes : un coach, son élève, sa fiche et son bilan Accueil envoyé (le retour arrière les efface)
psql apres -c "insert into auth.users (id) values ('00000000-0000-0000-0000-00000000fb01'), ('00000000-0000-0000-0000-00000000fb02');
  insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
    ('00000000-0000-0000-0000-00000000fb01', 'fib.k', '🦊', now()), ('00000000-0000-0000-0000-00000000fb02', 'fib.s', '🦊', null);
  select private.welcome_seed('00000000-0000-0000-0000-00000000fb01');
  insert into public.coach_links (student_id, coach_id) values ('00000000-0000-0000-0000-00000000fb02', '00000000-0000-0000-0000-00000000fb01');
  insert into public.coach_student_profiles (student_id, coach_id, data, notes)
    values ('00000000-0000-0000-0000-00000000fb02', '00000000-0000-0000-0000-00000000fb01', '{\"goals\": \"Courir\"}', 'note');" >/dev/null
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/fiche_eleve_test.sql" >/dev/null
# Ce qui reste après le retour arrière : le modèle Accueil et le bilan envoyé, comme des bilans ordinaires
psql apres -f "$down"
test "$(command psql -X -At -h "$tmp" -p "$port" -U postgres -d apres -c "select count(*) from public.coach_checkin_requests where student_id = '00000000-0000-0000-0000-00000000fb02'")" = 1
# Le modèle Accueil jamais modifié est retiré (le bilan envoyé garde sa copie)
test "$(command psql -X -At -h "$tmp" -p "$port" -U postgres -d apres -c "select count(*) from public.coach_checkin_templates where coach_id = '00000000-0000-0000-0000-00000000fb01'")" = 0
echo "OK : retour arrière de la fiche profil de l'élève"
