#!/usr/bin/env bash
# Retour arrière de l alerte par e-mail à Maxence (supabase/rollback/20261202010000_alerte_mail_down.sql) :
# après toutes les migrations, le retour arrière rend un schéma identique (pg_dump --schema-only) à celui où la migration
# n'a jamais été appliquée, puis la migration repasse et ses vérifications aussi. Postgres local jetable, rien n'est envoyé
# au projet Supabase.
# Lancer : bash tests/sql/alerte_mail_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261202010000_alerte_mail.sql"
down="$root/supabase/rollback/20261202010000_alerte_mail_down.sql"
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
# Le push VoIP (20261203010000) étend l'alerte par e-mail (VoipTopicRefused) : il se démonte avant elle (ORDRE.md) et
# a son propre test de retour arrière ; il reste hors des deux bases ici
voip="$root/supabase/migrations/20261203010000_visio_voip.sql"
# 20261203050000_rgpd_durees.sql s'appuie sur cette migration (alerte PurgeRgpd) et se défait avant elle (ORDRE.md) : hors de la base de comparaison
# Sans l alerte des erreurs en hausse non plus (20261203030000) : elle réécrit les fonctions de celle-ci, et se démonte avant
for m in "$root"/supabase/migrations/*.sql; do [ "$m" = "$mine" ] || [ "$m" = "$voip" ] || [ "$(basename "$m")" = 20261203030000_erreurs_en_hausse.sql ] || [ "$(basename "$m")" = 20261203050000_rgpd_durees.sql ] || psql avant -f "$m"; done
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
# Un e-mail déjà noté du jour : le retour arrière retire le journal, le schéma revient à l'identique
psql apres -c "select public.srv_admin_alert_claim('AlerteEssai')"
psql apres -f "$down"
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : schéma différent"; cat "$tmp/diff"; exit 1; }
# Rejouable : le retour arrière une seconde fois ne casse rien
psql apres -f "$down"
psql apres -f "$mine"
psql apres -f "$here/alerte_mail_test.sql" >/dev/null
echo "OK : retour arrière de l alerte par e-mail"
