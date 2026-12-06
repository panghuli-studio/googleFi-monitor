# Store reviewer instructions

Paste the "Dashboard summary" below into the developer dashboard's Other instructions field (500 characters maximum). The linked full instructions provide the detailed review steps.

## Dashboard summary

Fi usage requires a paid US Google Fi account; no test account is provided. Without one, test popup/settings, English/Chinese, themes and FAQ. With Fi, Add Fi account selects signed-in Fi accounts; edit limits/USD monthly fees and manual paid markers. Hosting uses a copied four-digit code entered on the user's server. No payment processing. Full steps: https://github.com/panghuli-studio/googleFi-monitor/blob/main/docs/store/reviewer-instructions.md

## Notes for the reviewer

Usage Monitor for Google Fi™ shows the data usage of each SIM on a Google Fi plan and sends alerts through the user's own Telegram bot. It is made by an independent developer and is not affiliated with Google.

**Test account.** Reading usage requires an active, paid US Google Fi subscription, so we cannot provide a test account. A walkthrough of the earlier core monitoring flow, recorded with sample data, is here: https://googlefi.panghuli.tech/assets/video/review-en.mp4 . The current listing screenshots show the updated multi-account, monthly-fee and pairing interface; the video predates those additions.

**What you can check without a Fi account.** Install the extension, click the toolbar icon, and open the settings page from the popup. The tabs are Overview, Contacts, Alert log and FAQ. Without a Fi session the popup offers "Connect Google Fi", which opens fi.google.com/account in a normal tab; nothing is clicked or submitted on that page. The interface follows the browser language (English or Chinese) and can be switched from the language button at the top of the settings page.

**With a Fi account.**
1. Sign in to Google Fi in Chrome, then choose Connect Google Fi in the popup. The extension detects signed-in Fi accounts. Add Fi account opens an email-only picker; existing accounts are green, selected accounts are yellow, and Scan adds only the selection. Accounts without Fi are skipped.
2. On Overview, set a limit, an alert level and a contact for each SIM. Limits and monthly fees are editable inline; fees are USD per month and independent of limits. A payment icon manually records whether the next cycle is paid. This does not collect or process payments. The contact icon opens linking; green means linked, yellow means a Telegram name was recognized but is not linked, and gray means neither recognized nor linked.
3. In Contacts, only active SIM associations are shown. Double-click a row to edit an optional WeChat handle; click the handle to copy it. Telegram usernames open t.me chat links, without sending bot test messages.
4. Optional alerts: turn on Notifications and enter a bot token from @BotFather. Contacts join through one-time invite links. In Telegram they can send /usage or /daily, and data-only SIM contacts can send /remind on to get a payment reminder three days before the billing cycle ends.
5. Optional self-hosted server: turn on Hosting and enter the server address. Chrome then asks for access to that one host only; copy the 4-digit code from the extension and enter it on the server's page. Correct input opens Overview directly. Incorrect input shows an inline error; requests expire after ten minutes or five incorrect codes. The server runs separate Google sign-in sessions for multiple Fi accounts.

**Permissions and code.**
- `optional_host_permissions` is `https://*/*` and `http://*/*` because the user types the server address; nothing is granted at install time.
- All scripts and the SQLite WebAssembly are bundled. There is no remote code; `wasm-unsafe-eval` only runs the bundled SQLite.
- Disconnecting a data-only SIM is manual, asks for confirmation and really stops service on that SIM; main SIMs cannot be disconnected. Please use your own test SIM, or cancel the confirmation, which sends no request.

Privacy policy: https://googlefi.panghuli.tech/privacy · Contact: googlefi@panghuli.tech
