# Package boundaries and license intent

No license is granted by this document. No root MIT license is created, no package is published, and upstream licenses remain unchanged. Intended future licensing requires a separate review.

| Paths                                   | Responsibility                                      | Intended boundary                                       |
| --------------------------------------- | --------------------------------------------------- | ------------------------------------------------------- |
| packages/contracts                      | Zod public schemas                                  | Future MIT core                                         |
| packages/moderation-core                | Pure deterministic policy                           | Future MIT core                                         |
| packages/connectors                     | Capability-aware provider boundaries                | Future MIT core                                         |
| packages/agent-mastra                   | Actual Mastra workflow and classifier ports         | Future MIT wrapper, upstream remains upstream           |
| packages/storage-postgres               | Domain schema, durable queue primitives, migrations | Future MIT core                                         |
| packages/sandbox-contracts, sandbox-e2b | Execution port and disabled SDK probe               | Future MIT wrappers; upstream licensing separate        |
| apps/community-runner                   | Isolated headless public workflow                   | Future MIT entrypoint                                   |
| apps/api, apps/worker                   | Local SaaS orchestration and authorization          | Private application                                     |
| apps/dashboard, packages/ui             | Product UX and theme                                | Proprietary                                             |
| apps/codex-bridge                       | Personal local Codex account integration            | Private pilot integration, not hosted credential resale |

Public packages import only other public packages and upstream dependencies. The community Dockerfile copies only contracts, moderation-core, agent-mastra and the runner, installs its own frozen lockfile, and runs without database or private app imports. This is the executable boundary check.

Mastra is used as a library, not another HTTP service. PostgreSQL domain jobs are the durable recovery authority; Mastra workflow result/run identifiers are recorded there. The prototype does not claim persistent Mastra snapshots or a transaction spanning independent storage engines. No Mastra enterprise auth/editor or E2B cloud instance is used.
