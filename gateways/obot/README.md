# gateways/obot/

**Status:** wired and run. **Order: #3.**
**Image:** `ghcr.io/obot-platform/obot:v0.20.3` (helm chart from in-tree
`obot-platform/obot` `chart/`; no published helm repo).
**Last run:** `results/obot/<TS>/results.json` — 5/6 corpus cases pass.

`github.com/obot-platform/obot` — K8s-only OSS MCP control plane. The most
operationally heavyweight of the three benched gateways (kind + helm vs the
docker-compose stacks for agentgateway and Lunar) but the richest audit
surface. Pattern A (own-AS) — Obot mints its own API keys; no native
external-issuer (JWKS) trust.

## Run

```
make bench-obot      # creates kind cluster, helm-installs Obot, registers db-mcp,
                     # mints API key, replays corpus
make down-obot       # tears down kind cluster + port-forward
```

Endpoints (after `up.sh`):

- Obot API: `http://localhost:8084/api/...` (in-cluster: `obot-obot.obot.svc:80`)
- MCP gateway: `http://localhost:8084/mcp-connect/<MCP_ID>`
  — `MCP_ID` is dynamic; `up.sh` writes it to
  `gateways/obot/.obot-state/mcp-url` for the bench target to pick up.
- Auth header: `Authorization: Bearer ok1-<userID>-<keyID>-<secret>`
  — token written to `.obot-state/token`.

## Corpus result interpretation

| Case | Result | Why |
|---|---|---|
| list-tools / protocol / list-tables / describe-track / sample-track | PASS | Authed API key validated; nanobot proxies streamable-HTTP through to db-mcp; tool names pass through unchanged (no `<server>__` prefix like Lunar). |
| rbac-write-denied | FAIL (signal) | A plain `MCPServer` resource has **no per-tool allow/deny**. To gate `validate_sql` with destructive args you'd need to wrap db-mcp in a `composite` runtime and use `ToolOverride` — that changes the comparison shape. Recording the "no per-tool policy on plain remote upstream" finding is itself the signal. |

Latencies are higher than the docker-compose stacks (p95 ~400ms vs Lunar's
17ms / agentgateway's 14ms). That's the K8s + nanobot-as-proxy overhead.

## Auth model verified

- **No token → 401** with `WWW-Authenticate: Bearer error="invalid_token",
  resource_metadata="…/.well-known/oauth-protected-resource/"` (MCP
  2025-06-18 protected-resource discovery is advertised).
- **Right token → 200**, identity propagates to the upstream and lands in
  the audit log (`apiKey`, `userID`, `client.name="mcp-gateway-bench"`).
- **`OBOT_SERVER_ENABLE_AUTHENTICATION=false` does NOT disable
  `/mcp-connect/*` auth.** Even in dev/no-auth mode, nanobot validates every
  request via Obot's `/api/api-keys/auth` webhook; tokens must follow the
  `ok1-<userID>-<keyID>-<secret>` format. We mint one programmatically
  during `up.sh`. Source: `pkg/gateway/server/apikey.go` →
  `strings.HasPrefix(bearer, "ok1-")`.

## Audit log

Per-tool events at `GET /api/mcp-audit-logs` (admin/auditor scope; "nobody"
satisfies it in no-auth mode). Sample event shape:

```json
{"id":11, "createdAt":"…Z",
 "userID":"1", "apiKey":"ok1-1-2-JOZ9",
 "mcpID":"ms1gvcff", "mcpServerDisplayName":"db-mcp",
 "client":{"name":"mcp-gateway-bench","version":"0.0.1"},
 "clientIP":"127.0.0.1",
 "callType":"tools/call", "callIdentifier":"validate_sql",
 "responseStatus":200, "processingTimeMs":17,
 "sessionID":"…", "requestID":"6", "userAgent":"Bun/1.2.21"}
```

**Most comprehensive audit of the three gateways** — the only one capturing
client name, response status code, and request/session IDs.

## Setup gotchas

- **kind required.** `brew install kind`. helm + kubectl assumed present.
- **Embedded DB.** `dev.useEmbeddedDb: true` in `values-bench.yaml`. Marked
  "for development/testing only" in the chart — fine for the bench, not for
  prod.
- **Auth bypass even in `noauth` mode.** See above. The `up.sh` script
  mints an API key after registration.
- **NetworkPolicy in `obot-mcp` blocks RFC1918 egress** (the chart's
  `mcp-egress-restrictions`). Without a supplemental policy, nanobot can't
  reach upstream services in sibling namespaces. `manifests/db-mcp.yaml`
  ships an additive `allow-mcp-to-bench` policy that opens just the
  `obot-mcp → bench:8080` hop. Real-world deployments would need the same
  exception per upstream namespace.
- **Resource names.** Helm release `obot` produces `obot-obot` deployment
  and `obot-obot` service. The bench scripts use those names verbatim.
- **Readiness probe on db-mcp must be TCP, not HTTP.** `GET /mcp` returns
  406 (MCP transport rejects non-POST). The Deployment uses a TCP probe.

## Files

- `up.sh` / `down.sh` — orchestrate kind + helm + port-forward + register
- `manifests/db-mcp.yaml` — db-mcp Deployment + Service + supplemental
  NetworkPolicy
- `values-bench.yaml` — minimal helm values (embedded DB, auth disabled at
  the global level, ClusterIP service)
- `.obot-state/` — gitignored runtime artifacts (mcp-url, token, port-forward.pid)

## Sources

- github.com/obot-platform/obot, branch `v0.20.3`
  - `chart/` — helm chart
  - `pkg/api/handlers/mcpgateway/handler.go` — `/mcp-connect/<id>` proxy
  - `pkg/mcp/kubernetes.go` — sets `NANOBOT_RUN_APIKEY_AUTH_WEBHOOK_URL`
  - `pkg/gateway/server/apikey.go` — API-key auth handler ("invalid API key
    format")
  - `pkg/gateway/client/apikey.go` — `ok1-<u>-<k>-<s>` format + ParseAPIKey
  - `pkg/api/authn/noauth.go` — anonymous → `nobody/Owner` in dev mode
  - `apiclient/types/mcpauditlog.go` — audit record schema
  - `apiclient/types/accesscontrolrule.go` — server-scoped RBAC (no per-tool)
