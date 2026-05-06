# gateways/agentgateway/

**Status:** wired and run. **Order: #1.**
**Image:** `ghcr.io/agentgateway/agentgateway:v1.1.0`.
**Last run:** `results/agentgateway/<TS>/results.json` — 5/6 corpus cases pass.

`github.com/agentgateway/agentgateway` is the only candidate on the active
shortlist that targets the **MCP 2025-06-18** authorization model out of the
box: external-issuer trust (JWT validated against an arbitrary OIDC issuer's
JWKS) and identity passthrough to upstream MCP servers. This profile fills
the bench's "Pattern B — external-issuer trust" row.

## Run

```
make bench-agentgateway      # boots upstream + Hydra + agentgateway, mints a JWT, replays corpus
make down-agentgateway
```

Endpoints in this profile:

- agentgateway listener: `http://localhost:8081/mcp` (in-network: `agentgateway:3000`)
- Protected-resource metadata: `http://localhost:8081/.well-known/oauth-protected-resource/mcp`
- Hydra issuer (JWKS): `http://localhost:4444/.well-known/jwks.json`
- Hydra admin (client registration): `http://localhost:4445`

## Corpus result interpretation

| Case | Result | Why |
|---|---|---|
| list-tools / protocol / list-tables / describe-track / sample-track | PASS | Authed JWT validated by agentgateway's `mcpAuthentication` policy; upstream reachable; identity passthrough working. |
| rbac-write-denied | FAIL (signal) | `validate_sql` for a `DELETE` succeeds, because agentgateway provides the **auth layer**, not an MCP-tool-level policy engine. Same row would fail on every passthrough gateway — the corpus comment documents this as the expected signal. |

Filling the policy-enforcement column properly is a separate axis: it
requires either (a) wiring agentgateway's policy plug-ins, or (b) measuring
that column only on gateways that ship a tool-level policy DSL (Lunar,
Obot).

## Auth model verified

- **No token → 401.** Hitting `POST /mcp` without `Authorization: Bearer …`
  returns `401 unauthorized {"error_description":"JWT token required"}`.
- **Hydra-issued JWT → accepted.** `aud` matches `audiences:` in the
  agentgateway route, `iss` matches `issuer:`, signature verified against
  Hydra's JWKS. Validated identity reaches the upstream as the same Bearer
  header (passthrough — no token minting at the gateway).
- **MCP 2025-06-18 discovery.** `/.well-known/oauth-protected-resource/mcp`
  returns `{resource, authorization_servers, mcp_protocol_version: "2025-06-18", …}`.

## Files

- `docker-compose.yaml` — agentgateway service on the shared `mcp-bench` network.
- `config.yaml` — listener, route, `mcpAuthentication` policy, MCP backend.
- The shared Hydra sidecar lives at `gateways/_shared/hydra.yaml`; the
  token-mint helper at `gateways/_shared/mint-token.sh`.

## Sources

- github.com/agentgateway/agentgateway — `examples/mcp-authentication/config.yaml`
- modelcontextprotocol.io spec rev 2025-06-18 (authorization)
- ory/hydra — `STRATEGIES_ACCESS_TOKEN=jwt`, `serve all --dev`
