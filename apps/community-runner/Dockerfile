FROM oven/bun:1.4.4
WORKDIR /app
COPY apps/community-runner/package.json apps/community-runner/bun.lock ./
RUN bun install --frozen-lockfile
COPY packages/contracts ./packages/contracts
COPY packages/moderation-core ./packages/moderation-core
COPY packages/agent-mastra ./packages/agent-mastra
COPY apps/community-runner/src ./apps/community-runner/src
ENTRYPOINT ["bun", "apps/community-runner/src/index.ts"]
