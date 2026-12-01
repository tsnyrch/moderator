# TalkWarden API

Private Elysia HTTP layer. `index.ts` composes route modules and sanitizes errors.
`auth.ts` owns the local session/CSRF/role boundary. Tenant identity always comes
from the server-side session. `shared.ts` is the explicit raw SQL/JSONB boundary;
HTTP inputs and classifier results are validated by shared Zod schemas.

Content review locks the source, content and action in one transaction, checks
the latest revisions and the policy captured on intake, and enqueues a durable action job. The worker
rechecks these conditions immediately before execution. Demo Facebook restore
is a local simulation only; no Telegram restore is offered.

The tenant-scoped content list applies filters in PostgreSQL and returns a
cursor for the next page. Content detail is a direct lookup within the tenant.
Source status reports polling freshness separately from provider permissions.

A single local account owns the Codex connection. The owner can enable it in projects where they hold an active admin membership. Stripe billing uses a separate project-scoped account and signed webhooks.

Verify from the repository root through Docker Compose:

```sh
docker compose run --rm checks bun test packages/moderation-core
docker compose run --rm checks bunx tsc --noEmit
docker compose run --rm -e INTEGRATION_TESTS=1 checks bun test apps/api/src/api.integration.test.ts
```

The root integration suite verifies session authorization, tenant isolation and
full queue behavior against the Compose database.
