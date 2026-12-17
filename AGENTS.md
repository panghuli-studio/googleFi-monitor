# Development conventions

- Server: `server/`, Node.js 26 (LTS) runs TypeScript directly (type stripping), no compile step. Use only erasable syntax (no `enum`, parameter properties, or `namespace`); relative imports carry the `.ts` suffix. `npm run typecheck` only type-checks.
- Frontend: `web/`, Next.js 16 static export + Tailwind v4 + shadcn (Base UI). All UI components come from shadcn; add missing ones with `npx shadcn add`, never hand-write them. The mapping from mockup elements to components is in `docs/design/COMPONENTS.md`, the three-step flow for UI changes is in `docs/design/README.md`, and `npm run lint` blocks hand-written native controls and `<svg>` (the existing baseline `eslint.ui-baseline.json` may only shrink). Before changing Next code, read the relevant docs in `web/node_modules/next/dist/docs/`; see `web/AGENTS.md`. Static export cannot enable `cacheComponents` / `partialPrefetching`.
- Use mature libraries for common capabilities (HTTP: Hono; SQLite: better-sqlite3; metrics: prom-client; Telegram: grammY; browser: Playwright; locks: async-mutex / proper-lockfile).
- Tests: `node:test`, in `server/test/`. Parsers use only the redacted samples in `server/test/fixtures/`; real account pages contain personal data and never enter the repo. Before adding a fixture, replace names, device identifiers, SIM IDs, emails, phone numbers, and account identifiers.
- Manual Disconnect is only available for explicitly confirmed data-only SIMs: verify account and device identity, use the action credentials from the current Fi page, and read the state once before and once after. If the result is unknown, do not resend. Main SIMs are refused; the server automatically disconnects opted-in data-only SIMs after a fresh at-limit reading, with one persisted attempt per SIM per billing cycle. The extension still supports manual disconnect only.
- Collection sends exactly one GET per account to `https://fi.google.com/account` (with that account's `authuser`) and blocks every other request from the page; the collection GET never clicks or submits forms. After a successful server collection, automatic data-only SIM disconnect uses the separate controlled executor with fresh eligibility checks. Explicitly confirmed manual secondary-SIM disconnect goes through a separate, controlled path.
- Logs and pages never output cookies, bot tokens, full SIM IDs, or phone numbers.
- Before committing: `npm run lint && npm run typecheck && npm test && npm run build`.
- Comments only state "why" and constraints that would otherwise be broken.
- Language: code, code comments, docs, and issue/PR templates are English only (user-facing UI text is exempt); Issues and PRs are written in Chinese and English.

## Local Chrome extension build and acceptance

For every extension change you deliver, do the following in order:

1. In Chrome's `chrome://extensions` → Usage Monitor for Google Fi™ (versions installed before the rename show the old name Google Fi Monitor) → Details, read "Loaded from" to confirm the absolute path of the directory actually loaded. The worktree's `extension/dist/chrome-mv3` is only build output; do not assume Chrome is using it.
2. Build from the worktree that holds the change, using that worktree's `package.json` commands. If the build output differs from Chrome's load directory, use the build sync script to back up the old bundle, sync to the verified load directory, and verify every file matches. Keep the original install ID and browser data; never update by uninstalling and reinstalling.
3. Reload the original extension on the extensions page, then open or refresh the options page. In the Chrome the user actually uses, confirm the new entry point or behavior appears and that existing settings are still there.
4. Only after these checks tell the user it is ready for acceptance. Passing standalone browser tests, a successful build, or a matching version number never replace verifying the actual install. If you cannot access the user's Chrome, say explicitly that it is unverified and what blocks it; do not claim the user has loaded the new version.

Local build, sync, and acceptance do not authorize uploading to the store, submitting for review, publishing, or deploying a server; publishing still requires the user's explicit authorization.
