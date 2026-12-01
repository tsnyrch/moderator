# S1 — disabled by default

Verified locally: `@mastra/e2b@0.16.1` imports under Bun 1.4.4 and TypeScript resolves `E2BSandbox`. Upstream exported options include `network`, `timeout`, `metadata`, `sandboxId`, `reattach`, and `lifecycle`. SDK declarations distinguish `stop()` (pause/snapshot) and `destroy()` (kill and clear resources). `E2BSandbox` constructor and `destroy` method types are compile checked by this package.

Not verified: cloud credentials, actual VM boot, self-hosted endpoint, resource enforcement, egress deny, metadata/LAN isolation, tenant cleanup, orphan reconciliation, destruction, costs. No E2B call is made. `createSandbox()` fails closed. No LocalSandbox or host shell fallback exists. The text workflow has no sandbox/code tools and does not require a VM for each comment.

An implementation may only be enabled after these S1 runtime checks pass. Guest input must contain bounded content and approved program only, no Telegram/DB credentials, mounts, or Docker socket. `stop()` must never be treated as deletion. All cloud use remains optional and separate from Compose.

Sources inspected: https://mastra.ai/integrations/sandboxes/e2b and installed upstream `dist/sandbox/index.d.ts` (network/lifecycle/destroy).
