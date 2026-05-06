#!/usr/bin/env bash
# Tear down the Obot bench stack.
# Stops the port-forward, deletes the helm release, and deletes the kind
# cluster. The cloned obot repo + state dir survive so re-up is fast.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="$HERE/.obot-state"
CLUSTER=${CLUSTER:-mcp-bench-obot}

log() { printf '%s\n' "==> $*" >&2; }

PF_PID_FILE="$STATE_DIR/port-forward.pid"
if [ -f "$PF_PID_FILE" ]; then
  pid=$(cat "$PF_PID_FILE")
  if kill -0 "$pid" 2>/dev/null; then
    log "stopping port-forward (pid $pid)"
    kill "$pid" || true
  fi
  rm -f "$PF_PID_FILE"
fi
rm -f "$STATE_DIR/mcp-url"

if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  log "deleting kind cluster '$CLUSTER'"
  kind delete cluster --name "$CLUSTER"
else
  log "no kind cluster '$CLUSTER' to delete"
fi
