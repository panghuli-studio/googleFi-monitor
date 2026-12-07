# Intentional deviations from the mockups

The mockups are in `docs/design/mockups/extension`. Differences between the implementation and the mockups may only be recorded here, each with an approver and a reason; any unrecorded difference is a defect. `npm run test:design` compares only against the mockups, so an entry here does not make it pass; remove the corresponding element from its comparison list.

## Current deviations

| Location | Mockup | Implementation | Reason | Approval |
| --- | --- | --- | --- | --- |
| Right side of the header | 「示例数据，非真实账号」 (Sample data, not a real account) | None | Only meaningful in the mockup | Mockup only |
| 「原型控制」 (Mockup controls) at the bottom left | Present | None | Only meaningful in the mockup | Mockup only |
| Device icons | By sample device type | Guessed from the SIM name; SIM icon when no guess | The Fi page has no device type field | Known limitation |
| Overview contact dropdown | Native `select` | shadcn `Select` trigger | The mockup does not include the component library; `test:design` does not compare this item | Mockup only |
| Header Language and Appearance menus at ≤760px | Prototype menus open as a bottom sheet | shadcn `DropdownMenu` anchored under the button | The bottom sheet is prototype styling shared by every mockup menu; the component library positions and flips the popup itself | Developer (2026-12-01): same as the Appearance menu |
| Header side padding at ≤760px | 32px | 16px (web app since before i18n; extension options page since #183) | "Usage Monitor for Google Fi™" is longer than the mockup's "Google Fi Monitor"; with 32px the name ran under the header buttons at 375px | Developer (2026-12-01): accepted |
| Main SIM delete hint on the contacts page | Hint with a 「了解更多」 (Learn more) link to the FAQ entry | Hint text only: 「主卡联系人，先给主卡换联系人」 (Main SIM contact; change the main SIM's contact first) | The FAQ page is implemented in a later task, and the link comes with it | Add after the FAQ page merges |
| Telegram color on the contacts page | Green whenever connected | Green only when connected and the source is `verified` (or there is no username); manually entered or card-name-detected usernames use normal text color with the hints 「手动填写，未验证」 (Entered manually, not verified) and 「来自卡名，未验证」 (From SIM name, not verified) | The user asked to distinguish verified from unverified usernames without faking a verified identity | User (task description) |
| Username rules on the contacts page | 5–32 letters, digits, underscores | Same, plus rejecting all-digit values and duplicates of other contacts (server side) | All-digit values are chat IDs, which the state never shows as a username; duplicates would make card-name detection ambiguous | Decided by the lead agent during implementation, pending user confirmation |
| Add contact dialog on the contacts page | Nickname plus assigned SIMs | Same, but the controls are shadcn Input, Checkbox and Label; dialog width uses the library default | Removes hand-written native controls; dialog width is set by `DialogContent` | Decided by the lead agent during implementation |
| Question mark on the hosting card | Links to the FAQ 「托管」 (Hosting) entry | Hint text only, not clickable | The FAQ page is implemented in a later task, and the link comes with it | Add after the FAQ page merges |
| Connect Telegram dialog, unpaired (web app) | Paste token, BotFather link, one line of small text | Same; an extra manual input appears when the clipboard cannot be read or the token is rejected | Without clipboard permission there is no other way to enter the token | Decided by the lead agent during implementation, pending user confirmation |
| Connect Telegram dialog, awaiting confirmation (web app) | Primary button plus copy and regenerate icons | The copy and regenerate icons appear only after the primary button is clicked and the link is generated | In the web app every generated link creates a new invite, so it is not pre-generated when the dialog opens | Decided by the lead agent during implementation, pending user confirmation |
| Connection column on overview data-only SIM rows | Connected data-only SIMs show a green plug that disconnects on click | Connected data-only SIMs are blank; the disconnect entries are removed from the icon reference and FAQ | Disconnect was not released yet, and store review would treat a button that only shows "not implemented" as incomplete functionality; restore once disconnect ships | User (store preparation, 2026-11-30) |
| Connect Telegram dialog, link generation failed | Warning icon, 「无法生成链接」 (Couldn't generate link), refresh icon | Same; the specific error reason is no longer shown | Trimmed to match the mockup; the reason is available in logs outside the browser console | Mockup |
| Icon tooltips on the contacts page | Unified tooltip copy table, including 「了解更多」 (Learn more) | The contacts page uses shadcn `Tooltip` directly (300ms delay) with copy in the component | The unified copy table lands with the FAQ task, after which this switches to the same source | Pending the unified tooltip task |

## Mockup changed, implementation pending user approval

The mockups were changed per user feedback but the implementation has not; after user approval and the implementation merge, entries move to "Merged into the mockups". See `mockups/extension/CHANGELOG-vs-implementation.md`.

| Location | Mockup | Current implementation on main | Implementation changes needed | Approval |
| --- | --- | --- | --- | --- |
| Icon hover tooltips and FAQ page across the site | Unified tooltip for every icon (≈300ms, keyboard focusable, Esc closes, flips at edges, one phrase of at most 8 Chinese characters); new `#/faq` (icon reference table plus 11 collapsible FAQs); single source of copy | Scattered title attributes, no FAQ page | Add a shared Tooltip wrapper (shadcn Tooltip); every IconButton gets a tooltip and aria-label from the same copy table; add the FAQ route and page (components shared by web and extension); replace existing titles. This is a new page, pending user approval | User (2026-11-26) |
| 「托管」 (Hosting) in basic settings (extension part) | The extension has a hosting mode (requires a connected backend, confirms before turning on, stops local collection once on and shows 「托管中」 (Hosted) in the overview, sign-in check and scan greyed out) | The web app switch is implemented (see "Merged into the mockups"); the extension has no hosting switch, to avoid misleading users | The extension hosting mode is phase two of `docs/hosting.md` (read `GET /relay/hosting`, stop local collection), not yet implemented; only the design is drawn this time. Related open questions (section 7 of `docs/hosting.md`): 1 decided in #67: no local fallback in the extension once hosted, matching the mockup; 2 whether the switch lives on the server admin page or is turned on remotely from the extension (the mockup has switches on both sides; the extension side is available only after pairing); 6 whether public hosting servers are supported (the privacy wording in the FAQ follows that decision); 4 whether hosted state includes daily detail and charts (in the mockup the extension hosting mode keeps the existing overview chart; undecided). Confirmation copy and disabled styles are lead agent assumptions, pending user confirmation | User (2026-11-26), details pending |

## Mockup and implementation in the same PR (user request)

| Location | Mockup | Implementation | Notes | Approval |
| --- | --- | --- | --- | --- |
| Denominator of the period usage bar in the overview account header | Account plan data (entered by the user, e.g. 100 GB); falls back to the sum of SIM limits when unset | Same as the mockup (`planGb`) | The sum of the 10 GB default limits of 5 SIMs is 50 GB, which is not the Google plan; the plan is 100 GB | User request (2026-11-26) |
| Account rename | Click the pencil to open a dialog with account name plus plan data (GB, integer 1–10000, optional) | Same as the mockup, shadcn `Dialog` + `Field` + `Input type=number`; replaces the former inline input | The location was specified by the user; the former inline input was a hand-written native control and was removed | User request (2026-11-26) |
| Rename dialog appearance | 480px wide, no close button at the top right | shadcn `DialogContent` default width (about 384px) with a close button at the top right, matching the SIM edit dialog | Dialog width and close button come from `DialogContent`, uniform across the site | Same reason as the "Add contact dialog" entry |

## Merged into the mockups

These entries were once intentional deviations or in-flight changes; the mockups and implementation now match and they are no longer deviations.

- Appearance lives in the global header (web app and extension options page): an icon button on the right of the title row (monitor, sun or moon depending on the current mode) opens a `DropdownMenu` radio group (follow system, light, dark, each with an icon, the current one checked, closes on select); basic settings have no appearance card. Persistence keeps `googlefi-theme` (next-themes in the web app, `theme.ts` in the extension).
- Basic settings has three cards: hosting (web app), alert settings and data update interval. The hosting switch uses `GET/PUT /api/hosting`, and when on shows sign-in status, last successful collection and number of paired extensions. The duplicate update interval explanation was removed; the alert settings row has no divider (a transparent border keeps the space).
- Alert settings has one Telegram button: a paper plane icon plus @bot name (「Telegram」 when unconfigured), with color indicating state and the state text in the tooltip and aria-label; when connected, 「连接设置」 (Connection settings) on the right.
- The overview has no 「N 个 Fi 账号 · M 张卡」 (N Fi accounts · M SIMs) subtitle; the alert bar says 「N 张卡联系人未知」 (N SIMs have unknown contacts), with the consequence 「提醒发不出去」 (alerts can't be sent) in the tooltip.
- The h1 page title is visually hidden (user request): there is no large heading matching the navigation tab at the top of the content area, and the overview header action group is right-aligned.
- Copy in the Google sign-in dialog and the Connect Telegram dialog was trimmed (four Telegram states: unpaired, awaiting confirmation, link generation failed, connected).
- Popup: the two alerts merged into one icon row; usage bar 48px, number column 74px, no key placeholder on data-only SIM rows; a struck-through bell next to SIMs with alerts off; abbreviated billing period `11/20–12/19`; when sign-in has expired, notifications failed or collection failed, the right side of the title bar holds the single fix button.
- Overview account header option A (single row): collapse arrow, color dot, account name, rename, SIM icon with SIM count, period usage bar (hover, focus or tap to show usage and period), sign-in check, contact detection, scan (no large account total, user request 2026-11-26); on narrow screens the bar takes the second row. Progress counts only SIMs with readings this billing period; after a rollover, last period's readings are excluded and that SIM's usage shows 「—」.
- The contact dropdown in the overview SIM table sizes to its content; the no-contact option reads 「未知」 (Unknown) (the yellow warning stays); the SIM edit dialog matches.
- Overview SIM table columns have fixed widths so columns line up across accounts (`table-fixed`).
- The last column of overview SIM rows is [bell][plug]. The bell is the per-SIM alert switch: `CardConfig.alertsEnabled` (on by default; old data migrates to on). When off, the SIM is fully muted (no Telegram, no desktop notification, not in the top alert bar or the unknown-contact count, and the alert history records no threshold or limit events for it); account-level errors still apply. The state is `ok` and the usage readings themselves are unchanged.
- The header of the last overview SIM table column is a wrench icon 「操作」 (Actions), centered over [bell][plug] (the same wrench on the contacts page is still pending in contacts-tab.tsx).
- Account management merged into the overview: there is no separate account management page, and old account links open the overview (38aadfb).
- A pencil next to the account name renames the account; a trash can on the right of the account block deletes it after confirmation.
- On narrow screens each SIM in the overview table takes two rows: SIM name and connection icon on one, usage text, percentage and usage bar on the other; contacts are changed in the edit dialog opened from the SIM name (#65).
- The overview SIM table has no status column: nothing is shown when normal, a warning icon appears next to the SIM name when it can't be updated, and near or at limit is expressed by the usage bar color and percentage; disconnected SIMs are not shown in the SIM table (user request 2026-12-01).
- The three-step getting-started checklist was removed: sign-in starts from the + in the overview header, and Telegram is completed in the connection dialog in basic settings.
- Overview account group header: three ghost icon buttons for sign-in check, contact detection and scan, with state shown only by icon color and total usage on the far right; the page header keeps 「+」 and the solid 「立即更新」 (Update now) (#56).
- Contacts can be selected directly on overview main SIM rows; when the main SIM name matches its contact, a recognized icon is shown (#55).
- The alert history page shows only errors, 「已恢复」 (Recovered) and 「新账期开始」 (New billing period), each row with a 24px round icon, a one-line title plus subtitle, and time on the right. The server added two event types, `cycle_start` and `notify_blocked`, and `/api/events` matches the page (`feat/events-stats-v2`; see `docs/architecture.md`). Icon hover tooltips temporarily use shadcn Tooltip until the unified Tooltip wrapper replaces them.
- 「用量统计」 (Usage statistics) line chart: renamed title, no legend; account and SIM dropdowns at the top right (with one account, the account dropdown is disabled but shown); hovering a line thickens it and fades the others, the first tooltip row is the hovered line, 10px hit area, left/right keys change the date and up/down keys change the line; on narrow screens the chart is at least 200px tall with 4 X-axis ticks and 3 Y-axis ticks (`feat/events-stats-v2`).
- Data readings use two decimals throughout; limits are shown as is and percentages are rounded (#61).
- SIM color `--sim-5` changed from grey-blue to pink (light #be185d, dark #f9a8d4) (#63).
- Contacts page: assigned SIMs are listed vertically one per row, centered, and link to the overview (#60); clicking the Telegram column of an unconnected contact sends an invite, and the actions column keeps only delete (#58).
- Contacts page redesign (`feat/contacts-v2`): no small headings inside the card; the + sits at the end of the table's last row aligned with the actions column, greyed out when Telegram is not connected; no pencils on the nickname and Telegram cells; the actions column header is a wrench with [edit][delete] per row; the edit dialog changes the nickname and Telegram username (read-only with a small lock when verified); deleting the main SIM's contact is a greyed-out icon with a tooltip; Telegram usernames carry a source (`verified` / `manual` / `name`), and only connected and verified ones (or those without a username) are green; with multiple accounts, assigned SIMs show the account color dot, the column uses secondary text color, and underline plus brand color appear only on hover.

## Intentional differences between the web app and the extension options page

The web app shell and the extension options page share `web/src/app/shell.css`; `node server/test/web-shell-compare.mjs` measures the shell differences between them, and any difference not listed below is a defect.

| Location | Extension options page | Web app | Reason | Approval |
| --- | --- | --- | --- | --- |
| Right side of the header | None | 「扫描卡片」 (Scan SIMs) icon button | The web app keeps the scan SIMs dialog; the extension does this in the sign-in flow | Project owner (this request) |
| Next to the header brand | Shows the version number | None | The web app has no version source | Project owner (this request) |
| 「联系人」 (Contacts) tab | Always shown | Hidden when Telegram is not enabled | Keeps the web app's existing behavior | Project owner (this request) |
| Navigation red dot (basic settings) | Includes Telegram errors detected by the local browser | Only Telegram errors from the server state | The web app has no `/api/browser/status` | Project owner (this request) |
| Theme implementation | `extension/src/theme.ts` | `next-themes`, same `googlefi-theme` storage key | The web app's static export must set the theme before first paint to avoid a flash; behavior is the same: follows the system by default, choice saved locally | Project owner (this request) |
| Page font stack | `system-ui, "PingFang SC", STHeiti, sans-serif` (computed) | `system-ui, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif` | Both bundles declare the same stack (visible in the CSS in `extension/dist`); the cause of the different computed values is unknown (guess: related to font fallback on extension pages, unverified). The first choice is `system-ui` in both, and the comparison script still reports 1 difference per scenario | Known limitation |

## Unified tooltips and FAQ

The finalized tooltips and FAQ are implemented with the existing Base UI Tooltip, Button, Table and Accordion; no new dependencies. The real UI also needs tooltips for scanning SIMs, remote sign-in text input, Telegram username source and so on; that copy is registered in the supplementary keys of `web/src/lib/tips.ts`. The hosting FAQ says the web app is wired up while the extension mode is not yet released; the mockup shows the same limitation.

The icon reference table shows common icons and their states; other action button tooltips reuse the same dictionary. Disconnected SIMs are not restored; manual disconnect is wired in and requires checking and confirming the specified data-only SIM each time, while automatic disconnect is not yet released.

Since 2026-11-27 the `TIPS` in the mockup's `i18n.js` (including the supplementary keys above, the 48-row icon reference table and 13 Q&As) match `web/src/lib/tips.ts` word for word and are no longer a deviation.

| Location | Mockup | Implementation | Reason | Approval |
| --- | --- | --- | --- | --- |
| Self-hosted server sign-in, field error | Label color unchanged | Label turns red along with the input | Default error style of shadcn `Field` | Decided by the lead agent during implementation, pending user confirmation |
| Self-hosted server sign-in, checking | One line 「正在检查登录状态…」 (Checking sign-in status…) | Skeleton, with text only for screen readers | Keeps the existing sign-in card loading style | Decided by the lead agent during implementation, pending user confirmation |
| Self-hosted server header | Bordered appearance and sign-out icon buttons | Borderless icon buttons, keeping the existing header | The existing header already has an appearance button style; no second set | Decided by the lead agent during implementation, pending user confirmation |


## Hosted contact management and server history (2026-12-02)

The owner approved `mockups/extension/hosted-contacts-events.html` when requesting deployment. The implementation reuses the shared contact table and event list. At 375px the contact table uses fixed columns (28% / 44% / 28%) and truncates long names/usernames to keep both action buttons visible; desktop retains automatic column widths. This adapts the existing shared table to the approved narrow layout without introducing a second table implementation.

The new hosted-page matrix passed 24 screenshots and accessibility checks: Chromium, Firefox and WebKit; contacts/history; 375/1280px; light/dark. All images were visually reviewed; table containers and action buttons are also checked for clipping. Chromium runs a real isolated extension; Firefox and WebKit use a simulated extension message bridge against the same server handlers. Production data is not used in screenshots.

`npm run test:design` still reports exactly 12 differences on the existing running Overview table: each of the first three headers has horizontal padding 0px rather than 12px, font size 15px rather than 13px, and weight 700 rather than 500. The unchanged handover-fix worktree (commits included in main `a946a7e`, without this feature) produced the same 12 differences. These pre-existing Overview differences are recorded here and are outside the hosted contacts/history change. The comparison script and UI lint baseline were not relaxed.

## Native mobile proposal, approved 2026-12-07

The owner approved `mockups/mobile/index.html`, including direct per-SIM deletion and double-tap editors. Live status errors and the existing account-specific usage chart remain available even though the prototype only illustrated the core lists. Contact deletion remains directly visible for non-primary contacts so the shared management capability is not lost. There is no prototype controls button in the product.
