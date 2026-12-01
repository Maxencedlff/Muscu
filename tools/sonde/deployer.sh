#!/usr/bin/env bash
# Déploie mdlf-sonde en production (docs/SURVEILLANCE.md, tools/sonde/README.md).
#   tools/sonde/deployer.sh                 déploiement normal
#   tools/sonde/deployer.sh --essai URL     ajoute provisoirement une 6e cible (essai de l'alerte)
# Jeton : ~/.config/mdlf/cloudflare_workers_token (Workers Scripts Edit + Workers KV Storage Edit),
# jamais affiché. Le KV « mdlf-sonde-etat » est créé au premier passage s'il n'existe pas.
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
JETON_FICHIER="${CF_JETON_FICHIER:-$HOME/.config/mdlf/cloudflare_workers_token}"
COMPTE="$(cat "$HOME/.config/mdlf/cloudflare_account_id")"
[ -r "$JETON_FICHIER" ] || { echo "Jeton absent : $JETON_FICHIER" >&2; exit 1; }
export CLOUDFLARE_API_TOKEN="$(cat "$JETON_FICHIER")" CLOUDFLARE_ACCOUNT_ID="$COMPTE"
API="https://api.cloudflare.com/client/v4/accounts/$COMPTE"
auth=(-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN")

ESSAI=""
if [ "${1:-}" = "--essai" ]; then ESSAI="${2:?URL de la cible d essai}"; fi

# Espace KV : on le retrouve par son titre, sinon on le crée
TITRE="mdlf-sonde-etat"
KV_ID="$(curl -fsS "${auth[@]}" "$API/storage/kv/namespaces?per_page=100" |
  python3 -c 'import json,sys; t=sys.argv[1]; print(next((n["id"] for n in json.load(sys.stdin)["result"] if n["title"]==t), ""))' "$TITRE")"
if [ -z "$KV_ID" ]; then
  KV_ID="$(curl -fsS "${auth[@]}" -H 'Content-Type: application/json' -X POST "$API/storage/kv/namespaces" \
    --data "{\"title\":\"$TITRE\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["id"])')"
  echo "KV $TITRE créé"
fi

# Configuration de déploiement : wrangler.toml du dépôt, avec l'id du KV (qui n'est pas un secret)
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cp "$ICI/worker.js" "$ICI/logique.js" "$ICI/package.json" "$TMP/"
sed "s/A_REMPLIR_APRES_CREATION/$KV_ID/" "$ICI/wrangler.toml" > "$TMP/wrangler.toml"
# Cible d'essai : rangée sous [vars], juste après DESTINATAIRE
if [ -n "$ESSAI" ]; then sed -i "/^DESTINATAIRE = /a CIBLE_ESSAI = \"$ESSAI\"" "$TMP/wrangler.toml"; fi
cd "$TMP" && npx -y wrangler@3 deploy
