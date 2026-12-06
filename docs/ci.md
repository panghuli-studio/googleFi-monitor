# Continuous integration

`.github/workflows/ci.yml` runs on PRs and pushes to main; `image.yml` builds the image. The runner depends on repository visibility: while private, the organization's Linux x64 self-hosted runner (labels `self-hosted`, `Linux`, `X64`, `panghuli-lxd`); once public, GitHub-hosted `ubuntu-latest`. A public repository cannot use the self-hosted runner: fork PRs from anyone would execute code on it, and the organization settings do not allow public repositories to use the Default runner group.

The first job installs root, web and site dependencies, runs lint, type checks, unit tests and the web/extension/site builds. The second job (`playwright 浏览器脚本`) installs the Playwright browsers and runs anonymized browser regressions, including the landing and privacy pages through `npm run build:site && npm run test:site`; it never contacts the real Fi site or sends external messages. Each job is capped at 30 minutes. A browser job failure fails the workflow and must not be ignored with `continue-on-error`.

Besides the Playwright dependencies, the browser job (step `Browser fonts`) installs the fonts used on Android phones (`fonts-roboto-unhinted`, `fonts-noto-cjk`) and writes `/etc/fonts/local.conf` so that `system-ui` and `sans-serif` resolve to Roboto first, then Noto Sans CJK SC, then checks the result with `fc-match`. The page font stack starts with `system-ui`, which the hosted image resolves to DejaVu Sans by default. That font is much wider than phone fonts: at 375px the brand name in the header overflows by about 41px and several scripts fail their "no horizontal scroll" check, while Apple system fonts, Roboto and Noto Sans do not overflow. A 375px check is only meaningful with phone fonts, so do not remove this step or loosen the assertions instead. If narrow-screen checks start failing after a runner or image change, first run `fc-match system-ui` on that runner.

`selfhost.yml` deploys once from scratch following the README "Quick start: self-hosted server", proving that a clean machine can follow the docs. On a fresh checkout it runs `scripts/selfhost-smoke.sh`: `docker compose up -d --build --wait` (waits for the health check), then immediately reads `/data/admin-password` with `docker compose exec`, without retries, matching what a reader copying the README would get. It then checks that `/healthz` returns 200, signs in for real with `POST /auth/login` using that password, and checks that the home page returns 200 and `/api/state` returns 401 before sign-in and 200 after, and finally runs `docker compose down -v`. On failure it prints `docker compose logs`. A fresh install has no Fi account and no Telegram bot, so it neither contacts Fi nor sends messages. It runs on pushes to main, on manual dispatch (`workflow_dispatch`), and on PRs that touch `Dockerfile`, `compose.yaml`, the README, `server/**`, `web/**`, `package*.json`, the script or the workflow; docs-only PRs skip it. It is capped at 45 minutes. The self-hosted runner keeps the previous build cache, so the workflow runs `docker builder prune -af` there first to force a full rebuild (the `node` base image may still come from the local cache). When the README deployment steps change, update the script too. Locally you need Docker and a free port 8080; then run `scripts/selfhost-smoke.sh`.

When jobs are stuck in the queue, check the labels, runner online status and running jobs first. If a job never starts and mentions the Actions budget, check `runs-on`; do not treat a job that never ran as a failing test.

## iOS release

`ios-release.yml` is separate from PR verification. An `ios/vVERSION+BUILD` tag
runs a signed TestFlight upload; manual dispatch supports read-only status,
TestFlight, store submission, a complete release, and publication of an approved
version. It uses a hosted macOS runner, fixed Xcode, encrypted signing assets,
a temporary keychain and a non-cancelling release concurrency group. PR events
cannot run it. The ordinary CI also runs the credential-free release configuration
tests on Linux.

See [iOS release automation](ios-release.md) for provisioning, commands, state
protections and actual acceptance evidence. A green PR check does not prove an
Apple upload or submission; each external stage needs its own Apple response.
