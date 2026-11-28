# Playwright check failures (#93): evidence

Each named failure has an identified cause specific to one revision. Only A3 failed on `main` (push run at `6a1a50d`). A1 and A2 failed on PR #79's merge ref `080ebe5` (head `b9338e7` into base `6a1a50d`) and were fixed by `776a252` on that branch before it merged as `1e9b06a`; they never failed on `main`. A3 is fixed by `6b60ba0`, also an ancestor of `1e9b06a`. The four PR failures (B1–B4) are fixed only on their own unmerged branches. A3 and B1–B4 are behavior mismatches. A1 is an event order observed in one local run per condition (see A1). Part of the apparent intermittence is that different causes hit different revisions, and that until `b9338e7` the browser job had `continue-on-error: true`, so the `6a1a50d` failure produced a green run.

No product or test code changes in this PR: the fixes already exist, and each has a regression line listed under "Regression guards". This covers the reported failures only; it does not show that no other intermittent failure exists.

Labels: **CI log** means the signature appears in the failed-step log downloaded with `gh run view <id> --log-failed`. **Measured locally** means a local run recorded in `docs/records/2026-11-29-playwright-ci-failures-93.log`. **Inferred** means reasoned from code or diffs without a direct measurement.

## Evidence matrix

Run enumeration (2026-11-29): `gh run list --all --commit <full SHA> --limit 200` returns exactly one run per named commit. For `b9338e783e3fda3aeccced23fb6dbe8fde89045d` it is 45935650659 (`pull_request`, branch `feat/resume-faq`, conclusion `failure`), and for `6a1a50d8b05802e3304c9c152ac798586d918bc5` it is 45935553685 (`push` on `main`, conclusion `success`). `gh run view <id> --attempt 1 --json attempt,event,conclusion,headSha,url,jobs` reports `attempt: 1` for every run in the table below, so there are no reruns to enumerate. In 45935553685 the job `playwright 浏览器脚本` concluded `failure` (step 10 `浏览器脚本`) while the run concluded `success`, because the job had `continue-on-error: true`. In every other run the `playwright 浏览器脚本` job and the run both concluded `failure`, and `lint / typecheck / test / build` concluded `success`. Raw output is in `docs/records/2026-11-29-playwright-ci-failures-93.log`. Pull request runs test GitHub's merge commit; the CI log shows which one (`HEAD is now at ...`).

| Named item | Run (attempt 1) | Revision tested | Failure signature (CI log) | Cause | Fixed by |
|---|---|---|---|---|---|
| `b9338e7` | [45935650659](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/45935650659), PR #79 | `080ebe5` (merge of `b9338e7` into `6a1a50d`) | `extension-browser.mjs:278:44` waiting for `[data-slot=tooltip-content][data-open]` with the usage reading | A1 | `776a252` on PR #79 before merge `1e9b06a` |
| | same run | same | `telegram-owner-confirm-browser.mjs:115:18` `locator.click` waiting for button `/，连接设置$/` | A2 | `776a252` on PR #79 before merge `1e9b06a` |
| `6a1a50d` | [45935553685](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/45935553685), `push` on `main`, conclusion `success` | `6a1a50d` | `account-inline-browser.mjs:452:49` waiting for tooltip `告警已关闭，点击开启`; step reported `account-inline-browser.mjs 失败` but the run passed because of `continue-on-error: true` | A3 | `6b60ba0`, in `main`; `b9338e7` removed `continue-on-error` |
| PR #92 | [46169198204](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/46169198204) | head `6bc30c2` (merge ref not in the failed-step log) | `faq-web-browser.mjs:56:52`, `telegram-status-actions-browser.mjs:135:50`, `web-shell-browser.mjs:57:52`, `platform-ui-browser.mjs:111:56`: each times out clicking tab `/^基本设置/` | B1 | `7b740f5`, `ccb7da7` on the PR branch, not in `main`. Run [46171979563](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/46171979563) at `ccb7da7`: success |
| | [46171194296](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/46171194296) | head `7b740f5` | `platform-ui-browser.mjs:111:56`, `locator.click: Timeout 6000ms exceeded`, waiting for tab `/^基本设置/` (CI log) | B1 | `ccb7da7` |
| PR #86 | [45965106321](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/45965106321) | `6edf472` (merge of `54ea9d3` into `1e9b06a`) | `telegram-owner-confirm-browser.mjs:85:59` waiting for `/未连接后台，连接设置$/`; `popup-refresh-browser.mjs:177:52` clicking tab `/^基本设置/` | B2 | `6dcb88d` on the PR branch, not in `main`. Run [46172532507](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/46172532507): success |
| PR #85 | [45964024165](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/45964024165) | `27b26b0` (merge of `77978b5` into `1e9b06a`) | `extension-browser.mjs:145:73` waiting for button `开始设置`; `popup-refresh-browser.mjs:132:16` `弹窗没有在后台发起登录检测` | B3 | `2932671` on the PR branch, not in `main`. Run [46171094488](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/46171094488): success |
| PR #84 | [45963797645](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/45963797645) | `b3d0fdd` (merge of `083fd6b` into `1e9b06a`) | `extension-browser.mjs:191:10` assertion `插件已向中心同步带权限范围的脱敏摘要`; `telegram-owner-confirm-browser.mjs:96:55` waiting for `无法生成链接` | B4 | `453f270` on the PR branch, not in `main`. Run [46169681493](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/46169681493): success |

## Causes

### A1: a touch tap's open is overridden by the hover close from the tap's compatibility `mouseleave` (fixed in `776a252`)

`AccountPeriodBar` opens its tooltip on touch from its own `onClick` toggle. `776a252` added the guard at `web/src/components/account-period-bar.tsx:37`, which ignores `onOpenChange(false)` with reason `trigger-hover` while the last pointer was touch.

Experiment (measured locally on `1e9b06a`, 2026-11-29, one run per condition, real Playwright input only: `keyboard.press`, `setViewportSize`, `screenshot`, `locator.tap`, `touchscreen.tap`). A temporary patch logged every `onOpenChange` call (`next`, `details.reason`), the `onClick` toggle, each committed `open` state, and the trigger's DOM pointer, mouse, touch, focus and click events, together with whether the trigger was focused and matched `:focus-visible`. The script forwarded these logs and printed phase markers. Commands: `npm run build:extension`, then `node server/test/extension-browser.mjs`. The patch and the logs are in `docs/records/2026-11-29-playwright-ci-failures-93.log`.

Before the first tap, the script focuses each bar with Tab and closes its tooltip with Escape (`reason: "escape-key"` at that moment, `focusVisible: true` on the second bar), resizes to 375 px and takes a screenshot. The first `bars.nth(0).tap()` then produced this order in both conditions (times in ms):

| Order | Guard present (exit 0) | Guard removed (exit 1) |
|---|---|---|
| tap DOM events | `pointerdown` (touch), `touchstart`, `pointerup`, `pointerleave`, `touchend`, then compatibility `mouseenter`, `mousemove`, `mousedown`, focus moves from bar 2 to bar 1 with `focusVisible: false`, `mouseup`, `click` | same |
| toggle | `onClick-toggle` → committed `open: true` (3420) | same (3303) |
| hover close | `mouseleave` → `onOpenChange(false, "trigger-hover")` at 3430, ignored by the guard | `mouseleave` → `onOpenChange(false, "trigger-hover")` at 3314 → committed `open: false` at 3315 |
| result | tooltip seen open; second tap closes it, third tap opens it (again followed by an ignored `trigger-hover` close) | `extension-browser.mjs:282:44` (line 278 without the four probe lines) times out waiting for the open tooltip with the usage reading: the same locator as the CI log of run 45935650659 |

Findings from this run:

- The close that overrides the tap is not delayed. It is a `trigger-hover` close fired by the `mouseleave` that Chromium dispatches about 10 ms after the tap's `click`. The tooltip was open for 12 ms before it closed.
- Focus-visible state is not involved. After the earlier Escape the focus was on bar 2. The tap moved focus to bar 1 without `:focus-visible`, and the only focus-related `onOpenChange` was a `trigger-focus` close on bar 2, which was already closed.
- No `onOpenChange(true)` happened during any tap. The open state comes only from the component's own toggle.
- The outside tap (`touchscreen.tap(8, 400)`) closes the tooltip through the component's `pointerdown` handler (committed `open: false` with no `onOpenChange` before it). Only after that does a `trigger-focus` close arrive from the blur.

Sample size: one run with the guard (exit 0) and one run without it (exit 1, the CI signature). In that one guard-removed run the event sequence above put the `trigger-hover` close after the toggle's open. One run cannot show that the sequence never varies, so it does not rule out timing dependence, locally or in CI. CI ran this check once on PR #79's merge ref, and that run failed. The A1 guard and its assertion are unchanged between `1e9b06a` and `7447bfe` (`git diff 1e9b06a 7447bfe -- web/src/components/account-period-bar.tsx` is empty), so the experiment was not repeated on `7447bfe`.

The instrumentation was removed with `git checkout -- web/src/components/account-period-bar.tsx server/test/extension-browser.mjs`. After a rebuild, `node server/test/extension-browser.mjs` exits 0 and prints no probe lines.

### A2: the first Escape closes the tooltip on the dialog's Close button (fixed in `776a252`)

`6b60ba0` (PR #79) wrapped the dialog Close button in `IconTip`. Inferred from the code: when the dialog is reopened after an earlier keyboard Escape, focus moves to Close and counts as focus-visible, so the Close tooltip opens; the next Escape then dismisses the tooltips, the dialog stays open, and the status button behind the modal is not reachable.

Experiment (measured locally). Current product code plus the `b9338e7` version of `telegram-owner-confirm-browser.mjs` (closing with Escape) reproduces the CI signature on the first run:

```text
locator.click: Timeout 30000ms exceeded.
  - waiting for getByRole('button', { name: /，连接设置$/ })
    at .../server/test/telegram-owner-confirm-browser.mjs:115:18
```

This is the same file, line and locator as the CI log of run 45935650659.

Escape dismissing the innermost layer (the tooltip) before the dialog is layered-dismissal behavior, not a product bug. `776a252` updated the script to close the dialog with its Close button. Escape closing a dialog is still asserted elsewhere (`account-inline-browser.mjs:334-335`, the rename dialog closes and nothing is saved). Escape closing a tooltip is asserted in `faq-browser.mjs:96`.

### A3: clicking the bell closed its tooltip (fixed in `6b60ba0`)

At `6a1a50d`, `CardAlertToggle` used `TooltipTrigger` with Base UI's default `closeOnClick`. The click that toggles alerts also closed the tooltip, and because the pointer had not moved, it never reopened with the new `告警已关闭，点击开启` text. `6b60ba0` passes `closeOnClick={false}`.

Experiment (measured locally). Current tree with only `closeOnClick={false}` removed from `web/src/components/card-alert-toggle.tsx`; rebuild; run `node server/test/account-inline-browser.mjs`:

```text
locator.waitFor: Timeout 5000ms exceeded.
  - waiting for locator('[data-slot=tooltip-content]').filter({ hasText: '告警已关闭，点击开启' }) to be visible
    at .../server/test/account-inline-browser.mjs:452:49
```

This is the same file, line and locator as the CI log of run 45935553685.

### B1–B4: scripts not yet updated for the PR's intended change (fixed on each branch)

Each PR changed behavior on purpose. The browser scripts on that branch still exercised the old behavior until a later test-only commit on the same branch. None of these PRs or their fixing commits (`7b740f5`, `ccb7da7`, `6dcb88d`, `2932671`, `453f270`) is in `origin/main` (`7447bfe`, fetched 2026-11-29; `git merge-base --is-ancestor <commit> 7447bfe` exits 1 for each). `776a252` and `6b60ba0` are ancestors of `7447bfe` (exit 0). These failures never affected `main`. Traced from the code at the failing head. None of them was rerun locally:

- **B1 (#92, head `6bc30c2`).** `git show 6bc30c2:web/src/app/page.tsx | grep -c 基本设置` gives 0, compared with 1 at `1e9b06a`. The settings tab is gone from the hosted page. The four failing lines (`faq-web-browser.mjs:56`, `telegram-status-actions-browser.mjs:135`, `web-shell-browser.mjs:57`, `platform-ui-browser.mjs:111`) each click `getByRole('tab', { name: /^基本设置/ })`, which no longer exists, so the click waits until the timeout. `7b740f5` updated three of the scripts. The second run (46171194296, at `7b740f5`) then failed only at `platform-ui-browser.mjs:111`, the one script it had not updated. `ccb7da7` changed that script.
- **B2 (#86, head `54ea9d3`).** `extension/src/options.tsx` no longer imports or renders `SettingsTab`. Its `基本设置` tab entry was removed, and `#settings` now maps to `overview` (`git diff 1e9b06a 54ea9d3 -- extension/src/options.tsx`). The `未连接后台，连接设置` status button exists only in `web/src/components/settings-tab.tsx:41`, which at `54ea9d3` is still used by the hosted page but not by the extension. So `telegram-owner-confirm-browser.mjs:85` (opening `options.html#settings` and waiting for that button) and `popup-refresh-browser.mjs:177` (clicking the `基本设置` tab) wait for elements that the extension no longer renders. The fix is the test changes merged in through `6dcb88d`.
- **B3 (#85, head `77978b5`).** Automatic collection now reads only accounts returned by `dueAccountIds` (`extension/src/service.ts`, `collectAutomatic`). An account is due only if `accountCollectionAt` is not null and has passed (`server/src/account-schedule.ts` at `77978b5`). That value is null unless `accountReadiness` is ready, and when Telegram is enabled, readiness requires every main-card contact to have a `chatId` (`主卡联系人尚未通过邀请链接接通 Telegram`). Once an account has a round, it next becomes due at `MAX(started_at) + interval`. Neither script's fixture had a connected main contact, and the popup had just collected, so opening the popup started no Fi read. Two assertions waited for a Fi read that never happened:
  - `popup-refresh-browser.mjs:132`. `waitHeld` polls for up to 5 s for a held Fi request and throws `弹窗没有在后台发起登录检测`.
  - `extension-browser.mjs:145`. The expired-session popup waits for `开始设置`, which only appears after a read observes the expired session.

  `2932671` changes only tests: it sets `telegram_enabled` to `0` (so the accounts count as ready) and advances the worker's `Date.now` by 2 h before each popup open (so they become due). It also replaces the single `monitor:collect` alarm assertion with per-account `monitor:collect:` alarms. The fault is a change in eligibility, not a timing race.
- **B4 (#84, head `083fd6b`).** The extension stopped syncing through `TelegramRelay` (`git diff 1e9b06a 083fd6b -- extension/src/service.ts extension/entrypoints/background.ts` removes the `TelegramRelay` import, `syncTelegram`, and the `PUT /api/browser/relay` pairing route and its permission request). So `globalThis.relaySnapshots`, which counts mocked `/relay/snapshot` posts, stays at 0 (`extension-browser.mjs:191`, `插件已向中心同步带权限范围的脱敏摘要`). With no relay pairing request, the pairing-link failure that `telegram-owner-confirm-browser.mjs:96` injects (`failInvite`, expecting `无法生成链接`) is never reached. `453f270` removes the snapshot assertion and rewrites that script for direct Telegram.

The green runs on each branch (listed in the matrix) are CI-reported results at the fixing head. They show that these scripts pass with the updated scripts, and the diffs above show which assertion each fix changes.

## Historical snapshot: `main` at `1e9b06a`, measured locally

Measured locally on a clean tree at `1e9b06a`, once each: `npm run lint`, `npm run typecheck`, `npm test` (226 pass, 0 fail), `npm run build`, and the eight scripts the CI browser job ran at that revision all exit 0. This is not the current gate; see "Validation of this PR" for `7447bfe`. `docs/records/2026-11-29-playwright-ci-failures-93.log` summarizes these runs (exit codes and failure excerpts); it is not the full output.

## Regression guards on `main` (`7447bfe`)

| Cause | Product line | Guarding assertion |
|---|---|---|
| A1 | `web/src/components/account-period-bar.tsx:37` ignores `trigger-hover` closes after touch | `server/test/extension-browser.mjs:278-286` taps the bar and waits for the open tooltip (fails without the guard, see A1), taps again, taps once more, then taps outside |
| A2 | Close button wrapped in `IconTip` (`web/src/components/ui/dialog.tsx:64`) | `server/test/telegram-owner-confirm-browser.mjs:110-112` closes the dialog with its Close button and then reaches the status button; Escape closing a dialog: `account-inline-browser.mjs:334-336`; Escape closing a tooltip: `faq-browser.mjs:95-96` |
| A3 | `web/src/components/card-alert-toggle.tsx:31` `closeOnClick={false}` | `server/test/account-inline-browser.mjs:445-452` hovers, clicks the bell, waits for the new tooltip text |

The outside-tap close relevant to A1 is the tooltip's `pointerdown` handler (`web/src/components/account-period-bar.tsx:19-24`), not a dialog. `extension-browser.mjs:278-286` covers tap-open, second-tap close, tap-open again, and outside-tap close (`touchscreen.tap(8, 400)`, then waiting for the tooltip to hide). The A1 probe shows the outside-tap close goes through that handler. Keyboard focus and Escape on the same bar are asserted at `extension-browser.mjs:243-249`.

## Signature check

| Signature | Cause | Reproduced locally with the fix reverted | Passes locally on `1e9b06a` and on the `7447bfe` merge |
|---|---|---|---|
| `extension-browser.mjs:278:44` | A1 | yes, same locator (instrumented run: line 282 because of the probe lines) | yes, both |
| `telegram-owner-confirm-browser.mjs:115:18` | A2 | yes, same location (the `b9338e7` script) | yes, both |
| `account-inline-browser.mjs:452:49` | A3 | yes, same location | yes, both |
| #92, #86, #85, #84 signatures | B1–B4 | not rerun; traced to the removed element, assertion or eligibility rule (see B1–B4) | not applicable: the changes are not in `main` |

## Validation of this PR

- Earlier reviewed head `e13416ad07ec9b7d845013b785d7607a4d0dc799` (docs-only, before this revision): the coordinator ran `npm run lint:baseline` after the commit and it passed. PR #95's CI on that head concluded `success` for both `playwright 浏览器脚本` and `lint / typecheck / test / build` (CI wait tool: success after 6 polls). These results apply to that head only, not to the revision that adds this section.
- This revision: working tree of `agent/issue-93-a1` after the coordinator merged `origin/main` `7447bfe` (merge commit `71302c3`), with only `docs/records/2026-11-29-playwright-ci-failures-93.md` and `docs/records/2026-11-29-playwright-ci-failures-93.log` modified. Measured locally once each, separately, 2026-11-29: `npm run lint` exit 0 (0 errors, 6 warnings, within the UI baseline), `npm run typecheck` exit 0, `npm test` exit 0 (261 pass, 0 fail), `npm run build` exit 0, `npm run build:extension:production` exit 0, `node scripts/check-extension-environments.mjs` exit 0, and all 11 scripts of the current CI browser job (`environment`, `extension`, `extension-hosting`, `account-inline`, `faq`, `faq-web`, `telegram-owner-confirm`, `telegram-status-actions`, `popup-refresh`, `web-shell`, `platform-ui`) exit 0, 11 of 11, no retries. Output excerpts are at the end of `docs/records/2026-11-29-playwright-ci-failures-93.log`. These are local results, not CI results for the new head; post-commit `lint:baseline` and CI are still pending.
