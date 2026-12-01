# Extension field tests on a real account

> This keeps the process of the first field test. The current rules were updated after later confirmation from the user: a new card with no raw detail whose page explicitly shows zero is treated as unused, and takes the verified billing period of another card on the same account. The two-card and three-card fixtures now both parse; the current raw page also parses locally. The full monitor lives in `extension/`; `extension-spike/` keeps only the diagnostic tool. On-site verification of the new full monitor in the user's Chrome is still pending.

Verified on 2026-11-25 in a signed-in Chrome. The raw HTML stays on the local machine and never enters the repository. `server/test/fixtures/account-family-2026-11.html` is a minimal anonymized sample: the device list, details and summary structure were extracted from the page and strings replaced against an allowlist. Names, numbers, device identifiers, account identifiers and other unnecessary text were replaced; the rest of the raw model was not included.

## Confirmed data discrepancies

The extension's request to `/account?authuser=1` returned HTTP 200, and parsing reported that the billing period end (Cycle ends) could not be found. After downloading the raw HTML, the data decoded from `YW2M1e[data-d]` showed:

- There is no `Cycle ends` text; the timestamp node with that label the parser required does not exist.
- Device details are at `/3/27/10`: of the two device records, one contains `Data-only SIM` and the other does not, consistent with the existing primary/secondary classification rule.
- The secondary card's Daily is at `/3/27/10/0/1/1/1/2/4/0/0/0`; the primary card's Daily is at `/3/27/10/1/1/1/1/2/4/0/0/0`. These paths only locate data in this sample and are not a stable interface.
- Each card's Daily has 20 timestamps from `1795420800` to `1797062400`, all 86400 seconds apart; every Device value is 0. The secondary card also has a Tethered devices series, likewise all 0.
- Yet the Device summaries in the same HTML are `<span>0.13 GB</span>` and `<span>0.04 GB</span>`, at `/2/5/0/0/8/2/1/1/1` under each Daily node. The Fi home page shows `0.17 GB` used, which matches the sum of the two summaries but not the sum of Daily.
- The account summary Daily also has 20 points, with All devices and Tethered devices all 0.

The root cause is that the old parser assumed the chart configuration used for rendering was populated business data; for this account the chart is a placeholder template. The fix cannot just add a billing period field, and it cannot treat the zeros in the template as valid readings.

## Billing period and URL parameters

In the raw data, the two device records at `/3/27/2/6` provide complete information:

| Field position | Sample content and validation |
| --- | --- |
| `[0]` | `1`, raw usage record type |
| `[5]` | Exactly matches the account identifier in the card list (anonymized) |
| `[6]` | With the `device-` prefix, exactly matches the primary and secondary card identifiers (anonymized) |
| `[10]`, `[11]` | `1792911600`, `1795593600`, i.e. 2026-10-25 00:00 to 2026-11-25 00:00 Pacific time, end exclusive |
| `[20]` | 31 daily values each; primary card total 39,159,900, secondary card total 138,361,312, non-zero values on day 31 |
| `[2][1]` | Exactly equal to the daily sums above |

Converted with 1024³ and rounded to two decimals, the two values are 0.04 and 0.13, matching the HTML summaries for the same cards; the total shows as 0.17, matching the Fi home page. This is the correspondence the current sample supports; readings are not generated from the rounded summaries. The raw records are also embedded again under `/4/1/...` with the same account, device, billing period and daily values; parsing deduplicates them instead of adding them up.

The parser gained a branch for this structure: it rejects mismatched devices or accounts, missing cards, daily sums that disagree with the total, conflicting duplicate records, and inconsistent billing period lengths or periods across cards. It never catches the error and falls back to the zero-valued chart. Old fixtures lack this structure and keep using the original chart and Cycle ends rules.

The billing period spans a daylight saving change, so it is actually 31 days plus 1 hour in seconds. Timestamps are generated day by day from Pacific local dates with the built-in Temporal, and the array length must line up exactly with the explicit end; it does not add a fixed 86400 seconds.
A page whose address bar carried `id`, `pli=1` and `authuser=1` together was also obtained through Chrome's view source and saved locally. The saved source contains a corrupted HTML entity `&quoquot;` and cannot be decoded to JSON directly. **For diagnosis only**, after fixing that entity to `&quot;`, the whole `/3/27` block matched the page the extension fetched, including devices, Daily and summaries.

This comparison found no change in the business data above when id and pli were added, but because the saved sample was corrupted it does not prove the full raw data is identical. The two parameters were not varied separately, so their meaning and individual effects are unconfirmed.

## Browser and extension verification

- After the background service restarted, macOS still refused the terminal's read of Chrome's `DevToolsActivePort` with `EPERM`. The Fi extension can be operated from the desktop UI, so obtaining samples no longer depends on that file permission.
- With the popup code updated but the background still running old code, the download button reported no page after an HTTP 200 collection. After reloading on the Chrome extensions page, collecting and downloading again succeeded. The background source on disk already saves lastHtml before parsing, so the download logic needed no change.
- **Tested**: the sum of the two device summaries in the raw HTML matches the `0.17 GB` shown on the Fi home page; the Daily arrays in the same HTML disagree with the summaries. The per-card UI display has not been compared yet, so we cannot claim all collected data matches the page.
- **Not tested**: whether the alarm recovers after fully quitting and reopening Chrome. Reloading the extension is not the same as restarting the browser.

## Latest field test and current limits

Before the fix, the anonymized two-card sample failed in `node --test server/test/parser.test.ts` because Cycle ends was missing; after the fix it parses and the old fixtures still pass. The generated extension parser and the server produce the same output for both fixtures.

After reloading the real Chrome extension, the latest downloaded page lists a third secondary card, which the user confirmed was just added or activated. The page details show 0 GB, but the raw usage records still cover only the first two cards; the latest full collection reported 「部分卡缺少原始用量记录」 (some cards are missing raw usage records). The new card was not recorded as 0, and the live popup was not claimed to succeed. The third card's details page has not been shown to contain another data source usable for an accurate reading.

The new anonymized fixture `account-family-new-sim-2026-11.html` preserves this real limit; both the server and the extension must fail explicitly. After the new card's first complete detail appears, live collection needs to be verified again.

The user allowed inspecting the page's runtime data. In testing, the extension passively saved the Fi account batchexecute responses through Chrome's official devtools.network API. It works only while DevTools is open, does not save request headers, response headers, cookies or request bodies, and does not capture responses from other origins. The old raw keyword diagnostics were removed. UM1vV and gkYLlb responses were obtained locally, but they were not shown to fill in the exact detail for the new card.

The final parser still needs only one GET of the account page, runs no page scripts and does not depend on DevTools. The original production collector was not changed; the new billing period and raw record rules were synced to `docs/architecture.md`.

## Verification status

- Verified: both the anonymized two-card sample and the real local two-card HTML parse; card types and exact values match each card's HTML summary, and the displayed total matches the Fi home page.
- Verified: the latest three-card page fails explicitly when the new card's records are missing; the details page confirmed the third card shows 0 GB, and the displayed value was not converted into an exact zero reading.
- Not done: a fully successful live collection on the current three-card account, with the popup showing valid usage for every card.
- Not tested: whether the alarm recovers after fully quitting and reopening the user's Chrome; reloading the extension is not the same as restarting the browser.
- Unconfirmed: the individual effects of id and pli, and how raw usage records relate to hotspot usage when hotspot usage is non-zero.

The current results support "the extension can carry the sign-in session to read and parse reported card data", but are not enough to claim a pure-extension monitor is fully viable. The new card's first detail, a fully successful live run, and scheduled recovery after a browser restart still need field testing.

## Automated checks for this round

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` all passed; `node --test server/test/` was also run as requested, with 74 passing and 0 failing. `node --check` on each extension JavaScript file and `git diff --check` passed. Passing tests and builds does not mean the current three-card account has been collected successfully.

The date implementation reuses the runtime's built-in Temporal, with no new dependency. Official support references: [Node.js 26 release notes](https://nodejs.org/en/blog/release/v26.0.0), [the Temporal API in Chrome 144](https://developer.chrome.com/blog/chrome-144-beta#the_temporal_api). Diagnostic sampling is based on the [Chrome devtools.network API](https://developer.chrome.com/docs/extensions/reference/api/devtools/network). The modern-web-guidance file download topic was also searched; no applicable guide was found, so the existing local file download approach was kept.
