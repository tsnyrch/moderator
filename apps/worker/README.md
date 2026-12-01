# Durable moderation worker

The worker owns two independent loops: PostgreSQL job processing and Telegram long polling. The health probe is internal port 3003; a timestamp in `/tmp/worker-heartbeat` also supports Compose health checks. SIGTERM finishes in-flight work before closing the pool. No platform token or provider response body is logged.

## Invariants

- `content(source_id, external_id, revision)` and `jobs(content_id, kind)` are unique. Ingestion and job insertion share one database transaction. Repeated Telegram updates do not create extra classification jobs.
- Job claims use one `UPDATE` with `FOR UPDATE SKIP LOCKED`, a worker identifier and a 90-second lease. A 20-second heartbeat renews the lease. A crashed classifier can be reclaimed. Classifications have three bounded attempts with exponential backoff; exhausted attempts enter visible review.
- A fresh Mastra workflow run performs each classification, validates its schema, and returns model/prompt/run provenance. The run ID is the durable job ID. The database stores the result and resulting proposal atomically. Mastra's in-memory runtime is not presented as a durable snapshot store; domain jobs are the recovery authority. No shared memory or model tools are configured.
- Demo data always uses the clearly labelled deterministic classifier. Live data requires the tenant to select a connected Codex classifier. Missing authentication, bad output and provider errors do not fall back to heuristics.
- The model proposes category and score. The core policy engine selects a matching rule. Each revision captures the mode, automatic actions and policy revision on insertion. Current restrictions narrow that authority, and a restriction bumps the source policy revision so a later expansion cannot revive older authority. Earlier live rows without an intake snapshot fall back to observation.
- The worker verifies Telegram permissions with read-only requests before acquiring dispatch locks. It records an execution intent only for the current lease claim, then serializes the bounded dispatch request with changes to the source, ingested content revision, approver role and rule publication. Revision checks cover the latest update committed to the local database.
- An action is committed as `executing` **before** the external request. A timeout or crash after that point is `unknown`; recovery never repeats the irreversible request automatically. An unknown result requires operator reconciliation on the actual platform. This trades availability for preventing repeated deletion.
- A successful action is only recorded after the adapter acknowledges success. Demo adapters return `simulated: true` and modify local state. Facebook simulation supports hide/unhide; Telegram supports delete with no general undo. Live Telegram currently supports delete only.
- Telegram polling is grouped by bot and uses a PostgreSQL advisory lock so two workers cannot consume the same bot concurrently. Only verified, enabled configured group IDs are imported. Checkpoints advance in the same transaction as accepted content and jobs. Edited text creates a new revision and cancels pending/approved old proposals.

## Checks

An operator can explicitly requeue a failed classification for the latest eligible message. This retry takes a fresh lease and can only write a classification result and its audit. It does not enqueue a moderation action. Manual verification of an ambiguous Telegram result is audit evidence and does not alter the worker's provider outcome.

`docker compose run --rm checks bun test packages/connectors packages/agent-mastra packages/sandbox-e2b`

HTTP fixtures verify bot/group permission checks, competing webhook refusal, provider acknowledgement, permission rejection, unknown timeout and unsupported actions. Mastra tests run the real workflow runtime, including an invalid-output failure and prompt-injection examples. They are fixtures, not live Telegram/Codex inference proof.

`docker compose --profile tools build community`

`docker compose --profile tools run --rm community '{"text":"Buy now free money crypto"}'`

The standalone build copies only public contracts, moderation core and Mastra wrapper plus the headless runner; it contains no API, UI, PostgreSQL or proprietary imports.
