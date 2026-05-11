# mcp-gateway-bench

A test harness for comparing MCP gateways. Each gateway sits in front of a shared upstream
(`db-mcp` over streamable HTTP, with Chinook SQLite seeded), and a fixed corpus of MCP calls
is replayed through it. Results land in `results/<gateway>/<timestamp>/`.

## Active shortlist (in run order)

1. **agentgateway** — DONE. OIDC + JWKS, identity passthrough, MCP
   2025-06-18 spec. 5/6 corpus pass (the 1 fail is the documented passthrough
   signal — no tool-level policy engine).
2. **Lunar MCPX** — DONE. OSS, API-key inbound, tool-level allow/deny via
   `permissions.toolGroups`. 6/6 corpus pass — first row where the policy
   column is genuinely exercised.
3. **Obot** — DONE. K8s-only (kind + helm); Pattern A (own-AS API keys).
   5/6 corpus pass (rbac-write-denied is the same signal as agentgateway:
   plain remote MCPServer has no per-tool deny without composite-runtime
   wrapping). Richest audit log of the three.
## Two patterns being compared

- **Pattern A — 2025-03-26 era, own-AS, hardcoded providers:** Lunar, Obot,
  (and Bifrost — skipped).
- **Pattern B — 2025-06-18 era, external-issuer trust:** agentgateway.

## Skipped (with notes)

- **Bifrost** — `gateways/bifrost/README.md`. No native external JWKS;
  MCP gateway flagged enterprise.
- **Portkey OSS** — `gateways/portkey/README.md`. MCP gateway lives in the
  hosted dashboard, not the OSS image.
- **Composio** — `gateways/composio/README.md`. Managed connector hub, not
  a self-hostable gateway.
- **Mint** — `gateways/mint/README.md`. Closed-source, sales-gated.
- **MCP Manager (Usercentrics)** — `gateways/mcp-manager/README.md`.
  Closed-source SaaS.
- **Brutor (brutor.ai)** — `gateways/brutor/README.md`. Closed source;
  trial bundle is runnable locally but the proprietary license blocks
  publishing reproducible setup.

## Layout

```
upstream/        db-mcp container (HTTP transport, port 8080, path /mcp)
fake-mcp/        programmable fake upstream (TS+Bun) — knobs for tool count,
                 latency, fail rate, response size, auth. Drop-in for db-mcp
                 when you want to hold the upstream constant.
gateways/<g>/    docker-compose stack for each gateway, fronting upstream
gateways/_shared/  shared sidecars (Hydra OIDC issuer)
corpus/          fixed list of MCP calls + expectations
runner/          TS+Bun driver that replays the corpus and writes JSON results
results/         raw outputs, one dir per gateway run
docs/            bench-summary.md (executive summary: pick-by-use-case, headline scorecard)
                 bench-report.md (full report — 11-gap taxonomy, skip rationales)
```

## Usage

```
make up-upstream            # start db-mcp on :8080
make bench-direct           # smoke the upstream with no gateway
make bench-agentgateway     # boot Hydra + agentgateway, run corpus
make down-agentgateway
```

Each gateway target follows the same shape. See per-gateway READMEs for
caveats (Obot is K8s-only — `kind` + helm rather than docker-compose).
