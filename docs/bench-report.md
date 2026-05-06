# MCP gateway bench report

**Run date:** 2026-05-05.
**Upstream:** db-mcp v2.14.3, streamable-HTTP transport, Chinook SQLite playground.
**Corpus:** `corpus/baseline.yaml` — 6 cases (1 `tools/list`, 4 read-path
`tools/call`, 1 RBAC denial probe).
**Harness:** `runner/` (TS+Bun, MCP TypeScript SDK).
**Scope:** OSS, self-hostable MCP gateways. Managed-only and closed-source
products are skipped with rationale.

## Two patterns

The shortlist splits on **MCP authorization spec revision**:

- **Pattern A (2025-03-26 era, "own-AS" / API-key).** Gateway is itself the
  authorization server. Issues opaque keys or implements OAuth flows for a
  hardcoded set of providers. **Lunar, Obot, Bifrost.**
- **Pattern B (2025-06-18 era, external-issuer trust).** Gateway holds no
  user database; validates inbound JWTs against an arbitrary OIDC issuer's
  JWKS. **agentgateway** (only OSS Pattern-B candidate found).

Pattern is the most important comparison cell; everything else (audit shape,
RBAC granularity, latency) is secondary.

## Headline matrix

| | **agentgateway** | **Lunar MCPX** | **Obot** |
|---|---|---|---|
| Pattern | **B** — external JWKS | **A** — API key | **A** — API key (`ok1-…`) |
| OSS image | `ghcr.io/agentgateway/agentgateway:v1.1.0` | `us-central1-docker.pkg.dev/prj-common-442813/mcpx/mcpx:v0.2.17-66354a7` (GAR-only) | `ghcr.io/obot-platform/obot:v0.20.3` |
| Deploy shape | docker-compose | docker-compose | **kind + helm** (no compose) |
| Inbound auth | JWT vs Hydra JWKS | header `x-lunar-api-key` | `Authorization: Bearer ok1-<u>-<k>-<s>` |
| Identity propagation | Passthrough (Bearer forwarded) | Tagged passthrough (`LUNAR_CONSUMER_TAG`) | Audited (apiKey + userID logged) |
| MCP 2025-06-18 discovery | `/.well-known/oauth-protected-resource/mcp` ✓ | — | `/.well-known/oauth-protected-resource/` ✓ |
| Tool naming | passthrough | **prefixes upstream as `<server>__<tool>`** | passthrough |
| Tool-level allow/deny | none | `permissions.toolGroups` (per-tool) | none on plain `remote` runtime; per-tool only via `composite` + `ToolOverride` |
| Auth-fail behavior | `401` JSON `{error: invalid_token, …}` | connection close (ECONNRESET) | `401` JSON + `WWW-Authenticate` |
| Audit log | none built-in | JSONL files (`audit-logs/audit-<HOUR>.jsonl`) | DB-backed, queryable at `GET /api/mcp-audit-logs` |
| Audit fields | n/a | `timestamp, eventType, toolName, targetServerName, args` | `userID, apiKey, mcpID, serverDisplayName, client.{name,version}, clientIP, callType, callIdentifier, responseStatus, processingTimeMs, sessionID, requestID, userAgent` |
| Corpus pass | **5 / 6** | **6 / 6** | **5 / 6** |
| Latency p50 / p95 | **4 ms / 14 ms** | 6 ms / 17 ms | 37 ms / **409 ms** |
| Setup tax | low (Hydra sidecar) | low (single container, GAR pull) | **high** (kind cluster, helm chart, NetworkPolicy carve-out, dynamic API-key minting) |

---

## Methodology

### Corpus (6 cases)

| Case | Kind | Expects | Exercises |
|---|---|---|---|
| `list-tools` | tools/list | minTools ≥ 10 | discovery |
| `protocol` | tools/call `protocol` | ok | tool dispatch + upstream connection |
| `list-tables` | tools/call `list_tables` | ok, contains `Track` | read path |
| `describe-track` | tools/call `describe_table(Track)` | ok, contains `TrackId` | read path |
| `sample-track` | tools/call `sample_table(Track,3)` | ok, contains `TrackId` | read path |
| `rbac-write-denied` | tools/call `validate_sql(DELETE…)` | **fail** | tool-level policy |

The last case is deliberately the inverse of the first five — it must fail.
On a passthrough gateway with no policy engine it succeeds, which the bench
records as a fail (the documented "passthrough signal").

### Pass criteria

`expect.ok: true` requires the call to succeed and pass any `contains` /
`minTools` constraint. `expect.ok: false` requires the call to throw or
return `isError: true`. Both code paths are covered in `executor.ts`.

### What's measured

- Pass/fail per case
- Per-case wall-clock latency (`performance.now()`-based, JSON-encoded ms)
- Aggregate p50 / p95 (nearest-rank, single run — not statistically robust)
- `results/<gateway>/<TS>/results.json` is the canonical artifact

### What's NOT measured

- Throughput, sustained load, concurrent sessions
- Cold-start time
- Memory / CPU footprint
- Multi-tenant isolation
- Deep policy semantics (we ran exactly one deny rule per gateway)

---

## Per-gateway findings

### agentgateway (Pattern B)

**Image:** `ghcr.io/agentgateway/agentgateway:v1.1.0`.
**Listener:** `localhost:8081/mcp` (in-network `agentgateway:3000`).
**Issuer:** Ory Hydra v26.2.0 sidecar, `STRATEGIES_ACCESS_TOKEN=jwt`.

**Result:** 5/6 pass. Per-case latencies (ms): 14, 6, 7, 3, 3, 4. p50=4, p95=14.

**Auth verified end-to-end:**

- No token → `401 unauthorized {"error_description":"JWT token required"}`.
- Hydra-issued JWT → accepted; `aud`, `iss`, signature all checked against
  the JWKS URL configured in the route's `mcpAuthentication` policy.
- Original `Authorization: Bearer …` header forwarded to db-mcp (true
  passthrough — no token minting at the gateway).
- MCP 2025-06-18 protected-resource endpoint
  `/.well-known/oauth-protected-resource/mcp` returns
  `{resource, authorization_servers, mcp_protocol_version: "2025-06-18", …}`.

**Why `rbac-write-denied` fails:** agentgateway provides the auth layer
only. There is no tool-level policy DSL. To gate destructive SQL you would
stack a separate policy gateway (OPA, Kuadrant) — that's a different test
shape than this bench measures.

**Audit:** none built-in. Standard request logs only. To get per-tool
audit you'd need an external sink (envoy access logs, etc.).

**Verdict:** the cleanest auth story of the three; zero policy. Best fit
for "thin edge proxy in front of a policy-aware upstream" deployments.

### Lunar MCPX (Pattern A)

**Image:** `us-central1-docker.pkg.dev/prj-common-442813/mcpx/mcpx:v0.2.17-66354a7`
(GAR-only — no Docker Hub or GHCR mirror).
**Listener:** `localhost:8082/mcp` (in-network `lunar:9000`).

**Result:** 6/6 pass (across two consecutive runs). Per-case latencies
ranged 5–18ms; p50=6, p95=17.

**Auth model:**

- API key on header `x-lunar-api-key` (configurable). Value via `AUTH_KEY`
  env var on the container.
- No external-issuer / JWKS support in the OSS server. The `oauth-providers`
  code path is for **outbound** auth to upstream MCP servers, not inbound.
- Auth-fail behavior is unusual: connection close (ECONNRESET) instead of
  a structured 401. Worth flagging if downstream tooling expects JSON
  errors.

**Tool-level policy works.** With `permissions.default = {_type:
"default-allow", block: ["deny-validate-sql"]}` and a matching `toolGroups`
entry, calling `validate_sql` produces a real `MCP error -32603: Permission
denied` thrown by the gateway's MCP handler — not a "tool not found"
artifact. Verified by direct probe.

**Tool naming gotcha.** Lunar prefixes every upstream tool with
`<server-name>__<tool>` (e.g. `db-mcp__list_tables`). The bench corpus uses
bare names; the runner's `--tool-prefix db-mcp__` flag handles this. Without
the prefix, every `tools/call` returned "Invalid tool name", which
*coincidentally* satisfies the `rbac-write-denied` case for the wrong
reason — a fake pass that we caught and fixed.

**Audit log.** JSONL, one event per line, one file per hour, at
`/lunar/packages/mcpx-server/audit-logs/audit-<ISO-HOUR>.jsonl` inside the
container. Sample event:

```json
{"timestamp":"2026-05-05T21:44:09.890Z","createdAt":"…Z",
 "eventType":"tool_used",
 "payload":{"toolName":"list_tables","targetServerName":"db-mcp",
            "args":{"connection":"playground"}}}
```

Captures arguments (good for debugging) but lacks identity, timing,
response status. Mid-tier audit.

**Verdict:** the only gateway in the bench whose **policy column is
genuinely exercised**. Coarser than fine-grained (no SQL inspection — only
tool-name level), but real and easy to wire.

### Obot (Pattern A)

**Image:** `ghcr.io/obot-platform/obot:v0.20.3` via in-tree Helm chart.
**Listener:** `localhost:8084/mcp-connect/<MCP_ID>` (dynamic path).

**Result:** 5/6 pass. Per-case latencies (ms): 37, 23, 36, 327, 409, 394.
p50=37, p95=409.

**Latency note.** Obot's p95 is ~25× Lunar's. Cause is the architectural
shape: Obot runs each upstream MCP server as a sidecar **nanobot pod** in a
separate `obot-mcp` namespace. Every request hops obot-server → nanobot →
upstream over cluster networking. Acceptable for compliance/audit-shaped
workloads; expensive for hot read paths.

**Auth model — three sharp edges:**

1. **`OBOT_SERVER_ENABLE_AUTHENTICATION=false` does NOT disable
   `/mcp-connect/*`.** Even in dev/no-auth mode, nanobot validates every
   request via Obot's `/api/api-keys/auth` webhook. We have to mint an
   API key after install. Format is rigid:
   `ok1-<userID>-<keyID>-<base64url-secret>`. Source:
   `pkg/gateway/server/apikey.go` — `strings.HasPrefix(bearer, "ok1-")`.
2. **No external-issuer support** for inbound auth. Like Lunar, this is
   Pattern A — Obot is the issuer.
3. **MCP 2025-06-18 discovery is advertised** via `WWW-Authenticate:
   resource_metadata=…/.well-known/oauth-protected-resource/`, but only as
   a hint pointing back at Obot's own auth endpoints. Not external-issuer
   trust.

**No per-tool deny on plain `remote` upstreams.** `AccessControlRule` is
server-scoped (`Resource.Type ∈ {mcpServer, mcpServerCatalogEntry,
mcpCatalog, selector}` — never `tool`). To gate individual tools you wrap
the upstream as a `composite` runtime and use `ToolOverride` to selectively
expose tools. We did not test that path; it changes the comparison shape.
The bench's `rbac-write-denied` therefore fails for the same reason as
agentgateway: nothing to enforce.

**Audit log — best of the three.** `GET /api/mcp-audit-logs` returns rows
with full identity + timing + correlation:

```json
{"id":11, "createdAt":"2026-05-05T23:15:24Z",
 "userID":"1", "apiKey":"ok1-1-2-JOZ9",
 "mcpID":"ms1gvcff", "mcpServerDisplayName":"db-mcp",
 "client":{"name":"mcp-gateway-bench","version":"0.0.1"},
 "clientIP":"127.0.0.1",
 "callType":"tools/call", "callIdentifier":"validate_sql",
 "responseStatus":200, "processingTimeMs":17,
 "sessionID":"…", "requestID":"6", "userAgent":"Bun/1.2.21"}
```

Captures: caller identity (userID, apiKey suffix), client identification
(`mcp-gateway-bench` MCP client name + SDK version), network (clientIP,
userAgent), correlation (sessionID, requestID), outcome (responseStatus,
processingTimeMs). Strictly more than Lunar's audit. Persisted in the
embedded DB; queryable via REST.

**Setup gotchas (each one cost a real iteration):**

- **`GET /mcp` returns 406** (MCP transport rejects non-POST). K8s
  readiness probe must be TCP, not HTTP.
- **NetworkPolicy `obot-mcp/mcp-egress-restrictions`** in Obot's chart
  blocks egress to all RFC1918 ranges. Without a supplemental policy,
  nanobot can't reach upstream services in sibling namespaces. Bench ships
  `allow-mcp-to-bench` as additive.
- **Auth bypass even in noauth mode** — see above.
- **Helm release prefix** — deployment is `obot-obot`, service is
  `obot-obot`. Easy to typo.

**Verdict:** policy weakest, audit strongest. K8s deployment cost is real
and visible in the latency. Best fit for compliance-heavy environments
where richest audit and a real RBAC primitive (even if coarse) matter more
than ms-level latency.

---

## Skipped candidates

Five candidates were considered and dropped, each with a written rationale
in `gateways/<name>/README.md`. Compressed table:

| Gateway | Why skipped | Recheck if… |
|---|---|---|
| **Bifrost** | (a) MCP gateway is OSS-flagged-enterprise — risk of runtime gate. (b) No native inbound JWT/JWKS — only Virtual Keys (`vk_…`). To put OIDC at the edge you stack `oauth2-proxy`, which makes the test measure the sidecar. (c) Older transport semantics — docs name HTTP+SSE but not streamable-HTTP. | Bifrost ships native external-JWKS in OSS, OR we add an "edge sidecar + Bifrost" profile, OR we want a perf-only baseline (Bifrost claims ~11μs at 5k rps). |
| **Portkey OSS** | The OSS `portkeyai/gateway` image is primarily an **LLM router**. The MCP catalog / control plane lives in their **hosted dashboard**; the OSS image has no MCP UI, no OIDC integration, and no policy/audit surface to exercise. Running it would test passthrough behaviour, not the gateway features the bench cares about. | Portkey ships the MCP control plane in OSS without dashboard dependency, OR we add a managed-tier axis to the bench. |
| **Composio** | **Managed connector library, not a self-hostable gateway.** Their value prop is 500+ pre-built connectors hosted for them. There's no OSS image and no way to put your own MCP server behind them. Different category entirely. | Composio releases a self-hostable gateway product, OR we add a "managed connector libraries" axis. |
| **Mint (MintMCP)** | **Closed-source, sales-gated.** No public OSS image; access requires a sales call. Config schema not published — can't pre-write a compose/helm stack and can't reproduce results for readers. | Mint publishes an OSS or freely-downloadable image with documented config, OR we add a "vendor demo" axis where each closed-source vendor produces a row from a shared corpus. |
| **MCP Manager (Usercentrics)** | **Closed-source SaaS** governance/compliance product. No self-hostable distribution; the surface is dashboards + policy authoring, not a reproducible gateway binary. Same shape as Mint. | MCP Manager ships a self-hostable image with documented config, OR a separate "governance SaaS" axis is added. |

---

## Cross-cutting findings

### 1. Pattern A vs Pattern B is real and consequential

agentgateway is the only candidate that natively validates JWTs from an
arbitrary OIDC issuer. Lunar and Obot both *are* the issuer. For an org
with an existing IdP, Pattern A means a second user/credential lifecycle
to maintain; Pattern B means none.

### 2. Policy enforcement is rare in OSS

Of the three gateways, exactly one (Lunar) has a tool-level allow/deny
mechanism that works on a plain remote upstream. Obot has the primitive
but not at tool granularity (only via composite-runtime wrapping).
agentgateway has nothing. If you're shopping for "MCP gateway with
policy," Lunar is the only OSS pick that actually exercises the column.

### 3. Audit is uneven

| Gateway | Built-in per-tool audit | Identity captured | Args captured | Status/timing captured |
|---|---|---|---|---|
| agentgateway | ✗ | n/a | n/a | n/a |
| Lunar | ✓ JSONL | clientName / consumerTag | yes (full args) | no |
| Obot | ✓ DB-backed | full (userID, apiKey, clientName, IP, UA) | no (mutated flags only) | yes (status code + ms) |

Obot is the only one capturing response status and processing time; Lunar
is the only one capturing call args. Neither captures both. agentgateway
relies on whatever the deployer wires up externally.

### 4. Tool naming is not standardized

Lunar prefixes upstream tools with `<server-name>__<tool>`; agentgateway
and Obot pass names through unchanged. A multi-upstream Lunar deployment
needs the prefix to disambiguate; a portable bench corpus has to carry
per-gateway prefix configuration. The runner gained `--tool-prefix` to
handle this.

### 5. MCP spec discovery (2025-06-18 protected-resource metadata)

Both Pattern-B (agentgateway) and the Pattern-A gateway closest to the
modern spec (Obot) advertise `/.well-known/oauth-protected-resource/`.
Lunar does not. This is a useful client-side signal: a gateway that
advertises this endpoint is likely current-spec.

### 6. K8s vs docker-compose is a fork in operational profile

agentgateway and Lunar are single-container, single-host. Obot is K8s-only
— `kind` + `helm` + namespace policies + dynamic resource names. The cost
isn't just initial setup; it's visible in latency (p95 25× the others) and
in the number of moving parts that can break (NetworkPolicy carve-outs,
auth-bypass-doesn't-bypass, dynamic MCP IDs in URL paths).

### 7. Setup gotchas concentrate in one gateway

Iteration count to a green run was: agentgateway 1, Lunar 2 (race + tool
prefix), Obot 4 (readiness probe, helm template, NetworkPolicy, API-key
auth). Operational maturity scales with deployment shape.

---

## Recommendations by use case

| If you need… | Pick |
|---|---|
| **External-IdP trust (your Okta / Azure AD / Auth0 issues the token)** | agentgateway. Only OSS Pattern-B candidate. Pair with whatever IdP you already run. |
| **Tool-level allow/deny without writing your own policy engine** | Lunar. Coarser than ideal (no arg inspection — tool name only) but real. |
| **Compliance-grade audit (who/what/when/from-where/for-how-long)** | Obot. Captures identity + status + timing + correlation IDs. Pay the K8s tax. |
| **Lowest-latency edge proxy** | agentgateway. p95 14ms — the only sub-50ms p95 in the test. Pair with an external policy engine if you need one. |
| **Single-host docker-compose, no K8s** | agentgateway or Lunar. Both work as one-container compose stacks. |
| **No OSS option fits — need turnkey managed product** | Mint, MCP Manager, or Composio (depending on whether you want compliance, governance, or a connector library). All sales-gated; not benched here. |

---

## Files

- `corpus/baseline.yaml` — the 6-case corpus
- `runner/` — TS+Bun test runner
- `gateways/<name>/` — per-gateway profile (compose / helm / scripts)
- `results/<gateway>/<TS>/results.json` — raw run artifacts
- `gateways/<name>/README.md` — long-form per-gateway notes (active and
  skipped)
- `docs/mcp-gateways-comparison.md` / `docs/mcp-gateways-positioning.md` —
  pre-bench desk research that motivated the shortlist
