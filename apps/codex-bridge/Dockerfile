FROM node:22.16.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g @openai/codex@0.167.1 && mkdir -p /codex /empty && chown node:node /codex /empty
WORKDIR /bridge
COPY apps/codex-bridge/src ./src
USER node
CMD ["node", "src/server.mjs"]
