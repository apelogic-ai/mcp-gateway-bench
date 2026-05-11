#!/usr/bin/env bash
# Bring up the Obot bench stack:
#   1. kind cluster `mcp-bench-obot`
#   2. db-mcp upstream loaded + deployed in ns `bench`
#   3. Obot helm-installed in ns `obot` (no-auth dev mode, embedded DB)
#   4. port-forward svc/obot:80 → host :8084 (background)
#   5. POST /api/mcp-servers to register db-mcp (alias `db-mcp`)
#   6. write the MCP endpoint URL to .obot-state/mcp-url
#
# Idempotent: re-running on an existing cluster reuses it; the upstream
# image is reloaded only if not already present.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="$HERE/.obot-state"
mkdir -p "$STATE_DIR"

CLUSTER=${CLUSTER:-mcp-bench-obot}
UPSTREAM_IMAGE=${UPSTREAM_IMAGE:-mcp-gateway-bench/upstream:latest}
FAKE_IMAGE=${FAKE_IMAGE:-mcp-gateway-bench/fake-mcp:latest}
OBOT_VERSION=${OBOT_VERSION:-v0.20.3}
OBOT_REPO_DIR=${OBOT_REPO_DIR:-/tmp/obot-bench-${OBOT_VERSION}}
PORT_FORWARD_HOST_PORT=${PORT_FORWARD_HOST_PORT:-8084}
# Set WITH_FAKE=1 to also load + register the fake-mcp upstream (multi run).
WITH_FAKE=${WITH_FAKE:-}

log() { printf '%s\n' "==> $*" >&2; }

# 1. Cluster
if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  log "kind cluster '$CLUSTER' already exists"
else
  log "creating kind cluster '$CLUSTER'"
  kind create cluster --name "$CLUSTER"
fi
kubectl config use-context "kind-$CLUSTER" >/dev/null

# 2. Load upstream image
if docker exec "${CLUSTER}-control-plane" crictl images 2>/dev/null | grep -q "$(echo "$UPSTREAM_IMAGE" | cut -d: -f1)"; then
  log "upstream image already present in cluster"
else
  log "loading $UPSTREAM_IMAGE into kind"
  kind load docker-image "$UPSTREAM_IMAGE" --name "$CLUSTER"
fi

# 3. db-mcp deployment
log "applying db-mcp manifests"
kubectl apply -f "$HERE/manifests/db-mcp.yaml" >&2
kubectl -n bench rollout status deployment/db-mcp --timeout=120s >&2

# 3b. fake-mcp deployment (multi-upstream mode only).
if [ -n "$WITH_FAKE" ]; then
  if docker exec "${CLUSTER}-control-plane" crictl images 2>/dev/null | grep -q "$(echo "$FAKE_IMAGE" | cut -d: -f1)"; then
    log "fake-mcp image already present in cluster"
  else
    log "loading $FAKE_IMAGE into kind"
    kind load docker-image "$FAKE_IMAGE" --name "$CLUSTER" >&2
  fi
  log "applying fake-mcp manifests"
  kubectl apply -f "$HERE/manifests/fake-mcp.yaml" >&2
  kubectl -n bench rollout status deployment/fake-mcp --timeout=120s >&2
fi

# 4. Obot
if [ ! -d "$OBOT_REPO_DIR/.git" ]; then
  log "cloning obot $OBOT_VERSION → $OBOT_REPO_DIR"
  rm -rf "$OBOT_REPO_DIR"
  git clone --depth 1 --branch "$OBOT_VERSION" https://github.com/obot-platform/obot "$OBOT_REPO_DIR" >&2
fi

if helm -n obot status obot >/dev/null 2>&1; then
  log "obot helm release exists; upgrading"
  helm upgrade obot "$OBOT_REPO_DIR/chart" -n obot -f "$HERE/values-bench.yaml" >&2
else
  log "installing obot via helm"
  kubectl create namespace obot >/dev/null 2>&1 || true
  helm install obot "$OBOT_REPO_DIR/chart" -n obot --create-namespace -f "$HERE/values-bench.yaml" >&2
fi

log "waiting for obot rollout"
# Helm release prefix → deployment is named `<release>-obot` (here: obot-obot).
kubectl -n obot rollout status deployment/obot-obot --timeout=300s >&2

# 5. Port-forward
PF_PID_FILE="$STATE_DIR/port-forward.pid"
if [ -f "$PF_PID_FILE" ] && kill -0 "$(cat "$PF_PID_FILE")" 2>/dev/null; then
  log "port-forward already running (pid $(cat "$PF_PID_FILE"))"
else
  log "starting port-forward localhost:$PORT_FORWARD_HOST_PORT → svc/obot-obot:80"
  ( kubectl -n obot port-forward svc/obot-obot "${PORT_FORWARD_HOST_PORT}:80" \
      >"$STATE_DIR/port-forward.log" 2>&1 ) &
  echo $! > "$PF_PID_FILE"
fi

# Wait for the port-forward to start accepting connections.
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null -w '%{http_code}' "http://localhost:${PORT_FORWARD_HOST_PORT}/api/version" 2>/dev/null | grep -qE '^(200|404)$'; then
    break
  fi
  sleep 1
  if [ "$i" = "30" ]; then
    log "obot never became reachable on host :${PORT_FORWARD_HOST_PORT}"
    exit 1
  fi
done

# 6. Register db-mcp upstream and capture the gateway URL.
log "registering db-mcp upstream with Obot"
resp=$(curl -fsS -X POST "http://localhost:${PORT_FORWARD_HOST_PORT}/api/mcp-servers" \
  -H 'content-type: application/json' \
  -d '{
    "manifest": {
      "name": "db-mcp",
      "description": "Chinook db-mcp upstream for the bench",
      "runtime": "remote",
      "remoteConfig": {
        "url": "http://db-mcp.bench.svc.cluster.local:8080/mcp"
      }
    },
    "alias": "db-mcp"
  }')
mcp_id=$(printf '%s' "$resp" | jq -r '.id // empty')
[ -n "$mcp_id" ] || { log "registration failed: $resp"; exit 1; }

mcp_url="http://localhost:${PORT_FORWARD_HOST_PORT}/mcp-connect/${mcp_id}"
printf '%s\n' "$mcp_url" > "$STATE_DIR/mcp-url"
log "db-mcp endpoint: $mcp_url"

# 6b. Register fake-mcp upstream (multi-upstream mode only).
# Obot doesn't multiplex distinct remote MCPServers under one
# /mcp-connect/<id> path — each server gets its own id and URL. The
# multi-upstream bench therefore runs two separate corpus passes.
if [ -n "$WITH_FAKE" ]; then
  log "registering fake-mcp upstream with Obot"
  resp_fake=$(curl -fsS -X POST "http://localhost:${PORT_FORWARD_HOST_PORT}/api/mcp-servers" \
    -H 'content-type: application/json' \
    -d '{
      "manifest": {
        "name": "fake-mcp",
        "description": "Programmable fake upstream for the bench",
        "runtime": "remote",
        "remoteConfig": {
          "url": "http://fake-mcp.bench.svc.cluster.local:8080/mcp"
        }
      },
      "alias": "fake-mcp"
    }')
  fake_id=$(printf '%s' "$resp_fake" | jq -r '.id // empty')
  [ -n "$fake_id" ] || { log "fake-mcp registration failed: $resp_fake"; exit 1; }
  fake_url="http://localhost:${PORT_FORWARD_HOST_PORT}/mcp-connect/${fake_id}"
  printf '%s\n' "$fake_url" > "$STATE_DIR/mcp-url-fake"
  log "fake-mcp endpoint: $fake_url"
fi

# 7. Mint an API key.
# Even in OBOT_SERVER_ENABLE_AUTHENTICATION=false mode, the /mcp-connect/*
# proxy ultimately hits nanobot, which calls back into Obot's
# /api/api-keys/auth webhook to validate the bearer token. The format is
# `ok1-<userID>-<keyID>-<secret>` (see pkg/gateway/client/apikey.go).
# `mcpServerIds:["*"]` makes the key valid for every registered upstream.
log "minting Obot API key"
key_resp=$(curl -fsS -X POST "http://localhost:${PORT_FORWARD_HOST_PORT}/api/api-keys" \
  -H 'content-type: application/json' \
  -d '{"name":"bench","mcpServerIds":["*"],"canAccessSkills":true}')
token=$(printf '%s' "$key_resp" | jq -r '.key // empty')
[ -n "$token" ] || { log "api-key mint failed: $key_resp"; exit 1; }
printf '%s\n' "$token" > "$STATE_DIR/token"

printf '%s\n' "$mcp_url"
