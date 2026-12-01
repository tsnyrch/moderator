# PostgreSQL domain storage

Public-core candidate: no imports from private API or UI. `schema.ts` describes
the Drizzle model; `migration.sql` is the idempotent, transactionally applied
initial schema. `migrate.ts` holds a migration advisory lock. API and worker only
start after the Compose migration job succeeds.

`index.ts` exports postgres.js for transactional queue operations, Drizzle for
schema-aware access through a separate ORM pool, and AES-256-GCM credential helpers. The deployment key is
provided by `ENCRYPTION_KEY` (64 hex characters) or persisted separately in the
`/secrets/encryption.key` volume. Never include it in an image or audit event.

`seed.ts` inserts two tenants, four local demo users and 64 fictional comments.
Repeated seeding never overwrites user changes. Demo import deduplicates external
IDs; reset only deletes the caller's demo content and preserves live data/audit.

```sh
docker compose run --rm migrate
docker compose run --rm migrate bun run seed
```
