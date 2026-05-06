# MCP Gateway Vendor Comparison

Side-by-side comparison of MCP gateway vendors as of April 2026. Designed to be pasted into Google Docs or converted via pandoc:

```
pandoc docs/mcp-gateways-comparison.md -o mcp-gateways-comparison.docx
```

**Status**: Working draft
**Date**: 2026-04-28
**Companion doc**: `mcp-gateways-positioning.md` (the strategic implications for db-mcp)

---

## Scope

Vendors evaluated:

- **Obot** (obot.ai) — MCP-native enterprise control plane
- **Portkey** (portkey.ai) — GenAI gateway with MCP module
- **Mint** (mintmcp.com) — Compliance-forward MCP gateway
- **Composio** (composio.dev) — Managed connector library + gateway
- **Bifrost** — Performance-focused open-source gateway
- **Lunar MCPX** (lunar.dev) — Open-source AI control plane
- **(Other 1)** — placeholder for vendor under evaluation
- **(Other 2)** — placeholder
- **(Other 3)** — placeholder

Each vendor is evaluated against four axis groups: **Snapshot**, **Capabilities**, **Operational**, **Strategic fit**.

---

## Table 1 — Snapshot

| Vendor | Origin / team | Funding | Open source | Primary positioning |
|---|---|---|---|---|
| **Obot** | Acorn Labs / Rancher / Cloud.com founders | $35M seed (Sept 2025), Mayfield + Nexus VP | Yes (core) | MCP-native enterprise platform |
| **Portkey** | YC-style India/SF devtools, founded Jan 2023 | $18M total ($15M Series A Feb 2026), Lightspeed + Elevation; ~$5M ARR mid-2024 | Yes (gateway core) | GenAI control plane (LLM + MCP) |
| **Mint (MintMCP)** | n/d | n/d | Mixed | Compliance-forward MCP gateway |
| **Composio** | Well-funded AI infra startup | Multiple rounds (n/d here) | No (managed) | 500+ pre-built MCP connectors |
| **Bifrost** | OSS project | OSS | Yes | Fastest open-source MCP gateway |
| **Lunar MCPX** | Lunar.dev | n/d | Yes | OSS AI control plane |
| **(Other 1)** | | | | |
| **(Other 2)** | | | | |
| **(Other 3)** | | | | |

---

## Table 2 — Capabilities

| Vendor | Auth methods | RBAC / policy | Audit / observability | Filtering / guardrails | Transports |
|---|---|---|---|---|---|
| **Obot** | OAuth 2.1, OIDC (Okta, Entra, Google, GitHub) | Multi-role, group-based, GitOps configurable | Centralized usage, performance, compliance dashboards | MCP filtering: inspect / modify / block requests + responses, PII redaction | stdio + streamable HTTP |
| **Portkey** | OAuth 2.1, API tokens, header auth, JWT validation, identity forwarding | Per-server rate limits, content filters, approval workflows | Real-time logs, cost attribution, latency, error tracking | Centralized guardrails (PII, content policies); Lasso Security partnership | stdio + streamable HTTP |
| **Mint** | SSO, SAML, OAuth | Granular RBAC, audit-grade logs | High-detail audit logs, automatic failover | Standard guardrails | stdio + streamable HTTP |
| **Composio** | OAuth, API keys per connector | Connector-level scopes | Per-tool call logs | Connector-side, varies | Managed |
| **Bifrost** | Token-based, OSS-default | Basic | Basic / built-in | Minimal (performance-first) | stdio + streamable HTTP |
| **Lunar MCPX** | OAuth, OIDC | Policy enforcement engine | Audit pipeline | Pluggable | stdio + streamable HTTP |
| **(Other 1)** | | | | | |
| **(Other 2)** | | | | | |
| **(Other 3)** | | | | | |

---

## Table 3 — Operational

| Vendor | Hosts MCP servers? | Catalog / registry | Performance | Compliance | Deployment |
|---|---|---|---|---|---|
| **Obot** | **Yes** — runs servers in K8s containers on-demand | First-class catalog with IT-verified trust tiers | Not loudly benchmarked | Enterprise-positioned, K8s-native | Self-hosted (K8s) or managed |
| **Portkey** | No (BYO) | Lighter | **~3ms gateway overhead** | SOC2 Type 2, HIPAA, GDPR, CCPA | SaaS, private cloud, VPC, self-hosted |
| **Mint** | No | Yes | Standard | **SOC2 Type II + enterprise SSO + granular audit + HA failover** | Self-hosted or managed |
| **Composio** | **Hosts 500+ managed connectors** | Connector library is the catalog | Standard | Standard | Managed (primary), some SH |
| **Bifrost** | No | n/a | **~11μs at 5k rps (single binary)** | OSS-first | Single binary, anywhere |
| **Lunar MCPX** | No | Yes | Standard | OSS-first | Self-hosted, OSS |
| **(Other 1)** | | | | | |
| **(Other 2)** | | | | | |
| **(Other 3)** | | | | | |

---

## Table 4 — Strategic fit

| Vendor | Best for | Notable caveats |
|---|---|---|
| **Obot** | Orgs that want a single MCP platform: hosting + governance + catalog + chat client. Enterprise IT comfortable with K8s. | Young (Sept 2025); customer roster not yet public. |
| **Portkey** | Orgs already running Portkey for LLM traffic — adding MCP governance is incremental. Cost/latency-sensitive shops. | MCP is secondary to LLM routing; advanced governance gated behind ~$2–5K/mo Enterprise tier; Pro tier caps logs at 30 days. |
| **Mint** | Regulated environments (financial, healthcare) needing audit-grade compliance from day one. | Smaller share of voice; ecosystem story less developed. |
| **Composio** | Teams that want connectors, not infrastructure. "Skip building the gateway, here's a maintained library." | Less a control plane; more a managed connector library. Vendor-managed integrations may not match in-house apps. |
| **Bifrost** | Performance-critical paths; agent runtimes where every ms counts. | OSS-only; no enterprise control plane around it. |
| **Lunar MCPX** | OSS-preferring orgs that want a vendor-neutral control plane. | Less enterprise polish than Obot / Portkey / Mint. |
| **(Other 1)** | | |
| **(Other 2)** | | |
| **(Other 3)** | | |

---

## Vendor profiles

### Obot

MCP-native enterprise platform from the team behind Rancher Labs (acquired by SUSE) and Cloud.com (acquired by Citrix). Ships hosting (runs MCP servers in your K8s cluster on-demand), an end-user catalog with IT-verified trust tiers, a gateway for auth/RBAC/audit, and a chat client. Open source core. Raised a $35M seed in Sept 2025 led by Mayfield Fund and Nexus Venture Partners. Customer roster is not yet public — too early after launch.

**Use when**: you want one purpose-built platform for the whole MCP problem and your IT team is K8s-fluent.

### Portkey

Founded Jan 2023 (Rohit Agarwal, Ayush Garg). Started as an LLM gateway routing across 1,600+ models with retries, load balancing, guardrails, and observability. Added MCP gateway as a feature in 2025. Same dashboard, same auth, same billing surface — MCP traffic shows up next to LLM traffic. Strong performance posture: sub-3ms overhead, in-memory auth + rate limiting. ~$18M total funding, $15M Series A Feb 2026, ~$5M ARR by mid-2024 with a small team.

**Use when**: Portkey is already the LLM control plane, or you want one product governing both LLM and MCP layers.

### Mint (MintMCP)

Compliance-first MCP gateway. SOC 2 Type II, enterprise SSO, granular audit logs, automatic failover for HA. Positioned for regulated industries.

**Use when**: compliance is the procurement gate.

### Composio

Different shape than the rest: less control plane, more "managed connector marketplace." 500+ pre-built and maintained connectors for popular SaaS apps. Reduces the "build and maintain a custom MCP server" burden.

**Use when**: integration breadth matters more than control-plane depth.

### Bifrost

OSS performance niche. Single binary, ~11μs overhead at 5k rps, runs as both MCP client and server. No enterprise wraparound — pure speed.

**Use when**: agent runtimes with hard latency budgets.

### Lunar MCPX

Open-source AI control plane from Lunar.dev. Single governed entry point for agent-to-tool interactions, policy enforcement, audit.

**Use when**: OSS-preferring orgs, vendor-neutral stance, willing to operate it themselves.

### (Other 1)

_Profile to be added._

### (Other 2)

_Profile to be added._

### (Other 3)

_Profile to be added._

---

## Evaluation criteria — what each axis means

**Auth methods** — How users authenticate to the gateway. OAuth 2.1 / OIDC are table stakes; JWT forwarding and mTLS matter for upstream identity.

**RBAC / policy** — Who can call which tool/server. Group-based vs identity-based. Per-tool granularity. Approval workflows.

**Audit / observability** — Per-call logs (who, what, when, latency, errors), correlation IDs, dashboards, retention.

**Filtering / guardrails** — Protocol-level inspection. PII redaction, content policy, secret-scanning of tool inputs/outputs.

**Transports** — stdio vs streamable HTTP. Production deployments need streamable HTTP; stdio is for local development.

**Hosts MCP servers** — Whether the gateway runs the upstream server itself (Obot, Composio) or assumes you host it (Portkey, Mint, Bifrost, Lunar MCPX). Hosting dramatically changes the operational profile.

**Catalog / registry** — End-user-facing directory. Critical for adoption: an analyst should browse available tools the same way they browse Slack apps.

**Performance** — Gateway overhead in p50/p95 latency. Matters for chained agent calls and real-time UIs.

**Compliance** — SOC2 Type II, HIPAA, GDPR, CCPA, FedRAMP. Procurement-gate items.

**Deployment** — SaaS, dedicated cloud, BYOC, fully self-hosted. Enterprise often requires VPC or self-host.

**Open source** — License, scope of OSS (full vs gateway-only), governance posture.

**Best for / Caveats** — Plain-English fit and risks.

---

## How to read this comparison

1. **Don't pick on a single axis.** A 3ms latency advantage is irrelevant if compliance gates aren't met. Compliance is irrelevant for an OSS-only research deployment.
2. **The "right" vendor depends on what's already deployed.** If Portkey is in use for LLM routing, Portkey-MCP is a small step. If not, an MCP-native option may be a cleaner first install.
3. **Source bias is real.** Most comparison articles in this space are written by vendors or vendor-affiliated SEO. This doc tries to stay factual; verify any feature claim in the vendor's own docs before betting on it.
4. **The category is moving.** Funding, features, and positioning shift quarterly. Re-validate before final selection.

---

## Vendors known but not yet profiled

To add as Other 1/2/3 (or expand the table):

- **MCP Manager** (Usercentrics) — governance/compliance angle
- **TrueFoundry** — ML platform extending into MCP
- **Maxim** — devtools angle
- **Toolradar / mcpmanager.ai** — smaller share-of-voice entrants
- **Cloudflare AI Gateway** — likely to add MCP support; not present yet
- **Kong AI Gateway** — likely entrant; not present yet

Move any of these into the main tables as their MCP support firms up.

---

## Recommended next steps

1. Convert this doc to Google Docs (`pandoc -o mcp-gateways-comparison.docx mcp-gateways-comparison.md` then upload, or copy-paste markdown into a new GDoc — both work).
2. Pick 2–3 vendors to investigate further (recommended: Obot + Portkey + one wildcard based on procurement constraints).
3. Run a hands-on evaluation: deploy one MCP server (db-mcp or other) behind each candidate, exercise auth, audit, RBAC.
4. Score on the axes that matter most for the specific deployment (compliance? performance? hosting model? catalog UX?).
5. Update this doc with findings; keep `(Other 1/2/3)` rows live for vendors that emerge during the eval.
