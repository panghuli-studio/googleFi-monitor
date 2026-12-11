# Extension field tests on a real account

> This keeps the process of the first field test. The current rules were updated after later confirmation from the user: a new SIM with no raw detail whose page explicitly shows zero is treated as unused, and takes the verified billing period of another SIM on the same account. The two-SIM and three-SIM fixtures now both parse; the current raw page also parses locally. The full monitor lives in `extension/`; `extension-spike/` keeps only the diagnostic tool. On-site verification of the new full monitor in the user's Chrome is still pending.

Verified on 2026-11-25 in a signed-in Chrome. The raw HTML stays on the local machine and never enters the repository. `server/test/fixtures/account-family-2026-11.html` is a minimal anonymized sample: the device list, details and summary structure were extracted from the page and strings replaced against an allowlist. Names, numbers, device identifiers, account identifiers and other unnecessary text were replaced; the rest of the raw model was not included.

## Confirmed data discrepancies

The extension's request to `/account?authuser=1` returned HTTP 200, and parsing reported that the billing period end (Cycle ends) could not be found. After downloading the raw HTML, the data decoded from `YW2M1e[data-d]` showed:

- There is no `Cycle ends` text; the timestamp node with that label the parser required does not exist.
- Device details are at `/3/27/10`: of the two device records, one contains `Data-only SIM` and the other does not, consistent with the existing primary/secondary classification rule.
- The data-only SIM's Daily is at `/3/27/10/0/1/1/1/2/4/0/0/0`; the main SIM's Daily is at `/3/27/10/1/1/1/1/2/4/0/0/0`. These paths only locate data in this sample and are not a stable interface.
- Each SIM's Daily has 20 timestamps from `1795420800` to `1797062400`, all 86400 seconds apart; every Device value is 0. The data-only SIM also has a Tethered devices series, likewise all 0.
- Yet the Device summaries in the same HTML are `<span>0.13 GB</span>` and `<span>0.04 GB</span>`, at `/2/5/0/0/8/2/1/1/1` under each Daily node. The Fi home page shows `0.17 GB` used, which matches the sum of the two summaries but not the sum of Daily.
- The account summary Daily also has 20 points, with All devices and Tethered devices all 0.

The root cause is that the old parser assumed the chart configuration used for rendering was populated business data; for this account the chart is a placeholder template. The fix cannot just add a billing period field, and it cannot treat the zeros in the template as valid readings.

## Billing period and URL parameters

In the raw data, the two device records at `/3/27/2/6` provide complete information:

| Field position | Sample content and validation |
| --- | --- |
| `[0]` | `1`, raw usage record type |
| `[5]` | Exactly matches the account identifier in the SIM list (anonymized) |
| `[6]` | With the `device-` prefix, exactly matches the primary and data-only SIM identifiers (anonymized) |
| `[10]`, `[11]` | `1792911600`, `1795593600`, i.e. 2026-10-25 00:00 to 2026-11-25 00:00 Pacific time, end exclusive |
| `[20]` | 31 daily values each; main SIM total 39,159,900, data-only SIM total 138,361,312, non-zero values on day 31 |
| `[2][1]` | Exactly equal to the daily sums above |

Converted with 1024³ and rounded to two decimals, the two values are 0.04 and 0.13, matching the HTML summaries for the same SIMs; the total shows as 0.17, matching the Fi home page. This is the correspondence the current sample supports; readings are not generated from the rounded summaries. The raw records are also embedded again under `/4/1/...` with the same account, device, billing period and daily values; parsing deduplicates them instead of adding them up.

The parser gained a branch for this structure: it rejects mismatched devices or accounts, missing SIMs, daily sums that disagree with the total, conflicting duplicate records, and inconsistent billing period lengths or periods across SIMs. It never catches the error and falls back to the zero-valued chart. Old fixtures lack this structure and keep using the original chart and Cycle ends rules.

The billing period spans a daylight saving change, so it is actually 31 days plus 1 hour in seconds. Timestamps are generated day by day from Pacific local dates with the built-in Temporal, and the array length must line up exactly with the explicit end; it does not add a fixed 86400 seconds.
A page whose address bar carried `id`, `pli=1` and `authuser=1` together was also obtained through Chrome's view source and saved locally. The saved source contains a corrupted HTML entity `&quoquot;` and cannot be decoded to JSON directly. **For diagnosis only**, after fixing that entity to `&quot;`, the whole `/3/27` block matched the page the extension fetched, including devices, Daily and summaries.

This comparison found no change in the business data above when id and pli were added, but because the saved sample was corrupted it does not prove the full raw data is identical. The two parameters were not varied separately, so their meaning and individual effects are unconfirmed.

## Browser and extension verification

- After the background service restarted, macOS still refused the terminal's read of Chrome's `DevToolsActivePort` with `EPERM`. The Fi extension can be operated from the desktop UI, so obtaining samples no longer depends on that file permission.
- With the popup code updated but the background still running old code, the download button reported no page after an HTTP 200 collection. After reloading on the Chrome extensions page, collecting and downloading again succeeded. The background source on disk already saves lastHtml before parsing, so the download logic needed no change.
- **Tested**: the sum of the two device summaries in the raw HTML matches the `0.17 GB` shown on the Fi home page; the Daily arrays in the same HTML disagree with the summaries. The per-SIM UI display has not been compared yet, so we cannot claim all collected data matches the page.
- **Not tested**: whether the alarm recovers after fully quitting and reopening Chrome. Reloading the extension is not the same as restarting the browser.

## Latest field test and current limits

Before the fix, the anonymized two-SIM sample failed in `node --test server/test/parser.test.ts` because Cycle ends was missing; after the fix it parses and the old fixtures still pass. The generated extension parser and the server produce the same output for both fixtures.

After reloading the real Chrome extension, the latest downloaded page lists a third data-only SIM, which the user confirmed was just added or activated. The page details show 0 GB, but the raw usage records still cover only the first two SIMs; the latest full collection reported 「部分卡缺少原始用量记录」 (some SIMs are missing raw usage records). The new SIM was not recorded as 0, and the live popup was not claimed to succeed. The third SIM's details page has not been shown to contain another data source usable for an accurate reading.

The new anonymized fixture `account-family-new-sim-2026-11.html` preserves this real limit; both the server and the extension must fail explicitly. After the new SIM's first complete detail appears, live collection needs to be verified again.

The user allowed inspecting the page's runtime data. In testing, the extension passively saved the Fi account batchexecute responses through Chrome's official devtools.network API. It works only while DevTools is open, does not save request headers, response headers, cookies or request bodies, and does not capture responses from other origins. The old raw keyword diagnostics were removed. UM1vV and gkYLlb responses were obtained locally, but they were not shown to fill in the exact detail for the new SIM.

The final parser still needs only one GET of the account page, runs no page scripts and does not depend on DevTools. The original production collector was not changed; the new billing period and raw record rules were synced to `docs/architecture.md`.

## Verification status

- Verified: both the anonymized two-SIM sample and the real local two-SIM HTML parse; SIM types and exact values match each SIM's HTML summary, and the displayed total matches the Fi home page.
- Verified: the latest three-SIM page fails explicitly when the new SIM's records are missing; the details page confirmed the third SIM shows 0 GB, and the displayed value was not converted into an exact zero reading.
- Not done: a fully successful live collection on the current three-SIM account, with the popup showing valid usage for every SIM.
- Not tested: whether the alarm recovers after fully quitting and reopening the user's Chrome; reloading the extension is not the same as restarting the browser.
- Unconfirmed: the individual effects of id and pli, and how raw usage records relate to hotspot usage when hotspot usage is non-zero.

The current results support "the extension can carry the sign-in session to read and parse reported SIM data", but are not enough to claim a pure-extension monitor is fully viable. The new SIM's first detail, a fully successful live run, and scheduled recovery after a browser restart still need field testing.

## Automated checks for this round

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` all passed; `node --test server/test/` was also run as requested, with 74 passing and 0 failing. `node --check` on each extension JavaScript file and `git diff --check` passed. Passing tests and builds does not mean the current three-SIM account has been collected successfully.

The date implementation reuses the runtime's built-in Temporal, with no new dependency. Official support references: [Node.js 26 release notes](https://nodejs.org/en/blog/release/v26.0.0), [the Temporal API in Chrome 144](https://developer.chrome.com/blog/chrome-144-beta#the_temporal_api). Diagnostic sampling is based on the [Chrome devtools.network API](https://developer.chrome.com/docs/extensions/reference/api/devtools/network). The modern-web-guidance file download topic was also searched; no applicable guide was found, so the existing local file download approach was kept.

## Country-split usage records (2026-12-11)

A read-only production-page replay reproduced the inventory error: the device-total source in block `4` contained two current-period records for the same device, with country codes `CN` and `HK` at position `[4]`. Both records were repeated identically elsewhere inside that block. The old parser keyed only by device and rejected the different daily arrays as conflicting copies. The corrected parser validates and deduplicates by device, period and country, then sums distinct countries by day. Same-country conflicts and ambiguous unclassified totals remain errors. Synthetic fixtures cover current and historical country components without copying account data into the repository.

On that captured page, every one of the 16 reported CN daily totals equaled the corresponding Device component plus the Tethered devices component from the separate billing breakdown. The selected December 7 components rounded to 506.58 MB and 11.52 MB, matching the official chart tooltip. The displayed Device summary (3.86 GB) included an older unbilled period; the separate hotspot summary rounded to 0.3 GB. This confirms that the block `4` total already includes hotspot usage for this page: adding the hotspot breakdown again would double-count it. The fix continues to use only the current-period device-total source, without adding historical unbilled usage or billing components. This observation does not establish the meaning of every undocumented Fi record type.
