# Usage Monitor for Google Fi™ extension

Opening the popup first shows the cards and usage saved locally, then checks the existing Google Fi session in the background and uses the account page it just read to sync cards and usage automatically, with no extra scan. Each account's auto-scan switch is respected, and manually deleted cards are not added back. An already open Fi account page helps identify non-default accounts without starting another sign-in. With no local data, a clear detection message is shown; with existing data, the cards and the last update time stay visible. Fi pages for known accounts can be closed, and network errors show a retry instead of a false sign-out. When connecting a non-default account for the first time, open that account's Fi account page first. If the sign-in state looks wrong, opening the popup re-checks it: if the browser is already signed in, the data is read and shown, and a sign-in prompt appears only when the account is confirmed signed out. Notifications are optional; scheduled collection runs without Telegram configured.

A local Chrome extension with per-card usage, a daily usage chart, contacts for primary and secondary cards, one-time invites, Telegram alerts, desktop notifications (once per card, billing period and level; requires the `notifications` permission), limits and thresholds, an event log, and a collection interval setting. The Telegram connection dialog opens only from 「连接设置」 (Connection settings) in the basic settings, never pops up by default, and contains only the Telegram connection; the account list is not affected by pairing progress. Secondary card rows have a manual disconnect button: after confirmation it checks the account and device, sends one request, and re-reads the Fi site to confirm the result; resending is blocked once disconnected or when the result is unknown. Primary card rows show no connection icon. Automatic disconnect is still not released.

## Build and load

Requires Node.js 26 and Chrome 144 or later.

```bash
npm ci
npm --prefix web ci
npm run build:extension
```

Enable Developer mode on the Chrome extensions page and load `extension/dist/chrome-mv3` (run `npm run build` at the repository root first). After later rebuilds, click reload on the extensions page. `extension-spike/` is an early sampling tool and does not replace the full monitor in this directory.

「连接 Google Fi」 (Connect Google Fi) in the popup opens the sign-in guide. After clicking through to the Fi site, choose your account in Google Fi and finish signing in. The extension detects the account home page, verifies it, returns to the settings page and scans the cards; users never enter an account index. To have your own server collect for you, turn on 「托管」 (Hosting) on the extension's overview page and enter the server address (`https` required on the public internet); Chrome requests access only to that address. On the server web page that opens, sign in as admin, check the 4-digit code and confirm. The notification switch only needs your own Telegram bot token. Connecting an unregistered account adds it as a new account (up to 5); for a registered account only the account index is updated.

Both the Fi page and the settings page can be closed; collection keeps running at the configured interval while Chrome is running. Nothing is collected while Chrome is fully quit or the device is asleep. In local mode the extension sends and receives Telegram messages directly with your own bot, so replies to `/usage` and `/daily` need Chrome to be running. After connecting to a self-hosted server, the extension stops local collection and only shows the server's read-only snapshot.

## Local data

Contacts, settings, usage history, the bot token, server connection credentials and pending notifications are stored in the extension's own IndexedDB. When connected to a self-hosted server it only reads the server snapshot. Google sign-in credentials stay in Chrome and are sent with requests directly; cookies are never exported. The UI offers no settings export. Uninstalling the extension deletes the local data; reloading does not.

Appearance follows the system by default and can be switched between light and dark in the header. The popup is for quick viewing; 「问题反馈」 (Feedback) in the footer opens the issue form.

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run test:extension
```

The last command builds the full extension and, in a separate Chromium profile, checks the real extension pages, data recovery after a browser restart, light and dark themes, narrow screens and accessibility. It uses only anonymized samples, never accesses real accounts or sends real Telegram messages. Screenshots are saved in `.scratch/extension-visual/`. Sign-in and collection in the user's real Chrome must be verified separately on site; automated checks do not replace that.

Billing period rollover regression (separate Chromium, anonymized four-card sample):

```bash
npm run build:extension
node server/test/extension-rollover-browser.mjs
```

Checks that a new billing period reports only one day, the summary includes historical usage, sign-in is still recognized and synced when the primary card has no records this period, and only one GET of the account page is sent. On 2026-11-26 recovery of collection for the real four cards was additionally verified in the user's Chrome.

Popup loading regression:

```bash
npm run build:extension
node server/test/popup-refresh-browser.mjs
```

The popup first shows the local usage, then checks sign-in and collects in the background; cards and the last update time stay visible while updating, and failures offer a retry. The test keeps the Fi response pending and checks that the cards are already shown, instead of using a fixed delay threshold as a stand-in for a behavior assertion.
