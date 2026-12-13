#!/usr/bin/env bash
# Branche ink-wrapped.com sur le site par un tunnel Cloudflare géré à distance.
# Se lance depuis la machine qui détient la clé API Cloudflare (Zone, DNS et Tunnel en écriture).
# Idempotent : réutilise la zone, le tunnel et les enregistrements s'ils existent déjà.
set -euo pipefail

DOMAIN=ink-wrapped.com
NAME=ink-wrapped
ACCOUNT=5a4e574db4ec8491bfe998ba4333cb4c
TOKEN_FILE=${CLOUDFLARE_TOKEN_FILE:-$HOME/.config/cloudflare/api-token}
SERVER=${SERVER:-vps-ovh}
LOCAL=http://127.0.0.1:4176

api() { curl -fsS -H "Authorization: Bearer $(tr -d '\n\r ' < "$TOKEN_FILE")" -H 'Content-Type: application/json' "https://api.cloudflare.com/client/v4$1" "${@:2}"; }

# Zone (les enregistrements TXT et CAA venus de Vercel ont été recopiés à la création).
zone=$(api "/zones?name=$DOMAIN" | jq -r '.result[0].id // empty')
[[ $zone ]] || zone=$(api /zones -X POST --data "{\"name\":\"$DOMAIN\",\"account\":{\"id\":\"$ACCOUNT\"},\"type\":\"full\"}" | jq -r .result.id)
echo "zone $zone, serveurs: $(api "/zones/$zone" | jq -r '.result.name_servers | join(" ")')"

# Tunnel et routes.
tunnel=$(api "/accounts/$ACCOUNT/cfd_tunnel?name=$NAME&is_deleted=false" | jq -r '.result[0].id // empty')
[[ $tunnel ]] || tunnel=$(api "/accounts/$ACCOUNT/cfd_tunnel" -X POST --data "{\"name\":\"$NAME\",\"config_src\":\"cloudflare\"}" | jq -r .result.id)
api "/accounts/$ACCOUNT/cfd_tunnel/$tunnel/configurations" -X PUT --data "{\"config\":{\"ingress\":[{\"hostname\":\"$DOMAIN\",\"service\":\"$LOCAL\"},{\"hostname\":\"www.$DOMAIN\",\"service\":\"$LOCAL\"},{\"service\":\"http_status:404\"}]}}" >/dev/null
echo "tunnel $tunnel"

for host in "$DOMAIN" "www.$DOMAIN"; do
  record="{\"type\":\"CNAME\",\"name\":\"$host\",\"content\":\"$tunnel.cfargotunnel.com\",\"proxied\":true,\"ttl\":1}"
  id=$(api "/zones/$zone/dns_records?name=$host" | jq -r '.result[0].id // empty')
  if [[ $id ]]; then api "/zones/$zone/dns_records/$id" -X PUT --data "$record" >/dev/null; else api "/zones/$zone/dns_records" -X POST --data "$record" >/dev/null; fi
  echo "DNS $host -> tunnel"
done

# Jeton du tunnel et service sur le serveur.
api "/accounts/$ACCOUNT/cfd_tunnel/$tunnel/token" | jq -r .result | ssh "$SERVER" 'sudo install -d -m 700 /etc/cloudflared && sudo tee /etc/cloudflared/ink-wrapped.token >/dev/null && sudo chmod 600 /etc/cloudflared/ink-wrapped.token'
scp -q "$(dirname "$0")/ink-wrapped-cf.service" "$SERVER:/tmp/ink-wrapped-cf.service"
ssh "$SERVER" 'sudo install -m 644 /tmp/ink-wrapped-cf.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now ink-wrapped-cf && sudo systemctl restart ink-wrapped-cf'
echo "service ink-wrapped-cf actif sur $SERVER"
# Ensuite : WRAPPED_PUBLIC_ORIGIN=https://ink-wrapped.com dans /etc/ink-wrapped.env, puis redémarrer ink-wrapped.
