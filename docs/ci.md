# Continuous integration

The PR acceptance target is under five minutes from the workflow's `run_started_at`
to the final `required` check, including runner queueing, installation and builds.
The final check records elapsed time and fails a PR that exceeds 300 seconds.

## PR checks

`dorny/paths-filter` selects jobs through `.github/ci-paths.yml`. Documentation-only
changes run planning and the final checks. Runtime changes run lint, type checks,
unit tests, one shared web/extension build and the browser smoke suite. Website,
Apple release configuration, Android release configuration and container checks
run only for their affected files. A container change uses Docker BuildKit's
`--check` and `docker compose config`, without building a complete image.

The smoke suite covers collection, account refresh, cached popup refresh,
disconnected-card visibility, controlled disconnect, persisted settings, pairing
and native hosting policy. It runs in two balanced groups through Node's built-in
test runner. Native layout acceptance retains both platform adapters at 375px in
Chinese/dark mode; the full language, theme, width and browser matrix is separate.
Each browser script runs in its own process, with one script at a time per group.

`assets` builds the web export and both isolated extension environments once.
Browser groups and website checks download that exact run's artifact. Both jobs use the official
Playwright Noble image matching the root lockfile. It includes all three engines
and their Linux libraries. Both consumers skip root install scripts to use
the Linux x64 binary shipped in better-sqlite3 without invoking node-gyp.
Each browser group opens an
in-memory database before running its tests. When upgrading Playwright, verify the corresponding
image tag exists. The font script extracts two checksum-verified Debian packages
directly, avoiding apt index refreshes and runner-specific Ubuntu mirrors.

`system-ui` must resolve to Roboto and Noto Sans CJK SC through
`scripts/ci-browser-fonts.sh`. The hosted runner's default DejaVu Sans is wider
than phone fonts and invalidates narrow-screen comparisons. If a 375px assertion
starts failing after a runner change, check `fc-match system-ui` before changing
layout assertions. Tests use redacted fixtures and never collect real Fi accounts
or send Telegram messages.

The `required` check verifies each job against the change plan. A planned job must
succeed; cancellation, failure or an unexpected skip fails acceptance. An
irrelevant job must be skipped. Branch protection uses this aggregate check and
requires an up-to-date branch. The older check names remain for compatibility
while the new aggregate is introduced.

## Full regression and release checks

```sh
gh workflow run ci.yml --ref main -f full=true
gh workflow run selfhost.yml --ref main
gh workflow run capture.yml --ref main -f scenes=ios/usage-overview -f request=review-example
```

Full regression discovers all `server/test/*-browser.mjs` scripts plus the mobile
hosting-policy script and runs them in four groups. The standalone approved-design
comparison remains available through `npm run test:plugin-ui`; it is not part of
runtime acceptance. New browser scripts automatically enter full regression.
`scripts/ci-browser-timings.json` contains scheduling hints measured from the linked
baseline run; these weights affect ordering only, never coverage or pass/fail.

Run full regression and the Docker quick-start acceptance before a server release.
Screenshots and recordings are requested explicitly for visual review or store
assets, rather than on every PR. Their artifact/scene contract remains unchanged.
The Image workflow publishes main images only after successful CI, and also
supports explicit dispatch and version tags. Image publication and full
installation/capture workflows are outside the PR time budget.

The manual Self-host workflow follows the README on a clean container build,
checks health, generated-password login, and the unauthenticated/authenticated
state API, then removes only its own disposable Compose volume. Update
`scripts/selfhost-smoke.sh` whenever the README quick-start steps change. Run it
locally with Docker and a free port 8080.

## Chrome Web Store

The [Chrome release workflow](store/CHROMEWEBSTORE.md#package-release-automation)
checks the package on relevant pull requests. Store operations require a manual
run on main with the dedicated publisher identity.

## Mobile releases

`ios-release.yml` and `android-release.yml` remain separate, explicitly selected
release workflows with their existing signing, identity and review protections.
PR jobs run credential-free configuration tests only. A green PR does not prove a
store upload, review submission or public release; those stages require their own
platform receipts. See [iOS release automation](ios-release.md) and
[Android release automation](android-release.md).
