# Chrome Web Store — Usage Monitor for Google Fi™

Last Updated: 2026-12-28

This listing covers the standalone and self-hosted edition: the extension works on its own or connects to a server the user deploys. There is no official hosting. Publishing decisions are recorded under "Publisher decisions before submission".

The hosted toolbar badge excludes disconnected SIMs, including their stale or over-limit cached readings. Popup and settings version labels use the installed extension manifest version. These changes require no additional permissions.

## Package release automation

The studio's central Release Please workflow checks `main` every two hours.
It maintains one version PR for eligible changes under `extension/` using the
[component settings](../../release-please-config.json) and
[version manifest](../../.release-please-manifest.json). Check
shared code changes separately using the release review comment. The first
comparison starts at the [0.4.2 submission](https://github.com/panghuli-studio/googleFi-monitor/actions/runs/52212842626).
Review `extension/package.json`, the root lockfile, changelog and proposal
boundary together. Merge the version PR only when ready to submit to the store.

Use [Chrome release](../../.github/workflows/chrome-release.yml) on `main` for
the existing store item. A pull request changing this workflow, its scripts or
the extension version builds a production ZIP and tests the release rules with
simulated responses. When a merge changes the extension version on main, the workflow builds the
package and checks that the version exceeds every live version before upload.
Chrome publishes the submitted version automatically after approval.

The GitHub organization owns the repository. The studio Google account owns
the Cloud project. The store publisher grants its linked service account access
to all its items. GitHub exchanges its workflow identity for short-lived access
to that account. Browser sign-in is only needed for dashboard administration.

### One-time identity setup

Enable the Chrome Web Store API in the publisher's Google Cloud project and
[link a service account to the publisher](https://developer.chrome.com/docs/webstore/service-accounts).
Confirm the publisher ID in the script matches the publisher's API settings.
Grant GitHub Actions [Workload Identity Federation](https://github.com/google-github-actions/auth)
access to that account only for this repository's Chrome release workflow on
`refs/heads/main`. Restrict the provider by repository owner, repository, ref and
workflow identity. Set repository variables `CWS_WIF_PROVIDER` to the full
provider resource name and `CWS_SERVICE_ACCOUNT` to the linked account email.
The workflow requests a short-lived token scoped to the Chrome Web Store.

### Manual release and recovery

1. Run `gh workflow run chrome-release.yml --ref main -f stage=build` to verify
   both environments and archive the production ZIP for seven days. Record its
   version, commit and SHA-256 from the run.
2. Run `gh workflow run chrome-release.yml --ref main -f stage=status` to read
   the published and submitted versions. Wait for any active review to finish.
3. If the version was merged before automation was enabled, run `gh workflow run chrome-release.yml --ref main -f stage=submit -f version="$VERSION"`
   with the exact new version from the merged extension package. This builds
   and checks a fresh ZIP in the same run, uploads it once and requests
   [automatic publication after review](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish).
   Check the submitted version and state in the run log.
4. For a legacy staged submission, once status shows `STAGED` for that version and public release is authorized,
   run `gh workflow run chrome-release.yml --ref main -f stage=publish -f version="$VERSION"`.
   This promotes the approved revision and verifies the published version.

If a write fails or the receipt is inconclusive, run status before deciding on
any further action. Leave an in-progress upload or pending submission intact.

### Listing changes

Track long descriptions, screenshots and localized YouTube URLs separately.
The [v2 API](https://developer.chrome.com/docs/webstore/api/reference/rest)
covers package releases. Keep unsupported listing edits pending in the issue
and verify the public listing independently. Use only automated release paths.

## Store Listing

Extension Name: Usage Monitor for Google Fi™ (Google's branding rules do not allow its trademark as the extension name on its own)

Category: Productivity

Primary Language: English (Chinese listing also provided)

Single Purpose: Monitor Google Fi data usage per SIM and send usage alerts to contacts through Telegram.

Single Purpose (Chinese, store copy): 监控 Google Fi 各张卡的流量用量，并通过 Telegram 向联系人发送用量提醒。

### English (primary)

Short Description: Track Google Fi data usage per SIM and get alerts through your own Telegram bot. Optionally use your own server.

Detailed Description:

Keep an eye on the data usage of your Google Fi primary line and data-only SIMs.

- Usage for the current cycle, cycle dates and daily trend for each SIM
- Detect signed-in Fi accounts, choose which to add, and view each account in its own group
- A data limit and warning threshold per SIM, with Telegram alerts to the assigned contact
- Edit each SIM's limit and monthly fee in USD, and manually mark whether its next cycle is paid; no payment processing
- Link contacts from the SIM's contact icon and edit contacts by double-clicking their row
- Open Telegram chats from usernames, copy optional WeChat handles, and view only active SIMs in contact associations
- Main-SIM contacts on a self-hosted server can compose a private broadcast, preview its recipient count and confirm sending to linked contacts
- Contacts can turn their usage alerts on or off through the bot; alerts start enabled
- Optional payment reminders for main and data-only SIM contacts, three days before the next cycle starts; each user can turn them on or off
- `/usage` replies show each SIM with a plain-text progress bar, percentage and used/limit values
- Daily Telegram replies show each billing period once and hide daily rows rounded to 0.00 GB, while preserving each SIM's cycle total
- The self-hosted server bot lets a main-SIM contact manually disconnect an administered data-only SIM after a single-use, five-minute confirmation
- An alert log for thresholds, limits, sign-in problems and new cycles
- Local mode reads your Google Fi account page in the Chrome you are signed in to; data stays on your computer
- Optionally connect a server you run yourself to keep monitoring while Chrome is closed
- Manage server contacts and invitations and view server alert history directly in the extension while hosted
- Copy the pairing code and enter it on your server to connect; separate server sign-ins support multiple Fi accounts
- Light and dark themes

The developer runs no server and receives no data. The local extension alerts at the limit and requires confirmation to disconnect a data-only SIM. On your own server, you can enable automatic disconnect at the limit for individual data-only SIMs. The server attempts it at most once per cycle and never retries an unknown outcome. Main lines cannot be disconnected. Not affiliated with Google; Google Fi is a trademark of Google LLC.

### Chinese

Additional listing for Chinese-speaking users; kept in Chinese on purpose.

Short Description: 监控 Google Fi 主卡与副卡的流量，到阈值时用你自己的 Telegram 机器人通知；可连接自建服务器。

Detailed Description:

帮你盯住 Google Fi 主卡和副卡（data-only SIM）的流量。

- 逐卡查看本账期用量、账期起止和每日趋势
- 识别浏览器里已登录的 Fi 账号，选择添加，并按账号分组查看
- 为每张卡设置限额和提醒阈值，到达时通过 Telegram 通知对应联系人
- 直接编辑每张卡的流量限额、美元月费，并手动标记下个周期是否到账；不处理支付
- 点击卡片的联系人图标进行关联，双击联系人行编辑资料
- 点击 Telegram 用户名打开聊天，点击可选微信号复制；联系人只关联正在使用的卡
- 自建服务器的主卡联系人可通过机器人编写私信广播，预览收件人数并确认发送给关联联系人
- 联系人可通过机器人开启或关闭自己的流量提醒，默认开启
- `/usage` 用纯文字进度条展示每张卡的百分比及已用／限额
- 主卡与副卡联系人都可订阅付款提醒，下个账期开始前三天提醒，用户可自行开启或关闭
- Telegram 每日用量回复中，同一账期只显示一次，隐藏显示为 0.00 GB 的日期，保留逐卡账期合计
- 自建服务器机器人支持主卡联系人二次确认后手动断开所管理的副卡，确认五分钟内有效且只能使用一次
- 提醒记录：阈值、限额、登录失效和新账期
- 本机模式：在 Chrome 中读取你已登录的 Google Fi 账户页，数据留在本机
- 可选连接你自己部署的服务器，Chrome 关着也持续监控
- 托管时可在扩展内管理服务器联系人、发出邀请及查看服务器提醒记录
- 复制插件配对码，在自建服务器输入后连接；服务器分别保存多个 Fi 账号的登录态
- 支持深色和浅色主题

开发者不运营任何服务器，不接收你的数据。本地扩展到限额只提醒，手动断开副卡需要确认。自建服务器可按副卡开启超额自动断开，每账期最多尝试一次，结果未知时不重发。主卡始终不能断开。本扩展与 Google 无关联；Google Fi 是 Google LLC 的商标。

## Graphics & Assets

Assets live in `docs/store/assets/<lang>/` (`en` for the primary listing, `zh` for the Chinese one). All screenshots are 1280×800, taken from the settings page of the production build, with entirely fictional data (no real accounts, numbers, devices, Telegram users or domains). `npm run store:screenshots` builds the production package and then runs `scripts/store-screenshots.mjs` for both languages (`-- --lang en` or `-- --lang zh` for one); rerun it after UI changes.

The [screenshot archive](../screenshots/README.md) separates these regenerated candidates from [current published listing images](../store/chrome-published/). The latter include public CDN URLs, gallery positions and hashes; generating candidates does not upload or replace store assets.

| File | Contents |
|---|---|
| `overview.png` | Overview: two account groups, per-SIM usage, editable limits and monthly USD fees, payment markers and contact icons |
| `overview-dark.png` | Overview in the dark theme |
| `contacts.png` | Contacts: Telegram usernames, optional WeChat handles, and active SIM associations |
| `events.png` | Alert history: thresholds, limits, sign-in expired and recovered, new billing period |
| `hosting.png` | Connecting to a self-hosted server: compact 4-digit code with adjacent copy and website controls |

The icon can be reused. The promo images `marquee-1400x560.png` (1400×560) and `promo-small-440x280.png` (440×280) keep the original composition and colors, use the name Usage Monitor for Google Fi™ and contain no Google logo; they are generated per language by `npm run store:promo` (`scripts/store-promo.mjs`, which renders HTML with Playwright; same `--lang` option).

## Pairing code clipboard

The pairing dialog copies its four-digit code only after the user clicks Copy. It uses the standard Clipboard API in the extension page; no clipboard-read or clipboard-write manifest permission is requested. The code is not included in the website URL or its request details response.

## Permissions Justification

The production manifest is generated by `extension/wxt.config.ts`: `permissions` are `alarms` and `notifications`; `host_permissions` are `https://fi.google.com/*` and `https://api.telegram.org/*`; `optional_host_permissions` are `https://*/*` and `http://*/*`. The package contains no server address (checked by `scripts/check-extension-environments.mjs`). The test package is `extension/dist/chrome-mv3`; its name ends with “(Test)” (“（测试）” in Chinese) and it is not published. The name and description come from `extension/public/_locales/` (`default_locale` is `en`).

| Permission | Type | Justification |
|---|---|---|
| alarms | permissions | Schedule each account independently at its selected 15/30/60/360-minute interval (or disable automatic reads), poll the user's own Telegram bot for private invitation bindings and usage commands in local mode, and refresh the read-only usage snapshot from the user's own server in hosted mode, while Chrome is running. |
| notifications | permissions | Show a desktop notification when a SIM reaches its warning threshold or limit, or when monitoring needs attention (for example the Google sign-in expired). Each SIM, billing cycle and level notifies once. Used in local mode. |
| https://fi.google.com/* | host_permissions | Read the signed-in Google Fi account page to obtain the user's device list, billing cycle and usage. Read-only collection does not change the account. An explicitly confirmed manual data-only SIM disconnect also sends the selected device's authenticated action to Google Fi and verifies the resulting account page. Main lines are refused and automatic disconnect remains unavailable. Hosted mode stops local reads and actions. |
| https://api.telegram.org/* | host_permissions | In local mode, verify the user-provided bot token, receive private invitation and usage commands, send authorized usage alerts, and maintain that bot's command menus directly with Telegram. The token is stored on the user's device and is never sent to the developer; when the user turns on hosting it is handed to the user's own paired server, which then runs the bot. |
| https://*/*, http://*/* | optional_host_permissions | Users run their own server, so its address is not known at build time. Nothing is granted at install. When the user types a server address and clicks Connect, Chrome prompts for that one host only. This connection reads server usage, contacts and alert history and saves explicit contact edits, invitations and deletions on that server. Plain http is accepted by the extension only for localhost, LAN and tailnet addresses. |

No tabs, cookies or downloads permission is requested, and there is no default access to all sites. IndexedDB does not need the storage permission.

### Dashboard host-permission field

The dashboard combines host explanations into one field with a 1,000-character limit. Use this summary; the table above keeps the per-host explanations:

Google Fi: read signed-in account pages to identify Fi accounts, SIMs, billing periods and usage. Only an explicitly confirmed manual data-only SIM disconnect changes service; main lines are refused and automatic disconnect is unavailable. Telegram: verify the user's bot token and exchange private invitations, usage commands and authorized alerts in local mode. The token goes only to the user's paired server when hosting is enabled. User-selected server: optional HTTPS/HTTP access is requested for that one origin only after Connect. It exchanges usage, contacts, alert history, explicit contact/SIM edits, monthly fees and manual payment records. HTTP is accepted only for localhost, LAN and tailnet. Hosted mode stops local collection and uses the paired server. No data is sent to the developer.

On the first Google Fi connection, the extension uses its existing Fi site permission and Chrome-managed sign-in to inspect candidate account pages. Fresh discovery checks signed-in indexes 0–9, skips accounts without Fi and redirects, and registers up to five Fi accounts. Add Fi account previews detected accounts without adding them; Scan adds only the selection. Healthy accounts are read only when their automatic update is due; accounts recorded as signed out or never verified are rechecked when the popup or settings page opens. With automatic updates off, manual refresh remains available. Hosted mode pauses local Fi reads and removes collection alarms. Network errors are not treated as being signed out.

`extension-spike/` is a separate diagnostic extension that additionally uses storage to keep samples and declares a devtools_page to observe specific Fi data responses. The diagnostic tool is not packaged in this release and is not a basis for the production permission requests.

## Privacy & Data Use

Local mode: the account page is parsed only in the background and the raw HTML is not saved. Settings, usage history, contacts, receive progress and pending messages are stored in the extension's local database. The user provides their own bot token, which is verified and stored locally and then used to talk to Telegram directly; the token is never sent to the developer and is never echoed in the UI, logs or a settings export. Google sign-in is managed by Chrome; the extension does not export or store cookies.

Optional monthly fees in USD and next-cycle payment markers are manual billing records stored in the same local database. Hosting transfers these settings and records to the user's paired server, and explicit hosted edits are saved there. Turning hosting off returns the current records to the extension. The extension does not process payments or request payment-card or bank details. A server-side main-SIM broadcast sends the composed message privately to eligible linked contacts only after the sender previews and confirms the recipient count.

Connected to a self-hosted server: after the user turns on hosting and confirms on the server web page, the extension stops local collection and reads and caches the server's usage snapshot, contacts, connection states and alert history; the data lives on the user's own server, see the privacy policy. If the user set up their own bot, the extension then sends its bot token, contacts (nicknames, Telegram usernames, optional WeChat handles, chat identifiers, payment reminder choice) and each SIM's limit, threshold and contact to that server only, over the paired connection, so the server answers the bot without inviting contacts again. If hosting was already enabled before this transfer was supported, updating the extension completes the pending transfer to the paired server during its next synchronization. Contact changes, invitations and deletions made in the hosted extension are saved on that paired server and reflected on the website; cached contacts and alert history remain readable offline, with changes disabled. Turning hosting off asks that server to give the bot back: it returns the current contacts, chat identifiers and SIM settings (never the token) to the extension and stops using the bot.

The extension sends account page read requests to Google Fi. To Telegram it sends the SIM names, usage, billing periods, collection times, alerts and command replies that approved contacts are allowed to see, and it receives invites, private chat identifiers and the usernames Telegram returns. Invites are not redeemed in group chats, and private chats that were not invited cannot query usage. No analytics, advertising or tracking services are used.

## Privacy Policy

The privacy policy lives in `docs/store/privacy.md`, the single source of its text; the web build renders it at `/privacy`. Public URL: `https://googlefi.panghuli.tech/privacy`, published by the maintainers outside this repository.

## Distribution

Minimum Chrome 144. For store visibility and regions, see "Publisher decisions before submission". Run `npm --workspace extension run zip`; WXT 0.21.5 produces `extension/dist/googlefi-monitor-extension-0.4.2-chrome-production.zip`, with `manifest.json` at the archive root and only the extension's runtime files (scripts, styles, pages, icons, SQLite WebAssembly, `hosting-environment.json`). The archive is not committed; the package for submission should be rebuilt from the final merged commit, recording its path and sha256.

## Developer Info

The store publisher display name is `panghuli-studio`, with the public contact email `googlefi@panghuli.tech` (see "Publisher contact"). Homepage: https://googlefi.panghuli.tech ; privacy policy: https://googlefi.panghuli.tech/privacy ; promo videos: [English](https://youtu.be/khT-ZRafuGU) and [Chinese](https://youtu.be/n1QvuEastGM). For visibility and regions, see "Publisher decisions before submission".

## Version History

Version 0.3.0 refreshes both language screenshot sets for the current account groups, monthly fees, payment markers, contact icons and compact pairing. Existing manifest permissions are unchanged; privacy disclosures now include manually entered billing records.

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.4.2 | 2026-12-28 | Isolate device totals across billing periods and track SIM identity during local collection. No new permissions. | Prepared |
| 0.4.1 | 2026-12-22 | Exclude disconnected SIMs from the hosted toolbar badge; display the installed extension version in popup and settings; include plain-text Telegram usage progress bars in local and server modes; no new permissions or data collection | Published (confirmed 2026-12-26) |
| 0.4.0 | 2026-12-07 | Only active SIMs appear in contact associations; optional WeChat handles with click-to-copy; Telegram usernames open chats instead of sending bot test messages | Published (Public; confirmed on the public listing on 2026-12-22) |
| 0.3.0 | 2026-12-04 | Multi-account discovery and grouping; editable limits and USD monthly fees; next-cycle payment records; contact linking; confirmed main-contact broadcasts and per-contact alert commands on the server; typed pairing codes with copy controls; preserve server fees during bot handover | Published (Public; confirmed in the dashboard on 2026-12-07) |
| 0.2.1 | 2026-12-02 | Fix hosted settings and popup website links logging component errors; preserve native link behavior and keyboard focus | Published; confirmed in the dashboard on 2026-12-04 |
| 0.2.0 | 2026-12-02 | Complete pending Telegram handover for previously hosted installs; manage server contacts and invitations in the extension; read server alert history; connection-scoped offline cache and conflicting-edit protection | Published (Public; confirmed in the dashboard on 2026-12-02) |
| 0.1.0 | 2026-12-01 | Local monitoring, contacts, alerts and Telegram (/usage, /daily, opt-in /remind payment reminder); can connect to a self-hosted server (pairing confirmed on the web page, read-only snapshot, offline cache); English and Chinese interface; the extension package contains no server address | Published (Unlisted) |
| 0.0.1 | 2026-11-25 | Standalone sampling and diagnostic tool | Historical diagnostic version |

## Review Notes

The extension runs only bundled local code. `wasm-unsafe-eval` is used only to run the local SQLite WebAssembly; plain eval, remote code and inline scripts are not allowed. The Fi page does not need to stay open; browser exit, sleep or network outages delay local collection, and once connected to a server, the server does the collection.

The publisher accepted the release in their own Chrome on 2026-12-01: the new name and install ID, connecting a self-hosted server with the per-host permission prompt, the real Telegram flow, a real-account Google Fi sign-in on the self-hosted page, and the language switch. Reviewer instructions, to paste into the dashboard, are in `docs/store/reviewer-instructions.md`.

## Basis for the data use disclosure

The developer receives no data; the table below reflects processing on the user's device. Check each item against the dashboard form before submitting.

| Data category | Processed | Actual behavior |
|---|---|---|
| Personally identifiable information | Yes | Contact nicknames, Telegram usernames, optional WeChat handles and chat identifiers, stored locally; sent only to the user's own server when the user turns on hosting |
| Authentication information | Yes | The user's Telegram bot token and the pairing credential for the self-hosted server, stored locally; the bot token is sent only to the user's own server when the user turns on hosting; Google passwords and cookies are not read |
| Website content | Yes | Account email when present, SIM names, device identifiers, billing periods and usage parsed from the Google Fi account page; the raw page is not saved |
| Personal communications | Yes | Invites, usage queries and alerts handled through the user's Telegram bot |
| Financial and payment information | Yes | Optional user-entered monthly fees and manual next-cycle payment markers; stored locally or on the user's paired server, without payment processing or bank/card details |
| Location, health, web history, user activity | No | Not collected; no analytics or tracking |

All three certifications (not sold to third parties, not used for purposes unrelated to the single purpose, not used for creditworthiness or lending) can be checked truthfully.

## Video source and refresh

The [video project](video/README.md) produces Chinese and English promo/review cuts with female narration, synchronized captions and verbatim transcripts. The feature story includes per-SIM fee/payment records, Telegram queries/reminders/broadcasts and the different local/server disconnect controls. Regenerating these assets does not replace the existing YouTube video or submit a store update; those need separate publication approval.

## Publisher decisions before submission

| Item | Notes |
|---|---|
| Visibility | 0.1.0 was published Unlisted. For 0.2.0, the publisher authorized Public visibility, review submission and automatic publication after approval on 2026-12-02. |
| Review test account | None provided: Fi needs a paid US subscription. The reviewer instructions link a recorded walkthrough; if review is rejected as untestable, revisit |

## Release submission

Version 0.3.0 was built from merged commit `e34fd11a02d5d710ac839320be126ca76f3aebd8`, uploaded and submitted for review on 2026-12-04 for the existing item `oamlgbandmlhnepfjennbkakemkpoimk`. The package page confirmed draft 0.3.0 alongside published 0.2.1. Both English and Chinese listings contain five refreshed screenshots; the existing icon and promotional images were retained. The privacy disclosure includes manually entered financial and payment records. Public visibility and all-region distribution were unchanged. The automatic publication checkbox remained selected, and the dashboard confirmed Pending review. Version 0.3.0 is not yet publicly available; approval depends on the Chrome Web Store review.

The production ZIP is `extension/dist/googlefi-monitor-extension-0.3.0-chrome-production.zip`, SHA-256 `71050afa5023c8fd95136a403cad2d6d0643b8c24b065f02c06d058b5be5fe0c`.

Version 0.2.1 was built from merged commit `e982a38`, uploaded and submitted for review on 2026-12-02. The dashboard package page confirmed draft 0.2.1 alongside published 0.2.0. The automatic publication checkbox remained selected; the dashboard confirmed submission and Pending review. Approval and public availability depend on the Chrome Web Store review.

The 0.2.1 production ZIP is `extension/dist/googlefi-monitor-extension-0.2.1-chrome-production.zip`, SHA-256 `ff5751ef8a9a938c699a24e4d84578c4ae2e0b62f82abcaab0ed25e36575d80f`.

Version 0.2.0 was uploaded, changed from Unlisted to Public, and submitted for review on 2026-12-02. The automatic publication checkbox was selected, and the visibility-change confirmation was accepted. The dashboard confirmed Pending review and that the item was submitted. Approval and public availability remain dependent on the Chrome Web Store review.

The uploaded production ZIP has SHA-256 `d12ab80f1eeb211d0460c30070b0d3d387459b10e03d80f4c0c12f7ca7fc8cac`. The dashboard package page was reloaded after upload and showed draft 0.2.0 alongside published 0.1.0.

Official references: [Publish](https://developer.chrome.com/docs/webstore/publish), [Review process](https://developer.chrome.com/docs/webstore/review-process), [Branding guidelines](https://developer.chrome.com/docs/webstore/branding), [User data policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).

## Publisher contact

The store's current publisher display name is `panghuli-studio`. The public contact email `googlefi@panghuli.tech` is verified in the store and forwarded by Cloudflare Email Routing to the operator's admin mailbox. The developer sign-in account is separate from the public email. The email rule is named `Google Fi Monitor contact alias`; the domain keeps its existing MX and its mail service is unchanged.

## Pending card settings update

The existing local database also stores monthly USD fees and cycle-scoped manual payment records. Shared website/extension card controls edit allowance and contact association, and `/alerts` updates the same persisted alert setting. Hosted card snapshots carry monthly fee and next-cycle payment status, and the paired management bridge updates those settings on the server. No new Chrome permissions are required; the existing Fi, Telegram and optional paired-server origin permissions retain the reasons above. No additional host access, analytics or external storage service is introduced. Included in the 0.4.0 submission package.

## Pending active contact cards update

Contact card links and assignment choices exclude disconnected cards, matching Overview. Historical card records remain stored. This change adds no permissions; the permission justifications above still apply. Included in the 0.4.0 submission package.

## Contact WeChat update

Contacts can store an optional WeChat ID, shown next to Telegram and editable in contact forms. It is stored locally or on the paired server with other contact details. This does not connect to WeChat or add permissions; the existing permission justifications remain valid. Included in the 0.4.0 submission package.

## 0.4.0 release preparation

Prepared from the latest merged main branch on 2026-12-07. Contact links show active SIMs only. WeChat handles are optional contact data and are copied on click; Telegram usernames link to their public chat URL. No new manifest permissions or remote code. The unapproved UI direction samples are excluded from this release. Both contact screenshots are regenerated using fictional WeChat handles.

## 0.4.0 submission record

Version 0.4.0 was rebuilt from merged commit `4df9b83b93444c32fc320a950c93b2ecf04c1235`, uploaded to the existing item `oamlgbandmlhnepfjennbkakemkpoimk` and submitted on 2026-12-07. The package page showed draft 0.4.0 alongside published 0.3.0; after submission, the dashboard showed Pending review and confirmed that the extension had been submitted. The automatic-publication checkbox remained selected. Public availability depends on store approval.

Production ZIP: `extension/dist/googlefi-monitor-extension-0.4.0-chrome-production.zip`; SHA-256: `fe917d7fc76aecf259972cd1131cdb439eeb0db43358ee3c485cedfd24083ac7`. Both languages retain five screenshots, with the third image replaced by the updated contact view. Both descriptions include WeChat copy and Telegram chat links. Existing permissions and data-category disclosures are unchanged.

The policy site was deployed with the updated contact-data and clipboard disclosure (Worker deployment `79d4686ddee74ee28ada76949d64ab42`). The public `/privacy` returned HTTP 200, showed the 2026-12-07 policy date, and contained the WeChat/clipboard disclosure without page script errors. Lint, typecheck, 472 server tests, 4 mobile tests, complete builds, package-environment checks, 16 website checks and all PR #248 checks passed before submission. The unapproved UI direction samples are not part of the extension package.

## 0.4.1 submission record

Version 0.4.1 was built from merged commit `528d4f5dbc441827a1344e4de1971da61c29c505`, uploaded to the existing item `oamlgbandmlhnepfjennbkakemkpoimk` and submitted for review on 2026-12-22. The package page confirmed draft 0.4.1 alongside published 0.4.0. The automatic-publication checkbox remained selected, and the dashboard confirmed successful submission and Pending review. Approval and public availability depend on Chrome Web Store review.

Production ZIP: `extension/dist/googlefi-monitor-extension-0.4.1-chrome-production.zip`; SHA-256: `ee6633b100837c4bb3dd2674ad413bef4852f7ad6e64f4d6a489eaa43dbe5ec9`; size: 834,768 bytes. Existing permissions, English and Chinese listing assets, privacy disclosures and public distribution settings were retained. This release requires no monitoring-server deployment.


## 2026-12-26 listing update

The dashboard showed 0.4.1 as published. The listing-only submission updates
the global English promo video, the zh-CN video and both descriptions to explain
local alerts and opt-in server disconnects. The dashboard confirmed submission
with automatic publication enabled. The extension package is unchanged.
