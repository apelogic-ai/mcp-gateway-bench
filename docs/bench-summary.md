# MCP gateway bench — executive summary

**Bench date:** 2026-05-05
**Upstream tested:** db-mcp v2.14.3, Chinook playground, streamable-HTTP
**Detail:** [`bench-report.md`](bench-report.md)

---

## What is MCP and why it matters

The **Model Context Protocol** (MCP) is an open JSON-RPC protocol,
introduced by Anthropic in November 2024, that standardizes how an AI
agent connects to data sources and tools. Before MCP, every agent
product (Claude Desktop, Cursor, Cline, Codex, custom in-house agents)
needed its own integration layer for databases, APIs, file systems, and
internal services. MCP collapses that to one thing: write an *MCP
server* once, and any MCP-aware agent can use it.

**Why this matters for enterprises:**

- **Decoupling.** An organization's database integration (a query tool,
  a schema introspector) can be written once and consumed by Claude
  Code, Cursor, an in-house Vercel-AI-SDK agent, and a Slack bot — no
  per-product adapter.
- **Vendor mobility.** Switching agent vendors no longer requires
  rebuilding integrations. The MCP server stays; the client changes.
- **Reach.** Adopted by Anthropic (Claude Desktop, Claude Code), OpenAI
  (Codex CLI), Microsoft (VS Code, Copilot), Google, Cursor, JetBrains,
  Cline, Windsurf, and ~every serious agent runtime. The protocol is
  the consensus interface, not a single vendor's bet.

The catch: **a protocol is not a product**. MCP says nothing about who
gets to call which tool, who's audited, or how to manage hundreds of MCP
servers across an organization. That's where MCP gateways come in.

## MCP standard evolution

Three spec revisions matter:

| Spec date | What changed | Why it matters |
|---|---|---|
| **2024-11-05** | Initial release. JSON-RPC, stdio + SSE transports, no formal auth. | Agents talk to MCP servers locally over stdio. Fine for desktop tools; useless for shared/enterprise deployments. |
| **2025-03-26** | "Authorization" added as own-AS / API-key model. Streamable-HTTP transport. | Gateways can authenticate inbound calls. Each gateway is its own authorization server, hardcoding OAuth flows for a fixed set of providers. **Lunar, Obot, Bifrost** sit at this revision. |
| **2025-06-18** *(current)* | External-issuer trust. Gateway holds no user database; validates inbound JWTs against an arbitrary OIDC issuer's JWKS. Includes `/.well-known/oauth-protected-resource` discovery. | The shape that maps to how enterprises actually do identity (Okta, Entra, Auth0). **agentgateway** sits at this revision. |

Most of the bench's findings reduce to **Pattern A (2025-03-26 era,
own-AS / API key)** vs **Pattern B (2025-06-18 era, external-issuer
trust)**. Pattern is the most important comparison cell; everything else
(audit shape, RBAC granularity, latency) is secondary.

## Where MCP gateways sit in the agentic enterprise stack

```
┌────────────────────────────────────────────────────────────────┐
│  Agent runtime / client                                        │
│  Claude Code · Cursor · Codex · Cline · in-house               │
└──────────────────────┬─────────────────────────────────────────┘
                       │ MCP (JSON-RPC over stdio or streamable-HTTP)
                       ▼
┌────────────────────────────────────────────────────────────────┐
│  MCP gateway       ◄── this bench is about this tier            │
│  Auth, RBAC, audit, multiplex multiple upstream MCP servers,   │
│  policy enforcement, identity propagation                       │
│  (agentgateway, Lunar, Obot, …)                                │
└──────────────────────┬─────────────────────────────────────────┘
                       │ MCP (forwarded, possibly with injected creds)
                       ▼
┌────────────────────────────────────────────────────────────────┐
│  MCP servers                                                   │
│  db-mcp · GitHub · K8s · AWS · custom in-house servers         │
└──────────────────────┬─────────────────────────────────────────┘
                       │ native protocols (SQL, REST, gRPC, kubectl)
                       ▼
┌────────────────────────────────────────────────────────────────┐
│  Data plane                                                    │
│  Databases · APIs · object stores · ticket systems · K8s API   │
└────────────────────────────────────────────────────────────────┘
```

A separate but adjacent tier — **the LLM gateway** (Portkey, LiteLLM,
Bedrock-style routers) — sits *above* the agent runtime, brokering
calls to LLM providers. It does not move MCP traffic. This is why OSS
Portkey, despite the "AI Gateway" framing, was skipped — **it operates
at a different tier than the bench measures.** The LLM-gateway and
MCP-gateway tiers are converging at some vendors (Portkey hosted, Obot)
but distinct in the OSS landscape.

**Vendor shapes in this stack:**

- **Pure MCP gateway** — sits only in the gateway tier. agentgateway,
  Lunar are this shape. The cleanest comparison subjects.
- **Bundled platform** — agent runtime + gateway + servers + UI, all
  shipped together. Obot (K8s-native) is this shape. The gateway is a
  substrate; the product is the bundle.
- **Connector library** — managed catalog of pre-built MCP servers.
  Composio is this shape. Different category; not a gateway.
- **LLM gateway with MCP feature** — operates at the upper tier,
  optionally touches MCP. Portkey is this shape; the OSS image has no
  MCP gateway code.

The bench compares like-for-like only within the gateway tier. Where
vendors blur tiers (Obot), the bench tests the gateway-shaped behavior
and notes the bundled context separately.

---

## TL;DR

- **Three gateways tested in earnest** out of eight evaluated:
  agentgateway, Lunar MCPX, and Obot. Five skipped with documented
  rationale. Only one — **Lunar** — exercises tool-level policy by
  default.
- **No OSS gateway covers the full picture.** Tier-1 gaps (policy +
  audit + isolation) are split across vendors; Tier-2 gaps
  (argument-level policy, response redaction, streaming/cancellation)
  are *empty across all three*.
- **The right choice is shape-driven, not score-driven.** Pattern A vs B,
  K8s-fluent vs not, policy-first vs identity-first — these split the
  field cleanly. Total corpus pass count is a poor differentiator:
  Lunar 6/6, the other two 5/6.

---

## Headline scorecard

| | **agentgateway** | **Lunar MCPX** | **Obot** |
|---|---|---|---|
| **Pattern** | B (external JWKS) | A (API key) | A (API key) |
| **License / source** | OSS | OSS (GAR pull) | OSS |
| **Deploy shape** | docker-compose | docker-compose | **kind + helm** |
| **Corpus pass** | 5 / 6 | **6 / 6** | 5 / 6 |
| **Latency p50 / p95** | **4 / 14 ms** | 6 / 17 ms | 37 / **409 ms** |
| **Default policy enforcement** | none | **toolGroups (works)** | none |
| **Audit** | request log only | JSONL (no timing) | DB-backed (no args) |
| **Setup tax** | low | low | **high** |

**Reading the row counts:** `5/6` is the documented passthrough signal —
the 6th case (`rbac-write-denied`) only passes when the gateway has a
tool-level policy binding configured. Lunar passes by default because its
config treats `permissions.toolGroups` as a first-class file you author.
The other two *can* pass it, but require additional configuration the
bench did not perform.

---

## Pick by use case

| If your situation is… | Pick | Why |
|---|---|---|
| **OSS-required; you already have an OIDC IdP; you control the upstream MCP servers** | **agentgateway** | Cleanest Pattern B implementation. Verifies external JWTs against arbitrary JWKS. Lowest setup tax. Weak on policy/audit — fine if those live elsewhere in your stack. |
| **OSS-required; want tool-level deny out of the box; identity model is "consumers with API keys"** | **Lunar MCPX** | The only entry where the policy column actually fires by default. JSONL audit. Single container. Pattern A only. |
| **K8s-native shop; need real multi-tenant isolation; want a managed-feeling product on OSS** | **Obot** | Obot's audit row is the richest of the four. K8s namespace is the only real isolation in the bench. Setup tax is the highest — kind + helm + NetworkPolicy + dynamic API-key minting. |
| **Already running an LLM gateway and want MCP as an incremental feature** | Portkey **hosted** (not OSS) | OSS Portkey is an LLM router; its MCP-gateway product is dashboard-only. Out of bench scope. |
| **Need pure performance, no enterprise concerns** | Bifrost (untested) | Skipped — claims ~11μs at 5k rps, but no native external JWKS and the MCP gateway feature is enterprise-tier. Worth re-evaluating if you're latency-bound. |

---

## What we learned about the category

The bench surfaces an **11-gap taxonomy** (G1–G11 in `bench-report.md`,
section "Per-gateway scorecard"). The pattern across all four gateways:

**Tier 1 — split across vendors, not solved by anyone.** Multi-upstream
naming (G1) is fine everywhere. Tool-level policy (G3), per-call audit
with full context (G4), and multi-tenant isolation (G10) each have one
or two ✓ marks but no gateway hits all three. Pick the vendor whose
strong cells match your priorities.

**Tier 2 — empty across the board.**

- **G6 — argument-level policy** ("allow `run_sql` but only for
  SELECTs"). No gateway has this primitive. The closest you can do
  today is wrap the upstream MCP server with a custom MCP that does the
  filtering itself.
- **G7 — response-side redaction** for MCP traffic. Obot names
  redaction in the schema but the code doesn't implement it.
- **G9 — streaming, cancellation, progress.** MCP-as-a-spec supports
  these; no OSS gateway propagates them end-to-end.

**Operational note: all four gateways share the same Pattern A vs B
dilemma.** Pattern A (own-AS / API key) is simpler to deploy but means
the gateway *is* your authentication boundary. Pattern B (external JWKS)
keeps the gateway out of the user-database business but assumes a
working OIDC IdP.

---

## What was skipped and why

| Vendor | Why skipped | Could change if… |
|---|---|---|
| **Bifrost** | No native external JWKS; MCP gateway flagged enterprise-tier. | Bifrost adds OSS MCP-gateway features. |
| **Portkey OSS** | OSS image is an LLM router (zero MCP JSON-RPC handlers, no `/mcp` route, no MCP transport). The MCP gateway product is dashboard-only. Verified at code level on 2026-05-08. | Portkey ships MCP-gateway plumbing in OSS. |
| **Composio** | Managed connector hub, not a self-hostable gateway. Different product category. | Treated as a separate "managed connector" bench. |
| **Mint** | Closed-source, sales-gated; no public Docker image. | Mint publishes a self-hostable image with documented config. |
| **MCP Manager** | Closed-source SaaS. | — |
| **Brutor (brutor.ai)** | Closed source. Rust-based AI control plane with real MCP-gateway features (proxying, OAuth injection, virtual MCP servers, RBAC, audit). Trial bundle is runnable locally but proprietary license blocks public reproduction. Pattern A. Verified at code-config level 2026-05-11. | Brutor publishes a redistributable image, OR bench adds a "self-hostable trial" scope. |

Per-vendor skip rationale (with code citations where applicable) is in
each `gateways/<vendor>/README.md`.

---

## Reproducing the bench

```
make up-upstream            # db-mcp on :8080
make bench-direct           # smoke test (no gateway)
make bench-agentgateway     # 5/6
make bench-lunar            # 6/6
make bench-obot             # 5/6 — needs kind + helm
```

Each gateway's `gateways/<g>/README.md` documents the auth model, tool
naming convention, and per-corpus-case rationale for its row.

## Caveats

- **Latency numbers are single-run, not statistically robust.** The
  Obot p95 of 409ms reflects a specific session; deviation between runs
  was material. Use these as orders of magnitude, not benchmarks.
- **The corpus is intentionally small** (6 cases). It probes auth +
  passthrough + tool-level policy. It does **not** probe throughput,
  concurrent sessions, cold-start, memory, or sustained load.
- **One real MCP server (db-mcp) is the upstream for every run.** The
  programmable `fake-mcp` is available for knob-controlled experiments
  (multi-upstream corpus exists but isn't this summary's focus).
- **All results are publicly reproducible.** Every gateway in the bench
  runs from a public image (or, for Obot, from a public helm chart).

---

## One-line pick-by-priority

- **Latency-first, OSS:** agentgateway.
- **Policy-first, OSS:** Lunar.
- **Audit-first, K8s OK:** Obot.
- **LLM-router that does some MCP:** Portkey hosted (out of bench).

---

## Should you build your own MCP gateway?

A reasonable question after seeing four imperfect vendors. Honest answer:
**probably not, unless you have a Tier-2 gap (G6 / G7 / G9) on your
critical path.** What it takes and what you'd get:

### What it takes

A serious MCP gateway has seven layers, each non-trivial:

1. **Protocol compliance.** JSON-RPC dispatch on `initialize`, `tools/list`, `tools/call`, `prompts/list`, `resources/list`, plus streamable-HTTP session management, version negotiation, the `Mcp-Session-Id` header dance. Use `@modelcontextprotocol/sdk` (TS) or equivalent — don't reimplement. *2–4 weeks for one solid engineer to be confident.*
2. **Auth.** Either Pattern A (issue/store/rotate API keys, build a console) or Pattern B (JWT verify against JWKS, OIDC discovery endpoint, RFC-7807 errors, `WWW-Authenticate` headers). Pattern B is architecturally simpler if you already have an IdP. *1–3 weeks.*
3. **Multi-upstream aggregation.** Connect to N upstream MCP servers, namespace tools to avoid collisions (Lunar uses `<server>__<tool>`; agentgateway uses `<server>_<tool>` only on collision), route incoming `tools/call` to the right upstream, manage upstream connection lifecycles, handle per-server failures without taking the whole gateway down. *2–4 weeks; the connection-lifecycle edge cases will cost more than you estimate.*
4. **Policy engine.** Allow/deny per tool · per identity · per scope. The hard part isn't the data model; it's getting precedence right when policies are bound at multiple scopes (org-level + team-level + project-level). Doing it well takes a `resolver`, a `merge` strategy with deterministic precedence, and a `drift` computer — three real modules. *4–8 weeks if you want anything beyond a single allow-list.*
5. **Audit.** Per-call structured row (caller, tool, args, response shape, latency, error). Easy to bolt on as `logger.info`; hard to make queryable, tamper-evident, retention-aware, and fast under load. Storage choice (JSONL vs DB vs Kafka vs OTel) matters more than the schema. *2–6 weeks depending on storage.*
6. **Operational.** Config reload without dropping sessions, health checks, graceful shutdown, OTel instrumentation, rate limits, circuit breakers, retry budgets. *2–6 weeks.*
7. **Multi-tenancy** (only if you're a SaaS vendor). Orgs / teams / projects / scoped tokens / scoped policies / per-tenant rate limits. *4–8 weeks.*

**Rough totals:**

| Goal | Realistic effort | What you skip |
|---|---|---|
| MVP — Pattern A, single upstream, no policy | 1–2 weeks | Multi-upstream, policy, audit, multi-tenant |
| "Useful internally" — Pattern B, multi-upstream, structured audit | **6–10 weeks** | Policy engine, multi-tenant, ops polish |
| Production-grade for an enterprise customer | **3–6 months** | (nothing — full bill) |

That's why the bench has only four serious entries despite a dozen
vendors trying. The seven-layer surface is the moat.

### What you'd get

In return for that engineering bill:

- **Exact-fit policy.** Argument-level allow/deny (G6 — empty across the bench), response-side redaction for MCP traffic (G7 — empty), per-tool budgets, query-cost estimation. If your policy needs are this specific, no vendor covers them today.
- **Native integration with your stack.** Your IdP (without going through a vendor's adapter), your OTel collector, your audit data lake, your secrets manager. Vendors integrate with the popular ones; building your own removes the seam.
- **Zero vendor lock-in.** When the spec moves to 2026-XX-XX, you ship the upgrade on your timeline.
- **Native exposure of your own MCP servers.** No translation layer, no naming convention you didn't pick, no dashboard you don't control.

### What it costs beyond engineering time

- **Spec drift maintenance.** MCP went from 2024-11-05 → 2025-03-26 → 2025-06-18 in roughly seven months, each with breaking auth changes. You will be re-implementing the auth layer at least once a year.
- **Less battle-testing.** Vendor implementations have run against agents you've never heard of. Yours will hit edge cases — particularly around stdio↔streamable-HTTP transport bridging, session resumption, partial responses — that the bench doesn't probe.
- **Opportunity cost.** The team building your gateway isn't building your product. For most non-infrastructure companies, that's the deciding factor.

### When to build vs buy

| Build if | Buy if |
|---|---|
| Argument-level policy or response redaction is a hard requirement (Tier-2 gaps) | You can live with vendor's allow/deny primitives |
| You have a 5+ engineer infrastructure team and MCP gateway is differentiated value | Mainstream needs, ship in weeks not months |
| You want a 2+ year horizon and plan to track spec drift | Your team's headcount is for product features, not plumbing |
| You're a security-regulated org where every dependency is a procurement step | The policy and audit columns of agentgateway / Lunar / Obot already cover your enterprise checklist |

**The pragmatic middle path:** start with Lunar or agentgateway (whichever
auth pattern matches your IdP), commit to it for 6–12 months while you
operate it in earnest, and *only then* — if you've identified specific
gaps that genuinely cost you — build a thin wrapper or fork. Most teams
who think they need to build a gateway from scratch are really just
hitting one or two specific gaps that a wrapper or upstream contribution
would solve in a week.
