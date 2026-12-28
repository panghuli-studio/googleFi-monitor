# Development conventions

- Server TypeScript runs directly under Node: use erasable syntax and `.ts` relative imports. Architecture and module boundaries: `docs/architecture.md`.
- Design decisions live in `docs/design/DESIGN.md`; store release metadata lives in `docs/store/CHROMEWEBSTORE.md`. Use these paths when skills assume root-level files.
- Before frontend changes, read `web/AGENTS.md` and follow `docs/design/README.md`; use the shadcn / Base UI components mapped in `docs/design/COMPONENTS.md`. The UI lint baseline may only shrink.
- Parser tests use redacted fixtures only. Real account pages and personal identifiers never enter the repository; logs and pages omit cookies, bot tokens, full SIM IDs and phone numbers.
- Collection makes exactly one GET per account to `https://fi.google.com/account` with its `authuser`, blocking other page requests; collection never clicks or submits forms.
- Disconnect uses the separate controlled executor: verify account/device identity and fresh eligibility, never disconnect main SIMs or resend unknown outcomes. Manual actions require confirmation; server automation is opt-in, with at most one persisted attempt per SIM per cycle. The extension is manual-only. See `docs/disconnect-testing.md`.
- Before committing, run `npm run lint && npm run typecheck && npm test && npm run build`.
- Extension build isolation and actual-install acceptance: `extension/README.md` and `docs/extension-ui.md#local-chrome-acceptance`.
- Code, comments, docs and issue/PR templates are English; user-facing UI is exempt. Issues and PRs use Chinese and English.


<!-- studio:governance:start -->
## Studio collaboration

- Read the repository and directory instructions before editing. Keep each PR focused and preserve unrelated changes.
- Validate affected components and report the checks and any gaps. Keep credentials, user records and private infrastructure details out of commits, logs and PRs.
- For shared changes, identify affected clients and release channels. A merge reminder requests a decision. Follow the project's release authorization and verify the published version separately.
<!-- studio:governance:end -->
