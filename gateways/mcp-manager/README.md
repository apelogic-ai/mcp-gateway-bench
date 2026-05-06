# gateways/mcp-manager/

**Status: skipped from the bench (2026-05-05).**

MCP Manager (Usercentrics) is a **closed-source SaaS** governance/compliance
product. Same shape as Mint: no public OSS image, no published config,
access is sales-gated. Can't sit in the harness.

## Findings

1. **SaaS-only.** No self-hostable distribution.
2. **Governance/compliance positioning.** The product surface is dashboards
   and policy authoring, not a reproducible gateway binary we can drop in
   front of `db-mcp`.
3. **Comparison apples-to-oranges.** Even if we obtained a tenant, the
   measured behaviour would be governance UX, not gateway behaviour over
   the shared corpus.

## When to bring it back

- MCP Manager ships a self-hostable image with documented config.
- A separate "governance SaaS" axis is added to the bench.

## Sources

- usercentrics MCP Manager listing
- docs/mcp-gateways-comparison.md — MCP Manager entry
