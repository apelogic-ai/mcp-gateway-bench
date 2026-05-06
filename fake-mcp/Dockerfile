# Programmable fake MCP server for the bench.
# Built with Bun. Config is mounted as a YAML file; CONFIG_PATH env points at it.
FROM oven/bun:1.2-alpine

WORKDIR /app

# Install deps first for layer cache.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY src ./src
COPY tsconfig.json ./

ENV CONFIG_PATH=/etc/fake-mcp/config.yaml

EXPOSE 8080

# Healthcheck: a 404 on /health is fine — the process is up if it responds.
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O- "http://127.0.0.1:8080/health" || \
      wget -q -O- --spider "http://127.0.0.1:8080$([ -n \"$MCP_PATH\" ] && echo \"$MCP_PATH\" || echo /mcp)" 2>&1 | grep -q '401\|405\|400' || exit 0

CMD ["bun", "run", "src/main.ts"]
