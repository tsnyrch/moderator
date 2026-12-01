# Local Codex bridge

Personal local pilot adapter using official Codex 0.167.1 app-server over private stdio. HTTP is internal to Compose; API tenant/role checks authorize account operations. No arbitrary JSON-RPC forwarding. A dedicated named volume stores Codex-managed login; host account files are never mounted.

Device login uses `account/login/start` with `chatgptDeviceCode`, then `account/read` and login notifications. Enable device-code login in ChatGPT security settings if required. Credentials stay out of browser responses and logs. Classification uses a fresh ephemeral thread, bounded input, JSON output schema and independent validation in the worker. Shell/browser/apps/subagents/image/code-mode tools are disabled; unexpected tool requests are rejected and the turn cancelled. The model has a restricted read-only `/empty` sandbox. The bridge has no database or Telegram credentials, host mounts or Docker socket. This is not a claim of microVM isolation or a general hosted subscription proxy.

`CODEX_MODEL` optionally selects an account-supported model; empty uses Codex's default. Subscription rate limits still apply. This adapter is for the user's local pilot, not resale or shared SaaS access. Live inference must be verified after the user signs in; unauthenticated protocol checks are not inference evidence.

Official references: https://learn.chatgpt.com/docs/auth and https://learn.chatgpt.com/docs/app-server .

The pinned0.167.1 protocol uses experimental named permission profiles, validated at startup and read back on thread creation. The `talkwarden` profile only grants `/empty` read access; local instruction/skill discovery is disabled. Retired `readOnly.access` is never sent. `/models` returns the actual paginated account catalog; a classification can request a validated model ID or explicit null for account default. Safe error codes survive the worker boundary. See docs/plans/15-codex-oprava-a-vyber-modelu.md for live verification.
