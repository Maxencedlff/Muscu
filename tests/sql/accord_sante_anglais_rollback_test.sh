#!/usr/bin/env bash
# Retour arrière de la version anglaise de l'accord daté des bilans
# (supabase/rollback/20261203070000_accord_sante_anglais_down.sql) : sur une base avec des comptes (coach K, élèves F
# et E qui ont donné l'accord au texte français, version 1), la migration puis son usage (E réaccepte au texte
# anglais, version 2 ; version 3 refusée), puis le retour arrière rendent un pg_dump COMPLET (schéma, droits, données)
# identique à la base où la migration n'a jamais été appliquée : l'accord anglais de E est ramené à 1 (date
# alignée des deux côtés pour comparer). Ensuite l'ancienne règle est de retour (2 refusée), et la migration repasse
# avec ses vérifications. Postgres local jetable, rien n'est envoyé au projet Supabase.
# Lancer : bash tests/sql/accord_sante_anglais_rollback_test.sh   (Postgres 15+, comme tests/sql/run.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mine="$root/supabase/migrations/20261203070000_accord_sante_anglais.sql"
down="$root/supabase/rollback/20261203070000_accord_sante_anglais_down.sql"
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
# Comptes factices : K coach de F et E ; un bilan envoyé aux deux ; accord au texte français (1) donné par les deux
psql avant >/dev/null <<'SQL'
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000af001'), ('00000000-0000-0000-0000-0000000af002'), ('00000000-0000-0000-0000-0000000af003');
insert into public.user_profiles (user_id, username, avatar_emoji, coach_at) values
  ('00000000-0000-0000-0000-0000000af001', 'rsa.coach', '🦊', now()), ('00000000-0000-0000-0000-0000000af002', 'rsa.f', '🦊', null),
  ('00000000-0000-0000-0000-0000000af003', 'rsa.e', '🦊', null);
insert into public.coach_links (student_id, coach_id) values
  ('00000000-0000-0000-0000-0000000af002', '00000000-0000-0000-0000-0000000af001'), ('00000000-0000-0000-0000-0000000af003', '00000000-0000-0000-0000-0000000af001');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000af001', false);
select public.coach_template_save(null, 'Hebdo', '[{"key": "sleep", "kind": "sleep", "label": "Sommeil", "type": "scale", "required": false, "scale": 5, "lo": "Mal", "hi": "Très bien"}]');
select public.coach_checkin_send_now((select id from public.coach_checkin_templates), array['00000000-0000-0000-0000-0000000af002'::uuid, '00000000-0000-0000-0000-0000000af003'::uuid]);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000af002', false);
select public.student_checkin_consent(true, 1);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000af003', false);
select public.student_checkin_consent(true, 1);
SQL
command psql -X -q -h "$tmp" -p "$port" -U postgres -d postgres -c "create database apres template avant"
psql apres -f "$mine"
psql apres >/dev/null <<'SQL'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000af003', false);
select public.student_checkin_consent(true, 2);
do $$ begin
  begin perform public.student_checkin_consent(true, 3); raise 'version 3 acceptée';
  exception when others then if sqlerrm <> 'invalid_version' then raise; end if; end;
  if (select version from public.checkin_health_consents where student_id = '00000000-0000-0000-0000-0000000af003') <> 2 then raise 'accord anglais absent'; end if;
end $$;
SQL
psql apres -f "$down" 2>&1 | { grep -v 'transaction in progress' || true; }
psql apres >/dev/null <<'SQL'
do $$ begin
  if exists (select 1 from public.checkin_health_consents where version <> 1) then raise 'accord anglais pas ramené à 1'; end if;
  if to_regprocedure('private.checkin_health_versions()') is not null then raise 'checkin_health_versions restée'; end if;
end $$;
SQL
# Date de l'accord réaccepté par E alignée des deux côtés : le reste doit être identique à l'octet près
for db in avant apres; do psql $db -c "update public.checkin_health_consents set consented_at = '2026-12-02 10:00:00+00'"; done
diff <(dump avant) <(dump apres) > "$tmp/diff" || { echo "retour arrière : base différente"; head -60 "$tmp/diff"; exit 1; }
# Ancienne règle de retour : seule la version 1, l'accord ramené à 1 compte encore
psql apres >/dev/null <<'SQL'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000af003', false);
do $$ begin
  if not (public.student_checkins() -> 'health' ->> 'consented')::boolean then raise 'accord ramené à 1 pas compté'; end if;
  begin perform public.student_checkin_consent(true, 2); raise 'version 2 acceptée après le retour arrière';
  exception when others then if sqlerrm <> 'invalid_version' then raise; end if; end;
end $$;
SQL
# Rejouable : la migration repasse, ses vérifications aussi
psql apres -f "$mine"
psql apres -f "$here/accord_sante_anglais_test.sql" >/dev/null
echo "OK : retour arrière de la version anglaise de l'accord des bilans (schéma, droits et données d'avant, accord anglais ramené à 1)"
