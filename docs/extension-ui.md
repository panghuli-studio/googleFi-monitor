# Extension settings page

The reference for the extension UI is `docs/design/mockups/hosted/ext.html` (design commit `c4d6718`) and the actual interaction of its script. Navigation has only Overview, Contacts, Alert history and FAQ; notification and hosting settings use dialogs from the overview header.

## Components and API

Reuses Dialog, RadioGroup, Switch, Checkbox, Menu and Tooltip from React 19, shadcn and Base UI 1.9.0; no second component foundation is introduced. The account SIM count button calls `POST /api/scan {accountId}`; the auto-add switch in the scan dialog saves that account's `autoScan`. Scanning shows only the SIMs missing from that account.

Account refresh uses `POST /api/accounts/:id/collect`; the interval is saved with `PUT /api/accounts/:id {collectIntervalMinutes}`. `null` means off; the options are 15, 30, 60 and 360 minutes, and other minute values inherited from older databases are shown as is. The field comes from the per-account scheduling change; until that API is available, no unknown requests are sent.

Standalone notifications detect the capability through `telegram.transport === 'direct'`. Notifications are turned on only after the token is verified; turning them off keeps the token and contacts. The actual transport comes from the Telegram direct connection change. The existing confirm-yourself entry reuses the real invite and connection state and never fakes a successful confirmation.

The hosting switch opens the 「开启托管」 (Enable hosting) dialog, where you enter the address of your own server (`https` required on the public internet; `http` only for localhost, private networks and tailnet). After clicking 「连接」 (Connect), the background (`POST /api/browser/hosting/pair`, body `{url}`) first requests access to that host, uses `GET /relay/info` to confirm it is a server of this project, then calls `POST /relay/pair/start`. The returned `verificationUrl` must have the same origin as the entered address (the server's `PUBLIC_URL` must match). The dialog shows a 4-digit verification code and polls (`GET /api/browser/hosting/pair`); the user signs in as admin on the server web page, checks the code and confirms, and the server must already have a Telegram bot configured. The device key is stored only in the extension database. With hosting on, the header shows the server address and a 「更换服务器」 (Change server) button, and collection moves to the server; turning the switch off returns to local collection. Contacts remain editable through the paired server connection, and alert history reads server events.

## Builds and isolation

| Build | Output directory | Local database |
|---|---|---|
| `npm run build:extension` (test; the name ends with “（测试）”) | `extension/dist/chrome-mv3` | `monitor-database:test` |
| `npm run build:extension:production` | `extension/dist/production/chrome-mv3` | `monitor-database:production` |

Both directories can be loaded at the same time, and neither reads the other's data. The extension package contains no server address. The legacy `monitor-database` from earlier versions is no longer migrated.

## Mockup checks

`npm run test:design` measures navigation, header, content cards, tables and badges against the latest extension mockup; the old 「基本设置」 (Basic settings) is no longer an extension page.

`npm run test:plugin-ui` checks 375/1280px and light/dark themes in both Chromium and Firefox, verifying that the four navigation items are visible, real legacy intervals are displayed, the server address input, the bot token, token clearing after cancel, and dialog icons. This matrix verifies the component contract against a mocked API; the real extension background is covered separately by `test:extension` and the account and FAQ browser tests. Passing it does not mean installation in the user's Chrome has been accepted.

Two root causes found: at 375px the navigation used the desktop 16px padding and the last item overflowed; it now follows the mockup's narrow layout with 8px padding, 13px font size and 4px gaps. The dialog's `size-8` was overridden by the shared, unlayered `.brand-icon {width:40px}`, measured at 40px in both Chromium and Firefox; a dialog-scoped selector restores 32px without changing the settings page brand icon.

The chart label `100.00 GB` was measured split into two `tspan`s at the space by Recharts, because the fixed 60px axis width was too narrow. The extension now uses `YAxis width="auto"`, already available in Recharts 3.8.0, so the library computes the actual tick width; the matrix also asserts that GB stays on one line and the edge stays inside the chart. The website is unchanged for now.

## Hosted contacts and history

The approved hosted-page reference is `docs/design/mockups/extension/hosted-contacts-events.html` (2026-12-02). Contacts and alert history read the paired server through explicitly scoped `/relay/hosting/*` routes. The extension reuses the website contact dialogs, invitation flow, deletion confirmation and event list. Contact writes require the configuration version captured when the form opened; conflicting writes retain the draft and return 409 rather than overwriting a newer edit.

Both pages identify the server, refresh on entry and periodically while visible, and cache successful responses by server URL and client identity. Failed reads show only that connection's cached data and disable mutations. Switching connections never presents the previous server's data as the new server's response. Hosting credentials cannot access arbitrary administrator routes, and neither bot tokens nor chat IDs are included in the management snapshot.

`node server/test/hosted-management-browser.mjs` exercises a real isolated Chromium extension against the real server API: editing in either client, stale-version rejection with retained draft, add/invite, confirmed deletion, server history and offline cache. It also checks the same bundle in Firefox and WebKit through a simulated extension message bridge, not installed extensions in those browsers. The 24 screenshots cover both pages at 375/1280px in light/dark themes; accessibility checks and table/action clipping assertions run for each view. No real production contact is created or deleted by these tests.

## Local Chrome acceptance

In `chrome://extensions`, open Usage Monitor for Google Fi™ (older installs may show Google Fi Monitor), read **Loaded from**, and retain the original install ID and browser data. Build from the checkout containing the change. Test output is `extension/dist/chrome-mv3`; production output is `extension/dist/production/chrome-mv3`.

If Chrome loads another directory, run `node scripts/sync-local-extension.mjs <absolute-loaded-directory>` from that checkout (add `--environment production` for production). The script backs up the previous bundle and verifies every copied file. Reload the original extension, refresh its settings page, and verify the changed behavior and existing settings in the user's Chrome. Report any missing access or unverified behavior. This acceptance does not authorize store publishing or server deployment.

## Isolated browser-test database fixtures

Browser tests that need historical samples or internal fixture state use `server/test/extension-seed.mjs`. The helper closes extension UI pages, clears alarms, and waits for Chromium to report the background worker as stopped before committing the IndexedDB fixture. It checks that the worker remains stopped through the transaction, then starts it through the extension's request API and verifies the configuration, accounts, sample values and bot name it serves.

Do not write a fixture behind a running worker: its in-memory database remains the previous copy and the next persisted request overwrites the fixture (#204). Public API setup remains appropriate when it can construct the required fixture, as in `environment-browser.mjs`. Chromium preserves the worker target across a stop/restart, so Playwright's worker list or a `close` event is not proof that the worker has stopped; the helper uses the CDP running-status event. No production seed endpoint is added.
