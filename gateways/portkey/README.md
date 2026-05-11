# gateways/portkey/

**Status: skipped from the bench (2026-05-05; reconfirmed 2026-05-08
against `Portkey-AI/gateway` HEAD).** Revisit if requirements change or
Portkey ships MCP-gateway plumbing in OSS.

The OSS image (`Portkey-AI/gateway`, MIT) is an LLM router; the
**MCP-gateway product lives in the hosted dashboard, not the OSS image**.
The 2026-05-05 rationale was originally based on the README and Portkey's
positioning; on 2026-05-08 I re-examined HEAD source and confirmed it at
the code level.

## Code-level evidence (`Portkey-AI/gateway` HEAD, 2026-05-08)

The OSS gateway does not implement an MCP gateway. Concrete signals:

- **No MCP JSON-RPC handlers.** No references to `tools/list`,
  `tools/call`, or `jsonrpc` anywhere under `src/` — the protocol-level
  request types an MCP gateway must dispatch on.
- **No MCP transport.** No `streamableHttp` / `StreamableHTTP` imports;
  the `@modelcontextprotocol/sdk` is not a dependency. There is no
  streamable-HTTP listener bound to MCP request shapes.
- **No `/mcp` route.** Routes in `src/index.ts` are all OpenAI-compatible
  LLM API: `/v1/messages`, `/v1/chat/completions`, `/v1/embeddings`,
  `/v1/audio/speech`, `/v1/images/generations`, etc. No path that an
  MCP client could `initialize` against.
- **Handler set is LLM-flavored.** `src/handlers/` contains
  `chatCompletionsHandler`, `messagesHandler`, `embeddingsHandler`,
  `imageGenerationsHandler`, `createSpeechHandler`, etc. No
  `mcpHandler` or anything dispatching MCP method names.

## What the MCP references in OSS source actually are

Five files in `src/` mention MCP — and on inspection, all are about
**passing MCP tool descriptors through as part of LLM requests**, not
acting as an MCP gateway:

- `src/types/MessagesRequest.ts` — defines `MCPToolset` and
  `MCPToolConfig`, the schema for Anthropic's Messages API extension
  where a client declares MCP servers as a *tool descriptor inside an
  LLM call*. Provider-flavored, not gateway-flavored.
- `src/providers/{anthropic,anthropic-base,bedrock}/...` — provider-side
  code that forwards MCP toolset declarations to the underlying LLM
  (Claude / Bedrock).
- `src/shared/services/cache/index.ts` — an `mcpServersCache` exists
  alongside other LLM-flavored caches (models, tool defs); caches MCP
  server *descriptors* used by the LLM-tool-use path.
- `src/shared/utils/logger.ts` — a generic logger; the comment
  "Configurable logger utility for MCP Gateway" is misleading. The file
  is just `pino`-style logger setup, used by everything in the codebase.

The README explicitly markets "MCP Gateway provides a centralized control
plane for managing MCP servers across your organization" — but the link
is to `portkey.ai/docs/product/mcp-gateway`, the hosted product. None of
the auth / identity-forwarding / audit features it advertises are
implemented in this image.

## Why this still matters for the bench

- **Filling Portkey's row by running the OSS image would test nothing
  useful.** Our corpus speaks JSON-RPC over streamable-HTTP; the OSS
  image's listener expects OpenAI-shaped JSON. `tools/list` would not
  reach a handler.
- **No native inbound OIDC/JWKS in OSS.** Auth on the LLM-proxy side is
  API-key (Portkey's "virtual keys"); OIDC integration is a hosted-tier
  feature. Pattern A vs B isn't even the right question for OSS Portkey.
- **Different category.** Portkey's positioning is "LLM router with
  guardrails first, MCP second"; the harness is built to compare
  MCP-native gateways.

## When to bring it back

- **Portkey ships MCP-gateway plumbing in OSS** (a `/mcp` route,
  JSON-RPC dispatch, MCP-server registration in OSS config). Re-grep
  for `tools/call` / `jsonrpc` / `StreamableHTTP` in `src/` and revisit
  if any of those land.
- **We add a "managed-tier" axis to the bench.** Run Portkey's hosted
  product against the same corpus. Setup tax is non-trivial: requires
  a Portkey account, a publicly-reachable db-mcp endpoint (ngrok /
  Cloudflare tunnel / hosted), virtual-key issuance, and the bench
  report needs a separate scope ("OSS self-hostable + hosted-tier").

## Sources

- github.com/Portkey-AI/gateway — verified at HEAD on 2026-05-08
- portkey.ai docs — MCP / Virtual Keys / Configs (hosted product)
