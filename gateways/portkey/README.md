# gateways/portkey/

**Status: skipped from the bench (2026-05-05). Revisit if requirements change.**

After researching `portkeyai/gateway` against this harness's needs, the
finding was the same one Portkey's own docs lead with: the OSS image is
primarily an **LLM router**, and the **MCP-gateway control plane lives in
the hosted dashboard, not the OSS image**. Without the SaaS dashboard there
is no MCP catalog, no OIDC integration, and no policy/audit surface to
exercise — only basic LLM proxying.

## Findings

1. **MCP gateway is dashboard-gated.** OSS image runs the LLM proxy; the
   MCP catalog/auth/policy UI ships only as the managed product. Running
   the OSS image as an "MCP gateway" would test passthrough behavior, not
   the gateway features the comparison cares about.
2. **No native inbound OIDC/JWKS in OSS.** Auth is API-key on the LLM-proxy
   side; OIDC integration is a hosted-tier feature.
3. **Different category.** Portkey's positioning is "LLM router with
   guardrails first, MCP second"; the harness is built to compare
   MCP-native gateways. Filling Portkey's row by exercising its LLM-proxy
   path would muddy the cross-gateway comparison.

## What that *is* (still useful signal)

For the eventual scoring sheet, Portkey's row can be filled in without
running it:

- **MCP gateway routing**: only via hosted dashboard, not OSS image.
- **Inbound auth**: API key (LLM proxy); no native OIDC/JWKS in OSS.
- **Differentiator**: LLM-routing pedigree, guardrails, hosted analytics.

## When to bring it back

- Portkey ships the MCP catalog/control plane in OSS without the dashboard
  dependency.
- We add a "managed-tier" axis to the bench and run Portkey's hosted
  product (separate test from "self-hosted MCP gateways").

## Sources

- github.com/Portkey-AI/gateway
- portkey.ai docs — MCP / Virtual Keys / Configs
