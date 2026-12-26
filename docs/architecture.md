# Architecture

> This document describes the shared core (collection, parsing, rules, contacts and Telegram), the self-hosted server `serve`, and the local extension. Admin sign-in and deployment are in [operations.md](operations.md).

## Scope

Monitors the primary line and data-only SIMs of a Google Fi account, tracks usage per SIM per Fi billing period, and sends Telegram notifications at thresholds. All business configuration is edited in the admin pages and stored in SQLite.

After a successful server collection, opted-in data-only SIMs at their limit are automatically disconnected through the verified executor. Each SIM has at most one persisted automatic attempt per billing cycle; failures require manual review and unknown outcomes are never resent. The local extension still only notifies at the limit. Manual data-only SIM disconnect uses a separate controlled path: confirmation every time, main SIMs refused; after verifying identity it sends one request with the action credential from the current Fi page, then reads the account page to verify the result. An unknown result is never resent; see `disconnect-testing.md`.

## Components

One process (`node server/src/cli.ts serve`) contains:

| Component | Files | Role |
|---|---|---|
| HTTP server | `server/src/api.ts` | Static admin pages (`web/out`), JSON API (`/api/*`), `/metrics`, `/healthz` |
| Collection | `server/src/fetcher.ts`, `collector.ts` | Opens the account page with the stored Google session, parses it, and writes readings, events and pending notifications in one transaction |
| Parsing | `server/src/parser.ts` | Extracts the SIM list, daily usage and billing period from the account page's initial HTML |
| Rules | `server/src/rules.ts`, `events.ts` | Threshold evaluation, deduplication, opening and recovering admin incidents |
| Notifications | `server/src/notifier.ts` | Outbox send loop (every 15 seconds), Telegram Bot API |
| Telegram hub | `server/src/relay.ts`, `relay-protocol.ts` | Extension pairing, invites and chat binding, usage summaries authorized by source, alert deduplication |
| Scheduling | `server/src/service.ts` | Collection timers, staleness check (every minute, independent of collection), in-process mutex and file lock |
| In-page sign-in | `server/src/login.ts`, `cookies.ts` | Xvfb + real Firefox + x11vnc + websockify, shown in the page with noVNC |
| Configuration | `server/src/store.ts` | Validation, saving and versioning of business configuration |
| Metrics | `server/src/metrics.ts` | Reads SQLite on every scrape; never accesses Fi |

The public product website is a separate static build in `site/`: its landing page, approved prototype, media, checks and publication script share this repository with the extension. `site/prepare.mjs` reads the store screenshots and the web build's privacy page from this checkout and generates `site/out/`. Cloudflare Worker `googlefi-monitor-policy` serves that output at `googlefi.panghuli.tech`; it has no access to monitoring data. Deployment credentials and infrastructure routing remain managed by the operator outside this repository. See [site/README.md](../site/README.md).

## Data flow

1. An account's schedule fires (hourly by default on new installs; no collection while the account configuration is incomplete) → take the mutex and the `DATA_DIR/collect.lock` file lock.
2. Headless Firefox (Playwright) opens `https://fi.google.com/account` with the stored cookies, letting only that one top-level document request through and blocking all page scripts and other requests.
3. Parse the HTML. A redirect to the sign-in page, a structure mismatch or missing fields fails the whole round, and no readings are written.
4. In one SQLite transaction: save the refreshed cookies; verify the account binding; compare the SIM list (unconfigured SIMs); write readings per SIM; generate events and pending notifications (`outbox` table) by threshold; open or recover admin incidents.
5. The outbox loop reads pending records, re-checks recipients against the current configuration before sending, then calls Telegram.

The pages and `/metrics` only read SQLite. What accesses Google: scheduled collection, 「立即采集」 (Collect now), 「扫描卡片」 (Scan SIMs), sign-in verification and an explicitly confirmed manual data-only SIM disconnect. What accesses Telegram: the standalone extension's short polling and outbox, the server bot's receive loop and outbox, token verification on save, test messages and command menu sync.

## Data source and parsing

The account page's initial HTML contains a `<span class="YW2M1e" data-d="…">` whose attribute value is an HTML-entity-escaped JSON object of nested arrays without field names. The parser searches by shape rather than relying on fixed full paths:

| Data | Location and shape |
|---|---|
| SIM list | Array elements shaped like `[null, [null, [[null, [lang, [null, name]]]], [[null, [lang, [null, subtitle]]]]], […position 26: [id]], null, null, [null, type code, _, account id]]`. Ids starting with `device-` are SIMs; others (such as `sirius-7`) are subscriptions and ignored |
| Removed devices | SIM list elements without an id that contain the text `(Removed device)` (subtitle `Inactive`). After Fi removes a device, its original id and name disappear from the whole page and only this kind of entry remains. Only counted (`removedDevices`), never treated as a SIM. Observed on a real page after a data-only SIM was disconnected on the Fi site (2026-11-30); the nesting position has been seen in only that one page, so it is matched by text |
| Account id | Position 4 of the last segment of a SIM list element; must be the same for all SIMs |
| SIM details | `["device-…", [["en_US", "Device details"], …]]` |
| SIM type | A SIM whose details contain the text `Data-only SIM` is secondary; otherwise primary |
| Raw usage records | Arrays with `1` at position 0, the account id at position 5, and at position 6 a value that equals the SIM id once prefixed with `device-`; position 1 of the array at position 2 is the total, position 20 is the daily usage array, positions 10 and 11 are the billing period start and end in Unix seconds. When this structure exists it is used: the billing period with the latest start among device records is chosen first and historical periods are not mixed in; SIMs with records must have daily sums equal to the total and a consistent account and period; SIMs without records count as unused only when the page explicitly shows zero and another SIM provides a verified period; duplicate records must agree and are never added up twice |
| Chart daily usage | Old pages without the raw record structure use `[["en_US", "Daily"], null, [[null, timestamp array, series array, …]]]` in the details. Timestamps are 10-digit Unix seconds at midnight (Pacific time); series elements are `[null, index, [lang, name], values array, …]`, named `Device` or `Tethered devices` |
| Billing period end | Position 11 of the raw record; old pages use `[[null, [lang, [null, "Cycle ends<br><b>N days</b>"]]], "10-digit timestamp"]`, end exclusive |
| Billing period start | Position 10 of the raw record; old pages use the first entry of each SIM's `Daily` timestamp array, which must be the same for all SIMs |
| Displayed value | The display text of the `Device` row in the details (such as `0.18 GB`), saved as is |
| Account summary | The `All devices` / `Tethered devices` series under "Your daily activity"; parsed only, not used in calculations |

Validation: timestamps are 86400 seconds apart (±3600 allowed on daylight saving change days); value arrays have the same length as the timestamps and are all non-negative; the billing period is 27–32 days. If anything fails, the error 「账户页结构无法识别」 (account page structure not recognized) is reported, the 「卡列表核验失败」 (SIM list verification failed) admin incident is opened, and no readings are written this round.

Some family plans' initial HTML contains a 20-day all-zero chart template and no Cycle ends text; the template's first and last days do not represent the actual billing period. Daily timestamps in raw records are generated day by day from the explicit period start by Pacific local date, and the explicit start and end must span 27–32 Pacific local days. For an ongoing period, the daily array contains only the reported dates (possibly just 1 day), must not exceed the full period, and is not padded with zero usage for future dates. Duplicate records for the same device and country within the chosen period must still match exactly. Date handling uses the runtime's built-in Temporal API, which requires Node.js 26; the extension requires Chrome 144 or later in testing. Raw record mode does not read hotspot usage or the account summary from the template; both return `null` and are not recorded as 0.

A newly activated SIM may already appear in the list without any raw usage records; this has been observed. The user confirmed that no detail means no usage: when that SIM's details explicitly show 0 GB / MB / KB / B and another SIM on the same account provides a consistent, verified explicit billing period, the SIM records zero usage for that period. When a new billing period starts, the displayed value may also be cumulative across periods. Under the user-confirmed "no detail means no usage" rule, if a device has no record for the current period and every non-zero summary can be explained, at the page's precision, by ended, complete, non-overlapping historical records, the current period is recorded as zero; historical copies count once. This relies on Fi omitting detail for unused devices; matching the summary precision alone does not prove an exact zero. Unexplained non-zero summaries, corrupt or conflicting historical records, or the absence of any verified period still fail, and the chart template is never used to generate a period. See the [extension field test notes](extension-spike-findings.md).

A SIM's id in the list can also differ from its usage record: on 2026-12-01 a data-only SIM was observed with no record under its own id, while its device details referenced another record at `[1][1][0][2][3][1]` whose usage matched the displayed value. The referenced record is used only when the SIM has no record under its own id, the referenced record exists, and it does not belong to another SIM in the list; otherwise the zero-usage rule above applies or the whole round fails.

When the page data object contains block `4`, raw usage records are identified only from that block's device totals. Billing usage breakdowns also match the record shape, but must not be mixed with device totals as duplicates, let alone added up again. Records in this block can split one device and cycle by country (`[4]`, for example `CN` and `HK`). After validating every component, identical copies for each device/cycle/country count once, and distinct countries are summed by Pacific calendar day. Unequal reported prefix lengths use zero only for the missing days of a country component, up to the longest reported prefix; future days beyond that prefix are not generated. Conflicting copies within one country, different cycle ends, invalid country codes, or a mixture of unclassified totals and country components still fail the whole round. The same deduplication and country summation apply when validating complete historical periods. When the total source is empty or missing devices, records are not filled in from other blocks or the chart template. Old pages without block `4` keep the original record identification.

### Usage accounting

- Data-only SIM usage this period = sum of that SIM's `Device` series. `Tethered devices` is saved separately and not added to usage; whether the two overlap is unconfirmed.
- Main SIM usage this period = sum of the `Device` series of every phone this period. `main_device_usage` keeps the latest contribution per local SIM ID, billing period and device id; repeated collection or switching back to an old phone only updates that contribution and never adds it twice. When an old device no longer appears on the page after a phone change, its last reading is kept; on upgrade, the table is initialized from the latest main SIM reading per period in the old database. A new billing period does not carry over old contributions.
- The main SIM, each data-only SIM and the account summary are stored separately and never added to or subtracted from each other. Once an old phone leaves the list, delayed traffic it has not reported yet cannot be added, so the summary may still be lower than the carrier's final billing; a new phone's 0 GB is never treated as resetting the primary line's period.
- Values are handled in bytes. The units and display conversion were inferred from page samples, not confirmed by any published carrier protocol.
- 1 GB is converted as 1024³ bytes: two readings on the account page, 189,246,221 and 193,378,205, both display as `0.18 GB`; rounding with 1024³ gives 0.18 for both, while 10⁹ would display 0.19. A newer non-zero data-only SIM sample reads 138,361,312 raw and displays `0.13 GB`; with 1024³ it rounds to 0.13 and with 10⁹ to 0.14, further supporting this convention. Limits, thresholds, pages and metrics all use the same conversion. Data amounts are always rounded to two decimals (web and popup use `web/src/lib/format-gb.ts`, the server uses `formatGb` in `rules.ts`); limits are shown as is and percentages are rounded.

### SIMs and accounts

- Data-only SIMs are bound by `fi_device_id` (`device-…`); names and order do not affect notification routing.
- The main SIM represents the single primary line under the bound account, not the phone hardware. When an old device disappears from the complete list and both the configuration and the page have exactly one main SIM, collection updates the device binding automatically, keeping the local SIM ID, name, contacts, limits, thresholds, historical readings and alert deduplication records. The update creates a configuration version; scanning also shows the new device as the existing main SIM instead of adding it again.
- Automatic re-binding happens only when the account id matches the existing binding, the new device is not bound to another SIM, and the old id has completely disappeared from the complete list. Without an account binding, with multiple candidate main SIMs or with an identity conflict, nothing is re-bound and admins keep being notified about unconfigured SIMs / collection failure. Data-only SIMs do not use this rule.
- SIM `id`s (such as `main_01`, `data_01`) are generated by the program, used as metric labels, and contain no sensitive information.

## Rules

| Rule | Implementation |
|---|---|
| Thresholds | Warning usage = limit × warning %, with 0 < warning % < 100; reaching the limit is the second level ("action" level, fixed at 100%, not configurable). Defaults are 10 GB and 90%; the auto-disconnect switch defaults to on for data-only SIMs and off for main SIMs |
| Limit reached on first reading | Only the limit-reached event is generated; no catch-up warning |
| Per-SIM deduplication | Event key: SIM + period start + level; the notification key adds the recipient. Sent once only; failures are kept for retry |
| Usage drops | Sent events are not retracted or resent; a new billing period recalculates |
| Recipients | Warnings and limit-reached go to the SIM's contacts; data-only SIMs reaching the limit also go to admins; one message per person |
| Re-check before sending | Recipient no longer a contact of the SIM or an admin, contact not connected to Telegram, or unconfigured-SIM incident closed → cancelled, not redirected |
| Unknown values | On expired sign-in, structure change, account mismatch or a SIM missing from the list, 0 is not written; the last reading is kept and the page shows 「无法更新」 (Can't update) |
| Staleness | Measured from the last successful collection, or for SIMs that never succeeded, from when they were first added to the configuration; stale after 2 × collection interval + collection timeout. Decided by an independent check every minute |
| Re-evaluation | After saving configuration and on process start, each SIM's latest reading that belongs to the current period and is not stale is re-evaluated, without accessing Fi |
| Persistence | A round's readings, events and pending notifications are written in the same transaction; if the process exits at any point, a restart never leaves "readings without events" |

First identification: for installs that have not identified an account yet, the first successful read of the account page names the account with the account ID from the page (no separate scan step); after sign-in completes, the UI starts a collection directly and SIMs are added right away.

New SIMs and ignoring: when the account's 「自动扫描」 (Auto scan) is on (the default), collection adds unconfigured SIMs with default values (limit 10 GB, warning 90%, data-only SIMs auto-disconnect at the limit by default, main SIMs do not) and no longer sends the unconfigured alert; when off, it only alerts and the user adds SIMs by scanning. SIMs the user deletes are recorded in `ignored_cards` and later scans do not add them back; after restoring an ignored SIM (`POST /api/ignored/:fiDeviceId/restore`), the next collection adds it again. When the account's 「识别联系人」 (Detect contacts) is on (the default), `tg-<Telegram username or numeric ID>` in a SIM name (including the main SIM, whose contact is the admin; case-insensitive, 5–32 letters, digits, underscores) links the SIM to an existing contact with that username or ID, or creates a new unconnected contact; the username or ID alone does not create a chat, and the contact still has to connect through an invite link. Account switches are changed with `PUT /api/accounts/:id` (`autoScan`, `detectContacts`, `openLogin`; the last lets the extension open the sign-in page when sign-in expires), and the same endpoint also changes `name` and `planGb`. `planGb` is the Google plan data the user enters (integer 1–10000 GB; `accounts.plan_gb` is nullable, `null` or an empty string clears it, invalid values return 400), and every account in `GET /api/state` includes it; the period usage bar in the overview account header uses it as the denominator, falling back to the sum of the account's SIM limits when unset. The server and the extension share the same migrations (`server/src/schema.ts`); after upgrading, existing accounts have an empty `plan_gb`.

Refresh intervals are stored per account: `PUT /api/accounts/:id` accepts `collectIntervalMinutes: null | 15 | 30 | 60 | 360`, where `null` turns automatic updates off, and accounts in `GET /api/state` return the same field. `accounts.collect_interval_minutes` stores off internally as `0` and uses SQL `NULL` to inherit the legacy global `interval_hours`, so upgrades keep existing 6-hour or custom minute values. The legacy global configuration and `/api/collect` remain available for old clients, and changing the legacy global interval only affects accounts that still inherit it. Once an account interval has been set explicitly, global changes no longer affect it.

Each account's next automatic collection is the start time of its last attempt plus its interval; failures follow the same interval. The server sets a timer for the earliest due time, and the extension keeps a separate Chrome alarm per account; after taking the mutex, the due time and off state are checked again, so stale or duplicate triggers cause no extra reads. `POST /api/accounts/:id/collect` manually reads only the given account regardless of automatic updates being off, and a manual attempt also resets the next automatic collection time. After a browser restart or wake from sleep, only accounts already due are collected; missed rounds are not replayed. `npm run build:extension && node server/test/account-refresh-browser.mjs` verifies real alarms and single-account reads with anonymized pages in a temporary Chromium profile, without the personal Chrome sign-in session.

Accounts with automatic updates off raise no collection staleness alerts and are not checked for sign-in or scanned when the popup opens; the first connection and an explicit sign-in verification by the user can still read once and reuse the page to sync SIMs. When the popup or overview opens, healthy accounts are checked only if due and never collected early; accounts recorded as signed out or never verified are read again immediately, and no sign-in prompt is shown before the result arrives. A fresh install tries open Fi tabs first, then `authuser` 0–9 in turn and adds every Fi account it reads (up to the account limit); it skips Google accounts without Fi and indexes that redirect away from the account page (a Google account without Fi is redirected too, and may come before the Fi accounts), and stops when the network fails or an index serves an account that is already added. "Add Fi account" reads `authuser` 0–9 once each without adding anything, with the same stopping rules, and lists the Fi accounts found by email (the page's `oPEP7c` value or account button label; SIM names when neither is present), marking those already added. Only the accounts the user picks are added, and each index must still serve the picked account, since Google renumbers accounts when one signs in or out. When it finds no Fi account it opens the Fi sign-in flow instead. Auto scan happens only with actual collection; manual scanning is an explicit action. When the extension has `browser_hosting_enabled=1`, all local collection, scanning and sign-in reads are refused and the account collection alarms are cleared; a background restart also clears leftover collection alarms and rebuilds them from the current configuration. After automatic updates are turned off, old samples used to re-evaluate configuration are still bound by the legacy global collection validity, so old readings do not keep producing threshold alerts indefinitely; a manual refresh by the user still evaluates new samples normally.

The collection staleness threshold is twice the account interval plus the collection timeout; web status, hosting summaries, SIM metrics and notification checks use the same rule. The legacy global interval metric keeps representing the compatibility default.

Collection is per account: each account reads the account page once with its own `authuser`, with its own `rounds` row and transaction. On account mismatch, the current account stops and asks to reconnect, without probing other `authuser` values. Billing periods, daily usage, sign-in state and account-level alerts are independent, and one account's failure never rolls back or blocks another. Account-level metric values carry an `account` label (last 4 digits of the account ID).

Admin incidents (opened once, recovered once, notified again if they recur): account-level incidents go only to that account's admin; others go to all admins.

| Incident | Key | Opens | Recovers |
|---|---|---|---|
| Google sign-in expired | Account (that account's admin) | The account page redirects to the sign-in page | Next successful read or sign-in |
| Account does not match binding | Account | The page read with the account's authuser belongs to another account, and the other authuser values (up to 5 more tries) do not find it either | The read matches; when found, the new authuser is remembered |
| SIM list verification failed | Account | Structure not recognized or read failed | Next complete read |
| Single SIM collection failed | SIM | The SIM cannot be read for two consecutive rounds (except data-only SIMs determined to be removed in Fi, see below) | The SIM's next success, or it is determined to be removed |
| Collection stale | Account | Some SIM is stale | All recovered |
| Unconfigured SIM | Device id | In the list but not in the configuration | Added to the configuration, or no longer in the list |
| Notification permanently failed | Contact | Telegram returns 4xx (except 429) | A test message to that contact succeeds, or they reconnect with a new invite link |

Data-only SIMs disconnected or removed in Fi: after the account page parses completely, if a SIM is still in the list with status `Inactive` or `Disconnected` (the same set of status values as the manual disconnect check), or if the number of the account's configured SIMs missing from the SIM list (including those already marked disconnected) does not exceed the number of 「已移除设备」 (removed device) entries, the data-only SIMs among them that are not yet disconnected are determined to be disconnected in Google Fi: `cards.disconnected = 1` is set, the SIM's single SIM collection failure incident is closed, a `card_removed` is recorded, and the SIM is no longer counted as failing, collected or alerted. When more SIMs are missing than there are removed entries, they are all handled as single SIM collection failures. Main SIMs are excluded: a phone change also leaves a removed entry, which the main SIM phone change logic handles. When a disconnected SIM reappears in the SIM list with a normal status, `disconnected` is cleared and collection resumes that round.

Alert history (the `events` table; the 「提醒记录」 (Alert history) page and `GET /api/events` list only these eight `kind`s, constant `EVENT_KINDS`; records errors, recoveries, billing period changes, manual and automatic disconnect results and SIMs disconnected in Fi, but not normal usage):

| `kind` | Meaning | Dedup key | Notification |
|---|---|---|---|
| `card_warning`, `card_action` | SIM reached the warning threshold, limit | `card:<card>:<period start>:<level>` | Sent to contacts (for data-only SIMs at the limit, also admins); the extension shows a desktop notification |
| `incident_open`, `incident_recover` | Admin incident opened, recovered (see table above) | `incident:<key>:<seq>:open/recover` | Sent to admins; the extension shows a desktop notification on open |
| `card_disconnect` | Success, failure or unknown result of a manual or automatic data-only SIM disconnect | None; one per controlled operation | Automatic results go to the card contact and account admin; manual results have no separate notification |
| `cycle_start` | New billing period started (title includes the account name, text 「所有卡用量归零」 (all SIM usage reset to zero)) | `cycle:<account>:<period start>`, one per account per period | No Telegram, no desktop notification |
| `notify_blocked` | An alert couldn't be sent: a SIM reached a threshold or limit, but the contact is unknown (the SIM has no contact and no admin can stand in) or not connected (no recipient has a chat) | `blocked:<card>:<period start>:<level>`, independent of the `card:` key | No notification of any kind, only recorded |
| `card_removed` | Data-only SIM disconnected or removed in Google Fi and marked disconnected (see above) | None; no further checks once marked disconnected, and another entry is recorded if it reappears with a normal status and is disconnected again | No Telegram, no desktop notification |

Before collection writes new readings, `cycle_start` compares the largest period start among the account's existing SIM readings with the new readings and is written only when the new start is later; an account's first reading does not write it. `notify_blocked` is recorded only when Telegram is enabled (with Telegram off no alerts are sent, so nothing counts as blocked); when a SIM's `alertsEnabled` is false, `evaluateCard` skips it entirely and nothing is recorded (after unmuting, the current period is re-evaluated). If the contact is later added or connected, `card_warning`/`card_action` is still generated and sent under the original rules, and the earlier `notify_blocked` stays as history.

Temporary Telegram errors (network, 429, 5xx) are retried with backoff starting at 30 seconds, doubling, up to 1 hour. Without a token nothing is sent; notifications stay pending and the page shows a hint.

## Configuration

- The only environment variables are `DATA_DIR` (default `/data`), `LISTEN_ADDR` (default `127.0.0.1:8080`) and the optional `METRICS_ADDR` (serves `/healthz` and `/metrics` on a separate port only).
- Everything else (Google sign-in session, Telegram token, account binding, SIMs, contacts, admins, limits, thresholds, collection interval and timeout) is stored in SQLite and edited in the admin pages.
- Every save of the whole configuration creates a new version (incrementing number, time, change summary, snapshot); saves carry the version the page was opened with and are rejected if the database has been updated since. Events record the version, usage, limit and threshold at trigger time.
- During first-time setup, admins and SIM contacts may be missing; while anything is missing the state is "pending configuration" and scheduled collection does not start.
- Tokens are write-only and never echoed; the page shows only the last 4 characters.

## Contacts and the Telegram bot

- The standalone extension uses the user's own bot and needs no backend. `DirectTelegram` calls `getUpdates`, `sendMessage` and the command menu APIs through the browser entry of grammY 1.48.0, reusing `handleIncomingMessage`, invites and contact permissions. While Chrome runs, `BrowserMonitor` keeps one continuous long poll (`getUpdates` with `timeout:25`, request abort at 29 s) so replies go out within about a second. Chrome stops an idle extension service worker after 30 s and a worker whose `fetch()` response takes over 30 s ([service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)); calling an extension API resets the idle timer since Chrome 110, so the loop calls `runtime.getPlatformInfo()` every 20 s. The poll runs outside the monitor lock and behind its own mutex, so collection is never blocked and only one `getUpdates` is in flight. Errors back off exponentially (2 s doubling, capped at 5 min, persisted in `telegram_backoff` so a restarted worker honours it). Turning on hosting, turning Telegram off or replacing the token aborts the held request. The 30-second `monitor:telegram` alarm stays as the fallback that restarts the loop after Chrome stopped the worker; the settings page can call `/api/browser/poll` for an explicit poll, which also ends a backoff. No long-running `Bot.start()`: offsets and replies are persisted by `DirectTelegram` itself.
- The user's own token is stored in local SQLite / IndexedDB and the UI shows only its last 4 characters. It leaves the device only when the user turns on hosting: then it is handed to the user's own paired server together with contacts and SIM settings, and turning hosting off takes the bot, bindings and offset back (see [hosting.md](hosting.md)). Standalone mode needs the user's own bot and does not go through a backend. `TelegramRelay` is used only as the backend connection when hosted (pairing, reading the hosted snapshot, pausing relay for that client); hosting pairing `pair(…, { telegram: false })` does not touch the local bot token, contact bindings or pending messages. Its Telegram summary sync and relay send code are not on the extension's runtime path. Hosting synchronization also completes a pending handover when hosting was already enabled by an older extension. A successful handover is recorded for the paired server URL and client identity, separately from bot ownership: a bot already configured on the server needs no repeated handover and is not owned by the extension. Turning hosting off clears the completion record. Maintenance synchronization and the hosting switch share the monitor lock, so leaving hosting waits for a pending transfer before taking the bot back. Failed handovers remain incomplete and surface through the hosting error; the next maintenance sync attempts the unfinished transfer without resuming local polling.
- `telegram_offset`, invite bindings and pending replies in `telegram_replies` are updated in the same SQLite transaction and persisted before the next poll acknowledges progress. Processed updates are deduplicated by `update_id`; replies are split at line ends into parts of at most 4000 characters (Telegram's limit is 4096), each persisted as it goes; temporary failures are kept for the next wake-up and permanent failures end retries. `/usage` and `/daily` are regenerated with the current permissions right before sending, so revoked bindings never receive stale usage.
- Telegram offers no idempotency key for `sendMessage`. If the process exits right after Telegram accepted a message but before it was confirmed locally, a retry may send a duplicate; we do not claim exactly-once delivery across the network and the local database. SIM event deduplication and persisted sent records keep reusing the original outbox.
- Changing the token cancels old invites and pending alerts and clears chat bindings, verified usernames, receive progress and the reply queue; contacts must be invited again. Saving the same token does not clear bindings. Configuration, message receiving and the outbox share a local mutex, so the identity never switches while updates from the old bot are being processed.
- `PUT /api/telegram/enabled {enabled}` controls notifications; turning it off keeps the token and contacts and stops polling and sending. Hosting state `browser_hosting_enabled=1` clears the local collection and Telegram alarms, and queued local events are not sent either. The maintenance alarm remains active to synchronize server snapshots and complete pending handovers. When hosted, the bot configured on the server handles notifications.
- Invites in group chats and supergroups are never redeemed, and the bot leaves the group; only private chats take part in invites and usage queries. The only real permission comes from the `chat_id` of a redeemed invite.
- The admin is the main SIM's contact.
- Contacts are created in the page (name + linked data-only SIMs), and `chat_id` can only be written by an invite link: the page generates `https://t.me/<bot>?start=<token>`, the other person opens it and presses Start, and when the bot receives `/start <token>` it binds that chat to the contact and replies with a confirmation. A t.me link cannot restrict who opens it, so the sender is checked before binding: if the contact has a `tg_id` (or a linked SIM name contains `tg-<username or numeric ID>`), a mismatch is refused and the link stays valid; if neither exists, whoever opens it is bound. The same verified chat can reconnect after renaming. While an invite is pending, the page refreshes the state every 3 seconds.
- Invite tokens are valid for 7 days and single-use; each contact has at most one valid link at a time, and regenerating invalidates the old one. The database stores only the token's SHA-256.
- Unconnected contacts receive no notifications. Notifications are optional; whether the main SIM has a contact or is connected does not affect scheduled collection. When an account has multiple main SIMs, collection for that account is still paused.
- A contact's Telegram username is stored in `contacts.tg_id`, and its source in `contacts.tg_source`: `verified` (returned by Telegram on invite redemption or hub sync, and refreshed from every later message the connected chat sends to the bot, so a Telegram rename shows up; a message without a valid username keeps the recorded one, and a new name already used by another contact is not taken over and is logged by contact key; can only be overwritten by a new verified result; relay contacts of standalone extensions are refreshed the same way), `manual` (entered by the user on the contacts page via `telegramUsername` in `PUT /api/contacts/:key`; `@` and spaces stripped and lowercased; 5–32 letters, digits, underscores, not all digits, not a duplicate of another contact; an empty string clears it), or `name` (detected from `tg-<username>` in a SIM name, likewise treated as unverified when saved). A `verified` username cannot be changed or cleared manually. Usernames are used for display, for linking SIM names to contacts, and for restricting who can redeem an invite link (see the item above); who receives notifications and who is an admin depend only on the bound `chat_id`. Contacts in `GET /api/state` carry `telegramUsername` and `telegramSource` (`verified`, `manual` or `name` when there is a username); the contacts page shows green only for contacts that are connected with source `verified` (or without a username). The migration marks existing contacts with a `chat_id` and a non-numeric `tg_id` as `verified`, others with a `tg_id` as `name`, and conservatively treats indistinguishable ones as unverified.
- The bot runs inside the `serve` process with grammY long polling as the sole `getUpdates` consumer for its token; it restarts automatically after the token is replaced, and if polling is interrupted (for example Telegram returns 409 while the old process is still polling during a rolling deploy) it retries after 30 seconds.

For former links, `telegram_card_history` stores one sample reference per chat and SIM. Reassignment freezes the old entry. Expiring the sample leaves the SIM name without a reading. Migration uses configuration intervals within the current verified chat binding. Access still requires a connected chat.

Bot replies are user-facing and still in Chinese; they are quoted with English glosses. Relay contacts of standalone extensions only have the `/usage` summary their extension synced: their menu leaves `/daily` out and `/daily` replies that daily usage is not shared for extension sources.

| Command | Main SIM contact | Data-only SIM contact | Unconnected chat |
|---|---|---|---|
| `/start <token>` | Connects through the invite link | Same | Same |
| `/usage` | Active SIMs in managed accounts: usage / limit, percentage, billing period (from the latest sample); multiple visible accounts are separated by their overview names, each with its own periods and collection time | Only their own linked SIMs, grouped by account when more than one is visible | Replies 「请使用邀请链接」 (Please use the invite link) |
| `/usage history` | Active and disconnected SIMs in managed accounts, with the latest billing cycle usage and collection time per SIM. Extension relays return their synced summary. | All SIMs linked to this Telegram chat, including disconnected SIMs. Former links show the name and limit at unlinking and the last retained reading from that link | Prompts for an invite link |
| `/daily` | Active SIMs grouped by the latest sample's billing cycle, with one period heading per group; daily rows through collection time omit values rounded to `0.00 GB`; each SIM keeps its full cycle total against the limit, including zero totals | Only their own linked SIMs | Replies 「请使用邀请链接」 (Please use the invite link) |
| `/disconnect <card>` | Server bot: choose an administered data-only SIM, then use its single-use, five-minute confirmation command; uses the existing controlled executor. Standalone/relay-only flows remain unavailable | Replies with no permission | Replies 「请使用邀请链接」 (Please use the invite link) |
| `/remind [on\|off]` | Turns payment reminders on or off for their own linked SIMs; no argument shows the state (off by default) | Same for their own linked SIMs | Replies 「请使用邀请链接」 (Please use the invite link) |
| `/help` and other messages | Lists available commands | Lists available commands | Replies 「请使用邀请链接」 (Please use the invite link) |

### Payment reminders

- A contact opts in with `/remind on` (`contacts.payment_reminder`, off by default); a connected chat whose contact holds a main or data-only SIM can; preferences apply only to that chat's contact records. A SIM Fi reports as disconnected gets none (it does once reconnected, if still within the window); a SIM with alerts turned off still gets one. Config saves keep the flag; when a different chat redeems the contact's invite it is cleared, so a new person must opt in again. Relay contacts of standalone extensions cannot subscribe.
- `queuePaymentReminders` (`server/src/payment-reminder.ts`) runs on the server's 60-second timer and in the extension's `maintain`. From the Pacific calendar day three days before the next cycle begins (`cycle_end` from the latest sample), until the current cycle ends, it records a `payment_reminder` event per subscribed main or data-only SIM with dedup key `payment:<card>:<cycle_start>` and queues one outbox message (`outbox.payment_reminder`, code + params: SIM name, end date, usage so far, no amount) to the SIM's subscribed contact. A cycle beginning on the 25th first becomes due on the 22nd. Calendar-day subtraction preserves midnight boundaries across daylight-saving changes. The unique dedup key makes it once per SIM and cycle across restarts. While notifications are off nothing is recorded, so the reminder still goes out if they are turned back on before the cycle ends. A queued reminder is cancelled when the contact unsubscribes before it is sent. The event kind is not in `EVENT_KINDS`, so it does not appear in the reminder log or as a desktop notification.

### Message language

Events, queued Telegram messages, bot replies, desktop notifications and the errors the pages show come from the catalogs in `server/src/locales/{zh,en}.ts` (i18next, rendered by `server/src/i18n.ts`). The language is the one saved in the `settings` table (`locale_language`, see `server/src/locale-store.ts`): set by the web app, by the extension for its own database, and pushed to the server by a hosting extension. Contacts receive the admin's language.

- `events` and `outbox` keep a catalog `code` and JSON `params` and are rendered when read or sent, so a language change also applies to stored history and to messages still waiting. Rows written before this keep only their stored `title`/`detail`/`text` and are shown as is.
- Params may nest messages and dates (`{ fiDate }` in Pacific time; `{ beijingTime }`, a stored name for a collection time now shown in the time zone the managing browser reported, Beijing time until one does), so dates follow the language too.
- A message the extension has handed to the relay keeps the text it was first sent with: the relay matches retries by dedup key and text.
- Text that comes from outside the catalogs stays as it is: card and contact names, Google Fi status strings and the account-page structure errors from `parser.ts` (that file must stay free of imports).

## In-page sign-in

1. Click 「登录 Google」 (Sign in to Google): the server creates a temporary profile directory and starts `Xvfb`, `firefox-esr` (non-automation mode, opening the Google sign-in page), `x11vnc` (listening on localhost only) and `websockify`.
2. The page shows the browser with noVNC through `/api/login/vnc` (a same-origin WebSocket that the server forwards to websockify).
3. Every 2 seconds the page queries `GET /api/login/status`: the server copies `cookies.sqlite` and `-wal` (the running Firefox holds an exclusive lock on the originals) to look for the sign-in cookie, and once it appears the page moves on automatically; 「登录完成」 (Sign-in complete) can also be clicked manually. Then Firefox is shut down so it flushes to disk, google.com cookies are read from `cookies.sqlite` in the temporary directory and converted into a Playwright `storageState`, and the account page is opened once to verify. Add account starts `POST /api/login/start` without an account id and registers the verified account (up to 5). Re-sign-in includes `accountId` and rejects a different identity without changing any stored session. All processes are closed and the temporary directory is deleted.

Server Google sessions are stored separately in `account_sessions`, keyed by Fi account id. Each independent remote sign-in selects index 0 inside its own session; collection, account scans and explicitly confirmed SIM actions use that account's credentials. Refreshed credentials are saved only after the response identity matches the account. The migration copies the legacy shared session to each existing account, preserving its existing `authuser`; the global setting remains a compatibility source for older imports. Deleting an account cascades to its session. Browser extension local mode still uses Chrome's own signed-in session and indexes; Google credentials are never copied from Chrome to the server.
4. It closes automatically after 15 minutes without screen interaction.

Real Firefox is used for sign-in instead of a Playwright browser because Google often refuses sign-in from automated browsers.

## Security

- Write endpoints check that `Origin` matches this site; WebSockets are checked too.
- `serve`'s `/api/*`, the remote sign-in screen and `/metrics` on the main port require an admin password session (see the [operations doc](operations.md)); the page never shows `chat_id`.
- The database contains the sign-in session and tokens and counts as a credential.
- Logs never print cookies, tokens, SIM IDs or phone numbers.

## Risks

| Risk | Symptom | Mitigation |
|---|---|---|
| Page redesign | The position-based arrays without field names change | Parsing failure reports an admin incident and does not write 0; regression tests with anonymized fixtures |
| Sign-in session expires | The account page redirects to the sign-in page | Admin incident + page prompt to sign in again |
| Sign-in session used concurrently | Google rotates session cookies; when two clients use the same cookies, the old copy may become invalid (guess, see the operations doc) | Write refreshed cookies back to the database every round; use a dedicated sign-in for monitoring, not shared with a desktop browser |
| Usage units | Bytes and the 1024³ conversion are inferred from samples | Verify once a non-zero data-only SIM sample is available |
| Fi data delay | Usage on the website lags by about a day | Noted in notifications and pages |

## Local Chrome extension

`extension/` uses WXT + React and reuses the shadcn / Base UI components in `web/src/components/`. `server/src/api-core.ts` holds the shared Hono API, and `api.ts` only adds the server's static assets; `schema.ts` holds the shared database contract and migrations, with better-sqlite3 on Node and sql.js in the extension. Contacts, invites, thresholds, events and the notification outbox reuse the same business implementation.

The standalone extension background only requests the Google Fi account page and `https://api.telegram.org/`. Google sign-in credentials are managed by Chrome and the extension does not export cookies; the empty sign-in session object in the database only indicates that the user has verified the local account and contains no credentials. The SQLite snapshot is stored in IndexedDB under the extension's origin and returns to the caller only after it is written. The user's own bot token, contacts, configuration, receive progress, reply queue and history are stored in the local database.

Collection and maintenance use Chrome alarms; tasks are restored on background initialization and browser start. Closing the Fi page or the extension popup does not affect scheduled tasks; quitting Chrome entirely stops them, and system sleep and browser scheduling may delay them. Telegram long polling runs continuously while the worker lives, and a separate 30-second alarm restarts it after the worker was stopped; after maintenance finishes, the collection alarm is checked again, so collection resumes after an invite connects without opening the settings page. Notifications are first written to a local persistent outbox, sent directly to Telegram and the result saved one by one; failures follow the existing backoff policy. Chrome alarms may be delayed, so after the worker was stopped the first reply can wait for the alarm.

When the user opens the settings page, the UI reaches the in-memory Hono API through extension messaging, without starting a local HTTP server. The background verifies the sender's extension ID and the extension origin, rejecting other origins and non-`/api/` paths. Extension pages run only bundled local scripts; SQLite's WebAssembly alone uses `wasm-unsafe-eval`, and plain `eval`, inline scripts and remote code are not allowed.

When connecting Google Fi, the extension opens a tab on the Fi site and saves the ID of the settings tab that started the connection, valid for 20 minutes. It listens only for the load-complete event of that Fi tab and takes the account index from the account URL it actually navigated to; once verified, it activates the original settings tab and then shows the scan results for the user to confirm. Users never enter authuser. The listener does not read content from non-Fi sites, and no tabs permission is needed.

SIM display names follow the value Google Fi returns on every successful collection, including for accounts with auto-add of new SIMs turned off. Name sync does not change SIM ids, limits, warning ratios or contacts; identical names do not create duplicate configuration versions. The extension no longer offers a SIM rename input.


### Browser pairing

The extension's hosted-mode write guard permits only POST and DELETE on the exact `/api/browser/hosting/pair` path, so a hosted browser can start or cancel a replacement connection. These handlers are registered after the guard; without this exception, both operations return 409 before reaching them. Other local configuration writes remain blocked while hosted. Cancelling a pending replacement preserves the active connection.

The extension receives a four-digit code and separate device secret from `/relay/pair/start`. The admin-only `/api/pair/:id` view omits the code; the signed-in owner must type the code shown in the extension. Reading a request claims it for that admin session but never approves it. Approval checks owner, pending state, expiry, typed code and explicit confirmation before creating a relay credential. Five incorrect codes deny only that request. Rejection requires the owning session but no code. The device secret authenticates polling and an approved credential is returned once. Pending requests remain in memory for ten minutes; a restart requires starting again.

The website goes directly to the overview on approval or rejection. The extension's copy control writes only the code after a user gesture and announces success; it never copies the device secret, bot token or server credential. Both surfaces use the existing shared InputGroup, Input, Button and tooltip components with translated labels.

### Hosted contact management and alert history

Hosting clients use the existing paired credential for a narrow set of server operations:

| Method | Route | Result |
|---|---|---|
| GET | `/relay/hosting/contacts` | Configuration version, contact display/connection state, safe Telegram status and the existing hosted usage projection |
| POST | `/relay/hosting/contacts` | Create a contact and optionally return its invitation |
| PUT / DELETE | `/relay/hosting/contacts/:key` | Edit or delete a contact |
| POST | `/relay/hosting/contacts/:key/invite` | Issue an invitation, including the main-contact invite flow |
| POST | `/relay/hosting/telegram/test` | Send the explicitly requested test message |
| GET | `/relay/hosting/events` | The latest 200 server events and delivery status, using the same query as the web app |

Every route requires a valid paired client with `hosting=1` and hosting enabled on the server. Only the listed methods and paths reach the shared contact/event handlers; they do not forward arbitrary admin API requests or administrator cookies. Contact reads omit bot tokens, token suffixes, chat identifiers, raw Fi account/device identifiers and Google sessions. Existing main-contact and verified-username protections apply.

Contact creates, edits and deletions carry `baseVersion`; it is checked under the existing service lock before mutation. A duplicate or stale submission receives 409 instead of overwriting another browser's update. Invitation renewal remains an explicit action; failed mutations are not automatically replayed.

The extension stores contact and event caches separately from its local-mode tables, scoped to the paired URL and client identity. A read failure returns the matching cache with an error; no cache from a different connection is returned. The visible page refreshes on entry, at 30-second intervals and after writes; pending invitations refresh every 3 seconds. Stale rows stay readable, mutations are disabled offline, and add/edit dialogs preserve failed drafts. Turning off hosting restores the existing local-mode view.

## Shared card settings and accounting

`CardTable`, `CardContactPicker`, `CardNumberField` and `AccountPeriodBar` are shared by the website and extension. Hosted options project server snapshots without copying remote samples into the local database; the hosted toolbar popup retains its compact presentation. Hosted card settings and accounting use the authenticated management bridge; it exposes only the specific versioned settings/payment routes. Account credentials, deletion and disconnect actions are not forwarded. Contact editing uses the same authenticated bridge.

`cards.monthly_fee_cents` stores independent nullable monthly USD fees in integer cents. Older clients omitting it preserve the saved amount. `card_payments` is keyed by stable Fi device identity and target cycle start. Marking next-cycle receipt checks the current sample's cycle end and configuration version in a transaction; a stale page cannot mark a later cycle. Records survive subsequent cycles and temporary removal from monitoring, so undoing removal cannot erase accounting history. Fee, contact, and alert settings survive Telegram handover; payment history is matched by Fi device identity and retains the newest timestamp per cycle.

`PUT /api/cards/:id/settings` accepts only limit, monthly fee, contact and alert settings. `PUT /api/cards/:id/payment` records a boolean for a specified target cycle. Both are behind the existing administrator authentication and version checks. Local extension requests use the same API on its portable SQLite database.

`/alerts` lists only cards managed by or linked to the private-chat sender. `/alerts on NUMBER` and `/alerts off NUMBER` update the same persisted alert setting as the overview. New cards keep alerts enabled by default.

`/broadcast TEXT` creates a ten-minute persistent preview for a main-card administrator. Eligible connected secondary-card contacts are de-duplicated by private chat across the sender's administered accounts. Confirmation rechecks the audience and atomically queues one outbox message per chat; repeated confirmations cannot enqueue twice. Pending sends recheck ownership and fixed chat bindings. Existing outbox retry/error handling applies, and a final private receipt summarizes accepted/failed deliveries. Telegram acceptance is not read confirmation; an interrupted network request can still have an unknown delivery outcome. Announcements are plaintext and are never sent before explicit confirmation.

Hosting snapshots expose only whether the server currently has a Telegram token. An explicitly missing server token invalidates a cached successful handover marker, so maintenance can hand over the local bot and bindings again. An absent capability on older servers retains the existing behavior. Conflicting server bots or chat bindings are still refused.

The web API client propagates successful-response JSON read failures to SWR instead of substituting an empty object; incomplete state must never be rendered as an AppState. Error responses may still omit a JSON body and use their HTTP status message.

First bot handover preserves monthly fees already configured on the server, including zero, matched by stable Fi device identity. Local fees initialize only unset server prices. Releasing hosting still mirrors the server's current settings back to the extension.

### Contact WeChat IDs and chat links

Contacts can store an optional WeChat ID (trimmed text, at most 100 characters). Contact forms update it through the existing version-checked contact API; hosted clients use the same field and server records. Unrelated configuration saves preserve the stored ID. Clicking it copies the ID, while Telegram usernames open their public `https://t.me/<username>` chat link without sending bot test messages. Browser and OS settings determine app handoff; missing usernames do not produce a chat link.
