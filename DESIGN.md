# Usage Monitor for Google Fi™ UI design

## Proposed device pairing

Approved by the owner on 2026-12-03. `docs/design/mockups/selfhost/pair-device-code.html` replaces visual comparison with typed code entry and goes directly to the overview on approval. Following review of official AnyDesk, TeamViewer and RustDesk screenshots, the 304px-wide extension panel groups the code and copy icon in one field beside the website action. The website groups its input and Connect action, with dismissal at the top right. Copy success is announced and replaces the copy icon with a checkmark. Device details and helper copy stay omitted. The reference evidence and measured review results are in the prototype's companion Markdown file. Production behavior stays unchanged until approval.

## Approved card pricing, contacts and payments

The 2026-12-03 proposal shortens each card's usage bar, adds an independently editable monthly USD amount, and makes the displayed GB allowance editable in place. The owner requested no visible tariff heading or dashed editing underline. Monthly fees are not derived from allowance and do not change when allowance changes. The website, local extension overview and hosted read-only projection must share card presentation components; platform data and permission adapters remain separate. Approved by the owner on 2026-12-03, including the follow-up contact association, payment tracking, compact layout and visible billing details. Contact association uses green for linked, amber for an unlinked recognized candidate and neutral for unset. Contact rows open on double-click or Enter without pencil controls. Card deletion belongs to the overview. Next-cycle payment records are scoped to card and billing cycle. Account usage and billing dates share one line above a thin usage meter.

## Approved sign-in actions and broadcast

Approved by the owner on 2026-12-03. `docs/design/mockups/selfhost/fi-login.html` places cancel and finish in the title row while retaining progress and automatic completion. `docs/design/mockups/telegram/broadcast.html` defines the private bot flow: compose, preview deduplicated reachable recipients, then explicitly confirm. Only the sender's administered accounts supply secondary-card recipients; the preview itself never sends.

## Retained hosted overview prototype

`docs/design/mockups/extension/hosted-overview.html` preserves the hosted toolbar and saved-bot notification states from local design work. Its companion document lists preview parameters. This static simulation does not change production components or send requests to Telegram.

## Current direction

On 2026-11-25 the user provided screenshots of the Immersive Translate popup and settings and asked for the extension to be redone with its visual hierarchy: charcoal background, rounded groups, a rose primary action, and a separate settings page with left navigation. Usage Monitor for Google Fi™ keeps its own name and content.

## Design tokens

These colors are this project's choices, not exact picks from the reference screenshots. Colors are maintained only in `web/src/app/shell.css` (shared by the extension and the web app); pages use the existing semantic class names.

| Use | Light | Dark | Intent and limits |
|---|---|---|---|
| Page | #f8f9fb | #11171d | Full-page background |
| Group | #ffffff | #1b232b | Forms and data areas; no nested background layers |
| Body text | #202833 | #e5eaf0 | Body text and numbers |
| Secondary text | #596575 | #a5b0bd | Hints and labels; avoid low-contrast grey |
| Primary action | #b91c60 | #b91c60 | Buttons with white text; small text links use the bright pink in dark mode |
| Accent text | #b91c60 | #ff82b7 | Current navigation item, brand mark |
| Divider | #dce1e8 | #36414c | Card and form borders |
| Secondary surface | #edf0f5 | #26313c | Secondary buttons, selected background |

Base radius 14px; content groups in the main popup 20px. Body text uses the system font plus PingFang SC / Microsoft YaHei. Body 14–16px, settings page title 28px, numbers use tabular figures. Content width is capped at 1200px; left navigation 208px, scrolling horizontally on narrow screens. The popup root and body have a fixed width of 392px; do not use `max-width: 100vw`, which limits Chrome's automatic popup width.

## Components and interaction

- Reuse the existing shadcn / Base UI buttons, dialogs, inputs, selects, tabs and tables, keeping their focus management and keyboard behavior.
- The popup shows only connection status, billing period usage, each SIM and the collect action; full configuration lives on the settings page.
- The settings page has usage overview, contacts, event log and basic settings. Fi accounts and SIMs are managed in the overview; click a SIM name to edit its limit, alert thresholds and contacts. The Telegram dialog in basic settings shows only the connection, without Fi accounts, SIM lists or step counters.
- Light/dark mode follows the system by default; settings allow choosing light, dark or system explicitly, and the preference syncs across tabs.
- Unconfigured, loading, error and busy states must show the real state; no fictional contacts, usage or success messages.
- When a new SIM has no raw usage records and the page explicitly shows zero, show zero; non-zero gaps still report a structure error.
- Never show cookies, the bot secret, full SIM IDs or phone numbers.
- Dialogs keep the shadcn default look: 384px wide (scan results 672px, Google sign-in 896px), 16px padding, 16px title, a light footer bar with a divider, and a close button at the top right. Confirmations such as delete and disconnect use AlertDialog without a close button; destructive buttons are red text on a light red background; the delete-SIM confirmation stacks on top of the edit-SIM dialog. Form controls and buttons are 32px high (28px for selects inside tables), 14px font size.

## Technical decisions

The web app stays on Next.js. The extension is built with WXT + React as static entry points, reusing the web app's business components and Base UI; the extension's content security policy does not allow the inline bootstrap script used by the Next.js static export. Only the entry points and styles change; no second component system is introduced in parallel.

Native color schemes use `color-scheme` and `light-dark()`, with Chrome 144 as the minimum. The extension forbids inline scripts, so theme initialization lives in a bundled external module. The UI is accepted only after visual and accessibility checks in a real browser.

The sign-in flow does not require users to understand authuser: sign in on the Fi site, detect the Fi account page, verify it, return to the original settings tab, and then show the scan results for confirmation.

## Popup loading feedback

The popup reads the locally saved data first, then verifies Google Fi asynchronously and refreshes the SIMs. While refreshing, the SIMs and the last update time stay visible and the title shows that it is updating; on network failure the last usage is kept and a retry is offered. On first use with no cache a clear detection message is shown, and sign-in is suggested only after confirming the user is signed out. The refresh icon respects the reduced motion preference.

## Icon tooltips and FAQ

Icon tooltips appear after a uniform 300ms delay, immediately on keyboard focus, and close with Esc; the pointer can move into a tooltip to click 「了解更多」 (Learn more). The question mark at the bottom of the navigation opens the icon reference table and collapsible Q&A; entries can be linked directly with `#/faq/<entry>`. The options page and the web app share copy and components; popup links open the options page.

### Extension hosting

Basic settings reuse the mockup's hosting switch and confirmation dialog, off by default. When on, the overview and popup show read-only server SIMs, per-SIM collection time, sync status and the existing daily chart; management links point to the web app. Local and hosted data are never mixed. Offline, the cache is kept and an error is shown; turning hosting off is always possible.

## Extension settings page design reference

On 2026-11-27 the user approved `docs/design/mockups/hosted/ext.html` (`c4d6718`) and its actual interaction. The extension uses four text navigation items: 概览 (Overview), 联系人 (Contacts), 提醒记录 (Alert history), 常见问题 (FAQ). Hosting and notifications sit in the overview header; choosing the backend and the bot uses radio cards in a dialog. The account's SIM count handles scanning; the right side of the account handles sign-in, contact detection and refresh interval. The popup's hosting layout is still to be confirmed; no popup hosting layout is added this time.

## Self-hosted server sign-in

Mockup `docs/design/mockups/selfhost/login.html` (`?state=` switches states, `?theme=` switches light/dark). Uses the brand card. The admin password is set at deployment; the web app only has sign-in (the first-run setup page was removed on 2026-11-30), offers no Google sign-in, and has no CAPTCHA. The header has an icon button to sign out. Approved on 2026-11-29, implemented in `web/src/components/server-gate.tsx`.

### Connecting the extension to a self-hosted server

Mockup `docs/design/mockups/hosted/ext.html`. There is no official backend: turning on hosting asks for your own server address, and turning on notifications asks only for your own bot token. With hosting on, the extension is view-only. Approved on 2026-11-29.

## Web app and extension parity

The header (name, version, appearance), navigation (Overview, Contacts, Alert history, FAQ, all text) and the overview toolbar (status, notification switch and bot on the left; 「添加 Fi 账号」 (Add Fi account) on the right) are the same in both. In both, the overview toolbar has the 「托管」 (Hosting) switch, the 「通知」 (Notifications) switch and the bot; Hosting is not a separate navigation item. The only visible difference is the extra sign-out in the web app header. The web app's Hosting switch: when on, it shows this server's address for the extension to enter; when turning it off, the confirmation dialog lists the connected extensions, which can be disconnected one by one. The web app header no longer has a scan SIMs button (use the scan icon on the account row). The popup footer centers the version number; 「问题反馈」 (Feedback) on the right opens a GitHub issue. Approved on 2026-11-30.

## Guided Google Fi sign-in

Mockup `docs/design/mockups/selfhost/fi-login.html`. Self-hosted web app: on first open with no accounts, the sign-in dialog opens automatically; once closed it does not reopen in that tab. When an account expires, the error notice offers 「重新登录」 (Sign in again) instead of opening automatically. When the dialog detects a successful sign-in it saves, closes and collects automatically; the manual done button stays as a fallback. Approved on 2026-11-30.

## Manually disconnecting a data-only SIM

2026-11-30: manual disconnect was added at the user's explicit request. It reuses the existing UI and components; the new states and confirmation copy are in `docs/design/pages/card-disconnect.md`. Not yet verified with a real disconnect request. Automatic disconnect remains unavailable.

2026-12-01, at the user's request: disconnected SIMs (manually disconnected, or found removed or deactivated in Google Fi during collection) are not shown in the overview SIM table, the popup or the hosted read-only list, and an account's SIM count only counts the SIMs shown. SIMs, contacts and usage history in the database are not deleted. Account total usage and the billing period usage bar still include the disconnected SIM's readings for the current period, because data used before the disconnect still counts toward the Fi account's current billing period.

## Language

Approved 2026-12-01 (#180). Mockups: `docs/design/mockups/hosted/ext.html` (extension options), `extension/options.html?set=host:web` (web), `extension/popup.html`, `selfhost/login.html?state=home`; preview English with `?set=lang:en` (`?lang=en` on `selfhost/login.html`) or a browser set to English.

- Default follows the browser: a `zh*` UI language gets Chinese, anything else English. The extension popup and options page, the web app, desktop notifications and Telegram messages all use the chosen language. When hosting is on, the server sends Telegram messages in the language synced from the extension or the web app.
- The switch is a header icon menu (lucide `Languages`) left of Appearance, on both the extension options page and the web header, since they share one header. Items: Match browser (default), 中文, English, as a radio group with the current item checked. Language names are always written in their own language so someone stuck in the wrong one can find theirs.
- "Match browser" stays as an item for the same reason Appearance keeps "Match system": the default is a real state the user can see and return to after trying a manual choice.
- No switch in the popup (it has no settings) or on the web sign-in page (it follows the last choice cached in that browser, else the browser language).
- English terms: 卡 = SIM, 主卡 = Main SIM, 副卡 = data-only SIM, 账期 = billing cycle, 托管 = Hosting, 提醒记录 = Alert log, 联系人 = Contacts. Brand names (Google Fi, Telegram, BotFather) are not translated.
- Copy lives in per-language catalogs with the same keys; strings are never assembled from fragments of one language (punctuation and plurals come from the catalog).
- Storage: the server's `settings` table keeps `locale_preference` (`auto | zh | en`) and `locale_language` (the language a browser resolved, which Telegram messages use; Chinese until a client reports one). The web app and the extension save through `PUT /api/locale`; a hosting extension also sends it to its server with `PUT /relay/locale` and retries after the next sync if the server was unreachable. Each browser caches the preference in `localStorage` (`googlefi-locale`) so pages open in the right language before the API answers; the saved value wins when they differ.
- Copy lives in `web/src/locales/{zh,en}.ts` (i18next + react-i18next); the `Messages` type makes a missing or extra English key a type error.
- All interface copy of the web app, the options page and the popup lives in the catalogs, including icon tips and the FAQ. Dates and times use the language's format (`zh-CN` / `en-US`) but keep their fixed time zones (Beijing time for collection times, Fi's Pacific time for billing days). Server-rendered text (events, Telegram messages, API errors) follows the saved language on the server side.


### Hosted contacts and alert history (approved 2026-12-02)

Design source: `docs/design/mockups/extension/hosted-contacts-events.html`.

- While hosted, Contacts shows the server's contacts and chat bindings. Add, edit, invite, test and delete act on the server; the extension and website read the same authoritative records. Confirm deletion, preserve the main-contact deletion restriction and verified-username rules. Existing local-mode data stays separate.
- Alert history shows server events, including occurrence time and delivery state, with the same layout as the website. It never substitutes local history for a failed hosted read.
- Reuse `ContactsTab` / `EventsTab`, shadcn Table, Dialog, AlertDialog, Button, Field, Input, Tooltip, Skeleton and Sonner. No new component system or visual style.
- Both pages identify the server and offer refresh. Fetch when opened, refresh periodically while visible and after successful writes; preserve current rows during refresh. Refresh contact bindings while an invitation is pending. A successful write uses the returned server result; never declare success after updating only a browser cache.
- First load: skeleton; successful empty response: empty state; no-cache read failure: retry state. Offline with cache: keep rows, mark them stale and disable mutations; a revoked pairing prompts reconnect. Retry uses the paired server and never falls back to local writes.
- Validation and save errors stay inside the open dialog and preserve the draft. Reject conflicting edits instead of silently overwriting a newer record; let the user refresh and reapply their draft. No background replay of failed mutations.
- Only these two hosted pages gain contact management / history. Hosted account and SIM collection controls retain their existing behavior.

The prior view-only rule is superseded for these two pages, approved by the owner on 2026-12-02 when requesting implementation and deployment. Server deployment remains separately authorized.

On 2026-12-03 the owner approved removing native stepper arrows from the shared allowance and monthly-fee editors. Use manual decimal text entry; arrow keys and the mouse wheel must not change the value. Existing validation and save/cancel behavior remain.

On 2026-12-07 the owner specified that contact card links and assignment choices show only cards currently in use (`disconnected === false`), matching Overview. Historical records remain stored.

On 2026-12-07 the owner requested an optional WeChat ID column after Telegram in Contacts. Add and edit use the existing Input fields. On narrow screens show the WeChat ID below Telegram to keep actions visible. Empty values display an em dash; WeChat is stored as contact information.

The owner approved this design on 2026-12-07 and chose Telegram username links to open chats, and WeChat IDs to copy to the clipboard. Username clicks do not send bot test messages. Contacts without a bot binding retain a separate invitation action beside the username.

## Approved mobile layout

Approved by the owner on 2026-12-07, including double-tap editing and directly visible per-SIM Delete. `docs/design/mockups/mobile/index.html` proposes one responsive layout for iOS and Android: a 56px app bar, 64px bottom navigation, 16px page gutters, 44px action targets, compact account summaries, approximately 117px SIM rows, and bottom edit sheets. The rose/charcoal design tokens remain unchanged. Navigation groups Overview, Contacts, Alerts and Settings; FAQ remains reachable in Settings. Owner feedback on 2026-12-07 requires double-tap for existing-record editors (card name, allowance, monthly fee, contacts and account editing); single taps do not open these editors. Keyboard activation remains available. Contact association, alert toggles, connection controls and next-cycle payment remain directly accessible. Per-card Delete is directly visible in the overview; SIM ellipsis menus are omitted. Native hosting is a status, never a switch.

This proposal changes presentation only. Production must reuse the existing shared shadcn/Base UI business components and platform adapters, retaining persisted contacts, fees, allowances, alerts and cycle-scoped payment records. No app or server implementation is changed by this prototype. See the companion README for capability sources, boundaries and verification.
