# Code guidelines

These rules are normative for the entire TalkWarden prototype. The baseline is readable, small, explicitly typed modules whose behavior can be checked without real provider credentials.

## Structure and boundaries

- `apps/api`: HTTP validation, session/CSRF, role and tenant authorization, application orchestration. Route handlers should delegate reusable domain work rather than duplicate it.
- `apps/worker`: durable scheduling, claims, lease renewal, execution reconciliation and Telegram polling. Transaction boundaries and external-effect boundaries must be visible.
- `apps/dashboard`: Vue views, forms and state; no server credentials or domain authorization assumptions. Keep views focused; extract reusable controls, API access and lifecycle management.
- `apps/codex-bridge`: isolated local account connection and bounded classification. No platform token, database access, arbitrary RPC proxy or model-controlled tools.
- `apps/community-runner`: public headless entrypoint, with no proprietary imports.
- `packages/contracts`: shared Zod schemas and DTOs. `moderation-core`: deterministic pure decisions. `connectors`: provider HTTP boundaries and capabilities. `agent-mastra`: orchestration and classifier ports. `storage-postgres`: schema, transactions, migrations, seed and secret encryption. `sandbox-*`: explicit disabled-by-default execution boundary. `ui`: centralized semantic design tokens and presentation primitives.
- Import direction is private apps → public packages. Public packages never import `apps/api`, `apps/dashboard` or `packages/ui`.

## TypeScript and naming

Use strict TypeScript, `unknown` at untrusted boundaries and Zod parsing before use. Avoid `any`, non-null assertions and double casts; a necessary adapter escape hatch needs a narrow scope and a reason. Use discriminated unions for meaningful state transitions. Do not conflate transport data, database rows and UI models.

Use camelCase for variables/functions/DTO properties, PascalCase for types/Vue components, SCREAMING_SNAKE_CASE for immutable process constants and snake_case for SQL columns. Use names that describe behavior and units (`leaseUntil`, `timeoutMs`), not vague `data2`/`tmp`. Named exports are preferred except framework configuration conventions.

Keep functions cohesive. Extract repeated logic or separate responsibilities, not trivial wrappers solely to increase file count. Explicitly handle promises, cancellation and cleanup; do not swallow errors. Configuration comes from a validated boundary, not scattered environment reads. Error responses are safe and useful; provider bodies and tokens are never returned or logged.

## Formatting and comments

Prettier is the only formatter: two spaces, semicolons, single quotes in JS/TS, trailing commas, 100-column target, LF, final newline. Vue single-file components use `<script setup lang="ts">` and named, accessible controls. Do not compress routes, conditionals or SQL workflows onto one line.

Comments explain _why_ something exists, especially authorization, idempotency, transaction ordering, timeout ambiguity and cleanup. Exported ports and nonobvious public operations should document guarantees, errors and side effects. Avoid restating a function's name or retaining dead commented code. TODOs must name the missing behavior and the condition for completing it; do not describe planned work as implemented. Product copy is Czech; code identifiers and engineering comments are English for consistent public-core reuse.

## Persistence and external effects

Parameterize SQL. Every tenant object is scoped server-side; enforce relationships in SQL as well as application checks. Keep transactions short and avoid network calls while holding broad database locks. Publish work durably before acknowledging provider progress. Claims have ownership, expiry and renewal. Recheck authorization and revisions immediately before an external effect.

A request sent to a provider is not proof of completion. An ambiguous failure produces `unknown`, requiring review; retry only where idempotency or definitive nonexecution makes it safe. Audit separates proposal, human authorization, execution attempt and outcome. Content is untrusted text, including names, quotes and model output.

## UI and accessibility

Use the single AppThemeProvider and semantic tokens. No duplicate raw palettes or remote font/CDN dependency. Loading, empty, error, pending and success are distinct. Text always accompanies status colors. Use native labels, links and buttons, visible focus, keyboard navigation, cancellation cleanup, responsive layout and plain-text rendering. Never show unsupported actions or fabricate successful connection badges.

## Tests and delivery

Test externally observable behavior and invariants: tenant/role isolation, CSRF, duplicate delivery, stale approval, capability mismatch, injection, invalid model output, provider failure/timeout, worker recovery and data persistence. Use injectable provider transports. Real external actions require an explicitly authorized test target.

Required Compose gate: formatter check, ESLint, TypeScript/Vue typecheck, unit/fixture tests and production build. Add integration and browser checks for complete paths; a green build is not browser evidence. Keep fixtures synthetic, assertions deterministic, and tests isolated from the user's pilot data. Do not weaken lint/test rules for convenience; document any precise justified exception at its site.

Never edit historical planning documents just to make status appear complete. Record actual implementation and evidence separately. No public license is granted by this prototype's directory names.
