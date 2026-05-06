# MCP Gateways and db-mcp Positioning

How the emerging MCP-gateway category (Obot, Portkey, Mint, Composio, Bifrost, Lunar MCPX, …) intersects with db-mcp's roadmap, what we should build, and what we should pointedly *not* build.

**Status**: Working draft
**Author**: Leonid Belyaev + Claude
**Date**: 2026-04-27
**Related**: `enterprise-server-mode.md`, `roadmap-near-term.md`, `data-gateway.md`, `pluggable-gateway-planning.md`

---

## Why this doc

`enterprise-server-mode.md` answers *"how do we make db-mcp deployable as a server?"*. `roadmap-near-term.md` sequences that work into Horizons. Neither directly addresses the new layer that has formed *above* MCP servers in late 2025 and early 2026 — the **MCP gateway** — and what its existence implies for what db-mcp does and doesn't have to build.

The thesis: gateways are real, well-funded, and converging on a stable shape. They handle distribution, auth, and tool-level governance. db-mcp should treat them as the dominant deployment fabric for enterprise users, design to fit cleanly behind any of them, and avoid duplicating their work — while keeping ownership of the things gateways structurally cannot do (semantic layer, identity-to-DB-role mapping, data-level policy).

---

## What an MCP gateway is

A reverse proxy between MCP clients (Claude Desktop, Claude Code, Cursor, agent runtimes) and one or more MCP servers. Common features across vendors:

- **Identity termination** — OAuth 2.1 / OIDC / JWT / API tokens; the gateway authenticates the user once and forwards an identity claim to upstream servers.
- **Tool-level RBAC** — "user / group → server / tool" allow lists, configurable centrally.
- **Audit log** — every request and response captured with request ID, principal, latency, errors.
- **Catalog / registry** — end-user-facing directory of available MCP servers with per-user connection URLs.
- **Filtering / guardrails** — PII redaction, content policies, sometimes secret-scanning at the protocol layer.
- **Transport mediation** — abstract over stdio vs streamable-HTTP MCP transports.

What gateways do *not* do:

- They do not understand the *semantics* of the upstream tool. To a gateway, `run_sql(sql=…)` is opaque — it can throttle the call, redact strings, and audit the principal, but it cannot tell whether the SQL crosses a tenant boundary or returns a column the principal shouldn't see.
- They do not solve credential mapping into downstream systems beyond the MCP server. The gateway gets the user authenticated *to the MCP server*; the MCP server still has to figure out who-talks-to-the-database.
- They do not host the curated knowledge that turns an MCP server into a useful product (the semantic layer, training examples, business rules, metrics).

---

## The vendor landscape

### Side-by-side

| | **Obot** | **Portkey** | **Mint** | **Composio** | **Bifrost** | **Lunar MCPX** |
|---|---|---|---|---|---|---|
| Origin | MCP-native (Acorn / Rancher team) | LLM gateway → MCP added | Compliance-forward MCP gateway | Pre-built integrations library | Performance-niche OSS gateway | OSS AI control plane |
| Hosts MCP servers? | Yes (K8s containers, on-demand) | No | Bring-your-own | Hosts 500+ managed connectors | No | No |
| Catalog / registry | First-class, trust tiers | Lighter | Yes | Connector library is the product | n/a | Yes |
| LLM routing in same product | No | Yes (1,600+ models) | No | n/a | n/a | Yes |
| Latency posture | Not loudly benchmarked | Sub-3ms | Standard | Standard | ~11μs at 5k rps | Standard |
| Compliance posture | Enterprise-positioned, K8s-native | SOC2 / HIPAA / GDPR | SOC2 Type II + SSO + audit | Standard | OSS-first | OSS-first |
| Open source core | Yes | Yes | Mixed | No (managed) | Yes | Yes |
| Funding | $35M seed Sept 2025 | $18M total, $15M A Feb 2026 | n/d | Well-funded | OSS project | OSS project |

### How to read the field

Three groupings emerge:

1. **MCP-native control planes** — Obot, Mint, Lunar MCPX. Bet that MCP is a permanent layer that deserves a dedicated platform with hosting, catalog, audit, and policy. Most aggressive on enterprise features.
2. **GenAI control planes that added MCP** — Portkey. Already governing LLM traffic; bolted on MCP because their existing buyers' next problem is MCP sprawl. Compelling if customer is already a Portkey shop.
3. **Connector libraries / performance niches** — Composio (depth of pre-built connectors), Bifrost (raw speed). Different shape: less control plane, more "just give me a working tool."

Cloudflare AI Gateway and Kong AI Gateway are likely entrants but not present forces yet.

### What this means in practice

- We will not pick a winner. The smart bet is "be deployable behind any of them."
- The **interface contract** is converging fast — streamable-HTTP transport, OAuth 2.1, JWT-forwarded identity, tool-list discovery. Building to that contract is the durable work.
- Enterprise procurement decisions for these gateways will be made by central platform teams, not by the data team that wants db-mcp. Our buyer is downstream of the gateway decision.

---

## How the gateway layer changes db-mcp's equation

The hard split is between things gateways do (offload) and things they cannot do (we own).

### What db-mcp can offload

| Concern | Build in db-mcp? | Why |
|---|---|---|
| User authentication (SSO, OAuth, JWT) | No | Every gateway does this; reinventing it ships worse. |
| TLS termination, rate limits | No | Infrastructure concern. |
| Tool-level RBAC ("Alice may use connection-prod, not connection-finance") | No | Gateways model this natively. |
| End-user catalog UI | No | Obot et al. provide it. |
| Per-tool audit log | Mostly no | Gateway records request/response; db-mcp adds only SQL-specific traces. |

### What stays db-mcp's problem

| Concern | Why the gateway can't fix it |
|---|---|
| Row/column-level data policy | Gateway sees `run_sql(...)`; can't know what the SQL touches. |
| Identity → DB role / credential mapping | Gateway forwards "user=alice"; *something* must translate that into a DB session that enforces what Alice may read. |
| Semantic layer trust (which examples / rules / metrics are visible to which principal) | The semantic layer is db-mcp's product; gateways have no concept of it. |
| Operator vs. consumer surface separation | Gateway can hide a tool, but we must guarantee operator-only tools are *unreachable*, not just *hidden*. |

This split is the spine of every design choice that follows.

---

## Auth posture

Three modes, by deployment shape. Already implicit in `enterprise-server-mode.md`; restated here through the gateway lens.

1. **Local / personal (today's default).** No auth. Stdio under Claude Desktop. User = laptop operator. DB credentials in `.env` for the active connection. This must keep working — it is the on-ramp.

2. **Single-tenant remote (small team, no gateway).** Streamable-HTTP, single API token in a header, one shared DB credential. Useful as a "team self-hosted on a VM" shape. Roughly the Horizon-3 server mode in the existing roadmap.

3. **Multi-tenant behind gateway.** Trust forwarded identity (`X-Forwarded-User`, JWT in `Authorization`) **only when running in a trusted-boundary mode** — explicit config, mTLS to the gateway, or in-cluster only. No login UI, no session store, no token issuance in db-mcp itself.

Code shape: a pluggable `IdentityResolver` with three implementations (`local`, `static_token`, `gateway_forwarded`). Gateway mode reads a configured header and validates the JWT (issuer, audience, expiry) against a JWKS. Nothing more.

---

## Permissions mapping (the part the gateway cannot do)

This is where db-mcp earns its keep. Three honest options, declared per connection rather than chosen globally.

**A. Service account, gateway gates everything.**
- One DB credential per connection, used by all users who can reach that connection.
- Gateway decides "may Alice call this server at all."
- Simplest. Loses everything below the connection boundary. Acceptable for "every analyst can see all data" orgs; broken for anything multi-tenant or PII-sensitive.

**B. Identity → DB role (`SET ROLE` pattern).**
- db-mcp connects via a service account with `BYPASSRLS off` and authority to `SET ROLE`.
- Per request: extract identity → `SET ROLE alice` → run query → `RESET ROLE`.
- DB enforces RLS / column grants natively. db-mcp stays out of the policy business.
- Best fit for Postgres; reasonable for SQL Server; ClickHouse has analogs.
- Requires the DB to actually have roles for end users. Real organizational assumption.

**C. Token exchange / per-user credentials.**
- Gateway exchanges user identity for a DB token (Snowflake OAuth, BigQuery user-delegated creds, Databricks workspace tokens).
- db-mcp uses that token for the request.
- Cleanest model where the DB supports it. Requires real wiring with the identity broker.

The connection config declares which mode applies. Default A; B and C are opt-in. This is mechanically the same thing the OBO brokering item in Horizon 4 of the existing roadmap is about, viewed from the data-source side.

### What this implies for the codebase

Today there is no `user_id` dimension anywhere. The day db-mcp grows multi-tenancy, ExecutionStore + traces + feedback + query-history all need a principal dimension. Worth scoping it now — a `Principal` value object that is `local-user` in mode 1 — so the eventual migration is mechanical.

This belongs in the Horizon 1 specs, alongside `identity-spec.md`. Add a `principal-spec.md` or fold it in.

---

## Operator vs consumer surface separation

A gateway can hide a tool from an MCP `tools/list` response, but a flag-based gate is the wrong primitive. The right primitive is **two registration paths** — the consumer surface and the operator surface, mounted by different code, never sharing a tool registration table.

### Consumer surface (mounted in gateway-deployed mode)

- `run_sql`, `validate_sql`, `get_result`, `export_results`
- `search_tools`, `protocol`, `api_describe_endpoint` (read-only discovery)
- `list_connections` filtered to those the principal may see
- `metrics_list`, `metrics_bindings_list`, `query_list_rules` (read-only semantic layer)

### Operator surface (NOT mounted in gateway-deployed mode)

- `shell` — full vault filesystem access; read AND write
- `vault_*` administrative tools
- Connection lifecycle (`init`, edit credentials, git-init, sync)
- Migration runners
- `metrics_add` / `metrics_remove` / `query_add_rule` (semantic-layer mutation)

### Why "by construction" beats "behind a flag"

A flag is a runtime check. Code that exists and can be reached eventually is reached — through a config bug, header smuggling, a refactor that simplifies the gate, a deploy that flips the flag for debugging. Most production auth-bypass incidents in the wild are flag-based gates that got bypassed; very few are "the code path didn't exist." Specific reasons:

1. **Asymmetric blast radius.** Shell mode in particular can read and write the vault. In multi-tenant deployment the vault is shared mutable state across principals — *stored prompt injection* and *training-data poisoning* become persistent attacks. The cost of two registration paths is ~30 LOC; the cost of one accidental exposure is catastrophic.
2. **Tool enumeration leaks information.** If a tool is registered and merely refused at call time, clients still see it in `tools/list`. Construction-time exclusion means it never appears.
3. **Review surface.** With separate paths, future PRs cannot accidentally route an admin tool to consumer mode — they must actively choose the consumer registration. Flag-based gates require every PR touching tools to reason about the gate's semantics.
4. **Testability.** `assert registered_tools_in_gateway_mode == {…canonical set…}` is one assertion. With a runtime flag you exercise every call path.

The codebase already supports this: `mcp-server/tool_registration.py` has separate `register_*` functions. The split is `register_consumer_tools()` vs `register_operator_tools()` and the server entrypoint picks one based on mode. No new mechanism, just discipline at the registration boundary.

### Why disallow shell mode in gateway mode at all (not just gate write access)

Even read-only shell loses on three counts:

- **Information disclosure beyond the data.** Shell exposes the *strategy* — business rules, training examples, schema annotations, metric definitions, operator notes. Higher-trust IP than query results. Different sensitivity class that the gateway cannot distinguish.
- **Path traversal / command injection surface.** Shell takes free-form string input. Single-tenant local mode tolerates this because the user owns the machine. Multi-tenant raises the bar of correctness to "perfect," forever.
- **Strictly-better alternative exists.** Everything shell does is replaceable by typed tools (`list_examples`, `get_example`, `search_business_rules`, `read_schema_description`, `read_protocol`) that have typed args, are read-only by construction, are per-tenant scopable, and produce auditable lines.

Shell mode is an LLM-ergonomics affordance for trusted operators. The moment "trusted operator" stops being a singleton, it stops earning its keep.

---

## The CLI in a gateway world

The CLI bypasses MCP entirely today. That is correct for local mode and a problem to solve for server mode — but not by killing the CLI. Industry practice is consistent.

### Industry pattern

| Tool | Local | Remote | Auth |
|---|---|---|---|
| `kubectl` | yes | yes | `~/.kube/config` profiles |
| `gh` | no | only | OAuth login |
| `snow` | no | only | OAuth / keypair |
| `databricks` | no | only | profiles |
| `dbt` | core | + cloud | core local; cloud via API token |
| `terraform` | local backend | remote backend | backend-defined |
| `supabase` | local Docker | + cloud project | login + project link |

The dominant shape: **same binary, profiles select where it points.** State on disk shrinks to credentials and a config file. All real state lives server-side in remote mode. db-mcp's `enterprise-server-mode.md` already argues exactly this scope-aware-CLI shape; this section sharpens the gateway dimension.

### Splitting CLI commands by audience

**Operator commands** (`init`, `migrate`, `git-init`, `vault import`, `connection edit`, `business-rule add`, `metrics add`)
- Today: file IO + DB introspection
- Server mode: same, pointed at the server's admin REST endpoint when the active profile is remote
- Audience: platform engineers, often a small group, often run from a single trusted laptop

**Consumer commands** (`ask`, `run`, `validate`, `list examples`, `metrics list`, `status`)
- Today: load vault from disk, call generation/execution code in-process
- Server mode: thin HTTP calls to the server's query API, authenticated as the principal
- Audience: every analyst on the team

### Does CLI go through the MCP gateway?

No, with one caveat. Gateways like Obot and Portkey proxy MCP traffic. They do not know what to do with `POST /api/queries`. Two postures:

1. **CLI calls the server's REST API directly.** Server enforces auth + permissions itself. Gateway is bypassed for CLI traffic. Risk: two trust boundaries (MCP behind gateway; REST in the server itself) that can drift.
2. **CLI implemented as an MCP client through the gateway.** `db-mcp ask "..."` opens an MCP connection through the gateway, calls `run_sql`, renders the result. Auth/audit/permissions ride for free. Loses operator commands (gateway only knows MCP tools, not `init`).

Realistic shape: hybrid.

- Consumer CLI commands → MCP-over-gateway (ride the gateway's auth/audit fabric)
- Operator CLI commands → direct REST to the server's admin endpoint (separate auth scope, often a different identity provider — "platform engineers," not "analysts")

### The single most useful refactor

Make the in-process code reachable through a REST/gRPC API layer that the MCP server *also* calls. Then auth, permissions, identity-to-DB-role mapping, audit, and tenant-scoping all live **once** in the API layer. MCP and CLI become two protocols pointed at the same backend. This is what every mature tool in the table above does: one source of truth for what's allowed, multiple front doors leading to it.

---

## Implications for the existing roadmap

Slot the gateway-aware work into the existing Horizons rather than spawning a parallel track.

### Horizon 1 (Foundations & Specs)

Already includes five specs. Add one:

- **`tool-surface-spec.md`** — defines consumer vs operator tool sets, the registration-path discipline, and the rule that operator tools are never reachable from gateway-mode entrypoints.

Extend `principal` concept into `identity-spec.md` so it covers the gateway-forwarded case (JWT validation, JWKS cache, audience/issuer config) alongside the local case.

### Horizon 2 (Client-side Scope Model)

Already covers scope-aware CLI and AWS-style credential handling. Add:

- A `--via gateway` flag (or profile-level setting) that flips a remote-mode CLI to MCP-over-gateway transport for consumer commands. Operator commands keep going to the admin REST endpoint regardless.
- Document the consumer/operator command split in CLI help.

### Horizon 3 (Server Mode & Local Router)

Already has OIDC resource server + UserContext + audit + RBAC. Re-frame:

- **Auth posture matrix** as a server config: `local`, `static_token`, `gateway_forwarded`. Default `static_token` for self-hosted; `gateway_forwarded` for behind-Obot/Portkey. JWKS validation is the new piece for `gateway_forwarded`.
- **Tool registration split**: consumer-only registration in `gateway_forwarded` mode by construction.
- **Per-connection auth-mode declaration**: A / B / C from the permissions-mapping section. Default A.

### Horizon 4 (Platform Integration)

Already includes OBO brokering. Re-frame:

- OBO brokering is the implementation of mode C (token exchange) for OAuth-capable data sources. Mode B (`SET ROLE`) is its peer for traditional RDBMS — both should ship under one abstraction.
- **Reference deployments**: documented "deploy db-mcp behind Obot," "behind Portkey," and "behind a generic OIDC gateway" cookbooks. Each is a config + a test, not a code change.

---

## What we explicitly are not building

- An MCP gateway of our own. The category is crowded with well-funded incumbents and the value capture is in distribution, not in the proxy itself.
- A user store. Federation is the gateway's job (or the org's IdP).
- A tool-RBAC engine in db-mcp. Same reason.
- A catalog UI for cross-server discovery. Obot et al. own this surface.
- A custom auth protocol. We consume OAuth 2.1 / OIDC / forwarded JWT; we never invent.
- LLM-traffic governance. Portkey's territory; orthogonal to db-mcp's mandate.

---

## Decisions needed

1. **Default auth posture for the v1 server**. Recommendation: `static_token` (single shared API key) for self-hosted single-tenant; `gateway_forwarded` for behind-gateway. No SSO/OIDC server mode in v1 — let the gateway own that.
2. **Per-connection auth mode**. Ship A as the only mode in Horizon 3; B and C in Horizon 4. A is honest about its limits ("everyone with access to this connection sees the same data"); B and C are a real engineering effort tied to OBO brokering.
3. **Reference gateway**. Pick one to integrate against and document end-to-end first. Recommendation: **Obot**, because it is the deepest MCP-native option and matches our enterprise framing. Portkey integration follows; it is mostly the same JWT-forwarded contract.
4. **Operator-vs-consumer split timing**. Land the registration-path split in Horizon 1, even before there is a server. The hygiene cost compounds; the discipline is cheap to add now and expensive later.
5. **CLI transport choice**. Confirm hybrid (consumer = MCP-over-gateway, operator = direct REST). The alternative — all-CLI-via-REST — is simpler in v1 but loses the gateway's audit/policy fabric for consumer queries.

---

## Open questions

1. **JWT validation library** — pick one (PyJWT, Authlib, fastapi-users) and stick to it for both server and CLI. Avoid hand-rolled JWKS caching.
2. **Tool-list dynamism** — gateways may want to filter tools per-principal even within the consumer set ("Alice may run SQL but not export to S3"). Do we honor `X-Allowed-Tools` style hints, or only the gateway's call-time enforcement? Leaning call-time only; we should not duplicate gateway policy.
3. **Audit log overlap** — if the gateway already records every tool call, what does db-mcp's audit add? Recommendation: db-mcp logs the *SQL-specific* trace (query text, result row count, cost estimate, redaction events). Gateway logs the *protocol-level* trace. Correlate via trace ID.
4. **Multiple gateways in front of one db-mcp** — possible in larger orgs (different teams, different gateways). Does anything assume a single gateway identity? Audit framing should be principal-centric, not gateway-centric.
5. **Mode C without OBO** — some teams will want token-exchange before the broker exists. Worth shipping a stopgap where db-mcp accepts a pre-issued data-source token in a header? Probably no — encourages bad patterns. Hold the line on broker-issued tokens.
6. **Catalog metadata contribution** — Obot's catalog wants per-server metadata (name, version, capabilities, trust tier). Do we publish a manifest that gateways can consume, so Obot/Portkey/etc. discover db-mcp consistently? Probably yes; small spec, large UX win.

---

## Summary

The MCP-gateway category is real and converging. db-mcp's strategic posture is "be the best MCP-native data-access server, deployable cleanly behind any gateway." The work that follows from that posture is mostly already in the roadmap — adding gateway-forwarded auth as a first-class posture, splitting consumer vs operator tool surfaces by construction, and articulating per-connection identity-to-DB-role mapping (A/B/C). Two new artifacts: `tool-surface-spec.md` in Horizon 1, and reference-deployment cookbooks in Horizon 4. No new product surface, no competing-with-gateways work.

The clearest single principle: **the gateway is our distribution, not our competitor**. Build to the contract; own the layer it cannot reach.
