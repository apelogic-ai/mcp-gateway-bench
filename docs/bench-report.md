# MCP gateway bench report

**Run date:** 2026-05-05.
**Upstream:** db-mcp v2.14.3, streamable-HTTP transport, Chinook SQLite playground.
**Corpus:** `corpus/baseline.yaml` — 6 cases (1 `tools/list`, 4 read-path
`tools/call`, 1 RBAC denial probe).
**Harness:** `runner/` (TS+Bun, MCP TypeScript SDK).
**Scope:** OSS, self-hostable MCP gateways. Managed-only and closed-source
products are skipped with rationale.

> **Looking for a pick-by-use-case answer?** Read
> [`bench-summary.md`](bench-summary.md) — executive summary, ~250 lines.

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
| **Brutor (brutor.ai)** | **Closed source; trial bundle exists but proprietary license blocks public reproduction.** A license-keyed `brutor-ai-trial/` Docker Compose bundle runs the full platform locally (Rust traffic proxy on :8100 with real MCP proxying, OAuth token injection, virtual MCP servers, MCP-Apps host, capability-level allow/deny, multi-tenant RBAC, audit trail). Verified at code-config level 2026-05-11. Pattern A (API key + `X-Tenant-ID`). Public bench can't include because the trial bundle is non-redistributable. | Brutor publishes a redistributable image (Docker Hub / GHCR), OR the bench adds a "self-hostable trial" scope for closed-source gateways. |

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

## Multi-upstream bench

A second corpus (`corpus/multi.yaml`) registers **two upstreams** behind
each gateway: db-mcp + the programmable fake (`fake-mcp`,
`mcp-gateway-bench/fake-mcp:latest`). The fake's tool surface is shaped
for cross-gateway comparison: a zero-latency `noop` (gateway-overhead
probe), a fixed-200ms `slow`, a 30%-fail `flaky`, a 1MB `fixed_text`
`big`, and 20 synthesized `synth_*` for catalog padding. 24 fake tools +
~41 db-mcp tools = ~65 combined.

### Multiplexing model — the first surprise

| Gateway | Multi-upstream model | Naming when N≥2 |
|---|---|---|
| **agentgateway** | One `mcp` backend with multiple `targets[]`; single `/mcp` endpoint serves the union. | `<target>_<tool>` — single underscore. **Only when N≥2.** Single-target mode passes names through. |
| **Lunar MCPX** | One `mcp.json` with multiple `mcpServers`; single `/mcp` endpoint. | `<server>__<tool>` — double underscore, always. |
| **Obot** | Each MCPServer registers as a distinct `/mcp-connect/<id>` path; **no merging on a plain `remote` runtime**. | passthrough (each endpoint serves one upstream). To merge under one endpoint requires wrapping in a `composite` runtime + `ToolOverride` — different shape, untested here. |

agentgateway's behavior is the subtle one: a single-target config that
worked with bare names breaks the moment a second target is added. The
runner now supports `--server-prefixes "<server>=<prefix>,…"` so the
corpus expresses *logical* server names and each gateway's actual prefix
is configured per-run.

### Multi-upstream results

| Gateway | Pass | p50 | p95 | Run |
|---|---|---|---|---|
| **agentgateway-multi** | **11/12** | 4 ms | 204 ms | 12 cases (1 listing + 4 db + 4 fake + 4 fan-out) |
| **Lunar-multi** | **12/12** | 6 ms | 206 ms | same 12 cases |
| **Obot-multi (db pass)** | **5/6** | 34 ms | 401 ms | baseline.yaml against the db-mcp endpoint |
| **Obot-multi (fake pass)** | **5/5** | 195 ms | 383 ms | fake-only corpus against the fake-mcp endpoint |

Per-case latencies (one representative run each):

| Case | What it probes | agentgateway | Lunar | Obot |
|---|---|---|---|---|
| `list-tools-combined` (or per-server) | catalog merge / listing latency | 13 ms (65 tools) | 26 ms (65 tools) | 34 ms (db) / 26 ms (fake), separate endpoints |
| `fake-noop` (latency=0 upstream) | **gateway overhead floor** | **4 ms** | 5 ms | **22 ms** |
| `fake-slow` (200ms fixed upstream) | passthrough delay correctness | 204 ms | 206 ms | 268 ms |
| `fake-big-1mb` (1MB response body) | streamable-HTTP body framing | **9 ms** | 19 ms | **195 ms** |
| `fake-flaky` (30% rate=0.3 fail) | error surfacing on unreliable upstream | RNG-dependent | RNG-dependent | RNG-dependent |
| `cross-1..4` (alternating db/fake in one session) | session continuity across upstreams | all pass 2–5 ms | all pass 4–6 ms | n/a (separate endpoints) |

### What the numbers say

1. **Gateway overhead is a real cell in the matrix.** Holding the
   upstream at zero-latency (`fake-noop`) gives the cleanest possible
   comparison: agentgateway adds **~4 ms**, Lunar **~5 ms**, Obot **~22 ms**.
   That's a ~5× spread for "what does it cost to put X in front of an
   instant-return upstream?" — and it tracks with deployment shape
   (single container vs container vs K8s + nanobot proxy).

2. **Body framing scales differently.** A 1 MB response goes through
   agentgateway in 9 ms, Lunar in 19 ms, Obot in 195 ms. The Obot result
   isn't proportional to overhead — the K8s networking hop apparently
   handles large bodies with a different cost curve than tiny ones.
   Worth flagging if your tool calls return data, not status.

3. **Stateful-session sessions need rig hygiene.** All three gateways
   propagate the streamable-HTTP `Mcp-Session-Id` model. Re-running the
   bench against a stale upstream produces "Server already initialized"
   on the *upstream's* side because the gateway's prior session is still
   live there. The Makefile's multi-upstream targets now restart the
   upstream + fake containers between runs to avoid this. That's not a
   gateway defect; it's an artifact of the stateful transport.

4. **Cross-upstream session continuity works on agentgateway and
   Lunar.** The `cross-1..4` cases alternate `tools/call` between db-mcp
   and fake-mcp inside one MCP session. Both gateways route correctly.
   This validates that single-endpoint multiplexing handles per-call
   target dispatch within one session, not just per-session.

5. **Obot's multi-upstream isn't really multi-upstream at one endpoint.**
   Each MCPServer is its own `/mcp-connect/<id>` path. The bench runs two
   passes (one per endpoint). To get agentgateway/Lunar-style merged
   catalogs you'd build a `composite` MCPServer and `ToolOverride` the
   sub-tools — a fundamentally different operational shape. For the
   "single-endpoint, many upstreams" question, **Obot is in a different
   category** from the other two.

### Updated recommendations

| If you need… | Pick (multi-upstream context) |
|---|---|
| Lowest gateway overhead with multiple upstreams | **agentgateway** — 4ms p50, single-endpoint multiplexing, lowest body-framing cost |
| Multi-tenant policy across multiple upstreams | **Lunar** — `permissions.toolGroups` scopes to `<server>.<tool>`; cross-server policy is a first-class config |
| Per-upstream isolation as separate endpoints + audit | **Obot** — each upstream is its own MCPServer with its own audit row stream; the operational unit is the MCPServer not the gateway |

---

## Category-wide gaps in OSS MCP gateways

The recommendations above tell you *which* of the three to pick. This
section is different: it's what's missing or weak across **all** of them
— gaps that matter for production but that no OSS option in the field
fully covers today. Each finding is tagged:

- **EMPIRICAL** — observed by running the bench (corpus replay or
  directed probe).
- **INFERRED** — read from the upstream source / docs but not exercised
  here. Cited so you can verify.
- **MIXED** — partly observed, partly read.

The matrix at the end of this section gives a per-gateway scorecard
across all 11 gaps for at-a-glance use.

### Tier 1 — medium-hard, partially solved

These are gaps a small team could close in weeks; each gateway covers
some but none covers all.

#### G1. Multi-upstream multiplexing with consistent naming  *(EMPIRICAL)*

The bench registered two upstreams (db-mcp + fake-mcp) behind each
gateway and inspected the resulting `tools/list`:

| Gateway | Multiplex shape | Naming when N≥2 | Bench probe |
|---|---|---|---|
| agentgateway | one `mcp` backend, multiple `targets[]`, single `/mcp` listener | `<target>_<tool>` (single underscore) **only when N≥2**; single-target = passthrough | listed 65 tools through `localhost:8081/mcp`, observed `db-mcp_protocol`, `fake-mcp_noop`, etc. |
| Lunar MCPX | one `mcp.json` with multiple `mcpServers`, single `/mcp` listener | `<server>__<tool>` (double underscore), **always** | listed 65 tools through `localhost:8082/mcp`, observed `db-mcp__list_tables`, `fake-mcp__noop`, etc. |
| Obot | each MCPServer registers as a distinct `/mcp-connect/<id>` path | passthrough (no merging on `remote` runtime) | registered two MCPServers, got two distinct URLs; ran two passes. |

**The gap.** No gateway shares a naming scheme. agentgateway's "prefix
only when needed" is the most subtle bug-magnet — adding a second
upstream silently changes every tool name. Lunar's always-prefix is
clean but client-visible. Obot doesn't multiplex at all on plain
upstreams; merging requires a `composite` runtime + `ToolOverride`
(different shape, untested here). A "really good" gateway picks one
scheme, documents it, and applies it consistently regardless of N.

#### G2. Pattern A *and* Pattern B auth side by side  *(MIXED)*

| Gateway | Inbound JWT/JWKS (Pattern B) | API key (Pattern A) |
|---|---|---|
| agentgateway | **yes** — `mcpAuthentication.{issuer, audiences, jwks.url}`. Verified end-to-end against Hydra. | no — opaque API keys aren't in the route policy schema. |
| Lunar | no — `oauth-providers/` in source is *outbound* to upstream MCP servers, not inbound issuer validation. (INFERRED from `packages/mcpx-server/src/server/auth-mcpx.ts` — only `AUTH_KEY` validation.) | **yes** — `x-lunar-api-key` header, configurable name. |
| Obot | no — `OBOT_SERVER_ENABLE_AUTHENTICATION=false` doesn't gate `/mcp-connect/*`. (EMPIRICAL: still required `ok1-…` token.) | **yes** — `ok1-<userID>-<keyID>-<secret>`, format hard-coded in `pkg/gateway/server/apikey.go`. |

**The gap.** Every gateway picks a side. None offers both as
first-class with a pluggable identity verifier — yet most real shops
need both: a corporate IdP issues JWTs for human users, opaque keys
for service accounts. A "really good" gateway accepts either via a
small adapter interface and routes the request the same way once
identity is resolved.

#### G3. Tool-level allow/deny per identity  *(EMPIRICAL for tool-level; INFERRED for per-identity)*

The corpus's `rbac-write-denied` case (`validate_sql(sql=DELETE…)`)
probes whether the gateway gates the call.

| Gateway | Result | Mechanism |
|---|---|---|
| agentgateway | **passthrough** (corpus FAIL = "expected failure but call succeeded") | no policy primitive in OSS config schema. |
| Lunar | **denied** (`MCP error -32603: Permission denied`) | `permissions.default.block: [<toolGroup>]`; toolGroup names a `services.<server>.[tools]` list. |
| Obot | **passthrough** (corpus FAIL) | `AccessControlRule.Resource.Type ∈ {mcpServer, mcpServerCatalogEntry, mcpCatalog, selector}` — server-scoped; per-tool requires `composite` runtime + `ToolOverride`. |

**Per-identity** dimension — this we did *not* run. We probed only
one identity per gateway. From source review:

- **Lunar**: `permissions.consumers.<id>.block` and
  `permissions.clientNames.<name>.block` carry per-identity policy.
  Untested; INFERRED from the schema in `model/config/permissions.ts`.
- **Obot**: `AccessControlRule` has subject targeting; untested.
- **agentgateway**: no per-identity tool policy primitive that we found.

**The gap.** Only Lunar has a deny mechanism that fired in the bench.
Per-identity is structurally there in Lunar/Obot but unverified. A
"really good" gateway makes per-identity tool-level policy a
first-class config object (not buried under composite-runtime wrappers
or available only on plain remote upstreams).

#### G4. Per-call audit row with the obvious fields  *(EMPIRICAL)*

The empirical shape of audit events from each gateway:

| Field | agentgateway | Lunar | Obot |
|---|---|---|---|
| timestamp | request log only | `timestamp`, `createdAt` | `createdAt` |
| caller identity | `jwt.sub` in request log | (consumerTag if set) | `userID`, `apiKey` (suffix) |
| client identification (`clientInfo.name/version`) | no | no | **`client.{name,version}`** |
| client IP | request log | no | **`clientIP`** |
| user agent | request log | no | **`userAgent`** |
| tool name | request log only | `payload.toolName` | `callIdentifier` |
| upstream server name | log only | `payload.targetServerName` | `mcpServerDisplayName`, `mcpID` |
| call args | no | **`payload.args`** | no (`requestMutated` flag only) |
| response status | no | no | **`responseStatus`** |
| call latency | no | no | **`processingTimeMs`** |
| session ID | log only | no | **`sessionID`** |
| request ID | log only | no | **`requestID`** |

**The gap.** Lunar captures args (good for debugging) but no timing or
status. Obot captures everything *except* args. agentgateway captures
none of it as structured audit — only request log lines. A "really
good" gateway emits one structured event per call with the union of
both shapes (timing + status + identity + args, with a redaction hook
for sensitive fields). Obot's shape is the closest model; bolting
`args` and `result-summary` onto it gets you to a complete row.

#### G5. Single-container OSS deploy / deployment ergonomics  *(EMPIRICAL)*

Iteration count from "fresh checkout" to "first green corpus run":

| Gateway | Setup | Iterations | Friction |
|---|---|---|---|
| agentgateway | docker-compose, GHCR image | **1** | smooth. Hydra sidecar adds one container. |
| Lunar | docker-compose, **GAR-only** image | 2 | startup race (added explicit readiness wait) + tool-prefix discovery. No Docker Hub / GHCR mirror. |
| Obot | **kind + helm** | **4** | (1) `GET /mcp` 406 → readiness probe must be TCP; (2) helm template wanted bool not string for `OBOT_SERVER_ENABLE_AUTHENTICATION`; (3) NetworkPolicy `obot-mcp/mcp-egress-restrictions` blocks RFC1918 egress; (4) `noauth` mode doesn't bypass `/mcp-connect/*` — must mint `ok1-…` API key. |

**The gap.** No gateway runs as a single command-line operation
without per-product surgery. agentgateway is closest (one compose +
one issuer sidecar). Lunar's GAR-only distribution is a real adoption
ding — `docker pull` works anonymously but it's not where
everyone-else's-stuff lives. Obot's K8s requirement is a category
choice; even within K8s the chart needs ~4 patches/workarounds for a
minimal local dev cluster. A "really good" gateway runs as `docker
run` OR `helm install` interchangeably (same binary, different
packaging) with zero patches required.

### Tier 2 — actually hard, no OSS gateway covers it well

These are the columns the bench could not fill empirically because
the primitive isn't there to test. Each one is real product work
(weeks-to-months) and every OSS option is weak.

#### G6. Argument-level policy integration  *(EMPIRICAL — gap was probed by `rbac-write-denied`)*

The corpus's `rbac-write-denied` case:

```yaml
tool: validate_sql
args:
  sql: "DELETE FROM Track WHERE TrackId = 1"
```

is *intended* as "block destructive SQL" but every gateway evaluated
the request based on the **tool name alone**:

- agentgateway: no policy at all → call passed through (FAIL).
- Lunar: tool-name level deny on `validate_sql` works (PASS), but
  blocks **every** SQL — including SELECT — because the gateway
  cannot see that this particular call is destructive.
- Obot: same (FAIL) on plain remote runtime.

**No gateway in the bench inspects `args.sql` to gate on its
content.** That's argument-level policy, and OSS MCP gateways
universally lack it. From source review:

- agentgateway's policy DSL has `cors`, `mcpAuthentication`,
  `transformations` — no per-call argument predicate.
- Lunar's `permissions.toolGroups` is name-keyed only.
- Obot's `AccessControlRule.Resource.Type` enumerates
  `mcpServer | mcpServerCatalogEntry | mcpCatalog | selector` — no
  `tool` or `args` resource type.

**What "really good" looks like.** A request middleware hook the
gateway calls per-`tools/call`, passing `(method, name, args,
identity, tool-schema, session-history)` and accepting `allow |
deny | mutate(new_args)`. Wired to OPA / Cedar / Casbin externally
so the gateway doesn't embed per-tool logic. The hook fires even
on results (response middleware) for redaction. **None of the
three has this hook today.**

#### G7. Response-side redaction / mutation  *(INFERRED)*

We did not exercise this — the corpus doesn't probe PII-shaped
results. But a source/docs review of all three:

- agentgateway: `policies` block has request-side primitives only
  (`cors`, `mcpAuthentication`, `mcpRequestRewrite`). No
  response-rewrite primitive in the OSS config schema we audited.
- Lunar: `toolExtensions` adds metadata to tool definitions
  (description tweaks); not a response transform. `audit-log` captures
  tool args at request time; nothing on the response path.
- Obot: per-tool audit captures `responseBody`, `responseMutated:
  false` — the schema *names* mutation but the OSS code doesn't
  populate it.

**The gap.** Every response from every upstream reaches the client
unchanged. PII masking, secret scrubbing, structured-data filtering
all need a response-side hook the gateway doesn't have. A "really
good" gateway treats request and response as symmetric: every
response goes through the same transform pipeline, with hooks
identical in shape to the request side.

#### G8. Failure isolation at scale  *(MIXED)*

We have one empirical signal and a lot of unknowns.

**Empirical.** Lunar handled partial-init gracefully when fake-mcp
held stale state — the multi-upstream run logged
`Failed to initiate client component="TargetClients" name="fake-mcp"`
but kept going. Subsequent calls to `db-mcp__*` succeeded;
`fake-mcp__*` returned `Client not found for service: fake-mcp`. So
**one upstream failing to initialize doesn't break the gateway** for
the working upstream. This is a good behavior.

**What we did not test.**
- Kill an upstream **mid-session** (not at boot). Does the gateway
  surface the failure to the client gracefully, or hang?
- Kill an upstream and **restart** it. Does the gateway re-handshake
  or stay broken until the gateway itself restarts?
- Per-upstream **circuit breakers**. Does a chronically failing
  upstream get quarantined to protect tools/list throughput?
- **Retry budgets**. Does the gateway retry on its own? With what
  backoff? Configurable?
- **Catalog degradation**. If an upstream is down, does
  `tools/list` omit its tools or include them with a "currently
  unavailable" annotation?

**Inferred from architecture.** None of the three gateways' configs
expose circuit-breaker, retry-budget, or catalog-degradation knobs
in the schemas we audited. That suggests the answers are likely
"no, nothing, undefined" for each.

**What "really good" looks like.** Per-upstream health, circuit
breakers, configurable retry budgets, and catalog updates that
reflect real-time upstream availability. Standard distributed-systems
hygiene — well-understood, just not done here yet.

#### G9. Streaming, cancellation, progress  *(INFERRED)*

We did not test this. Every corpus tool call is synchronous and
short-lived enough that the bench couldn't probe:

- `notifications/cancelled` propagation — when a client disconnects
  during a 30s tool call, does the gateway cancel the upstream call?
- `notifications/progress` forwarding — for long-running tools that
  emit progress events.
- Connection drop / reconnection — does the gateway preserve
  `Mcp-Session-Id` continuity if a client briefly disconnects?

The fake's `slow` tool (200ms fixed latency) is the closest probe,
and it just blocks server-side — we don't test cancellation. None of
the three gateways advertise these features in their docs/configs we
reviewed.

**The gap.** MCP-as-a-spec supports cancellation and progress;
gateways are silent on it. A "really good" gateway propagates
`notifications/cancelled` upstream when the client disconnects, and
forwards `notifications/progress` downstream as the upstream emits
them. Neither is technically novel; both are subsystems most
implementations skip.

#### G10. Multi-tenant isolation (defended, not tagged)  *(INFERRED)*

We ran each gateway with a single identity. Multi-tenant primitives
on paper:

- **Lunar**: `permissions.consumers.<id>` and `clientNames.<name>`
  are config tags. Same process, same network, same upstream
  connections. Tags drive policy decisions but provide **no kernel
  isolation** — a runaway tool from one tenant can starve another's
  upstream connections, fill the audit log, exhaust memory.
- **Obot**: each MCPServer is a separate K8s Deployment + nanobot
  pod in the `obot-mcp` namespace. **Real network/process isolation**
  via PSA + NetworkPolicy. Strong but **K8s-coupled** — the isolation
  is the K8s namespace, not anything the gateway itself enforces.
- **agentgateway**: nothing tenant-shaped in the config schema.

**The gap.** Only Obot has real isolation, and only because K8s
provides it. A "really good" gateway gives you tenant isolation
without forcing K8s — per-tenant connection pools, rate budgets,
audit-log partitioning, memory caps. None of the three does this in a
non-K8s shape today.

#### G11. Spec drift / protocol-version adapter  *(MIXED)*

**Empirical.** All three gateways accepted our `protocolVersion:
"2025-06-18"` initialize call. Discovery endpoint shapes:

- agentgateway: `GET /.well-known/oauth-protected-resource/mcp` →
  `{resource, authorization_servers, mcp_protocol_version: "2025-06-18", …}`. **Full 2025-06-18 protected-resource discovery.**
- Obot: `WWW-Authenticate: Bearer …, resource_metadata="…/.well-known/oauth-protected-resource/"`
  — points at a discovery endpoint at the upstream. **Partial 2025-06-18.**
- Lunar: no protected-resource discovery endpoint advertised.
  **Pattern A only, no spec-discovery surface.**

**What we did not test.** Connecting a 2025-03-26-only client to a
gateway whose upstreams expect 2025-06-18 (or vice versa). A real
production deployment will mix client and upstream protocol versions
during transition periods.

**Inferred from architecture.** None of the three gateways expose a
`protocol-version-adapter` config — they each speak their current
rev. If a v1 client posts to a v2 upstream, the gateway forwards
verbatim; semantics that the spec changed (auth model, lifecycle
events, content types) become the client's problem.

**The gap.** MCP went from 2025-03-26 → 2025-06-18 in one rev with a
fork on auth. It will move again. A "really good" gateway has an
explicit version adapter that translates between client-rev and
upstream-rev, normalizing differences (auth metadata shape, content
type negotiation, capability flags). None do this; the field has
been small enough so far that everyone just supports their current
rev and forces clients to follow.

### Per-gateway scorecard against all 11 gaps

✓ = covered well · ◐ = partial / requires composite-runtime / doc gap
· ✗ = absent · — = N/A or not assessed by the bench

| Gap | agentgateway | Lunar | Obot |
|---|:---:|:---:|:---:|
| G1. Multi-upstream multiplex + naming | ✓ (single `_`, only @ N≥2) | ✓ (always `__`) | ◐ (separate endpoints; merge needs composite) |
| G2. Pattern A and B side by side | ✗ (B only) | ✗ (A only) | ✗ (A only) |
| G3. Tool-level allow/deny per identity | ✗ (no policy primitive) | ✓ (toolGroups + consumers) | ◐ (server-scoped only on plain remote) |
| G4. Per-call audit (full row) | ✗ (request log only) | ◐ (args yes, no timing/status) | ◐ (everything except args) |
| G5. Single-container deploy ergonomics | ✓ (compose + Hydra sidecar) | ◐ (GAR-only) | ✗ (K8s + 4 patches) |
| G6. Argument-level policy | ✗ | ✗ | ✗ |
| G7. Response-side redaction | ✗ | ✗ | ✗ (schema names it, code doesn't) |
| G8. Failure isolation (circuit/retry/budget) | — / likely ✗ | ◐ (graceful partial-init only) | — / likely ✗ |
| G9. Streaming / cancel / progress | ✗ | ✗ | ✗ |
| G10. Multi-tenant isolation (defended) | ✗ | ✗ (config tags only) | ✓ (via K8s namespace) |
| G11. Spec drift / version adapter | ◐ (advertises 2025-06-18) | ✗ | ◐ (advertises endpoint) |

**Reading the matrix:**

- agentgateway leads on Pattern B + G1 + G5 + G11; weak on policy and
  audit (Tier 1 gaps).
- Lunar leads on Tier 1 (policy, partial audit, multi-upstream) but
  Pattern A only and weak on isolation.
- Obot has the strongest audit row and only-real isolation, but at the
  K8s tax and with the most setup friction.
- **Tier 2 (G6–G9) is empty across all three.** No OSS option covers
  argument-level policy, response redaction, real failure isolation,
  or streaming/cancellation. These are category-wide gaps — picking
  any of these gateways means you'll layer additional infrastructure
  for these.

### Implication for the build-vs-buy question

If you adopt today, expect to layer:

- **A policy engine** (OPA/Cedar) for arg-level and response-side
  decisions. This is the largest gap; it's also well-served by mature
  external tools, so the integration shape is what matters more than
  building it yourself.
- **Failure isolation** at the deployment layer (multiple gateway
  instances behind a load balancer; per-upstream service-mesh policies;
  circuit-breakers in Envoy or similar).
- **Streaming / cancel** support if your tools have long-running
  semantics (build it into the tool layer; gateways won't help).
- **Tenant isolation kernel** (deploy in K8s, use Obot or run multiple
  gateway instances with strict network policies).

If you build, the three biggest "do-it-better" leverage points (per
the build-cost analysis above) are:

1. A symmetric request/response middleware pipeline with OPA hooks
   on both sides — solves G6 and G7 with one architectural choice.
2. Pluggable identity verification with Pattern A and Pattern B
   adapters — solves G2 and gives you a path to OAuth/OIDC variants
   as the spec evolves.
3. A per-upstream isolation kernel (per-upstream connection pool,
   circuit breaker, retry budget) — solves G8 directly and partially
   addresses G10 without forcing K8s.

## Files

- `corpus/baseline.yaml` — single-upstream 6-case corpus
- `corpus/multi.yaml` — multi-upstream 12-case corpus
- `corpus/multi-fake-only.yaml` — fake-only 5-case corpus (used for
  Obot's second pass since its remote upstreams don't share an endpoint)
- `runner/` — TS+Bun test runner
- `fake-mcp/` — programmable upstream
- `gateways/<name>/` — per-gateway profile (compose / helm / scripts)
- `results/<gateway>/<TS>/results.json` — raw run artifacts
- `gateways/<name>/README.md` — long-form per-gateway notes (active and
  skipped)
- `docs/mcp-gateways-comparison.md` / `docs/mcp-gateways-positioning.md` —
  pre-bench desk research that motivated the shortlist
