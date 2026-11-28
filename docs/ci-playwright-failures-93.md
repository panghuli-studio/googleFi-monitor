# Playwright check failures (#93): evidence

Each named failure has an identified cause specific to one revision. Only A3 failed on `main` (push run at `6a1a50d`). A1 and A2 failed on PR #79's merge ref `080ebe5` (head `b9338e7` into base `6a1a50d`) and were fixed by `776a252` on that branch before it merged as `1e9b06a`; they never failed on `main`. A3 is fixed by `6b60ba0`, also an ancestor of `1e9b06a`. The four PR failures (B1–B4) are fixed only on their own unmerged branches. A3 and B1–B4 are behavior mismatches; A1 depends on event ordering (see A1). Part of the apparent intermittence is that different causes hit different revisions, and that until `b9338e7` the browser job had `continue-on-error: true`, so the `6a1a50d` failure produced a green run.

No product or test code changes in this PR: the fixes already exist, and each has a regression line listed under "Regression guards". This covers the reported failures only; it does not show that no other intermittent failure exists.

Labels: **CI log** means the signature appears in the failed-step log downloaded with `gh run view <id> --log-failed`. **Measured locally** means a local run recorded in `docs/validation-evidence-93.log`. **Inferred** means reasoned from code or diffs without a direct measurement.

## Evidence matrix

Run metadata comes from `gh run view <id> --json attempt,conclusion,headSha`. Every listed run has one attempt. Pull request runs test GitHub's merge commit; the CI log shows which one (`HEAD is now at ...`).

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

### A1: a touch tap's open is overridden by Base UI's hover close (fixed in `776a252`)

`AccountPeriodBar` opens its tooltip on touch from its own `onClick` toggle. From the current source: Base UI can deliver a delayed `onOpenChange(false, { reason: "trigger-hover" })` after that toggle, which overrides the explicit touch open. `776a252` ignores `trigger-hover` closes while the last pointer was touch, so the override cannot happen. Inferred, not measured: the delayed hover close comes from the compatibility mouse events a tap emits.

Experiment (measured locally, one run per condition). Same current tree; delete only the `trigger-hover` guard line in `web/src/components/account-period-bar.tsx`; rebuild; run `node server/test/extension-browser.mjs`:

```text
locator.waitFor: Timeout 30000ms exceeded.
  - waiting for locator('[data-slot=tooltip-content][data-open]').filter({ hasText: /^\d+\.\d{2} \/ \d+ GB（\d+%）/ }) to be visible
    at .../server/test/extension-browser.mjs:278:44
```

This is the same file, line and locator as the CI log of run 45935650659. One failing run shows the guard is needed for this test; it does not show that every tap fails without it. The cause depends on the order of the toggle and the delayed close, so its failure rate may vary with timing (not measured).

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

Each PR changed behavior on purpose. The browser scripts on that branch still exercised the old behavior until a later test-only commit on the same branch. None of these PRs or their fixing commits (`7b740f5`, `ccb7da7`, `6dcb88d`, `2932671`, `453f270`) is in `main` yet (measured with `git merge-base --is-ancestor`), so these failures never affected `main`:

- B1 (#92) removed the hosted site's `基本设置` tab. At `6bc30c2`, `web/src/app/page.tsx` no longer contains `基本设置` (measured with `git grep`), while the scripts still click it (`platform-ui-browser.mjs:111` at `6bc30c2` is that click).
- B2 (#86) removed the extension's `基本设置` tab (`extension/src/options.tsx` maps `settings` to `overview`) and changed the connection status button.
- B3 (#85) scheduled collection per account, so the expired-login popup and the popup's background check changed timing.
- B4 (#84) sent Telegram notifications directly from the extension, so the summary sync to the server and the pairing-link error path were removed.

The CI-log signatures name exactly the selectors and assertions these changes removed. Inferred from the diffs (not rerun locally): the mismatches are deterministic. The green runs on each branch are CI-reported results.

## Current `main` (`1e9b06a`), measured locally

Measured locally on a clean tree, once each: `npm run lint`, `npm run typecheck`, `npm test` (226 pass, 0 fail), `npm run build`, and the eight scripts in the CI browser job all exit 0. `docs/validation-evidence-93.log` summarizes these runs (exit codes and failure excerpts); it is not the full output.

## Regression guards on `main`

| Cause | Product line | Guarding assertion |
|---|---|---|
| A1 | `web/src/components/account-period-bar.tsx:37` ignores `trigger-hover` closes after touch | `server/test/extension-browser.mjs:277-280` taps the bar, waits for the open tooltip, taps again, waits for it to hide |
| A2 | Close button wrapped in `IconTip` (`web/src/components/ui/dialog.tsx:64`) | `server/test/telegram-owner-confirm-browser.mjs:109-116` closes the dialog with its Close button and then reaches the status button; Escape closing a dialog: `account-inline-browser.mjs:334-336`; Escape closing a tooltip: `faq-browser.mjs:95-96` |
| A3 | `web/src/components/card-alert-toggle.tsx:32` `closeOnClick={false}` | `server/test/account-inline-browser.mjs:445-452` hovers, clicks the bell, waits for the new tooltip text |

The outside-tap close relevant to A1 is the tooltip's `pointerdown` handler (`web/src/components/account-period-bar.tsx:19-24`), not a dialog. `extension-browser.mjs:277-280` closes the tooltip by tapping the same trigger again; no script asserts the outside-tap close. That handler is unchanged by these fixes and is not a cause of any named failure, so no test is added here.

## Signature check

| Signature | Cause | Reproduced locally with the fix reverted | Passes locally on `1e9b06a` |
|---|---|---|---|
| `extension-browser.mjs:278:44` | A1 | yes, same location | yes |
| `telegram-owner-confirm-browser.mjs:115:18` | A2 | yes, same location (the `b9338e7` script) | yes |
| `account-inline-browser.mjs:452:49` | A3 | yes, same location | yes |
| #92, #86, #85, #84 signatures | B1–B4 | not rerun | not applicable: the changes are not in `main` |
