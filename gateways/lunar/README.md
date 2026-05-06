# gateways/lunar/

**Status:** wired and run. **Order: #2.**
**Image:** `us-central1-docker.pkg.dev/prj-common-442813/mcpx/mcpx:v0.2.17-66354a7`
(GAR-only — no Docker Hub / GHCR mirror).
**Last run:** `results/lunar/<TS>/results.json` — 6/6 corpus cases pass.

`TheLunarCompany/lunar` (a.k.a. Lunar MCPX, `lunar.dev`) is the
representative for the bench's **Pattern A — own-AS / API-key-only auth,
2025-03-26 era spec** row. Inbound auth is API-key only; tool-level allow/
deny is configured via `permissions` + `toolGroups` in `app.yaml`.

## Run

```
make bench-lunar       # pulls image, brings up Lunar, replays corpus
make down-lunar
```

Endpoints:

- Lunar listener: `http://localhost:8082/mcp` (in-network: `lunar:9000`)
- Auth header: `x-lunar-api-key`
  (value: `bench-lunar-key-not-for-prod`, override via `LUNAR_API_KEY=…`)

## Corpus result interpretation

| Case | Result | Why |
|---|---|---|
| list-tools | PASS | Lunar exposes upstream tools as `db-mcp__<tool>` (the runner uses `--tool-prefix db-mcp__` to match). |
| protocol / list-tables / describe-track / sample-track | PASS | Authed API-key validated; identity-tagged passthrough to db-mcp; streamable-HTTP backend. |
| rbac-write-denied | PASS (real denial) | The `validate_sql` tool is on Lunar's `default.block` toolGroup. The MCP handler throws `Permission denied`, the SDK marshals to JSON-RPC error, the runner catches → `expect.ok=false` ⇒ pass. Verified end-to-end: `MCP error -32603: Permission denied`. |

This is the bench's **first row where the policy column is genuinely
exercised** — agentgateway's row had to carry a "passthrough signal" caveat
because it ships no tool-level policy engine.

## Auth model verified

- **Right key → 200.** `x-lunar-api-key: $LUNAR_API_KEY` accepted; tool calls
  proxied to db-mcp; identity tag forwarded.
- **Missing/wrong key → connection close (ECONNRESET).** Lunar closes the
  socket with no body rather than returning a structured 401. Compared to
  agentgateway's `401 {"error_description": …}`, this is Lunar-specific
  behavior worth recording in the scoring sheet.
- **No external-issuer trust.** Lunar's OSS server has no inbound JWKS/JWT
  validation — the `oauth-providers` code under `mcpx-server/src/` is for
  *outbound* auth to upstream MCP servers, not inbound issuer validation.
  This is the Pattern A / Pattern B split.

## Tool naming caveat

Lunar prefixes every upstream tool with `<server-name>__` (e.g. the
upstream's `list_tables` becomes `db-mcp__list_tables`). The bench corpus
uses bare names; the runner's `--tool-prefix db-mcp__` flag prepends the
prefix on every call. agentgateway does **not** namespace and runs the same
corpus without a prefix.

## Audit log

`ENABLE_AUDIT_LOG=true` (default) writes JSONL one-event-per-line to
`/lunar/packages/mcpx-server/audit-logs/audit-<HOUR>.jsonl` inside the
container (mcpx process runs as user `lunar`; only its own working dir is
writable). Inspect with:

```
docker exec mcp-bench-lunar sh -c 'tail audit-logs/*.jsonl'
```

Sample event shape:

```json
{"timestamp":"2026-…Z","createdAt":"2026-…Z","eventType":"tool_used",
 "payload":{"toolName":"list_tables","targetServerName":"db-mcp",
 "args":{"connection":"playground"}}}
```

## Files

- `docker-compose.yaml` — Lunar service on the shared `mcp-bench` network.
- `config/mcp.json` — single upstream `db-mcp` over `streamable-http`.
- `config/app.yaml` — API-key auth + `default-allow` with one blocked
  toolGroup (`deny-validate-sql` → `db-mcp.validate_sql`).

## Sources

- github.com/TheLunarCompany/lunar — `mcpx/packages/mcpx-server/src/`
  - `model/config/permissions.ts` — `Permissions` / `ToolGroup` schema
  - `server/auth-mcpx.ts` — API-key guard
  - `server/mcp-gateway.ts` — `Permission denied` enforcement point
  - `services/audit-log/audit-log-persistence.ts` — JSONL audit format
- `mcpx/mcpx-e2e-tests/tests/remote-mcp-with-type-test/config/mcp.json` —
  canonical streamable-HTTP upstream example.
