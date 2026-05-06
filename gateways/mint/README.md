# gateways/mint/

**Status: skipped from the bench (2026-05-05).**

Mint (`mintmcp.com`) is **closed-source and sales-gated** — no public OSS
image, no published config schema, access requires a sales conversation.
Cannot be wired into a reproducible harness.

## Findings

1. **No OSS image.** Self-hosted distribution exists per their marketing
   page but is not freely downloadable; obtaining it requires contact with
   sales.
2. **Schema not public.** Without published config we cannot pre-write a
   compose stack and cannot reproduce the run for anyone reading the
   results.
3. **Closed-source compliance angle.** Mint's differentiation is SOC2-Type-II
   posture and audit-grade logs — features that, even if we could run the
   image, we couldn't compare like-for-like against the OSS gateways without
   reverse-engineering their audit format.

## When to bring it back

- Mint publishes an OSS or freely-downloadable image with a documented
  config schema.
- We add a "vendor demo" axis where each closed-source vendor produces
  their own scoring row from a shared corpus.

## Sources

- mintmcp.com
- docs/mcp-gateways-comparison.md — Mint entry
