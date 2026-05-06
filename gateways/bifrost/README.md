# gateways/bifrost/

**Status: skipped from the bench (2026-05-05). Revisit if requirements change.**

After researching `github.com/maximhq/bifrost` against this harness's needs,
three findings made it the wrong fit for the *first* gateway run:

## Findings

1. **MCP gateway is marked enterprise-tier** in their feature matrix. The
   `/mcp` endpoint and upstream `client_configs` schema exist in OSS code, but
   we'd be running a feature their own README flags as enterprise — risk of
   hitting a runtime gate or licence check that voids the comparison.

2. **No inbound JWT/JWKS validation.** Bifrost's inbound auth is *Virtual
   Keys* (`vk_...`) — opaque tokens minted by Bifrost itself. OIDC in Bifrost
   covers only (a) SSO into the admin UI and (b) outbound auth to *upstream*
   MCP servers. To put a real OIDC issuer (Hydra/Zitadel/Keycloak) at the
   edge, you'd need an `oauth2-proxy` or Envoy `ext_authz` sidecar in front of
   Bifrost. At that point the test measures the sidecar, not the gateway.

3. **Older transport semantics.** Docs describe HTTP-JSON-RPC and SSE for
   upstream MCP connections — the newer streamable-HTTP transport (the one
   db-mcp serves) isn't named anywhere in their docs. Likely backward-
   compatible, but unverified, and a real risk for read-path correctness.

## What that *is* (it's signal, not nothing)

For the eventual scoring sheet, the row that matters is filled in already
without running Bifrost:

- **MCP gateway routing**: nominally yes (OSS), flagged enterprise.
- **Inbound auth**: virtual keys only; no native OIDC/JWKS path.
- **Upstream transport**: HTTP+SSE; streamable-HTTP unverified.
- **Deployment**: single binary, single `maximhq/bifrost` image, ~`config.json` mounted at `/app/data/config.json`.
- **Differentiator**: performance (~11μs at 5k rps per their claim, unverified).

## When to bring it back

Wire Bifrost in if any of these become true:

- We add a `oauth2-proxy`-fronted variant as a separate profile and explicitly
  scope the test to "edge sidecar + Bifrost passthrough."
- Bifrost ships native external-JWKS validation in OSS.
- We need a performance baseline (Bifrost claims to be the fastest OSS MCP
  gateway — that's a different test from "does it have policy/OIDC" and would
  warrant its own corpus axis).

## Sources

- github.com/maximhq/bifrost (README)
- docs `mcp/connecting-to-servers.mdx`, `mcp/gateway-url.mdx`, `mcp/oauth.mdx`
- docs.getbifrost.ai/enterprise/user-provisioning
