# TalkWarden dashboard

Inbox filters apply to the full tenant history and the view loads older pages on demand. Sources show the latest successful Telegram sync and a distinct error or stale state. An unknown deletion outcome directs the moderator to check Telegram and offers no repeat action.

Private Vue application: routes own page state, Pinia owns the current authenticated user, and `lib/api.ts` owns same-origin HTTP/CSRF handling. The server remains the authority for roles, tenant boundaries and moderation decisions. UI never stores Telegram tokens or ChatGPT credentials in browser storage.

`packages/ui/src/theme/theme.config.ts` is the single semantic color source. `AppThemeProvider.vue` applies it; the stylesheet defines shared controls. Roboto files are bundled locally. The approved Signal Orange / Ink / Warm Paper palette is used with darker orange for readable button text contrast.

Pages separate inbox browsing, content review, versioned rules, sources, audit, digest and settings. Details render untrusted comments via Vue text interpolation; no `v-html`. Irreversible review actions require an explicit acknowledgement. Automatic mode requires selected capabilities and a source-specific acknowledgement. Device authorization polls only while pending and clears its timer when leaving settings.

Run through Docker Compose (root README): production build, `vue-tsc`, then browser verification at desktop and narrow width. Validate login, source modes followed by a newly imported comment, approval and rejection, audit, supported undo, empty filters, keyboard focus and Codex setup states. Browser UI cannot prove a live Telegram action or completed model login without the user's external account.

Mobile navigation marks the closed sidebar inert so off-screen links cannot receive keyboard focus. Opening moves focus into navigation; Escape returns it to the menu control; selecting a route moves focus to main content. The browser walkthrough checks a visible focused control at 390 px and guards against horizontal overflow caused by long external author names.

Use `sh tests/run-browser.sh` from the repository root. It creates an isolated fixture account and project memberships for the workflow, removes its fixture rows, and writes the report and screenshots to `artifacts/browser/`.

The model selector loads the actual Codex account catalog only for the connected primary administrator. A null selection retains the account default. Pending login/status refreshes preserve unsaved classifier/model edits; failed catalog loads remain explicit and never fabricate model options.

The focused model-selector browser fixture runs with `docker compose run --rm --no-deps browser node apps/dashboard/tests/model-selection.mjs`. It intercepts every account/settings request and checks available model options, explicit/default selection payloads, preservation of unsaved changes, catalog errors, and viewer/secondary-tenant visibility. This is UI fixture evidence, not proof of live model inference.
