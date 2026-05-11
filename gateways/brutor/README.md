# gateways/brutor/

**Status: skipped from the *public* bench (2026-05-11). A trial bundle
exists and is runnable locally; the proprietary license blocks
publishing reproducible setup. Revisit if you need a private bench run
or if Brutor publishes a public-domain image.**

Brutor (`brutor.ai`) is a multi-tier AI control plane built around a
Rust traffic proxy. It is closed-source and proprietary, but unlike
Mint or MCP Manager, Brutor ships a **trial bundle for local Docker
Compose installs** under a license-keyed setup
(`brutor-ai-trial/docker-compose.yml`, ~32 KB, full multi-service
stack). On 2026-05-11 we inspected the trial bundle directly to verify
the platform's MCP-gateway capabilities at the code-config level.

## What the trial bundle actually contains

The Brutor AI Platform trial stands up the full product locally as
~10 Docker Compose services, license-gated via `LICENSE.key`:

| Service | Tech | Purpose |
|---------|------|---------|
| AI Traffic Proxy | Rust (Axum/Tokio) | Runtime proxy for all LLM, MCP, OAuth, agent skills traffic. Port 8100. **This is the gateway being benched.** |
| Management Gateway | Python (FastAPI) | Admin API — configuration, users, policies, audit trail. Port 5000. |
| Admin Console | React | Web UI for platform management. Port 3002. |
| User Portal | React | End-user chat UI with inline MCP-Apps rendering. Port 3001. |
| KB Uploader | Rust | Knowledge-base ingestion (extract / chunk / embed / vectorize). |
| MCP-App Map | Rust | Bundled demo MCP server with `show_location` / `find_nearby`. |
| Ollama | — | Local embedding model (`nomic-embed-text`). |
| PostgreSQL 16 | — | Primary store. |
| Redis 7 | — | Cache + session + cache invalidation + usage counters. |
| Qdrant | — | Vector DB for semantic cache + KB. |

`docker compose up -d` from the trial bundle brings this up; ~8 GB RAM
and ~15 GB disk allocated to Docker is the documented footprint.

## MCP-gateway capabilities (from `docs/architecture.md` in the trial)

The Rust traffic proxy (port 8100) is genuinely MCP-aware. Specific
MCP features documented and present in the trial:

- **JSON-RPC and REST proxying to upstream MCP servers** — the real
  multiplexer behaviour the bench corpus probes.
- **OAuth token injection** — upstream credentials live in the
  gateway; agents never see them. Closest analogue is Lunar's outbound
  `oauth-providers` path (also Pattern A).
- **Capability-level filtering per resource group** — tool-level
  allow/deny mapped to RBAC scopes. This is the G3 column the bench
  measures by default.
- **Virtual MCP servers** — aggregate multiple upstream servers behind
  one endpoint, like Lunar/agentgateway.
- **Built-in System MCP servers** — web search (Google / Brave /
  SearXNG) and agent skills shipped in the bundle.
- **MCP Apps host** — Brutor implements the
  [Model Context Protocol Apps extension](https://modelcontextprotocol.io/extensions/apps),
  rendering tool results that advertise `_meta.ui.resourceUri` as
  sandboxed iframes in the User Portal. None of the other benched
  gateways do this.

## Auth model — Pattern A (API key + tenant header)

From `docs/claude-code-connect-guide.md` and
`docs/api-programmatic-access.md`:

- Inbound auth is **API key** (`sk_brutor_api_*` for LLM-API calls,
  `brk_*` for management API) plus an `X-Tenant-ID` header.
- Internal JWT is used between the Rust core and the Python control
  plane, but it is *not* an external-issuer trust model (no JWKS-based
  verification of arbitrary OIDC issuers like agentgateway does).
- Multi-tenancy with RBAC at the middleware level (every query
  filtered by `tenant_id`).
- API keys and OAuth tokens encrypted at rest with Fernet
  (AES-128-CBC + HMAC-SHA256).

That puts Brutor in the **Pattern A** column alongside Lunar and Obot,
not Pattern B (agentgateway).

## Why skipped from the *public* bench

The trial bundle's LICENSE is explicit:

> Proprietary and Confidential. This software and all associated
> documentation are the exclusive property of Brutor AI Ltd. No part
> of the Software may be reproduced, modified, distributed,
> sublicensed, or used in any form without the express prior written
> consent of Brutor AI Ltd.

The bench's purpose is **publicly reproducible numbers** — every other
non-skipped entry runs from a public image (or, for Obot, a public
helm chart). Brutor's trial requires a license-keyed download that
neither we nor a reader can redistribute as part of the bench. The
trial bundle stays out of git for the same reason closed-source vendor
artifacts do in the local-only profile.

Filling Brutor's column in the public bench tables would require
either:
1. Pointing readers at the Brutor trial signup, accepting that
   reproduction is gated; **or**
2. Negotiating a redistributable image with Brutor, similar to how
   `gateways/lunar/`'s GAR pull works (anyone can pull, no signup).

Neither is in scope for the 2026-05-05 / 2026-05-08 run set.

## What we'd measure if a private bench run is wanted

The bench harness already supports Pattern A (Lunar template). For
Brutor specifically:

- **Latency** — Rust proxy claims "zero-overhead." Real numbers vs.
  agentgateway's 4ms p50 / 14ms p95 would be the headline. Same corpus,
  same upstream (db-mcp), exact same harness — comparable.
- **Tool-level deny via capability filtering** — verify that the
  `rbac-write-denied` case is actually blocked by Brutor's resource-
  group filtering, not just by upstream behaviour.
- **Audit row shape** — Brutor's docs claim "full audit trail of every
  request"; compare row shape to Lunar's JSONL and Obot's
  `mcp-audit-logs`.
- **Virtual MCP servers** — multi-upstream corpus
  (`corpus/multi.yaml`) maps directly to this feature; would tell us
  whether namespacing is `<server>__<tool>` (Lunar-style) or something
  Brutor-specific.

Estimate: ~4 hours of bring-up from trial-bundle-in-hand to
results-on-disk.

## When to bring it back into the public bench

- Brutor publishes a redistributable image (Docker Hub / GHCR / public
  GAR) usable without a signup-and-license-key step.
- The bench adds a "self-hostable trial / closed-source" scope with
  setup-tax expectations relaxed.

## Sources

- brutor.ai — landing page positioning
- `brutor-ai-trial/` — the trial bundle (license-gated, kept off git
  per its proprietary terms)
- `brutor-ai-trial/docs/architecture.md` — AI Traffic Proxy MCP feature
  list
- `brutor-ai-trial/docs/claude-code-connect-guide.md` — API-key auth
  flow for Anthropic-compatible LLM client (note: this is the LLM-API
  path; the MCP path follows the same API-key + tenant model)
- `brutor-ai-trial/docs/api-programmatic-access.md` — `brk_*` API key
  shape, `X-Tenant-ID` header

## Verified at code-config level on 2026-05-11

Unlike Portkey's skip rationale (verified at OSS source code), this
skip rationale was confirmed by inspecting the trial bundle's
`docker-compose.yml`, `.env`, and `docs/` rather than reading
marketing. If anything in this README is contradicted by Brutor's
actual behavior at runtime, the README is wrong and should be
updated.

## Private bench attempt (2026-05-11)

A local bench run was attempted against the trial bundle. The stack
boots cleanly, the management REST API works (login → register
upstream → create server-config → bind to group → issue API key), and
the LLM proxy responds correctly. **The MCP proxy round-trip wasn't
completed**: the per-server proxy URL convention
(`/v1/proxy/mcp/{server_id}/...`) returned `405 Method Not Allowed`
across the URL shapes the architecture doc describes. Determining the
working shape requires either intercepting Brutor's own Portal UI when
it calls a registered MCP server, or asking Brutor support.

The bench's "same corpus, comparable numbers" invariant means we can't
publish Brutor numbers from a half-working integration. State is held
on disk for a follow-up.
