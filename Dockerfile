FROM oven/bun:1.4.4 AS runtime
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile
COPY . .
FROM runtime AS dashboard-build
RUN bun run build
FROM nginx:1.28.0-alpine AS dashboard
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 infra/local-demo-login.sh /docker-entrypoint.d/40-local-demo-login.sh
COPY --from=dashboard-build /app/apps/dashboard/dist /usr/share/nginx/html
