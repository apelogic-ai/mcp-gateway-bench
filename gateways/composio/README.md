# gateways/composio/

**Status: skipped from the bench (2026-05-05).**

`composio.dev` is a **managed connector library**, not a self-hostable MCP
gateway. Their value prop is "500+ pre-built MCP connectors hosted for you,"
not "control plane in front of your own MCP servers." For the harness's
purpose (compare gateways fronting our `db-mcp` upstream), Composio is the
wrong shape.

## Findings

1. **Managed, not self-hosted.** No OSS image we can stand up next to the
   shared upstream. The connector hub *is* the product; you don't put your
   own MCP server behind it.
2. **Different category.** Comparison axis here is "how well does X front
   *your* MCP servers with auth/RBAC/audit." Composio's axis is breadth of
   pre-built connectors. Apples to oranges.
3. **No way to fill the scoring row by running it.** Even if we ran
   Composio's hosted product, the test would measure their managed
   connectors, not gateway behaviour against our upstream.

## When to bring it back

- A "managed connector libraries" axis is added to the bench (separate
  comparison from self-hosted gateways).
- Composio releases a self-hostable gateway product that fronts arbitrary
  user-supplied MCP servers.

## Sources

- composio.dev (positioning page)
- docs/mcp-gateways-comparison.md — Composio entry
