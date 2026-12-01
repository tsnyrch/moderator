# TalkWarden engineering instructions

Read [code guidelines](docs/engineering/code-guidelines.md) before implementing or reviewing changes. They apply to every app, public package, test and infrastructure file. More specific READMEs explain ownership, never override safety invariants.

## Discovery and preservation

Prefer codebase-memory-mcp `search_graph`, `trace_path`, `get_code_snippet`, `query_graph`, and `search_code` over file search for code discovery. Index the repository first when needed. Use targeted file reads for configuration, Markdown, string literals or graph coverage gaps.
Preserve existing work. No Git reset/stash/index changes, unrelated project changes, global Docker cleanup, or volume deletion. This workspace started without Git; do not imply a clean Git status.

## Implementation and verification

- Keep all local services, dependency installation, builds and automated checks in Docker Compose. Bind configurable host ports only to 127.0.0.1 in 19100–19199.
- Use TypeScript strict mode and runtime Zod validation at trust boundaries. Keep public packages independent of proprietary apps/UI.
- Run `docker compose run --rm checks` and relevant integration/browser scenarios. Fix failures; never suppress checks merely to get green output.
- Keep source readable and formatted with the root Prettier configuration. ESLint owns code correctness; Prettier owns layout. Do not hand-format minified source.
- Comment why, constraints, lifecycle and security invariants. Never narrate obvious syntax, leave unexplained TODOs, log secrets, or preserve chain-of-thought.
- Tenant, role, source capability, content/rule revision and current mode must be checked server-side. A model proposes; deterministic code authorizes.
- Record external action outcomes honestly: succeeded, failed and unknown differ. Never blindly retry an irreversible effect after timeout/crash.
- Update relevant README and acceptance evidence when behavior changes. Distinguish unit/fixture tests from real provider/browser proof.
- Delegate only nonoverlapping file ownership; dependency lockfile, infrastructure and final integration remain with the main agent.
