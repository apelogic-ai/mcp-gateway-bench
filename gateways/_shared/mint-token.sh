#!/usr/bin/env bash
# Mint a Hydra-issued JWT for the bench runner.
#
# Idempotent: registers a deterministic (client_id, client_secret) pair on
# first run; on subsequent runs the registration step is a no-op (Hydra
# returns 409). Either way the run ends with a fresh JWT printed to stdout
# (and nothing else — no banner — so callers can capture it directly).
#
# Hydra endpoints assumed reachable on localhost (mapped from the
# gateways/_shared/hydra.yaml compose service). Audience matches the
# agentgateway in-network URL so the gateway's `audiences:` check succeeds.

set -euo pipefail

HYDRA_PUBLIC=${HYDRA_PUBLIC:-http://127.0.0.1:4444}
HYDRA_ADMIN=${HYDRA_ADMIN:-http://127.0.0.1:4445}
CLIENT_ID=${CLIENT_ID:-mcp-bench}
CLIENT_SECRET=${CLIENT_SECRET:-bench-secret-not-for-prod}
AUDIENCE=${AUDIENCE:-http://agentgateway:3000/mcp}
SCOPE=${SCOPE:-read:all}

log()  { printf '%s\n' "$*" >&2; }
fail() { log "mint-token: $*"; exit 1; }

command -v curl >/dev/null || fail "curl required"
command -v jq   >/dev/null || fail "jq required"

# Wait for Hydra admin to be ready (ride-along when invoked outside up-hydra).
for i in $(seq 1 30); do
  if curl -fsS "$HYDRA_ADMIN/health/ready" >/dev/null 2>&1; then break; fi
  sleep 1
  if [ "$i" = "30" ]; then fail "hydra admin never became ready at $HYDRA_ADMIN"; fi
done

# Register the client only if it doesn't already exist.
status=$(curl -s -o /dev/null -w '%{http_code}' "$HYDRA_ADMIN/admin/clients/$CLIENT_ID")
if [ "$status" = "404" ]; then
  log "registering client '$CLIENT_ID' (audience=$AUDIENCE scope=$SCOPE)"
  payload=$(jq -n \
    --arg cid "$CLIENT_ID" --arg sec "$CLIENT_SECRET" \
    --arg aud "$AUDIENCE" --arg scope "$SCOPE" '{
      client_id: $cid,
      client_secret: $sec,
      grant_types: ["client_credentials"],
      audience: [$aud],
      scope: $scope,
      token_endpoint_auth_method: "client_secret_post",
      access_token_strategy: "jwt"
    }')
  curl -fsS -X POST "$HYDRA_ADMIN/admin/clients" \
    -H 'content-type: application/json' \
    -d "$payload" >/dev/null
elif [ "$status" != "200" ]; then
  fail "unexpected status from Hydra admin GET /admin/clients/$CLIENT_ID: $status"
fi

# client_credentials → JWT
token=$(curl -fsS -X POST "$HYDRA_PUBLIC/oauth2/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=$CLIENT_ID" \
  -d "client_secret=$CLIENT_SECRET" \
  -d "audience=$AUDIENCE" \
  -d "scope=$SCOPE" | jq -r '.access_token // empty')

[ -n "$token" ] || fail "no access_token in Hydra response"
printf '%s\n' "$token"
