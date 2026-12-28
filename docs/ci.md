# Continuous integration

The PR acceptance target is under five minutes from the workflow's `run_started_at`
to the final `required` check, including runner queueing, installation and builds.
The final check records elapsed time and fails a PR that exceeds 300 seconds.

## PR checks

`dorny/paths-filter` selects jobs through `.github/ci-paths.yml`. Documentation-only
changes run planning and the final checks. Runtime changes run lint, type checks,
unit tests and builds of the web export and both extension environments.
Website builds reuse the web export. Apple and Android release configuration
checks and Docker configuration checks run for affected paths.

Branch protection requires an up-to-date branch and keeps the existing
`playwright 浏览器脚本` check name. That check parses the scripts with
`node --check` and verifies the local test plan. The `required` job checks
the outcome of every planned job, including the site build, and rejects
unexpected skips.

## Local browser acceptance

During development run the relevant scripts on the revision under review.
Use redacted fixtures. Record the commit, command, result and any gaps in
the PR. After installing project dependencies, prepare the builds and run
the local smoke suite from the repository root with Bash and Node 26.

```bash
npx playwright install chromium firefox webkit
npm run build
npm run build:extension:production
node scripts/check-extension-environments.mjs
set -o pipefail
mode=smoke
node scripts/ci-browser-plan.mjs "$mode" | node -e '
  const groups = JSON.parse(require("node:fs").readFileSync(0, "utf8")).include
  for (const { files } of groups) for (const file of files) process.stdout.write(file + "\0")
' | CI_BROWSER_MODE="$mode" xargs -0 node --test --test-concurrency=1
```

Use `mode=full` for all groups before a server release. For website changes,
run `npm run test:site` locally after building to check layout, navigation
and accessibility. Use `npm run test:plugin-ui` for the separate approved
design comparison. Check local fonts when investigating narrow layouts.

## Release checks and store assets

```sh
gh workflow run selfhost.yml --ref main
gh workflow run capture.yml --ref main -f scenes=ios/usage-overview -f request=review-example
```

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
